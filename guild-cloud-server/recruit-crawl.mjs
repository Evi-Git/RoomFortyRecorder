// Recruiting crawler: Raider.IO guild list -> each guild's Warcraft Logs
// reports -> progression pulls (up to and including the first kill) on the
// chosen bosses -> per-player deaths and mechanics -> parses -> results.json.
//
// Everything is cached under <storage>/recruit so later runs only fetch new
// reports. Old reports never change, so their analysis is kept forever.

import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  DEFAULT_BOSSES,
  analyzeBossReport,
  mainRole,
  mergeBossTotals,
  parseSummary,
  progressionFights,
  raidAverages,
  serverSlug,
  roleForSpec,
  rolesFromPlayerDetails,
  specBreakdown,
  specCountsFromPlayerDetails,
  specPullsOf,
  specsFromPlayerDetails,
} from './recruit-analyze.mjs';
import { MIN_SPEC_PULLS } from './recruit-score.mjs';
import { fetchRaiderIoGuilds } from './recruit-clients.mjs';
import { writeJsonSafe } from './safe-json.mjs';

export const DEFAULT_SETTINGS = {
  raidSlug: 'the-venomous-abyss',
  zoneName: 'The Venomous Abyss',
  region: 'us',
  minRank: 200,
  maxRank: 600,
  difficulty: 5, // Mythic
  bosses: DEFAULT_BOSSES.map((boss) => ({
    ...boss,
    rioSlug: boss.name === 'The Coiled Altar' ? 'the-coiled-altar' : 'ulatek',
  })),
  // Who to rank. A group is either a role (every DPS spec) or a class with
  // optional specs, e.g. { label: 'Arms Warrior', className: 'Warrior', specs: ['Arms'] }.
  specGroups: [
    { label: 'DPS', role: 'dps' },
    { label: 'Tanks', role: 'tank' },
  ],
  // Your own guild, crawled the same way for comparison. Found by name in
  // Raider.IO's rankings; set the realm only if the name is ambiguous.
  homeGuild: { name: '', realm: '' },
  deathCutoff: 2,
  minPulls: 15,
  parseKind: 'median',
  weights: { parse: 50, deaths: 30, mechanics: 20 },
  maxReportsPerGuild: 60,
  // Hour of the day (server's local time) for the automatic daily crawl.
  // Set to -1 to only crawl when started from the page.
  autoCrawlHour: 5,
};

const norm = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const DAY = 24 * 60 * 60 * 1000;

export const createRecruitCrawler = ({
  storage,
  wcl,
  rioBaseUrl,
  homeGuildName = '',
  log: baseLog = console.log,
}) => {
  const dir = path.join(storage, 'recruit');
  const reportsDir = path.join(dir, 'reports');
  const file = (name) => path.join(dir, name);

  const status = {
    running: false,
    phase: 'idle',
    startedAt: null,
    finishedAt: null,
    guildIndex: 0,
    guildCount: 0,
    currentGuild: null,
    error: null,
    // True between Stop and the old crawl really ending (it finishes its
    // in-flight request first). A new crawl can't start until then.
    stopping: false,
    log: [],
  };

  // The crawl in progress, or still winding down after Stop: { token,
  // stopRequested, promise }. Only one at a time. Each run checks "am I still
  // the current run and not stopped" instead of the shared status flag, and
  // only the current run writes status fields or results.
  let current = null;
  let generation = 0;

  const log = (message) => {
    const line = `${new Date().toISOString().slice(11, 19)} ${message}`;
    status.log.push(line);
    if (status.log.length > 300) status.log.splice(0, status.log.length - 300);
    baseLog(`[recruit] ${message}`);
  };

  const readJson = async (name, fallback) => {
    try {
      return JSON.parse(await fs.readFile(name, 'utf8'));
    } catch {
      return fallback;
    }
  };
  const writeJson = async (name, value) => {
    await writeJsonSafe(name, value);
  };

  // The first version ranked only Arms Warriors and Warlocks; settings saved
  // with exactly that list move to the new all-DPS default.
  const OLD_DEFAULT_GROUPS = JSON.stringify([
    { label: 'Arms Warrior', className: 'Warrior', specs: ['Arms'] },
    { label: 'Warlock', className: 'Warlock', specs: [] },
  ]);
  const getSettings = async () => {
    const saved = await readJson(file('settings.json'), {});
    // ...and the DPS-only list from 1.9.4 gains the Tanks tab.
    if (
      JSON.stringify(saved.specGroups) === OLD_DEFAULT_GROUPS ||
      JSON.stringify(saved.specGroups) === JSON.stringify([{ label: 'DPS', role: 'dps' }])
    ) {
      delete saved.specGroups;
    }
    return { ...DEFAULT_SETTINGS, ...saved };
  };
  const saveSettings = async (patch) => {
    const next = { ...(await getSettings()), ...patch };
    await writeJson(file('settings.json'), next);
    return next;
  };

  // ---- Warcraft Logs lookups ------------------------------------------------

  const resolveEncounters = async (settings) => {
    const data = await wcl.query('query { worldData { zones { id name encounters { id name } } } }');
    const zones = data.worldData?.zones || [];
    const zone = zones
      .filter((z) => norm(z.name) === norm(settings.zoneName))
      .sort((a, b) => b.id - a.id)[0];
    if (!zone) throw new Error(`Warcraft Logs has no zone called "${settings.zoneName}".`);
    const encounters = {};
    settings.bosses.forEach((boss) => {
      const match = (zone.encounters || []).find((e) => norm(e.name) === norm(boss.name));
      if (!match) throw new Error(`"${boss.name}" isn't an encounter in ${zone.name}.`);
      encounters[boss.name] = match.id;
    });
    return { zoneId: zone.id, encounters };
  };

  // Warcraft Logs wants the region in capitals ("US") and its own realm
  // slug, which doesn't always match Raider.IO's. Try the likely spellings,
  // then use the guild's ID for everything after.
  const resolveGuild = async (guild) => {
    const region = String(guild.region || '').toUpperCase();
    const slugs = [...new Set([guild.realmSlug, serverSlug(guild.realm), serverSlug(guild.realmSlug)].filter(Boolean))];
    for (const slug of slugs) {
      let data = {};
      try {
        // eslint-disable-next-line no-await-in-loop
        data = await wcl.query(
          `query($name: String!, $slug: String!, $region: String!) {
            guildData { guild(name: $name, serverSlug: $slug, serverRegion: $region) { id name } } }`,
          { name: guild.name, slug, region },
          { quiet: true },
        );
      } catch (error) {
        // "No guild exists..." comes back as an error: try the next spelling.
        if (error.message === 'Stopped') throw error;
      }
      const found = data.guildData?.guild;
      if (found?.id) return found.id;
    }
    return null;
  };

  const listReports = async (guildId, zoneId, endTime, settings) => {
    const reports = [];
    for (let page = 1; page <= 10 && reports.length < settings.maxReportsPerGuild; page += 1) {
      // eslint-disable-next-line no-await-in-loop
      const data = await wcl.query(
        `query($guild: Int!, $zone: Int, $page: Int!, $end: Float) {
          reportData { reports(guildID: $guild, zoneID: $zone, limit: 25, page: $page, endTime: $end) {
            has_more_pages data { code startTime endTime zone { id name } } } } }`,
        { guild: guildId, zone: zoneId ?? null, page, end: endTime ?? null },
      );
      const result = data.reportData?.reports;
      (result?.data || []).forEach((r) => reports.push(r));
      if (!result?.has_more_pages) break;
    }
    return reports.slice(0, settings.maxReportsPerGuild);
  };

  // Reports to scan for a guild. Normally: this raid's zone, up to the last
  // first kill. If that finds nothing, fall back to their reports without
  // the zone filter (the fights check below still keeps only these bosses)
  // and log what we saw, so a filter mismatch can't silently hide a guild.
  const findReports = async (guild, guildId, zoneId, endTime, settings) => {
    const filtered = await listReports(guildId, zoneId, endTime, settings);
    if (filtered.length) return filtered;

    const anyZone = await listReports(guildId, null, endTime, settings);
    const recent = anyZone.length ? anyZone : await listReports(guildId, null, null, settings);
    const zones = {};
    recent.forEach((r) => {
      const name = r.zone?.name || 'no zone';
      zones[`${name}${r.zone?.id ? ` #${r.zone.id}` : ''}`] = (zones[`${name}${r.zone?.id ? ` #${r.zone.id}` : ''}`] || 0) + 1;
    });
    const summary = Object.entries(zones).map(([z, n]) => `${z} ×${n}`).join(', ') || 'none';
    // Only reports that could hold these bosses: this zone, or no zone set.
    // A guild whose logs are all older raids or Mythic+ isn't worth scanning.
    const usable = recent.filter((r) => !r.zone?.id || r.zone.id === zoneId);
    log(
      `${guild.name}: no reports in zone #${zoneId}${endTime ? ` before ${new Date(endTime).toISOString().slice(0, 10)}` : ''}; ` +
        `${anyZone.length ? `${anyZone.length} in any zone before that date` : `${recent.length} recent in any zone`} (${summary})` +
        `${usable.length ? `; scanning ${usable.length} that could hold these bosses.` : '; none from this raid, skipping (not logged publicly).'}`,
    );
    return usable;
  };

  // All boss fights at this difficulty in one report (cached; reports older
  // than a day are final). Every encounterID > 0 fight is stored so adding a
  // boss to settings later still finds its pulls in previously cached reports.
  const reportFights = async (report, settings) => {
    const cachePath = path.join(reportsDir, `${report.code}.json`);
    const cached = await readJson(cachePath, null);
    if (
      cached?.fights &&
      cached.final &&
      cached.allFights === true &&
      cached.difficulty === settings.difficulty
    ) {
      return cached;
    }

    const data = await wcl.query(
      `query($code: String!, $diff: Int!) { reportData { report(code: $code) {
        startTime fights(difficulty: $diff) { id encounterID startTime endTime kill wipeCalledTime friendlyPlayers } } } }`,
      { code: report.code, diff: settings.difficulty },
    );
    const r = data.reportData?.report;
    const entry = {
      code: report.code,
      startTime: r?.startTime ?? report.startTime,
      endTime: report.endTime,
      difficulty: settings.difficulty,
      allFights: true,
      final: Date.now() - report.endTime > DAY,
      fights: (r?.fights || []).filter((f) => f.encounterID > 0),
      analyses: cached?.analyses || {},
    };
    await writeJson(cachePath, entry);
    return entry;
  };

  const allEvents = async (code, field, args) => {
    const out = [];
    let start = null;
    for (let page = 0; page < 20; page += 1) {
      // eslint-disable-next-line no-await-in-loop
      const data = await wcl.query(
        `query($code: String!, $fights: [Int]!, $start: Float, $filter: String) { reportData { report(code: $code) {
          events(${args}, fightIDs: $fights, startTime: $start, filterExpression: $filter, limit: 10000) { data nextPageTimestamp } } } }`,
        { code, fights: field.fights, start, filter: field.filter || null },
      );
      const events = data.reportData?.report?.events;
      (events?.data || []).forEach((e) => out.push(e));
      if (!events?.nextPageTimestamp) break;
      start = events.nextPageTimestamp;
    }
    return out;
  };

  const debuffFilter = (boss) => {
    const names = boss.mechanics
      .filter((m) => m.kind === 'debuff')
      .flatMap((m) => m.abilities)
      .map((n) => JSON.stringify(n));
    return names.length ? `type = "applydebuff" and ability.name in (${names.join(', ')})` : null;
  };

  const analyzeReport = async (entry, boss, fightIds, encounterId, settings) => {
    const fightKey = crypto
      .createHash('sha1')
      .update(`${[...fightIds].sort().join(',')}|${JSON.stringify(boss)}|${settings.deathCutoff}`)
      .digest('hex');
    const cached = entry.analyses?.[boss.name];
    if (cached && cached.fightKey === fightKey) return cached.part;

    const fights = [...fightIds];
    const data = await wcl.query(
      `query($code: String!, $fights: [Int]!, $enc: Int!) { reportData { report(code: $code) {
        masterData { abilities { gameID name } actors(type: "Player") { id name server subType } }
        playerDetails(fightIDs: $fights, encounterID: $enc)
        deaths: events(dataType: Deaths, fightIDs: $fights, hostilityType: Friendlies, limit: 10000) { data nextPageTimestamp }
      } } }`,
      { code: entry.code, fights, enc: encounterId },
    );
    const report = data.reportData?.report || {};
    let deaths = report.deaths?.data || [];
    if (report.deaths?.nextPageTimestamp) {
      deaths = await allEvents(entry.code, { fights }, 'dataType: Deaths, hostilityType: Friendlies');
    }
    const hasDebuffs = boss.mechanics.some((m) => m.kind === 'debuff');
    const hasInterrupts = boss.mechanics.some((m) => m.kind === 'interrupt');
    const debuffs = hasDebuffs
      ? await allEvents(entry.code, { fights, filter: debuffFilter(boss) }, 'dataType: Debuffs, hostilityType: Friendlies')
      : [];
    const interrupts = hasInterrupts
      ? await allEvents(entry.code, { fights }, 'dataType: Interrupts')
      : [];

    const part = analyzeBossReport({
      boss,
      fights: entry.fights.filter((f) => fightIds.has(f.id)),
      actors: report.masterData?.actors || [],
      abilities: report.masterData?.abilities || [],
      specs: specsFromPlayerDetails(report.playerDetails),
      specCounts: specCountsFromPlayerDetails(report.playerDetails),
      roles: rolesFromPlayerDetails(report.playerDetails),
      deaths,
      debuffs,
      interrupts,
      deathCutoff: settings.deathCutoff,
    });

    entry.analyses = { ...(entry.analyses || {}), [boss.name]: { fightKey, part } };
    await writeJson(path.join(reportsDir, `${entry.code}.json`), entry);
    return part;
  };

  // ---- Parses ---------------------------------------------------------------------

  const fetchParses = async (candidates, encounters, settings, live) => {
    const cache = await readJson(file('parses.json'), {});
    const stale = candidates.filter((c) => {
      const hit = cache[c.parseKey];
      return !hit || Date.now() - hit.at > 3 * DAY;
    });
    log(`Looking up parses for ${stale.length} raiders (${candidates.length - stale.length} cached).`);

    const bossEntries = Object.entries(encounters);
    for (let i = 0; i < stale.length; i += 6) {
      if (!live()) break;
      const batch = stale.slice(i, i + 6);
      const fields = batch
        .map(
          (c, n) => `c${n}: character(name: ${JSON.stringify(c.name)}, serverSlug: ${JSON.stringify(serverSlug(c.server))}, serverRegion: ${JSON.stringify(settings.region.toUpperCase())}) {
            ${bossEntries.map(([, id], b) => `e${b}: encounterRankings(encounterID: ${id}, difficulty: ${settings.difficulty}, metric: dps)`).join('\n')}
          }`,
        )
        .join('\n');
      try {
        // eslint-disable-next-line no-await-in-loop
        const data = await wcl.query(`query { characterData { ${fields} } }`);
        batch.forEach((c, n) => {
          const character = data.characterData?.[`c${n}`];
          const byBoss = {};
          bossEntries.forEach(([bossName], b) => {
            byBoss[bossName] = character?.[`e${b}`] || null;
          });
          cache[c.parseKey] = { at: Date.now(), byBoss };
        });
      } catch (error) {
        log(`Parse lookup failed for ${batch.map((c) => c.name).join(', ')}: ${error.message}`);
      }
      // eslint-disable-next-line no-await-in-loop
      if (i % 60 === 0) await writeJson(file('parses.json'), cache);
    }
    await writeJson(file('parses.json'), cache);
    return cache;
  };

  // ---- The crawl ------------------------------------------------------------------

  // Pulls that put a player in a group: a role, or a class with optional
  // specs. `main` looks at what they mostly played on this boss; otherwise
  // any spec with enough pulls counts.
  const groupPulls = (player, group, main) => {
    if (group.role) return main && mainRole(player) === group.role ? player.pulls : 0;
    if (norm(player.className) !== norm(group.className)) return 0;
    const wanted = (spec) => !group.specs?.length || group.specs.some((s) => norm(s) === norm(spec));
    if (main) return wanted(player.spec) ? player.pulls : 0;
    return Object.entries(specPullsOf(player))
      .filter(([spec, n]) => n >= MIN_SPEC_PULLS && wanted(spec))
      .reduce((sum, [, n]) => sum + n, 0);
  };

  /** The group a player is listed in, judged over all their bosses, or null. */
  const pickGroup = (tally, settings) => {
    if (tally.candidate.home) return { label: tally.candidate.guild.name };
    for (const main of [true, false]) {
      const best = settings.specGroups
        .map((group) => ({ group, pulls: tally.players.reduce((n, p) => n + groupPulls(p, group, main), 0) }))
        .sort((x, y) => y.pulls - x.pulls)[0];
      if (best?.pulls > 0) return best.group;
    }
    return null;
  };

  // One player, one card: their main spec in the role they're listed for over
  // every boss, and each boss broken down by spec.
  const finishCandidate = (tally, rankingsByBoss) => {
    const most = (counts) => Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
    const { candidate, group } = tally;
    candidate.group = group.label;
    candidate.role = group.role || most(tally.roles);
    const inRole = Object.fromEntries(
      Object.entries(tally.specs).filter(([spec]) => roleForSpec(candidate.className, spec) === candidate.role),
    );
    candidate.spec = most(inRole) || most(tally.specs);
    Object.entries(candidate.bosses).forEach(([bossName, b]) => {
      const rankings = rankingsByBoss?.[bossName];
      b.specs = specBreakdown(tally.bossSpecs[bossName], rankings, candidate.className, candidate.role);
      // Every spec they play in this role counts: parses are percentiles
      // within the spec, so they can be combined.
      const percents = b.specs.flatMap((s) => s.percents);
      const ranksNameSpecs = (rankings?.ranks || []).some((r) => r?.spec);
      b.parse = percents.length || ranksNameSpecs
        ? parseSummary({ ranks: percents.map((rankPercent) => ({ rankPercent })) })
        : parseSummary(rankings);
    });
    return candidate;
  };

  const STILL_STOPPING = 'Still stopping the last crawl, try again in a moment';

  const run = async ({ guildLimit = 0 } = {}) => {
    if (status.running) return false;
    // Stop returns at once, but the old crawl is still waiting on a request.
    // Refuse (rather than queue behind it) so the page answers right away and
    // the old crawl can never share files or status with the new one.
    if (current) throw new Error(STILL_STOPPING);
    if (!wcl.configured) throw new Error('Warcraft Logs API credentials are not set on the server.');
    generation += 1;
    const token = generation;
    const me = { token, stopRequested: false, promise: null };
    current = me;
    const live = () => current === me && !me.stopRequested;
    Object.assign(status, {
      running: true,
      stopping: false,
      phase: 'starting',
      startedAt: Date.now(),
      finishedAt: null,
      error: null,
      guildIndex: 0,
      guildCount: 0,
      currentGuild: null,
    });
    wcl.resume();
    me.promise = execute(me, live, guildLimit);
    return me.promise;
  };

  const execute = async (me, live, guildLimit) => {
    try {
      const settings = await getSettings();
      log(`Crawl started${guildLimit ? ` (test: first ${guildLimit} guild${guildLimit === 1 ? '' : 's'})` : ''}.`);

      status.phase = 'encounters';
      const { zoneId, encounters } = await resolveEncounters(settings);
      log(`Zone ${zoneId}; bosses ${Object.entries(encounters).map(([n, id]) => `${n} (${id})`).join(', ')}.`);

      status.phase = 'guilds';
      const isStopped = () => !live();
      let guilds = await fetchRaiderIoGuilds({
        raid: settings.raidSlug,
        region: settings.region,
        minRank: settings.minRank,
        maxRank: settings.maxRank,
        baseUrl: rioBaseUrl,
        log,
        isStopped,
      });
      log(`Raider.IO: ${guilds.length} ${settings.region.toUpperCase()} guilds ranked ${settings.minRank}-${settings.maxRank} world.`);

      // Your own guild, for comparison: look for it above the range first.
      const homeName = settings.homeGuild?.name || homeGuildName;
      const homeRealm = settings.homeGuild?.realm || '';
      let home = null;
      if (homeName) {
        const above = settings.minRank > 1
          ? await fetchRaiderIoGuilds({
              raid: settings.raidSlug,
              region: settings.region,
              minRank: 1,
              maxRank: settings.minRank - 1,
              baseUrl: rioBaseUrl,
              log,
              isStopped,
            })
          : [];
        home = [...above, ...guilds].find(
          (g) => norm(g.name) === norm(homeName) && (!homeRealm || norm(g.realm) === norm(homeRealm)),
        );
        if (!home && homeRealm) {
          home = {
            name: homeName,
            realm: homeRealm,
            realmSlug: serverSlug(homeRealm),
            region: settings.region,
            worldRank: null,
            regionRank: null,
            kills: {},
            pulled: {},
          };
        }
        if (home) {
          guilds = guilds.filter((g) => g !== home);
          log(`Your guild: ${home.name} (${home.realm})${home.worldRank ? `, #${home.worldRank} world` : ''}.`);
        } else {
          log(`Your guild "${homeName}" isn't in Raider.IO's ${settings.region.toUpperCase()} rankings up to #${settings.maxRank}. Set its realm in Settings to include it.`);
        }
      }
      // A test crawl keeps trying guilds until one has public logs on these
      // bosses (up to 10 tries), instead of stopping at the first.
      if (guildLimit) guilds = guilds.slice(0, guildLimit + 9);
      if (home) guilds = [{ ...home, home: true }, ...guilds];
      status.guildCount = guilds.length;
      let guildsWithPulls = 0;

      const guildResults = [];
      const players = new Map(); // guild|playerKey -> { candidate, tallies } (finishCandidate)
      const wantedEncounters = new Set(Object.values(encounters));

      for (const guild of guilds) {
        if (!live()) throw new Error('Stopped');
        if (guildLimit && !guild.home && guildsWithPulls >= guildLimit) break;
        status.guildIndex += 1;
        status.currentGuild = `${guild.name} (${guild.worldRank})`;
        status.phase = 'reports';
        try {
          // Skip farm: only reports up to the last of the first kills.
          const kills = settings.bosses.map((b) => guild.kills[b.rioSlug]?.firstDefeated).filter(Boolean);
          const allKilled = kills.length === settings.bosses.length;
          const endTime = allKilled
            ? Math.max(...kills.map((d) => Date.parse(d))) + 2 * DAY
            : null;

          // eslint-disable-next-line no-await-in-loop
          const guildId = await resolveGuild(guild);
          if (!guildId) {
            log(`${guild.name} (${guild.realm}): not found on Warcraft Logs, skipped.`);
            guildResults.push({ name: guild.name, realm: guild.realm, worldRank: guild.worldRank, error: 'Not found on Warcraft Logs' });
            continue;
          }
          // eslint-disable-next-line no-await-in-loop
          const reports = await findReports(guild, guildId, zoneId, endTime, settings);
          const entries = [];
          let sawBoss = false;
          let emptyRun = 0;
          for (const report of reports) {
            if (!live()) throw new Error('Stopped');
            // eslint-disable-next-line no-await-in-loop
            const entry = await reportFights(report, settings);
            entries.push(entry);
            if (entry.fights.some((f) => wantedEncounters.has(f.encounterID))) {
              sawBoss = true;
              emptyRun = 0;
            } else if (sawBoss && (emptyRun += 1) >= 6) {
              break; // Past the start of progression on these bosses.
            }
          }

          status.phase = 'pulls';
          const summary = {
            name: guild.name,
            realm: guild.realm,
            worldRank: guild.worldRank,
            regionRank: guild.regionRank,
            profileUrl: guild.profileUrl,
            home: Boolean(guild.home),
            reports: entries.length,
            bosses: {},
          };

          for (const boss of settings.bosses) {
            const encounterId = encounters[boss.name];
            const withBoss = entries
              .map((e) => ({
                code: e.code,
                reportStart: e.startTime,
                entry: e,
                fights: e.fights.filter((f) => f.encounterID === encounterId),
              }))
              .filter((e) => e.fights.length);
            const { selected, firstKill } = progressionFights(withBoss);
            let totals = null;
            for (const item of withBoss) {
              const ids = selected.get(item.code);
              if (!ids) continue;
              // eslint-disable-next-line no-await-in-loop
              const part = await analyzeReport(item.entry, boss, ids, encounterId, settings);
              totals = mergeBossTotals(totals, part);
            }
            if (!totals) continue;
            const averages = raidAverages(totals, boss);
            summary.bosses[boss.name] = {
              pulls: totals.pulls,
              firstKill,
              reports: [...selected.keys()],
            };

            Object.values(totals.players).forEach((p) => {
              // Everyone, for now: who is listed, and where, depends on what
              // they played over all the bosses (pickGroup).
              const id = `${guild.name}|${p.key}`;
              const tally = players.get(id) || {
                players: [],
                roles: {},
                specs: {},
                bossSpecs: {},
                candidate: {
                  key: id,
                  parseKey: p.key,
                  name: p.name,
                  server: p.server,
                  className: p.className,
                  spec: '',
                  role: '',
                  group: '',
                  home: Boolean(guild.home),
                  guild: {
                    name: guild.name,
                    realm: guild.realm,
                    worldRank: guild.worldRank,
                    regionRank: guild.regionRank,
                    profileUrl: guild.profileUrl,
                  },
                  bosses: {},
                },
              };
              const { candidate } = tally;
              const add = (counts, name, n) => { if (name) counts[name] = (counts[name] || 0) + n; };
              const specPulls = specPullsOf(p);
              tally.players.push(p);
              add(tally.roles, mainRole(p), p.pulls);
              Object.entries(specPulls).forEach(([spec, n]) => add(tally.specs, spec, n));
              tally.bossSpecs[boss.name] = specPulls;
              candidate.bosses[boss.name] = {
                pulls: p.pulls,
                kills: p.kills,
                earlyDeaths: p.earlyDeaths,
                excusedDeaths: p.excusedDeaths,
                lateDeaths: p.lateDeaths,
                deathCauses: p.deathCauses,
                reports: [...selected.keys()].slice(0, 6),
                mechanics: Object.fromEntries(
                  boss.mechanics.map((m) => [
                    m.id,
                    {
                      ...(p.mechanics[m.id] || { count: 0, pulls: 0, pullsDone: 0 }),
                      raidAvg: averages[m.id],
                      label: m.label,
                      assignedShare: m.assignedShare || null,
                    },
                  ]),
                ),
              };
              players.set(id, tally);
            });
          }
          guildResults.push(summary);
          if (!guild.home && Object.keys(summary.bosses).length) guildsWithPulls += 1;
          log(`${guild.name}: ${entries.length} reports, ${Object.entries(summary.bosses).map(([b, s]) => `${s.pulls} ${b} pulls`).join(', ') || 'no pulls on these bosses (private logs?)'}.`);
        } catch (error) {
          if (error.message === 'Stopped') throw error;
          log(`${guild.name}: skipped (${error.message}).`);
          guildResults.push({ name: guild.name, realm: guild.realm, worldRank: guild.worldRank, error: error.message });
        }
      }

      status.phase = 'parses';
      status.currentGuild = null;
      const listed = [...players.values()].filter((t) => {
        t.group = pickGroup(t, settings);
        return t.group;
      });
      const candidates = listed.map((t) => t.candidate);
      const parses = await fetchParses(candidates, encounters, settings, live);
      if (!live()) throw new Error('Stopped');
      listed.forEach((t) => finishCandidate(t, parses[t.candidate.parseKey]?.byBoss));

      await writeJson(file('results.json'), {
        generatedAt: Date.now(),
        test: Boolean(guildLimit),
        settings,
        zoneId,
        encounters,
        guilds: guildResults,
        home: home ? { name: home.name, realm: home.realm, worldRank: home.worldRank, regionRank: home.regionRank } : null,
        candidates,
        points: { ...wcl.usage },
      });
      status.phase = 'done';
      log(`Done: ${candidates.length} candidates from ${guildResults.length} guilds; ${Math.round(wcl.usage.spentByUs)} points used, ${wcl.usage.queries} queries.`);
      return true;
    } catch (error) {
      if (current === me) {
        status.error = error.message;
        status.phase = error.message === 'Stopped' ? 'stopped' : 'failed';
      }
      log(`Crawl ${error.message === 'Stopped' ? 'stopped' : 'failed'}: ${error.message}`);
      return false;
    } finally {
      if (current === me) {
        status.finishedAt = Date.now();
        await writeJson(file('last-run.json'), {
          startedAt: status.startedAt,
          finishedAt: status.finishedAt,
          phase: status.phase,
          error: status.error,
        }).catch(() => {});
        // Free the slot only after the files are written, in one step.
        status.running = false;
        status.stopping = false;
        current = null;
      }
    }
  };

  const stop = () => {
    if (!status.running || !current) return;
    log('Stopping...');
    current.stopRequested = true;
    status.running = false;
    status.stopping = true;
    wcl.stop();
  };

  return {
    run,
    stop,
    status,
    getSettings,
    saveSettings,
    results: () => readJson(file('results.json'), null),
    lastRun: () => readJson(file('last-run.json'), null),
  };
};
