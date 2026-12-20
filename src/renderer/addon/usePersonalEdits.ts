/**
 * [RoomFortyRecorder] Personal layer, part b: the raider's own in-game edits
 * (hidden, muted, retimed or retexted reminders, added lines, pasted notes)
 * as the "My personal edits" view reads them. Loads on mount and again when a
 * sync or upload lands; every change answers with the fresh view.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AddonSyncRequest,
  AddonSyncResponse,
  PersonalEditsView,
} from 'main/addon/types';
import { useAddonSync } from './useAddonSync';

export type DismissTarget = { reminderId: string } | { customId: string };

const invoke = async (
  request: AddonSyncRequest,
): Promise<AddonSyncResponse<PersonalEditsView>> => {
  const ipc = window.electron?.ipcRenderer;
  if (!ipc) return { ok: false, error: 'Addon sync unavailable' };
  try {
    return (await ipc.invoke('addonSync', [
      request,
    ])) as AddonSyncResponse<PersonalEditsView>;
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
};

export const usePersonalEdits = () => {
  const { status } = useAddonSync();
  const [view, setView] = useState<PersonalEditsView | null>(null);
  const [loading, setLoading] = useState(true);
  // `error`: the view couldn't be read. `saveError`: the last change failed.
  // Kept apart so a background reload can't wipe a failed save's message.
  const [error, setError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const latest = useRef(0);
  const alive = useRef(true);
  const inFlight = useRef(0);
  const reloadQueued = useRef(false);
  const queuedFresh = useRef(false);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // An answer older than a newer request's is dropped.
  const apply = useCallback(
    (mine: number, res: AddonSyncResponse<PersonalEditsView>) => {
      if (!alive.current || mine !== latest.current) return false;
      setLoading(false);
      if (res.ok) {
        setView(res.data);
        setError(null);
      }
      return true;
    },
    [],
  );

  // `fresh`: a status change asked for this read. A failed save's message
  // goes only when that read finds no edits to save (signed out, server
  // change): a sync forced by an earlier change can land right after a later
  // one fails, and must not wipe its reason. Try again never clears it; a read
  // held back behind a change keeps the `fresh` of what asked for it.
  const read = useCallback(
    async (fresh: boolean) => {
      // A change in the air answers with the fresh view; reading now would
      // supersede it and drop its answer (or its error). Read after it lands.
      if (inFlight.current > 0) {
        reloadQueued.current = true;
        queuedFresh.current ||= fresh;
        return;
      }
      latest.current += 1;
      const mine = latest.current;
      const res = await invoke({ action: 'personalEdits' });
      if (!apply(mine, res)) return;
      if (!res.ok) setError(res.error);
      else if (fresh && !res.data.available) setSaveError(null);
    },
    [apply],
  );
  const reload = useCallback(() => read(false), [read]);

  const mutate = useCallback(
    async (request: AddonSyncRequest) => {
      latest.current += 1;
      const mine = latest.current;
      inFlight.current += 1;
      setBusy(true);
      setSaveError(null);
      const res = await invoke(request);
      inFlight.current -= 1;
      if (!alive.current) return;
      setBusy(inFlight.current > 0);
      if (apply(mine, res) && !res.ok) setSaveError(res.error);
      if (inFlight.current === 0 && reloadQueued.current) {
        const fresh = queuedFresh.current;
        reloadQueued.current = false;
        queuedFresh.current = false;
        await read(fresh);
      }
    },
    [apply, read],
  );

  const state = status?.state ?? null;
  const bundleHash = status?.bundleHash ?? null;
  const lastSyncedAt = status?.lastSyncedAt ?? null;
  const lastUploadAt = status?.personal?.lastUploadAt ?? null;
  useEffect(() => {
    // The keys are the point: a new sync or upload, or a sign-out / server
    // change (which moves `state` but maybe nothing else), reads the view again.
    read(true);
  }, [read, state, bundleHash, lastSyncedAt, lastUploadAt]);

  const dismiss = useCallback(
    (key: string, target: DismissTarget) =>
      mutate({ action: 'personalDismiss', key, ...target }),
    [mutate],
  );
  const clearBoss = useCallback(
    (key: string) => mutate({ action: 'personalClearBoss', key }),
    [mutate],
  );
  const clearPastes = useCallback(
    () => mutate({ action: 'personalClearPastes' }),
    [mutate],
  );

  return {
    view,
    loading,
    error,
    saveError,
    busy,
    reload,
    dismiss,
    clearBoss,
    clearPastes,
  };
};
