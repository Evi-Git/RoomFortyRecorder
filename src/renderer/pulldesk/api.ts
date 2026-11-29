import type { Response } from './types';

export const ipc = window.electron.ipcRenderer;

export const call = <T>(request: Record<string, unknown>) =>
  ipc.invoke('pullDesk', [request]) as Promise<Response<T>>;
