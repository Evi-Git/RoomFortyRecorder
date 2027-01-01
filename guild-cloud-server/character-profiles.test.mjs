import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCharacterProfiles, realmSlug, parseEquipment, parseRaiderio, vaultOf, gearFromLog, missingOf, parseSimCharacter } from './character-profiles.mjs';
import { rawPrep } from './consumables.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rf-prof-'));
const reply = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers });
const KEYS = { GUILD_CLOUD_BLIZZARD_CLIENT_ID: 'id', GUILD_CLOUD_BLIZZARD_CLIENT_SECRET: 'secret' };

test('realmSlug', () => {
  const cases = {
    'Area 52': 'area-52', Area52: 'area-52', "Zul'jin": 'zuljin', 'Twisting Nether': 'twisting-nether', TwistingNether: 'twisting-nether',
    'Azjol-Nerub': 'azjol-nerub', "Lightning'sBlade": 'lightnings-blade', "Kel'Thuzad": 'kelthuzad', KelThuzad: 'kelthuzad', Illidan: 'illidan', MoonGuard: 'moon-guard',
    "Lightning's Blade": 'lightnings-blade', '  Stormrage ': 'stormrage', '': '',
    'Altar of Storms': 'altar-of-storms', AltarOfStorms: 'altar-of-storms', altarofstorms: 'altar-of-storms',
    "Al'Akir": 'alakir', "Ahn'Qiraj": 'ahnqiraj', 'Pozzo dell\'Eternità': 'pozzo-delleternita', 'Confrérie du Thorium': 'confrerie-du-thorium', 'Festung der Stürme': 'festung-der-sturme',
  };
  for (const [input, want] of Object.entries(cases)) assert.equal(realmSlug(input), want, input);
});

const ITEM = (slot, extra = {}) => ({ slot: { type: slot }, item: { id: 100 }, level: { value: 700 }, name: 'Thing', quality: { type: 'EPIC' }, inventory_type: { type: 'X' }, ...extra });

test('parseEquipment: enchants, sockets, gems, tier, track', () => {
  const gear = parseEquipment({
    equipped_items: [
      ITEM('SHIRT'),
      ITEM('HEAD', { enchantments: [{ display_string: 'Enchanted: Big +100', enchantment_slot: { type: 'PERMANENT' } }], sockets: [{ item: { id: 1 } }, {}], set: { item_set: { name: 'Tier' } }, name_description: { display_string: 'Hero 4/6' } }),
      ITEM('NECK', { sockets: [{ item: { id: 1 } }] }),
      ITEM('CHEST'),
      ITEM('BACK', { set: { item_set: { name: 'x' } } }),
      ITEM('MAIN_HAND', { enchantments: [{ display_string: 'Oil', enchantment_slot: { type: 'TEMPORARY' } }], name_description: { display_string: 'Crafted' } }),
      ITEM('OFF_HAND', { inventory_type: { type: 'SHIELD' } }),
    ],
  });
  const by = Object.fromEntries(gear.map((g) => [g.slot, g]));
  assert.equal(gear.length, 6); // no shirt
  assert.equal(by.HEAD.enchant, 'Big +100');
  assert.equal(by.HEAD.track, 'Hero 4/6');
  assert.equal(by.HEAD.tier, true);
  assert.equal(by.HEAD.sockets, 2);
  assert.equal(by.HEAD.gems, 1);
  assert.equal(by.CHEST.enchant, null);
  assert.equal(by.BACK.tier, false);
  assert.equal(by.NECK.enchantable, false);
  assert.equal(by.MAIN_HAND.enchant, null); // oil is temporary
  assert.equal(by.MAIN_HAND.track, null);
  assert.equal(by.OFF_HAND.enchantable, false); // a shield
  assert.deepEqual(missingOf(gear), { enchants: ['CHEST', 'MAIN_HAND'], sockets: 1 });
  assert.deepEqual(parseEquipment(null), []);
});

test('parseRaiderio and vaultOf', () => {
  const p = parseRaiderio({
    mythic_plus_scores_by_season: [{ scores: { all: 2999.6 } }],
    raid_progression: { old: { summary: '8/8 N', total_bosses: 8, normal_bosses_killed: 8 }, current: { summary: '6/8 M', total_bosses: 8, normal_bosses_killed: 8, heroic_bosses_killed: 8, mythic_bosses_killed: 6 } },
    mythic_plus_weekly_highest_level_runs: [{ mythic_level: 8 }, { mythic_level: 12 }, { mythic_level: 10 }],
  });
  assert.deepEqual(p, { rating: 3000, weekRuns: 3, weekBest: [12, 10, 8], raid: { summary: '6/8 M', normal: 8, heroic: 8, mythic: 6, total: 8 } });
  assert.deepEqual(parseRaiderio({}), { rating: 0, weekRuns: 0, weekBest: [], raid: null });
  assert.deepEqual(vaultOf(0, 0), { raid: 0, dungeons: 0 });
  assert.deepEqual(vaultOf(2, 1), { raid: 1, dungeons: 1 });
  assert.deepEqual(vaultOf(5, 4), { raid: 2, dungeons: 2 });
  assert.deepEqual(vaultOf(9, 8), { raid: 3, dungeons: 3 });
});

test('rawPrep keeps compact gear and gearFromLog reads it', () => {
  const gear = [];
  gear[0] = ['200', '720', ['7001', '0', '0'], [], ['9', '700', '0', '0']];
  gear[1] = ['201', '710', ['0', '0', '0'], [], []];
  gear[3] = ['202', '1', ['0', '0', '0'], [], []]; // shirt
  gear[15] = ['300', '730', ['0', '0', '0'], [], []];
  const args = [];
  args[28] = gear;
  args[29] = [];
  const raw = rawPrep(args);
  assert.deepEqual(raw.gear, [[0, 200, 720, 7001, 1], [1, 201, 710, 0, 0], [3, 202, 1, 0, 0], [15, 300, 730, 0, 0]]);
  const entry = gearFromLog({ gear: raw.gear }, { 200: { name: 'Helm', quality: 'EPIC' } });
  assert.deepEqual(entry.gear.map((g) => g.slot), ['HEAD', 'NECK', 'MAIN_HAND']);
  assert.equal(entry.gear[0].name, 'Helm');
  assert.equal(entry.gear[0].enchant, '');
  assert.equal(entry.gear[2].enchant, null);
  assert.equal(entry.gear[0].sockets, 1);
  assert.equal(entry.ilvl, Math.round((720 + 710 + 730 * 2) / 16));
  // an older report: only which enchant slots were bare
  const old = gearFromLog({ enchants: [{ slot: 'Head', ok: false }, { slot: 'Ring', ok: false }, { slot: 'Ring', ok: true }, { slot: 'Weapon', ok: null }] });
  assert.deepEqual(old, { gear: [], ilvl: null, missingEnchants: ['HEAD', 'FINGER_1'] });
});

// A fake Blizzard + Raider.io.
const fakeNet = ({ missing = [], oauth = 200, boom = false } = {}) => {
  const log = [];
  let active = 0;
  let peak = 0;
  const fetchImpl = async (url) => {
    const u = new URL(String(url));
    log.push(`${u.hostname}${u.pathname}`);
    active += 1;
    peak = Math.max(peak, active);
    await new Promise((r) => setTimeout(r, 2));
    active -= 1;
    if (u.hostname === 'oauth.battle.net') return oauth === 200 ? reply({ access_token: 't', expires_in: 3600 }) : reply({}, oauth);
    if (boom) return reply({}, 500);
    if (u.hostname === 'raider.io') {
      if (missing.includes(u.searchParams.get('name'))) return reply({ error: 'x' }, 400);
      return reply({ mythic_plus_scores_by_season: [{ scores: { all: 2000 } }], mythic_plus_weekly_highest_level_runs: [{ mythic_level: 10 }, { mythic_level: 9 }, { mythic_level: 8 }, { mythic_level: 7 }] });
    }
    const m = /\/character\/([^/]+)\/([^/]+)(\/[a-z-]+)?$/.exec(u.pathname);
    assert.equal(u.searchParams.get('namespace'), 'profile-us');
    if (missing.some((n) => n.toLowerCase() === m[2])) return reply({}, 404);
    if (m[3] === '/equipment') return reply({ equipped_items: [ITEM('HEAD', { sockets: [{}] })] });
    if (m[3] === '/mythic-keystone-profile') return reply({ current_mythic_rating: { rating: 2100.2 } });
    return reply({ equipped_item_level: 701, character_class: { name: 'Paladin' }, active_spec: { id: 65 }, last_login_timestamp: 123 });
  };
  return { fetchImpl, log, peak: () => peak };
};
const chars = (...names) => names.map((n) => ({ key: `${n.toLowerCase()}-area52`, name: n, realm: 'Area 52', class: '', spec: 0 }));
const make = (net, over = {}) => {
  const warns = [];
  const logs = [];
  const p = createCharacterProfiles({
    storage: tmp(), env: KEYS, fetchImpl: net.fetchImpl, log: (m) => logs.push(m), warn: (...m) => warns.push(m.join(' ')),
    limits: { retryMs: 0, firstDelayMs: 5, ...(over.limits ?? {}) }, ...over,
  });
  return { p, warns, logs };
};

test('a refresh: armory + raider.io answers become the report; at most 3 requests at once', async () => {
  const net = fakeNet();
  const { p, logs } = make(net);
  const list = chars('Evi', 'Bob', 'Cat', 'Dan', 'Eve');
  await p.refreshNow(list);
  const rep = await p.report(list);
  assert.equal(rep.sources.armory, 'ok');
  assert.equal(rep.sources.raiderio, 'ok');
  assert.equal(rep.refreshing, false);
  const evi = rep.characters[0];
  assert.equal(evi.ilvl, 701);
  assert.equal(evi.class, 'PALADIN');
  assert.equal(evi.specId, 65);
  assert.equal(evi.gear.length, 1);
  assert.deepEqual(evi.missing, { enchants: ['HEAD'], sockets: 1 });
  assert.deepEqual(evi.mplus, { rating: 2000, weekRuns: 4, weekBest: [10, 9, 8, 7] });
  assert.deepEqual(evi.vault, { raid: 0, dungeons: 2 });
  assert.equal(evi.lastLogin, 123);
  assert.ok(evi.sources.armory > 0 && evi.sources.raiderio > 0);
  assert.ok(net.peak() <= 3, `peak ${net.peak()}`);
  // 1 sign-in + 5 x (3 armory + 1 raider.io)
  assert.equal(net.log.length, 1 + 5 * 4);
  assert.match(logs.at(-1), /^\[roster\] Refreshed 5 characters \(armory 5, raider\.io 5, errors 0\) in \d+s$/);
  // saved: a new service reads it
  const again = createCharacterProfiles({ storage: p.file.replace(/\/roster\/profiles\.json$/, ''), env: {}, fetchImpl: async () => { throw new Error('no network'); }, log: () => {}, warn: () => {} });
  assert.equal((await again.report(list)).characters[0].ilvl, 701);
  await again.close();
  await p.close();
});

test('not found is a character error, not a source error', async () => {
  const { p } = make(fakeNet({ missing: ['Ghost'] }));
  const list = chars('Evi', 'Ghost');
  await p.refreshNow(list);
  const rep = await p.report(list);
  assert.deepEqual(rep.characters[1].errors, ['Not found on the armory', 'Not found on Raider.io']);
  assert.equal(rep.characters[1].ilvl, null);
  assert.equal(rep.sources.armory, 'ok');
  assert.equal(rep.sources.raiderio, 'ok');
  await p.close();
});

test('no Blizzard keys: armory off, Raider.io and logs still work', async () => {
  const net = fakeNet();
  const { p, warns } = make(net, { env: {} });
  const list = chars('Evi');
  await p.refreshNow(list);
  const rep = await p.report(list);
  assert.equal(rep.sources.armory, 'off');
  assert.equal(rep.characters[0].mplus.rating, 2000);
  assert.ok(net.log.every((l) => l.startsWith('raider.io')));
  assert.deepEqual(warns, []);
  await p.close();
});

test('wrong Blizzard keys: armory error, one warning, stops asking, Raider.io unaffected', async () => {
  const net = fakeNet({ oauth: 401 });
  const { p, warns } = make(net);
  const list = chars('Evi', 'Bob', 'Cat');
  await p.refreshNow(list);
  const rep = await p.report(list);
  assert.equal(rep.sources.armory, 'error');
  assert.equal(rep.sources.raiderio, 'ok');
  assert.equal(warns.filter((w) => w.includes('Armory')).length, 1);
  assert.match(warns[0], /Blizzard sign-in failed \(401\)/);
  assert.ok(net.log.filter((l) => l.startsWith('oauth')).length <= 3);
  await p.close();
});

test('raider.io unreachable: source error, old data kept', async () => {
  const good = fakeNet();
  const { p } = make(good, { env: {} });
  const list = chars('Evi');
  await p.refreshNow(list);
  // now it fails
  const bad = fakeNet({ boom: true });
  const second = createCharacterProfiles({ storage: p.file.replace(/\/roster\/profiles\.json$/, ''), env: {}, fetchImpl: bad.fetchImpl, log: () => {}, warn: () => {}, limits: { retryMs: 0 } });
  await second.refreshNow(list);
  const rep = await second.report(list);
  assert.equal(rep.sources.raiderio, 'error');
  assert.equal(rep.characters[0].mplus.rating, 2000);
  assert.deepEqual(rep.characters[0].errors, ["Couldn't reach Raider.io"]);
  assert.ok(bad.log.length >= 3); // retried
  await second.close();
  await p.close();
});

test('refresh limits: whole roster once per 5 minutes, one character once a minute, one at a time', async () => {
  let t = 1_000_000;
  const net = fakeNet();
  const { p } = make(net, { now: () => t });
  const list = chars('Evi', 'Bob');
  let r = await p.refresh(list, null);
  assert.equal(r.ok, true);
  assert.equal(r.queued, 2);
  // asking again while it runs shares it
  const during = await p.refresh(list, ['evi-area52']);
  assert.equal(during.ok, true);
  await p.refreshNow([]);
  t += 60_000;
  r = await p.refresh(list, null);
  assert.equal(r.status, 429);
  assert.match(r.message, /Try again in 4 minutes/);
  assert.equal(r.nextRefreshAt, 1_000_000 + 300_000);
  r = await p.refresh(list, ['evi-area52']);
  assert.equal(r.ok, true); // a minute passed
  await p.refreshNow([]);
  r = await p.refresh(list, ['evi-area52']);
  assert.equal(r.status, 429);
  assert.match(r.message, /Try again in 60 seconds/);
  assert.equal((await p.refresh(list, ['bob-area52'])).ok, true);
  assert.equal((await p.refresh(list, ['nobody-x'])).status, 400);
  assert.equal((await p.refresh(list, Array.from({ length: 21 }, (_, i) => `k${i}`))).status, 400);
  t += 5 * 60_000;
  assert.equal((await p.refresh(list, null)).ok, true);
  await p.close();
});

test('the log fallback: gear, kills this week (not last week, not resets), vault', async () => {
  const now = Date.UTC(2026, 11, 3, 20); // a Thursday
  const day = 86400000;
  const pulls = [
    { id: 'a', encounterId: 1, encounterName: 'One', difficultyId: 16, startedAt: now - day, result: 'kill', reset: false },
    { id: 'a2', encounterId: 1, encounterName: 'One', difficultyId: 16, startedAt: now - day + 1000, result: 'kill', reset: false }, // same boss twice
    { id: 'b', encounterId: 2, encounterName: 'Two', difficultyId: 16, startedAt: now - day * 2, result: 'kill', reset: false },
    { id: 'c', encounterId: 3, encounterName: 'Three', difficultyId: 16, startedAt: now - day * 2, result: 'kill', reset: true },
    { id: 'd', encounterId: 4, encounterName: 'Four', difficultyId: 16, startedAt: now - day * 9, result: 'kill', reset: false }, // last week
    { id: 'e', encounterId: 5, encounterName: 'Five', difficultyId: 16, startedAt: now - day, result: 'wipe', reset: false },
  ].filter((p) => !p.reset || true);
  const names = { a: ['Evi', 'Bob'], a2: ['Evi'], b: ['Evi'], c: ['Evi'], d: ['Evi', 'Bob'], e: ['Evi'] };
  const desk = {
    pullsFor: () => pulls,
    rosterOf: async (id) => names[id].map((name) => ({ name, specId: 65 })),
    prepOf: async (id) => (id === 'a' ? [{ name: 'Evi', specId: 65, gear: [[0, 200, 720, 0, 0], [15, 300, 730, 5, 0]], enchants: [], gems: [] }, { name: 'Bob', specId: 65, gear: null, enchants: [{ slot: 'Head', ok: false }], gems: [] }] : null),
    itemInfo: async () => ({ 200: { name: 'Helm', quality: 'EPIC' } }),
  };
  const { p } = make(fakeNet(), { env: {}, now: () => now, pullDesk: () => desk });
  const rep = await p.report(chars('Evi', 'Bob', 'Nobody'));
  const [evi, bob, none] = rep.characters;
  assert.deepEqual(evi.week.map((w) => w.encounterId).sort(), [1, 2]);
  assert.deepEqual(evi.vault, { raid: 1, dungeons: 0 });
  assert.equal(evi.gear[0].name, 'Helm');
  assert.equal(evi.missing.enchants[0], 'HEAD');
  assert.equal(evi.ilvl, Math.round((720 + 730 * 2) / 16));
  assert.equal(evi.sources.log, now - day);
  assert.equal(evi.sources.armory, null);
  assert.deepEqual(bob.week.map((w) => w.encounterId), [1]);
  assert.deepEqual(bob.missing, { enchants: ['HEAD'], sockets: 0 });
  assert.equal(bob.ilvl, null);
  assert.deepEqual(none.week, []);
  assert.equal(none.sources.log, null);
  await p.close();
});

test('background: the timer is unref-ed, runs a first refresh, close stops it', async () => {
  const net = fakeNet();
  let updates = 0;
  const list = chars('Evi');
  const { p } = make(net, { rosterChars: async () => list, onUpdate: () => { updates += 1; } });
  p.start();
  for (let i = 0; i < 100 && !updates; i += 1) await new Promise((r) => setTimeout(r, 10));
  assert.equal(updates, 1);
  // a new character is picked up soon, only the new one
  const before = net.log.length;
  list.push(...chars('Bob'));
  const q = make(net, { rosterChars: async () => list, limits: { addedDelayMs: 5, firstDelayMs: 100000 } });
  q.p.rosterChanged();
  for (let i = 0; i < 100 && net.log.length === before; i += 1) await new Promise((r) => setTimeout(r, 10));
  await q.p.close();
  await p.close();
  assert.ok(net.log.length > before);
});

test('a hostile realm never reaches a URL', async () => {
  const net = fakeNet();
  const { p } = make(net);
  const evil = { key: 'evi-x', name: 'Evi', realm: '../../../data/wow/token/index?x=', class: '', spec: 0 };
  await p.refreshNow([evil, { key: 'bob-y', name: 'Bob', realm: 'A/B', class: '', spec: 0 }, { key: 'cat-z', name: 'Cat', realm: 'x%2Fy', class: '', spec: 0 }]);
  assert.deepEqual(net.log.filter((l) => !l.startsWith('oauth')), []);
  const rep = await p.report([evil]);
  assert.deepEqual(rep.characters[0].errors, ["That realm name can't be looked up"]);
  assert.equal(realmSlug('../../x?y='), '../../x?y=');
  // and the name is encoded
  const net2 = fakeNet();
  const two = make(net2);
  await two.p.refreshNow([{ key: 'k', name: 'Ev/i?', realm: 'Area 52', class: '', spec: 0 }]);
  assert.ok(net2.log.every((l) => !l.includes('/ev/i')), net2.log.join());
  await p.close();
});

test('equipment: one item per slot, capped; off-hand weapons need an enchant', () => {
  const many = Array.from({ length: 5000 }, () => ITEM('HEAD'));
  assert.equal(parseEquipment({ equipped_items: many }).length, 1);
  const off = (type) => parseEquipment({ equipped_items: [ITEM('OFF_HAND', { inventory_type: { type } })] })[0].enchantable;
  assert.equal(off('WEAPONOFFHAND'), true);
  assert.equal(off('TWOHWEAPON'), true);
  assert.equal(off('WEAPON'), true);
  assert.equal(off('SHIELD'), false);
  assert.equal(off('HOLDABLE'), false);
});

test('lock-out rules: running refresh, full-refresh time, and characters added meanwhile', async () => {
  let t = 5_000_000;
  const net = fakeNet();
  const list = chars('Evi');
  const { p } = make(net, { now: () => t, rosterChars: async () => list, limits: { addedDelayMs: 1 } });
  assert.equal((await p.refresh(list, null)).queued, 1);
  // pressed while running: nothing queued, no new lockout
  const during = await p.refresh(list, null);
  assert.equal(during.running, true);
  assert.equal(during.queued, 0);
  list.push(...chars('Late')); // added during the refresh
  p.rosterChanged();
  await p.refreshNow([]);
  for (let i = 0; i < 100 && !(await p.report(list)).characters[1].sources.raiderio; i += 1) await new Promise((r) => setTimeout(r, 10));
  assert.ok((await p.report(list)).characters[1].sources.raiderio > 0, 'looked up after the refresh');
  await p.close();
});

test('lookups for new characters are rate limited, and the overflow is looked up when the window moves on (fake clock)', async () => {
  let t = 9_000_000;
  const net = fakeNet();
  const list = chars('Aaa', 'Abb', 'Acc', 'Add', 'Aee');
  const { p } = make(net, { now: () => t, rosterChars: async () => list, limits: { addedDelayMs: 1, lookupsPer10Min: 2, lookupWindowMs: 1000, followUpPadMs: 5 } });
  await p.refreshNow(chars('Aaa'), { full: false }); // a small one
  assert.equal((await p.report(list)).updatedAt, t);
  const done = async () => (await p.report(list)).characters.filter((c) => c.sources.raiderio).length;
  p.rosterChanged();
  for (let i = 0; i < 100 && (await done()) < 3; i += 1) await new Promise((r) => setTimeout(r, 10));
  assert.equal(await done(), 3); // Aaa (the small refresh) + 2 new ones; the rest wait for the window
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(await done(), 3, 'no quota left in this window');
  // the window moves on: the follow-up (scheduled although the first batch started with no lookups) takes the next two
  for (let i = 0; i < 200 && (await done()) < 5; i += 1) {
    t += 1500;
    await new Promise((r) => setTimeout(r, 15));
  }
  assert.equal(await done(), 5);
  await p.close();
});

test('log-only data: tier is null, a boss killed on two difficulties counts once for the vault, raider.io starts pending', async () => {
  const now = Date.UTC(2026, 11, 3, 20);
  const pulls = [
    { id: 'a', encounterId: 1, encounterName: 'One', difficultyId: 15, startedAt: now - 1000, result: 'kill', reset: false },
    { id: 'b', encounterId: 1, encounterName: 'One', difficultyId: 16, startedAt: now - 2000, result: 'kill', reset: false },
  ];
  const desk = { pullsFor: () => pulls, rosterOf: async () => [{ name: 'Evi', specId: 65 }], prepOf: async () => null, itemInfo: async () => ({}) };
  const { p } = make(fakeNet(), { env: {}, now: () => now, pullDesk: () => desk });
  const rep = await p.report(chars('Evi'));
  assert.equal(rep.sources.raiderio, 'pending');
  assert.equal(rep.characters[0].tier, null);
  assert.equal(rep.characters[0].week.length, 2); // per difficulty for the Raid view
  assert.deepEqual(rep.characters[0].vault, { raid: 0, dungeons: 0 }); // one boss
  await p.close();
});

test('the 4-hour background refresh is gated by the last FULL refresh', async () => {
  let t = 1_000_000_000;
  const net = fakeNet();
  const list = chars('Evi', 'Bob');
  const { p } = make(net, { now: () => t, rosterChars: async () => list, limits: { firstDelayMs: 5, checkEveryMs: 20, backgroundEveryMs: 1000 } });
  await p.refreshNow([list[0]], { full: false }); // a small refresh: updatedAt moves, lastFullAt doesn't
  const before = net.log.length;
  t += 5000;
  p.start();
  for (let i = 0; i < 100 && net.log.length < before + 8; i += 1) await new Promise((r) => setTimeout(r, 10));
  assert.ok(net.log.length >= before + 8, 'the whole roster was refreshed');
  await p.close();
});

// ---- Hardening (review of PR 241) -------------------------------------------------

const storageOf = (p) => p.file.replace(/\/roster\/profiles\.json$/, '');
const one = (name, realm, key = `${name.toLowerCase()}-${String(realm).toLowerCase().replace(/\s/g, '')}`) => ({ key, name, realm, class: '', spec: 0 });

test('a character called __proto__ never reaches Object.prototype', async () => {
  for (const realm of ['', 'Area 52']) {
    const net = fakeNet();
    const { p } = make(net);
    const evil = [one('__proto__', realm, '__proto__'), one('constructor', realm, 'constructor'), one('Evi', realm || 'Area 52')];
    await p.refreshNow(evil);
    const rep = await p.report(evil);
    assert.equal(({}).armory, undefined);
    assert.equal(({}).raiderio, undefined);
    assert.equal(Object.prototype.armory, undefined);
    assert.equal(rep.characters.length, 3);
    assert.equal(rep.characters[2].ilvl, 701);
    assert.ok(net.log.every((l) => !l.includes('proto')), net.log.join());
    assert.equal(await p.flush(), true); // and the file still saves
    const saved = JSON.parse(fs.readFileSync(p.file, 'utf8'));
    assert.deepEqual(Object.keys(saved.chars), ['evi-area52']);
    await p.close();
  }
});

test('a profiles.json with a __proto__ key does not pollute and is dropped', async () => {
  const storage = tmp();
  fs.mkdirSync(path.join(storage, 'roster'));
  fs.writeFileSync(
    path.join(storage, 'roster', 'profiles.json'),
    '{"v":1,"updatedAt":5,"chars":{"__proto__":{"armory":{"error":"x"},"polluted":true},"constructor":{"armory":{}},"evi-area52":{"armory":{"at":1,"data":null},"raiderio":"nope"},"bad":7}}',
  );
  const p = createCharacterProfiles({ storage, env: {}, fetchImpl: async () => { throw new Error('no network'); }, log: () => {}, warn: () => {} });
  const list = chars('Evi');
  const rep = await p.report(list);
  assert.equal(({}).polluted, undefined);
  assert.equal(({}).armory, undefined);
  assert.equal(rep.updatedAt, 5);
  assert.equal(rep.characters[0].sources.armory, 1);
  assert.equal(rep.characters[0].sources.raiderio, null);
  await p.close();
});

test('names: trimmed, letters only; ".." and "." never reach a URL; a region outside us/eu/kr/tw falls back to us', async () => {
  const net = fakeNet();
  const { p, warns } = make(net, { env: { ...KEYS, GUILD_CLOUD_BLIZZARD_REGION: 'evil.example/x' } });
  assert.match(warns[0], /REGION must be us, eu, kr or tw/);
  const list = [one('..', 'Area 52'), one('.', 'Area 52'), one('A/b', 'Area 52'), one('Evi1', 'Area 52'), one('E', 'Area 52'), one('A'.repeat(25), 'Area 52'), one('  Bob  ', 'Area 52', 'bob-area52'), one('Ñandú', 'Area 52')];
  await p.refreshNow(list);
  const rep = await p.report(list);
  for (const i of [0, 1, 2, 3, 4, 5]) assert.deepEqual(rep.characters[i].errors, ["That character name can't be looked up"], list[i].name);
  assert.equal(rep.characters[6].ilvl, 701); // the trimmed name was looked up
  assert.equal(rep.characters[7].ilvl, 701);
  assert.ok(net.log.every((l) => !/\/\.\.?(\/|$)/.test(l)), net.log.join());
  assert.ok(net.log.filter((l) => l.includes('blizzard.com')).every((l) => l.startsWith('us.api.blizzard.com')));
  await p.close();
});

test('log matching uses the trimmed name', async () => {
  const now = Date.UTC(2026, 11, 3, 20);
  const desk = { pullsFor: () => [{ id: 'a', encounterId: 1, encounterName: 'One', difficultyId: 16, startedAt: now - 1000, result: 'kill', reset: false }], rosterOf: async () => [{ name: 'Evi' }], prepOf: async () => null, itemInfo: async () => ({}) };
  const { p } = make(fakeNet(), { env: {}, now: () => now, pullDesk: () => desk });
  const rep = await p.report([one(' Evi ', 'Area 52', 'evi-area52')]);
  assert.equal(rep.characters[0].week.length, 1);
  await p.close();
});

test('responseMax: an oversized answer (Content-Length or a stream) is one try, not three, and keeps the old data', async () => {
  const good = fakeNet();
  const first = make(good, { env: {} });
  const list = chars('Evi');
  await first.p.refreshNow(list);
  await first.p.close();
  const run = async (makeResponse) => {
    let calls = 0;
    let cancelled = false;
    const fetchImpl = async () => {
      calls += 1;
      return makeResponse(() => { cancelled = true; });
    };
    const p = createCharacterProfiles({ storage: storageOf(first.p), env: {}, fetchImpl, log: () => {}, warn: () => {}, limits: { retryMs: 0, responseMax: 1000 } });
    await p.refreshNow(list);
    const rep = await p.report(list);
    await p.close();
    return { calls, cancelled, rep };
  };
  // declared too large: not even read
  let r = await run((cancel) => new Response(new ReadableStream({ pull(c) { c.enqueue(new Uint8Array(10)); }, cancel }), { headers: { 'content-length': '5000' } }));
  assert.equal(r.calls, 1);
  assert.equal(r.cancelled, true);
  assert.equal(r.rep.characters[0].mplus.rating, 2000);
  assert.deepEqual(r.rep.characters[0].errors, ["Couldn't reach Raider.io"]);
  // no length: the stream is cut off at the cap
  let sent = 0;
  r = await run((cancel) => new Response(new ReadableStream({ pull(c) { sent += 400; c.enqueue(new Uint8Array(400)); }, cancel })));
  assert.equal(r.calls, 1);
  assert.equal(r.cancelled, true);
  assert.ok(sent <= 400 * 6, `read ${sent} bytes`);
});

test('429 is retried (and its body released); a non-JSON 200 keeps old armory data instead of "not found"', async () => {
  const good = fakeNet();
  const first = make(good);
  const list = chars('Evi');
  await first.p.refreshNow(list);
  await first.p.close();
  let rate = 0;
  let cancelled = 0;
  const html = fakeNet();
  const fetchImpl = async (url) => {
    const u = new URL(String(url));
    if (u.hostname === 'oauth.battle.net') return reply({ access_token: 't', expires_in: 3600 });
    if (u.hostname === 'raider.io') {
      rate += 1;
      if (rate === 1) return new Response(new ReadableStream({ cancel() { cancelled += 1; } }), { status: 429 });
      return reply({ mythic_plus_scores_by_season: [{ scores: { all: 2500 } }] });
    }
    return new Response('<html>Maintenance</html>', { status: 200 });
  };
  const p = createCharacterProfiles({ storage: storageOf(first.p), env: KEYS, fetchImpl, log: () => {}, warn: () => {}, limits: { retryMs: 0 } });
  await p.refreshNow(list);
  const rep = await p.report(list);
  assert.equal(rate, 2);
  assert.equal(cancelled, 1);
  assert.equal(rep.characters[0].ilvl, 701, 'old armory data kept');
  assert.equal(rep.characters[0].mplus.rating, 2500);
  assert.deepEqual(rep.characters[0].errors, ["Couldn't reach the armory"]);
  assert.equal(html.log.length, 0);
  await p.close();
});

test('sign-in: transient 503 is retried; 401 is fatal and not retried; a refresh with no armory attempt keeps the source state', async () => {
  let signIns = 0;
  const net = fakeNet();
  const flaky = async (url, init) => {
    if (new URL(String(url)).hostname === 'oauth.battle.net') {
      signIns += 1;
      return signIns < 3 ? reply({}, 503) : reply({ access_token: 't', expires_in: 3600 });
    }
    return net.fetchImpl(url, init);
  };
  const a = make({ fetchImpl: flaky });
  const list = chars('Evi');
  await a.p.refreshNow(list);
  assert.equal(signIns, 3);
  assert.equal((await a.p.report(list)).characters[0].ilvl, 701);
  await a.p.close();

  let refused = 0;
  const denied = async (url, init) => {
    if (new URL(String(url)).hostname === 'oauth.battle.net') {
      refused += 1;
      return reply({}, 401);
    }
    return net.fetchImpl(url, init);
  };
  const b = make({ fetchImpl: denied });
  await b.p.refreshNow(list);
  assert.equal(refused, 1);
  assert.equal((await b.p.report(list)).sources.armory, 'error');
  // nothing for the armory to do (a character that can't be looked up): the error state stays
  await b.p.refreshNow([one('..', 'Area 52')]);
  assert.equal((await b.p.report(list)).sources.armory, 'error');
  await b.p.close();
});

test('close() aborts hanging requests and the refresh is not stamped as a full one', async () => {
  let aborted = 0;
  const fetchImpl = (url, init) =>
    new Promise((resolve, reject) => {
      if (new URL(String(url)).hostname === 'oauth.battle.net') return resolve(reply({ access_token: 't', expires_in: 3600 }));
      init.signal.addEventListener('abort', () => {
        aborted += 1;
        reject(new Error('aborted'));
      });
      return undefined;
    });
  const { p } = make({ fetchImpl }, { limits: { requestMs: 60_000, retries: 2 } });
  const list = chars('Evi', 'Bob');
  const done = p.refreshNow(list, { full: true });
  await new Promise((r) => setTimeout(r, 30));
  const started = Date.now();
  await p.close();
  await done;
  assert.ok(Date.now() - started < 1000, 'close did not wait for the 60 s timeout');
  assert.ok(aborted >= 1);
  assert.equal(JSON.parse(fs.readFileSync(p.file, 'utf8')).lastFullAt, null);
});

test('a retry sleep is cut short by close()', async () => {
  const { p } = make({ fetchImpl: async (url) => (new URL(String(url)).hostname === 'oauth.battle.net' ? reply({ access_token: 't' }) : reply({}, 500)) }, { env: {}, limits: { retryMs: 60_000 } });
  const done = p.refreshNow(chars('Evi'));
  await new Promise((r) => setTimeout(r, 30));
  const started = Date.now();
  await p.close();
  await done;
  assert.ok(Date.now() - started < 1000);
});

test('keys: [] does nothing; a keyed refresh also waits out a whole-roster refresh', async () => {
  let t = 3_000_000;
  const net = fakeNet();
  const { p } = make(net, { now: () => t });
  const list = chars('Evi', 'Bob');
  assert.deepEqual(await p.refresh(list, []), { ok: true, queued: 0, nextRefreshAt: null });
  assert.equal(net.log.length, 0);
  assert.equal((await p.refresh(list, null)).ok, true);
  await p.refreshNow([]);
  t += 30_000;
  const r = await p.refresh(list, ['evi-area52']);
  assert.equal(r.status, 429);
  assert.match(r.message, /Try again in 30 seconds/);
  t += 30_000;
  assert.equal((await p.refresh(list, ['evi-area52'])).ok, true);
  await p.close();
});

test('flush() is false when the last save failed, true again after a good one', async () => {
  const blocker = path.join(tmp(), 'file');
  fs.writeFileSync(blocker, 'x'); // storage is a file: roster/ can't be created in it
  const warns = [];
  const p = createCharacterProfiles({ storage: blocker, env: {}, fetchImpl: fakeNet().fetchImpl, log: () => {}, warn: (...m) => warns.push(m.join(' ')), limits: { retryMs: 0 } });
  await p.refreshNow(chars('Evi'));
  assert.equal(await p.flush(), false);
  assert.ok(warns.some((w) => w.includes('Could not save profiles.json')));
  await p.close();
  const ok = make(fakeNet(), { env: {} });
  await ok.p.refreshNow(chars('Evi'));
  assert.equal(await ok.p.flush(), true);
  await ok.p.close();
});

// ---- The guild's member list --------------------------------------------------------

const guildNet = ({ roster = 200, realms = 200 } = {}) => {
  const log = [];
  const fetchImpl = async (url) => {
    const u = new URL(String(url));
    log.push(`${u.pathname}?${u.searchParams.get('namespace')}`);
    if (u.hostname === 'oauth.battle.net') return reply({ access_token: 't', expires_in: 3600 });
    if (u.pathname === '/data/wow/realm/index') {
      return realms === 200 ? reply({ realms: [{ slug: 'zuljin', name: "Zul'jin" }, { slug: 'area-52', name: 'Area 52' }] }) : reply({}, realms);
    }
    if (u.pathname === '/data/wow/guild/zuljin/room-forty/roster') {
      if (roster !== 200) return reply({}, roster);
      const m = (name, slug, cls, level) => ({ character: { name, realm: { slug }, playable_class: { id: cls }, level }, rank: 3 });
      return reply({
        members: [
          m('Evi', 'zuljin', 5, 90),
          m('Bank', 'zuljin', 1, 10),
          m('Far', 'azjol-nerub', 13, 90), // not in the realm list
          m('Evi', 'zuljin', 5, 90), // twice
          m('bad name', 'zuljin', 5, 90),
          m('Odd', '../x', 5, 90),
          { character: null },
        ],
      });
    }
    if (u.hostname === 'raider.io') return reply({});
    return reply({ equipped_item_level: 700, character_class: { name: 'Priest' } });
  };
  return { fetchImpl, log };
};

test('guildMembers: Blizzard guild roster, realm names, class tokens, cached; off without keys', async () => {
  const net = guildNet();
  const logs = [];
  const p = createCharacterProfiles({ storage: tmp(), env: KEYS, fetchImpl: net.fetchImpl, log: (m) => logs.push(m), warn: () => {}, limits: { retryMs: 0 } });
  const a = await p.guildMembers();
  assert.deepEqual(a.members, [
    { name: 'Evi', realm: "Zul'jin", class: 'PRIEST', level: 90 },
    { name: 'Bank', realm: "Zul'jin", class: 'WARRIOR', level: 10 },
    { name: 'Far', realm: 'Azjol Nerub', class: 'EVOKER', level: 90 },
  ]);
  assert.equal(a.status.state, 'ok');
  assert.equal(a.status.guild, 'Room Forty');
  assert.equal(a.status.realm, "Zul'jin");
  assert.ok(net.log.includes('/data/wow/realm/index?dynamic-us'));
  assert.ok(net.log.includes('/data/wow/guild/zuljin/room-forty/roster?profile-us'));
  assert.ok(logs.some((l) => /Guild list: 3 members of Room Forty/.test(l)));
  const calls = net.log.length;
  await p.guildMembers();
  assert.equal(net.log.length, calls, 'the list is kept');
  await p.close();

  const off = createCharacterProfiles({ storage: tmp(), env: {}, fetchImpl: async () => { throw new Error('no network'); }, log: () => {}, warn: () => {} });
  const o = await off.guildMembers();
  assert.deepEqual(o.members, []);
  assert.equal(o.status.state, 'off');
  await off.close();
});

test('guildMembers: another guild by env; a failure says why and waits before asking again', async () => {
  let now = 1_000_000;
  const net = guildNet({ roster: 404 });
  const warns = [];
  const p = createCharacterProfiles({
    storage: tmp(), env: { ...KEYS, GUILD_CLOUD_GUILD: 'Room Forty', GUILD_CLOUD_GUILD_REALM: 'Zuljin' }, fetchImpl: net.fetchImpl, now: () => now,
    log: () => {}, warn: (...m) => warns.push(m.join(' ')), limits: { retryMs: 0 },
  });
  const a = await p.guildMembers();
  assert.equal(a.status.state, 'error');
  assert.match(a.status.error, /doesn't know Room Forty on Zuljin/);
  const calls = net.log.length;
  now += 60_000;
  await p.guildMembers();
  assert.equal(net.log.length, calls, 'no new request within the retry wait');
  await p.close();

  // A list that worked, then Blizzard goes down: the old list stays, marked stale.
  let down = false;
  const ok = guildNet();
  let t = 1_000_000;
  const q = createCharacterProfiles({
    storage: tmp(), env: KEYS, now: () => t, log: () => {}, warn: () => {}, limits: { retryMs: 0, retries: 0 },
    fetchImpl: async (url, init) => (down && !String(url).includes('oauth') ? reply({}, 503) : ok.fetchImpl(url, init)),
  });
  assert.equal((await q.guildMembers()).members.length, 3);
  down = true;
  t += 7 * 60 * 60 * 1000;
  const b = await q.guildMembers();
  assert.equal(b.members.length, 3);
  assert.equal(b.status.state, 'stale');
  assert.match(b.status.error, /Couldn't reach Blizzard/);
  await q.close();
});

test('a roster character with no realm takes it from the guild list', async () => {
  const net = guildNet();
  const p = createCharacterProfiles({ storage: tmp(), env: KEYS, fetchImpl: net.fetchImpl, log: () => {}, warn: () => {}, limits: { retryMs: 0 } });
  await p.refreshNow([{ key: 'evi-', name: 'Evi', realm: '', class: '', spec: 0 }]);
  assert.ok(net.log.includes('/profile/wow/character/zuljin/evi?profile-us'), net.log.join('\n'));
  const r = await p.report([{ key: 'evi-', name: 'Evi', realm: '', class: '', spec: 0 }]);
  assert.deepEqual(r.characters[0].errors, []);
  await p.close();
});

test('guildMembers: an answer with no member list keeps the old list (stale) and asks again after the wait (N3)', async () => {
  let t = 1_000_000;
  let broken = false;
  const ok = guildNet();
  const p = createCharacterProfiles({
    storage: tmp(), env: KEYS, now: () => t, log: () => {}, warn: () => {}, limits: { retryMs: 0, retries: 0 },
    fetchImpl: async (url, init) => (broken && String(url).endsWith('/roster?namespace=profile-us&locale=en_US') ? reply({ _links: {} }) : ok.fetchImpl(url, init)),
  });
  assert.equal((await p.guildMembers()).members.length, 3);
  broken = true;
  t += 7 * 60 * 60 * 1000;
  const b = await p.guildMembers();
  assert.equal(b.members.length, 3, 'the old list stays');
  assert.equal(b.status.state, 'stale');
  broken = false;
  t += 11 * 60 * 1000;
  const c = await p.guildMembers();
  assert.equal(c.status.state, 'ok', 'asked again after guildRetryMs, not six hours');
  await p.close();
});

test('guildMembers: quick waits at most guildWaitMs; the whole fetch (sign-in too) ends at guildTimeoutMs (N2, N5)', async () => {
  // A real server's listener keeps Node running; here nothing else does while the fetch hangs.
  const alive = setInterval(() => {}, 1000);
  // Blizzard's sign-in never answers (and ignores the abort signal).
  const p = createCharacterProfiles({
    storage: tmp(), env: KEYS, log: () => {}, warn: () => {}, limits: { retryMs: 0, guildWaitMs: 50, guildTimeoutMs: 300 },
    fetchImpl: () => new Promise(() => {}),
  });
  const started = Date.now();
  const a = await p.guildMembers({ quick: true });
  assert.ok(Date.now() - started < 250, 'quick answer');
  assert.equal(a.status.state, 'pending');
  const b = await p.guildMembers();
  assert.ok(Date.now() - started < 2000, 'bounded by guildTimeoutMs');
  assert.equal(b.status.state, 'error');
  await p.close();
  clearInterval(alive);
});

test('guildMembers: close() while fetching ends the wait and changes nothing (N5)', async () => {
  // A real server's listener keeps Node running; here nothing else does while the fetch hangs.
  const alive = setInterval(() => {}, 1000);
  const p = createCharacterProfiles({
    storage: tmp(), env: KEYS, log: () => {}, warn: () => {}, limits: { retryMs: 0, guildTimeoutMs: 60_000 },
    fetchImpl: () => new Promise(() => {}),
  });
  const waiting = p.guildMembers();
  await new Promise((r) => setTimeout(r, 20));
  const started = Date.now();
  await p.close();
  const a = await waiting;
  assert.ok(Date.now() - started < 2000);
  assert.equal(a.status.error, null, 'nothing recorded after close');
  clearInterval(alive);
});

test('key counts from before the Tuesday reset do not count for this week', async () => {
  let now = Date.UTC(2026, 11, 1, 13); // Tuesday, two hours before the reset
  const { p } = make(fakeNet(), { now: () => now });
  const list = chars('Evi');
  await p.refreshNow(list);
  assert.equal((await p.report(list)).characters[0].mplus.weekRuns, 4);
  now = Date.UTC(2026, 11, 1, 18, 30);
  const [evi] = (await p.report(list)).characters;
  assert.equal(evi.mplus.weekRuns, 0);
  assert.deepEqual(evi.mplus.weekBest, []);
  assert.equal(evi.vault.dungeons, 0);
  assert.equal(evi.mplus.rating, 2000);
  await p.close();
});

test('parseSimCharacter keeps what the report drops', () => {
  const sim = parseSimCharacter(
    { level: 90, race: { name: "Mag'har Orc" }, character_class: { name: 'Paladin' }, active_spec: { id: 66 } },
    {
      equipped_items: [
        ITEM('HEAD', {
          bonus_list: [1, 2],
          enchantments: [{ enchantment_id: 9, enchantment_slot: { id: 6, type: 'BONUS_SOCKETS' } }, { enchantment_id: 3, enchantment_slot: { id: 0, type: 'PERMANENT' } }],
          sockets: [{ item: { id: 4 }, bonus_list: [8] }, {}],
          modified_crafting_stat: [{ id: 32 }, { id: 36 }],
          stats: [{ type: { type: 'STRENGTH' }, value: 100 }, { type: { type: 'INTELLECT' }, value: 100, is_negated: true }, { type: { type: 'CRIT_RATING' }, value: 50 }],
        }),
      ],
    },
    {
      specializations: [
        { specialization: { id: 70 }, loadouts: [{ is_active: true, talent_loadout_code: 'OTHERSPEC' }] },
        { specialization: { id: 66 }, loadouts: [{ is_active: false, talent_loadout_code: 'OLD' }, { is_active: true, talent_loadout_code: 'CODE' }] },
      ],
    },
  );
  assert.deepEqual(sim, {
    class: 'PALADIN',
    specId: 66,
    race: 'maghar_orc',
    level: 90,
    talents: 'CODE',
    gear: [{
      slot: 'HEAD', itemId: 100, ilvl: 700, inv: 'X', bonusIds: [1, 2], enchantId: 3, gemIds: [4], gemBonusIds: [[8]],
      craftedStats: [32, 36], dropLevel: null, stats: { str: 100, crit: 50 },
    }],
  });
  assert.equal(parseSimCharacter(null, null, null).talents, null);
});

test('sim gear and talents are asked for and saved only when our own sims can run', async () => {
  const stored = (storage) => Object.values(JSON.parse(fs.readFileSync(path.join(storage, 'roster', 'profiles.json'), 'utf8')).chars)[0].armory.data;
  for (const simsOn of [false, true]) {
    const net = fakeNet();
    const storage = tmp();
    let asked = 0;
    const simsReady = () => {
      asked += 1;
      return simsOn;
    };
    // A path alone is not enough: it may be wrong.
    const { p } = make(net, { env: { ...KEYS, GUILD_CLOUD_SIMC_PATH: '/no/such/simc' }, storage, simsReady });
    const list = chars('Evi', 'Bob', 'Cat');
    await p.refreshNow(list);
    assert.equal(net.log.some((l) => l.endsWith('/specializations')), simsOn);
    assert.equal(Boolean(stored(storage).sim), simsOn);
    assert.equal(asked, 1, 'once, not per character');
    // The report stays as it was.
    assert.equal('sim' in (await p.report(list)).characters[0], false);
    await p.close();
  }
});

test('simOf gives what our own sims read from the last armory answer', async () => {
  const net = fakeNet();
  const { p } = make(net, { simsReady: () => true });
  const list = chars('Evi');
  assert.equal(await p.simOf(list[0].key), null);
  await p.refreshNow(list);
  const entry = await p.simOf(list[0].key);
  assert.equal(entry.found, true);
  assert.ok(entry.at > 0);
  assert.equal(entry.sim.gear[0].slot, 'HEAD');
  await p.close();
});

test('a failed talent answer keeps the last talents of the same spec', async () => {
  const storage = tmp();
  const net = fakeNet();
  let answer = () => reply({ specializations: [{ specialization: { id: 65 }, loadouts: [{ is_active: true, talent_loadout_code: 'CODE' }] }] });
  const fetchImpl = async (url) => (String(url).includes('/specializations') ? answer() : net.fetchImpl(url));
  const { p } = make({ fetchImpl }, { simsReady: () => true, storage, now: () => (time += 3600000) });
  let time = Date.now();
  const list = chars('Evi');
  const talents = async () => {
    await p.refreshNow(list);
    return Object.values(JSON.parse(fs.readFileSync(path.join(storage, 'roster', 'profiles.json'), 'utf8')).chars)[0].armory.data.sim.talents;
  };
  assert.equal(await talents(), 'CODE');
  answer = () => reply({}, 500);
  assert.equal(await talents(), 'CODE');
  // Blizzard saying there are none is an answer.
  answer = () => reply({}, 404);
  assert.equal(await talents(), null);
  await p.close();
});

test("a failed talent answer doesn't keep another spec's talents", async () => {
  const storage = tmp();
  const net = fakeNet();
  let specId = 65;
  let down = false;
  const fetchImpl = async (url) => {
    if (String(url).includes('/specializations')) {
      return down ? reply({}, 500) : reply({ specializations: [{ specialization: { id: 65 }, loadouts: [{ is_active: true, talent_loadout_code: 'CODE' }] }] });
    }
    const res = await net.fetchImpl(url);
    const body = await res.json();
    if (body.active_spec) body.active_spec.id = specId;
    return reply(body, res.status);
  };
  let time = Date.now();
  const { p } = make({ fetchImpl }, { simsReady: () => true, storage, now: () => (time += 3600000) });
  const list = chars('Evi');
  const sim = async () => {
    await p.refreshNow(list);
    return Object.values(JSON.parse(fs.readFileSync(path.join(storage, 'roster', 'profiles.json'), 'utf8')).chars)[0].armory.data.sim;
  };
  assert.equal((await sim()).talents, 'CODE');
  specId = 66;
  down = true;
  const after = await sim();
  assert.deepEqual([after.specId, after.talents], [66, null]);
  await p.close();
});

test('sim gear remembers the refresh that first showed it', async () => {
  const storage = tmp();
  const net = fakeNet();
  let ilvl = null;
  const fetchImpl = async (url) => {
    const res = await net.fetchImpl(url);
    const body = await res.json();
    if (ilvl && body.equipped_items) body.equipped_items[0].level.value = ilvl;
    return reply(body, res.status);
  };
  let time = Date.now();
  const { p } = make({ fetchImpl }, { simsReady: () => true, storage, now: () => time });
  const list = chars('Evi');
  const since = async () => {
    time += 3600000;
    await p.refreshNow(list);
    return (await p.simOf(list[0].key)).sim.since;
  };
  assert.equal(await since(), null);
  assert.equal(await since(), null);
  ilvl = 720;
  const changed = await since();
  assert.equal(changed, time);
  assert.equal(await since(), changed);
  assert.equal((await p.simOf(list[0].key)).lastLogin, 123);
  await p.close();
});

test('sim data stays up to date while SimC is gone from its path, and goes with the setting', async () => {
  const storage = tmp();
  const net = fakeNet();
  let ilvl = 700;
  const fetchImpl = async (url) => {
    if (String(url).includes('/specializations')) return reply({ specializations: [{ specialization: { id: 65 }, loadouts: [{ is_active: true, talent_loadout_code: 'CODE' }] }] });
    const res = await net.fetchImpl(url);
    const body = await res.json();
    if (body.equipped_items) body.equipped_items[0].level.value = ilvl;
    return reply(body, res.status);
  };
  let time = Date.now();
  let there = true;
  const list = chars('Evi');
  const refreshed = async (p) => {
    time += 3600000;
    await p.refreshNow(list);
    return (await p.simOf(list[0].key)).sim;
  };
  const options = { storage, simsReady: () => there, now: () => time };
  const { p } = make({ fetchImpl }, { ...options, env: { ...KEYS, GUILD_CLOUD_SIMC_PATH: '/opt/simc' } });
  await refreshed(p);
  ilvl = 720;
  const { since } = await refreshed(p);
  assert.equal(since, time);

  there = false;
  const kept = await refreshed(p);
  assert.deepEqual([kept?.since, kept?.talents], [since, 'CODE']);
  // Not just the old answer: new gear shows, with its own date.
  ilvl = 730;
  const newer = await refreshed(p);
  assert.deepEqual([newer.gear[0].ilvl, newer.since], [730, time]);
  await p.close();

  const { p: off } = make({ fetchImpl }, options);
  assert.equal(await refreshed(off), null);
  await off.close();
});
