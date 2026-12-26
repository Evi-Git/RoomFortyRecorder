// [RoomFortyRecorder] Cooldown plans, Timeline view: what its parts share.
import React from 'react';
import type { Timeline } from '../model';
import type { BossCast, TimeWindow } from './geometry';

export type RowMode = 'default' | 'condensed' | 'assigned';

export type TlContext = {
  timeline: Timeline;
  win: TimeWindow;
  mode: RowMode;
  /** Pixels per second at this zoom (0 until measured). */
  pxPerSec: number;
  bossCasts: BossCast[];
  /** The cooldown whose settings panel is open. */
  panelCd: string | null;
  canEdit: boolean;
  onlyRow: string | null;
  setOnlyRow: (rowId: string | null) => void;
  /** Seconds at a pointer x over the time column. */
  timeAt: (clientX: number) => number;
  chipPointerDown: (e: React.PointerEvent, cdId: string) => void;
  chipClick: (e: React.MouseEvent, cdId: string) => void;
  chipDoubleClick: (e: React.MouseEvent, cdId: string) => void;
  chipContext: (e: React.MouseEvent, cdId: string) => void;
  rowPointerDown: (e: React.PointerEvent, rowId: string) => void;
  /** Place `spellId` there; `itemId` when the lane is an item's. */
  rowClick: (
    e: React.MouseEvent,
    rowId: string,
    spellId: number,
    itemId?: number,
  ) => void;
};

const Ctx = React.createContext<TlContext | null>(null);
export const TlProvider = Ctx.Provider;
export const useTl = () => {
  const v = React.useContext(Ctx);
  if (!v) throw new Error('useTl outside TimelineView');
  return v;
};
