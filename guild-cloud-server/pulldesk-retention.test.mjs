// Log retention counts from when the log arrived (pull.logAt), not only from
// the pull's own date. Real Mythic log from tests/logs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { createPullDesk } from './pulldesk.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const lines = fs.readFileSync(path.join(here, '../tests/logs/retail/beloren_boss_hp.txt'), 'utf8').split('\n');
const start = lines.findIndex((l) => l.includes('  ENCOUNTER_START,'));
const end = lines.findIndex((l) => l.includes('  ENCOUNTER_END,'));
const slice = `${lines.slice(start, end + 1).join('\n')}\n`;
const METERS = { v: 4, source: 'app', bucketSeconds: 5, duration: 172, damage: [], healing: [], taken: [], mitigation: [] };
const PLAIN = zlib.gzipSync(slice); // a log without meters
const WITH_METERS = zlib.gzipSync(`${slice}ROOMFORTY_METERS ${JSON.stringify(METERS)}\n`);
const DAY = 24 * 60 * 60 * 1000;

const setup = async (existing = null) => {
  const storage = existing || (await fsp.mkdtemp(path.join(os.tmpdir(), 'pd-retention-')));
  const desk = createPullDesk({
    storage,
    readBody: async (req) => req.body || {},
    json: (res, status, body) => Object.assign(res, { status, body }),
    fail: (res, status, error) => Object.assign(res, { status, body: { error } }),
    memberRoleNames: async () => ['officer'],
    journal: { configured: false, talents: async () => null, spells: async () => ({ spells: {} }) },
    botToken: '',
    env: {},
    wcl: { configured: false },
  });
  await desk.ready();
  const call = async (method, rest, body, who = '1') => {
    const req = body instanceof Buffer ? Object.assign(Readable.from([body]), { method }) : { method, body };
    Object.assign(req, { cloudUserId: who, cloudUserName: `Raider${who}` });
    const res = {
      writeHead(status) {
        this.status = status;
      },
      end(data) {
        this.raw = data;
      },
    };
    await desk.handle(req, res, rest, new URL('http://x/'));
    return res;
  };
  return { call, storage, desk };
};

const pullDir = (storage) => path.join(storage, 'pulldesk');
const indexPath = (storage) => path.join(pullDir(storage), 'index.json');
const readIndex = (storage) => JSON.parse(fs.readFileSync(indexPath(storage), 'utf8'));
const editIndex = (storage, change) => {
  const index = readIndex(storage);
  change(index.pulls[0]);
  fs.writeFileSync(indexPath(storage), JSON.stringify(index));
};
const logPath = (storage, id) => path.join(pullDir(storage), 'logs', `${id}.log.gz`);
const fullPath = (storage, id) => path.join(pullDir(storage), 'full', `${id}.log.gz`);

// A pull whose own date is `daysOld` days ago (a late backfill/import).
const oldPull = async (call, daysOld) => {
  const res = await call(
    'POST',
    ['backfill'],
    {
      encounterId: 3182,
      encounterName: "Belo'ren, Child of Al'ar",
      difficultyId: 16,
      startedAt: Date.now() - daysOld * DAY,
      duration: 172,
      result: false,
      bossPercent: 61,
    },
    '1',
  );
  assert.ok(res.body.pullId, JSON.stringify(res.body));
  return res.body.pullId;
};

test('an old pull whose log arrived today keeps its logs through the clean-up', async () => {
  const { call, storage, desk } = await setup();
  const id = await oldPull(call, 60);
  assert.equal((await call('PUT', ['pulls', id, 'log'], PLAIN, '1')).body.status, 'ready');
  assert.equal((await call('PUT', ['pulls', id, 'full'], PLAIN, '1')).body.status, 'stored');
  assert.equal(await desk.housekeep(), 0, 'nothing pruned');
  const pull = readIndex(storage).pulls[0];
  assert.equal(pull.hasLog, true);
  assert.equal(pull.hasFull, true);
  assert.ok(Math.abs(pull.logAt - Date.now()) < 60 * 1000, 'logAt is when the log arrived');
  assert.ok(fs.existsSync(logPath(storage, id)));
  assert.ok(fs.existsSync(fullPath(storage, id)));
});

test('an old pull whose logAt is also old is pruned (log and full log)', async () => {
  const first = await setup();
  const id = await oldPull(first.call, 60);
  await first.call('PUT', ['pulls', id, 'log'], PLAIN, '1');
  await first.call('PUT', ['pulls', id, 'full'], PLAIN, '1');
  editIndex(first.storage, (pull) => {
    pull.logAt = Date.now() - 40 * DAY;
  });
  const { desk, storage } = await setup(first.storage);
  assert.equal(await desk.housekeep(), 1);
  const pull = readIndex(storage).pulls[0];
  assert.equal(pull.hasLog, false);
  assert.equal(pull.hasFull, false);
  assert.ok(!fs.existsSync(logPath(storage, id)));
  assert.ok(!fs.existsSync(fullPath(storage, id)));
});

test('a pull stored before logAt existed is pruned by its own date', async () => {
  const first = await setup();
  const id = await oldPull(first.call, 60);
  await first.call('PUT', ['pulls', id, 'log'], PLAIN, '1');
  editIndex(first.storage, (pull) => {
    delete pull.logAt;
  });
  const { desk, storage } = await setup(first.storage);
  assert.equal(await desk.housekeep(), 1);
  assert.equal(readIndex(storage).pulls[0].hasLog, false);
  assert.ok(!fs.existsSync(logPath(storage, id)));
});

test('a recent pull without logAt is kept', async () => {
  const first = await setup();
  const id = await oldPull(first.call, 5);
  await first.call('PUT', ['pulls', id, 'log'], PLAIN, '1');
  editIndex(first.storage, (pull) => {
    delete pull.logAt;
  });
  const { desk, storage } = await setup(first.storage);
  assert.equal(await desk.housekeep(), 0);
  assert.ok(fs.existsSync(logPath(storage, id)));
});

test('a refresh in place (newer meters) counts as the log arriving again', async () => {
  const first = await setup();
  const id = await oldPull(first.call, 60);
  await first.call('PUT', ['pulls', id, 'log'], PLAIN, '1');
  // Look as if the first log arrived 20 days ago: still inside the window.
  editIndex(first.storage, (pull) => {
    pull.logAt = Date.now() - 20 * DAY;
  });
  const { call, desk, storage } = await setup(first.storage);
  assert.equal((await call('PUT', ['pulls', id, 'log'], WITH_METERS, '1')).body.status, 'ready');
  const pull = readIndex(storage).pulls[0];
  assert.ok(Math.abs(pull.logAt - Date.now()) < 60 * 1000, 'logAt moved to the refresh');
  assert.equal(await desk.housekeep(), 0);
  assert.ok(fs.existsSync(logPath(storage, id)));
});

test('a full log sent later for an old pull is kept for the full period', async () => {
  const first = await setup();
  const id = await oldPull(first.call, 60);
  await first.call('PUT', ['pulls', id, 'log'], PLAIN, '1');
  editIndex(first.storage, (pull) => {
    pull.logAt = Date.now() - 40 * DAY; // the filtered log is due for pruning...
  });
  const { call, desk, storage } = await setup(first.storage);
  // ...but the full log arrives before the clean-up runs.
  assert.equal((await call('PUT', ['pulls', id, 'full'], PLAIN, '1')).body.status, 'stored');
  assert.equal(await desk.housekeep(), 0);
  assert.ok(fs.existsSync(fullPath(storage, id)));
});
