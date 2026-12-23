/**
 * [RoomFortyRecorder] The owner's "Update server" button: what the guild
 * server says about updating itself (server-update.mjs), and following an
 * update through the restart in the middle.
 *
 * One copy for the window, so closing the Updates page doesn't lose it. The
 * update is also remembered on this PC until it ends (the server can't be
 * asked while it is down), so an app that was closed midway picks it up again.
 */
import { useSyncExternalStore } from 'react';
import { friendlyError } from '../friendlyError';
import { isPlainObject, local, PREF } from '../prefs';
import { compareVersions, parseVersion } from '../serverVersion';
import { recheckServer } from '../useSidebarStatus';

/** What a restart would interrupt. `live` is null when nobody could say. */
export type ServerWork = {
  live: string[] | null;
  uploads: string[];
  analyses: string[];
};

export type ServerUpdateStatus = {
  /** The server's clock (ms). */
  now: number;
  current: string | null;
  /** A newer release than the server runs, e.g. "v1.9.198". */
  target: string | null;
  /** The Windows task that runs the updater. */
  task: 'ready' | 'missing' | 'denied' | 'unknown' | 'unsupported';
  running: { startedAt: number; to: string | null } | null;
  result: {
    ok: boolean;
    from: string | null;
    to: string | null;
    reason: string;
    finishedAt: number;
  } | null;
  work: ServerWork;
};

export type UpdatePhase =
  | { name: 'idle' }
  | { name: 'starting' }
  | { name: 'restarting' }
  | { name: 'done'; version: string }
  /** The updater ran and found no newer published release. */
  | { name: 'nothing'; reason: string }
  /** `pressedAt` (server clock) when this app says so, not the updater. */
  | { name: 'failed'; reason: string; pressedAt?: number }
  /** Nothing heard for WAIT_MS; still looking now and then. */
  | { name: 'silent' }
  /** Nothing heard until END_MS either. */
  | { name: 'lost' };

type ServerUpdate = {
  phase: UpdatePhase;
  /** The server's last answer; undefined before one, null on an older server. */
  status: ServerUpdateStatus | null | undefined;
};

/** `status`: the HTTP status, when the server answered at all. */
type Response<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; status?: number; signedOut?: boolean };

type Run = {
  /** When it started, on this PC's clock and on the server's. */
  at: number;
  startedAt: number;
  to: string | null;
  /** The press got no answer, so it may not have started: why. */
  unsure?: string;
};

const POLL_MS = 3000;
const SLOW_POLL_MS = 30 * 1000;
/** The slowest update (download, health wait, rollback) fits in this. */
export const WAIT_MS = 3 * 60 * 1000;
/** Windows stops the update task after this; the server waits as long. */
export const END_MS = 15 * 60 * 1000;
/** A remembered update older than this isn't worth picking up. */
const FORGET_MS = 60 * 60 * 1000;
/** A question that failed is asked again after this, then ever slower. */
const RETRY_MS = 5000;
const RETRY_MAX_MS = 60 * 1000;

const isRun = (v: unknown): v is Run =>
  isPlainObject(v) &&
  Number.isFinite(v.at) &&
  Number.isFinite(v.startedAt) &&
  (v.to === null || typeof v.to === 'string');

const EMPTY: ServerUpdate = { phase: { name: 'idle' }, status: undefined };

let snapshot = EMPTY;
/** This PC's clock when `snapshot.status` came in. */
let statusAt = 0;
let run: Run | null = null;
/** `startedAt` of the update we stopped following. */
let over: number | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let retry: ReturnType<typeof setTimeout> | null = null;
let retryIn = RETRY_MS;
const listeners = new Set<() => void>();

const set = (patch: Partial<ServerUpdate>) => {
  snapshot = { ...snapshot, ...patch };
  listeners.forEach((listener) => listener());
};

const setStatus = (status: ServerUpdateStatus) => {
  statusAt = Date.now();
  set({ status });
};

const ask = async <T>(action: string): Promise<Response<T>> => {
  try {
    return await window.electron.ipcRenderer.invoke('pullDesk', [{ action }]);
  } catch (error) {
    return { ok: false, error: String(error) };
  }
};

const same = (a: string | null, b: string | null) => {
  const left = parseVersion(a);
  const right = parseVersion(b);
  return Boolean(left && right && compareVersions(left, right) === 0);
};

const outcomeOf = (
  result: NonNullable<ServerUpdateStatus['result']>,
): UpdatePhase => {
  if (!result.ok) return { name: 'failed', reason: result.reason };
  return result.to && !same(result.from, result.to)
    ? { name: 'done', version: result.to }
    : { name: 'nothing', reason: result.reason };
};

const ageOf = (r: Run) => Math.abs(Date.now() - r.at);

const follow = (next: Run) => {
  if (run) return;
  run = next;
  local.setJson(PREF.serverUpdateRun, next);
  const slow = ageOf(next) > WAIT_MS;
  set({ phase: { name: slow ? 'silent' : 'starting' } });
  timer = setTimeout(check, POLL_MS);
};

/** Ask the server how things are. Null when it didn't say. */
export const loadServerUpdate =
  async (): Promise<ServerUpdateStatus | null> => {
    if (retry) clearTimeout(retry);
    retry = null;
    const answer = await ask<ServerUpdateStatus>('serverUpdateStatus');
    if (!answer.ok) {
      const { status = 0, signedOut } = answer;
      if (status === 404) {
        // Only this means a server from before the button.
        set({ status: null });
      } else if (!signedOut && (status === 0 || status >= 429)) {
        // A blip: what was known still holds, and it is asked again.
        if (retry) clearTimeout(retry);
        retry = setTimeout(() => {
          if (listeners.size > 0) loadServerUpdate();
        }, retryIn);
        retryIn = Math.min(retryIn * 2, RETRY_MAX_MS);
      }
      return null;
    }
    retryIn = RETRY_MS;
    const status = answer.data;
    setStatus(status);
    if (run) return status;

    const { running, result } = status;
    const { phase } = snapshot;
    if (running && running.startedAt !== over) {
      // Started from another PC, or before this app was opened.
      const at = Date.now() - (status.now - running.startedAt);
      follow({ at, startedAt: running.startedAt, to: running.to });
    } else if (result) {
      // The updater's own word on that press beats what this app made of it.
      const since =
        phase.name === 'failed'
          ? phase.pressedAt
          : phase.name === 'lost'
            ? over
            : null;
      if (typeof since === 'number' && result.finishedAt >= since) {
        set({ phase: outcomeOf(result) });
      }
    }
    return status;
  };

const finish = (phase: UpdatePhase) => {
  over = run?.startedAt ?? null;
  run = null;
  timer = null;
  local.remove(PREF.serverUpdateRun);
  set({ phase });
  recheckServer();
  loadServerUpdate();
};

// One look at the server while an update runs, then the next.
const check = async () => {
  const mine = run;
  if (!mine) return;
  const [health, answer] = await Promise.all([
    ask<{ server: string | null }>('serverHealth'),
    ask<ServerUpdateStatus>('serverUpdateStatus'),
  ]);
  if (run !== mine) return;
  const version = health.ok ? health.data.server : null;

  if (answer.ok) {
    const { result, running } = answer.data;
    setStatus(answer.data);
    if (result && result.finishedAt >= mine.startedAt) {
      finish(outcomeOf(result));
      return;
    }
    if (running) {
      delete mine.unsure;
    } else if (mine.unsure) {
      // It is there and knows of no update: the press never reached it.
      const { unsure: reason, startedAt: pressedAt } = mine;
      finish({ name: 'failed', reason, pressedAt });
      return;
    }
  }

  const waited = ageOf(mine);
  const slow = waited > WAIT_MS;
  if (slow && version && same(version, mine.to)) {
    finish({ name: 'done', version: mine.to ?? version });
  } else if (waited > END_MS) {
    finish({ name: 'lost' });
  } else {
    if (slow) set({ phase: { name: 'silent' } });
    // A server without a version still answers the other question.
    else if (!version && !answer.ok) set({ phase: { name: 'restarting' } });
    timer = setTimeout(check, slow ? SLOW_POLL_MS : POLL_MS);
  }
};

/** Pick up an update this PC started before the app was closed. */
export const resumeServerUpdate = () => {
  if (run) return;
  const saved = local.getJson<Run | null>(
    PREF.serverUpdateRun,
    null,
    (v): v is Run => isRun(v),
  );
  if (!saved) return;
  if (ageOf(saved) > FORGET_MS) {
    local.remove(PREF.serverUpdateRun);
    return;
  }
  run = saved;
  set({ phase: { name: ageOf(saved) > WAIT_MS ? 'silent' : 'starting' } });
  check();
};

/** The confirmed press. */
export const startServerUpdate = async () => {
  if (run) return;
  const { status } = snapshot;
  // Now, on the server's clock (at the latest: its answer took a moment).
  const pressedAt = (status?.now ?? 0) + (Date.now() - statusAt);
  set({ phase: { name: 'starting' } });
  const answer = await ask<{ running: { startedAt: number; to: string } }>(
    'serverUpdateStart',
  );
  if (answer.ok) {
    const { startedAt, to } = answer.data.running;
    follow({ at: Date.now(), startedAt, to });
    return;
  }
  const reason = friendlyError(answer.error);
  if (!answer.signedOut && (!answer.status || answer.status >= 502)) {
    // The answer got lost (502 and up: Caddy's words, not the server's), maybe
    // because the server is already restarting.
    const to = status?.target ?? null;
    follow({ at: Date.now(), startedAt: pressedAt, to, unsure: reason });
    return;
  }
  // Refused. "Already running" is one to follow.
  await loadServerUpdate();
  if (!run) set({ phase: { name: 'failed', reason, pressedAt } });
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

const getSnapshot = () => snapshot;

export const useServerUpdate = (): ServerUpdate =>
  useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

/** Tests only: as if the app had just been opened. */
export const resetServerUpdateForTests = () => {
  [timer, retry].forEach((t) => t && clearTimeout(t));
  timer = null;
  retry = null;
  retryIn = RETRY_MS;
  statusAt = 0;
  run = null;
  over = null;
  snapshot = EMPTY;
  listeners.clear();
};
