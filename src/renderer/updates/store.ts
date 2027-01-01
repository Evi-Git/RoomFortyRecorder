/**
 * [RoomFortyRecorder] The app updater's state, one copy for the whole window:
 * the sidebar's arrow, the Updates page and Home all read it.
 *
 * It subscribes once, when the sidebar starts it, and keeps what it hears, so
 * something that mounts later still knows the version (main sends
 * `updateVersionDisplay` once, at ready-to-show).
 */
import { useSyncExternalStore } from 'react';
import type { UpdateStatus } from 'main/AppUpdater';

export type AppUpdate = {
  /** This app's version, e.g. "1.9.196"; undefined until main says. */
  version: string | undefined;
  status: UpdateStatus;
  /** An update is downloaded: restarting installs it. */
  ready: boolean;
};

const EMPTY: AppUpdate = {
  version: undefined,
  status: { state: 'idle' },
  ready: false,
};

let snapshot = EMPTY;
/** The one-time `updateAvailable` push arrived. */
let announced = false;
/** A status newer than the first answer is in. */
let pushed = false;
let detach: (() => void) | null = null;
const listeners = new Set<() => void>();

/**
 * A status from after the announcement that means the downloaded update is no
 * longer waiting: a failed install reports `error`, and a new check or
 * download starts over. (`idle` says nothing either way.)
 */
const NOT_READY: UpdateStatus['state'][] = [
  'error',
  'checking',
  'downloading',
  'upToDate',
];

const set = (patch: Partial<Pick<AppUpdate, 'version' | 'status'>>) => {
  if (patch.status && NOT_READY.includes(patch.status.state)) {
    announced = false;
  }
  const next = { ...snapshot, ...patch };
  next.ready = announced || next.status.state === 'ready';
  snapshot = next;
  listeners.forEach((listener) => listener());
};

/** Starts listening to the main process; calling it again does nothing. */
export const startAppUpdateStore = () => {
  const ipc = window.electron?.ipcRenderer;
  if (detach || !ipc) return;

  const offs = [
    ipc.on('updateVersionDisplay', (text: unknown) => {
      if (typeof text === 'string') set({ version: text.split('v')[1] });
    }),
    ipc.on('updateStatus', (status: unknown) => {
      pushed = true;
      set({ status: status as UpdateStatus });
    }),
    ipc.on('updateAvailable', () => {
      announced = true;
      set({});
    }),
  ];
  detach = () => offs.forEach((off) => off?.());

  // A push that lands first beats the slower first answer. The call can
  // fail at launch (the updater isn't up yet); a push follows then.
  Promise.resolve(ipc.invoke('getUpdateStatus', []))
    .then((status) => {
      if (!pushed && status) set({ status: status as UpdateStatus });
    })
    .catch(() => {});
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  startAppUpdateStore();
  return () => {
    listeners.delete(listener);
  };
};

const getSnapshot = () => snapshot;

export const useAppUpdate = (): AppUpdate =>
  useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

const ask = async (
  channel: 'checkForUpdates' | 'downloadTestVersion',
): Promise<void> => {
  const { state } = snapshot.status;
  if (snapshot.ready || state === 'checking' || state === 'downloading') {
    return;
  }
  set({ status: { state: 'checking' } });
  try {
    const status = await window.electron.ipcRenderer.invoke(channel, []);
    if (status) set({ status: status as UpdateStatus });
  } catch {
    set({ status: { state: 'error', message: 'Update check failed.' } });
  }
};

/** "Check for updates". Does nothing while one is running or ready. */
export const checkForAppUpdate = () => ask('checkForUpdates');

/** Downloads the test version (main looks up which); the same rules. */
export const downloadTestVersion = () => ask('downloadTestVersion');

/** Installs the downloaded update (main asks first if the app is busy). */
export const restartToUpdate = () => {
  window.electron.ipcRenderer.sendMessage('doAppUpdate', []);
};

/** Tests only. */
export const resetAppUpdateStoreForTests = () => {
  detach?.();
  detach = null;
  listeners.clear();
  snapshot = EMPTY;
  announced = false;
  pushed = false;
};
