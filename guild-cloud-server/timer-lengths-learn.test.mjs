// What a boss's pulls teach about its timers (timer-lengths-learn.mjs). All synthetic.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { learnTimers, numberPhases, validEntry, MAX_ROWS } from './timer-lengths-learn.mjs';

const A = 1100001; // 20 s, in every phase
const B = 1100002; // 25 s in phase 1
const C = 1100003; // 25 s in phase 2
const J = 1100009; // lands near timer ends by chance

const PHASES = [
  { n: 1, t: 0, label: 'Phase 1' },
  { n: 2, t: 100, label: 'Phase 2' },
];
const cast = (t, spellId, kind = 'cast') => ({ t, spellId, kind });
const timer = (at, duration, ended = at + duration, how = 1) => [at, duration, ended, how];

/**
 * One pull. Phase 1: A (20 s) and B (25 s), phase 2 arrives at 100 with timers
 * of 8 and 40 s, then A again and C (25 s). `jitter` moves J around.
 */
const boss = (jitter = 0, { extra = [], extraCasts = [] } = {}) => ({
  seconds: 200,
  phases: PHASES,
  timers: [
    timer(0, 20),
    timer(0, 25),
    timer(20, 20),
    timer(25, 25),
    timer(40, 20),
    timer(100.2, 8),
    timer(100.2, 40),
    timer(108.2, 20),
    timer(108.2, 25),
    timer(133.2, 25),
    timer(150, 30, 151, 2), // canceled
    ...extra,
  ],
  casts: [
    cast(20.2, A),
    cast(40.1, A),
    cast(60.3, A),
    cast(128.4, A),
    cast(23.6, B, 'begin'),
    cast(25.1, B),
    cast(48.6, B, 'begin'),
    cast(50.1, B),
    cast(133.3, C),
    cast(158.3, C),
    cast(151.1, J), // at the canceled timer's end
    cast(20 + jitter, J),
    cast(40 - jitter, J),
    ...extraCasts,
  ],
});
const pulls = () => [boss(1.3), boss(-1.1), boss(0.9)];
const row = (entry, duration, stage) => entry.lengths.find((r) => r[0] === duration && r[2] === stage);

test('phases are numbered as the addon clock counts them', () => {
  const stages = (list) => numberPhases(list.map(([label, intermission], i) => ({ n: i + 1, t: i * 10, label, intermission }))).map((p) => p.stage).join(' ');
  // The same cases as tools/addon/test_fight.lua "A6-F1".
  assert.equal(stages([['Stage One'], ['Stage Two'], ['Intermission: Coil'], ['Stage Three']]), '1 2 2.5 3');
  assert.equal(stages([['P1'], ['Intermission 1'], ['Intermission 2'], ['P2']]), '1 1.5 1.75 2');
  assert.equal(stages([['P1'], ['The Void', true], ['Intermission?', false]]), '1 1.5 2');
  assert.equal(stages([[undefined], [undefined]]), '1 2');
  assert.deepEqual(numberPhases(null), []);
});

test('learns the spell of each length, per phase where one length means two spells', () => {
  const entry = learnTimers(pulls());
  assert.ok(validEntry(entry));
  assert.equal(entry.pulls, 3);
  // A in both phases: one row for any phase. J never wins.
  assert.deepEqual(row(entry, 20, 0), [20, A, 0, 12, 12, 1]);
  assert.deepEqual(row(entry, 25, 1), [25, B, 1, 6, 6, 1]);
  assert.deepEqual(row(entry, 25, 2), [25, C, 2, 6, 6, 1]);
  assert.ok(!entry.lengths.some((r) => r[1] === J));
  // Canceled timers, and lengths with no cast at their end, teach nothing.
  assert.ok(!entry.lengths.some((r) => r[0] === 30 || r[0] === 8));
  // Sorted by length, then phase.
  assert.deepEqual(entry.lengths.map((r) => [r[0], r[2]]), [[20, 0], [25, 1], [25, 2]]);
});

test('a phase is known by the lengths that arrive together at its start', () => {
  assert.deepEqual(learnTimers(pulls()).phases, [[2, [8, 40], 3, 1]]);
});

test('nearly equal lengths are one length', () => {
  const list = pulls();
  list[1].timers[0][1] = 19.98;
  list[2].timers[2][1] = 20.04;
  assert.equal(row(learnTimers(list), 20, 0)[3], 12);
});

test('one pull is never sure', () => {
  const entry = learnTimers([boss()]);
  assert.deepEqual(row(entry, 20, 1), [20, A, 1, 3, 3, 0]);
  assert.deepEqual(row(entry, 20, 2), [20, A, 2, 1, 1, 0]);
  assert.deepEqual(entry.phases, [[2, [8, 40], 1, 0]]);
});

test('delayed casts count against being sure', () => {
  const list = pulls();
  // In one pull every A comes 4 s late: no cast near the timer's end.
  list[0].casts = list[0].casts.map((c) => (c.spellId === A ? cast(c.t + 4, A) : c));
  const entry = learnTimers(list);
  assert.deepEqual(row(entry, 20, 1), [20, A, 1, 9, 6, 0]);
  assert.deepEqual(row(entry, 20, 2), [20, A, 2, 3, 2, 0]);
  assert.equal(row(entry, 20, 0), undefined);
});

test('a cast far from the usual offset is not counted as explained', () => {
  const list = pulls();
  list[0].casts = list[0].casts.map((c) => (c.spellId === A && c.t === 20.2 ? cast(21.4, A) : c));
  // Eight of nine in phase 1 is not sure there; phase 2 is, for itself only.
  const entry = learnTimers(list);
  assert.deepEqual(row(entry, 20, 1), [20, A, 1, 9, 8, 0]);
  assert.deepEqual(row(entry, 20, 2), [20, A, 2, 3, 3, 1]);
  assert.equal(row(entry, 20, 0), undefined);
});

test('a chance hit in a phase hardly seen does not make a length sure in every phase', () => {
  const late = (casts) => ({
    seconds: 200,
    phases: PHASES,
    timers: [0, 20, 40, 60].map((t) => timer(t, 20)).concat(casts.map(([at]) => timer(at, 20))),
    casts: [20, 40, 60, 80].map((t) => cast(t, A)).concat(casts.flatMap(([at, spellId]) => (spellId ? [cast(at + 20, spellId)] : []))),
  });
  const early = () => late([]);
  // Phase 2 seen once, with A there: phase 1 stays sure, phase 2 is not.
  const once = learnTimers([early(), early(), early(), late([[120, A]])]);
  assert.deepEqual(once.lengths, [[20, A, 1, 16, 16, 1], [20, A, 2, 1, 1, 0]]);
  // Phase 2's own timers are something the log doesn't show, A was near one.
  const half = learnTimers([early(), early(), early(), late([[120, A], [150, null]])]);
  assert.deepEqual(half.lengths, [[20, A, 1, 16, 16, 1], [20, A, 2, 2, 1, 0]]);
  // Two phases sure of it, and one seen little that agrees: any phase.
  const more = learnTimers([late([[110, A], [130, A]]), late([[110, A]]), early()]);
  assert.deepEqual(more.lengths, [[20, A, 0, 15, 15, 1]]);
  // The same, with a third phase that speaks against it half of the time.
  const third = [...PHASES, { n: 3, t: 160, label: 'Phase 3' }];
  const list = [late([[110, A], [130, A], [165, A], [170, null]]), late([[110, A]]), early()].map((p) => ({ ...p, phases: third }));
  assert.deepEqual(learnTimers(list).lengths, [[20, A, 1, 12, 12, 1], [20, A, 2, 3, 3, 1], [20, A, 3, 2, 1, 0]]);
  // And with a third phase where it is another spell.
  const other = [late([[110, A], [130, A], [165, B]]), late([[110, A]]), early()].map((p) => ({ ...p, phases: third }));
  assert.deepEqual(learnTimers(other).lengths, [[20, A, 1, 12, 12, 1], [20, A, 2, 3, 3, 1], [20, B, 3, 1, 1, 0]]);
});

test('sure in two phases but at another moment after the timer: each phase keeps its own row', () => {
  const list = [0, 1, 2].map(() => ({
    seconds: 200,
    phases: PHASES,
    timers: [0, 20, 40, 60, 110].map((t) => timer(t, 20)),
    casts: [20, 40, 60, 80, 130.7].map((t) => cast(t, A)),
  }));
  assert.deepEqual(learnTimers(list).lengths, [[20, A, 1, 12, 12, 1], [20, A, 2, 3, 3, 1]]);
});

test('two spells that fit equally well are no answer', () => {
  const list = pulls().map((p) => ({ ...p, casts: p.casts.concat(p.casts.filter((c) => c.spellId === A).map((c) => cast(c.t, 1100005))) }));
  assert.equal(row(learnTimers(list), 20, 0), undefined);
});

test('a winner is checked against pulls it did not learn from', () => {
  // Each pull's cast at the timer's end is a different spell: nothing carries over.
  const one = (spellId) => ({ seconds: 60, phases: [PHASES[0]], timers: [timer(0, 10), timer(10, 10), timer(20, 10)], casts: [cast(10, spellId), cast(20, spellId), cast(30, spellId)] });
  assert.deepEqual(learnTimers([one(A), one(A), one(A), one(B)]).lengths, [[10, A, 1, 12, 9, 0]]);
  // Left out, one of two A pulls leaves a tie: no winner to check it against.
  assert.deepEqual(learnTimers([one(A), one(A), one(B)]).lengths, [[10, A, 1, 9, 0, 0]]);
});

test('a set that also arrives at another time is not a sure phase start', () => {
  const again = (at) => pulls().map((p, i) => (i === 0 ? { ...p, timers: p.timers.concat([timer(at, 8), timer(at, 40)]) } : p));
  // Before the phase.
  assert.deepEqual(learnTimers(again(60)).phases, [[2, [8, 40], 3, 0]]);
  // At the pull.
  assert.equal(learnTimers(again(0)).phases[0][3], 0);
  // Later in the phase it does no harm: the addon only takes a higher one.
  assert.equal(learnTimers(again(170)).phases[0][3], 1);
  // In a pull that never got there.
  const short = { seconds: 90, phases: [PHASES[0]], timers: [timer(50, 8), timer(50, 40)], casts: [] };
  assert.equal(learnTimers([...pulls(), short]).phases[0][3], 0);
});

test('a phase start needs nine of ten pulls that got there', () => {
  const silent = { seconds: 200, phases: PHASES, timers: [timer(0, 20)], casts: [] };
  assert.deepEqual(learnTimers([...pulls(), silent]).phases, [[2, [8, 40], 3, 0]]);
  // A wipe right at the phase start does not count against it.
  const wiped = { ...silent, seconds: 101 };
  assert.deepEqual(learnTimers([...pulls(), wiped]).phases, [[2, [8, 40], 3, 1]]);
});

test('timers that come just ahead of the log phase time belong to the new phase', () => {
  const list = pulls().map((p) => ({ ...p, phases: [PHASES[0], { n: 2, t: 102.5, label: 'Phase 2' }] }));
  const entry = learnTimers(list);
  assert.deepEqual(entry.phases, [[2, [8, 40], 3, 1]]);
  assert.deepEqual(row(entry, 25, 2), [25, C, 2, 6, 6, 1]);
  // A 25 s timer that arrives with the phase is the phase 2 spell, not phase 1's.
  const arriving = list.map((p) => ({ ...p, timers: p.timers.concat([timer(100.2, 25)]), casts: p.casts.concat([cast(125.3, C)]) }));
  assert.deepEqual(row(learnTimers(arriving), 25, 2), [25, C, 2, 9, 9, 1]);
});

test('rows are capped, and nothing gives nothing', () => {
  assert.deepEqual(learnTimers([]), { pulls: 0, lengths: [], phases: [] });
  const many = { seconds: 3000, phases: [PHASES[0]], timers: [], casts: [] };
  for (let i = 0; i < 250; i += 1) {
    const duration = 10 + i * 0.5;
    many.timers.push(timer(i * 10, duration));
    many.casts.push(cast(i * 10 + duration, A + i));
  }
  assert.equal(learnTimers([many]).lengths.length, MAX_ROWS);
});

test('the contract bundle passes the row check', () => {
  const contract = JSON.parse(fs.readFileSync(new URL('../tools/addon/timer-lengths.contract.json', import.meta.url), 'utf8'));
  for (const entry of Object.values(contract.bundle)) assert.ok(validEntry(entry));
  assert.ok(!validEntry({ pulls: 1, lengths: [[20, A, 0, 1, 2, 0]], phases: [] }));
});

test('one ability under two spell ids of one name is that ability; two names that always come together are nobody', () => {
  const D = 1100020;
  const pair = (hitName) =>
    // Without the first pull the first id is the closer one, with it the second.
    [[0.2, 0], [0, 0.15], [0.2, 0.15]].map(([one, two]) => ({
      seconds: 120,
      phases: [PHASES[0]],
      timers: [timer(0, 33), timer(40, 33)],
      casts: [33, 73].flatMap((t) => [
        { ...cast(t + one, D), name: 'Guillotine' },
        { ...cast(t + two, D + 1), name: hitName },
      ]),
    }));
  const [found] = learnTimers(pair('guillotine')).lengths;
  assert.deepEqual(found, [33, D + 1, 1, 6, 6, 1]);
  assert.deepEqual(learnTimers(pair('Grim Harvest')).lengths, []);
});
