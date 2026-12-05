// [RoomFortyRecorder] Roster, Raid team: the two lists the dialogs pick from
// (wave 3): guild members (with the characters they linked) and characters
// seen in our pulls. Loaded when a dialog first opens, once.
import React from 'react';
import type { Answer } from '../api';
import { getSeenCharacters } from '../api';
import type { GuildListStatus, SeenCharacter } from '../model';
import type { Member } from './seen';

const ipc = window.electron.ipcRenderer;

type MembersAnswer = Answer<{
  members: {
    discordId: string;
    userName?: string;
    characters?: { name: string; realm?: string }[];
  }[];
}>;

export const getMembers = async (): Promise<Answer<{ members: Member[] }>> => {
  try {
    const answer = (await ipc.invoke('pullDesk', [
      { action: 'members' },
    ])) as MembersAnswer;
    if (!answer.ok) return answer;
    return {
      ok: true,
      data: {
        members: (answer.data.members ?? []).map((m) => ({
          discordId: m.discordId,
          userName: m.userName ?? '',
          characters: (m.characters ?? []).map((c) => ({
            name: c.name,
            realm: c.realm ?? '',
          })),
        })),
      },
    };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
};

export type Lookups = {
  /** The member list (what most dialogs wait on). */
  status: 'idle' | 'loading' | 'ready' | 'failed';
  error: string | null;
  members: Member[];
  seen: SeenCharacter[];
  /** A seen-characters answer (good or not) has come at least once. */
  seenAnswered: boolean;
  /** The guild's member list (null = unknown, or an older server). */
  guild: GuildListStatus | null;
  /**
   * Ask for the lists (once); `force` loads again (the old lists stay until
   * the new ones come). Also loads again when the last answer failed or the
   * guild's list wasn't there yet.
   */
  load: (force?: boolean) => void;
};

type SeenAnswer = Awaited<ReturnType<typeof getSeenCharacters>>;

/** The server is still fetching the guild's list, or the last fetch failed. */
const guildUnsettled = (g: GuildListStatus | null | undefined) =>
  g?.state === 'pending' || g?.state === 'error' || g?.state === 'stale';

/** Ask once more this long after a `pending` guild list. */
const GUILD_FOLLOW_UP_MS = 4000;

/**
 * Members and seen characters. Nothing loads until `load()` is called (a
 * dialog opening). Each list is used as soon as it comes (the seen list can
 * wait a few seconds on Blizzard). Seen characters failing doesn't fail the
 * lists: you can still type a name by hand.
 */
export const useLookups = (): Lookups => {
  const [state, setState] = React.useState<Omit<Lookups, 'load'>>({
    status: 'idle', // idle and loading look the same: the lists haven't come yet
    error: null,
    members: [],
    seen: [],
    seenAnswered: false,
    guild: null,
  });
  const started = React.useRef(false);
  // The last load failed somewhere or the guild's list wasn't ready: the next open asks again.
  const retry = React.useRef(false);
  // Only the newest answer counts; a failed refresh keeps the lists we have.
  const generation = React.useRef(0);
  const run = React.useCallback(() => {
    generation.current += 1;
    const mine = generation.current;
    let members: Awaited<ReturnType<typeof getMembers>> | null = null;
    let seen: SeenAnswer | null = null;
    let seenFailed = false;
    const apply = () => {
      if (mine !== generation.current) return;
      retry.current =
        (members !== null && !members.ok) ||
        seenFailed ||
        (seen?.ok === true && guildUnsettled(seen.data.guild));
      setState((old) => {
        const ready =
          old.status === 'ready' ||
          (members?.ok ?? false) ||
          (members !== null && (seen?.ok ?? false));
        let status = old.status;
        if (ready) status = 'ready';
        else if (members !== null && seen !== null) status = 'failed';
        let { error } = old;
        if (members?.ok) error = null;
        else if (members && old.status !== 'ready') error = members.error;
        return {
          status,
          error,
          members: members?.ok ? members.data.members : old.members,
          seen: seen?.ok ? (seen.data.characters ?? []) : old.seen,
          seenAnswered: old.seenAnswered || seen !== null,
          guild: seen?.ok ? (seen.data.guild ?? null) : old.guild,
        };
      });
    };
    getMembers().then((a) => {
      members = a;
      apply();
    });
    getSeenCharacters().then((a) => {
      seen = a;
      seenFailed = !a.ok;
      apply();
      // The server answered before Blizzard did: ask once more shortly.
      if (a.ok && a.data.guild?.state === 'pending') {
        setTimeout(() => {
          if (mine !== generation.current) return;
          getSeenCharacters().then((b) => {
            if (!b.ok) return; // keep the first answer
            seen = b;
            apply();
          });
        }, GUILD_FOLLOW_UP_MS);
      }
    });
  }, []);
  const load = React.useCallback(
    (force?: boolean) => {
      if (started.current && !force && !retry.current) return;
      started.current = true;
      retry.current = false;
      run();
    },
    [run],
  );
  return { ...state, load };
};
