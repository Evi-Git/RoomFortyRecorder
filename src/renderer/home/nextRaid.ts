// [RoomFortyRecorder] Home "Next raid" card, the pure parts (wave 4): which
// night is next, how to say when it is, who is out and whether I may
// post. No React. Tested in nextRaid.test.ts.
import type { Night } from '../calendar/model';
import {
  myAnswerAccess,
  signupsReason,
  type PersonRow,
} from '../calendar/month/logic';

/** How far ahead the card looks. */
export const LOOK_AHEAD_DAYS = 14;
const HOUR = 3600000;
const MINUTE = 60000;

export type NextNight = {
  /** The next night that is still on (null when there is none in range). */
  next: Night | null;
  /** The very next night, when it is cancelled (the card says so). */
  cancelled: Night | null;
};

/**
 * The next night that hasn't ended (`endAt > now`), skipping cancelled ones.
 * When the very next night is cancelled it is returned as `cancelled` too,
 * so the card can say "Wednesday's raid is cancelled" above the one after.
 * `nights` may be in any order.
 */
export const pickNextNight = (nights: readonly Night[], now: number) => {
  const open = nights
    .filter((n) => n.endAt > now)
    .sort((a, b) => a.startAt - b.startAt || (a.id < b.id ? -1 : 1));
  const first = open[0] ?? null;
  const out: NextNight = {
    next: open.find((n) => !n.cancelled) ?? null,
    cancelled: first?.cancelled ? first : null,
  };
  return out;
};

const localDay = (ms: number) => {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * "Under way", "in 40 minutes", "in 3 hours", "tonight", "tomorrow", "in 4
 * days" (the viewer's own calendar days). A night further away than today
 * but with its start under 6 hours away still reads as hours.
 */
export const whenLabel = (
  night: Pick<Night, 'startAt' | 'endAt'>,
  now: number,
): string => {
  if (now >= night.startAt) return 'Under way now';
  const away = night.startAt - now;
  if (away < HOUR)
    return `in ${plural(Math.max(1, Math.ceil(away / MINUTE)), 'minute')}`;
  if (away < 6 * HOUR) return `in ${plural(Math.round(away / HOUR), 'hour')}`;
  const days = Math.round((localDay(night.startAt) - localDay(now)) / 86400000);
  if (days <= 0)
    return new Date(night.startAt).getHours() >= 17 ? 'tonight' : 'today';
  if (days === 1) return 'tomorrow';
  return `in ${days} days`;
};

/** "Wednesday" for the viewer's own date of the start. */
export const weekdayName = (ms: number): string =>
  new Date(ms).toLocaleDateString('en-US', { weekday: 'long' });

/** "Wednesday's raid is cancelled". */
export const cancelledLine = (night: Pick<Night, 'startAt'>): string =>
  `${weekdayName(night.startAt)}'s raid is cancelled`;

/** How many names the card lists before "+N more". */
export const OUT_SHOWN = 8;

/** Who to name on the card: everyone Out, then everyone Late. */
export const whoIsOut = (
  people: readonly PersonRow[],
): { shown: PersonRow[]; more: number } => {
  const all = [
    ...people.filter((p) => p.posted === 'out'),
    ...people.filter((p) => p.posted === 'late'),
  ];
  return {
    shown: all.slice(0, OUT_SHOWN),
    more: Math.max(0, all.length - OUT_SHOWN),
  };
};

export type MyAnswer = {
  /** May I post (for myself) now? */
  open: boolean;
  /** Why not, in a few words ('' when open). */
  reason: string;
  /** I have no roster card. */
  noCard: boolean;
};

/**
 * Whether the viewer may post for their own card on this night (the Calendar
 * tab's rule), once the week's document has loaded.
 */
export const myAnswerState = (
  night: Night,
  me: { pid: string | null; calendarEdit: boolean },
  now: number,
  signups: 'loading' | 'ready' | 'failed' = 'ready',
): MyAnswer => {
  if (!me.pid) return { open: false, reason: '', noCard: true };
  const waiting = signupsReason(signups);
  if (waiting) return { open: false, reason: waiting, noCard: false };
  const { ok, reason } = myAnswerAccess(night, now, me);
  return { open: ok, reason, noCard: false };
};

/** Are post outs and time away loaded, so the list means something? */
export const answersReady = (
  signups: 'loading' | 'ready' | 'failed',
  away: 'loading' | 'ready' | 'failed',
): boolean => signups === 'ready' && away === 'ready';
