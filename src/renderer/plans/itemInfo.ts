// [RoomFortyRecorder] Cooldown plans: item names, icons and use spells from the
// guild server's item cache (POST /plans/items), kept for the session. Views
// read an immutable snapshot (useSyncExternalStore), so the React Compiler sees
// a new value when an answer arrives.
import React from 'react';
import { getPlanItems, type PlanItemInfo } from './api';

export type ItemLookup = {
  /** 'none' = no id asked; 'missing' = no such item; 'old' = the server has no item route. */
  state: 'none' | 'loading' | 'ready' | 'missing' | 'old' | 'failed';
  info: PlanItemInfo | null;
};

const NONE: ItemLookup = { state: 'none', info: null };
const LOADING: ItemLookup = { state: 'loading', info: null };

/** The server takes at most this many ids a call. */
const BATCH = 50;
/** Waits before asking again while the server is still fetching. */
const RETRY_MS = [1000, 2000, 4000, 8000];

let cache: ReadonlyMap<number, ItemLookup> = new Map();
const asked = new Set<number>();
const wanted = new Set<number>();
const tries = new Map<number, number>();
const listeners = new Set<() => void>();
let scheduled = false;

/** How long after a failed lookup it is asked again, doubling each time. */
const FAILED_MS = 60000;
const FAILED_MAX_MS = 15 * 60000;
let failedWait = FAILED_MS;
let again: ReturnType<typeof setTimeout> | null = null;

/** Offline or a busy server passes: ask again while something shows items. */
const armRetry = () => {
  if (again || !listeners.size) return;
  if (![...cache.values()].some((v) => v.state === 'failed')) return;
  again = setTimeout(() => {
    again = null;
    failedWait = Math.min(failedWait * 2, FAILED_MAX_MS);
    retryItems(['failed']);
  }, failedWait);
};

const stopRetry = () => {
  if (again) clearTimeout(again);
  again = null;
};

const publish = (entries: [number, ItemLookup][]) => {
  if (!entries.length) return;
  if (entries.some(([, v]) => v.state === 'ready')) failedWait = FAILED_MS;
  cache = new Map([...cache, ...entries]);
  listeners.forEach((fn) => fn());
  armRetry();
};

const schedule = () => {
  if (scheduled || !wanted.size) return;
  scheduled = true;
  setTimeout(flush, 0);
};

const later = (ids: number[]) => {
  const given: [number, ItemLookup][] = [];
  const again = new Map<number, number[]>();
  ids.forEach((id) => {
    const n = tries.get(id) ?? 0;
    if (n >= RETRY_MS.length) {
      given.push([id, { state: 'failed', info: null }]);
      return;
    }
    tries.set(id, n + 1);
    again.set(RETRY_MS[n], [...(again.get(RETRY_MS[n]) ?? []), id]);
  });
  again.forEach((list, ms) =>
    setTimeout(() => {
      list.forEach((id) => wanted.add(id));
      schedule();
    }, ms),
  );
  publish(given);
};

const ask = async (ids: number[]) => {
  const answer = await getPlanItems(ids);
  if (!answer.ok) {
    const state = answer.status === 404 ? 'old' : 'failed';
    publish(ids.map((id) => [id, { state, info: null }]));
    return;
  }
  const { items, pending, failed } = answer.data;
  const done: [number, ItemLookup][] = [];
  const waiting: number[] = [];
  ids.forEach((id) => {
    const info = items?.[String(id)];
    if (info) done.push([id, { state: 'ready', info }]);
    else if (failed?.includes(id))
      done.push([id, { state: 'failed', info: null }]);
    else if (pending > 0) waiting.push(id);
    else done.push([id, { state: 'missing', info: null }]);
  });
  publish(done);
  later(waiting);
};

function flush() {
  scheduled = false;
  const ids = [...wanted];
  wanted.clear();
  for (let i = 0; i < ids.length; i += BATCH) ask(ids.slice(i, i + BATCH));
}

const want = (id: number) => {
  if (asked.has(id)) return;
  asked.add(id);
  wanted.add(id);
  schedule();
};

/** Ask again for the ones that couldn't be fetched (the picker opening). */
export const retryItems = (states = ['failed', 'old']) => {
  const stale = [...cache]
    .filter(([, v]) => states.includes(v.state))
    .map(([id]) => id);
  if (!stale.length) return;
  const next = new Map(cache);
  stale.forEach((id) => {
    next.delete(id);
    asked.delete(id);
    tries.delete(id);
  });
  cache = next;
  listeners.forEach((fn) => fn());
  stale.forEach(want);
};

/** Forget every answer (tests). */
export const forgetItems = () => {
  stopRetry();
  failedWait = FAILED_MS;
  cache = new Map();
  asked.clear();
  wanted.clear();
  tries.clear();
  listeners.forEach((fn) => fn());
};

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  armRetry();
  return () => {
    listeners.delete(fn);
    if (!listeners.size) stopRetry();
  };
};
const snapshot = () => cache;

const lookupIn = (
  map: ReadonlyMap<number, ItemLookup>,
  itemId: number | undefined,
) => (itemId === undefined ? NONE : (map.get(itemId) ?? LOADING));

/** Many items at once: `get(id)` is each one's lookup so far. */
export const useItems = (itemIds: readonly (number | undefined)[]) => {
  const map = React.useSyncExternalStore(subscribe, snapshot);
  const key = [...new Set(itemIds.filter((id) => id !== undefined))].join(',');
  React.useEffect(() => {
    key.split(',').filter(Boolean).map(Number).forEach(want);
  }, [key]);
  return {
    get: (itemId: number | undefined) => lookupIn(map, itemId),
  };
};

export const useItem = (itemId: number | undefined): ItemLookup =>
  useItems([itemId]).get(itemId);
