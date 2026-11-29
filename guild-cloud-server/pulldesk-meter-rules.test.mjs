// Meters counting rules (M16): the app says which rules it counts with; the
// server keeps the newest rules' meters for a pull and asks for a re-send
// only from an app with newer rules. Real Mythic log from tests/logs.
// Times are relative to now, so the tests don't depend on the date.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { PassThrough, Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { createPullDesk } from './pulldesk.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const lines = fs.readFileSync(path.join(here, '../tests/logs/retail/beloren_boss_hp.txt'), 'utf8').split('\n');
const start = lines.findIndex((l) => l.includes('  ENCOUNTER_START,'));
const end = lines.findIndex((l) => l.includes('  ENCOUNTER_END,'));
const slice = `${lines.slice(start, end + 1).join('\n')}\n`;
const encounterId = 3182;
const HOUR = 60 * 60 * 1000;

const meters = (extra = {}, total = 1720) => ({
  v: 4,
  source: 'app',
  bucketSeconds: 5,
  duration: 172,
  damage: [{ name: 'Evi', specId: 65, total, abilities: [] }],
  healing: [],
  taken: [],
  mitigation: [],
  ...extra,
});
const logOf = (m, text = slice) => zlib.gzipSync(`${text}ROOMFORTY_METERS ${JSON.stringify(m)}\n`);
const FULL = zlib.gzipSync(slice);
const pullBody = (startedAt, result = false) => ({
  encounterId,
  encounterName: "Belo'ren, Child of Al'ar",
  difficultyId: 16,
  startedAt,
  duration: 172,
  result,
  bossPercent: result ? 0 : 61,
});

// A Discord that counts the messages posted to it.
const discordStub = async () => {
  const posts = [];
  const server = http.createServer((req, res) => {
    req.on('data', () => {});
    req.on('end', () => {
      posts.push(req.url);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{}');
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { posts, url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
};

const setup = async (env = {}, botToken = '') => {
  const storage = await fsp.mkdtemp(path.join(os.tmpdir(), 'pd-rules-'));
  const desk = createPullDesk({
    storage,
    readBody: async (req) => req.body || {},
    json: (res, status, body) => Object.assign(res, { status, body }),
    fail: (res, status, error) => Object.assign(res, { status, body: { error } }),
    memberRoleNames: async () => ['officer'],
    journal: { configured: false, talents: async () => null, spells: async () => ({ spells: {} }) },
    botToken,
    env,
    wcl: { configured: false },
  });
  await desk.ready();
  const call = async (method, rest, body, who = '1', query = '') => {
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
    await desk.handle(req, res, rest, new URL(`http://x/${query}`));
    return res;
  };
  return { call, storage, desk };
};

// Moves the server's clock past the backfill lock (another raider's turn).
const later = (ms) => {
  const real = Date.now;
  Date.now = () => real() + ms;
  return () => {
    Date.now = real;
  };
};

const readIndex = (storage) => JSON.parse(fs.readFileSync(path.join(storage, 'pulldesk', 'index.json'), 'utf8'));
const readMeters = (storage, id) => JSON.parse(fs.readFileSync(path.join(storage, 'pulldesk', 'meters', `${id}.json`), 'utf8'));
const settle = () => new Promise((resolve) => setTimeout(resolve, 200));

// A pull with its log (counted by `rules`), and its full log, as 1.9.x apps send them.
const sendPull = async (call, startedAt, m, { text = slice, result = false, rulesQuery = '' } = {}) => {
  const claim = await call('POST', ['backfill'], { ...pullBody(startedAt, result), ...(rulesQuery ? { rules: Number(rulesQuery) } : {}) });
  assert.equal(claim.body.upload, true, JSON.stringify(claim.body));
  const id = claim.body.pullId;
  const put = await call('PUT', ['pulls', id, 'log'], logOf(m, text), '1', rulesQuery ? `?rules=${rulesQuery}` : '');
  assert.equal(put.body.status, 'ready', JSON.stringify(put.body));
  assert.equal((await call('PUT', ['pulls', id, 'full'], FULL)).body.status, 'stored');
  return id;
};

test('check echoes the rules it applied; every register answer says whether the server has the full log', async () => {
  const { call } = await setup();
  const startedAt = Date.now() - HOUR;
  const ask = (rules) => call('POST', ['backfill', 'check'], { pulls: [pullBody(startedAt)], ...(rules === undefined ? {} : { rules }) });
  assert.equal((await ask(1)).body.rules, 1);
  assert.equal((await ask()).body.rules, 0);
  // No full log yet: the claim says so.
  const claim = await call('POST', ['backfill'], { ...pullBody(startedAt), rules: 1 });
  assert.deepEqual([claim.body.upload, claim.body.hasFull], [true, false]);
  const id = claim.body.pullId;
  await call('PUT', ['pulls', id, 'log'], logOf(meters({}, 1000)), '1');
  assert.equal((await call('POST', ['backfill'], { ...pullBody(startedAt), rules: 1 })).body.hasFull, false);
  await call('PUT', ['pulls', id, 'full'], FULL);
  // Complete for rules 0, wanted for rules 1: both answers carry hasFull.
  const old = await call('POST', ['backfill'], pullBody(startedAt));
  assert.deepEqual([old.body.upload, old.body.hasFull], [false, true]);
  const newer = await call('POST', ['backfill'], { ...pullBody(startedAt), rules: 1 });
  assert.deepEqual([newer.body.upload, newer.body.hasFull], [true, true]);
  const busy = await call('POST', ['backfill'], { ...pullBody(startedAt), rules: 1 }, '3');
  assert.deepEqual([busy.body.upload, busy.body.busy, busy.body.hasFull], [false, true, true]);
});

test('check: rules 0 stored, an app with rules 1 lists the pull; rules 0 or none do not', async () => {
  const { call } = await setup();
  const startedAt = Date.now() - HOUR;
  await sendPull(call, startedAt, meters()); // an old app: no rules in the meters
  const asked = (rules) => call('POST', ['backfill', 'check'], { pulls: [pullBody(startedAt)], ...(rules === undefined ? {} : { rules }) });
  assert.deepEqual((await asked(1)).body.missing, [0]);
  assert.deepEqual((await asked(0)).body.missing, []);
  assert.deepEqual((await asked()).body.missing, []);
  assert.deepEqual((await asked('junk')).body.missing, [], 'a bad value counts as 0');
});

test('check: rules 1 stored, nobody with rules 1 is asked again, and the lists show rules and app', async () => {
  const { call } = await setup();
  const startedAt = Date.now() - HOUR;
  const id = await sendPull(call, startedAt, meters({ rules: 1, app: '2.0.0' }), { rulesQuery: '1' });
  assert.deepEqual((await call('POST', ['backfill', 'check'], { pulls: [pullBody(startedAt)], rules: 1 })).body.missing, []);
  assert.deepEqual((await call('POST', ['backfill', 'check'], { pulls: [pullBody(startedAt)], rules: 2 })).body.missing, [0]);
  const list = (await call('GET', ['pulls'], undefined, '1', '?days=7')).body.pulls;
  assert.equal(list.length, 1);
  assert.equal(list[0].id, id);
  assert.equal(list[0].metersRules, 1);
  assert.equal(list[0].metersApp, '2.0.0');
});

test('register: rules 1 on a complete rules-0 pull is told to upload; rules 0 is not', async () => {
  const { call } = await setup();
  const startedAt = Date.now() - HOUR;
  const id = await sendPull(call, startedAt, meters());
  const old = await call('POST', ['backfill'], pullBody(startedAt), '2');
  assert.deepEqual([old.body.pullId, old.body.upload], [id, false]);
  const current = await call('POST', ['backfill'], { ...pullBody(startedAt), rules: 1 }, '1');
  assert.deepEqual([current.body.pullId, current.body.upload], [id, true]);
  // Raider 1 may now send the log for this pull; the backfill lock holds
  // everyone else off, so a pull is re-sent by one raider.
  const busy = await call('POST', ['backfill'], { ...pullBody(startedAt), rules: 1 }, '3');
  assert.equal(busy.body.busy, true);
  assert.deepEqual((await call('POST', ['backfill', 'check'], { pulls: [pullBody(startedAt)], rules: 1 }, '3')).body.missing, []);
});

test('a log with rules 1 replaces rules-0 meters: one Discord post, same pull, notes and uploaders kept', async () => {
  const discord = await discordStub();
  const { call, storage } = await setup(
    {
      GUILD_CLOUD_PULLDESK_POST_PULLS: '1',
      GUILD_CLOUD_PULLDESK_DEFAULT_CHANNEL: '555',
      GUILD_CLOUD_PULLDESK_DISCORD_API: discord.url,
    },
    'bot-token',
  );
  let restore = () => {};
  try {
    const startedAt = Date.now() - HOUR;
    const id = await sendPull(call, startedAt, meters({}, 1000));
    await settle();
    assert.equal(discord.posts.length, 1, 'posted once');
    const note = await call('PUT', ['bosses', String(encounterId), 'note'], { note: 'Stack on the boss' });
    assert.equal(note.status, 200);
    const before = readIndex(storage).pulls[0];
    assert.equal(before.metersRules ?? 0, 0);

    // A newer app (raider 2, after the backfill lock ran out) takes the
    // backfill and sends its numbers.
    restore = later(6 * 60 * 1000);
    const claim = await call('POST', ['backfill'], { ...pullBody(startedAt), rules: 1 }, '2');
    assert.deepEqual([claim.body.pullId, claim.body.upload], [id, true]);
    const put = await call('PUT', ['pulls', id, 'log'], logOf(meters({ rules: 1, app: '2.0.0' }, 2000)), '2', '?rules=1');
    assert.equal(put.body.status, 'ready');
    await settle();

    assert.equal(discord.posts.length, 1, 'no second post');
    const after = readIndex(storage).pulls[0];
    assert.equal(after.metersRules, 1);
    assert.equal(after.metersApp, '2.0.0');
    assert.equal(readMeters(storage, id).damage[0].total, 2000, 'meters replaced');
    assert.equal(after.id, before.id);
    assert.equal(after.pullNumber, before.pullNumber);
    assert.equal(after.status, 'ready');
    assert.equal(after.postedAt, before.postedAt);
    assert.equal(after.chosen, before.chosen);
    assert.equal(after.uploadedBy, before.uploadedBy, 'the log provider is kept');
    assert.deepEqual(after.uploaders, ['1', '2'], 'both raiders stay on the list');
    assert.equal(after.hasFull, true);
    const boss = await call('GET', ['bosses', String(encounterId)]);
    assert.equal(boss.body.note, 'Stack on the boss');
    const report = await call('GET', ['pulls', id]);
    assert.equal(report.status, 200);
    const stored = JSON.parse(report.raw);
    assert.equal(stored.pullNumber, before.pullNumber);
    assert.equal(stored.hasMeters, true);

    // Done now: the same app is not asked again, and a repeat PUT changes nothing.
    assert.equal((await call('POST', ['backfill'], { ...pullBody(startedAt), rules: 1 }, '2')).body.upload, false);
    const again = await call('PUT', ['pulls', id, 'log'], logOf(meters({ rules: 1 }, 3000)), '2', '?rules=1');
    assert.equal(again.body.status, 'ready');
    assert.equal(readMeters(storage, id).damage[0].total, 2000);
    assert.equal(discord.posts.length, 1);
  } finally {
    restore();
    discord.close();
  }
});

test('an older app racing a newer one never overwrites newer meters', async () => {
  const { call, storage } = await setup();
  const startedAt = Date.now() - HOUR;
  const id = await sendPull(call, startedAt, meters({ rules: 1, app: '2.0.0' }, 2000), { rulesQuery: '1' });
  // An old app (no rules) sends its log again: nothing changes.
  const old = await call('PUT', ['pulls', id, 'log'], logOf(meters({}, 1000)), '1');
  assert.equal(old.body.status, 'ready');
  assert.equal(readMeters(storage, id).damage[0].total, 2000);
  assert.equal(readIndex(storage).pulls[0].metersRules, 1);

  // A log whose meters are older than the sender claims (or a newer-rules
  // sender with a stale payload) still never lowers the stored rules.
  const claim = await call('POST', ['backfill'], { ...pullBody(startedAt), rules: 2 }, '1');
  assert.equal(claim.body.upload, true);
  const stale = await call('PUT', ['pulls', id, 'log'], logOf(meters({}, 500)), '1', '?rules=2');
  assert.equal(stale.body.status, 'ready');
  const after = readIndex(storage).pulls[0];
  assert.equal(after.metersRules, 1);
  assert.equal(after.metersApp, '2.0.0');
  assert.equal(readMeters(storage, id).damage[0].total, 2000);
});

test('a log for another boss is refused before a refresh starts, and the old files stay', async () => {
  const { call, storage } = await setup();
  const startedAt = Date.now() - HOUR;
  const id = await sendPull(call, startedAt, meters({}, 1000));
  const logPath = path.join(storage, 'pulldesk', 'logs', `${id}.log.gz`);
  const oldLog = fs.readFileSync(logPath);
  await call('POST', ['backfill'], { ...pullBody(startedAt), rules: 1 }, '1');
  const bad = await call('PUT', ['pulls', id, 'log'], zlib.gzipSync(`ENCOUNTER_START,1,"x",16\nROOMFORTY_METERS ${JSON.stringify(meters({ rules: 1 }))}\n`), '1', '?rules=1');
  assert.equal(bad.status, 400);
  assert.deepEqual(fs.readFileSync(logPath), oldLog);
  assert.equal(readIndex(storage).pulls[0].status, 'ready');
  assert.equal(readMeters(storage, id).damage[0].total, 1000);
});

// Passes the upload's checks (right boss, a meters line) but not the analysis:
// the ENCOUNTER_START line has no timestamp, so analyzePull throws.
const UNANALYSABLE = zlib.gzipSync(`ENCOUNTER_START,${encounterId},"x",16\nROOMFORTY_METERS ${JSON.stringify(meters({ rules: 1, app: '2.0.0' }, 9))}\n`);

test('a refresh whose analysis throws leaves the pull as it was, is counted, and stops being asked for after 3', async () => {
  const { call, storage } = await setup();
  const startedAt = Date.now() - HOUR;
  const id = await sendPull(call, startedAt, meters({}, 1000));
  const dir = path.join(storage, 'pulldesk');
  const logPath = path.join(dir, 'logs', `${id}.log.gz`);
  const reportPath = path.join(dir, 'reports', `${id}.json`);
  const before = { log: fs.readFileSync(logPath), report: fs.readFileSync(reportPath), meters: fs.readFileSync(path.join(dir, 'meters', `${id}.json`)) };
  const unchanged = () => {
    assert.deepEqual(fs.readFileSync(logPath), before.log);
    assert.deepEqual(fs.readFileSync(reportPath), before.report);
    assert.deepEqual(fs.readFileSync(path.join(dir, 'meters', `${id}.json`)), before.meters);
    assert.deepEqual(fs.readdirSync(path.dirname(logPath)).filter((f) => f.endsWith('.tmp')), []);
    const pull = readIndex(storage).pulls[0];
    assert.equal(pull.status, 'ready');
    assert.equal(pull.metersRules ?? 0, 0);
    return pull;
  };
  const wants = async () => (await call('POST', ['backfill', 'check'], { pulls: [pullBody(startedAt)], rules: 1 })).body.missing;

  for (let n = 1; n <= 3; n++) {
    assert.deepEqual(await wants(), [0], `still asked for before failure ${n}`);
    const claim = await call('POST', ['backfill'], { ...pullBody(startedAt), rules: 1 }, '1');
    assert.equal(claim.body.upload, true);
    const put = await call('PUT', ['pulls', id, 'log'], UNANALYSABLE, '1', '?rules=1');
    assert.equal(put.body.status, 'failed');
    assert.equal(unchanged().refreshFailed.n, n);
  }
  // Given up for rules 1: not asked for, not told to upload, a PUT is ignored.
  assert.deepEqual(await wants(), []);
  assert.equal((await call('POST', ['backfill'], { ...pullBody(startedAt), rules: 1 }, '1')).body.upload, false);
  assert.equal((await call('PUT', ['pulls', id, 'log'], UNANALYSABLE, '1', '?rules=1')).body.status, 'ready');
  assert.equal(unchanged().refreshFailed.n, 3);
  // An app with newer rules is still asked.
  assert.deepEqual((await call('POST', ['backfill', 'check'], { pulls: [pullBody(startedAt)], rules: 2 })).body.missing, [0]);
});

test('a retry whose body arrives after the first upload finished is not analysed again', async () => {
  const { call, desk, storage } = await setup();
  const startedAt = Date.now() - HOUR;
  const claim = await call('POST', ['backfill'], pullBody(startedAt), '1');
  const id = claim.body.pullId;
  // Upload B starts first, with the same rules as A, and its body is held back.
  const heldReq = Object.assign(new PassThrough(), { method: 'PUT', cloudUserId: '1', cloudUserName: 'Raider1' });
  const held = {
    writeHead(status) {
      this.status = status;
    },
    end(data) {
      this.raw = data;
    },
  };
  const second = desk.handle(heldReq, held, ['pulls', id, 'log'], new URL('http://x/?rules=1'));
  await settle();
  const first = await call('PUT', ['pulls', id, 'log'], logOf(meters({ rules: 1 }, 2000)), '1', '?rules=1');
  assert.equal(first.body.status, 'ready');
  const afterFirst = readIndex(storage).pulls[0];
  // B's body (with different numbers, so a second analysis would show) arrives now.
  heldReq.end(logOf(meters({ rules: 1 }, 3000)));
  await second;
  assert.equal(held.status, 200);
  assert.equal(held.body.status, 'ready');
  assert.equal(readMeters(storage, id).damage[0].total, 2000, 'the second body was not analysed');
  assert.deepEqual(readIndex(storage).pulls[0], afterFirst);
});
