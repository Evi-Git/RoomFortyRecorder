// [RoomFortyRecorder] The calendar (WoWUtils wave 4): raid nights, signups,
// time away and attendance. No React here. It mirrors
// guild-cloud-server/calendar.mjs (doc shapes, night ids, who may change
// what); tests/calendar/nights.json is checked by both sides, and
// docs/Calendar.md has the same shapes in prose. Keep them in step.
//
// Three kinds of shared document (collab.mjs):
// - `calendar/config`: time zone, schedules, one-off nights, cancelled
//   nights, officers' attendance marks. Officers only.
// - `calendar/away`: time away (a player is Absent on every night in it).
// - `signups/<week>`: answers for the nights of one raid week. The week is
//   weekOf(night.startAt) (Tuesday 15:00 UTC), so a Monday raid belongs to
//   the week before, the same key setups use.
// Nights are derived from the schedules, never stored.
import type { CollabOp } from '../plans/model';
import { weekOf } from '../plans/model';

export { weekOf };
export type { CollabOp };

export const CALENDAR_TYPE = 'calendar';
export const SIGNUPS_TYPE = 'signups';
export const CONFIG_ID = 'config';
export const AWAY_ID = 'away';
export const DEFAULT_TZ = 'America/New_York';

export type SignupStatus =
  | 'present'
  | 'absent'
  | 'tentative'
  | 'late'
  | 'standby';
/** What a player's answer reads as: a stored status, or 'pending' (no answer). */
export type ShownStatus = SignupStatus | 'pending';
export const SIGNUP_STATUSES: readonly SignupStatus[] = [
  'present',
  'late',
  'tentative',
  'standby',
  'absent',
];
export const STATUS_LABEL: Record<ShownStatus, string> = {
  present: 'Present',
  late: 'Late',
  tentative: 'Tentative',
  standby: 'Standby',
  absent: 'Absent',
  pending: 'Pending',
};

/**
 * An officer's mark, as stored. Two words are older than their meaning (they
 * stay so saved marks and older apps keep working): `benched` = There (the
 * bench is attending) and `excused` = Out. `noshow` = missing, no post out.
 */
export type AttendanceMark = 'benched' | 'excused' | 'noshow';
export const ATTENDANCE_MARKS: readonly AttendanceMark[] = [
  'benched',
  'excused',
  'noshow',
];
/** What a night counts as with this mark on it. */
export const MARK_RESULT: Record<
  AttendanceMark,
  'attended' | 'excused' | 'noshow'
> = { benched: 'attended', excused: 'excused', noshow: 'noshow' };

/** A weekly raid schedule. Change one by ending it and starting another. */
export type Schedule = {
  /** Weekdays, 0 = Sunday … 6 = Saturday. */
  days: number[];
  /** 'hh:mm', 24-hour, in the guild's time zone. */
  start: string;
  /** An end at or before the start is the next day. */
  end: string;
  difficultyId: 14 | 15 | 16 | 17;
  /** First date it applies ('yyyy-mm-dd', guild time zone). */
  from: string;
  /** Last date it applies, or null (keeps going). */
  until: string | null;
  /** 0–40 characters. */
  title?: string;
};

/** A night outside the schedules. Its key is `<date>-x…`. */
export type ExtraNight = {
  date: string;
  start: string;
  end: string;
  difficultyId: 14 | 15 | 16 | 17;
  title?: string;
};

export type Cancelled = { by: string; at: number; note?: string };

export type CalendarConfig = {
  v?: 1;
  /** IANA time zone the schedules are written in. */
  tz: string;
  /** `s` + 6–20 base 36 characters → schedule. */
  schedules: Record<string, Schedule>;
  /** nightId (`<date>-x…`) → one-off night. */
  extra: Record<string, ExtraNight>;
  /** nightId → who cancelled it. Its answers stay. */
  cancelled: Record<string, Cancelled>;
  /** nightId → pid → an officer's correction to attendance. */
  marks: Record<string, Record<string, AttendanceMark>>;
};

export const EMPTY_CONFIG: CalendarConfig = {
  v: 1,
  tz: DEFAULT_TZ,
  schedules: {},
  extra: {},
  cancelled: {},
  marks: {},
};

/** Time away. Its key is `a` + 6–20 base 36 characters. */
export type Away = {
  pid: string;
  /** First and last date away ('yyyy-mm-dd', guild time zone), at most 180 days. */
  from: string;
  to: string;
  note?: string;
  /** Who added it (Discord id). */
  by: string;
};

export type AwayData = { v?: 1; away: Record<string, Away> };
export const EMPTY_AWAY: AwayData = { v: 1, away: {} };

/** One answer. `by` is who gave it (an officer may answer for someone). */
export type Answer = {
  status: SignupStatus;
  note?: string;
  by: string;
  at: number;
};

export type SignupsData = {
  v?: 1;
  /** nightId → pid → answer. No entry = Pending. */
  nights: Record<string, Record<string, Answer>>;
};
export const EMPTY_SIGNUPS: SignupsData = { v: 1, nights: {} };

export const CALENDAR_LIMITS = {
  schedules: 20,
  extra: 200,
  away: 500,
  awayDays: 180,
  answersPerNight: 60,
  note: 120,
  title: 40,
  weeksAhead: 26,
} as const;

/** A raid night, derived from the config. */
export type Night = {
  /** `<date>-<schedule id>` or `<date>-x…` (one-off). */
  id: string;
  /** Its date in the guild's time zone. */
  date: string;
  start: string;
  end: string;
  startAt: number;
  endAt: number;
  /** weekOf(startAt): the signups document (and setup) it belongs to. */
  week: string;
  difficultyId: number;
  title: string;
  /** null for a one-off night. */
  scheduleId: string | null;
  cancelled: boolean;
};

// ---- Ids ------------------------------------------------------------------------

const BASE36 = '0123456789abcdefghijklmnopqrstuvwxyz';

/** A new schedule, one-off, or time away id: the prefix and 10 random base 36 characters. */
export const newCalendarId = (prefix: 's' | 'x' | 'a'): string => {
  let out = '';
  while (out.length < 10) {
    const bytes = new Uint8Array(16);
    globalThis.crypto.getRandomValues(bytes);
    for (const b of bytes) {
      if (b < 252 && out.length < 10) out += BASE36[b % 36];
    }
  }
  return prefix + out;
};

/** The night id of a one-off night on `date`. */
export const extraNightId = (date: string): string =>
  `${date}-${newCalendarId('x')}`;

const NIGHT_ID = /^([0-9]{4}-[0-9]{2}-[0-9]{2})-((s|x)[a-z0-9]{6,20})$/;
const SCHEDULE_ID = /^s[a-z0-9]{6,20}$/;

/** `{ date, key }` of a night id, or null. */
export const parseNightId = (
  id: unknown,
): { date: string; key: string } | null => {
  const m = typeof id === 'string' ? NIGHT_ID.exec(id) : null;
  return m ? { date: m[1], key: m[2] } : null;
};

// ---- Time zones (same rules as calendar.mjs) -------------------------------------

const DAY = 86400000;
const DATE = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/;
const TIME = /^([01][0-9]|2[0-3]):([0-5][0-9])$/;

export const dateOk = (v: unknown): v is string => {
  const m = typeof v === 'string' ? DATE.exec(v) : null;
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return (
    y >= 2000 &&
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === mo - 1 &&
    date.getUTCDate() === d
  );
};
export const timeOk = (v: unknown): v is string =>
  typeof v === 'string' && TIME.test(v);

const zoneOk = new Map<string, boolean>();
export const timeZoneOk = (tz: unknown): tz is string => {
  if (typeof tz !== 'string' || tz.length < 1 || tz.length > 64) return false;
  const known = zoneOk.get(tz);
  if (known !== undefined) return known;
  let ok = false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    ok = true;
  } catch {
    ok = false;
  }
  if (zoneOk.size < 200) zoneOk.set(tz, ok);
  return ok;
};

const formatters = new Map<string, Intl.DateTimeFormat>();
const formatterOf = (tz: string) => {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
      weekday: 'short',
    });
    formatters.set(tz, f);
  }
  return f;
};

const WEEKDAYS: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

/** The wall clock in `tz` at `ms`. */
export const zonedParts = (ms: number, tz: string) => {
  const out: Record<string, string> = {};
  formatterOf(tz)
    .formatToParts(new Date(ms))
    .forEach((part) => {
      out[part.type] = part.value;
    });
  return {
    y: Number(out.year),
    mo: Number(out.month),
    d: Number(out.day),
    h: Number(out.hour) % 24,
    mi: Number(out.minute),
    s: Number(out.second),
    weekday: WEEKDAYS[out.weekday] ?? 0,
  };
};

const offsetAt = (ms: number, tz: string) => {
  const p = zonedParts(ms, tz);
  const asUtc = Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s);
  return asUtc - Math.floor(ms / 1000) * 1000;
};

/** The instant the wall clock in `tz` reads `date` `time`. */
export const zonedToUtc = (date: string, time: string, tz: string): number => {
  const [y, mo, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  const first = wall - offsetAt(wall, tz);
  const second = wall - offsetAt(first, tz);
  if (first === second) return first;
  const reads = (ms: number) => {
    const p = zonedParts(ms, tz);
    return Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi) === wall;
  };
  const both = [first, second].sort((a, b) => a - b);
  const hit = both.find(reads);
  return hit ?? Math.max(first, second);
};

/** The date the wall clock in `tz` shows at `ms`. */
export const zonedDate = (ms: number, tz: string): string => {
  const p = zonedParts(ms, tz);
  return `${String(p.y).padStart(4, '0')}-${String(p.mo).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
};

export const addDays = (date: string, n: number): string =>
  new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY)
    .toISOString()
    .slice(0, 10);
const weekdayOf = (date: string) =>
  new Date(Date.parse(`${date}T00:00:00Z`)).getUTCDay();

// ---- Nights ---------------------------------------------------------------------

const isPlain = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);

export const zoneOf = (config: Partial<CalendarConfig> | null | undefined) =>
  config && timeZoneOk(config.tz) ? config.tz : DEFAULT_TZ;

const DIFFICULTIES = [14, 15, 16, 17];
const titleOk = (v: unknown) =>
  v === undefined || (typeof v === 'string' && v.length <= 40);

export const scheduleOk = (s: unknown): s is Schedule => {
  if (!isPlain(s)) return false;
  const allowed = new Set([
    'days',
    'start',
    'end',
    'difficultyId',
    'from',
    'until',
    'title',
  ]);
  if (Object.keys(s).some((k) => !allowed.has(k))) return false;
  const { days } = s;
  return (
    Array.isArray(days) &&
    days.length >= 1 &&
    days.length <= 7 &&
    days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6) &&
    new Set(days).size === days.length &&
    timeOk(s.start) &&
    timeOk(s.end) &&
    DIFFICULTIES.includes(s.difficultyId as number) &&
    dateOk(s.from) &&
    (s.until === null || (dateOk(s.until) && s.until >= s.from)) &&
    titleOk(s.title)
  );
};

const extraOk = (x: unknown): x is ExtraNight => {
  if (!isPlain(x)) return false;
  const allowed = new Set(['date', 'start', 'end', 'difficultyId', 'title']);
  if (Object.keys(x).some((k) => !allowed.has(k))) return false;
  return (
    dateOk(x.date) &&
    timeOk(x.start) &&
    timeOk(x.end) &&
    DIFFICULTIES.includes(x.difficultyId as number) &&
    titleOk(x.title)
  );
};

/** Every raid night starting in [fromMs, toMs), oldest first. */
export const nightsBetween = (
  config: Partial<CalendarConfig> | null | undefined,
  fromMs: number,
  toMs: number,
): Night[] => {
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || toMs <= fromMs)
    return [];
  const tz = zoneOf(config);
  const cancelled = isPlain(config?.cancelled) ? config!.cancelled : {};
  const nights: Night[] = [];
  const push = (
    id: string,
    date: string,
    entry: Schedule | ExtraNight,
    scheduleId: string | null,
  ) => {
    const startAt = zonedToUtc(date, entry.start, tz);
    const endDate = entry.end <= entry.start ? addDays(date, 1) : date;
    const endAt = zonedToUtc(endDate, entry.end, tz);
    if (startAt < fromMs || startAt >= toMs) return;
    nights.push({
      id,
      date,
      start: entry.start,
      end: entry.end,
      startAt,
      endAt,
      week: weekOf(startAt),
      difficultyId: entry.difficultyId,
      title: typeof entry.title === 'string' ? entry.title : '',
      scheduleId,
      cancelled: Object.prototype.hasOwnProperty.call(cancelled, id),
    });
  };
  const first = addDays(zonedDate(fromMs, tz), -1);
  const last = addDays(zonedDate(toMs, tz), 1);
  const dayCount = Math.round(
    (Date.parse(`${last}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`)) / DAY,
  );
  const schedules = Object.entries(
    isPlain(config?.schedules) ? config!.schedules : {},
  ).filter(
    (e): e is [string, Schedule] => SCHEDULE_ID.test(e[0]) && scheduleOk(e[1]),
  );
  if (dayCount <= 800) {
    for (let i = 0; i <= dayCount; i += 1) {
      const date = addDays(first, i);
      const weekday = weekdayOf(date);
      schedules.forEach(([sid, s]) => {
        if (date < s.from || (s.until !== null && date > s.until)) return;
        if (!s.days.includes(weekday)) return;
        push(`${date}-${sid}`, date, s, sid);
      });
    }
  }
  Object.entries(isPlain(config?.extra) ? config!.extra : {}).forEach(
    ([key, x]) => {
      const m = NIGHT_ID.exec(key);
      if (!m || m[3] !== 'x' || !extraOk(x) || x.date !== m[1]) return;
      push(key, x.date, x, null);
    },
  );
  return nights.sort((a, b) => a.startAt - b.startAt || (a.id < b.id ? -1 : 1));
};

/** The night with this id, or null. */
export const nightById = (
  config: Partial<CalendarConfig> | null | undefined,
  nightId: string,
): Night | null => {
  const parsed = parseNightId(nightId);
  if (!parsed || !dateOk(parsed.date)) return null;
  const tz = zoneOf(config);
  const from = zonedToUtc(addDays(parsed.date, -1), '00:00', tz);
  const to = zonedToUtc(addDays(parsed.date, 2), '00:00', tz);
  return nightsBetween(config, from, to).find((n) => n.id === nightId) ?? null;
};

/**
 * A player's answer for a night: their own answer, else Absent when time
 * away covers the night's date, else 'pending'.
 */
export const statusFor = (
  night: Pick<Night, 'id' | 'date'>,
  pid: string,
  signups: SignupsData | null | undefined,
  away: AwayData | null | undefined,
): { status: ShownStatus; note: string; away: boolean } => {
  const answers = signups?.nights?.[night.id];
  const answer =
    answers && Object.prototype.hasOwnProperty.call(answers, pid)
      ? answers[pid]
      : undefined;
  if (answer && SIGNUP_STATUSES.includes(answer.status)) {
    return { status: answer.status, note: answer.note ?? '', away: false };
  }
  const hit = Object.values(away?.away ?? {}).find(
    (a) => a && a.pid === pid && a.from <= night.date && night.date <= a.to,
  );
  if (hit) return { status: 'absent', note: hit.note ?? '', away: true };
  return { status: 'pending', note: '', away: false };
};

// ---- Posting out ----------------------------------------------------------------
// Everyone is expected at every raid night; people only say when they can't
// make it or will be late. The stored answers are older than this rule and
// stay as they are: `absent` = Out, `late` = Late, everything else (no
// answer, `present`, `tentative`, `standby`) reads as In.

/** What a player's answer means for the night. */
export type Posted = 'in' | 'late' | 'out';
/** Out first: that is the news. */
export const POSTED: readonly Posted[] = ['out', 'late', 'in'];
export const POSTED_LABEL: Record<Posted, string> = {
  in: 'In',
  late: 'Late',
  out: 'Out',
};

export const postedOf = (status: ShownStatus): Posted => {
  if (status === 'absent') return 'out';
  return status === 'late' ? 'late' : 'in';
};

/**
 * The answer to store so a player reads as `posted` on a night. In is "no
 * answer" (null), except inside their time away, where only a stored
 * `present` brings them back for that night.
 */
export const answerForPosted = (
  posted: Posted,
  onTimeAway: boolean,
): SignupStatus | null => {
  if (posted === 'out') return 'absent';
  if (posted === 'late') return 'late';
  return onTimeAway ? 'present' : null;
};

/** Does time away cover this night for the player, whatever they answered? */
export const awayCovers = (
  night: Pick<Night, 'date'>,
  pid: string,
  away: AwayData | null | undefined,
): boolean =>
  Object.values(away?.away ?? {}).some(
    (a) => a && a.pid === pid && a.from <= night.date && night.date <= a.to,
  );

/** May a raider (not an officer) still change their own answer for this night? */
export const answerOpen = (night: Night, now: number): boolean =>
  !night.cancelled && now < night.startAt;

/** The pid of this member's roster card, or null. */
export const myPid = (
  players: Record<string, { discordId: string | null }>,
  discordId: string | null,
): string | null => {
  if (!discordId) return null;
  const hit = Object.entries(players).find(
    ([, p]) => p && p.discordId === discordId,
  );
  return hit ? hit[0] : null;
};

// ---- Ops ------------------------------------------------------------------------

/** Answer for a night (send it to signups/<night.week>). */
export const setAnswer = (
  nightId: string,
  pid: string,
  answer: Answer,
): CollabOp[] => [{ op: 'set', path: ['nights', nightId, pid], value: answer }];
/** Back to Pending. */
export const clearAnswer = (nightId: string, pid: string): CollabOp[] => [
  { op: 'del', path: ['nights', nightId, pid] },
];

export const addAway = (awayId: string, away: Away): CollabOp[] => [
  { op: 'set', path: ['away', awayId], value: away },
];
export const removeAway = (awayId: string): CollabOp[] => [
  { op: 'del', path: ['away', awayId] },
];

export const addSchedule = (sid: string, schedule: Schedule): CollabOp[] => [
  { op: 'set', path: ['schedules', sid], value: schedule },
];
/** End a schedule on `until` (its last raid date). */
export const endSchedule = (sid: string, until: string | null): CollabOp[] => [
  { op: 'set', path: ['schedules', sid, 'until'], value: until },
];
/**
 * Change a schedule from `from` on: the old one ends the day before and a
 * new one starts on `from`, so earlier nights (and their answers) stay put.
 * A schedule that hasn't started yet by `from` is simply replaced. The end
 * date (`until`) is kept; a `from` after it changes nothing (returns []).
 */
export const changeSchedule = (
  sid: string,
  old: Schedule,
  next: Omit<Schedule, 'from'>,
  from: string,
  newSid: string = newCalendarId('s'),
): CollabOp[] => {
  // An ended schedule stays ended: the new piece keeps its `until`, and a
  // change that would start after it has nothing to change.
  if (old.until !== null && from > old.until) return [];
  if (old.from >= from) {
    return [
      {
        op: 'set',
        path: ['schedules', sid],
        value: { ...next, from: old.from, until: old.until },
      },
    ];
  }
  return [
    ...endSchedule(sid, addDays(from, -1)),
    ...addSchedule(newSid, { ...next, from, until: old.until }),
  ];
};
export const setTimeZone = (tz: string): CollabOp[] => [
  { op: 'set', path: ['tz'], value: tz },
];
export const addExtraNight = (
  nightId: string,
  night: ExtraNight,
): CollabOp[] => [{ op: 'set', path: ['extra', nightId], value: night }];
export const removeExtraNight = (nightId: string): CollabOp[] => [
  { op: 'del', path: ['extra', nightId] },
];
export const cancelNight = (
  nightId: string,
  by: string,
  at: number,
  note = '',
): CollabOp[] => [
  {
    op: 'set',
    path: ['cancelled', nightId],
    value: note ? { by, at, note } : { by, at },
  },
];
export const uncancelNight = (nightId: string): CollabOp[] => [
  { op: 'del', path: ['cancelled', nightId] },
];
export const setMark = (
  nightId: string,
  pid: string,
  mark: AttendanceMark | null,
): CollabOp[] =>
  mark
    ? [{ op: 'set', path: ['marks', nightId, pid], value: mark }]
    : [{ op: 'del', path: ['marks', nightId, pid] }];

// ---- Attendance (GET /attendance, guild-cloud-server/attendance.mjs) ------------

/**
 * What a player's night came to. Everyone is there unless they posted out:
 * `attended` = There (0 pulls = the bench), `excused` = Out (posted out or
 * time away), `noshow` = an officer said so. `benched` and `pending` come
 * only from a guild server older than this rule; both read as There.
 */
export type AttendanceResult =
  | 'attended'
  | 'benched'
  | 'excused'
  | 'noshow'
  | 'pending'
  | 'unknown'
  | 'upcoming';

export type AttendancePlayer = {
  result: AttendanceResult;
  /** Non-reset pulls they were in, out of the night's `pulls`. */
  pulls: number;
  /** Their answer as `statusFor` reads it now (answer, then time away). */
  status: ShownStatus;
  /** An officer's mark decided the result. */
  marked: boolean;
};

export type AttendanceNight = {
  /** null for pulls outside any scheduled night. */
  nightId: string | null;
  date: string;
  startAt: number;
  endAt: number;
  difficultyId: number;
  cancelled: boolean;
  /** Non-reset pulls in the window. */
  pulls: number;
  /** Bosses pulled, by encounter id. */
  encounters: {
    encounterId: number;
    name: string;
    pulls: number;
    kills: number;
  }[];
  /** Some pulls came from Warcraft Logs imports (no character ids). */
  wclPulls: number;
  players: Record<string, AttendancePlayer>;
  /**
   * Players this night doesn't count for: it began before their first app
   * sign-in. pid → the pulls they were in anyway (they are not in `players`).
   */
  early?: Record<string, number>;
  /** People in the logs no roster card could be matched to. */
  unmatched: { name: string; pulls: number; ambiguous: boolean }[];
};

export type AttendanceReport = {
  from: number;
  to: number;
  nights: AttendanceNight[];
  computedAt: number;
  /**
   * Whose attendance starts at a known date: pid → their first app sign-in
   * (epoch ms), or null when their linked member has never signed in (no
   * night counts yet). Players not listed count every night.
   */
  starts?: Record<string, number | null>;
};

export const RESULT_LABEL: Record<AttendanceResult, string> = {
  attended: 'There',
  benched: 'There',
  excused: 'Out',
  noshow: 'No-show',
  pending: 'There',
  unknown: 'No logs',
  upcoming: 'Upcoming',
};
