// [RoomFortyRecorder] Cooldown plans, roster: the pure parts (tested in
// PlansGrid.test.ts): who is already in the plan, new rows, moving a raider
// within their group.
import { specializationById } from 'main/constants';
import {
  characterKey,
  CollabOp,
  PlanData,
  PlanRow,
  setRowField,
} from '../model';
import { groupedRows, nextOrder } from '../layout';
import type { RosterPlayer } from '../api';

export const NAME_MAX = 24;
export const REALM_MAX = 40;

/** Is this seen player already a row? Same character key, or the same name when either realm is unknown. */
export const inPlan = (
  player: Pick<RosterPlayer, 'name' | 'realm'>,
  rows: Pick<PlanData, 'rows'>['rows'],
): boolean => {
  const key = characterKey(player.name, player.realm);
  const name = player.name.toLowerCase();
  return Object.values(rows).some(
    (r) =>
      characterKey(r.name, r.realm) === key ||
      ((player.realm === '' || r.realm === '') &&
        r.name.toLowerCase() === name),
  );
};

/** A new row for a raider; `index` places several one after another. */
export const newRow = (
  plan: Pick<PlanData, 'rows'>,
  player: { name: string; realm: string; class: string; specId: number },
  index = 0,
): PlanRow => ({
  name: player.name.trim().slice(0, NAME_MAX),
  realm: player.realm.trim().slice(0, REALM_MAX),
  class: player.class,
  spec: player.specId > 0 ? String(player.specId) : '',
  order: nextOrder(plan) + index,
  inactive: false,
});

export type SpecOption = { id: number; name: string; role: string };

/** The specs of a class token, or (class '') every spec. */
export const specsOfClass = (classToken: string): SpecOption[] =>
  Object.entries(specializationById)
    .filter(([, s]) => !classToken || s.class === classToken)
    .map(([id, s]) => ({
      id: Number(id),
      name: classToken ? s.name : `${s.name} ${s.label}`,
      role: s.role,
    }));

/** Every class: token and display name, by name. */
export const CLASS_OPTIONS: { token: string; label: string }[] = [
  ...new Map(
    Object.values(specializationById).map((s) => [s.class, s.label] as const),
  ),
]
  .map(([token, label]) => ({ token, label }))
  .sort((a, b) => a.label.localeCompare(b.label));

/**
 * Swap a raider with the next one up (-1) or down (+1) in their group.
 * Orders are swapped when they are all different, else the group is
 * renumbered 1..n (ties would not show a move).
 */
export const moveOps = (
  plan: Pick<PlanData, 'rows'>,
  rowId: string,
  by: -1 | 1,
): CollabOp[] => {
  const group = groupedRows(plan).find((g) =>
    g.rows.some((r) => r.id === rowId),
  );
  if (!group) return [];
  const list = [...group.rows];
  const from = list.findIndex((r) => r.id === rowId);
  const to = from + by;
  if (to < 0 || to >= list.length) return [];
  const distinct = new Set(list.map((r) => r.row.order)).size === list.length;
  if (distinct)
    return [
      ...setRowField(list[from].id, 'order', list[to].row.order),
      ...setRowField(list[to].id, 'order', list[from].row.order),
    ];
  [list[from], list[to]] = [list[to], list[from]];
  return list.flatMap((r, i) =>
    r.row.order === i + 1 ? [] : setRowField(r.id, 'order', i + 1),
  );
};
