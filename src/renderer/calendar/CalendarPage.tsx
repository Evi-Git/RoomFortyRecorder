// [RoomFortyRecorder] The Calendar page (WoWUtils wave 4): raid nights and
// signups, attendance from our logs, and (officers) the raid schedule. This
// is the shell: header, tabs, the live documents every tab needs and who I
// am, shared through CalendarContext. Each tab lives in its own folder
// (month/, attendance/, schedule/).
import React from 'react';
import { Pages } from 'main/types';
import { PageHeader } from '../components/PageHeader/PageHeader';
import { EmptyState } from '../components/States/States';
import { Button } from '../components/Button/Button';
import { usePageTarget } from '../nav/targets';
import { local, PREF } from '../prefs';
import { TabContext } from '../tabs/tabs';
import {
  useAwayDoc,
  useCalendarConfig,
  useCalendarMe,
  useCalendarTeam,
} from './useCalendar';
import {
  calendarTabs,
  CalendarContext,
  CalendarContextValue,
  CalendarTab,
  isCalendarTab,
} from './context';
import MonthTab from './month/MonthTab';
import AttendanceTab from './attendance/AttendanceTab';
import ScheduleTab from './schedule/ScheduleTab';

const MINUTE = 60000;

/** The clock, once a minute (answers close when a night starts). */
const useMinuteClock = (active: boolean) => {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    if (!active) return undefined;
    const tick = () => setNow(Date.now());
    tick();
    const timer = window.setInterval(tick, MINUTE);
    return () => window.clearInterval(timer);
  }, [active]);
  return now;
};

const CalendarPage = () => {
  const { active } = React.useContext(TabContext);
  const team = useCalendarTeam(true);
  const me = useCalendarMe(team);
  // A rank that can't see the calendar loads none of it.
  const config = useCalendarConfig(me.calendarView);
  const away = useAwayDoc(me.calendarView);
  const now = useMinuteClock(active);
  const [tab, setTabState] = React.useState<CalendarTab>(() => {
    const saved = local.getString(PREF.calendarTab, 'calendar');
    return isCalendarTab(saved) ? saved : 'calendar';
  });
  const setTab = React.useCallback((next: CalendarTab) => {
    setTabState(next);
    local.setString(PREF.calendarTab, next);
  }, []);
  const [nightTarget, setNightTarget] = React.useState<string | null>(null);

  usePageTarget(Pages.Calendar, (target) => {
    setTab(target.tab);
    if (target.nightId) setNightTarget(target.nightId);
  });

  // Schedule is for officers: someone else lands on the calendar.
  const shown: CalendarTab =
    tab === 'schedule' && !me.calendarEdit ? 'calendar' : tab;

  const value = React.useMemo<CalendarContextValue>(
    () => ({
      config,
      away,
      team: team,
      me,
      active,
      showTab: setTab,
      nightTarget,
      takeNightTarget: () => setNightTarget(null),
      now,
    }),
    [config, away, team, me, active, setTab, nightTarget, now],
  );

  const refusal = config.refusal || away.refusal;
  const clearRefusal = () => {
    config.clearRefusal();
    away.clearRefusal();
  };

  let body: React.ReactNode;
  if (!me.calendarView) {
    body = (
      <EmptyState>
        Your rank can&apos;t see the calendar. Ask an officer if you think it
        should.
      </EmptyState>
    );
  } else if (shown === 'calendar') {
    body = <MonthTab />;
  } else if (shown === 'attendance') {
    body = <AttendanceTab />;
  } else {
    body = <ScheduleTab />;
  }

  return (
    <main
      aria-label="Calendar"
      className="flex h-full w-full flex-col gap-y-4 overflow-y-auto bg-walnut px-7 pb-8 pt-[calc(var(--topbar-height)_+_20px)] text-foreground-lighter"
    >
      <PageHeader
        title="Calendar"
        tabs={me.calendarView ? calendarTabs(me.calendarEdit) : undefined}
        tab={shown}
        onTab={setTab}
        tabsLabel="Calendar views"
      />
      {me.calendarView && refusal && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-md border border-error-border bg-panel px-3 py-2 text-sm"
        >
          <span className="text-error-text">{refusal}</span>
          <Button variant="ghost" size="xs" onClick={clearRefusal}>
            Dismiss
          </Button>
        </div>
      )}
      <CalendarContext.Provider value={value}>{body}</CalendarContext.Provider>
    </main>
  );
};

export default CalendarPage;
