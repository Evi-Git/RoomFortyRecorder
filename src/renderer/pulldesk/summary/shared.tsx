import React from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { BRAND } from 'renderer/brand';
import { Segmented } from '../../logs/Segmented';
import { Ability } from '../../AbilityCard';
import MiniSwitch from '../../components/Switch/MiniSwitch';
import type { Cause, Raider } from './types';
import { nameStyle, OUT_NAME, ROLE_ITEMS } from './format';

/**
 * [RoomFortyRecorder] Pull desk summary views, built by the guild server from
 * the reports it already keeps (see guild-cloud-server/pulldesk-summary.mjs).
 *
 * - Night summary: pick a raid night; per boss the totals, why pulls ended,
 *   a raider table and every pull (click one to open its report).
 * - Progression: pick a boss; boss health at the end of every pull with the
 *   best-so-far line, a row per night, wipe causes over time and each
 *   raider's early deaths night by night.
 */

export const Stat = ({
  label,
  value,
}: {
  label: string;
  value: React.ReactNode;
}) => (
  <div className="flex flex-col min-w-[96px]">
    <span className="text-xs text-foreground">{label}</span>
    <span className="font-mono text-lg font-semibold text-foreground-lighter num">
      {value}
    </span>
  </div>
);

export const Panel = ({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: React.ReactNode;
  children: React.ReactNode;
}) => (
  <section className="surface-card p-5">
    <div className="flex items-center gap-x-2 mb-3">
      <h3 className="font-display text-[17px] font-semibold tracking-[-0.015em] text-foreground-lighter">
        {title}
      </h3>
      {aside && (
        <div className="ml-auto flex items-center gap-x-1">{aside}</div>
      )}
    </div>
    {children}
  </section>
);

/** Why pulls ended: one bar per cause, count at the tip. */
export const CauseBars = ({
  causes,
  limit = 8,
}: {
  causes: Cause[];
  limit?: number;
}) => {
  const shown = causes.slice(0, limit);
  const rest = causes.slice(limit).reduce((sum, c) => sum + c.count, 0);
  const rows = rest ? [...shown, { name: 'Other', count: rest }] : shown;
  const max = Math.max(1, ...rows.map((c) => c.count));

  if (!rows.length) {
    return <p className="text-sm text-foreground">No wipes.</p>;
  }

  return (
    <ul className="flex flex-col gap-y-1.5">
      {rows.map((cause) => (
        <li
          key={cause.name}
          className="grid grid-cols-[minmax(120px,40%)_1fr] items-center gap-x-3 text-sm"
          title={`${cause.name}: ${cause.count} ${cause.count === 1 ? 'pull' : 'pulls'}`}
        >
          <span className="truncate text-foreground-lighter">
            <Ability name={cause.name} spellId={cause.spellId} />
          </span>
          <span className="flex items-center gap-x-2">
            <span
              className="h-[14px] rounded-r-[4px]"
              style={{
                width: `${(cause.count / max) * 85}%`,
                minWidth: 4,
                background: BRAND,
              }}
            />
            <span className="tabular-nums text-foreground">{cause.count}</span>
          </span>
        </li>
      ))}
    </ul>
  );
};

type SortKey =
  | 'name'
  | 'pulls'
  | 'earlyDeaths'
  | 'rate'
  | 'firstDeaths'
  | 'planMissed'
  | 'planOff'
  | 'avoidableHits'
  | 'defensives'
  | 'potions'
  | 'healthstones';

const RAIDER_COLUMNS: { key: SortKey; label: string; title: string }[] = [
  { key: 'name', label: 'Raider', title: 'Raider' },
  { key: 'pulls', label: 'Pulls', title: 'Pulls they were in' },
  {
    key: 'earlyDeaths',
    label: 'Early deaths',
    title: 'Deaths among the first 2 of a pull',
  },
  { key: 'rate', label: 'Per pull', title: 'Early deaths per pull' },
  { key: 'firstDeaths', label: 'Died first', title: 'First death of the pull' },
  {
    key: 'planMissed',
    label: 'Plan missed',
    title: 'Cooldown plan casts never made (while alive)',
  },
  {
    key: 'planOff',
    label: 'Plan off',
    title: 'Cooldown plan casts made early or late',
  },
  {
    key: 'avoidableHits',
    label: 'Avoidable',
    title: 'Hits from avoidable spells set in Boss settings',
  },
  {
    key: 'defensives',
    label: 'Defensives',
    title: 'Personal and external defensives used',
  },
  { key: 'potions', label: 'Health pots', title: 'Health potions used' },
  { key: 'healthstones', label: 'Healthstones', title: 'Healthstones used' },
];

const sortValue = (r: Raider, key: SortKey) => {
  if (key === 'rate') return r.pulls ? r.earlyDeaths / r.pulls : 0;
  return r[key];
};

/** One row per raider, sortable by any column. */
export const RaiderTable = ({
  raiders,
  leftOut,
  onToggle,
}: {
  raiders: Raider[];
  leftOut?: Set<string>;
  /** With this, left-out raiders stay listed (greyed, last) with a switch. */
  onToggle?: (name: string) => void;
}) => {
  const [sort, setSort] = React.useState<{ key: SortKey; desc: boolean }>({
    key: 'earlyDeaths',
    desc: true,
  });
  const [role, setRole] = React.useState('all');

  const out = (r: Raider) => Boolean(leftOut?.has(r.name));
  const rows = raiders
    .filter((r) => onToggle || !out(r))
    .filter((r) => role === 'all' || r.role === role)
    .sort((a, b) => {
      if (out(a) !== out(b)) return Number(out(a)) - Number(out(b));
      const av = sortValue(a, sort.key);
      const bv = sortValue(b, sort.key);
      const order =
        typeof av === 'string'
          ? av.localeCompare(String(bv))
          : (av as number) - (bv as number);
      return (sort.desc ? -order : order) || a.name.localeCompare(b.name);
    });

  // Plan columns say nothing when no cooldown note was checked: hide them.
  const hasPlan = raiders.some((r) => r.planChecked > 0);
  const columns = RAIDER_COLUMNS.filter(
    (col) => hasPlan || (col.key !== 'planMissed' && col.key !== 'planOff'),
  );

  const header = (col: (typeof RAIDER_COLUMNS)[number]) => {
    const active = sort.key === col.key;
    return (
      <th
        key={col.key}
        title={col.title}
        aria-sort={
          active ? (sort.desc ? 'descending' : 'ascending') : undefined
        }
        className={`sticky top-0 bg-panel px-2 py-1.5 font-medium whitespace-nowrap ${
          col.key === 'name' ? 'text-left' : 'text-right'
        }`}
      >
        <button
          type="button"
          className={`inline-flex items-center gap-x-0.5 hover:text-foreground-lighter ${
            active ? 'text-foreground-lighter' : ''
          }`}
          onClick={() =>
            setSort({
              key: col.key,
              desc: active ? !sort.desc : col.key !== 'name',
            })
          }
        >
          {col.label}
          {active &&
            (sort.desc ? <ChevronDown size={12} /> : <ChevronUp size={12} />)}
        </button>
      </th>
    );
  };

  const cell = (value: number, warn = false) => (
    <td
      className={`px-2 py-1.5 text-right tabular-nums ${
        value === 0 || !warn ? 'text-foreground' : 'text-foreground-lighter'
      }`}
    >
      {value}
    </td>
  );

  const causesTitle = (r: Raider) =>
    Object.entries(r.earlyDeathCauses)
      .sort((a, b) => b[1] - a[1])
      .map(([name, count]) => `${name} ×${count}`)
      .join('\n');

  return (
    <div>
      <div className="mb-3">
        <Segmented
          label="Show raiders by role"
          items={ROLE_ITEMS}
          value={role}
          onChange={setRole}
        />
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-[13px] text-foreground border-b border-panel-line">
            <tr>
              {onToggle && (
                <th
                  className="sticky top-0 bg-panel px-2 py-1.5 text-left font-medium whitespace-nowrap"
                  title="Switch a raider off to leave them out of every widget"
                >
                  Counted
                </th>
              )}
              {columns.map(header)}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr
                key={r.name}
                className="border-b border-panel-line last:border-b-0 hover:bg-panel-raised"
              >
                {onToggle && (
                  <td className="px-2 py-1.5">
                    <MiniSwitch
                      checked={!out(r)}
                      onChange={() => onToggle(r.name)}
                      label={
                        out(r)
                          ? `Include ${r.name}`
                          : `Leave ${r.name} out of every widget`
                      }
                    />
                  </td>
                )}
                <td
                  className={`px-2 py-1.5 whitespace-nowrap font-medium ${out(r) ? OUT_NAME : ''}`}
                  style={out(r) ? undefined : nameStyle(r.specId)}
                  title={r.role || undefined}
                >
                  {r.name}
                </td>
                {cell(r.pulls)}
                <td
                  className={`px-2 py-1.5 text-right tabular-nums ${
                    r.earlyDeaths
                      ? 'text-foreground-lighter'
                      : 'text-foreground'
                  }`}
                  title={causesTitle(r) || undefined}
                >
                  {r.earlyDeaths}
                </td>
                <td className="px-2 py-1.5 text-right tabular-nums text-foreground">
                  {r.pulls ? (r.earlyDeaths / r.pulls).toFixed(2) : '–'}
                </td>
                {cell(r.firstDeaths, true)}
                {hasPlan && (
                  <>
                    <td
                      className={`px-2 py-1.5 text-right tabular-nums ${
                        r.planMissed ? 'text-error-text' : 'text-foreground'
                      }`}
                      title={
                        r.planChecked
                          ? `${r.planChecked} plan casts checked`
                          : 'No plan casts'
                      }
                    >
                      {r.planChecked ? r.planMissed : '–'}
                    </td>
                    <td
                      className={`px-2 py-1.5 text-right tabular-nums ${
                        r.planOff ? 'text-warning' : 'text-foreground'
                      }`}
                    >
                      {r.planChecked ? r.planOff : '–'}
                    </td>
                  </>
                )}
                {cell(r.avoidableHits, true)}
                {cell(r.defensives)}
                {cell(r.potions)}
                {cell(r.healthstones)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-foreground mt-2">
        Early deaths are the first 2 deaths of a pull; later ones are usually
        the wipe. Hover a raider&apos;s early deaths to see what killed them.
        {onToggle &&
          ' Switch someone off (a buyer, a trial on a carry) to leave them out of the raiders, avoidable damage and consumables widgets. Remembered on this PC.'}
      </p>
    </div>
  );
};

export const Bar = ({
  value,
  max,
  height,
  muted,
}: {
  value: number;
  max: number;
  height: number;
  muted?: boolean;
}) => (
  <span
    className="rounded-r-[4px] shrink-0"
    style={{
      width: `${(value / Math.max(1, max)) * 70}%`,
      minWidth: value ? 4 : 0,
      height,
      background: BRAND,
      opacity: muted ? 0.55 : 1,
    }}
  />
);
