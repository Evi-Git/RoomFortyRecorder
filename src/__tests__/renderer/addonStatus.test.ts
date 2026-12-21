import type { AddonSyncStatus } from '../../main/addon/types';
import {
  describeAddonSync,
  describeManagedAddon,
  getAddonInstallSummary,
  isAddonActive,
  wowPathSourceLabel,
} from '../../renderer/addon/addonStatus';

const baseStatus = (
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
  bundleHash: 'deadbeef',
  lastSyncedAt: 1765670400000,
  planCount: 3,
  syncedPlanIds: ['3001-16-2026-12-15', '3001-16-2026-12-22'],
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

describe('addonStatus display formatter', () => {
  test('formats null and every AddonSyncState cleanly', () => {
    expect(describeAddonSync(null).showInSidebar).toBe(false);

    const syncedOfficer = describeAddonSync(baseStatus(), {
      planId: '3001-16-2026-12-15',
      canPush: true,
    });
    expect(syncedOfficer.tone).toBe('success');
    expect(syncedOfficer.label).toBe('Synced');
    expect(syncedOfficer.shortLabel).toBe('Addon v1.0.0');
    expect(syncedOfficer.planPillLabel).toBe('Synced · Ready Check to push');
    expect(syncedOfficer.showInSidebar).toBe(true);
    expect(syncedOfficer.detail).toContain('3 active plans');

    // Raiders see /reload wording rather than officer Ready Check push wording (C4).
    const syncedRaider = describeAddonSync(baseStatus(), {
      planId: '3001-16-2026-12-15',
      canPush: false,
    });
    expect(syncedRaider.planPillLabel).toBe('Synced · /reload in WoW');
    expect(syncedRaider.planPillTone).toBe('success');

    // Plans outside this/next week show "Not in addon bundle" (C4).
    const oldWeek = describeAddonSync(baseStatus(), {
      planId: '3001-16-2026-11-03',
      canPush: true,
    });
    expect(oldWeek.planPillLabel).toBe('Not in addon bundle');
    expect(oldWeek.planPillTone).toBe('neutral');

    const standby = describeAddonSync(
      baseStatus({
        state: 'standby',
        installedVersion: null,
        bundledVersion: null,
      }),
    );
    expect(standby.tone).toBe('neutral');
    expect(standby.showInSidebar).toBe(false);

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

    const noPathUnbundled = describeAddonSync(
      baseStatus({
        state: 'noWowPath',
        wowRetailPath: null,
        wowPathSource: 'none',
        installedVersion: null,
        bundledVersion: null,
      }),
    );
    expect(noPathUnbundled.showInSidebar).toBe(false);

    const noPathDisabled = describeAddonSync(
      baseStatus({ state: 'noWowPath', autoSync: false }),
    );
    expect(noPathDisabled.showInSidebar).toBe(false);

    const unsupported = describeAddonSync(
      baseStatus({ state: 'serverUnsupported' }),
    );
    expect(unsupported.tone).toBe('neutral');
    expect(unsupported.showInSidebar).toBe(false);

    const unsupportedNeedsUpdate = describeAddonSync(
      baseStatus({
        state: 'serverUnsupported',
        installedVersion: '0.1.0',
        bundledVersion: '0.2.0',
        addonUpToDate: false,
      }),
    );
    expect(unsupportedNeedsUpdate.showInSidebar).toBe(true);
    expect(unsupportedNeedsUpdate.shortLabel).toBe('Update addon v0.2.0');

    const disabled = describeAddonSync(
      baseStatus({ state: 'disabled', autoSync: false }),
    );
    expect(disabled.tone).toBe('neutral');
    expect(disabled.showInSidebar).toBe(false);

    const signedOut = describeAddonSync(baseStatus({ state: 'signedOut' }));
    expect(signedOut.showInSidebar).toBe(false);

    const signedOutUpdate = describeAddonSync(
      baseStatus({
        state: 'signedOut',
        installedVersion: '0.1.0',
        bundledVersion: '0.2.0',
        addonUpToDate: false,
      }),
    );
    expect(signedOutUpdate.showInSidebar).toBe(true);
    expect(signedOutUpdate.shortLabel).toBe('Update addon v0.2.0');

    const errored = describeAddonSync(
      baseStatus({ state: 'error', error: 'EACCES: permission denied' }),
    );
    expect(errored.tone).toBe('error');
    expect(errored.showInSidebar).toBe(true);
    expect(errored.detail).toBeTruthy();
  });

  test('isAddonActive requires installedVersion !== null (C4)', () => {
    expect(isAddonActive(null)).toBe(false);
    expect(isAddonActive(baseStatus())).toBe(true);
    expect(isAddonActive(baseStatus({ state: 'syncing' }))).toBe(true);
    expect(isAddonActive(baseStatus({ installedVersion: null }))).toBe(false);
    expect(isAddonActive(baseStatus({ state: 'standby' }))).toBe(false);
  });

  test('maps wowPathSource labels', () => {
    expect(wowPathSourceLabel('override')).toBe('Manual folder override');
    expect(wowPathSourceLabel('retailLogPath')).toContain('Retail combat logs');
    expect(wowPathSourceLabel('productDb')).toContain('Battle.net');
    expect(wowPathSourceLabel('none')).toBe('Not detected');
  });

  test('describeManagedAddon and getAddonInstallSummary derive manager badges and primary button', () => {
    expect(
      describeManagedAddon({
        id: 'RoomForty',
        title: 'Room Forty',
        description: '',
        kind: 'bundled',
        state: 'modified',
        bundledVersion: '0.1.0',
        installedVersion: '0.1.0',
        fileCount: 10,
        driftedFiles: 2,
      }),
    ).toEqual({ tone: 'warning', label: 'Modified (2)' });

    expect(
      describeManagedAddon({
        id: 'RoomForty_Data',
        title: 'Room Forty Data',
        description: '',
        kind: 'data',
        state: 'installed',
        bundledVersion: '0.1.0',
        installedVersion: '0.1.0',
        fileCount: 2,
        driftedFiles: 0,
      }),
    ).toEqual({ tone: 'success', label: 'Synced' });

    const notInstalledSummary = getAddonInstallSummary(
      baseStatus({
        installedVersion: null,
        bundledVersion: '0.1.0',
        addonUpToDate: false,
        bundleHash: null,
        addons: [
          {
            id: 'RoomForty',
            title: 'Room Forty',
            description: '',
            kind: 'bundled',
            state: 'notInstalled',
            bundledVersion: '0.1.0',
            installedVersion: null,
            fileCount: 10,
            driftedFiles: 10,
          },
        ],
      }),
    );
    expect(notInstalledSummary.needsInstall).toBe(true);
    expect(notInstalledSummary.anyInstalled).toBe(false);
    expect(notInstalledSummary.primaryLabel).toBe('Install addons v0.1.0');

    const updateSummary = getAddonInstallSummary(
      baseStatus({
        installedVersion: '0.1.0',
        bundledVersion: '0.2.0',
        addonUpToDate: false,
        addons: [
          {
            id: 'RoomForty',
            title: 'Room Forty',
            description: '',
            kind: 'bundled',
            state: 'updateAvailable',
            bundledVersion: '0.2.0',
            installedVersion: '0.1.0',
            fileCount: 10,
            driftedFiles: 1,
          },
        ],
      }),
    );
    expect(updateSummary.needsUpdate).toBe(true);
    expect(updateSummary.primaryLabel).toBe('Update to v0.2.0');

    const upToDateSummary = getAddonInstallSummary(
      baseStatus({
        addons: [
          {
            id: 'RoomForty',
            title: 'Room Forty',
            description: '',
            kind: 'bundled',
            state: 'installed',
            bundledVersion: '1.0.0',
            installedVersion: '1.0.0',
            fileCount: 10,
            driftedFiles: 0,
          },
        ],
      }),
    );
    expect(upToDateSummary.actionRequired).toBe(false);
    expect(upToDateSummary.primaryLabel).toBe('Reinstall addons');

    // C3: Same-version content update displays "Update addons v0.1.0" instead of "Update to v0.1.0".
    const sameVerUpdate = getAddonInstallSummary(
      baseStatus({
        installedVersion: '0.1.0',
        bundledVersion: '0.1.0',
        addonUpToDate: false,
        addons: [
          {
            id: 'RoomForty',
            title: 'Room Forty',
            description: '',
            kind: 'bundled',
            state: 'updateAvailable',
            bundledVersion: '0.1.0',
            installedVersion: '0.1.0',
            fileCount: 10,
            driftedFiles: 1,
          },
        ],
      }),
    );
    expect(sameVerUpdate.needsUpdate).toBe(true);
    expect(sameVerUpdate.primaryLabel).toBe('Update addons v0.1.0');

    // C3: Modified files surface "Repair addon" with warning tone, never "Update addon".
    const modifiedAddons = [
      {
        id: 'RoomForty',
        title: 'Room Forty',
        description: '',
        kind: 'bundled' as const,
        state: 'modified' as const,
        bundledVersion: '0.1.0',
        installedVersion: '0.1.0',
        fileCount: 10,
        driftedFiles: 2,
      },
    ];
    const disabledModified = describeAddonSync(
      baseStatus({
        state: 'disabled',
        autoSync: false,
        installedVersion: '0.1.0',
        bundledVersion: '0.1.0',
        addonUpToDate: false,
        addons: modifiedAddons,
      }),
    );
    expect(disabledModified.tone).toBe('warning');
    expect(disabledModified.shortLabel).toBe('Repair addon');
    expect(disabledModified.showInSidebar).toBe(true);

    const signedOutModified = describeAddonSync(
      baseStatus({
        state: 'signedOut',
        installedVersion: '0.1.0',
        bundledVersion: '0.1.0',
        addonUpToDate: false,
        addons: modifiedAddons,
      }),
    );
    expect(signedOutModified.tone).toBe('warning');
    expect(signedOutModified.shortLabel).toBe('Repair addon');
    expect(signedOutModified.showInSidebar).toBe(true);

    const syncedModified = describeAddonSync(
      baseStatus({
        state: 'synced',
        installedVersion: '0.1.0',
        bundledVersion: '0.1.0',
        addonUpToDate: false,
        addons: modifiedAddons,
      }),
    );
    expect(syncedModified.tone).toBe('warning');
    expect(syncedModified.shortLabel).toBe('Repair addon');
  });

  it('flags a leftover dev probe without counting it as an installed addon (Q18)', () => {
    const probe: AddonSyncStatus['addons'][number] = {
      id: 'RoomForty_Probe',
      title: 'Room Forty Probe',
      description: '',
      kind: 'probe',
      state: 'installed',
      bundledVersion: null,
      installedVersion: null,
      fileCount: 0,
      driftedFiles: 0,
    };
    expect(describeManagedAddon(probe)).toEqual({
      tone: 'warning',
      label: 'Dev probe',
    });
    const summary = getAddonInstallSummary(
      baseStatus({
        installedVersion: null,
        bundledVersion: null,
        bundleHash: null,
        addons: [probe],
      }),
    );
    expect(summary.anyInstalled).toBe(false);
    expect(summary.needsRepair).toBe(false);
  });
});
