// [RoomFortyRecorder] Pace: how much health the boss had in our last kill and
// in our best pull, for the bar the addon draws during a pull.
//
// Shape: tools/addon/pace-contract.json. Docs: docs/AddonSync.md ("pace").
//
// The line itself is in each pull's report (`pace`, pulldesk-analyze.mjs). This
// picks the two pulls per boss and difficulty, and has reports from before the
// line existed get theirs, once, while their logs are still here.

/** Boss and difficulty entries in one bundle: the ones we pulled last. */
export const MAX_BUNDLE_KEYS = 40;
/** Between two older pulls, and between two looks at a busy server. */
const PAUSE_MS = 250;
const WAIT_MS = 2000;
const DIFFICULTIES = new Set([14, 15, 16]);
/** Encounter ids without a bar: in game, their first boss frame is not the boss. */
const LEFT_OUT = new Set();

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const isKill = (pull) => pull.result === 'kill';
// `startedAt` is from a raider's PC, `createdAt` from ours when the pull had
// ended: the earlier one, or a clock days ahead has the last kill for days.
const startOf = (pull) => Math.min(pull.startedAt, pull.createdAt);
const newest = (a, b) => startOf(b) - startOf(a);
const keyOf = (pull) => `${pull.encounterId}-${pull.difficultyId}`;

/**
 * The last kill and the best pull per boss and difficulty.
 * @param {object[]} pulls the pull desk's pullsFor(): ours only, no imports
 * @returns {{ key: string, npc: number, kill: object | null, best: object | null, left: number }[]}
 */
export const pickPulls = (pulls) => {
  const groups = new Map();
  for (const pull of [...pulls].sort(newest)) {
    if (pull.reset || !pull.pace || !DIFFICULTIES.has(pull.difficultyId) || LEFT_OUT.has(pull.encounterId)) continue;
    if (!groups.has(keyOf(pull))) groups.set(keyOf(pull), []);
    groups.get(keyOf(pull)).push(pull);
  }
  const picks = [];
  for (const [key, group] of groups) {
    const kills = group.filter(isKill);
    const wipes = group.filter((pull) => !isKill(pull));
    // The longest kill says who the boss is and whether there are several, or
    // before the first one the longest wipe: a short pull may see only an add,
    // or too few big adds to know them for adds.
    const longest = (list) => [...list].sort((a, b) => b.duration - a.duration)[0];
    const judges = (kills.length ? kills : wipes).filter((pull) => pull.pace.bosses);
    const judge = longest(judges);
    if (judge?.pace.bosses !== 1) continue;
    if (!kills.length) {
      // One wipe that saw no boss says nothing, unless all that did see one were short.
      if (judge.duration < longest(wipes).duration / 2) continue;
      // Nor does the longest when it missed the second boss that most of the long ones saw.
      const long = judges.filter((pull) => pull.duration >= judge.duration / 2);
      if (long.filter((pull) => pull.pace.bosses > 1).length > long.length / 2) continue;
    }
    const ofBoss = (pull) => pull.pace.bosses === 1 && pull.pace.npc === judge.pace.npc;
    // Where the boss gets a second health bar (a rebirth), only the app's own
    // percent says how far a pull got.
    const byApp = group.some((pull) => ofBoss(pull) && pull.pace.healed);
    const leftIn = (pull) => (byApp && Number.isFinite(pull.bossPercent) ? Math.round(pull.bossPercent * 10) : pull.pace.left);
    let best = null;
    for (const pull of wipes.filter(ofBoss)) {
      const less = best ? leftIn(best) - leftIn(pull) : 1;
      if (less > 0 || (less === 0 && pull.duration > best.duration)) best = pull;
    }
    picks.push({ key, npc: judge.pace.npc, kill: kills.find(ofBoss) ?? null, best, left: best ? leftIn(best) : 0 });
  }
  // Groups are in the order of their newest pull.
  return picks.slice(0, MAX_BUNDLE_KEYS).sort((a, b) => (a.key < b.key ? -1 : 1));
};

/** Older pulls in the order to read them: of each boss first the last kill and the best wipe. */
const inTurns = (pulls) => {
  const wipes = pulls.filter((pull) => !isKill(pull));
  wipes.sort((a, b) => (a.bossPercent ?? 100) - (b.bossPercent ?? 100) || b.duration - a.duration);
  const count = new Map();
  return [...pulls.filter(isKill).sort(newest), ...wipes]
    .map((pull) => {
      const key = `${keyOf(pull)}-${pull.result}`;
      count.set(key, (count.get(key) ?? 0) + 1);
      return { id: pull.id, turn: count.get(key) };
    })
    .sort((a, b) => a.turn - b.turn);
};

/**
 * @param {object} options
 * @param {() => object} options.pullDesk the pull desk: ready, busy, pullsFor, withoutPace, addPace, paceLine
 * @param {() => void} [options.onChange] the bundle's `pace` is not what it was
 * @param {number} [options.pauseMs]
 * @param {number} [options.waitMs]
 * @param {(line: string) => void} [options.log]
 */
export const createPace = ({ pullDesk, onChange = () => {}, pauseMs = PAUSE_MS, waitMs = WAIT_MS, log = (line) => console.log(line) } = {}) => {
  // A pull's note is a new object whenever it is analyzed again.
  const lines = new WeakMap(); // pull.pace -> its report's line
  const lineOf = async (pull) => {
    if (!lines.has(pull.pace)) {
      const line = await pullDesk().paceLine(pull.id);
      if (!line) return null;
      lines.set(pull.pace, line);
    }
    return lines.get(pull.pace);
  };

  /** The bundle's `pace`. */
  const bundlePart = async () => {
    const unread = new Set(); // ids whose report can't be read: the next best stands in
    for (;;) {
      const before = unread.size;
      const part = {};
      const entryOf = async (pull, more = {}) => {
        const hp = await lineOf(pull);
        if (!hp) unread.add(pull.id);
        return { at: Math.round(startOf(pull) / 1000), seconds: Math.round(pull.duration), ...more, hp };
      };
      for (const { key, npc, kill, best, left } of pickPulls(pullDesk().pullsFor().filter((pull) => !unread.has(pull.id)))) {
        part[key] = { npc };
        // eslint-disable-next-line no-await-in-loop -- two small reads a boss, in memory after the first time
        if (kill) part[key].kill = await entryOf(kill);
        // eslint-disable-next-line no-await-in-loop -- as above
        if (best) part[key].best = await entryOf(best, { left });
      }
      if (unread.size === before) return part;
    }
  };

  let told = null; // the part everyone was last told of, as text
  let asking = Promise.resolve();
  /** Pulls came in or changed: `onChange` only when the bundle's part did. The first call just looks. */
  const changed = () => {
    asking = asking
      .then(async () => {
        const part = JSON.stringify(await bundlePart());
        if (told !== null && part !== told) onChange();
        told = part;
      })
      .catch((error) => log(`[pace] ${error?.message || error}`));
    return asking;
  };

  let closed = false;
  let running = null;
  const pass = async () => {
    const desk = pullDesk();
    await desk.ready?.();
    const todo = inTurns(desk.withoutPace());
    if (!todo.length) return;
    log(`[pace] Reading the boss's health in ${todo.length} older pulls`);
    let turn = 1;
    for (const next of todo) {
      // What most bosses will show is there.
      if (turn === 1 && next.turn > 1) changed();
      turn = next.turn;
      // Whatever else needs the analysis worker goes first.
      // eslint-disable-next-line no-await-in-loop -- one pull at a time
      while (!closed && desk.busy()) await sleep(waitMs);
      if (closed) return;
      // eslint-disable-next-line no-await-in-loop -- one pull at a time
      await desk.addPace(next.id);
      // eslint-disable-next-line no-await-in-loop -- one pull at a time
      await sleep(pauseMs);
    }
    await changed();
    log('[pace] Done reading older pulls');
  };
  /** Gives older reports their line. One run at a time; nothing to do once all have it. */
  const catchUp = () => {
    running ??= pass()
      .catch((error) => log(`[pace] ${error?.message || error}`))
      .finally(() => {
        running = null;
      });
    return running;
  };

  return {
    bundlePart,
    changed,
    catchUp,
    close: () => {
      closed = true;
    },
  };
};
