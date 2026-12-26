// Read live from a module-level cache that fills in after a render (see
// logs/SpellIcon.tsx), so the React Compiler must not memoize here.
'use no memo';

// [RoomFortyRecorder] Cooldown plans: item names, icons and use spells from the
// guild server's item cache (POST /plans/items), kept for the session.
import type { PlanItemInfo } from './api';

export type ItemLookup = {
  /** 'none' = no id asked; 'missing' = no such item; 'old' = the server has no item route. */
  state: 'none' | 'loading' | 'ready' | 'missing' | 'old' | 'failed';
  info: PlanItemInfo | null;
};

const NONE: ItemLookup = { state: 'none', info: null };

/** Foundation stub: filled in by the items slice. */
export const useItem = (itemId: number | undefined): ItemLookup => {
  void itemId;
  return NONE;
};
