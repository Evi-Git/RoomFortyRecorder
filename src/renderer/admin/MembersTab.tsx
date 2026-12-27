import React from 'react';
import { Search } from 'lucide-react';
import { FOCUS_RING_INSET, isActivation } from '../a11y';
import { SimpleSelect } from '../components/Select/SimpleSelect';
import { Tooltip } from '../components/Tooltip/Tooltip';
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from '../components/States/States';
import {
  addonState,
  characterLabel,
  filterMembers,
  hasOverrides,
  isOutOfDate,
  lastSeenLabel,
  newestAddonVersion,
  newestVersion,
  sortBuckets,
  type MemberFilter,
  type MemberRow,
} from './model';
import {
  Card,
  FIELD,
  LiveBadge,
  NeutralChip,
  OnlineDot,
  OwnerChip,
  RankChip,
  TABLE_BOX,
  TH,
  WarnChip,
} from './parts';
import { MemberDrawer } from './MemberDrawer';
import type { AdminData } from './useAdminData';

/**
 * [RoomFortyRecorder] Admin > Members: who has signed in, which ranks they
 * have, their app and addon versions and presence, and a side panel per person for
 * their own permissions, characters and sign-out.
 */

const FILTERS: { value: MemberFilter; label: string }[] = [
  { value: 'all', label: 'Everyone' },
  { value: 'online', label: 'Online now' },
  { value: 'outdated', label: 'Out of date or no addon' },
  { value: 'custom', label: 'Custom permissions' },
];

const MAX_NAMES = 3;

const Characters = ({ member }: { member: MemberRow }) => {
  const list = member.characters;
  if (!list) return <span className="text-foreground">—</span>;
  if (list.length === 0)
    return <span className="text-foreground">None yet</span>;
  const shown = list.slice(0, MAX_NAMES);
  return (
    <span className="text-foreground-lighter">
      {shown.map((c, i) => (
        <React.Fragment key={c.key}>
          {i > 0 && ', '}
          <Tooltip content={characterLabel(c)} side="top">
            <span>{c.name}</span>
          </Tooltip>
        </React.Fragment>
      ))}
      {list.length > MAX_NAMES && (
        <span className="text-foreground"> +{list.length - MAX_NAMES}</span>
      )}
    </span>
  );
};

const AddonVersion = ({
  version,
  newest,
}: {
  version: MemberRow['addonVersion'];
  newest: string | null;
}) => {
  const addon = addonState(version, newest);
  if (addon.kind === 'unknown') return '—';
  if (addon.kind === 'missing') return <WarnChip>Not installed</WarnChip>;
  return (
    <span className="inline-flex items-center gap-x-2">
      {addon.version}
      {addon.outOfDate && <WarnChip>Out of date</WarnChip>}
    </span>
  );
};

const MembersTab = ({ data }: { data: AdminData }) => {
  const { perms, members, live } = data;
  const [query, setQuery] = React.useState('');
  const [filter, setFilter] = React.useState<MemberFilter>('all');
  const [openId, setOpenId] = React.useState<string | null>(null);
  // The row that opened the panel, so closing it gives focus back there.
  const opener = React.useRef<HTMLElement | null>(null);
  // The list's own clock for "5 min ago": refreshed with the data and each minute.
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(timer);
  }, []);
  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- re-reads the clock when a fresh list arrives
    setNow(Date.now());
  }, [members.rows]);

  const bucketById = React.useMemo(
    () =>
      new Map(
        (perms.kind === 'ready' ? perms.data.buckets : []).map((b) => [
          b.id,
          b,
        ]),
      ),
    [perms],
  );
  const rows = members.rows;
  const newest = React.useMemo(
    () => newestVersion((rows ?? []).map((m) => m.appVersion)),
    [rows],
  );
  const newestAddon = React.useMemo(
    () => newestAddonVersion(rows ?? []),
    [rows],
  );
  const shown = React.useMemo(
    () => (rows ? filterMembers(rows, query, filter, newest) : []),
    [rows, query, filter, newest],
  );
  const open = rows?.find((m) => m.discordId === openId) ?? null;

  if (members.unavailable) {
    return (
      <Card title="Members">
        <EmptyState>
          Update the guild server to see who has signed in.
        </EmptyState>
      </Card>
    );
  }

  return (
    <Card title="Members" aside={<LiveBadge live={live} />}>
      <p className="m-0 text-sm text-foreground">
        Everyone who has signed in to the Toolkit with Discord. Open a person to
        change what they can do, link their characters or sign them out.
      </p>
      {members.error && (
        <ErrorState
          error={members.error}
          what="Couldn't load the members"
          onRetry={() => {
            data.loadMembers();
          }}
        />
      )}
      {!rows && !members.error && (
        <LoadingState label="Loading members…" shape="table" />
      )}
      {rows && rows.length === 0 && (
        <EmptyState>Nobody has signed in yet.</EmptyState>
      )}
      {rows && rows.length > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative inline-flex items-center">
              <Search
                size={14}
                aria-hidden
                className="pointer-events-none absolute left-3 text-foreground"
              />
              <input
                type="search"
                aria-label="Search members and characters"
                placeholder="Search name or character"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className={`${FIELD} w-64 pl-8`}
              />
            </label>
            <SimpleSelect
              className="w-56"
              aria-label="Show members"
              value={filter}
              onChange={(v) => setFilter(v as MemberFilter)}
              options={FILTERS}
            />
            <span className="ml-auto text-xs text-foreground">
              {shown.length === rows.length
                ? `${rows.length} ${rows.length === 1 ? 'person' : 'people'}`
                : `${shown.length} of ${rows.length}`}
            </span>
          </div>
          {shown.length === 0 ? (
            <EmptyState>Nobody matches that.</EmptyState>
          ) : (
            <div className={TABLE_BOX}>
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr>
                    <th className={`${TH} w-8`}>
                      <span className="sr-only">Online</span>
                    </th>
                    <th className={`${TH} text-left`}>Member</th>
                    <th className={`${TH} text-left`}>Ranks</th>
                    <th className={`${TH} text-left`}>App version</th>
                    <th className={`${TH} text-left`}>Addon</th>
                    <th className={`${TH} text-left`}>Last seen</th>
                    <th className={`${TH} text-left`}>Characters</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((m) => {
                    // A rank the list doesn't have (still loading, or since
                    // deleted) is left out rather than shown by its id.
                    const ranks = sortBuckets(
                      (m.buckets ?? []).flatMap((id) => {
                        const b = bucketById.get(id);
                        return b ? [b] : [];
                      }),
                    );
                    const open_ = (e: React.SyntheticEvent<HTMLElement>) => {
                      opener.current = e.currentTarget;
                      setOpenId(m.discordId);
                    };
                    return (
                      <tr
                        key={m.discordId}
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (isActivation(e)) open_(e);
                        }}
                        onClick={open_}
                        aria-label={`${m.userName}: open details`}
                        className={`cursor-pointer border-t border-panel-line hover:bg-panel-raised ${FOCUS_RING_INSET}`}
                      >
                        <td className="py-1.5 pl-3">
                          {m.online === undefined ? (
                            <span className="text-foreground">—</span>
                          ) : (
                            <OnlineDot online={m.online} />
                          )}
                        </td>
                        <td className="px-3 py-1.5 text-foreground-lighter">
                          {m.userName}
                        </td>
                        <td className="px-3 py-1.5">
                          <span className="flex flex-wrap items-center gap-1">
                            {m.owner && <OwnerChip />}
                            {!m.buckets && !m.owner && (
                              <span className="text-foreground">—</span>
                            )}
                            {ranks.map((b) => (
                              <RankChip key={b.id} bucket={b} />
                            ))}
                            {m.rolesUnknown && !m.owner && (
                              <NeutralChip title="Discord didn't answer, so their ranks aren't known right now">
                                Ranks unknown
                              </NeutralChip>
                            )}
                            {hasOverrides(m) && (
                              <NeutralChip title="This person has permissions set just for them">
                                Custom
                              </NeutralChip>
                            )}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-1.5 tabular-nums text-foreground">
                          {m.appVersion ? (
                            <span className="inline-flex items-center gap-x-2">
                              {m.appVersion}
                              {isOutOfDate(m.appVersion, newest) && (
                                <WarnChip>Out of date</WarnChip>
                              )}
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-1.5 tabular-nums text-foreground">
                          <AddonVersion
                            version={m.addonVersion}
                            newest={newestAddon}
                          />
                        </td>
                        <td
                          className={`whitespace-nowrap px-3 py-1.5 ${m.online ? 'text-success' : 'text-foreground'}`}
                        >
                          {m.signedOut && !m.online
                            ? 'Signed out'
                            : lastSeenLabel(m, now)}
                        </td>
                        <td className="px-3 py-1.5">
                          <Characters member={m} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
      <MemberDrawer
        data={data}
        member={open}
        newest={newest}
        newestAddon={newestAddon}
        now={now}
        onClose={() => setOpenId(null)}
        onReturnFocus={() => opener.current?.focus()}
      />
    </Card>
  );
};

export default MembersTab;
