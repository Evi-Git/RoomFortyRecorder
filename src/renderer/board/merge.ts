// [RoomFortyRecorder] Strategy board: putting two officers' changes to one
// value together. Texts and group members are saved whole, so without this the
// last one to save would take the other's words away.
import { valueAt } from '../plans/sync';
import type { CollabOp } from '../plans/model';
import type { MergeUndo } from '../plans/usePlanDoc';
import { BOARD_LIMITS, BoardData } from './model';

/** Words, each space or line break, and chips (`@{id}`). */
const cut = (text: string): string[] =>
  text.match(/@\{[^{}]*\}|\s|[^\s@]+|@/gu) ?? [];

/** The one stretch of `base` that `next` has something else for. */
const editOf = (base: string[], next: string[]) => {
  let at = 0;
  while (at < base.length && at < next.length && base[at] === next[at]) at += 1;
  let tail = 0;
  while (
    tail < base.length - at &&
    tail < next.length - at &&
    base[base.length - 1 - tail] === next[next.length - 1 - tail]
  )
    tail += 1;
  return {
    at,
    end: base.length - tail,
    put: next.slice(at, next.length - tail).join(''),
  };
};

/**
 * `mine` and `theirs` both started from `base`. Changes in different places
 * both stay. In the same place: theirs, with my lines below (`both`), or only
 * theirs.
 */
export const mergeText = (
  base: string,
  mine: string,
  theirs: string,
  both = true,
): string => {
  if (mine === base || mine === theirs) return theirs;
  if (theirs === base) return mine;
  const from = cut(base);
  const a = editOf(from, cut(mine));
  const b = editOf(from, cut(theirs));
  const adds = a.at === a.end && b.at === b.end && a.at === b.at;
  if (adds) {
    // Both added at one spot: who goes on with a line first, then a new line.
    const [one, two] =
      !a.put.startsWith('\n') && b.put.startsWith('\n')
        ? [a.put, b.put]
        : [b.put, a.put];
    // Within a line a space will do; at the end of one each gets their own.
    const inLine = a.at < from.length && from[a.at] !== '\n';
    const gap = inLine ? /\s/u : /\n/u;
    const apart =
      gap.test(one.slice(-1)) || gap.test(two.slice(0, 1)) ? '' : '\n';
    return [
      from.slice(0, a.at).join(''),
      one,
      apart,
      two,
      from.slice(a.at).join(''),
    ].join('');
  }
  if (a.end <= b.at || b.end <= a.at) {
    const [one, two] = a.end <= b.at ? [a, b] : [b, a];
    return [
      from.slice(0, one.at).join(''),
      one.put,
      from.slice(one.end, two.at).join(''),
      two.put,
      from.slice(two.end).join(''),
    ].join('');
  }
  // Whole lines: half a sentence below theirs would say nothing.
  const lines = (text: string) => text.split(/(?<=\n)/);
  const words = editOf(lines(base), lines(mine)).put.trim();
  return both && words ? `${theirs.trimEnd()}\n${words}` : theirs;
};

/** Where the cursor belongs when `was` turns into `next` around it. */
export const cursorIn = (was: string, next: string, at: number) => {
  if (next.startsWith(was.slice(0, at))) return at;
  const rest = was.slice(at);
  return next.endsWith(rest)
    ? next.length - rest.length
    : Math.min(at, next.length);
};

const isList = (v: unknown): v is string[] => Array.isArray(v);
const sameAs = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

const pathOf = (op: CollabOp) => op.path.join('/');
const isPlain = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** The pages (or groups) `ops` would take away with what someone else did to them. */
const keptIn = (
  section: 'pages' | 'groups',
  ops: CollabOp[],
  wroteAt: (op: CollabOp) => unknown,
  doc: BoardData,
) => {
  const goes = new Set(ops.filter((o) => o.op === 'del').map(pathOf));
  const fields =
    section === 'pages'
      ? ['title', 'phase', 'text', 'pic']
      : ['name', 'color', 'who'];
  const isKept = (op: CollabOp) => {
    const id = op.path[1];
    if (op.op !== 'del' || op.path[0] !== section || op.path.length !== 2)
      return false;
    const now: unknown = doc[section][id];
    const was = wroteAt(op);
    if (!isPlain(now) || !isPlain(was)) return false;
    return (
      fields.some((field) => !sameAs(now[field], was[field])) ||
      Object.entries(doc.items).some(
        ([iid, item]) =>
          (section === 'pages'
            ? item.page === id
            : item.kind === 'group' && item.gid === id) &&
          !goes.has(`items/${iid}`),
      )
    );
  };
  return ops.filter(isKept).map((op) => op.path[1]);
};

/** A thing set back whole, with what someone else changed of it since. */
const thingBack = (back: unknown, wrote: unknown, now: unknown) => {
  if (!isPlain(back) || !isPlain(wrote) || !isPlain(now)) return back;
  const theirs = Object.entries(now).filter(
    ([field, v]) =>
      // Where it belongs is what is being undone.
      !['page', 'phase'].includes(field) &&
      sameAs(back[field], wrote[field]) &&
      !sameAs(v, wrote[field]),
  );
  return { ...back, ...Object.fromEntries(theirs) };
};

/** One op of it; null for nothing. `wrote` is undefined for a thing I took away. */
const undoOne = (op: CollabOp, wrote: unknown, doc: BoardData) => {
  if (op.op !== 'set') return op;
  const now = valueAt(doc, op.path);
  const [section, , field] = op.path;
  // To bring back what I took away, unless it is there (again).
  if (wrote === undefined)
    return op.path.length === 2 && now !== undefined ? null : op;
  if (sameAs(now, wrote)) return op;
  const back: unknown = op.value;
  const withValue = (value: unknown) => ({ ...op, value }) as CollabOp;
  if (op.path.length === 2)
    return section === 'items' ? withValue(thingBack(back, wrote, now)) : op;
  if (
    field === 'text' &&
    typeof back === 'string' &&
    typeof wrote === 'string' &&
    typeof now === 'string'
  ) {
    const text = mergeText(wrote, back, now, false);
    const onMap = section === 'items';
    const max = onMap ? BOARD_LIMITS.itemText : BOARD_LIMITS.pageText;
    // The server takes no longer one, nor an empty one on the map.
    return text.length > max || (onMap && !text.trim())
      ? null
      : withValue(text);
  }
  if (field === 'who' && isList(back) && isList(wrote) && isList(now))
    return withValue(
      [
        ...now.filter((cid) => back.includes(cid) || !wrote.includes(cid)),
        ...back.filter((cid) => !wrote.includes(cid) && !now.includes(cid)),
      ].slice(0, BOARD_LIMITS.inGroup),
    );
  return op;
};

/**
 * Undo (or redo) where someone else changed the same after me: only my part
 * goes back, and a page or group they used stays with all that belongs to it.
 */
export const mergeUndo: MergeUndo = (ops, other, board) => {
  const doc = board as BoardData;
  const wroteAt = (op: CollabOp) => {
    const mine = other.find((o) => pathOf(o) === pathOf(op));
    return mine?.op === 'set' ? mine.value : undefined;
  };
  const pages = keptIn('pages', ops, wroteAt, doc);
  const groups = keptIn('groups', ops, wroteAt, doc);
  const asked = ops
    .filter((o) => o.op === 'del' && o.path[0] === 'pages')
    .map((o) => o.path[1]);
  // A phase's shared things stay while a page of it does.
  const phases = Object.entries(doc.pages)
    .filter(([id]) => pages.includes(id) || !asked.includes(id))
    .map(([, page]) => page.phase)
    .filter((phase) => asked.some((id) => doc.pages[id]?.phase === phase));
  const stays = (op: CollabOp) => {
    if (op.op !== 'del' || op.path.length !== 2) return false;
    const [section, id] = op.path;
    if (section === 'pages') return pages.includes(id);
    if (section === 'groups') return groups.includes(id);
    const item = section === 'items' ? doc.items[id] : undefined;
    if (!item) return false;
    return (
      (item.page !== undefined && pages.includes(item.page)) ||
      (item.phase !== undefined && phases.includes(item.phase)) ||
      (item.kind === 'group' && groups.includes(item.gid))
    );
  };
  return ops.flatMap((op) =>
    stays(op) ? [] : (undoOne(op, wroteAt(op), doc) ?? []),
  );
};
