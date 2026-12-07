// [RoomFortyRecorder] What the Loot page's tabs share (wave 5): the raid
// team, Loot settings, the loot table and who I am. LootPage.tsx provides it.
import React from 'react';
import type { SharedDoc } from '../plans/usePlanDoc';
import type { RosterData } from '../roster/model';
import type { LootSettings } from './model';
import type { LootMe, LootTableState } from './useLoot';

export type LootTab = 'mine' | 'team' | 'ledger' | 'settings';

/** The tabs a viewer sees: Team and Loot settings are for lootEdit. */
export const lootTabs = (
  lootEdit: boolean,
): { key: LootTab; label: string }[] => [
  { key: 'mine', label: 'My wishlist' },
  ...(lootEdit ? [{ key: 'team' as const, label: 'Team' }] : []),
  { key: 'ledger', label: 'Ledger' },
  ...(lootEdit ? [{ key: 'settings' as const, label: 'Loot settings' }] : []),
];

export const isLootTab = (v: unknown): v is LootTab =>
  v === 'mine' || v === 'team' || v === 'ledger' || v === 'settings';

export type LootContextValue = {
  team: SharedDoc<RosterData>;
  settings: SharedDoc<LootSettings>;
  table: LootTableState;
  me: LootMe;
  /** Is the Loot page's app tab showing? */
  active: boolean;
  showTab: (tab: LootTab) => void;
};

export const LootContext = React.createContext<LootContextValue | null>(null);

export const useLootContext = (): LootContextValue => {
  const value = React.useContext(LootContext);
  if (!value) throw new Error('useLootContext outside LootPage');
  return value;
};
