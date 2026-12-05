import { local, PREF } from './prefs';
import React from 'react';

/**
 * [RoomFortyRecorder] "2 new" next to Dashboard in the sidebar: pulls that
 * came in since this PC last had the Dashboard open. Checked every minute
 * and right after this PC sends a pull.
 */

const CHECK_EVERY_MS = 60 * 1000;

type Response<T> = { ok: true; data: T } | { ok: false; error: string };
type Summary = { id: string; createdAt: number };

/** Pulls created after `seenAt` (0 = never opened: count none). */
export const countNew = (pulls: Summary[], seenAt: number) =>
  seenAt ? pulls.filter((p) => p.createdAt > seenAt).length : 0;

const readSeen = () => Number(local.getString(PREF.dashboardSeen, '')) || 0;

let seenCache: number | null = null;
const seenListeners = new Set<() => void>();

const subscribeSeen = (cb: () => void) => {
  seenListeners.add(cb);
  return () => {
    seenListeners.delete(cb);
  };
};

const getSeenSnapshot = () => {
  if (seenCache === null) seenCache = readSeen();
  return seenCache;
};

const markSeen = () => {
  const now = Date.now();
  seenCache = now;
  local.setString(PREF.dashboardSeen, String(now));
  seenListeners.forEach((cb) => cb());
};

/** How many new pulls; `onDashboard` marks them seen. */
export const useNewPulls = (enabled: boolean, onDashboard: boolean) => {
  // Tonight's pulls from the last check; counted against the last visit.
  const [pulls, setPulls] = React.useState<Summary[]>([]);
  const seenAt = React.useSyncExternalStore(subscribeSeen, getSeenSnapshot);
  const onDashboardRef = React.useRef(onDashboard);

  React.useEffect(() => {
    // On the Dashboard, or just leaving it: everything so far is seen.
    if (onDashboard || onDashboardRef.current) markSeen();
    onDashboardRef.current = onDashboard;
  }, [onDashboard]);

  React.useEffect(() => {
    if (!enabled) return undefined;
    const ipc = window.electron.ipcRenderer;
    let live = true;
    // The timer and "a pull was sent" can both ask at once: only the newest
    // answer is used, so an older one never overwrites it.
    let asked = 0;
    const check = () => {
      if (onDashboardRef.current) {
        markSeen();
        return;
      }
      asked += 1;
      const mine = asked;
      (
        ipc.invoke('pullDesk', [{ action: 'list', days: 1 }]) as Promise<
          Response<{ pulls: Summary[] }>
        >
      )
        .then((r) => {
          if (live && mine === asked && r.ok) setPulls(r.data.pulls);
        })
        .catch(() => {});
    };
    // The first visit counts from now, not from the beginning of time.
    if (!getSeenSnapshot()) markSeen();
    check();
    const timer = setInterval(check, CHECK_EVERY_MS);
    const unsubscribe = ipc.on('pullDeskUpdated', check);
    return () => {
      live = false;
      clearInterval(timer);
      unsubscribe?.();
    };
  }, [enabled]);

  // Disabled or on the Dashboard: nothing unread.
  if (!enabled || onDashboard) return 0;
  return countNew(pulls, seenAt);
};
