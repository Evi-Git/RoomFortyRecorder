import { FOCUS_RING_INSET, focusFromPointer } from '../a11y';
import React from 'react';
import { ArrowLeft, ChevronDown, ChevronRight } from 'lucide-react';
import {
  abilitySeries,
  abilitySplit,
  AbilityGroup,
  AbilityRow,
  byAbility,
  byTarget,
  groupAbilities,
  Ctx,
  emptyMeterText,
  Meter,
  MeterRow,
  meterRows,
  preventedRows,
  viewSeconds,
} from './query';
import { EmptyState } from '../components/States/States';

/** The same view over the whole fight: charts show it all, with the slice highlighted. */
const wholeFight = (ctx: Ctx): Ctx =>
  ctx.filters.range
    ? { ...ctx, filters: { ...ctx.filters, range: null } }
    : ctx;
import TimeChart, { ChartSeries } from './TimeChart';
import FloatingCard, { Anchor, anchorOf } from './Floating';
import SpellIcon, { useSpellLabels } from './SpellIcon';
import { sortRows, SortState, SortTh, useSort } from './sort';
import {
  CATEGORICAL,
  ENEMY_COLOR,
  OTHER_COLOR,
  classColor,
  specLabel,
} from './format';
import { compact, grouped, pct } from '../format';

/**
 * [RoomFortyRecorder] Logs page tables for damage done, damage taken,
 * healing and damage prevented: everyone (by source or by ability), and a
 * raider's abilities when you click their name.
 */

export type MeterKind = Meter | 'prevented';

export const RATE: Record<MeterKind, string> = {
  damage: 'DPS',
  healing: 'HPS',
  taken: 'DTPS',
  prevented: 'PPS',
};

export type ChartExtras = {
  range: [number, number] | null;
  setRange: (r: [number, number] | null) => void;
  onPick?: (seconds: number, name: string | null) => void;
  markers: { t: number; label: string }[];
  bands: [number, number][];
  boundaries: { t: number; label: string }[];
};

const rowColor = (r: { specId: number; player: boolean; pet: boolean }) =>
  r.player || r.pet ? classColor(r.specId) : ENEMY_COLOR;

// The header sticks to the top of its scroll container (see `TABLE_BOX`).
const th =
  'sticky top-0 z-10 h-9 bg-panel px-2 text-[13px] font-normal whitespace-nowrap';
const td = 'px-2 py-1 tabular-nums whitespace-nowrap';
/** The scroll container of a table: its header row stays in view. */
const TABLE_BOX =
  'overflow-auto max-h-[70vh] rounded-lg border border-panel-line bg-panel';
/** The Total row stays in view at the bottom of a scrolled table. */
const tdFoot = `${td} sticky bottom-0 z-10 border-t border-panel-line bg-panel`;
const TITLE: Record<MeterKind, string> = {
  damage: 'Damage per second',
  healing: 'Healing per second',
  taken: 'Damage taken per second',
  prevented: 'Damage prevented per second',
};

type Look = 'solid' | 'faint' | 'striped' | 'ghost';
type Part = { value: number; look: Look; label: string };

/** How each kind of amount is drawn (also used for the key). */
const partStyle = (look: Look, color: string): React.CSSProperties => {
  if (look === 'striped')
    return {
      background: `repeating-linear-gradient(135deg, ${color} 0 3px, transparent 3px 6px)`,
      boxShadow: `inset 0 0 0 1px ${color}`,
      opacity: 0.9,
    };
  return {
    background: color,
    opacity: look === 'solid' ? 0.9 : look === 'faint' ? 0.5 : 0.22,
  };
};

/**
 * An amount bar made of parts: solid (healing, damage), faint (shields,
 * pets), striped (damage prevented) and ghost (overheal, mitigated).
 */
const AmountBar = ({
  parts,
  max,
  color,
  share,
  label,
}: {
  parts: Part[];
  max: number;
  color: string;
  share: string;
  /** The number shown. */
  label: number;
}) => (
  <span className="flex items-center gap-x-2 min-w-[220px]">
    <span className="w-[52px] text-right text-xs text-foreground shrink-0">
      {share}
    </span>
    <span className="flex-1 flex items-center h-3.5">
      {parts
        .filter((part) => part.value > 0)
        .map((part, i, list) => (
          <span
            key={part.label}
            className={`h-full ${i === 0 ? 'rounded-l-[3px]' : ''} ${i === list.length - 1 ? 'rounded-r-[3px]' : ''}`}
            title={`${part.label}: ${compact(part.value)}`}
            style={{
              width: `${(part.value / Math.max(1, max)) * 100}%`,
              minWidth: 2,
              ...partStyle(part.look, color),
            }}
          />
        ))}
    </span>
    <span className="w-[64px] text-right text-xs text-foreground-lighter shrink-0">
      {compact(label)}
    </span>
  </span>
);

/** The key to a bar's looks, for Healing. */
const BarKey = ({ prevented }: { prevented: boolean }) => (
  <span className="inline-flex items-center gap-x-3 text-[11px] text-foreground">
    {(
      [
        ['solid', 'Healing'],
        ['faint', 'Shields'],
        ...(prevented ? [['striped', 'Mitigations']] : []),
        ['ghost', 'Overheal'],
      ] as [Look, string][]
    ).map(([look, label]) => (
      <span key={look} className="inline-flex items-center gap-x-1">
        <span
          className="inline-block w-4 h-2.5 rounded-[2px]"
          style={partStyle(look, 'hsl(var(--foreground-lighter))')}
        />
        {label}
      </span>
    ))}
  </span>
);

// Line styles for raiders sharing a class colour: solid, dashed, dotted...
const DASHES: (string | undefined)[] = [
  undefined,
  '7 4',
  '2 3',
  '10 3 2 3',
  '4 2',
];

const LineSwatch = ({ color, dash }: { color: string; dash?: string }) => (
  <svg width="18" height="6" aria-hidden="true">
    <line
      x1="0"
      x2="18"
      y1="3"
      y2="3"
      stroke={color}
      strokeWidth="2"
      strokeDasharray={dash}
    />
  </svg>
);

/** Hover card for an ability: who it came from and who it hit. */
const SplitCard = ({
  ctx,
  meter,
  rowKey,
  ability,
  spellIds,
}: {
  ctx: Ctx;
  meter: MeterKind;
  rowKey: string;
  ability: AbilityRow;
  /** Every spell in the row (a group's parts). */
  spellIds: number[];
}) => {
  const idsKey = spellIds.join(',');
  const split = React.useMemo(() => {
    // Damage prevented is worked out, not logged: it carries its own split.
    if (ability.split) {
      const sorted = (m: Map<string, number>) =>
        [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
      return {
        sources: sorted(ability.split.sources),
        targets: sorted(ability.split.targets),
      };
    }
    if (meter === 'prevented') return { sources: [], targets: [] };
    return abilitySplit(ctx, meter, rowKey, idsKey.split(',').map(Number));
  }, [ctx, meter, rowKey, ability, idsKey]);
  const part = (title: string, list: [string, number][]) => {
    const total = list.reduce((n, [, v]) => n + v, 0);
    return (
      <table className="w-full text-xs">
        <thead>
          <tr className="text-foreground border-b border-card">
            <th className="text-left font-normal py-0.5">{title}</th>
            <th className="text-right font-normal py-0.5" colSpan={2}>
              Amount
            </th>
          </tr>
        </thead>
        <tbody>
          {list.map(([name, v]) => (
            <tr key={name}>
              <td className="py-0.5 pr-3 text-foreground-lighter">{name}</td>
              <td className="py-0.5 pr-2 text-right tabular-nums text-foreground">
                {pct(v, total)}
              </td>
              <td className="py-0.5 text-right tabular-nums text-foreground-lighter">
                {compact(v)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  };
  return (
    <div className="flex flex-col gap-y-2 w-[260px]">
      {part(meter === 'taken' ? 'Source' : 'Source', split.sources)}
      {part('Target', split.targets)}
    </div>
  );
};

/** A chart card's title, what it shows, and how to use it. */
const ChartHead = ({
  meter,
  info,
  canWatch,
}: {
  meter: MeterKind;
  info?: string;
  canWatch: boolean;
}) => (
  <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
    <h3 className="m-0 flex flex-wrap items-baseline gap-x-3 font-display text-[17px] font-bold text-foreground-lighter">
      {TITLE[meter]}
      {info && (
        <span className="font-sans text-xs font-normal text-foreground">
          {info}
        </span>
      )}
    </h3>
    <span className="text-xs text-foreground">
      {canWatch ? 'Drag to zoom · click a moment to watch it' : 'Drag to zoom'}
    </span>
  </div>
);

/** A raider's (or enemy's) abilities. */
const Drill = ({
  ctx,
  meter,
  row,
  rows,
  extras,
  onBack,
  chartInfo,
}: {
  ctx: Ctx;
  meter: MeterKind;
  row: MeterRow;
  rows: MeterRow[];
  extras: ChartExtras;
  onBack: () => void;
  chartInfo?: string;
}) => {
  const seconds = viewSeconds(ctx);
  const [hover, setHover] = React.useState<{
    ability: AbilityRow;
    spellIds: number[];
    anchor: Anchor;
  } | null>(null);
  // A scrolled page leaves the card behind: drop it.
  React.useEffect(() => {
    if (!hover) return undefined;
    const drop = () => setHover(null);
    window.addEventListener('scroll', drop, true);
    return () => window.removeEventListener('scroll', drop, true);
  }, [hover]);
  const [sort, onSort] = useSort('total');
  const columns: Record<string, (a: AbilityRow) => number | string> = {
    name: (a) => a.name,
    total: (a) => a.total,
    rate: (a) => a.total,
    casts: (a) => a.casts,
    avgCast: (a) => (a.casts ? a.total / a.casts : 0),
    hits: (a) => a.hits,
    avgHit: (a) => (a.hits ? a.total / a.hits : 0),
    crit: (a) => (a.hits ? a.crits / a.hits : 0),
    uptime: (a) => a.uptime,
    miss: (a) => (a.hits + a.misses ? a.misses / (a.hits + a.misses) : 0),
    overheal: (a) =>
      a.total + a.overheal ? a.overheal / (a.total + a.overheal) : 0,
    mitigated: (a) =>
      a.total + a.mitigated ? a.mitigated / (a.total + a.mitigated) : 0,
  };
  // The same ability under several spell IDs is one row (the sum), opened
  // to show each, named the way Warcraft Logs names them where it can.
  const groups = sortRows(
    groupAbilities([...row.abilities.values()]),
    sort,
    Object.fromEntries(
      Object.entries(columns).map(([k, f]) => [
        k,
        (g: AbilityGroup) => f(g.head),
      ]),
    ),
  );
  const [open, setOpen] = React.useState<Set<string>>(() => new Set());
  const labels = useSpellLabels(
    groups.flatMap((g) =>
      g.parts.length > 1 || g.nested ? g.parts.map((a) => a.spellId) : [],
    ),
  );
  const lines = groups.flatMap((g) =>
    g.parts.length === 1 && !g.nested
      ? [{ a: g.head, child: false, group: null as AbilityGroup | null }]
      : [
          { a: g.head, child: false, group: g },
          ...(open.has(g.key)
            ? sortRows(g.parts, sort, columns).map((a) => ({
                a,
                child: true,
                group: g,
              }))
            : []),
        ],
  );
  const nameOf = (a: AbilityRow, group: AbilityGroup | null) => {
    if (!group || group.head === a) return a.name;
    const label = labels.get(a.spellId);
    if (label && label !== a.name) return label;
    return a.name;
  };
  const top = Math.max(1, ...groups.map((g) => g.head.total));
  const sh = (label: string, column: string, left = false) => (
    <SortTh
      label={label}
      column={column}
      state={sort}
      onSort={onSort}
      numeric={column !== 'name'}
      className={`${th} ${left ? 'text-left' : 'text-right'}`}
    />
  );
  const series = React.useMemo<ChartSeries[]>(() => {
    if (meter === 'prevented') {
      return [
        {
          key: row.key,
          name: row.name,
          color: rowColor(row),
          values: row.series,
        },
      ];
    }
    return abilitySeries(wholeFight(ctx), meter, row.key).map((s, i) => ({
      key: `${s.name}${i}`,
      name: s.name,
      color:
        s.name === 'Other' ? OTHER_COLOR : CATEGORICAL[i % CATEGORICAL.length],
      values: s.values,
    }));
  }, [ctx, meter, row]);
  const showCasts = meter === 'damage' || meter === 'healing';
  const box = React.useRef<HTMLDivElement>(null);
  const showCard = (
    el: HTMLElement,
    a: AbilityRow,
    child: boolean,
    group: AbilityGroup | null,
  ) => {
    if (meter === 'prevented' && !a.split) return;
    const outer = box.current?.getBoundingClientRect();
    setHover({
      ability: a,
      spellIds:
        group && !child ? group.parts.map((x) => x.spellId) : [a.spellId],
      anchor: anchorOf(el, outer ? outer.left + outer.width * 0.38 : undefined),
    });
  };
  return (
    <div className="flex flex-col gap-y-3">
      <div className="flex items-center gap-x-3 flex-wrap">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-x-1 text-sm text-brand hover:underline"
        >
          <ArrowLeft size={14} /> Everyone
        </button>
        <span
          className="font-display text-lg font-semibold"
          style={{ color: rowColor(row) }}
        >
          {row.name}
        </span>
        <span className="ml-auto flex gap-x-6 text-right">
          {[
            [RATE[meter], compact(row.total / seconds)],
            ['Total', compact(row.total)],
            ...(meter === 'healing'
              ? [['Overheal', pct(row.overheal, row.total + row.overheal, 1)]]
              : []),
            ...(meter === 'taken'
              ? [
                  [
                    'Mitigated',
                    pct(row.mitigated, row.total + row.mitigated, 1),
                  ],
                ]
              : []),
            ...(meter === 'damage' || meter === 'healing'
              ? [['Active', pct(row.active, seconds, 1)]]
              : []),
          ].map(([label, value]) => (
            <span key={label} className="flex flex-col">
              <span className="text-[11px] text-foreground">{label}</span>
              <span className="font-semibold tabular-nums text-foreground-lighter">
                {value}
              </span>
            </span>
          ))}
        </span>
      </div>
      <div className="rounded-lg border border-panel-line bg-panel px-[18px] py-4">
        <ChartHead
          meter={meter}
          info={chartInfo ? `${row.name} · ${chartInfo}` : row.name}
          canWatch={Boolean(extras.onPick)}
        />
        <TimeChart
          duration={ctx.total}
          zoomable
          series={series}
          stacked={meter !== 'prevented'}
          rateLabel={RATE[meter]}
          range={extras.range}
          onRange={extras.setRange}
          onPick={
            extras.onPick
              ? (t) => extras.onPick?.(t, row.player ? row.name : null)
              : undefined
          }
          markers={extras.markers}
          bands={extras.bands}
          boundaries={extras.boundaries}
        />
        {meter !== 'prevented' && (
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-foreground mt-1">
            {series.map((s) => (
              <span key={s.key} className="inline-flex items-center gap-x-1.5">
                <span
                  className="inline-block w-2.5 h-2.5 rounded-sm"
                  style={{ background: s.color }}
                />
                {s.name}
              </span>
            ))}
          </div>
        )}
      </div>
      <div className={`relative ${TABLE_BOX}`} ref={box}>
        <table className="w-full text-sm">
          <thead className="text-foreground">
            <tr>
              {sh('Name', 'name', true)}
              {sh('Amount', 'total', true)}
              {showCasts && sh('Casts', 'casts')}
              {showCasts && sh('Avg cast', 'avgCast')}
              {sh('Hits', 'hits')}
              {sh('Avg hit', 'avgHit')}
              {meter !== 'prevented' && sh('Crit %', 'crit')}
              {meter === 'damage' && sh('Uptime %', 'uptime')}
              {meter === 'damage' && sh('Miss %', 'miss')}
              {meter === 'healing' && sh('Overheal %', 'overheal')}
              {meter === 'taken' && sh('Mitigated %', 'mitigated')}
              {sh(RATE[meter], 'rate')}
            </tr>
          </thead>
          <tbody>
            {lines.map(({ a, child, group }) => (
              <tr
                key={a.key}
                className={`border-t border-panel-line hover:bg-panel-raised ${FOCUS_RING_INSET} ${
                  child ? 'bg-panel-deep' : ''
                }`}
                onMouseEnter={(e) => showCard(e.currentTarget, a, child, group)}
                onMouseLeave={() => setHover(null)}
                // Keyboard: the row takes focus and shows the same card;
                // Escape closes it.
                tabIndex={meter === 'prevented' && !a.split ? undefined : 0}
                // The row shows its own card; a spell icon in it doesn't add one.
                data-own-focus-card=""
                onFocus={(e) => {
                  // Only the row itself, not a button inside it, and only for
                  // the keyboard (hover already shows it for the mouse).
                  if (e.target === e.currentTarget && !focusFromPointer())
                    showCard(e.currentTarget, a, child, group);
                }}
                onBlur={(e) => {
                  if (e.target === e.currentTarget) setHover(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && hover) {
                    e.stopPropagation();
                    setHover(null);
                  }
                }}
              >
                <td className={`${td} text-foreground-lighter`}>
                  <span
                    className={`inline-flex items-center gap-x-2 ${
                      child ? 'pl-6' : ''
                    }`}
                  >
                    {group && !child ? (
                      <button
                        type="button"
                        aria-expanded={open.has(group.key)}
                        title={
                          group.nested
                            ? `${a.name}: ${group.parts.map((x) => x.name).join(', ')}`
                            : `${group.parts.length} spells named ${a.name}`
                        }
                        aria-label={
                          group.nested
                            ? `${a.name}: ${group.parts.map((x) => x.name).join(', ')}`
                            : `${group.parts.length} spells named ${a.name}`
                        }
                        onClick={() =>
                          setOpen((prev) => {
                            const next = new Set(prev);
                            if (next.has(group.key)) next.delete(group.key);
                            else next.add(group.key);
                            return next;
                          })
                        }
                        className="w-4 text-foreground hover:text-foreground-lighter"
                      >
                        {open.has(group.key) ? (
                          <ChevronDown size={14} />
                        ) : (
                          <ChevronRight size={14} />
                        )}
                      </button>
                    ) : (
                      !child &&
                      groups.some((g) => g.parts.length > 1 || g.nested) && (
                        <span className="w-4" />
                      )
                    )}
                    <SpellIcon spellId={a.spellId} name={a.name} />
                    <span>
                      {nameOf(a, group)}
                      {a.by &&
                        a.by !== a.name &&
                        !(child && group?.key.startsWith('pet:')) && (
                          <span className="text-foreground"> ({a.by})</span>
                        )}
                      {child &&
                        group?.parts[0] !== a &&
                        nameOf(a, group) === a.name &&
                        group?.parts.some(
                          (x) => x !== a && x.name === a.name,
                        ) && (
                          <span className="text-foreground text-xs">
                            {' '}
                            · {a.spellId}
                          </span>
                        )}
                      {group &&
                        !child &&
                        !group.nested &&
                        !group.parts.some((x) => x.by) && (
                          <span className="text-foreground text-xs">
                            {' '}
                            ×{group.parts.length}
                          </span>
                        )}
                    </span>
                  </span>
                </td>
                <td className={td}>
                  <AmountBar
                    parts={[
                      {
                        value: a.total,
                        look:
                          a.kind === 'shield'
                            ? 'faint'
                            : a.kind === 'prevented' || meter === 'prevented'
                              ? 'striped'
                              : 'solid',
                        label:
                          a.kind === 'shield'
                            ? 'Shields'
                            : a.kind === 'prevented'
                              ? 'Prevented'
                              : 'Amount',
                      },
                      {
                        value:
                          meter === 'healing'
                            ? a.overheal
                            : meter === 'taken'
                              ? a.mitigated
                              : 0,
                        look: 'ghost',
                        label: meter === 'taken' ? 'Mitigated' : 'Overheal',
                      },
                    ]}
                    label={a.total}
                    max={top}
                    color={rowColor(row)}
                    share={pct(a.total, row.total)}
                  />
                </td>
                {showCasts && (
                  <td className={`${td} text-right`}>{a.casts || '–'}</td>
                )}
                {showCasts && (
                  <td className={`${td} text-right`}>
                    {a.casts ? compact(a.total / a.casts) : '–'}
                  </td>
                )}
                <td className={`${td} text-right`}>{grouped(a.hits)}</td>
                <td className={`${td} text-right`}>
                  {a.hits ? compact(a.total / a.hits) : '–'}
                </td>
                {meter !== 'prevented' && (
                  <td className={`${td} text-right`}>
                    {pct(a.crits, a.hits, 1)}
                  </td>
                )}
                {meter === 'damage' && (
                  <td className={`${td} text-right`}>
                    {a.uptime ? pct(a.uptime, seconds, 1) : '–'}
                  </td>
                )}
                {meter === 'damage' && (
                  <td className={`${td} text-right`}>
                    {a.misses ? pct(a.misses, a.hits + a.misses, 1) : '–'}
                  </td>
                )}
                {meter === 'healing' && (
                  <td className={`${td} text-right`}>
                    {pct(a.overheal, a.total + a.overheal, 1)}
                  </td>
                )}
                {meter === 'taken' && (
                  <td className={`${td} text-right`}>
                    {pct(a.mitigated, a.total + a.mitigated, 1)}
                  </td>
                )}
                <td className={`${td} text-right text-foreground-lighter`}>
                  {grouped(a.total / seconds)}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="text-foreground-lighter font-semibold">
              <td className={tdFoot}>Total</td>
              <td className={tdFoot}>
                <span className="flex justify-end text-xs pr-0">
                  {compact(row.total)}
                </span>
              </td>
              <td colSpan={20} className={`${tdFoot} text-right`}>
                {grouped(row.total / seconds)}
              </td>
            </tr>
          </tfoot>
        </table>
        {hover && (
          <FloatingCard
            anchor={hover.anchor}
            className="glass-overlay ag-pop z-20 rounded-xl border border-panel-line p-2"
          >
            <SplitCard
              ctx={ctx}
              meter={meter}
              rowKey={row.key}
              ability={hover.ability}
              spellIds={hover.spellIds}
            />
          </FloatingCard>
        )}
      </div>
      {meter === 'healing' && <BarKey prevented={row.prevented > 0} />}
      <p className="text-xs text-foreground m-0">
        {rows.length > 1 ? 'Hover an ability for who it hit. ' : ''}
        {meter === 'taken'
          ? 'Amounts include what shields soaked; the faint bar is what armour and reductions took off.'
          : meter === 'healing'
            ? 'Effective healing. Shields count for whoever cast them; mitigations (when switched on) for whoever cast the cooldown or has the passive, estimated from the log.'
            : meter === 'prevented'
              ? 'An estimate of damage kept off by damage-reduction cooldowns, credited to the caster (personal ones to the wearer). Shields are in Healing.'
              : 'Damage includes what enemy shields soaked. Pets and guardians count for their owner unless "Include pets" is on (under More filters).'}
      </p>
    </div>
  );
};

/** Done by ability: the whole raid's abilities, nested like a raider's. */
const ByAbilityTable = ({
  rows,
  meter,
  sort,
  sh,
  seconds,
  total,
}: {
  rows: MeterRow[];
  meter: MeterKind;
  sort: SortState;
  sh: (label: string, column: string, left?: boolean) => React.ReactNode;
  seconds: number;
  total: number;
}) => {
  const columns: Record<string, (a: AbilityRow) => number | string> = {
    name: (a) => a.name,
    total: (a) => a.total,
    rate: (a) => a.total,
    casts: (a) => a.casts,
    hits: (a) => a.hits,
    crit: (a) => (a.hits ? a.crits / a.hits : 0),
  };
  const groups = sortRows(
    byAbility(rows),
    sort,
    Object.fromEntries(
      Object.entries(columns).map(([k, f]) => [
        k,
        (g: AbilityGroup) => f(g.head),
      ]),
    ),
  );
  const [open, setOpen] = React.useState<Set<string>>(() => new Set());
  const opens = (g: AbilityGroup) => g.parts.length > 1 || g.nested;
  const labels = useSpellLabels(
    groups.flatMap((g) => (opens(g) ? g.parts.map((a) => a.spellId) : [])),
  );
  const max = Math.max(1, ...groups.map((g) => g.head.total));
  const anyOpens = groups.some(opens);
  const nameOf = (a: AbilityRow, child: boolean) => {
    if (!child) return a.name;
    const label = labels.get(a.spellId);
    return label && label !== a.name ? label : a.name;
  };
  const who = (list: { name: string; specId: number; total: number }[]) => (
    <>
      {list
        .sort((x, y) => y.total - x.total)
        .slice(0, 4)
        .map((u, i) => (
          <span key={u.name} style={{ color: classColor(u.specId) }}>
            {i ? ', ' : ''}
            {u.name}
          </span>
        ))}
      {list.length > 4 ? ` +${list.length - 4}` : ''}
    </>
  );
  const line = (a: AbilityRow, child: boolean, g: (typeof groups)[number]) => (
    <tr
      key={a.key}
      className={`border-t border-panel-line hover:bg-panel-raised ${
        child ? 'bg-panel-deep' : ''
      }`}
    >
      <td className={`${td} text-foreground-lighter`}>
        <span
          className={`inline-flex items-center gap-x-2 ${child ? 'pl-6' : ''}`}
        >
          {!child && opens(g) ? (
            <button
              type="button"
              aria-expanded={open.has(g.key)}
              title={
                g.nested
                  ? `${a.name}: ${g.parts.map((x) => x.name).join(', ')}`
                  : `${g.parts.length} spells named ${a.name}`
              }
              aria-label={
                g.nested
                  ? `${a.name}: ${g.parts.map((x) => x.name).join(', ')}`
                  : `${g.parts.length} spells named ${a.name}`
              }
              onClick={() =>
                setOpen((prev) => {
                  const next = new Set(prev);
                  if (next.has(g.key)) next.delete(g.key);
                  else next.add(g.key);
                  return next;
                })
              }
              className="w-4 text-foreground hover:text-foreground-lighter"
            >
              {open.has(g.key) ? (
                <ChevronDown size={14} />
              ) : (
                <ChevronRight size={14} />
              )}
            </button>
          ) : (
            !child && anyOpens && <span className="w-4" />
          )}
          <SpellIcon spellId={a.spellId} name={a.name} />
          <span>
            {nameOf(a, child)}
            {a.by &&
              a.by !== a.name &&
              !(child && g.key.startsWith('pet:')) && (
                <span className="text-foreground"> ({a.by})</span>
              )}
            {child && nameOf(a, child) === a.name && g.parts.length > 1 && (
              <span className="text-foreground text-xs"> {a.spellId}</span>
            )}
          </span>
        </span>
      </td>
      <td className={td}>
        <AmountBar
          parts={[{ value: a.total, look: 'solid', label: 'Amount' }]}
          label={a.total}
          max={max}
          color="hsl(var(--brand))"
          share={pct(a.total, total)}
        />
      </td>
      {(meter === 'damage' || meter === 'healing') && (
        <td className={`${td} text-right`}>{a.casts || '–'}</td>
      )}
      <td className={`${td} text-right`}>{grouped(a.hits)}</td>
      {meter !== 'prevented' && (
        <td className={`${td} text-right`}>{pct(a.crits, a.hits, 1)}</td>
      )}
      <td className={`${td} text-xs`}>
        {child ? '' : who([...g.users.values()])}
      </td>
      <td className={`${td} text-right text-foreground-lighter`}>
        {grouped(a.total / seconds)}
      </td>
    </tr>
  );
  return (
    <div className={TABLE_BOX}>
      <table className="w-full text-sm">
        <thead className="text-foreground">
          <tr>
            {sh('Ability', 'name', true)}
            {sh('Amount', 'total', true)}
            {(meter === 'damage' || meter === 'healing') &&
              sh('Casts', 'casts')}
            {sh('Hits', 'hits')}
            {meter !== 'prevented' && sh('Crit %', 'crit')}
            <th className={`${th} text-left`}>
              {meter === 'taken' ? 'Who took it' : 'Who'}
            </th>
            {sh(RATE[meter], 'rate')}
          </tr>
        </thead>
        <tbody>
          {groups.flatMap((g) => [
            line(g.head, false, g),
            ...(opens(g) && open.has(g.key)
              ? sortRows(g.parts, sort, columns).map((a) => line(a, true, g))
              : []),
          ])}
        </tbody>
      </table>
    </div>
  );
};

export type Group = 'source' | 'enemy' | 'ability';

/** Everyone, by source, by target or by ability. */
const MeterView = ({
  ctx,
  meter,
  rows,
  group,
  who,
  setWho,
  extras,
  onEnemy,
  chartInfo,
}: {
  ctx: Ctx;
  meter: MeterKind;
  rows: MeterRow[];
  group: Group;
  who: string | null;
  setWho: (key: string | null) => void;
  extras: ChartExtras;
  /** Muted, next to the chart's title: "Pull 1 · 4:52". */
  chartInfo?: string;
  /** Click an enemy in "Done to enemy": filter to it. */
  onEnemy?: (npcId: number, name: string) => void;
}) => {
  const seconds = viewSeconds(ctx);
  const selected = rows.find((r) => r.key === who) ?? null;
  const total = rows.reduce((n, r) => n + r.total, 0);
  const [focus, setFocus] = React.useState<string | null>(null);
  // Raider lines switched on from the legend (the total is always drawn).
  const [picked, setPicked] = React.useState<string[]>([]);
  const [showTotal, setShowTotal] = React.useState(true);
  const [sort, onSort] = useSort('total');
  const sh = (label: string, column: string, left = false) => (
    <SortTh
      label={label}
      column={column}
      state={sort}
      onSort={onSort}
      numeric={column !== 'name'}
      className={`${th} ${left ? 'text-left' : 'text-right'}`}
    />
  );
  // Chart lines cover the whole fight even when a slice is picked.
  const chartRows = React.useMemo(() => {
    if (!ctx.filters.range) return rows;
    const whole = wholeFight(ctx);
    return meter === 'prevented'
      ? preventedRows(whole)
      : meterRows(whole, meter);
  }, [ctx, rows, meter]);

  // Raiders who share a class colour get different line styles.
  const dashes = React.useMemo(() => {
    const seen = new Map<string, number>();
    const out = new Map<string, string | undefined>();
    rows.forEach((r) => {
      const color = rowColor(r);
      const n = seen.get(color) ?? 0;
      seen.set(color, n + 1);
      out.set(r.key, DASHES[n % DASHES.length]);
    });
    return out;
  }, [rows]);

  const series = React.useMemo<ChartSeries[]>(() => {
    const sum = new Float64Array(chartRows[0]?.series.length ?? 0);
    chartRows.forEach((r) =>
      r.series.forEach((v, i) => {
        sum[i] += v;
      }),
    );
    const lines: ChartSeries[] = showTotal
      ? [
          {
            key: 'total',
            name: 'Total',
            color: 'hsl(var(--brand))',
            values: sum,
            width: 2.5,
          },
        ]
      : [];
    chartRows
      .filter((r) => r.key === focus || picked.includes(r.key))
      .forEach((r) =>
        lines.push({
          key: r.key,
          name: r.name,
          color: rowColor(r),
          values: r.series,
          width: 2,
          dash: dashes.get(r.key),
        }),
      );
    return lines;
  }, [chartRows, focus, picked, dashes, showTotal]);

  if (selected && group === 'source') {
    return (
      <Drill
        ctx={ctx}
        meter={meter}
        row={selected}
        rows={rows}
        extras={extras}
        chartInfo={chartInfo}
        onBack={() => setWho(null)}
      />
    );
  }

  const chart = (
    <div className="rounded-lg border border-panel-line bg-panel px-[18px] py-4">
      <ChartHead
        meter={meter}
        info={chartInfo}
        canWatch={Boolean(extras.onPick)}
      />
      <TimeChart
        duration={ctx.total}
        zoomable
        series={series}
        rateLabel={RATE[meter]}
        range={extras.range}
        onRange={extras.setRange}
        onPick={extras.onPick ? (t) => extras.onPick?.(t, null) : undefined}
        markers={extras.markers}
        bands={extras.bands}
        boundaries={extras.boundaries}
      />
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-foreground mt-2">
        <button
          type="button"
          onClick={() => setShowTotal(!showTotal)}
          aria-pressed={showTotal}
          title={showTotal ? 'Hide the raid total' : 'Show the raid total'}
          className={`inline-flex items-center gap-x-1.5 rounded px-1.5 ${
            showTotal ? 'bg-row-selected text-foreground-lighter' : 'opacity-70'
          }`}
        >
          <LineSwatch color="hsl(var(--brand))" />
          Total
        </button>
        {rows.map((r) => (
          <button
            key={r.key}
            type="button"
            onMouseEnter={() => setFocus(r.key)}
            onMouseLeave={() => setFocus(null)}
            onFocus={() => setFocus(r.key)}
            onBlur={() => setFocus(null)}
            onClick={() => {
              // The first raider line hides the total, so lines are readable.
              if (!picked.length && !picked.includes(r.key))
                setShowTotal(false);
              setPicked((list) =>
                list.includes(r.key)
                  ? list.filter((k) => k !== r.key)
                  : [...list, r.key],
              );
            }}
            title={
              picked.includes(r.key)
                ? 'Take their line off the chart'
                : 'Put their line on the chart'
            }
            aria-pressed={picked.includes(r.key)}
            className={`inline-flex items-center gap-x-1.5 rounded px-1.5 hover:text-foreground-lighter ${
              picked.includes(r.key)
                ? 'bg-row-selected text-foreground-lighter'
                : 'opacity-70'
            }`}
          >
            <LineSwatch color={rowColor(r)} dash={dashes.get(r.key)} />
            {r.name}
          </button>
        ))}
        {picked.length > 0 ? (
          <button
            type="button"
            className="text-brand hover:underline px-1"
            onClick={() => {
              setPicked([]);
              setShowTotal(true);
            }}
          >
            Clear lines
          </button>
        ) : (
          <span className="px-1">Click names to add their lines.</span>
        )}
      </div>
    </div>
  );

  if (!rows.length) {
    return (
      <div className="flex flex-col gap-y-3">
        {chart}
        <EmptyState>{emptyMeterText(ctx, meter)}</EmptyState>
      </div>
    );
  }

  if (group === 'enemy' && meter !== 'prevented') {
    const targets = sortRows(byTarget(ctx, meter), sort, {
      name: (a) => a.name,
      total: (a) => a.total,
      rate: (a) => a.total,
      hits: (a) => a.hits,
      crit: (a) => (a.hits ? a.crits / a.hits : 0),
      units: (a) => a.units,
    });
    const max = Math.max(1, ...targets.map((a) => a.total));
    const sum = targets.reduce((n, a) => n + a.total, 0);
    // Healing's targets are who was healed, not an enemy to filter by.
    const clickable = (a: (typeof targets)[number]) =>
      Boolean(onEnemy) && meter !== 'healing' && !a.player && a.npcId > 0;
    return (
      <div className="flex flex-col gap-y-3">
        {chart}
        <div className={TABLE_BOX}>
          <table className="w-full text-sm">
            <thead className="text-foreground">
              <tr>
                {sh(meter === 'taken' ? 'Done by' : 'Done to', 'name', true)}
                {sh('Amount', 'total', true)}
                {sh('Count', 'units')}
                {sh('Hits', 'hits')}
                {sh('Crit %', 'crit')}
                <th className={`${th} text-left`}>
                  {meter === 'taken' ? 'Who took it' : 'Who'}
                </th>
                {sh(RATE[meter], 'rate')}
              </tr>
            </thead>
            <tbody>
              {targets.map((a) => (
                <tr
                  key={a.key}
                  className="h-10 border-t border-panel-line hover:bg-panel-raised"
                >
                  <td className={td}>
                    {clickable(a) ? (
                      <button
                        type="button"
                        onClick={() => onEnemy?.(a.npcId, a.name)}
                        className="font-semibold hover:underline text-left text-foreground-lighter"
                        title="Show only this enemy"
                      >
                        {a.name}
                      </button>
                    ) : (
                      <span
                        className="font-semibold"
                        style={{
                          color: a.player
                            ? classColor(a.specId)
                            : 'hsl(var(--foreground-lighter))',
                        }}
                      >
                        {a.name}
                      </span>
                    )}
                  </td>
                  <td className={td}>
                    <AmountBar
                      parts={[
                        { value: a.total, look: 'solid', label: 'Amount' },
                      ]}
                      label={a.total}
                      max={max}
                      color="hsl(var(--brand))"
                      share={pct(a.total, sum)}
                    />
                  </td>
                  <td className={`${td} text-right`}>{a.units}</td>
                  <td className={`${td} text-right`}>{grouped(a.hits)}</td>
                  <td className={`${td} text-right`}>
                    {pct(a.crits, a.hits, 1)}
                  </td>
                  <td className={`${td} text-xs`}>
                    {[...a.users.values()]
                      .sort((x, y) => y.total - x.total)
                      .slice(0, 4)
                      .map((u, i) => (
                        <span
                          key={u.name}
                          style={{ color: classColor(u.specId) }}
                        >
                          {i ? ', ' : ''}
                          {u.name}
                        </span>
                      ))}
                    {a.users.size > 4 ? ` +${a.users.size - 4}` : ''}
                  </td>
                  <td className={`${td} text-right text-foreground-lighter`}>
                    {grouped(a.total / seconds)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (group === 'ability') {
    return (
      <div className="flex flex-col gap-y-3">
        {chart}
        <ByAbilityTable
          rows={rows}
          meter={meter}
          sort={sort}
          sh={sh}
          seconds={seconds}
          total={total}
        />
      </div>
    );
  }

  const max = Math.max(
    1,
    ...rows.map((r) => r.total + (meter === 'taken' ? r.mitigated : 0)),
  );
  return (
    <div className="flex flex-col gap-y-3">
      {chart}
      <div className={TABLE_BOX}>
        <table className="w-full text-sm">
          <thead className="text-foreground">
            <tr>
              {sh('Name', 'name', true)}
              {sh('Amount', 'total', true)}
              {meter === 'taken' && sh('Mitigated', 'mitigated')}
              {meter === 'healing' && sh('Overheal', 'overheal')}
              {(meter === 'damage' || meter === 'healing') &&
                sh('Active', 'active')}
              {sh(RATE[meter], 'rate')}
            </tr>
          </thead>
          <tbody>
            {sortRows(rows, sort, {
              name: (r) => r.name,
              total: (r) => r.total,
              rate: (r) => r.total,
              mitigated: (r) =>
                r.total + r.mitigated
                  ? r.mitigated / (r.total + r.mitigated)
                  : 0,
              overheal: (r) =>
                r.total + r.overheal ? r.overheal / (r.total + r.overheal) : 0,
              active: (r) => r.active,
            }).map((r) => (
              <tr
                key={r.key}
                className="h-10 border-t border-panel-line hover:bg-panel-raised"
              >
                <td className={td}>
                  <button
                    type="button"
                    onClick={() => setWho(r.key)}
                    className="font-semibold hover:underline text-left"
                    style={{ color: rowColor(r) }}
                    title="Show their abilities"
                  >
                    {r.name}
                  </button>
                  {r.player && specLabel(r.specId) && (
                    <span className="ml-2 text-[11px] font-normal text-foreground">
                      {specLabel(r.specId)}
                    </span>
                  )}
                </td>
                <td className={td}>
                  <AmountBar
                    parts={
                      meter === 'healing'
                        ? [
                            {
                              value: r.total - r.shields - r.prevented,
                              look: 'solid',
                              label: 'Healing',
                            },
                            {
                              value: r.shields,
                              look: 'faint',
                              label: 'Shields',
                            },
                            {
                              value: r.prevented,
                              look: 'striped',
                              label: 'Mitigations',
                            },
                          ]
                        : meter === 'taken'
                          ? [
                              { value: r.total, look: 'solid', label: 'Taken' },
                              {
                                value: r.mitigated,
                                look: 'ghost',
                                label: 'Mitigated',
                              },
                            ]
                          : meter === 'prevented'
                            ? [
                                {
                                  value: r.total,
                                  look: 'striped',
                                  label: 'Prevented',
                                },
                              ]
                            : [
                                {
                                  value: r.total - r.pets,
                                  look: 'solid',
                                  label: 'Own',
                                },
                                { value: r.pets, look: 'faint', label: 'Pets' },
                              ]
                    }
                    label={r.total}
                    max={max}
                    color={rowColor(r)}
                    share={pct(r.total, total)}
                  />
                </td>
                {meter === 'taken' && (
                  <td className={`${td} text-right`}>
                    {pct(r.mitigated, r.total + r.mitigated)}
                  </td>
                )}
                {meter === 'healing' && (
                  <td className={`${td} text-right`}>
                    {pct(r.overheal, r.total + r.overheal)}
                  </td>
                )}
                {(meter === 'damage' || meter === 'healing') && (
                  <td className={`${td} text-right`}>
                    {pct(r.active, seconds)}
                  </td>
                )}
                <td
                  className={`${td} text-right font-semibold text-foreground-lighter`}
                >
                  {grouped(r.total / seconds)}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="text-foreground-lighter font-semibold">
              <td className={tdFoot}>Total</td>
              <td className={`${tdFoot} text-right text-xs`}>
                {compact(total)}
              </td>
              <td colSpan={3} className={`${tdFoot} text-right`}>
                {grouped(total / seconds)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      {meter === 'healing' && (
        <BarKey prevented={rows.some((r) => r.prevented > 0)} />
      )}
    </div>
  );
};

export default MeterView;
