// [RoomFortyRecorder] Home "Next raid" card, the pure parts (wave 4): which
// night is next, how to say when it is, the team's counts and whether I may
// answer. No React. Tested in nextRaid.test.ts.
import {
  answerOpen,
  SIGNUP_STATUSES,
  statusFor,
  type AwayData,
  type Night,
  type ShownStatus,
  type SignupsData,
} from '../calendar/model';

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

export type Counts = Record<ShownStatus, number>;
export const COUNT_ORDER: readonly ShownStatus[] = [
  ...SIGNUP_STATUSES,
  'pending',
];

/** The team's answers for one night, over `pids` (time away counts as Absent). */
export const countsFor = (
  night: Pick<Night, 'id' | 'date'>,
  pids: readonly string[],
  signups: SignupsData | null | undefined,
  away: AwayData | null | undefined,
): Counts => {
  const out: Counts = {
    present: 0,
    late: 0,
    tentative: 0,
    standby: 0,
    absent: 0,
    pending: 0,
  };
  pids.forEach((pid) => {
    out[statusFor(night, pid, signups, away).status] += 1;
  });
  return out;
};

export type MyAnswer = {
  /** May I change my answer (or anyone's) now? */
  open: boolean;
  /** Why not, in a few words ('' when open). */
  reason: string;
  /** I have no roster card (an officer can still answer for others). */
  noCard: boolean;
};

/**
 * Whether the viewer may answer for their own card on this night. Raiders:
 * only before it starts and not when cancelled; officers any time. Without a
 * card there is nothing to answer for.
 */
export const myAnswerState = (
  night: Night,
  me: { pid: string | null; calendarEdit: boolean },
  now: number,
  /** The night's signups document: answers wait until it has loaded. */
  signups: 'loading' | 'ready' | 'failed' = 'ready',
): MyAnswer => {
  if (!me.pid) return { open: false, reason: '', noCard: true };
  if (signups === 'loading')
    return { open: false, reason: 'Loading signups…', noCard: false };
  if (signups === 'failed')
    return {
      open: false,
      reason: "Couldn't load this week's signups",
      noCard: false,
    };
  // Officers may answer any time, also on a cancelled night (as on the Calendar tab).
  if (me.calendarEdit) return { open: true, reason: '', noCard: false };
  if (night.cancelled)
    return { open: false, reason: 'This night is cancelled', noCard: false };
  if (answerOpen(night, now)) return { open: true, reason: '', noCard: false };
  return {
    open: false,
    reason: 'Answers closed when the night started',
    noCard: false,
  };
};

/** The note an answer keeps when only its status changes ('' for time away). */
export const keptNote = (
  mine: { note: string; away: boolean } | null | undefined,
): string => (mine && !mine.away ? mine.note : '');

/** Are the team's answers (signups and time away) loaded, so counts mean something? */
export const answersReady = (
  signups: 'loading' | 'ready' | 'failed',
  away: 'loading' | 'ready' | 'failed',
): boolean => signups === 'ready' && away === 'ready';
