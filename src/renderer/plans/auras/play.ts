// [RoomFortyRecorder] Hear a sound pack sound in the app, one at a time.
import { toast } from '../../components/Toast/useToast';

let playing: HTMLAudioElement | null = null;

const playSound = async (file: string) => {
  try {
    const url = await window.electron.ipcRenderer.invoke('toolkitSound', [
      file,
    ]);
    if (typeof url !== 'string') throw new Error('missing');
    playing?.pause();
    playing = new Audio(url);
    await playing.play();
  } catch (error) {
    // Pausing the last one rejects its play() call: not a failure.
    if ((error as { name?: string })?.name === 'AbortError') return;
    toast({ title: "Couldn't play that sound" });
  }
};

export default playSound;
