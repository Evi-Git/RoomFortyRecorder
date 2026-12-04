// [RoomFortyRecorder] What each class and spec brings to a raid (WoWUtils
// wave 3): role, armor, raid buffs and raid utility. The Raid team overview,
// setup counts and AutoComp all read it. Midnight (12.0) values; check after
// a big patch.
import { specializationById } from 'main/constants';
import type { Role } from './model';

export const CLASS_TOKENS = [
  'DEATHKNIGHT',
  'DEMONHUNTER',
  'DRUID',
  'EVOKER',
  'HUNTER',
  'MAGE',
  'MONK',
  'PALADIN',
  'PRIEST',
  'ROGUE',
  'SHAMAN',
  'WARLOCK',
  'WARRIOR',
] as const;
export type ClassToken = (typeof CLASS_TOKENS)[number];

export type Armor = 'plate' | 'mail' | 'leather' | 'cloth';

/** A raid-wide buff or debuff that only some classes bring. */
export type RaidBuff = {
  id: string;
  name: string;
  /** Spell id for the icon. */
  spellId: number;
  classes: ClassToken[];
};

export const RAID_BUFFS: readonly RaidBuff[] = [
  { id: 'int', name: 'Arcane Intellect', spellId: 1459, classes: ['MAGE'] },
  {
    id: 'stamina',
    name: 'Power Word: Fortitude',
    spellId: 21562,
    classes: ['PRIEST'],
  },
  { id: 'ap', name: 'Battle Shout', spellId: 6673, classes: ['WARRIOR'] },
  { id: 'vers', name: 'Mark of the Wild', spellId: 1126, classes: ['DRUID'] },
  { id: 'mastery', name: 'Skyfury', spellId: 462854, classes: ['SHAMAN'] },
  {
    id: 'bronze',
    name: 'Blessing of the Bronze',
    spellId: 364342,
    classes: ['EVOKER'],
  },
  { id: 'physical', name: 'Mystic Touch', spellId: 8647, classes: ['MONK'] },
  { id: 'magic', name: 'Chaos Brand', spellId: 1490, classes: ['DEMONHUNTER'] },
  { id: 'mark', name: "Hunter's Mark", spellId: 257284, classes: ['HUNTER'] },
  { id: 'devotion', name: 'Devotion Aura', spellId: 465, classes: ['PALADIN'] },
];

/** Raid utility counted on the overview (any spec of these classes). */
export type Utility = {
  id: 'lust' | 'brez' | 'gateway' | 'immunity';
  name: string;
  classes: ClassToken[];
};

export const UTILITIES: readonly Utility[] = [
  {
    id: 'lust',
    name: 'Bloodlust',
    classes: ['SHAMAN', 'MAGE', 'HUNTER', 'EVOKER'],
  },
  {
    id: 'brez',
    name: 'Battle rez',
    classes: ['DRUID', 'DEATHKNIGHT', 'WARLOCK', 'PALADIN'],
  },
  {
    id: 'gateway',
    name: 'Movement (gateway, grip, roar)',
    classes: ['WARLOCK', 'DRUID', 'PRIEST', 'EVOKER'],
  },
  {
    id: 'immunity',
    name: 'Immunity',
    classes: ['MAGE', 'PALADIN', 'HUNTER', 'ROGUE', 'DEMONHUNTER'],
  },
];

export const CLASS_INFO: Record<ClassToken, { name: string; armor: Armor }> = {
  DEATHKNIGHT: { name: 'Death Knight', armor: 'plate' },
  DEMONHUNTER: { name: 'Demon Hunter', armor: 'leather' },
  DRUID: { name: 'Druid', armor: 'leather' },
  EVOKER: { name: 'Evoker', armor: 'mail' },
  HUNTER: { name: 'Hunter', armor: 'mail' },
  MAGE: { name: 'Mage', armor: 'cloth' },
  MONK: { name: 'Monk', armor: 'leather' },
  PALADIN: { name: 'Paladin', armor: 'plate' },
  PRIEST: { name: 'Priest', armor: 'cloth' },
  ROGUE: { name: 'Rogue', armor: 'leather' },
  SHAMAN: { name: 'Shaman', armor: 'mail' },
  WARLOCK: { name: 'Warlock', armor: 'cloth' },
  WARRIOR: { name: 'Warrior', armor: 'plate' },
};

export const isClassToken = (value: string): value is ClassToken =>
  (CLASS_TOKENS as readonly string[]).includes(value);

/** The role a spec plays (tank, healer, melee or ranged), or null if unknown. */
export const roleOfSpec = (specId: number): Role | null => {
  const spec = specializationById[specId];
  if (!spec) return null;
  if (spec.role === 'tank') return 'tank';
  if (spec.role === 'healer') return 'healer';
  return spec.type === 'ranged' ? 'ranged' : 'melee';
};

/** The class token of a spec, or ''. */
export const classOfSpec = (specId: number): string =>
  specializationById[specId]?.class ?? '';

/** "Holy Paladin", or '' when unknown. */
export const specLabel = (specId: number): string => {
  const spec = specializationById[specId];
  return spec ? `${spec.name} ${spec.label}` : '';
};

/** Spec ids of a class, in the game's order. */
export const specsOfClass = (token: string): number[] =>
  Object.entries(specializationById)
    .filter(([, s]) => s.class === token)
    .map(([id]) => Number(id))
    .sort((a, b) => a - b);

/** The buffs a set of classes covers, and the ones nobody brings. */
export const buffCoverage = (
  classes: Iterable<string>,
): { covered: RaidBuff[]; missing: RaidBuff[] } => {
  const have = new Set(classes);
  const covered = RAID_BUFFS.filter((b) => b.classes.some((c) => have.has(c)));
  return {
    covered,
    missing: RAID_BUFFS.filter((b) => !covered.includes(b)),
  };
};
