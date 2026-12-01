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
 * @param {(line: string) => void} [options.log]
 */
export const createBossTimelines = ({ storage, pullDesk, backfillDelayMs = BACKFILL_DELAY_MS, log = (line) => console.log(line) } = {}) => {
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
    // A damaged or foreign file is built again from the log, if it is still there.
    if (!timeline || timeline.v !== 1 || timeline.pullId !== pullId || !Array.isArray(timeline.casts)) return null;
    remember(pullId, timeline);
    return timeline;
  };

  // ---- The reference kill (where phases start) --------------------------------
  // A log carries no phase markers: Warcraft Logs' phase transitions of a top
  // kill do (Time trial keeps those tracks in toplogs/tracks). Read from disk,
  // so this needs nothing from the toplogs module; none found = one phase.
  const references = new Map(); // encounterId -> { at, reference }
  const referenceFor = async (encounterId) => {
    const known = references.get(encounterId);
    if (known && Date.now() - known.at < REFERENCE_MS) return known.reference;
    let reference = null;
    try {
      const rankings = JSON.parse(await fsp.readFile(path.join(storage, 'toplogs', 'rankings.json'), 'utf8'));
      const rows = [];
      Object.entries(rankings?.sets || {}).forEach(([key, set]) => {
        if (key.startsWith(`${encounterId}:`)) rows.push(...(Array.isArray(set?.rows) ? set.rows : []));
      });
      let tries = 0;
      for (const row of rows) {
        if (tries >= REFERENCE_TRIES || reference) break;
        if (!row?.code || !row?.name || !row?.fight) continue;
        tries += 1;
        let track;
        try {
          const file = path.join(storage, 'toplogs', 'tracks', `${row.code}-${row.fight}-${encodeURIComponent(String(row.name).toLowerCase())}.json`);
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
    references.set(encounterId, { at: Date.now(), reference });
    return reference;
  };

  // ---- Building ----------------------------------------------------------------
  const building = new Map(); // pullId -> Promise<timeline>
  const failedAt = new Map(); // pullId -> time of a failed build (not retried for a while)
  const RETRY_AFTER_MS = 10 * 60 * 1000;

  const buildAndSave = async (pull, priority) => {
    const desk = pullDesk();
    const reference = await referenceFor(pull.encounterId);
    const timeline = await desk.buildTimeline(() => desk.readFullLog(pull.id), { encounterId: pull.encounterId, reference }, { priority });
    // The contract's shape and key order.
    const body = {
      v: 1,
      pullId: pull.id,
      encounterId: pull.encounterId,
      difficultyId: pull.difficultyId,
      duration: timeline.duration,
      phases: timeline.phases,
      casts: timeline.casts,
      abilities: timeline.abilities,
      npcs: timeline.npcs,
    };
    await writeJsonSafe(fileOf(pull.id), body);
    (await saved()).add(pull.id);
    remember(pull.id, body);
    return body;
  };

  /**
   * The pull's timeline: saved, or built from its full log (one build at a
   * time per pull, shared by everyone asking). Rejects when there is neither.
   */
  const timelineOf = async (pull, priority = 'high') => {
    const have = await readSaved(pull.id);
    if (have) return have;
    if (!pull.hasFull) throw Object.assign(new Error('No full log'), { code: 'ENOENT' });
    let job = building.get(pull.id);
    if (!job) {
      job = buildAndSave(pull, priority)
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
          building.delete(pull.id);
        });
      building.set(pull.id, job);
    }
    return job;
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
          if (await readSaved(pull.id)) continue;
          // eslint-disable-next-line no-await-in-loop
          await timelineOf(pull, 'background');
          builtInRun += 1;
        } catch (error) {
          if (error?.code !== 'ENOENT') log(`[pulldesk] Boss timeline for ${pull.id} failed: ${error?.message || error}`);
        }
      }
    })().finally(() => {
      running = null;
    });
    return running;
  };
  const enqueue = (pull) => {
    if (queue.some((q) => q.id === pull.id) || building.has(pull.id)) return;
    const failed = failedAt.get(pull.id);
    if (failed && Date.now() - failed < RETRY_AFTER_MS) return;
    queue.push(pull);
    pump().catch(() => {});
  };

  const isKill = (pull) => pull?.result === 'kill' && pull.source !== 'wcl';

  /** A pull's full log was just stored (pulldesk.mjs). */
  const onFullLog = (pull) => {
    if (!isKill(pull) || !pull.id || !PULL_ID.test(pull.id)) return;
    enqueue({
      id: pull.id,
      encounterId: pull.encounterId,
      difficultyId: pull.difficultyId === 233 ? 16 : pull.difficultyId,
      hasFull: true,
    });
  };

  /** Kills with a full log and no timeline, newest first, one at a time. */
  const backfill = async () => {
    const desk = pullDesk();
    await desk.ready?.();
    const have = await saved();
    const todo = desk
      .pullsFor()
      .filter((p) => isKill(p) && p.hasFull && !have.has(p.id) && PULL_ID.test(p.id))
      .sort((a, b) => b.startedAt - a.startedAt);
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
        console.warn(`[pulldesk] Boss timeline for ${chosen.id} failed: ${error?.message || error}`);
        return fail(res, 500, "The boss timeline couldn't be built from that pull's log");
      }
    } else {
      let failedBuild = false;
      // The newest kill that works; a kill whose log is gone or unreadable
      // gives way to the one before it.
      for (const pull of candidates.filter((p) => p.result === 'kill').slice(0, 5)) {
        try {
          // eslint-disable-next-line no-await-in-loop
          timeline = await timelineOf(pull);
          chosen = pull;
          break;
        } catch (error) {
          if (error?.code !== 'ENOENT') {
            failedBuild = true;
            console.warn(`[pulldesk] Boss timeline for ${pull.id} failed: ${error?.message || error}`);
          }
        }
      }
      if (!chosen) {
        return failedBuild ? fail(res, 500, "The boss timeline couldn't be built from the newest kill's log") : fail(res, 404, NO_KILL);
      }
    }

    const now = await saved();
    return json(res, 200, {
      timeline,
      pull: infoOf(chosen, now),
      pulls: candidates.slice(0, MAX_PULLS).map((p) => infoOf(p, now)),
    });
  };

  const close = () => {
    clearTimeout(backfillTimer);
    queue.length = 0;
  };

  return {
    handle,
    onFullLog,
    backfill,
    close,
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
