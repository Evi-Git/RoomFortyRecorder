import type ChallengeModeDungeon from '../../activitys/ChallengeModeDungeon';
import LogHandler from '../../parsing/LogHandler';
import RetailLogHandler from '../../parsing/RetailLogHandler';
import { VideoCategory } from '../../types/VideoCategory';
import {
  isTestStart,
  runRetailRecordingTest,
} from '../../utils/testButtonUtils';

// Stopping the recorder takes a moment, like OBS.
const STOP_MS = 300;
const wait = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

const mockConfig: Record<string, unknown> = {};

jest.mock('../../main/Recorder', () => ({
  __esModule: true,
  default: {
    getInstance: () => ({
      startRecording: () => Promise.resolve(),
      stop: () => wait(STOP_MS),
      startBuffer: () => Promise.resolve(),
      getAndClearLastFile: () => 'test.mp4',
    }),
  },
}));
jest.mock('../../main/VideoProcessQueue', () => ({
  __esModule: true,
  default: { getInstance: () => ({ queueVideo: jest.fn() }) },
}));
jest.mock('../../main/PullDesk', () => ({
  __esModule: true,
  default: {
    getInstance: () => ({ onLogLine: jest.fn(), reportBossPercent: jest.fn() }),
  },
}));
jest.mock('../../main/main', () => ({ playSoundAlert: jest.fn() }));
jest.mock('../../main/util', () => ({
  emitErrorReport: jest.fn(),
  getSortedFiles: () => Promise.resolve([]),
  refreshInstantReplayState: jest.fn(),
}));
jest.mock('../../utils/configUtils', () => ({
  allowRecordCategory: () => true,
}));
jest.mock('../../config/ConfigService', () => ({
  __esModule: true,
  default: {
    getInstance: () => ({ get: (key: string) => mockConfig[key] ?? '' }),
  },
}));
jest.mock('../../utils/Poller', () => ({
  __esModule: true,
  default: { getInstance: () => ({ isWowRunning: () => true }) },
}));

const stamp = () => {
  const now = new Date();
  const ms = String(now.getMilliseconds()).padStart(3, '0');
  return `${now.getMonth() + 1}/${now.getDate()} ${now.toLocaleTimeString('en-GB')}.${ms}`;
};

describe('recording test', () => {
  let handler: RetailLogHandler;

  const startTest = (endTest = true, category = VideoCategory.Raids) =>
    runRetailRecordingTest(category, handler.combatLogWatcher, endTest, {
      busy: () => LogHandler.busy,
      start: () => LogHandler.activity?.startDate,
    });
  const pullRealBoss = () =>
    handler.combatLogWatcher.handleLogLine(
      `${stamp()}  ENCOUNTER_START,3009,"Real Boss",16,20,2769`,
    );
  const seconds = (n: number) => jest.advanceTimersByTimeAsync(n * 1000);
  const recording = () =>
    (LogHandler.activity as unknown as { encounterID?: number } | undefined)
      ?.encounterID;

  beforeEach(() => {
    jest.useFakeTimers();
    delete mockConfig.minKeystoneLevel;
    ['info', 'debug', 'warn', 'error'].forEach((level) =>
      jest.spyOn(console, level as 'info').mockImplementation(() => {}),
    );
    LogHandler.setStateChangeCallback(() => {});
    handler = new RetailLogHandler('');
  });

  afterEach(() => {
    LogHandler.dropActivity();
    handler.destroy();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test('ends on its own after 20 seconds', async () => {
    startTest();
    await seconds(1);
    expect(recording()).toBe(9999);
    await seconds(20);
    expect(recording()).toBeUndefined();
  });

  test('only the recording a test started is called a test', async () => {
    const isTest = () => isTestStart(LogHandler.activity!.startDate.getTime());
    startTest();
    await seconds(1);
    expect(isTest()).toBe(true);
    pullRealBoss();
    await seconds(1);
    expect(isTest()).toBe(false);
  });

  test('a boss pulled during the test is recorded to its own end', async () => {
    startTest();
    await seconds(5);
    pullRealBoss();
    await seconds(1);
    expect(recording()).toBe(3009);
    await seconds(60);
    expect(recording()).toBe(3009);
  });

  test('Force Stop ends it at once, and a pull right after is kept', async () => {
    startTest();
    await seconds(3);
    const stopped = LogHandler.forceEndActivity();
    expect(recording()).toBeUndefined();
    pullRealBoss();
    await seconds(60);
    await stopped;
    expect(recording()).toBe(3009);
  });

  test('another test can start after one was stopped, or never ends', async () => {
    startTest();
    await seconds(3);
    await Promise.all([LogHandler.forceEndActivity(), seconds(1)]);
    startTest(false);
    await seconds(60);
    expect(recording()).toBe(9999);
    await Promise.all([LogHandler.forceEndActivity(), seconds(1)]);
    startTest();
    await seconds(1);
    expect(recording()).toBe(9999);
  });

  test('a test asked for while the last recording is wrapped up does not start', async () => {
    startTest();
    await seconds(3);
    const stopped = LogHandler.forceEndActivity();
    // The recorder is still stopping: a test now would lose its end line.
    startTest();
    expect(recording()).toBeUndefined();
    await seconds(1);
    await stopped;
    expect(recording()).toBeUndefined();
    startTest();
    await seconds(1);
    expect(recording()).toBe(9999);
    await seconds(20);
    expect(recording()).toBeUndefined();
  });

  test('a test that was never recorded leaves a real key alone', async () => {
    mockConfig.minKeystoneLevel = 20; // the test key is lower
    startTest(false, VideoCategory.MythicPlus);
    await seconds(1);
    expect(LogHandler.activity).toBeUndefined();

    // It has no end of its own, but doesn't block this one either.
    const sent = jest.spyOn(handler.combatLogWatcher, 'handleLogLine');
    startTest(true, VideoCategory.MythicPlus);
    expect(sent).toHaveBeenCalled();
    await seconds(2);
    handler.combatLogWatcher.handleLogLine(
      `${stamp()}  CHALLENGE_MODE_START,"Real Key",2520,405,22,[10,11,124]`,
    );
    await seconds(60);
    expect(LogHandler.activity?.category).toBe(VideoCategory.MythicPlus);
  });

  test("a key in a dungeon we don't know yet is recorded, without chests", async () => {
    handler.combatLogWatcher.handleLogLine(
      `${stamp()}  CHALLENGE_MODE_START,"Thraegar's Stand",3062,99999,22,[10,11,124]`,
    );
    await seconds(1);
    const key = LogHandler.activity as ChallengeModeDungeon;
    expect(key?.category).toBe(VideoCategory.MythicPlus);
    expect(key.dungeonName).toBe("Thraegar's Stand");
    key.CMDuration = 1500;
    expect(key.upgradeLevel).toBeUndefined();
  });

  test("a boss we don't know doesn't end the key, a raid boss does", async () => {
    handler.combatLogWatcher.handleLogLine(
      `${stamp()}  CHALLENGE_MODE_START,"A new dungeon",99998,99999,22,[10,11,124]`,
    );
    await seconds(60);
    handler.combatLogWatcher.handleLogLine(
      `${stamp()}  ENCOUNTER_START,99997,"A new boss",8,5,99998`,
    );
    await seconds(1);
    const key = LogHandler.activity as ChallengeModeDungeon;
    expect(key?.category).toBe(VideoCategory.MythicPlus);

    handler.combatLogWatcher.handleLogLine(
      `${stamp()}  ENCOUNTER_START,99996,"A raid boss",16,20,99995`,
    );
    await seconds(1);
    expect(LogHandler.activity).not.toBe(key);
  });
});
