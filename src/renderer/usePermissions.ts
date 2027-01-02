import React from 'react';
import { subscribeLive } from './liveEvents';

/**
 * [RoomFortyRecorder] What the signed-in person can do, from the guild
 * server (guild-cloud-server/permissions.mjs). Shared by every component;
 * refreshed every minute, on the server's live "permissions" event, and after "view as" changes.
 */

export type Permissions = {
  owner: boolean;
  viewAs: string | null;
  /** The viewed rank's name (server 1.9.188+); the id is only a slug. */
  viewAsName?: string | null;
  roles: string[];
  can: Record<string, boolean>;
  /** Rank ids, highest first, and the owner's per-person overrides (server v2). */
  buckets?: string[];
  overrides?: Record<string, boolean>;
};

type Response<T> = { ok: true; data: T } | { ok: false; error: string };

const ipc = window.electron.ipcRenderer;

let current: Permissions | null = null;
const listeners = new Set<() => void>();
let pollTimer: ReturnType<typeof setInterval> | null = null;
let stopLive: (() => void) | null = null;
let inFlight: Promise<void> | null = null;
// Bumped by every answer that is published, so a refresh that was asked
// before it (a slow "who am I" after "view as") doesn't overwrite it.
let published = 0;
// A live "permissions changed" event arrived while an answer was on its way:
// that answer may predate the change, so ask once more when it lands.
let askAgain = false;

const publish = (next: Permissions | null) => {
  published += 1;
  current = next;
  listeners.forEach((listener) => listener());
};

export const refreshPermissions = () => {
  const askedAt = published;
  inFlight ??= (
    ipc.invoke('pullDesk', [{ action: 'permissionsMe' }]) as Promise<
      Response<Permissions>
    >
  )
    .then((response) => {
      if (published !== askedAt) return;
      // An older server (no permissions yet): leave everything visible.
      publish(response.ok ? response.data : null);
    })
    .catch(() => {
      if (published === askedAt) publish(null);
    })
    .finally(() => {
      inFlight = null;
      if (askAgain) {
        askAgain = false;
        refreshPermissions();
      }
    });
  return inFlight;
};

/** The server says this person's permissions changed (or they were signed out). */
const onLive = ({ event, data }: { event: string; data?: unknown }) => {
  // Asked before we were connected (a cold start): the answer comes now.
  const connected =
    !current &&
    event === 'liveStatus' &&
    (data as { state?: string } | null)?.state === 'open';
  if (
    event !== 'permissions' &&
    event !== 'signedOut' &&
    event !== 'resync' &&
    !connected
  )
    return;
  if (inFlight) askAgain = true;
  else refreshPermissions();
};

const subscribe = (listener: () => void) => {
  const first = listeners.size === 0;
  listeners.add(listener);
  if (first) {
    if (!current) refreshPermissions();
    // The 60 s poll stays as the fallback (and the only path on an old server).
    pollTimer = setInterval(refreshPermissions, 60000);
    stopLive = subscribeLive(onLive);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      if (pollTimer !== null) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
      stopLive?.();
      stopLive = null;
    }
  };
};

const getSnapshot = () => current;

/** Switch "view as rank" (owner only; the value is a rank id); null goes back to yourself. */
let viewAsSeq = 0;

export const setViewAs = async (role: string | null) => {
  // Two switches in a row (e.g. a role, then "back to yourself"): only the
  // last one's answer is shown.
  viewAsSeq += 1;
  const mine = viewAsSeq;
  const response = (await ipc.invoke('pullDesk', [
    { action: 'setViewAs', role },
  ])) as Response<Permissions>;
  if (response.ok && mine === viewAsSeq) publish(response.data);
  return response;
};

/**
 * True unless the server says no. Before it answers (or on an older
 * server) everything stays visible, as before.
 */
export const allows = (p: Permissions | null, key: string) =>
  !p || p.can[key] !== false;

export const usePermissions = () =>
  React.useSyncExternalStore(subscribe, getSnapshot);
