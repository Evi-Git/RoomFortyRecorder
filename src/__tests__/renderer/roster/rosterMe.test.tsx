/** @jest-environment jsdom */
// useRosterMe says when it could not find out who is signed in.
import { act, renderHook } from '@testing-library/react';
import type { LiveEvent } from '../../../renderer/liveEvents';

const listeners = new Set<(e: LiveEvent) => void>();
jest.mock('../../../renderer/liveEvents', () => ({
  subscribeLive: (fn: (e: LiveEvent) => void) => {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
}));
jest.mock('../../../renderer/usePermissions', () => ({
  allows: () => false,
  usePermissions: () => null,
}));

const ME = { ok: true, data: { discordId: '1', characters: [] } };
const DOWN = { ok: false, error: 'socket hang up' };
const OUT = { ok: false, error: 'Sign in first', signedOut: true };
let answer: () => Promise<unknown>;

window.electron = {
  ipcRenderer: {
    on: () => () => {},
    sendSync: () => undefined,
    sendMessage: () => {},
    invoke: () => answer(),
  },
} as unknown as typeof window.electron;

const { useRosterMe } = require('../../../renderer/roster/useRoster');

const ask = async (hook: () => void, next: () => Promise<unknown>) => {
  answer = next;
  await act(async () => hook());
};

it.each([
  ['a failed answer', () => Promise.resolve(DOWN)],
  ['a rejected call', () => Promise.reject(new Error('gone'))],
])('%s is "failed" until one succeeds', async (_name, fail) => {
  answer = fail;
  const { result } = renderHook(() => useRosterMe());
  await act(async () => {});
  expect(result.current.failed).toBe(true);
  await ask(result.current.reload, () => Promise.resolve(ME));
  expect(result.current.failed).toBe(false);
  expect(result.current.discordId).toBe('1');
  // A failed refresh keeps what we know.
  await ask(result.current.reload, fail);
  expect(result.current.failed).toBe(false);
  expect(result.current.discordId).toBe('1');
});

it('forgets who it was after a sign-out, and then does not claim to know', async () => {
  answer = () => Promise.resolve(ME);
  const { result } = renderHook(() => useRosterMe());
  await act(async () => {});
  await ask(result.current.reload, () => Promise.resolve(OUT));
  expect(result.current.failed).toBe(true);
  expect(result.current.discordId).toBeNull();
  await ask(result.current.reload, () => Promise.resolve(DOWN));
  expect(result.current.failed).toBe(true);
  await ask(result.current.reload, () => Promise.resolve(ME));
  expect(result.current.failed).toBe(false);
});
