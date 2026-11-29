// analysis-pool.mjs: analysis in a worker thread (S9).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { createAnalysisPool } from './analysis-pool.mjs';
import { analyzePull } from './pulldesk-analyze.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const lines = fs.readFileSync(path.join(here, '../tests/logs/retail/beloren_boss_hp.txt'), 'utf8').split('\n');
const start = lines.findIndex((l) => l.includes('  ENCOUNTER_START,'));
const end = lines.findIndex((l) => l.includes('  ENCOUNTER_END,'));
const slice = `${lines.slice(start, end + 1).join('\n')}\n`;
const encounterId = 3182;
const meters = { v: 4, source: 'app', bucketSeconds: 5, duration: 172, damage: [{ name: 'Evi', specId: 65, total: 1720, abilities: [] }], healing: [], taken: [], mitigation: [] };
const withMeters = `${slice}ROOMFORTY_METERS ${JSON.stringify(meters)}\n`;
const GZ = zlib.gzipSync(withMeters);
const UNANALYSABLE = zlib.gzipSync(`ENCOUNTER_START,${encounterId},"x",16\nROOMFORTY_METERS ${JSON.stringify({ ...meters, duration: 1 })}\n`);
const OPTIONS = { note: 'Kill adds first', avoidable: [{ id: 1241292, name: 'Void Burst' }, 99999], combatPotions: ['Light\'s Potential'] };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-pool-'));
const fixture = (name, body) => {
  const file = path.join(tmp, name);
  fs.writeFileSync(file, body);
  return file;
};
const pools = [];
const make = (opts) => {
  const pool = createAnalysisPool(opts);
  pools.push(pool);
  return pool;
};
test.after(() => {
  pools.forEach((p) => p.close());
  fs.rmSync(tmp, { recursive: true, force: true });
});

const inlineResult = (gz, options) => analyzePull(zlib.gunzipSync(gz).toString('utf8'), options);

test('worker report deep-equals inline analyzePull', async () => {
  const pool = make({});
  for (const options of [{}, OPTIONS]) {
    const out = await pool.analyze(GZ, options, { priority: 'high' });
    assert.deepEqual(out.report, inlineResult(GZ, options));
    assert.equal(out.chars, withMeters.length);
    assert.ok(out.unzipMs >= 0 && out.analyzeMs >= 0 && out.waitMs >= 0);
  }
  assert.equal(pool.stats().mode, 'worker');
});

test('a Buffer slice of a shared pool is sent intact', async () => {
  const pool = make({});
  const padded = Buffer.concat([Buffer.alloc(100, 1), GZ, Buffer.alloc(100, 2)]);
  const out = await pool.analyze(padded.subarray(100, 100 + GZ.length), {});
  assert.deepEqual(out.report, inlineResult(GZ, {}));
});

test('an analyzePull throw rejects with the same message as inline', async () => {
  let inlineMessage;
  try {
    inlineResult(UNANALYSABLE, {});
  } catch (error) {
    inlineMessage = error.message;
  }
  assert.ok(inlineMessage, 'the fixture must fail inline');
  const pool = make({});
  await assert.rejects(pool.analyze(UNANALYSABLE, {}), (error) => error instanceof Error && error.message === inlineMessage);
  // The worker survives a failed job.
  assert.ok((await pool.analyze(GZ, {})).report);
});

test('output over the cap rejects', async () => {
  const pool = make({ maxLogTextBytes: 1000 });
  await assert.rejects(pool.analyze(GZ, {}), /larger than|maxOutputLength|Cannot create a Buffer/i);
  const inline = make({ inline: true, maxLogTextBytes: 1000 });
  await assert.rejects(inline.analyze(GZ, {}), /larger than|maxOutputLength|Cannot create a Buffer/i);
});

test('inline mode resolves the same report', async () => {
  const pool = make({ inline: true });
  const out = await pool.analyze(GZ, OPTIONS);
  assert.deepEqual(out.report, inlineResult(GZ, OPTIONS));
  assert.equal(pool.stats().mode, 'inline');
  const viaEnv = make({ env: { GUILD_CLOUD_ANALYSIS_WORKER: 'off' } });
  assert.equal(viaEnv.stats().mode, 'inline');
});

test('timeout rejects, then the next job gets a fresh worker', async () => {
  const silent = fixture('silent.mjs', "import { parentPort } from 'node:worker_threads';\nparentPort.on('message', () => {});\n");
  // Pool whose first worker never answers: swap the file after the timeout is not
  // possible, so use a fixture that hangs once, then answers (state via a marker file).
  const marker = path.join(tmp, 'hung-once');
  const flaky = fixture(
    'flaky.mjs',
    `import fs from 'node:fs';
import { parentPort } from 'node:worker_threads';
import { analyzePull } from ${JSON.stringify(path.join(here, 'pulldesk-analyze.mjs').replaceAll('\\', '/'))};
import zlib from 'node:zlib';
parentPort.on('message', ({ id, gz, options }) => {
  if (!fs.existsSync(${JSON.stringify(marker)})) { fs.writeFileSync(${JSON.stringify(marker)}, '1'); return; }
  const text = zlib.gunzipSync(Buffer.from(gz)).toString('utf8');
  parentPort.postMessage({ id, report: analyzePull(text, options), unzipMs: 0, analyzeMs: 0, chars: text.length });
});
`,
  );
  const never = make({ workerFile: silent, timeoutMs: 300 });
  await assert.rejects(never.analyze(GZ, {}), /took longer than/);
  const pool = make({ workerFile: flaky, timeoutMs: 1500 });
  const first = pool.analyze(GZ, {}).catch((error) => error);
  const second = pool.analyze(GZ, {}); // queued behind the hung one
  assert.match((await first).message, /took longer than/);
  assert.ok((await second).report);
  assert.equal(pool.stats().running, 0);
});

test('a crashing worker rejects the job; the next job works', async () => {
  const crash = fixture('crash.mjs', "import { parentPort } from 'node:worker_threads';\nparentPort.on('message', () => process.exit(1));\n");
  const marker = path.join(tmp, 'crashed-once');
  const flaky = fixture(
    'crash-once.mjs',
    `import fs from 'node:fs';
import { parentPort } from 'node:worker_threads';
import { analyzePull } from ${JSON.stringify(path.join(here, 'pulldesk-analyze.mjs').replaceAll('\\', '/'))};
import zlib from 'node:zlib';
parentPort.on('message', ({ id, gz, options }) => {
  if (!fs.existsSync(${JSON.stringify(marker)})) { fs.writeFileSync(${JSON.stringify(marker)}, '1'); process.exit(1); }
  const text = zlib.gunzipSync(Buffer.from(gz)).toString('utf8');
  parentPort.postMessage({ id, report: analyzePull(text, options), unzipMs: 0, analyzeMs: 0, chars: text.length });
});
`,
  );
  // Dies on every job: retried once on a fresh worker, then rejected.
  await assert.rejects(make({ workerFile: crash }).analyze(GZ, {}), /stopped unexpectedly|failed/);
  // Dies on the first job only: the retry on a fresh worker succeeds.
  const pool = make({ workerFile: flaky });
  const first = pool.analyze(GZ, {});
  const second = pool.analyze(GZ, {});
  assert.ok((await first).report);
  assert.ok((await second).report);
});

test('a job posted to a worker that answers then exits is retried', async () => {
  const dying = fixture(
    'answer-exit.mjs',
    `import { parentPort } from 'node:worker_threads';
parentPort.on('message', ({ id }) => {
  parentPort.postMessage({ id, report: { id }, unzipMs: 0, analyzeMs: 0, chars: 0 });
  setTimeout(() => process.exit(0), 50);
});
`,
  );
  const pool = make({ workerFile: dying });
  const results = await Promise.all([pool.analyze(GZ, {}), pool.analyze(GZ, {}), pool.analyze(GZ, {})]);
  assert.equal(results.length, 3);
  results.forEach((r) => assert.ok(r.report));
});

test('a worker file that is missing rejects instead of crashing', async () => {
  const pool = make({ workerFile: path.join(tmp, 'nope.mjs') });
  await assert.rejects(pool.analyze(GZ, {}), /Analysis worker/);
});

test('a high priority job runs before queued background jobs', async () => {
  const slow = fixture(
    'slow.mjs',
    `import { parentPort } from 'node:worker_threads';
parentPort.on('message', ({ id }) => { setTimeout(() => parentPort.postMessage({ id, report: { id }, unzipMs: 0, analyzeMs: 0, chars: 0 }), 100); });
`,
  );
  const pool = make({ workerFile: slow });
  const order = [];
  const track = (name, promise) => promise.then(() => order.push(name));
  const running = track('first', pool.analyze(GZ, {}, { priority: 'background' }));
  const jobs = [
    track('bg1', pool.analyze(GZ, {}, { priority: 'background' })),
    track('bg2', pool.analyze(GZ, {}, { priority: 'background' })),
    track('high', pool.analyze(GZ, {}, { priority: 'high' })),
  ];
  assert.deepEqual(pool.stats(), { mode: 'worker', queued: 3, running: 1 });
  await Promise.all([running, ...jobs]);
  assert.deepEqual(order, ['first', 'high', 'bg1', 'bg2']);
});

test('the event loop keeps running during a long analysis', async () => {
  const busy = fixture(
    'busy.mjs',
    `import { parentPort } from 'node:worker_threads';
parentPort.on('message', ({ id }) => { const t = Date.now(); while (Date.now() - t < 600); parentPort.postMessage({ id, report: {}, unzipMs: 0, analyzeMs: 600, chars: 0 }); });
`,
  );
  const pool = make({ workerFile: busy });
  let last = performance.now();
  let maxGap = 0;
  const timer = setInterval(() => {
    const now = performance.now();
    maxGap = Math.max(maxGap, now - last);
    last = now;
  }, 20);
  const done = await pool.analyze(GZ, {});
  clearInterval(timer);
  assert.equal(done.analyzeMs, 600);
  assert.ok(maxGap < 250, `event loop was blocked for ${Math.round(maxGap)} ms`);
});

test('close rejects queued jobs and the process can exit', async () => {
  const hang = fixture('hang.mjs', "import { parentPort } from 'node:worker_threads';\nparentPort.on('message', () => {});\n");
  const pool = make({ workerFile: hang, timeoutMs: 60000 });
  const a = pool.analyze(GZ, {}).catch((error) => error);
  const b = pool.analyze(GZ, {}).catch((error) => error);
  pool.close();
  assert.match((await a).message, /closed/);
  assert.match((await b).message, /closed/);
  await assert.rejects(pool.analyze(GZ, {}), /closed/);
});

test('a loader reads the log when the job starts, not when it was queued', async () => {
  const slow = fixture(
    'slow-loader.mjs',
    `import { parentPort } from 'node:worker_threads';
import zlib from 'node:zlib';
parentPort.on('message', ({ id, gz }) => { const text = zlib.gunzipSync(Buffer.from(gz)).toString('utf8'); setTimeout(() => parentPort.postMessage({ id, report: { text }, unzipMs: 0, analyzeMs: 0, chars: text.length }), 150); });
`,
  );
  const file = path.join(tmp, 'log.gz');
  fs.writeFileSync(file, zlib.gzipSync('old'));
  const pool = make({ workerFile: slow });
  const busy = pool.analyze(zlib.gzipSync('busy'), {}, { priority: 'high' });
  const waiting = pool.analyze(() => fs.promises.readFile(file), {});
  fs.writeFileSync(file, zlib.gzipSync('new')); // replaced while the job waits
  await busy;
  assert.equal((await waiting).report.text, 'new');
  // Loader errors reject with their own message.
  await assert.rejects(pool.analyze(() => fs.promises.readFile(path.join(tmp, 'missing.gz')), {}), /ENOENT/);
  assert.ok((await make({ inline: true }).analyze(async () => GZ, {})).report);
});

test('the worker keeps its stack on an analysis error', async () => {
  const pool = make({});
  await assert.rejects(pool.analyze(UNANALYSABLE, {}), (error) => /pulldesk-analyze\.mjs/.test(error.stack));
});

test('a job that cannot be cloned rejects with its own error and keeps the worker', async () => {
  const pool = make({});
  await assert.rejects(pool.analyze(GZ, { note: () => 1 }), /could not be cloned|DataCloneError/i);
  assert.ok((await pool.analyze(GZ, {})).report);
});
