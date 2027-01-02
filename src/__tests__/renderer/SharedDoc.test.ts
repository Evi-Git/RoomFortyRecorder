/** @jest-environment jsdom */

import { act, renderHook, waitFor } from '@testing-library/react';
import { BG_GIVE_UP_MS, useSharedDoc } from '../../renderer/plans/usePlanDoc';
import * as api from '../../renderer/plans/api';
import { toast } from '../../renderer/components/Toast/useToast';

const listeners = new Set<(e: { event: string; data: unknown }) => void>();
const emit = (event: string, data: unknown = {}) =>
  [...listeners].forEach((fn) => fn({ event, data }));
jest.mock('../../renderer/liveEvents', () => ({
  subscribeLive: (fn: (e: { event: string; data: unknown }) => void) => {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
}));
jest.mock('../../renderer/components/Toast/useToast', () => ({
  toast: jest.fn(),
}));
jest.mock('../../renderer/plans/api', () => ({
  PLAN_TYPE: 'plan',
  isRefusal: (a: { ok: boolean; status?: number }) => !a.ok && !!a.status,
  isSignedOut: jest.fn(),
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

let account = 'Evi';

beforeEach(() => {
  jest.clearAllMocks();
  account = 'Evi';
  Object.assign(window, {
    electron: { ipcRenderer: { sendSync: () => account } },
  });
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

  it("leaves the next document's catch-up alone when an old one ends", async () => {
    const since = { ok: true, data: { version: 1, batches: [] } } as never;
    const answers: ((a: never) => void)[] = [];
    mocked.docOpsSince.mockImplementation(
      () =>
        new Promise((resolve) => {
          answers.push(resolve);
        }) as never,
    );
    const { result, rerender } = renderHook(
      ({ id }) => useSharedDoc('t', id, EMPTY),
      { initialProps: { id: 'a' } },
    );
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(async () => emit('resync'));
    rerender({ id: 'b' });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(async () => emit('resync'));
    expect(mocked.docOpsSince).toHaveBeenCalledTimes(2);
    await act(async () => answers[0](since));
    // b's catch-up is still out: another ask joins it.
    await act(async () => emit('resync'));
    expect(mocked.docOpsSince).toHaveBeenCalledTimes(2);
    // And the lock goes when b's own one ends.
    await act(async () => answers[1](since));
    await act(async () => emit('resync'));
    expect(mocked.docOpsSince).toHaveBeenCalledTimes(3);
  });

  it('keeps no older step that could change what replaced the document', async () => {
    const { result } = renderHook(() => useSharedDoc('setup', 'x', EMPTY));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    act(() => result.current.send(SET));
    act(() => result.current.undo());
    act(() => result.current.send(SET));
    act(() => result.current.undo());
    expect(result.current.canRedo).toBe(true);
    act(() => result.current.send(SET));
    act(() =>
      result.current.send([{ op: 'set', path: ['a'], value: 2 }], {
        replace: true,
      }),
    );
    expect(result.current.canUndo).toBe(false);
    expect(result.current.canRedo).toBe(false);
    act(() => result.current.undo());
    expect(result.current.data).toEqual({ a: 2 });
  });

  it('follows a strategy guide again when one is hidden or shown', async () => {
    const guide = renderHook(() => useSharedDoc('boards', 'x', EMPTY));
    await waitFor(() => expect(guide.result.current.status).toBe('ready'));
    mocked.subscribeDocs.mockClear();
    mocked.docOpsSince.mockClear();
    await act(async () => emit('boards'));
    expect(mocked.subscribeDocs).toHaveBeenCalledTimes(1);
    expect(mocked.docOpsSince).toHaveBeenCalledTimes(1);
    guide.unmount();
    const plan = renderHook(() => useSharedDoc('plan', 'x', EMPTY));
    await waitFor(() => expect(plan.result.current.status).toBe('ready'));
    mocked.subscribeDocs.mockClear();
    await act(async () => emit('boards'));
    expect(mocked.subscribeDocs).not.toHaveBeenCalled();
  });

  it('opens a guide it was refused once it is shown', async () => {
    mocked.getDoc.mockResolvedValueOnce({
      ok: false,
      status: 403,
      error: 'No',
    } as never);
    const guide = renderHook(() => useSharedDoc('boards', 'x', EMPTY));
    await waitFor(() => expect(guide.result.current.status).toBe('failed'));
    await act(async () => emit('boards'));
    await waitFor(() => expect(guide.result.current.status).toBe('ready'));
  });

  it('a change to what is gone already is no step to undo', async () => {
    const { result } = renderHook(() => useSharedDoc('boards', 'x', EMPTY));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    act(() =>
      result.current.send(
        [{ op: 'set', path: ['pages', 'pgone1234', 'title'], value: 'A' }],
        { skipGone: true },
      ),
    );
    expect(result.current.canUndo).toBe(false);
    expect(mocked.postDocOps).not.toHaveBeenCalled();
  });

  it('does not load or subscribe without a document id', () => {
    renderHook(() => useSharedDoc('roster', null, EMPTY));
    expect(mocked.getDoc).not.toHaveBeenCalled();
    expect(mocked.subscribeDocs).not.toHaveBeenCalled();
  });
});

describe('a server that came back with an older copy', () => {
  const copy = (data: unknown, version: number) =>
    ({ ok: true, data: { data, version } }) as never;
  const reset = { ok: true, data: { version: 104, reset: true } } as never;
  const theirs = {
    type: 't',
    id: 'x',
    version: 105,
    opId: 'theirs',
    ops: [{ op: 'set', path: ['b'], value: 'their edit' }],
  };

  const open = async () => {
    mocked.getDoc.mockResolvedValueOnce(copy({ a: 'lost edit' }, 105));
    const hook = renderHook(() => useSharedDoc<object>('t', 'x', EMPTY));
    await waitFor(() => expect(hook.result.current.status).toBe('ready'));
    return hook;
  };

  it("takes the server's copy and follows the next change", async () => {
    const { result } = await open();
    mocked.docOpsSince.mockResolvedValue(reset);
    mocked.getDoc.mockResolvedValue(copy({ a: 'server' }, 104));
    await act(async () => emit('resync'));
    expect(result.current.version).toBe(104);
    expect(result.current.data).toEqual({ a: 'server' });
    await act(async () => emit('doc', theirs));
    expect(result.current.data).toEqual({ a: 'server', b: 'their edit' });
  });

  it('misses nothing that arrives while the copy is loading, or if that fails', async () => {
    const { result } = await open();
    mocked.docOpsSince.mockResolvedValueOnce(reset);
    mocked.getDoc.mockResolvedValueOnce({ ok: false, error: 'busy' } as never);
    await act(async () => emit('resync'));
    // The next look loads the copy, though the server is at 105 again.
    let answer: (a: unknown) => void = () => {};
    mocked.getDoc.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }) as never,
    );
    mocked.docOpsSince.mockResolvedValueOnce({
      ok: true,
      data: { version: 105, batches: [theirs] },
    } as never);
    await act(async () => emit('resync'));
    await act(async () => emit('doc', theirs));
    await act(async () => answer(copy({ a: 'server' }, 104)));
    expect(result.current.version).toBe(105);
    expect(result.current.data).toEqual({ a: 'server', b: 'their edit' });
  });

  it('notices when our own change gets a version we already had', async () => {
    const { result } = await open();
    mocked.postDocOps.mockResolvedValueOnce(copy(null, 105));
    mocked.getDoc.mockResolvedValue(copy({ a: 1, server: true }, 105));
    await act(async () => result.current.send(SET));
    expect(mocked.postDocOps).toHaveBeenCalledTimes(1);
    expect(result.current.data).toEqual({ a: 1, server: true });
    expect(result.current.saving).toBe(false);
  });

  it('does not go backwards when a second load answers late', async () => {
    const { result } = await open();
    const answers: ((a: never) => void)[] = [];
    mocked.getDoc.mockImplementation(
      () =>
        new Promise((resolve) => {
          answers.push(resolve);
        }) as never,
    );
    mocked.docOpsSince.mockResolvedValue(reset);
    await act(async () => emit('resync'));
    await act(async () => result.current.reload());
    expect(answers).toHaveLength(2);
    await act(async () => answers[1](copy({ a: 'server' }, 104)));
    await act(async () => emit('doc', theirs));
    expect(result.current.version).toBe(105);
    await act(async () => answers[0](copy({ a: 'server' }, 104)));
    expect(result.current.version).toBe(105);
    expect(result.current.data).toEqual({ a: 'server', b: 'their edit' });
  });

  it('sends an unsent change on top of the older copy', async () => {
    const { result } = await open();
    await act(async () => result.current.send(SET)); // never answers
    mocked.docOpsSince.mockResolvedValue(reset);
    mocked.getDoc.mockResolvedValue(copy({ a: 'server', c: 1 }, 104));
    await act(async () => emit('resync'));
    expect(result.current.version).toBe(104);
    expect(result.current.data).toEqual({ a: 1, c: 1 });
    expect(result.current.saving).toBe(true);
  });
});

describe('a document that failed to load', () => {
  const LOADED = { ok: true, data: { data: { a: 1 }, version: 3 } } as never;
  const wait = (ms: number) =>
    act(async () => {
      await jest.advanceTimersByTimeAsync(ms);
    });
  const failOnce = async (answer: object) => {
    mocked.getDoc.mockResolvedValue({
      ok: false,
      error: 'no',
      ...answer,
    } as never);
    const { result } = renderHook(() => useSharedDoc('t', 'x', EMPTY));
    await wait(0);
    expect(result.current.status).toBe('failed');
    expect(mocked.getDoc).toHaveBeenCalledTimes(1);
    return result;
  };

  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it.each([
    ['the next poll', () => {}, 5000],
    // Signed out when the page opened; the first connection has no resync.
    ['sign-in', () => emit('liveStatus', { state: 'open' }), 0],
    ['resync', () => emit('resync'), 0],
    ['new permissions', () => emit('permissions'), 0],
  ])('loads on %s, and can then be changed', async (_name, event, ms) => {
    const result = await failOnce({ signedOut: true });
    mocked.getDoc.mockResolvedValue(LOADED);
    act(event);
    await wait(ms);
    expect(result.current.status).toBe('ready');
    expect(result.current.data).toEqual({ a: 1 });
    act(() => result.current.send(SET));
    expect(mocked.postDocOps).toHaveBeenCalledTimes(1);
  });

  it.each([403, 404])('does not ask again after a %i', async (status) => {
    const result = await failOnce({ status });
    act(() => emit('resync'));
    await wait(10 * 60000);
    expect(mocked.getDoc).toHaveBeenCalledTimes(1);
    // Until the permissions change: one more look.
    act(() => emit('permissions'));
    await wait(10 * 60000);
    expect(mocked.getDoc).toHaveBeenCalledTimes(2);
    expect(result.current.status).toBe('failed');
  });

  it('asks only once while the first load is on its way', async () => {
    mocked.getDoc.mockReturnValue(new Promise(() => {}) as never);
    renderHook(() => useSharedDoc('t', 'x', EMPTY));
    act(() => emit('liveStatus', { state: 'open' }));
    act(() => emit('resync'));
    await wait(20000);
    expect(mocked.getDoc).toHaveBeenCalledTimes(1);
  });
});

describe('changes left behind on another document', () => {
  const PLAN = '3182-16-2026-12-22';
  const OFFLINE = { ok: false, error: 'offline' } as never;
  const sentTo = (id: string) =>
    mocked.postDocOps.mock.calls.filter((c) => c[1] === id).length;
  const wait = (ms: number) =>
    act(async () => {
      await jest.advanceTimersByTimeAsync(ms);
    });

  /** Two changes on PLAN while the server is away, then on to another plan. */
  const leaveTwoChanges = async (ops = SET) => {
    mocked.postDocOps.mockResolvedValue(OFFLINE);
    const hook = renderHook(({ id }) => useSharedDoc('plan', id, EMPTY), {
      initialProps: { id: PLAN },
    });
    await wait(0);
    act(() => hook.result.current.send(ops));
    act(() => hook.result.current.send(ops));
    await wait(0);
    expect(hook.result.current.offline).toBe(true);
    hook.rerender({ id: '3183-16-2026-12-22' });
    await wait(0);
    return hook;
  };

  beforeEach(() => {
    jest.useFakeTimers();
    mocked.docOpsSince.mockResolvedValue({
      ok: true,
      data: { version: 1, batches: [] },
    } as never);
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('keeps trying until the server is back, then sends them in order', async () => {
    const hook = await leaveTwoChanges();
    await wait(5 * 60000);
    const before = mocked.postDocOps.mock.calls.length;
    mocked.postDocOps.mockResolvedValue({
      ok: true,
      data: { version: 2 },
    } as never);
    // The live stream is back: no need to wait for the next try.
    act(() => emit('liveStatus', { state: 'open' }));
    await wait(0);
    const sent = mocked.postDocOps.mock.calls.slice(before);
    expect(sent.map((c) => c[1])).toEqual([PLAN, PLAN]);
    expect(sent[0][2]).not.toBe(sent[1][2]);
    await wait(BG_GIVE_UP_MS);
    expect(mocked.postDocOps.mock.calls.length).toBe(before + 2);
    expect(toast).not.toHaveBeenCalled();
    hook.unmount();
  });

  it('gives up after 10 minutes and says so once', async () => {
    const hook = await leaveTwoChanges();
    await wait(BG_GIVE_UP_MS - 1000);
    expect(toast).not.toHaveBeenCalled();
    await wait(2000);
    const tries = sentTo(PLAN);
    expect(toast).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "2 changes weren't saved",
        description:
          "In the cooldown plan for the week of Dec 22: the guild server couldn't be reached for 10 minutes.",
      }),
    );
    await wait(BG_GIVE_UP_MS);
    expect(sentTo(PLAN)).toBe(tries);
    hook.unmount();
  });

  it("passes on the server's refusal and sends nothing after it", async () => {
    const hook = await leaveTwoChanges();
    mocked.postDocOps.mockResolvedValue({
      ok: false,
      status: 403,
      error: 'Only officers can change that',
    } as never);
    const before = sentTo(PLAN);
    await wait(2 * 60000);
    expect(sentTo(PLAN)).toBe(before + 1);
    expect(toast).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({
        description: expect.stringContaining('Only officers can change that'),
      }),
    );
    hook.unmount();
  });

  it.each([
    ['signing out', () => emit('liveStatus', { state: 'off' })],
    [
      'another account',
      () => {
        account = 'Zed';
        emit('liveStatus', { state: 'open' });
      },
    ],
  ])('stops on %s', async (_name, leave) => {
    const hook = await leaveTwoChanges();
    mocked.postDocOps.mockResolvedValue({
      ok: true,
      data: { version: 2 },
    } as never);
    const before = sentTo(PLAN);
    act(leave);
    await wait(BG_GIVE_UP_MS);
    expect(sentTo(PLAN)).toBe(before);
    expect(toast).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({
        description: expect.stringContaining('you were signed out'),
      }),
    );
    hook.unmount();
  });

  it('gives up at once when a send answers that we are signed out', async () => {
    const hook = await leaveTwoChanges();
    mocked.postDocOps.mockResolvedValue({
      ok: false,
      status: 401,
      signedOut: true,
      error: 'Sign in again',
    } as never);
    mocked.isSignedOut.mockResolvedValue(true);
    const before = sentTo(PLAN);
    await wait(60000);
    expect(sentTo(PLAN)).toBe(before + 1);
    expect(toast).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({
        description: expect.stringContaining('you were signed out'),
      }),
    );
    hook.unmount();
  });

  it('keeps the changes while the sign-in is only being checked again', async () => {
    const hook = await leaveTwoChanges();
    mocked.isSignedOut.mockResolvedValue(false);
    mocked.postDocOps.mockResolvedValueOnce({
      ok: false,
      signedOut: true,
      error: 'Sign in with Discord in Cloud settings to use the pull desk.',
    } as never);
    mocked.postDocOps.mockResolvedValue({
      ok: true,
      data: { version: 2 },
    } as never);
    const before = sentTo(PLAN);
    await wait(60000);
    expect(sentTo(PLAN)).toBe(before + 3);
    expect(toast).not.toHaveBeenCalled();
    hook.unmount();
  });

  it('sends what was left behind first before what was left behind later', async () => {
    const first = await leaveTwoChanges();
    first.unmount();
    // Back on the same plan (the server answers reads), changed and left again.
    const again = await leaveTwoChanges([{ ...SET[0], value: 2 }]);
    again.unmount();
    const before = mocked.postDocOps.mock.calls.length;
    mocked.postDocOps.mockResolvedValue({
      ok: true,
      data: { version: 2 },
    } as never);
    await wait(60000);
    const sent = mocked.postDocOps.mock.calls.slice(before);
    expect(sent.map((c) => c[4])).toEqual([
      SET,
      SET,
      [{ ...SET[0], value: 2 }],
      [{ ...SET[0], value: 2 }],
    ]);
    expect(toast).not.toHaveBeenCalled();
  });

  it('left behind: what was removed meanwhile does not take the rest along', async () => {
    const doc = (data: unknown) =>
      ({ ok: true, data: { data, version: 1, updatedAt: 1 } }) as never;
    const page = { title: '', phase: '', pos: 1, text: '' };
    const title = (id: string) => ({
      op: 'set' as const,
      path: ['pages', id, 'title'],
      value: 'A',
    });
    mocked.getDoc.mockResolvedValue(
      doc({ pages: { pone12345: page, ptwo12345: page } }),
    );
    mocked.postDocOps.mockResolvedValue(OFFLINE);
    const hook = renderHook(() => useSharedDoc('boards', 'x', EMPTY));
    await wait(0);
    for (const id of ['pone12345', 'ptwo12345'])
      act(() => hook.result.current.send([title(id)], { skipGone: true }));
    await wait(0);
    hook.unmount();
    mocked.getDoc.mockResolvedValue(doc({ pages: { ptwo12345: page } }));
    mocked.postDocOps.mockImplementation((async (
      _type: string,
      _id: string,
      _opId: string,
      _base: number,
      ops: { path: string[] }[],
    ) =>
      ops[0].path[1] === 'pone12345'
        ? { ok: false, status: 403, error: 'Gone' }
        : { ok: true, data: { version: 2 } }) as never);
    await wait(60000);
    expect(mocked.postDocOps.mock.calls.at(-1)?.[4]).toEqual([
      title('ptwo12345'),
    ]);
    expect(toast).not.toHaveBeenCalled();
  });
});
