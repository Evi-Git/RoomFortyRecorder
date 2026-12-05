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
  status: 'idle' | 'loading' | 'ready' | 'failed';
  error: string | null;
  members: Member[];
  seen: SeenCharacter[];
  /** The guild's member list (null = unknown, or an older server). */
  guild: GuildListStatus | null;
  /** Ask for the lists (once); `force` loads again (the old lists stay until the new ones come). */
  load: (force?: boolean) => void;
};

/**
 * Members and seen characters. Nothing loads until `load()` is called (a
 * dialog opening). Seen characters failing doesn't fail the lists: you can
 * still type a name by hand.
 */
export const useLookups = (): Lookups => {
  const [state, setState] = React.useState<Omit<Lookups, 'load'>>({
    status: 'idle', // idle and loading look the same: the lists haven't come yet
    error: null,
    members: [],
    seen: [],
    guild: null,
  });
  const started = React.useRef(false);
  // Only the newest answer counts; a failed refresh keeps the lists we have.
  const generation = React.useRef(0);
  const run = React.useCallback(async () => {
    generation.current += 1;
    const mine = generation.current;
    const [members, seen] = await Promise.all([
      getMembers(),
      getSeenCharacters(),
    ]);
    if (mine !== generation.current) return;
    setState((old) => ({
      status:
        members.ok || seen.ok || old.status === 'ready' ? 'ready' : 'failed',
      error: members.ok
        ? null
        : old.status === 'ready'
          ? old.error
          : members.error,
      members: members.ok ? members.data.members : old.members,
      seen: seen.ok ? (seen.data.characters ?? []) : old.seen,
      guild: seen.ok ? (seen.data.guild ?? null) : old.guild,
    }));
  }, []);
  const load = React.useCallback(
    (force?: boolean) => {
      if (started.current && !force) return;
      started.current = true;
      run();
    },
    [run],
  );
  return { ...state, load };
};
