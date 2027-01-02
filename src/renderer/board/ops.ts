// [RoomFortyRecorder] Strategy board: the changes an officer makes, as ops for
// the shared document (docs/StrategyBoard.md). Pure; tested in ops.test.ts.
import type { CollabOp } from '../plans/model';
import {
  BOARD_LIMITS,
  BoardData,
  BoardGroup,
  BoardItem,
  BoardPage,
  isShared,
  sortedPages,
} from './model';

/**
 * Pasted text can hold characters nobody sees and the server refuses. Only the
 * fields called `text` have lines and tabs; elsewhere those become a space.
 */
const typed = (text: string, lines: boolean) => {
  const kept = text.replace(/\r\n?/g, '\n');
  return (lines ? kept : kept.replace(/[\t\n]+/g, ' ')).replace(
    // eslint-disable-next-line no-control-regex -- exactly these are taken out
    /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g,
    '',
  );
};
const tidy = (field: string, value: unknown): unknown => {
  if (typeof value === 'string') return typed(value, field === 'text');
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, v]) => [key, tidy(key, v)]),
  );
};
const set = (path: string[], value: unknown): CollabOp => ({
  op: 'set',
  path,
  value: tidy(path[path.length - 1], value),
});
const del = (path: string[]): CollabOp => ({ op: 'del', path });

/** `p`, `i` or `g` and 10 random letters. */
export const newId = (prefix: 'p' | 'i' | 'g') => {
  let id = prefix as string;
  while (id.length < 11) id += Math.random().toString(36).slice(2);
  return id.slice(0, 11);
};

/** 0 to 1, in steps too small to see. */
export const unit = (v: number) =>
  Math.round(Math.min(1, Math.max(0, v)) * 1e4) / 1e4;

/** A thing without its page or phase. */
type Loose<T> = T extends unknown ? Omit<T, 'page' | 'phase' | 'z'> : never;
export type NewItem = Loose<BoardItem>;
/** How far beside the thing a copy lies, in parts of the map. */
export const COPY_OFFSET = 0.02;

export type Place = { page: string } | { phase: string };

const entriesOf = (data: BoardData) => Object.entries(data.items);
const onPage = (data: BoardData, pageId: string) =>
  entriesOf(data).filter(([, item]) => item.page === pageId);
const sharedIn = (data: BoardData, phase: string) =>
  entriesOf(data).filter(([, item]) => isShared(item) && item.phase === phase);
const pagesIn = (data: BoardData, phase: string) =>
  Object.values(data.pages).filter((p) => p.phase === phase).length;
const topOf = (data: BoardData) =>
  Math.max(0, ...Object.values(data.items).map((i) => i.z));

const PLACED = ['page', 'phase', 'z'];
const loose = (item: BoardItem) =>
  Object.fromEntries(
    Object.entries(item).filter(([field]) => !PLACED.includes(field)),
  ) as NewItem;

/** How many more things fit on a page, or among a phase's shared things. */
export const roomOn = (data: BoardData, place: Place) =>
  BOARD_LIMITS.perPage -
  ('page' in place ? onPage(data, place.page) : sharedIn(data, place.phase))
    .length;

// ---- Pages -----------------------------------------------------------------------

/** A `pos` after page `after` (null: at the end), and the ops that make room for it. */
const posAfter = (
  data: BoardData,
  after: string | null,
): { pos: number; ops: CollabOp[] } => {
  const pages = sortedPages(data);
  const i = pages.findIndex(([id]) => id === after);
  const last = pages[pages.length - 1];
  if (i === -1 || i === pages.length - 1)
    return { pos: last ? Math.floor(last[1].pos) + 1 : 1, ops: [] };
  const a = pages[i][1].pos;
  const b = pages[i + 1][1].pos;
  const pos = (a + b) / 2;
  if (pos > a && pos < b && b - a > 1e-6) return { pos, ops: [] };
  // No room between two numbers any more: count again.
  return {
    pos: i + 1.5,
    ops: pages.map(([id], n) => set(['pages', id, 'pos'], n + 1)),
  };
};

/** A new page after `after`, in the same phase unless told otherwise. */
export const addPage = (
  data: BoardData,
  id: string,
  after: string | null,
  page: Partial<BoardPage> = {},
): CollabOp[] => {
  const pages = sortedPages(data);
  const near = (after && data.pages[after]) || pages[pages.length - 1]?.[1];
  const { pos, ops } = posAfter(data, after);
  return [
    ...ops,
    set(['pages', id], {
      title: '',
      phase: near?.phase ?? 'Phase 1',
      text: '',
      ...page,
      pos,
    }),
  ];
};

export const setPage = (
  id: string,
  field: 'title' | 'text' | 'pic',
  value: string | null,
): CollabOp[] => [
  value === null ? del(['pages', id, field]) : set(['pages', id, field], value),
];

/**
 * Put a page in a phase. The only page of a phase takes its shared things
 * along: to a new name that renames the phase; among other pages they become
 * this page's own, not everybody's.
 */
export const setPhase = (
  data: BoardData,
  id: string,
  phase: string,
): CollabOp[] => {
  const was = data.pages[id]?.phase;
  if (was === undefined || was === phase) return [];
  const along = pagesIn(data, was) === 1 ? sharedIn(data, was) : [];
  const joins = pagesIn(data, phase) > 0;
  if (along.length > roomOn(data, joins ? { page: id } : { phase })) return [];
  return [
    set(['pages', id, 'phase'], phase),
    ...along.map(([iid, item]) =>
      joins
        ? set(['items', iid], { ...loose(item), z: item.z, page: id })
        : set(['items', iid, 'phase'], phase),
    ),
  ];
};

/** Rename a phase on all its pages and shared things; none when they don't fit. */
export const renamePhase = (
  data: BoardData,
  from: string,
  to: string,
): CollabOp[] =>
  from === to || sharedIn(data, from).length > roomOn(data, { phase: to })
    ? []
    : [
        ...Object.entries(data.pages)
          .filter(([, p]) => p.phase === from)
          .map(([id]) => set(['pages', id, 'phase'], to)),
        ...sharedIn(data, from).map(([iid]) =>
          set(['items', iid, 'phase'], to),
        ),
      ];

/**
 * One place up (-1) or down (1). Next to a page of another phase it joins that
 * phase first: the list stays cut by phase.
 */
export const movePage = (
  data: BoardData,
  id: string,
  by: -1 | 1,
): CollabOp[] => {
  const pages = sortedPages(data);
  const i = pages.findIndex(([pid]) => pid === id);
  const other = pages[i + by];
  if (i === -1 || !other) return [];
  if (other[1].phase !== pages[i][1].phase)
    return setPhase(data, id, other[1].phase);
  if (other[1].pos === pages[i][1].pos) {
    const order = pages.map(([pid]) => pid);
    [order[i], order[i + by]] = [order[i + by], order[i]];
    return order.map((pid, n) => set(['pages', pid, 'pos'], n + 1));
  }
  return [
    set(['pages', id, 'pos'], other[1].pos),
    set(['pages', other[0], 'pos'], pages[i][1].pos),
  ];
};

/** A copy right after the page, with its own things (shared ones show there anyway). */
export const duplicatePage = (
  data: BoardData,
  id: string,
  copyId: string,
  makeId = () => newId('i'),
): CollabOp[] => {
  const page = data.pages[id];
  if (!page) return [];
  return [
    ...addPage(data, copyId, id, {
      ...page,
      title: page.title
        ? `${page.title} (copy)`.slice(0, BOARD_LIMITS.title)
        : '',
    }),
    ...onPage(data, id).map(([, item]) =>
      set(['items', makeId()], { ...item, page: copyId }),
    ),
  ];
};

/** A page with its things; a phase's last page takes the shared ones too. */
export const deletePage = (data: BoardData, id: string): CollabOp[] => {
  const page = data.pages[id];
  if (!page) return [];
  return [
    ...[
      ...onPage(data, id),
      ...(pagesIn(data, page.phase) === 1 ? sharedIn(data, page.phase) : []),
    ].map(([iid]) => del(['items', iid])),
    del(['pages', id]),
  ];
};

// ---- Things on the map ---------------------------------------------------------------

/** New things on top of everything, as many as fit. */
export const addItems = (
  data: BoardData,
  place: Place,
  items: NewItem[],
  makeId = () => newId('i'),
): { ids: string[]; ops: CollabOp[] } => {
  const top = topOf(data);
  const fits = items.slice(0, Math.max(0, roomOn(data, place)));
  const ids = fits.map(() => makeId());
  return {
    ids,
    ops: fits.map((item, i) =>
      set(['items', ids[i]], { ...item, ...place, z: top + i + 1 }),
    ),
  };
};

export const deleteItems = (ids: readonly string[]): CollabOp[] =>
  ids.map((id) => del(['items', id]));

/** Change fields of one thing; `undefined` takes an optional one off. */
export const patchItem = (
  data: BoardData,
  id: string,
  patch: Record<string, unknown>,
): CollabOp[] => {
  const item = data.items[id] as Record<string, unknown> | undefined;
  if (!item) return [];
  return Object.entries(patch).flatMap(([field, value]) => {
    if (item[field] === value) return [];
    return [
      value === undefined
        ? del(['items', id, field])
        : set(['items', id, field], value),
    ];
  });
};

/** Where things end up when moved together: as far as all of them stay on the map. */
export const movedBy = (
  data: BoardData,
  ids: readonly string[],
  dx: number,
  dy: number,
): Record<string, { x: number; y: number; x2?: number; y2?: number }> => {
  const items = ids.flatMap((id) =>
    data.items[id] ? [[id, data.items[id]] as const] : [],
  );
  const xs = items.flatMap(([, i]) => ('x2' in i ? [i.x, i.x2] : [i.x]));
  const ys = items.flatMap(([, i]) => ('y2' in i ? [i.y, i.y2] : [i.y]));
  const clamp = (d: number, all: number[]) =>
    Math.min(1 - Math.max(...all), Math.max(-Math.min(...all), d));
  if (!items.length) return {};
  const x = clamp(dx, xs);
  const y = clamp(dy, ys);
  return Object.fromEntries(
    items.map(([id, i]) => [
      id,
      {
        x: unit(i.x + x),
        y: unit(i.y + y),
        ...('x2' in i ? { x2: unit(i.x2 + x), y2: unit(i.y2 + y) } : {}),
      },
    ]),
  );
};

export const patchItems = (
  data: BoardData,
  patches: Record<string, Record<string, unknown>>,
): CollabOp[] =>
  Object.entries(patches).flatMap(([id, patch]) => patchItem(data, id, patch));

/** Copies of things, to put down again (`addItems`), a little lower right. */
export const copiesOf = (
  data: BoardData,
  ids: readonly string[],
  offset = 0,
): NewItem[] => {
  const moved = movedBy(data, ids, offset, offset);
  return ids
    .filter((id) => data.items[id])
    .sort((a, b) => data.items[a].z - data.items[b].z)
    .map((id) => ({ ...loose(data.items[id]), ...moved[id] }) as NewItem);
};

/** Copies beside the things themselves; of a shared thing a shared one. */
export const duplicateItems = (data: BoardData, ids: readonly string[]) => {
  const there = ids.filter((id) => data.items[id]);
  const add = (shared: boolean, place: (item: BoardItem) => Place) => {
    const of = there.filter((id) => isShared(data.items[id]) === shared);
    if (!of.length) return { ids: [], ops: [] };
    // All picked on one page, so in one place.
    return addItems(
      data,
      place(data.items[of[0]]),
      copiesOf(data, of, COPY_OFFSET),
    );
  };
  const own = add(false, (item) => ({ page: item.page as string }));
  const shared = add(true, (item) => ({ phase: item.phase as string }));
  return {
    ids: [...own.ids, ...shared.ids],
    ops: [...own.ops, ...shared.ops],
  };
};

/** Make things shared with their phase, or a page's own; set whole, as the server wants. */
export const placeItems = (
  data: BoardData,
  ids: readonly string[],
  place: Place,
): CollabOp[] =>
  ids.flatMap((id) => {
    const item = data.items[id];
    if (!item || ('page' in place ? item.page === place.page : isShared(item)))
      return [];
    return [set(['items', id], { ...loose(item), z: item.z, ...place })];
  });

/** To the front (1) or the back (-1), in the order they have. */
export const restack = (
  data: BoardData,
  ids: readonly string[],
  to: 1 | -1,
): CollabOp[] => {
  const zs = Object.values(data.items).map((i) => i.z);
  const order = ids
    .filter((id) => data.items[id])
    .sort((a, b) => data.items[a].z - data.items[b].z);
  const from =
    to === 1 ? Math.max(0, ...zs) + 1 : Math.min(0, ...zs) - order.length;
  return order.map((id, i) => set(['items', id, 'z'], from + i));
};

// ---- Groups --------------------------------------------------------------------------

export const addGroup = (id: string, group: BoardGroup): CollabOp[] => [
  set(['groups', id], group),
];

export const setGroup = <K extends keyof BoardGroup>(
  id: string,
  field: K,
  value: BoardGroup[K],
): CollabOp[] => [set(['groups', id, field], value)];

/** In or out. */
export const toggleInGroup = (
  data: BoardData,
  id: string,
  cid: string,
): CollabOp[] => {
  const who = data.groups[id]?.who;
  if (!who) return [];
  if (who.includes(cid))
    return setGroup(
      id,
      'who',
      who.filter((c) => c !== cid),
    );
  return who.length >= BOARD_LIMITS.inGroup
    ? []
    : setGroup(id, 'who', [...who, cid]);
};

/** A group and its chips on the map (in a text it shows as deleted). */
export const deleteGroup = (data: BoardData, id: string): CollabOp[] => [
  ...entriesOf(data)
    .filter(([, item]) => item.kind === 'group' && item.gid === id)
    .map(([iid]) => del(['items', iid])),
  del(['groups', id]),
];

// ---- The guide -----------------------------------------------------------------------

export const setShown = (on: boolean): CollabOp[] => [set(['shown'], on)];

/**
 * Everything of another guide, for one without pages. What deleted pages left
 * behind goes. Raiders don't see it yet.
 */
export const copyGuide = (from: BoardData, into: BoardData): CollabOp[] => [
  set(['shown'], false),
  ...Object.keys(into.items).map((id) => del(['items', id])),
  ...Object.keys(into.groups).map((id) => del(['groups', id])),
  ...Object.entries(from.groups).map(([id, g]) => set(['groups', id], g)),
  ...Object.entries(from.pages).map(([id, p]) => set(['pages', id], p)),
  // Not what a deleted page left behind: the server would refuse the batch.
  ...entriesOf(from)
    .filter(([, item]) => isShared(item) || from.pages[item.page as string])
    .map(([id, item]) => set(['items', id], item)),
];
