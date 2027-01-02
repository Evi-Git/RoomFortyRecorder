/** @jest-environment jsdom */

import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import PageList from '../../../renderer/board/PageList';
import RichText from '../../../renderer/board/RichText';
import {
  BoardData,
  BoardPeople,
  EMPTY_BOARD,
  GONE_RAIDER,
} from '../../../renderer/board/model';

jest.mock('../../../renderer/images', () => ({ specImages: {} }));
// jsdom drops the real colours (CSS variables).
jest.mock('../../../renderer/plans/grid/rowLook', () => ({
  classColorOf: () => 'rgb(1, 2, 3)',
}));

const people: BoardPeople = {
  haaaaaaaa: {
    name: 'Alpha',
    class: 'SHAMAN',
    spec: 264,
    role: 'healer',
    status: 'main',
  },
};
const groups: BoardData['groups'] = {
  gaaaaaaaa: {
    name: 'Soakers',
    color: 'blue',
    who: ['haaaaaaaa', 'hgonegone'],
  },
};

describe('RichText', () => {
  it('draws markup as the text it is', () => {
    const { container } = render(
      <RichText
        text={'<img src=x onerror=alert(1)>\nnext'}
        people={people}
        groups={groups}
      />,
    );
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toBe('<img src=x onerror=alert(1)>\nnext');
  });

  it('draws raiders and groups as chips, mine marked', () => {
    render(
      <RichText
        text="@{haaaaaaaa} joins @{gaaaaaaaa}"
        people={people}
        groups={groups}
        mine={{ cids: new Set(['haaaaaaaa']), gids: new Set() }}
      />,
    );
    const raider = screen.getByText('Alpha').parentElement!;
    expect(raider.className).toContain('border-brand');
    expect(screen.getByText('Alpha').style.color).toBe('rgb(1, 2, 3)');
    const group = screen.getByText('Soakers');
    expect(group.className).not.toContain('border-brand');
    expect(group.title).toBe(`Alpha, ${GONE_RAIDER}`);
  });

  it('says when a raider or a group is gone', () => {
    render(
      <RichText
        text="@{hbbbbbbbb} @{gbbbbbbbb}"
        people={people}
        groups={groups}
      />,
    );
    expect(screen.getByText(GONE_RAIDER)).toBeTruthy();
    expect(screen.getByText('Deleted group')).toBeTruthy();
  });
});

const page = (title: string, phase: string, pos: number) => ({
  title,
  phase,
  pos,
  text: '',
});
const data: BoardData = {
  ...EMPTY_BOARD,
  pages: {
    pccccccc: page('', 'Phase 2', 3),
    paaaaaaa: page('Pull', '', 1),
    pbbbbbbb: page('Soaks', 'Phase 2', 2),
  },
};

describe('PageList', () => {
  const list = (only: boolean, onPick = jest.fn()) =>
    render(
      <PageList
        data={data}
        current="pbbbbbbb"
        onPick={onPick}
        marked={new Set(['pccccccc'])}
        only={only}
        actions={(id) => <span>{`act ${id}`}</span>}
      />,
    );

  it('numbers the pages in order under their phases', () => {
    const onPick = jest.fn();
    list(false, onPick);
    expect(screen.getByRole('navigation', { name: 'Pages' })).toBeTruthy();
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual([
      '1Pull',
      '2Soaks',
      '3Page 3has a job for you',
    ]);
    expect(screen.getAllByRole('heading').map((h) => h.textContent)).toEqual([
      'Phase 2',
    ]);
    const current = screen.getByTitle('Soaks');
    expect(current.getAttribute('aria-current')).toBe('page');
    expect(screen.getByTitle('Pull').getAttribute('aria-current')).toBeNull();
    fireEvent.click(screen.getByTitle('Pull'));
    expect(onPick).toHaveBeenCalledWith('paaaaaaa');
    expect(screen.getByText('act paaaaaaa')).toBeTruthy();
  });

  it('keeps the numbers when only my pages show', () => {
    list(true);
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual([
      '3Page 3has a job for you',
    ]);
  });
});
