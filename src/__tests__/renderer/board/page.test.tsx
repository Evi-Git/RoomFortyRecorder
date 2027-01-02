/** @jest-environment jsdom */

import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { Pages } from '../../../main/types';
import BoardPage from '../../../renderer/board/BoardPage';
import { BoardData, EMPTY_BOARD } from '../../../renderer/board/model';
import { setPageTarget } from '../../../renderer/nav/targets';
import { TabContext } from '../../../renderer/tabs/tabs';

const mockState = {
  permissions: null as unknown,
  canEdit: false,
  list: {} as Record<string, unknown>,
  people: {} as Record<string, unknown>,
  data: {} as unknown,
  doc: {} as Record<string, unknown>,
  asked: [] as (string | null)[],
  pulled: [] as unknown[] | null,
  /** What the names were asked with. */
  names: [] as unknown[],
  live: new Set<(e: unknown) => void>(),
};

jest.mock('../../../renderer/images', () => ({
  classImages: {},
  roleImages: {},
  specImages: {},
}));
jest.mock('../../../renderer/usePermissions', () => ({
  usePermissions: () => mockState.permissions,
  allows: () => mockState.canEdit,
}));
jest.mock('../../../renderer/liveEvents', () => ({
  subscribeLive: (fn: (e: unknown) => void) => {
    mockState.live.add(fn);
    return () => mockState.live.delete(fn);
  },
}));
jest.mock('../../../renderer/plans/api', () => ({
  // Answers at once: a promise would need an act() in every test.
  listBosses: () => ({
    then: (done: (r: unknown) => void) =>
      done(
        mockState.pulled
          ? { ok: true, data: { bosses: mockState.pulled } }
          : { ok: false, error: 'No' },
      ),
  }),
}));
jest.mock('../../../renderer/plans/usePlanDoc', () => ({
  useSharedDoc: (_type: string, id: string | null) => {
    mockState.asked.push(id);
    return {
      data: mockState.data,
      status: 'ready',
      mode: 'live',
      error: null,
      offline: false,
      saving: false,
      reload: jest.fn(),
      ...mockState.doc,
    };
  },
}));
jest.mock('../../../renderer/board/useBoards', () => ({
  useBoardList: () => ({
    status: 'ready',
    error: null,
    reload: jest.fn(),
    ...mockState.list,
  }),
  useBoardPeople: (...args: unknown[]) => ({
    asked: (mockState.names = args),
    people: {
      hmine1234: { name: 'Fixtureone', class: 'MAGE', mine: true },
      hother123: { name: 'Fixturetwo', class: 'ROGUE' },
    },
    loaded: true,
    failed: false,
    reload: jest.fn(),
    ...mockState.people,
  }),
  usePicture: () => ({ url: null, failed: false, retry: jest.fn() }),
}));

const GUIDE: BoardData = {
  ...EMPTY_BOARD,
  shown: true,
  pages: {
    pone12345: { title: 'Pull', phase: 'P1', pos: 1, text: 'All of you' },
    ptwo12345: { title: 'Soak', phase: 'P1', pos: 2, text: '@{gsoak1234} in' },
    pthree123: { title: 'Last', phase: 'P2', pos: 3, text: '' },
  },
  items: {
    ione12345: {
      page: 'pone12345',
      kind: 'raider',
      x: 0.5,
      y: 0.5,
      z: 1,
      cid: 'hother123',
    },
    itwo12345: {
      page: 'pthree123',
      kind: 'raider',
      x: 0.5,
      y: 0.5,
      z: 1,
      cid: 'hmine1234',
    },
  },
  groups: { gsoak1234: { name: 'Soakers', color: 'blue', who: ['hmine1234'] } },
};
const entry = (id: string, shown = true) => ({
  id,
  encounterId: Number(id.split('-')[0]),
  difficultyId: Number(id.split('-')[1]),
  shown,
  pages: 3,
});
const BOSSES = [
  { encounterId: 9001, name: 'First Boss' },
  { encounterId: 9002, name: 'Second Boss' },
];

beforeEach(() => {
  localStorage.clear();
  Object.assign(mockState, {
    permissions: { viewAs: null },
    canEdit: false,
    pulled: [],
    list: { guides: [entry('9001-16')], bosses: BOSSES },
    people: {},
    data: GUIDE,
    doc: {},
    asked: [],
  });
});

const heading = () => screen.getByRole('heading', { level: 2 }).textContent;
const lastAsked = () => mockState.asked[mockState.asked.length - 1];
const options = () =>
  screen.getAllByRole('option').map((o) => o.textContent?.trim());

test('a raider reads the pages with the arrow keys and the list', () => {
  render(<BoardPage />);
  expect(heading()).toContain('Pull');
  fireEvent.keyDown(window, { key: 'ArrowRight' });
  expect(heading()).toContain('Soak');
  fireEvent.keyDown(window, { key: 'ArrowDown' });
  fireEvent.keyDown(window, { key: 'ArrowRight' });
  expect(heading()).toContain('Last');
  fireEvent.keyDown(window, { key: 'ArrowLeft' });
  expect(heading()).toContain('Soak');
  fireEvent.click(screen.getByRole('button', { name: /Pull/ }));
  expect(heading()).toContain('Pull');
  // Nothing in here changes a guide.
  expect(screen.queryByTestId('board-sync')).toBeNull();
});

test('My jobs: only my pages, my spot marked, the groups I am in', () => {
  const { container } = render(<BoardPage />);
  fireEvent.click(screen.getByRole('button', { name: 'My jobs' }));
  const pages = screen.getByRole('navigation', { name: 'Pages' });
  expect(pages.textContent).not.toContain('Pull');
  expect(heading()).toContain('Soak');
  expect(screen.getByText(/You are in/).textContent).toContain('Soakers');
  fireEvent.keyDown(window, { key: 'ArrowRight' });
  expect(heading()).toContain('Last');
  expect(
    container
      .querySelector('[data-thing="itwo12345"]')
      ?.hasAttribute('data-mine'),
  ).toBe(true);
  // Kept for next time.
  expect(localStorage.getItem('rf-board-mine')).toBe('1');
});

test('a raider sees only bosses with a guide, and is never asked for a hidden one', () => {
  mockState.list = {
    guides: [entry('9001-16'), entry('9002-16', false)],
    bosses: BOSSES,
  };
  localStorage.setItem('rf-board-guide', '9002-16');
  render(<BoardPage />);
  expect(options()).toEqual(['First Boss']);
  expect(mockState.asked).not.toContain('9002-16');
  expect(lastAsked()).toBe('9001-16');
});

test('a link to a guide that is not shared says so, without asking for it', () => {
  render(<BoardPage />);
  React.act(() => {
    setPageTarget(Pages.Board, { encounterId: 9002, difficultyId: 16 });
  });
  expect(screen.getByText(/isn't ready yet/)).toBeTruthy();
  expect(lastAsked()).toBeNull();
});

test('an officer can open every boss', () => {
  mockState.canEdit = true;
  mockState.list = { guides: [entry('9001-16', false)], bosses: BOSSES };
  render(<BoardPage />);
  expect(options()).toEqual(['First Boss •', 'Second Boss']);
  fireEvent.change(screen.getByLabelText('Boss'), {
    target: { value: '9002' },
  });
  expect(lastAsked()).toBe('9002-16');
});

test.each([
  [{ status: 'old' }, {}, /guild server needs an update/],
  [{ status: 'failed', error: 'x' }, {}, /Couldn't load the strategy guides/],
  [{ guides: [] }, {}, /No strategy guides yet/],
  [{}, { loaded: false, failed: true }, /Couldn't load the raiders' names/],
])('says what is wrong: %j %j', (list, people, words) => {
  mockState.list = { guides: [entry('9001-16')], bosses: [], ...list };
  mockState.people = people;
  render(<BoardPage />);
  expect(screen.getByText(words)).toBeTruthy();
  expect(screen.queryByText('No longer on the roster')).toBeNull();
});

test('names that are not there yet are no "no longer on the roster"', () => {
  mockState.people = { people: {}, loaded: false };
  render(<BoardPage />);
  expect(screen.queryByText('No longer on the roster')).toBeNull();
  expect(screen.getByText(/Loading the guide/)).toBeTruthy();
});

const twoGuides = () => {
  mockState.list = {
    guides: [entry('9001-16'), entry('9002-16')],
    bosses: BOSSES,
  };
};
const boss = () => screen.getByLabelText('Boss') as HTMLSelectElement;
const press = (key: string, on: Element | Window = window) =>
  fireEvent.keyDown(on, { key });

test('after picking a boss the arrow keys turn pages', () => {
  twoGuides();
  render(<BoardPage />);
  boss().focus();
  fireEvent(boss(), new MouseEvent('pointerdown', { bubbles: true }));
  fireEvent.change(boss(), { target: { value: '9002' } });
  expect(document.activeElement).toBe(document.body);
  press('ArrowRight', document.body);
  expect(heading()).toContain('Soak');
  // With the keys the picker keeps the focus: the next press picks on.
  boss().focus();
  press('ArrowDown', boss());
  fireEvent.change(boss(), { target: { value: '9001' } });
  expect(document.activeElement).toBe(boss());
});

test('a guide stays open when another one is shared or saved by another tab', () => {
  const { rerender } = render(<BoardPage />);
  press('ArrowRight');
  // The one changed last comes first.
  mockState.list = {
    guides: [entry('9002-16'), entry('9001-16')],
    bosses: BOSSES,
  };
  localStorage.setItem('rf-board-guide', '9002-16');
  rerender(<BoardPage />);
  expect(lastAsked()).toBe('9001-16');
  expect(heading()).toContain('Soak');
});

test('when the open guide is hidden, the one that is left can be picked', () => {
  twoGuides();
  const { rerender } = render(<BoardPage />);
  fireEvent.change(boss(), { target: { value: '9002' } });
  mockState.list = { guides: [entry('9001-16')], bosses: BOSSES };
  rerender(<BoardPage />);
  expect(screen.getByText(/isn't ready yet/)).toBeTruthy();
  expect(boss().selectedOptions[0].textContent).toBe('Pick a boss');
  fireEvent.change(boss(), { target: { value: '9001' } });
  expect(lastAsked()).toBe('9001-16');
});

test('without the season list an officer starts from a pulled boss', () => {
  mockState.canEdit = true;
  mockState.list = { guides: [], bosses: [] };
  mockState.pulled = [{ encounterId: 777, encounterName: 'Pulled Boss' }];
  render(<BoardPage />);
  expect(options()).toEqual(['Pulled Boss']);
  expect(lastAsked()).toBe('777-16');
});

test('no officer until the server says so, and still one when it does not answer', () => {
  mockState.canEdit = true;
  mockState.permissions = null;
  mockState.list = { guides: [entry('9001-16', false)], bosses: BOSSES };
  localStorage.setItem('rf-board-guide', '9001-16');
  const { rerender } = render(<BoardPage />);
  expect(mockState.asked).not.toContain('9001-16');
  mockState.permissions = { viewAs: null };
  rerender(<BoardPage />);
  expect(lastAsked()).toBe('9001-16');
  mockState.permissions = null;
  rerender(<BoardPage />);
  expect(lastAsked()).toBe('9001-16');
});

test('each guide keeps its own page', () => {
  twoGuides();
  render(<BoardPage />);
  press('ArrowRight');
  fireEvent.change(boss(), { target: { value: '9002' } });
  expect(heading()).toContain('Pull');
});

test('keys turn no pages in a hidden tab, a text field or behind a dialog', () => {
  const page = (active: boolean) => (
    <TabContext.Provider value={{ active } as never}>
      <BoardPage />
      <input aria-label="Field" />
    </TabContext.Provider>
  );
  const { rerender } = render(page(false));
  press('ArrowRight');
  expect(heading()).toContain('Pull');
  rerender(page(true));
  press('ArrowRight', screen.getByLabelText('Field'));
  expect(heading()).toContain('Pull');
  const dialog = document.createElement('div');
  dialog.setAttribute('aria-modal', 'true');
  document.body.append(dialog);
  press('ArrowRight');
  expect(heading()).toContain('Pull');
  dialog.remove();
  press('ArrowRight');
  expect(heading()).toContain('Soak');
});

test('no empty difficulty box; an officer leaves LFR with the boss', () => {
  mockState.list = { guides: [entry('9001-16')], bosses: BOSSES };
  setPageTarget(Pages.Board, { encounterId: 9002, difficultyId: 16 });
  const { unmount } = render(<BoardPage />);
  expect(screen.queryByLabelText('Difficulty')).toBeNull();
  unmount();
  mockState.canEdit = true;
  mockState.list = { guides: [entry('9001-17')], bosses: BOSSES };
  setPageTarget(Pages.Board, { encounterId: 9001, difficultyId: 17 });
  render(<BoardPage />);
  fireEvent.change(boss(), { target: { value: '9002' } });
  expect(lastAsked()).toBe('9002-16');
});

test('an officer hears of a guide the server cannot read', () => {
  mockState.canEdit = true;
  mockState.list = {
    guides: [{ ...entry('9001-16'), broken: true }],
    bosses: BOSSES,
  };
  render(<BoardPage />);
  expect(screen.getByRole('alert').textContent).toContain(
    'First Boss (Mythic)',
  );
});

test('names: not from an older server, again on "view as", and why not', () => {
  mockState.list = { status: 'old', guides: [], bosses: [] };
  const { rerender } = render(<BoardPage />);
  expect(mockState.names).toEqual([false, '']);
  mockState.list = { guides: [entry('9001-16')], bosses: BOSSES };
  mockState.permissions = { viewAs: 'raider' };
  mockState.people = { loaded: false, failed: true, error: 'The disk is full' };
  rerender(<BoardPage />);
  expect(mockState.names).toEqual([true, 'raider']);
  expect(screen.getByText(/The disk is full/)).toBeTruthy();
});

test.each([
  [
    'new permissions',
    () => mockState.live.forEach((fn) => fn({ event: 'permissions' })),
  ],
  [
    'the connection',
    () =>
      mockState.live.forEach((fn) =>
        fn({ event: 'liveStatus', data: { state: 'open' } }),
      ),
  ],
  ['a resync', () => mockState.live.forEach((fn) => fn({ event: 'resync' }))],
  [
    '"view as" ending',
    () => Object.assign(mockState, { permissions: { viewAs: '' } }),
  ],
])('pulled bosses that were refused come with %s', (_what, change) => {
  mockState.canEdit = true;
  mockState.permissions = { viewAs: 'raider' };
  mockState.list = { guides: [], bosses: [] };
  mockState.pulled = null;
  const { rerender } = render(<BoardPage />);
  expect(screen.queryByLabelText('Boss')).toBeNull();
  mockState.pulled = [{ encounterId: 777, encounterName: 'Pulled Boss' }];
  act(change);
  rerender(<BoardPage />);
  expect(options()).toEqual(['Pulled Boss']);
});

test('a raider hears nothing of a damaged guide', () => {
  mockState.list = {
    guides: [{ ...entry('9001-16'), broken: true }],
    bosses: BOSSES,
  };
  render(<BoardPage />);
  expect(screen.queryByRole('alert')).toBeNull();
});
