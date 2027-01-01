// [RoomFortyRecorder] Boss debuffs: which debuffs each boss put on our raiders,
// per difficulty, read from the pulls' full combat logs. Officers pick from
// this list to attach sounds to.
//
//   GET /api/guild/:guild/plans/debuffs?encounterId=&difficultyId=   (planView)
//
// Kept per boss and difficulty in
// <storage>/pulldesk/debuffs/<encounterId>-<difficultyId>.json as
// { v, pulls: { <pullId>: { at, seconds, kill, debuffs } }, older: [pullId] }:
// the newest pulls, and the ids of older ones already read, so their logs are
// not read again. No raider names or ids. The daily log clean-up leaves the
// folder alone, so it outlives the logs.
//
// The reading itself is boss-debuffs-extract.mjs; it runs in the analysis
// worker thread (analysis-pool.mjs).
import fsp from 'node:fs/promises';
import path from 'node:path';
import { readJsonSafe, writeJsonSafe } from './safe-json.mjs';

/** Pulls kept per boss and difficulty. */
export const KEEP_PULLS = 60;
/** Spells kept per pull. */
export const MAX_SPELLS = 150;
/** Shorter pulls (and resets) show nothing of the fight. */
export const MIN_SECONDS = 30;
/** Ids of older pulls remembered per file. */
const MAX_OLDER = 5000;
/** The start-up pass waits for the server to settle, and for the timelines' pass. */
const BACKFILL_DELAY_MS = 45 * 1000;
/** A log that can't be read waits this long for its next try: the clean-up starts a pass after every upload. */
const RETRY_AFTER_MS = 12 * 60 * 60 * 1000;

const PULL_ID = /^[A-Za-z0-9_-]{1,64}$/;
const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const mythicOf = (difficultyId) => (difficultyId === 233 ? 16 : difficultyId);
const keyOf = (pull) => `${pull.encounterId}-${mythicOf(pull.difficultyId)}`;

const wholeNumber = (value) => {
  if (typeof value !== 'string' || !/^\d{1,9}$/.test(value)) return null;
  const n = Number(value);
  return n >= 1 ? n : null;
};

/** A kill or a long enough wipe of ours. Takes a stored pull or one from pullsFor. */
const wanted = (pull) =>
  Boolean(pull) &&
  PULL_ID.test(pull.id || '') &&
  (pull.result === 'kill' || pull.result === 'wipe') &&
  pull.source !== 'wcl' &&
  pull.run !== 'personal' &&
  (pull.duration ?? pull.claimDuration) >= MIN_SECONDS;

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  if (!sorted.length) return 0;
  return Math.round(((sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.ceil((sorted.length - 1) / 2)]) / 2) * 10) / 10;
};

/** Stored pull entries as one list, the spells seen in most pulls first. */
export const mergeDebuffs = (entries) => {
  const spells = new Map();
  for (const entry of [...entries].sort((a, b) => b.at - a.at)) {
    for (const d of entry.debuffs) {
      let s = spells.get(d.id);
      if (!s) {
        s = { id: d.id, name: d.name, pulls: 0, people: 0, tanks: 0, healers: 0, dps: 0, hits: 0, seconds: 0, typicals: [], stacks: 0, refreshed: false, sources: new Set() };
        spells.set(d.id, s);
      }
      s.pulls += 1;
      s.people = Math.max(s.people, d.people);
      s.tanks += d.tanks;
      s.healers += d.healers;
      s.dps += d.dps;
      s.hits += d.hits;
      s.seconds = Math.max(s.seconds, d.seconds);
      if (d.typical > 0) s.typicals.push(d.typical);
      s.stacks = Math.max(s.stacks, d.stacks);
      s.refreshed ||= d.refreshed;
      d.source.forEach((name) => s.sources.add(name));
    }
  }
  return [...spells.values()]
    .map(({ typicals, sources, hits, seconds, stacks, refreshed, ...s }) => ({
      ...s,
      hits: Math.round((hits / s.pulls) * 10) / 10,
      seconds,
      typical: median(typicals),
      stacks,
      refreshed,
      sources: [...sources].slice(0, 3),
    }))
    .sort((a, b) => b.pulls - a.pulls || b.people - a.people || a.id - b.id);
};

/**
 * @param {object} options
 * @param {string} options.storage the server's storage folder
 * @param {() => object} options.pullDesk the pull desk: pullsFor, ready, readFullLog, readDebuffs
 * @param {number} [options.backfillDelayMs] wait before the start-up pass (negative: never run it)
 * @param {(line: string) => void} [options.log]
 */
export const createBossDebuffs = ({ storage, pullDesk, backfillDelayMs = BACKFILL_DELAY_MS, log = (line) => console.log(line) } = {}) => {
  const dir = path.join(storage, 'pulldesk', 'debuffs');
  const fileOf = (key) => path.join(dir, `${key}.json`);

  // One reader or writer per file (a read can put a backup back).
  const writing = new Map(); // key -> the last one's promise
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

  const usable = (data) =>
    data?.v === 1 && isPlain(data.pulls) && Object.values(data.pulls).every((p) => isPlain(p) && Array.isArray(p.debuffs));

  /**
   * A boss's file, or its newest good backup; empty when there is neither. A
   * damaged one is moved aside. Throws when the disk won't give or move it, so
   * it is not written over. Call it through `alone`.
   */
  const loadNow = async (key) => {
    const file = fileOf(key);
    // Twice: with a file of the wrong shape moved away, a backup may still do.
    for (let attempt = 0; attempt < 2; attempt += 1) {
      let value;
      try {
        // eslint-disable-next-line no-await-in-loop
        ({ value } = await readJsonSafe(file, { log, backupOnRead: false }));
        if (value === null) break;
      } catch (error) {
        if (error.code !== 'DAMAGED_JSON') throw error;
      }
      if (usable(value)) return { v: 1, pulls: value.pulls, older: Array.isArray(value.older) ? value.older : [] };
      // Never a name used before: a bad backup put back must not replace what was kept.
      const aside = `${file}.damaged-${new Date().toISOString().replace(/[:.]/g, '-')}-${attempt}`;
      // eslint-disable-next-line no-await-in-loop
      await fsp.rename(file, aside);
      log(`[pulldesk] Boss debuffs ${key}.json was damaged, kept as ${path.basename(aside)}`);
    }
    return { v: 1, pulls: {}, older: [] };
  };
  const load = (key) => alone(key, () => loadNow(key));

  const isRead = (file, id) => (Object.hasOwn(file.pulls, id) && !file.pulls[id].stale) || file.older.includes(id);

  /** Full, and every pull in it is newer: this one would be dropped at once. */
  const tooOld = (file, pull) => {
    const at = Object.values(file.pulls).map((p) => p.at);
    return !Object.hasOwn(file.pulls, pull.id) && at.length >= KEEP_PULLS && pull.startedAt < Math.min(...at);
  };

  /** Adds a pull's entry (or only its id, with none) and drops what is over the cap. */
  const store = (key, id, entry) =>
    alone(key, async () => {
      const file = await loadNow(key);
      const older = new Set(file.older);
      older.delete(id);
      if (entry) file.pulls[id] = entry;
      else older.add(id);
      const newest = Object.entries(file.pulls).sort((a, b) => b[1].at - a[1].at);
      newest.slice(KEEP_PULLS).forEach(([dropped]) => older.add(dropped));
      await writeJsonSafe(fileOf(key), { v: 1, pulls: Object.fromEntries(newest.slice(0, KEEP_PULLS)), older: [...older].slice(-MAX_OLDER) }, { backup: true, log });
    });

  /** A bigger log replaced the one this pull was read from: noted on disk, in case of a restart. */
  const markStale = (key, id) =>
    alone(key, async () => {
      const file = await loadNow(key);
      if (!isRead(file, id)) return;
      if (Object.hasOwn(file.pulls, id)) file.pulls[id].stale = true;
      await writeJsonSafe(fileOf(key), { ...file, older: file.older.filter((other) => other !== id) }, { backup: true, log });
    });

  // ---- Reading (one log at a time, behind uploads) -------------------------------
  const failedAt = new Map(); // pullId -> when its log couldn't be read
  const failedRecently = (id) => Date.now() - (failedAt.get(id) ?? -Infinity) < RETRY_AFTER_MS;
  const queue = [];
  let running = null;
  let reading = null; // the pull whose log is being read
  let readInRun = 0;
  let closed = false;

  const read = async (pull) => {
    await pull.marked;
    const key = keyOf(pull);
    // Loaded first: with a file that can't be read, the log isn't either.
    const file = await load(key);
    // Read, or found damaged, while this one waited.
    if (!pull.replaced && (isRead(file, pull.id) || failedRecently(pull.id))) return;
    if (tooOld(file, pull)) {
      await store(key, pull.id, null);
      return;
    }
    const desk = pullDesk();
    reading = pull;
    pull.outdated = false;
    let debuffs;
    try {
      debuffs = await desk.readDebuffs(() => desk.readFullLog(pull.id), { encounterId: pull.encounterId }, { priority: 'background' });
      failedAt.delete(pull.id);
    } catch (error) {
      // Only a log that was opened counts: one that is gone or locked costs nothing to try again.
      if (error?.code !== 'ENOENT' && !error?.syscall) failedAt.set(pull.id, Date.now());
      throw error;
    } finally {
      reading = null;
    }
    if (closed) return;
    // A bigger log may have arrived meanwhile: noted, in case of a restart before it is read.
    const entry = { at: pull.startedAt, seconds: pull.duration, kill: pull.result === 'kill', debuffs: debuffs.slice(0, MAX_SPELLS) };
    if (pull.outdated) entry.stale = true;
    await store(key, pull.id, entry);
    readInRun += 1;
  };

  const pump = () => {
    if (running) return running;
    running = (async () => {
      while (queue.length) {
        const pull = queue.shift();
        try {
          // eslint-disable-next-line no-await-in-loop
          await read(pull);
        } catch (error) {
          if (error?.code === 'ENOENT' || closed) continue;
          log(`[pulldesk] Boss debuffs for ${pull.id} failed: ${error?.message || error}`);
        }
      }
    })().finally(() => {
      running = null;
    });
    return running;
  };

  const enqueue = (pull) => {
    if (closed || (failedRecently(pull.id) && !pull.replaced)) return;
    const queued = queue.find((q) => q.id === pull.id);
    if (queued) {
      queued.replaced ||= pull.replaced;
      queued.marked ??= pull.marked;
      return;
    }
    queue.push(pull);
    pump().catch(() => {});
  };

  /** A pull's full log was just stored (pulldesk.mjs). */
  const onFullLog = (pull, { replaced = false } = {}) => {
    if (!wanted(pull)) return;
    failedAt.delete(pull.id); // the one that failed was another log
    const item = {
      id: pull.id,
      encounterId: pull.encounterId,
      difficultyId: mythicOf(pull.difficultyId),
      startedAt: pull.startedAt || pull.createdAt,
      duration: pull.duration ?? pull.claimDuration,
      result: pull.result,
      replaced,
    };
    if (replaced) {
      if (reading?.id === item.id) reading.outdated = true;
      item.marked = markStale(keyOf(item), item.id).catch(() => {});
    }
    enqueue(item);
  };

  const readUnread = async () => {
    const desk = pullDesk();
    await desk.ready?.();
    const todo = desk
      .pullsFor()
      .filter((p) => p.hasFull && wanted(p))
      .sort((a, b) => b.startedAt - a.startedAt);
    const files = new Map(); // key -> the file, or null when it can't be read
    readInRun = 0;
    for (const pull of todo) {
      const key = keyOf(pull);
      if (!files.has(key)) {
        files.set(
          key,
          // eslint-disable-next-line no-await-in-loop -- one small file per boss
          await load(key).catch((error) => {
            log(`[pulldesk] Boss debuffs ${key}.json can't be read, left as it is: ${error?.message || error}`);
            return null;
          }),
        );
      }
      const file = files.get(key);
      if (file && !isRead(file, pull.id)) enqueue({ ...pull });
    }
    await (running || pump());
    log(`[pulldesk] Read boss debuffs from ${readInRun} pulls`);
    return readInRun;
  };

  /**
   * Reads every pull with a full log that hasn't been read, newest first. One pass at
   * a time: the daily clean-up can ask while the start-up pass still reads.
   */
  let lastPass = Promise.resolve();
  const backfill = () => {
    const pass = lastPass.then(readUnread);
    lastPass = pass.catch(() => {});
    return pass;
  };

  let backfillRun = null;
  let backfillTimer = null;
  if (backfillDelayMs >= 0) {
    backfillTimer = setTimeout(() => {
      backfillRun = backfill().catch((error) => log(`[pulldesk] Boss debuff back-fill failed: ${error?.message || error}`));
    }, backfillDelayMs);
    backfillTimer.unref?.();
  }

  // ---- The route -----------------------------------------------------------------
  const handle = async (req, res, rest, { json, fail, url }) => {
    if (rest.length > 0) return fail(res, 404, 'Unknown boss debuff route');
    if (req.method !== 'GET') return fail(res, 405, 'Use GET for boss debuffs');
    const encounterId = wholeNumber(url?.searchParams.get('encounterId') ?? undefined);
    const asked = wholeNumber(url?.searchParams.get('difficultyId') ?? undefined);
    if (encounterId === null || asked === null) return fail(res, 400, 'Pick a boss and difficulty');
    const difficultyId = mythicOf(asked);

    let file;
    try {
      file = await load(`${encounterId}-${difficultyId}`);
    } catch (error) {
      log(`[pulldesk] Boss debuffs ${encounterId}-${difficultyId}.json can't be read: ${error?.message || error}`);
      return fail(res, 500, "The debuffs of this boss couldn't be read");
    }
    // A pull that turned out to be somebody's own run is left out.
    const desk = pullDesk();
    await desk.ready?.();
    const ours = new Set(desk.pullsFor(encounterId, difficultyId).map((p) => p.id));
    const entries = Object.entries(file.pulls)
      .filter(([id]) => ours.has(id))
      .map(([, entry]) => entry);
    return json(res, 200, { encounterId, difficultyId, pulls: entries.length, debuffs: mergeDebuffs(entries) });
  };

  const close = () => {
    closed = true;
    clearTimeout(backfillTimer);
    queue.length = 0;
  };

  return {
    handle,
    onFullLog,
    backfill,
    close,
    /** Resolves when queued reads are done (tests). */
    idle: async () => {
      await backfillRun;
      while (running) {
        // eslint-disable-next-line no-await-in-loop
        await running;
      }
    },
  };
};
