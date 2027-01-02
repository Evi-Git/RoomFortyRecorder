import { boardPictureBytes, boardPictureUrl } from '../../main/boardPicture';

const NAME = 'a'.repeat(64);

test('a picture becomes a data: URL of its own type', async () => {
  const load = jest.fn(async () => Uint8Array.from([1, 2, 3]).buffer);
  expect(await boardPictureUrl(`${NAME}.jpg`, load)).toBe(
    'data:image/jpeg;base64,AQID',
  );
  expect(load).toHaveBeenCalledWith(`${NAME}.jpg`);
});

test.each([
  '../people',
  `${NAME}.svg`,
  `${NAME}.png/../../people`,
  `x${NAME}.png`,
  `${NAME}.png\n`,
  undefined,
  { toString: () => `${NAME}.png` },
])('no other path is ever asked for: %p', async (name) => {
  const load = jest.fn();
  await expect(boardPictureUrl(name, load)).rejects.toThrow('Not a map');
  expect(load).not.toHaveBeenCalled();
});

test('3 MB at most goes up, and not nothing', () => {
  const ok = Buffer.alloc(3 * 1024 * 1024, 1).toString('base64');
  expect(boardPictureBytes(ok)).toHaveLength(3 * 1024 * 1024);
  const big = Buffer.alloc(3 * 1024 * 1024 + 1, 1).toString('base64');
  expect(() => boardPictureBytes(big)).toThrow('at most 3 MB');
  expect(() => boardPictureBytes(undefined)).toThrow('Not a map');
  expect(() => boardPictureBytes('!'.repeat(5e6))).toThrow('at most 3 MB');
  expect(() => boardPictureBytes('')).toThrow('Not a map');
});
