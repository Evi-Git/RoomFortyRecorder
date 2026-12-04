// [RoomFortyRecorder] Roster, Report: one table for every view (wave 3).
// Sortable column headers (aria-sort), section rows for "Group by" with a
// count and average item level, a sticky first column, and a horizontal
// scroll when the columns don't fit.
import React from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { cn } from '../../components/utils';
import { READABLE_CLASS_COLOR } from '../../classColors';
import { CLASS_INFO, isClassToken, specLabel } from '../classData';
import {
  groupRows,
  sortRows,
  type GroupBy,
  type ReportRow,
  type SortDir,
  type SortValue,
} from './derive';

export type Column = {
  key: string;
  label: React.ReactNode;
  /** Plain name for screen readers when `label` is an icon or short. */
  name?: string;
  title?: string;
  /** Sort value; leave out for a column that can't sort. */
  sort?: (row: ReportRow) => SortValue;
  render: (row: ReportRow) => React.ReactNode;
  align?: 'left' | 'center' | 'right';
  className?: string;
  /** First sort direction on first click (default 'desc' for numbers). */
  firstDir?: SortDir;
};

export type SortState = { col: string; dir: SortDir } | null;

export const classTint = (cls: string) =>
  (isClassToken(cls)
    ? READABLE_CLASS_COLOR[cls as keyof typeof READABLE_CLASS_COLOR]
    : undefined) ?? 'hsl(var(--foreground-lighter))';

/** The class-coloured character name with its spec and owner underneath. */
export const CharacterCell = ({ row }: { row: ReportRow }) => (
  <div className="flex min-w-[150px] flex-col leading-tight">
    <span
      className="truncate text-sm font-medium"
      style={{ color: classTint(row.cls) }}
    >
      {row.name}
      {row.status === 'alt' && (
        <span className="ml-1.5 text-[10px] font-normal uppercase tracking-wide text-foreground">
          alt
        </span>
      )}
    </span>
    <span className="truncate text-[11px] text-foreground">
      {specLabel(row.spec) ||
        (isClassToken(row.cls) ? CLASS_INFO[row.cls].name : 'Unknown')}
      {' · '}
      {row.playerName}
    </span>
  </div>
);

const ALIGN = {
  left: 'text-left',
  center: 'text-center',
  right: 'text-right',
} as const;

const ReportTable = ({
  rows,
  columns,
  group,
  sort,
  onSort,
  label,
  extraAvg = true,
}: {
  rows: ReportRow[];
  columns: Column[];
  group: GroupBy;
  sort: SortState;
  onSort: (next: SortState) => void;
  /** Accessible table name. */
  label: string;
  extraAvg?: boolean;
}) => {
  const active = sort ? columns.find((c) => c.key === sort.col) : undefined;
  let sorted = rows;
  if (sort?.col === 'name')
    sorted = sortRows(rows, (r) => r.name.toLowerCase(), sort.dir);
  else if (active?.sort && sort) sorted = sortRows(rows, active.sort, sort.dir);
  const sections = groupRows(sorted, group);

  const clickHeader = (c: Column) => {
    if (!c.sort) return;
    const first = c.firstDir ?? 'desc';
    if (!sort || sort.col !== c.key) onSort({ col: c.key, dir: first });
    else if (sort.dir === first)
      onSort({ col: c.key, dir: first === 'desc' ? 'asc' : 'desc' });
    else onSort(null);
  };

  return (
    <div className="overflow-x-auto rounded-md border border-panel-line bg-panel">
      <table
        aria-label={label}
        className="w-full border-separate border-spacing-0 text-sm"
      >
        <thead>
          <tr>
            <th
              scope="col"
              className="sticky left-0 z-10 border-b border-panel-line bg-panel-deep px-3 py-2 text-left text-xs font-medium text-foreground"
              aria-sort={
                sort?.col === 'name'
                  ? sort.dir === 'asc'
                    ? 'ascending'
                    : 'descending'
                  : undefined
              }
            >
              <button
                type="button"
                className="inline-flex items-center gap-1 hover:text-foreground-lighter focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60"
                onClick={() =>
                  // A to Z, then Z to A, then the default order.
                  onSort(
                    sort?.col !== 'name'
                      ? { col: 'name', dir: 'asc' }
                      : sort.dir === 'asc'
                        ? { col: 'name', dir: 'desc' }
                        : null,
                  )
                }
              >
                Character
                {sort?.col === 'name' &&
                  (sort.dir === 'asc' ? (
                    <ArrowUp size={12} />
                  ) : (
                    <ArrowDown size={12} />
                  ))}
              </button>
            </th>
            {columns.map((c) => {
              const on = sort?.col === c.key;
              return (
                <th
                  key={c.key}
                  scope="col"
                  title={c.title}
                  aria-sort={
                    on
                      ? sort.dir === 'asc'
                        ? 'ascending'
                        : 'descending'
                      : undefined
                  }
                  className={cn(
                    'whitespace-nowrap border-b border-panel-line bg-panel-deep px-2 py-2 text-xs font-medium text-foreground',
                    ALIGN[c.align ?? 'left'],
                  )}
                >
                  {c.sort ? (
                    <button
                      type="button"
                      aria-label={c.name ? `Sort by ${c.name}` : undefined}
                      onClick={() => clickHeader(c)}
                      className={cn(
                        'inline-flex items-center gap-1 hover:text-foreground-lighter focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60',
                        on && 'text-foreground-lighter',
                      )}
                    >
                      {c.label}
                      {on &&
                        (sort.dir === 'asc' ? (
                          <ArrowUp size={12} />
                        ) : (
                          <ArrowDown size={12} />
                        ))}
                    </button>
                  ) : (
                    c.label
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        {sections.map((s) => (
          <tbody key={s.key}>
            {s.label && (
              <tr>
                <th
                  scope="rowgroup"
                  colSpan={columns.length + 1}
                  className="border-b border-panel-line bg-panel-raised px-3 py-1.5 text-left font-display text-[13px] font-medium text-foreground-lighter"
                >
                  <span className="sticky left-3 inline-block">
                    {s.label}
                    <span className="ml-2 text-xs font-normal text-foreground">
                      {s.rows.length}
                      {extraAvg && s.avgIlvl !== null
                        ? ` · avg item level ${s.avgIlvl}`
                        : ''}
                    </span>
                  </span>
                </th>
              </tr>
            )}
            {s.rows.map((row) => (
              <tr key={row.cid} data-testid="report-row" className="group">
                <th
                  scope="row"
                  className="sticky left-0 z-10 border-b border-panel-line bg-panel px-3 py-1.5 text-left font-normal group-hover:bg-panel-raised"
                >
                  <CharacterCell row={row} />
                </th>
                {columns.map((c) => (
                  <td
                    key={c.key}
                    className={cn(
                      'border-b border-panel-line px-2 py-1.5 align-middle group-hover:bg-panel-raised',
                      ALIGN[c.align ?? 'left'],
                      c.className,
                    )}
                  >
                    {c.render(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
};

export default ReportTable;
