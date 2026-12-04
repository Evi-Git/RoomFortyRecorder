/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';
import type { LoadResult } from '../../renderer/home/useCardData';

jest.mock('../../renderer/liveEvents', () => ({
  subscribeLive: () => () => {},
}));

const installElectron = () => {
  (window as unknown as { electron: unknown }).electron = {
    ipcRenderer: {
      on: () => () => {},
    },
  };
};

describe('useCardData', () => {
  beforeEach(() => {
    installElectron();
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible',
    });
  });

  test('refreshKey refreshes in place without wiping data, while refetchKey wipes', async () => {
    const { useCardData } = await import('../../renderer/home/useCardData');
    let resolveNext: ((v: LoadResult<string>) => void) | null = null;
    const load = jest
      .fn<Promise<LoadResult<string>>, []>()
      .mockResolvedValueOnce({ ok: true, data: 'first' })
      .mockImplementationOnce(
        () =>
          new Promise<LoadResult<string>>((r) => {
            resolveNext = r;
          }),
      )
      .mockResolvedValueOnce({ ok: true, data: 'other-user' });

    const { result, rerender } = renderHook(
      ({
        refetchKey,
        refreshKey,
      }: {
        refetchKey: string;
        refreshKey: string;
      }) =>
        useCardData<string>({
          active: true,
          load,
          refetchKey,
          refreshKey,
        }),
      { initialProps: { refetchKey: 'Alice:', refreshKey: 'connected' } },
    );

    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');
    expect(result.current.data).toBe('first');
    expect(load).toHaveBeenCalledTimes(1);

    // Outage / 401 recheck blip: refreshKey drops to ''. Data stays intact, no extra fetch.
    rerender({ refetchKey: 'Alice:', refreshKey: '' });
    expect(result.current.status).toBe('ready');
    expect(result.current.data).toBe('first');
    expect(load).toHaveBeenCalledTimes(1);

    // Reconnect: refreshKey returns to 'connected'. Refetches in place without wiping old data.
    rerender({ refetchKey: 'Alice:', refreshKey: 'connected' });
    expect(result.current.status).toBe('ready');
    expect(result.current.data).toBe('first');
    expect(load).toHaveBeenCalledTimes(2);

    // Even if that reconnect refresh fails, cached data stays on screen.
    await act(async () => {
      resolveNext?.({ ok: false, error: 'temporary outage' });
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');
    expect(result.current.data).toBe('first');

    // Changing identity (refetchKey) wipes cached data and reloads.
    rerender({ refetchKey: 'Bob:', refreshKey: 'connected' });
    expect(result.current.data).toBeNull();
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.data).toBe('other-user');
    expect(load).toHaveBeenCalledTimes(3);
  });
});
