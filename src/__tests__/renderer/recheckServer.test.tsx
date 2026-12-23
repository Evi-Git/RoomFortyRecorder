/** @jest-environment jsdom */

import React from 'react';
import { act, render } from '@testing-library/react';

// Answers to /health, held back until the test sends them.
const answers: ((server: string) => void)[] = [];
const invoke = jest.fn(
  () =>
    new Promise((resolve) => {
      answers.push((server) => resolve({ ok: true, data: { server } }));
    }),
);
Object.defineProperty(window, 'electron', {
  value: {
    ipcRenderer: { invoke, sendMessage: jest.fn(), on: () => () => {} },
  },
});

import { SERVER_CHANGED_IN } from '../../renderer/serverVersion';
import { recheckServer, useServerCheck } from '../../renderer/useSidebarStatus';

const Shown = () => <p>{useServerCheck('connected').state}</p>;
const answer = (server: string) =>
  act(async () => {
    answers.shift()?.(server);
  });

test('a check from before the update is followed by one after it', async () => {
  const view = render(<Shown />);
  expect(invoke).toHaveBeenCalledTimes(1);
  recheckServer(); // the update finished while that one was on its way
  expect(invoke).toHaveBeenCalledTimes(1);
  await answer('1.0.0');
  expect(view.container.textContent).toBe('behind');
  expect(invoke).toHaveBeenCalledTimes(2);
  await answer(SERVER_CHANGED_IN);
  expect(view.container.textContent).toBe('current');
  expect(invoke).toHaveBeenCalledTimes(2); // once more, not over and over

  recheckServer(); // nothing on its way: ask at once
  expect(invoke).toHaveBeenCalledTimes(3);
  await answer(SERVER_CHANGED_IN);
  view.unmount();
});
