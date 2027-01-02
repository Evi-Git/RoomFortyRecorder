/** @jest-environment jsdom */

import React from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { TextDecoder, TextEncoder } from 'util';
import { configSchema } from '../../config/configSchema';

/*
 * [RoomFortyRecorder] The pieces of the quieter sidebar as the app wires them
 * together: the strip in the sidebar over App's recorder context, the update
 * arrow to the Updates page, Scene's recorder chip and Home's chips.
 */

jest.mock('../../renderer/App.css', () => ({}), { virtual: true });
jest.mock('../../renderer/theme/theme.css', () => ({}), { virtual: true });
jest.mock('../../renderer/theme/motion.css', () => ({}), { virtual: true });
// Needs the Windows-only `noobs` typings, which Linux CI doesn't install.
jest.mock('../../renderer/AudioSourceControls', () => () => null);
// Pages these tests never open, and what imports pictures or sounds, which jest
// can't load.
jest.mock('../../renderer/CategoryPage', () => () => null);
jest.mock('../../renderer/SettingsPage', () => () => null);
jest.mock('../../renderer/Meters', () => ({ LogsPage: () => null }));
jest.mock('../../renderer/toplogs/TopLogsPage', () => () => null);
jest.mock('../../renderer/PullDeskPage', () => () => null);
jest.mock('../../renderer/plans/PlansPage', () => () => null);
jest.mock('../../renderer/roster/RosterPage', () => () => null);
jest.mock('../../renderer/calendar/CalendarPage', () => () => null);
jest.mock('../../renderer/loot/LootPage', () => () => null);
jest.mock('../../renderer/board/BoardPage', () => () => null);
jest.mock('../../renderer/AdminPage', () => () => null);
jest.mock('../../renderer/LivePage', () => () => null);
jest.mock('../../renderer/InstantReplay', () => () => null);
// Its own test covers what it says; here only where it may show.
jest.mock('../../renderer/ServerVersionNotice', () => () => 'server notice');
jest.mock('../../renderer/images', () => ({}));
jest.mock('../../renderer/sounds', () => ({ playAudio: jest.fn() }));

// react-router wants it; jsdom has none.
Object.assign(global, { TextEncoder, TextDecoder });

type Listener = (...args: unknown[]) => void;
const listeners = new Map<string, Set<Listener>>();
const emit = (channel: string, ...args: unknown[]) =>
  act(() => {
    listeners.get(channel)?.forEach((l) => l(...args));
  });

/** Anything not named here never answers. */
const bridge = new Proxy(
  {
    on: (channel: string, fn: Listener) => {
      const set = listeners.get(channel) ?? new Set<Listener>();
      set.add(fn);
      listeners.set(channel, set);
      return () => set.delete(fn);
    },
    sendSync: (channel: string, args: unknown[]) =>
      channel === 'config'
        ? configSchema[args[1] as keyof typeof configSchema]?.default
        : undefined,
  } as Record<string, unknown>,
  {
    get: (target, name: string) =>
      target[name] ?? (target[name] = () => new Promise(() => {})),
  },
);
(window as unknown as { electron: unknown }).electron = {
  ipcRenderer: bridge,
};

const flush = () => act(async () => {});
const sidebar = () => document.querySelector('[data-sidebar]')!;
const strip = () => sidebar().querySelector('[data-status="strip"]');
const details = () => document.querySelector('[data-status-details]');
const button = (scope: Element, text: string) =>
  [...scope.querySelectorAll('button')].find((b) => b.textContent === text)!;
const crash = () =>
  emit('updateErrorReport', { date: new Date(0), reason: 'OBS stopped' });

describe('the app shell', () => {
  beforeAll(() => {
    Element.prototype.scrollIntoView = () => {};
    // Wide enough for the unfolded sidebar.
    window.innerWidth = 1600;
    window.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
  });

  // The first run compiles the whole app, which can take over 5 s on a busy PC.
  beforeEach(async () => {
    const App = require('../../renderer/App').default;
    render(<App />);
    await flush();
  }, 30_000);

  afterEach(() => {
    cleanup();
    window.sessionStorage.clear();
  });

  it('has the strip in the sidebar, and Dismiss clears the crash for good', async () => {
    expect(strip()).toBeNull();
    crash();
    expect(strip()!.textContent).toBe('Crash report');
    fireEvent.click(strip()!);
    const dismiss = button(details()!, 'Dismiss');
    act(() => dismiss.focus());
    fireEvent.keyDown(dismiss, { key: 'Enter' });
    fireEvent.click(dismiss);
    expect(strip()).toBeNull();
    expect(details()).toBeNull();
    // By keyboard: focus lands on a button below, not on <body>.
    expect(document.activeElement!.tagName).toBe('BUTTON');
    expect(sidebar().contains(document.activeElement)).toBe(true);
  });

  it("opens the strip's details from a Home chip", async () => {
    crash();
    const chips = document.querySelector(
      '[aria-label="Needs your attention"]',
    )!;
    expect(details()).toBeNull();
    fireEvent.click(button(chips, 'Crash report'));
    expect(details()!.textContent).toContain('OBS stopped');
    fireEvent.click(button(details()!, 'Dismiss'));
  });

  it('opens the Updates page from the arrow, without the server notice', async () => {
    expect(document.querySelector('[data-testid="updates-addon"]')).toBeNull();
    expect(document.body.textContent).toContain('server notice');
    fireEvent.click(sidebar().querySelector('[data-nav="updates"]')!);
    await flush();
    expect(
      document.querySelector('[data-testid="updates-addon"]'),
    ).not.toBeNull();
    expect(document.body.textContent).not.toContain('server notice');
  });

  it('has a Home button beside a short search box, not a Home row', async () => {
    const homes = () =>
      sidebar().querySelectorAll('[aria-label="Home"], [data-active] span');
    const home = () =>
      sidebar().querySelector<HTMLButtonElement>('button[aria-label="Home"]')!;
    const search = () =>
      sidebar().querySelector('[aria-label="Search or jump to"]')!;
    expect([...homes()].filter((e) => e.textContent === 'Home')).toEqual([]);
    expect(home().getAttribute('aria-current')).toBe('page');
    expect(search().textContent).toBe('SearchCtrl K');
    // Home comes first by keyboard, also in the icon strip.
    const before = () =>
      home().compareDocumentPosition(search()) &
      Node.DOCUMENT_POSITION_FOLLOWING;
    expect(before()).toBeTruthy();

    fireEvent.click(sidebar().querySelector('button[aria-label="Scene"]')!);
    await flush();
    expect(home().hasAttribute('aria-current')).toBe(false);
    fireEvent.click(home());
    await flush();
    expect(home().getAttribute('aria-current')).toBe('page');

    fireEvent.click(
      sidebar().querySelector('[aria-label="Fold the sidebar"]')!,
    );
    expect(before()).toBeTruthy();
    fireEvent.click(
      sidebar().querySelector('[aria-label="Show the sidebar"]')!,
    );
  });

  it('opens Home in a new tab by middle-click', async () => {
    const tabs = () => document.querySelectorAll('[role="tab"]').length;
    const before = tabs();
    fireEvent(
      sidebar().querySelector('button[aria-label="Home"]')!,
      new MouseEvent('auxclick', { bubbles: true, button: 1 }),
    );
    await flush();
    expect(tabs()).toBe(before + 1);
  });

  it('has the recorder chip on Scene', async () => {
    fireEvent.click(sidebar().querySelector('button[aria-label="Scene"]')!);
    await flush();
    expect(
      document.querySelector('[data-status="recorder-chip"]')!.textContent,
    ).toBe('Waiting for WoW');
  });
});
