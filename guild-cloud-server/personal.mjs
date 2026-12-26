// [RoomFortyRecorder] Personal layer (wave 6): one small doc per Discord user
// holding that raider's own edits on top of the guild plan (muted / hidden /
// retimed reminders, pasted notes). Only its owner ever reads or writes it.
//
// Wire shape: tools/addon/personal-contract.json. Docs: docs/AddonSync.md.
//
//   GET /api/guild/:guild/addon/personal   -> { personal: { rev, owner, buckets } }
//   PUT /api/guild/:guild/addon/personal   { buckets } -> { personal }
//
// Stored in <storage>/personal/<discordId>.json as { rev, buckets } (hourly
// backups on write, like the other files that can't be rebuilt). The
// newest bucket wins on every merge (a bucket's `rev` is epoch milliseconds).
// A bucket with no overrides and no custom entries is a tombstone: it is kept,
// because it is how a "clear" reaches the user's other machines.

import crypto from 'node:crypto';
import path from 'node:path';
import { readJsonSafe, writeJsonSafe } from './safe-json.mjs';

/** The most one user's doc may take on disk. Over it, the PUT is refused. */
export const MAX_PERSONAL_BYTES = 512 * 1024;
/** A bucket's rev may be at most this far ahead of the server clock. */
export const MAX_REV_AHEAD_MS = 24 * 3600000;
export const OVER_CAP_MESSAGE =
  "Your personal edits are over 512 KB, so the guild server didn't save them. Clear some pasted notes and try again.";

const BUCKET_KEY = /^\d+-\d+$/;
const MAX_OVERRIDES = 2000;
const MAX_CUSTOM = 1000;
const MAX_ID = 128;
const MAX_TEXT = 500;
/** Pasted note lines (MRT/NSRT color codes, {spell:…} tokens) run long; MAX_PERSONAL_BYTES bounds the whole doc. */
const MAX_CUSTOM_TEXT = 4000;
// eslint-disable-next-line no-control-regex -- rejecting control characters is the point
const CONTROL = /[\u0000-\u001f\u007f]/;

const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isFiniteNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isText = (v) => typeof v === 'string' && v.length <= MAX_TEXT;

/** Thrown for a request that can't be saved; `status` is the HTTP answer. */
export class PersonalError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'PersonalError';
    this.status = status;
    this.expose = true;
  }
}
const bad = (message) => new PersonalError(400, message);

const isId = (v) => Number.isSafeInteger(v) && v > 0;
const isList = (v, max, ok) => Array.isArray(v) && v.length > 0 && v.length <= max && v.every(ok);

const OVERRIDE_FIELDS = {
  hidden: (v) => typeof v === 'boolean',
  muted: (v) => typeof v === 'boolean',
  offset: isFiniteNum,
  countdown: isFiniteNum,
  text: isText,
  soundName: isText,
  ttsText: isText,
  // Everything else a reminder has, so a plan line can be changed like one's own.
  spellId: isId,
  itemId: isId,
  displayType: isText,
  colors: (v) => isList(v, 4, isFiniteNum),
  duration: isFiniteNum,
  ttsDisabled: (v) => typeof v === 'boolean',
  ttsTimer: isFiniteNum,
  glowUnits: (v) => isList(v, 64, isText),
  // No glow on this line (an empty `glowUnits` is refused).
  glowOff: (v) => typeof v === 'boolean',
  tag: isText,
};

const isPrimitive = (v) =>
  (typeof v === 'string' && v.length <= MAX_CUSTOM_TEXT) || isFiniteNum(v) || typeof v === 'boolean';

/** The lua-empty-table quirk: `{}` arrives as `[]`. */
const asObject = (v) => (Array.isArray(v) && v.length === 0 ? {} : v);
/** ...and an empty array as `{}`. */
const asArray = (v) => (isPlain(v) && Object.keys(v).length === 0 ? [] : v);

const cleanOverrides = (raw, where) => {
  const src = asObject(raw);
  if (!isPlain(src)) throw bad(`${where}: overrides must be an object.`);
  const keys = Object.keys(src);
  if (keys.length > MAX_OVERRIDES) throw bad(`${where}: more than ${MAX_OVERRIDES} overrides.`);
  const out = {};
  for (const id of keys) {
    if (id.length < 1 || id.length > MAX_ID || CONTROL.test(id) || id === '__proto__') throw bad(`${where}: bad reminder id.`);
    const value = src[id];
    if (!isPlain(value)) throw bad(`${where}: override "${id}" must be an object.`);
    const kept = {};
    for (const [field, ok] of Object.entries(OVERRIDE_FIELDS)) {
      if (!Object.hasOwn(value, field)) continue;
      if (!ok(value[field])) throw bad(`${where}: override "${id}" has a bad "${field}".`);
      kept[field] = Array.isArray(value[field]) ? [...value[field]] : value[field];
    }
    // Only unknown fields: nothing to keep.
    if (Object.keys(kept).length) out[id] = kept;
  }
  return out;
};

const cleanNested = (value, where, key) => {
  if (isPrimitive(value)) return value;
  // One level of plain object or array of primitives (a reminder's `colors`, `glowUnits`).
  if (Array.isArray(value)) {
    if (value.length > 64 || !value.every(isPrimitive)) throw bad(`${where}: "${key}" has a bad list.`);
    return [...value];
  }
  if (isPlain(value)) {
    const out = {};
    const keys = Object.keys(value);
    if (keys.length > 64) throw bad(`${where}: "${key}" has too many fields.`);
    for (const k of keys) {
      if (k === '__proto__' || k.length > MAX_ID) continue;
      if (!isPrimitive(value[k])) throw bad(`${where}: "${key}" is nested too deeply.`);
      out[k] = value[k];
    }
    return out;
  }
  throw bad(`${where}: "${key}" has a bad value.`);
};

const cleanCustom = (raw, where) => {
  const src = asArray(raw);
  if (!Array.isArray(src)) throw bad(`${where}: custom must be a list.`);
  if (src.length > MAX_CUSTOM) throw bad(`${where}: more than ${MAX_CUSTOM} custom entries.`);
  return src.map((entry, i) => {
    if (!isPlain(entry)) throw bad(`${where}: custom entry ${i + 1} must be an object.`);
    if (typeof entry.id !== 'string' || !entry.id || entry.id.length > MAX_ID) throw bad(`${where}: custom entry ${i + 1} needs an id.`);
    if (typeof entry.kind !== 'string' || !entry.kind || entry.kind.length > MAX_ID) throw bad(`${where}: custom entry ${i + 1} needs a kind.`);
    if (typeof entry.source !== 'string' || !entry.source || entry.source.length > MAX_ID) throw bad(`${where}: custom entry ${i + 1} needs a source.`);
    if (!isFiniteNum(entry.at) || !isFiniteNum(entry.baseRev)) throw bad(`${where}: custom entry ${i + 1} needs numeric "at" and "baseRev".`);
    const out = {};
    for (const [key, value] of Object.entries(entry)) {
      if (key === '__proto__' || key.length > MAX_ID) continue;
      out[key] = cleanNested(value, where, key);
    }
    return out;
  });
};

/** Validate and normalize one incoming `buckets` map. Throws PersonalError(400). */
export const cleanBuckets = (raw, nowMs) => {
  const src = asObject(raw);
  if (!isPlain(src)) throw bad('"buckets" must be an object.');
  const out = {};
  for (const [key, bucket] of Object.entries(src)) {
    if (!BUCKET_KEY.test(key)) throw bad(`Bucket "${String(key).slice(0, 40)}" is not <encounterId>-<difficultyId>.`);
    if (!isPlain(bucket)) throw bad(`Bucket ${key} must be an object.`);
    const { rev } = bucket;
    if (!Number.isSafeInteger(rev) || rev <= 0) throw bad(`Bucket ${key}: rev must be a positive whole number (epoch milliseconds).`);
    if (rev > nowMs + MAX_REV_AHEAD_MS) throw bad(`Bucket ${key}: rev is more than a day in the future. Check this computer's clock.`);
    out[key] = { rev, overrides: cleanOverrides(bucket.overrides, `Bucket ${key}`), custom: cleanCustom(bucket.custom, `Bucket ${key}`) };
  }
  return out;
};

const revOf = (buckets) => Object.values(buckets).reduce((max, b) => Math.max(max, b.rev), 0);

/**
 * @param {object} options
 * @param {string} options.storage the server's data folder
 * @param {() => number} [options.now]
 * @param {(line: string) => void} [options.log]
 * @param {number} [options.maxBytes]
 */
export const createPersonal = ({ storage, now = Date.now, log = (line) => console.log(line), maxBytes = MAX_PERSONAL_BYTES } = {}) => {
  const dir = path.join(storage, 'personal');
  const chains = new Map(); // discordId -> tail promise

  const fileOf = (discordId) => {
    const id = String(discordId ?? '');
    if (!/^\d{1,32}$/.test(id)) throw new PersonalError(403, 'Sign in with Discord to use personal edits.');
    return path.join(dir, `${id}.json`);
  };

  /** An opaque tag the addon stamps on its copy, so one user's doc is never taken for another's. */
  const ownerOf = (guild, discordId) => crypto.createHash('sha256').update(`${guild}:${discordId}`).digest('hex').slice(0, 12);

  const load = async (file) => {
    const { value } = await readJsonSafe(file, { log: (...a) => log(a.join(' ')), backupOnRead: false });
    const buckets = isPlain(value?.buckets) ? value.buckets : {};
    return { rev: Number.isSafeInteger(value?.rev) ? value.rev : revOf(buckets), buckets };
  };

  const read = async (discordId) => load(fileOf(discordId));

  /** The doc as it goes on the wire. */
  const view = (guild, discordId, doc) => ({ rev: doc.rev, owner: ownerOf(guild, discordId), buckets: doc.buckets });

  const merge = async (discordId, incomingBuckets) => {
    const file = fileOf(discordId);
    const incoming = cleanBuckets(incomingBuckets, now());
    const id = String(discordId);
    const run = async () => {
      const stored = await load(file);
      const buckets = { ...stored.buckets };
      let changed = false;
      for (const [key, bucket] of Object.entries(incoming)) {
        const have = buckets[key];
        if (have && !(bucket.rev > have.rev)) continue;
        buckets[key] = bucket;
        changed = true;
      }
      const doc = { rev: revOf(buckets), buckets };
      if (!changed) return { doc: stored, changed: false };
      if (Buffer.byteLength(JSON.stringify(doc)) > maxBytes) throw new PersonalError(413, OVER_CAP_MESSAGE);
      await writeJsonSafe(file, doc, { log: (...a) => log(a.join(' ')), backup: true });
      return { doc, changed: true };
    };
    const prev = chains.get(id) ?? Promise.resolve();
    const next = prev.then(run, run);
    const tail = next.catch(() => {});
    chains.set(id, tail);
    tail.then(() => {
      if (chains.get(id) === tail) chains.delete(id);
    });
    return await next;
  };

  return { ownerOf, read, merge, view };
};
