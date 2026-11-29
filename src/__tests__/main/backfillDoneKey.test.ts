import {
  UNECHOED_RECHECK_MS,
  doneKey,
  markerFor,
  needsCheck,
  rulesApplied,
  unechoedKey,
} from '../../main/backfillDoneKey';

const file = { name: 'a.txt', size: 100, modified: 5000.4 };
const now = 10_000_000_000;

test('rulesApplied: only a server that echoes our rules or newer', () => {
  expect(rulesApplied(undefined, 1)).toBe(false);
  expect(rulesApplied(0, 1)).toBe(false);
  expect(rulesApplied(1, 1)).toBe(true);
  expect(rulesApplied(2, 1)).toBe(true);
});

test('the marker includes the rules version, so a bump checks the file again', () => {
  const marker = markerFor(file, 1, true);
  expect(marker).toBe(doneKey(file, 1));
  expect(needsCheck(marker, file, 1, now, undefined)).toBe(false);
  expect(needsCheck(marker, file, 2, now, undefined)).toBe(true);
  expect(needsCheck(marker, { ...file, size: 101 }, 1, now, undefined)).toBe(
    true,
  );
  expect(needsCheck(undefined, file, 1, now, undefined)).toBe(true);
});

test('a file checked against a server that ignores rules is looked at again later, not every run', () => {
  const marker = markerFor(file, 1, false);
  expect(marker).toBe(unechoedKey(file));
  expect(marker).not.toBe(doneKey(file, 1));
  // Just checked: leave it for now.
  expect(needsCheck(marker, file, 1, now, now - 60_000)).toBe(false);
  // Long enough ago, or after an app restart (no time kept): check it.
  expect(needsCheck(marker, file, 1, now, now - UNECHOED_RECHECK_MS - 1)).toBe(
    true,
  );
  expect(needsCheck(marker, file, 1, now, undefined)).toBe(true);
  // A marker from a file that has since changed is checked.
  expect(needsCheck(marker, { ...file, size: 5 }, 1, now, now)).toBe(true);
});
