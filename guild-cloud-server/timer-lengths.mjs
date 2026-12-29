// [RoomFortyRecorder] Timer lengths: what the addon saw of each pull's boss
// timers, kept per boss, and what that teaches (timer-lengths-learn.mjs).
//
//   POST /api/guild/:guild/timers/lengths   (member) { v: 1, pulls }
//                                            -> { saved, known, skipped }
//
// Wire shapes: tools/addon/timer-lengths.contract.json. Docs: docs/AddonSync.md.
//
// Stored in <storage>/addon/timer-lengths/<encounterId>-<difficultyId>.json as
// { v, pulls }: no Discord ids, no names. Twenty raiders send the same pull
// after a raid night; it is kept once.

import fsp from 'node:fs/promises';
import path from 'node:path';
import { writeJsonSafe } from './safe-json.mjs';
import { learnTimers } from './timer-lengths-learn.mjs';

export const BODY_LIMIT = 1024 * 1024;
export const MAX_PULLS_PER_POST = 20;
export const MAX_TIMERS = 300;
/** Pulls kept per boss and difficulty. */
export const KEEP_PULLS = 80;
/** Boss and difficulty entries in one bundle. */
export const MAX_BUNDLE_KEYS = 40;
/** Boss files kept at all, so made-up boss numbers can't fill the disk. */
const MAX_FILES = 200;
// Two raiders' records of one pull.
const SAME_START = 5;
const SAME_LENGTH = 3;
// A raider's record and the guild's recorded pull (the log uses the PC clock).
const MATCH_START = 120;
const MATCH_LENGTH = 2;
/** A pull still without a log is looked for again this much later... */
const RECHECK_MS = 5 * 60 * 1000;
/** ...until it is this old: a pull nobody recorded never gets one. */
const RECHECK_SECONDS = 24 * 60 * 60;
/** Boss files one bundle looks at, whether they taught anything or not. */
const MAX_BUNDLE_READ = MAX_BUNDLE_KEYS * 2;
const MAX_CACHED_TIMELINES = 600;

const FILE = /^(\d{1,7})-(1[4-7])\.json$/;

const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const within = (v, min, max) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;

const isTimer = (t) =>
  Array.isArray(t) && t.length === 4 && within(t[0], -5, 3700) && within(t[1], 0, 900) && t[1] > 0 && within(t[2], -5, 3700) && [1, 2, 3].includes(t[3]);

/** A posted pull as it is stored (plus its boss), or null when it can't be used. */
export const cleanPull = (raw, nowMs = Date.now()) => {
  if (!isPlain(raw)) return null;
  const { encounterId, difficultyId, startedAt, seconds, kill, build, bossMod, timers } = raw;
  if (!Number.isInteger(encounterId) || !within(encounterId, 1, 9999999)) return null;
  if (!Number.isInteger(difficultyId) || !within(difficultyId, 14, 17)) return null;
  if (!within(startedAt, 1.6e9, nowMs / 1000 + 86400) || !within(seconds, 20, 3600)) return null;
  if (!Array.isArray(timers) || !timers.length || timers.length > MAX_TIMERS || !timers.every(isTimer)) return null;
  return {
    key: `${encounterId}-${difficultyId}`,
    pull: {
      startedAt,
      seconds,
      kill: kill === true,
      build: typeof build === 'string' ? build.slice(0, 32) : '',
      bossMod: bossMod === true,
      timers: timers.map((t) => [...t]),
    },
  };
};

const casts = (pull) => pull.timers.filter((t) => t[3] === 1).length;

/** Adds `pull` to a boss's stored pulls. True when the list changed. */
const merge = (pulls, pull) => {
  const at = pulls.findIndex((p) => Math.abs(p.startedAt - pull.startedAt) <= SAME_START && Math.abs(p.seconds - pull.seconds) <= SAME_LENGTH);
  if (at >= 0) {
    if (casts(pull) <= casts(pulls[at])) return false;
    pulls[at] = pull;
  } else pulls.push(pull);
  pulls.sort((a, b) => b.startedAt - a.startedAt);
  pulls.length = Math.min(pulls.length, KEEP_PULLS);
  return pulls.includes(pull);
};

const fits = (pull, p) =>
  (p.result === 'kill') === pull.kill &&
  Math.abs(p.startedAt / 1000 - pull.startedAt) <= MATCH_START &&
  Math.abs(p.duration - pull.seconds) <= MATCH_LENGTH;

/**
 * For each stored pull the recorded pull (pulldesk pullsFor) it is, or null. Only
 * where nothing else fits, on either side: how far off the recorder's clock was
 * isn't known, so with two the closest may be the pull before.
 */
export const matchPulls = (pulls, recorded) => {
  const found = pulls.map((pull) => recorded.filter((p) => fits(pull, p)));
  const claims = new Map(); // recorded pull id -> how many stored pulls fit it
  for (const p of found.flat()) claims.set(p.id, (claims.get(p.id) ?? 0) + 1);
  return found.map((near) => (near.length === 1 && claims.get(near[0].id) === 1 ? near[0] : null));
};

/**
 * @param {object} options
 * @param {string} options.storage the server's storage folder
 * @param {() => object} options.pullDesk the pull desk: pullsFor, ready
 * @param {object} options.timelines createBossTimelines(): peek, want, revisionOf, onSaved
 * @param {() => void} [options.onChange] what was learned may have changed
 * @param {() => number} [options.now]
 * @param {(line: string) => void} [options.log]
 */
export const createTimerLengths = ({ storage, pullDesk, timelines, onChange = () => {}, now = Date.now, log = (line) => console.log(line) } = {}) => {
  const dir = path.join(storage, 'addon', 'timer-lengths');

  // ---- The boss files -----------------------------------------------------------
  const files = new Map(); // key -> Promise<{ pulls, rev }>
  let known = null; // Promise<Set<key>> with a file
  const keys = () => {
    known ??= fsp.readdir(dir).then(
      (names) => new Set(names.filter((n) => FILE.test(n)).map((n) => n.slice(0, -5))),
      () => new Set(),
    );
    return known;
  };
  const load = (key) => {
    if (!files.has(key)) {
      const read = fsp.readFile(path.join(dir, `${key}.json`), 'utf8').then(
        (text) => {
          try {
            const pulls = JSON.parse(text)?.pulls;
            return { pulls: Array.isArray(pulls) ? pulls.filter((p) => isPlain(p) && Array.isArray(p.timers)) : [], rev: 0 };
          } catch {
            // Damaged: raiders send their pulls again, so start over.
            return { pulls: [], rev: 0 };
          }
        },
        (error) => {
          if (error.code === 'ENOENT') return { pulls: [], rev: 0 };
          files.delete(key);
          throw error;
        },
      );
      files.set(key, read);
    }
    return files.get(key);
  };

  const writing = new Map(); // key -> the last writer's promise
  const alone = async (key, work) => {
    const mine = (writing.get(key) ?? Promise.resolve()).then(work);
    const settled = mine.catch(() => {});
    writing.set(key, settled);
    try {
      return await mine;
    } finally {
      if (writing.get(key) === settled) writing.delete(key);
    }
  };

  /** Merges one boss's posted pulls and writes the file once. */
  const store = (key, incoming) =>
    alone(key, async () => {
      const all = await keys();
      if (!all.has(key) && all.size >= MAX_FILES) return { saved: 0, known: 0, skipped: incoming.length };
      const file = await load(key);
      const pulls = [...file.pulls];
      const saved = incoming.filter((pull) => merge(pulls, pull)).length;
      if (saved) {
        await writeJsonSafe(path.join(dir, `${key}.json`), { v: 1, pulls });
        all.add(key);
        file.pulls = pulls;
        file.rev += 1;
      }
      return { saved, known: incoming.length - saved, skipped: 0 };
    });

  // ---- Learning -------------------------------------------------------------------
  const read = new Map(); // pullId -> { rev, casts, phases }
  const timelineFor = async (pull) => {
    const rev = timelines.revisionOf(pull.id);
    const have = read.get(pull.id);
    if (have && have.rev === rev) return have;
    const found = await timelines.peek(pull);
    if (!found) return null;
    const small = {
      rev: timelines.revisionOf(pull.id),
      casts: found.casts.map((c) => ({ t: c.t, spellId: c.spellId, kind: c.kind, name: found.abilities?.[c.spellId]?.name })),
      phases: found.phases,
    };
    read.delete(pull.id);
    read.set(pull.id, small);
    while (read.size > MAX_CACHED_TIMELINES) read.delete(read.keys().next().value);
    return small;
  };

  /** `before`: the last result for the same stored pulls, or null. */
  const compute = async (key, file, before) => {
    const [encounterId, difficultyId] = key.split('-').map(Number);
    const desk = pullDesk();
    await desk.ready?.();
    const recorded = desk.pullsFor(encounterId, difficultyId);
    const used = new Map(); // recorded pull id -> its timeline's revision
    const learnFrom = [];
    let missing = false;
    const matches = matchPulls(file.pulls, recorded);
    const from = []; // what is learned from, as text
    for (const [i, stored] of file.pulls.entries()) {
      const match = matches[i];
      const recent = now() / 1000 - stored.startedAt < RECHECK_SECONDS;
      if (!match) {
        missing ||= recent;
        continue;
      }
      used.set(match.id, timelines.revisionOf(match.id));
      // eslint-disable-next-line no-await-in-loop -- one small file at a time
      const timeline = await timelineFor(match);
      if (timeline) {
        used.set(match.id, timeline.rev);
        from.push(`${i}:${match.id}:${timeline.rev}`);
        learnFrom.push({ seconds: stored.seconds, timers: stored.timers, casts: timeline.casts, phases: timeline.phases });
      } else if (match.hasFull) {
        // Wipes have no timeline until someone asks: build it while the log is there.
        missing = true;
        timelines.want(match);
      } else {
        // The full log comes after the pull itself; an old pull's is gone.
        missing ||= recent;
      }
    }
    // Learning takes a while with many pulls: only when there is something new.
    const basis = from.join(' ');
    return { entry: before?.basis === basis ? before.entry : learnTimers(learnFrom), basis, used, missing };
  };

  const cache = new Map(); // key -> { rev, at, result: Promise }
  const learned = async (key) => {
    const file = await load(key);
    const have = cache.get(key);
    let before = null;
    if (have && have.rev === file.rev) {
      const result = await have.result;
      const stale = (result.missing && now() - have.at >= RECHECK_MS) || [...result.used].some(([id, rev]) => timelines.revisionOf(id) !== rev);
      if (!stale) return result;
      // Someone else started the new computation while this one waited.
      if (cache.get(key) !== have) return cache.get(key).result;
      before = result;
    }
    const next = { rev: file.rev, at: now(), result: compute(key, file, before) };
    next.result.catch(() => {
      if (cache.get(key) === next) cache.delete(key);
    });
    cache.set(key, next);
    return next.result;
  };

  const stopListening = timelines.onSaved?.((pullId) => {
    Promise.all([...cache.values()].map((c) => c.result.catch(() => null)))
      .then((results) => {
        if (results.some((r) => r?.used.has(pullId))) onChange();
      })
      .catch(() => {});
  });

  /** The bundle's `timerLengths`: the bosses raided last, with something learned. */
  const bundlePart = async () => {
    const newest = [];
    for (const key of await keys()) {
      // eslint-disable-next-line no-await-in-loop -- in memory after the first time
      const { pulls } = await load(key);
      newest.push([key, pulls[0]?.startedAt ?? 0]);
    }
    newest.sort((a, b) => b[1] - a[1]);
    const found = [];
    for (const [key] of newest.slice(0, MAX_BUNDLE_READ)) {
      if (found.length >= MAX_BUNDLE_KEYS) break;
      try {
        // eslint-disable-next-line no-await-in-loop -- cached, computed one boss at a time
        const { entry } = await learned(key);
        if (entry.lengths.length || entry.phases.length) found.push([key, entry]);
      } catch (error) {
        log(`[timer-lengths] ${key}: ${error?.message || error}`);
      }
    }
    return Object.fromEntries(found.sort((a, b) => (a[0] < b[0] ? -1 : 1)));
  };

  /** At server start: reads and learns now, so the first bundle doesn't wait for it. */
  const warm = async () => {
    try {
      await bundlePart();
    } catch (error) {
      log(`[timer-lengths] ${error?.message || error}`);
    }
  };

  /** Stores posted pulls. Returns { saved, known, skipped }. */
  const add = async (pulls) => {
    const byBoss = new Map();
    const total = { saved: 0, known: 0, skipped: 0 };
    for (const raw of pulls) {
      const clean = cleanPull(raw, now());
      if (!clean) total.skipped += 1;
      else {
        if (!byBoss.has(clean.key)) byBoss.set(clean.key, []);
        byBoss.get(clean.key).push(clean.pull);
      }
    }
    for (const [key, incoming] of byBoss) {
      // eslint-disable-next-line no-await-in-loop -- a handful of bosses
      const done = await store(key, incoming);
      total.saved += done.saved;
      total.known += done.known;
      total.skipped += done.skipped;
      // Learned right away, so missing timelines are built while logs exist.
      if (done.saved) learned(key).catch((error) => log(`[timer-lengths] ${key}: ${error?.message || error}`));
    }
    if (total.saved) onChange();
    return total;
  };

  /** io: { json, fail, readBody }. */
  const handle = async (req, res, rest, { json, fail, readBody }) => {
    if (!(rest.length === 1 && rest[0] === 'lengths')) return fail(res, 404, 'Unknown API route');
    if (req.method !== 'POST') return fail(res, 405, 'Method not allowed');
    try {
      const body = await readBody(req, BODY_LIMIT);
      if (!isPlain(body) || body.v !== 1 || !Array.isArray(body.pulls) || body.pulls.length > MAX_PULLS_PER_POST) {
        return fail(res, 400, `Send { "v": 1, "pulls": [ up to ${MAX_PULLS_PER_POST} ] }.`);
      }
      return json(res, 200, await add(body.pulls));
    } catch (error) {
      if (error?.expose && error.status) return fail(res, error.status, error.message);
      log(`[timer-lengths] ${error?.message || error}`);
      return fail(res, 500, 'Could not save the timer lengths');
    }
  };

  return { handle, add, bundlePart, warm, learned, close: () => stopListening?.() };
};
