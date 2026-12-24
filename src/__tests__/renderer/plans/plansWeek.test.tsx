/** @jest-environment jsdom */
// The Plans tab is left open for days: it must follow the weekly reset.
import React from 'react';
import { act, render, screen } from '@testing-library/react';

const opened: string[] = [];
window.electron = {
  ipcRenderer: {
    on: () => () => {},
    sendSync: () => undefined,
    sendMessage: () => {},
    invoke: async (_channel: string, [req]: { action: string; id: string }[]) => {
      if (req.action === 'planBosses')
        return {
          ok: true,
          data: {
            bosses: [
              {
                encounterId: 3182,
                encounterName: 'Fixture Boss',
                difficultyId: 16,
                pulls: 1,
                kills: 1,
                lastPullAt: 1,
                hasTimeline: true,
              },
            ],
          },
        };
      if (req.action === 'docGet') {
        opened.push(req.id);
        return {
          ok: true,
          data: {
            version: 1,
            data: {
              v: 1,
              timeline: { pullId: null },
              rows: {},
              cds: {},
              notes: {},
            },
          },
        };
      }
      if (req.action === 'plansList') return { ok: true, data: { plans: [] } };
      return { ok: false, error: 'not here', status: 404 };
    },
  },
} as unknown as typeof window.electron;
globalThis.ResizeObserver ??= class {
  observe() {}

  disconnect() {}

  unobserve() {}
};
globalThis.structuredClone ??= <T,>(v: T): T => JSON.parse(JSON.stringify(v));
jest.mock('../../../renderer/logs/SpellIcon', () => ({
  __esModule: true,
  default: () => null,
  useSpell: () => null,
}));
jest.mock('../../../renderer/images', () => ({ specImages: {} }));
jest.mock('../../../renderer/addon/useAddonSync', () => ({
  useAddonSync: () => ({ status: null, syncNow: async () => ({ ok: true }) }),
}));
jest.mock('../../../renderer/plans/PlanActions', () => ({
  __esModule: true,
  default: () => null,
  copyNote: async () => true,
}));
// eslint-disable-next-line @typescript-eslint/no-require-imports -- window.electron must exist before the module loads
const PlansPage = require('../../../renderer/plans/PlansPage').default;

test('a Plans tab left open over the reset moves on to the new week', async () => {
  jest.useFakeTimers({ now: new Date('2026-12-21T23:00:00-05:00') });
  render(<PlansPage />);
  await act(async () => {
    await jest.advanceTimersByTimeAsync(200);
  });
  const picker = () => screen.getByLabelText('Raid week') as HTMLSelectElement;
  expect(picker().value).toBe('2026-12-15');
  await act(async () => {
    jest.setSystemTime(new Date('2026-12-22T20:00:00-05:00'));
    await jest.advanceTimersByTimeAsync(61_000);
  });
  expect(picker().value).toBe('2026-12-22');
  expect(picker().selectedOptions[0].textContent).toMatch(/^This week/);
  expect(opened[opened.length - 1]).toBe('3182-16-2026-12-22');
  jest.useRealTimers();
});
