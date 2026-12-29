// [RoomFortyRecorder] Boss timelines for cooldown plans (WoWUtils wave 2):
// what the boss cast and when, read from one pull's full combat log.
//
// A timeline is built once per pull and kept for good at
// <storage>/pulldesk/timelines/<pullId>.json (small), so it outlives the full
// log, which the daily clean-up deletes after GUILD_CLOUD_PULLDESK_LOG_DAYS
// (that clean-up only touches pulldesk/logs and pulldesk/full).
// Kills get theirs built as soon as their full log arrives, and a start-up
// pass builds the ones that are missing.
//
// GET /api/guild/:guild/plans/timeline?encounterId=&difficultyId=[&pullId=]
// Without pullId: the newest kill at that difficulty that has a timeline or a
// full log.
//
// The reading itself is boss-timeline-extract.mjs; it runs in the analysis
// worker thread (analysis-pool.mjs) so a big log never blocks the server.
import fsp from 'node:fs/promises';
import path from 'node:path';
import { writeJsonSafe } from './safe-json.mjs';
import { ourPhases } from './boss-timeline-extract.mjs';
import { wclDifficulty } from './toplogs.mjs';

/**
 * The saved file's own version. 2 (12-27): casts that last carry `e` and
 * `ticks`. An older file is still good, and all there is once its log is gone.
 */
export const SAVED_V = 2;
/** At most this many pulls are offered for a boss. */
export const MAX_PULLS = 50;
/** Timelines kept in memory (each is a few KB to ~300 KB). */
const MEMORY_TIMELINES = 12;
/** How long a looked-up reference kill (for phases) is trusted. */
const REFERENCE_MS = 10 * 60 * 1000;
/** Tracks read at most, looking for a reference kill. */
const REFERENCE_TRIES = 25;
/** The start-up pass waits for the server to settle. */
const BACKFILL_DELAY_MS = 30 * 1000;

const PULL_ID = /^[A-Za-z0-9_-]{1,64}$/;
const NO_BOSS = 'Pick a boss and difficulty';
const NO_KILL = 'No kill with a full log yet for this boss';
const NO_PULL = 'That pull has no full log or timeline';

const wholeNumber = (value) => {
  if (typeof value !== 'string' || !/^\d{1,9}$/.test(value)) return null;
  const n = Number(value);
  return n >= 1 ? n : null;
};

/**
 * @param {object} options
 * @param {string} options.storage the server's storage folder
 * @param {() => object} options.pullDesk the pull desk (createPullDesk), read late
 * @param {number} [options.backfillDelayMs] wait before the start-up pass (negative: never run it)
 * @param {number} [options.referenceMs] how long a looked-up reference kill (or none) is trusted
 * @param {(line: string) => void} [options.log]
 */
export const createBossTimelines = ({ storage, pullDesk, backfillDelayMs = BACKFILL_DELAY_MS, referenceMs = REFERENCE_MS, log = (line) => console.log(line) } = {}) => {
  const dir = path.join(storage, 'pulldesk', 'timelines');
  const fileOf = (pullId) => path.join(dir, `${pullId}.json`);

  // ---- What is saved -------------------------------------------------------
  // Ids with a timeline file, read from the folder once and kept up to date.
  let savedIds = null;
  const saved = async () => {
    savedIds ??= fsp.readdir(dir).then(
      (names) => new Set(names.filter((n) => n.endsWith('.json')).map((n) => n.slice(0, -5))),
      () => new Set(),
    );
    return savedIds;
  };

  // Counts each write of a pull's timeline, for readers that keep what they
  // made of it (timer-lengths.mjs).
  const revisions = new Map();
  const listeners = new Set();
  const wrote = (pullId) => {
    revisions.set(pullId, (revisions.get(pullId) ?? 0) + 1);
    listeners.forEach((listener) => listener(pullId));
  };

  // A few recent timelines in memory (Map keeps insertion order).
  const memory = new Map();
  const remember = (pullId, timeline) => {
    memory.delete(pullId);
    memory.set(pullId, timeline);
    while (memory.size > MEMORY_TIMELINES) memory.delete(memory.keys().next().value);
  };

  const readSaved = async (pullId) => {
    if (memory.has(pullId)) {
      const hit = memory.get(pullId);
      remember(pullId, hit);
      return hit;
    }
    let timeline;
    try {
      timeline = JSON.parse(await fsp.readFile(fileOf(pullId), 'utf8'));
    } catch {
      return null;
    }
    // Saved while the old file was being read: that one is newer.
    if (memory.has(pullId)) return memory.get(pullId);
    // A damaged or foreign file is built again from the log, if it is still there.
    if (!timeline || !(timeline.v >= 1 && timeline.v <= SAVED_V) || timeline.pullId !== pullId || !Array.isArray(timeline.casts)) return null;
    remember(pullId, timeline);
    return timeline;
  };

  // One writer per pull: a request that adds phases and a rebuild of the same
  // pull each read the file again and write it before the other may.
  const writing = new Map(); // pullId -> the last writer's promise
  const alone = async (pullId, work) => {
    const mine = (writing.get(pullId) ?? Promise.resolve()).then(work);
    const settled = mine.catch(() => {});
    writing.set(pullId, settled);
    try {
      return await mine;
    } finally {
      if (writing.get(pullId) === settled) writing.delete(pullId);
    }
  };

  // Versions of saved files, so the daily pass doesn't read them all again.
  const versions = new Map();
  /** The saved file's version; 0 when it can't be used. */
  const savedVersion = async (pullId) => {
    if (versions.get(pullId) !== SAVED_V) versions.set(pullId, (await readSaved(pullId))?.v ?? 0);
    return versions.get(pullId);
  };

  // ---- The reference kill (where phases start) --------------------------------
  // A log carries no phase markers: Warcraft Logs' phase transitions of a top
  // kill do (Time trial keeps those tracks in toplogs/tracks). Read from disk,
  // so this needs nothing from the toplogs module; none found = one phase.
  // Rankings are keyed encounter:wclDifficulty:spec:region, so a Heroic
  // timeline never takes a Mythic kill's phases.
  const rankingsFile = path.join(storage, 'toplogs', 'rankings.json');
  let rankingsCache = { key: '', sets: {} };
  const rankingSets = async () => {
    try {
      const info = await fsp.stat(rankingsFile);
      const key = `${info.mtimeMs}:${info.size}`;
      if (rankingsCache.key !== key) rankingsCache = { key, sets: JSON.parse(await fsp.readFile(rankingsFile, 'utf8'))?.sets || {} };
      return rankingsCache.sets;
    } catch {
      return {};
    }
  };
  const references = new Map(); // `${encounterId}:${difficulty}` -> { at, reference }
  const referenceFor = async (encounterId, difficultyId) => {
    const prefix = `${encounterId}:${wclDifficulty(difficultyId)}:`;
    const known = references.get(prefix);
    if (known && Date.now() - known.at < referenceMs) return known.reference;
    let reference = null;
    try {
      const rows = [];
      Object.entries(await rankingSets()).forEach(([key, set]) => {
        if (key.startsWith(prefix)) rows.push(...(Array.isArray(set?.rows) ? set.rows : []));
      });
      let tries = 0;
      for (const row of rows) {
        if (tries >= REFERENCE_TRIES || reference) break;
        if (!row?.code || !row?.name || !row?.fight) continue;
        tries += 1;
        let track;
        try {
          const file = path.join(storage, 'toplogs', 'tracks', `${row.code}-${row.fight}-${encodeURIComponent(String(row.name).toLowerCase())}.json`);
          // eslint-disable-next-line no-await-in-loop
          track = JSON.parse(await fsp.readFile(file, 'utf8'));
        } catch {
          continue;
        }
        if (track?.encounterId === encounterId && track.kill !== false && Array.isArray(track.phases) && track.phases.length >= 2 && Array.isArray(track.enemy) && track.enemy.length) {
          reference = { phases: track.phases, phaseNames: track.phaseNames || {}, enemy: track.enemy, duration: track.duration };
        }
      }
    } catch {
      // No rankings yet: one phase.
    }
    references.set(prefix, { at: Date.now(), reference });
    return reference;
  };

  // ---- Building ----------------------------------------------------------------
  // The saved file is the contract's Timeline plus two private keys the route
  // never sends: `_enemy` (every hostile cast time by spell, to find phases
  // when a reference kill turns up later) and `phaseSource` ('none': one
  // phase, no reference yet; 'reference': found from one and pinned).
  // Readers get `v: 1` whatever the file's version: `e` and `ticks` only add.
  const publicOf = (saved) => {
    const { _enemy, phaseSource, ...timeline } = saved;
    void _enemy;
    void phaseSource;
    return { ...timeline, v: 1 };
  };
  /** Nothing to gain from reading the log again. */
  const upToDate = (timeline) => Boolean(timeline?._enemy) && timeline.v === SAVED_V;
  const building = new Map(); // pullId -> { job: Promise<timeline>, priority }
  const failedAt = new Map(); // pullId -> time of a failed build (not retried for a while)
  const RETRY_AFTER_MS = 10 * 60 * 1000;
  const failedRecently = (pullId) => {
    const at = failedAt.get(pullId);
    return Boolean(at && Date.now() - at < RETRY_AFTER_MS);
  };

  const buildAndSave = async (pull, priority, force) => {
    const desk = pullDesk();
    const reference = await referenceFor(pull.encounterId, pull.difficultyId);
    let timeline;
    try {
      // The loader runs when the worker gets to the job: if a faster build of
      // the same pull saved it meanwhile, the log is not read at all.
      timeline = await desk.buildTimeline(
        async () => {
          if (!force && upToDate(await readSaved(pull.id))) throw Object.assign(new Error('Already built'), { code: 'BUILT' });
          return desk.readFullLog(pull.id);
        },
        { encounterId: pull.encounterId, reference },
        { priority },
      );
    } catch (error) {
      if (error?.code === 'BUILT') {
        const done = await readSaved(pull.id);
        if (done) return done;
      }
      throw error;
    }
    const { enemy, ...rest } = timeline;
    return alone(pull.id, async () => {
      // The same log read again by newer rules: phases found before stay where
      // they are, because cooldowns are stored by phase number and offset.
      const before = force ? null : await readSaved(pull.id);
      const pinned = before?.phaseSource === 'reference' && Array.isArray(before.phases) ? before.phases : null;
      // The contract's shape and key order, then the private keys.
      const body = {
        v: SAVED_V,
        pullId: pull.id,
        encounterId: pull.encounterId,
        difficultyId: pull.difficultyId,
        duration: rest.duration,
        phases: pinned ?? rest.phases,
        casts: rest.casts,
        abilities: rest.abilities,
        npcs: rest.npcs,
        _enemy: enemy || {},
        phaseSource: pinned || (reference && rest.phases.length >= 2) ? 'reference' : 'none',
      };
      await writeJsonSafe(fileOf(pull.id), body);
      (await saved()).add(pull.id);
      remember(pull.id, body);
      wrote(pull.id);
      return body;
    });
  };

  /** Starts (or joins) the pull's build. A faster request does not wait behind a background one. */
  const buildOf = (pull, priority, force = false) => {
    const known = building.get(pull.id);
    if (known && !force && (priority !== 'high' || known.priority === 'high')) return known.job;
    const after = known && force ? known.job.catch(() => {}) : Promise.resolve();
    const entry = { priority };
    entry.job = after
      .then(() => buildAndSave(pull, priority, force))
      .then((timeline) => {
        failedAt.delete(pull.id);
        return timeline;
      })
      .catch((error) => {
        // A log that is gone is not a failed build: the pull just has nothing.
        if (error?.code !== 'ENOENT') failedAt.set(pull.id, Date.now());
        throw error;
      })
      .finally(() => {
        if (building.get(pull.id) === entry) building.delete(pull.id);
      });
    building.set(pull.id, entry);
    return entry.job;
  };

  // Phases of a timeline that has none yet, when a reference kill of its
  // boss and difficulty has turned up. Written once, then pinned: cooldowns
  // use phase numbers and offsets, so a newer reference never moves them.
  const withPhases = async (pull, have) => {
    if (have.phaseSource !== 'none' || have.phases.length >= 2 || !have._enemy) return have;
    const reference = await referenceFor(pull.encounterId, pull.difficultyId);
    if (!reference) return have;
    let found = [];
    try {
      found = ourPhases(reference, new Map(Object.entries(have._enemy).map(([id, times]) => [Number(id), times])), have.duration);
    } catch {
      found = [];
    }
    if (found.length < 2) return have;
    const next = { ...have, phases: found.map((p, i) => ({ n: i + 1, t: p.from, label: p.name })), phaseSource: 'reference' };
    return alone(pull.id, async () => {
      // Written by someone else meanwhile (a rebuild): theirs is the newer one.
      const current = await readSaved(pull.id);
      if (current && current !== have) return current;
      try {
        await writeJsonSafe(fileOf(pull.id), next);
      } catch {
        return have;
      }
      remember(pull.id, next);
      wrote(pull.id);
      return next;
    });
  };

  /**
   * The pull's timeline (with its private keys): saved, or built from its
   * full log (one build per pull at a time, shared by everyone asking).
   * Rejects when there is neither, or when a build failed lately.
   * A request takes an older file as it is; the background pass reads its log again.
   */
  const timelineOf = async (pull, priority = 'high', force = false) => {
    const have = force ? null : await readSaved(pull.id);
    const enough = priority === 'background' ? upToDate(have) : Boolean(have?._enemy);
    if (have && (enough || !pull.hasFull)) return withPhases(pull, have);
    // A file from before `_enemy` is built again once, while the log exists.
    if (!pull.hasFull && !force) throw Object.assign(new Error('No full log'), { code: 'ENOENT' });
    if (failedRecently(pull.id) && !building.has(pull.id)) {
      if (have) return have;
      throw Object.assign(new Error('Building this timeline failed a moment ago'), { code: 'FAILED_RECENTLY' });
    }
    try {
      return await buildOf(pull, priority, force);
    } catch (error) {
      if (have && error?.code === 'ENOENT') return have;
      throw error;
    }
  };

  // ---- Background builds (one at a time) ---------------------------------------
  const queue = [];
  let running = null;
  let builtInRun = 0;
  const pump = () => {
    if (running) return running;
    running = (async () => {
      while (queue.length) {
        const pull = queue.shift();
        try {
          // eslint-disable-next-line no-await-in-loop
          const have = pull.replaced ? null : await readSaved(pull.id);
          if (upToDate(have)) continue;
          // eslint-disable-next-line no-await-in-loop
          const out = await timelineOf(pull, 'background', Boolean(pull.replaced));
          // With the log gone, or a build that failed lately, the older one comes back.
          if (upToDate(out)) builtInRun += 1;
        } catch (error) {
          if (error?.code !== 'ENOENT' && error?.code !== 'FAILED_RECENTLY') log(`[pulldesk] Boss timeline for ${pull.id} failed: ${error?.message || error}`);
        }
      }
    })().finally(() => {
      running = null;
    });
    return running;
  };
  const enqueue = (pull) => {
    const queued = queue.find((q) => q.id === pull.id);
    if (queued) {
      queued.replaced ||= pull.replaced;
      return;
    }
    if (building.has(pull.id) && !pull.replaced) return;
    if (failedRecently(pull.id) && !pull.replaced) return;
    queue.push(pull);
    pump().catch(() => {});
  };

  const isKill = (pull) => pull?.result === 'kill' && pull.source !== 'wcl';

  /** A pull's full log was just stored (pulldesk.mjs). */
  const onFullLog = (pull, { replaced = false } = {}) => {
    if (!isKill(pull) || !pull.id || !PULL_ID.test(pull.id)) return;
    // A bigger full log took the place of the one the saved timeline came
    // from (partial logs happen): it is read again.
    if (replaced) memory.delete(pull.id);
    enqueue({
      replaced,
      id: pull.id,
      encounterId: pull.encounterId,
      difficultyId: pull.difficultyId === 233 ? 16 : pull.difficultyId,
      hasFull: true,
    });
  };

  /**
   * With a full log, newest first, one at a time: kills that have no timeline,
   * and pulls (wipes too) whose saved one is from an older version.
   */
  const backfill = async () => {
    const desk = pullDesk();
    await desk.ready?.();
    const have = await saved();
    const todo = [];
    for (const p of desk.pullsFor()) {
      if (!p.hasFull || !PULL_ID.test(p.id)) continue;
      // eslint-disable-next-line no-await-in-loop -- one small file at a time
      if (have.has(p.id) ? (await savedVersion(p.id)) < SAVED_V : isKill(p)) todo.push(p);
    }
    todo.sort((a, b) => b.startedAt - a.startedAt);
    builtInRun = 0;
    todo.forEach(enqueue);
    await (running || pump());
    log(`[pulldesk] Built ${builtInRun} boss timelines`);
    return builtInRun;
  };

  let backfillTimer = null;
  let backfillRun = null;
  if (backfillDelayMs >= 0) {
    backfillTimer = setTimeout(() => {
      backfillRun = backfill().catch((error) => log(`[pulldesk] Boss timeline back-fill failed: ${error?.message || error}`));
    }, backfillDelayMs);
    backfillTimer.unref?.();
  }

  // ---- The route -----------------------------------------------------------------
  const infoOf = (pull, have) => ({
    id: pull.id,
    startedAt: pull.startedAt,
    night: pull.night,
    result: pull.result,
    duration: pull.duration,
    hasTimeline: have.has(pull.id),
  });

  const handle = async (req, res, rest, { json, fail, url }) => {
    if (rest.length > 0) return fail(res, 404, 'Unknown boss timeline route');
    if (req.method !== 'GET') return fail(res, 405, 'Use GET for boss timelines');
    const params = url?.searchParams;
    const encounterId = wholeNumber(params?.get('encounterId') ?? undefined);
    const difficultyId = wholeNumber(params?.get('difficultyId') ?? undefined);
    if (encounterId === null || difficultyId === null) return fail(res, 400, NO_BOSS);
    const pullId = params.get('pullId');

    const desk = pullDesk();
    const have = await saved();
    // Every pull of this boss with a timeline or a full log, newest first
    // (resets, wipes under 10 s, are not worth offering).
    const candidates = desk
      .pullsFor(encounterId, difficultyId)
      .filter((p) => !p.reset && (p.result === 'kill' || p.result === 'wipe') && (p.hasFull || have.has(p.id)) && PULL_ID.test(p.id))
      .sort((a, b) => b.startedAt - a.startedAt);

    let timeline = null;
    let chosen = null;
    if (pullId) {
      chosen = candidates.find((p) => p.id === pullId) || null;
      if (!chosen) return fail(res, 404, NO_PULL);
      try {
        timeline = await timelineOf(chosen);
      } catch (error) {
        if (error?.code === 'ENOENT') return fail(res, 404, NO_PULL);
        if (error?.code !== 'FAILED_RECENTLY') console.warn(`[pulldesk] Boss timeline for ${chosen.id} failed: ${error?.message || error}`);
        return fail(res, 500, "This pull's timeline couldn't be built");
      }
    } else {
      // The newest kill that works. A kill whose log is gone, or whose build
      // failed a moment ago, gives way to the one before it for free; at most
      // two builds are tried for one request.
      let builds = 0;
      for (const pull of candidates.filter((p) => p.result === 'kill')) {
        if (builds >= 2) break;
        try {
          // eslint-disable-next-line no-await-in-loop
          const hadSaved = have.has(pull.id);
          // eslint-disable-next-line no-await-in-loop
          timeline = await timelineOf(pull);
          chosen = pull;
          if (!hadSaved) builds += 1;
          break;
        } catch (error) {
          if (error?.code !== 'ENOENT' && error?.code !== 'FAILED_RECENTLY') {
            builds += 1;
            console.warn(`[pulldesk] Boss timeline for ${pull.id} failed: ${error?.message || error}`);
          }
        }
      }
      if (!chosen) return fail(res, 404, NO_KILL);
    }

    const now = await saved();
    return json(res, 200, {
      timeline: publicOf(timeline),
      pull: infoOf(chosen, now),
      pulls: candidates.slice(0, MAX_PULLS).map((p) => infoOf(p, now)),
    });
  };

  /**
   * A saved timeline for the addon bundle (addon-sync.mjs), never building
   * one: `pullId` when it is a saved pull of this boss and difficulty, else
   * the newest kill with a saved timeline. `{ pullId, timeline }` (public
   * shape) or null.
   */
  const savedFor = async (encounterId, difficultyId, pullId = null) => {
    const desk = pullDesk?.();
    if (!desk?.pullsFor) return null;
    const have = await saved();
    const pulls = desk
      .pullsFor(encounterId, difficultyId)
      .filter((p) => !p.reset && PULL_ID.test(p.id || '') && have.has(p.id))
      .sort((a, b) => b.startedAt - a.startedAt);
    const picked = [];
    if (typeof pullId === 'string') {
      const chosen = pulls.find((p) => p.id === pullId);
      if (chosen) picked.push(chosen);
    }
    picked.push(...pulls.filter((p) => isKill(p) && p.id !== pullId));
    for (const pull of picked.slice(0, 3)) {
      // eslint-disable-next-line no-await-in-loop -- usually the first one answers
      const timeline = await readSaved(pull.id);
      if (timeline) return { pullId: pull.id, timeline: publicOf(timeline) };
    }
    return null;
  };

  /** A pull's saved timeline (public shape, phases added when known), or null. Never reads a log. */
  const peek = async (pull) => {
    if (!PULL_ID.test(pull?.id || '')) return null;
    const have = await readSaved(pull.id);
    return have ? publicOf(await withPhases(pull, have)) : null;
  };

  const close = () => {
    clearTimeout(backfillTimer);
    queue.length = 0;
  };

  return {
    handle,
    savedFor,
    peek,
    /** Builds this pull's timeline in the background, from its full log. */
    want: (pull) => {
      if (pull?.hasFull && PULL_ID.test(pull.id || '')) enqueue(pull);
    },
    revisionOf: (pullId) => revisions.get(pullId) ?? 0,
    /** Calls `listener(pullId)` after each write; returns the unsubscribe. */
    onSaved: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    onFullLog,
    backfill,
    close,
    /** The pull ids that have a saved timeline file (read-only; do not change the set). */
    savedIds: () => saved(),
    /** Resolves when queued background builds are done (tests). */
    idle: async () => {
      await backfillRun;
      while (running) {
        // eslint-disable-next-line no-await-in-loop
        await running;
      }
    },
  };
};
