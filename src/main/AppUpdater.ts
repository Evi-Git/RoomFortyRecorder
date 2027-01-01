import { app, BrowserWindow, ipcMain } from 'electron';
import { autoUpdater } from 'electron-updater';
import { ADDON_RELEASES_URL } from './addon/addonUpdater';
import { currentBusyReason, requestInstall } from './busy';
import { mayDownloadUpdate } from './busyLogic';
import { pickTestVersion, type TestVersion } from './testVersion';
import { BUSY_RECHECK_MS, nextRetryDelay, retryAction } from './updateRetry';
import { githubGet } from './WowAddonSync';

const customConsoleLogger = {
  log: (...args: string[]) => console.log('[AutoUpdater]', ...args),
  // Debug logging is too verbose for production.
  // debug: (...args: string[]) => console.debug('[AutoUpdater]', ...args),
  info: (...args: string[]) => console.info('[AutoUpdater]', ...args),
  warn: (...args: string[]) => console.warn('[AutoUpdater]', ...args),
  error: (...args: string[]) => console.error('[AutoUpdater]', ...args),
};

/**
 * [RoomFortyRecorder] What the updater is doing, shown on the Updates
 * page so a manual "Check for updates" gets an answer.
 */
export type UpdateStatus =
  | { state: 'idle' }
  | { state: 'checking' }
  | { state: 'upToDate' }
  | { state: 'downloading'; version?: string; percent: number }
  | { state: 'ready'; version?: string }
  | { state: 'error'; message: string; retryAt?: number };

/** Where published versions come from; the same as app-update.yml says. */
const PUBLISHED = {
  provider: 'github',
  owner: 'Evi-Git',
  repo: 'RoomFortyRecorder',
} as const;

/** `version: null`: none is newer. `ok: false`: GitHub didn't answer. */
export type TestVersionAnswer =
  | { ok: true; version: string | null }
  | { ok: false };

export default class AppUpdater {
  private window: BrowserWindow;

  private status: UpdateStatus = { state: 'idle' };

  private pendingVersion?: string;

  constructor(window: BrowserWindow) {
    this.window = window;
    autoUpdater.logger = customConsoleLogger;

    // Don't auto-install on quit. This would force users to update which
    // isn't friendly.
    autoUpdater.autoInstallOnAppQuit = false;

    // Don't download in the background during a pull or stream: we download
    // ourselves once idle (see onUpdateFound).
    autoUpdater.autoDownload = false;

    autoUpdater.on('checking-for-update', () =>
      this.setStatus({ state: 'checking' }),
    );

    autoUpdater.on('update-not-available', () => {
      this.errorsInARow = 0;
      this.setStatus({ state: 'upToDate' });
    });

    autoUpdater.on('update-available', (info) => {
      this.pendingVersion = info?.version;
      this.onUpdateFound();
    });

    autoUpdater.on('download-progress', (progress) => {
      this.setStatus({
        state: 'downloading',
        version: this.pendingVersion,
        percent: Math.round(progress?.percent ?? 0),
      });
    });

    autoUpdater.on('update-downloaded', (info) => {
      this.errorsInARow = 0;
      this.setStatus({ state: 'ready', version: info?.version });
      if (!window.isDestroyed()) {
        window.webContents.send('updateAvailable');
      }
    });

    autoUpdater.on('error', (err) => this.onError(err));

    ipcMain.on('doAppUpdate', () => {
      console.info('[AutoUpdater] User triggered auto-update');
      // Asks first if a pull, stream or upload is running. The "Updating"
      // screen only shows once the install really starts.
      requestInstall(window.isDestroyed() ? null : window, () =>
        this.install(),
      ).catch(console.error);
    });

    ipcMain.handle('getUpdateStatus', () => this.status);

    ipcMain.handle('checkForUpdates', async () => {
      console.info('[AutoUpdater] User triggered update check');
      await this.check(true);
      return this.status;
    });

    ipcMain.handle('findTestVersion', async (): Promise<TestVersionAnswer> => {
      try {
        const found = await AppUpdater.findTestVersion();
        return { ok: true, version: found?.version ?? null };
      } catch (err) {
        console.warn('[AutoUpdater] No list of test versions:', err);
        return { ok: false };
      }
    });

    ipcMain.handle('downloadTestVersion', async () => {
      console.info('[AutoUpdater] User asked for the test version');
      await this.downloadTestVersion();
      return this.status;
    });

    this.periodicallyCheckUpdate();
  }

  private static async findTestVersion(): Promise<TestVersion | null> {
    const { status, data } = await githubGet(ADDON_RELEASES_URL, {});
    if (status !== 200) throw new Error(`GitHub answered ${status}`);
    return pickTestVersion(data, app.getVersion());
  }

  private async downloadTestVersion() {
    let found: TestVersion | null;
    try {
      found = await AppUpdater.findTestVersion();
    } catch (err) {
      console.warn('[AutoUpdater] No list of test versions:', err);
      // Not over a download that started meanwhile.
      if (this.isWorking()) return;
      this.setStatus({
        state: 'error',
        message: "Couldn't reach GitHub. Check your connection.",
      });
      return;
    }
    // Gone live or taken back since the page asked: the normal check finds it.
    await this.check(true, found);
  }

  /** The last check was for a test version, so the updater still points there. */
  private onTestFeed = false;

  /** A test version has its own address; every other check is for published ones. */
  private pointAt(test: TestVersion | null) {
    if (test) {
      autoUpdater.setFeedURL({
        provider: 'generic',
        url: test.feed,
        // GitHub answers only one range at a time.
        useMultipleRangeRequest: false,
      });
    } else if (this.onTestFeed) {
      autoUpdater.setFeedURL(PUBLISHED);
    }
    this.onTestFeed = Boolean(test);
  }

  /** A check or download runs, or one is ready: don't start another. */
  private isWorking() {
    return ['checking', 'downloading', 'ready'].includes(this.status.state);
  }

  private installing = false;

  private install() {
    if (this.installing) return;
    this.installing = true;
    // Show our own "Updating" screen, then hand over to the installer's
    // progress window, which stays up until it reopens the app. (A silent
    // install left nothing on screen while it ran, which looked like a
    // crash.)
    if (!this.window.isDestroyed()) {
      this.window.webContents.send('appUpdating', this.pendingVersion ?? null);
    }
    setTimeout(() => {
      try {
        autoUpdater.quitAndInstall(false, true);
      } catch (err) {
        this.onError(err);
      }
    }, 1500);
  }

  private downloadTimer?: NodeJS.Timeout;

  /**
   * A check found an update. Download now if idle (or the user asked for the
   * check), otherwise wait and re-check every minute.
   */
  private onUpdateFound(fromTimer = false) {
    // The timer path must leave a manual check's flag alone.
    const manual = fromTimer ? false : this.manualCheck;
    if (!fromTimer) this.manualCheck = false;
    if (this.downloadTimer) clearTimeout(this.downloadTimer);
    this.downloadTimer = undefined;

    // Another check is running: it may find something newer than this one.
    if (fromTimer && this.isWorking()) {
      this.downloadTimer = setTimeout(() => this.onUpdateFound(true), 60_000);
      return;
    }

    if (!mayDownloadUpdate(currentBusyReason(), manual)) {
      console.info('[AutoUpdater] Busy, will download the update when idle');
      this.setStatus({ state: 'idle' });
      this.downloadTimer = setTimeout(() => this.onUpdateFound(true), 60_000);
      return;
    }

    this.setStatus({
      state: 'downloading',
      version: this.pendingVersion,
      percent: 0,
    });

    autoUpdater.downloadUpdate().catch((err) => this.onError(err));
  }

  private manualCheck = false;

  /** The run that last started (check, or the download after it) was manual. */
  private lastRunManual = false;

  /** Errors in a row since the last good answer; picks the retry wait. */
  private errorsInARow = 0;

  private retryTimer?: NodeJS.Timeout;

  private clearRetry() {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = undefined;
  }

  /**
   * A check or download failed. Shows it, and for an automatic run plans the
   * next try (2 min, 10 min, 30 min; then the daily check is all that's
   * left). The 'error' event and the rejected promise both land here for the
   * same failure: the second one just replaces the first's timer.
   */
  private onError(err: unknown) {
    this.installing = false;
    const message = AppUpdater.describeError(err);
    console.warn('[AutoUpdater] Failed:', err);
    this.clearRetry();
    const delay = nextRetryDelay(this.errorsInARow, this.lastRunManual);
    if (delay === null) {
      this.setStatus({ state: 'error', message });
      return;
    }
    this.scheduleRetry(delay, message);
  }

  private scheduleRetry(delay: number, message: string) {
    this.setStatus({ state: 'error', message, retryAt: Date.now() + delay });
    this.retryTimer = setTimeout(() => {
      this.retryTimer = undefined;
      const action = retryAction(this.status.state, currentBusyReason());
      if (action === 'skip') return;
      if (action === 'later') {
        this.scheduleRetry(BUSY_RECHECK_MS, message);
        return;
      }
      this.errorsInARow += 1;
      this.lastRunManual = false;
      void this.check();
    }, delay);
  }

  private setStatus(status: UpdateStatus) {
    this.status = status;

    if (!this.window.isDestroyed()) {
      this.window.webContents.send('updateStatus', status);
    }
  }

  private static describeError(err: unknown) {
    const text = err instanceof Error ? err.message : String(err);

    if (/ENOTFOUND|ETIMEDOUT|ECONNRESET|net::/i.test(text)) {
      return "Couldn't reach GitHub. Check your connection.";
    }

    if (/404|latest\.yml|No published versions/i.test(text)) {
      return 'No published release found yet.';
    }

    return 'Update check failed. See the log for details.';
  }

  private async check(manual = false, test: TestVersion | null = null) {
    // Don't restart a download that's running or finished.
    if (this.isWorking()) return;

    if (!app.isPackaged) {
      if (!manual) return;
      this.setStatus({
        state: 'error',
        message: 'Updates only work in the installed app.',
      });
      return;
    }

    this.manualCheck = manual;
    this.lastRunManual = manual;
    // A check now (manual or the daily one) replaces any retry waiting.
    this.clearRetry();
    if (manual) this.errorsInARow = 0;

    try {
      this.pointAt(test);
      await autoUpdater.checkForUpdates();
    } catch (err) {
      // The 'error' event usually fires too, but make sure we never leave
      // the Updates page stuck on "Checking…".
      this.onError(err);
    }
  }

  private periodicallyCheckUpdate() {
    // The normal schedule starts the retry steps over.
    this.errorsInARow = 0;
    this.check();

    setTimeout(
      () => {
        this.periodicallyCheckUpdate();
      },
      1000 * 60 * 60 * 24,
    );
  }
}
