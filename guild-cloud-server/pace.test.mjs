// The boss's finer health line in the pull report, the pulls pace.mjs picks
// from, and the one-time read of older pulls. Made-up fights, except one.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { analyzePull, PACE_MAX_POINTS, PACE_STEP, readPace } from './pulldesk-analyze.mjs';
import { createPace, MAX_BUNDLE_KEYS, pickPulls } from './pace.mjs';
import { createPullDesk, PREP_VERSION } from './pulldesk.mjs';
import { until } from './test-helpers.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const contract = JSON.parse(fs.readFileSync(path.join(here, '../tools/addon/pace-contract.json'), 'utf8'));
const BOSS = 240001;
const RAIDER = 'Aegisvow';

// ---- Made-up logs ---------------------------------------------------------------

const stamp = (t) => {
  const ms = Math.round(t * 1000);
  const two = (n) => String(n).padStart(2, '0');
  return `12/20/2026 20:${two(Math.floor(ms / 60000))}:${two(Math.floor(ms / 1000) % 60)}.${String(ms % 1000).padStart(3, '0')}`;
};
/** One hit on an enemy, which has `hp` (tenths of a percent of `max`) left after it. */
const hit = (t, hp, { npc = BOSS, copy = 1, max = 1e9, flags = '0xa48' } = {}) => {
  const guid = `Creature-0-1-2913-1-${npc}-00000000${String(copy).padStart(2, '0')}`;
  return [
    t,
    `SPELL_DAMAGE,Player-1-00000001,"${RAIDER}-Area52-US",0x512,0x80000000,${guid},"Enemy, the ${npc}th",${flags},0x80000000,585,"Smite",0x2,${guid},0000000000000000,${Math.round((hp / 1000) * max)},${max},0,0,0,0,0,0,0,0,0,12.50,13.50,2913,1.2,90,1000,1000,-1,2,0,0,0,nil,nil,nil`,
  ];
};
const fight = (hits, { seconds, kill = false, encounterId = 3540, difficultyId = 16, end = true }) =>
  `${[
    `${stamp(0)}  ENCOUNTER_START,${encounterId},"Test Boss",${difficultyId},20,2913`,
    ...hits.sort((a, b) => a[0] - b[0]).map(([t, line]) => `${stamp(t)}  ${line}`),
    ...(end ? [`${stamp(seconds)}  ENCOUNTER_END,${encounterId},"Test Boss",${difficultyId},20,${kill ? 1 : 0},${Math.round(seconds * 1000)}`] : []),
  ].join('\n')}\n`;
/** A boss at `line` (one value every 3 s), hit at exactly those moments. */
const along = (line, more) => line.map((hp, i) => hit(i * PACE_STEP, hp, more));
const steady = (from, to, seconds, more, start = 1) => {
  const hits = [];
  for (let t = start; t < seconds; t += 1) hits.push(hit(t, from + ((to - from) * t) / seconds, more));
  return hits;
};
/** The report's line, the same when only that is read. */
const paceOf = (text) => {
  const { pace } = analyzePull(text);
  assert.deepEqual(readPace(text.split('\n')), pace, 'the quick reader agrees');
  return pace;
};
const numbers = (pace) => pace.hp.split(',').map(Number);

// ---- The line ----------------------------------------------------------------------

test('the line is as the contract gives it', () => {
  assert.equal(PACE_STEP, contract.step);
  assert.equal(PACE_MAX_POINTS, contract.maxPoints);
  const { npc, kill, best } = contract.pace['3540-16'];
  const line = (hp) => hp.split(',').map(Number);
  assert.deepEqual(paceOf(fight(along(line(kill.hp), { npc }), { seconds: kill.seconds, kill: true })), { step: 3, bosses: 1, npc, left: 0, hp: kill.hp });
  assert.deepEqual(paceOf(fight(along(line(best.hp), { npc }), { seconds: best.seconds })), { step: 3, bosses: 1, npc, left: best.left, hp: best.hp });
});

test('between two hits the line runs straight, from full health at the pull', () => {
  // Hit at 2 s (98%), 4 s (94%) and 8.5 s (85%); the pull ends at 12.4 s.
  const pace = paceOf(fight([hit(2, 980), hit(4, 940), hit(8.5, 850)], { seconds: 12.4 }));
  assert.deepEqual(numbers(pace), [1000, 960, 900, 850, 850]);
  assert.equal(pace.left, 850);
  // The same as a kill: down to nothing at the end.
  assert.deepEqual(numbers(paceOf(fight([hit(2, 980), hit(4, 940), hit(8.5, 850)], { seconds: 12.4, kill: true }))), [1000, 960, 900, 741, 87]);
});

test('a full line has one value every 3 s of the length the bundle gives, rounded up or down', () => {
  for (const seconds of [23.6, 24, 24.4]) assert.equal(numbers(paceOf(fight(steady(1000, 500, seconds), { seconds }))).length, 9, String(seconds));
  assert.equal(numbers(paceOf(fight(steady(1000, 500, 1500), { seconds: 1500 }))).length, PACE_MAX_POINTS, 'no more than 20 minutes');
});

test('two bosses: no line, also when the second one comes later', () => {
  const both = (max, start, copy = 1) => [...steady(1000, 400, 60), ...steady(1000, 400, 60, { npc: 240009, max, copy }, start)];
  assert.deepEqual(paceOf(fight(both(1e9, 1), { seconds: 60 })), { step: 3, bosses: 2 });
  assert.deepEqual(paceOf(fight(both(3e8, 40), { seconds: 60 })), { step: 3, bosses: 2 });
  assert.equal(paceOf(fight(both(2.9e8, 40), { seconds: 60 })).bosses, 1, 'under 30% of its health is an add');
  // Two of the same kind, like the bosses of a council sharing an id.
  assert.deepEqual(paceOf(fight([...steady(1000, 400, 60), ...steady(1000, 400, 60, { copy: 2 })], { seconds: 60 })), { step: 3, bosses: 2 });
});

test('adds with more health than the boss are never taken for it', () => {
  const big = (copies) => Array.from({ length: copies }, (_, i) => steady(1000, 10, 60, { npc: 240009, max: 2e9, copy: i + 1 }, 20 + i)).flat();
  assert.deepEqual(paceOf(fight([...steady(1000, 400, 60), ...big(1)], { seconds: 60 })), { step: 3, bosses: 2 });
  const many = paceOf(fight([...steady(1000, 400, 60), ...big(4)], { seconds: 60 }));
  assert.equal(many.npc, BOSS, 'more than three of a kind are adds');
  assert.equal(many.left, 410);
  // The old line follows the enemy with the most health.
  assert.ok(analyzePull(fight([...steady(1000, 400, 60), ...big(1)], { seconds: 60 })).bossPercent < 5);
});

test('a boss that gets health back: the line ends where it was lowest', () => {
  const hits = [...steady(1000, 100, 30), ...steady(1000, 700, 60, {}, 31)];
  const pace = paceOf(fight(hits, { seconds: 60 }));
  assert.equal(pace.healed, true);
  assert.equal(numbers(pace).length, 10, 'up to 27 s; its lowest was seen at 29 s');
  assert.equal(pace.left, 705, 'what was left is from the end of the pull');
  // Half a point is no new health bar.
  const small = paceOf(fight([hit(3, 900), hit(6, 905), hit(9, 800)], { seconds: 9 }));
  assert.deepEqual([small.healed, small.hp], [undefined, '1000,900,905,800']);
});

test('no line: the boss came later, nothing was hit, or the log has no end', () => {
  const none = { step: 3, bosses: 0 };
  assert.deepEqual(paceOf(fight(steady(1000, 400, 60, {}, 11), { seconds: 60 })), none);
  assert.deepEqual(paceOf(fight([hit(2, 500, { npc: 240009, max: 1e6 }), ...steady(1000, 400, 60, {}, 11)], { seconds: 60 })), none, 'a small one first');
  assert.deepEqual(paceOf(fight([], { seconds: 60 })), none);
  assert.deepEqual(paceOf(fight(steady(1000, 400, 60), { seconds: 60, end: false })), none);
});

test('friends and what raiders control are no bosses', () => {
  const friend = (flags) => steady(1000, 400, 60, { npc: 240009, max: 5e9, flags });
  for (const flags of ['0xa18', '0x2114', '0x2148']) assert.equal(paceOf(fight([...steady(1000, 400, 60), ...friend(flags)], { seconds: 60 })).npc, BOSS, flags);
});

test('a hole in the log: the line ends before it, unless nothing was lost in it', () => {
  const hole = (to) => [...steady(1000, 800, 30), ...[50, 51, 52, 53].map((t) => hit(t, to))];
  assert.equal(numbers(paceOf(fight(hole(400), { seconds: 54 }))).length, 10);
  assert.equal(numbers(paceOf(fight(hole(790), { seconds: 54 }))).length, 19, 'nobody could hit it for a while');
  const unseenKill = paceOf(fight(steady(1000, 500, 30), { seconds: 90, kill: true }));
  assert.equal(numbers(unseenKill).length, 10, 'half of it is not made up');
});

test('a real log: the boss of two health bars, read both ways', () => {
  const text = fs.readFileSync(path.join(here, '../tests/logs/retail/beloren_boss_hp.txt'), 'utf8');
  const pace = paceOf(text);
  assert.deepEqual([pace.bosses, pace.npc, pace.left, pace.healed], [1, 240387, 818, true]);
  assert.equal(pace.hp.slice(0, 31), '1000,980,939,892,843,795,753,71');
});
