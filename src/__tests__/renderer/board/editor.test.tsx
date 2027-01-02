/** @jest-environment jsdom */

import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import BoardEditor from '../../../renderer/board/BoardEditor';
import { BoardData, BoardItem } from '../../../renderer/board/model';
import type { CollabOp } from '../../../renderer/plans/model';
import { applyOps, inverseOps } from '../../../renderer/plans/sync';
import type { SharedDoc } from '../../../renderer/plans/usePlanDoc';

jest.mock('../../../renderer/images', () => ({
  classImages: {},
  roleImages: {},
  specImages: {},
}));
jest.mock('../../../renderer/plans/api', () => ({}));
const mockUpload = jest.fn();
jest.mock('../../../renderer/board/api', () => ({
  uploadPicture: (base64: string) => mockUpload(base64),
}));
jest.mock('../../../renderer/board/picture', () => ({
  ...jest.requireActual('../../../renderer/board/picture'),
  preparePicture: async () => ({ base64: 'AAAA' }),
}));
globalThis.structuredClone ??= <T,>(v: T): T => JSON.parse(JSON.stringify(v));

const page = { title: 'One', phase: 'P1', pos: 1, text: '' };
const START: BoardData = {
  pages: { pone12345: page, ptwo12345: { ...page, title: 'Two', pos: 2 } },
  items: {
    iboss1234: { phase: 'P1', kind: 'boss', x: 0.5, y: 0.5, z: 1 },
    iadd12345: { page: 'pone12345', kind: 'add', x: 0.25, y: 0.5, z: 2 },
  } as Record<string, BoardItem>,
  groups: {},
};

let data = START;
let sends = 0;

const Editor = () => {
  const [now, setNow] = React.useState(START);
  const [past, setPast] = React.useState<CollabOp[][]>([]);
  const [pageId, setPageId] = React.useState('pone12345');
  React.useEffect(() => {
    data = now;
  });
  const doc = {
    data: now,
    canUndo: past.length > 0,
    canRedo: false,
    send: (ops: CollabOp[]) => {
      sends += 1;
      setPast([...past, inverseOps(now, ops)]);
      setNow(applyOps(now, ops));
    },
    undo: () => {
      if (!past.length) return;
      setNow(applyOps(now, past[past.length - 1]));
      setPast(past.slice(0, -1));
    },
    redo: jest.fn(),
  } as unknown as SharedDoc<BoardData>;
  return (
    <BoardEditor
      guideId="9001-16"
      doc={doc}
      pageId={pageId}
      people={{}}
      picture={null}
      onOpen={(id) => id && setPageId(id)}
    />
  );
};

const open = () => {
  sends = 0;
  render(<Editor />);
  const svg = screen.getByRole('group', { name: /^Map of/ });
  svg.getBoundingClientRect = () =>
    ({ left: 0, top: 0, width: 800, height: 450 }) as DOMRect;
};
const pick = (id: string, more: MouseEventInit = {}) => {
  const on = document.querySelector(`[data-thing="${id}"]`) as Element;
  const press = (type: string) =>
    new MouseEvent(type, { bubbles: true, clientX: 1, clientY: 1, ...more });
  fireEvent(on, press('pointerdown'));
  fireEvent(window, press('pointerup'));
};
const key = (k: string, more = {}) => {
  const left = fireEvent.keyDown(document.body, { key: k, ...more });
  fireEvent.keyUp(document.body, { key: k });
  return left;
};
const ctrl = { ctrlKey: true };
const count = (kind: string) =>
  Object.values(data.items).filter((i) => i.kind === kind).length;

test('arrow keys move what is picked; Delete and Ctrl+Z take away and bring back', () => {
  open();
  pick('iadd12345');
  // The page's own arrow keys must not turn the page too.
  expect(key('ArrowRight')).toBe(false);
  key('ArrowDown', { shiftKey: true });
  expect(data.items.iadd12345).toMatchObject({ x: 0.2525, y: 0.525 });
  key('Delete');
  expect(data.items.iadd12345).toBeUndefined();
  key('z', ctrl);
  expect(data.items.iadd12345).toMatchObject({ x: 0.2525 });
  expect(sends).toBe(3);
});

test('nothing picked: arrow keys are left alone', () => {
  open();
  expect(key('ArrowRight')).toBe(true);
  expect(key('Delete')).toBe(true);
  expect(sends).toBe(0);
});

test('a copy of a shared thing is shared, and both copies are one step', () => {
  open();
  key('a', ctrl);
  key('d', ctrl);
  expect(sends).toBe(1);
  expect([count('boss'), count('add')]).toEqual([2, 2]);
  const bosses = Object.values(data.items).filter((i) => i.kind === 'boss');
  expect(bosses.every((b) => b.phase === 'P1' && !b.page)).toBe(true);
  key('z', ctrl);
  expect(data).toEqual(START);
});

test('keys in a text field stay there', () => {
  open();
  pick('iadd12345');
  const field = screen.getByRole('textbox', { name: 'Page name' });
  field.focus();
  fireEvent.keyDown(field, { key: 'Delete' });
  fireEvent.keyDown(field, { key: 'z', ...ctrl });
  expect(data).toEqual(START);
});

const clipboard = (type: string, clipboardData: unknown) => {
  const e = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(e, { clipboardData });
  return e;
};

test('copy on one page, paste on another', () => {
  open();
  pick('iadd12345');
  const types: string[] = [];
  fireEvent(
    window,
    clipboard('copy', { setData: (t: string) => types.push(t) }),
  );
  fireEvent.click(screen.getByRole('button', { name: /^2 ?Two$/ }));
  const inHand = { types, items: [], files: [], getData: () => '' };
  fireEvent(window, clipboard('paste', inHand));
  const adds = Object.values(data.items).filter((i) => i.kind === 'add');
  expect(adds.map((i) => i.page).sort()).toEqual(['pone12345', 'ptwo12345']);
});

test('a pasted picture goes on the page', async () => {
  open();
  mockUpload.mockResolvedValue({ ok: true, data: { pic: 'new.webp' } });
  const file = new File(['x'], 'map.png', { type: 'image/png' });
  fireEvent(
    window,
    clipboard('paste', {
      types: ['Files'],
      files: [file],
      items: [{ kind: 'file', type: 'image/png', getAsFile: () => file }],
      getData: () => '',
    }),
  );
  await React.act(async () => {});
  await React.act(async () => {});
  expect(mockUpload).toHaveBeenCalledWith('AAAA');
  expect(data.pages.pone12345.pic).toBe('new.webp');
});

test('without a mouse: step through the things, and put one in the middle', () => {
  open();
  const picked = () => screen.getByRole('status').textContent;
  key('n');
  expect(picked()).toBe('Picked: Boss');
  key('n');
  expect(picked()).toBe('Picked: Add');
  key('n');
  expect(picked()).toBe('Picked: Boss');
  key('N', { shiftKey: true });
  expect(picked()).toBe('Picked: Add');
  key('Escape');
  key('p');
  expect(sends).toBe(0);
  fireEvent.click(screen.getByText('Shapes & icons'));
  fireEvent.click(screen.getByRole('button', { name: 'Skull marker' }));
  key('p');
  const marker = Object.values(data.items).find((i) => i.kind === 'marker');
  expect(marker).toMatchObject({ x: 0.5, y: 0.5, page: 'pone12345' });
  expect(picked()).toBe('Picked: Skull marker');
  // Picking with a key puts away what was in hand: its properties show.
  for (const press of [() => key('n'), () => key('a', ctrl)]) {
    fireEvent.click(screen.getByText('Shapes & icons'));
    key('Escape');
    fireEvent.click(screen.getByRole('button', { name: 'Skull marker' }));
    press();
    expect(screen.getByLabelText('Selected things')).toBeTruthy();
  }
});

test('the keys are listed', () => {
  open();
  fireEvent.click(screen.getByRole('button', { name: 'Keys' }));
  expect(screen.getByText('Undo or redo my own changes')).toBeTruthy();
});

test('a copy put down on its own page lies beside the thing', () => {
  open();
  pick('iadd12345');
  fireEvent(window, clipboard('copy', { setData: () => {} }));
  const types = ['application/x-room-forty-board'];
  const inHand = { types, items: [], files: [], getData: () => '' };
  fireEvent(window, clipboard('paste', inHand));
  const adds = Object.values(data.items).filter((i) => i.kind === 'add');
  expect(adds.map((i) => i.x).sort()).toEqual([0.25, 0.27]);
  fireEvent(window, clipboard('paste', inHand));
  const xs = Object.values(data.items).filter((i) => i.kind === 'add');
  expect(xs.map((i) => i.x).sort()).toEqual([0.25, 0.27, 0.29]);
});

test('an arrow key whose release we miss is saved after a moment', () => {
  jest.useFakeTimers();
  open();
  pick('iadd12345');
  fireEvent.keyDown(document.body, { key: 'ArrowRight' });
  expect(sends).toBe(0);
  React.act(() => {
    jest.advanceTimersByTime(800);
  });
  expect(sends).toBe(1);
  jest.useRealTimers();
});

test('the keys still work after picking a color', () => {
  open();
  fireEvent.click(screen.getByText('Shapes & icons'));
  pick('iadd12345');
  const box = document.createElement('input');
  box.type = 'radio';
  document.body.append(box);
  box.focus();
  // The arrows pick the next color there.
  fireEvent.keyDown(box, { key: 'ArrowRight' });
  fireEvent.keyUp(box, { key: 'ArrowRight' });
  expect(sends).toBe(0);
  fireEvent.keyDown(box, { key: 'Delete' });
  expect(data.items.iadd12345).toBeUndefined();
  fireEvent.keyDown(box, { key: 'z', ...ctrl });
  expect(data.items.iadd12345).toBeTruthy();
  box.remove();
});

test('a full page says so and keeps the tool', () => {
  const was = START.items;
  START.items = Object.fromEntries(
    Array.from({ length: 150 }, (_, i) => [
      `ifull${1000 + i}`,
      { page: 'pone12345', kind: 'add', x: 0.5, y: 0.5, z: i },
    ]),
  ) as typeof START.items;
  open();
  fireEvent.click(screen.getByText('Shapes & icons'));
  const skull = screen.getByRole('button', { name: 'Skull marker' });
  fireEvent.click(skull);
  expect(screen.getByRole('alert').textContent).toContain('full');
  pick('ifull1000');
  expect(sends).toBe(0);
  expect(
    screen
      .getByRole('button', { name: 'Skull marker' })
      .getAttribute('aria-pressed'),
  ).toBe('true');
  key('Escape');
  expect(screen.queryByRole('alert')).toBeNull();
  pick('ifull1000');
  key('d', ctrl);
  expect(sends).toBe(0);
  expect(screen.getByRole('alert').textContent).toContain('full');
  // The next page has room.
  fireEvent.click(screen.getByRole('button', { name: /^2 ?Two$/ }));
  expect(screen.queryByRole('alert')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /^1 ?One$/ }));
  pick('ifull1000');
  expect(screen.queryByRole('alert')).toBeNull();
  const types: string[] = [];
  fireEvent(
    window,
    clipboard('copy', { setData: (type: string) => types.push(type) }),
  );
  fireEvent(
    window,
    clipboard('paste', { types, items: [], files: [], getData: () => '' }),
  );
  expect(sends).toBe(0);
  expect(screen.getByRole('alert').textContent).toContain('full');
  START.items = was;
});

test('Escape drops a drag before it moved, and closes a menu, on its own', async () => {
  open();
  pick('iadd12345');
  const label = () => screen.queryByLabelText('Selected things');
  expect(label()).toBeTruthy();
  const on = document.querySelector('[data-thing="iadd12345"]') as Element;
  fireEvent(
    on,
    new MouseEvent('pointerdown', { bubbles: true, clientX: 1, clientY: 1 }),
  );
  key('Escape');
  expect(label()).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Page menu: One' }));
  expect(screen.getByRole('dialog')).toBeTruthy();
  key('Escape');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(label()).toBeTruthy();
  key('Escape');
  expect(label()).toBeNull();
});
