/**
 * [RoomFortyRecorder] Whether the sidebar status strip's details are open.
 * The strip itself opens and closes them; Home's "needs your attention"
 * chips open them from outside (failed uploads, a fatal recorder error).
 */
import { useSyncExternalStore } from 'react';

let open = false;
const listeners = new Set<() => void>();

const set = (next: boolean) => {
  if (open === next) return;
  open = next;
  listeners.forEach((listener) => listener());
};

/** For event handlers (not render): are the details open right now? */
export const isStatusDetailsOpen = () => open;

export const openStatusDetails = () => set(true);
export const closeStatusDetails = () => set(false);

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const useStatusDetailsOpen = () =>
  useSyncExternalStore(subscribe, () => open);
