// Top logs limits: bounded memory, old-track clean-up, per-member fetch allowance.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fsp from 'node:fs/promises';
import { SPECS, createAllowance, createLru, createTopLogs, trackDaysOf, wclDifficulty } from './toplogs.mjs';

const DAY = 86400000;
const RANK = { encounterId: 3129, difficulty: 16, specId: 71 };

const nameOf = (i) => `Player${String.fromCharCode(97 + i)}`;
const codeOf = (i) => `CODE${String(i).padStart(8, '0')}`;

/** A Warcraft Logs stand-in: `count` ranked players, each in their own report. */
const stubWcl = (count, counters = {}) => ({
  configured: true,
  query: async (text, vars) => {
    counters.queries = (counters.queries || 0) + 1;
    if (text.includes('characterRankings')) {
      counters.rankings = (counters.rankings || 0) + 1;
      return {
        worldData: {
          encounter: {
            characterRankings: {
              rankings: Array.from({ length: count }, (_, i) => ({
                name: nameOf(i), amount: 1e6 - i, duration: 300000, report: { code: codeOf(i), fightID: 1 },
              })),
            },
          },
        },
      };
    }
    if (text.includes('masterData')) {
      counters.heads = (counters.heads || 0) + 1;
      if (counters.fail?.has(vars.code)) throw new Error('Warcraft Logs query error: private report');
      const i = Number(vars.code.slice(4));
      return {
        reportData: {
          report: {
            fights: [{ id: 1, startTime: 0, endTime: 300000, encounterID: 3129, kill: true, phaseTransitions: [] }],
            phases: [],
            masterData: { actors: [{ id: 5, name: nameOf(i), type: 'Player' }], abilities: [{ gameID: 1, name: 'Avatar' }] },
          },
        },
      };
    }
    if (text.includes('hostilityType: Enemies')) {
      return { reportData: { report: { events: { data: [], nextPageTimestamp: null } } } };
    }
    return {
      reportData: { report: { events: { data: [{ timestamp: 1000, type: 'cast', abilityGameID: 1 }, { timestamp: 1000, type: 'damage', amount: 5 }], nextPageTimestamp: null } } },
    };
  },
});

const respond = () => {
  const out = {};
  return { out, json: (_r, status, body) => Object.assign(out, { status, body }), fail: (_r, status, error) => Object.assign(out, { status, body: { error } }) };
};

const make = async ({ count = 10, env = {}, officer = false, clock = { t: Date.now() }, counters, rows, zone = async () => ({ encounters: [{ id: 3129 }] }) } = {}) => {
  const storage = await fsp.mkdtemp(path.join(os.tmpdir(), 'toplogs-limits-'));
  const r = respond();
  const who = { user: 'alice' };
  const top = createTopLogs({
    storage, env, json: r.json, fail: r.fail, wcl: stubWcl(count, counters), season: { zone },
    isOfficer: async (req) => req.officer ?? officer,
    memberOf: (req) => req.user ?? who.user,
    now: () => clock.t,
    readBody: async () => ({ rows: rows || [] }),
  });
  const ask = async (route, params, req = { method: 'GET' }) => {
    await top.handle(req, {}, route.split('/'), new URL(`http://x/${route}?${new URLSearchParams(params)}`));
    return { ...r.out };
  };
  return { top, storage, ask, who, r, clock };
};

const until = async (fn, what) => {
  for (let i = 0; i < 300; i += 1) {
    // eslint-disable-next-line no-await-in-loop
    const v = await fn();
    if (v) return v;
    // eslint-disable-next-line no-await-in-loop
    await new Promise((done) => setTimeout(done, 10));
  }
  throw new Error(`timed out waiting for ${what}`);
};
const states = (answer) => answer.body.rows.map((x) => x.state);

test('LRU: never holds more than max, drops the least recently used', () => {
  const lru = createLru(3);
  ['a', 'b', 'c'].forEach((k) => lru.set(k, k));
  assert.equal(lru.get('a'), 'a'); // a is now the newest
  lru.set('d', 'd');
  assert.equal(lru.size, 3);
  assert.equal(lru.has('b'), false, 'b was the oldest');
  assert.deepEqual(['a', 'c', 'd'].map((k) => lru.has(k)), [true, true, true]);
  for (let i = 0; i < 1000; i += 1) lru.set(`k${i}`, i);
  assert.equal(lru.size, 3);
  lru.clear();
  assert.equal(lru.size, 0);
});

test('allowance: charges, refuses with the time it frees, rolls with the window', () => {
  let t = 1000000;
  const a = createAllowance({ limit: 3, windowMs: 1000, now: () => t });
  assert.equal(a.take('m').ok, true);
  t += 100;
  assert.equal(a.take('m', 2).ok, true);
  const no = a.take('m');
  assert.deepEqual(no, { ok: false, resumesAt: 1000000 + 1000 });
  assert.equal(a.take('other').ok, true, 'another member has their own');
  t += 901;
  assert.equal(a.take('m').ok, true, 'the first unit came back');
  assert.equal(a.take('m', 2).ok, false);
  assert.equal(createAllowance({ limit: 0 }).take('m', 99).ok, true, '0 = no limit');
});

test('trackDaysOf: default 30, 0 or off = never', () => {
  assert.equal(trackDaysOf(undefined), 30);
  assert.equal(trackDaysOf('abc'), 30);
  assert.equal(trackDaysOf('7'), 7);
  assert.equal(trackDaysOf('0'), 0);
  assert.equal(trackDaysOf('OFF'), 0);
});

const seedTracks = async (storage, clock) => {
  const tracks = path.join(storage, 'toplogs', 'tracks');
  await fsp.mkdir(tracks, { recursive: true });
  const put = async (name, ageDays, content = '{"casts":[]}') => {
    const file = path.join(tracks, name);
    await fsp.writeFile(file, content);
    const when = new Date(clock.t - ageDays * DAY);
    await fsp.utimes(file, when, when);
    return file;
  };
  const files = {
    referencedOld: await put(`${codeOf(0)}-1-${nameOf(0).toLowerCase()}.json`, 90),
    unreferencedOld: await put('OLDOLD0000-5-gone.json', 90),
    unreferencedOldEncoded: await put("OLDOLD0001-5-j%C3%BCrgen.json", 31),
    unreferencedNew: await put('NEWNEW0000-5-fresh.json', 3),
    notATrack: await put('notes.txt', 90),
    wrongPattern: await put('x-1-y.json', 90),
    tmp: await put(`${codeOf(0)}-1-${nameOf(0).toLowerCase()}.json.tmp`, 90),
  };
  const rankingsFile = path.join(storage, 'toplogs', 'rankings.json');
  // Every configured set (default: mythic and heroic, world) has rows.
  const sets = {};
  [16, 15].forEach((d) => SPECS.forEach((sp) => {
    sets[`3129:${wclDifficulty(d)}:${sp.specId}:world`] = { at: clock.t, rows: [{ name: nameOf(0), code: codeOf(0), fight: 1 }] };
  }));
  await fsp.writeFile(rankingsFile, JSON.stringify({ lastCrawl: clock.t, sets }));
  return { files, rankingsFile, sets };
};
const exists = (file) => fsp.access(file).then(() => true, () => false);

test('clean-up: deletes only unreferenced AND old track files', async () => {
  const clock = { t: Date.now() };
  const { top, storage } = await make({ clock });
  const { files, rankingsFile } = await seedTracks(storage, clock);
  const result = await top.housekeep();
  assert.equal(result.removed, 2);
  assert.ok(result.bytes > 0);
  assert.equal(await exists(files.unreferencedOld), false);
  assert.equal(await exists(files.unreferencedOldEncoded), false);
  assert.equal(await exists(files.referencedOld), true, 'still shown in rankings');
  assert.equal(await exists(files.unreferencedNew), true, 'too new');
  assert.equal(await exists(files.notATrack), true);
  assert.equal(await exists(files.wrongPattern), true);
  assert.equal(await exists(files.tmp), true);
  assert.equal(await exists(rankingsFile), true);
  // Nothing left to remove the second time.
  assert.equal((await top.housekeep()).removed, 0);
});

test('clean-up: a crawled set with no rows (nobody ranked yet) still counts as complete', async () => {
  const clock = { t: Date.now() };
  const { top, storage } = await make({ clock });
  const { files, rankingsFile, sets } = await seedTracks(storage, clock);
  const [first] = Object.keys(sets);
  sets[first] = { at: clock.t, rows: [] };
  await fsp.writeFile(rankingsFile, JSON.stringify({ lastCrawl: clock.t, sets }));
  assert.equal((await top.housekeep()).removed, 2);
  assert.equal(await exists(files.unreferencedOld), false);
});

test('clean-up: "off" and 0 delete nothing; the days setting moves the line', async () => {
  for (const value of ['off', '0']) {
    const clock = { t: Date.now() };
    const { top, storage } = await make({ clock, env: { GUILD_CLOUD_TOPLOGS_TRACK_DAYS: value } });
    const { files } = await seedTracks(storage, clock);
    assert.equal((await top.housekeep()).removed, 0);
    assert.equal(await exists(files.unreferencedOld), true);
  }
  const clock = { t: Date.now() };
  const { top, storage } = await make({ clock, env: { GUILD_CLOUD_TOPLOGS_TRACK_DAYS: '2' } });
  const { files } = await seedTracks(storage, clock);
  assert.equal((await top.housekeep()).removed, 3, '3 days old now counts as old');
  assert.equal(await exists(files.unreferencedNew), false);
});

test('clean-up: rankings missing, partly filled or never crawled delete nothing', async () => {
  const clock = { t: Date.now() };
  const { top, storage } = await make({ clock });
  const { files, rankingsFile, sets } = await seedTracks(storage, clock);
  // rankings.json lost: one set gets added in memory (a page opened an uncrawled spec).
  await fsp.rm(rankingsFile);
  await top.handle({ method: 'GET' }, {}, ['rankings'], new URL(`http://x/rankings?${new URLSearchParams(RANK)}`));
  assert.equal((await top.housekeep()).removed, 0);
  assert.equal(await exists(files.unreferencedOld), true);
  // Never crawled (lastCrawl 0), even with every set present.
  const b = await make({ clock });
  const seeded = await seedTracks(b.storage, clock);
  await fsp.writeFile(seeded.rankingsFile, JSON.stringify({ lastCrawl: 0, sets: seeded.sets }));
  assert.equal((await b.top.housekeep()).removed, 0);
  assert.equal(await exists(seeded.files.unreferencedOld), true);
  // One configured set missing (a crawl where jobs failed).
  const c = await make({ clock });
  const partial = await seedTracks(c.storage, clock);
  const some = { ...partial.sets };
  delete some[Object.keys(some)[0]];
  await fsp.writeFile(partial.rankingsFile, JSON.stringify({ lastCrawl: clock.t, sets: some }));
  assert.equal((await c.top.housekeep()).removed, 0);
  assert.equal(await exists(partial.files.unreferencedOld), true);
});

test('clean-up: waits while a crawl is running, then deletes once the sets are complete', async () => {
  const clock = { t: Date.now() };
  const { top, storage } = await make({ clock });
  const { files } = await seedTracks(storage, clock);
  top.status.running = true;
  assert.equal((await top.housekeep()).removed, 0);
  assert.equal(await exists(files.unreferencedOld), true);
  top.status.running = false;
  assert.equal((await top.housekeep()).removed, 2);
  assert.equal(await exists(files.unreferencedOld), false);
});

test('clean-up: a track with a job in flight is kept', async () => {
  const clock = { t: Date.now() };
  const counters = {};
  const { top, storage, ask } = await make({ clock, counters, count: 1 });
  const { files } = await seedTracks(storage, clock);
  // Race me on an old unreferenced track whose fetch is slow: it has a job.
  let release;
  const gate = new Promise((r) => { release = r; });
  const slow = createTopLogs({
    storage, env: {}, json: () => {}, fail: () => {}, season: { zone: async () => ({ encounters: [{ id: 3129 }] }) },
    wcl: { configured: true, query: async () => { await gate; throw new Error('Stopped'); } },
    isOfficer: async () => true, now: () => clock.t,
  });
  void slow.handle({ method: 'GET' }, {}, ['trial'], new URL('http://x/trial?code=OLDOLD0000&fight=5&name=gone'));
  await new Promise((d) => setTimeout(d, 30));
  assert.equal((await slow.housekeep()).removed, 1, 'only the one without a job');
  assert.equal(await exists(files.unreferencedOld), true);
  assert.equal(await exists(files.unreferencedOldEncoded), false);
  release();
  slow.stop();
  assert.ok(top && ask);
});

test('member fetches: "off" means no limit', async () => {
  const { ask } = await make({ count: 5, env: { GUILD_CLOUD_TOPLOGS_MEMBER_FETCHES: 'off' } });
  await ask('rankings', RANK);
  assert.equal((await ask('rankings', RANK)).body.progress.waiting, 0);
});

test('clean-up: runs one at a time', async () => {
  const clock = { t: Date.now() };
  const { top, storage } = await make({ clock });
  await seedTracks(storage, clock);
  const a = top.housekeep();
  assert.equal(top.housekeep(), a, 'the second call joins the first');
  await a;
});

test('allowance: past the cap rows wait with limit "member" and resumesAt; cached and queued rows are free', async () => {
  const clock = { t: Date.now() };
  const counters = {};
  const { ask } = await make({ count: 10, env: { GUILD_CLOUD_TOPLOGS_MEMBER_FETCHES: '5' }, clock, counters });
  await ask('rankings', RANK); // 1 unit for uncached rankings + 4 units for first 4 rows
  const a = await ask('rankings', RANK);
  assert.deepEqual(states(a).slice(0, 4).map((s) => s === 'queued' || s === 'ready'), [true, true, true, true]);
  assert.deepEqual(states(a).slice(4), Array(6).fill('waiting'));
  const limited = a.body.rows[4];
  assert.equal(limited.limit, 'member');
  assert.equal(limited.resumesAt, clock.t + 60 * 60 * 1000);
  assert.equal(a.body.waiting.reason, 'Your hourly Top logs limit');
  assert.equal(a.body.pending, 10, 'the app keeps polling');
  await until(async () => (await ask('rankings', RANK)).body.progress.ready === 4, 'the first four rows');
  assert.equal(counters.heads, 4, 'only four fetches were started');
  // Asking again spends nothing: the four are on disk, the rest stay waiting.
  const again = await ask('rankings', RANK);
  assert.equal(again.body.progress.ready, 4);
  assert.equal(again.body.progress.waiting, 6);
  assert.equal(counters.heads, 4);
  // An uncached spec while already at the cap is refused without querying WCL.
  const rankingsBefore = counters.rankings;
  const blocked = await ask('rankings', { ...RANK, specId: 72 });
  assert.equal(blocked.status, 429);
  assert.equal(counters.rankings, rankingsBefore);
  // The window rolls: an hour later five more rows start.
  clock.t += 60 * 60 * 1000 + 1;
  await ask('rankings', RANK);
  await until(async () => (await ask('rankings', RANK)).body.progress.ready === 9, 'the next five rows');
  assert.equal(counters.heads, 9);
});

test('allowance: another member has their own, officers are never limited, 0 = no limit', async () => {
  const clock = { t: Date.now() };
  const env = { GUILD_CLOUD_TOPLOGS_MEMBER_FETCHES: '3' };
  const { ask } = await make({ count: 6, env, clock });
  const get = (user, extra = {}) => ask('rankings', RANK, { method: 'GET', user, ...extra });
  await get('alice'); // 1 unit rankings + 2 units rows
  const alice = await get('alice');
  assert.equal(alice.body.progress.waiting, 4);
  // Bob's turn: rankings and rows Alice already queued don't cost him; he queues the next three.
  const bob = await get('bob');
  assert.equal(bob.body.rows.filter((r) => r.limit === 'member').length, 1);
  assert.equal(bob.body.progress.waiting, 1);
  const boss = await get('carol', { officer: true });
  assert.equal(boss.body.progress.waiting, 0, 'officers are never limited');

  const unlimited = await make({ count: 6, env: { GUILD_CLOUD_TOPLOGS_MEMBER_FETCHES: '0' }, clock });
  await unlimited.ask('rankings', RANK);
  assert.equal((await unlimited.ask('rankings', RANK)).body.progress.waiting, 0);
});

test('allowance: Retry over the cap queues nothing and the row then waits with the reason', async () => {
  const clock = { t: Date.now() };
  const counters = { fail: new Set([codeOf(1)]) };
  const env = { GUILD_CLOUD_TOPLOGS_MEMBER_FETCHES: '3' };
  const rows = [{ code: codeOf(1), fight: 1, name: nameOf(1) }];
  const { ask, top, r } = await make({ count: 3, env, clock, counters, rows });
  await ask('rankings', RANK);
  await ask('rankings', RANK); // alice's three units: rankings + rows 0 and 1
  const failedRow = await until(async () => { const x = await ask('rankings', RANK); return x.body.rows[1].state === 'failed' && x; }, 'row 1 to fail');
  assert.equal(failedRow.body.rows[2].limit, 'member');
  await top.handle({ method: 'POST', user: 'alice' }, {}, ['retry'], new URL('http://x/retry'));
  assert.equal(r.out.body.queued, 0);
  assert.equal(r.out.body.limited, 1);
  assert.equal(r.out.body.limit, 'member');
  assert.equal(r.out.body.resumesAt, clock.t + 60 * 60 * 1000);
  const after = await ask('rankings', RANK);
  assert.equal(after.body.rows[1].state, 'waiting');
  assert.equal(after.body.rows[1].limit, 'member');
  // An officer's Retry is not limited: nothing failed any more, so ask again after a new failure.
  const heads = counters.heads;
  counters.fail = new Set();
  await top.handle({ method: 'GET', officer: true }, {}, ['rankings'], new URL(`http://x/rankings?${new URLSearchParams(RANK)}`));
  await until(async () => (await ask('rankings', RANK, { method: 'GET', officer: true })).body.progress.ready === 3, 'an officer fetches the rest');
  assert.ok(counters.heads > heads);
});

test('allowance: Race me costs several units for a member, nothing for a track already complete', async () => {
  const clock = { t: Date.now() };
  const counters = {};
  const { ask, r } = await make({ count: 2, env: { GUILD_CLOUD_TOPLOGS_MEMBER_FETCHES: '4' }, clock, counters });
  const trial = (i, user = 'alice') =>
    ask('trial', { code: codeOf(i), fight: 1, name: nameOf(i) }, { method: 'GET', user });
  const a = await trial(0);
  assert.notEqual(a.body.limit, 'member', 'the first one fits (4 units)');
  await until(async () => (await trial(0)).body.state === 'ready', 'the track');
  const b = await trial(1);
  assert.equal(b.body.state, 'queued');
  assert.equal(b.body.limit, 'member');
  assert.equal(b.body.resumesAt, clock.t + 60 * 60 * 1000);
  assert.equal((await trial(0)).body.state, 'ready', 'a finished track is free');
  const officer = await ask('trial', { code: codeOf(1), fight: 1, name: nameOf(1) }, { method: 'GET', user: 'alice', officer: true });
  assert.notEqual(officer.body.limit, 'member');
  assert.ok(r);
});

test('trial: requesting hps re-fetches amounts when cached track holds dps', async () => {
  const storage = await fsp.mkdtemp(path.join(os.tmpdir(), 'toplogs-metric-'));
  const r = respond();
  const dataTypes = [];
  const wcl = {
    configured: true,
    query: async (text) => {
      if (text.includes('masterData')) {
        return {
          reportData: {
            report: {
              fights: [{ id: 1, startTime: 0, endTime: 300000, encounterID: 3129, kill: true, phaseTransitions: [] }],
              phases: [],
              masterData: { actors: [{ id: 5, name: 'Healer', type: 'Player' }], abilities: [{ gameID: 1, name: 'Heal' }] },
            },
          },
        };
      }
      if (text.includes('hostilityType: Enemies')) {
        return { reportData: { report: { events: { data: [], nextPageTimestamp: null } } } };
      }
      if (text.includes('dataType: Healing')) {
        dataTypes.push('Healing');
        return { reportData: { report: { events: { data: [{ timestamp: 1000, type: 'heal', amount: 900 }], nextPageTimestamp: null } } } };
      }
      if (text.includes('dataType: DamageDone')) {
        dataTypes.push('DamageDone');
        return { reportData: { report: { events: { data: [{ timestamp: 1000, type: 'damage', amount: 100 }], nextPageTimestamp: null } } } };
      }
      return { reportData: { report: { events: { data: [{ timestamp: 1000, type: 'cast', abilityGameID: 1 }], nextPageTimestamp: null } } } };
    },
  };
  const top = createTopLogs({
    storage, env: {}, json: r.json, fail: r.fail, wcl, season: { zone: async () => ({ encounters: [{ id: 3129 }] }) },
    isOfficer: async () => true,
  });
  const askTrial = async (metric) => {
    await top.handle({ method: 'GET' }, {}, ['trial'], new URL(`http://x/trial?code=${codeOf(0)}&fight=1&name=Healer&metric=${metric}`));
    return { ...r.out };
  };
  try {
    const dps = await until(async () => { const x = await askTrial('dps'); return x.body.state === 'ready' && x; }, 'dps track');
    assert.equal(dps.body.track.metric, 'dps');
    assert.equal(dps.body.track.amounts.at(-1), 100);
    const hps = await until(async () => { const x = await askTrial('hps'); return x.body.state === 'ready' && x; }, 'hps track');
    assert.equal(hps.body.track.metric, 'hps');
    assert.equal(hps.body.track.amounts.at(-1), 900);
    assert.deepEqual(dataTypes, ['DamageDone', 'Healing']);
  } finally {
    top.stop();
  }
});

test('rankings: an encounterId that is not a boss of the season is a 400 and costs no Warcraft Logs query', async () => {
  const counters = {};
  const { ask } = await make({ counters });
  const unknown = await ask('rankings', { ...RANK, encounterId: 999999 });
  assert.equal(unknown.status, 400);
  assert.equal(unknown.body.error, 'Unknown boss for this season');
  assert.equal(counters.queries || 0, 0, 'no Warcraft Logs call for an unknown boss');

  const known = await ask('rankings', RANK);
  assert.equal(known.status, 200);
  assert.equal(known.body.encounterId, 3129);
});

test('rankings: a boss already cached is still served after the season changes; an uncached unknown one is refused', async () => {
  const counters = {};
  let encounters = [{ id: 3129 }];
  const { ask } = await make({ counters, zone: async () => ({ encounters }) });
  assert.equal((await ask('rankings', RANK)).status, 200, 'crawled while it was a boss of the season');
  const before = counters.rankings;

  encounters = [{ id: 4000 }]; // a new tier: 3129 is no longer this season's
  const cached = await ask('rankings', RANK);
  assert.equal(cached.status, 200, 'the cached old boss is still served');
  const unknown = await ask('rankings', { ...RANK, encounterId: 999999 });
  assert.equal(unknown.status, 400);
  assert.equal(unknown.body.error, 'Unknown boss for this season');
  const oldUncached = await ask('rankings', { ...RANK, specId: 72 });
  assert.equal(oldUncached.status, 400, 'an uncached set of a boss outside the season would query Warcraft Logs');
  assert.equal(counters.rankings, before, 'no rankings query for the cached or the refused ones');
});

test('rankings: an unavailable boss list never blocks the page', async () => {
  for (const zone of [async () => null, async () => ({ encounters: [] }), async () => { throw new Error('Warcraft Logs is down'); }]) {
    const { ask } = await make({ zone });
    const answer = await ask('rankings', { ...RANK, encounterId: 999999 });
    assert.equal(answer.status, 200, 'allowed as before when the season is unknown');
  }
});
