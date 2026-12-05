/** @jest-environment jsdom */

import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react';
import type { AdminData } from '../../renderer/admin/useAdminData';

const mockAdminCall = jest.fn();

jest.mock('../../renderer/admin/api', () => ({
  call: (...args: unknown[]) => mockAdminCall(...args),
}));

const data = {
  perms: { kind: 'loading' },
  members: { rows: [], error: '', unavailable: false, now: 0 },
  live: null,
  loadPerms: jest.fn(async () => {}),
  loadMembers: jest.fn(async () => {}),
  setPermsData: jest.fn(),
  setMemberRow: jest.fn(),
  patchMemberRow: jest.fn(),
} as unknown as AdminData;

const planEdit = {
  at: 1764950400,
  by: '1',
  byName: 'Evi',
  action: 'doc.ops',
  target: 'plan/3182-16-2026-12-01',
  detail: { count: 1, ops: 2 },
};

// N1 (Neon, #255): a failed boss-name read (e.g. an owner viewing as a rank
// without planView) must not stick: Refresh reads the names again.
test('Admin > Activity reads boss names again on Refresh after a failed read', async () => {
  let bossReads = 0;
  mockAdminCall.mockImplementation(async (request: { action: string }) => {
    if (request.action === 'planBosses') {
      bossReads += 1;
      return bossReads === 1
        ? { ok: false, error: 'You need See plans.' }
        : {
            ok: true,
            data: {
              bosses: [{ encounterId: 3182, encounterName: "Kith'ix" }],
            },
          };
    }
    return { ok: true, data: { entries: [planEdit], more: false } };
  });
  const { default: ActivityTab } = await import(
    '../../renderer/admin/ActivityTab'
  );
  const view = render(<ActivityTab data={data} active />);
  await view.findByText(/Evi made 2 plan edits on boss 3182/);
  expect(bossReads).toBe(1);

  fireEvent.click(view.getByRole('button', { name: 'Refresh' }));
  await view.findByText(/Evi made 2 plan edits on Kith'ix/);
  await waitFor(() => expect(bossReads).toBe(2));
});
