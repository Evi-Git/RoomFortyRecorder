/** @jest-environment jsdom */
// The strategy board's map: what it draws, and zoom and pan. Made-up data.
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import contract from '../../../../tools/board/board-contract.json';
import {
  BoardMap,
  BoardMapHandle,
  ZoomButtons,
} from '../../../renderer/board/BoardMap';
import {
  BoardData,
  BoardItem,
  BoardPeople,
  GONE_RAIDER,
  mineOf,
} from '../../../renderer/board/model';

jest.mock('../../../renderer/images', () => ({
  specImages: { 65: 'spec65.png' },
  classImages: { WARRIOR: 'warrior.png' },
  roleImages: { tank: 't.png', healer: 'h.png', damage: 'd.png' },
}));

const person = (name: string, mine?: boolean) => ({
  name,
  class: 'PALADIN',
  spec: 65,
  role: 'healer',
  status: 'raider',
  mine,
});
const people: BoardPeople = {
  habc1234: person('Alice', true),
  hother99: person('Bob'),
};

const guide = (items: Record<string, unknown>): BoardData => ({
  pages: {
    pabc1234: { title: 'One', phase: 'Phase 2', pos: 1, text: '' },
    pother99: { title: 'Two', phase: '', pos: 2, text: '' },
  },
  items: items as Record<string, BoardItem>,
  groups: { gabc1234: { name: 'Soakers', color: 'teal', who: ['habc1234'] } },
});

const at = { page: 'pabc1234', x: 0.5, y: 0.5, z: 1 };

type Extra = Partial<React.ComponentProps<typeof BoardMap>>;
const map = (data: BoardData, extra: Extra = {}) => (
  <BoardMap
    data={data}
    pageId="pabc1234"
    people={people}
    mine={mineOf(data, people)}
    lit={false}
    picture={null}
    label="Map of page one"
    {...extra}
  />
);
const thing = (box: HTMLElement, id: string) =>
  box.querySelector(`[data-thing="${id}"]`);
// jsdom has no PointerEvent, so a press is a mouse event by that name.
const pointer = (type: string, init: MouseEventInit) =>
  new MouseEvent(type, { bubbles: true, ...init });
const press = (on: Element, button: number) =>
  fireEvent(on, pointer('pointerdown', { button }));
const viewBox = () => screen.getByRole('group').getAttribute('viewBox');

describe('the board map', () => {
  it('draws every valid kind in the contract', () => {
    contract.items.valid.forEach((item) => {
      const data = guide({
        iabc1234: 'phase' in item ? { ...item, phase: 'Phase 2' } : item,
      });
      const { container, unmount } = render(map(data));
      expect(thing(container, 'iabc1234')?.getAttribute('data-kind')).toBe(
        item.kind,
      );
      expect(container.innerHTML).not.toContain('NaN');
      unmount();
    });
  });

  it('draws nothing for an unknown kind or broken numbers', () => {
    const { container } = render(
      map(
        guide({
          inew1234: { ...at, kind: 'video' },
          iproto12: { ...at, kind: 'toString' },
          ibad1234: { ...at, kind: 'circle', w: 'wide' },
          ibad5678: { ...at, kind: 'arrow', x2: null, y2: 1 },
          ibad9999: { ...at, kind: 'boss', x: NaN },
          igone123: { ...at, kind: 'group', gid: 'gnone999' },
        }),
      ),
    );
    expect(container.querySelector('[data-thing]')).toBeNull();
  });

  it('says a raider is gone without showing the id', () => {
    const { container } = render(
      map(guide({ iabc1234: { ...at, kind: 'raider', cid: 'hgone999' } })),
    );
    expect(screen.getAllByText(GONE_RAIDER).length).toBeGreaterThan(0);
    expect(container.innerHTML).not.toContain('hgone999');
  });

  it('follows a rename', () => {
    const data = guide({ i1: { ...at, kind: 'raider', cid: 'habc1234' } });
    const { rerender } = render(map(data));
    expect(screen.getByText('Alice')).toBeTruthy();
    rerender(map(data, { people: { habc1234: person('Alicia', true) } }));
    expect(screen.getByText('Alicia')).toBeTruthy();
    expect(screen.queryByText('Alice')).toBeNull();
  });

  it('lights my jobs and dims other spots', () => {
    const data = guide({
      imine: { ...at, kind: 'raider', cid: 'habc1234' },
      iother: { ...at, kind: 'raider', cid: 'hother99' },
      igroup: { ...at, kind: 'group', gid: 'gabc1234' },
      iboss: { ...at, kind: 'boss' },
    });
    const { container, rerender } = render(map(data, { lit: true }));
    const mark = (id: string) => [
      thing(container, id)?.hasAttribute('data-mine'),
      thing(container, id)?.getAttribute('opacity'),
    ];
    expect(mark('imine')).toEqual([true, null]);
    expect(mark('igroup')).toEqual([true, null]);
    expect(mark('iother')).toEqual([false, '0.35']);
    expect(mark('iboss')).toEqual([false, null]);
    rerender(map(data));
    expect(mark('imine')).toEqual([true, null]);
    expect(mark('iother')).toEqual([false, null]);
  });

  it('shows markup in a text literally', () => {
    const { container } = render(
      map(guide({ i1: { ...at, kind: 'text', text: '<b>go</b>\nnow' } })),
    );
    expect(screen.getByText('<b>go</b>')).toBeTruthy();
    expect(container.querySelector('b')).toBeNull();
  });

  it('shows a picture instead of the grid, and the overlay', () => {
    const { container, rerender } = render(map(guide({})));
    expect(container.querySelector('[data-grid]')).toBeTruthy();
    rerender(
      map(guide({}), {
        picture: 'data:image/png;base64,AA==',
        overlay: <g data-testid="over" />,
      }),
    );
    expect(container.querySelector('[data-grid]')).toBeNull();
    expect(container.querySelector('image')).toBeTruthy();
    expect(screen.getByTestId('over')).toBeTruthy();
  });

  it('zooms by button and wheel, and starts over on another page', () => {
    const data = guide({});
    const ref = React.createRef<BoardMapHandle>();
    const page = (pageId: string) => (
      <>
        <ZoomButtons map={ref} />
        {map(data, { ref, pageId })}
      </>
    );
    const { rerender } = render(page('pabc1234'));
    const svg = screen.getByRole('group');
    svg.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 800, height: 450 }) as DOMRect;
    expect(ref.current?.toMap(400, 225)).toEqual({ x: 0.5, y: 0.5 });

    expect(fireEvent.wheel(svg, { deltaY: -100, clientX: 0, clientY: 0 })).toBe(
      false,
    );
    expect(viewBox()?.startsWith('0 0 1391')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(viewBox()?.startsWith('0 0 1391')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
    fireEvent.click(screen.getByRole('button', { name: 'Whole map' }));
    expect(viewBox()).toBe('0 0 1600 900');

    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    rerender(page('pother99'));
    expect(viewBox()).toBe('0 0 1600 900');
    rerender(page('pabc1234'));
    expect(viewBox()).toBe('0 0 1600 900');
  });

  it('gives presses to the editor and keeps the middle button for panning', () => {
    const ref = React.createRef<BoardMapHandle>();
    const onThingDown = jest.fn();
    const onMapDown = jest.fn();
    const { container } = render(
      map(guide({ i1: { ...at, kind: 'boss' } }), {
        ref,
        onThingDown,
        onMapDown,
      }),
    );
    const boss = thing(container, 'i1') as Element;
    const svg = screen.getByRole('group');
    svg.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 800, height: 450 }) as DOMRect;
    press(boss, 0);
    expect(onThingDown).toHaveBeenCalledWith('i1', expect.anything());
    expect(onMapDown).not.toHaveBeenCalled();
    press(svg, 0);
    expect(onMapDown).toHaveBeenCalledTimes(1);

    act(() => ref.current?.zoom(2));
    const before = viewBox();
    press(boss, 1);
    fireEvent(svg, pointer('pointermove', { clientX: 50 }));
    fireEvent(svg, pointer('pointerup', {}));
    expect(viewBox()).not.toBe(before);
    expect(onThingDown).toHaveBeenCalledTimes(1);
    expect(onMapDown).toHaveBeenCalledTimes(1);
  });

  it('pans with the left button for a reader, the map following the hand', () => {
    const ref = React.createRef<BoardMapHandle>();
    render(map(guide({}), { ref }));
    const svg = screen.getByRole('group');
    svg.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 800, height: 450 }) as DOMRect;
    act(() => ref.current?.zoom(2));
    expect(viewBox()).toBe('400 225 800 450');
    fireEvent(svg, pointer('pointerdown', { button: 0, clientX: 100 }));
    fireEvent(svg, pointer('pointermove', { clientX: 150, clientY: 20 }));
    expect(viewBox()).toBe('350 205 800 450');
    fireEvent(svg, pointer('pointerup', {}));
    fireEvent(svg, pointer('pointermove', { clientX: 300 }));
    expect(viewBox()).toBe('350 205 800 450');
  });

  it('draws zones under everyone, and turns what has a direction', () => {
    const { container } = render(
      map(
        guide({
          i1: { ...at, kind: 'boss', rot: 90 },
          i2: { ...at, z: 9, kind: 'circle', w: 0.5 },
          i3: { ...at, z: 2, kind: 'rect', w: 0.1, h: 0.1, rot: 45 },
        }),
      ),
    );
    const order = [...container.querySelectorAll('[data-thing]')].map((el) =>
      el.getAttribute('data-thing'),
    );
    expect(order).toEqual(['i3', 'i2', 'i1']);
    expect(
      container.querySelector('[data-facing]')?.getAttribute('transform'),
    ).toBe('rotate(90 800 450)');
    expect(thing(container, 'i3')?.innerHTML).toContain('rotate(45 800 450)');
  });
});
