import { FSWatcher } from 'fs';
import { app, ipcMain, powerMonitor } from 'electron';
import { uIOhook, UiohookKeyboardEvent } from 'uiohook-napi';
import {
  buildClipMetadata,
  checkAdvancedCombatLogging,
  getOBSFormattedDate,
  isManualRecordHotKey,
  nextInputPressPromise,
  pushActivityStatus,
  resetInstantReplayState,
  refreshInstantReplayState,
  rendererVideoToMetadata,
  resetActivityStatus,
  getMostRecentCombatLogModifiedTime,
  startWatchingConfigWtf,
} from './util';
import { VideoCategory } from '../types/VideoCategory';
import Poller from '../utils/Poller';
import LiveStreamer from './LiveStreamer';
import RetailLogHandler from '../parsing/RetailLogHandler';
import Recorder from './Recorder';
import ConfigService from '../config/ConfigService';
import {
  RecStatus,
  VideoQueueItem,
  MicStatus,
  WowProcessEvent,
  BaseConfig,
  CombatLoggingStatus,
  CombatLogPathStatus,
  KillVideoQueueItem,
  RendererVideo,
  KillVideoSegment,
} from './types';
import {
  getObsVideoConfig,
  getObsAudioConfig,
  getOverlayConfig,
  getBaseConfig,
  validateBaseConfig,
} from '../utils/configUtils';
import { ERecordingState } from './obsEnums';
import { runRetailRecordingTest } from '../utils/testButtonUtils';
import VideoProcessQueue from './VideoProcessQueue';
import LogHandler from 'parsing/LogHandler';
import { withWatcherState } from './watcherStatus';
import { PTTKeyPressEvent } from 'types/KeyTypesUIOHook';
import { send } from './main';
import DiskClient from 'storage/DiskClient';

/**
 * Manager class.
 */
export default class Manager {
  /**
   * Quick references to a bunch of singletons.
   */
  private poller = Poller.getInstance();
  private recorder = Recorder.getInstance();
  private cfg = ConfigService.getInstance();

  /**
   * Log handlers.
   */
  private retailLogHandler: RetailLogHandler | undefined;
  private retailPtrLogHandler: RetailLogHandler | undefined;

  /**
   * If the config is valid or not.
   */
  private configValid = false;

  /**
   * The config message, typically used to show the user why their config is
   * invalid.
   */
  private configMessage = '';

  /**
   * If we are in the middle of a reconfigure or not.
   */
  private reconfiguring = false;

  /**
   * If the audio settings are open or not. We want the audio devices to
   * be attached to power the volmeters in the case they are on display,
   * even if WoW is closed. But we want the audio devices disconnected if
   * both the settings and WoW are closed to allow Windows to naturally sleep.
   */
  private audioSettingsOpen = false;

  /**
   * It's confusing if you try to change the hotkey to something similar and
   * it starts a recording mid changing it, so set this to true while doing so.
   */
  private manualHotKeyDisabled = false;

  private cancelKeyCapture: (() => void) | null = null;

  /**
   * File watchers for Config.wtf files, used to detect changes to
   * the advanced combat logging setting.
   */
  private configWtfWatchers: FSWatcher[] = [];

  /**
   * Cached advanced logging status per flavour, pushed to the frontend.
   */
  private combatLoggingStatus: CombatLoggingStatus = {
    retail: { advanced: true, latestLogAgeMs: -1 },
    retailPtr: { advanced: true, latestLogAgeMs: -1 },
  };

  /**
   * Constructor.
   */
  constructor() {
    console.info('[Manager] Creating manager');
    this.setupListeners();

    this.recorder.on('state-change', () => {
      setTimeout(() => this.refreshStatus(), 0);
    });

    this.poller
      .on(WowProcessEvent.STARTED, () => this.onWowStarted())
      .on(WowProcessEvent.STOPPED, () => this.onWowStopped());
  }

  /**
   * Run the startup configuration. Run once, on startup.
   */
  public async startup() {
    console.info('[Manager] Starting up');
    this.reconfiguring = true;
    let success = false;

    try {
      // This can fail.
      await this.configureBase(true);
      success = true;
    } catch (error) {
      console.error('[Manager] Failed to configure base on startup', error);
      this.setConfigInvalid(String(error));
    }

    // This stuff should never fail, and doesn't rely on the previous step
    // succeeding. We still want to apply as much as we can.
    await this.configureObsVideo();
    await this.configureObsAudio();
    await this.configureObsOverlay();

    if (success) {
      this.setConfigValid();
      this.poller.start();
      await this.watchConfigWtfFiles();
      await this.refreshCombatLoggingStatus();
    }

    this.reconfiguring = false;
  }

  /**
   * Reconfigure the base settings. This exists because we need the recorder
   * to be stopped to do this, and because the user can input invalid settings
   * which we want to catch.
   *
   * Be careful how you call this. While JavaScript is single-threaded, async
   * calls can overlap and cause race conditions. Do not run this concurrently.
   */
  public async reconfigureBase() {
    console.info('[Manager] Reconfiguring base');

    // The recording must be stopped to do this.
    await this.recorder.forceStop(true);
    this.reconfiguring = true;
    this.refreshStatus();
    let success = false;

    try {
      await this.configureBase(false);
      success = true;
    } catch (error) {
      console.error('[Manager] Failed to configure base on startup', error);
      this.setConfigInvalid(String(error));
    }

    if (success) {
      this.setConfigValid();
      this.poller.start();
    }

    // We're done, now make sure we refresh the frontend.
    this.reconfiguring = false;
    this.refreshStatus();

    // ...and for the disk client too.
    await DiskClient.getInstance().refreshStatus();
    await DiskClient.getInstance().refreshVideos();

    await this.watchConfigWtfFiles();
    await this.refreshCombatLoggingStatus();
  }

  /**
   * Configure the base config.
   */
  private async configureBase(startup: boolean) {
    const config = getBaseConfig(this.cfg);
    await validateBaseConfig(config);
    await this.applyBaseConfig(config, startup);
  }

  /**
   * Force a recording to stop regardless of the scenario.
   */
  public async forceStop() {
    if (!LogHandler.activity) {
      console.info('[Manager] No activity to force end');
      return;
    }

    console.info('[Manager] Force ending activity');
    LogHandler.forceEndActivity();
  }

  /** Run the retail PvE recording test. */
  public test(category: VideoCategory, endTest: boolean) {
    const retail = this.retailLogHandler || this.retailPtrLogHandler;

    if (!retail) return;

    if (LogHandler.activity) {
      console.info('[Manager] Already recording, not running a test');
      return;
    }

    console.info('[Manager] Running retail test');
    runRetailRecordingTest(
      category,
      retail.combatLogWatcher,
      endTest,
      () => LogHandler.activity?.startDate,
    );
  }

  /**
   * Set member variables to reflect the config being valid.
   */
  private setConfigValid() {
    this.configValid = true;
    this.configMessage = '';
    this.refreshStatus();
  }

  /**
   * Set member variables to reflect the config being invalid.
   */
  private setConfigInvalid(reason: string) {
    this.configValid = false;
    this.configMessage = reason;
    this.refreshStatus();
  }

  /**
   * Refresh the recorder and mic status icons in the UI. This is the only
   * place that this should be done from to avoid any status icon confusion.
   */
  public refreshStatus() {
    if (this.reconfiguring) {
      this.refreshRecStatus(RecStatus.Reconfiguring);
      return;
    }

    if (!this.configValid) {
      this.refreshRecStatus(
        RecStatus.InvalidConfig,
        String(this.configMessage),
      );
      return;
    }

    const inOverrun = LogHandler.overrunning;

    if (inOverrun) {
      this.refreshRecStatus(RecStatus.Overrunning);
    } else if (LogHandler.activity) {
      this.refreshRecStatus(RecStatus.Recording);
    } else if (this.recorder.obsState === ERecordingState.Recording) {
      this.refreshRecStatus(RecStatus.ReadyToRecord);
    } else if (this.recorder.obsState === ERecordingState.None) {
      this.refreshRecStatus(RecStatus.WaitingForWoW);
    }

    this.refreshMicStatus(this.recorder.obsMicState);
    this.redrawPreview();

    if (LogHandler.activity) {
      refreshInstantReplayState(LogHandler.activity);
    } else if (!inOverrun) {
      resetInstantReplayState();
    }
  }

  /**
   * Check the configured WoW logs and publish their advanced logging status.
   */
  public async refreshCombatLoggingStatus() {
    const getStatus = async (
      enabled: boolean,
      logPath: string,
    ): Promise<CombatLogPathStatus> => ({
      latestLogAgeMs: enabled
        ? await getMostRecentCombatLogModifiedTime(logPath)
        : -1,
      advanced: !enabled || (await checkAdvancedCombatLogging(logPath)),
    });

    this.combatLoggingStatus = {
      retail: await getStatus(
        this.cfg.get<boolean>('recordRetail'),
        this.cfg.get<string>('retailLogPath'),
      ),
      retailPtr: await getStatus(
        this.cfg.get<boolean>('recordRetailPtr'),
        this.cfg.get<string>('retailPtrLogPath'),
      ),
    };

    console.info(
      '[Manager] Combat logging status is',
      this.combatLoggingStatus,
    );
    this.pushCombatLoggingStatus();
  }

  private async checkAdvancedCombatLoggingForGameType(
    key: keyof CombatLoggingStatus,
  ) {
    const enabled =
      key === 'retail'
        ? this.cfg.get<boolean>('recordRetail')
        : this.cfg.get<boolean>('recordRetailPtr');
    const logPath =
      key === 'retail'
        ? this.cfg.get<string>('retailLogPath')
        : this.cfg.get<string>('retailPtrLogPath');
    const advanced = !enabled || (await checkAdvancedCombatLogging(logPath));

    if (this.combatLoggingStatus[key].advanced !== advanced) {
      console.info('[Manager] Advanced logging status changed', key, advanced);
      this.combatLoggingStatus[key] = {
        ...this.combatLoggingStatus[key],
        advanced,
      };
      this.pushCombatLoggingStatus();
    }
  }

  /**
   * Push the cached combat logging status to the frontend.
   */
  public pushCombatLoggingStatus() {
    // The folder watchers' state lives in the log handlers; fold it in here
    // so a rebuilt status (refreshCombatLoggingStatus) can't lose it.
    send(
      'updateCombatLoggingStatus',
      withWatcherState(this.combatLoggingStatus, {
        retail: this.retailLogHandler?.watcherDown,
        retailPtr: this.retailPtrLogHandler?.watcherDown,
      }),
    );
  }

  /**
   * Watch Config.wtf files for changes so the advanced logging status
   * updates reactively when the user toggles the setting in WoW.
   */
  private watchConfigWtfFiles() {
    console.info('[Manager] Close any existing Config.wtf file watchers');
    this.configWtfWatchers.forEach((w) => w.close());
    this.configWtfWatchers = [];

    const configs: ReadonlyArray<
      readonly [
        keyof CombatLoggingStatus,
        'recordRetail' | 'recordRetailPtr',
        'retailLogPath' | 'retailPtrLogPath',
      ]
    > = [
      ['retail', 'recordRetail', 'retailLogPath'],
      ['retailPtr', 'recordRetailPtr', 'retailPtrLogPath'],
    ];

    for (const [key, enabledKey, pathKey] of configs) {
      if (!this.cfg.get<boolean>(enabledKey)) continue;
      const logPath = this.cfg.get<string>(pathKey);
      const watcher = startWatchingConfigWtf(logPath, () => {
        this.checkAdvancedCombatLoggingForGameType(key);
      });

      if (watcher) {
        console.info('[Manager] Watching Config.wtf for', key, logPath);
        this.configWtfWatchers.push(watcher);
      }
    }
  }

  /**
   * Send a message to the frontend to update the recorder status icon.
   */
  private refreshRecStatus(status: RecStatus, msg = '') {
    send('updateRecStatus', status, msg);

    if (LogHandler.activity && status === RecStatus.Recording) {
      pushActivityStatus(LogHandler.activity);
    } else {
      resetActivityStatus();
    }
  }

  /**
   * Send a message to the frontend to update the mic status icon.
   */
  private refreshMicStatus(status: MicStatus) {
    send('updateMicStatus', status);
  }

  /**
   * Trigger the frontend to redraw the preview if it's open.
   */
  private redrawPreview() {
    // Really don't understand the need for the timeout here but it sometimes
    // gets stale data otherwise. A caching thing in libobs maybe? Noobs will
    // send a source signal to the recorder if the size of sources change, but
    // for other changes we need to manually trigger a redraw.
    setTimeout(() => send('redrawPreview'), 100);
  }

  /**
   * Called when the WoW process is detected, which may be either on launch
   * of the App if WoW is open, or the user has genuinely opened WoW. Attaches
   * the audio sources and starts the buffer recording.
   */
  private async onWowStarted() {
    console.info('[Manager] Detected WoW is running');
    this.recorder.attachCaptureSource();

    const audioConfig = getObsAudioConfig(this.cfg);
    this.recorder.configureAudioSources(audioConfig);

    try {
      await this.recorder.startBuffer();
    } catch (error) {
      console.error('[Manager] OBS failed to record when WoW started', error);
    }
  }

  /**
   * Called when the WoW process is detected to have exited. Ends any
   * recording that is still ongoing. We detach audio sources here to
   * allow Windows to go to sleep with WCR running.
   */
  private async onWowStopped() {
    console.info('[Manager] Detected WoW not running');

    // [RoomFortyRecorder] Kill switch: never keep streaming once WoW closes.
    LiveStreamer.getInstance().stop('WoW closed');
    const inActivity = Boolean(LogHandler.activity);

    if (inActivity) {
      console.info('[Manager] Force ending activity');
      LogHandler.forceEndActivity();
    } else {
      await this.recorder.forceStop(true);
    }

    this.recorder.clearFindWindowInterval();

    if (!this.audioSettingsOpen) {
      // Only remove the audio sources if the audio settings window is not open.
      // We want to keep them attached to show the volmeter bars if it is.
      this.recorder.removeAudioSources();
    }
  }

  /**
   * Configure the base OBS config. We need to stop the recording to do this.
   */
  private async applyBaseConfig(config: BaseConfig, startup: boolean) {
    await this.recorder.configureBase(config, startup);

    LogHandler.dropActivity();
    LogHandler.setStateChangeCallback(() => this.refreshStatus());

    if (!startup) {
      console.info('[Manager] Not startup, so reset log handlers');

      const logHandlers = [this.retailLogHandler, this.retailPtrLogHandler];

      logHandlers
        .filter((lh) => lh !== undefined)
        .forEach((lh) => lh.destroy());

      this.retailLogHandler = undefined;
      this.retailPtrLogHandler = undefined;
    }

    if (config.recordRetail) {
      this.retailLogHandler = new RetailLogHandler(config.retailLogPath);
      this.retailLogHandler.onWatcherChange = () =>
        this.pushCombatLoggingStatus();
    }

    if (config.recordRetailPtr) {
      this.retailPtrLogHandler = new RetailLogHandler(config.retailPtrLogPath);
      this.retailPtrLogHandler.setIsPtr();
      this.retailPtrLogHandler.onWatcherChange = () =>
        this.pushCombatLoggingStatus();
    }

    // Handlers were replaced: drop a "can't watch" state of the old ones.
    this.pushCombatLoggingStatus();
  }

  /**
   * Configure video settings in OBS. This can all be changed live.
   */
  private configureObsVideo() {
    const config = getObsVideoConfig(this.cfg);
    this.recorder.configureVideoSources(config);
  }

  /**
   * Configure audio settings in OBS. This can all be changed live.
   */
  private configureObsAudio() {
    const isWowRunning = this.poller.isWowRunning();
    const shouldConfigure = isWowRunning || this.audioSettingsOpen;

    if (!shouldConfigure) {
      console.info("[Manager] Won't configure audio sources, WoW not running");
      return;
    }

    const config = getObsAudioConfig(this.cfg);
    this.recorder.configureAudioSources(config);
  }

  /**
   * Configure chat overlay in OBS. This can all be changed live.
   */
  private configureObsOverlay() {
    const config = getOverlayConfig(this.cfg);
    this.recorder.configureOverlayImageSource(config);
  }

  /**
   * Setup event listeneres the app relies on.
   */
  private setupListeners() {
    // Config change listener we use to tweak the app settings in Windows if
    // the user enables/disables run on start-up.
    this.cfg.on('change', (key: string, value: unknown) => {
      if (key === 'startUp') {
        const isStartUp = value === true;
        console.info('[Main] OS level set start-up behaviour:', isStartUp);

        app.setLoginItemSettings({
          openAtLogin: isStartUp,
        });
      }
    });

    // Test listener, to enable the test button to start a test.
    ipcMain.on('test', (_event, args) => {
      const testCategory = args[0] as VideoCategory;
      const endTest = Boolean(args[1]);
      this.test(testCategory, endTest);
    });

    // Clipping listener.
    ipcMain.on(
      'clip',
      async (
        _event,
        video: RendererVideo,
        offset: number,
        duration: number,
      ) => {
        console.info(
          '[Manager] Clip request received with args',
          video.videoSource,
          offset,
          duration,
        );

        const sourceMetadata = rendererVideoToMetadata({ ...video });
        const now = new Date();

        const clipMetadata = buildClipMetadata(
          sourceMetadata,
          duration,
          now,
          offset,
          video.videoName,
        );

        const clipQueueItem: VideoQueueItem = {
          name: video.videoName,
          source: video.videoSource,
          suffix: `Clipped at ${getOBSFormattedDate(now)}`,
          offset,
          duration,
          clip: true,
          metadata: clipMetadata,
        };

        VideoProcessQueue.getInstance().queueVideo(clipQueueItem);
      },
    );

    ipcMain.on(
      'createKillVideo',
      async (
        _event,
        width: number,
        height: number,
        fps: number,
        segments: KillVideoSegment[],
        audioSegmentIndex: number,
      ) => {
        console.info(
          '[Manager] Creating kill video with settings:',
          `${width}x${height} at ${fps} fps`,
        );

        if (segments.length < 2) {
          console.warn('[Manager] Too few videos for kill video');
          return;
        }

        console.info(
          '[Manager] Have segments for kill video',
          segments.map((seg) => ({
            videoName: seg.video.videoName,
            videoSource: seg.video.videoSource,
            cloud: seg.video.cloud,
            start: seg.start,
            stop: seg.stop,
          })),
        );

        const item: KillVideoQueueItem = {
          uuid: crypto.randomUUID(),
          width,
          height,
          fps,
          segments,
          audioSegmentIndex,
        };

        VideoProcessQueue.getInstance().queueCreateKillVideo(item);
      },
    );

    // Listens for a manual recording being started via the button. The
    // hotkey listener is handled separately.
    ipcMain.on('toggleManualRecording', async () => {
      if (!this.cfg.get('manualRecord')) {
        // Manual recording is not enabled.
        return;
      }

      if (!this.poller.isWowRunning()) {
        console.warn('[Manager] WoW not running when manual hotkey pressed');
        return;
      }

      if (this.recorder.obsState !== ERecordingState.Recording) {
        console.warn('[Manager] Recorder not ready when manual hotkey pressed');
        return;
      }

      LogHandler.handleManualRecordingHotKey();
    });

    // Handles a click of the force stop button.
    ipcMain.on('forceStopRecording', async () => {
      LogHandler.forceEndActivity();
    });

    /**
     * Get the next key pressed by the user. This can be modifier keys, so if
     * you want to catch the next non-modifier key you may need to call this
     * a few times back to back. The event returned includes modifier details.
     *
     * Probably should rename the PTTKeyPressEvent, it's generic and not
     * specific to Push to Talk, it's just like that for historical reasons.
     */
    ipcMain.handle(
      'getNextKeyPress',
      async (): Promise<PTTKeyPressEvent | null> => {
        this.cancelKeyCapture?.();
        this.manualHotKeyDisabled = true;
        const capture = nextInputPressPromise();
        this.cancelKeyCapture = capture.cancel;
        try {
          return await capture.promise;
        } finally {
          if (this.cancelKeyCapture === capture.cancel) {
            this.cancelKeyCapture = null;
            this.manualHotKeyDisabled = false;
          }
        }
      },
    );

    ipcMain.on('refreshCombatLogStatus', () => {
      this.refreshCombatLoggingStatus();
    });

    /**
     * Manually start/stop recording. Being careful with the logs here as
     * some of this is very spammy as it fires on every key press.
     */
    uIOhook.on('keydown', (event: UiohookKeyboardEvent) => {
      if (this.manualHotKeyDisabled) {
        // This user is updating their settings. Don't do anything.
        return;
      }

      if (!this.cfg.get('manualRecord')) {
        // Manual recording is not enabled.
        return;
      }

      if (!isManualRecordHotKey(event)) {
        // It's not the manual record hotkey.
        return;
      }

      if (!this.poller.isWowRunning()) {
        console.warn('[Manager] WoW not running when manual hotkey pressed');
        return;
      }

      if (this.recorder.obsState !== ERecordingState.Recording) {
        console.warn('[Manager] Recorder not ready when manual hotkey pressed');
        return;
      }

      LogHandler.handleManualRecordingHotKey();
    });

    // If Windows is going to sleep, we don't want to confuse OBS. It would be
    // unusual for someone to sleep windows while WoW is open AND while in an
    // activity, all we can do is drop the activity and stop the recorder.
    powerMonitor.on('suspend', async () => {
      console.info('[Manager] Detected Windows is going to sleep.');
      LogHandler.dropActivity();
      this.poller.stop();
      await this.recorder.forceStop(false); // No timeout on this.
    });

    powerMonitor.on('resume', async () => {
      console.info('[Manager] Detected Windows waking up from a sleep.');
      await this.recorder.forceStop(true);
      this.poller.start();
    });
  }
}
