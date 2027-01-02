// [RoomFortyRecorder] Strategy board: where things are on the map, in drawing
// units (MAP_W x MAP_H), for selecting, resizing and turning them. Pure;
// tested in geometry.test.ts.
import { BoardItem, clockText, MAP_H, MAP_W, sizeOf } from './model';
import { unit } from './ops';

export type Point = { x: number; y: number };
/** A box around its middle, turned by `rot` degrees. */
export type Box = Point & { w: number; h: number; rot: number };

export const centreOf = (item: BoardItem): Point => ({
  x: item.x * MAP_W,
  y: item.y * MAP_H,
});

const turn = (p: Point, deg: number): Point => {
  const a = (deg * Math.PI) / 180;
  return {
    x: p.x * Math.cos(a) - p.y * Math.sin(a),
    y: p.x * Math.sin(a) + p.y * Math.cos(a),
  };
};

const rotOf = (item: BoardItem) => ('rot' in item ? (item.rot ?? 0) : 0);

/** Roughly how wide a line of text is. */
export const textWidth = (text: string, fontSize: number) =>
  Math.max(1, text.length) * fontSize * 0.58;

/**
 * The box a thing fills. Texts are measured by their length, near enough for
 * an outline. `groupName`: a group chip is as wide as its name.
 */
export const boxOf = (item: BoardItem, groupName = ''): Box => {
  const c = centreOf(item);
  const rot = rotOf(item);
  switch (item.kind) {
    case 'circle':
    case 'donut':
      return { ...c, w: item.w * MAP_W, h: item.w * MAP_W, rot: 0 };
    case 'cross':
      return { ...c, w: item.w * MAP_W, h: item.w * MAP_W, rot };
    case 'rect':
      return { ...c, w: item.w * MAP_W, h: item.h * MAP_H, rot };
    case 'cone': {
      const length = item.w * MAP_W;
      const half = Math.min(90, item.angle / 2);
      const wide = Math.max(20, 2 * length * Math.sin((half * Math.PI) / 180));
      const back =
        item.angle > 180 ? -length * Math.cos((item.angle * Math.PI) / 360) : 0;
      // Up from the tip (and behind it, when wider than half a turn).
      const mid = turn({ x: 0, y: (back - length) / 2 }, rot);
      return { x: c.x + mid.x, y: c.y + mid.y, w: wide, h: length + back, rot };
    }
    case 'arrow':
    case 'line': {
      const x2 = item.x2 * MAP_W;
      const y2 = item.y2 * MAP_H;
      return {
        x: (c.x + x2) / 2,
        y: (c.y + y2) / 2,
        w: Math.max(20, Math.abs(x2 - c.x)),
        h: Math.max(20, Math.abs(y2 - c.y)),
        rot: 0,
      };
    }
    case 'text': {
      const font = sizeOf(item) * MAP_H;
      const lines = item.text.split('\n');
      return {
        ...c,
        w: Math.max(...lines.map((l) => textWidth(l, font))) + font * 0.5,
        h: lines.length * font * 1.2,
        rot,
      };
    }
    case 'group': {
      // As Things.tsx draws it.
      const size = sizeOf(item) * MAP_H;
      const font = Math.max(20, size * 0.45);
      const h = Math.max(size, font * 1.6);
      return { ...c, w: textWidth(groupName, font) + h + font, h, rot: 0 };
    }
    case 'clock': {
      const font = Math.max(20, sizeOf(item) * MAP_H * 0.7);
      const w = font + 8 + textWidth(clockText(item.t), font);
      return { ...c, w, h: font * 1.3, rot: 0 };
    }
    default: {
      const d = sizeOf(item) * MAP_H;
      return { ...c, w: d, h: d, rot: 0 };
    }
  }
};

export const cornersOf = (box: Box): Point[] =>
  [
    { x: -box.w / 2, y: -box.h / 2 },
    { x: box.w / 2, y: -box.h / 2 },
    { x: box.w / 2, y: box.h / 2 },
    { x: -box.w / 2, y: box.h / 2 },
  ].map((p) => {
    const t = turn(p, box.rot);
    return { x: box.x + t.x, y: box.y + t.y };
  });

/** Is the thing's box wholly inside the rectangle between two points? */
export const isInside = (box: Box, a: Point, b: Point) =>
  cornersOf(box).every(
    (p) =>
      p.x >= Math.min(a.x, b.x) - 0.5 &&
      p.x <= Math.max(a.x, b.x) + 0.5 &&
      p.y >= Math.min(a.y, b.y) - 0.5 &&
      p.y <= Math.max(a.y, b.y) + 0.5,
  );

// ---- Handles ------------------------------------------------------------------------

export type Handle = Point & {
  /** `end`: a line's end. `start`: its start. */
  kind: 'size' | 'turn' | 'start' | 'end';
};

const TURNS = ['boss', 'add', 'text', 'rect', 'cone', 'cross'];
const TURN_GAP = 46;

/** What can be pulled on one selected thing. */
export const handlesOf = (item: BoardItem, groupName = ''): Handle[] => {
  if (item.kind === 'arrow' || item.kind === 'line')
    return [
      { kind: 'start', ...centreOf(item) },
      { kind: 'end', x: item.x2 * MAP_W, y: item.y2 * MAP_H },
    ];
  const c = centreOf(item);
  const rot = rotOf(item);
  const at = (p: Point): Point => {
    const t = turn(p, rot);
    return { x: c.x + t.x, y: c.y + t.y };
  };
  const box = boxOf(item, groupName);
  const turned = TURNS.includes(item.kind);
  if (item.kind === 'cone') {
    const length = item.w * MAP_W;
    return [
      { kind: 'size', ...at({ x: 0, y: -length }) },
      { kind: 'turn', ...at({ x: 0, y: -length - TURN_GAP }) },
    ];
  }
  const size: Handle = {
    kind: 'size',
    ...(turned
      ? at({ x: box.w / 2, y: box.h / 2 })
      : { x: c.x + box.w / 2, y: c.y + box.h / 2 }),
  };
  return turned
    ? [
        size,
        {
          kind: 'turn',
          ...at({ x: 0, y: -box.h / 2 - TURN_GAP }),
        },
      ]
    : [size];
};

const clampSize = (v: number, min = 0.01, max = 1) =>
  Math.round(Math.min(max, Math.max(min, v)) * 1e4) / 1e4;

/** The degrees from a thing to the pointer, 0 is up, in steps of `step`. */
export const angleTo = (from: Point, to: Point, step = 1) => {
  const deg = (Math.atan2(to.x - from.x, from.y - to.y) * 180) / Math.PI;
  return (((Math.round(deg / step) * step) % 360) + 360) % 360;
};

/** What pulling a handle to `to` changes. `fine`: no steps of 15 degrees. */
export const pullHandle = (
  item: BoardItem,
  handle: Handle['kind'],
  to: Point,
  fine = false,
): Record<string, number> => {
  const c = centreOf(item);
  if (handle === 'start')
    return { x: unit(to.x / MAP_W), y: unit(to.y / MAP_H) };
  if (handle === 'end')
    return { x2: unit(to.x / MAP_W), y2: unit(to.y / MAP_H) };
  if (handle === 'turn') return { rot: angleTo(c, to, fine ? 1 : 15) };
  const away = turn({ x: to.x - c.x, y: to.y - c.y }, -rotOf(item));
  const reach = Math.max(Math.abs(away.x), Math.abs(away.y));
  switch (item.kind) {
    case 'rect':
      return {
        w: clampSize((2 * Math.abs(away.x)) / MAP_W),
        h: clampSize((2 * Math.abs(away.y)) / MAP_H),
      };
    case 'cone':
      return { w: clampSize(Math.hypot(away.x, away.y) / MAP_W) };
    case 'circle':
    case 'donut':
    case 'cross':
      return { w: clampSize((2 * reach) / MAP_W) };
    case 'text':
      // Its height follows how far down the corner is pulled.
      return {
        size: clampSize(
          (2 * Math.abs(away.y)) / (item.text.split('\n').length * 1.2 * MAP_H),
          0.015,
          0.4,
        ),
      };
    case 'group':
    case 'clock':
      return { size: clampSize((2 * Math.abs(away.y)) / MAP_H, 0.02, 0.3) };
    default:
      return { size: clampSize((2 * reach) / MAP_H, 0.02, 0.6) };
  }
};

// ---- Snapping -------------------------------------------------------------------------

/** Steps of the grid, in units. */
export const SNAP = 20;
const NEAR = 9;

export type Snapped = Point & {
  /** In line with another thing: where to draw the guide. */
  alongX?: number;
  alongY?: number;
};

const snapAxis = (
  v: number,
  others: number[],
): [number, number | undefined] => {
  let best: number | undefined;
  for (const o of others)
    if (
      Math.abs(o - v) <= NEAR &&
      (best === undefined || Math.abs(o - v) < Math.abs(best - v))
    )
      best = o;
  return best === undefined
    ? [Math.round(v / SNAP) * SNAP, undefined]
    : [best, best];
};

/** To the middle of another thing when it is near, else to the grid. */
export const snapPoint = (p: Point, others: readonly Point[]): Snapped => {
  const [x, alongX] = snapAxis(
    p.x,
    others.map((o) => o.x),
  );
  const [y, alongY] = snapAxis(
    p.y,
    others.map((o) => o.y),
  );
  return { x, y, alongX, alongY };
};
