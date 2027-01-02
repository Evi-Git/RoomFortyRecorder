import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCollab } from './collab.mjs';
import { registerRosterTypes } from './roster.mjs';
import { createLoot, registerLootTypes } from './loot.mjs';
import { createLootOverview, simItemOf } from './loot-overview.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rf-loot-ov-'));
const set = (p, value) => ({ op: 'set', path: p, value });

const ids = { officer: '40000000001', alice: '40000000002', bob: '40000000003' };
const caps = {
  officer: ['rosterView', 'rosterEdit', 'lootView', 'lootEdit'],
  alice: ['rosterView', 'lootView'],
  bob: ['rosterView', 'lootView'],
};
const who = (name) => ({ discordId: ids[name], userName: name, owner: false });
const can = async (person, key) => (caps[person.userName] ?? []).includes(key);
const json = (res, status, body) => {
  res.status = status;
  res.body = body;
};
const readBody = async (req) => req.body ?? {};

let opCounter = 0;
const makeCollab = async () => {
  const collab = createCollab({ storage: tmp(), can, charactersOf: () => [], sweepMs: 3600000, log: () => {} });
  registerRosterTypes(collab);
  registerLootTypes(collab);
  const postDoc = async (user, type, id, ops) => {
    const res = {};
    opCounter += 1;
    await collab.handle({ method: 'POST', url: '/x', body: { opId: `ov-op-${opCounter}`, ops } }, res, [type, id, 'ops'], {
      readBody,
      json,
      fail: (r, status, error) => json(r, status, { error }),
      person: who(user),
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
  };
  await postDoc('officer', 'roster', 'team', [
    set(['players', 'palice01'], { name: 'Alice', role: 'tank', discordId: ids.alice, note: '', order: 1 }),
    set(['players', 'pbob0001'], { name: 'Bob', role: 'healer', discordId: ids.bob, note: '', order: 2 }),
    set(['chars', 'halice01'], { player: 'palice01', name: 'Aegispal', realm: 'Area 52', class: 'PALADIN', spec: 66, status: 'main' }),
    set(['chars', 'hbob0001'], { player: 'pbob0001', name: 'Lumenpriest', realm: 'Area 52', class: 'PRIEST', spec: 257, status: 'main' }),
  ]);
  await postDoc('officer', 'loot', 'settings', [
    set(['seasons', 'smid2'], { label: 'Season 2', startAt: 1700000000000, raids: [1320] }),
  ]);
  await postDoc('alice', 'wishlist', 'palice01', [
    set(['chars', 'halice01'], {
      items: {
        '900001': { rank: 1, note: 'BiS', at: 1791000000000 },
        '900002': { rank: 2, note: '', at: 1791000000000 },
      },
      got: { '900002': 1791500000000 },
      want: { '5001': 'mythic' },
    }),
  ]);
  return collab;
};

test('GET /loot/overview enforces lootEdit and joins wishlists, sims, ledger and loot table', async () => {
  const collab = await makeCollab();
  const lootJournal = {
    season: { zone: async () => ({ encounters: [{ id: 6001, name: 'First Warden' }] }) },
    journalIdOf: (c) => (c === 6001 ? 5001 : null),
    journal: {
      instance: async () => ({
        id: 1320,
        name: 'Synthetic Vault',
        encounters: [{ id: 5001, name: 'First Warden' }],
      }),
      encounterLoot: async () => ({
        instance: { id: 1320 },
        items: [
          { id: 900001, name: 'Synthetic Idol' },
          { id: 900002, name: 'Synthetic Breastplate' },
        ],
      }),
      items: async () => ({
        items: {
          900001: { name: 'Synthetic Idol', quality: 'EPIC', slot: 'TRINKET', icon: 'inv_trinket', itemClass: 4, subclass: 0, mainStats: [] },
          900002: { name: 'Synthetic Breastplate', quality: 'EPIC', slot: 'CHEST', icon: 'inv_chest', itemClass: 4, subclass: 4, mainStats: ['str'] },
        },
        pending: 0,
      }),
    },
  };

  const loot = createLoot({
    storage: tmp(),
    collab,
    pullDesk: () => ({ lootJournal }),
    now: () => 1792000000000,
    log: () => {},
  });

  // Wire fake sims and ledger through createLootOverview directly (and verify route gate on loot.handle).
  const sims = {
    simsOf: async () => ({
      halice01: {
        'raid-myth.66.st': {
          content: 'raid-myth',
          specId: 66,
          targets: 'st',
          simmedAt: 1791800000000,
          items: {
            '900001': { gain: 1500, pct: 1.5, ilvl: 341 },
          },
        },
      },
      hbob0001: {
        'raid-myth.257.st': {
          content: 'raid-myth',
          specId: 257,
          targets: 'st',
          simmedAt: 1791900000000,
          items: {
            '900001': { gain: 2000, pct: 0.6, ilvl: 341 },
          },
        },
        'mplus.257.st': {
          content: 'mplus',
          specId: 257,
          targets: 'st',
          simmedAt: 1791900000000,
          items: {},
        },
      },
    }),
  };
  const ledger = {
    rowsOf: async () => [
      { id: '1', cid: 'halice01', kind: 'bis' },
      { id: '2', cid: 'halice01', kind: 'bonus' },
      { id: '3', cid: 'hbob0001', kind: 'tier' },
      { id: '4', cid: 'hbob0001', kind: 'personal' },
    ],
  };

  const overview = createLootOverview({ ...loot.context, sims, ledger });

  // Raider denied (403).
  const denied = {};
  await overview.handle({ method: 'GET' }, denied, [], {
    json,
    fail: (r, status, error) => json(r, status, { error }),
    can: async (k) => k === 'lootView',
  });
  assert.equal(denied.status, 403);

  // Officer receives full overview.
  const ok = {};
  await overview.handle({ method: 'GET' }, ok, [], {
    json,
    fail: (r, status, error) => json(r, status, { error }),
    can: async () => true,
  });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.season.id, 'smid2');
  assert.equal(ok.body.players.length, 2);

  const alice = ok.body.players[0].chars[0];
  assert.equal(alice.cid, 'halice01');
  assert.equal(alice.simAge['raid-myth'], 1791800000000);
  assert.equal(alice.simAge.mplus, null);
  assert.equal(alice.rankedCount, 2);
  assert.equal(alice.gotCount, 1);
  // Council awards only (bis = 1; bonus counted apart).
  assert.equal(alice.lootCount, 1);
  assert.equal(alice.bonusCount, 1);
  assert.deepEqual(alice.want, { '5001': 'mythic' });

  const bob = ok.body.players[1].chars[0];
  assert.equal(bob.lootCount, 1);
  assert.equal(bob.personalCount, 1);
  assert.equal(bob.simAge.mplus, 1791900000000);

  // Bosses -> items -> entries: item 900001 has Alice (rank 1) first, then Bob (unranked positive sim).
  assert.equal(ok.body.bosses.length, 1);
  const idol = ok.body.bosses[0].items.find((i) => i.id === 900001);
  assert.equal(idol.entries.length, 2);
  assert.equal(idol.entries[0].cid, 'halice01');
  assert.equal(idol.entries[0].rank, 1);
  assert.equal(idol.entries[0].gains['raid-myth'].pct, 1.5);
  assert.equal(idol.entries[1].cid, 'hbob0001');
  assert.equal(idol.entries[1].rank, null);
  assert.equal(idol.entries[1].gains['raid-myth'].pct, 0.6);

  // Item 900002 shows Alice with got: true.
  const chest = ok.body.bosses[0].items.find((i) => i.id === 900002);
  assert.equal(chest.entries.length, 1);
  assert.equal(chest.entries[0].got, true);

  await loot.close();
});

test('C3: overview uses wishSpec ST sim when ranked for off-spec and never silently falls back to off-spec', async () => {
  const collab = await makeCollab();
  // Rank item 900001 for Alice's Ret off-spec (spec 70), leaving 900002 main-spec (66).
  const res = {};
  opCounter += 1;
  await collab.handle(
    {
      method: 'POST',
      url: '/x',
      body: {
        opId: `ov-op-${opCounter}`,
        ops: [set(['chars', 'halice01', 'items', '900001'], { rank: 2, note: 'Ret OS', spec: 70, at: 1791000000000 })],
      },
    },
    res,
    ['wishlist', 'palice01', 'ops'],
    { readBody, json, fail: (r, status, error) => json(r, status, { error }), person: who('alice') },
  );
  assert.equal(res.status, 200);

  const lootJournal = {
    season: { zone: async () => ({ encounters: [{ id: 6001, name: 'First Warden' }] }) },
    journalIdOf: (c) => (c === 6001 ? 5001 : null),
    journal: {
      instance: async () => ({ id: 1320, name: 'Synthetic Vault', encounters: [{ id: 5001, name: 'First Warden' }] }),
      encounterLoot: async () => ({
        instance: { id: 1320 },
        items: [
          { id: 900001, name: 'Synthetic Idol' },
          { id: 900002, name: 'Synthetic Breastplate' },
        ],
      }),
      items: async () => ({ items: {}, pending: 0 }),
    },
  };
  const loot = createLoot({ storage: tmp(), collab, pullDesk: () => ({ lootJournal }), now: () => 1792000000000, log: () => {} });

  // Alice has both main-spec (66) and off-spec (70) sims; Bob only has Shadow (258) off-spec sim (main is Holy 257).
  const sims = {
    simsOf: async () => ({
      halice01: {
        'raid-myth.66.st': { content: 'raid-myth', specId: 66, targets: 'st', simmedAt: 1791800000000, items: { '900001': { gain: 500, pct: 0.5, ilvl: 341 } } },
        'raid-myth.70.st': { content: 'raid-myth', specId: 70, targets: 'st', simmedAt: 1791800000000, items: { '900001': { gain: 3200, pct: 3.2, ilvl: 341 } } },
      },
      hbob0001: {
        'raid-myth.258.st': { content: 'raid-myth', specId: 258, targets: 'st', simmedAt: 1791900000000, items: { '900001': { gain: 4000, pct: 4.0, ilvl: 341 } } },
      },
    }),
  };
  const overview = createLootOverview({ ...loot.context, sims, ledger: { rowsOf: async () => [] } });
  const ok = {};
  await overview.handle({ method: 'GET' }, ok, [], { json, fail: (r, status, error) => json(r, status, { error }), can: async () => true });
  assert.equal(ok.status, 200);

  const idol = ok.body.bosses[0].items.find((i) => i.id === 900001);
  // Only Alice appears (using her wishSpec=70 gain of 3.2%); Bob's unranked Shadow off-spec sim does NOT leak into main-spec overview.
  assert.equal(idol.entries.length, 1);
  assert.equal(idol.entries[0].cid, 'halice01');
  assert.equal(idol.entries[0].wishSpec, 70);
  assert.equal(idol.entries[0].gains['raid-myth'].pct, 3.2);

  await loot.close();
});

test('a new season: old sims give no gains, and "ranked" counts this table only', async () => {
  const collab = await makeCollab(); // Alice ranks 900001 and 900002, 900002 is crossed off
  const sim = (extra) => ({
    content: 'raid-myth',
    specId: 66,
    targets: 'st',
    simmedAt: 1790000000000,
    items: { '900001': { gain: 1500, pct: 1.5 } },
    ...extra,
  });
  let record = sim({ old: true });
  let table = null;
  let startAt = 1792000000000; // after Alice's entries
  const overview = createLootOverview({
    team: async () => (await collab.peek('roster', 'team')).data,
    currentSeason: async () => ({ id: 'smid3', label: 'S3', startAt, raids: [1] }),
    table: async () => table,
    sims: { simsOf: async () => ({ halice01: { 'raid-myth.66.st': record } }) },
    collab,
  });
  const tableOf = (items, pending = 0) => ({
    pending,
    raids: [{ id: 1, name: 'R', bosses: [{ journalId: 1, encounterId: 1, name: 'B', items }] }],
  });
  const aliceOf = (body) => body.players[0].chars[0];

  // 900001 is in the table, 900002 is not; the only sim is last season's.
  table = tableOf([{ id: 900001, name: 'Idol' }, { id: 900003, name: 'Cowl' }]);
  let body = await overview.build();
  assert.equal(aliceOf(body).rankedCount, 1);
  assert.equal(aliceOf(body).gotCount, 0, 'the old crossed-off item is not counted');
  assert.equal(aliceOf(body).simAge['raid-myth'], 1790000000000, 'the age still shows');
  assert.equal(body.bosses[0].items[0].entries[0].gains['raid-myth'], null);

  // Touched since the season began, or in a current sim: not old.
  startAt = 1791200000000; // ranked before, crossed off after
  assert.equal(aliceOf(await overview.build()).rankedCount, 2);
  assert.equal(aliceOf(await overview.build()).gotCount, 1);
  startAt = 1792000000000;
  record = sim({ items: { '900002': { gain: 1, pct: 1 } } });
  assert.equal(aliceOf(await overview.build()).gotCount, 1);

  record = sim();
  body = await overview.build();
  assert.equal(body.bosses[0].items[0].entries[0].gains['raid-myth'].pct, 1.5);

  // A table still being built, or an empty one, can't say what is old.
  table = tableOf([{ id: 900001, name: 'Idol' }], 2);
  assert.equal(aliceOf(await overview.build()).rankedCount, 2);
  table = { pending: 0, raids: [] };
  assert.equal(aliceOf(await overview.build()).rankedCount, 2);
});

test('a rank from before the season stays counted when a sim puts it in this raid', async () => {
  const collab = await makeCollab(); // Alice ranks 900001 and 900002
  const item = (instanceId) => ({ gain: 1, pct: 1, instanceId });
  let items;
  const overview = createLootOverview({
    team: async () => (await collab.peek('roster', 'team')).data,
    currentSeason: async () => ({ id: 'smid3', label: 'S3', startAt: 1792000000000, raids: [1] }),
    table: async () => ({
      pending: 0,
      raids: [{ id: 1, name: 'R', bosses: [{ journalId: 1, encounterId: 1, name: 'B', items: [{ id: 900003, name: 'Cowl' }] }] }],
    }),
    sims: { simsOf: async () => ({ halice01: { 'raid-myth.66.st': { content: 'raid-myth', specId: 66, old: true, items } } }) },
    collab,
  });
  const ranked = async () => (await overview.build()).players[0].chars[0].rankedCount;

  items = { '900001': item(1), '900002': item(1) };
  assert.equal(await ranked(), 2);
  items = { '900001': item(99), '900002': item(99) };
  assert.equal(await ranked(), 0);
});

test("a token's row shows the sim of the piece it gives the character's class", async () => {
  const collab = await makeCollab(); // a paladin and a priest
  const dir = tmp();
  const pieces = (first) => ({ set: 1, HEAD: first, SHOULDER: first + 1, CHEST: first + 2, HAND: first + 3, LEGS: first + 4 });
  const entry = { at: 1, next: null, sets: { PALADIN: pieces(910001), PRIEST: pieces(920001) } };
  fs.writeFileSync(path.join(dir, 'tier-sets.json'), JSON.stringify({ v: 1, raids: { '2055-2067': entry } }));
  const sim = (specId, items) => ({ [`raid-myth.${specId}.st`]: { content: 'raid-myth', specId, targets: 'st', simmedAt: 1, items } });
  const row = (pct, ilvl = 341) => ({ gain: pct * 1000, pct, ilvl });
  const overview = createLootOverview({
    dir,
    team: async () => (await collab.peek('roster', 'team')).data,
    table: async () => ({
      pending: 0,
      raids: [{
        id: 1320,
        name: 'The Venomous Abyss',
        bosses: [{ journalId: 1, encounterId: 1, name: 'B', items: [
          { id: 800001, name: 'Helm token', classes: ['PALADIN', 'WARRIOR'], tokenSlot: 'HEAD' },
          { id: 800002, name: 'Curio', classes: [], tokenSlot: 'ANY' },
          { id: 800003, name: 'Some junk', classes: [], tokenSlot: null },
        ] }],
      }],
    }),
    sims: {
      simsOf: async () => ({
        halice01: sim(66, {
          '910001': { ...row(1.5), journalEncounterId: 1 },
          '910003': { ...row(2.5, 347), journalEncounterId: 8 },
          '910005': row(-1),
        }),
        hbob0001: sim(257, { '910001': row(9), '920001': row(0.5) }),
      }),
    },
    collab,
  });
  const gains = (await overview.build()).bosses[0].items.map((it) => it.entries.map((e) => [e.cid, e.gains['raid-myth']]));
  assert.deepEqual(gains, [
    [['halice01', row(1.5)]],
    [['halice01', { ...row(2.5, 347), otherBoss: true }], ['hbob0001', row(0.5)]],
    [],
  ]);
});

test("a raid of the season before, still in the table: its tokens don't show the new season's pieces", async () => {
  const collab = await makeCollab();
  const dir = tmp();
  const entry = { at: 1, next: null, sets: { PALADIN: { HEAD: 910001 } } };
  fs.writeFileSync(path.join(dir, 'tier-sets.json'), JSON.stringify({ v: 1, raids: { '2116-2128': entry } }));
  const raid = (id, journalId) => ({
    id,
    name: `Raid ${id}`,
    bosses: [{ journalId, encounterId: journalId, name: 'B', items: [{ id: id + 800000, name: 'Helm token', classes: ['PALADIN'], tokenSlot: 'HEAD' }] }],
  });
  const overview = createLootOverview({
    dir,
    team: async () => (await collab.peek('roster', 'team')).data,
    table: async () => ({ pending: 0, raids: [raid(1327, 1), raid(1320, 2)] }),
    sims: {
      simsOf: async () => ({
        halice01: { 'raid-myth.66.st': { content: 'raid-myth', specId: 66, targets: 'st', simmedAt: 1, items: { '910001': { gain: 1500, pct: 1.5, ilvl: 341, journalEncounterId: 1 } } } },
      }),
    },
    collab,
  });
  assert.deepEqual((await overview.build()).bosses.map((b) => b.items[0].entries.length), [1, 0]);
});

test('a piece simmed only as a catalyst version says nothing of the token', () => {
  const pieces = { HEAD: 910001, CHEST: 910003 };
  const only = { gain: 0, pct: 0, ilvl: 341, catalyst: { gain: 900, pct: 0.9, source: 7 } };
  const token = (tokenSlot) => ({ id: 800001, classes: [], tokenSlot });
  assert.equal(simItemOf({ items: { '910001': only } }, token('HEAD'), 1, 'PALADIN', pieces), null);
  const worse = { gain: -500, pct: -0.5, ilvl: 341 };
  assert.deepEqual(simItemOf({ items: { '910001': only, '910003': worse } }, token('ANY'), 1, 'PALADIN', pieces), worse);
});
