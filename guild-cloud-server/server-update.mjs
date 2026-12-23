// [RoomFortyRecorder] The owner's "Update server" button (Updates page).
//
// The server never updates itself. It asks Windows to run the update task
// (update-server.ps1 as SYSTEM, with that task's own fixed arguments), which
// stops this server, installs the latest published release, waits for /health
// and rolls back if that fails. Nothing a request carries reaches the command:
// both schtasks calls below use constants only.
//
// Two small files say how it went:
//   <storage>/server-update.json    { startedAt, from, to }: the last press.
//       Until a result for it appears, a new press is refused for LOCK_MS (the
//       task's own time limit), also across the restart in the middle.
//   <server folder>/update-result.json   written by update-server.ps1 after
//       every run: { from, to, ok, reason, startedAt, finishedAt }.
// A missing, broken or old result is no result.
import { execFile as nodeExecFile } from 'node:child_process';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { writeJsonSafe } from './safe-json.mjs';

/** The same name as $UpdateTaskName in update-server.ps1 (a test compares them). */
export const TASK_NAME = 'RoomFortyRecorder Server Update';
/** One update at a time; the task's ExecutionTimeLimit in update-server.ps1. */
export const LOCK_MS = 15 * 60 * 1000;
/** A result older than this says nothing about now. */
export const RESULT_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const RESULT_MAX_BYTES = 16 * 1024;
const CLOCK_SLACK_MS = 5 * 60 * 1000;
const SCHTASKS_TIMEOUT_MS = 5000;

const DENIED = 'Only the owner can update the server';
// The app puts "The update failed." in front of every reason.
const NO_REASON = 'Details are in update-server.log on the server PC.';

/** "v1.9.198" or "1.9.198" -> [1, 9, 198]; anything else -> null. */
const parse = (text) => {
  const m = typeof text === 'string' && /^v?(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/.exec(text.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
};
const newer = (a, b) => (a[0] - b[0] || a[1] - b[1] || a[2] - b[2]) > 0;
const tag = (version) => (version ? `v${version.join('.')}` : null);

/** The updater's reason, as one short line without a path. */
const plainReason = (text) => {
  const line = String(text).replace(/\s+/g, ' ').trim().slice(0, 300);
  return /[A-Za-z]:[\\/]|\\\\/.test(line) ? NO_REASON : line;
};

/**
 * @param {object} options
 * @param {string} options.serverDir where update-server.ps1 writes its result
 * @param {string} options.storage
 * @param {string|null} options.version the release this server runs
 * @param {{ append: (entry: object) => void }} options.audit
 * @param {() => Promise<object>} options.activeWork what a restart would interrupt
 */
export const createServerUpdate = ({
  serverDir,
  storage,
  version,
  audit,
  activeWork,
  isOwner,
  platform = process.platform,
  systemRoot = process.env.SystemRoot,
  execFile = nodeExecFile,
  now = Date.now,
  log = console.warn,
}) => {
  const pressFile = path.join(storage, 'server-update.json');
  const resultFile = path.join(serverDir, 'update-result.json');
  const current = parse(version);
  let starting = false;

  // Never rejects: { error, text }, `error` null when the command said yes.
  const schtasks = (...args) =>
    new Promise((resolve) => {
      const exe = path.win32.join(systemRoot || 'C:\\Windows', 'System32', 'schtasks.exe');
      const options = { windowsHide: true, timeout: SCHTASKS_TIMEOUT_MS, maxBuffer: 64 * 1024 };
      try {
        execFile(exe, args, options, (error, stdout, stderr) => resolve({ error, text: `${stdout ?? ''}${stderr ?? ''}` }));
      } catch (error) {
        resolve({ error, text: '' });
      }
    });

  /** 'ready' | 'missing' | 'denied' | 'unknown' | 'unsupported' (not Windows). */
  const taskState = async () => {
    if (platform !== 'win32') return 'unsupported';
    const { error, text } = await schtasks('/Query', '/TN', TASK_NAME);
    if (!error) return 'ready';
    // Not an exit code: schtasks could not run, or took too long.
    if (error.killed || !Number.isInteger(error.code)) {
      log('[update] Could not ask Windows about the update task:', error.message || error);
      return 'unknown';
    }
    return /denied/i.test(text) ? 'denied' : 'missing';
  };

  const readPress = async () => {
    try {
      const press = JSON.parse(await fsp.readFile(pressFile, 'utf8'));
      return Number.isFinite(press?.startedAt) ? press : null;
    } catch {
      return null;
    }
  };

  // The updater's last result, unless it is from before `press`.
  const readResult = async (press) => {
    try {
      const { size } = await fsp.stat(resultFile);
      if (size > RESULT_MAX_BYTES) return null;
      const raw = JSON.parse((await fsp.readFile(resultFile, 'utf8')).replace(/^\uFEFF/, ''));
      const startedAt = Date.parse(raw?.startedAt);
      const finishedAt = Date.parse(raw?.finishedAt);
      if (typeof raw?.ok !== 'boolean' || typeof raw.reason !== 'string') return null;
      if (!Number.isFinite(startedAt) || !Number.isFinite(finishedAt)) return null;
      const age = now() - finishedAt;
      if (age > RESULT_MAX_AGE_MS || age < -CLOCK_SLACK_MS) return null;
      if (press && finishedAt < press.startedAt) return null;
      return {
        ok: raw.ok,
        from: tag(parse(raw.from)),
        to: tag(parse(raw.to)),
        reason: plainReason(raw.reason) || (raw.ok ? '' : NO_REASON),
        startedAt,
        finishedAt,
      };
    } catch {
      return null;
    }
  };

  const lastRun = async () => {
    const press = await readPress();
    const result = await readResult(press);
    // Math.abs: a press from "the future" (the clock was set back) must not
    // block for longer than one from the past.
    const running = press && !result && Math.abs(now() - press.startedAt) < LOCK_MS ? press : null;
    return { result, running: running && { startedAt: running.startedAt, from: running.from ?? null, to: running.to ?? null } };
  };

  // The newest release this server knows of is the version of the owner's own
  // app (X-App-Version, on every request the app sends): an installed app is a
  // release. Only ever compared and shown; the updater finds the release to
  // install itself. No newer one known: null.
  const targetFor = (appVersion) => {
    const app = parse(appVersion);
    return app && (!current || newer(app, current)) ? tag(app) : null;
  };

  const status = async (appVersion) => {
    const [task, last, work] = await Promise.all([taskState(), lastRun(), activeWork()]);
    return { now: now(), current: tag(current), target: targetFor(appVersion), task, ...last, work };
  };

  const REFUSED = {
    missing: "The update task isn't on the server PC yet. Run update-server.cmd there once.",
    denied: "Windows doesn't let the server use its update task. Run update-server.cmd on the server PC.",
    unknown: "Windows didn't answer about the update task. Try again, or run update-server.cmd on the server PC.",
    unsupported: "This server doesn't run on Windows, so it can't be updated from here.",
  };

  // -> { running } or { status, error }
  const tryStart = async (to) => {
    if ((await lastRun()).running) return { status: 409, error: 'An update is already running.' };
    if (!to) return { status: 409, error: 'The server is already on the latest release.' };
    const task = await taskState();
    if (task !== 'ready') return { status: 409, error: REFUSED[task] };

    // Saved first: this server is about to be stopped, and the next one has to
    // know that an update is running.
    const press = { startedAt: now(), from: tag(current), to };
    try {
      await writeJsonSafe(pressFile, press);
    } catch (error) {
      log('[update] Could not save the start of the update:', error?.message || error);
      return { status: 500, error: "The server couldn't save its files, so the update wasn't started." };
    }
    const { error, text } = await schtasks('/Run', '/TN', TASK_NAME);
    // Stopped by the timeout: Windows may still have started it, so it counts.
    if (error && !error.killed) {
      log('[update] Windows did not start the update task:', text.trim() || error.message || error);
      await fsp.rm(pressFile, { force: true }).catch(() => {});
      return { status: 500, error: "Windows couldn't start the update. Run update-server.cmd on the server PC." };
    }
    return { running: press };
  };

  const start = async (person, appVersion) => {
    const to = targetFor(appVersion);
    let outcome;
    if (starting) outcome = { status: 409, error: 'An update is already running.' };
    else {
      starting = true;
      try {
        outcome = await tryStart(to);
      } finally {
        starting = false;
      }
    }
    audit.append({
      at: now(),
      by: person.id,
      byName: person.name,
      action: 'server.update',
      detail: { from: tag(current), to, started: !outcome.error, ...(outcome.error ? { why: outcome.error } : {}) },
    });
    return outcome;
  };

  /** GET and POST /api/guild/<guild>/server-update. No body field is read. */
  const handle = async (req, res, { json, fail }) => {
    // The gate checks this too ('owner' in routes.mjs).
    if (!isOwner(req.cloudUserId) || req.headers['x-view-as-role']) return fail(res, 403, DENIED);
    const appVersion = req.headers['x-app-version'];
    if (req.method === 'GET') return json(res, 200, await status(appVersion));
    if (req.method !== 'POST') return fail(res, 405, 'Method not allowed');
    const outcome = await start({ id: req.cloudUserId, name: req.cloudUserName }, appVersion);
    return outcome.error ? fail(res, outcome.status, outcome.error) : json(res, 200, { now: now(), running: outcome.running });
  };

  return { handle };
};
