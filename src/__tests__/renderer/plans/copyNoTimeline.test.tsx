/** @jest-environment jsdom */
// A note copied without the boss timeline has every phase timer written as a
// pull timer, so it must not be copied.
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';

const mockTimeline = jest.fn();
window.electron = {
  ipcRenderer: {
    on: () => () => {},
    sendSync: () => undefined,
    sendMessage: () => {},
    invoke: async () => ({ ok: false, error: 'not here' }),
  },
} as unknown as typeof window.electron;

jest.mock('../../../renderer/logs/SpellIcon', () => ({
  __esModule: true,
  default: () => null,
  useSpell: () => null,
}));
jest.mock('../../../renderer/addon/useAddonSync', () => ({
  useAddonSync: () => ({ status: null, syncNow: async () => ({ ok: true }) }),
}));
jest.mock('../../../renderer/nav/goTo', () => ({ useGoTo: () => () => {} }));
const mockToast = jest.fn();
jest.mock('../../../renderer/components/Toast/useToast', () => ({
  toast: (t: unknown) => mockToast(t),
}));
jest.mock('../../../renderer/plans/api', () => ({
  listPlans: async () => ({
    ok: true,
    data: {
      plans: [
        {
          id: '3183-16-2026-12-22',
          week: '2026-12-22',
          version: 1,
          difficultyId: 16,
          encounterId: 3183,
        },
      ],
    },
  }),
  listBosses: async () => ({
    ok: true,
    data: {
      bosses: [
        { encounterId: 3183, difficultyId: 16, encounterName: 'Other Boss' },
      ],
    },
  }),
  getPlanDoc: async () => ({
    ok: true,
    data: { data: { v: 1, rows: {}, cds: {}, notes: {} } },
  }),
  getTimeline: (...args: unknown[]) => mockTimeline(...args),
}));
// eslint-disable-next-line @typescript-eslint/no-require-imports -- window.electron must exist before the module loads
const PlanActions = require('../../../renderer/plans/PlanActions').default;

const plan = {
  v: 1,
  timeline: { pullId: null },
  rows: {},
  cds: {},
  notes: { naaaaaaaaaa: { t: 10, text: 'Stack' } },
};

const written = jest.fn(async () => {});
Object.assign(navigator, { clipboard: { writeText: written } });

const view = (status: string) =>
  render(
    <PlanActions
      editor={{
        plan,
        timeline: { status, timeline: null },
        encounterId: 3182,
        difficultyId: 16,
        bossName: 'Fixture',
        docId: '3182-16-2026-12-22',
        week: '2026-12-22',
        myKeys: new Set(),
        mayEditAll: true,
      }}
    />,
  );

const copyButton = () =>
  screen.getByRole('button', { name: 'Copy boss note' }) as HTMLButtonElement;

beforeEach(() => {
  mockToast.mockClear();
  written.mockClear();
});

test('no copy while the timeline loads', () => {
  view('loading');
  expect(copyButton().disabled).toBe(true);
});

test('a failed timeline says so instead of copying', async () => {
  view('failed');
  await act(async () => {
    fireEvent.click(copyButton());
  });
  expect(written).not.toHaveBeenCalled();
  expect(mockToast.mock.calls[0][0].title).toBe(
    "Couldn't load the boss timeline",
  );
});

test('a boss with no kill yet still copies', async () => {
  view('none');
  await act(async () => {
    fireEvent.click(copyButton());
  });
  expect(written).toHaveBeenCalled();
});

test('Copy all stops at a boss whose timeline failed', async () => {
  mockTimeline.mockResolvedValue({ ok: false, status: 0, error: 'hang up' });
  view('ready');
  fireEvent.click(screen.getByRole('button', { name: 'More ways to copy' }));
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: /^Copy all / }));
  });
  expect(written).not.toHaveBeenCalled();
  expect(mockToast.mock.calls[0][0].title).toBe(
    "Couldn't load the boss timeline for Other Boss",
  );
});
