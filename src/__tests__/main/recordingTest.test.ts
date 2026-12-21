import type CombatLogWatcher from '../../parsing/CombatLogWatcher';
import { VideoCategory } from '../../types/VideoCategory';
import {
  cancelRetailRecordingTest,
  runRetailRecordingTest,
} from '../../utils/testButtonUtils';

jest.mock('../../utils/Poller', () => ({
  __esModule: true,
  default: { getInstance: () => ({ isWowRunning: () => true }) },
}));

describe('recording test', () => {
  const handleLogLine = jest.fn();
  const watcher = { handleLogLine } as unknown as CombatLogWatcher;
  const lines = () => handleLogLine.mock.calls.map(([line]) => String(line));
  const ends = () => lines().filter((l) => l.includes('ENCOUNTER_END'));

  beforeEach(() => {
    jest.useFakeTimers();
    handleLogLine.mockClear();
  });

  afterEach(() => {
    cancelRetailRecordingTest();
    jest.useRealTimers();
  });

  test('ends on its own after 20 seconds', () => {
    runRetailRecordingTest(VideoCategory.Raids, watcher);
    expect(ends()).toHaveLength(0);
    jest.advanceTimersByTime(20000);
    expect(ends()).toHaveLength(1);
  });

  test('a stopped test never sends its end line, and another can start', () => {
    runRetailRecordingTest(VideoCategory.Raids, watcher);
    const started = lines().length;
    cancelRetailRecordingTest();
    jest.advanceTimersByTime(60000);
    expect(lines()).toHaveLength(started);

    runRetailRecordingTest(VideoCategory.Raids, watcher);
    expect(lines()).toHaveLength(started * 2);
  });

  test('stopping a test that never ends by itself frees the next one', () => {
    runRetailRecordingTest(VideoCategory.Raids, watcher, false);
    const started = lines().length;
    runRetailRecordingTest(VideoCategory.Raids, watcher);
    expect(lines()).toHaveLength(started);
    cancelRetailRecordingTest();
    runRetailRecordingTest(VideoCategory.Raids, watcher);
    expect(lines()).toHaveLength(started * 2);
  });
});
