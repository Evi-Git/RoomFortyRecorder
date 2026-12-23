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
  | { name: 'failed'; reason: string }
  /** Nothing heard for WAIT_MS. */
  | { name: 'silent' };

type ServerUpdate = {
  phase: UpdatePhase;
  /**
   * The server's last answer; undefined before the first, null when it can't
   * say (an older server).
   */
  status: ServerUpdateStatus | null | undefined;
};

type Response<T> = { ok: true; data: T } | { ok: false; error: string };

/** `at` is this PC's clock, `startedAt` the server's. */
type Run = { at: number; startedAt: number; to: string | null };

const POLL_MS = 3000;
/** The slowest update (download, health wait, rollback) fits in this. */
export const WAIT_MS = 3 * 60 * 1000;
/** A remembered update older than this isn't worth picking up. */
const FORGET_MS = 60 * 60 * 1000;

const isRun = (v: unknown): v is Run =>
  isPlainObject(v) &&
  Number.isFinite(v.at) &&
  Number.isFinite(v.startedAt) &&
  (v.to === null || typeof v.to === 'string');

const EMPTY: ServerUpdate = { phase: { name: 'idle' }, status: undefined };

let snapshot = EMPTY;
let run: Run | null = null;
/** `startedAt` of the update we stopped following. */
let over: number | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

const set = (patch: Partial<ServerUpdate>) => {
  snapshot = { ...snapshot, ...patch };
  listeners.forEach((listener) => listener());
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

const follow = (next: Run) => {
  if (run) return;
  run = next;
  local.setJson(PREF.serverUpdateRun, next);
  set({ phase: { name: 'starting' } });
  timer = setTimeout(check, POLL_MS);
};

/** Ask the server how things are. Null when it can't say (or is older). */
export const loadServerUpdate =
  async (): Promise<ServerUpdateStatus | null> => {
    const answer = await ask<ServerUpdateStatus>('serverUpdateStatus');
    if (!answer.ok) {
      if (!run) set({ status: null });
      return null;
    }
    const status = answer.data;
    set({ status });
    const phase = snapshot.phase.name;
    if (!run && status.running) {
      const { startedAt, to } = status.running;
      const age = status.now - startedAt;
      if (startedAt !== over && age < WAIT_MS) {
        // Started from another PC, or before this app was opened.
        follow({ at: Date.now() - age, startedAt, to });
      } else if (phase !== 'done') set({ phase: { name: 'silent' } });
    } else if (!run && phase === 'silent') {
      // It ended after we stopped waiting: `status` has the rest.
      set({ phase: { name: 'idle' } });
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

// One look at the server while an update runs, then the next in POLL_MS.
const check = async () => {
  const mine = run;
  if (!mine) return;
  const health = await ask<{ server: string | null }>('serverHealth');
  const version = health.ok ? health.data.server : null;
  if (!version) {
    if (run === mine) set({ phase: { name: 'restarting' } });
  } else {
    const answer = await ask<ServerUpdateStatus>('serverUpdateStatus');
    if (run !== mine) return;
    const result = answer.ok ? answer.data.result : null;
    if (result && result.finishedAt >= mine.startedAt) {
      finish(outcomeOf(result));
      return;
    }
  }
  if (run !== mine) return;
  if (Math.abs(Date.now() - mine.at) > WAIT_MS) {
    finish(
      version && mine.to && same(version, mine.to)
        ? { name: 'done', version: mine.to }
        : { name: 'silent' },
    );
    return;
  }
  timer = setTimeout(check, POLL_MS);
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
  if (Math.abs(Date.now() - saved.at) > FORGET_MS) {
    local.remove(PREF.serverUpdateRun);
    return;
  }
  run = saved;
  set({ phase: { name: 'starting' } });
  check();
};

/** The confirmed press. */
export const startServerUpdate = async () => {
  if (run) return;
  set({ phase: { name: 'starting' } });
  const answer = await ask<{ running: { startedAt: number; to: string } }>(
    'serverUpdateStart',
  );
  if (answer.ok) {
    follow({ at: Date.now(), ...answer.data.running });
    return;
  }
  // Refused, or the answer got lost: the server knows whether one is running.
  await loadServerUpdate();
  if (!run) {
    set({ phase: { name: 'failed', reason: friendlyError(answer.error) } });
  }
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
  if (timer) clearTimeout(timer);
  timer = null;
  run = null;
  over = null;
  snapshot = EMPTY;
  listeners.clear();
};
