// [RoomFortyRecorder] Calendar tab (wave 4): the pure rules behind the month
// grid, the night detail, bulk signup and time away. No React here, so it is
// unit tested (src/__tests__/renderer/calendar/month.test.ts).
//
// Weeks start on Sunday (monthGrid in logs/nightCalendar.ts).
import {
  addDays,
  CalendarDay,
  dateKey,
  monthGrid,
  parseKey,
} from '../../logs/nightCalendar';
import type { RosterPlayer } from '../../roster/model';
import { ROLES } from '../../roster/model';
import {
  Away,
  AwayData,
  CALENDAR_LIMITS,
  dateOk,
  Night,
  ShownStatus,
  SignupsData,
  SIGNUP_STATUSES,
  statusFor,
  answerOpen,
  addAway,
  CollabOp,
  setAnswer,
  SignupStatus,
} from '../model';
import { cleanNote } from '../format';

/** useSignupsWeeks opens at most this many raid weeks (useCalendar.ts MAX_WEEKS). */
const WEEK_SLOTS = 7;

/** The status groups of the night detail, in the order they are listed. */
export const GROUP_ORDER: readonly ShownStatus[] = [
  ...SIGNUP_STATUSES,
  'pending',
];

/** "2026-12-05" → "2026-12-01" (the month key kept in session state). */
export const monthKeyOf = (date: string): string => `${date.slice(0, 7)}-01`;

export type MonthView = {
  /** Rows of 7 days (Sunday first). */
  weeks: CalendarDay[][];
  /** Nights starting in [fromMs, toMs) are the ones the grid can show. */
  fromMs: number;
  toMs: number;
};

/** The viewer's date (yyyy-mm-dd) at `ms`: the clock the night's time shows. */
export const localDateOf = (ms: number): string => dateKey(new Date(ms));
/** The start of the viewer's day `date`. */
export const localMidnight = (date: string): number => {
  const d = parseKey(date);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};

/**
 * The grid of the month holding `monthKey`, and the time range it covers on
 * the viewer's clock (nights sit in the cell of their local start date).
 */
export const monthView = (
  monthKey: string,
  startOfDay: (date: string) => number = localMidnight,
): MonthView => {
  const weeks = monthGrid(monthKey);
  const first = weeks[0][0].date;
  const last = weeks[weeks.length - 1][6].date;
  return {
    weeks,
    fromMs: startOfDay(first),
    toMs: startOfDay(addDays(last, 1)),
  };
};

/** Nights grouped by the viewer's date of their start. */
export const nightsByDate = (
  nights: Night[],
  dateOf: (ms: number) => string = localDateOf,
): Record<string, Night[]> => {
  const out: Record<string, Night[]> = {};
  nights.forEach((n) => {
    (out[dateOf(n.startAt)] ??= []).push(n);
  });
  return out;
};

/** The raid weeks the nights belong to, in order. */
export const weeksOf = (nights: readonly Pick<Night, 'week'>[]): string[] => [
  ...new Set(nights.map((n) => n.week)),
];
export const weeksFit = (nights: readonly Pick<Night, 'week'>[]): boolean =>
  weeksOf(nights).length <= WEEK_SLOTS;

/** Nights in the shown month only (not the days of the neighbouring months). */
export const nightsInMonth = (
  nights: Night[],
  monthKey: string,
  dateOf: (ms: number) => string = localDateOf,
): Night[] =>
  nights.filter((n) => dateOf(n.startAt).startsWith(monthKey.slice(0, 7)));

/** Why a week's answers can't be sent yet ('' when its document is ready). */
export const signupsReason = (status: string | undefined): string => {
  if (status === 'ready') return '';
  if (status === 'loading') return 'Loading signups…';
  return "Couldn't load this week's signups.";
};

/** Why a night can't be picked for a bulk signup ('' when it can). */
export const pickReason = (
  night: Night,
  now: number,
  status: string | undefined,
): string => {
  if (night.cancelled) return 'Cancelled';
  if (now >= night.startAt) return 'Already started';
  return signupsReason(status);
};

/**
 * The night to show first: the next one that has not ended (cancelled ones
 * only when nothing else is left), else the last one in the list.
 */
export const defaultNightId = (nights: Night[], now: number): string | null => {
  if (!nights.length) return null;
  const live = nights.filter((n) => n.endAt > now);
  const next = live.find((n) => !n.cancelled) ?? live[0];
  return (next ?? nights[nights.length - 1]).id;
};

// ---- who may answer ----------------------------------------------------------------

export type AnswerAccess = { ok: boolean; reason: string };

/** May the viewer set their own answer for this night? */
export const myAnswerAccess = (
  night: Night,
  now: number,
  me: { pid: string | null; calendarEdit: boolean },
): AnswerAccess => {
  if (!me.pid)
    return { ok: false, reason: 'Claim your spot on the roster first.' };
  if (me.calendarEdit) return { ok: true, reason: '' };
  if (night.cancelled) return { ok: false, reason: 'This night is cancelled.' };
  if (!answerOpen(night, now))
    return { ok: false, reason: 'This night has already started.' };
  return { ok: true, reason: '' };
};

// ---- people ------------------------------------------------------------------------

export type PersonRow = {
  pid: string;
  name: string;
  role: RosterPlayer['role'];
  status: ShownStatus;
  note: string;
  away: boolean;
};

const roleRank = (role: string) => {
  const i = (ROLES as readonly string[]).indexOf(role);
  return i < 0 ? ROLES.length : i;
};

/** The roster's cards, ordered by role, then `order`, then name. */
export const sortedPlayers = (
  players: Record<string, RosterPlayer>,
): [string, RosterPlayer][] =>
  Object.entries(players)
    .filter(([, p]) => p)
    .sort(
      (a, b) =>
        roleRank(a[1].role) - roleRank(b[1].role) ||
        a[1].order - b[1].order ||
        a[1].name.localeCompare(b[1].name),
    );

/** Every card's answer for a night. */
export const peopleFor = (
  night: Night,
  players: Record<string, RosterPlayer>,
  signups: SignupsData | null | undefined,
  away: AwayData | null | undefined,
): PersonRow[] =>
  sortedPlayers(players).map(([pid, p]) => {
    const s = statusFor(night, pid, signups, away);
    return {
      pid,
      name: p.name,
      role: p.role,
      status: s.status,
      note: s.note,
      away: s.away,
    };
  });

/** People grouped by status, in GROUP_ORDER (every group present, maybe empty). */
export const groupByStatus = (
  people: PersonRow[],
): { status: ShownStatus; people: PersonRow[] }[] =>
  GROUP_ORDER.map((status) => ({
    status,
    people: people.filter((p) => p.status === status),
  }));

export type Counts = Record<ShownStatus, number>;

export const countStatuses = (people: PersonRow[]): Counts => {
  const out: Counts = {
    present: 0,
    late: 0,
    tentative: 0,
    standby: 0,
    absent: 0,
    pending: 0,
  };
  people.forEach((p) => {
    out[p.status] += 1;
  });
  return out;
};

/** "14 present · 3 late · 5 pending" (zero counts left out). */
export const countsLine = (counts: Counts): string =>
  GROUP_ORDER.filter((s) => counts[s] > 0)
    .map((s) => `${counts[s]} ${s}`)
    .join(' · ');

// ---- bulk signup -------------------------------------------------------------------

/** Nights a bulk signup may pick: not cancelled, not started (officers too: past answers are one at a time). */
export const bulkEligible = (night: Night, now: number): boolean =>
  !night.cancelled && now < night.startAt;

export const toggleSelected = (
  selected: readonly string[],
  id: string,
): string[] =>
  selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id];

/** Ids of every eligible night in `nights`. */
export const eligibleIds = (nights: Night[], now: number): string[] =>
  nights.filter((n) => bulkEligible(n, now)).map((n) => n.id);

/** Keep only selected ids that are still eligible nights (the grid changed). */
export const pruneSelection = (
  selected: readonly string[],
  nights: Night[],
  now: number,
): string[] => {
  const ok = new Set(eligibleIds(nights, now));
  return selected.filter((id) => ok.has(id));
};

// ---- time away ---------------------------------------------------------------------

const DAY = 86400000;
const spanDays = (from: string, to: string) =>
  Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY,
  ) + 1;

/** A short reason the dates can't be saved, or null. */
export const awayError = (from: string, to: string): string | null => {
  if (!dateOk(from) || !dateOk(to)) return 'Pick a first and a last day.';
  if (to < from) return 'The last day is before the first day.';
  if (spanDays(from, to) > CALENDAR_LIMITS.awayDays)
    return `Time away can be at most ${CALENDAR_LIMITS.awayDays} days.`;
  return null;
};

export type AwayRow = Away & { id: string; name: string; mine: boolean };

/**
 * Time away that hasn't ended (by guild date `today`), soonest first: the
 * viewer's own, and for officers everyone's.
 */
export const awayRows = (
  away: AwayData | null | undefined,
  players: Record<string, Pick<RosterPlayer, 'name'>>,
  viewer: { pid: string | null; calendarEdit: boolean },
  today: string,
): AwayRow[] =>
  Object.entries(away?.away ?? {})
    .filter(([, a]) => a && a.to >= today)
    .filter(
      ([, a]) => viewer.calendarEdit || (!!viewer.pid && a.pid === viewer.pid),
    )
    .map(([id, a]) => ({
      ...a,
      id,
      name: players[a.pid]?.name ?? 'Unknown player',
      mine: !!viewer.pid && a.pid === viewer.pid,
    }))
    .sort((a, b) => a.from.localeCompare(b.from) || a.id.localeCompare(b.id));

/**
 * The ops of a bulk signup, one list per raid week (one send, one undo, per
 * week's document). Nights not in `nights` are skipped.
 */
export const bulkOps = (
  nights: readonly Night[],
  pid: string,
  status: SignupStatus,
  by: string,
  note: string,
  at: number,
): Record<string, CollabOp[]> => {
  const trimmed = cleanNote(note, CALENDAR_LIMITS.note);
  const out: Record<string, CollabOp[]> = {};
  nights.forEach((n) => {
    (out[n.week] ??= []).push(
      ...setAnswer(n.id, pid, {
        status,
        by,
        at,
        ...(trimmed ? { note: trimmed } : {}),
      }),
    );
  });
  return out;
};

/** The most upcoming time away entries a raider may keep (the server's cap). */
export const RAIDER_AWAY_CAP = 20;

/** Has this time away started (by guild date `today`)? */
export const awayStarted = (row: Pick<Away, 'from'>, today: string): boolean =>
  row.from < today;

/**
 * What a viewer may do with an entry. Officers remove anything; raiders
 * remove time away that hasn't started and can only end a started one early.
 */
export const awayAction = (
  row: Pick<Away, 'from'>,
  officer: boolean,
  today: string,
): 'remove' | 'end' => (officer || !awayStarted(row, today) ? 'remove' : 'end');

/**
 * Ops that end a started entry yesterday (same `from`, `to` = yesterday).
 * `by` is whoever sends the change (their Discord id): the server only takes
 * an entry that names its sender, so a raider ending time away an officer
 * added must not keep the officer's `by`.
 */
export const endAwayOps = (
  row: AwayRow,
  today: string,
  by: string,
): CollabOp[] => {
  return addAway(row.id, {
    pid: row.pid,
    from: row.from,
    to: addDays(today, -1),
    ...(row.note ? { note: row.note } : {}),
    by,
  });
};

/** Why a raider (not an officer) can't add this time away, or null. */
export const awayAddError = (
  from: string,
  to: string,
  officer: boolean,
  today: string,
  upcomingMine: number,
): string | null => {
  const dates = awayError(from, to);
  if (dates) return dates;
  if (officer) return null;
  if (from < today) return "Time away can't start before today.";
  if (upcomingMine >= RAIDER_AWAY_CAP)
    return `At most ${RAIDER_AWAY_CAP} upcoming time away entries. Remove one first.`;
  return null;
};
