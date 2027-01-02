// [RoomFortyRecorder] Our own sims: the queue, when it may run and its routes.
// One sim at a time, what a person asked for before the weekly run, saved in
// <storage>/loot/simc-queue.json so a restart goes on with it.
//
//   GET    /loot/simc          available, running, queue, blocked, failed
//   POST   /loot/simc          { cids | 'raid', content, targets?, replace? }
//   DELETE /loot/simc/:job
//   DELETE /loot/simc          every waiting job (lootEdit)
//   POST   /pulldesk/pulling   { state: 'start' | 'end', encounterId } (member)
//
// lootEdit does all of it. With the Loot setting sims.raiders on, a lootView
// member gets their own characters only, within the limits below.
//
// Off unless GUILD_CLOUD_SIMC_PATH points to a file. It never runs from an
// hour before a raid night to an hour after it, nor around a pull.

import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CALENDAR_TYPE, CONFIG_ID, nightsBetween } from './calendar.mjs';
import { charIdOk, simKey, targetsOf } from './loot.mjs';
import { characterKey } from './members.mjs';
import { weekOf } from './plans.mjs';
import { readJsonSafe, writeFileAtomic } from './safe-json.mjs';
import { SimcError, SPECS, itemRows, specOf } from './simc-items.mjs';
import { mayReplace, toSimRecord } from './simc-record.mjs';
import { cleanRunDirs, runSimc, runStages, threadsFor } from './simc-runner.mjs';
import { createTierSets, pastRaids } from './tier-sets.mjs';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const RAID_PAD_MS = HOUR;
const PULL_MS = 20 * MINUTE;
const LFR = 17;
// Pull starts from one member with no claimed pull in between before theirs stop counting.
const MAX_UNCLAIMED = 3;
const STALE_ARMORY_MS = HOUR;
const TICK_MS = 5000;
const FLUSH_HOLD_MS = 2 * MINUTE;
// Waits before trying again: the loot table loads, the armory answers.
const RETRIES = { table: Array(10).fill(MINUTE), armory: [MINUTE, 5 * MINUTE, 15 * MINUTE] };
const MAX_JOBS = 200;
const KEPT = 'Kept the pasted sim. Choose Replace to sim over it.';
const MAX_FAILED = 40;
const TIMEOUT_MINUTES = 30;
// Tuesday's reset (15:00 UTC) and two hours.
const WEEKLY_AFTER_MS = 17 * HOUR;
const CONTENTS = new Set(['raid-myth', 'raid-heroic']);
// Enemies per target bucket. Jobs keep the number.
const ENEMIES = { st: 1, '2t': 2, aoe: 5 };
// A raider's limits: sims of theirs waiting, and started within 24 hours.
const MAX_WAITING = 3;
const MAX_DAILY = 6;
const DAY = 24 * HOUR;
const WEEKLY_NAME = 'Weekly run';
const NOT_YOURS = 'You can only sim your own characters';
const OFFICERS_ONLY = 'Only officers can sim for now';
const NO_ACCESS = "Only officers can see or change other people's loot";
const JOB_ID = /^j[a-z0-9]{6,30}$/;
const TIER_KEY = { head: 'HEAD', shoulder: 'SHOULDER', chest: 'CHEST', hands: 'HAND', legs: 'LEGS' };
const DIDNT_FINISH = "The sim didn't finish, so nothing changed. The server log says why.";

const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const own = (v, k) => (isPlain(v) && Object.hasOwn(v, k) ? v[k] : undefined);

/** A failure that says itself why, or one to try again later (a key of RETRIES). */
class JobError extends Error {}
class Later extends Error {
  constructor(kind, message) {
    super(message);
    this.kind = kind;
  }
}

const isText = (v) => typeof v === 'string';
const jobOk = (j) =>
  isPlain(j) && isText(j.id) && JOB_ID.test(j.id) && charIdOk(j.cid) && CONTENTS.has(j.content) &&
  Number.isInteger(j.specId) && Object.values(ENEMIES).includes(j.targets) && (j.reason === 'person' || j.reason === 'weekly');
const queueOk = (q) =>
  isPlain(q) && q.v === 1 && Array.isArray(q.jobs) && q.jobs.every(jobOk) &&
  (q.failed === undefined || (Array.isArray(q.failed) && q.failed.every(isPlain))) &&
  (q.gear === undefined || isPlain(q.gear)) && (q.weekly === undefined || isText(q.weekly)) &&
  (q.starts === undefined || isPlain(q.starts));

/**
 * What itemRows needs, from data only: each boss's item level from the newest
 * pasted Raidbots sims that carry it, else from the Loot settings; tier pieces
 * from Blizzard (`known`, tier-sets.mjs), else from the sims' catalyst rows.
 * Bosses without a level are left out with a warning.
 */
export const simContent = ({ table, sims, settings, content, known = {} }) => {
  const raidIds = new Set((table?.raids ?? []).map((r) => r.id));
  const past = pastRaids(table?.raids ?? []);
  const pasted = Object.values(sims ?? {})
    .flatMap((charSims) => Object.values(charSims))
    .filter((r) => r?.source === 'raidbots' && !r.old)
    .sort((a, b) => b.simmedAt - a.simmedAt);
  const bossIlvl = {};
  const tierSets = Object.fromEntries(Object.entries(known).map(([cls, pieces]) => [cls, { ...pieces }]));
  for (const record of pasted) {
    const items = Object.entries(record.items ?? {}).filter(([, item]) => raidIds.has(item.instanceId));
    const cls = Object.hasOwn(SPECS, record.specId) ? SPECS[record.specId].cls.toUpperCase() : null;
    for (const [itemId, item] of items) {
      const slot = TIER_KEY[item.slot];
      if (!item.catalyst || !cls || !slot || past.has(item.instanceId)) continue;
      // Listed under the drop itself, the row doesn't say which piece it became.
      if (String(item.catalyst.source) === itemId) continue;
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

  const difficulty = content === 'raid-heroic' ? 'Heroic' : 'Mythic';
  const missing = [];
  const missingRaids = [];
  const raids = [];
  for (const raid of table?.raids ?? []) {
    const set = own(settings?.[content === 'raid-heroic' ? 'simLevelsHeroic' : 'simLevels'], String(raid.id));
    const bosses = (raid.bosses ?? []).filter((boss) => {
      // An officer's level for the boss, then what pasted sims show, then the raid's.
      bossIlvl[boss.journalId] = own(set?.bosses, String(boss.journalId)) ?? bossIlvl[boss.journalId] ?? set?.ilvl;
      if (bossIlvl[boss.journalId]) return true;
      missing.push(boss.name);
      return false;
    });
    if (bosses.length) raids.push({ ...raid, bosses });
    else if (raid.bosses?.length) missingRaids.push(raid.name);
  }
  const error =
    !raids.length && missingRaids.length
      ? `No ${difficulty} item level for ${missingRaids.join(', ')}. Set it in Loot settings, or paste a Raidbots sim of that raid.`
      : null;
  return {
    table: { ...table, raids },
    content: { difficulty: content, bossIlvl, tierSets, pastRaids: [...past] },
    warnings: missing.length ? [`Not simmed, no ${difficulty} item level for: ${missing.join(', ')}`] : [],
    error,
  };
};

/** Raid time around `at`: { kind, why, until } or null. */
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
  return until === null ? null : { kind: 'raid', why: 'Sims wait until raid is over', until };
};

/** What decides whether the weekly run sims someone again: what they wear and what there is to try (itemRows). */
const printOf = (sim, rows) =>
  crypto
    .createHash('sha1')
    .update(JSON.stringify([sim.talents, sim.gear.map((g) => [g.slot, g.itemId, g.ilvl, g.bonusIds, g.enchantId, g.gemIds]), rows]))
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
  tmpRoot = os.tmpdir(),
} = {}) => {
  const { context } = loot;
  const tierSets = createTierSets({ dir: context.dir, journal: () => context.lootJournal()?.journal, now, log });
  const exe = String(env.GUILD_CLOUD_SIMC_PATH ?? '').trim();
  const minutes = Number.parseFloat(env.GUILD_CLOUD_SIMC_TIMEOUT_MINUTES);
  const limitMs = timeoutMs ?? (minutes > 0 ? minutes : TIMEOUT_MINUTES) * MINUTE;
  const fresh = () => ({ v: 1, jobs: [], failed: [], weekly: '', weeklyOn: false, gear: {}, starts: {} });
  const file = path.join(context.dir, 'simc-queue.json');
  const store = context.createJsonStore('simc-queue.json', fresh);
  let checked = null;
  /**
   * Before the first read: a damaged file comes back from its backup, like any
   * store's. What still isn't a queue is set aside, and we start empty.
   */
  const check = () =>
    (checked ??= (async () => {
      try {
        const { value } = await readJsonSafe(file, { log: (line) => log(line), backupOnRead: false });
        if (value === null || queueOk(value)) return;
      } catch (error) {
        if (error.code !== 'DAMAGED_JSON') throw error;
      }
      const aside = `${file}.damaged-${now()}`;
      await fsp.rename(file, aside);
      await writeFileAtomic(file, JSON.stringify(fresh()));
      log(`[simc] The sim queue file could not be read. It was kept as ${path.basename(aside)} and the queue starts empty.`);
    })().catch((error) => {
      checked = null;
      throw error;
    }));
  const read = async () => {
    await check();
    return { ...fresh(), ...(await store.read()) };
  };
  const change = async (fn) => {
    await check();
    await store.update((stored) => {
      const data = { ...fresh(), ...stored };
      return { ...data, ...fn(data) };
    });
  };

  const pulls = new Map(); // `member|boss` -> { at, boss }
  const unclaimed = new Map(); // member -> pull starts since their last claimed pull
  const kept = new Map(); // job id -> its finished stages (runStages)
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

  /** Ids only, to lootEdit holders and, while raiders may sim, to each character's owner. */
  const changed = async (...cids) => {
    try {
      const on = (await context.settings()).simRaiders;
      const team = on ? await context.team() : null;
      const owners = new Map();
      for (const cid of cids) {
        const id = own(own(team?.players, own(own(team?.chars, cid), 'player')), 'discordId');
        if (id) owners.set(String(id), { cid });
      }
      await context.notify('lootSimQueue', { cid: cids[0] }, owners);
    } catch {
      // The app asks again on its own.
    }
  };

  const pullBlock = () => {
    for (const [key, pull] of pulls) if (now() - pull.at >= PULL_MS) pulls.delete(key);
    if (!pulls.size) return null;
    const latest = [...pulls.values()].reduce((a, b) => (b.at > a.at ? b : a));
    return { kind: 'pull', why: `A pull is running (${latest.boss})`, until: latest.at + PULL_MS };
  };

  /** Why nothing may run now: { why, until: ms | null }, or null. */
  const blocked = async () => {
    if (now() < heldUntil) return { kind: 'restart', why: 'The server is about to restart', until: heldUntil };
    const pull = pullBlock();
    if (pull) return pull;
    const busy = pullDesk()?.busy?.();
    if (busy) return { kind: 'busy', why: busy, until: null };
    try {
      // strict: a calendar that can't be read is not an empty one.
      return raidBlock((await collab.peek(CALENDAR_TYPE, CONFIG_ID, { strict: true }))?.data, now());
    } catch {
      // collab.mjs has logged it, once; this is asked every few seconds.
      return { kind: 'calendar', why: "The raid calendar can't be read", until: null };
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
    if (stale(entry)) throw new Later('armory', "Couldn't read this character from the armory. Try again later.");
    if (!entry.sim?.gear?.length) {
      throw new JobError('Blizzard has no recent gear for this character. Log out in raid gear, then try again.');
    }
    return { ...entry.sim, lastLogin: entry.lastLogin };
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
    const key = simKey({ content: job.content, specId: sim.specId, targets: targetsOf(job.targets) });
    const sims = await loot.sims.simsOf();
    const existing = own(own(sims, job.cid), key);
    const printKey = `${job.cid}|${key}`;
    // As it is now: a person may have joined it since it started.
    const latest = async () => (await read()).jobs.find((j) => j.id === job.id) ?? job;
    const ruleOf = (j) => ({ reason: j.reason, replace: j.replace, askedAt: j.askedAt ?? j.at });
    const asked = await latest();
    // One pasted while this waited: don't run for minutes for nothing.
    if (!mayReplace(existing, ruleOf(asked), character)) return asked.reason === 'weekly' ? null : KEPT;

    const table = await context.table();
    if (table.pending > 0) throw new Later('table', 'The loot table is still loading. Try again in a few minutes.');
    const settings = await context.settings();
    const { sets: known } = await tierSets.of(table.raids, { signal });
    stoppedCheck(signal);
    const data = simContent({ table, sims, settings, content: job.content, known });
    if (data.error) throw new JobError(data.error);
    const { items, warnings } = itemRows({ character, table: data.table, content: data.content });
    if (!items.length) throw new JobError('Nothing in the loot table fits this character.');
    const print = printOf(character, items);
    const same = existing?.source === 'simc' && (await read()).gear[printKey] === print;
    if (same && (await latest()).reason === 'weekly') return null;

    const deadline = now() + limitMs;
    const result = await runStages({
      character,
      items,
      options: { targets: job.targets, threads: threadsFor(env) },
      run: (input) => runSimc({ command: command ?? [exe], input, timeoutMs: deadline - now(), signal, tmpRoot }),
      onStage,
      keep: kept.get(job.id) ?? kept.set(job.id, {}).get(job.id),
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
    const final = await latest();
    const saved = await loot.sims.saveOwn(
      { cid: job.cid, ...record, importedAt: now(), by: final.by, byName: final.byName },
      (stored) => mayReplace(stored, ruleOf(final), character),
    );
    if (!saved) return final.reason === 'weekly' ? null : KEPT;
    await change((d) => ({ gear: { ...d.gear, [printKey]: print } }));
    return null;
  };

  // Failures from before there were target counts were all one target.
  const withoutFailure = (failed, job) =>
    failed.filter((f) => f.cid !== job.cid || f.content !== job.content || (f.targets ?? 1) !== job.targets);

  /** Take the job off the queue, with why nothing changed (null: it worked). */
  const finish = (id, message) =>
    change((data) => {
      const job = data.jobs.find((j) => j.id === id);
      if (!job) return {};
      const failed = withoutFailure(data.failed, job);
      kept.delete(id);
      if (message) failed.push({ id, cid: job.cid, content: job.content, targets: job.targets, at: now(), message });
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
          void changed(job.cid);
        });
        await finish(job.id, message);
      } catch (error) {
        if (controller.signal.aborted) {
          // Stopped for a pull, raid time or a restart: first again.
          await change((d) => ({ jobs: [...d.jobs].sort((a, b) => (b.id === job.id) - (a.id === job.id)) }));
        } else if (error instanceof Later && RETRIES[error.kind][job.tries?.[error.kind] ?? 0]) {
          const tried = job.tries?.[error.kind] ?? 0;
          const again = { tries: { ...job.tries, [error.kind]: tried + 1 }, notBefore: now() + RETRIES[error.kind][tried] };
          await change((d) => ({ jobs: d.jobs.map((j) => (j.id === job.id ? { ...j, ...again } : j)) }));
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
        void changed(job.cid);
      });
    void changed(job.cid);
  };

  // ---- The queue ---------------------------------------------------------------------

  // A start from the future is from a clock that was wrong: it doesn't count.
  const lastDay = (times) =>
    Array.isArray(times) ? times.filter((at) => now() - at < DAY && at - now() < 5 * MINUTE) : [];
  const waitingOf = (jobs, member) =>
    jobs.filter((j) => j.id !== running?.id && j.reason === 'person' && j.by === member).length;

  /**
   * Add jobs; the same character, content, spec and target count joins the one
   * waiting. For a `raider` all or none are added, within their limits:
   * `refused` says which. Checked in the same update, so two requests can't both pass.
   */
  const enqueue = async (wanted, raider = null) => {
    const ids = [];
    let refused = null;
    await change((data) => {
      const jobs = [...data.jobs];
      let { failed } = data;
      let added = 0;
      for (const job of wanted) {
        const at = jobs.findIndex(
          (j) => j.cid === job.cid && j.content === job.content && j.specId === job.specId && j.targets === job.targets,
        );
        if (at >= 0) {
          // A person asking for a weekly job makes it theirs, until they
          // cancel it. Joining one that a person asked for doesn't.
          if (job.reason === 'person') {
            const weekly = jobs[at].reason === 'weekly';
            jobs[at] = {
              ...jobs[at], reason: 'person',
              ...(weekly ? { by: job.by, byName: job.byName, weekly: true } : {}),
              ...(job.replace ? { replace: true, askedAt: now() } : {}),
              // Asking again tries right away; a raider's waits its turn.
              ...(raider === null ? { notBefore: undefined, tries: undefined } : {}),
            };
            if (weekly) added += 1;
          }
          ids.push(jobs[at].id);
        } else if (jobs.length < MAX_JOBS) {
          const id = `j${now().toString(36)}${crypto.randomBytes(4).toString('hex')}`;
          jobs.push({ id, ...job, at: now() });
          ids.push(id);
          added += 1;
        }
        failed = withoutFailure(failed, job);
      }
      if (raider === null || !added) return { jobs, failed };
      const used = lastDay(data.starts[raider]);
      if (waitingOf(data.jobs, raider) + added > MAX_WAITING) {
        refused = `You have ${MAX_WAITING} sims waiting. Wait for one to finish.`;
      } else if (used.length + added > MAX_DAILY) {
        refused = `That was your ${MAX_DAILY}th sim today. Try again tomorrow.`;
      }
      if (refused) return {};
      const starts = Object.fromEntries(
        Object.entries(data.starts).map(([id, times]) => [id, lastDay(times)]).filter(([, times]) => times.length),
      );
      starts[raider] = [...used, ...Array(added).fill(now())];
      return { jobs, failed, starts };
    });
    return { ids: refused ? [] : ids, refused };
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
    const on = (await context.settings()).simWeekly;
    const data = await read();
    const week = weekOf(now());
    const due = now() >= Date.parse(`${week}T00:00:00Z`) + WEEKLY_AFTER_MS;
    if (on !== data.weeklyOn) {
      // Switched on: the first run is the coming Tuesday's.
      await change(() => ({ weeklyOn: on, weekly: on && due ? week : '' }));
      return;
    }
    if (!on || !due || data.weekly === week) return;
    const team = await context.team();
    const { jobs } = jobsFor(team, mains(team), { reason: 'weekly', by: '', byName: WEEKLY_NAME });
    await enqueue(jobs);
    await change(() => ({ weekly: week }));
  };

  const step = async () => {
    if (closed) return;
    if (!running && !available()) return;
    // Stopping comes first: nothing below may keep a sim running.
    const block = await blocked();
    if (running && block) running.controller.abort();
    if (!available()) return;
    await weekly();
    if (running || block || closed) return;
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

  /** The roster characters on this member's own card. */
  const ownCids = async (member) => {
    const team = await context.team();
    const pid = member ? context.playerOf(team, member) : null;
    const chars = pid && isPlain(team?.chars) ? Object.entries(team.chars) : [];
    return new Set(chars.filter(([cid, c]) => charIdOk(cid) && c?.player === pid).map(([cid]) => cid));
  };

  /** All of it, or with `raider` (their Discord id) only their own characters. */
  const state = async (raider = null) => {
    const mine = raider === null ? null : await ownCids(raider);
    const data = await read();
    // `mine`: they asked for it themselves, so they may cancel it.
    const view = ({ id, cid, content, specId, reason, targets, by }) => ({
      id, cid, content, specId, reason, targets: targetsOf(targets),
      ...(mine ? { mine: reason === 'person' && by === raider } : {}),
    });
    const shown = (entry) => !mine || mine.has(entry.cid);
    const job = running ? data.jobs.find((j) => j.id === running.id) : null;
    const waiting = data.jobs.filter((j) => j !== job);
    // As step() picks them: what a person asked for first.
    const order = [...(job ? [job] : []), ...waiting.filter((j) => j.reason === 'person'), ...waiting.filter((j) => j.reason !== 'person')];
    return {
      v: 2,
      available: true,
      ...(mine ? { own: true } : {}),
      running: job && shown(job) ? { ...view(job), ...running.progress } : null,
      queue: waiting.filter(shown).map((j) => ({ ...view(j), ahead: order.indexOf(j) })),
      blocked: await blocked(),
      failed: data.failed.filter(shown).map((f) => ({ ...f, targets: targetsOf(f.targets) })),
      ...(mine
        ? {
            left: {
              waiting: Math.max(0, MAX_WAITING - waitingOf(data.jobs, raider)),
              today: Math.max(0, MAX_DAILY - lastDay(data.starts[raider]).length),
            },
          }
        : {}),
    };
  };

  const add = async (req, res, io, raider) => {
    const body = await io.readBody(req, 16 * 1024);
    if (!CONTENTS.has(body?.content)) return io.fail(res, 400, 'Only Mythic and Heroic raid can be simmed');
    const targets = body.targets ?? 'st';
    if (typeof targets !== 'string' || !Object.hasOwn(ENEMIES, targets)) return io.fail(res, 400, 'Pick 1, 2 or 5 targets');
    const team = await context.team();
    const all = body.cids === 'raid';
    if (all && raider !== null) return io.fail(res, 403, NOT_YOURS);
    const cids = all ? mains(team) : body.cids;
    if (!Array.isArray(cids) || !cids.length || cids.length > MAX_JOBS || !cids.every(charIdOk)) {
      return io.fail(res, 400, 'Pick characters on the roster');
    }
    if (raider !== null) {
      const mine = await ownCids(raider);
      if (!cids.every((cid) => mine.has(cid))) return io.fail(res, 403, NOT_YOURS);
    }
    const table = await context.table();
    const sims = await loot.sims.simsOf();
    const { error } = simContent({ table, sims, settings: await context.settings(), content: body.content });
    if (error) return io.fail(res, 400, error);
    const by = String(io.person.discordId ?? '');
    const byName = String(io.person.userName ?? '');
    const { jobs, skipped } = jobsFor(team, [...new Set(cids)], {
      content: body.content, targets: ENEMIES[targets], reason: 'person', by, byName, replace: body.replace === true,
    });
    // No point in running what may not be saved.
    const stays = jobs.filter((job) => {
      const key = simKey({ content: job.content, specId: job.specId, targets });
      return !mayReplace(own(own(sims, job.cid), key), { ...job, askedAt: now() });
    });
    const wanted = jobs.filter((job) => !stays.includes(job));
    const { ids: queued, refused } = await enqueue(wanted, raider);
    if (refused) return io.fail(res, 429, refused);
    if (queued.length) void changed(...wanted.map((j) => j.cid));
    void tick();
    return io.json(res, 200, { queued, kept: stays.map((j) => j.cid), skipped });
  };

  /**
   * One job, waiting or running, or one `failed` entry. A `raider` only gets a
   * job they asked for on their own character, or a failure of one; anything
   * else is answered like an id that doesn't exist.
   */
  const remove = async (res, id, io, raider) => {
    if (!JOB_ID.test(id)) return io.json(res, 200, { deleted: false });
    const mine = raider === null ? null : await ownCids(raider);
    let job;
    let failure;
    let back = false;
    await change((d) => {
      job = d.jobs.find((j) => j.id === id && (!mine || (mine.has(j.cid) && j.reason === 'person' && j.by === raider)));
      failure = d.failed.find((f) => f.id === id && (!mine || mine.has(f.cid)));
      let { failed } = d;
      if (job) failed = withoutFailure(failed, job);
      if (failure) failed = failed.filter((f) => f.id !== id);
      // The weekly run's sim stays when a raider takes back their wish for it.
      back = mine !== null && job?.weekly === true;
      const weekly = () => ({
        ...job, reason: 'weekly', by: '', byName: WEEKLY_NAME, weekly: undefined, replace: undefined, askedAt: undefined,
      });
      const jobs = back ? d.jobs.map((j) => (j === job ? weekly() : j)) : d.jobs.filter((j) => j !== job);
      return { jobs, failed };
    });
    if (job && !back) {
      kept.delete(id);
      if (running?.id === id) running.controller.abort();
    }
    const gone = job ?? failure;
    if (gone) void changed(gone.cid);
    return io.json(res, 200, { deleted: Boolean(gone) });
  };

  /** Everything waiting; the running sim goes on. */
  const clear = async (res, io) => {
    let waiting = [];
    await change((d) => {
      waiting = d.jobs.filter((j) => j.id !== running?.id);
      return { jobs: d.jobs.filter((j) => j.id === running?.id) };
    });
    for (const job of waiting) kept.delete(job.id);
    if (waiting.length) void changed(...waiting.map((j) => j.cid));
    return io.json(res, 200, { deleted: waiting.length });
  };

  const handle = async (req, res, rest, io) => {
    const officer = (await io.can('lootEdit')) === true;
    if (!officer && (await io.can('lootView')) !== true) return io.fail(res, 403, NO_ACCESS);
    const clearing = rest.length === 0 && req.method === 'DELETE';
    if (clearing && !officer) return io.fail(res, 403, NO_ACCESS);
    if (!available()) return io.json(res, 200, { available: false });
    // null: an officer. Else whose own characters this is about.
    const raider = officer ? null : String(io.person.discordId ?? '');
    if (!officer && !(await context.settings()).simRaiders) {
      if (req.method === 'GET') return io.json(res, 200, { v: 2, available: false, own: true });
      return io.fail(res, 403, OFFICERS_ONLY);
    }
    if (rest.length === 0 && req.method === 'GET') return io.json(res, 200, await state(raider));
    if (rest.length === 0 && req.method === 'POST') return add(req, res, io, raider);
    if (clearing) return clear(res, io);
    if (rest.length === 1 && req.method === 'DELETE') return remove(res, rest[0], io, raider);
    return io.fail(res, 404, 'Unknown API route');
  };

  /**
   * A raider's app saw a raid pull start or end. Kept in memory only. Only that
   * member's end, or 20 minutes, lifts their start.
   */
  const pulling = async (req, res, io) => {
    const body = await io.readBody(req, 1024);
    const id = body?.encounterId;
    if (!['start', 'end'].includes(body?.state) || !Number.isInteger(id) || id <= 0) return io.fail(res, 400, 'Invalid pull');
    if (body.difficultyId === LFR) return io.json(res, 200, {});
    const member = String(io.person.discordId ?? '');
    const key = `${member}|${id}`;
    if (body.state === 'end') {
      pulls.delete(key);
      return io.json(res, 200, {});
    }
    // No sims on this server: nothing to hold back.
    if (!running && !available()) return io.json(res, 200, {});
    const starts = (unclaimed.get(member) ?? 0) + 1;
    unclaimed.set(member, starts);
    while (unclaimed.size > 500) unclaimed.delete(unclaimed.keys().next().value);
    if (starts > MAX_UNCLAIMED) return io.json(res, 200, {});
    // eslint-disable-next-line no-control-regex -- it goes into the log
    const boss = String(body.encounterName ?? '').replace(/[\u0000-\u001f\u007f-\u009f]/g, '').slice(0, 60) || `Encounter ${id}`;
    pullBlock(); // drops the old ones
    if (![...pulls.keys()].some((k) => k.endsWith(`|${id}`))) {
      log(`[simc] Sims wait: ${io.person.userName ?? member} reported a pull of ${boss}`);
    }
    pulls.set(key, { at: now(), boss });
    while (pulls.size > 100) pulls.delete(pulls.keys().next().value);
    running?.controller.abort();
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
    /** Their pull was claimed: their start signals count again. */
    claimed: (member) => unclaimed.delete(String(member ?? '')),
    tick,
    available,
    idle: async () => {
      await ticking;
      await running?.done;
    },
    start: () => {
      if (!exe || timer || closed) return;
      if (!available()) log('[simc] GUILD_CLOUD_SIMC_PATH is not a file: our own sims are off');
      void cleanRunDirs(tmpRoot);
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
