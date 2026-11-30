import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createAudit, COALESCE_MS } from './audit.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rf-audit-'));
const ms = (iso) => Date.parse(iso);

test('append and list: newest first across two months, before / limit / action', async () => {
  const storage = tmp();
  let clock = ms('2026-10-30T12:00:00Z');
  const audit = createAudit({ storage, now: () => clock });
  audit.append({ by: '1', byName: 'Owner', action: 'permissions.save' });
  clock = ms('2026-10-31T12:00:00Z');
  audit.append({ by: '1', byName: 'Owner', action: 'member.signOut', target: '2' });
  clock = ms('2026-11-02T12:00:00Z');
  audit.append({ by: '1', byName: 'Owner', action: 'permissions.save', detail: { buckets: 3 } });
  clock = ms('2026-11-03T12:00:00Z');
  audit.append({ by: null, byName: 'system', action: 'characters.auto' });
  await audit.flush();
  assert.deepEqual(fs.readdirSync(path.join(storage, 'audit')).sort(), ['2026-10.jsonl', '2026-11.jsonl']);

  let r = await audit.list();
  assert.deepEqual(r.entries.map((e) => e.action), ['characters.auto', 'permissions.save', 'member.signOut', 'permissions.save']);
  assert.equal(r.more, false);
  assert.deepEqual(r.entries[1].detail, { buckets: 3 });

  r = await audit.list({ limit: 2 });
  assert.equal(r.entries.length, 2);
  assert.equal(r.more, true);
  r = await audit.list({ before: r.entries[1].at });
  assert.deepEqual(r.entries.map((e) => e.action), ['member.signOut', 'permissions.save']);
  r = await audit.list({ action: 'permissions.save' });
  assert.equal(r.entries.length, 2);
  r = await audit.list({ before: ms('2026-10-31T00:00:00Z') });
  assert.equal(r.entries.length, 1);
  await audit.close();
});

test('list reads a file bigger than its read chunk, from the end, and skips a torn line', async () => {
  const storage = tmp();
  const audit = createAudit({ storage, now: () => ms('2026-11-05T00:00:00Z') });
  for (let i = 0; i < 2000; i += 1) audit.append({ by: '1', byName: 'x'.repeat(60), action: 'a', target: String(i) });
  await audit.flush();
  const file = path.join(storage, 'audit', '2026-11.jsonl');
  assert.ok(fs.statSync(file).size > 128 * 1024);
  fs.appendFileSync(file, '{"torn');
  const r = await audit.list({ limit: 500 });
  assert.equal(r.entries.length, 500);
  assert.equal(r.entries[0].target, '1999');
  assert.equal(r.entries[499].target, '1500');
  assert.equal(r.more, true);
  const all = await audit.list({ limit: 500, before: 0 });
  assert.equal(all.entries.length, 0);
  await audit.close();
});

test('doc.ops are coalesced per person per document per minute', async () => {
  const storage = tmp();
  let clock = ms('2026-11-05T00:00:00Z');
  const audit = createAudit({ storage, now: () => clock });
  const op = (by, target, v) => audit.append({ by, byName: by, action: 'doc.ops', target, detail: { count: 1, ops: 2, firstVersion: v, lastVersion: v } });
  op('a', 'plan/p1', 4);
  op('a', 'plan/p1', 5);
  op('a', 'plan/p1', 6);
  op('b', 'plan/p1', 7);
  op('a', 'plan/p2', 1);
  await audit.flush();
  const { entries } = await audit.list({ action: 'doc.ops', limit: 10 });
  assert.equal(entries.length, 3);
  const a1 = entries.find((e) => e.by === 'a' && e.target === 'plan/p1');
  assert.deepEqual({ ...a1.detail, from: undefined }, { count: 3, ops: 6, firstVersion: 4, lastVersion: 6, from: undefined });
  // After the window a new line starts.
  clock += COALESCE_MS + 1;
  op('a', 'plan/p1', 8);
  await audit.flush();
  assert.equal((await audit.list({ action: 'doc.ops', limit: 10 })).entries.length, 4);
  await audit.close();
});

test('a coalesced line is written when its minute ends, without a flush', async () => {
  const storage = tmp();
  const audit = createAudit({ storage });
  audit.append({ by: 'a', byName: 'a', action: 'doc.ops', target: 'plan/p1', detail: { count: 1, firstVersion: 1, lastVersion: 1 } });
  assert.equal(fs.existsSync(path.join(storage, 'audit')), false);
  await audit.close(); // close writes what is waiting
  assert.equal(fs.readdirSync(path.join(storage, 'audit')).length, 1);
});

test('prune deletes months older than the keep window', async () => {
  const storage = tmp();
  const dir = path.join(storage, 'audit');
  fs.mkdirSync(dir, { recursive: true });
  for (const m of ['2025-01', '2025-09', '2025-10', '2026-11']) fs.writeFileSync(path.join(dir, `${m}.jsonl`), '{}\n');
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'keep');
  const audit = createAudit({ storage, now: () => ms('2026-11-30T00:00:00Z') });
  const removed = await audit.prune(13);
  assert.equal(removed, 2);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['2025-10.jsonl', '2026-11.jsonl', 'notes.txt']);
  await audit.close();
});

test('a write failure never throws to the caller', async () => {
  const storage = tmp();
  fs.writeFileSync(path.join(storage, 'audit'), 'a file where the folder should be');
  const warnings = [];
  const audit = createAudit({ storage, log: (...a) => warnings.push(a.join(' ')) });
  assert.doesNotThrow(() => audit.append({ by: '1', byName: 'x', action: 'permissions.save' }));
  assert.doesNotThrow(() => audit.append(null));
  assert.doesNotThrow(() => audit.append({ action: 'x', detail: { big: 1n } }));
  await audit.flush();
  assert.ok(warnings.length >= 1);
  assert.deepEqual(await audit.list(), { entries: [], more: false });
  await audit.close();
});

test('three lines in one millisecond page exactly with before = last.at, also across a restart', async () => {
  const storage = tmp();
  const fixed = ms('2026-11-05T00:00:00Z');
  let audit = createAudit({ storage, now: () => fixed });
  for (const target of ['a', 'b', 'c']) audit.append({ by: '1', byName: 'x', action: 'characters.add', target });
  await audit.flush();
  const first = await audit.list({ limit: 2 });
  assert.deepEqual(first.entries.map((e) => e.target), ['c', 'b']);
  assert.equal(first.more, true);
  const second = await audit.list({ limit: 2, before: first.entries[1].at });
  assert.deepEqual(second.entries.map((e) => e.target), ['a']);
  assert.equal(second.more, false);
  assert.equal(new Set([...first.entries, ...second.entries].map((e) => e.at)).size, 3);
  await audit.close();
  // A new writer whose clock is behind the newest line still goes after it.
  audit = createAudit({ storage, now: () => fixed - 5000 });
  audit.append({ by: '1', byName: 'x', action: 'characters.add', target: 'd' });
  await audit.flush();
  const all = await audit.list({ limit: 10 });
  assert.deepEqual(all.entries.map((e) => e.target), ['d', 'c', 'b', 'a']);
  await audit.close();
});
