// [RoomFortyRecorder] Roster page, Setups: who signed up (wave 4), the pure
// parts. Which raid nights belong to the setup, who is not Present on them
// (the badges on each row), and "Bench everyone Absent" as ops. Tested in
// setupsSignups.test.ts.
import {
  nightsBetween,
  statusFor,
  STATUS_LABEL,
  type AwayData,
  type CalendarConfig,
  type Night,
  type ShownStatus,
  type SignupsData,
} from '../../calendar/model';
import type { CollabOp, RosterData, SetupData } from '../model';
import { activePlayerIds, liveBossIds, seatOf, seatOps } from './setupModel';

const HOUR = 3600000;
const DAY = 24 * HOUR;

/** The instant a raid week (its Tuesday, 'yyyy-mm-dd') starts: Tuesday 15:00 UTC. */
export const weekStartAt = (week: string): number =>
  Date.parse(`${week}T00:00:00Z`) + 15 * HOUR;

/**
 * The nights of this raid week at this difficulty that are on (not
 * cancelled). A Monday raid belongs to the week that began the Tuesday before.
 */
export const setupNights = (
  config: Partial<CalendarConfig> | null | undefined,
  week: string,
  difficultyId: number,
): Night[] => {
  const from = weekStartAt(week);
  return nightsBetween(config, from, from + 7 * DAY).filter(
    (n) => n.week === week && n.difficultyId === difficultyId && !n.cancelled,
  );
};

/** "Mon" for a night's date in the guild's time zone. */
export const nightWeekday = (night: Pick<Night, 'date'>): string =>
  new Date(`${night.date}T12:00:00Z`).toLocaleDateString('en-US', {
    weekday: 'short',
    timeZone: 'UTC',
  });

export type Badge = {
  nightId: string;
  /** "Mon". */
  day: string;
  status: Exclude<ShownStatus, 'present'>;
  note: string;
  /** Absent because of time away. */
  away: boolean;
  /** "Mon Absent". */
  text: string;
};

/** Each player's nights where they are not Present, in night order. Players with none are left out. */
export const badgesFor = (
  nights: readonly Night[],
  pids: readonly string[],
  signups: SignupsData | null | undefined,
  away: AwayData | null | undefined,
): Map<string, Badge[]> => {
  const out = new Map<string, Badge[]>();
  pids.forEach((pid) => {
    const list: Badge[] = [];
    nights.forEach((night) => {
      const s = statusFor(night, pid, signups, away);
      if (s.status === 'present') return;
      const day = nightWeekday(night);
      list.push({
        nightId: night.id,
        day,
        status: s.status,
        note: s.note,
        away: s.away,
        text: `${day} ${STATUS_LABEL[s.status]}`,
      });
    });
    if (list.length) out.set(pid, list);
  });
  return out;
};

export type SignupSummary = {
  nights: number;
  counts: Record<ShownStatus, number>;
};

/** How many answers of each kind the week's nights hold (one per player and night). */
export const summarize = (
  nights: readonly Night[],
  pids: readonly string[],
  signups: SignupsData | null | undefined,
  away: AwayData | null | undefined,
): SignupSummary => {
  const counts: Record<ShownStatus, number> = {
    present: 0,
    late: 0,
    tentative: 0,
    standby: 0,
    absent: 0,
    pending: 0,
  };
  nights.forEach((night) =>
    pids.forEach((pid) => {
      counts[statusFor(night, pid, signups, away).status] += 1;
    }),
  );
  return { nights: nights.length, counts };
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** "Signups for this week: 3 nights · 4 Absent · 2 Late · 5 Pending" (only what is there). */
export const summaryLine = (s: SignupSummary): string => {
  const parts = (['absent', 'late', 'tentative', 'standby', 'pending'] as const)
    .filter((k) => s.counts[k] > 0)
    .map((k) => `${s.counts[k]} ${STATUS_LABEL[k]}`);
  return [plural(s.nights, 'night'), ...parts].join(' · ');
};

/** Players Absent (answered or on time away) on every one of the nights. None when there are no nights. */
export const absentAllWeek = (
  nights: readonly Night[],
  pids: readonly string[],
  signups: SignupsData | null | undefined,
  away: AwayData | null | undefined,
): string[] =>
  nights.length === 0
    ? []
    : pids.filter((pid) =>
        nights.every(
          (n) => statusFor(n, pid, signups, away).status === 'absent',
        ),
      );

export type BenchPlan = {
  ops: CollabOp[];
  /** Players who change on at least one boss. */
  players: number;
  /** Bosses where at least one player changes. */
  bosses: number;
  /** Seats pinned in that were left alone. */
  locked: number;
  /** Players with a pinned seat that was left alone. */
  lockedPlayers: number;
};

/**
 * Seat these players out on every boss of the setup. Seats pinned in stay
 * (and are counted); seats already out or empty make no op. Nobody is ever
 * put back in.
 */
export const benchOps = (
  setup: SetupData,
  pids: readonly string[],
): BenchPlan => {
  const ops: CollabOp[] = [];
  const changed = new Set<string>();
  const bosses = new Set<string>();
  const lockedPlayers = new Set<string>();
  let locked = 0;
  liveBossIds(setup).forEach((enc) =>
    pids.forEach((pid) => {
      const seat = seatOf(setup, enc, pid);
      if (!seat.in) return;
      if (seat.lock === 'in') {
        locked += 1;
        lockedPlayers.add(pid);
        return;
      }
      const next = seatOps(setup, enc, pid, { ...seat, in: false });
      if (!next.length) return;
      ops.push(...next);
      changed.add(pid);
      bosses.add(enc);
    }),
  );
  return {
    ops,
    players: changed.size,
    bosses: bosses.size,
    locked,
    lockedPlayers: lockedPlayers.size,
  };
};

/** Who "Bench everyone Absent" would act on: Absent all week, among the grid's players. */
export const benchCandidates = (
  team: RosterData,
  nights: readonly Night[],
  signups: SignupsData | null | undefined,
  away: AwayData | null | undefined,
): string[] => absentAllWeek(nights, activePlayerIds(team), signups, away);

const named = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

/** "Benched 3 players on 8 bosses", plus a locked-seat note. */
export const benchMessage = (
  plan: BenchPlan,
): { title: string; note: string } => ({
  title:
    plan.players === 0
      ? 'Nobody to bench'
      : `Benched ${named(plan.players, 'player')} on ${named(plan.bosses, 'boss', 'bosses')}`,
  note:
    plan.locked > 0
      ? `${named(plan.lockedPlayers, 'player')} pinned in stays seated (${named(plan.locked, 'seat')} skipped).`
      : '',
});

type DocStatus = 'loading' | 'ready' | 'failed';

/**
 * Everything the signup badges and "Bench everyone Absent" read is loaded:
 * the calendar, this week's signups and time away (without time away, people
 * who are away would read Pending and be skipped).
 */
export const signupsLoaded = (
  calendarView: boolean,
  docs: { calendar: DocStatus; signups: DocStatus; away: DocStatus },
): boolean =>
  calendarView &&
  docs.calendar === 'ready' &&
  docs.signups === 'ready' &&
  docs.away === 'ready';
