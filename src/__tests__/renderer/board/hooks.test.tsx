/** @jest-environment jsdom */

import React from 'react';
import { act, renderHook } from '@testing-library/react';
import type { LiveEvent } from '../../../renderer/liveEvents';
import * as api from '../../../renderer/board/api';
import {
  PEOPLE_MS,
  resetPicturesForTests,
  useBoardList,
  useBoardPeople,
  usePicture,
} from '../../../renderer/board/useBoards';
import { TabContext } from '../../../renderer/tabs/tabs';

const listeners = new Set<(e: LiveEvent) => void>();
const emit = (event: string, data: unknown = null) =>
  act(async () => {
    listeners.forEach((fn) => fn({ event, data }));
  });
jest.mock('../../../renderer/liveEvents', () => ({
  subscribeLive: (fn: (e: LiveEvent) => void) => {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
}));
jest.mock('../../../renderer/board/api', () => ({
  listBoards: jest.fn(),
  listPeople: jest.fn(),
  getPicture: jest.fn(),
}));

const mocked = api as jest.Mocked<typeof api>;

const settle = () => act(async () => {});

const deferred = <T,>() => {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
};

const guide = (id: string) => ({ id, encounterId: 1, difficultyId: 16 });
const boards = (...ids: string[]) => ({
  ok: true as const,
  data: { guides: ids.map(guide), bosses: [] },
});
const no = (status?: number) => ({ ok: false as const, error: 'no', status });
const names = (name: string) => ({
  ok: true as const,
  data: {
    people: {
      haaaaaaaa: { name, class: '', spec: 0, role: '', status: 'main' },
    },
  },
});

beforeEach(() => {
  jest.resetAllMocks();
  listeners.clear();
  resetPicturesForTests();
});

describe('useBoardList', () => {
  it('says when the server is from before the board', async () => {
    mocked.listBoards.mockResolvedValue(no(404));
    const { result } = renderHook(() => useBoardList());
    expect(result.current.status).toBe('loading');
    await settle();
    expect(result.current.status).toBe('old');
  });

  it('asks again on the events that change it', async () => {
    mocked.listBoards.mockResolvedValue(boards('1-16'));
    const { result, unmount } = renderHook(() => useBoardList());
    await settle();
    await emit('boards');
    await emit('resync');
    await emit('permissions');
    // Only after a failed ask.
    await emit('liveStatus', { state: 'open' });
    await emit('doc');
    expect(mocked.listBoards).toHaveBeenCalledTimes(4);
    mocked.listBoards.mockResolvedValueOnce(no());
    await emit('boards');
    // The list that is there stays.
    expect(result.current.status).toBe('ready');
    expect(result.current.guides).toHaveLength(1);
    expect(result.current.error).toBe('no');
    await emit('liveStatus', { state: 'open' });
    expect(result.current.error).toBeNull();
    unmount();
    expect(listeners.size).toBe(0);
  });

  it('drops the list on a 403, and reload asks again', async () => {
    mocked.listBoards.mockResolvedValueOnce(boards('1-16'));
    const { result } = renderHook(() => useBoardList());
    await settle();
    mocked.listBoards.mockResolvedValueOnce(no(403));
    await emit('permissions');
    expect(result.current.status).toBe('failed');
    expect(result.current.guides).toEqual([]);
    mocked.listBoards.mockResolvedValueOnce(boards('2-16'));
    await act(async () => result.current.reload());
    expect(result.current.status).toBe('ready');
  });

  it('ignores an older answer that arrives late', async () => {
    const first = deferred<ReturnType<typeof boards>>();
    mocked.listBoards.mockReturnValueOnce(first.promise);
    mocked.listBoards.mockResolvedValueOnce(boards('2-16'));
    const { result } = renderHook(() => useBoardList());
    await emit('boards');
    await act(async () => first.resolve(boards('1-16')));
    expect(result.current.guides.map((g) => g.id)).toEqual(['2-16']);
  });
});

describe('useBoardPeople', () => {
  afterEach(() => jest.useRealTimers());

  it('keeps the names when an ask fails', async () => {
    mocked.listPeople.mockResolvedValueOnce(names('Alpha'));
    const { result } = renderHook(() => useBoardPeople());
    expect(result.current.loaded).toBe(false);
    await settle();
    mocked.listPeople.mockResolvedValueOnce(no());
    await emit('resync');
    expect(result.current.loaded).toBe(true);
    expect(result.current.failed).toBe(true);
    expect(result.current.people.haaaaaaaa.name).toBe('Alpha');
  });

  it('asks every minute while its tab is showing, and when it is again', async () => {
    jest.useFakeTimers();
    mocked.listPeople.mockResolvedValue(names('Alpha'));
    let active = true;
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <TabContext.Provider value={{ active } as never}>
        {children}
      </TabContext.Provider>
    );
    const { rerender } = renderHook(() => useBoardPeople(), { wrapper });
    const wait = () =>
      act(async () => {
        jest.advanceTimersByTime(PEOPLE_MS);
      });
    await settle();
    await wait();
    expect(mocked.listPeople).toHaveBeenCalledTimes(2);
    active = false;
    rerender();
    await wait();
    expect(mocked.listPeople).toHaveBeenCalledTimes(2);
    active = true;
    rerender();
    await settle();
    expect(mocked.listPeople).toHaveBeenCalledTimes(3);
  });
});

describe('usePicture', () => {
  const url = (n: string) => ({ ok: true as const, data: `data:${n}` });

  it('never shows the picture of another name, and keeps what it loaded', async () => {
    const second = deferred<ReturnType<typeof url>>();
    mocked.getPicture.mockResolvedValueOnce(url('a'));
    mocked.getPicture.mockReturnValueOnce(second.promise);
    const seen: [string | undefined, string | null][] = [];
    const { result, rerender } = renderHook(
      ({ name }: { name?: string }) => {
        const got = usePicture(name);
        seen.push([name, got.url]);
        return got;
      },
      { initialProps: { name: 'a' } as { name?: string } },
    );
    await settle();
    expect(result.current.url).toBe('data:a');
    rerender({ name: 'b' });
    expect(result.current.url).toBeNull();
    await act(async () => second.resolve(url('b')));
    expect(result.current.url).toBe('data:b');
    rerender({ name: 'a' });
    await settle();
    expect(result.current.url).toBe('data:a');
    expect(mocked.getPicture).toHaveBeenCalledTimes(2);
    expect(seen.filter(([n, u]) => u && u !== `data:${n}`)).toEqual([]);
    rerender({ name: undefined });
    expect(result.current.url).toBeNull();
  });

  it('can try a failed picture again', async () => {
    mocked.getPicture.mockResolvedValueOnce(no());
    const { result } = renderHook(() => usePicture('a'));
    await settle();
    expect(result.current.failed).toBe(true);
    mocked.getPicture.mockResolvedValueOnce(url('a'));
    await act(async () => result.current.retry());
    expect(result.current.failed).toBe(false);
    expect(result.current.url).toBe('data:a');
  });

  it('keeps the last 12', async () => {
    mocked.getPicture.mockImplementation(async (name) => url(name));
    const { result, rerender } = renderHook(({ name }) => usePicture(name), {
      initialProps: { name: 'p0' },
    });
    const show = async (name: string) => {
      rerender({ name });
      await settle();
      expect(result.current.url).toBe(`data:${name}`);
    };
    for (let i = 0; i < 13; i += 1) await show(`p${i}`);
    mocked.getPicture.mockClear();
    await show('p1');
    expect(mocked.getPicture).not.toHaveBeenCalled();
    await show('p0');
    expect(mocked.getPicture).toHaveBeenCalledTimes(1);
  });
});

test('another "view as", another list', async () => {
  mocked.listBoards.mockResolvedValue(boards('1-16'));
  const { rerender } = renderHook(({ as }) => useBoardList(as), {
    initialProps: { as: '' },
  });
  await settle();
  const before = mocked.listBoards.mock.calls.length;
  rerender({ as: 'raider' });
  await settle();
  expect(mocked.listBoards).toHaveBeenCalledTimes(before + 1);
});

test('names that failed come with the connection', async () => {
  mocked.listPeople.mockResolvedValueOnce(no());
  const { result } = renderHook(() => useBoardPeople());
  await settle();
  expect(result.current.failed).toBe(true);
  mocked.listPeople.mockResolvedValue(names('Fixture'));
  await emit('liveStatus', { state: 'open' });
  expect(result.current.loaded).toBe(true);
  const asked = mocked.listPeople.mock.calls.length;
  await emit('liveStatus', { state: 'open' });
  expect(mocked.listPeople).toHaveBeenCalledTimes(asked);
});

test.each([
  ['signedOut', undefined],
  ['liveStatus', { state: 'off' }],
])('signed out (%s): the list goes, and comes back', async (event, data) => {
  mocked.listBoards.mockResolvedValue(boards('1-16'));
  const { result } = renderHook(() => useBoardList());
  await settle();
  // An answer still on its way is for who was signed in.
  const late = deferred<ReturnType<typeof boards>>();
  mocked.listBoards.mockReturnValueOnce(late.promise as never);
  await emit('boards');
  await emit(event, data);
  await act(async () => late.resolve(boards('1-16')));
  expect(result.current).toMatchObject({ status: 'failed', guides: [] });
  await emit('liveStatus', { state: 'open' });
  expect(result.current.status).toBe('ready');
});

test('a lost connection keeps the list', async () => {
  mocked.listBoards.mockResolvedValue(boards('1-16'));
  const { result } = renderHook(() => useBoardList());
  await settle();
  await emit('liveStatus', { state: 'closed' });
  await emit('liveStatus', { state: 'connecting' });
  expect(result.current.status).toBe('ready');
});

test('names are not asked for from an older server, and say what failed', async () => {
  mocked.listPeople.mockClear();
  mocked.listPeople.mockResolvedValue(no());
  const { result, rerender } = renderHook(
    ({ on, as }) => useBoardPeople(on, as),
    { initialProps: { on: false, as: 'raider' } },
  );
  await settle();
  await emit('permissions');
  expect(mocked.listPeople).not.toHaveBeenCalled();
  rerender({ on: true, as: 'raider' });
  await settle();
  expect(result.current.failed).toBe(true);
  expect(result.current.error).not.toBe('');
  mocked.listPeople.mockResolvedValue(names('Fixture'));
  rerender({ on: true, as: '' });
  await settle();
  expect(result.current.loaded).toBe(true);
});

test('asking for the names again shows loading, and an old server is left alone', async () => {
  jest.useFakeTimers();
  mocked.listPeople.mockClear();
  const off = renderHook(() => useBoardPeople(false));
  await act(async () => {
    jest.advanceTimersByTime(180000);
  });
  expect(mocked.listPeople).not.toHaveBeenCalled();
  off.unmount();
  jest.useRealTimers();
  mocked.listPeople.mockResolvedValueOnce(no());
  const { result } = renderHook(() => useBoardPeople());
  await settle();
  expect(result.current.failed).toBe(true);
  mocked.listPeople.mockReturnValueOnce(new Promise(() => {}));
  await act(async () => result.current.reload());
  expect(result.current.failed).toBe(false);
});
