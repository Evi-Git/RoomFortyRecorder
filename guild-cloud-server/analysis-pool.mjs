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
import { Worker } from 'node:worker_threads';
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { analyzePull, MAX_LOG_TEXT_BYTES } from './pulldesk-analyze.mjs';

const gunzipAsync = promisify(zlib.gunzip);
const DEFAULT_WORKER_FILE = fileURLToPath(new URL('./analysis-worker.mjs', import.meta.url));
const DEFAULT_TIMEOUT_MS = 120 * 1000;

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

  const runInline = async (gz, options) => {
    const startedAt = performance.now();
    const text = (await gunzipAsync(gz, { maxOutputLength: maxLogTextBytes })).toString('utf8');
    const unzipMs = performance.now() - startedAt;
    const report = analyzePull(text, options);
    return { report, unzipMs, analyzeMs: performance.now() - startedAt - unzipMs, chars: text.length };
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

  const startWorker = () => {
    const w = new Worker(workerFile);
    w.on('message', (msg) => {
      if (w !== worker || !current || msg?.id !== current.job.id) return;
      if (msg.error) finish(Object.assign(new Error(msg.error.message), { code: msg.error.code }));
      else finish(null, msg);
    });
    w.on('error', (error) => {
      if (w !== worker) return;
      dropWorker();
      finish(new Error(`Analysis worker failed: ${error?.message || error}`));
    });
    w.on('exit', (code) => {
      if (w !== worker) return;
      worker = null;
      finish(new Error(`Analysis worker stopped unexpectedly (exit code ${code})`));
    });
    return w;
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
    current = { job, timer };
    if (off) {
      // A timed-out inline job can't be stopped; ignore its late answer.
      runInline(job.gz, job.options).then(
        (result) => current?.job === job && finish(null, result),
        (error) => current?.job === job && finish(error),
      );
      return;
    }
    try {
      worker ||= startWorker();
      worker.ref();
      // Copy into a fresh ArrayBuffer: a Buffer may be a slice of Node's shared pool.
      const copy = new Uint8Array(job.gz.byteLength);
      copy.set(job.gz);
      worker.postMessage({ id: job.id, gz: copy.buffer, options: job.options, maxBytes: maxLogTextBytes }, [copy.buffer]);
    } catch (error) {
      dropWorker();
      finish(new Error(`Analysis worker could not start: ${error?.message || error}`));
    }
  };

  return {
    analyze: (gz, options = {}, { priority = 'background' } = {}) =>
      new Promise((resolve, reject) => {
        if (closed) {
          reject(new Error('Analysis pool is closed'));
          return;
        }
        const job = { id: nextId++, gz, options, resolve, reject, queuedAt: Date.now(), startedAt: 0 };
        (priority === 'high' ? high : background).push(job);
        pump();
      }),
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
