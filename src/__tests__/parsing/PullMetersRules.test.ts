import fs from 'fs';
import path from 'path';
import PullMeters from '../../parsing/PullMeters';
import { logLineEpochMs } from '../../parsing/PullLogCapture';
import { StoreBuilder } from '../../renderer/logs/store';
import { DEFAULT_FILTERS, makeCtx, meterRows } from '../../renderer/logs/query';

/**
 * [RoomFortyRecorder] The app-side meters (Trends, fallback view) count the
 * way the Logs page does (MeterRules): same per-raider totals on real logs.
 */

const read = (file: string) =>
  fs
    .readFileSync(
      path.join(__dirname, '../../../tests/logs/retail', file),
      'utf8',
    )
    .split('\n')
    .filter(Boolean);

const both = (lines: string[]) => {
  const start = lines.findIndex((l) => l.includes('  ENCOUNTER_START,'));
  const from = Math.max(0, start);
  const startMs = logLineEpochMs(lines[from]);
  const meters = new PullMeters(startMs, logLineEpochMs);
  const b = new StoreBuilder();
  lines.slice(from).forEach((l) => {
    meters.feed(l);
    b.feed(l);
  });
  const p = b.finish({
    id: 'x',
    label: 'Pull',
    encounterId: 0,
    difficultyId: 16,
    startedAt: 0,
    result: 'kill',
  });
  const ctx = makeCtx([p], DEFAULT_FILTERS);
  return { data: meters.finish(300), ctx };
};

const compare = (file: string) => {
  const { data, ctx } = both(read(file));
  (['damage', 'healing', 'taken'] as const).forEach((meter) => {
    const ours = new Map(data[meter].map((r) => [r.name, r.total]));
    const logs = meterRows(ctx, meter);
    expect(logs.length).toBeGreaterThan(0);
    logs.forEach((r) => {
      const name = r.name.split('-')[0];
      const total = ours.get(name) ?? 0;
      // Same rules; tiny gaps only from the last seconds after the fight.
      expect([
        meter,
        name,
        Math.abs(total - r.total) <= Math.max(1, r.total * 0.002),
      ]).toEqual([meter, name, true]);
    });
  });
};

test("Kith'ix calibration lines: Trends meters match the Logs page", () => {
  compare('kithix_calibration.txt');
});

test("Belo'ren pull: Trends meters match the Logs page", () => {
  compare('beloren_boss_hp.txt');
});

test('support damage moves to the evoker in the Trends meters', () => {
  const { data } = both(read('kithix_calibration.txt'));
  const bombard = (name: string) =>
    data.damage
      .find((r) => r.name === name)
      ?.abilities.filter((a) => a.name === 'Bombardments')
      .reduce((n, a) => n + a.total, 0) ?? 0;
  expect(bombard('Glaividblowy')).toBeGreaterThan(0);
  expect(bombard('Puchador')).toBe(0);
});

test('mitigation honours dr.replaces (no double-count of Guardian of Ancient Kings) and perStack doses', () => {
  const tank = 'Player-1-00000001';
  const boss = 'Creature-0-1-1-1-1000-00000001';
  const lines = [
    '5/1/2026 20:00:00.000  ENCOUNTER_START,3000,"Test Boss",16,20,1',
    // Gift of the Golden Val'kyr (393108, replaces 86659) and Guardian of Ancient Kings (86659) both applied.
    `5/1/2026 20:00:01.000  SPELL_AURA_APPLIED,${tank},"Tank-Realm",0x511,0x0,${tank},"Tank-Realm",0x511,0x0,393108,"Gift of the Golden Val'kyr",0x2,BUFF`,
    `5/1/2026 20:00:01.000  SPELL_AURA_APPLIED,${tank},"Tank-Realm",0x511,0x0,${tank},"Tank-Realm",0x511,0x0,86659,"Guardian of Ancient Kings",0x2,BUFF`,
    // 1000 damage taken at 50% DR -> prevented = round(1000 * 0.5 / 0.5) = 1000 (once, NOT 2000).
    `5/1/2026 20:00:02.000  SPELL_DAMAGE,${boss},"Boss",0xa48,0x0,${tank},"Tank-Realm",0x511,0x0,100,"Hit",0x1,${tank},0000000000000000,1000,2000,0,0,0,0,0,0,0,0,0.00,0.00,1,0.0,70,1000,2000,-1,1,0,0,0,nil,nil,nil`,
    `5/1/2026 20:00:03.000  SPELL_AURA_REMOVED,${tank},"Tank-Realm",0x511,0x0,${tank},"Tank-Realm",0x511,0x0,393108,"Gift of the Golden Val'kyr",0x2,BUFF`,
    `5/1/2026 20:00:03.000  SPELL_AURA_REMOVED,${tank},"Tank-Realm",0x511,0x0,${tank},"Tank-Realm",0x511,0x0,86659,"Guardian of Ancient Kings",0x2,BUFF`,
    // Sentinel (389539, perStack 0.01, starts at 15 stacks = 15% DR -> prevented on 8500 = 1500).
    `5/1/2026 20:00:04.000  SPELL_AURA_APPLIED,${tank},"Tank-Realm",0x511,0x0,${tank},"Tank-Realm",0x511,0x0,389539,"Sentinel",0x2,BUFF`,
    `5/1/2026 20:00:05.000  SPELL_DAMAGE,${boss},"Boss",0xa48,0x0,${tank},"Tank-Realm",0x511,0x0,100,"Hit",0x1,${tank},0000000000000000,1000,2000,0,0,0,0,0,0,0,0,0.00,0.00,1,0.0,70,8500,10000,-1,1,0,0,0,nil,nil,nil`,
    // Drop to 5 stacks = 5% DR -> prevented on 9500 = 500.
    `5/1/2026 20:00:06.000  SPELL_AURA_REMOVED_DOSE,${tank},"Tank-Realm",0x511,0x0,${tank},"Tank-Realm",0x511,0x0,389539,"Sentinel",0x2,BUFF,5`,
    `5/1/2026 20:00:07.000  SPELL_DAMAGE,${boss},"Boss",0xa48,0x0,${tank},"Tank-Realm",0x511,0x0,100,"Hit",0x1,${tank},0000000000000000,1000,2000,0,0,0,0,0,0,0,0,0.00,0.00,1,0.0,70,9500,10000,-1,1,0,0,0,nil,nil,nil`,
    `5/1/2026 20:00:08.000  SPELL_AURA_REMOVED,${tank},"Tank-Realm",0x511,0x0,${tank},"Tank-Realm",0x511,0x0,389539,"Sentinel",0x2,BUFF`,
  ];
  const startMs = logLineEpochMs(lines[0]);
  const meters = new PullMeters(startMs, logLineEpochMs);
  lines.forEach((l) => meters.feed(l));
  const data = meters.finish(10);
  const row = data.mitigation.find((r) => r.name === 'Tank');
  expect(row).toBeDefined();
  const bySpell = new Map(row!.abilities.map((a) => [a.spellId, a.total]));
  expect(bySpell.get(393108)).toBe(1000);
  expect(bySpell.get(86659)).toBeUndefined();
  expect(bySpell.get(389539)).toBe(2000);
});
