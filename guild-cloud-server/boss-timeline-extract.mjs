// [RoomFortyRecorder] Boss timelines: reads one pull's full combat log and
// lists what the boss side cast and when (pure; no file system, no network).
//
// This is a port of the app's own rules, so the cooldown planner and Time
// trial agree on which enemies count as "the boss" and where phases start:
//
//  - Who the bosses are: src/renderer/logs/query.ts `enemyInfo` (the enemy the
//    raid hit hardest, plus any enemy with at least 30% of the top max health
//    that has at most 3 copies).
//  - Their casts: src/renderer/toplogs/timeline.ts `bossCasts`.
//  - The log's units, flags, owners and times: src/renderer/logs/store.ts
//    (StoreBuilder) and src/parsing/LogEvents.ts (parseLine).
//  - Phases: `phasesOf` + `ourPhases` (timeline.ts), see below.
//  - What is not a cast: src/parsing/MeterRules.ts (NOT_CASTS, NOT_CAST_NAMES,
//    SAME_CAST_WINDOW, ALWAYS_CASTS, copied here; boss-timeline.test.mjs
//    checks the copies still match).
//
// Parity with the app is tested on real logs
// (src/__tests__/renderer/BossTimelineParity.test.ts and
// boss-timeline.test.mjs hold the same numbers).
//
// What is kept and what is not (see docs/PullDesk.md):
//  - `cast` (SPELL_CAST_SUCCESS): what the app's bossCasts keeps: not a proc
//    (the same NOT_CASTS rules), and a spell cast again within 1.5 s by any
//    boss side unit is one mark (several bosses casting at once).
//  - `begin` (SPELL_CAST_START): every start, with the same 1.5 s rule so the
//    Nth begin and the Nth cast of a spell line up. No proc filter (it is a
//    rule about successful casts).
//  - At most MAX_CASTS entries, the earliest ones.
//  - How long a cast lasts (`e`, `ticks`; not in the app): a channel or a
//    ground effect logs its success at the start and then only damage, so the
//    length is read from the damage that follows. See `lastsOf`.
//  - Not ported: the Logs page's re-crediting of "_SUPPORT" damage to the
//    supporting raider (it moves damage between raiders, which cannot change
//    which enemy was hit hardest).
//  - Phases come from Warcraft Logs' own phase transitions of a reference
//    kill (`options.reference`: { phases, phaseNames, enemy, duration } as in
//    a saved Time trial track), found in our log through the enemy casts that
//    mark each phase start, exactly as Time trial's `ourPhases` does. A log
//    carries no phase markers of its own, so without a reference the
//    timeline has one phase.

export const MAX_CASTS = 5000;
/** Enemy cast times kept in the result (for finding phases later). */
export const MAX_ENEMY_TIMES = 20000;

/** A cast this many ticks long "lasts"; fewer is a hit. */
export const MIN_TICKS = 3;
/** Ticks kept per cast, the first ones (`e` is still the real end). */
export const MAX_TICKS = 100;
/** Several raiders hit within this many seconds are one tick. */
const TICK_WINDOW = 0.3;
/** A longer wait for the next tick means it was over. */
const TICK_GAP = 3.5;
/** The first tick may be logged just before the cast that makes it. */
const TICK_EARLY = 0.1;

const NO_GUID = '0000000000000000';

// ---- Counting rules (copy of src/parsing/MeterRules.ts) ---------------------

export const NOT_CASTS = new Set([
  // Demon Hunter
  204255, 228537, 328951, 209693, 328957, 1223412,
  // Priest
  147193, 341263,
  // Paladin
  415388,
  // Hunter
  272790, 260286,
  // Death Knight
  323798, 383312, 383313, 323710,
  // Rogue
  452538,
  // Evoker
  395495, 395498,
  // Throw Glaive's and Reaver's Glaive's extra throws
  393035, 337819, 444686,
  // Death Knight
  434144,
  // Evoker
  1265991, 355941,
  // Priest
  64844,
  // Warrior
  126664,
  // Items and old effects
  324748, 324260, 336885, 354050,
]);
export const NOT_CAST_NAMES = new Set(['Lightspire Core']);
export const SAME_CAST_WINDOW = 0.75;
export const ALWAYS_CASTS = new Set([342247]);

/** Several bosses casting the same thing at once are one mark. */
export const REPEAT_WINDOW = 1.5;

const RENAMED = { 370537: 'Stasis (Store)', 370564: 'Stasis (Release)' };

// ---- Log lines (port of src/parsing/LogEvents.ts) -----------------------------

const DECIMAL = /^-?\d+\.\d+$/;

/** The comma separated fields of a line's body; with `max`, only the first ones. */
export const splitFields = (body, max = Infinity) => {
  const out = [];
  let value = '';
  let quoted = false;
  for (let i = 0; i < body.length; i += 1) {
    const c = body[i];
    if (quoted) {
      if (c === '"') quoted = false;
      else value += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      out.push(value);
      if (out.length >= max) return out;
      value = '';
    } else value += c;
  }
  out.push(value);
  return out;
};

const int = (value) => {
  const n = Number.parseInt(value ?? '', 10);
  return Number.isFinite(n) ? n : 0;
};
const hex = (value) => Number.parseInt(value ?? '0', 16) || 0;

const positionIndex = (args, from) => {
  for (let i = from + 4; i < args.length - 1; i += 1) {
    if (DECIMAL.test(args[i]) && DECIMAL.test(args[i + 1])) return i;
  }
  return -1;
};

const eventName = (line) => {
  const start = line.indexOf('  ');
  if (start < 0) return '';
  const comma = line.indexOf(',', start + 2);
  return line.slice(start + 2, comma < 0 ? undefined : comma);
};

const HAS_ADVANCED = (type) =>
  type.endsWith('_DAMAGE') ||
  type.endsWith('_DAMAGE_LANDED') ||
  type.endsWith('_HEAL') ||
  type.endsWith('_ENERGIZE') ||
  type.endsWith('_DRAIN') ||
  type.endsWith('_LEECH') ||
  type === 'SPELL_CAST_SUCCESS' ||
  type === 'DAMAGE_SPLIT';

const DAMAGE = new Set([
  'SPELL_DAMAGE',
  'SPELL_PERIODIC_DAMAGE',
  'RANGE_DAMAGE',
  'SWING_DAMAGE',
  'DAMAGE_SPLIT',
  'ENVIRONMENTAL_DAMAGE',
]);
const MISSED = new Set(['SPELL_MISSED', 'SPELL_PERIODIC_MISSED', 'RANGE_MISSED', 'SWING_MISSED']);
/** What a tick looks like: a hit by a spell, absorbed or immune ones too. */
const TICKS = new Set(['SPELL_DAMAGE', 'SPELL_PERIODIC_DAMAGE', 'RANGE_DAMAGE', 'SPELL_MISSED', 'SPELL_PERIODIC_MISSED', 'RANGE_MISSED']);
const WANTED = new Set([
  ...DAMAGE,
  ...MISSED,
  'SPELL_HEAL',
  'SPELL_PERIODIC_HEAL',
  'SPELL_ABSORBED',
  'SPELL_HEAL_ABSORBED',
  'SPELL_CAST_SUCCESS',
  'SPELL_CAST_START',
  'SPELL_AURA_APPLIED',
  'SPELL_AURA_REMOVED',
  'SPELL_AURA_APPLIED_DOSE',
  'SPELL_AURA_REMOVED_DOSE',
  'SPELL_AURA_REFRESH',
  'UNIT_DIED',
  'SPELL_INTERRUPT',
  'SPELL_DISPEL',
  'SPELL_STOLEN',
  'SPELL_ENERGIZE',
  'SPELL_PERIODIC_ENERGIZE',
  'SPELL_SUMMON',
  'SPELL_RESURRECT',
]);

/** One line's fields (only the ones the timeline needs), or null. */
const parseEvent = (line) => {
  const start = line.indexOf('  ');
  if (start < 0) return null;
  const type = eventName(line);
  if (!WANTED.has(type)) return null;
  const args = splitFields(line.slice(start + 2));
  if (args.length < 9) return null;
  const e = {
    type,
    src: args[1],
    srcName: args[2] === 'nil' ? '' : args[2],
    srcFlags: hex(args[3]),
    dst: args[5],
    dstName: args[6] === 'nil' ? '' : args[6],
    dstFlags: hex(args[7]),
    spellId: 0,
    spellName: '',
    info: NO_GUID,
    infoOwner: NO_GUID,
    infoMaxHp: 0,
    amount: 0,
    absorbed: 0,
    missType: '',
    attacker: NO_GUID,
    attackSpellId: 0,
    attackSpellName: '',
  };
  const swing = type.startsWith('SWING_');
  const env = type.startsWith('ENVIRONMENTAL_');
  let at = 9;
  if (!swing && !env && type !== 'UNIT_DIED' && type !== 'UNIT_DESTROYED') {
    e.spellId = int(args[9]);
    e.spellName = args[10] ?? '';
    at = 12;
  }
  if (swing) {
    e.spellId = 1;
    e.spellName = 'Melee';
  }
  if (HAS_ADVANCED(type) || env) {
    const pos = positionIndex(args, at);
    if (pos > 0) {
      e.info = args[at];
      e.infoOwner = args[at + 1];
      e.infoMaxHp = int(args[at + 3]);
      at = pos + 5;
    }
  }
  if (env) {
    e.spellId = -1;
    e.spellName = args[at] || 'Environment';
    at += 1;
  }
  if (type.endsWith('_DAMAGE') || type.endsWith('_DAMAGE_LANDED') || type === 'DAMAGE_SPLIT') {
    e.amount = int(args[at]);
    e.absorbed = int(args[at + 6]);
  } else if (type.endsWith('_MISSED')) {
    e.missType = args[at] ?? '';
    e.amount = int(args[at + 2]);
    if (e.missType === 'ABSORB') {
      e.absorbed = e.amount;
      e.amount = 0;
    }
  } else if (type === 'SPELL_ABSORBED') {
    const withSpell = /^0x/i.test(args[11] ?? '') && /^\d+$/.test(args[9] ?? '');
    const a = withSpell ? 12 : 9;
    e.attacker = e.src;
    e.attackSpellId = withSpell ? int(args[9]) : 1;
    e.attackSpellName = withSpell ? (args[10] ?? '') : 'Melee';
    e.src = args[a];
    e.srcName = args[a + 1] === 'nil' ? '' : (args[a + 1] ?? '');
    e.srcFlags = hex(args[a + 2]);
    e.spellId = int(args[a + 4]);
    e.spellName = args[a + 5] ?? '';
  }
  return e;
};

const isFriendlyFlags = (flags) => (flags & 0x10) !== 0;
export const isPlayerGuid = (guid) => Boolean(guid && guid.startsWith('Player-'));
export const shortName = (name) => name.split('-')[0];

// "M/D/YYYY HH:MM:SS.ffff" -> seconds (store.ts lineSeconds).
const STAMP = /^\s*(\d+)\/(\d+)(?:\/(\d+))?\s+(\d+):(\d+):(\d+(?:\.\d+)?)/;
export const makeLineSeconds = () => {
  const day = { key: '', base: 0 };
  return (line) => {
    const m = STAMP.exec(line);
    if (!m) return Number.NaN;
    const key = `${m[1]}/${m[2]}/${m[3] ?? ''}`;
    if (key !== day.key) {
      day.key = key;
      day.base = Date.UTC(Number(m[3]) || 2000, Number(m[1]) - 1, Number(m[2])) / 1000;
    }
    return day.base + Number(m[4]) * 3600 + Number(m[5]) * 60 + Number(m[6]);
  };
};

// ---- Counting rules: casts that are not presses (MeterRules CastFilter) ------

const makeCastFilter = () => {
  const last = new Map();
  return (caster, spellId, name, t) => {
    if (NOT_CASTS.has(spellId) || NOT_CAST_NAMES.has(name)) return true;
    if (ALWAYS_CASTS.has(spellId)) return false;
    const key = `${caster}|${name}`;
    const known = last.get(key);
    if (known && known[1] !== spellId && t - known[0] <= SAME_CAST_WINDOW) return true;
    last.set(key, [t, spellId]);
    return false;
  };
};

// ---- Phases (ports of timeline.ts phasesOf / ourPhases) -----------------------

/** Their phases from a reference track's Warcraft Logs phase transitions. */
export const phasesOf = (reference) => {
  const list = [...(reference?.phases ?? [])].sort((a, b) => a[0] - b[0]);
  if (list.length < 2) return [];
  return list.map(([from, id], i) => ({
    id,
    name: reference.phaseNames?.[String(id)] || `Phase ${i + 1}`,
    from: i === 0 ? 0 : from,
    to: i + 1 < list.length ? list[i + 1][0] : reference.duration,
  }));
};

/**
 * Where each of their phases started in our pull: an enemy ability first cast
 * just after their phase start (and not in the phase before) marks it; ours
 * starts that long before our first cast of it. Phases we never reached (or
 * can't find) are left out. `ours`: spell ID -> times of enemy casts.
 */
export const ourPhases = (reference, ours, duration) => {
  const theirs = phasesOf(reference);
  if (theirs.length < 2 || !reference.enemy?.length) return [];
  const byId = new Map();
  reference.enemy.forEach(([t, id]) => {
    const list = byId.get(id) ?? [];
    list.push(t);
    byId.set(id, list);
  });
  byId.forEach((l) => l.sort((a, b) => a - b));
  const starts = [0];
  for (let k = 1; k < theirs.length; k += 1) {
    const T = theirs[k].from;
    const prev = theirs[k - 1].from;
    const candidates = [];
    byId.forEach((times, id) => {
      const after = times.find((t) => t >= T - 1);
      if (after === undefined || after > T + 30) return;
      if (times.some((t) => t >= prev && t < T - 1)) return;
      candidates.push({ id, offset: after - T, fresh: times[0] >= T - 1 });
    });
    candidates.sort((a, b) => Number(b.fresh) - Number(a.fresh) || a.offset - b.offset);
    const ourPrev = starts[k - 1];
    let found = null;
    candidates.some((c) => {
      const mine = ours.get(c.id)?.find((t) => t > ourPrev + 1);
      if (mine === undefined) return false;
      const start = Math.max(ourPrev + 1, mine - Math.max(0, c.offset));
      found = Math.round(start * 10) / 10;
      return true;
    });
    if (found === null) break;
    starts.push(found);
  }
  return starts.map((from, i) => ({
    name: theirs[i].name,
    from,
    to: i + 1 < starts.length ? starts[i + 1] : duration,
  }));
};

const round1 = (value) => Math.round(value * 10) / 10;

// ---- How long a cast lasts ------------------------------------------------------

/** Hits as ticks: sorted, and those within TICK_WINDOW of a tick's first are it. */
const ticksOf = (times) => {
  const out = [];
  [...times]
    .sort((a, b) => a - b)
    .forEach((t) => {
      // In whole ms: 67.5 - 67.2 must not depend on float rounding.
      if (!out.length || Math.round((t - out[out.length - 1]) * 1000) > TICK_WINDOW * 1000) out.push(t);
    });
  return out;
};

/**
 * Gives every cast that lasts its end `e` and its `ticks`: the damage after it
 * from the same enemy (or its summons), until the ability's next entry or a
 * wait over TICK_GAP. Damage with the cast's own spell ID counts first; when
 * that is no series, damage with the same spell name does too (the ticking
 * spell often has its own ID), unless that ID is an ability with casts of its
 * own. MIN_TICKS ticks or more last; anything less stays a point.
 * @param marks `{ at, spellId, kind, npcId }` in time order (`at`: exact seconds)
 * @param hits `{ npcIds, spellId, times }`, one per source and spell
 * @param nameOf spell ID -> name
 */
const lastsOf = (marks, hits, nameOf) => {
  const castIds = new Set(marks.map((m) => m.spellId));
  const starts = new Map(); // spell ID, or enemy and name -> when each of its entries is
  const note = (key, at) => {
    const list = starts.get(key) ?? [];
    list.push(at);
    starts.set(key, list);
  };
  marks.forEach((m) => {
    note(m.spellId, m.at);
    // Another boss's spell of that name ends nothing here.
    if (nameOf(m.spellId)) note(`${m.npcId}|${nameOf(m.spellId)}`, m.at);
  });
  const series = new Map();
  const seriesFor = (npcId, spellId, byName) => {
    const key = `${npcId}|${spellId}|${byName}`;
    if (!series.has(key)) {
      const name = byName ? nameOf(spellId) : '';
      const mine = hits.filter(
        (h) => h.npcIds.includes(npcId) && (h.spellId === spellId || (name && !castIds.has(h.spellId) && nameOf(h.spellId) === name)),
      );
      series.set(key, ticksOf(mine.flatMap((h) => h.times)));
    }
    return series.get(key);
  };
  const run = (mark, byName) => {
    const from = mark.at - TICK_EARLY;
    const nextOf = (key) => starts.get(key)?.find((at) => at > mark.at) ?? Infinity;
    const to = Math.min(nextOf(mark.spellId), byName ? nextOf(`${mark.npcId}|${nameOf(mark.spellId)}`) : Infinity) - TICK_EARLY;
    const out = [];
    let last = mark.at;
    for (const t of seriesFor(mark.npcId, mark.spellId, byName)) {
      if (t < from) continue;
      if (t >= to || t - last > TICK_GAP) break;
      out.push(t);
      last = t;
    }
    return out;
  };
  marks.forEach((mark) => {
    if (mark.kind !== 'cast') return;
    let ticks = run(mark, false);
    if (ticks.length < MIN_TICKS) ticks = run(mark, true);
    if (ticks.length < MIN_TICKS) return;
    mark.e = round1(ticks[ticks.length - 1]);
    mark.ticks = ticks.slice(0, MAX_TICKS).map((t) => Math.max(mark.t, round1(t)));
  });
};

// ---- The log -------------------------------------------------------------------

/** Lines of a text without making a giant array. */
export function* linesOf(text) {
  let at = 0;
  while (at < text.length) {
    let next = text.indexOf('\n', at);
    if (next < 0) next = text.length;
    yield text.slice(at, next);
    at = next + 1;
  }
}

/**
 * The boss timeline of one pull.
 * @param {string | Iterable<string>} source the log text, or its lines
 * @param {{ encounterId?: number, reference?: object }} [options]
 *   encounterId: read only the ENCOUNTER_START with this ID (default: the first);
 *   reference: see "Phases" above.
 * @returns the contract's Timeline without pullId and difficultyId:
 *   { v, encounterId, duration, phases, casts, abilities, npcs }; a cast that
 *   lasts also has `e` (its last tick) and `ticks`
 */
export const extractBossTimeline = (source, { encounterId = 0, reference = null } = {}) => {
  const lineSeconds = makeLineSeconds();
  const isProc = makeCastFilter();

  // Units, as store.ts keeps them.
  const units = [];
  const unitIndex = new Map();
  const unit = (guid, rawName, flags) => {
    if (!guid || guid === NO_GUID) return -1;
    const name = rawName === 'Unknown' || rawName === 'nil' ? '' : rawName;
    let i = unitIndex.get(guid);
    if (i === undefined) {
      i = units.length;
      unitIndex.set(guid, i);
      const player = isPlayerGuid(guid);
      units.push({
        guid,
        name: player ? shortName(name) : name,
        player,
        friendly: isFriendlyFlags(flags),
        owner: -1,
        root: i,
        raider: false,
        npcId: player ? 0 : Number(guid.split('-')[5]) || 0,
        maxHp: 0,
      });
    } else if (name && !units[i].name) {
      const u = units[i];
      u.name = isPlayerGuid(guid) ? shortName(name) : name;
      if (flags) u.friendly = isFriendlyFlags(flags);
    }
    return i;
  };

  const specs = new Set();
  const spellNames = new Map();
  const noteSpell = (id, name) => {
    if (id > 0 && name && !spellNames.get(id)) spellNames.set(id, RENAMED[id] ?? name);
  };
  // Damage the raid did, by [source unit, target unit] (the boss is the
  // enemy hit hardest).
  const hits = new Map();
  // Non-player sources' casts and cast starts, in log order.
  const events = [];
  // When each non-player source hit our side with each spell, as ticks.
  const struck = new Map();

  let start = -1;
  let begun = false; // the wanted encounter has started
  let readId = 0;
  let fightSeconds = 0;
  let endSeen = 0;
  let lastT = 0;
  let done = false;

  const feed = (line) => {
    if (line.includes('  ENCOUNTER_START,')) {
      if (begun) {
        // Another encounter after the one we read: stop.
        if (encounterId) done = true;
        return;
      }
      const id = Number(/ENCOUNTER_START,(\d+)/.exec(line)?.[1]) || 0;
      if (encounterId && id !== encounterId) return;
      begun = true;
      readId = id;
      start = lineSeconds(line);
      if (!Number.isFinite(start)) start = 0;
      return;
    }
    if (start < 0) return;
    if (line.includes('  ENCOUNTER_END,')) {
      const end = lineSeconds(line);
      if (Number.isFinite(end)) endSeen = end;
      const fields = line.slice(line.indexOf('  ') + 2).split(',');
      const ms = Number(fields[fields.length - 1]);
      if (ms > 0) fightSeconds = ms / 1000;
      done = true;
      return;
    }
    if (line.includes('  COMBATANT_INFO,')) {
      const head = line.slice(line.indexOf('  ') + 2, line.indexOf('['));
      const fields = head.split(',');
      specs.add(fields[1]);
      // The units its buff list names (creation order only matters for ties).
      const open = line.indexOf('[');
      const close = line.indexOf(']', open);
      const auraOpen = line.lastIndexOf('[');
      const auraClose = line.indexOf(']', auraOpen);
      if (auraOpen > close && auraClose > auraOpen) {
        const parts = line.slice(auraOpen + 1, auraClose).split(',');
        unit(fields[1], '', 0);
        for (let k = 0; k + 1 < parts.length; k += 3) {
          const caster = parts[k].trim();
          const spellId = Number(parts[k + 1]);
          if (!caster.includes('-') || !(spellId > 0)) continue;
          unit(caster, '', 0);
        }
      }
      return;
    }
    if (line.includes('_SUPPORT,')) {
      // Only the units it names (see the header on what is not ported).
      const type = line.slice(line.indexOf('  ') + 2, line.indexOf(','));
      if (!type.includes('DAMAGE')) return;
      const e = parseEvent(line.replace('_SUPPORT,', ','));
      if (!e) return;
      const supporter = line.slice(line.lastIndexOf(',') + 1).trim();
      if (!isPlayerGuid(supporter)) return;
      if (!unitIndex.has(e.src) || !unitIndex.has(e.dst)) return;
      unit(supporter, '', 0);
      return;
    }
    const e = parseEvent(line);
    if (!e) return;
    const at = lineSeconds(line);
    let t = Number.isFinite(at) ? at - start : lastT;
    if (t < -43200) t += 86400;
    lastT = t;
    if (Number.isFinite(at)) endSeen = Math.max(endSeen, at);

    const src = unit(e.src, e.srcName, e.srcFlags);
    const dst = unit(e.dst, e.dstName, e.dstFlags);
    if (e.infoMaxHp > 0) {
      const who = e.info === e.src ? src : e.info === e.dst ? dst : -1;
      if (who >= 0 && e.infoMaxHp > units[who].maxHp) units[who].maxHp = e.infoMaxHp;
    }
    if (e.info !== NO_GUID && e.infoOwner !== NO_GUID) {
      const pet = unit(e.info, '', 0);
      const owner = unit(e.infoOwner, '', 0);
      if (pet >= 0 && owner >= 0 && !units[pet].player) units[pet].owner = owner;
    }
    const { type } = e;
    noteSpell(e.spellId, e.spellName);
    // Our side by the line's own flags: a pet may be known before its owner is.
    if (TICKS.has(type) && e.spellId > 0 && src >= 0 && !units[src].player && (isPlayerGuid(e.dst) || isFriendlyFlags(e.dstFlags))) {
      const key = `${src}|${e.spellId}`;
      const known = struck.get(key) ?? { src, spellId: e.spellId, times: [] };
      // The whole raid hit at once is one time (ticksOf does the rest).
      if (known.times[known.times.length - 1] !== t) known.times.push(t);
      struck.set(key, known);
    }
    if (DAMAGE.has(type) || (MISSED.has(type) && e.missType === 'ABSORB')) {
      if (dst >= 0 && src >= 0) {
        const key = src * 4194304 + dst;
        hits.set(key, (hits.get(key) ?? 0) + e.amount + e.absorbed);
      }
    } else if (type === 'SPELL_ABSORBED') {
      unit(e.attacker, '', 0);
      noteSpell(e.attackSpellId, e.attackSpellName);
    } else if (type === 'SPELL_SUMMON') {
      if (dst >= 0 && src >= 0) units[dst].owner = src;
    } else if (type === 'SPELL_CAST_SUCCESS' || type === 'SPELL_CAST_START') {
      const cast = type === 'SPELL_CAST_SUCCESS';
      // A cast is judged in log order whoever casts it (CastFilter keeps
      // its own memory per caster and spell name).
      const proc = cast && src >= 0 && isProc(src, e.spellId, e.spellName, t);
      if (src >= 0 && !units[src].player) {
        events.push({ src, spellId: e.spellId, cast, proc, t: Math.fround(t) });
      }
    }
  };

  try {
    const lines = typeof source === 'string' ? linesOf(source) : source;
    for (const line of lines) {
      if (typeof line !== 'string') continue;
      try {
        feed(line);
      } catch {
        // A line we can't read is skipped.
      }
      if (done) break;
    }
  } catch {
    // An unreadable source: what was read so far stands.
  }

  if (!begun) {
    return {
      v: 1,
      encounterId: Number(encounterId) || 0,
      duration: 0,
      phases: [{ n: 1, t: 0, label: 'Phase 1' }],
      casts: [],
      abilities: {},
      npcs: {},
      enemy: {},
    };
  }

  // ---- finish (store.ts StoreBuilder.finish) -----------------------------------
  units.forEach((u) => {
    if (specs.has(u.guid)) {
      u.raider = true;
      u.friendly = true;
    }
  });
  if (!specs.size) {
    units.forEach((u) => {
      if (u.player && u.friendly) u.raider = true;
    });
  }
  units.forEach((u, i) => {
    let root = i;
    for (let hop = 0; hop < 4 && units[root].owner >= 0; hop += 1) root = units[root].owner;
    u.root = root;
    if (u.owner >= 0) u.friendly = units[root].friendly || u.friendly;
  });
  const duration = fightSeconds > 0 ? fightSeconds : Math.max(1, endSeen - start);

  // The boss: the enemy the raid hit hardest (the first unit wins a tie).
  const damage = new Float64Array(units.length);
  hits.forEach((amount, key) => {
    const s = Math.floor(key / 4194304);
    const d = key - s * 4194304;
    const by = units[units[s].root];
    if (by.raider && !units[d].friendly) damage[d] += amount;
  });
  let boss = -1;
  damage.forEach((v, i) => {
    if (boss < 0 || v > damage[boss]) boss = i;
  });

  // enemyInfo(): bosses are lots of health and only one or a few of them.
  const hostile = units.filter((u) => !u.player && !u.friendly && !units[u.root].player && u.npcId);
  let top = 0;
  hostile.forEach((u) => {
    if (u.maxHp > top) top = u.maxHp;
  });
  const bosses = new Set();
  if (boss >= 0 && units[boss].npcId) bosses.add(units[boss].npcId);
  const copies = new Map();
  hostile.forEach((u) => copies.set(u.npcId, (copies.get(u.npcId) ?? 0) + 1));
  hostile.forEach((u) => {
    if (top && u.maxHp >= top * 0.3 && (copies.get(u.npcId) ?? 0) <= 3) bosses.add(u.npcId);
  });

  // bossCasts(): the boss side's casts, repeats within 1.5 s one mark.
  const out = [];
  const lastMark = { cast: new Map(), begin: new Map() };
  events.forEach((ev) => {
    if (ev.proc) return;
    const u = units[ev.src];
    if (!bosses.has(u.npcId)) return;
    const seen = ev.cast ? lastMark.cast : lastMark.begin;
    if (ev.t - (seen.get(ev.spellId) ?? -9) < REPEAT_WINDOW) return;
    seen.set(ev.spellId, ev.t);
    out.push({ t: round1(ev.t), at: ev.t, spellId: ev.spellId, kind: ev.cast ? 'cast' : 'begin', npcId: u.npcId });
  });
  // Log order is time order, but a line we couldn't date could break that.
  out.sort((a, b) => a.t - b.t);
  const marks = out.slice(0, MAX_CASTS);
  // A summon's hits count as its owner's too.
  const bossHits = [...struck.values()]
    .filter((h) => !units[h.src].friendly && !units[units[h.src].root].player)
    .map((h) => ({ npcIds: [units[h.src].npcId, units[units[h.src].root].npcId], spellId: h.spellId, times: h.times }))
    .filter((h) => h.npcIds.some((id) => bosses.has(id)));
  lastsOf(marks, bossHits, (id) => spellNames.get(id) ?? '');
  const casts = marks.map(({ at, ...cast }) => {
    void at;
    return cast;
  });

  const abilities = {};
  const counts = new Map();
  casts.forEach((c) => {
    const entry = counts.get(c.spellId) ?? { cast: 0, begin: 0, npcId: c.npcId };
    entry[c.kind] += 1;
    counts.set(c.spellId, entry);
  });
  counts.forEach((entry, spellId) => {
    abilities[spellId] = {
      name: spellNames.get(spellId) || `Spell ${spellId}`,
      npcId: entry.npcId,
      // How many times the boss cast it: successes, or starts for a spell
      // only ever seen starting.
      count: entry.cast || entry.begin,
    };
  });
  const npcs = {};
  casts.forEach((c) => {
    if (npcs[c.npcId]) return;
    const named = units.find((u) => u.npcId === c.npcId && u.name);
    npcs[c.npcId] = { name: named?.name || `Creature ${c.npcId}` };
  });

  // Every hostile non-player cast, by spell (what ourPhases looks for). Kept
  // in the result too, so phases can be found later when a reference kill
  // turns up (boss-timeline.mjs keeps it, privately, in the saved file).
  const ours = new Map();
  events.forEach((ev) => {
    if (!ev.cast) return;
    const u = units[ev.src];
    if (!u.player && !u.friendly && !units[u.root].player) {
      const list = ours.get(ev.spellId) ?? [];
      list.push(ev.t);
      ours.set(ev.spellId, list);
    }
  });
  const enemy = {};
  let kept = 0;
  const all = [];
  ours.forEach((times, spellId) => times.forEach((t) => all.push([t, spellId])));
  all.sort((x, y) => x[0] - y[0]);
  for (const [t, spellId] of all) {
    if (kept >= MAX_ENEMY_TIMES) break;
    (enemy[spellId] ??= []).push(round1(t));
    kept += 1;
  }

  // Phases.
  let phases = [{ n: 1, t: 0, label: 'Phase 1' }];
  if (reference) {
    try {
      const found = ourPhases(reference, ours, duration);
      if (found.length) phases = found.map((p, i) => ({ n: i + 1, t: p.from, label: p.name }));
    } catch {
      // A reference we can't use: one phase.
    }
  }

  return {
    v: 1,
    encounterId: readId,
    duration: round1(duration),
    phases,
    casts,
    abilities,
    npcs,
    enemy,
  };
};
