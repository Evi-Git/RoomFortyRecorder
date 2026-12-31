/** @jest-environment jsdom */
// Ctrl+Z after "Start this week" must not delete a week others have filled in,
// so starting is not undoable. Nor is copying an earlier week.
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { TooltipProvider } from '../../../renderer/components/Tooltip/Tooltip';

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
let mockData: object;
let mockEarlier: object;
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
  getDoc: async () => mockEarlier,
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
    data: mockData,
    send: mockSend,
    mode: 'live',
  }),
}));

const SetupsTab = require('../../../renderer/roster/setups/SetupsTab').default;

beforeEach(() => {
  mockSend.mockClear();
  mockData = { v: 1, bosses: {}, seats: {} };
  mockEarlier = { ok: false, error: 'not here' };
});

const earlierWeek = () => ({
  ok: true,
  data: {
    version: 3,
    data: {
      v: 1,
      bosses: { '1': { name: 'Fixture Boss', order: 1, off: false } },
      seats: {},
    },
  },
});

test('copying an earlier week into an empty one is sent as a replacement', async () => {
  mockEarlier = earlierWeek();
  render(<SetupsTab />);
  await act(async () => {});
  await act(async () => {
    fireEvent.click(
      screen.getByRole('button', { name: 'Start from last week' }),
    );
  });
  expect(mockSend.mock.calls[0][1]).toMatchObject({ replace: true });
});

test('replacing a week says it cannot be undone, and is sent that way', async () => {
  mockData = {
    v: 1,
    bosses: { '2': { name: 'Fixture Other', order: 1, off: false } },
    seats: {},
  };
  mockEarlier = earlierWeek();
  render(
    <TooltipProvider>
      <SetupsTab />
    </TooltipProvider>,
  );
  await act(async () => {});
  fireEvent.click(screen.getByRole('button', { name: 'More setup actions' }));
  await act(async () => {
    fireEvent.click(screen.getByText('Start from last week'));
  });
  expect(screen.getByRole('dialog').textContent).toContain(
    "removed for everyone. This can't be undone.",
  );
  fireEvent.click(screen.getByRole('button', { name: 'Replace' }));
  expect(mockSend.mock.calls[0][1]).toMatchObject({ replace: true });
});

test('"Start this week" is sent as not undoable', async () => {
  render(<SetupsTab />);
  await act(async () => {});
  fireEvent.click(screen.getByRole('button', { name: 'Start this week' }));
  expect(mockSend).toHaveBeenCalledTimes(1);
  expect(mockSend.mock.calls[0][1]).toEqual({ undoable: false });
});
