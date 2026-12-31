import test from 'node:test';
import assert from 'node:assert/strict';
import { itemRows, isTwoHander, specOf, SPECS } from './simc-items.mjs';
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
