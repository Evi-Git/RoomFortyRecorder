import { compact, grouped } from '../../format';
import React from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { Ability } from '../../AbilityCard';
import MiniSwitch from '../../components/Switch/MiniSwitch';
import { Button } from '../../components/Button/Button';
import { FOCUS_RING_INSET, focusableProps } from '../../a11y';
import type { AvoidableRow } from './types';
import { avoidableTotals, nameStyle, OUT_NAME } from './format';
import { Panel, Bar } from './shared';

type AvoidableRaider = AvoidableRow['raiders'][number];

/**
 * Avoidable damage, compiled: one row per avoidable ability (every spell ID
 * it hits as); open a row for its raiders. Each raider can be left out of
 * that ability's totals (e.g. the tank soaking it on purpose).
 */
export const AvoidablePanel = ({
  rows,
  leftOut,
  specs,
}: {
  rows: AvoidableRow[] | undefined;
  /** Raider name -> spec id, for class colours (when the server sends it). */
  specs?: Record<string, number>;
  // Raiders left out everywhere (Progression filters): not listed at all.
  leftOut?: Set<string>;
}) => {
  const [open, setOpen] = React.useState<string | null>(null);
  // Ability name -> raiders left out of its totals.
  const [excluded, setExcluded] = React.useState<Record<string, string[]>>({});
  if (!rows) return null;

  const outOf = (name: string) => {
    const own = excluded[name] ?? [];
    if (!own.length && !leftOut?.size) return undefined;
    return new Set([...own, ...(leftOut ?? [])]);
  };
  const shown = rows
    .map((row) => ({ row, totals: avoidableTotals(row, outOf(row.name)) }))
    .sort((a, b) => b.totals.damage - a.totals.damage);
  const max = Math.max(1, ...shown.map((s) => s.totals.damage));
  const leftOutCount = Object.values(excluded).reduce(
    (n, l) => n + l.length,
    0,
  );

  const toggleRaider = (ability: string, raider: string) =>
    setExcluded((prev) => {
      const list = prev[ability] ?? [];
      return {
        ...prev,
        [ability]: list.includes(raider)
          ? list.filter((r) => r !== raider)
          : [...list, raider],
      };
    });

  const numberCell = (value: number, muted: boolean, red = false) => (
    <td
      className={`px-2 py-1 text-right tabular-nums ${
        red && value && !muted
          ? 'text-error-text'
          : value && !muted
            ? 'text-foreground-lighter'
            : 'text-foreground'
      }`}
    >
      {value}
    </td>
  );

  const raiderRows = (row: AvoidableRow) => {
    const out = outOf(row.name);
    const ordered = row.raiders
      .filter((r) => !leftOut?.has(r.name))
      .sort(
        (a, b) =>
          Number(out?.has(a.name) ?? false) -
            Number(out?.has(b.name) ?? false) ||
          b.damage - a.damage ||
          b.hits - a.hits,
      );
    const top = Math.max(1, ...row.raiders.map((r) => r.damage));
    return ordered.map((r: AvoidableRaider) => {
      const off = Boolean(out?.has(r.name));
      return (
        <tr
          key={`${row.name}:${r.name}`}
          className="border-b border-panel-line text-[13px]"
        >
          <td className="pl-6 pr-2 py-0.5">
            <label
              className="inline-flex items-center gap-x-2 cursor-pointer"
              title={
                off
                  ? 'Left out of this ability’s totals. Click to include.'
                  : 'Counted. Click to leave out of this ability’s totals.'
              }
            >
              <MiniSwitch
                checked={!off}
                onChange={() => toggleRaider(row.name, r.name)}
                label={
                  off
                    ? `Include ${r.name} in ${row.name}`
                    : `Leave ${r.name} out of ${row.name}`
                }
              />
              <span
                className={off ? OUT_NAME : 'font-medium'}
                style={off ? undefined : nameStyle(specs?.[r.name])}
              >
                {r.name}
              </span>
            </label>
          </td>
          <td className="px-2 py-0.5">
            <span className="flex items-center gap-x-2">
              <Bar value={r.damage} max={top} height={8} muted />
              <span
                className="tabular-nums text-foreground"
                title={`${grouped(r.damage)} damage`}
              >
                {compact(r.damage)}
              </span>
            </span>
          </td>
          {numberCell(r.hits, off)}
          <td />
          <td className="px-2 py-0.5 text-right tabular-nums text-foreground">
            {r.pulls?.length ?? ''}
          </td>
          {numberCell(r.deaths, off, true)}
        </tr>
      );
    });
  };

  return (
    <Panel
      title="Avoidable damage"
      aside={
        leftOutCount > 0 ? (
          <>
            <span className="text-xs text-foreground">
              {leftOutCount} left out
            </span>
            <Button size="xs" variant="ghost" onClick={() => setExcluded({})}>
              Include everyone
            </Button>
          </>
        ) : undefined
      }
    >
      {!rows.length ? (
        <p className="text-sm text-foreground">
          No avoidable hits. Mark abilities as avoidable from their hover card
          or the Journal.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-[13px] text-foreground border-b border-panel-line">
              <tr>
                <th className="px-2 py-1.5 font-medium text-left">Ability</th>
                <th className="px-2 py-1.5 font-medium text-left w-[34%]">
                  Damage taken
                </th>
                <th className="px-2 py-1.5 font-medium text-right">Hits</th>
                <th
                  className="px-2 py-1.5 font-medium text-right"
                  title="Raiders it hit at least once"
                >
                  Raiders hit
                </th>
                <th
                  className="px-2 py-1.5 font-medium text-right"
                  title="Pulls it hit someone in"
                >
                  Pulls
                </th>
                <th
                  className="px-2 py-1.5 font-medium text-right"
                  title="Raiders it killed"
                >
                  Deaths
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map(({ row, totals }) => {
                const expanded = open === row.name;
                const out = excluded[row.name]?.length ?? 0;
                return (
                  <React.Fragment key={row.name}>
                    <tr
                      className={`border-b border-panel-line hover:bg-panel-raised cursor-pointer ${FOCUS_RING_INSET}`}
                      onClick={() => setOpen(expanded ? null : row.name)}
                      {...focusableProps(() =>
                        setOpen(expanded ? null : row.name),
                      )}
                      aria-expanded={expanded}
                    >
                      <td className="px-2 py-1 whitespace-nowrap">
                        <span className="inline-flex items-center gap-x-1">
                          {expanded ? (
                            <ChevronUp size={12} />
                          ) : (
                            <ChevronDown size={12} />
                          )}
                          <Ability
                            name={row.name}
                            spellId={row.spellIds[0]}
                            className="text-foreground-lighter"
                          />
                          {out > 0 && (
                            <span className="ml-1 text-[11px] text-foreground">
                              ({out} left out)
                            </span>
                          )}
                        </span>
                      </td>
                      <td className="px-2 py-1">
                        <span className="flex items-center gap-x-2">
                          <Bar value={totals.damage} max={max} height={12} />
                          <span
                            className="tabular-nums text-foreground"
                            title={`${grouped(totals.damage)} damage`}
                          >
                            {compact(totals.damage)}
                          </span>
                        </span>
                      </td>
                      {numberCell(totals.hits, false)}
                      {numberCell(totals.raidersHit, false)}
                      {numberCell(totals.pulls, false)}
                      {numberCell(totals.deaths, false, true)}
                    </tr>
                    {expanded && raiderRows(row)}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
          <p className="text-xs text-foreground mt-2">
            Counts every spell ID an avoidable ability hits as (by name). Open a
            row to see who got hit; switch someone off to leave them out of that
            ability&apos;s totals (they move to the bottom).
          </p>
        </div>
      )}
    </Panel>
  );
};
