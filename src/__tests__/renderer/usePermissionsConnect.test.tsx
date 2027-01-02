/** @jest-environment jsdom */
// Asked before the app was connected: the answer comes with the connection.
import { act, renderHook } from '@testing-library/react';
import type { LiveEvent } from '../../renderer/liveEvents';

let mockEmit: (e: LiveEvent) => void = () => {};
const mockInvoke = jest.fn();
jest.mock('../../renderer/liveEvents', () => ({
  subscribeLive: (fn: (e: LiveEvent) => void) => {
    mockEmit = fn;
    return () => {};
  },
}));

test('permissions are asked for again when the connection opens', async () => {
  (window as unknown as { electron: unknown }).electron = {
    ipcRenderer: { invoke: mockInvoke },
  };
  mockInvoke.mockResolvedValueOnce({ ok: false, error: 'not yet' });
  const { usePermissions } = await import('../../renderer/usePermissions');
  const { result } = renderHook(() => usePermissions());
  await act(async () => {});
  expect(result.current).toBeNull();
  mockInvoke.mockResolvedValue({ ok: true, data: { can: {}, viewAs: null } });
  const open = { event: 'liveStatus', data: { state: 'open' } } as never;
  await act(async () => mockEmit(open));
  expect(result.current).toMatchObject({ viewAs: null });
  // Known: a reconnect asks nothing more.
  await act(async () => mockEmit(open));
  expect(mockInvoke).toHaveBeenCalledTimes(2);
});
