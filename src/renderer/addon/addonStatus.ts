/**
 * [RoomFortyRecorder] Wave 6: pure display formatter for `AddonSyncStatus`.
 * Maps main-process sync states to Atmospheric Glass StatusPill tones, calm
 * labels, and tooltips for Settings, Sidebar, and Plan Editor.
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
  /** Whether the sidebar status card should surface a clickable line. */
  showInSidebar: boolean;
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
      showInSidebar: false,
    };
  }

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

      if (!inBundle) {
        return {
          tone: 'success',
          label: 'Synced',
          shortLabel: ver ? `Addon ${ver}` : 'Addon synced',
          detail: `${parts.join(' · ')}. This week is outside the synced addon bundle (only this week and next week sync to Data.lua).`,
          planPillLabel: 'Not in addon bundle',
          planPillTone: 'neutral',
          showInSidebar: status.installedVersion !== null,
        };
      }

      return {
        tone: 'success',
        label: 'Synced',
        shortLabel: ver ? `Addon ${ver}` : 'Addon synced',
        detail: `${parts.join(' · ')}. ${actionHint}`,
        planPillLabel: opts.canPush
          ? 'Synced · Ready Check to push'
          : 'Synced · /reload in WoW',
        planPillTone: 'success',
        showInSidebar: status.installedVersion !== null,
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
        showInSidebar:
          status.installedVersion !== null || status.bundledVersion !== null,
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
        showInSidebar: false,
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
        showInSidebar:
          status.autoSync &&
          (status.installedVersion !== null || status.bundledVersion !== null),
      };

    case 'serverUnsupported': {
      const needsAddonAction =
        status.bundledVersion !== null && !status.addonUpToDate;
      return {
        tone: needsAddonAction ? 'info' : 'neutral',
        label: 'Server update needed',
        shortLabel: needsAddonAction
          ? status.installedVersion
            ? `Update addon v${status.bundledVersion}`
            : `Install addon v${status.bundledVersion}`
          : 'Addon sync waiting',
        detail:
          'The guild server does not have addon sync enabled yet. You can still install or update the bundled Room Forty addons locally.',
        planPillLabel: 'Copy NSRT (server update needed)',
        planPillTone: 'neutral',
        showInSidebar: needsAddonAction && Boolean(status.wowRetailPath),
      };
    }

    case 'disabled': {
      const updateWaiting =
        status.bundledVersion !== null &&
        status.installedVersion !== null &&
        !status.addonUpToDate;
      return {
        tone: updateWaiting ? 'info' : 'neutral',
        label: 'Auto-sync off',
        shortLabel: updateWaiting
          ? `Update addon v${status.bundledVersion}`
          : 'Addon sync off',
        detail: updateWaiting
          ? `Room Forty v${status.bundledVersion} is bundled and ready to install in Settings → Game.`
          : 'Turn on Auto-sync in Settings → Game to keep RoomForty_Data up to date automatically.',
        planPillLabel: 'Addon sync off',
        planPillTone: 'neutral',
        showInSidebar: updateWaiting && Boolean(status.wowRetailPath),
      };
    }

    case 'signedOut': {
      const updateWaiting =
        status.bundledVersion !== null &&
        status.installedVersion !== null &&
        !status.addonUpToDate;
      return {
        tone: updateWaiting ? 'info' : 'neutral',
        label: 'Signed out',
        shortLabel: updateWaiting
          ? `Update addon v${status.bundledVersion}`
          : 'Addon signed out',
        detail: updateWaiting
          ? `Room Forty v${status.bundledVersion} is ready to install in Settings → Game. Sign in with Discord to sync raid plans.`
          : 'Sign in with Discord to sync raid plans and data to WoW.',
        planPillLabel: 'Sign in to sync',
        planPillTone: 'neutral',
        showInSidebar: updateWaiting && Boolean(status.wowRetailPath),
      };
    }

    case 'error': {
      const msg = friendlyError(status.error || 'Sync failed');
      return {
        tone: 'error',
        label: 'Sync failed',
        shortLabel: 'Addon sync error',
        detail: msg,
        planPillLabel: 'Addon sync failed',
        planPillTone: 'error',
        showInSidebar:
          status.installedVersion !== null || status.bundledVersion !== null,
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
        showInSidebar: false,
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
    addons.some((a) => a.state !== 'notInstalled') ||
    Boolean(status?.installedVersion) ||
    Boolean(status?.bundleHash);
  const needsUpdate = bundledRows.some((a) => a.state === 'updateAvailable');
  const needsRepair = bundledRows.some((a) => a.state === 'modified');
  const needsInstall =
    hasBundled &&
    !needsUpdate &&
    !needsRepair &&
    (bundledRows.length > 0
      ? bundledRows.some((a) => a.state === 'notInstalled')
      : !status?.installedVersion);

  const ver = status?.bundledVersion ? ` v${status.bundledVersion}` : '';
  let primaryLabel = 'Reinstall addons';
  if (needsUpdate) primaryLabel = `Update to${ver}`;
  else if (needsRepair) primaryLabel = 'Repair addons';
  else if (needsInstall) primaryLabel = `Install addons${ver}`;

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
