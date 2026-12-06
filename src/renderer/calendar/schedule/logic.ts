// [RoomFortyRecorder] Calendar, Schedule tab (wave 4): the pure parts. Form
// state, validation (the same rules as guild-cloud-server/calendar.mjs),
// which schedules are current, upcoming or past, and the "what changes"
// line. No React here.
import {
  addDays,
  CALENDAR_LIMITS,
  dateOk,
  ExtraNight,
  Schedule,
  timeOk,
  timeZoneOk,
} from '../model';

/** Monday first, the way raid weeks read. */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;
export const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const DIFFICULTY_CHOICES: {
  id: Schedule['difficultyId'];
  label: string;
}[] = [
  { id: 16, label: 'Mythic' },
  { id: 15, label: 'Heroic' },
  { id: 14, label: 'Normal' },
  { id: 17, label: 'LFR' },
];

export const difficultyLabel = (id: number): string =>
  DIFFICULTY_CHOICES.find((d) => d.id === id)?.label ?? `Difficulty ${id}`;

/** "Mon, Tue, Wed" (Monday first). */
export const daysText = (days: readonly number[]): string =>
  WEEK_ORDER.filter((d) => days.includes(d))
    .map((d) => DAY_SHORT[d])
    .join(', ');

/** "20:00" → "8:00 PM" (a hint beside the 24-hour input), '' when invalid. */
export const hint12 = (time: string): string => {
  if (!timeOk(time)) return '';
  const [h, m] = time.split(':').map(Number);
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};

/** An end at or before the start runs into the next day. */
export const endsNextDay = (start: string, end: string): boolean =>
  timeOk(start) && timeOk(end) && end <= start;

/** "8:00 PM – 11:30 PM" (guild time), "(+1 day)" when it runs past midnight. */
export const timeSpan = (start: string, end: string): string =>
  `${hint12(start)} – ${hint12(end)}${endsNextDay(start, end) ? ' (+1 day)' : ''}`;

// ---- Common time zones -------------------------------------------------------------

export const COMMON_ZONES: { group: string; zones: [string, string][] }[] = [
  {
    group: 'United States',
    zones: [
      ['America/New_York', 'Eastern (New York)'],
      ['America/Chicago', 'Central (Chicago)'],
      ['America/Denver', 'Mountain (Denver)'],
      ['America/Phoenix', 'Arizona (Phoenix)'],
      ['America/Los_Angeles', 'Pacific (Los Angeles)'],
      ['America/Anchorage', 'Alaska (Anchorage)'],
      ['Pacific/Honolulu', 'Hawaii (Honolulu)'],
    ],
  },
  {
    group: 'Europe',
    zones: [
      ['Europe/London', 'London'],
      ['Europe/Paris', 'Paris'],
      ['Europe/Berlin', 'Berlin'],
    ],
  },
  {
    group: 'Oceania',
    zones: [
      ['Australia/Sydney', 'Sydney'],
      ['Pacific/Auckland', 'Auckland'],
    ],
  },
];

export const viewerZone = (): string => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch {
    return '';
  }
};

/**
 * Select options for the guild zone: the common ones, the viewer's own (when
 * it isn't one of them) and the current zone if it is neither.
 */
export const zoneChoices = (
  current: string,
  viewer: string,
): { group: string; zones: [string, string][] }[] => {
  const known = new Set(COMMON_ZONES.flatMap((g) => g.zones.map(([z]) => z)));
  const extra: [string, string][] = [];
  if (viewer && timeZoneOk(viewer) && !known.has(viewer))
    extra.push([viewer, `${viewer} (your own)`]);
  if (current && current !== viewer && !known.has(current))
    extra.push([current, current]);
  return [
    ...COMMON_ZONES,
    ...(extra.length ? [{ group: 'Other', zones: extra }] : []),
  ];
};

// ---- Schedules ---------------------------------------------------------------------

export type ScheduleForm = {
  days: number[];
  start: string;
  end: string;
  difficultyId: Schedule['difficultyId'];
  title: string;
  /** "Starts on" (add) or "Apply from" (edit). */
  from: string;
};

export const emptyForm = (from: string): ScheduleForm => ({
  days: [],
  start: '20:00',
  end: '23:30',
  difficultyId: 16,
  title: '',
  from,
});

export const formOf = (s: Schedule, from: string): ScheduleForm => ({
  days: [...s.days],
  start: s.start,
  end: s.end,
  difficultyId: s.difficultyId,
  title: s.title ?? '',
  from,
});

/** What the form says, without `from` (a change adds it itself). */
export const scheduleBody = (f: ScheduleForm): Omit<Schedule, 'from'> => {
  const title = f.title.trim();
  return {
    days: WEEK_ORDER.filter((d) => f.days.includes(d)),
    start: f.start,
    end: f.end,
    difficultyId: f.difficultyId,
    until: null,
    ...(title ? { title } : {}),
  };
};

/** The first thing wrong with the form (the server refuses the same), or null. */
export const formProblem = (
  f: ScheduleForm,
  opts: {
    /** Schedules that are current or upcoming (ended ones don't count). */
    scheduleCount: number;
    adds: boolean;
    /** An edit: it can't apply before today, nor after the schedule's end. */
    edit?: { today: string; until: string | null };
  },
): string | null => {
  if (f.days.length === 0) return 'Pick at least one day.';
  if (!timeOk(f.start)) return 'Start time needs hours and minutes (hh:mm).';
  if (!timeOk(f.end)) return 'End time needs hours and minutes (hh:mm).';
  if (f.title.trim().length > CALENDAR_LIMITS.title)
    return `Title is at most ${CALENDAR_LIMITS.title} characters.`;
  if (!dateOk(f.from)) return 'Pick a date.';
  if (opts.edit) {
    if (f.from < opts.edit.today)
      return 'Apply from today or later: earlier nights keep their old times.';
    if (opts.edit.until !== null && f.from > opts.edit.until)
      return `This schedule ends on ${opts.edit.until}: pick a date up to then.`;
  }
  if (opts.adds && opts.scheduleCount >= CALENDAR_LIMITS.schedules)
    return `At most ${CALENDAR_LIMITS.schedules} running schedules. End one first.`;
  return null;
};

/** How many schedules count toward the cap: those not yet ended. */
export const runningCount = (
  schedules: Record<string, Schedule>,
  today: string,
): number =>
  Object.values(schedules).filter((s) => s && kindOf(s, today) !== 'past')
    .length;

export type ScheduleKind = 'current' | 'upcoming' | 'past';

export const kindOf = (s: Schedule, today: string): ScheduleKind => {
  if (s.until !== null && s.until < today) return 'past';
  if (s.from > today) return 'upcoming';
  return 'current';
};

/** Current and upcoming schedules (soonest start first), and the ended ones (newest first). */
export const splitSchedules = (
  schedules: Record<string, Schedule>,
  today: string,
): { active: [string, Schedule][]; past: [string, Schedule][] } => {
  const all = Object.entries(schedules).filter(
    ([, s]) => s && Array.isArray(s.days),
  );
  const byFrom = (a: [string, Schedule], b: [string, Schedule]) =>
    a[1].from.localeCompare(b[1].from) || a[0].localeCompare(b[0]);
  return {
    active: all.filter(([, s]) => kindOf(s, today) !== 'past').sort(byFrom),
    past: all
      .filter(([, s]) => kindOf(s, today) === 'past')
      .sort((a, b) => byFrom(b, a)),
  };
};

/** The date an "End" asks for first: today, but never before the schedule starts. */
export const endDefault = (s: Schedule, today: string): string =>
  today < s.from ? s.from : today;

/** Why `until` is wrong for this schedule, or null. */
export const endProblem = (
  s: Schedule,
  until: string,
  today: string,
): string | null => {
  if (!dateOk(until)) return 'Pick a date.';
  if (until < today)
    return 'Pick today or later: past nights stay as they were.';
  if (until < s.from) return `It starts on ${s.from}: pick that day or later.`;
  return null;
};

/**
 * One line of what an edit changes, from the apply date on:
 * "Adds Thu nights from Dec 10; Mon nights end after Dec 9."
 * `fmt` writes a yyyy-mm-dd date ("Dec 10").
 */
export const describeChange = (
  old: Schedule,
  next: Omit<Schedule, 'from'>,
  from: string,
  fmt: (date: string) => string,
): string => {
  if (!dateOk(from)) return '';
  if (old.from >= from) {
    return `It hasn't started by ${fmt(from)}, so it is replaced as it stands (still from ${fmt(old.from)}).`;
  }
  const last = fmt(addDays(from, -1));
  const sameTime =
    old.start === next.start &&
    old.end === next.end &&
    old.difficultyId === next.difficultyId;
  const day = (d: number) => DAY_SHORT[d];
  const added = next.days.filter((d) => !old.days.includes(d));
  const dropped = old.days.filter((d) => !next.days.includes(d));
  const parts: string[] = [];
  if (added.length)
    parts.push(`Adds ${added.map(day).join(', ')} nights from ${fmt(from)}`);
  if (dropped.length)
    parts.push(`${dropped.map(day).join(', ')} nights end after ${last}`);
  if (!sameTime) {
    const kept = next.days.filter((d) => old.days.includes(d));
    const what = [
      old.start !== next.start || old.end !== next.end
        ? `now ${timeSpan(next.start, next.end)}`
        : '',
      old.difficultyId !== next.difficultyId
        ? difficultyLabel(next.difficultyId)
        : '',
    ]
      .filter(Boolean)
      .join(', ');
    if (kept.length)
      parts.push(
        `${kept.map(day).join(', ')} nights from ${fmt(from)}: ${what}`,
      );
  }
  if (!parts.length) {
    return (old.title ?? '') === (next.title ?? '')
      ? 'Nothing changes.'
      : `Only the title changes, from ${fmt(from)}.`;
  }
  return `${parts.join('; ')}.`;
};

// ---- One-off nights ----------------------------------------------------------------

export type ExtraForm = {
  date: string;
  start: string;
  end: string;
  difficultyId: Schedule['difficultyId'];
  title: string;
};

export const emptyExtra = (date: string): ExtraForm => ({
  date,
  start: '20:00',
  end: '23:30',
  difficultyId: 16,
  title: '',
});

export const extraProblem = (
  f: ExtraForm,
  opts: { extraCount: number },
): string | null => {
  if (!dateOk(f.date)) return 'Pick a date.';
  if (!timeOk(f.start)) return 'Start time needs hours and minutes (hh:mm).';
  if (!timeOk(f.end)) return 'End time needs hours and minutes (hh:mm).';
  if (f.title.trim().length > CALENDAR_LIMITS.title)
    return `Title is at most ${CALENDAR_LIMITS.title} characters.`;
  if (opts.extraCount >= CALENDAR_LIMITS.extra)
    return `At most ${CALENDAR_LIMITS.extra} one-off nights. Remove an old one first.`;
  return null;
};

export const extraBody = (f: ExtraForm): ExtraNight => {
  const title = f.title.trim();
  return {
    date: f.date,
    start: f.start,
    end: f.end,
    difficultyId: f.difficultyId,
    ...(title ? { title } : {}),
  };
};

/** A cancel note, trimmed to what the server keeps (120 characters). */
export const cleanNote = (note: string): string =>
  note.trim().slice(0, CALENDAR_LIMITS.note);
