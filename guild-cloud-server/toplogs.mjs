// Top logs (1.9.96): Warcraft Logs' top 25 kills per boss, difficulty and
// spec, Lorrgs-style, plus "trial tracks" to race them (Time trial).
//
// Data, all from Warcraft Logs with the guild's API client (the Platinum
// key the recruiting crawler uses), spending at most 85% of the hourly
// points like the crawler:
//   - rankings: encounter.characterRankings, top 25 per boss (the raid's
//     bosses from season.mjs) x difficulty x spec x region, once a day;
//   - casts: each ranked player's casts in that fight, fetched when someone
//     opens that spec on the Top logs page (then kept for good: reports
//     don't change);
//   - amounts: their damage (or healing) second by second, fetched on Race me.
//
// "Main cooldowns" per spec come from the data, not hand-made lists, so
// they survive patches: abilities most of the top players cast, with a
// median gap of 45 s or more between casts (see deriveCooldowns).
//
// Routes, under /api/guild/<guild>/pulldesk/toplogs (Analysis viewers):
//   GET  (none)        settings, crawl status, what's cached
//   GET  rankings      ?encounterId&difficulty&specId&region: top 25 rows with
//                      casts (queued when missing), derived cooldowns. A row
//                      is ready, queued, waiting (the hourly limit; resumesAt)
//                      or failed (error says why); `progress` counts them
//                      A row over the caller's hourly allowance (below) is
//                      waiting with `limit: 'member'` and `resumesAt`
//   POST retry         {rows:[{code,fight,name}]}: ask again for failed rows
//   GET  trial         ?code&fight&name: one player's track (casts + amounts)
//   POST crawl         officers: crawl rankings now
//
// Stored in <storage>/toplogs/ (rankings.json, tracks/<code>-<fight>-<name>.json).
//
//   GUILD_CLOUD_TOPLOGS               "off" turns it off
//   GUILD_CLOUD_TOPLOGS_DIFFICULTIES  default "mythic,heroic"
//   GUILD_CLOUD_TOPLOGS_REGIONS       default "world" (e.g. "world,US,EU")
//   GUILD_CLOUD_TOPLOGS_HOUR          daily crawl hour, server time (default 5)
//   GUILD_CLOUD_TOPLOGS_MEMBER_FETCHES  new Warcraft Logs fetches a non-officer may
//                                     start per rolling hour (default 150; 0 = no limit)
//   GUILD_CLOUD_TOPLOGS_TRACK_DAYS    track files not in today's rankings and untouched
//                                     for this many days are deleted (default 30;
//                                     0 or "off" = keep for good)

import fsp from 'node:fs/promises';
import path from 'node:path';
import { wclHandle } from './recruit-clients.mjs';
import { writeJsonSafe } from './safe-json.mjs';

const DAY = 24 * 60 * 60 * 1000;
export const TOP_N = 25;

/** Blizzard spec ID -> Warcraft Logs class and spec slug, and role. */
export const SPECS = [
  [250, 'DeathKnight', 'Blood', 'tank'],
  [251, 'DeathKnight', 'Frost', 'dps'],
  [252, 'DeathKnight', 'Unholy', 'dps'],
  [577, 'DemonHunter', 'Havoc', 'dps'],
  [581, 'DemonHunter', 'Vengeance', 'tank'],
  [1480, 'DemonHunter', 'Devourer', 'dps'],
  [102, 'Druid', 'Balance', 'dps'],
  [103, 'Druid', 'Feral', 'dps'],
  [104, 'Druid', 'Guardian', 'tank'],
  [105, 'Druid', 'Restoration', 'healer'],
  [1467, 'Evoker', 'Devastation', 'dps'],
  [1468, 'Evoker', 'Preservation', 'healer'],
  [1473, 'Evoker', 'Augmentation', 'dps'],
  [253, 'Hunter', 'BeastMastery', 'dps'],
  [254, 'Hunter', 'Marksmanship', 'dps'],
  [255, 'Hunter', 'Survival', 'dps'],
  [62, 'Mage', 'Arcane', 'dps'],
  [63, 'Mage', 'Fire', 'dps'],
  [64, 'Mage', 'Frost', 'dps'],
  [268, 'Monk', 'Brewmaster', 'tank'],
  [270, 'Monk', 'Mistweaver', 'healer'],
  [269, 'Monk', 'Windwalker', 'dps'],
  [65, 'Paladin', 'Holy', 'healer'],
  [66, 'Paladin', 'Protection', 'tank'],
  [70, 'Paladin', 'Retribution', 'dps'],
  [256, 'Priest', 'Discipline', 'healer'],
  [257, 'Priest', 'Holy', 'healer'],
  [258, 'Priest', 'Shadow', 'dps'],
  [259, 'Rogue', 'Assassination', 'dps'],
  [260, 'Rogue', 'Outlaw', 'dps'],
  [261, 'Rogue', 'Subtlety', 'dps'],
  [262, 'Shaman', 'Elemental', 'dps'],
  [263, 'Shaman', 'Enhancement', 'dps'],
  [264, 'Shaman', 'Restoration', 'healer'],
  [265, 'Warlock', 'Affliction', 'dps'],
  [266, 'Warlock', 'Demonology', 'dps'],
  [267, 'Warlock', 'Destruction', 'dps'],
  [71, 'Warrior', 'Arms', 'dps'],
  [72, 'Warrior', 'Fury', 'dps'],
  [73, 'Warrior', 'Protection', 'tank'],
].map(([specId, className, specName, role]) => ({ specId, className, specName, role }));
const SPEC_BY_ID = new Map(SPECS.map((s) => [s.specId, s]));

/** Healers are ranked by healing, everyone else by damage. */
export const metricOf = (spec) => (spec.role === 'healer' ? 'hps' : 'dps');

/** Our difficulty IDs (combat log) -> Warcraft Logs' (5 Mythic, 4 Heroic, 3 Normal, 1 LFR). */
export const wclDifficulty = (difficultyId) =>
  ({ 16: 5, 233: 5, 15: 4, 14: 3, 17: 1 })[Number(difficultyId)] ?? Number(difficultyId);
const DIFFICULTY_NAMES = { mythic: 16, heroic: 15, normal: 14, lfr: 17 };

const SAFE_NAME = /^[\p{L}\p{M}'\- ]{1,40}$/u;
const SAFE_CODE = /^[A-Za-z0-9]{8,32}$/;

/**
 * Warcraft Logs' characterRankings JSON -> our rows (top `n`).
 * @param {any} json
 */
export const parseRankings = (json, n = TOP_N) =>
  (json?.rankings || [])
    .map((r, i) => ({
      rank: i + 1,
      name: String(r.name || ''),
      server: String(r.server?.name || r.serverName || ''),
      region: String(r.server?.region || r.regionName || ''),
      guild: r.guild?.name ? String(r.guild.name) : null,
      amount: Number(r.amount ?? r.total) || 0,
      duration: Math.round((Number(r.duration) || 0) / 100) / 10,
      ilvl: Number(r.bracketData ?? r.itemLevel) || null,
      startTime: Number(r.startTime) || 0,
      code: String(r.report?.code || r.reportID || ''),
      fight: Number(r.report?.fightID ?? r.fightID) || 0,
    }))
    .filter((r) => r.name && SAFE_CODE.test(r.code) && r.fight > 0)
    .slice(0, n);

const median = (list) => {
  if (!list.length) return null;
  const s = [...list].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * A spec's "main cooldowns" from what top players actually press: abilities
 * cast by at least `minShare` of them whose median gap between casts is at
 * least `minGap` seconds (one cast in a fight counts as the whole fight).
 * The cooldown is estimated from the shortest gap anyone left.
 *
 * Spells of one name are one cooldown (1.9.102): Frostwyrm's Fury has two
 * spell IDs and was two rows, each pressed by fewer players. A track's
 * `names` (spell ID -> name, from Warcraft Logs) decides; without a name a
 * spell stands on its own. `spellId` is the ID pressed most, `spellIds` all.
 * @param {{ duration: number, casts: [number, number][], names?: Record<string, string> }[]} tracks casts as [seconds, spellId]
 */
export const deriveCooldowns = (tracks, { minShare = 0.6, minGap = 45, max = 12 } = {}) => {
  const usable = tracks.filter((t) => t && Array.isArray(t.casts));
  if (usable.length < 3) return [];
  const nameOf = new Map();
  usable.forEach((t) =>
    Object.entries(t.names || {}).forEach(([id, name]) => {
      if (name && !nameOf.has(Number(id))) nameOf.set(Number(id), String(name));
    }),
  );
  const keyOf = (id) => (nameOf.has(id) ? `n:${nameOf.get(id).toLowerCase()}` : `#${id}`);
  const by = new Map(); // key -> { players, gaps: [], counts: [], firsts: [], ids: Map<id, casts> }
  usable.forEach((t) => {
    const times = new Map();
    t.casts.forEach(([at, id]) => {
      const key = keyOf(id);
      if (!times.has(key)) times.set(key, { list: [], ids: new Map() });
      const e = times.get(key);
      e.list.push(at);
      e.ids.set(id, (e.ids.get(id) || 0) + 1);
    });
    times.forEach(({ list, ids }, key) => {
      list.sort((a, b) => a - b);
      const entry = by.get(key) || { players: 0, gaps: [], counts: [], firsts: [], shortest: Infinity, ids: new Map() };
      entry.players += 1;
      entry.counts.push(list.length);
      entry.firsts.push(list[0]);
      ids.forEach((n, id) => entry.ids.set(id, (entry.ids.get(id) || 0) + n));
      if (list.length === 1) entry.gaps.push(Math.max(minGap, t.duration || 0));
      for (let i = 1; i < list.length; i += 1) {
        const gap = list[i] - list[i - 1];
        entry.gaps.push(gap);
        if (gap > 1) entry.shortest = Math.min(entry.shortest, gap);
      }
      by.set(key, entry);
    });
  });
  const need = Math.ceil(usable.length * minShare);
  return [...by.values()]
    .map((e) => {
      const ids = [...e.ids.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([id]) => id);
      return {
        spellId: ids[0],
        spellIds: ids,
        name: nameOf.get(ids[0]) || '',
        share: e.players / usable.length,
        medianGap: median(e.gaps),
        medianCasts: median(e.counts),
        medianFirst: median(e.firsts),
        cooldown: Number.isFinite(e.shortest) ? Math.round(e.shortest) : null,
        players: e.players,
      };
    })
    .filter((c) => c.players >= need && c.medianGap >= minGap)
    .sort((a, b) => b.share - a.share || a.medianFirst - b.medianFirst)
    .slice(0, max)
    .map((c) => ({ ...c, share: Math.round(c.share * 100) / 100, medianGap: Math.round(c.medianGap) }));
};

/**
 * Seconds -> cumulative amount, one point per second, from amount events.
 * @param {{ timestamp: number, amount?: number, absorbed?: number }[]} events
 */
export const cumulative = (events, fightStart, duration) => {
  const seconds = Math.max(1, Math.ceil(duration));
  const per = new Array(seconds).fill(0);
  events.forEach((e) => {
    const at = (e.timestamp - fightStart) / 1000;
    if (at < 0) return;
    const slot = Math.min(seconds - 1, Math.floor(at));
    per[slot] += (Number(e.amount) || 0) + (Number(e.absorbed) || 0);
  });
  let sum = 0;
  return per.map((v) => {
    sum += v;
    return Math.round(sum);
  });
};

/**
 * A track with usable amounts. 1.9.96 saved all-zero amounts when Warcraft
 * Logs answered with no events; those are fetched again.
 */
export const hasAmounts = (track) => Boolean(track?.amounts?.length && track.amounts[track.amounts.length - 1] > 0);

/**
 * A track with what Time trial needs besides amounts (1.9.102): spell names
 * (to merge cooldowns by name) and the enemies' casts in their fight (to
 * find where each of their phases starts in our own log).
 */
export const hasExtras = (track) => Boolean(track?.names && Array.isArray(track.enemy));

/** Warcraft Logs' masterData abilities -> names of the IDs asked for. */
export const namesFor = (abilities, ids) => {
  const want = new Set(ids.map(Number));
  const out = {};
  (abilities || []).forEach((a) => {
    const id = Number(a?.gameID);
    if (want.has(id) && a.name) out[id] = String(a.name);
  });
  return out;
};

const MAX_ATTEMPTS = 3;

/**
 * A short plain reason for a failed fetch, and whether trying again could
 * help (a private report won't change in a minute; a busy Warcraft Logs may).
 * @param {{ message?: string }} error
 */
export const explainError = (error) => {
  const message = String(error?.message ?? error ?? '');
  if (message === 'Stopped') return { reason: 'Stopped', retriable: false };
  if (/rejected the API credentials|sign-in failed/i.test(message)) {
    return { reason: "Warcraft Logs rejected the server's API keys", retriable: false };
  }
  if (/permission|private|not found in report|Fight \d+ not found|does not exist|unknown report/i.test(message)) {
    return { reason: 'The report is private or was deleted', retriable: false };
  }
  if (/no (damage|healing) for/i.test(message)) {
    return { reason: 'Warcraft Logs had no events for this fight', retriable: true };
  }
  if (/timed out|timeout|aborted/i.test(message)) {
    return { reason: 'Warcraft Logs took too long to answer', retriable: true };
  }
  if (/rate limit|429|points/i.test(message)) {
    return { reason: 'Warcraft Logs hourly limit reached', retriable: true };
  }
  return { reason: 'Warcraft Logs returned an error', retriable: true };
};

/**
 * A small least-recently-used map: `get` and `set` move a key to the front,
 * and `set` drops the oldest keys beyond `max`. No dependency, no timers.
 * @template K, V
 * @param {number} max
 */
export const createLru = (max) => {
  const map = new Map();
  const limit = Math.max(1, Math.floor(max) || 1);
  return {
    get(key) {
      if (!map.has(key)) return undefined;
      const value = map.get(key);
      map.delete(key);
      map.set(key, value);
      return value;
    },
    has: (key) => map.has(key),
    set(key, value) {
      map.delete(key);
      map.set(key, value);
      while (map.size > limit) map.delete(map.keys().next().value);
    },
    delete: (key) => map.delete(key),
    clear: () => map.clear(),
    get size() {
      return map.size;
    },
  };
};

/**
 * Per-member allowance of new fetches in a rolling window. `take` either
 * charges `n` units and says ok, or says when enough have come back
 * (`resumesAt`) and charges nothing. `limit` 0 means no limit.
 * @param {{ limit: number, windowMs?: number, now?: () => number }} options
 */
export const createAllowance = ({ limit, windowMs = 60 * 60 * 1000, now = Date.now }) => {
  const used = new Map(); // member -> charge times, oldest first
  const fresh = (member) => {
    const cutoff = now() - windowMs;
    const list = (used.get(member) || []).filter((at) => at > cutoff);
    if (list.length) used.set(member, list);
    else used.delete(member);
    return list;
  };
  return {
    take(member, n = 1) {
      if (!(limit > 0)) return { ok: true };
      const cost = Math.min(n, limit);
      const list = fresh(member);
      if (list.length + cost <= limit) {
        for (let i = 0; i < cost; i += 1) list.push(now());
        used.set(member, list);
        // Members who stopped asking leave no entries behind for long.
        if (used.size > 500) [...used.keys()].forEach(fresh);
        return { ok: true };
      }
      return { ok: false, resumesAt: list[list.length + cost - limit - 1] + windowMs };
    },
    get members() {
      return used.size;
    },
  };
};

/** A track file's name as trackFile() makes it (and nothing else in tracks/). */
const TRACK_FILE = /^[A-Za-z0-9]{8,32}-\d+-[A-Za-z0-9%._~!'()*-]+\.json$/;

/** How many days an unused track is kept: default 30; 0, "off" or "never" = for good. */
export const trackDaysOf = (value) => {
  const text = String(value ?? '').trim().toLowerCase();
  if (text === 'off' || text === 'never') return 0;
  const days = Number(text);
  return text !== '' && Number.isFinite(days) && days >= 0 ? days : 30;
};

// What one non-officer fetch costs against the hourly allowance: a casts
// fetch is one unit; Race me (damage or healing for the player and pets,
// page by page, plus the enemies' casts) is several times the queries.
const AMOUNTS_COST = 4;
const MEMO_TRACKS = 500; // a track is a few KB to tens of KB with amounts: tens of MB at most
const MEMO_REPORTS = 100; // a report's ability list is up to ~100 KB
const MAX_FAILED = 1000;

export const createTopLogs = ({
  storage,
  env,
  readBody,
  json,
  fail,
  season,
  isOfficer = async () => false,
  fetchImpl,
  wcl: givenWcl,
  // Tests shorten these.
  retryDelaysMs = [15000, 90000],
  jobTimeoutMs = 4 * 60 * 1000,
  // How long a timed-out attempt that never settles is waited for (after it
  // was told to stop) before the job is given up on.
  abandonMs = 10 * 60 * 1000,
  rankingsWaitMs = 40000,
  trialWaitMs = 8000,
  // Who is asking (a Discord ID or user name), for the per-member allowance.
  memberOf = () => null,
  now = Date.now,
  memoTracks = MEMO_TRACKS,
  memoReports = MEMO_REPORTS,
}) => {
  const enabled = String(env.GUILD_CLOUD_TOPLOGS ?? 'on').toLowerCase() !== 'off';
  const dir = path.join(storage, 'toplogs');
  const difficulties = String(env.GUILD_CLOUD_TOPLOGS_DIFFICULTIES || 'mythic,heroic')
    .split(',')
    .map((d) => DIFFICULTY_NAMES[d.trim().toLowerCase()])
    .filter(Boolean);
  const regions = [
    ...new Set(
      String(env.GUILD_CLOUD_TOPLOGS_REGIONS || 'world')
        .split(',')
        .map((r) => r.trim())
        .filter(Boolean)
        .map((r) => (r.toLowerCase() === 'world' ? 'world' : r.toUpperCase())),
    ),
  ];
  const memberFetches = (() => {
    const raw = String(env.GUILD_CLOUD_TOPLOGS_MEMBER_FETCHES ?? 150).trim().toLowerCase();
    if (raw === 'off') return 0;
    const n = raw === '' ? NaN : Number(raw);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 150;
  })();
  const allowance = createAllowance({ limit: memberFetches, now });
  const trackDays = trackDaysOf(env.GUILD_CLOUD_TOPLOGS_TRACK_DAYS);
  const crawlHour = Math.min(23, Math.max(0, Number(env.GUILD_CLOUD_TOPLOGS_HOUR ?? 5) || 0));

  const status = { running: false, startedAt: null, finishedAt: null, done: 0, total: 0, log: [], error: '' };
  const log = (message) => {
    status.log.push(`${new Date().toISOString().slice(11, 19)} ${message}`);
    if (status.log.length > 200) status.log.splice(0, status.log.length - 200);
  };

  const wcl = wclHandle(
    givenWcl,
    {
      clientId: env.GUILD_CLOUD_WCL_CLIENT_ID || '',
      clientSecret: env.GUILD_CLOUD_WCL_CLIENT_SECRET || '',
      baseUrl: env.GUILD_CLOUD_WCL_URL || undefined,
      ...(fetchImpl ? { fetchImpl } : {}),
    },
    { log, budgetShare: 0.85 },
  );
  // Page requests (a person is waiting) may spend a bit more of the hour than
  // the daily crawl: the crawl pausing at 85% must not freeze the page.
  const wclNow = wcl.forConsumer ? wcl.forConsumer({ log, budgetShare: 0.9 }) : wcl;

  // ---- Storage -------------------------------------------------------------
  const readJson = async (file, fallback) => {
    try {
      return JSON.parse(await fsp.readFile(file, 'utf8'));
    } catch {
      return fallback;
    }
  };
  const writeJson = async (file, value) => {
    await writeJsonSafe(file, value);
  };
  const rankingsFile = path.join(dir, 'rankings.json');
  let rankings = null; // { lastCrawl, sets: { key: { at, rows } } }
  const loadRankings = async () => {
    rankings ??= await readJson(rankingsFile, { lastCrawl: 0, sets: {} });
    return rankings;
  };
  let saveTimer = null;
  const saveRankings = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      writeJson(rankingsFile, rankings).catch(() => {});
    }, 500);
    saveTimer.unref?.();
  };
  // Writes the rankings now when a save is waiting (the updater's flush).
  const flush = async () => {
    if (!saveTimer) return;
    clearTimeout(saveTimer);
    saveTimer = null;
    await writeJson(rankingsFile, rankings);
  };
  const setKey = (encounterId, difficultyId, specId, region) =>
    `${encounterId}:${wclDifficulty(difficultyId)}:${specId}:${region}`;
  const trackFile = (code, fight, name) =>
    path.join(dir, 'tracks', `${code}-${fight}-${encodeURIComponent(name.toLowerCase())}.json`);
  const trackMemo = createLru(memoTracks);
  const readTrack = async (code, fight, name) => {
    const key = `${code}:${fight}:${name.toLowerCase()}`;
    if (trackMemo.has(key)) return trackMemo.get(key);
    const track = await readJson(trackFile(code, fight, name), null);
    if (track) trackMemo.set(key, track);
    return track;
  };
  const writeTrack = async (code, fight, name, track) => {
    trackMemo.set(`${code}:${fight}:${name.toLowerCase()}`, track);
    await writeJson(trackFile(code, fight, name), track);
  };

  // ---- Warcraft Logs ------------------------------------------------------
  const fetchRankings = async (encounterId, difficultyId, spec, region, client = wcl) => {
    const data = await client.query(
      `query($id: Int!, $cls: String!, $spec: String!, $diff: Int!, $metric: CharacterRankingMetricType!, $region: String) {
        worldData { encounter(id: $id) { characterRankings(className: $cls, specName: $spec, difficulty: $diff, metric: $metric, serverRegion: $region, page: 1) } } }`,
      {
        id: Number(encounterId),
        cls: spec.className,
        spec: spec.specName,
        diff: wclDifficulty(difficultyId),
        metric: metricOf(spec),
        region: region === 'world' ? null : region,
      },
      { quiet: true },
    );
    const rows = parseRankings(data.worldData?.encounter?.characterRankings);
    const all = await loadRankings();
    all.sets[setKey(encounterId, difficultyId, spec.specId, region)] = { at: Date.now(), rows };
    saveRankings();
    return rows;
  };

  // The fight, the player (and their pets), then their casts; with `amounts`
  // also their damage or healing second by second.
  // Each report's ability names, kept while the server runs (one report
  // holds many ranked players).
  const reportAbilities = createLru(memoReports);
  const abilitiesOf = async (code, client = wcl) => {
    if (reportAbilities.has(code)) return reportAbilities.get(code);
    const data = await client.query(
      `query($code: String!) { reportData { report(code: $code) { masterData { abilities { gameID name } } } } }`,
      { code },
      { quiet: true },
    );
    const list = data.reportData?.report?.masterData?.abilities || [];
    reportAbilities.set(code, list);
    return list;
  };

  // Names for a track saved before 1.9.102 (cheap: one query per report).
  const fetchNames = async (code, fight, name, client = wcl) => {
    const track = await readTrack(code, fight, name);
    if (!track || track.names) return track;
    const names = namesFor(await abilitiesOf(code, client), (track.casts || []).map((c) => c[1]));
    const next = { ...track, names };
    await writeTrack(code, fight, name, next);
    return next;
  };

  // The enemies' casts in their fight (Time trial finds our phases with them).
  const fetchEnemy = async (track, client = wcl) => {
    const enemy = [];
    const end = track.fightStart + track.duration * 1000;
    let start = track.fightStart;
    for (let page = 0; page < 10 && start !== null && start !== undefined; page += 1) {
      // eslint-disable-next-line no-await-in-loop
      const data = await client.query(
        `query($code: String!, $fight: Int!, $start: Float!, $end: Float!) { reportData { report(code: $code) {
          events(fightIDs: [$fight], dataType: Casts, hostilityType: Enemies, startTime: $start, endTime: $end, limit: 10000) { data nextPageTimestamp }
        } } }`,
        { code: track.code, fight: track.fight, start, end },
        { quiet: true },
      );
      const events = data.reportData?.report?.events;
      (events?.data || []).forEach((e) => {
        if (e.type === 'cast' && e.abilityGameID) {
          enemy.push([Math.round((e.timestamp - track.fightStart) / 100) / 10, Number(e.abilityGameID)]);
        }
      });
      start = events?.nextPageTimestamp ?? null;
    }
    const abilities = await abilitiesOf(track.code, client);
    const names = namesFor(abilities, [...(track.casts || []).map((c) => c[1]), ...enemy.map((c) => c[1])]);
    return { ...track, enemy, names: { ...(track.names || {}), ...names } };
  };

  const hasAmountsFor = (track, metric) => hasAmounts(track) && (track.metric || 'dps') === metric;

  const fetchTrack = async (code, fight, name, { amounts = false, metric = 'dps' } = {}, client = wcl) => {
    const old = await readTrack(code, fight, name);
    if (old && (!amounts || (hasAmountsFor(old, metric) && hasExtras(old)))) return old;
    let track = old;
    if (!track) {
      const head = await client.query(
        `query($code: String!, $fight: Int!) { reportData { report(code: $code) {
          fights(fightIDs: [$fight]) { id startTime endTime encounterID kill phaseTransitions { id startTime } }
          phases { encounterID phases { id name isIntermission } }
          masterData { actors { id name server type subType petOwner } abilities { gameID name } }
        } } }`,
        { code, fight: Number(fight) },
        { quiet: true },
      );
      const report = head.reportData?.report;
      const f = report?.fights?.[0];
      if (!f) throw new Error(`Fight ${fight} not found in report ${code}`);
      const actors = report.masterData?.actors || [];
      const player =
        actors.find((a) => a.type === 'Player' && a.name.toLowerCase() === name.toLowerCase()) || null;
      if (!player) throw new Error(`${name} not found in report ${code}`);
      const pets = actors.filter((a) => a.petOwner === player.id).map((a) => a.id);
      const duration = Math.round((f.endTime - f.startTime) / 100) / 10;
      const casts = [];
      let start = f.startTime;
      for (let page = 0; page < 10 && start !== null && start !== undefined; page += 1) {
        // eslint-disable-next-line no-await-in-loop
        const data = await client.query(
          `query($code: String!, $fight: Int!, $src: Int!, $start: Float!, $end: Float!) { reportData { report(code: $code) {
            events(fightIDs: [$fight], dataType: Casts, sourceID: $src, startTime: $start, endTime: $end, limit: 10000) { data nextPageTimestamp }
          } } }`,
          { code, fight: Number(fight), src: player.id, start, end: f.endTime },
          { quiet: true },
        );
        const events = data.reportData?.report?.events;
        (events?.data || []).forEach((e) => {
          if (e.type === 'cast' && e.abilityGameID) {
            casts.push([Math.round((e.timestamp - f.startTime) / 100) / 10, Number(e.abilityGameID)]);
          }
        });
        start = events?.nextPageTimestamp ?? null;
      }
      const phaseInfo = (report.phases || []).find((p) => p.encounterID === f.encounterID);
      track = {
        code,
        fight: Number(fight),
        name: player.name,
        server: player.server || '',
        playerId: player.id,
        pets,
        fightStart: f.startTime,
        duration,
        encounterId: f.encounterID,
        kill: Boolean(f.kill),
        casts,
        phases: (f.phaseTransitions || []).map((p) => [Math.round((p.startTime - f.startTime) / 100) / 10, p.id]),
        phaseNames: Object.fromEntries((phaseInfo?.phases || []).map((p) => [p.id, p.name])),
        names: namesFor(report.masterData?.abilities, casts.map((c) => c[1])),
        at: Date.now(),
      };
      reportAbilities.set(code, report.masterData?.abilities || []);
    }
    if (amounts && !hasAmountsFor(track, metric)) {
      // One query per actor (the player, then each pet) with the plain
      // sourceID argument. 1.9.96 used a filter expression
      // (`source.id IN (...)`), which came back empty on the real server:
      // the race chart's "them" line lay flat at zero.
      const ids = [track.playerId, ...(track.pets || [])];
      const events = [];
      const end = track.fightStart + track.duration * 1000;
      const dataType = metric === 'hps' ? 'Healing' : 'DamageDone';
      for (const src of ids) {
        let start = track.fightStart;
        for (let page = 0; page < 20 && start !== null && start !== undefined; page += 1) {
          // eslint-disable-next-line no-await-in-loop
          const data = await client.query(
            `query($code: String!, $fight: Int!, $src: Int!, $start: Float!, $end: Float!) { reportData { report(code: $code) {
              events(fightIDs: [$fight], dataType: ${dataType}, sourceID: $src, startTime: $start, endTime: $end, limit: 10000) { data nextPageTimestamp }
            } } }`,
            { code, fight: track.fight, src, start, end },
            { quiet: true },
          );
          const page_ = data.reportData?.report?.events;
          (page_?.data || []).forEach((e) => {
            // Damage done: hits (and their absorbed part) on enemies. Healing:
            // heals and shields' absorbs; overheal isn't in `amount`.
            if (dataType === 'DamageDone' && e.type !== 'damage') return;
            if (dataType === 'Healing' && e.type !== 'heal' && e.type !== 'absorbed') return;
            // Heals' `absorbed` is healing a heal-absorb ate: not counted.
            events.push(dataType === 'Healing' ? { timestamp: e.timestamp, amount: e.amount } : e);
          });
          start = page_?.nextPageTimestamp ?? null;
        }
      }
      const sums = cumulative(events, track.fightStart, track.duration);
      log(`${track.name} (${code} #${track.fight}): ${events.length} ${metric === 'hps' ? 'heals' : 'hits'} from ${ids.length} actor(s)`);
      // Nothing at all is a fetch problem, not a result: don't keep it.
      if (!sums[sums.length - 1]) {
        throw new Error(`Warcraft Logs returned no ${metric === 'hps' ? 'healing' : 'damage'} for ${track.name}`);
      }
      track = { ...track, metric, amounts: sums };
    }
    if (amounts && !hasExtras(track)) track = await fetchEnemy(track, client);
    await writeTrack(code, fight, name, track);
    return track;
  };

  // ---- Job queue: page requests first, the daily crawl after -------------
  //
  // 1.9.169: every job ends as done or failed in bounded time.
  //  - A job that throws is tried again (MAX_ATTEMPTS, with a growing pause
  //    that doesn't hold up the others), then fails with a short plain reason.
  //  - A job that runs too long gives up (JOB_TIMEOUT).
  //  - Before a job starts, its client's share of the hour's points is
  //    checked: a paused client's jobs wait (state `waiting`, with when the
  //    hour resets) and the queue moves on to jobs whose client isn't
  //    paused. Page requests use a bigger share (0.9) than the daily crawl
  //    (0.85), so a crawl that ate its share doesn't freeze the page.
  //  - The queue lives in memory, but the state doesn't: a row with no track
  //    and no job is queued again by the next request for the page.
  const urgent = [];
  const background = [];
  const queued = new Map(); // key -> promise
  const jobsByKey = new Map(); // key -> job (waiting its turn, delayed or running)
  const failed = new Map(); // key -> { at, error, detail, attempts }
  let working = false;
  let pumpTimer = null;
  let stopped = false;

  // Failures are remembered for an hour (recentlyFailed); older ones, and
  // the oldest beyond MAX_FAILED, are forgotten so the map can't grow forever.
  const pruneFailed = () => {
    if (failed.size <= MAX_FAILED / 2) return;
    const cutoff = Date.now() - 60 * 60 * 1000;
    for (const [key, f] of failed) if (f.at < cutoff) failed.delete(key);
    while (failed.size > MAX_FAILED) failed.delete(failed.keys().next().value);
  };

  /** The promise's value, or undefined after `ms` (the timer is cleared). */
  const raceFor = async (promise, ms) => {
    let timer;
    try {
      return await Promise.race([promise, new Promise((r) => { timer = setTimeout(() => r(undefined), ms); })]);
    } finally {
      clearTimeout(timer);
    }
  };

  /** The next job that may run now, or when to look again. */
  const nextJob = () => {
    const now = Date.now();
    let wakeAt = Infinity;
    for (const list of [urgent, background]) {
      for (let i = 0; i < list.length; i += 1) {
        const job = list[i];
        if (job.notBefore > now) {
          wakeAt = Math.min(wakeAt, job.notBefore);
        } else {
          const budget = job.client.budget?.();
          if (budget?.exhausted) {
            wakeAt = Math.min(wakeAt, budget.resumesAt || now + 60000);
          } else {
            list.splice(i, 1);
            return { job };
          }
        }
      }
    }
    return { wakeAt };
  };

  const finish = (job, result) => {
    clearTimeout(job.abandonTimer);
    queued.delete(job.key);
    jobsByKey.delete(job.key);
    job.resolve(result);
  };

  /** An attempt ended (answered or threw): done, or retry, or failed. */
  const settleJob = (job, error, result) => {
    clearTimeout(job.abandonTimer);
    job.inflight = false;
    job.running = false;
    if (!error) {
      failed.delete(job.key);
      finish(job, result);
      return;
    }
    // An attempt we told to stop after its time ran out says "Stopped".
    const err = job.timedOut && error.message === 'Stopped' ? new Error('Timed out') : error;
    const info = explainError(err);
    job.attempts += 1;
    if (info.retriable && job.attempts < MAX_ATTEMPTS && !stopped) {
      job.notBefore = Date.now() + retryDelaysMs[Math.min(job.attempts - 1, retryDelaysMs.length - 1)];
      log(`${job.key}: ${err.message}; trying again (${job.attempts + 1} of ${MAX_ATTEMPTS}).`);
      (job.first ? urgent : background).push(job);
      pump();
    } else {
      failed.delete(job.key); // so the map's order is the order of the latest failures
      failed.set(job.key, { at: Date.now(), error: info.reason, detail: err.message, attempts: job.attempts, retriable: info.retriable });
      pruneFailed();
      if (err.message !== 'Stopped') log(`${job.key}: ${err.message}`);
      finish(job, null);
    }
  };

  /**
   * One attempt. It gets a handle of its own so it can be told to stop. Only
   * one attempt per job is ever in flight: a slow one is waited for, not
   * run a second time beside it.
   */
  const startAttempt = (job) => {
    job.running = true;
    job.inflight = true;
    job.timedOut = false;
    const share = job.client.budget?.().share;
    const handle = job.client.forConsumer
      ? job.client.forConsumer({ log, ...(share ? { budgetShare: share } : {}) })
      : job.client;
    job.handle = handle;
    const attempt = (job.attemptNo = (job.attemptNo || 0) + 1);
    return new Promise((done) => {
      Promise.resolve()
        .then(() => job.run(handle))
        .then(
          (result) => {
            if (job.attemptNo === attempt && job.inflight) settleJob(job, null, result);
            done();
          },
          (error) => {
            if (job.attemptNo === attempt && job.inflight) settleJob(job, error);
            done();
          },
        );
    });
  };

  /** The attempt ran out of time and is still going. */
  const onSlow = (job) => {
    const budget = job.client.budget?.();
    // Paused by the hourly limit, not stuck: it goes on by itself at the reset.
    if (budget?.exhausted) return;
    job.timedOut = true;
    job.handle?.stop?.();
    // If it still doesn't settle, give up on it (a late answer is ignored).
    job.abandonTimer = setTimeout(() => {
      if (!job.inflight) return;
      job.attemptNo += 1;
      settleJob(job, new Error('Timed out'));
    }, abandonMs);
  };

  const pump = async () => {
    if (working || stopped) return;
    working = true;
    clearTimeout(pumpTimer);
    try {
      for (;;) {
        const { job, wakeAt } = nextJob();
        if (!job) {
          // Delayed or paused jobs: look again then (and at least once a
          // minute, the hour's numbers move).
          if (Number.isFinite(wakeAt)) {
            pumpTimer = setTimeout(pump, Math.min(60000, Math.max(50, wakeAt - Date.now())));
            pumpTimer.unref?.();
          }
          break;
        }
        const attempt = startAttempt(job);
        // eslint-disable-next-line no-await-in-loop
        await raceFor(attempt, jobTimeoutMs);
        if (job.inflight) onSlow(job);
      }
    } finally {
      working = false;
    }
  };

  const enqueue = (key, run, { first = true, client = wcl } = {}) => {
    const have = jobsByKey.get(key);
    if (have) {
      // The crawl queued it; a page now wants it.
      if (first && !have.first && !have.running) {
        const i = background.indexOf(have);
        if (i >= 0) {
          background.splice(i, 1);
          have.first = true;
          have.client = client;
          urgent.push(have);
        }
      }
      return queued.get(key);
    }
    let resolve;
    const promise = new Promise((r) => {
      resolve = r;
    });
    const job = { key, run, resolve, client, first, attempts: 0, notBefore: 0, running: false };
    (first ? urgent : background).push(job);
    queued.set(key, promise);
    jobsByKey.set(key, job);
    pump();
    return promise;
  };
  /** Page requests: the jobs of the newest request run first, in rank order. */
  const prioritize = (keys) => {
    const jobs = keys.map((k) => jobsByKey.get(k)).filter((j) => j && !j.running);
    jobs.forEach((j) => {
      const list = j.first ? urgent : background;
      const i = list.indexOf(j);
      if (i >= 0) list.splice(i, 1);
      j.first = true;
    });
    urgent.unshift(...jobs);
    // Every page request looks again: the hour's numbers may have moved.
    pump();
  };
  // Don't hammer a fight Warcraft Logs refused; try again after an hour (or
  // sooner when someone presses Retry).
  const recentlyFailed = (key) => {
    const f = failed.get(key);
    return f && Date.now() - f.at < 60 * 60 * 1000 ? f.error : null;
  };
  /** When the hour's limit lets this key's job go on (null: not paused). */
  const resumesAtOf = (key) => {
    const job = jobsByKey.get(key);
    const budget = job?.client.budget?.();
    return budget?.exhausted ? budget.resumesAt : null;
  };
  const trackKey = (r) => `track:${r.code}:${r.fight}:${r.name.toLowerCase()}`;

  // ---- Daily crawl ---------------------------------------------------------
  const bosses = async () => {
    const zone = await season?.zone().catch(() => null);
    return zone?.encounters || [];
  };
  const crawl = async () => {
    if (status.running || !enabled || !wcl.configured) return;
    const list = await bosses();
    if (!list.length) {
      log('No raid bosses yet (set GUILD_CLOUD_RAID_ZONE); skipping.');
      return;
    }
    status.running = true;
    status.startedAt = Date.now();
    status.error = '';
    const jobs = [];
    list.forEach((boss) =>
      difficulties.forEach((difficultyId) =>
        SPECS.forEach((spec) =>
          regions.forEach((region) => jobs.push({ boss, difficultyId, spec, region })),
        ),
      ),
    );
    status.total = jobs.length;
    status.done = 0;
    log(`Crawling ${jobs.length} rankings (${list.length} bosses, ${difficulties.length} difficulties, ${SPECS.length} specs, ${regions.join('/')}).`);
    try {
      await Promise.all(
        jobs.map(({ boss, difficultyId, spec, region }) =>
          enqueue(
            `rankings:${setKey(boss.id, difficultyId, spec.specId, region)}`,
            () => fetchRankings(boss.id, difficultyId, spec, region),
            { first: false },
          ).then(() => {
            status.done += 1;
          }),
        ),
      );
      const all = await loadRankings();
      all.lastCrawl = Date.now();
      saveRankings();
      log('Crawl done.');
    } catch (error) {
      status.error = error.message;
    } finally {
      status.running = false;
      status.finishedAt = Date.now();
      housekeep().catch(() => {});
    }
  };

  // ---- Clean-up of old tracks ---------------------------------------------
  // Rankings change daily, so most track files stop being shown. A file goes
  // when no row of today's rankings.json points at it AND it hasn't been
  // modified for `trackDays`. Only <storage>/toplogs/tracks/*.json files named
  // like a track are looked at. A wrong delete costs one re-fetch of that
  // track's casts (and amounts, if someone raced it) the next time it's needed.
  let cleaning = null;
  const cleanTracks = async () => {
    const result = { removed: 0, bytes: 0 };
    if (!(trackDays > 0)) return result;
    // Rankings still filling (a crawl is running) or incomplete would make
    // files of specs not re-crawled yet look unreferenced: delete nothing
    // until a crawl has finished and every configured set was fetched (a set
    // with no rows, e.g. a boss nobody has killed on Mythic, still counts).
    if (status.running) return result;
    const all = await loadRankings();
    if (!(all.lastCrawl > 0)) return result;
    const have = all.sets || {};
    const listed = await bosses();
    if (!listed.length) return result;
    for (const boss of listed) {
      for (const difficultyId of difficulties) {
        for (const spec of SPECS) {
          for (const region of regions) {
            if (!Array.isArray(have[setKey(boss.id, difficultyId, spec.specId, region)]?.rows)) return result;
          }
        }
      }
    }
    const referenced = new Set();
    Object.values(all.sets).forEach((set) =>
      (set?.rows || []).forEach((row) => {
        if (row?.code && row.fight && typeof row.name === 'string') {
          referenced.add(path.basename(trackFile(row.code, row.fight, row.name)));
        }
      }),
    );
    const tracksDir = path.join(dir, 'tracks');
    let names;
    try {
      names = await fsp.readdir(tracksDir);
    } catch {
      return result;
    }
    const cutoff = now() - trackDays * DAY;
    // Jobs are keyed by code:fight:name (lower case); files by the encoded name.
    const inUse = (file) => {
      const m = /^([A-Za-z0-9]+)-(\d+)-(.+)\.json$/.exec(file);
      if (!m) return false;
      let who;
      try {
        who = decodeURIComponent(m[3]);
      } catch {
        return false;
      }
      const base = `${m[1]}:${m[2]}:${who}`;
      return (
        ['track', 'trial', 'names'].some((kind) => jobsByKey.has(`${kind}:${base}`)) ||
        jobsByKey.has(`trial:${base}:dps`) ||
        jobsByKey.has(`trial:${base}:hps`)
      );
    };
    for (const name of names) {
      if (!TRACK_FILE.test(name) || referenced.has(name)) continue;
      const file = path.join(tracksDir, name);
      try {
        // eslint-disable-next-line no-await-in-loop
        const info = await fsp.stat(file);
        if (!info.isFile() || info.mtimeMs > cutoff) continue;
        // A track being fetched or upgraded (Race me) right now is in use.
        if (inUse(name)) continue;
        // eslint-disable-next-line no-await-in-loop
        const again = await fsp.stat(file);
        if (again.mtimeMs !== info.mtimeMs || again.size !== info.size || inUse(name)) continue;
        // eslint-disable-next-line no-await-in-loop
        await fsp.unlink(file);
        result.removed += 1;
        result.bytes += info.size;
      } catch {
        // Gone already or busy: the next run looks again.
      }
    }
    if (result.removed) {
      // Forget them in memory too (a deleted file would otherwise come back on a write).
      trackMemo.clear();
    }
    return result;
  };
  /** Deletes old unused tracks; one run at a time, never throws. */
  const housekeep = () => {
    cleaning ??= cleanTracks()
      .catch(() => ({ removed: 0, bytes: 0 }))
      .then((result) => {
        if (trackDays > 0 && result.removed > 0) {
          const line = `[toplogs] Clean-up: removed ${result.removed} old tracks (${(result.bytes / (1024 * 1024)).toFixed(1)} MB)`;
          log(line);
          console.log(line);
        }
        return result;
      })
      .finally(() => {
        cleaning = null;
      });
    return cleaning;
  };
  let timer = null;
  let startTickTimer = null;
  let startHousekeepTimer = null;
  const start = () => {
    if (!enabled || timer) return;
    const tick = async () => {
      const all = await loadRankings();
      const due = Date.now() - (all.lastCrawl || 0) > 20 * 60 * 60 * 1000;
      if (due && (new Date().getHours() >= crawlHour || !all.lastCrawl)) crawl().catch(() => {});
    };
    timer = setInterval(tick, 30 * 60 * 1000);
    timer.unref?.();
    startTickTimer = setTimeout(tick, 60 * 1000);
    startTickTimer.unref?.();
    // Once at startup, after the server has settled.
    startHousekeepTimer = setTimeout(() => housekeep().catch(() => {}), 3 * 60 * 1000);
    startHousekeepTimer.unref?.();
  };

  // ---- Routes ---------------------------------------------------------------
  // A row's state: ready (casts in), queued (waiting its turn, or running;
  // `attempt` above 1 is a retry), waiting (paused by the hourly limit; it
  // goes on at `resumesAt`), failed (`error` says why; Retry asks again).
  const rowState = async (row) => {
    const track = await readTrack(row.code, row.fight, row.name);
    if (track) return { ...row, casts: track.casts, phases: track.phases, names: track.names || null, state: 'ready' };
    const key = trackKey(row);
    const error = recentlyFailed(key);
    if (error) return { ...row, casts: null, state: 'failed', error, attempts: failed.get(key).attempts, retriable: failed.get(key).retriable !== false };
    return { ...row, casts: null, state: 'queued' };
  };
  /** Adds the job's progress to a row that is still being fetched. */
  const withJob = (row) => {
    if (row.state !== 'queued') return row;
    const job = jobsByKey.get(trackKey(row));
    const resumesAt = resumesAtOf(trackKey(row));
    if (resumesAt) return { ...row, state: 'waiting', resumesAt };
    return job?.attempts ? { ...row, attempt: job.attempts + 1 } : row;
  };

  /**
   * The caller's fetch gate for this request: officers (and a server with
   * the allowance off) always pass; others spend `n` of their hourly units.
   * @returns {Promise<(n?: number) => { ok: true } | { ok: false, resumesAt: number }>}
   */
  const gateFor = async (req) => {
    let officer = false;
    try {
      officer = Boolean(await isOfficer(req));
    } catch {
      officer = false;
    }
    if (officer) return () => ({ ok: true });
    const member = String(memberOf(req) || 'anonymous');
    return (n = 1) => allowance.take(member, n);
  };

  const retryRows = (list, gate) => {
    const keys = [];
    let limited = 0;
    let resumesAt = 0;
    (Array.isArray(list) ? list : []).slice(0, TOP_N).forEach((r) => {
      const code = String(r?.code || '');
      const fight = Number(r?.fight);
      const name = String(r?.name || '');
      if (!SAFE_CODE.test(code) || !(fight > 0) || !SAFE_NAME.test(name)) return;
      const key = trackKey({ code, fight, name });
      // Only what actually failed: Retry is not a way to queue anything.
      if (jobsByKey.has(key) || !failed.has(key)) return;
      failed.delete(key);
      // Over the allowance: the failure is cleared, but nothing is queued; the
      // row shows as waiting (with the reason) until the allowance frees up.
      const turn = gate();
      if (!turn.ok) {
        limited += 1;
        resumesAt = turn.resumesAt;
        return;
      }
      enqueue(key, (c) => fetchTrack(code, fight, name, {}, c), { client: wclNow });
      keys.push(key);
    });
    prioritize(keys);
    return { queued: keys.length, ...(limited ? { limited, limit: 'member', resumesAt } : {}) };
  };

  const handle = async (req, res, rest, url) => {
    const [first] = rest;
    const q = (k) => url?.searchParams.get(k) || '';
    if (!enabled) return fail(res, 404, 'Top logs are turned off on this server');

    if (!first && req.method === 'GET') {
      const all = await loadRankings();
      return json(res, 200, {
        configured: wcl.configured,
        regions,
        difficulties,
        specs: SPECS,
        lastCrawl: all.lastCrawl || null,
        sets: Object.keys(all.sets).length,
        status: { ...status, log: status.log.slice(-30) },
        usage: wcl.usage || null,
      });
    }

    if (first === 'crawl' && req.method === 'POST') {
      if (!(await isOfficer(req))) return fail(res, 403, 'Officers only');
      crawl().catch(() => {});
      return json(res, 202, { started: true });
    }

    // Retry: ask again for logs that failed (also clears the hour's memory of
    // the failure). Anyone who can see Top logs may; at most 25 rows a call.
    if (first === 'retry' && req.method === 'POST') {
      let body;
      try {
        body = await readBody(req, 32 * 1024);
      } catch {
        return fail(res, 400, 'Bad request');
      }
      return json(res, 200, retryRows(body?.rows, await gateFor(req)));
    }

    if (first === 'rankings' && req.method === 'GET') {
      const encounterId = Number(q('encounterId'));
      const difficultyId = Number(q('difficulty')) || 16;
      const spec = SPEC_BY_ID.get(Number(q('specId')));
      const region = regions.includes(q('region')) ? q('region') : regions[0];
      if (!encounterId || !spec) return fail(res, 400, 'Expected encounterId and specId');
      if (!wcl.configured) return fail(res, 503, 'Warcraft Logs API keys are not set on the server');
      const all = await loadRankings();
      const key = setKey(encounterId, difficultyId, spec.specId, region);
      let set = all.sets[key];
      let gate = null;
      if (!set) {
        // Only this season's bosses (what the daily crawl uses) may start a
        // Warcraft Logs query: a made-up ID would otherwise cost one. A boss
        // already in rankings.json is still served (an app left open across a
        // tier change keeps working). If the boss list isn't known (season
        // lookup failed or not set up), don't block the page.
        const seasonBosses = await bosses();
        if (seasonBosses.length && !seasonBosses.some((b) => b.id === encounterId)) {
          return fail(res, 400, 'Unknown boss for this season');
        }
        // Not crawled yet: ask now (a few seconds). Don't hold the request
        // for longer than the app waits: the job goes on and the next ask
        // finds it.
        const rkey = `rankings:${key}`;
        if (q('retry')) failed.delete(rkey);
        const error = recentlyFailed(rkey);
        if (error) return fail(res, 502, error);
        if (!jobsByKey.has(rkey)) {
          gate = await gateFor(req);
          const turn = gate();
          if (!turn.ok) {
            return fail(res, 429, 'Your hourly Top logs limit has been reached. Try again later.');
          }
        }
        const job = enqueue(rkey, (c) => fetchRankings(encounterId, difficultyId, spec, region, c), { client: wclNow });
        prioritize([rkey]);
        await raceFor(job, rankingsWaitMs);
        set = all.sets[key];
        if (!set) {
          const failedNow = recentlyFailed(rkey);
          if (failedNow) return fail(res, 502, failedNow);
          const resumesAt = resumesAtOf(rkey);
          return fail(
            res,
            503,
            resumesAt
              ? 'Waiting for the Warcraft Logs hourly limit; the rankings will load when it resets.'
              : 'Warcraft Logs is slow right now; the rankings are still loading. Try again in a moment.',
          );
        }
      }
      let rows = await Promise.all(set.rows.map(rowState));
      // Fetch missing casts in rank order, the newest page's first. A row
      // nobody has queued yet is a new fetch: it spends the caller's hourly
      // allowance, and past it the row waits (limit 'member') instead.
      gate ??= await gateFor(req);
      const wanted = [];
      rows = rows.map((r) => {
        if (r.state !== 'queued') return r;
        if (jobsByKey.has(trackKey(r))) {
          wanted.push(r);
          return r;
        }
        const turn = gate();
        if (!turn.ok) return { ...r, state: 'waiting', resumesAt: turn.resumesAt, limit: 'member' };
        wanted.push(r);
        return r;
      });
      wanted.forEach((r) =>
        enqueue(trackKey(r), (c) => fetchTrack(r.code, r.fight, r.name, {}, c), { client: wclNow }),
      );
      prioritize(wanted.map(trackKey));
      rows = rows.map(withJob);
      // Tracks saved before 1.9.102 have no spell names: fetch them after
      // the casts (cooldowns merge by name once they're in).
      rows
        .filter((r) => r.state === 'ready' && !r.names)
        .forEach((r) =>
          enqueue(`names:${r.code}:${r.fight}:${r.name.toLowerCase()}`, (c) => fetchNames(r.code, r.fight, r.name, c), {
            first: false,
          }),
        );
      const ready = rows.filter((r) => r.state === 'ready');
      const count = (state) => rows.filter((r) => r.state === state).length;
      const resumes = rows.map((r) => r.resumesAt).filter(Boolean);
      return json(res, 200, {
        encounterId,
        difficultyId,
        specId: spec.specId,
        metric: metricOf(spec),
        region,
        at: set.at,
        rows,
        // Still coming: queued, running or paused (the app polls while > 0).
        pending: count('queued') + count('waiting'),
        progress: {
          total: rows.length,
          ready: ready.length,
          queued: count('queued'),
          waiting: count('waiting'),
          failed: count('failed'),
          retrying: rows.filter((r) => r.state === 'queued' && r.attempt > 1).length,
        },
        waiting: resumes.length
          ? {
              resumesAt: Math.min(...resumes),
              reason: rows.every((r) => !r.resumesAt || r.limit === 'member')
                ? 'Your hourly Top logs limit'
                : 'Warcraft Logs hourly limit',
            }
          : null,
        cooldowns: deriveCooldowns(ready.map((r) => ({ duration: r.duration, casts: r.casts, names: r.names }))),
      });
    }

    if (first === 'trial' && req.method === 'GET') {
      const code = q('code');
      const fight = Number(q('fight'));
      const name = q('name');
      const metric = q('metric') === 'hps' ? 'hps' : 'dps';
      if (!SAFE_CODE.test(code) || !(fight > 0) || !SAFE_NAME.test(name)) return fail(res, 400, 'Bad trial');
      const have = await readTrack(code, fight, name);
      if (hasAmountsFor(have, metric) && hasExtras(have)) return json(res, 200, { state: 'ready', track: have });
      const key = `trial:${code}:${fight}:${name.toLowerCase()}:${metric}`;
      if (q('retry')) failed.delete(key);
      const error = recentlyFailed(key);
      if (error) return json(res, 200, { state: 'failed', error });
      if (!jobsByKey.has(key)) {
        // A new amounts fetch spends the caller's hourly allowance (several
        // units: it is many queries); the casts alone may already be on disk.
        const turn = (await gateFor(req))(AMOUNTS_COST);
        if (!turn.ok) return json(res, 200, { state: 'queued', resumesAt: turn.resumesAt, limit: 'member' });
      }
      const job = enqueue(key, (c) => fetchTrack(code, fight, name, { amounts: true, metric }, c), { client: wclNow });
      // Answer within a few seconds either way; the app asks again.
      const track = await raceFor(job, trialWaitMs);
      if (hasAmountsFor(track, metric) && hasExtras(track)) return json(res, 200, { state: 'ready', track });
      const failedNow = recentlyFailed(key);
      if (failedNow) return json(res, 200, { state: 'failed', error: failedNow });
      const resumesAt = resumesAtOf(key);
      return json(res, 200, resumesAt ? { state: 'queued', resumesAt } : { state: 'queued' });
    }

    return fail(res, 404, 'Unknown API route');
  };

  /** Stops the timers (shutdown, tests). Queued work is dropped; the next page request would queue it again. */
  const stop = () => {
    stopped = true;
    clearTimeout(pumpTimer);
    clearTimeout(startTickTimer);
    clearTimeout(startHousekeepTimer);
    clearInterval(timer);
    [...jobsByKey.values()].forEach((job) => {
      clearTimeout(job.abandonTimer);
      job.handle?.stop?.();
    });
  };

  return { handle, start, stop, crawl, housekeep, status, enabled, flush };
};
