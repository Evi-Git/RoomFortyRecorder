import type { AddonSyncStatus } from '../../main/addon/types';
import {
  addonProblem,
  describeAddonSync,
  describeManagedAddon,
  getAddonInstallSummary,
  getPendingAddonSummary,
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
    const syncedOfficer = describeAddonSync(baseStatus(), {
      planId: '3001-16-2026-12-15',
      canPush: true,
    });
    expect(syncedOfficer.tone).toBe('success');
    expect(syncedOfficer.label).toBe('Synced');
    expect(syncedOfficer.shortLabel).toBe('Addon v1.0.0');
    expect(syncedOfficer.planPillLabel).toBe('Synced · Ready Check to push');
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

    const syncing = describeAddonSync(baseStatus({ state: 'syncing' }));
    expect(syncing.tone).toBe('info');

    const noPath = describeAddonSync(
      baseStatus({
        state: 'noWowPath',
        wowRetailPath: null,
        wowPathSource: 'none',
      }),
    );
    expect(noPath.tone).toBe('warning');
    expect(noPath.planPillLabel).toBe('Set WoW folder');

    const unsupported = describeAddonSync(
      baseStatus({ state: 'serverUnsupported' }),
    );
    expect(unsupported.tone).toBe('neutral');

    const unsupportedNeedsUpdate = describeAddonSync(
      baseStatus({
        state: 'serverUnsupported',
        installedVersion: '0.1.0',
        bundledVersion: '0.2.0',
        addonUpToDate: false,
      }),
    );
    expect(unsupportedNeedsUpdate.shortLabel).toBe('Update addon v0.2.0');

    const disabled = describeAddonSync(
      baseStatus({ state: 'disabled', autoSync: false }),
    );
    expect(disabled.tone).toBe('neutral');

    const signedOutUpdate = describeAddonSync(
      baseStatus({
        state: 'signedOut',
        installedVersion: '0.1.0',
        bundledVersion: '0.2.0',
        addonUpToDate: false,
      }),
    );
    expect(signedOutUpdate.shortLabel).toBe('Update addon v0.2.0');

    const errored = describeAddonSync(
      baseStatus({ state: 'error', error: 'EACCES: permission denied' }),
    );
    expect(errored.tone).toBe('error');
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
        title: 'Toolkit - Data',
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
      title: 'Toolkit Probe',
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

describe('addonProblem (sidebar strip and Home)', () => {
  const drifted: AddonSyncStatus['addons'] = [
    {
      id: 'RoomForty',
      title: 'Room Forty',
      description: '',
      kind: 'bundled',
      state: 'modified',
      bundledVersion: '1.0.0',
      installedVersion: '1.0.0',
      fileCount: 10,
      driftedFiles: 1,
    },
  ];
  const noPath = { state: 'noWowPath' as const, wowRetailPath: null };

  it('is quiet when all is well, or an update is only waiting', () => {
    expect(addonProblem(null)).toBeNull();
    expect(addonProblem(baseStatus())).toBeNull();
    expect(
      addonProblem(
        baseStatus({
          state: 'disabled',
          autoSync: false,
          installedVersion: '1.0.0',
          bundledVersion: '1.1.0',
          addonUpToDate: false,
        }),
      ),
    ).toBeNull();
  });

  it('reports a failed sync, sent to Updates', () => {
    const errored = baseStatus({ state: 'error', error: 'EACCES: denied' });
    expect(addonProblem(errored)).toMatchObject({
      tone: 'bad',
      text: 'Addon sync error',
      fix: 'updates',
    });
    expect(
      addonProblem({
        ...errored,
        installedVersion: null,
        bundledVersion: null,
      }),
    ).toBeNull();
  });

  it('reports files changed on disk, whatever the sync state', () => {
    (['synced', 'disabled', 'signedOut', 'serverUnsupported'] as const).forEach(
      (state) =>
        expect(
          addonProblem(baseStatus({ state, addons: drifted })),
        ).toMatchObject({ text: 'Repair addon', fix: 'updates' }),
    );
  });

  it('reports a missing WoW folder only while auto-sync is on', () => {
    expect(addonProblem(baseStatus(noPath))).toMatchObject({
      tone: 'warn',
      text: 'Set WoW folder',
      fix: 'wowFolder',
    });
    expect(addonProblem(baseStatus({ ...noPath, autoSync: false }))).toBeNull();
    expect(
      addonProblem(
        baseStatus({
          ...noPath,
          installedVersion: null,
          bundledVersion: null,
        }),
      ),
    ).toBeNull();
  });
});

test('an unanswered sign-in never asks to sign in', () => {
  const waiting = describeAddonSync(baseStatus({ state: 'waiting' }));
  expect(waiting.planPillLabel).toBe('Waiting for the server');
  expect(JSON.stringify(waiting)).not.toMatch(/sign(ed)? (in|out)/i);
  expect(addonProblem(baseStatus({ state: 'waiting' }))).toBeNull();
});

describe('sounds behind an installed addon', () => {
  test('still count as an update waiting', () => {
    const status = baseStatus({
      addonNotice: {
        from: null,
        to: '1.0.0',
        needsGameRestart: true,
        at: 1,
      },
      addons: [
        {
          id: 'RoomForty_Sounds',
          title: 'Toolkit - Sounds',
          description: '',
          kind: 'bundled',
          state: 'updateAvailable',
          bundledVersion: '1.0.0',
          installedVersion: null,
          fileCount: 1,
          driftedFiles: 1,
        },
      ],
    });
    expect(getPendingAddonSummary(status)).toMatchObject({
      needsUpdate: true,
      actionRequired: true,
    });
  });
});
