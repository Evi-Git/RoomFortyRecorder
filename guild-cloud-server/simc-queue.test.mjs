import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCollab } from './collab.mjs';
import { registerCalendarTypes } from './calendar.mjs';
import { registerRosterTypes } from './roster.mjs';
import { createLoot, registerLootTypes } from './loot.mjs';
import { mayReplace } from './loot-sims.mjs';
import { createSimQueue, raidBlock, simContent } from './simc-queue.mjs';
import { alive, character, drop, fakeSimc, gearOf } from './simc-test-data.mjs';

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

const world = async ({ sims = {}, levels = { ilvl: 700 }, env = {}, config = null } = {}) => {
  const storage = tmp();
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
  const hub = { connections: () => [{ discordId: OFFICER.discordId }], sendTo: (id, event, data) => events.push([event, data]) };
  const loot = createLoot({ storage, collab, hub, canUser: async () => true, pullDesk: () => ({ lootJournal: journal }), now: () => clock.at, log: () => {} });

  const fake = fakeSimc();
  const armory = { sim: character(66, gear()), at: NOON, refreshed: [] };
  const profiles = {
    simOf: async () => (armory.sim ? { at: armory.at, found: true, sim: armory.sim } : null),
    refreshNow: async (list) => {
      armory.refreshed.push(list.map((c) => c.name));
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

  const call = async (q, method, rest, body, can = () => true, route = 'handle') => {
    const res = {};
    await q[route]({ method }, res, ...(route === 'handle' ? [rest] : []), {
      readBody: async () => body,
      json: (r, status, answer) => Object.assign(r, { status, body: answer }),
      fail: (r, status, error) => Object.assign(r, { status, body: { error } }),
      person: OFFICER,
      can,
    });
    return res;
  };
  const post = (cids, more = {}, q = queue) => call(q, 'POST', [], { cids, content: 'raid-myth', ...more });
  const get = async (q = queue) => (await call(q, 'GET', [])).body;
  const pull = (state, q = queue) => call(q, 'POST', [], { state, encounterId: 3000 }, undefined, 'pulling');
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
  return { storage, clock, write, loot, fake, armory, desk, queue, make, call, post, get, pull, run, stored, started, events, logs };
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
    assert.equal((await w.pull('start')).status, 200);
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
  assert.deepEqual(state.blocked, { why: 'A pull is running', until: NOON + 600000 });
  assert.deepEqual(state.failed, []);

  await w.run();
  assert.equal(w.fake.calls().length, 1, 'nothing starts during a pull');
  await w.pull('end');
  w.desk.busy = 'Waiting for a pull log';
  await w.run();
  assert.equal(w.fake.calls().length, 1);
  assert.equal((await w.get()).blocked.why, 'Waiting for a pull log');
  w.desk.busy = null;
  w.fake.mode({});
  await w.run();
  assert.ok(await w.stored());

  // No end signal: ten minutes and it goes on.
  await w.pull('start');
  w.clock.at += 600000;
  assert.equal((await w.get()).blocked, null);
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
  await w.write('loot', 'settings', [set(['sims', 'weekly'], true)]);
  w.clock.at = Date.parse('2026-12-15T17:00:00Z'); // Tuesday, reset + 2 h
  w.armory.at = w.clock.at;
  w.desk.busy = 'Waiting for a pull log';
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
  const next = { charIlvl: 695 };
  const person = { reason: 'person' };
  const weekly = { reason: 'weekly' };
  const table = [
    [undefined, weekly, true],
    [{ source: 'simc', charIlvl: 695 }, weekly, true],
    [{ source: 'simc', charIlvl: 695 }, person, true],
    [{ source: 'raidbots', charIlvl: 695 }, weekly, false],
    [{ source: 'qelive', charIlvl: 690 }, weekly, true],
    [{ source: 'raidbots', charIlvl: null }, weekly, false],
    [{ source: 'raidbots', charIlvl: 690 }, person, false],
    [{ source: 'raidbots', charIlvl: 690 }, { ...person, replace: true }, true],
  ];
  for (const [existing, rule, expected] of table) {
    assert.equal(mayReplace(existing, next, rule), expected, JSON.stringify([existing, rule]));
  }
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
  await w.run();
  assert.match((await w.get()).failed[0].message, /armory/);
});

test('item levels: pasted sims first, then the setting, else one sentence', async () => {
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
});

test('the weekly setting and item levels are officer settings', async () => {
  const w = await world();
  const settings = await w.loot.context.settings();
  assert.equal(settings.simWeekly, false);
  assert.deepEqual(settings.simLevels, { 1320: { ilvl: 700 } });
  await assert.rejects(w.write('loot', 'settings', [set(['simLevels', '1320'], { ilvl: 'high' })]));
});
