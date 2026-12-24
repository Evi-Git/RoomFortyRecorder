/** @jest-environment jsdom */
// "Start empty" must not look like the only choice when the earlier plans
// simply failed to load.
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';

const mockList = jest.fn();
window.electron = {
  ipcRenderer: {
    on: () => () => {},
    sendSync: () => undefined,
    sendMessage: () => {},
    invoke: async () => ({ ok: false, error: 'not here' }),
  },
} as unknown as typeof window.electron;
jest.mock('../../../renderer/plans/api', () => ({
  listPlans: () => mockList(),
  getPlanDoc: async () => ({ ok: false, error: 'not here' }),
}));
// eslint-disable-next-line @typescript-eslint/no-require-imports -- window.electron must exist before the module loads
const StartPlan = require('../../../renderer/plans/StartPlan').default;

test('a failed list of earlier plans says so and can be tried again', async () => {
  mockList.mockResolvedValueOnce({ ok: false, error: 'socket hang up' });
  mockList.mockResolvedValue({
    ok: true,
    data: {
      plans: [
        { id: '1-16-2026-12-15', week: '2026-12-15', version: 3, cds: 2 },
      ],
    },
  });
  const editor = {
    encounterId: 1,
    difficultyId: 16,
    week: '2026-12-22',
    docId: '1-16-2026-12-22',
    bossName: 'Fixture',
    mayEditAll: true,
    doc: { saving: false, send: () => {} },
  };
  render(<StartPlan editor={editor} />);
  screen.getByText('Looking for earlier plans…');
  await act(async () => {});
  screen.getByText(/Couldn't load the earlier plans/);
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  });
  screen.getByRole('button', { name: /Carry forward from/ });
  expect(screen.queryByText(/Couldn't load the earlier plans/)).toBeNull();
});
