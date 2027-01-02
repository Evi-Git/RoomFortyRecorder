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
import { monthDay, nightDate } from '../clock';
import { toast } from '../components/Toast/useToast';
import { subscribeLive } from '../liveEvents';
import { TabContext } from '../tabs/tabs';
import { getConfigValue } from '../useSettings';
import type { CollabOp, PlanData } from './model';
import { EMPTY_PLAN, splitOps } from './model';
import {
  docOpsSince,
  getDoc,
  isSignedOut,
  isRefusal,
  PLAN_TYPE,
  postDocOps,
  subscribeDocs,
  unsubscribeDocs,
} from './api';
import {
  accept,
  Batch,
  dropGone,
  withoutGone,
  initialSync,
  inverseOps,
  queue,
  rebase,
  receive,
  refuse,
  restart,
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
   * `replace` puts something else in the document's place: not undoable, and
   * this tab's undo history is dropped, as those steps would change what took
   * its place (someone else's history stays).
   */
  send: (
    ops: CollabOp[] | CollabOp[][],
    options?: {
      undoable?: boolean;
      docId?: string;
      replace?: boolean;
      /** Leave out edits to things someone else has removed, rather than have the whole change refused. */
      skipGone?: boolean;
    },
  ) => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  /** Load the plan again from scratch. */
  reload: () => void;
};

/**
 * The ops of an undo (or redo) where someone else may have changed the same
 * after me. `other` is the change `ops` take back, `doc` what is there now.
 */
export type MergeUndo = (
  ops: CollabOp[],
  other: CollabOp[],
  doc: unknown,
) => CollabOp[];

type HistoryEntry = { undo: CollabOp[]; redo: CollabOp[] };

/** Changes left behind on a closed page are given up after this long. */
export const BG_GIVE_UP_MS = 10 * 60000;

/** The wait before the next try, after one of `ms` (0 = the first). */
const nextRetryMs = (ms: number) => Math.min(RETRY_MAX_MS, ms ? ms * 2 : 2000);

/** Who is signed in, from the saved settings ('' when unknown). */
const accountName = () => {
  try {
    return getConfigValue<string>('cloudDiscordName') || '';
  } catch {
    return '';
  }
};

const weekWords = (id: string) => {
  const week = /\d{4}-\d{2}-\d{2}$/.exec(id)?.[0];
  return week ? ` for the week of ${monthDay(nightDate(week))}` : '';
};

/** A document in the user's words. */
const docWords = (type: string, id: string) => {
  if (type === PLAN_TYPE) return `the cooldown plan${weekWords(id)}`;
  if (type === 'setup') return `the setup${weekWords(id)}`;
  if (type === 'signups') return `raid answers${weekWords(id)}`;
  if (type === 'auras') return 'aura sounds';
  if (type === 'boards') return 'a strategy guide';
  if (type === 'roster') return 'the raid team';
  if (type === 'calendar')
    return id === 'away' ? 'time away' : 'the raid calendar';
  if (type === 'loot') return 'Loot settings';
  if (type === 'wishlist') return 'a wishlist';
  return 'a shared page';
};

const drain = async (
  type: string,
  docId: string,
  baseVersion: number,
  batches: Batch[],
  account: string,
  giveUpAt: number,
) => {
  let version = baseVersion;
  let left = batches;
  let lookedFor = '';
  let retryMs = 0;
  let signedOut = false;
  let wake: () => void = () => {};
  const stopListening = subscribeLive(({ event, data }) => {
    const state =
      event === 'liveStatus'
        ? (data as { state?: string } | null)?.state
        : undefined;
    // The stream is 'off' only after a sign-out, an expired sign-in or a
    // change of account; an outage is 'closed'.
    if (event === 'signedOut' || state === 'off') signedOut = true;
    else if (event !== 'resync' && state !== 'open') return;
    retryMs = 0;
    wake();
  });
  const gaveUp = (why: string) => {
    const n = left.length;
    toast({
      title: `${n} ${n === 1 ? "change wasn't" : "changes weren't"} saved`,
      description: `In ${docWords(type, docId)}: ${why}`,
      duration: 15000,
    });
  };
  try {
    while (left.length) {
      // Never send one person's changes as another.
      if (signedOut || accountName() !== account) {
        gaveUp('you were signed out before they could be sent.');
        return;
      }
      const [batch] = left;
      const answer = await postDocOps(
        type,
        docId,
        batch.opId,
        version,
        batch.ops,
      );
      if (answer.ok) {
        version = answer.data.version;
        left = left.slice(1);
        retryMs = 0;
      } else if (answer.signedOut && (await isSignedOut())) {
        signedOut = true; // the next round gives up and says so
      } else if (isRefusal(answer)) {
        // Something in it may have been removed meanwhile: once without that.
        const now =
          batch.skipGone && lookedFor !== batch.opId
            ? await getDoc<unknown>(type, docId)
            : null;
        const ops = now?.ok && withoutGone(now.data.data, batch.ops, type);
        if (!ops || ops.length === batch.ops.length) {
          gaveUp(answer.error);
          return;
        }
        lookedFor = batch.opId;
        left = [...(ops.length ? [{ ...batch, ops }] : []), ...left.slice(1)];
      } else if (!signedOut) {
        const waitMs = giveUpAt - Date.now();
        if (waitMs <= 0) {
          gaveUp("the guild server couldn't be reached for 10 minutes.");
          return;
        }
        retryMs = nextRetryMs(retryMs);
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, Math.min(retryMs, waitMs));
          wake = () => {
            clearTimeout(timer);
            resolve();
          };
        });
      }
    }
  } finally {
    stopListening();
  }
};

// Documents still being drained, so changes left behind a second time go out
// after the first ones.
const draining = new Map<string, Promise<void>>();

// Drain unsent batches for a document the user just switched away from, so
// they aren't lost while the server is unreachable and multi-batch actions
// (like Carry forward) finish instead of leaving a half-saved plan on the
// server. Each batch has an idempotent opId. Batches that never make it are
// told in a toast: the page that would show it is gone.
const drainInBackground = (
  type: string,
  docId: string,
  baseVersion: number,
  batches: Batch[],
) => {
  const key = `${type}:${docId}`;
  const account = accountName();
  const giveUpAt = Date.now() + BG_GIVE_UP_MS;
  const start = () =>
    drain(type, docId, baseVersion, batches, account, giveUpAt);
  const before = draining.get(key);
  const run = (before ? before.then(start) : start()).finally(() => {
    if (draining.get(key) === run) draining.delete(key);
  });
  draining.set(key, run);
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
  /** A function that stays the same. */
  merge?: MergeUndo,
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
    // The server went back to an older copy: take its copy, whatever ours says.
    wentBack: false,
    // The first load failed: 'retry' = ask again on the next look; 'denied' =
    // not before the sign-in or the permissions change (403, 404).
    loadFailed: null as 'retry' | 'denied' | null,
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

  // pump calls itself (the next batch, a retry) through this ref.
  const pumpRef = React.useRef<() => void>(() => {});

  const load = React.useCallback(async () => {
    const { generation, wentBack } = ref.current;
    const id = ref.current.docId;
    if (!id) return;
    const answer = await getDoc<T>(type, id);
    if (generation !== ref.current.generation) return;
    if (!answer.ok) {
      const denied = answer.status === 403 || answer.status === 404;
      if (denied) ref.current.wentBack = false;
      if (!ref.current.sync) {
        ref.current.loadFailed = denied ? 'denied' : 'retry';
        setStateDocId(`${type}:${id}`);
        setStatus('failed');
        setError(answer.error);
      }
      return;
    }
    const { data, version } = answer.data;
    const current = ref.current.sync;
    // Loads can overlap. Only the first answer for a went-back restarts: a
    // later one rebases, which ignores a copy older than what we have.
    const back = wentBack && ref.current.wentBack;
    if (back) ref.current.wentBack = false;
    ref.current.loadFailed = null;
    const next = !current
      ? initialSync(data ?? empty, version)
      : back
        ? restart(current, data ?? empty, version)
        : rebase(current, data ?? empty, version);
    setStateDocId(`${type}:${id}`);
    put(next);
    clearOfflineIfDrained(next);
    setStatus('ready');
    setError(null);
    // Inside a catch-up, that one asks again itself when it is done.
    if (ref.current.missedDoc && !ref.current.catchingUp) {
      ref.current.missedDoc = false;
      catchUpRef.current();
    }
    if (back) pumpRef.current();
  }, [clearOfflineIfDrained, put, type, empty]);

  // Catch up from our version. One at a time; a second ask joins the first.
  const catchUp = React.useCallback((): Promise<void> => {
    if (ref.current.catchingUp) return ref.current.catchingUp;
    const run = (async () => {
      const { generation } = ref.current;
      const id = ref.current.docId;
      const state = ref.current.sync;
      if (!id) return;
      if (state ? ref.current.wentBack : ref.current.loadFailed === 'retry') {
        await load();
        return;
      }
      if (!state) return;
      const answer = await docOpsSince(type, id, state.version);
      if (generation !== ref.current.generation) return;
      if (!answer.ok) return;
      if ('reset' in answer.data) {
        if (answer.data.version < state.version) ref.current.wentBack = true;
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
      // Opening another document drops the lock; one for that document may
      // be running by now.
      if (ref.current.catchingUp !== run) return;
      ref.current.catchingUp = null;
      if (ref.current.missedDoc && ref.current.sync && !ref.current.wentBack) {
        ref.current.missedDoc = false;
        catchUpRef.current();
      }
    });
    ref.current.catchingUp = run;
    return run;
  }, [clearOfflineIfDrained, load, noteRemote, put, type]);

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
    const next = () =>
      r.sync?.pending.find((p) => !(p.opId in r.sync!.accepted));
    let first = next();
    // Undo, redo and split batches leave out what someone else has removed.
    while (r.sync && first?.skipGone) {
      const trimmed = dropGone(r.sync, type, first.opId);
      if (trimmed === r.sync) break;
      put(trimmed);
      first = next();
    }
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
    if (
      answer.ok &&
      r.sync &&
      answer.data.version <= r.sync.version &&
      r.sync.pending.some((p) => p.opId === first.opId)
    ) {
      // A new change can't get a version we already have, unless the server
      // went back and is counting again: its copy now holds this change.
      r.wentBack = true;
      await load();
      if (generation !== r.generation) return;
    }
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
      if (first.skipGone) {
        // It may have been removed before we heard: look, then send the rest.
        r.sending = true;
        // One already on its way may have asked before the removal: ask anew.
        if (r.catchingUp) await r.catchingUp;
        await catchUp();
        if (generation !== r.generation || !r.sync) return;
        r.sending = false;
        if (dropGone(r.sync, type, first.opId) !== r.sync) {
          pumpRef.current();
          return;
        }
      }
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
    r.retryMs = nextRetryMs(r.retryMs);
    r.retryTimer = setTimeout(() => {
      r.retryTimer = null;
      pumpRef.current();
    }, r.retryMs);
  }, [catchUp, clearOfflineIfDrained, load, put, setHistory, type]);
  React.useEffect(() => {
    pumpRef.current = () => {
      pump();
    };
  }, [pump]);

  /** `skipFrom`: from this batch on, edits to removed items are left out. */
  const enqueue = React.useCallback(
    (batches: CollabOp[][], skipFrom: number) => {
      let state = ref.current.sync;
      if (!state) return;
      for (const [i, ops] of batches.entries()) {
        const skipGone = i >= skipFrom;
        if (ops.length)
          state = queue(state, { opId: newOpId(), ops, skipGone });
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
      const view = viewOf(state, type);
      // What is gone already is no step to undo either.
      const flat = options?.skipGone
        ? withoutGone(view, batches.flat(), type)
        : batches.flat();
      if (!flat.length) return;
      if (options?.replace) {
        setHistory({ undo: [], redo: [] });
      } else if (options?.undoable !== false) {
        const entry = {
          undo: inverseOps(view, flat),
          redo: flat,
        };
        const h = historyRef.current;
        setHistory({ undo: [...h.undo, entry].slice(-HISTORY_MAX), redo: [] });
      }
      enqueue(batches, options?.skipGone ? 0 : 1);
    },
    [enqueue, setHistory, type],
  );

  const undo = React.useCallback(() => {
    const h = historyRef.current;
    const entry = h.undo[h.undo.length - 1];
    const state = ref.current.sync;
    if (!entry || !state) return;
    setHistory({ undo: h.undo.slice(0, -1), redo: [...h.redo, entry] });
    const ops = merge
      ? merge(entry.undo, entry.redo, viewOf(state, type))
      : entry.undo;
    enqueue(splitOps(ops), 0);
  }, [enqueue, merge, setHistory, type]);

  const redo = React.useCallback(() => {
    const h = historyRef.current;
    const entry = h.redo[h.redo.length - 1];
    const state = ref.current.sync;
    if (!entry || !state) return;
    setHistory({ undo: [...h.undo, entry], redo: h.redo.slice(0, -1) });
    const ops = merge
      ? merge(entry.redo, entry.undo, viewOf(state, type))
      : entry.redo;
    enqueue(splitOps(ops), 0);
  }, [enqueue, merge, setHistory, type]);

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
    r.wentBack = false;
    r.loadFailed = null;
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
        live && ref.current.sync ? SAFETY_POLL_MS : POLL_MS,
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

    // Signed in, or allowed something else: a document that failed to load
    // may work now, also one we were refused.
    const loadIfFailed = () => {
      if (!ref.current.loadFailed) return;
      ref.current.loadFailed = 'retry';
      catchUp();
    };

    const unsubscribeLive = subscribeLive(({ event, data }) => {
      if (event === 'liveStatus') {
        const state = (data as { state?: string } | null)?.state;
        if (state === 'open') {
          trySubscribe();
          loadIfFailed();
          wakePump();
        } else {
          setLive(false);
        }
        return;
      }
      if (event === 'permissions') {
        // Refused before: the live stream wouldn't follow it either.
        if (ref.current.loadFailed) trySubscribe();
        loadIfFailed();
        return;
      }
      if (event === 'resync') {
        trySubscribe();
        catchUp();
        wakePump();
        return;
      }
      if (event === 'boards' && type === 'boards') {
        // A guide was made, shown or hidden. Hiding one takes everyone off its
        // live changes (docs/StrategyBoard.md): follow it again. One we were
        // refused may be open to us now.
        trySubscribe().then(() => {
          if (stopped) return;
          if (ref.current.loadFailed) loadIfFailed();
          else catchUp();
        });
        return;
      }
      if (event !== 'doc') return;
      const batch = data as
        | (ServerBatch & { type?: string; id?: string })
        | null;
      if (!batch || batch.type !== type || batch.id !== docId) return;
      const state = ref.current.sync;
      if (!state || ref.current.wentBack) {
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
