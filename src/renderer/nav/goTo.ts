/**
 * [RoomFortyRecorder] One way to go somewhere in the app. The sidebar, Home
 * and the Ctrl+K palette all call `goTo()`, so they open pages the same way:
 *
 * - `newTab` (Ctrl/Cmd-click, middle-click, Ctrl+Enter) opens a new tab.
 * - Pages with one tab at most (SINGLETON_PAGES) focus that tab if another
 *   tab has it.
 * - Otherwise the active tab navigates.
 * - A recordings category is remembered in the config (as the sidebar did).
 * - Instant replay opens the current replay buffer.
 *
 * A `target` (open Settings at a section, Top logs at a boss, …) is stored
 * before navigating; the page takes it when its tab is showing
 * (`usePageTarget` in ./targets).
 */
import React, { Dispatch, RefObject, SetStateAction, useContext } from 'react';
import { AppState, InstantReplayState, Pages } from 'main/types';
import { VideoCategory } from 'types/VideoCategory';
import { SINGLETON_PAGES, TabsApi } from '../tabs/tabs';
import { getCategoryIndex } from '../rendererutils';
import { setConfigValue } from '../useSettings';
import { setPageTarget, TargetFor, TargetPage } from './targets';
import { LogsTarget, setLogsTarget } from '../logs/openTarget';

export type GoToTarget =
  | { [P in TargetPage]: { page: P; target: TargetFor<P> } }[TargetPage]
  | { page: Pages.Logs; target: LogsTarget };

export type Where =
  | { page: Pages; target?: undefined }
  | GoToTarget
  | { category: VideoCategory };

export type GoToOptions = {
  /** Open in a new tab (Ctrl/Cmd-click, middle-click, Ctrl+Enter). */
  newTab?: boolean;
};

export type GoTo = (to: Where, options?: GoToOptions) => void;

type Deps = {
  tabs: TabsApi;
  /** The active tab's page and setter. */
  page: Pages;
  setAppState: Dispatch<SetStateAction<AppState>>;
  persistentProgressRef: RefObject<number>;
  setInstantReplayState: Dispatch<SetStateAction<InstantReplayState>>;
};

const goToCategory = (deps: Deps, category: VideoCategory, newTab: boolean) => {
  const { tabs, setAppState, persistentProgressRef } = deps;
  setConfigValue('selectedCategory', getCategoryIndex(category));

  if (newTab) {
    tabs.openTab({ page: Pages.None, category });
    return;
  }

  persistentProgressRef.current = 0;
  setAppState((prev) => ({
    ...prev,
    videoFilterTags: [],
    page: Pages.None,
    category,
    selectedVideos: [],
    multiPlayerMode: false,
    playing: false,
  }));
};

const goToPage = (deps: Deps, page: Pages, newTab: boolean) => {
  const { tabs, setAppState, persistentProgressRef, setInstantReplayState } =
    deps;

  if (page === Pages.InstantReplay && (newTab || deps.page !== page)) {
    setInstantReplayState((prev) => ({ ...prev, open: prev.current }));
  }

  if (newTab) {
    tabs.openTab({ page });
    return;
  }

  // Settings, Scene, Instant replay, Watch live and Admin have one tab at
  // most: go to it if another tab has it.
  const elsewhere = tabs.tabs.find(
    (t) => t.nav.page === page && t.id !== tabs.activeId,
  );
  if (elsewhere && SINGLETON_PAGES.has(page)) {
    tabs.activate(elsewhere.id);
    return;
  }

  persistentProgressRef.current = 0;
  setAppState((prev) => ({ ...prev, page }));
};

/** Builds `goTo` for the active tab. Pure apart from the deps it calls. */
export const makeGoTo =
  (deps: Deps): GoTo =>
  (to, options = {}) => {
    const newTab = Boolean(options.newTab);
    if ('category' in to) {
      goToCategory(deps, to.category, newTab);
      return;
    }
    if (to.target !== undefined) {
      if (to.page === Pages.Logs) {
        // The Logs page takes its target on mount (logs/openTarget.ts), so
        // a pull always opens in a new Logs tab, as "Open in Logs" does.
        setLogsTarget(to.target as LogsTarget);
        deps.tabs.openTab({ page: Pages.Logs });
        return;
      }
      setPageTarget(to.page as TargetPage, to.target as never);
    }
    goToPage(deps, to.page, newTab);
  };

export const GoToContext = React.createContext<GoTo>(() => {});

/** `goTo` for the active tab (see the top of this file). */
export const useGoTo = () => useContext(GoToContext);
