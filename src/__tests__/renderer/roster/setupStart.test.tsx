/** @jest-environment jsdom */
// Ctrl+Z after "Start this week" must not delete a week others have filled in,
// so starting is not undoable.
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';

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

const mockSend = jest.fn();
jest.mock('../../../renderer/images', () => ({ specImages: {} }));
jest.mock('../../../renderer/nav/goTo', () => ({ useGoTo: () => () => {} }));
jest.mock('../../../renderer/plans/api', () => ({
  listBosses: async () => ({
    ok: true,
    data: {
      bosses: [
        {
          encounterId: 1,
          encounterName: 'Fixture Boss',
          difficultyId: 16,
          pulls: 1,
          kills: 0,
          lastPullAt: Date.now(),
          hasTimeline: false,
        },
      ],
    },
  }),
  listPlans: async () => ({ ok: true, data: { plans: [] } }),
  getDoc: async () => ({ ok: false, error: 'not here' }),
}));
jest.mock('../../../renderer/calendar/useCalendar', () => {
  const idle = { status: 'loading', data: {} };
  return {
    useAwayDoc: () => idle,
    useCalendarConfig: () => idle,
    useSignupsDoc: () => idle,
  };
});
jest.mock('../../../renderer/roster/context', () => {
  const value = {
    team: {
      status: 'ready',
      data: {
        v: 1,
        players: {
          paaaaaa: {
            name: 'Fixture',
            role: 'tank',
            discordId: null,
            note: '',
            order: 0,
          },
        },
        chars: {
          haaaaaa: {
            player: 'paaaaaa',
            name: 'Fixture',
            realm: '',
            class: 'MAGE',
            spec: 62,
            status: 'main',
          },
        },
        settings: {},
      },
    },
    me: { rosterEdit: true, planView: false },
    active: true,
    showTab: () => {},
    setupTarget: null,
    takeSetupTarget: () => {},
  };
  return { useRosterContext: () => value };
});
jest.mock('../../../renderer/roster/useRoster', () => ({
  useRosterReport: () => ({ status: 'loading', report: null }),
  useSetupDoc: () => ({
    status: 'ready',
    data: { v: 1, bosses: {}, seats: {} },
    send: mockSend,
    mode: 'live',
  }),
}));
// eslint-disable-next-line @typescript-eslint/no-require-imports -- window.electron must exist before the module loads
const SetupsTab = require('../../../renderer/roster/setups/SetupsTab').default;

test('"Start this week" is sent as not undoable', async () => {
  render(<SetupsTab />);
  await act(async () => {});
  fireEvent.click(screen.getByRole('button', { name: 'Start this week' }));
  expect(mockSend).toHaveBeenCalledTimes(1);
  expect(mockSend.mock.calls[0][1]).toEqual({ undoable: false });
});
