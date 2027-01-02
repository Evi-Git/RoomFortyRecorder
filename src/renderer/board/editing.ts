// [RoomFortyRecorder] Strategy board: what the parts of the editor share.
import { isTyping } from '../plans/editor';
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

/** Keys here are text. A color or a tick box has the focus too, but no text. */
export const isWriting = (target: EventTarget | null) =>
  isTyping(target) &&
  !(
    target instanceof HTMLInputElement &&
    (target.type === 'radio' || target.type === 'checkbox')
  );
