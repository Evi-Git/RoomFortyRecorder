// [RoomFortyRecorder] Our own sims: SimC's json2 report -> the SimRecord an
// import makes (docs/Loot.md). The run is dressed as a Raidbots answer and
// read by the same parser, so the stored shape can't drift from an import.

import { ILVL_RULE, meanIlvl, parseRaidbotsReport } from './loot-sims.mjs';
import { SimcError, simcSlot, specOf, wornTwoHander } from './simc-items.mjs';

const piecesOf = ({ gear, specId }) => {
  const { cls } = specOf(Number(specId));
  return (gear ?? [])
    .filter((g) => g?.ilvl > 0)
    .map((g) => ({ slot: simcSlot(g.slot), ilvl: g.ilvl, twoHand: wornTwoHander(g, cls) }));
};

/**
 * Whether a saved record's `charIlvl` is this gear's item level. Imports without
 * `ilvlRule` were saved when a bow counted once and a lone wand twice, and the
 * report they came from is gone, so their lone main hand may count either way.
 */
export const sameIlvl = (record, character) => {
  const pieces = piecesOf(character);
  const old = record?.source !== 'simc' && !(record?.ilvlRule >= ILVL_RULE);
  return (old ? [true, false] : [null]).some((twoHand) => {
    const counted = twoHand === null ? pieces : pieces.map((p) => (p.slot === 'main_hand' ? { ...p, twoHand } : p));
    const ilvl = meanIlvl(counted);
    return ilvl !== null && Math.abs(ilvl - record?.charIlvl) < 0.05;
  });
};

/**
 * May our own sim replace the stored one? `rule`: { reason, replace, askedAt }.
 * A pasted sim stays when it was imported after our sim was asked for, when a
 * person didn't say `replace`, and in the weekly run unless the armory shows
 * another item level in gear that is newer than the paste (`character.lastLogin`,
 * and `since`: the refresh that first showed it).
 */
export const mayReplace = (existing, rule, character = null) => {
  if (!existing || existing.source === 'simc') return true;
  if (existing.importedAt > rule.askedAt) return false;
  if (rule.reason === 'person') return rule.replace === true;
  const pasted = existing.simmedAt ?? existing.importedAt;
  if (!(character?.lastLogin > pasted && character.since > pasted && existing.charIlvl > 0)) return false;
  return !sameIlvl(existing, character);
};

// Our slot names that SimC's report spells differently.
const REPORT_SLOT = { shoulder: 'shoulders', wrist: 'wrists' };

/** Worn slots SimC read at another item level than the armory shows (its data is older, or a bonus id is new). */
export const offLevelSlots = (gear, seen) =>
  (gear ?? [])
    .map((g) => [simcSlot(g.slot), g.ilvl])
    .filter(([slot, ilvl]) => {
      const read = seen?.[REPORT_SLOT[slot] ?? slot]?.ilevel;
      return ilvl > 0 && read > 0 && read !== ilvl;
    })
    .map(([slot]) => slot);

const levelWarnings = (gear, seen) => {
  const off = offLevelSlots(gear, seen).map((slot) => slot.replace('_', ' '));
  return off.length ? [`SimC reads another item level than the armory for: ${off.join(', ')}`] : [];
};

/** Journal boss -> combat-log id, from the loot table. */
const lookupOf = (table) => {
  const ids = new Map();
  for (const raid of table?.raids ?? []) {
    for (const boss of raid.bosses ?? []) {
      if (Number.isInteger(boss.encounterId)) ids.set(boss.journalId, boss.encounterId);
    }
  }
  return { resolveCombatId: (journalId) => ids.get(journalId) ?? null };
};

/**
 * @param {object} o
 * @param {object} o.json       SimC's json2 report. A result may carry `gainBase`: the
 *   baseline of the run it came from, when that isn't this report's.
 * @param {object[]} o.rows     buildSimcInput's rows
 * @param {object} o.character  { specId, gear }
 * @param {object} o.table      GET /loot/table
 * @param {string} o.jobId
 * @param {string} [o.season]  season id
 * @param {string[]} [o.warnings]  what itemRows and buildSimcInput left out
 * @param {string} [o.simcVersion]
 */
export const toSimRecord = ({ json, rows, character, table, jobId, season = null, warnings = [], simcVersion, now = Date.now }) => {
  const baseline = json?.sim?.players?.[0]?.collected_data?.dps?.mean;
  const results = json?.sim?.profilesets?.results;
  if (!(baseline > 0) || !Array.isArray(results)) throw new SimcError('SimC gave no result');
  const wanted = new Set((rows ?? []).map((r) => r.key));
  const got = results.filter((r) => wanted.has(r?.name) && Number.isFinite(r.mean));
  if (!got.length) throw new SimcError('SimC could not sim any of the items');
  const simmedAt = now();
  const data = {
    sim: {
      options: json.sim.options,
      players: [{ collected_data: { dps: { mean: baseline } } }],
      profilesets: {
        metric: 'Damage per Second',
        results: got.map((r) => ({ ...r, mean: r.gainBase > 0 ? baseline * (r.mean / r.gainBase) : r.mean })),
      },
    },
    simbot: {
      simType: 'droptimizer',
      date: simmedAt,
      meta: { rawFormData: { type: 'droptimizer', profile: { identity: { specId: character.specId } } } },
    },
  };
  const { records } = parseRaidbotsReport(data, {
    reportId: jobId,
    season,
    now: () => simmedAt,
    lookup: lookupOf(table),
  });
  if (records.length !== 1) throw new SimcError('A sim covers one difficulty');
  const missing = wanted.size - new Set(got.map((r) => r.name)).size;
  const version = String(simcVersion ?? json.version ?? '').slice(0, 40);
  const record = records[0];
  return {
    ...record,
    source: 'simc',
    ...(version ? { simcVersion: version } : {}),
    charIlvl: meanIlvl(piecesOf(character)),
    warnings: [
      ...record.warnings,
      ...warnings,
      ...levelWarnings(character.gear, json.sim.players[0].gear),
      ...(missing ? [`SimC could not sim ${missing} item row${missing === 1 ? '' : 's'}`] : []),
    ],
  };
};
