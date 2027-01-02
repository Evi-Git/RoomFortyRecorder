import test from 'node:test';
import assert from 'node:assert/strict';
import { itemRows, isTwoHander, specOf, SPECS, wornTwoHander } from './simc-items.mjs';
import { drop, gearOf, character, tableOf, CONTENT, TIER } from './simc-test-data.mjs';

const rows = (c, items, content = CONTENT) => itemRows({ character: c, table: tableOf(items), content });
const places = (out) => out.items.map((r) => `${r.itemId}:${r.slot}${r.catalyst ? ':cat' : ''}`);

const paladin = () => character(66, [gearOf('MAIN_HAND', 1001, { inv: 'WEAPON' }), gearOf('OFF_HAND', 1002, { inv: 'SHIELD' })]);

test('a spec gets its armor type, its main stat and its weapons only', () => {
  const out = rows(paladin(), [
    drop(1, 'HEAD', 4, 4, ['str', 'int']),
    drop(2, 'HEAD', 4, 3), // mail
    drop(3, 'CLOAK', 4, 1),
    drop(4, 'WEAPON', 2, 7, ['str']), // sword
    drop(5, 'WEAPON', 2, 15, ['agi']), // dagger
    drop(6, 'TWOHWEAPON', 2, 8, ['str']), // no two-handers for protection
    drop(7, 'SHIELD', 4, 6),
    drop(8, 'HOLDABLE', 4, 0, ['int']),
    drop(9, 'TRINKET', 4, 0, ['int']),
    drop(10, 'TRINKET', 4, 0, []),
    drop(11, '', 9, 0), // a recipe
  ]);
  assert.deepEqual(places(out), [
    '1:head', '3:back', '4:main_hand', '7:off_hand', '10:trinket1', '10:trinket2',
  ]);
  assert.equal(out.items[0].ilvl, 700);
});

test('rings keep the enchant and gems of their own slot, and the copy worn is the only one replaced', () => {
  const c = character(66, [
    gearOf('MAIN_HAND', 1001, { inv: 'WEAPON' }),
    gearOf('FINGER_1', 20, { enchantId: 11, gemIds: [501] }),
    gearOf('FINGER_2', 21, { enchantId: 12 }),
  ]);
  const out = rows(c, [drop(30, 'FINGER', 4, 0), drop(21, 'FINGER', 4, 0)]);
  assert.deepEqual(places(out), ['30:finger1', '30:finger2', '21:finger2']);
  assert.deepEqual(out.items[0].wear.finger1, { itemId: 30, ilvl: 700, enchantId: 11, gemIds: [501], gemBonusIds: undefined });
  assert.equal(out.items[1].wear.finger2.enchantId, 12);
});

test('dual wield tries both hands; a two-hander empties the off hand', () => {
  const c = character(251, [gearOf('MAIN_HAND', 1001, { inv: 'WEAPON', enchantId: 7 }), gearOf('OFF_HAND', 1002, { inv: 'WEAPON', enchantId: 8 })]);
  const out = rows(c, [drop(40, 'WEAPON', 2, 7, ['str']), drop(41, 'TWOHWEAPON', 2, 8, ['str'])]);
  assert.deepEqual(places(out), ['40:main_hand', '40:off_hand', '41:main_hand']);
  assert.equal(out.items[1].wear.off_hand.enchantId, 8);
  assert.equal(out.items[2].wear.off_hand, null);
});

test('one-hand and off-hand drops are skipped with a warning while a two-hander is worn', () => {
  const c = character(62, [gearOf('MAIN_HAND', 1001, { inv: 'TWOHWEAPON' })]);
  const out = rows(c, [drop(50, 'WEAPON', 2, 7, ['int']), drop(51, 'HOLDABLE', 4, 0, ['int']), drop(52, 'TWOHWEAPON', 2, 10, ['int'])]);
  assert.deepEqual(places(out), ['52:main_hand']);
  assert.deepEqual(out.warnings, ['Not simmed, you wear a two-hander and these need a second item: Item 50, Item 51']);
});

test('fury holds a two-hander in either hand', () => {
  const c = character(72, [gearOf('MAIN_HAND', 1001, { inv: 'TWOHWEAPON' }), gearOf('OFF_HAND', 1002, { inv: 'TWOHWEAPON' })]);
  assert.deepEqual(places(rows(c, [drop(60, 'TWOHWEAPON', 2, 8, ['str'])])), ['60:main_hand', '60:off_hand']);
});

test('a hunter takes ranged weapons, and a wand is not a two-hander', () => {
  assert.equal(isTwoHander('RANGEDRIGHT', 3), true);
  assert.equal(isTwoHander('RANGEDRIGHT', 19), false);
  const c = character(253, [gearOf('MAIN_HAND', 1001, { inv: 'RANGED' })]);
  assert.deepEqual(places(rows(c, [drop(70, 'RANGEDRIGHT', 2, 3, ['agi'])])), ['70:main_hand']);
});

test('tokens and the catalyst use the tier pieces passed in, else warn', () => {
  const items = [
    drop(80, '', 15, 0, [], { tokenSlot: 'HEAD', classes: ['PALADIN'] }),
    drop(81, '', 15, 0, [], { tokenSlot: 'HEAD', classes: ['MAGE'] }),
    drop(82, 'CHEST', 4, 4, ['str']),
  ];
  const known = rows(paladin(), items, { ...CONTENT, tierSets: TIER });
  assert.deepEqual(places(known), [`${TIER.PALADIN.HEAD}:head`, '82:chest', '82:chest:cat']);
  assert.deepEqual(known.items[2].wear.chest, { itemId: TIER.PALADIN.CHEST, ilvl: 700, redirectId: 82 });
  assert.equal(known.items[2].catalyst, '82');
  assert.deepEqual(known.warnings, []);

  const unknown = rows(paladin(), items);
  assert.deepEqual(places(unknown), ['82:chest']);
  assert.match(unknown.warnings.join('\n'), /tier piece this token gives is not known/);
  assert.match(unknown.warnings.join('\n'), /Catalyst versions not simmed/);
});

test('a raid of the season before never gives the new tier pieces', () => {
  const token = (id) => drop(id, '', 15, 0, [], { tokenSlot: 'HEAD', classes: ['PALADIN'] });
  const raid = (id, ...items) => ({ id, bosses: [{ journalId: 500 + id, items }] });
  const out = itemRows({
    character: paladin(),
    table: { raids: [raid(1, token(80), drop(82, 'CHEST', 4, 4, ['str'])), raid(2, token(81))] },
    content: { ...CONTENT, tierSets: TIER, pastRaids: [1] },
  });
  assert.deepEqual(out.items.map((r) => [r.itemId, r.instanceId, !!r.catalyst]), [[82, 1, false], [TIER.PALADIN.HEAD, 2, false]]);
});

test('an any-slot token tries each tier slot', () => {
  const out = rows(paladin(), [drop(90, '', 5, 2, [], { tokenSlot: 'ANY' })], { ...CONTENT, tierSets: TIER });
  assert.deepEqual(out.items.map((r) => r.slot), ['head', 'shoulder', 'chest', 'hands', 'legs']);
});

test('what is not known is said, not guessed', () => {
  const out = itemRows({
    character: paladin(),
    table: { raids: [{ id: 1, bosses: [{ journalId: 2, items: null }, { journalId: 3, items: [drop(5, '', null, null)] }] }] },
    content: CONTENT,
  });
  assert.deepEqual(out.items, []);
  assert.deepEqual(out.warnings, ["Some bosses' drops are not loaded yet", 'Not simmed, no item details yet: Item 5']);
});

test('item level comes from the content, by boss where given', () => {
  const out = rows(paladin(), [drop(1, 'NECK', 4, 0)], { difficulty: 'raid-heroic', ilvl: 600, bossIlvl: { 500: 610 } });
  assert.equal(out.items[0].ilvl, 610);
  assert.throws(() => rows(paladin(), [drop(1, 'NECK', 4, 0)], { difficulty: 'raid-myth' }), /No item level/);
  assert.throws(() => rows(paladin(), [], { difficulty: 'raid-lfr', ilvl: 1 }), /Unknown difficulty/);
});

test('healers and unknown specs are refused in one sentence', () => {
  for (const id of [65, 105, 256, 257, 264, 270, 1468]) assert.throws(() => specOf(id), /Healers use QE Live/);
  assert.throws(() => specOf(9999), /can't sim this spec/);
  assert.equal(Object.keys(SPECS).length, 33);
});

// The weapon types SimC's bundled raid profiles wear: [spec, hand, inventory type, item class, subclass].
const PROFILE_WEAPONS = [
  [250, 'main_hand', 'TWOHWEAPON', 2, 1], [251, 'main_hand', 'WEAPONMAINHAND', 2, 0], [251, 'off_hand', 'WEAPON', 2, 7],
  [252, 'main_hand', 'TWOHWEAPON', 2, 1], [1480, 'main_hand', 'WEAPON', 2, 15], [1480, 'off_hand', 'WEAPON', 2, 7],
  [577, 'main_hand', 'WEAPONMAINHAND', 2, 0], [577, 'off_hand', 'WEAPON', 2, 9], [581, 'main_hand', 'WEAPONMAINHAND', 2, 0],
  [581, 'off_hand', 'WEAPON', 2, 9], [103, 'main_hand', 'TWOHWEAPON', 2, 6], [253, 'main_hand', 'RANGED', 2, 2],
  [254, 'main_hand', 'RANGED', 2, 2], [255, 'main_hand', 'TWOHWEAPON', 2, 1], [62, 'main_hand', 'WEAPON', 2, 15],
  [62, 'off_hand', 'HOLDABLE', 4, 0], [63, 'main_hand', 'WEAPON', 2, 15], [64, 'off_hand', 'HOLDABLE', 4, 0],
  [268, 'main_hand', 'TWOHWEAPON', 2, 6], [269, 'main_hand', 'TWOHWEAPON', 2, 6], [66, 'main_hand', 'WEAPONMAINHAND', 2, 0],
  [66, 'off_hand', 'SHIELD', 4, 6], [70, 'main_hand', 'TWOHWEAPON', 2, 1], [258, 'main_hand', 'WEAPON', 2, 15],
  [258, 'off_hand', 'HOLDABLE', 4, 0], [259, 'main_hand', 'WEAPON', 2, 15], [259, 'off_hand', 'WEAPON', 2, 15],
  [260, 'main_hand', 'WEAPONMAINHAND', 2, 0], [260, 'off_hand', 'WEAPON', 2, 15], [261, 'main_hand', 'WEAPON', 2, 15],
  [261, 'off_hand', 'WEAPON', 2, 15], [262, 'main_hand', 'WEAPON', 2, 15], [262, 'off_hand', 'SHIELD', 4, 6],
  [263, 'main_hand', 'WEAPONMAINHAND', 2, 0], [263, 'off_hand', 'WEAPON', 2, 0], [265, 'main_hand', 'WEAPON', 2, 15],
  [266, 'off_hand', 'HOLDABLE', 4, 0], [267, 'main_hand', 'WEAPON', 2, 15], [71, 'main_hand', 'TWOHWEAPON', 2, 1],
  [72, 'main_hand', 'TWOHWEAPON', 2, 1], [72, 'off_hand', 'TWOHWEAPON', 2, 6], [73, 'main_hand', 'WEAPONMAINHAND', 2, 0],
  [73, 'off_hand', 'SHIELD', 4, 6],
];

test('every weapon type the bundled profiles wear is offered to its spec', () => {
  for (const [specId, hand, inv, itemClass, subclass] of PROFILE_WEAPONS) {
    const c = character(specId, [gearOf('MAIN_HAND', 1001, { inv: 'WEAPON' })]);
    const out = rows(c, [drop(1, inv, itemClass, subclass)]);
    assert.ok(out.items.some((r) => r.slot === hand), `${specId} ${hand} ${inv} ${subclass}`);
  }
});

test('survival takes no maces; enhancement dual wields axes, maces, fists and daggers', () => {
  const survival = character(255, [gearOf('MAIN_HAND', 1001, { inv: 'TWOHWEAPON' })]);
  assert.deepEqual(rows(survival, [drop(1, 'TWOHWEAPON', 2, 5), drop(2, 'WEAPON', 2, 4)]).items, []);
  const shaman = character(263, [gearOf('MAIN_HAND', 1001, { inv: 'WEAPON' }), gearOf('OFF_HAND', 1002, { inv: 'WEAPON' })]);
  const out = rows(shaman, [0, 4, 13, 15, 7].map((sub) => drop(100 + sub, 'WEAPON', 2, sub)));
  assert.deepEqual([...new Set(out.items.map((r) => r.itemId))], [100, 104, 113, 115]);
  assert.equal(out.items.length, 8);
});

test('an off-hand enchant only goes from a weapon to a weapon', () => {
  const holding = (inv) => character(262, [gearOf('MAIN_HAND', 1001, { inv: 'WEAPON' }), gearOf('OFF_HAND', 1002, { inv, enchantId: 7 })]);
  assert.equal(rows(holding('SHIELD'), [drop(1, 'SHIELD', 4, 6)]).items[0].wear.off_hand.enchantId, undefined);
  const rogue = (inv) => character(260, [gearOf('MAIN_HAND', 1001, { inv: 'WEAPON' }), gearOf('OFF_HAND', 1002, { inv, enchantId: 7 })]);
  const dagger = (inv) => rows(rogue(inv), [drop(1, 'WEAPON', 2, 15)]).items[0].wear.off_hand;
  assert.equal(dagger('WEAPON').enchantId, 7);
  assert.equal(dagger('HOLDABLE').enchantId, undefined);
});

test('a weapon already worn in one hand only replaces that copy', () => {
  const c = character(260, [gearOf('MAIN_HAND', 1001, { inv: 'WEAPON' }), gearOf('OFF_HAND', 40, { inv: 'WEAPON' })]);
  assert.deepEqual(places(rows(c, [drop(40, 'WEAPON', 2, 7)])), ['40:off_hand']);
});

test('a lone wand leaves the off hand free, a gun does not', () => {
  const holdable = [drop(1, 'HOLDABLE', 4, 0)];
  assert.deepEqual(places(rows(character(62, [gearOf('MAIN_HAND', 1001, { inv: 'RANGEDRIGHT' })]), holdable)), ['1:off_hand']);
  assert.equal(wornTwoHander({ inv: 'RANGEDRIGHT' }, 'hunter'), true);
});

test('a drop that is already a tier piece has no catalyst row', () => {
  const out = rows(paladin(), [drop(TIER.PALADIN.CHEST, 'CHEST', 4, 4)], { ...CONTENT, tierSets: TIER });
  assert.deepEqual(places(out), [`${TIER.PALADIN.CHEST}:chest`]);
});
