// [RoomFortyRecorder] Boss debuffs: reads one pull's full combat log and lists
// what the boss put on the raiders (pure; no file system, no network).
//
// A debuff counts when a raider gets it from something that is not a player, a
// pet or under a player's control, or from no unit at all (ground, the fight
// itself). A spell that any of those cast or applied anywhere in the same log is
// left out altogether: it is a class spell that was reflected, used while mind
// controlled, or cast by a guardian. One thing doesn't count for that: an aura
// put on a pet or guardian, because a raider's boss debuff is copied onto theirs.
//
// The result holds no raider names or GUIDs, only counts.
import { isPlayerGuid, linesOf, makeLineSeconds, shortName, splitFields } from './boss-timeline-extract.mjs';
import { roleForSpec, splitArgs } from './pulldesk-analyze.mjs';

/** Source names kept per spell. */
export const MAX_SOURCES = 3;
/** A debuff that goes this close to a death, or the end of the pull, was cut short by it. */
export const SAME_MOMENT = 0.5;

/** The object flag of anything a player controls: players, pets, guardians, the mind controlled. */
const PLAYER_CONTROL = 0x100;

const round1 = (value) => Math.round(value * 10) / 10;
const median = (sorted) => (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.ceil((sorted.length - 1) / 2)]) / 2;

const playerSide = (guid, flags) => guid.startsWith('Player-') || guid.startsWith('Pet-') || (Number.parseInt(flags, 16) & PLAYER_CONTROL) !== 0;
const noUnit = (guid) => !/[^0]/.test(guid);

/**
 * The boss debuffs of one pull.
 * @param {string | Iterable<string>} source the log text, or its lines
 * @param {{ encounterId?: number }} [options] read only the ENCOUNTER_START with this ID (default: the first)
 * @returns [{ id, name, hits, people, tanks, healers, dps, seconds, typical,
 *   stacks, refreshed, source, first }], the ones on most raiders first.
 *   `seconds` and `typical` are 0 when no time could be measured.
 */
export const extractBossDebuffs = (source, { encounterId = 0 } = {}) => {
  const lineSeconds = makeLineSeconds();
  const spells = new Map(); // id -> what is known of it
  const playerSpells = new Set(); // cast or applied by our side
  const specs = new Map(); // guid -> spec id
  const open = new Map(); // guid -> Map(spell id -> [{ src, at }])
  const deaths = new Map(); // guid -> [t]
  const playerNames = new Set();
  let start = NaN;
  let inside = false;
  let endT = Infinity;
  // Seconds into the pull. A log without years starts them again at 1/1.
  const since = (line) => {
    const t = lineSeconds(line) - start;
    return t < -180 * 86400 ? t + 366 * 86400 : t;
  };

  for (const line of typeof source === 'string' ? linesOf(source) : source) {
    const aura = line.includes('SPELL_AURA_');
    const cast = !aura && line.includes('  SPELL_CAST_SUCCESS,');
    if (!aura && !cast) {
      if (line.includes('  ENCOUNTER_START,')) {
        const id = Number(/ENCOUNTER_START,(\d+)/.exec(line)?.[1]) || 0;
        if (Number.isNaN(start) && (!encounterId || id === encounterId)) {
          start = lineSeconds(line);
          inside = !Number.isNaN(start);
        }
      } else if (!inside) continue;
      else if (line.includes('  ENCOUNTER_END,')) {
        endT = since(line);
        inside = false;
      } else if (line.includes('  COMBATANT_INFO,')) {
        const args = splitArgs(line.slice(line.indexOf('  ') + 2).trim());
        specs.set(args[1], Number.parseInt(args[25], 10));
      } else if (line.includes('  UNIT_DIED,')) {
        const args = splitFields(line.slice(line.indexOf('  ') + 2).trim());
        // A last field of 1 is Feign Death and the like.
        if (!isPlayerGuid(args[5]) || args[9] === '1') continue;
        const t = since(line);
        if (!deaths.has(args[5])) deaths.set(args[5], []);
        deaths.get(args[5]).push(t);
        open.delete(args[5]);
      }
      continue;
    }

    const gap = line.indexOf('  ');
    if (gap < 0) continue;
    // event, source (4), target (4), spell id, name, school, type, stacks
    const args = splitFields(line.slice(gap + 2).trimEnd(), 14);
    const [event, src, srcName, srcFlags, , dst, dstName, dstFlags] = args;
    const spellId = Number(args[9]);
    if (!spellId || !src) continue;
    if (isPlayerGuid(src)) playerNames.add(shortName(srcName));
    if (isPlayerGuid(dst)) playerNames.add(shortName(dstName));
    // Broken auras name whoever broke them, not who put them on (and are removed on their own line).
    if (event.startsWith('SPELL_AURA_BROKEN')) continue;
    // By the flags, also with no unit: a player's spell is sometimes logged that way.
    if (playerSide(src, srcFlags)) {
      if (cast || isPlayerGuid(dst) || !playerSide(dst ?? '', dstFlags)) playerSpells.add(spellId);
      continue;
    }
    if (!inside || cast || args[12] !== 'DEBUFF' || !isPlayerGuid(dst)) continue;

    const t = since(line);
    let spell = spells.get(spellId);
    if (!spell) {
      spell = { id: spellId, name: args[10], hits: 0, people: new Set(), times: [], stacks: 0, refreshed: false, sources: new Set(), first: 0 };
      spells.set(spellId, spell);
    }
    let held = open.get(dst);
    if (!held) open.set(dst, (held = new Map()));
    const list = held.get(spellId) ?? [];
    let at = list.findIndex((a) => a.src === src);

    if (event === 'SPELL_AURA_APPLIED') {
      if (!spell.hits) spell.first = t;
      spell.hits += 1;
      spell.people.add(dst);
      if (!noUnit(src) && srcName !== 'nil') spell.sources.add(srcName);
      if (at >= 0) list[at] = { src, at: t };
      else list.push({ src, at: t });
      held.set(spellId, list);
    } else if (event === 'SPELL_AURA_REFRESH') {
      spell.refreshed = true;
    } else if (event === 'SPELL_AURA_APPLIED_DOSE' || event === 'SPELL_AURA_REMOVED_DOSE') {
      spell.stacks = Math.max(spell.stacks, Number(args[13]) || 0);
      if (event === 'SPELL_AURA_APPLIED_DOSE') spell.refreshed = true;
    } else if (event === 'SPELL_AURA_REMOVED') {
      // Put on by one unit and taken off by none, or the other way round.
      if (at < 0 && list.length && (noUnit(src) || noUnit(list[0].src))) at = 0;
      // Not found: it was on them before the pull.
      if (at < 0) continue;
      const [had] = list.splice(at, 1);
      spell.times.push({ who: dst, end: t, length: t - had.at });
    }
  }

  const cutShort = ({ who, end }) => end >= endT - SAME_MOMENT || (deaths.get(who) ?? []).some((t) => Math.abs(end - t) <= SAME_MOMENT);
  const out = [];
  for (const spell of spells.values()) {
    if (!spell.hits || playerSpells.has(spell.id)) continue;
    const times = spell.times.filter((time) => !cutShort(time)).map((time) => time.length).sort((a, b) => a - b);
    const roles = { tank: 0, healer: 0, dps: 0 };
    for (const guid of spell.people) roles[roleForSpec(specs.get(guid))] += 1;
    out.push({
      id: spell.id,
      name: spell.name,
      hits: spell.hits,
      people: spell.people.size,
      tanks: roles.tank,
      healers: roles.healer,
      dps: roles.dps,
      seconds: times.length ? round1(times[times.length - 1]) : 0,
      typical: times.length ? round1(median(times)) : 0,
      stacks: spell.stacks,
      refreshed: spell.refreshed,
      // A copy of a raider (some bosses make them) carries the raider's name.
      source: [...spell.sources].filter((name) => !playerNames.has(shortName(name))).slice(0, MAX_SOURCES),
      first: round1(spell.first),
    });
  }
  return out.sort((a, b) => b.people - a.people || b.hits - a.hits || a.first - b.first);
};
