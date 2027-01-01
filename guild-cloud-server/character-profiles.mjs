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
  lookupWindowMs: 10 * 60 * 1000, // the window `lookupsPer10Min` counts in
  followUpPadMs: 1000, // wait this long past the window before looking up the overflow
  tokenMax: 64_000, // bytes read from the sign-in answer
  guildEveryMs: 6 * 60 * 60 * 1000, // the guild's member list is fetched again after this
  guildRetryMs: 10 * 60 * 1000, // after a failed fetch, wait this long before asking again
  guildMax: 1000, // members kept (a guild holds at most 1000)
  guildTimeoutMs: 20000, // one fetch of the guild's list, sign-in included, ends within this
  guildWaitMs: 5000, // "Add a character" waits at most this long for it; the fetch goes on behind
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

// Blizzard's playable class ids -> our class tokens.
export const CLASS_TOKEN_OF_ID = {
  1: 'WARRIOR', 2: 'PALADIN', 3: 'HUNTER', 4: 'ROGUE', 5: 'PRIEST', 6: 'DEATHKNIGHT', 7: 'SHAMAN',
  8: 'MAGE', 9: 'WARLOCK', 10: 'MONK', 11: 'DRUID', 12: 'DEMONHUNTER', 13: 'EVOKER',
};

const stopped = () => Object.assign(new Error('Stopped'), { noRetry: true });
/** Wait `ms`; rejects at once when `signal` aborts. */
const sleep = (ms, signal = null) =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(stopped());
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(stopped());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
/** Rejects once `signal` aborts (to bound a whole chain of requests, not one fetch). */
const untilAborted = (signal) =>
  new Promise((_, reject) => {
    const fail = () => reject(Object.assign(new Error(signal.reason?.name === 'TimeoutError' ? 'Timed out' : 'Stopped'), { noRetry: true }));
    if (signal.aborted) fail();
    else signal.addEventListener('abort', fail, { once: true });
  });
/** Resolves when `promise` settles, `ms` passes or `signal` aborts, whichever is first. Never rejects. */
const waitFor = (promise, ms, signal = null) =>
  new Promise((resolve) => {
    let timer = null;
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    };
    if (Number.isFinite(ms)) {
      timer = setTimeout(done, ms);
      timer.unref?.();
    }
    if (signal?.aborted) done();
    else signal?.addEventListener('abort', done, { once: true });
    promise.then(done, done);
  });
const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

// ---- Names -------------------------------------------------------------------------

// Realms whose real slug has no dash where the capitals suggest one.
const JOINED = new Set(['kelthuzad', 'malganis', 'dathremar', 'quelthalas', 'moknathal', 'amanthul', 'jubeithos', 'draktharon', 'alakir', 'ahnqiraj']);
// Run-together spellings (a log writes "AltarOfStorms" or all lower case) -> the real slug.
const ALIASES = { altarofstorms: 'altar-of-storms' };

/**
 * The Blizzard / Raider.io slug for a realm as the roster or the log writes it:
 * "Area 52" -> area-52, "Zul'jin" -> zuljin, "Twisting Nether" and the log's
 * "TwistingNether" -> twisting-nether, "Area52" -> area-52, "Azjol-Nerub" ->
 * azjol-nerub, "Kel'Thuzad" / "KelThuzad" -> kelthuzad.
 */
export const realmSlug = (realm) => {
  let text = String(realm ?? '').trim().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  if (!text.replace(/['’`]/g, '')) return '';
  // Run-together words: split before a capital that follows a lower-case letter, and before digits.
  // (Before the apostrophes go, so "dell'Eternità" stays one word and "Lightning'sBlade" splits.)
  text = text.replace(/([a-z])([A-Z])/g, '$1-$2').replace(/([A-Za-z])([0-9])/g, '$1-$2').replace(/['’`]/g, '');
  let slug = text.toLowerCase().replace(/\s+/g, '-').replace(/-{2,}/g, '-').replace(/^-|-$/g, '');
  const joined = slug.replace(/-/g, '');
  if (JOINED.has(joined)) slug = joined;
  else if (Object.hasOwn(ALIASES, joined)) slug = ALIASES[joined];
  return slug;
};

/** A slug that is safe to put in a URL path (what Blizzard and Raider.io use), or false. */
export const slugOk = (slug) => /^[a-z0-9-]{1,40}$/.test(slug);

/** The Blizzard slug of a guild name: "Room Forty" -> room-forty. */
export const guildSlug = (name) =>
  String(name ?? '').trim().normalize('NFKC').toLowerCase().replace(/['’`]/g, '').replace(/\s+/g, '-');

/** "area-52" -> "Area 52": a realm's name when Blizzard's realm list didn't have it. */
const titleOfSlug = (slug) => slug.split('-').filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');

/** A character name the armory can have: letters only, 2-24 of them (so never "." or ".." or anything with a slash). */
export const nameOk = (name) => /^\p{L}{2,24}$/u.test(name);

const REGIONS = new Set(['us', 'eu', 'kr', 'tw']);
// Keys that would reach Object.prototype on a plain object.
const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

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

// The armory's stat types -> SimC's names (only used by our own sims).
const SIM_STATS = {
  STRENGTH: 'str', AGILITY: 'agi', INTELLECT: 'int', STAMINA: 'sta', CRIT_RATING: 'crit', HASTE_RATING: 'haste',
  MASTERY_RATING: 'mastery', VERSATILITY: 'vers', COMBAT_RATING_LIFESTEAL: 'leech', COMBAT_RATING_SPEED: 'runspeed',
  COMBAT_RATING_AVOIDANCE: 'avoidance',
};
const posInt = (v) => (Number.isInteger(v) && v > 0 ? v : null);
const posInts = (v, max) => (Array.isArray(v) ? v.map(posInt).filter(Boolean).slice(0, max) : []);

/**
 * What a sim needs that the report doesn't keep (simc-input.mjs): the summary,
 * equipment and specializations answers -> { class, specId, race, level,
 * talents, gear }. Numbers only, but for tokens checked again before SimC.
 */
export const parseSimCharacter = (summary, equipment, specializations) => {
  const specId = Number(summary?.active_spec?.id) || 0;
  const loadouts = (Array.isArray(specializations?.specializations) ? specializations.specializations : [])
    .find((s) => s?.specialization?.id === specId)?.loadouts;
  const code = (Array.isArray(loadouts) ? loadouts : []).find((l) => l?.is_active)?.talent_loadout_code;
  const answered = Array.isArray(equipment?.equipped_items) ? equipment.equipped_items : [];
  const gear = parseEquipment(equipment).map(({ slot, itemId, ilvl }) => {
    const it = answered.find((x) => x?.slot?.type === slot);
    const enchant = (Array.isArray(it.enchantments) ? it.enchantments : []).find(
      (e) => e?.enchantment_slot?.type === 'PERMANENT' || e?.enchantment_slot?.id === 0,
    );
    const gems = (Array.isArray(it.sockets) ? it.sockets : []).filter((s) => posInt(s?.item?.id)).slice(0, 4);
    const stats = {};
    for (const s of Array.isArray(it.stats) ? it.stats : []) {
      // A negated stat is the other specs' main stat: not on this character.
      const key = SIM_STATS[s?.type?.type];
      if (key && !s.is_negated && posInt(s.value)) stats[key] = s.value;
    }
    return {
      slot,
      itemId,
      ilvl,
      inv: typeof it.inventory_type?.type === 'string' ? it.inventory_type.type : '',
      bonusIds: posInts(it.bonus_list, 30),
      enchantId: posInt(enchant?.enchantment_id),
      gemIds: gems.map((s) => s.item.id),
      gemBonusIds: gems.map((s) => posInts(s.bonus_list, 10)),
      craftedStats: posInts((Array.isArray(it.modified_crafting_stat) ? it.modified_crafting_stat : []).map((c) => c?.id), 2),
      dropLevel: posInt(it.timewalker_level),
      stats,
    };
  });
  return {
    class: CLASS_TOKEN_OF_NAME[String(summary?.character_class?.name ?? '').toLowerCase()] ?? '',
    specId,
    // "Mag'har Orc" -> maghar_orc
    race: String(summary?.race?.name ?? '').toLowerCase().replace(/['’]/g, '').replace(/[^a-z]+/g, '_').slice(0, 30),
    level: posInt(summary?.level),
    talents: typeof code === 'string' ? code.slice(0, 300) : null,
    gear,
  };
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
 * @param {() => boolean} [options.simsReady] our own sims can run (simc-queue.mjs); asked once per refresh
 */
export const createCharacterProfiles = ({
  storage,
  env = {},
  pullDesk = () => null,
  members = null,
  rosterChars = async () => [],
  onUpdate = () => {},
  simsReady = () => false,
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
  const wantedRegion = String(env.GUILD_CLOUD_BLIZZARD_REGION || 'us').trim().toLowerCase();
  const region = REGIONS.has(wantedRegion) ? wantedRegion : 'us';
  if (region !== wantedRegion) warn(`[roster] GUILD_CLOUD_BLIZZARD_REGION must be us, eu, kr or tw; using us (got "${wantedRegion.slice(0, 20)}")`);
  const apiBase = env.GUILD_CLOUD_BLIZZARD_API || `https://${region}.api.blizzard.com`;
  const oauthUrl = env.GUILD_CLOUD_BLIZZARD_OAUTH || 'https://oauth.battle.net/token';
  const raiderioBase = env.GUILD_CLOUD_RAIDERIO_API || 'https://raider.io/api/v1';
  const armoryOn = Boolean(clientId && clientSecret);
  let simsOn = false; // `simsReady` at the start of the running refresh
  // The guild whose member list "Add a character" offers (Blizzard guild roster).
  const guildName = String(env.GUILD_CLOUD_GUILD || 'Room Forty').trim();
  const guildRealm = String(env.GUILD_CLOUD_GUILD_REALM || "Zul'jin").trim();

  /** { chars: { key: { armory, raiderio } }, updatedAt, sources } */
  // `chars` has no prototype: a character key like "__proto__" is only ever a plain key.
  const newChars = () => Object.create(null);
  let state = { v: 1, updatedAt: null, lastFullAt: null, sources: { armory: armoryOn ? 'ok' : 'off', raiderio: 'pending' }, chars: newChars() };
  const keyOk = (key) => typeof key === 'string' && key !== '' && !BAD_KEYS.has(key);
  const entryOf = (key) => (keyOk(key) && Object.hasOwn(state.chars, key) ? state.chars[key] : undefined);
  const entryFor = (key) => {
    if (!Object.hasOwn(state.chars, key)) state.chars[key] = {};
    return state.chars[key];
  };
  /** The loaded `chars`: own entries only, no bad keys, plain values, and only the two sources we know. */
  const cleanChars = (loadedChars) => {
    const out = newChars();
    for (const key of Object.keys(loadedChars)) {
      const value = loadedChars[key];
      if (!keyOk(key) || !isPlain(value)) continue;
      const entry = {};
      for (const src of ['armory', 'raiderio']) if (isPlain(value[src])) entry[src] = value[src];
      out[key] = entry;
    }
    return out;
  };
  let activeControl = null; // the running refresh's abort controller
  const shutdown = new AbortController();
  let lastSaveOk = true;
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
            chars: cleanChars(value.chars),
          };
        }
      } catch {
        // No file yet, or none readable: start empty.
      }
    })();
    return loaded;
  };
  const save = () => {
    saveQueue = saveQueue
      .then(async () => {
        await writeJsonSafe(file, state);
        lastSaveOk = true;
      })
      .catch((error) => {
        lastSaveOk = false;
        warn('[roster] Could not save profiles.json', error.message);
      });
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

  /** Throw away a body we won't read (so the socket is freed). */
  const drop = async (response) => {
    try {
      await response?.body?.cancel?.();
    } catch {
      // Nothing to free.
    }
  };

  /** The body as text, never more than `max` bytes: Content-Length first, then a capped stream read. */
  const readCapped = async (response, max) => {
    const tooLarge = () => Object.assign(new Error('The answer was too large'), { noRetry: true });
    const declared = Number(response.headers?.get?.('content-length'));
    if (Number.isFinite(declared) && declared > max) {
      await drop(response);
      throw tooLarge();
    }
    const reader = response.body?.getReader?.();
    if (!reader) {
      const text = await response.text();
      if (Buffer.byteLength(text) > max) throw tooLarge();
      return text;
    }
    const parts = [];
    let total = 0;
    try {
      for (;;) {
        // eslint-disable-next-line no-await-in-loop
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > max) {
          // eslint-disable-next-line no-await-in-loop
          await reader.cancel().catch(() => {});
          throw tooLarge();
        }
        parts.push(value);
      }
    } finally {
      reader.releaseLock?.();
    }
    return Buffer.concat(parts).toString('utf8');
  };

  /** One HTTP GET with a timeout and a small retry. Resolves { status, body } (body null when not JSON); 404 and 400 are answers. */
  const request = async (url, headers = {}, signal = null) => {
    let last = null;
    for (let attempt = 0; attempt <= L.retries; attempt += 1) {
      if (closed || signal?.aborted) throw stopped();
      // eslint-disable-next-line no-await-in-loop
      await acquire();
      let response = null;
      try {
        // The slot may have come late: the refresh could be over by now.
        if (closed || signal?.aborted) throw stopped();
        const timeout = AbortSignal.timeout(L.requestMs);
        // eslint-disable-next-line no-await-in-loop
        response = await fetchImpl(url, {
          headers: { Accept: 'application/json', ...headers },
          signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        });
        if (response.status === 429 || response.status >= 500) {
          last = new Error(`HTTP ${response.status}`);
          last.status = response.status;
          // eslint-disable-next-line no-await-in-loop
          await drop(response);
        } else {
          // eslint-disable-next-line no-await-in-loop
          const text = await readCapped(response, L.responseMax);
          let body = null;
          try {
            body = JSON.parse(text);
          } catch {
            body = null;
          }
          return { status: response.status, ok: response.ok, body };
        }
      } catch (error) {
        // Too large or stopped: asking again would not help.
        if (error?.noRetry) throw error;
        last = error;
        last.status = last.status ?? 0;
      } finally {
        release();
      }
      if (attempt < L.retries) {
        const retryAfter = Number(response?.headers?.get?.('retry-after'));
        // eslint-disable-next-line no-await-in-loop
        await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter * 1000, 5000) : L.retryMs ?? 800 * (attempt + 1), signal);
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
      let last = null;
      for (let attempt = 0; attempt <= L.retries; attempt += 1) {
        if (closed) throw stopped();
        // eslint-disable-next-line no-await-in-loop
        await acquire();
        let response = null;
        try {
          if (closed) throw stopped();
          // eslint-disable-next-line no-await-in-loop
          response = await fetchImpl(oauthUrl, {
            method: 'POST',
            headers: {
              Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
              'Content-Type': 'application/x-www-form-urlencoded',
            },
            body: 'grant_type=client_credentials',
            signal: AbortSignal.any([shutdown.signal, AbortSignal.timeout(L.requestMs)]),
          });
          if (response.status === 400 || response.status === 401 || response.status === 403) {
            // eslint-disable-next-line no-await-in-loop
            await drop(response);
            throw Object.assign(new Error(`Blizzard sign-in failed (${response.status}). Check GUILD_CLOUD_BLIZZARD_CLIENT_ID and GUILD_CLOUD_BLIZZARD_CLIENT_SECRET.`), { fatal: true, noRetry: true });
          }
          if (response.status === 429 || response.status >= 500 || !response.ok) {
            // eslint-disable-next-line no-await-in-loop
            await drop(response);
            last = new Error(`Blizzard sign-in answered ${response.status}`);
          } else {
            // eslint-disable-next-line no-await-in-loop
            const text = await readCapped(response, L.tokenMax);
            let data = null;
            try {
              data = JSON.parse(text);
            } catch {
              data = null;
            }
            if (!isPlain(data) || typeof data.access_token !== 'string' || !data.access_token) throw Object.assign(new Error('Blizzard sign-in sent an unexpected answer'), { noRetry: true });
            token = data.access_token;
            tokenExpires = now() + (Number(data.expires_in) || 3600) * 1000;
            return token;
          }
        } catch (error) {
          if (error?.noRetry) throw error;
          last = error;
        } finally {
          release();
        }
        if (attempt < L.retries) {
          // eslint-disable-next-line no-await-in-loop
          await sleep(L.retryMs ?? 800 * (attempt + 1), shutdown.signal);
        }
      }
      throw last;
    })().finally(() => {
      tokenRequest = null;
    });
    return tokenRequest;
  };

  /** GET a Profile API path (or another namespace's). null on 404. Throws { fatal } when the keys are refused. */
  const armoryGet = async (route, signal, namespace = 'profile') => {
    const url = `${apiBase}${route}?namespace=${namespace}-${region}&locale=en_US`;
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
      // A 200 that isn't JSON (a maintenance page) is a failure, not "not found": the old data stays.
      if (!isPlain(res.body)) throw new Error('Blizzard sent an unexpected answer');
      return res.body;
    }
    return null;
  };

  const wornOf = (sim) => JSON.stringify(sim.gear.map((g) => [g.slot, g.itemId, g.ilvl]));

  const armoryChar = async (name, realm, signal, previous = null) => {
    const base = `/profile/wow/character/${encodeURIComponent(realmSlug(realm))}/${encodeURIComponent(name.toLowerCase())}`;
    const summary = await armoryGet(base, signal);
    if (!summary) return { notFound: true };
    // SimC can be gone from its path for a while: who has sim data keeps it up
    // to date, so the weekly run still knows new gear when SimC is back.
    const forSims = simsOn || Boolean(env.GUILD_CLOUD_SIMC_PATH && previous?.sim);
    const [equipment, mplus, talents] = await Promise.all([
      armoryGet(`${base}/equipment`, signal),
      armoryGet(`${base}/mythic-keystone-profile`, signal),
      // Only for our own sims; without it the rest of the refresh still counts.
      // undefined: it failed, which is not the same as Blizzard having none (null).
      forSims ? armoryGet(`${base}/specializations`, signal).catch(() => undefined) : null,
    ]);
    const sim = forSims ? parseSimCharacter(summary, equipment, talents) : null;
    if (sim && talents === undefined && previous?.sim?.specId === sim.specId) sim.talents = previous.sim.talents;
    // When the armory first showed this gear; null when it was already worn the first time we looked.
    if (sim) sim.since = !previous?.sim ? null : wornOf(previous.sim) === wornOf(sim) ? (previous.sim.since ?? null) : now();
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
        ...(sim ? { sim } : {}),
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

  // ---- The guild's members --------------------------------------------------------

  // Kept in memory only: fetched when someone opens "Add a character" (or a
  // refresh needs a realm), again after `guildEveryMs`. Nothing is added to
  // the roster from it: people pick their own characters.
  let guild = { at: 0, members: [], error: null, errorAt: 0 };
  let guildRequest = null;
  let realmNames = { at: 0, bySlug: new Map() };

  /** slug -> realm name from Blizzard's realm list (once a day; a failure keeps the old list). */
  const loadRealmNames = async (signal) => {
    if (realmNames.bySlug.size && now() - realmNames.at < 24 * 60 * 60 * 1000) return realmNames.bySlug;
    try {
      const body = await armoryGet('/data/wow/realm/index', signal, 'dynamic');
      const bySlug = new Map();
      for (const r of Array.isArray(body?.realms) ? body.realms : []) {
        if (typeof r?.slug === 'string' && typeof r?.name === 'string' && r.name.trim()) bySlug.set(r.slug, r.name.trim().slice(0, 40));
      }
      if (bySlug.size) realmNames = { at: now(), bySlug };
    } catch (error) {
      if (error?.fatal) throw error;
      // The names fall back to the slug.
    }
    return realmNames.bySlug;
  };

  const realmNameOf = (slug, bySlug) => {
    if (bySlug.has(slug)) return bySlug.get(slug);
    if (slug === realmSlug(guildRealm)) return guildRealm;
    return titleOfSlug(slug);
  };

  const fetchGuild = async (signal) => {
    const gSlug = guildSlug(guildName);
    const rSlug = realmSlug(guildRealm);
    if (!gSlug || !slugOk(rSlug)) throw Object.assign(new Error("The guild's realm can't be looked up. Check GUILD_CLOUD_GUILD_REALM."), { fatal: true });
    const body = await armoryGet(`/data/wow/guild/${encodeURIComponent(rSlug)}/${encodeURIComponent(gSlug)}/roster`, signal);
    if (!body) throw Object.assign(new Error(`Blizzard doesn't know ${guildName} on ${guildRealm}`), { fatal: true });
    // No member list at all is a bad answer, not an empty guild: keep the old list and ask again soon.
    if (!Array.isArray(body.members)) throw new Error("Blizzard's guild roster had no member list");
    const bySlug = await loadRealmNames(signal);
    const members = [];
    const seenKeys = new Set();
    for (const m of body.members) {
      const c = m?.character;
      const name = typeof c?.name === 'string' ? c.name.trim() : '';
      const slug = typeof c?.realm?.slug === 'string' ? c.realm.slug : '';
      if (!nameOk(name) || !slugOk(slug)) continue;
      const realm = realmNameOf(slug, bySlug);
      const key = characterKey(name, realm);
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      members.push({
        name,
        realm,
        class: CLASS_TOKEN_OF_ID[Number(c.playable_class?.id)] ?? '',
        level: Number.isInteger(c.level) && c.level > 0 && c.level < 1000 ? c.level : null,
      });
      if (members.length >= L.guildMax) break;
    }
    return members;
  };

  /**
   * The guild's members ([{ name, realm, class, level }]) and how the list
   * stands. Never rejects: a failure keeps the last list and says why.
   * `quick`: wait at most `guildWaitMs` (the fetch goes on; the answer then
   * says `pending`, or `ok` with the older list). `signal` only stops this
   * caller's wait: the fetch is shared.
   */
  const guildMembers = async ({ signal = null, quick = false } = {}) => {
    const status = () => ({
      state: !armoryOn ? 'off' : guild.at ? (guild.error ? 'stale' : 'ok') : guild.error ? 'error' : 'pending',
      guild: guildName,
      realm: guildRealm,
      at: guild.at || null,
      error: guild.error,
    });
    if (!armoryOn || closed) return { members: guild.members, status: status() };
    const fresh = guild.at && now() - guild.at < L.guildEveryMs && !guild.error;
    const waiting = guild.errorAt && now() - guild.errorAt < L.guildRetryMs;
    if (!fresh && !waiting) {
      guildRequest ??= (async () => {
        // The whole fetch (Blizzard sign-in, roster, realm names) ends within guildTimeoutMs, and at once on close.
        const deadline = AbortSignal.any([shutdown.signal, AbortSignal.timeout(L.guildTimeoutMs)]);
        try {
          const members = await Promise.race([fetchGuild(deadline), untilAborted(deadline)]);
          if (closed) return;
          guild = { at: now(), members, error: null, errorAt: 0 };
          log(`[roster] Guild list: ${members.length} members of ${guildName} (${guildRealm})`);
        } catch (error) {
          if (closed) return;
          const message = error?.fatal ? error.message : "Couldn't reach Blizzard";
          guild = { ...guild, error: message, errorAt: now() };
          warn(`[roster] Guild list: ${error?.message || error}`);
        }
      })().finally(() => {
        guildRequest = null;
      });
    }
    if (guildRequest) await waitFor(guildRequest, quick ? L.guildWaitMs : Infinity, signal);
    return { members: guild.members, status: status() };
  };

  /** The guild member with this name, when exactly one has it (realm unknown). */
  const guildMemberNamed = (name) => {
    const wanted = String(name ?? '').trim().toLowerCase();
    const hits = guild.members.filter((m) => m.name.toLowerCase() === wanted);
    return hits.length === 1 ? hits[0] : null;
  };

  // ---- A refresh --------------------------------------------------------------------

  const nameOf = (c) => String(c?.name ?? '').trim();
  const realmOf = (c) => {
    if (c.realm) return c.realm;
    const wanted = nameOf(c).toLowerCase();
    const matches = (members?.allCharacters?.() ?? []).filter((m) => String(m.name ?? '').trim().toLowerCase() === wanted);
    if (matches.length === 1 && matches[0].realm) return matches[0].realm;
    // Else the guild's member of that name.
    return guildMemberNamed(wanted)?.realm ?? '';
  };

  /**
   * Fetch both sources for these characters ([{ key, name, realm }]). Resolves
   * when done; never rejects. One at a time: asking while one runs shares it.
   */
  const refreshNow = (chars, { full = false } = {}) => {
    if (running) return running;
    const list = chars.slice(0, L.chars);
    const control = new AbortController();
    activeControl = control;
    const deadline = setTimeout(() => control.abort(), L.refreshMs);
    deadline.unref?.();
    const started = now();
    running = (async () => {
      await load();
      simsOn = simsReady();
      // Characters without a realm can take it from the guild's member list.
      if (armoryOn && list.some((c) => !c.realm)) await guildMembers({ signal: control.signal });
      const stats = { armory: 0, raiderio: 0, errors: 0, armoryFail: 0, raiderioFail: 0, armoryTried: 0, raiderioTried: 0 };
      const down = { armory: null, raiderio: null }; // a message once a source stops answering
      let consecutive = { armory: 0, raiderio: 0 };
      const queue = [...list];
      const one = async (c) => {
        const name = nameOf(c);
        // A key that would reach Object.prototype is never looked up (and never stored).
        if (!keyOk(c.key) || BAD_KEYS.has(name.toLowerCase())) {
          stats.errors += 1;
          return;
        }
        const entry = entryFor(c.key);
        if (!nameOk(name)) {
          for (const src of ['armory', 'raiderio']) entry[src] = { ...(entry[src] ?? {}), error: "That character name can't be looked up", errorAt: now() };
          stats.errors += 1;
          return;
        }
        const realm = realmOf(c);
        if (!realm) {
          const message = 'Add the realm to look this character up';
          for (const src of ['armory', 'raiderio']) entry[src] = { ...(entry[src] ?? {}), error: message, errorAt: now() };
          stats.errors += 1;
          return;
        }
        if (!slugOk(realmSlug(realm))) {
          for (const src of ['armory', 'raiderio']) entry[src] = { ...(entry[src] ?? {}), error: "That realm name can't be looked up", errorAt: now() };
          stats.errors += 1;
          return;
        }
        const attempt = async (src, fn, enabled) => {
          if (!enabled || down[src]) return;
          stats[`${src}Tried`] += 1;
          try {
            const got = await fn(name, realm, control.signal, entry[src]?.data);
            consecutive[src] = 0;
            if (got.notFound) {
              entry[src] = { at: now(), data: null, error: src === 'armory' ? 'Not found on the armory' : 'Not found on Raider.io' };
              stats.errors += 1;
            } else {
              entry[src] = { at: now(), data: got.data };
              stats[src] += 1;
            }
          } catch (error) {
            if (control.signal.aborted || closed) return;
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
      else if (stats.armoryTried) state.sources.armory = stats.armoryFail && !stats.armory ? 'error' : 'ok';
      if (stats.raiderioTried) state.sources.raiderio = stats.raiderioFail && !stats.raiderio ? 'error' : 'ok';
      if (down.armory) warn(`[roster] Armory: ${down.armory}`);
      else if (!armoryOn && list.length) log('[roster] No Blizzard API keys: the report uses Raider.io and our own logs only');
      if (down.raiderio) warn(`[roster] Raider.io: ${down.raiderio}`);
      if (control.signal.aborted && queue.length) warn(`[roster] A refresh ran out of time with ${queue.length} characters left`);

      // Characters that left the roster are forgotten (the file stays small).
      const live = new Set((await rosterChars().catch(() => [])).map((c) => c.key));
      if (live.size) for (const key of Object.keys(state.chars)) if (!live.has(key)) delete state.chars[key];
      state.updatedAt = now();
      if (full && !control.signal.aborted && !closed) state.lastFullAt = state.updatedAt;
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
        if (activeControl === control) activeControl = null;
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
    if (Array.isArray(keys)) {
      // Nothing asked for is nothing to do (never a whole-roster refresh).
      if (!keys.length) return { ok: true, queued: 0, nextRefreshAt: nextRefreshAt() };
      const wanted = [...new Set(keys)];
      if (wanted.length > L.keysMax) return { ok: false, status: 400, message: `Pick at most ${L.keysMax} characters to refresh` };
      const unknown = wanted.filter((k) => !byKey.has(k));
      if (unknown.length) return { ok: false, status: 400, message: "Those characters aren't on the roster" };
      // A refresh is already running: it counts, and no lockout starts.
      if (running) return { ok: true, queued: 0, running: true, nextRefreshAt: nextRefreshAt() };
      // A character refreshed on its own, or with the whole roster, waits a minute.
      const lastOf = (k) => Math.max(lastKeyAt.get(k) ?? 0, lastWholeAt);
      const recent = wanted.filter((k) => at - lastOf(k) < L.keyEveryMs);
      if (recent.length) {
        const next = Math.max(...recent.map((k) => lastOf(k) + L.keyEveryMs));
        return { ok: false, status: 429, message: `That character was refreshed a moment ago. Try again in ${Math.ceil((next - at) / 1000)} seconds.`, nextRefreshAt: next };
      }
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
      if (closed) return;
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
      if (closed) return;
      if (running) {
        again = true; // looked up when the refresh in progress finishes
        return;
      }
      try {
        await load();
        const roster = await rosterChars();
        if (closed) return;
        // A refresh may have started while we waited: it takes these characters, and costs no quota here.
        if (running) {
          again = true;
          return;
        }
        const fresh = roster.filter((c) => !entryOf(c.key)?.armory && !entryOf(c.key)?.raiderio);
        // At most `lookupsPer10Min` characters this way, however often the roster is edited.
        const t = now();
        while (lookups.length && t - lookups[0] > L.lookupWindowMs) lookups.shift();
        const room = Math.max(0, L.lookupsPer10Min - lookups.length);
        const batch = fresh.slice(0, room);
        batch.forEach(() => lookups.push(t));
        // The rest waits for the window to move on.
        if (fresh.length > batch.length && lookups.length) {
          addedTimer = setTimeout(rosterChanged, Math.max(L.followUpPadMs, lookups[0] + L.lookupWindowMs - t + L.followUpPadMs));
          addedTimer.unref?.();
        }
        if (batch.length) await refreshNow(batch);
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
    const logs = await logsFor(new Set(chars.map((c) => nameOf(c).toLowerCase())));
    const characters = chars.map((c) => {
      const entry = entryOf(c.key) ?? {};
      const armory = entry.armory?.data ?? null;
      const rio = entry.raiderio?.data ?? null;
      // Key counts saved before this week's reset are last week's.
      const weekKeys = rio && weekOf(entry.raiderio.at) === weekOf(now()) ? rio : null;
      const fromLog = logs.get(nameOf(c).toLowerCase()) ?? { week: [], seenAt: null, log: null };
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
        mplus: mplusRating === null || mplusRating === undefined ? null : { rating: mplusRating, weekRuns: weekKeys?.weekRuns ?? 0, weekBest: weekKeys?.weekBest ?? [] },
        raid: rio?.raid ?? null,
        week: fromLog.week,
        vault: vaultOf(new Set(fromLog.week.map((w) => w.encounterId)).size, weekKeys?.weekRuns ?? 0),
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
    shutdown.abort();
    activeControl?.abort();
    clearTimeout(startTimer);
    clearTimeout(addedTimer);
    startTimer = null;
    addedTimer = null;
    return Promise.all([running, saveQueue]).then(() => {});
  };

  /** Waits for the saves in flight; false when the last one failed. */
  const flush = async () => {
    await saveQueue;
    return lastSaveOk;
  };

  /** What our own sims read: `{ at, found, lastLogin, sim }` from the last armory answer, or null. */
  const simOf = async (key) => {
    await load();
    const armory = entryOf(key)?.armory;
    if (!armory?.at) return null;
    return { at: armory.at, found: Boolean(armory.data), lastLogin: armory.data?.lastLogin ?? null, sim: armory.data?.sim ?? null };
  };

  return { simOf, start, close, flush, report, refresh, refreshNow, rosterChanged, guildMembers, isRunning: () => Boolean(running), ready: load, file, characterKey };
};

