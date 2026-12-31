// [RoomFortyRecorder] Roster, Report: the columns of every view (wave 3).
import Spinner from 'renderer/components/Spinner/Spinner';
import React from 'react';
import { Check, RefreshCw } from 'lucide-react';
import { Tooltip } from '../../components/Tooltip/Tooltip';
import { cn } from '../../components/utils';
import { SLOT_LABEL, SLOTS } from '../model';
import type { SlotKey } from '../model';
import {
  attentionFlags,
  describeItem,
  emptySocketSlots,
  freshestAt,
  freshness,
  gearAverage,
  gearBySlot,
  gearTone,
  killedThisWeek,
  mplusTier,
  raidBosses,
  weekKills,
  type Flag,
  type GearTone,
  type ReportRow,
} from './derive';
import type { Column } from './ReportTable';

export type ColumnContext = {
  gearFloor: number | null;
  now: number;
  difficulty: number;
  /** Rows after filtering (the Raid view's boss columns come from them). */
  rows: ReportRow[];
  canRefresh: boolean;
  refreshing: string | null;
  /** The server is already refreshing the report (someone else's refresh). */
  reportRefreshing: boolean;
  onRefreshOne: (key: string) => void;
  /** Wave 5 (lootEdit only): newest sim timestamp (epoch ms) per roster cid. */
  showSimAge?: boolean;
  simAgeByCid?: Map<string, number | null>;
  /** Is a sim that old from an earlier season? */
  isOldSim?: (simmedAt: number) => boolean;
};

const Dash = () => (
  <span className="text-foreground" aria-label="no data">
    —
  </span>
);

/** A small tag; `bad` red, `warn` brass, `mute` grey. */
export const Chip = ({
  tone,
  children,
  tip,
}: {
  tone: 'bad' | 'warn' | 'mute' | 'good';
  children: React.ReactNode;
  tip?: string;
}) => {
  const chip = (
    <span
      tabIndex={tip ? 0 : undefined}
      aria-label={tip ? `${String(children)}: ${tip}` : undefined}
      className={cn(
        'inline-flex items-center whitespace-nowrap rounded border px-1.5 py-px text-[11px] leading-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60',
        tone === 'bad' && 'border-error-border text-error-text',
        tone === 'warn' && 'border-warning-border text-warning',
        tone === 'good' && 'border-success-border text-success',
        tone === 'mute' && 'border-panel-line text-foreground',
      )}
    >
      {children}
    </span>
  );
  return tip ? <Tooltip content={tip}>{chip}</Tooltip> : chip;
};

export const FlagChips = ({
  flags,
  compact,
}: {
  flags: Flag[];
  compact?: boolean;
}) =>
  flags.length ? (
    <span className={cn('flex flex-wrap gap-1', compact && 'max-w-[260px]')}>
      {flags.map((f) => (
        <Chip
          key={f.id}
          tone={f.severity === 'bad' ? 'bad' : 'warn'}
          tip={f.detail}
        >
          {f.label}
        </Chip>
      ))}
    </span>
  ) : (
    <span className="text-xs text-foreground">All good</span>
  );

const Pips = ({ n, of, label }: { n: number; of: number; label: string }) => (
  <span
    role="img"
    aria-label={`${label}: ${n} of ${of}`}
    className="inline-flex gap-0.5"
  >
    {Array.from({ length: of }, (_, i) => (
      <span
        key={i}
        className={cn(
          'h-2 w-2 rounded-full border',
          i < n ? 'border-brand bg-brand' : 'border-panel-line',
        )}
      />
    ))}
  </span>
);

const ilvlOf = (row: ReportRow) => row.report?.ilvl ?? null;

export const IlvlCell = ({
  row,
  floor,
}: {
  row: ReportRow;
  floor: number | null;
}) => {
  const v = ilvlOf(row);
  if (v === null) return <Dash />;
  const under = floor !== null && v < floor;
  return (
    <span
      className={cn(
        'tabular-nums',
        under ? 'font-semibold text-warning' : 'text-foreground-lighter',
      )}
      title={under ? `Below the team's floor of ${floor}` : undefined}
    >
      {v}
    </span>
  );
};

const RatingCell = ({ row }: { row: ReportRow }) => {
  const m = row.report?.mplus;
  if (!m) return <Dash />;
  const tier = mplusTier(m.rating);
  return (
    <span
      className={cn(
        'tabular-nums',
        tier >= 4
          ? 'font-semibold text-brand'
          : tier >= 2
            ? 'text-foreground-lighter'
            : 'text-foreground',
      )}
    >
      {m.rating || '—'}
    </span>
  );
};

const GEAR_TONE: Record<GearTone, string> = {
  ok: 'text-foreground-lighter',
  low: 'bg-warning/10 text-warning',
  bad: 'bg-warning/25 font-semibold text-warning',
  worst: 'bg-error/30 font-bold text-error-text',
  empty: 'text-foreground',
};

const GearCell = ({ row, slot }: { row: ReportRow; slot: SlotKey }) => {
  if (!row.report || !row.report.gear.length) return <Dash />;
  const item = gearBySlot(row.report)[slot];
  const tone = gearTone(item?.ilvl, gearAverage(row.report));
  const text = describeItem(slot, item);
  return (
    <Tooltip content={text} maxWidth={300}>
      <span
        aria-label={text}
        className={cn(
          'relative inline-block min-w-[38px] rounded px-1 py-0.5 text-center text-xs tabular-nums',
          GEAR_TONE[tone],
          item?.tier && 'ring-1 ring-brand/70',
        )}
      >
        {item ? item.ilvl : '—'}
        {item &&
          ((item.enchantable && item.enchant === null) ||
            item.sockets > item.gems) && (
            <span
              aria-hidden="true"
              className="absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full bg-error"
            />
          )}
      </span>
    </Tooltip>
  );
};

/** No gear data (never fetched, or an empty list) sorts as missing, not as 0. */
const hasGear = (r: ReportRow) => Boolean(r.report?.gear.length);

/** Raid progress as one sortable number: mythic, then heroic, then normal. */
const raidProgress = (r: ReportRow): number | null =>
  r.report?.raid
    ? r.report.raid.mythic * 1_000_000 +
      r.report.raid.heroic * 1_000 +
      r.report.raid.normal
    : null;

const SlotChips = ({ slots }: { slots: SlotKey[] }) =>
  slots.length ? (
    <span className="flex flex-wrap gap-1">
      {slots.map((s) => (
        <Chip key={s} tone="warn">
          {SLOT_LABEL[s]}
        </Chip>
      ))}
    </span>
  ) : (
    <span className="text-xs text-foreground">None</span>
  );

export const SUMMARY: (c: ColumnContext) => Column[] = (c) => [
  {
    key: 'ilvl',
    label: 'Item level',
    name: 'item level',
    align: 'center',
    sort: ilvlOf,
    render: (row) => <IlvlCell row={row} floor={c.gearFloor} />,
  },
  {
    key: 'tier',
    label: 'Tier',
    name: 'tier pieces',
    align: 'center',
    sort: (r) => (r.report?.gear.length ? (r.report.tier ?? null) : null),
    render: (row) =>
      row.report?.gear.length && row.report.tier !== null ? (
        <Chip
          tone={
            row.report.tier >= 4
              ? 'good'
              : row.report.tier >= 2
                ? 'mute'
                : 'warn'
          }
        >
          {row.report.tier}/5
        </Chip>
      ) : (
        <Dash />
      ),
  },
  {
    key: 'rating',
    label: 'M+ rating',
    name: 'M+ rating',
    align: 'center',
    sort: (r) => r.report?.mplus?.rating ?? null,
    render: (row) => <RatingCell row={row} />,
  },
  {
    key: 'keys',
    label: 'Keys',
    title: 'Keys done this week',
    name: 'keys this week',
    align: 'center',
    sort: (r) => r.report?.mplus?.weekRuns ?? null,
    render: (row) =>
      row.report?.mplus ? (
        <span className="tabular-nums">{row.report.mplus.weekRuns}</span>
      ) : (
        <Dash />
      ),
  },
  {
    key: 'raid',
    label: 'Raid',
    name: 'raid progress',
    align: 'center',
    sort: raidProgress,
    render: (row) =>
      row.report?.raid ? (
        <span className="tabular-nums">{row.report.raid.summary}</span>
      ) : (
        <Dash />
      ),
  },
  {
    key: 'vault',
    label: 'Vault',
    title: 'Great Vault slots unlocked (estimate: raid, dungeons)',
    name: 'vault slots',
    align: 'center',
    sort: (r) =>
      r.report ? r.report.vault.raid + r.report.vault.dungeons : null,
    render: (row) =>
      row.report ? (
        <span className="inline-flex items-center gap-2">
          <Pips n={row.report.vault.raid} of={3} label="Raid vault slots" />
          <Pips
            n={row.report.vault.dungeons}
            of={3}
            label="Dungeon vault slots"
          />
        </span>
      ) : (
        <Dash />
      ),
  },
  {
    key: 'enchants',
    label: 'Enchants',
    title: 'Missing enchants',
    name: 'missing enchants',
    align: 'center',
    sort: (r) => (hasGear(r) ? r.report!.missing.enchants.length : null),
    firstDir: 'desc',
    render: (row) =>
      !row.report || !row.report.gear.length ? (
        <Dash />
      ) : row.report.missing.enchants.length ? (
        <Chip
          tone="warn"
          tip={`No enchant on: ${row.report.missing.enchants.map((s) => SLOT_LABEL[s]).join(', ')}`}
        >
          {row.report.missing.enchants.length} missing
        </Chip>
      ) : (
        <Check
          size={14}
          className="inline text-success"
          aria-label="All enchanted"
        />
      ),
  },
  {
    key: 'sockets',
    label: 'Sockets',
    title: 'Empty gem sockets',
    name: 'empty sockets',
    align: 'center',
    sort: (r) => (hasGear(r) ? r.report!.missing.sockets : null),
    render: (row) =>
      !row.report || !row.report.gear.length ? (
        <Dash />
      ) : row.report.missing.sockets ? (
        <Chip tone="warn">{row.report.missing.sockets} empty</Chip>
      ) : (
        <Check
          size={14}
          className="inline text-success"
          aria-label="All gemmed"
        />
      ),
  },
  ...(c.showSimAge
    ? [
        {
          key: 'simAge',
          label: 'Sim age',
          title: 'Age of the newest Droptimizer or QE Live sim',
          name: 'sim age',
          align: 'center' as const,
          sort: (r: ReportRow) => c.simAgeByCid?.get(r.cid) ?? null,
          firstDir: 'asc' as const,
          render: (row: ReportRow) => {
            const at = c.simAgeByCid?.get(row.cid) ?? null;
            if (at === null) return <Dash />;
            if (!c.isOldSim?.(at)) return <FreshCell at={at} now={c.now} />;
            return (
              <span title="From last season, sim again">
                <FreshCell at={at} now={c.now} />
                <span className="ml-1 text-xs text-warning">last season</span>
              </span>
            );
          },
        },
      ]
    : []),
  {
    key: 'attention',
    label: 'Needs attention',
    align: 'left',
    render: (row) => {
      const flags = attentionFlags(row, { gearFloor: c.gearFloor, now: c.now });
      if (!flags.length && row.report && !row.report.gear.length)
        return <span className="text-xs text-foreground">No gear data</span>;
      return <FlagChips compact flags={flags} />;
    },
  },
];

export const GEAR: (c: ColumnContext) => Column[] = (c) => [
  {
    key: 'ilvl',
    label: 'Avg',
    name: 'item level',
    align: 'center',
    sort: ilvlOf,
    render: (row) => <IlvlCell row={row} floor={c.gearFloor} />,
  },
  ...SLOTS.map(
    (slot): Column => ({
      key: slot,
      label: SLOT_LABEL[slot],
      name: SLOT_LABEL[slot],
      align: 'center',
      sort: (r) => gearBySlot(r.report)[slot]?.ilvl ?? null,
      render: (row) => <GearCell row={row} slot={slot} />,
    }),
  ),
];

export const ENCHANTS: (c: ColumnContext) => Column[] = () => [
  {
    key: 'enchants',
    label: 'Missing enchants',
    sort: (r) => (hasGear(r) ? r.report!.missing.enchants.length : null),
    render: (row) =>
      hasGear(row) ? (
        <SlotChips slots={row.report!.missing.enchants} />
      ) : (
        <Dash />
      ),
  },
  {
    key: 'sockets',
    label: 'Empty sockets',
    sort: (r) => (hasGear(r) ? r.report!.missing.sockets : null),
    render: (row) =>
      hasGear(row) ? (
        <SlotChips slots={emptySocketSlots(row.report!)} />
      ) : (
        <Dash />
      ),
  },
];

export const RAID: (c: ColumnContext) => Column[] = (c) => [
  {
    key: 'progress',
    label: 'Progress',
    name: 'raid progress',
    align: 'center',
    sort: raidProgress,
    render: (row) =>
      row.report?.raid ? (
        <span className="tabular-nums">{row.report.raid.summary}</span>
      ) : (
        <Dash />
      ),
  },
  {
    key: 'week',
    label: 'This week',
    name: 'kills this week',
    align: 'center',
    sort: (r) => (r.report ? weekKills(r, c.difficulty) : null),
    render: (row) =>
      row.report ? (
        <span className="tabular-nums">{weekKills(row, c.difficulty)}</span>
      ) : (
        <Dash />
      ),
  },
  ...raidBosses(c.rows, c.difficulty).map(
    (b): Column => ({
      key: `boss${b.encounterId}`,
      label: (
        <span className="inline-block max-w-[84px] whitespace-normal leading-tight">
          {b.name}
        </span>
      ),
      name: b.name,
      align: 'center',
      sort: (r) =>
        r.report
          ? Number(killedThisWeek(r, b.encounterId, c.difficulty))
          : null,
      render: (row) =>
        !row.report ? (
          <Dash />
        ) : killedThisWeek(row, b.encounterId, c.difficulty) ? (
          <Check
            size={15}
            className="inline text-success"
            aria-label="Killed"
          />
        ) : (
          <span className="text-foreground" aria-label="Not killed">
            ·
          </span>
        ),
    }),
  ),
];

export const MPLUS: (c: ColumnContext) => Column[] = () => [
  {
    key: 'rating',
    label: 'Season rating',
    name: 'season rating',
    align: 'center',
    sort: (r) => r.report?.mplus?.rating ?? null,
    render: (row) => <RatingCell row={row} />,
  },
  {
    key: 'keys',
    label: 'Keys this week',
    align: 'center',
    sort: (r) => r.report?.mplus?.weekRuns ?? null,
    render: (row) =>
      row.report?.mplus ? (
        <span className="tabular-nums">{row.report.mplus.weekRuns}</span>
      ) : (
        <Dash />
      ),
  },
  {
    key: 'best',
    label: 'Best keys this week',
    align: 'left',
    sort: (r) => r.report?.mplus?.weekBest[0] ?? null,
    render: (row) =>
      row.report?.mplus?.weekBest.length ? (
        <span className="flex flex-wrap gap-1">
          {row.report.mplus.weekBest.map((k, i) => (
            <Chip key={i} tone={i < 1 ? 'good' : 'mute'}>
              +{k}
            </Chip>
          ))}
        </span>
      ) : row.report?.mplus ? (
        <span className="text-xs text-foreground">None yet</span>
      ) : (
        <Dash />
      ),
  },
  {
    key: 'vault',
    label: 'Dungeon vault',
    title: 'Great Vault dungeon slots unlocked (estimate)',
    align: 'center',
    sort: (r) => r.report?.vault.dungeons ?? null,
    render: (row) =>
      row.report ? (
        <Pips
          n={row.report.vault.dungeons}
          of={3}
          label="Dungeon vault slots"
        />
      ) : (
        <Dash />
      ),
  },
];

const FreshCell = ({ at, now }: { at: number | null; now: number }) => {
  const f = freshness(at, now);
  return (
    <span
      className={cn(
        'text-xs',
        f.tone === 'fresh' && 'text-foreground-lighter',
        f.tone === 'aging' && 'text-foreground',
        f.tone === 'stale' && 'text-warning',
        f.tone === 'never' && 'text-foreground',
      )}
    >
      {f.label}
    </span>
  );
};

export const DATA: (c: ColumnContext) => Column[] = (c) => [
  {
    key: 'armory',
    label: 'Armory',
    sort: (r) => r.report?.sources.armory ?? null,
    firstDir: 'asc',
    render: (row) => (
      <FreshCell at={row.report?.sources.armory ?? null} now={c.now} />
    ),
  },
  {
    key: 'raiderio',
    label: 'Raider.io',
    sort: (r) => r.report?.sources.raiderio ?? null,
    firstDir: 'asc',
    render: (row) => (
      <FreshCell at={row.report?.sources.raiderio ?? null} now={c.now} />
    ),
  },
  {
    key: 'log',
    label: 'Logs',
    sort: (r) => r.report?.sources.log ?? null,
    firstDir: 'asc',
    render: (row) => (
      <FreshCell at={row.report?.sources.log ?? null} now={c.now} />
    ),
  },
  {
    key: 'login',
    label: 'Last log-in',
    sort: (r) => r.report?.lastLogin ?? null,
    firstDir: 'asc',
    render: (row) =>
      row.report?.lastLogin ? (
        <FreshCell at={row.report.lastLogin} now={c.now} />
      ) : (
        <Dash />
      ),
  },
  {
    key: 'errors',
    label: 'Problems',
    render: (row) =>
      !row.report ? (
        <Chip tone="warn">No data yet</Chip>
      ) : row.report.errors.length ? (
        <span className="flex flex-col gap-0.5 text-xs text-error-text">
          {row.report.errors.map((e) => (
            <span key={e}>{e}</span>
          ))}
        </span>
      ) : freshestAt(row.report) === null ? (
        <Chip tone="warn">No data yet</Chip>
      ) : (
        <span className="text-xs text-foreground">None</span>
      ),
  },
  ...(c.canRefresh
    ? [
        {
          key: 'refresh',
          label: <span className="sr-only">Refresh this character</span>,
          align: 'right' as const,
          render: (row: ReportRow) => (
            <button
              type="button"
              disabled={c.refreshing !== null || c.reportRefreshing}
              onClick={() => c.onRefreshOne(row.key)}
              aria-label={`Refresh ${row.name}`}
              title="Refresh this character"
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-brand hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60 disabled:opacity-50"
            >
              {c.refreshing === row.key ? (
                <Spinner size={14} decorative />
              ) : (
                <RefreshCw size={12} />
              )}
              Refresh
            </button>
          ),
        },
      ]
    : []),
];
