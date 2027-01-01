// Runs pull-log analysis (unzip + decode + analyzePull) in one worker thread
// so a big or odd log can't block the server's event loop (/health included).
//
//   const pool = createAnalysisPool({ env });
//   const { report, unzipMs, analyzeMs, chars, waitMs } =
//     await pool.analyze(gzippedLog, options, { priority: 'high' });
//
// One worker, started on first use; jobs run one at a time, 'high' (uploads)
// before 'background' (re-analyses). A timeout or crash rejects that job and
// the next job gets a fresh worker. GUILD_CLOUD_ANALYSIS_WORKER=off (or
// `inline: true`) runs on the main thread as before.
//
// A second kind of job shares the worker: `pool.run('timeline', gz, options,
// { priority })` reads a boss timeline out of a full log (boss-timeline-
// extract.mjs) and resolves { timeline, unzipMs, analyzeMs, chars, waitMs }.
// 'debuffs' reads the boss's debuffs out of one (boss-debuffs-extract.mjs) and
// resolves { debuffs, ... }. 'pace' reads only the boss's health line out of a
// pull log (readPace) and resolves { pace, ... }.
import { Worker } from 'node:worker_threads';
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { analyzePull, MAX_LOG_TEXT_BYTES, readPace } from './pulldesk-analyze.mjs';
import { extractBossTimeline } from './boss-timeline-extract.mjs';
import { extractBossDebuffs } from './boss-debuffs-extract.mjs';

const gunzipAsync = promisify(zlib.gunzip);
const DEFAULT_WORKER_FILE = fileURLToPath(new URL('./analysis-worker.mjs', import.meta.url));
const DEFAULT_TIMEOUT_MS = 120 * 1000;

/** Lines straight from the bytes, so a big log is never also one giant string. */
function* linesOfBytes(bytes) {
  let at = 0;
  while (at < bytes.length) {
    let next = bytes.indexOf(10, at);
    if (next < 0) next = bytes.length;
    yield bytes.toString('utf8', at, next);
    at = next + 1;
  }
}

/** One job's answer from the unzipped log, in the worker and inline alike. */
export const runJob = (kind, bytes, options) => {
  if (kind === 'debuffs') return { debuffs: extractBossDebuffs(linesOfBytes(bytes), options), chars: bytes.length };
  if (kind === 'pace') return { pace: readPace(linesOfBytes(bytes)), chars: bytes.length };
  const text = bytes.toString('utf8');
  const answer = kind === 'timeline' ? { timeline: extractBossTimeline(text, options) } : { report: analyzePull(text, options) };
  return { ...answer, chars: text.length };
};

export const createAnalysisPool = ({
  env = {},
  workerFile = DEFAULT_WORKER_FILE,
  timeoutMs,
  inline,
  maxLogTextBytes = MAX_LOG_TEXT_BYTES,
} = {}) => {
  const off = inline ?? /^(off|0|false|no)$/i.test(String(env.GUILD_CLOUD_ANALYSIS_WORKER || '').trim());
  const seconds = Number.parseFloat(env.GUILD_CLOUD_ANALYSIS_TIMEOUT_SECONDS);
  const limitMs = timeoutMs ?? (seconds > 0 ? seconds * 1000 : DEFAULT_TIMEOUT_MS);

  const high = [];
  const background = [];
  let worker = null;
  let current = null; // { job, timer }
  let closed = false;
  let nextId = 1;

  const runInline = async (gz, options, kind) => {
    const startedAt = performance.now();
    const bytes = await gunzipAsync(gz, { maxOutputLength: maxLogTextBytes });
    const unzipMs = performance.now() - startedAt;
    const answer = runJob(kind, bytes, options);
    return { ...answer, unzipMs, analyzeMs: performance.now() - startedAt - unzipMs };
  };

  const dropWorker = () => {
    const old = worker;
    worker = null;
    if (old) old.terminate().catch(() => {});
  };

  const finish = (error, result) => {
    if (!current) return;
    const { job, timer } = current;
    current = null;
    clearTimeout(timer);
    worker?.unref();
    if (error) job.reject(error);
    else job.resolve({ ...result, waitMs: job.startedAt - job.queuedAt });
    pump();
  };

  // The worker died under the in-flight job (not a timeout): a job posted to a
  // worker that was about to exit gets one more try on a fresh worker.
  const workerDied = (message) => {
    if (!current) return;
    const { job } = current;
    if (job.retried) {
      finish(new Error(message));
      return;
    }
    job.retried = true;
    clearTimeout(current.timer);
    current = null;
    (job.priority === 'high' ? high : background).unshift(job);
    pump();
  };

  const startWorker = () => {
    // The analysis modules read no env, so the worker gets none.
    const w = new Worker(workerFile, { env: {} });
    w.on('message', (msg) => {
      if (w !== worker || !current || msg?.id !== current.job.id) return;
      if (msg.error) {
        const error = Object.assign(new Error(msg.error.message), { code: msg.error.code });
        if (msg.error.stack) error.stack = msg.error.stack;
        finish(error);
      } else finish(null, msg);
    });
    w.on('error', (error) => {
      if (w !== worker) return;
      dropWorker();
      workerDied(`Analysis worker failed: ${error?.message || error}`);
    });
    w.on('exit', (code) => {
      if (w !== worker) return;
      worker = null;
      workerDied(`Analysis worker stopped unexpectedly (exit code ${code})`);
    });
    return w;
  };

  const post = (job, gz) => {
    try {
      worker ||= startWorker();
    } catch (error) {
      dropWorker();
      finish(new Error(`Analysis worker could not start: ${error?.message || error}`));
      return;
    }
    try {
      worker.ref();
      // Copy into a fresh ArrayBuffer: a Buffer may be a slice of Node's shared pool.
      const copy = new Uint8Array(gz.byteLength);
      copy.set(gz);
      worker.postMessage({ id: job.id, kind: job.kind, gz: copy.buffer, options: job.options, maxBytes: maxLogTextBytes }, [copy.buffer]);
    } catch (error) {
      // This job's own data can't be sent (DataCloneError...): fail it, keep the worker.
      finish(error instanceof Error ? error : new Error(String(error)));
    }
  };

  const pump = () => {
    if (current || closed) return;
    const job = high.shift() || background.shift();
    if (!job) return;
    job.startedAt = Date.now();
    const timer = setTimeout(() => {
      dropWorker();
      finish(new Error(`Analysis took longer than ${Math.round(limitMs / 1000)} s`));
    }, limitMs);
    // A fresh object per start: a job requeued after a worker death starts
    // again, and only this start's loader may post it.
    const attempt = {};
    current = { job, timer, attempt };
    // A loader reads the log now, when the job starts, not when it was queued,
    // so a log replaced while the job waited is the one analysed.
    (async () => (typeof job.gz === 'function' ? job.gz() : job.gz))().then(
      (gz) => {
        if (current?.attempt !== attempt) return; // timed out, closed or restarted while loading
        if (off) {
          // A timed-out inline job can't be stopped; ignore its late answer.
          runInline(gz, job.options, job.kind).then(
            (result) => current?.job === job && finish(null, result),
            (error) => current?.job === job && finish(error),
          );
        } else post(job, gz);
      },
      (error) => current?.attempt === attempt && finish(error),
    );
  };

  const run = (kind, gz, options = {}, { priority = 'background' } = {}) =>
    new Promise((resolve, reject) => {
      if (closed) {
        reject(new Error('Analysis pool is closed'));
        return;
      }
      const job = { id: nextId++, kind, gz, priority, options, resolve, reject, queuedAt: Date.now(), startedAt: 0 };
      (priority === 'high' ? high : background).push(job);
      pump();
    });

  return {
    analyze: (gz, options = {}, opts = {}) => run('analyze', gz, options, opts),
    run,
    close: () => {
      closed = true;
      const error = new Error('Analysis pool is closed');
      [...high.splice(0), ...background.splice(0)].forEach((job) => job.reject(error));
      if (current) {
        const { job, timer } = current;
        current = null;
        clearTimeout(timer);
        job.reject(error);
      }
      dropWorker();
    },
    stats: () => ({ mode: off ? 'inline' : 'worker', queued: high.length + background.length, running: current ? 1 : 0 }),
  };
};
