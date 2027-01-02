import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCollab } from './collab.mjs';
import { registerCalendarTypes } from './calendar.mjs';
import { createJournal } from './journal.mjs';
import { registerRosterTypes } from './roster.mjs';
import { createLoot, registerLootTypes } from './loot.mjs';
import { mayReplace } from './simc-record.mjs';
import { createSimQueue, raidBlock, simContent } from './simc-queue.mjs';
import { alive, character, drop, fakeGameData, fakeSimc, GAME_DATA_ENV, gearOf, pieceAnswer } from './simc-test-data.mjs';
import { until } from './test-helpers.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rf-simc-queue-'));
const set = (p, value) => ({ op: 'set', path: p, value });
const OFFICER = { discordId: '20000000001', userName: 'officer', owner: false };
const HOUR = 3600000;
// A Wednesday, no raid around it.
const NOON = Date.parse('2026-12-09T17:00:00Z');

const DROPS = {
  200: { slot: 'NECK', itemClass: 4, subclass: 0 },
  201: { slot: 'CLOAK', itemClass: 4, subclass: 1 },
};
const journal = {
  journalIdOf: () => null,
  season: { zone: async () => ({ encounters: [] }) },
  journal: {
    instance: async (id) => (id === 1320 ? { id, name: 'Test Vault', encounters: [{ id: 500, name: 'Warden' }] } : null),
    encounterLoot: async () => ({ items: Object.keys(DROPS).map((id) => ({ id: Number(id), name: `Item ${id}` })) }),
    items: async (ids) => ({ items: Object.fromEntries(ids.map((id) => [id, { name: `Item ${id}`, mainStats: [], ...DROPS[id] }])), pending: 0 }),
  },
};

const gear = () => [gearOf('MAIN_HAND', 100, { inv: 'WEAPON' }), gearOf('NECK', 101)];

const world = async ({ sims = {}, levels = { ilvl: 700 }, env = {}, config = null, journalIn = null } = {}) => {
  const storage = tmp();
  const lootJournal = journalIn ? { ...journal, journal: journalIn(storage) } : journal;
  if (Object.keys(sims).length) {
    fs.mkdirSync(path.join(storage, 'loot'));
    fs.writeFileSync(path.join(storage, 'loot', 'sims.json'), JSON.stringify({ v: 1, sims }));
  }
  const clock = { at: NOON };
  const collab = createCollab({ storage, can: async () => true, charactersOf: () => [], sweepMs: HOUR, log: () => {} });
  registerRosterTypes(collab);
  registerLootTypes(collab);
  registerCalendarTypes(collab);
  let ops = 0;
  const write = async (type, id, list) => {
    const res = {};
    ops += 1;
    await collab.handle({ method: 'POST', url: '/x', body: { opId: `queue-op-${ops}`, ops: list } }, res, [type, id, 'ops'], {
      readBody: async (req) => req.body,
      json: (r, status, body) => Object.assign(r, { status, body }),
      fail: (r, status, error) => Object.assign(r, { status, body: { error } }),
      person: OFFICER,
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
  };
  const chars = (cid, name, spec, status = 'main') => set(['chars', cid], { player: 'pteam001', name, realm: 'Area 52', class: spec === 257 ? 'PRIEST' : 'PALADIN', spec, status });
  await write('roster', 'team', [
    set(['players', 'pteam001'], { name: 'P', role: 'tank', discordId: '20000000002', note: '', order: 1 }),
    chars('haaaaaa1', 'Aaa', 66),
    chars('hbbbbbb1', 'Bbb', 66, 'alt'),
    chars('hcccccc1', 'Ccc', 257),
  ]);
  await write('loot', 'settings', [
    set(['seasons', 'smid2'], { label: 'Season 2', startAt: 1700000000000, raids: [1320] }),
    ...(levels ? [set(['simLevels', '1320'], levels)] : []),
  ]);
  if (config) await write('calendar', 'config', config);
  const events = [];
  const sent = []; // who got which event
  const online = [OFFICER.discordId];
  const hub = {
    connections: () => online.map((discordId) => ({ discordId })),
    sendTo: (id, event, data) => {
      sent.push([id, event, data]);
      return events.push([event, data]);
    },
  };
  const loot = createLoot({ storage, collab, hub, canUser: async (id) => id === OFFICER.discordId, pullDesk: () => ({ lootJournal }), now: () => clock.at, log: () => {} });

  const fake = fakeSimc();
  const armory = { sim: character(66, gear()), at: NOON, refreshed: [] };
  const profiles = {
    simOf: async () => (armory.sim ? { at: armory.at, found: true, lastLogin: armory.lastLogin, sim: armory.sim } : null),
    refreshNow: async (list) => {
      armory.refreshed.push(list.map((c) => c.name));
      await armory.onRefresh?.();
      armory.at = clock.at;
    },
  };
  const desk = { busy: null };
  const logs = [];
  const make = (more = {}) =>
    createSimQueue({
      env: { GUILD_CLOUD_SIMC_PATH: fake.path, ...env },
      loot,
      collab,
      profiles: () => profiles,
      pullDesk: () => ({ busy: () => desk.busy }),
      command: fake.command,
      now: () => clock.at,
      log: (line) => logs.push(line),
      ...more,
    });
  const queue = make();

  const who = { current: OFFICER };
  const call = async (q, method, rest, body, can = () => true, route = 'handle') => {
    const res = {};
    await q[route]({ method }, res, ...(route === 'handle' ? [rest] : []), {
      readBody: async () => body,
      json: (r, status, answer) => Object.assign(r, { status, body: answer }),
      fail: (r, status, error) => Object.assign(r, { status, body: { error } }),
      person: who.current,
      can,
    });
    return res;
  };
  const post = (cids, more = {}, q = queue) => call(q, 'POST', [], { cids, content: 'raid-myth', ...more });
  const get = async (q = queue) => (await call(q, 'GET', [])).body;
  const pull = (state, q = queue, more = {}) =>
    call(q, 'POST', [], { state, encounterId: 3000, encounterName: 'Warden', difficultyId: 16, ...more }, undefined, 'pulling');
  const run = async (q = queue) => {
    await q.tick();
    await q.idle();
  };
  const stored = async (cid = 'haaaaaa1') => (await loot.sims.simsOf([cid]))[cid]?.['raid-myth.66.st'];
  const started = async (count = 1) => {
    for (let i = 0; fake.calls().length < count; i += 1) {
      assert.ok(i < 500, `SimC did not start: ${logs.join(' | ')}`);
      // eslint-disable-next-line no-await-in-loop
      await new Promise((r) => setTimeout(r, 20));
    }
  };
  return { who, storage, clock, write, loot, fake, armory, desk, queue, make, call, post, get, pull, run, stored, started, events, sent, online, logs };
};

const pasted = (more = {}) => ({
  cid: 'haaaaaa1', key: 'raid-myth.66.st', content: 'raid-myth', specId: 66, targets: 'st', source: 'raidbots',
  simmedAt: NOON - HOUR, charIlvl: 690, items: {}, ...more,
});

test('off without a SimC path: nothing is queued or started', async () => {
  for (const env of [{ GUILD_CLOUD_SIMC_PATH: '' }, { GUILD_CLOUD_SIMC_PATH: '/no/such/simc' }]) {
    const w = await world({ env });
    assert.deepEqual((await w.post(['haaaaaa1'])).body, { available: false });
    assert.deepEqual(await w.get(), { available: false });
    await w.run();
    assert.equal(w.fake.calls().length, 0);
    assert.deepEqual((await w.pull('start')).body, {});
    assert.deepEqual(w.logs, [], 'no word of sims that wait');
  }
});

test('officers only', async () => {
  const w = await world();
  assert.equal((await w.call(w.queue, 'GET', [], null, () => false)).status, 403);
});

test('a queued sim runs, is saved like an import and only ids are sent', async () => {
  const w = await world();
  const answer = await w.post('raid');
  assert.equal(answer.body.queued.length, 1, 'mains only, the alt is not asked');
  assert.equal(answer.body.skipped[0].cid, 'hcccccc1');
  assert.match(answer.body.skipped[0].message, /QE Live/);
  await w.run();
  const record = await w.stored();
  assert.equal(record.source, 'simc');
  assert.equal(record.simcVersion, '1210-01');
  assert.equal(record.by, OFFICER.discordId);
  assert.equal(record.items['200'].pct, 2);
  assert.equal(record.items['201'].ilvl, 700);
  assert.deepEqual((await w.get()).queue, []);
  assert.ok(w.events.some(([e]) => e === 'lootSims'));
  assert.ok(w.events.filter(([e]) => e === 'lootSimQueue').every(([, d]) => Object.keys(d).join() === 'cid'));
  assert.match(w.fake.calls()[0].input, /^threads=\d+$/m);
});

test('a pull start kills the sim, which waits first in line and runs again after', async () => {
  const w = await world();
  w.fake.mode({ hang: true });
  await w.post(['haaaaaa1']);
  await w.queue.tick();
  await w.started();
  await w.post(['hbbbbbb1']);
  await w.pull('start');
  await w.queue.idle();
  assert.ok(!alive(w.fake.calls()[0].pid), 'killed');
  let state = await w.get();
  assert.equal(state.running, null);
  assert.deepEqual(state.queue.map((j) => j.cid), ['haaaaaa1', 'hbbbbbb1']);
  assert.deepEqual(state.blocked, { kind: 'pull', why: 'A pull is running (Warden)', until: NOON + 1200000 });
  assert.deepEqual(state.failed, []);

  await w.run();
  assert.equal(w.fake.calls().length, 1, 'nothing starts during a pull');
  w.desk.busy = 'Waiting for a pull log';
  await w.pull('end');
  await w.run();
  assert.equal(w.fake.calls().length, 1);
  assert.deepEqual((await w.get()).blocked, { kind: 'busy', why: 'Waiting for a pull log', until: null });
  w.desk.busy = null;
  w.fake.mode({});
  await w.run();
  assert.ok(await w.stored());

  // No end signal: twenty minutes and it goes on.
  await w.pull('start');
  w.clock.at += 1199999;
  assert.ok((await w.get()).blocked);
  w.clock.at += 1;
  assert.equal((await w.get()).blocked, null);
});

test('a pull start stops the running sim, also with SimC gone from its path', async () => {
  const w = await world();
  w.fake.mode({ hang: true });
  await w.post(['haaaaaa1']);
  await w.queue.tick();
  await w.started();
  const { pid } = w.fake.calls()[0];
  fs.rmSync(w.fake.path);
  await w.pull('start');
  await until(() => !alive(pid), 'the sim to be killed', 5000).finally(() => w.queue.close());
});

test('the queue survives a restart, and closing leaves no process', async () => {
  const w = await world();
  w.fake.mode({ hang: true });
  await w.post(['haaaaaa1']);
  await w.queue.tick();
  await w.started();
  await w.queue.close();
  assert.ok(!alive(w.fake.calls()[0].pid));
  w.fake.mode({});
  const again = w.make();
  assert.equal((await again.tick(), await again.idle(), await w.stored())?.source, 'simc');
});

test('flush before an update stops the sim and holds the queue', async () => {
  const w = await world();
  w.fake.mode({ hang: true });
  await w.post(['haaaaaa1']);
  await w.queue.tick();
  await w.started();
  await w.queue.flush();
  assert.ok(!alive(w.fake.calls()[0].pid));
  await w.run();
  assert.equal(w.fake.calls().length, 1);
  const saved = JSON.parse(fs.readFileSync(path.join(w.storage, 'loot', 'simc-queue.json'), 'utf8'));
  assert.equal(saved.jobs.length, 1);
});

test('delete takes a job out and stops it', async () => {
  const w = await world();
  w.fake.mode({ hang: true });
  const [id] = (await w.post(['haaaaaa1'])).body.queued;
  await w.queue.tick();
  await w.started();
  assert.equal((await w.get()).running.id, id);
  assert.deepEqual((await w.call(w.queue, 'DELETE', [id])).body, { deleted: true });
  await w.queue.idle();
  assert.ok(!alive(w.fake.calls()[0].pid));
  assert.deepEqual((await w.get()).queue, []);
});

test('a person before the weekly run, and the same job joins', async () => {
  const w = await world();
  w.desk.busy = 'Waiting for a pull log';
  await w.write('loot', 'settings', [set(['sims', 'weekly'], true)]);
  await w.run();
  w.clock.at = Date.parse('2026-12-15T17:00:00Z'); // Tuesday, reset + 2 h
  w.armory.at = w.clock.at;
  await w.run();
  assert.deepEqual((await w.get()).queue.map((j) => [j.cid, j.reason]), [['haaaaaa1', 'weekly']]);
  await w.post(['hbbbbbb1']);
  const joined = (await w.post(['hbbbbbb1'])).body.queued;
  assert.equal((await w.get()).queue.length, 2);
  assert.equal(joined.length, 1);
  w.desk.busy = null;
  await w.run();
  assert.ok(await w.stored('hbbbbbb1'));
  assert.equal(await w.stored(), undefined);
});

test('the weekly run is off until set, and leaves unchanged gear alone', async () => {
  const w = await world();
  w.clock.at = Date.parse('2026-12-15T17:00:00Z');
  w.armory.at = w.clock.at;
  await w.run();
  assert.equal(w.fake.calls().length, 0, 'off by default');
  await w.write('loot', 'settings', [set(['sims', 'weekly'], true)]);
  await w.run();
  assert.equal(w.fake.calls().length, 0, "switched on: not this week's");
  w.clock.at += 7 * 24 * HOUR;
  w.armory.at = w.clock.at;
  await w.run();
  await w.run();
  assert.equal((await w.stored()).byName, 'Weekly run');
  const runs = w.fake.calls().length;

  w.clock.at += 7 * 24 * HOUR;
  w.armory.at = w.clock.at;
  await w.run();
  await w.run();
  assert.equal(w.fake.calls().length, runs, 'same gear, no new run');

  w.clock.at += 7 * 24 * HOUR;
  w.armory.at = w.clock.at;
  w.armory.sim = character(66, [...gear(), gearOf('FEET', 102, { ilvl: 704 })]);
  await w.run();
  await w.run();
  assert.ok(w.fake.calls().length > runs);
});

test('who may replace which record', () => {
  const t = 1000;
  // A main hand and a neck at 690: 690 worn.
  const worn = (more = {}) => ({ specId: 66, class: 'PALADIN', gear: gear(), lastLogin: t + 1, since: t + 1, ...more });
  const person = { reason: 'person', askedAt: t };
  const weekly = { reason: 'weekly', askedAt: t };
  const old = (charIlvl, more = {}) => ({ source: 'raidbots', charIlvl, simmedAt: t, importedAt: t - 1, ...more });
  const table = [
    [undefined, weekly, worn(), true],
    [{ source: 'simc', charIlvl: 690 }, weekly, worn(), true],
    [{ source: 'simc', charIlvl: 690 }, person, worn(), true],
    [old(690), weekly, worn(), false],
    [old(680), weekly, worn(), true],
    [old(680, { source: 'qelive' }), weekly, worn(), true],
    [old(680), weekly, worn({ lastLogin: t - 1 }), false],
    [old(680), weekly, worn({ lastLogin: null }), false],
    [old(680), weekly, worn({ since: t - 1 }), false],
    [old(null), weekly, worn(), false],
    [old(680, { importedAt: t + 1 }), weekly, worn(), false],
    [old(680), person, worn(), false],
    [old(680), { ...person, replace: true }, worn(), true],
    [old(680, { importedAt: t + 1 }), { ...person, replace: true }, worn(), false],
  ];
  for (const [existing, rule, character, expected] of table) {
    assert.equal(mayReplace(existing, rule, character), expected, JSON.stringify([existing, rule, character.lastLogin, character.since]));
  }
});

test('a sim pasted after ours was asked for is kept, also with replace', async () => {
  const w = await world({ sims: { haaaaaa1: { 'raid-myth.66.st': pasted() } } });
  w.desk.busy = 'x';
  await w.post(['haaaaaa1'], { replace: true });
  w.clock.at += 60000;
  // The raider pastes a newer one while ours waits.
  await w.loot.sims.saveOwn(pasted({ reportId: 'newer', importedAt: w.clock.at }), () => true);
  w.desk.busy = null;
  await w.run();
  assert.equal((await w.stored()).reportId, 'newer');
  assert.match((await w.get()).failed[0].message, /Kept the pasted sim/);
  assert.equal(w.fake.calls().length, 0, 'nothing ran for it');
});

test('saving checks what is stored by then', async () => {
  const w = await world();
  w.fake.mode({ hold: true });
  await w.post(['haaaaaa1']);
  await w.queue.tick();
  await w.started();
  await w.loot.sims.saveOwn(pasted({ importedAt: NOON + 1 }), () => true);
  w.fake.mode({});
  await w.queue.idle();
  assert.ok(w.fake.calls().length > 0);
  assert.equal((await w.stored()).source, 'raidbots');
});

test('the weekly run keeps a sim pasted after the gear the armory shows', async () => {
  const at = Date.parse('2026-12-15T16:45:00Z');
  const w = await world({ sims: { haaaaaa1: { 'raid-myth.66.st': pasted({ charIlvl: 695, simmedAt: at }) } } });
  await w.write('loot', 'settings', [set(['sims', 'weekly'], true)]);
  w.armory.lastLogin = at - HOUR;
  w.armory.sim = { ...w.armory.sim, since: at - HOUR };
  const week = async () => {
    w.clock.at = w.clock.at < at ? at + 15 * 60000 : w.clock.at + 7 * 24 * HOUR;
    w.armory.at = w.clock.at;
    await w.run();
    await w.run();
  };
  await w.run();
  await week();
  assert.equal((await w.stored()).source, 'raidbots');
  w.armory.lastLogin = w.clock.at;
  w.armory.sim = { ...w.armory.sim, since: w.clock.at };
  await week();
  assert.equal((await w.stored()).source, 'simc');
});

test('a person who joins a running weekly job counts', async () => {
  const w = await world({ sims: { haaaaaa1: { 'raid-myth.66.st': pasted({ charIlvl: 600 }) } } });
  await w.write('loot', 'settings', [set(['sims', 'weekly'], true)]);
  await w.run();
  w.clock.at = Date.parse('2026-12-15T17:00:00Z');
  w.armory.at = w.clock.at;
  w.armory.lastLogin = w.clock.at;
  w.armory.sim = { ...w.armory.sim, since: w.clock.at };
  w.fake.mode({ hang: true });
  await w.queue.tick();
  await w.started();
  await w.post(['haaaaaa1'], { replace: true });
  // Without the person, gear the armory has had all along would keep the paste.
  w.armory.lastLogin = null;
  await w.pull('start');
  await w.queue.idle();
  w.fake.mode({});
  await w.pull('end');
  await w.run();
  const record = await w.stored();
  assert.deepEqual([record.source, record.by], ['simc', OFFICER.discordId]);
});

test('a pasted sim stays unless the officer says replace', async () => {
  const w = await world({ sims: { haaaaaa1: { 'raid-myth.66.st': pasted() } } });
  const kept = await w.post(['haaaaaa1']);
  assert.deepEqual(kept.body.kept, ['haaaaaa1']);
  assert.deepEqual(kept.body.queued, []);
  await w.post(['haaaaaa1'], { replace: true });
  await w.run();
  assert.equal((await w.stored()).source, 'simc');
});

test('a failure keeps the old sim and says why in one sentence', async () => {
  const w = await world({ sims: { haaaaaa1: { 'raid-myth.66.st': pasted() } } });
  w.fake.mode({ crash: true });
  await w.post(['haaaaaa1'], { replace: true });
  await w.run();
  assert.equal((await w.stored()).source, 'raidbots');
  const [failed] = (await w.get()).failed;
  assert.equal(failed.cid, 'haaaaaa1');
  assert.equal(failed.message, "The sim didn't finish, so nothing changed. The server log says why.");
  assert.match(w.logs.join('\n'), /Something broke/);
});

test('the time limit ends a job', async () => {
  const w = await world();
  w.fake.mode({ hang: true });
  const q = w.make({ timeoutMs: 100, now: Date.now });
  w.armory.at = Date.now();
  await w.post(['haaaaaa1'], {}, q);
  await q.tick();
  await q.idle();
  assert.equal((await w.get(q)).failed.length, 1);
  assert.deepEqual((await w.get(q)).queue, []);
});

test('an armory answer over an hour old is fetched again first', async () => {
  const w = await world();
  w.armory.at = NOON - 2 * HOUR;
  await w.post(['haaaaaa1']);
  await w.run();
  assert.deepEqual(w.armory.refreshed, [['Aaa']]);
  assert.ok(await w.stored());

  w.armory.sim = null;
  await w.post(['haaaaaa1']);
  for (const wait of [0, 60000, 300000, 900000]) {
    w.clock.at += wait;
    await w.run();
  }
  assert.match((await w.get()).failed[0].message, /armory/);
});

test('item levels: typed for the boss, then pasted sims, then the raid, else one sentence', async () => {
  const table = {
    raids: [{ id: 1320, name: 'Test Vault', bosses: [{ journalId: 500, name: 'Warden' }, { journalId: 501, name: 'Sentinel' }] }],
  };
  const item = (ilvl, more = {}) => ({ instanceId: 1320, journalEncounterId: 500, ilvl, slot: 'neck', ...more });
  const sims = {
    haaaaaa1: { a: pasted({ simmedAt: 2, items: { 1: item(710), 2: item(710), 3: item(720), 9001: item(710, { slot: 'head', catalyst: { source: '5' } }) } }) },
    hbbbbbb1: { a: pasted({ simmedAt: 1, items: { 1: item(600) } }) },
  };
  const got = simContent({ table, sims, settings: { simLevels: { 1320: { bosses: { 501: 730 } } } }, content: 'raid-myth' });
  assert.deepEqual(got.content.bossIlvl, { 500: 710, 501: 730 });
  assert.deepEqual(got.content.tierSets, { PALADIN: { HEAD: 9001 } });
  assert.equal(got.error, null);
  const levels = (set) => simContent({ table, sims, settings: { simLevels: { 1320: set } }, content: 'raid-myth' }).content.bossIlvl;
  assert.deepEqual(levels({ ilvl: 700, bosses: { 500: 723 } }), { 500: 723, 501: 700 });
  assert.deepEqual(levels({ ilvl: 700 }), { 500: 710, 501: 700 });

  const part = simContent({ table, sims, settings: {}, content: 'raid-myth' });
  assert.deepEqual(part.table.raids[0].bosses.map((b) => b.journalId), [500]);
  assert.match(part.warnings[0], /Sentinel/);

  const w = await world({ levels: null });
  const refused = await w.post(['haaaaaa1']);
  assert.equal(refused.status, 400);
  assert.match(refused.body.error, /No Mythic item level for Test Vault\. Set it in Loot settings, or paste a Raidbots sim/);
});

const nights = (schedule, more = {}) => ({
  tz: 'America/New_York',
  schedules: { sraid01: { days: [0, 1, 2, 3, 4, 5, 6], start: '20:00', end: '23:00', difficultyId: 16, title: '', from: '2026-01-01', until: null, ...schedule } },
  extra: {},
  cancelled: {},
  marks: {},
  ...more,
});
const at = (iso) => Date.parse(iso);

test('raid hours: an hour each side, across DST, midnight and cancelled nights', () => {
  const config = nights({});
  // Summer: 20:00 New York is 00:00 UTC.
  assert.equal(raidBlock(config, at('2026-10-31T22:59:00Z')), null);
  assert.equal(raidBlock(config, at('2026-10-31T23:00:00Z')).until, at('2026-11-01T04:00:00Z'));
  // Winter, the day the clocks went back: 20:00 is 01:00 UTC.
  assert.equal(raidBlock(config, at('2026-11-01T23:30:00Z')), null);
  assert.equal(raidBlock(config, at('2026-11-02T00:00:00Z')).until, at('2026-11-02T05:00:00Z'));

  const late = nights({ start: '23:00', end: '02:00' });
  assert.equal(raidBlock(late, at('2026-12-10T07:30:00Z')).until, at('2026-12-10T08:00:00Z'));
  assert.equal(raidBlock(late, at('2026-12-10T08:00:01Z')), null);

  const off = nights({}, { cancelled: { '2026-12-09-sraid01': { by: '20000000001', at: 1 } } });
  assert.equal(raidBlock(off, at('2026-12-10T02:00:00Z')), null);
  assert.ok(raidBlock(config, at('2026-12-10T02:00:00Z')));
});

test('nothing starts in raid hours', async () => {
  const w = await world();
  w.queue.close();
  const q = w.make({
    collab: { peek: async (type) => (type === 'calendar' ? { data: nights({ start: '12:30', end: '15:00' }) } : null) },
  });
  await w.post(['haaaaaa1'], {}, q);
  await q.tick();
  await q.idle();
  assert.equal(w.fake.calls().length, 0);
  assert.equal((await w.get(q)).blocked.why, 'Sims wait until raid is over');
  assert.equal((await w.get(q)).blocked.kind, 'raid');
});

test('the weekly setting and item levels are officer settings', async () => {
  const w = await world();
  const settings = await w.loot.context.settings();
  assert.equal(settings.simWeekly, false);
  assert.deepEqual(settings.simLevels, { 1320: { ilvl: 700 } });
  await assert.rejects(w.write('loot', 'settings', [set(['simLevels', '1320'], { ilvl: 'high' })]));
});

test('a calendar that cannot be read blocks: it is not an empty one', async () => {
  const w = await world({ config: [set(['schedules', 'sraid01'], nights({ start: '12:30', end: '15:00' }).schedules.sraid01)] });
  await new Promise((r) => setTimeout(r, 1500));
  const file = path.join(w.storage, 'docs', 'calendar', 'config.json');
  fs.rmSync(path.dirname(file), { recursive: true, force: true });
  fs.mkdirSync(file, { recursive: true });
  const logs = [];
  const collab = createCollab({ storage: w.storage, can: async () => true, charactersOf: () => [], sweepMs: HOUR, log: (line) => logs.push(line) });
  registerCalendarTypes(collab);
  const q = w.make({ collab });
  await w.post(['haaaaaa1'], {}, q);
  await q.tick();
  await q.idle();
  assert.equal(w.fake.calls().length, 0);
  const { blocked } = await w.get(q);
  assert.deepEqual([blocked.kind, blocked.why], ['calendar', "The raid calendar can't be read"]);
  await q.tick();
  assert.equal(logs.filter((l) => String(l).includes('Could not read calendar')).length, 1);
  assert.deepEqual(w.logs.filter((l) => /calendar/i.test(l)), []);
});

test('raid time stops a running sim, also when the program has gone missing', async () => {
  const w = await world();
  let config = null;
  const q = w.make({ collab: { peek: async () => ({ data: config }) } });
  w.fake.mode({ hang: true });
  await w.post(['haaaaaa1'], {}, q);
  await q.tick();
  await w.started();
  fs.renameSync(w.fake.path, `${w.fake.path}.old`);
  config = nights({ start: '12:30', end: '15:00' });
  await q.tick();
  await q.idle();
  assert.ok(!alive(w.fake.calls()[0].pid));
});

test('only the member who started a pull ends it, LFR never counts, and the log names them once', async () => {
  const w = await world();
  await w.pull('start', w.queue, { difficultyId: 17 });
  assert.equal((await w.get()).blocked, null);
  await w.pull('start');
  w.who.current = { discordId: '20000000007', userName: 'pug' };
  await w.pull('start');
  await w.pull('end');
  assert.ok((await w.get()).blocked, "another member's end lifts nothing of ours");
  w.who.current = OFFICER;
  await w.pull('end');
  assert.equal((await w.get()).blocked, null);
  assert.equal(w.logs.filter((l) => l.includes('officer reported a pull of Warden')).length, 1);
  assert.ok(!w.logs.some((l) => l.includes('pug')));
});

test('three starts with no claimed pull and the member stops counting until one is claimed', async () => {
  const w = await world();
  const startEnd = async () => {
    await w.pull('start');
    const blocked = Boolean((await w.get()).blocked);
    await w.pull('end');
    return blocked;
  };
  assert.deepEqual([await startEnd(), await startEnd(), await startEnd(), await startEnd()], [true, true, true, false]);
  w.queue.claimed(OFFICER.discordId);
  assert.equal(await startEnd(), true);
});

test('a pull keeps the finished stages: the sim goes on where it was', async () => {
  const w = await world();
  // The second stage hangs the first time.
  const q = w.make({ log: () => {} });
  w.fake.mode({ hangStage: '0.2' });
  await w.post(['haaaaaa1'], {}, q);
  await q.tick();
  await w.started(2);
  await w.pull('start', q);
  await q.idle();
  w.fake.mode({});
  await w.pull('end', q);
  await q.tick();
  await q.idle();
  const stages = w.fake.calls().map((c) => /target_error=(\S+)/.exec(c.input)[1]);
  assert.deepEqual(stages, ['1', '0.2', '0.2', '0.1']);
  assert.ok(await w.stored());
});

test('an armory that does not answer is tried again with longer waits, three times', async () => {
  const w = await world();
  w.armory.sim = null;
  await w.post(['haaaaaa1']);
  for (const [wait, tries] of [[0, 1], [60000, 2], [300000, 3]]) {
    w.clock.at += wait - 1;
    await w.run();
    w.clock.at += 1;
    await w.run();
    assert.equal((await w.get()).queue.length, 1, `try ${tries}`);
    assert.equal(w.armory.refreshed.length, tries * 2);
  }
  w.clock.at += 900000;
  await w.run();
  const state = await w.get();
  assert.equal(state.queue.length, 0);
  assert.match(state.failed[0].message, /armory/);
});

test('a queue file of the wrong shape is set aside and the queue starts empty', async () => {
  for (const body of ['{"v":1,"jobs":null}', '{"v":1,"jobs":[null]}', '{"v":9}', '{"v":1,"jo']) {
    const w = await world();
    fs.mkdirSync(path.join(w.storage, 'loot'), { recursive: true });
    fs.writeFileSync(path.join(w.storage, 'loot', 'simc-queue.json'), body);
    assert.deepEqual((await w.get()).queue, [], body);
    assert.equal((await w.post(['haaaaaa1'])).body.queued.length, 1);
    await w.queue.idle();
    const aside = fs.readdirSync(path.join(w.storage, 'loot')).find((f) => f.startsWith('simc-queue.json.damaged-'));
    assert.equal(fs.readFileSync(path.join(w.storage, 'loot', aside), 'utf8'), body);
    assert.match(w.logs.join(), /queue starts empty/);
  }
});

test('a failed entry can be dismissed, and all waiting jobs taken out', async () => {
  const w = await world();
  w.fake.mode({ crash: true });
  await w.post(['haaaaaa1']);
  await w.run();
  const [failed] = (await w.get()).failed;
  assert.deepEqual((await w.call(w.queue, 'DELETE', [failed.id])).body, { deleted: true });
  assert.deepEqual((await w.get()).failed, []);

  w.fake.mode({ hang: true });
  await w.post(['haaaaaa1']);
  await w.queue.tick();
  await w.started(2);
  await w.post(['hbbbbbb1']);
  assert.deepEqual((await w.call(w.queue, 'DELETE', [])).body, { deleted: 1 });
  const state = await w.get();
  assert.equal(state.running.cid, 'haaaaaa1');
  assert.deepEqual(state.queue, []);
  await w.queue.close();
});

test('starting clears run folders left behind', async () => {
  const w = await world();
  const root = tmp();
  fs.mkdirSync(path.join(root, 'rf-simc-run-old'));
  fs.writeFileSync(path.join(root, 'rf-simc-run-old', 'in.simc'), 'x');
  fs.mkdirSync(path.join(root, 'someone-else'));
  const q = w.make({ tmpRoot: root, tickMs: HOUR });
  q.start();
  for (let i = 0; fs.readdirSync(root).length > 1 && i < 100; i += 1) await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(fs.readdirSync(root), ['someone-else']);
  await q.close();
});

/** A weekly run switched on the week before, at its Tuesday; the paste is one only newer gear replaces. */
const weeklyDue = async (more = {}) => {
  const w = await world({ sims: { haaaaaa1: { 'raid-myth.66.st': pasted({ charIlvl: 600 }) } } });
  await w.write('loot', 'settings', [set(['sims', 'weekly'], true)]);
  await w.run();
  w.clock.at = Date.parse('2026-12-15T17:00:00Z');
  Object.assign(w.armory, { at: w.clock.at, ...more });
  return w;
};

test('a person who joins while the weekly job runs straight through owns the sim', async () => {
  const w = await weeklyDue();
  w.armory.lastLogin = w.clock.at;
  w.armory.sim = { ...w.armory.sim, since: w.clock.at };
  w.fake.mode({ hold: true });
  await w.queue.tick();
  await w.started();
  await w.post(['haaaaaa1'], { replace: true });
  w.fake.mode({});
  await w.queue.idle();
  const record = await w.stored();
  assert.deepEqual([record.source, record.by], ['simc', OFFICER.discordId]);
});

test('a person who joins before the weekly job would skip gets their sim', async () => {
  const w = await weeklyDue();
  w.armory.at -= 2 * HOUR;
  w.armory.onRefresh = async () => {
    w.armory.onRefresh = null;
    await w.post(['haaaaaa1'], { replace: true });
  };
  await w.run();
  assert.equal((await w.stored()).source, 'simc');
});

test('asking again with Replace covers a sim pasted since the first ask', async () => {
  const w = await world({ sims: { haaaaaa1: { 'raid-myth.66.st': pasted() } } });
  w.desk.busy = 'x';
  await w.post(['haaaaaa1'], { replace: true });
  w.clock.at += 60000;
  await w.loot.sims.saveOwn(pasted({ reportId: 'newer', importedAt: w.clock.at }), () => true);
  w.clock.at += 60000;
  w.armory.at = w.clock.at;
  await w.post(['haaaaaa1'], { replace: true });
  await w.queue.tick(); // the one that still saw the desk busy
  w.desk.busy = null;
  await w.run();
  assert.equal((await w.stored()).source, 'simc');
});

test('gear that changed while a pull held the sim starts the stages over', async () => {
  const w = await world();
  w.fake.mode({ hangStage: '0.2' });
  await w.post(['haaaaaa1']);
  await w.queue.tick();
  await w.started(2);
  await w.pull('start');
  await w.queue.idle();
  w.armory.sim = character(66, [gearOf('MAIN_HAND', 100, { inv: 'WEAPON', ilvl: 704 }), gearOf('NECK', 101)]);
  w.fake.mode({});
  await w.pull('end');
  await w.run();
  const stages = w.fake.calls().map((c) => /target_error=(\S+)/.exec(c.input)[1]);
  assert.deepEqual(stages, ['1', '0.2', '1', '0.2', '0.1']);
});

test('switching the weekly run on starts nothing on the next ticks of that week', async () => {
  const w = await world();
  await w.write('loot', 'settings', [set(['sims', 'weekly'], true)]);
  await w.run();
  await w.run();
  assert.equal(w.fake.calls().length, 0);
  assert.deepEqual((await w.get()).queue, []);
});

test('a person asking again does not wait for the armory retry', async () => {
  const w = await world();
  const { sim } = w.armory;
  w.armory.sim = null;
  await w.post(['haaaaaa1']);
  await w.run();
  w.clock.at += 60000;
  await w.run(); // the next try is five minutes away
  w.armory.sim = sim;
  w.armory.at = w.clock.at;
  await w.post(['haaaaaa1']);
  await w.queue.idle();
  assert.ok(await w.stored());
});

test('a damaged queue file comes back from its backup', async () => {
  const w = await world();
  const dir = path.join(w.storage, 'loot');
  fs.mkdirSync(path.join(dir, 'backups'), { recursive: true });
  const job = { id: 'jabcdef12', cid: 'haaaaaa1', content: 'raid-myth', specId: 66, targets: 1, reason: 'person', at: NOON };
  fs.writeFileSync(path.join(dir, 'backups', 'simc-queue.2026-12-09T16-00-00.json'), JSON.stringify({ v: 1, jobs: [job] }));
  fs.writeFileSync(path.join(dir, 'simc-queue.json'), '{"v":1,"jo');
  w.desk.busy = 'x';
  assert.deepEqual((await w.get()).queue.map((j) => j.cid), ['haaaaaa1']);
});

// ---- Tier pieces from Blizzard (tier-sets.mjs) ---------------------------------------

/** Blizzard with one raid: its boss drops a helm token for paladins (300) and a plate chest (301). */
const blizzard = () => {
  const api = fakeGameData();
  api.answers.set('/data/wow/journal-instance/1320', { id: 1320, name: 'Test Vault', encounters: [{ id: 500, name: 'Warden' }] });
  api.answers.set('/data/wow/journal-encounter/500', {
    id: 500, name: 'Warden', instance: { id: 1320, name: 'Test Vault' }, items: [300, 301].map((id) => ({ id, item: { id, name: `Item ${id}` } })),
  });
  const token = pieceAnswer(300, '', [2], 0, 15);
  token.preview_item.spells = [{ spell: { id: 1 }, description: 'Use: Create a soulbound set helm item appropriate for your class.' }];
  api.item(token);
  const chest = pieceAnswer(301, 'CHEST', null, 4);
  chest.preview_item.stats = [{ type: { type: 'STRENGTH' } }];
  api.item(chest);
  return { api, journalIn: (storage) => createJournal({ storage, env: GAME_DATA_ENV, fetchImpl: (url) => api.fetchImpl(url) }) };
};

test("a token and a catalyst version are simmed with only Blizzard's data", async () => {
  const { api, journalIn } = blizzard();
  api.season(2055);
  const w = await world({ journalIn });
  await w.post(['haaaaaa1']);
  await w.run();
  const [{ input }] = w.fake.calls();
  // The paladin's is set 2062.
  assert.match(input, /"1320\/500\/raid-myth\/206201\/700\/0\/head\/\/\/\/"=head=,id=206201,ilevel=700$/m);
  assert.match(input, /"1320\/500\/raid-myth\/301\/700\/0\/chest\/\/\/\/301"=chest=,id=206203,redirected_base_stats=301,ilevel=700$/m);
  const record = await w.stored();
  assert.equal(record.items['206201'].pct, 2);
  assert.deepEqual([record.items['301'].pct, record.items['301'].catalyst.source], [2, '301']);
  assert.doesNotMatch(record.warnings.join(), /not simmed|not known/i);
  // Officers see it on the token's row.
  const seen = {};
  const answer = (r, status, body) => Object.assign(r, { status, body });
  await w.loot.handle({ method: 'GET' }, seen, ['overview'], { json: answer, fail: answer, can: async () => true });
  const row = seen.body.bosses[0].items.find((item) => item.id === 300);
  assert.deepEqual(row.entries.map((e) => [e.cid, e.gains['raid-myth']]), [['haaaaaa1', { gain: 20, pct: 2, ilvl: 700 }]]);

  // The next sim asks Blizzard for nothing.
  const asked = api.calls.length;
  await w.post(['hbbbbbb1']);
  await w.run();
  assert.ok(await w.stored('hbbbbbb1'));
  assert.equal(api.calls.length, asked);
});

test('a look-up that fails, or finds nothing, leaves the rest of the sim as it was', async () => {
  for (const status of [403, 404]) {
    const { api, journalIn } = blizzard();
    const { fetchImpl } = api;
    api.fetchImpl = async (url) => (String(url).includes('/item-set/') ? { ok: false, status, json: async () => ({}) } : fetchImpl(url));
    const w = await world({ journalIn });
    await w.post(['haaaaaa1']);
    await w.run();
    const record = await w.stored();
    assert.deepEqual(Object.keys(record.items), ['301']);
    assert.match(record.warnings.join(), /tier piece this token gives is not known: Item 300/);
    assert.deepEqual((await w.get()).failed, []);
  }
});

test('a pull during the look-up stops the sim at once, and it runs after', { timeout: 30000 }, async () => {
  const { api, journalIn } = blizzard();
  api.season(2055);
  const w = await world({ journalIn });
  await w.loot.table();
  let release;
  api.hold = new Promise((resolve) => (release = resolve));
  const asked = api.calls.length;
  await w.post(['haaaaaa1']);
  await w.queue.tick();
  for (let i = 0; api.calls.length === asked; i += 1) {
    assert.ok(i < 500, 'the look-up did not start');
    await new Promise((r) => setTimeout(r, 20));
  }
  await w.pull('start');
  await w.queue.idle();
  assert.equal((await w.get()).running, null);
  assert.equal(w.fake.calls().length, 0);
  release();
  await w.pull('end');
  await w.run();
  assert.ok((await w.stored()).items['206201']);
});

test("tier pieces: Blizzard's first, then pasted sims of this season's raid", () => {
  const boss = (journalId) => ({ journalId, name: `Boss ${journalId}` });
  const table = { raids: [{ id: 1327, name: 'New', bosses: [boss(600)] }, { id: 1320, name: 'Old', bosses: [boss(500)] }] };
  const row = (slot, more = {}) => ({ instanceId: 1327, journalEncounterId: 600, ilvl: 710, slot, catalyst: { source: '5' }, ...more });
  const sims = {
    haaaaaa1: {
      a: pasted({
        items: {
          8001: row('head'),
          8002: row('shoulder'),
          // Last season's raid, still in the list.
          7003: row('chest', { instanceId: 1320, journalEncounterId: 500 }),
          // The drop's own id is not a piece.
          6004: row('hands', { catalyst: { source: '6004' } }),
        },
      }),
    },
    hbbbbbb1: { a: pasted({ old: true, items: { 7005: row('legs') } }) },
  };
  const known = { PALADIN: { HEAD: 9001 }, MAGE: { HEAD: 9101 } };
  const tierSets = (more) => simContent({ table, sims, settings: {}, content: 'raid-myth', ...more }).content.tierSets;
  assert.deepEqual(tierSets({ known }), { PALADIN: { HEAD: 9001, SHOULDER: 8002 }, MAGE: { HEAD: 9101 } });
  assert.deepEqual(known, { PALADIN: { HEAD: 9001 }, MAGE: { HEAD: 9101 } }, 'left as it was');
  assert.deepEqual(tierSets(), { PALADIN: { HEAD: 8001, SHOULDER: 8002 } });
  const both = { ...table, raids: [...table.raids, { id: 1327, name: 'The Worldcore', bosses: [] }] };
  assert.deepEqual(simContent({ table: both, sims, settings: {}, content: 'raid-myth' }).content.pastRaids, [1317, 1320, 1324]);
});

test('the weekly run sims the same gear again when there is something new to sim: tier pieces, a raid', async () => {
  const { api, journalIn } = blizzard();
  api.answers.set('/data/wow/journal-instance/1327', { id: 1327, name: 'New Vault', encounters: [{ id: 600, name: 'Keeper' }] });
  api.answers.set('/data/wow/journal-encounter/600', { id: 600, name: 'Keeper', items: [{ id: 1, item: { id: 300, name: 'Item 300' } }] });
  const w = await world({ journalIn });
  const week = async () => {
    w.clock.at += 7 * 24 * HOUR;
    w.armory.at = w.clock.at;
    await w.run();
    await w.run();
    const record = await w.stored();
    return [w.fake.calls().length, Object.keys(record?.items ?? {})];
  };
  w.clock.at = Date.parse('2026-12-08T17:00:00Z');
  await w.write('loot', 'settings', [set(['sims', 'weekly'], true), set(['simLevels', '1327'], { ilvl: 730 })]);
  await w.run();
  const [first, without] = await week();
  assert.deepEqual(without, ['301']);
  assert.equal((await week())[0], first, 'nothing new, no new run');

  api.season(2055);
  const [second, withToken] = await week();
  assert.ok(second > first);
  assert.deepEqual(withToken, ['301', '206201']);
  assert.equal((await week())[0], second);

  api.season(2116);
  await w.write('loot', 'settings', [set(['seasons', 'smid3'], { label: 'Season 3', startAt: w.clock.at + 1, raids: [1327] })]);
  assert.deepEqual((await week())[1], ['212301']);
});

// ---- Sims for raiders, Heroic, more targets -------------------------------------------

const RAIDER = { discordId: '20000000002', userName: 'raider', owner: false };
const OTHER = { discordId: '20000000003', userName: 'other', owner: false };
const viewOnly = (key) => key === 'lootView';

/**
 * raidWorld(): the raider's card has haaaaaa1 and hbbbbbb1, another member's
 * has hdddddd1. Raiders may sim, and both difficulties have item levels.
 */
const raidWorld = async ({ on = true, ...more } = {}) => {
  const w = await world(more);
  await w.write('roster', 'team', [
    set(['players', 'pteam002'], { name: 'O', role: 'tank', discordId: OTHER.discordId, note: '', order: 2 }),
    set(['chars', 'hdddddd1'], { player: 'pteam002', name: 'Ddd', realm: 'Area 52', class: 'PALADIN', spec: 66, status: 'alt' }),
  ]);
  await w.write('loot', 'settings', [set(['sims', 'raiders'], on), set(['simLevelsHeroic', '1320'], { ilvl: 690 })]);
  const as = async (person, method, rest = [], body = null, can = viewOnly) => {
    w.who.current = person;
    const answer = w.call(w.queue, method, rest, body, can);
    w.who.current = OFFICER;
    return answer;
  };
  const ask = (cids, extra = {}, person = RAIDER) => as(person, 'POST', [], { cids, content: 'raid-myth', ...extra });
  const see = async (person = RAIDER) => (await as(person, 'GET')).body;
  // The file is written a second after a change; flush writes it now.
  const saved = async () => {
    await w.queue.flush();
    return JSON.parse(fs.readFileSync(path.join(w.storage, 'loot', 'simc-queue.json'), 'utf8'));
  };
  const sims = async (cid = 'haaaaaa1') => (await w.loot.sims.simsOf([cid]))[cid] ?? {};
  return { ...w, as, ask, see, saved, sims };
};

test('switched off, a raider sees nothing and changes nothing', async () => {
  const w = await raidWorld({ on: false });
  w.desk.busy = 'x';
  const [id] = (await w.post(['haaaaaa1'])).body.queued;
  assert.deepEqual(await w.see(), { v: 2, available: false, own: true });
  for (const answer of [await w.ask(['haaaaaa1']), await w.as(RAIDER, 'DELETE', [id])]) {
    assert.deepEqual([answer.status, answer.body.error], [403, 'Only officers can sim for now']);
  }
  assert.equal((await w.as(RAIDER, 'DELETE')).status, 403);
  assert.equal((await w.get()).queue.length, 1);
});

test('without lootView there is nothing, also with the switch on', async () => {
  const w = await raidWorld();
  for (const [method, rest] of [['GET', []], ['POST', []], ['DELETE', []], ['DELETE', ['jabcdef12']]]) {
    assert.equal((await w.as(RAIDER, method, rest, { cids: ['haaaaaa1'], content: 'raid-myth' }, () => false)).status, 403);
  }
  assert.deepEqual((await w.get()).queue, []);
});

test('SimC not set up: available is false for raiders too', async () => {
  const w = await raidWorld({ env: { GUILD_CLOUD_SIMC_PATH: '' } });
  assert.deepEqual(await w.see(), { available: false });
});

test("a raider sims their own characters only, and sees nobody else's", async () => {
  const w = await raidWorld();
  w.desk.busy = 'x';
  for (const cids of ['raid', ['hdddddd1'], ['haaaaaa1', 'hdddddd1'], ['hzzzzzz1']]) {
    const answer = await w.ask(cids);
    assert.deepEqual([answer.status, answer.body.error], [403, 'You can only sim your own characters'], String(cids));
  }
  const stranger = await w.ask(['haaaaaa1'], {}, { discordId: '20000000009', userName: 'stranger' });
  assert.equal(stranger.status, 403);
  assert.deepEqual((await w.get()).queue, []);

  const [theirs] = (await w.post(['hdddddd1'])).body.queued;
  const mine = (await w.ask(['haaaaaa1'])).body.queued[0];
  const state = await w.see();
  assert.deepEqual([state.v, state.own, state.available], [2, true, true]);
  assert.deepEqual(state.queue.map((j) => [j.id, j.cid, j.targets, j.ahead, j.mine]), [[mine, 'haaaaaa1', 'st', 1, true]]);
  assert.ok((await w.get()).queue.every((j) => !('mine' in j)), 'officers can cancel any');
  assert.doesNotMatch(JSON.stringify(state), new RegExp(`${theirs}|hdddddd1`));

  // A guessed id answers like one that doesn't exist.
  for (const id of [theirs, 'jzzzzzzzz', '../x']) {
    assert.deepEqual((await w.as(RAIDER, 'DELETE', [id])).body, { deleted: false }, id);
  }
  assert.equal((await w.as(RAIDER, 'DELETE')).status, 403);
  assert.deepEqual((await w.get()).queue.map((j) => j.cid), ['hdddddd1', 'haaaaaa1']);
  assert.deepEqual((await w.as(RAIDER, 'DELETE', [mine])).body, { deleted: true });
  assert.deepEqual((await w.get()).queue.map((j) => j.cid), ['hdddddd1']);
});

test("a raider can't cancel what an officer asked for, also by joining it", async () => {
  const w = await raidWorld();
  w.desk.busy = 'x';
  const [id] = (await w.post(['haaaaaa1'])).body.queued;
  assert.deepEqual((await w.ask(['haaaaaa1'])).body.queued, [id]);
  assert.equal((await w.saved()).jobs[0].by, OFFICER.discordId);
  assert.deepEqual((await w.as(RAIDER, 'DELETE', [id])).body, { deleted: false });
  assert.deepEqual((await w.see()).queue.map((j) => j.mine), [false], 'still shown: it is their character');
});

test('a failure is shown to and dismissed by the owner only', async () => {
  const w = await raidWorld();
  w.fake.mode({ crash: true });
  await w.post(['hdddddd1']);
  await w.run();
  await w.post(['haaaaaa1']);
  await w.run();
  const failed = (await w.get()).failed;
  assert.deepEqual(failed.map((f) => f.cid), ['hdddddd1', 'haaaaaa1']);
  assert.deepEqual((await w.see()).failed.map((f) => [f.cid, f.targets]), [['haaaaaa1', 'st']]);
  assert.deepEqual((await w.as(RAIDER, 'DELETE', [failed[0].id])).body, { deleted: false });
  assert.deepEqual((await w.as(RAIDER, 'DELETE', [failed[1].id])).body, { deleted: true });
  assert.deepEqual((await w.get()).failed.map((f) => f.cid), ['hdddddd1']);
});

test('losing the character takes the right away at once', async () => {
  const w = await raidWorld();
  w.desk.busy = 'x';
  const [id] = (await w.ask(['haaaaaa1'])).body.queued;
  await w.write('roster', 'team', [set(['chars', 'haaaaaa1', 'player'], 'pteam002')]);
  assert.deepEqual((await w.see()).queue, []);
  assert.deepEqual((await w.as(RAIDER, 'DELETE', [id])).body, { deleted: false });
  assert.equal((await w.ask(['haaaaaa1'])).status, 403);
  assert.equal((await w.get()).queue.length, 1, 'what waited may finish');
});

test('at most 3 waiting, also when asked at once; refused and joined sims are not counted', async () => {
  const w = await raidWorld();
  w.desk.busy = 'x';
  const asks = [['raid-myth', 'st'], ['raid-myth', '2t'], ['raid-myth', 'aoe'], ['raid-heroic', 'st'], ['raid-heroic', '2t']];
  const answers = await Promise.all(asks.map(([content, targets]) => w.ask(['haaaaaa1'], { content, targets })));
  assert.deepEqual(answers.map((a) => a.status).sort(), [200, 200, 200, 429, 429]);
  assert.equal(answers.find((a) => a.status === 429).body.error, 'You have 3 sims waiting. Wait for one to finish.');
  assert.equal((await w.saved()).jobs.length, 3);
  assert.equal((await w.saved()).starts[RAIDER.discordId].length, 3);
  assert.deepEqual((await w.see()).left, { waiting: 0, today: 3 });

  const again = await w.ask(['haaaaaa1']);
  assert.deepEqual([again.status, again.body.queued.length], [200, 1]);
  assert.equal((await w.saved()).starts[RAIDER.discordId].length, 3);
  // Officers have no limit, and theirs don't fill the raider's.
  assert.equal((await w.post(['haaaaaa1', 'hbbbbbb1', 'hdddddd1'], { targets: 'aoe', content: 'raid-heroic' })).status, 200);
  assert.deepEqual((await w.see()).left, { waiting: 0, today: 3 });
});

test('at most 6 in 24 hours, all or none', async () => {
  const w = await raidWorld();
  w.desk.busy = 'x';
  const both = ['haaaaaa1', 'hbbbbbb1'];
  const dropMine = async () => {
    for (const job of (await w.see()).queue) {
      // eslint-disable-next-line no-await-in-loop
      await w.as(RAIDER, 'DELETE', [job.id]);
    }
  };
  for (const targets of ['st', '2t']) {
    assert.equal((await w.ask(both, { targets })).status, 200);
    await dropMine();
  }
  assert.equal((await w.ask(['haaaaaa1'], { targets: 'aoe' })).status, 200);
  await dropMine();
  const over = await w.ask(both, { targets: 'aoe' });
  assert.deepEqual([over.status, over.body.error], [429, 'That was your 6th sim today. Try again tomorrow.']);
  assert.deepEqual((await w.see()).queue, [], 'none of the two');
  assert.deepEqual((await w.see()).left, { waiting: 3, today: 1 });
  assert.equal((await w.ask(['haaaaaa1'], { targets: 'aoe' })).status, 200);
  assert.equal((await w.ask(['hbbbbbb1'], { targets: 'aoe' })).status, 429);
  w.clock.at += 24 * HOUR;
  assert.equal((await w.see()).left.today, 6);
  assert.equal((await w.ask(['hbbbbbb1'], { targets: 'aoe' })).status, 200);
  assert.equal((await w.saved()).starts[RAIDER.discordId].length, 1, 'old times are pruned');
});

test('each target count is its own job, sim and failure', async () => {
  const w = await raidWorld({ sims: { haaaaaa1: { 'raid-myth.66.st': pasted() } } });
  w.desk.busy = 'x';
  // The pasted one-target sim keeps neither.
  const two = (await w.post(['haaaaaa1'], { targets: '2t' })).body;
  const one = (await w.post(['haaaaaa1'], { replace: true })).body;
  const five = (await w.post(['haaaaaa1'], { targets: 'aoe' })).body;
  assert.deepEqual([two.kept, five.kept], [[], []]);
  assert.equal(new Set([...one.queued, ...two.queued, ...five.queued]).size, 3);
  assert.deepEqual((await w.get()).queue.map((j) => j.targets), ['2t', 'st', 'aoe']);
  w.desk.busy = null;
  await w.run();
  await w.run();
  await w.run();
  const saved = await w.sims();
  assert.deepEqual(Object.keys(saved).sort(), ['raid-myth.66.2t', 'raid-myth.66.aoe', 'raid-myth.66.st']);
  assert.deepEqual(['st', '2t', 'aoe'].map((t) => saved[`raid-myth.66.${t}`].source), ['simc', 'simc', 'simc']);
  const enemies = new Set(w.fake.calls().map((c) => /^desired_targets=(\d+)$/m.exec(c.input)[1]));
  assert.deepEqual([...enemies], ['2', '1', '5']);
  // A 2 target sim is now our own: asking again keeps nothing.
  assert.deepEqual((await w.post(['haaaaaa1'], { targets: '2t' })).body.kept, []);
});

test('a failure of one target count leaves the other, and old entries without one', async () => {
  const w = await raidWorld();
  w.desk.busy = 'x';
  fs.mkdirSync(path.join(w.storage, 'loot'), { recursive: true });
  const job = { id: 'jabcdef12', cid: 'haaaaaa1', content: 'raid-myth', specId: 66, targets: 1, reason: 'person', at: NOON };
  const old = { id: 'jold123456', cid: 'haaaaaa1', content: 'raid-myth', at: NOON, message: 'old' };
  fs.writeFileSync(path.join(w.storage, 'loot', 'simc-queue.json'), JSON.stringify({ v: 1, jobs: [job], failed: [old] }));
  const state = await w.get();
  assert.deepEqual([state.queue[0].targets, state.failed[0].targets], ['st', 'st']);
  await w.post(['haaaaaa1'], { targets: '2t' });
  assert.equal((await w.get()).failed.length, 1, 'a 2 target sim leaves it');
  w.desk.busy = null;
  w.fake.mode({ crash: true });
  await w.run();
  w.clock.at += 1;
  await w.run();
  assert.deepEqual((await w.get()).failed.map((f) => f.targets).sort(), ['2t', 'st']);
  assert.ok(!(await w.get()).failed.some((f) => f.message === 'old'), 'the one target sim took its place');
});

test('the weekly run sims Mythic, one target', async () => {
  const w = await raidWorld();
  await w.write('loot', 'settings', [set(['sims', 'weekly'], true)]);
  await w.run();
  w.desk.busy = 'x';
  w.clock.at = Date.parse('2026-12-15T17:00:00Z');
  await w.run();
  assert.deepEqual((await w.get()).queue.map((j) => [j.cid, j.content, j.targets]), [['haaaaaa1', 'raid-myth', 'st']]);
});

test('Heroic uses its own item levels and pasted sims', async () => {
  const w = await raidWorld({ levels: { ilvl: 723 } });
  await w.ask(['haaaaaa1'], { content: 'raid-heroic' });
  await w.queue.idle();
  await w.run();
  const record = (await w.sims())['raid-heroic.66.st'];
  assert.equal(record.items['201'].ilvl, 690);
  assert.equal((await w.sims())['raid-myth.66.st'], undefined);

  const table = { raids: [{ id: 1320, name: 'Test Vault', bosses: [{ journalId: 500, name: 'Warden' }] }] };
  const paste = (content, ilvl) => pasted({ content, items: { 1: { instanceId: 1320, journalEncounterId: 500, ilvl, slot: 'neck' } } });
  const heroic = simContent({
    table,
    sims: { haaaaaa1: { a: paste('raid-myth', 720) }, hbbbbbb1: { a: paste('raid-heroic', 707) } },
    settings: { simLevels: { 1320: { ilvl: 723 } } },
    content: 'raid-heroic',
  });
  assert.deepEqual(heroic.content.bossIlvl, { 500: 707 });
  const none = simContent({ table, sims: {}, settings: { simLevels: { 1320: { ilvl: 723 } } }, content: 'raid-heroic' });
  assert.match(none.error, /No Heroic item level for Test Vault/);
});

test('unknown content or targets are refused with a sentence', async () => {
  const w = await raidWorld();
  for (const [more, message] of [
    [{ content: 'mplus' }, 'Only Mythic and Heroic raid can be simmed'],
    [{ targets: '3t' }, 'Pick 1, 2 or 5 targets'],
    [{ targets: 2 }, 'Pick 1, 2 or 5 targets'],
    [{ targets: 'constructor' }, 'Pick 1, 2 or 5 targets'],
  ]) {
    const answer = await w.ask(['haaaaaa1'], more);
    assert.deepEqual([answer.status, answer.body.error], [400, message]);
  }
});

test('the owner hears of their sim only while raiders may sim', async () => {
  const w = await raidWorld();
  w.online.push(RAIDER.discordId, OTHER.discordId);
  w.desk.busy = 'x';
  const heard = () => w.sent.filter(([, event]) => event === 'lootSimQueue').map(([id, , data]) => `${id} ${data.cid}`);
  await w.post(['haaaaaa1', 'hdddddd1']);
  await until(() => heard().includes(`${RAIDER.discordId} haaaaaa1`) && heard().includes(`${OTHER.discordId} hdddddd1`), 'both owners');
  assert.ok(!heard().includes(`${RAIDER.discordId} hdddddd1`));
  assert.ok(!heard().includes(`${OTHER.discordId} haaaaaa1`));
  assert.equal(heard().filter((h) => h.startsWith(OFFICER.discordId)).length, 1, 'one for the officer, however many owners');

  await w.write('loot', 'settings', [set(['sims', 'raiders'], false)]);
  w.sent.length = 0;
  await w.post(['haaaaaa1'], { targets: '2t' });
  await until(() => heard().length, 'the officer');
  assert.deepEqual(heard(), [`${OFFICER.discordId} haaaaaa1`]);
});

/** The weekly run on its Tuesday, with the only main waiting. */
const raidWeekly = async () => {
  const w = await raidWorld();
  await w.write('loot', 'settings', [set(['sims', 'weekly'], true)]);
  await w.run();
  w.clock.at = Date.parse('2026-12-15T17:00:00Z');
  Object.assign(w.armory, { at: w.clock.at, lastLogin: w.clock.at });
  w.desk.busy = 'x';
  await w.queue.tick();
  return w;
};

test('a raider who joins the weekly sim is counted, and cancelling gives it back', async () => {
  const w = await raidWeekly();
  const [job] = (await w.see()).queue;
  assert.deepEqual([job.cid, job.reason, job.mine], ['haaaaaa1', 'weekly', false]);
  assert.equal((await w.see()).left.waiting, 3, "the weekly run's isn't theirs");
  assert.deepEqual((await w.as(RAIDER, 'DELETE', [job.id])).body, { deleted: false });

  assert.deepEqual((await w.ask(['haaaaaa1'], { replace: true })).body.queued, [job.id]);
  assert.equal((await w.see()).queue[0].mine, true);
  assert.deepEqual((await w.see()).left, { waiting: 2, today: 5 });

  assert.deepEqual((await w.as(RAIDER, 'DELETE', [job.id])).body, { deleted: true });
  const [back] = (await w.saved()).jobs;
  assert.deepEqual([back.id, back.reason, back.by, back.replace], [job.id, 'weekly', '', undefined]);
  // An officer's cancel takes it out.
  await w.ask(['haaaaaa1']);
  assert.deepEqual((await w.call(w.queue, 'DELETE', [job.id])).body, { deleted: true });
  assert.deepEqual((await w.saved()).jobs, []);
});

test('with 3 waiting, a raider cannot join the weekly sim as a fourth', async () => {
  const w = await raidWeekly();
  for (const targets of ['2t', 'aoe']) assert.equal((await w.ask(['haaaaaa1'], { targets })).status, 200);
  assert.equal((await w.ask(['hbbbbbb1'])).status, 200);
  assert.equal((await w.ask(['haaaaaa1'])).status, 429);
  assert.equal((await w.saved()).jobs[0].reason, 'weekly');
});

test('a running weekly sim a raider joined goes on when they cancel', async () => {
  const w = await raidWeekly();
  w.fake.mode({ hold: true });
  w.desk.busy = null;
  await w.queue.tick();
  await w.started();
  const { id } = (await w.see()).running;
  assert.equal((await w.ask(['haaaaaa1'])).status, 200);
  assert.equal((await w.see()).running.mine, true);
  assert.deepEqual((await w.as(RAIDER, 'DELETE', [id])).body, { deleted: true });
  assert.equal((await w.see()).running.mine, false);
  w.fake.mode({});
  await w.queue.idle();
  assert.equal((await w.stored()).byName, 'Weekly run');
});

test("what runs is shown to its owner only, and counts as one before the others", async () => {
  const w = await raidWorld();
  w.fake.mode({ hang: true });
  await w.post(['hdddddd1']);
  await w.queue.tick();
  await w.started();
  await w.ask(['haaaaaa1']);
  const state = await w.see();
  assert.equal(state.running, null);
  assert.deepEqual(state.queue.map((j) => [j.cid, j.ahead]), [['haaaaaa1', 1]]);
  assert.doesNotMatch(JSON.stringify(state), /hdddddd1/);
  assert.equal((await w.see(OTHER)).running.cid, 'hdddddd1');
  await w.call(w.queue, 'DELETE', []);
  await w.call(w.queue, 'DELETE', [(await w.get()).running.id]);
  await w.queue.idle();
});

test("a raider's own running sim doesn't fill a waiting place", async () => {
  const w = await raidWorld();
  w.fake.mode({ hang: true });
  await w.ask(['haaaaaa1']);
  await w.queue.tick();
  await w.started();
  assert.deepEqual((await w.see()).left, { waiting: 3, today: 5 });
  await w.as(RAIDER, 'DELETE', [(await w.see()).running.id]);
  await w.queue.idle();
});

test('a person is before the weekly run in the line, as in what runs next', async () => {
  const w = await raidWeekly();
  await w.ask(['hbbbbbb1']);
  const ahead = Object.fromEntries((await w.see()).queue.map((j) => [j.cid, j.ahead]));
  assert.deepEqual(ahead, { haaaaaa1: 1, hbbbbbb1: 0 });
  assert.deepEqual((await w.get()).queue.map((j) => [j.cid, j.ahead]), [['haaaaaa1', 1], ['hbbbbbb1', 0]], 'officers too');
});

test("an officer joining a raider's sim leaves it theirs", async () => {
  const w = await raidWorld();
  w.desk.busy = 'x';
  const [id] = (await w.ask(['haaaaaa1'])).body.queued;
  assert.deepEqual((await w.post(['haaaaaa1'])).body.queued, [id]);
  assert.equal((await w.see()).queue[0].mine, true);
  assert.deepEqual((await w.as(RAIDER, 'DELETE', [id])).body, { deleted: true });
});

test('asking again skips the wait for a retry for officers only', async () => {
  const w = await raidWorld();
  w.armory.sim = null;
  await w.ask(['haaaaaa1']);
  await w.run();
  const tried = w.armory.refreshed.length;
  w.clock.at += 1000;
  await w.ask(['haaaaaa1']);
  await w.run();
  assert.equal(w.armory.refreshed.length, tried);
  await w.post(['haaaaaa1']);
  await w.run();
  assert.ok(w.armory.refreshed.length > tried);
});

test('starts made while the clock was ahead are not counted', async () => {
  const w = await raidWorld();
  w.desk.busy = 'x';
  const { at } = w.clock;
  w.clock.at += 400 * 24 * HOUR;
  await w.ask(['haaaaaa1']);
  w.clock.at = at;
  assert.equal((await w.see()).left.today, 6);
});

test('a restart keeps Heroic and multi-target jobs', async () => {
  const w = await raidWorld();
  fs.mkdirSync(path.join(w.storage, 'loot'), { recursive: true });
  const job = (id, content, targets) => ({ id, cid: 'haaaaaa1', content, specId: 66, targets, reason: 'person', at: NOON });
  const jobs = [job('jabcdef12', 'raid-myth', 2), job('jabcdef34', 'raid-heroic', 5)];
  fs.writeFileSync(path.join(w.storage, 'loot', 'simc-queue.json'), JSON.stringify({ v: 1, jobs }));
  w.desk.busy = 'x';
  assert.deepEqual((await w.get()).queue.map((j) => [j.content, j.targets]), [['raid-myth', '2t'], ['raid-heroic', 'aoe']]);
});
