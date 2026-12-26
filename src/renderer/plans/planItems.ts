// [RoomFortyRecorder] Cooldown plans: the items the picker lists, and what a
// line is called. Names here are the fallback until (or without) the guild
// server's item cache (itemInfo.ts), which also has the icon and use spell.
import type { PlanCd } from './model';
import { planSpell } from './spells';

export type PlanItem = {
  itemId: number;
  name: string;
  group: 'Healing' | 'Mana' | 'Combat potions';
  /** Its use spell, when it is known without the server. */
  spellId?: number;
};

/** Midnight consumables (item ids: method.gg's list, 2026-10). Any other item goes by its ID. */
export const PLAN_ITEMS: readonly PlanItem[] = [
  { itemId: 5512, name: 'Healthstone', group: 'Healing', spellId: 6262 },
  { itemId: 241304, name: 'Silvermoon Health Potion', group: 'Healing' },
  {
    itemId: 271884,
    name: 'Concentrated Silvermoon Health Potion',
    group: 'Healing',
  },
  { itemId: 241298, name: 'Amani Extract', group: 'Healing' },
  { itemId: 241306, name: 'Refreshing Serum', group: 'Healing' },
  { itemId: 241300, name: 'Lightfused Mana Potion', group: 'Mana' },
  { itemId: 241294, name: 'Potion of Devoured Dreams', group: 'Mana' },
  { itemId: 241308, name: "Light's Potential", group: 'Combat potions' },
  { itemId: 241288, name: 'Potion of Recklessness', group: 'Combat potions' },
  { itemId: 241296, name: 'Potion of Zealotry', group: 'Combat potions' },
  {
    itemId: 241292,
    name: 'Draught of Rampant Abandon',
    group: 'Combat potions',
  },
];

const BY_ID = new Map(PLAN_ITEMS.map((i) => [i.itemId, i]));
export const planItem = (itemId: number | undefined): PlanItem | null =>
  (itemId !== undefined && BY_ID.get(itemId)) || null;

/** A cooldown's name: its item's (`known`: from the server's cache), else its spell's. */
export const cdName = (
  cd: Pick<PlanCd, 'spellId' | 'itemId'>,
  known?: string | null,
): string =>
  cd.itemId !== undefined
    ? known || planItem(cd.itemId)?.name || `Item ${cd.itemId}`
    : (planSpell(cd.spellId)?.name ?? `Spell ${cd.spellId}`);
