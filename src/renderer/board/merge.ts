// [RoomFortyRecorder] Strategy board: putting two officers' changes to one
// value together. Texts and group members are saved whole, so without this the
// last one to save would take the other's words away.
import type { CollabOp } from '../plans/model';
import { BOARD_LIMITS } from './model';

/** Words, the space between them, and chips (`@{id}`). */
const cut = (text: string): string[] =>
  text.match(/@\{[^{}]*\}|\s+|[^\s@]+|@/gu) ?? [];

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
  const same = a.at === b.at && a.end === b.end && a.at === a.end;
  if (!same && (a.end <= b.at || b.end <= a.at)) {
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

const isList = (v: unknown): v is string[] => Array.isArray(v);

/**
 * Undo (or redo) of `op` when someone else changed the same value after me:
 * only my part goes back. `wrote` is what I had put there, `now` what is there.
 */
export const mergeUndo = (
  op: CollabOp & { op: 'set' },
  wrote: unknown,
  now: unknown,
): unknown => {
  const back: unknown = op.value;
  const field = op.path[2];
  if (op.path.length !== 3) return back;
  if (
    field === 'text' &&
    typeof back === 'string' &&
    typeof wrote === 'string' &&
    typeof now === 'string'
  )
    return mergeText(wrote, back, now, false);
  if (field === 'who' && isList(back) && isList(wrote) && isList(now))
    return [
      ...now.filter((id) => back.includes(id) || !wrote.includes(id)),
      ...back.filter((id) => !wrote.includes(id) && !now.includes(id)),
    ].slice(0, BOARD_LIMITS.inGroup);
  return back;
};
