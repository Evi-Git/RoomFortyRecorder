/** @jest-environment jsdom */

import React from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { Pages } from '../../main/types';
import type { ServerCheck } from '../../renderer/serverVersion';

const invoke = jest.fn();
Object.defineProperty(window, 'electron', {
  value: {
    ipcRenderer: { invoke, sendMessage: jest.fn(), on: () => () => {} },
  },
});

const serverMock = { check: { state: 'unknown' } as ServerCheck };
jest.mock('../../renderer/useSidebarStatus', () => ({
  ...jest.requireActual('../../renderer/useSidebarStatus'),
  useServerCheck: () => serverMock.check,
}));
const permsMock = { current: null as unknown };
jest.mock('../../renderer/usePermissions', () => ({
  usePermissions: () => permsMock.current,
}));

import { GoToContext } from '../../renderer/nav/goTo';
import ServerVersionNotice from '../../renderer/ServerVersionNotice';
import {
  resetServerUpdateForTests,
  startServerUpdate,
} from '../../renderer/updates/serverUpdate';

const goTo = jest.fn();
/** The server's answer to "how are updates?"; null for an older server. */
let task: string | null;
let target: string | null;

const open = async () => {
  const view = render(
    <GoToContext.Provider value={goTo}>
      <ServerVersionNotice />
    </GoToContext.Provider>,
  );
  await act(async () => {});
  return { view, text: () => view.container.textContent ?? '' };
};

beforeEach(() => {
  resetServerUpdateForTests();
  window.localStorage.clear();
  goTo.mockClear();
  task = 'ready';
  target = 'v1.9.198';
  permsMock.current = { owner: true, viewAs: null };
  serverMock.check = { state: 'behind', server: '1.9.197', needed: '1.9.198' };
  invoke.mockReset().mockImplementation(async (_channel, [{ action }]) => {
    if (action === 'serverUpdateStart') {
      return { ok: true, data: { running: { startedAt: 1, to: target } } };
    }
    return action === 'serverUpdateStatus' && task
      ? {
          ok: true,
          data: { now: 1, target, task, running: null, result: null },
        }
      : { ok: false, status: 404, error: 'not set up yet' };
  });
});
afterEach(() => {
  cleanup();
  resetServerUpdateForTests();
});

const RUN_CMD = 'Run update-server.cmd on the server PC.';

test('the owner is sent to the Updates page when the button is there', async () => {
  const { view, text } = await open();
  expect(text()).toContain('The guild server needs an update');
  expect(text()).toContain('Update it on the Updates page.');
  expect(text()).not.toContain('update-server.cmd');
  fireEvent.click(view.getByRole('button', { name: 'Open Updates' }));
  expect(goTo).toHaveBeenCalledWith({ page: Pages.Updates });
});

test.each([
  ['an older server', null, 'v1.9.198'],
  ['no task', 'missing', 'v1.9.198'],
  ['no newer release known', 'ready', null],
])('%s: the command', async (_name, nextTask, nextTarget) => {
  task = nextTask;
  target = nextTarget;
  const { view, text } = await open();
  expect(text()).toContain(RUN_CMD);
  expect(view.queryByRole('button', { name: 'Open Updates' })).toBeNull();
});

test.each([
  ['a raider', { owner: false, viewAs: null }],
  ['the owner in view-as', { owner: true, viewAs: 'raider' }],
])('%s: no way in, and nothing asked', async (_name, perms) => {
  permsMock.current = perms;
  const { view, text } = await open();
  expect(text()).toContain('until the guild owner updates it.');
  expect(view.queryByRole('button', { name: 'Open Updates' })).toBeNull();
  expect(invoke).not.toHaveBeenCalled();
});

test('not shown until the server said how, while it updates, or once dismissed', async () => {
  let answer: (value: unknown) => void = () => {};
  invoke.mockImplementationOnce(
    () => new Promise((resolve) => (answer = resolve)),
  );
  const { view, text } = await open();
  expect(text()).toBe('');
  await act(async () => answer({ ok: false, status: 404, error: '' }));
  expect(text()).toContain(RUN_CMD);

  await act(async () => startServerUpdate());
  expect(text()).toBe('');

  resetServerUpdateForTests();
  cleanup();
  const again = await open();
  fireEvent.click(
    again.view.getByRole('button', { name: /^Hide until the next/ }),
  );
  expect(again.text()).toBe('');
  expect(view.container.textContent).toBe('');
});

test('nothing at all when the server is new enough', async () => {
  serverMock.check = { state: 'current', server: '1.9.198' };
  const { text } = await open();
  expect(text()).toBe('');
  expect(invoke).not.toHaveBeenCalled();
});
