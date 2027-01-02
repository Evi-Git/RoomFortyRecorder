// Pull desk: the server side of per-pull wipe reports.
//
// Flow for one pull:
//   1. When a raid encounter ends, every raider's app POSTs /claim. The first
//      one is told to upload; the rest are told it's already handled.
//   2. That app PUTs the pull's filtered, gzipped combat log to /pulls/:id/log.
//   3. This server analyzes it (pulldesk-analyze.mjs), stores the report,
//      and posts a summary to the boss's Discord channel.
//
// Everything lives under <storage>/pulldesk/:
//   index.json         pull summaries + per-boss settings (note, avoidable
//                      spells, Discord channel)
//   reports/<id>.json  full reports
//   logs/<id>.log.gz   uploaded log slices, kept LOG_RETENTION_DAYS so reports
//                      can be recomputed after a note or avoidable list change

import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import { formatTime, MAX_LOG_TEXT_BYTES, METERS_LINE_PREFIX, parseNote } from './pulldesk-analyze.mjs';
import { createAnalysisPool } from './analysis-pool.mjs';
import { abilityStats, listNights, summarizeNight, summarizeProgression, wipeCause } from './pulldesk-summary.mjs';
import { isReset, numberPulls } from './pulldesk-resets.mjs';
import { createJournal, journalAbilities, norm } from './journal.mjs';
import { fetchFightMeters, fetchReportExtras, fetchReportPulls, reportCode } from './pulldesk-import.mjs';
import { wclHandle } from './recruit-clients.mjs';
import { createSeason, seasonBosses } from './season.mjs';
import { createTopLogs } from './toplogs.mjs';
import { createWclCompare } from './pulldesk-wcl-compare.mjs';
import { serverSlug } from './recruit-analyze.mjs';
import { weekOf } from './plans.mjs';
import { buildPrep, RAID_BUFFS, rawPrep } from './consumables.mjs';
import { sendFile } from './startup.mjs';
import { readJsonSafe, writeFileAtomic, writeJsonSafe } from './safe-json.mjs';
import { addUploader, mayUploadFor, scanFullLog } from './pull-upload-access.mjs';

// Bump to refetch extras (consumables, avoidable hits) for imported pulls.
// 3: also damage, healing and damage taken (for Trends).
const WCL_EXTRAS_VERSION = 3;

// Bump to recheck old pulls (with logs still kept) for new report fields.
export const PREP_VERSION = 4;
// Reports from this version on have the boss's finer health line (`pace`). One
// from the version before gets only that, when the server is idle (addPace).
const PACE_SINCE = 4;
// The index is saved after this many of them, so a restart goes on from there.
const PACE_SAVE_EVERY = 20;
const KNOWN_AURAS = new Set(RAID_BUFFS.flatMap((b) => b.ids));

const MAX_LOG_BYTES = 40 * 1024 * 1024; // gzipped upload
// Upload validation unzips on libuv's thread pool; the analysis itself
// (unzip + decode + analyzePull) runs in a worker thread (analysis-pool.mjs).
const gunzipAsync = promisify(zlib.gunzip);
// Analyses at least this long are logged (a re-run of every pull would
// otherwise write a line per pull).
const SLOW_ANALYSIS_MS = 1000;
const gunzipBytes = (gz) => gunzipAsync(gz, { maxOutputLength: MAX_LOG_TEXT_BYTES });
// A pull's full combat log (every line, gzipped) for the app's Logs page.
const MAX_FULL_BYTES = 150 * 1024 * 1024;
// Meters the app works out (src/parsing/PullMeters.ts): 3 counts every hit
// in damage taken (1.9.32); 4 counts like the Logs page / Warcraft Logs
// (1.9.88). Older ones are re-requested.
const METERS_VERSION = 4;
const CLAIM_MATCH_SECONDS = 120; // claims this close together are one pull
const CLAIM_DURATION_SLACK = 3; // seconds of disagreement on pull length
const CLAIM_STALE_MS = 60 * 1000; // a chosen uploader that never uploaded
// Raiders' apps claim a pull within a second or two of each other. Wait this
// long, then pick the one with the most complete log (most kept lines):
// someone who disconnected or stood far away has a partial log.
const CLAIM_WINDOW_MS = 3000;
const NIGHT_CUTOFF_HOURS = 6; // pulls before 6am count as the night before
// A claim with no log after this long never got one (nobody uploading): it
// still counts in the summaries, from what the claim said.
const STALE_CLAIM_MS = 10 * 60 * 1000;
// Whose run a pull is gets asked again for this long, at most this often when someone looks.
const RUN_RECHECK_MS = 30 * 24 * 60 * 60 * 1000;
const RUN_LOOK_MS = 60 * 1000;
// An imported pull within this of an existing one is the same pull.
const IMPORT_MATCH_MS = 60 * 1000;
const MAX_IMPORT_REPORTS = 10;
// Several raiders' apps may backfill the same night: the first gets the
// pull for this long, the rest skip it (and retry later if it never lands).
const BACKFILL_LOCK_MS = 5 * 60 * 1000;
const MAX_BACKFILL_CHECK = 500;
// A pull whose analysis keeps failing on this server's code: stop asking
// raiders' apps to send it again after this many tries (a new PREP_VERSION
// tries again).
const MAX_ANALYSIS_TRIES = 3;
const MAX_NOTE_CHARS = 100 * 1024;

const DEFAULT_DIFFICULTIES = 'normal,heroic,mythic';
/**
 * The difficulties whose pulls we take (GUILD_CLOUD_PULLDESK_DIFFICULTIES).
 * A bare `mythic` is what .env.example used to ship, so a .env that says it
 * never chose it and gets today's default; `mythic-only` is that choice.
 */
export const parseDifficulties = (value) => {
  const text = String(value ?? '').trim().toLowerCase();
  if (text === 'mythic-only') return new Set(['mythic']);
  return new Set(
    (text === '' || text === 'mythic' ? DEFAULT_DIFFICULTIES : text)
      .split(',')
      .map((name) => name.trim())
      .filter(Boolean),
  );
};
// 233 is flex Mythic (raids like Kith'ix whose Mythic takes 10-30 players):
// tracked and labelled as Mythic.
const DIFFICULTY_NAMES = { 14: 'normal', 15: 'heroic', 16: 'mythic', 17: 'lfr', 233: 'mythic' };

const parseChannelMap = (value) => {
  const map = {};
  for (const pair of String(value || '').split(',')) {
    const [encounterId, channelId] = pair.split(':').map((part) => part.trim());
    if (/^\d+$/.test(encounterId) && /^\d+$/.test(channelId || '')) {
      map[encounterId] = channelId;
    }
  }
  return map;
};

const nightOf = (ms) => {
  const date = new Date(ms - NIGHT_CUTOFF_HOURS * 60 * 60 * 1000);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
};

const readRawBody = async (req, maxBytes) => {
  const chunks = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > maxBytes) throw Object.assign(new Error('Request body too large'), { status: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
};

/**
 * Progression = every pull up to and including the first kill on each
 * difficulty (in all recorded history, Warcraft Logs imports included);
 * reclears = everything after. `killedBefore` (a boss setting) makes it
 * all reclears.
 */
export const splitAtFirstKill = (pulls, killedBefore) => {
  const ordered = [...pulls].sort((a, b) => (a.startedAt || 0) - (b.startedAt || 0));
  if (killedBefore) return { progression: [], reclear: ordered };
  const firstKill = new Map();
  ordered.forEach((pull) => {
    if (pull.result === 'kill' && !firstKill.has(pull.difficultyId)) firstKill.set(pull.difficultyId, pull.startedAt || 0);
  });
  const progression = [];
  const reclear = [];
  ordered.forEach((pull) => {
    const kill = firstKill.get(pull.difficultyId);
    (kill === undefined || (pull.startedAt || 0) <= kill ? progression : reclear).push(pull);
  });
  return { progression, reclear };
};

/**
 * @param {object} options
 * @param {string} options.storage        the guild cloud storage directory
 * @param {Function} options.readBody     server.mjs JSON body reader
 * @param {Function} options.json         server.mjs JSON responder
 * @param {Function} options.fail         server.mjs error responder
 * @param {(discordId: string) => Promise<string[]|null>} options.memberRoleNames
 * @param {string} options.botToken       Discord bot token, for channel posts
 * @param {(pulls: object[]) => Promise<Map<string, 'guild'|'personal'>|null>} [options.runsOf]
 *   whose run each pull is (attendance.mjs); without it every pull is ours
 * @param {() => void} [options.onPace]
 *   the pulls pace.mjs picks from may have changed
 * @param {object} options.env            process.env
 */
// Analyze widgets (the app's WidgetSpec): only known fields, sane sizes.
const WIDGET_KINDS = new Set([
  'castEfficiency', 'cooldownWindow', 'procConsumption', 'buffUptime',
  'resourceWaste', 'count', 'breakdown', 'activeTime',
]);
const str = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);
const num = (v, lo, hi) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : undefined);
const int = (v, lo, hi) => (Number.isInteger(v) && v >= lo && v <= hi ? v : undefined);
const spellRef = (v) => {
  const name = str(v?.name, 80);
  if (!name) return undefined;
  const id = int(v?.id, 1, 2 ** 31);
  return id ? { name, id } : { name };
};
const spellList = (v) => (Array.isArray(v) ? v.slice(0, 20).map(spellRef).filter(Boolean) : undefined);
const oneOf = (v, list) => (list.includes(v) ? v : undefined);
export const cleanWidgets = (list) => {
  if (!Array.isArray(list) || list.length > 40) return null;
  const out = [];
  const ids = new Set();
  for (const w of list) {
    if (!w || typeof w !== 'object' || !WIDGET_KINDS.has(w.kind)) return null;
    const id = str(w.id, 40);
    if (!id || ids.has(id)) return null;
    ids.add(id);
    const clean = {
      id,
      kind: w.kind,
      title: str(w.title, 80),
      spell: spellRef(w.spell),
      cooldown: num(w.cooldown, 0, 3600),
      charges: int(w.charges, 1, 10),
      ends: w.ends === 'buff' ? 'buff' : num(w.ends, 0, 600),
      spells: spellList(w.spells),
      min: int(w.min, 1, 50),
      goodSpells: spellList(w.goodSpells),
      what: oneOf(w.what, ['casts', 'hits', 'dispels', 'interrupts']),
      power: int(w.power, 0, 100),
      metric: oneOf(w.metric, ['healing', 'damage']),
      show: oneOf(w.show, ['table', 'timeline', 'number']),
      talent: Array.isArray(w.talent) ? w.talent.slice(0, 10).filter((e) => int(e, 1, 2 ** 31)) : undefined,
      target: num(w.target, 0, 1),
      optional: w.optional === true ? true : undefined,
    };
    Object.keys(clean).forEach((k) => clean[k] === undefined && delete clean[k]);
    if (clean.talent && !clean.talent.length) delete clean.talent;
    out.push(clean);
  }
  return out;
};

export const createPullDesk = (options) => {
  const { readBody, json, fail, memberRoleNames, botToken, env } = options;
  // Central permission check (permissions.mjs); without it, the .env roles.
  const can = options.can || null;
  // A Discord channel's name for Boss settings (coach.mjs), or null.
  const lookUpChannel = options.channelName || (async () => null);
  const channelNameOf = async (id) => {
    if (!id) return null;
    let timer;
    const late = new Promise((resolve) => {
      timer = setTimeout(() => resolve(null), 3000);
    });
    try {
      // Promise.resolve().then: a lookup that throws before returning a promise is caught too.
      const asked = Promise.resolve()
        .then(() => lookUpChannel(id))
        .catch(() => null);
      return await Promise.race([asked, late]);
    } finally {
      clearTimeout(timer);
    }
  };
  const dir = path.join(options.storage, 'pulldesk');
  const indexFile = path.join(dir, 'index.json');
  const reportFile = (id) => path.join(dir, 'reports', `${id}.json`);
  // Meters live in their own file: summaries read many reports, and the
  // meters are the bulk of one.
  const metersFile = (id) => path.join(dir, 'meters', `${id}.json`);
  const fullFile = (id) => path.join(dir, 'full', `${id}.log.gz`);

  // The Logs page's mitigations read buff descriptions (Wowhead, a few a
  // second) and talent trees (Blizzard). Fetched on first open, that took a
  // minute or two; done here when the full log arrives, the page finds them
  // cached. Buffs: friendly casters on players. Specs: from COMBATANT_INFO.
  // Takes a scan of the full log (scanFullLog) or the gzipped log itself.
  const warmFullLog = async (source) => {
    const { buffs, specs } = Buffer.isBuffer(source) ? await scanFullLog(source) : source;
    await Promise.all([...specs].map((id) => journal.talents(id).catch(() => null)));
    const ids = [...buffs];
    // The same lookup the app makes (no difficulty), all of it, at the
    // journal's own pace.
    for (let i = 0; i < ids.length; i += 400) {
      await journal.spells(ids.slice(i, i + 400), 0, 400, Infinity);
    }
    console.log(`[pulldesk] Warmed ${ids.length} buff descriptions and ${specs.size} talent trees`);
  };

  // At start-up, the last few days' full logs: pulls sent before this
  // warm-up existed, and any whose warm-up a restart cut short. Already
  // cached lookups cost nothing, so this is quick after the first time.
  const warmRecent = async () => {
    const since = Date.now() - 3 * 24 * 60 * 60 * 1000;
    const recent = index.pulls.filter((pull) => pull.hasFull && pull.createdAt >= since);
    for (const pull of recent) {
      try {
        await warmFullLog(await fsp.readFile(fullFile(pull.id)));
      } catch {
        // Gone or unreadable: the page looks it up when opened.
      }
    }
  };
  // The counting rules an app says its meters use (MeterRules.ts in the app).
  // Apps from before it existed send nothing: 0.
  const rulesOf = (value) => {
    const n = Number(value);
    return Number.isInteger(n) && n > 0 ? Math.min(n, 1e6) : 0;
  };
  // Everything the app can send for a pull is here. `rules` is the sender's
  // rules version: a pull whose stored meters were counted by older rules is
  // not complete for an app that has newer ones (it replaces them), but is for
  // an app with the same or older rules (nothing newer to bring).
  const metersCurrent = (pull, rules = 0) =>
    Boolean(pull?.hasLog && pull.appMeters && (pull.metersV || 2) >= METERS_VERSION && (pull.metersRules || 0) >= rules);
  // A refresh with these rules failed on this server's code every time: more
  // sends won't help until the server changes (PREP_VERSION), so the pull
  // counts as complete for that sender. The pull itself stays as it was.
  const refreshGaveUp = (pull, rules) => {
    const failed = pull?.refreshFailed;
    return Boolean(
      failed && failed.prep === PREP_VERSION && rules === failed.rules && failed.n >= MAX_ANALYSIS_TRIES && pull.hasLog,
    );
  };
  const complete = (pull, rules = 0) =>
    Boolean((metersCurrent(pull, rules) && pull.hasFull) || refreshGaveUp(pull, rules));
  const logFile = (id) => path.join(dir, 'logs', `${id}.log.gz`);

  // Warcraft Logs, for importing pulls the app didn't capture. Someone is
  // usually waiting on these (imports, Compare, icons), so this handle may
  // spend up to 95% of the hour; the background crawls stop at 85%.
  const wcl = wclHandle(
    options.wcl,
    {
      clientId: env.GUILD_CLOUD_WCL_CLIENT_ID || '',
      clientSecret: env.GUILD_CLOUD_WCL_CLIENT_SECRET || '',
      baseUrl: env.GUILD_CLOUD_WCL_URL || undefined,
    },
    { budgetShare: 0.95 },
  );
  // Bulk work nobody waits on (a whole-tier import, extras and meters for
  // imported pulls) stops at 85% like the crawls, leaving the rest for clicks.
  const bulkWcl = wcl.forConsumer ? wcl.forConsumer({ budgetShare: 0.85 }) : wcl;

  // Blizzard's Encounter Journal, for the Journal view and ability cards.
  // Warcraft Logs is a last source for spell icons.
  const journal =
    options.journal || createJournal({ storage: options.storage, env, wcl, bossName: (id) => bossName(id) });

  // The current raid's bosses in raid order (Logs page boss strip).
  const season = options.season || createSeason({ storage: options.storage, env, wcl });

  const trackedDifficulties = parseDifficulties(env.GUILD_CLOUD_PULLDESK_DIFFICULTIES);
  // Who can edit notes, avoidable spells and channels. Defaults to the live
  // viewer roles, which already means "raider+ and officers" here.
  const editorRoles = String(
    env.GUILD_CLOUD_PULLDESK_EDITOR_ROLES ?? env.GUILD_CLOUD_LIVE_VIEWER_ROLES ?? 'Raider+,Officer',
  )
    .split(',')
    .map((role) => role.trim().toLowerCase())
    .filter(Boolean);
  const envChannels = parseChannelMap(env.GUILD_CLOUD_PULLDESK_CHANNELS);
  const defaultChannel = String(env.GUILD_CLOUD_PULLDESK_DEFAULT_CHANNEL || '').trim();
  // Per-pull Discord posts are off by default: the app's Pull desk page has
  // the detail, and Discord gets the nightly summary and coaching clips.
  const postPulls = /^(1|true|yes|on)$/i.test(String(env.GUILD_CLOUD_PULLDESK_POST_PULLS || '').trim());
  const logRetentionDays = Number.parseFloat(env.GUILD_CLOUD_PULLDESK_LOG_DAYS || '30');
  // Only overridden by tests.
  const discordApi = env.GUILD_CLOUD_PULLDESK_DISCORD_API || 'https://discord.com/api/v10';

  // Guild-wide analysis settings (editable by the owner in the admin view).
    // Midnight's combat potions, by spell name (every quality and the
  // cauldron version share it). Kept in code; a saved list adds to it.
  const COMBAT_POTIONS = [
    "Light's Potential",
    'Potion of Recklessness',
    'Potion of Zealotry',
    'Draught of Rampant Abandon',
    // Patch 12.1. Liquid Luster's buff is called Lustrous Gleam (a pre-pot).
    'Liquid Luster',
    'Lustrous Gleam',
    'Alluring Nostrum',
  ];
  const DEFAULT_SETTINGS = { combatPotions: COMBAT_POTIONS };
  // `runs`: from here on each pull says whose run it is (see refreshRuns).
  let index = { pulls: [], bosses: {}, settings: { ...DEFAULT_SETTINGS }, runs: 1 };
  let saveQueue = Promise.resolve();
  let loaded = null;

  const load = async () => {
    await fsp.mkdir(path.join(dir, 'reports'), { recursive: true });
    await fsp.mkdir(path.join(dir, 'logs'), { recursive: true });
    // A damaged or missing index comes back from its newest backup
    // (safe-json.mjs); with no backup that reads, the server stops here.
    const read = await readJsonSafe(indexFile);
    if (read.from !== 'none') {
      const parsed = read.value || {};
      index = {
        pulls: Array.isArray(parsed.pulls) ? parsed.pulls : [],
        bosses: parsed.bosses && typeof parsed.bosses === 'object' ? parsed.bosses : {},
        settings: { ...DEFAULT_SETTINGS, ...(parsed.settings && typeof parsed.settings === 'object' ? parsed.settings : {}) },
        runs: 1,
      };
      // Pulls from before runs were told apart stay: today's roster can't
      // judge a night from when other people were on it.
      if (!parsed.runs) for (const pull of index.pulls) pull.run ??= 'guild';
      renumberAll();
      for (const pull of index.pulls) {
        // Cut off between the status and the log being saved: nothing to resume.
        if (pull.status === 'analyzing' && !pull.hasLog) pull.status = 'claimed';
        // Pulls from before postedAt: a re-sent log must not post them again.
        if (pull.postedAt == null && (pull.hasLog || pull.status === 'ready')) {
          pull.postedAt = pull.createdAt || Date.now();
        }
      }
      index.settings.combatPotions = [
        ...new Set([...COMBAT_POTIONS, ...(Array.isArray(index.settings.combatPotions) ? index.settings.combatPotions : [])]),
      ];
    }
  };

  const ready = () => {
    loaded ??= load().then(() => {
      const r = resumeAnalyzing();
      if (r) console.info(`[pulldesk] Finishing ${r} pulls a restart cut short`);
      const n = recheckForPrep();
      if (n) console.info(`[pulldesk] Rechecking ${n} pulls for consumables`);
      const w = queueWclExtras((pull) => (pull.wclExtras || 0) < WCL_EXTRAS_VERSION, true);
      if (w) console.info(`[pulldesk] Fetching consumables and avoidable hits for ${w} imported pulls`);
      warmRecent().catch(() => {});
    });
    return loaded;
  };

  // Summaries read many reports; cache them until the index changes.
  let indexVersion = 0;
  const summaryCache = new Map();
  const cached = async (key, build) => {
    const version = indexVersion;
    const hit = summaryCache.get(key);
    if (hit && hit.version === version) return hit.data;
    const data = await build();
    if (indexVersion === version) {
      summaryCache.set(key, { version, data });
      if (summaryCache.size > 50) summaryCache.delete(summaryCache.keys().next().value);
    }
    return data;
  };
  const withReports = (pulls) =>
    Promise.all(
      pulls.map(async (pull) => {
        let report = null;
        if (pull.status === 'ready') {
          try {
            report = JSON.parse(await fsp.readFile(reportFile(pull.id), 'utf8'));
          } catch {
            report = null;
          }
        }
        return { summary: summaryOf(pull), report };
      }),
    );

  const save = () => {
    const snapshot = JSON.stringify(index);
    saveQueue = saveQueue
      .then(() => writeJsonSafe(indexFile, snapshot, { backup: true }))
      .catch((error) => console.error('[pulldesk] Failed to save index', error));
    return saveQueue;
  };
  const persist = () => {
    indexVersion += 1;
    return save();
  };

  const bossSettings = (encounterId) => {
    const key = String(encounterId);
    index.bosses[key] ??= { note: '', avoidable: [], channelId: '' };
    return index.bosses[key];
  };

  const canView = async (req) => (can ? can(req, 'analysisView') : true);
  // Owner-only tools (whole-tier import). Without the permissions module
  // (tests), editors.
  const ownerOnly = async (req) =>
    options.isOwner ? options.isOwner(req.cloudUserId) && !req.headers?.['x-view-as-role'] : canEdit(req);
  const canEdit = async (req) => {
    if (can) return can(req, 'analysisEdit');
    if (editorRoles.length === 0) return true;
    const names = await memberRoleNames(req.cloudUserId);
    return Boolean(names?.some((name) => editorRoles.includes(name)));
  };

  // Top logs: Warcraft Logs' top 25 per spec and the Time trial tracks.
  const topLogs =
    options.topLogs ||
    createTopLogs({
      storage: options.storage,
      env,
      json,
      fail,
      readBody,
      season,
      wcl,
      isOfficer: (req) => canEdit(req),
      memberOf: (req) => req.cloudUserId || req.cloudUserName,
    });
  if (!options.noTimers) topLogs.start();

  const summaryOf = (pull) => ({
    id: pull.id,
    encounterId: pull.encounterId,
    encounterName: pull.encounterName,
    difficultyId: pull.difficultyId,
    night: pull.night,
    pullNumber: pull.pullNumber,
    totalPullNumber: pull.totalPullNumber,
    // Under 10 s: not counted or numbered (pulldesk-resets.mjs).
    reset: isReset(pull),
    createdAt: pull.createdAt,
    startedAt: pull.startedAt,
    uploadedBy: pull.uploadedBy || null,
    status: pull.status,
    result: pull.result,
    duration: pull.duration,
    bossPercent: pull.bossPercent,
    deaths: pull.deaths ?? null,
    wipeText: pull.wipeText ?? null,
    plan: pull.plan ?? null,
    avoidableHits: pull.avoidableHits ?? null,
    error: pull.error || null,
    source: pull.source || 'app',
    hasFull: Boolean(pull.hasFull),
    // Which counting rules and app version made the stored meters (0/null:
    // none, or from before the rules version existed).
    metersRules: pull.appMeters ? pull.metersRules || 0 : null,
    metersApp: pull.appMeters ? pull.metersApp || null : null,
  });

  // Somebody's own run (a pickup group): stored, but in no list, count, number
  // or Discord post.
  const isPersonal = (pull) => pull.run === 'personal';

  // Analyzed pulls, imported ones, and claims that never got a log (from what
  // the claim said). `countedPulls`: those the summaries count.
  const settledPulls = () => {
    const now = Date.now();
    return index.pulls.filter(
      (pull) => pull.status !== 'claimed' || now - pull.createdAt > STALE_CLAIM_MS,
    );
  };
  const countedPulls = () => settledPulls().filter((pull) => !isPersonal(pull));

  // A pull's health line is new, or whose run it is changed (pace.mjs).
  const tellPace = () => {
    try {
      options.onPace?.();
    } catch (error) {
      console.warn('[pulldesk] onPace hook failed', error?.message || error);
    }
  };

  // Pull numbers in time order for one boss and difficulty, per night and
  // overall. Needed after an import fills in earlier pulls.
  const renumber = (encounterId, difficultyId) => {
    const pulls = index.pulls.filter((p) => p.encounterId === encounterId && p.difficultyId === difficultyId);
    numberPulls(pulls.filter((p) => !isPersonal(p)));
    for (const p of pulls) if (isPersonal(p)) Object.assign(p, { pullNumber: 0, totalPullNumber: 0 });
  };

  // Whose run each pull is (`pull.run`), by who of the roster was in it
  // (attendance.mjs runsOf). 'guild' is for good: raiders who leave the roster
  // later don't take old nights with them. 'personal' is asked again, as a
  // second split group or a newly linked character can make it a guild run.
  // Looks at the last 30 days, and at `fresh`, a pull whose log was just read;
  // `first` when for the first time, the only time an older pull can be hidden.
  // One at a time; never rejects.
  let runsQueue = Promise.resolve();
  let runsAt = 0;
  const refreshRuns = (fresh = null, first = false) => {
    if (!options.runsOf) return runsQueue;
    runsAt = Date.now();
    runsQueue = runsQueue
      .then(async () => {
        const at = (pull) => pull.startedAt ?? pull.createdAt;
        const recent = Date.now() - RUN_RECHECK_MS;
        // However old, a pull's log can change the runs of the rest of its night.
        const open = index.pulls.filter(
          (pull) => pull.run !== 'guild' && (at(pull) > recent || (fresh !== null && Math.abs(at(pull) - at(fresh)) <= 24 * 60 * 60 * 1000)),
        );
        if (!open.length) return;
        // With the rest of their nights, which the split groups are in.
        const from = open.reduce((min, pull) => Math.min(min, at(pull)), Infinity) - 24 * 60 * 60 * 1000;
        const runs = await options.runsOf(
          index.pulls
            .filter((pull) => at(pull) >= from)
            .map((pull) => ({ id: pull.id, startedAt: at(pull), difficultyId: pull.difficultyId })),
        );
        if (!runs) return;
        const touched = new Map();
        for (const pull of open) {
          const run = runs.get(pull.id);
          if (pull.run === 'guild' || pull.run === run) continue;
          // Older nights can't be judged by today's roster: never hide one.
          if (at(pull) <= recent && !(first && pull === fresh) && run !== 'guild') continue;
          if (run) pull.run = run;
          else delete pull.run;
          touched.set(`${pull.encounterId}:${pull.difficultyId}`, pull);
        }
        if (!touched.size) return;
        for (const pull of touched.values()) renumber(pull.encounterId, pull.difficultyId);
        tellPace();
        await persist();
      })
      .catch((error) => console.warn('[pulldesk] Could not tell guild runs from personal ones', error?.message || error));
    return runsQueue;
  };

  // Numbers come from the pulls' durations (resets get none), so they are
  // worked out again for every boss on load: history from before resets were
  // skipped is fixed without a migration.
  const renumberAll = () => {
    const groups = new Set(index.pulls.map((p) => `${p.encounterId}:${p.difficultyId}`));
    groups.forEach((key) => {
      const [encounterId, difficultyId] = key.split(':').map(Number);
      renumber(encounterId, difficultyId);
    });
  };

  // A pull uploaded later from a raider's saved combat log (the app's
  // "Upload from combat log"). Placed by its real start time; returns the
  // pull to upload to, or upload: false if it already has a log.
  const backfill = async (req, res) => {
    const body = await readBody(req, 16 * 1024);
    const encounterId = Number(body.encounterId);
    const difficultyId = Number(body.difficultyId);
    const startedAt = Number(body.startedAt);
    const duration = Number(body.duration);
    if (
      !Number.isInteger(encounterId) ||
      !Number.isInteger(difficultyId) ||
      !Number.isFinite(startedAt) ||
      !Number.isFinite(duration) ||
      startedAt > Date.now() + 60000
    ) {
      return fail(res, 400, 'Invalid pull');
    }
    if (DIFFICULTY_NAMES[difficultyId]) options.onClaim?.(String(req.cloudUserId || req.cloudUserName));
    if (!trackedDifficulties.has(DIFFICULTY_NAMES[difficultyId])) {
      return json(res, 200, { skip: true });
    }
    const bossPercent = Number.isFinite(Number(body.bossPercent)) ? Number(body.bossPercent) : null;
    let pull = index.pulls.find(
      (p) =>
        p.encounterId === encounterId &&
        p.difficultyId === difficultyId &&
        Math.abs((p.startedAt ?? p.createdAt) - startedAt) <= IMPORT_MATCH_MS,
    );
    // hasFull: the server has the pull's full log already, so a re-send of the
    // log (newer meters rules) doesn't need to send it again.
    if (complete(pull, rulesOf(body.rules))) {
      return json(res, 200, { pullId: pull.id, upload: false, hasFull: Boolean(pull.hasFull) });
    }
    const who = String(req.cloudUserId || req.cloudUserName);
    if (pull && pull.backfillBy && pull.backfillBy !== who && Date.now() - (pull.backfillAt || 0) < BACKFILL_LOCK_MS) {
      return json(res, 200, { pullId: pull.id, upload: false, busy: true, hasFull: Boolean(pull.hasFull) });
    }

    if (!pull) {
      pull = {
        id: `${Math.round(startedAt).toString(36)}-${crypto.randomBytes(4).toString('hex')}`,
        encounterId,
        encounterName: String(body.encounterName || `Encounter ${encounterId}`).slice(0, 100),
        difficultyId,
        night: nightOf(startedAt),
        createdAt: startedAt,
        startedAt,
        claimDuration: duration,
        candidates: {},
        chosen: null,
        hasLog: false,
        result: body.result ? 'kill' : 'wipe',
        duration,
        bossPercent: body.result ? 0 : bossPercent,
        appBossPercent: body.result ? 0 : bossPercent,
        status: 'claimed',
      };
      index.pulls.push(pull);
      index.pulls.sort((a, b) => a.createdAt - b.createdAt);
      renumber(encounterId, difficultyId);
    } else if (pull.appBossPercent == null && bossPercent !== null && !body.result) {
      pull.appBossPercent = bossPercent;
    }
    pull.backfillBy = who;
    addUploader(pull, who);
    pull.backfillAt = Date.now();
    await persist();
    return json(res, 200, { pullId: pull.id, upload: true, hasFull: Boolean(pull.hasFull) });
  };

  // Which of these pulls (from a raider's saved log) does the server still
  // need a log for? Lets the app's automatic backfill upload only those.
  const backfillCheck = async (req, res) => {
    const body = await readBody(req, 256 * 1024);
    const pulls = Array.isArray(body?.pulls) ? body.pulls.slice(0, MAX_BACKFILL_CHECK) : [];
    const who = String(req.cloudUserId || req.cloudUserName);
    const now = Date.now();
    const rules = rulesOf(body?.rules);
    const missing = [];
    pulls.forEach((item, i) => {
      const encounterId = Number(item?.encounterId);
      const difficultyId = Number(item?.difficultyId);
      const startedAt = Number(item?.startedAt);
      if (!trackedDifficulties.has(DIFFICULTY_NAMES[difficultyId]) || !Number.isFinite(startedAt)) return;
      const pull = index.pulls.find(
        (p) =>
          p.encounterId === encounterId &&
          p.difficultyId === difficultyId &&
          Math.abs((p.startedAt ?? p.createdAt) - startedAt) <= IMPORT_MATCH_MS,
      );
      // Has a log, meters counted by these rules or newer, and the full log:
      // nothing to send.
      if (complete(pull, rules)) return;
      // Another raider's app is sending it right now.
      if (pull?.backfillBy && pull.backfillBy !== who && now - (pull.backfillAt || 0) < BACKFILL_LOCK_MS) return;
      // Its analysis failed every time on this server's code: sending the
      // log again won't help until the server changes.
      if (pull?.status === 'failed' && pull.failedPrep === PREP_VERSION && (pull.failures || 0) >= MAX_ANALYSIS_TRIES) return;
      // A live pull still in its claim window: the live upload will come.
      if (pull && pull.status === 'claimed' && now - pull.createdAt < STALE_CLAIM_MS) return;
      missing.push(i);
    });
    // `rules` echoes what this server applied, so an app can tell a server that
    // ignores the rules version (older) from one that checked against it.
    return json(res, 200, { missing, rules });
  };

  const importReports = async (codes, client = wcl) => {
    if (!wcl.configured) {
      throw Object.assign(new Error('Set GUILD_CLOUD_WCL_CLIENT_ID and GUILD_CLOUD_WCL_CLIENT_SECRET in the server .env (same as recruiting).'), { status: 400 });
    }
    const gameDifficulties = new Set(
      Object.entries(DIFFICULTY_NAMES)
        .filter(([, name]) => trackedDifficulties.has(name))
        .map(([id]) => Number(id)),
    );
    const results = [];
    const touched = new Set();
    for (const code of codes) {
      let fetched;
      try {
        // eslint-disable-next-line no-await-in-loop
        fetched = await fetchReportPulls(client, code, gameDifficulties);
      } catch (error) {
        results.push({ code, error: error.message });
        continue;
      }
      let added = 0;
      let skipped = 0;
      let filled = 0;
      for (const item of fetched.pulls) {
        // Warcraft Logs calls flex Mythic plain Mythic: keep it with the
        // app's own pulls of that boss (difficulty 233).
        if (item.difficultyId === 16 && index.pulls.some((p) => p.encounterId === item.encounterId && p.difficultyId === 233)) {
          item.difficultyId = 233;
          item.report.difficultyId = 233;
        }
        const same = index.pulls.find(
          (p) =>
            p.encounterId === item.encounterId &&
            p.difficultyId === item.difficultyId &&
            Math.abs((p.startedAt ?? p.createdAt) - item.startedAt) <= IMPORT_MATCH_MS,
        );
        // Already here with a report (from the app, or imported before).
        if (same && same.status !== 'claimed') {
          // Somebody chose to import it, so it is ours after all.
          if (same.run !== 'guild') {
            same.run = 'guild';
            touched.add(`${same.encounterId}:${same.difficultyId}`);
          }
          skipped += 1;
          continue;
        }
        const pull = same || {
          id: `${item.startedAt.toString(36)}-${crypto.randomBytes(4).toString('hex')}`,
          candidates: {},
          chosen: null,
          hasLog: false,
        };
        Object.assign(pull, {
          encounterId: item.encounterId,
          encounterName: item.encounterName,
          difficultyId: item.difficultyId,
          night: nightOf(item.startedAt),
          createdAt: same?.createdAt ?? item.startedAt,
          startedAt: item.startedAt,
          result: item.result,
          // The app's boss % (phases, rebirths) wins if a claim had one.
          bossPercent: same?.appBossPercent ?? item.bossPercent,
          duration: item.duration,
          deaths: item.report.deaths.length,
          wipeText: null,
          status: 'ready',
          source: 'wcl',
          run: 'guild',
          uploadedBy: 'Warcraft Logs',
          error: null,
        });
        const written = { ...item.report, id: pull.id, night: pull.night, startedAt: pull.startedAt, bossPercent: pull.bossPercent };
        // eslint-disable-next-line no-await-in-loop
        await writeFileAtomic(reportFile(pull.id), JSON.stringify(written));
        if (same) filled += 1;
        else {
          index.pulls.push(pull);
          added += 1;
        }
        try {
          options.onReport?.(pull, written);
        } catch (error) {
          console.warn('[pulldesk] onReport hook failed', error?.message || error);
        }
        touched.add(`${item.encounterId}:${item.difficultyId}`);
      }
      const bosses = [...new Set(fetched.pulls.map((p) => p.encounterName))];
      results.push({ code, title: fetched.title, bosses, added, filled, skipped });
    }
    touched.forEach((key) => {
      const [encounterId, difficultyId] = key.split(':').map(Number);
      renumber(encounterId, difficultyId);
    });
    index.pulls.sort((a, b) => a.createdAt - b.createdAt);
    tellPace();
    await persist();
    // Then consumables and avoidable hits for the new ones.
    queueWclExtras((pull) => (pull.wclExtras || 0) < WCL_EXTRAS_VERSION, true);
    return results;
  };

  // Compare with Warcraft Logs (owner only): their tables for one fight.
  const wclCompare = createWclCompare({ wcl });

  // ---- Whole-tier import from Warcraft Logs ----------------------------------

  // The guild's reports on Warcraft Logs, grouped by raid zone.
  const guildReportsByZone = async ({ name, realm, region, months }) => {
    if (!wcl.configured) {
      throw Object.assign(new Error('Set GUILD_CLOUD_WCL_CLIENT_ID and GUILD_CLOUD_WCL_CLIENT_SECRET in the server .env (same as recruiting).'), { status: 400 });
    }
    const slugs = [...new Set([serverSlug(realm), String(realm || '').toLowerCase().replace(/\s+/g, '-')].filter(Boolean))];
    let guildId = null;
    for (const slug of slugs) {
      try {
        // eslint-disable-next-line no-await-in-loop
        const data = await wcl.query(
          `query($name: String!, $slug: String!, $region: String!) {
            guildData { guild(name: $name, serverSlug: $slug, serverRegion: $region) { id } } }`,
          { name, slug, region: String(region || 'us').toUpperCase() },
        );
        guildId = data.guildData?.guild?.id || null;
      } catch {
        guildId = null;
      }
      if (guildId) break;
    }
    if (!guildId) {
      throw Object.assign(new Error(`${name}-${realm} (${String(region).toUpperCase()}) isn't on Warcraft Logs. Check the realm and region.`), { status: 404 });
    }
    const since = Date.now() - Math.min(Math.max(Number(months) || 4, 1), 12) * 30 * 86400000;
    const zones = new Map();
    for (let page = 1; page <= 40; page += 1) {
      // eslint-disable-next-line no-await-in-loop
      const data = await wcl.query(
        `query($guild: Int!, $start: Float!, $page: Int!) {
          reportData { reports(guildID: $guild, startTime: $start, limit: 100, page: $page) {
            has_more_pages data { code title startTime zone { id name } } } } }`,
        { guild: guildId, start: since, page },
      );
      const result = data.reportData?.reports;
      (result?.data || []).forEach((r) => {
        if (!r.zone?.id) return;
        const z = zones.get(r.zone.id) || { zoneId: r.zone.id, zoneName: r.zone.name, codes: [], first: r.startTime, last: r.startTime };
        z.codes.push(r.code);
        z.first = Math.min(z.first, r.startTime);
        z.last = Math.max(z.last, r.startTime);
        zones.set(r.zone.id, z);
      });
      if (!result?.has_more_pages) break;
    }
    return [...zones.values()].sort((a, b) => b.last - a.last);
  };

  // Background jobs run sequentially; one failure must never poison the queue.
  let backgroundQueue = Promise.resolve();
  const enqueueBackground = (label, fn) => {
    backgroundQueue = backgroundQueue
      .then(() => fn())
      .catch((error) => {
        console.error(`[pulldesk] Background job (${label}) failed`, error);
      });
    return backgroundQueue;
  };

  // Pull ids being analysed right now (an upload, a re-analysis or a resume),
  // plus a per-pull promise chain so background re-analyses never overlap with
  // a live upload or manual re-analysis of the same pull.
  const analysing = new Set();
  // Logs being received right now: { pull, who }.
  const receiving = new Set();
  const receive = (req, pull, body) => {
    const entry = { pull, who: req.cloudUserName };
    receiving.add(entry);
    return body.finally(() => receiving.delete(entry));
  };
  const pullLocks = new Map();
  const acquirePullLock = (pullId) => {
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    const prev = pullLocks.get(pullId) || Promise.resolve();
    const chain = prev.then(() => gate);
    pullLocks.set(pullId, chain);
    return {
      prev,
      release: () => {
        release();
        if (pullLocks.get(pullId) === chain) pullLocks.delete(pullId);
      },
    };
  };

  // One import at a time, in the background; the app polls its progress.
  let tierJob = { running: false, total: 0, done: 0, added: 0, skipped: 0, errors: [], finishedAt: null };
  const startTierImport = (codes) => {
    if (tierJob.running) return false;
    tierJob = { running: true, total: codes.length, done: 0, added: 0, skipped: 0, errors: [], finishedAt: null, startedAt: Date.now() };
    enqueueBackground('tier-import', async () => {
      try {
        for (let i = 0; i < codes.length; i += 5) {
          try {
            // eslint-disable-next-line no-await-in-loop
            const results = await importReports(codes.slice(i, i + 5), bulkWcl);
            results.forEach((r) => {
              if (r.error) tierJob.errors.push(`${r.code}: ${r.error}`);
              tierJob.added += (r.added || 0) + (r.filled || 0);
              tierJob.skipped += r.skipped || 0;
            });
          } catch (error) {
            tierJob.errors.push(error.message);
          }
          tierJob.done = Math.min(codes.length, i + 5);
        }
      } finally {
        tierJob.running = false;
        tierJob.finishedAt = Date.now();
      }
    });
    return true;
  };

  // ---- Analysis -------------------------------------------------------------

  // Unzip + decode + analyzePull run in a worker thread (analysis-pool.mjs) so
  // a long or odd log can't block the event loop. `gz`: the gzipped log when
  // the caller already has it (an upload); otherwise it's read from disk.
  // `priority`: 'high' for uploads, 'background' for every re-analysis.
  const analysisPool = createAnalysisPool({ env });
  const runAnalysis = async (pull, gz = null, priority = 'background') => {
    // Without a gz the pool reads the file when the job starts, not now: a
    // refresh upload may replace the log while this job waits in the queue.
    const logGz = gz ?? (() => fsp.readFile(logFile(pull.id)));
    const settings = bossSettings(pull.encounterId);
    // That week's cooldown plan (plans.mjs) replaces the boss note when it has
    // cooldowns. Plain data only: the analysis runs in a worker thread.
    let plan = null;
    try {
      plan = (await options.plans?.forPull(pull.encounterId, pull.difficultyId, pull.startedAt ?? pull.createdAt)) ?? null;
    } catch (error) {
      console.warn('[pulldesk] Could not read the cooldown plan', pull.id, error.message);
    }
    const { report, unzipMs, analyzeMs, chars, waitMs } = await analysisPool.analyze(
      logGz,
      {
        note: settings.note,
        plan,
        avoidable: settings.avoidable,
        combatPotions: index.settings.combatPotions,
      },
      { priority },
    );
    if (analyzeMs >= SLOW_ANALYSIS_MS) {
      console.log(
        `[pulldesk] Slow analysis: ${pull.id} took ${Math.round(analyzeMs)} ms (unzip ${Math.round(unzipMs)} ms, waited ${Math.round(waitMs)} ms, ${(chars / 1e6).toFixed(0)}M characters)`,
      );
    }

    // Name what raiders had at the pull (food, flask, runes...): aura names
    // and tooltips from Wowhead, cached on the server for good.
    try {
      report.prep = await namePrep(report);
    } catch (error) {
      console.warn('[pulldesk] Consumables lookup failed', error.message);
      report.prep = buildPrep(report, (id) => auraInfo(report, {}, id), index.settings.combatPotions);
    }

    // The app knows encounter-specific progress (phases, rebirths) that a
    // plain "lowest boss HP" can't see, so its number wins.
    if (Number.isFinite(pull.appBossPercent) && report.result !== 'kill') {
      report.bossPercent = pull.appBossPercent;
    }

    // Fill in names for avoidable spells we now know.
    let namesChanged = false;
    settings.avoidable.forEach((spell) => {
      const name = report.spellNames[spell.id];
      if (name && !spell.name) {
        spell.name = name;
        namesChanged = true;
      }
    });

    report.id = pull.id;
    report.night = pull.night;
    report.pullNumber = pull.pullNumber;
    report.totalPullNumber = pull.totalPullNumber;
    report.startedAt = pull.startedAt;
    report.createdAt = pull.createdAt;
    report.uploadedBy = pull.uploadedBy;
    report.noteUpdatedAt = settings.noteUpdatedAt || null;
    // Meters only come from the app (worked out from every line); a log
    // without them keeps any meters it had.
    // Newer counting rules replace older ones, never the reverse: a log from
    // an older app (racing a newer one) leaves the stored meters alone.
    if (report.meters) {
      const rules = rulesOf(report.meters.rules);
      if (!pull.appMeters || rules >= (pull.metersRules || 0)) {
        await fsp.mkdir(path.dirname(metersFile(pull.id)), { recursive: true });
        await writeFileAtomic(metersFile(pull.id), JSON.stringify(report.meters));
        pull.metersV = Number(report.meters.v) || 2;
        pull.metersRules = rules;
        pull.metersApp = typeof report.meters.app === 'string' ? report.meters.app.slice(0, 40) : null;
        pull.appMeters = true;
      }
      delete report.meters;
    }
    report.hasMeters = Boolean(pull.appMeters);
    await patching.get(pull.id);
    await writeFileAtomic(reportFile(pull.id), JSON.stringify(report));

    // Set below, so only a pull whose log was read before has it.
    const firstRead = pull.deaths === undefined;
    delete pull.failures;
    delete pull.failedPrep;
    Object.assign(pull, {
      status: 'ready',
      error: null,
      result: report.result,
      duration: report.duration,
      bossPercent: report.bossPercent,
      deaths: report.deaths.length,
      wipeText: report.wipe?.text || null,
      plan: report.plan.items.length > 0 ? report.plan.summary : null,
      avoidableHits: report.avoidable.reduce((total, row) => total + row.hits, 0),
    });
    // The real duration may turn a claimed pull into (or out of) a reset.
    renumber(pull.encounterId, pull.difficultyId);
    if (namesChanged) await persist();
    try {
      options.onReport?.(pull, report);
    } catch (error) {
      console.warn('[pulldesk] onReport hook failed', error?.message || error);
    }
    if (pull.run !== 'guild') await refreshRuns(pull, firstRead);
    // Only now: a pickup group's pull is never ours for a moment.
    setPace(pull, report.pace, PREP_VERSION);
    tellPace();
    return report;
  };

  // ---- The boss's finer health line (pace.mjs) -----------------------------------

  /** The pull's own note of its report's line: all but the line itself. */
  const setPace = (pull, { hp, step, ...rest }, version) => {
    void hp;
    void step;
    pull.pace = rest;
    pull.prepVersion = version;
  };
  // Not readable since the start (a damaged log, a locked file): next start again.
  const paceFailed = new Set();
  const lacksPace = (pull) =>
    pull.status === 'ready' && pull.hasLog && pull.source !== 'wcl' && pull.prepVersion === PACE_SINCE - 1 && !paceFailed.has(pull.id);

  const patching = new Map(); // pull id -> addPace writing its report
  let readingPace = false; // a moment's work: no reason for our own sims to stop (busy)
  let paceUnsaved = 0;
  /**
   * Reads the line out of one older pull's log into its report; the rest of the
   * report stays as it is. Takes no lock, so an upload never has to wait or is
   * turned away: an analysis of the same pull writes its report after this.
   */
  const addPace = async (id) => {
    const pull = index.pulls.find((p) => p.id === id);
    if (!pull || !lacksPace(pull)) return;
    try {
      readingPace = true;
      const { pace } = await analysisPool
        .run('pace', () => fsp.readFile(logFile(id)))
        .finally(() => {
          readingPace = false;
        });
      // That analysis brings the line of the newest log.
      if (!lacksPace(pull) || analysing.has(id) || pullLocks.has(id)) return;
      const write = (async () => {
        const report = JSON.parse(await fsp.readFile(reportFile(id), 'utf8'));
        await writeFileAtomic(reportFile(id), JSON.stringify({ ...report, pace }));
      })();
      patching.set(id, write.catch(() => {}));
      try {
        await write;
      } finally {
        patching.delete(id);
      }
      setPace(pull, pace, PACE_SINCE);
      paceUnsaved += 1;
    } catch (error) {
      paceFailed.add(id);
      console.warn(`[pulldesk] No health line for ${id}: ${error?.message || error}`);
    }
    if (paceUnsaved && (paceUnsaved >= PACE_SAVE_EVERY || !index.pulls.some(lacksPace))) {
      paceUnsaved = 0;
      // Nothing the summaries show has changed, so they stay cached.
      await save();
    }
  };
  /** A report's line, or null when it has none. */
  const paceLine = async (id) => {
    try {
      const hp = JSON.parse(await fsp.readFile(reportFile(id), 'utf8'))?.pace?.hp;
      return typeof hp === 'string' && hp ? hp : null;
    } catch {
      return null;
    }
  };

  const runLockedAnalysis = async (pull, gz = null, priority = 'background') => {
    const lock = acquirePullLock(pull.id);
    try {
      await lock.prev;
      analysing.add(pull.id);
      try {
        return await runAnalysis(pull, gz, priority);
      } finally {
        analysing.delete(pull.id);
      }
    } finally {
      lock.release();
    }
  };

  // Recompute recent reports for a boss after its note or avoidable list
  // changed, so tonight's pulls reflect the new plan.
  const reanalyzeRecent = async (encounterId) => {
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    const pulls = index.pulls.filter(
      (pull) =>
        pull.encounterId === encounterId &&
        pull.status === 'ready' &&
        pull.source !== 'wcl' &&
        pull.createdAt >= cutoff,
    );
    for (const pull of pulls) {
      try {
        await runLockedAnalysis(pull);
      } catch (error) {
        console.warn('[pulldesk] Reanalysis failed', pull.id, error.message);
      }
    }
    await persist();
    return pulls.length;
  };

  // A cooldown plan changed: recheck that boss and difficulty's recent pulls
  // of the plan's week (ready, not imported). A burst of edits is one recheck, 30 s after the last one.
  const mythicOfDifficulty = (difficultyId) => (difficultyId === 233 ? 16 : difficultyId);
  // The plan covers the whole raid week, so every pull of that week gets the
  // recheck (the newest PLAN_RECHECK_MAX; older ones keep their report until
  // something else re-analyses them).
  const PLAN_RECHECK_MAX = 60;
  // What the last check of each plan used (a hash of its assignments), so an
  // edit that can't change the check (notes, ability kinds, order, realms)
  // is not re-analysed. In memory: the first change after a restart rechecks.
  const planPrints = new Map();
  const printOf = (plan) =>
    plan ? crypto.createHash('sha1').update(JSON.stringify([plan.assignments, plan.phaseSkipped])).digest('hex') : 'none';
  const reanalyzePlanWeek = async ({ id, encounterId, difficultyId, week }) => {
    let print = 'none';
    try {
      print = printOf(await options.plans?.forPull(encounterId, difficultyId, Date.parse(`${week}T15:00:00Z`)));
    } catch {
      // Could not read the plan: recheck anyway.
      planPrints.delete(id);
    }
    if (planPrints.get(id) === print) return 0;
    planPrints.set(id, print);
    const pulls = index.pulls
      .filter(
        (pull) =>
          pull.encounterId === encounterId &&
          mythicOfDifficulty(pull.difficultyId) === difficultyId &&
          pull.status === 'ready' &&
          pull.source !== 'wcl' &&
          weekOf(pull.startedAt ?? pull.createdAt) === week,
      )
      .sort((a, b) => (b.startedAt ?? b.createdAt) - (a.startedAt ?? a.createdAt))
      .slice(0, PLAN_RECHECK_MAX);
    for (const pull of pulls) {
      try {
        await runLockedAnalysis(pull);
      } catch (error) {
        console.warn('[pulldesk] Reanalysis failed', pull.id, error.message);
      }
    }
    if (pulls.length) await persist();
    return pulls.length;
  };
  const planTimers = new Map();
  const planDebounceMs = options.planDebounceMs ?? 30000;
  const planChanged = (change) => {
    clearTimeout(planTimers.get(change.id));
    const timer = setTimeout(() => {
      planTimers.delete(change.id);
      enqueueBackground('plan-recheck', () => reanalyzePlanWeek(change));
    }, planDebounceMs);
    timer.unref?.();
    planTimers.set(change.id, timer);
  };
  const stopPlanChanges = options.plans?.onChange?.(planChanged);

  // After an avoidable or potion change: recheck the older pulls too (those
  // with a log still kept), one at a time in the background.
  const auraInfo = (report, looked, id) => {
    if (looked[id]) return looked[id];
    const name = report.prepRaw?.auraNames?.[id];
    return name ? { name, text: '' } : null;
  };

  const namePrep = async (report) => {
    const ids = [
      ...new Set((report.prepRaw?.players || []).flatMap((p) => p.auras.map(([, id]) => id))),
    ].filter((id) => !KNOWN_AURAS.has(id));
    // Wowhead tooltips (no Blizzard keys needed, but tests run without
    // either, so only when the journal is set up).
    const looked = journal.configured && ids.length ? (await journal.spells(ids, 0, ids.length, Infinity)).spells : {};
    return buildPrep(report, (id) => auraInfo(report, looked, id), index.settings.combatPotions);
  };

  /**
   * Imported pulls get consumables, avoidable hits and potion counts from
   * Warcraft Logs (one report at a time, in the background).
   */
  const fetchWclExtras = async (pulls) => {
    const byReport = new Map();
    for (const pull of pulls) {
      let report;
      try {
        // eslint-disable-next-line no-await-in-loop
        report = JSON.parse(await fsp.readFile(reportFile(pull.id), 'utf8'));
      } catch {
        continue;
      }
      if (!report.wclReport || !report.wclFight) continue;
      const list = byReport.get(report.wclReport) || [];
      list.push({ pull, report });
      byReport.set(report.wclReport, list);
    }
    for (const [code, items] of byReport) {
      const avoid = [...new Set(items.map((i) => i.pull.encounterId))].flatMap((id) => bossSettings(id).avoidable);
      let extras;
      try {
        // eslint-disable-next-line no-await-in-loop
        extras = await fetchReportExtras(bulkWcl, code, items.map((i) => i.report.wclFight), {
          abilityIds: avoid.map((a) => a.id),
          abilityNames: avoid.map((a) => a.name).filter(Boolean),
          potionNames: index.settings.combatPotions,
        });
      } catch (error) {
        console.warn(`[pulldesk] Warcraft Logs extras for ${code} failed`, error.message);
        continue;
      }
      // Meters for Trends, for pulls without the app's own.
      let meters = new Map();
      const needMeters = items.filter((i) => !i.pull.appMeters).map((i) => i.report.wclFight);
      if (needMeters.length) {
        try {
          // eslint-disable-next-line no-await-in-loop
          meters = await fetchFightMeters(bulkWcl, code, needMeters);
        } catch (error) {
          console.warn(`[pulldesk] Warcraft Logs meters for ${code} failed`, error.message);
        }
      }
      for (const { pull, report } of items) {
        const x = extras.get(report.wclFight);
        if (!x) continue;
        report.prepRaw = {
          players: x.players.map((p) => ({ guid: p.guid, name: p.name, specId: p.specId, ...rawPrep(p.args) })),
          auraNames: x.auraNames,
          sourceNames: x.sourceNames,
        };
        report.combatPotionsUsed = x.potions;
        report.avoidable = x.avoidable;
        try {
          // eslint-disable-next-line no-await-in-loop
          report.prep = await namePrep(report);
        } catch {
          report.prep = buildPrep(report, (id) => auraInfo(report, {}, id), index.settings.combatPotions);
        }
        // eslint-disable-next-line no-await-in-loop
        await writeFileAtomic(reportFile(pull.id), JSON.stringify(report));
        const m = meters.get(report.wclFight);
        if (m && !pull.appMeters && (m.damage.length || m.healing.length)) {
          const specOf = new Map(x.players.map((p) => [p.name, p.specId]));
          const rows = (list) =>
            list.map((r) => ({ name: r.name, specId: specOf.get(r.name) || 0, total: r.total, abilities: [] }));
          // eslint-disable-next-line no-await-in-loop
          await fsp.mkdir(path.dirname(metersFile(pull.id)), { recursive: true });
          // eslint-disable-next-line no-await-in-loop
          await writeFileAtomic(
            metersFile(pull.id),
            JSON.stringify({
              v: 'wcl',
              source: 'wcl',
              bucketSeconds: 5,
              duration: m.seconds || pull.duration || 0,
              damage: rows(m.damage),
              healing: rows(m.healing),
              taken: rows(m.taken),
              mitigation: [],
            }),
          );
          pull.wclMeters = true;
        }
        pull.wclExtras = WCL_EXTRAS_VERSION;
      }
    }
  };

  // `onlyMissing`: skip pulls that got their extras while this waited.
  const queueWclExtras = (filter = () => true, onlyMissing = false) => {
    if (!wcl.configured) return 0;
    const pulls = index.pulls.filter((pull) => pull.source === 'wcl' && pull.status === 'ready' && filter(pull));
    if (!pulls.length) return 0;
    enqueueBackground('wcl-extras', async () => {
      const todo = onlyMissing ? pulls.filter((p) => (p.wclExtras || 0) < WCL_EXTRAS_VERSION) : pulls;
      if (!todo.length) return;
      try {
        await fetchWclExtras(todo);
      } catch (error) {
        console.warn('[pulldesk] Warcraft Logs extras failed', error.message);
      }
      await persist();
    });
    return pulls.length;
  };

  // Pulls analyzed before consumables existed, with their logs still kept.
  // Pulls left 'analyzing' by a restart (update-server.cmd mid-raid): their
  // log is on disk, so finish the analysis instead of waiting for a re-send.
  const resumeAnalyzing = () => {
    const pulls = index.pulls.filter((pull) => pull.status === 'analyzing' && pull.hasLog);
    if (!pulls.length) return 0;
    pulls.forEach((pull) => analysing.add(pull.id));
    enqueueBackground('resume-analyzing', async () => {
      for (const pull of pulls) {
        const lock = acquirePullLock(pull.id);
        try {
          // eslint-disable-next-line no-await-in-loop
          await lock.prev;
          // eslint-disable-next-line no-await-in-loop
          await runAnalysis(pull);
        } catch (error) {
          console.error('[pulldesk] Analysis failed again', pull.id, error);
          pull.status = 'failed';
          pull.error = error.message;
          pull.failures = (pull.failures || 0) + 1;
          pull.failedPrep = PREP_VERSION;
        } finally {
          analysing.delete(pull.id);
          lock.release();
        }
      }
      await persist();
    });
    return pulls.length;
  };

  const recheckForPrep = () => {
    const pulls = index.pulls.filter(
      (pull) =>
        pull.status === 'ready' && pull.hasLog && pull.source !== 'wcl' && (pull.prepVersion || 0) < PREP_VERSION && !lacksPace(pull),
    );
    if (!pulls.length) return 0;
    enqueueBackground('recheck-prep', async () => {
      for (const pull of pulls) {
        try {
          // eslint-disable-next-line no-await-in-loop
          await runLockedAnalysis(pull);
        } catch {
          pull.prepVersion = PREP_VERSION; // log gone: don't retry forever
        }
      }
      await persist();
    });
    return pulls.length;
  };

  /**
   * Night by night: each raider's total and time in pulls per meter, and the
   * raid's, from the stored meters. The app turns these into rates.
   */
  const metersTrends = async (pulls, progressionIds = new Set()) => {
    const KINDS = ['damage', 'healing', 'taken', 'mitigation'];
    const nights = new Map(); // night -> { pulls, seconds, raid: {kind: total} }
    const raiders = new Map(); // name -> { specId, nights: { night: { seconds, pulls, kind: total } } }
    for (const pull of pulls) {
      let meters;
      try {
        // eslint-disable-next-line no-await-in-loop
        meters = JSON.parse(await fsp.readFile(metersFile(pull.id), 'utf8'));
      } catch {
        continue;
      }
      const seconds = Number(meters.duration) || pull.duration || 0;
      if (!seconds) continue;
      const night = nights.get(pull.night) || {
        night: pull.night,
        pulls: 0,
        kills: 0,
        seconds: 0,
        raid: {},
        // 'first' (the night of the first kill) or 'kills' (a reclear).
        phase: 'kills',
      };
      if (progressionIds.has(pull.id)) night.phase = 'first';
      night.pulls += 1;
      if (pull.result === 'kill') night.kills += 1;
      night.seconds += seconds;
      const present = new Set();
      KINDS.forEach((kind) => {
        (meters[kind] || []).forEach((row) => {
          night.raid[kind] = (night.raid[kind] || 0) + row.total;
          const r = raiders.get(row.name) || { name: row.name, specId: row.specId || 0, nights: {} };
          const n = r.nights[pull.night] || { seconds: 0, pulls: 0 };
          if (!present.has(row.name)) {
            n.seconds += seconds;
            n.pulls += 1;
            present.add(row.name);
          }
          n[kind] = (n[kind] || 0) + row.total;
          r.nights[pull.night] = n;
          raiders.set(row.name, r);
        });
      });
      nights.set(pull.night, night);
    }
    return {
      nights: [...nights.values()].sort((a, b) => a.night.localeCompare(b.night)),
      raiders: [...raiders.values()].sort((a, b) => a.name.localeCompare(b.name)),
    };
  };

  const reanalyzeOlder = (filter) => {
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    const pulls = index.pulls.filter(
      (pull) =>
        pull.status === 'ready' && pull.hasLog && pull.source !== 'wcl' && pull.createdAt < cutoff && filter(pull),
    );
    if (!pulls.length) return 0;
    enqueueBackground('reanalyze-older', async () => {
      for (const pull of pulls) {
        try {
          // eslint-disable-next-line no-await-in-loop
          await runLockedAnalysis(pull);
        } catch {
          // Its log may have been cleaned up; the old report stays.
        }
      }
      await persist();
    });
    return pulls.length;
  };

  // ---- Discord -----------------------------------------------------------------

  const channelFor = (encounterId) =>
    bossSettings(encounterId).channelId || envChannels[String(encounterId)] || defaultChannel;

  const discordPost = async (pull, report) => {
    if (isReset(pull) || isPersonal(pull)) return; // not a pull of ours: no post
    const channelId = channelFor(pull.encounterId);
    if (!channelId || !botToken) return;
    // One post per pull, even if the log is analysed again or uploaded twice.
    if (pull.postedAt) return;
    pull.postedAt = Date.now();
    await persist();

    const kill = report.result === 'kill';
    const title = `Pull ${pull.pullNumber} · ${report.encounterName} (${report.difficulty}) · ${
      kill ? 'KILL' : `Wipe at ${report.bossPercent ?? '?'}%`
    } · ${formatTime(report.duration)}`;

    const fields = [];
    if (report.deaths.length > 0) {
      const lines = report.deaths
        .slice(0, 6)
        .map(
          (death) =>
            `\`${formatTime(death.t)}\` ${death.name} · ${death.killingBlow?.spellName || 'unknown'}`,
        );
      if (report.deaths.length > 6) lines.push(`…and ${report.deaths.length - 6} more`);
      fields.push({ name: `Deaths (${report.deaths.length})`, value: lines.join('\n') });
    }

    if (report.plan.items.length > 0) {
      const { summary } = report.plan;
      const shown = report.plan.items.filter((item) => item.status !== 'ontime').slice(0, 6);
      // A cooldown nobody cast isn't in the log, so the analysis has no name
      // for it: the journal's spell cache, with a short wait for a new one.
      const unnamed = [...new Set(shown.filter((item) => !item.spellName).map((item) => item.spellId))];
      let looked = {};
      // Not gated on journal.configured (Blizzard keys): the cache and Wowhead work without them.
      if (typeof journal?.spells === 'function' && unnamed.length) {
        try {
          looked = (await journal.spells(unnamed, 0, unnamed.length, 3000)).spells;
        } catch {
          looked = {};
        }
      }
      const problems = shown
        .map((item) => {
          const spell = item.spellName || looked[item.spellId]?.name || `spell ${item.spellId}`;
          const detail =
            item.status === 'late' || item.status === 'early'
              ? `${item.status} by ${Math.abs(item.delta)}s`
              : item.status;
          return `\`${formatTime(item.t)}\` ${item.name} · ${spell} · ${detail}`;
        });
      fields.push({
        name: `Cooldown plan: ${summary.ontime} on time, ${summary.late + summary.early} off, ${summary.missed} missed`,
        value: problems.join('\n') || 'Everything on time.',
      });
    }

    if (report.avoidable.length > 0) {
      fields.push({
        name: 'Avoidable hits',
        value: report.avoidable
          .slice(0, 5)
          .map((row) => `${row.name} · ${row.hits}`)
          .join('\n'),
      });
    }

    const body = {
      embeds: [
        {
          title,
          description: kill ? 'Boss down.' : report.wipe?.text || undefined,
          color: kill ? 0x2ecc71 : 0xe74c3c,
          fields: fields.map((field) => ({ ...field, value: field.value.slice(0, 1024) })),
          footer: { text: `Uploaded by ${pull.uploadedBy || 'unknown'} · open the Pull desk in the app for details` },
        },
      ],
      allowed_mentions: { parse: [] },
    };

    const send = () =>
      fetch(`${discordApi}/channels/${encodeURIComponent(channelId)}/messages`, {
        method: 'POST',
        headers: { Authorization: `Bot ${botToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10000),
      });
    // A post that clearly did not go out gives the next upload another go; a
    // timeout may have gone out, so that one counts as posted.
    const notPosted = () => {
      delete pull.postedAt;
      persist();
    };
    try {
      let response = await send();
      if (response.status === 429) {
        const data = await response.json().catch(() => ({}));
        const waitMs = Math.min(5000, Math.max(0, Number(data?.retry_after) * 1000) || 1000);
        await new Promise((resolve) => {
          setTimeout(resolve, waitMs);
        });
        response = await send();
      }
      if (!response.ok) {
        console.warn(
          `[pulldesk] Discord post to ${channelId} failed: ${response.status} ${await response.text().catch(() => '')}`,
        );
        notPosted();
      }
    } catch (error) {
      console.warn('[pulldesk] Discord post failed', error.message);
      // Never reached Discord: safe to try again later. Timeouts keep postedAt.
      if (['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN'].includes(error?.cause?.code)) notPosted();
    }
  };

  // ---- Housekeeping ------------------------------------------------------------

  const pruneLogs = async () => {
    if (!(logRetentionDays > 0)) return 0;
    const cutoff = Date.now() - logRetentionDays * 24 * 60 * 60 * 1000;
    // Counted from when the log arrived (logAt), so a log uploaded today for an
    // old pull (manual upload, late backfill, rules refresh) gets the full
    // retention. Pulls stored before logAt existed use their own date.
    const old = index.pulls.filter(
      (pull) => Math.max(pull.createdAt, pull.logAt || 0) < cutoff && (pull.hasLog || pull.hasFull),
    );
    for (const pull of old) {
      await fsp.unlink(logFile(pull.id)).catch(() => {});
      await fsp.unlink(fullFile(pull.id)).catch(() => {});
      pull.hasLog = false;
      pull.hasFull = false;
    }
    if (old.length > 0) await persist();
    return old.length;
  };

  // The daily clean-up (server.mjs) calls this: old logs go even when nobody
  // has uploaded a pull. One run at a time; persist() is already queued, so
  // it is safe next to an upload.
  let housekeeping = null;
  const housekeep = () => {
    // First anything the full logs are still needed for (boss timelines), then
    // the deletion; a failure there never stops the clean-up.
    housekeeping ??= Promise.resolve(options.onHousekeep?.())
      .catch((error) => console.warn(`[pulldesk] Clean-up hook failed: ${error?.message || error}`))
      .then(() => pruneLogs())
      .finally(() => {
        housekeeping = null;
      });
    return housekeeping;
  };

  // ---- Routes ----------------------------------------------------------------------

  const claim = async (req, res) => {
    const body = await readBody(req, 16 * 1024);
    const encounterId = Number(body.encounterId);
    const difficultyId = Number(body.difficultyId);
    const duration = Number(body.duration);
    if (!Number.isInteger(encounterId) || !Number.isInteger(difficultyId) || !Number.isFinite(duration)) {
      return fail(res, 400, 'Invalid pull');
    }

    // Any raid pull that reaches us, tracked or not (simc-queue.mjs).
    if (DIFFICULTY_NAMES[difficultyId]) options.onClaim?.(String(req.cloudUserId || req.cloudUserName));
    if (!trackedDifficulties.has(DIFFICULTY_NAMES[difficultyId])) {
      return json(res, 200, { skip: true });
    }

    const now = Date.now();
    const lines = Math.max(0, Number(body.lines) || 0);
    let pull = index.pulls.find(
      (entry) =>
        entry.encounterId === encounterId &&
        entry.difficultyId === difficultyId &&
        Math.abs(entry.createdAt - now) <= CLAIM_MATCH_SECONDS * 1000 &&
        Math.abs((entry.claimDuration ?? 0) - duration) <= CLAIM_DURATION_SLACK,
    );

    if (!pull) {
      const night = nightOf(now);
      const bossPercent = Number.isFinite(Number(body.bossPercent)) ? Number(body.bossPercent) : null;
      pull = {
        id: `${now.toString(36)}-${crypto.randomBytes(4).toString('hex')}`,
        encounterId,
        encounterName: String(body.encounterName || `Encounter ${encounterId}`).slice(0, 100),
        difficultyId,
        night,
        pullNumber: 0,
        totalPullNumber: 0,
        createdAt: now,
        startedAt: Number.isFinite(Number(body.startedAt)) ? Number(body.startedAt) : null,
        claimDuration: duration,
        windowEndsAt: now + CLAIM_WINDOW_MS,
        candidates: {},
        chosen: null,
        chosenAt: 0,
        appBossPercent: bossPercent,
        result: body.result ? 'kill' : 'wipe',
        duration,
        bossPercent,
        status: 'claimed',
        hasLog: false,
      };
      index.pulls.push(pull);
      renumber(encounterId, difficultyId);
    }

    const who = String(req.cloudUserId || req.cloudUserName);
    pull.candidates ??= {};
    const previous = pull.candidates[who];
    pull.candidates[who] = {
      name: req.cloudUserName,
      lines: Math.max(previous?.lines ?? 0, lines),
      at: previous?.at ?? now,
    };
    // The app's boss % only comes from raiders recording the fight; keep any.
    if (pull.appBossPercent === null && Number.isFinite(Number(body.bossPercent)) && !body.result) {
      pull.appBossPercent = Number(body.bossPercent);
      pull.bossPercent = pull.appBossPercent;
    }

    const reply = (decision) => json(res, 200, { pullId: pull.id, ...decision });

    if (pull.hasLog) return reply({ upload: false });

    if (now < (pull.windowEndsAt ?? 0)) {
      await persist();
      return reply({ upload: false, waitMs: pull.windowEndsAt - now + 250 });
    }

    // Choose once the window closes. If the chosen raider never uploads
    // (crashed, closed the app), the next best gets it on their standby check.
    const chosenStale = pull.chosen && now - pull.chosenAt > CLAIM_STALE_MS;
    if (!pull.chosen || chosenStale) {
      let best = null;
      for (const [id, candidate] of Object.entries(pull.candidates)) {
        if (chosenStale && id === pull.chosen) continue;
        if (
          !best ||
          candidate.lines > best.candidate.lines ||
          (candidate.lines === best.candidate.lines && candidate.at < best.candidate.at)
        ) {
          best = { id, candidate };
        }
      }
      pull.chosen = best ? best.id : who;
      addUploader(pull, pull.chosen);
      pull.chosenAt = now;
    }
    await persist();

    if (pull.chosen === who) return reply({ upload: true });
    return reply({ upload: false, standby: true });
  };

  // The report as sent to the app: stored JSON with the pull's current numbers
  // (resets get none), so a report stored before that still shows them.
  // Patched bodies are kept per pull, keyed by the stored file's mtime and size
  // and by the numbers, so a repeat request is a stat and a send, not a parse
  // and a re-serialise of a multi-MB report.
  const patchedReports = new Map();
  const PATCHED_MAX_ENTRIES = 24;
  const PATCHED_MAX_BYTES = 64 * 1024 * 1024;
  let patchedBytes = 0;
  const patchedReport = async (pull) => {
    const file = reportFile(pull.id);
    const stat = await fsp.stat(file);
    const reset = isReset(pull);
    const key = `${stat.mtimeMs}:${stat.size}:${pull.pullNumber}:${pull.totalPullNumber}:${reset}`;
    const hit = patchedReports.get(pull.id);
    if (hit && hit.key === key) {
      // Most recently used goes last.
      patchedReports.delete(pull.id);
      patchedReports.set(pull.id, hit);
      return hit.body;
    }
    let body = await fsp.readFile(file);
    let parsed = false;
    // A boss we haven't pulled yet has no name: that body isn't kept, so the
    // name shows once we have one.
    let unnamed = false;
    try {
      const stored = JSON.parse(body.toString('utf8'));
      // The boss a wrong-boss note was written for, by name (the app's
      // encounter table stops at older tiers).
      const noteBoss = stored.plan?.noteEncounterId;
      const noteName = noteBoss ? bossName(noteBoss) : null;
      if (noteBoss && !noteName) unnamed = true;
      body = Buffer.from(
        JSON.stringify({
          ...stored,
          ...(noteBoss ? { plan: { ...stored.plan, noteEncounterName: noteName } } : {}),
          pullNumber: pull.pullNumber,
          totalPullNumber: pull.totalPullNumber,
          reset,
        }),
      );
      parsed = true;
    } catch {
      // Unreadable JSON: send it as stored, without caching a torn write.
    }
    if (!parsed || unnamed) return body;
    // Another request may have filled this pull's entry while we were reading.
    const current = patchedReports.get(pull.id);
    if (current) patchedBytes -= current.body.length;
    patchedReports.delete(pull.id);
    if (body.length <= PATCHED_MAX_BYTES / 2) {
      patchedReports.set(pull.id, { key, body });
      patchedBytes += body.length;
      while (patchedReports.size > PATCHED_MAX_ENTRIES || patchedBytes > PATCHED_MAX_BYTES) {
        const [oldest, entry] = patchedReports.entries().next().value;
        patchedReports.delete(oldest);
        patchedBytes -= entry.body.length;
      }
    }
    return body;
  };

  const uploadLog = async (req, res, pull, url = null) => {
    // A retry (client timeout) or a second raider while the first log is being
    // analysed: don't write the log again or run a second analysis.
    if (analysing.has(pull.id)) return json(res, 200, { status: 'analyzing' });
    // Meters counted by the sender's rules or newer are already stored: only
    // an app with newer counting rules (?rules=) replaces them.
    const senderRules = rulesOf(url?.searchParams.get('rules'));
    if (metersCurrent(pull, senderRules) || refreshGaveUp(pull, senderRules)) {
      return json(res, 200, { status: pull.status });
    }

    const gz = await receive(req, pull, readRawBody(req, MAX_LOG_BYTES));
    // A retry whose body arrived after the first upload was analysed: that
    // upload's meters are current now, so don't analyse a second time.
    if (metersCurrent(pull, senderRules) || refreshGaveUp(pull, senderRules)) {
      return json(res, 200, { status: pull.status });
    }
    // Validate before storing: it must gunzip and contain an encounter.
    // Checked on the bytes (the needles are ASCII), so the big text is never
    // built on the main thread; the worker unzips again for the analysis.
    let unzipped;
    try {
      unzipped = await gunzipBytes(gz);
    } catch {
      return fail(res, 400, 'Upload is not a gzipped log');
    }
    const hasMeters = unzipped.includes(`\n${METERS_LINE_PREFIX}`);
    const hasStart = unzipped.includes('ENCOUNTER_START');
    const forThisBoss = hasStart && unzipped.includes(`ENCOUNTER_START,${pull.encounterId},`);
    unzipped = null; // let the (up to 400 MB) buffer go before analysing
    if (!hasStart) return fail(res, 400, 'Log has no ENCOUNTER_START');
    // The app always keeps the ENCOUNTER_START line (PullLogFilter), so a log
    // for another boss is not this pull's.
    if (!forThisBoss) {
      return fail(res, 400, 'This log is for a different boss than the pull it was sent to.');
    }
    // A pull that already has a log only takes a new one that brings meters.
    if (pull.hasLog && !hasMeters) return json(res, 200, { status: pull.status });

    // Two uploads can both be past the check at the top while reading their
    // bodies: the later one stops here, and the first takes the pull now (no
    // await between this check and the add). Gated by memory, not the saved
    // status, so a crash can't leave a pull that refuses every upload.
    if (analysing.has(pull.id) || pullLocks.has(pull.id)) return json(res, 200, { status: 'analyzing' });
    analysing.add(pull.id);
    const lock = acquirePullLock(pull.id);
    let report;
    try {
      // A pull that was already analysed is refreshed in place (newer meters
      // rules): it stays 'ready' and keeps its uploader, id, number, chosen
      // raider and Discord post (postedAt). The new log only replaces
      // the old one once its analysis worked, so a failure leaves the pull
      // as it was.
      const refresh = pull.hasLog && pull.status === 'ready';
      if (refresh) {
        const temp = `${logFile(pull.id)}.tmp`;
        await fsp.writeFile(temp, gz);
        try {
          report = await runAnalysis(pull, gz, 'high');
          await fsp.rename(temp, logFile(pull.id));
          pull.logAt = Date.now();
        } catch (error) {
          await fsp.unlink(temp).catch(() => {});
          console.error('[pulldesk] Refreshing the analysis failed, keeping the old one', pull.id, error);
          // Counted, so a log this server can't analyse isn't asked for again
          // and again (refreshGaveUp); the pull's status and files stay.
          const failed = pull.refreshFailed;
          const same = failed && failed.prep === PREP_VERSION && failed.rules === senderRules;
          pull.refreshFailed = { rules: senderRules, prep: PREP_VERSION, n: same ? failed.n + 1 : 1 };
          await persist();
          return json(res, 200, { status: 'failed' });
        }
        delete pull.refreshFailed;
        await persist();
      } else {
        await writeFileAtomic(logFile(pull.id), gz);
        pull.hasLog = true;
        pull.logAt = Date.now();
        pull.status = 'analyzing';
        // A Warcraft Logs import gets the full report from the real log.
        if (pull.source === 'wcl') delete pull.source;
        pull.uploadedBy = req.cloudUserName;
        pull.uploadedById = String(req.cloudUserId || req.cloudUserName);
        await persist();

        try {
          report = await runAnalysis(pull, gz, 'high');
        } catch (error) {
          console.error('[pulldesk] Analysis failed', pull.id, error);
          pull.status = 'failed';
          pull.error = error.message;
          pull.failures = (pull.failures || 0) + 1;
          pull.failedPrep = PREP_VERSION;
          await persist();
          return json(res, 200, { status: 'failed' });
        }
        await persist();
      }
    } finally {
      analysing.delete(pull.id);
      lock.release();
    }
    json(res, 200, { status: 'ready' });

    // After responding: Discord and housekeeping don't hold up the app.
    // discordPost does nothing for a pull that was posted already (postedAt),
    // so a refreshed pull isn't posted again; one whose post failed is retried.
    if (postPulls) await discordPost(pull, report);
    await housekeep();
    return undefined;
  };

  const setNote = async (req, res, encounterId) => {
    const body = await readBody(req, MAX_NOTE_CHARS * 4);
    if (typeof body.note !== 'string' || body.note.length > MAX_NOTE_CHARS) {
      return fail(res, 400, 'Invalid note');
    }
    const settings = bossSettings(encounterId);
    settings.note = body.note;
    settings.noteUpdatedAt = Date.now();
    settings.noteUpdatedBy = req.cloudUserName;
    await persist();
    const reanalyzed = await reanalyzeRecent(encounterId);
    // wowutils exports start with "EncounterID:<id>"; catch a note pasted
    // under the wrong boss.
    const noteBoss = parseNote(body.note, []).encounterId;
    const named = (id) => bossName(id) || `encounter ${id}`;
    const warning =
      noteBoss && noteBoss !== encounterId
        ? `This note's header says ${named(noteBoss)}, but it was saved for ${named(encounterId)}. Check you picked the right boss.`
        : null;
    return json(res, 200, { reanalyzed, warning });
  };

  const setAvoidable = async (req, res, encounterId) => {
    const body = await readBody(req, 64 * 1024);
    if (!Array.isArray(body.spells) || body.spells.length > 200) {
      return fail(res, 400, 'Invalid avoidable list');
    }
    const settings = bossSettings(encounterId);
    const known = new Map(settings.avoidable.map((spell) => [spell.id, spell.name]));
    settings.avoidable = body.spells
      .map((spell) => ({
        id: Number(typeof spell === 'object' ? spell.id : spell),
        name: typeof spell === 'object' && typeof spell.name === 'string' ? spell.name.slice(0, 100) : null,
      }))
      .filter((spell) => Number.isInteger(spell.id) && spell.id > 0)
      .map((spell) => ({ id: spell.id, name: spell.name || known.get(spell.id) || null }));
    await persist();
    const reanalyzed = await reanalyzeRecent(encounterId);
    const older = reanalyzeOlder((pull) => pull.encounterId === encounterId);
    const imported = queueWclExtras((pull) => pull.encounterId === encounterId);
    return json(res, 200, { reanalyzed, older, imported, avoidable: settings.avoidable });
  };

  // One ability on or off a boss's avoidable list (the Journal view and
  // ability cards).
  const toggleAvoidable = async (req, res, encounterId) => {
    const body = await readBody(req, 4 * 1024);
    const id = Number(body.spellId);
    if (!Number.isInteger(id) || id <= 0) return fail(res, 400, 'Invalid spell ID');
    const settings = bossSettings(encounterId);
    const name = typeof body.name === 'string' ? body.name.slice(0, 100) : null;
    // Off removes the ability under any of its IDs (the journal's cast ID
    // and the IDs it hits as share a name).
    const same = (spell) =>
      spell.id === id || (!body.on && name && spell.name && norm(spell.name) === norm(name));
    const without = settings.avoidable.filter((spell) => !same(spell));
    settings.avoidable = body.on ? [...without, { id, name }] : without;
    await persist();
    const reanalyzed = await reanalyzeRecent(encounterId);
    const older = reanalyzeOlder((pull) => pull.encounterId === encounterId);
    const imported = queueWclExtras((pull) => pull.encounterId === encounterId);
    return json(res, 200, { reanalyzed, older, imported, avoidable: settings.avoidable });
  };

  const setJournalId = async (req, res, encounterId) => {
    const body = await readBody(req, 4 * 1024);
    const raw = String(body.journalId ?? '').trim();
    // Accept a journal link too (".../#encounter=2896" or ".../journal-encounter/2896").
    const journalId = Number((/(\d+)\s*$/.exec(raw) || [])[1]) || null;
    bossSettings(encounterId).journalId = journalId;
    await persist();
    return json(res, 200, { journalId });
  };

  // Pulls on one boss (and difficulty) with their reports, for ability stats.
  const bossStats = async (encounterId, difficultyId) => {
    const pulls = countedPulls().filter(
      (p) => p.encounterId === encounterId && (!difficultyId || p.difficultyId === difficultyId),
    );
    return cached(`abilities:${encounterId}:${difficultyId}`, async () => abilityStats(await withReports(pulls)));
  };

  const bossName = (encounterId) =>
    index.pulls.find((p) => p.encounterId === encounterId)?.encounterName || null;

  // Journal routes: /journal/boss/:encounterId, /journal/spell/:spellId,
  // /journal/spells, /journal/raw/:journalId, /journal/icon/:name.
  const handleJournal = async (req, res, rest, url) => {
    const started = Date.now();
    res.on?.('finish', () => {
      const ms = Date.now() - started;
      if (ms > 3000) console.warn(`[journal] ${req.method} ${rest.join('/')} took ${(ms / 1000).toFixed(1)} s`);
    });
    const [, kind, idText] = rest;
    const q = (k) => url?.searchParams.get(k);

    if (kind === 'boss' && /^\d+$/.test(idText || '') && req.method === 'GET') {
      const encounterId = Number(idText);
      const difficultyId = Number(q('difficulty')) || null;
      const settings = bossSettings(encounterId);
      const name = bossName(encounterId) || q('name');
      let data = null;
      let error = '';
      if (journal.configured && name) {
        try {
          data = await journal.encounter({ name, journalId: settings.journalId || null, refresh: q('refresh') === '1' });
        } catch (e) {
          error = e.message;
        }
      }
      return json(res, 200, {
        configured: journal.configured,
        encounterId,
        encounterName: name,
        journalId: settings.journalId || data?.journalId || null,
        journal: data,
        error,
        stats: await bossStats(encounterId, difficultyId),
        avoidable: settings.avoidable,
      });
    }

    if (kind === 'spell' && /^\d+$/.test(idText || '') && req.method === 'GET') {
      const spellId = Number(idText);
      const viewer = await canView(req);
      const encounterId = Number(q('encounterId')) || null;
      const difficultyId = Number(q('difficulty')) || null;
      const wantedName = q('name') || '';
      let section = null;
      let info = null;
      let error = '';
      try {
        if (journal.configured && encounterId) {
          const name = bossName(encounterId);
          const j = name
            ? await journal.encounter({ name, journalId: bossSettings(encounterId).journalId || null })
            : null;
          const abilities = journalAbilities(j);
          section =
            abilities.find((a) => a.spellId === spellId) ||
            (wantedName ? abilities.find((a) => norm(a.title) === norm(wantedName)) : null) ||
            null;
        }
        // Tooltip text for this difficulty (Wowhead; works without Blizzard keys).
        info = await journal.spell(spellId, difficultyId);
      } catch (e) {
        error = e.message;
      }
      const stats = viewer && encounterId ? await bossStats(encounterId, difficultyId) : [];
      const stat =
        stats.find((s) => s.spellId === spellId) ||
        (wantedName ? stats.find((s) => norm(s.name) === norm(wantedName)) : null) ||
        null;
      const avoidable = viewer && encounterId ? bossSettings(encounterId).avoidable : [];
      const cardNames = [section?.title, info?.name, wantedName].filter(Boolean).map(norm);
      return json(res, 200, {
        configured: journal.configured,
        spellId,
        name: section?.title || info?.name || wantedName || null,
        // An icon name, e.g. "ability_creature_poison_02".
        icon: info?.icon || null,
        text: info?.text || section?.text || '',
        source: info?.text ? 'tooltip' : section?.text ? 'journal' : null,
        tags: section?.tags || [],
        stats: stat,
        // On the list by this ID, or by name (added from the journal under
        // its cast ID while this card is for an ID it hits as).
        avoidable: avoidable.some(
          (a) => a.id === spellId || (a.name && cardNames.includes(norm(a.name))),
        ),
        error,
      });
    }

    // Tooltip text and icons for many spells (the Journal view). Returns
    // what's ready; `pending` > 0 means call again for the rest.
    // A spec's talent tree (what the combat log's talent IDs are).
    if (kind === 'talents' && /^\d+$/.test(idText || '') && req.method === 'GET') {
      return json(res, 200, (await journal.talents(Number(idText))) || { specId: Number(idText), nodes: {} });
    }

    // A spell icon image by name, cached on this server (see journal.mjs).
    if (kind === 'icon' && req.method === 'GET') {
      const found = await journal.icon(idText);
      if (!found) return fail(res, 404, 'No such icon');
      res.writeHead(200, {
        'Content-Type': found.type,
        'Content-Length': found.bytes.length,
        'Cache-Control': 'private, max-age=2592000',
      });
      return res.end(found.bytes);
    }

    // Warcraft Logs' names for spells that share a name.
    if (kind === 'names' && req.method === 'POST') {
      const body = await readBody(req, 32 * 1024);
      return json(res, 200, await journal.names(Array.isArray(body?.ids) ? body.ids : []));
    }

    if (kind === 'items' && req.method === 'POST') {
      const body = await readBody(req, 32 * 1024);
      if (!journal.items) return json(res, 200, { items: {}, pending: 0 });
      return json(res, 200, await journal.items(Array.isArray(body?.ids) ? body.ids : []));
    }

    if (kind === 'spells' && req.method === 'POST') {
      const body = await readBody(req, 32 * 1024);
      const ids = Array.isArray(body?.ids) ? body.ids : [];
      return json(res, 200, await journal.spells(ids, Number(body?.difficulty) || null));
    }

    if (kind === 'raw' && /^\d+$/.test(idText || '') && req.method === 'GET') {
      if (!(await canEdit(req))) return fail(res, 403, 'Your Discord role cannot edit the pull desk');
      const raw = await journal.raw(idText);
      return raw ? json(res, 200, raw) : fail(res, 404, 'Not fetched yet');
    }

    return fail(res, 404, 'Unknown journal route');
  };

  const setChannel = async (req, res, encounterId) => {
    const body = await readBody(req, 4 * 1024);
    const channelId = String(body.channelId ?? '').trim();
    if (channelId && !/^\d{5,25}$/.test(channelId)) return fail(res, 400, 'Invalid channel ID');
    bossSettings(encounterId).channelId = channelId;
    await persist();
    return json(res, 200, {});
  };

  /**
   * Handles /api/guild/:guild/pulldesk/... once the caller is signed in.
   * `rest` is the path after "pulldesk".
   */
  const handle = async (req, res, rest, url) => {
    await ready();
    const [first, second, third] = rest;
    // Not waited for: a character linked since shows on the next look.
    if (req.method === 'GET' && (first === 'pulls' || first === 'summary') && Date.now() - runsAt > RUN_LOOK_MS) refreshRuns();

    if (first === 'config' && req.method === 'GET') {
      return json(res, 200, {
        canView: await canView(req),
        canEdit: await canEdit(req),
        owner: await ownerOnly(req),
        trackedDifficulties: [...trackedDifficulties],
        // Non-Mythic bosses shown in Progression / Reclears (null: not set).
        progressionShown: Array.isArray(index.settings.progressionShown) ? index.settings.progressionShown : null,
      });
    }

    if (first === 'claim' && req.method === 'POST') return claim(req, res);

    // Spell icons and tooltips are used by Cooldown plans and Recordings too;
    // guild hit stats and avoidable flags on /journal/spell are gated inside.
    const isMemberJournal =
      first === 'journal' &&
      ((second === 'icon' && req.method === 'GET') ||
        (second === 'spell' && req.method === 'GET') ||
        (second === 'spells' && req.method === 'POST'));
    // Reading reports and summaries needs "See Analysis"; sending logs
    // (claims, uploads, backfill) works for everyone signed in.
    if ((req.method === 'GET' || first === 'journal') && !isMemberJournal && !(await canView(req))) {
      return fail(res, 403, 'Your Discord role cannot see Analysis');
    }

    if (first === 'journal') return handleJournal(req, res, rest, url);

    // Top logs and Time trial (see toplogs.mjs).
    if (first === 'toplogs') {
      if (!(await canView(req))) return fail(res, 403, 'Your Discord role cannot see Analysis');
      // Our own pulls with a full log on one boss and difficulty ("you" in
      // Time trial): kills first, newest first.
      if (second === 'ours' && req.method === 'GET') {
        const encounterId = Number(url?.searchParams.get('encounterId'));
        const mythic = (d) => (d === 233 ? 16 : d);
        const difficultyId = mythic(Number(url?.searchParams.get('difficulty')) || 16);
        const pulls = countedPulls()
          .filter((p) => p.encounterId === encounterId && mythic(p.difficultyId) === difficultyId && p.hasFull && p.source !== 'wcl')
          .sort((a, b) => (b.result === 'kill') - (a.result === 'kill') || (b.startedAt || b.createdAt) - (a.startedAt || a.createdAt))
          .slice(0, 80)
          .map(summaryOf);
        return json(res, 200, { pulls });
      }
      return topLogs.handle(req, res, rest.slice(1), url);
    }

    // The raid's bosses in order; icons come from /journal/icon/wclboss-<id>.
    if (first === 'season' && req.method === 'GET') {
      const zone = await season.zone().catch(() => null);
      return json(res, 200, {
        zone: zone ? { id: zone.id, name: zone.name } : null,
        bosses: seasonBosses(zone?.encounters || null, index.pulls.filter((pull) => !isPersonal(pull))),
      });
    }

    if (first === 'settings' && req.method === 'GET') {
      return json(res, 200, index.settings);
    }
    if (first === 'settings' && req.method === 'PUT') {
      if (!(await canEdit(req))) return fail(res, 403, 'Your Discord role cannot edit the pull desk');
      const body = await readBody(req, 16 * 1024);
      if (body.combatPotions !== undefined) {
        if (!Array.isArray(body.combatPotions) || body.combatPotions.length > 50) {
          return fail(res, 400, 'Expected a list of up to 50 potion names');
        }
        index.settings.combatPotions = [
          ...new Set(body.combatPotions.map((n) => String(n).trim().slice(0, 80)).filter(Boolean)),
        ];
      }
      await persist();
      // Recount potions in every report whose log is still kept.
      const day = Date.now() - 24 * 60 * 60 * 1000;
      const recent = index.pulls.filter(
        (p) => p.status === 'ready' && p.hasLog && p.source !== 'wcl' && p.createdAt >= day,
      );
      if (recent.length) {
        enqueueBackground('settings-recent', async () => {
          for (const p of recent) {
            try {
              // eslint-disable-next-line no-await-in-loop
              await runLockedAnalysis(p);
            } catch {
              // Keep going for the remaining pulls.
            }
          }
          await persist();
        });
      }
      const older = reanalyzeOlder(() => true);
      return json(res, 200, { settings: index.settings, rechecking: recent.length + older });
    }

    // Logs → Analyze guild presets: one widget layout per spec, shared with
    // the guild (1.9.112). Everyone who sees Analysis reads them; editors
    // set or clear them. Missing spec: the app's built-in starting widgets.
    if (first === 'analyze-presets') {
      index.settings.analyzePresets ??= {};
      const presets = index.settings.analyzePresets;
      if (!second && req.method === 'GET') return json(res, 200, { presets });
      if (/^\d+$/.test(second || '') && (req.method === 'PUT' || req.method === 'DELETE')) {
        if (!(await canEdit(req))) return fail(res, 403, 'Your Discord role cannot edit guild presets');
        if (req.method === 'DELETE') {
          delete presets[second];
          await persist();
          return json(res, 200, { presets });
        }
        const body = await readBody(req, 64 * 1024);
        const widgets = cleanWidgets(body?.widgets);
        if (!widgets) return fail(res, 400, 'Expected a list of up to 40 widgets');
        presets[second] = { widgets, updatedAt: Date.now(), updatedBy: req.cloudUserName || null };
        await persist();
        return json(res, 200, { presets });
      }
    }

    if (first === 'backfill' && second === 'check' && req.method === 'POST') return backfillCheck(req, res);
    if (first === 'backfill' && !second && req.method === 'POST') return backfill(req, res);

    if (first === 'progression-list' && req.method === 'PUT') {
      if (!(await canEdit(req))) return fail(res, 403, 'Your Discord role cannot edit the pull desk');
      const body = await readBody(req, 16 * 1024);
      const list = Array.isArray(body?.shown) ? body.shown : [];
      index.settings.progressionShown = [
        ...new Set(list.map(String).filter((k) => /^\d+:\d+$/.test(k))),
      ].slice(0, 200);
      await persist();
      return json(res, 200, { progressionShown: index.settings.progressionShown });
    }

    // Logs trends: each raider's rates night by night on one boss.
    if (first === 'meters' && second === 'trends' && req.method === 'GET') {
      const encounterId = Number(url?.searchParams.get('encounterId'));
      const difficultyId = Number(url?.searchParams.get('difficulty')) || null;
      // Kills only: the first kill on each difficulty, then every reclear
      // kill, so weeks compare like with like.
      const all = countedPulls().filter(
        (p) =>
          p.result === 'kill' && p.encounterId === encounterId && (!difficultyId || p.difficultyId === difficultyId),
      );
      const { progression } = splitAtFirstKill(all, false);
      const firstKills = new Set(progression.map((p) => p.id));
      // App meters, or Warcraft Logs' tables for imported pulls.
      const pulls = all.filter((p) => p.appMeters || p.wclMeters);
      const data = await cached(`trends4:${encounterId}:${difficultyId}`, () => metersTrends(pulls, firstKills));
      return json(res, 200, data);
    }

    if (first === 'wcl' && (second === 'fights' || second === 'table') && req.method === 'POST') {
      if (!(await ownerOnly(req))) return fail(res, 403, 'Only the owner can compare with Warcraft Logs');
      const body = await readBody(req, 8 * 1024);
      try {
        if (second === 'fights') return json(res, 200, await wclCompare.fights(body?.report));
        return json(res, 200, {
          table: await wclCompare.table(body?.report, {
            fight: body?.fight,
            type: body?.type,
            source: body?.source,
            view: body?.view,
            hostility: body?.hostility,
          }),
        });
      } catch (error) {
        return fail(res, error.status || 502, error.message);
      }
    }
    if (first === 'import' && second === 'guild' && !(await ownerOnly(req))) {
      return fail(res, 403, 'Only the owner can import a whole tier');
    }
    if (first === 'import' && second === 'tier' && !(await ownerOnly(req))) {
      return fail(res, 403, 'Only the owner can import a whole tier');
    }
    if (first === 'import' && second === 'guild' && req.method === 'GET') {
      return json(res, 200, {
        guild: index.settings.wclGuild || { name: env.GUILD_CLOUD_GUILD || 'Room Forty', realm: '', region: 'us' },
        job: tierJob,
      });
    }
    if (first === 'import' && second === 'guild' && third === 'scan' && req.method === 'POST') {
      if (!(await canEdit(req))) return fail(res, 403, 'Your Discord role cannot edit the pull desk');
      const body = await readBody(req, 4 * 1024);
      const guild = {
        name: String(body?.name || '').trim().slice(0, 60),
        realm: String(body?.realm || '').trim().slice(0, 60),
        region: ['us', 'eu', 'kr', 'tw', 'cn'].includes(String(body?.region).toLowerCase()) ? String(body.region).toLowerCase() : 'us',
      };
      if (!guild.name || !guild.realm) return fail(res, 400, 'Enter the guild name and realm');
      try {
        const zones = await guildReportsByZone({ ...guild, months: body?.months });
        index.settings.wclGuild = guild;
        await persist();
        return json(res, 200, { guild, zones });
      } catch (error) {
        return fail(res, error.status || 502, error.message);
      }
    }
    if (first === 'import' && second === 'tier' && req.method === 'POST') {
      if (!(await canEdit(req))) return fail(res, 403, 'Your Discord role cannot edit the pull desk');
      const body = await readBody(req, 256 * 1024);
      const codes = [...new Set((Array.isArray(body?.codes) ? body.codes : []).map(reportCode).filter(Boolean))].slice(0, 500);
      if (!codes.length) return fail(res, 400, 'No reports picked');
      if (!startTierImport(codes)) return fail(res, 409, 'An import is already running');
      return json(res, 200, { job: tierJob });
    }

    if (first === 'import' && !second && req.method === 'POST') {
      if (!(await canEdit(req))) return fail(res, 403, 'Your Discord role cannot edit the pull desk');
      const body = await readBody(req, 64 * 1024);
      const codes = [...new Set((Array.isArray(body?.reports) ? body.reports : []).map(reportCode).filter(Boolean))];
      if (!codes.length) return fail(res, 400, 'Paste one or more Warcraft Logs report links');
      if (codes.length > MAX_IMPORT_REPORTS) return fail(res, 400, `Up to ${MAX_IMPORT_REPORTS} reports at a time`);
      try {
        return json(res, 200, { results: await importReports(codes) });
      } catch (error) {
        return fail(res, error.status || 502, error.message);
      }
    }

    if (first === 'pulls' && !second && req.method === 'GET') {
      const days = Math.min(Math.max(Number(url?.searchParams.get('days')) || 7, 1), 120);
      const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
      const pulls = index.pulls
        // Imported pulls have no app report; they show in the summaries.
        .filter((pull) => pull.createdAt >= cutoff && pull.status !== 'claimed' && pull.source !== 'wcl' && !isPersonal(pull))
        .map(summaryOf)
        .reverse();
      return json(res, 200, { pulls });
    }

    if (first === 'pulls' && second) {
      const pull = index.pulls.find((entry) => entry.id === second);
      if (!pull) return fail(res, 404, 'Pull not found');

      // Only the raider the server picked (or who asked to backfill it) sends
      // this pull's logs. Refused before the body is read.
      if ((third === 'log' || third === 'full') && req.method === 'PUT') {
        if (!mayUploadFor(pull, String(req.cloudUserId || req.cloudUserName))) {
          return fail(res, 403, "Another raider is sending this pull's log.");
        }
      }

      if (third === 'log' && req.method === 'PUT') {
        try {
          return await uploadLog(req, res, pull, url);
        } catch (error) {
          if (error.status === 413) return fail(res, 413, 'Log upload too large');
          throw error;
        }
      }

      // The full combat log of the pull (every line), for the Logs page.
      if (third === 'full' && req.method === 'PUT') {
        let gz;
        try {
          gz = await receive(req, pull, readRawBody(req, MAX_FULL_BYTES));
        } catch (error) {
          if (error.status === 413) return fail(res, 413, 'Full log too large');
          throw error;
        }
        if (gz.length < 20 || gz[0] !== 0x1f || gz[1] !== 0x8b) return fail(res, 400, 'Upload is not a gzipped log');
        // Check it is a real log of this boss before it can replace anything.
        let scan;
        try {
          scan = await scanFullLog(gz);
        } catch (error) {
          if (error.status === 413) return fail(res, 413, 'Full log is too large once unpacked');
          return fail(res, 400, 'Upload is not a gzipped log');
        }
        if (!scan.encounterIds.size) return fail(res, 400, 'Log has no ENCOUNTER_START');
        if (!scan.encounterIds.has(pull.encounterId)) {
          return fail(res, 400, 'This log is for a different boss than the pull it was sent to.');
        }
        if (pull.hasFull && (pull.fullBytes || 0) >= gz.length) return json(res, 200, { status: 'kept' });
        await fsp.mkdir(path.dirname(fullFile(pull.id)), { recursive: true });
        await writeFileAtomic(fullFile(pull.id), gz);
        // A bigger log took the place of a smaller one already stored.
        const replaced = Boolean(pull.hasFull);
        pull.hasFull = true;
        pull.logAt = Date.now();
        pull.fullBytes = gz.length;
        await persist();
        // Boss timelines for cooldown plans are built from the full log now,
        // before the clean-up deletes it (boss-timeline.mjs).
        try {
          options.onFullLog?.(pull, { replaced });
        } catch (error) {
          console.warn(`[pulldesk] Full log hook for ${pull.id} failed: ${error.message}`);
        }
        // Look up what the Logs page will ask for while nobody is waiting.
        warmFullLog(scan).catch((error) => console.warn(`[pulldesk] Warm-up for ${pull.id} failed: ${error.message}`));
        return json(res, 200, { status: 'stored' });
      }
      if (third === 'full' && req.method === 'GET') {
        if (!pull.hasFull) {
          return fail(
            res,
            404,
            pull.source === 'wcl'
              ? 'Imported from Warcraft Logs: there is no combat log for this pull.'
              : "This pull's full log hasn't been sent yet. Apps on 1.9.32 send it, and re-send last week's pulls on their own.",
          );
        }
        let stat;
        try {
          stat = await fsp.stat(fullFile(pull.id));
        } catch {
          pull.hasFull = false;
          await persist();
          return fail(res, 404, "This pull's full log is gone");
        }
        res.writeHead(200, { 'Content-Type': 'application/gzip', 'Content-Length': stat.size });
        sendFile(fullFile(pull.id), res);
        return undefined;
      }

      if (third === 'reanalyze' && req.method === 'POST') {
        if (!(await canEdit(req))) return fail(res, 403, 'Your Discord role cannot edit the pull desk');
        if (!pull.hasLog) return fail(res, 409, 'This pull has no stored log');
        // Already being analysed: that run's result is the answer.
        if (analysing.has(pull.id) || pullLocks.has(pull.id)) return json(res, 200, { status: 'analyzing' });
        analysing.add(pull.id);
        const lock = acquirePullLock(pull.id);
        try {
          await runAnalysis(pull);
        } finally {
          analysing.delete(pull.id);
          lock.release();
        }
        await persist();
        return json(res, 200, summaryOf(pull));
      }

      if (third === 'meters' && req.method === 'GET') {
        if (!pull.appMeters) {
          return fail(
            res,
            404,
            pull.source === 'wcl'
              ? "Imported from Warcraft Logs: meters need a raider's app log."
              : 'No meters yet: they come from the app (1.9.30 or newer). Raiders with "Send my Logs" on re-send last week\'s pulls automatically.',
          );
        }
        try {
          const meters = JSON.parse(await fsp.readFile(metersFile(pull.id), 'utf8'));
          // What the Logs page needs besides the meters: when the pull
          // started (to open recordings) and who died when.
          let deaths = [];
          try {
            const report = JSON.parse(await fsp.readFile(reportFile(pull.id), 'utf8'));
            deaths = (report.deaths || []).map((d) => ({ t: d.t, name: d.name, spell: d.killingBlow?.spellName || null }));
          } catch {
            // No report: no death markers.
          }
          return json(res, 200, {
            ...meters,
            pull: {
              id: pull.id,
              encounterId: pull.encounterId,
              difficultyId: pull.difficultyId,
              startedAt: pull.startedAt ?? pull.createdAt,
              pullNumber: pull.pullNumber,
              result: pull.result,
            },
            deaths,
          });
        } catch {
          return fail(res, 404, pull.source === 'wcl' ? 'Meters need the app\'s own log; this pull was imported from Warcraft Logs' : 'No meters for this pull yet');
        }
      }

      if (!third && req.method === 'GET') {
        if (pull.status !== 'ready') return json(res, 200, { pending: true, ...summaryOf(pull) });
        try {
          const body = await patchedReport(pull);
          res.writeHead(200, {
            'Content-Type': 'application/json; charset=utf-8',
            'Content-Length': body.length,
          });
          return res.end(body);
        } catch {
          return fail(res, 404, 'Report missing');
        }
      }
    }

    // Night summary and progression views.
    if (first === 'summary' && req.method === 'GET') {
      const counted = countedPulls();
      if (second === 'nights') {
        return json(res, 200, { nights: listNights(counted) });
      }
      if (second === 'night' && /^\d{4}-\d{2}-\d{2}$/.test(third || '')) {
        // Raiders the viewer left out of this night (per PC), "|"-separated:
        // their deaths don't count as why a pull ended.
        const leftOut = [
          ...new Set(
            String(url?.searchParams.get('leftOut') || '')
              .split('|')
              .map((n) => n.trim())
              .filter(Boolean),
          ),
        ]
          .sort()
          .slice(0, 40);
        const data = await cached(`night:${third}:${leftOut.join('|')}`, async () =>
          summarizeNight(await withReports(counted.filter((pull) => pull.night === third)), {
            leftOut: leftOut.length ? new Set(leftOut) : null,
          }),
        );
        return json(res, 200, { night: third, bosses: data });
      }
      if (second === 'boss' && /^\d+$/.test(third || '')) {
        const encounterId = Number(third);
        const difficultyId = Number(url?.searchParams.get('difficulty')) || null;
        const phase = url?.searchParams.get('phase') === 'reclear' ? 'reclear' : 'progression';
        const onBoss = counted.filter(
          (pull) => pull.encounterId === encounterId && (!difficultyId || pull.difficultyId === difficultyId),
        );
        if (!onBoss.length) return fail(res, 404, 'No pulls on that boss yet');
        // Resets are not progression: no counts, no points on the line.
        const pulls = onBoss.filter((pull) => !isReset(pull));
        // The old "killed before we tracked it" setting is retired: imports
        // from Warcraft Logs give the real first kill.
        const split = splitAtFirstKill(pulls, false);
        const chosen = split[phase];
        // Wipe causes left out (e.g. a fluke raid wipe), "|"-separated.
        const excluded = String(url?.searchParams.get('exclude') || '')
          .split('|')
          .map((c) => c.trim())
          .filter(Boolean)
          .map((c) => c.replace(/ \(raid-wide\)$/, ''))
          .slice(0, 50);
        const meta = {
          phase,
          counts: { progression: split.progression.length, reclear: split.reclear.length },
          excludedCauses: excluded,
        };
        if (!chosen.length) return json(res, 200, { ...meta, empty: true, encounterId, difficultyId, causeOptions: [] });
        const data = await cached(`boss:${encounterId}:${difficultyId}:${phase}:${excluded.join('|')}`, async () => {
          const all = await withReports(chosen);
          const counts = new Map();
          const kept = all.filter((p) => {
            const cause = wipeCause(p.summary, p.report);
            if (cause) counts.set(cause, (counts.get(cause) || 0) + 1);
            return !cause || !excluded.includes(cause);
          });
          return {
            ...summarizeProgression(kept.length ? kept : all),
            causeOptions: [...counts.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
            excludedPulls: all.length - kept.length,
          };
        });
        return json(res, 200, { ...data, ...meta });
      }
      return fail(res, 404, 'Unknown summary');
    }

    if (first === 'bosses' && /^\d+$/.test(second || '')) {
      const encounterId = Number(second);

      if (!third && req.method === 'GET') {
        const settings = bossSettings(encounterId);
        return json(res, 200, {
          encounterId,
          note: settings.note,
          noteUpdatedAt: settings.noteUpdatedAt || null,
          noteUpdatedBy: settings.noteUpdatedBy || null,
          avoidable: settings.avoidable,
          killedBefore: Boolean(settings.killedBefore),
          channelId: settings.channelId || '',
          effectiveChannelId: channelFor(encounterId) || '',
          // Only shown for the server default (Boss settings show a boss's own id as typed).
          effectiveChannelName: settings.channelId ? '' : (await channelNameOf(channelFor(encounterId))) || '',
        });
      }

      if (req.method === 'PUT') {
        if (!(await canEdit(req))) return fail(res, 403, 'Your Discord role cannot edit the pull desk');
        if (third === 'note') return setNote(req, res, encounterId);
        if (third === 'avoidable') return setAvoidable(req, res, encounterId);
        if (third === 'channel') return setChannel(req, res, encounterId);
        if (third === 'avoidable-toggle') return toggleAvoidable(req, res, encounterId);
        if (third === 'journal') return setJournalId(req, res, encounterId);
        if (third === 'killed-before') {
          // "We killed it before the app tracked it": every pull is a reclear.
          const body = await readBody(req, 1024);
          bossSettings(encounterId).killedBefore = Boolean(body?.on);
          await persist();
          return json(res, 200, { killedBefore: bossSettings(encounterId).killedBefore });
        }
      }
    }

    return fail(res, 404, 'Unknown pull desk route');
  };

  // Read-only views for boss-timeline.mjs: the pulls of one boss (all when no
  // boss is given; imported ones never; flex Mythic counts as Mythic), their
  // full logs, and the worker that turns a full log into a timeline.
  const mythicOf = (difficultyId) => (difficultyId === 233 ? 16 : difficultyId);
  const pullView = (p) => ({
    id: p.id,
    encounterId: p.encounterId,
    encounterName: p.encounterName || '',
    difficultyId: mythicOf(p.difficultyId),
    startedAt: p.startedAt || p.createdAt,
    createdAt: p.createdAt,
    night: p.night,
    result: p.result,
    duration: p.duration,
    bossPercent: p.bossPercent ?? null,
    pace: p.pace ?? null,
    hasFull: Boolean(p.hasFull),
    reset: isReset(p),
  });
  const pullsFor = (encounterId = null, difficultyId = null) =>
    countedPulls()
      .filter(
        (p) =>
          p.source !== 'wcl' &&
          (encounterId === null || p.encounterId === encounterId) &&
          (difficultyId === null || mythicOf(p.difficultyId) === mythicOf(difficultyId)),
      )
      .map(pullView);
  /** Older pulls whose report lacks the health line, while their log is here. */
  const withoutPace = () => index.pulls.filter(lacksPace).map(pullView);
  // Every ready pull (including Warcraft Logs imports and personal runs), for
  // attendance.mjs, which tells those apart itself.
  const allPulls = () =>
    settledPulls()
      .filter((p) => p.status === 'ready')
      .map((p) => ({
        id: p.id,
        encounterId: p.encounterId,
        encounterName: p.encounterName || '',
        difficultyId: mythicOf(p.difficultyId),
        startedAt: p.startedAt || p.createdAt,
        duration: typeof p.duration === 'number' ? p.duration : null,
        result: p.result,
        reset: isReset(p),
        source: p.source || 'app',
      }));
  // The raiders in a pull's report ({ name (short), specId, role }), or null when it has no report.
  const rosterOf = async (id) => {
    try {
      const report = JSON.parse(await fsp.readFile(reportFile(id), 'utf8'));
      return Array.isArray(report.roster) ? report.roster.map((p) => ({ name: p.name, specId: p.specId || 0, role: p.role })) : null;
    } catch {
      return null;
    }
  };
  // For the roster's team report (character-profiles.mjs): the gear and prep
  // each raider had at a pull ({ name (short), specId, gear, enchants, gems }
  // from the report's prepRaw; `gear` is absent in reports made before the
  // roster), or null when the pull has no report.
  const prepOf = async (id) => {
    try {
      const report = JSON.parse(await fsp.readFile(reportFile(id), 'utf8'));
      if (!Array.isArray(report.prepRaw?.players)) return null;
      return report.prepRaw.players.map((p) => ({
        name: p.name,
        specId: p.specId || 0,
        gear: Array.isArray(p.gear) ? p.gear : null,
        enchants: Array.isArray(p.enchants) ? p.enchants : [],
        gems: Array.isArray(p.gems) ? p.gems : [],
      }));
    } catch {
      return null;
    }
  };
  // Item names and qualities already known to the journal (never waits for
  // the Blizzard API; the lookup carries on in the background).
  const itemInfo = async (ids) => (journal.items ? (await journal.items(ids, 30, 0)).items : {});
  // The Loot page (loot.mjs) reads the journal, the season's raid zone and
  // which journal boss an officer matched to a combat-log boss. Read-only:
  // nothing here creates boss settings.
  const lootJournal = {
    journal,
    season,
    journalIdOf: (encounterId) => Number(index.bosses?.[String(encounterId)]?.journalId) || null,
    bossName: (encounterId) => bossName(encounterId),
  };
  // The season's raid bosses in raid order, pulled or not, for the strategy board (boards.mjs).
  const raidBosses = async () =>
    seasonBosses((await season.zone().catch(() => null))?.encounters || null, []).map(({ encounterId, name }) => ({ encounterId, name }));
  // What a restart would interrupt (server-update.mjs): "Boss pull 12".
  const activeWork = () => {
    const label = (pull) => `${pull.encounterName || `Encounter ${pull.encounterId}`}${pull.pullNumber ? ` pull ${pull.pullNumber}` : ''}`;
    return {
      uploads: [...new Set([...receiving].map(({ pull, who }) => `${label(pull)}${who ? ` (${who})` : ''}`))],
      analyses: index.pulls.filter((pull) => analysing.has(pull.id)).map(label),
    };
  };
  // Why our own sims should wait (simc-queue.mjs), or null.
  const busy = () => {
    const pool = analysisPool.stats();
    if ((pool.running && !readingPace) || pool.queued || analysing.size) return 'A pull is being analyzed';
    if (receiving.size) return 'A pull log is being uploaded';
    const now = Date.now();
    if (index.pulls.some((p) => p.status === 'claimed' && now - p.createdAt < STALE_CLAIM_MS)) return 'Waiting for a pull log';
    return null;
  };
  const readFullLog = (id) => fsp.readFile(fullFile(id));
  const buildTimeline = async (gz, buildOptions, { priority = 'background' } = {}) =>
    (await analysisPool.run('timeline', gz, buildOptions, { priority })).timeline;
  // For boss-debuffs.mjs, on the same worker.
  const readDebuffs = async (gz, readOptions, { priority = 'background' } = {}) =>
    (await analysisPool.run('debuffs', gz, readOptions, { priority })).debuffs;

  // `idle` resolves once background work (re-analysis) is done; for tests.
  // `flush` writes what is held for later (the Top logs rankings); see handleFlush in server.mjs.
  const flush = async () => {
    await Promise.all([saveQueue, topLogs.flush?.()]);
  };
  return {
    handle,
    ready,
    housekeep,
    analyze: runAnalysis,
    pullsFor,
    withoutPace,
    addPace,
    paceLine,
    allPulls,
    rosterOf,
    prepOf,
    itemInfo,
    lootJournal,
    raidBosses,
    activeWork,
    busy,
    readFullLog,
    buildTimeline,
    readDebuffs,
    idle: () => backgroundQueue,
    close: () => {
      stopPlanChanges?.();
      planTimers.forEach((timer) => clearTimeout(timer));
      planTimers.clear();
      return analysisPool.close();
    },
    flush,
  };
};
