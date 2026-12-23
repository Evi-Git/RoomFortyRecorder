import React from 'react';
import type {
  AppState,
  CombatLoggingStatus,
  ErrorReport,
  PullUploadState,
  RecStatus,
} from 'main/types';
import type { UploadFailure } from 'main/uploadFailures';
import { checkServer, ServerCheck } from './serverVersion';
import {
  asSignedOut,
  pullLine,
  recorderLine,
  serverLine,
  settleSignIn,
  SignIn,
  watcherLine,
} from './sidebarStatus';
import { sidebarLabels, signInRow } from './sidebarLabels';
import { describeUpload } from './uploadLines';
import { addonProblem } from './addon/addonStatus';
import { useAddonSync } from './addon/useAddonSync';
import { recorderFix, type ProblemInput } from './home/model';

/**
 * [RoomFortyRecorder] Live data for the sidebar strip and Home: the guild
 * server's version (its /health), the last pull this PC sent, uploads that
 * gave up and the last settled sign-in.
 */

type Response<T> = { ok: true; data: T } | { ok: false; error: string };
type Health = { server: string | null; app: string };
type UploadState = { last: PullUploadState | null; backfill: unknown };

const ipc = window.electron.ipcRenderer;
const CHECK_EVERY_MS = 10 * 60 * 1000;

// One /health poll for everything that shows the server version (Home, the
// Updates page and the "needs an update" notice).
let serverCheck: ServerCheck = { state: 'unknown' };
const serverListeners = new Set<(c: ServerCheck) => void>();
let serverTimer: ReturnType<typeof setInterval> | null = null;
let serverInFlight: Promise<void> | null = null;
// A sign-in state change arrived while /health was already in flight: ask once
// more when it finishes so reconnect transitions aren't dropped.
let serverAskAgain = false;
let inFlightForState: string | null = null;
let pendingForState: string | null = null;

const refreshServerCheck = (force = false, state: string | null = null) => {
  if (serverInFlight) {
    if (force && inFlightForState !== state) {
      serverAskAgain = true;
      pendingForState = state;
    }
    return;
  }
  inFlightForState = state;
  serverInFlight = (
    ipc.invoke('pullDesk', [{ action: 'serverHealth' }]) as Promise<
      Response<Health>
    >
  )
    .then((r) => (r.ok ? checkServer(r.data.server) : { state: 'unknown' }))
    .catch(() => ({ state: 'unknown' }))
    .then((next) => {
      serverCheck = next as ServerCheck;
      serverListeners.forEach((l) => l(serverCheck));
    })
    .finally(() => {
      serverInFlight = null;
      inFlightForState = null;
      if (serverAskAgain) {
        const nextState = pendingForState;
        serverAskAgain = false;
        pendingForState = null;
        refreshServerCheck(false, nextState);
      }
    });
};

/**
 * Ask for the server's version now (it was just updated). An answer already on
 * its way may be from before the update, so ask once more after it.
 */
export const recheckServer = () => {
  if (serverInFlight) serverAskAgain = true;
  else refreshServerCheck();
};

/**
 * The guild server's version check. Asks again when `signInState` changes
 * (back online, signed in) and every 10 minutes, shared by all callers.
 */
export const useServerCheck = (signInState = ''): ServerCheck => {
  const [check, setCheck] = React.useState<ServerCheck>(serverCheck);
  const prevSignIn = React.useRef<string | null>(null);

  React.useEffect(() => {
    serverListeners.add(setCheck);
    serverTimer ??= setInterval(
      () => refreshServerCheck(false, null),
      CHECK_EVERY_MS,
    );
    return () => {
      serverListeners.delete(setCheck);
      if (serverListeners.size === 0 && serverTimer) {
        clearInterval(serverTimer);
        serverTimer = null;
      }
    };
  }, []);

  React.useEffect(() => {
    const changed =
      prevSignIn.current !== null && prevSignIn.current !== signInState;
    prevSignIn.current = signInState;
    refreshServerCheck(changed, signInState || null);
  }, [signInState]);

  return check;
};

/** Video uploads that gave up, with Try again / Dismiss. */
export const useUploadFailures = () => {
  const [failures, setFailures] = React.useState<UploadFailure[]>([]);

  React.useEffect(() => {
    let live = true;
    // The main process pushes every change: a push that lands first beats
    // the slower first answer.
    let pushed = false;
    const apply = (list: unknown) => {
      if (live && Array.isArray(list)) setFailures(list as UploadFailure[]);
    };
    ipc
      .invoke('uploadFailureAction', [{ action: 'list' }])
      .then((list) => {
        if (!pushed) apply(list);
      })
      .catch(() => {});
    const unsubscribe = ipc.on('uploadFailures', (list) => {
      pushed = true;
      apply(list);
    });
    return () => {
      live = false;
      unsubscribe?.();
    };
  }, []);

  const act = (action: 'retry' | 'dismiss' | 'dismissAll', id?: string) => {
    ipc
      .invoke('uploadFailureAction', [{ action, id }])
      .then((list) => Array.isArray(list) && setFailures(list))
      .catch(() => {});
  };

  return {
    failures,
    retry: (id: string) => act('retry', id),
    dismiss: (id: string) => act('dismiss', id),
    dismissAll: () => act('dismissAll'),
  };
};

/** The last pull upload's state, kept current by the main process. */
export const useLastPull = (): PullUploadState | null => {
  const [last, setLast] = React.useState<PullUploadState | null>(null);

  React.useEffect(() => {
    let live = true;
    // A push that lands first beats the slower first answer.
    let pushed = false;
    (
      ipc.invoke('pullDesk', [{ action: 'uploadState' }]) as Promise<
        Response<UploadState>
      >
    )
      .then((r) => live && !pushed && r.ok && setLast(r.data.last ?? null))
      .catch(() => {});
    const unsubscribe = ipc.on('pullDeskUploadState', (next) => {
      pushed = true;
      if (live) setLast((next as UploadState).last ?? null);
    });
    return () => {
      live = false;
      unsubscribe?.();
    };
  }, []);

  return last;
};

// The last settled sign-in state, one copy for the strip and Home, so a page
// opened in the middle of a retry knows what the retry is about.
let heldSignIn: SignIn | null = null;
const signInListeners = new Set<() => void>();

const noteSignIn = (next: SignIn) => {
  const held = settleSignIn(heldSignIn, next);
  if (held === heldSignIn) return;
  heldSignIn = held;
  signInListeners.forEach((listener) => listener());
};

const subscribeSignIn = (listener: () => void) => {
  signInListeners.add(listener);
  return () => {
    signInListeners.delete(listener);
  };
};

const getHeldSignIn = () => heldSignIn;

/** `signIn`, or the state before it while it says `connecting`. */
export const useSettledSignIn = (signIn: SignIn): SignIn | null => {
  const held = React.useSyncExternalStore(
    subscribeSignIn,
    getHeldSignIn,
    getHeldSignIn,
  );
  React.useEffect(() => noteSignIn(signIn), [signIn]);
  return signIn.state === 'connecting' ? held : signIn;
};

/** Tests only. */
export const resetSettledSignInForTests = () => {
  heldSignIn = null;
};

/** What `problemList` (home/model.ts) needs, gathered for the strip and Home. */
export const useProblemInput = ({
  recorderStatus,
  error,
  appState,
  savedName,
  combatLoggingStatus,
  errorReports,
  failedUploads,
}: {
  recorderStatus: RecStatus;
  error: string;
  appState: AppState;
  savedName: string;
  combatLoggingStatus: CombatLoggingStatus;
  errorReports: ErrorReport[];
  failedUploads: number;
}): ProblemInput & { serverCheck: ServerCheck } => {
  const { cloudStatus, language } = appState;
  const labels = sidebarLabels(language);
  const settled = useSettledSignIn(cloudStatus.signIn);
  const signIn = asSignedOut(settled, savedName);
  const row = signInRow(
    { ...cloudStatus, signIn: signIn ?? cloudStatus.signIn },
    language,
  );
  const serverCheck = useServerCheck(cloudStatus.signIn.state);
  const lastPull = useLastPull();
  const { status: addonStatus } = useAddonSync();

  return {
    recorder: recorderLine(recorderStatus, error, labels),
    recorderAction: recorderFix(recorderStatus, error),
    watcher: watcherLine(combatLoggingStatus, labels),
    signIn: settled,
    savedName,
    server: serverLine({
      variant: row.variant,
      rowLabel: row.rowLabel,
      userName: savedName,
      server: serverCheck,
      labels,
    }),
    signInLabel: row.rowLabel,
    failedUploads,
    pull: pullLine(
      lastPull,
      lastPull ? describeUpload(lastPull).text : '',
      labels,
    ),
    addon: addonProblem(addonStatus),
    crashReports: errorReports,
    serverCheck,
  };
};
