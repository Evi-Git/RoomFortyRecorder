// [RoomFortyRecorder] Calendar, Attendance tab (wave 4): the pure parts.
// Range math, the attendance rate, which rows come in which order, and the
// words for a cell. No React here.
//
// What counts toward the attendance rate (documented on purpose):
//   rate = attended / (attended + noshow + pending)
// over scheduled nights that are not cancelled. Benched and excused nights
// are left out (the player did what was asked or was excused), and so are
// nights with no logs (`unknown`, nothing to judge) and nights still to
// come (`upcoming`). An unscheduled night has nobody expected, so it is
// shown but never counted. "Late" counts how many of the nights that
// counted (or were excused or benched) the player answered Late for.
import {
  addDays,
  AttendanceNight,
  AttendanceReport,
  DEFAULT_TZ,
  zonedToUtc,
  AttendancePlayer,
  AttendanceResult,
  AttendanceMark,
  CalendarConfig,
  dateOk,
  RESULT_LABEL,
  STATUS_LABEL,
} from '../model';
import {
  DIFFICULTY_NAME,
  ROLE_LABEL,
  ROLES,
  Role,
  RosterData,
  playersInOrder,
} from '../../roster/model';

const DAY = 86400000;
const HOUR = 3600000;

// ---- Range --------------------------------------------------------------------------

export type RangeKey = '4w' | '8w' | 'season' | 'custom';
export const RANGES: { key: RangeKey; label: string; days: number }[] = [
  { key: '4w', label: 'Last 4 weeks', days: 28 },
  { key: '8w', label: 'Last 8 weeks', days: 56 },
  { key: 'season', label: 'This season', days: 112 },
  { key: 'custom', label: 'Custom', days: 0 },
];
/** The server answers at most this many days per call. */
export const MAX_DAYS = 120;
/** Preset ranges run to tomorrow, so tonight's raid shows as Upcoming. */
export const LOOKAHEAD = DAY;

export const isRangeKey = (v: unknown): v is RangeKey =>
  v === '4w' || v === '8w' || v === 'season' || v === 'custom';

export type CustomRange = { from: string; to: string };

/** Whole days from one yyyy-mm-dd date to another (no clock, no DST). */
const daysBetween = (a: string, b: string): number =>
  Math.round(
    (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY,
  );

/** Why a custom range can't be asked for, or null. */
export const customProblem = (c: CustomRange): string | null => {
  if (!dateOk(c.from) || !dateOk(c.to)) return 'Pick both dates.';
  if (c.to < c.from) return 'The end date is before the start date.';
  if (daysBetween(c.from, c.to) + 1 > MAX_DAYS)
    return `At most ${MAX_DAYS} days at a time.`;
  return null;
};

/**
 * [from, to) in epoch ms for a range. Presets are rounded to the hour (the
 * same key for an hour, so the fetch isn't redone every minute). A custom
 * range runs from midnight of its first day to the end of its last, in the
 * GUILD's time zone (a raid belongs to the guild's date), and is clamped to
 * 120 days of milliseconds (a DST change inside a 120-day range adds an
 * hour, which the server would refuse). Null when a custom range is invalid.
 */
export const rangeFor = (
  key: RangeKey,
  now: number,
  custom: CustomRange | null,
  tz: string = DEFAULT_TZ,
): { from: number; to: number } | null => {
  if (key === 'custom') {
    if (!custom || customProblem(custom)) return null;
    const from = zonedToUtc(custom.from, '00:00', tz);
    const to = zonedToUtc(addDays(custom.to, 1), '00:00', tz);
    return { from, to: Math.min(to, from + MAX_DAYS * DAY) };
  }
  const days = RANGES.find((r) => r.key === key)?.days ?? 28;
  const base = Math.floor(now / HOUR) * HOUR;
  return { from: base + LOOKAHEAD - days * DAY, to: base + LOOKAHEAD };
};

// ---- Per player summary ------------------------------------------------------------

export type Summary = {
  attended: number;
  noshow: number;
  pending: number;
  benched: number;
  excused: number;
  /** Nights the player answered Late for. */
  late: number;
  /** attended / (attended + noshow + pending), or null when nothing counts. */
  rate: number | null;
};

/** Does this night take part in the rate? */
export const nightCounts = (n: AttendanceNight): boolean =>
  n.nightId !== null && !n.cancelled;

/**
 * The player's result for a night, with an officer's mark (live config) on
 * top. As docs/Calendar.md says: a cancelled night lists no players and a
 * night that hasn't started is `upcoming`, so a mark applies to neither.
 */
export const effective = (
  night: AttendanceNight,
  pid: string,
  marks: CalendarConfig['marks'] | undefined,
): AttendancePlayer | undefined => {
  const player = night.players[pid];
  if (night.cancelled || player?.result === 'upcoming') return player;
  const mark = night.nightId && marks ? marks[night.nightId]?.[pid] : undefined;
  if (mark === 'benched' || mark === 'excused') {
    return {
      result: mark,
      pulls: player?.pulls ?? 0,
      status: player?.status ?? 'pending',
      marked: true,
    };
  }
  return player;
};

export const summarize = (
  pid: string,
  nights: AttendanceNight[],
  marks?: CalendarConfig['marks'],
): Summary => {
  const s: Summary = {
    attended: 0,
    noshow: 0,
    pending: 0,
    benched: 0,
    excused: 0,
    late: 0,
    rate: null,
  };
  nights.filter(nightCounts).forEach((n) => {
    const p = effective(n, pid, marks);
    if (!p) return;
    if (p.result === 'attended') s.attended += 1;
    else if (p.result === 'noshow') s.noshow += 1;
    else if (p.result === 'pending') s.pending += 1;
    else if (p.result === 'benched') s.benched += 1;
    else if (p.result === 'excused') s.excused += 1;
    else return;
    if (p.status === 'late') s.late += 1;
  });
  const total = s.attended + s.noshow + s.pending;
  s.rate = total > 0 ? s.attended / total : null;
  return s;
};

/** "83%" or "–". */
export const rateText = (rate: number | null): string =>
  rate === null ? '–' : `${Math.round(rate * 100)}%`;

// ---- Rows ----------------------------------------------------------------------------

export type SortKey = 'role' | 'name' | 'rate';
export const SORTS: { key: SortKey; label: string }[] = [
  { key: 'role', label: 'Role' },
  { key: 'name', label: 'Name' },
  { key: 'rate', label: 'Rate' },
];
export const isSortKey = (v: unknown): v is SortKey =>
  v === 'role' || v === 'name' || v === 'rate';

export type Row = {
  pid: string;
  name: string;
  role: Role | null;
  removed: boolean;
  summary: Summary;
};
export type RowGroup = { key: string; label: string | null; rows: Row[] };

export const ROLE_GROUP_LABEL: Record<Role, string> = ROLE_LABEL;

/** Players on the roster, then (last) those in the report but no longer on it. */
export const buildRows = (
  team: Pick<RosterData, 'players'>,
  nights: AttendanceNight[],
  sort: SortKey,
  marks?: CalendarConfig['marks'],
): RowGroup[] => {
  const onRoster: Row[] = playersInOrder(team as RosterData).map(
    ([pid, p]) => ({
      pid,
      name: p.name,
      role: p.role,
      removed: false,
      summary: summarize(pid, nights, marks),
    }),
  );
  const known = new Set(onRoster.map((r) => r.pid));
  const gone = new Set<string>();
  nights.forEach((n) =>
    Object.keys(n.players).forEach((pid) => {
      if (!known.has(pid)) gone.add(pid);
    }),
  );
  const removed: Row[] = [...gone].sort().map((pid) => ({
    pid,
    name: 'Former player',
    role: null,
    removed: true,
    summary: summarize(pid, nights, marks),
  }));
  const groups: RowGroup[] = [];
  if (sort === 'role') {
    ROLES.forEach((role) => {
      const rows = onRoster.filter((r) => r.role === role);
      if (rows.length)
        groups.push({ key: role, label: ROLE_GROUP_LABEL[role], rows });
    });
  } else {
    const byName = (a: Row, b: Row) => a.name.localeCompare(b.name);
    const rows = [...onRoster].sort(
      sort === 'name'
        ? byName
        : (a, b) =>
            (b.summary.rate ?? -1) - (a.summary.rate ?? -1) || byName(a, b),
    );
    if (rows.length) groups.push({ key: 'all', label: null, rows });
  }
  if (removed.length)
    groups.push({
      key: 'removed',
      label: 'Removed from roster',
      rows: removed,
    });
  return groups;
};

/** Newest night first. */
export const newestFirst = (nights: AttendanceNight[]): AttendanceNight[] =>
  [...nights].sort((a, b) => b.startAt - a.startAt);

// ---- Words for a cell and a column ----------------------------------------------------

/** The result's short word in a cell, for people who can't tell the colours apart. */
export const RESULT_GLYPH: Record<AttendanceResult, string> = {
  attended: '✓',
  benched: 'B',
  excused: 'E',
  noshow: '✕',
  pending: '?',
  unknown: '–',
  upcoming: '·',
};

export const RESULT_ORDER: AttendanceResult[] = [
  'attended',
  'benched',
  'excused',
  'noshow',
  'pending',
  'unknown',
  'upcoming',
];

export const difficultyShort = (id: number): string =>
  ({ 14: 'N', 15: 'H', 16: 'M', 17: 'LFR', 233: 'M' })[id] ??
  DIFFICULTY_NAME[id]?.slice(0, 1) ??
  '?';

export const difficultyWord = (id: number): string =>
  DIFFICULTY_NAME[id] ?? 'Other difficulty';

/** "Mythic · Mon, Dec 7" plus "Unscheduled" / "Cancelled" for the tooltip and column. */
export const nightWords = (n: AttendanceNight, day: string): string =>
  [
    day,
    difficultyWord(n.difficultyId),
    n.nightId === null ? 'Unscheduled' : '',
    n.cancelled ? 'Cancelled' : '',
  ]
    .filter(Boolean)
    .join(' · ');

/**
 * What a cell says on hover: the night, the result, the answer, the pulls
 * (their pulls out of the night's) and whether an officer decided it.
 */
export const cellTitle = (
  night: AttendanceNight,
  name: string,
  player: AttendancePlayer | undefined,
  day: string,
): string => {
  const head = `${name} · ${nightWords(night, day)}`;
  if (night.cancelled) return `${head}\nThe night was cancelled.`;
  if (!player)
    return `${head}\n${night.nightId === null ? 'Not in a pull.' : 'Not on the roster that night.'}`;
  const parts = [
    RESULT_LABEL[player.result],
    `answered ${STATUS_LABEL[player.status]}`,
  ];
  if (player.result !== 'upcoming')
    parts.push(`${player.pulls}/${night.pulls} pulls`);
  if (player.marked) parts.push('marked by an officer');
  return `${head}\n${parts.join(' · ')}`;
};

/** May an officer set or clear a mark on this night's cells? */
export const markable = (n: AttendanceNight, now: number): boolean =>
  n.nightId !== null && !n.cancelled && n.startAt <= now;

export const MARK_CHOICES: { mark: AttendanceMark | null; label: string }[] = [
  { mark: 'benched', label: 'Benched' },
  { mark: 'excused', label: 'Excused' },
  { mark: null, label: 'Clear the mark' },
];

/** Nights that have Warcraft Logs imports mixed in. */
export const wclNights = (nights: AttendanceNight[]): AttendanceNight[] =>
  nights.filter((n) => n.wclPulls > 0);

/** Nights with names in the logs no roster card could be matched to. */
export const unmatchedNights = (nights: AttendanceNight[]): AttendanceNight[] =>
  nights.filter((n) => n.unmatched.length > 0);

// ---- What the tab shows while the report loads ---------------------------------------

export type AttendanceState =
  | { status: 'loading'; report: AttendanceReport | null }
  | { status: 'ready'; report: AttendanceReport }
  /** No range to ask for (an invalid custom range): nothing is loading. */
  | { status: 'idle'; report: AttendanceReport | null }
  /** The guild server is older than this feature (404). */
  | { status: 'old'; report: null }
  | { status: 'failed'; report: AttendanceReport | null; error: string };

/** The answer to one request, tagged with the request's key. */
export type Answered = {
  key: string;
  result:
    | { status: 'ready'; report: AttendanceReport }
    | { status: 'old' }
    | { status: 'failed'; error: string };
};

/**
 * What to show: nothing to ask (`hasRange` false) is `idle`, never an endless
 * `loading`; an answer to another request than the current `key` is stale, so
 * `loading` (with the last report); otherwise the answer.
 */
export const attendanceState = (
  answered: Answered | null,
  key: string,
  lastReport: AttendanceReport | null,
  hasRange: boolean,
): AttendanceState => {
  if (!hasRange) return { status: 'idle', report: lastReport };
  if (!answered || answered.key !== key)
    return { status: 'loading', report: lastReport };
  const { result } = answered;
  if (result.status === 'ready')
    return { status: 'ready', report: result.report };
  if (result.status === 'old') return { status: 'old', report: null };
  return { status: 'failed', report: lastReport, error: result.error };
};
