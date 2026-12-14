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

export const describeAddonSync = (
  status: AddonSyncStatus | null,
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
      return {
        tone: 'success',
        label: 'Synced',
        shortLabel: ver ? `Addon ${ver}` : 'Addon synced',
        detail: `${parts.join(' · ')}. In WoW, /reload or Ready Check picks up updates.`,
        planPillLabel: 'Synced · Ready Check to push',
        planPillTone: 'success',
        showInSidebar: true,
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
        showInSidebar: true,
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
        showInSidebar: status.autoSync,
      };

    case 'serverUnsupported':
      return {
        tone: 'neutral',
        label: 'Server update needed',
        shortLabel: 'Addon sync waiting',
        detail:
          'The guild server does not have addon sync enabled yet. Ask the owner to update the server.',
        planPillLabel: 'Copy NSRT (server update needed)',
        planPillTone: 'neutral',
        showInSidebar: false,
      };

    case 'disabled':
      return {
        tone: 'neutral',
        label: 'Auto-sync off',
        shortLabel: 'Addon sync off',
        detail:
          'Turn on Auto-sync in Settings → Game to keep RoomForty_Data up to date automatically.',
        planPillLabel: 'Addon sync off',
        planPillTone: 'neutral',
        showInSidebar: false,
      };

    case 'signedOut':
      return {
        tone: 'neutral',
        label: 'Signed out',
        shortLabel: 'Addon signed out',
        detail: 'Sign in with Discord to sync raid plans and data to WoW.',
        planPillLabel: 'Sign in to sync',
        planPillTone: 'neutral',
        showInSidebar: false,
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
        showInSidebar: true,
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
