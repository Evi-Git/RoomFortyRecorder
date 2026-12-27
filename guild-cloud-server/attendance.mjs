// [RoomFortyRecorder] Raid attendance: everyone is there, playing or on the
// bench, unless they posted out or an officer marked a no-show:
//
//   GET /api/guild/:guild/attendance?from=<epoch ms>&to=<epoch ms>
//
// Builds and caches a lightweight per-pull participation index from
// pulldesk/reports/<id>.json (updated incrementally via onReport when a pull
// is analyzed or imported, so requests never re-parse every report). Matches
// non-reset pulls to raid nights from calendar/config (startAt - 60 min ..
// endAt + 90 min, never pull.night), groups leftover pulls into unscheduled
// nights by guild-time date (6 AM cut-off), resolves participants to roster
// cards (GUID -> member -> card, else unique roster character name, else
// unique member-linked character), and computes each player's night result.
//
// Contract: docs/Calendar.md ("Attendance").

import fsp from 'node:fs/promises';
import path from 'node:path';
import {
  AWAY_ID,
  CALENDAR_TYPE,
  CONFIG_ID,
  MARKS,
  SIGNUPS_TYPE,
  addDays,
  nightsBetween,
  statusFor,
  zoneOf,
  zonedParts,
} from './calendar.mjs';
import { ROSTER_ID, ROSTER_TYPE } from './roster.mjs';
import { isReset } from './pulldesk-resets.mjs';
import { writeJsonSafe } from './safe-json.mjs';

const MINUTE = 60000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const MAX_RANGE_DAYS = 120;
export const MAX_RANGE_MS = MAX_RANGE_DAYS * DAY;
export const WINDOW_BEFORE_MS = 60 * MINUTE;
export const WINDOW_AFTER_MS = 90 * MINUTE;
export const UNSCHEDULED_CUTOFF_HOUR = 6;
/** Roster players that make a Normal or Heroic run a guild run (half of a small roster). */
export const GUILD_RUN_PLAYERS = 10;

const SAVE_DEBOUNCE_MS = 2000;
const READ_CONCURRENCY = 16;

const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const own = (v, key) => (isPlain(v) && Object.hasOwn(v, key) ? v[key] : undefined);
const mythicOf = (difficultyId) => (difficultyId === 233 ? 16 : Number(difficultyId) || 0);
const shortName = (name) => {
  const s = typeof name === 'string' ? name.trim() : '';
  if (!s) return '';
  const dash = s.indexOf('-');
  return dash > 0 ? s.slice(0, dash).trim() : s;
};
const lower = (s) => shortName(s).toLowerCase();

// What an officer's mark (calendar.mjs MARKS) makes of a night.
const MARK_RESULT = { benched: 'attended', excused: 'excused', noshow: 'noshow' };

const DIFF_RANK = { 16: 4, 15: 3, 14: 2, 17: 1 };
const RESERVED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Filter bystanders out of a report's roster (exact rule from
 * pulldesk-summary.mjs:211: keep specId > 0 when any player has a specId,
 * else keep everyone, which also keeps WCL imports whose specId is 0).
 */
export const participantsOf = (roster) => {
  if (!Array.isArray(roster) || roster.length === 0) return [];
  const hasSpecs = roster.some((x) => (Number(x?.specId) || 0) > 0);
  const out = [];
  const seen = new Set();
  for (const p of roster) {
    const specId = Number(p?.specId) || 0;
    if (hasSpecs && specId <= 0) continue;
    const name = shortName(p?.name);
    const guid = typeof p?.guid === 'string' && p.guid ? p.guid : null;
    if (!name && !guid) continue;
    const dedup = guid ? `g:${guid}` : `n:${name.toLowerCase()}`;
    if (seen.has(dedup)) continue;
    seen.add(dedup);
    out.push({ guid, name, specId });
  }
  return out;
};

/** Guild-time raid date for an unscheduled pull (6 AM cut-off). */
export const raidDateOf = (ms, tz) => {
  const p = zonedParts(ms, tz);
  const date = `${String(p.y).padStart(4, '0')}-${String(p.mo).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
  return p.h < UNSCHEDULED_CUTOFF_HOUR ? addDays(date, -1) : date;
};

const MIN_EPOCH_MS = 0;
const MAX_EPOCH_MS = 4102444800000; // 2100-01-01T00:00:00Z

const parseEpoch = (raw) => {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim();
  if (!s || !/^-?\d+(?:\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= MIN_EPOCH_MS && n <= MAX_EPOCH_MS ? n : null;
};

const buildEntry = (pull, report) => {
  const startedAt = Number(pull?.startedAt ?? report?.startedAt ?? pull?.createdAt);
  if (!Number.isFinite(startedAt)) return null;
  const duration =
    typeof pull?.duration === 'number'
      ? pull.duration
      : typeof report?.duration === 'number'
        ? report.duration
        : null;
  const result = pull?.result ?? report?.result ?? 'wipe';
  const encounterId = Number(pull?.encounterId ?? report?.encounterId) || 0;
  const encounterName = String(pull?.encounterName ?? report?.encounterName ?? '').trim();
  const difficultyId = mythicOf(pull?.difficultyId ?? report?.difficultyId);
  const source = pull?.source === 'wcl' ? 'wcl' : 'app';
  const reset = typeof pull?.reset === 'boolean' ? pull.reset : isReset({ duration });
  return {
    startedAt,
    duration,
    encounterId,
    encounterName,
    difficultyId,
    kill: result === 'kill',
    reset,
    source,
    participants: participantsOf(report?.roster),
  };
};

const entryChanged = (prev, pull) => {
  const startedAt = Number(pull.startedAt);
  const duration = typeof pull.duration === 'number' ? pull.duration : null;
  const difficultyId = mythicOf(pull.difficultyId);
  const source = pull.source === 'wcl' ? 'wcl' : 'app';
  const kill = pull.result === 'kill';
  const reset = typeof pull.reset === 'boolean' ? pull.reset : isReset({ duration });
  const encounterName = String(pull.encounterName || '').trim();
  return (
    prev.startedAt !== startedAt ||
    prev.duration !== duration ||
    prev.difficultyId !== difficultyId ||
    prev.source !== source ||
    prev.kill !== kill ||
    prev.reset !== reset ||
    prev.encounterName !== encounterName ||
    prev.encounterId !== (Number(pull.encounterId) || 0)
  );
};

/**
 * Pick which non-cancelled night a pull belongs to (or null if none matches).
 * Window: [startAt - 60 min, endAt + 90 min]. If two nights overlap (e.g. a
 * Heroic night immediately followed by Mythic), prefer matching difficultyId
 * first, then a night whose actual [startAt, endAt) contains the pull, then
 * the nearest midpoint.
 */
const matchNightForPull = (pull, activeNights) => {
  const t = pull.startedAt;
  let best = null;
  let bestScore = null;
  for (const n of activeNights) {
    if (t < n.startAt - WINDOW_BEFORE_MS || t > n.endAt + WINDOW_AFTER_MS) continue;
    const diffMatch = n.difficultyId === pull.difficultyId ? 0 : 1;
    const inside = t >= n.startAt && t < n.endAt ? 0 : 1;
    const dist = Math.abs(t - (n.startAt + n.endAt) / 2);
    if (
      !best ||
      diffMatch < bestScore.diffMatch ||
      (diffMatch === bestScore.diffMatch &&
        (inside < bestScore.inside ||
          (inside === bestScore.inside &&
            (dist < bestScore.dist ||
              (dist === bestScore.dist && (n.startAt < best.startAt || (n.startAt === best.startAt && n.id < best.id)))))))
    ) {
      best = n;
      bestScore = { diffMatch, inside, dist };
    }
  }
  return best;
};

/**
 * Build a participant resolver for one attendance computation:
 *   1. GUID -> members.ownerOf(guid) -> roster card by discordId
 *   2. Unique character name on roster/team cards (never cross-attributing a
 *      known GUID owner to a card linked to a different discordId)
 *   3. Unique linked character in members.allCharacters() whose owner has a card
 * Names matching multiple cards are flagged ambiguous and never guessed.
 */
const makeResolver = (rosterDoc, members) => {
  const players = isPlain(rosterDoc?.players) ? rosterDoc.players : {};
  const chars = isPlain(rosterDoc?.chars) ? rosterDoc.chars : {};
  const pidByDiscordId = new Map();
  for (const [pid, card] of Object.entries(players)) {
    if (isPlain(card) && typeof card.discordId === 'string' && card.discordId) {
      pidByDiscordId.set(card.discordId, pid);
    }
  }
  const addTo = (map, key, pid) => {
    if (!key) return;
    let set = map.get(key);
    if (!set) {
      set = new Set();
      map.set(key, set);
    }
    set.add(pid);
  };
  const pidsByRosterChar = new Map();
  for (const c of Object.values(chars)) {
    if (!isPlain(c) || typeof c.player !== 'string' || !Object.hasOwn(players, c.player)) continue;
    addTo(pidsByRosterChar, lower(c.name), c.player);
  }
  const pidsByMemberChar = new Map();
  const linked = typeof members?.allCharacters === 'function' ? members.allCharacters() : [];
  for (const c of linked) {
    const pid = pidByDiscordId.get(c?.discordId);
    if (pid) addTo(pidsByMemberChar, lower(c?.name), pid);
  }

  // A namesake: this card's member has a character of that name linked with
  // another GUID, so an unlinked GUID of that name is someone else.
  const otherGuid = (pid, key, guid) =>
    Boolean(guid) &&
    (members?.charactersOf?.(players[pid]?.discordId) ?? []).some(
      (c) => lower(c?.name) === key && c.guid && c.guid.toLowerCase() !== guid.toLowerCase(),
    );

  const cache = new Map();
  const compute = (guid, key) => {
    let knownOwner = null;
    if (guid && typeof members?.ownerOf === 'function') {
      knownOwner = members.ownerOf(guid) || null;
      if (knownOwner) {
        const pid = pidByDiscordId.get(knownOwner);
        if (pid) return { pid, ambiguous: false };
      }
    }
    if (key) {
      const rosterHits = pidsByRosterChar.get(key);
      if (rosterHits && rosterHits.size > 0) {
        // If GUID identified a member without a linked card, do not match a
        // card already linked to someone else; an unlinked card still matches.
        const candidates = knownOwner
          ? [...rosterHits].filter((pid) => {
              const cardDiscord = players[pid]?.discordId;
              return !cardDiscord || cardDiscord === knownOwner;
            })
          : [...rosterHits].filter((pid) => !otherGuid(pid, key, guid));
        if (candidates.length === 1) return { pid: candidates[0], ambiguous: false };
        if (candidates.length > 1) return { pid: null, ambiguous: true };
        // knownOwner ruled out all roster hits: do not fall through to another member's link.
        if (knownOwner) return { pid: null, ambiguous: false };
      }
      if (!knownOwner) {
        const memberHits = new Set([...(pidsByMemberChar.get(key) ?? [])].filter((pid) => !otherGuid(pid, key, guid)));
        if (memberHits.size === 1) return { pid: [...memberHits][0], ambiguous: false };
        if (memberHits.size > 1) return { pid: null, ambiguous: true };
      }
    }
    return { pid: null, ambiguous: false };
  };

  return (participant) => {
    const guid = participant.guid || '';
    const key = lower(participant.name);
    const cacheKey = `${guid}\0${key}`;
    let hit = cache.get(cacheKey);
    if (!hit) {
      hit = compute(guid || null, key);
      cache.set(cacheKey, hit);
    }
    return hit;
  };
};

/** Summarize encounters and player/unmatched counts for a night's non-reset pulls. */
const summarizePulls = (pulls, resolve) => {
  const ordered = [...pulls].sort((a, b) => a.startedAt - b.startedAt);
  const encMap = new Map();
  const pidPulls = new Map();
  const unmatchedMap = new Map();
  let wclPulls = 0;

  for (const p of ordered) {
    if (p.source === 'wcl') wclPulls += 1;
    const eid = p.encounterId;
    const generic = `Boss ${eid}`;
    let enc = encMap.get(eid);
    if (!enc) {
      enc = { encounterId: eid, name: p.encounterName || generic, pulls: 0, kills: 0 };
      encMap.set(eid, enc);
    } else if (enc.name === generic && p.encounterName && p.encounterName !== generic) {
      enc.name = p.encounterName;
    }
    enc.pulls += 1;
    if (p.kill) enc.kills += 1;

    const seenPids = new Set();
    const seenUnmatched = new Set();
    for (const part of p.participants || []) {
      const hit = resolve(part);
      if (hit.pid) {
        if (!seenPids.has(hit.pid)) {
          seenPids.add(hit.pid);
          pidPulls.set(hit.pid, (pidPulls.get(hit.pid) || 0) + 1);
        }
      } else {
        const display = part.name || 'Unknown';
        const ukey = display.toLowerCase();
        if (!seenUnmatched.has(ukey)) {
          seenUnmatched.add(ukey);
          const u = unmatchedMap.get(ukey) || { name: display, pulls: 0, ambiguous: false };
          u.pulls += 1;
          if (hit.ambiguous) u.ambiguous = true;
          unmatchedMap.set(ukey, u);
        }
      }
    }
  }

  const encounters = [...encMap.values()];
  const unmatched = [...unmatchedMap.values()].sort(
    (a, b) => b.pulls - a.pulls || a.name.localeCompare(b.name),
  );
  return {
    pulls: ordered.length,
    encounters,
    wclPulls,
    pidPulls,
    unmatched,
  };
};

/** Roster players that make a guild run, for this many cards on the roster. */
const neededFor = (cards) => Math.max(1, Math.min(GUILD_RUN_PLAYERS, Math.ceil(cards / 2)));

/**
 * The guild runs among one night's pulls: `needed` different roster players over
 * the night, so splits add up. A pull with fewer than half of that is somebody's
 * own run, also in the hours of a guild run, and adds nothing.
 */
const guildRuns = (pulls, resolve, needed) => {
  const least = Math.ceil(needed / 2);
  const seen = new Set();
  const runs = pulls.filter((p) => {
    const pids = new Set((p.participants || []).map((part) => resolve(part).pid).filter(Boolean));
    if (pids.size < least) return false;
    for (const pid of pids) seen.add(pid);
    return true;
  });
  return new Set(seen.size >= needed ? runs : []);
};

/**
 * A night's pulls without someone's pickup group. Mythic pulls always count, but
 * say nothing about the others: someone who sat out can pug in the same hours.
 */
const guildPulls = (pulls, resolve, needed) => {
  const mythic = (p) => mythicOf(p.difficultyId) === 16;
  const runs = guildRuns(pulls.filter((p) => !mythic(p)), resolve, needed);
  return pulls.filter((p) => mythic(p) || runs.has(p));
};

const dominantDifficulty = (pulls) => {
  const counts = new Map();
  for (const p of pulls) {
    const d = mythicOf(p.difficultyId) || 16;
    counts.set(d, (counts.get(d) || 0) + 1);
  }
  let best = 16;
  let bestCount = -1;
  for (const [d, count] of counts) {
    if (count > bestCount || (count === bestCount && (DIFF_RANK[d] || 0) > (DIFF_RANK[best] || 0))) {
      best = d;
      bestCount = count;
    }
  }
  return best;
};

export const createAttendance = ({
  storage,
  collab,
  pullDesk,
  members = null,
  now = () => Date.now(),
  log = (message) => console.log(`[attendance] ${message}`),
}) => {
  const indexFile = path.join(storage, 'attendance-index.json');
  const reportFile = (id) => path.join(storage, 'pulldesk', 'reports', `${id}.json`);
  const desk = () => (typeof pullDesk === 'function' ? pullDesk() : pullDesk);

  const index = new Map();
  // Bumped by onReport so an in-flight syncPulls read never overwrites a newer entry (C2).
  const revisions = new Map();
  let loadPromise = null;
  let syncPromise = null;
  let dirty = false;
  let saveTimer = null;
  let saveQueue = Promise.resolve();

  const load = async () => {
    try {
      const raw = JSON.parse(await fsp.readFile(indexFile, 'utf8'));
      if (raw?.v === 1 && isPlain(raw.pulls)) {
        for (const [id, entry] of Object.entries(raw.pulls)) {
          if (RESERVED_KEYS.has(id) || index.has(id)) continue;
          if (!isPlain(entry) || !Number.isFinite(entry.startedAt) || !Array.isArray(entry.participants)) continue;
          index.set(id, entry);
        }
      }
    } catch (error) {
      if (error?.code !== 'ENOENT') {
        log(`Could not read attendance index (${error?.message || error}); rebuilding from reports.`);
      }
    }
  };

  const ready = () => {
    loadPromise ??= load();
    return loadPromise;
  };

  const writeNow = () => {
    saveQueue = saveQueue
      .catch(() => {})
      .then(async () => {
        if (!dirty) return true;
        await ready();
        dirty = false;
        const snapshot = { v: 1, pulls: Object.fromEntries(index) };
        await fsp.mkdir(path.dirname(indexFile), { recursive: true });
        await writeJsonSafe(indexFile, snapshot, { backup: false });
        return true;
      })
      .catch((error) => {
        dirty = true;
        log(`Could not save attendance index: ${error?.message || error}`);
        return false;
      });
    return saveQueue;
  };

  const scheduleSave = () => {
    dirty = true;
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
      saveTimer = null;
      writeNow();
    }, SAVE_DEBOUNCE_MS);
    saveTimer.unref?.();
  };

  const flush = async () => {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    return writeNow();
  };

  const close = () => flush();

  /** Called by pulldesk.mjs whenever a pull is analyzed or imported. */
  const onReport = (pull, report) => {
    if (!pull?.id || RESERVED_KEYS.has(pull.id)) return;
    const entry = buildEntry(pull, report);
    if (!entry) return;
    revisions.set(pull.id, (revisions.get(pull.id) || 0) + 1);
    index.set(pull.id, entry);
    scheduleSave();
  };

  const readReport = async (id) => {
    try {
      return JSON.parse(await fsp.readFile(reportFile(id), 'utf8'));
    } catch {
      return null;
    }
  };

  /** Ensure every ready pull known to pulldesk is in the participation index. */
  const syncPulls = async () => {
    await ready();
    if (syncPromise) return syncPromise;
    syncPromise = (async () => {
      const pd = desk();
      if (!pd || typeof pd.allPulls !== 'function') return;
      const list = pd.allPulls();
      const liveIds = new Set();
      const todo = [];
      for (const p of list) {
        if (!p?.id || RESERVED_KEYS.has(p.id)) continue;
        liveIds.add(p.id);
        const existing = index.get(p.id);
        if (!existing || entryChanged(existing, p)) todo.push(p);
      }
      // Drop entries whose pull is no longer ready / present in pulldesk (C3).
      let changed = false;
      for (const id of [...index.keys()]) {
        if (!liveIds.has(id)) {
          index.delete(id);
          revisions.delete(id);
          changed = true;
        }
      }
      for (let i = 0; i < todo.length; i += READ_CONCURRENCY) {
        const batch = todo.slice(i, i + READ_CONCURRENCY);
        const revs = batch.map((p) => revisions.get(p.id) || 0);
        // eslint-disable-next-line no-await-in-loop
        const reports = await Promise.all(batch.map((p) => readReport(p.id)));
        batch.forEach((p, idx) => {
          // If onReport updated this pull while we were reading disk, keep onReport's fresher entry.
          if ((revisions.get(p.id) || 0) !== revs[idx]) return;
          const report = reports[idx];
          if (!report) return;
          const entry = buildEntry(p, report);
          if (!entry) return;
          index.set(p.id, entry);
          changed = true;
        });
      }
      if (changed) scheduleSave();
    })().finally(() => {
      syncPromise = null;
    });
    return syncPromise;
  };

  /** Warm the index in the background at server startup (never rejects). */
  const warm = () =>
    syncPulls().catch((error) => {
      log(`Initial index warm-up failed: ${error?.message || error}`);
    });

  /**
   * Which pulls are a guild run and which somebody's own: Map(id -> 'guild' |
   * 'personal'), for pulldesk.mjs. Mythic is judged by the same rule, apart from
   * Normal and Heroic. A pull whose raiders aren't known (no log yet) goes with
   * its night when that has only personal runs, and is otherwise left out of the
   * map. Null when there is no roster to judge by.
   * @param {{ id: string, startedAt: number, difficultyId: number }[]} pulls
   */
  const runsOf = async (pulls) => {
    await syncPulls();
    await members?.ready?.();
    const [configDoc, rosterDoc] = await Promise.all([
      collab.peek(CALENDAR_TYPE, CONFIG_ID),
      collab.peek(ROSTER_TYPE, ROSTER_ID),
    ]);
    const cards = Object.keys(isPlain(rosterDoc?.data?.players) ? rosterDoc.data.players : {}).length;
    if (!cards) return null;
    const tz = zoneOf(configDoc?.data ?? {});
    const resolve = makeResolver(rosterDoc.data, members);
    const nights = new Map();
    for (const p of pulls) {
      const key = `${raidDateOf(p.startedAt, tz)}:${mythicOf(p.difficultyId) === 16}`;
      if (!nights.has(key)) nights.set(key, []);
      nights.get(key).push({ id: p.id, participants: index.get(p.id)?.participants ?? [] });
    }
    const out = new Map();
    for (const list of nights.values()) {
      const known = list.filter((p) => p.participants.length > 0);
      const runs = guildRuns(known, resolve, neededFor(cards));
      for (const p of known) out.set(p.id, runs.has(p) ? 'guild' : 'personal');
      if (known.length && !runs.size) for (const p of list) out.set(p.id, 'personal');
    }
    return out;
  };

  /** Compute the AttendanceReport for [from, to) (epoch ms). */
  const report = async (from, to) => {
    await syncPulls();
    await members?.ready?.();
    const nowMs = now();
    const [configDoc, awayDoc, rosterDoc] = await Promise.all([
      collab.peek(CALENDAR_TYPE, CONFIG_ID),
      collab.peek(CALENDAR_TYPE, AWAY_ID),
      collab.peek(ROSTER_TYPE, ROSTER_ID),
    ]);
    const config = configDoc?.data ?? {};
    const away = awayDoc?.data ?? {};
    const roster = rosterDoc?.data ?? {};
    const tz = zoneOf(config);
    const marks = isPlain(config.marks) ? config.marks : {};
    const rosterPlayers = isPlain(roster.players) ? roster.players : {};
    const resolve = makeResolver(roster, members);

    // Attendance counts from a member's first sign-in to the app. Only those
    // with a limit are listed: null = their linked member never signed in. A
    // card linked to nobody has no start to know, so it counts every night.
    const starts = {};
    for (const [pid, card] of Object.entries(rosterPlayers)) {
      const discordId = isPlain(card) ? card.discordId : null;
      const at = discordId && members?.joinedAt ? members.joinedAt(discordId) : 0;
      if (at !== 0) starts[pid] = at;
    }
    const startedBy = (pid, ms) => !Object.hasOwn(starts, pid) || (starts[pid] !== null && ms >= starts[pid]);

    // Scheduled nights in [from, to), plus 1 day either side so a pull inside
    // [from, to) belonging to a nearby scheduled night isn't misfiled as unscheduled.
    const scheduled = nightsBetween(config, from, to);
    const nearby = nightsBetween(config, from - DAY, to + DAY);
    const activeNearby = nearby.filter((n) => !n.cancelled);
    const inRangeIds = new Set(scheduled.map((n) => n.id));

    const pullsByNight = new Map();
    for (const n of scheduled) pullsByNight.set(n.id, []);
    const unscheduledByDate = new Map();

    // Non-reset pulls whose timestamp could fall in any nearby night's window
    // or directly in [from, to).
    const minPull = from - DAY - WINDOW_BEFORE_MS;
    const maxPull = to + DAY + WINDOW_AFTER_MS;
    for (const [id, entry] of index) {
      if (entry.reset) continue;
      if (entry.startedAt < minPull || entry.startedAt > maxPull) continue;
      const matched = matchNightForPull(entry, activeNearby);
      if (matched) {
        if (inRangeIds.has(matched.id)) {
          pullsByNight.get(matched.id).push({ id, ...entry });
        }
        continue;
      }
      if (entry.startedAt >= from && entry.startedAt < to) {
        const date = raidDateOf(entry.startedAt, tz);
        let list = unscheduledByDate.get(date);
        if (!list) {
          list = [];
          unscheduledByDate.set(date, list);
        }
        list.push({ id, ...entry });
      }
    }

    // Peek signups/<week> once per week.
    const weeks = [...new Set(scheduled.filter((n) => !n.cancelled).map((n) => n.week))];
    const signupDocs = await Promise.all(weeks.map((w) => collab.peek(SIGNUPS_TYPE, w)));
    const signupsByWeek = new Map(weeks.map((w, i) => [w, signupDocs[i]?.data ?? null]));

    const nights = [];
    const needed = neededFor(Object.keys(rosterPlayers).length);

    for (const n of scheduled) {
      if (n.cancelled) {
        nights.push({
          nightId: n.id,
          date: n.date,
          startAt: n.startAt,
          endAt: n.endAt,
          difficultyId: n.difficultyId,
          cancelled: true,
          pulls: 0,
          encounters: [],
          wclPulls: 0,
          players: {},
          unmatched: [],
        });
        continue;
      }

      const nightPulls = guildPulls(pullsByNight.get(n.id) || [], resolve, needed);
      const summary = summarizePulls(nightPulls, resolve);
      const signups = signupsByWeek.get(n.week);
      const nightMarks = own(marks, n.id);
      const nightAnswers = own(signups?.nights, n.id);
      const notStarted = nowMs < n.startAt;
      const inProgress = !notStarted && nowMs < n.endAt + WINDOW_AFTER_MS;

      // Every player on the roster, plus any former player who still has a
      // signup or officer mark on this night.
      const pids = new Set(Object.keys(rosterPlayers));
      if (isPlain(nightAnswers)) {
        for (const pid of Object.keys(nightAnswers)) {
          if (!RESERVED_KEYS.has(pid)) pids.add(pid);
        }
      }
      if (isPlain(nightMarks)) {
        for (const pid of Object.keys(nightMarks)) {
          if (!RESERVED_KEYS.has(pid)) pids.add(pid);
        }
      }

      const players = {};
      const early = {};
      for (const pid of pids) {
        const { status } = statusFor(n, pid, signups, away);
        const pulls = summary.pidPulls.get(pid) || 0;
        const mark = own(nightMarks, pid);
        const marked = !notStarted && MARKS.includes(mark);

        if (!notStarted && !startedBy(pid, n.startAt)) {
          early[pid] = pulls;
          continue;
        }
        // Off the roster by now: only what we know about them is listed.
        if (!Object.hasOwn(rosterPlayers, pid) && !marked && pulls === 0 && status !== 'absent') continue;
        let result;
        if (notStarted) result = 'upcoming';
        else if (marked) result = MARK_RESULT[mark];
        else if (pulls > 0) result = 'attended';
        else if (inProgress) result = 'upcoming';
        else if (summary.pulls === 0) result = 'unknown';
        else if (status === 'absent') result = 'excused';
        else result = 'attended';

        players[pid] = { result, pulls, status, marked };
      }

      nights.push({
        nightId: n.id,
        date: n.date,
        startAt: n.startAt,
        endAt: n.endAt,
        difficultyId: n.difficultyId,
        cancelled: false,
        pulls: summary.pulls,
        encounters: summary.encounters,
        wclPulls: summary.wclPulls,
        players,
        early,
        unmatched: summary.unmatched,
      });
    }

    // Unscheduled nights: list ONLY cards that were in at least one pull there.
    for (const [date, all] of unscheduledByDate) {
      const list = guildPulls(all, resolve, needed);
      if (!list.length) continue;
      const summary = summarizePulls(list, resolve);
      let startAt = Infinity;
      let endAt = 0;
      for (const p of list) {
        if (p.startedAt < startAt) startAt = p.startedAt;
        const end = p.startedAt + (typeof p.duration === 'number' && p.duration > 0 ? p.duration * 1000 : 0);
        if (end > endAt) endAt = end;
      }
      const players = {};
      for (const [pid, pulls] of summary.pidPulls) {
        if (pulls > 0) {
          players[pid] = { result: 'attended', pulls, status: 'pending', marked: false };
        }
      }
      nights.push({
        nightId: null,
        date,
        startAt,
        endAt: Math.max(startAt, endAt),
        difficultyId: dominantDifficulty(list),
        cancelled: false,
        pulls: summary.pulls,
        encounters: summary.encounters,
        wclPulls: summary.wclPulls,
        players,
        unmatched: summary.unmatched,
      });
    }

    nights.sort(
      (a, b) =>
        a.startAt - b.startAt ||
        (a.nightId === null ? 1 : 0) - (b.nightId === null ? 1 : 0) ||
        String(a.nightId ?? a.date).localeCompare(String(b.nightId ?? b.date)),
    );

    return {
      from,
      to,
      computedAt: nowMs,
      starts,
      nights,
    };
  };

  const handle = async (req, res, rest, { json, fail, url }) => {
    if (req.method !== 'GET' || rest.length !== 0) {
      return fail(res, 404, 'Unknown API route');
    }
    const from = parseEpoch(url?.searchParams?.get('from'));
    const to = parseEpoch(url?.searchParams?.get('to'));
    if (from === null || to === null || to <= from) {
      return fail(res, 400, 'Expected ?from=<ms>&to=<ms> with to > from');
    }
    if (to - from > MAX_RANGE_MS) {
      return fail(res, 400, `Range can be at most ${MAX_RANGE_DAYS} days`);
    }
    return json(res, 200, await report(from, to));
  };

  return {
    handle,
    report,
    runsOf,
    onReport,
    warm,
    ready,
    flush,
    close,
  };
};
