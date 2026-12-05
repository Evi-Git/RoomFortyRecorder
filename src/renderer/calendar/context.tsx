// [RoomFortyRecorder] What the Calendar page's tabs share (wave 4): the live
// config, time away, the raid team and who I am. CalendarPage.tsx provides it.
import React from 'react';
import type { SharedDoc } from '../plans/usePlanDoc';
import type { RosterData } from '../roster/model';
import type { AwayData, CalendarConfig } from './model';
import type { CalendarMe } from './useCalendar';

export type CalendarTab = 'calendar' | 'attendance' | 'schedule';

/** The tabs a viewer sees: Schedule is for officers. */
export const calendarTabs = (
  calendarEdit: boolean,
): { key: CalendarTab; label: string }[] => [
  { key: 'calendar', label: 'Calendar' },
  { key: 'attendance', label: 'Attendance' },
  ...(calendarEdit ? [{ key: 'schedule' as const, label: 'Schedule' }] : []),
];

export const isCalendarTab = (v: unknown): v is CalendarTab =>
  v === 'calendar' || v === 'attendance' || v === 'schedule';

export type CalendarContextValue = {
  config: SharedDoc<CalendarConfig>;
  away: SharedDoc<AwayData>;
  /** The raid team (roster/team): who can answer, names, roles. */
  team: SharedDoc<RosterData>;
  me: CalendarMe;
  /** Is the Calendar page's app tab showing? */
  active: boolean;
  showTab: (tab: CalendarTab) => void;
  /** A night to open (from a page target), taken once by the Calendar tab. */
  nightTarget: string | null;
  takeNightTarget: () => void;
  /** The clock, ticking once a minute (answers close when a night starts). */
  now: number;
};

export const CalendarContext = React.createContext<CalendarContextValue | null>(
  null,
);

export const useCalendarContext = (): CalendarContextValue => {
  const value = React.useContext(CalendarContext);
  if (!value) throw new Error('useCalendarContext outside CalendarPage');
  return value;
};
