/** @jest-environment jsdom */
// Fitting a picture as a map picture; drawing and encoding are stand-ins.
import { BOARD_LIMITS } from '../../../renderer/board/model';
import {
  pictureFrom,
  preparePicture,
  PictureTools,
} from '../../../renderer/board/picture';

const file = (type: string, size = 10) =>
  new File([new Uint8Array(size)], 'Fixture', { type });

const tools = (
  width: number,
  height: number,
  encode: (type: string, quality: number) => Blob,
) => {
  const asked: [number, number, string, number][] = [];
  const all: PictureTools = {
    decode: async () => ({ width, height, source: {} as CanvasImageSource }),
    encode: async (_p, w, h, type, quality) => {
      asked.push([w, h, type, quality]);
      return encode(type, quality);
    },
  };
  return { all, asked };
};

describe('preparePicture', () => {
  it('sends a small fitting original as it is', async () => {
    const t = tools(800, 600, () => file('image/webp'));
    const r = await preparePicture(file('image/png', 3), t.all);
    expect(r.base64).toBe('AAAA');
    expect(t.asked).toEqual([]);
  });

  it('fits a large one and never upscales', async () => {
    const big = tools(4000, 1000, (type) => file(type));
    await preparePicture(file('image/png'), big.all);
    expect(big.asked).toEqual([[1920, 480, 'image/webp', 0.9]]);
    const gif = tools(100, 50, (type) => file(type));
    await preparePicture(file('image/gif'), gif.all);
    expect(gif.asked[0].slice(0, 2)).toEqual([100, 50]);
  });

  it('lowers the quality, and uses jpeg without webp', async () => {
    const t = tools(3000, 2000, (type, q) => {
      if (type === 'image/webp') return file('image/png');
      return file(type, q > 0.6 ? BOARD_LIMITS.picBytes + 1 : 5);
    });
    await preparePicture(file('image/bmp'), t.all);
    expect(t.asked.map((a) => [a[2], a[3]])).toEqual([
      ['image/webp', 0.9],
      ['image/jpeg', 0.9],
      ['image/jpeg', 0.8],
      ['image/jpeg', 0.6],
    ]);
    expect(t.asked[0].slice(0, 2)).toEqual([1620, 1080]);
  });

  it('says plainly what is wrong', async () => {
    const huge = tools(3000, 2000, (type) =>
      file(type, BOARD_LIMITS.picBytes + 1),
    );
    await expect(preparePicture(file('image/png'), huge.all)).rejects.toThrow(
      'too big',
    );
    await expect(preparePicture(file('text/plain'), huge.all)).rejects.toThrow(
      "isn't a picture",
    );
    await expect(
      preparePicture(file('image/png'), {
        ...huge.all,
        decode: () => Promise.reject(new Error('bad')),
      }),
    ).rejects.toThrow("isn't a picture");
  });

  it('takes the first picture of a paste or drop', () => {
    const png = file('image/png');
    const data = { files: [file('text/plain'), png], items: [] };
    expect(pictureFrom(data as unknown as DataTransfer)).toBe(png);
    expect(pictureFrom(null)).toBeNull();
  });
});
