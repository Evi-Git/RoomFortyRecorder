// [RoomFortyRecorder] Calendar tab (wave 4): the pure rules behind the month
// grid, the night detail, posting out for several nights and time away. No
// React here, so it is unit tested (src/__tests__/renderer/calendar/month.test.ts).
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
  Posted,
  POSTED,
  SignupsData,
  SignupStatus,
  statusFor,
  answerForPosted,
  answerOpen,
  awayCovers,
  postedOf,
  addAway,
  clearAnswer,
  CollabOp,
  setAnswer,
  CalendarConfig,
  nightsBetween,
  zonedDate,
  zoneOf,
} from '../model';
import { cleanNote } from '../format';

/** useSignupsWeeks opens at most this many raid weeks (useCalendar.ts MAX_WEEKS). */
const WEEK_SLOTS = 7;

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

/** Why a week's post outs can't be sent yet ('' when its document is ready). */
export const signupsReason = (status: string | undefined): string => {
  if (status === 'ready') return '';
  if (status === 'loading') return "Loading who's out…";
  return "Couldn't load who's out this week.";
};

/** Why a night can't be picked for several nights ('' when it can). */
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

// ---- who may post ----------------------------------------------------------------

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
    return {
      ok: false,
      reason: 'The raid has started: ask an officer to change this.',
    };
  return { ok: true, reason: '' };
};

// ---- people ------------------------------------------------------------------------

/** Where one player stands on a night. */
export type Standing = {
  posted: Posted;
  /** The reason for Late or Out ('' for In). */
  note: string;
  /** Out because of their time away (no answer of their own). */
  away: boolean;
  /** Time away covers the night, whatever they posted. */
  onTimeAway: boolean;
};

export type PersonRow = Standing & {
  pid: string;
  name: string;
  role: RosterPlayer['role'];
};

export const standingFor = (
  night: Pick<Night, 'id' | 'date'>,
  pid: string,
  signups: SignupsData | null | undefined,
  away: AwayData | null | undefined,
): Standing => {
  const s = statusFor(night, pid, signups, away);
  const posted = postedOf(s.status);
  return {
    posted,
    note: posted === 'in' ? '' : s.note,
    away: s.away,
    onTimeAway: awayCovers(night, pid, away),
  };
};

// ---- posting out ------------------------------------------------------------------

export const POST_WORDS: Record<Posted, string> = {
  out: "I'm out",
  late: "I'll be late",
  in: 'I can make it',
};
export const YOU_LINE: Record<Posted, string> = {
  out: "You're out",
  late: "You'll be late",
  in: "You're in",
};

/** The reason that stays when only Late / Out changes (not the time away's). */
export const keptNote = (person: Pick<Standing, 'note' | 'away'>): string =>
  person.away ? '' : person.note;

/** What to store so `person` reads as `posted`; null when nothing changes. */
export const postChange = (
  person: Standing,
  posted: Posted,
  reason: string,
): { status: SignupStatus | null; note: string } | null => {
  const note = posted === 'in' ? '' : cleanNote(reason, CALENDAR_LIMITS.note);
  if (posted === person.posted && note === keptNote(person)) return null;
  return { status: answerForPosted(posted, person.onTimeAway), note };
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

/** Where every card stands on a night. */
export const peopleFor = (
  night: Night,
  players: Record<string, RosterPlayer>,
  signups: SignupsData | null | undefined,
  away: AwayData | null | undefined,
): PersonRow[] =>
  sortedPlayers(players).map(([pid, p]) => ({
    pid,
    name: p.name,
    role: p.role,
    ...standingFor(night, pid, signups, away),
  }));

/** People grouped as Out, Late, In (every group present, maybe empty). */
export const groupByPosted = (
  people: PersonRow[],
): { posted: Posted; people: PersonRow[] }[] =>
  POSTED.map((posted) => ({
    posted,
    people: people.filter((p) => p.posted === posted),
  }));

export type Counts = Record<Posted, number>;

export const countPosted = (people: PersonRow[]): Counts => {
  const out: Counts = { out: 0, late: 0, in: 0 };
  people.forEach((p) => {
    out[p.posted] += 1;
  });
  return out;
};

/** How many names a night in the grid lists before "+N more". */
export const GRID_NAMES = 3;

/** Who else is out (the viewer has their own chip): the first names, and how many more. */
export const othersOut = (
  people: readonly PersonRow[],
  myPid: string | null,
): { names: string[]; more: number } => {
  const names = people
    .filter((p) => p.posted === 'out' && p.pid !== myPid)
    .map((p) => p.name);
  // "+1 more" takes the same line as the name it hides.
  const shown = names.length === GRID_NAMES + 1 ? names.length : GRID_NAMES;
  return {
    names: names.slice(0, shown),
    more: Math.max(0, names.length - shown),
  };
};

/** "3 out · 1 late · 21 in" (zero counts left out). */
export const countsLine = (counts: Counts): string =>
  POSTED.filter((k) => counts[k] > 0)
    .map((k) => `${counts[k]} ${k}`)
    .join(' · ');

// ---- several nights -------------------------------------------------------------------

/** Nights that can be picked together: not cancelled, not started (officers too: past answers are one at a time). */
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
 * The ops that post `pid` as `posted` on several nights, one list per raid
 * week (one send, one undo, per week's document). Nights that already read
 * that way are left alone; an empty reason keeps the one they have.
 */
export const bulkOps = (
  nights: readonly Night[],
  pid: string,
  posted: Posted,
  by: string,
  note: string,
  at: number,
  signupsOf: (week: string) => SignupsData | null | undefined,
  away: AwayData | null | undefined,
): Record<string, CollabOp[]> => {
  const reason = cleanNote(note, CALENDAR_LIMITS.note);
  const out: Record<string, CollabOp[]> = {};
  nights.forEach((n) => {
    const person = standingFor(n, pid, signupsOf(n.week), away);
    if (!reason && posted === person.posted) return;
    const change = postChange(person, posted, reason);
    if (!change) return;
    (out[n.week] ??= []).push(
      ...(change.status
        ? setAnswer(n.id, pid, {
            status: change.status,
            by,
            at,
            ...(change.note ? { note: change.note } : {}),
          })
        : clearAnswer(n.id, pid)),
    );
  });
  return out;
};

/** The most upcoming time away entries a raider may keep (the server's cap). */
export const RAIDER_AWAY_CAP = 20;

/**
 * The first guild date a raider's time away can still cover: today, or
 * tomorrow once one of today's raids that isn't cancelled has started. The
 * server's rule (calendar.mjs `open`): keep the two in step.
 */
export const awayOpenDate = (
  config: Partial<CalendarConfig>,
  now: number,
): string => {
  const today = zonedDate(now, zoneOf(config));
  const started = nightsBetween(config, now - 86400000, now + 1).some(
    (n) => n.date === today && !n.cancelled && n.startAt <= now,
  );
  return started ? addDays(today, 1) : today;
};

/** Has this time away started (before the guild date `today`, or `open`)? */
export const awayStarted = (row: Pick<Away, 'from'>, today: string): boolean =>
  row.from < today;

/**
 * What a viewer may do with an entry. Officers remove anything; raiders
 * remove time away that hasn't started and can only end a started one early.
 * 'none': it ends before `today` (or `open`), so there is nothing left to end.
 */
export const awayAction = (
  row: Pick<Away, 'from' | 'to'>,
  officer: boolean,
  today: string,
): 'remove' | 'end' | 'none' => {
  if (officer || !awayStarted(row, today)) return 'remove';
  return row.to < today ? 'none' : 'end';
};

/** Has a raid of today's (guild date) started? Its answers are locked. */
export const tonightStarted = (
  config: Partial<CalendarConfig>,
  now: number,
): boolean => {
  const today = zonedDate(now, zoneOf(config));
  return nightsBetween(config, now - 86400000, now + 1).some(
    (n) => n.date === today && !n.cancelled && n.startAt <= now,
  );
};

/**
 * Ops that end a started entry yesterday (same `from`, `to` = yesterday), or
 * today once a raid of tonight's has started: the server keeps tonight away.
 * `by` is whoever sends the change (their Discord id): the server only takes
 * an entry that names its sender, so a raider ending time away an officer
 * added must not keep the officer's `by`.
 */
export const endAwayOps = (
  row: AwayRow,
  today: string,
  by: string,
  raidStarted = false,
): CollabOp[] => {
  return addAway(row.id, {
    pid: row.pid,
    from: row.from,
    to: raidStarted ? today : addDays(today, -1),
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
  open: string = today,
): string | null => {
  const dates = awayError(from, to);
  if (dates) return dates;
  if (officer) return null;
  if (from < today) return "Time away can't start before today.";
  if (from < open)
    return "Tonight's raid has started: time away can start tomorrow at the earliest.";
  if (upcomingMine >= RAIDER_AWAY_CAP)
    return `At most ${RAIDER_AWAY_CAP} upcoming time away entries. Remove one first.`;
  return null;
};

/** One "Try again" for everything that failed to load; none when nothing did. */
export const retryFailed = (
  ...parts: { status: string | undefined; reload: () => void }[]
): (() => void) | undefined => {
  const failed = parts.filter((p) => p.status === 'failed');
  if (failed.length === 0) return undefined;
  return () => failed.forEach((p) => p.reload());
};
