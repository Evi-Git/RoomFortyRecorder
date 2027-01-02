// [RoomFortyRecorder] Keeping one shared plan in step with the guild server,
// without React (tested in PlansSync.test.ts). usePlanDoc.ts drives it.
//
// `base` is the server's document at `version`, as far as we know it.
// `pending` are our own batches not yet seen back from the server, in the
// order we made them; the first one may be on its way. What the page shows
// is `viewOf(state, type)`: base with pending applied on top, so our own edits
// show at once and someone else's edits land underneath them (last writer
// wins per path, as on the server).
import type { CollabOp, PlanData } from './model';

export type Batch = {
  opId: string;
  ops: CollabOp[];
  /** Undo, redo, a later split batch: edits to removed items are left out. */
  skipGone?: boolean;
};

/** One accepted batch, as `GET .../ops?since=` and the live `doc` event carry it. */
export type ServerBatch = {
  version: number;
  ops: CollabOp[];
  opId: string;
  by?: { discordId: string; userName: string };
  at?: number;
};

export type SyncState<T = PlanData> = {
  base: T;
  version: number;
  pending: Batch[];
  /** opId -> the version the server gave it (POST answered, not seen back yet). */
  accepted: Record<string, number>;
};

const isPlain = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);

// Copy-on-write, as collab.mjs `applyOp`: a non-object on the way is replaced.
const setAt = (
  node: unknown,
  path: string[],
  i: number,
  fn: (old: unknown) => unknown,
): Record<string, unknown> => {
  const base = isPlain(node) ? node : {};
  const key = path[i];
  if (i === path.length - 1) return { ...base, [key]: fn(base[key]) };
  return { ...base, [key]: setAt(base[key], path, i + 1, fn) };
};

const delAt = (node: unknown, path: string[], i = 0): unknown => {
  if (!isPlain(node) || !Object.hasOwn(node, path[i])) return node;
  const copy = { ...node };
  if (i === path.length - 1) delete copy[path[i]];
  else copy[path[i]] = delAt(node[path[i]], path, i + 1);
  return copy;
};

/** Apply one op the way the server does. Never throws. */
export const applyOp = <T>(root: T, op: CollabOp): T => {
  if (op.op === 'del') return delAt(root, op.path) as T;
  if (op.op === 'set') {
    const value = structuredClone(op.value);
    return setAt(root, op.path, 0, () => value) as T;
  }
  return setAt(root, op.path, 0, (old) => {
    const base = typeof old === 'number' && Number.isFinite(old) ? old : 0;
    return base + op.by;
  }) as T;
};

export const applyOps = <T>(root: T, ops: readonly CollabOp[]): T =>
  ops.reduce((acc, op) => applyOp(acc, op), root);

/** The value at `path`, or undefined. */
export const valueAt = (root: unknown, path: readonly string[]): unknown => {
  let node: unknown = root;
  for (const key of path) {
    if (!isPlain(node) || !Object.hasOwn(node, key)) return undefined;
    node = node[key];
  }
  return node;
};

/**
 * The ops that undo `ops` when applied after them, worked out against the
 * document they were applied to (`before`).
 */
export const inverseOps = (
  before: unknown,
  ops: readonly CollabOp[],
): CollabOp[] => {
  const out: CollabOp[] = [];
  let doc = before;
  for (const op of ops) {
    if (op.op === 'inc') {
      out.push({ op: 'inc', path: op.path, by: -op.by });
    } else {
      const old = valueAt(doc, op.path);
      out.push(
        old === undefined
          ? { op: 'del', path: op.path }
          : { op: 'set', path: op.path, value: structuredClone(old) },
      );
    }
    doc = applyOp(doc, op);
  }
  return out.reverse();
};

export const initialSync = <T = PlanData>(
  base: T,
  version: number,
): SyncState<T> => ({
  base,
  version,
  pending: [],
  accepted: {},
});

/**
 * Per document type, the things the server creates only whole (`*` is any id):
 * it refuses a deeper path, such as one field, when the thing isn't there.
 * A wishlist character and each of its items are two such levels. Everywhere
 * else (marks, signup nights) setting a value may create its parents.
 */
const WHOLE_ITEMS: Record<string, readonly (readonly string[])[]> = {
  plan: [
    ['rows', '*'],
    ['cds', '*'],
    ['notes', '*'],
    ['abilities', '*'],
  ],
  roster: [
    ['players', '*'],
    ['chars', '*'],
  ],
  setup: [
    ['bosses', '*'],
    ['seats', '*', '*'],
  ],
  calendar: [['schedules', '*']],
  auras: [
    ['rules', '*'],
    ['pictures', '*'],
  ],
  boards: [
    ['pages', '*'],
    ['items', '*'],
    ['groups', '*'],
  ],
  wishlist: [
    ['chars', '*'],
    ['chars', '*', 'items', '*'],
  ],
};

/**
 * In a strategy guide: a new thing for a page or of a group that's gone, or a
 * new place for one that someone else has made shared (or not shared).
 */
const isLost = (doc: unknown, op: CollabOp, type: string) => {
  if (type !== 'boards' || op.op !== 'set') return false;
  if (op.path[0] !== 'items') return false;
  if (op.path.length === 3) {
    const item = valueAt(doc, op.path.slice(0, 2));
    return (
      ['page', 'phase'].includes(op.path[2]) &&
      item !== undefined &&
      !Object.hasOwn(item as object, op.path[2])
    );
  }
  const { page, kind, gid } = op.value as unknown as Record<string, string>;
  const gone = (section: string, id: string) =>
    valueAt(doc, [section, id]) === undefined;
  return (
    (page !== undefined && gone('pages', page)) ||
    (kind === 'group' && gone('groups', gid))
  );
};

/** Would `op` leave a half-made item (part of something that's gone)? */
const isHalfMade = (doc: unknown, op: CollabOp, type: string) =>
  isLost(doc, op, type) ||
  (op.op !== 'del' &&
    Object.hasOwn(WHOLE_ITEMS, type) &&
    WHOLE_ITEMS[type].some(
      (pattern) =>
        op.path.length > pattern.length &&
        pattern.every((key, i) => key === '*' || key === op.path[i]) &&
        valueAt(doc, op.path.slice(0, pattern.length)) === undefined,
    ));

const applyWhole = <T>(root: T, ops: readonly CollabOp[], type: string): T =>
  ops.reduce(
    (doc, op) => (isHalfMade(doc, op, type) ? doc : applyOp(doc, op)),
    root,
  );

/**
 * What the page shows. A waiting change to an item someone else has removed
 * is left out (the server is about to refuse it): drawing an item with one
 * field would crash the page.
 */
export const viewOf = <T = PlanData>(state: SyncState<T>, type: string): T =>
  applyWhole(
    state.base,
    state.pending.flatMap((batch) => batch.ops),
    type,
  );

/** `ops` without those for something that isn't in `root` any more. */
export const withoutGone = (
  root: unknown,
  ops: readonly CollabOp[],
  type: string,
): CollabOp[] => {
  let doc = root;
  return ops.filter((op) => {
    if (isHalfMade(doc, op, type)) return false;
    if (op.op === 'del' && valueAt(doc, op.path) === undefined) return false;
    doc = applyOp(doc, op);
    return true;
  });
};

/**
 * A `skipGone` batch about to be sent, without its edits to items someone else
 * has removed, so the server doesn't refuse the rest with them. Dropped when
 * nothing is left; the same state when there is nothing to leave out.
 */
export const dropGone = <T>(
  state: SyncState<T>,
  type: string,
  opId: string,
): SyncState<T> => {
  const i = state.pending.findIndex((p) => p.opId === opId);
  const batch = state.pending[i];
  if (!batch?.skipGone) return state;
  const doc = applyWhole(
    state.base,
    state.pending.slice(0, i).flatMap((p) => p.ops),
    type,
  );
  const ops = withoutGone(doc, batch.ops, type);
  if (ops.length === batch.ops.length) return state;
  const pending = [...state.pending];
  pending.splice(i, 1, ...(ops.length ? [{ ...batch, ops }] : []));
  return { ...state, pending };
};

/** Drop pending batches the base already holds (accepted at a version <= base's). */
const settle = <T>(state: SyncState<T>): SyncState<T> => {
  let { pending } = state;
  const accepted = { ...state.accepted };
  while (pending.length) {
    const v = accepted[pending[0].opId];
    if (v === undefined || v > state.version) break;
    delete accepted[pending[0].opId];
    pending = pending.slice(1);
  }
  return pending === state.pending ? state : { ...state, pending, accepted };
};

export const queue = <T>(state: SyncState<T>, batch: Batch): SyncState<T> => ({
  ...state,
  pending: [...state.pending, batch],
});

/**
 * A batch from the server (live event or catch-up). Returns the new state and
 * whether versions were skipped (then ask `since` = state.version).
 */
export const receive = <T>(
  state: SyncState<T>,
  batch: ServerBatch,
): { state: SyncState<T>; gap: boolean } => {
  if (batch.version <= state.version) return { state, gap: false };
  if (batch.version > state.version + 1) return { state, gap: true };
  let next: SyncState<T> = {
    ...state,
    base: applyOps(state.base, batch.ops),
    version: batch.version,
  };
  const mine = next.pending.findIndex((p) => p.opId === batch.opId);
  if (mine !== -1) {
    const accepted = { ...next.accepted };
    delete accepted[batch.opId];
    next = {
      ...next,
      pending: next.pending.filter((_, i) => i !== mine),
      accepted,
    };
  }
  return { state: settle(next), gap: false };
};

/**
 * Our POST was accepted at `version`. Applied straight away when nothing came
 * between; otherwise it waits for the live echo or a catch-up (`gap`).
 */
export const accept = <T>(
  state: SyncState<T>,
  opId: string,
  version: number,
): { state: SyncState<T>; gap: boolean } => {
  const batch = state.pending.find((p) => p.opId === opId);
  if (!batch) return { state, gap: false };
  if (version <= state.version) {
    // Already part of base (a catch-up got there first).
    return {
      state: settle({
        ...state,
        accepted: { ...state.accepted, [opId]: version },
      }),
      gap: false,
    };
  }
  if (version > state.version + 1) {
    // Others' batches came first: remember ours, and catch up.
    return {
      state: { ...state, accepted: { ...state.accepted, [opId]: version } },
      gap: true,
    };
  }
  return receive(state, { version, ops: batch.ops, opId });
};

/** The server refused this batch: drop it and everything queued after it. */
export const refuse = <T>(state: SyncState<T>, opId: string): SyncState<T> => {
  const i = state.pending.findIndex((p) => p.opId === opId);
  if (i === -1) return state;
  const accepted = { ...state.accepted };
  state.pending.slice(i).forEach((p) => delete accepted[p.opId]);
  return { ...state, pending: state.pending.slice(0, i), accepted };
};

/** A fresh copy of the whole document (after a `reset` or a reload); an older one is ignored. */
export const rebase = <T>(
  state: SyncState<T>,
  base: T,
  version: number,
): SyncState<T> => {
  if (version < state.version) return state;
  return settle({ ...state, base, version });
};

/**
 * The server lost its newest changes (a crash, a restored backup) and is at
 * an older version than ours: take its copy as it is. Batches we hadn't seen
 * back go out again on top (their opIds make a repeat harmless).
 */
export const restart = <T>(
  state: SyncState<T>,
  base: T,
  version: number,
): SyncState<T> => ({ ...state, base, version, accepted: {} });
