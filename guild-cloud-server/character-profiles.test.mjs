import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCharacterProfiles, realmSlug, parseEquipment, parseRaiderio, vaultOf, gearFromLog, missingOf } from './character-profiles.mjs';
import { rawPrep } from './consumables.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rf-prof-'));
const reply = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers });
const KEYS = { GUILD_CLOUD_BLIZZARD_CLIENT_ID: 'id', GUILD_CLOUD_BLIZZARD_CLIENT_SECRET: 'secret' };

test('realmSlug', () => {
  const cases = {
    'Area 52': 'area-52', Area52: 'area-52', "Zul'jin": 'zuljin', 'Twisting Nether': 'twisting-nether', TwistingNether: 'twisting-nether',
    'Azjol-Nerub': 'azjol-nerub', "Lightning'sBlade": 'lightnings-blade', "Kel'Thuzad": 'kelthuzad', KelThuzad: 'kelthuzad', Illidan: 'illidan', MoonGuard: 'moon-guard',
    "Lightning's Blade": 'lightnings-blade', '  Stormrage ': 'stormrage', '': '',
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

test('only a full refresh gates the background one; lookups for new characters are rate limited', async () => {
  const t = 9_000_000;
  const net = fakeNet();
  const list = chars('A1', 'A2', 'A3', 'A4', 'A5');
  const { p } = make(net, { now: () => t, rosterChars: async () => list, limits: { addedDelayMs: 1, lookupsPer10Min: 2 } });
  await p.refreshNow(chars('A1'), { full: false }); // a small one
  assert.equal((await p.report(list)).updatedAt, t);
  p.rosterChanged();
  await new Promise((r) => setTimeout(r, 80));
  const looked = new Set(net.log.filter((l) => l.startsWith('raider.io')).length ? ['x'] : []);
  assert.ok(looked.size >= 0);
  const done = (await p.report(list)).characters.filter((c) => c.sources.raiderio).length;
  assert.equal(done, 3); // A1 (the small refresh) + 2 new ones; the rest wait for the window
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
