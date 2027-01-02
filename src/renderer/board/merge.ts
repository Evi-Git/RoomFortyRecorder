// [RoomFortyRecorder] Strategy board: putting two officers' changes to one
// value together. Texts and group members are saved whole, so without this the
// last one to save would take the other's words away.
import { valueAt } from '../plans/sync';
import type { MergeUndo } from '../plans/usePlanDoc';
import { BOARD_LIMITS, BoardData, BoardPage } from './model';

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

/**
 * Did someone save over `mine` (made from `before`) without having seen it?
 * Two saves can cross on their way: the second one is then all there is.
 */
export const isLostIn = (before: string, mine: string, now: string) => {
  const to = cut(mine);
  const { at, put } = editOf(cut(before), to);
  // With a few words before it: "a" alone would be found anywhere.
  const near = to.slice(Math.max(0, at - 6), at).join('');
  return put.trim() !== '' && !now.includes(`${near}${put}`.trim());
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

/**
 * Undo (or redo) where someone else changed the same after me: only my part
 * goes back (`MergeUndo`).
 */
export const mergeUndo: MergeUndo = (op, wrote, doc, ops) => {
  const now = valueAt(doc, op.path);
  const [section, id, field] = op.path;
  if (op.op === 'del' && section === 'pages' && op.path.length === 2) {
    // A page I added stays when someone else has put something on it.
    const items = Object.entries((doc as BoardData).items);
    const theirs = items.some(
      ([iid, item]) =>
        item.page === id &&
        !ops.some((o) => o.op === 'del' && o.path.join('/') === `items/${iid}`),
    );
    const is = now as BoardPage | undefined;
    const was = wrote as BoardPage | undefined;
    const changed =
      !!is && !!was && (is.text !== was.text || is.title !== was.title);
    return theirs || changed ? null : op;
  }
  if (op.op !== 'set') return op;
  // To bring back what I took away, unless it is there (again).
  if (wrote === undefined)
    return op.path.length === 2 && now !== undefined ? null : op;
  if (op.path.length !== 3 || sameAs(now, wrote)) return op;
  const back: unknown = op.value;
  if (
    field === 'text' &&
    typeof back === 'string' &&
    typeof wrote === 'string' &&
    typeof now === 'string'
  )
    return { ...op, value: mergeText(wrote, back, now, false) };
  if (field === 'who' && isList(back) && isList(wrote) && isList(now))
    return {
      ...op,
      value: [
        ...now.filter((cid) => back.includes(cid) || !wrote.includes(cid)),
        ...back.filter((cid) => !wrote.includes(cid) && !now.includes(cid)),
      ].slice(0, BOARD_LIMITS.inGroup),
    };
  return op;
};
