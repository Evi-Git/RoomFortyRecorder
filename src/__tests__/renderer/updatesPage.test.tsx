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
import {
  resetServerUpdateForTests,
  END_MS,
  ServerUpdateStatus,
  WAIT_MS,
} from '../../renderer/updates/serverUpdate';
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
  resetServerUpdateForTests();
  window.localStorage.clear();
  listeners.clear();
  // The guild server is one from before the "Update server" button.
  invoke
    .mockReset()
    .mockImplementation(async (channel: string) =>
      channel === 'pullDesk'
        ? { ok: false, status: 404, error: 'not set up yet' }
        : { state: 'idle' },
    );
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
      push('updateVersionDisplay', 'Toolkit v1.9.196');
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

describe('Test versions', () => {
  const owner = { owner: true, viewAs: null };
  const answer = (found: unknown) => {
    const before = invoke.getMockImplementation()!;
    invoke.mockImplementation(async (channel: string, ...rest: unknown[]) =>
      channel === 'findTestVersion' ? found : before(channel, ...rest),
    );
  };
  const asked = (channel: string) =>
    invoke.mock.calls.filter(([c]) => c === channel).length;

  test('only the owner sees the switch, and not while viewing as a rank', async () => {
    window.localStorage.setItem('rf-updates-test-versions', '1');
    for (const perms of [
      null,
      { owner: false, viewAs: null },
      { owner: true, viewAs: 'raider' },
    ]) {
      permsMock.current = perms;
      const { view, card } = await open();
      expect(card('app')).not.toContain('test version');
      view.unmount();
    }
    expect(asked('findTestVersion')).toBe(0);
  });

  test('off until switched on; then offers one, downloads on a click only', async () => {
    permsMock.current = owner;
    answer({ ok: true, version: '1.9.204' });
    const { view, card } = await open();
    const toggle = view.getByLabelText('Offer me test versions');
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(asked('findTestVersion')).toBe(0);

    await act(async () => {
      fireEvent.click(toggle);
    });
    expect(card('app')).toContain('Test version v1.9.204');
    expect(asked('downloadTestVersion')).toBe(0);

    await act(async () => {
      fireEvent.click(view.getByText('Download'));
    });
    expect(asked('downloadTestVersion')).toBe(1);

    act(() =>
      push('updateStatus', {
        state: 'downloading',
        version: '1.9.204',
        percent: 3,
      }),
    );
    expect(view.queryByText('Download')).toBeNull();
    act(() => push('updateStatus', { state: 'ready', version: '1.9.204' }));
    expect(view.getByText('Restart to update to v1.9.204')).toBeTruthy();
  });

  test('remembers the switch; none newer, and GitHub not answering', async () => {
    permsMock.current = owner;
    window.localStorage.setItem('rf-updates-test-versions', '1');
    answer({ ok: true, version: null });
    const { view, card } = await open();
    expect(card('app')).toContain('There is no newer test version.');
    expect(view.queryByText('Download')).toBeNull();

    answer({ ok: false });
    await act(async () => {
      fireEvent.click(view.getByText('Check for updates'));
    });
    expect(card('app')).toContain("Couldn't look for test versions.");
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

  test('a newer addon than the app carries: its own version, no update', async () => {
    addonMock.status = addon({ installedVersion: '1.2.0' });
    const { view, card } = await open();
    expect(card('addon')).toContain('v1.2.0');
    expect(card('addon')).toContain("Newer than the Toolkit's (1.0.0).");
    expect(card('addon')).not.toContain('Update available');
    expect(view.queryByText(/Update to|Install addons/)).toBeNull();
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

  test('an install whose sounds failed is no success', async () => {
    addonMock.status = addon({ addons: [row('modified')] });
    addonMock.installAddons.mockResolvedValue({
      ok: true,
      data: addon({
        addons: [
          row('installed'),
          { ...row('updateAvailable'), id: 'RoomForty_Sounds' },
        ],
      }),
    });
    const { view } = await open();
    await act(async () => {
      fireEvent.click(view.getByText('Repair addons'));
    });
    expect(mockToast).toHaveBeenCalledTimes(1);
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Some of the addon's sounds weren't installed",
        variant: 'destructive',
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
    expect(card('addon')).toContain('Toolkit addon updated to v1.0.0');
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
    expect(card('addon')).toContain('Toolkit addon updated to v1.1.0');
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
      title: 'Toolkit addon v1.0.0 is the newest',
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

describe('Update server button', () => {
  const T0 = Date.parse('2026-12-22T20:00:00Z');
  // The guild server, as the app sees it through the main process.
  const guild = {
    up: true,
    /** On /health; null when it wasn't installed by the updater. */
    version: '1.9.197' as string | null,
    status: null as ServerUpdateStatus | null,
    /** Set: what it answers instead of `status`. */
    trouble: null as { status?: number; error: string } | null,
    start: null as unknown,
  };
  const down = () => {
    guild.up = false;
  };
  const back = (version: string | null) => {
    guild.up = true;
    guild.version = version;
  };
  const RUNNING = { startedAt: T0, to: 'v1.9.198' };
  const status = (
    patch: Partial<ServerUpdateStatus> = {},
  ): ServerUpdateStatus => ({
    now: T0,
    current: 'v1.9.197',
    target: 'v1.9.198',
    task: 'ready',
    running: null,
    result: null,
    work: { live: [], uploads: [], analyses: [] },
    ...patch,
  });
  const resultOf = (
    patch: Partial<NonNullable<ServerUpdateStatus['result']>> = {},
  ) => ({
    ok: true,
    from: 'v1.9.197',
    to: 'v1.9.198',
    reason: '',
    finishedAt: T0 + 40000,
    ...patch,
  });
  const asked = (action: string) =>
    invoke.mock.calls.filter(([, args]) => args?.[0]?.action === action);
  const pass = (ms: number) =>
    act(async () => {
      await jest.advanceTimersByTimeAsync(ms);
      await jest.advanceTimersByTimeAsync(0); // answers to the last poll
    });
  const button = (view: { queryByRole: (r: string, o: object) => unknown }) =>
    view.queryByRole('button', {
      name: /^Update server to/,
    }) as HTMLButtonElement | null;
  const press = async (view: ReturnType<typeof render>) => {
    await act(async () => {
      fireEvent.click(button(view)!);
    });
    await act(async () => {
      fireEvent.click(view.getByRole('button', { name: 'Update server' }));
    });
  };

  beforeEach(() => {
    jest.useFakeTimers({ now: T0 });
    permsMock.current = { owner: true, viewAs: null };
    serverMock.check = {
      state: 'behind',
      server: '1.9.197',
      needed: '1.9.198',
    };
    back('1.9.197');
    guild.trouble = null;
    guild.status = status();
    guild.start = {
      ok: true,
      data: {
        now: T0,
        running: { startedAt: T0, from: 'v1.9.197', to: 'v1.9.198' },
      },
    };
    invoke.mockImplementation(async (channel: string, args: unknown[]) => {
      const { action } = (args?.[0] ?? {}) as { action?: string };
      if (channel !== 'pullDesk') return { state: 'idle' };
      if (action === 'serverHealth')
        return { ok: true, data: { server: guild.up ? guild.version : null } };
      if (action === 'serverUpdateStart') {
        // From here on the server says that it is running.
        if ((guild.start as { ok: boolean }).ok && guild.status) {
          guild.status = { ...guild.status, running: RUNNING };
        }
        return guild.start;
      }
      if (action !== 'serverUpdateStatus') return { ok: false, error: '' };
      if (!guild.up) return { ok: false, error: 'connect ECONNREFUSED' };
      if (guild.trouble) return { ok: false, ...guild.trouble };
      return guild.status
        ? { ok: true, data: guild.status }
        : { ok: false, status: 404, error: 'not set up yet' };
    });
  });
  afterEach(() => jest.useRealTimers());

  test.each([
    ['a raider', { owner: false, viewAs: null }],
    ['the owner in view-as', { owner: true, viewAs: 'raider' }],
    ['someone not known yet', null],
  ])('%s sees no button and asks for nothing', async (_name, perms) => {
    permsMock.current = perms;
    const { view, card } = await open();
    expect(button(view)).toBeNull();
    expect(card('server')).toContain('until the guild owner updates it.');
    expect(asked('serverUpdateStatus')).toHaveLength(0);
  });

  test('the button names the release', async () => {
    const { view, card } = await open();
    expect(button(view)?.textContent).toBe('Update server to v1.9.198');
    expect(card('server')).toContain('1.9.198 changed the server.');
    expect(card('server')).toContain('Needs an update');
    expect(card('server')).not.toContain('update-server.cmd');
  });

  test('a release that left the server alone is offered quietly', async () => {
    serverMock.check = { state: 'current', server: '1.9.197' };
    const { view, card } = await open();
    expect(card('server')).toContain('v1.9.198 is out.');
    expect(card('server')).toContain('Update available');
    expect(button(view)).not.toBeNull();
  });

  test('nothing newer: no button', async () => {
    serverMock.check = { state: 'current', server: '1.9.197' };
    guild.status = status({ target: null });
    const { view, card } = await open();
    expect(card('server')).toContain('Ready for this version of the app.');
    expect(card('server')).not.toContain('update-server.cmd');
    expect(button(view)).toBeNull();
  });

  test('an older server keeps the instruction', async () => {
    guild.status = null;
    const { view, card } = await open();
    expect(card('server')).toContain('Run update-server.cmd on the server PC.');
    expect(button(view)).toBeNull();
  });

  test.each([
    ['missing', 'That also adds an update button here.'],
    ['denied', 'Run update-server.cmd on the server PC.'],
    ['unknown', 'Run update-server.cmd on the server PC.'],
    ['unsupported', 'Run update-server.cmd on the server PC.'],
  ] as const)('task %s: the instruction instead', async (task, text) => {
    guild.status = status({ task });
    const { view, card } = await open();
    expect(card('server')).toContain('Run update-server.cmd on the server PC.');
    expect(card('server')).toContain(text);
    expect(button(view)).toBeNull();
  });

  test('up to date without the task: how to get the button', async () => {
    serverMock.check = { state: 'current', server: '1.9.198' };
    guild.status = status({ target: null, task: 'missing' });
    const { card } = await open();
    expect(card('server')).toContain('Up to date');
    expect(card('server')).toContain(
      'Run update-server.cmd on the server PC once more to get an update button here.',
    );
  });

  test('the dialog names who is busy at that moment; Cancel does nothing', async () => {
    const { view, card } = await open();
    guild.status = status({
      work: {
        live: ['Fixture-Aldra', 'Fixture-Bram'],
        uploads: ['Fixture Raider (2)'],
        analyses: ["Belo'ren pull 12"],
      },
    });
    await act(async () => {
      fireEvent.click(button(view)!);
    });
    const dialog = view.getByRole('dialog').textContent;
    expect(dialog).toContain('Update the server to v1.9.198?');
    expect(dialog).toContain('Everyone is disconnected for about a minute.');
    expect(dialog).toContain('Streaming live: Fixture-Aldra, Fixture-Bram');
    expect(dialog).toContain('Uploading: Fixture Raider (2)');
    expect(dialog).toContain("Being analysed: Belo'ren pull 12");
    await act(async () => {
      fireEvent.click(view.getByRole('button', { name: 'Cancel' }));
    });
    expect(view.queryByRole('dialog')).toBeNull();
    expect(asked('serverUpdateStart')).toHaveLength(0);
    expect(button(view)).not.toBeNull();
    expect(card('server')).not.toContain('Starting');
  });

  test('the dialog with nobody busy, a long list, and no word on streams', async () => {
    const { view } = await open();
    const look = async (work: ServerUpdateStatus['work']) => {
      guild.status = status({ work });
      await act(async () => {
        fireEvent.click(button(view)!);
      });
      const text = view.getByRole('dialog').textContent;
      const box = view.queryByTestId('server-work');
      await act(async () => {
        fireEvent.click(view.getByRole('button', { name: 'Cancel' }));
      });
      return { text, box };
    };
    expect(
      (await look({ live: [], uploads: [], analyses: [] })).box,
    ).toBeNull();
    const long = await look({
      live: 'abcdefgh'.split(''),
      uploads: [],
      analyses: [],
    });
    expect(long.text).toContain('Streaming live: a, b, c, d, e, f and 2 more');
    const blind = await look({ live: null, uploads: [], analyses: [] });
    expect(blind.text).toContain("Couldn't check who is streaming live.");
  });

  test('the server stops answering before the dialog: says so', async () => {
    const { view } = await open();
    down();
    await act(async () => {
      fireEvent.click(button(view)!);
    });
    expect(view.queryByRole('dialog')).toBeNull();
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Couldn't ask the guild server" }),
    );
  });

  test('starting, restarting (signed out of everything), updated', async () => {
    const { view, card } = await open();
    await press(view);
    expect(asked('serverUpdateStart')).toEqual([
      ['pullDesk', [{ action: 'serverUpdateStart' }]],
    ]);
    expect(card('server')).toContain('Starting…');
    expect(button(view)).toBeNull();
    await pass(3000);
    expect(card('server')).toContain('Starting…');

    // Down: the app is offline and doesn't know who is asking.
    down();
    permsMock.current = null;
    view.rerender(
      page({ signIn: { state: 'offline', attempt: 1, nextRetryAt: 0 } }),
    );
    await pass(3000);
    expect(card('server')).toContain('The server is restarting…');
    expect(card('server')).not.toContain('Not reachable');

    // Up again, but the updater hasn't said how it went yet.
    back('1.9.198');
    guild.status = status({ target: null, current: 'v1.9.198' });
    await pass(3000);
    expect(card('server')).toContain('The server is restarting…');

    guild.status = status({ target: null, result: resultOf() });
    await pass(3000);
    permsMock.current = { owner: true, viewAs: null };
    view.rerender(page());
    await pass(0);
    expect(card('server')).toContain('Updated to v1.9.198.');
    expect(card('server')).toContain('Up to date');
    expect(button(view)).toBeNull();
    expect(window.localStorage.getItem('rf-server-update-run')).toBeNull();

    const polls = asked('serverHealth').length;
    await pass(60000);
    expect(asked('serverHealth')).toHaveLength(polls);
  });

  test('rolled back: the reason, and another try', async () => {
    const { view, card } = await open();
    await press(view);
    down();
    await pass(3000);
    back('1.9.197');
    guild.status = status({
      result: resultOf({
        ok: false,
        reason: 'v1.9.198 did not start properly, so the old version is back.',
      }),
    });
    await pass(3000);
    expect(view.getByRole('alert').textContent).toBe(
      'The update failed. v1.9.198 did not start properly, so the old version is back.',
    );
    expect(card('server')).toContain('Update failed');
    expect(button(view)).not.toBeNull();
  });

  test('a result from before the press is not its answer', async () => {
    const { view, card } = await open();
    await press(view);
    guild.status = status({ result: resultOf({ finishedAt: T0 - 1 }) });
    await pass(6000);
    expect(card('server')).toContain('Starting…');
  });

  test('nothing published yet: says so without calling it a failure', async () => {
    const { view, card } = await open();
    await press(view);
    const reason = 'v1.9.197 is the latest published release.';
    guild.status = status({ result: resultOf({ to: 'v1.9.197', reason }) });
    await pass(3000);
    expect(card('server')).toContain(reason);
    expect(view.queryByRole('alert')).toBeNull();
    expect(button(view)).not.toBeNull();
  });

  test('refused: the reason', async () => {
    guild.start = {
      ok: false,
      status: 500,
      error: "Windows couldn't start the update.",
    };
    const { view } = await open();
    await press(view);
    expect(view.getByRole('alert').textContent).toBe(
      "The update failed. Windows couldn't start the update.",
    );
    await pass(10000);
    expect(asked('serverHealth')).toHaveLength(0);
  });

  test('no word for 3 minutes: check on Parsec, but keep looking', async () => {
    const { view, card } = await open();
    await press(view);
    down();
    await pass(WAIT_MS - 6000);
    expect(card('server')).toContain('The server is restarting…');
    await pass(12000);
    expect(card('server')).toContain('No word about the update for 3 minutes.');
    // Slowly: twice a minute.
    const polls = asked('serverHealth').length;
    await pass(5 * 60000);
    const more = asked('serverHealth').length - polls;
    expect(more).toBeGreaterThanOrEqual(9);
    expect(more).toBeLessThanOrEqual(11);

    // Windows was slow, but it came back.
    back('1.9.197');
    guild.status = status({
      result: resultOf({
        ok: false,
        reason: 'v1.9.198 did not start properly, so the old version is back.',
        finishedAt: T0 + 8 * 60000,
      }),
    });
    await pass(30000);
    expect(card('server')).not.toContain('No word about the update');
    expect(view.getByRole('alert').textContent).toContain(
      'so the old version is back.',
    );
    expect(button(view)).not.toBeNull();
  });

  test.each([
    ['still down', false],
    ['back without a word', true],
  ])('no word for 15 minutes, %s: says so for good', async (_name, isBack) => {
    const { view, card } = await open();
    await press(view);
    if (!isBack) {
      down();
      view.rerender(
        page({ signIn: { state: 'offline', attempt: 1, nextRetryAt: 0 } }),
      );
    }
    await pass(END_MS - 60000);
    expect(card('server')).toContain('No word about the update for 3 minutes.');
    expect(button(view)).toBeNull();
    // The server gives up on it at the same time.
    guild.status = status();
    await pass(2 * 60000);
    expect(card('server')).toContain(
      'The last update never said how it went. Check on the server with Parsec.',
    );
    expect(card('server')).not.toContain('No word about the update');
    expect(button(view) !== null).toBe(isBack);
    expect(window.localStorage.getItem('rf-server-update-run')).toBeNull();
    const polls = asked('serverHealth').length;
    await pass(10 * 60000);
    expect(asked('serverHealth')).toHaveLength(polls);
  });

  test('one failed question changes nothing, and is asked again', async () => {
    const { view, card } = await open();
    guild.trouble = { status: 502, error: 'The guild server said no (502).' };
    // The page is opened again, as after a tab switch.
    view.rerender(
      page({ signIn: { state: 'offline', attempt: 1, nextRetryAt: 0 } }),
    );
    view.rerender(page());
    await pass(0);
    expect(asked('serverUpdateStatus').length).toBeGreaterThan(1);
    expect(button(view)).not.toBeNull();
    expect(card('server')).not.toContain('update-server.cmd');

    guild.trouble = null;
    guild.status = status({ target: 'v1.9.199' });
    await pass(5000);
    expect(button(view)?.textContent).toBe('Update server to v1.9.199');
  });

  test('a first question that fails: no wrong instruction, then the button', async () => {
    guild.trouble = { error: 'timeout of 20000ms exceeded' };
    const { view, card } = await open();
    expect(card('server')).not.toContain('update-server.cmd');
    expect(button(view)).toBeNull();
    await pass(5000);
    guild.trouble = null;
    await pass(10000);
    expect(button(view)).not.toBeNull();
    const calls = asked('serverUpdateStatus').length;
    await pass(5 * 60000);
    expect(asked('serverUpdateStatus')).toHaveLength(calls);
  });

  test.each([
    ['no answer', { ok: false, error: 'socket hang up' }],
    ['Caddy answers for it', { ok: false, status: 502, error: '502' }],
  ])('the press gets %s while the server goes down', async (_name, start) => {
    const { view, card } = await open();
    guild.start = start;
    down();
    await act(async () => {
      fireEvent.click(button(view)!);
    });
    expect(view.queryByRole('dialog')).toBeNull();

    // Up for the dialog, gone right after the press.
    back('1.9.197');
    await act(async () => {
      fireEvent.click(button(view)!);
    });
    down();
    await act(async () => {
      fireEvent.click(view.getByRole('button', { name: 'Update server' }));
    });
    expect(card('server')).toContain('Starting…');
    expect(view.queryByRole('alert')).toBeNull();
    await pass(3000);
    expect(card('server')).toContain('The server is restarting…');

    back('1.9.198');
    guild.status = status({ target: null, result: resultOf() });
    await pass(3000);
    expect(card('server')).toContain('Updated to v1.9.198.');
  });

  test('a press that never arrived ends as soon as the server says so', async () => {
    const { view, card } = await open();
    guild.start = { ok: false, error: 'connect ECONNREFUSED' };
    await press(view);
    expect(card('server')).toContain('Starting…');
    await pass(3000);
    expect(view.getByRole('alert').textContent).toContain(
      "The update failed. Couldn't reach the guild server.",
    );
    expect(button(view)).not.toBeNull();
  });

  test("the updater's word on a press beats an error the app saw first", async () => {
    guild.start = { ok: false, status: 500, error: 'Something odd.' };
    const { view, card } = await open();
    await press(view);
    expect(view.getByRole('alert').textContent).toContain('Something odd.');

    // An older result is not about this press.
    const again = async (patch: Partial<ServerUpdateStatus>) => {
      guild.status = status(patch);
      view.rerender(
        page({ signIn: { state: 'offline', attempt: 1, nextRetryAt: 0 } }),
      );
      view.rerender(page());
      await pass(0);
    };
    await again({ result: resultOf({ finishedAt: T0 - 60000, ok: false }) });
    expect(view.getByRole('alert').textContent).toContain('Something odd.');
    await again({ target: null, result: resultOf() });
    expect(view.queryByRole('alert')).toBeNull();
    expect(card('server')).toContain('Updated to v1.9.198.');
  });

  test('a server without a version: followed, and its failure is shown', async () => {
    serverMock.check = { state: 'unknown' };
    back(null);
    guild.status = status({ current: null });
    const { view, card } = await open();
    expect(card('server')).toContain('v1.9.198 is out.');
    await press(view);
    await pass(3000);
    expect(card('server')).toContain('Starting…');
    guild.status = status({
      current: null,
      result: resultOf({ ok: false, from: null, reason: 'Nope.' }),
    });
    await pass(3000);
    expect(view.getByRole('alert').textContent).toBe(
      'The update failed. Nope.',
    );

    // Also in an app that didn't see it.
    cleanup();
    resetServerUpdateForTests();
    const { view: second } = await open();
    expect(second.getByRole('alert').textContent).toBe(
      'The update failed. Nope.',
    );
  });

  test('a failed update is shown even when the server calls itself the new version', async () => {
    // The rollback couldn't put SERVER_VERSION back.
    serverMock.check = { state: 'current', server: '1.9.198' };
    back('1.9.198');
    const failed = resultOf({ ok: false, reason: 'Nope.' });
    guild.status = status({
      current: 'v1.9.198',
      target: null,
      result: failed,
    });
    const { view, card } = await open();
    expect(card('server')).toContain('Update failed');
    expect(card('server')).not.toContain('Up to date');
    expect(view.getByRole('alert').textContent).toBe(
      'The update failed. Nope.',
    );

    // An older failure says nothing about the version that runs now.
    cleanup();
    resetServerUpdateForTests();
    guild.status = status({
      current: 'v1.9.198',
      target: null,
      result: { ...failed, to: 'v1.9.197' },
    });
    const second = await open();
    expect(second.card('server')).toContain('Up to date');
  });

  test('the new version after 3 minutes without a result counts as updated', async () => {
    const { view, card } = await open();
    await press(view);
    back('1.9.198');
    guild.status = status({
      target: null,
      running: { startedAt: T0, to: 'v1.9.198' },
    });
    await pass(WAIT_MS + 6000);
    expect(card('server')).toContain('Updated to v1.9.198.');
  });

  test('opened 5 minutes into one that never ended: no button to a refusal', async () => {
    guild.status = status({
      now: T0 + 5 * 60000,
      running: { startedAt: T0, to: 'v1.9.198' },
    });
    const { view, card } = await open();
    expect(card('server')).toContain('Check on the server with Parsec.');
    expect(button(view)).toBeNull();
    // 15 minutes in, the server lets it be tried again.
    await pass(9 * 60000);
    expect(button(view)).toBeNull();
    guild.status = status();
    await pass(2 * 60000);
    expect(button(view)).not.toBeNull();
  });

  test('the app closed midway and opened while the server is down', async () => {
    const first = await open();
    await press(first.view);
    cleanup();
    resetServerUpdateForTests();

    jest.setSystemTime(T0 + 20000);
    down();
    permsMock.current = null;
    const { view, card } = await open({ signIn: { state: 'connecting' } });
    expect(card('server')).toContain('The server is restarting…');

    back('1.9.198');
    guild.status = status({ target: null, result: resultOf() });
    await pass(3000);
    permsMock.current = { owner: true, viewAs: null };
    view.rerender(page());
    await pass(0);
    expect(card('server')).toContain('Updated to v1.9.198.');
    expect(asked('serverUpdateStart')).toHaveLength(1);
  });

  test('opened much later: the result, or nothing left to follow', async () => {
    const run = {
      at: T0 - 10 * 60000,
      startedAt: T0 - 10 * 60000,
      to: 'v1.9.198',
    };
    window.localStorage.setItem('rf-server-update-run', JSON.stringify(run));
    guild.status = status({
      result: resultOf({ ok: false, reason: 'Nope.', finishedAt: T0 - 60000 }),
    });
    const { view } = await open();
    await pass(0);
    expect(view.getByRole('alert').textContent).toBe(
      'The update failed. Nope.',
    );

    cleanup();
    resetServerUpdateForTests();
    run.at = T0 - 2 * 60 * 60000;
    window.localStorage.setItem('rf-server-update-run', JSON.stringify(run));
    guild.status = status();
    const second = await open();
    expect(button(second.view)).not.toBeNull();
    expect(window.localStorage.getItem('rf-server-update-run')).toBeNull();
  });

  test('started from another PC: followed here too', async () => {
    guild.status = status({
      now: T0 + 5000,
      running: { startedAt: T0 - 5000, to: 'v1.9.198' },
    });
    const { view, card } = await open();
    expect(card('server')).toContain('Starting…');
    expect(button(view)).toBeNull();
    guild.status = status({ target: null, result: resultOf() });
    await pass(3000);
    expect(card('server')).toContain('Updated to v1.9.198.');
  });

  test('a failure this app did not see, only for the same release', async () => {
    guild.status = status({ result: resultOf({ ok: false, reason: 'Nope.' }) });
    const { view } = await open();
    expect(view.getByRole('alert').textContent).toBe(
      'The update failed. Nope.',
    );
    cleanup();
    resetServerUpdateForTests();
    guild.status = status({
      target: 'v1.9.199',
      result: resultOf({ ok: false, reason: 'Nope.' }),
    });
    const second = await open();
    expect(second.view.queryByRole('alert')).toBeNull();
    expect(button(second.view)).not.toBeNull();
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
