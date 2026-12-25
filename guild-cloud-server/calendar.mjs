// [RoomFortyRecorder] The calendar (WoWUtils wave 4): raid nights, signups
// and time away, as shared documents (collab.mjs).
//
//   calendar/config   the guild's time zone, raid schedules, one-off nights,
//                     cancelled nights and officers' attendance marks
//   calendar/away     time away: a player is Absent on every night inside it
//   signups/<week>    answers for the raid nights of one raid week (the
//                     Tuesday from plans.mjs weekOf, so a Monday raid is in
//                     the week before, like setup/<difficulty>-<week>)
//
// Nights are never stored: `nightsBetween(config, from, to)` derives them
// from the schedules. A schedule is changed by ending it (`until`) and
// starting a new one, so nights already past never move. Shapes:
// docs/Calendar.md, and src/renderer/calendar/model.ts in the app (keep them
// in step; tests/calendar/nights.json is checked by both sides).
//
// Who may change what:
//   - calendarEdit (officers): everything.
//   - calendarView: their own answer (the roster card whose discordId is
//     theirs) on nights that haven't started and aren't cancelled, and their
//     own time away. Answers are keyed by roster player id (pid).

import { weekOf } from './plans.mjs';

export const CALENDAR_TYPE = 'calendar';
export const SIGNUPS_TYPE = 'signups';
export const CONFIG_ID = 'config';
export const AWAY_ID = 'away';
export const DEFAULT_TZ = 'America/New_York';
export const STATUSES = ['present', 'absent', 'tentative', 'late', 'standby'];
// An officer's word on a night: `benched` = There (the bench is attending),
// `excused` = Out, `noshow` = missing without posting out. The first two are
// older than their meaning; they stay so saved marks and older apps still work.
export const MARKS = ['benched', 'excused', 'noshow'];
// Caps on what a document can hold. `schedules` counts running and upcoming
// schedules only (ended ones are history); `extra`, `cancelled`, `markNights`
// and `away` count entries from the last year and later; `storedSchedules`
// bounds everything kept. The 2 MB document cap in collab.mjs is the backstop.
export const LIMITS = {
  schedules: 20,
  storedSchedules: 200,
  awayPerPlayer: 20,
  recentDays: 365,
  extra: 200,
  cancelled: 500,
  markNights: 500,
  marksPerNight: 60,
  away: 500,
  awayDays: 180,
  answersPerNight: 60,
  nightsPerWeek: 21,
  note: 120,
  title: 40,
  weeksAhead: 26,
};

const DAY = 86400000;
const HOUR = 3600000;
const MINUTE = 60000;

const PLAYER_ID = /^p[a-z0-9]{6,20}$/;
const RESERVED_IDS = new Set(['prototype', 'constructor', '__proto__']);
const playerIdOk = (id) => typeof id === 'string' && PLAYER_ID.test(id) && !RESERVED_IDS.has(id);
const SCHEDULE_ID = /^s[a-z0-9]{6,20}$/;
const EXTRA_KEY = /^x[a-z0-9]{6,20}$/;
const AWAY_ID_RE = /^a[a-z0-9]{6,20}$/;
const DATE = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/;
const TIME = /^([01][0-9]|2[0-3]):([0-5][0-9])$/;
// <yyyy-mm-dd>-<schedule id> or <yyyy-mm-dd>-<x…> (a one-off night).
const NIGHT_ID = /^([0-9]{4}-[0-9]{2}-[0-9]{2})-((s|x)[a-z0-9]{6,20})$/;
const DISCORD_ID = /^\d{5,25}$/;
const DIFFICULTIES = [14, 15, 16, 17];

// eslint-disable-next-line no-control-regex -- the point is to refuse control characters
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const own = (v, key) => (isPlain(v) && Object.hasOwn(v, key) ? v[key] : undefined);
const countOf = (v) => (isPlain(v) ? Object.keys(v).length : 0);
const str = (v, min, max) => typeof v === 'string' && v.length >= min && v.length <= max && !CONTROL.test(v);
const finite = (v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1e15;

/** A real calendar date 'yyyy-mm-dd'. */
export const dateOk = (v) => {
  const m = typeof v === 'string' ? DATE.exec(v) : null;
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return y >= 2000 && date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
};
const timeOk = (v) => typeof v === 'string' && TIME.test(v);

const zoneOkCache = new Map();
/** Is this an IANA time zone this runtime knows? */
export const timeZoneOk = (tz) => {
  if (typeof tz !== 'string' || tz.length < 1 || tz.length > 64 || CONTROL.test(tz)) return false;
  if (zoneOkCache.has(tz)) return zoneOkCache.get(tz);
  let ok = false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    ok = true;
  } catch {
    ok = false;
  }
  if (zoneOkCache.size < 200) zoneOkCache.set(tz, ok);
  return ok;
};

// ---- Time zones ------------------------------------------------------------------------

const formatters = new Map();
const formatterOf = (tz) => {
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

const WEEKDAYS = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** The wall clock in `tz` at `ms`: { y, mo, d, h, mi, s, weekday }. */
export const zonedParts = (ms, tz) => {
  const out = {};
  for (const part of formatterOf(tz).formatToParts(new Date(ms))) out[part.type] = part.value;
  return {
    y: Number(out.year),
    mo: Number(out.month),
    d: Number(out.day),
    h: Number(out.hour) % 24,
    mi: Number(out.minute),
    s: Number(out.second),
    weekday: WEEKDAYS[out.weekday],
  };
};

/** How far `tz` is ahead of UTC at `ms`, in ms. */
const offsetAt = (ms, tz) => {
  const p = zonedParts(ms, tz);
  const asUtc = Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s);
  return asUtc - Math.floor(ms / 1000) * 1000;
};

/**
 * The instant the wall clock in `tz` reads `date` `time` ('yyyy-mm-dd',
 * 'hh:mm'). A time skipped by a DST jump lands one hour later. A time that
 * happens twice (the hour clocks go back) can resolve to either occurrence,
 * the same way here and in the app; raid times never fall in that hour.
 */
export const zonedToUtc = (date, time, tz) => {
  const [y, mo, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  const first = wall - offsetAt(wall, tz);
  const second = wall - offsetAt(first, tz);
  if (first === second) return first;
  // Two candidates: take the earliest one that reads back as the wall clock.
  const reads = (ms) => {
    const p = zonedParts(ms, tz);
    return Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi) === wall;
  };
  const both = [first, second].sort((a, b) => a - b);
  for (const ms of both) if (reads(ms)) return ms;
  return Math.max(first, second);
};

/** The date 'yyyy-mm-dd' the wall clock in `tz` shows at `ms`. */
export const zonedDate = (ms, tz) => {
  const p = zonedParts(ms, tz);
  return `${String(p.y).padStart(4, '0')}-${String(p.mo).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
};

/** 'yyyy-mm-dd' plus `n` days. */
export const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const weekdayOf = (date) => new Date(Date.parse(`${date}T00:00:00Z`)).getUTCDay();

// ---- Nights ----------------------------------------------------------------------------

/** The time zone a config uses (the default when unset or unknown). */
export const zoneOf = (config) => (timeZoneOk(config?.tz) ? config.tz : DEFAULT_TZ);

/** Start and end of a night held on `date` from `start` to `end` (an end at or before the start is the next day). */
const span = (date, start, end, tz) => {
  const startAt = zonedToUtc(date, start, tz);
  const endDate = end <= start ? addDays(date, 1) : date;
  return { startAt, endAt: zonedToUtc(endDate, end, tz) };
};

/**
 * Every raid night starting in [fromMs, toMs), oldest first:
 * { id, date, start, end, startAt, endAt, week, difficultyId, title,
 *   scheduleId (null for a one-off), cancelled }.
 * `date` is the night's date in the guild's time zone; `week` is
 * weekOf(startAt), the signups document it belongs to.
 */
export const nightsBetween = (config, fromMs, toMs) => {
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || toMs <= fromMs) return [];
  const tz = zoneOf(config);
  const cancelled = isPlain(config?.cancelled) ? config.cancelled : {};
  const nights = [];
  const push = (id, date, entry, scheduleId) => {
    const { startAt, endAt } = span(date, entry.start, entry.end, tz);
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
      cancelled: Object.hasOwn(cancelled, id),
    });
  };
  // Dates in the guild's zone that can hold a night starting in the range
  // (a day either side covers any offset).
  const first = addDays(zonedDate(fromMs, tz), -1);
  const last = addDays(zonedDate(toMs, tz), 1);
  const dayCount = Math.round((Date.parse(`${last}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`)) / DAY);
  const schedules = Object.entries(isPlain(config?.schedules) ? config.schedules : {}).filter(
    ([sid, s]) => SCHEDULE_ID.test(sid) && scheduleOk(s),
  );
  if (dayCount <= 800) {
    for (let i = 0; i <= dayCount; i += 1) {
      const date = addDays(first, i);
      const weekday = weekdayOf(date);
      for (const [sid, s] of schedules) {
        if (date < s.from || (s.until !== null && date > s.until)) continue;
        if (!s.days.includes(weekday)) continue;
        push(`${date}-${sid}`, date, s, sid);
      }
    }
  }
  for (const [key, x] of Object.entries(isPlain(config?.extra) ? config.extra : {})) {
    const m = NIGHT_ID.exec(key);
    if (!m || m[3] !== 'x' || !extraOk(x) || x.date !== m[1]) continue;
    push(key, x.date, x, null);
  }
  return nights.sort((a, b) => a.startAt - b.startAt || (a.id < b.id ? -1 : 1));
};

/** The night with this id, or null (derived from the config). */
export const nightById = (config, nightId) => {
  const m = typeof nightId === 'string' ? NIGHT_ID.exec(nightId) : null;
  if (!m || !dateOk(m[1])) return null;
  const tz = zoneOf(config);
  // Any night held on that date starts within this window.
  const from = zonedToUtc(addDays(m[1], -1), '00:00', tz);
  const to = zonedToUtc(addDays(m[1], 2), '00:00', tz);
  return nightsBetween(config, from, to).find((n) => n.id === nightId) ?? null;
};

/**
 * What a player's answer for a night is: their own answer, else Absent when
 * time away covers the night's date, else 'pending' (never stored).
 * Returns { status, note, away }.
 */
export const statusFor = (night, pid, signups, away) => {
  const answer = own(own(signups?.nights, night.id), pid);
  if (isPlain(answer) && STATUSES.includes(answer.status)) {
    return { status: answer.status, note: typeof answer.note === 'string' ? answer.note : '', away: false };
  }
  for (const entry of Object.values(isPlain(away?.away) ? away.away : {})) {
    if (isPlain(entry) && entry.pid === pid && entry.from <= night.date && night.date <= entry.to) {
      return { status: 'absent', note: typeof entry.note === 'string' ? entry.note : '', away: true };
    }
  }
  return { status: 'pending', note: '', away: false };
};

// ---- Validation ------------------------------------------------------------------------

const MSG = {
  notCalendar: "That isn't part of the calendar",
  notSignups: "That isn't part of a raid week's signups",
  shape: "That doesn't look like a calendar entry",
  tz: 'That is not a time zone',
  days: 'Raid days must be a list of weekdays (0 = Sunday … 6 = Saturday)',
  time: 'A time must be hh:mm (24-hour)',
  difficulty: 'A difficulty must be LFR, Normal, Heroic or Mythic',
  date: 'A date must be yyyy-mm-dd',
  until: 'A schedule must end on or after the day it starts',
  title: `A title can be at most ${LIMITS.title} characters`,
  note: `A note can be at most ${LIMITS.note} characters`,
  status: 'An answer must be present, absent, tentative, late or standby',
  mark: 'A mark must be benched, excused or noshow',
  player: 'That is not a player id',
  awaySpan: `Time away must end on or after it starts, and last at most ${LIMITS.awayDays} days`,
  by: 'That is not a member id',
  extraDate: "A one-off night's id must start with its date",
};

const daysOk = (v) =>
  Array.isArray(v) && v.length >= 1 && v.length <= 7 && v.every((d) => Number.isInteger(d) && d >= 0 && d <= 6) && new Set(v).size === v.length;

const SCHEDULE_FIELDS = {
  days: [daysOk, MSG.days],
  start: [timeOk, MSG.time],
  end: [timeOk, MSG.time],
  difficultyId: [(v) => DIFFICULTIES.includes(v), MSG.difficulty],
  from: [dateOk, MSG.date],
  until: [(v) => v === null || dateOk(v), MSG.date],
  title: [(v) => str(v, 0, LIMITS.title), MSG.title],
};
const SCHEDULE_REQUIRED = ['days', 'start', 'end', 'difficultyId', 'from', 'until'];
const EXTRA_FIELDS = {
  date: [dateOk, MSG.date],
  start: [timeOk, MSG.time],
  end: [timeOk, MSG.time],
  difficultyId: [(v) => DIFFICULTIES.includes(v), MSG.difficulty],
  title: [(v) => str(v, 0, LIMITS.title), MSG.title],
};
const EXTRA_REQUIRED = ['date', 'start', 'end', 'difficultyId'];
const CANCEL_FIELDS = {
  by: [(v) => typeof v === 'string' && DISCORD_ID.test(v), MSG.by],
  at: [finite, MSG.shape],
  note: [(v) => str(v, 0, LIMITS.note), MSG.note],
};
const CANCEL_REQUIRED = ['by', 'at'];
const ANSWER_FIELDS = {
  status: [(v) => STATUSES.includes(v), MSG.status],
  note: [(v) => str(v, 0, LIMITS.note), MSG.note],
  by: [(v) => typeof v === 'string' && DISCORD_ID.test(v), MSG.by],
  at: [finite, MSG.shape],
};
const ANSWER_REQUIRED = ['status', 'by', 'at'];
const AWAY_FIELDS = {
  pid: [playerIdOk, MSG.player],
  from: [dateOk, MSG.date],
  to: [dateOk, MSG.date],
  note: [(v) => str(v, 0, LIMITS.note), MSG.note],
  by: [(v) => typeof v === 'string' && DISCORD_ID.test(v), MSG.by],
};
const AWAY_REQUIRED = ['pid', 'from', 'to', 'by'];

const checkEntry = (fields, required, value) => {
  if (!isPlain(value)) return MSG.shape;
  for (const key of Object.keys(value)) if (!Object.hasOwn(fields, key)) return MSG.shape;
  for (const key of required) if (!Object.hasOwn(value, key)) return MSG.shape;
  for (const [key, v] of Object.entries(value)) {
    const [ok, message] = fields[key];
    if (!ok(v)) return message;
  }
  return true;
};

function scheduleOk(s) {
  return checkEntry(SCHEDULE_FIELDS, SCHEDULE_REQUIRED, s) === true && (s.until === null || s.until >= s.from);
}
function extraOk(x) {
  return checkEntry(EXTRA_FIELDS, EXTRA_REQUIRED, x) === true;
}

const awaySpanOk = (a) => {
  if (a.to < a.from) return false;
  return (Date.parse(`${a.to}T00:00:00Z`) - Date.parse(`${a.from}T00:00:00Z`)) / DAY < LIMITS.awayDays;
};

/** Does this op change calendar/<id> in a way the type allows? true, or the message to show. */
export const validateCalendarOp = (op, id) => {
  if (!Array.isArray(op?.path) || op.op === 'inc') return MSG.notCalendar;
  const [section, key, field] = op.path;
  const len = op.path.length;
  if (id === AWAY_ID) {
    if (section !== 'away' || !AWAY_ID_RE.test(key ?? '') || len !== 2) return MSG.notCalendar;
    if (op.op === 'del') return true;
    if (op.op !== 'set') return MSG.notCalendar;
    const problem = checkEntry(AWAY_FIELDS, AWAY_REQUIRED, op.value);
    if (problem !== true) return problem;
    return awaySpanOk(op.value) ? true : MSG.awaySpan;
  }
  if (id !== CONFIG_ID) return MSG.notCalendar;
  if (section === 'tz') {
    if (len !== 1) return MSG.notCalendar;
    if (op.op === 'del') return true;
    return op.op === 'set' && timeZoneOk(op.value) ? true : MSG.tz;
  }
  if (section === 'schedules') {
    if (!SCHEDULE_ID.test(key ?? '')) return MSG.notCalendar;
    if (len === 2) {
      if (op.op === 'del') return true;
      if (op.op !== 'set') return MSG.notCalendar;
      const problem = checkEntry(SCHEDULE_FIELDS, SCHEDULE_REQUIRED, op.value);
      if (problem !== true) return problem;
      return op.value.until === null || op.value.until >= op.value.from ? true : MSG.until;
    }
    // Only `until` (end a schedule) and `title` change on their own: the rest
    // would move nights already past.
    if (len === 3 && (field === 'until' || field === 'title')) {
      if (op.op === 'set') return SCHEDULE_FIELDS[field][0](op.value) ? true : SCHEDULE_FIELDS[field][1];
      if (op.op === 'del' && field === 'title') return true;
    }
    return MSG.notCalendar;
  }
  if (section === 'extra') {
    const m = NIGHT_ID.exec(key ?? '');
    if (!m || m[3] !== 'x' || len !== 2) return MSG.notCalendar;
    if (op.op === 'del') return true;
    if (op.op !== 'set') return MSG.notCalendar;
    const problem = checkEntry(EXTRA_FIELDS, EXTRA_REQUIRED, op.value);
    if (problem !== true) return problem;
    return op.value.date === m[1] ? true : MSG.extraDate;
  }
  if (section === 'cancelled') {
    if (!NIGHT_ID.test(key ?? '') || len !== 2) return MSG.notCalendar;
    if (op.op === 'del') return true;
    return op.op === 'set' ? checkEntry(CANCEL_FIELDS, CANCEL_REQUIRED, op.value) : MSG.notCalendar;
  }
  if (section === 'marks') {
    if (!NIGHT_ID.test(key ?? '')) return MSG.notCalendar;
    if (len === 2) return op.op === 'del' ? true : MSG.notCalendar;
    if (len !== 3 || !playerIdOk(field)) return MSG.notCalendar;
    if (op.op === 'del') return true;
    return op.op === 'set' && MARKS.includes(op.value) ? true : MSG.mark;
  }
  return MSG.notCalendar;
};

/** Does this op change signups/<week>? true, or the message to show. */
export const validateSignupsOp = (op) => {
  if (!Array.isArray(op?.path) || op.op === 'inc') return MSG.notSignups;
  const [section, nightId, pid] = op.path;
  if (section !== 'nights' || !NIGHT_ID.test(nightId ?? '') || op.path.length !== 3 || !playerIdOk(pid)) return MSG.notSignups;
  if (op.op === 'del') return true;
  if (op.op !== 'set') return MSG.notSignups;
  return checkEntry(ANSWER_FIELDS, ANSWER_REQUIRED, op.value);
};

// ---- Who may ---------------------------------------------------------------------------

const ONLY_OFFICERS = 'Only officers can change the raid schedule';
const ONLY_OWN = 'You can only answer for yourself';
const NO_CARD = 'Claim your spot on the roster first (Roster → Raid team)';
const NOT_ON_ROSTER = "That player isn't on the roster";
const NO_NIGHT = "That raid night isn't on the calendar";
const WRONG_WEEK = "That raid night isn't in this week";
const STARTED = 'That raid night has started: ask an officer to change your answer';
const CANCELLED = 'That raid night was cancelled';
const FULL = 'The calendar is full';
const NOT_YOU = 'An answer must name who gave it';

const players = async (ctx) => {
  const team = await ctx.peek?.('roster', 'team');
  return isPlain(team?.data?.players) ? team.data.players : {};
};
/** The pid of this member's roster card, or null. */
const cardOf = (all, discordId) => {
  for (const [pid, p] of Object.entries(all)) if (isPlain(p) && p.discordId === discordId) return pid;
  return null;
};
const configOf = async (ctx) => (await ctx.peek?.(CALENDAR_TYPE, CONFIG_ID))?.data ?? {};

/** Today's date in the guild's time zone. */
const todayOf = (config, ctx) => zonedDate((ctx.now ?? Date.now)(), zoneOf(config));
/** Entries of `section` keyed by night id whose date is within the last year or later. */
const recentNights = (section, today) => {
  const since = addDays(today, -LIMITS.recentDays);
  return Object.keys(isPlain(section) ? section : {}).filter((key) => (NIGHT_ID.exec(key)?.[1] ?? '') >= since).length;
};
/** Schedules still running or not started yet. */
const runningSchedules = (schedules, today) =>
  Object.values(isPlain(schedules) ? schedules : {}).filter((s) => isPlain(s) && (s.until === null || s.until >= today)).length;

export const authorizeCalendarOp = async (person, op, doc, ctx) => {
  const id = ctx?.id ?? doc?.id;
  if (id !== CONFIG_ID && id !== AWAY_ID) return 'Not the calendar';
  if (!(await ctx.can(person, 'calendarView'))) return "Your rank can't see the calendar";
  const officer = (await ctx.can(person, 'calendarEdit')) === true;
  const data = doc.data ?? {};
  const me = String(person.discordId ?? '');
  const [section, key] = op.path;
  const adding = op.op === 'set' && op.path.length === 2;

  if (id === CONFIG_ID) {
    if (!officer) return ONLY_OFFICERS;
    const today = todayOf(data, ctx);
    const isNew = own(data[section], key) === undefined;
    if (adding && section === 'schedules') {
      const stillRuns = op.value.until === null || op.value.until >= today;
      const before = own(data.schedules, key);
      const wasRunning = isPlain(before) && (before.until === null || before.until >= today);
      if (stillRuns && !wasRunning && runningSchedules(data.schedules, today) + 1 > LIMITS.schedules) {
        return `At most ${LIMITS.schedules} running schedules: end one first`;
      }
      if (isNew && countOf(data.schedules) + 1 > LIMITS.storedSchedules) return FULL;
    }
    if (section === 'schedules' && op.path.length === 3) {
      // `until` / `title` change a schedule that exists, and never end it
      // before it began (that would erase its nights, past ones too).
      const before = own(data.schedules, key);
      if (!isPlain(before)) return 'That schedule is gone';
      if (op.op === 'set' && op.path[2] === 'until' && op.value !== null && op.value < before.from) {
        return MSG.until;
      }
    }
    if (section === 'schedules' && op.op === 'set' && op.path[2] === 'until') {
      // Reopening an ended schedule makes it count again.
      const before = own(data.schedules, key);
      const wasRunning = isPlain(before) && (before.until === null || before.until >= today);
      const stillRuns = op.value === null || op.value >= today;
      if (stillRuns && !wasRunning && runningSchedules(data.schedules, today) + 1 > LIMITS.schedules) {
        return `At most ${LIMITS.schedules} running schedules: end one first`;
      }
    }
    if (adding && (section === 'extra' || section === 'cancelled') && isNew) {
      const cap = section === 'extra' ? LIMITS.extra : LIMITS.cancelled;
      if (recentNights(data[section], today) + 1 > cap) return FULL;
    }
    if (adding && section === 'cancelled' && op.value.by !== me) return NOT_YOU;
    if (section === 'marks' && op.op === 'set' && op.path.length === 3) {
      const night = own(data.marks, key);
      if (night === undefined && recentNights(data.marks, today) + 1 > LIMITS.markNights) return FULL;
      if (own(night, op.path[2]) === undefined && countOf(night) + 1 > LIMITS.marksPerNight) return FULL;
    }
    return true;
  }

  // calendar/away
  const existing = own(data.away, key);
  const config = await configOf(ctx);
  const today = todayOf(config, ctx);
  if (adding && existing === undefined) {
    const since = addDays(today, -LIMITS.recentDays);
    const recent = Object.values(isPlain(data.away) ? data.away : {}).filter((a) => isPlain(a) && a.to >= since).length;
    if (recent + 1 > LIMITS.away) return FULL;
  }
  if (op.op === 'set' && op.value.by !== me) return NOT_YOU;
  if (officer) {
    if (op.op === 'set' && !Object.hasOwn(await players(ctx), op.value.pid)) return NOT_ON_ROSTER;
    return true;
  }
  const mine = cardOf(await players(ctx), me);
  if (!mine) return NO_CARD;
  if (existing !== undefined && existing.pid !== mine) return ONLY_OWN;
  if (op.op === 'set' && op.value.pid !== mine) return ONLY_OWN;
  // Raiders can't excuse nights already past. Dates before `open` are past
  // for this: earlier days, and today once one of tonight's raids has started
  // (signups lock at the start too). New time away starts on `open` or later;
  // time away that has started can only be ended early (its start stays, its
  // end no earlier than the day before `open`), never removed or stretched back
  // over past nights; time away that has ended is left as it is.
  const now = (ctx.now ?? Date.now)();
  const tonightStarted = nightsBetween(config, now - DAY, now + 1).some(
    (n) => n.date === today && !n.cancelled && n.startAt <= now,
  );
  const open = tonightStarted ? addDays(today, 1) : today;
  if (existing !== undefined && existing.to < today) return 'That time away has ended: ask an officer to change it';
  const started = existing !== undefined && existing.from < open;
  if (op.op === 'del' && started) return 'That time away has started: end it early instead';
  if (op.op === 'set') {
    if (started) {
      if (op.value.from !== existing.from || op.value.to < addDays(open, -1)) {
        const earliest = new Date(`${addDays(open, -1)}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
        return `That time away has started: you can only change when it ends, ${earliest} at the earliest`;
      }
    } else if (op.value.from < open) {
      return tonightStarted
        ? "Tonight's raid has started: time away can start tomorrow at the earliest (ask an officer for earlier dates)"
        : 'Time away can start today at the earliest (ask an officer for earlier dates)';
    }
    if (existing === undefined) {
      const mineCount = Object.values(isPlain(data.away) ? data.away : {}).filter(
        (a) => isPlain(a) && a.pid === mine && a.to >= today,
      ).length;
      if (mineCount + 1 > LIMITS.awayPerPlayer) return `You can have at most ${LIMITS.awayPerPlayer} upcoming time away entries`;
    }
  }
  return true;
};

export const authorizeSignupsOp = async (person, op, doc, ctx) => {
  const week = ctx?.id ?? doc?.id;
  if (!dateOk(week) || weekdayOf(week) !== 2) return 'Not a raid week';
  if (!(await ctx.can(person, 'calendarView'))) return "Your rank can't see the calendar";
  const officer = (await ctx.can(person, 'calendarEdit')) === true;
  const me = String(person.discordId ?? '');
  const [, nightId, pid] = op.path;
  const data = doc.data ?? {};
  const now = (ctx.now ?? Date.now)();

  const night = nightById(await configOf(ctx), nightId);
  // A night that's gone (a schedule ended early): its answers may still be removed.
  if (!night) return op.op === 'del' && officer ? true : NO_NIGHT;
  if (night.week !== week) return WRONG_WEEK;
  if (Date.parse(`${week}T00:00:00Z`) > Date.parse(`${weekOf(now)}T00:00:00Z`) + LIMITS.weeksAhead * 7 * DAY) {
    return 'That raid week is too far ahead';
  }
  if (op.op === 'set') {
    if (op.value.by !== me) return NOT_YOU;
    const answers = own(data.nights, nightId);
    if (own(answers, pid) === undefined && countOf(answers) + 1 > LIMITS.answersPerNight) return FULL;
    if (answers === undefined && countOf(data.nights) + 1 > LIMITS.nightsPerWeek) return FULL;
  }
  const all = await players(ctx);
  if (officer) {
    if (op.op === 'set' && !Object.hasOwn(all, pid)) return NOT_ON_ROSTER;
    return true;
  }
  const mine = cardOf(all, me);
  if (!mine) return NO_CARD;
  if (pid !== mine) return ONLY_OWN;
  if (night.cancelled) return CANCELLED;
  if (now >= night.startAt) return STARTED;
  return true;
};

export const calendarDocType = {
  view: async (person, ctx) =>
    (ctx?.id === CONFIG_ID || ctx?.id === AWAY_ID) && (await ctx.can(person, 'calendarView')) === true,
  authorize: authorizeCalendarOp,
  // collab passes the op's context (with the doc id) as the second argument.
  validate: (op, ctx) => validateCalendarOp(op, ctx?.id),
  initial: (id) =>
    id === AWAY_ID ? { v: 1, away: {} } : { v: 1, tz: DEFAULT_TZ, schedules: {}, extra: {}, cancelled: {}, marks: {} },
};

export const signupsDocType = {
  view: async (person, ctx) =>
    dateOk(ctx?.id) && weekdayOf(ctx.id) === 2 && (await ctx.can(person, 'calendarView')) === true,
  authorize: authorizeSignupsOp,
  validate: validateSignupsOp,
  initial: () => ({ v: 1, nights: {} }),
};

/** Register both document types on a collab engine. */
export const registerCalendarTypes = (collab) => {
  collab.registerDocType(CALENDAR_TYPE, calendarDocType);
  collab.registerDocType(SIGNUPS_TYPE, signupsDocType);
};
