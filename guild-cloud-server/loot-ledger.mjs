// [RoomFortyRecorder] Loot ledger (wave 5): who got what, from
// RCLootCouncil exports and hand entries, kept in <storage>/loot/ledger.json.
//
// Contract: docs/Loot.md "Ledger", mirrored in src/renderer/loot/model.ts.
//
//   GET    /loot/ledger               ?season=<sid>; own rows (lootView), everyone's (lootEdit)
//   POST   /loot/ledger/preview       { text } RCLC JSON export -> rows, matches, warnings (lootEdit)
//   POST   /loot/ledger/import        { text } -> saved, deduped on RCLC id (lootEdit);
//                                     { source: 'toolkit', awards, undone? } -> deduped on rfAwardId
//                                     (wave 6); `undone` ids remove their row and stay gone
//   POST   /loot/ledger/entry         a hand entry or a fix (lootEdit)
//   DELETE /loot/ledger/entry/:id     (lootEdit)

import crypto from 'node:crypto';
import {
  KINDS,
  SYSTEM_KINDS,
  charIdOk,
  kindOf,
  responseKey,
  seasonAt,
} from './loot.mjs';
import { characterKey } from './members.mjs';

const MAX_IMPORT_BYTES = 4 * 1024 * 1024; // 4 MB RCLC export cap
const MAX_IMPORT_ROWS = 10000;
const MAX_LEDGER_ROWS = 50000;
const PREVIEW_SAMPLE_LIMIT = 25;
const ROW_ID = /^[A-Za-z0-9_-]{1,64}$/;
const SEASON_ID = /^s[a-z0-9]{2,20}$/;

const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const own = (v, k) => (isPlain(v) && Object.hasOwn(v, k) ? v[k] : undefined);
const norm = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const cleanText = (v, max) =>
  String(v ?? '')
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
    .trim()
    .slice(0, max);

class LedgerError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

// ---- RCLC helpers ----------------------------------------------------------------------

/**
 * Parse RCLC `instance` string (`<raid>-<difficulty>`, optionally with
 * ` - Flexible Raiding`, or empty difficulty like `Eastern Kingdoms-`)
 * into a WoW difficulty id (16 Mythic, 15 Heroic, 14 Normal, 17 LFR) or null.
 */
export const difficultyFromInstance = (instance) => {
  const raw = String(instance ?? '').trim();
  if (!raw) return null;
  const cleaned = raw.replace(/\s*-\s*flexible raiding$/i, '').trim();
  const dash = cleaned.lastIndexOf('-');
  if (dash < 0) return null;
  const suffix = cleaned.slice(dash + 1).trim().toLowerCase();
  if (!suffix) return null;
  if (suffix === 'mythic') return 16;
  if (suffix === 'heroic') return 15;
  if (suffix === 'normal') return 14;
  if (suffix === 'lfr' || suffix === 'looking for raid' || suffix === 'raid finder') return 17;
  return null;
};

/** Split RCLC `Name-Realm` into `{ name, realm }`. */
export const splitPlayerName = (player) => {
  const s = cleanText(player, 80);
  if (!s) return { name: '', realm: '' };
  const idx = s.indexOf('-');
  if (idx < 0) return { name: s.slice(0, 40), realm: '' };
  return {
    name: s.slice(0, idx).trim().slice(0, 40),
    realm: s.slice(idx + 1).trim().slice(0, 40),
  };
};

/** Parse RCLC `servertime` (string epoch seconds) or fallback to `date` + `time`. */
export const parseRclcTime = (row) => {
  const sec = Number(row?.servertime);
  if (Number.isFinite(sec) && sec > 0 && sec < 4102444800) {
    return Math.trunc(sec * 1000);
  }
  const dateStr = String(row?.date ?? '').trim().replace(/\//g, '-');
  const timeStr = String(row?.time ?? '').trim() || '00:00:00';
  if (dateStr) {
    const ms = Date.parse(`${dateStr}T${timeStr}Z`);
    if (Number.isFinite(ms) && ms >= 0 && ms <= 4102444800000) return ms;
  }
  return null;
};

// Blizzard's normalized realm (GetNormalizedRealmName, RCLC and RoomForty_Loot
// `Name-Realm`) drops hyphens too: `Azjol-Nerub` arrives as `AzjolNerub`.
const compactKey = (name, realm) => characterKey(name, String(realm ?? '').replace(/-/g, ''));

const buildRosterMatcher = (team) => {
  const byKey = new Map(); // characterKey(name, realm) and its hyphen-free form -> cid
  const byName = new Map(); // lower(name) -> cid[] (fallback only when unique & realm empty)
  for (const [cid, c] of Object.entries(isPlain(team?.chars) ? team.chars : {})) {
    if (!isPlain(c) || !c.name) continue;
    const key = characterKey(c.name, c.realm);
    if (!byKey.has(key)) byKey.set(key, cid);
    const compact = compactKey(c.name, c.realm);
    if (!byKey.has(compact)) byKey.set(compact, cid);
    const lname = String(c.name).toLowerCase();
    const list = byName.get(lname) ?? [];
    list.push(cid);
    byName.set(lname, list);
  }
  return (name, realm) => {
    if (!name) return null;
    if (realm) {
      const hit = byKey.get(characterKey(name, realm)) ?? byKey.get(compactKey(name, realm));
      if (hit) return hit;
    }
    const candidates = byName.get(name.toLowerCase());
    if (!realm && candidates && candidates.length === 1) return candidates[0];
    return null;
  };
};

const buildBossMatcher = async (context) => {
  const byBossName = new Map(); // norm(bossName) -> encounterId
  const byItemId = new Map(); // itemId -> { encounterId, bossName }

  const tableData = await context.table?.().catch(() => null);
  for (const raid of tableData?.raids ?? []) {
    for (const boss of raid.bosses ?? []) {
      if (boss.name && Number.isInteger(boss.encounterId)) {
        byBossName.set(norm(boss.name), boss.encounterId);
      }
      for (const it of boss.items ?? []) {
        if (Number.isInteger(it?.id) && !byItemId.has(it.id)) {
          byItemId.set(it.id, {
            encounterId: Number.isInteger(boss.encounterId) ? boss.encounterId : null,
            bossName: boss.name || '',
          });
        }
      }
    }
  }

  const lj = context.lootJournal?.();
  const zone = await lj?.season?.zone?.().catch(() => null);
  for (const e of zone?.encounters ?? []) {
    if (e?.name && Number.isInteger(e.id) && !byBossName.has(norm(e.name))) {
      byBossName.set(norm(e.name), e.id);
    }
  }

  const resolve = (bossName, itemId) => {
    const clean = String(bossName || '').trim();
    if (clean && clean.toLowerCase() !== 'unknown') {
      const hit = byBossName.get(norm(clean));
      if (Number.isInteger(hit)) return hit;
    }
    const fromItem = byItemId.get(itemId);
    return fromItem?.encounterId ?? null;
  };
  /** The name of the boss the item drops from, when that is this encounter. */
  resolve.nameOf = (encounterId, itemId) => {
    const fromItem = byItemId.get(itemId);
    return fromItem && fromItem.encounterId === encounterId ? fromItem.bossName : '';
  };
  return resolve;
};

const sortRows = (rows) =>
  rows.sort((a, b) => b.at - a.at || a.id.localeCompare(b.id));

// ---- RCLC export parser ----------------------------------------------------------------

/**
 * Parse an RCLootCouncil JSON export string into normalized LedgerRows + summary.
 */
export const parseRclcExport = async (text, { existingIds, settings, team, seasonAt, resolveBoss, by }) => {
  if (typeof text !== 'string' || !text.trim()) {
    throw new LedgerError('Paste an RCLootCouncil JSON export first');
  }
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new LedgerError('That does not look like valid JSON');
  }
  if (!Array.isArray(raw)) {
    throw new LedgerError('Expected a JSON array from RCLootCouncil');
  }
  if (raw.length === 0) {
    throw new LedgerError('The RCLootCouncil export has no entries');
  }
  if (raw.length > MAX_IMPORT_ROWS) {
    throw new LedgerError(`An import can have at most ${MAX_IMPORT_ROWS} rows`);
  }

  const matchCid = buildRosterMatcher(team);
  const responsesMap = isPlain(settings?.responses) ? settings.responses : {};
  const seenInBatch = new Set();

  const rows = [];
  const unmatchedPlayers = new Set();
  const unknownResponses = new Set();
  let duplicateCount = 0;
  let skippedInvalid = 0;
  let matchedCount = 0;

  for (const entry of raw) {
    if (!isPlain(entry)) {
      skippedInvalid += 1;
      continue;
    }
    const id = cleanText(entry.id, 64);
    const itemId = Number(entry.itemID);
    const at = parseRclcTime(entry);
    const { name, realm } = splitPlayerName(entry.player);
    if (!id || !ROW_ID.test(id) || !Number.isInteger(itemId) || itemId <= 0 || at === null || !name) {
      skippedInvalid += 1;
      continue;
    }

    if (seenInBatch.has(id)) {
      duplicateCount += 1;
      continue;
    }
    seenInBatch.add(id);

    const isDup = existingIds.has(id);
    if (isDup) duplicateCount += 1;

    const cid = matchCid(name, realm);
    if (cid) matchedCount += 1;
    else unmatchedPlayers.add(realm ? `${name}-${realm}` : name);

    const response = cleanText(entry.response, 80);
    const responseId = cleanText(entry.responseID, 40);
    const sysKind = SYSTEM_KINDS[responseId.toUpperCase()];
    const rKey = responseKey(response);
    const kind = kindOf({ response, responseID: responseId }, responsesMap);
    const unmapped = Boolean(!sysKind && response && !own(responsesMap, rKey));
    if (unmapped) unknownResponses.add(response);

    const instance = cleanText(entry.instance, 120);
    const bossName = cleanText(entry.boss, 80);
    const difficultyId = difficultyFromInstance(instance);
    const encounterId = resolveBoss(bossName, itemId);
    // eslint-disable-next-line no-await-in-loop -- fast in-memory lookup
    const seasonObj = await seasonAt(at);
    const note = cleanText(entry.note, 200);

    rows.push({
      id,
      at,
      season: seasonObj?.id ?? null,
      cid,
      name,
      realm,
      itemId,
      itemName: cleanText(entry.itemName, 120) || `Item #${itemId}`,
      ilvl: null,
      encounterId,
      bossName,
      instance,
      difficultyId,
      response,
      responseId,
      kind,
      ...(unmapped ? { unmapped } : {}),
      ...(note ? { note } : {}),
      source: 'rclc',
      by,
    });
  }

  sortRows(rows);

  const warnings = [];
  if (skippedInvalid > 0) {
    warnings.push(`Skipped ${skippedInvalid} malformed row${skippedInvalid === 1 ? '' : 's'}`);
  }
  if (unmatchedPlayers.size > 0) {
    const sample = [...unmatchedPlayers].sort().slice(0, 6).join(', ');
    const more = unmatchedPlayers.size > 6 ? ` (+${unmatchedPlayers.size - 6} more)` : '';
    warnings.push(
      `${unmatchedPlayers.size} player${unmatchedPlayers.size === 1 ? '' : 's'} not matched to the roster (kept with no character link): ${sample}${more}`,
    );
  }
  if (unknownResponses.size > 0) {
    warnings.push(
      `Unknown response${unknownResponses.size === 1 ? '' : 's'} mapped to Other (edit in Loot settings): ${[...unknownResponses].sort().join(', ')}`,
    );
  }

  const newCount = rows.filter((r) => !existingIds.has(r.id)).length;
  return {
    rows,
    total: rows.length,
    newCount,
    duplicateCount,
    matchedCount,
    unmatchedPlayers: [...unmatchedPlayers].sort(),
    unknownResponses: [...unknownResponses].sort(),
    warnings,
  };
};

// ---- Toolkit award parser (wave 6) ---------------------------------------------------------

const MAX_TOOLKIT_AWARDS = 2000;
const RF_AWARD_ID = /^[A-Za-z0-9_-]{8,61}$/;
const DIFFICULTY_IDS = [14, 15, 16, 17];
const MAX_UNDONE_IDS = 500;

/** The award ids of a Toolkit import's `undone` list; anything that is not an id is skipped. */
const parseUndone = (undone) => {
  if (undone === undefined) return [];
  if (!Array.isArray(undone)) throw new LedgerError('Expected a list of undone award ids');
  if (undone.length > MAX_UNDONE_IDS) throw new LedgerError(`An import can have at most ${MAX_UNDONE_IDS} undone awards`);
  return [...new Set(undone.filter((id) => typeof id === 'string' && RF_AWARD_ID.test(id)))];
};

/** The ledger row id of a RoomForty_Loot award (never collides with RCLC's numeric ids). */
export const toolkitRowId = (rfAwardId) => `rf-${rfAwardId}`;

/**
 * Parse awards the Toolkit read from the addon's SavedVariables
 * (`RoomFortyDB.lootAwards`) into LedgerRows + the same summary as
 * parseRclcExport. Deduped on `rfAwardId`. Contract: docs/AddonSync.md.
 */
export const parseToolkitAwards = async (awards, { existingIds, settings, team, seasonAt, resolveBoss, by }) => {
  if (!Array.isArray(awards)) throw new LedgerError('Expected a list of RoomForty loot awards');
  if (awards.length === 0) throw new LedgerError('There are no loot awards to import');
  if (awards.length > MAX_TOOLKIT_AWARDS) throw new LedgerError(`An import can have at most ${MAX_TOOLKIT_AWARDS} awards`);

  const matchCid = buildRosterMatcher(team);
  const responsesMap = isPlain(settings?.responses) ? settings.responses : {};
  const seenInBatch = new Set();
  const rows = [];
  const unmatchedPlayers = new Set();
  const unknownResponses = new Set();
  let duplicateCount = 0;
  let skippedInvalid = 0;
  let matchedCount = 0;

  for (const award of awards) {
    const rfAwardId = isPlain(award) && typeof award.rfAwardId === 'string' ? award.rfAwardId : '';
    const itemId = Number(award?.itemId);
    const at = Number(award?.at);
    const { name, realm } = splitPlayerName(award?.player);
    if (
      !RF_AWARD_ID.test(rfAwardId) ||
      !Number.isInteger(itemId) ||
      itemId <= 0 ||
      !Number.isInteger(at) ||
      at <= 0 ||
      at > 4102444800000 ||
      !name
    ) {
      skippedInvalid += 1;
      continue;
    }
    const id = toolkitRowId(rfAwardId);
    if (seenInBatch.has(id)) {
      duplicateCount += 1;
      continue;
    }
    seenInBatch.add(id);
    if (existingIds.has(id)) duplicateCount += 1;

    const cid = matchCid(name, realm);
    if (cid) matchedCount += 1;
    else unmatchedPlayers.add(realm ? `${name}-${realm}` : name);

    const response = cleanText(award.response, 80);
    const responseId = cleanText(award.responseId, 40);
    const kind = kindOf({ response, responseID: responseId }, responsesMap);
    const unmapped = Boolean(!SYSTEM_KINDS[responseId.toUpperCase()] && response && !own(responsesMap, responseKey(response)));
    if (unmapped) unknownResponses.add(response);
    const givenBoss = cleanText(award.bossName, 80);
    const givenEncounter = Number(award.encounterId);
    const encounterId = Number.isInteger(givenEncounter) && givenEncounter > 0 ? givenEncounter : resolveBoss(givenBoss, itemId);
    const bossName = givenBoss || (encounterId ? resolveBoss.nameOf(encounterId, itemId) : '');
    const givenDifficulty = Number(award.difficultyId);
    const difficultyId = DIFFICULTY_IDS.includes(givenDifficulty) ? givenDifficulty : null;
    const ilvl = Number(award.ilvl);
    // eslint-disable-next-line no-await-in-loop -- fast in-memory lookup
    const seasonObj = await seasonAt(at);
    const note = cleanText(award.note, 200);

    rows.push({
      id,
      at,
      season: seasonObj?.id ?? null,
      cid,
      name,
      realm,
      itemId,
      itemName: cleanText(award.itemName, 120) || `Item #${itemId}`,
      ilvl: Number.isInteger(ilvl) && ilvl > 0 && ilvl <= 2000 ? ilvl : null,
      encounterId: encounterId ?? null,
      bossName,
      instance: cleanText(award.instance, 120),
      difficultyId,
      response,
      responseId,
      kind,
      ...(unmapped ? { unmapped } : {}),
      ...(note ? { note } : {}),
      source: 'toolkit',
      by,
    });
  }

  sortRows(rows);
  const warnings = [];
  if (skippedInvalid > 0) warnings.push(`Skipped ${skippedInvalid} malformed award${skippedInvalid === 1 ? '' : 's'}`);
  if (unmatchedPlayers.size > 0) {
    const sample = [...unmatchedPlayers].sort().slice(0, 6).join(', ');
    const more = unmatchedPlayers.size > 6 ? ` (+${unmatchedPlayers.size - 6} more)` : '';
    warnings.push(
      `${unmatchedPlayers.size} player${unmatchedPlayers.size === 1 ? '' : 's'} not matched to the roster (kept with no character link): ${sample}${more}`,
    );
  }
  if (unknownResponses.size > 0) {
    warnings.push(
      `Unknown response${unknownResponses.size === 1 ? '' : 's'} mapped to Other (edit in Loot settings): ${[...unknownResponses].sort().join(', ')}`,
    );
  }
  return {
    rows,
    total: rows.length,
    newCount: rows.filter((r) => !existingIds.has(r.id)).length,
    duplicateCount,
    matchedCount,
    unmatchedPlayers: [...unmatchedPlayers].sort(),
    unknownResponses: [...unknownResponses].sort(),
    warnings,
  };
};

// A row imported with an answer that wasn't mapped yet (`unmapped`) follows that
// answer's mapping once an officer adds one. Every other row stays as saved.
const shownKind = (r, responses) =>
  r.unmapped === true
    ? kindOf({ response: r.response, responseID: r.responseId }, isPlain(responses) ? responses : {})
    : r.kind;

// ---- Hand entry validation -------------------------------------------------------------

const validateManualEntry = (body, { existing, team, settings, now, by }) => {
  if (!isPlain(body)) throw new LedgerError('Expected a ledger entry');

  let id = existing ? existing.id : null;
  if (!id) {
    if (body.id !== undefined && body.id !== null && body.id !== '') {
      if (typeof body.id !== 'string' || !ROW_ID.test(body.id)) {
        throw new LedgerError('Invalid ledger entry ID');
      }
      id = body.id;
    } else {
      id = `m${Math.trunc(now() / 1000)}-${crypto.randomBytes(4).toString('hex')}`;
    }
  }

  const at = body.at === undefined || body.at === null ? (existing?.at ?? now()) : Number(body.at);
  if (!Number.isInteger(at) || at < 0 || at > 4102444800000) {
    throw new LedgerError('Award time must be a valid date');
  }

  let cid = body.cid === undefined ? (existing?.cid ?? null) : body.cid;
  if (cid === '') cid = null;
  // The row's own character has left the roster: keep the row editable.
  if (cid !== null && cid === existing?.cid && !own(team?.chars, cid)) cid = null;
  if (cid !== null && !charIdOk(cid)) {
    throw new LedgerError('Invalid character ID');
  }
  const rosterChar = cid ? own(team?.chars, cid) : null;
  if (cid !== null && !rosterChar) {
    throw new LedgerError("That character isn't on the roster");
  }

  const name = cleanText(body.name ?? rosterChar?.name ?? existing?.name ?? '', 40);
  if (!name) throw new LedgerError('A player name is required');
  const realm = cleanText(body.realm ?? rosterChar?.realm ?? existing?.realm ?? '', 40);

  const itemId = Number(body.itemId ?? existing?.itemId);
  if (!Number.isInteger(itemId) || itemId <= 0 || itemId > 999999999) {
    throw new LedgerError('An item ID must be a positive whole number');
  }
  const itemName = cleanText(body.itemName ?? existing?.itemName ?? '', 120);
  if (!itemName) throw new LedgerError('An item name is required');

  let ilvl = body.ilvl === undefined ? (existing?.ilvl ?? null) : body.ilvl;
  if (ilvl === '' || ilvl === null) ilvl = null;
  else {
    ilvl = Number(ilvl);
    if (!Number.isInteger(ilvl) || ilvl < 1 || ilvl > 2000) {
      throw new LedgerError('Item level must be a whole number between 1 and 2000');
    }
  }

  let encounterId = body.encounterId === undefined ? (existing?.encounterId ?? null) : body.encounterId;
  if (encounterId === '' || encounterId === null) encounterId = null;
  else {
    encounterId = Number(encounterId);
    if (!Number.isInteger(encounterId) || encounterId < 1 || encounterId > 99999999) {
      throw new LedgerError('Encounter ID must be a positive whole number');
    }
  }

  let difficultyId = body.difficultyId === undefined ? (existing?.difficultyId ?? null) : body.difficultyId;
  if (difficultyId === '' || difficultyId === null) difficultyId = null;
  else {
    difficultyId = Number(difficultyId);
    if (!Number.isInteger(difficultyId) || difficultyId < 1 || difficultyId > 300) {
      throw new LedgerError('Difficulty ID must be a valid number or empty');
    }
  }

  const bossName = cleanText(body.bossName ?? existing?.bossName ?? '', 80);
  const instance = cleanText(body.instance ?? existing?.instance ?? '', 120);
  const response = cleanText(body.response ?? existing?.response ?? '', 80);
  const responseId = cleanText(body.responseId ?? existing?.responseId ?? '', 40);

  // A kind changed from what the officer was shown stays as set.
  const unmapped = existing?.unmapped === true && (!body.kind || body.kind === shownKind(existing, settings.responses));

  let kind = body.kind ?? existing?.kind;
  if (!kind) {
    kind = kindOf({ response, responseID: responseId }, settings.responses);
  }
  if (!KINDS.includes(kind)) {
    throw new LedgerError(`Kind must be one of ${KINDS.join(', ')}`);
  }

  const season = seasonAt(settings, at)?.id ?? null;
  const note = cleanText(body.note ?? existing?.note ?? '', 200);

  const source = existing
    ? existing.source
    : body.source === 'toolkit'
      ? 'toolkit'
      : 'manual';

  return {
    id,
    at,
    season,
    cid,
    name,
    realm,
    itemId,
    itemName,
    ilvl,
    encounterId,
    bossName,
    instance,
    difficultyId,
    response,
    responseId,
    kind,
    ...(unmapped ? { unmapped } : {}),
    ...(note ? { note } : {}),
    source,
    by,
  };
};

// ---- Module factory --------------------------------------------------------------------

export const createLootLedger = (context) => {
  const now = context.now ?? Date.now;
  const store = context.createJsonStore('ledger.json', () => ({ v: 1, rows: {}, deleted: {} }));

  const ownersOfCids = (team, cids) => {
    const out = new Set();
    for (const cid of cids) {
      const char = cid ? own(team?.chars, cid) : null;
      const player = char?.player ? own(team?.players, char.player) : null;
      if (typeof player?.discordId === 'string' && player.discordId) out.add(player.discordId);
    }
    return [...out];
  };

  /**
   * Ledger rows for a season (or all rows if `season === 'all'` or no season is configured).
   * Buckets by `seasonAt(settings, r.at)` and links unlinked (`cid === null`) rows against
   * the current roster at read time so adding/editing seasons or claiming characters never
   * strands old rows. No permission check inside; callers enforce access.
   */
  const rowsOf = async (season = undefined, { settings: preSettings, team: preTeam } = {}) => {
    const [stored, settings, team] = await Promise.all([
      store.read(),
      preSettings ? Promise.resolve(preSettings) : context.settings(),
      preTeam ? Promise.resolve(preTeam) : context.team(),
    ]);
    const map = isPlain(stored?.rows) ? stored.rows : {};
    const matchCid = buildRosterMatcher(team);
    const resolved = [];
    for (const r of Object.values(map)) {
      if (!isPlain(r)) continue;
      const liveSeason = seasonAt(settings, r.at)?.id ?? null;
      // A row whose character left the roster is matched by name again.
      const liveCid = r.cid && own(team?.chars, r.cid) ? r.cid : matchCid(r.name, r.realm);
      const liveKind = shownKind(r, settings?.responses);
      if (liveSeason !== r.season || liveCid !== r.cid || liveKind !== r.kind) {
        resolved.push({ ...r, season: liveSeason, cid: liveCid, kind: liveKind });
      } else {
        resolved.push(r);
      }
    }
    if (season === 'all') return sortRows(resolved);
    const target = season === undefined ? seasonAt(settings, now())?.id ?? null : season;
    const filtered = target === null ? resolved : resolved.filter((r) => r.season === target);
    return sortRows(filtered);
  };

  const readJsonBody = async (req, io, maxBytes) => {
    try {
      const body = await io.readBody(req, maxBytes);
      return isPlain(body) ? body : {};
    } catch (error) {
      throw new LedgerError(error?.expose ? error.message : 'Invalid request body', error?.status || 400);
    }
  };

  const knownRclcIds = (stored) => {
    const ids = new Set(Object.keys(isPlain(stored?.rows) ? stored.rows : {}));
    if (isPlain(stored?.deleted)) {
      for (const id of Object.keys(stored.deleted)) ids.add(id);
    }
    return ids;
  };

  /** `{ text }` is an RCLC export; `{ source: 'toolkit', awards }` is RoomForty_Loot's. */
  const parseImport = (body, options) =>
    body.source === 'toolkit' ? parseToolkitAwards(body.awards, options) : parseRclcExport(body.text, options);

  const handle = async (req, res, rest, io) => {
    if ((await io.can?.('lootView')) !== true) {
      return io.fail(res, 403, 'Your Discord role cannot view Loot');
    }
    const isOfficer = (await io.can?.('lootEdit')) === true;

    try {
      // GET /loot/ledger?season=<sid|all>
      if (rest.length === 0 && req.method === 'GET') {
        const param = io.url?.searchParams?.get('season');
        const [settings, team] = await Promise.all([context.settings(), context.team()]);
        let resolvedSeason = null;
        let rows;
        if (param === 'all') {
          resolvedSeason = null;
          rows = await rowsOf('all', { settings, team });
        } else if (param) {
          if (!SEASON_ID.test(param)) throw new LedgerError('Invalid season ID');
          resolvedSeason = param;
          rows = await rowsOf(param, { settings, team });
        } else {
          resolvedSeason = seasonAt(settings, now())?.id ?? null;
          rows = await rowsOf(resolvedSeason, { settings, team });
        }

        if (!isOfficer) {
          const callerPid = context.playerOf(team, String(io.person.discordId ?? ''));
          const myCids = new Set();
          if (callerPid && isPlain(team?.chars)) {
            for (const [cid, c] of Object.entries(team.chars)) {
              if (isPlain(c) && c.player === callerPid) myCids.add(cid);
            }
          }
          rows = rows.filter((r) => r.cid !== null && myCids.has(r.cid));
        }

        return io.json(res, 200, { season: resolvedSeason, rows });
      }

      // All remaining routes require lootEdit.
      if (!isOfficer) {
        return io.fail(res, 403, 'Only officers can change the loot ledger');
      }

      // POST /loot/ledger/preview
      if (rest.length === 1 && rest[0] === 'preview' && req.method === 'POST') {
        const body = await readJsonBody(req, io, MAX_IMPORT_BYTES);
        const [stored, settings, team, resolveBoss] = await Promise.all([
          store.read(),
          context.settings(),
          context.team(),
          buildBossMatcher(context),
        ]);
        const existingIds = knownRclcIds(stored);
        const result = await parseImport(body, {
          existingIds,
          settings,
          team,
          seasonAt: context.seasonAt,
          resolveBoss,
          by: String(io.person.discordId ?? ''),
        });
        return io.json(res, 200, {
          ...result,
          rows: result.rows.slice(0, PREVIEW_SAMPLE_LIMIT),
        });
      }

      // POST /loot/ledger/import
      if (rest.length === 1 && rest[0] === 'import' && req.method === 'POST') {
        const body = await readJsonBody(req, io, MAX_IMPORT_BYTES);
        const [stored, settings, team, resolveBoss] = await Promise.all([
          store.read(),
          context.settings(),
          context.team(),
          buildBossMatcher(context),
        ]);
        const existingIds = knownRclcIds(stored);
        const by = String(io.person.discordId ?? '');
        const byName = String(io.person.userName ?? '');
        const toolkit = body.source === 'toolkit';
        const undone = toolkit ? parseUndone(body.undone) : [];
        // A call may carry only undone ids, with no awards to parse.
        const parsed =
          toolkit && body.undone?.length > 0 && !(body.awards?.length > 0)
            ? { rows: [], total: 0, duplicateCount: 0, warnings: [] }
            : await parseImport(body, {
                existingIds,
                settings,
                team,
                seasonAt: context.seasonAt,
                resolveBoss,
                by,
              });

        const addedRows = [];
        const removedRows = [];
        let duplicates = parsed.duplicateCount;

        await store.update((cur) => {
          const map = isPlain(cur?.rows) ? { ...cur.rows } : {};
          const deleted = isPlain(cur?.deleted) ? { ...cur.deleted } : {};
          // Undone first, so it wins over a copy of the award in the same call. The id is
          // remembered even with no row yet: another officer's copy may arrive later.
          for (const rfAwardId of undone) {
            const id = toolkitRowId(rfAwardId);
            if (Object.hasOwn(map, id)) {
              removedRows.push(map[id]);
              delete map[id];
            }
            if (!Object.hasOwn(deleted, id)) deleted[id] = now();
          }
          const existingCount = Object.keys(map).length;
          let added = 0;
          for (const row of parsed.rows) {
            if (Object.hasOwn(map, row.id) || Object.hasOwn(deleted, row.id)) {
              if (!existingIds.has(row.id)) duplicates += 1;
              continue;
            }
            if (existingCount + added >= MAX_LEDGER_ROWS) {
              throw new LedgerError(`The loot ledger can hold at most ${MAX_LEDGER_ROWS} rows`, 400);
            }
            map[row.id] = row;
            addedRows.push(row);
            added += 1;
          }
          return { v: 1, rows: map, deleted };
        });

        if (addedRows.length > 0) {
          context.audit?.append?.({
            by,
            byName,
            action: 'loot.ledger.import',
            target: 'ledger',
            detail: { source: body.source === 'toolkit' ? 'toolkit' : 'rclc', imported: addedRows.length, duplicates, total: parsed.total },
          });
        }
        if (removedRows.length > 0) {
          context.audit?.append?.({
            by,
            byName,
            action: 'loot.ledger.undone',
            target: 'ledger',
            detail: { removed: removedRows.length },
          });
        }
        if (addedRows.length > 0 || removedRows.length > 0) {
          const affectedCids = [...new Set([...addedRows, ...removedRows].map((r) => r.cid).filter(Boolean))];
          const owners = ownersOfCids(team, affectedCids);
          await context.notify('lootLedger', { cid: affectedCids.length === 1 ? affectedCids[0] : null }, owners);
        }

        return io.json(res, 200, {
          imported: addedRows.length,
          duplicates,
          total: parsed.total,
          warnings: parsed.warnings,
          // Tells the Toolkit these were recorded; an older server answers without it.
          ...(toolkit && body.undone !== undefined ? { undone, removed: removedRows.length } : {}),
        });
      }

      // POST /loot/ledger/entry
      if (rest.length === 1 && rest[0] === 'entry' && req.method === 'POST') {
        const body = await readJsonBody(req, io, 16 * 1024);
        const [stored, settings, team] = await Promise.all([
          store.read(),
          context.settings(),
          context.team(),
        ]);
        const existingMap = isPlain(stored?.rows) ? stored.rows : {};
        const existing = typeof body.id === 'string' && Object.hasOwn(existingMap, body.id) ? existingMap[body.id] : null;
        const by = String(io.person.discordId ?? '');
        const byName = String(io.person.userName ?? '');

        const row = await validateManualEntry(body, {
          existing,
          team,
          settings,
          seasonAt: context.seasonAt,
          now,
          by,
        });

        await store.update((cur) => {
          const map = isPlain(cur?.rows) ? { ...cur.rows } : {};
          const deleted = isPlain(cur?.deleted) ? { ...cur.deleted } : {};
          if (!Object.hasOwn(map, row.id) && Object.keys(map).length >= MAX_LEDGER_ROWS) {
            throw new LedgerError(`The loot ledger can hold at most ${MAX_LEDGER_ROWS} rows`, 400);
          }
          map[row.id] = row;
          if (Object.hasOwn(deleted, row.id)) delete deleted[row.id];
          return { v: 1, rows: map, deleted };
        });

        context.audit?.append?.({
          by,
          byName,
          action: existing ? 'loot.ledger.edit' : 'loot.ledger.add',
          target: row.id,
          detail: { cid: row.cid, itemId: row.itemId, kind: row.kind },
        });
        const affectedCids = [row.cid, existing?.cid].filter(Boolean);
        await context.notify('lootLedger', { cid: row.cid }, ownersOfCids(team, affectedCids));

        return io.json(res, 200, { row });
      }

      // DELETE /loot/ledger/entry/:id
      if (rest.length === 2 && rest[0] === 'entry' && req.method === 'DELETE') {
        const id = rest[1];
        if (!ROW_ID.test(id)) throw new LedgerError('Invalid ledger entry ID');
        let removed = null;
        await store.update((cur) => {
          const map = isPlain(cur?.rows) ? cur.rows : {};
          if (!Object.hasOwn(map, id)) return cur;
          removed = map[id];
          const next = { ...map };
          delete next[id];
          const deleted = isPlain(cur?.deleted) ? { ...cur.deleted } : {};
          // Imported rows stay gone: a re-import (or the Toolkit's next sync) skips them.
          if (removed.source === 'rclc' || (removed.source === 'toolkit' && id.startsWith('rf-'))) deleted[id] = now();
          return { v: 1, rows: next, deleted };
        });

        if (removed) {
          const team = await context.team();
          context.audit?.append?.({
            by: String(io.person.discordId ?? ''),
            byName: String(io.person.userName ?? ''),
            action: 'loot.ledger.delete',
            target: id,
            detail: { cid: removed.cid, itemId: removed.itemId },
          });
          await context.notify('lootLedger', { cid: removed.cid }, ownersOfCids(team, [removed.cid].filter(Boolean)));
        }
        return io.json(res, 200, { deleted: Boolean(removed) });
      }

      return io.fail(res, 404, 'Unknown API route');
    } catch (error) {
      if (error instanceof LedgerError) {
        return io.fail(res, error.status, error.message);
      }
      context.log?.(`[loot-ledger] ${error?.message || error}`);
      return io.fail(res, 500, 'Ledger request failed');
    }
  };

  return {
    handle,
    flush: () => store.flush(),
    rowsOf,
  };
};
