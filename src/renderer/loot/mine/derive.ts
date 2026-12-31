// [RoomFortyRecorder] Pure helpers for the My wishlist tab (wave 5):
// approximate "my spec can use" item filter, "M+ covers it" slot comparison,
// sim age / re-sim hint, and Blizzard inventory-type slot normalization.
import { CLASS_INFO, isClassToken } from '../../roster/classData';
import {
  LootContent,
  LootTable,
  LootTableItem,
  SimItem,
  SimRecord,
  SimTargets,
  simKey,
  slotGroup,
  LootSeason,
  WishChar,
  CollabOp,
} from '../model';
import type { LootTableState } from '../useLoot';

export type MainStat = 'str' | 'agi' | 'int';

// Approximate primary stat by specId (matches src/main/constants.ts).
// Unknown specs return null (show everything).
const SPEC_MAIN_STAT: Record<number, MainStat> = {
  // Death Knight
  250: 'str',
  251: 'str',
  252: 'str',
  // Demon Hunter
  577: 'agi',
  581: 'agi',
  1480: 'int',
  // Druid
  102: 'int',
  103: 'agi',
  104: 'agi',
  105: 'int',
  // Evoker
  1467: 'int',
  1468: 'int',
  1473: 'int',
  // Hunter
  253: 'agi',
  254: 'agi',
  255: 'agi',
  // Mage
  62: 'int',
  63: 'int',
  64: 'int',
  // Monk
  268: 'agi',
  269: 'agi',
  270: 'int',
  // Paladin
  65: 'int',
  66: 'str',
  70: 'str',
  // Priest
  256: 'int',
  257: 'int',
  258: 'int',
  // Rogue
  259: 'agi',
  260: 'agi',
  261: 'agi',
  // Shaman
  262: 'int',
  263: 'agi',
  264: 'int',
  // Warlock
  265: 'int',
  266: 'int',
  267: 'int',
  // Warrior
  71: 'str',
  72: 'str',
  73: 'str',
};

const ARMOR_SUBCLASS: Record<'cloth' | 'leather' | 'mail' | 'plate', number> = {
  cloth: 1,
  leather: 2,
  mail: 3,
  plate: 4,
};

const SHIELD_CLASSES = new Set(['WARRIOR', 'PALADIN', 'SHAMAN']);

const BLIZZARD_SLOT_TO_SIMC: Record<string, string> = {
  HEAD: 'head',
  NECK: 'neck',
  SHOULDER: 'shoulder',
  CLOAK: 'back',
  CHEST: 'chest',
  ROBE: 'chest',
  WRIST: 'wrist',
  HAND: 'hands',
  WAIST: 'waist',
  LEGS: 'legs',
  FEET: 'feet',
  FINGER: 'finger',
  TRINKET: 'trinket',
  WEAPON: 'main_hand',
  TWOHWEAPON: 'main_hand',
  WEAPONMAINHAND: 'main_hand',
  RANGED: 'main_hand',
  RANGEDRIGHT: 'main_hand',
  WEAPONOFFHAND: 'off_hand',
  SHIELD: 'off_hand',
  HOLDABLE: 'off_hand',
};

export const normalizeBlizzardSlot = (slot: string): string => {
  const upper = String(slot || '')
    .trim()
    .toUpperCase();
  if (Object.prototype.hasOwnProperty.call(BLIZZARD_SLOT_TO_SIMC, upper)) {
    return BLIZZARD_SLOT_TO_SIMC[upper];
  }
  return String(slot || '')
    .trim()
    .toLowerCase();
};

export const SLOT_ORDER = [
  'head',
  'neck',
  'shoulder',
  'back',
  'chest',
  'wrist',
  'hands',
  'waist',
  'legs',
  'feet',
  'finger',
  'trinket',
  'main_hand',
  'off_hand',
  'other',
] as const;

export const SLOT_LABEL: Record<string, string> = {
  head: 'Head',
  neck: 'Neck',
  shoulder: 'Shoulder',
  back: 'Back',
  chest: 'Chest',
  wrist: 'Wrist',
  hands: 'Hands',
  waist: 'Waist',
  legs: 'Legs',
  feet: 'Feet',
  finger: 'Ring',
  trinket: 'Trinket',
  main_hand: 'Main hand',
  off_hand: 'Off hand',
  other: 'Other',
};

const ARMOR_TYPE_SLOTS = new Set([
  'HEAD',
  'SHOULDER',
  'CHEST',
  'ROBE',
  'WRIST',
  'HAND',
  'WAIST',
  'LEGS',
  'FEET',
]);

/**
 * Approximate "my spec can use" filter (docs/Loot.md):
 * May show too much, must NEVER hide an item the spec can actually use.
 */
export const canSpecUseItem = (
  item: Pick<LootTableItem, 'slot' | 'itemClass' | 'subclass' | 'mainStats'>,
  specId: number,
  wowClass: string,
): boolean => {
  // Unfetched or non-equipment items (tokens, tier boxes, quest items): always show.
  if (item.itemClass === null || !item.slot) return true;
  if (item.itemClass !== 2 && item.itemClass !== 4) return true;

  const specStat = SPEC_MAIN_STAT[specId] ?? null;

  // Armor (itemClass 4): check armor type (1-4) on armor slots only (Blizzard
  // files cloaks as Cloth/subclass 1, so CLOAK must not be filtered here), and shields (6).
  if (item.itemClass === 4) {
    if (
      item.subclass !== null &&
      item.subclass >= 1 &&
      item.subclass <= 4 &&
      ARMOR_TYPE_SLOTS.has(item.slot.toUpperCase())
    ) {
      if (isClassToken(wowClass)) {
        const expected = ARMOR_SUBCLASS[CLASS_INFO[wowClass].armor];
        if (item.subclass !== expected) return false;
      }
    } else if (item.subclass === 6 && isClassToken(wowClass)) {
      if (!SHIELD_CLASSES.has(wowClass)) return false;
    }
  }

  // Main-stat check (only when Blizzard gave non-empty mainStats AND we know the spec's stat).
  if (
    specStat &&
    Array.isArray(item.mainStats) &&
    item.mainStats.length > 0 &&
    !item.mainStats.includes(specStat)
  ) {
    return false;
  }

  return true;
};

export type MplusCover = {
  itemId: number;
  gain: number;
  pct: number;
  level: 'vault' | 'max';
};

/**
 * "M+ covers it" (docs/Loot.md): a raid item is covered when the character's
 * `mplus` sim has an item in the same `slotGroup` whose gain >= the raid item's:
 * compare against `levels.vault` for Mythic raid and `levels.max` (or `gain`) for Heroic raid.
 */
export const findMplusCover = (
  raidItemSlot: string,
  raidSimItem: SimItem | undefined,
  mplusSim: SimRecord | undefined,
  raidContent: LootContent,
): MplusCover | null => {
  if (raidContent === 'mplus' || !raidSimItem || !mplusSim) return null;
  if (raidSimItem.gain <= 0) return null;

  const targetSlot = slotGroup(
    raidSimItem.slot || normalizeBlizzardSlot(raidItemSlot),
  );
  if (!targetSlot) return null;

  let best: MplusCover | null = null;
  Object.entries(mplusSim.items ?? {}).forEach(([idStr, mItem]) => {
    const mSlot = slotGroup(mItem.slot);
    if (!mSlot || mSlot !== targetSlot) return;

    const useVault = raidContent === 'raid-myth' && mItem.levels?.vault;
    const gain = useVault
      ? mItem.levels!.vault!.gain
      : (mItem.levels?.max?.gain ?? mItem.gain);
    const pct = useVault
      ? mItem.levels!.vault!.pct
      : (mItem.levels?.max?.pct ?? mItem.pct);

    if (gain >= raidSimItem.gain && (!best || gain > best.gain)) {
      best = {
        itemId: Number(idStr),
        gain,
        pct,
        level: useVault ? 'vault' : 'max',
      };
    }
  });
  return best;
};

/** Target buckets that exist in `charSims` for `(content, specId)`. */
export const availableTargets = (
  charSims: Record<string, SimRecord> | undefined,
  content: LootContent,
  specId: number,
): SimTargets[] => {
  if (!charSims) return [];
  const order: SimTargets[] = ['st', '2t', 'aoe'];
  return order.filter((t) =>
    Boolean(charSims[simKey({ content, specId, targets: t })]),
  );
};

/**
 * Raid sim items that do not appear in any boss of `table` ("Other / tier").
 * Returns empty for `mplus` sims so dungeon droptimizers never flood the raid wishlist.
 */
export const unmappedSimItems = (
  sim: SimRecord | undefined,
  table: LootTable | null,
): { itemId: number; simItem: SimItem }[] => {
  if (!sim || sim.content === 'mplus') return [];
  const knownIds = new Set<number>();
  (table?.raids ?? []).forEach((raid) => {
    raid.bosses.forEach((boss) => {
      (boss.items ?? []).forEach((it) => knownIds.add(it.id));
    });
  });
  return Object.entries(sim.items ?? {})
    .filter(([idStr]) => !knownIds.has(Number(idStr)))
    .map(([idStr, simItem]) => ({ itemId: Number(idStr), simItem }))
    .sort((a, b) => b.simItem.gain - a.simItem.gain);
};

/**
 * Every item of the current season's loot table, or null while the table can't
 * say what is old: loading, failed, still being built, or another season's.
 */
export const seasonItemIds = (
  { status, error, table }: Pick<LootTableState, 'status' | 'error' | 'table'>,
  current: (LootSeason & { id: string }) | null,
): Set<number> | null => {
  if (status !== 'ready' || error || !table || table.pending !== 0) return null;
  const seasonKey = (s: typeof current) => JSON.stringify(s && [s.id, s.raids]);
  if (seasonKey(table.season) !== seasonKey(current)) return null;
  if (table.raids.some((raid) => raid.missing)) return null;
  const ids = new Set(
    table.raids.flatMap((raid) =>
      raid.bosses.flatMap((boss) => (boss.items ?? []).map((it) => it.id)),
    ),
  );
  return ids.size ? ids : null;
};

/**
 * Ranked or crossed-off items last touched before the current season began,
 * and in neither the loot table nor a current sim. An item that any sim puts
 * in one of the table's raids is current too (tier pieces simmed before the
 * season started). No time: not old.
 */
export const oldWishIds = (
  wish: WishChar,
  tableIds: Set<number>,
  currentSims: SimRecord[],
  seasonStart: number,
  allSims: SimRecord[],
  raidIds: number[],
): number[] =>
  [...new Set([...Object.keys(wish.items), ...Object.keys(wish.got)])]
    .map(Number)
    .filter((id) => {
      const times = [wish.items[String(id)]?.at, wish.got[String(id)]].filter(
        (t): t is number => Number.isFinite(t),
      );
      return (
        times.length > 0 &&
        Math.max(...times) < seasonStart &&
        !tableIds.has(id) &&
        !currentSims.some((sim) => sim.items?.[String(id)]) &&
        !allSims.some((sim) => {
          const raid = sim.items?.[String(id)]?.instanceId;
          return typeof raid === 'number' && raidIds.includes(raid);
        })
      );
    });

/** Ops that take `ids` off one character's ranks and crossed-off items. */
export const clearWishOps = (
  wish: WishChar,
  cid: string,
  ids: number[],
): CollabOp[] =>
  ids.flatMap((id) =>
    (['items', 'got'] as const)
      .filter((part) => wish[part][String(id)] !== undefined)
      .map(
        (part): CollabOp => ({
          op: 'del',
          path: ['chars', cid, part, String(id)],
        }),
      ),
  );

export const formatSimAge = (simmedAt: number, nowMs: number): string => {
  const diff = Math.max(0, nowMs - simmedAt);
  const mins = Math.floor(diff / 60000);
  if (mins < 60) return `${Math.max(1, mins)}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 48) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
};

export const formatGain = (gain: number, pct: number): string => {
  const sign = gain > 0 ? '+' : '';
  const pctSign = pct > 0 ? '+' : '';
  return `${sign}${Math.round(gain).toLocaleString()} (${pctSign}${pct.toFixed(2)}%)`;
};

export const isResimSuggested = (
  simCharIlvl: number | null,
  armoryIlvl: number | null,
): boolean =>
  simCharIlvl !== null &&
  armoryIlvl !== null &&
  Math.abs(armoryIlvl - simCharIlvl) >= 1;
