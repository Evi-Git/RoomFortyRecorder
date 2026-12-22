// [RoomFortyRecorder] Hooks every Calendar tab uses (wave 4): the live
// calendar config, time away, one raid week's signups, and who "I" am
// (my roster card and what I may do).
import React from 'react';
import { useSharedDoc, SharedDoc } from '../plans/usePlanDoc';
import { allows, usePermissions } from '../usePermissions';
import { useRosterDoc, useRosterMe, RosterMe } from '../roster/useRoster';
import type { RosterData } from '../roster/model';
import {
  AWAY_ID,
  AwayData,
  CALENDAR_TYPE,
  CALENDAR_LIMITS,
  CalendarConfig,
  CONFIG_ID,
  EMPTY_AWAY,
  EMPTY_CONFIG,
  EMPTY_SIGNUPS,
  clearAnswer,
  myPid,
  Night,
  Posted,
  setAnswer,
  SIGNUPS_TYPE,
  SignupsData,
  SignupStatus,
} from './model';
import { cleanNote } from './format';
import { postChange, Standing } from './month/logic';
import { assignSlots, sameSlots, WeekSlots } from './signupSlots';

/** `calendar/config`, live. `enabled` false neither loads nor polls it. */
export const useCalendarConfig = (enabled = true): SharedDoc<CalendarConfig> =>
  useSharedDoc<CalendarConfig>(
    CALENDAR_TYPE,
    enabled ? CONFIG_ID : null,
    EMPTY_CONFIG,
  );

/** `calendar/away`, live. */
export const useAwayDoc = (enabled = true): SharedDoc<AwayData> =>
  useSharedDoc<AwayData>(CALENDAR_TYPE, enabled ? AWAY_ID : null, EMPTY_AWAY);

/** `signups/<week>` (a raid week's Tuesday), live. null = none. */
export const useSignupsDoc = (week: string | null): SharedDoc<SignupsData> =>
  useSharedDoc<SignupsData>(SIGNUPS_TYPE, week, EMPTY_SIGNUPS);

export type CalendarMe = RosterMe & {
  calendarView: boolean;
  calendarEdit: boolean;
  /** My roster card's player id, or null (no claimed card yet). */
  pid: string | null;
};

/** Who I am on the calendar, from the roster and my permissions. */
export const useCalendarMe = (team: SharedDoc<RosterData>): CalendarMe => {
  const permissions = usePermissions();
  const me = useRosterMe();
  const pid = React.useMemo(
    () => myPid(team.data.players, me.discordId),
    [team.data.players, me.discordId],
  );
  return {
    ...me,
    calendarView: allows(permissions, 'calendarView'),
    calendarEdit: allows(permissions, 'calendarEdit'),
    pid,
  };
};

/** The team document for the calendar (players and their cards). */
export const useCalendarTeam = (enabled: boolean) => useRosterDoc(enabled);

/** At most this many raid weeks open at once (a month grid spans up to 7). */
export const MAX_WEEKS = 7;

export type SignupsWeeks = {
  /** week → its live signups document (only the weeks asked for). */
  byWeek: Record<string, SharedDoc<SignupsData>>;
  /** Any asked-for week still loading? */
  loading: boolean;
  /** The weeks whose signups couldn't be loaded. */
  failedWeeks: string[];
  /** Why the first of them failed. */
  error: string | null;
  /** Load the failed weeks again. */
  reload: () => void;
  /** The first refusal from any week, and a way to clear them all. */
  refusal: string | null;
  clearRefusal: () => void;
};

/**
 * Several raid weeks' signups at once (a month, or this week and the next):
 * hooks can't run in a loop, so there are MAX_WEEKS fixed slots. Weeks past
 * that are left out. A week keeps its slot while it stays in the list.
 */
export const useSignupsWeeks = (weeks: readonly string[]): SignupsWeeks => {
  const unique = [...new Set(weeks)].slice(0, MAX_WEEKS);
  const [held, setHeld] = React.useState<WeekSlots>(() =>
    assignSlots([], unique, MAX_WEEKS),
  );
  const slots = assignSlots(held, unique, MAX_WEEKS);
  if (!sameSlots(slots, held)) setHeld(slots);
  const d0 = useSignupsDoc(slots[0]);
  const d1 = useSignupsDoc(slots[1]);
  const d2 = useSignupsDoc(slots[2]);
  const d3 = useSignupsDoc(slots[3]);
  const d4 = useSignupsDoc(slots[4]);
  const d5 = useSignupsDoc(slots[5]);
  const d6 = useSignupsDoc(slots[6]);
  const docs = [d0, d1, d2, d3, d4, d5, d6];
  const byWeek: Record<string, SharedDoc<SignupsData>> = {};
  slots.forEach((week, i) => {
    if (week !== null) byWeek[week] = docs[i];
  });
  const open = docs.filter((_, i) => slots[i] !== null);
  const failed = open.filter((d) => d.status === 'failed');
  return {
    byWeek,
    loading: open.some((d) => d.status === 'loading'),
    failedWeeks: slots.filter(
      (w, i): w is string => w !== null && docs[i].status === 'failed',
    ),
    error: failed[0]?.error ?? null,
    reload: () => failed.forEach((d) => d.reload()),
    refusal: open.find((d) => d.refusal)?.refusal ?? null,
    clearRefusal: () => open.forEach((d) => d.clearRefusal()),
  };
};

/**
 * Set (or clear, with null) one player's answer for a night, in the right
 * week's document. `by` is the sender's Discord id. False (nothing sent)
 * when that week's document isn't loaded yet or failed to load: it would
 * drop the change silently.
 */
export const sendAnswer = (
  weeks: SignupsWeeks,
  night: Night,
  pid: string,
  status: SignupStatus | null,
  by: string,
  note = '',
): boolean => {
  const doc = weeks.byWeek[night.week];
  if (!doc || doc.status !== 'ready') return false;
  const text = cleanNote(note, CALENDAR_LIMITS.note);
  doc.send(
    status
      ? setAnswer(night.id, pid, {
          status,
          by,
          at: Date.now(),
          ...(text ? { note: text } : {}),
        })
      : clearAnswer(night.id, pid),
    // Only ever into this night's week, whatever the slot holds by now.
    { docId: night.week },
  );
  return true;
};

/** Post a player as In, Late or Out. Sends nothing when that changes nothing. */
export const sendPost = (
  weeks: SignupsWeeks,
  night: Night,
  person: Standing & { pid: string },
  posted: Posted,
  reason: string,
  by: string,
): void => {
  const change = postChange(person, posted, reason);
  if (change)
    sendAnswer(weeks, night, person.pid, change.status, by, change.note);
};
