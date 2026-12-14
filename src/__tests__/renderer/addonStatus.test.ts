import type { AddonSyncStatus } from '../../main/addon/types';
import {
  describeAddonSync,
  wowPathSourceLabel,
} from '../../renderer/addon/addonStatus';

const baseStatus = (
  overrides: Partial<AddonSyncStatus> = {},
): AddonSyncStatus => ({
  state: 'synced',
  autoSync: true,
  wowRetailPath: 'C:\\Games\\World of Warcraft\\_retail_',
  wowRetailPathOverride: '',
  wowPathSource: 'retailLogPath',
  addonsDir: 'C:\\Games\\World of Warcraft\\_retail_\\Interface\\AddOns',
  installedVersion: '1.0.0',
  bundledVersion: '1.0.0',
  addonUpToDate: true,
  bundleHash: 'deadbeef',
  lastSyncedAt: 1765670400000,
  planCount: 3,
  accountsCount: 1,
  lastAwardImportAt: null,
  importedAwardsCount: 0,
  error: null,
  ...overrides,
});

describe('addonStatus display formatter', () => {
  test('formats null and every AddonSyncState cleanly', () => {
    expect(describeAddonSync(null).showInSidebar).toBe(false);

    const synced = describeAddonSync(baseStatus());
    expect(synced.tone).toBe('success');
    expect(synced.label).toBe('Synced');
    expect(synced.shortLabel).toBe('Addon v1.0.0');
    expect(synced.planPillLabel).toBe('Synced · Ready Check to push');
    expect(synced.showInSidebar).toBe(true);
    expect(synced.detail).toContain('3 active plans');

    const syncing = describeAddonSync(baseStatus({ state: 'syncing' }));
    expect(syncing.tone).toBe('info');
    expect(syncing.showInSidebar).toBe(true);

    const noPath = describeAddonSync(
      baseStatus({
        state: 'noWowPath',
        wowRetailPath: null,
        wowPathSource: 'none',
      }),
    );
    expect(noPath.tone).toBe('warning');
    expect(noPath.planPillLabel).toBe('Set WoW folder');
    expect(noPath.showInSidebar).toBe(true);

    const noPathDisabled = describeAddonSync(
      baseStatus({ state: 'noWowPath', autoSync: false }),
    );
    expect(noPathDisabled.showInSidebar).toBe(false);

    const unsupported = describeAddonSync(
      baseStatus({ state: 'serverUnsupported' }),
    );
    expect(unsupported.tone).toBe('neutral');
    expect(unsupported.showInSidebar).toBe(false);

    const disabled = describeAddonSync(
      baseStatus({ state: 'disabled', autoSync: false }),
    );
    expect(disabled.tone).toBe('neutral');
    expect(disabled.showInSidebar).toBe(false);

    const signedOut = describeAddonSync(baseStatus({ state: 'signedOut' }));
    expect(signedOut.showInSidebar).toBe(false);

    const errored = describeAddonSync(
      baseStatus({ state: 'error', error: 'EACCES: permission denied' }),
    );
    expect(errored.tone).toBe('error');
    expect(errored.showInSidebar).toBe(true);
    expect(errored.detail).toBeTruthy();
  });

  test('maps wowPathSource labels', () => {
    expect(wowPathSourceLabel('override')).toBe('Manual folder override');
    expect(wowPathSourceLabel('retailLogPath')).toContain('Retail combat logs');
    expect(wowPathSourceLabel('productDb')).toContain('Battle.net');
    expect(wowPathSourceLabel('none')).toBe('Not detected');
  });
});
