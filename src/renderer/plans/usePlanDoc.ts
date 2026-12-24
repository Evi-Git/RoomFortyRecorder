// [RoomFortyRecorder] One shared cooldown plan, live: loads it, follows
// everyone's changes (the live stream's `doc` events, or polling when the
// stream is down), sends our own changes one batch at a time, and keeps an
// undo/redo history of our own edits. The bookkeeping is in sync.ts (pure).
//
// Live events: `doc` carries each accepted batch; `resync` (after a
// re-connect, which doesn't replay the gap) and a skipped version both mean
// "catch up with GET .../ops?since=". The stream isn't there (older server,
// signed out, the harness): poll every few seconds instead.
import React from 'react';
import { subscribeLive } from '../liveEvents';
import { TabContext } from '../tabs/tabs';
import type { CollabOp, PlanData } from './model';
import { EMPTY_PLAN, splitOps } from './model';
import {
  docOpsSince,
  getDoc,
  isRefusal,
  PLAN_TYPE,
  postDocOps,
  subscribeDocs,
  unsubscribeDocs,
} from './api';
import {
  accept,
  initialSync,
  inverseOps,
  queue,
  rebase,
  receive,
  refuse,
  ServerBatch,
  SyncState,
  viewOf,
} from './sync';

/** Poll this often while the live stream isn't following the plan. */
export const POLL_MS = 5000;
/** And this often while it is (a dropped event can't leave us stale for long). */
export const SAFETY_POLL_MS = 60000;
const RETRY_MAX_MS = 30000;
const HISTORY_MAX = 100;
const REMOTE_MAX = 30;

export type RemoteChange = {
  version: number;
  ops: CollabOp[];
  by: { discordId: string; userName: string } | null;
  /** Epoch ms (when we saw it, when the server didn't say). */
  at: number;
};

export type SharedDoc<T> = {
  status: 'loading' | 'ready' | 'failed';
  /** Load error (status 'failed'). */
  error: string | null;
  /** What to draw: the server's copy with our unsent changes on top. */
  data: T;
  version: number;
  /** The plan has been started (version > 0). */
  exists: boolean;
  /** 'live' = following the live stream; 'polling' = asking every few seconds. */
  mode: 'live' | 'polling';
  /** Our changes are on their way (or waiting to be retried). */
  saving: boolean;
  /** Couldn't reach the server for the last send; retrying. */
  offline: boolean;
  /** The server refused our last change: its message. */
  refusal: string | null;
  clearRefusal: () => void;
  /** Other people's changes, newest first (for "X moved Y just now"). */
  remote: RemoteChange[];
  /**
   * Make a change. `ops` is one list (cut into batches of 200 as needed) or
   * batches to send in order (`removeRow`). Undoable unless told otherwise.
   */
  send: (
    ops: CollabOp[] | CollabOp[][],
    options?: { undoable?: boolean; docId?: string },
  ) => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  /** Load the plan again from scratch. */
  reload: () => void;
};

type HistoryEntry = { undo: CollabOp[]; redo: CollabOp[] };

const BG_MAX_RETRIES = 3;

// Drain unsent batches for a plan the user just switched away from so
// multi-batch actions (like Carry forward) finish instead of leaving a
// half-saved plan on the server. Each batch has an idempotent opId.
const drainInBackground = async (
  type: string,
  docId: string,
  baseVersion: number,
  batches: { opId: string; ops: CollabOp[] }[],
) => {
  let version = baseVersion;
  for (const batch of batches) {
    let sent = false;
    for (let attempt = 0; attempt <= BG_MAX_RETRIES; attempt += 1) {
      if (attempt > 0) {
        await new Promise((r) => setTimeout(r, 1000 * 2 ** (attempt - 1)));
      }

      const answer = await postDocOps(
        type,
        docId,
        batch.opId,
        version,
        batch.ops,
      );
      if (answer.ok) {
        version = answer.data.version;
        sent = true;
        break;
      }
      if (isRefusal(answer)) return;
    }
    if (!sent) return;
  }
};

// The guild server keeps one live subscription per plan for this app, so two
// tabs on the same plan share it: only the last one to close unsubscribes.
const followers = new Map<string, number>();
const follow = (docId: string) =>
  followers.set(docId, (followers.get(docId) ?? 0) + 1);
/** True when nobody else in this window follows the plan any more. */
const unfollow = (docId: string) => {
  const left = (followers.get(docId) ?? 1) - 1;
  if (left > 0) followers.set(docId, left);
  else followers.delete(docId);
  return left <= 0;
};

const newOpId = () =>
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

const isBatchList = (ops: CollabOp[] | CollabOp[][]): ops is CollabOp[][] =>
  ops.length > 0 && Array.isArray(ops[0]);

/**
 * Any shared document type (collab.mjs), live. `empty` is what a document
 * that doesn't exist yet looks like; pass a module-level constant.
 */
export const useSharedDoc = <T>(
  type: string,
  docId: string | null,
  empty: T,
): SharedDoc<T> => {
  // A document is identified by its type and id together.
  const key = docId ? `${type}:${docId}` : null;
  const [stateDocId, setStateDocId] = React.useState<string | null>(key);
  const [sync, setSync] = React.useState<SyncState<T> | null>(null);
  const [status, setStatus] = React.useState<PlanDoc['status']>('loading');
  const [error, setError] = React.useState<string | null>(null);
  const [mode, setMode] = React.useState<PlanDoc['mode']>('polling');
  const [offline, setOffline] = React.useState(false);
  const [refusal, setRefusal] = React.useState<string | null>(null);
  const [remote, setRemote] = React.useState<RemoteChange[]>([]);
  const [history, setHistoryState] = React.useState<{
    undo: HistoryEntry[];
    redo: HistoryEntry[];
  }>({ undo: [], redo: [] });
  // Undo/redo read the history from here, never inside a state updater
  // (updaters may run twice; sending is a side effect).
  const historyRef = React.useRef(history);
  const setHistory = React.useCallback(
    (next: { undo: HistoryEntry[]; redo: HistoryEntry[] }) => {
      historyRef.current = next;
      setHistoryState(next);
    },
    [],
  );

  // A hidden tab stops polling (it catches up when shown again).
  const { active } = React.useContext(TabContext);
  const catchUpRef = React.useRef<() => void>(() => {});
  const activeRef = React.useRef(active);
  React.useEffect(() => {
    const wasHidden = !activeRef.current;
    activeRef.current = active;
    if (active && wasHidden && docId) catchUpRef.current();
  }, [active, docId]);

  // The live values the async code works on (state is for drawing).
  const ref = React.useRef({
    docId,
    type,
    sync: null as SyncState<T> | null,
    sending: false,
    retryMs: 0,
    retryTimer: null as ReturnType<typeof setTimeout> | null,
    catchingUp: null as Promise<void> | null,
    missedDoc: false,
    alive: true,
    generation: 0,
  });

  const clearOfflineIfDrained = React.useCallback(
    (next: SyncState<T> | null) => {
      const r = ref.current;
      const hasUnsent = Boolean(
        next?.pending.some((p) => !(p.opId in next.accepted)),
      );
      if (!hasUnsent) {
        r.retryMs = 0;
        if (r.retryTimer) {
          clearTimeout(r.retryTimer);
          r.retryTimer = null;
        }
        setOffline(false);
      }
    },
    [],
  );

  const put = React.useCallback((next: SyncState<T> | null) => {
    ref.current.sync = next;
    setSync(next);
  }, []);

  const noteRemote = React.useCallback((batches: ServerBatch[]) => {
    const theirs = batches.filter(
      (b) => !ref.current.sync?.pending.some((p) => p.opId === b.opId),
    );
    if (!theirs.length) return;
    setRemote((old) =>
      [
        ...theirs
          .map((b) => ({
            version: b.version,
            ops: b.ops,
            by: b.by ?? null,
            at: b.at ?? Date.now(),
          }))
          .reverse(),
        ...old,
      ].slice(0, REMOTE_MAX),
    );
  }, []);

  const load = React.useCallback(async () => {
    const { generation } = ref.current;
    const id = ref.current.docId;
    if (!id) return;
    const answer = await getDoc<T>(type, id);
    if (generation !== ref.current.generation) return;
    if (!answer.ok) {
      if (!ref.current.sync) {
        setStateDocId(`${type}:${id}`);
        setStatus('failed');
        setError(answer.error);
      }
      return;
    }
    const { data, version } = answer.data;
    const current = ref.current.sync;
    const next = current
      ? rebase(current, data ?? empty, version)
      : initialSync(data ?? empty, version);
    setStateDocId(`${type}:${id}`);
    put(next);
    clearOfflineIfDrained(next);
    setStatus('ready');
    setError(null);
    if (ref.current.missedDoc) {
      ref.current.missedDoc = false;
      catchUpRef.current();
    }
  }, [clearOfflineIfDrained, put, type, empty]);

  // Catch up from our version. One at a time; a second ask joins the first.
  const catchUp = React.useCallback((): Promise<void> => {
    if (ref.current.catchingUp) return ref.current.catchingUp;
    const run = (async () => {
      const { generation } = ref.current;
      const id = ref.current.docId;
      const state = ref.current.sync;
      if (!id || !state) return;
      const answer = await docOpsSince(type, id, state.version);
      if (generation !== ref.current.generation) return;
      if (!answer.ok) return;
      if ('reset' in answer.data) {
        await load();
        return;
      }
      const start = ref.current.sync;
      if (!start) return;
      let next: SyncState<T> = start;
      const seen: ServerBatch[] = [];
      for (const batch of answer.data.batches) {
        const result = receive(next, batch);
        if (result.gap) break;
        if (result.state !== next && batch.version > next.version)
          seen.push(batch);
        next = result.state;
      }
      noteRemote(seen);
      put(next);
      clearOfflineIfDrained(next);
    })().finally(() => {
      ref.current.catchingUp = null;
    });
    ref.current.catchingUp = run;
    return run;
  }, [clearOfflineIfDrained, load, noteRemote, put, type]);

  // pump calls itself (the next batch, a retry) through this ref.
  const pumpRef = React.useRef<() => void>(() => {});

  React.useEffect(() => {
    catchUpRef.current = () => {
      catchUp();
    };
  }, [catchUp]);

  // Send the first pending batch; then the next, until none are left.
  const pump = React.useCallback(async () => {
    const r = ref.current;
    if (r.sending || r.retryTimer) return;
    const id = r.docId;
    const first = r.sync?.pending.find((p) => !(p.opId in r.sync!.accepted));
    if (!id || !r.sync || !first) {
      clearOfflineIfDrained(r.sync);
      return;
    }
    r.sending = true;
    const { generation } = r;
    const answer = await postDocOps(
      type,
      id,
      first.opId,
      r.sync.version,
      first.ops,
    );
    // Another plan opened meanwhile: its own send state was reset then.
    if (generation !== r.generation) return;
    r.sending = false;
    if (!r.sync) return;
    if (answer.ok) {
      r.retryMs = 0;
      setOffline(false);
      const result = accept(r.sync, first.opId, answer.data.version);
      put(result.state);
      if (result.gap) await catchUp();
      pumpRef.current();
      return;
    }
    if (isRefusal(answer)) {
      put(refuse(r.sync, first.opId));
      setRefusal(answer.error);
      // Our history may point at things that no longer happened.
      setHistory({ undo: [], redo: [] });
      await catchUp();
      pumpRef.current();
      return;
    }
    // Lost connection or the server is busy: try the same batch again (the
    // opId makes a repeat harmless).
    setOffline(true);
    r.retryMs = Math.min(RETRY_MAX_MS, r.retryMs ? r.retryMs * 2 : 2000);
    r.retryTimer = setTimeout(() => {
      r.retryTimer = null;
      pumpRef.current();
    }, r.retryMs);
  }, [catchUp, clearOfflineIfDrained, put, setHistory, type]);
  React.useEffect(() => {
    pumpRef.current = () => {
      pump();
    };
  }, [pump]);

  const enqueue = React.useCallback(
    (batches: CollabOp[][]) => {
      let state = ref.current.sync;
      if (!state) return;
      for (const ops of batches) {
        if (ops.length) state = queue(state, { opId: newOpId(), ops });
      }
      put(state);
      pump();
    },
    [pump, put],
  );

  const send = React.useCallback<PlanDoc['send']>(
    (ops, options) => {
      if (!ref.current.alive) return;
      if (options?.docId && options.docId !== ref.current.docId) return;
      const state = ref.current.sync;
      if (!state || ops.length === 0) return;
      const batches = isBatchList(ops) ? ops : splitOps(ops);
      const flat = batches.flat();
      if (!flat.length) return;
      if (options?.undoable !== false) {
        const entry = {
          undo: inverseOps(viewOf(state, type), flat),
          redo: flat,
        };
        const h = historyRef.current;
        setHistory({ undo: [...h.undo, entry].slice(-HISTORY_MAX), redo: [] });
      }
      enqueue(batches);
    },
    [enqueue, setHistory, type],
  );

  const undo = React.useCallback(() => {
    const h = historyRef.current;
    const entry = h.undo[h.undo.length - 1];
    if (!entry || !ref.current.sync) return;
    setHistory({ undo: h.undo.slice(0, -1), redo: [...h.redo, entry] });
    enqueue(splitOps(entry.undo));
  }, [enqueue, setHistory]);

  const redo = React.useCallback(() => {
    const h = historyRef.current;
    const entry = h.redo[h.redo.length - 1];
    if (!entry || !ref.current.sync) return;
    setHistory({ undo: [...h.undo, entry], redo: h.redo.slice(0, -1) });
    enqueue(splitOps(entry.redo));
  }, [enqueue, setHistory]);

  // A new plan: flush any unsent batches from the previous plan in the
  // background before resetting state.
  React.useEffect(() => {
    const r = ref.current;
    if (r.docId && (r.docId !== docId || r.type !== type) && r.sync) {
      const unsent = r.sync.pending.filter(
        (p) => !(p.opId in r.sync!.accepted),
      );
      if (unsent.length) {
        drainInBackground(r.type, r.docId, r.sync.version, unsent);
      }
    }
    r.generation += 1;
    r.docId = docId;
    r.type = type;
    r.sending = false;
    r.retryMs = 0;
    r.missedDoc = false;
    if (r.retryTimer) clearTimeout(r.retryTimer);
    r.retryTimer = null;
    r.catchingUp = null;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- another plan was opened: forget the last one's state before loading
    setStateDocId(docId ? `${type}:${docId}` : null);
    put(null);
    setStatus('loading');
    setError(null);
    setRefusal(null);
    setRemote([]);
    setOffline(false);
    setHistory({ undo: [], redo: [] });
    if (docId) load();
  }, [docId, type, load, put, setHistory]);

  // Follow the live stream; poll while it isn't following this plan.
  React.useEffect(() => {
    if (!docId) return undefined;
    let live = false;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const reschedule = () => {
      if (stopped) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(
        () => {
          timer = null;
          if (stopped) return;
          if (document.visibilityState !== 'hidden' && activeRef.current)
            catchUp();
          reschedule();
        },
        live ? SAFETY_POLL_MS : POLL_MS,
      );
    };

    const setLive = (next: boolean) => {
      const changed = live !== next;
      live = next;
      setMode(live ? 'live' : 'polling');
      if (changed) reschedule();
    };

    const trySubscribe = async () => {
      const answer = await subscribeDocs(type, [docId]);
      if (stopped) return;
      setLive(
        answer.ok &&
          answer.data.docs.some((d) => d.type === type && d.id === docId),
      );
    };

    const wakePump = () => {
      const r = ref.current;
      if (r.retryTimer) {
        clearTimeout(r.retryTimer);
        r.retryTimer = null;
      }
      r.retryMs = 0;
      pumpRef.current();
    };

    const unsubscribeLive = subscribeLive(({ event, data }) => {
      if (event === 'liveStatus') {
        const state = (data as { state?: string } | null)?.state;
        if (state === 'open') {
          trySubscribe();
          wakePump();
        } else {
          setLive(false);
        }
        return;
      }
      if (event === 'resync') {
        trySubscribe();
        catchUp();
        wakePump();
        return;
      }
      if (event !== 'doc') return;
      const batch = data as
        | (ServerBatch & { type?: string; id?: string })
        | null;
      if (!batch || batch.type !== type || batch.id !== docId) return;
      const state = ref.current.sync;
      if (!state) {
        ref.current.missedDoc = true;
        return;
      }
      const result = receive(state, batch);
      if (result.gap) catchUp();
      else if (result.state !== state) {
        noteRemote([batch]);
        put(result.state);
        clearOfflineIfDrained(result.state);
      }
    });

    follow(`${type}:${docId}`);
    trySubscribe();
    reschedule();

    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      unsubscribeLive();
      if (unfollow(`${type}:${docId}`)) unsubscribeDocs(type, [docId]);
    };
  }, [docId, type, catchUp, clearOfflineIfDrained, noteRemote, put]);

  React.useEffect(() => {
    // The state object is never replaced, so this is the same one on cleanup.
    const r = ref.current;
    // Mounted (again: development re-runs effects).
    r.alive = true;
    return () => {
      if (r.docId && r.sync) {
        const unsent = r.sync.pending.filter(
          (p) => !(p.opId in r.sync!.accepted),
        );
        if (unsent.length) {
          drainInBackground(r.type, r.docId, r.sync.version, unsent);
        }
      }
      r.alive = false;
      r.sync = null;
      r.generation += 1;
      if (r.retryTimer) clearTimeout(r.retryTimer);
    };
  }, []);

  const stale = stateDocId !== key;
  const activeSync = stale ? null : sync;
  const view = React.useMemo(
    () => (activeSync ? viewOf(activeSync, type) : empty),
    [activeSync, empty, type],
  );

  return {
    status: stale ? 'loading' : status,
    error: stale ? null : error,
    data: view,
    version: activeSync?.version ?? 0,
    exists:
      (activeSync?.version ?? 0) > 0 || (activeSync?.pending.length ?? 0) > 0,
    mode,
    saving: (activeSync?.pending.length ?? 0) > 0,
    offline: stale ? false : offline,
    refusal: stale ? null : refusal,
    clearRefusal: () => setRefusal(null),
    remote: stale ? [] : remote,
    send,
    undo,
    redo,
    canUndo: !stale && history.undo.length > 0,
    canRedo: !stale && history.redo.length > 0,
    reload: () => {
      load();
    },
  };
};

/** One cooldown plan (`plan` documents), live. */
export type PlanDoc = SharedDoc<PlanData> & { plan: PlanData };

export const usePlanDoc = (docId: string | null): PlanDoc => {
  const doc = useSharedDoc<PlanData>(PLAN_TYPE, docId, EMPTY_PLAN);
  return { ...doc, plan: doc.data };
};
