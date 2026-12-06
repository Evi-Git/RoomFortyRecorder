import {
  availableTargets,
  canSpecUseItem,
  findMplusCover,
  formatGain,
  formatSimAge,
  isResimSuggested,
  normalizeBlizzardSlot,
  unmappedSimItems,
} from '../../../renderer/loot/mine/derive';
import type {
  LootTable,
  SimItem,
  SimRecord,
} from '../../../renderer/loot/model';

const simItem = (over: Partial<SimItem> = {}): SimItem => ({
  journalEncounterId: 5001,
  encounterId: 6001,
  instanceId: 1320,
  slot: 'trinket1',
  ilvl: 341,
  gain: 1500,
  pct: 1.5,
  ...over,
});

const simRecord = (over: Partial<SimRecord> = {}): SimRecord => ({
  cid: 'halice01',
  key: 'raid-myth.66.st',
  content: 'raid-myth',
  specId: 66,
  targets: 'st',
  source: 'raidbots',
  reportId: 'SynthRb01',
  rawDifficulty: 'raid-voidforged-myth',
  season: 'smid2',
  simmedAt: 1790000000000,
  importedAt: 1790001000000,
  by: '1',
  byName: 'Alice',
  metric: 'dps',
  baseline: 100000,
  fightStyle: 'Patchwerk',
  fightLength: 300,
  enemyCount: 1,
  charIlvl: 334.3,
  stage: 2,
  items: {},
  warnings: [],
  ...over,
});

describe('My wishlist derive helpers', () => {
  it('canSpecUseItem filters armor type and incompatible main stats without hiding unfetched or multi-stat items', () => {
    // Unfetched item: always shown.
    expect(
      canSpecUseItem(
        { slot: '', itemClass: null, subclass: null, mainStats: null },
        257,
        'PRIEST',
      ),
    ).toBe(true);
    // Cloth chest with int -> Priest yes, Paladin no.
    const clothChest = {
      slot: 'CHEST',
      itemClass: 4,
      subclass: 1,
      mainStats: ['int' as const],
    };
    expect(canSpecUseItem(clothChest, 257, 'PRIEST')).toBe(true);
    expect(canSpecUseItem(clothChest, 66, 'PALADIN')).toBe(false);
    // Plate chest with str/int -> Prot Pal yes, Holy Pal yes, Priest no.
    const plateChest = {
      slot: 'CHEST',
      itemClass: 4,
      subclass: 4,
      mainStats: ['str' as const, 'int' as const],
    };
    expect(canSpecUseItem(plateChest, 66, 'PALADIN')).toBe(true);
    expect(canSpecUseItem(plateChest, 65, 'PALADIN')).toBe(true);
    expect(canSpecUseItem(plateChest, 257, 'PRIEST')).toBe(false);
    // Shield -> Paladin yes, Priest no.
    const shield = {
      slot: 'SHIELD',
      itemClass: 4,
      subclass: 6,
      mainStats: ['str' as const, 'int' as const],
    };
    expect(canSpecUseItem(shield, 66, 'PALADIN')).toBe(true);
    expect(canSpecUseItem(shield, 257, 'PRIEST')).toBe(false);
    // Agi-only trinket -> Priest no, Rogue yes; statless trinket -> everyone yes.
    expect(
      canSpecUseItem(
        { slot: 'TRINKET', itemClass: 4, subclass: 0, mainStats: ['agi'] },
        257,
        'PRIEST',
      ),
    ).toBe(false);
    expect(
      canSpecUseItem(
        { slot: 'TRINKET', itemClass: 4, subclass: 0, mainStats: [] },
        257,
        'PRIEST',
      ),
    ).toBe(true);
    // C1: Cloaks are filed by Blizzard as Armor (4) / Cloth (1), slot CLOAK:
    // must remain visible for Plate, Mail, Leather, and Cloth characters.
    const cloak = {
      slot: 'CLOAK',
      itemClass: 4,
      subclass: 1,
      mainStats: ['str' as const, 'agi' as const, 'int' as const],
    };
    expect(canSpecUseItem(cloak, 66, 'PALADIN')).toBe(true);
    expect(canSpecUseItem(cloak, 253, 'HUNTER')).toBe(true);
    expect(canSpecUseItem(cloak, 260, 'ROGUE')).toBe(true);
    expect(canSpecUseItem(cloak, 257, 'PRIEST')).toBe(true);
  });

  it('findMplusCover compares Mythic raid against M+ vault and Heroic raid against M+ max by slotGroup', () => {
    const raidTrinket = simItem({ slot: 'trinket2', gain: 1200, pct: 0.35 });
    const mplus = simRecord({
      key: 'mplus.257.st',
      content: 'mplus',
      specId: 257,
      source: 'qelive',
      items: {
        '900020': simItem({
          slot: 'trinket1',
          gain: 0,
          pct: 0,
          levels: {
            drop: { ilvl: 311, gain: 0, pct: 0 },
            max: { ilvl: 321, gain: 800, pct: 0.23 },
            vault: { ilvl: 334, gain: 1400, pct: 0.4 },
          },
        }),
      },
    });

    // Mythic raid (+1200) covered by M+ vault (+1400) across trinket1/trinket2.
    const mythCover = findMplusCover(
      'TRINKET',
      raidTrinket,
      mplus,
      'raid-myth',
    );
    expect(mythCover).toEqual({
      itemId: 900020,
      gain: 1400,
      pct: 0.4,
      level: 'vault',
    });

    // Heroic raid (+1200) compares against M+ max (+800) -> NOT covered.
    expect(
      findMplusCover('TRINKET', raidTrinket, mplus, 'raid-heroic'),
    ).toBeNull();

    // Smaller Heroic raid gain (+700) IS covered by M+ max (+800).
    const smallHeroic = simItem({ slot: 'trinket1', gain: 700, pct: 0.2 });
    const heroicCover = findMplusCover(
      'TRINKET',
      smallHeroic,
      mplus,
      'raid-heroic',
    );
    expect(heroicCover).toEqual({
      itemId: 900020,
      gain: 800,
      pct: 0.23,
      level: 'max',
    });

    // Negative or zero raid gain is never marked covered.
    expect(
      findMplusCover('TRINKET', simItem({ gain: 0 }), mplus, 'raid-myth'),
    ).toBeNull();
  });

  it('lists only existing target buckets and extracts unmapped raid sim items for Other / tier', () => {
    const sims: Record<string, SimRecord> = {
      'raid-myth.66.st': simRecord({ targets: 'st' }),
      'raid-myth.66.aoe': simRecord({
        key: 'raid-myth.66.aoe',
        targets: 'aoe',
      }),
    };
    expect(availableTargets(sims, 'raid-myth', 66)).toEqual(['st', 'aoe']);
    expect(availableTargets(sims, 'raid-heroic', 66)).toEqual([]);

    const table: LootTable = {
      season: null,
      raids: [
        {
          id: 1320,
          name: 'Vault',
          bosses: [
            {
              journalId: 5001,
              encounterId: 6001,
              name: 'Warden',
              items: [
                {
                  id: 100,
                  name: 'Mapped Drop',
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
    const sim = simRecord({
      items: {
        // C8: Item 100 is in the loot table; even if journalEncounterId is null it must NOT duplicate under Other.
        '100': simItem({ journalEncounterId: null, gain: 500 }),
        '200': simItem({ journalEncounterId: null, gain: 2000 }),
        '300': simItem({ journalEncounterId: 9999, gain: 1000 }),
      },
    });
    expect(unmappedSimItems(sim, table).map((x) => x.itemId)).toEqual([
      200, 300,
    ]);

    // C2: Mythic+ sims never populate Other / tier.
    const mplusSim = simRecord({
      key: 'mplus.66.st',
      content: 'mplus',
      items: {
        '400': simItem({ journalEncounterId: null, gain: 2500 }),
      },
    });
    expect(unmappedSimItems(mplusSim, table)).toEqual([]);
  });

  it('formats sim age, gains, Blizzard slots and re-sim hint threshold', () => {
    expect(normalizeBlizzardSlot('CLOAK')).toBe('back');
    expect(normalizeBlizzardSlot('TWOHWEAPON')).toBe('main_hand');
    expect(formatSimAge(1000, 1000 + 3600000 * 5)).toBe('5h ago');
    expect(formatSimAge(1000, 1000 + 86400000 * 10)).toBe('10d ago');
    expect(formatGain(1500, 1.5)).toBe('+1,500 (+1.50%)');
    expect(formatGain(-200, -0.2)).toBe('-200 (-0.20%)');
    // C4: threshold >= 1 prevents permanent re-sim hints from integer armory rounding (284.9 vs 284).
    expect(isResimSuggested(284.9, 284)).toBe(false);
    expect(isResimSuggested(334.3, 335.0)).toBe(false);
    expect(isResimSuggested(334.0, 335.0)).toBe(true);
    expect(isResimSuggested(null, 335.0)).toBe(false);
  });
});
