import type { RosterPlayer } from '../../renderer/plans/api';
import { glowCells, toggleGlow } from '../../renderer/plans/glowModel';
import type { PlanRow } from '../../renderer/plans/model';

const row = (name: string, spec: string, over: Partial<PlanRow> = {}) =>
  ({
    name,
    realm: "Zul'jin",
    class: '',
    spec,
    order: 1,
    inactive: false,
    ...over,
  }) as PlanRow;

const seen = (name: string, realm = '') =>
  ({
    name,
    realm,
    class: 'MAGE',
    specId: 64,
    pulls: 1,
    lastSeenAt: 0,
    member: null,
  }) as RosterPlayer;

const rows = {
  r1: row('Aldra', '257'),
  r2: row('Borin', '73'),
  r3: row('Cyra', '64', { inactive: true }),
};

const cellsOf = (groups: ReturnType<typeof glowCells>) =>
  groups.flatMap((g) => g.cells);
const cell = (groups: ReturnType<typeof glowCells>, name: string) =>
  cellsOf(groups).find((c) => c.name === name)!;

describe('raid frame glow grid', () => {
  it('groups the raid by role, then recent raiders, then names nobody has', () => {
    const groups = glowCells(
      rows,
      [seen('Aldra', "Zul'jin"), seen('Dunk', 'Area 52')],
      { c1: ['Stranger-Area52', 'Dunk-Area52'] },
    );
    expect(groups.map((g) => [g.label, g.cells.map((c) => c.name)])).toEqual([
      ['Tanks', ['Borin-Zuljin']],
      ['Healers', ['Aldra-Zuljin']],
      ['DPS', ['Cyra-Zuljin']],
      ['Also in recent pulls', ['Dunk-Area52']],
      ['Not in this raid', ['Stranger-Area52']],
    ]);
    expect(cell(groups, 'Cyra-Zuljin').absent).toBe(true);
    expect(cell(groups, 'Borin-Zuljin').label).toBe('Borin');
    expect(cell(groups, 'Stranger-Area52').on).toBe('all');
    expect(glowCells({}, [], {})).toEqual([]);
  });

  it('all, some and none over several lines', () => {
    const groups = glowCells(rows, [], {
      c1: ['aldra-zuljin', 'Borin'],
      c2: ['Aldra'],
    });
    expect(cell(groups, 'Aldra-Zuljin').on).toBe('all');
    expect(cell(groups, 'Borin-Zuljin').on).toBe('some');
    expect(cell(groups, 'Cyra-Zuljin').on).toBe('none');
    // Realm-less and other cases are them: nobody is left over.
    expect(groups.some((g) => g.key === 'gone')).toBe(false);
  });

  it('a click adds to every line, the next one removes from every line', () => {
    let lists: Record<string, string[]> = { c1: ['Borin'], c2: [], c3: ['X'] };
    const click = () => {
      const c = cell(glowCells(rows, [], lists), 'Borin-Zuljin');
      const { next } = toggleGlow(lists, c.name, c.stored);
      lists = { ...lists, ...next };
      return next;
    };
    // c1 already has them (realm-less): only the others change.
    expect(click()).toEqual({
      c2: ['Borin-Zuljin'],
      c3: ['X', 'Borin-Zuljin'],
    });
    expect(click()).toEqual({ c1: [], c2: [], c3: ['X'] });
  });

  it('a name nobody has is one cell, however it is written', () => {
    const groups = glowCells(rows, [], { c1: ['Stranger'], c2: ['stranger'] });
    const gone = groups.find((g) => g.key === 'gone')!;
    expect(gone.cells.map((c) => [c.name, c.on, c.stored])).toEqual([
      ['Stranger', 'all', ['Stranger', 'stranger']],
    ]);
  });

  it('a full line is left alone and counted', () => {
    const ten = Array.from({ length: 10 }, (_, i) => `P${i}`);
    expect(toggleGlow({ c1: ten, c2: [] }, 'Aldra')).toEqual({
      next: { c2: ['Aldra'] },
      full: 1,
    });
    expect(toggleGlow({ c1: ten, c2: ['Aldra'] }, 'Aldra')).toEqual({
      next: {},
      full: 1,
    });
    // A full line that has them lets them go.
    expect(toggleGlow({ c1: ten }, 'P3').next.c1).toHaveLength(9);
  });

  it('two raiders with one name keep their realms', () => {
    const two = {
      r1: row('Aldra', '257'),
      r2: row('Aldra', '73', { realm: 'Area 52' }),
    };
    const groups = glowCells(two, [], { c1: ['Aldra-Area52', 'Aldra'] });
    expect(cellsOf(groups).map((c) => [c.label, c.on])).toEqual([
      ['Aldra-Area52', 'all'],
      ['Aldra-Zuljin', 'none'],
      // Which of the two a bare name means isn't known.
      ['Aldra', 'all'],
    ]);
  });
});
