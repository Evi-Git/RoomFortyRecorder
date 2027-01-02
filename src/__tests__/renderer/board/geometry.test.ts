import * as geo from '../../../renderer/board/geometry';
import { BoardItem } from '../../../renderer/board/model';

const at = { page: 'p', x: 0.5, y: 0.5, z: 1 };
const thing = (rest: Record<string, unknown>) =>
  ({ ...at, ...rest }) as BoardItem;
const near = (a: geo.Point, x: number, y: number) => {
  expect(a.x).toBeCloseTo(x, 0);
  expect(a.y).toBeCloseTo(y, 0);
};

test('boxes: width of the map for shapes, height for icons', () => {
  expect(geo.boxOf(thing({ kind: 'circle', w: 0.1 }))).toMatchObject({
    x: 800,
    y: 450,
    w: 160,
    h: 160,
  });
  expect(geo.boxOf(thing({ kind: 'rect', w: 0.1, h: 0.2 }))).toMatchObject({
    w: 160,
    h: 180,
  });
  expect(
    geo.boxOf(thing({ kind: 'marker', mark: 1, size: 0.1 })),
  ).toMatchObject({ w: 90, h: 90 });
  // A cone points up from its tip, and turns around it.
  near(geo.boxOf(thing({ kind: 'cone', w: 0.1, angle: 60 })), 800, 370);
  near(
    geo.boxOf(thing({ kind: 'cone', w: 0.1, angle: 60, rot: 90 })),
    880,
    450,
  );
});

test('a rubber band takes what is wholly inside it', () => {
  const box = geo.boxOf(thing({ kind: 'circle', w: 0.1 }));
  expect(geo.isInside(box, { x: 900, y: 550 }, { x: 700, y: 350 })).toBe(true);
  expect(geo.isInside(box, { x: 750, y: 350 }, { x: 900, y: 550 })).toBe(false);
});

test('pulling a handle to where it is changes nothing', () => {
  [
    { kind: 'circle', w: 0.1 },
    { kind: 'donut', w: 0.2, inner: 0.5 },
    { kind: 'rect', w: 0.1, h: 0.2, rot: 30 },
    { kind: 'cone', w: 0.2, angle: 60, rot: 45 },
    { kind: 'cross', w: 0.05, rot: 15 },
    { kind: 'boss', size: 0.15, rot: 90 },
    { kind: 'raider', cid: 'h', size: 0.08 },
    { kind: 'text', text: 'two\nlines', size: 0.05, rot: 45 },
    { kind: 'arrow', x2: 0.7, y2: 0.6 },
  ].forEach((rest) => {
    const item = thing(rest);
    geo.handlesOf(item).forEach((h) => {
      Object.entries(geo.pullHandle(item, h.kind, h)).forEach(
        ([field, value]) => {
          const was = (item as Record<string, unknown>)[field] ?? 0;
          expect([rest.kind, h.kind, field, value]).toEqual([
            rest.kind,
            h.kind,
            field,
            expect.closeTo(was as number, 2),
          ]);
        },
      );
    });
  });
});

test('turning goes in steps of 15 degrees, or freely', () => {
  const boss = thing({ kind: 'boss' });
  expect(geo.pullHandle(boss, 'turn', { x: 800, y: 300 })).toEqual({ rot: 0 });
  expect(geo.pullHandle(boss, 'turn', { x: 900, y: 452 })).toEqual({ rot: 90 });
  expect(geo.pullHandle(boss, 'turn', { x: 700, y: 450 })).toEqual({
    rot: 270,
  });
  expect(geo.pullHandle(boss, 'turn', { x: 810, y: 350 }, true)).toEqual({
    rot: 6,
  });
});

test('sizes stay within what the server takes', () => {
  const circle = thing({ kind: 'circle', w: 0.1 });
  expect(geo.pullHandle(circle, 'size', { x: 800, y: 450 })).toEqual({
    w: 0.01,
  });
  expect(geo.pullHandle(circle, 'size', { x: 9000, y: 450 })).toEqual({ w: 1 });
  expect(
    geo.pullHandle(thing({ kind: 'line', x2: 1, y2: 1 }), 'end', {
      x: -5,
      y: 99999,
    }),
  ).toEqual({ x2: 0, y2: 1 });
});

test('snaps to another thing when near, else to the grid', () => {
  expect(geo.snapPoint({ x: 104, y: 211 }, [{ x: 107, y: 500 }])).toEqual({
    x: 107,
    y: 220,
    alongX: 107,
    alongY: undefined,
  });
  expect(geo.snapPoint({ x: 129, y: 9 }, [])).toMatchObject({ x: 120, y: 0 });
});
