// [RoomFortyRecorder] Roster page, Setups: who posted out, the pure
// parts. Which raid nights belong to the setup, who is Out or Late on them
// (the badges on each row), and "Bench everyone who's out" as ops. Tested in
// setupsSignups.test.ts.
import {
  nightsBetween,
  postedOf,
  POSTED_LABEL,
  statusFor,
  type AwayData,
  type CalendarConfig,
  type Night,
  type Posted,
  type SignupsData,
} from '../../calendar/model';
import { monthDay, nightDate } from '../../clock';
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
  status: Exclude<Posted, 'in'>;
  note: string;
  /** Out because of time away. */
  away: boolean;
  /** "Mon Out". */
  text: string;
};

/** Each player's nights where they are Out or Late, in night order. Players with none are left out. */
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
      const posted = postedOf(s.status);
      if (posted === 'in') return;
      const day = nightWeekday(night);
      list.push({
        nightId: night.id,
        day,
        status: posted,
        note: s.note,
        away: s.away,
        text: `${day} ${POSTED_LABEL[posted]}`,
      });
    });
    if (list.length) out.set(pid, list);
  });
  return out;
};

/** One raid night of the week and who isn't fully there. */
export type NightOuts = {
  nightId: string;
  /** "Tue, Dec 22". */
  label: string;
  people: {
    pid: string;
    name: string;
    status: Badge['status'];
    /** "Out: work", "Late", "Out (time away)". */
    title: string;
  }[];
};

/** The week night by night: everyone Out, then everyone Late, in the grid's order. */
export const nightOuts = (
  nights: readonly Night[],
  badges: ReadonlyMap<string, Badge[]>,
  nameOf: (pid: string) => string,
): NightOuts[] =>
  nights.map((night) => {
    const people = [...badges].flatMap(([pid, list]) =>
      list
        .filter((b) => b.nightId === night.id)
        .map((b) => ({
          pid,
          name: nameOf(pid),
          status: b.status,
          title: `${POSTED_LABEL[b.status]}${b.away ? ' (time away)' : ''}${b.note ? `: ${b.note}` : ''}`,
        })),
    );
    return {
      nightId: night.id,
      label: `${nightWeekday(night)}, ${monthDay(nightDate(night.date))}`,
      people: [
        ...people.filter((p) => p.status === 'out'),
        ...people.filter((p) => p.status === 'late'),
      ],
    };
  });

export type SignupSummary = {
  nights: number;
  counts: Record<Posted, number>;
};

/** How many players are Out, Late and In over the week's nights (one per player and night). */
export const summarize = (
  nights: readonly Night[],
  pids: readonly string[],
  signups: SignupsData | null | undefined,
  away: AwayData | null | undefined,
): SignupSummary => {
  const counts: Record<Posted, number> = { out: 0, late: 0, in: 0 };
  nights.forEach((night) =>
    pids.forEach((pid) => {
      counts[postedOf(statusFor(night, pid, signups, away).status)] += 1;
    }),
  );
  return { nights: nights.length, counts };
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** "3 nights · 4 out · 1 late", or "3 nights · nobody out". */
export const summaryLine = (s: SignupSummary): string => {
  const parts = (['out', 'late'] as const)
    .filter((k) => s.counts[k] > 0)
    .map((k) => `${s.counts[k]} ${k}`);
  return [
    plural(s.nights, 'night'),
    ...(parts.length ? parts : ['nobody out']),
  ].join(' · ');
};

/** Players Out (posted or on time away) on every one of the nights. None when there are no nights. */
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

/** Who "Bench everyone who's out" would act on: Out all week, among the grid's players. */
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
 * Everything the post out badges and "Bench everyone who's out" read is
 * loaded: the calendar, this week's signups and time away (without time away,
 * people who are away would read In and be skipped).
 */
export const signupsLoaded = (
  calendarView: boolean,
  docs: { calendar: DocStatus; signups: DocStatus; away: DocStatus },
): boolean =>
  calendarView &&
  docs.calendar === 'ready' &&
  docs.signups === 'ready' &&
  docs.away === 'ready';
