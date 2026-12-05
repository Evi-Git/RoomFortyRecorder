import { EncoderType } from '../../main/types';
import { StoreBuilder } from '../../renderer/logs/store';
import { byEncoderType } from '../../renderer/rendererutils';

describe('Wave D polish regressions', () => {
  it('omits stale killing-blow amount when last hit was >= 10s before death (A2#15)', () => {
    const b = new StoreBuilder();
    const lines = [
      '4/30/2026 20:00:00.000  ENCOUNTER_START,3182,"Test Boss",16,20,1000',
      // RaiderOne takes damage at t=5s and dies at t=20s (15s later -> stale hit).
      '4/30/2026 20:00:05.000  SPELL_DAMAGE,Creature-0-1-1-1-100-0001,"Test Boss",0x10a48,0x0,Player-1-00000001,"RaiderOne-Realm",0x514,0x0,12345,"Boss Hit",0x1,Player-1-00000001,0000000000000000,500000,1000000,0,0,0,0,0,0,0,0,0.00,0.00,0,0.00,500,500000,450000,0,1,0,0,0,nil,nil,nil',
      '4/30/2026 20:00:20.000  UNIT_DIED,0000000000000000,nil,0x80000000,0x80000000,Player-1-00000001,"RaiderOne-Realm",0x514,0x0,0',
      // RaiderTwo takes damage at t=18s and dies at t=22s (4s later -> recent hit).
      '4/30/2026 20:00:18.000  SPELL_DAMAGE,Creature-0-1-1-1-100-0001,"Test Boss",0x10a48,0x0,Player-1-00000002,"RaiderTwo-Realm",0x514,0x0,12345,"Boss Hit",0x1,Player-1-00000002,0000000000000000,0,1000000,0,0,0,0,0,0,0,0,0.00,0.00,0,0.00,500,750000,750000,0,1,0,0,0,nil,nil,nil',
      '4/30/2026 20:00:22.000  UNIT_DIED,0000000000000000,nil,0x80000000,0x80000000,Player-1-00000002,"RaiderTwo-Realm",0x514,0x0,0',
      '4/30/2026 20:00:25.000  ENCOUNTER_END,3182,"Test Boss",16,20,0',
    ];
    lines.forEach((l) => b.feed(l));
    const store = b.finish({
      id: 'wave-d-test',
      label: 'Pull 1',
      encounterId: 3182,
      difficultyId: 16,
      startedAt: 0,
      result: 'wipe',
    });

    expect(store.deaths).toHaveLength(2);
    const [staleDeath, recentDeath] = store.deaths;

    expect(staleDeath.spell).toBe(-1);
    expect(staleDeath.src).toBe(-1);
    expect(staleDeath.amount).toBe(0);

    expect(recentDeath.spell).toBeGreaterThanOrEqual(0);
    expect(recentDeath.src).toBeGreaterThanOrEqual(0);
    expect(recentDeath.amount).toBeGreaterThan(0);
  });

  it('sorts hardware encoders before software encoders with exported byEncoderType (A5#10)', () => {
    const list = [
      { name: 'x264', value: 'obs_x264', type: EncoderType.SOFTWARE },
      { name: 'nvenc', value: 'jim_nvenc', type: EncoderType.HARDWARE },
    ];
    const sorted = [...list].sort(byEncoderType);
    expect(sorted.map((e) => e.type)).toEqual([
      EncoderType.HARDWARE,
      EncoderType.SOFTWARE,
    ]);
  });
});
