// [RoomFortyRecorder] Our own sims: SimC's json2 report -> the SimRecord an
// import makes (docs/Loot.md). The run is dressed as a Raidbots answer and
// read by the same parser, so the stored shape can't drift from an import.

import { parseRaidbotsReport } from './loot-sims.mjs';
import { SimcError, simcSlot, specOf, wornTwoHander } from './simc-items.mjs';

/** Equipped item level, a two-hander counted twice, as for an import. */
export const equippedIlvl = ({ gear, specId }) => {
  const worn = (gear ?? []).filter((g) => g?.ilvl > 0);
  if (!worn.length) return null;
  const main = worn.find((g) => simcSlot(g.slot) === 'main_hand');
  const both = wornTwoHander(main, specOf(Number(specId)).cls) && !worn.some((g) => simcSlot(g.slot) === 'off_hand');
  const sum = worn.reduce((total, g) => total + g.ilvl, both ? main.ilvl : 0);
  return Math.round((sum / (worn.length + (both ? 1 : 0))) * 10) / 10;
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
 * @param {object} [o.season]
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
    charIlvl: equippedIlvl(character),
    warnings: [
      ...record.warnings,
      ...warnings,
      ...levelWarnings(character.gear, json.sim.players[0].gear),
      ...(missing ? [`SimC could not sim ${missing} item row${missing === 1 ? '' : 's'}`] : []),
    ],
  };
};
