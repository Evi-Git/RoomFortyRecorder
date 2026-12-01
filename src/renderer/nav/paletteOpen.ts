/**
 * [RoomFortyRecorder] Whether the Ctrl+K palette ("Search or jump to") is
 * open. The sidebar's search box and Home open it; the palette itself
 * (mounted once, in App) closes it. Ctrl+K is handled by the palette.
 */
import { useSyncExternalStore } from 'react';

let open = false;
const listeners = new Set<() => void>();

const set = (next: boolean) => {
  if (open === next) return;
  open = next;
  listeners.forEach((listener) => listener());
};

/** For event handlers (not render): is the palette open right now? */
export const isPaletteOpen = () => open;

export const openPalette = () => set(true);
export const closePalette = () => set(false);
export const togglePalette = () => set(!open);

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const usePaletteOpen = () => useSyncExternalStore(subscribe, () => open);
