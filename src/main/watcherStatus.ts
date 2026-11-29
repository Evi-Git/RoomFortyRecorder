/**
 * [RoomFortyRecorder] Combat log folder watcher state for the sidebar. Pure
 * (no Electron imports) so Jest can test it. Each log handler (retail, PTR)
 * knows whether its watcher is down; Manager folds that into the combat
 * logging status it already pushes to the renderer.
 */
import type { CombatLoggingStatus } from './types';

export type WatcherDown = { reason: string; folder: string };

/**
 * The status with each flavour's `watcherDown` set from the handlers' state
 * (null or missing: that watcher is fine, so the field is left out). Returns
 * a new object; the input is not changed.
 */
export const withWatcherState = (
  status: CombatLoggingStatus,
  down: {
    retail?: WatcherDown | null;
    retailPtr?: WatcherDown | null;
  },
): CombatLoggingStatus => {
  const apply = (key: keyof CombatLoggingStatus) => {
    // Drop any older watcherDown first, so a recovered watcher clears.
    const { advanced, latestLogAgeMs } = status[key];
    const now = down[key];
    return now
      ? { advanced, latestLogAgeMs, watcherDown: now }
      : { advanced, latestLogAgeMs };
  };
  return { retail: apply('retail'), retailPtr: apply('retailPtr') };
};
