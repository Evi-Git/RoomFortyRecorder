// [RoomFortyRecorder] Strategy board: what presses on the map do while editing:
// put down the tool in hand, pick, move, resize, turn, draw a shape or a
// rubber band. Nothing is saved until the button is released.
import React from 'react';
import type { BoardMapHandle } from './BoardMap';
import type { Editing } from './editing';
import {
  boxOf,
  centreOf,
  Handle,
  isInside,
  Point,
  pullHandle,
  Snapped,
  snapPoint,
} from './geometry';
import { BoardData, BoardItem, itemsOn, MAP_H, MAP_W } from './model';
import { addItems, movedBy, NewItem, patchItems, unit } from './ops';

type Patches = Record<string, Record<string, number>>;

type Gesture =
  | { kind: 'move'; id: string; ids: string[]; from: Point }
  | { kind: 'pull'; id: string; handle: Handle['kind'] }
  | { kind: 'draw'; tool: NewItem; from: Point }
  | { kind: 'band'; from: Point; keep: readonly string[] };

/** What is on screen during a gesture, before it is saved. */
type Draft = {
  patches?: Patches;
  drawn?: NewItem;
  band?: [Point, Point];
  /** Lines through what it snapped to. */
  along?: { x?: number; y?: number };
};

/** Screen pixels before a press counts as a drag. */
const SLOP = 4;
/** An arrow key held this long without a repeat is let go. */
const NUDGE_MS = 700;
/** Shapes you draw by dragging. */
const DRAWN = ['circle', 'donut', 'cone', 'rect', 'cross', 'arrow', 'line'];

/** A tool put down at a point. */
export const placed = (tool: NewItem, at: Point): NewItem => {
  const x = unit(at.x / MAP_W);
  const y = unit(at.y / MAP_H);
  if (!('x2' in tool)) return { ...tool, x, y };
  // Its far end keeps its distance, turned back in at the edge.
  const dx = tool.x2 - tool.x;
  const dy = tool.y2 - tool.y;
  return {
    ...tool,
    x,
    y,
    x2: unit(x + dx > 1 ? x - dx : x + dx),
    y2: unit(y + dy),
  };
};

/** A tool drawn from one point to another. */
export const drawn = (tool: NewItem, from: Point, to: Point): NewItem => {
  const reach = Math.hypot(to.x - from.x, to.y - from.y);
  const size = (v: number) => Math.min(1, Math.max(0.01, unit(v)));
  switch (tool.kind) {
    case 'arrow':
    case 'line':
      return {
        ...placed(tool, from),
        x2: unit(to.x / MAP_W),
        y2: unit(to.y / MAP_H),
      } as NewItem;
    case 'rect':
      return {
        ...placed(tool, { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }),
        w: size(Math.abs(to.x - from.x) / MAP_W),
        h: size(Math.abs(to.y - from.y) / MAP_H),
      } as NewItem;
    case 'cone': {
      const { rot } = pullHandle(placed(tool, from) as BoardItem, 'turn', to);
      return { ...placed(tool, from), w: size(reach / MAP_W), rot } as NewItem;
    }
    default:
      // From the middle out.
      return {
        ...placed(tool, from),
        w: size((2 * reach) / MAP_W),
      } as NewItem;
  }
};

const withPatches = (data: BoardData, patches: Patches): BoardData => {
  const items = { ...data.items };
  Object.entries(patches).forEach(([id, patch]) => {
    if (items[id]) items[id] = { ...items[id], ...patch } as BoardItem;
  });
  return { ...data, items };
};

const samePoint = (a: Snapped) => ({ x: a.alongX, y: a.alongY });

export const useCanvas = (
  editing: Editing,
  map: React.RefObject<BoardMapHandle | null>,
  snap: boolean,
) => {
  const { data, pageId, tool, selected } = editing;
  const [draft, setDraft] = React.useState<Draft | null>(null);
  // The window's listeners during a gesture read the newest of everything.
  const now = React.useRef({ ...editing, snap });
  React.useEffect(() => {
    now.current = { ...editing, snap };
  });
  const stop = React.useRef<(() => void) | null>(null);

  // Arrow keys: a held key is one change, saved when it is let go.
  const nudged = React.useRef({ ids: [] as readonly string[], dx: 0, dy: 0 });
  const nudgeTimer = React.useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const settle = React.useCallback(() => {
    clearTimeout(nudgeTimer.current);
    const { ids, dx, dy } = nudged.current;
    if (!ids.length) return;
    nudged.current = { ids: [], dx: 0, dy: 0 };
    setDraft(null);
    const { data: d, send } = now.current;
    send(patchItems(d, movedBy(d, ids, dx, dy)));
  }, []);
  /** Move what is picked by parts of the map. */
  const nudge = (dx: number, dy: number) => {
    const was = nudged.current;
    const next = { ids: selected, dx: was.dx + dx, dy: was.dy + dy };
    nudged.current = next;
    setDraft({ patches: movedBy(data, next.ids, next.dx, next.dy) });
    clearTimeout(nudgeTimer.current);
    nudgeTimer.current = setTimeout(settle, NUDGE_MS);
  };
  // Another page or the end of editing drops a gesture.
  React.useLayoutEffect(
    () => () => {
      settle();
      stop.current?.();
    },
    [pageId, settle],
  );

  const pointAt = (clientX: number, clientY: number): Point | null => {
    const at = map.current?.toMap(clientX, clientY);
    return at ? { x: at.x * MAP_W, y: at.y * MAP_H } : null;
  };

  /** Alt: no snapping for now. */
  const snapped = (p: Point, free: boolean, except: readonly string[] = []) => {
    const { data: d, pageId: page, snap: on } = now.current;
    if (!on || free) return p as Snapped;
    return snapPoint(
      p,
      itemsOn(d, page)
        .filter(([id]) => !except.includes(id))
        .map(([, item]) => centreOf(item)),
    );
  };

  const putDown = (item: NewItem, keepTool: boolean) => {
    const { data: d, pageId: page, send, select, setTool } = now.current;
    const { ids, ops } = addItems(d, { page }, [item]);
    // A full page: the tool stays in hand, and the editor says why.
    if (!ids.length) return;
    send(ops);
    select(ids);
    if (!keepTool) setTool(null);
  };

  const draftOf = (
    g: Gesture,
    to: Point,
    e: { altKey: boolean; shiftKey: boolean },
  ): Draft => {
    const { data: d, pageId: page } = now.current;
    if (g.kind === 'move') {
      const lead = d.items[g.id];
      if (!lead) return {};
      const start = centreOf(lead);
      const at = snapped(
        { x: start.x + to.x - g.from.x, y: start.y + to.y - g.from.y },
        e.altKey,
        g.ids,
      );
      return {
        patches: movedBy(
          d,
          g.ids,
          (at.x - start.x) / MAP_W,
          (at.y - start.y) / MAP_H,
        ),
        along: samePoint(at),
      };
    }
    if (g.kind === 'pull') {
      const item = d.items[g.id];
      if (!item) return {};
      const end = g.handle === 'start' || g.handle === 'end';
      const at: Snapped = end ? snapped(to, e.altKey, [g.id]) : to;
      return {
        patches: { [g.id]: pullHandle(item, g.handle, at, e.altKey) },
        along: samePoint(at),
      };
    }
    if (g.kind === 'draw') {
      const at = snapped(to, e.altKey);
      return { drawn: drawn(g.tool, g.from, at), along: samePoint(at) };
    }
    const inside = itemsOn(d, page)
      .filter(([, item]) =>
        isInside(
          boxOf(
            item,
            item.kind === 'group' ? d.groups[item.gid]?.name : undefined,
          ),
          g.from,
          to,
        ),
      )
      .map(([id]) => id);
    now.current.select([...new Set([...g.keep, ...inside])]);
    return { band: [g.from, to] };
  };

  const begin = (
    e: React.PointerEvent,
    gesture: Gesture,
    /** A press that didn't become a drag. */
    onClick?: () => void,
  ) => {
    settle();
    stop.current?.();
    const start = { x: e.clientX, y: e.clientY };
    const pointer = e.pointerId;
    let moving = false;
    let last: Draft | null = null;
    const onMove = (m: PointerEvent) => {
      if (m.pointerId !== pointer) return;
      if (
        !moving &&
        Math.hypot(m.clientX - start.x, m.clientY - start.y) < SLOP
      )
        return;
      moving = true;
      const to = pointAt(m.clientX, m.clientY);
      if (!to) return;
      last = draftOf(gesture, to, m);
      setDraft(last);
    };
    const end = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', end);
      window.removeEventListener('keydown', onKey, true);
      stop.current = null;
      setDraft(null);
    };
    const onUp = (u: PointerEvent) => {
      if (u.pointerId !== pointer) return;
      end();
      if (!moving) onClick?.();
      else if (last?.patches) {
        now.current.send(patchItems(now.current.data, last.patches));
      } else if (last?.drawn) putDown(last.drawn, u.shiftKey);
    };
    // Escape drops what is being dragged, and nothing else.
    const onKey = (k: KeyboardEvent) => {
      if (k.key !== 'Escape') return;
      k.preventDefault();
      k.stopImmediatePropagation();
      end();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', end);
    window.addEventListener('keydown', onKey, true);
    stop.current = end;
  };

  /** Drops what the mouse is at; false when it is at nothing. */
  const letGo = () => {
    const busy = !!stop.current;
    stop.current?.();
    return busy;
  };

  /** With a tool in hand a press puts it down, also on top of a thing. */
  const applyTool = (e: React.PointerEvent, held: NewItem) => {
    const at = pointAt(e.clientX, e.clientY);
    if (!at) return;
    const from = snapped(at, e.altKey);
    const keep = e.shiftKey;
    const click = () => putDown(placed(held, from), keep);
    if (DRAWN.includes(held.kind))
      begin(e, { kind: 'draw', tool: held, from }, click);
    else click();
  };

  const onMapDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    if (tool) {
      applyTool(e, tool);
      return;
    }
    const from = pointAt(e.clientX, e.clientY);
    if (!from) return;
    const keep = e.shiftKey || e.ctrlKey ? selected : [];
    begin(e, { kind: 'band', from, keep }, () => editing.select(keep));
  };

  const onThingDown = (id: string, e: React.PointerEvent) => {
    if (e.button !== 0) return;
    if (tool) {
      applyTool(e, tool);
      return;
    }
    const more = e.shiftKey || e.ctrlKey;
    const has = selected.includes(id);
    const ids = has ? [...selected] : more ? [...selected, id] : [id];
    if (!has) editing.select(ids);
    const from = pointAt(e.clientX, e.clientY);
    if (!from) return;
    begin(e, { kind: 'move', id, ids, from }, () => {
      // A press on one of several: only that one, or without it.
      if (has)
        now.current.select(more ? selected.filter((s) => s !== id) : [id]);
    });
  };

  const onHandleDown = (handle: Handle['kind'], e: React.PointerEvent) => {
    if (e.button !== 0 || selected.length !== 1) return;
    e.stopPropagation();
    begin(e, { kind: 'pull', id: selected[0], handle });
  };

  /** Dropped from the palette. */
  const dropAt = (clientX: number, clientY: number) => {
    const at = pointAt(clientX, clientY);
    if (at && tool && at.x >= 0 && at.y >= 0 && at.x <= MAP_W && at.y <= MAP_H)
      putDown(placed(tool, snapped(at, false)), false);
  };

  /** Without a mouse: what is in hand goes to the middle of the map. */
  const putInMiddle = () => {
    if (tool) putDown(placed(tool, { x: MAP_W / 2, y: MAP_H / 2 }), false);
  };

  const shown = draft?.patches ? withPatches(data, draft.patches) : data;
  return {
    /** The guide as it looks during a drag. */
    data: draft?.drawn
      ? {
          ...shown,
          items: {
            ...shown.items,
            idrawing: { ...draft.drawn, page: pageId, z: 1e9 } as BoardItem,
          },
        }
      : shown,
    band: draft?.band ?? null,
    along: draft?.along ?? null,
    onMapDown,
    onThingDown,
    onHandleDown,
    dropAt,
    putInMiddle,
    nudge,
    settle,
    letGo,
  };
};
