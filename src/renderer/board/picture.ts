// [RoomFortyRecorder] Strategy board: makes any picture fit as a map picture.
import { BOARD_LIMITS } from './model';

const MAX_W = 1920;
const MAX_H = 1080;
const AS_IS_BYTES = 1024 * 1024;
const AS_IS_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const NOT_A_PICTURE = "That isn't a picture this app can open.";

export type Decoded = {
  width: number;
  height: number;
  source: CanvasImageSource;
  close?: () => void;
};

export type PictureTools = {
  decode: (file: Blob) => Promise<Decoded>;
  /** May answer another type than asked for. */
  encode: (
    picture: Decoded,
    width: number,
    height: number,
    type: string,
    quality: number,
  ) => Promise<Blob | null>;
};

const TOOLS: PictureTools = {
  decode: async (file) => {
    const bitmap = await createImageBitmap(file);
    return {
      width: bitmap.width,
      height: bitmap.height,
      source: bitmap,
      close: () => bitmap.close(),
    };
  },
  encode: (picture, width, height, type, quality) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) return Promise.resolve(null);
    context.imageSmoothingQuality = 'high';
    context.drawImage(picture.source, 0, 0, width, height);
    return new Promise((done) => {
      canvas.toBlob(done, type, quality);
    });
  },
};

const base64Of = (blob: Blob) =>
  new Promise<string>((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => fail(new Error(NOT_A_PICTURE));
    reader.readAsDataURL(blob);
  });

const smaller = async (
  picture: Decoded,
  width: number,
  height: number,
  tools: PictureTools,
) => {
  let type = 'image/webp';
  for (const quality of [0.9, 0.8, 0.6]) {
    let blob = await tools.encode(picture, width, height, type, quality);
    // A browser that can't write webp answers a PNG.
    if (type === 'image/webp' && blob?.type !== type) {
      type = 'image/jpeg';
      blob = await tools.encode(picture, width, height, type, quality);
    }
    if (!blob) throw new Error("This picture couldn't be made smaller.");
    if (blob.size <= BOARD_LIMITS.picBytes) return blob;
  }
  throw new Error('That picture is too big, even when made smaller.');
};

export const preparePicture = async (
  file: Blob,
  tools: PictureTools = TOOLS,
): Promise<{ base64: string }> => {
  if (file.type && !/^image\/(?!svg)/.test(file.type))
    throw new Error(NOT_A_PICTURE);
  const picture = await tools.decode(file).catch(() => {
    throw new Error(NOT_A_PICTURE);
  });
  try {
    const { width, height } = picture;
    if (!width || !height) throw new Error(NOT_A_PICTURE);
    const scale = Math.min(1, MAX_W / width, MAX_H / height);
    const asIs =
      scale === 1 && file.size < AS_IS_BYTES && AS_IS_TYPES.includes(file.type);
    const blob = asIs
      ? file
      : await smaller(
          picture,
          Math.max(1, Math.round(width * scale)),
          Math.max(1, Math.round(height * scale)),
          tools,
        );
    return { base64: await base64Of(blob) };
  } finally {
    picture.close?.();
  }
};

/** The first picture pasted or dropped. */
export const pictureFrom = (data: DataTransfer | null): File | null => {
  if (!data) return null;
  const isPicture = (f: File | null): f is File =>
    !!f && f.type.startsWith('image/');
  return (
    Array.from(data.files ?? []).find(isPicture) ??
    Array.from(data.items ?? [])
      .map((item) => (item.kind === 'file' ? item.getAsFile() : null))
      .find(isPicture) ??
    null
  );
};
