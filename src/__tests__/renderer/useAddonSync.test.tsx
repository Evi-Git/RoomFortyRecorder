/** @jest-environment jsdom */

import { act, renderHook, waitFor } from '@testing-library/react';
import type { AddonSyncStatus } from '../../main/addon/types';

const makeStatus = (
  overrides: Partial<AddonSyncStatus> = {},
): AddonSyncStatus => ({
  state: 'synced',
  autoSync: true,
  wowRetailPath: 'C:\\Games\\World of Warcraft\\_retail_',
  wowRetailPathOverride: '',
  wowRetailPathOverrideInvalid: false,
  wowPathSource: 'retailLogPath',
  addonsDir: 'C:\\Games\\World of Warcraft\\_retail_\\Interface\\AddOns',
  installedVersion: '1.0.0',
  bundledVersion: '1.0.0',
  addonUpToDate: true,
  addons: [],
  bundleHash: 'hash1',
  lastSyncedAt: 1765670400000,
  planCount: 1,
  syncedPlanIds: ['3001-16-2026-12-15'],
  accountsCount: 1,
  lastAwardImportAt: null,
  importedAwardsCount: 0,
  error: null,
  addonUpdate: {
    source: 'app',
    downloadedVersion: null,
    checking: false,
    lastCheckedAt: null,
    error: null,
    needsToolkit: null,
  },
  addonNotice: null,
  personal: { lastUploadAt: null, uploadedBuckets: 0, error: null },
  ...overrides,
});

describe('useAddonSync store (C7)', () => {
  test('a stale invoke response never overwrites a newer pushed addonSyncState', async () => {
    let pushListener: ((...args: unknown[]) => void) | null = null;
    let resolveSyncInvoke!: (v: unknown) => void;
    const mockInvoke = jest.fn((_channel: string, args: unknown[]) => {
      const req = (args[0] as { action: string }) ?? { action: '' };
      if (req.action === 'status') {
        return Promise.resolve({
          ok: true,
          data: makeStatus({ state: 'synced', bundleHash: 'initial' }),
        });
      }
      if (req.action === 'installAddons' || req.action === 'uninstallAddons') {
        return Promise.resolve({ ok: true, data: makeStatus() });
      }
      return new Promise((resolve) => {
        resolveSyncInvoke = resolve;
      });
    });

    (window as unknown as { electron: unknown }).electron = {
      ipcRenderer: {
        invoke: mockInvoke,
        on: (channel: string, fn: (...args: unknown[]) => void) => {
          if (channel === 'addonSyncState') pushListener = fn;
          return () => {
            if (pushListener === fn) pushListener = null;
          };
        },
        sendMessage: () => {},
      },
    };

    const { useAddonSync, resetAddonSyncForTests } = await import(
      '../../renderer/addon/useAddonSync'
    );
    resetAddonSyncForTests();

    const { result } = renderHook(() => useAddonSync());
    await waitFor(() =>
      expect(result.current.status?.bundleHash).toBe('initial'),
    );

    // Start a syncNow invoke, then main pushes a newer 'syncing' state before the invoke resolves.
    let pendingCall!: Promise<unknown>;
    act(() => {
      pendingCall = result.current.syncNow(true);
    });

    act(() => {
      pushListener?.(makeStatus({ state: 'syncing', bundleHash: 'initial' }));
    });
    expect(result.current.status?.state).toBe('syncing');

    // Resolving the older coalesced invoke with stale 'synced' must NOT overwrite 'syncing'.
    await act(async () => {
      resolveSyncInvoke({
        ok: true,
        data: makeStatus({ state: 'synced', bundleHash: 'stale-old' }),
      });
      await pendingCall;
    });
    expect(result.current.status?.state).toBe('syncing');
    expect(result.current.status?.bundleHash).toBe('initial');

    // Newer push from main updates the store cleanly.
    act(() => {
      pushListener?.(makeStatus({ state: 'synced', bundleHash: 'fresh-new' }));
    });
    expect(result.current.status?.state).toBe('synced');
    expect(result.current.status?.bundleHash).toBe('fresh-new');

    // Standalone Addon Manager IPC helpers dispatch exact action payloads.
    await act(async () => {
      await result.current.installAddons(true);
      await result.current.uninstallAddons();
    });
    expect(mockInvoke).toHaveBeenCalledWith('addonSync', [
      { action: 'installAddons', repair: true },
    ]);
    expect(mockInvoke).toHaveBeenCalledWith('addonSync', [
      { action: 'uninstallAddons' },
    ]);

    resetAddonSyncForTests();
  });
});
