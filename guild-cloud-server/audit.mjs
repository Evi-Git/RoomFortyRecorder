// [RoomFortyRecorder] The audit log: who changed what, as append-only JSON
// lines in <storage>/audit/YYYY-MM.jsonl (one file per UTC month).
//
//   { at (epoch ms), by: discordId|null, byName, action, target?, detail? }
//
// - append() never throws and never waits: a line is queued and one writer
//   appends the queue to the month's file. A failed write is logged and its
//   lines are dropped (a broken disk must not stall or crash the server).
// - `doc.ops` lines are coalesced here: collab calls append() once per
//   accepted batch, and this module writes ONE line per person per document
//   per minute: { count: batches, ops, firstVersion, lastVersion, from }.
//   `at` of that line is when it was written (so the file stays in time
//   order for list()), `detail.from` is when the first batch came. A crash
//   loses at most the last minute of coalesced doc.ops lines.
// - list() reads each month's file from its end in chunks, so a big file is
//   never held in memory whole.
// - prune(keepMonths) deletes month files older than that.
import fsp from 'node:fs/promises';
import path from 'node:path';

export const COALESCE_MS = 60 * 1000;
const MAX_QUEUE = 10000;
const MAX_PENDING = 5000;
const MAX_LIST = 500;
const DEFAULT_LIST = 100;
const CHUNK = 64 * 1024;
const FILE = /^(\d{4})-(\d{2})\.jsonl$/;

const clip = (value, max) => String(value ?? '').slice(0, max);

const monthOf = (ms) => new Date(ms).toISOString().slice(0, 7);
const monthStart = (name) => Date.parse(`${name}-01T00:00:00Z`);

/** One entry as it is stored: known fields only, strings clipped, detail <= 4 KB. */
const clean = (entry, at) => {
  const out = {
    at,
    by: entry.by == null ? null : clip(entry.by, 40),
    byName: clip(entry.byName, 100),
    action: clip(entry.action, 64),
  };
  if (entry.target != null) out.target = clip(entry.target, 200);
  if (entry.detail !== undefined) {
    let detail = entry.detail;
    try {
      const text = JSON.stringify(detail);
      if (text === undefined) detail = undefined;
      else if (text.length > 4096) detail = { truncated: true };
    } catch {
      detail = { unreadable: true };
    }
    if (detail !== undefined) out.detail = detail;
  }
  return out;
};

export const createAudit = ({ storage, now = Date.now, log = console.warn } = {}) => {
  const dir = path.join(storage, 'audit');
  let queue = [];
  let writing = null;
  let closed = false;
  let dirReady = false;
  // `by\ntarget` -> { entry (the line to write), timer }
  const pending = new Map();
  let warned = 0;
  // `at` is strictly increasing per writer (and across restarts), so a page
  // that ends at `before = last.at` never splits lines that share a millisecond.
  let lastAt = null;

  const warn = (...args) => {
    // At most one line a minute, so a dead disk can't fill the log.
    const at = now();
    if (at - warned < 60000) return;
    warned = at;
    try {
      log('[guild-cloud] Audit log:', ...args);
    } catch {
      // logging must not throw either
    }
  };

  const seedLastAt = async () => {
    lastAt = 0;
    for (const month of await files()) {
      await readBackwards(path.join(dir, `${month}.jsonl`), (entry) => {
        if (Number.isFinite(entry.at)) lastAt = Math.max(lastAt, entry.at);
        return false;
      });
      if (lastAt > 0) break;
    }
  };

  let lastWriteFailed = false;

  const drain = async () => {
    if (lastAt === null) await seedLastAt().catch(() => {
      lastAt = 0;
    });
    while (queue.length > 0) {
      const batch = queue;
      queue = [];
      // Group by month file (almost always one group).
      const byFile = new Map();
      for (const entry of batch) {
        entry.at = Math.max(Number(entry.at) || 0, lastAt + 1);
        lastAt = entry.at;
        const name = `${monthOf(entry.at)}.jsonl`;
        if (!byFile.has(name)) byFile.set(name, []);
        byFile.get(name).push(JSON.stringify(entry));
      }
      try {
        if (!dirReady) {
          await fsp.mkdir(dir, { recursive: true });
          dirReady = true;
        }
        for (const [name, lines] of byFile) {
          await fsp.appendFile(path.join(dir, name), `${lines.join('\n')}\n`, 'utf8');
        }
        lastWriteFailed = false;
      } catch (error) {
        dirReady = false;
        lastWriteFailed = true;
        warn('could not write', error?.message || error);
      }
    }
  };

  const kick = () => {
    if (writing) return writing;
    writing = drain()
      .catch((error) => {
        lastWriteFailed = true;
        warn('writer failed', error?.message || error);
      })
      .finally(() => {
        writing = null;
        if (queue.length > 0) kick();
      });
    return writing;
  };

  const enqueue = (entry) => {
    if (queue.length >= MAX_QUEUE) {
      queue.shift();
      warn('queue full, dropping the oldest line');
    }
    queue.push(entry);
    kick();
  };

  const flushPending = (key) => {
    const slot = pending.get(key);
    if (!slot) return;
    pending.delete(key);
    clearTimeout(slot.timer);
    const { entry } = slot;
    enqueue({ ...entry, at: now() });
  };

  const coalesce = (entry) => {
    const key = `${entry.by}\n${entry.target}`;
    const detail = entry.detail && typeof entry.detail === 'object' ? entry.detail : {};
    const batches = Number.isFinite(detail.count) ? detail.count : 1;
    const ops = Number.isFinite(detail.ops) ? detail.ops : batches;
    const first = Number.isFinite(detail.firstVersion) ? detail.firstVersion : null;
    const last = Number.isFinite(detail.lastVersion) ? detail.lastVersion : first;
    const slot = pending.get(key);
    if (slot) {
      const d = slot.entry.detail;
      d.count += batches;
      d.ops += ops;
      if (first !== null && (d.firstVersion === null || first < d.firstVersion)) d.firstVersion = first;
      if (last !== null && (d.lastVersion === null || last > d.lastVersion)) d.lastVersion = last;
      return;
    }
    if (pending.size >= MAX_PENDING) flushPending(pending.keys().next().value);
    const at = now();
    const timer = setTimeout(() => flushPending(key), COALESCE_MS);
    timer.unref?.();
    pending.set(key, {
      timer,
      entry: {
        ...clean({ ...entry, detail: undefined }, at),
        detail: { count: batches, ops, firstVersion: first, lastVersion: last, from: at },
      },
    });
  };

  /** Queue a line. Never throws, never waits. */
  const append = (entry) => {
    try {
      if (closed || !entry || typeof entry !== 'object' || !entry.action) return;
      if (entry.action === 'doc.ops') coalesce({ ...entry, by: entry.by ?? null });
      else enqueue(clean(entry, now()));
    } catch (error) {
      warn('could not queue a line', error?.message || error);
    }
  };

  /** Write everything queued, including doc.ops lines still being coalesced. */
  const flush = async () => {
    for (const key of [...pending.keys()]) flushPending(key);
    while (writing || queue.length > 0) await kick();
    return !lastWriteFailed;
  };

  const files = async () => {
    let names;
    try {
      names = await fsp.readdir(dir);
    } catch {
      return [];
    }
    return names
      .filter((name) => FILE.test(name))
      .map((name) => name.slice(0, 7))
      .sort()
      .reverse();
  };

  // Matching lines of one file, newest first, reading it from the end.
  // `visit(entry)` returns false to stop.
  const readBackwards = async (file, visit) => {
    let handle;
    try {
      handle = await fsp.open(file, 'r');
    } catch {
      return true;
    }
    try {
      const { size } = await handle.stat();
      let end = size;
      let carry = Buffer.alloc(0);
      while (end > 0) {
        const start = Math.max(0, end - CHUNK);
        const buffer = Buffer.alloc(end - start);
        await handle.read(buffer, 0, buffer.length, start);
        end = start;
        let data = Buffer.concat([buffer, carry]);
        // Everything before the first newline may be the tail of a line that
        // starts in the previous chunk (unless this is the file's start).
        let from = 0;
        if (start > 0) {
          from = data.indexOf(10);
          if (from === -1) {
            carry = data; // one line longer than the chunk; keep reading
            continue;
          }
          carry = data.subarray(0, from);
          data = data.subarray(from + 1);
        } else {
          carry = Buffer.alloc(0);
        }
        const lines = data.toString('utf8').split('\n');
        for (let i = lines.length - 1; i >= 0; i -= 1) {
          if (!lines[i]) continue;
          let entry;
          try {
            entry = JSON.parse(lines[i]);
          } catch {
            continue; // a torn line from a crash
          }
          if (entry && typeof entry === 'object' && visit(entry) === false) return false;
        }
        if (carry.length > 4 * 1024 * 1024) carry = Buffer.alloc(0); // never keep a runaway line
      }
      return true;
    } finally {
      await handle.close().catch(() => {});
    }
  };

  /**
   * `{ entries (newest first), more }`. `before` is an epoch ms: only lines
   * written before it. `action` matches exactly.
   */
  const list = async ({ before, limit, action } = {}) => {
    await flush().catch(() => {});
    const cap = Math.min(MAX_LIST, Math.max(1, Math.floor(Number(limit)) || DEFAULT_LIST));
    const beforeMs = Number.isFinite(Number(before)) && before !== undefined && before !== null && before !== '' ? Number(before) : Infinity;
    const entries = [];
    let more = false;
    for (const month of await files()) {
      if (monthStart(month) >= beforeMs) continue;
      const finished = await readBackwards(path.join(dir, `${month}.jsonl`), (entry) => {
        if (!(Number(entry.at) < beforeMs)) return true;
        if (action && entry.action !== action) return true;
        if (entries.length >= cap) {
          more = true;
          return false;
        }
        entries.push(entry);
        return true;
      });
      if (!finished) break;
    }
    return { entries, more };
  };

  /** Delete month files older than `keepMonths` months before this one. */
  const prune = async (keepMonths = 13) => {
    const current = new Date(now());
    const cutoff = Date.UTC(current.getUTCFullYear(), current.getUTCMonth() - keepMonths, 1);
    let removed = 0;
    for (const month of await files()) {
      if (monthStart(month) >= cutoff) continue;
      try {
        await fsp.rm(path.join(dir, `${month}.jsonl`), { force: true });
        removed += 1;
      } catch (error) {
        warn('could not delete', month, error?.message || error);
      }
    }
    return removed;
  };

  const close = async () => {
    await flush().catch(() => {});
    closed = true;
  };

  return { append, list, prune, flush, close };
};
