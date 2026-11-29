/**
 * [RoomFortyRecorder] The automatic backfill's "this file was checked" marker.
 * Pure (no Electron) so it can be tested.
 *
 * The marker holds the capture version, the file's size and time, and the
 * meters rules version, so a bump of either checks every recent file again.
 * A server older than the rules version doesn't echo the rules it applied; a
 * file checked against one gets the marker without them, which is looked at
 * again after a while, once the server has been updated.
 */

export type DoneFile = { name: string; size: number; modified: number };

// Bump to check every recent file again after the capture rules change
// (2: flex Mythic pulls were skipped before).
// 3: re-send last week's pulls with the app's meters (1.9.30).
// 5: meters v4, counted like the Logs page (1.9.88).
export const DONE_VERSION = 5;

// How often a file marked without the rules is looked at again (while the app runs).
export const UNECHOED_RECHECK_MS = 6 * 60 * 60 * 1000;

export const doneKey = (f: DoneFile, rules: number) =>
  `${DONE_VERSION}:${f.size}:${Math.round(f.modified)}:r${rules}`;

export const unechoedKey = (f: DoneFile) =>
  `${DONE_VERSION}:${f.size}:${Math.round(f.modified)}`;

/** Did the server apply our rules version (does it echo one at least as new)? */
export const rulesApplied = (echoed: unknown, rules: number) =>
  typeof echoed === 'number' && echoed >= rules;

/** The marker to write for a checked file. */
export const markerFor = (f: DoneFile, rules: number, applied: boolean) =>
  applied ? doneKey(f, rules) : unechoedKey(f);

/** Does this file still need a check? `checkedAt`: when it was last checked here. */
export const needsCheck = (
  marker: string | undefined,
  f: DoneFile,
  rules: number,
  now: number,
  checkedAt: number | undefined,
) =>
  marker !== doneKey(f, rules) &&
  !(marker === unechoedKey(f) && now - (checkedAt ?? 0) < UNECHOED_RECHECK_MS);
