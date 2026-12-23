/** @jest-environment jsdom */

import React from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import type { AddonSyncStatus } from '../../main/addon/types';
import { Pages, SignInState } from '../../main/types';
import type { ServerCheck } from '../../renderer/serverVersion';

type Listener = (...args: unknown[]) => void;
const listeners = new Map<string, Listener[]>();
const push = (channel: string, ...args: unknown[]) =>
  (listeners.get(channel) ?? []).forEach((fn) => fn(...args));
const invoke = jest.fn();
const sendMessage = jest.fn();

Object.defineProperty(window, 'electron', {
  value: {
    ipcRenderer: {
      invoke,
      sendMessage,
      on: (channel: string, fn: Listener) => {
        listeners.set(channel, [...(listeners.get(channel) ?? []), fn]);
        return () =>
          listeners.set(
            channel,
            (listeners.get(channel) ?? []).filter((l) => l !== fn),
          );
      },
    },
  },
});

const addonMock = {
  status: null as AddonSyncStatus | null,
  installAddons: jest.fn(),
  checkAddonUpdate: jest.fn(),
  syncNow: jest.fn(),
};
jest.mock('../../renderer/addon/useAddonSync', () => ({
  useAddonSync: () => ({ ...addonMock }),
}));
const serverMock = { check: { state: 'unknown' } as ServerCheck };
jest.mock('../../renderer/useSidebarStatus', () => ({
  ...jest.requireActual('../../renderer/useSidebarStatus'),
  useServerCheck: () => serverMock.check,
}));
const permsMock = { current: null as unknown };
jest.mock('../../renderer/usePermissions', () => ({
  usePermissions: () => permsMock.current,
}));
const mockToast = jest.fn();
jest.mock('../../renderer/components/Toast/useToast', () => ({
  toast: (...args: unknown[]) => mockToast(...args),
}));

import { GoToContext } from '../../renderer/nav/goTo';
import {
  RecorderContext,
  RecorderState,
} from '../../renderer/recorder/RecorderContext';
import { resetUpdatesSeenForTests } from '../../renderer/updates/pulse';
import { resetAppUpdateStoreForTests } from '../../renderer/updates/store';
import { resetSettledSignInForTests } from '../../renderer/useSidebarStatus';
import UpdatesPage from '../../renderer/updates/UpdatesPage';

const row = (state: string) =>
  ({
    id: 'RoomForty',
    kind: 'bundled',
    state,
  }) as AddonSyncStatus['addons'][number];

const addon = (patch: Partial<AddonSyncStatus> = {}): AddonSyncStatus =>
  ({
    state: 'synced',
    autoSync: true,
    wowRetailPath: 'C:\\WoW\\_retail_',
    installedVersion: '1.0.0',
    bundledVersion: '1.0.0',
    addonUpToDate: true,
    addons: [row('installed')],
    bundleHash: 'h',
    error: null,
    addonUpdate: {
      source: 'app',
      downloadedVersion: null,
      checking: false,
      lastCheckedAt: null,
      error: null,
      needsToolkit: null,
    },
    addonNotice: null,
    ...patch,
  }) as AddonSyncStatus;

const goTo = jest.fn();
const setConfig = jest.fn();

const page = ({
  signIn = { state: 'connected' } as SignInState,
  name = 'Fixture Raider',
} = {}) => (
  <GoToContext.Provider value={goTo}>
    <RecorderContext.Provider
      value={
        {
          appState: { cloudStatus: { signIn } },
          config: { cloudDiscordName: name },
          setConfig,
        } as unknown as RecorderState
      }
    >
      <UpdatesPage />
    </RecorderContext.Provider>
  </GoToContext.Provider>
);

const open = async (options?: Parameters<typeof page>[0]) => {
  const view = render(page(options));
  await act(async () => {});
  const card = (id: string) =>
    view.getByTestId(`updates-${id}`).textContent ?? '';
  return { view, card };
};

beforeAll(() => {
  window.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

beforeEach(() => {
  resetAppUpdateStoreForTests();
  resetUpdatesSeenForTests();
  resetSettledSignInForTests();
  listeners.clear();
  invoke.mockReset().mockResolvedValue({ state: 'idle' });
  sendMessage.mockClear();
  addonMock.status = addon();
  addonMock.installAddons.mockReset();
  addonMock.checkAddonUpdate.mockReset();
  addonMock.syncNow.mockReset().mockResolvedValue({ ok: true });
  serverMock.check = { state: 'current', server: '1.9.196' };
  permsMock.current = null;
  mockToast.mockClear();
  goTo.mockClear();
  setConfig.mockClear();
});

afterEach(cleanup);

describe('App card', () => {
  test('idle claims nothing, and offers a check', async () => {
    const { view, card } = await open();
    expect(card('app')).toContain('Updates download by themselves');
    expect(card('app')).not.toContain('latest');
    await act(async () => {
      fireEvent.click(view.getByText('Check for updates'));
    });
    expect(invoke).toHaveBeenLastCalledWith('checkForUpdates', []);
  });

  test('shows the version, progress while downloading, then restart', async () => {
    const { view, card } = await open();
    act(() => {
      push('updateVersionDisplay', 'Room Forty Toolkit v1.9.196');
      push('updateStatus', {
        state: 'downloading',
        version: '1.9.197',
        percent: 42,
      });
    });
    expect(card('app')).toContain('v1.9.196');
    expect(card('app')).toContain('Downloading v1.9.197 42%');
    expect(view.getByRole('progressbar')).toBeTruthy();
    expect(
      view.getByText('Check for updates').closest('button')?.disabled,
    ).toBe(true);

    act(() => {
      push('updateStatus', { state: 'ready', version: '1.9.197' });
      push('updateAvailable');
    });
    expect(view.queryByRole('progressbar')).toBeNull();
    expect(view.queryByText('Check for updates')).toBeNull();
    fireEvent.click(view.getByText('Restart to update to v1.9.197'));
    expect(sendMessage).toHaveBeenCalledWith('doAppUpdate', []);
  });

  test('an error says when it tries again', async () => {
    const { view, card } = await open();
    act(() =>
      push('updateStatus', {
        state: 'error',
        message: "Couldn't reach GitHub.",
        retryAt: new Date(2026, 11, 22, 21, 41).getTime(),
      }),
    );
    expect(card('app')).toContain("Couldn't reach GitHub. Retrying at 9:41");
    expect(view.getByRole('alert')).toBeTruthy();
  });

  test('up to date', async () => {
    const { card } = await open();
    act(() => push('updateStatus', { state: 'upToDate' }));
    expect(card('app')).toContain('You have the latest version.');
  });
});

describe('Addon card', () => {
  test('up to date: the version and Check now, no install button', async () => {
    const { view, card } = await open();
    expect(card('addon')).toContain('v1.0.0');
    expect(card('addon')).toContain('Up to date');
    expect(card('addon')).toContain('Not checked yet.');
    expect(
      view.queryByText(/Update to|Install addons|Repair addons/),
    ).toBeNull();
  });

  test.each([
    [
      'an update',
      {
        bundledVersion: '1.1.0',
        addonUpToDate: false,
        addons: [row('updateAvailable')],
      },
      'Update to v1.1.0',
      false,
    ],
    ['a repair', { addons: [row('modified')] }, 'Repair addons', true],
    [
      'an install',
      { installedVersion: null, addons: [row('notInstalled')] },
      'Install addons v1.0.0',
      false,
    ],
  ])('%s: one button for it', async (_name, patch, label, repair) => {
    addonMock.status = addon(patch);
    addonMock.installAddons.mockResolvedValue({
      ok: true,
      data: addon({ autoSync: false }),
    });
    const { view } = await open();
    await act(async () => {
      fireEvent.click(view.getByText(label));
    });
    expect(addonMock.installAddons).toHaveBeenCalledWith(repair);
    expect(setConfig).toHaveBeenCalled();
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({
        title: expect.stringContaining(repair ? 'Repaired' : 'Installed'),
      }),
    );
  });

  test('a failed install says so', async () => {
    addonMock.status = addon({ addons: [row('modified')] });
    addonMock.installAddons.mockResolvedValue({ ok: false, error: 'locked' });
    const { view } = await open();
    await act(async () => {
      fireEvent.click(view.getByText('Repair addons'));
    });
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Addon repair failed' }),
    );
  });

  test.each([
    [false, 'If WoW was open, type /reload.'],
    [true, 'Restart WoW to load it.'],
  ])('after an install (game restart: %s)', async (needsGameRestart, text) => {
    addonMock.status = addon({
      addonNotice: {
        from: '0.9.0',
        to: '1.0.0',
        needsGameRestart,
        at: 5,
      },
    });
    const { card } = await open();
    expect(card('addon')).toContain('Room Forty addon updated to v1.0.0');
    expect(card('addon')).toContain(text);
  });

  test('a newer addon that needs a newer app, and errors', async () => {
    addonMock.status = addon({
      state: 'error',
      error: 'Sync broke',
      addonUpdate: {
        ...addon().addonUpdate,
        error: 'Check broke',
        needsToolkit: { version: '2.0.0', minToolkit: '9.0.0' },
      },
    });
    const { view, card } = await open();
    expect(card('addon')).toContain(
      'Addon v2.0.0 needs Toolkit 9.0.0 or newer. Update the app in the App card above.',
    );
    expect(card('addon')).not.toContain('Up to date');
    expect(view.getAllByRole('alert')).toHaveLength(2);
  });

  test('a failed sync: the reason, no green pill, and Sync now', async () => {
    addonMock.status = addon({ state: 'error', error: 'Sync broke' });
    addonMock.syncNow.mockResolvedValue({ ok: false, error: 'still broke' });
    const { view, card } = await open();
    expect(card('addon')).toContain('Sync broke');
    expect(card('addon')).not.toContain('Up to date');
    await act(async () => {
      fireEvent.click(view.getByText('Sync now'));
    });
    expect(addonMock.syncNow).toHaveBeenCalledWith(true);
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Addon sync failed' }),
    );
  });

  test('no Sync now while nothing is wrong', async () => {
    const { view } = await open();
    expect(view.queryByText('Sync now')).toBeNull();
  });

  test('rows left over from before an install ask for nothing', async () => {
    addonMock.status = addon({
      bundledVersion: '1.1.0',
      installedVersion: '1.1.0',
      addons: [row('updateAvailable')],
      addonNotice: {
        from: '1.0.0',
        to: '1.1.0',
        needsGameRestart: false,
        at: 5,
      },
    });
    const { view, card } = await open();
    expect(card('addon')).toContain('Room Forty addon updated to v1.1.0');
    expect(card('addon')).not.toContain('ready to install');
    expect(card('addon')).not.toContain('Update available');
    expect(view.queryByText(/^Update (to|addons)/)).toBeNull();
  });

  test('before the first look at the folders it is only checking', async () => {
    addonMock.status = addon({
      inspected: false,
      installedVersion: null,
      bundledVersion: null,
      addons: [],
    });
    const { card } = await open();
    expect(card('addon')).toContain('Checking…');
    expect(card('addon')).not.toContain('no addon to install');
  });

  test('no WoW folder: says so, with no install button', async () => {
    addonMock.status = addon({
      state: 'noWowPath',
      wowRetailPath: '',
      installedVersion: null,
      addons: [row('notInstalled')],
    });
    const { view, card } = await open();
    expect(card('addon')).toContain('WoW folder not found');
    expect(view.queryByText(/Install addons/)).toBeNull();
  });

  test('Open Settings lands on the addon card', async () => {
    const { view } = await open();
    fireEvent.click(view.getByText('Open Settings'));
    expect(goTo).toHaveBeenCalledWith({
      page: Pages.Settings,
      target: { tab: 'game', section: 'addon' },
    });
  });

  test('Check now says when there is nothing newer', async () => {
    addonMock.checkAddonUpdate.mockResolvedValue({ ok: true, data: addon() });
    const { view } = await open();
    await act(async () => {
      fireEvent.click(view.getByText('Check now'));
    });
    expect(mockToast).toHaveBeenCalledWith({
      title: 'Room Forty addon v1.0.0 is the newest',
    });
  });
});

describe('Guild server card', () => {
  test('up to date, and who is signed in', async () => {
    const { card } = await open();
    expect(card('server')).toContain('v1.9.196');
    expect(card('server')).toContain('Up to date');
    expect(card('server')).toContain('Signed in as Fixture Raider');
  });

  test.each([
    [{ owner: true, viewAs: null }, 'Run update-server.cmd on the server PC.'],
    [{ owner: true, viewAs: 'raider' }, 'until the guild owner updates it.'],
    [null, 'until the guild owner updates it.'],
  ])('behind, for %j', async (perms, text) => {
    permsMock.current = perms;
    serverMock.check = {
      state: 'behind',
      server: '1.9.100',
      needed: '1.9.196',
    };
    const { card } = await open();
    expect(card('server')).toContain('Needs an update');
    expect(card('server')).toContain(text);
  });

  test('not reachable; a retry keeps showing it', async () => {
    const offline: SignInState = {
      state: 'offline',
      attempt: 1,
      nextRetryAt: 0,
    };
    const { view, card } = await open({ signIn: offline });
    expect(card('server')).toContain('Not reachable');
    view.rerender(page({ signIn: { state: 'connecting' } }));
    expect(card('server')).toContain('Not reachable');
  });

  test('before the first answer', async () => {
    const { card } = await open({ signIn: { state: 'connecting' } });
    expect(card('server')).toContain('Connecting…');
  });

  test.each([
    [{ state: 'signedOut' } as SignInState, 'Fixture Raider'],
    [{ state: 'off' } as SignInState, ''],
    [{ state: 'expired', reason: '' } as SignInState, 'Fixture Raider'],
  ])('not signed in (%j)', async (signIn, name) => {
    const { view, card } = await open({ signIn, name });
    expect(card('server')).toContain('Not signed in');
    expect(card('server')).not.toContain('Signed in as');
    // The Addon card has an "Open Settings" of its own.
    const buttons = view.getAllByText('Open Settings');
    fireEvent.click(buttons[buttons.length - 1]);
    expect(goTo).toHaveBeenCalledWith({
      page: Pages.Settings,
      target: { tab: 'pro' },
    });
  });

  test('switched off on purpose is one quiet row', async () => {
    const { card } = await open({ signIn: { state: 'off' } });
    expect(card('server')).toContain('switched off');
    expect(card('server')).not.toContain('Not signed in');
  });
});

describe('seen', () => {
  const noticed = (at: number) =>
    addon({
      addonNotice: {
        from: '0.9.0',
        to: '1.0.0',
        needsGameRestart: false,
        at,
      },
    });
  const seen = () => window.sessionStorage.getItem('rf-updates-seen-at');

  test('the notice on screen is marked, and a newer one too', async () => {
    addonMock.status = noticed(5);
    const { view } = await open();
    expect(seen()).toBe('5');
    addonMock.status = noticed(9);
    view.rerender(page());
    expect(seen()).toBe('9');
  });

  test('not while the window is hidden, until it shows', async () => {
    const visibility = jest
      .spyOn(document, 'visibilityState', 'get')
      .mockReturnValue('hidden');
    addonMock.status = noticed(5);
    await open();
    expect(seen()).toBeNull();
    visibility.mockReturnValue('visible');
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(seen()).toBe('5');
    visibility.mockRestore();
  });
});
