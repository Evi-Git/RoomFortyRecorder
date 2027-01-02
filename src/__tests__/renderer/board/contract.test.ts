// The app's side of the board's shape is the contract file's (the server's side: boards.test.mjs).
import contract from '../../../../tools/board/board-contract.json';
import {
  BOARD_COLORS,
  BOARD_KINDS,
  BOARD_LIMITS,
  BOARD_TYPE,
  parseBoardId,
} from 'renderer/board/model';
import { initialSync, SyncState, viewOf } from 'renderer/plans/sync';
import { BOARD_INK } from 'renderer/theme/colorways';

test('limits, colors, kinds and ids', () => {
  expect(BOARD_LIMITS).toEqual(contract.limits);
  expect(BOARD_COLORS).toEqual(contract.colors);
  expect(Object.keys(BOARD_INK)).toEqual(contract.colors);
  expect(BOARD_KINDS).toEqual(contract.kinds);
  contract.docIds.valid.forEach((id) => expect(parseBoardId(id)).toBeTruthy());
  contract.docIds.invalid.forEach((id) => expect(parseBoardId(id)).toBeNull());
});

test('a change to a thing that was deleted meanwhile makes no half thing', () => {
  const base = { pages: {}, items: {}, groups: {} };
  const ops = (['pages', 'items', 'groups'] as const).map((section) => ({
    op: 'set' as const,
    path: [section, 'igone1234', 'x'],
    value: 0.5,
  }));
  const state = {
    ...initialSync(base, 1),
    pending: [{ opId: 'mine', ops }],
  } as unknown as SyncState<typeof base>;
  expect(viewOf(state, BOARD_TYPE)).toEqual(base);
});
