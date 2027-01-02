// [RoomFortyRecorder] Loot page: the officers' Team tab (lootEdit, wave 5).
// Three views built from GET /loot/overview (refetched on lootWishlists,
// lootSims, lootLedger, resync):
//   - By boss: boss -> item -> who ranked it, rank, gain, obtained
//   - By player: sim age per tracked content, ranked count, loot this season
//   - Boss x Raider (N11): compact reclear matrix of un-obtained BiS/Major + best sim %
import React from 'react';
import { Check } from 'lucide-react';
import { Button } from '../../components/Button/Button';
import { Segmented } from '../../components/Segmented/Segmented';
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from '../../components/States/States';
import { Tooltip } from '../../components/Tooltip/Tooltip';
import { subscribeLive } from '../../liveEvents';
import { getWoWClassColor } from '../../rendererutils';
import { isClassToken, specLabel } from '../../roster/classData';
import { getLootOverview } from '../api';
import { useLootContext } from '../context';
import SimPanel from '../sims/SimPanel';
import { useSimRuns } from '../sims/useSimRuns';
import {
  HEALER_NOTE,
  inBrackets,
  isHealer,
  pickNote,
  SIM_CONTENT_CHOICES,
} from '../sims/derive';
import {
  CONTENT_LABEL,
  CONTENTS,
  COUNCIL_KINDS,
  isOldSim,
  KIND_LABEL,
  RANK_LABEL,
  WishRank,
} from '../model';
import { buildBossRaiderMatrix, formatAgeShort, RaidContent } from './derive';
import type { LootOverview } from './types';

type TeamView = 'boss' | 'player' | 'matrix';

type LoadState = {
  status: 'loading' | 'ready' | 'failed';
  data: LootOverview | null;
  error: string | null;
};

const SHORT_RANK: Record<WishRank, string> = {
  1: 'BiS',
  2: 'Major',
  3: 'Side',
  4: 'Catalyst',
  5: 'DNW',
};

const colorForClass = (cls: string): string | undefined =>
  cls && isClassToken(cls) ? getWoWClassColor(cls) : undefined;

const rankPill = (rank: WishRank | null): string => {
  if (rank === 1) return 'border-brand/60 bg-brand/15 text-brand font-semibold';
  if (rank === 2) {
    return 'border-foreground-lighter/40 bg-panel-raised text-foreground-lighter font-medium';
  }
  if (rank === 5) return 'border-error-border bg-panel-deep text-error-text';
  return 'border-panel-line bg-panel-deep text-foreground';
};

const shortBoss = (name: string): string =>
  name.replace(/^(The|Lady|Lord|King|Queen)\s+/i, '');

const TeamTab = () => {
  const { settings, team, me, active } = useLootContext();
  const simContents = SIM_CONTENT_CHOICES.filter(
    (c) => settings.data.contents[c.key] !== false,
  );
  const runs = useSimRuns(me.lootEdit, active, { contents: simContents });
  const jobsOf = (cid: string) =>
    [
      ...(runs.queue?.running ? [runs.queue.running] : []),
      ...(runs.queue?.queue ?? []),
    ].filter((j) => j.cid === cid);
  const [nowMs, setNowMs] = React.useState(() => Date.now());
  const [view, setView] = React.useState<TeamView>('boss');
  const [content, setContent] = React.useState<RaidContent>('raid-myth');
  const [hideObtained, setHideObtained] = React.useState(true);
  const [search, setSearch] = React.useState('');

  const [state, setState] = React.useState<LoadState>({
    status: 'loading',
    data: null,
    error: null,
  });

  React.useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 60000);
    return () => window.clearInterval(id);
  }, []);

  const generation = React.useRef(0);
  const load = React.useCallback(() => {
    generation.current += 1;
    const mine = generation.current;
    getLootOverview()
      .then((res) => {
        if (mine !== generation.current) return;
        if (!res.ok) {
          setState((s) => ({
            status: 'failed',
            data: s.data,
            error: res.error,
          }));
          return;
        }
        setState({
          status: 'ready',
          data: res.data as LootOverview,
          error: null,
        });
      })
      .catch((err) => {
        if (mine !== generation.current) return;
        setState((s) => ({
          status: 'failed',
          data: s.data,
          error: err instanceof Error ? err.message : String(err),
        }));
      });
  }, []);

  React.useEffect(() => {
    load();
    let timer: number | null = null;
    const scheduleReload = () => {
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = null;
        load();
      }, 500);
    };
    const unsubscribe = subscribeLive(({ event }) => {
      if (
        event === 'lootWishlists' ||
        event === 'lootSims' ||
        event === 'lootLedger' ||
        event === 'resync'
      ) {
        scheduleReload();
      }
    });
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      unsubscribe();
    };
  }, [load]);

  const trackedContents = React.useMemo(
    () => CONTENTS.filter((c) => settings.data.contents[c] !== false),
    [settings.data.contents],
  );

  const matrix = React.useMemo(
    () =>
      state.data
        ? buildBossRaiderMatrix(state.data, content, hideObtained)
        : [],
    [state.data, content, hideObtained],
  );

  const query = search.trim().toLowerCase();

  const filteredBosses = React.useMemo(() => {
    if (!state.data) return [];
    return state.data.bosses
      .map((boss) => {
        const items = boss.items
          .map((item) => {
            const entries = item.entries.filter((e) => {
              if (hideObtained && e.got) return false;
              if (!query) return true;
              return (
                item.name.toLowerCase().includes(query) ||
                boss.name.toLowerCase().includes(query) ||
                e.charName.toLowerCase().includes(query) ||
                e.playerName.toLowerCase().includes(query)
              );
            });
            return { ...item, entries };
          })
          .filter(
            (it) =>
              it.entries.length > 0 ||
              (query && it.name.toLowerCase().includes(query)),
          );
        return { ...boss, items };
      })
      .filter((b) => b.items.length > 0);
  }, [state.data, hideObtained, query]);

  const filteredPlayers = React.useMemo(() => {
    if (!state.data) return [];
    const out: {
      pid: string;
      playerName: string;
      char: LootOverview['players'][number]['chars'][number];
    }[] = [];
    state.data.players.forEach((p) => {
      p.chars.forEach((ch) => {
        if (
          query &&
          !p.name.toLowerCase().includes(query) &&
          !ch.name.toLowerCase().includes(query)
        ) {
          return;
        }
        out.push({ pid: p.pid, playerName: p.name, char: ch });
      });
    });
    return out;
  }, [state.data, query]);

  const filteredMatrix = React.useMemo(
    () =>
      query
        ? matrix.filter(
            (r) =>
              r.player.name.toLowerCase().includes(query) ||
              r.char.name.toLowerCase().includes(query),
          )
        : matrix,
    [matrix, query],
  );

  const controlCls =
    'h-8 rounded-md border border-panel-line bg-walnut px-2.5 text-xs text-foreground-lighter focus:border-brand focus:outline-none';

  return (
    <div className="flex flex-col gap-4">
      <div className="surface-panel flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            size="sm"
            label="Team loot view"
            value={view}
            onChange={setView}
            items={[
              { key: 'boss', label: 'By boss' },
              { key: 'player', label: 'By player' },
              { key: 'matrix', label: 'Boss × Raider' },
            ]}
          />

          {view !== 'player' && (
            <Segmented
              size="sm"
              label="Sim difficulty"
              value={content}
              onChange={setContent}
              items={[
                { key: 'raid-myth', label: 'Mythic' },
                { key: 'raid-heroic', label: 'Heroic' },
              ]}
            />
          )}

          <input
            type="search"
            aria-label="Filter team loot"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search boss, item, or raider…"
            className={`${controlCls} w-52 placeholder:text-foreground`}
          />
        </div>

        {view !== 'player' && (
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-foreground">
            <input
              type="checkbox"
              checked={hideObtained}
              onChange={(e) => setHideObtained(e.target.checked)}
              className="accent-brand"
            />
            Hide obtained
          </label>
        )}
      </div>

      <SimPanel runs={runs} team={team.data} contents={simContents} />

      {state.status === 'loading' && !state.data && (
        <LoadingState label="Loading Team loot overview…" shape="table" />
      )}
      {state.status === 'failed' && state.error && !state.data && (
        <ErrorState
          error={state.error}
          what="Couldn't load the Team loot overview"
          onRetry={load}
        />
      )}
      {state.status === 'failed' && state.error && state.data && (
        <ErrorState
          error={state.error}
          what="Couldn't refresh the Team loot overview"
          onRetry={load}
          compact
        />
      )}

      {state.data && view === 'boss' && (
        <>
          {filteredBosses.length === 0 ? (
            <EmptyState>
              No wishlist ranks or sim upgrades match these filters yet.
            </EmptyState>
          ) : (
            <div className="flex flex-col gap-4">
              {filteredBosses.map((boss) => (
                <section
                  key={boss.journalId}
                  className="surface-card overflow-hidden"
                >
                  <div className="flex items-center justify-between border-b border-panel-line bg-panel-deep px-4 py-2.5">
                    <h2 className="font-display text-sm font-bold text-foreground-lighter">
                      {boss.name}
                    </h2>
                    <span className="text-xs text-foreground">
                      {boss.raidName}
                    </span>
                  </div>
                  <div className="divide-y divide-panel-line">
                    {boss.items.map((item) => (
                      <div key={item.id} className="px-4 py-3 text-xs">
                        <div className="mb-2 flex items-center gap-2">
                          <span className="font-medium text-foreground-lighter">
                            {item.name}
                          </span>
                          {item.slot && (
                            <span className="rounded bg-walnut px-1.5 py-0.5 text-[11px] text-foreground">
                              {item.slot.toLowerCase()}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {item.entries.map((entry) => {
                            const g = entry.gains[content];
                            const color = colorForClass(entry.class);
                            return (
                              <div
                                key={`${item.id}-${entry.cid}`}
                                title={
                                  entry.note
                                    ? `${entry.charName}: ${entry.note}`
                                    : undefined
                                }
                                className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 ${
                                  entry.got
                                    ? 'border-panel-line bg-panel-deep opacity-70'
                                    : 'border-panel-line bg-walnut'
                                }`}
                              >
                                <span
                                  className="font-medium text-foreground-lighter"
                                  style={color ? { color } : undefined}
                                >
                                  {entry.charName}
                                </span>
                                {entry.rank !== null && (
                                  <span
                                    title={RANK_LABEL[entry.rank]}
                                    className={`rounded border px-1 py-px text-[10px] ${rankPill(entry.rank)}`}
                                  >
                                    {SHORT_RANK[entry.rank]}
                                  </span>
                                )}
                                {g && (
                                  <span
                                    className={`font-mono text-[11px] ${g.gain > 0 ? 'text-brand' : 'text-foreground'}`}
                                  >
                                    {g.pct > 0 ? '+' : ''}
                                    {g.pct.toFixed(2)}%
                                  </span>
                                )}
                                {g?.otherBoss && g.ilvl !== null && (
                                  <span
                                    title="Another boss drops the same tier piece. The sim is of that one, at this item level."
                                    className="text-[11px] text-foreground num"
                                  >
                                    at {g.ilvl}
                                  </span>
                                )}
                                {entry.got && (
                                  <span title="Obtained" className="text-brand">
                                    <Check size={12} />
                                  </span>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          )}
        </>
      )}

      {state.data && view === 'player' && (
        <div className="surface-card overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-panel-line bg-panel-deep text-foreground">
                <th className="px-3 py-2 font-medium">Raider</th>
                <th className="px-3 py-2 font-medium">Spec</th>
                {trackedContents.map((c) => (
                  <th key={c} className="px-3 py-2 text-center font-medium">
                    {CONTENT_LABEL[c]} sim
                  </th>
                ))}
                <th className="px-3 py-2 text-center font-medium">Ranked</th>
                <th className="px-3 py-2 font-medium">Loot this season</th>
                {runs.queue && (
                  <th className="px-3 py-2 font-medium">Our sim</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-panel-line">
              {filteredPlayers.map(({ playerName, char }) => {
                const color = colorForClass(char.class);
                const jobs = jobsOf(char.cid);
                // A sim of what is chosen already: nothing more to ask for.
                const asked = jobs.some(
                  (j) =>
                    j.content === runs.what.content &&
                    (j.targets ?? 'st') === runs.what.targets,
                );
                return (
                  <tr key={char.cid} className="hover:bg-panel-raised">
                    <td className="whitespace-nowrap px-3 py-2 font-medium">
                      <span style={color ? { color } : undefined}>
                        {char.name}
                      </span>
                      {char.name !== playerName && (
                        <span className="ml-1.5 text-[11px] text-foreground">
                          ({playerName})
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-foreground">
                      {specLabel(char.spec) || '—'}
                    </td>
                    {trackedContents.map((c) => {
                      const at = char.simAge[c];
                      const stale = at !== null && nowMs - at > 14 * 86400000;
                      // The newest sim: if it's old, they all are.
                      const old =
                        at !== null && isOldSim(settings.data, at, nowMs);
                      return (
                        <td
                          key={c}
                          title={
                            old ? 'From last season, sim again' : undefined
                          }
                          className={`whitespace-nowrap px-3 py-2 text-center tabular-nums ${
                            at === null
                              ? 'text-foreground'
                              : stale || old
                                ? 'text-warning'
                                : 'text-foreground-lighter'
                          }`}
                        >
                          {formatAgeShort(at, nowMs)}
                          {old && ' · last season'}
                        </td>
                      );
                    })}
                    <td className="whitespace-nowrap px-3 py-2 text-center tabular-nums text-foreground-lighter">
                      {char.rankedCount}
                      {char.gotCount > 0 && (
                        <span className="ml-1 text-foreground">
                          ({char.gotCount} got)
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-brand">
                          {char.lootCount}
                        </span>
                        {COUNCIL_KINDS.filter(
                          (k) => (char.lootByKind[k] ?? 0) > 0,
                        ).map((k) => (
                          <span
                            key={k}
                            className="rounded border border-panel-line bg-walnut px-1.5 py-px text-[11px] text-foreground"
                          >
                            {KIND_LABEL[k]} {char.lootByKind[k]}
                          </span>
                        ))}
                        {(char.bonusCount > 0 || char.personalCount > 0) && (
                          <span className="text-[11px] text-foreground">
                            +{char.bonusCount + char.personalCount} bonus/PL
                          </span>
                        )}
                      </div>
                    </td>
                    {runs.queue && (
                      <td className="whitespace-nowrap px-3 py-2">
                        {isHealer(char.spec) ? (
                          <span title={HEALER_NOTE} className="text-foreground">
                            QE Live
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-2">
                            {jobs.map((job) => (
                              <span
                                key={job.id}
                                className="inline-flex items-center gap-1.5 text-foreground"
                              >
                                {`${job.id === runs.queue?.running?.id ? 'Simming' : 'Waiting'}${inBrackets(pickNote(job))}`}
                                <Button
                                  variant="ghost"
                                  size="xs"
                                  aria-label={`Cancel the sim for ${char.name}${inBrackets(pickNote(job))}`}
                                  disabled={runs.busy}
                                  onClick={() => runs.cancel(job.id)}
                                >
                                  Cancel
                                </Button>
                              </span>
                            ))}
                            {!asked && (
                              <Button
                                variant="outline"
                                size="xs"
                                aria-label={`Sim ${char.name}`}
                                disabled={runs.busy}
                                onClick={() => runs.sim([char.cid], [char])}
                              >
                                Sim
                              </Button>
                            )}
                          </span>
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

      {state.data && view === 'matrix' && (
        <>
          {state.data.bosses.length === 0 ? (
            <EmptyState>No bosses in the current season loot table.</EmptyState>
          ) : (
            <div className="surface-card overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-panel-line bg-panel-deep text-foreground">
                    <th className="sticky left-0 z-10 bg-panel-deep px-3 py-2 font-medium">
                      Raider
                    </th>
                    {state.data.bosses.map((b) => (
                      <th
                        key={b.journalId}
                        title={b.name}
                        className="px-2 py-2 text-center font-medium"
                      >
                        <span className="block max-w-[96px] truncate">
                          {shortBoss(b.name)}
                        </span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-panel-line">
                  {filteredMatrix.map((row) => {
                    const color = colorForClass(row.char.class);
                    return (
                      <tr key={row.char.cid} className="hover:bg-panel-raised">
                        <th
                          scope="row"
                          className="sticky left-0 z-10 whitespace-nowrap bg-panel px-3 py-2 font-medium"
                        >
                          <span style={color ? { color } : undefined}>
                            {row.char.name}
                          </span>
                        </th>
                        {state.data!.bosses.map((b) => {
                          const cell = row.cells[b.journalId];
                          const hasInfo =
                            cell &&
                            (cell.bisCount > 0 ||
                              cell.majorCount > 0 ||
                              cell.otherRankedCount > 0 ||
                              cell.bestPct !== null ||
                              cell.want !== null);
                          if (!hasInfo) {
                            return (
                              <td
                                key={b.journalId}
                                className="px-2 py-2 text-center text-foreground"
                              >
                                —
                              </td>
                            );
                          }
                          const tipLines = cell.items.map(
                            (it) =>
                              `${it.name}${it.rank ? ` (${SHORT_RANK[it.rank as WishRank]})` : ''}${it.pct !== null ? ` +${it.pct.toFixed(2)}%` : ''}`,
                          );
                          if (cell.want) {
                            tipLines.push(`Want in: ${cell.want}`);
                          }
                          const tip = tipLines.join('\n');
                          const hasPrimary =
                            cell.bisCount > 0 ||
                            cell.majorCount > 0 ||
                            cell.bestPct !== null;
                          return (
                            <td
                              key={b.journalId}
                              className="px-2 py-1.5 text-center"
                            >
                              <Tooltip
                                content={tip}
                                className="whitespace-pre-line"
                              >
                                <div className="inline-flex flex-col items-center gap-0.5 rounded border border-panel-line bg-walnut px-1.5 py-0.5 tabular-nums">
                                  {(cell.bisCount > 0 ||
                                    cell.majorCount > 0) && (
                                    <span className="text-[11px] font-semibold">
                                      {cell.bisCount > 0 && (
                                        <span className="text-brand">
                                          {cell.bisCount}B
                                        </span>
                                      )}
                                      {cell.bisCount > 0 &&
                                        cell.majorCount > 0 &&
                                        ' '}
                                      {cell.majorCount > 0 && (
                                        <span className="text-foreground-lighter">
                                          {cell.majorCount}M
                                        </span>
                                      )}
                                    </span>
                                  )}
                                  {cell.bestPct !== null && (
                                    <span className="font-mono text-[10px] text-foreground">
                                      +{cell.bestPct.toFixed(1)}%
                                    </span>
                                  )}
                                  {!hasPrimary && (
                                    <span className="text-[10px] text-foreground">
                                      {cell.otherRankedCount > 0
                                        ? `${cell.otherRankedCount}S`
                                        : 'Want'}
                                    </span>
                                  )}
                                </div>
                              </Tooltip>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default TeamTab;
