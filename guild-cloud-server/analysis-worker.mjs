// Worker-thread entry for analysis-pool.mjs: unzip, decode and analyse one
// pull log off the main thread. Gets only { id, gz, options, maxBytes };
// answers { id, report, unzipMs, analyzeMs, chars } or { id, error }.
import { parentPort } from 'node:worker_threads';
import zlib from 'node:zlib';
import { analyzePull, MAX_LOG_TEXT_BYTES } from './pulldesk-analyze.mjs';

parentPort.on('message', ({ id, gz, options, maxBytes }) => {
  try {
    const startedAt = performance.now();
    const text = zlib.gunzipSync(Buffer.from(gz), { maxOutputLength: maxBytes || MAX_LOG_TEXT_BYTES }).toString('utf8');
    const unzipMs = performance.now() - startedAt;
    const report = analyzePull(text, options);
    const analyzeMs = performance.now() - startedAt - unzipMs;
    parentPort.postMessage({ id, report, unzipMs, analyzeMs, chars: text.length });
  } catch (error) {
    parentPort.postMessage({ id, error: { message: error?.message || String(error), code: error?.code, stack: error?.stack } });
  }
});
