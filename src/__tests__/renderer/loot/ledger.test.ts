import {
  difficultyLabel,
  filterLedgerRows,
  groupByBoss,
  groupByPlayer,
  isCouncilKind,
} from '../../../renderer/loot/ledger/derive';
import type { LedgerRow } from '../../../renderer/loot/model';
import { EMPTY_ROSTER, RosterData } from '../../../renderer/roster/model';

const row = (over: Partial<LedgerRow> = {}): LedgerRow => ({
  id: '1793158514-1',
  at: 1793158514000,
  season: 'smid2',
  cid: 'halice01',
  name: 'Aegispal',
  realm: 'Area52',
  itemId: 900001,
  itemName: 'Synthetic Idol',
  ilvl: null,
  encounterId: 6001,
  bossName: 'First Warden',
  instance: 'Synthetic Vault-Mythic',
  difficultyId: 16,
  response: 'Absolute BIS',
  responseId: '1',
  kind: 'bis',
  source: 'rclc',
  by: '1',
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
  },
};

describe('Loot ledger derive helpers', () => {
  it('separates council kinds from bonus, personal and other', () => {
    expect(isCouncilKind('bis')).toBe(true);
    expect(isCouncilKind('upgrade')).toBe(true);
    expect(isCouncilKind('tier')).toBe(true);
    expect(isCouncilKind('catalyst')).toBe(true);
    expect(isCouncilKind('bonus')).toBe(false);
    expect(isCouncilKind('personal')).toBe(false);
    expect(isCouncilKind('other')).toBe(false);
  });

  it('formats difficulty labels including null (outdoor)', () => {
    expect(difficultyLabel(16)).toBe('Mythic');
    expect(difficultyLabel(15)).toBe('Heroic');
    expect(difficultyLabel(14)).toBe('Normal');
    expect(difficultyLabel(17)).toBe('LFR');
    expect(difficultyLabel(null)).toBe('—');
  });

  it('filters by kind, council-only, difficulty and search query', () => {
    const rows = [
      row({
        id: '1',
        kind: 'bis',
        difficultyId: 16,
        itemName: 'Alpha Trinket',
      }),
      row({
        id: '2',
        kind: 'bonus',
        difficultyId: null,
        itemName: 'Beta Ring',
      }),
      row({ id: '3', kind: 'tier', difficultyId: 15, itemName: 'Gamma Helm' }),
    ];
    expect(
      filterLedgerRows(rows, {
        search: '',
        kind: 'council',
        difficulty: 'all',
      }).map((r) => r.id),
    ).toEqual(['1', '3']);
    expect(
      filterLedgerRows(rows, {
        search: 'beta',
        kind: 'all',
        difficulty: 'all',
      }).map((r) => r.id),
    ).toEqual(['2']);
    expect(
      filterLedgerRows(rows, { search: '', kind: 'all', difficulty: 15 }).map(
        (r) => r.id,
      ),
    ).toEqual(['3']);
  });

  it('groups by player counting council awards apart from bonus and personal', () => {
    const rows = [
      row({ id: '1', kind: 'bis' }),
      row({ id: '2', kind: 'bonus', difficultyId: null }),
      row({ id: '3', kind: 'personal' }),
      row({
        id: '4',
        cid: null,
        name: 'Pugrogue',
        realm: 'Illidan',
        kind: 'upgrade',
      }),
    ];
    const groups = groupByPlayer(rows, team);
    expect(groups).toHaveLength(2);
    const alice = groups.find((g) => g.cid === 'halice01')!;
    expect(alice.councilCount).toBe(1);
    expect(alice.bonusCount).toBe(1);
    expect(alice.personalCount).toBe(1);
    expect(alice.wowClass).toBe('PALADIN');
    const pug = groups.find((g) => g.cid === null)!;
    expect(pug.councilCount).toBe(1);
  });

  it('groups by boss', () => {
    const rows = [
      row({
        id: '1',
        bossName: 'First Warden',
        encounterId: 6001,
        kind: 'bis',
      }),
      row({
        id: '2',
        bossName: 'First Warden',
        encounterId: 6001,
        kind: 'bonus',
      }),
      row({ id: '3', bossName: '', encounterId: null, kind: 'upgrade' }),
    ];
    const bosses = groupByBoss(rows);
    expect(bosses).toHaveLength(2);
    expect(bosses[0].bossName).toBe('First Warden');
    expect(bosses[0].councilCount).toBe(1);
    expect(bosses[0].rows).toHaveLength(2);
    expect(bosses[1].bossName).toBe('Unknown boss');
  });
});

describe('by boss', () => {
  it('keeps awards with and without a boss id in one group', () => {
    const bosses = groupByBoss([
      row({ id: '1', encounterId: null }),
      row({ id: '2', encounterId: 6001 }),
    ]);
    expect(bosses).toHaveLength(1);
    expect(bosses[0].encounterId).toBe(6001);
    expect(bosses[0].rows).toHaveLength(2);
  });

  it('keeps boss names in other scripts apart when there is no boss id', () => {
    const bosses = groupByBoss([
      row({ id: '1', bossName: '여왕', encounterId: null }),
      row({ id: '2', bossName: '군주', encounterId: null }),
      row({ id: '3', bossName: ' 여왕 ', encounterId: null }),
    ]);
    expect(bosses.map((b) => b.rows.length).sort()).toEqual([1, 2]);
  });
});
