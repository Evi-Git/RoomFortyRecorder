/** @jest-environment jsdom */
// The strategy board's groups panel. Made-up data.
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import Groups from '../../../renderer/board/Groups';
import type { Editing } from '../../../renderer/board/editing';
import { BoardData, GONE_RAIDER } from '../../../renderer/board/model';

jest.mock('../../../renderer/images', () => ({
  specImages: {},
  classImages: {},
  roleImages: {},
}));

const data: BoardData = {
  pages: {},
  items: {
    iabc1234: {
      kind: 'raider',
      cid: 'hfix00002',
      page: 'pabc1234',
      x: 0.5,
      y: 0.5,
      z: 1,
    },
  },
  groups: {
    gabc1234: { name: 'Soakers', color: 'red', who: ['hgone0001'] },
  },
};
const person = (name: string) => ({
  name,
  class: 'MAGE',
  spec: 0,
  role: 'ranged',
  status: 'main',
});

const setup = (extra: Partial<Editing> = {}) => {
  const props: Editing = {
    data,
    pageId: 'pabc1234',
    people: {
      hfix00001: person('Fixture Ann'),
      hfix00002: person('Fixture Bo'),
    },
    send: jest.fn(),
    tool: null,
    setTool: jest.fn(),
    selected: ['iabc1234'],
    select: jest.fn(),
    ...extra,
  };
  return { props, ...render(<Groups {...props} />) };
};
const click = (name: string | RegExp) =>
  fireEvent.click(screen.getByRole('button', { name }));
const sent = (send: Editing['send']) =>
  (send as jest.Mock).mock.calls.at(-1)[0];

describe('the board groups', () => {
  it('makes a group with an unused colour', () => {
    const { props } = setup();
    click('New group');
    expect(sent(props.send)[0].value).toEqual({
      name: 'Group 2',
      color: 'orange',
      who: [],
    });
  });

  it('edits members, also one who left the roster', () => {
    const { props } = setup();
    click(/Soakers/);
    fireEvent.click(screen.getByRole('checkbox', { name: GONE_RAIDER }));
    expect(sent(props.send)[0].value).toEqual([]);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Fixture Ann' }));
    expect(sent(props.send)[0].value).toEqual(['hgone0001', 'hfix00001']);
    click('Add selected raiders');
    expect(sent(props.send)[0].value).toEqual(['hgone0001', 'hfix00002']);
  });

  it('restores an empty name and deletes on the second press', () => {
    const { props } = setup();
    click(/Soakers/);
    const name = screen.getByLabelText('Group name') as HTMLInputElement;
    fireEvent.change(name, { target: { value: '  ' } });
    fireEvent.blur(name);
    expect(name.value).toBe('Soakers');
    expect(props.send).not.toHaveBeenCalled();
    click('Delete');
    expect(props.send).not.toHaveBeenCalled();
    click('Delete for real?');
    expect(sent(props.send)).toEqual([
      { op: 'del', path: ['groups', 'gabc1234'] },
    ]);
  });

  it('survives the open group being removed', () => {
    const { props, rerender } = setup();
    click(/Soakers/);
    rerender(<Groups {...props} data={{ ...data, groups: {} }} />);
    expect(screen.queryByLabelText('Group name')).toBeNull();
  });
});
