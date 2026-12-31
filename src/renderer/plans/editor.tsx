// [RoomFortyRecorder] What every planner view shares (wave 2b): the plan doc,
// its boss timeline, who may change what, the selection and the clipboard.
// PlansPage.tsx provides it; views read it with `usePlanEditor()`.
import React from 'react';
import type { PlanCd, PlanData, Timeline } from './model';
import type { CdSettings } from './look';
import { canEditCd, PlanGrants } from './model';
import type { PlanDoc } from './usePlanDoc';
import type { TimelinePull } from './api';
import type { SpellCategory } from './spells';

export type PlanView =
  | 'timeline'
  | 'grid'
  | 'mine'
  | 'personal'
  | 'versions'
  | 'auras';

export type TimelineState = {
  status: 'loading' | 'ready' | 'none' | 'failed';
  timeline: Timeline | null;
  /** The pull it came from. */
  pull: TimelinePull | null;
  /** Pulls that could serve, newest first (for "Change pull"). */
  pulls: TimelinePull[];
  /** 'none' / 'failed': the server's words. */
  error: string | null;
};

/**
 * Copied cooldowns: each keeps its row, spell and settings; `dt` is its time
 * after the earliest copied one. Pasting puts the earliest at the paste time
 * (and, pasting onto another raider's row, moves them all to that row).
 */
export type Clipboard = {
  items: {
    row: string;
    spellId: number;
    dt: number;
    settings: CdSettings;
  }[];
};

export type PlanEditor = {
  encounterId: number;
  difficultyId: number;
  /** 'YYYY-MM-DD', the raid week. */
  week: string;
  docId: string;
  bossName: string;
  doc: PlanDoc;
  /**
   * doc.plan as laid on the current timeline (layout.ts `onTimeline`):
   * phase-timed cooldowns and notes have their placed `t`. Edits and undo
   * work against doc.plan, which holds the stored times.
   */
  plan: PlanData;
  timeline: TimelineState;
  /** Lay the plan on another pull's timeline (officers); null = newest kill. */
  pickTimelinePull: (pullId: string | null) => void;
  /** Fetch the boss timeline again (Try again after a failure). */
  reloadTimeline: () => void;
  grants: PlanGrants;
  /** characterKey()s of my linked characters. */
  myKeys: ReadonlySet<string>;
  /** Couldn't ask who I am: an empty `myKeys` says nothing (useRosterMe). */
  meFailed: boolean;
  /** Not answered yet: an empty `myKeys` says nothing either. */
  meLoading: boolean;
  reloadMe: () => void;
  /** canEditCd with this person's grants (cd null = a new one). */
  mayEditCd: (
    cd: Pick<PlanCd, 'row'> | null,
    targetRowId?: string | null,
  ) => boolean;
  /** The guild server knows the look fields (style, color, items...). False: don't offer them. */
  lookSupported: boolean;
  /** Rows, notes, abilities, the timeline pull: officers. */
  mayEditAll: boolean;
  /** Cooldown and note ids selected (`isNoteId` tells them apart). */
  selection: ReadonlySet<string>;
  setSelection: (ids: Iterable<string>) => void;
  clipboard: Clipboard | null;
  setClipboard: (clip: Clipboard | null) => void;
  /** Spell categories hidden by the filter chips (never changes the note). */
  hiddenCategories: ReadonlySet<SpellCategory>;
  setHiddenCategories: (cats: Iterable<SpellCategory>) => void;
  /** Open another view (e.g. My assignments -> Timeline at a cast). */
  setView: (view: PlanView) => void;
  /**
   * This page's tab is the one showing. Plans tabs stay mounted while hidden:
   * window key listeners must do nothing unless `active`.
   */
  active: boolean;
};

const PlanEditorContext = React.createContext<PlanEditor | null>(null);

export const PlanEditorProvider = PlanEditorContext.Provider;

export const usePlanEditor = (): PlanEditor => {
  const editor = React.useContext(PlanEditorContext);
  if (!editor) throw new Error('usePlanEditor outside PlansPage');
  return editor;
};

/** Build `mayEditCd` for grants and my characters. */
export const makeMayEditCd =
  (grants: PlanGrants, myKeys: ReadonlySet<string>, plan: PlanData) =>
  (cd: Pick<PlanCd, 'row'> | null, targetRowId: string | null = null) =>
    canEditCd(grants, myKeys, plan.rows, cd, targetRowId);

/** Typing in a field: page shortcuts stay out of the way. */
export const isTyping = (target: EventTarget | null) => {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    el.isContentEditable === true
  );
};

/** A modal dialog (RosterDialog, CommandPalette, etc.) is open above the page. */
export const hasModalDialog = () =>
  Boolean(
    document.querySelector(
      '[aria-modal="true"], [role="dialog"][data-state="open"]',
    ),
  );
