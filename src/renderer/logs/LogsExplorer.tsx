import Spinner from 'renderer/components/Spinner/Spinner';
import Progress, { GlideBar } from '../components/Progress/Progress';
import { TableSkeleton } from '../components/States/States';
import { local, PREF, PrefKey } from '../prefs';
import React from 'react';
import {
  Clock,
  Eye,
  EyeOff,
  List,
  Search,
  SlidersHorizontal,
  Table2,
  X,
} from 'lucide-react';
import Switch from '../components/Switch/Switch';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '../components/Popover/Popover';
import { UnderlineTabs } from '../components/PageHeader/PageHeader';
import { Segmented } from './Segmented';
import { CastTimeline, AuraView, WatchHint } from '../LogsTimeline';
import { compileExpression, Predicate } from './expression';
import {
  abilityNames,
  DEFAULT_FILTERS,
  enemyOptions,
  Filters,
  scan,
  withPrevented,
  lustBands,
  makeCtx,
  meterRows,
  preventedRows,
  raiders,
  viewSeconds,
} from './query';
import { PullMeta, PullStore } from './store';
import { usePullStores } from './load';
import MeterView, { Group, MeterKind, RATE } from './MeterView';
import AuraTables from './AuraTables';
import { CastView, CountView, ResourceView, SummaryView } from './OtherTables';
import EventsView, { EventTab } from './EventsView';
import QueriesView from './QueriesView';
import DeathsView from './DeathsView';
import AnalyzeView from './AnalyzeView';
import ExpressionInput, { vocabularyOf } from './ExpressionInput';
import { timelineOf } from './timeline';
import { ZoomContext } from './zoom';
import { CATEGORICAL, classColor } from './format';
import { compact, formatDurationRounded } from '../format';
import { AbilityPicker, EnemyPicker, ExcludeTargetsPicker } from './Pickers';
import { useAuraDrs, usePassiveTalents } from './talents';
import { loadSpellTexts } from './SpellIcon';
import { DAMAGE_REDUCTION } from '../../parsing/PullMeters';
import WclCompare from './WclCompare';
import { usePermissions } from '../usePermissions';
import { SimpleSelect } from '../components/Select/SimpleSelect';

/** Size of the selects in the toolbar (matches the filter box). */
const selectClass = 'h-9 text-xs';

// Cooldowns are counted from their auras, not as talents.
const isCooldown = (spellId: number) => Boolean(DAMAGE_REDUCTION[spellId]);

/** A filter expression: narrowing the data, or marking matches on charts. */
type Layer = {
  id: number;
  text: string;
  fn: Predicate;
  mode: 'filter' | 'mark';
  on: boolean;
  color: string;
};

/**
 * [RoomFortyRecorder] The Logs page's pull explorer, after Warcraft Logs:
 * Tables / Timelines / Events / Queries over one pull or several added up,
 * with tabs (Summary, Damage done, Damage taken, Healing (with mitigations),
 * Buffs, Debuffs, Deaths, Interrupts, Dispels, Resources, Casts) and filters
 * (friendlies/enemies, enemy, ability, pets, ignore after deaths, filter
 * expression, a slice of the fight).
 */

type Mode = 'tables' | 'timelines' | 'events' | 'queries';
/** Analyze (1.9.108) is a Tables-only tab. */
type Tab = EventTab | 'analyze';

const TABS: { key: Tab; label: string }[] = [
  { key: 'summary', label: 'Summary' },
  { key: 'damage', label: 'Damage done' },
  { key: 'taken', label: 'Damage taken' },
  { key: 'healing', label: 'Healing' },
  { key: 'buffs', label: 'Buffs' },
  { key: 'debuffs', label: 'Debuffs' },
  { key: 'deaths', label: 'Deaths' },
  { key: 'interrupts', label: 'Interrupts' },
  { key: 'dispels', label: 'Dispels' },
  { key: 'resources', label: 'Resources' },
  { key: 'casts', label: 'Casts' },
  { key: 'analyze', label: 'Analyze' },
];

const MODES: { key: Mode; label: string; icon: React.ReactNode }[] = [
  { key: 'tables', label: 'Tables', icon: <Table2 size={14} /> },
  { key: 'timelines', label: 'Timelines', icon: <Clock size={14} /> },
  { key: 'events', label: 'Events', icon: <List size={14} /> },
  { key: 'queries', label: 'Queries', icon: <Search size={14} /> },
];

const METER_TABS = new Set<Tab>(['damage', 'taken', 'healing', 'prevented']);

const remembered = <T extends string>(
  key: PrefKey,
  fallback: T,
  allowed: T[],
) => {
  const v = local.getString(key, '') as T;
  return v && allowed.includes(v) ? v : fallback;
};
const remember = (key: PrefKey, value: string) => {
  local.setString(key, value);
};

export type Watch = {
  can: boolean;
  /** False if there's no recording of that pull here. */
  open: (pull: PullMeta, name: string | null, seconds: number) => boolean;
};

/** Per raider rate, pull by pull (shown when several pulls are picked). */
const PullByPull = ({
  stores,
  filters,
  meter,
}: {
  stores: PullStore[];
  filters: Filters;
  meter: MeterKind;
}) => {
  const table = React.useMemo(() => {
    const byRaider = new Map<
      string,
      { name: string; specId: number; rates: (number | null)[] }
    >();
    stores.forEach((p, i) => {
      const ctx = makeCtx([p], { ...filters, range: null });
      const rows =
        meter === 'prevented' ? preventedRows(ctx) : meterRows(ctx, meter);
      const seconds = viewSeconds(ctx);
      rows.forEach((r) => {
        if (!r.player) return;
        const entry = byRaider.get(r.key) ?? {
          name: r.name,
          specId: r.specId,
          rates: stores.map(() => null),
        };
        entry.rates[i] = r.total / seconds;
        byRaider.set(r.key, entry);
      });
    });
    return [...byRaider.values()]
      .map((r) => {
        const values = r.rates.filter((v): v is number => v !== null);
        return {
          ...r,
          avg: values.reduce((n, v) => n + v, 0) / Math.max(1, values.length),
          best: Math.max(0, ...values),
        };
      })
      .sort((a, b) => b.avg - a.avg);
  }, [stores, filters, meter]);
  return (
    <section className="rounded-lg border border-panel-line bg-panel overflow-hidden">
      <h4 className="m-0 px-4 py-2.5 font-display text-[15px] font-bold text-foreground-lighter">
        Pull by pull ({RATE[meter]})
      </h4>
      <div className="overflow-x-auto p-2">
        <table className="text-sm border-separate border-spacing-[2px]">
          <thead className="text-xs text-foreground">
            <tr>
              <th className="px-2 py-1 text-left font-normal">Raider</th>
              {stores.map((p) => (
                <th
                  key={p.id}
                  className="px-2 py-1 text-right font-normal whitespace-nowrap"
                >
                  {p.label}
                </th>
              ))}
              <th className="px-2 py-1 text-right font-normal">Average</th>
              <th className="px-2 py-1 text-right font-normal">Best</th>
            </tr>
          </thead>
          <tbody>
            {table.map((r) => (
              <tr key={r.name}>
                <td
                  className="px-2 py-1 whitespace-nowrap font-semibold"
                  style={{ color: classColor(r.specId) }}
                >
                  {r.name}
                </td>
                {r.rates.map((rate, i) => (
                  <td
                    key={i}
                    className="px-2 py-1 text-right tabular-nums rounded-[3px] min-w-[64px]"
                    style={{
                      background:
                        rate && r.best
                          ? `hsl(var(--brand) / ${Math.max(0.04, (rate / r.best - 0.6) * 0.9)})`
                          : undefined,
                      color: rate
                        ? 'hsl(var(--foreground-lighter))'
                        : 'hsl(var(--foreground) / 0.4)',
                    }}
                  >
                    {rate ? compact(rate) : '–'}
                  </td>
                ))}
                <td className="px-2 py-1 text-right tabular-nums font-semibold text-foreground-lighter">
                  {compact(r.avg)}
                </td>
                <td className="px-2 py-1 text-right tabular-nums text-foreground">
                  {compact(r.best)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-foreground m-0 px-3 pb-2">
        Shading: each raider against their own best here (darker is closer).
      </p>
    </section>
  );
};

const LogsExplorer = ({
  metas,
  watch,
  fallback,
}: {
  metas: PullMeta[];
  watch: Watch | null;
  /** Shown for a single pull whose full log isn't here yet. */
  fallback: (missing: PullMeta[]) => React.ReactNode;
}) => {
  const load = usePullStores(metas);
  const [mode, setModeState] = React.useState<Mode>(() =>
    remembered(PREF.logsView, 'tables', [
      'tables',
      'timelines',
      'events',
      'queries',
    ]),
  );
  const [tab, setTabState] = React.useState<Tab>(() =>
    remembered<Tab>(
      PREF.logsTab,
      'damage',
      TABS.map((t) => t.key),
    ),
  );
  const [filters, setFilters] = React.useState<Filters>(DEFAULT_FILTERS);
  const [group, setGroup] = React.useState<Group>('source');
  const [who, setWho] = React.useState<string | null>(null);
  const [auraWho, setAuraWho] = React.useState<string | null>(null);
  const [exprText, setExprText] = React.useState('');
  // With a slice picked: show only it (zoomed in), or it within the fight.
  const [zoomed, setZoomedState] = React.useState(
    () => remembered<'in' | 'out'>(PREF.logsZoom, 'in', ['in', 'out']) === 'in',
  );
  const zoom = React.useMemo(
    () => ({
      zoomed,
      setZoomed: (z: boolean) => {
        setZoomedState(z);
        remember(PREF.logsZoom, z ? 'in' : 'out');
      },
    }),
    [zoomed],
  );
  const [layers, setLayers] = React.useState<Layer[]>([]);
  const [layerMode, setLayerMode] = React.useState<'filter' | 'mark'>('filter');
  // Healing: count damage prevented as healing (and passive reductions).
  const [prevented, setPrevented] = React.useState(false);
  const [passive, setPassive] = React.useState(true);
  const [exprError, setExprError] = React.useState('');
  const [timelinePull, setTimelinePull] = React.useState(0);
  const [notice, setNotice] = React.useState('');

  const setMode = (m: Mode) => {
    setModeState(m);
    remember(PREF.logsView, m);
  };
  const setTab = (t: Tab) => {
    setTabState(t);
    setWho(null);
    remember(PREF.logsTab, t);
  };
  const patch = (p: Partial<Filters>) => setFilters((f) => ({ ...f, ...p }));

  // New pulls: start over on the whole fight.
  const key = metas.map((m) => m.id).join(',');
  const [shownKey, setShownKey] = React.useState(key);
  if (shownKey !== key) {
    setShownKey(key);
    setFilters((f) => ({ ...f, range: null, enemy: null, abilities: [] }));
    setWho(null);
    setAuraWho(null);
    setTimelinePull(0);
    setNotice('');
  }

  const ready =
    load.stores.length > 0 &&
    load.stores.map((s) => s.id).join(',') ===
      metas
        .filter((m) => !load.errors[m.id])
        .map((m) => m.id)
        .join(',');
  const loaded = load.stores;
  const stores = React.useMemo(() => (ready ? loaded : []), [ready, loaded]);
  // Filter layers that are on, all of them must match.
  const layerExpr = React.useMemo<Predicate | null>(() => {
    const fns = layers
      .filter((l) => l.on && l.mode === 'filter')
      .map((l) => l.fn);
    if (!fns.length) return null;
    return (p, i) => fns.every((fn) => fn(p, i));
  }, [layers]);
  // Healing exclusions only count where they can be seen and changed.
  const healTab = tab === 'healing' || tab === 'prevented';
  const friendlySide = filters.side === 'friendly';
  const ctx = React.useMemo(
    () =>
      makeCtx(stores, {
        ...filters,
        healExclude: healTab && friendlySide ? filters.healExclude : [],
        expr: layerExpr,
      }),
    [stores, filters, layerExpr, healTab, friendlySide],
  );
  // Mitigations are the raid's: under Enemies the Healing tab is only what
  // enemies healed and shielded.
  const mitigations = prevented && friendlySide;

  // Raiders' passive reduction talents, when passives are counted.
  const talentDrs = usePassiveTalents(
    stores,
    mitigations && passive,
    isCooldown,
  );
  // Buffs that cut damage taken (Elemental Resistance...), from their text.
  const auraDrs = useAuraDrs(stores, mitigations, isCooldown, loadSpellTexts);

  const meter: MeterKind | null = METER_TABS.has(tab)
    ? (tab as MeterKind)
    : null;
  const rows = React.useMemo(() => {
    if (!stores.length || !meter || mode !== 'tables') return [];
    if (meter === 'prevented')
      return preventedRows(ctx, {
        passive,
        talents: talentDrs,
        auras: auraDrs,
      });
    if (meter === 'healing' && mitigations)
      return withPrevented(
        meterRows(ctx, 'healing'),
        preventedRows(ctx, { passive, talents: talentDrs, auras: auraDrs }),
      );
    return meterRows(ctx, meter);
  }, [
    ctx,
    meter,
    stores.length,
    mode,
    mitigations,
    passive,
    talentDrs,
    auraDrs,
  ]);
  const enemies = React.useMemo(() => enemyOptions(stores), [stores]);
  // Abilities to pick from: this tab's, whatever is picked now.
  const abilityRows = React.useMemo(() => {
    if (!filters.abilities.length) return rows;
    if (!stores.length || !meter || meter === 'prevented') return rows;
    return meterRows(
      { ...ctx, filters: { ...ctx.filters, abilities: [] } },
      meter,
    );
  }, [rows, ctx, meter, stores.length, filters.abilities.length]);
  const roster = React.useMemo(
    () => (stores.length ? raiders(makeCtx(stores, DEFAULT_FILTERS)) : []),
    [stores],
  );
  const permissions = usePermissions();
  const abilities = React.useMemo(
    () => abilityNames(abilityRows),
    [abilityRows],
  );
  const vocab = React.useMemo(() => vocabularyOf(stores), [stores]);
  const bands = React.useMemo(
    () => (stores.length ? lustBands(makeCtx(stores, DEFAULT_FILTERS)) : []),
    [stores],
  );
  const markers = React.useMemo(() => {
    const out: { t: number; label: string; color?: string }[] = stores.flatMap(
      (p, pi) =>
        p.deaths.map((d) => ({
          t: ctx.offsets[pi] + d.t,
          label: `${p.units[d.unit].name} died${d.spell >= 0 ? ` (${p.spells[d.spell]?.name})` : ''}`,
        })),
    );
    // Marker layers: a line at each match (at most one per half second).
    const all = makeCtx(stores, DEFAULT_FILTERS);
    layers
      .filter((l) => l.on && l.mode === 'mark')
      .forEach((l) => {
        let last = -1;
        let count = 0;
        scan(all, (p, i, at) => {
          if (count >= 1500 || at - last < 0.5 || !l.fn(p, i)) return;
          last = at;
          count += 1;
          out.push({ t: at, label: l.text, color: l.color });
        });
      });
    return out;
  }, [stores, ctx.offsets, layers]);
  const boundaries = React.useMemo(
    () =>
      stores.length > 1
        ? stores.map((p, i) => ({ t: ctx.offsets[i], label: p.label }))
        : [],
    [stores, ctx.offsets],
  );

  const onWatch = React.useMemo(() => {
    if (!watch?.can || !stores.length) return undefined;
    return (t: number, name: string | null) => {
      let pi = 0;
      while (pi + 1 < stores.length && ctx.offsets[pi + 1] <= t) pi += 1;
      const seconds = t - ctx.offsets[pi];
      setNotice(
        watch.open(stores[pi], name, seconds)
          ? ''
          : `No recording of ${stores[pi].label}${name ? ` from ${name}` : ''} here.`,
      );
    };
  }, [watch, stores, ctx.offsets]);

  /* ---------- Loading and missing logs ---------- */

  const missing = metas.filter((m) => load.errors[m.id]);
  if (!ready) {
    if (!load.loading && missing.length === metas.length)
      return <>{fallback(missing)}</>;
    return (
      <div data-state="loading" className="flex flex-col gap-y-2 max-w-[520px]">
        <Spinner size={14} label="Reading the combat log…" />
        {metas.map((m) => {
          const f = load.progress[m.id];
          const failed = Boolean(load.errors[m.id]);
          return (
            <div
              key={m.id}
              className="grid grid-cols-[70px_minmax(0,1fr)_96px] items-center gap-x-3 text-xs"
            >
              <span className="truncate text-foreground-lighter">
                {m.label}
              </span>
              {failed ? (
                <span />
              ) : f === undefined ? (
                <GlideBar label={`${m.label}: waiting`} />
              ) : (
                <Progress
                  value={Math.round(f * 100)}
                  sheen
                  aria-label={m.label}
                />
              )}
              {failed ? (
                <span className="ml-auto whitespace-nowrap rounded-full border border-error-border bg-error/15 px-2 py-0.5 text-[11px] font-semibold text-error-text">
                  Not available
                </span>
              ) : (
                <span className="num text-right text-foreground">
                  {f === undefined ? 'Waiting' : `${Math.round(f * 100)}%`}
                </span>
              )}
            </div>
          );
        })}
        <TableSkeleton rows={4} className="mt-2 opacity-60" />
      </div>
    );
  }

  /* ---------- Controls ---------- */

  const field =
    'bg-panel text-foreground-lighter rounded-lg px-2.5 h-9 text-xs border border-panel-line';
  // Enter adds the expression as a layer (a filter or chart markers).
  const addLayer = (text: string) => {
    if (!text.trim()) {
      setExprError('');
      return;
    }
    try {
      const fn = compileExpression(text);
      if (!fn) return;
      setExprError('');
      setLayers((list) => [
        ...list,
        {
          id: Date.now(),
          text: text.trim(),
          fn,
          mode: layerMode,
          on: true,
          color: CATEGORICAL[(list.length + 2) % CATEGORICAL.length],
        },
      ]);
      setExprText('');
    } catch (error) {
      setExprError((error as Error).message);
    }
  };
  const editLayer = (id: number, change: Partial<Layer>) =>
    setLayers((list) =>
      list.map((l) => (l.id === id ? { ...l, ...change } : l)),
    );
  const sideSwitch = (
    <Segmented
      label="Friendlies or enemies"
      value={filters.side}
      onChange={(side) => {
        patch({ side, enemy: null });
        setWho(null);
      }}
      items={[
        { key: 'friendly', label: 'Friendlies' },
        { key: 'enemy', label: 'Enemies' },
      ]}
    />
  );

  // Analyze works on its own (the whole pull, one raider).
  const showFilters =
    (mode === 'tables' && tab !== 'analyze') || mode === 'events';
  const multi = stores.length > 1;
  // A meter chart says "click a moment to watch it" itself.
  const showWatchHint =
    Boolean(watch) && !(mode === 'tables' && meter && watch?.can);
  const fightSeconds = viewSeconds(ctx);
  // Rarely used filters live in "More filters"; the button counts those not
  // at their default so a hidden filter is never a surprise.
  const showPets = meter === 'damage' || meter === 'healing' || tab === 'casts';
  const moreCount =
    (showPets && filters.pets ? 1 : 0) +
    (filters.deathCutoff !== 0 ? 1 : 0) +
    (layerMode !== 'filter' ? 1 : 0);

  return (
    <ZoomContext.Provider value={zoom}>
      <div className="flex flex-col gap-y-3 min-w-0">
        {missing.length > 0 && (
          <p className="text-xs text-yellow-400 m-0 flex items-center gap-x-3">
            <span>
              Left out (full log not sent yet, or it couldn&apos;t be loaded):{' '}
              {missing.map((m) => m.label).join(', ')}.
            </span>
            <button
              type="button"
              className="text-brand hover:underline"
              onClick={load.retry}
              title={missing
                .map((m) => `${m.label}: ${load.errors[m.id]}`)
                .join('\n')}
            >
              Try again
            </button>
          </p>
        )}
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1 border-b border-panel-line">
          {mode !== 'queries' && mode !== 'timelines' ? (
            <UnderlineTabs<Tab>
              label="Log tables"
              size="sm"
              className="min-w-[300px] flex-1"
              value={tab}
              onChange={setTab}
              items={TABS.filter(
                (t) => mode === 'tables' || t.key !== 'analyze',
              ).map((t) => ({ key: t.key, label: t.label }))}
            />
          ) : (
            <span />
          )}
          <div className="mb-1">
            <Segmented<Mode>
              label="Log view"
              value={mode}
              onChange={setMode}
              items={MODES.map((m) => ({
                key: m.key,
                label: (
                  <>
                    {m.icon}
                    {m.label}
                  </>
                ),
              }))}
            />
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {sideSwitch}
          {showFilters && (
            <>
              <EnemyPicker
                value={filters.enemy}
                options={enemies}
                onChange={(enemy) => patch({ enemy })}
              />
              {meter && (
                <AbilityPicker
                  value={filters.abilities}
                  options={abilities}
                  onChange={(ids) => patch({ abilities: ids })}
                />
              )}
              {(meter === 'healing' || meter === 'prevented') &&
                filters.side === 'friendly' && (
                  <ExcludeTargetsPicker
                    value={filters.healExclude}
                    options={roster.map((r) => ({
                      guid: r.guid,
                      name: r.name,
                      color: classColor(r.specId),
                    }))}
                    onChange={(healExclude) => patch({ healExclude })}
                  />
                )}
              {(tab === 'buffs' || tab === 'debuffs') &&
                filters.side === 'friendly' && (
                  <SimpleSelect
                    className={selectClass}
                    value={auraWho ?? ''}
                    onChange={(v) => setAuraWho(v || null)}
                    aria-label="Raider"
                    options={[
                      { value: '', label: 'All raiders' },
                      ...roster.map((r) => ({
                        value: String(r.guid),
                        label: r.name,
                      })),
                    ]}
                  />
                )}
              {meter && meter !== 'prevented' && (
                <SimpleSelect
                  className={selectClass}
                  value={group}
                  onChange={(v) => setGroup(v as Group)}
                  aria-label="Group by"
                  options={[
                    {
                      value: 'source',
                      label: meter === 'taken' ? 'By raider' : 'Done by source',
                    },
                    {
                      value: 'enemy',
                      label:
                        meter === 'taken'
                          ? 'By enemy'
                          : meter === 'healing'
                            ? 'Done to target'
                            : 'Done to enemy',
                    },
                    {
                      value: 'ability',
                      label:
                        meter === 'taken' ? 'By ability' : 'Done by ability',
                    },
                  ]}
                />
              )}
              {meter === 'healing' && friendlySide && (
                <label
                  className="flex items-center gap-x-1.5 text-xs text-foreground"
                  title="Count damage kept off raiders by damage-reduction cooldowns as healing, for whoever cast them"
                >
                  <Switch
                    checked={prevented}
                    onCheckedChange={(v: boolean) => {
                      setPrevented(v);
                      if (v) setPassive(true);
                    }}
                  />
                  Mitigations
                </label>
              )}
              {meter === 'healing' && mitigations && (
                <label
                  className="flex items-center gap-x-1.5 text-xs text-foreground"
                  title="Also count what talents (Elemental Warding and the like) and versatility took off damage taken, for the raider who has them"
                >
                  <Switch
                    checked={passive}
                    onCheckedChange={(v: boolean) => setPassive(v)}
                  />
                  + passives
                </label>
              )}
              {meter === 'healing' &&
                mitigations &&
                (!auraDrs || (passive && !talentDrs)) && (
                  <Spinner
                    size={14}
                    label="Looking up buffs and talents…"
                    className="text-xs"
                  />
                )}
              <ExpressionInput
                value={exprText}
                onChange={setExprText}
                onApply={addLayer}
                applyOnBlur={false}
                vocab={vocab}
                searchIcon
                label="Filter expression"
                placeholder='Filter, e.g. ability.name ~ "breath"'
                wrapperClassName="min-w-[180px]"
                className={`${field} w-full flex-1 pl-8 font-mono`}
              />
              <Popover>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    aria-label={
                      moreCount
                        ? `More filters, ${moreCount} changed`
                        : 'More filters'
                    }
                    className="inline-flex h-9 shrink-0 items-center gap-x-1.5 rounded-lg border border-panel-line bg-panel-raised px-3 text-[13px] text-foreground-lighter shadow-control transition-colors hover:border-foreground/30 hover:bg-card"
                  >
                    <SlidersHorizontal size={14} />
                    More filters
                    {moreCount > 0 && (
                      <span className="rounded-full bg-brand px-1.5 text-[11px] font-semibold leading-4 text-primary-foreground">
                        {moreCount}
                      </span>
                    )}
                  </button>
                </PopoverTrigger>
                <PopoverContent
                  align="end"
                  className="w-[300px] border-panel-line text-foreground-lighter flex flex-col gap-y-3 text-xs"
                >
                  {showPets && (
                    <label className="flex items-center justify-between gap-x-3">
                      <span>Include pets</span>
                      <Switch
                        checked={filters.pets}
                        onCheckedChange={(v: boolean) => patch({ pets: v })}
                        aria-label="Pets"
                      />
                    </label>
                  )}
                  <label className="flex flex-col gap-y-1">
                    <span className="text-foreground">
                      Ignore events after player deaths
                    </span>
                    <SimpleSelect
                      className={selectClass}
                      value={String(filters.deathCutoff)}
                      onChange={(v) => patch({ deathCutoff: Number(v) })}
                      aria-label="Ignore events after player deaths"
                      options={[
                        { value: '0', label: 'Count every event' },
                        ...[1, 2, 3, 4, 5, 10].map((n) => ({
                          value: String(n),
                          label: `Ignore events after death ${n}`,
                        })),
                      ]}
                    />
                  </label>
                  <label
                    className="flex flex-col gap-y-1"
                    title="Enter adds the expression as a filter on the data, or as markers on the charts"
                  >
                    <span className="text-foreground">Add expressions as</span>
                    <SimpleSelect
                      className={selectClass}
                      value={layerMode}
                      onChange={(v) => setLayerMode(v as 'filter' | 'mark')}
                      aria-label="Add expressions as"
                      options={[
                        { value: 'filter', label: 'Add as filter' },
                        { value: 'mark', label: 'Add as marker' },
                      ]}
                    />
                  </label>
                </PopoverContent>
              </Popover>
            </>
          )}
        </div>
        {showFilters && layers.length > 0 && (
          <div className="flex items-center gap-1.5 flex-wrap text-xs">
            {layers.map((l) => (
              <span
                key={l.id}
                className={`inline-flex items-center gap-x-1.5 rounded-md border px-1.5 py-0.5 ${
                  l.on
                    ? 'border-panel-line bg-panel'
                    : 'border-panel-line/50 opacity-50'
                }`}
              >
                <button
                  type="button"
                  onClick={() =>
                    editLayer(l.id, {
                      mode: l.mode === 'filter' ? 'mark' : 'filter',
                    })
                  }
                  title="Switch between filtering the data and marking the charts"
                  className="rounded px-1.5 text-[10px] font-semibold border text-foreground-lighter"
                  style={{
                    background:
                      l.mode === 'mark'
                        ? `color-mix(in srgb, ${l.color} 22%, transparent)`
                        : 'hsl(var(--brand) / 0.15)',
                    borderColor:
                      l.mode === 'mark' ? l.color : 'hsl(var(--brand) / 0.45)',
                  }}
                >
                  {l.mode === 'filter' ? 'Filter' : 'Marker'}
                </button>
                <span
                  className="font-mono text-foreground-lighter max-w-[360px] truncate"
                  title={l.text}
                >
                  {l.text}
                </span>
                <button
                  type="button"
                  aria-label={l.on ? 'Turn off' : 'Turn on'}
                  title={l.on ? 'Turn off' : 'Turn on'}
                  onClick={() => editLayer(l.id, { on: !l.on })}
                  className="text-foreground hover:text-foreground-lighter"
                >
                  {l.on ? <Eye size={13} /> : <EyeOff size={13} />}
                </button>
                <button
                  type="button"
                  aria-label="Remove"
                  title="Remove"
                  onClick={() =>
                    setLayers((list) => list.filter((x) => x.id !== l.id))
                  }
                  className="text-foreground hover:text-error-text"
                >
                  <X size={13} />
                </button>
              </span>
            ))}
            {layers.length > 1 && (
              <button
                type="button"
                className="text-brand hover:underline"
                onClick={() => setLayers([])}
              >
                Clear all
              </button>
            )}
          </div>
        )}
        {exprError && showFilters && (
          <p className="text-xs text-error-text m-0">{exprError}</p>
        )}

        {(!(mode === 'tables' && meter) ||
          filters.range ||
          showWatchHint ||
          notice) && (
          <div className="flex items-center gap-x-3 flex-wrap text-xs text-foreground">
            {!(mode === 'tables' && meter) && (
              <span>
                {multi ? `${stores.length} pulls added up` : stores[0].label} ·{' '}
                {formatDurationRounded(fightSeconds)}
              </span>
            )}
            {filters.range && (
              <span>
                Slice {formatDurationRounded(filters.range[0])}–
                {formatDurationRounded(filters.range[1])}
              </span>
            )}
            {filters.range && (
              <button
                type="button"
                className="text-brand hover:underline"
                onClick={() => patch({ range: null })}
              >
                Whole fight
              </button>
            )}
            {filters.range && mode === 'tables' && (
              <button
                type="button"
                className="text-brand hover:underline"
                onClick={() => zoom.setZoomed(!zoomed)}
              >
                {zoomed ? 'Zoom out (see the slice in the fight)' : 'Zoom in'}
              </button>
            )}
            {showWatchHint && watch && <WatchHint can={watch.can} />}
            {notice && <span className="text-yellow-400">{notice}</span>}
          </div>
        )}

        {mode === 'tables' && permissions?.owner && !permissions.viewAs && (
          <WclCompare
            ctx={ctx}
            metas={metas}
            tab={tab}
            rows={rows}
            who={tab === 'buffs' || tab === 'debuffs' ? null : who}
            auraWho={filters.side === 'friendly' ? auraWho : null}
            whoName={
              (tab === 'buffs' || tab === 'debuffs'
                ? roster.find((r) => r.guid === auraWho)?.name
                : roster.find((r) => r.guid === who)?.name) ?? null
            }
          />
        )}

        {mode === 'tables' && (
          <>
            {tab === 'summary' && <SummaryView ctx={ctx} onWatch={onWatch} />}
            {meter && (
              <MeterView
                ctx={ctx}
                meter={meter}
                rows={rows}
                group={meter === 'prevented' ? 'source' : group}
                onEnemy={(npcId, name) => {
                  patch({ enemy: { kind: 'npc', npcId, name } });
                  setGroup('source');
                }}
                who={who}
                setWho={setWho}
                chartInfo={`${
                  multi ? `${stores.length} pulls added up` : stores[0].label
                } · ${formatDurationRounded(fightSeconds)}`}
                extras={{
                  range: filters.range,
                  setRange: (r) => patch({ range: r }),
                  onPick: onWatch,
                  markers,
                  bands,
                  boundaries,
                }}
              />
            )}
            {(tab === 'buffs' || tab === 'debuffs') && (
              <AuraTables
                ctx={ctx}
                debuffs={tab === 'debuffs'}
                who={filters.side === 'friendly' ? auraWho : null}
                bands={bands}
                boundaries={boundaries}
                range={filters.range}
                setRange={(r) => patch({ range: r })}
                onPick={onWatch ? (t) => onWatch(t, null) : undefined}
                setWho={setAuraWho}
              />
            )}
            {tab === 'deaths' && <DeathsView ctx={ctx} onWatch={onWatch} />}
            {tab === 'analyze' && <AnalyzeView ctx={ctx} onWatch={onWatch} />}
            {tab === 'interrupts' && <CountView ctx={ctx} kind="interrupt" />}
            {tab === 'dispels' && <CountView ctx={ctx} kind="dispel" />}
            {tab === 'resources' && (
              <ResourceView
                ctx={ctx}
                who={who}
                setWho={setWho}
                extras={{
                  range: filters.range,
                  setRange: (r) => patch({ range: r }),
                  onPick: onWatch,
                  bands,
                  boundaries,
                }}
              />
            )}
            {tab === 'casts' && (
              <CastView
                ctx={ctx}
                who={who}
                setWho={setWho}
                onWatch={onWatch}
                extras={{
                  setRange: (r) => patch({ range: r }),
                  bands,
                  boundaries,
                }}
              />
            )}
            {multi && meter && (
              <PullByPull stores={stores} filters={filters} meter={meter} />
            )}
          </>
        )}

        {mode === 'events' && (
          <EventsView
            ctx={ctx}
            tab={tab === 'analyze' ? 'summary' : tab}
            who={who}
            onWatch={onWatch}
          />
        )}

        {mode === 'queries' && (
          <QueriesView ctx={ctx} vocab={vocab} onWatch={onWatch} />
        )}

        {mode === 'timelines' && (
          <TimelineMode
            stores={stores}
            index={Math.min(timelinePull, stores.length - 1)}
            setIndex={setTimelinePull}
            onWatch={(pi, name, seconds) => {
              if (watch?.can && !watch.open(stores[pi], name, seconds))
                setNotice(`No recording of ${stores[pi].label} here.`);
            }}
          />
        )}
      </div>
    </ZoomContext.Provider>
  );
};

const TimelineMode = ({
  stores,
  index,
  setIndex,
  onWatch,
}: {
  stores: PullStore[];
  index: number;
  setIndex: (i: number) => void;
  onWatch: (pi: number, name: string | null, seconds: number) => void;
}) => {
  const [view, setView] = React.useState<'casts' | 'buffs'>('casts');
  const data = React.useMemo(() => timelineOf(stores[index]), [stores, index]);
  const watchAt = (name: string | null, t: number) => onWatch(index, name, t);
  return (
    <div className="flex flex-col gap-y-3">
      <div className="flex items-center gap-x-3 flex-wrap">
        {stores.length > 1 && (
          <SimpleSelect
            className={selectClass}
            value={String(index)}
            onChange={(v) => setIndex(Number(v))}
            aria-label="Pull"
            options={stores.map((p, i) => ({
              key: p.id,
              value: String(i),
              label: p.label,
            }))}
          />
        )}
        <Segmented<'casts' | 'buffs'>
          label="Timeline"
          value={view}
          onChange={setView}
          items={[
            { key: 'casts', label: 'Cooldowns' },
            { key: 'buffs', label: 'Buffs & debuffs' },
          ]}
        />
      </div>
      {view === 'casts' ? (
        <CastTimeline data={data} range={null} onWatch={watchAt} />
      ) : (
        <AuraView data={data} range={null} onWatch={watchAt} />
      )}
    </div>
  );
};

export default LogsExplorer;
