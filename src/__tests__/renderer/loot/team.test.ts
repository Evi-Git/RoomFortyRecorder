import { deriveMyLoot } from '../../../renderer/home/myLoot';
import type { LootTable, SimRecord } from '../../../renderer/loot/model';
import {
  buildBossRaiderMatrix,
  formatAgeShort,
} from '../../../renderer/loot/team/derive';
import type { LootOverview } from '../../../renderer/loot/team/types';
import {
  EMPTY_ROSTER,
  RosterData,
  SetupData,
} from '../../../renderer/roster/model';
import {
  bossTotalSimGain,
  seatBossSimGain,
} from '../../../renderer/roster/setups/simGain';

const table: LootTable = {
  season: { id: 'smid2', label: 'Season 2', startAt: 0, raids: [1320] },
  raids: [
    {
      id: 1320,
      name: 'Synthetic Vault',
      bosses: [
        {
          journalId: 5001,
          encounterId: 6001,
          name: 'First Warden',
          items: [
            {
              id: 900001,
              name: 'Synthetic Idol',
              quality: 'EPIC',
              slot: 'TRINKET',
              icon: null,
              itemClass: 4,
              subclass: 0,
              mainStats: [],
            },
            {
              id: 900002,
              name: 'Warden Ring',
              quality: 'EPIC',
              slot: 'FINGER',
              icon: null,
              itemClass: 4,
              subclass: 0,
              mainStats: [],
            },
          ],
        },
        {
          journalId: 5002,
          encounterId: 6002,
          name: 'Second Sentinel',
          items: [
            {
              id: 900003,
              name: 'Sentinel Blade',
              quality: 'EPIC',
              slot: 'WEAPON',
              icon: null,
              itemClass: 2,
              subclass: 7,
              mainStats: ['str'],
            },
            {
              id: 900004,
              name: 'Sentinel Helm',
              quality: 'EPIC',
              slot: 'HEAD',
              icon: null,
              itemClass: 4,
              subclass: 4,
              mainStats: ['str'],
            },
          ],
        },
      ],
    },
  ],
  pending: 0,
  builtAt: 0,
};

const sim = (over: Partial<SimRecord> = {}): SimRecord => ({
  cid: 'halice01',
  key: 'raid-myth.66.st',
  content: 'raid-myth',
  specId: 66,
  targets: 'st',
  source: 'raidbots',
  reportId: 'SynthRb01',
  rawDifficulty: 'raid-voidforged-myth',
  season: 'smid2',
  simmedAt: 1791000000000,
  importedAt: 1791000000000,
  by: '1',
  byName: 'Alice',
  metric: 'dps',
  baseline: 100000,
  fightStyle: 'Patchwerk',
  fightLength: 300,
  enemyCount: 1,
  charIlvl: 334.3,
  stage: 2,
  items: {
    '900001': {
      journalEncounterId: 5001,
      encounterId: 6001,
      instanceId: 1320,
      slot: 'trinket1',
      ilvl: 341,
      gain: 1500,
      pct: 1.5,
    },
    '900002': {
      journalEncounterId: 5001,
      encounterId: null, // matches via journalId in table
      instanceId: 1320,
      slot: 'finger1',
      ilvl: 341,
      gain: 700,
      pct: 0.7,
    },
    '900003': {
      journalEncounterId: 5002,
      encounterId: 6002,
      instanceId: 1320,
      slot: 'main_hand',
      ilvl: 341,
      gain: 2100,
      pct: 2.1,
    },
    '900004': {
      journalEncounterId: 5002,
      encounterId: 6002,
      instanceId: 1320,
      slot: 'head',
      ilvl: 341,
      gain: 900,
      pct: 0.9,
    },
    // Negative gain must NOT be summed into Setups chips.
    '900009': {
      journalEncounterId: 5001,
      encounterId: 6001,
      instanceId: 1320,
      slot: 'neck',
      ilvl: 341,
      gain: -500,
      pct: -0.5,
    },
  },
  warnings: [],
  ...over,
});

const team: RosterData = {
  ...EMPTY_ROSTER,
  players: {
    palice01: {
      name: 'Alice',
      role: 'tank',
      discordId: '10',
      note: '',
      order: 1,
    },
    pbob0001: {
      name: 'Bob',
      role: 'healer',
      discordId: '20',
      note: '',
      order: 2,
    },
  },
  chars: {
    halice01: {
      player: 'palice01',
      name: 'Aegispal',
      realm: 'Area 52',
      class: 'PALADIN',
      spec: 66,
      status: 'main',
    },
    hbob0001: {
      player: 'pbob0001',
      name: 'Lumenpriest',
      realm: 'Area 52',
      class: 'PRIEST',
      spec: 257,
      status: 'main',
    },
  },
};

describe('Wave 5 Team, Setups chips & Home My loot helpers', () => {
  it('seatBossSimGain sums positive pct for setup difficulty, main spec, ST and ignores negatives', () => {
    const simsByCid = {
      halice01: { 'raid-myth.66.st': sim() },
      hbob0001: {
        'raid-myth.257.st': sim({
          cid: 'hbob0001',
          key: 'raid-myth.257.st',
          specId: 257,
          metric: 'hps',
          items: {
            '900001': {
              journalEncounterId: 5001,
              encounterId: 6001,
              instanceId: 1320,
              slot: 'trinket1',
              ilvl: 341,
              gain: 2000,
              pct: 0.6,
            },
          },
        }),
      },
    };

    const gAlice = seatBossSimGain(
      simsByCid,
      'halice01',
      66,
      16,
      '6001',
      table,
    );
    expect(gAlice?.totalPct).toBe(2.2); // 1.5 + 0.7 (ignores -0.5)
    expect(gAlice?.items.map((i) => i.name)).toEqual([
      'Synthetic Idol',
      'Warden Ring',
    ]);

    // Normal difficulty (14) has no tracked content -> null.
    expect(
      seatBossSimGain(simsByCid, 'halice01', 66, 14, '6001', table),
    ).toBeNull();

    // Boss total sums only seated players.
    const setup: SetupData = {
      v: 1,
      bosses: { '6001': { name: 'First Warden', order: 1, off: false } },
      seats: {
        '6001': {
          palice01: { in: true, char: null, lock: null },
          pbob0001: { in: false, char: null, lock: null },
        },
      },
    };
    expect(bossTotalSimGain(setup, team, '6001', 16, simsByCid, table)).toBe(
      2.2,
    );
    setup.seats['6001'].pbob0001 = { in: true, char: null, lock: null };
    expect(bossTotalSimGain(setup, team, '6001', 16, simsByCid, table)).toBe(
      2.8,
    );
  });

  it('buildBossRaiderMatrix summarizes BiS/Major counts, hideObtained and best pct per boss', () => {
    const overview: LootOverview = {
      season: table.season,
      builtAt: 1792000000000,
      players: [
        {
          pid: 'palice01',
          name: 'Alice',
          role: 'tank',
          order: 1,
          chars: [
            {
              cid: 'halice01',
              name: 'Aegispal',
              realm: 'Area 52',
              class: 'PALADIN',
              spec: 66,
              status: 'main',
              simAge: {
                'raid-myth': 1791000000000,
                'raid-heroic': null,
                mplus: null,
              },
              rankedCount: 2,
              gotCount: 1,
              lootCount: 1,
              lootByKind: { bis: 1 },
              bonusCount: 0,
              personalCount: 0,
              want: { '5001': 'mythic' },
            },
          ],
        },
      ],
      bosses: [
        {
          raidId: 1320,
          raidName: 'Synthetic Vault',
          journalId: 5001,
          encounterId: 6001,
          name: 'First Warden',
          items: [
            {
              id: 900001,
              name: 'Synthetic Idol',
              slot: 'TRINKET',
              quality: 'EPIC',
              icon: null,
              entries: [
                {
                  pid: 'palice01',
                  playerName: 'Alice',
                  cid: 'halice01',
                  charName: 'Aegispal',
                  class: 'PALADIN',
                  spec: 66,
                  rank: 1,
                  note: '',
                  wishSpec: null,
                  got: false,
                  gotAt: null,
                  gains: {
                    'raid-myth': { gain: 1500, pct: 1.5, ilvl: 341 },
                    'raid-heroic': null,
                  },
                },
              ],
            },
            {
              id: 900002,
              name: 'Warden Ring',
              slot: 'FINGER',
              quality: 'EPIC',
              icon: null,
              entries: [
                {
                  pid: 'palice01',
                  playerName: 'Alice',
                  cid: 'halice01',
                  charName: 'Aegispal',
                  class: 'PALADIN',
                  spec: 66,
                  rank: 2,
                  note: '',
                  wishSpec: null,
                  got: true,
                  gotAt: 1791500000000,
                  gains: {
                    'raid-myth': { gain: 2000, pct: 2.0, ilvl: 341 },
                    'raid-heroic': null,
                  },
                },
              ],
            },
          ],
        },
      ],
    };

    const hidden = buildBossRaiderMatrix(overview, 'raid-myth', true);
    expect(hidden[0].cells[5001].bisCount).toBe(1);
    expect(hidden[0].cells[5001].majorCount).toBe(0);
    expect(hidden[0].cells[5001].bestPct).toBe(1.5);
    expect(hidden[0].cells[5001].want).toBe('mythic');

    const shown = buildBossRaiderMatrix(overview, 'raid-myth', false);
    expect(shown[0].cells[5001].majorCount).toBe(1);
    expect(shown[0].cells[5001].bestPct).toBe(2.0);
    expect(formatAgeShort(1000, 1000 + 3600000 * 72)).toBe('3d');

    // C6: rank 5 ("Do not want") must not advertise a bestPct on the matrix cell.
    overview.bosses[0].items.push({
      id: 900003,
      name: 'Passed Trinket',
      slot: 'TRINKET',
      quality: 'EPIC',
      icon: null,
      entries: [
        {
          pid: 'palice01',
          playerName: 'Alice',
          cid: 'halice01',
          charName: 'Aegispal',
          class: 'PALADIN',
          spec: 66,
          rank: 5,
          note: '',
          wishSpec: null,
          got: false,
          gotAt: null,
          gains: {
            'raid-myth': { gain: 5000, pct: 5.0, ilvl: 341 },
            'raid-heroic': null,
          },
        },
      ],
    });
    const afterPass = buildBossRaiderMatrix(overview, 'raid-myth', true);
    expect(afterPass[0].cells[5001].bestPct).toBe(1.5);
    expect(
      afterPass[0].cells[5001].items.some((i) => i.name === 'Passed Trinket'),
    ).toBe(false);
  });

  it('deriveMyLoot returns sim ages and top 3 upgrades sorted by pct desc, without silent off-spec fallback', () => {
    const summary = deriveMyLoot({
      cids: ['halice01'],
      team,
      simsByCid: { halice01: { 'raid-myth.66.st': sim() } },
      table,
      nextDifficultyId: 16,
    });
    expect(summary.charName).toBe('Aegispal');
    expect(summary.simAges['raid-myth']).toBe(1791000000000);
    expect(summary.simAges.mplus).toBeNull();
    expect(summary.topUpgrades.map((u) => [u.itemName, u.pct])).toEqual([
      ['Sentinel Blade', 2.1],
      ['Synthetic Idol', 1.5],
      ['Sentinel Helm', 0.9],
    ]);

    // C3: an off-spec ST sim alone must not be silently shown as main-spec upgrades.
    const offSpecOnly = deriveMyLoot({
      cids: ['halice01'],
      team,
      simsByCid: {
        halice01: {
          'raid-myth.70.st': sim({ key: 'raid-myth.70.st', specId: 70 }),
        },
      },
      table,
      nextDifficultyId: 16,
    });
    expect(offSpecOnly.topUpgrades).toEqual([]);
  });
});
