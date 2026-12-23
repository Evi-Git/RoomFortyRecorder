/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

type Listener = (...args: unknown[]) => void;
const listeners = new Map<string, Listener[]>();
const push = (channel: string, ...args: unknown[]) =>
  (listeners.get(channel) ?? []).forEach((fn) => fn(...args));

const invoke = jest.fn();
const sendMessage = jest.fn();

Object.defineProperty(window, 'electron', {
  value: {
    ipcRenderer: {
      invoke,
      sendMessage,
      on: (channel: string, fn: Listener) => {
        listeners.set(channel, [...(listeners.get(channel) ?? []), fn]);
        return () =>
          listeners.set(
            channel,
            (listeners.get(channel) ?? []).filter((l) => l !== fn),
          );
      },
    },
  },
});

import {
  checkForAppUpdate,
  resetAppUpdateStoreForTests,
  restartToUpdate,
  startAppUpdateStore,
  useAppUpdate,
} from '../../renderer/updates/store';

beforeEach(() => {
  resetAppUpdateStoreForTests();
  listeners.clear();
  invoke.mockReset().mockResolvedValue({ state: 'idle' });
  sendMessage.mockClear();
});

describe('app update store', () => {
  test('something mounted later still knows the version', async () => {
    startAppUpdateStore();
    startAppUpdateStore();
    expect(listeners.get('updateVersionDisplay')).toHaveLength(1);
    expect(invoke).toHaveBeenCalledTimes(1);
    push('updateVersionDisplay', 'Room Forty Toolkit v1.9.196');

    const { result } = renderHook(() => useAppUpdate());
    await act(async () => {});
    expect(result.current).toEqual({
      version: '1.9.196',
      status: { state: 'idle' },
      ready: false,
    });
  });

  test('the first answer failing at launch is fine; a push follows', async () => {
    invoke.mockRejectedValue(new Error('No handler registered'));
    const { result } = renderHook(() => useAppUpdate());
    await act(async () => {});
    expect(result.current.status).toEqual({ state: 'idle' });

    act(() => push('updateStatus', { state: 'ready', version: '1.9.197' }));
    expect(result.current.status).toEqual({
      state: 'ready',
      version: '1.9.197',
    });
    expect(result.current.ready).toBe(true);
  });

  test('a push beats a slower first answer', async () => {
    let answer: (status: unknown) => void = () => {};
    invoke.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const { result } = renderHook(() => useAppUpdate());
    act(() => push('updateStatus', { state: 'upToDate' }));
    await act(async () => answer({ state: 'checking' }));
    expect(result.current.status).toEqual({ state: 'upToDate' });
  });

  test('the one-time updateAvailable push alone means ready', async () => {
    const { result } = renderHook(() => useAppUpdate());
    await act(async () => {});
    act(() => push('updateAvailable'));
    expect(result.current.ready).toBe(true);
  });

  test.each(['error', 'checking', 'downloading', 'upToDate'])(
    'a %s status after the announcement means it is not ready any more',
    async (state) => {
      const { result } = renderHook(() => useAppUpdate());
      await act(async () => {});
      act(() => {
        push('updateStatus', { state: 'ready', version: '1.9.197' });
        push('updateAvailable');
      });
      expect(result.current.ready).toBe(true);
      act(() => push('updateStatus', { state, message: 'x', percent: 0 }));
      expect(result.current.ready).toBe(false);
    },
  );

  test('after a failed install, Check for updates works again', async () => {
    const { result } = renderHook(() => useAppUpdate());
    await act(async () => {});
    act(() => push('updateAvailable'));
    // `idle` alone doesn't undo it.
    act(() => push('updateStatus', { state: 'idle' }));
    expect(result.current.ready).toBe(true);

    act(() => push('updateStatus', { state: 'error', message: 'Failed.' }));
    await act(() => checkForAppUpdate());
    expect(invoke).toHaveBeenLastCalledWith('checkForUpdates', []);
  });

  test('check for updates shows checking, then the answer', async () => {
    const { result } = renderHook(() => useAppUpdate());
    await act(async () => {});
    let answer: (status: unknown) => void = () => {};
    invoke.mockReturnValue(new Promise((resolve) => (answer = resolve)));

    let done: Promise<void> = Promise.resolve();
    act(() => {
      done = checkForAppUpdate();
    });
    expect(result.current.status).toEqual({ state: 'checking' });
    // A second click while it runs asks nothing more.
    await act(() => checkForAppUpdate());
    expect(invoke).toHaveBeenCalledTimes(2);

    await act(async () => {
      answer({ state: 'upToDate' });
      await done;
    });
    expect(result.current.status).toEqual({ state: 'upToDate' });
  });

  test('a failed check says so', async () => {
    const { result } = renderHook(() => useAppUpdate());
    await act(async () => {});
    invoke.mockRejectedValue(new Error('boom'));
    await act(() => checkForAppUpdate());
    expect(result.current.status).toEqual({
      state: 'error',
      message: 'Update check failed.',
    });
  });

  test('restart to update asks main to install', () => {
    restartToUpdate();
    expect(sendMessage).toHaveBeenCalledWith('doAppUpdate', []);
  });
});
