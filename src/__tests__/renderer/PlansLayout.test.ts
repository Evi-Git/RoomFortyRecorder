import {
  anchoredCast,
  castNumber,
  castWindows,
  clock,
  groupedRows,
  onCooldownIds,
  onTimeline,
  phaseAt,
  phaseOf,
  placedAt,
  phaseFieldsFor,
  timerOf,
  timerPin,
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
  it('places phase-timed casts from their phase start on this timeline', () => {
    const early = [
      { n: 1, t: 0, label: 'P1' },
      { n: 2, t: 105.5, label: 'P2' },
    ];
    // placed on the old reference at P2 + 20 (140 s), phase 2 now 14.5 s earlier
    const cd = { t: 140, ph: 2, pt: 20 };
    expect(placedAt(cd, { phases })).toBe(140);
    expect(placedAt(cd, { phases: early })).toBe(125.5);
    // "From pull" stays put
    expect(placedAt({ ...cd, timer: 'pull' as const }, { phases: early })).toBe(
      140,
    );
    // no stored phase, no phases, or a phase this timeline lacks: t
    expect(placedAt({ t: 140 }, { phases: early })).toBe(140);
    expect(placedAt(cd, null)).toBe(140);
    expect(placedAt({ t: 300, ph: 3, pt: 10 }, { phases: early })).toBe(300);
    // clamped to the plan's limits
    expect(placedAt({ t: 1790, ph: 2, pt: 1790 }, { phases: early })).toBe(
      1800,
    );
  });
  it('shows the stored phase of phase-timed items, as the export does', () => {
    const three = [
      { n: 1, t: 0, label: 'P1' },
      { n: 2, t: 100, label: 'P2' },
      { n: 3, t: 180, label: 'P3' },
    ];
    // P2 + 1:40 on a kill whose P2 lasts 80 s: placed in P3, still P2 + 1:40
    const cd = { t: 200, ph: 2, pt: 100 };
    expect(phaseOf(cd, { phases: three })).toEqual({ ph: 2, pt: 100 });
    // a phase this timeline lacks: still the stored one
    expect(phaseOf({ t: 300, ph: 3, pt: 10 }, { phases })).toEqual({
      ph: 3,
      pt: 10,
    });
    // pull-timed or nothing stored: the phase its time falls in
    expect(
      phaseOf({ ...cd, timer: 'pull' as const }, { phases: three }),
    ).toEqual({ ph: 3, pt: 20 });
    expect(phaseOf({ t: 130 }, { phases })).toEqual({ ph: 2, pt: 10 });
    expect(phaseOf(cd, null)).toBeNull();
  });
  it('pins only what changes when the timer switches', () => {
    const early = [
      { n: 1, t: 0, label: 'P1' },
      { n: 2, t: 105.5, label: 'P2' },
    ];
    const cd = { t: 140, ph: 2, pt: 20 };
    // same effective timer: nothing (the same button, Default vs its mode)
    expect(timerPin(cd, 'phase', { phases })).toBeNull();
    expect(
      timerPin({ ...cd, timer: 'phase' as const }, undefined, { phases }),
    ).toBeNull();
    expect(timerPin({ t: 40 }, 'pull', null)).toBeNull();
    // to pull: the placed time, ph/pt kept
    expect(timerPin(cd, 'pull', { phases: early })).toEqual({ t: 125.5 });
    expect(timerPin(cd, 'pull', { phases })).toEqual({});
    // to phase: the phase its time falls in, only if different
    const pull = { ...cd, timer: 'pull' as const };
    expect(timerPin(pull, undefined, { phases })).toEqual({});
    expect(timerPin(pull, 'phase', { phases: early })).toEqual({
      ph: 2,
      pt: 34.5,
    });
  });
  it('lays a plan on a timeline, keeping objects that do not move', () => {
    const early = [
      { n: 1, t: 0, label: 'P1' },
      { n: 2, t: 110, label: 'P2' },
    ];
    const p = {
      cds: {
        a: { row: 'r1', spellId: 1, t: 30, ph: 1, pt: 30 },
        b: { row: 'r1', spellId: 2, t: 140, ph: 2, pt: 20 },
      },
      notes: { n: { t: 125, text: 'x', ph: 2, pt: 5 } },
    };
    expect(onTimeline(p, { phases })).toBe(p);
    expect(onTimeline(p, null)).toBe(p);
    const moved = onTimeline(p, { phases: early });
    expect(moved.cds.a).toBe(p.cds.a);
    expect(moved.cds.b.t).toBe(130);
    expect(moved.cds.b.pt).toBe(20);
    expect(moved.notes.n.t).toBe(115);
    expect(p.cds.b.t).toBe(140);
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
