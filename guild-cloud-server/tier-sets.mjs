// [RoomFortyRecorder] Our own sims: each class's five tier pieces of the season,
// from Blizzard's item sets, so a token or the catalyst is simmed as the piece it
// gives (`content.tierSets` in simc-items.mjs).
//
// Nothing in Blizzard's data ties a set to a raid, and the next season's sets are
// there from patch day, before its raid opens. So TIER_SEASONS has each season's
// set numbers; a raid newer than the list gets the newest class sets, if they are
// one for every class and nothing else. Either way a piece counts only when its
// own item data says it is one class's armor for a tier slot.
//
// Kept in <storage>/loot/tier-sets.json, which simc-check.mjs shares. A full
// answer is kept for good. What is missing is asked for again after a day, or
// after an hour when Blizzard didn't answer.

import fsp from 'node:fs/promises';
import path from 'node:path';
import { CLASS_TOKEN_OF_ID } from './character-profiles.mjs';
import { writeJsonSafe } from './safe-json.mjs';
import { norm } from './season.mjs';
import { SPECS } from './simc-items.mjs';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
/** How long a sim waits for a look-up: about 80 small requests, one at a time to be polite. */
const WAIT_MS = 2 * 60 * 1000;
const VERSION = 1;
// Limits for one look-up, should the data look different one day.
const MAX_PIECES = 10;
const MAX_SETS = 150;

/**
 * Each season: its raid's name, the journal instance ids of all its raids, and the
 * first and last number of its class sets, oldest first. A new season gets a line
 * here (docs/NewRaid.md).
 */
export const TIER_SEASONS = [
  { name: 'The Venomous Abyss', raids: [1317, 1320, 1324], sets: [2055, 2067] },
  { name: 'The Worldcore', raids: [1327], sets: [2116, 2128] },
];

const CLASS_NAMES = {
  DEATHKNIGHT: 'Death Knight', DEMONHUNTER: 'Demon Hunter', DRUID: 'Druid', EVOKER: 'Evoker', HUNTER: 'Hunter', MAGE: 'Mage', MONK: 'Monk',
  PALADIN: 'Paladin', PRIEST: 'Priest', ROGUE: 'Rogue', SHAMAN: 'Shaman', WARLOCK: 'Warlock', WARRIOR: 'Warrior',
};
const CLASSES = Object.keys(CLASS_NAMES);
const SLOT_NAMES = { HEAD: 'head', SHOULDER: 'shoulders', CHEST: 'chest', HAND: 'hands', LEGS: 'legs' };
const SLOTS = Object.keys(SLOT_NAMES);
/** Blizzard's inventory type -> tier slot. */
const SLOT_OF = new Map([...SLOTS.map((slot) => [slot, slot]), ['ROBE', 'CHEST']]);
const ARMOR_OF = Object.fromEntries(Object.values(SPECS).map((s) => [s.cls.toUpperCase(), s.armor]));

const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isId = (v) => Number.isInteger(v) && v > 0;
const isFull = (set) => SLOTS.every((slot) => isId(set?.[slot]));

/** Blizzard's item answer -> { cls, slot }, or null when it isn't one class's armor for a tier slot. */
export const pieceOf = (item) => {
  const links = item?.preview_item?.requirements?.playable_classes?.links;
  if (!Array.isArray(links) || links.length !== 1) return null;
  const cls = CLASS_TOKEN_OF_ID[links[0]?.id];
  const slot = SLOT_OF.get(item.inventory_type?.type);
  if (!cls || !slot || item.item_class?.id !== 4 || item.item_subclass?.id !== ARMOR_OF[cls]) return null;
  return { cls, slot };
};

/** The newest season one of these raids belongs to, as its place in TIER_SEASONS, or -1. */
const seasonOf = (raids) => TIER_SEASONS.findLastIndex((season) => raids.some((r) => season.raids.includes(r.id) || norm(season.name) === norm(r.name)));

/** Ids of the raids of the seasons before these raids' own: what they gave is last season's. */
export const pastRaids = (raids) => new Set(TIER_SEASONS.slice(0, Math.max(seasonOf(raids), 0)).flatMap((season) => season.raids));

/** What `sets` lacks, to follow "none for": "Mage, Priest (head, legs)", "any class", or '' when nothing. */
export const missingPieces = (sets) => {
  const missing = CLASSES.map((cls) => [cls, SLOTS.filter((slot) => !isId(sets?.[cls]?.[slot]))]).filter(([, slots]) => slots.length);
  if (missing.length === CLASSES.length && missing.every(([, slots]) => slots.length === SLOTS.length)) return 'any class';
  return missing
    .map(([cls, slots]) => (slots.length === SLOTS.length ? CLASS_NAMES[cls] : `${CLASS_NAMES[cls]} (${slots.map((s) => SLOT_NAMES[s]).join(', ')})`))
    .join(', ');
};

/** Which sets to look for: `sets` (first and last number), or `after` for a raid newer than the list. Null: neither. */
const wantedFor = (raids) => {
  const season = TIER_SEASONS[seasonOf(raids)];
  // The key holds the numbers: correcting them in a release asks again.
  if (season) return { key: season.sets.join('-'), name: season.name, sets: season.sets };
  const newest = Math.max(0, ...raids.map((r) => r.id).filter(isId));
  if (newest <= Math.max(...TIER_SEASONS.flatMap((r) => r.raids))) return null;
  const name = raids.find((r) => r.id === newest).name || `raid ${newest}`;
  return { key: `raid-${newest}`, name, after: Math.max(...TIER_SEASONS.map((r) => r.sets[1])) };
};

/** One set: [class, { HEAD, ..., set }], or null when it isn't one class's. `whole`: nothing less than the five pieces. */
const readSet = async (get, set, whole = false) => {
  const items = (await get(`/data/wow/item-set/${set}`))?.items;
  const ids = [...new Set((Array.isArray(items) ? items : []).map((i) => i?.id ?? i?.item?.id).filter(isId))].slice(0, MAX_PIECES);
  if (whole && ids.length !== SLOTS.length) return null;
  let cls = null;
  const pieces = {};
  const twice = new Set();
  for (const id of ids) {
    const piece = pieceOf(await get(`/data/wow/item/${id}`));
    if (piece) {
      if (cls && cls !== piece.cls) return null;
      if (pieces[piece.slot]) twice.add(piece.slot);
      cls = piece.cls;
      pieces[piece.slot] = id;
    } else if (whole) return null;
  }
  // Two pieces for one slot: no telling which is the right one.
  for (const slot of twice) delete pieces[slot];
  return cls && (!whole || isFull(pieces)) ? [cls, { ...pieces, set }] : null;
};

/**
 * The newest class sets above `after`: { <CLASS>: pieces } when they are thirteen in
 * a row, one for every class. Anything else, also a class set right beside the
 * thirteen, doesn't say which are the season's: {}.
 */
const newestSets = async (get, after) => {
  const index = (await get('/data/wow/item-set/index'))?.item_sets;
  const ids = (Array.isArray(index) ? index : []).map((s) => s?.id).filter((id) => isId(id) && id > after).sort((a, b) => b - a);
  const row = [];
  for (const [i, id] of ids.entries()) {
    if (i >= MAX_SETS) return {};
    if (row.length && id !== ids[i - 1] - 1) break;
    const got = await readSet(get, id, true);
    if (got) row.push(got);
    if (row.length > CLASSES.length || (row.length && !got)) break;
  }
  const sets = Object.fromEntries(row);
  return row.length === CLASSES.length && Object.keys(sets).length === CLASSES.length ? sets : {};
};

/** Until `job` ends, `ms` pass or `signal` stops it. */
const waitFor = async (job, ms, signal) => {
  let timer;
  let stop;
  await Promise.race([
    job,
    new Promise((resolve) => {
      stop = resolve;
      timer = setTimeout(resolve, ms);
      signal?.addEventListener('abort', resolve, { once: true });
      if (signal?.aborted) resolve();
    }),
  ]);
  clearTimeout(timer);
  signal?.removeEventListener('abort', stop);
};

/**
 * @param {object} o
 * @param {string} o.dir              <storage>/loot
 * @param {() => object | null} o.journal  journal.mjs (`configured`, `gameData`)
 */
export const createTierSets = ({ dir, journal, now = Date.now, log = console.warn }) => {
  const file = path.join(dir, 'tier-sets.json');
  const held = new Map(); // key -> what this process last found, should the file not be writable
  const flights = new Map(); // key -> the look-up under way

  // A file that can't be read, or is of another version, is one that isn't there: Blizzard is asked again.
  const readAll = async () => {
    try {
      const { v, raids } = JSON.parse(await fsp.readFile(file, 'utf8'));
      return v === VERSION && isPlain(raids) ? raids : {};
    } catch {
      return {};
    }
  };
  const known = async (key) => {
    const saved = (await readAll())[key];
    const own = held.get(key);
    const entry = isPlain(saved) && isPlain(saved.sets) && !(own?.at > saved.at) ? saved : own;
    return entry ?? { at: 0, next: 0, sets: {} };
  };

  /** Ask Blizzard for what `before` lacks, and save it. Never rejects. */
  const lookUp = async (wanted, before, get) => {
    const sets = { ...before.sets };
    let problem = null;
    try {
      if (wanted.sets) {
        for (let id = wanted.sets[0]; id <= wanted.sets[1]; id += 1) {
          if (Object.values(sets).some((s) => s?.set === id && isFull(s))) continue;
          const [cls, pieces] = (await readSet(get, id)) ?? [];
          // A class keeps its first full set.
          if (cls && !isFull(sets[cls])) sets[cls] = pieces;
        }
      } else Object.assign(sets, await newestSets(get, wanted.after));
    } catch (error) {
      problem = String(error?.message || error).slice(0, 300);
    }
    const missing = missingPieces(sets);
    const numbers = Object.values(sets).map((s) => s?.set).filter(isId);
    const which = numbers.length ? ` (sets ${Math.min(...numbers)} to ${Math.max(...numbers)})` : '';
    const entry = {
      name: wanted.name,
      at: now(),
      next: missing ? now() + (problem ? HOUR : DAY) : null,
      sets,
      ...(problem ? { problem } : {}),
    };
    held.set(wanted.key, entry);
    if (problem) log(`[simc] Tier pieces of ${wanted.name}: Blizzard could not be asked, again in an hour (${problem})`);
    else log(`[simc] Tier pieces of ${wanted.name}: ${missing ? `Blizzard has none for ${missing}` : 'all known'}${which}`);
    try {
      await writeJsonSafe(file, { v: VERSION, raids: { ...(await readAll()), [wanted.key]: entry } });
    } catch (error) {
      log(`[simc] Could not save ${path.basename(file)} (${error?.message || error})`);
    }
  };

  /**
   * The tier pieces for the loot table's raids: { name, sets: { <CLASS>: { HEAD,
   * SHOULDER, CHEST, HAND, LEGS } }, problem }, with only what is known. Asks
   * Blizzard first when something is missing and it is time to (`again`: now),
   * and waits for it `waitMs` at most; the look-up then goes on. Never throws.
   *
   * @param {{ id: number, name?: string }[]} raids
   */
  const of = async (raids, { waitMs = WAIT_MS, signal = null, again = false } = {}) => {
    const wanted = wantedFor(raids ?? []);
    if (!wanted) return { name: null, sets: {}, problem: null };
    let entry = await known(wanted.key);
    let problem = entry.problem ?? null;
    // More than a day ahead: saved while the clock was wrong.
    const wait = entry.next - now();
    const due = again || !(wait > 0 && wait <= DAY);
    const source = journal();
    if (!source?.configured || !source.gameData) problem = 'Blizzard API keys are not set in the server .env.';
    else if (due && !signal?.aborted && missingPieces(entry.sets)) {
      if (!flights.has(wanted.key)) {
        flights.set(wanted.key, lookUp(wanted, entry, source.gameData).finally(() => flights.delete(wanted.key)));
      }
      await waitFor(flights.get(wanted.key), waitMs, signal);
      entry = await known(wanted.key);
      problem = flights.has(wanted.key) ? 'Blizzard is still being asked. Try again in a few minutes.' : entry.problem ?? null;
    }
    const sets = {};
    for (const cls of CLASSES) {
      const pieces = SLOTS.filter((slot) => isId(entry.sets[cls]?.[slot])).map((slot) => [slot, entry.sets[cls][slot]]);
      if (pieces.length) sets[cls] = Object.fromEntries(pieces);
    }
    return { name: wanted.name, sets, problem };
  };

  return { of };
};
