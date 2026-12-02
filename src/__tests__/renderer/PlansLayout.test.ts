import {
  anchoredCast,
  castNumber,
  castWindows,
  clock,
  groupedRows,
  onCooldownIds,
  phaseAt,
  phaseFieldsFor,
  timerOf,
} from '../../renderer/plans/layout';
import { spellsFor, planSpell } from '../../renderer/plans/spells';
import type { PlanData, PlanRow } from '../../renderer/plans/model';

const row = (name: string, spec: string, order = 1): PlanRow => ({
  name,
  realm: "Zul'jin",
  class: '',
  spec,
  order,
  inactive: false,
});

const plan = (cds: PlanData['cds']): PlanData => ({
  v: 1,
  timeline: { pullId: null },
  rows: { rshaman01: row('Puzzlebox', '264') },
  cds,
  notes: {},
});

describe('groupedRows', () => {
  it('groups tanks, healers and DPS, each by order then name', () => {
    const groups = groupedRows({
      rows: {
        r1aaaaaa: row('Zed', '62', 2),
        r2aaaaaa: row('Tanky', '66', 1),
        r3aaaaaa: row('Amy', '62', 2),
        r4aaaaaa: row('Puzzlebox', '264', 1),
        r5aaaaaa: row('Nospec', '', 1),
      },
    });
    expect(groups.map((g) => g.group)).toEqual(['tank', 'healer', 'dps']);
    expect(groups[2].rows.map((r) => r.row.name)).toEqual([
      'Nospec',
      'Amy',
      'Zed',
    ]);
  });
});

describe('phases', () => {
  const phases = [
    { n: 1, t: 0, label: 'P1' },
    { n: 2, t: 120, label: 'P2' },
  ];
  it('finds the phase and the time into it', () => {
    expect(phaseAt(phases, 30)).toEqual({ ph: 1, pt: 30 });
    expect(phaseAt(phases, 140.04)).toEqual({ ph: 2, pt: 20 });
    expect(phaseAt([], 50)).toEqual({ ph: 1, pt: 50 });
  });
  it('keeps ph/pt only with real phases, and times from the phase then', () => {
    expect(
      phaseFieldsFor({ phases: [{ n: 1, t: 0, label: '' }] }, 30),
    ).toBeNull();
    expect(phaseFieldsFor({ phases }, 130)).toEqual({ ph: 2, pt: 10 });
    expect(timerOf({}, { phases })).toBe('phase');
    expect(timerOf({}, null)).toBe('pull');
    expect(timerOf({ timer: 'pull' }, { phases })).toBe('pull');
  });
});

describe('castWindows', () => {
  it('marks a cast placed while still recharging', () => {
    const p = plan({
      ca000001: { row: 'rshaman01', spellId: 108280, t: 10 },
      ca000002: { row: 'rshaman01', spellId: 108280, t: 100 },
      ca000003: { row: 'rshaman01', spellId: 108280, t: 300 },
    });
    const w = castWindows(p, 'rshaman01', 108280);
    expect(w.map((x) => x.onCooldown)).toEqual([false, true, false]);
    expect(w[1].readyFrom).toBe(190);
    expect(w[0].activeEnd).toBe(10 + planSpell(108280)!.duration);
    expect([...onCooldownIds(p)]).toEqual(['ca000002']);
  });
});

describe('boss casts', () => {
  const timeline = {
    casts: [
      { t: 5, spellId: 1, kind: 'cast' as const, npcId: 1 },
      { t: 9, spellId: 2, kind: 'cast' as const, npcId: 1 },
      { t: 30, spellId: 1, kind: 'cast' as const, npcId: 1 },
    ],
  };
  it('numbers casts of a spell and finds an anchor', () => {
    expect(castNumber(timeline, 2)).toBe(2);
    expect(anchoredCast(timeline, { spellId: 1, n: 2 })?.t).toBe(30);
    expect(anchoredCast(timeline, { spellId: 1, n: 3 })).toBeNull();
  });
});

describe('spells', () => {
  it('lists a spec its own spells, and every class spell for an unknown spec', () => {
    expect(spellsFor('SHAMAN', 264).map((s) => s.spellId)).toContain(108280);
    expect(spellsFor('SHAMAN', 262).map((s) => s.spellId)).not.toContain(
      108280,
    );
    expect(spellsFor('SHAMAN', 0).map((s) => s.spellId)).toContain(108280);
  });
  it('formats clock times', () => {
    expect(clock(110)).toBe('1:50');
    expect(clock(59.6)).toBe('1:00');
  });
});
