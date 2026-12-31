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

type Shown = Pick<PlanCd, 'spellId' | 'itemId' | 'showSpellId'>;

/** The item a cooldown shows, if any: `showSpellId` wins over it. */
export const shownItem = (cd: Shown) =>
  cd.showSpellId === undefined ? cd.itemId : undefined;

/** The spell behind its icon when it shows no item (or until the item is known). */
export const shownSpell = (cd: Shown) => cd.showSpellId ?? cd.spellId;

/** A cooldown's name: its item's (`known`: from the server's cache), else its spell's. */
export const cdName = (cd: Shown, known?: string | null): string => {
  const itemId = shownItem(cd);
  if (itemId !== undefined)
    return known || planItem(itemId)?.name || `Item ${itemId}`;
  const spellId = shownSpell(cd);
  return planSpell(spellId)?.name ?? `Spell ${spellId}`;
};

/** Two letters for an item's mark while there is no icon: "SH", "HE". */
export const itemAbbr = (name: string) => {
  const words = name
    .replace(/['’]/g, '')
    .split(/\s+/)
    .filter((w) => !/^(of|the)$/i.test(w));
  const letters =
    words.length > 1
      ? words[0][0] + words[words.length - 1][0]
      : name.slice(0, 2);
  return letters.toUpperCase();
};

/**
 * The line a settings panel is for. When someone else removes it while two or
 * more selected lines are left, the panel moves to one of those.
 */
export const panelLine = (
  id: string | null,
  selection: ReadonlySet<string>,
  plan: { cds: object; notes: object },
): string | null => {
  if (id === null || Object.hasOwn(plan.cds, id)) return id;
  if (Object.hasOwn(plan.notes, id)) return id;
  return selection.size > 1 ? [...selection][0] : null;
};

/** Typed or pasted plan text as the server takes it: a pasted tab is a space. */
export const planText = (text: string) =>
  // eslint-disable-next-line no-control-regex -- the server refuses control characters
  text.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
