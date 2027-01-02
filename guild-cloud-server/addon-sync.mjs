// [RoomFortyRecorder] Addon sync (wave 6): the one read the Toolkit makes to
// write the in-game addon's RoomForty_Data/Data.lua, and the hint that tells
// connected Toolkits to read it again.
//
// Contract: docs/AddonSync.md.
//
//   GET /api/guild/:guild/addon/bundle   (member; each part is gated below)
//   GET /api/guild/:guild/addon/personal (member; the caller's own personal layer)
//   PUT /api/guild/:guild/addon/personal (member; merge newest-bucket-wins)
//
// The bundle is built per caller: every part needs the capability that guards
// the same data elsewhere (plans, aura sounds and pace: planView, roster:
// rosterView, loot: lootView). Loot is filtered here, on the server: lootEdit
// gets the whole team, lootView only the caller's own characters. A raider's Data.lua must
// never hold a teammate's sims, wishlist or ledger. The one guild-wide part
// is `loot.setup`: the answer buttons and the council's character keys.
//
// SSE: `addonBundle` `{ reason, reasons }` (ids-free) after plan, aura sound,
// roster and loot changes. Plan, aura sound, roster, loot-settings and loot
// council changes go to everyone; one person's wishlist, sims or ledger rows go
// to that person and lootEdit.

import crypto from 'node:crypto';
import { AURA_TYPE, auraBundle, isAuraDocId } from './aura-rules.mjs';
import { isTokenItem } from './journal.mjs';
import { mapLimit } from './permissions.mjs';
import { PLAN_TYPE, parsePlanId, weekOf } from './plans.mjs';
import { OVER_CAP_MESSAGE } from './personal.mjs';
import { WISHLIST_TYPE, LOOT_TYPE, SETTINGS_ID, lootAnswers, settingsWithDefaults } from './loot.mjs';

export const SCHEMA_VERSION = 1;
/** Boss casts shipped per timeline (a saved timeline keeps up to 5000). */
export const MAX_BUNDLE_CASTS = 2000;
/** Ticks shipped per timeline; casts past that keep their end without ticks. */
export const MAX_BUNDLE_TICKS = 1500;
/** Server-side coalescing of `addonBundle` hints. */
export const HINT_DEBOUNCE_MS = 1000;
/** How long one loot council list serves every bundle. */
export const COUNCIL_TTL_MS = 30000;
/** A bundle never waits longer than this for Discord to answer about the council. */
const COUNCIL_LOOKUP_MS = 8000;

const WEEK = 7 * 86400000;
/** A PUT /addon/personal body: the 512 KB cap plus room for the envelope and escaping. */
const PERSONAL_BODY_LIMIT = 1024 * 1024;
const RAID_CONTENTS = ['raid-myth', 'raid-heroic'];
const ROSTER_TYPE = 'roster';
const TEAM_ID = 'team';
const PULL_ID = /^[A-Za-z0-9_-]{1,64}$/;

const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const own = (v, k) => (isPlain(v) && Object.hasOwn(v, k) ? v[k] : undefined);
const entries = (v) => (isPlain(v) ? Object.entries(v) : []);

const asciiLower = (s) => s.replace(/[A-Z]/g, (c) => c.toLowerCase());

/**
 * The key the addon matches characters on: ASCII-lower-case name, `-`, realm
 * ASCII-lower-cased with spaces, apostrophes and hyphens removed. In Lua:
 * `strlower(name) .. '-' .. strlower(GetNormalizedRealmName()):gsub("[%s'%-]", '')`.
 * Lua 5.1 `strlower` is ASCII-only (leaves accented capitals like `Å` intact),
 * so the server must lowercase `[A-Z]` only to stay byte-identical.
 * (Stricter than members.characterKey, which keeps hyphens: Blizzard's
 * normalized realm drops them.)
 */
export const addonKey = (name, realm) => {
  const n = asciiLower(String(name ?? '').trim());
  const r = asciiLower(String(realm ?? '')).replace(/[\s'’`-]/g, '');
  return r ? `${n}-${r}` : n;
};

/**
 * A plan's revision: newer edits always compare higher. `updatedAt` (ms) is
 * the main part; the doc version's last three digits break ties inside one
 * millisecond. Stays below 2^53 (and exact as a Lua double) until year 2255.
 */
export const planRevOf = (doc) => {
  const at = Number.isFinite(doc?.updatedAt) ? Math.trunc(doc.updatedAt) : 0;
  const version = Number.isInteger(doc?.version) ? doc.version : 0;
  return at * 1000 + (version % 1000);
};

/** A plan doc as the addon reads it. */
const planOf = (id, doc) => {
  const parsed = parsePlanId(id);
  const data = isPlain(doc?.data) ? doc.data : {};
  const rows = {};
  for (const [rowId, row] of entries(data.rows)) {
    if (!isPlain(row) || typeof row.name !== 'string') continue;
    rows[rowId] = {
      name: row.name,
      realm: typeof row.realm === 'string' ? row.realm : '',
      key: addonKey(row.name, row.realm),
      class: typeof row.class === 'string' ? row.class : '',
      spec: typeof row.spec === 'string' ? row.spec : '',
      order: Number.isFinite(row.order) ? row.order : 0,
      inactive: row.inactive === true,
    };
  }
  const cds = {};
  for (const [cdId, cd] of entries(data.cds)) {
    // A cooldown on a raider who isn't on the plan can't be shown to anyone.
    if (isPlain(cd) && typeof cd.row === 'string' && Object.hasOwn(rows, cd.row)) cds[cdId] = { ...cd };
  }
  const notes = {};
  for (const [noteId, note] of entries(data.notes)) if (isPlain(note)) notes[noteId] = { ...note };
  const abilities = {};
  for (const [spellId, a] of entries(data.abilities)) if (isPlain(a)) abilities[spellId] = { ...a };
  const pullId = own(data.timeline, 'pullId');
  return {
    planId: id,
    encounterId: parsed.encounterId,
    difficultyId: parsed.difficultyId,
    week: parsed.week,
    planRev: planRevOf(doc),
    version: Number.isInteger(doc?.version) ? doc.version : 0,
    updatedAt: Number.isFinite(doc?.updatedAt) ? doc.updatedAt : null,
    timelinePullId: typeof pullId === 'string' && PULL_ID.test(pullId) ? pullId : null,
    rows,
    cds,
    notes,
    abilities,
  };
};

/** A saved boss timeline cut down for Data.lua; the plan's abilities hide casts. */
const timelineOf = (found, plan) => {
  const t = found.timeline;
  const hidden = new Set(
    entries(plan?.abilities)
      .filter(([, a]) => a?.hidden === true)
      .map(([spellId]) => Number(spellId)),
  );
  const casts = [];
  let truncated = false;
  let ticksLeft = MAX_BUNDLE_TICKS;
  for (const c of Array.isArray(t.casts) ? t.casts : []) {
    if (!isPlain(c) || !Number.isFinite(c.t) || !Number.isInteger(c.spellId) || hidden.has(c.spellId)) continue;
    // Only a visible cast past the cap counts as cut off.
    if (casts.length >= MAX_BUNDLE_CASTS) {
      truncated = true;
      break;
    }
    // [time s, spell id, 1 for a cast start, { e, ticks } when it lasts]
    if (c.kind === 'begin') casts.push([c.t, c.spellId, 1]);
    else if (Number.isFinite(c.e) && c.e > c.t) {
      const ticks = Array.isArray(c.ticks) ? c.ticks.filter(Number.isFinite) : [];
      const fits = ticks.length > 0 && ticks.length <= ticksLeft;
      if (fits) ticksLeft -= ticks.length;
      // 0, not null: a nil in the middle of a Lua table is best avoided.
      casts.push([c.t, c.spellId, 0, fits ? { e: c.e, ticks } : { e: c.e }]);
    } else casts.push([c.t, c.spellId]);
  }
  const abilities = {};
  for (const [spellId, a] of entries(t.abilities)) {
    if (!isPlain(a) || hidden.has(Number(spellId))) continue;
    const kind = own(own(plan?.abilities, spellId), 'kind');
    abilities[spellId] = {
      name: String(a.name ?? ''),
      npcId: Number.isInteger(a.npcId) ? a.npcId : 0,
      count: Number.isInteger(a.count) ? a.count : 0,
      ...(typeof kind === 'string' ? { kind } : {}),
    };
  }
  return {
    encounterId: plan.encounterId,
    difficultyId: plan.difficultyId,
    pullId: found.pullId,
    duration: Number.isFinite(t.duration) ? t.duration : 0,
    phases: (Array.isArray(t.phases) ? t.phases : [])
      .filter((p) => isPlain(p) && Number.isInteger(p.n) && Number.isFinite(p.t))
      .map((p) => ({ n: p.n, t: p.t, label: String(p.label ?? `Phase ${p.n}`) })),
    abilities,
    casts,
    truncated,
  };
};

/**
 * @param {object} options
 * @param {ReturnType<import('./collab.mjs').createCollab>} options.collab
 * @param {object} [options.loot] createLoot(): table, sims.simsOf, ledger.rowsOf, context.playerOf
 * @param {object} [options.bossTimelines] createBossTimelines(): savedFor
 * @param {ReturnType<import('./timer-lengths.mjs').createTimerLengths>} [options.timerLengths] bundlePart
 * @param {ReturnType<import('./pace.mjs').createPace>} [options.pace] bundlePart
 * @param {object} [options.hub] the live hub: connections, sendTo, broadcast
 * @param {ReturnType<import('./personal.mjs').createPersonal>} [options.personal] per-user personal layer store
 * @param {(discordId: string, key: string) => Promise<boolean>} [options.canUser]
 * @param {(discordId: string, key: string) => Promise<boolean | null>} [options.checkUser]
 *   like canUser, null when Discord can't say (permissions.checkUser)
 * @param {(discordIds: string[]) => Promise<void>} [options.warmMemberRoles]
 * @param {() => number} [options.now]
 * @param {number} [options.debounceMs]
 * @param {(line: string) => void} [options.log]
 */
export const createAddonSync = ({
  collab,
  loot = null,
  bossTimelines = null,
  hub = null,
  personal = null,
  timerLengths = null,
  pace = null,
  canUser = async () => false,
  checkUser = canUser,
  warmMemberRoles = async () => {},
  councilLookupMs = COUNCIL_LOOKUP_MS,
  now = Date.now,
  debounceMs = HINT_DEBOUNCE_MS,
  log = (line) => console.log(line),
} = {}) => {
  // Strict reads: a file that can't be read must fail the bundle (the Toolkit
  // then keeps its Data.lua), not empty it.
  const STRICT = { strict: true };
  const team = async () => (await collab?.peek?.(ROSTER_TYPE, TEAM_ID, STRICT))?.data ?? {};

  // ---- Parts --------------------------------------------------------------------

  const plansPart = async () => {
    const at = now();
    const weeks = new Set([weekOf(at), weekOf(at + WEEK)]);
    const ids = [];
    for (const id of (await collab.listIds(PLAN_TYPE)) ?? []) {
      const parsed = parsePlanId(id);
      if (parsed && weeks.has(parsed.week)) ids.push(id);
    }
    ids.sort();
    const docs = await Promise.all(ids.map((id) => collab.peek(PLAN_TYPE, id, STRICT)));
    const plans = [];
    docs.forEach((doc, i) => {
      if (doc) plans.push(planOf(ids[i], doc));
    });
    return plans;
  };

  /** The guild's aura sounds (aura-rules.mjs). */
  const auraPart = async () => {
    const ids = ((await collab.listIds(AURA_TYPE)) ?? []).filter(isAuraDocId);
    const docs = await Promise.all(ids.map((id) => collab.peek(AURA_TYPE, id, STRICT)));
    return auraBundle(docs.filter(Boolean).map((doc) => [doc.id, doc.data]));
  };

  /** One timeline per boss and difficulty: the current week's plan picks the pull. */
  const timelinesPart = async (plans) => {
    const out = {};
    if (!bossTimelines?.savedFor) return out;
    const byBoss = new Map();
    // Plans are sorted by id (boss, difficulty, week): the earliest week wins.
    for (const plan of plans) {
      const key = `${plan.encounterId}-${plan.difficultyId}`;
      if (!byBoss.has(key)) byBoss.set(key, plan);
    }
    for (const [key, plan] of byBoss) {
      try {
        // eslint-disable-next-line no-await-in-loop -- a handful of bosses, each read from disk or memory
        const found = await bossTimelines.savedFor(plan.encounterId, plan.difficultyId, plan.timelinePullId);
        if (found?.timeline) out[key] = timelineOf(found, plan);
      } catch (error) {
        log(`[addon-sync] Timeline for ${key}: ${error?.message || error}`);
      }
    }
    return out;
  };

  /** Learned boss timer lengths (timer-lengths.mjs): all bosses, planned or not. */
  const timerLengthsPart = async () => {
    try {
      return (await timerLengths?.bundlePart()) ?? {};
    } catch (error) {
      log(`[addon-sync] Timer lengths: ${error?.message || error}`);
      return {};
    }
  };

  /** The boss's health in our last kill and best pull (pace.mjs). */
  const pacePart = async () => {
    try {
      return (await pace?.bundlePart()) ?? {};
    } catch (error) {
      log(`[addon-sync] Pace: ${error?.message || error}`);
      return {};
    }
  };

  const rosterPart = (data) => {
    const players = {};
    for (const [pid, p] of entries(data.players)) {
      if (!isPlain(p)) continue;
      // No discordId or note: the addon only needs who is who.
      players[pid] = { name: String(p.name ?? ''), role: String(p.role ?? '') };
    }
    const chars = {};
    const byCharacterKey = {};
    for (const [cid, c] of entries(data.chars)) {
      if (!isPlain(c) || !c.name || !Object.hasOwn(players, c.player)) continue;
      const key = addonKey(c.name, c.realm);
      chars[cid] = {
        player: c.player,
        name: String(c.name),
        realm: String(c.realm ?? ''),
        key,
        class: String(c.class ?? ''),
        spec: Number.isInteger(c.spec) ? c.spec : 0,
        status: String(c.status ?? 'main'),
      };
      if (!Object.hasOwn(byCharacterKey, key)) byCharacterKey[key] = c.player;
    }
    return { players, chars, byCharacterKey };
  };

  // ---- The loot council ----------------------------------------------------------

  // Who sits on the council is the same in every bundle, so one computation is
  // shared. The last answer per person is kept (in memory) for when Discord
  // can't be asked, so an outage never drops an officer from the list.
  const lastAnswer = new Map(); // discordId -> boolean
  let councilMemo = null; // { at, list: Promise<string[]> }
  let councilEpoch = 0; // bumped on every change, so a slow old answer is ignored
  let published = null; // the list apps were last known to have (JSON), null = unknown
  let warnedUnknown = false;
  const dropCouncil = () => {
    councilEpoch += 1;
    councilMemo = null;
  };

  const computeCouncil = async () => {
    const epoch = councilEpoch;
    const data = await team();
    const keysOf = new Map(); // discordId -> character keys on their card(s)
    for (const [, c] of entries(data.chars)) {
      if (!isPlain(c) || !c.name) continue;
      const discordId = own(own(data.players, c.player), 'discordId');
      if (typeof discordId !== 'string' || !discordId) continue;
      if (!keysOf.has(discordId)) keysOf.set(discordId, []);
      keysOf.get(discordId).push(addonKey(c.name, c.realm));
    }
    const ids = [...keysOf.keys()];
    await Promise.resolve(warmMemberRoles(ids)).catch(() => {});
    const answers = await mapLimit(ids, 8, (id) => checkUser(id, 'lootEdit'), councilLookupMs);

    const keys = new Set();
    let unknown = 0;
    ids.forEach((id, i) => {
      let answer = answers[i]; // undefined: it threw or took too long
      if (typeof answer === 'boolean') {
        if (epoch === councilEpoch) lastAnswer.set(id, answer);
      } else {
        unknown += 1;
        answer = lastAnswer.get(id) === true;
      }
      if (answer) for (const key of keysOf.get(id)) keys.add(key);
    });
    if (unknown && !warnedUnknown) {
      log(`[addon-sync] Loot council: no answer from Discord for ${unknown} of ${ids.length} people; keeping the last known one`);
    }
    warnedUnknown = unknown > 0;

    const list = [...keys].sort();
    if (epoch === councilEpoch) {
      const next = JSON.stringify(list);
      // Also catches what nothing announces, such as a Discord role change.
      if (published !== null && published !== next) queueHint('permissions');
      published = next;
    }
    return list;
  };

  const council = () => {
    if (!councilMemo || now() - councilMemo.at >= COUNCIL_TTL_MS) {
      const memo = { at: now(), list: computeCouncil() };
      memo.list.catch(() => {
        if (councilMemo === memo) councilMemo = null;
      });
      councilMemo = memo;
    }
    return councilMemo.list;
  };

  /** RoomForty_Loot's guild-wide setup: the same for every caller with loot. */
  const lootSetup = async () => {
    const doc = await collab.peek?.(LOOT_TYPE, SETTINGS_ID, STRICT);
    return { v: 1, answers: lootAnswers(settingsWithDefaults(doc?.data).responses), council: await council() };
  };

  /** The loot part, filtered to `cids` (the caller's own characters for lootView). */
  const lootPart = async (data, { guild, callerPid }) => {
    const tableData = await loot.table().catch((error) => {
      log(`[addon-sync] Loot table: ${error?.message || error}`);
      return null;
    });
    const items = {};
    for (const raid of Array.isArray(tableData?.raids) ? tableData.raids : []) {
      for (const boss of Array.isArray(raid?.bosses) ? raid.bosses : []) {
        for (const it of Array.isArray(boss?.items) ? boss.items : []) {
          if (!Number.isInteger(it?.id)) continue;
          items[it.id] = {
            name: String(it.name ?? ''),
            slot: String(it.slot ?? ''),
            encounterId: Number.isInteger(boss.encounterId) ? boss.encounterId : null,
            ...(isTokenItem(it) ? { token: true } : {}),
            ...(isTokenItem(it) && Array.isArray(it.classes) && it.classes.length ? { classes: it.classes } : {}),
            ...(isTokenItem(it) && it.tokenSlot ? { tokenSlot: it.tokenSlot } : {}),
          };
        }
      }
    }

    const charsMap = isPlain(data.chars) ? data.chars : {};
    const cids = Object.keys(charsMap).filter((cid) => {
      const c = charsMap[cid];
      return isPlain(c) && c.name && (guild || (callerPid !== null && c.player === callerPid));
    });
    const pids = [...new Set(cids.map((cid) => charsMap[cid].player))];
    const seasonId = tableData?.season?.id ?? undefined;
    const [simsByCid, rows, wishDocs] = await Promise.all([
      cids.length && loot.sims?.simsOf ? loot.sims.simsOf(cids) : {},
      cids.length && loot.ledger?.rowsOf ? loot.ledger.rowsOf(seasonId) : [],
      Promise.all(pids.map((pid) => collab.peek(WISHLIST_TYPE, pid, STRICT).then((d) => [pid, d?.data ?? null]))),
    ]);
    const wishByPid = new Map(wishDocs);
    const wanted = new Set(cids);

    const ledgerByCid = new Map();
    for (const row of Array.isArray(rows) ? rows : []) {
      if (!isPlain(row) || !wanted.has(row.cid)) continue;
      const stats = ledgerByCid.get(row.cid) ?? { count: 0, byKind: {} };
      stats.count += 1;
      stats.byKind[row.kind] = (stats.byKind[row.kind] ?? 0) + 1;
      ledgerByCid.set(row.cid, stats);
    }

    const chars = {};
    for (const cid of cids) {
      const c = charsMap[cid];
      const wChar = own(own(wishByPid.get(c.player), 'chars'), cid);
      const wishlist = {};
      for (const [itemId, w] of entries(own(wChar, 'items'))) {
        if (!isPlain(w) || !Number.isInteger(w.rank)) continue;
        wishlist[itemId] = {
          rank: w.rank,
          ...(typeof w.note === 'string' && w.note ? { note: w.note } : {}),
          ...(Number.isInteger(w.spec) && w.spec > 0 ? { spec: w.spec } : {}),
        };
      }
      const got = Object.keys(isPlain(own(wChar, 'got')) ? wChar.got : {}).map(Number).filter(Number.isInteger);
      // sims[specId][content][targets][itemId] = [gain, pct]
      const sims = {};
      for (const rec of Object.values(isPlain(simsByCid?.[cid]) ? simsByCid[cid] : {})) {
        // An earlier season's sim says nothing about this season's drops.
        if (!isPlain(rec) || rec.old || !RAID_CONTENTS.includes(rec.content) || !Number.isInteger(rec.specId)) continue;
        const gains = {};
        for (const [itemId, item] of entries(rec.items)) {
          if (isPlain(item) && Number.isFinite(item.gain) && Number.isFinite(item.pct)) gains[itemId] = [item.gain, item.pct];
        }
        ((sims[rec.specId] ??= {})[rec.content] ??= {})[rec.targets] = gains;
      }
      chars[cid] = {
        player: c.player,
        name: String(c.name),
        realm: String(c.realm ?? ''),
        key: addonKey(c.name, c.realm),
        spec: Number.isInteger(c.spec) ? c.spec : 0,
        wishlist,
        got,
        sims,
        ledger: ledgerByCid.get(cid) ?? { count: 0, byKind: {} },
      };
    }
    const season = tableData?.season ? { id: tableData.season.id, label: tableData.season.label } : null;
    return { scope: guild ? 'guild' : 'self', season, items, chars, setup: await lootSetup() };
  };

  // ---- The bundle ----------------------------------------------------------------

  /**
   * The bundle for one caller. `can(key)` answers for that caller (honoring
   * the owner's "view as"). Returns `{ body, bundleHash }`.
   */
  const build = async (person, can, { guild = '' } = {}) => {
    const [planView, rosterView, lootView, lootEdit] = await Promise.all(
      ['planView', 'rosterView', 'lootView', 'lootEdit'].map((key) => Promise.resolve(can(key)).then((v) => v === true, () => false)),
    );
    const data = await team();
    const plans = planView ? await plansPart() : [];
    const body = {
      schemaVersion: SCHEMA_VERSION,
      bundleHash: '',
      generatedAt: 0,
      week: weekOf(now()),
      plans,
      bossTimelines: planView ? await timelinesPart(plans) : {},
      roster: rosterView ? rosterPart(data) : null,
      loot: null,
      timerOverrides: {},
      timerLengths: planView ? await timerLengthsPart() : {},
      pace: planView ? await pacePart() : {},
      auraRules: planView ? await auraPart() : {},
    };
    if (lootView && loot) {
      // Privacy boundary: no caller id, no card (never match an empty discordId).
      const callerId = person?.discordId == null ? '' : String(person.discordId).trim();
      let callerPid = null;
      for (const [pid, p] of entries(data.players)) {
        if (callerId && isPlain(p) && p.discordId === callerId) callerPid = pid;
      }
      body.loot = await lootPart(data, { guild: lootEdit, callerPid });
    }
    // The caller's own personal layer, and never anyone else's. Even an empty
    // doc carries `owner`, so the addon can stamp what it writes.
    const personalId = person?.discordId == null ? '' : String(person.discordId).trim();
    if (personal && /^\d{1,32}$/.test(personalId)) {
      try {
        body.personal = personal.view(guild, personalId, await personal.read(personalId));
      } catch (error) {
        log(`[addon-sync] Personal layer: ${error?.message || error}`);
      }
    }
    // The hash covers everything but the hash and the time it was made.
    const bundleHash = crypto.createHash('sha256').update(JSON.stringify(body)).digest('hex').slice(0, 32);
    body.bundleHash = bundleHash;
    body.generatedAt = now();
    return { body, bundleHash };
  };

  const etagMatches = (header, hash) => {
    if (typeof header !== 'string' || !header) return false;
    return header.split(',').some((part) => {
      const tag = part.trim().replace(/^W\//, '');
      return tag === '*' || tag === `"${hash}"`;
    });
  };

  /** GET / PUT /addon/personal: the caller's own doc, keyed off their Discord id (never the "view as" role). */
  const handlePersonal = async (req, res, io) => {
    if (req.method !== 'GET' && req.method !== 'PUT') return io.fail(res, 405, 'Method not allowed');
    if (!personal) return io.fail(res, 503, 'Personal edits are not available');
    const discordId = io.person?.discordId == null ? '' : String(io.person.discordId).trim();
    if (!/^\d{1,32}$/.test(discordId)) return io.fail(res, 403, 'Sign in with Discord to use personal edits.');
    const guild = io.guild ?? '';
    try {
      if (req.method === 'GET') {
        return io.json(res, 200, { personal: personal.view(guild, discordId, await personal.read(discordId)) }, { 'Cache-Control': 'private, no-store' });
      }
      // The cap is 512 KB of stored doc; the request carries a little more.
      const body = await io.readBody(req, PERSONAL_BODY_LIMIT);
      if (!isPlain(body) || body.buckets === undefined) return io.fail(res, 400, 'Send { "buckets": { ... } }.');
      const { doc, changed } = await personal.merge(discordId, body.buckets);
      if (changed) invalidate('personal', [discordId]);
      return io.json(res, 200, { personal: personal.view(guild, discordId, doc) }, { 'Cache-Control': 'private, no-store' });
    } catch (error) {
      if (error?.status === 413) return io.fail(res, 413, OVER_CAP_MESSAGE);
      if (error?.expose && error.status) return io.fail(res, error.status, error.message);
      log(`[addon-sync] Personal layer: ${error?.message || error}`);
      return io.fail(res, 500, 'Could not read or save your personal edits');
    }
  };

  /** io: { json, fail, person, can(key), guild, readBody }. */
  const handle = async (req, res, rest, io) => {
    if (rest.length === 1 && rest[0] === 'personal') return handlePersonal(req, res, io);
    if (!(rest.length === 1 && rest[0] === 'bundle')) return io.fail(res, 404, 'Unknown API route');
    if (req.method !== 'GET') return io.fail(res, 405, 'Method not allowed');
    if (!collab) return io.fail(res, 503, 'Addon sync is not available');
    let built;
    try {
      built = await build(io.person, io.can, { guild: io.guild });
    } catch (error) {
      log(`[addon-sync] ${error?.message || error}`);
      return io.fail(res, 500, 'Could not build the addon data');
    }
    const headers = {
      ETag: `"${built.bundleHash}"`,
      'Cache-Control': 'private, no-cache',
      Vary: 'Authorization, X-View-As-Role',
    };
    if (etagMatches(req.headers?.['if-none-match'], built.bundleHash)) {
      res.writeHead(304, headers);
      res.end();
      return undefined;
    }
    return io.json(res, 200, built.body, headers);
  };

  // ---- The `addonBundle` hint ----------------------------------------------------------

  const pending = new Map(); // discordId | '*' -> Set<reason>
  let timer = null;
  const flushHints = () => {
    timer = null;
    const all = pending.get('*');
    for (const [to, reasons] of pending) {
      if (to === '*') continue;
      // Already told by the broadcast below.
      if (all && [...reasons].every((r) => all.has(r))) continue;
      const list = [...reasons].sort();
      hub?.sendTo?.(to, 'addonBundle', { reason: list[0], reasons: list });
    }
    if (all) {
      const list = [...all].sort();
      hub?.broadcast?.('addonBundle', { reason: list[0], reasons: list });
    }
    pending.clear();
  };
  /** Queue a hint. `to`: discord ids, or null for everyone connected. */
  const queueHint = (reason, to = null) => {
    const targets = to === null ? ['*'] : [...new Set(to.map(String))];
    if (!targets.length) return;
    for (const t of targets) {
      if (!pending.has(t)) pending.set(t, new Set());
      pending.get(t).add(reason);
    }
    if (!timer) {
      timer = setTimeout(flushHints, debounceMs);
      timer.unref?.();
    }
  };

  /** `queueHint`, plus what a change means for the loot council list. */
  const invalidate = (reason, to = null) => {
    queueHint(reason, to);
    if (reason !== 'permissions' || !loot) return;
    // One person's change can alter the list in everyone's bundle. Recompute
    // now; everyone is told only if it differs from what they have.
    dropCouncil();
    if (published === null) queueHint('permissions');
    else council().catch((error) => log(`[addon-sync] Loot council: ${error?.message || error}`));
  };

  /** Connected people with lootEdit, plus `owners` (discord ids). */
  const lootAudience = async (owners = []) => {
    const connected = [...new Set((hub?.connections?.() ?? []).map((c) => String(c.discordId)))];
    const out = new Set(owners.map(String));
    const checks = await Promise.all(connected.map((id) => canUser(id, 'lootEdit').catch(() => false)));
    connected.forEach((id, i) => {
      if (checks[i] === true) out.add(id);
    });
    return [...out];
  };

  const stopListening = collab?.onCommit?.((change) => {
    if (change.type === PLAN_TYPE) invalidate('plan');
    else if (change.type === AURA_TYPE) invalidate('auras');
    else if (change.type === ROSTER_TYPE && change.id === TEAM_ID) {
      dropCouncil();
      // Everyone is being told anyway: no second hint for the new list.
      published = null;
      invalidate('roster');
    }
    else if (change.type === LOOT_TYPE && change.id === SETTINGS_ID) invalidate('loot');
    else if (change.type === WISHLIST_TYPE) {
      team()
        .then(async (data) => {
          const owner = own(own(data.players, change.id), 'discordId');
          invalidate('loot', await lootAudience(typeof owner === 'string' ? [owner] : []));
        })
        .catch((error) => log(`[addon-sync] Wishlist hint: ${error?.message || error}`));
    }
  });

  /** loot.mjs told `recipients` that sims or ledger rows changed. */
  const onLootNotify = (event, recipients) => {
    if (event === 'lootSims' || event === 'lootLedger') invalidate('loot', recipients);
  };

  const close = () => {
    stopListening?.();
    clearTimeout(timer);
    timer = null;
    pending.clear();
  };

  return { handle, build, invalidate, onLootNotify, flushHints, close };
};
