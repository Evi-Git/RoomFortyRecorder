/** @jest-environment jsdom */
// Two officers on one raid schedule: an open dialog must not save over what
// the other one did (that doubled nights, or brought an ended schedule back).
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';

window.electron = {
  ipcRenderer: {
    on: () => () => {},
    sendSync: () => undefined,
    sendMessage: () => {},
    invoke: async () => ({ ok: false, error: 'not here' }),
  },
} as unknown as typeof window.electron;
globalThis.ResizeObserver ??= class {
  observe() {}

  disconnect() {}

  unobserve() {}
};

/* eslint-disable @typescript-eslint/no-require-imports -- window.electron must exist before these modules load */
const { CalendarContext } = require('../../../renderer/calendar/context');
const ScheduleTab =
  require('../../../renderer/calendar/schedule/ScheduleTab').default;
/* eslint-enable @typescript-eslint/no-require-imports */

const schedule = (start: string, until: string | null = null) => ({
  days: [2],
  start,
  end: '23:00',
  difficultyId: 16,
  title: '',
  from: '2026-12-01',
  until,
});

const tab = (value: unknown, send: jest.Mock) => (
  <CalendarContext.Provider
    value={{
      config: {
        status: 'ready',
        data: {
          v: 1,
          tz: 'America/New_York',
          schedules: { s1: value },
          extra: {},
          cancelled: {},
        },
        send,
      },
      me: { discordId: 'd1', calendarEdit: true },
      now: Date.parse('2026-12-24T12:00:00-05:00'),
      active: true,
    }}
  >
    <ScheduleTab />
  </CalendarContext.Provider>
);

const button = (name: string) =>
  screen.getByRole('button', { name }) as HTMLButtonElement;

test('Edit: a schedule changed meanwhile blocks Save until reloaded', () => {
  const send = jest.fn();
  const { rerender } = render(tab(schedule('20:00'), send));
  fireEvent.click(screen.getByRole('button', { name: /^Edit / }));
  fireEvent.change(screen.getByLabelText(/Title/), {
    target: { value: 'Mine' },
  });
  expect(button('Save change').disabled).toBe(false);

  rerender(tab(schedule('21:00'), send));
  screen.getByText('This schedule was changed meanwhile');
  expect(button('Save change').disabled).toBe(true);
  fireEvent.submit(button('Save change').closest('form')!);
  expect(send).not.toHaveBeenCalled();

  fireEvent.click(button('Reload'));
  expect(screen.queryByText('This schedule was changed meanwhile')).toBeNull();
  expect(screen.getByDisplayValue('21:00')).toBeTruthy();
});

test('End: a schedule changed meanwhile blocks ending until reloaded', () => {
  const send = jest.fn();
  const { rerender } = render(tab(schedule('20:00'), send));
  fireEvent.click(screen.getByRole('button', { name: /^End / }));
  rerender(tab(schedule('20:00', '2026-12-29'), send));
  screen.getByText('This schedule was changed meanwhile');
  expect(button('End schedule').disabled).toBe(true);
  fireEvent.submit(button('End schedule').closest('form')!);
  expect(send).not.toHaveBeenCalled();
  fireEvent.click(button('Reload'));
  expect(button('End schedule').disabled).toBe(false);
});
