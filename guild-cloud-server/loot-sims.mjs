// [RoomFortyRecorder] Loot sims (wave 5): Raidbots droptimizer and QE Live
// upgrade reports, fetched and parsed by the server, one record per
// character x content x spec x target count, kept in <storage>/loot/sims.json.
//
// Contract: docs/Loot.md "Sims", mirrored in src/renderer/loot/model.ts.
//
//   GET    /loot/sims                 own (lootView), everyone's (lootEdit)
//   POST   /loot/sims/preview         { text } -> parsed sim + candidate characters, nothing saved
//   POST   /loot/sims/import          { text, cid } -> saved (all or nothing)
//   DELETE /loot/sims/:cid/:key       one sim

import {
  charIdOk,
  contentOfDifficulty,
  parseSimKey,
  seasonAt,
  simKey,
  targetsOf,
} from './loot.mjs';
import { characterKey } from './members.mjs';
import { isTwoHander } from './simc-items.mjs';

const MAX_INPUT_CHARS = 2048;
const MAX_REPORT_BYTES = 10 * 1024 * 1024; // 10 MB streamed cap
const FETCH_TIMEOUT_MS = 15 * 1000;
const IMPORT_LIMIT_COUNT = 5;
const IMPORT_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const PREVIEW_LIMIT_COUNT = 20;
const PREVIEW_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const MAX_LIMITER_KEYS = 5000;

const RAIDBOTS_ID = /^[A-Za-z0-9]{8,32}$/;
const QELIVE_ID = /^[A-Za-z0-9_-]{6,32}$/;
// eslint-disable-next-line no-control-regex -- refuse control characters in pasted text
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

const RAIDBOTS_HOSTS = new Set(['raidbots.com', 'www.raidbots.com']);
const QELIVE_HOSTS = new Set(['questionablyepic.com', 'www.questionablyepic.com']);

const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const own = (v, k) => (isPlain(v) && Object.hasOwn(v, k) ? v[k] : undefined);
const norm = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const round1 = (n) => Math.round(n * 10) / 10;
const round3 = (n) => Math.round(n * 1000) / 1000;

class SimError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

// ---- WoW specs (matches src/main/constants.ts specializationById) ----------------------

const SPEC_BY_NAME = new Map([
  // Death Knight
  ['blooddeathknight', 250],
  ['frostdeathknight', 251],
  ['unholydeathknight', 252],
  // Demon Hunter
  ['havocdemonhunter', 577],
  ['vengeancedemonhunter', 581],
  ['devourerdemonhunter', 1480],
  // Druid
  ['balancedruid', 102],
  ['feraldruid', 103],
  ['guardiandruid', 104],
  ['restorationdruid', 105],
  ['restodruid', 105],
  // Evoker
  ['devastationevoker', 1467],
  ['preservationevoker', 1468],
  ['augmentationevoker', 1473],
  // Hunter
  ['beastmasteryhunter', 253],
  ['marksmanshiphunter', 254],
  ['survivalhunter', 255],
  // Mage
  ['arcanemage', 62],
  ['firemage', 63],
  ['frostmage', 64],
  // Monk
  ['brewmastermonk', 268],
  ['windwalkermonk', 269],
  ['mistweavermonk', 270],
  // Paladin
  ['holypaladin', 65],
  ['protectionpaladin', 66],
  ['retributionpaladin', 70],
  // Priest
  ['disciplinepriest', 256],
  ['discpriest', 256],
  ['holypriest', 257],
  ['shadowpriest', 258],
  // Rogue
  ['assassinationrogue', 259],
  ['outlawrogue', 260],
  ['subtletyrogue', 261],
  // Shaman
  ['elementalshaman', 262],
  ['enhancementshaman', 263],
  ['restorationshaman', 264],
  ['restoshaman', 264],
  // Warlock
  ['afflictionwarlock', 265],
  ['demonologywarlock', 266],
  ['destructionwarlock', 267],
  // Warrior
  ['armswarrior', 71],
  ['furywarrior', 72],
  ['protectionwarrior', 73],
]);

export const specIdFromName = (name) => {
  const hit = SPEC_BY_NAME.get(norm(name));
  return hit ?? null;
};

// Blizzard journal inventoryType -> simc-style lowercase slot so slotGroup()
// matches across Raidbots, QE Live and the loot table ("M+ covers it").
const BLIZZARD_SLOT = {
  HEAD: 'head',
  NECK: 'neck',
  SHOULDER: 'shoulder',
  CLOAK: 'back',
  CHEST: 'chest',
  ROBE: 'chest',
  WRIST: 'wrist',
  HAND: 'hands',
  WAIST: 'waist',
  LEGS: 'legs',
  FEET: 'feet',
  FINGER: 'finger',
  TRINKET: 'trinket',
  WEAPON: 'main_hand',
  TWOHWEAPON: 'main_hand',
  WEAPONMAINHAND: 'main_hand',
  RANGED: 'main_hand',
  RANGEDRIGHT: 'main_hand',
  WEAPONOFFHAND: 'off_hand',
  SHIELD: 'off_hand',
  HOLDABLE: 'off_hand',
};

const normalizeSlot = (slot) => {
  if (!slot) return '';
  const raw = String(slot).trim();
  const upper = raw.toUpperCase();
  if (Object.hasOwn(BLIZZARD_SLOT, upper)) return BLIZZARD_SLOT[upper];
  return raw.toLowerCase();
};

// ---- Provider detection & strict fixed URL construction --------------------------------

/**
 * Parse a pasted Raidbots or QE Live link or bare report id.
 * Never returns a user-supplied URL; builds only a fixed HTTPS endpoint from a
 * strictly validated report id.
 *
 * @returns {{ provider: 'raidbots' | 'qelive', reportId: string, url: string }}
 */
export const detectReportSource = (input) => {
  if (typeof input !== 'string') throw new SimError('Paste a Raidbots or QE Live link or report ID');
  const trimmed = input.trim();
  if (!trimmed || trimmed.length > MAX_INPUT_CHARS || CONTROL.test(trimmed)) {
    throw new SimError('Paste a Raidbots or QE Live link or report ID');
  }
  if (/\s/.test(trimmed)) {
    throw new SimError('Paste a single Raidbots or QE Live link or report ID');
  }

  // URL form (with or without scheme for the two known hosts).
  const looksLikeUrl =
    /^https?:\/\//i.test(trimmed) ||
    /^(?:www\.)?(?:raidbots|questionablyepic)\.com\//i.test(trimmed) ||
    trimmed.includes('://') ||
    trimmed.includes('/');

  if (looksLikeUrl) {
    let parsed;
    try {
      parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    } catch {
      throw new SimError('That does not look like a valid Raidbots or QE Live link');
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new SimError('Only Raidbots and QE Live links are supported');
    }
    const host = parsed.hostname.toLowerCase();
    const segments = parsed.pathname.split('/').filter(Boolean);

    if (RAIDBOTS_HOSTS.has(host)) {
      let id = null;
      // /simbot/report/<id>[/...]
      if (segments[0] === 'simbot' && segments[1] === 'report' && segments[2]) {
        id = segments[2];
      } else if (segments[0] === 'reports' && segments[1]) {
        // /reports/<id>[/index.html|/data.json]
        id = segments[1];
      }
      if (!id || !RAIDBOTS_ID.test(id)) {
        throw new SimError('Could not find a valid Raidbots report ID in that link');
      }
      return {
        provider: 'raidbots',
        reportId: id,
        url: `https://www.raidbots.com/reports/${id}/data.json`,
      };
    }

    if (QELIVE_HOSTS.has(host)) {
      let id = null;
      // /live/upgradereport/<id>[/...]
      if (segments[0] === 'live' && segments[1] === 'upgradereport' && segments[2]) {
        id = segments[2];
      } else if (segments[0] === 'api' && segments[1] === 'getUpgradeReport.php') {
        id = parsed.searchParams.get('reportID');
      }
      if (!id || !QELIVE_ID.test(id)) {
        throw new SimError('Could not find a valid QE Live report ID in that link');
      }
      return {
        provider: 'qelive',
        reportId: id,
        url: `https://questionablyepic.com/api/getUpgradeReport.php?reportID=${id}`,
      };
    }

    throw new SimError('Only Raidbots (raidbots.com) and QE Live (questionablyepic.com) links are supported');
  }

  // Bare report ID: QE Live IDs are short lowercase ids (6-16 chars) or contain _/-;
  // Raidbots IDs are base58 mixed-case alphanumeric (typically 22 chars).
  if (QELIVE_ID.test(trimmed) && (/[_-]/.test(trimmed) || (/^[a-z0-9]{6,16}$/.test(trimmed) && /[a-z]/.test(trimmed)))) {
    return {
      provider: 'qelive',
      reportId: trimmed,
      url: `https://questionablyepic.com/api/getUpgradeReport.php?reportID=${trimmed}`,
    };
  }
  if (RAIDBOTS_ID.test(trimmed)) {
    return {
      provider: 'raidbots',
      reportId: trimmed,
      url: `https://www.raidbots.com/reports/${trimmed}/data.json`,
    };
  }
  throw new SimError('That does not look like a Raidbots or QE Live report ID');
};

// ---- Streamed fetch with timeout, no redirects and 10 MB byte cap ----------------------

const readBodyWithCap = async (res, maxBytes, controller) => {
  const cl = Number(res.headers?.get?.('content-length'));
  if (Number.isFinite(cl) && cl > maxBytes) {
    controller.abort();
    throw new SimError('That report is larger than the 10 MB limit', 413);
  }

  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const chunks = [];
    let total = 0;
    try {
      // eslint-disable-next-line no-constant-condition -- stream until done
      while (true) {
        // eslint-disable-next-line no-await-in-loop -- sequential stream reads
        const { done, value } = await reader.read();
        if (done) break;
        const buf = value instanceof Uint8Array ? value : Buffer.from(value);
        total += buf.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          controller.abort();
          throw new SimError('That report is larger than the 10 MB limit', 413);
        }
        chunks.push(buf);
      }
    } finally {
      reader.releaseLock?.();
    }
    return Buffer.concat(chunks).toString('utf8');
  }

  // Fallback for async-iterable bodies or lightweight test mock Responses.
  if (res.body && typeof res.body[Symbol.asyncIterator] === 'function') {
    const chunks = [];
    let total = 0;
    for await (const chunk of res.body) {
      const buf = chunk instanceof Uint8Array ? chunk : Buffer.from(chunk);
      total += buf.byteLength;
      if (total > maxBytes) {
        controller.abort();
        throw new SimError('That report is larger than the 10 MB limit', 413);
      }
      chunks.push(buf);
    }
    return Buffer.concat(chunks).toString('utf8');
  }

  const text = await res.text();
  if (Buffer.byteLength(text, 'utf8') > maxBytes) {
    throw new SimError('That report is larger than the 10 MB limit', 413);
  }
  return text;
};

export const fetchReportText = async (source, fetchImpl, timeoutMs = FETCH_TIMEOUT_MS, maxBytes = MAX_REPORT_BYTES) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const providerLabel = source.provider === 'raidbots' ? 'Raidbots' : 'QE Live';
  try {
    let res;
    try {
      res = await fetchImpl(source.url, {
        method: 'GET',
        redirect: 'error',
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          'User-Agent': 'RoomFortyToolkit/1.0',
        },
      });
    } catch (error) {
      if (controller.signal.aborted) {
        throw new SimError(`Timed out fetching the ${providerLabel} report`, 504);
      }
      const msg = String(error?.message || error || '');
      const causeMsg = String(error?.cause?.message || error?.cause?.code || '');
      if (/redirect/i.test(`${msg} ${causeMsg}`)) {
        throw new SimError('Report fetch was refused because it redirected', 502);
      }
      throw new SimError(`Could not reach ${providerLabel} (${msg || 'network error'})`, 502);
    }
    if (res.status >= 300 && res.status < 400) {
      throw new SimError('Report fetch was refused because it redirected', 502);
    }
    if (res.status === 404) {
      throw new SimError('That report was not found (it may have expired or the ID may be wrong)', 404);
    }
    if (!res.ok) {
      throw new SimError(`Report host returned HTTP ${res.status}`, 502);
    }
    try {
      return await readBodyWithCap(res, maxBytes, controller);
    } catch (error) {
      if (error instanceof SimError) throw error;
      if (controller.signal.aborted) {
        throw new SimError(`Timed out fetching the ${providerLabel} report`, 504);
      }
      const msg = String(error?.message || error || '');
      throw new SimError(`Could not read ${providerLabel} report (${msg || 'stream error'})`, 502);
    }
  } finally {
    clearTimeout(timer);
  }
};

// ---- Equipped item level helpers -------------------------------------------------------

const IGNORED_SLOTS = new Set(['shirt', 'tabard']);
// Blizzard's numeric inventory types that can take both hands.
const TWO_HAND_INV_TYPES = { 15: 'RANGED', 17: 'TWOHWEAPON', 26: 'RANGEDRIGHT' };

/** How `charIlvl` counts two-handers, saved with each import. */
export const ILVL_RULE = 2;

/**
 * Equipped item level of `[{ slot, ilvl, twoHand }]`: the mean, with a
 * two-hander and no off hand counted twice. For imports and our own sims.
 */
export const meanIlvl = (pieces) => {
  const main = pieces.find((p) => p.slot === 'main_hand');
  const both = main?.twoHand && !pieces.some((p) => p.slot === 'off_hand');
  const sum = pieces.reduce((total, p) => total + p.ilvl, both ? main.ilvl : 0);
  return pieces.length ? round1(sum / (pieces.length + (both ? 1 : 0))) : null;
};

const meanIlvlFromSimcItems = (simcItems) => {
  if (!isPlain(simcItems)) return null;
  const pieces = [];
  for (const [slotKey, item] of Object.entries(simcItems)) {
    const slot = String(slotKey).toLowerCase().replace(/^(main|off)_?hand$/, '$1_hand');
    if (IGNORED_SLOTS.has(slot) || !isPlain(item)) continue;
    const ilvl = Number(item.itemLevel ?? item.baseItemLevel);
    if (!Number.isFinite(ilvl) || ilvl <= 0) continue;
    const inv = TWO_HAND_INV_TYPES[Number(item.inventoryType)];
    pieces.push({ slot, ilvl, twoHand: isTwoHander(inv, Number(item.itemSubClass)) });
  }
  return meanIlvl(pieces);
};

// SimC's report doesn't say what a weapon is: a lone main hand counts as a two-hander.
const meanIlvlFromPlayerGear = (gear) => {
  if (!isPlain(gear)) return null;
  const pieces = [];
  for (const [slotKey, item] of Object.entries(gear)) {
    const slot = String(slotKey).toLowerCase().replace(/^(main|off)_?hand$/, '$1_hand');
    if (IGNORED_SLOTS.has(slot) || !isPlain(item)) continue;
    const ilvl = Number(item.ilevel ?? item.item_level);
    if (!Number.isFinite(ilvl) || ilvl <= 0) continue;
    pieces.push({ slot, ilvl, twoHand: slot === 'main_hand' });
  }
  return meanIlvl(pieces);
};

const meanIlvlFromQeEquipped = (equippedItems) => {
  if (!Array.isArray(equippedItems)) return null;
  let sum = 0;
  let count = 0;
  let twoHandIlvl = null;
  let hasOffHand = false;

  for (const item of equippedItems) {
    if (!isPlain(item)) continue;
    const slot = String(item.slot || '').toLowerCase();
    if (IGNORED_SLOTS.has(slot)) continue;
    const ilvl = Number(item.level);
    if (!Number.isFinite(ilvl) || ilvl <= 0) continue;
    sum += ilvl;
    count += 1;
    if (slot.includes('2h')) twoHandIlvl = ilvl;
    if (slot.includes('offhand') || slot.includes('shield')) hasOffHand = true;
  }
  if (!hasOffHand && twoHandIlvl !== null) {
    sum += twoHandIlvl;
    count += 1;
  }
  return count > 0 ? round1(sum / count) : null;
};

// ---- Boss & loot-table lookup context --------------------------------------------------

const buildBossLookup = async (context) => {
  const tableData = await context.table?.().catch(() => null);
  const combatByJournal = new Map(); // journalEncounterId -> combatLog encounterId
  const combatByName = new Map(); // norm(name) -> combatLog encounterId
  const itemMeta = new Map(); // itemId -> { journalEncounterId, encounterId, instanceId, slot }

  for (const raid of tableData?.raids ?? []) {
    for (const boss of raid.bosses ?? []) {
      if (Number.isInteger(boss.journalId) && Number.isInteger(boss.encounterId)) {
        combatByJournal.set(boss.journalId, boss.encounterId);
      }
      if (boss.name && Number.isInteger(boss.encounterId)) {
        combatByName.set(norm(boss.name), boss.encounterId);
      }
      for (const it of boss.items ?? []) {
        if (!Number.isInteger(it?.id)) continue;
        if (!itemMeta.has(it.id)) {
          itemMeta.set(it.id, {
            journalEncounterId: boss.journalId,
            encounterId: boss.encounterId ?? null,
            instanceId: raid.id ?? null,
            slot: normalizeSlot(it.slot),
          });
        }
      }
    }
  }

  // Also check lootJournal directly in case the sim includes a boss outside
  // the currently configured loot table raids.
  const lj = context.lootJournal?.();
  const zone = await lj?.season?.zone?.().catch(() => null);
  for (const e of zone?.encounters ?? []) {
    if (!Number.isInteger(e?.id)) continue;
    const j = lj.journalIdOf?.(e.id);
    if (Number.isInteger(j) && !combatByJournal.has(j)) combatByJournal.set(j, e.id);
    if (e.name && !combatByName.has(norm(e.name))) combatByName.set(norm(e.name), e.id);
  }

  const resolveCombatId = (journalId, bossName) => {
    if (Number.isInteger(journalId) && combatByJournal.has(journalId)) {
      return combatByJournal.get(journalId);
    }
    if (bossName) {
      const byName = combatByName.get(norm(bossName));
      if (Number.isInteger(byName)) return byName;
    }
    return null;
  };

  const pending = Number.isInteger(tableData?.pending) && tableData.pending > 0 ? tableData.pending : 0;

  return { itemMeta, resolveCombatId, pending };
};

// ---- Raidbots parser -------------------------------------------------------------------

const raidbotsContent = (rawDifficulty) => {
  const raid = contentOfDifficulty(rawDifficulty);
  if (raid) return raid;
  const s = String(rawDifficulty || '').toLowerCase();
  if (/^(?:dungeon-mythic|mplus|mythic[_-]?plus)/.test(s)) {
    return 'mplus';
  }
  return null;
};

const raidbotsTrackLabel = (rawDifficulty, boostLabel) => {
  const s = String(rawDifficulty || '').toLowerCase();
  let base = null;
  if (/^(?:dungeon-mythic|mplus|mythic[_-]?plus)/.test(s)) base = 'M+';
  else if (/-myth(ic)?$/.test(s)) base = 'Myth';
  else if (/-heroic$/.test(s)) base = 'Hero';
  else if (s.includes('great-vault')) base = 'Vault';
  const boost = typeof boostLabel === 'string' && boostLabel.trim() ? boostLabel.trim() : null;
  if (boost && base) return `${boost} (${base})`;
  return boost || base || null;
};

const realmFromSimcText = (text) => {
  if (typeof text !== 'string') return '';
  const m = /^server=([^\r\n]+)/m.exec(text);
  return m ? m[1].trim() : '';
};

/**
 * Parse Raidbots `data.json` into `{ character, records }`.
 * Pure aside from `lookup` (loot table + zone mapping).
 */
export const parseRaidbotsReport = (data, { reportId, season, now, lookup }) => {
  if (!isPlain(data) || !isPlain(data.sim)) {
    throw new SimError('That does not look like a Raidbots report');
  }
  const rfd = isPlain(data.simbot?.meta?.rawFormData) ? data.simbot.meta.rawFormData : {};
  const reportType = String(rfd.type || data.simbot?.simType || '').toLowerCase();
  if (reportType && reportType !== 'droptimizer') {
    throw new SimError('Only Raidbots Droptimizer reports are supported');
  }
  const results = data.sim?.profilesets?.results;
  if (!Array.isArray(results) || results.length === 0) {
    throw new SimError('This Raidbots report has no Droptimizer results');
  }

  const identity = isPlain(rfd.profile?.identity) ? rfd.profile.identity : {};
  const player0 = isPlain(data.sim.players?.[0]) ? data.sim.players[0] : {};

  const charName = String(identity.name || rfd.armory?.name || data.simbot?.player || player0.name || '').trim();
  const charRealm = String(identity.realm || rfd.armory?.realm || realmFromSimcText(rfd.text) || '').trim();

  let specId = Number(identity.specId || rfd.droptimizer?.specId || 0);
  if (!Number.isInteger(specId) || specId <= 0) {
    specId = specIdFromName(player0.specialization) ?? 0;
  }
  if (!Number.isInteger(specId) || specId <= 0) {
    throw new SimError('Could not determine the specialization for this Raidbots report');
  }

  const metricRaw = String(data.sim.profilesets?.metric || '').toLowerCase();
  const metric = metricRaw.includes('heal') || metricRaw === 'hps' ? 'hps' : 'dps';
  const collected = player0.collected_data;
  const baselineRaw = collected?.[metric]?.mean ?? collected?.dps?.mean;
  const baseline = Number.isFinite(baselineRaw) && baselineRaw > 0 ? baselineRaw : null;
  if (baseline === null) {
    throw new SimError('This Raidbots report is missing a baseline DPS/HPS value');
  }

  const simmedAt = Number.isFinite(data.simbot?.date)
    ? Math.trunc(data.simbot.date)
    : Number.isFinite(data.timestamp)
      ? Math.trunc(data.timestamp * 1000)
      : now();

  const fightStyle = data.sim.options?.fight_style ?? rfd.fightStyle ?? null;
  const fightLength = Number.isFinite(data.sim.options?.max_time)
    ? data.sim.options.max_time
    : Number.isFinite(rfd.fightLength)
      ? rfd.fightLength
      : null;
  const enemyCount = Number.isFinite(data.sim.options?.desired_targets)
    ? data.sim.options.desired_targets
    : Number.isFinite(rfd.enemies)
      ? rfd.enemies
      : 1;
  const targets = targetsOf(enemyCount);

  const charIlvl = meanIlvlFromSimcItems(rfd.simcItems) ?? meanIlvlFromPlayerGear(player0.gear);
  let topStage = Number.isInteger(data.simbot?.stage) ? data.simbot.stage : null;

  // Build item metadata lookup from itemLibrary and droptimizerItems (for boostLabel and boss names).
  const boostByItem = new Map();
  const boostByProfileset = new Map();
  const bossNameByJournal = new Map();

  const registerLibItem = (item, profilesetId = null) => {
    if (!isPlain(item)) return;
    const boost = item.overrides?.boostLabel;
    if (typeof boost === 'string' && boost.trim()) {
      if (profilesetId) boostByProfileset.set(profilesetId, boost.trim());
      if (Number.isInteger(item.id) && !boostByItem.has(item.id)) boostByItem.set(item.id, boost.trim());
    }
    const enc = item.encounter ?? item.overrides?.encounter;
    if (Number.isInteger(enc?.id) && enc.id > 0 && typeof enc.name === 'string' && enc.name.trim()) {
      bossNameByJournal.set(enc.id, enc.name.trim());
    }
  };

  for (const item of Array.isArray(data.simbot?.meta?.itemLibrary) ? data.simbot.meta.itemLibrary : []) {
    registerLibItem(item);
  }
  for (const entry of Array.isArray(rfd.droptimizerItems) ? rfd.droptimizerItems : []) {
    if (isPlain(entry)) registerLibItem(entry.item, entry.id);
  }

  // Group parsed rows by content (typically one content per Raidbots report).
  const byContent = new Map(); // content -> { rawDifficulty, items: Map<itemId, state>, unmatchedBosses: Map, skippedCount }
  let skippedUnsupported = 0;

  for (const row of results) {
    if (!isPlain(row) || typeof row.name !== 'string' || !Number.isFinite(row.mean)) continue;
    const parts = row.name.split('/');
    if (parts.length < 7) continue;

    const rawInstance = Number(parts[0]);
    const rawJournalEnc = Number(parts[1]);
    const rawDiff = parts[2] || rfd.droptimizer?.difficulty || '';
    const itemId = Number(parts[3]);
    const ilvl = Number(parts[4]);
    const slot = normalizeSlot(parts[6]);
    const swapTag = (parts[9] || '').trim();
    const catalystSource = (parts[10] || '').trim();

    if (!Number.isInteger(itemId) || itemId <= 0) continue;
    const content = raidbotsContent(rawDiff);
    if (!content) {
      skippedUnsupported += 1;
      continue;
    }

    if (Number.isInteger(row.simbot?.stage)) {
      topStage = topStage === null ? row.simbot.stage : Math.max(topStage, row.simbot.stage);
    }

    let bucket = byContent.get(content);
    if (!bucket) {
      bucket = {
        rawDifficulty: rawDiff || null,
        items: new Map(),
        unmatchedBosses: new Map(), // journalId -> label
      };
      byContent.set(content, bucket);
    }

    const instanceId = Number.isInteger(rawInstance) && rawInstance > 0 ? rawInstance : null;
    const journalEncounterId = Number.isInteger(rawJournalEnc) && rawJournalEnc > 0 ? rawJournalEnc : null;
    let encounterId = null;
    if (journalEncounterId !== null) {
      const bossName = bossNameByJournal.get(journalEncounterId) ?? null;
      encounterId = lookup.resolveCombatId(journalEncounterId, bossName);
      if (encounterId === null && content !== 'mplus') {
        bucket.unmatchedBosses.set(journalEncounterId, bossName || `Boss #${journalEncounterId}`);
      }
    }

    const gain = Math.round(row.mean - baseline);
    const pct = round3(((row.mean - baseline) / baseline) * 100);
    const meanError = Number.isFinite(row.mean_error) ? Math.round(row.mean_error) : null;
    const boostLabel = boostByProfileset.get(row.name) ?? boostByItem.get(itemId) ?? null;
    const track = raidbotsTrackLabel(rawDiff, boostLabel);
    const rowIlvl = Number.isInteger(ilvl) && ilvl > 0 ? ilvl : null;

    let state = bucket.items.get(itemId);
    if (!state) {
      state = {
        best: null,
        worstMeanError: null,
        catalyst: null,
        fallbackMeta: { journalEncounterId, encounterId, instanceId, slot, ilvl: rowIlvl, track },
      };
      bucket.items.set(itemId, state);
    }

    if (catalystSource) {
      // Catalyst rows never enter `gain`/`pct`; keep the best catalyst conversion separately.
      if (!state.catalyst || gain > state.catalyst.gain) {
        state.catalyst = { gain, pct, source: catalystSource };
      }
      continue;
    }

    if (meanError !== null) {
      state.worstMeanError = state.worstMeanError === null ? meanError : Math.max(state.worstMeanError, meanError);
    }
    if (!state.best || gain > state.best.gain) {
      state.best = {
        journalEncounterId,
        encounterId,
        instanceId,
        slot,
        ...(swapTag ? { swapTag } : {}),
        ilvl: rowIlvl,
        track,
        gain,
        pct,
      };
    }
  }

  const records = [];
  let addedUnsupportedWarning = false;
  for (const [content, bucket] of byContent) {
    const items = {};
    for (const [itemId, state] of bucket.items) {
      const base = state.best ?? {
        ...state.fallbackMeta,
        gain: 0,
        pct: 0,
      };
      const entry = {
        journalEncounterId: base.journalEncounterId,
        encounterId: base.encounterId,
        instanceId: base.instanceId,
        slot: base.slot,
        ...(base.swapTag ? { swapTag: base.swapTag } : {}),
        ilvl: base.ilvl,
        ...(base.track ? { track: base.track } : {}),
        gain: base.gain,
        pct: base.pct,
        ...(state.worstMeanError !== null ? { meanError: state.worstMeanError } : {}),
        ...(state.catalyst ? { catalyst: state.catalyst } : {}),
      };
      items[String(itemId)] = entry;
    }

    const warnings = [];
    if (bucket.unmatchedBosses.size > 0) {
      const names = [...bucket.unmatchedBosses.entries()].map(([id, name]) =>
        name.startsWith('Boss #') ? name : `${name} (#${id})`,
      );
      warnings.push(`Unmatched boss (no combat-log ID): ${names.join(', ')}`);
    }
    if (skippedUnsupported > 0 && !addedUnsupportedWarning) {
      warnings.push(`Skipped ${skippedUnsupported} unsupported difficulty row${skippedUnsupported === 1 ? '' : 's'}`);
      addedUnsupportedWarning = true;
    }

    records.push({
      key: simKey({ content, specId, targets }),
      content,
      specId,
      targets,
      source: 'raidbots',
      reportId,
      rawDifficulty: bucket.rawDifficulty,
      season,
      simmedAt,
      metric,
      baseline: Math.round(baseline),
      fightStyle,
      fightLength,
      enemyCount,
      charIlvl,
      stage: topStage,
      items,
      warnings,
    });
  }

  return {
    character: { name: charName, realm: charRealm },
    records,
  };
};

// ---- QE Live parser --------------------------------------------------------------------

const qeRaidContent = (diff) => {
  if (diff === 3 || diff === '3' || diff === 16 || diff === '16') return 'raid-myth';
  if (diff === 2 || diff === '2' || diff === 15 || diff === '15') return 'raid-heroic';
  const s = String(diff ?? '').toLowerCase();
  if (s === 'mythic' || s === 'myth') return 'raid-myth';
  if (s === 'heroic') return 'raid-heroic';
  return null;
};

const parseQeTime = (data, now) => {
  if (typeof data.timeCreated === 'string') {
    const t = Date.parse(data.timeCreated);
    if (Number.isFinite(t)) return t;
  }
  if (typeof data.dateCreated === 'string') {
    const compact = data.dateCreated.replace(/\s+/g, '');
    // A date alone counts as that day's end, so a run on reset day is this season's.
    const t = Date.parse(`${compact}T00:00:00Z`);
    if (Number.isFinite(t)) return Math.min(t + 24 * 60 * 60 * 1000 - 1, now());
  }
  return now();
};

const decodeQeBody = (rawText) => {
  let parsed;
  try {
    parsed = JSON.parse(rawText);
    if (typeof parsed === 'string') parsed = JSON.parse(parsed);
  } catch {
    throw new SimError('Could not parse the QE Live report JSON', 502);
  }
  if (!isPlain(parsed) || !Array.isArray(parsed.results)) {
    throw new SimError('That does not look like a QE Live upgrade report');
  }
  return parsed;
};

/**
 * Parse a QE Live upgrade report (raw body text, double- or single-encoded JSON)
 * into `{ character, records }`.
 */
export const parseQeLiveReport = async (rawText, { reportId, season, now, lookup, journal }) => {
  const data = decodeQeBody(rawText);
  const charName = String(data.playername || '').trim();
  const charRealm = String(data.realm || '').trim();

  let specId = Number(data.specId || 0);
  if (!Number.isInteger(specId) || specId <= 0) {
    specId = specIdFromName(data.spec) ?? 0;
  }
  if (!Number.isInteger(specId) || specId <= 0) {
    throw new SimError(`Could not recognize specialization "${data.spec || ''}" in this QE Live report`);
  }

  const simmedAt = parseQeTime(data, now);
  const charIlvl = meanIlvlFromQeEquipped(data.equippedItems);
  const fightStyle = typeof data.contentType === 'string' && data.contentType.trim() ? data.contentType.trim() : null;
  const uf = isPlain(data.ufSettings) ? data.ufSettings : null;
  const ufRaid = Array.isArray(uf?.raid) ? uf.raid : [];

  // Derive baseline HPS from the largest positive percDiff row for best precision.
  let bestPos = null;
  for (const row of data.results) {
    if (!isPlain(row)) continue;
    const rawDiff = Number(row.rawDiff);
    const percDiff = Number(row.percDiff);
    if (Number.isFinite(rawDiff) && rawDiff > 0 && Number.isFinite(percDiff) && percDiff > 0) {
      if (!bestPos || percDiff > bestPos.percDiff) bestPos = { rawDiff, percDiff };
    }
  }
  const baseline = bestPos ? Math.round(bestPos.rawDiff / (bestPos.percDiff / 100)) : null;

  // Group rows by content (raid-myth, raid-heroic, mplus).
  const buckets = new Map(); // content -> { rawDifficulty, items: Map<itemId, { drop?, max?, vault? }> }
  const skippedLocs = new Map(); // dropLoc -> count
  let skippedRaidNoDiff = 0;
  let skippedRaidUnsupportedDiff = 0;

  for (const row of data.results) {
    if (!isPlain(row)) continue;
    const itemId = Number(row.item);
    if (!Number.isInteger(itemId) || itemId <= 0) continue;

    const dropLoc = String(row.dropLoc || '').trim();
    const dropType = String(row.dropType || '').toLowerCase();
    let content = null;
    let rawDifficulty = null;

    if (dropLoc === 'Raid') {
      // Difficulty comes from ufSettings / row.dropDifficulty — never assumed.
      const rowDiff = row.dropDifficulty !== '' && row.dropDifficulty !== undefined && row.dropDifficulty !== null
        ? row.dropDifficulty
        : ufRaid.length === 1
          ? ufRaid[0]
          : null;
      if (rowDiff === null || (!uf && row.dropDifficulty === undefined)) {
        skippedRaidNoDiff += 1;
        continue;
      }
      content = qeRaidContent(rowDiff);
      if (!content) {
        skippedRaidUnsupportedDiff += 1;
        continue;
      }
      rawDifficulty = `qe-raid-${rowDiff}`;
    } else if (dropLoc === 'Dungeon') {
      const dungDiff = row.dropDifficulty !== '' && row.dropDifficulty !== undefined && row.dropDifficulty !== null
        ? row.dropDifficulty
        : uf?.dungeon ?? null;
      content = 'mplus';
      rawDifficulty = dungDiff !== null ? `qe-dungeon-${dungDiff}` : null;
    } else {
      const label = dropLoc || 'Other';
      skippedLocs.set(label, (skippedLocs.get(label) ?? 0) + 1);
      continue;
    }

    const levelKey = dropType === 'drop' ? 'drop' : dropType === 'max' ? 'max' : dropType === 'bonus' ? 'vault' : null;
    if (!levelKey) continue;

    let bucket = buckets.get(content);
    if (!bucket) {
      bucket = { rawDifficulty, items: new Map() };
      buckets.set(content, bucket);
    }
    let levels = bucket.items.get(itemId);
    if (!levels) {
      levels = {};
      bucket.items.set(itemId, levels);
    }

    const rawLevel = Number(row.level);
    const ilvl = Number.isInteger(rawLevel) && rawLevel > 0 ? rawLevel : null;
    const rawDiff = Number(row.rawDiff);
    const rawPerc = Number(row.percDiff);
    const gain = Number.isFinite(rawDiff) ? Math.round(rawDiff) : 0;
    const pct = Number.isFinite(rawPerc) ? round3(rawPerc) : 0;
    const existing = levels[levelKey];
    if (!existing || gain > existing.gain || (gain === existing.gain && (ilvl ?? 0) > (existing.ilvl ?? 0))) {
      levels[levelKey] = { ilvl, gain, pct };
    }
  }

  // Look up item slots from the journal item cache for items missing from the raid
  // loot table or missing a slot in the table (M+ dungeon items, unmapped raid tier
  // pieces, or items whose details weren't populated yet) so "M+ covers it" can compare slots.
  const missingSlotIds = [];
  const seenMissing = new Set();
  for (const bucket of buckets.values()) {
    for (const itemId of bucket.items.keys()) {
      const meta = lookup.itemMeta.get(itemId);
      if ((!meta || !meta.slot) && !seenMissing.has(itemId)) {
        seenMissing.add(itemId);
        missingSlotIds.push(itemId);
      }
    }
  }
  const extraItems = {};
  if (missingSlotIds.length > 0 && journal?.items) {
    const info = await journal.items(missingSlotIds, Math.min(missingSlotIds.length, 100), 2000).catch(() => null);
    if (isPlain(info?.items)) Object.assign(extraItems, info.items);
  }

  const sharedWarnings = [];
  if (skippedLocs.size > 0) {
    const total = [...skippedLocs.values()].reduce((a, b) => a + b, 0);
    const names = [...skippedLocs.keys()].join('/');
    sharedWarnings.push(`Skipped ${total} ${names} row${total === 1 ? '' : 's'}`);
  }
  if (skippedRaidNoDiff > 0) {
    sharedWarnings.push(`Skipped ${skippedRaidNoDiff} raid row${skippedRaidNoDiff === 1 ? '' : 's'} with unknown difficulty (missing ufSettings)`);
  }
  if (skippedRaidUnsupportedDiff > 0) {
    sharedWarnings.push(`Skipped ${skippedRaidUnsupportedDiff} non-Heroic/Mythic raid row${skippedRaidUnsupportedDiff === 1 ? '' : 's'}`);
  }

  const records = [];
  for (const [content, bucket] of buckets) {
    const items = {};
    let unmappedRaidCount = 0;
    const unmatchedBosses = new Set();

    for (const [itemId, levels] of bucket.items) {
      // Primary gain/pct is `max`, falling back to `vault` then `drop` if `max` is absent.
      const primary = levels.max ?? levels.vault ?? levels.drop;
      if (!primary) continue;

      const meta = lookup.itemMeta.get(itemId);
      const extra = extraItems[itemId];
      const slot = meta?.slot || normalizeSlot(extra?.slot);

      let journalEncounterId = null;
      let encounterId = null;
      let instanceId = null;
      if (content !== 'mplus') {
        if (meta) {
          journalEncounterId = meta.journalEncounterId;
          encounterId = meta.encounterId;
          instanceId = meta.instanceId;
          if (journalEncounterId !== null && encounterId === null) {
            unmatchedBosses.add(journalEncounterId);
          }
        } else {
          // Keep unmapped raid items (e.g. class tier pieces) under "Other / tier" — never drop.
          unmappedRaidCount += 1;
        }
      }

      const track = content === 'raid-myth' ? 'Myth' : content === 'raid-heroic' ? 'Hero' : 'M+';
      items[String(itemId)] = {
        journalEncounterId,
        encounterId,
        instanceId,
        slot,
        ilvl: primary.ilvl,
        track,
        gain: primary.gain,
        pct: primary.pct,
        levels,
      };
    }

    const warnings = [...sharedWarnings];
    if (unmappedRaidCount > 0) {
      warnings.push(
        `${unmappedRaidCount} raid item${unmappedRaidCount === 1 ? '' : 's'} not in the loot table (kept under Other / tier)`,
      );
    }
    if (unmatchedBosses.size > 0) {
      warnings.push(
        `Unmatched boss (no combat-log ID): ${[...unmatchedBosses].map((id) => `#${id}`).join(', ')}`,
      );
    }

    records.push({
      key: simKey({ content, specId, targets: 'st' }),
      content,
      specId,
      targets: 'st',
      source: 'qelive',
      reportId,
      rawDifficulty: bucket.rawDifficulty,
      season,
      simmedAt,
      metric: 'hps',
      baseline,
      fightStyle,
      fightLength: null,
      enemyCount: null,
      charIlvl,
      stage: null,
      items,
      warnings,
    });
  }

  return {
    character: { name: charName, realm: charRealm },
    records,
  };
};

// ---- Sliding-window per-person rate limiter --------------------------------------------

const createWindowLimiter = ({ limit, windowMs, now }) => {
  const hits = new Map(); // discordId -> number[]
  const take = (key) => {
    const at = now();
    const prev = (hits.get(key) ?? []).filter((t) => at - t < windowMs);
    if (prev.length >= limit) {
      const oldest = prev[0];
      const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - at) / 1000));
      hits.set(key, prev);
      return { ok: false, retryAfterSec };
    }
    prev.push(at);
    hits.delete(key);
    hits.set(key, prev);
    while (hits.size > MAX_LIMITER_KEYS) hits.delete(hits.keys().next().value);
    return { ok: true };
  };
  return { take };
};

// ---- Seasons ---------------------------------------------------------------------------

/**
 * One character's sims, each with the season it ran in (`simmedAt`, not the one
 * stored at import) and `old: true` when that season is before the current one.
 * No season found counts as current.
 */
const withSeasons = (charSims, settings, at) => {
  const current = seasonAt(settings, at);
  return Object.fromEntries(
    Object.entries(charSims).map(([key, sim]) => {
      const ran = Number.isFinite(sim?.simmedAt) ? seasonAt(settings, sim.simmedAt) : null;
      const old = ran && current && ran.startAt < current.startAt;
      return [key, { ...sim, season: ran?.id ?? null, ...(old ? { old: true } : {}) }];
    }),
  );
};

// ---- Module factory --------------------------------------------------------------------

const STATUS_ORDER = { main: 0, alt: 1, inactive: 2 };

export const createLootSims = (context) => {
  const now = context.now ?? Date.now;
  const fetchImpl = context.fetchImpl ?? fetch;
  const store = context.createJsonStore('sims.json', () => ({ v: 1, sims: {} }));

  const inFlight = new Map(); // `${provider}:${reportId}` -> Promise<string>
  const importLimiter = createWindowLimiter({ limit: IMPORT_LIMIT_COUNT, windowMs: IMPORT_LIMIT_WINDOW_MS, now });
  const previewLimiter = createWindowLimiter({ limit: PREVIEW_LIMIT_COUNT, windowMs: PREVIEW_LIMIT_WINDOW_MS, now });

  const fetchSingleFlight = (source) => {
    const flightKey = `${source.provider}:${source.reportId}`;
    const existing = inFlight.get(flightKey);
    if (existing) return existing;
    const promise = fetchReportText(
      source,
      fetchImpl,
      context.fetchTimeoutMs ?? FETCH_TIMEOUT_MS,
      context.maxReportBytes ?? MAX_REPORT_BYTES,
    ).finally(() => {
      if (inFlight.get(flightKey) === promise) inFlight.delete(flightKey);
    });
    inFlight.set(flightKey, promise);
    return promise;
  };

  const requireReadyTableForQe = async (source) => {
    if (source.provider !== 'qelive') return null;
    const lookup = await buildBossLookup(context);
    if (lookup.pending > 0) {
      throw new SimError('The loot table is still loading. Try again in a few seconds', 503);
    }
    return lookup;
  };

  const fetchAndParse = async (text, prebuiltLookup = null) => {
    const source = detectReportSource(text);
    const qeLookup = prebuiltLookup ?? (await requireReadyTableForQe(source));
    const [rawText, lookup, seasonObj] = await Promise.all([
      fetchSingleFlight(source),
      qeLookup ? Promise.resolve(qeLookup) : buildBossLookup(context),
      context.currentSeason?.().catch(() => null),
    ]);
    const season = seasonObj?.id ?? null;

    if (source.provider === 'raidbots') {
      let data;
      try {
        data = JSON.parse(rawText);
      } catch {
        throw new SimError('Could not parse the Raidbots report JSON', 502);
      }
      const parsed = parseRaidbotsReport(data, { reportId: source.reportId, season, now, lookup });
      return { source, ...parsed };
    }

    const journal = context.lootJournal?.()?.journal ?? null;
    const parsed = await parseQeLiveReport(rawText, { reportId: source.reportId, season, now, lookup, journal });
    return { source, ...parsed };
  };

  const matchCharacter = (char, reportChar) => {
    if (!reportChar?.name) return false;
    if (reportChar.realm) {
      return characterKey(char.name, char.realm) === characterKey(reportChar.name, reportChar.realm);
    }
    return String(char.name || '').toLowerCase() === reportChar.name.toLowerCase();
  };

  const buildCandidates = (team, person, isOfficer, reportChar) => {
    const callerPid = context.playerOf(team, String(person.discordId ?? ''));
    const chars = isPlain(team?.chars) ? team.chars : {};
    const players = isPlain(team?.players) ? team.players : {};

    const list = [];
    for (const [cid, c] of Object.entries(chars)) {
      if (!isPlain(c) || !c.player || !own(players, c.player)) continue;
      if (!isOfficer && c.player !== callerPid) continue;
      list.push({
        cid,
        pid: c.player,
        name: String(c.name || ''),
        realm: String(c.realm || ''),
        status: c.status,
        match: matchCharacter(c, reportChar),
      });
    }
    list.sort(
      (a, b) =>
        (b.match ? 1 : 0) - (a.match ? 1 : 0) ||
        (STATUS_ORDER[a.status] ?? 3) - (STATUS_ORDER[b.status] ?? 3) ||
        a.name.localeCompare(b.name),
    );
    return {
      callerPid,
      candidates: list.map(({ status: _status, ...rest }) => rest),
    };
  };

  const isLinkedInMembers = (discordId, reportChar) => {
    if (!reportChar?.name || !context.members?.charactersOf) return false;
    const linked = context.members.charactersOf(String(discordId ?? ''));
    if (!Array.isArray(linked)) return false;
    const targetKey = reportChar.realm ? characterKey(reportChar.name, reportChar.realm) : null;
    return linked.some((c) => {
      if (targetKey && c.realm) return characterKey(c.name, c.realm) === targetKey;
      return String(c.name || '').toLowerCase() === reportChar.name.toLowerCase();
    });
  };

  const readJsonBody = async (req, io) => {
    try {
      const body = await io.readBody(req, 16 * 1024);
      return isPlain(body) ? body : {};
    } catch (error) {
      throw new SimError(error?.expose ? error.message : 'Invalid request body', error?.status || 400);
    }
  };

  const handle = async (req, res, rest, io) => {
    if ((await io.can?.('lootView')) !== true) {
      return io.fail(res, 403, 'Your Discord role cannot view Loot');
    }
    const isOfficer = (await io.can?.('lootEdit')) === true;

    try {
      // GET /loot/sims
      if (rest.length === 0 && req.method === 'GET') {
        if (isOfficer) {
          return io.json(res, 200, { sims: await simsOf() });
        }
        const team = await context.team();
        const callerPid = context.playerOf(team, String(io.person.discordId ?? ''));
        const mine = Object.entries(isPlain(team?.chars) ? team.chars : {})
          .filter(([, c]) => callerPid && isPlain(c) && c.player === callerPid)
          .map(([cid]) => cid);
        return io.json(res, 200, { sims: await simsOf(mine) });
      }

      // POST /loot/sims/preview
      if (rest.length === 1 && rest[0] === 'preview' && req.method === 'POST') {
        const body = await readJsonBody(req, io);
        // Validate input before consuming a preview slot.
        const detected = detectReportSource(body.text);
        const qeLookup = await requireReadyTableForQe(detected);
        const rate = previewLimiter.take(String(io.person.discordId ?? ''));
        if (!rate.ok) {
          return io.fail(res, 429, `Too many sim previews — try again in ${rate.retryAfterSec}s`);
        }

        const { source, character, records } = await fetchAndParse(body.text, qeLookup);
        const team = await context.team();
        const { candidates } = buildCandidates(team, io.person, isOfficer, character);
        const problems = [];

        if (records.length === 0) {
          problems.push('No supported Mythic, Heroic, or Mythic+ items were found in this report');
        }
        const hasMatch = candidates.some((c) => c.match);
        if (!isOfficer) {
          if (candidates.length === 0 || (!hasMatch && isLinkedInMembers(io.person.discordId, character))) {
            problems.push('Add this character to your Roster card first');
          }
        } else if (candidates.length === 0) {
          problems.push('No characters are on the roster yet');
        }

        return io.json(res, 200, {
          provider: source.provider,
          reportId: source.reportId,
          records,
          candidates,
          problems,
        });
      }

      // POST /loot/sims/import
      if (rest.length === 1 && rest[0] === 'import' && req.method === 'POST') {
        const body = await readJsonBody(req, io);
        const detected = detectReportSource(body.text);
        const cid = body.cid;
        if (!charIdOk(cid)) {
          throw new SimError('Pick a character on the roster first');
        }

        const team = await context.team();
        const char = own(team?.chars, cid);
        const player = char?.player ? own(team?.players, char.player) : null;
        if (!char || !player) {
          throw new SimError("That character isn't on the roster", 404);
        }
        if (!isOfficer) {
          const callerPid = context.playerOf(team, String(io.person.discordId ?? ''));
          if (!callerPid || char.player !== callerPid) {
            throw new SimError('You can only import sims for your own characters', 403);
          }
        }

        const qeLookup = await requireReadyTableForQe(detected);
        const rate = importLimiter.take(String(io.person.discordId ?? ''));
        if (!rate.ok) {
          return io.fail(res, 429, `You can import at most ${IMPORT_LIMIT_COUNT} sims every 10 minutes — try again in ${rate.retryAfterSec}s`);
        }

        const { source, records } = await fetchAndParse(body.text, qeLookup);
        if (records.length === 0) {
          throw new SimError('No supported Mythic, Heroic, or Mythic+ items were found in this report');
        }

        const importedAt = now();
        const by = String(io.person.discordId ?? '');
        const byName = String(io.person.userName ?? '');
        const fullRecords = records.map((rec) => ({
          cid,
          ...rec,
          ilvlRule: ILVL_RULE,
          importedAt,
          by,
          byName,
        }));

        // All-or-nothing save in one atomic store update.
        await store.update((stored) => {
          const sims = isPlain(stored?.sims) ? stored.sims : {};
          const charSims = isPlain(sims[cid]) ? { ...sims[cid] } : {};
          for (const rec of fullRecords) charSims[rec.key] = rec;
          return { v: 1, sims: { ...sims, [cid]: charSims } };
        });

        const saved = fullRecords.map((r) => r.key);
        context.audit?.append?.({
          by,
          byName,
          action: 'loot.sim.import',
          target: cid,
          detail: { provider: source.provider, reportId: source.reportId, keys: saved },
        });
        const owners = typeof player.discordId === 'string' && player.discordId ? [player.discordId] : [];
        await context.notify('lootSims', { cid }, owners);

        return io.json(res, 200, { saved });
      }

      // DELETE /loot/sims/:cid/:key
      if (rest.length === 2 && req.method === 'DELETE') {
        const [cid, key] = rest;
        if (!charIdOk(cid) || !parseSimKey(key)) {
          throw new SimError('Invalid character or sim key');
        }
        const team = await context.team();
        const char = own(team?.chars, cid);
        const player = char?.player ? own(team?.players, char.player) : null;
        if (!isOfficer) {
          const callerPid = context.playerOf(team, String(io.person.discordId ?? ''));
          if (!callerPid || !char || char.player !== callerPid) {
            throw new SimError('You can only delete sims for your own characters', 403);
          }
        }

        let deleted = false;
        await store.update((stored) => {
          const sims = isPlain(stored?.sims) ? stored.sims : {};
          if (!isPlain(sims[cid]) || !Object.hasOwn(sims[cid], key)) return stored;
          deleted = true;
          const nextChar = { ...sims[cid] };
          delete nextChar[key];
          const nextSims = { ...sims };
          if (Object.keys(nextChar).length === 0) delete nextSims[cid];
          else nextSims[cid] = nextChar;
          return { v: 1, sims: nextSims };
        });

        if (deleted) {
          context.audit?.append?.({
            by: String(io.person.discordId ?? ''),
            byName: String(io.person.userName ?? ''),
            action: 'loot.sim.delete',
            target: `${cid}/${key}`,
            detail: { cid, key },
          });
          const owners = typeof player?.discordId === 'string' && player.discordId ? [player.discordId] : [];
          await context.notify('lootSims', { cid }, owners);
        }

        return io.json(res, 200, { deleted });
      }

      return io.fail(res, 404, 'Unknown API route');
    } catch (error) {
      if (error instanceof SimError) {
        return io.fail(res, error.status, error.message);
      }
      context.log?.(`[loot-sims] ${error?.message || error}`);
      return io.fail(res, 500, 'Sim request failed');
    }
  };

  /**
   * `{ [cid]: { [simKey]: SimRecord } }` for the requested roster character ids
   * (or all characters if `cids` is null/undefined), with their seasons (see
   * `withSeasons`). No permission check inside; callers enforce access.
   */
  const simsOf = async (cids = null) => {
    const [stored, settings] = await Promise.all([store.read(), context.settings()]);
    const all = isPlain(stored?.sims) ? stored.sims : {};
    const at = now();
    const out = {};
    for (const cid of cids ?? Object.keys(all)) {
      if (Object.hasOwn(all, cid) && isPlain(all[cid])) {
        out[cid] = withSeasons(all[cid], settings, at);
      }
    }
    return out;
  };

  /** Save a sim the server ran (simc-queue.mjs). False: `may(stored sim)` said it stays. */
  const saveOwn = async (record, may) => {
    const { cid, key } = record;
    let saved = false;
    await store.update((stored) => {
      const sims = isPlain(stored?.sims) ? stored.sims : {};
      const charSims = isPlain(sims[cid]) ? sims[cid] : {};
      if (!may(own(charSims, key))) return stored;
      saved = true;
      return { v: 1, sims: { ...sims, [cid]: { ...charSims, [key]: record } } };
    });
    if (!saved) return false;
    context.audit?.append?.({ by: record.by, byName: record.byName, action: 'loot.sim.own', target: cid, detail: { keys: [key] } });
    const team = await context.team();
    const id = own(team?.players, own(team?.chars, cid)?.player)?.discordId;
    await context.notify('lootSims', { cid }, typeof id === 'string' && id ? [id] : []);
    return true;
  };

  return {
    handle,
    flush: () => store.flush(),
    saveOwn,
    simsOf,
  };
};
