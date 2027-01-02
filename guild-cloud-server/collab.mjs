// [RoomFortyRecorder] Shared documents: small JSON documents many people edit
// at once (wave 2: raid cooldown plans). This module is the engine; a
// document TYPE (registered with registerDocType) decides who may see and
// change what.
//
// A doc = { type, id, version, data, updatedAt, updatedBy }, saved at
// <storage>/docs/<type>/<id>.json. Changes are batches of ops (set / del /
// inc at a path). Last writer wins per path, in the order requests arrive;
// every accepted batch bumps `version` by one and is published to everyone
// subscribed to the doc (hub topic `doc:<type>:<id>`).
//
// How a batch is applied: `data` is persistent (copy-on-write along the
// path, the rest shared) and deep-frozen, so a batch is all-or-nothing by
// simply not swapping the root in, and a type's authorize()/view() can't
// change stored state by accident.
//
// Memory bounds: a doc <= 2 MB, a request body <= 512 KB, <= 200 ops of
// <= 16 KB values; per doc a ring of the last 500 batches but at most
// ~1 MB of them, and 1,000 remembered opIds; at most `maxLoaded` (200)
// docs in memory, idle ones leave after 10 minutes; at most `maxDocsPerType`
// (5,000) files per type.
import fsp from 'node:fs/promises';
import path from 'node:path';
import { readJsonSafe, writeJsonSafe, BACKUP_GAP_MS } from './safe-json.mjs';

export const LIMITS = {
  segment: /^[A-Za-z0-9_-]{1,80}$/,
  typeName: /^[a-z0-9][a-z0-9_-]{0,39}$/,
  docId: /^[a-z0-9][a-z0-9_-]{0,79}$/,
  opId: /^[\x21-\x7e]{1,64}$/,
  depth: 8,
  valueBytes: 16 * 1024,
  opsPerRequest: 200,
  docBytes: 2 * 1024 * 1024,
  bodyBytes: 512 * 1024,
  ringBatches: 500,
  ringBytes: 1024 * 1024,
  opIds: 1000,
  // The newest of those are saved in the doc file, so a retry after a restart or an eviction is still answered.
  savedOpIds: 200,
  subscribeDocs: 50,
};

// Names Windows treats as devices whatever the extension (con.json is CON).
const RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/;
// Never a path segment: they would reach Object.prototype.
const FORBIDDEN_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype']);

const WRITE_GAP_MS = 1000;
const IDLE_MS = 10 * 60 * 1000;

const isPlain = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

const deepFreeze = (value) => {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) deepFreeze(value[key]);
  }
  return value;
};

class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

/** Why `op` is malformed, or null. */
export const opProblem = (op) => {
  if (!isPlain(op)) return 'An op must be an object';
  if (!['set', 'del', 'inc'].includes(op.op)) return 'op must be set, del or inc';
  if (!Array.isArray(op.path) || op.path.length < 1 || op.path.length > LIMITS.depth) {
    return `path must have 1 to ${LIMITS.depth} segments`;
  }
  for (const segment of op.path) {
    if (typeof segment !== 'string' || !LIMITS.segment.test(segment) || FORBIDDEN_SEGMENTS.has(segment)) {
      return 'A path segment is not allowed';
    }
  }
  if (op.op === 'set') {
    if (!Object.hasOwn(op, 'value') || op.value === undefined) return 'set needs a value';
    if (JSON.stringify(op.value).length > LIMITS.valueBytes) return 'A value is too large (16 KB at most)';
  }
  if (op.op === 'inc' && !(typeof op.by === 'number' && Number.isFinite(op.by))) return 'inc needs a number `by`';
  return null;
};

/** The op as stored and sent: known fields only. */
const normalize = (op) =>
  op.op === 'set'
    ? { op: 'set', path: [...op.path], value: op.value }
    : op.op === 'del'
      ? { op: 'del', path: [...op.path] }
      : { op: 'inc', path: [...op.path], by: op.by };

// Copy-on-write update of `node` at path[i..]; `fn(old)` gives the new leaf
// (or REMOVE). Returns the new node. A non-object on the way is replaced.
const REMOVE = Symbol('remove');
const update = (node, path, i, fn) => {
  const key = path[i];
  const base = isPlain(node) ? node : {};
  const has = Object.hasOwn(base, key);
  if (i === path.length - 1) {
    const next = fn(has ? base[key] : undefined, has);
    if (next === REMOVE) {
      if (!has) return node;
      const copy = { ...base };
      delete copy[key];
      return Object.freeze(copy);
    }
    return Object.freeze({ ...base, [key]: next });
  }
  const child = update(has ? base[key] : undefined, path, i + 1, fn);
  if (child === base[key] && has) return node;
  return Object.freeze({ ...base, [key]: child });
};

// del on a missing path must not create parents.
const removeAt = (node, path, i = 0) => {
  if (!isPlain(node) || !Object.hasOwn(node, path[i])) return node;
  if (i === path.length - 1) {
    const copy = { ...node };
    delete copy[path[i]];
    return Object.freeze(copy);
  }
  const child = removeAt(node[path[i]], path, i + 1);
  return child === node[path[i]] ? node : Object.freeze({ ...node, [path[i]]: child });
};

/** Apply one op to a frozen root; returns the new root. Throws HttpError(400). */
export const applyOp = (root, op) => {
  if (op.op === 'del') return removeAt(root, op.path);
  if (op.op === 'set') return update(root, op.path, 0, () => deepFreeze(structuredClone(op.value)));
  return update(root, op.path, 0, (old) => {
    const base = typeof old === 'number' && Number.isFinite(old) ? old : 0;
    const next = base + op.by;
    if (!Number.isFinite(next) || Math.abs(next) > Number.MAX_SAFE_INTEGER) throw new HttpError(400, 'inc result is out of range');
    return next;
  });
};

export const createCollab = ({
  storage,
  hub = null,
  audit = null,
  can = async () => false,
  charactersOf = () => [],
  now = Date.now,
  maxLoaded = 200,
  maxDocsPerType = 5000,
  idleMs = IDLE_MS,
  sweepMs = 60 * 1000,
  log = console.warn,
} = {}) => {
  const types = new Map();
  /** `type/id` -> entry */
  const loaded = new Map();
  const typeCounts = new Map();
  let closed = false;

  // `peek` lets a type's authorize()/view() read another document (the
  // calendar reads the roster and its schedule). Read-only; filled in below.
  const ctx = { can, charactersOf, now, peek: (type, id) => peek(type, id) };

  const registerDocType = (type, definition) => {
    if (!LIMITS.typeName.test(type) || RESERVED.test(type)) throw new Error(`Bad document type name: ${type}`);
    if (typeof definition?.authorize !== 'function' || typeof definition?.view !== 'function') {
      throw new Error('A document type needs view() and authorize()');
    }
    types.set(type, definition);
  };

  const fileOf = (type, id) => path.join(storage, 'docs', type, `${id}.json`);
  const topicOf = (type, id) => `doc:${type}:${id}`;

  const initialOf = (def, id) => {
    const data = def.initial ? def.initial(id) : {};
    return deepFreeze(structuredClone(isPlain(data) ? data : {}));
  };

  const newEntry = (type, id, def, stored) => ({
    type,
    id,
    key: `${type}/${id}`,
    version: stored?.version ?? 0,
    data: stored ? deepFreeze(stored.data) : initialOf(def, id),
    updatedAt: stored?.updatedAt ?? null,
    updatedBy: stored?.updatedBy ?? null,
    exists: Boolean(stored),
    ring: [],
    ringBytes: 0,
    opIds: new Map(
      (Array.isArray(stored?.opIds) ? stored.opIds : [])
        .filter((x) => x && typeof x.opId === 'string' && LIMITS.opId.test(x.opId) && Number.isSafeInteger(x.version))
        .slice(-LIMITS.savedOpIds)
        .map((x) => [x.opId, { version: x.version }]),
    ),
    saving: 0,
    dirty: false,
    timer: null,
    lastWriteAt: 0,
    lastBackupAt: 0,
    writing: Promise.resolve(),
    lock: Promise.resolve(),
    busy: 0,
    lastUsed: now(),
    sizeEstimate: 0,
  });

  const readStored = async (type, id) => {
    const { value } = await readJsonSafe(fileOf(type, id), { log, backupOnRead: false });
    if (value === null) return null;
    if (
      !isPlain(value) ||
      !Number.isSafeInteger(value.version) ||
      value.version < 0 ||
      !isPlain(value.data)
    ) {
      throw new HttpError(500, 'This document could not be read');
    }
    return value;
  };

  const persist = (entry) => {
    entry.timer = null;
    entry.dirty = false;
    const body = JSON.stringify({
      type: entry.type,
      id: entry.id,
      version: entry.version,
      data: entry.data,
      updatedAt: entry.updatedAt,
      updatedBy: entry.updatedBy,
      opIds: [...entry.opIds].slice(-LIMITS.savedOpIds).map(([opId, r]) => ({ opId, version: r.version })),
    });
    entry.sizeEstimate = body.length;
    entry.lastWriteAt = now();
    const wantBackup = entry.lastWriteAt - entry.lastBackupAt >= BACKUP_GAP_MS;
    if (wantBackup) entry.lastBackupAt = entry.lastWriteAt;
    // `saving` keeps the entry in memory until its file is on disk: reopening
    // it earlier would read the previous version.
    entry.saving += 1;
    entry.writing = entry.writing
      .then(() => writeJsonSafe(fileOf(entry.type, entry.id), body, { backup: wantBackup }))
      .catch((error) => {
        entry.dirty = true; // try again on the next change or flush
        log('[guild-cloud] Could not save document', entry.key, error?.message || error);
      })
      .finally(() => {
        entry.saving -= 1;
      });
    return entry.writing;
  };

  const schedule = (entry) => {
    entry.dirty = true;
    if (entry.timer || closed) return;
    const wait = Math.max(0, entry.lastWriteAt + WRITE_GAP_MS - now());
    entry.timer = setTimeout(() => persist(entry), wait);
    entry.timer.unref?.();
  };

  const flushEntry = async (entry) => {
    if (entry.timer) {
      clearTimeout(entry.timer);
      entry.timer = null;
    }
    if (entry.dirty) await persist(entry);
    else await entry.writing;
  };

  const evictable = (entry) => entry.busy === 0 && entry.saving === 0 && !entry.dirty && !entry.timer;

  const makeRoom = () => {
    if (loaded.size < maxLoaded) return true;
    const candidates = [...loaded.values()].filter(evictable).sort((a, b) => a.lastUsed - b.lastUsed);
    for (const entry of candidates) {
      loaded.delete(entry.key);
      if (loaded.size < maxLoaded) return true;
    }
    // Everything is busy or unsaved: save what is waiting; the caller retries.
    for (const entry of loaded.values()) if (entry.dirty) flushEntry(entry).catch(() => {});
    return false;
  };

  const loading = new Map();
  /** The entry for a doc, loading it. Missing docs: `create` false = not kept. */
  const open = async (type, id, { create, hold = false }) => {
    const def = types.get(type);
    const key = `${type}/${id}`;
    const have = loaded.get(key);
    if (have) {
      have.lastUsed = now();
      if (hold) have.busy += 1;
      return have;
    }
    let promise = loading.get(key);
    if (!promise) {
      promise = readStored(type, id).finally(() => loading.delete(key));
      loading.set(key, promise);
    }
    const stored = await promise;
    const again = loaded.get(key);
    if (again) {
      again.lastUsed = now();
      if (hold) again.busy += 1;
      return again;
    }
    const entry = newEntry(type, id, def, stored);
    if (stored) entry.sizeEstimate = JSON.stringify(entry.data).length;
    if (!stored && !create) return entry; // a read of a doc nobody wrote: not kept
    if (!makeRoom()) throw new HttpError(503, 'Too many documents are open. Try again shortly.');
    loaded.set(key, entry);
    if (hold) entry.busy += 1; // before anything else can run: it can't be evicted under the request
    return entry;
  };

  const countFor = async (type) => {
    if (!typeCounts.has(type)) {
      let count = 0;
      try {
        count = (await fsp.readdir(path.join(storage, 'docs', type))).filter((n) => n.endsWith('.json')).length;
      } catch {
        count = 0;
      }
      if (!typeCounts.has(type)) typeCounts.set(type, count);
    }
    return typeCounts.get(type);
  };

  const checkIds = (type, id) => {
    const def = types.get(type);
    if (!def) throw new HttpError(404, 'Unknown document type');
    if (!LIMITS.docId.test(id || '') || RESERVED.test(id)) throw new HttpError(400, 'Invalid document id');
    return def;
  };

  const personOf = (person) => ({
    discordId: String(person.discordId),
    userName: person.userName ?? '',
    owner: Boolean(person.owner),
  });

  const ctxFor = (reqCan) => (reqCan ? { ...ctx, can: reqCan } : ctx);

  // How often a doc was taken from its followers (`dropFollowers`).
  const dropped = new Map();
  /**
   * `then(entry)` in the same tick as a check that still holds: looking up
   * someone's rights takes time, and the doc may be hidden meanwhile.
   */
  const whileVisible = async ({ def, person, type, id, reqCan, refusal, ready = () => null, then }) => {
    const key = `${type}/${id}`;
    for (;;) {
      const at = dropped.get(key);
      if (!(await mayView(def, person, type, id, reqCan))) throw new HttpError(403, refusal);
      const entry = await ready();
      if (dropped.get(key) === at) return then(entry);
    }
  };
  const mayView = async (def, person, type, id, reqCan) =>
    (await def.view(person, { ...ctxFor(reqCan), type, id })) === true;

  const view = (entry) => ({
    type: entry.type,
    id: entry.id,
    version: entry.version,
    data: entry.data,
    updatedAt: entry.updatedAt,
    updatedBy: entry.updatedBy,
  });

  // Listeners told after each accepted batch (see `onCommit`).
  const commitListeners = new Set();

  // ---- Writing ------------------------------------------------------------------

  const commit = async (entry, def, person, body, reqCan) => {
    const { opId, ops } = body;
    // Everything that needs the document runs one request at a time, in the
    // order the requests arrived.
    const run = entry.lock.then(async () => {
      const seen = entry.opIds.get(opId);
      if (seen) return seen;

      const doc = (data) => ({ type: entry.type, id: entry.id, version: entry.version, data });
      let data = entry.data;
      // One read per peeked doc for the whole batch; a doc peeking itself
      // sees the batch so far (frozen, like every peek).
      const peeked = new Map();
      const base = ctxFor(reqCan);
      const opCtx = {
        ...base,
        type: entry.type,
        id: entry.id,
        peek: (type, id) => {
          if (type === entry.type && id === entry.id) return Promise.resolve(entry.exists || data !== entry.data ? doc(data) : null);
          const key = `${type}/${id}`;
          if (!peeked.has(key)) peeked.set(key, base.peek(type, id));
          return peeked.get(key);
        },
      };
      for (let i = 0; i < ops.length; i += 1) {
        const op = ops[i];
        if (def.validate) {
          const problem = await def.validate(op, opCtx);
          if (problem !== true) throw new HttpError(400, typeof problem === 'string' ? problem : 'Invalid op', { op: i });
        }
        const verdict = await def.authorize(person, op, doc(data), opCtx);
        if (verdict !== true) {
          throw new HttpError(403, typeof verdict === 'string' && verdict ? verdict : 'You cannot change that', { op: i });
        }
        data = applyOp(data, op);
      }

      if (!entry.exists && (await countFor(entry.type)) >= maxDocsPerType) {
        throw new HttpError(503, 'Too many documents of this type');
      }
      // Size: an estimate that only grows, made exact when it nears the cap.
      const added = ops.reduce((sum, op) => sum + (op.op === 'set' ? JSON.stringify(op.value).length : 40), 0);
      entry.sizeEstimate += added;
      if (entry.sizeEstimate > LIMITS.docBytes) {
        const exact = JSON.stringify(data).length;
        entry.sizeEstimate = exact;
        if (exact > LIMITS.docBytes) throw new HttpError(413, 'The document would be too large');
      }

      const at = now();
      if (!entry.exists) {
        entry.exists = true;
        typeCounts.set(entry.type, (typeCounts.get(entry.type) ?? 0) + 1);
      }
      const before = entry.data;
      entry.data = data;
      entry.version += 1;
      entry.updatedAt = at;
      entry.updatedBy = { discordId: person.discordId, userName: person.userName };
      const batch = { version: entry.version, ops, by: entry.updatedBy, opId, at };
      const size = JSON.stringify(batch).length;
      entry.ring.push({ batch, size });
      entry.ringBytes += size;
      while (entry.ring.length > LIMITS.ringBatches || (entry.ringBytes > LIMITS.ringBytes && entry.ring.length > 1)) {
        entry.ringBytes -= entry.ring.shift().size;
      }
      const result = { version: entry.version };
      entry.opIds.set(opId, result);
      while (entry.opIds.size > LIMITS.opIds) entry.opIds.delete(entry.opIds.keys().next().value);
      schedule(entry);

      audit?.append({
        by: person.discordId,
        byName: person.userName,
        action: 'doc.ops',
        target: `${entry.type}/${entry.id}`,
        detail: { count: 1, ops: ops.length, firstVersion: entry.version, lastVersion: entry.version },
      });
      // Before anyone hears of the batch: the type may take the doc from them.
      try {
        def.onChange?.({ id: entry.id, version: entry.version, before, after: data });
      } catch (error) {
        log('[guild-cloud] A change listener failed', error?.message || error);
      }
      hub?.publish(topicOf(entry.type, entry.id), 'doc', {
        type: entry.type,
        id: entry.id,
        version: entry.version,
        ops,
        by: entry.updatedBy,
        opId,
      });
      for (const listener of [...commitListeners]) {
        try {
          listener({ type: entry.type, id: entry.id, version: entry.version });
        } catch (error) {
          log('[guild-cloud] A change listener failed', error?.message || error);
        }
      }
      return result;
    });
    entry.lock = run.catch(() => {});
    return run;
  };

  // ---- Routes -------------------------------------------------------------------

  const readJson = async (req, readBody, max) => {
    try {
      return await readBody(req, max);
    } catch (error) {
      if (/too large/i.test(error?.message || '')) throw new HttpError(413, 'Request body too large');
      throw new HttpError(400, 'Invalid JSON');
    }
  };

  const parseOps = (body) => {
    if (!isPlain(body)) throw new HttpError(400, 'Expected a JSON object');
    if (typeof body.opId !== 'string' || !LIMITS.opId.test(body.opId)) throw new HttpError(400, 'opId must be 1 to 64 printable characters');
    if (body.baseVersion !== undefined && !Number.isSafeInteger(body.baseVersion)) throw new HttpError(400, 'baseVersion must be a whole number');
    if (!Array.isArray(body.ops) || body.ops.length < 1 || body.ops.length > LIMITS.opsPerRequest) {
      throw new HttpError(400, `ops must hold 1 to ${LIMITS.opsPerRequest} ops`);
    }
    const ops = body.ops.map((op, i) => {
      const problem = opProblem(op);
      if (problem) throw new HttpError(400, problem, { op: i });
      return normalize(op);
    });
    return { opId: body.opId, ops };
  };

  const subscribeCall = async (req, res, rest, { readBody, json, person, can: reqCan }, on) => {
    const body = await readJson(req, readBody, 16 * 1024);
    if (!isPlain(body) || typeof body.connectionId !== 'string') throw new HttpError(400, 'connectionId is required');
    if (!Array.isArray(body.docs) || body.docs.length > LIMITS.subscribeDocs) {
      throw new HttpError(400, `docs must be a list of at most ${LIMITS.subscribeDocs}`);
    }
    const mine = hub?.connections().find((c) => c.connectionId === body.connectionId);
    if (!mine || mine.discordId !== person.discordId) throw new HttpError(403, 'That stream is not yours');
    const done = [];
    const refused = [];
    for (const item of body.docs) {
      const type = typeof item?.type === 'string' ? item.type : '';
      const id = typeof item?.id === 'string' ? item.id : '';
      try {
        const def = checkIds(type, id);
        if (on) {
          const following = () => hub.subscribe(body.connectionId, topicOf(type, id));
          if (!(await whileVisible({ def, person, type, id, reqCan, refusal: 'Not allowed', then: following }))) throw new HttpError(429, 'Too many subscriptions');
        } else {
          hub.unsubscribe(body.connectionId, topicOf(type, id));
        }
        done.push({ type, id });
      } catch (error) {
        if (!(error instanceof HttpError)) throw error;
        refused.push({ type, id, error: error.message });
      }
    }
    return json(res, 200, { docs: done, refused });
  };

  const route = async (req, res, rest, helpers) => {
    const { readBody, json, can: reqCan } = helpers;
    const person = personOf(helpers.person);
    const args = { ...helpers, person };
    const [a, b, c] = rest;
    if (a === 'subscribe' && rest.length === 1 && req.method === 'POST') return subscribeCall(req, res, rest, args, true);
    if (a === 'unsubscribe' && rest.length === 1 && req.method === 'POST') return subscribeCall(req, res, rest, args, false);

    const type = a;
    const id = b;
    if (!id || (rest.length === 3 && c !== 'ops') || rest.length > 3) throw new HttpError(404, 'Unknown document route');
    const def = checkIds(type, id);

    const look = { def, person, type, id, reqCan, refusal: 'You cannot open this document', ready: () => open(type, id, { create: false }) };

    if (rest.length === 2 && req.method === 'GET') {
      return whileVisible({ ...look, then: (entry) => json(res, 200, view(entry)) });
    }

    if (c === 'ops' && req.method === 'GET') {
      const raw = new URL(req.url, 'http://x').searchParams.get('since');
      const since = Number(raw);
      if (raw === null || raw === '' || !Number.isSafeInteger(since) || since < 0) throw new HttpError(400, 'since must be a whole number');
      return whileVisible({
        ...look,
        then: (entry) => {
          if (since > entry.version || (since < entry.version && (entry.ring.length === 0 || since + 1 < entry.ring[0].batch.version))) {
            return json(res, 200, { version: entry.version, reset: true });
          }
          return json(res, 200, {
            version: entry.version,
            batches: entry.ring.filter((r) => r.batch.version > since).map((r) => r.batch),
          });
        },
      });
    }

    if (c === 'ops' && req.method === 'POST') {
      if (!(await mayView(def, person, type, id, reqCan))) throw new HttpError(403, 'You cannot change this document');
      const body = await readJson(req, readBody, LIMITS.bodyBytes);
      const parsed = parseOps(body);
      const entry = await open(type, id, { create: true, hold: true });
      try {
        const result = await commit(entry, def, person, parsed, reqCan);
        return json(res, 200, result);
      } finally {
        entry.busy -= 1;
        entry.lastUsed = now();
        if (!entry.exists && entry.busy === 0 && !entry.dirty && entry.saving === 0) loaded.delete(entry.key);
      }
    }
    throw new HttpError(405, 'Method not allowed');
  };

  /**
   * rest = the path after `/docs` ([type, id, 'ops'] or ['subscribe']).
   * helpers = { readBody, json, fail, person: { discordId, userName, owner } }.
   */
  const handle = async (req, res, rest, helpers) => {
    try {
      return await route(req, res, rest, helpers);
    } catch (error) {
      if (error instanceof HttpError) return helpers.json(res, error.status, { error: error.message, ...error.extra });
      throw error;
    }
  };

  /**
   * After someone's permissions change: drop doc subscriptions they may no
   * longer view. The app re-subscribes (and is checked again) on its next
   * `permissions` refresh.
   */
  const revalidate = async (discordId) => {
    if (!hub) return 0;
    let dropped = 0;
    for (const conn of hub.connections().filter((c) => c.discordId === String(discordId))) {
      for (const topic of hub.topicsOf(conn.connectionId)) {
        const m = /^doc:([^:]+):(.+)$/.exec(topic);
        const def = m && types.get(m[1]);
        let ok = false;
        try {
          ok = Boolean(def) && (await mayView(def, personOf(conn), m[1], m[2]));
        } catch {
          ok = false;
        }
        if (!ok) {
          hub.unsubscribe(conn.connectionId, topic);
          dropped += 1;
        }
      }
    }
    return dropped;
  };

  // ---- Read-only helpers for modules that list a type's docs (no person, no
  // permission check: the caller decides who may see what) ------------------

  /**
   * Ids of a type's docs: the files on disk plus docs only held in memory so
   * far (not saved yet). At most `maxDocsPerType`. Order is not defined.
   */
  const listIds = async (type, { strict = false } = {}) => {
    if (!types.has(type)) return [];
    const ids = new Set();
    try {
      for (const name of await fsp.readdir(path.join(storage, 'docs', type))) {
        if (!name.endsWith('.json')) continue;
        const id = name.slice(0, -5);
        if (LIMITS.docId.test(id) && !RESERVED.test(id)) ids.add(id);
      }
    } catch (error) {
      // No folder yet: nothing saved. `strict`: anything else throws.
      if (strict && error.code !== 'ENOENT') throw error;
    }
    for (const entry of loaded.values()) if (entry.type === type && entry.exists) ids.add(entry.id);
    return [...ids].slice(0, maxDocsPerType);
  };

  /**
   * A doc as `GET` would answer it ({ type, id, version, data, updatedAt,
   * updatedBy }) without loading it into memory, or null when it does not
   * exist or cannot be read. Unsaved changes are included. `strict`: a doc
   * that cannot be read is logged and throws, so it never counts as missing.
   */
  const unreadable = new Map(); // key -> the problem already logged
  const peek = async (type, id, { strict = false } = {}) => {
    if (!types.has(type) || !LIMITS.docId.test(id || '') || RESERVED.test(id)) return null;
    const key = `${type}/${id}`;
    const fromMemory = () => {
      const have = loaded.get(key);
      return have?.exists ? view(have) : null;
    };
    const have = fromMemory();
    if (have) return have;
    let stored = null;
    try {
      stored = await readStored(type, id);
    } catch (error) {
      if (!strict) return null;
      const problem = String(error?.message || error);
      if (unreadable.get(key) !== problem) log(`[collab] Could not read ${key}: ${problem}`);
      unreadable.set(key, problem);
      throw error;
    }
    unreadable.delete(key);
    // Loaded while we were reading: memory is newer than the file.
    const newer = fromMemory();
    if (newer) return newer;
    if (!stored) return null;
    return {
      type,
      id,
      version: stored.version,
      data: deepFreeze(stored.data),
      updatedAt: stored.updatedAt ?? null,
      updatedBy: stored.updatedBy ?? null,
    };
  };

  /**
   * Call `fn({ type, id, version })` after every accepted batch (once per
   * batch; not for a repeated opId, a refused or an empty one). A listener
   * that throws is logged and does not undo the change. Returns a function
   * that removes the listener.
   */
  const onCommit = (fn) => {
    commitListeners.add(fn);
    return () => commitListeners.delete(fn);
  };

  /**
   * Drop a loaded doc's recent batches: whoever is behind gets the whole doc
   * instead (`reset`), without what was in between.
   */
  const forgetHistory = (type, id) => {
    const entry = loaded.get(`${type}/${id}`);
    if (!entry) return;
    entry.ring = [];
    entry.ringBytes = 0;
  };

  /** Take a doc's live changes from everyone, at once: they may ask again. */
  const dropFollowers = (type, id) => {
    dropped.set(`${type}/${id}`, (dropped.get(`${type}/${id}`) ?? 0) + 1);
    hub?.connections().forEach((c) => hub.unsubscribe(c.connectionId, topicOf(type, id)));
  };

  const sweep = async () => {
    const at = now();
    for (const entry of [...loaded.values()]) {
      if (entry.busy > 0 || at - entry.lastUsed < idleMs) continue;
      if (entry.dirty || entry.timer) {
        await flushEntry(entry).catch(() => {});
        continue; // leaves at the next sweep, once its save is on disk
      }
      if (entry.saving > 0) continue;
      loaded.delete(entry.key);
    }
  };
  const sweeper = setInterval(() => sweep().catch(() => {}), sweepMs);
  sweeper.unref?.();

  const flush = async () => {
    let ok = true;
    await Promise.all(
      [...loaded.values()].map(async (entry) => {
        try {
          await flushEntry(entry);
          if (entry.dirty) ok = false;
        } catch {
          ok = false;
        }
      }),
    );
    return ok;
  };

  const close = async () => {
    clearInterval(sweeper);
    await flush();
    closed = true;
  };

  return {
    registerDocType,
    handle,
    flush,
    close,
    revalidate,
    listIds,
    peek,
    onCommit,
    forgetHistory,
    dropFollowers,
    sweep,
    loadedCount: () => loaded.size,
  };
};
