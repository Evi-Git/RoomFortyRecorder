import test from 'node:test';
import assert from 'node:assert/strict';
import { itemRows } from './simc-items.mjs';
import { buildSimcInput } from './simc-input.mjs';
import { toSimRecord } from './simc-record.mjs';
import { drop, gearOf, character, tableOf, CONTENT, TIER } from './simc-test-data.mjs';

const CHARACTER = character(66, [gearOf('MAIN_HAND', 11, { inv: 'WEAPON' }), gearOf('OFF_HAND', 12, { inv: 'SHIELD', ilvl: 701 })]);
const TABLE = tableOf([drop(20, 'FINGER', 4, 0), drop(30, 'CHEST', 4, 4, ['str']), drop(40, 'NECK', 4, 0)]);

const run = () => {
  const { items, warnings } = itemRows({ character: CHARACTER, table: TABLE, content: { ...CONTENT, tierSets: TIER } });
  const { rows } = buildSimcInput({ character: CHARACTER, items });
  const gain = { 'finger1': 1.01, 'finger2': 1.02, 'chest': 0.99, 'chest:30': 1.05 };
  const results = rows
    .filter((r) => r.itemId !== 40) // SimC could not load it
    .map((r) => ({ name: r.key, mean: 1000 * gain[r.catalyst ? `${r.slot}:${r.catalyst}` : r.slot], mean_error: 2 }));
  const json = {
    version: '1200-01',
    sim: {
      options: { fight_style: 'Patchwerk', max_time: 300, desired_targets: 1 },
      players: [{ collected_data: { dps: { mean: 1000 } } }],
      profilesets: { results: [...results, { name: 'not/one/of/ours/1/0/neck', mean: 9999 }] },
    },
  };
  return { rows, json, warnings };
};

const record = (more = {}) => {
  const { rows, json, warnings } = run();
  return toSimRecord({ json, rows, warnings, character: CHARACTER, table: TABLE, jobId: 'job1', now: () => 123, ...more });
};

test('the same record an import makes', () => {
  const rec = record();
  assert.deepEqual(Object.keys(rec).sort(), [
    'baseline', 'charIlvl', 'content', 'enemyCount', 'fightLength', 'fightStyle', 'items', 'key', 'metric', 'rawDifficulty',
    'reportId', 'season', 'simcVersion', 'simmedAt', 'source', 'specId', 'stage', 'targets', 'warnings',
  ]);
  assert.equal(rec.key, 'raid-myth.66.st');
  assert.equal(rec.source, 'simc');
  assert.equal(rec.simcVersion, '1200-01');
  assert.equal(rec.reportId, 'job1');
  assert.equal(rec.simmedAt, 123);
  assert.equal(rec.charIlvl, 695.5);
  assert.deepEqual(Object.keys(rec.items).sort(), ['20', '30']);
  assert.deepEqual(rec.items['20'], {
    journalEncounterId: 500, encounterId: 3000, instanceId: 1320, slot: 'finger2', ilvl: 700, track: 'Myth', gain: 20, pct: 2, meanError: 2,
  });
  assert.equal(rec.items['30'].pct, -1);
  assert.deepEqual(rec.items['30'].catalyst, { gain: 50, pct: 5, source: '30' });
  assert.deepEqual(rec.warnings, ['SimC could not sim 1 item row']);
});

test('a worn item SimC reads at another level is said', () => {
  const { rows, json } = run();
  json.sim.players[0].gear = { main_hand: { ilevel: 690 }, off_hand: { ilevel: 48 } };
  const rec = toSimRecord({ json, rows, character: CHARACTER, table: TABLE, jobId: 'j' });
  assert.ok(rec.warnings.includes('SimC reads another item level than the armory for: off hand'));
});

test('a result from an earlier stage is measured against that stage', () => {
  const { rows, json } = run();
  json.sim.profilesets.results = [{ name: rows[0].key, mean: 550, gainBase: 500, mean_error: 1 }];
  const rec = toSimRecord({ json, rows, character: CHARACTER, table: TABLE, jobId: 'j' });
  assert.equal(rec.items['20'].pct, 10);
});

test('no result is an error, not an empty record', () => {
  const { rows, json } = run();
  assert.throws(() => record({ json: {} }), /no result/);
  assert.throws(() => toSimRecord({ json: { ...json, sim: { ...json.sim, profilesets: { results: [] } } }, rows, character: CHARACTER, table: TABLE, jobId: 'j' }), /any of the items/);
});
