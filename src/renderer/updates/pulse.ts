/**
 * [RoomFortyRecorder] Why the sidebar's update arrow pulses, if it does.
 *
 * - `app`: an app update is downloaded and ready, until the restart.
 * - `addon`: an addon update is waiting to be installed, or one was just
 *   installed and needs `/reload` or a WoW restart. The app can't see a
 *   `/reload`, so the second stops once the Updates page has been opened.
 *
 * A repair, or an addon release that needs a newer Toolkit, never pulses.
 */
import { useSyncExternalStore } from 'react';
import type { AddonSyncStatus } from 'main/addon/types';
import { getAddonInstallSummary } from '../addon/addonStatus';
import { useAddonSync } from '../addon/useAddonSync';
import { PREF, session } from '../prefs';
import { useAppUpdate } from './store';

export type UpdatePulse = 'app' | 'addon' | null;

export const updatePulse = ({
  appReady,
  addon,
  seenAt,
}: {
  appReady: boolean;
  addon: AddonSyncStatus | null;
  /** `at` of the addon notice already seen on the Updates page. */
  seenAt: number | null;
}): UpdatePulse => {
  if (appReady) return 'app';
  if (!addon) return null;

  const notice = addon.addonNotice;
  // Once the bundled version has been installed (the notice says so), rows
  // that still say "update available" are out of date.
  const waiting =
    getAddonInstallSummary(addon).needsUpdate &&
    addon.state !== 'syncing' &&
    notice?.to !== addon.bundledVersion;
  const reload =
    Boolean(notice) && addon.installedVersion !== null && notice?.at !== seenAt;

  return waiting || reload ? 'addon' : null;
};

// What has been seen: kept for this window (a Ctrl+R keeps it; after a real
// restart main has no notice left anyway). The variable covers blocked storage.
let marked: number | null = null;
const listeners = new Set<() => void>();

const readSeen = (): number | null => {
  if (marked !== null) return marked;
  const saved = session.getString(PREF.updatesSeenAt, '');
  return saved === '' ? null : Number(saved);
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/**
 * The Updates page is showing this addon notice (`addonNotice.at`; nothing
 * happens without one).
 */
export const markUpdatesSeen = (noticeAt: number | null | undefined) => {
  if (noticeAt === null || noticeAt === undefined || noticeAt === readSeen()) {
    return;
  }
  marked = noticeAt;
  session.setString(PREF.updatesSeenAt, String(noticeAt));
  listeners.forEach((listener) => listener());
};

export const useUpdatePulse = (): UpdatePulse => {
  const { ready } = useAppUpdate();
  const { status } = useAddonSync();
  const seenAt = useSyncExternalStore(subscribe, readSeen, readSeen);
  return updatePulse({ appReady: ready, addon: status, seenAt });
};

/** Tests only. */
export const resetUpdatesSeenForTests = () => {
  marked = null;
  session.remove(PREF.updatesSeenAt);
};
