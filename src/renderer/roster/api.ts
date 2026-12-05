// [RoomFortyRecorder] The roster's calls to the guild server (wave 3), through
// the main process (PullDesk.ts actions). Every call answers `{ ok, data }` or
// `{ ok: false, error, status? }` and never throws. The team and setups are
// shared documents: see useRoster.ts.
import type { Answer } from '../plans/api';
import type { GuildListStatus, RosterReport, SeenCharacter } from './model';

export type { Answer };

const ipc = window.electron.ipcRenderer;

const call = async <T>(
  request: Record<string, unknown>,
): Promise<Answer<T>> => {
  try {
    return (await ipc.invoke('pullDesk', [request])) as Answer<T>;
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
};

/** The team report: every roster character's gear, M+ and raid week. */
export const getRosterReport = () =>
  call<RosterReport>({ action: 'rosterReport' });

/**
 * Ask the server to fetch fresh armory and Raider.io data (officers). With
 * `keys` (characterKeys) only those characters, else the whole roster.
 * 429 = too soon (the answer's error says when).
 */
export const refreshRoster = (keys?: string[]) =>
  call<{ queued: number; running?: boolean; nextRefreshAt: number | null }>({
    action: 'rosterRefresh',
    keys,
  });

/**
 * Characters seen in the guild's pulls lately, linked ones never seen, then
 * the guild's other members (`guild` is missing from older servers).
 */
export const getSeenCharacters = () =>
  call<{ characters: SeenCharacter[]; guild?: GuildListStatus | null }>({
    action: 'rosterCharacters',
  });
