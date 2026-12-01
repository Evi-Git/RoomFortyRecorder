import * as r from '../../renderer/plans/roster/rosterModel';
import {
  buildCells,
  buildColumns,
  buildCoverage,
  cellKey,
  columnOf,
  moveToCellOps,
  organiseOps,
  phaseSpans,
  placeOps,
} from '../../renderer/plans/grid/gridModel';
import type { PlanData, Timeline } from '../../renderer/plans/model';

const timeline = (
  casts: [number, number][],
  phases: Timeline['phases'] = [],
): Pick<Timeline, 'casts' | 'abilities' | 'phases'> => ({
  casts: casts.map(([spellId, t]) => ({ t, spellId, kind: 'cast', npcId: 1 })),
  abilities: {
    '111': { name: 'Blast', npcId: 1, count: 1 },
    '222': { name: 'Soak', npcId: 1, count: 1 },
  },
  phases,
});

const plan = (over: Partial<PlanData> = {}): PlanData => ({
  v: 1,
  timeline: { pullId: null },
  rows: {
    rheal0001: {
      name: 'Puzzlebox',
      realm: '',
      class: 'SHAMAN',
      spec: '264',
      order: 1,
      inactive: false,
    },
    rheal0002: {
      name: 'Shadeaux',
      realm: '',
      class: 'PRIEST',
      spec: '257',
      order: 1,
      inactive: true,
    },
  },
  cds: {},
  notes: {},
  ...over,
});

describe('buildColumns', () => {
  it('merges casts of one ability under 3 s apart and keeps their numbers', () => {
    const cols = buildColumns(
      timeline([
        [111, 20],
        [111, 22],
        [222, 21],
        [111, 60],
      ]),
      plan(),
    );
    expect(cols.map((c) => [c.spellId, c.t, c.ns])).toEqual([
      [111, 20, [1, 2]],
      [222, 21, [1]],
      [111, 60, [3]],
    ]);
  });
  it('leaves out hidden abilities but keeps cast numbers', () => {
    const cols = buildColumns(
      timeline([
        [111, 20],
        [111, 60],
      ]),
      plan({ abilities: { '111': { kind: 'raid' } } }),
    );
    expect(cols).toHaveLength(2);
    const hidden = buildColumns(
      timeline([
        [111, 20],
        [222, 30],
      ]),
      plan({ abilities: { '111': { kind: 'raid', hidden: true } } }),
    );
    expect(hidden.map((c) => c.spellId)).toEqual([222]);
  });
  it('past 60 columns shows only abilities with a kind', () => {
    const casts: [number, number][] = [];
    for (let i = 0; i < 70; i += 1) casts.push([222, i * 10]);
    casts.push([111, 5]);
    const all = buildColumns(timeline(casts), plan());
    expect(all).toHaveLength(71);
    const kinded = buildColumns(
      timeline(casts),
      plan({ abilities: { '111': { kind: 'raid' } } }),
    );
    expect(kinded.map((c) => c.spellId)).toEqual([111]);
  });
  it('groups phases', () => {
    const tl = timeline(
      [
        [111, 10],
        [111, 100],
        [111, 200],
      ],
      [
        { n: 1, t: 0, label: 'One' },
        { n: 2, t: 90, label: '' },
      ],
    );
    const cols = buildColumns(tl, plan());
    expect(cols.map((c) => c.ph)).toEqual([1, 2, 2]);
    expect(phaseSpans(tl, cols)).toEqual([
      { ph: 1, label: 'One', from: 0, span: 1 },
      { ph: 2, label: 'Phase 2', from: 1, span: 2 },
    ]);
  });
});

describe('cells and coverage', () => {
  const cols = buildColumns(
    timeline([
      [111, 20],
      [222, 50],
      [111, 100],
    ]),
    plan(),
  );
  it('uses the anchor, else the nearest time (the earlier on a tie)', () => {
    expect(columnOf({ t: 90 }, cols)).toBe(2);
    expect(columnOf({ t: 35 }, cols)).toBe(0);
    expect(columnOf({ t: 90, anchor: { spellId: 111, n: 1 } }, cols)).toBe(0);
    expect(columnOf({ t: 90, anchor: { spellId: 999, n: 1 } }, cols)).toBe(2);
    expect(columnOf({ t: 1 }, [])).toBe(-1);
  });
  it('counts active healing and raid DR cooldowns of present raiders', () => {
    const p = plan({
      cds: {
        c1: { row: 'rheal0001', spellId: 108280, t: 15 }, // Healing Tide, 10 s
        c2: { row: 'rheal0001', spellId: 98008, t: 100 }, // Spirit Link
        c3: { row: 'rheal0002', spellId: 64843, t: 20 }, // absent
      },
    });
    const map = buildCells(p, cols);
    expect(map.cells.get(cellKey('rheal0001', 0))).toEqual(['c1']);
    const cov = buildCoverage(p, cols, map);
    expect(cov.map((c) => c.count)).toEqual([1, 0, 1]);
  });
});

describe('ops', () => {
  const cols = buildColumns(
    timeline(
      [
        [111, 20],
        [111, 100],
      ],
      [
        { n: 1, t: 0, label: 'a' },
        { n: 2, t: 60, label: 'b' },
      ],
    ),
    plan(),
  );
  it('places anchored with phase fields', () => {
    const ops = placeOps(
      {
        phases: [
          { n: 1, t: 0, label: 'a' },
          { n: 2, t: 60, label: 'b' },
        ],
      },
      'rheal0001',
      108280,
      cols[1],
      'cnew00001',
    );
    expect(ops).toEqual([
      {
        op: 'set',
        path: ['cds', 'cnew00001'],
        value: {
          row: 'rheal0001',
          spellId: 108280,
          t: 100,
          anchor: { spellId: 111, n: 2 },
          ph: 2,
          pt: 40,
        },
      },
    ]);
  });
  it('moves time, anchor and row in one list', () => {
    const ops = moveToCellOps(
      { phases: [] },
      { row: 'rheal0001' },
      'c1',
      'rheal0002',
      cols[1],
    );
    expect(ops.map((o) => o.path.join('.'))).toEqual([
      'cds.c1.t',
      'cds.c1.ph',
      'cds.c1.pt',
      'cds.c1.anchor',
      'cds.c1.row',
    ]);
  });
  it('organises each group 1..n and does nothing when it is already', () => {
    const p = plan();
    p.rows.rheal0001.order = 5;
    p.rows.rheal0002.order = 9;
    expect(organiseOps(p)).toHaveLength(2);
    p.rows.rheal0001.order = 1;
    p.rows.rheal0002.order = 2;
    expect(organiseOps(p)).toEqual([]);
  });
});

describe('roster model', () => {
  const rows = plan().rows;
  it('matches players already in the plan by key or by name when a realm is unknown', () => {
    expect(r.inPlan({ name: 'puzzlebox', realm: '' }, rows)).toBe(true);
    expect(r.inPlan({ name: 'Puzzlebox', realm: "Zul'jin" }, rows)).toBe(true);
    expect(r.inPlan({ name: 'Other', realm: '' }, rows)).toBe(false);
  });
  it('builds rows with a class token, spec string and the next order', () => {
    const row = r.newRow(
      { rows },
      { name: 'Newbie', realm: '', class: 'MAGE', specId: 63 },
      1,
    );
    expect(row).toEqual({
      name: 'Newbie',
      realm: '',
      class: 'MAGE',
      spec: '63',
      order: 3,
      inactive: false,
    });
    expect(
      r.newRow({ rows }, { name: 'X', realm: '', class: '', specId: 0 }).spec,
    ).toBe('');
  });
  it("lists a class's specs", () => {
    expect(
      r
        .specsOfClass('SHAMAN')
        .map((s) => s.id)
        .sort(),
    ).toEqual([262, 263, 264]);
  });
  it('moves within a group by swapping orders, renumbering on ties', () => {
    const p = plan();
    p.rows.rheal0002.inactive = false;
    p.rows.rheal0002.order = 2;
    expect(
      r
        .moveOps(p, 'rheal0002', -1)
        .map((o) => o.path.join('.'))
        .sort(),
    ).toEqual(['rows.rheal0001.order', 'rows.rheal0002.order']);
    expect(r.moveOps(p, 'rheal0001', -1)).toEqual([]);
    p.rows.rheal0002.order = 1;
    expect(r.moveOps(p, 'rheal0002', -1)).toEqual([
      { op: 'set', path: ['rows', 'rheal0001', 'order'], value: 2 },
    ]);
  });
});
