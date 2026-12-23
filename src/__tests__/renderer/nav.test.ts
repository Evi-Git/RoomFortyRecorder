/** @jest-environment jsdom */

import React from 'react';
import { act, renderHook } from '@testing-library/react';
import { Pages } from '../../main/types';
import { VideoCategory } from '../../types/VideoCategory';

const setConfigValue = jest.fn();
jest.mock('../../renderer/useSettings', () => ({
  setConfigValue: (...args: unknown[]) => setConfigValue(...args),
}));
jest.mock('../../renderer/usePermissions', () => ({
  allows: (p: { can: Record<string, boolean> } | null, key: string) =>
    !p || p.can[key] !== false,
}));

import { makeGoTo } from '../../renderer/nav/goTo';
import {
  canSee,
  DESTINATIONS,
  destinationIdOf,
  GROUPS,
  visibleDestinations,
} from '../../renderer/nav/destinations';
import {
  resetPageTargetsForTests,
  setPageTarget,
  takePageTarget,
  usePageTarget,
} from '../../renderer/nav/targets';
import { TabContext } from '../../renderer/tabs/tabs';
import { takeLogsTarget } from '../../renderer/logs/openTarget';

const perms = (can: Record<string, boolean>, owner = false) => ({
  owner,
  viewAs: null,
  roles: [],
  can,
});

describe('destinations', () => {
  test('ids are unique and every group is known', () => {
    const ids = DESTINATIONS.map((d) => d.id);
    expect(new Set(ids).size).toBe(ids.length);
    const groups = new Set(['home', 'setup', ...GROUPS.map((g) => g.id)]);
    DESTINATIONS.forEach((d) => expect(groups.has(d.group)).toBe(true));
  });

  test('every page has a destination (so Ctrl+K can reach it)', () => {
    const pages = DESTINATIONS.flatMap((d) =>
      'page' in d.to ? [d.to.page] : [],
    );
    Object.values(Pages)
      .filter((v): v is Pages => typeof v === 'number' && v !== Pages.None)
      .forEach((page) => expect(pages).toContain(page));
    Object.values(VideoCategory).forEach((category) =>
      expect(
        DESTINATIONS.some(
          (d) => 'category' in d.to && d.to.category === category,
        ),
      ).toBe(true),
    );
  });

  test('permissions hide what the person cannot open', () => {
    const raider = perms({ analysisView: false, liveWatch: true });
    const ids = visibleDestinations(raider).map((d) => d.id);
    expect(ids).not.toContain('dashboard');
    expect(ids).not.toContain('admin');
    expect(ids).toContain('live');
    expect(ids).toContain('home');
    const owner = DESTINATIONS.find((d) => d.id === 'admin')!;
    expect(canSee(owner, perms({}, true))).toBe(true);
    // Unknown permissions (not signed in yet): pages show, owner-only don't.
    expect(canSee(owner, null)).toBe(false);
    expect(canSee(DESTINATIONS.find((d) => d.id === 'logs')!, null)).toBe(true);
  });

  test('Updates is a setup destination for everyone, after Admin', () => {
    const setup = DESTINATIONS.filter((d) => d.group === 'setup');
    expect(setup.map((d) => d.id).slice(-2)).toEqual(['admin', 'updates']);
    expect(canSee(setup[setup.length - 1], perms({}))).toBe(true);
    expect(destinationIdOf(Pages.Updates, VideoCategory.Raids)).toBe('updates');
  });

  test('destinationIdOf maps a tab to its destination', () => {
    expect(destinationIdOf(Pages.Home, VideoCategory.Raids)).toBe('home');
    expect(destinationIdOf(Pages.None, VideoCategory.Clips)).toBe('clips');
    expect(destinationIdOf(Pages.PullDesk, VideoCategory.Raids)).toBe(
      'dashboard',
    );
  });
});

const deps = (page = Pages.Home, otherTabs: Pages[] = []) => {
  const state: Record<string, unknown> = { page };
  const tabs = {
    tabs: [
      { id: 'a', nav: { page } },
      ...otherTabs.map((p, i) => ({ id: `o${i}`, nav: { page: p } })),
    ],
    activeId: 'a',
    openTab: jest.fn(),
    activate: jest.fn(),
  };
  const replay = jest.fn();
  return {
    state,
    tabs,
    replay,
    goTo: makeGoTo({
      tabs: tabs as never,
      page,
      setAppState: ((update: (s: unknown) => unknown) =>
        Object.assign(state, update(state))) as never,
      persistentProgressRef: { current: 12 },
      setInstantReplayState: replay as never,
    }),
  };
};

describe('goTo', () => {
  beforeEach(() => {
    setConfigValue.mockClear();
    resetPageTargetsForTests();
  });

  test('a page navigates the active tab', () => {
    const d = deps();
    d.goTo({ page: Pages.PullDesk });
    expect(d.state.page).toBe(Pages.PullDesk);
    expect(d.tabs.openTab).not.toHaveBeenCalled();
  });

  test('newTab opens a tab instead', () => {
    const d = deps();
    d.goTo({ page: Pages.Logs }, { newTab: true });
    expect(d.tabs.openTab).toHaveBeenCalledWith({ page: Pages.Logs });
    expect(d.state.page).toBe(Pages.Home);
  });

  test('a singleton page focuses its existing tab', () => {
    const d = deps(Pages.Home, [Pages.Settings]);
    d.goTo({ page: Pages.Settings });
    expect(d.tabs.activate).toHaveBeenCalledWith('o0');
    expect(d.state.page).toBe(Pages.Home);
  });

  test('a category shows the recordings and is remembered', () => {
    const d = deps();
    d.goTo({ category: VideoCategory.Clips });
    expect(d.state.page).toBe(Pages.None);
    expect(d.state.category).toBe(VideoCategory.Clips);
    expect(setConfigValue).toHaveBeenCalledWith(
      'selectedCategory',
      expect.any(Number),
    );
  });

  test('instant replay opens the current buffer', () => {
    const d = deps();
    d.goTo({ page: Pages.InstantReplay });
    expect(d.replay).toHaveBeenCalled();
  });

  test('a target is stored for the page', () => {
    const d = deps();
    d.goTo({ page: Pages.Settings, target: { tab: 'game' } });
    expect(takePageTarget(Pages.Settings)).toEqual({ tab: 'game' });
    expect(takePageTarget(Pages.Settings)).toBeNull();
  });

  test('a Logs target opens a new Logs tab', () => {
    const d = deps();
    d.goTo({ page: Pages.Logs, target: { night: '2026-10-21', pullId: 'p' } });
    expect(d.tabs.openTab).toHaveBeenCalledWith({ page: Pages.Logs });
    expect(takeLogsTarget()).toEqual({ night: '2026-10-21', pullId: 'p' });
  });
});

describe('page targets', () => {
  beforeEach(() => resetPageTargetsForTests());

  test('only the named page takes a target', () => {
    setPageTarget(Pages.TopLogs, { encounterId: 3133 });
    expect(takePageTarget(Pages.PullDesk)).toBeNull();
    expect(takePageTarget(Pages.TopLogs)).toEqual({ encounterId: 3133 });
  });

  test('an old target is dropped', () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(1000);
    setPageTarget(Pages.TopLogs, { encounterId: 1 });
    now.mockReturnValue(7000);
    expect(takePageTarget(Pages.TopLogs)).toBeNull();
    now.mockRestore();
  });

  const wrapper = (active: boolean) => {
    const Wrapper = ({ children }: { children: React.ReactNode }) =>
      React.createElement(
        TabContext.Provider,
        { value: { id: 't', active } },
        children,
      );
    return Wrapper;
  };

  test('a showing page applies a target set while it is open', () => {
    const apply = jest.fn();
    renderHook(() => usePageTarget(Pages.PullDesk, apply), {
      wrapper: wrapper(true),
    });
    act(() => setPageTarget(Pages.PullDesk, { night: '2026-11-30' }));
    expect(apply).toHaveBeenCalledWith({ night: '2026-11-30' });
    expect(apply).toHaveBeenCalledTimes(1);
  });

  test('a hidden tab leaves the target for the showing one', () => {
    const apply = jest.fn();
    renderHook(() => usePageTarget(Pages.PullDesk, apply), {
      wrapper: wrapper(false),
    });
    act(() => setPageTarget(Pages.PullDesk, { night: '2026-11-30' }));
    expect(apply).not.toHaveBeenCalled();
    expect(takePageTarget(Pages.PullDesk)).toEqual({ night: '2026-11-30' });
  });
});

describe('roster destinations', () => {
  it('the sidebar entry keeps the saved tab; the palette can open each tab', () => {
    const sidebar = DESTINATIONS.find((d) => d.id === 'roster');
    expect(sidebar?.to).toEqual({ page: Pages.Roster });
    const tabs = ['roster-team', 'roster-setups', 'roster-report'].map((id) =>
      DESTINATIONS.find((d) => d.id === id),
    );
    expect(tabs.map((d) => d?.paletteOnly)).toEqual([true, true, true]);
    expect(
      tabs.map((d) => (d?.to as { target?: { tab: string } }).target?.tab),
    ).toEqual(['team', 'setups', 'report']);
  });
});
