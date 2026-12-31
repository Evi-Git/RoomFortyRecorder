import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCollab } from './collab.mjs';
import {
  PLAN_TYPE,
  planDocType,
  registerPlanType,
  createPlans,
  parsePlanId,
  planDocId,
  weekOf,
  validatePlanOp,
  authorizePlanOp,
  LOOK,
} from './plans.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rf-plans-'));
const T = (y, m, d, h = 0, min = 0, s = 0, ms = 0) => Date.UTC(y, m - 1, d, h, min, s, ms);

// ---- ids and weeks --------------------------------------------------------------

test('weekOf: the newest Tuesday 15:00 UTC at or before the time', () => {
  assert.equal(weekOf(T(2026, 12, 1, 15)), '2026-12-01');
  assert.equal(weekOf(T(2026, 12, 1, 14, 59, 59, 999)), '2026-11-24');
  assert.equal(weekOf(T(2026, 12, 1, 0)), '2026-11-24');
  assert.equal(weekOf(T(2026, 12, 7, 23, 59)), '2026-12-01');
  assert.equal(weekOf(T(2026, 12, 8, 14, 59)), '2026-12-01');
  assert.equal(weekOf(T(2026, 12, 8, 15)), '2026-12-08');
  assert.equal(weekOf(T(2027, 1, 1, 12)), '2026-12-29'); // across a year
  assert.equal(weekOf(T(2024, 3, 1, 12)), '2024-02-27'); // leap day week
  assert.equal(weekOf(T(2024, 2, 29, 12)), '2024-02-27');
});

test('weekOf and the who pattern match the app (src/renderer/plans/model.ts)', () => {
  const src = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), '../src/renderer/plans/model.ts'), 'utf8');
  const fn = /export const weekOf = \(ms: number\): string => \{[\s\S]*?\n\};/.exec(src)?.[0];
  assert.ok(fn, 'weekOf not found in model.ts');
  const js = fn.replace('export const', 'const').replace('(ms: number): string', '(ms)');
  const appWeekOf = new Function('DAY', 'HOUR', 'ymd', `${js}; return weekOf;`)(86400000, 3600000, (date) =>
    `${String(date.getUTCFullYear()).padStart(4, '0')}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`,
  );
  for (const ms of [T(2026, 12, 1, 15), T(2026, 12, 1, 14, 59), T(2027, 1, 1, 12), T(2024, 2, 29, 12), T(2026, 3, 8, 3), T(2026, 11, 4, 20), T(2025, 12, 30, 15)]) {
    assert.equal(weekOf(ms), appWeekOf(ms), new Date(ms).toISOString());
  }
  const m = /export const WHO_PATTERN =\s*(\/.*\/);/.exec(src);
  assert.ok(m, 'WHO_PATTERN not found in model.ts');
  const appWho = new Function(`return ${m[1]}`)();
  for (const w of ['all', 'g8', 'g9', 'class:SHAMAN', 'class:sham', 'spec:264', 'spec:5', 'spec:12345', 'row:rabcdef1', 'row:x', 'healer', 'everyone', '']) {
    assert.equal(validatePlanOp(set(['notes', 'nabcdef1', 'who'], w)) === true, appWho.test(w), w);
  }
});

test('parsePlanId and planDocId', () => {
  assert.deepEqual(parsePlanId('3182-16-2026-12-01'), { encounterId: 3182, difficultyId: 16, week: '2026-12-01' });
  assert.deepEqual(parsePlanId('99999999-14-2026-12-01'), { encounterId: 99999999, difficultyId: 14, week: '2026-12-01' });
  for (const bad of [
    '3182-16-2026-12-02', // not a Tuesday
    '3182-13-2026-12-01', // difficulty
    '3182-16-2026-02-30',
    '03182-16-2026-12-01',
    '0-16-2026-12-01',
    '100000000-16-2026-12-01',
    '3182-16-2026-12-01x',
    '3182-16-2026-1-01',
    '',
    null,
    42,
  ]) {
    assert.equal(parsePlanId(bad), null, String(bad));
  }
  assert.equal(planDocId(3182, 16, '2026-12-01'), '3182-16-2026-12-01');
  assert.equal(planDocId(3182, 16, '2026-12-02'), null);
});

// ---- validate -------------------------------------------------------------------

const row = (extra = {}) => ({ name: 'Evi', realm: 'Area 52', class: 'PALADIN', spec: 'Holy', order: 1, inactive: false, ...extra });
const cd = (extra = {}) => ({ row: 'rabcdef1', spellId: 31884, t: 30, ...extra });
const set = (p, value) => ({ op: 'set', path: p, value });
const del = (p) => ({ op: 'del', path: p });
const inc = (p, by) => ({ op: 'inc', path: p, by });
const NOT = "That isn't part of a cooldown plan";

test('validate accepts the documented ops', () => {
  const ok = [
    set(['timeline'], { pullId: null }),
    set(['timeline'], { pullId: 'abc_DEF-1' }),
    set(['timeline', 'pullId'], null),
    set(['timeline', 'pullId'], 'x'),
    set(['rows', 'rabcdef1'], row()),
    set(['rows', 'rabcdef1'], row({ realm: '', class: '', spec: '' })),
    del(['rows', 'rabcdef1']),
    set(['rows', 'rabcdef1', 'name'], 'Bob'),
    set(['rows', 'rabcdef1', 'inactive'], true),
    set(['rows', 'rabcdef1', 'order'], 2.5),
    inc(['rows', 'rabcdef1', 'order'], -1),
    set(['cds', 'cabcdef1'], cd()),
    set(['cds', 'cabcdef1'], cd({ ph: 2, pt: 12.5, note: 'Soak', anchor: { spellId: 99, n: 3 } })),
    del(['cds', 'cabcdef1']),
    set(['cds', 'cabcdef1', 'row'], 'rzzzzzz1'),
    set(['cds', 'cabcdef1', 'anchor'], { spellId: 5, n: 1 }),
    del(['cds', 'cabcdef1', 'ph']),
    del(['cds', 'cabcdef1', 'pt']),
    del(['cds', 'cabcdef1', 'note']),
    del(['cds', 'cabcdef1', 'anchor']),
    inc(['cds', 'cabcdef1', 't'], 0.1),
    inc(['cds', 'cabcdef1', 'pt'], -1),
    set(['notes', 'nabcdef1'], { t: 10, text: 'Stack' }),
    set(['notes', 'nabcdef1'], { t: 10, text: 'Stack', ph: 2, pt: 3 }),
    del(['notes', 'nabcdef1']),
    set(['notes', 'nabcdef1', 'text'], 'x'),
    del(['notes', 'nabcdef1', 'ph']),
    inc(['notes', 'nabcdef1', 't'], 5),
  ];
  for (const op of ok) assert.equal(validatePlanOp(op), true, JSON.stringify(op));
});

test('validate refuses everything else, with a sentence', () => {
  const bad = [
    set(['v'], 2),
    del(['v']),
    set([], 1),
    set(['other'], 1),
    set(['timeline'], { pullId: null, extra: 1 }),
    set(['timeline'], {}),
    set(['timeline'], { pullId: 'bad id' }),
    set(['timeline'], { pullId: 5 }),
    set(['timeline', 'pullId'], ''),
    set(['timeline', 'other'], 'x'),
    del(['timeline']),
    del(['timeline', 'pullId']),
    inc(['timeline', 'pullId'], 1),
    set(['rows', 'bad'], row()),
    set(['rows', 'Rabcdef1'], row()),
    set(['rows', 'rabcdef1'], row({ extra: 1 })), // extra key
    set(['rows', 'rabcdef1'], { ...row(), __proto__: undefined, ['__proto__']: 1 }),
    set(['rows', 'rabcdef1'], (() => { const r = row(); delete r.spec; return r; })()), // missing key
    set(['rows', 'rabcdef1'], row({ name: '' })),
    set(['rows', 'rabcdef1'], row({ name: 'x'.repeat(25) })),
    set(['rows', 'rabcdef1'], row({ name: 'a\nb' })),
    set(['rows', 'rabcdef1'], row({ realm: 'x'.repeat(41) })),
    set(['rows', 'rabcdef1'], row({ class: 'x'.repeat(21) })),
    set(['rows', 'rabcdef1'], row({ spec: 'x'.repeat(31) })),
    set(['rows', 'rabcdef1'], row({ order: Infinity })),
    set(['rows', 'rabcdef1'], row({ order: NaN })),
    set(['rows', 'rabcdef1'], row({ order: '1' })),
    set(['rows', 'rabcdef1'], row({ inactive: 0 })),
    set(['rows', 'rabcdef1'], [row()]),
    set(['rows', 'rabcdef1'], null),
    set(['rows', 'rabcdef1', 'order'], NaN),
    set(['rows', 'rabcdef1', 'zzz'], 1),
    del(['rows', 'rabcdef1', 'name']),
    inc(['rows', 'rabcdef1'], 1),
    inc(['rows', 'rabcdef1', 'name'], 1),
    inc(['rows', 'rabcdef1', 'order'], Infinity),
    set(['rows', 'rabcdef1', 'order', 'x'], 1),
    set(['cds', 'cabcdef1'], cd({ row: 'bad' })),
    set(['cds', 'cabcdef1'], cd({ spellId: 0 })),
    set(['cds', 'cabcdef1'], cd({ spellId: 1.5 })),
    set(['cds', 'cabcdef1'], cd({ spellId: 10000000 })),
    set(['cds', 'cabcdef1'], cd({ t: -0.1 })),
    set(['cds', 'cabcdef1'], cd({ t: 1800.1 })),
    set(['cds', 'cabcdef1'], cd({ t: Infinity })),
    set(['cds', 'cabcdef1'], cd({ ph: 0 })),
    set(['cds', 'cabcdef1'], cd({ ph: 10 })),
    set(['cds', 'cabcdef1'], cd({ pt: 1801 })),
    set(['cds', 'cabcdef1'], cd({ note: 'x'.repeat(121) })),
    set(['cds', 'cabcdef1'], cd({ anchor: { spellId: 1 } })),
    set(['cds', 'cabcdef1'], cd({ anchor: { spellId: 1, n: 1, extra: 1 } })),
    set(['cds', 'cabcdef1'], cd({ anchor: { spellId: 1, n: 1000 } })),
    set(['cds', 'cabcdef1'], cd({ extra: true })),
    set(['cds', 'cabcdef1'], { row: 'rabcdef1', spellId: 1 }), // missing t
    del(['cds', 'cabcdef1', 'row']),
    del(['cds', 'cabcdef1', 't']),
    del(['cds', 'cabcdef1', 'spellId']),
    inc(['cds', 'cabcdef1', 'spellId'], 1),
    inc(['cds', 'cabcdef1', 'ph'], 1),
    set(['cds', 'cabcdef1', 'anchor', 'n'], 1),
    set(['notes', 'nabcdef1'], { t: 1, text: '' }),
    set(['notes', 'nabcdef1'], { t: 1, text: 'x'.repeat(201) }),
    set(['notes', 'nabcdef1'], { t: 1801, text: 'x' }),
    set(['notes', 'nabcdef1'], { t: 1, text: 'x', row: 'r' }),
    set(['notes', 'nabcdef1'], { text: 'x' }),
    del(['notes', 'nabcdef1', 'text']),
    del(['notes', 'nabcdef1', 't']),
    inc(['notes', 'nabcdef1', 'text'], 1),
    set(['notes', 'cabcdef1'], { t: 1, text: 'x' }),
  ];
  for (const op of bad) {
    const v = validatePlanOp(op);
    assert.equal(typeof v, 'string', JSON.stringify(op));
    assert.match(v, /^[A-Z]/);
    assert.doesNotMatch(v, /please|!/i);
  }
  assert.equal(validatePlanOp(set(['v'], 2)), NOT);
  assert.equal(validatePlanOp(set(['other'], 1)), NOT);
});

test('validate counts lengths in UTF-16 units and refuses control characters', () => {
  assert.equal(validatePlanOp(set(['rows', 'rabcdef1', 'name'], '😀'.repeat(12))), true); // 24 units
  assert.equal(typeof validatePlanOp(set(['rows', 'rabcdef1', 'name'], '😀'.repeat(13))), 'string');
  for (const c of ['\u0000', '\u001f', '\u007f', '\t']) {
    assert.equal(typeof validatePlanOp(set(['rows', 'rabcdef1', 'name'], `a${c}b`)), 'string');
  }
});

// ---- authorize and view with a fake ctx ------------------------------------------

const ID = planDocId(3182, 16, weekOf(Date.now()));
const caps = {
  officer: ['planView', 'planEditOwn', 'planEditAll'],
  evi: ['planView', 'planEditOwn'],
  bob: ['planView', 'planEditOwn'],
  viewer: ['planView'],
  denied: [],
};
const chars = { evi: ['evi-area52', 'eviii-area52'], bob: ['bob-area52'], officer: ['off-area52'] };
const makeCtx = (id = ID, over = {}) => ({
  id,
  type: PLAN_TYPE,
  can: async (p, key) => !(over.deny ?? []).includes(`${p.discordId}:${key}`) && (caps[p.discordId] ?? []).includes(key),
  charactersOf: (id2) => (chars[id2] ?? []).map((key) => ({ key })),
});
const who = (id) => ({ discordId: id, userName: id, owner: false });
const data = () => ({
  v: 1,
  timeline: { pullId: null },
  rows: {
    rrowevi1: row({ name: 'Evi', realm: "Area 52" }),
    rrowbob1: row({ name: 'Bob', realm: 'Area 52' }),
    rrowevi2: row({ name: 'Eviii', realm: 'Area 52' }),
  },
  cds: {
    cevi0001: cd({ row: 'rrowevi1', t: 100 }),
    cbob0001: cd({ row: 'rrowbob1', t: 200 }),
    corph001: cd({ row: 'rgone001', t: 50 }),
  },
  notes: { nnote001: { t: 5, text: 'Hi' } },
});
const auth = (id, op, d = data(), ctx = makeCtx()) => authorizePlanOp(who(id), op, { type: 'plan', id: ctx.id, version: 1, data: d }, ctx);

test('view needs a valid id and planView', async () => {
  assert.equal(await planDocType.view(who('viewer'), makeCtx()), true);
  assert.equal(await planDocType.view(who('officer'), makeCtx()), true);
  assert.equal(await planDocType.view(who('denied'), makeCtx()), false);
  assert.equal(await planDocType.view(who('viewer'), makeCtx('3182-16-2026-12-02')), false);
  assert.equal(await planDocType.view(who('viewer'), makeCtx('whatever')), false);
});

test('initial is the v1 empty plan, new each time', () => {
  const a = planDocType.initial();
  assert.deepEqual(a, { v: 1, timeline: { pullId: null }, rows: {}, cds: {}, notes: {} });
  assert.notEqual(a, planDocType.initial());
});

test('authorize refuses a doc id that is not a plan', async () => {
  assert.equal(await auth('officer', set(['rows', 'rnew00001'], row()), data(), makeCtx('3182-16-2026-12-02')), 'Not a cooldown plan');
  assert.equal(await auth('officer', set(['rows', 'rnew00001'], row()), data(), makeCtx('raid-1')), 'Not a cooldown plan');
});

test('only officers change the timeline, rows and notes', async () => {
  const ops = [
    set(['timeline', 'pullId'], 'p1'),
    set(['rows', 'rnew00001'], row()),
    set(['rows', 'rrowevi1', 'order'], 3),
    inc(['rows', 'rrowevi1', 'order'], 1),
    del(['rows', 'rrowevi1']),
    set(['notes', 'nnew00001'], { t: 1, text: 'x' }),
    del(['notes', 'nnote001']),
  ];
  for (const op of ops) {
    assert.equal(await auth('officer', op), true, JSON.stringify(op));
    for (const p of ['evi', 'viewer', 'denied']) assert.equal(await auth(p, op), 'Only officers can change that', `${p} ${JSON.stringify(op)}`);
  }
});

test('officers may change any cooldown, orphans too', async () => {
  assert.equal(await auth('officer', set(['cds', 'cbob0001', 'row'], 'rrowevi1')), true);
  assert.equal(await auth('officer', del(['cds', 'corph001'])), true);
  assert.equal(await auth('officer', set(['cds', 'cnew00001'], cd({ row: 'rrowbob1' }))), true);
});

test('a raider changes only cooldowns on their own rows', async () => {
  assert.equal(await auth('evi', set(['cds', 'cnew00001'], cd({ row: 'rrowevi1' }))), true); // add to own row
  assert.equal(await auth('evi', set(['cds', 'cnew00001'], cd({ row: 'rrowevi2' }))), true); // second character
  assert.equal(await auth('evi', set(['cds', 'cevi0001', 't'], 5)), true);
  assert.equal(await auth('evi', inc(['cds', 'cevi0001', 't'], 5)), true);
  assert.equal(await auth('evi', del(['cds', 'cevi0001'])), true);
  assert.equal(await auth('evi', del(['cds', 'cevi0001', 'note'])), true);
  assert.equal(await auth('evi', set(['cds', 'cevi0001', 'row'], 'rrowevi2')), true); // between own rows
  const OWN = 'You can only change your own cooldowns';
  assert.equal(await auth('evi', set(['cds', 'cnew00001'], cd({ row: 'rrowbob1' }))), OWN);
  assert.equal(await auth('evi', set(['cds', 'cbob0001'], cd({ row: 'rrowevi1' }))), OWN); // take over theirs
  assert.equal(await auth('evi', set(['cds', 'cbob0001', 't'], 5)), OWN);
  assert.equal(await auth('evi', inc(['cds', 'cbob0001', 't'], 1)), OWN);
  assert.equal(await auth('evi', del(['cds', 'cbob0001'])), OWN);
  assert.equal(await auth('evi', del(['cds', 'cbob0001', 'note'])), OWN);
  assert.equal(await auth('evi', set(['cds', 'cevi0001', 'row'], 'rrowbob1')), OWN); // hand off
  assert.equal(await auth('evi', set(['cds', 'cbob0001', 'row'], 'rrowevi1')), OWN); // pull in
  assert.equal(await auth('evi', del(['cds', 'corph001'])), OWN); // row is gone: not provably theirs
  assert.equal(await auth('viewer', set(['cds', 'cnew00001'], cd({ row: 'rrowevi1' }))), OWN);
  assert.equal(await auth('denied', set(['cds', 'cnew00001'], cd({ row: 'rrowevi1' }))), OWN);
});

test('a hyphenated realm matches both spellings', async () => {
  for (const [linked, realm] of [['evi-azjolnerub', 'Azjol-Nerub'], ['evi-azjol-nerub', 'AzjolNerub']]) {
    const d = data();
    d.rows.rrowevi1 = row({ name: 'Evi', realm });
    const ctx = { ...makeCtx(), charactersOf: () => [{ key: linked }] };
    assert.equal(await auth('evi', set(['cds', 'cevi0001', 't'], 5), d, ctx), true, realm);
    assert.equal(await auth('evi', set(['cds', 'cbob0001', 't'], 5), d, ctx), 'You can only change your own cooldowns');
  }
});

test('a raider with planEditOwn denied by an override cannot change cooldowns', async () => {
  const ctx = makeCtx(ID, { deny: ['evi:planEditOwn'] });
  assert.equal(await auth('evi', set(['cds', 'cevi0001', 't'], 5), data(), ctx), 'You can only change your own cooldowns');
  assert.equal(await auth('bob', set(['cds', 'cbob0001', 't'], 5), data(), ctx), true);
});

test('missing targets: a raider that is not on the plan, a cooldown that is not there', async () => {
  const NO = "That raider isn't on this plan";
  assert.equal(await auth('officer', set(['cds', 'cnew00001'], cd({ row: 'rnobody1' }))), NO);
  assert.equal(await auth('officer', set(['cds', 'cevi0001', 'row'], 'rnobody1')), NO);
  assert.equal(await auth('evi', set(['cds', 'cnew00001'], cd({ row: 'rnobody1' }))), NO); // not a row that exists
  assert.equal(await auth('evi', set(['cds', 'cevi0001', 'row'], 'rnobody1')), NO);
  // a field of something that is not there would make a half entry
  assert.equal(await auth('officer', set(['cds', 'cnone0001', 't'], 5)), "That cooldown isn't on this plan");
  assert.equal(await auth('officer', inc(['cds', 'cnone0001', 't'], 5)), "That cooldown isn't on this plan");
  assert.equal(await auth('officer', set(['rows', 'rnone0001', 'name'], 'x')), NO);
  assert.equal(await auth('officer', set(['notes', 'nnone0001', 'text'], 'x')), "That note isn't on this plan");
  // removing what is not there is a no-op, not an error
  assert.equal(await auth('officer', del(['cds', 'cnone0001'])), true);
  assert.equal(await auth('officer', del(['cds', 'cnone0001', 'note'])), true);
  assert.equal(await auth('officer', del(['rows', 'rnone0001'])), true);
});

test('inc must stay inside the fight', async () => {
  const OUT = 'That time is outside the fight';
  const d = data();
  d.cds.cevi0001.t = 1799;
  d.cds.cevi0001.pt = 3;
  assert.equal(await auth('evi', inc(['cds', 'cevi0001', 't'], 1), d), true);
  assert.equal(await auth('evi', inc(['cds', 'cevi0001', 't'], 1.5), d), OUT);
  assert.equal(await auth('evi', inc(['cds', 'cevi0001', 't'], -1800), d), OUT);
  assert.equal(await auth('evi', inc(['cds', 'cevi0001', 't'], -1799), d), true);
  assert.equal(await auth('evi', inc(['cds', 'cevi0001', 'pt'], -3), d), true);
  assert.equal(await auth('evi', inc(['cds', 'cevi0001', 'pt'], -3.1), d), OUT);
  assert.equal(await auth('officer', inc(['notes', 'nnote001', 't'], 1800), d), OUT);
  assert.equal(await auth('officer', inc(['notes', 'nnote001', 't'], -5), d), true);
  assert.equal(await auth('officer', inc(['notes', 'nnote001', 't'], -5.1), d), OUT);
  assert.equal(await auth('officer', inc(['notes', 'nnote001', 'pt'], -1), d), OUT); // missing pt counts as 0
  assert.equal(await auth('officer', inc(['rows', 'rrowevi1', 'order'], -1e6), d), true);
});

test('plans are limited to 40 raiders, 600 cooldowns and 200 notes', async () => {
  const full = (n, make, prefix) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`${prefix}${String(i).padStart(5, '0')}`, make(i)]));
  const d = data();
  d.rows = full(40, (i) => row({ name: `P${i}` }), 'rrow');
  d.rows.rrow00000 = row({ name: 'Evi', realm: 'Area 52' });
  d.cds = full(600, () => cd({ row: 'rrow00000' }), 'ccd');
  d.notes = full(200, () => ({ t: 1, text: 'x' }), 'nn');
  const FULL = 'This plan is full';
  assert.equal(await auth('officer', set(['rows', 'rnew00001'], row()), d), FULL);
  assert.equal(await auth('officer', set(['rows', 'rrow00001'], row({ name: 'Changed' })), d), true); // replacing is not growing
  assert.equal(await auth('evi', set(['cds', 'cnew00001'], cd({ row: 'rrow00000' })), d), FULL);
  assert.equal(await auth('evi', set(['cds', 'ccd00001'], cd({ row: 'rrow00000' })), d), true);
  assert.equal(await auth('officer', set(['notes', 'nnew00001'], { t: 1, text: 'x' }), d), FULL);
  d.rows = Object.fromEntries(Object.entries(d.rows).slice(0, 39));
  d.rows.rrow00000 = row({ name: 'Evi', realm: 'Area 52' });
  assert.equal(await auth('officer', set(['rows', 'rnew00001'], row()), d), true);
});

// ---- wave 2b: timer, countdown, who, abilities --------------------------------------

test('validate: cd timer and countdown, note who/timer/countdown', () => {
  const ok = [
    set(['cds', 'cabcdef1'], cd({ timer: 'pull', countdown: 10 })),
    set(['cds', 'cabcdef1'], cd({ timer: 'phase', countdown: 1 })),
    set(['cds', 'cabcdef1', 'timer'], 'phase'),
    set(['cds', 'cabcdef1', 'countdown'], 5),
    del(['cds', 'cabcdef1', 'timer']),
    del(['cds', 'cabcdef1', 'countdown']),
    set(['notes', 'nabcdef1'], { t: 1, text: 'x', who: 'healer', timer: 'pull', countdown: 3 }),
    set(['notes', 'nabcdef1', 'timer'], 'phase'),
    set(['notes', 'nabcdef1', 'countdown'], 2),
    del(['notes', 'nabcdef1', 'who']),
    del(['notes', 'nabcdef1', 'timer']),
    del(['notes', 'nabcdef1', 'countdown']),
    ...['all', 'tank', 'healer', 'dps', 'melee', 'ranged', 'g1', 'g8', 'class:SHAMAN', 'class:DEMONHUNTER', 'spec:264', 'spec:73', 'row:rabcdef1'].map((w) =>
      set(['notes', 'nabcdef1', 'who'], w),
    ),
  ];
  for (const op of ok) assert.equal(validatePlanOp(op), true, JSON.stringify(op));
  const bad = [
    [set(['cds', 'cabcdef1'], cd({ timer: 'later' })), 'A timer must be pull or phase'],
    [set(['cds', 'cabcdef1', 'timer'], null), 'A timer must be pull or phase'],
    [set(['notes', 'nabcdef1', 'timer'], 1), 'A timer must be pull or phase'],
    [set(['cds', 'cabcdef1', 'countdown'], -1), 'A countdown must be a whole number from 0 to 10'],
    [set(['cds', 'cabcdef1', 'countdown'], 11), 'A countdown must be a whole number from 0 to 10'],
    [set(['cds', 'cabcdef1', 'countdown'], 2.5), 'A countdown must be a whole number from 0 to 10'],
    [set(['cds', 'cabcdef1', 'countdown'], '3'), 'A countdown must be a whole number from 0 to 10'],
    [set(['notes', 'nabcdef1', 'countdown'], -1), 'A countdown must be a whole number from 0 to 10'],
    [set(['notes', 'nabcdef1'], { t: 1, text: 'x', countdown: 11 }), 'A countdown must be a whole number from 0 to 10'],
    [inc(['cds', 'cabcdef1', 'countdown'], 1), "That can't be changed by an amount"],
    [inc(['notes', 'nabcdef1', 'countdown'], 1), "That can't be changed by an amount"],
    [del(['cds', 'cabcdef1', 'spellId']), "That can't be removed on its own"],
    [del(['notes', 'nabcdef1', 'text']), "That can't be removed on its own"],
    [set(['notes', 'nabcdef1', 'who'], 'everyone'), 'That is not a group a note can be for'],
    [set(['notes', 'nabcdef1', 'who'], 'g9'), 'That is not a group a note can be for'],
    [set(['notes', 'nabcdef1', 'who'], 'g0'), 'That is not a group a note can be for'],
    [set(['notes', 'nabcdef1', 'who'], 'class:shaman'), 'That is not a group a note can be for'],
    [set(['notes', 'nabcdef1', 'who'], 'class:SHA'), 'That is not a group a note can be for'],
    [set(['notes', 'nabcdef1', 'who'], 'spec:0'), 'That is not a group a note can be for'],
    [set(['notes', 'nabcdef1', 'who'], 'spec:12345'), 'That is not a group a note can be for'],
    [set(['notes', 'nabcdef1', 'who'], 'row:bad'), 'That is not a group a note can be for'],
    [set(['notes', 'nabcdef1', 'who'], 'all\n'), 'That is not a group a note can be for'],
    [set(['notes', 'nabcdef1', 'who'], 5), 'That is not a group a note can be for'],
    [set(['notes', 'nabcdef1'], { t: 1, text: 'x', who: '' }), 'That is not a group a note can be for'],
  ];
  for (const [op, message] of bad) assert.equal(validatePlanOp(op), message, JSON.stringify(op));
});

test('validate: abilities', () => {
  const ok = [
    set(['abilities', '1234'], { kind: 'raid' }),
    set(['abilities', '9999999'], { kind: 'other', hidden: true }),
    set(['abilities', '1'], { kind: 'soak', hidden: false }),
    ...['raid', 'tank', 'soak', 'debuff', 'move', 'other'].map((k) => set(['abilities', '1234', 'kind'], k)),
    set(['abilities', '1234', 'hidden'], true),
    set(['abilities', '1234', 'hidden'], false),
    del(['abilities', '1234']),
    del(['abilities', '1234', 'hidden']),
  ];
  for (const op of ok) assert.equal(validatePlanOp(op), true, JSON.stringify(op));
  const KIND = 'An ability kind must be raid, tank, soak, debuff, move or other';
  const bad = [
    [set(['abilities', '1234'], { kind: 'aoe' }), KIND],
    [set(['abilities', '1234'], { kind: 5 }), KIND],
    [set(['abilities', '1234'], { hidden: true }), "That doesn't look like a cooldown plan entry"], // kind is required
    [set(['abilities', '1234'], { kind: 'raid', extra: 1 }), "That doesn't look like a cooldown plan entry"],
    [set(['abilities', '1234'], { kind: 'raid', hidden: 'yes' }), 'Hidden must be true or false'],
    [set(['abilities', '1234'], 'raid'), "That doesn't look like a cooldown plan entry"],
    [set(['abilities', '1234'], null), "That doesn't look like a cooldown plan entry"],
    [set(['abilities', '1234', 'kind'], 'aoe'), KIND],
    [set(['abilities', '1234', 'hidden'], 1), 'Hidden must be true or false'],
    [set(['abilities', '1234', 'other'], 1), NOT],
    [set(['abilities', '0'], { kind: 'raid' }), NOT],
    [set(['abilities', '01234'], { kind: 'raid' }), NOT],
    [set(['abilities', '12345678'], { kind: 'raid' }), NOT],
    [set(['abilities', '12a'], { kind: 'raid' }), NOT],
    [set(['abilities', 'rabcdef1'], { kind: 'raid' }), NOT],
    [set(['abilities'], {}), NOT],
    [del(['abilities', '1234', 'kind']), "That can't be removed on its own"],
    [inc(['abilities', '1234', 'kind'], 1), "That can't be changed by an amount"],
    [inc(['abilities', '1234'], 1), NOT],
    [set(['abilities', '1234', 'hidden', 'x'], true), NOT],
  ];
  for (const [op, message] of bad) assert.equal(validatePlanOp(op), message, JSON.stringify(op));
});

test('authorize: abilities are for officers; own-row timer and countdown follow the cd rule', async () => {
  const d = data();
  d.abilities = { 1234: { kind: 'raid' } };
  const ops = [
    set(['abilities', '5678'], { kind: 'tank' }),
    set(['abilities', '1234', 'kind'], 'soak'),
    set(['abilities', '1234', 'hidden'], true),
    del(['abilities', '1234', 'hidden']),
    del(['abilities', '1234']),
  ];
  for (const op of ops) {
    assert.equal(await auth('officer', op, d), true, JSON.stringify(op));
    for (const p of ['evi', 'viewer', 'denied']) assert.equal(await auth(p, op, d), 'Only officers can change that', `${p} ${JSON.stringify(op)}`);
  }
  // a field of an ability that is not there would leave a half entry
  assert.equal(await auth('officer', set(['abilities', '9', 'kind'], 'raid'), d), "That ability isn't on this plan");
  assert.equal(await auth('officer', set(['abilities', '9', 'hidden'], true), d), "That ability isn't on this plan");
  assert.equal(await auth('officer', del(['abilities', '9', 'hidden']), d), true);

  const OWN = 'You can only change your own cooldowns';
  for (const op of [set(['cds', 'cevi0001', 'timer'], 'pull'), set(['cds', 'cevi0001', 'countdown'], 5), del(['cds', 'cevi0001', 'timer']), del(['cds', 'cevi0001', 'countdown'])]) {
    assert.equal(await auth('evi', op), true, JSON.stringify(op));
    assert.equal(await auth('officer', op), true);
  }
  for (const op of [set(['cds', 'cbob0001', 'timer'], 'pull'), set(['cds', 'cbob0001', 'countdown'], 5), del(['cds', 'cbob0001', 'countdown'])]) {
    assert.equal(await auth('evi', op), OWN, JSON.stringify(op));
  }
  assert.equal(await auth('evi', set(['cds', 'cnew00001'], cd({ row: 'rrowevi1', timer: 'pull', countdown: 3 }))), true);
  assert.equal(await auth('evi', set(['cds', 'cnew00001'], cd({ row: 'rrowbob1', timer: 'pull', countdown: 3 }))), OWN);
  // note who/timer/countdown are officers' like the rest of a note
  for (const op of [set(['notes', 'nnote001', 'who'], 'tank'), set(['notes', 'nnote001', 'countdown'], 3), del(['notes', 'nnote001', 'timer'])]) {
    assert.equal(await auth('evi', op), 'Only officers can change that', JSON.stringify(op));
    assert.equal(await auth('officer', op), true);
  }
});

test('abilities are limited to 200', async () => {
  const d = data();
  d.abilities = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [String(i + 1), { kind: 'raid' }]));
  assert.equal(await auth('officer', set(['abilities', '5000'], { kind: 'raid' }), d), 'This plan is full');
  assert.equal(await auth('officer', set(['abilities', '5'], { kind: 'tank' }), d), true); // replacing is not growing
  delete d.abilities['200'];
  assert.equal(await auth('officer', set(['abilities', '5000'], { kind: 'raid' }), d), true);
});

test('collab: abilities and cd settings round-trip; initial has no abilities', async () => {
  const collab = makeCollab(tmp());
  let r = await post(collab, 'officer', ID, [
    set(['rows', 'rrowevi1'], row({ name: 'Evi', realm: 'Area 52' })),
    set(['abilities', '1234'], { kind: 'soak' }),
    set(['abilities', '1234', 'hidden'], true),
    set(['notes', 'nnote0001'], { t: 5, text: 'Hi', who: 'class:SHAMAN', timer: 'pull', countdown: 4 }),
  ]);
  assert.equal(r.status, 200);
  r = await post(collab, 'evi', ID, [set(['cds', 'cevi0001'], cd({ row: 'rrowevi1' })), set(['cds', 'cevi0001', 'timer'], 'phase'), set(['cds', 'cevi0001', 'countdown'], 7)]);
  assert.equal(r.status, 200);
  const doc = (await getDoc(collab, 'viewer', ID)).body.data;
  assert.deepEqual(doc.abilities, { 1234: { kind: 'soak', hidden: true } });
  assert.equal(doc.cds.cevi0001.countdown, 7);
  assert.equal(doc.notes.nnote0001.who, 'class:SHAMAN');
  r = await post(collab, 'evi', ID, [set(['abilities', '99'], { kind: 'raid' })]);
  assert.equal(r.status, 403);
  assert.equal(r.body.error, 'Only officers can change that');
  r = await post(collab, 'officer', ID, [set(['abilities', '99'], { kind: 'nope' })]);
  assert.equal(r.status, 400);
  await collab.close();
});

// ---- the whole thing through collab ------------------------------------------------

const json = (res, status, body) => {
  res.status = status;
  res.body = body;
};
const readBody = async (req) => req.body ?? {};
const makeCollab = (storage) => {
  const ctx = makeCtx();
  const collab = createCollab({
    storage,
    can: ctx.can,
    charactersOf: ctx.charactersOf,
    sweepMs: 3600000,
    log: () => {},
  });
  registerPlanType(collab);
  return collab;
};
const post = async (collab, who2, id, ops) => {
  const res = {};
  await collab.handle({ method: 'POST', url: '/x', body: { opId: `op-${Math.random()}`, ops } }, res, [PLAN_TYPE, id, 'ops'], {
    readBody,
    json,
    fail: () => {},
    person: who(who2),
  });
  return res;
};
const getDoc = async (collab, who2, id) => {
  const res = {};
  await collab.handle({ method: 'GET', url: '/x' }, res, [PLAN_TYPE, id], { readBody, json, fail: () => {}, person: who(who2) });
  return res;
};

test('collab: a full editing session, all or nothing per batch', async () => {
  const collab = makeCollab(tmp());
  let r = await post(collab, 'officer', ID, [
    set(['rows', 'rrowevi1'], row({ name: 'Evi', realm: 'Area 52' })),
    set(['rows', 'rrowbob1'], row({ name: 'Bob', realm: 'Area 52', order: 2 })),
    set(['timeline', 'pullId'], 'pull_1'),
  ]);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { version: 1 });

  // a raider adds to their own row, then edits it
  r = await post(collab, 'evi', ID, [set(['cds', 'cevi0001'], cd({ row: 'rrowevi1' })), inc(['cds', 'cevi0001', 't'], 10), set(['cds', 'cevi0001', 'note'], 'Boss')]);
  assert.equal(r.status, 200);
  assert.equal((await getDoc(collab, 'viewer', ID)).body.data.cds.cevi0001.t, 40);

  // moving to someone else's row first refuses the whole batch
  r = await post(collab, 'evi', ID, [set(['cds', 'cevi0001', 't'], 99), set(['cds', 'cevi0001', 'row'], 'rrowbob1'), set(['cds', 'cevi0001', 't'], 1)]);
  assert.equal(r.status, 403);
  assert.equal(r.body.error, 'You can only change your own cooldowns');
  assert.equal(r.body.op, 1);
  assert.equal((await getDoc(collab, 'viewer', ID)).body.data.cds.cevi0001.t, 40);

  // a raider cannot touch rows, and bad values are 400 with the plan's sentence
  r = await post(collab, 'evi', ID, [set(['rows', 'rrowevi1', 'name'], 'Eve')]);
  assert.equal(r.status, 403);
  assert.equal(r.body.error, 'Only officers can change that');
  r = await post(collab, 'officer', ID, [set(['v'], 2)]);
  assert.equal(r.status, 400);
  assert.equal(r.body.error, NOT);
  r = await post(collab, 'evi', ID, [inc(['cds', 'cevi0001', 't'], 5000)]);
  assert.equal(r.status, 403);
  assert.equal(r.body.error, 'That time is outside the fight');
  r = await post(collab, 'viewer', ID, [set(['cds', 'cnew00001'], cd({ row: 'rrowevi1' }))]);
  assert.equal(r.status, 403);
  r = await post(collab, 'denied', ID, [set(['cds', 'cnew00001'], cd({ row: 'rrowevi1' }))]);
  assert.equal(r.status, 403); // cannot even view the doc

  // removing a raider: their cooldowns first, then the row, in one batch
  r = await post(collab, 'officer', ID, [del(['cds', 'cevi0001']), del(['rows', 'rrowevi1'])]);
  assert.equal(r.status, 200);
  const doc = (await getDoc(collab, 'viewer', ID)).body;
  assert.deepEqual(Object.keys(doc.data.rows), ['rrowbob1']);
  assert.deepEqual(doc.data.cds, {});
  assert.equal(doc.data.v, 1);
  assert.equal(doc.data.timeline.pullId, 'pull_1');

  // a doc id that is not a plan cannot be opened at all
  assert.equal((await getDoc(collab, 'officer', '3182-16-2026-12-02')).status, 403);
  assert.equal((await post(collab, 'officer', 'raid-1', [set(['rows', 'rnew00001'], row())])).status, 403);
  await collab.close();
});

// ---- the list ----------------------------------------------------------------------

const list = async (plans, query = '') => {
  const res = {};
  await plans.handle({ method: 'GET', url: `/x?${query}` }, res, [], {
    json,
    fail: (r, status, error) => json(r, status, { error }),
    url: new URL(`http://x/plans?${query}`),
  });
  return res;
};

test('the plan list: newest week first, counts only cooldowns whose raider exists, unsaved edits included', async () => {
  const storage = tmp();
  const collab = makeCollab(storage);
  const plans = createPlans({ storage, collab });
  const now = Date.now();
  const w0 = weekOf(now);
  const w1 = weekOf(now - 7 * 86400000);
  const w2 = weekOf(now - 14 * 86400000);
  const a = planDocId(3182, 16, w1);
  const b = planDocId(3182, 16, w0);
  const c = planDocId(3183, 15, w2);
  const d = planDocId(3182, 15, w0);
  await post(collab, 'officer', a, [set(['rows', 'rrowevi1'], row())]);
  await collab.flush(); // saved
  await post(collab, 'officer', b, [set(['rows', 'rrowevi1'], row()), set(['rows', 'rrowbob1'], row({ name: 'Bob' }))]); // only in memory
  await post(collab, 'evi', b, [set(['cds', 'cevi0001'], cd({ row: 'rrowevi1' }))]);
  await post(collab, 'officer', b, [set(['cds', 'corph001'], cd({ row: 'rrowbob1' })), del(['rows', 'rrowbob1']), set(['cds', 'cgone0001'], cd({ row: 'rrowevi1' }))]);
  await post(collab, 'officer', c, [set(['timeline', 'pullId'], null)]);
  await post(collab, 'officer', d, [set(['rows', 'rrowevi1'], row())]);
  // a stray file that is not a plan id is ignored
  fs.mkdirSync(path.join(storage, 'docs', 'plan'), { recursive: true });
  fs.writeFileSync(path.join(storage, 'docs', 'plan', 'notes.json'), '{}');
  fs.writeFileSync(path.join(storage, 'docs', 'plan', '3182-16-2026-12-02.json'), '{}');

  let r = await list(plans);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.plans.map((p) => p.id), [d, b, a, c]); // same week: by boss, then difficulty
  const pb = r.body.plans.find((p) => p.id === b);
  assert.deepEqual(
    { rows: pb.rows, cds: pb.cds, version: pb.version, encounterId: pb.encounterId, difficultyId: pb.difficultyId, week: pb.week },
    { rows: 1, cds: 2, version: 3, encounterId: 3182, difficultyId: 16, week: w0 },
  );
  assert.deepEqual(pb.updatedBy, { discordId: 'officer', userName: 'officer' });
  assert.equal(typeof pb.updatedAt, 'number');
  assert.equal(r.body.plans.find((p) => p.id === c).rows, 0);

  r = await list(plans, 'encounterId=3182&difficultyId=16');
  assert.deepEqual(r.body.plans.map((p) => p.id), [b, a]);
  r = await list(plans, 'encounterId=999&difficultyId=16');
  assert.deepEqual(r.body, { plans: [] });
  await collab.close();
});

test('the plan list: query errors and other routes', async () => {
  const storage = tmp();
  const collab = makeCollab(storage);
  const plans = createPlans({ storage, collab });
  for (const q of ['encounterId=3182', 'difficultyId=16', 'encounterId=abc&difficultyId=16', 'encounterId=3182&difficultyId=9', 'encounterId=0&difficultyId=16']) {
    const r = await list(plans, q);
    assert.equal(r.status, 400, q);
    assert.equal(r.body.error, 'Pick a boss and difficulty');
  }
  const res = {};
  await plans.handle({ method: 'POST', url: '/x' }, res, [], { json, fail: (r, s, e) => json(r, s, { error: e }), url: new URL('http://x/') });
  assert.deepEqual([res.status, res.body.error], [404, 'Unknown API route']);
  const res2 = {};
  await plans.handle({ method: 'GET', url: '/x' }, res2, ['3182'], { json, fail: (r, s, e) => json(r, s, { error: e }), url: new URL('http://x/') });
  assert.deepEqual([res2.status, res2.body.error], [404, 'Unknown API route']);
  await collab.close();
});

test('the plan list holds at most 200 plans', async () => {
  const storage = tmp();
  const collab = makeCollab(storage);
  const plans = createPlans({ storage, collab });
  fs.mkdirSync(path.join(storage, 'docs', 'plan'), { recursive: true });
  const start = Date.UTC(2026, 11, 1);
  for (let i = 0; i < 230; i += 1) {
    const id = planDocId(100 + i, 16, '2026-12-01');
    fs.writeFileSync(path.join(storage, 'docs', 'plan', `${id}.json`), JSON.stringify({ type: 'plan', id, version: 1, data: planDocType.initial(), updatedAt: start, updatedBy: null }));
  }
  const r = await list(plans);
  assert.equal(r.body.plans.length, 200);
  await collab.close();
});

test('collab: only officers start a plan, even with a batch that changes nothing', async () => {
  const storage = tmp();
  const collab = makeCollab(storage);
  const r = await post(collab, 'evi', ID, [del(['cds', 'cmissing1'])]);
  assert.equal(r.status, 403);
  assert.equal(r.body.error, 'Only officers can start a plan');
  assert.deepEqual(await collab.listIds(PLAN_TYPE), []);
  assert.equal(fs.existsSync(path.join(storage, 'docs')), false);
  assert.equal((await post(collab, 'officer', ID, [set(['rows', 'rrowevi1'], row())])).status, 200);
  // once it exists a raider's no-op is fine
  assert.equal((await post(collab, 'evi', ID, [del(['cds', 'cmissing1'])])).status, 200);
  await collab.close();
});

test('collab: a week more than 4 weeks ahead is refused for everyone, past weeks are not', async () => {
  const collab = makeCollab(tmp());
  const at = (weeks) => planDocId(3182, 16, weekOf(Date.now() + weeks * 7 * 86400000));
  const op = [set(['rows', 'rrowevi1'], row())];
  assert.equal((await post(collab, 'officer', at(4), op)).status, 200);
  const r = await post(collab, 'officer', at(5), op);
  assert.equal(r.status, 403);
  assert.equal(r.body.error, 'That raid week is too far ahead');
  assert.equal((await post(collab, 'officer', at(-30), op)).status, 200);
  assert.equal((await post(collab, 'officer', '3182-16-9999-12-28', op)).status, 403);
  await collab.close();
});

// ---- the look fields (6.7) --------------------------------------------------------

const CONTRACT = JSON.parse(fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), '../tools/addon/plan-look-contract.json'), 'utf8'));
const SECTION_LINES = {
  cds: { id: 'cabcdef1', whole: (extra) => cd(extra) },
  notes: { id: 'nabcdef1', whole: (extra) => ({ t: 1, text: 'x', ...extra }) },
};
// The contract file lists values for the fields both sections take, and itemId.
const sectionsOf = (field) => Object.keys(SECTION_LINES).filter((s) => CONTRACT.fields[s].includes(field));

test('plan look: limits match tools/addon/plan-look-contract.json', () => {
  assert.deepEqual(LOOK, { displayTypes: CONTRACT.displayTypes, ...CONTRACT.limits });
});

test('validate: every look value in the contract file, on a field and in a whole line', () => {
  for (const [kind, values] of [['valid', CONTRACT.valid], ['invalid', CONTRACT.invalid]]) {
    for (const [field, value] of values) {
      for (const section of sectionsOf(field)) {
        const { id, whole } = SECTION_LINES[section];
        for (const op of [set([section, id, field], value), set([section, id], whole({ [field]: value }))]) {
          const got = validatePlanOp(op);
          const where = `${kind} ${section}.${field} ${JSON.stringify(value)}`;
          if (kind === 'valid') assert.equal(got, true, where);
          else assert.ok(typeof got === 'string' && got.length > 10 && got !== NOT, `${where}: ${got}`);
        }
      }
    }
  }
  // JSON can't spell these: a list with a hole, and one that isn't an array.
  const hole = [1, 1, 1, 1];
  delete hole[2];
  assert.equal(validatePlanOp(set(['cds', 'cabcdef1', 'colors'], hole)), 'A color needs four numbers from 0 to 1');
  const names = ['A', 'B'];
  delete names[0];
  assert.notEqual(validatePlanOp(set(['cds', 'cabcdef1', 'glowUnits'], names)), true);
  assert.notEqual(validatePlanOp(set(['cds', 'cabcdef1', 'glowUnits'], { 0: 'A', length: 1 })), true);
  assert.equal(validatePlanOp(set(['cds', 'cabcdef1', 'glowUnits'], ['N'.repeat(64)])), true);
  assert.notEqual(validatePlanOp(set(['cds', 'cabcdef1', 'glowUnits'], ['N'.repeat(65)])), true);
  // The addon counts characters (code points). And nobody is named twice.
  assert.equal(validatePlanOp(set(['cds', 'cabcdef1', 'glowUnits'], ['𐐷'.repeat(64)])), true);
  assert.notEqual(validatePlanOp(set(['cds', 'cabcdef1', 'glowUnits'], ['𐐷'.repeat(65)])), true);
  assert.notEqual(validatePlanOp(set(['cds', 'cabcdef1', 'glowUnits'], ['A', 'A'])), true);
  assert.equal(validatePlanOp(set(['cds', 'cabcdef1', 'ttsText'], 'x'.repeat(200))), true);
  assert.notEqual(validatePlanOp(set(['cds', 'cabcdef1', 'ttsText'], 'x'.repeat(201))), true);
  assert.equal(validatePlanOp(set(['cds', 'cabcdef1', 'soundName'], 'x'.repeat(100))), true);
  assert.notEqual(validatePlanOp(set(['cds', 'cabcdef1', 'soundName'], 'x'.repeat(101))), true);
});

test('validate: look fields each section takes, and what can be removed', () => {
  const all = [...new Set([...CONTRACT.fields.cds, ...CONTRACT.fields.notes])];
  const example = { showSpellId: 31884, spellId: 31884 };
  for (const [field, value] of CONTRACT.valid) example[field] ??= value;
  for (const section of Object.keys(SECTION_LINES)) {
    const { id } = SECTION_LINES[section];
    for (const field of all) {
      const takes = CONTRACT.fields[section].includes(field) || (section === 'cds' && field === 'spellId');
      assert.equal(validatePlanOp(set([section, id, field], example[field])) === true, takes, `set ${section}.${field}`);
      // A cooldown always has its spell.
      const removable = CONTRACT.fields[section].includes(field);
      assert.equal(validatePlanOp(del([section, id, field])) === true, removable, `del ${section}.${field}`);
      assert.notEqual(validatePlanOp(inc([section, id, field], 1)), true, `inc ${section}.${field}`);
    }
  }
  assert.equal(validatePlanOp(set(['cds', 'cabcdef1', 'showSpellId'], 0)), 'A spell id must be a whole number from 1 to 9999999');
  assert.equal(validatePlanOp(set(['notes', 'nabcdef1', 'spellId'], 1.5)), 'A spell id must be a whole number from 1 to 9999999');
  // Rows and abilities don't take them.
  assert.notEqual(validatePlanOp(set(['rows', 'rabcdef1', 'colors'], [1, 1, 1, 1])), true);
  assert.notEqual(validatePlanOp(set(['abilities', '444001', 'soundName'], 'x')), true);
});

test("authorize: a raider styles their own cooldown, never a teammate's or a note", async () => {
  const data = {
    rows: { rrowevi1: row(), rrowbob1: row({ name: 'Bob' }) },
    cds: { cevi0001: cd({ row: 'rrowevi1' }), cbob0001: cd({ row: 'rrowbob1' }) },
    notes: { nnote001: { t: 1, text: 'x' } },
  };
  const as = (id, op) => auth(id, op, data);
  const OWN = 'You can only change your own cooldowns';
  for (const [field, value] of [['displayType', 'bar'], ['glowUnits', ['Mate']], ['itemId', 5512], ['showSpellId', 642]]) {
    assert.equal(await as('evi', set(['cds', 'cevi0001', field], value)), true, field);
    assert.equal(await as('evi', del(['cds', 'cevi0001', field])), true, field);
    assert.equal(await as('evi', set(['cds', 'cbob0001', field], value)), OWN, field);
    assert.equal(await as('evi', del(['cds', 'cbob0001', field])), OWN, field);
  }
  assert.equal(await as('evi', set(['notes', 'nnote001', 'displayType'], 'bar')), 'Only officers can change that');
});

test('collab: a styled line round-trips, and a bad value refuses the whole batch', async () => {
  const collab = makeCollab(tmp());
  const { full } = CONTRACT;
  let r = await post(collab, 'officer', ID, [
    set(['rows', 'rrowevi1'], row()),
    set(['cds', 'cevi0001'], { row: 'rrowevi1', ...full.cd }),
    set(['cds', 'cevi0002'], { row: 'rrowevi1', ...full.item }),
    set(['notes', 'nnote0001'], full.note),
  ]);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await post(collab, 'officer', ID, [del(['notes', 'nnote0001', 'spellId']), set(['cds', 'cevi0001', 'colors'], [0, 1, 0, 1])]);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await post(collab, 'officer', ID, [set(['cds', 'cevi0001', 'duration'], 5), set(['notes', 'nnote0001', 'colors'], [255, 0, 0, 1])]);
  assert.equal(r.status, 400);
  const doc = (await getDoc(collab, 'officer', ID)).body.data;
  await collab.close();
  assert.deepEqual(doc.cds.cevi0001, { row: 'rrowevi1', ...full.cd, colors: [0, 1, 0, 1] });
  assert.deepEqual(doc.cds.cevi0002, { row: 'rrowevi1', ...full.item });
  const { spellId, ...note } = full.note;
  assert.deepEqual(doc.notes.nnote0001, note);
});
