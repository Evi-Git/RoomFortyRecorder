// [RoomFortyRecorder] The cooldowns a plan can place: which class/spec has
// each, its category (the filter chips and the square before a spell row),
// its cooldown and how long it lasts. The data is in spellsData.ts.
import { specializationById } from 'main/constants';
import { PLAN_SPELLS } from './spellsData';

export type SpellCategory =
  | 'healing'
  | 'raidDr'
  | 'external'
  | 'personal'
  | 'movement'
  | 'utility';

export const SPELL_CATEGORIES: readonly SpellCategory[] = [
  'healing',
  'raidDr',
  'external',
  'personal',
  'movement',
  'utility',
];

export const CATEGORY_LABEL: Record<SpellCategory, string> = {
  healing: 'Healing CD',
  raidDr: 'Raid DR',
  external: 'External',
  personal: 'Personal',
  movement: 'Movement',
  utility: 'Utility',
};

export type PlanSpell = {
  spellId: number;
  /** English name (the icon and tooltip come from the spell id). */
  name: string;
  /** Class token, as `specializationById` has it ("SHAMAN"). */
  class: string;
  /** Spec ids that have it; null = every spec of the class. */
  specs: number[] | null;
  category: SpellCategory;
  /** Cooldown in seconds, with the usual talents (what raiders plan with). */
  cd: number;
  /** How long it is active, seconds (0 = instant). */
  duration: number;
  /** Charges, when more than one. */
  charges?: number;
  /** Two- to four-letter mark for tight spots (the grid's chips). */
  abbr: string;
};

const BY_ID = new Map(PLAN_SPELLS.map((s) => [s.spellId, s]));

export const planSpell = (spellId: number): PlanSpell | null =>
  BY_ID.get(spellId) ?? null;

/** A spec id's class token, or '' when unknown. */
export const classOfSpec = (specId: number): string =>
  specializationById[specId]?.class ?? '';

/**
 * The spells a raider of this class (token) and spec (id, 0 = unknown) can
 * be given, in catalog order. Unknown spec: every spec's spells of the class.
 */
export const spellsFor = (classToken: string, specId: number): PlanSpell[] =>
  PLAN_SPELLS.filter(
    (s) =>
      s.class === classToken &&
      (s.specs === null || !specId || s.specs.includes(specId)),
  );
