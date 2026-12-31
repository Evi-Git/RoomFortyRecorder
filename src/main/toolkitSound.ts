// [RoomFortyRecorder] A sound pack file as a data: URL, for the Play button on
// aura sounds (the renderer can't read the app's folders).
import { promises as fs } from 'fs';
import path from 'path';

const FILE = /^(Voice|Alerts)\/[A-Za-z0-9 _-]+\.ogg$/;

/** `root`: the pack's folder. null for anything that isn't one of its sounds. */
const toolkitSoundUrl = async (root: string, file: unknown) => {
  if (typeof file !== 'string' || !FILE.test(file)) return null;
  try {
    const bytes = await fs.readFile(path.join(root, file));
    return `data:audio/ogg;base64,${bytes.toString('base64')}`;
  } catch {
    return null;
  }
};

export default toolkitSoundUrl;
