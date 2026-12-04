import { applyOps as applyAll, inverseOps } from '../../../renderer/plans/sync';
import type { PlanData } from '../../../renderer/plans/model';
import type { RosterData, SetupData } from '../../../renderer/roster/model';
import {
  addBossOps,
  addWeeks,
  allLocked,
  bossesIn,
  bossStats,
  carryOps,
  charAllOps,
  charOps,
  clearSeatsOps,
  lockCompOps,
  pinOps,
  playedCharId,
  removeBossOps,
  seatOf,
  startOps,
  statsOf,
  targetsFor,
  toggleBossOps,
  toggleCellOps,
  togglePlayerOps,
  unlockAllOps,
  warningsOf,
  weekChoices,
} from '../../../renderer/roster/setups/setupModel';
import {
  planLinkChange,
  planLinkEmpty,
  planLinkOps,
} from '../../../renderer/roster/setups/planLink';
import { startCandidates } from '../../../renderer/roster/setups/StartSetup';

const team = (): RosterData => ({
  v: 1,
  players: {
    pa: { name: 'Ann', role: 'tank', discordId: null, note: '', order: 0 },
    pb: { name: 'Bo', role: 'healer', discordId: null, note: '', order: 1 },
    pc: { name: 'Cy', role: 'ranged', discordId: null, note: '', order: 2 },
    pd: { name: 'Di', role: 'melee', discordId: null, note: '', order: 3 },
  },
  chars: {
    ha: {
      player: 'pa',
      name: 'Ann',
      realm: 'R',
      class: 'WARRIOR',
      spec: 73,
      status: 'main',
    },
    hb: {
      player: 'pb',
      name: 'Bo',
      realm: 'R',
      class: 'PRIEST',
      spec: 256,
      status: 'main',
    },
    hc: {
      player: 'pc',
      name: 'Cy',
      realm: 'R',
      class: 'MAGE',
      spec: 63,
      status: 'main',
    },
    hcalt: {
      player: 'pc',
      name: 'Cyalt',
      realm: 'R',
      class: 'SHAMAN',
      spec: 264,
      status: 'alt',
    },
    hd: {
      player: 'pd',
      name: 'Di',
      realm: 'R',
      class: 'ROGUE',
      spec: 260,
      status: 'main',
    },
    hdold: {
      player: 'pd',
      name: 'Diold',
      realm: 'R',
      class: 'ROGUE',
      spec: 261,
      status: 'inactive',
    },
  },
  settings: {},
});

const setup = (): SetupData => ({
  v: 1,
  bosses: {
    '100': { name: 'One', order: 1, off: false },
    '101': { name: 'Two', order: 2, off: false },
    '102': { name: 'Off', order: 3, off: true },
  },
  seats: {},
});

const apply = (s: SetupData, ops: ReturnType<typeof toggleCellOps>) =>
  applyAll(s, ops);

describe('seat ops', () => {
  it('toggles a cell in and back out, removing the empty seat', () => {
    let s = setup();
    s = apply(s, toggleCellOps(s, '100', 'pa'));
    expect(s.seats['100'].pa).toEqual({ in: true, char: null, lock: null });
    s = apply(s, toggleCellOps(s, '100', 'pa'));
    expect(s.seats['100'].pa).toBeUndefined();
  });

  it('a click on a pinned cell drops the pin', () => {
    let s = setup();
    s = apply(s, pinOps(s, '100', 'pa', 'in'));
    expect(s.seats['100'].pa).toEqual({ in: true, char: null, lock: 'in' });
    s = apply(s, toggleCellOps(s, '100', 'pa'));
    expect(s.seats['100'].pa).toBeUndefined();
    s = apply(s, pinOps(s, '100', 'pa', 'out'));
    expect(s.seats['100'].pa).toEqual({ in: false, char: null, lock: 'out' });
    s = apply(s, pinOps(s, '100', 'pa', null));
    expect(s.seats['100'].pa).toBeUndefined();
  });

  it('a player name toggles every live boss and skips pinned and off ones', () => {
    let s = setup();
    s = apply(s, pinOps(s, '101', 'pa', 'out'));
    s = apply(s, togglePlayerOps(s, 'pa'));
    expect(s.seats['100'].pa.in).toBe(true);
    expect(s.seats['101'].pa.in).toBe(false);
    expect(s.seats['102']?.pa).toBeUndefined();
    // On every free boss now: the next click takes them out.
    s = apply(s, togglePlayerOps(s, 'pa'));
    expect(s.seats['100']?.pa).toBeUndefined();
  });

  it('the area under a boss seats everyone, then clears everyone', () => {
    const t = team();
    let s = setup();
    s = apply(s, toggleBossOps(t, s, '100'));
    expect(Object.values(s.seats['100']).every((x) => x.in)).toBe(true);
    expect(Object.keys(s.seats['100'])).toHaveLength(4);
    s = apply(s, toggleBossOps(t, s, '100'));
    expect(Object.keys(s.seats['100'] ?? {})).toHaveLength(0);
  });

  it('chooses the character per boss and for every boss', () => {
    const t = team();
    let s = setup();
    s = apply(s, toggleCellOps(s, '100', 'pc'));
    s = apply(s, charOps(s, '100', 'pc', 'hcalt'));
    expect(playedCharId(t, 'pc', s.seats['100'].pc)).toBe('hcalt');
    s = apply(s, charAllOps(s, 'pc', 'hcalt'));
    expect(s.seats['101'].pc).toEqual({ in: false, char: 'hcalt', lock: null });
    s = apply(s, charAllOps(s, 'pc', null));
    expect(s.seats['101']?.pc).toBeUndefined();
  });

  it('falls back to the main when the chosen character is gone or inactive', () => {
    const t = team();
    expect(playedCharId(t, 'pd', { in: true, char: 'hdold', lock: null })).toBe(
      'hd',
    );
    expect(playedCharId(t, 'pd', { in: true, char: 'hnone', lock: null })).toBe(
      'hd',
    );
    expect(playedCharId(t, 'pd', { in: true, char: 'ha', lock: null })).toBe(
      'hd',
    );
  });
});

describe('lock comp', () => {
  it('pins seated players in and everyone else out on every live boss', () => {
    const t = team();
    let s = setup();
    s = apply(s, toggleCellOps(s, '100', 'pa'));
    s = apply(s, lockCompOps(t, s));
    expect(s.seats['100'].pa.lock).toBe('in');
    expect(s.seats['100'].pb).toEqual({ in: false, char: null, lock: 'out' });
    expect(s.seats['101'].pa).toEqual({ in: false, char: null, lock: 'out' });
    expect(s.seats['102']).toBeUndefined();
    expect(allLocked(t, s)).toBe(true);
    s = apply(s, unlockAllOps(s));
    expect(allLocked(t, s)).toBe(false);
    expect(s.seats['100'].pa).toEqual({ in: true, char: null, lock: null });
    expect(s.seats['100'].pb).toBeUndefined();
  });
});

describe('column stats and warnings', () => {
  it('counts roles, buffs and item level of the seated characters', () => {
    const t = team();
    let s = setup();
    ['pa', 'pb', 'pc', 'pd'].forEach((pid) => {
      s = apply(s, toggleCellOps(s, '100', pid));
    });
    const stats = bossStats(
      t,
      s,
      '100',
      (cid) => ({ ha: 700, hb: 710, hc: 720 })[cid as 'ha'] ?? null,
    );
    expect(stats).toMatchObject({
      seated: 4,
      tanks: 1,
      healers: 1,
      melee: 1,
      ranged: 1,
      lust: true,
    });
    expect(stats.ilvl).toBe(710);
    expect(stats.covered.map((b) => b.id)).toEqual(
      expect.arrayContaining(['int', 'stamina', 'ap']),
    );
    s = apply(s, charOps(s, '100', 'pc', 'hcalt'));
    expect(bossStats(t, s, '100').healers).toBe(2);
  });

  it('lists the problems of a column', () => {
    const w = warningsOf(
      statsOf([{ class: 'MAGE', role: 'ranged' }]),
      targetsFor(16),
    );
    expect(w).toEqual(
      expect.arrayContaining([
        '19 short of 20',
        '0 tanks (wanted 2)',
        '0 healers (wanted 3-5)',
        'No battle rez',
      ]),
    );
    expect(w.some((x) => x.startsWith('Missing raid buffs'))).toBe(true);
    expect(warningsOf(statsOf([]), targetsFor(16))).toEqual([
      'Nobody is seated yet',
    ]);
  });

  it('counts bosses in this week, not the ones that are off', () => {
    let s = setup();
    s = apply(s, togglePlayerOps(s, 'pa'));
    expect(bossesIn(s, 'pa')).toEqual({ in: 2, of: 2 });
  });
});

describe('seats missing char or lock', () => {
  it('reads absent fields as none', () => {
    const s = {
      v: 1,
      bosses: {},
      seats: { '1': { pa: { in: true } } },
    } as unknown as SetupData;
    expect(seatOf(s, '1', 'pa')).toEqual({ in: true, char: null, lock: null });
  });
});

describe('starting a week', () => {
  const bosses = [
    { encounterId: 3000, name: 'Alpha' },
    { encounterId: 3001, name: 'Beta' },
  ];
  it('seats every main on every boss when the team fits the raid', () => {
    const s = applyAll(
      { v: 1, bosses: {}, seats: {} } as SetupData,
      startOps(team(), bosses, 20),
    );
    expect(Object.keys(s.bosses)).toEqual(['3000', '3001']);
    expect(Object.keys(s.seats['3000'])).toHaveLength(4);
    expect(s.seats['3001'].pa).toEqual({ in: true, char: null, lock: null });
  });
  it('writes one whole seat map per boss, and undoing leaves no empty map', () => {
    const before = { v: 1, bosses: {}, seats: {} } as SetupData;
    const ops = startOps(team(), bosses, 20);
    const seatOps = ops.filter((o) => o.path[0] === 'seats');
    expect(seatOps.map((o) => o.path)).toEqual([
      ['seats', '3000'],
      ['seats', '3001'],
    ]);
    const undone = applyAll(applyAll(before, ops), inverseOps(before, ops));
    expect(undone).toEqual(before);
  });
  it('seats nobody when there are more mains than seats', () => {
    const s = applyAll(
      { v: 1, bosses: {}, seats: {} } as SetupData,
      startOps(team(), bosses, 3),
    );
    expect(Object.keys(s.bosses)).toHaveLength(2);
    expect(s.seats).toEqual({});
  });
  it('offers each boss once, by encounter id, at the difficulty', () => {
    const mk = (encounterId: number, difficultyId: number) => ({
      encounterId,
      encounterName: `B${encounterId}`,
      difficultyId,
      pulls: 1,
      kills: 0,
      lastPullAt: 1,
      hasTimeline: false,
    });
    expect(
      startCandidates([mk(5, 16), mk(2, 16), mk(5, 16), mk(1, 15)], 16).map(
        (b) => b.encounterId,
      ),
    ).toEqual([2, 5]);
  });
});

describe('carrying a week forward', () => {
  it('copies bosses and seats without pins, for players still on the team', () => {
    const t = team();
    const from: SetupData = {
      v: 1,
      bosses: { '100': { name: 'One', order: 1, off: true } },
      seats: {
        '100': {
          pa: { in: true, char: null, lock: 'in' },
          pgone: { in: true, char: null, lock: null },
          pc: { in: true, char: 'hcalt', lock: null },
          pd: { in: false, char: 'hd', lock: 'out' },
        },
      },
    };
    const to: SetupData = {
      v: 1,
      bosses: { '999': { name: 'Old', order: 1, off: false } },
      seats: { '999': { pb: { in: true, char: null, lock: null } } },
    };
    const next = applyAll(to, carryOps(t, from, to));
    expect(Object.keys(next.bosses)).toEqual(['100']);
    expect(next.bosses['100'].off).toBe(false);
    expect(next.seats['999']).toBeUndefined();
    expect(next.seats['100'].pa).toEqual({ in: true, char: null, lock: null });
    expect(next.seats['100'].pgone).toBeUndefined();
    expect(next.seats['100'].pc.char).toBe('hcalt');
  });
  it('carries whole seat maps, and undoing restores the old week exactly', () => {
    const t = team();
    const from: SetupData = {
      v: 1,
      bosses: {
        '100': { name: 'One', order: 1, off: false },
        '101': { name: 'Two', order: 2, off: false },
      },
      seats: { '100': { pa: { in: true, char: null, lock: null } } },
    };
    const to: SetupData = {
      v: 1,
      bosses: { '999': { name: 'Old', order: 1, off: false } },
      seats: { '999': { pb: { in: true, char: null, lock: null } } },
    };
    const ops = carryOps(t, from, to);
    expect(ops.filter((o) => o.op === 'set' && o.path[0] === 'seats')).toEqual([
      {
        op: 'set',
        path: ['seats', '100'],
        value: { pa: { in: true, char: null, lock: null } },
      },
    ]);
    expect(applyAll(applyAll(to, ops), inverseOps(to, ops))).toEqual(to);
  });
});

describe('bosses and weeks', () => {
  it('adds, removes and clears', () => {
    let s = setup();
    s = apply(s, toggleCellOps(s, '100', 'pa'));
    s = apply(s, addBossOps(s, 103, 'Four'));
    expect(s.bosses['103']).toEqual({ name: 'Four', order: 4, off: false });
    s = apply(s, removeBossOps('100'));
    expect(s.bosses['100']).toBeUndefined();
    expect(s.seats['100']).toBeUndefined();
    s = apply(s, toggleCellOps(s, '101', 'pa'));
    s = apply(s, clearSeatsOps(s));
    expect(s.seats).toEqual({});
  });
  it('moves weeks and lists the choices newest first', () => {
    expect(addWeeks('2026-12-01', 1)).toBe('2026-12-08');
    expect(addWeeks('2026-12-01', -2)).toBe('2026-11-17');
    const c = weekChoices('2026-12-01');
    expect(c[0]).toBe('2026-12-29');
    expect(c).toContain('2026-12-01');
    expect(c).toHaveLength(17);
  });
});

describe('the planner link', () => {
  const plan = (): Pick<PlanData, 'rows'> => ({
    rows: {
      r1: {
        name: 'Ann',
        realm: 'R',
        class: 'WARRIOR',
        spec: '73',
        order: 1,
        inactive: true,
      },
      r2: {
        name: 'Bo',
        realm: 'R',
        class: 'PRIEST',
        spec: '256',
        order: 2,
        inactive: false,
      },
      r3: {
        name: 'Stranger',
        realm: 'X',
        class: 'MAGE',
        spec: '63',
        order: 3,
        inactive: false,
      },
    },
  });
  it('adds, activates and deactivates from the seats', () => {
    const t = team();
    const s: SetupData = {
      v: 1,
      bosses: { '100': { name: 'One', order: 1, off: false } },
      seats: {
        '100': {
          pa: { in: true, char: null, lock: null },
          pc: { in: true, char: 'hcalt', lock: null },
        },
      },
    };
    const change = planLinkChange(t, s, 100, plan());
    expect(change.activate).toEqual(['r1']);
    expect(change.deactivate).toEqual(['r2']);
    expect(change.add.map((a) => a.name)).toEqual(['Cyalt']);
    expect(change.seated).toBe(2);
    expect(change.offTeam).toBe(1); // Stranger is not on the team
    expect(planLinkEmpty(change)).toBe(false);
    const ops = planLinkOps(plan(), change);
    expect(ops).toHaveLength(3);
    const next = applyAll(plan() as PlanData, ops);
    expect(next.rows.r1.inactive).toBe(false);
    expect(next.rows.r2.inactive).toBe(true);
    expect(next.rows.r3.inactive).toBe(false);
    expect(Object.values(next.rows).some((r) => r.name === 'Cyalt')).toBe(true);
  });
  it('keeps a seated raider active when a same-name alt on another realm is out', () => {
    const t = team();
    t.chars.xa = { ...t.chars.ha, player: 'pb', realm: 'Other', status: 'alt' };
    const s: SetupData = {
      v: 1,
      bosses: { '100': { name: 'One', order: 1, off: false } },
      seats: { '100': { pa: { in: true, char: null, lock: null } } },
    };
    const rows: Pick<PlanData, 'rows'> = {
      rows: {
        r1: {
          name: 'Ann',
          realm: '',
          class: 'WARRIOR',
          spec: '73',
          order: 1,
          inactive: false,
        },
      },
    };
    const change = planLinkChange(t, s, 100, rows);
    expect(change.deactivate).toEqual([]);
    expect(change.activate).toEqual([]);
  });
  it('deactivates rows of inactive team characters instead of counting them off-team', () => {
    const t = team();
    t.chars.hd = { ...t.chars.hd, status: 'inactive' };
    const s: SetupData = {
      v: 1,
      bosses: { '100': { name: 'One', order: 1, off: false } },
      seats: {},
    };
    const rows: Pick<PlanData, 'rows'> = {
      rows: {
        r1: {
          name: t.chars.hd.name,
          realm: t.chars.hd.realm,
          class: 'ROGUE',
          spec: '259',
          order: 1,
          inactive: false,
        },
      },
    };
    const change = planLinkChange(t, s, 100, rows);
    expect(change.deactivate).toEqual(['r1']);
    expect(change.offTeam).toBe(0);
  });
  it('is empty when the plan already matches', () => {
    const t = team();
    const s: SetupData = {
      v: 1,
      bosses: { '100': { name: 'One', order: 1, off: false } },
      seats: {},
    };
    const p: Pick<PlanData, 'rows'> = { rows: {} };
    expect(planLinkEmpty(planLinkChange(t, s, 100, p))).toBe(true);
  });
});
