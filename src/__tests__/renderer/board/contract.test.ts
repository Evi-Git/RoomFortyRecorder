// The app's side of the board's shape is the contract file's (the server's side: boards.test.mjs).
import contract from '../../../../tools/board/board-contract.json';
import {
  BOARD_COLORS,
  BOARD_KINDS,
  BOARD_LIMITS,
  parseBoardId,
} from 'renderer/board/model';
import { BOARD_INK } from 'renderer/theme/colorways';

test('limits, colors, kinds and ids', () => {
  expect(BOARD_LIMITS).toEqual(contract.limits);
  expect(BOARD_COLORS).toEqual(contract.colors);
  expect(Object.keys(BOARD_INK)).toEqual(contract.colors);
  expect(BOARD_KINDS).toEqual(contract.kinds);
  contract.docIds.valid.forEach((id) => expect(parseBoardId(id)).toBeTruthy());
  contract.docIds.invalid.forEach((id) => expect(parseBoardId(id)).toBeNull());
});
