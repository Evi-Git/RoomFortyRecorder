import test from 'node:test';
import assert from 'node:assert/strict';
import { itemRows } from './simc-items.mjs';
import { buildSimcInput, itemText } from './simc-input.mjs';
import { drop, gearOf, character, tableOf, CONTENT, TIER } from './simc-test-data.mjs';

const HEAD = gearOf('HEAD', 10, {
  bonusIds: [1, 2],
  enchantId: 3,
  gemIds: [4, 5],
  gemBonusIds: [[], [6, 7]],
  craftedStats: [32, 36],
  dropLevel: 80,
  stats: { str: 100, sta: 200, crit: 50, spi: 9 },
});
const gear = () => [HEAD, gearOf('MAIN_HAND', 11, { inv: 'WEAPON' }), gearOf('OFF_HAND', 12, { inv: 'SHIELD' })];
const build = (c, items = [], options = undefined) => buildSimcInput({ character: c, items, options });

test('the text: a nameless actor, the worn gear and one profileset per row', () => {
  const c = { ...character(66, gear()), name: 'Testpal', realm: 'Testrealm' };
  const { items } = itemRows({ character: c, table: tableOf([drop(20, 'NECK', 4, 0), drop(21, 'TWOHWEAPON', 2, 8, ['str'])]), content: CONTENT });
  const out = build(c, items, { threads: 3 });
  assert.doesNotMatch(out.text, /Testpal|Testrealm/i);
  const lines = out.text.split('\n');
  for (const line of [
    'paladin="Baseline"', 'level=90', 'race=human', 'spec=protection', `talents=${c.talents}`,
    'head=,id=10,bonus_id=1/2,enchant_id=3,gem_id=4/5,gem_bonus_id=0/6:7,crafted_stats=32/36,drop_level=80,stats=100str_200sta_50crit',
    'threads=3', 'process_priority=low', 'target_error=0.1',
    'profileset."1320/500/raid-myth/20/700/0/neck////"=neck=,id=20,ilevel=700',
  ]) assert.ok(lines.includes(line), line);
  assert.deepEqual(out.rows, [{ key: '1320/500/raid-myth/20/700/0/neck////', itemId: 20, slot: 'neck', ilvl: 700, journalEncounterId: 500, instanceId: 1320 }]);
  assert.deepEqual(out.warnings, []);
});

test('worn stats and ilevel= never go together', () => {
  // SimC scales stats= up when ilevel= is beside it.
  assert.equal(itemText({ itemId: 1, ilvl: 690, bonusIds: [2], stats: { str: 9 } }), ',id=1,bonus_id=2,stats=9str');
  // Without bonus ids nothing else gives the level, so the level wins.
  assert.equal(itemText({ itemId: 1, ilvl: 690, stats: { str: 9 } }), ',id=1,ilevel=690');
});

test('a two-hander row empties the off hand', () => {
  const c = character(251, [gearOf('MAIN_HAND', 11, { inv: 'WEAPON' }), gearOf('OFF_HAND', 12, { inv: 'WEAPON' })]);
  const { items } = itemRows({ character: c, table: tableOf([drop(21, 'TWOHWEAPON', 2, 8, ['str'])]), content: CONTENT });
  const { text } = build(c, items);
  assert.match(text, /^profileset\."[^"]+"\+=off_hand=$/m);
});

test('a catalyst row takes the drop\'s stats and is filed under the drop', () => {
  const c = character(66, gear());
  const { items } = itemRows({ character: c, table: tableOf([drop(30, 'CHEST', 4, 4, ['str'])]), content: { ...CONTENT, tierSets: TIER } });
  const out = build(c, items);
  assert.match(out.text, /=chest=,id=9003,redirected_base_stats=30,ilevel=700$/m);
  assert.equal(out.rows[1].catalyst, '30');
});

test('nothing that names a file gets through any string', () => {
  const evil = 'x html=/tmp/x\njson2=/tmp/y input=/etc/passwd';
  const bad = (more) => gearOf('HEAD', 10, more);
  const c = {
    ...character(66, [
      bad({ inv: evil, bonusIds: [evil, 1], enchantId: evil, gemIds: [evil, 4], gemBonusIds: [[evil]], craftedStats: [evil], dropLevel: evil, stats: { str: evil, [evil]: 5 }, ilvl: evil, name: evil, redirectId: evil }),
      gearOf('MAIN_HAND', 11, { inv: evil }),
      gearOf(evil, 12),
    ]),
    race: evil,
    name: evil,
    realm: evil,
  };
  const table = tableOf([drop(20, 'NECK', 4, 0, [], { name: evil }), drop(21, evil, 4, 0, [], { name: evil }), drop(evil, 'NECK', 4, 0)]);
  const { items } = itemRows({ character: c, table, content: CONTENT });
  const out = build(c, items, {});
  assert.doesNotMatch(out.text, /html|json2|input|passwd|tmp/);
  for (const line of out.text.split('\n')) assert.ok(line === '' || /^[^\s=]+=\S*$/.test(line), line);

  const good = character(66, gear());
  const row = { itemId: 20, slot: 'neck', ilvl: 700, difficulty: 'raid-myth', journalEncounterId: 500, instanceId: 1, wear: { neck: { itemId: 20 } } };
  for (const [field, value] of [['difficulty', evil], ['slot', evil], ['swapTag', evil], ['catalyst', evil], ['catalyst', '1"'], ['wear', { [evil]: { itemId: 1 } }], ['wear', { neck: { itemId: evil } }]]) {
    assert.throws(() => build(good, [{ ...row, [field]: value }]), /Bad item row|no usable id/, field);
  }
  assert.throws(() => build({ ...good, talents: evil }), /talents/);
  assert.throws(() => build({ ...good, talents: `${good.talents}\n` }), /talents/);
  assert.throws(() => build({ ...good, class: evil }), /don't match/);
  assert.throws(() => build({ ...good, specId: evil }), /can't sim/);
  assert.throws(() => build({ ...good, level: evil }), /level/);
  for (const key of ['targets', 'maxTime', 'targetError', 'iterations', 'threads']) assert.throws(() => build(good, [], { [key]: evil }), /out of range/, key);
  assert.throws(() => build(good, [], { fightStyle: evil }), /fight style/);
  assert.throws(() => itemText({ itemId: evil }), /usable id/);
});

test('refused in plain words: a healer, no gear, no talents', () => {
  assert.throws(() => build({ ...character(66, gear()), specId: 65 }), /Healers use QE Live/);
  assert.throws(() => build(character(66, [HEAD])), /no recent gear/);
  assert.throws(() => build({ ...character(66, gear()), talents: null }), /no talents/);
});

test('an unknown race is left out and said', () => {
  const out = build({ ...character(66, gear()), race: 'murloc' });
  assert.doesNotMatch(out.text, /race=/);
  assert.deepEqual(out.warnings, ['Race unknown, SimC used its default']);
});
