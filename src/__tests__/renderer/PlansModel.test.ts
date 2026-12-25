import {
  addCd,
  bossNameOf,
  addRow,
  canEditCd,
  characterKey,
  moveCd,
  newId,
  ownRow,
  parsePlanId,
  planDocId,
  removeCd,
  switchTimer,
  removeRow,
  setCdRow,
  setTimelinePull,
  splitOps,
  weekOf,
  type CollabOp,
  type PlanCd,
  type PlanRow,
} from '../../renderer/plans/model';

const T = (y: number, m: number, d: number, h = 0, min = 0, s = 0, ms = 0) =>
  Date.UTC(y, m - 1, d, h, min, s, ms);

describe('weekOf (same dates as guild-cloud-server/plans.test.mjs)', () => {
  it('is the newest Tuesday 15:00 UTC at or before the time', () => {
    expect(weekOf(T(2026, 12, 1, 15))).toBe('2026-12-01');
    expect(weekOf(T(2026, 12, 1, 14, 59, 59, 999))).toBe('2026-11-24');
    expect(weekOf(T(2026, 12, 1, 0))).toBe('2026-11-24');
    expect(weekOf(T(2026, 12, 7, 23, 59))).toBe('2026-12-01');
    expect(weekOf(T(2026, 12, 8, 14, 59))).toBe('2026-12-01');
    expect(weekOf(T(2026, 12, 8, 15))).toBe('2026-12-08');
    expect(weekOf(T(2027, 1, 1, 12))).toBe('2026-12-29');
    expect(weekOf(T(2024, 3, 1, 12))).toBe('2024-02-27');
    expect(weekOf(T(2024, 2, 29, 12))).toBe('2024-02-27');
  });
});

describe('plan ids', () => {
  it('parses and builds them', () => {
    expect(parsePlanId('3182-16-2026-12-01')).toEqual({
      encounterId: 3182,
      difficultyId: 16,
      week: '2026-12-01',
    });
    expect(parsePlanId('99999999-14-2026-12-01')).toEqual({
      encounterId: 99999999,
      difficultyId: 14,
      week: '2026-12-01',
    });
    for (const bad of [
      '3182-16-2026-12-02',
      '3182-13-2026-12-01',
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
      expect(parsePlanId(bad)).toBeNull();
    }
    expect(planDocId(3182, 16, '2026-12-01')).toBe('3182-16-2026-12-01');
    expect(planDocId(3182, 16, '2026-12-02')).toBeNull();
  });
});

describe('characterKey and newId', () => {
  it('matches members.mjs', () => {
    expect(characterKey('Evi', 'Area 52')).toBe('evi-area52');
    expect(characterKey('Evi', "Quel'Thalas")).toBe('evi-quelthalas');
    expect(characterKey('Evi', 'Quel’Thalas')).toBe('evi-quelthalas');
    expect(characterKey('Évi', '')).toBe('évi');
    expect(characterKey('Evi', null)).toBe('evi');
  });

  it('makes a prefix and 10 lower-case base 36 characters that pass the server patterns', () => {
    const seen = new Set<string>();
    for (const prefix of ['r', 'c', 'n'] as const) {
      for (let i = 0; i < 200; i += 1) {
        const id = newId(prefix);
        expect(id).toMatch(new RegExp(`^${prefix}[a-z0-9]{10}$`));
        seen.add(id);
      }
    }
    expect(seen.size).toBe(600);
  });
});

const row = (name: string, realm = 'Area 52'): PlanRow => ({
  name,
  realm,
  class: 'PALADIN',
  spec: 'Holy',
  order: 1,
  inactive: false,
});
const rows = {
  rrowevi1: row('Evi'),
  rrowbob1: row('Bob'),
  rrowevi2: row('Eviii', 'Area-52'),
};

describe('who may change a cooldown', () => {
  const mine = new Set(['evi-area52']);
  const own = { planEditAll: false, planEditOwn: true };
  it('ownRow compares character keys', () => {
    expect(ownRow(rows.rrowevi1, mine)).toBe(true);
    expect(ownRow(rows.rrowevi1, ['evi-area52'])).toBe(true);
    expect(ownRow(rows.rrowbob1, mine)).toBe(false);
    expect(ownRow(null, mine)).toBe(false);
  });
  it('ownRow matches both spellings of a hyphenated realm', () => {
    expect(ownRow(row('Evi', 'Azjol-Nerub'), ['evi-azjolnerub'])).toBe(true);
    expect(ownRow(row('Evi', 'AzjolNerub'), new Set(['evi-azjol-nerub']))).toBe(
      true,
    );
    expect(ownRow(row('Ev', 'IAzjolNerub'), ['evi-azjolnerub'])).toBe(false);
  });
  it('officers may change anything', () => {
    expect(
      canEditCd(
        { planEditAll: true, planEditOwn: false },
        mine,
        rows,
        { row: 'rrowbob1' },
        'rrowbob1',
      ),
    ).toBe(true);
  });
  it('a raider needs planEditOwn and every touched row to be theirs', () => {
    expect(
      canEditCd({ planEditAll: false, planEditOwn: false }, mine, rows, {
        row: 'rrowevi1',
      }),
    ).toBe(false);
    expect(canEditCd(own, mine, rows, null, 'rrowevi1')).toBe(true); // add to own row
    expect(canEditCd(own, mine, rows, { row: 'rrowevi1' })).toBe(true);
    expect(canEditCd(own, mine, rows, { row: 'rrowbob1' })).toBe(false);
    expect(canEditCd(own, mine, rows, { row: 'rrowevi1' }, 'rrowbob1')).toBe(
      false,
    ); // hand off
    expect(canEditCd(own, mine, rows, { row: 'rrowbob1' }, 'rrowevi1')).toBe(
      false,
    ); // pull in
    expect(canEditCd(own, mine, rows, null, 'rnobody1')).toBe(false); // row does not exist
    expect(canEditCd(own, mine, rows, { row: 'rgone001' })).toBe(false); // orphan
  });
});

describe('op builders', () => {
  const cd: PlanCd = { row: 'rrowevi1', spellId: 31884, t: 30 };
  it('switches a timer first, then pins only the given fields', () => {
    expect(switchTimer('cds', 'c1', 'pull', { t: 125.55 })).toEqual([
      { op: 'set', path: ['cds', 'c1', 'timer'], value: 'pull' },
      { op: 'set', path: ['cds', 'c1', 't'], value: 125.6 },
    ]);
    expect(switchTimer('notes', 'n1', null, { ph: 2, pt: 5 })).toEqual([
      { op: 'del', path: ['notes', 'n1', 'timer'] },
      { op: 'set', path: ['notes', 'n1', 'ph'], value: 2 },
      { op: 'set', path: ['notes', 'n1', 'pt'], value: 5 },
    ]);
    expect(switchTimer('cds', 'c1', 'phase', {})).toEqual([
      { op: 'set', path: ['cds', 'c1', 'timer'], value: 'phase' },
    ]);
  });
  it('builds single ops', () => {
    expect(addRow('rrowevi1', rows.rrowevi1)).toEqual([
      { op: 'set', path: ['rows', 'rrowevi1'], value: rows.rrowevi1 },
    ]);
    expect(addCd('cevi0001', cd)).toEqual([
      { op: 'set', path: ['cds', 'cevi0001'], value: cd },
    ]);
    expect(setCdRow('cevi0001', 'rrowbob1')).toEqual([
      { op: 'set', path: ['cds', 'cevi0001', 'row'], value: 'rrowbob1' },
    ]);
    expect(removeCd('cevi0001')).toEqual([
      { op: 'del', path: ['cds', 'cevi0001'] },
    ]);
    expect(setTimelinePull('p1')).toEqual([
      { op: 'set', path: ['timeline', 'pullId'], value: 'p1' },
    ]);
    expect(setTimelinePull(null)).toEqual([
      { op: 'set', path: ['timeline', 'pullId'], value: null },
    ]);
  });
  it('moveCd clamps, rounds and handles the phase fields', () => {
    expect(moveCd('cevi0001', 12.34)).toEqual([
      { op: 'set', path: ['cds', 'cevi0001', 't'], value: 12.3 },
    ]);
    expect(moveCd('cevi0001', -5)[0]).toMatchObject({ value: 0 });
    expect(moveCd('cevi0001', 5000)[0]).toMatchObject({ value: 1800 });
    expect(moveCd('cevi0001', NaN)[0]).toMatchObject({ value: 0 });
    expect(moveCd('cevi0001', Infinity)[0]).toMatchObject({ value: 0 });
    expect(moveCd('cevi0001', 5, { ph: 1, pt: NaN })[2]).toMatchObject({
      value: 0,
    });
    expect(moveCd('cevi0001', 100, { ph: 2, pt: 10 })).toEqual([
      { op: 'set', path: ['cds', 'cevi0001', 't'], value: 100 },
      { op: 'set', path: ['cds', 'cevi0001', 'ph'], value: 2 },
      { op: 'set', path: ['cds', 'cevi0001', 'pt'], value: 10 },
    ]);
    expect(moveCd('cevi0001', 100, null).map((o) => o.op)).toEqual([
      'set',
      'del',
      'del',
    ]);
  });
  it('removeRow deletes the cooldowns first, then the row, in batches of at most 200', () => {
    const cds: Record<string, PlanCd> = {
      cbob00001: { ...cd, row: 'rrowbob1' },
    };
    for (let i = 0; i < 450; i += 1)
      cds[`cevi${String(i).padStart(5, '0')}`] = cd;
    const batches = removeRow({ cds }, 'rrowevi1');
    expect(batches.map((b) => b.length)).toEqual([200, 200, 51]);
    const flat = batches.flat();
    expect(flat).toHaveLength(451);
    expect(flat[450]).toEqual({ op: 'del', path: ['rows', 'rrowevi1'] });
    expect(
      flat
        .slice(0, 450)
        .every(
          (o) =>
            o.op === 'del' &&
            o.path[0] === 'cds' &&
            o.path[1].startsWith('cevi'),
        ),
    ).toBe(true);
    expect(removeRow({ cds: {} }, 'rrowevi1')).toEqual([
      [{ op: 'del', path: ['rows', 'rrowevi1'] }],
    ]);
  });
  it('splitOps keeps order and the limit', () => {
    const ops: CollabOp[] = Array.from({ length: 401 }, (_, i) => ({
      op: 'inc',
      path: ['rows', 'rrowevi1', 'order'],
      by: i,
    }));
    const parts = splitOps(ops);
    expect(parts.map((p) => p.length)).toEqual([200, 200, 1]);
    expect(parts.flat()).toEqual(ops);
    expect(splitOps([])).toEqual([]);
  });
});

describe('bossNameOf (N8)', () => {
  const list = [
    { encounterId: 3182, difficultyId: 15, encounterName: "Belo'ren" },
    { encounterId: 3176, difficultyId: 16, encounterName: 'Boss 3176' },
    { encounterId: 3176, difficultyId: 15, encounterName: 'Lightblinded' },
  ];
  test('this difficulty, else any, else Boss <id>', () => {
    expect(bossNameOf(list, 3182, 15)).toBe("Belo'ren");
    // A Mythic plan for a boss only pulled on Heroic.
    expect(bossNameOf(list, 3182, 16)).toBe("Belo'ren");
    // The server's placeholder doesn't hide a real name on another difficulty.
    expect(bossNameOf(list, 3176, 16)).toBe('Lightblinded');
    expect(bossNameOf(list, 9999, 16)).toBe('Boss 9999');
    // The list still loading.
    expect(bossNameOf(null, 3182, 16)).toBe('Boss 3182');
  });
});
