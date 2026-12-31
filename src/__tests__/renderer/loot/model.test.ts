import {
  markGot,
  parseSimKey,
  rankItem,
  responseKey,
  seasonAt,
  seasonStartAt,
  isOldSim,
  setWant,
  simKey,
  slotGroup,
  targetsOf,
  EMPTY_WISHLIST,
  cidsOf,
  myLootPid,
} from '../../../renderer/loot/model';

import { LOOT_PATH } from '../../../main/lootPath';
import { zonedDate } from '../../../renderer/calendar/model';

describe('loot model', () => {
  it('keys sims and buckets targets like loot.mjs', () => {
    expect(targetsOf(1)).toBe('st');
    expect(targetsOf(2)).toBe('2t');
    expect(targetsOf(8)).toBe('aoe');
    expect(targetsOf(null)).toBe('st');
    const key = simKey({ content: 'mplus', specId: 257, targets: 'aoe' });
    expect(key).toBe('mplus.257.aoe');
    expect(parseSimKey(key)).toEqual({
      content: 'mplus',
      specId: 257,
      targets: 'aoe',
    });
    expect(parseSimKey('raid-normal.1.st')).toBeNull();
    expect(slotGroup('trinket1')).toBe('trinket');
    expect(slotGroup('finger2')).toBe('finger');
  });

  it('normalizes RCLC responses into document-safe keys', () => {
    expect(responseKey('OS/M+')).toBe('os-m');
    expect(responseKey('Absolute BIS')).toBe('absolute-bis');
    expect(responseKey('iLVL')).toBe('ilvl');
  });

  it('picks the latest started season', () => {
    const seasons = {
      s1: { label: 'One', startAt: 10, raids: [1] },
      s2: { label: 'Two', startAt: 20, raids: [2] },
    };
    expect(seasonAt({ seasons }, 5)).toBeNull();
    expect(seasonAt({ seasons }, 15)?.id).toBe('s1');
    expect(seasonAt({ seasons }, 25)?.id).toBe('s2');
  });

  it('adds the character first when ranking, crossing off or wanting on a new one', () => {
    const item = { rank: 1 as const, note: '', at: 1 };
    expect(
      rankItem(EMPTY_WISHLIST, 'habcdef1', 5, item).map((o) => o.path),
    ).toEqual([
      ['chars', 'habcdef1'],
      ['chars', 'habcdef1', 'items', '5'],
    ]);
    const has = {
      v: 1 as const,
      chars: { habcdef1: { items: {}, got: {}, want: {} } },
    };
    expect(rankItem(has, 'habcdef1', 5, item)).toHaveLength(1);
    expect(markGot(EMPTY_WISHLIST, 'habcdef1', 5, null)).toEqual([
      { op: 'del', path: ['chars', 'habcdef1', 'got', '5'] },
    ]);
    expect(setWant(EMPTY_WISHLIST, 'habcdef1', 2895, 'both')).toHaveLength(2);
  });

  it('finds my card and its characters, mains first', () => {
    const team = {
      v: 1,
      players: {
        pevi0001: {
          name: 'Evi',
          role: 'healer',
          discordId: '2',
          note: '',
          order: 1,
        },
      },
      chars: {
        hb000001: {
          player: 'pevi0001',
          name: 'Zed',
          realm: '',
          class: '',
          spec: 0,
          status: 'alt',
        },
        ha000001: {
          player: 'pevi0001',
          name: 'Amy',
          realm: '',
          class: '',
          spec: 0,
          status: 'main',
        },
        hc000001: {
          player: 'pother01',
          name: 'Bob',
          realm: '',
          class: '',
          spec: 0,
          status: 'main',
        },
      },
      settings: {},
    } as never;
    expect(myLootPid((team as { players: never }).players, '2')).toBe(
      'pevi0001',
    );
    expect(myLootPid((team as { players: never }).players, null)).toBeNull();
    expect(cidsOf(team, 'pevi0001')).toEqual(['ha000001', 'hb000001']);
  });

  it('lets only loot routes through the main process', () => {
    for (const ok of [
      '/table',
      '/table?refresh=1',
      '/sims',
      '/sims/preview',
      '/sims/import',
      '/sims/habcdef1/raid-myth.66.st',
      '/ledger',
      '/ledger?season=smid2',
      '/ledger/preview',
      '/ledger/entry',
      '/ledger/entry/1790729264-22',
      '/overview',
    ]) {
      expect(LOOT_PATH.test(ok)).toBe(true);
    }
    for (const bad of [
      '/table/../../permissions',
      '/sims/habcdef1/../x',
      '/ledger?season=../x',
      '/overview/x',
      '',
      '/',
    ]) {
      expect(LOOT_PATH.test(bad)).toBe(false);
    }
  });
});

describe('season start dates', () => {
  const zones = [
    'America/New_York',
    'America/Chicago',
    'America/Los_Angeles',
    'Europe/Berlin',
  ];

  it("starts a picked date at that day's reset", () => {
    zones.forEach((tz) => {
      expect(seasonStartAt('2027-02-23', tz)).toBe(
        Date.parse('2027-02-23T15:00:00Z'),
      );
    });
  });
  it('round-trips in the guild time zone whatever the PC is set to', () => {
    const before = process.env.TZ;
    zones.forEach((pc) => {
      process.env.TZ = pc;
      [...zones, 'Australia/Sydney', 'Pacific/Auckland'].forEach((guild) => {
        const startAt = seasonStartAt('2027-02-23', guild);
        expect(zonedDate(startAt, guild)).toBe('2027-02-23');
        expect(seasonStartAt('2027-02-23', guild, startAt)).toBe(startAt);
      });
    });
    process.env.TZ = before;
  });
  it('keeps a started season whose date was not changed', () => {
    const startAt = Date.parse('2027-02-16T05:00:00Z');
    const now = Date.parse('2027-03-01T00:00:00Z');
    const save = (date: string) =>
      seasonStartAt(date, 'America/New_York', startAt, now);
    expect(save('2027-02-16')).toBe(startAt);
    expect(save('2027-02-23')).toBe(Date.parse('2027-02-23T15:00:00Z'));
    expect(save('nope')).toBeNaN();
  });
  it('moves a season that has not started to the reset when saved', () => {
    const midnight = Date.parse('2027-02-23T05:00:00Z');
    expect(
      seasonStartAt(
        '2027-02-23',
        'America/New_York',
        midnight,
        Date.parse('2026-12-30T00:00:00Z'),
      ),
    ).toBe(Date.parse('2027-02-23T15:00:00Z'));
  });
});

describe('a sim of an earlier season', () => {
  const settings = {
    seasons: {
      s1: { label: 'S1', startAt: 100, raids: [] },
      s2: { label: 'S2', startAt: 200, raids: [] },
    },
  };
  it('is one that ran before the current season began', () => {
    expect(isOldSim(settings, 150, 300)).toBe(true);
    expect(isOldSim(settings, 200, 300)).toBe(false);
  });
  it('is not one from a later season than the current one', () => {
    expect(isOldSim(settings, 250, 150)).toBe(false);
  });
  it('counts as current when no season is found', () => {
    expect(isOldSim(settings, 50, 300)).toBe(false);
    expect(isOldSim({ seasons: {} }, 150, 300)).toBe(false);
  });
});
