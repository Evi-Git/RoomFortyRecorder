// [RoomFortyRecorder] A person's Discord role names, for sign-in and
// permissions. Cached for 5 minutes per person so requests don't hit Discord
// each time.
//
// Discord rate-limits the member lookup (one person per request) to a few
// calls per second. When an app connects, the member list asks about everyone
// at once, and asking about ~25 people in parallel made most of the calls
// fail with 429. So:
//   - Lookups for one person at a time go through a small queue
//     (MEMBER_CONCURRENCY at once). A 429 pauses the queue for the time
//     Discord asks (at most MAX_WAIT_MS), then that lookup is tried once more.
//   - `warmMemberRoles(ids)` (lists of people) asks Discord's member list once
//     for everyone instead (up to 1,000 a page). That needs the bot's Server
//     Members intent: without it Discord answers 403, and the per-person queue
//     is used for an hour before the list is tried again (30 s after any
//     other failure).
// Only people asked about are cached, so a list fills in exactly what one
// lookup per person would have.

export const ROLE_CACHE_MS = 5 * 60 * 1000;
// A failed lookup isn't retried for this long. Every API request asks for
// the member's roles, so without it a Discord outage would add the 5 s
// timeout to each one.
export const ROLE_RETRY_MS = 30 * 1000;
export const MEMBER_CONCURRENCY = 2;
// Lists of people at least this long use the member list.
export const LIST_MIN = 3;
const LIST_PAGE = 1000;
const LIST_MAX_PAGES = 10;
const LIST_OFF_MS = 60 * 60 * 1000;
// warmMemberRoles never keeps its caller longer than this (a list still
// running afterwards fills the cache when it answers).
export const WARM_BUDGET_MS = 5000;
const MAX_WAIT_MS = 10 * 1000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** How long Discord asks us to wait after a 429, in ms (at most MAX_WAIT_MS). */
export const retryAfterMs = async (response) => {
  let seconds = Number(response.headers?.get?.('retry-after'));
  if (!Number.isFinite(seconds) || seconds <= 0) {
    const body = await response.json().catch(() => null);
    seconds = Number(body?.retry_after);
  }
  if (!Number.isFinite(seconds) || seconds <= 0) seconds = 1;
  return Math.min(MAX_WAIT_MS, Math.ceil(seconds * 1000));
};

/**
 * @param {object} options
 * @param {string} options.api  e.g. https://discord.com/api/v10
 * @param {string} options.guildId
 * @param {string} options.botToken
 * @param {typeof fetch} [options.fetchImpl]
 * @param {() => number} [options.now]
 * @param {(ms: number) => Promise<void>} [options.wait]
 * @param {(line: string) => void} [options.warn]
 */
export const createDiscordRoles = ({
  api,
  guildId,
  botToken,
  fetchImpl = (...args) => globalThis.fetch(...args),
  now = Date.now,
  wait = sleep,
  warn = (line) => console.warn(line),
  cacheMs = ROLE_CACHE_MS,
}) => {
  const configured = Boolean(botToken && guildId);
  const guildPath = `${api}/guilds/${encodeURIComponent(guildId || '')}`;
  const headers = { Authorization: `Bot ${botToken}` };

  // ---- Guild roles: id -> lower-case name ------------------------------------
  let roleCache = { at: 0, names: new Map() };
  let roleLookup = null;

  const guildRoleNames = async () => {
    if (roleCache.at > 0 && now() - roleCache.at < cacheMs) return roleCache.names;
    // Requests arriving together share one lookup; if Discord fails, the last
    // list we had (even stale) is better than none.
    roleLookup ??= (async () => {
      const response = await fetchImpl(`${guildPath}/roles`, { headers, signal: AbortSignal.timeout(10000) });
      const roles = await response.json().catch(() => null);
      if (!response.ok) throw new Error(`Discord request failed: ${response.status}`);
      // Not a list: keep the last good names (below) rather than blank them all.
      if (!Array.isArray(roles)) throw new Error('Discord roles: not a list');
      const names = new Map(roles.map((role) => [role.id, String(role.name || '').trim().toLowerCase()]));
      roleCache = { at: now(), names };
      return names;
    })()
      .catch((error) => {
        if (roleCache.at > 0) return roleCache.names;
        throw error;
      })
      .finally(() => {
        roleLookup = null;
      });
    return roleLookup;
  };

  const namesOf = async (roleIds) => {
    const roleNames = await guildRoleNames();
    return (Array.isArray(roleIds) ? roleIds : []).map((id) => roleNames.get(id)).filter(Boolean);
  };

  // ---- Per person ------------------------------------------------------------
  // discordId -> { at, names: string[] | null, failed?: true }. A failed
  // lookup is stored back-dated so it counts as fresh for ROLE_RETRY_MS only,
  // and marked `failed` so a good answer (the member list) may replace it.
  const cache = new Map();
  const inFlight = new Map(); // discordId -> Promise

  const fresh = (discordId) => {
    const hit = cache.get(discordId);
    return hit && now() - hit.at < cacheMs ? hit : null;
  };
  /** Fresh and not a failure: roles we actually know. */
  const known = (discordId) => {
    const hit = fresh(String(discordId));
    return hit && !hit.failed ? hit : null;
  };

  // A small queue: at most MEMBER_CONCURRENCY Discord calls at once, and
  // nobody starts while a 429 pause is running.
  let active = 0;
  let pausedUntil = 0;
  const waiting = [];
  // Waits out the 429 pause, including any extension made meanwhile. Tracks
  // the target it waited for, so it ends even if the clock doesn't move.
  const waitPause = async () => {
    let target = 0;
    while (pausedUntil > target) {
      target = pausedUntil;
      const ms = target - now();
      if (ms > 0) await wait(ms);
    }
  };
  const pump = () => {
    while (active < MEMBER_CONCURRENCY && waiting.length) {
      const job = waiting.shift();
      active += 1;
      (async () => {
        await waitPause();
        return job.run();
      })()
        .then(job.resolve, job.reject)
        .finally(() => {
          active -= 1;
          pump();
        });
    }
  };
  const queued = (run) =>
    new Promise((resolve, reject) => {
      waiting.push({ run, resolve, reject });
      pump();
    });

  // One Discord call for one person. Every 429 pauses the queue for the time
  // Discord asks; the first one is tried once more after the pause.
  const callMember = async (discordId, retried = false) => {
    const response = await fetchImpl(`${guildPath}/members/${encodeURIComponent(discordId)}`, {
      headers,
      signal: AbortSignal.timeout(5000),
    });
    if (response.status === 429) {
      const ms = await retryAfterMs(response);
      pausedUntil = Math.max(pausedUntil, now() + ms);
      if (!retried) {
        await waitPause();
        return callMember(discordId, true);
      }
    }
    return response;
  };

  const lookup = async (discordId) => {
    const before = cache.get(discordId);
    try {
      const response = await queued(() => callMember(discordId));
      let names = [];
      if (response.ok) {
        const member = await response.json();
        names = await namesOf(member?.roles);
      } else if (response.status !== 404) {
        throw new Error(`Discord member request failed: ${response.status}`);
      }
      cache.set(discordId, { at: now(), names });
      return names;
    } catch (error) {
      warn(`[live] Role lookup failed ${error.message}`);
      // The member list may have filled this person in while we waited.
      const meanwhile = known(discordId);
      if (meanwhile) return meanwhile.names;
      const names = before ? before.names : null;
      cache.set(discordId, { at: now() - cacheMs + ROLE_RETRY_MS, names, failed: true });
      return names;
    }
  };

  /** Lower-case role names, [] if not in the server, null if Discord can't say. */
  const memberRoleNames = async (discordId) => {
    if (!configured) return null;
    const id = String(discordId);
    const hit = fresh(id);
    if (hit) return hit.names;
    // Requests arriving together share one lookup.
    let pending = inFlight.get(id);
    if (!pending) {
      pending = lookup(id).finally(() => inFlight.delete(id));
      inFlight.set(id, pending);
    }
    return pending;
  };

  // ---- Lists of people: Discord's member list --------------------------------
  let listOffUntil = 0;
  let listLookup = null;

  const listPage = async (after, retried = false) => {
    const url = `${guildPath}/members?limit=${LIST_PAGE}${after ? `&after=${encodeURIComponent(after)}` : ''}`;
    const response = await fetchImpl(url, { headers, signal: AbortSignal.timeout(10000) });
    if (response.status === 429 && !retried) {
      const ms = await retryAfterMs(response);
      await wait(ms);
      return listPage(after, true);
    }
    return response;
  };

  // Everyone in the server: Map(discordId -> role ids). Throws on failure.
  const wholeList = async () => {
    const all = new Map();
    let after = '';
    for (let page = 0; page < LIST_MAX_PAGES; page += 1) {
      const response = await listPage(after);
      if (response.status === 401 || response.status === 403) {
        listOffUntil = now() + LIST_OFF_MS;
        warn(
          `[live] Discord member list not allowed (${response.status}): turn on the bot's Server Members intent. ` +
            'Looking people up one at a time for now.',
        );
        throw new Error(`member list ${response.status}`);
      }
      if (!response.ok) throw new Error(`Discord member list failed: ${response.status}`);
      const members = await response.json();
      if (!Array.isArray(members)) throw new Error('Discord member list: not a list');
      for (const m of members) if (m?.user?.id) all.set(String(m.user.id), m.roles);
      if (members.length < LIST_PAGE) return all;
      after = String(members[members.length - 1]?.user?.id || '');
      // A full page whose last entry has no id: we can't page on, and people
      // past it aren't known to be absent.
      if (!after) throw new Error('Discord member list: page without an id to continue from');
    }
    // More pages than we read: people past them aren't known to be absent.
    throw new Error('Discord member list too long');
  };

  /**
   * Before looking up many people: fill the cache for those not already known
   * (or whose last lookup failed) with one member-list request. Never throws
   * and never takes longer than `budgetMs`; people it couldn't fill are looked
   * up one at a time as usual.
   */
  const warmMemberRoles = async (discordIds, { budgetMs = WARM_BUDGET_MS } = {}) => {
    if (!configured || now() < listOffUntil) return;
    const stale = [...new Set((discordIds || []).map(String))].filter((id) => !known(id) && !inFlight.has(id));
    if (stale.length < LIST_MIN) return;
    let timer;
    await Promise.race([
      fill(stale),
      new Promise((resolve) => {
        timer = setTimeout(resolve, budgetMs);
        timer.unref?.();
      }),
    ]);
    clearTimeout(timer);
  };

  const fill = async (stale) => {
    try {
      listLookup ??= wholeList().finally(() => {
        listLookup = null;
      });
      const all = await listLookup;
      const roleNames = await guildRoleNames();
      const at = now();
      for (const id of stale) {
        // A lookup that answered meanwhile is as new; a failed one isn't.
        if (known(id)) continue;
        const roleIds = all.get(id);
        const names = Array.isArray(roleIds) ? roleIds.map((r) => roleNames.get(r)).filter(Boolean) : [];
        cache.set(id, { at, names });
      }
    } catch (error) {
      // 401/403 already warned and turned the list off for an hour. Anything
      // else: try the list again after ROLE_RETRY_MS, one warning per try.
      if (now() >= listOffUntil) {
        listOffUntil = now() + ROLE_RETRY_MS;
        warn(`[live] Discord member list unavailable (${error.message}); looking people up one at a time`);
      }
    }
  };

  /** True when this person's roles are cached and weren't a failed lookup. */
  const rolesKnown = (discordId) => Boolean(known(discordId));

  return { memberRoleNames, warmMemberRoles, rolesKnown, guildRoleNames };
};
