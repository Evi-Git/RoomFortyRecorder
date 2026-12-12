// [RoomFortyRecorder] Roster page, Report: gear, enchants, M+ and raid week of
// every roster character (wave 3). The roster comes from the shared team
// document, the numbers from the guild server's report (useRosterReport).
import Spinner from 'renderer/components/Spinner/Spinner';
import React from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from '../../components/Button/Button';
import { UnderlineTabs } from '../../components/PageHeader/PageHeader';
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from '../../components/States/States';
import { Tooltip } from '../../components/Tooltip/Tooltip';
import { cn } from '../../components/utils';
import { dateTime } from '../../clock';
import { local, PREF } from '../../prefs';
import { subscribeLive } from '../../liveEvents';
import { allows, usePermissions } from '../../usePermissions';
import { getSims } from '../../loot/api';
import type { SimRecord } from '../../loot/model';
import { useRosterContext } from '../context';
import { DIFFICULTY_NAME, ROLES, ROLE_LABEL } from '../model';
import type { Role } from '../model';
import { refreshRoster } from '../api';
import { useRosterReport } from '../useRoster';
import {
  ago,
  averageIlvl,
  DEFAULT_FILTERS,
  enchantTotals,
  filterRows,
  joinReport,
  parseFilters,
  refreshAvailability,
  sourceNotes,
  type GroupBy,
  type ReportFilters,
  type StatusFilter,
} from './derive';
import {
  DATA,
  ENCHANTS,
  GEAR,
  MPLUS,
  RAID,
  SUMMARY,
  type ColumnContext,
} from './columns';
import ReportTable, { type SortState } from './ReportTable';

const VIEWS = [
  { key: 'summary', label: 'Summary' },
  { key: 'gear', label: 'Gear' },
  { key: 'enchants', label: 'Enchants & gems' },
  { key: 'raid', label: 'Raid' },
  { key: 'mplus', label: 'M+' },
  { key: 'data', label: 'Data' },
] as const;
type View = (typeof VIEWS)[number]['key'];
const isView = (v: string): v is View => VIEWS.some((x) => x.key === v);

const COLUMNS: Record<View, (c: ColumnContext) => ReturnType<typeof SUMMARY>> =
  {
    summary: SUMMARY,
    gear: GEAR,
    enchants: ENCHANTS,
    raid: RAID,
    mplus: MPLUS,
    data: DATA,
  };

/** Wall-clock time that ticks every 30 s (for "42 min ago" and the Refresh timer). */
const useNow = () => {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  return now;
};

const selectClass =
  'h-8 rounded-md border border-panel-line bg-panel px-2 text-sm text-foreground-lighter';

const Seg = <K extends string>({
  label,
  value,
  items,
  onChange,
}: {
  label: string;
  value: K;
  items: { key: K; label: string }[];
  onChange: (k: K) => void;
}) => (
  <div
    role="group"
    aria-label={label}
    className="inline-flex overflow-hidden rounded-md border border-panel-line"
  >
    {items.map((i) => (
      <button
        key={i.key}
        type="button"
        aria-pressed={value === i.key}
        onClick={() => onChange(i.key)}
        className={cn(
          'h-8 px-3 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60',
          value === i.key
            ? 'bg-panel-raised text-foreground-lighter shadow-[inset_0_-2px_0_0_hsl(var(--brand))]'
            : 'bg-panel text-foreground hover:text-foreground-lighter',
        )}
      >
        {i.label}
      </button>
    ))}
  </div>
);

const ReportTab = () => {
  const { team, me, showTab } = useRosterContext();
  const { status, error, report, reload } = useRosterReport();
  const now = useNow();

  const [view, setViewState] = React.useState<View>(() => {
    const saved = local.getString(PREF.rosterReportView, 'summary');
    return isView(saved) ? saved : 'summary';
  });
  const [filters, setFiltersState] = React.useState<ReportFilters>(() =>
    parseFilters(
      local.getJson<unknown>(
        PREF.rosterReportFilters,
        null,
        (v): v is unknown => v !== undefined,
      ),
    ),
  );
  const [sorts, setSorts] = React.useState<Partial<Record<View, SortState>>>(
    {},
  );
  const [refreshing, setRefreshing] = React.useState<string | null>(null);
  const [note, setNote] = React.useState<{ text: string; bad: boolean } | null>(
    null,
  );

  const setView = (v: View) => {
    setViewState(v);
    local.setString(PREF.rosterReportView, v);
  };
  const setFilters = (patch: Partial<ReportFilters>) => {
    const next = { ...filters, ...patch };
    setFiltersState(next);
    local.setJson(PREF.rosterReportFilters, next);
  };

  const refresh = async (keys?: string[]) => {
    setRefreshing(keys?.[0] ?? '*');
    setNote(null);
    const answer = await refreshRoster(keys);
    setRefreshing(null);
    if (answer.ok && answer.data.running && answer.data.queued === 0) {
      setNote({ text: 'A refresh is already running.', bad: false });
    } else if (answer.ok) {
      setNote({
        text: `Refresh queued for ${answer.data.queued} character${answer.data.queued === 1 ? '' : 's'}.`,
        bad: false,
      });
    } else {
      setNote({ text: answer.error, bad: true });
    }
    reload();
  };

  const permissions = usePermissions();
  const lootEdit = allows(permissions, 'lootEdit');
  const [simsByCid, setSimsByCid] = React.useState<
    Record<string, Record<string, SimRecord>>
  >({});

  React.useEffect(() => {
    if (!lootEdit) return undefined;
    let live = true;
    const loadSims = () => {
      getSims()
        .then((res) => {
          if (live && res.ok) setSimsByCid(res.data.sims ?? {});
        })
        .catch(() => {});
    };
    loadSims();
    const unsub = subscribeLive(({ event }) => {
      if (event === 'lootSims' || event === 'resync') loadSims();
    });
    return () => {
      live = false;
      unsub();
    };
  }, [lootEdit]);

  const simAgeByCid = React.useMemo(() => {
    const map = new Map<string, number | null>();
    Object.entries(simsByCid).forEach(([cid, recs]) => {
      let newest: number | null = null;
      Object.values(recs ?? {}).forEach((rec) => {
        if (
          Number.isFinite(rec.simmedAt) &&
          (newest === null || rec.simmedAt > newest)
        ) {
          newest = rec.simmedAt;
        }
      });
      map.set(cid, newest);
    });
    return map;
  }, [simsByCid]);

  const allRows = joinReport(team.data, report);
  // A saved player focus that is no longer on the team means Everyone.
  const shown =
    filters.member && !allRows.some((r) => r.pid === filters.member)
      ? { ...filters, member: null }
      : filters;
  const rows = filterRows(allRows, shown);
  const gearFloor = team.data.settings.gearFloor ?? null;
  const columnContext: ColumnContext = {
    gearFloor,
    now,
    difficulty: filters.difficulty,
    rows,
    canRefresh: me.rosterEdit,
    refreshing,
    reportRefreshing: Boolean(report?.refreshing),
    onRefreshOne: (key) => {
      refresh([key]);
    },
    showSimAge: lootEdit,
    simAgeByCid,
  };

  // Players with a character to show, for the member focus.
  const members = [
    ...new Map(allRows.map((r) => [r.pid, r.playerName])).entries(),
  ].sort((a, b) => a[1].localeCompare(b[1]));

  if (team.status === 'loading' || status === 'loading')
    return <LoadingState label="Loading the team report…" shape="table" />;
  if (team.status === 'failed')
    return (
      <ErrorState
        error={team.error ?? 'Could not load the roster'}
        what="Couldn't load the roster"
        onRetry={team.reload}
      />
    );
  if (!Object.keys(team.data.players).length)
    return (
      <EmptyState
        action={
          <Button size="xs" variant="outline" onClick={() => showTab('team')}>
            Open Raid team
          </Button>
        }
      >
        Add players on the Raid team tab first.
      </EmptyState>
    );
  if (status === 'failed')
    return (
      <ErrorState
        error={error ?? 'Could not load the report'}
        what="Couldn't load the team report"
        onRetry={reload}
      />
    );

  const avail = refreshAvailability(report, now);
  const notes = sourceNotes(report);
  const columns = COLUMNS[view](columnContext);
  const totals = enchantTotals(rows);
  const avg = averageIlvl(rows);
  const stamp = report?.updatedAt;

  return (
    <div className="flex flex-col gap-y-3" data-testid="roster-report">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <UnderlineTabs
          label="Report views"
          items={VIEWS.map((v) => ({ ...v }))}
          value={view}
          onChange={setView}
        />
        <div className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1">
          <button
            type="button"
            onClick={() => setView('data')}
            title={`${stamp ? `${dateTime(stamp)}. ` : ''}Open the Data view to see how current each character is.`}
            className="text-xs text-foreground hover:text-foreground-lighter hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60"
          >
            {stamp ? `Updated ${ago(stamp, now)}` : 'Not updated yet'}
          </button>
          {me.rosterEdit && (
            <Tooltip content={avail.reason}>
              <span>
                <Button
                  variant="outline"
                  size="xs"
                  disabled={avail.disabled || refreshing !== null}
                  onClick={() => {
                    refresh();
                  }}
                  aria-label={
                    avail.disabled ? `Refresh. ${avail.reason}` : 'Refresh'
                  }
                >
                  {report?.refreshing || refreshing === '*' ? (
                    <Spinner size={14} decorative className="mr-1.5" />
                  ) : (
                    <RefreshCw size={12} className="mr-1.5" />
                  )}
                  {report?.refreshing || refreshing === '*'
                    ? 'Refreshing…'
                    : 'Refresh'}
                </Button>
              </span>
            </Tooltip>
          )}
        </div>
      </div>

      {(notes.length > 0 || note) && (
        <div className="flex flex-col gap-y-0.5 text-xs" role="status">
          {notes.map((n) => (
            <span key={n} className="text-warning">
              {n}
            </span>
          ))}
          {note && (
            <span className={note.bad ? 'text-error-text' : 'text-foreground'}>
              {note.text}
            </span>
          )}
        </div>
      )}

      <div
        className="flex flex-wrap items-center gap-x-3 gap-y-2"
        role="group"
        aria-label="Report filters"
      >
        <Seg<StatusFilter>
          label="Characters"
          value={filters.status}
          onChange={(status2) => setFilters({ status: status2 })}
          items={[
            { key: 'main', label: 'Mains' },
            { key: 'alt', label: 'Alts' },
            { key: 'both', label: 'Both' },
          ]}
        />
        <div role="group" aria-label="Roles" className="inline-flex gap-1">
          {ROLES.map((r: Role) => {
            const on = filters.roles.includes(r);
            return (
              <button
                key={r}
                type="button"
                aria-pressed={on}
                onClick={() => {
                  const next = on
                    ? filters.roles.filter((x) => x !== r)
                    : ROLES.filter((x) => x === r || filters.roles.includes(x));
                  setFilters({
                    roles: next.length ? next : [...DEFAULT_FILTERS.roles],
                  });
                }}
                className={cn(
                  'h-8 rounded-md border px-2.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60',
                  on
                    ? 'border-brand/60 bg-panel-raised text-foreground-lighter'
                    : 'border-panel-line bg-panel text-foreground',
                )}
              >
                {ROLE_LABEL[r]}
              </button>
            );
          })}
        </div>
        <select
          aria-label="Player"
          className={selectClass}
          value={shown.member ?? ''}
          onChange={(e) => setFilters({ member: e.target.value || null })}
        >
          <option value="">Everyone</option>
          {members.map(([pid, name]) => (
            <option key={pid} value={pid}>
              {name}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1.5 text-xs text-foreground">
          Group by
          <select
            className={selectClass}
            value={filters.group}
            onChange={(e) => setFilters({ group: e.target.value as GroupBy })}
          >
            <option value="role">Role</option>
            <option value="armor">Armor</option>
            <option value="class">Class</option>
            <option value="none">None</option>
          </select>
        </label>
        {view === 'raid' && (
          <select
            aria-label="Difficulty"
            className={selectClass}
            value={filters.difficulty}
            onChange={(e) => setFilters({ difficulty: Number(e.target.value) })}
          >
            {[16, 15, 14].map((d) => (
              <option key={d} value={d}>
                {DIFFICULTY_NAME[d]}
              </option>
            ))}
          </select>
        )}
        <span className="ml-auto text-xs text-foreground" aria-live="polite">
          {rows.length} character{rows.length === 1 ? '' : 's'}
          {avg !== null && ` · avg item level ${avg}`}
          {gearFloor ? ` · floor ${gearFloor}` : ''}
        </span>
      </div>

      {view === 'enchants' && (
        <p className="m-0 text-sm text-foreground-lighter">
          {totals.enchants} missing enchant{totals.enchants === 1 ? '' : 's'} ·{' '}
          {totals.sockets} empty socket{totals.sockets === 1 ? '' : 's'}
        </p>
      )}

      {rows.length === 0 ? (
        <EmptyState>
          {allRows.length
            ? 'No characters match these filters.'
            : 'No active characters on the roster.'}
        </EmptyState>
      ) : (
        <ReportTable
          rows={rows}
          columns={columns}
          group={filters.group}
          sort={sorts[view] ?? null}
          onSort={(s) => setSorts((old) => ({ ...old, [view]: s }))}
          label={`Team report: ${VIEWS.find((v) => v.key === view)?.label}`}
        />
      )}
    </div>
  );
};

export default ReportTab;
