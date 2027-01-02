// [RoomFortyRecorder] Strategy board: what the parts of the editor share.
import type { CollabOp } from '../plans/model';
import type { BoardData, BoardPeople } from './model';
import type { NewItem } from './ops';

/** What the next press on the map puts down; its place is where you press. */
export type Tool = NewItem;

export type Editing = {
  data: BoardData;
  pageId: string;
  people: BoardPeople;
  /** Save changes: one call is one step of undo. Empty ones do nothing. */
  send: (ops: CollabOp[]) => void;
  tool: Tool | null;
  /** Picking the tool in hand again puts it away. */
  setTool: (tool: Tool | null) => void;
  /** Things picked on this page. All of them are still there. */
  selected: readonly string[];
  select: (ids: readonly string[]) => void;
};
