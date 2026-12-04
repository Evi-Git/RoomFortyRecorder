import {
  ago,
  attentionFlags,
  filterRows,
  freshness,
  gearTone,
  groupRows,
  joinReport,
  mplusTier,
  parseFilters,
  raidBosses,
  refreshAvailability,
  sortRows,
  sourceNotes,
  DEFAULT_FILTERS,
  STALE_MS,
} from '../../../renderer/roster/report/derive';
import {
  ENCHANTS,
  RAID,
  SUMMARY,
} from '../../../renderer/roster/report/columns';
import type {
  CharacterReport,
  RosterData,
  RosterReport,
} from '../../../renderer/roster/model';

const NOW = 1_800_000_000_000;
const H = 3600_000;

const team: RosterData = {
  v: 1,
  players: {
    pa: { name: 'Ann', role: 'tank', discordId: null, note: '', order: 1 },
    pb: { name: 'Bo', role: 'ranged', discordId: null, note: '', order: 2 },
  },
  chars: {
    h1: {
      player: 'pa',
      name: 'Tanky',
      realm: "Zul'jin",
      class: 'WARRIOR',
      spec: 73,
      status: 'main',
    },
    h2: {
      player: 'pa',
      name: 'Altpal',
      realm: 'Draenor',
      class: 'PALADIN',
      spec: 65,
      status: 'alt',
    },
    h3: {
      player: 'pb',
      name: 'Mage',
      realm: 'Draenor',
      class: 'MAGE',
      spec: 64,
      status: 'main',
    },
    h4: {
      player: 'pb',
      name: 'Gone',
      realm: 'Draenor',
      class: 'ROGUE',
      spec: 261,
      status: 'inactive',
    },
  },
  settings: { gearFloor: 700 },
};

const rep = (over: Partial<CharacterReport>): CharacterReport => ({
  key: 'x',
  name: 'x',
  realm: '',
  class: '',
  specId: 0,
  ilvl: 710,
  gear: [],
  tier: 4,
  missing: { enchants: [], sockets: 0 },
  mplus: null,
  raid: null,
  week: [],
  vault: { raid: 0, dungeons: 0 },
  lastLogin: null,
  sources: { armory: NOW - H, raiderio: NOW - H, log: null },
  errors: [],
  ...over,
});

const fullReport = (characters: CharacterReport[]): RosterReport => ({
  updatedAt: NOW - H,
  refreshing: false,
  nextRefreshAt: null,
  sources: { armory: 'ok', raiderio: 'ok' },
  characters,
});

describe('joinReport', () => {
  it('skips inactive, joins by character key, keeps characters without a row', () => {
    const rows = joinReport(
      team,
      fullReport([rep({ key: 'tanky-zuljin', ilvl: 715 })]),
    );
    expect(rows.map((r) => r.name)).toEqual(['Tanky', 'Altpal', 'Mage']);
    expect(rows[0].report?.ilvl).toBe(715);
    expect(rows[1].report).toBeNull();
    expect(rows[0].role).toBe('tank');
    expect(rows[1].role).toBe('healer'); // the alt's spec decides
  });
  it('works with no report at all', () => {
    expect(joinReport(team, null).every((r) => r.report === null)).toBe(true);
  });
});

describe('filters', () => {
  const rows = joinReport(team, null);
  it('mains / alts / both', () => {
    expect(
      filterRows(rows, { ...DEFAULT_FILTERS, status: 'main' }),
    ).toHaveLength(2);
    expect(
      filterRows(rows, { ...DEFAULT_FILTERS, status: 'alt' }).map(
        (r) => r.name,
      ),
    ).toEqual(['Altpal']);
  });
  it('roles and member focus', () => {
    expect(
      filterRows(rows, { ...DEFAULT_FILTERS, roles: ['healer'] }).map(
        (r) => r.name,
      ),
    ).toEqual(['Altpal']);
    expect(
      filterRows(rows, { ...DEFAULT_FILTERS, member: 'pb' }).map((r) => r.name),
    ).toEqual(['Mage']);
  });
  it('parseFilters repairs junk', () => {
    expect(parseFilters(null)).toEqual(DEFAULT_FILTERS);
    expect(
      parseFilters({ status: 'x', roles: [], group: 'armor', difficulty: 15 }),
    ).toEqual({
      ...DEFAULT_FILTERS,
      group: 'armor',
      difficulty: 15,
    });
    expect(parseFilters({ roles: ['healer', 'bogus'] }).roles).toEqual([
      'healer',
    ]);
  });
});

describe('sorting and grouping', () => {
  it('sorts with missing values last in both directions, stable', () => {
    const items = [{ v: 3 }, { v: null }, { v: 9 }, { v: 3 }];
    const get = (x: { v: number | null }) => x.v;
    expect(sortRows(items, get, 'desc').map(get)).toEqual([9, 3, 3, null]);
    expect(sortRows(items, get, 'asc').map(get)).toEqual([3, 3, 9, null]);
  });
  it('groups by role, armor and class with counts and averages', () => {
    const rows = joinReport(
      team,
      fullReport([
        rep({ key: 'tanky-zuljin', ilvl: 720 }),
        rep({ key: 'mage-draenor', ilvl: 700 }),
      ]),
    );
    const byRole = groupRows(rows, 'role');
    expect(byRole.map((s) => [s.label, s.rows.length])).toEqual([
      ['Tanks', 1],
      ['Healers', 1],
      ['Ranged', 1],
    ]);
    expect(byRole[0].avgIlvl).toBe(720);
    expect(byRole[1].avgIlvl).toBeNull();
    expect(groupRows(rows, 'armor').map((s) => s.label)).toEqual([
      'Plate',
      'Cloth',
    ]);
    expect(groupRows(rows, 'class').map((s) => s.label)).toEqual([
      'Mage',
      'Paladin',
      'Warrior',
    ]);
    expect(groupRows(rows, 'none')).toHaveLength(1);
  });
});

describe('needs attention', () => {
  const row = (r: CharacterReport | null) => ({
    ...joinReport(team, null)[0],
    report: r,
  });
  const opts = { gearFloor: 700, now: NOW };
  const ids = (r: CharacterReport | null) =>
    attentionFlags(row(r), opts).map((f) => f.id);

  it('no row or no source answered = No data yet only', () => {
    expect(ids(null)).toEqual(['nodata']);
    expect(
      ids(rep({ sources: { armory: null, raiderio: null, log: null } })),
    ).toEqual(['nodata']);
  });
  it('flags under floor, enchants, sockets, tier, stale, not found', () => {
    const gear = [
      {
        slot: 'HEAD',
        itemId: 1,
        ilvl: 700,
        name: 'a',
        quality: 'EPIC',
        track: null,
        enchant: null,
        enchantable: true,
        sockets: 1,
        gems: 0,
        tier: false,
      },
    ] as CharacterReport['gear'];
    const all = ids(
      rep({
        ilvl: 690,
        gear,
        tier: 1,
        missing: { enchants: ['HEAD'], sockets: 1 },
        sources: { armory: NOW - STALE_MS - H, raiderio: null, log: null },
        errors: ['Not found on the armory'],
      }),
    );
    expect(all).toEqual([
      'notfound',
      'under',
      'enchants',
      'sockets',
      'tier',
      'stale',
    ]);
  });
  it('tier thresholds', () => {
    const gear = [{ slot: 'HEAD' }] as unknown as CharacterReport['gear'];
    const label = (tier: number) =>
      attentionFlags(row(rep({ gear, tier })), opts).find(
        (f) => f.id === 'tier',
      )?.label;
    expect(label(1)).toBe('No tier bonus');
    expect(label(3)).toBe('No 4-piece bonus');
    expect(label(4)).toBeUndefined();
    // unknown tier (gear from logs only): never flagged
    expect(
      attentionFlags(row(rep({ gear, tier: null })), opts).some(
        (f) => f.id === 'tier',
      ),
    ).toBe(false);
  });
  it('clean character has no flags', () => {
    expect(ids(rep({}))).toEqual([]);
  });
});

describe('time and misc', () => {
  it('ago and freshness', () => {
    expect(ago(NOW - 30_000, NOW)).toBe('just now');
    expect(ago(NOW - 42 * 60_000, NOW)).toBe('42 min ago');
    expect(ago(NOW - 5 * H, NOW)).toBe('5 h ago');
    expect(ago(NOW - 72 * H, NOW)).toBe('3 days ago');
    expect(freshness(null, NOW).tone).toBe('never');
    expect(freshness(NOW - 2 * H, NOW).tone).toBe('fresh');
    expect(freshness(NOW - 30 * H, NOW).tone).toBe('aging');
    expect(freshness(NOW - 72 * H, NOW).tone).toBe('stale');
  });
  it('gear tone shows a forgotten slot', () => {
    expect(gearTone(284, 285)).toBe('ok');
    expect(gearTone(279, 285)).toBe('low');
    expect(gearTone(274, 285)).toBe('bad');
    expect(gearTone(250, 285)).toBe('worst');
    expect(gearTone(null, 285)).toBe('empty');
    expect(gearTone(250, null)).toBe('ok');
  });
  it('mplus tiers', () => {
    expect([0, 500, 1500, 2000, 2800].map(mplusTier)).toEqual([0, 1, 2, 3, 4]);
  });
  it('raid bosses are the week kills on a difficulty, by encounter id', () => {
    const rows = joinReport(
      team,
      fullReport([
        rep({
          key: 'tanky-zuljin',
          week: [
            { encounterId: 20, name: 'B', difficultyId: 16 },
            { encounterId: 10, name: 'A', difficultyId: 16 },
            { encounterId: 5, name: 'H', difficultyId: 15 },
          ],
        }),
      ]),
    );
    expect(raidBosses(rows, 16).map((b) => b.name)).toEqual(['A', 'B']);
    expect(raidBosses(rows, 15).map((b) => b.name)).toEqual(['H']);
  });
  it('source notes and refresh availability', () => {
    const r = {
      ...fullReport([]),
      sources: { armory: 'off', raiderio: 'error' },
    } as RosterReport;
    expect(sourceNotes(r)).toEqual([
      "Armory data is off: add Blizzard API keys to the guild server's .env.",
      "Raider.io didn't answer; showing older data.",
    ]);
    expect(
      refreshAvailability({ ...r, nextRefreshAt: NOW + 3 * 60_000 }, NOW),
    ).toEqual({
      disabled: true,
      reason: 'You can refresh again in 3 min.',
    });
    expect(refreshAvailability({ ...r, refreshing: true }, NOW).disabled).toBe(
      true,
    );
    expect(refreshAvailability(r, NOW).disabled).toBe(false);
  });
});

describe('column sorts', () => {
  const ctx = {
    gearFloor: null,
    now: NOW,
    difficulty: 16,
    rows: [],
    canRefresh: true,
    refreshing: null,
    reportRefreshing: false,
    onRefreshOne: () => {},
  };
  const rowOf = (over: Partial<CharacterReport>) =>
    joinReport(team, fullReport([rep({ key: 'tanky-zuljin', ...over })]))[0];
  const sortOf = (cols: ReturnType<typeof ENCHANTS>, key: string) =>
    cols.find((c) => c.key === key)!.sort!;

  it('sorts empty gear as missing, not as zero enchants', () => {
    const noGear = rowOf({ gear: [] });
    expect(sortOf(ENCHANTS(ctx), 'enchants')(noGear)).toBeNull();
    expect(sortOf(SUMMARY(ctx), 'enchants')(noGear)).toBeNull();
    expect(sortOf(SUMMARY(ctx), 'sockets')(noGear)).toBeNull();
  });
  it('sorts raid progress by mythic, then heroic, then normal', () => {
    const prog = (mythic: number, heroic: number, normal: number) =>
      sortOf(
        RAID(ctx),
        'progress',
      )(
        rowOf({ raid: { summary: '', normal, heroic, mythic, total: 8 } }),
      ) as number;
    expect(prog(1, 0, 0)).toBeGreaterThan(prog(0, 8, 8));
    expect(prog(0, 5, 0)).toBeGreaterThan(prog(0, 4, 8));
    expect(prog(0, 5, 6)).toBeGreaterThan(prog(0, 5, 5));
  });
});
