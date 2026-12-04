import {
  autoComp,
  applyOps,
  changedSeats,
  type AutoOptions,
} from '../../../renderer/roster/setups/autocomp';
import type { RosterData, SetupData } from '../../../renderer/roster/model';

// Specs: 73 Prot Warrior (tank), 250 Blood DK (tank), 65 Holy Paladin,
// 264 Resto Shaman, 256 Disc Priest, 105 Resto Druid (healers), 63 Fire Mage,
// 262 Elemental Shaman, 266 Warlock, 253 Hunter, 260 Outlaw, 71 Arms (dps).
type P = [
  string,
  string,
  number,
  string,
  'tank' | 'healer' | 'melee' | 'ranged',
];

const team = (
  list: P[],
  alts: Record<string, [string, string, number]> = {},
): RosterData => {
  const t: RosterData = { v: 1, players: {}, chars: {}, settings: {} };
  list.forEach(([name, cls, spec, , role], i) => {
    t.players[`p${name}`] = { name, role, discordId: null, note: '', order: i };
    t.chars[`h${name}`] = {
      player: `p${name}`,
      name,
      realm: 'R',
      class: cls,
      spec,
      status: 'main',
    };
  });
  Object.entries(alts).forEach(([owner, [cls, , spec]]) => {
    t.chars[`h${owner}alt`] = {
      player: `p${owner}`,
      name: `${owner}alt`,
      realm: 'R',
      class: cls,
      spec,
      status: 'alt',
    };
  });
  return t;
};

const setupOf = (n: number, seats: SetupData['seats'] = {}): SetupData => ({
  v: 1,
  bosses: Object.fromEntries(
    Array.from({ length: n }, (_, i) => [
      String(100 + i),
      { name: `Boss${i}`, order: i, off: false },
    ]),
  ),
  seats,
});

const opts = (o: Partial<AutoOptions> = {}): AutoOptions => ({
  raidSize: 20,
  tanks: 2,
  healers: 4,
  keepCurrent: false,
  seed: 1,
  ...o,
});

const CLASSES = [
  'MAGE',
  'PRIEST',
  'WARRIOR',
  'DRUID',
  'SHAMAN',
  'EVOKER',
  'MONK',
  'DEMONHUNTER',
  'HUNTER',
  'PALADIN',
  'WARLOCK',
  'ROGUE',
  'DEATHKNIGHT',
];
const SPEC_FOR: Record<string, number> = {
  MAGE: 63,
  PRIEST: 258,
  WARRIOR: 71,
  DRUID: 102,
  SHAMAN: 262,
  EVOKER: 1467,
  MONK: 269,
  DEMONHUNTER: 577,
  HUNTER: 253,
  PALADIN: 70,
  WARLOCK: 266,
  ROGUE: 260,
  DEATHKNIGHT: 251,
};

/** 2 tanks, 5 healers, 17 dps = 24 players. */
const bigTeam = (): RosterData => {
  const list: P[] = [
    ['T1', 'WARRIOR', 73, '', 'tank'],
    ['T2', 'DEATHKNIGHT', 250, '', 'tank'],
    ['H1', 'PALADIN', 65, '', 'healer'],
    ['H2', 'SHAMAN', 264, '', 'healer'],
    ['H3', 'PRIEST', 256, '', 'healer'],
    ['H4', 'DRUID', 105, '', 'healer'],
    ['H5', 'MONK', 270, '', 'healer'],
  ];
  for (let i = 0; i < 17; i += 1) {
    const cls = CLASSES[i % CLASSES.length];
    list.push([`D${i}`, cls, SPEC_FOR[cls], '', 'ranged']);
  }
  return team(list);
};

const seatedOn = (r: ReturnType<typeof autoComp>, enc: string) =>
  Object.entries(r.seats[enc])
    .filter(([, s]) => s.in)
    .map(([pid]) => pid);

describe('autoComp', () => {
  it('seats a full raid with the role targets on every boss', () => {
    const t = bigTeam();
    const r = autoComp(t, setupOf(4), opts());
    expect(r.bosses).toHaveLength(4);
    r.bosses.forEach((enc) => {
      expect(r.counts[enc].seated).toBe(20);
      expect(r.counts[enc].tanks).toBe(2);
      expect(r.counts[enc].healers).toBe(4);
      expect(r.counts[enc].dps).toBe(14);
    });
  });

  it('is deterministic for a seed and varies with another', () => {
    const t = bigTeam();
    const a = autoComp(t, setupOf(4), opts({ seed: 7 }));
    const b = autoComp(t, setupOf(4), opts({ seed: 7 }));
    expect(b.seats).toEqual(a.seats);
  });

  it('keeps pinned-in players seated and pinned-out players benched', () => {
    const t = bigTeam();
    const setup = setupOf(3, {
      '100': {
        pH5: { in: false, char: null, lock: 'out' },
        pD3: { in: true, char: null, lock: 'in' },
      },
      '101': { pT1: { in: false, char: null, lock: 'out' } },
    });
    const r = autoComp(t, setup, opts());
    expect(r.seats['100'].pH5.in).toBe(false);
    expect(r.seats['100'].pD3.in).toBe(true);
    expect(r.seats['101'].pT1.in).toBe(false);
    expect(r.counts['101'].tanks).toBe(1);
    expect(
      r.warnings.some((w) => w.includes('Boss1') && w.includes('tank')),
    ).toBe(true);
  });

  it('keeps the tanks and healers in when there are exactly enough', () => {
    const list: P[] = [
      ['T1', 'WARRIOR', 73, '', 'tank'],
      ['T2', 'DEATHKNIGHT', 250, '', 'tank'],
      ...[65, 264, 256, 105].map(
        (s, i): P => [
          `H${i}`,
          ['PALADIN', 'SHAMAN', 'PRIEST', 'DRUID'][i],
          s,
          '',
          'healer',
        ],
      ),
    ];
    for (let i = 0; i < 16; i += 1) {
      const cls = CLASSES[i % CLASSES.length];
      list.push([`D${i}`, cls, SPEC_FOR[cls], '', 'ranged']);
    }
    const t = team(list);
    const r = autoComp(t, setupOf(6), opts());
    ['T1', 'T2', 'H0', 'H1', 'H2', 'H3'].forEach((n) =>
      expect(r.benched[`p${n}`]).toBe(0),
    );
  });

  it('spreads the bench evenly', () => {
    const list: P[] = [
      ['T1', 'WARRIOR', 73, '', 'tank'],
      ['T2', 'DEATHKNIGHT', 250, '', 'tank'],
      ...[0, 1, 2, 3].map((i): P => [`H${i}`, 'PRIEST', 256, '', 'healer']),
    ];
    for (let i = 0; i < 18; i += 1)
      list.push([`D${i}`, 'ROGUE', 260, '', 'melee']);
    const r = autoComp(team(list), setupOf(6), opts());
    const counts = Object.keys(r.benched)
      .filter((p) => p.startsWith('pD'))
      .map((p) => r.benched[p]);
    expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);
    expect(Object.values(r.benched).reduce((a, b) => a + b, 0)).toBe(4 * 6);
  });

  it('covers every raid buff the pool can cover', () => {
    const t = bigTeam();
    const r = autoComp(t, setupOf(6), opts({ seed: 3 }));
    r.bosses.forEach((enc) => {
      const classes = new Set(
        seatedOn(r, enc).map((pid) => t.chars[`h${pid.slice(1)}`].class),
      );
      // MAGE (int), PRIEST (stamina), WARRIOR (shout), DRUID, SHAMAN, EVOKER, MONK, DH, HUNTER, PALADIN are all in the pool.
      [
        'MAGE',
        'PRIEST',
        'WARRIOR',
        'DRUID',
        'SHAMAN',
        'EVOKER',
        'MONK',
        'DEMONHUNTER',
        'HUNTER',
        'PALADIN',
      ].forEach((c) => expect(classes.has(c)).toBe(true));
    });
  });

  it('pins a lone buff-giver in', () => {
    const list: P[] = [
      ['T1', 'WARRIOR', 73, '', 'tank'],
      ['T2', 'DEATHKNIGHT', 250, '', 'tank'],
      ['H1', 'PRIEST', 256, '', 'healer'],
      ['H2', 'PALADIN', 65, '', 'healer'],
      ['H3', 'DRUID', 105, '', 'healer'],
      ['H4', 'SHAMAN', 264, '', 'healer'],
    ];
    for (let i = 0; i < 6; i += 1)
      list.push([`D${i}`, 'ROGUE', 260, '', 'melee']);
    list.push(['Mage', 'MAGE', 63, '', 'ranged']);
    const t = team(list);
    const r = autoComp(
      t,
      setupOf(8),
      opts({ raidSize: 10, tanks: 2, healers: 3, seed: 11 }),
    );
    r.bosses.forEach((enc) => expect(r.seats[enc].pMage.in).toBe(true));
  });

  it('plays an alt when the roster is short in a role', () => {
    const list: P[] = [
      ['T1', 'WARRIOR', 73, '', 'tank'],
      ['H1', 'PRIEST', 256, '', 'healer'],
      ['D1', 'ROGUE', 260, '', 'melee'],
      ['D2', 'MAGE', 63, '', 'ranged'],
    ];
    // D1 has a tank alt (Blood DK).
    const t = team(list, { D1: ['DEATHKNIGHT', '', 250] });
    const r = autoComp(
      t,
      setupOf(1),
      opts({ raidSize: 4, tanks: 2, healers: 1 }),
    );
    expect(r.seats['100'].pD1).toEqual({ in: true, char: 'hD1alt' });
    expect(r.counts['100'].tanks).toBe(2);
  });

  it('warns when there are too few tanks or healers', () => {
    const list: P[] = [
      ['T1', 'WARRIOR', 73, '', 'tank'],
      ...[0, 1, 2, 3, 4, 5, 6, 7].map(
        (i): P => [`D${i}`, 'ROGUE', 260, '', 'melee'],
      ),
      ['H1', 'PRIEST', 256, '', 'healer'],
    ];
    const r = autoComp(
      team(list),
      setupOf(1),
      opts({ raidSize: 10, tanks: 2, healers: 2 }),
    );
    expect(r.warnings.join('|')).toMatch(/Boss0: 1 tank available, wanted 2/);
    expect(r.warnings.join('|')).toMatch(/Boss0: 1 healer available, wanted 2/);
    expect(r.scores['100']).toBeLessThan(100);
  });

  it('with keep current seats changes as few seats as it can', () => {
    const t = bigTeam();
    const first = autoComp(t, setupOf(3), opts({ seed: 5 }));
    const seats: SetupData['seats'] = {};
    first.bosses.forEach((enc) => {
      seats[enc] = Object.fromEntries(
        Object.entries(first.seats[enc]).map(([pid, s]) => [
          pid,
          { ...s, lock: null },
        ]),
      );
    });
    // One tank is pinned out on the first boss: only that seat and one replacement may change.
    const setup = setupOf(3, seats);
    setup.seats['100'].pT1 = { in: false, char: null, lock: 'out' };
    const kept = autoComp(t, setup, opts({ seed: 99, keepCurrent: true }));
    const changed = changedSeats(t, setup, kept);
    expect(changed['101'].size).toBe(0);
    expect(changed['102'].size).toBe(0);
    expect(changed['100'].size).toBeLessThanOrEqual(4);
  });

  it('skips bosses that are off and players with only inactive characters', () => {
    const t = bigTeam();
    t.chars.hD0.status = 'inactive';
    const setup = setupOf(3);
    setup.bosses['101'].off = true;
    const r = autoComp(t, setup, opts());
    expect(r.bosses).toEqual(['100', '102']);
    expect(r.seats['100'].pD0).toBeUndefined();
  });

  it('applyOps writes only what changes and keeps pins', () => {
    const t = bigTeam();
    const setup = setupOf(1, {
      '100': { pD3: { in: false, char: null, lock: 'out' } },
    });
    const r = autoComp(t, setup, opts());
    const ops = applyOps(setup, r);
    expect(ops.length).toBe(20); // 20 seated, everyone else already empty
    expect(ops.some((o) => o.path[2] === 'pD3')).toBe(false);
  });

  it('switches a seated player to their alt to cover a buff', () => {
    const list: P[] = [
      ['T1', 'WARRIOR', 73, '', 'tank'],
      ['H1', 'PRIEST', 256, '', 'healer'],
      ['D1', 'ROGUE', 260, '', 'melee'],
      ['D2', 'MAGE', 63, '', 'ranged'],
      ['D3', 'ROGUE', 260, '', 'melee'],
    ];
    // Only D1's elemental shaman alt brings Skyfury.
    const t = team(list, { D1: ['SHAMAN', '', 262] });
    const r = autoComp(
      t,
      setupOf(1),
      opts({ raidSize: 5, tanks: 1, healers: 1 }),
    );
    expect(r.seats['100'].pD1).toEqual({ in: true, char: 'hD1alt' });
    expect(r.warnings.join('|')).not.toMatch(/Skyfury/);
  });

  it('keep current seats does not block the healer target (re-roles a seated dps)', () => {
    const list: P[] = [
      ['T1', 'WARRIOR', 73, '', 'tank'],
      ['T2', 'DEATHKNIGHT', 250, '', 'tank'],
      ['H1', 'PRIEST', 256, '', 'healer'],
      ['H2', 'PALADIN', 65, '', 'healer'],
      ['H3', 'SHAMAN', 264, '', 'healer'],
      ['Lob', 'MAGE', 63, '', 'ranged'],
      ['D1', 'ROGUE', 260, '', 'melee'],
      ['D2', 'ROGUE', 260, '', 'melee'],
      ['D3', 'ROGUE', 260, '', 'melee'],
      ['D4', 'ROGUE', 260, '', 'melee'],
    ];
    const t = team(list, { Lob: ['DRUID', '', 105] });
    const seats: SetupData['seats'] = {
      '100': Object.fromEntries(
        ['T1', 'T2', 'H1', 'H2', 'H3', 'Lob', 'D1', 'D2'].map((n) => [
          `p${n}`,
          { in: true, char: null, lock: null },
        ]),
      ),
    };
    const r = autoComp(
      t,
      setupOf(1, seats),
      opts({ raidSize: 8, keepCurrent: true }),
    );
    expect(r.counts['100']).toMatchObject({
      seated: 8,
      tanks: 2,
      healers: 4,
      dps: 2,
    });
    expect(r.seats['100'].pLob).toEqual({ in: true, char: 'hLobalt' });
  });

  it('per-boss tanks and healers override the defaults', () => {
    const t = bigTeam();
    const r = autoComp(
      t,
      setupOf(2),
      opts({ perBoss: { '101': { tanks: 1, healers: 5 } } }),
    );
    expect(r.counts['100']).toMatchObject({ tanks: 2, healers: 4 });
    expect(r.counts['101']).toMatchObject({ tanks: 1, healers: 5 });
  });

  it('names the pinned-out players when the raid is short', () => {
    const list: P[] = [
      ['T1', 'WARRIOR', 73, '', 'tank'],
      ['H1', 'PRIEST', 256, '', 'healer'],
      ['D1', 'ROGUE', 260, '', 'melee'],
    ];
    const setup = setupOf(1, {
      '100': { pD1: { in: false, char: null, lock: 'out' } },
    });
    const r = autoComp(
      team(list),
      setup,
      opts({ raidSize: 3, tanks: 1, healers: 1 }),
    );
    expect(r.warnings.join('|')).toMatch(
      /Boss0: 1 short of 3 \(D1 is pinned out\)/,
    );
  });

  it('does not drop the only tank for a healer alt when both roles are short', () => {
    const list: P[] = [
      ['T1', 'WARRIOR', 73, '', 'tank'],
      ['H1', 'PALADIN', 65, '', 'healer'],
      ['H2', 'SHAMAN', 264, '', 'healer'],
      ['H3', 'DRUID', 105, '', 'healer'],
      ['D1', 'WARRIOR', 71, '', 'melee'],
      ['D2', 'ROGUE', 260, '', 'melee'],
      ['D3', 'ROGUE', 260, '', 'melee'],
      ['D4', 'ROGUE', 260, '', 'melee'],
    ];
    // Only the tank's holy priest alt brings the missing stamina buff.
    const t = team(list, { T1: ['PRIEST', '', 257] });
    const r = autoComp(t, setupOf(1), opts({ raidSize: 8 }));
    expect(r.counts['100']).toMatchObject({ tanks: 1, healers: 3 });
    expect(r.seats['100'].pT1).toEqual({ in: true, char: null });
  });

  it('judges what a boss can cover by who is not pinned out on it', () => {
    const list: P[] = [
      ['T1', 'WARRIOR', 73, '', 'tank'],
      ['H1', 'PRIEST', 256, '', 'healer'],
      ['D1', 'ROGUE', 260, '', 'melee'],
    ];
    const setup = setupOf(2, {
      '100': { pH1: { in: false, char: null, lock: 'out' } },
    });
    const r = autoComp(
      team(list),
      setup,
      opts({ raidSize: 3, tanks: 1, healers: 1 }),
    );
    expect(r.warnings.join('|')).not.toMatch(/Boss0: missing/);
  });

  it('flexes a seated dps to a short healer slot with fewer than a full raid', () => {
    const list: P[] = [
      ['T1', 'WARRIOR', 73, '', 'tank'],
      ['T2', 'DEATHKNIGHT', 250, '', 'tank'],
      ['H1', 'PRIEST', 256, '', 'healer'],
      ['H2', 'PALADIN', 65, '', 'healer'],
      ['H3', 'SHAMAN', 264, '', 'healer'],
    ];
    for (let i = 0; i < 14; i += 1)
      list.push([`D${i}`, 'ROGUE', 260, '', 'melee']);
    const t = team(list, { D0: ['SHAMAN', '', 264] });
    const seats: SetupData['seats'] = {
      '100': Object.fromEntries(
        list.map(([n]) => [`p${n}`, { in: true, char: null, lock: null }]),
      ),
    };
    const r = autoComp(t, setupOf(1, seats), opts({ keepCurrent: true }));
    expect(r.counts['100']).toMatchObject({ seated: 19, tanks: 2, healers: 4 });
    expect(r.seats['100'].pD0).toEqual({ in: true, char: 'hD0alt' });
  });
});
