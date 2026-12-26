import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createPlanInfo, CLASS_OF_SPEC } from './plan-info.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);

const pull = (id, over = {}) => ({
  id,
  encounterId: 3182,
  encounterName: "Kith'ix",
  difficultyId: 16,
  startedAt: 1000,
  createdAt: 1000,
  result: 'wipe',
  hasFull: false,
  reset: false,
  ...over,
});

// A pull desk with these pulls (any order) and reports by pull id.
const fakeDesk = (pulls, rosters = {}) => ({
  pullsFor: (encounterId = null, difficultyId = null) =>
    pulls.filter((p) => (encounterId === null || p.encounterId === encounterId) && (difficultyId === null || p.difficultyId === difficultyId)),
  rosterOf: async (id) => rosters[id] ?? null,
});

const call = async (info, route, query = '') => {
  const res = {};
  await info.handle(
    { method: 'GET', url: `/x?${query}` },
    res,
    [route],
    {
      json: (r, status, body) => Object.assign(r, { status, body }),
      fail: (r, status, error) => Object.assign(r, { status, body: { error } }),
      url: new URL(`http://x/?${query}`),
    },
  );
  return res;
};

test('bosses: counts, newest first, resets left out', async () => {
  const desk = fakeDesk([
    pull('a', { startedAt: 100 }),
    pull('b', { startedAt: 200, result: 'kill', hasFull: true }),
    pull('c', { startedAt: 300, reset: true }),
    pull('d', { encounterId: 9, encounterName: 'Other', startedAt: 500 }),
    pull('e', { encounterId: 9, encounterName: 'Other', difficultyId: 15, startedAt: 50, result: 'kill' }),
  ]);
  const r = await call(createPlanInfo({ pullDesk: () => desk }), 'bosses');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.bosses, [
    { encounterId: 9, encounterName: 'Other', difficultyId: 16, pulls: 1, kills: 0, lastPullAt: 500, hasTimeline: false },
    { encounterId: 3182, encounterName: "Kith'ix", difficultyId: 16, pulls: 2, kills: 1, lastPullAt: 200, hasTimeline: true },
    { encounterId: 9, encounterName: 'Other', difficultyId: 15, pulls: 1, kills: 1, lastPullAt: 50, hasTimeline: false },
  ]);
});

test('bosses: a saved timeline counts when the full log is gone, only for a kill', async () => {
  const desk = fakeDesk([
    pull('kill-gone', { result: 'kill', hasFull: false }),
    pull('wipe-saved', { encounterId: 5, startedAt: 10 }),
    pull('kill-none', { encounterId: 6, startedAt: 5, result: 'kill' }),
  ]);
  const info = createPlanInfo({ pullDesk: () => desk, savedIds: async () => new Set(['kill-gone', 'wipe-saved']) });
  const byId = Object.fromEntries((await call(info, 'bosses')).body.bosses.map((b) => [b.encounterId, b.hasTimeline]));
  assert.deepEqual(byId, { 3182: true, 5: false, 6: false });
  // without savedIds the old rule holds
  const plain = createPlanInfo({ pullDesk: () => desk });
  assert.equal((await call(plain, 'bosses')).body.bosses.find((b) => b.encounterId === 3182).hasTimeline, false);
});

test('roster: bad params are 400, unknown routes 404, other methods 404', async () => {
  const info = createPlanInfo({ pullDesk: () => fakeDesk([]) });
  for (const q of ['', 'encounterId=3182', 'difficultyId=16', 'encounterId=0&difficultyId=16', 'encounterId=x&difficultyId=16', 'encounterId=3182&difficultyId=13', 'encounterId=3182&difficultyId=1.6', 'encounterId=3182&difficultyId=']) {
    const r = await call(info, 'roster', q);
    assert.equal(r.status, 400, q);
    assert.equal(r.body.error, 'Pick a boss and difficulty');
  }
  assert.deepEqual((await call(info, 'roster', 'encounterId=3182&difficultyId=16')).body, { players: [] });
  assert.equal((await call(info, 'nope')).status, 404);
  const res = {};
  await info.handle({ method: 'POST', url: '/x' }, res, ['roster'], { json: () => {}, fail: (r, s) => Object.assign(r, { status: s }) });
  assert.equal(res.status, 404);
});

test('roster: newest 10 pulls with reports, newest seen first, class from spec, members matched', async () => {
  const pulls = [];
  const rosters = {};
  for (let i = 0; i < 12; i += 1) {
    pulls.push(pull(`p${i}`, { startedAt: 1000 + i }));
    rosters[`p${i}`] = [
      { name: 'Evi', specId: i === 11 ? 0 : 65, role: 'healer' }, // newest pull lost her spec: use the newest known
      { name: 'Bob', specId: 73, role: 'tank' },
    ];
  }
  rosters.p11.push({ name: 'Newbie', specId: 264, role: 'healer' });
  rosters.p0 = [{ name: 'Oldie', specId: 250, role: 'tank' }]; // older than the 10 newest: left out
  rosters.p1 = [{ name: 'Oldie', specId: 250, role: 'tank' }];
  pulls.push(pull('other-boss', { encounterId: 1, startedAt: 9999 }));
  rosters['other-boss'] = [{ name: 'Stranger', specId: 253, role: 'damage' }];
  pulls.push(pull('reset', { startedAt: 5000, reset: true }));
  rosters.reset = [{ name: 'Reset', specId: 253, role: 'damage' }];
  const members = {
    allCharacters: () => [
      { discordId: '1', userName: 'Anna', name: 'Evi', realm: 'Area 52' },
      { discordId: '2', userName: 'Ben', name: 'bob', realm: 'Area 52' },
      { discordId: '3', userName: 'Cy', name: 'Bob', realm: 'Tichondrius' }, // two Bobs: unknown
    ],
  };
  const info = createPlanInfo({ pullDesk: () => fakeDesk(pulls, rosters), members });
  const r = await call(info, 'roster', 'encounterId=3182&difficultyId=16');
  assert.equal(r.status, 200);
  const names = r.body.players.map((p) => p.name);
  // all three were in the newest pull; then more pulls first; then name
  assert.deepEqual(names, ['Bob', 'Evi', 'Newbie']);
  const by = Object.fromEntries(r.body.players.map((p) => [p.name, p]));
  assert.equal(by.Oldie, undefined);
  assert.equal(by.Stranger, undefined);
  assert.equal(by.Reset, undefined);
  assert.deepEqual(by.Evi, { name: 'Evi', realm: 'Area 52', class: 'PALADIN', specId: 65, pulls: 10, lastSeenAt: 1011, member: { discordId: '1', userName: 'Anna' } });
  assert.deepEqual(by.Bob, { name: 'Bob', realm: '', class: 'WARRIOR', specId: 73, pulls: 10, lastSeenAt: 1011, member: null });
  assert.deepEqual(by.Newbie, { name: 'Newbie', realm: '', class: 'SHAMAN', specId: 264, pulls: 1, lastSeenAt: 1011, member: null });
});

test('roster: pulls without a report are skipped and not counted, newest seen first, at most 40', async () => {
  const pulls = [pull('old', { startedAt: 10 }), pull('mid', { startedAt: 20 }), pull('new-noreport', { startedAt: 30 })];
  const rosters = {
    old: Array.from({ length: 50 }, (_, i) => ({ name: `Old${String(i).padStart(2, '0')}`, specId: 62, role: 'damage' })),
    mid: [{ name: 'Mid', specId: 0, role: 'damage' }],
  };
  const info = createPlanInfo({ pullDesk: () => fakeDesk(pulls, rosters) });
  const r = await call(info, 'roster', 'encounterId=3182&difficultyId=16');
  assert.equal(r.body.players.length, 40);
  assert.equal(r.body.players[0].name, 'Mid');
  assert.deepEqual(r.body.players[0], { name: 'Mid', realm: '', class: '', specId: 0, pulls: 1, lastSeenAt: 20, member: null });
  assert.equal(r.body.players[1].lastSeenAt, 10);
  assert.equal(r.body.players[1].class, 'MAGE');
});

test('roster: reads at most 10 reports that exist, and gives up after 60 pulls', async () => {
  const pulls = Array.from({ length: 100 }, (_, i) => pull(`p${i}`, { startedAt: 1000 - i }));
  let reads = 0;
  const desk = { pullsFor: () => pulls, rosterOf: async () => (reads += 1, null) };
  const r = await call(createPlanInfo({ pullDesk: () => desk }), 'roster', 'encounterId=3182&difficultyId=16');
  assert.deepEqual(r.body, { players: [] });
  assert.equal(reads, 60);
  reads = 0;
  const desk2 = { pullsFor: () => pulls, rosterOf: async () => (reads += 1, [{ name: 'A', specId: 62, role: 'damage' }]) };
  const r2 = await call(createPlanInfo({ pullDesk: () => desk2 }), 'roster', 'encounterId=3182&difficultyId=16');
  assert.equal(reads, 10);
  assert.equal(r2.body.players[0].pulls, 10);
});

test('spec -> class map matches the app (src/main/constants.ts specializationById)', () => {
  const src = fs.readFileSync(path.join(here, '../src/main/constants.ts'), 'utf8');
  const start = src.indexOf('const specializationById');
  const block = src.slice(start, src.indexOf('\n};\n', start));
  const app = new Map([...block.matchAll(/^ {2}(\d+): \{[^}]*?class: '(\w+)'/gms)].map((m) => [Number(m[1]), m[2]]));
  assert.ok(app.size >= 36, `found ${app.size} specs in constants.ts`);
  assert.deepEqual([...CLASS_OF_SPEC].sort((a, b) => a[0] - b[0]), [...app].sort((a, b) => a[0] - b[0]));
});

test('bosses answers planLook', async () => {
  const r = await call(createPlanInfo({ pullDesk: () => fakeDesk([]) }), 'bosses');
  assert.deepEqual(r.body, { bosses: [], planLook: true });
});
