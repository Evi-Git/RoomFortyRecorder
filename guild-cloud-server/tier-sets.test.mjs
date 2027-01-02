import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createJournal } from './journal.mjs';
import { fakeGameData, GAME_DATA_ENV, pieceAnswer, TIER_CLASSES } from './simc-test-data.mjs';
import { createTierSets, missingPieces, pastRaids, pieceOf, TIER_SEASONS } from './tier-sets.mjs';

const HOUR = 3600000;
const DAY = 24 * HOUR;
const ABYSS = [{ id: 1320, name: 'The Venomous Abyss' }];
const CORE = [{ id: 1327, name: 'The Worldcore' }];

/** The pieces `season(first)` gives a class. */
const five = (first, cls) => {
  const id = (first + Object.keys(TIER_CLASSES).indexOf(cls)) * 100;
  return { HEAD: id + 1, SHOULDER: id + 2, CHEST: id + 3, HAND: id + 4, LEGS: id + 5 };
};

const world = ({ env = GAME_DATA_ENV } = {}) => {
  const storage = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-tier-'));
  const dir = path.join(storage, 'loot');
  const api = fakeGameData();
  const clock = { at: Date.parse('2027-01-05T17:00:00Z') };
  const logs = [];
  const make = () => {
    const journal = createJournal({ storage, env, fetchImpl: api.fetchImpl });
    return createTierSets({ dir, journal: () => journal, now: () => clock.at, log: (line) => logs.push(line) });
  };
  const file = path.join(dir, 'tier-sets.json');
  return { api, clock, logs, make, dir, file, saved: () => JSON.parse(fs.readFileSync(file, 'utf8')) };
};

test("the raid's sets give every class its five pieces, asked for once", async () => {
  const w = world();
  w.api.season(2055);
  // Blizzard lists a set's items like this inside an item's answer: either way is read.
  const priest = w.api.answers.get('/data/wow/item-set/2063');
  priest.items = priest.items.map((item) => ({ item }));
  const tiers = w.make();
  const got = await tiers.of(ABYSS);
  assert.equal(got.name, 'The Venomous Abyss');
  assert.deepEqual(Object.keys(got.sets), Object.keys(TIER_CLASSES));
  for (const cls of Object.keys(TIER_CLASSES)) assert.deepEqual(got.sets[cls], five(2055, cls), cls);
  assert.equal(missingPieces(got.sets), '');
  assert.equal(w.api.calls.length, 13 + 65, 'no index, each set and piece once');
  assert.match(w.logs.join('\n'), /Tier pieces of The Venomous Abyss: all known \(sets 2055 to 2067\)/);

  w.clock.at += 30 * DAY;
  await tiers.of(ABYSS);
  assert.deepEqual((await w.make().of(ABYSS)).sets, got.sets, 'after a restart');
  assert.equal(w.api.calls.length, 13 + 65);
});

test("next season's sets in the data change nothing until its raid is in the table, then last season's are gone", async () => {
  const w = world();
  w.api.season(2055);
  w.api.season(2116);
  const tiers = w.make();
  assert.deepEqual((await tiers.of(ABYSS)).sets.MAGE, five(2055, 'MAGE'));
  // The officer added the new season; the old raid is still in its list.
  assert.deepEqual((await tiers.of([...CORE, ...ABYSS])).sets.MAGE, five(2116, 'MAGE'));
  assert.deepEqual([...pastRaids([...CORE, ...ABYSS])], [1317, 1320, 1324]);
  assert.deepEqual([...pastRaids(ABYSS)], []);
  assert.deepEqual([...pastRaids([{ id: 5 }])], []);
  // The raid's number is from the test realm: its name will do.
  for (const name of ['The Worldcore', 'Worldcore', 'the worldcore']) {
    assert.deepEqual((await tiers.of([{ id: 1331, name }])).sets.MAGE, five(2116, 'MAGE'), name);
  }

  const early = world();
  early.api.season(2055);
  assert.deepEqual((await early.make().of(CORE)).sets, {}, "last season's pieces never stand in");
});

test("a piece is one class's armor for a tier slot", () => {
  const plate = (type, more = {}) => pieceOf({ ...pieceAnswer(1, type, [2], 4), ...more });
  assert.deepEqual(plate('HEAD'), { cls: 'PALADIN', slot: 'HEAD' });
  assert.deepEqual(pieceOf(pieceAnswer(1, 'ROBE', [8], 1)), { cls: 'MAGE', slot: 'CHEST' });
  assert.deepEqual(pieceOf(pieceAnswer(1, 'HAND', [12], 2)), { cls: 'DEMONHUNTER', slot: 'HAND' });
  for (const [why, answer] of Object.entries({
    'not a tier slot': pieceAnswer(1, 'CLOAK', [2], 4),
    'mail on a paladin': pieceAnswer(1, 'HEAD', [2], 3),
    cosmetic: pieceAnswer(1, 'HEAD', [2], 5),
    'a weapon': pieceAnswer(1, 'HEAD', [2], 4, 2),
    'two classes': pieceAnswer(1, 'HEAD', [1, 2], 4),
    'no class': pieceAnswer(1, 'HEAD', null, 4),
    'an unknown class': pieceAnswer(1, 'HEAD', [99], 4),
    nothing: null,
    empty: {},
  })) {
    assert.equal(pieceOf(answer), null, why);
  }
});

test('half a set is used as far as it goes, and only the rest is asked for again, a day later', async () => {
  const w = world();
  w.api.season(2055);
  const mage = five(2055, 'MAGE');
  const rogue = five(2055, 'ROGUE');
  const { HEAD, ...rest } = mage;
  w.api.removeItem(HEAD);
  w.api.answers.delete('/data/wow/item-set/2064'); // rogue
  const tiers = w.make();
  const got = await tiers.of(ABYSS);
  assert.deepEqual(got.sets.MAGE, rest);
  assert.equal(got.sets.ROGUE, undefined);
  assert.equal(missingPieces(got.sets), 'Mage (head), Rogue');
  assert.match(w.logs.join('\n'), /Blizzard has none for Mage \(head\), Rogue/);

  w.api.season(2055);
  const before = w.api.calls.length;
  w.clock.at += DAY - 1;
  assert.equal(missingPieces((await tiers.of(ABYSS)).sets), 'Mage (head), Rogue');
  assert.equal(w.api.calls.length, before, 'at most once a day');
  w.clock.at += 1;
  const later = await tiers.of(ABYSS);
  assert.deepEqual([later.sets.MAGE, later.sets.ROGUE], [mage, rogue]);
  assert.equal(w.api.calls.length, before + 2 * 6, 'the two sets that were not whole');
});

test('a set that is not one class with one piece per slot is not guessed at', async () => {
  const w = world();
  w.api.season(2055);
  // Two heads in the druid's set; a warrior's legs in the monk's, and no set of the warrior's own.
  w.api.item(pieceAnswer(900, 'HEAD', [11], 2));
  w.api.set(2057, [...Object.values(five(2055, 'DRUID')), 900]);
  const monk = five(2055, 'MONK');
  w.api.set(2061, [monk.HEAD, monk.CHEST, five(2055, 'WARRIOR').LEGS]);
  w.api.answers.delete('/data/wow/item-set/2067');
  const { sets } = await w.make().of(ABYSS);
  assert.equal(missingPieces(sets), 'Druid (head), Monk, Warrior');

  // A second whole set for a class that has one.
  const twice = world();
  twice.api.season(3000);
  twice.api.season(2055);
  twice.api.set(2067, Object.values(five(3000, 'PALADIN')));
  const second = (await twice.make().of(ABYSS)).sets;
  assert.deepEqual(second.PALADIN, five(2055, 'PALADIN'));
  assert.equal(missingPieces(second), 'Warrior');
});

test('Blizzard failing half way stops the look-up; an hour later it goes on where it was', async () => {
  const w = world();
  w.api.season(2055);
  const { fetchImpl } = w.api;
  w.api.fetchImpl = async (url) => {
    if (w.api.calls.length === 20) w.api.down = 403;
    return fetchImpl(url);
  };
  const tiers = w.make();
  const got = await tiers.of(ABYSS);
  assert.deepEqual(Object.keys(got.sets), ['DEATHKNIGHT', 'DEMONHUNTER', 'DRUID']);
  assert.match(got.problem, /failed \(403\)/);
  assert.equal(w.api.calls.length, 21, 'it stops at the first failure');
  assert.match(w.logs.join('\n'), /could not be asked, again in an hour/);

  w.api.down = null;
  w.clock.at += HOUR - 1;
  await tiers.of(ABYSS);
  assert.equal(w.api.calls.length, 21);
  w.clock.at += 1;
  const again = await tiers.of(ABYSS);
  assert.equal(missingPieces(again.sets), '');
  assert.equal(again.problem, null);
  assert.equal(w.api.calls.length, 21 + 10 * 6, 'the three whole sets are not read again');
});

test('a raid newer than the list gets the newest sets with one for every class', async () => {
  const w = world();
  w.api.season(2116);
  w.api.season(2200);
  // No class sets, right below and above: of two pieces, and of five for everyone.
  w.api.set(2199, [901, 902]);
  w.api.set(2213, [901, 902]);
  for (const id of [903, 904, 905, 906, 907]) w.api.item(pieceAnswer(id, 'HEAD', null, 4));
  w.api.set(2214, [903, 904, 905, 906, 907]);
  const tiers = w.make();
  const later = [{ id: 1400, name: 'Some Later Raid' }];
  const got = await tiers.of(later);
  assert.equal(got.name, 'Some Later Raid');
  for (const cls of Object.keys(TIER_CLASSES)) assert.deepEqual(got.sets[cls], five(2200, cls), cls);
  assert.match(w.logs.join('\n'), /Tier pieces of Some Later Raid: all known \(sets 2200 to 2212\)/);
  assert.ok(!w.api.calls.includes('/data/wow/item/901'), 'only a set of exactly five is looked into');
  // Kept: the season after it is in the data before its raid opens.
  w.api.season(2300);
  w.clock.at += 30 * DAY;
  assert.deepEqual((await tiers.of(later)).sets.WARRIOR, five(2200, 'WARRIOR'));
});

test('newest sets that are not clearly one season are not guessed at', async () => {
  const all = Object.keys(TIER_CLASSES);
  for (const [why, more] of Object.entries({
    "only last season's": () => {},
    'a class set right above': (api) => api.season(2200) ?? api.season(2213, ['DEATHKNIGHT']),
    'a class set right below': (api) => api.season(2200) ?? api.season(2199, ['WARRIOR']),
    'a newer one that lacks a class': (api) => api.season(2200) ?? api.season(2220, all.slice(0, 12)),
    'not in a row': (api) => api.season(2200, all.slice(0, 6)) ?? api.season(2207, all.slice(6)),
    'the same class twice': (api) => api.season(2200, [...all.slice(0, 12), 'DEATHKNIGHT']),
    'a set of six': (api) => {
      api.season(2200);
      api.set(2206, [...Object.values(five(2200, 'MONK')), 900]);
    },
  })) {
    const w = world();
    w.api.season(2116);
    more(w.api);
    assert.deepEqual((await w.make().of([{ id: 1400 }])).sets, {}, why);
    assert.match(w.logs.join('\n'), /Tier pieces of raid 1400: Blizzard has none for any class$/, why);
  }
});

test('an older raid, no raid and no keys ask nothing', async () => {
  const w = world();
  w.api.season(2055);
  for (const raids of [[{ id: 1307 }], [], undefined]) assert.deepEqual((await w.make().of(raids)).sets, {});
  const noKeys = world({ env: {} });
  const got = await noKeys.make().of(ABYSS);
  assert.deepEqual(got.sets, {});
  assert.match(got.problem, /keys are not set/);
  for (const journal of [null, {}]) {
    const tiers = createTierSets({ dir: w.dir, journal: () => journal });
    assert.deepEqual((await tiers.of(ABYSS)).sets, {});
  }
  assert.equal(w.api.calls.length + noKeys.api.calls.length, 0);
});

test('a sim waits only so long, or until it is stopped; the look-up goes on', { timeout: 20000 }, async () => {
  const w = world();
  w.api.season(2055);
  let release;
  w.api.hold = new Promise((resolve) => (release = resolve));
  const tiers = w.make();
  const slow = await tiers.of(ABYSS, { waitMs: 20 });
  assert.deepEqual(slow.sets, {});
  assert.match(slow.problem, /still being asked/);
  const stop = new AbortController();
  const waiting = tiers.of(ABYSS, { signal: stop.signal });
  stop.abort();
  assert.deepEqual((await waiting).sets, {});
  assert.deepEqual((await tiers.of(ABYSS, { signal: stop.signal })).sets, {}, 'stopped before it began');
  release();
  assert.equal(missingPieces((await tiers.of(ABYSS)).sets), '');
  assert.equal(w.api.calls.length, 13 + 65, 'one look-up for all of them');

  // A pull began before it was asked: Blizzard isn't.
  const idle = world();
  idle.api.season(2055);
  const pull = new AbortController();
  pull.abort();
  assert.deepEqual((await idle.make().of(ABYSS, { signal: pull.signal })).sets, {});
  assert.equal(idle.api.calls.length, 0);
});

test('a damaged or strange file is asked for anew, and a folder that cannot be written asks once', async () => {
  for (const body of ['{"v":1,"ra', 'null', '[]', '{"v":1,"raids":[]}', '{"v":1,"raids":{"2055-2067":{"at":1,"sets":null}}}', '{"v":1,"raids":{"2055-2067":{"sets":{"MAGE":null}}}}']) {
    const w = world();
    w.api.season(2055);
    fs.mkdirSync(w.dir, { recursive: true });
    fs.writeFileSync(w.file, body);
    assert.equal(missingPieces((await w.make().of(ABYSS)).sets), '', body);
    assert.equal(w.saved().raids['2055-2067'].sets.PALADIN.set, 2062);
  }
  const w = world();
  w.api.season(2055);
  fs.writeFileSync(w.dir, 'a file where the folder should be');
  const tiers = w.make();
  assert.equal(missingPieces((await tiers.of(ABYSS)).sets), '');
  assert.equal(missingPieces((await tiers.of(ABYSS)).sets), '');
  assert.equal(w.api.calls.length, 13 + 65);
  assert.match(w.logs.join('\n'), /Could not save tier-sets\.json/);
});

test('a date saved while the clock was wrong, and a file of another version, do not hold the question up', async () => {
  const start = async (v, ahead) => {
    const w = world();
    w.api.season(2055);
    fs.mkdirSync(w.dir, { recursive: true });
    const entry = { at: w.clock.at, next: w.clock.at + ahead, sets: { MAGE: { ...five(2055, 'ROGUE'), set: 2060 } } };
    fs.writeFileSync(w.file, JSON.stringify({ v, raids: { '2055-2067': entry } }));
    const { sets } = await w.make().of(ABYSS);
    return [w.api.calls.length > 0, sets.MAGE.HEAD === five(2055, 'MAGE').HEAD];
  };
  assert.deepEqual(await start(1, DAY), [false, false], 'a day is waited for');
  assert.deepEqual(await start(1, DAY + 1), [true, false]);
  assert.deepEqual(await start(2, DAY), [true, true], 'nothing of another version is used');
});

test('two seasons share the file, and `again` does not wait for the next day', async () => {
  const w = world();
  w.api.season(2055);
  const tiers = w.make();
  await tiers.of(ABYSS);
  assert.equal(missingPieces((await tiers.of(CORE)).sets), 'any class');
  w.api.season(2116);
  assert.equal(missingPieces((await tiers.of(CORE)).sets), 'any class');
  // What simc-check.mjs finds is there for the server at once.
  assert.equal(missingPieces((await w.make().of(CORE, { again: true })).sets), '');
  assert.equal(missingPieces((await tiers.of(CORE)).sets), '');
  assert.deepEqual(Object.keys(w.saved().raids), ['2055-2067', '2116-2128']);
});

test('the list: thirteen sets a season, oldest first', () => {
  for (const { name, sets } of TIER_SEASONS) assert.equal(sets[1] - sets[0], 12, name);
  const order = (list) => assert.deepEqual(list, [...list].sort((a, b) => a - b));
  order(TIER_SEASONS.flatMap((r) => r.sets));
  order(TIER_SEASONS.flatMap((r) => r.raids));
});
