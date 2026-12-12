import React from 'react';
import { Eye } from 'lucide-react';
import { Button } from './components/Button/Button';
import { PageHeader } from './components/PageHeader/PageHeader';
import { SimpleSelect } from './components/Select/SimpleSelect';
import { ErrorState } from './components/States/States';
import { sortBuckets } from './admin/model';
import { useAdminData } from './admin/useAdminData';
import ActivityTab from './admin/ActivityTab';
import MembersTab from './admin/MembersTab';
import RanksTab from './admin/RanksTab';
import { setViewAs, usePermissions } from './usePermissions';

/**
 * [RoomFortyRecorder] Admin page, for the owner only (GUILD_CLOUD_OWNER_IDS
 * on the guild server): who has signed in and what each person can do
 * (Members), what each rank allows and which Discord role gives which rank
 * (Ranks & permissions), and the log of changes (Activity). It keeps what
 * spans the tabs: the shared data and "view as rank". All three tabs stay
 * mounted, so unsaved rank edits survive a look at another tab.
 */

type Tab = 'members' | 'ranks' | 'activity';

const TABS: { key: Tab; label: string }[] = [
  { key: 'members', label: 'Members' },
  { key: 'ranks', label: 'Ranks & permissions' },
  { key: 'activity', label: 'Activity' },
];

const AdminPage = () => {
  const permissions = usePermissions();
  const data = useAdminData();
  const [tab, setTab] = React.useState<Tab>('members');
  const [viewRank, setViewRank] = React.useState('');
  const [error, setError] = React.useState('');
  const [retry, setRetry] = React.useState<(() => void) | null>(null);

  const startViewAs = async (rank: string | null) => {
    const response = await setViewAs(rank);
    if (!response.ok) {
      setRetry(() => () => startViewAs(rank));
      setError(response.error);
    }
  };

  if (permissions && !permissions.owner) {
    return (
      <div className="h-full w-full bg-background-higher px-6 pt-[calc(var(--topbar-height)_+_16px)] text-sm text-foreground">
        Only the owner can open the Admin page.
      </div>
    );
  }

  const buckets =
    data.perms.kind === 'ready' ? sortBuckets(data.perms.data.buckets) : [];
  const viewName = (id: string) =>
    buckets.find((b) => b.id === id)?.name ||
    (id === permissions?.viewAs ? permissions?.viewAsName : '') ||
    'a rank';

  const viewAs = permissions?.viewAs ? (
    <>
      <span className="text-sm text-foreground">
        Viewing as{' '}
        <span className="font-semibold text-brand">
          {viewName(permissions.viewAs)}
        </span>
      </span>
      <Button size="sm" onClick={() => startViewAs(null)}>
        Back to yourself
      </Button>
    </>
  ) : buckets.length > 0 ? (
    <>
      <SimpleSelect
        className="w-44"
        aria-label="Rank to view as"
        value={viewRank}
        placeholder="View as rank…"
        onChange={setViewRank}
        options={buckets.map((b) => ({ value: b.id, label: b.name }))}
      />
      <Button
        size="sm"
        disabled={!viewRank}
        onClick={() => startViewAs(viewRank)}
      >
        <Eye size={14} className="mr-1" /> View as
      </Button>
    </>
  ) : null;

  const pane = (key: Tab) => (tab === key ? '' : 'hidden');

  return (
    <div className="flex h-full w-full flex-col bg-background-higher pt-[var(--topbar-height)] text-foreground-lighter">
      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-[1100px] flex-col gap-y-[22px] px-7 py-6 pb-10">
          <PageHeader
            title="Admin"
            tabs={TABS}
            tab={tab}
            onTab={setTab}
            tabsLabel="Admin views"
            actions={viewAs}
          />
          <p className="m-0 -mt-3 text-[13px] text-foreground">
            Only you see this page. You always have every permission.
            &ldquo;View as rank&rdquo; shows the app the way a rank sees it,
            only for you and only until you switch back or restart the app.
          </p>
          {error && (
            <ErrorState
              error={error}
              what="Couldn't switch the view"
              onRetry={() => {
                const again = retry;
                setError('');
                again?.();
              }}
            />
          )}
          <div className={pane('members')}>
            <MembersTab data={data} />
          </div>
          <div className={pane('ranks')}>
            <RanksTab data={data} />
          </div>
          <div className={pane('activity')}>
            <ActivityTab data={data} active={tab === 'activity'} />
          </div>
        </div>
      </div>
    </div>
  );
};

export default AdminPage;
