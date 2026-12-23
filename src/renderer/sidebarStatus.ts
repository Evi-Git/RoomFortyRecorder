import { RecStatus } from '../main/types';
import type { AppState, CombatLoggingStatus } from '../main/types';
import type { PullUploadState } from '../main/types';
import type { ServerCheck } from './serverVersion';
import { timeOfDay } from './clock';

/**
 * [RoomFortyRecorder] The status wording behind the sidebar strip and Home,
 * as plain data so it can be tested: is the app ready to record, the guild
 * server and sign-in, the last pull and the log folder.
 */

export type SidebarLabels = {
  ready: string;
  waiting: string;
  recording: string;
  notReady: string;
  finishing: string;
  gettingReady: string;
  guildServer: string;
  lastPull: string;
  needsUpdate: string;
  signedInAs: string;
  sent: string;
  queued: string;
  notSent: string;
  sending: string;
  connected: string;
  watcherDown: string;
};

/** English; the app passes its own language's (sidebarLabels.ts). */
export const EN_LABELS: SidebarLabels = {
  ready: 'Ready to record',
  waiting: 'Waiting for WoW',
  recording: 'Recording',
  notReady: 'Not ready',
  finishing: 'Finishing the recording',
  gettingReady: 'Getting ready…',
  guildServer: 'Guild server',
  lastPull: 'Last pull',
  needsUpdate: 'needs an update',
  signedInAs: 'signed in as',
  sent: 'sent',
  queued: 'queued',
  notSent: 'not sent',
  sending: 'Sending the last pull…',
  connected: 'connected',
  watcherDown: "Can't see the combat log folder, retrying…",
};

export type Tone = 'rec' | 'good' | 'brass' | 'bad' | 'warn' | 'quiet';

export type RecorderLine = {
  tone: Tone;
  /** Busy: the REC dot breathes; other tones show the spinner. */
  pulse: boolean;
  text: string;
};

export type SignIn = AppState['cloudStatus']['signIn'];

/**
 * `connecting` comes before every retry: keep showing the last settled state
 * through it, so nothing blinks during a server outage. Null = no answer yet.
 */
export const settleSignIn = (
  held: SignIn | null,
  next: SignIn,
): SignIn | null => (next.state === 'connecting' ? held : next);

/**
 * `off` with no saved Discord name is what Sign out leaves behind: not signed
 * in. With a name still saved it was switched off on purpose.
 */
export const asSignedOut = (
  signIn: SignIn | null,
  savedName: string | undefined,
): SignIn | null =>
  signIn?.state === 'off' && !savedName?.trim()
    ? { state: 'signedOut' }
    : signIn;

/**
 * The recorder line. Only ReadyToRecord is green: while waiting for WoW the dot is grey,
 * so a raider in game can tell the recorder hasn't seen the game.
 * `error` is the recorder's own message for the two broken states.
 */
export const recorderLine = (
  status: RecStatus,
  error: string,
  labels: SidebarLabels = EN_LABELS,
): RecorderLine => {
  const reason = (fallback: string) => {
    const text = (error || '').replace(/\s+/g, ' ').trim();
    return `${labels.notReady}: ${text || fallback}`;
  };
  switch (status) {
    case RecStatus.Recording:
      return { tone: 'rec', pulse: true, text: labels.recording };
    case RecStatus.ReadyToRecord:
      return { tone: 'good', pulse: false, text: labels.ready };
    case RecStatus.WaitingForWoW:
      return { tone: 'quiet', pulse: false, text: labels.waiting };
    case RecStatus.InvalidConfig:
      return {
        tone: 'bad',
        pulse: false,
        text: reason('settings need a look'),
      };
    case RecStatus.FatalError:
      return { tone: 'bad', pulse: false, text: reason('recorder error') };
    case RecStatus.Overrunning:
      return { tone: 'warn', pulse: true, text: labels.finishing };
    case RecStatus.Reconfiguring:
    default:
      return { tone: 'quiet', pulse: true, text: labels.gettingReady };
  }
};

export type ServerLine = {
  tone: Tone;
  /** "Guild server 1.9.146", or the short sign-in label. */
  lead: string;
  /** "signed in as Name" / "needs an update"; empty when there's none. */
  trail: string;
};

/**
 * The guild server line. `variant` and `rowLabel` are `signInRow`'s reading
 * of the sign-in state (sidebarLabels.ts).
 */
export const serverLine = (input: {
  variant: 'connected' | 'active' | 'disconnected' | 'error';
  rowLabel: string;
  userName?: string;
  server: ServerCheck;
  labels?: SidebarLabels;
}): ServerLine => {
  const { variant, rowLabel, userName, server, labels = EN_LABELS } = input;
  if (variant === 'connected' || variant === 'active') {
    const lead =
      server.state === 'unknown'
        ? labels.guildServer
        : `${labels.guildServer} ${server.server}`;
    if (server.state === 'behind') {
      return { tone: 'warn', lead, trail: labels.needsUpdate };
    }
    return {
      tone: 'quiet',
      lead,
      trail: userName ? `${labels.signedInAs} ${userName}` : labels.connected,
    };
  }
  return {
    tone: variant === 'error' ? 'bad' : 'quiet',
    lead: `${labels.guildServer}: ${rowLabel}`,
    trail: '',
  };
};

export type PullLine = { tone: Tone; text: string; title: string };

/**
 * The last pull this PC sent, short. `title` carries the longer
 * sentence (the same one "Send my Logs" shows in Settings).
 */
export const pullLine = (
  u: PullUploadState | null | undefined,
  detail: string,
  labels: SidebarLabels = EN_LABELS,
): PullLine | null => {
  const lp = labels.lastPull;
  if (!u) return null;
  const at = timeOfDay(u.at);
  switch (u.state) {
    case 'waiting':
    case 'uploading':
    case 'retrying':
      return { tone: 'brass', text: labels.sending, title: detail };
    case 'queued':
      return { tone: 'warn', text: `${lp}: ${labels.queued}`, title: detail };
    case 'sent':
      if (u.full === 'failed' || u.full === 'refused') {
        // "sent 9:41" would not say what is wrong.
        return {
          tone: 'warn',
          text: `${lp}: full log not sent`,
          title: detail,
        };
      }
      return {
        tone: 'quiet',
        text: `${lp}: ${labels.sent} ${at}`,
        title: detail,
      };
    case 'notSignedIn':
      return { tone: 'warn', text: `${lp}: ${labels.notSent}`, title: detail };
    case 'failed':
      return { tone: 'bad', text: `${lp}: ${labels.notSent}`, title: detail };
    default:
      // Another raider's log, undecided, skipped: nothing to act on.
      return null;
  }
};

export type WatcherLine = { tone: Tone; text: string; title: string };

/**
 * The combat log folder can't be watched (renamed, deleted, drive dropped).
 * Shown while any watcher (retail or PTR) is down; `title` says why and
 * where, and `null` when all are fine. The app retries by itself.
 */
export const watcherLine = (
  status: CombatLoggingStatus | null | undefined,
  labels: SidebarLabels = EN_LABELS,
): WatcherLine | null => {
  const down = (
    [
      ['Retail', status?.retail?.watcherDown],
      ['PTR', status?.retailPtr?.watcherDown],
    ] as const
  ).flatMap(([name, d]) => (d ? [{ name, ...d }] : []));
  if (down.length === 0) return null;
  const clean = (text: string) => text.replace(/\s+/g, ' ').trim();
  const title = down
    .map((d) => {
      const why = clean(d.reason);
      const where = clean(d.folder);
      return `${down.length > 1 ? `${d.name}: ` : ''}${[where, why]
        .filter(Boolean)
        .join(': ')}`;
    })
    .join('\n');
  return { tone: 'warn', text: labels.watcherDown, title };
};
