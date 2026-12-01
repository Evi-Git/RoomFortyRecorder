/**
 * [RoomFortyRecorder] "Open the Dashboard at a night (and a pull)" from
 * Ctrl+K or Home (nav/targets.ts): what the Pulls tab should show. Pure,
 * tested in src/__tests__/renderer/palette-target.test.ts.
 */
import { isReset } from '../resets';
import type { PullSummary } from './types';

export type PullTarget = { night: string; pullId?: string };

export type TargetPlan = {
  /** The one night to list. */
  night: string;
  /**
   * The pull to select now; `null` = clear it so the list picks the newest
   * pull when it loads (the night wasn't the one shown).
   */
  selectedId: string | null;
  /** A pull that stays open even if the 30-day list doesn't hold it. */
  opened: string | null;
};

export const planTarget = (
  target: PullTarget,
  shownNight: string | undefined,
  pulls: PullSummary[],
  showResets: boolean,
): TargetPlan => {
  if (target.pullId) {
    return {
      night: target.night,
      selectedId: target.pullId,
      opened: target.pullId,
    };
  }
  // Already on that night: its newest pull (resets skipped while hidden).
  if (shownNight === target.night && pulls.length) {
    const pick =
      (showResets ? undefined : pulls.find((p) => !isReset(p))) ?? pulls[0];
    return { night: target.night, selectedId: pick.id, opened: null };
  }
  return { night: target.night, selectedId: null, opened: null };
};
