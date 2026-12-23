/** @jest-environment jsdom */

import React from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import {
  ActivityStatus,
  AppState,
  MicStatus,
  RecStatus,
  SaveStatus,
  StorageFilter,
} from '../../main/types';
import { Language } from '../../localisation/phrases';
import { VideoCategory } from '../../types/VideoCategory';
import type { RecorderState } from '../../renderer/recorder/RecorderContext';

// CategoryPage is only rendered for its header: its heavy parts are stubbed.
// The image imports (png) can't be loaded by jest, which the filter needs.
jest.mock('../../renderer/images', () => ({}));
jest.mock(
  '../../renderer/VideoFilter',
  () =>
    class {
      filter = () => true;
    },
);
jest.mock('../../renderer/components/Tooltip/Tooltip', () => ({
  Tooltip: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('../../renderer/VideoPlayer', () => () => null);
jest.mock('../../renderer/SearchBar', () => () => null);
jest.mock('../../renderer/DateRangePicker', () => () => null);
jest.mock('../../renderer/StorageFilterToggle', () => () => null);
jest.mock('../../renderer/VideoMarkerToggles', () => () => null);
jest.mock('../../renderer/MultiPovPlaybackToggles', () => () => null);
jest.mock('../../renderer/VideoChat', () => () => null);
jest.mock('../../renderer/DeleteDialog', () => () => null);
jest.mock('../../renderer/BulkTransferDialog', () => () => null);
jest.mock('../../renderer/LockDialog', () => () => null);
jest.mock('../../renderer/TagDialog', () => () => null);
jest.mock('../../renderer/KillVideoDialog', () => () => null);
jest.mock(
  '../../renderer/components/Tables/VideoSelectionTable',
  () => () => null,
);
jest.mock(
  '../../renderer/components/Tables/useVideoSelectionTable',
  () => () => ({ getSelectedRowModel: () => ({ rows: [] }) }),
);
jest.mock('re-resizable', () => ({ Resizable: () => null }));

/** What main would push; `pullDeskUploadState` is delivered by hand. */
const listeners = new Map<string, (value: unknown) => void>();
let lastPull: unknown = null;

(window as unknown as { electron: unknown }).electron = {
  ipcRenderer: {
    invoke: jest.fn((channel: string) =>
      Promise.resolve(
        channel === 'pullDesk'
          ? { ok: true, data: { last: lastPull, backfill: null } }
          : undefined,
      ),
    ),
    on: (channel: string, fn: (value: unknown) => void) => {
      listeners.set(channel, fn);
      return () => listeners.delete(channel);
    },
    sendMessage: jest.fn(),
    sendSync: jest.fn(),
    forceStopRecording: jest.fn(),
  },
};

// Both read the bridge when first imported, so they load after it is set.

const RecorderChip = require('../../renderer/recorder/RecorderChip').default;
const { RecorderContext } = require('../../renderer/recorder/RecorderContext');

const appState = {
  language: Language.ENGLISH,
  selectedVideos: [],
  videoFilterTags: [],
  dateRangeFilter: { startDate: null, endDate: null },
  cloudStatus: { write: true, del: true },
  storageFilter: StorageFilter.BOTH,
  chatOpen: false,
  diskStatus: { usage: 0, limit: 0 },
} as unknown as AppState;

const state = (patch: Partial<RecorderState> = {}): RecorderState => ({
  recorderStatus: RecStatus.WaitingForWoW,
  error: '',
  activityStatus: null,
  savingStatus: SaveStatus.NotSaving,
  micStatus: MicStatus.NONE,
  errorReports: [],
  combatLoggingStatus: {
    retail: { advanced: true, latestLogAgeMs: -1 },
    retailPtr: { advanced: true, latestLogAgeMs: -1 },
  } as unknown as RecorderState['combatLoggingStatus'],
  config: {
    recordRetail: true,
    retailLogPath: 'D:\\WoW\\Logs',
  } as unknown as RecorderState['config'],
  setConfig: jest.fn(),
  appState,
  setPreviewEnabled: jest.fn(),
  dismissErrorReports: jest.fn(),
  ...patch,
});

const show = (value: RecorderState | null, node = <RecorderChip />) => (
  <RecorderContext.Provider value={value}>{node}</RecorderContext.Provider>
);

const chip = () =>
  document.querySelector('[data-status="recorder-chip"]') as HTMLElement;

/** Keyboard focus opens the hover card after its delay. */
const openDetails = async () => {
  await act(async () => {
    fireEvent.focus(chip());
  });
  await act(async () => {
    jest.advanceTimersByTime(300);
  });
};

beforeEach(() => {
  jest.useFakeTimers();
  lastPull = null;
});

afterEach(() => {
  cleanup();
  jest.useRealTimers();
});

describe('RecorderChip', () => {
  test('renders nothing outside the recorder context', () => {
    const { container } = render(<RecorderChip />);
    expect(container.innerHTML).toBe('');
  });

  test.each([
    [RecStatus.WaitingForWoW, 'Waiting for WoW', 'quiet'],
    [RecStatus.ReadyToRecord, 'Ready to record', 'good'],
    [RecStatus.Recording, 'Recording', 'rec'],
    [RecStatus.Overrunning, 'Finishing the recording', 'warn'],
    [RecStatus.InvalidConfig, 'Not ready', 'bad'],
    [RecStatus.FatalError, 'Not ready', 'bad'],
    [RecStatus.Reconfiguring, 'Getting ready…', 'quiet'],
  ])('status %s reads "%s" (%s)', (recorderStatus, text, tone) => {
    render(show(state({ recorderStatus, error: 'No log folder' })));
    // The reason is in the details, never in the chip.
    expect(chip().textContent).toBe(text);
    expect(chip().dataset.state).toBe(tone);
  });

  test('shows the recorder reason in the details', async () => {
    render(
      show(
        state({
          recorderStatus: RecStatus.InvalidConfig,
          error: 'No log folder',
        }),
      ),
    );
    expect(document.body.textContent).not.toContain('No log folder');
    await openDetails();
    expect(document.body.textContent).toContain('No log folder');
  });

  test('counts the recording time by itself, only while recording', () => {
    jest.setSystemTime(new Date('2026-12-22T21:00:00Z'));
    const activityStatus = {
      category: VideoCategory.Raids,
      start: Date.now() - 134_000,
    } as ActivityStatus;
    const recording = state({
      recorderStatus: RecStatus.Recording,
      activityStatus,
    });
    const { rerender } = render(show(recording));
    expect(chip().textContent).toBe('Recording02:14');

    act(() => {
      jest.advanceTimersByTime(2000);
    });
    expect(chip().textContent).toBe('Recording02:16');

    // The next recording starts from its own start.
    rerender(
      show({
        ...recording,
        activityStatus: { ...activityStatus, start: Date.now() - 5000 },
      }),
    );
    expect(chip().textContent).toBe('Recording00:05');

    rerender(show({ ...recording, recorderStatus: RecStatus.Overrunning }));
    expect(chip().textContent).toBe('Finishing the recording');
    expect(jest.getTimerCount()).toBe(0);
  });

  test('shows the saving and microphone icons', () => {
    render(
      show(
        state({
          savingStatus: SaveStatus.Saving,
          micStatus: MicStatus.MUTED,
        }),
      ),
    );
    expect(chip().querySelector('[aria-label="Saving"]')).not.toBeNull();
    expect(chip().querySelector('[aria-label="Muted"]')).not.toBeNull();
  });

  test('turns yellow when the combat log folder cannot be seen', async () => {
    const combatLoggingStatus = {
      retail: {
        advanced: true,
        latestLogAgeMs: -1,
        watcherDown: { folder: 'D:\\WoW\\Logs', reason: 'ENOENT' },
      },
      retailPtr: { advanced: true, latestLogAgeMs: -1 },
    } as unknown as RecorderState['combatLoggingStatus'];
    const ready = state({
      recorderStatus: RecStatus.ReadyToRecord,
      combatLoggingStatus,
    });
    const { rerender } = render(show(ready));
    expect(chip().dataset.state).toBe('warn');
    expect(chip().textContent).toBe('Ready to record');
    await openDetails();
    expect(document.body.textContent).toContain(
      "Can't see the combat log folder",
    );

    // Red and crimson already say more than yellow would.
    rerender(show({ ...ready, recorderStatus: RecStatus.Recording }));
    expect(chip().dataset.state).toBe('rec');
  });

  test('the details warn when advanced combat logging is off', async () => {
    const ready = state({ recorderStatus: RecStatus.ReadyToRecord });
    const warning = () =>
      document.querySelector('code')!.parentElement!.querySelector('svg');
    const { rerender } = render(show(ready));
    await openDetails();
    expect(warning()).toBeNull();

    rerender(
      show({
        ...ready,
        combatLoggingStatus: {
          ...ready.combatLoggingStatus,
          retail: { advanced: false, latestLogAgeMs: 1000 },
        },
      }),
    );
    expect(warning()!.getAttribute('class')).toContain('text-warning');
  });

  test.each([
    ['gains', RecStatus.Reconfiguring, RecStatus.ReadyToRecord, [0, 1]],
    ['loses', RecStatus.ReadyToRecord, RecStatus.Reconfiguring, [1, 2]],
  ])(
    'the preview follows a card that %s its content while open',
    async (_name, from, to, [before, after]) => {
      const setPreviewEnabled = jest.fn();
      const value = (recorderStatus: RecStatus) =>
        state({ recorderStatus, setPreviewEnabled });
      const { rerender } = render(show(value(from)));
      await openDetails();
      expect(setPreviewEnabled).toHaveBeenCalledTimes(before);

      rerender(show(value(to)));
      expect(setPreviewEnabled).toHaveBeenCalledTimes(after);
    },
  );

  test('a quick click on the way past leaves no card open', async () => {
    jest.useFakeTimers();
    try {
      const setPreviewEnabled = jest.fn();
      const { container } = render(
        show(
          state({ recorderStatus: RecStatus.ReadyToRecord, setPreviewEnabled }),
        ),
      );
      const chip = container.querySelector<HTMLElement>(
        '[data-status="recorder-chip"]',
      )!;
      const wait = (ms: number) =>
        act(async () => {
          await jest.advanceTimersByTimeAsync(ms);
        });
      const mouse = { pointerType: 'mouse' };
      fireEvent.pointerEnter(chip, mouse);
      await wait(100);
      act(() => chip.focus());
      await wait(150);
      fireEvent.pointerLeave(chip, mouse);
      await wait(100); // the card opens late, with the pointer gone
      expect(setPreviewEnabled).toHaveBeenCalledTimes(1);
      await wait(5000);
      // Hidden for the card, then given back.
      expect(setPreviewEnabled).toHaveBeenCalledTimes(2);
    } finally {
      jest.useRealTimers();
    }
  });

  test('focus opens the details with the last pull, over no preview', async () => {
    lastPull = {
      state: 'sent',
      encounterName: "Kith'ix",
      difficultyId: 16,
      result: 'wipe',
      at: new Date(2026, 11, 22, 21, 41).getTime(),
    };
    const setPreviewEnabled = jest.fn();
    render(
      show(
        state({
          recorderStatus: RecStatus.ReadyToRecord,
          setPreviewEnabled,
        }),
      ),
    );
    await act(async () => {});
    expect(document.body.textContent).not.toContain('Last pull');
    expect(setPreviewEnabled).not.toHaveBeenCalled();

    await openDetails();
    expect(document.body.textContent).toContain('D:\\WoW\\Logs');
    expect(document.body.textContent).toContain('Last pull: sent 9:41 PM');
    expect(setPreviewEnabled).toHaveBeenCalledTimes(1);

    await act(async () => {
      fireEvent.blur(chip());
      jest.advanceTimersByTime(1000);
    });
    expect(setPreviewEnabled).toHaveBeenCalledTimes(2);
  });

  test.each([
    [VideoCategory.Raids, true],
    [VideoCategory.MythicPlus, true],
    [VideoCategory.Manual, true],
    [VideoCategory.Clips, false],
  ])('%s header has the chip: %s', async (category, expected) => {
    const CategoryPage = require('../../renderer/CategoryPage').default;
    const video = {
      category,
      videoName: 'one',
      uniqueId: 'one',
      cloud: false,
      multiPov: [],
      tag: '',
      protected: false,
      isProtected: false,
    };

    // Both headers: no recordings yet, and with a recording.
    for (const videoState of [[], [video]]) {
      await act(async () => {
        render(
          show(
            state(),
            <CategoryPage
              category={category}
              videoState={videoState}
              setVideoState={jest.fn()}
              appState={appState}
              setAppState={jest.fn()}
              persistentProgressRef={{ current: 0 }}
              playerHeightRef={{ current: 500 }}
            />,
          ),
        );
      });
      expect(document.querySelector('h1')).not.toBeNull();
      expect(chip() !== null).toBe(expected);
      cleanup();
    }
  });
});
