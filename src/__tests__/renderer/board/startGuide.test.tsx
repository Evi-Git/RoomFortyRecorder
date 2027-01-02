/** @jest-environment jsdom */
// A guide with no pages: start it empty or copy another. Made-up data.
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { BoardListEntry } from '../../../renderer/board/api';
import { EMPTY_BOARD } from '../../../renderer/board/model';
import StartGuide from '../../../renderer/board/StartGuide';
import { getDoc } from '../../../renderer/plans/api';

jest.mock('../../../renderer/plans/api', () => ({ getDoc: jest.fn() }));

const entry = (
  encounterId: number,
  updatedAt: number,
  extra: Partial<BoardListEntry> = {},
): BoardListEntry => ({
  id: `${encounterId}-16`,
  encounterId,
  difficultyId: 16,
  pages: 1,
  updatedAt,
  ...extra,
});
const guides = [
  entry(1, 5),
  entry(2, 10),
  entry(3, 20),
  entry(4, 30, { pages: 0 }),
  entry(5, 40, { broken: true }),
];
const source = {
  ...EMPTY_BOARD,
  pages: { pone12345: { title: 'Pull', phase: 'P1', pos: 1, text: '' } },
};

const send = jest.fn();
const onStarted = jest.fn();
/** What the deleted pages left behind. */
let left = EMPTY_BOARD;
const view = (guideId = '1-16') => (
  <StartGuide
    guideId={guideId}
    data={left}
    guides={guides}
    nameOf={(id) => `Fixtureboss ${id}`}
    send={send}
    onStarted={onStarted}
  />
);
const press = async (name: string) => {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
  });
};

beforeEach(() => jest.clearAllMocks());

it('starts with an empty page', async () => {
  render(view());
  await press('Start with an empty page');
  expect(send.mock.calls[0][0][0].value).toMatchObject({ phase: 'Phase 1' });
  expect(onStarted).toHaveBeenCalledWith(send.mock.calls[0][0][0].path[1]);
});

it('lists guides with pages, newest first, and copies one after a retry', async () => {
  (getDoc as jest.Mock)
    .mockResolvedValueOnce({ ok: false, error: 'Nope' })
    .mockResolvedValue({ ok: true, data: { data: source } });
  render(view());
  expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
    'Fixtureboss 3 · Mythic',
    'Fixtureboss 2 · Mythic',
  ]);
  await press('Copy another guide');
  expect(send).not.toHaveBeenCalled();
  await press('Try again');
  expect(getDoc).toHaveBeenLastCalledWith('boards', '3-16');
  expect(send).toHaveBeenCalledTimes(1);
  expect(onStarted).toHaveBeenCalledWith('pone12345');
});

it('drops an answer for a guide that was left', async () => {
  let answer: (v: unknown) => void = () => {};
  (getDoc as jest.Mock).mockReturnValue(
    new Promise((done) => {
      answer = done;
    }),
  );
  const { rerender } = render(view());
  await press('Copy another guide');
  rerender(view('2-16'));
  await act(async () => answer({ ok: true, data: { data: source } }));
  expect(send).not.toHaveBeenCalled();
});

test('a guide whose last page was deleted starts hidden again', async () => {
  left = { ...EMPTY_BOARD, shown: true };
  render(view());
  await press('Start with an empty page');
  left = EMPTY_BOARD;
  const ops = send.mock.calls[0][0];
  expect(ops[0]).toEqual({ op: 'set', path: ['shown'], value: false });
  expect(ops).toHaveLength(2);
});
