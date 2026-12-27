/** @jest-environment jsdom */

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import type {
  AddonSyncStatus,
  PersonalEditsView,
} from '../../main/addon/types';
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
          itemId: null,
          who: 'Fixture-Aldra',
          audience: null,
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
          itemId: null,
          who: null,
          audience: null,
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
let pushStatus: (s: unknown) => void = () => {};
const ipcStub = {
  invoke: jest.fn(),
  on: jest.fn((_channel: string, fn: (s: unknown) => void) => {
    pushStatus = fn;
    return () => {};
  }),
};

const status = (over: Partial<AddonSyncStatus> = {}) =>
  ({
    state: 'synced',
    bundleHash: 'h1',
    lastSyncedAt: 1,
    personal: { lastUploadAt: null, uploadedBuckets: 0, error: null },
    ...over,
  }) as unknown as AddonSyncStatus;
(window as unknown as { electron: unknown }).electron = {
  ipcRenderer: ipcStub,
};

const PersonalEdits = require('../../renderer/plans/PersonalEdits')
  .default as typeof import('../../renderer/plans/PersonalEdits').default;
const { resetAddonSyncForTests } = require('../../renderer/addon/useAddonSync');

const setup = (
  initial: PersonalEditsView,
  handler?: (req: { action: string }) => unknown,
  st?: AddonSyncStatus,
) => {
  const invoke = ipcStub.invoke;
  invoke.mockReset();
  invoke.mockImplementation(async (_c: string, args: unknown[]) => {
    const req = args[0] as { action: string };
    if (req.action === 'status')
      return st ? { ok: true, data: st } : { ok: false, error: 'no status' };
    return (handler && handler(req)) || { ok: true, data: initial };
  });
  return invoke;
};

const renderView = async () => {
  resetAddonSyncForTests();
  const r = render(<PersonalEdits bosses={bosses} selectedKey="3001-16" />);
  // Let the status store's first answer and the first read land inside act.
  await act(async () => {});
  return r;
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

  test('an added line shows when it is off or silent, and a time before the pull', async () => {
    const v = fixture();
    Object.assign(v.bosses[0].custom[1], {
      t: -10,
      timer: 'pull',
      ph: null,
      hidden: true,
      muted: true,
    });
    setup(v);
    await renderView();
    expect(await screen.findByText('-0:10')).toBeTruthy();
    expect(screen.getAllByText('Hidden')).toHaveLength(2);
    expect(screen.getAllByText('Muted')).toHaveLength(2);
    expect(screen.getByText('/rf timeline')).toBeTruthy();
  });

  test('a countdown of 0 reads "No countdown"', async () => {
    const v = fixture();
    v.bosses[0].overrides[0].fields = { countdown: 0 };
    v.bosses[0].overrides[1].fields = { countdown: 3 };
    setup(v);
    await renderView();
    expect(await screen.findByText('No countdown')).toBeTruthy();
    expect(screen.getByText('Countdown 3 s')).toBeTruthy();
    expect(screen.queryByText('Countdown 0 s')).toBeNull();
  });

  test('every kind of change to a plan line is named', async () => {
    const v = fixture();
    v.bosses[0].overrides[0].fields = {
      spellId: 31821,
      displayType: 'icontext',
      colored: true,
      duration: 12,
      ttsDisabled: true,
      ttsTimer: 1.5,
      glowUnits: ['Mate', 'Bob'],
      tag: '65',
    };
    v.bosses[0].overrides[1].fields = { itemId: 5512, displayType: 'new' };
    setup(v);
    await renderView();
    expect(await screen.findByText('Spell: Aura Mastery')).toBeTruthy();
    for (const text of [
      'Big Text + Icon',
      'Color',
      'Shows 12 s before',
      'Voice off',
      'Cue 1.5 s early',
      'One spec only',
      // An item on the short list is named, not numbered.
      'Healthstone',
      'Own style',
    ])
      expect(screen.getByText(text)).toBeTruthy();
    expect(screen.getByText('Glow').title).toBe('Mate, Bob');
  });

  test('no sound and no glow have chips of their own', async () => {
    const v = fixture();
    v.bosses[0].overrides[0].fields = { soundName: '', glowOff: true };
    setup(v);
    await renderView();
    expect(await screen.findByText('No sound')).toBeTruthy();
    expect(screen.getByText('No glow')).toBeTruthy();
    expect(screen.queryByText('Sound')).toBeNull();
    expect(screen.queryByText('Glow')).toBeNull();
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
    setup(
      { available: false, bosses: [], pasteCount: 0, updatedAt: null },
      undefined,
      status({ state: 'signedOut' }),
    );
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
    // Shown as main words it (no second "Couldn't save" prefix, #296 A6).
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Server said no',
    );
    expect(screen.getByText('Muted')).toBeTruthy();
  });

  test.each([
    ['noWowPath', /World of Warcraft wasn't found/],
    ['disabled', /Addon sync is off/],
    ['serverUnsupported', /isn't sending personal edits yet/],
    ['standby', /Room Forty addon isn't installed/],
    ['error', /Couldn't sync with the guild server/],
  ] as const)(
    'unavailable while %s says why (#296 A5)',
    async (state, text) => {
      setup(
        { available: false, bosses: [], pasteCount: 0, updatedAt: null },
        undefined,
        status({ state }),
      );
      await renderView();
      expect(await screen.findByText(text)).toBeTruthy();
      expect(screen.queryByText(/Sign in to the guild server/)).toBeNull();
    },
  );

  test('unavailable while syncing shows loading, not sign in (#296 A5)', async () => {
    setup(
      { available: false, bosses: [], pasteCount: 0, updatedAt: null },
      undefined,
      status({ state: 'syncing' }),
    );
    await renderView();
    expect(
      await screen.findByText('Syncing with the guild server…'),
    ).toBeTruthy();
    expect(screen.queryByText(/Sign in to the guild server/)).toBeNull();
  });

  test('synced from a server without the personal layer says so (#296 C1, C8)', async () => {
    setup(
      {
        available: false,
        bosses: [],
        pasteCount: 0,
        updatedAt: null,
        unsupported: true,
      },
      undefined,
      status({ state: 'synced' }),
    );
    await renderView();
    expect(
      await screen.findByText(/isn't sending personal edits yet/),
    ).toBeTruthy();
  });

  test('synced with nothing synced yet (Auto-sync just on) shows the skeleton (#296 C8)', async () => {
    setup(
      { available: false, bosses: [], pasteCount: 0, updatedAt: null },
      undefined,
      status({ state: 'synced', lastSyncedAt: null }),
    );
    await renderView();
    expect(
      await screen.findByText('Syncing with the guild server…'),
    ).toBeTruthy();
    expect(screen.queryByText(/isn't sending personal edits yet/)).toBeNull();
  });

  test('a later sync keeps the settled message, no skeleton flash (#296 C1)', async () => {
    setup(
      {
        available: false,
        bosses: [],
        pasteCount: 0,
        updatedAt: null,
        unsupported: true,
      },
      undefined,
      status({ state: 'synced' }),
    );
    await renderView();
    expect(
      await screen.findByText(/isn't sending personal edits yet/),
    ).toBeTruthy();
    act(() => pushStatus(status({ state: 'syncing' })));
    await act(async () => {});
    expect(screen.getByText(/isn't sending personal edits yet/)).toBeTruthy();
    expect(screen.queryByText('Syncing with the guild server…')).toBeNull();
  });

  test("a failed save's message outlives a sync but not a sign-out (#296 C2, C6)", async () => {
    let signedIn = true;
    setup(
      fixture(),
      (req) => {
        if (req.action === 'personalDismiss')
          return { ok: false, error: 'Server said no' };
        if (req.action === 'personalEdits' && !signedIn)
          return {
            ok: true,
            data: {
              available: false,
              bosses: [],
              pasteCount: 0,
              updatedAt: null,
            },
          };
        return null;
      },
      status(),
    );
    await renderView();
    fireEvent.click(await screen.findByLabelText('Dismiss edit to Old line'));
    expect(await screen.findByText('Server said no')).toBeTruthy();
    // A sync forced by an earlier change lands: the reason stays.
    act(() => pushStatus(status({ lastSyncedAt: 2 })));
    await act(async () => {});
    expect(screen.getByText('Server said no')).toBeTruthy();
    signedIn = false;
    act(() => pushStatus(status({ state: 'signedOut', lastSyncedAt: 2 })));
    expect(await screen.findByText(/Sign in to the guild server/)).toBeTruthy();
    expect(screen.queryByText('Server said no')).toBeNull();
  });

  test('signing in swaps "Sign in" for the skeleton while the sync runs (#296 C5)', async () => {
    setup(
      { available: false, bosses: [], pasteCount: 0, updatedAt: null },
      undefined,
      status({ state: 'signedOut' }),
    );
    await renderView();
    expect(await screen.findByText(/Sign in to the guild server/)).toBeTruthy();
    act(() => pushStatus(status({ state: 'syncing' })));
    await act(async () => {});
    expect(screen.queryByText(/Sign in to the guild server/)).toBeNull();
    expect(screen.getByText('Syncing with the guild server…')).toBeTruthy();
  });

  test('a sign-out landing while a change is in flight clears its error (#296 C9)', async () => {
    let answer: (r: unknown) => void = () => {};
    let signedIn = true;
    setup(
      fixture(),
      (req) => {
        if (req.action === 'personalDismiss')
          return new Promise((r) => {
            answer = r;
          });
        if (req.action === 'personalEdits' && !signedIn)
          return {
            ok: true,
            data: {
              available: false,
              bosses: [],
              pasteCount: 0,
              updatedAt: null,
            },
          };
        return null;
      },
      status(),
    );
    await renderView();
    fireEvent.click(await screen.findByLabelText('Dismiss edit to Old line'));
    signedIn = false;
    act(() => pushStatus(status({ state: 'signedOut' })));
    await act(async () => {
      answer({ ok: false, error: 'Not signed in' });
    });
    expect(await screen.findByText(/Sign in to the guild server/)).toBeTruthy();
    expect(screen.queryByText('Not signed in')).toBeNull();
  });

  test('a player named like a group stays a name (#296 C3)', async () => {
    const v = fixture();
    v.bosses[0].overrides[1].who = 'tank';
    setup(v);
    await renderView();
    expect(await screen.findByText('tank')).toBeTruthy();
    expect(screen.queryByText('Tanks')).toBeNull();
  });

  test('note audience reads as a label; blank texts fall back (#296 A2, A3, A6)', async () => {
    const v = fixture();
    v.bosses[0].overrides[1].audience = 'healer';
    v.bosses[0].overrides[1].fields = { hidden: true, text: '' };
    v.bosses[0].custom[0].text = '';
    v.bosses[0].custom[0].spellId = 31821;
    v.bosses[0].custom[1].text = '';
    setup(v);
    await renderView();
    expect(await screen.findByText('Healers')).toBeTruthy();
    expect(screen.getByText('Fixture-Aldra')).toBeTruthy();
    expect(screen.queryByText('healer')).toBeNull();
    expect(screen.queryByText(/^Text:/)).toBeNull();
    expect(screen.getByLabelText('Dismiss added line Added line')).toBeTruthy();
    expect(screen.queryByLabelText(/^Dismiss pasted line $/)).toBeNull();
  });

  test("a status change mid-change does not drop the change's error (#296 A1)", async () => {
    let answer: (r: unknown) => void = () => {};
    const invoke = setup(
      fixture(),
      (req) =>
        req.action === 'personalDismiss'
          ? new Promise((r) => {
              answer = r;
            })
          : null,
      status(),
    );
    await renderView();
    fireEvent.click(await screen.findByLabelText('Dismiss edit to Old line'));
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('addonSync', [
        expect.objectContaining({ action: 'personalDismiss' }),
      ]),
    );
    const reads = () =>
      invoke.mock.calls.filter(
        (c) => (c[1][0] as { action: string }).action === 'personalEdits',
      ).length;
    const before = reads();
    // The pre-PUT scan uploaded a game edit: lastUploadAt moves first.
    act(() =>
      pushStatus(
        status({
          personal: { lastUploadAt: 99, uploadedBuckets: 1, error: null },
        }),
      ),
    );
    expect(reads()).toBe(before);
    await act(async () => {
      answer({ ok: false, error: 'Too large to sync' });
    });
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Too large to sync',
    );
    // The held-back read runs once the change has landed.
    await waitFor(() => expect(reads()).toBe(before + 1));
    expect(screen.getByRole('alert').textContent).toBe('Too large to sync');
  });

  test('sign-out alone (no other status key moves) reads the view again (#296 A1)', async () => {
    let signedIn = true;
    setup(
      fixture(),
      (req) =>
        req.action === 'personalEdits' && !signedIn
          ? {
              ok: true,
              data: {
                available: false,
                bosses: [],
                pasteCount: 0,
                updatedAt: null,
              },
            }
          : null,
      status(),
    );
    await renderView();
    expect(await screen.findByText('Fixture Boss')).toBeTruthy();
    signedIn = false;
    act(() => pushStatus(status({ state: 'signedOut' })));
    expect(await screen.findByText(/Sign in to the guild server/)).toBeTruthy();
    expect(screen.queryByText('Fixture Boss')).toBeNull();
  });
});

test('an item line is named after its item, a shown spell after that spell', async () => {
  const v = fixture();
  Object.assign(v.bosses[0].overrides[0], { spellId: 6262, itemId: 5512 });
  Object.assign(v.bosses[0].overrides[1], {
    reminderId: 'cd:a2',
    kind: 'cd',
    orphan: false,
    label: null,
    spellId: 999999,
  });
  setup(v);
  await renderView();
  expect(await screen.findByText('Healthstone')).toBeTruthy();
  expect(screen.getByText('Spell 999999')).toBeTruthy();
  expect(screen.queryByText('cd:a1')).toBeNull();
});
