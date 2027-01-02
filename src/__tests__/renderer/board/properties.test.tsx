/** @jest-environment jsdom */
// The strategy board's panel for picked things. Made-up data.
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import Properties from '../../../renderer/board/Properties';
import type { Editing } from '../../../renderer/board/editing';
import { BoardData, BoardItem } from '../../../renderer/board/model';

jest.mock('../../../renderer/images', () => ({
  specImages: {},
  classImages: {},
  roleImages: {},
}));

const at = { page: 'pabc1234', x: 0.5, y: 0.5, z: 1 };
const guide = (items: Record<string, unknown>): BoardData => ({
  pages: { pabc1234: { title: 'One', phase: 'P1', pos: 1, text: '' } },
  items: items as Record<string, BoardItem>,
  groups: {},
});

const setup = (
  items: Record<string, unknown>,
  selected = Object.keys(items),
) => {
  const props: Editing & { phase: string } = {
    data: guide(items),
    pageId: 'pabc1234',
    people: {},
    send: jest.fn(),
    tool: null,
    setTool: jest.fn(),
    selected,
    select: jest.fn(),
    phase: 'P1',
  };
  return { props, ...render(<Properties {...props} />) };
};
const click = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }));
const sent = (send: Editing['send']) =>
  (send as jest.Mock).mock.calls.at(-1)[0];
const set = (id: string, field: string, value: unknown) => ({
  op: 'set',
  path: ['items', id, field],
  value,
});

describe('the board properties', () => {
  it('is empty with nothing picked, also when it was removed', () => {
    const { container } = setup({}, ['igone1234']);
    expect(container.innerHTML).toBe('');
  });

  it('changes colour, size and fill in one send', () => {
    const { props } = setup({
      ione12345: { ...at, kind: 'circle', w: 0.2 },
      itwo12345: { ...at, kind: 'rect', w: 0.5, h: 0.99 },
    });
    expect(screen.getByText('2 things')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'Blue' }));
    expect(sent(props.send)).toEqual([
      set('ione12345', 'color', 'blue'),
      set('itwo12345', 'color', 'blue'),
    ]);
    click('Bigger');
    expect(sent(props.send)).toEqual([
      set('ione12345', 'w', 0.23),
      set('itwo12345', 'w', 0.575),
      set('itwo12345', 'h', 1),
    ]);
    fireEvent.click(screen.getByRole('switch', { name: 'Filled' }));
    expect(sent(props.send)[0]).toEqual(set('ione12345', 'fill', false));
    expect(props.send).toHaveBeenCalledTimes(3);
  });

  it('saves a label on Enter, restores on Escape, follows remote changes', () => {
    const items = { iboss1234: { ...at, kind: 'boss', label: 'Old' } };
    const { props, rerender } = setup(items);
    const field = screen.getByLabelText('Label') as HTMLInputElement;
    fireEvent.change(field, { target: { value: 'No' } });
    fireEvent.keyDown(field, { key: 'Escape' });
    fireEvent.blur(field);
    expect(field.value).toBe('Old');
    expect(props.send).not.toHaveBeenCalled();
    const remote = { iboss1234: { ...items.iboss1234, label: 'Theirs' } };
    rerender(<Properties {...props} data={guide(remote)} />);
    expect(field.value).toBe('Theirs');
    fireEvent.change(field, { target: { value: ' ' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(sent(props.send)).toEqual([
      { op: 'del', path: ['items', 'iboss1234', 'label'] },
    ]);
  });

  it('saves what was typed when the selection goes away', () => {
    const { props, rerender } = setup({
      iboss1234: { ...at, kind: 'boss' },
    });
    fireEvent.change(screen.getByLabelText('Label'), {
      target: { value: 'Big one' },
    });
    rerender(<Properties {...props} selected={[]} />);
    expect(sent(props.send)).toEqual([set('iboss1234', 'label', 'Big one')]);
  });

  it('reads a time and refuses nonsense', () => {
    const { props } = setup({ iclk12345: { ...at, kind: 'clock', t: 5 } });
    const field = screen.getByLabelText(
      'Time in the fight',
    ) as HTMLInputElement;
    fireEvent.change(field, { target: { value: 'soon' } });
    fireEvent.blur(field);
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(field.value).toBe('0:05');
    fireEvent.change(field, { target: { value: '1:35' } });
    fireEvent.blur(field);
    expect(sent(props.send)).toEqual([set('iclk12345', 't', 95)]);
  });

  it('shares, duplicates and deletes', () => {
    const { props } = setup({ iboss1234: { ...at, kind: 'boss' } });
    fireEvent.click(
      screen.getByRole('switch', { name: 'On every page of P1' }),
    );
    expect(sent(props.send)[0].value).toMatchObject({ phase: 'P1' });
    click('Duplicate');
    expect(sent(props.send)[0].value).toMatchObject({
      page: 'pabc1234',
      x: 0.52,
      z: 2,
    });
    expect((props.select as jest.Mock).mock.calls[0][0]).toHaveLength(1);
    click('Delete');
    expect(sent(props.send)).toEqual([
      { op: 'del', path: ['items', 'iboss1234'] },
    ]);
    expect(props.select).toHaveBeenLastCalledWith([]);
  });
});
