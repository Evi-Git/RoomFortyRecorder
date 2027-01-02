/** @jest-environment jsdom */
// The page's text as officers write it. Made-up names.
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import {
  BOARD_LIMITS,
  BoardData,
  BoardPeople,
  EMPTY_BOARD,
} from '../../../renderer/board/model';
import PageText, { toShown, toStored } from '../../../renderer/board/PageText';
import type { CollabOp } from '../../../renderer/plans/model';

const person = (name: string, status = 'main') => ({
  name,
  class: 'MAGE',
  spec: 0,
  role: 'dps',
  status,
});
const people: BoardPeople = {
  haaaaaa: person('Fixture'),
  hbbbbbb: person('Fixtureé'),
  hdouble2: person('Fixturetwin', 'alt'),
  hdouble9: person('Fixturetwin'),
};
const groups: BoardData['groups'] = {
  gaaaaaa: { name: 'Fixture team', color: 'red', who: [] },
  gbbbbbb: { name: 'Fixture team two', color: 'red', who: [] },
};
const shown = (t: string) => toShown(t, people, groups);
const stored = (s: string, before = '') => toStored(s, people, groups, before);
const plain = (s: string) => s.replace(/\u2060|\u2063/g, '');

describe('names in the field', () => {
  it('shows chips as names, never ids', () => {
    const text = 'Go @{haaaaaa}, then @{gaaaaaa} and @{hgone123}';
    expect(plain(shown(text))).toBe('Go @Fixture, then @Fixture team and @?1');
    expect(stored(shown(text), text)).toBe(text);
  });

  it('takes the longest name, not one followed by a letter', () => {
    expect(stored('@Fixture team two!')).toBe('@{gbbbbbb}!');
    expect(stored('@Fixtureé @Fixtures')).toBe('@{hbbbbbb} @Fixtures');
    expect(stored('@fixture')).toBe('@fixture');
  });

  it('picks between two of one name', () => {
    expect(stored('@Fixturetwin')).toBe('@{hdouble9}');
    expect(stored('@Fixturetwin', 'x @{hdouble2}')).toBe('@{hdouble2}');
    const both = '@{hdouble2} @{hdouble9} @{hdouble2}';
    expect(stored(shown(both), both)).toBe(both);
  });

  it('comes back the same for any mix of chips and words', () => {
    const bits = [
      ...[...Object.keys(people), ...Object.keys(groups)].map(
        (id) => `@{${id}}`,
      ),
      '@{hgone123}',
      '@{ggone123}',
      '@',
      '@{',
      '}',
      ' ',
      ' team',
      ' two',
      's',
      '1',
      '?1',
      'Fixture',
      '\u2060',
      '\u2063',
      '\n',
    ];
    let seed = 7;
    const next = (n: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % n;
    };
    for (let run = 0; run < 3000; run += 1) {
      const text = Array.from(
        { length: 1 + next(8) },
        () => bits[next(bits.length)],
      ).join('');
      expect(stored(shown(text), text)).toBe(text);
    }
  });
});

describe('PageText', () => {
  const sent: CollabOp[][] = [];
  const guide = (text: string): BoardData => ({
    ...EMPTY_BOARD,
    groups,
    pages: {
      pone12345: { title: '', phase: '', pos: 1, text },
      ptwo12345: { title: '', phase: '', pos: 2, text: 'Two' },
    },
  });
  const view = (data: BoardData, pageId = 'pone12345') => (
    <PageText
      data={data}
      pageId={pageId}
      people={people}
      send={(ops) => sent.push(ops)}
    />
  );
  const box = () =>
    screen.getByLabelText('Text of this page') as HTMLTextAreaElement;
  const type = (value: string) =>
    fireEvent.change(box(), {
      target: { value, selectionStart: value.length },
    });
  const op = (value: string, page = 'pone12345') => [
    { op: 'set', path: ['pages', page, 'text'], value },
  ];

  beforeEach(() => {
    sent.length = 0;
    jest.useFakeTimers();
  });
  afterEach(() => jest.useRealTimers());

  it('saves a moment after the last key, once', () => {
    render(view(guide('')));
    type('Hi @Fixture');
    act(() => {
      jest.advanceTimersByTime(700);
    });
    expect(sent).toEqual([]);
    act(() => {
      jest.advanceTimersByTime(100);
    });
    fireEvent.blur(box());
    expect(sent).toEqual([op('Hi @{haaaaaa}')]);
  });

  it('saves to the page it was typed on when the page changes', () => {
    const { rerender, unmount } = render(view(guide('')));
    type('mine');
    rerender(view(guide(''), 'ptwo12345'));
    expect(sent).toEqual([op('mine')]);
    expect(box().value).toBe('Two');
    type('Two more');
    unmount();
    expect(sent[1]).toEqual(op('Two more', 'ptwo12345'));
  });

  it('shows a remote change when nothing is unsaved, and saves with it otherwise', () => {
    const { rerender } = render(view(guide('a')));
    rerender(view(guide('b')));
    expect(box().value).toBe('b');
    type('mine');
    rerender(view(guide('theirs')));
    expect(box().value).toBe('mine');
    fireEvent.blur(box());
    expect(sent).toEqual([op('theirs\nmine')]);
    rerender(view(guide('later')));
    expect(box().value).toBe('later');
  });

  it('says so and does not save when too long', () => {
    render(view(guide('')));
    type(`${'x'.repeat(BOARD_LIMITS.pageText - 9)} @Fixture`);
    fireEvent.blur(box());
    expect(sent).toEqual([]);
    expect(screen.getByRole('alert').textContent).toContain('too long');
  });

  it('suggests after @ and picks with the keys or the mouse', () => {
    render(view(guide('')));
    type('Go @fixture t');
    expect(screen.getAllByRole('option')).toHaveLength(2);
    fireEvent.keyDown(box(), { key: 'ArrowUp' });
    expect(box().getAttribute('aria-activedescendant')).toBe(
      screen.getAllByRole('option')[1].id,
    );
    fireEvent.keyDown(box(), { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    type('Go @Fixture te');
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(box().value).toBe('Go @Fixture team ');
    type('Go @Fixture team @Fixturetw');
    fireEvent.click(screen.getAllByRole('option')[1]);
    fireEvent.blur(box());
    expect(sent).toEqual([op('Go @{gaaaaaa} @{hdouble2} ')]);
  });
});
