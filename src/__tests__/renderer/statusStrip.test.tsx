/** @jest-environment jsdom */

import React from 'react';
import { act, fireEvent, render } from '@testing-library/react';
import { configSchema } from '../../config/configSchema';
import { MicStatus, Pages, RecStatus, SaveStatus } from '../../main/types';
import type { AddonSyncStatus } from '../../main/addon/types';
import type { AppState } from '../../main/types';
import { TooltipProvider } from '../../renderer/components/Tooltip/Tooltip';
import type { SignIn } from '../../renderer/sidebarStatus';

/*
 * [RoomFortyRecorder] The sidebar strip, the update arrow and what they share
 * with Home: hidden when all is well, the worst problem with "+N", a sign-in
 * that survives the details closing, and an arrow that never restarts the app.
 */

type Listener = (...args: unknown[]) => void;
const listeners = new Map<string, Set<Listener>>();
const emit = (channel: string, ...args: unknown[]) =>
  act(() => {
    listeners.get(channel)?.forEach((l) => l(...args));
  });

let failures: unknown[] = [];
let finishSignIn: (result: unknown) => void = () => {};
const sendMessage = jest.fn();
const signInWithDiscord = jest.fn(
  () => new Promise((resolve) => (finishSignIn = resolve)),
);
const cancelDiscordSignIn = jest.fn();
const forceStopRecording = jest.fn();
const reconfigureCloud = jest.fn();
const invoke = jest.fn((channel: string, args?: unknown[]) => {
  void args;
  if (channel === 'uploadFailureAction') return Promise.resolve(failures);
  // Never answered: these tests push what they need.
  return new Promise(() => {});
});

(window as unknown as { electron: unknown }).electron = {
  ipcRenderer: {
    on: (channel: string, fn: Listener) => {
      const set = listeners.get(channel) ?? new Set<Listener>();
      set.add(fn);
      listeners.set(channel, set);
      return () => set.delete(fn);
    },
    invoke,
    sendMessage,
    signInWithDiscord,
    cancelDiscordSignIn,
    reconfigureCloud,
    forceStopRecording,
  },
};

// The modules read the bridge when they load, so they come after it.
const StatusStrip =
  require('../../renderer/containers/ApplicationStatusCard/StatusStrip')
    .default as typeof import('../../renderer/containers/ApplicationStatusCard/StatusStrip').default;
const UpdateNotifier =
  require('../../renderer/containers/UpdateNotifier/UpdateNotifier')
    .default as typeof import('../../renderer/containers/UpdateNotifier/UpdateNotifier').default;
const { RecorderContext } =
  require('../../renderer/recorder/RecorderContext') as typeof import('../../renderer/recorder/RecorderContext');
const { GoToContext } =
  require('../../renderer/nav/goTo') as typeof import('../../renderer/nav/goTo');
const statusDetails =
  require('../../renderer/nav/statusDetails') as typeof import('../../renderer/nav/statusDetails');
const { resetSettledSignInForTests } =
  require('../../renderer/useSidebarStatus') as typeof import('../../renderer/useSidebarStatus');
const { resetAppUpdateStoreForTests } =
  require('../../renderer/updates/store') as typeof import('../../renderer/updates/store');
const { resetAddonSyncForTests } =
  require('../../renderer/addon/useAddonSync') as typeof import('../../renderer/addon/useAddonSync');
const { TabsContext } =
  require('../../renderer/tabs/tabs') as typeof import('../../renderer/tabs/tabs');

type Recorder = React.ContextType<typeof RecorderContext>;

const goTo = jest.fn();
const dismissErrorReports = jest.fn();

const recorderState = (
  signIn: SignIn,
  patch: Partial<NonNullable<Recorder>> = {},
  savedName = 'Puzzlebox',
): NonNullable<Recorder> => ({
  recorderStatus: RecStatus.WaitingForWoW,
  error: '',
  activityStatus: null,
  savingStatus: SaveStatus.NotSaving,
  micStatus: MicStatus.NONE,
  errorReports: [],
  combatLoggingStatus: {
    retail: { advanced: true, latestLogAgeMs: -1 },
    retailPtr: { advanced: true, latestLogAgeMs: -1 },
  },
  config: {
    ...Object.fromEntries(
      Object.entries(configSchema).map(([k, v]) => [k, v.default]),
    ),
    cloudDiscordName: savedName,
  } as unknown as NonNullable<Recorder>['config'],
  setConfig: jest.fn(),
  appState: {
    language: 'English',
    cloudStatus: { signIn, migrated: false },
  } as unknown as AppState,
  setPreviewEnabled: jest.fn(),
  dismissErrorReports,
  ...patch,
});

const tree = (value: NonNullable<Recorder>, compact = false) => (
  <TooltipProvider>
    <GoToContext.Provider value={goTo}>
      <RecorderContext.Provider value={value}>
        <StatusStrip compact={compact} />
      </RecorderContext.Provider>
    </GoToContext.Provider>
  </TooltipProvider>
);

const strip = () => document.querySelector('[data-status="strip"]');
const dot = () => document.querySelector('[data-status="strip-dot"]');
const details = () => document.querySelector('[data-status-details]');
const flush = () => act(async () => {});

const inDetails = (text: string) =>
  [...details()!.querySelectorAll('button')].find(
    (b) => b.textContent === text,
  )!;
/** A key on whatever has focus, with what a browser then does to a button. */
const press = (key: ' ' | 'Enter') => {
  const el = document.activeElement as HTMLElement;
  fireEvent.keyDown(el, { key });
  if (el.tagName === 'BUTTON') fireEvent.click(el);
};
const later = () => act(() => new Promise((r) => setTimeout(r, 5)));
const upload = (id: string) => ({
  id,
  name: `Pull ${id}`,
  message: 'No space',
  at: 0,
});

const connected: SignIn = { state: 'connected' };
const signedOut: SignIn = { state: 'signedOut' };

beforeEach(() => {
  failures = [];
  statusDetails.closeStatusDetails();
  resetSettledSignInForTests();
  resetAppUpdateStoreForTests();
  resetAddonSyncForTests();
  jest.clearAllMocks();
});

describe('status strip', () => {
  it('is not there when all is well, folded or not', async () => {
    const view = render(tree(recorderState(connected)));
    await flush();
    expect(strip()).toBeNull();
    view.rerender(tree(recorderState(connected), true));
    expect(dot()).toBeNull();
  });

  it('shows the worst problem and counts the rest', async () => {
    failures = [{ id: '1', name: 'Alpha', message: 'No space', at: 0 }];
    const value = recorderState(signedOut, {
      errorReports: [{ date: new Date(0), reason: 'OBS stopped' }],
    });
    const view = render(tree(value));
    await flush();
    expect(strip()!.textContent).toBe('Not signed in+2');
    expect(strip()!.getAttribute('data-state')).toBe('warn');

    view.rerender(tree(value, true));
    expect(dot()!.getAttribute('data-state')).toBe('warn');
    expect(dot()!.getAttribute('aria-label')).toBe('Status: Not signed in +2');
  });

  it('lists every problem in the details, each with its action', async () => {
    failures = [{ id: '1', name: 'Alpha', message: 'No space', at: 0 }];
    render(
      tree(
        recorderState(signedOut, {
          errorReports: [{ date: new Date(0), reason: 'OBS stopped' }],
        }),
      ),
    );
    await flush();
    expect(details()).toBeNull();
    fireEvent.click(strip()!);
    const problems = [...details()!.querySelectorAll('[data-problem]')];
    expect(problems.map((p) => p.getAttribute('data-problem'))).toEqual([
      'signin',
      'uploads',
      'crash',
    ]);
    expect(details()!.textContent).toContain('Try again');
    const dismiss = [...problems[2].querySelectorAll('button')].find(
      (b) => b.textContent === 'Dismiss',
    )!;
    fireEvent.click(dismiss);
    expect(dismissErrorReports).toHaveBeenCalled();
  });

  it('keeps "Waiting for Discord" when the details close', async () => {
    render(tree(recorderState(signedOut)));
    await flush();
    const button = (text: string) =>
      [...details()!.querySelectorAll('button')].find(
        (b) => b.textContent === text,
      );
    fireEvent.click(strip()!);
    fireEvent.click(button('Sign in')!);
    expect(signInWithDiscord).toHaveBeenCalledTimes(1);

    fireEvent.click(strip()!);
    expect(details()).toBeNull();
    fireEvent.click(strip()!);
    expect(button('Waiting for Discord…')!.hasAttribute('disabled')).toBe(true);
    fireEvent.click(button('Cancel')!);
    expect(cancelDiscordSignIn).toHaveBeenCalled();
    await act(async () => finishSignIn({ ok: false, reason: 'cancelled' }));
    expect(button('Sign in')).toBeDefined();
  });

  it('shows "Not signed in" for off with no saved name, not with one', async () => {
    const view = render(tree(recorderState({ state: 'off' })));
    await flush();
    expect(strip()).toBeNull();
    view.rerender(tree(recorderState({ state: 'off' }, {}, '')));
    expect(strip()!.textContent).toBe('Not signed in');
  });

  it('shows nothing while connecting at launch', async () => {
    render(tree(recorderState({ state: 'connecting' })));
    await flush();
    expect(strip()).toBeNull();
  });

  it('does not blink while an offline sign-in retries', async () => {
    const offline: SignIn = { state: 'offline', attempt: 1, nextRetryAt: 0 };
    const view = render(tree(recorderState(offline)));
    await flush();
    const before = strip()!.textContent;
    view.rerender(tree(recorderState({ state: 'connecting' })));
    expect(strip()!.textContent).toBe(before);
    view.rerender(tree(recorderState(offline)));
    expect(strip()!.textContent).toBe(before);
    view.rerender(tree(recorderState(connected)));
    expect(strip()).toBeNull();
  });

  it('stays while recording, with the timer, mic and worst problem', async () => {
    const recording = {
      recorderStatus: RecStatus.Recording,
      activityStatus: { start: Date.now() - 74_000 } as never,
      micStatus: MicStatus.MUTED,
    };
    const view = render(tree(recorderState(connected, recording)));
    await flush();
    await act(() => new Promise((r) => setTimeout(r, 5)));
    expect(strip()!.getAttribute('data-state')).toBe('rec');
    expect(strip()!.textContent).toBe('Recording01:14');
    expect(strip()!.querySelector('[aria-label="Muted"]')).not.toBeNull();
    fireEvent.click(strip()!);
    expect(details()!.textContent).toContain('Force Stop');
    fireEvent.click(strip()!);

    view.rerender(tree(recorderState(signedOut, recording)));
    expect(strip()!.textContent).toBe('01:14Not signed in');
    expect(strip()!.getAttribute('data-state')).toBe('rec');
  });

  it('opens from openStatusDetails and closes when nothing is left', async () => {
    const value = recorderState(connected);
    const bad = recorderState(connected, {
      recorderStatus: RecStatus.FatalError,
      error: 'OBS crashed',
    });
    const view = render(tree(bad));
    await flush();
    act(() => statusDetails.openStatusDetails());
    expect(details()!.textContent).toContain('OBS crashed');
    expect(bad.setPreviewEnabled).toHaveBeenCalled();

    view.rerender(tree(value));
    expect(details()).toBeNull();
    expect(statusDetails.isStatusDetailsOpen()).toBe(false);

    // Asked for with nothing to show: it doesn't spring open later.
    act(() => statusDetails.openStatusDetails());
    expect(statusDetails.isStatusDetailsOpen()).toBe(false);
    view.rerender(tree(bad));
    expect(details()).toBeNull();
  });

  it('goes to the page that fixes a problem, closing the details', async () => {
    const value = recorderState(connected, {
      recorderStatus: RecStatus.InvalidConfig,
      error: 'Retail log path is missing',
    });
    render(tree(value));
    await flush();
    fireEvent.click(strip()!);
    const open = [...details()!.querySelectorAll('button')].find(
      (b) => b.textContent === 'Open settings',
    )!;
    fireEvent.click(open);
    expect(goTo).toHaveBeenCalledWith({
      page: Pages.Settings,
      target: { tab: 'game', section: undefined },
    });
    expect(details()).toBeNull();
  });
});

describe('status strip details: actions', () => {
  const recording = { recorderStatus: RecStatus.Recording };

  it('never opens with a button focused, so Space cannot stop a recording', async () => {
    failures = [upload('1'), upload('2')];
    render(tree(recorderState(connected, recording)));
    await flush();
    fireEvent.click(strip()!);
    await later();
    expect(document.activeElement).toBe(details());
    press(' ');
    press('Enter');
    expect(forceStopRecording).not.toHaveBeenCalled();
    expect(invoke).not.toHaveBeenCalledWith('uploadFailureAction', [
      expect.objectContaining({ action: 'dismiss' }),
    ]);
  });

  it('ends the recording with Force Stop', async () => {
    render(tree(recorderState(connected, recording)));
    await flush();
    fireEvent.click(strip()!);
    fireEvent.click(inDetails('Force Stop'));
    expect(forceStopRecording).toHaveBeenCalledTimes(1);
  });

  it('counts down to the next try and tries now when asked', async () => {
    jest.useFakeTimers();
    try {
      const offline: SignIn = {
        state: 'offline',
        attempt: 1,
        nextRetryAt: Date.now() + 30_000,
      };
      render(tree(recorderState(offline)));
      await flush();
      fireEvent.click(strip()!);
      expect(details()!.textContent).toContain('30 s');
      act(() => {
        jest.advanceTimersByTime(5000);
      });
      expect(details()!.textContent).toContain('25 s');
      fireEvent.click(inDetails('Try now'));
      expect(reconfigureCloud).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('retries and dismisses the upload that was asked for', async () => {
    failures = [upload('1'), upload('2')];
    render(tree(recorderState(connected)));
    await flush();
    fireEvent.click(strip()!);
    const rows = () => [...details()!.querySelectorAll('li')];
    const inRow = (i: number, text: string) =>
      [...rows()[i].querySelectorAll('button')].find(
        (b) => b.textContent === text,
      )!;
    const sent = (action: object) =>
      expect(invoke).toHaveBeenLastCalledWith('uploadFailureAction', [action]);

    fireEvent.click(inRow(1, 'Try again'));
    sent({ action: 'retry', id: '2' });
    await flush();
    fireEvent.click(inRow(0, 'Dismiss'));
    sent({ action: 'dismiss', id: '1' });
    await flush();
    fireEvent.click(inDetails('Dismiss all'));
    sent({ action: 'dismissAll', id: undefined });
  });

  it('shows an upload failure main pushes later', async () => {
    render(tree(recorderState(connected)));
    await flush();
    expect(strip()).toBeNull();
    emit('uploadFailures', [upload('1')]);
    expect(strip()!.textContent).toBe('1 upload failed');
    emit('uploadFailures', []);
    expect(strip()).toBeNull();
  });

  it('closes when the tab changes', async () => {
    const value = recorderState(signedOut);
    const inTab = (activeId: string) => (
      <TabsContext.Provider value={{ activeId } as never}>
        {tree(value)}
      </TabsContext.Provider>
    );
    const view = render(inTab('a'));
    await flush();
    fireEvent.click(strip()!);
    expect(details()).not.toBeNull();
    view.rerender(inTab('b'));
    expect(details()).toBeNull();
  });
});

describe('status strip focus', () => {
  const below = React.createRef<HTMLDivElement>();
  const withButtonBelow = () => (
    <TooltipProvider>
      <RecorderContext.Provider value={recorderState(connected)}>
        <StatusStrip nextRef={below} />
      </RecorderContext.Provider>
      <div ref={below}>
        <button type="button" disabled>
          Off
        </button>
        <button type="button">Go live</button>
      </div>
    </TooltipProvider>
  );
  const open = async () => {
    render(withButtonBelow());
    await flush();
    fireEvent.click(strip()!);
    await later();
  };
  const dismiss = async (how: 'keyboard' | 'mouse') => {
    const button = inDetails('Dismiss');
    act(() => button.focus());
    if (how === 'mouse') fireEvent.pointerDown(button);
    else fireEvent.keyDown(button, { key: 'Enter' });
    failures = failures.slice(1);
    fireEvent.click(button);
    await later();
  };

  it('moves below the strip when the last problem is dismissed by key', async () => {
    failures = [upload('1')];
    await open();
    await dismiss('keyboard');
    expect(strip()).toBeNull();
    expect(document.activeElement!.textContent).toBe('Go live');
  });

  it('does not jump anywhere for the mouse', async () => {
    failures = [upload('1')];
    await open();
    await dismiss('mouse');
    expect(strip()).toBeNull();
    expect(document.activeElement).toBe(document.body);
  });

  it('forgets the focus once the details close and the strip stays', async () => {
    const value = (patch = {}) => (
      <TooltipProvider>
        <GoToContext.Provider value={goTo}>
          <RecorderContext.Provider value={recorderState(connected, patch)}>
            <StatusStrip nextRef={below} />
          </RecorderContext.Provider>
        </GoToContext.Provider>
        <div ref={below}>
          <button type="button">Go live</button>
        </div>
      </TooltipProvider>
    );
    const bad = { recorderStatus: RecStatus.InvalidConfig, error: 'No log' };
    const view = render(value(bad));
    await flush();
    // As a Home chip does: opened from outside the strip.
    act(() => statusDetails.openStatusDetails());
    await later();
    const go = inDetails('Open settings');
    act(() => go.focus());
    fireEvent.keyDown(go, { key: 'Enter' });
    fireEvent.click(go);
    expect(details()).toBeNull();
    // Fixed before anything put focus back on the strip.
    expect(document.activeElement).toBe(document.body);
    view.rerender(value());
    expect(strip()).toBeNull();
    expect(document.activeElement).toBe(document.body);
  });

  it('stays in the details while a problem is left', async () => {
    failures = [upload('1'), upload('2')];
    await open();
    await dismiss('keyboard');
    expect(document.activeElement).toBe(details());
  });
});

describe('status strip wording', () => {
  const saving = {
    savingStatus: SaveStatus.Saving,
    micStatus: MicStatus.MUTED,
  };

  it('says it all to a screen reader, unfolded too', async () => {
    render(
      tree(
        recorderState(signedOut, {
          recorderStatus: RecStatus.Recording,
          ...saving,
        }),
      ),
    );
    await flush();
    expect(strip()!.getAttribute('aria-label')).toBe(
      'Status: Recording Muted Saving Not signed in',
    );
  });

  it('gives up the saving icon before the problem', async () => {
    const value = (signIn: SignIn) =>
      recorderState(signIn, {
        recorderStatus: RecStatus.Recording,
        ...saving,
      });
    const view = render(tree(value(connected)));
    await flush();
    const icon = () => strip()!.querySelector('[aria-label="Saving"]');
    expect(icon()).not.toBeNull();
    view.rerender(tree(value(signedOut)));
    expect(icon()).toBeNull();
    expect(strip()!.querySelector('[aria-label="Muted"]')).not.toBeNull();
  });

  it('has a word while finishing with a problem', async () => {
    render(
      tree(recorderState(signedOut, { recorderStatus: RecStatus.Overrunning })),
    );
    await flush();
    expect(strip()!.textContent).toBe('FinishingNot signed in');
  });
});

describe('update arrow', () => {
  const onOpen = jest.fn();
  const arrow = () =>
    document.querySelector('[data-nav="updates"]') as HTMLButtonElement;
  const mount = () =>
    render(
      <TooltipProvider>
        <UpdateNotifier open={false} onOpen={onOpen} />
      </TooltipProvider>,
    );
  const addon = (patch: Partial<AddonSyncStatus>) =>
    ({
      state: 'synced',
      installedVersion: '1.1.0',
      bundledVersion: '1.1.0',
      addons: [{ kind: 'bundled', state: 'installed' }],
      addonNotice: null,
      ...patch,
    }) as AddonSyncStatus;

  it('is always there and only ever opens Updates', async () => {
    mount();
    await flush();
    expect(arrow().getAttribute('data-pulse')).toBe('none');
    expect(arrow().getAttribute('aria-label')).toBe('Updates');
    expect(arrow().className).not.toContain('ag-update-glow');
    fireEvent.click(arrow());
    expect(onOpen).toHaveBeenLastCalledWith(false);
    fireEvent.click(arrow(), { ctrlKey: true });
    expect(onOpen).toHaveBeenLastCalledWith(true);

    emit('updateAvailable');
    expect(arrow().getAttribute('data-pulse')).toBe('app');
    expect(arrow().getAttribute('aria-label')).toBe('App update ready');
    expect(arrow().className).toContain('ag-update-glow');
    fireEvent.click(arrow());
    expect(onOpen).toHaveBeenCalledTimes(3);
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('says what the addon needs', async () => {
    mount();
    await flush();
    const notice = { from: '1.0.0', to: '1.1.0', at: 9001 };
    emit(
      'addonSyncState',
      addon({ addonNotice: { ...notice, needsGameRestart: false } }),
    );
    expect(arrow().getAttribute('aria-label')).toBe(
      'Addon updated: /reload in WoW',
    );
    emit(
      'addonSyncState',
      addon({ addonNotice: { ...notice, needsGameRestart: true } }),
    );
    expect(arrow().getAttribute('aria-label')).toBe(
      'Addon updated: restart WoW',
    );
    emit(
      'addonSyncState',
      addon({
        addonNotice: {
          from: '1.1.0',
          to: '1.1.0',
          at: 9002,
          needsGameRestart: true,
        },
      }),
    );
    expect(arrow().getAttribute('aria-label')).toBe(
      'Sounds updated: restart WoW',
    );
    emit(
      'addonSyncState',
      addon({
        bundledVersion: '1.2.0',
        addons: [{ kind: 'bundled', state: 'updateAvailable' } as never],
      }),
    );
    expect(arrow().getAttribute('data-pulse')).toBe('addon');
    expect(arrow().getAttribute('aria-label')).toBe('Addon update waiting');
  });
});
