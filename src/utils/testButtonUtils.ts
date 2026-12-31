import { VideoCategory } from '../types/VideoCategory';
import Poller from './Poller';
import { testDataRaid, testDataDungeon } from './testButtonData';
import LogLine from '../parsing/LogLine';
import type CombatLogWatcher from '../parsing/CombatLogWatcher';

let testRunning = false;
let endTimer: ReturnType<typeof setTimeout> | undefined;

const sendTestCombatLogLine = (
  watcher: CombatLogWatcher,
  line: string,
): void => {
  console.debug(
    '[test] Sending test combat log line to the Combat Log Parser',
    line,
  );

  watcher.handleLogLine(line);
};

/**
 * Return a combatlog formatted timestamp representing the current date/time
 * adjusted acording to `seconds` (which can be negative).
 */
const getAdjustedDate = (seconds = 0): string => {
  const now = new Date(new Date().getTime() + seconds * 1000);
  return `${now.getMonth() + 1}/${now.getDate()} ${now.toLocaleTimeString(
    'en-GB',
  )}.${now.getMilliseconds().toString().padStart(3, '0')}`;
};

/**
 * Forget a running test: its end line is never sent, so it can't end a real
 * pull that starts in the meantime, and the next test can run straight away.
 * LogHandler calls this whenever an activity ends, whatever ended it.
 */
export const cancelRetailRecordingTest = () => {
  clearTimeout(endTimer);
  endTimer = undefined;
  testRunning = false;
};

/** The start of the last test's activity. No pull starts on the same ms. */
let lastTestStart: number | undefined;

export const isTestStart = (start: number) => start === lastTestStart;

/**
 * Function to invoke if the user clicks the "run a test" button
 * in the GUI. Uses sample retail raid and Mythic+ log lines.
 *
 * `recording.busy` is true during a recording and until it is wrapped up: a
 * test started then would be cancelled with it (cancelRetailRecordingTest) and
 * never end by itself.
 *
 * `recording.start` returns when the current recording's activity started. The
 * end line is only sent while that is the test itself: the test may never have
 * been recorded (e.g. its key is below the minimum level), and a real pull may
 * be running by then.
 */
export const runRetailRecordingTest = (
  category: VideoCategory,
  watcher: CombatLogWatcher,
  endTest: boolean,
  recording: { busy: () => boolean; start: () => Date | undefined },
) => {
  console.info('[test] User pressed the test button!');

  if (!endTest) {
    console.info(
      '[test] The test will NOT end on its own and needs to be stopped manually.',
    );
  }

  if (testRunning) {
    console.info('[test] Test already running, not starting test.');
    return;
  }

  if (recording.busy()) {
    console.info('[test] Still recording, not starting test.');
    return;
  }

  if (!Poller.getInstance().isWowRunning()) {
    console.info("[test] WoW isn't running, not starting test.");
    return;
  }

  console.info('[test] WoW is running, starting test.');
  testRunning = true;
  const startDate = getAdjustedDate();
  // The start an activity made from these lines gets.
  const testStart = new LogLine(`${startDate}  TEST`).date().getTime();
  lastTestStart = testStart;
  let testLines: string[];
  let testDuration = 5;

  // We need to use slice here or we end up with a reference and we lose a
  // line on each subsequent .pop() and click of the test button.
  if (category === VideoCategory.Raids) {
    // Run a longer test as the default is to throw away a raid encounter < 15s.
    testDuration = 20;
    testLines = testDataRaid.slice();
  } else if (category === VideoCategory.MythicPlus) {
    testLines = testDataDungeon.slice();
  } else {
    testLines = [];
  }

  const endDate = getAdjustedDate(testDuration);
  const testEndLine = `${endDate}  ${testLines[testLines.length - 1]}`;
  testLines.pop();

  testLines.forEach((line) => {
    const lineWithDate = `${startDate}  ${line}`;
    sendTestCombatLogLine(watcher, lineWithDate);
  });

  if (!endTest) {
    // Nothing left to send, so nothing that should block the next test.
    testRunning = false;
    return;
  }

  endTimer = setTimeout(() => {
    testRunning = false;

    if (recording.start()?.getTime() === testStart) {
      sendTestCombatLogLine(watcher, testEndLine);
    }
  }, testDuration * 1000);
};
