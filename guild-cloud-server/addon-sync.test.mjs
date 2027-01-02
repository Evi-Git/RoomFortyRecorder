import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCollab } from './collab.mjs';
import { registerRosterTypes } from './roster.mjs';
import { registerLootTypes } from './loot.mjs';
import { registerPlanType } from './plans.mjs';
import { registerAuraType } from './aura-rules.mjs';
import { addonKey, COUNCIL_TTL_MS, createAddonSync, MAX_BUNDLE_CASTS, MAX_BUNDLE_TICKS, planRevOf } from './addon-sync.mjs';
import { until } from './test-helpers.mjs';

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
const setup = async ({ hub = null, timelines = null, extra = {} } = {}) => {
  const storage = tmp();
  const collab = createCollab({ storage, can: collabCan, charactersOf: () => [], now: () => NOW, sweepMs: 3600000, log: () => {} });
  registerRosterTypes(collab);
  registerLootTypes(collab);
  registerPlanType(collab);
  registerAuraType(collab);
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
                { id: 900003, name: 'Synthetic Nullcore', slot: '', itemClass: 15, subclass: 0, classes: ['MAGE', 'PRIEST'], tokenSlot: 'LEGS' },
                { id: 900004, name: 'Synthetic Curio', slot: '', itemClass: 5, subclass: 2, classes: [], tokenSlot: 'ANY' },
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
            // An earlier season's sim (`old`) must not reach the addon.
            'raid-heroic.66.st': { content: 'raid-heroic', specId: 66, targets: 'st', old: true, items: { 900001: { gain: 50, pct: 5 } } },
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
    ...extra,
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
  return { collab, sync, get, post, savedCalls, storage };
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
  // The guild-wide setup has its own tests; the rest must hold nothing of others.
  const { setup: _setup, ...rest } = b.loot;
  const text = JSON.stringify(rest);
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

test('a cast that lasts carries its end and ticks as a fourth value', async () => {
  const cast = (t, extra = {}) => ({ t, spellId: 444001, kind: 'cast', npcId: 1, ...extra });
  const send = async (casts) => {
    const { get } = await setup({ timelines: { savedFor: async () => ({ pullId: 'p1', timeline: { duration: 9999, phases: [], casts, abilities: {} } }) } });
    return (await get('officer')).body.bossTimelines['3001-16'].casts;
  };
  assert.deepEqual(
    await send([
      cast(5, { e: 8, ticks: [6, 7, 8] }),
      { ...cast(20), kind: 'begin' },
      cast(22),
      // A damaged length is no length.
      cast(30, { e: 'x', ticks: [31] }),
      cast(40, { e: 40, ticks: [40] }),
      cast(50, { e: 53 }),
      // Hidden by the fixture plan, ticks and all.
      { t: 60, spellId: 444002, kind: 'cast', npcId: 1, e: 65, ticks: [61, 63, 65] },
    ]),
    [
      [5, 444001, 0, { e: 8, ticks: [6, 7, 8] }],
      [20, 444001, 1],
      [22, 444001],
      [30, 444001],
      [40, 444001],
      [50, 444001, 0, { e: 53 }],
    ],
  );
  // Past the cap a cast keeps its length; a shorter one after it still fits.
  const ticks = (from, n) => Array.from({ length: n }, (_, i) => from + i);
  const full = await send([cast(0, { e: MAX_BUNDLE_TICKS - 5, ticks: ticks(0, MAX_BUNDLE_TICKS - 5) }), cast(3000, { e: 3010, ticks: ticks(3001, 10) }), cast(4000, { e: 4005, ticks: ticks(4001, 5) })]);
  assert.equal(full[0][3].ticks.length, MAX_BUNDLE_TICKS - 5);
  assert.deepEqual(full[1], [3000, 444001, 0, { e: 3010 }]);
  assert.equal(full[2][3].ticks.length, 5);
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
// Only for "nothing more is sent"; what must be sent is waited for with `until`.
const settle = () => new Promise((r) => setTimeout(r, 30));
const hintTo = (hub, to) => until(() => hub.sent.some((s) => s.to === to), `a hint to ${to}`);

test('plan and roster changes broadcast one coalesced hint with no data', async () => {
  const hub = fakeHub();
  // Sent by hand: three edits can take longer than a short batching time.
  const { sync, post } = await setup({ hub, extra: { debounceMs: 60000 } });
  sync.flushHints();
  hub.sent.length = 0;
  await post('officer', 'plan', `3001-16-${WEEK}`, [set(['notes', 'nabc1234', 'text'], 'A')]);
  await post('officer', 'plan', `3001-16-${WEEK}`, [set(['notes', 'nabc1234', 'text'], 'B')]);
  await post('officer', 'roster', 'team', [set(['players', 'pbob0001', 'order'], 3)]);
  sync.flushHints();
  assert.deepEqual(hub.sent, [{ to: '*', event: 'addonBundle', data: { reason: 'plan', reasons: ['plan', 'roster'] } }]);
});

test('a wishlist change tells its owner and lootEdit only', async () => {
  const hub = fakeHub();
  const { post } = await setup({ hub });
  await settle();
  hub.sent.length = 0;
  await post('bob', 'wishlist', 'pbob0001', [set(['chars', 'hbob0001', 'items', '900002'], { rank: 1, note: '', at: NOW })]);
  await hintTo(hub, ids.bob);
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
  await hintTo(hub, ids.alice);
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
  await hintTo(hub, ids.alice);
  await settle();
  assert.deepEqual(hub.sent.map((s) => [s.to, s.event, s.data.reason]), [[ids.alice, 'addonBundle', 'personal']]);
  hub.sent.length = 0;
  await call('alice', 'PUT', { buckets: pb(NOW - 5000) });
  await settle();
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

// ---- loot.setup (6.2a): answer buttons and the council --------------------------

/** The officer gets a card with a main and an alt; `answers` stands in for Discord. */
const councilSetup = async ({ extra = {}, hub = null } = {}) => {
  const clock = { t: NOW };
  const logs = [];
  const calls = [];
  const warmed = [];
  const answers = new Map(Object.values(ids).map((id) => [id, id === ids.officer]));
  const checkUser = async (id, key) => {
    calls.push([id, key]);
    const answer = answers.get(id);
    if (answer instanceof Error) throw answer;
    return typeof answer === 'function' ? answer() : answer;
  };
  const made = await setup({
    hub,
    extra: {
      checkUser,
      warmMemberRoles: async (list) => warmed.push([...list].sort()),
      now: () => clock.t,
      log: (line) => logs.push(line),
      ...extra,
    },
  });
  await made.post('officer', 'roster', 'team', [
    set(['players', 'poffic01'], { name: 'Officerperson', role: 'ranged', discordId: ids.officer, note: '', order: 3 }),
    set(['chars', 'hoffic01'], { player: 'poffic01', name: 'Zedlead', realm: 'Area 52', class: 'MAGE', spec: 62, status: 'main' }),
    set(['chars', 'hoffic02'], { player: 'poffic01', name: 'Aalt', realm: "Zul'jin", class: 'DRUID', spec: 105, status: 'alt' }),
  ]);
  const council = async (user = 'alice') => (await made.get(user)).body.loot.setup.council;
  // Past the shared cache.
  const later = () => {
    clock.t += COUNCIL_TTL_MS;
  };
  return { ...made, clock, logs, calls, warmed, answers, council, later };
};
const OFFICER_KEYS = ['aalt-zuljin', 'zedlead-area52'];
const ALICE_KEYS = ['aegisalt-azjolnerub', 'aegisvow-zuljin'];

test('loot.setup: the answer buttons, and the council, the same for raider and officer', async () => {
  const { get, warmed } = await councilSetup();
  const officer = (await get('officer')).body.loot.setup;
  const raider = (await get('alice')).body.loot.setup;
  assert.deepEqual(raider, officer);
  assert.equal(officer.v, 1);
  assert.deepEqual(
    officer.answers.map((a) => [a.id, a.label, a.short, a.kind, a.on]),
    [
      ['absolute-bis', 'Absolute BIS', 'BIS', 'bis', 'gear'],
      ['major-upgrade', 'Major Upgrade', 'Major', 'upgrade', 'gear'],
      ['minor-upgrade', 'Minor Upgrade', 'Minor', 'upgrade', 'gear'],
      ['1p', '1p', '1p', 'tier', 'token'],
      ['2p', '2p', '2p', 'tier', 'token'],
      ['4p', '4p', '4p', 'tier', 'token'],
      ['catalyze', 'Catalyze', 'Catalyze', 'catalyst', 'token'],
      ['os-m', 'OS/M+', 'OS/M+', 'offspec', 'both'],
      ['tmog', 'Tmog', 'Tmog', 'tmog', 'both'],
      ['pass', 'Pass', 'Pass', 'other', 'both'],
    ],
  );
  // Mains and alts, sorted; only people with lootEdit.
  assert.deepEqual(officer.council, OFFICER_KEYS);
  // Discord is asked for everyone with a character in one go.
  assert.deepEqual(warmed, [[ids.officer, ids.alice, ids.bob].sort()]);
  // No Discord ids and no person names.
  const text = JSON.stringify(officer);
  for (const bad of [...Object.values(ids), 'Officerperson', 'Alice', 'Bob']) assert.ok(!text.includes(bad), bad);
  assert.equal((await get('guest')).body.loot, null);
});

test('loot.setup: a raider gains the setup and nothing else', async () => {
  const { get } = await councilSetup();
  const { setup: added, ...rest } = (await get('alice')).body.loot;
  assert.deepEqual(Object.keys(added).sort(), ['answers', 'council', 'v']);
  assert.deepEqual(rest, {
    scope: 'self',
    season: { id: 'smid2', label: 'Season 2' },
    items: {
      900001: { name: 'Synthetic Idol', slot: 'TRINKET', encounterId: 3001 },
      900002: { name: 'Synthetic Plate', slot: 'CHEST', encounterId: 3001 },
      900003: { name: 'Synthetic Nullcore', slot: '', encounterId: 3001, token: true, classes: ['MAGE', 'PRIEST'], tokenSlot: 'LEGS' },
      900004: { name: 'Synthetic Curio', slot: '', encounterId: 3001, token: true, tokenSlot: 'ANY' },
    },
    chars: {
      halice01: {
        player: 'palice01',
        name: 'Aegisvow',
        realm: "Zul'jin",
        key: 'aegisvow-zuljin',
        spec: 66,
        wishlist: { 900001: { rank: 1, note: 'alice-bis-note' } },
        got: [900002],
        sims: { 66: { 'raid-myth': { st: { 900001: [1200, 1.5] } } } },
        ledger: { count: 1, byKind: { bis: 1 } },
      },
      halice02: {
        player: 'palice01',
        name: 'Aegisalt',
        realm: 'Azjol-Nerub',
        key: 'aegisalt-azjolnerub',
        spec: 73,
        wishlist: {},
        got: [],
        sims: {},
        ledger: { count: 0, byKind: {} },
      },
    },
  });
});

test('loot.setup follows the Loot settings mapping; Pass stays "other"', async () => {
  const hub = fakeHub();
  const { get, post } = await councilSetup({ hub });
  const before = (await get('alice')).body;
  await settle();
  hub.sent.length = 0;
  await post('officer', 'loot', 'settings', [set(['responses', 'minor-upgrade'], 'offspec'), set(['responses', 'pass'], 'bis')]);
  await hintTo(hub, '*');
  const after = (await get('alice')).body;
  const kinds = Object.fromEntries(after.loot.setup.answers.map((a) => [a.id, a.kind]));
  assert.equal(kinds['minor-upgrade'], 'offspec');
  assert.equal(kinds.pass, 'other');
  assert.notEqual(after.bundleHash, before.bundleHash);
  assert.ok(hub.sent.some((s) => s.to === '*' && s.data.reasons.includes('loot')));
});

test('loot.setup council uses real permissions, not the "view as" role', async () => {
  const { sync } = await councilSetup();
  // The owner or an officer viewing as a raider: the caller's can() says raider.
  const { body } = await sync.build(who('officer'), async (key) => caps.alice.includes(key));
  assert.equal(body.loot.scope, 'self');
  assert.deepEqual(body.loot.setup.council, OFFICER_KEYS);
});

test('one council computation serves concurrent and near-simultaneous bundles', async () => {
  const { get, post, calls, clock, later } = await councilSetup();
  await Promise.all([get('alice'), get('officer'), get('bob'), get('alice')]);
  clock.t += COUNCIL_TTL_MS - 1;
  await get('alice');
  assert.equal(calls.length, 3, 'one lookup per person with a character');
  assert.ok(calls.every(([, key]) => key === 'lootEdit'));
  later();
  await get('alice');
  assert.equal(calls.length, 6);
  // A roster change drops the cache at once.
  await post('officer', 'roster', 'team', [set(['chars', 'hoffic02', 'name'], 'Balt')]);
  const b = (await get('alice')).body;
  assert.deepEqual(b.loot.setup.council, ['balt-zuljin', 'zedlead-area52']);
  assert.equal(calls.length, 9);
});

test('loot.setup council keeps the last known answer when Discord cannot say, and logs once', async () => {
  const { answers, council, later, logs } = await councilSetup();
  assert.deepEqual(await council(), OFFICER_KEYS);

  answers.set(ids.officer, null);
  answers.set(ids.alice, new Error('boom'));
  later();
  assert.deepEqual(await council(), OFFICER_KEYS, 'the officer stays; a never-known yes is not invented');
  later();
  assert.deepEqual(await council(), OFFICER_KEYS);
  assert.equal(logs.filter((l) => l.includes('Loot council')).length, 1);
  assert.ok(!logs.join(' ').includes(ids.officer));

  // Back again: a real "no" removes them, and a new outage is logged anew.
  answers.set(ids.officer, false);
  answers.set(ids.alice, false);
  later();
  assert.deepEqual(await council(), []);
  answers.set(ids.officer, null);
  later();
  assert.deepEqual(await council(), [], 'the last known answer is now "no"');
  assert.equal(logs.filter((l) => l.includes('Loot council')).length, 2);
});

test('loot.setup council does not wait forever for Discord', async () => {
  const { answers, council, later } = await councilSetup({ extra: { councilLookupMs: 20 } });
  assert.deepEqual(await council(), OFFICER_KEYS);
  answers.set(ids.officer, () => new Promise(() => {}));
  later();
  assert.deepEqual(await council(), OFFICER_KEYS);
});

test('a permission change that alters the council reaches everyone; one that does not, only that person', async () => {
  const hub = fakeHub();
  const { sync, council, answers } = await councilSetup({ hub });
  await council();
  await settle();
  hub.sent.length = 0;

  // Nothing about the council changed: the person alone, and no broadcast.
  sync.invalidate('permissions', [ids.bob]);
  await hintTo(hub, ids.bob);
  await settle();
  assert.deepEqual(hub.sent.map((s) => s.to), [ids.bob]);

  hub.sent.length = 0;
  answers.set(ids.alice, true);
  sync.invalidate('permissions', [ids.alice]); // well inside the cache time
  await hintTo(hub, '*');
  await settle();
  assert.deepEqual(hub.sent.filter((s) => s.to === '*'), [
    { to: '*', event: 'addonBundle', data: { reason: 'permissions', reasons: ['permissions'] } },
  ]);
  assert.deepEqual(await council('bob'), [...OFFICER_KEYS, ...ALICE_KEYS].sort());
});

test('a role change nothing announced is broadcast by the next recompute', async () => {
  const hub = fakeHub();
  const { council, answers, later } = await councilSetup({ hub });
  await council();
  await settle();
  hub.sent.length = 0;

  later();
  await council();
  await settle();
  assert.deepEqual(hub.sent, [], 'same list: silence');

  answers.set(ids.officer, false);
  later();
  assert.deepEqual(await council(), []);
  await hintTo(hub, '*');
  await settle();
  assert.deepEqual(hub.sent.map((s) => [s.to, s.data.reason]), [['*', 'permissions']]);
});

test('a permission change before any known council tells everyone', async () => {
  const hub = fakeHub();
  const { sync } = await councilSetup({ hub });
  await settle();
  hub.sent.length = 0;
  sync.invalidate('permissions', [ids.alice]);
  await hintTo(hub, '*');
  assert.ok(hub.sent.some((s) => s.to === '*' && s.data.reason === 'permissions'));
});

test('a slow answer from before a permission change does not overwrite the newer one', async () => {
  const { sync, answers, council, later } = await councilSetup();
  await council();
  later();
  let release;
  answers.set(ids.officer, () => new Promise((resolve) => { release = resolve; }));
  const stale = council();
  await until(() => release, 'the slow lookup to start');
  answers.set(ids.officer, false);
  sync.invalidate('permissions', [ids.officer]);
  assert.deepEqual(await council(), []);
  release(true);
  await stale;
  answers.set(ids.officer, null);
  later();
  assert.deepEqual(await council(), [], 'last known is the newer "no"');
});

test('a document that cannot be read fails the bundle instead of emptying it', async () => {
  const { weekOf } = await import('./plans.mjs');
  const plan = `3001-16-${weekOf(NOW)}`;
  // A folder where the file should be: a read error like a locked file.
  for (const [type, id] of [['roster', 'team'], ['plan', plan], ['loot', 'settings']]) {
    const storage = tmp();
    fs.mkdirSync(path.join(storage, 'docs', type, `${id}.json`), { recursive: true });
    const lines = [];
    const collab = createCollab({ storage, can: collabCan, charactersOf: () => [], now: () => NOW, sweepMs: 3600000, log: (l) => lines.push(l) });
    registerRosterTypes(collab);
    registerPlanType(collab);
    registerLootTypes(collab);
    const loot = { table: async () => null };
    const sync = createAddonSync({ collab, loot, now: () => NOW, log: (l) => lines.push(l) });
    const res = { writeHead() {}, end() {} };
    await sync.handle({ method: 'GET', headers: {} }, res, ['bundle'], { json, fail, person: who('officer'), can: () => true, guild: 'G' });
    assert.equal(res.status, 500, `${type}: ${JSON.stringify(res.body)}`);
    assert.ok(lines.some((l) => l.includes(`Could not read ${type}/${id}`)), lines.join('\n'));
    // Other readers of peek still get "no document".
    assert.equal(await collab.peek(type, id), null);
    await collab.close();
  }
});

test('bundle: a styled cooldown and note arrive as stored', async () => {
  const { full } = JSON.parse(fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), '../tools/addon/plan-look-contract.json'), 'utf8'));
  const { post, get } = await setup();
  await post('officer', 'plan', `3001-16-${WEEK}`, [
    set(['cds', 'cfull001'], { row: 'rabc1234', ...full.cd }),
    set(['cds', 'citem001'], { row: 'rabc1234', ...full.item }),
    set(['notes', 'nfull001'], full.note),
  ]);
  const plan = (await get('officer')).body.plans[0];
  assert.deepEqual(plan.cds.cfull001, { row: 'rabc1234', ...full.cd });
  assert.deepEqual(plan.cds.citem001, { row: 'rabc1234', ...full.item });
  assert.deepEqual(plan.notes.nfull001, full.note);
});

test('bundle: timer lengths go with planView, for bosses without a plan too', async () => {
  const learned = { '3999-15': { pulls: 2, lengths: [[20, 1100001, 0, 6, 6, 1]], phases: [] } };
  const { get } = await setup({ extra: { timerLengths: { bundlePart: async () => learned } } });
  const before = await get('officer');
  assert.deepEqual(before.body.timerLengths, learned);
  // Without planView it is empty, and a failing store leaves it empty too.
  const none = await setup({ extra: { canUser: async () => false, timerLengths: { bundlePart: async () => learned } } });
  const res = {};
  await none.sync.handle({ method: 'GET', headers: {} }, res, ['bundle'], { json, fail, person: who('alice'), can: async () => false });
  assert.deepEqual(res.body.timerLengths, {});
  const broken = await setup({ extra: { timerLengths: { bundlePart: async () => { throw new Error('disk'); } } } });
  const kept = await broken.get('officer');
  assert.equal(kept.status, 200);
  assert.deepEqual(kept.body.timerLengths, {});
  learned['3999-15'].pulls = 3;
  assert.notEqual((await get('officer')).body.bundleHash, before.body.bundleHash);
});

test('bundle: pace as the contract gives it, only with planView, and its hint', async () => {
  const { pace } = JSON.parse(fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), '../tools/addon/pace-contract.json'), 'utf8'));
  const hub = fakeHub();
  const { get, sync } = await setup({ hub, extra: { pace: { bundlePart: async () => structuredClone(pace) }, debounceMs: 60000 } });
  const first = await get('bob');
  assert.deepEqual(first.body.pace, pace);
  assert.equal((await get('bob', { 'if-none-match': first.headers.ETag })).status, 304);
  assert.deepEqual((await get('guest')).body.pace, {});
  sync.flushHints();
  hub.sent.length = 0;
  sync.invalidate('pace');
  sync.flushHints();
  assert.deepEqual(hub.sent, [{ to: '*', event: 'addonBundle', data: { reason: 'pace', reasons: ['pace'] } }]);
  // A problem with it never costs anyone their plans.
  const broken = await setup({ extra: { pace: { bundlePart: async () => { throw new Error('disk'); } } } });
  const kept = await broken.get('officer');
  assert.deepEqual([kept.status, kept.body.pace, kept.body.plans.length], [200, {}, 2]);
});

// ---- Aura sounds ----------------------------------------------------------------

const AURA_CONTRACT = JSON.parse(fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), '../tools/addon/aura-rules-contract.json'), 'utf8'));
const AURAS = AURA_CONTRACT.sample;
const postAuras = async (post, sample = AURAS) => {
  for (const [id, data] of Object.entries(sample.docs)) {
    const ops = Object.entries(data).flatMap(([section, rules]) => Object.entries(rules).map(([ruleId, rule]) => set([section, ruleId], rule)));
    // eslint-disable-next-line no-await-in-loop -- four docs, in order
    if (ops.length) await post('officer', 'auras', id, ops);
  }
};

test('bundle: aura sounds as the contract gives them, only with planView', async () => {
  const { post, get } = await setup();
  const before = (await get('alice')).body;
  assert.deepEqual(before.auraRules, {});
  await postAuras(post);
  const after = (await get('alice')).body;
  assert.equal(JSON.stringify(after.auraRules), JSON.stringify(AURAS.auraRules));
  assert.notEqual(after.bundleHash, before.bundleHash);
  assert.equal((await get('alice')).body.bundleHash, after.bundleHash);
  assert.deepEqual((await get('guest')).body.auraRules, {});
});

test('bundle: pictures as the contract gives them', async () => {
  const { post, get } = await setup();
  await postAuras(post, AURA_CONTRACT.pictures.sample);
  assert.equal(JSON.stringify((await get('alice')).body.auraRules), JSON.stringify(AURA_CONTRACT.pictures.sample.auraRules));
  assert.deepEqual((await get('guest')).body.auraRules, {});
});

test('bundle: an aura doc that cannot be read fails the bundle', async () => {
  const { get, storage } = await setup();
  fs.mkdirSync(path.join(storage, 'docs', 'auras'), { recursive: true });
  fs.writeFileSync(path.join(storage, 'docs', 'auras', '3009.json'), JSON.stringify({ version: 'x' }));
  assert.equal((await get('alice')).status, 500);
});

test('an aura sound change tells everyone', async () => {
  const hub = fakeHub();
  const { post, sync } = await setup({ hub, extra: { debounceMs: 60000 } });
  sync.flushHints();
  hub.sent.length = 0;
  await post('officer', 'auras', 'always', [set(['rules', 'uabc1234'], AURAS.docs.always.rules.ubloodlust)]);
  sync.flushHints();
  assert.deepEqual(hub.sent, [{ to: '*', event: 'addonBundle', data: { reason: 'auras', reasons: ['auras'] } }]);
});
