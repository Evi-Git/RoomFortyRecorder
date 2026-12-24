/** @jest-environment jsdom */
// Two pages when a calendar document didn't load: Setups says so instead of
// hiding who's out, and Attendance offers no marks it couldn't save.
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { SharedDoc } from '../../renderer/plans/usePlanDoc';
import { RosterContext } from '../../renderer/roster/context';
import { CalendarContext } from '../../renderer/calendar/context';
import SetupsTab from '../../renderer/roster/setups/SetupsTab';
import AttendanceTab from '../../renderer/calendar/attendance/AttendanceTab';

jest.mock('../../renderer/images', () => ({ specImages: {}, roleImages: {} }));

const docs: Record<string, unknown> = {};
jest.mock('../../renderer/calendar/useCalendar', () => ({
  useCalendarConfig: () => docs.config,
  useAwayDoc: () => docs.away,
  useSignupsDoc: () => docs.signups,
}));
jest.mock('../../renderer/roster/useRoster', () => ({
  useSetupDoc: () => docs.setup,
  useRosterReport: () => ({ report: null }),
}));
jest.mock('../../renderer/usePermissions', () => ({
  usePermissions: () => null,
  allows: () => true,
}));
jest.mock('../../renderer/liveEvents', () => ({
  subscribeLive: () => () => {},
}));
jest.mock('../../renderer/nav/goTo', () => ({ useGoTo: () => () => {} }));
jest.mock('../../renderer/roster/setups/SetupGrid', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('../../renderer/roster/setups/AutoCompDialog', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('../../renderer/loot/api', () => ({
  getSims: async () => ({ ok: false }),
  getLootTable: async () => ({ ok: false }),
}));
jest.mock('../../renderer/plans/api', () => ({
  listBosses: async () => ({ ok: true, data: { bosses: [] } }),
  listPlans: async () => ({ ok: true, data: { plans: [] } }),
}));
const START = Date.UTC(2026, 11, 23, 1);
jest.mock('../../renderer/calendar/api', () => ({
  getAttendance: async () => ({
    ok: true,
    data: {
      from: 0,
      to: 1,
      computedAt: 1,
      nights: [
        {
          nightId: '2026-12-22-sabc',
          date: '2026-12-22',
          startAt: Date.UTC(2026, 11, 23, 1),
          endAt: Date.UTC(2026, 11, 23, 4),
          difficultyId: 16,
          cancelled: false,
          pulls: 5,
          encounters: [],
          wclPulls: 0,
          players: {
            p1: { result: 'attended', pulls: 5, status: 'in', marked: false },
          },
          unmatched: [],
        },
      ],
    },
  }),
}));

const doc = (data: unknown, status: SharedDoc<unknown>['status'] = 'ready') =>
  ({
    status,
    error: status === 'failed' ? 'Network Error' : null,
    data,
    saving: false,
    offline: false,
    refusal: null,
    mode: 'live',
    send: jest.fn(),
    reload: jest.fn(),
  }) as unknown as SharedDoc<never>;

const team = doc({
  v: 1,
  players: {
    p1: { name: 'Zed', role: 'tank', discordId: null, note: '', order: 0 },
  },
  chars: {
    c1: {
      player: 'p1',
      name: 'Zed',
      realm: '',
      class: 'WARRIOR',
      spec: 73,
      status: 'main',
    },
  },
  settings: {},
});
const config = (status?: 'ready' | 'failed') =>
  doc({ v: 1, schedules: {}, extra: {}, cancelled: {}, marks: {} }, status);

beforeAll(() => {
  Object.assign(window, {
    electron: { ipcRenderer: { invoke: async () => ({ ok: false }) } },
  });
});

describe('Setups', () => {
  const show = async () => {
    docs.setup = doc({
      v: 1,
      bosses: { 1: { name: 'Boss', order: 1, off: false } },
      seats: {},
    });
    render(
      <RosterContext.Provider
        value={
          {
            team,
            me: { rosterEdit: true, planView: false },
            active: true,
            setupTarget: null,
          } as unknown as React.ContextType<typeof RosterContext>
        }
      >
        <SetupsTab />
      </RosterContext.Provider>,
    );
    await act(async () => {});
  };

  it("says when who's out couldn't be loaded, and tries only that again", async () => {
    docs.config = config();
    docs.away = doc({ v: 1, away: {} });
    const signups = doc({ v: 1, nights: {} }, 'failed');
    docs.signups = signups;
    await show();
    expect(screen.getByRole('alert').textContent).toContain(
      "Couldn't load who's out",
    );
    fireEvent.click(screen.getByText('Try again'));
    expect(signups.reload).toHaveBeenCalledTimes(1);
    expect((docs.config as SharedDoc<never>).reload).not.toHaveBeenCalled();
  });

  it('shows the post outs when all three loaded', async () => {
    docs.config = config();
    docs.away = doc({ v: 1, away: {} });
    docs.signups = doc({ v: 1, nights: {} });
    await show();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByTestId('setup-signups')).toBeTruthy();
  });
});

describe('Attendance', () => {
  const show = async (calendar: SharedDoc<never>) => {
    render(
      <CalendarContext.Provider
        value={
          {
            config: calendar,
            team,
            me: { calendarEdit: true, discordId: '1' },
            active: true,
            now: START + 86400000,
          } as unknown as React.ContextType<typeof CalendarContext>
        }
      >
        <AttendanceTab />
      </CalendarContext.Provider>,
    );
    await screen.findByRole('table');
  };

  it("turns marking off when the calendar didn't load, and says why", async () => {
    const calendar = config('failed');
    await show(calendar);
    expect(screen.queryByLabelText(/Mark this night/)).toBeNull();
    expect(screen.queryByText(/^Officers: click a cell/)).toBeNull();
    expect(screen.getByRole('alert').textContent).toContain(
      "Couldn't load the calendar, so marking is off",
    );
    fireEvent.click(screen.getByText('Try again'));
    expect(calendar.reload).toHaveBeenCalledTimes(1);
  });

  it('keeps marking on when it did', async () => {
    await show(config());
    expect(screen.getByLabelText(/Mark this night/)).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
