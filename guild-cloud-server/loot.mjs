// [RoomFortyRecorder] Loot (WoWUtils wave 5): wishlists, sims, the loot
// ledger and the season's loot table. This module is the foundation; the
// sims (loot-sims.mjs), the ledger (loot-ledger.mjs) and the officers'
// overview (loot-overview.mjs) plug into it.
//
//   wishlist/<pid>   one shared document per roster card (collab.mjs): its
//                    characters' ranked items, crossed-off items and the bosses
//                    they want to be in for
//   loot/settings    tracked contents, seasons (with their raids), the
//                    RCLootCouncil response -> kind map
//
//   GET    /api/guild/:guild/loot/table           the season's raids, bosses and drops (lootView)
//   *      /api/guild/:guild/loot/sims...         loot-sims.mjs
//   *      /api/guild/:guild/loot/ledger...       loot-ledger.mjs
//   GET    /api/guild/:guild/loot/overview        loot-overview.mjs (lootEdit)
//
// Who sees what (Evi, Dec 6): each person sees only their own wishlist, sims
// and ledger rows; lootEdit (officers) sees and edits everyone's. Live events
// about one person's loot go only to that person and to lootEdit holders
// (`notify`), and carry ids only: the app refetches over HTTP, where the
// owner's "view as" applies.
//
// The contract (shapes, keys, rules) is docs/Loot.md; the app mirrors it in
// src/renderer/loot/model.ts. Keep the three in step.

import path from 'node:path';
import { readJsonSafe, writeJsonSafe } from './safe-json.mjs';
import { mapLimit } from './permissions.mjs';
import { createLootSims } from './loot-sims.mjs';
import { createLootLedger } from './loot-ledger.mjs';
import { createLootOverview } from './loot-overview.mjs';

export const WISHLIST_TYPE = 'wishlist';
export const LOOT_TYPE = 'loot';
export const SETTINGS_ID = 'settings';

/** What a sim was run for. A raid item can also show "M+ covers it". */
export const CONTENTS = ['raid-myth', 'raid-heroic', 'mplus'];
/** Target-count buckets: one sim per character x content x spec x bucket. */
export const TARGETS = ['st', '2t', 'aoe'];
/** WoWUtils' five wishlist ranks (fixed names, Evi D5). */
export const RANKS = { 1: 'Best in Slot', 2: 'Major Upgrade', 3: 'Sidegrade', 4: 'Catalyst Only', 5: 'Do not want' };
/** Ledger kinds. Counts per player ("loot this season") use council awards only. */
export const KINDS = ['bis', 'upgrade', 'tier', 'offspec', 'tmog', 'catalyst', 'bonus', 'personal', 'other'];
export const COUNCIL_KINDS = ['bis', 'upgrade', 'tier', 'offspec', 'tmog', 'catalyst'];
/** Raid difficulty id -> sim content. */
export const DIFFICULTY_CONTENT = { 16: 'raid-myth', 15: 'raid-heroic' };

export const LIMITS = {
  charsPerWishlist: 8,
  itemsPerChar: 80,
  wantPerChar: 40,
  note: 120,
  seasons: 12,
  raidsPerSeason: 6,
  label: 40,
  responses: 60,
  responseKey: 40,
};

// ---- Pure helpers (shared with loot-sims.mjs, loot-ledger.mjs and the app) ----------

const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const own = (v, key) => (isPlain(v) && Object.hasOwn(v, key) ? v[key] : undefined);
const countOf = (v) => (isPlain(v) ? Object.keys(v).length : 0);
// eslint-disable-next-line no-control-regex -- the point is to refuse control characters
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
const str = (v, min, max) => typeof v === 'string' && v.length >= min && v.length <= max && !CONTROL.test(v);
const int = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
const epochMs = (v) => int(v, 0, 4102444800000); // up to 2100-01-01

const PLAYER_ID = /^p[a-z0-9]{6,20}$/;
const CHAR_ID = /^h[a-z0-9]{6,20}$/;
const ITEM_ID = /^[1-9][0-9]{0,8}$/;
const ENCOUNTER_ID = /^[1-9][0-9]{0,7}$/;
const SEASON_ID = /^s[a-z0-9]{2,20}$/;
const RESERVED_IDS = new Set(['prototype', 'constructor', '__proto__']);
export const playerIdOk = (id) => typeof id === 'string' && PLAYER_ID.test(id) && !RESERVED_IDS.has(id);
export const charIdOk = (id) => typeof id === 'string' && CHAR_ID.test(id) && !RESERVED_IDS.has(id);

/** The target bucket for a sim's enemy count: 1 -> st, 2 -> 2t, 3+ -> aoe (unknown: st). */
export const targetsOf = (enemyCount) => {
  const n = Number(enemyCount);
  if (n >= 3) return 'aoe';
  if (n === 2) return '2t';
  return 'st';
};

/** A sim's key within its character: `<content>.<specId>.<targets>`, e.g. `raid-myth.66.st`. */
export const simKey = ({ content, specId, targets }) => `${content}.${Number(specId)}.${targets}`;
const SIM_KEY = new RegExp(`^(${CONTENTS.join('|')})\\.([1-9][0-9]{0,4})\\.(${TARGETS.join('|')})$`);
/** `{ content, specId, targets }` for a sim key, or null. */
export const parseSimKey = (key) => {
  const m = typeof key === 'string' ? SIM_KEY.exec(key) : null;
  return m ? { content: m[1], specId: Number(m[2]), targets: m[3] } : null;
};

/** One slot name for both rings, both trinkets: how "M+ covers it" compares slots. */
export const slotGroup = (slot) => {
  const s = String(slot || '').toLowerCase();
  if (/^trinket[12]?$/.test(s)) return 'trinket';
  if (/^finger[12]?$/.test(s)) return 'finger';
  return s;
};

/**
 * The sim content for a Raidbots difficulty string (`raid-voidforged-myth`),
 * or null (normal, LFR, dungeons...). Keep the raw string next to it.
 */
export const contentOfDifficulty = (raw) => {
  const s = String(raw || '').toLowerCase();
  if (!s.startsWith('raid-')) return null;
  if (/-myth(ic)?$/.test(s)) return 'raid-myth';
  if (/-heroic$/.test(s)) return 'raid-heroic';
  return null;
};

/**
 * The map key for an RCLootCouncil response's text: lower case, runs of
 * anything but letters and digits become one '-' ("OS/M+" -> "os-m").
 * Document paths only allow [A-Za-z0-9_-].
 */
export const responseKey = (text) =>
  String(text ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, LIMITS.responseKey)
    .replace(/-+$/g, '');

/** RM40's response buttons (Dec 6 export) -> kind. Officers edit it in Loot settings. */
export const DEFAULT_RESPONSES = {
  'absolute-bis': 'bis',
  'actually-bis': 'bis',
  'major-upgrade': 'upgrade',
  'minor-upgrade': 'upgrade',
  ilvl: 'upgrade',
  'mainspec-need': 'upgrade',
  '1p': 'tier',
  '2p': 'tier',
  '4p': 'tier',
  'os-m': 'offspec',
  'off-spec': 'offspec',
  tmog: 'tmog',
  catalyze: 'catalyst',
};
/** RCLootCouncil's own response ids: never in the editable map. */
export const SYSTEM_KINDS = { BONUSROLL: 'bonus', PL: 'personal', PASS: 'other', AUTOPASS: 'other', NOTHING: 'other', WAIT: 'other' };

/** The kind of an RCLC row: system ids first, then the response text through the map; unknown -> other. */
export const kindOf = ({ response, responseID }, responses = DEFAULT_RESPONSES) => {
  const system = SYSTEM_KINDS[String(responseID ?? '').toUpperCase()];
  if (system) return system;
  const kind = own(responses, responseKey(response));
  return KINDS.includes(kind) ? kind : 'other';
};

/**
 * RoomForty_Loot's answer buttons, in button order (6.2). One list for the
 * whole guild, shipped in Data.lua: in RCLootCouncil the buttons belong to
 * whoever is master looter, and nobody should have to set ours up. `on`: gear
 * drops, tier tokens or both. The labels are what the ledger records.
 */
export const LOOT_ANSWERS = Object.freeze(
  [
    ['Absolute BIS', 'BIS', 'gear'],
    ['Major Upgrade', 'Major', 'gear'],
    ['Minor Upgrade', 'Minor', 'gear'],
    ['1p', '1p', 'token'],
    ['2p', '2p', 'token'],
    ['4p', '4p', 'token'],
    ['Catalyze', 'Catalyze', 'token'],
    ['OS/M+', 'OS/M+', 'both'],
    ['Tmog', 'Tmog', 'both'],
    ['Pass', 'Pass', 'both'],
  ].map(([label, short, on]) => Object.freeze({ label, short, on })),
);

/** The answers as Data.lua carries them, with kinds from the guild's Loot settings map. */
export const lootAnswers = (responses = DEFAULT_RESPONSES) =>
  LOOT_ANSWERS.map(({ label, short, on }) => ({
    id: responseKey(label),
    label,
    short,
    // Pass is never loot someone got, whatever the map says.
    kind: responseKey(label) === 'pass' ? 'other' : kindOf({ response: label }, responses),
    on,
  }));

/** The settings with defaults filled in (the doc may not exist yet). */
export const settingsWithDefaults = (data) => {
  const d = isPlain(data) ? data : {};
  const contents = {};
  for (const c of CONTENTS) contents[c] = own(d.contents, c) !== false;
  return {
    contents,
    seasons: isPlain(d.seasons) ? d.seasons : {},
    responses: isPlain(d.responses) ? d.responses : DEFAULT_RESPONSES,
    // Our own sims: the weekly run and sims for raiders (both off until turned
    // on), and the item levels for Mythic and Heroic.
    simWeekly: own(d.sims, 'weekly') === true,
    simRaiders: own(d.sims, 'raiders') === true,
    simLevels: isPlain(d.simLevels) ? d.simLevels : {},
    simLevelsHeroic: isPlain(d.simLevelsHeroic) ? d.simLevelsHeroic : {},
  };
};

/** The season an instant falls in: the one with the latest `startAt <= at`, as `{ id, ...season }`, or null. */
export const seasonAt = (settings, at) => {
  let best = null;
  for (const [id, s] of Object.entries(isPlain(settings?.seasons) ? settings.seasons : {})) {
    if (!isPlain(s) || !Number.isFinite(s.startAt) || s.startAt > at) continue;
    if (!best || s.startAt > best.startAt) best = { id, ...s };
  }
  return best;
};

// ---- wishlist/<pid> ------------------------------------------------------------------

const WISH_MSG = {
  notWishlist: "That isn't part of a wishlist",
  shape: "That doesn't look like a wishlist entry",
  rank: 'A rank must be 1 to 5',
  note: `A note can be at most ${LIMITS.note} characters`,
  spec: 'A spec must be a whole number from 1 to 99999',
  at: 'A time must be a date',
  want: 'Want must be heroic, mythic or both',
};
const WANTS = ['heroic', 'mythic', 'both'];
const ITEM_FIELDS = {
  rank: [(v) => int(v, 1, 5), WISH_MSG.rank],
  note: [(v) => str(v, 0, LIMITS.note), WISH_MSG.note],
  spec: [(v) => int(v, 1, 99999), WISH_MSG.spec],
  at: [epochMs, WISH_MSG.at],
};
const ITEM_REQUIRED = ['rank', 'note', 'at'];

const checkItem = (value) => {
  if (!isPlain(value)) return WISH_MSG.shape;
  for (const key of Object.keys(value)) if (!Object.hasOwn(ITEM_FIELDS, key)) return WISH_MSG.shape;
  for (const key of ITEM_REQUIRED) if (!Object.hasOwn(value, key)) return WISH_MSG.shape;
  for (const [key, v] of Object.entries(value)) {
    const [ok, message] = ITEM_FIELDS[key];
    if (!ok(v)) return message;
  }
  return true;
};
const checkMap = (value, keyOk, valueCheck, max) => {
  if (!isPlain(value)) return WISH_MSG.shape;
  const keys = Object.keys(value);
  if (keys.length > max) return `At most ${max} entries`;
  for (const key of keys) {
    if (!keyOk.test(key)) return WISH_MSG.shape;
    const verdict = valueCheck(value[key]);
    if (verdict !== true) return verdict;
  }
  return true;
};
const checkItems = (v) => checkMap(v, ITEM_ID, checkItem, LIMITS.itemsPerChar);
const checkGot = (v) => checkMap(v, ITEM_ID, (x) => (epochMs(x) ? true : WISH_MSG.at), LIMITS.itemsPerChar);
const checkWant = (v) => checkMap(v, ENCOUNTER_ID, (x) => (WANTS.includes(x) ? true : WISH_MSG.want), LIMITS.wantPerChar);
const SECTIONS = { items: checkItems, got: checkGot, want: checkWant };
const checkChar = (value) => {
  if (!isPlain(value)) return WISH_MSG.shape;
  for (const key of Object.keys(value)) if (!Object.hasOwn(SECTIONS, key)) return WISH_MSG.shape;
  for (const key of Object.keys(SECTIONS)) if (!Object.hasOwn(value, key)) return WISH_MSG.shape;
  for (const [key, check] of Object.entries(SECTIONS)) {
    const verdict = check(value[key]);
    if (verdict !== true) return verdict;
  }
  return true;
};

/**
 * Paths a wishlist knows:
 *   chars/<cid>                              set (whole character) | del
 *   chars/<cid>/items|got|want               set (whole section)
 *   chars/<cid>/items/<itemId>               set entry | del
 *   chars/<cid>/items/<itemId>/rank|note|at  set
 *   chars/<cid>/items/<itemId>/spec          set | del
 *   chars/<cid>/got/<itemId>                 set time | del
 *   chars/<cid>/want/<journalEncounterId>    set heroic|mythic|both | del
 */
export const validateWishlistOp = (op) => {
  if (!isPlain(op) || !Array.isArray(op.path)) return WISH_MSG.notWishlist;
  if (op.op !== 'set' && op.op !== 'del') return WISH_MSG.notWishlist;
  const [section, cid, part, key, field] = op.path;
  if (section !== 'chars' || !charIdOk(cid) || op.path.length > 5) return WISH_MSG.notWishlist;
  if (op.path.length === 2) return op.op === 'del' ? true : checkChar(op.value);
  if (!Object.hasOwn(SECTIONS, part)) return WISH_MSG.notWishlist;
  if (op.path.length === 3) return op.op === 'set' ? SECTIONS[part](op.value) : WISH_MSG.notWishlist;
  if (part === 'want') {
    if (!ENCOUNTER_ID.test(key) || op.path.length !== 4) return WISH_MSG.notWishlist;
    return op.op === 'del' || WANTS.includes(op.value) ? true : WISH_MSG.want;
  }
  if (!ITEM_ID.test(key)) return WISH_MSG.notWishlist;
  if (part === 'got') {
    if (op.path.length !== 4) return WISH_MSG.notWishlist;
    return op.op === 'del' || epochMs(op.value) ? true : WISH_MSG.at;
  }
  // items
  if (op.path.length === 4) return op.op === 'del' ? true : checkItem(op.value);
  if (!Object.hasOwn(ITEM_FIELDS, field)) return WISH_MSG.notWishlist;
  if (op.op === 'del') return field === 'spec' ? true : WISH_MSG.notWishlist;
  const [ok, message] = ITEM_FIELDS[field];
  return ok(op.value) ? true : message;
};

const playerOf = (team, discordId) => {
  for (const [pid, p] of Object.entries(isPlain(team?.players) ? team.players : {})) {
    if (isPlain(p) && p.discordId === discordId) return pid;
  }
  return null;
};

/** May this person see wishlist/<pid>? Their own card's (lootView), or anyone's (lootEdit). */
const mayViewWishlist = async (person, pid, ctx) => {
  if (!playerIdOk(pid)) return false;
  if ((await ctx.can(person, 'lootView')) !== true) return false;
  if ((await ctx.can(person, 'lootEdit')) === true) return true;
  const team = (await ctx.peek?.('roster', 'team'))?.data;
  return own(own(team?.players, pid), 'discordId') === String(person.discordId ?? '');
};

/** Does this op change the wishlist in a way the type allows? true, or the message to show. */
export const authorizeWishlistOp = async (person, op, doc, ctx) => {
  const pid = ctx?.id ?? doc?.id;
  if (!(await mayViewWishlist(person, pid, ctx))) return 'You can only change your own wishlist';
  const data = doc?.data ?? {};
  const [, cid, part, key] = op.path;
  const char = own(data.chars, cid);
  // Removing is always allowed (a character that left the card can be cleaned up).
  if (op.op === 'del') return true;
  const team = (await ctx.peek?.('roster', 'team'))?.data;
  if (own(own(team?.chars, cid), 'player') !== pid) return "That character isn't on this roster card";
  if (char === undefined) {
    if (op.path.length !== 2) return 'Add the character to the wishlist first';
    if (countOf(data.chars) + 1 > LIMITS.charsPerWishlist) return `A wishlist can have at most ${LIMITS.charsPerWishlist} characters`;
    return true;
  }
  if (part === 'items' && op.path.length >= 4 && own(char.items, key) === undefined) {
    if (op.path.length > 4) return "That item isn't on the wishlist";
    if (countOf(char.items) + 1 > LIMITS.itemsPerChar) return `At most ${LIMITS.itemsPerChar} items per character`;
  }
  if (part === 'got' && op.path.length === 4 && own(char.got, key) === undefined && countOf(char.got) + 1 > LIMITS.itemsPerChar) {
    return `At most ${LIMITS.itemsPerChar} items per character`;
  }
  if (part === 'want' && op.path.length === 4 && own(char.want, key) === undefined && countOf(char.want) + 1 > LIMITS.wantPerChar) {
    return `At most ${LIMITS.wantPerChar} bosses per character`;
  }
  return true;
};

export const wishlistDocType = {
  view: async (person, ctx) => mayViewWishlist(person, ctx?.id, ctx),
  authorize: authorizeWishlistOp,
  validate: validateWishlistOp,
  initial: () => ({ v: 1, chars: {} }),
};

// ---- loot/settings ---------------------------------------------------------------------

const SETTINGS_MSG = {
  notSettings: "That isn't part of the Loot settings",
  bool: 'That must be true or false',
  season: 'A season needs a label (1 to 40 characters), a start date and at most 6 raids',
  kind: `A kind must be one of ${KINDS.join(', ')}`,
  full: 'Too many entries',
  level: 'An item level needs a whole number from 1 to 2000, for the raid and for any boss',
};
const levelOk = (v) => int(v, 1, 2000);
/** `{ ilvl?, bosses?: { <journalEncounterId>: ilvl } }`, at least one of them. */
const checkLevels = (v) =>
  isPlain(v) &&
  countOf(v) > 0 &&
  Object.keys(v).every((k) => k === 'ilvl' || k === 'bosses') &&
  (v.ilvl === undefined || levelOk(v.ilvl)) &&
  (v.bosses === undefined ||
    (isPlain(v.bosses) && countOf(v.bosses) <= 20 && Object.entries(v.bosses).every(([k, x]) => ENCOUNTER_ID.test(k) && levelOk(x))));
const checkSeason = (v) =>
  isPlain(v) &&
  Object.keys(v).every((k) => ['label', 'startAt', 'raids'].includes(k)) &&
  str(v.label, 1, LIMITS.label) &&
  v.label.trim().length > 0 &&
  epochMs(v.startAt) &&
  Array.isArray(v.raids) &&
  v.raids.length <= LIMITS.raidsPerSeason &&
  v.raids.every((r) => int(r, 1, 99999999)) &&
  new Set(v.raids).size === v.raids.length;

/**
 * Paths: contents/<content> (bool), seasons/<sid> (set | del),
 * responses/<responseKey> (kind | del), sims/weekly|raiders (bool),
 * simLevels|simLevelsHeroic/<journalInstanceId> (set | del).
 */
export const validateSettingsOp = (op) => {
  if (!isPlain(op) || !Array.isArray(op.path) || op.path.length !== 2) return SETTINGS_MSG.notSettings;
  if (op.op !== 'set' && op.op !== 'del') return SETTINGS_MSG.notSettings;
  const [section, key] = op.path;
  if (section === 'contents') {
    if (!CONTENTS.includes(key) || op.op !== 'set') return SETTINGS_MSG.notSettings;
    return typeof op.value === 'boolean' ? true : SETTINGS_MSG.bool;
  }
  if (section === 'sims') {
    if ((key !== 'weekly' && key !== 'raiders') || op.op !== 'set') return SETTINGS_MSG.notSettings;
    return typeof op.value === 'boolean' ? true : SETTINGS_MSG.bool;
  }
  if (section === 'simLevels' || section === 'simLevelsHeroic') {
    if (!ENCOUNTER_ID.test(key)) return SETTINGS_MSG.notSettings;
    return op.op === 'del' || checkLevels(op.value) ? true : SETTINGS_MSG.level;
  }
  if (section === 'seasons') {
    if (typeof key !== 'string' || !SEASON_ID.test(key)) return SETTINGS_MSG.notSettings;
    return op.op === 'del' || checkSeason(op.value) ? true : SETTINGS_MSG.season;
  }
  if (section === 'responses') {
    if (typeof key !== 'string' || !key || key !== responseKey(key)) return SETTINGS_MSG.notSettings;
    return op.op === 'del' || KINDS.includes(op.value) ? true : SETTINGS_MSG.kind;
  }
  return SETTINGS_MSG.notSettings;
};

export const authorizeSettingsOp = async (person, op, doc, ctx) => {
  if ((ctx?.id ?? doc?.id) !== SETTINGS_ID) return 'Not the Loot settings';
  if ((await ctx.can(person, 'lootEdit')) !== true) return 'Only officers can change the Loot settings';
  const data = doc?.data ?? {};
  const [section, key] = op.path;
  if (op.op === 'set' && section === 'seasons' && own(data.seasons, key) === undefined && countOf(data.seasons) + 1 > LIMITS.seasons) {
    return SETTINGS_MSG.full;
  }
  if (op.op === 'set' && (section === 'simLevels' || section === 'simLevelsHeroic') && own(data[section], key) === undefined && countOf(data[section]) + 1 > LIMITS.seasons * LIMITS.raidsPerSeason) {
    return SETTINGS_MSG.full;
  }
  if (op.op === 'set' && section === 'responses' && own(data.responses, key) === undefined && countOf(data.responses) + 1 > LIMITS.responses) {
    return SETTINGS_MSG.full;
  }
  return true;
};

export const lootDocType = {
  view: async (person, ctx) => ctx?.id === SETTINGS_ID && (await ctx.can(person, 'lootView')) === true,
  authorize: authorizeSettingsOp,
  validate: validateSettingsOp,
  initial: () => ({ v: 1, contents: Object.fromEntries(CONTENTS.map((c) => [c, true])), seasons: {}, responses: { ...DEFAULT_RESPONSES } }),
};

export const registerLootTypes = (collab) => {
  collab.registerDocType(WISHLIST_TYPE, wishlistDocType);
  collab.registerDocType(LOOT_TYPE, lootDocType);
};

// ---- A small JSON file kept in memory, written a second after a change ---------------

/**
 * `read()` -> the value (loaded once), `update(fn)` -> runs `fn(value)` (which
 * returns the new value) one at a time and schedules a write, `flush()` writes
 * now. For loot-sims.mjs (sims.json) and loot-ledger.mjs (ledger.json).
 */
export const createJsonStore = ({ file, initial = () => ({}), gapMs = 1000, log = console.warn } = {}) => {
  let value = null;
  let loading = null;
  let timer = null;
  let dirty = false;
  let lock = Promise.resolve();
  let writing = Promise.resolve();
  let unreadable = false;

  // A file that exists but can't be read is never replaced by an empty value:
  // the read fails (and so does every update), and the next one tries again.
  const read = async () => {
    if (value) return value;
    loading ??= readJsonSafe(file, { log, backupOnRead: false })
      .then(({ value: stored }) => {
        unreadable = false;
        value ??= isPlain(stored) ? stored : initial();
        return value;
      })
      .catch((error) => {
        loading = null;
        if (!unreadable) log(`[loot] Could not read ${path.basename(file)} (${error?.message || error})`);
        unreadable = true;
        throw error;
      });
    return loading;
  };
  const write = () => {
    timer = null;
    if (!dirty) return writing;
    dirty = false;
    const body = JSON.stringify(value);
    writing = writing.then(() => writeJsonSafe(file, body, { backup: true })).catch((error) => {
      dirty = true;
      log(`[loot] Could not save ${path.basename(file)} (${error?.message || error})`);
    });
    return writing;
  };
  const update = (fn) => {
    const run = lock.then(async () => {
      const current = await read();
      const next = await fn(current);
      if (next !== undefined && next !== current) value = next;
      dirty = true;
      timer ??= setTimeout(write, gapMs);
      timer.unref?.();
      return value;
    });
    lock = run.catch(() => {});
    return run;
  };
  const flush = async () => {
    await lock;
    if (timer) clearTimeout(timer);
    await write();
    if (dirty) throw new Error(`${path.basename(file)} could not be written`);
  };
  return { read, update, flush };
};

// ---- The module ----------------------------------------------------------------------------

const TABLE_TTL = 10 * 60 * 1000;
const DEFAULT_RAIDS_TTL = 60 * 60 * 1000;
const norm = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * @param {object} o
 * @param {string} o.storage       server storage dir (files go in <storage>/loot/)
 * @param {object} o.collab        collab.mjs
 * @param {object} [o.hub]         live.mjs (sendTo, connections)
 * @param {object} [o.audit]       audit.mjs
 * @param {(discordId: string, key: string) => Promise<boolean>} o.canUser  permissions.canUser
 * @param {() => object | null} o.pullDesk  for `lootJournal` (journal, season, journalIdOf)
 */
export const createLoot = ({
  storage,
  collab,
  hub = null,
  audit = null,
  canUser = async () => false,
  pullDesk = () => null,
  members = null,
  now = Date.now,
  log = console.warn,
  fetchImpl = fetch,
  // Told after each notify who it went to (addon-sync.mjs sends its hint to the same people).
  onNotify = null,
} = {}) => {
  const dir = path.join(storage, 'loot');
  const lootJournal = () => pullDesk()?.lootJournal ?? null;

  const team = async () => (await collab?.peek?.('roster', 'team'))?.data ?? {};
  const settings = async () => settingsWithDefaults((await collab?.peek?.(LOOT_TYPE, SETTINGS_ID))?.data);
  const currentSeason = async () => seasonAt(await settings(), now());

  /**
   * Tell the owner(s) of some loot data and everyone with lootEdit that it
   * changed. `data` must be ids only ({ pid } / { cid }), never the loot itself.
   */
  const notify = async (event, data, ownerDiscordIds = []) => {
    if (!hub?.connections) return 0;
    const connected = [...new Set(hub.connections().map((c) => String(c.discordId)))];
    // A Map gives each owner their own data; everyone still gets one event.
    const mine = ownerDiscordIds instanceof Map ? ownerDiscordIds : null;
    const to = new Set([...(mine?.keys() ?? ownerDiscordIds)].map(String).filter((id) => connected.includes(id)));
    const others = connected.filter((id) => !to.has(id));
    const allowed = await Promise.all(others.map((id) => canUser(id, 'lootEdit').catch(() => false)));
    others.forEach((id, i) => {
      if (allowed[i] === true) to.add(id);
    });
    let sent = 0;
    for (const id of to) sent += hub.sendTo(id, event, mine?.get(id) ?? data) || 0;
    try {
      onNotify?.(event, [...to]);
    } catch (error) {
      log(`[loot] onNotify: ${error?.message || error}`);
    }
    return sent;
  };

  /** Shared context for the sims, ledger and overview modules. */
  const context = {
    dir,
    now,
    log,
    fetchImpl,
    audit,
    collab,
    members,
    lootJournal,
    team,
    settings,
    currentSeason,
    seasonAt: async (at) => seasonAt(await settings(), at),
    notify,
    playerOf,
    createJsonStore: (name, initial) => createJsonStore({ file: path.join(dir, name), initial, log }),
    table: (options) => table(options),
  };

  // ---- Wishlist privacy: a card's discordId moving drops the old member's subscription ----
  let discordOf = null; // pid -> discordId
  const snapshot = (data) => {
    const out = new Map();
    for (const [pid, p] of Object.entries(isPlain(data?.players) ? data.players : {})) {
      if (isPlain(p) && typeof p.discordId === 'string') out.set(pid, p.discordId);
    }
    return out;
  };
  const ready = team()
    .then((data) => {
      discordOf ??= snapshot(data);
    })
    .catch(() => {
      discordOf ??= new Map();
    });
  let rosterQueue = Promise.resolve();
  const onRosterChange = () => {
    rosterQueue = rosterQueue
      .then(async () => {
        await ready;
        const next = snapshot(await team());
        const lost = new Set();
        for (const [pid, id] of discordOf) if (next.get(pid) !== id) lost.add(id);
        discordOf = next;
        for (const id of lost) {
          // eslint-disable-next-line no-await-in-loop -- one member at a time, rarely more than one
          await collab.revalidate?.(id);
        }
      })
      .catch((error) => log(`[loot] Roster change: ${error?.message || error}`));
    return rosterQueue;
  };
  const stopListening = collab?.onCommit?.((change) => {
    if (change.type === 'roster' && change.id === 'team') onRosterChange();
    if (change.type === WISHLIST_TYPE) {
      // Officers' Team view refetches the overview; the owner already has the doc.
      notify('lootWishlists', { pid: change.id }).catch(() => {});
    }
  });

  // ---- The loot table -------------------------------------------------------------------
  let tableMemo = null; // { key, at, value }
  let tableFlight = null; // { key, refresh, promise }
  let defaultRaids = null; // { at, raids }

  /**
   * The raids of the season when Loot settings name none: the journal raids
   * of the current raid's bosses (season.mjs), in order.
   */
  const raidsFromZone = async () => {
    if (defaultRaids && now() - defaultRaids.at < DEFAULT_RAIDS_TTL) return defaultRaids.raids;
    const lj = lootJournal();
    const zone = await lj?.season?.zone?.().catch(() => null);
    const raids = [];
    for (const e of zone?.encounters ?? []) {
      // eslint-disable-next-line no-await-in-loop -- the first one usually answers; the rest are cached
      const journalId = lj.journalIdOf(e.id) || (await lj.journal?.journalIdOf?.(e.name));
      // eslint-disable-next-line no-await-in-loop
      const loot = journalId ? await lj.journal.encounterLoot(journalId).catch(() => null) : null;
      if (loot?.instance?.id && !raids.includes(loot.instance.id)) raids.push(loot.instance.id);
      if (raids.length) break; // one raid zone = one journal instance
    }
    if (raids.length) defaultRaids = { at: now(), raids };
    return raids;
  };

  /**
   * { season, raids: [{ id, name, bosses: [{ journalId, encounterId, name,
   * items: [...] | null }] }], pending, builtAt }. See docs/Loot.md.
   */
  const build = async ({ refresh, season }) => {
    const lj = lootJournal();
    const journal = lj?.journal;
    const raidIds = season?.raids?.length ? season.raids : await raidsFromZone();
    // Combat-log id for each journal boss: an officer's match first, then the name.
    const zone = await lj?.season?.zone?.().catch(() => null);
    const combatByJournal = new Map();
    const combatByName = new Map();
    for (const e of zone?.encounters ?? []) {
      const j = lj.journalIdOf(e.id);
      if (j) combatByJournal.set(j, e.id);
      combatByName.set(norm(e.name), e.id);
    }
    let pending = 0;
    const raids = [];
    for (const raidId of raidIds) {
      // eslint-disable-next-line no-await-in-loop -- a season has 1 to 3 raids
      const inst = journal ? await journal.instance(raidId, { refresh }).catch(() => undefined) : undefined;
      if (!inst) {
        // null with Blizzard keys set is "no such raid"; anything else may still load.
        const missing = inst === null && journal.configured !== false;
        raids.push({ id: raidId, name: String(raidId), bosses: [], ...(missing ? { missing: true } : {}) });
        if (!missing) pending += 1;
        continue;
      }
      // eslint-disable-next-line no-await-in-loop
      const loots = await mapLimit(inst.encounters, 4, (e) => journal.encounterLoot(e.id, { refresh }), 8000);
      // A Refresh that didn't come back keeps the saved drops (and stays pending).
      const lost = refresh ? inst.encounters.filter((_, i) => loots[i] === undefined) : [];
      // eslint-disable-next-line no-await-in-loop
      const saved = await mapLimit(lost, 4, (e) => journal.encounterLoot(e.id), 3000);
      raids.push({
        id: inst.id,
        name: inst.name,
        bosses: inst.encounters.map((e, i) => {
          const loot = loots[i];
          // null is "Blizzard has no drops for this boss"; undefined failed or timed out.
          if (loot === undefined || (!loot && journal.configured === false)) pending += 1;
          const drops = loot ?? saved[lost.indexOf(e)];
          return {
            journalId: e.id,
            encounterId: combatByJournal.get(e.id) ?? combatByName.get(norm(e.name)) ?? null,
            name: e.name,
            items: drops ? drops.items : null,
          };
        }),
      });
    }
    // Item details (slot, icon, class, main stats) from the journal's item cache.
    const ids = raids.flatMap((r) => r.bosses.flatMap((b) => (b.items ?? []).map((it) => it.id)));
    const info = journal?.items && ids.length ? await journal.items(ids, 60, 3000).catch(() => null) : null;
    pending += info?.pending ?? 0;
    for (const raid of raids) {
      for (const boss of raid.bosses) {
        if (!boss.items) continue;
        boss.items = boss.items.map((it) => {
          const d = info?.items?.[it.id];
          return d
            ? {
                id: it.id,
                name: d.name || it.name,
                quality: d.quality ?? '',
                slot: d.slot ?? '',
                icon: d.icon ?? null,
                itemClass: d.itemClass ?? null,
                subclass: d.subclass ?? null,
                mainStats: Array.isArray(d.mainStats) ? d.mainStats : null,
                // Tokens only (journal.mjs tokenFacts).
                ...(Array.isArray(d.classes) ? { classes: d.classes } : {}),
                ...(d.tokenSlot ? { tokenSlot: d.tokenSlot } : {}),
              }
            : { id: it.id, name: it.name, quality: '', slot: '', icon: null, itemClass: null, subclass: null, mainStats: null };
        });
      }
    }
    return {
      season: season ? { id: season.id, label: season.label, startAt: season.startAt, raids: season.raids } : null,
      raids,
      pending,
      builtAt: now(),
    };
  };

  const table = async ({ refresh = false } = {}) => {
    const s = await currentSeason();
    // Everything of the season the table carries: an edit makes a new one.
    const key = JSON.stringify(s ? [s.id, s.label, s.startAt, s.raids] : null);
    const fresh = tableMemo && tableMemo.key === key && now() - tableMemo.at < TABLE_TTL && tableMemo.value.pending === 0;
    if (fresh && !refresh) return tableMemo.value;
    if (tableFlight?.key !== key || (refresh && !tableFlight.refresh)) {
      const flight = { key, refresh };
      tableFlight = flight;
      flight.promise = build({ refresh, season: s })
        .then((value) => {
          // A newer build may have started meanwhile: its answer is the one to keep.
          if (tableFlight === flight) tableMemo = { key, at: now(), value };
          return value;
        })
        .finally(() => {
          if (tableFlight === flight) tableFlight = null;
        });
    }
    return tableFlight.promise;
  };

  const sims = createLootSims(context);
  const ledger = createLootLedger(context);
  const overview = createLootOverview({ ...context, sims, ledger });

  /**
   * `io`: { json, fail, readBody, url, person, can(key) } where `can` honors
   * the owner's "view as".
   */
  const handle = async (req, res, rest, io) => {
    const [first] = rest;
    if (first === 'table' && rest.length === 1 && req.method === 'GET') {
      const refresh = io.url?.searchParams?.get('refresh') === '1' && (await io.can('lootEdit'));
      try {
        return io.json(res, 200, await table({ refresh }));
      } catch (error) {
        log(`[loot] Loot table: ${error?.message || error}`);
        return io.fail(res, 502, 'The loot table could not be built right now');
      }
    }
    if (first === 'sims') return sims.handle(req, res, rest.slice(1), io);
    if (first === 'ledger') return ledger.handle(req, res, rest.slice(1), io);
    if (first === 'overview') return overview.handle(req, res, rest.slice(1), io);
    return io.fail(res, 404, 'Unknown API route');
  };

  const flush = async () => {
    await Promise.all([sims.flush?.(), ledger.flush?.()]);
  };

  return {
    handle,
    flush,
    notify,
    table,
    context,
    sims,
    ledger,
    onRosterChange,
    close: async () => {
      stopListening?.();
      await flush().catch(() => {});
    },
  };
};
