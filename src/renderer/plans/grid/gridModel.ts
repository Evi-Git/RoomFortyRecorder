// [RoomFortyRecorder] Cooldown plans, Grid view: the pure parts (tested in
// PlansGrid.test.ts). Columns are boss casts, a cell is one raider at one
// column, and the coverage row counts healing and raid-DR cooldowns per cast.
import {
  addCd,
  CollabOp,
  moveCd,
  PlanCd,
  PlanData,
  setCdRow,
  setCdSetting,
  setRowField,
  Timeline,
  AbilityKind,
} from '../model';
import {
  groupedRows,
  hasPhases,
  liveCds,
  phaseAt,
  phaseFieldsFor,
} from '../layout';
import { planSpell } from '../spells';

/** Casts of one ability closer than this (seconds) share a column. */
export const MERGE_WITHIN = 3;
/** Past this many columns, only abilities with a kind are shown (when any has one). */
export const COLUMN_LIMIT = 60;

export type GridColumn = {
  /** Stable key: the ability and the time of its first cast. */
  key: string;
  /** Time of the first (merged) cast, seconds. */
  t: number;
  spellId: number;
  /** Which cast of its spell the first one is (`anchor.n`). */
  n: number;
  /** Every cast number merged into this column. */
  ns: number[];
  /** Phase and seconds into it (1 and `t` when there are no phases). */
  ph: number;
  pt: number;
  name: string;
  kind: AbilityKind | null;
};

type TimelineLike = Pick<Timeline, 'casts' | 'abilities' | 'phases'>;

/** The grid's columns, in time order. */
export const buildColumns = (
  timeline: TimelineLike,
  plan: Pick<PlanData, 'abilities'>,
): GridColumn[] => {
  // Cast numbers follow the timeline's own order (`layout.castNumber`).
  const seen = new Map<number, number>();
  const numbered = timeline.casts.map((cast, index) => {
    const n = (seen.get(cast.spellId) ?? 0) + 1;
    seen.set(cast.spellId, n);
    return { cast, index, n };
  });
  numbered.sort((a, b) => a.cast.t - b.cast.t || a.index - b.index);

  const columns: GridColumn[] = [];
  const last = new Map<number, { column: GridColumn; t: number }>();
  numbered.forEach(({ cast, n }) => {
    const ability = plan.abilities?.[String(cast.spellId)];
    if (ability?.hidden) return;
    const before = last.get(cast.spellId);
    if (before && cast.t - before.t < MERGE_WITHIN) {
      before.column.ns.push(n);
      before.t = cast.t;
      return;
    }
    const where = hasPhases(timeline)
      ? phaseAt(timeline.phases, cast.t)
      : { ph: 1, pt: cast.t };
    const column: GridColumn = {
      key: `${cast.spellId}@${cast.t}`,
      t: cast.t,
      spellId: cast.spellId,
      n,
      ns: [n],
      ph: where.ph,
      pt: where.pt,
      name:
        timeline.abilities[String(cast.spellId)]?.name ??
        `Spell ${cast.spellId}`,
      kind: ability?.kind ?? null,
    };
    columns.push(column);
    last.set(cast.spellId, { column, t: cast.t });
  });

  if (columns.length > COLUMN_LIMIT) {
    const kinded = columns.filter((c) => c.kind);
    if (kinded.length) return kinded;
  }
  return columns;
};

export type PhaseSpan = {
  ph: number;
  label: string;
  from: number;
  span: number;
};

/** Phase headers over the columns (1-based `from` is the first column index, 0-based here). */
export const phaseSpans = (
  timeline: Pick<Timeline, 'phases'>,
  columns: GridColumn[],
): PhaseSpan[] => {
  if (!hasPhases(timeline)) return [];
  const out: PhaseSpan[] = [];
  columns.forEach((c, i) => {
    const tail = out[out.length - 1];
    if (tail && tail.ph === c.ph) {
      tail.span += 1;
      return;
    }
    out.push({
      ph: c.ph,
      label:
        timeline.phases.find((p) => p.n === c.ph)?.label || `Phase ${c.ph}`,
      from: i,
      span: 1,
    });
  });
  return out;
};

// ---- Cells -----------------------------------------------------------------

/** The column a cooldown sits in: its anchor's, else the nearest in time (ties: the earlier). -1: no columns. */
export const columnOf = (
  cd: Pick<PlanCd, 't' | 'anchor'>,
  columns: GridColumn[],
): number => {
  if (!columns.length) return -1;
  if (cd.anchor) {
    const i = columns.findIndex(
      (c) => c.spellId === cd.anchor!.spellId && c.ns.includes(cd.anchor!.n),
    );
    if (i >= 0) return i;
  }
  let best = 0;
  let gap = Infinity;
  columns.forEach((c, i) => {
    const d = Math.abs(c.t - cd.t);
    if (d < gap) {
      gap = d;
      best = i;
    }
  });
  return best;
};

export type CellMap = {
  /** `rowId|column index` -> cooldown ids, by time. */
  cells: Map<string, string[]>;
  /** Cooldown id -> column index. */
  column: Map<string, number>;
};

export const cellKey = (rowId: string, column: number) => `${rowId}|${column}`;

export const buildCells = (
  plan: Pick<PlanData, 'rows' | 'cds'>,
  columns: GridColumn[],
): CellMap => {
  const cells = new Map<string, string[]>();
  const column = new Map<string, number>();
  liveCds(plan)
    .sort((a, b) => a[1].t - b[1].t || a[0].localeCompare(b[0]))
    .forEach(([id, cd]) => {
      const i = columnOf(cd, columns);
      if (i < 0) return;
      column.set(id, i);
      const key = cellKey(cd.row, i);
      const list = cells.get(key);
      if (list) list.push(id);
      else cells.set(key, [id]);
    });
  return { cells, column };
};

// ---- Coverage --------------------------------------------------------------

export type Coverage = {
  count: number;
  items: { cdId: string; rowId: string; spellId: number }[];
};

/**
 * Per column: the healing-CD and raid-DR cooldowns of present raiders that
 * are active at the cast (`t <= cast < t + max(duration, 1)`) or anchored to it.
 */
export const buildCoverage = (
  plan: Pick<PlanData, 'rows' | 'cds'>,
  columns: GridColumn[],
  map: CellMap,
): Coverage[] => {
  const out: Coverage[] = columns.map(() => ({ count: 0, items: [] }));
  liveCds(plan).forEach(([cdId, cd]) => {
    if (plan.rows[cd.row].inactive) return;
    const spell = planSpell(cd.spellId);
    if (!spell || (spell.category !== 'healing' && spell.category !== 'raidDr'))
      return;
    const own = map.column.get(cdId);
    const end = cd.t + Math.max(spell.duration, 1);
    columns.forEach((c, i) => {
      if (i === own || (cd.t <= c.t && c.t < end)) {
        out[i].count += 1;
        out[i].items.push({ cdId, rowId: cd.row, spellId: cd.spellId });
      }
    });
  });
  return out;
};

// ---- Changes ---------------------------------------------------------------

/** A new cooldown in a cell: at the column's time, anchored to its cast. */
export const placeOps = (
  timeline: Pick<Timeline, 'phases'>,
  rowId: string,
  spellId: number,
  column: GridColumn,
  cdId: string,
  extra: Partial<PlanCd> = {},
): CollabOp[] => {
  const phase = phaseFieldsFor(timeline, column.t);
  return addCd(cdId, {
    ...extra,
    row: rowId,
    spellId,
    t: column.t,
    anchor: { spellId: column.spellId, n: column.n },
    ...(phase ?? {}),
  });
};

/** Move a cooldown into a cell (its raider's or another's): time, anchor, row. */
export const moveToCellOps = (
  timeline: Pick<Timeline, 'phases'>,
  cd: Pick<PlanCd, 'row'>,
  cdId: string,
  rowId: string,
  column: GridColumn,
): CollabOp[] => [
  ...moveCd(cdId, column.t, phaseFieldsFor(timeline, column.t)),
  ...setCdSetting(cdId, 'anchor', { spellId: column.spellId, n: column.n }),
  ...(cd.row === rowId ? [] : setCdRow(cdId, rowId)),
];

/** Renumber each role group's `order` 1..n in the order shown (closing gaps). */
export const organiseOps = (plan: Pick<PlanData, 'rows'>): CollabOp[] =>
  groupedRows(plan).flatMap(({ rows }) =>
    rows.flatMap((e, i) =>
      e.row.order === i + 1 ? [] : setRowField(e.id, 'order', i + 1),
    ),
  );
