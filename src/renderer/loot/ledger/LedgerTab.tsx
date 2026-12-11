// [RoomFortyRecorder] Loot page: the Ledger tab (wave 5).
// Raiders see their own awarded rows; officers (lootEdit) see everyone's,
// can import RCLootCouncil JSON exports, and can add/edit/delete entries.
// Supports Table, By player, and By boss views plus season/kind/search filters.
import React from 'react';
import { Pencil, Plus, Trash2, Upload } from 'lucide-react';
import { Button } from '../../components/Button/Button';
import { useScopedIds } from '../../components/SettingsCard/SettingsCard';
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from '../../components/States/States';
import { getWoWClassColor } from '../../rendererutils';
import { isClassToken } from '../../roster/classData';
import { subscribeLive } from '../../liveEvents';
import { deleteLedgerEntry, getLedger } from '../api';
import { useLootContext } from '../context';
import {
  COUNCIL_KINDS,
  KIND_LABEL,
  KINDS,
  LedgerRow,
  LootKind,
} from '../model';
import {
  difficultyLabel,
  filterLedgerRows,
  formatAwardDate,
  groupByBoss,
  groupByPlayer,
  isCouncilKind,
  LedgerImportResult,
  LedgerView,
} from './derive';
import LedgerEntryDialog from './LedgerEntryDialog';
import LedgerImportDialog from './LedgerImportDialog';

type LoadState = {
  status: 'loading' | 'ready' | 'failed';
  season: string | null;
  rows: LedgerRow[];
  error: string | null;
};

const kindBadgeClass = (kind: LootKind): string => {
  if (kind === 'bis') {
    return 'border-brand/50 bg-brand/15 text-brand';
  }
  if (kind === 'tier' || kind === 'upgrade') {
    return 'border-panel-line bg-panel-raised text-foreground-lighter';
  }
  return 'border-panel-line bg-panel-deep text-foreground';
};

const colorForClass = (cls: string | null | undefined): string | undefined =>
  cls && isClassToken(cls) ? getWoWClassColor(cls) : undefined;

const LedgerTab = () => {
  const { team, settings, table, me } = useLootContext();
  const sid = useScopedIds();

  const seasons = React.useMemo(
    () =>
      Object.entries(settings.data.seasons ?? {})
        .map(([id, s]) => ({ id, ...s }))
        .sort((a, b) => b.startAt - a.startAt),
    [settings.data.seasons],
  );

  // Empty string = let the server choose the current season.
  const [seasonPick, setSeasonPick] = React.useState<string>('');
  const [view, setView] = React.useState<LedgerView>('table');
  const [search, setSearch] = React.useState('');
  const [kindFilter, setKindFilter] = React.useState<
    LootKind | 'all' | 'council'
  >('all');
  const [diffFilter, setDiffFilter] = React.useState<number | 'all'>('all');

  const [state, setState] = React.useState<LoadState>({
    status: 'loading',
    season: null,
    rows: [],
    error: null,
  });
  const [banner, setBanner] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [importOpen, setImportOpen] = React.useState(false);
  const [entryOpen, setEntryOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<LedgerRow | null>(null);
  const [deletingId, setDeletingId] = React.useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = React.useState<string | null>(
    null,
  );

  const generation = React.useRef(0);
  const load = React.useCallback((season: string) => {
    generation.current += 1;
    const mine = generation.current;
    getLedger(season || undefined)
      .then((res) => {
        if (mine !== generation.current) return;
        if (!res.ok) {
          setState((s) => ({
            status: 'failed',
            season: s.season,
            rows: s.rows,
            error: res.error,
          }));
          return;
        }
        setState({
          status: 'ready',
          season: res.data.season,
          rows: res.data.rows,
          error: null,
        });
      })
      .catch((err) => {
        if (mine !== generation.current) return;
        setState((s) => ({
          status: 'failed',
          season: s.season,
          rows: s.rows,
          error: err instanceof Error ? err.message : String(err),
        }));
      });
  }, []);

  React.useEffect(() => {
    load(seasonPick);
  }, [seasonPick, load]);

  React.useEffect(
    () =>
      subscribeLive(({ event }) => {
        if (event === 'lootLedger' || event === 'resync') {
          load(seasonPick);
        }
      }),
    [seasonPick, load],
  );

  const filtered = React.useMemo(
    () =>
      filterLedgerRows(state.rows, {
        search,
        kind: kindFilter,
        difficulty: diffFilter,
      }),
    [state.rows, search, kindFilter, diffFilter],
  );

  const byPlayer = React.useMemo(
    () => groupByPlayer(filtered, team.data),
    [filtered, team.data],
  );
  const byBoss = React.useMemo(() => groupByBoss(filtered), [filtered]);

  const councilTotal = React.useMemo(
    () => filtered.filter((r) => isCouncilKind(r.kind)).length,
    [filtered],
  );
  const nonCouncilTotal = filtered.length - councilTotal;

  const handleImported = (result: LedgerImportResult) => {
    setBanner(
      `Imported ${result.imported} new row${result.imported === 1 ? '' : 's'} (${result.duplicates} duplicate${result.duplicates === 1 ? '' : 's'} skipped).`,
    );
    load(seasonPick);
  };

  const handleDelete = async (row: LedgerRow) => {
    setDeletingId(row.id);
    setActionError(null);
    const res = await deleteLedgerEntry(row.id);
    setDeletingId(null);
    if (!res.ok) {
      setActionError(res.error);
      return;
    }
    load(seasonPick);
  };

  const openEdit = (row: LedgerRow) => {
    setEditing(row);
    setEntryOpen(true);
  };

  const openAdd = () => {
    setEditing(null);
    setEntryOpen(true);
  };

  const controlCls =
    'h-8 rounded-md border border-panel-line bg-walnut px-2.5 text-xs text-foreground-lighter focus:border-brand focus:outline-none';

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-panel-line bg-panel px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Ledger view"
            className="inline-flex rounded-md border border-panel-line bg-walnut p-0.5"
          >
            {(
              [
                ['table', 'Table'],
                ['player', 'By player'],
                ['boss', 'By boss'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setView(key)}
                className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                  view === key
                    ? 'bg-panel-raised text-foreground-lighter'
                    : 'text-foreground hover:text-foreground-lighter'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {seasons.length > 0 && (
            <select
              aria-label="Season"
              id={sid('season')}
              value={seasonPick}
              onChange={(e) => {
                setSeasonPick(e.target.value);
                setState((s) => ({
                  status: 'loading',
                  season: s.season,
                  rows: [],
                  error: null,
                }));
              }}
              className={controlCls}
            >
              <option value="">
                Current season
                {state.season && settings.data.seasons[state.season]
                  ? ` (${settings.data.seasons[state.season].label})`
                  : ''}
              </option>
              {seasons.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          )}

          <select
            aria-label="Kind filter"
            value={kindFilter}
            onChange={(e) =>
              setKindFilter(e.target.value as LootKind | 'all' | 'council')
            }
            className={controlCls}
          >
            <option value="all">All kinds</option>
            <option value="council">Council awards only</option>
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {KIND_LABEL[k]}
              </option>
            ))}
          </select>

          <select
            aria-label="Difficulty filter"
            value={String(diffFilter)}
            onChange={(e) =>
              setDiffFilter(
                e.target.value === 'all' ? 'all' : Number(e.target.value),
              )
            }
            className={controlCls}
          >
            <option value="all">All difficulties</option>
            <option value="16">Mythic</option>
            <option value="15">Heroic</option>
            <option value="14">Normal</option>
            <option value="17">LFR</option>
          </select>

          <input
            type="search"
            aria-label="Filter ledger"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search player, item, boss…"
            className={`${controlCls} w-52 placeholder:text-foreground`}
          />
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs text-foreground">
            {councilTotal} council
            {nonCouncilTotal > 0 ? ` · ${nonCouncilTotal} bonus/other` : ''}
          </span>
          {me.lootEdit && (
            <>
              <Button
                variant="outline"
                size="xs"
                onClick={() => setImportOpen(true)}
                className="gap-1.5 border-panel-line bg-panel-raised text-foreground-lighter hover:bg-panel-line"
              >
                <Upload size={13} />
                Import RCLC
              </Button>
              <Button size="xs" onClick={openAdd} className="gap-1.5">
                <Plus size={13} />
                Add drop
              </Button>
            </>
          )}
        </div>
      </div>

      {banner && (
        <div className="flex items-center justify-between gap-2 rounded-md border border-brand/40 bg-panel px-3 py-2 text-xs text-foreground-lighter">
          <span>{banner}</span>
          <Button variant="ghost" size="xs" onClick={() => setBanner(null)}>
            Dismiss
          </Button>
        </div>
      )}

      {actionError && (
        <ErrorState
          error={actionError}
          what="Could not update ledger"
          compact
        />
      )}

      {state.status === 'loading' && (
        <LoadingState label="Loading loot ledger…" shape="table" />
      )}

      {state.status === 'failed' && state.error && (
        <ErrorState
          error={state.error}
          what="Couldn't load the loot ledger"
          onRetry={() => load(seasonPick)}
        />
      )}

      {state.status === 'ready' && filtered.length === 0 && (
        <EmptyState
          action={
            me.lootEdit ? (
              <Button size="xs" onClick={() => setImportOpen(true)}>
                Import RCLC export
              </Button>
            ) : undefined
          }
        >
          {state.rows.length === 0
            ? me.lootEdit
              ? 'No loot recorded for this season yet.'
              : 'You have no awarded loot recorded for this season yet.'
            : 'No ledger rows match your filters.'}
        </EmptyState>
      )}

      {state.status === 'ready' && filtered.length > 0 && view === 'table' && (
        <div className="overflow-x-auto rounded-lg border border-panel-line bg-panel">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-panel-line bg-panel-deep text-foreground">
                <th className="px-3 py-2 font-medium">Date</th>
                <th className="px-3 py-2 font-medium">Player</th>
                <th className="px-3 py-2 font-medium">Item</th>
                <th className="px-3 py-2 font-medium">Boss</th>
                <th className="px-3 py-2 font-medium">Diff</th>
                <th className="px-3 py-2 font-medium">Kind</th>
                <th className="px-3 py-2 font-medium">Response / note</th>
                {me.lootEdit && (
                  <th className="px-3 py-2 text-right font-medium">Actions</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-panel-line">
              {filtered.map((row) => {
                const char = row.cid ? team.data.chars[row.cid] : undefined;
                const color = colorForClass(char?.class);
                return (
                  <tr key={row.id} className="hover:bg-panel-raised/60">
                    <td className="whitespace-nowrap px-3 py-2 text-foreground">
                      {formatAwardDate(row.at)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 font-medium">
                      <span style={color ? { color } : undefined}>
                        {row.name}
                      </span>
                      {row.cid === null && (
                        <span className="ml-1.5 text-[11px] text-foreground">
                          (unlinked)
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-foreground-lighter">
                      <span>{row.itemName}</span>
                      {row.ilvl !== null && (
                        <span className="ml-1.5 text-foreground">
                          {row.ilvl}
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-foreground">
                      {row.bossName || '—'}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-foreground">
                      {difficultyLabel(row.difficultyId)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2">
                      <span
                        className={`inline-block rounded border px-1.5 py-0.5 text-[11px] font-medium ${kindBadgeClass(row.kind)}`}
                      >
                        {KIND_LABEL[row.kind]}
                      </span>
                    </td>
                    <td className="max-w-xs truncate px-3 py-2 text-foreground">
                      {row.response}
                      {row.note ? ` — ${row.note}` : ''}
                    </td>
                    {me.lootEdit && (
                      <td className="whitespace-nowrap px-3 py-2 text-right">
                        {confirmDeleteId === row.id ? (
                          <div className="inline-flex items-center gap-1.5 text-[11px]">
                            <span className="text-foreground">Delete?</span>
                            <button
                              type="button"
                              disabled={deletingId === row.id}
                              onClick={() => {
                                setConfirmDeleteId(null);
                                handleDelete(row);
                              }}
                              className="rounded border border-error-border bg-panel-deep px-1.5 py-0.5 font-medium text-error-text hover:bg-panel-raised disabled:opacity-50"
                            >
                              Yes
                            </button>
                            <button
                              type="button"
                              disabled={deletingId === row.id}
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded border border-panel-line bg-panel-deep px-1.5 py-0.5 text-foreground hover:text-foreground-lighter disabled:opacity-50"
                            >
                              No
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              aria-label={`Edit ${row.itemName}`}
                              onClick={() => openEdit(row)}
                              className="rounded p-1 text-foreground hover:bg-panel-line hover:text-foreground-lighter"
                            >
                              <Pencil size={13} />
                            </button>
                            <button
                              type="button"
                              aria-label={`Delete ${row.itemName}`}
                              disabled={deletingId === row.id}
                              onClick={() => setConfirmDeleteId(row.id)}
                              className="rounded p-1 text-foreground hover:bg-panel-line hover:text-error-text disabled:opacity-50"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {state.status === 'ready' && filtered.length > 0 && view === 'player' && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {byPlayer.map((p) => {
            const color = colorForClass(p.wowClass);
            return (
              <section
                key={p.key}
                className="flex flex-col gap-2 rounded-lg border border-panel-line bg-panel p-3.5"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-panel-line pb-2">
                  <div className="flex items-baseline gap-2">
                    <h3
                      className="text-sm font-semibold text-foreground-lighter"
                      style={color ? { color } : undefined}
                    >
                      {p.name}
                    </h3>
                    {p.realm && (
                      <span className="text-xs text-foreground">{p.realm}</span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-semibold text-brand">
                      {p.councilCount} council
                    </span>
                    {p.bonusCount > 0 && (
                      <span className="text-foreground">
                        {p.bonusCount} bonus
                      </span>
                    )}
                    {p.personalCount > 0 && (
                      <span className="text-foreground">
                        {p.personalCount} personal
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {COUNCIL_KINDS.filter((k) => (p.byKind[k] ?? 0) > 0).map(
                    (k) => (
                      <span
                        key={k}
                        className={`rounded border px-1.5 py-0.5 text-[11px] ${kindBadgeClass(k)}`}
                      >
                        {KIND_LABEL[k]}: {p.byKind[k]}
                      </span>
                    ),
                  )}
                </div>
                <ul className="divide-y divide-panel-line text-xs">
                  {p.rows.map((r) => (
                    <li
                      key={r.id}
                      className="flex items-center justify-between gap-2 py-1.5"
                    >
                      <div className="min-w-0 truncate text-foreground-lighter">
                        {r.itemName}
                        <span className="ml-1.5 text-foreground">
                          {r.bossName ? `· ${r.bossName}` : ''}
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[11px] ${kindBadgeClass(r.kind)}`}
                        >
                          {KIND_LABEL[r.kind]}
                        </span>
                        <span className="text-foreground">
                          {formatAwardDate(r.at)}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}

      {state.status === 'ready' && filtered.length > 0 && view === 'boss' && (
        <div className="flex flex-col gap-3">
          {byBoss.map((b) => (
            <section
              key={b.key}
              className="rounded-lg border border-panel-line bg-panel"
            >
              <div className="flex items-center justify-between border-b border-panel-line bg-panel-deep px-4 py-2.5">
                <h3 className="font-display text-sm font-bold text-foreground-lighter">
                  {b.bossName}
                </h3>
                <span className="text-xs text-foreground">
                  {b.councilCount} council · {b.rows.length} total
                </span>
              </div>
              <ul className="divide-y divide-panel-line text-xs">
                {b.rows.map((r) => {
                  const char = r.cid ? team.data.chars[r.cid] : undefined;
                  const color = colorForClass(char?.class);
                  return (
                    <li
                      key={r.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-4 py-2"
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className="font-medium text-foreground-lighter"
                          style={color ? { color } : undefined}
                        >
                          {r.name}
                        </span>
                        <span className="text-foreground-lighter">
                          {r.itemName}
                        </span>
                        <span className="text-foreground">
                          {difficultyLabel(r.difficultyId)}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[11px] ${kindBadgeClass(r.kind)}`}
                        >
                          {KIND_LABEL[r.kind]}
                        </span>
                        <span className="text-foreground">
                          {formatAwardDate(r.at)}
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}

      {me.lootEdit && (
        <>
          <LedgerImportDialog
            open={importOpen}
            onOpenChange={setImportOpen}
            onImported={handleImported}
          />
          <LedgerEntryDialog
            open={entryOpen}
            onOpenChange={setEntryOpen}
            editing={editing}
            team={team.data}
            table={table.table}
            onSaved={() => load(seasonPick)}
          />
        </>
      )}
    </div>
  );
};

export default LedgerTab;
