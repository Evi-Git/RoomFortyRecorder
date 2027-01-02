/**
 * [RoomFortyRecorder] Page targets: "open Settings at the Game section",
 * "open Top logs at Kith'ix", "open the Dashboard at last night".
 *
 * `goTo({ page, target })` stores the target, then shows the page. The page
 * calls `usePageTarget(page, apply)`: when its tab is showing and a target
 * for that page is waiting, the target is taken (once) and `apply` runs.
 * This works whether the page was already open (a mounted Dashboard tab) or
 * is mounting now. A target older than a few seconds is dropped, so a page
 * opened much later doesn't jump.
 *
 * The Logs page keeps its own target (logs/openTarget.ts): a pull always
 * opens in a new Logs tab.
 */
import { useContext, useEffect, useRef, useSyncExternalStore } from 'react';
import { Pages } from 'main/types';
import { TabContext } from '../tabs/tabs';

export type SettingsSection = 'application' | 'game' | 'pro';

/** A card inside a Settings tab that a link can land on. */
export type SettingsCardId = 'addon';

/** What each page can be asked to show. */
export type PageTargets = {
  [Pages.Settings]: { tab: SettingsSection; section?: SettingsCardId };
  /** Top logs at a boss (and difficulty: 16 Mythic, 15 Heroic). */
  [Pages.TopLogs]: { encounterId: number; difficultyId?: 15 | 16 };
  /** The Dashboard at a raid night (`YYYY-MM-DD`), optionally one pull. */
  [Pages.PullDesk]: { night: string; pullId?: string };
  /** A cooldown plan: boss, difficulty, raid week ('YYYY-MM-DD'), a view. */
  [Pages.Plans]: {
    encounterId?: number;
    difficultyId?: number;
    week?: string;
    view?: 'timeline' | 'grid' | 'mine' | 'versions' | 'auras';
  };
  /** A strategy guide: boss and difficulty, a page, "My jobs" on. */
  [Pages.Board]: {
    encounterId: number;
    difficultyId: number;
    pageId?: string;
    mine?: boolean;
  };
  /** The Roster page at a tab; Setups at a difficulty and raid week. */
  [Pages.Roster]: {
    tab: 'team' | 'setups' | 'report';
    difficultyId?: number;
    week?: string;
  };
  /** The Calendar page at a tab; the calendar at a raid night (its id). */
  [Pages.Calendar]: {
    tab: 'calendar' | 'attendance' | 'schedule';
    nightId?: string;
  };
  /** The Loot page at a tab. */
  [Pages.Loot]: {
    tab: 'mine' | 'team' | 'ledger' | 'settings';
  };
};

export type TargetPage = keyof PageTargets;
export type TargetFor<P extends TargetPage> = PageTargets[P];

const MAX_AGE_MS = 5000;

let pending: { page: TargetPage; target: unknown; at: number } | null = null;
let version = 0;
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const getVersion = () => version;

export const setPageTarget = <P extends TargetPage>(
  page: P,
  target: TargetFor<P>,
) => {
  pending = { page, target, at: Date.now() };
  version += 1;
  listeners.forEach((listener) => listener());
};

/** The waiting target for `page`, if fresh; clears it. */
export const takePageTarget = <P extends TargetPage>(
  page: P,
): TargetFor<P> | null => {
  const p = pending;
  if (!p || p.page !== page) return null;
  pending = null;
  if (Date.now() - p.at > MAX_AGE_MS) return null;
  return p.target as TargetFor<P>;
};

/**
 * Runs `apply` with a target for `page` when one is waiting and this
 * component's tab is showing. Call it from the page's top component.
 */
export const usePageTarget = <P extends TargetPage>(
  page: P,
  apply: (target: TargetFor<P>) => void,
) => {
  const { active } = useContext(TabContext);
  const seen = useSyncExternalStore(subscribe, getVersion);
  const applyRef = useRef(apply);
  useEffect(() => {
    applyRef.current = apply;
  });
  useEffect(() => {
    if (!active) return;
    const target = takePageTarget(page);
    if (target) applyRef.current(target);
  }, [active, seen, page]);
};

/** Tests only. */
export const resetPageTargetsForTests = () => {
  pending = null;
  version = 0;
};
