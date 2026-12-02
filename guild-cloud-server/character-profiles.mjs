// [RoomFortyRecorder] The roster's team report (WoWUtils wave 3): what we know
// about each roster character, from three sources:
//
//   - the Battle.net armory (Blizzard Profile API, client credentials, the
//     same GUILD_CLOUD_BLIZZARD_* settings as journal.mjs): item level, every
//     equipped item with its enchant, sockets, gems, tier and upgrade track,
//     last log-in and the current Mythic+ rating;
//   - Raider.io (no key): rating, the current raid's progress and the keys
//     done this week;
//   - the guild's own pulls (pull desk): bosses killed this raid week, the
//     gear in the newest pull a character was in (the fallback for the armory)
//     and the Great Vault estimate.
//
// The armory and Raider.io answers are cached in <storage>/roster/profiles.json
// (a refresh runs in the background: at most one at a time, three requests in
// flight, every request with a timeout, a whole refresh capped). The pulls are
// read when the report is built (and kept for two minutes). Shapes:
// docs/Roster.md and src/renderer/roster/model.ts in the app.
import path from 'node:path';
import { characterKey } from './members.mjs';
import { weekOf } from './plans.mjs';
import { readJsonSafe, writeJsonSafe } from './safe-json.mjs';
import { ENCHANT_SLOTS } from './consumables.mjs';

export const LIMITS = {
  chars: 200, // characters in one refresh
  inFlight: 3, // requests at once
  requestMs: 15000,
  retries: 2, // after the first try, on 429 / 5xx / network errors
  refreshMs: 10 * 60 * 1000, // one refresh, start to finish
  wholeEveryMs: 5 * 60 * 1000, // a manual refresh of the whole roster
  keyEveryMs: 60 * 1000, // a manual refresh of one character
  keysMax: 20, // characters named in one request
  backgroundEveryMs: 4 * 60 * 60 * 1000,
  firstDelayMs: 2 * 60 * 1000,
  checkEveryMs: 15 * 60 * 1000,
  addedDelayMs: 20 * 1000, // after a character is added to the roster
  logScanReports: 40, // newest pulls read for a character's gear
  logMemoMs: 2 * 60 * 1000,
  responseMax: 2_000_000, // bytes read from one answer
  lookupsPer10Min: 20, // characters looked up because the roster changed
};

const SLOT_KEYS = [
  'HEAD', 'NECK', 'SHOULDER', 'BACK', 'CHEST', 'WRIST', 'HANDS', 'WAIST', 'LEGS', 'FEET',
  'FINGER_1', 'FINGER_2', 'TRINKET_1', 'TRINKET_2', 'MAIN_HAND', 'OFF_HAND',
];
// Slots that take an enchant this expansion (off hand only when it is a weapon).
const ENCHANT_KEYS = new Set(['HEAD', 'SHOULDER', 'CHEST', 'LEGS', 'FEET', 'FINGER_1', 'FINGER_2', 'MAIN_HAND']);
const TIER_KEYS = new Set(['HEAD', 'SHOULDER', 'CHEST', 'HANDS', 'LEGS']);
// COMBATANT_INFO's slot order -> our slots (3 shirt and 18 tabard are not gear).
const LOG_SLOT = {
  0: 'HEAD', 1: 'NECK', 2: 'SHOULDER', 4: 'CHEST', 5: 'WAIST', 6: 'LEGS', 7: 'FEET', 8: 'WRIST', 9: 'HANDS',
  10: 'FINGER_1', 11: 'FINGER_2', 12: 'TRINKET_1', 13: 'TRINKET_2', 14: 'BACK', 15: 'MAIN_HAND', 16: 'OFF_HAND',
};
const LOG_ENCHANT_INDEXES = new Set(ENCHANT_SLOTS.map((s) => s.index));
const CLASS_TOKEN_OF_NAME = {
  'death knight': 'DEATHKNIGHT', 'demon hunter': 'DEMONHUNTER', druid: 'DRUID', evoker: 'EVOKER', hunter: 'HUNTER',
  mage: 'MAGE', monk: 'MONK', paladin: 'PALADIN', priest: 'PRIEST', rogue: 'ROGUE', shaman: 'SHAMAN',
  warlock: 'WARLOCK', warrior: 'WARRIOR',
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

// ---- Names -------------------------------------------------------------------------

// Realms whose real slug has no dash where the capitals suggest one.
const JOINED = new Set(['kelthuzad', 'malganis', 'dathremar', 'quelthalas', 'moknathal', 'amanthul', 'jubeithos', 'draktharon', 'altarofstorms']);

/**
 * The Blizzard / Raider.io slug for a realm as the roster or the log writes it:
 * "Area 52" -> area-52, "Zul'jin" -> zuljin, "Twisting Nether" and the log's
 * "TwistingNether" -> twisting-nether, "Area52" -> area-52, "Azjol-Nerub" ->
 * azjol-nerub, "Kel'Thuzad" / "KelThuzad" -> kelthuzad.
 */
export const realmSlug = (realm) => {
  let text = String(realm ?? '').trim().replace(/['’`]/g, '');
  if (!text) return '';
  // Run-together words: split before a capital that follows a lower-case letter, and before digits.
  text = text.replace(/([a-z])([A-Z])/g, '$1-$2').replace(/([A-Za-z])([0-9])/g, '$1-$2');
  let slug = text.toLowerCase().replace(/\s+/g, '-').replace(/-{2,}/g, '-').replace(/^-|-$/g, '');
  const joined = slug.replace(/-/g, '');
  if (JOINED.has(joined)) slug = joined;
  return slug;
};

/** A slug that is safe to put in a URL path (what Blizzard and Raider.io use), or false. */
export const slugOk = (slug) => /^[a-z0-9-]{1,40}$/.test(slug);

// ---- Parsing the answers -----------------------------------------------------------

const slotKeyOf = (type) => (SLOT_KEYS.includes(type) ? type : null);

/** A Blizzard equipment answer -> GearItem[] (model.ts), one per slot that holds an item. */
export const parseEquipment = (answer) => {
  const out = [];
  const items = Array.isArray(answer?.equipped_items) ? answer.equipped_items : [];
  const taken = new Set();
  for (const it of items.slice(0, 40)) {
    const slot = slotKeyOf(it?.slot?.type);
    if (!slot || !isPlain(it) || taken.has(slot)) continue;
    taken.add(slot);
    const enchants = (Array.isArray(it.enchantments) ? it.enchantments : []).filter(
      (e) => !e?.enchantment_slot?.type || e.enchantment_slot.type === 'PERMANENT',
    );
    const enchantText = enchants.length
      ? String(enchants[0].display_string ?? '').replace(/^Enchanted:\s*/i, '').trim().slice(0, 120)
      : null;
    const sockets = Array.isArray(it.sockets) ? it.sockets : [];
    const typeOf = it.inventory_type?.type;
    // The off hand takes an enchant when it holds a weapon (anything but a shield or a held item).
    const enchantable = slot === 'OFF_HAND' ? typeof typeOf === 'string' && typeOf !== 'SHIELD' && typeOf !== 'HOLDABLE' : ENCHANT_KEYS.has(slot);
    const track = String(it.name_description?.display_string ?? '');
    out.push({
      slot,
      itemId: Number(it.item?.id) || 0,
      ilvl: Number(it.level?.value) || 0,
      name: typeof it.name === 'string' && it.name ? it.name.slice(0, 100) : null,
      quality: typeof it.quality?.type === 'string' ? it.quality.type : null,
      track: /\d+\s*\/\s*\d+/.test(track) ? track.slice(0, 40) : null,
      enchant: enchantText,
      enchantable,
      sockets: Math.min(sockets.length, 6),
      gems: sockets.slice(0, 6).filter((s) => s?.item).length,
      tier: TIER_KEYS.has(slot) && Boolean(it.set?.item_set),
    });
  }
  return out.sort((a, b) => SLOT_KEYS.indexOf(a.slot) - SLOT_KEYS.indexOf(b.slot));
};

/** What a gear list is missing: slots with no enchant, sockets with no gem. */
export const missingOf = (gear) => ({
  enchants: gear.filter((g) => g.enchantable && g.enchant === null).map((g) => g.slot),
  sockets: gear.reduce((sum, g) => sum + Math.max(0, g.sockets - g.gems), 0),
});

/** Raider.io's profile answer -> what the report keeps. */
export const parseRaiderio = (answer) => {
  const score = num(answer?.mythic_plus_scores_by_season?.[0]?.scores?.all);
  const runs = Array.isArray(answer?.mythic_plus_weekly_highest_level_runs) ? answer.mythic_plus_weekly_highest_level_runs : [];
  const levels = runs.map((r) => Number(r?.mythic_level)).filter((n) => Number.isFinite(n) && n > 0).sort((a, b) => b - a);
  // The newest raid is the last tier Raider.io lists.
  const tiers = isPlain(answer?.raid_progression) ? Object.values(answer.raid_progression) : [];
  const tier = tiers.length ? tiers[tiers.length - 1] : null;
  const count = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  return {
    rating: score === null ? 0 : Math.round(score),
    weekRuns: levels.length,
    weekBest: levels.slice(0, 8),
    raid: isPlain(tier)
      ? {
          summary: String(tier.summary ?? '').slice(0, 20),
          normal: count(tier.normal_bosses_killed),
          heroic: count(tier.heroic_bosses_killed),
          mythic: count(tier.mythic_bosses_killed),
          total: count(tier.total_bosses),
        }
      : null,
  };
};

/** The Great Vault estimate: raid kills 2/4/6 and keys 1/4/8 open 1/2/3 slots. */
export const vaultOf = (kills, keys) => {
  const slots = (n, steps) => steps.filter((s) => n >= s).length;
  return { raid: slots(kills, [2, 4, 6]), dungeons: slots(keys, [1, 4, 8]) };
};

// ---- The pulls (our own logs) ------------------------------------------------------

const GEAR_SUM_SLOTS = 16;

/** One raider's compact gear from a report (`[index, itemId, ilvl, enchantId, gems]`) -> log entry. */
export const gearFromLog = (player, names = {}) => {
  if (Array.isArray(player.gear) && player.gear.length) {
    const gear = [];
    for (const [index, itemId, ilvl, enchantId, held] of player.gear) {
      const slot = LOG_SLOT[index];
      if (!slot) continue;
      const info = names[itemId];
      gear.push({
        slot,
        itemId,
        ilvl,
        name: info?.name || null,
        quality: info?.quality || null,
        track: null,
        enchant: LOG_ENCHANT_INDEXES.has(index) && enchantId > 0 ? '' : LOG_ENCHANT_INDEXES.has(index) ? null : enchantId > 0 ? '' : null,
        // The log lists gems, not sockets: an empty socket looks like none.
        enchantable: LOG_ENCHANT_INDEXES.has(index),
        sockets: held,
        gems: held,
        tier: false,
      });
    }
    gear.sort((a, b) => SLOT_KEYS.indexOf(a.slot) - SLOT_KEYS.indexOf(b.slot));
    const bySlot = new Map(gear.map((g) => [g.slot, g]));
    let sum = gear.reduce((s, g) => s + g.ilvl, 0);
    // A two-hander counts twice, as the game does.
    if (bySlot.has('MAIN_HAND') && !bySlot.has('OFF_HAND')) sum += bySlot.get('MAIN_HAND').ilvl;
    return { gear, ilvl: gear.length ? Math.round(sum / GEAR_SUM_SLOTS) : null, missingEnchants: null };
  }
  // A report from before the roster kept gear: only which enchant slots were bare.
  const slotOf = { Head: 'HEAD', Shoulders: 'SHOULDER', Chest: 'CHEST', Legs: 'LEGS', Boots: 'FEET', Weapon: 'MAIN_HAND' };
  const rings = ['FINGER_1', 'FINGER_2'];
  const missingEnchants = [];
  for (const e of Array.isArray(player.enchants) ? player.enchants : []) {
    const key = e.slot === 'Ring' ? rings.shift() : slotOf[e.slot];
    if (e.ok === false && key) missingEnchants.push(key);
  }
  return { gear: [], ilvl: null, missingEnchants };
};

// ---- The service -------------------------------------------------------------------

/**
 * @param {object} options
 * @param {string} options.storage the server's storage folder
 * @param {object} [options.env]
 * @param {() => object} [options.pullDesk] the pull desk (pullsFor, rosterOf, prepOf, itemInfo)
 * @param {object} [options.members] members.mjs (allCharacters: realms of characters seen without one)
 * @param {() => Promise<{key,name,realm,status}[]>} [options.rosterChars] the roster's characters (not inactive)
 * @param {() => void} [options.onUpdate] called when a refresh finishes (the live event)
 */
export const createCharacterProfiles = ({
  storage,
  env = {},
  pullDesk = () => null,
  members = null,
  rosterChars = async () => [],
  onUpdate = () => {},
  fetchImpl = fetch,
  now = Date.now,
  log = console.log,
  warn = console.warn,
  limits = {},
} = {}) => {
  const L = { ...LIMITS, ...limits };
  const file = path.join(storage, 'roster', 'profiles.json');
  const clientId = env.GUILD_CLOUD_BLIZZARD_CLIENT_ID || '';
  const clientSecret = env.GUILD_CLOUD_BLIZZARD_CLIENT_SECRET || '';
  const region = String(env.GUILD_CLOUD_BLIZZARD_REGION || 'us').toLowerCase();
  const apiBase = env.GUILD_CLOUD_BLIZZARD_API || `https://${region}.api.blizzard.com`;
  const oauthUrl = env.GUILD_CLOUD_BLIZZARD_OAUTH || 'https://oauth.battle.net/token';
  const raiderioBase = env.GUILD_CLOUD_RAIDERIO_API || 'https://raider.io/api/v1';
  const armoryOn = Boolean(clientId && clientSecret);

  /** { chars: { key: { armory, raiderio } }, updatedAt, sources } */
  let state = { v: 1, updatedAt: null, lastFullAt: null, sources: { armory: armoryOn ? 'ok' : 'off', raiderio: 'pending' }, chars: {} };
  let loaded = null;
  let running = null; // the refresh in progress
  let closed = false;
  let startTimer = null;
  let addedTimer = null;
  let saveQueue = Promise.resolve();
  let lastWholeAt = 0; // a manual refresh of the whole roster
  const lastKeyAt = new Map(); // key -> a manual refresh of that character
  let logMemo = null;
  let again = false; // the roster changed while a refresh ran
  const lookups = []; // when characters were looked up because the roster changed (epoch ms)

  const load = () => {
    loaded ??= (async () => {
      try {
        const { value } = await readJsonSafe(file, { log: warn });
        if (isPlain(value) && isPlain(value.chars)) {
          state = {
            v: 1,
            updatedAt: num(value.updatedAt),
            lastFullAt: num(value.lastFullAt),
            sources: { armory: armoryOn ? value.sources?.armory === 'error' ? 'error' : 'ok' : 'off', raiderio: value.sources?.raiderio === 'ok' || value.sources?.raiderio === 'error' ? value.sources.raiderio : 'pending' },
            chars: value.chars,
          };
        }
      } catch {
        // No file yet, or none readable: start empty.
      }
    })();
    return loaded;
  };
  const save = () => {
    saveQueue = saveQueue.then(() => writeJsonSafe(file, state)).catch((error) => warn('[roster] Could not save profiles.json', error.message));
    return saveQueue;
  };

  // ---- Requests ---------------------------------------------------------------------

  let slots = L.inFlight;
  const waiting = [];
  const acquire = () =>
    slots > 0
      ? ((slots -= 1), Promise.resolve())
      : new Promise((resolve) => waiting.push(resolve));
  const release = () => {
    const next = waiting.shift();
    if (next) next();
    else slots += 1;
  };

  /** One HTTP GET with a timeout and a small retry. Resolves { status, body } (body null when not JSON); 404 and 400 are answers. */
  const request = async (url, headers = {}, signal = null) => {
    let last = null;
    for (let attempt = 0; attempt <= L.retries; attempt += 1) {
      if (closed || signal?.aborted) throw new Error('Stopped');
      // eslint-disable-next-line no-await-in-loop
      await acquire();
      let response = null;
      try {
        // eslint-disable-next-line no-await-in-loop
        response = await fetchImpl(url, {
          headers: { Accept: 'application/json', ...headers },
          signal: AbortSignal.timeout(L.requestMs),
        });
        if (response.status === 429 || response.status >= 500) {
          last = new Error(`HTTP ${response.status}`);
          last.status = response.status;
        } else {
          // eslint-disable-next-line no-await-in-loop
          const text = await response.text();
          if (text.length > L.responseMax) throw new Error('The answer was too large');
          let body = null;
          try {
            body = JSON.parse(text);
          } catch {
            body = null;
          }
          return { status: response.status, ok: response.ok, body };
        }
      } catch (error) {
        last = error;
        last.status = last.status ?? 0;
      } finally {
        release();
      }
      if (attempt < L.retries) {
        const retryAfter = Number(response?.headers?.get?.('retry-after'));
        // eslint-disable-next-line no-await-in-loop
        await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter * 1000, 5000) : L.retryMs ?? 800 * (attempt + 1));
      }
    }
    throw last;
  };

  // Blizzard sign-in: one at a time, kept until it expires.
  let token = null;
  let tokenExpires = 0;
  let tokenRequest = null;
  const getToken = async () => {
    if (token && now() < tokenExpires - 60000) return token;
    tokenRequest ??= (async () => {
      await acquire();
      let response;
      try {
        response = await fetchImpl(oauthUrl, {
          method: 'POST',
          headers: {
            Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: 'grant_type=client_credentials',
          signal: AbortSignal.timeout(L.requestMs),
        });
      } finally {
        release();
      }
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.access_token) {
        throw Object.assign(new Error(`Blizzard sign-in failed (${response.status}). Check GUILD_CLOUD_BLIZZARD_CLIENT_ID and GUILD_CLOUD_BLIZZARD_CLIENT_SECRET.`), { fatal: true });
      }
      token = data.access_token;
      tokenExpires = now() + (Number(data.expires_in) || 3600) * 1000;
      return token;
    })().finally(() => {
      tokenRequest = null;
    });
    return tokenRequest;
  };

  /** GET a Profile API path. null on 404. Throws { fatal } when the keys are refused. */
  const armoryGet = async (route, signal) => {
    const url = `${apiBase}${route}?namespace=profile-${region}&locale=en_US`;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      // eslint-disable-next-line no-await-in-loop
      const bearer = await getToken();
      // eslint-disable-next-line no-await-in-loop
      const res = await request(url, { Authorization: `Bearer ${bearer}` }, signal);
      if (res.status === 404) return null;
      if (res.status === 401 && attempt === 0) {
        token = null;
        continue;
      }
      if (res.status === 401 || res.status === 403) {
        throw Object.assign(new Error(`Blizzard refused the request (${res.status}). Check the API keys in the server .env.`), { fatal: true });
      }
      if (!res.ok) throw new Error(`Blizzard answered ${res.status}`);
      return res.body;
    }
    return null;
  };

  const armoryChar = async (name, realm, signal) => {
    const base = `/profile/wow/character/${encodeURIComponent(realmSlug(realm))}/${encodeURIComponent(name.toLowerCase())}`;
    const summary = await armoryGet(base, signal);
    if (!summary) return { notFound: true };
    const [equipment, mplus] = await Promise.all([armoryGet(`${base}/equipment`, signal), armoryGet(`${base}/mythic-keystone-profile`, signal)]);
    const gear = parseEquipment(equipment);
    return {
      data: {
        ilvl: num(summary.equipped_item_level) ?? num(summary.average_item_level),
        class: CLASS_TOKEN_OF_NAME[String(summary.character_class?.name ?? '').toLowerCase()] ?? '',
        specId: Number(summary.active_spec?.id) || 0,
        lastLogin: num(summary.last_login_timestamp),
        gear,
        tier: gear.filter((g) => g.tier).length,
        rating: num(mplus?.current_mythic_rating?.rating) === null ? null : Math.round(mplus.current_mythic_rating.rating),
      },
    };
  };

  const raiderioChar = async (name, realm, signal) => {
    const region2 = encodeURIComponent(region);
    const url =
      `${raiderioBase}/characters/profile?region=${region2}&realm=${encodeURIComponent(realmSlug(realm))}&name=${encodeURIComponent(name)}` +
      '&fields=mythic_plus_scores_by_season:current,raid_progression,mythic_plus_weekly_highest_level_runs';
    const res = await request(url, {}, signal);
    // Raider.io answers 400 for a character it doesn't know.
    if (res.status === 404 || res.status === 400) return { notFound: true };
    if (!res.ok || !isPlain(res.body)) throw new Error(`Raider.io answered ${res.status}`);
    return { data: parseRaiderio(res.body) };
  };

  // ---- A refresh --------------------------------------------------------------------

  const realmOf = (c) => {
    if (c.realm) return c.realm;
    const matches = (members?.allCharacters?.() ?? []).filter((m) => m.name.toLowerCase() === c.name.toLowerCase());
    return matches.length === 1 ? matches[0].realm || '' : '';
  };

  /**
   * Fetch both sources for these characters ([{ key, name, realm }]). Resolves
   * when done; never rejects. One at a time: asking while one runs shares it.
   */
  const refreshNow = (chars, { full = false } = {}) => {
    if (running) return running;
    const list = chars.slice(0, L.chars);
    const control = new AbortController();
    const deadline = setTimeout(() => control.abort(), L.refreshMs);
    deadline.unref?.();
    const started = now();
    running = (async () => {
      await load();
      const stats = { armory: 0, raiderio: 0, errors: 0, armoryFail: 0, raiderioFail: 0, armoryTried: 0, raiderioTried: 0 };
      const down = { armory: null, raiderio: null }; // a message once a source stops answering
      let consecutive = { armory: 0, raiderio: 0 };
      const queue = [...list];
      const one = async (c) => {
        const realm = realmOf(c);
        const entry = (state.chars[c.key] ??= {});
        if (!realm) {
          const message = 'Add the realm to look this character up';
          for (const src of ['armory', 'raiderio']) entry[src] = { ...(entry[src] ?? {}), error: message, errorAt: now() };
          stats.errors += 1;
          return;
        }
        if (!slugOk(realmSlug(realm)) || !c.name || c.name.length > 24) {
          for (const src of ['armory', 'raiderio']) entry[src] = { ...(entry[src] ?? {}), error: "That realm name can't be looked up", errorAt: now() };
          stats.errors += 1;
          return;
        }
        const attempt = async (src, fn, enabled) => {
          if (!enabled || down[src]) return;
          stats[`${src}Tried`] += 1;
          try {
            const got = await fn(c.name, realm, control.signal);
            consecutive[src] = 0;
            if (got.notFound) {
              entry[src] = { at: now(), data: null, error: src === 'armory' ? 'Not found on the armory' : 'Not found on Raider.io' };
              stats.errors += 1;
            } else {
              entry[src] = { at: now(), data: got.data };
              stats[src] += 1;
            }
          } catch (error) {
            if (control.signal.aborted) return;
            stats[`${src}Fail`] += 1;
            consecutive[src] += 1;
            // Keep the old data; say why it is old.
            entry[src] = { ...(entry[src] ?? {}), error: src === 'armory' ? "Couldn't reach the armory" : "Couldn't reach Raider.io", errorAt: now() };
            stats.errors += 1;
            if (error.fatal || consecutive[src] >= 3) down[src] = error.fatal ? error.message : `${src === 'armory' ? 'Blizzard' : 'Raider.io'} isn't answering (${error.message})`;
          }
        };
        await Promise.all([attempt('armory', armoryChar, armoryOn), attempt('raiderio', raiderioChar, true)]);
      };
      const workers = Array.from({ length: Math.min(L.inFlight, queue.length) }, async () => {
        while (queue.length && !closed && !control.signal.aborted) {
          // eslint-disable-next-line no-await-in-loop
          await one(queue.shift());
        }
      });
      await Promise.all(workers);

      if (!armoryOn) state.sources.armory = 'off';
      else state.sources.armory = stats.armoryTried && stats.armoryFail && !stats.armory ? 'error' : 'ok';
      if (stats.raiderioTried) state.sources.raiderio = stats.raiderioFail && !stats.raiderio ? 'error' : 'ok';
      if (down.armory) warn(`[roster] Armory: ${down.armory}`);
      else if (!armoryOn && list.length) log('[roster] No Blizzard API keys: the report uses Raider.io and our own logs only');
      if (down.raiderio) warn(`[roster] Raider.io: ${down.raiderio}`);
      if (control.signal.aborted && queue.length) warn(`[roster] A refresh ran out of time with ${queue.length} characters left`);

      // Characters that left the roster are forgotten (the file stays small).
      const live = new Set((await rosterChars().catch(() => [])).map((c) => c.key));
      if (live.size) for (const key of Object.keys(state.chars)) if (!live.has(key)) delete state.chars[key];
      state.updatedAt = now();
      if (full && !control.signal.aborted) state.lastFullAt = state.updatedAt;
      logMemo = null;
      await save();
      log(`[roster] Refreshed ${list.length} characters (armory ${stats.armory}, raider.io ${stats.raiderio}, errors ${stats.errors}) in ${Math.round((now() - started) / 1000)}s`);
      try {
        onUpdate();
      } catch {
        // A listener's problem.
      }
    })()
      .catch((error) => warn('[roster] A refresh failed', error?.message || error))
      .finally(() => {
        clearTimeout(deadline);
        running = null;
        // Characters added while this ran are looked up now.
        if (again && !closed) {
          again = false;
          rosterChanged();
        }
      });
    return running;
  };

  /** What the officer's Refresh button may do now: { ok, queued?, nextRefreshAt, message? }. */
  const refresh = async (chars, keys = null) => {
    await load();
    const at = now();
    const byKey = new Map(chars.map((c) => [c.key, c]));
    if (keys && keys.length) {
      const wanted = [...new Set(keys)];
      if (wanted.length > L.keysMax) return { ok: false, status: 400, message: `Pick at most ${L.keysMax} characters to refresh` };
      const unknown = wanted.filter((k) => !byKey.has(k));
      if (unknown.length) return { ok: false, status: 400, message: "Those characters aren't on the roster" };
      const recent = wanted.filter((k) => at - (lastKeyAt.get(k) ?? 0) < L.keyEveryMs);
      if (recent.length) {
        const next = Math.max(...recent.map((k) => lastKeyAt.get(k) + L.keyEveryMs));
        return { ok: false, status: 429, message: `That character was refreshed a moment ago. Try again in ${Math.ceil((next - at) / 1000)} seconds.`, nextRefreshAt: next };
      }
      if (running) return { ok: true, queued: 0, running: true, nextRefreshAt: nextRefreshAt() };
      wanted.forEach((k) => lastKeyAt.set(k, at));
      // Remember a bounded number of keys.
      while (lastKeyAt.size > 500) lastKeyAt.delete(lastKeyAt.keys().next().value);
      void refreshNow(wanted.map((k) => byKey.get(k)));
      return { ok: true, queued: running ? wanted.length : 0, nextRefreshAt: nextRefreshAt() };
    }
    // A refresh is already running: it counts, and no lockout starts.
    if (running) return { ok: true, queued: 0, running: true, nextRefreshAt: nextRefreshAt() };
    if (lastWholeAt && at - lastWholeAt < L.wholeEveryMs) {
      const next = lastWholeAt + L.wholeEveryMs;
      return { ok: false, status: 429, message: `The roster was refreshed a moment ago. Try again in ${Math.ceil((next - at) / 60000)} minutes.`, nextRefreshAt: next };
    }
    lastWholeAt = at;
    void refreshNow(chars, { full: true });
    return { ok: true, queued: Math.min(chars.length, L.chars), nextRefreshAt: nextRefreshAt() };
  };

  const nextRefreshAt = () => (lastWholeAt && lastWholeAt + L.wholeEveryMs > now() ? lastWholeAt + L.wholeEveryMs : null);

  // ---- Background -------------------------------------------------------------------

  const tick = async () => {
    if (closed) return;
    try {
      await load();
      const chars = await rosterChars();
      if (chars.length && !running && now() - (state.lastFullAt ?? 0) >= L.backgroundEveryMs) await refreshNow(chars, { full: true });
    } catch (error) {
      warn('[roster] Background refresh failed', error?.message || error);
    }
    if (!closed) {
      startTimer = setTimeout(tick, L.checkEveryMs);
      startTimer.unref?.();
    }
  };

  /** Start the background refresh (the first about two minutes after the server starts). */
  const start = () => {
    if (startTimer || closed) return;
    startTimer = setTimeout(tick, L.firstDelayMs);
    startTimer.unref?.();
  };

  /** The roster changed: look up characters nobody has fetched yet, soon (one request burst, not per edit). */
  const rosterChanged = () => {
    if (closed) return;
    clearTimeout(addedTimer);
    addedTimer = setTimeout(async () => {
      if (running) {
        again = true; // looked up when the refresh in progress finishes
        return;
      }
      try {
        await load();
        const fresh = (await rosterChars()).filter((c) => !state.chars[c.key]?.armory && !state.chars[c.key]?.raiderio);
        // At most `lookupsPer10Min` characters this way, however often the roster is edited.
        const t = now();
        while (lookups.length && t - lookups[0] > 10 * 60000) lookups.shift();
        const room = Math.max(0, L.lookupsPer10Min - lookups.length);
        const batch = fresh.slice(0, room);
        if (fresh.length > batch.length && lookups.length) {
          addedTimer = setTimeout(rosterChanged, Math.max(1000, lookups[0] + 10 * 60000 - t + 1000));
          addedTimer.unref?.();
        }
        if (batch.length) {
          batch.forEach(() => lookups.push(t));
          await refreshNow(batch);
        }
      } catch (error) {
        warn('[roster] Looking up new characters failed', error?.message || error);
      }
    }, L.addedDelayMs);
    addedTimer.unref?.();
  };

  // ---- The pulls --------------------------------------------------------------------

  /** name (lower case) -> { week: [...], seenAt, log: { gear, ilvl, missingEnchants } | null } for the wanted names. */
  const readLogs = async (wanted) => {
    const desk = pullDesk();
    const out = new Map([...wanted].map((n) => [n, { week: [], seenAt: null, log: null }]));
    if (!desk?.pullsFor) return out;
    const pulls = desk.pullsFor().filter((p) => !p.reset).sort((a, b) => b.startedAt - a.startedAt);
    const thisWeek = weekOf(now());

    // Kills this raid week, once per boss and difficulty.
    const seenKill = new Map(); // name -> Set
    for (const p of pulls) {
      if (p.result !== 'kill' || weekOf(p.startedAt) !== thisWeek) continue;
      // eslint-disable-next-line no-await-in-loop
      const roster = await desk.rosterOf?.(p.id);
      for (const person of roster ?? []) {
        const name = String(person?.name ?? '').trim().toLowerCase();
        const entry = out.get(name);
        if (!entry) continue;
        const id = `${p.encounterId}-${p.difficultyId}`;
        const set = seenKill.get(name) ?? new Set();
        if (set.has(id)) continue;
        set.add(id);
        seenKill.set(name, set);
        entry.week.push({ encounterId: p.encounterId, name: p.encounterName || `Boss ${p.encounterId}`, difficultyId: p.difficultyId });
      }
    }

    // Gear: the newest pull each character was in with a report.
    const missing = new Set(out.keys());
    let read = 0;
    const wantedItems = new Set();
    const found = [];
    for (const p of pulls) {
      if (!missing.size || read >= L.logScanReports) break;
      read += 1;
      // eslint-disable-next-line no-await-in-loop
      const players = await desk.prepOf?.(p.id);
      for (const player of players ?? []) {
        const name = String(player?.name ?? '').trim().toLowerCase();
        if (!missing.has(name)) continue;
        missing.delete(name);
        found.push({ name, p, player });
        for (const it of player.gear ?? []) wantedItems.add(it[1]);
      }
    }
    const names = wantedItems.size ? await desk.itemInfo?.([...wantedItems]).catch(() => ({})) : {};
    for (const { name, p, player } of found) {
      const entry = out.get(name);
      entry.seenAt = p.startedAt;
      entry.log = gearFromLog(player, names ?? {});
    }
    return out;
  };

  const logsFor = (wanted) => {
    const fresh = logMemo && now() - logMemo.at < L.logMemoMs && [...wanted].every((n) => logMemo.names.has(n));
    if (fresh) return logMemo.promise;
    const promise = readLogs(wanted).catch((error) => {
      warn('[roster] Reading the pulls failed', error?.message || error);
      return new Map();
    });
    logMemo = { at: now(), names: new Set(wanted), promise };
    return promise;
  };

  // ---- The report -------------------------------------------------------------------

  /** `RosterReport` (model.ts) for the roster's characters ([{ key, name, realm, class, spec }], not inactive). */
  const report = async (chars) => {
    await load();
    const logs = await logsFor(new Set(chars.map((c) => c.name.toLowerCase())));
    const characters = chars.map((c) => {
      const entry = state.chars[c.key] ?? {};
      const armory = entry.armory?.data ?? null;
      const rio = entry.raiderio?.data ?? null;
      const fromLog = logs.get(c.name.toLowerCase()) ?? { week: [], seenAt: null, log: null };
      const useArmory = Boolean(armory && armory.gear.length);
      const gear = useArmory ? armory.gear : fromLog.log?.gear ?? [];
      const missing = useArmory || fromLog.log?.gear.length ? missingOf(gear) : { enchants: fromLog.log?.missingEnchants ?? [], sockets: 0 };
      const mplusRating = rio ? rio.rating : armory?.rating ?? null;
      const errors = [entry.armory?.error, entry.raiderio?.error].filter(Boolean);
      // A source's own "couldn't reach" is only worth saying when we have nothing else.
      return {
        key: c.key,
        name: c.name,
        realm: c.realm,
        class: c.class || armory?.class || '',
        specId: c.spec || armory?.specId || 0,
        ilvl: armory?.ilvl ?? fromLog.log?.ilvl ?? null,
        gear,
        // null when unknown (gear read from the logs has no set information).
        tier: useArmory ? armory.tier : null,
        missing,
        mplus: mplusRating === null || mplusRating === undefined ? null : { rating: mplusRating, weekRuns: rio?.weekRuns ?? 0, weekBest: rio?.weekBest ?? [] },
        raid: rio?.raid ?? null,
        week: fromLog.week,
        vault: vaultOf(new Set(fromLog.week.map((w) => w.encounterId)).size, rio?.weekRuns ?? 0),
        lastLogin: armory?.lastLogin ?? null,
        sources: { armory: entry.armory?.at ?? null, raiderio: entry.raiderio?.at ?? null, log: fromLog.seenAt },
        errors: [...new Set(errors)],
      };
    });
    return {
      updatedAt: state.updatedAt,
      refreshing: Boolean(running),
      nextRefreshAt: nextRefreshAt(),
      sources: { armory: armoryOn ? state.sources.armory : 'off', raiderio: state.sources.raiderio },
      characters,
    };
  };

  const close = () => {
    closed = true;
    clearTimeout(startTimer);
    clearTimeout(addedTimer);
    startTimer = null;
    addedTimer = null;
    return Promise.all([running, saveQueue]).then(() => {});
  };

  const flush = async () => {
    await saveQueue;
  };

  return { start, close, flush, report, refresh, refreshNow, rosterChanged, isRunning: () => Boolean(running), ready: load, file, characterKey };
};

