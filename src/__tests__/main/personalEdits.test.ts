import fs from 'fs';
import path from 'path';
import {
  buildPlanIndex,
  clearBoss,
  clearPastes,
  describePersonal,
  dismissEdit,
} from '../../main/addon/personalEdits';
import { normalizeBuckets } from '../../main/addon/personalSync';
import type { AddonBundle } from '../../main/addon/types';

const plan = (over: Record<string, unknown>) => ({
  encounterId: 1,
  difficultyId: 16,
  week: '2026-12-15',
  planRev: 1,
  rows: { r1: { name: 'Fixture-Aldra' } },
  cds: {},
  notes: {},
  ...over,
});

const bundle = (plans: unknown[], week = '2026-12-15'): AddonBundle => ({
  schemaVersion: 1,
  bundleHash: 'h',
  generatedAt: 0,
  week,
  plans,
});

describe('buildPlanIndex', () => {
  test('current week beats a higher-rev next-week plan; else highest planRev', () => {
    const idx = buildPlanIndex(
      bundle([
        plan({ planRev: 2, cds: { a: { row: 'r1', t: 5 } } }),
        plan({
          week: '2026-12-22',
          planRev: 9,
          cds: { b: { row: 'r1', t: 5 } },
        }),
        plan({
          encounterId: 2,
          week: '2026-12-22',
          planRev: 3,
          cds: { c: { row: 'r1', t: 1 } },
        }),
        plan({
          encounterId: 2,
          week: '2026-12-29',
          planRev: 7,
          cds: { d: { row: 'r1', t: 1 } },
        }),
      ]),
    );
    expect(Object.keys(idx['1-16'])).toEqual(['cd:a']);
    expect(Object.keys(idx['2-16'])).toEqual(['cd:d']);
  });

  test('labels, who, phase timing; skips empty notes and junk', () => {
    const idx = buildPlanIndex(
      bundle([
        'junk',
        plan({
          cds: {
            a: { row: 'r1', spellId: 5, t: 10, note: '  Soak  ' },
            p: { row: 'r1', timer: 'phase', ph: 2, pt: 30, t: 99 },
            bad: 'x',
          },
          notes: {
            n1: { text: ' Stack ', who: 'healers', t: 4, timer: 'pull' },
            n2: { text: '   ' },
          },
        }),
      ]),
    );
    const lines = idx['1-16'];
    expect(lines['cd:a']).toMatchObject({
      label: 'Soak',
      who: 'Fixture-Aldra',
      spellId: 5,
      t: 10,
    });
    expect(lines['cd:p']).toMatchObject({ t: 30, timer: 'phase', ph: 2 });
    expect(lines['note:n1']).toMatchObject({
      label: 'Stack',
      who: null,
      audience: 'healers',
    });
    expect(lines['note:n2']).toBeUndefined();
    expect(lines['cd:bad']).toBeUndefined();
  });
});

test('note audience: a row is a name, any other token a group (#296 A2, C3)', () => {
  const lines = buildPlanIndex(
    bundle([
      plan({
        cds: { a: { row: 'r1', t: 1 } },
        notes: {
          n1: { text: 'One', who: 'row:r1' },
          n2: { text: 'Two', who: 'row:missing' },
          n3: { text: 'Three' },
          n4: { text: 'Four', who: 'class:PALADIN' },
          n5: { text: 'Five', who: ' spec:105 ' },
        },
      }),
    ]),
  )['1-16'];
  const pick = (id: string) => [lines[id].who, lines[id].audience];
  expect(pick('cd:a')).toEqual(['Fixture-Aldra', null]);
  expect(pick('note:n1')).toEqual(['Fixture-Aldra', null]);
  expect(pick('note:n2')).toEqual(['A raider', null]);
  expect(pick('note:n3')).toEqual([null, 'all']);
  expect(pick('note:n4')).toEqual([null, 'class:PALADIN']);
  expect(pick('note:n5')).toEqual([null, 'spec:105']);
});

test('an added line with empty or blank text reads as no text (#296 A3)', () => {
  const v = describePersonal(
    normalizeBuckets({
      '1-16': {
        rev: 1,
        overrides: {},
        custom: [
          { id: 'e', source: 'paste', text: '', spellId: 31821 },
          { id: 'b', source: 'paste', text: '   ' },
          { id: 't', source: 'paste', text: ' Soak ' },
        ],
      },
    }),
    null,
    null,
  );
  expect(v.bosses[0].custom.map((c) => c.text)).toEqual([null, null, 'Soak']);
});

describe('describePersonal', () => {
  const index = buildPlanIndex(
    bundle([
      plan({
        cds: {
          a: { row: 'r1', t: 40, note: 'Late' },
          b: { row: 'r1', t: 10, note: 'Early' },
        },
      }),
    ]),
  );
  const buckets = normalizeBuckets({
    '1-16': {
      rev: 5,
      overrides: {
        'cd:a': { muted: true, offset: 'x', bogus: 1 },
        'cd:gone': { hidden: true },
        'cd:b': { offset: -2, text: 'Mine' },
      },
      custom: [
        { id: 'p1', kind: 'line', source: 'paste', text: 'Hi', at: 7 },
        { kind: 'line' },
        { id: 'r1', kind: 'reminder', source: 'added', t: 3, timer: 'pull' },
      ],
    },
    '0-16': {
      rev: 6,
      overrides: { 'cd:z': { muted: true } },
      custom: [{ id: 'p2', source: 'paste' }],
    },
    '3-16': { rev: 9, overrides: {}, custom: [] },
    '2-16': { rev: 8, overrides: { 'note:q': { hidden: true } }, custom: [] },
  });
  const view = describePersonal(buckets, index, 123);

  test('sorts bosses, skips tombstones, counts pastes', () => {
    expect(view.available).toBe(true);
    expect(view.updatedAt).toBe(123);
    expect(view.bosses.map((b) => b.key)).toEqual(['0-16', '1-16', '2-16']);
    expect(view.pasteCount).toBe(2);
  });

  test('sorts overrides by plan time, orphans last, and parses fields', () => {
    const o = view.bosses[1].overrides;
    expect(o.map((x) => [x.reminderId, x.orphan])).toEqual([
      ['cd:b', false],
      ['cd:a', false],
      ['cd:gone', true],
    ]);
    expect(o[0].fields).toEqual({ offset: -2, text: 'Mine' });
    expect(o[1].fields).toEqual({ muted: true });
    expect(o[2].t).toBeNull();
  });

  test('custom entries map with defaults; no plan means no orphans', () => {
    const b = view.bosses[1];
    expect(b.custom).toHaveLength(2);
    expect(b.custom[0]).toMatchObject({ id: 'p1', text: 'Hi', at: 7 });
    expect(b.custom[1]).toMatchObject({ t: 3, timer: 'pull', text: null });
    expect(b.hasPlan).toBe(true);
    for (const key of ['0-16', '2-16']) {
      const nb = view.bosses.find((x) => x.key === key);
      expect(nb?.hasPlan).toBe(false);
      expect(nb?.overrides.every((x) => !x.orphan)).toBe(true);
    }
  });

  test('an added or pasted line says when it is hidden or muted', () => {
    const v = describePersonal(
      normalizeBuckets({
        '1-16': {
          rev: 1,
          overrides: {},
          custom: [
            { id: 'own:1:1', source: 'added', hidden: true, muted: true },
            { id: 'p9', source: 'paste' },
          ],
        },
      }),
      null,
      null,
    );
    expect(v.bosses[0].custom[0]).toMatchObject({ hidden: true, muted: true });
    expect(v.bosses[0].custom[1]).not.toHaveProperty('hidden');
    expect(v.bosses[0].custom[1]).not.toHaveProperty('muted');
  });

  test('works without any plan index', () => {
    const v = describePersonal(buckets, null, null);
    expect(v.bosses.every((b) => !b.hasPlan)).toBe(true);
  });
});

describe('mutations', () => {
  const make = () =>
    normalizeBuckets({
      '1-16': {
        rev: 1000,
        overrides: { 'cd:a': { muted: true }, 'cd:b': { hidden: true } },
        custom: [
          { id: 'p1', source: 'paste' },
          { id: 'x1', source: 'added' },
        ],
      },
      '2-16': {
        rev: 10,
        overrides: {},
        custom: [{ id: 'p2', source: 'paste' }],
      },
      '3-16': { rev: 10, overrides: {}, custom: [] },
    });

  test('dismiss an override bumps rev and keeps the rest', () => {
    const input = make();
    const copy = JSON.parse(JSON.stringify(input));
    const out = dismissEdit(input, '1-16', { reminderId: 'cd:a' }, 5000);
    expect(out).toEqual({
      '1-16': {
        rev: 5000,
        overrides: { 'cd:b': { hidden: true } },
        custom: input['1-16'].custom,
      },
    });
    expect(input).toEqual(copy);
  });

  test('rev is prev+1 when the clock is behind', () => {
    const out = dismissEdit(make(), '1-16', { customId: 'x1' }, 5);
    expect(out?.['1-16'].rev).toBe(1001);
    expect(out?.['1-16'].custom).toEqual([{ id: 'p1', source: 'paste' }]);
  });

  test('dismiss null cases', () => {
    const b = make();
    expect(dismissEdit(b, '1-16', {}, 1)).toBeNull();
    expect(
      dismissEdit(b, '1-16', { reminderId: 'cd:a', customId: 'x1' }, 1),
    ).toBeNull();
    expect(dismissEdit(b, '9-16', { reminderId: 'cd:a' }, 1)).toBeNull();
    expect(dismissEdit(b, '1-16', { reminderId: 'cd:zz' }, 1)).toBeNull();
    expect(dismissEdit(b, '1-16', { customId: 'nope' }, 1)).toBeNull();
  });

  test('clearBoss writes a tombstone; null when missing or already empty', () => {
    const b = make();
    expect(clearBoss(b, '1-16', 9999)).toEqual({
      '1-16': { rev: 9999, overrides: {}, custom: [] },
    });
    expect(clearBoss(b, '1-16', 1)?.['1-16'].rev).toBe(1001);
    expect(clearBoss(b, '3-16', 9999)).toBeNull();
    expect(clearBoss(b, '8-16', 9999)).toBeNull();
  });

  test('clearPastes touches only buckets that had pastes', () => {
    const b = make();
    const out = clearPastes(b, 5000);
    expect(Object.keys(out ?? {})).toEqual(['1-16', '2-16']);
    expect(out?.['1-16']).toMatchObject({
      rev: 5000,
      overrides: b['1-16'].overrides,
      custom: [{ id: 'x1', source: 'added' }],
    });
    expect(out?.['2-16'].custom).toEqual([]);
    expect(b['2-16'].custom).toHaveLength(1);
    expect(clearPastes({ '3-16': b['3-16'] }, 1)).toBeNull();
  });

  test('works on the contract fixture', () => {
    const doc = JSON.parse(
      fs.readFileSync(
        path.join(__dirname, '../../../tools/addon/personal-contract.json'),
        'utf8',
      ),
    );
    const buckets = normalizeBuckets(doc.buckets);
    const view = describePersonal(buckets, null, null);
    expect(view.bosses.map((x) => x.key)).toEqual(['3009-16', '3011-16']);
    expect(view.bosses[1].custom).toMatchObject([
      { kind: 'reminder', source: 'added', text: 'Healthstone', t: 90 },
    ]);
    const full = view.bosses[1].overrides.find(
      (o) => o.reminderId === 'cd:cfull00',
    );
    expect(full?.fields).toEqual({
      text: 'Stone',
      itemId: 5512,
      displayType: 'icontext',
      colored: true,
      duration: 12,
      ttsDisabled: true,
      ttsText: 'stone',
      ttsTimer: 1.5,
      soundName: 'Raid Warning',
      countdown: 3,
      glowUnits: ['Mate', 'Bob-Area52'],
      tag: '65',
    });
    expect(
      view.bosses[1].overrides.find((o) => o.reminderId === 'cd:cquiet0')
        ?.fields,
    ).toEqual({ soundName: '', glowOff: true });
    expect(view.pasteCount).toBe(2);
    const cleared = clearPastes(buckets, 1);
    expect(cleared?.['3009-16'].custom).toEqual([]);
    expect(cleared?.['3009-16'].rev).toBe(1766260000002);
  });
});

test('a line shows showSpellId, then its item, then spellId, as the planner does', () => {
  const index = buildPlanIndex(
    bundle([
      plan({
        cds: {
          a: { row: 'r1', t: 1, spellId: 6262, itemId: 5512 },
          b: { row: 'r1', t: 2, spellId: 6262, itemId: 5512, showSpellId: 9 },
        },
        notes: {
          n1: { t: 3, text: 'Pot', itemId: 5512 },
          n2: { t: 4, text: 'Kick', itemId: 5512, spellId: 9 },
        },
      }),
    ]),
  );
  const shown = (id: string) => [
    index['1-16'][id].spellId,
    index['1-16'][id].itemId,
  ];
  expect(shown('cd:a')).toEqual([6262, 5512]);
  expect(shown('cd:b')).toEqual([9, null]);
  expect(shown('note:n1')).toEqual([null, 5512]);
  expect(shown('note:n2')).toEqual([9, null]);

  const view = describePersonal(
    { '1-16': { rev: 1, overrides: { 'cd:a': { muted: true } }, custom: [] } },
    index,
    null,
  );
  expect(view.bosses[0].overrides[0].itemId).toBe(5512);
});
