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
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const latest = useRef(0);
  const alive = useRef(true);
  const inFlight = useRef(0);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // An answer older than a newer request's is dropped.
  const apply = useCallback(
    (mine: number, res: AddonSyncResponse<PersonalEditsView>) => {
      if (!alive.current || mine !== latest.current) return;
      setLoading(false);
      if (res.ok) {
        setView(res.data);
        setError(null);
      } else {
        setError(res.error);
      }
    },
    [],
  );

  const reload = useCallback(async () => {
    latest.current += 1;
    const mine = latest.current;
    apply(mine, await invoke({ action: 'personalEdits' }));
  }, [apply]);

  const mutate = useCallback(
    async (request: AddonSyncRequest) => {
      latest.current += 1;
      const mine = latest.current;
      inFlight.current += 1;
      setBusy(true);
      const res = await invoke(request);
      inFlight.current -= 1;
      if (alive.current) setBusy(inFlight.current > 0);
      apply(mine, res);
    },
    [apply],
  );

  const bundleHash = status?.bundleHash ?? null;
  const lastSyncedAt = status?.lastSyncedAt ?? null;
  const lastUploadAt = status?.personal?.lastUploadAt ?? null;
  useEffect(() => {
    // The keys are the point: a new sync or upload reads the view again.
    reload();
  }, [reload, bundleHash, lastSyncedAt, lastUploadAt]);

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
    busy,
    reload,
    dismiss,
    clearBoss,
    clearPastes,
  };
};
