import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createCollab } from './collab.mjs';
import { registerRosterTypes } from './roster.mjs';
import {
  WISHLIST_TYPE,
  LOOT_TYPE,
  SETTINGS_ID,
  LIMITS,
  registerLootTypes,
  createLoot,
  createJsonStore,
  targetsOf,
  simKey,
  parseSimKey,
  slotGroup,
  contentOfDifficulty,
  responseKey,
  kindOf,
  seasonAt,
  settingsWithDefaults,
  authorizeSettingsOp,
  validateWishlistOp,
  validateSettingsOp,
  DEFAULT_RESPONSES,
  CONTENTS,
  KINDS,
} from './loot.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rf-loot-'));
const set = (p, value) => ({ op: 'set', path: p, value });
const del = (p) => ({ op: 'del', path: p });

const ids = { officer: '10000000001', evi: '10000000002', bob: '10000000003', denied: '10000000009' };
const caps = {
  officer: ['rosterView', 'rosterEdit', 'lootView', 'lootEdit'],
  evi: ['rosterView', 'lootView'],
  bob: ['rosterView', 'lootView'],
  denied: ['rosterView'],
};
const who = (name) => ({ discordId: ids[name], userName: name, owner: false });
const can = async (person, key) => (caps[person.userName] ?? []).includes(key);
const json = (res, status, body) => {
  res.status = status;
  res.body = body;
};
const readBody = async (req) => req.body ?? {};

const makeCollab = () => {
  const collab = createCollab({ storage: tmp(), can, charactersOf: () => [], sweepMs: 3600000, log: () => {} });
  registerRosterTypes(collab);
  registerLootTypes(collab);
  return collab;
};
let opCounter = 0;
const post = async (collab, user, type, id, ops) => {
  const res = {};
  opCounter += 1;
  await collab.handle({ method: 'POST', url: '/x', body: { opId: `op-${opCounter}`, ops } }, res, [type, id, 'ops'], {
    readBody,
    json,
    fail: (r, status, error) => json(r, status, { error }),
    person: who(user),
  });
  return res;
};
const get = async (collab, user, type, id) => {
  const res = {};
  await collab.handle({ method: 'GET', url: '/x' }, res, [type, id], {
    readBody,
    json,
    fail: (r, status, error) => json(r, status, { error }),
    person: who(user),
  });
  return res;
};

/** Evi's card (pevi0001) with two characters, Bob's (pbob0001) with one. */
const seeded = async () => {
  const collab = makeCollab();
  const card = (name, discordId, order) => ({ name, role: 'healer', discordId, note: '', order });
  const char = (player, name) => ({ player, name, realm: 'Zuljin', class: 'PRIEST', spec: 257, status: 'main' });
  const r = await post(collab, 'officer', 'roster', 'team', [
    set(['players', 'pevi0001'], card('Evi', ids.evi, 1)),
    set(['players', 'pbob0001'], card('Bob', ids.bob, 2)),
    set(['chars', 'hevi0001'], char('pevi0001', 'Evipriest')),
    set(['chars', 'hevi0002'], char('pevi0001', 'Evipaladin')),
    set(['chars', 'hbob0001'], char('pbob0001', 'Bobmage')),
  ]);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return collab;
};
const entry = (rank, extra = {}) => ({ rank, note: '', at: 1765000000000, ...extra });
const emptyChar = { items: {}, got: {}, want: {} };

// ---- Pure helpers ---------------------------------------------------------------------

test('target buckets, sim keys and slot groups', () => {
  assert.equal(targetsOf(1), 'st');
  assert.equal(targetsOf(2), '2t');
  assert.equal(targetsOf(5), 'aoe');
  assert.equal(targetsOf(undefined), 'st');
  assert.equal(simKey({ content: 'raid-myth', specId: 66, targets: 'st' }), 'raid-myth.66.st');
  assert.deepEqual(parseSimKey('mplus.257.aoe'), { content: 'mplus', specId: 257, targets: 'aoe' });
  assert.equal(parseSimKey('raid-normal.66.st'), null);
  assert.equal(parseSimKey('raid-myth.0.st'), null);
  assert.equal(parseSimKey('raid-myth.66.st/..'), null);
  assert.equal(slotGroup('trinket2'), 'trinket');
  assert.equal(slotGroup('finger1'), 'finger');
  assert.equal(slotGroup('main_hand'), 'main_hand');
});

test('Raidbots difficulty strings map by suffix', () => {
  assert.equal(contentOfDifficulty('raid-voidforged-myth'), 'raid-myth');
  assert.equal(contentOfDifficulty('raid-heroic'), 'raid-heroic');
  assert.equal(contentOfDifficulty('raid-normal'), null);
  assert.equal(contentOfDifficulty('dungeon-mythic'), null);
  assert.equal(contentOfDifficulty(undefined), null);
});

test('RCLC responses: system ids first, then the normalized text; responseID alone never decides', () => {
  assert.equal(responseKey('OS/M+'), 'os-m');
  assert.equal(responseKey('  Absolute BIS '), 'absolute-bis');
  assert.equal(responseKey('Mainspec/Need'), 'mainspec-need');
  // responseID "1" means four different buttons in RM40's export.
  assert.equal(kindOf({ response: 'Absolute BIS', responseID: '1' }), 'bis');
  assert.equal(kindOf({ response: 'Mainspec/Need', responseID: '1' }), 'upgrade');
  assert.equal(kindOf({ response: '1p', responseID: '1' }), 'tier');
  assert.equal(kindOf({ response: 'Catalyze', responseID: '4' }), 'catalyst');
  assert.equal(kindOf({ response: 'Off-Spec', responseID: '4' }), 'offspec');
  assert.equal(kindOf({ response: 'Bonus Loot', responseID: 'BONUSROLL' }), 'bonus');
  assert.equal(kindOf({ response: 'Personal Loot - Non tradeable', responseID: 'PL' }), 'personal');
  assert.equal(kindOf({ response: 'Something new', responseID: '9' }), 'other');
  assert.equal(kindOf({ response: 'Something new' }, { 'something-new': 'tmog' }), 'tmog');
  assert.equal(kindOf({ response: 'Tmog' }, { tmog: 'nonsense' }), 'other');
});

test('seasons: the latest one that has started', () => {
  const settings = settingsWithDefaults({
    seasons: { s1: { label: 'S1', startAt: 100, raids: [1] }, s2: { label: 'S2', startAt: 200, raids: [2, 3] } },
  });
  assert.equal(seasonAt(settings, 50), null);
  assert.equal(seasonAt(settings, 150).id, 's1');
  assert.deepEqual(seasonAt(settings, 250), { id: 's2', label: 'S2', startAt: 200, raids: [2, 3] });
  const defaults = settingsWithDefaults(undefined);
  assert.deepEqual(defaults.contents, { 'raid-myth': true, 'raid-heroic': true, mplus: true });
  assert.equal(defaults.responses['os-m'], 'offspec');
  assert.equal(settingsWithDefaults({ contents: { mplus: false } }).contents.mplus, false);
});

test('wishlist op shapes', () => {
  assert.equal(validateWishlistOp(set(['chars', 'hevi0001'], emptyChar)), true);
  assert.equal(validateWishlistOp(set(['chars', 'hevi0001', 'items', '268202'], entry(1))), true);
  assert.equal(validateWishlistOp(set(['chars', 'hevi0001', 'items', '268202'], entry(1, { spec: 257 }))), true);
  assert.equal(validateWishlistOp(set(['chars', 'hevi0001', 'items', '268202', 'rank'], 3)), true);
  assert.equal(validateWishlistOp(del(['chars', 'hevi0001', 'items', '268202', 'spec'])), true);
  assert.notEqual(validateWishlistOp(del(['chars', 'hevi0001', 'items', '268202', 'rank'])), true);
  assert.notEqual(validateWishlistOp(set(['chars', 'hevi0001', 'items', '268202'], entry(6))), true);
  assert.notEqual(validateWishlistOp(set(['chars', 'hevi0001', 'items', '268202'], { ...entry(1), by: 'x' })), true);
  assert.notEqual(validateWishlistOp(set(['chars', 'hevi0001', 'items', '268202'], entry(1, { note: 'x'.repeat(121) }))), true);
  assert.equal(validateWishlistOp(set(['chars', 'hevi0001', 'got', '268202'], 1765000000000)), true);
  assert.equal(validateWishlistOp(set(['chars', 'hevi0001', 'want', '2895'], 'mythic')), true);
  assert.notEqual(validateWishlistOp(set(['chars', 'hevi0001', 'want', '2895'], 'normal')), true);
  assert.notEqual(validateWishlistOp(set(['chars', 'nope', 'items', '1'], entry(1))), true);
  assert.notEqual(validateWishlistOp(set(['chars', 'hevi0001', 'items', '0'], entry(1))), true);
  assert.notEqual(validateWishlistOp(set(['v'], 2)), true);
  assert.notEqual(validateWishlistOp({ op: 'inc', path: ['chars', 'hevi0001', 'items', '1', 'rank'], value: 1 }), true);
  const tooMany = Object.fromEntries(Array.from({ length: LIMITS.itemsPerChar + 1 }, (_, i) => [String(i + 1), entry(1)]));
  assert.notEqual(validateWishlistOp(set(['chars', 'hevi0001', 'items'], tooMany)), true);
});

test('settings: sims for raiders and Heroic item levels', async () => {
  assert.equal(settingsWithDefaults(undefined).simRaiders, false);
  assert.deepEqual(settingsWithDefaults(undefined).simLevelsHeroic, {});
  const saved = settingsWithDefaults({ sims: { raiders: true }, simLevelsHeroic: { 1320: { ilvl: 690 } } });
  assert.deepEqual([saved.simRaiders, saved.simWeekly, saved.simLevels, saved.simLevelsHeroic], [true, false, {}, { 1320: { ilvl: 690 } }]);

  assert.equal(validateSettingsOp(set(['sims', 'raiders'], true)), true);
  assert.notEqual(validateSettingsOp(set(['sims', 'raiders'], 'yes')), true);
  assert.notEqual(validateSettingsOp(del(['sims', 'raiders'])), true);
  assert.equal(validateSettingsOp(set(['simLevelsHeroic', '1320'], { ilvl: 690, bosses: { 2895: 694 } })), true);
  assert.equal(validateSettingsOp(del(['simLevelsHeroic', '1320'])), true);
  assert.notEqual(validateSettingsOp(set(['simLevelsHeroic', '1320'], { ilvl: 'high' })), true);
  assert.notEqual(validateSettingsOp(set(['simLevelsHeroic', 'x'], { ilvl: 690 })), true);

  const full = Object.fromEntries(Array.from({ length: LIMITS.seasons * LIMITS.raidsPerSeason }, (_, i) => [i + 1, { ilvl: 1 }]));
  const may = (key) =>
    authorizeSettingsOp({}, set(['simLevelsHeroic', key], { ilvl: 1 }), { id: SETTINGS_ID, data: { simLevelsHeroic: full } }, { can: async () => true });
  assert.equal(await may('9999'), 'Too many entries');
  assert.equal(await may('1'), true);
});

test('settings op shapes', () => {
  assert.equal(validateSettingsOp(set(['contents', 'mplus'], false)), true);
  assert.notEqual(validateSettingsOp(set(['contents', 'raid-normal'], true)), true);
  assert.equal(validateSettingsOp(set(['seasons', 'smid2'], { label: 'Midnight S2', startAt: 1765000000000, raids: [1320, 1317] })), true);
  assert.notEqual(validateSettingsOp(set(['seasons', 'smid2'], { label: '', startAt: 1, raids: [] })), true);
  assert.notEqual(validateSettingsOp(set(['seasons', 'smid2'], { label: 'x', startAt: 1, raids: [1, 1] })), true);
  assert.notEqual(validateSettingsOp(set(['seasons', 'smid2'], { label: 'x', startAt: 1, raids: [1, 2, 3, 4, 5, 6, 7] })), true);
  assert.equal(validateSettingsOp(set(['responses', 'os-m'], 'offspec')), true);
  assert.notEqual(validateSettingsOp(set(['responses', 'OS-M'], 'offspec')), true, 'keys are normalized');
  assert.notEqual(validateSettingsOp(set(['responses', 'os-m'], 'loot')), true);
  assert.equal(validateSettingsOp(del(['responses', 'os-m'])), true);
});

// ---- Documents ----------------------------------------------------------------------------

test('wishlist/<pid>: a raider sees and edits only their own card; officers see and edit everyone', async () => {
  const collab = await seeded();
  // Evi adds her character and ranks an item.
  let r = await post(collab, 'evi', WISHLIST_TYPE, 'pevi0001', [
    set(['chars', 'hevi0001'], emptyChar),
    set(['chars', 'hevi0001', 'items', '268202'], entry(1, { note: 'BiS trinket' })),
    set(['chars', 'hevi0001', 'want', '2895'], 'both'),
  ]);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await get(collab, 'evi', WISHLIST_TYPE, 'pevi0001')).body.data.chars.hevi0001.items['268202'].rank, 1);

  // Bob can't see or change Evi's.
  assert.equal((await get(collab, 'bob', WISHLIST_TYPE, 'pevi0001')).status, 403);
  r = await post(collab, 'bob', WISHLIST_TYPE, 'pevi0001', [set(['chars', 'hevi0001', 'items', '1'], entry(2))]);
  assert.equal(r.status, 403);
  // Nor put his own character on Evi's list, or Evi's character on his.
  r = await post(collab, 'bob', WISHLIST_TYPE, 'pbob0001', [set(['chars', 'hevi0001'], emptyChar)]);
  assert.equal(r.status, 403);
  // Without lootView: nothing.
  assert.equal((await get(collab, 'denied', WISHLIST_TYPE, 'pbob0001')).status, 403);

  // Officers: everyone's.
  assert.equal((await get(collab, 'officer', WISHLIST_TYPE, 'pevi0001')).status, 200);
  r = await post(collab, 'officer', WISHLIST_TYPE, 'pbob0001', [set(['chars', 'hbob0001'], emptyChar)]);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  // ...but still only characters that are on that card.
  r = await post(collab, 'officer', WISHLIST_TYPE, 'pbob0001', [set(['chars', 'hevi0002'], emptyChar)]);
  assert.equal(r.status, 403);

  // An item field on an item that isn't there, or a section of a character that isn't there.
  r = await post(collab, 'evi', WISHLIST_TYPE, 'pevi0001', [set(['chars', 'hevi0001', 'items', '999', 'rank'], 2)]);
  assert.equal(r.status, 403);
  r = await post(collab, 'evi', WISHLIST_TYPE, 'pevi0001', [set(['chars', 'hevi0002', 'items', '999'], entry(2))]);
  assert.equal(r.status, 403);
  // Cross it off, then remove the character.
  r = await post(collab, 'evi', WISHLIST_TYPE, 'pevi0001', [set(['chars', 'hevi0001', 'got', '268202'], 1765000000001)]);
  assert.equal(r.status, 200);
  r = await post(collab, 'evi', WISHLIST_TYPE, 'pevi0001', [del(['chars', 'hevi0001'])]);
  assert.equal(r.status, 200);
  // A card id that isn't a player id is not a wishlist.
  assert.notEqual((await get(collab, 'officer', WISHLIST_TYPE, 'settings')).status, 200);
});

test('wishlist limits: items per character', async () => {
  const collab = await seeded();
  const items = Object.fromEntries(Array.from({ length: LIMITS.itemsPerChar }, (_, i) => [String(1000 + i), entry(3)]));
  let r = await post(collab, 'evi', WISHLIST_TYPE, 'pevi0001', [set(['chars', 'hevi0001'], { ...emptyChar, items })]);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await post(collab, 'evi', WISHLIST_TYPE, 'pevi0001', [set(['chars', 'hevi0001', 'items', '5'], entry(1))]);
  assert.equal(r.status, 403);
  assert.match(r.body.error, /At most 80 items/);
  // Changing an existing one is fine.
  r = await post(collab, 'evi', WISHLIST_TYPE, 'pevi0001', [set(['chars', 'hevi0001', 'items', '1000', 'rank'], 1)]);
  assert.equal(r.status, 200);
});

test('loot/settings: everyone with lootView reads it (with defaults); only lootEdit changes it', async () => {
  const collab = await seeded();
  const first = await get(collab, 'bob', LOOT_TYPE, SETTINGS_ID);
  assert.equal(first.status, 200);
  assert.equal(first.body.data.responses['absolute-bis'], 'bis');
  assert.equal((await get(collab, 'denied', LOOT_TYPE, SETTINGS_ID)).status, 403);
  assert.equal((await get(collab, 'officer', LOOT_TYPE, 'other')).status, 403);
  let r = await post(collab, 'bob', LOOT_TYPE, SETTINGS_ID, [set(['contents', 'mplus'], false)]);
  assert.equal(r.status, 403);
  r = await post(collab, 'officer', LOOT_TYPE, SETTINGS_ID, [
    set(['contents', 'mplus'], false),
    set(['seasons', 'smid2'], { label: 'Midnight S2', startAt: 1765000000000, raids: [1320, 1317, 1324] }),
  ]);
  assert.equal(r.status, 200, JSON.stringify(r.body));
});

// ---- The module ------------------------------------------------------------------------------

test('notify: the owner and lootEdit holders who are connected, ids only', async () => {
  const sent = [];
  const hub = {
    connections: () => [{ discordId: ids.evi }, { discordId: ids.bob }, { discordId: ids.officer }, { discordId: ids.officer }],
    sendTo: (id, event, data) => {
      sent.push([id, event, data]);
      return 1;
    },
  };
  const canUser = async (id, key) => key === 'lootEdit' && id === ids.officer;
  const loot = createLoot({ storage: tmp(), collab: null, hub, canUser });
  await loot.notify('lootSims', { cid: 'hevi0001' }, [ids.evi]);
  assert.deepEqual(sent.map(([id]) => id).sort(), [ids.evi, ids.officer].sort());
  assert.ok(sent.every(([, event, data]) => event === 'lootSims' && JSON.stringify(data) === '{"cid":"hevi0001"}'));
  sent.length = 0;
  await loot.notify('lootSims', { cid: 'x' }, new Map([[ids.evi, { cid: 'hevi0001' }], ['20000000000', { cid: 'y' }]]));
  assert.deepEqual(sent.map(([id, , { cid }]) => `${id} ${cid}`).sort(), [`${ids.evi} hevi0001`, `${ids.officer} x`].sort());
  sent.length = 0;
  await loot.notify('lootSims', { cid: 'x' }, ['20000000000']); // owner not connected
  assert.deepEqual(sent.map(([id]) => id), [ids.officer]);
  await loot.close();
});

test("a roster card's discordId moving or clearing drops the old member's wishlist subscriptions", async () => {
  let players = { pevi0001: { discordId: ids.evi }, pbob0001: { discordId: ids.bob } };
  const listeners = [];
  const revalidated = [];
  const collab = {
    peek: async (type, id) => (type === 'roster' && id === 'team' ? { data: { players } } : null),
    onCommit: (fn) => {
      listeners.push(fn);
      return () => {};
    },
    revalidate: async (id) => {
      revalidated.push(id);
      return 0;
    },
  };
  const loot = createLoot({ storage: tmp(), collab });
  players = { pevi0001: { discordId: ids.bob }, pbob0001: { discordId: null } };
  listeners.forEach((fn) => fn({ type: 'roster', id: 'team', version: 2 }));
  await loot.onRosterChange();
  assert.deepEqual(revalidated.sort(), [ids.evi, ids.bob].sort());
  revalidated.length = 0;
  listeners.forEach((fn) => fn({ type: 'plan', id: 'x', version: 1 }));
  await loot.onRosterChange();
  assert.deepEqual(revalidated, [], 'nothing moved');
  await loot.close();
});

const fakeJournal = ({ calls = [] } = {}) => ({
  instance: async (id) => {
    calls.push(['instance', id]);
    if (id === 1320) return { id: 1320, name: 'The Venomous Abyss', encounters: [{ id: 2895, name: "Ula'tek" }, { id: 2896, name: 'Second Boss' }] };
    if (id === 1317) return { id: 1317, name: 'The Tidebound Grotto', encounters: [{ id: 2890, name: 'Grotto Boss' }] };
    return null;
  },
  encounterLoot: async (id) => {
    calls.push(['loot', id]);
    if (id === 2895) return { journalId: 2895, name: "Ula'tek", instance: { id: 1320, name: 'The Venomous Abyss' }, items: [{ id: 268202, name: 'Blade' }, { id: 271465, name: 'Helm' }] };
    if (id === 2896) return { journalId: 2896, name: 'Second Boss', instance: { id: 1320, name: 'The Venomous Abyss' }, items: [{ id: 268300, name: 'Ring' }] };
    if (id === 2890) return { journalId: 2890, name: 'Grotto Boss', instance: { id: 1317, name: 'The Tidebound Grotto' }, items: [] };
    return null;
  },
  items: async (itemIds) => ({
    items: Object.fromEntries(
      itemIds.filter((id) => id !== 268300).map((id) => [id, { name: `Item ${id}`, quality: 'EPIC', slot: 'TRINKET', icon: 'inv_x', itemClass: 4, subclass: 0, mainStats: ['int'], ...(id === 271465 ? { itemClass: 15, classes: ['MAGE'], tokenSlot: 'HEAD' } : {}) }]),
    ),
    pending: itemIds.includes(268300) ? 1 : 0,
  }),
  journalIdOf: async (name) => (name === "Ula'tek" ? 2895 : null),
});

test('loot table: the zone raid when no season is set, combat ids matched, item details and pending', async () => {
  const lootJournal = {
    journal: fakeJournal(),
    season: { zone: async () => ({ id: 50, name: 'The Venomous Abyss', encounters: [{ id: 3492, name: "Ula'tek" }, { id: 3493, name: 'Second Boss' }] }) },
    journalIdOf: () => null,
  };
  const collab = await seeded();
  const loot = createLoot({ storage: tmp(), collab, pullDesk: () => ({ lootJournal }) });
  const t = await loot.table();
  assert.equal(t.season, null);
  assert.equal(t.raids.length, 1);
  assert.equal(t.raids[0].name, 'The Venomous Abyss');
  assert.deepEqual(t.raids[0].bosses.map((b) => [b.journalId, b.encounterId, b.name]), [
    [2895, 3492, "Ula'tek"],
    [2896, 3493, 'Second Boss'],
  ]);
  assert.equal(t.raids[0].bosses[0].items[0].slot, 'TRINKET');
  assert.deepEqual(t.raids[0].bosses[0].items[0].mainStats, ['int']);
  assert.equal('tokenSlot' in t.raids[0].bosses[0].items[0], false, 'gear has no token fields');
  const { classes, tokenSlot } = t.raids[0].bosses[0].items[1];
  assert.deepEqual([classes, tokenSlot], [['MAGE'], 'HEAD']);
  assert.equal(t.raids[0].bosses[1].items[0].name, 'Ring', 'not fetched yet: the journal name');
  assert.equal(t.raids[0].bosses[1].items[0].slot, '');
  assert.equal(t.pending, 1);
  await loot.close();
});

test('loot table: the season in Loot settings decides the raids, and the GET route answers it', async () => {
  const lootJournal = { journal: fakeJournal(), season: { zone: async () => null }, journalIdOf: () => null };
  const collab = await seeded();
  const r = await post(collab, 'officer', LOOT_TYPE, SETTINGS_ID, [
    set(['seasons', 'smid2'], { label: 'Midnight S2', startAt: 1000, raids: [1320, 1317, 4242] }),
  ]);
  assert.equal(r.status, 200);
  const loot = createLoot({ storage: tmp(), collab, pullDesk: () => ({ lootJournal }) });
  const res = {};
  await loot.handle({ method: 'GET' }, res, ['table'], {
    json,
    fail: (x, status, error) => json(x, status, { error }),
    url: new URL('http://x/table'),
    can: async () => false,
  });
  assert.equal(res.status, 200);
  assert.equal(res.body.season.id, 'smid2');
  assert.deepEqual(res.body.raids.map((x) => x.id), [1320, 1317, 4242]);
  assert.deepEqual(res.body.raids[2].bosses, [], 'a raid the journal does not know');
  assert.equal(res.body.raids[0].bosses[0].encounterId, null, 'no zone: no combat id');
  // Unknown sub-route answers 404; /sims and /overview are implemented (overview requires lootEdit).
  const r404 = {};
  await loot.handle({ method: 'GET' }, r404, ['nope'], { json, fail: (x, status, error) => json(x, status, { error }) });
  assert.equal(r404.status, 404);
  const rSims = {};
  await loot.handle({ method: 'GET' }, rSims, ['sims'], {
    json,
    fail: (x, status, error) => json(x, status, { error }),
    person: who('officer'),
    can: async () => true,
  });
  assert.equal(rSims.status, 200);
  const rOverviewDenied = {};
  await loot.handle({ method: 'GET' }, rOverviewDenied, ['overview'], {
    json,
    fail: (x, status, error) => json(x, status, { error }),
    person: who('raider'),
    can: async () => false,
  });
  assert.equal(rOverviewDenied.status, 403);
  const rOverview = {};
  await loot.handle({ method: 'GET' }, rOverview, ['overview'], {
    json,
    fail: (x, status, error) => json(x, status, { error }),
    person: who('officer'),
    can: async () => true,
  });
  assert.equal(rOverview.status, 200);
  await loot.close();
});

test('createJsonStore: updates one at a time, writes, and reads back', async () => {
  const dir = tmp();
  const file = path.join(dir, 'loot', 'sims.json');
  const store = createJsonStore({ file, initial: () => ({ v: 1, sims: {} }), gapMs: 5 });
  await Promise.all(
    Array.from({ length: 10 }, (_, i) =>
      store.update((v) => ({ ...v, sims: { ...v.sims, [`h${i}`]: i } })),
    ),
  );
  await store.flush();
  const again = createJsonStore({ file });
  const value = await again.read();
  assert.equal(Object.keys(value.sims).length, 10);
  assert.equal(value.v, 1);
});

test("the app's mirror (src/renderer/loot/model.ts) has the same limits, contents, kinds and response map", () => {
  const model = fs.readFileSync(new URL('../src/renderer/loot/model.ts', import.meta.url), 'utf8');
  const block = (name) => {
    const start = model.indexOf(`export const ${name}`);
    assert.ok(start >= 0, name);
    return model.slice(start, model.indexOf('};', start) + 2);
  };
  const limits = block('LOOT_LIMITS');
  for (const [key, value] of Object.entries(LIMITS)) assert.match(limits, new RegExp(`\\b${key}: ${value},`), `LOOT_LIMITS.${key}`);
  const responses = block('DEFAULT_RESPONSES');
  const pairs = [...responses.matchAll(/'?([a-z0-9-]+)'?: '([a-z]+)'/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(Object.fromEntries(pairs), DEFAULT_RESPONSES);
  const list = (name) => {
    const start = model.indexOf(`export const ${name}:`);
    return [...model.slice(start, model.indexOf('];', start)).matchAll(/'([a-z-]+)'/g)].map((m) => m[1]);
  };
  assert.deepEqual(list('CONTENTS'), CONTENTS);
  assert.deepEqual(list('KINDS'), KINDS);
});

test('createJsonStore: a file that cannot be read is never replaced by an empty value', async (t) => {
  const file = path.join(tmp(), 'ledger.json');
  fs.writeFileSync(file, JSON.stringify({ v: 1, rows: { a: 1 } }));
  const real = fsp.readFile;
  let busy = true;
  t.mock.method(fsp, 'readFile', async (...args) => {
    if (busy && args[0] === file) throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' });
    return real(...args);
  });
  const logs = [];
  const store = createJsonStore({ file, initial: () => ({ v: 1, rows: {} }), gapMs: 5, log: (m) => logs.push(m) });
  await assert.rejects(store.read(), /EBUSY/);
  await assert.rejects(store.update((v) => ({ ...v, rows: { b: 2 } })), /EBUSY/);
  await store.flush();
  assert.equal(logs.length, 1, 'logged once, not per request');
  busy = false;
  assert.deepEqual((await store.read()).rows, { a: 1 });
  await store.flush();
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).rows, { a: 1 });
});

test('loot table: a raid or boss Blizzard does not know is not "still loading", a failed one is', async () => {
  const collab = await seeded();
  await post(collab, 'officer', LOOT_TYPE, SETTINGS_ID, [set(['seasons', 'smid2'], { label: 'S2', startAt: 1000, raids: [1317, 4242] })]);
  const journal = fakeJournal();
  journal.items = async () => ({ items: {}, pending: 0 });
  journal.encounterLoot = async () => null;
  const tableWith = async () => {
    const loot = createLoot({ storage: tmp(), collab, pullDesk: () => ({ lootJournal: { journal, season: { zone: async () => null }, journalIdOf: () => null } }) });
    const t = await loot.table();
    await loot.close();
    return t;
  };
  const known = await tableWith();
  assert.equal(known.pending, 0);
  assert.deepEqual(known.raids.map((r) => r.missing ?? false), [false, true]);
  journal.instance = async () => {
    throw new Error('Blizzard is down');
  };
  const down = await tableWith();
  assert.equal(down.pending, 2);
  assert.equal(down.raids.some((r) => r.missing), false);
});

test('loot table: a season edit answers the new season, also while a build is running', async () => {
  const collab = await seeded();
  const save = (id, raids) => post(collab, 'officer', LOOT_TYPE, SETTINGS_ID, [set(['seasons', id], { label: id, startAt: id === 'smid2' ? 1000 : 2000, raids })]);
  await save('smid2', [1317]);
  const journal = fakeJournal();
  journal.items = async () => ({ items: {}, pending: 0 });
  const loot = createLoot({ storage: tmp(), collab, pullDesk: () => ({ lootJournal: { journal, season: { zone: async () => null }, journalIdOf: () => null } }) });
  assert.equal((await loot.table()).season.id, 'smid2');
  await save('smid3', [1317]);
  assert.equal((await loot.table()).season.id, 'smid3', 'same raids, new season');

  const instance = journal.instance;
  let release;
  const held = new Promise((r) => (release = r));
  journal.instance = async (id) => {
    if (id === 1317) await held;
    return instance(id);
  };
  const running = loot.table({ refresh: true });
  await new Promise((r) => setTimeout(r, 20));
  await save('smid3', [1320]);
  const edited = loot.table({ refresh: true });
  await new Promise((r) => setTimeout(r, 20));
  release();
  assert.deepEqual((await edited).raids.map((r) => r.id), [1320]);
  await running;
  assert.deepEqual((await loot.table()).raids.map((r) => r.id), [1320]);
  await loot.close();
});

test('loot table: a Refresh that fails for a boss keeps its saved drops and stays pending', async () => {
  const collab = await seeded();
  await post(collab, 'officer', LOOT_TYPE, SETTINGS_ID, [set(['seasons', 'smid2'], { label: 'S2', startAt: 1000, raids: [1320] })]);
  const journal = fakeJournal();
  journal.items = async () => ({ items: {}, pending: 0 });
  const saved = journal.encounterLoot;
  journal.encounterLoot = async (id, { refresh } = {}) => {
    if (refresh && id === 2896) throw new Error('timeout');
    return saved(id);
  };
  const loot = createLoot({ storage: tmp(), collab, pullDesk: () => ({ lootJournal: { journal, season: { zone: async () => null }, journalIdOf: () => null } }) });
  const t = await loot.table({ refresh: true });
  assert.deepEqual(t.raids[0].bosses.map((b) => b.items?.length), [2, 1]);
  assert.equal(t.pending, 1);
  await loot.close();
});
