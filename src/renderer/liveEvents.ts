/**
 * [RoomFortyRecorder] The live channel from the guild server (SSE, held by
 * the main process) as the renderer sees it: `liveEvent` pushes
 * `{ event, data, id }` for every server event, and `{ event: 'liveStatus',
 * data }` whenever the stream's state changes. One IPC subscription is shared
 * by every listener (never `removeAllListeners`: pages stay mounted).
 */

export type LiveStatus = {
  state: 'connecting' | 'open' | 'closed' | 'off';
  connectionId: string | null;
  /** Epoch milliseconds. */
  since: number;
};

export type LiveEvent = { event: string; data: unknown; id?: string | null };

type Listener = (event: LiveEvent) => void;

const ipc = window.electron.ipcRenderer;
const CHANNEL = 'liveEvent' as Parameters<typeof ipc.on>[0];

const listeners = new Set<Listener>();
let detach: (() => void) | undefined;

/** Listen to live events; returns the unsubscribe. */
export const subscribeLive = (listener: Listener) => {
  listeners.add(listener);
  detach ??= ipc.on(CHANNEL, (...args: unknown[]) => {
    const payload = args[0] as LiveEvent | undefined;
    if (!payload || typeof payload.event !== 'string') return;
    listeners.forEach((fn) => fn(payload));
  });
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      detach?.();
      detach = undefined;
    }
  };
};
