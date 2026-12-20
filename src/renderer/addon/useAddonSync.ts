/**
 * [RoomFortyRecorder] Wave 6: shared renderer hook for WoW addon sync state
 * and actions. Uses a single shared IPC subscription (push beats initial
 * invoke) and `useSyncExternalStore` so React Compiler never misses updates.
 */
import { useCallback, useSyncExternalStore } from 'react';
import type {
  AddonSyncRequest,
  AddonSyncResponse,
  AddonSyncStatus,
} from 'main/addon/types';

const ipc = window.electron?.ipcRenderer;

let snapshot: AddonSyncStatus | null = null;
let pushed = false;
let initialized = false;
let detach: (() => void) | undefined;
const listeners = new Set<() => void>();

const emit = (next: AddonSyncStatus) => {
  snapshot = next;
  listeners.forEach((fn) => fn());
};

const ensureStarted = () => {
  if (initialized || !ipc) return;
  initialized = true;
  detach = ipc.on('addonSyncState', (...args: unknown[]) => {
    const next = args[0] as AddonSyncStatus | undefined;
    if (next && typeof next === 'object' && 'state' in next) {
      pushed = true;
      emit(next);
    }
  });

  (
    ipc.invoke('addonSync', [
      { action: 'status' } satisfies AddonSyncRequest,
    ]) as Promise<AddonSyncResponse<AddonSyncStatus>>
  )
    .then((res) => {
      if (!pushed && res?.ok && res.data) {
        emit(res.data);
      }
    })
    .catch(() => {});
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  ensureStarted();
  return () => {
    listeners.delete(listener);
  };
};

const getSnapshot = () => snapshot;

const invokeAddonSync = async <T = AddonSyncStatus>(
  request: AddonSyncRequest,
): Promise<AddonSyncResponse<T>> => {
  if (!ipc) return { ok: false, error: 'Addon sync unavailable' };
  try {
    return (await ipc.invoke('addonSync', [request])) as AddonSyncResponse<T>;
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
};

export const useAddonSync = () => {
  const status = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  const syncNow = useCallback(
    (force = true) => invokeAddonSync({ action: 'syncNow', force }),
    [],
  );

  const installAddons = useCallback(
    (repair = false) => invokeAddonSync({ action: 'installAddons', repair }),
    [],
  );

  const uninstallAddons = useCallback(
    () => invokeAddonSync({ action: 'uninstallAddons' }),
    [],
  );

  const removeProbe = useCallback(
    () => invokeAddonSync({ action: 'removeProbe' }),
    [],
  );

  const setAutoSync = useCallback(
    (autoSync: boolean) => invokeAddonSync({ action: 'setConfig', autoSync }),
    [],
  );

  const setWowRetailPath = useCallback(
    (wowRetailPath: string) =>
      invokeAddonSync({ action: 'setConfig', wowRetailPath }),
    [],
  );

  const checkAddonUpdate = useCallback(
    () => invokeAddonSync({ action: 'checkAddonUpdate' }),
    [],
  );

  const openAddonsDir = useCallback(
    () => invokeAddonSync<{ opened: boolean }>({ action: 'openAddonsDir' }),
    [],
  );

  return {
    status,
    syncNow,
    installAddons,
    uninstallAddons,
    removeProbe,
    setAutoSync,
    setWowRetailPath,
    openAddonsDir,
    checkAddonUpdate,
  };
};

/** Tests only: reset module-level store between Jest cases. */
export const resetAddonSyncForTests = () => {
  detach?.();
  detach = undefined;
  listeners.clear();
  snapshot = null;
  pushed = false;
  initialized = false;
};
