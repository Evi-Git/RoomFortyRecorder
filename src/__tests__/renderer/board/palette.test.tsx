/** @jest-environment jsdom */
// The strategy board's palette. Made-up data.
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import Palette from '../../../renderer/board/Palette';
import type { Editing } from '../../../renderer/board/editing';
import { BoardData, BoardItem } from '../../../renderer/board/model';

jest.mock('../../../renderer/images', () => ({
  specImages: { 65: 'spec65.png' },
  classImages: { WARRIOR: 'warrior.png' },
  roleImages: { tank: 't.png', healer: 'h.png', damage: 'd.png' },
}));

const person = (name: string, role: string, status = 'main') => ({
  name,
  class: 'PALADIN',
  spec: 65,
  role,
  status,
});

const data: BoardData = {
  pages: { pabc1234: { title: 'One', phase: 'P1', pos: 1, text: '' } },
  items: {
    iabc1234: {
      kind: 'raider',
      cid: 'hfix00001',
      page: 'pabc1234',
      x: 0.5,
      y: 0.5,
      z: 1,
    },
  },
  groups: { gabc1234: { name: 'Soakers', color: 'black', who: [] } },
};

const setup = (extra: Partial<Editing> = {}) => {
  const props: Editing = {
    data,
    pageId: 'pabc1234',
    people: {
      hfix00001: person('Fixture Ann', 'healer'),
      hfix00002: person('Fixture Bo', 'ranged'),
      hfix00003: person('Fixture Cy', 'tank'),
      hfix00004: person('Fixture Alt', 'tank', 'alt'),
    },
    send: jest.fn(),
    tool: null,
    setTool: jest.fn(),
    selected: [],
    select: jest.fn(),
    ...extra,
  };
  return { props, ...render(<Palette {...props} />) };
};
const button = (name: string | RegExp) => screen.getByRole('button', { name });

const shapes = () => fireEvent.click(button('Shapes & icons'));

describe('the board palette', () => {
  it('takes an entry in hand and puts it away', () => {
    const { props, rerender } = setup();
    shapes();
    fireEvent.click(button('Circle'));
    const tool = { x: 0.5, y: 0.5, kind: 'circle', w: 0.12, color: 'red' };
    expect(props.setTool).toHaveBeenLastCalledWith(tool);
    rerender(<Palette {...props} tool={tool as Editing['tool']} />);
    expect(button('Circle').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(button('Circle'));
    expect(props.setTool).toHaveBeenLastCalledWith(null);
  });

  it('can be dragged, and has markers, groups and specs', () => {
    const { props } = setup();
    const dataTransfer = { setData: jest.fn(), effectAllowed: '' };
    fireEvent.click(button('Soakers'));
    expect(props.setTool).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: 'group', gid: 'gabc1234' }),
    );
    shapes();
    fireEvent.dragStart(button('Star marker'), { dataTransfer });
    expect(props.setTool).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: 'marker', mark: 1 }),
    );
    expect(dataTransfer.setData).toHaveBeenCalledWith('text/plain', 'board');
    expect(dataTransfer.effectAllowed).toBe('copy');
    fireEvent.click(button('Paladin'));
    fireEvent.click(button('Holy Paladin'));
    expect(props.setTool).toHaveBeenLastCalledWith(
      expect.objectContaining({ icon: 'spec:65' }),
    );
  });

  it('lists mains by role, marks who is there, and adds the rest', () => {
    const { props } = setup();
    expect(screen.queryByText('Fixture Alt')).toBeNull();
    expect(button(/Fixture Ann.*on this page/)).toBeTruthy();
    fireEvent.click(button('Show alts'));
    expect(screen.getByText('Fixture Alt')).toBeTruthy();
    fireEvent.click(button('Add everyone missing (2)'));
    const ops = (props.send as jest.Mock).mock.calls[0][0];
    const added = ops.map((op: { value: BoardItem }) => op.value);
    expect(added).toMatchObject([
      { cid: 'hfix00003', x: 0.455, y: 0.9, page: 'pabc1234' },
      { cid: 'hfix00002', x: 0.545, y: 0.9 },
    ]);
    expect((props.select as jest.Mock).mock.calls[0][0]).toHaveLength(2);
  });

  it('searches when there are many, alts too', () => {
    const people = Object.fromEntries(
      Array.from({ length: 13 }, (_, i) => [
        `hmany00${10 + i}`,
        person(`Fixture ${10 + i}`, '', i ? 'main' : 'alt'),
      ]),
    );
    setup({ people });
    fireEvent.change(screen.getByRole('searchbox'), {
      target: { value: 'ure 10' },
    });
    expect(screen.getByText('Fixture 10')).toBeTruthy();
    expect(screen.queryByText('Fixture 11')).toBeNull();
  });
});
