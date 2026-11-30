/**
 * [RoomFortyRecorder] The Admin page's calls to the guild server through the
 * main process (`pullDesk` actions, see the wave 1 contract).
 */

export type Response<T> = { ok: true; data: T } | { ok: false; error: string };

const ipc = window.electron.ipcRenderer;

export const call = <T>(request: Record<string, unknown>) =>
  ipc.invoke('pullDesk', [request]) as Promise<Response<T>>;

/** An older guild server answers "Not found" for a route it doesn't have. */
export const isNotFound = (error: string) =>
  /^not found\.?$/i.test(error.trim());
