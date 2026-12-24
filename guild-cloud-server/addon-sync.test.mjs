import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCollab } from './collab.mjs';
import { registerRosterTypes } from './roster.mjs';
import { registerLootTypes } from './loot.mjs';
import { registerPlanType } from './plans.mjs';
import { addonKey, createAddonSync, MAX_BUNDLE_CASTS, planRevOf } from './addon-sync.mjs';

// Synthetic fixtures only: no real raiders, logs or reports.
const NOW = Date.UTC(2026, 11, 16, 12); // Wednesday: raid week 2026-12-15
const WEEK = '2026-12-15';
const NEXT = '2026-12-22';
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rf-addon-sync-'));
const set = (p, value) => ({ op: 'set', path: p, value });

const ids = { officer: '50000000001', alice: '50000000002', bob: '50000000003', guest: '50000000004' };
const caps = {
  officer: ['planView', 'planEditAll', 'rosterView', 'rosterEdit', 'lootView', 'lootEdit'],
  alice: ['planView', 'rosterView', 'lootView'],
  bob: ['planView', 'lootView'],
  guest: [],
};
const who = (name) => ({ discordId: ids[name], userName: name, owner: false });
const nameOf = (discordId) => Object.keys(ids).find((k) => ids[k] === discordId);
const collabCan = async (person, key) => (caps[person.userName] ?? []).includes(key);
const json = (res, status, body, headers = {}) => {
  res.status = status;
  res.body = body;
  res.headers = headers;
};
const fail = (res, status, error) => json(res, status, { error });
const readBody = async (req) => req.body ?? {};

let opCounter = 0;
const setup = async ({ hub = null, timelines = null } = {}) => {
  const collab = createCollab({ storage: tmp(), can: collabCan, charactersOf: () => [], now: () => NOW, sweepMs: 3600000, log: () => {} });
  registerRosterTypes(collab);
  registerLootTypes(collab);
  registerPlanType(collab);
  const post = async (user, type, id, ops) => {
    const res = {};
    opCounter += 1;
    await collab.handle({ method: 'POST', url: '/x', body: { opId: `as-op-${opCounter}`, ops } }, res, [type, id, 'ops'], {
      readBody,
      json,
      fail,
      person: who(user),
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
  };
  await post('officer', 'roster', 'team', [
    set(['players', 'palice01'], { name: 'Alice', role: 'tank', discordId: ids.alice, note: 'private officer note', order: 1 }),
    set(['players', 'pbob0001'], { name: 'Bob', role: 'healer', discordId: ids.bob, note: '', order: 2 }),
    set(['chars', 'halice01'], { player: 'palice01', name: 'Aegisvow', realm: "Zul'jin", class: 'PALADIN', spec: 66, status: 'main' }),
    set(['chars', 'halice02'], { player: 'palice01', name: 'Aegisalt', realm: 'Azjol-Nerub', class: 'WARRIOR', spec: 73, status: 'alt' }),
    set(['chars', 'hbob0001'], { player: 'pbob0001', name: 'Lumenmend', realm: "Zul'jin", class: 'PRIEST', spec: 257, status: 'main' }),
  ]);
  await post('alice', 'wishlist', 'palice01', [
    set(['chars', 'halice01'], { items: { 900001: { rank: 1, note: 'alice-bis-note', at: NOW } }, got: { 900002: NOW }, want: {} }),
  ]);
  await post('bob', 'wishlist', 'pbob0001', [
    set(['chars', 'hbob0001'], { items: { 900001: { rank: 2, note: 'bob-secret-note', at: NOW, spec: 256 } }, got: {}, want: {} }),
  ]);
  const plan = `3001-16-${WEEK}`;
  await post('officer', 'plan', plan, [
    set(['rows', 'rabc1234'], { name: 'Aegisvow', realm: "Zul'jin", class: 'PALADIN', spec: 'Protection', order: 1, inactive: false }),
    set(['cds', 'cabc1234'], { row: 'rabc1234', spellId: 31821, t: 42.5, note: 'aura on soak' }),
    set(['notes', 'nabc1234'], { t: 30, text: 'Spread', who: 'all' }),
    set(['abilities', '444001'], { kind: 'raid' }),
    set(['abilities', '444002'], { kind: 'other', hidden: true }),
    set(['timeline'], { pullId: 'pull-chosen' }),
  ]);
  await post('officer', 'plan', `3001-16-${NEXT}`, [set(['notes', 'nnext123'], { t: 10, text: 'Next week', who: 'all' })]);
  // An old week is never shipped.
  await post('officer', 'plan', '3001-16-2026-12-08', [set(['notes', 'nold1234'], { t: 10, text: 'Old week', who: 'all' })]);

  const loot = {
    table: async () => ({
      season: { id: 'smid2', label: 'Season 2' },
      raids: [
        {
          id: 1320,
          name: 'Synthetic Vault',
          bosses: [
            {
              encounterId: 3001,
              items: [
                { id: 900001, name: 'Synthetic Idol', slot: 'TRINKET', itemClass: 4, subclass: 0 },
                { id: 900002, name: 'Synthetic Plate', slot: 'CHEST', itemClass: 4, subclass: 4 },
                { id: 900003, name: 'Synthetic Nullcore', slot: '', itemClass: 15, subclass: 0 },
                { id: 900004, name: 'Synthetic Curio', slot: '', itemClass: 5, subclass: 2 },
              ],
            },
          ],
        },
      ],
    }),
    sims: {
      simsOf: async (cids) => {
        const all = {
          halice01: {
            'raid-myth.66.st': { content: 'raid-myth', specId: 66, targets: 'st', items: { 900001: { gain: 1200, pct: 1.5 } } },
            'mplus.66.st': { content: 'mplus', specId: 66, targets: 'st', items: { 900001: { gain: 9, pct: 9 } } },
          },
          hbob0001: { 'raid-myth.257.st': { content: 'raid-myth', specId: 257, targets: 'st', items: { 900001: { gain: 777, pct: 7.77 } } } },
        };
        const out = {};
        for (const cid of cids) if (all[cid]) out[cid] = all[cid];
        return out;
      },
    },
    ledger: {
      rowsOf: async () => [
        { cid: 'halice01', kind: 'bis' },
        { cid: 'hbob0001', kind: 'upgrade' },
        { cid: 'hbob0001', kind: 'tier' },
      ],
    },
  };
  const casts = [
    { t: 5, spellId: 444001, kind: 'cast', npcId: 1 },
    { t: 6, spellId: 444002, kind: 'cast', npcId: 1 },
    { t: 7, spellId: 444003, kind: 'begin', npcId: 1 },
  ];
  const savedCalls = [];
  const bossTimelines = timelines ?? {
    savedFor: async (encounterId, difficultyId, pullId) => {
      savedCalls.push([encounterId, difficultyId, pullId]);
      return {
        pullId: pullId ?? 'pull-newest',
        timeline: {
          v: 1,
          pullId: pullId ?? 'pull-newest',
          encounterId,
          duration: 300,
          phases: [{ n: 1, t: 0, label: 'Phase 1' }, { n: 2, t: 120, label: 'Phase 2' }],
          casts,
          abilities: { 444001: { name: 'Raid Pulse', npcId: 1, count: 1 }, 444002: { name: 'Hidden', npcId: 1, count: 1 }, 444003: { name: 'Begin', npcId: 1, count: 1 } },
          npcs: {},
        },
      };
    },
  };
  const sync = createAddonSync({
    collab,
    loot,
    bossTimelines,
    hub,
    canUser: async (discordId, key) => (caps[nameOf(discordId)] ?? []).includes(key),
    now: () => NOW,
    debounceMs: 5,
    log: () => {},
  });
  const get = async (user, headers = {}) => {
    const res = {
      writeHead(status, h) {
        this.status = status;
        this.headers = h;
      },
      end() {
        this.ended = true;
      },
    };
    await sync.handle({ method: 'GET', headers }, res, ['bundle'], {
      json,
      fail,
      person: who(user),
      can: async (key) => (caps[user] ?? []).includes(key),
    });
    return res;
  };
  return { collab, sync, get, post, savedCalls };
};

test('addonKey matches Blizzard normalized realms (spaces, apostrophes, hyphens dropped)', () => {
  assert.equal(addonKey('Aegisvow', "Zul'jin"), 'aegisvow-zuljin');
  assert.equal(addonKey('Aegisalt', 'Azjol-Nerub'), 'aegisalt-azjolnerub');
  assert.equal(addonKey('Solo', 'Area 52'), 'solo-area52');
  assert.equal(addonKey('Solo', ''), 'solo');
  // Lua 5.1 strlower is ASCII-only: accented capitals must stay untouched.
  assert.equal(addonKey('Ålexa', 'Area 52'), 'Ålexa-area52');
  assert.equal(addonKey('Évoker', 'Ärea-52'), 'Évoker-Ärea52');
});

test('planRev grows with updatedAt and breaks ties on version', () => {
  assert.ok(planRevOf({ updatedAt: 2000, version: 1 }) > planRevOf({ updatedAt: 1999, version: 999 }));
  assert.ok(planRevOf({ updatedAt: 2000, version: 6 }) > planRevOf({ updatedAt: 2000, version: 5 }));
  assert.ok(Number.isSafeInteger(planRevOf({ updatedAt: Date.UTC(2200, 0, 1), version: 999 })));
  assert.equal(planRevOf({}), 0);
});

test('officer bundle: this and next week plans, timeline, roster and the whole team loot', async () => {
  const { get, savedCalls } = await setup();
  const res = await get('officer');
  assert.equal(res.status, 200);
  const b = res.body;
  assert.equal(b.schemaVersion, 1);
  assert.equal(b.week, WEEK);
  assert.equal(b.generatedAt, NOW);
  assert.match(b.bundleHash, /^[0-9a-f]{32}$/);
  assert.equal(res.headers.ETag, `"${b.bundleHash}"`);
  assert.match(res.headers['Cache-Control'], /private/);

  assert.deepEqual(b.plans.map((p) => p.planId), [`3001-16-${NEXT}`, `3001-16-${WEEK}`].sort());
  const plan = b.plans.find((p) => p.week === WEEK);
  assert.equal(plan.encounterId, 3001);
  assert.equal(plan.difficultyId, 16);
  assert.equal(plan.timelinePullId, 'pull-chosen');
  assert.ok(plan.planRev > NOW * 1000 - 1, 'planRev carries updatedAt ms');
  assert.equal(plan.rows.rabc1234.key, 'aegisvow-zuljin');
  assert.deepEqual(plan.cds.cabc1234, { row: 'rabc1234', spellId: 31821, t: 42.5, note: 'aura on soak' });

  // The current week's plan picks the pull; hidden abilities are dropped.
  assert.deepEqual(savedCalls, [[3001, 16, 'pull-chosen']]);
  const tl = b.bossTimelines['3001-16'];
  assert.equal(tl.pullId, 'pull-chosen');
  assert.deepEqual(tl.casts, [[5, 444001], [7, 444003, 1]]);
  assert.equal(tl.abilities['444001'].kind, 'raid');
  assert.equal(tl.abilities['444002'], undefined);
  assert.equal(tl.phases.length, 2);

  assert.deepEqual(b.roster.players.palice01, { name: 'Alice', role: 'tank' });
  assert.equal(b.roster.byCharacterKey['aegisalt-azjolnerub'], 'palice01');
  assert.ok(!JSON.stringify(b.roster).includes(ids.alice), 'no discord ids in the roster');
  assert.ok(!JSON.stringify(b).includes('private officer note'));

  assert.equal(b.loot.scope, 'guild');
  assert.deepEqual(Object.keys(b.loot.chars).sort(), ['halice01', 'halice02', 'hbob0001']);
  assert.equal(b.loot.items[900003].token, true);
  assert.equal(b.loot.items[900004].token, true);
  assert.equal(b.loot.items[900001].token, undefined);
  assert.deepEqual(b.loot.chars.hbob0001.wishlist['900001'], { rank: 2, note: 'bob-secret-note', spec: 256 });
  assert.deepEqual(b.loot.chars.hbob0001.ledger, { count: 2, byKind: { upgrade: 1, tier: 1 } });
  assert.deepEqual(b.loot.chars.halice01.sims, { 66: { 'raid-myth': { st: { 900001: [1200, 1.5] } } } }, 'raid sims only');
  assert.deepEqual(b.loot.chars.halice01.got, [900002]);
  assert.deepEqual(b.timerOverrides, {});
});

test('lootView bundle holds only the caller\'s own characters (server-side privacy)', async () => {
  const { get } = await setup();
  const res = await get('alice');
  const b = res.body;
  assert.equal(b.loot.scope, 'self');
  assert.deepEqual(Object.keys(b.loot.chars).sort(), ['halice01', 'halice02']);
  const text = JSON.stringify(b.loot);
  assert.ok(!text.includes('bob-secret-note'), 'no teammate wishlist note');
  assert.ok(!text.includes('Lumenmend'), 'no teammate character');
  assert.ok(!text.includes('777'), 'no teammate sim');
  assert.ok(!text.includes('upgrade') && !text.includes('tier'), 'no teammate ledger');
  assert.deepEqual(b.loot.chars.halice01.ledger, { count: 1, byKind: { bis: 1 } });
  // The item table is the same for everyone with lootView.
  assert.equal(Object.keys(b.loot.items).length, 4);
});

test('lootView without a roster card gets no characters at all', async () => {
  const { get, post } = await setup();
  // Bob loses his card's discord link: nothing is his any more.
  await post('officer', 'roster', 'team', [set(['players', 'pbob0001', 'discordId'], '59999999999')]);
  const b = (await get('bob')).body;
  assert.deepEqual(b.loot.chars, {});
  assert.equal(b.roster, null, 'no rosterView');
});

test('each part needs its own capability', async () => {
  const { get } = await setup();
  const b = (await get('guest')).body;
  assert.deepEqual(b.plans, []);
  assert.deepEqual(b.bossTimelines, {});
  assert.equal(b.roster, null);
  assert.equal(b.loot, null);
});

test('ETag: same data answers 304, a change gives a new hash', async () => {
  const { get, post } = await setup();
  const first = await get('alice');
  const again = await get('alice', { 'if-none-match': first.headers.ETag });
  assert.equal(again.status, 304);
  assert.equal(again.ended, true);
  assert.equal(again.body, undefined);
  assert.equal((await get('alice', { 'if-none-match': `W/${first.headers.ETag}, "other"` })).status, 304);
  assert.equal((await get('alice', { 'if-none-match': '"stale"' })).status, 200);

  await post('officer', 'plan', `3001-16-${WEEK}`, [set(['notes', 'nabc1234', 'text'], 'Stack')]);
  const after = await get('alice', { 'if-none-match': first.headers.ETag });
  assert.equal(after.status, 200);
  assert.notEqual(after.body.bundleHash, first.body.bundleHash);
  const before = first.body.plans.find((p) => p.week === WEEK).planRev;
  assert.ok(after.body.plans.find((p) => p.week === WEEK).planRev > before, 'planRev only grows');
});

test('different callers get different hashes for different data', async () => {
  const { get } = await setup();
  assert.notEqual((await get('alice')).body.bundleHash, (await get('officer')).body.bundleHash);
});

test('casts are capped per timeline', async () => {
  const many = Array.from({ length: MAX_BUNDLE_CASTS + 50 }, (_, i) => ({ t: i, spellId: 444001, kind: 'cast', npcId: 1 }));
  const { get } = await setup({
    timelines: { savedFor: async () => ({ pullId: 'p1', timeline: { duration: 9999, phases: [], casts: many, abilities: {} } }) },
  });
  const tl = (await get('officer')).body.bossTimelines['3001-16'];
  assert.equal(tl.casts.length, MAX_BUNDLE_CASTS);
  assert.equal(tl.truncated, true);
});

test('hidden casts past the cap do not mark a timeline truncated', async () => {
  const visible = Array.from({ length: MAX_BUNDLE_CASTS }, (_, i) => ({ t: i, spellId: 444001, kind: 'cast', npcId: 1 }));
  const hiddenTail = Array.from({ length: 30 }, (_, i) => ({ t: MAX_BUNDLE_CASTS + i, spellId: 444002, kind: 'cast', npcId: 1 }));
  // 444002 is hidden by the fixture plan.
  const { get } = await setup({
    timelines: { savedFor: async () => ({ pullId: 'p1', timeline: { duration: 9999, phases: [], casts: [...visible, ...hiddenTail], abilities: {} } }) },
  });
  const tl = (await get('officer')).body.bossTimelines['3001-16'];
  assert.equal(tl.casts.length, MAX_BUNDLE_CASTS);
  assert.equal(tl.truncated, false);
});

test('a missing timeline or a failing one leaves the part empty, not the bundle', async () => {
  const { get } = await setup({ timelines: { savedFor: async () => { throw new Error('disk'); } } });
  const res = await get('officer');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.bossTimelines, {});
});

test('wrong path and method', async () => {
  const { sync } = await setup();
  const res = {};
  await sync.handle({ method: 'GET', headers: {} }, res, ['nope'], { json, fail, person: who('alice'), can: async () => true });
  assert.equal(res.status, 404);
  const res2 = {};
  await sync.handle({ method: 'POST', headers: {} }, res2, ['bundle'], { json, fail, person: who('alice'), can: async () => true });
  assert.equal(res2.status, 405);
});

// ---- SSE hints ----------------------------------------------------------------

const fakeHub = () => {
  const sent = [];
  return {
    sent,
    connections: () => Object.values(ids).map((discordId) => ({ discordId })),
    sendTo: (to, event, data) => sent.push({ to, event, data }),
    broadcast: (event, data) => sent.push({ to: '*', event, data }),
  };
};
const settle = () => new Promise((r) => setTimeout(r, 30));

test('plan and roster changes broadcast one coalesced hint with no data', async () => {
  const hub = fakeHub();
  const { post } = await setup({ hub });
  await settle();
  hub.sent.length = 0;
  await post('officer', 'plan', `3001-16-${WEEK}`, [set(['notes', 'nabc1234', 'text'], 'A')]);
  await post('officer', 'plan', `3001-16-${WEEK}`, [set(['notes', 'nabc1234', 'text'], 'B')]);
  await post('officer', 'roster', 'team', [set(['players', 'pbob0001', 'order'], 3)]);
  await settle();
  assert.deepEqual(hub.sent, [{ to: '*', event: 'addonBundle', data: { reason: 'plan', reasons: ['plan', 'roster'] } }]);
});

test('a wishlist change tells its owner and lootEdit only', async () => {
  const hub = fakeHub();
  const { post } = await setup({ hub });
  await settle();
  hub.sent.length = 0;
  await post('bob', 'wishlist', 'pbob0001', [set(['chars', 'hbob0001', 'items', '900002'], { rank: 1, note: '', at: NOW })]);
  await settle();
  assert.deepEqual(hub.sent.map((s) => s.to).sort(), [ids.bob, ids.officer].sort());
  assert.ok(hub.sent.every((s) => s.event === 'addonBundle' && s.data.reason === 'loot'));
  assert.ok(!JSON.stringify(hub.sent).includes('pbob0001'), 'no ids in the hint');
});

test('loot sims/ledger notifications reuse their recipients', async () => {
  const hub = fakeHub();
  const { sync } = await setup({ hub });
  await settle();
  hub.sent.length = 0;
  sync.onLootNotify('lootSims', [ids.alice, ids.officer]);
  sync.onLootNotify('lootWishlists', [ids.bob]); // not an addon change on its own
  await settle();
  assert.deepEqual(hub.sent.map((s) => s.to).sort(), [ids.alice, ids.officer].sort());
  sync.close();
});

// ---- Personal layer ------------------------------------------------------------

const personalSetup = async ({ hub = null } = {}) => {
  const { createPersonal } = await import('./personal.mjs');
  const personal = createPersonal({ storage: tmp(), now: () => NOW, log: () => {} });
  const collab = createCollab({ storage: tmp(), can: collabCan, charactersOf: () => [], now: () => NOW, sweepMs: 3600000, log: () => {} });
  registerRosterTypes(collab);
  registerPlanType(collab);
  const sync = createAddonSync({ collab, hub, personal, canUser: async () => false, now: () => NOW, debounceMs: 5, log: () => {} });
  const call = async (user, method, body, headers = {}, rest = ['personal']) => {
    const res = {
      writeHead(status, h) {
        this.status = status;
        this.headers = h;
      },
      end() {},
    };
    await sync.handle({ method, headers, body }, res, rest, {
      json,
      fail,
      readBody,
      guild: 'g1',
      person: who(user),
      can: async (key) => (caps[user] ?? []).includes(key),
    });
    return res;
  };
  return { sync, call, personal };
};
const pb = (rev, id = 'cd:a') => ({ '3009-16': { rev, overrides: { [id]: { muted: true } }, custom: [] } });

test('personal: GET empty carries an owner; PUT then GET return the doc', async () => {
  const { call } = await personalSetup();
  const empty = await call('alice', 'GET');
  assert.equal(empty.status, 200);
  assert.deepEqual(empty.body.personal.buckets, {});
  assert.equal(empty.body.personal.rev, 0);
  assert.match(empty.body.personal.owner, /^[0-9a-f]{12}$/);
  const put = await call('alice', 'PUT', { buckets: pb(NOW - 1000) });
  assert.equal(put.status, 200);
  assert.deepEqual(put.body.personal.buckets, pb(NOW - 1000));
  assert.equal(put.body.personal.rev, NOW - 1000);
  assert.deepEqual((await call('alice', 'GET')).body.personal, put.body.personal);
});

test('personal: bundle holds only the caller\'s doc, even under X-View-As-Role', async () => {
  const { call } = await personalSetup();
  await call('alice', 'PUT', { buckets: pb(NOW - 1000, 'cd:alice') });
  const a = await call('alice', 'GET', undefined, {}, ['bundle']);
  assert.deepEqual(Object.keys(a.body.personal.buckets), ['3009-16']);
  assert.ok(a.body.personal.buckets['3009-16'].overrides['cd:alice']);
  const b = await call('bob', 'GET', undefined, {}, ['bundle']);
  assert.deepEqual(b.body.personal.buckets, {});
  assert.notEqual(b.body.personal.owner, a.body.personal.owner);
  assert.ok(!JSON.stringify(b.body).includes('cd:alice'));
  const viewAs = await call('alice', 'GET', undefined, { 'x-view-as-role': 'Raider' }, ['bundle']);
  assert.deepEqual(viewAs.body.personal, a.body.personal);
  // A caller with no Discord id gets no personal section and cannot use the routes.
  const res = {};
  await sync_noId(res);
  async function sync_noId(r) {
    const { sync } = await personalSetup();
    await sync.handle({ method: 'GET', headers: {} }, r, ['personal'], { json, fail, readBody, person: { userName: 'x' }, can: async () => true });
  }
  assert.equal(res.status, 403);
});

test('personal: the ETag changes after a PUT', async () => {
  const { call } = await personalSetup();
  const before = await call('alice', 'GET', undefined, {}, ['bundle']);
  await call('alice', 'PUT', { buckets: pb(NOW - 1000) });
  const after = await call('alice', 'GET', undefined, {}, ['bundle']);
  assert.notEqual(before.headers.ETag, after.headers.ETag);
  const cached = await call('alice', 'GET', undefined, { 'if-none-match': after.headers.ETag }, ['bundle']);
  assert.equal(cached.status, 304);
});

test('personal: hint goes to the caller only, once, and not on a no-op PUT', async () => {
  const hub = fakeHub();
  const { call } = await personalSetup({ hub });
  await call('alice', 'PUT', { buckets: pb(NOW - 1000) });
  await new Promise((r) => setTimeout(r, 40));
  assert.deepEqual(hub.sent.map((s) => [s.to, s.event, s.data.reason]), [[ids.alice, 'addonBundle', 'personal']]);
  hub.sent.length = 0;
  await call('alice', 'PUT', { buckets: pb(NOW - 5000) });
  await new Promise((r) => setTimeout(r, 40));
  assert.deepEqual(hub.sent, []);
});

test('personal: bad body is 400, over cap is 413 with the message, bad method 405', async () => {
  const { call } = await personalSetup();
  assert.equal((await call('alice', 'PUT', {})).status, 400);
  assert.equal((await call('alice', 'PUT', { buckets: { bad: {} } })).status, 400);
  const { OVER_CAP_MESSAGE: msg } = await import('./personal.mjs');
  const custom = Array.from({ length: 1000 }, (_, i) => ({ id: `p${i}`, kind: 'line', source: 'paste', at: 1, baseRev: 1, text: 'x'.repeat(500) }));
  const big = await call('alice', 'PUT', { buckets: { '1-1': { rev: NOW - 1, overrides: {}, custom } } });
  assert.equal(big.status, 413);
  assert.equal(big.body.error, msg);
  assert.deepEqual((await call('alice', 'GET')).body.personal.buckets, {});
  assert.equal((await call('alice', 'POST', {})).status, 405);
});

test('a document that cannot be read fails the bundle instead of emptying it', async () => {
  const { weekOf } = await import('./plans.mjs');
  const plan = `3001-16-${weekOf(NOW)}`;
  // A folder where the file should be: a read error like a locked file.
  for (const [type, id] of [['roster', 'team'], ['plan', plan]]) {
    const storage = tmp();
    fs.mkdirSync(path.join(storage, 'docs', type, `${id}.json`), { recursive: true });
    const lines = [];
    const collab = createCollab({ storage, can: collabCan, charactersOf: () => [], now: () => NOW, sweepMs: 3600000, log: (l) => lines.push(l) });
    registerRosterTypes(collab);
    registerPlanType(collab);
    const sync = createAddonSync({ collab, now: () => NOW, log: (l) => lines.push(l) });
    const res = { writeHead() {}, end() {} };
    await sync.handle({ method: 'GET', headers: {} }, res, ['bundle'], { json, fail, person: who('officer'), can: () => true, guild: 'G' });
    assert.equal(res.status, 500, `${type}: ${JSON.stringify(res.body)}`);
    assert.ok(lines.some((l) => l.includes(`Could not read ${type}/${id}`)), lines.join('\n'));
    // Other readers of peek still get "no document".
    assert.equal(await collab.peek(type, id), null);
    await collab.close();
  }
});
