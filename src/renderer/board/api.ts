// [RoomFortyRecorder] The strategy board's calls to the guild server
// (docs/StrategyBoard.md, PullDesk.ts actions). The guides themselves are
// shared documents (plans/api.ts, type 'boards').
import { call } from '../plans/api';
import type { BoardPeople } from './model';

export type BoardListEntry = {
  id: string;
  encounterId: number;
  difficultyId: number;
  shown?: boolean;
  /** How many pages it has. */
  pages?: number;
  updatedAt?: number | null;
  /** The server can't read it (officers only). */
  broken?: boolean;
};

/** The season's bosses, in raid order. */
export type BoardBoss = { encounterId: number; name: string };

export const listBoards = () =>
  call<{ guides: BoardListEntry[]; bosses: BoardBoss[] }>({
    action: 'boardsList',
  });

export const listPeople = () =>
  call<{ people: BoardPeople }>({ action: 'boardPeople' });

/** A map picture as a data: URL. */
export const getPicture = (name: string) =>
  call<string>({ action: 'boardPic', name });

/** `base64`: the image file itself. */
export const uploadPicture = (base64: string) =>
  call<{ pic: string }>({ action: 'boardPicUpload', data: base64 });
