/** @jest-environment jsdom */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { PersonalEditsView } from '../../main/addon/types';
import type { PlanBoss } from '../../renderer/plans/api';

jest.mock('../../renderer/logs/SpellIcon', () => ({
  __esModule: true,
  default: () => null,
}));

const bosses: PlanBoss[] = [
  {
    encounterId: 3001,
    encounterName: 'Fixture Boss',
    difficultyId: 16,
    pulls: 3,
    kills: 1,
    lastPullAt: 0,
    hasTimeline: true,
  },
];

const fixture = (): PersonalEditsView => ({
  available: true,
  pasteCount: 1,
  updatedAt: 1765670400000,
  bosses: [
    {
      key: '3001-16',
      encounterId: 3001,
      difficultyId: 16,
      rev: 2,
      hasPlan: true,
      overrides: [
        {
          reminderId: 'cd:a1',
          kind: 'cd',
          orphan: false,
          label: null,
          spellId: 31821,
          who: 'Fixture-Aldra',
          t: 80,
          timer: 'pull',
          ph: null,
          fields: { muted: true, offset: -3 },
        },
        {
          reminderId: 'note:n9',
          kind: 'note',
          orphan: true,
          label: 'Old line',
          spellId: null,
          who: null,
          t: null,
          timer: null,
          ph: null,
          fields: { hidden: true },
        },
      ],
      custom: [
        {
          id: 'c1',
          kind: 'line',
          source: 'paste',
          text: 'Soak the orbs',
          spellId: null,
          t: null,
          timer: null,
          ph: null,
          at: 1765670000,
        },
        {
          id: 'c2',
          kind: 'reminder',
          source: 'added',
          text: 'Pot now',
          spellId: null,
          t: 120,
          timer: 'phase',
          ph: 2,
          at: 1765670001,
        },
      ],
    },
  ],
});

// One stable ipc stub (the addon store binds to it at import); each test swaps
// what it answers.
const ipcStub = { invoke: jest.fn(), on: jest.fn(() => () => {}) };
(window as unknown as { electron: unknown }).electron = {
  ipcRenderer: ipcStub,
};

const PersonalEdits = require('../../renderer/plans/PersonalEdits')
  .default as typeof import('../../renderer/plans/PersonalEdits').default;
const { resetAddonSyncForTests } = require('../../renderer/addon/useAddonSync');

const setup = (
  initial: PersonalEditsView,
  handler?: (req: { action: string }) => unknown,
) => {
  const invoke = ipcStub.invoke;
  invoke.mockReset();
  invoke.mockImplementation(async (_c: string, args: unknown[]) => {
    const req = args[0] as { action: string };
    if (req.action === 'status') return { ok: false, error: 'no status' };
    return (handler && handler(req)) || { ok: true, data: initial };
  });
  return invoke;
};

const renderView = async () => {
  resetAddonSyncForTests();
  return render(<PersonalEdits bosses={bosses} selectedKey="3001-16" />);
};

describe('PersonalEdits', () => {
  test('renders bosses, chips, orphan pill and custom rows', async () => {
    setup(fixture());
    await renderView();
    expect(await screen.findByText('Fixture Boss')).toBeTruthy();
    expect(screen.getByText('Muted')).toBeTruthy();
    expect(screen.getByText('3 s earlier')).toBeTruthy();
    expect(screen.getByText('Your edit to a removed line')).toBeTruthy();
    expect(screen.getByText('Pasted')).toBeTruthy();
    expect(screen.getByText('Added')).toBeTruthy();
    expect(screen.getByText('P2 2:00')).toBeTruthy();
  });

  test('Dismiss sends personalDismiss and shows the returned view', async () => {
    const after = fixture();
    after.bosses[0].overrides = [];
    const invoke = setup(fixture(), (req) =>
      req.action === 'personalDismiss' ? { ok: true, data: after } : null,
    );
    await renderView();
    fireEvent.click(await screen.findByLabelText('Dismiss edit to Old line'));
    await waitFor(() => expect(screen.queryByText('Muted')).toBeNull());
    expect(invoke).toHaveBeenCalledWith('addonSync', [
      { action: 'personalDismiss', key: '3001-16', reminderId: 'note:n9' },
    ]);
  });

  test('Clear pastes asks first, then sends personalClearPastes', async () => {
    const invoke = setup(fixture());
    await renderView();
    fireEvent.click(await screen.findByText('Clear pastes (1)'));
    expect(
      invoke.mock.calls.some(
        (c) => (c[1][0] as { action: string }).action === 'personalClearPastes',
      ),
    ).toBe(false);
    fireEvent.click(screen.getByText('Confirm clear'));
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('addonSync', [
        { action: 'personalClearPastes' },
      ]),
    );
  });

  test('unavailable and empty states', async () => {
    setup({ available: false, bosses: [], pasteCount: 0, updatedAt: null });
    const r = await renderView();
    expect(await screen.findByText(/Sign in to the guild server/)).toBeTruthy();
    r.unmount();
    setup({ available: true, bosses: [], pasteCount: 0, updatedAt: null });
    await renderView();
    expect(await screen.findByText(/No personal edits yet/)).toBeTruthy();
  });

  test('a failed change shows the error and keeps the list', async () => {
    setup(fixture(), (req) =>
      req.action === 'personalDismiss'
        ? { ok: false, error: 'Server said no' }
        : null,
    );
    await renderView();
    fireEvent.click(await screen.findByLabelText('Dismiss edit to Old line'));
    expect(await screen.findByText(/Server said no/)).toBeTruthy();
    expect(screen.getByText('Muted')).toBeTruthy();
  });
});
