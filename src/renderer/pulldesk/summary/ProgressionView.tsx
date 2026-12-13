import { isPlainObject, isStringArray, local, PREF } from '../../prefs';
import { nightLabel, shortNight } from 'renderer/clock';
import { formatDurationLong, bossPercent } from '../../format';
import React from 'react';
import { Table2, LineChart } from 'lucide-react';
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from '../../components/States/States';
import { Ability, AbilityScope } from '../../AbilityCard';
import ConsumablesPanel from '../../Consumables';
import { Button } from '../../components/Button/Button';
import { SimpleSelect } from '../../components/Select/SimpleSelect';
import {
  guildKey,
  loadWatcher,
  WatcherSettings,
  WatcherState,
  WatcherTable,
} from '../../PullDeskWatcher';
import { call } from '../api';
import type { NightIndex, Progression } from './types';
import { difficultyOf } from '../format';
import { isMythic, specsOf, bossKey } from './format';
import { Stat, Panel, RaiderTable } from './shared';
import { AvoidablePanel } from './AvoidablePanel';
import { ProgressionChart } from './ProgressionChart';
import { RaiderTrend, CauseTrend } from './Trends';

type BossOption = {
  encounterId: number;
  encounterName: string;
  difficultyId: number;
  lastNight: string;
};

const loadBossChoice = () => local.getString(PREF.pulldeskProgressionBoss, '');

type PhaseInfo = {
  phase: 'progression' | 'reclear';
  counts: { progression: number; reclear: number };
  empty?: boolean;
  // Every wipe cause in this phase, and pulls left out by the filter.
  causeOptions?: { name: string; count: number }[];
  excludedPulls?: number;
};

// What's left out of Progression / Reclears, per boss and phase: wipe
// causes (their pulls drop out of every widget) and raiders (their rows).
type Filters = Record<string, { causes: string[]; raiders: string[] }>;
// One entry per boss, difficulty and phase; the newest 100 are kept so old
// tiers don't pile up.
const FILTER_MAX = 100;
const isFilter = (v: unknown): v is { causes: string[]; raiders: string[] } =>
  isPlainObject(v) && isStringArray(v.causes) && isStringArray(v.raiders);
const loadFilters = (): Filters => {
  const parsed = local.getBoundedMap(
    PREF.pulldeskProgressionFilters,
    isFilter,
    FILTER_MAX,
  );
  // Servers before 1.9.148 named a raid-wide wipe "Ability (raid-wide)";
  // it is the same cause as "Ability" now.
  Object.values(parsed).forEach((f) => {
    f.causes = [
      ...new Set(f.causes.map((c) => c.replace(/ \(raid-wide\)$/, ''))),
    ];
  });
  return parsed;
};
const NO_FILTER = { causes: [] as string[], raiders: [] as string[] };

/**
 * Progression (every pull up to and including the first kill, in all
 * recorded history) or Reclears (every pull after it), for one boss.
 */
export const ProgressionView = ({
  onOpenPull,
  canEdit = false,
  phase = 'progression',
  onShowReclears,
  compareMode = false,
}: {
  onOpenPull: (id: string) => void;
  canEdit?: boolean;
  phase?: 'progression' | 'reclear';
  onShowReclears?: () => void;
  // The Compare tab: progression vs the watched top guilds only.
  compareMode?: boolean;
}) => {
  const reclear = phase === 'reclear';
  // Non-Mythic bosses to list (Mythic always shows); null = not chosen yet.
  const [shownList, setShownList] = React.useState<string[] | null>(null);
  const [allOptions, setAllOptions] = React.useState<BossOption[] | null>(null);
  const [editingList, setEditingList] = React.useState(false);
  const [phaseInfo, setPhaseInfo] = React.useState<PhaseInfo | null>(null);
  const [options, setOptions] = React.useState<BossOption[] | null>(null);
  const [choice, setChoice] = React.useState<string>(loadBossChoice);
  const [filters, setFilters] = React.useState<Filters>(loadFilters);
  const filterKey = `${choice}:${phase}`;
  const filter = filters[filterKey] ?? NO_FILTER;
  const excludeKey = [...filter.causes].sort().join('|');
  const leftOut = React.useMemo(
    () => new Set(filter.raiders),
    [filter.raiders],
  );
  const [data, setData] = React.useState<Progression | null>(null);
  const [error, setError] = React.useState('');
  const [reloadTick, setReloadTick] = React.useState(0);
  const [loadedChoice, setLoadedChoice] = React.useState('');
  const loading = choice !== loadedChoice;
  const [asTable, setAsTable] = React.useState(false);
  // Top-guild watcher: results, and which guild the chart compares with.
  const [watcher, setWatcher] = React.useState<WatcherState | null>(null);
  const [watcherTick, setWatcherTick] = React.useState(0);
  const [compareKey, setCompareKey] = React.useState('');

  React.useEffect(() => {
    if (!compareMode) return undefined;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const fetchState = () =>
      loadWatcher().then((response) => {
        if (cancelled || !response.ok) return;
        setWatcher(response.data);
        // Keep the log moving while a crawl runs.
        if (response.data.status.running) timer = setTimeout(fetchState, 3000);
      });
    fetchState();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [compareMode, watcherTick]);

  React.useEffect(() => {
    let cancelled = false;
    Promise.all([
      call<{ nights: NightIndex[] }>({ action: 'nights' }),
      call<{ progressionShown: string[] | null }>({ action: 'config' }),
    ]).then(([response, config]) => {
      if (cancelled) return;
      if (!response.ok) {
        setError(response.error);
        return;
      }
      const seen = new Map<string, BossOption>();
      // When each boss first died (and was first pulled), to list them in
      // the order the raid killed them.
      const firstKill = new Map<string, number>();
      const firstPulled = new Map<string, string>();
      // Nights come newest first, so the first sighting is the latest.
      response.data.nights.forEach((n) =>
        n.bosses.forEach((b) => {
          const key = bossKey(b.encounterId, b.difficultyId);
          if (!seen.has(key)) seen.set(key, { ...b, lastNight: n.night });
          firstPulled.set(key, n.night);
          const at =
            b.firstKillAt ?? (b.kills ? Date.parse(`${n.night}T12:00:00`) : 0);
          if (at) firstKill.set(key, Math.min(firstKill.get(key) ?? at, at));
        }),
      );
      const latest = [...seen.keys()][0] ?? '';
      const killOrder = (key: string) => firstKill.get(key) ?? Infinity;
      const everything = [...seen.values()].sort((a, b) => {
        const ka = bossKey(a.encounterId, a.difficultyId);
        const kb = bossKey(b.encounterId, b.difficultyId);
        return (
          killOrder(ka) - killOrder(kb) ||
          (firstPulled.get(ka) ?? '').localeCompare(firstPulled.get(kb) ?? '')
        );
      });
      const saved = config.ok ? config.data.progressionShown : null;
      // Until someone picks, Coiled Altar and Ula'tek below Mythic.
      const shown =
        saved ??
        everything
          .filter(
            (b) =>
              !isMythic(b.difficultyId) &&
              /coiled altar|ula.?tek/i.test(b.encounterName),
          )
          .map((b) => bossKey(b.encounterId, b.difficultyId));
      setShownList(shown);
      setAllOptions(everything);
      const list = everything.filter(
        (b) =>
          isMythic(b.difficultyId) ||
          shown.includes(bossKey(b.encounterId, b.difficultyId)),
      );
      setOptions(list);
      // Keep the last choice; else the boss pulled most recently.
      setChoice((current) => {
        const keys = list.map((b) => bossKey(b.encounterId, b.difficultyId));
        if (keys.includes(current)) return current;
        if (keys.includes(latest)) return latest;
        return keys[0] ?? '';
      });
    });
    return () => {
      cancelled = true;
    };
  }, [reloadTick]);

  React.useEffect(() => {
    if (!choice) return undefined;
    local.setString(PREF.pulldeskProgressionBoss, choice);
    const [encounterId, difficultyId] = choice.split(':').map(Number);
    let cancelled = false;
    call<Progression & PhaseInfo>({
      action: 'progression',
      encounterId,
      difficultyId,
      phase,
      exclude: excludeKey ? excludeKey.split('|') : [],
    }).then((response) => {
      if (cancelled) return;
      setLoadedChoice(choice);
      if (!response.ok) {
        setError(response.error);
        return;
      }
      setError('');
      setPhaseInfo(response.data);
      setData(response.data.empty ? null : response.data);
    });
    return () => {
      cancelled = true;
    };
  }, [choice, phase, excludeKey]);

  const saveList = async (next: string[]) => {
    setShownList(next);
    if (allOptions) {
      setOptions(
        allOptions.filter(
          (b) =>
            isMythic(b.difficultyId) ||
            next.includes(bossKey(b.encounterId, b.difficultyId)),
        ),
      );
    }
    const response = await call({ action: 'setProgressionList', shown: next });
    if (!response.ok) setError(response.error);
  };

  const updateFilter = (
    change: (f: { causes: string[]; raiders: string[] }) => {
      causes: string[];
      raiders: string[];
    },
  ) => {
    setFilters((prev) => {
      const { [filterKey]: before, ...others } = prev;
      // Re-added last so the filter just changed counts as the newest.
      const next = { ...others, [filterKey]: change(before ?? NO_FILTER) };
      // If storage is unavailable the filter lasts until the app closes.
      local.setBoundedMap(PREF.pulldeskProgressionFilters, next, FILTER_MAX);
      return next;
    });
  };
  const toggleIn = (list: string[], item: string) =>
    list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
  const toggleCause = (cause: string) =>
    updateFilter((f) => ({ ...f, causes: toggleIn(f.causes, cause) }));
  const toggleRaider = (name: string) =>
    updateFilter((f) => ({ ...f, raiders: toggleIn(f.raiders, name) }));

  if (error && !options) {
    return (
      <ErrorState
        what="Couldn't load the bosses"
        error={error}
        onRetry={() => {
          setError('');
          setReloadTick((t) => t + 1);
        }}
      />
    );
  }
  if (!options) return <LoadingState label="Loading bosses…" />;
  if (!options.length) return <EmptyState>No pulls yet.</EmptyState>;

  const wipes = data ? data.pulls - data.kills : 0;

  // The compared guild's pulls on this boss (matched by encounter ID, or by
  // name in case IDs differ).
  const compareGuild = watcher?.results.guilds.find(
    (g) => guildKey(g) === compareKey,
  );
  const compareBoss =
    data && compareGuild
      ? (compareGuild.bosses?.[data.encounterId] ??
        Object.values(compareGuild.bosses ?? {}).find(
          (b) => b.name === data.encounterName,
        ))
      : undefined;
  const compare = compareBoss
    ? { name: compareGuild?.name ?? '', series: compareBoss.series }
    : null;
  const watchedGuilds = watcher?.results.guilds ?? [];
  const bestWipe = data
    ? Math.min(
        ...data.series
          .filter((p) => !p.kill && p.percent !== null)
          .map((p) => p.percent as number),
      )
    : null;

  return (
    <div className="flex flex-col gap-y-4">
      <div className="flex items-center gap-x-3 flex-wrap">
        <label className="flex items-center gap-x-2 text-sm">
          Boss
          <SimpleSelect
            className="h-8 text-sm"
            value={choice}
            onChange={setChoice}
            options={options.map((b) => ({
              value: bossKey(b.encounterId, b.difficultyId),
              label: `${b.encounterName} · ${difficultyOf(b.difficultyId)}`,
            }))}
          />
        </label>
        {canEdit && allOptions && (
          <Button
            size="xs"
            variant="ghost"
            onClick={() => setEditingList((v) => !v)}
          >
            {editingList ? 'Done' : 'Choose bosses'}
          </Button>
        )}
        {phaseInfo && !loading && (
          <span className="text-sm text-foreground">
            {reclear
              ? `${phaseInfo.counts.reclear} reclear pulls`
              : `${phaseInfo.counts.progression} progression pulls`}
            {onShowReclears &&
              (reclear
                ? phaseInfo.counts.progression > 0
                : phaseInfo.counts.reclear > 0) && (
                <>
                  {' · '}
                  <button
                    type="button"
                    className="underline underline-offset-2 hover:text-foreground-lighter"
                    onClick={onShowReclears}
                  >
                    {reclear
                      ? `${phaseInfo.counts.progression} progression pulls`
                      : `${phaseInfo.counts.reclear} reclear pulls after the first kill`}
                  </button>
                </>
              )}
          </span>
        )}
        {(filter.causes.length > 0 || filter.raiders.length > 0) && (
          <span className="ml-auto flex items-center gap-x-2 text-xs text-foreground">
            Left out:
            {filter.causes.length > 0 &&
              ` ${filter.causes.length} wipe ${filter.causes.length === 1 ? 'cause' : 'causes'} (${phaseInfo?.excludedPulls ?? 0} pulls)`}
            {filter.causes.length > 0 && filter.raiders.length > 0 && ' ·'}
            {filter.raiders.length > 0 &&
              ` ${filter.raiders.length} ${filter.raiders.length === 1 ? 'raider' : 'raiders'}`}
            <Button
              size="xs"
              variant="ghost"
              onClick={() => updateFilter(() => NO_FILTER)}
            >
              Include everything
            </Button>
          </span>
        )}
        {error && <ErrorState compact error={error} />}
      </div>

      {editingList && allOptions && shownList && (
        <div className="surface-card p-5 flex flex-col gap-y-1.5 max-w-[560px]">
          <p className="text-xs text-foreground m-0">
            Every Mythic boss is always listed. Tick the lower-difficulty bosses
            to list too.
          </p>
          {allOptions
            .filter((b) => !isMythic(b.difficultyId))
            .map((b) => {
              const key = bossKey(b.encounterId, b.difficultyId);
              return (
                <label
                  key={key}
                  className="flex items-center gap-x-2 text-sm cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={shownList.includes(key)}
                    onChange={() =>
                      saveList(
                        shownList.includes(key)
                          ? shownList.filter((k) => k !== key)
                          : [...shownList, key],
                      )
                    }
                    className="w-4 h-4 accent-[hsl(var(--brand))]"
                  />
                  {b.encounterName} · {difficultyOf(b.difficultyId)}
                </label>
              );
            })}
        </div>
      )}

      {!data && phaseInfo?.empty && !loading && (
        <EmptyState>
          {reclear
            ? 'No reclears yet: every pull on this boss so far is progression (up to and including the first kill).'
            : 'No progression pulls for this boss.'}
        </EmptyState>
      )}

      {data && (
        <AbilityScope
          encounterId={data.encounterId}
          difficultyId={data.difficultyId}
          spellIds={data.spellIds}
          canEdit={canEdit}
        >
          <div
            className={`flex flex-col gap-y-4 transition-opacity ${
              loading ? 'opacity-50' : ''
            }`}
          >
            <div className="flex flex-wrap gap-x-6 gap-y-2">
              <Stat label="Pulls" value={data.pulls} />
              <Stat label="Nights" value={data.nights.length} />
              {reclear ? (
                <Stat
                  label="Nights with a kill"
                  value={`${data.nights.filter((n) => n.kills > 0).length} of ${data.nights.length}`}
                />
              ) : (
                <Stat
                  label={data.firstKill ? 'First kill' : 'Best wipe'}
                  value={
                    data.firstKill
                      ? `Pull ${data.firstKill.pull} · ${shortNight(data.firstKill.night)}`
                      : bossPercent(Number.isFinite(bestWipe) ? bestWipe : null)
                  }
                />
              )}
              <Stat label="Kills" value={data.kills} />
              <Stat
                label="Time in combat"
                value={formatDurationLong(
                  data.nights.reduce((s, n) => s + n.combatSeconds, 0),
                )}
              />
              <Stat label="Wipes" value={wipes} />
            </div>

            <Panel
              title="Boss health by pull"
              aside={
                <>
                  {watchedGuilds.length > 0 && !asTable && compareMode && (
                    <SimpleSelect
                      className="h-8 text-xs"
                      value={compareKey}
                      onChange={setCompareKey}
                      aria-label="Compare with a watched guild"
                      options={[
                        { value: '', label: 'Compare with…' },
                        ...watchedGuilds.map((g) => ({
                          value: guildKey(g),
                          label: g.name,
                        })),
                      ]}
                    />
                  )}
                  <Button
                    size="xs"
                    variant="ghost"
                    className="gap-x-1"
                    onClick={() => setAsTable((v) => !v)}
                  >
                    {asTable ? <LineChart size={14} /> : <Table2 size={14} />}
                    {asTable ? 'Chart' : 'Table'}
                  </Button>
                </>
              }
            >
              {asTable ? (
                <div className="max-h-[300px] overflow-y-auto">
                  <table className="w-full text-sm">
                    <thead className="text-[13px] text-foreground border-b border-panel-line sticky top-0 bg-panel">
                      <tr>
                        <th className="px-2 py-1.5 text-left font-medium">
                          Pull
                        </th>
                        <th className="px-2 py-1.5 text-left font-medium">
                          Night
                        </th>
                        <th className="px-2 py-1.5 text-right font-medium">
                          Boss health
                        </th>
                        <th aria-label="Open" />
                      </tr>
                    </thead>
                    <tbody>
                      {data.series.map((p) => (
                        <tr key={p.id} className="border-b border-panel-line">
                          <td className="px-2 py-1 tabular-nums">{p.n}</td>
                          <td className="px-2 py-1">{nightLabel(p.night)}</td>
                          <td className="px-2 py-1 text-right tabular-nums">
                            {p.kill ? (
                              <span className="font-medium text-success">
                                Kill
                              </span>
                            ) : (
                              bossPercent(p.percent)
                            )}
                          </td>
                          <td className="px-2 py-1 text-right">
                            {p.source === 'wcl' ? (
                              <span
                                className="text-xs text-foreground"
                                title="Imported from Warcraft Logs: no app report to open"
                              >
                                WCL
                              </span>
                            ) : (
                              <button
                                type="button"
                                className="text-xs text-brand hover:underline"
                                onClick={() => onOpenPull(p.id)}
                              >
                                Open
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <>
                  <ProgressionChart
                    data={data}
                    onOpenPull={onOpenPull}
                    compare={compare}
                  />
                  {compareKey && !compare && (
                    <p className="text-xs text-foreground mt-1">
                      {compareGuild?.name ?? 'That guild'} has no logged Mythic
                      pulls on this boss.
                    </p>
                  )}
                </>
              )}
            </Panel>

            {compareMode && (
              <Panel title="Top guilds">
                {watcher ? (
                  <div className="flex flex-col gap-y-4">
                    {watchedGuilds.length > 0 && (
                      <WatcherTable
                        state={watcher}
                        encounterId={data.encounterId}
                        encounterName={data.encounterName}
                        home={{
                          pulls: data.pulls,
                          nights: data.nights.length,
                          kill: data.firstKill?.pull ?? null,
                          best:
                            bestWipe !== null && Number.isFinite(bestWipe)
                              ? bestWipe
                              : null,
                        }}
                      />
                    )}
                    <WatcherSettings
                      key={JSON.stringify(watcher.settings)}
                      state={watcher}
                      onChange={() => setWatcherTick((t) => t + 1)}
                    />
                  </div>
                ) : (
                  <p className="text-sm text-foreground">Loading…</p>
                )}
              </Panel>
            )}

            {!compareMode && (
              <>
                <Panel title="Night by night">
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="text-[13px] text-foreground border-b border-panel-line">
                        <tr>
                          <th className="px-2 py-1.5 text-left font-medium">
                            Night
                          </th>
                          <th className="px-2 py-1.5 text-right font-medium">
                            Pulls
                          </th>
                          <th className="px-2 py-1.5 text-right font-medium">
                            Kills
                          </th>
                          <th className="px-2 py-1.5 text-right font-medium">
                            Best
                          </th>
                          <th className="px-2 py-1.5 text-right font-medium">
                            Median wipe
                          </th>
                          <th className="px-2 py-1.5 text-right font-medium">
                            In combat
                          </th>
                          <th className="px-2 py-1.5 text-left font-medium">
                            Top cause
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {[...data.nights].reverse().map((n) => (
                          <tr
                            key={n.night}
                            className="border-b border-panel-line"
                          >
                            <td className="px-2 py-1 whitespace-nowrap">
                              {nightLabel(n.night)}
                            </td>
                            <td className="px-2 py-1 text-right tabular-nums">
                              {n.pulls}
                            </td>
                            <td
                              className={`px-2 py-1 text-right tabular-nums ${
                                n.kills
                                  ? 'font-medium text-success'
                                  : 'text-foreground'
                              }`}
                            >
                              {n.kills}
                            </td>
                            <td className="px-2 py-1 text-right tabular-nums">
                              {n.kills ? 'Kill' : bossPercent(n.bestPercent)}
                            </td>
                            <td className="px-2 py-1 text-right tabular-nums">
                              {bossPercent(n.medianPercent)}
                            </td>
                            <td className="px-2 py-1 text-right tabular-nums">
                              {formatDurationLong(n.combatSeconds)}
                            </td>
                            <td className="px-2 py-1 truncate max-w-[280px]">
                              {n.topCause ? (
                                <>
                                  <Ability name={n.topCause.name} /> (
                                  {n.topCause.count})
                                </>
                              ) : (
                                '–'
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Panel>

                <div className="grid items-start grid-cols-1 xl:grid-cols-2 gap-3">
                  <Panel title="Wipe causes over time">
                    <CauseTrend
                      data={data}
                      excluded={filter.causes}
                      options={phaseInfo?.causeOptions ?? []}
                      onToggle={toggleCause}
                    />
                  </Panel>
                  <Panel title="Early deaths by night">
                    <RaiderTrend
                      data={data}
                      leftOut={leftOut}
                      onToggle={toggleRaider}
                    />
                  </Panel>
                </div>

                <AvoidablePanel
                  key={`${data.encounterId}:${data.difficultyId}`}
                  rows={data.avoidable}
                  leftOut={leftOut}
                  specs={specsOf(data.raiders)}
                />

                {data.consumables !== undefined && (
                  <Panel title="Consumables & buffs">
                    <ConsumablesPanel
                      summary={data.consumables}
                      scope={`All nights · ${data.pulls} pulls`}
                      leftOut={leftOut}
                    />
                  </Panel>
                )}

                <Panel title="Raiders, all nights">
                  <RaiderTable raiders={data.raiders} leftOut={leftOut} />
                </Panel>
              </>
            )}
          </div>
        </AbilityScope>
      )}
    </div>
  );
};
