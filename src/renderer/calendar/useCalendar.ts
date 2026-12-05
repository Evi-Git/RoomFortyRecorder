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
  CalendarConfig,
  CONFIG_ID,
  EMPTY_AWAY,
  EMPTY_CONFIG,
  EMPTY_SIGNUPS,
  myPid,
  SIGNUPS_TYPE,
  SignupsData,
} from './model';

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
