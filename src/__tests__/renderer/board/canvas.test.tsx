/** @jest-environment jsdom */

import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { BoardMap, BoardMapHandle } from '../../../renderer/board/BoardMap';
import type { Tool } from '../../../renderer/board/editing';
import { BoardData, BoardItem } from '../../../renderer/board/model';
import Overlay from '../../../renderer/board/Overlay';
import { drawn, placed, useCanvas } from '../../../renderer/board/useCanvas';
import type { CollabOp } from '../../../renderer/plans/model';
import { applyOps } from '../../../renderer/plans/sync';

jest.mock('../../../renderer/images', () => ({
  classImages: {},
  roleImages: {},
  specImages: {},
}));

// jsdom has none.
globalThis.structuredClone ??= (v: unknown) => JSON.parse(JSON.stringify(v));

const page = { title: 'One', phase: 'P1', pos: 1, text: '' };
const START: BoardData = {
  pages: { pone: page, ptwo: { ...page, pos: 2 } },
  items: {
    iboss: { phase: 'P1', kind: 'boss', x: 0.5, y: 0.5, z: 1 },
    iadd: { page: 'pone', kind: 'add', x: 0.25, y: 0.5, z: 2 },
    iline: {
      page: 'pone',
      kind: 'line',
      x: 0.1,
      y: 0.1,
      x2: 0.2,
      y2: 0.1,
      z: 3,
    },
  } as Record<string, BoardItem>,
  groups: {},
};

// The map is 800 x 450 on screen: one pixel is two units.
const now = {
  data: START,
  selected: [] as readonly string[],
  tool: null as Tool | null,
};
const sent: CollabOp[][] = [];
let show: (page?: string) => void = () => {};

const Board = ({ start, snap }: { start: Tool | null; snap: boolean }) => {
  const [data, setData] = React.useState(START);
  const [selected, select] = React.useState<readonly string[]>([]);
  const [tool, setTool] = React.useState(start);
  const [pageId, setPageId] = React.useState('pone');
  const map = React.useRef<BoardMapHandle>(null);
  const canvas = useCanvas(
    {
      data,
      pageId,
      people: {},
      send: (ops) => {
        if (ops.length) sent.push(ops);
        setData((d) => applyOps(d, ops));
      },
      tool,
      setTool,
      selected,
      select,
    },
    map,
    snap,
  );
  React.useEffect(() => {
    Object.assign(now, { data, selected, tool });
    show = (id = 'ptwo') => setPageId(id);
  });
  return (
    <BoardMap
      ref={map}
      data={canvas.data}
      pageId={pageId}
      people={{}}
      mine={{ cids: new Set(), gids: new Set() }}
      lit={false}
      picture={null}
      label="Map"
      onMapDown={canvas.onMapDown}
      onThingDown={canvas.onThingDown}
      overlay={
        <Overlay
          data={canvas.data}
          selected={selected}
          band={canvas.band}
          along={canvas.along}
          onHandleDown={canvas.onHandleDown}
        />
      }
    />
  );
};

const open = (tool: Tool | null = null, snap = false) => {
  sent.length = 0;
  const view = render(<Board start={tool} snap={snap} />);
  const svg = screen.getByRole('group');
  svg.getBoundingClientRect = () =>
    ({ left: 0, top: 0, width: 800, height: 450 }) as DOMRect;
  return { ...view, svg };
};
const pointer = (
  type: string,
  x: number,
  y: number,
  more: MouseEventInit = {},
) => new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, ...more });
const at = (id: string) =>
  document.querySelector(`[data-thing="${id}"]`) as Element;
const drag = (
  on: Element,
  from: [number, number],
  to: [number, number],
  more = {},
) => {
  fireEvent(on, pointer('pointerdown', ...from, more));
  fireEvent(window, pointer('pointermove', ...to, more));
  fireEvent(window, pointer('pointerup', ...to, more));
};
const press = (on: Element, x: number, y: number, more = {}) => {
  fireEvent(on, pointer('pointerdown', x, y, more));
  fireEvent(window, pointer('pointerup', x, y, more));
};

test('a press picks, a drag moves it as one change', () => {
  open();
  press(at('iadd'), 200, 225);
  expect(now.selected).toEqual(['iadd']);
  expect(sent).toEqual([]);
  drag(at('iadd'), [200, 225], [280, 270]);
  expect(sent).toHaveLength(1);
  expect(now.data.items.iadd).toMatchObject({ x: 0.35, y: 0.6 });
});

test('Shift adds, a press on one of several picks only that one, and they move together', () => {
  const { svg } = open();
  press(at('iadd'), 200, 225);
  press(at('iboss'), 400, 225, { shiftKey: true });
  expect(now.selected).toEqual(['iadd', 'iboss']);
  drag(at('iboss'), [400, 225], [480, 225]);
  expect(sent).toHaveLength(1);
  expect([now.data.items.iadd.x, now.data.items.iboss.x]).toEqual([0.35, 0.6]);
  press(at('iadd'), 280, 225);
  expect(now.selected).toEqual(['iadd']);
  press(svg, 700, 400);
  expect(now.selected).toEqual([]);
});

test('Escape and another page drop a drag', () => {
  open();
  fireEvent(at('iadd'), pointer('pointerdown', 200, 225));
  fireEvent(window, pointer('pointermove', 300, 225));
  fireEvent.keyDown(window, { key: 'Escape' });
  fireEvent(window, pointer('pointerup', 300, 225));
  expect(sent).toEqual([]);
  fireEvent(at('iadd'), pointer('pointerdown', 200, 225));
  fireEvent(window, pointer('pointermove', 300, 225));
  act(() => show());
  fireEvent(window, pointer('pointerup', 300, 225));
  expect(sent).toEqual([]);
});

test('a rubber band picks what is wholly inside', () => {
  const { svg } = open();
  drag(svg, [20, 20], [300, 320]);
  expect([...now.selected].sort()).toEqual(['iadd', 'iline']);
  expect(document.querySelector('[data-band]')).toBeNull();
  drag(svg, [390, 215], [420, 240], { shiftKey: true });
  expect(now.selected).toHaveLength(2);
});

test('a tool goes down where you press, also on a thing, and stays with Shift', () => {
  open({ kind: 'marker', mark: 1, x: 0.5, y: 0.5 });
  press(at('iboss'), 400, 225, { shiftKey: true });
  expect(now.tool).not.toBeNull();
  press(at('iboss'), 100, 90);
  expect(now.tool).toBeNull();
  const marks = Object.values(now.data.items).filter(
    (i) => i.kind === 'marker',
  );
  expect(marks).toMatchObject([
    { x: 0.5, y: 0.5, page: 'pone' },
    { x: 0.125, y: 0.2, page: 'pone' },
  ]);
  expect(now.selected).toHaveLength(1);
});

test('a shape is drawn by dragging, or put down with a press', () => {
  const { svg } = open({
    kind: 'circle',
    w: 0.12,
    color: 'red',
    x: 0.5,
    y: 0.5,
  });
  drag(svg, [400, 100], [480, 100], { shiftKey: true });
  press(svg, 200, 100);
  expect(
    Object.values(now.data.items).filter((i) => i.kind === 'circle'),
  ).toMatchObject([
    { x: 0.5, w: 0.2 },
    { x: 0.25, w: 0.12 },
  ]);
});

test('handles resize and turn as one change', () => {
  open();
  press(at('iboss'), 400, 225);
  const handle = (kind: string) =>
    document.querySelector(`[data-handle="${kind}"]`) as Element;
  drag(handle('turn'), [400, 130], [500, 226]);
  expect(now.data.items.iboss).toMatchObject({ rot: 90, x: 0.5 });
  drag(handle('size'), [430, 255], [445, 225]);
  expect(now.data.items.iboss).toMatchObject({ size: 0.2 });
  expect(sent).toHaveLength(2);
});

test('snaps to other things and shows the line; Alt does not', () => {
  open(null, true);
  fireEvent(at('iadd'), pointer('pointerdown', 200, 225));
  fireEvent(window, pointer('pointermove', 402, 300));
  expect(document.querySelector('[data-overlay] path')?.getAttribute('d')).toBe(
    'M800 0V900',
  );
  fireEvent(window, pointer('pointerup', 402, 300));
  expect(now.data.items.iadd).toMatchObject({ x: 0.5, y: 0.6667 });
  drag(at('iadd'), [400, 300], [403, 312], { altKey: true });
  expect(now.data.items.iadd).toMatchObject({ x: 0.5038, y: 0.6934 });
});

test('lines turn back at the edge; shapes are drawn from the press', () => {
  const tool: Tool = { kind: 'line', x: 0.5, y: 0.5, x2: 0.6, y2: 0.5 };
  // At the right edge a line turns back in.
  expect(placed(tool, { x: 1600, y: 450 })).toMatchObject({ x: 1, x2: 0.9 });
  expect(drawn(tool, { x: 0, y: 0 }, { x: 1600, y: 900 })).toMatchObject({
    x: 0,
    y: 0,
    x2: 1,
    y2: 1,
  });
  expect(
    drawn(
      { kind: 'cone', w: 0.2, angle: 60, x: 0, y: 0 },
      { x: 800, y: 450 },
      { x: 960, y: 450 },
    ),
  ).toMatchObject({ w: 0.1, rot: 90 });
});
