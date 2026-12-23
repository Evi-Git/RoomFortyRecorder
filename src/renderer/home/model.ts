/**
 * [RoomFortyRecorder] Home ("Your week"): the pure parts. Night stats, boss
 * rows, the ranked list of problems (Home's chips and the sidebar strip) and
 * the "needs your attention" chips are worked out here from plain inputs, so
 * they are tested without React (homeModel.test.ts).
 */
import { RecStatus } from 'main/types';
import type { ErrorReport } from 'main/types';
import type { AddonProblem } from '../addon/addonStatus';
import { VideoCategory } from 'types/VideoCategory';
import { isReset } from '../resets';
import {
  asSignedOut,
  type PullLine,
  type RecorderLine,
  type ServerLine,
  type SignIn,
  type WatcherLine,
} from '../sidebarStatus';
import type { ServerCheck } from '../serverVersion';
import type { SettingsCardId, SettingsSection } from '../nav/targets';

/** The bits of a pull summary Home reads (a `PullSummary` fits). */
export type HomePull = {
  id: string;
  encounterId: number;
  encounterName: string;
  difficultyId: number;
  night: string;
  pullNumber: number;
  result: 'kill' | 'wipe';
  bossPercent: number | null;
  duration: number;
  reset?: boolean;
  createdAt: number;
};

/** How many days of pulls Home asks the server for (the "recent" bosses). */
export const RECENT_DAYS = 28;

/** The pulls to count: resets are left out unless "Show resets" is on. */
export const countedPulls = <P extends { duration?: number; reset?: boolean }>(
  pulls: P[],
  showResets: boolean,
): P[] => (showResets ? pulls : pulls.filter((p) => !isReset(p)));

/** The newest raid night (YYYY-MM-DD sorts as dates do); undefined if none. */
export const latestNight = (nights: { night: string }[]): string | undefined =>
  nights.reduce<string | undefined>(
    (best, n) => (best === undefined || n.night > best ? n.night : best),
    undefined,
  );

export const isRaidNightToday = (
  nights: { night: string }[],
  today: string,
): boolean => nights.some((n) => n.night === today);

// ---- One night ---------------------------------------------------------------

export type BossBest = {
  encounterId: number;
  encounterName: string;
  difficultyId: number;
  pulls: number;
  kills: number;
  /** Lowest boss health left over the night's wipes; null when none is known. */
  bestPercent: number | null;
  killed: boolean;
};

export type NightStats = {
  night: string;
  pulls: number;
  kills: number;
  wipes: number;
  /** In the order the bosses were first pulled that night. */
  bosses: BossBest[];
};

/** Lowest known boss % among wipes (null when there's none). */
const lowestPercent = (wipes: { bossPercent: number | null }[]) =>
  wipes.reduce<number | null>((best, p) => {
    if (typeof p.bossPercent !== 'number') return best;
    return best === null || p.bossPercent < best ? p.bossPercent : best;
  }, null);

const bossKey = (p: { encounterId: number; difficultyId: number }) =>
  `${p.encounterId}:${p.difficultyId}`;

/** Groups pulls by boss and difficulty (first appearance order). */
const groupBosses = <P extends HomePull>(pulls: P[]) => {
  const groups = new Map<string, P[]>();
  pulls.forEach((p) => {
    const list = groups.get(bossKey(p));
    if (list) list.push(p);
    else groups.set(bossKey(p), [p]);
  });
  return [...groups.values()];
};

const bossBest = (list: HomePull[]): BossBest => {
  const wipes = list.filter((p) => p.result !== 'kill');
  const kills = list.length - wipes.length;
  return {
    encounterId: list[0].encounterId,
    encounterName: list[0].encounterName,
    difficultyId: list[0].difficultyId,
    pulls: list.length,
    kills,
    bestPercent: lowestPercent(wipes),
    killed: kills > 0,
  };
};

/**
 * Pulls, kills, wipes and each boss's best pull for one night. Resets are
 * left out unless `showResets` (the same switch as the Dashboard's list).
 */
export const nightStats = (
  pulls: HomePull[],
  night: string,
  showResets: boolean,
): NightStats => {
  const mine = countedPulls(
    pulls.filter((p) => p.night === night),
    showResets,
  ).sort((a, b) => a.createdAt - b.createdAt);
  const kills = mine.filter((p) => p.result === 'kill').length;
  return {
    night,
    pulls: mine.length,
    kills,
    wipes: mine.length - kills,
    bosses: groupBosses(mine).map(bossBest),
  };
};

// ---- Bosses seen recently ----------------------------------------------------

export type BossRow = BossBest & {
  /** The newest night this boss was pulled, and its newest pull. */
  latestNight: string;
  latestPullId: string;
  latestAt: number;
};

/**
 * One row per boss and difficulty over the pulls given: kills out of pulls,
 * best %, and where its newest pull is. Most recently pulled first (ties by
 * name), at most `limit` rows.
 */
export const bossRows = (
  pulls: HomePull[],
  showResets: boolean,
  limit = 8,
): BossRow[] =>
  groupBosses(countedPulls(pulls, showResets))
    .map((list): BossRow => {
      const newest = list.reduce((a, b) => (b.createdAt > a.createdAt ? b : a));
      return {
        ...bossBest(list),
        latestNight: newest.night,
        latestPullId: newest.id,
        latestAt: newest.createdAt,
      };
    })
    .sort(
      (a, b) =>
        b.latestAt - a.latestAt ||
        a.encounterName.localeCompare(b.encounterName) ||
        b.difficultyId - a.difficultyId,
    )
    .slice(0, limit);

/** Top logs knows Heroic and Mythic only (flex Mythic 233 is Mythic). */
export const topLogsDifficulty = (id: number): 15 | 16 | undefined => {
  if (id === 16 || id === 233) return 16;
  if (id === 15) return 15;
  return undefined;
};

// ---- Header ------------------------------------------------------------------

/** "Monday, November 30" (+ " · raid night" on a raid night). */
export const dateLine = (now: Date, raidNight: boolean): string => {
  const day = now.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });
  return raidNight ? `${day} · raid night` : day;
};

/** "Your week, Name"; no name -> "Your week". */
export const homeTitle = (name?: string | null): string => {
  const who = (name ?? '').trim();
  return who ? `Your week, ${who}` : 'Your week';
};

// ---- Problems (sidebar strip and Home) ----------------------------------------

export type ChipAction =
  | { kind: 'settings'; tab: SettingsSection; section?: SettingsCardId }
  | { kind: 'updates' }
  /** The sidebar strip's details, where the fix is. */
  | { kind: 'details' };

export type AttentionChip = {
  id: string;
  tone: 'bad' | 'warn' | 'good';
  text: string;
  /** The longer line (hover), when there is one. */
  title?: string;
  /** Where the chip goes; none = nothing to do. */
  action?: ChipAction;
};

export type ProblemId =
  | 'recorder'
  | 'watcher'
  | 'signin'
  | 'uploads'
  | 'pull'
  | 'addon'
  | 'crash';

export type Problem = AttentionChip & {
  id: ProblemId;
  tone: 'bad' | 'warn';
  /** Shorter wording for the sidebar strip (else `text`). */
  short?: string;
  action: ChipAction;
};

/**
 * Where to fix a recorder that isn't ready. Log folder problems are on the
 * Game tab, storage and buffer folders on the Application tab; an OBS fatal
 * error has no fix in Settings, so the strip's details say what happened.
 */
export const recorderFix = (status: RecStatus, error: string): ChipAction => {
  if (status === RecStatus.FatalError) return { kind: 'details' };
  if (/storage|buffer/i.test(error))
    return { kind: 'settings', tab: 'application' };
  if (/log/i.test(error)) return { kind: 'settings', tab: 'game' };
  return { kind: 'settings', tab: 'application' };
};

export type ProblemInput = {
  recorder: RecorderLine;
  /** Where the recorder problem goes (see `recorderFix`). */
  recorderAction?: ChipAction;
  watcher: WatcherLine | null;
  /**
   * The last settled sign-in state (never `connecting`: see `settleSignIn`);
   * null before the first answer.
   */
  signIn: SignIn | null;
  /** The saved Discord name (`off` without one is "not signed in"). */
  savedName: string;
  /** The guild server line for that state (`serverLine`). */
  server: ServerLine;
  /** The short words for that state ("Not signed in"). */
  signInLabel: string;
  failedUploads: number;
  pull: PullLine | null;
  addon: AddonProblem | null;
  crashReports: ErrorReport[];
};

const GAME: ChipAction = { kind: 'settings', tab: 'game' };

/** Is the sign-in something the raider has to know about? */
const signInProblem = (input: ProblemInput): Problem | null => {
  const state = asSignedOut(input.signIn, input.savedName)?.state;
  if (
    state !== 'signedOut' &&
    state !== 'offline' &&
    state !== 'expired' &&
    state !== 'refused'
  ) {
    return null;
  }
  return {
    id: 'signin',
    tone: state === 'signedOut' ? 'warn' : 'bad',
    text: input.server.lead,
    short: input.signInLabel,
    action: { kind: 'settings', tab: 'pro' },
  };
};

/**
 * Everything wrong right now, worst first. The sidebar strip shows the first
 * and counts the rest; Home shows one chip each, so the two never disagree.
 */
export const problemList = (input: ProblemInput): Problem[] => {
  const { recorder, watcher, pull, failedUploads, addon, crashReports } = input;
  const problems: Problem[] = [];

  if (recorder.tone === 'bad') {
    problems.push({
      id: 'recorder',
      tone: 'bad',
      text: recorder.text,
      action: input.recorderAction ?? { kind: 'details' },
    });
  }
  if (watcher) {
    problems.push({
      id: 'watcher',
      tone: 'warn',
      text: watcher.text,
      title: watcher.title,
      action: GAME,
    });
  }
  const signIn = signInProblem(input);
  if (signIn) problems.push(signIn);
  if (failedUploads > 0) {
    problems.push({
      id: 'uploads',
      tone: 'bad',
      text: `${failedUploads} upload${failedUploads === 1 ? '' : 's'} failed`,
      action: { kind: 'details' },
    });
  }
  if (pull && (pull.tone === 'bad' || pull.tone === 'warn')) {
    problems.push({
      id: 'pull',
      tone: pull.tone,
      text: pull.text,
      title: pull.title,
      action: GAME,
    });
  }
  if (addon) {
    problems.push({
      id: 'addon',
      tone: addon.tone,
      text: addon.text,
      title: addon.title,
      action:
        addon.fix === 'wowFolder'
          ? { kind: 'settings', tab: 'game', section: 'addon' }
          : { kind: 'updates' },
    });
  }
  if (crashReports.length > 0) {
    problems.push({
      id: 'crash',
      tone: 'bad',
      text:
        crashReports.length === 1
          ? 'Crash report'
          : `${crashReports.length} crash reports`,
      title: crashReports[crashReports.length - 1].reason,
      action: { kind: 'details' },
    });
  }
  return problems;
};

// ---- Needs your attention ----------------------------------------------------

/** The app updater's state (main/AppUpdater.ts `UpdateStatus['state']`). */
export type UpdateState =
  | 'idle'
  | 'checking'
  | 'upToDate'
  | 'downloading'
  | 'ready'
  | 'error';

export type AttentionInput = ProblemInput & {
  serverCheck: ServerCheck;
  /** The updater's state; `updateReady` also counts. */
  updateState: UpdateState;
  updateReady: boolean;
  /** "1.9.178", when known. */
  appVersion?: string;
};

/**
 * The chips under the header: the problems (`problemList`), then an older
 * guild server and a waiting app update, then the good ones. Nothing to act
 * on -> one quiet "All set" (not before the sign-in has answered).
 */
export const attentionChips = (input: AttentionInput): AttentionChip[] => {
  const { server, serverCheck, updateState, appVersion } = input;
  const updateReady = input.updateReady || updateState === 'ready';
  const serverConnected = input.signIn?.state === 'connected';
  const chips: AttentionChip[] = problemList(input);

  if (serverConnected && serverCheck.state === 'behind') {
    chips.push({
      id: 'serverbehind',
      tone: 'warn',
      text: `${server.lead} ${server.trail}`.trim(),
      action: { kind: 'updates' },
    });
  }
  if (updateReady) {
    chips.push({
      id: 'update',
      tone: 'warn',
      text: 'App update ready · restart to install',
      action: { kind: 'updates' },
    });
  }

  if (chips.length === 0 && input.signIn) {
    chips.push({ id: 'allset', tone: 'good', text: 'All set' });
  }
  if (!updateReady && updateState === 'downloading') {
    chips.push({ id: 'app', tone: 'good', text: 'Downloading update' });
  } else if (!updateReady && updateState === 'upToDate') {
    chips.push({
      id: 'app',
      tone: 'good',
      text: appVersion ? `App up to date · ${appVersion}` : 'App up to date',
    });
  }
  if (serverConnected && serverCheck.state === 'current') {
    chips.push({ id: 'serverok', tone: 'good', text: server.lead });
  }
  return chips;
};

// ---- Recordings this week ----------------------------------------------------

export const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

type CountVideo = {
  videoName: string;
  category: VideoCategory;
  start?: number;
  mtime: number;
};

/**
 * Recordings from the last 7 days per category. The same recording stored on
 * disk and in the cloud counts once (as the sidebar's counts do).
 */
export const weekCounts = (
  videos: CountVideo[],
  now: number,
): Record<VideoCategory, number> => {
  const counts: Record<VideoCategory, number> = {
    [VideoCategory.Raids]: 0,
    [VideoCategory.MythicPlus]: 0,
    [VideoCategory.Clips]: 0,
    [VideoCategory.Manual]: 0,
  };
  const seen = new Set<string>();
  videos.forEach((v) => {
    if (seen.has(v.videoName)) return;
    seen.add(v.videoName);
    const at = v.start || v.mtime;
    if (at >= now - WEEK_MS && at <= now + 60 * 1000) counts[v.category] += 1;
  });
  return counts;
};
