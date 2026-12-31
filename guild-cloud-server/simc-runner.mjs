// [RoomFortyRecorder] Our own sims: one SimulationCraft process (start, stop,
// time limit, output) and the stages of one sim on top of it.
//
// SimC is a separate program. It is started with an argument list, never
// through a shell, and reads only a file written here.

import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildSimcInput } from './simc-input.mjs';
import { simcSlot } from './simc-items.mjs';
import { offLevelSlots } from './simc-record.mjs';

export class SimRunError extends Error {
  /** `code`: stopped | timeout | no-simc | item (with `key`) | failed */
  constructor(code, message, key = null) {
    super(message);
    this.code = code;
    this.key = key;
  }
}

const TAIL_CHARS = 4000;
const MAX_REPORT_BYTES = 64 * 1024 * 1024;
const KILL_WAIT_MS = 10 * 1000;
// What one run may hold on disk: the input, the report and anything else.
const MAX_DISK_BYTES = MAX_REPORT_BYTES;
const DISK_LOOK_MS = 2000;
const RUN_DIR = 'rf-simc-run-';
// SimC needs none of the server's settings, and gets none of its secrets.
const CHILD_ENV = ['PATH', 'Path', 'SystemRoot', 'SYSTEMROOT', 'TEMP', 'TMP', 'TMPDIR', 'HOME', 'USERPROFILE'];

// Windows ends a child with its parent, however that ends (libuv puts every child
// that isn't detached in a job object); elsewhere this covers a normal exit.
const live = new Set();
process.on('exit', () => live.forEach((child) => child.kill('SIGKILL')));

/** Threads for one sim: half the cores at most, fewer if GUILD_CLOUD_SIMC_THREADS says so. */
export const threadsFor = (env = {}, cores = os.availableParallelism()) => {
  const half = Math.floor(cores / 2);
  const cap = Number.parseInt(env.GUILD_CLOUD_SIMC_THREADS ?? '', 10);
  return Math.max(1, cap > 0 ? Math.min(cap, half) : half);
};

/** The lowest priority there is (the idle class on Windows). */
const lowest = (pid) => {
  try {
    os.setPriority(pid, os.constants.priority.PRIORITY_LOW);
  } catch {
    // It has ended already; the input asks for low priority too.
  }
};

const dirBytes = async (dir) => {
  const names = await fsp.readdir(dir, { recursive: true }).catch(() => []);
  const sizes = await Promise.all(names.map((n) => fsp.stat(path.join(dir, n)).then((s) => (s.isFile() ? s.size : 0), () => 0)));
  return sizes.reduce((a, b) => a + b, 0);
};

/** Run folders left behind by a server that was stopped in the middle. */
export const cleanRunDirs = async (root = os.tmpdir()) => {
  const names = await fsp.readdir(root).catch(() => []);
  await Promise.all(
    names.filter((n) => n.startsWith(RUN_DIR)).map((n) => fsp.rm(path.join(root, n), { recursive: true, force: true }).catch(() => {})),
  );
};

const readReport = async (file) => {
  try {
    if ((await fsp.stat(file)).size > MAX_REPORT_BYTES) return null;
    const json = JSON.parse(await fsp.readFile(file, 'utf8'));
    return json?.sim?.players?.[0]?.collected_data?.dps?.mean > 0 ? json : null;
  } catch {
    return null;
  }
};

/**
 * One SimC run -> its json2 report.
 *
 * @param {object} o
 * @param {string[]} o.command  the program, then any arguments before ours
 * @param {string} o.input      buildSimcInput's text
 * @param {number} o.timeoutMs
 * @param {AbortSignal} [o.signal]  kills the process
 */
export const runSimc = async ({
  command,
  input,
  timeoutMs,
  signal,
  spawnImpl = spawn,
  killWaitMs = KILL_WAIT_MS,
  tmpRoot = os.tmpdir(),
  maxDiskBytes = MAX_DISK_BYTES,
  diskLookMs = DISK_LOOK_MS,
}) => {
  const dir = await fsp.mkdtemp(path.join(tmpRoot, RUN_DIR));
  const inFile = path.join(dir, 'in.simc');
  const outFile = path.join(dir, 'out.json');
  try {
    await fsp.writeFile(inFile, input);
    if (signal?.aborted) throw new SimRunError('stopped', 'The sim was stopped');
    if (!(timeoutMs > 0)) throw new SimRunError('timeout', 'The sim took too long');
    let out = '';
    let err = '';
    let why = null;
    let exitCode = null;
    await new Promise((resolve, reject) => {
      const env = Object.fromEntries(CHILD_ENV.filter((k) => process.env[k] !== undefined).map((k) => [k, process.env[k]]));
      let child;
      try {
        child = spawnImpl(command[0], [...command.slice(1), inFile, `json2=${outFile}`], {
          cwd: dir,
          env,
          stdio: ['ignore', 'pipe', 'pipe'],
          windowsHide: true,
        });
      } catch (error) {
        reject(new SimRunError('no-simc', `SimC could not start (${error.code ?? error.message})`));
        return;
      }
      live.add(child);
      if (child.pid) lowest(child.pid);
      let timer = null;
      let giveUp = null;
      let look = null;
      const done = (error) => {
        clearInterval(look);
        clearTimeout(timer);
        clearTimeout(giveUp);
        signal?.removeEventListener('abort', stop);
        live.delete(child);
        if (error) reject(error);
        else resolve();
      };
      const kill = (reason) => {
        if (why) return;
        why = reason;
        child.kill('SIGKILL');
        // A process that doesn't go doesn't hold the queue.
        giveUp = setTimeout(() => {
          child.stdout?.destroy();
          child.stderr?.destroy();
          child.unref?.();
          done();
        }, killWaitMs);
      };
      function stop() {
        kill('stopped');
      }
      timer = setTimeout(() => kill('timeout'), timeoutMs);
      look = setInterval(async () => {
        if ((await dirBytes(dir)) > maxDiskBytes) kill('disk');
      }, diskLookMs);
      signal?.addEventListener('abort', stop, { once: true });
      // SimC prints a lot: read all of it, keep the end.
      child.stdout?.on('data', (chunk) => {
        out = (out + chunk).slice(-TAIL_CHARS);
      });
      child.stderr?.on('data', (chunk) => {
        err = (err + chunk).slice(-TAIL_CHARS);
      });
      child.on('error', (error) => done(new SimRunError('no-simc', `SimC could not start (${error.code ?? error.message})`)));
      child.on('close', (code) => {
        exitCode = code;
        done();
      });
    });
    if (why === 'stopped') throw new SimRunError('stopped', 'The sim was stopped');
    if (why === 'timeout') throw new SimRunError('timeout', 'The sim took too long');
    if (why === 'disk') throw new SimRunError('failed', 'SimC wrote too much to disk and was stopped');
    // SimC can end with an error code and still write a good report.
    const report = await readReport(outFile);
    if (report) return report;
    const text = `${err}\n${out}`;
    const item = /Error: Profileset '([^'\n]+)'/.exec(text);
    if (item) throw new SimRunError('item', `SimC could not load an item row (${item[1]})`, item[1]);
    const last = (err.trim() || out.trim()).split('\n').pop()?.slice(0, 300);
    throw Object.assign(new SimRunError('failed', last ? `SimC stopped: ${last}` : 'SimC gave no result'), { exitCode });
  } finally {
    await fsp.rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
  }
};

/** Each stage's error in percent: more exact, on fewer rows. */
export const STAGES = [1, 0.2, 0.1];
const MAX_UNKNOWN = 15;

/** The rows that could still be as good as the current gear, within both errors. */
export const survivors = (results, baseline) =>
  results.filter((r) => r.mean + r.mean_error + baseline.error >= baseline.mean).map((r) => r.name);

/**
 * All stages of one character. A row keeps the result of the last stage it was
 * in, with that stage's own baseline, so a gain never mixes two runs.
 *
 * @param {object} o
 * @param {(input: string) => Promise<object>} o.run  one SimC run (runSimc)
 * @param {object} [o.keep]  filled with the finished stages; passed again after a
 *   stop, with the same character and items, it goes on from there
 * @returns {Promise<{ json: object, rows: object[], warnings: string[] }>} for toSimRecord
 */
export const runStages = async ({ character, items, options = {}, run, onStage, keep = {} }) => {
  const { text: whole, rows, warnings } = buildSimcInput({ character, items, options });
  const byKey = new Map(items.map((item) => [buildSimcInput({ character, items: [item] }).rows[0].key, item]));
  const key = crypto.createHash('sha1').update(whole).digest('hex');
  if (keep.key !== key) {
    Object.assign(keep, {
      key, stage: 0, left: rows.map((r) => r.key), done: new Map(), last: null, worn: character, releveled: false, unknown: 0,
    });
  }
  while (keep.stage < STAGES.length && (keep.stage === 0 || keep.left.length)) {
    const { stage, worn, left } = keep;
    onStage?.({ stage: stage + 1, stages: STAGES.length, rows: left.length });
    const { text } = buildSimcInput({
      character: worn,
      items: left.map((k) => byKey.get(k)),
      options: { ...options, targetError: STAGES[stage] },
    });
    let json;
    try {
      // eslint-disable-next-line no-await-in-loop -- stages depend on each other
      json = await run(text);
    } catch (error) {
      // One item SimC doesn't know stops the whole run: leave its row out.
      if (error.code !== 'item' || !left.includes(error.key) || keep.unknown >= MAX_UNKNOWN) throw error;
      keep.unknown += 1;
      keep.left = left.filter((k) => k !== error.key);
      continue;
    }
    // The armory's stats on an item SimC reads at another level would be scaled twice.
    if (!keep.releveled) {
      keep.releveled = true;
      const off = offLevelSlots(worn.gear, json.sim.players[0].gear);
      const scaled = (g) => off.includes(simcSlot(g.slot)) && Object.keys(g.stats ?? {}).length > 0;
      if (worn.gear.some(scaled)) {
        keep.worn = { ...worn, gear: worn.gear.map((g) => (scaled(g) ? { ...g, stats: {} } : g)) };
        continue;
      }
    }
    const dps = json.sim.players[0].collected_data.dps;
    const baseline = { mean: dps.mean, error: 1.96 * (dps.mean_std_dev ?? 0) };
    const results = (json.sim.profilesets?.results ?? []).filter((r) => left.includes(r.name));
    for (const r of results) keep.done.set(r.name, { ...r, gainBase: dps.mean, simbot: { stage: stage + 1 } });
    keep.last = json;
    keep.left = survivors(results, baseline);
    keep.stage += 1;
  }
  const { last, done } = keep;
  return {
    json: {
      version: last.version,
      sim: { options: last.sim.options, players: last.sim.players, profilesets: { results: [...done.values()] } },
    },
    rows,
    warnings,
  };
};
