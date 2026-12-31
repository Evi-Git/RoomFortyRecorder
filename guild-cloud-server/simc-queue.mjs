// [RoomFortyRecorder] Our own sims: the queue, when it may run and its routes.
// One sim at a time, what a person asked for before the weekly run, saved in
// <storage>/loot/simc-queue.json so a restart goes on with it.
//
//   GET    /loot/simc          available, running, queue, blocked, failed (lootEdit)
//   POST   /loot/simc          { cids | 'raid', content, replace? } (lootEdit)
//   DELETE /loot/simc/:job     (lootEdit)
//   POST   /pulldesk/pulling   { state: 'start' | 'end', encounterId } (member)
//
// Off unless GUILD_CLOUD_SIMC_PATH points to a file. It never runs from an
// hour before a raid night to an hour after it, nor around a pull.

import crypto from 'node:crypto';
import fs from 'node:fs';
import { CALENDAR_TYPE, CONFIG_ID, nightsBetween } from './calendar.mjs';
import { charIdOk } from './loot.mjs';
import { mayReplace } from './loot-sims.mjs';
import { characterKey } from './members.mjs';
import { weekOf } from './plans.mjs';
import { SimcError, SPECS, itemRows, specOf } from './simc-items.mjs';
import { equippedIlvl, toSimRecord } from './simc-record.mjs';
import { runSimc, runStages, threadsFor } from './simc-runner.mjs';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const RAID_PAD_MS = HOUR;
const PULL_MS = 10 * MINUTE;
const STALE_ARMORY_MS = HOUR;
const TICK_MS = 5000;
const FLUSH_HOLD_MS = 2 * MINUTE;
const RETRY_MS = MINUTE;
const MAX_TRIES = 10;
const MAX_JOBS = 200;
const MAX_FAILED = 40;
const TIMEOUT_MINUTES = 30;
// Tuesday's reset (15:00 UTC) and two hours.
const WEEKLY_AFTER_MS = 17 * HOUR;
// Mythic only for now.
const CONTENTS = new Set(['raid-myth']);
const JOB_ID = /^j[a-z0-9]{6,30}$/;
const TIER_KEY = { head: 'HEAD', shoulder: 'SHOULDER', chest: 'CHEST', hands: 'HAND', legs: 'LEGS' };
const DIDNT_FINISH = "The sim didn't finish, so nothing changed. The server log says why.";

const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const own = (v, k) => (isPlain(v) && Object.hasOwn(v, k) ? v[k] : undefined);

/** A failure that says itself why, or one to try again later. */
class JobError extends Error {}
class Later extends Error {}

/**
 * What itemRows needs, from data only: each boss's item level from the newest
 * pasted Raidbots sims that carry it, else from the Loot settings; tier pieces
 * from their catalyst rows. Bosses without a level are left out with a warning.
 */
export const simContent = ({ table, sims, settings, content }) => {
  const raidIds = new Set((table?.raids ?? []).map((r) => r.id));
  const pasted = Object.values(sims ?? {})
    .flatMap((charSims) => Object.values(charSims))
    .filter((r) => r?.source === 'raidbots' && !r.old)
    .sort((a, b) => b.simmedAt - a.simmedAt);
  const bossIlvl = {};
  const tierSets = {};
  for (const record of pasted) {
    const items = Object.entries(record.items ?? {}).filter(([, item]) => raidIds.has(item.instanceId));
    const cls = Object.hasOwn(SPECS, record.specId) ? SPECS[record.specId].cls.toUpperCase() : null;
    for (const [itemId, item] of items) {
      const slot = TIER_KEY[item.slot];
      if (!item.catalyst || !cls || !slot) continue;
      tierSets[cls] ??= {};
      tierSets[cls][slot] ??= Number(itemId);
    }
    if (record.content !== content) continue;
    const seen = new Map(); // boss -> ilvl -> rows
    for (const [, item] of items) {
      if (!(item.ilvl > 0) || bossIlvl[item.journalEncounterId]) continue;
      const counts = seen.get(item.journalEncounterId) ?? new Map();
      counts.set(item.ilvl, (counts.get(item.ilvl) ?? 0) + 1);
      seen.set(item.journalEncounterId, counts);
    }
    for (const [boss, counts] of seen) {
      bossIlvl[boss] = [...counts].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
    }
  }

  const missing = [];
  const missingRaids = [];
  const raids = [];
  for (const raid of table?.raids ?? []) {
    const set = own(settings?.simLevels, String(raid.id));
    const bosses = (raid.bosses ?? []).filter((boss) => {
      bossIlvl[boss.journalId] ||= own(set?.bosses, String(boss.journalId)) ?? set?.ilvl;
      if (bossIlvl[boss.journalId]) return true;
      missing.push(boss.name);
      return false;
    });
    if (bosses.length) raids.push({ ...raid, bosses });
    else if (raid.bosses?.length) missingRaids.push(raid.name);
  }
  const error =
    !raids.length && missingRaids.length
      ? `No Mythic item level for ${missingRaids.join(', ')}. Set it in Loot settings, or paste a Raidbots sim of that raid.`
      : null;
  return {
    table: { ...table, raids },
    content: { difficulty: content, bossIlvl, tierSets },
    warnings: missing.length ? [`Not simmed, no Mythic item level for: ${missing.join(', ')}`] : [],
    error,
  };
};

/** Raid time around `at`: { why, until } or null. */
export const raidBlock = (config, at) => {
  const nights = nightsBetween(config, at - 2 * 24 * HOUR, at + 2 * 24 * HOUR).filter((n) => !n.cancelled);
  let until = null;
  // Oldest first, so a night that follows on extends the wait.
  for (const night of nights) {
    const from = night.startAt - RAID_PAD_MS;
    if ((from <= at && at <= night.endAt + RAID_PAD_MS) || (until !== null && from <= until)) {
      until = Math.max(until ?? 0, night.endAt + RAID_PAD_MS);
    }
  }
  return until === null ? null : { why: 'Sims wait until raid is over', until };
};

/** What decides whether the weekly run sims someone again. */
const gearPrint = (sim) =>
  crypto
    .createHash('sha1')
    .update(JSON.stringify([sim.talents, sim.gear.map((g) => [g.slot, g.itemId, g.ilvl, g.bonusIds, g.enchantId, g.gemIds])]))
    .digest('hex');

/**
 * @param {object} o
 * @param {object} o.env
 * @param {object} o.loot       createLoot (loot.mjs)
 * @param {object} o.collab     collab.mjs (the calendar)
 * @param {() => object} o.profiles  the roster's character profiles
 * @param {() => object} [o.pullDesk]  for `busy()`
 * @param {string[]} [o.command]  what to start instead of the path (tests)
 */
export const createSimQueue = ({
  env = {},
  loot,
  collab,
  profiles,
  pullDesk = () => null,
  command = null,
  now = Date.now,
  log = console.warn,
  tickMs = TICK_MS,
  timeoutMs = null,
} = {}) => {
  const { context } = loot;
  const exe = String(env.GUILD_CLOUD_SIMC_PATH ?? '').trim();
  const minutes = Number.parseFloat(env.GUILD_CLOUD_SIMC_TIMEOUT_MINUTES);
  const limitMs = timeoutMs ?? (minutes > 0 ? minutes : TIMEOUT_MINUTES) * MINUTE;
  const fresh = () => ({ v: 1, jobs: [], failed: [], weekly: '', gear: {} });
  const store = context.createJsonStore('simc-queue.json', fresh);
  const read = async () => ({ ...fresh(), ...(await store.read()) });
  const change = async (fn) => {
    await store.update((stored) => {
      const data = { ...fresh(), ...stored };
      return { ...data, ...fn(data) };
    });
  };

  const pulls = new Map(); // encounterId -> when it started
  let running = null; // { id, controller, progress, done }
  let ticking = null;
  let timer = null;
  let heldUntil = 0;
  let closed = false;

  const available = () => {
    if (!exe) return false;
    try {
      return fs.statSync(exe).isFile();
    } catch {
      return false;
    }
  };

  /** Ids only, to lootEdit holders. */
  const changed = (cid) => context.notify('lootSimQueue', { cid }, []).catch(() => {});

  const pullBlock = () => {
    for (const [id, at] of pulls) if (now() - at >= PULL_MS) pulls.delete(id);
    return pulls.size ? { why: 'A pull is running', until: Math.max(...pulls.values()) + PULL_MS } : null;
  };

  /** Why nothing may run now: { why, until: ms | null }, or null. */
  const blocked = async () => {
    if (now() < heldUntil) return { why: 'The server is about to restart', until: heldUntil };
    const pull = pullBlock();
    if (pull) return pull;
    const busy = pullDesk()?.busy?.();
    if (busy) return { why: busy, until: null };
    try {
      return raidBlock((await collab.peek(CALENDAR_TYPE, CONFIG_ID))?.data, now());
    } catch (error) {
      log(`[simc] Could not read the calendar: ${error?.message || error}`);
      return { why: "The raid calendar can't be read", until: null };
    }
  };

  // ---- One job -----------------------------------------------------------------------

  const stoppedCheck = (signal) => {
    if (signal.aborted) throw Object.assign(new Error('Stopped'), { code: 'stopped' });
  };

  /** The character as the armory has it, fetched again when over an hour old. */
  const armoryOf = async (char, signal) => {
    const key = characterKey(char.name, char.realm);
    const who = { key, name: char.name, realm: char.realm ?? '', class: char.class ?? '', spec: char.spec ?? 0 };
    const source = profiles();
    if (!source) throw new JobError('The armory is not available on this server.');
    const stale = (entry) => !entry || now() - entry.at >= STALE_ARMORY_MS || (entry.found && !entry.sim);
    let entry = await source.simOf(key);
    // Twice: the first call may only join a refresh of other characters.
    for (let attempt = 0; attempt < 2 && stale(entry); attempt += 1) {
      stoppedCheck(signal);
      // eslint-disable-next-line no-await-in-loop
      await Promise.race([
        source.refreshNow([who]),
        new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true })),
      ]);
      stoppedCheck(signal);
      // eslint-disable-next-line no-await-in-loop
      entry = await source.simOf(key);
    }
    if (stale(entry)) throw new JobError("Couldn't read this character from the armory. Try again later.");
    if (!entry.sim?.gear?.length) {
      throw new JobError('Blizzard has no recent gear for this character. Log out in raid gear, then try again.');
    }
    return entry.sim;
  };

  /** Sim one job and save it. Returns a sentence when the old sim stays. */
  const runJob = async (job, signal, onStage) => {
    const team = await context.team();
    const char = own(team?.chars, job.cid);
    if (!char) throw new JobError("That character isn't on the roster.");
    const sim = await armoryOf(char, signal);
    if (job.specId && sim.specId !== job.specId) {
      throw new JobError('Blizzard shows another spec than the roster. Log out in the raid spec, then try again.');
    }
    specOf(sim.specId);
    const character = { ...sim, class: sim.class || char.class };
    const key = `${job.content}.${sim.specId}.st`;
    const sims = await loot.sims.simsOf();
    const existing = own(own(sims, job.cid), key);
    const print = gearPrint(character);
    const printKey = `${job.cid}|${key}`;
    if (job.reason === 'weekly' && existing) {
      const same = existing.source === 'simc' && (await read()).gear[printKey] === print;
      if (same || !mayReplace(existing, { charIlvl: equippedIlvl(character) }, job)) return null;
    }

    const table = await context.table();
    if (table.pending > 0) throw new Later('The loot table is still loading. Try again in a few minutes.');
    const settings = await context.settings();
    const data = simContent({ table, sims, settings, content: job.content });
    if (data.error) throw new JobError(data.error);
    const { items, warnings } = itemRows({ character, table: data.table, content: data.content });
    if (!items.length) throw new JobError('Nothing in the loot table fits this character.');

    const deadline = now() + limitMs;
    const result = await runStages({
      character,
      items,
      options: { targets: job.targets, threads: threadsFor(env) },
      run: (input) => runSimc({ command: command ?? [exe], input, timeoutMs: deadline - now(), signal }),
      onStage,
    });
    const season = await context.currentSeason();
    const record = toSimRecord({
      json: result.json,
      rows: result.rows,
      character,
      table: data.table,
      jobId: job.id,
      season: season?.id ?? null,
      warnings: [...data.warnings, ...warnings, ...result.warnings],
      now,
    });
    stoppedCheck(signal);
    const saved = await loot.sims.saveOwn(
      { cid: job.cid, ...record, importedAt: now(), by: job.by, byName: job.byName },
      job,
    );
    if (!saved) return job.reason === 'weekly' ? null : 'Kept the pasted sim. Choose Replace to sim over it.';
    await change((d) => ({ gear: { ...d.gear, [printKey]: print } }));
    return null;
  };

  const withoutFailure = (failed, job) => failed.filter((f) => f.cid !== job.cid || f.content !== job.content);

  /** Take the job off the queue, with why nothing changed (null: it worked). */
  const finish = (id, message) =>
    change((data) => {
      const job = data.jobs.find((j) => j.id === id);
      if (!job) return {};
      const failed = withoutFailure(data.failed, job);
      if (message) failed.push({ cid: job.cid, content: job.content, at: now(), message });
      return { jobs: data.jobs.filter((j) => j.id !== id), failed: failed.slice(-MAX_FAILED) };
    });

  const start = (job) => {
    const controller = new AbortController();
    const current = { id: job.id, controller, progress: { stage: 0, stages: 0, rows: 0 } };
    running = current;
    current.done = (async () => {
      try {
        const message = await runJob(job, controller.signal, (progress) => {
          current.progress = progress;
          changed(job.cid);
        });
        await finish(job.id, message);
      } catch (error) {
        if (controller.signal.aborted) {
          // Stopped for a pull, raid time or a restart: first again.
          await change((d) => ({ jobs: [...d.jobs].sort((a, b) => (b.id === job.id) - (a.id === job.id)) }));
        } else if (error instanceof Later && (job.tries ?? 0) < MAX_TRIES) {
          await change((d) => ({
            jobs: d.jobs.map((j) => (j.id === job.id ? { ...j, tries: (j.tries ?? 0) + 1, notBefore: now() + RETRY_MS } : j)),
          }));
        } else {
          const plain = error instanceof JobError || error instanceof SimcError || error instanceof Later;
          if (!plain) log(`[simc] Sim for ${job.cid} failed: ${error?.message || error}`);
          const message =
            error.code === 'no-simc' ? "SimC couldn't start on the server. Check GUILD_CLOUD_SIMC_PATH." : DIDNT_FINISH;
          await finish(job.id, plain ? error.message : message);
        }
      }
    })()
      .catch((error) => log(`[simc] ${error?.message || error}`))
      .finally(() => {
        if (running === current) running = null;
        changed(job.cid);
      });
    changed(job.cid);
  };

  // ---- The queue ---------------------------------------------------------------------

  /** Add jobs; the same character, content, spec and target count joins the one waiting. */
  const enqueue = async (wanted) => {
    const ids = [];
    await change((data) => {
      const jobs = [...data.jobs];
      let { failed } = data;
      for (const job of wanted) {
        const at = jobs.findIndex(
          (j) => j.cid === job.cid && j.content === job.content && j.specId === job.specId && j.targets === job.targets,
        );
        if (at >= 0) {
          // A person asking for a weekly job makes it theirs.
          if (job.reason === 'person') {
            jobs[at] = { ...jobs[at], reason: 'person', by: job.by, byName: job.byName, replace: job.replace || jobs[at].replace };
          }
          ids.push(jobs[at].id);
        } else if (jobs.length < MAX_JOBS) {
          const id = `j${now().toString(36)}${crypto.randomBytes(4).toString('hex')}`;
          jobs.push({ id, ...job, at: now() });
          ids.push(id);
        }
        failed = withoutFailure(failed, job);
      }
      return { jobs, failed };
    });
    return ids;
  };

  /** Roster characters by id, or the raid's mains, that SimC can sim: jobs and who is left out. */
  const jobsFor = (team, cids, more) => {
    const jobs = [];
    const skipped = [];
    for (const cid of cids) {
      const char = own(team?.chars, cid);
      try {
        if (!char) throw new SimcError("That character isn't on the roster.");
        if (char.spec) specOf(char.spec);
        jobs.push({ cid, content: 'raid-myth', specId: char.spec || 0, targets: 1, ...more });
      } catch (error) {
        if (!(error instanceof SimcError)) throw error;
        skipped.push({ cid, message: error.message });
      }
    }
    return { jobs, skipped };
  };

  const mains = (team) =>
    Object.entries(isPlain(team?.chars) ? team.chars : {})
      .filter(([cid, c]) => charIdOk(cid) && c?.status === 'main' && own(team.players, c.player))
      .map(([cid]) => cid);

  const weekly = async () => {
    if (!(await context.settings()).simWeekly) return;
    const week = weekOf(now());
    if (now() < Date.parse(`${week}T00:00:00Z`) + WEEKLY_AFTER_MS || (await read()).weekly === week) return;
    const team = await context.team();
    const { jobs } = jobsFor(team, mains(team), { reason: 'weekly', by: '', byName: 'Weekly run' });
    await enqueue(jobs);
    await change(() => ({ weekly: week }));
  };

  const step = async () => {
    if (closed || !available()) return;
    await weekly();
    const block = await blocked();
    if (running) {
      if (block) running.controller.abort();
      return;
    }
    if (block || closed) return;
    const ready = (await read()).jobs.filter((j) => !(j.notBefore > now()));
    const job = ready.find((j) => j.reason === 'person') ?? ready[0];
    // A pull may have started while we read.
    if (job && !running && !closed && !pullBlock() && now() >= heldUntil) start(job);
  };

  /** Start, stop or go on, as things stand. One look at a time. */
  const tick = () => {
    ticking ??= step()
      .catch((error) => log(`[simc] ${error?.message || error}`))
      .finally(() => {
        ticking = null;
      });
    return ticking;
  };

  // ---- Routes ------------------------------------------------------------------------

  const state = async () => {
    const data = await read();
    const view = ({ id, cid, content, specId, reason }) => ({ id, cid, content, specId, reason });
    const job = running ? data.jobs.find((j) => j.id === running.id) : null;
    return {
      available: true,
      running: job ? { ...view(job), ...running.progress } : null,
      queue: data.jobs.filter((j) => j !== job).map(view),
      blocked: await blocked(),
      failed: data.failed,
    };
  };

  const add = async (req, res, io) => {
    const body = await io.readBody(req, 16 * 1024);
    if (!CONTENTS.has(body?.content)) return io.fail(res, 400, 'Only Mythic raid can be simmed');
    const team = await context.team();
    const all = body.cids === 'raid';
    const cids = all ? mains(team) : body.cids;
    if (!Array.isArray(cids) || !cids.length || cids.length > MAX_JOBS || !cids.every(charIdOk)) {
      return io.fail(res, 400, 'Pick characters on the roster');
    }
    const table = await context.table();
    const sims = await loot.sims.simsOf();
    const { error } = simContent({ table, sims, settings: await context.settings(), content: body.content });
    if (error) return io.fail(res, 400, error);
    const by = String(io.person.discordId ?? '');
    const byName = String(io.person.userName ?? '');
    const { jobs, skipped } = jobsFor(team, [...new Set(cids)], { reason: 'person', by, byName, replace: body.replace === true });
    // No point in running what may not be saved.
    const kept = jobs.filter((job) => !mayReplace(own(own(sims, job.cid), `${job.content}.${job.specId}.st`), {}, job));
    const queued = await enqueue(jobs.filter((job) => !kept.includes(job)));
    if (queued.length) changed(jobs[0].cid);
    void tick();
    return io.json(res, 200, { queued, kept: kept.map((j) => j.cid), skipped });
  };

  const remove = async (res, id, io) => {
    const job = JOB_ID.test(id) ? (await read()).jobs.find((j) => j.id === id) : null;
    if (job) {
      await finish(id, null);
      if (running?.id === id) running.controller.abort();
      changed(job.cid);
    }
    return io.json(res, 200, { deleted: Boolean(job) });
  };

  const handle = async (req, res, rest, io) => {
    if ((await io.can('lootEdit')) !== true) return io.fail(res, 403, "Only officers can see or change other people's loot");
    if (!available()) return io.json(res, 200, { available: false });
    if (rest.length === 0 && req.method === 'GET') return io.json(res, 200, await state());
    if (rest.length === 0 && req.method === 'POST') return add(req, res, io);
    if (rest.length === 1 && req.method === 'DELETE') return remove(res, rest[0], io);
    return io.fail(res, 404, 'Unknown API route');
  };

  /** A raider's app saw a raid pull start or end. Kept in memory only. */
  const pulling = async (req, res, io) => {
    const body = await io.readBody(req, 1024);
    const id = body?.encounterId;
    if (!['start', 'end'].includes(body?.state) || !Number.isInteger(id) || id <= 0) return io.fail(res, 400, 'Invalid pull');
    if (body.state === 'end') pulls.delete(id);
    else {
      pulls.set(id, now());
      while (pulls.size > 20) pulls.delete(pulls.keys().next().value);
      running?.controller.abort();
    }
    return io.json(res, 200, {});
  };

  /** Stop the running sim; it stays first in the queue. */
  const stop = async () => {
    await ticking;
    running?.controller.abort();
    await running?.done;
  };

  return {
    handle,
    pulling,
    tick,
    available,
    idle: async () => {
      await ticking;
      await running?.done;
    },
    start: () => {
      if (!exe || timer || closed) return;
      if (!available()) log('[simc] GUILD_CLOUD_SIMC_PATH is not a file: our own sims are off');
      timer = setInterval(tick, tickMs);
      timer.unref?.();
    },
    // Before the updater stops the server.
    flush: async () => {
      heldUntil = now() + FLUSH_HOLD_MS;
      await stop();
      await store.flush();
    },
    close: async () => {
      closed = true;
      clearInterval(timer);
      await stop();
      await store.flush();
    },
  };
};
