import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCollab } from './collab.mjs';
import { ROSTER_TYPE, SETUP_TYPE, registerRosterTypes, validateRosterOp, validateSetupOp, createRoster } from './roster.mjs';
import { weekOf } from './plans.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rf-roster-'));
const set = (p, value) => ({ op: 'set', path: p, value });
const del = (p) => ({ op: 'del', path: p });
const inc = (p, by) => ({ op: 'inc', path: p, by });

const caps = { officer: ['rosterView', 'rosterEdit'], evi: ['rosterView'], bob: ['rosterView'], denied: [] };
const who = (id) => ({ discordId: id === 'officer' ? '10000000001' : id === 'evi' ? '10000000002' : id === 'bob' ? '10000000003' : '10000000009', userName: id, owner: false });
const capsOf = (person) => caps[person.userName] ?? [];
const can = async (person, key) => capsOf(person).includes(key);
const EVI = '10000000002';
const player = (extra = {}) => ({ name: 'Evi', role: 'healer', discordId: null, note: '', order: 1, ...extra });
const char = (extra = {}) => ({ player: 'pevi0001', name: 'Evi', realm: 'Area 52', class: 'PALADIN', spec: 65, status: 'main', ...extra });
const json = (res, status, body) => { res.status = status; res.body = body; };
const readBody = async (req) => req.body ?? {};

const makeCollab = (storage = tmp(), now = Date.now) => {
  const collab = createCollab({ storage, can, charactersOf: () => [], sweepMs: 3600000, log: () => {}, now });
  registerRosterTypes(collab);
  return collab;
};
const post = async (collab, user, type, id, ops) => {
  const res = {};
  await collab.handle({ method: 'POST', url: '/x', body: { opId: `op-${Math.random()}`, ops } }, res, [type, id, 'ops'], { readBody, json, fail: () => {}, person: who(user) });
  return res;
};
const get = async (collab, user, type, id) => {
  const res = {};
  await collab.handle({ method: 'GET', url: '/x' }, res, [type, id], { readBody, json, fail: () => {}, person: who(user) });
  return res;
};
const R = (collab, user, ops) => post(collab, user, ROSTER_TYPE, 'team', ops);

test('validate: the documented roster ops pass, junk fails', () => {
  const ok = [
    set(['players', 'pevi0001'], player()), set(['players', 'pevi0001', 'note'], 'hi'), del(['players', 'pevi0001']),
    set(['chars', 'hevi0001'], char()), set(['chars', 'hevi0001', 'spec'], 0), set(['chars', 'hevi0001', 'class'], ''),
    set(['settings', 'gearFloor'], 700), del(['settings', 'gearFloor']),
  ];
  for (const op of ok) assert.equal(validateRosterOp(op), true, JSON.stringify(op));
  const bad = [
    set(['players', '__proto__'], player()), set(['players', 'pevi0001'], { ...player(), extra: 1 }), set(['players', 'pevi0001'], { name: 'x' }),
    set(['players', 'pevi0001', 'name'], ''), set(['players', 'pevi0001', 'name'], 'a'.repeat(25)), set(['players', 'pevi0001', 'name'], 'a\u0007b'),
    set(['players', 'pevi0001', 'role'], 'dps'), set(['players', 'pevi0001', 'discordId'], 'abc'), set(['players', 'pevi0001', 'note'], 'x'.repeat(121)),
    del(['players', 'pevi0001', 'note']), inc(['players', 'pevi0001', 'order'], 1), inc(['settings', 'gearFloor'], 1),
    set(['chars', 'hevi0001', 'status'], 'x'), set(['chars', 'hevi0001', 'class'], 'paladin'), set(['chars', 'hevi0001', 'spec'], 1.5),
    set(['chars', 'hevi0001', 'realm'], 'r'.repeat(41)), set(['chars', 'hevi0001'], { ...char(), extra: true }), set(['settings', 'gearFloor'], 0), set(['settings', 'gearFloor'], 1000),
    set(['settings', 'other'], 1), set(['players', 'pevi0001', 'bogus'], 1), set(['v'], 2), set(['chars', 'h12'], char()),
  ];
  for (const op of bad) assert.notEqual(validateRosterOp(op), true, JSON.stringify(op));
});

test('validate: setup ops', () => {
  const boss = { name: 'Belo', order: 1, off: false };
  const seat = { in: true, char: null, lock: null };
  const ok = [
    set(['bosses', '3182'], boss), set(['bosses', '3182', 'off'], true), del(['bosses', '3182']),
    set(['seats', '3182', 'pevi0001'], seat), set(['seats', '3182', 'pevi0001'], { in: false }), set(['seats', '3182', 'pevi0001', 'lock'], 'in'),
    set(['seats', '3182', 'pevi0001', 'char'], 'hevi0001'), del(['seats', '3182', 'pevi0001', 'lock']), del(['seats', '3182']), set(['seats', '3182'], {}),
    set(['seats', '3182'], { pevi0001: seat }),
  ];
  for (const op of ok) assert.equal(validateSetupOp(op), true, JSON.stringify(op));
  const bad = [
    set(['bosses', '3182'], { name: 'x' }), set(['bosses', '3182', 'name'], ''), set(['bosses', '0'], boss), set(['seats', '3182', 'pevi0001'], { in: 'yes' }),
    set(['seats', '3182', 'pevi0001', 'lock'], 'maybe'), set(['seats', '3182', 'pevi0001', 'char'], 'x'), del(['seats', '3182', 'pevi0001', 'in']),
    set(['seats', '3182', '__proto__'], seat), set(['seats', '3182'], { __proto__x: seat }), set(['seats', '3182'], [seat]), inc(['bosses', '3182', 'order'], 1),
    set(['seats', '3182', 'pevi0001'], { ...seat, x: 1 }),
  ];
  for (const op of bad) assert.notEqual(validateSetupOp(op), true, JSON.stringify(op));
  const many = Object.fromEntries(Array.from({ length: 61 }, (_, i) => [`p${String(i).padStart(6, '0')}`, seat]));
  assert.equal(validateSetupOp(set(['seats', '3182'], many)), 'A boss can seat at most 60 players');
});

test('roster access: an officer can do everything, nobody without rosterView can view or change', async () => {
  const collab = makeCollab();
  let r = await R(collab, 'officer', [set(['players', 'pevi0001'], player()), set(['chars', 'hevi0001'], char()), set(['settings', 'gearFloor'], 700)]);
  assert.equal(r.status, 200);
  assert.equal((await get(collab, 'denied', ROSTER_TYPE, 'team')).status, 403);
  r = await R(collab, 'denied', [set(['settings', 'gearFloor'], 1)]);
  assert.equal(r.status, 403);
  assert.equal((await get(collab, 'bob', ROSTER_TYPE, 'team')).status, 200);
  // half entries and orphans are refused, a player with characters goes after them
  assert.equal((await R(collab, 'officer', [set(['players', 'pnone0001', 'note'], 'x')])).body.error, "That player isn't on the roster");
  assert.equal((await R(collab, 'officer', [set(['chars', 'hnone0001', 'name'], 'x')])).body.error, "That character isn't on the roster");
  assert.equal((await R(collab, 'officer', [set(['chars', 'hnew00001'], char({ player: 'pnone0001' }))])).body.error, "That player isn't on the roster");
  assert.equal((await R(collab, 'officer', [del(['players', 'pevi0001'])])).body.error, "Remove that player's characters first");
  assert.equal((await R(collab, 'officer', [del(['chars', 'hevi0001']), del(['players', 'pevi0001'])])).status, 200);
});

test('roster access: a raider adds one card for themselves and edits only that', async () => {
  const collab = makeCollab();
  await R(collab, 'officer', [set(['players', 'pbob00001'], player({ name: 'Bob', discordId: '10000000003' })), set(['chars', 'hbob00001'], char({ player: 'pbob00001', name: 'Bob' }))]);
  // someone else's card, or no id: refused
  assert.equal((await R(collab, 'evi', [set(['players', 'pevi0001'], player())])).body.error, 'You can only change your own roster card');
  assert.equal((await R(collab, 'evi', [set(['players', 'pevi0001'], player({ discordId: '10000000003' }))])).status, 403);
  // two cards in one batch: the second is refused and nothing is kept
  let r = await R(collab, 'evi', [set(['players', 'pevi0001'], player({ discordId: EVI })), set(['players', 'pevi0002'], player({ discordId: EVI }))]);
  assert.equal(r.status, 403);
  assert.equal(r.body.error, 'You already have a roster card');
  assert.equal(r.body.op, 1);
  assert.deepEqual(Object.keys((await get(collab, 'bob', ROSTER_TYPE, 'team')).body.data.players), ['pbob00001']);
  // one card, then its note and characters
  r = await R(collab, 'evi', [set(['players', 'pevi0001'], player({ discordId: EVI })), set(['chars', 'hevi0001'], char()), set(['players', 'pevi0001', 'note'], 'back at 8')]);
  assert.equal(r.status, 200);
  assert.equal((await R(collab, 'evi', [set(['players', 'pevi0003'], player({ discordId: EVI }))])).body.error, 'You already have a roster card');
  assert.equal((await R(collab, 'evi', [set(['chars', 'hevi0001', 'status'], 'alt'), set(['chars', 'hevi0002'], char({ name: 'Alt' })), del(['chars', 'hevi0002'])])).status, 200);
  // never another card, a move between cards, the name or role, settings, removing the card
  for (const op of [
    set(['chars', 'hbob00001', 'status'], 'alt'), del(['chars', 'hbob00001']), set(['chars', 'hnew00001'], char({ player: 'pbob00001' })),
    set(['chars', 'hevi0001', 'player'], 'pbob00001'), set(['chars', 'hbob00001', 'player'], 'pevi0001'), set(['players', 'pbob00001', 'note'], 'x'),
    set(['players', 'pevi0001', 'name'], 'Eve'), set(['players', 'pevi0001', 'role'], 'tank'), set(['players', 'pevi0001'], player({ discordId: EVI })),
    del(['players', 'pevi0001']), set(['settings', 'gearFloor'], 650), del(['settings', 'gearFloor']),
  ]) {
    const x = await R(collab, 'evi', [op]);
    assert.equal(x.status, 403, JSON.stringify(op));
  }
  assert.equal((await R(collab, 'evi', [set(['players', 'pevi0001', 'note'], 'back at 8')])).status, 200);
  // a raider with no card has no characters to edit
  assert.equal((await R(collab, 'bob', [set(['chars', 'hbob00001', 'spec'], 1)])).status, 200); // bob has a card
  const data = (await get(collab, 'bob', ROSTER_TYPE, 'team')).body.data;
  assert.equal(data.chars.hbob00001.player, 'pbob00001');
  assert.equal(data.players.pevi0001.name, 'Evi');
});

test('roster limits: only a new entry can grow a section', async () => {
  const collab = makeCollab();
  const pids = Array.from({ length: 60 }, (_, i) => `p${String(i).padStart(6, '0')}`);
  assert.equal((await R(collab, 'officer', pids.map((p) => set(['players', p], player())))).status, 200);
  assert.equal((await R(collab, 'officer', [set(['players', 'pextra001'], player())])).body.error, 'The roster is full');
  assert.equal((await R(collab, 'officer', [set(['players', pids[0]], player({ note: 'x' }))])).status, 200);
  const cids = Array.from({ length: 200 }, (_, i) => `h${String(i).padStart(6, '0')}`);
  assert.equal((await R(collab, 'officer', cids.map((c, i) => set(['chars', c], char({ player: pids[0], name: `Char${i}` }))))).status, 200);
  assert.equal((await R(collab, 'officer', [set(['chars', 'hextra001'], char({ player: pids[0], name: 'Extra' }))])).body.error, 'The roster is full');
});

const tuesday = (ahead) => {
  const base = Date.parse(`${weekOf(Date.now())}T00:00:00Z`) + ahead * 7 * 86400000;
  return new Date(base).toISOString().slice(0, 10);
};
const S = (collab, user, week, ops) => post(collab, user, SETUP_TYPE, `16-${week}`, ops);

test('setup access: officers only, 4 weeks ahead at most, limits', async () => {
  const collab = makeCollab();
  const seat = { in: true, char: null, lock: null };
  const week = tuesday(0);
  assert.equal((await S(collab, 'officer', week, [set(['bosses', '3182'], { name: 'Belo', order: 1, off: false }), set(['seats', '3182', 'pevi0001'], seat)])).status, 200);
  assert.equal((await S(collab, 'evi', week, [set(['seats', '3182', 'pevi0001', 'in'], false)])).body.error, 'Only officers can change setups');
  assert.equal((await S(collab, 'denied', week, [set(['seats', '3182', 'pevi0001', 'in'], false)])).status, 403);
  assert.equal((await get(collab, 'bob', SETUP_TYPE, `16-${week}`)).status, 200);
  assert.equal((await S(collab, 'officer', tuesday(4), [set(['bosses', '3182'], { name: 'Belo', order: 1, off: false })])).status, 200);
  assert.equal((await S(collab, 'officer', tuesday(5), [set(['bosses', '3182'], { name: 'Belo', order: 1, off: false })])).body.error, 'That raid week is too far ahead');
  assert.equal((await S(collab, 'officer', week, [set(['seats', '3182', 'pnone0001', 'lock'], 'in')])).body.error, "That seat isn't on this setup");
  assert.equal((await S(collab, 'officer', week, [set(['bosses', '9', 'name'], 'x')])).body.error, "That boss isn't on this setup");
  // 12 bosses, 60 seats
  const bosses = Array.from({ length: 11 }, (_, i) => set(['bosses', String(100 + i)], { name: 'B', order: i, off: false }));
  assert.equal((await S(collab, 'officer', week, bosses)).status, 200);
  assert.equal((await S(collab, 'officer', week, [set(['bosses', '999'], { name: 'B', order: 1, off: false })])).body.error, 'This setup is full');
  const seats = Array.from({ length: 59 }, (_, i) => set(['seats', '3182', `p${String(i).padStart(6, '0')}`], seat));
  assert.equal((await S(collab, 'officer', week, seats)).status, 200);
  assert.equal((await S(collab, 'officer', week, [set(['seats', '3182', 'pextra001'], seat)])).body.error, 'This setup is full');
});

test('routes through createRoster: report, refresh limits, characters', async () => {
  const collab = makeCollab();
  await R(collab, 'officer', [set(['players', 'pevi0001'], player()), set(['chars', 'hevi0001'], char()), set(['chars', 'hevi0002'], char({ name: 'Old', status: 'inactive' }))]);
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    return new Response(JSON.stringify({ mythic_plus_scores_by_season: [{ scores: { all: 2500.4 } }], mythic_plus_weekly_highest_level_runs: [{ mythic_level: 10 }] }), { status: 200 });
  };
  const desk = { pullsFor: () => [], rosterOf: async () => null, prepOf: async () => null, itemInfo: async () => ({}) };
  const members = { allCharacters: () => [{ discordId: '1', userName: 'Z', name: 'Zed', realm: 'Area 52' }] };
  const roster = createRoster({ collab, pullDesk: () => desk, members, env: {}, storage: tmp(), profileOptions: { fetchImpl, log: () => {}, warn: () => {}, limits: { retryMs: 0 } } });
  const call = async (method, rest, body) => {
    const res = {};
    await roster.handle({ method, url: '/x', body }, res, rest, { json, fail: (r, s, m) => json(r, s, { error: m }), readBody });
    return res;
  };
  let r = await call('GET', ['report']);
  assert.equal(r.body.characters.length, 1);
  assert.equal(r.body.sources.armory, 'off');
  r = await call('POST', ['refresh'], {});
  assert.equal(r.status, 200);
  assert.equal(r.body.queued, 1);
  await roster.profiles.refreshNow([]); // waits for the one in progress
  r = await call('POST', ['refresh'], {});
  assert.equal(r.status, 429);
  assert.match(r.body.error, /refreshed a moment ago/);
  r = await call('GET', ['report']);
  assert.equal(r.body.characters[0].mplus.rating, 2500);
  assert.equal(r.body.sources.raiderio, 'ok');
  assert.equal((await call('POST', ['refresh'], { keys: ['nobody-x'] })).status, 400);
  assert.equal((await call('POST', ['refresh'], { keys: 'x' })).status, 400);
  r = await call('GET', ['characters']);
  assert.deepEqual(r.body.characters.map((c) => [c.name, c.lastSeenAt]), [['Zed', 0]]);
  assert.equal((await call('GET', ['nope'])).status, 404);
  assert.ok(calls.every((u) => u.startsWith('https://raider.io/')));
  await roster.close();
});

test('a raider has at most 8 characters on their card; officers are not capped', async () => {
  const collab = makeCollab();
  await R(collab, 'evi', [set(['players', 'pevi0001'], player({ discordId: EVI }))]);
  const mk = (n) => set(['chars', `h${String(n).padStart(6, '0')}`], char({ name: `Alt${n}` }));
  assert.equal((await R(collab, 'evi', Array.from({ length: 8 }, (_, i) => mk(i)))).status, 200);
  const r = await R(collab, 'evi', [mk(9)]);
  assert.equal(r.status, 403);
  assert.equal(r.body.error, 'You can have at most 8 characters on your card');
  // changing one of the 8 is fine, so is removing one then adding
  assert.equal((await R(collab, 'evi', [set(['chars', 'h000001', 'spec'], 3)])).status, 200);
  assert.equal((await R(collab, 'evi', [del(['chars', 'h000001']), mk(9)])).status, 200);
  assert.equal((await R(collab, 'officer', [mk(20), mk(21)])).status, 200);
});

test('the same character is never on two cards, or twice on one', async () => {
  const collab = makeCollab();
  await R(collab, 'officer', [
    set(['players', 'pevi0001'], player()), set(['players', 'pbob00001'], player({ name: 'Bob', discordId: '10000000003' })),
    set(['chars', 'hevi0001'], char()),
  ]);
  const dup = char({ player: 'pbob00001', name: 'evi', realm: 'area52' }); // same characterKey
  let r = await R(collab, 'officer', [set(['chars', 'hbob00001'], dup)]);
  assert.equal(r.body.error, "evi-area52 is already on Evi's card");
  r = await R(collab, 'bob', [set(['chars', 'hbob00001'], dup)]);
  assert.equal(r.status, 403);
  r = await R(collab, 'officer', [set(['chars', 'hevi0002'], char())]); // twice on the same card
  assert.equal(r.status, 403);
  // renaming into someone else's character
  await R(collab, 'officer', [set(['chars', 'hbob00001'], char({ player: 'pbob00001', name: 'Bobchar' }))]);
  assert.equal((await R(collab, 'officer', [set(['chars', 'hbob00001', 'name'], 'Evi')])).status, 403);
  assert.equal((await R(collab, 'officer', [set(['chars', 'hbob00001', 'realm'], 'Illidan')])).status, 200);
  assert.equal((await R(collab, 'officer', [set(['chars', 'hbob00001', 'name'], 'Evi')])).status, 200); // other realm now
  // setting a character to what it already is is not a duplicate
  assert.equal((await R(collab, 'officer', [set(['chars', 'hevi0001'], char())])).status, 200);
});

test('N2: empty seat maps do not count toward the 12-boss limit', async () => {
  const collab = makeCollab();
  const seat = { in: true, char: null, lock: null };
  const week = tuesday(0);
  const empties = Array.from({ length: 12 }, (_, i) => set(['seats', String(100 + i)], {}));
  assert.equal((await S(collab, 'officer', week, empties)).status, 200);
  assert.equal((await S(collab, 'officer', week, [set(['seats', '999', 'pevi0001'], seat)])).status, 200);
  const full = makeCollab();
  const filled = Array.from({ length: 12 }, (_, i) => set(['seats', String(100 + i), 'pevi0001'], seat));
  assert.equal((await S(full, 'officer', week, filled)).status, 200);
  assert.equal((await S(full, 'officer', week, [set(['seats', '999', 'pevi0001'], seat)])).body.error, 'This setup is full');
  assert.equal((await S(full, 'officer', week, [set(['seats', '100', 'pevi0002'], seat)])).status, 200); // an existing boss is fine
});

test('N10: blank names and names with spaces at the ends are refused', () => {
  for (const op of [
    set(['players', 'pevi0001', 'name'], '   '), set(['players', 'pevi0001'], player({ name: ' ' })),
    set(['chars', 'hevi0001', 'name'], 'Thrall '), set(['chars', 'hevi0001'], char({ name: ' Thrall' })), set(['chars', 'hevi0001', 'name'], '  '),
  ]) assert.notEqual(validateRosterOp(op), true, JSON.stringify(op));
  assert.notEqual(validateSetupOp(set(['bosses', '3182'], { name: '  ', order: 1, off: false })), true);
  assert.equal(validateRosterOp(set(['players', 'pevi0001', 'name'], 'Mary Ann')), true);
});

test('N11: prototype is not a player id', () => {
  assert.notEqual(validateRosterOp(set(['players', 'prototype'], player())), true);
  assert.notEqual(validateRosterOp(set(['chars', 'hevi0001', 'player'], 'prototype')), true);
  assert.notEqual(validateSetupOp(set(['seats', '3182', 'prototype'], { in: true })), true);
  assert.notEqual(validateSetupOp(set(['seats', '3182'], { prototype: { in: true } })), true);
});

test('N22: one card per member id; raiders get the officer message first when removing a card with characters', async () => {
  const collab = makeCollab();
  assert.equal((await R(collab, 'officer', [set(['players', 'pevi0001'], player({ discordId: '10000000077' })), set(['chars', 'hevi0001'], char())])).status, 200);
  const dup = await R(collab, 'officer', [set(['players', 'pbob0001'], player({ name: 'Bob', discordId: '10000000077' }))]);
  assert.equal(dup.status, 403);
  assert.equal((await R(collab, 'officer', [set(['players', 'pbob0001'], player({ name: 'Bob' }))])).status, 200);
  assert.equal((await R(collab, 'officer', [set(['players', 'pbob0001', 'discordId'], '10000000077')])).status, 403);
  assert.equal((await R(collab, 'officer', [set(['players', 'pbob0001', 'discordId'], '10000000078')])).status, 200);
  const raider = await R(collab, 'bob', [del(['players', 'pevi0001'])]);
  assert.equal(raider.status, 403);
  assert.notEqual(raider.body.error, "Remove that player's characters first");
  assert.equal((await R(collab, 'officer', [del(['players', 'pevi0001'])])).body.error, "Remove that player's characters first");
});

test('refresh: bad bodies, keys: [], running, and seen() with real pulls', async () => {
  const collab = makeCollab();
  await R(collab, 'officer', [set(['players', 'pevi0001'], player()), set(['chars', 'hevi0001'], char())]);
  const reads = [];
  const pulls = Array.from({ length: 500 }, (_, i) => ({ id: `pull${i}`, startedAt: 1000 - i, reset: false }));
  pulls.push({ id: 'wipe', startedAt: 5000, reset: true });
  const desk = {
    pullsFor: () => pulls,
    rosterOf: async (id) => {
      reads.push(id);
      if (id === 'pull0') return [{ name: 'Zed', specId: 65 }, { name: 'zed', specId: 0 }, { name: '  ' }];
      if (id === 'pull1') return [{ name: 'Yan', specId: 0 }];
      return null; // reports that are gone
    },
    prepOf: async () => null,
    itemInfo: async () => ({}),
  };
  const roster = createRoster({ collab, pullDesk: () => desk, members: { allCharacters: () => [] }, env: {}, storage: tmp(), profileOptions: { log: () => {}, warn: () => {}, limits: { retryMs: 0 } } });
  const call = async (method, rest, body, rb = readBody) => {
    const res = {};
    await roster.handle({ method, url: '/x', body }, res, rest, { json, fail: (r, s, m) => json(r, s, { error: m }), readBody: rb });
    return res;
  };
  let r = await call('GET', ['characters']);
  assert.deepEqual(r.body.characters.map((c) => [c.name, c.pulls]), [['Zed', 1], ['Yan', 1]].map(([n]) => [n, n === 'Zed' ? 2 : 1]));
  assert.ok(reads.length <= 400, `scanned ${reads.length} pulls`);
  assert.equal(r.body.characters.find((c) => c.name === 'Zed').class, 'PALADIN');
  // refresh bodies
  assert.equal((await call('POST', ['refresh'], [])).status, 400);
  assert.equal((await call('POST', ['refresh'], 'x')).status, 400);
  assert.equal((await call('POST', ['refresh'], { keys: Array.from({ length: 201 }, (_, i) => `k${i}`) })).status, 400);
  r = await call('POST', ['refresh'], { keys: [] });
  assert.equal(r.status, 200);
  assert.equal(r.body.queued, 0);
  assert.equal((await call('POST', ['refresh'], {}, async () => { throw new Error('Request body too large'); })).status, 413);
  assert.equal((await call('POST', ['refresh'], {}, async () => { throw new SyntaxError('Unexpected token'); })).status, 400);
  r = await call('POST', ['refresh'], {});
  assert.equal(r.status, 200);
  await roster.profiles.refreshNow([]);
  await roster.close();
  // a running refresh is reported
  const stub = createRoster({ collab, pullDesk: () => desk, env: {}, storage: tmp(), profileOptions: { log: () => {}, warn: () => {} } });
  stub.profiles.refresh = async () => ({ ok: true, queued: 0, running: true, nextRefreshAt: 5 });
  const res = {};
  await stub.handle({ method: 'POST', url: '/x', body: {} }, res, ['refresh'], { json, fail: () => {}, readBody });
  assert.equal(res.body.running, true);
  await stub.close();
});

test('characters: guild members (Blizzard) fill realms and follow the pull list, highest level first', async () => {
  const collab = makeCollab();
  await R(collab, 'officer', [set(['players', 'pevi0001'], player()), set(['chars', 'hevi0001'], char())]);
  const desk = {
    pullsFor: () => [{ id: 'p1', startedAt: 10, reset: false }],
    rosterOf: async () => [{ name: 'Zed', specId: 0 }],
    prepOf: async () => null,
    itemInfo: async () => ({}),
  };
  const fetchImpl = async (url) => {
    const u = new URL(String(url));
    if (u.hostname === 'oauth.battle.net') return new Response(JSON.stringify({ access_token: 't', expires_in: 3600 }));
    if (u.pathname === '/data/wow/realm/index') return new Response(JSON.stringify({ realms: [{ slug: 'zuljin', name: "Zul'jin" }] }));
    if (u.pathname.endsWith('/roster')) {
      const m = (name, cls, level) => ({ character: { name, realm: { slug: 'zuljin' }, playable_class: { id: cls }, level } });
      return new Response(JSON.stringify({ members: [m('Alt', 8, 70), m('Zed', 2, 90), m('Mia', 11, 90), m('Lin', 13, 90)] }));
    }
    return new Response('{}', { status: 404 });
  };
  const members = { allCharacters: () => [{ discordId: '7', userName: 'Lina', name: 'Lin', realm: 'Zuljin' }] };
  const keys = { GUILD_CLOUD_BLIZZARD_CLIENT_ID: 'id', GUILD_CLOUD_BLIZZARD_CLIENT_SECRET: 's' };
  const roster = createRoster({ collab, pullDesk: () => desk, members, env: keys, storage: tmp(), profileOptions: { fetchImpl, log: () => {}, warn: () => {}, limits: { retryMs: 0 } } });
  const res = {};
  await roster.handle({ method: 'GET', url: '/x' }, res, ['characters'], { json, fail: (r, s, m) => json(r, s, { error: m }), readBody });
  const rows = res.body.characters.map((c) => [c.name, c.realm, c.class, c.level, c.inGuild, c.member?.userName ?? null]);
  assert.deepEqual(rows, [
    ['Zed', "Zul'jin", 'PALADIN', 90, true, null], // seen in a pull: realm and class from the guild
    ['Lin', 'Zuljin', 'EVOKER', 90, true, 'Lina'], // linked, never seen
    ['Mia', "Zul'jin", 'DRUID', 90, true, null],
    ['Alt', "Zul'jin", 'MAGE', 70, true, null],
  ]);
  assert.equal(res.body.guild.state, 'ok');
  await roster.close();
});

test('characters: a name two members linked on different realms keeps its member when the guild gives the realm (N6)', async () => {
  const collab = makeCollab();
  const desk = {
    pullsFor: () => [{ id: 'p1', startedAt: 10, reset: false }],
    rosterOf: async () => [{ name: 'Kai', specId: 0 }],
    prepOf: async () => null,
    itemInfo: async () => ({}),
  };
  const fetchImpl = async (url) => {
    const u = new URL(String(url));
    if (u.hostname === 'oauth.battle.net') return new Response(JSON.stringify({ access_token: 't', expires_in: 3600 }));
    if (u.pathname === '/data/wow/realm/index') return new Response(JSON.stringify({ realms: [{ slug: 'zuljin', name: "Zul'jin" }] }));
    if (u.pathname.endsWith('/roster')) {
      return new Response(JSON.stringify({ members: [{ character: { name: 'Kai', realm: { slug: 'zuljin' }, playable_class: { id: 8 }, level: 90 } }] }));
    }
    return new Response('{}', { status: 404 });
  };
  const members = {
    allCharacters: () => [
      { discordId: '1', userName: 'Ann', name: 'Kai', realm: "Zul'jin" },
      { discordId: '2', userName: 'Bo', name: 'Kai', realm: 'Area 52' },
    ],
  };
  const keys = { GUILD_CLOUD_BLIZZARD_CLIENT_ID: 'id', GUILD_CLOUD_BLIZZARD_CLIENT_SECRET: 's' };
  const roster = createRoster({ collab, pullDesk: () => desk, members, env: keys, storage: tmp(), profileOptions: { fetchImpl, log: () => {}, warn: () => {}, limits: { retryMs: 0 } } });
  const res = {};
  await roster.handle({ method: 'GET', url: '/x' }, res, ['characters'], { json, fail: (r, s, m) => json(r, s, { error: m }), readBody });
  const kai = res.body.characters.filter((c) => c.name === 'Kai');
  assert.equal(kai.length, 1);
  assert.equal(kai[0].realm, "Zul'jin");
  assert.equal(kai[0].member?.userName, 'Ann');
  await roster.close();
});
