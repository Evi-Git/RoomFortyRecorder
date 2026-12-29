/**
 * [RoomFortyRecorder] Wave 6: pure display formatter for `AddonSyncStatus`.
 * Maps main-process sync states to Atmospheric Glass StatusPill tones, calm
 * labels, and tooltips for Settings and Plan Editor, and which addon states the
 * sidebar strip and Home call a problem.
 */
import type { AddonSyncStatus } from 'main/addon/types';
import { timeOfDay } from '../clock';
import type { StatusPillTone } from '../components/StatusPill/StatusPill';
import { friendlyError } from '../friendlyError';

export type AddonSyncDisplay = {
  tone: StatusPillTone;
  label: string;
  shortLabel: string;
  detail: string;
  planPillLabel: string;
  planPillTone: StatusPillTone;
};

export const wowPathSourceLabel = (
  source: AddonSyncStatus['wowPathSource'],
): string => {
  switch (source) {
    case 'override':
      return 'Manual folder override';
    case 'retailLogPath':
      return 'Detected from Retail combat logs path';
    case 'productDb':
      return 'Detected from Battle.net';
    default:
      return 'Not detected';
  }
};

export type DescribeAddonSyncOptions = {
  /** Plan doc ID currently open in the Plan Editor, to check if it is in the synced bundle. */
  planId?: string;
  /** Whether the caller can push live plan deltas in-game (officers / planEditAll). */
  canPush?: boolean;
};

/**
 * True only when the RoomForty addon is actually installed and actively
 * syncing/synced (prevents hiding "Copy boss note" before PR 3 ships the addon).
 */
export const isAddonActive = (status: AddonSyncStatus | null): boolean =>
  status !== null &&
  status.installedVersion !== null &&
  (status.state === 'synced' || status.state === 'syncing');

export const describeAddonSync = (
  status: AddonSyncStatus | null,
  opts: DescribeAddonSyncOptions = {},
): AddonSyncDisplay => {
  if (!status) {
    return {
      tone: 'neutral',
      label: 'Checking…',
      shortLabel: 'Addon',
      detail: 'Checking WoW addon sync status.',
      planPillLabel: 'Checking addon…',
      planPillTone: 'neutral',
    };
  }

  const summary = getAddonInstallSummary(status);

  switch (status.state) {
    case 'synced': {
      const when = status.lastSyncedAt ? timeOfDay(status.lastSyncedAt) : null;
      const plans =
        status.planCount === 1
          ? '1 active plan'
          : `${status.planCount} active plans`;
      const ver = status.installedVersion
        ? `v${status.installedVersion}`
        : null;
      const parts = [ver, plans, when ? `synced ${when}` : null].filter(
        Boolean,
      );
      const inBundle =
        !opts.planId || status.syncedPlanIds.includes(opts.planId);
      const actionHint = opts.canPush
        ? 'In WoW, /reload or Ready Check pushes updates.'
        : 'In WoW, /reload picks up updates.';
      const installLabel = summary.needsRepair
        ? 'Repair addon'
        : summary.needsUpdate && status.bundledVersion
          ? `Update addon v${status.bundledVersion}`
          : ver
            ? `Addon ${ver}`
            : 'Addon synced';
      const installTone: StatusPillTone = summary.needsRepair
        ? 'warning'
        : summary.needsUpdate
          ? 'info'
          : 'success';

      if (!inBundle) {
        return {
          tone: installTone,
          label: 'Synced',
          shortLabel: installLabel,
          detail: `${parts.join(' · ')}. This week is outside the synced addon bundle (only this week and next week sync to Data.lua).`,
          planPillLabel: 'Not in addon bundle',
          planPillTone: 'neutral',
        };
      }

      return {
        tone: installTone,
        label: 'Synced',
        shortLabel: installLabel,
        detail: `${parts.join(' · ')}. ${actionHint}`,
        planPillLabel: opts.canPush
          ? 'Synced · Ready Check to push'
          : 'Synced · /reload in WoW',
        planPillTone: 'success',
      };
    }

    case 'syncing':
      return {
        tone: 'info',
        label: 'Syncing…',
        shortLabel: 'Syncing addon…',
        detail: 'Updating RoomForty_Data/Data.lua from the guild server.',
        planPillLabel: 'Syncing addon…',
        planPillTone: 'info',
      };

    case 'standby':
      return {
        tone: 'neutral',
        label: 'Waiting for addon',
        shortLabel: 'Addon bridge ready',
        detail:
          'Addon sync bridge is ready and will activate automatically once the RoomForty WoW addon is bundled.',
        planPillLabel: 'Addon not installed',
        planPillTone: 'neutral',
      };

    case 'noWowPath':
      return {
        tone: 'warning',
        label: 'WoW folder not found',
        shortLabel: 'Set WoW folder',
        detail:
          'Set your Retail combat logs path or pick your World of Warcraft _retail_ folder in Settings → Game.',
        planPillLabel: 'Set WoW folder',
        planPillTone: 'warning',
      };

    case 'serverUnsupported': {
      const needsAddonAction =
        status.bundledVersion !== null &&
        (summary.needsUpdate || summary.needsRepair || summary.needsInstall);
      const tone: StatusPillTone = summary.needsRepair
        ? 'warning'
        : needsAddonAction
          ? 'info'
          : 'neutral';
      const shortLabel = summary.needsUpdate
        ? `Update addon v${status.bundledVersion}`
        : summary.needsRepair
          ? 'Repair addon'
          : summary.needsInstall
            ? `Install addon v${status.bundledVersion}`
            : 'Addon sync waiting';
      return {
        tone,
        label: 'Server update needed',
        shortLabel,
        detail: summary.needsRepair
          ? 'Some Toolkit addon files were modified on disk. Open Settings → Game to repair them.'
          : 'The guild server does not have addon sync enabled yet. You can still install or update the bundled Toolkit addons locally.',
        planPillLabel: 'Copy NSRT (server update needed)',
        planPillTone: 'neutral',
      };
    }

    case 'disabled': {
      const updateWaiting =
        status.bundledVersion !== null &&
        summary.anyInstalled &&
        summary.needsUpdate;
      const repairWaiting = summary.anyInstalled && summary.needsRepair;
      return {
        tone: repairWaiting ? 'warning' : updateWaiting ? 'info' : 'neutral',
        label: 'Auto-sync off',
        shortLabel: updateWaiting
          ? `Update addon v${status.bundledVersion}`
          : repairWaiting
            ? 'Repair addon'
            : 'Addon sync off',
        detail: updateWaiting
          ? `The Toolkit addon v${status.bundledVersion} is bundled and ready to install in Settings → Game.`
          : repairWaiting
            ? 'Some Toolkit addon files were modified on disk. Open Settings → Game to repair them.'
            : 'Turn on Auto-sync in Settings → Game to keep RoomForty_Data up to date automatically.',
        planPillLabel: 'Addon sync off',
        planPillTone: 'neutral',
      };
    }

    case 'signedOut': {
      const updateWaiting =
        status.bundledVersion !== null &&
        summary.anyInstalled &&
        summary.needsUpdate;
      const repairWaiting = summary.anyInstalled && summary.needsRepair;
      return {
        tone: repairWaiting ? 'warning' : updateWaiting ? 'info' : 'neutral',
        label: 'Signed out',
        shortLabel: updateWaiting
          ? `Update addon v${status.bundledVersion}`
          : repairWaiting
            ? 'Repair addon'
            : 'Addon signed out',
        detail: updateWaiting
          ? `The Toolkit addon v${status.bundledVersion} is ready to install in Settings → Game. Sign in with Discord to sync raid plans.`
          : repairWaiting
            ? 'Some Toolkit addon files were modified on disk. Repair them in Settings → Game and sign in with Discord to sync raid plans.'
            : 'Sign in with Discord to sync raid plans and data to WoW.',
        planPillLabel: 'Sign in to sync',
        planPillTone: 'neutral',
      };
    }

    case 'waiting':
      return {
        tone: 'neutral',
        label: 'Waiting for the guild server',
        shortLabel: 'Addon waiting',
        detail:
          'Raid plans sync to WoW as soon as the guild server answers. The plans already in the game keep working.',
        planPillLabel: 'Waiting for the server',
        planPillTone: 'neutral',
      };

    case 'error': {
      const msg = friendlyError(status.error || 'Sync failed');
      return {
        tone: 'error',
        label: 'Sync failed',
        shortLabel: 'Addon sync error',
        detail: msg,
        planPillLabel: 'Addon sync failed',
        planPillTone: 'error',
      };
    }

    default:
      return {
        tone: 'neutral',
        label: 'Idle',
        shortLabel: 'Addon',
        detail: '',
        planPillLabel: 'Addon idle',
        planPillTone: 'neutral',
      };
  }
};

export type ManagedAddonBadge = {
  tone: StatusPillTone;
  label: string;
};

/** Map one `ManagedAddonInfo` row to a calm Atmospheric Glass StatusPill. */
export const describeManagedAddon = (
  addon: AddonSyncStatus['addons'][number],
): ManagedAddonBadge => {
  if (addon.kind === 'data') {
    return addon.state === 'installed'
      ? { tone: 'success', label: 'Synced' }
      : { tone: 'neutral', label: 'Not synced' };
  }
  if (addon.kind === 'probe') {
    return { tone: 'warning', label: 'Dev probe' };
  }
  switch (addon.state) {
    case 'installed':
      return { tone: 'success', label: 'Up to date' };
    case 'updateAvailable':
      return {
        tone: 'info',
        label: addon.bundledVersion
          ? `Update v${addon.bundledVersion}`
          : 'Update available',
      };
    case 'modified':
      return {
        tone: 'warning',
        label:
          addon.driftedFiles > 0
            ? `Modified (${addon.driftedFiles})`
            : 'Needs repair',
      };
    default:
      return { tone: 'neutral', label: 'Not installed' };
  }
};

export type AddonInstallSummary = {
  hasBundled: boolean;
  anyInstalled: boolean;
  needsInstall: boolean;
  needsUpdate: boolean;
  needsRepair: boolean;
  actionRequired: boolean;
  primaryLabel: string;
};

/** Compute primary Addon Manager button state from `AddonSyncStatus`. */
export const getAddonInstallSummary = (
  status: AddonSyncStatus | null,
): AddonInstallSummary => {
  const addons = status?.addons ?? [];
  const bundledRows = addons.filter((a) => a.kind === 'bundled');
  const hasBundled = bundledRows.length > 0 || Boolean(status?.bundledVersion);
  const anyInstalled =
    addons.some((a) => a.kind !== 'probe' && a.state !== 'notInstalled') ||
    Boolean(status?.installedVersion) ||
    Boolean(status?.bundleHash);
  const needsUpdate =
    bundledRows.length > 0
      ? bundledRows.some((a) => a.state === 'updateAvailable')
      : Boolean(
          status?.bundledVersion &&
            status?.installedVersion &&
            !status.addonUpToDate,
        );
  const needsRepair = bundledRows.some((a) => a.state === 'modified');
  const needsInstall =
    hasBundled &&
    !needsUpdate &&
    !needsRepair &&
    (bundledRows.length > 0
      ? bundledRows.some((a) => a.state === 'notInstalled')
      : !status?.installedVersion);

  const ver = status?.bundledVersion ? ` v${status.bundledVersion}` : '';
  const sameVersionUpdate =
    needsUpdate &&
    Boolean(status?.installedVersion) &&
    status?.installedVersion === status?.bundledVersion;
  let primaryLabel = 'Reinstall addons';
  if (needsUpdate) {
    primaryLabel = sameVersionUpdate
      ? `Update addons${ver}`
      : `Update to${ver}`;
  } else if (needsRepair) {
    primaryLabel = 'Repair addons';
  } else if (needsInstall) {
    primaryLabel = `Install addons${ver}`;
  }

  return {
    hasBundled,
    anyInstalled,
    needsInstall,
    needsUpdate,
    needsRepair,
    actionRequired: needsInstall || needsUpdate || needsRepair,
    primaryLabel,
  };
};

/**
 * The install summary without an update that isn't really waiting: once the
 * bundled version has been installed (the notice says so), rows that still say
 * "update available" are out of date, and while syncing it is being dealt
 * with. The update arrow and the Updates page share this.
 */
export const getPendingAddonSummary = (
  status: AddonSyncStatus,
): AddonInstallSummary => {
  const summary = getAddonInstallSummary(status);
  // The sounds can be behind the addon (their install failed): still waiting.
  const soundsBehind = status.addons.some(
    (a) => a.id === 'RoomForty_Sounds' && a.state === 'updateAvailable',
  );
  const stale =
    summary.needsUpdate &&
    (status.state === 'syncing' ||
      (status.addonNotice?.to === status.bundledVersion && !soundsBehind));
  if (!stale) return summary;
  return {
    ...summary,
    needsUpdate: false,
    actionRequired: summary.needsRepair || summary.needsInstall,
    primaryLabel: summary.needsRepair ? 'Repair addons' : summary.primaryLabel,
  };
};

export type AddonProblem = {
  tone: 'bad' | 'warn';
  text: string;
  /** The longer line. */
  title: string;
  /** Where it is fixed: the Updates page, or Settings (the WoW folder). */
  fix: 'updates' | 'wowFolder';
};

/**
 * What the sidebar strip and Home say is wrong with the addon: the sync
 * failed, installed files were changed on disk, or auto-sync can't find WoW.
 * An update that is only waiting is no problem (the update arrow says so).
 */
export const addonProblem = (
  status: AddonSyncStatus | null,
): AddonProblem | null => {
  if (!status) return null;
  const hasAddon =
    status.installedVersion !== null || status.bundledVersion !== null;
  if (status.state === 'error' && hasAddon) {
    return {
      tone: 'bad',
      text: 'Addon sync error',
      title: friendlyError(status.error || 'Sync failed'),
      fix: 'updates',
    };
  }
  if (getAddonInstallSummary(status).needsRepair && status.wowRetailPath) {
    return {
      tone: 'warn',
      text: 'Repair addon',
      title: 'Some Toolkit addon files were changed on disk.',
      fix: 'updates',
    };
  }
  if (status.state === 'noWowPath' && status.autoSync && hasAddon) {
    return {
      tone: 'warn',
      text: 'Set WoW folder',
      title: describeAddonSync(status).detail,
      fix: 'wowFolder',
    };
  }
  return null;
};
