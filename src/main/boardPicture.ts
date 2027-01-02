// [RoomFortyRecorder] Strategy board map pictures on their way between the
// guild server and the page (docs/StrategyBoard.md). Kept nowhere on disk.

const NAME = /^[a-f0-9]{64}\.(png|jpg|webp)$/;
const MAX_BYTES = 3 * 1024 * 1024;
/** As long as that gets in base64. */
const MAX_BASE64 = Math.ceil(MAX_BYTES / 3) * 4;
const TOO_BIG = 'A map picture can be at most 3 MB';

/** A picture as a data: URL. `load` gets a checked name only. */
export const boardPictureUrl = async (
  name: unknown,
  load: (name: string) => Promise<ArrayBuffer>,
): Promise<string> => {
  const ext = typeof name === 'string' ? NAME.exec(name)?.[1] : undefined;
  if (!ext) throw new Error('Not a map picture');
  const type = ext === 'jpg' ? 'jpeg' : ext;
  const bytes = Buffer.from(await load(name as string));
  return `data:image/${type};base64,${bytes.toString('base64')}`;
};

/** The bytes to upload. */
export const boardPictureBytes = (base64: unknown): Buffer => {
  if (typeof base64 !== 'string') throw new Error('Not a map picture');
  if (base64.length > MAX_BASE64) throw new Error(TOO_BIG);
  const bytes = Buffer.from(base64, 'base64');
  if (!bytes.length) throw new Error('Not a map picture');
  if (bytes.length > MAX_BYTES) throw new Error(TOO_BIG);
  return bytes;
};
