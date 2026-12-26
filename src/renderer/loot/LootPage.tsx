// [RoomFortyRecorder] The Loot page (WoWUtils wave 5): my wishlist and sims,
// the officers' Team view, the loot ledger and Loot settings. This is the
// shell: header, tabs, and what every tab needs (the team, Loot settings,
// the season's loot table, who I am), shared through LootContext. Each tab
// lives in its own folder (mine/, team/, ledger/, settings/).
import React from 'react';
import { Pages } from 'main/types';
import { PageHeader } from '../components/PageHeader/PageHeader';
import { EmptyState } from '../components/States/States';
import { Button } from '../components/Button/Button';
import { usePageTarget } from '../nav/targets';
import { local, PREF } from '../prefs';
import { TabContext } from '../tabs/tabs';
import {
  useLootMe,
  useLootSettings,
  useLootTable,
  useLootTeam,
} from './useLoot';
import {
  isLootTab,
  lootTabs,
  LootContext,
  LootContextValue,
  LootTab,
} from './context';
import MyWishlistTab from './mine/MyWishlistTab';
import TeamTab from './team/TeamTab';
import LedgerTab from './ledger/LedgerTab';
import LootSettingsTab from './settings/LootSettingsTab';

const LootPage = () => {
  const { active } = React.useContext(TabContext);
  const team = useLootTeam(true);
  const me = useLootMe(team);
  // A rank that can't see Loot loads none of it.
  const settings = useLootSettings(me.lootView);
  const table = useLootTable(me.lootView && active);
  // The table follows the seasons: ask again once an edit to them is saved
  // (mine or another officer's).
  const seasons =
    settings.status === 'ready' && !settings.saving
      ? JSON.stringify(settings.data.seasons ?? {})
      : null;
  const tableSeasons = React.useRef<string | null>(null);
  const reloadTable = table.reload;
  React.useEffect(() => {
    if (seasons === null) return;
    if (tableSeasons.current !== null && tableSeasons.current !== seasons) {
      reloadTable();
    }
    tableSeasons.current = seasons;
  }, [seasons, reloadTable]);
  const [tab, setTabState] = React.useState<LootTab>(() => {
    const saved = local.getString(PREF.lootTab, 'mine');
    return isLootTab(saved) ? saved : 'mine';
  });
  const setTab = React.useCallback((next: LootTab) => {
    setTabState(next);
    local.setString(PREF.lootTab, next);
  }, []);

  usePageTarget(Pages.Loot, (target) => setTab(target.tab));

  // Team and Loot settings are for officers: someone else lands on their wishlist.
  const shown: LootTab =
    (tab === 'team' || tab === 'settings') && !me.lootEdit ? 'mine' : tab;

  const value = React.useMemo<LootContextValue>(
    () => ({ team, settings, table, me, active, showTab: setTab }),
    [team, settings, table, me, active, setTab],
  );

  let body: React.ReactNode;
  if (!me.lootView) {
    body = (
      <EmptyState>
        Your rank can&apos;t see the Loot page. Ask an officer if you think it
        should.
      </EmptyState>
    );
  } else if (shown === 'mine') {
    body = <MyWishlistTab />;
  } else if (shown === 'team') {
    body = <TeamTab />;
  } else if (shown === 'ledger') {
    body = <LedgerTab />;
  } else {
    body = <LootSettingsTab />;
  }

  return (
    <main
      aria-label="Loot"
      className="flex h-full w-full flex-col gap-y-4 overflow-y-auto px-7 pb-8 pt-5 text-foreground-lighter"
    >
      <PageHeader
        title="Loot"
        tabs={me.lootView ? lootTabs(me.lootEdit) : undefined}
        tab={shown}
        onTab={setTab}
        tabsLabel="Loot views"
      />
      {me.lootView && settings.refusal && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-md border border-error-border bg-panel px-3 py-2 text-sm"
        >
          <span className="text-error-text">{settings.refusal}</span>
          <Button variant="ghost" size="xs" onClick={settings.clearRefusal}>
            Dismiss
          </Button>
        </div>
      )}
      <LootContext.Provider value={value}>{body}</LootContext.Provider>
    </main>
  );
};

export default LootPage;
