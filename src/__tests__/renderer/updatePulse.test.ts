/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';
import type { AddonSyncStatus } from '../../main/addon/types';
import {
  markUpdatesSeen,
  resetUpdatesSeenForTests,
  updatePulse,
  useUpdatePulse,
} from '../../renderer/updates/pulse';
import { resetAppUpdateStoreForTests } from '../../renderer/updates/store';

const row = (state: 'installed' | 'updateAvailable' | 'modified') =>
  ({ kind: 'bundled', state }) as AddonSyncStatus['addons'][number];

const addon = (patch: Partial<AddonSyncStatus> = {}): AddonSyncStatus =>
  ({
    state: 'synced',
    installedVersion: '1.0.0',
    bundledVersion: '1.0.0',
    addonUpToDate: true,
    addons: [row('installed')],
    addonNotice: null,
    addonUpdate: { needsToolkit: null },
    ...patch,
  }) as AddonSyncStatus;

const waiting = (patch: Partial<AddonSyncStatus> = {}) =>
  addon({
    bundledVersion: '1.1.0',
    addonUpToDate: false,
    addons: [row('updateAvailable')],
    ...patch,
  });

const notice = (to: string, at = 500) => ({
  from: '1.0.0',
  to,
  needsGameRestart: false,
  at,
});

const installed = (patch: Partial<AddonSyncStatus> = {}) =>
  addon({
    installedVersion: '1.1.0',
    bundledVersion: '1.1.0',
    addonNotice: notice('1.1.0'),
    ...patch,
  });

const pulse = (
  status: AddonSyncStatus | null,
  { appReady = false, seenAt = null as number | null } = {},
) => updatePulse({ appReady, addon: status, seenAt });

const mockStatus: { current: AddonSyncStatus | null } = { current: null };
jest.mock('../../renderer/addon/useAddonSync', () => ({
  useAddonSync: () => ({ status: mockStatus.current }),
}));

describe('updatePulse', () => {
  test('nothing to do, or nothing known yet: no pulse', () => {
    expect(pulse(null)).toBeNull();
    expect(pulse(addon())).toBeNull();
  });

  test('an app update that is ready pulses, and comes first', () => {
    expect(pulse(null, { appReady: true })).toBe('app');
    expect(pulse(waiting(), { appReady: true })).toBe('app');
    expect(pulse(installed(), { appReady: true, seenAt: 500 })).toBe('app');
  });

  test('an addon update waiting to be installed pulses', () => {
    expect(pulse(waiting())).toBe('addon');
    // Seen or not: it still has to be installed.
    expect(pulse(waiting({ state: 'disabled' }), { seenAt: 500 })).toBe(
      'addon',
    );
  });

  test('not while it is installing', () => {
    expect(pulse(waiting({ state: 'syncing' }))).toBeNull();
  });

  test('a notice for the bundled version means the rows are stale', () => {
    expect(
      pulse(waiting({ addonNotice: notice('1.1.0') }), { seenAt: 500 }),
    ).toBeNull();
    // An older install's notice doesn't hide a newer update.
    expect(
      pulse(waiting({ addonNotice: notice('1.0.0') }), { seenAt: 500 }),
    ).toBe('addon');
  });

  test('just installed: pulses until the Updates page has seen it', () => {
    expect(pulse(installed())).toBe('addon');
    expect(pulse(installed(), { seenAt: 400 })).toBe('addon');
    expect(pulse(installed(), { seenAt: 500 })).toBeNull();
  });

  test('a notice with nothing installed (uninstalled since) does not', () => {
    expect(pulse(installed({ installedVersion: null }))).toBeNull();
  });

  test('a repair never pulses', () => {
    expect(pulse(addon({ addons: [row('modified')] }))).toBeNull();
  });

  test('an addon release that needs a newer Toolkit never pulses', () => {
    expect(
      pulse(
        addon({
          addonUpdate: {
            needsToolkit: { version: '2.0.0', minToolkit: '9.0.0' },
          } as AddonSyncStatus['addonUpdate'],
        }),
      ),
    ).toBeNull();
  });
});

describe('useUpdatePulse', () => {
  beforeEach(() => {
    resetUpdatesSeenForTests();
    resetAppUpdateStoreForTests();
  });

  test('marking the notice seen stops the pulse; a new notice restarts it', () => {
    mockStatus.current = installed();
    const view = renderHook(() => useUpdatePulse());
    expect(view.result.current).toBe('addon');

    act(() => markUpdatesSeen(undefined));
    expect(view.result.current).toBe('addon');
    act(() => markUpdatesSeen(500));
    expect(view.result.current).toBeNull();
    // Kept for the window, so a reload (Ctrl+R) doesn't pulse again.
    expect(window.sessionStorage.getItem('rf-updates-seen-at')).toBe('500');

    mockStatus.current = installed({ addonNotice: notice('1.1.0', 900) });
    view.rerender();
    expect(view.result.current).toBe('addon');
  });
});
