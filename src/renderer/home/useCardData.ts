/**
 * [RoomFortyRecorder] One way for a Home card to load its data: fetch when
 * the tab is showing, again when it comes back after 60 s, on a timer while
 * showing, when the live channel says `resync` and on the IPC events given.
 * Nothing runs while the window is hidden or minimised (visibilityState).
 * A refresh that fails keeps the old data on screen.
 */
import React from 'react';
import { subscribeLive } from '../liveEvents';

export type LoadResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string };

export type CardData<T> = {
  status: 'loading' | 'ready' | 'error';
  data: T | null;
  error: string;
  reload: () => void;
};

const STALE_MS = 60 * 1000;

const subscribeVisible = (listener: () => void) => {
  document.addEventListener('visibilitychange', listener);
  return () => document.removeEventListener('visibilitychange', listener);
};

/** The window is showing (not minimised, not in the tray). */
export const useWindowVisible = () =>
  React.useSyncExternalStore(
    subscribeVisible,
    () => document.visibilityState === 'visible',
  );
const ipc = window.electron.ipcRenderer;

export const useCardData = <T>(opts: {
  active: boolean;
  enabled?: boolean;
  load: () => Promise<LoadResult<T>>;
  /** Poll every this many ms while showing (default 60 s). */
  everyMs?: number;
  /** IPC channels that mean "the data changed". */
  ipcEvents?: string[];
  /** A change here (e.g. who is signed in) wipes cached data and loads again. */
  refetchKey?: string;
  /** A change to a non-empty value (e.g. reconnected) refreshes in place without wiping cached data. */
  refreshKey?: string;
}): CardData<T> => {
  const {
    active,
    enabled = true,
    everyMs = STALE_MS,
    refetchKey = '',
    refreshKey = '',
  } = opts;
  const visible = useWindowVisible();
  const [state, setState] = React.useState<{
    data: T | null;
    error: string;
    done: boolean;
  }>({ data: null, error: '', done: false });
  const [tick, setTick] = React.useState(0);
  const loadRef = React.useRef(opts.load);
  const lastAt = React.useRef(0);
  const lastKey = React.useRef(refetchKey);
  const lastRefreshKey = React.useRef(refreshKey);
  const eventsKey = (opts.ipcEvents ?? []).join(',');
  React.useEffect(() => {
    loadRef.current = opts.load;
  });

  React.useEffect(() => {
    if (!active || !enabled || !visible) return undefined;
    let cancelled = false;
    // Only the newest answer counts.
    let asked = 0;
    const fetchNow = () => {
      asked += 1;
      const mine = asked;
      loadRef
        .current()
        .then((r) => {
          if (cancelled || mine !== asked) return;
          if (r.ok) lastAt.current = Date.now();
          setState((prev) =>
            r.ok
              ? { data: r.data, error: '', done: true }
              : { data: prev.data, error: r.error, done: true },
          );
        })
        .catch((e) => {
          if (cancelled || mine !== asked) return;
          setState((prev) => ({
            data: prev.data,
            error: String(e),
            done: true,
          }));
        });
    };
    // Old data, a Try again (reload zeroes lastAt) or another person/role.
    if (lastKey.current !== refetchKey) {
      lastKey.current = refetchKey;
      lastAt.current = 0;
      setState({ data: null, error: '', done: false });
    } else if (lastRefreshKey.current !== refreshKey) {
      lastRefreshKey.current = refreshKey;
      if (refreshKey) lastAt.current = 0;
    }
    if (lastRefreshKey.current !== refreshKey) {
      lastRefreshKey.current = refreshKey;
    }
    if (Date.now() - lastAt.current >= STALE_MS) fetchNow();
    const timer = setInterval(fetchNow, everyMs);
    const unsubs = [
      subscribeLive(({ event }) => {
        if (event === 'resync') fetchNow();
      }),
      ...(eventsKey ? eventsKey.split(',') : []).map((channel) =>
        ipc.on(channel, fetchNow),
      ),
    ];
    return () => {
      cancelled = true;
      clearInterval(timer);
      unsubs.forEach((u) => u?.());
    };
  }, [
    active,
    enabled,
    visible,
    everyMs,
    eventsKey,
    tick,
    refetchKey,
    refreshKey,
  ]);

  const reload = React.useCallback(() => {
    lastAt.current = 0;
    setTick((t) => t + 1);
  }, []);

  if (!enabled) {
    return { status: 'loading', data: null, error: '', reload };
  }

  let status: CardData<T>['status'] = 'loading';
  if (state.done)
    status = state.data === null && state.error ? 'error' : 'ready';
  return { status, data: state.data, error: state.error, reload };
};
