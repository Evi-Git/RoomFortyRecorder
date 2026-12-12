// [RoomFortyRecorder] The Roster page (WoWUtils wave 3): Raid team, Setups
// and the team Report, one tab each. This is the shell: header, tabs, the
// live team document and who I am, shared through RosterContext. Each tab
// lives in its own folder (team/, setups/, report/).
import React from 'react';
import { Pages } from 'main/types';
import { PageHeader } from '../components/PageHeader/PageHeader';
import { EmptyState } from '../components/States/States';
import { Button } from '../components/Button/Button';
import { usePageTarget } from '../nav/targets';
import { local, PREF } from '../prefs';
import { TabContext } from '../tabs/tabs';
import { useRosterDoc, useRosterMe } from './useRoster';
import {
  isRosterTab,
  ROSTER_TABS,
  RosterContext,
  RosterContextValue,
  RosterTab,
} from './context';
import TeamTab from './team/TeamTab';
import SetupsTab from './setups/SetupsTab';
import ReportTab from './report/ReportTab';

const RosterPage = () => {
  const { active } = React.useContext(TabContext);
  const me = useRosterMe();
  // A rank that can't see the roster neither loads nor polls the team.
  const team = useRosterDoc(me.rosterView);
  const [tab, setTabState] = React.useState<RosterTab>(() => {
    const saved = local.getString(PREF.rosterTab, 'team');
    return isRosterTab(saved) ? saved : 'team';
  });
  const setTab = React.useCallback((next: RosterTab) => {
    setTabState(next);
    local.setString(PREF.rosterTab, next);
  }, []);
  // Setups stays mounted once opened (hidden on the other tabs), so its
  // undo history and open week survive switching tabs.
  const [setupsSeen, setSetupsSeen] = React.useState(tab === 'setups');
  if (tab === 'setups' && !setupsSeen) setSetupsSeen(true);
  const [setupTarget, setSetupTarget] =
    React.useState<RosterContextValue['setupTarget']>(null);

  usePageTarget(Pages.Roster, (target) => {
    setTab(target.tab);
    if (target.tab === 'setups' && (target.difficultyId || target.week)) {
      setSetupTarget({ difficultyId: target.difficultyId, week: target.week });
    }
  });

  const value = React.useMemo<RosterContextValue>(
    () => ({
      team,
      me,
      active,
      showTab: setTab,
      setupTarget,
      takeSetupTarget: () => setSetupTarget(null),
    }),
    [team, me, active, setTab, setupTarget],
  );

  // The hidden Setups tab must not act on keys or poll: its `active` is
  // false unless it's the tab showing.
  const setupsValue = React.useMemo<RosterContextValue>(
    () => ({ ...value, active: value.active && tab === 'setups' }),
    [value, tab],
  );

  let body: React.ReactNode;
  if (!me.rosterView) {
    body = (
      <EmptyState>
        Your rank can&apos;t see the roster. Ask an officer if you think it
        should.
      </EmptyState>
    );
  } else if (tab === 'team') {
    body = <TeamTab active={active && tab === 'team'} />;
  } else if (tab === 'setups') {
    body = null;
  } else {
    body = <ReportTab />;
  }

  return (
    <main
      aria-label="Roster"
      className="flex h-full w-full flex-col gap-y-4 overflow-y-auto bg-walnut px-7 pb-8 pt-[calc(var(--topbar-height)_+_20px)] text-foreground-lighter"
    >
      <PageHeader
        title="Roster"
        tabs={me.rosterView ? ROSTER_TABS : undefined}
        tab={tab}
        onTab={setTab}
        tabsLabel="Roster views"
      />
      {me.rosterView && team.refusal && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-md border border-error-border bg-panel px-3 py-2 text-sm"
        >
          <span className="text-error-text">{team.refusal}</span>
          <Button variant="ghost" size="xs" onClick={team.clearRefusal}>
            Dismiss
          </Button>
        </div>
      )}
      <RosterContext.Provider value={value}>{body}</RosterContext.Provider>
      {me.rosterView && setupsSeen && (
        <div className={tab === 'setups' ? 'contents' : 'hidden'}>
          <RosterContext.Provider value={setupsValue}>
            <SetupsTab />
          </RosterContext.Provider>
        </div>
      )}
    </main>
  );
};

export default RosterPage;
