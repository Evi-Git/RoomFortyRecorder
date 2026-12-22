import { Phrase } from 'localisation/phrases';
import { getLocalePhrase } from 'localisation/translations';
import type { AppState, CloudStatus } from 'main/types';
import type { SidebarLabels } from './sidebarStatus';

/** The sidebar's status wording in the app's language. */
export const sidebarLabels = (
  language: AppState['language'],
): SidebarLabels => {
  const t = (p: Phrase) => getLocalePhrase(language, p);
  return {
    ready: t(Phrase.SidebarReady),
    waiting: t(Phrase.SidebarWaiting),
    recording: t(Phrase.SidebarRecording),
    notReady: t(Phrase.SidebarNotReady),
    finishing: t(Phrase.SidebarFinishing),
    gettingReady: t(Phrase.SidebarGettingReady),
    guildServer: t(Phrase.SidebarGuildServer),
    lastPull: t(Phrase.SidebarLastPull),
    needsUpdate: t(Phrase.SidebarNeedsUpdate),
    signedInAs: t(Phrase.SidebarSignedInAs),
    sent: t(Phrase.SidebarSent),
    queued: t(Phrase.SidebarQueued),
    notSent: t(Phrase.SidebarNotSent),
    sending: t(Phrase.SidebarSending),
    connected: t(Phrase.SidebarConnected),
    watcherDown: t(Phrase.SidebarWatcherDown),
  };
};

/**
 * How the sign-in reads: a variant (for the colour) and the short label for
 * the states that aren't "connected".
 */
export const signInRow = (
  cloudStatus: CloudStatus,
  language: AppState['language'],
): { variant: 'connected' | 'disconnected' | 'error'; rowLabel: string } => {
  const phrase = (p: Phrase) => getLocalePhrase(language, p);
  const { signIn } = cloudStatus;
  switch (signIn.state) {
    case 'off':
      return {
        variant: 'disconnected',
        rowLabel: phrase(Phrase.StatusTitleDisconnected),
      };
    case 'signedOut':
      return {
        variant: 'disconnected',
        rowLabel: phrase(Phrase.StatusTitleSignedOut),
      };
    case 'connecting':
      return {
        variant: 'disconnected',
        rowLabel: phrase(Phrase.StatusRowConnecting),
      };
    case 'offline':
      return { variant: 'error', rowLabel: phrase(Phrase.StatusRowOffline) };
    case 'expired':
      return { variant: 'error', rowLabel: phrase(Phrase.StatusRowExpired) };
    case 'refused':
      return { variant: 'error', rowLabel: phrase(Phrase.StatusRowRefused) };
    default:
      if (cloudStatus.migrated) {
        return {
          variant: 'error',
          rowLabel: phrase(Phrase.StatusTitleMigrated),
        };
      }
      return {
        variant: 'connected',
        rowLabel: phrase(Phrase.StatusTitleConnected),
      };
  }
};
