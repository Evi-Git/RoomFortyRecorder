/** @jest-environment jsdom */

import { act, renderHook, waitFor } from '@testing-library/react';
import { useSharedDoc } from '../../renderer/plans/usePlanDoc';
import * as api from '../../renderer/plans/api';

jest.mock('../../renderer/liveEvents', () => ({
  subscribeLive: () => () => {},
}));
jest.mock('../../renderer/plans/api', () => ({
  isRefusal: () => false,
  getDoc: jest.fn(),
  postDocOps: jest.fn(),
  docOpsSince: jest.fn(),
  subscribeDocs: jest.fn(),
  unsubscribeDocs: jest.fn(),
}));

// jsdom has no structuredClone.
global.structuredClone ??= <T>(v: T): T => JSON.parse(JSON.stringify(v));

const mocked = api as jest.Mocked<typeof api>;
const EMPTY = {};
const SET = [{ op: 'set' as const, path: ['a'], value: 1 }];

beforeEach(() => {
  jest.clearAllMocks();
  mocked.getDoc.mockResolvedValue({
    ok: true,
    data: { data: {}, version: 1 },
  } as never);
  // A save that never answers: the batch stays unsent.
  mocked.postDocOps.mockReturnValue(new Promise(() => {}) as never);
  mocked.subscribeDocs.mockResolvedValue({
    ok: true,
    data: { docs: [], refused: [] },
  } as never);
  mocked.unsubscribeDocs.mockResolvedValue({ ok: true, data: {} } as never);
});

describe('useSharedDoc', () => {
  it('sends nothing after it was unmounted', async () => {
    const { result, unmount } = renderHook(() =>
      useSharedDoc('roster', 'team', EMPTY),
    );
    await waitFor(() => expect(result.current.status).toBe('ready'));
    const { send } = result.current;
    unmount();
    mocked.postDocOps.mockClear();
    act(() => send(SET));
    expect(mocked.postDocOps).not.toHaveBeenCalled();
  });

  it('treats a new type with the same id as another document', async () => {
    const { result, rerender } = renderHook(
      ({ type }) => useSharedDoc(type, 'x', EMPTY),
      { initialProps: { type: 'a' } },
    );
    await waitFor(() => expect(result.current.status).toBe('ready'));
    act(() => result.current.send(SET));
    expect(mocked.postDocOps).toHaveBeenCalledTimes(1);
    mocked.postDocOps.mockClear();
    rerender({ type: 'b' });
    // The old document's unsent batch goes out under its own type.
    expect(mocked.postDocOps).toHaveBeenCalledTimes(1);
    expect(mocked.postDocOps.mock.calls[0][0]).toBe('a');
    await waitFor(() =>
      expect(mocked.getDoc).toHaveBeenLastCalledWith('b', 'x'),
    );
  });

  it('does not load or subscribe without a document id', () => {
    renderHook(() => useSharedDoc('roster', null, EMPTY));
    expect(mocked.getDoc).not.toHaveBeenCalled();
    expect(mocked.subscribeDocs).not.toHaveBeenCalled();
  });
});
