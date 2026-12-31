// Worker-thread entry for analysis-pool.mjs: unzip, decode and analyse one
// pull log off the main thread. Gets only { id, kind, gz, options, maxBytes };
// answers { id, report, unzipMs, analyzeMs, chars } or { id, error }. A
// 'timeline' job (kind 'timeline') answers { id, timeline, ... } instead, and
// 'debuffs' answers { id, debuffs, ... }.
import { parentPort } from 'node:worker_threads';
import zlib from 'node:zlib';
import { MAX_LOG_TEXT_BYTES } from './pulldesk-analyze.mjs';
import { runJob } from './analysis-pool.mjs';

parentPort.on('message', ({ id, kind, gz, options, maxBytes }) => {
  try {
    const startedAt = performance.now();
    const bytes = zlib.gunzipSync(Buffer.from(gz), { maxOutputLength: maxBytes || MAX_LOG_TEXT_BYTES });
    const unzipMs = performance.now() - startedAt;
    const answer = runJob(kind, bytes, options);
    const analyzeMs = performance.now() - startedAt - unzipMs;
    parentPort.postMessage({ id, ...answer, unzipMs, analyzeMs });
  } catch (error) {
    parentPort.postMessage({ id, error: { message: error?.message || String(error), code: error?.code, stack: error?.stack } });
  }
});
