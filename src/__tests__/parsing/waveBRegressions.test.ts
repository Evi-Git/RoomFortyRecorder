import LogLine from '../../parsing/LogLine';

jest.mock('electron', () => ({
  app: { getPath: () => '/tmp' },
}));

jest.mock('../../config/ConfigService', () => ({
  __esModule: true,
  default: {
    getInstance: () => ({
      get: () => false,
    }),
  },
}));

jest.mock('../../storage/CloudClient', () => ({
  __esModule: true,
  default: {
    getInstance: () => ({
      getKeystoneTimers: () => Promise.reject(new Error('offline')),
    }),
  },
}));

import RaidEncounter from '../../activitys/RaidEncounter';
import ChallengeModeDungeon from '../../activitys/ChallengeModeDungeon';
import { Flavour } from '../../main/types';

describe('LogLine.date() month-rollover safety', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('does not overflow shorter months when system clock is on the 31st', () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2026, 0, 31, 12, 0, 0)); // Jan 31, 2026

    const tww = new LogLine(
      '2/14/2026 20:05:10.123  ENCOUNTER_START,1,"Boss",16,20,1',
    );
    const twwDate = tww.date();
    expect(twwDate.getFullYear()).toBe(2026);
    expect(twwDate.getMonth()).toBe(1); // February (0-indexed)
    expect(twwDate.getDate()).toBe(14);

    const legacy = new LogLine(
      '4/9 20:04:44.359  ENCOUNTER_START,1,"Boss",16,20,1',
    );
    const legacyDate = legacy.date();
    expect(legacyDate.getFullYear()).toBe(2026);
    expect(legacyDate.getMonth()).toBe(3); // April (0-indexed)
    expect(legacyDate.getDate()).toBe(9);
  });
});

describe('RaidEncounter.onSpellDamage NaN guard', () => {
  it('ignores SPELL_DAMAGE with missing/non-finite/zero HP without poisoning progress', () => {
    const enc = new RaidEncounter(
      new Date(),
      3000,
      'Test Boss',
      16,
      Flavour.Retail,
    );
    // Line with missing advanced HP fields (nil / 0).
    const badLine = new LogLine(
      '5/1/2026 20:00:05.000  SPELL_DAMAGE,Player-1-1,"A",0x511,0x0,Creature-0-1-1-1-999-1,"Boss",0xa48,0x0,100,"Hit",0x1,Creature-0-1-1-1-999-1,0000000000000000,nil,nil',
    );
    enc.onSpellDamage(badLine);
    expect(Number.isNaN(enc.bossPercent)).toBe(false);
    expect(enc.bossPercent).toBe(100);

    // Valid hit afterwards still updates progress cleanly.
    const goodLine = new LogLine(
      '5/1/2026 20:00:06.000  SPELL_DAMAGE,Player-1-1,"A",0x511,0x0,Creature-0-1-1-1-999-1,"Boss",0xa48,0x0,100,"Hit",0x1,Creature-0-1-1-1-999-1,0000000000000000,150000000,300000000',
    );
    enc.onSpellDamage(goodLine);
    expect(enc.bossPercent).toBe(50);
  });
});

describe('ChallengeModeDungeon.upgradeLevel fallback', () => {
  it('returns undefined and omits level from filename when dungeon timings are unknown', () => {
    const dungeon = new ChallengeModeDungeon(
      new Date(),
      999999,
      999999,
      12,
      [],
      Flavour.Retail,
    );
    dungeon.endChallengeMode(new Date(), 1200, true);
    expect(dungeon.upgradeLevel).toBeUndefined();
    expect(dungeon.resultInfo).toBe('');
    expect(dungeon.getFileName()).toBe('Unknown Dungeon +12');
  });
});
