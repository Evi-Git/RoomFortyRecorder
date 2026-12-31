// Personal runs (pickup groups): stored, but in no list, count, number or
// Discord post. The real pull desk, attendance and roster together, fed with
// a real Mythic log whose raiders are renamed to strangers as needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { createAttendance } from './attendance.mjs';
import { registerCalendarTypes } from './calendar.mjs';
import { createCollab } from './collab.mjs';
import { createPullDesk } from './pulldesk.mjs';
import { registerRosterTypes, ROSTER_ID, ROSTER_TYPE } from './roster.mjs';
import { at } from './test-dates.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const lines = fs.readFileSync(path.join(here, '../tests/logs/retail/beloren_boss_hp.txt'), 'utf8').split('\n');
const whole = lines.slice(
  lines.findIndex((l) => l.includes('  ENCOUNTER_START,')),
  lines.findIndex((l) => l.includes('  ENCOUNTER_END,')) + 1,
);
const BOSS = { encounterId: 3182, encounterName: "Belo'ren, Child of Al'ar" };
// The log's 20 raiders: those with a COMBATANT_INFO line, by GUID and name.
const raiders = [...new Set(whole.filter((l) => l.includes('  COMBATANT_INFO,')).map((l) => l.split(',')[1]))].map((guid) => {
  const [, full] = new RegExp(`${guid},"([^"]+)"`).exec(whole.find((l) => l.includes(`${guid},"`)));
  return { guid, full, name: full.split('-')[0] };
});
// Who was there is all these tests need: every 100th line keeps them quick.
const named = new Set(raiders.map((r) => whole.findIndex((l) => l.includes(`${r.guid},"`))));
const slice = whole.filter((l, i) => i % 100 === 0 || i === whole.length - 1 || named.has(i) || l.includes('  COMBATANT_INFO,'));

/** The log as gz with only raiders [from, to) in it as themselves; the others are strangers. */
const logWith = (from, to) => {
  let text = `${slice.join('\n')}\n`;
  raiders.forEach((r, i) => {
    if (i >= from && i < to) return;
    text = text.replaceAll(r.guid, `Player-9999-${String(i).padStart(8, '0')}`).replaceAll(`"${r.full}"`, `"Stranger${String.fromCharCode(97 + i)}-Elsewhere"`);
  });
  return zlib.gzipSync(text);
};

const pid = (i) => `praider${String(i).padStart(3, '0')}`;
const card = (i) => [
  { op: 'set', path: ['players', pid(i)], value: { name: `Card ${i}`, role: 'melee', discordId: null, note: '', order: i + 1 } },
  { op: 'set', path: ['chars', `h${pid(i)}`], value: { player: pid(i), name: raiders[i].name, realm: "Zul'jin", class: 'WARRIOR', spec: 73, status: 'main' } },
];

const setup = async ({ cards = 20, storage = null, env = {}, botToken = '', wcl = { configured: false } } = {}) => {
  const dir = storage ?? (await fsp.mkdtemp(path.join(os.tmpdir(), 'pd-runs-')));
  const collab = createCollab({ storage: dir, can: async () => true, charactersOf: () => [], sweepMs: 3600000, log: () => {} });
  registerRosterTypes(collab);
  registerCalendarTypes(collab);
  let base = (await collab.peek(ROSTER_TYPE, ROSTER_ID))?.version ?? 0;
  let n = 0;
  const roster = async (ops) => {
    if (!ops.length) return;
    const res = {};
    n += 1;
    await collab.handle({ method: 'POST', body: { opId: `op-${Date.now()}-${n}`, base, ops } }, res, [ROSTER_TYPE, ROSTER_ID, 'ops'], {
      readBody: async (req) => req.body,
      json: (r, status, body) => Object.assign(r, { status, body }),
      person: { discordId: '1', userName: 'Officer' },
      can: async () => true,
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    base = res.body.version;
  };
  let attendance;
  const desk = createPullDesk({
    storage: dir,
    readBody: async (req) => req.body || {},
    json: (res, status, body) => Object.assign(res, { status, body }),
    fail: (res, status, error) => Object.assign(res, { status, body: { error } }),
    memberRoleNames: async () => ['officer'],
    journal: { configured: false, talents: async () => null, spells: async () => ({ spells: {} }) },
    botToken,
    env: { GUILD_CLOUD_PULLDESK_LOG_DAYS: '36500', ...env },
    wcl,
    onReport: (pull, report) => attendance.onReport(pull, report),
    runsOf: (pulls) => attendance.runsOf(pulls),
  });
  attendance = createAttendance({ storage: dir, collab, pullDesk: () => desk, log: () => {} });
  await desk.ready();
  if (!storage) await roster(Array.from({ length: cards }, (_, i) => card(i)).flat());
  const call = async (method, rest, body, query = '') => {
    const req = body instanceof Buffer ? Object.assign(Readable.from([body]), { method }) : { method, body };
    Object.assign(req, { cloudUserId: '1', cloudUserName: 'Raider1' });
    const res = { writeHead(s) { this.status = s; }, end(d) { this.raw = d; } };
    await desk.handle(req, res, rest, new URL(`http://x/${query}`));
    return res;
  };
  /** A pull from the app, with raiders [from, to) of ours in it. Returns its id. */
  const pull = async (when, difficultyId, from, to, { log = true, result = false } = {}) => {
    const claim = await call('POST', ['backfill'], { ...BOSS, difficultyId, startedAt: at(when), duration: 172, result });
    assert.equal(claim.body?.upload, true, JSON.stringify(claim.body));
    if (log) {
      const put = await call('PUT', ['pulls', claim.body.pullId, 'log'], logWith(from, to));
      assert.equal(put.body?.status, 'ready', JSON.stringify(put.body));
    }
    return claim.body.pullId;
  };
  const listed = async () => (await call('GET', ['pulls'], undefined, '?days=120')).body.pulls.map((p) => p.id).reverse();
  const nights = async () => (await call('GET', ['summary', 'nights'])).body.nights;
  const close = async (keep = false) => {
    await attendance.close();
    await desk.idle();
    await desk.close();
    await desk.flush();
    await collab.flush();
    if (!keep) await fsp.rm(dir, { recursive: true, force: true });
  };
  return { dir, desk, call, pull, listed, nights, roster, close };
};

test('a pickup group is in no list, night, number or boss view; its report still opens', async () => {
  assert.equal(raiders.length, 20);
  const s = await setup();
  try {
    const ours1 = await s.pull('2026-10-20T20:10:00', 15, 0, 20);
    const pug = await s.pull('2026-10-20T20:20:00', 15, 0, 2); // the same evening
    const ours2 = await s.pull('2026-10-20T20:30:00', 15, 0, 20);
    const alone = await s.pull('2026-10-21T15:00:00', 14, 3, 4); // a day without a raid
    const old = await s.pull('2026-09-08T20:00:00', 15, 0, 2); // an old log, uploaded by hand
    const mythicPug = await s.pull('2026-10-21T16:00:00', 16, 3, 7);
    assert.deepEqual(await s.listed(), [ours1, ours2]);
    assert.equal((await s.nights()).length, 1);
    const boss = await s.call('GET', ['summary', 'boss', '3182'], undefined, '?difficulty=15');
    assert.equal(boss.body.pulls, 2);
    assert.equal((await s.call('GET', ['summary', 'boss', '3182'], undefined, '?difficulty=16')).status, 404);
    const second = (await s.call('GET', ['pulls'], undefined, '?days=120')).body.pulls[0];
    assert.deepEqual([second.pullNumber, second.totalPullNumber], [2, 2], 'the pickup pull between them takes no number');
    assert.deepEqual(s.desk.pullsFor().map((p) => p.id), [ours1, ours2], 'nor the planner and the roster');
    for (const id of [pug, alone, old, mythicPug]) assert.equal((await s.call('GET', ['pulls', id])).status, 200);
    assert.equal(s.desk.allPulls().length, 6, 'attendance judges them itself');
  } finally {
    await s.close();
  }
});

test('split groups count together, also when the second one comes in later', async () => {
  const s = await setup();
  try {
    const one = await s.pull('2026-10-20T20:10:00', 15, 0, 6);
    assert.deepEqual(await s.listed(), []);
    const two = await s.pull('2026-10-20T20:12:00', 14, 6, 12);
    assert.deepEqual(await s.listed(), [one, two]);
    // Four of us among strangers are less than half of the ten it takes.
    await s.pull('2026-10-20T20:40:00', 15, 12, 16);
    assert.deepEqual(await s.listed(), [one, two]);
  } finally {
    await s.close();
  }
});

test('an old split night uploaded by hand: the first group comes back with the second', async () => {
  const s = await setup();
  try {
    const one = await s.pull('2026-09-08T20:10:00', 15, 0, 6);
    assert.deepEqual(await s.listed(), []);
    const two = await s.pull('2026-09-08T20:12:00', 14, 6, 12);
    assert.deepEqual(await s.listed(), [one, two]);
  } finally {
    await s.close();
  }
});

test('a late upload never hides older pulls from before there was a roster', async () => {
  const s = await setup({ cards: 0 });
  try {
    const one = await s.pull('2026-09-08T20:10:00', 15, 0, 2);
    const two = await s.pull('2026-09-08T20:20:00', 15, 0, 2);
    await s.roster(Array.from({ length: 20 }, (_, i) => card(i)).flat());
    await s.pull('2026-09-08T20:30:00', 15, 0, 2);
    assert.deepEqual(await s.listed(), [one, two]);
  } finally {
    await s.close();
  }
});

/** Two visible pulls from before there was a roster, long past the 30 days. */
const oldWithoutRoster = async () => {
  const s = await setup({ cards: 0 });
  const one = await s.pull('2026-09-08T20:10:00', 15, 0, 2);
  const two = await s.pull('2026-09-08T20:20:00', 15, 0, 2);
  await s.roster(Array.from({ length: 20 }, (_, i) => card(i)).flat());
  return { s, ids: [one, two] };
};

test('Reanalyze on an old pull never hides it', async () => {
  const { s, ids } = await oldWithoutRoster();
  try {
    const again = await s.call('POST', ['pulls', ids[0], 'reanalyze'], {});
    assert.equal(again.status, 200, JSON.stringify(again.body));
    assert.deepEqual(await s.listed(), ids);
  } finally {
    await s.close();
  }
});

test('reading old pulls again for a new server version never hides them', async () => {
  const { s, ids } = await oldWithoutRoster();
  await s.close(true);
  const file = path.join(s.dir, 'pulldesk', 'index.json');
  const index = JSON.parse(await fsp.readFile(file, 'utf8'));
  for (const pull of index.pulls) pull.prepVersion = 1;
  await fsp.writeFile(file, JSON.stringify(index));
  const updated = await setup({ storage: s.dir });
  try {
    await updated.desk.idle();
    assert.deepEqual(await updated.listed(), ids);
  } finally {
    await updated.close();
  }
});

test('a guild run stays one after raiders leave the roster and the server restarts', async () => {
  const s = await setup();
  const id = await s.pull('2026-10-20T20:10:00', 15, 0, 20);
  const gone = Array.from({ length: 19 }, (_, i) => [
    { op: 'del', path: ['chars', `h${pid(i)}`] },
    { op: 'del', path: ['players', pid(i)] },
  ]).flat();
  await s.roster(gone);
  // New people take their places, so ten are still needed.
  await s.roster(
    Array.from({ length: 19 }, (_, i) => ({
      op: 'set',
      path: ['players', `precruit${String(i).padStart(2, '0')}`],
      value: { name: `Recruit ${i}`, role: 'melee', discordId: null, note: '', order: i + 50 },
    })),
  );
  await s.close(true);
  const again = await setup({ storage: s.dir });
  try {
    await again.pull('2026-10-21T20:10:00', 15, 0, 1);
    assert.deepEqual(await again.listed(), [id]);
  } finally {
    await again.close();
  }
});

test('a hidden night comes back once its raiders are on the roster', async () => {
  const s = await setup({ cards: 4 });
  try {
    // 20 cards, only 4 of them with a character we can match.
    await s.roster(Array.from({ length: 16 }, (_, i) => card(i + 4)[0]));
    const id = await s.pull('2026-10-20T20:10:00', 15, 0, 20);
    assert.deepEqual(await s.listed(), []);
    await s.roster(Array.from({ length: 16 }, (_, i) => card(i + 4)[1]));
    const now = Date.now;
    Date.now = () => now() + 2 * 60 * 1000; // the next look, two minutes later
    try {
      await s.listed();
      await s.pull('2026-10-20T20:30:00', 15, 0, 20);
      assert.equal((await s.listed())[0], id);
    } finally {
      Date.now = now;
    }
  } finally {
    await s.close();
  }
});

test('looking at the list is enough for a changed roster to show', async () => {
  const s = await setup({ cards: 4 });
  const now = Date.now;
  try {
    await s.roster(Array.from({ length: 16 }, (_, i) => card(i + 4)[0]));
    const id = await s.pull('2026-10-20T20:10:00', 15, 0, 20);
    await s.roster(Array.from({ length: 16 }, (_, i) => card(i + 4)[1]));
    Date.now = () => now() + 2 * 60 * 1000;
    let list = [];
    for (let i = 0; i < 100 && !list.length; i += 1) {
      list = await s.listed();
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.deepEqual(list, [id]);
  } finally {
    Date.now = now;
    await s.close();
  }
});

test('with nobody on the roster yet, nothing is hidden', async () => {
  const s = await setup({ cards: 0 });
  try {
    const id = await s.pull('2026-10-20T20:10:00', 15, 0, 1);
    assert.deepEqual(await s.listed(), [id]);
  } finally {
    await s.close();
  }
});

test('a pull without a log goes with its night: hidden among personal runs, shown among ours or alone', async () => {
  const s = await setup();
  try {
    const ours = await s.pull('2026-10-19T20:10:00', 15, 0, 20);
    await s.pull('2026-10-19T20:30:00', 15, 0, 0, { log: false });
    await s.pull('2026-10-20T15:00:00', 15, 0, 0, { log: false });
    await s.pull('2026-10-20T15:10:00', 15, 0, 1);
    await s.pull('2026-10-21T15:00:00', 15, 0, 0, { log: false });
    assert.deepEqual(await s.listed(), [ours], 'claims without a log are only in the summaries');
    const counts = (await s.nights()).map((n) => n.bosses.reduce((sum, b) => sum + b.pulls, 0));
    assert.deepEqual(counts.sort(), [1, 2]);
  } finally {
    await s.close();
  }
});

test('pulls stored before this server version all stay', async () => {
  const s = await setup();
  const id = await s.pull('2026-10-20T20:10:00', 16, 0, 1);
  assert.deepEqual(await s.listed(), []);
  await s.close(true);
  const file = path.join(s.dir, 'pulldesk', 'index.json');
  const index = JSON.parse(await fsp.readFile(file, 'utf8'));
  delete index.runs;
  for (const pull of index.pulls) delete pull.run;
  await fsp.writeFile(file, JSON.stringify(index));
  const updated = await setup({ storage: s.dir });
  try {
    await updated.pull('2026-10-21T20:10:00', 16, 0, 1);
    assert.deepEqual(await updated.listed(), [id]);
  } finally {
    await updated.close();
  }
});

test('importing the report from Warcraft Logs makes a hidden pull ours', async () => {
  const T0 = at('2026-10-20T20:00:00');
  const report = {
    code: 'aBcD1234EfGh5678',
    startTime: T0,
    title: 'Reclear',
    fights: [{ id: 1, encounterID: 3182, name: BOSS.encounterName, difficulty: 4, startTime: 600000, endTime: 772000, kill: false, fightPercentage: 61, friendlyPlayers: [1] }],
    masterData: { actors: [{ id: 1, name: 'Someone' }], abilities: [] },
  };
  const wcl = {
    configured: true,
    query: async (text) => {
      if (text.includes('playerDetails')) return { reportData: { report: { playerDetails: { data: { playerDetails: { tanks: [], healers: [], dps: [] } } } } } };
      if (text.includes('events(')) return { reportData: { report: { events: { data: [], nextPageTimestamp: null } } } };
      return { reportData: { report } };
    },
  };
  const s = await setup({ wcl });
  try {
    const id = await s.pull('2026-10-20T20:10:00', 15, 0, 3);
    assert.deepEqual(await s.listed(), []);
    const done = await s.call('POST', ['import'], { reports: [report.code] });
    assert.deepEqual([done.status, done.body.results[0].skipped], [200, 1], JSON.stringify(done.body));
    assert.deepEqual(await s.listed(), [id]);
    await s.pull('2026-10-20T21:10:00', 15, 0, 3); // asked again: it stays
    assert.deepEqual(await s.listed(), [id]);
  } finally {
    await s.close();
  }
});

test('a pull imported before there was a roster stays ours', async () => {
  const T0 = at('2026-10-20T20:00:00');
  const report = {
    code: 'aBcD1234EfGh5678',
    startTime: T0,
    title: 'Reclear',
    fights: [{ id: 1, encounterID: 3182, name: BOSS.encounterName, difficulty: 4, startTime: 600000, endTime: 772000, kill: false, fightPercentage: 61, friendlyPlayers: [1] }],
    masterData: { actors: [{ id: 1, name: 'Someone' }], abilities: [] },
  };
  const wcl = { configured: true, query: async () => ({ reportData: { report } }) };
  const s = await setup({ cards: 0, wcl });
  const now = Date.now;
  try {
    const id = await s.pull('2026-10-20T20:10:00', 15, 0, 3);
    await s.call('POST', ['import'], { reports: [report.code] });
    await s.roster(Array.from({ length: 20 }, (_, i) => card(i)).flat());
    Date.now = () => now() + 2 * 60 * 1000;
    await s.pull('2026-10-20T21:10:00', 15, 0, 20); // the runs are asked again
    assert.equal((await s.listed())[0], id);
  } finally {
    Date.now = now;
    await s.close();
  }
});

test('a personal run is never posted to Discord', async () => {
  const posts = [];
  const discord = http.createServer((req, res) => {
    posts.push(req.url);
    req.resume();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{"id":"1"}');
  });
  await new Promise((resolve) => discord.listen(0, '127.0.0.1', resolve));
  const s = await setup({
    botToken: 'test',
    env: {
      GUILD_CLOUD_PULLDESK_POST_PULLS: 'true',
      GUILD_CLOUD_PULLDESK_DEFAULT_CHANNEL: '123456789012345678',
      GUILD_CLOUD_PULLDESK_DISCORD_API: `http://127.0.0.1:${discord.address().port}`,
    },
  });
  try {
    await s.pull('2026-10-20T20:10:00', 15, 0, 2);
    assert.equal(posts.length, 0);
    await s.pull('2026-10-21T20:10:00', 15, 0, 20);
    assert.equal(posts.length, 1, 'the guild run is');
  } finally {
    await s.close();
    await new Promise((resolve) => discord.close(resolve));
  }
});

test('our own sims wait while a claimed pull waits for its log', async () => {
  const s = await setup({ cards: 0 });
  try {
    assert.equal(s.desk.busy(), null);
    await s.call('POST', ['claim'], { ...BOSS, difficultyId: 16, duration: 172, result: false });
    assert.equal(s.desk.busy(), 'Waiting for a pull log');
  } finally {
    await s.close();
  }
});
