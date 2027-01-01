// [RoomFortyRecorder] For the person at the server PC (docs/GuildCloudServer.md):
//   node simc-check.mjs              does SimC work here, how long a raid takes, and
//                                    which tier pieces are missing
//   node simc-check.mjs <report>     compare our numbers with a Raidbots Droptimizer
//                                    (a link, or a saved data.json)
// Text from a report is never given to SimC: only checked numbers are read out
// of it, and our own input is written from those (simc-input.mjs).

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadEnvFile } from './env-file.mjs';
import { createJournal } from './journal.mjs';
import { detectReportSource, fetchReportText, specIdFromName } from './loot-sims.mjs';
import { raidZoneAt } from './season.mjs';
import { buildSimcInput } from './simc-input.mjs';
import { isTwoHander, simcSlot, specOf } from './simc-items.mjs';
import { runSimc, runStages, SimRunError, threadsFor } from './simc-runner.mjs';
import { createTierSets, missingPieces, TIER_RAIDS } from './tier-sets.mjs';

// Measured on one PC: the short test sim took 5 s on one thread, and one
// character with about 50 drops 560 s of one thread's time.
const TEST_SECONDS = 5;
const RAID_SECONDS = 560;
const TEST_INPUT = [
  'mage="Baseline"', 'level=90', 'race=human', 'spec=frost', 'iterations=20000', 'target_error=0',
  'max_time=300', 'threads=1', 'process_priority=low', 'optimal_raid=1', 'report_details=0', '',
].join('\n');

const TEST_LIMIT_MS = 2 * 60000;
const WEEK_MS = 7 * 24 * 60 * 60000;

const MAX_FILE_BYTES = 50 * 1024 * 1024;
const WEAPONS = { 15: 'RANGED', 17: 'TWOHWEAPON', 26: 'RANGEDRIGHT' };
const FURY = 72;

const here = fileURLToPath(import.meta.url);

class CheckError extends Error {}

const SET_PATH = 'Set it to the full path of simc.exe in .env, then run this again.';
const AGAIN = 'Download SimulationCraft again (docs/GuildCloudServer.md), then run this again.';
const OTHER_REPORT = 'Try another Raidbots Droptimizer: its link, or its saved data.json.';
const OLD_SIMC = "SimulationCraft knows none or too few of the report's items: it is older than the items. Update it, then run this again.";
/** What to do when SimC itself fails, by SimRunError code. */
const NEXT = {
  'no-simc': 'If GUILD_CLOUD_SIMC_PATH does not end in simc.exe, set it to that file. If it does, check in Windows Security that it is not blocked. Then run this again.',
  timeout: 'Set GUILD_CLOUD_SIMC_PATH to simc.exe, not SimulationCraft.exe (the window program), then run this again.',
};

const SLOW = 'This report is too big for the time limit: raise GUILD_CLOUD_SIMC_TIMEOUT_MINUTES in .env, or use a report with fewer items.';
const SILENT = 'Run vc_redist.x64.exe from the SimulationCraft folder once, then run this again. If that changes nothing, download SimulationCraft again.';

/** Why it failed, ending in the one thing to do next. */
const explain = (error, comparing) => {
  if (error instanceof SimRunError && error.code === 'item') return OLD_SIMC;
  const text = String(error.message).replace(/\.$/, '');
  if (error instanceof SimRunError) {
    const code = error.exitCode === null || error.exitCode === undefined ? '' : ` (exit code ${error.exitCode})`;
    if (comparing && error.code === 'timeout') return `${text}. ${SLOW}`;
    return `${text}${code}. ${NEXT[error.code] ?? (/no result/.test(text) ? SILENT : AGAIN)}`;
  }
  return `${text}. ${comparing ? OTHER_REPORT : AGAIN}`;
};

const plain = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
// What a report says goes to the console without control characters.
// eslint-disable-next-line no-control-regex -- that is the point
const shown = (v, max = 40) => String(v).replace(/[\u0000-\u001f\u007f-\u009f]/g, '').slice(0, max);

const readReport = async (arg, fetchImpl) => {
  let text;
  if (fs.existsSync(arg)) {
    if (fs.statSync(arg).isDirectory()) throw new CheckError('That is a folder, not a data.json file');
    if (fs.statSync(arg).size > MAX_FILE_BYTES) throw new CheckError('That file is too large');
    text = fs.readFileSync(arg, 'utf8');
  } else {
    const source = detectReportSource(arg);
    if (source.provider !== 'raidbots') throw new CheckError('Only Raidbots Droptimizer reports can be compared');
    text = await fetchReportText(source, fetchImpl, 30000, MAX_FILE_BYTES);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new CheckError("That isn't a report's data.json");
  }
};

/** The numbers of a worn item, out of SimC's `name,id=1,bonus_id=2/3` text. */
const wornItem = (slot, item) => {
  const values = Object.fromEntries(String(item?.encoded_item ?? '').split(',').slice(1).map((part) => part.split('=')));
  const numbers = (key, by = '/') => String(values[key] ?? '').split(by).map(Number).filter((n) => n > 0);
  return {
    slot,
    itemId: Number(values.id),
    ilvl: item?.ilevel,
    bonusIds: numbers('bonus_id'),
    enchantId: Number(values.enchant_id),
    gemIds: numbers('gem_id'),
    gemBonusIds: String(values.gem_bonus_id ?? '').split('/').map((g) => g.split(':').map(Number)),
    craftedStats: numbers('crafted_stats'),
    dropLevel: Number(values.drop_level),
    redirectId: Number(values.redirected_base_stats),
  };
};

const characterOf = (report) => {
  const player = report?.sim?.players?.[0];
  if (!plain(player?.gear)) throw new CheckError('The report has no gear');
  const meta = report.simbot?.meta?.rawFormData;
  const specId = Number(meta?.profile?.identity?.specId || meta?.droptimizer?.specId) || specIdFromName(player.specialization);
  return {
    specId,
    class: specOf(specId).cls.toUpperCase(),
    race: player.race,
    level: player.level,
    talents: player.talents,
    gear: Object.entries(player.gear)
      .map(([slot, item]) => wornItem(slot.replace(/^(shoulder|wrist)s$/, '$1'), item))
      .filter((g) => g.itemId > 0),
  };
};

/** The report's rows as ours, each dressed as simc-items.mjs would: the worn enchant and gems. */
const rowsOf = (report, character) => {
  const listed = new Map(
    (report.simbot?.meta?.rawFormData?.droptimizerItems ?? []).map((e) => [e?.id, e?.item]),
  );
  const worn = new Map(character.gear.map((g) => [simcSlot(g.slot), g]));
  const rows = new Map(); // our key -> { item, theirs, label }
  let left = 0;
  for (const theirs of report.sim?.profilesets?.results ?? []) {
    const parts = String(theirs?.name ?? '').split('/');
    const [instance, encounter, , id, ilvl, enchant, rawSlot, , , swapTag, catalyst] = parts;
    const slot = String(rawSlot ?? '').replace(/^(shoulder|wrist)s$/, '$1');
    const info = listed.get(theirs?.name);
    const source = Number(catalyst) || null;
    const piece = source ? [info?.id, Number(id)].find((n) => n > 0 && n !== source) : Number(id);
    // A row that also moves a worn item can't be rebuilt from its name.
    if (swapTag || !piece) {
      left += 1;
      continue;
    }
    const wear = {
      itemId: piece,
      ilvl: Number(ilvl),
      enchantId: Number(enchant),
      gemIds: worn.get(slot)?.gemIds,
      gemBonusIds: worn.get(slot)?.gemBonusIds,
      ...(source ? { redirectId: source } : {}),
    };
    const twoHand = slot === 'main_hand' && character.specId !== FURY && isTwoHander(WEAPONS[info?.inventoryType], info?.itemSubClass);
    const item = {
      itemId: source ?? piece,
      ilvl: Number(ilvl),
      slot,
      difficulty: 'raid-myth',
      instanceId: Number(instance),
      journalEncounterId: Number(encounter),
      ...(source ? { catalyst: String(source) } : {}),
      wear: { [slot]: wear, ...(twoHand ? { off_hand: null } : {}) },
    };
    try {
      const { key } = buildSimcInput({ character, items: [item] }).rows[0];
      const label = `${shown(info?.name ?? `Item ${item.itemId}`)} (${slot} ${item.ilvl}${source ? ', catalyst' : ''})`;
      if (rows.has(key) || !Number.isFinite(theirs.mean)) left += 1;
      else rows.set(key, { item, theirs, label });
    } catch {
      left += 1;
    }
  }
  return { rows, left };
};

/** A gain over the baseline in percent, and how far off it may be. */
const gainOf = (mean, meanError, base, baseError) => ({
  gain: (100 * (mean - base)) / base,
  error: (100 * ((meanError ?? 0) + baseError)) / base,
});
const percent = (n) => `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`;
const whole = (n) => Math.round(n).toLocaleString('en-US');

const compare = async (report, run, threads, out) => {
  const character = characterOf(report);
  buildSimcInput({ character, items: [] }); // says what is wrong with the character
  const { rows, left } = rowsOf(report, character);
  if (!rows.size) throw new CheckError('None of the rows in this report can be rebuilt');
  const options = report.sim.options ?? {};
  const baseErrors = new Map(); // a stage's baseline -> its error
  const { json } = await runStages({
    character,
    items: [...rows.values()].map((r) => r.item),
    options: { threads, targets: options.desired_targets, maxTime: options.max_time, fightStyle: options.fight_style },
    run: async (input) => {
      const result = await run(input);
      const dps = result.sim.players[0].collected_data.dps;
      baseErrors.set(dps.mean, 1.96 * (dps.mean_std_dev ?? 0));
      return result;
    },
    onStage: ({ stage, stages, rows: count }) => out(`Stage ${stage} of ${stages}: ${count} rows`),
  });

  const their = report.sim.players[0].collected_data?.dps;
  if (!(their?.mean > 0)) throw new CheckError('The report has no baseline DPS');
  const ours = json.sim.players[0].collected_data.dps;
  const lines = [];
  for (const mine of json.sim.profilesets.results) {
    const { theirs, label } = rows.get(mine.name);
    const a = gainOf(theirs.mean, theirs.mean_error, their.mean, 1.96 * (their.mean_std_dev ?? 0));
    const b = gainOf(mine.mean, mine.mean_error, mine.gainBase, baseErrors.get(mine.gainBase) ?? 0);
    const diff = b.gain - a.gain;
    lines.push({ label, a, b, diff, within: Math.abs(diff) <= a.error + b.error });
  }
  if (!lines.length) throw new SimRunError('item', OLD_SIMC);
  lines.sort((x, y) => y.a.gain - x.a.gain);

  out('');
  out(`${'Item'.padEnd(60)}${'Theirs'.padStart(9)}${'Ours'.padStart(9)}${'Diff'.padStart(9)}  Within both errors`);
  for (const l of lines) {
    out(`${l.label.padEnd(60)}${percent(l.a.gain).padStart(9)}${percent(l.b.gain).padStart(9)}${percent(l.diff).padStart(9)}  ${l.within ? 'yes' : 'NO'}`);
  }
  out('');
  out(`Current gear: theirs ${whole(their.mean)} DPS, ours ${whole(ours.mean)} DPS. Buffs and food may differ, so compare the percentages.`);
  const missing = left + rows.size - lines.length;
  if (missing) out(`${missing} row${missing === 1 ? '' : 's'} of the report left out: they move a worn item, or SimC can't load them.`);
  const worst = lines.reduce((w, l) => (Math.abs(l.diff) > Math.abs(w.diff) ? l : w));
  out(`Summary: ${lines.filter((l) => l.within).length} of ${lines.length} rows agree within both errors; the largest difference is ${percent(worst.diff)} on ${worst.label}.`);
};

const check = async (run, threads, cores, out, now, limitMs) => {
  out('Starting SimulationCraft, this takes a few seconds.');
  const started = now();
  const json = await run(TEST_INPUT, limitMs);
  const seconds = json.sim.statistics?.elapsed_time_seconds ?? (now() - started) / 1000;
  const dbc = json.sim.options?.dbc;
  const game = dbc?.[dbc?.version_used]?.wow_version;
  out(`SimC works. Version ${shown(json.version)}${game ? ` for World of Warcraft ${shown(game)}` : ''}${json.git_revision ? ` (${shown(json.git_revision)})` : ''}`);
  out(`This PC has ${cores} cores; a sim uses ${threads} thread${threads === 1 ? '' : 's'}.`);
  out(`Short test sim: ${seconds.toFixed(1)} s on one thread.`);
  const minutes = Math.max(1, Math.round((RAID_SECONDS * (seconds / TEST_SECONDS)) / threads / 60));
  out(`A whole raid for one character (about 50 drops): about ${minutes} minute${minutes === 1 ? '' : 's'}. The first real sim shows the true time.`);
};

/**
 * Which tier pieces the sims know: of the raid that is open, or of the next one
 * from a week before. Asks Blizzard for what is missing, and saves it where the
 * server finds it.
 */
const tierLine = async (env, fetchImpl, now) => {
  const name = raidZoneAt(now() + WEEK_MS);
  const start = `Tier pieces of ${name}:`;
  const raid = TIER_RAIDS.find((r) => r.name === name);
  if (!raid) return `${start} its set numbers are not in tier-sets.mjs yet (docs/NewRaid.md).`;
  const storage = path.resolve(env.GUILD_CLOUD_STORAGE_PATH || path.join(path.dirname(here), 'data'));
  const journal = createJournal({ storage, env, fetchImpl });
  const tierSets = createTierSets({ dir: path.join(storage, 'loot'), journal: () => journal, now, log: () => {} });
  const { sets, problem } = await tierSets.of([{ id: raid.raids[0] }], { again: true });
  const missing = missingPieces(sets);
  if (!missing) return `${start} all known, so tokens and catalyst versions are simmed.`;
  const why = problem ? `not all known. ${shown(problem, 300).replace(/\.$/, '')}.` : `Blizzard has none for ${missing}.`;
  return `${start} ${why} Without them, tokens and catalyst versions are only simmed when a pasted Raidbots sim shows the piece.`;
};

/** Returns the exit code. */
export const main = async (
  args,
  { env = process.env, command = null, out = console.log, fetchImpl = fetch, now = Date.now, cores = os.availableParallelism(), testLimitMs = TEST_LIMIT_MS } = {},
) => {
  const exe = String(env.GUILD_CLOUD_SIMC_PATH ?? '').trim();
  if (!exe) {
    out(`GUILD_CLOUD_SIMC_PATH is not set, so our own sims are off. ${SET_PATH}`);
    return 1;
  }
  let found = null;
  try {
    found = fs.statSync(exe);
  } catch {
    // Said below.
  }
  if (found?.isDirectory()) {
    out(`GUILD_CLOUD_SIMC_PATH is a folder: ${exe}. Pick simc.exe inside it, set that path in .env and run this again.`);
    return 1;
  }
  if (!found?.isFile()) {
    out(`GUILD_CLOUD_SIMC_PATH is not a file: ${exe}. ${SET_PATH}`);
    return 1;
  }
  const minutes = Number.parseFloat(env.GUILD_CLOUD_SIMC_TIMEOUT_MINUTES);
  const deadline = now() + (minutes > 0 ? minutes : 30) * 60000;
  const run = (input, limitMs = Infinity) =>
    runSimc({ command: command ?? [exe], input, timeoutMs: Math.min(deadline - now(), limitMs) });
  const threads = threadsFor(env, cores);
  try {
    if (args.length) await compare(await readReport(args[0], fetchImpl), run, threads, out);
    else {
      await check(run, threads, cores, out, now, testLimitMs);
      out(await tierLine(env, fetchImpl, now));
    }
    return 0;
  } catch (error) {
    out(explain(error, args.length > 0));
    return 1;
  }
};

/** `main` with the server's .env, which the updater's advice leaves to administrators. */
export const cli = async (args, dir, { load = loadEnvFile, ...options } = {}) => {
  const env = options.env ?? process.env;
  const out = options.out ?? console.log;
  try {
    load(dir, env);
  } catch (error) {
    const admin = error.code === 'EACCES' || error.code === 'EPERM';
    out(`.env can't be read (${error.code}). ${admin ? 'Open the command prompt as administrator' : 'Check the file'} and run this again.`);
    return 1;
  }
  return main(args, options);
};

// Real paths: node names the module by its own, also when started through a linked folder.
if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fs.realpathSync(here)) {
  process.exitCode = await cli(process.argv.slice(2), path.dirname(here));
}
