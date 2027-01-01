const handlers = new Map<string, () => Promise<unknown>>();
const events = new Map<string, (arg?: unknown) => void>();
const mockUpdater = {
  on: (name: string, fn: (arg?: unknown) => void) => events.set(name, fn),
  setFeedURL: jest.fn(),
  checkForUpdates: jest.fn(),
  downloadUpdate: jest.fn(),
};
jest.mock('electron', () => ({
  app: { isPackaged: true, getVersion: () => '1.9.202' },
  ipcMain: {
    on: jest.fn(),
    handle: (name: string, fn: () => Promise<unknown>) =>
      handlers.set(name, fn),
  },
}));
jest.mock('electron-updater', () => ({ autoUpdater: mockUpdater }));
let mockBusy: string | null = null;
jest.mock('../../main/busy', () => ({
  currentBusyReason: () => mockBusy,
  requestInstall: jest.fn(),
}));
const mockGet = jest.fn();
jest.mock('../../main/WowAddonSync', () => ({
  githubGet: (...args: unknown[]) => mockGet(...args),
}));

import type { BrowserWindow } from 'electron';
import AppUpdater from '../../main/AppUpdater';
import { DOWNLOADS } from '../../main/testVersion';

const call = (name: string) => handlers.get(name)!();
const testRelease = {
  tag_name: 'v1.9.204',
  draft: false,
  prerelease: true,
  assets: ['latest.yml', 'RoomFortyToolkit-Setup1.9.204.exe'].map((name) => ({
    name,
    state: 'uploaded',
  })),
};

beforeEach(async () => {
  mockBusy = null;
  jest.useFakeTimers();
  jest.spyOn(console, 'info').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  mockUpdater.setFeedURL.mockReset();
  mockUpdater.checkForUpdates.mockReset().mockImplementation(async () => {
    events.get('checking-for-update')!();
    events.get('update-not-available')!();
  });
  mockUpdater.downloadUpdate.mockReset().mockResolvedValue([]);
  mockGet.mockReset().mockResolvedValue({ status: 200, data: [testRelease] });
  new AppUpdater({
    isDestroyed: () => false,
    webContents: { send: jest.fn() },
  } as unknown as BrowserWindow);
  await jest.advanceTimersByTimeAsync(0);
});

afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test('looking for a test version downloads nothing', async () => {
  mockUpdater.checkForUpdates.mockClear();
  expect(await call('findTestVersion')).toEqual({
    ok: true,
    version: '1.9.204',
  });
  expect(mockUpdater.checkForUpdates).not.toHaveBeenCalled();
  expect(mockUpdater.setFeedURL).not.toHaveBeenCalled();
});

test('GitHub not answering is not "none"', async () => {
  mockGet.mockResolvedValue({ status: 403, data: {} });
  expect(await call('findTestVersion')).toEqual({ ok: false });
  mockUpdater.checkForUpdates.mockClear();
  expect(await call('downloadTestVersion')).toMatchObject({ state: 'error' });
  expect(mockUpdater.checkForUpdates).not.toHaveBeenCalled();
});

test('a download uses that release, and the next check the published ones', async () => {
  mockUpdater.checkForUpdates.mockImplementationOnce(async () => {
    events.get('checking-for-update')!();
    events.get('update-available')!({ version: '1.9.204' });
  });
  expect(await call('downloadTestVersion')).toMatchObject({
    state: 'downloading',
    version: '1.9.204',
  });
  expect(mockUpdater.setFeedURL).toHaveBeenCalledTimes(1);
  expect(mockUpdater.setFeedURL).toHaveBeenCalledWith({
    provider: 'generic',
    url: `${DOWNLOADS}v1.9.204/`,
    useMultipleRangeRequest: false,
  });
  expect(mockUpdater.downloadUpdate).toHaveBeenCalledTimes(1);

  // The download fails; "Check for updates" must not look there again.
  events.get('error')!(new Error('net::ERR_FAILED'));
  await call('checkForUpdates');
  expect(mockUpdater.setFeedURL).toHaveBeenLastCalledWith({
    provider: 'github',
    owner: 'Evi-Git',
    repo: 'RoomFortyRecorder',
  });
  await call('checkForUpdates');
  expect(mockUpdater.setFeedURL).toHaveBeenCalledTimes(2);
});

test('gone live since the page asked: the normal check takes over', async () => {
  mockGet.mockResolvedValue({
    status: 200,
    data: [{ ...testRelease, prerelease: false }],
  });
  mockUpdater.checkForUpdates.mockClear();
  await call('downloadTestVersion');
  expect(mockUpdater.checkForUpdates).toHaveBeenCalledTimes(1);
  expect(mockUpdater.setFeedURL).not.toHaveBeenCalled();
});

test('a download that is ready is left alone', async () => {
  events.get('update-downloaded')!({ version: '1.9.203' });
  mockUpdater.checkForUpdates.mockClear();
  expect(await call('downloadTestVersion')).toMatchObject({
    state: 'ready',
    version: '1.9.203',
  });
  expect(mockUpdater.checkForUpdates).not.toHaveBeenCalled();
  expect(mockUpdater.setFeedURL).not.toHaveBeenCalled();
});

/** A check that has started and answers when told to. */
const slowCheck = () => {
  let finish = () => {};
  mockUpdater.checkForUpdates.mockImplementationOnce(() => {
    events.get('checking-for-update')!();
    return new Promise<void>((resolve) => {
      finish = resolve;
    });
  });
  return () => finish();
};

test('two fast clicks are one check', async () => {
  mockUpdater.checkForUpdates.mockClear();
  const finish = slowCheck();
  const first = call('downloadTestVersion');
  const second = call('downloadTestVersion');
  await second;
  expect(mockUpdater.checkForUpdates).toHaveBeenCalledTimes(1);
  finish();
  await first;
});

test('no answer from GitHub says nothing over a download that started', async () => {
  let fail: (err: Error) => void = () => {};
  mockGet.mockReturnValue(
    new Promise((_, reject) => {
      fail = reject;
    }),
  );
  const click = call('downloadTestVersion');
  events.get('update-available')!({ version: '1.9.203' });
  fail(new Error('offline'));
  expect(await click).toMatchObject({
    state: 'downloading',
    version: '1.9.203',
  });
});

test('a published update that waits does not start during a test check', async () => {
  mockBusy = 'A pull is being recorded.';
  events.get('update-available')!({ version: '1.9.203' });
  expect(mockUpdater.downloadUpdate).not.toHaveBeenCalled();
  mockBusy = null;

  const finish = slowCheck();
  const click = call('downloadTestVersion');
  await jest.advanceTimersByTimeAsync(60_000);
  expect(mockUpdater.downloadUpdate).not.toHaveBeenCalled();

  // That check finds nothing: the waiting one is not lost.
  events.get('update-not-available')!();
  finish();
  await click;
  await jest.advanceTimersByTimeAsync(60_000);
  expect(mockUpdater.downloadUpdate).toHaveBeenCalledTimes(1);
});
