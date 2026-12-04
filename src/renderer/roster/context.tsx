// [RoomFortyRecorder] What the Roster page's tabs share (wave 3): the live
// team document and who I am. RosterPage.tsx provides it.
import React from 'react';
import type { SharedDoc } from '../plans/usePlanDoc';
import type { RosterData } from './model';
import type { RosterMe } from './useRoster';

export type RosterTab = 'team' | 'setups' | 'report';

export const ROSTER_TABS: { key: RosterTab; label: string }[] = [
  { key: 'team', label: 'Raid team' },
  { key: 'setups', label: 'Setups' },
  { key: 'report', label: 'Report' },
];

export const isRosterTab = (v: unknown): v is RosterTab =>
  v === 'team' || v === 'setups' || v === 'report';

export type RosterContextValue = {
  /** The raid team, live (players, characters, settings). */
  team: SharedDoc<RosterData>;
  me: RosterMe;
  /** Is the Roster page's tab showing (hidden app tabs stay mounted)? */
  active: boolean;
  /** Switch the page to another tab (e.g. Setups → Raid team). */
  showTab: (tab: RosterTab) => void;
  /**
   * A page target for the Setups tab (difficulty and week to open), set by
   * `goTo({ page: Pages.Roster, target })`; the Setups tab takes it once.
   */
  setupTarget: { difficultyId?: number; week?: string } | null;
  takeSetupTarget: () => void;
};

export const RosterContext = React.createContext<RosterContextValue | null>(
  null,
);

export const useRosterContext = (): RosterContextValue => {
  const value = React.useContext(RosterContext);
  if (!value) throw new Error('useRosterContext outside RosterPage');
  return value;
};
