import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCollab, applyOp, LIMITS } from './collab.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rf-collab-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A tiny fake hub that records publishes and owns connections.
const fakeHub = () => {
  const subs = new Map();
  const published = [];
  const conns = [
    { connectionId: 'c-evi', discordId: 'evi', userName: 'Evi', owner: false },
    { connectionId: 'c-bob', discordId: 'bob', userName: 'Bob', owner: false },
  ];
  return {
    published,
    subs,
    connections: () => conns,
    subscribe: (id, topic) => {
      if (!subs.has(topic)) subs.set(topic, new Set());
      subs.get(topic).add(id);
      return true;
    },
    unsubscribe: (id, topic) => subs.get(topic)?.delete(id) ?? false,
    topicsOf: (id) => [...subs].filter(([, s]) => s.has(id)).map(([t]) => t),
    publish: (topic, event, data) => {
      published.push({ topic, event, data, to: [...(subs.get(topic) ?? [])] });
    },
  };
};

// The "plan"-like fake type: rows are owned by the person in row.owner;
// officers (can 'edit-all') change anything, `locked` doc is read only to all.
const fakeType = () => ({
  view: (person, ctx) => ctx.id !== 'secret' || person.owner,
  authorize: async (person, op, doc, ctx) => {
    if (doc.id === 'locked') return 'This document is locked';
    if (op.path[0] === 'rows') {
      const row = doc.data.rows?.[op.path[1]];
      if (row?.owner && row.owner !== person.discordId && !(await ctx.can(person, 'edit-all'))) return 'Not your row';
    }
    return true;
  },
  validate: (op) => (op.path[0] === 'bad' ? 'bad is reserved' : true),
  initial: () => ({ rows: {}, title: 'New' }),
});

const makeCollab = (storage, extra = {}) => {
  const hub = fakeHub();
  const audit = { entries: [], append(e) { this.entries.push(e); } };
  const collab = createCollab({
    storage,
    hub,
    audit,
    can: async (person, key) => key === 'edit-all' && person.discordId === 'off',
    sweepMs: 3600000,
    log: () => {},
    ...extra,
  });
  collab.registerDocType('plan', fakeType());
  return { collab, hub, audit };
};

const json = (res, status, body) => {
  res.status = status;
  res.body = body;
};
const readBody = (limit) => async (req) => {
  if (JSON.stringify(req.body ?? {}).length > (req.limit ?? limit)) throw new Error('Request body too large');
  if (req.bad) throw new SyntaxError('bad json');
  return req.body ?? {};
};

const person = (id, owner = false) => ({ discordId: id, userName: id[0].toUpperCase() + id.slice(1), owner });
// Calls the route handler like server.mjs does.
const call = async (collab, who, method, rest, { body, query = '', bad = false } = {}) => {
  const req = { method, url: `/x?${query}`, body, bad };
  const res = {};
  await collab.handle(req, res, rest, { readBody: readBody(LIMITS.bodyBytes), json, fail: () => {}, person: person(who) });
  return res;
};
const post = (collab, who, id, ops, extra = {}) =>
  call(collab, who, 'POST', ['plan', id, 'ops'], { body: { opId: `op-${Math.random()}`, baseVersion: 0, ops, ...extra } });

test('a missing doc answers its initial at version 0 and is not stored or kept', async () => {
  const storage = tmp();
  const { collab } = makeCollab(storage);
  const r = await call(collab, 'evi', 'GET', ['plan', 'raid-1']);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { type: 'plan', id: 'raid-1', version: 0, data: { rows: {}, title: 'New' }, updatedAt: null, updatedBy: null });
  assert.equal(fs.existsSync(path.join(storage, 'docs')), false);
  assert.equal(collab.loadedCount(), 0);
  await collab.close();
});

test('set, del and inc apply, create parents, and bump the version once per batch', async () => {
  const { collab, hub, audit } = makeCollab(tmp());
  hub.subscribe('c-bob', 'doc:plan:raid-1');
  let r = await post(collab, 'evi', 'raid-1', [
    { op: 'set', path: ['rows', 'r1', 'owner'], value: 'evi' },
    { op: 'set', path: ['rows', 'r1', 'spells', 's1'], value: { at: 30 } },
    { op: 'inc', path: ['counters', 'pulls'], by: 2 },
    { op: 'inc', path: ['counters', 'pulls'], by: 3 },
  ]);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { version: 1 });
  r = await post(collab, 'evi', 'raid-1', [
    { op: 'del', path: ['rows', 'r1', 'spells', 's1'] },
    { op: 'del', path: ['nothing', 'here'] },
    { op: 'set', path: ['title'], value: 'Plan' },
  ]);
  assert.deepEqual(r.body, { version: 2 });
  const got = await call(collab, 'bob', 'GET', ['plan', 'raid-1']);
  assert.equal(got.body.version, 2);
  assert.deepEqual(got.body.data, { rows: { r1: { owner: 'evi', spells: {} } }, title: 'Plan', counters: { pulls: 5 } });
  assert.deepEqual(got.body.updatedBy, { discordId: 'evi', userName: 'Evi' });
  // The created-by-del check: deleting a missing path created nothing.
  assert.equal(Object.hasOwn(got.body.data, 'nothing'), false);
  // Stored data is frozen.
  assert.throws(() => {
    'use strict';
    got.body.data.title = 'x';
  });
  // Broadcast to subscribers only, as applied, with the sender and opId.
  assert.equal(hub.published.length, 2);
  assert.deepEqual(hub.published[0].to, ['c-bob']);
  assert.equal(hub.published[0].event, 'doc');
  assert.equal(hub.published[0].data.version, 1);
  assert.equal(hub.published[0].data.by.discordId, 'evi');
  assert.equal(hub.published[0].data.ops.length, 4);
  assert.match(hub.published[0].data.opId, /^op-/);
  assert.equal(audit.entries.length, 2);
  assert.equal(audit.entries[0].action, 'doc.ops');
  await collab.close();
});

test('the same opId twice applies once and answers the first answer', async () => {
  const { collab, hub } = makeCollab(tmp());
  const body = { opId: 'same-1', baseVersion: 0, ops: [{ op: 'inc', path: ['n'], by: 1 }] };
  const [a, b] = await Promise.all([
    call(collab, 'evi', 'POST', ['plan', 'p', 'ops'], { body }),
    call(collab, 'evi', 'POST', ['plan', 'p', 'ops'], { body }),
  ]);
  assert.deepEqual(a.body, { version: 1 });
  assert.deepEqual(b.body, { version: 1 });
  await post(collab, 'evi', 'p', [{ op: 'inc', path: ['n'], by: 1 }]);
  const again = await call(collab, 'evi', 'POST', ['plan', 'p', 'ops'], { body });
  assert.deepEqual(again.body, { version: 1 });
  const doc = await call(collab, 'evi', 'GET', ['plan', 'p']);
  assert.equal(doc.body.data.n, 2);
  assert.equal(hub.published.length, 2);
  await collab.close();
});

test('authorize refusing any op refuses the whole batch with the op index', async () => {
  const { collab, hub } = makeCollab(tmp());
  await post(collab, 'evi', 'p', [{ op: 'set', path: ['rows', 'r1'], value: { owner: 'evi', gcd: 1 } }]);
  const r = await post(collab, 'bob', 'p', [
    { op: 'set', path: ['rows', 'r2'], value: { owner: 'bob' } },
    { op: 'set', path: ['rows', 'r1', 'gcd'], value: 9 },
  ]);
  assert.equal(r.status, 403);
  assert.equal(r.body.error, 'Not your row');
  assert.equal(r.body.op, 1);
  const doc = await call(collab, 'bob', 'GET', ['plan', 'p']);
  assert.equal(doc.body.version, 1);
  assert.equal(doc.body.data.rows.r2, undefined);
  assert.equal(hub.published.length, 1);
  // The row created earlier in the same batch is visible to later ops.
  const ok = await post(collab, 'bob', 'p', [
    { op: 'set', path: ['rows', 'r3'], value: { owner: 'bob' } },
    { op: 'set', path: ['rows', 'r3', 'gcd'], value: 2 },
  ]);
  assert.equal(ok.status, 200);
  // A person ctx.can allows may edit anyone's row.
  const { collab: c2 } = makeCollab(tmp());
  await post(c2, 'evi', 'p', [{ op: 'set', path: ['rows', 'r1'], value: { owner: 'evi' } }]);
  assert.equal((await post(c2, 'off', 'p', [{ op: 'set', path: ['rows', 'r1', 'x'], value: 1 }])).status, 200);
  const locked = await post(collab, 'evi', 'locked', [{ op: 'set', path: ['a'], value: 1 }]);
  assert.equal(locked.status, 403);
  assert.equal(locked.body.error, 'This document is locked');
  await collab.close();
  await c2.close();
});

test('invalid ops, paths and sizes answer 400 (413 for a big body) and apply nothing', async () => {
  const { collab } = makeCollab(tmp());
  const bad = async (ops, status = 400, extra = {}) => {
    const r = await post(collab, 'evi', 'p', ops, extra);
    assert.equal(r.status, status, JSON.stringify(ops).slice(0, 80) + JSON.stringify(r.body));
    return r;
  };
  await bad([{ op: 'set', path: ['a b'], value: 1 }]);
  await bad([{ op: 'set', path: ['..'], value: 1 }]);
  await bad([{ op: 'set', path: ['a/b'], value: 1 }]);
  await bad([{ op: 'set', path: [], value: 1 }]);
  await bad([{ op: 'set', path: ['__proto__', 'x'], value: 1 }]);
  await bad([{ op: 'set', path: ['a', 'constructor'], value: 1 }]);
  await bad([{ op: 'set', path: ['x'.repeat(81)], value: 1 }]);
  await bad([{ op: 'set', path: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'], value: 1 }]);
  await bad([{ op: 'set', path: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'], value: 1 }], 200);
  await bad([{ op: 'set', path: 'a', value: 1 }]);
  await bad([{ op: 'set', path: ['a'] }]);
  await bad([{ op: 'nope', path: ['a'] }]);
  await bad([{ op: 'inc', path: ['a'], by: 'x' }]);
  await bad([{ op: 'inc', path: ['a'], by: null }]);
  await bad([{ op: 'set', path: ['a'], value: 'x'.repeat(16 * 1024) }]);
  await bad([{ op: 'set', path: ['a'], value: 'x'.repeat(16 * 1024 - 3) }], 200);
  await bad([]);
  await bad(Array.from({ length: 201 }, (_, i) => ({ op: 'set', path: ['k', `i${i}`], value: i })));
  await bad(Array.from({ length: 200 }, (_, i) => ({ op: 'set', path: ['k', `i${i}`], value: i })), 200);
  await bad([{ op: 'set', path: ['bad', 'x'], value: 1 }], 400); // the type's validate()
  await bad([{ op: 'inc', path: ['big'], by: Number.MAX_SAFE_INTEGER }], 200);
  await bad([{ op: 'inc', path: ['big'], by: Number.MAX_SAFE_INTEGER }], 400);
  const noId = await call(collab, 'evi', 'POST', ['plan', 'p', 'ops'], { body: { ops: [{ op: 'del', path: ['a'] }] } });
  assert.equal(noId.status, 400);
  const longId = await post(collab, 'evi', 'p', [{ op: 'del', path: ['a'] }], { opId: 'x'.repeat(65) });
  assert.equal(longId.status, 400);
  const notJson = await call(collab, 'evi', 'POST', ['plan', 'p', 'ops'], { bad: true });
  assert.equal(notJson.status, 400);
  const huge = await call(collab, 'evi', 'POST', ['plan', 'p', 'ops'], { body: { opId: 'h', ops: [] }, });
  assert.equal(huge.status, 400);
  const tooBig = await call(collab, 'evi', 'POST', ['plan', 'p', 'ops'], { body: { opId: 'h', ops: [{ op: 'set', path: ['a'], value: 'x'.repeat(LIMITS.bodyBytes) }] } });
  assert.equal(tooBig.status, 413);
  // A bad id and a Windows device name never reach the disk.
  for (const id of ['../x', 'A', 'con', 'nul', 'x.y', 'a'.repeat(81)]) {
    const r = await call(collab, 'evi', 'GET', ['plan', id]);
    assert.equal(r.status, 400, id);
  }
  assert.equal((await call(collab, 'evi', 'GET', ['nope', 'x'])).status, 404);
  assert.equal((await call(collab, 'evi', 'GET', ['plan'])).status, 404);
  await collab.close();
});

test('a doc over 2 MB is refused whole and the stored doc is untouched', async () => {
  const { collab } = makeCollab(tmp());
  let last;
  for (let i = 0; i < 140; i += 1) {
    const ops = Array.from({ length: 1 }, () => ({ op: 'set', path: ['blob', `k${i}`], value: 'y'.repeat(15000) }));
    last = await post(collab, 'evi', 'p', ops);
    if (last.status !== 200) break;
  }
  assert.equal(last.status, 413);
  const doc = await call(collab, 'evi', 'GET', ['plan', 'p']);
  assert.ok(JSON.stringify(doc.body.data).length <= LIMITS.docBytes);
  assert.ok(doc.body.version >= 100);
  await collab.close();
});

test('a doc taken from its followers while someone is being checked is checked again', async () => {
  const { collab, hub } = makeCollab(tmp());
  let open = true;
  let looks = 0;
  collab.registerDocType('guide', {
    ...fakeType(),
    // Hidden right after the first look said yes, before the answer arrives.
    view: async () => {
      looks += 1;
      const answer = open;
      if (looks === 1) {
        open = false;
        collab.dropFollowers('guide', 'a');
      }
      return answer;
    },
  });
  const again = () => {
    open = true;
    looks = 0;
  };
  const sub = await call(collab, 'evi', 'POST', ['subscribe'], { body: { connectionId: 'c-evi', docs: [{ type: 'guide', id: 'a' }] } });
  assert.deepEqual([sub.body.docs.length, looks], [0, 2]);
  assert.deepEqual(hub.topicsOf('c-evi'), []);
  again();
  assert.equal((await call(collab, 'evi', 'GET', ['guide', 'a'])).status, 403);
  again();
  assert.equal((await call(collab, 'evi', 'GET', ['guide', 'a', 'ops'], { query: 'since=0' })).status, 403);
  await collab.close();
});

test('a type hears of a change before its followers do, and not of a refused one', async () => {
  const { collab, hub } = makeCollab(tmp());
  const heard = [];
  collab.registerDocType('guide', {
    ...fakeType(),
    onChange: ({ id, version, before, after }) => {
      heard.push([id, version, before.title, after.title]);
      if (after.title === 'Hidden') collab.dropFollowers('guide', id);
      if (after.title === 'Bad') throw new Error('a listener that fails breaks nothing');
    },
  });
  const send = (...ops) => call(collab, 'evi', 'POST', ['guide', 'a', 'ops'], { body: { opId: `op-${Math.random()}`, baseVersion: 0, ops } });
  const title = (value) => ({ op: 'set', path: ['title'], value });
  hub.subscribe('c-bob', 'doc:guide:a');
  await send(title('One'));
  assert.equal((await send(title('Hidden'), { op: 'set', path: ['bad'], value: 1 })).status, 400);
  await send(title('Hidden'));
  assert.equal((await send(title('Bad'))).status, 200);
  assert.deepEqual(heard, [['a', 1, 'New', 'One'], ['a', 2, 'One', 'Hidden'], ['a', 3, 'Hidden', 'Bad']]);
  assert.deepEqual(hub.published.map((p) => p.to), [['c-bob'], [], []]);
  await collab.close();
});

test('view decides who may read, write and subscribe; subscribe is for the stream owner only', async () => {
  const { collab, hub } = makeCollab(tmp());
  assert.equal((await call(collab, 'evi', 'GET', ['plan', 'secret'])).status, 403);
  assert.equal((await post(collab, 'evi', 'secret', [{ op: 'del', path: ['a'] }])).status, 403);
  const own = await call(collab, 'evi', 'POST', ['subscribe'], { body: { connectionId: 'c-evi', docs: [{ type: 'plan', id: 'a' }, { type: 'plan', id: 'secret' }, { type: 'zzz', id: 'a' }] } });
  assert.equal(own.status, 200);
  assert.deepEqual(own.body.docs, [{ type: 'plan', id: 'a' }]);
  assert.equal(own.body.refused.length, 2);
  assert.deepEqual(hub.topicsOf('c-evi'), ['doc:plan:a']);
  const theirs = await call(collab, 'evi', 'POST', ['subscribe'], { body: { connectionId: 'c-bob', docs: [{ type: 'plan', id: 'a' }] } });
  assert.equal(theirs.status, 403);
  const unknown = await call(collab, 'evi', 'POST', ['subscribe'], { body: { connectionId: 'zzz', docs: [] } });
  assert.equal(unknown.status, 403);
  const tooMany = await call(collab, 'evi', 'POST', ['subscribe'], { body: { connectionId: 'c-evi', docs: Array.from({ length: 51 }, () => ({ type: 'plan', id: 'a' })) } });
  assert.equal(tooMany.status, 400);
  const un = await call(collab, 'evi', 'POST', ['unsubscribe'], { body: { connectionId: 'c-evi', docs: [{ type: 'plan', id: 'a' }] } });
  assert.equal(un.status, 200);
  assert.deepEqual(hub.topicsOf('c-evi'), []);
  // revalidate drops what a person may no longer view.
  hub.subscribe('c-evi', 'doc:plan:secret');
  hub.subscribe('c-evi', 'doc:plan:ok');
  assert.equal(await collab.revalidate('evi'), 1);
  assert.deepEqual(hub.topicsOf('c-evi'), ['doc:plan:ok']);
  await collab.close();
});

test('ops?since gives the batches after a version; older than the ring resets', async () => {
  const { collab } = makeCollab(tmp());
  for (let i = 1; i <= 5; i += 1) await post(collab, 'evi', 'p', [{ op: 'set', path: ['n'], value: i }]);
  let r = await call(collab, 'bob', 'GET', ['plan', 'p', 'ops'], { query: 'since=3' });
  assert.equal(r.body.version, 5);
  assert.deepEqual(r.body.batches.map((b) => b.version), [4, 5]);
  assert.deepEqual(r.body.batches[0].ops, [{ op: 'set', path: ['n'], value: 4 }]);
  assert.equal(r.body.batches[0].by.discordId, 'evi');
  r = await call(collab, 'bob', 'GET', ['plan', 'p', 'ops'], { query: 'since=5' });
  assert.deepEqual(r.body.batches, []);
  r = await call(collab, 'bob', 'GET', ['plan', 'p', 'ops'], { query: 'since=9' });
  assert.equal(r.body.reset, true);
  assert.equal((await call(collab, 'bob', 'GET', ['plan', 'p', 'ops'], { query: 'since=x' })).status, 400);
  assert.equal((await call(collab, 'bob', 'GET', ['plan', 'p', 'ops'])).status, 400);

  for (let i = 0; i < 520; i += 1) await post(collab, 'evi', 'p', [{ op: 'inc', path: ['c'], by: 1 }]);
  r = await call(collab, 'bob', 'GET', ['plan', 'p', 'ops'], { query: 'since=10' });
  assert.equal(r.body.reset, true);
  r = await call(collab, 'bob', 'GET', ['plan', 'p', 'ops'], { query: 'since=524' });
  assert.deepEqual(r.body.batches.map((b) => b.version), [525]);
  r = await call(collab, 'bob', 'GET', ['plan', 'p', 'ops'], { query: 'since=100' });
  assert.equal(r.body.batches.length, 425);
  // an empty doc that was never written
  r = await call(collab, 'bob', 'GET', ['plan', 'fresh', 'ops'], { query: 'since=0' });
  assert.deepEqual(r.body, { version: 0, batches: [] });
  await collab.close();
});

test('the ring holds at most about 1 MB of batches', async () => {
  const { collab } = makeCollab(tmp());
  for (let i = 0; i < 100; i += 1) await post(collab, 'evi', 'p', [{ op: 'set', path: ['k', `v${i % 3}`], value: 'z'.repeat(15000) }]);
  const r = await call(collab, 'bob', 'GET', ['plan', 'p', 'ops'], { query: 'since=0' });
  assert.equal(r.body.reset, true);
  const r2 = await call(collab, 'bob', 'GET', ['plan', 'p', 'ops'], { query: 'since=98' });
  assert.equal(r2.body.batches.length, 2);
  await collab.close();
});

test('persistence: flush, restart, same data and version; writes are debounced', async () => {
  const storage = tmp();
  const a = makeCollab(storage);
  await post(a.collab, 'evi', 'raid-1', [{ op: 'set', path: ['title'], value: 'Saved' }]);
  await post(a.collab, 'evi', 'raid-1', [{ op: 'inc', path: ['n'], by: 4 }]);
  await a.collab.flush();
  const file = path.join(storage, 'docs', 'plan', 'raid-1.json');
  const onDisk = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(onDisk.version, 2);
  assert.equal(onDisk.data.title, 'Saved');
  await a.collab.close();
  const b = makeCollab(storage);
  const r = await call(b.collab, 'bob', 'GET', ['plan', 'raid-1']);
  assert.equal(r.body.version, 2);
  assert.deepEqual(r.body.data.n, 4);
  const w = await post(b.collab, 'bob', 'raid-1', [{ op: 'inc', path: ['n'], by: 1 }]);
  assert.deepEqual(w.body, { version: 3 });
  // A restarted server has no ring: catching up from before it resets.
  const since = await call(b.collab, 'bob', 'GET', ['plan', 'raid-1', 'ops'], { query: 'since=1' });
  assert.equal(since.body.reset, true);
  await b.collab.close();
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).version, 3);
});

test('writes are debounced to one a second per doc', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const storage = tmp();
  let clock = 1_000_000;
  const { collab } = makeCollab(storage, { now: () => clock });
  const file = path.join(storage, 'docs', 'plan', 'p.json');
  // Every save starts by making the doc's folder.
  const mkdir = t.mock.method(fs.promises, 'mkdir');
  const saves = () => mkdir.mock.calls.filter((c) => c.arguments[0] === path.dirname(file)).length;
  const pass = async (ms) => {
    clock += ms;
    t.mock.timers.tick(ms);
    await new Promise(setImmediate);
  };
  const onDisk = () => JSON.parse(fs.readFileSync(file, 'utf8')).version;

  await post(collab, 'evi', 'p', [{ op: 'inc', path: ['n'], by: 1 }]);
  await pass(1);
  assert.equal(saves(), 1); // the first one right away
  await collab.flush(); // nothing new: waits for that write
  assert.equal(onDisk(), 1);
  for (let i = 0; i < 5; i += 1) await post(collab, 'evi', 'p', [{ op: 'inc', path: ['n'], by: 1 }]);
  await pass(999);
  assert.equal(saves(), 1); // waiting out the gap
  await pass(1);
  assert.equal(saves(), 2);
  await collab.flush();
  assert.equal(onDisk(), 6);
  await collab.close();
});

test('idle docs leave memory after saving, and load again on demand', async () => {
  const storage = tmp();
  let clock = 1_000_000;
  const { collab } = makeCollab(storage, { now: () => clock, idleMs: 600000 });
  await post(collab, 'evi', 'p', [{ op: 'set', path: ['a'], value: 1 }]);
  assert.equal(collab.loadedCount(), 1);
  clock += 700000;
  await collab.sweep(); // saves first (it was unsaved)
  assert.equal(collab.loadedCount(), 1);
  await collab.sweep();
  assert.equal(collab.loadedCount(), 0);
  const r = await call(collab, 'bob', 'GET', ['plan', 'p']);
  assert.equal(r.body.version, 1);
  assert.equal(r.body.data.a, 1);
  await collab.close();
});

test('too many open docs: clean ones make room, busy ones cannot be evicted (503)', async () => {
  let release;
  const gate = new Promise((r) => {
    release = r;
  });
  const { collab } = makeCollab(tmp(), { maxLoaded: 1 });
  let entered;
  const inside = new Promise((r) => {
    entered = r;
  });
  collab.registerDocType('slow', { view: () => true, authorize: async () => (entered(), await gate, true), initial: () => ({}) });
  const slow = call(collab, 'evi', 'POST', ['slow', 'a', 'ops'], { body: { opId: 'o1', ops: [{ op: 'inc', path: ['n'], by: 1 }] } });
  await inside; // `a` is loaded and busy
  const refused = await post(collab, 'evi', 'b', [{ op: 'inc', path: ['n'], by: 1 }]);
  assert.equal(refused.status, 503);
  release();
  assert.equal((await slow).status, 200);
  await collab.flush();
  assert.equal((await post(collab, 'evi', 'b', [{ op: 'inc', path: ['n'], by: 1 }])).status, 200);
  assert.ok(collab.loadedCount() <= 1);
  await collab.close();
});

test('too many docs of one type are refused', async () => {
  const { collab } = makeCollab(tmp(), { maxDocsPerType: 2 });
  assert.equal((await post(collab, 'evi', 'a', [{ op: 'inc', path: ['n'], by: 1 }])).status, 200);
  assert.equal((await post(collab, 'evi', 'b', [{ op: 'inc', path: ['n'], by: 1 }])).status, 200);
  assert.equal((await post(collab, 'evi', 'c', [{ op: 'inc', path: ['n'], by: 1 }])).status, 503);
  assert.equal((await post(collab, 'evi', 'a', [{ op: 'inc', path: ['n'], by: 1 }])).status, 200);
  await collab.close();
});

test('a damaged doc file is not overwritten with an empty doc', async () => {
  const storage = tmp();
  fs.mkdirSync(path.join(storage, 'docs', 'plan'), { recursive: true });
  fs.writeFileSync(path.join(storage, 'docs', 'plan', 'p.json'), '{ nope');
  const { collab } = makeCollab(storage);
  await assert.rejects(() => post(collab, 'evi', 'p', [{ op: 'inc', path: ['n'], by: 1 }]), /damaged/);
  assert.equal(fs.readFileSync(path.join(storage, 'docs', 'plan', 'p.json'), 'utf8'), '{ nope');
  await collab.close();
});

test('applyOp never touches the previous root and ignores prototype names in values', () => {
  const root = Object.freeze({ a: Object.freeze({ b: 1 }), keep: Object.freeze({ x: 1 }) });
  const next = applyOp(root, { op: 'set', path: ['a', 'c'], value: { __proto__: null, y: 2 } });
  assert.deepEqual(root, { a: { b: 1 }, keep: { x: 1 } });
  assert.equal(next.keep, root.keep); // shared
  assert.equal(next.a.b, 1);
  assert.equal({}.polluted, undefined);
  const viaJson = applyOp(root, { op: 'set', path: ['p'], value: JSON.parse('{"__proto__":{"polluted":true}}') });
  assert.equal({}.polluted, undefined);
  assert.equal(viaJson.p.polluted, undefined);
});

test('a doc still being written is not evicted: reopening it never reads the old file', async () => {
  const storage = tmp();
  const { collab } = makeCollab(storage, { maxLoaded: 1 });
  await post(collab, 'evi', 'a', [{ op: 'inc', path: ['n'], by: 1 }]);
  await sleep(30); // saved once
  await post(collab, 'evi', 'a', [{ op: 'inc', path: ['n'], by: 1 }]);
  // Force the save to start now and make room for another doc while it is in flight.
  const flushing = collab.flush();
  const other = await post(collab, 'evi', 'b', [{ op: 'inc', path: ['n'], by: 1 }]);
  await flushing;
  assert.equal(other.status, 503); // a is mid-save: it is not evicted to make room
  const r = await post(collab, 'evi', 'a', [{ op: 'inc', path: ['n'], by: 1 }]);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { version: 3 });
  await collab.close();
});

test('the last opIds survive a restart and an eviction: a retried batch is not applied twice', async () => {
  const storage = tmp();
  let clock = 1_000_000;
  const a = makeCollab(storage, { now: () => clock, idleMs: 1000 });
  const body = { opId: 'retry-me', baseVersion: 0, ops: [{ op: 'inc', path: ['n'], by: 5 }] };
  assert.deepEqual((await call(a.collab, 'evi', 'POST', ['plan', 'p', 'ops'], { body })).body, { version: 1 });
  clock += 5000;
  await a.collab.sweep(); // saves
  await a.collab.sweep(); // evicts
  assert.equal(a.collab.loadedCount(), 0);
  assert.deepEqual((await call(a.collab, 'evi', 'POST', ['plan', 'p', 'ops'], { body })).body, { version: 1 });
  await a.collab.close();
  const b = makeCollab(storage);
  assert.deepEqual((await call(b.collab, 'evi', 'POST', ['plan', 'p', 'ops'], { body })).body, { version: 1 });
  const doc = await call(b.collab, 'evi', 'GET', ['plan', 'p']);
  assert.equal(doc.body.version, 1);
  assert.equal(doc.body.data.n, 5);
  // Only the newest 200 are kept in the file.
  for (let i = 0; i < 230; i += 1) await post(b.collab, 'evi', 'p', [{ op: 'inc', path: ['n'], by: 1 }]);
  await b.collab.close();
  assert.equal(JSON.parse(fs.readFileSync(path.join(storage, 'docs', 'plan', 'p.json'), 'utf8')).opIds.length, 200);
});

test('listIds and peek read through memory and disk without loading or changing anything', async () => {
  const storage = tmp();
  const { collab } = makeCollab(storage);
  assert.deepEqual(await collab.listIds('plan'), []);
  assert.deepEqual(await collab.listIds('nope'), []);
  await post(collab, 'evi', 'a', [{ op: 'set', path: ['title'], value: 'A' }]);
  await collab.flush();
  await post(collab, 'bob', 'b', [{ op: 'set', path: ['title'], value: 'B' }]); // not saved yet
  fs.writeFileSync(path.join(storage, 'docs', 'plan', 'notes.txt'), 'x');
  assert.deepEqual((await collab.listIds('plan')).sort(), ['a', 'b']);
  // unsaved changes show; a doc read for the first time is not kept in memory
  const b = await collab.peek('plan', 'b');
  assert.equal(b.version, 1);
  assert.equal(b.data.title, 'B');
  assert.deepEqual(b.updatedBy, { discordId: 'bob', userName: 'Bob' });
  await collab.close();

  const again = makeCollab(storage).collab;
  assert.equal(again.loadedCount(), 0);
  const a = await again.peek('plan', 'a');
  assert.equal(a.version, 1);
  assert.equal(a.data.title, 'A');
  assert.equal(again.loadedCount(), 0);
  assert.equal(await again.peek('plan', 'missing'), null);
  assert.equal(await again.peek('plan', '../x'), null);
  assert.equal(await again.peek('other', 'a'), null);
  fs.writeFileSync(path.join(storage, 'docs', 'plan', 'bad.json'), '{ nope');
  assert.equal(await again.peek('plan', 'bad'), null);
  // a missing doc that was only read is not listed
  await call(again, 'evi', 'GET', ['plan', 'ghost']);
  assert.equal((await again.listIds('plan')).includes('ghost'), false);
  await again.close();
});

test('listIds is bounded by maxDocsPerType', async () => {
  const storage = tmp();
  fs.mkdirSync(path.join(storage, 'docs', 'plan'), { recursive: true });
  for (const id of ['a', 'b', 'c', 'd']) fs.writeFileSync(path.join(storage, 'docs', 'plan', `${id}.json`), '{}');
  const { collab } = makeCollab(storage, { maxDocsPerType: 3 });
  assert.equal((await collab.listIds('plan')).length, 3);
  await collab.close();
});

test('onCommit: told once per accepted batch, not for refused or repeated ones; a failing listener changes nothing; off stops it', async () => {
  const { collab } = makeCollab(tmp());
  const seen = [];
  const off = collab.onCommit((c) => seen.push(c));
  collab.onCommit(() => {
    throw new Error('listener bug');
  });
  const body = { opId: 'same-1', baseVersion: 0, ops: [{ op: 'inc', path: ['n'], by: 1 }] };
  assert.equal((await call(collab, 'evi', 'POST', ['plan', 'p', 'ops'], { body })).status, 200);
  assert.deepEqual(seen, [{ type: 'plan', id: 'p', version: 1 }]);
  await call(collab, 'evi', 'POST', ['plan', 'p', 'ops'], { body }); // repeated opId
  assert.equal((await post(collab, 'evi', 'p', [{ op: 'set', path: ['bad'], value: 1 }])).status, 400);
  assert.equal((await post(collab, 'evi', 'locked', [{ op: 'inc', path: ['n'], by: 1 }])).status, 403);
  assert.equal(seen.length, 1);
  assert.equal((await post(collab, 'evi', 'p', [{ op: 'inc', path: ['n'], by: 1 }, { op: 'inc', path: ['n'], by: 1 }])).status, 200);
  assert.deepEqual(seen.at(-1), { type: 'plan', id: 'p', version: 2 });
  assert.equal(seen.length, 2);
  assert.equal((await call(collab, 'evi', 'GET', ['plan', 'p'])).body.data.n, 3); // the throwing listener undid nothing
  off();
  await post(collab, 'evi', 'p', [{ op: 'inc', path: ['n'], by: 1 }]);
  assert.equal(seen.length, 2);
  await collab.close();
});

test('peek and open do not write backup copies on read, and refused POST /ops leaves loaded clean', async () => {
  const storage = tmp();
  const { collab } = makeCollab(storage);
  assert.equal((await post(collab, 'evi', 'p', [{ op: 'set', path: ['title'], value: 'Hi' }])).status, 200);
  assert.equal(await collab.flush(), true);
  await collab.close();

  const backupDir = path.join(storage, 'docs', 'plan', 'backups');
  const before = fs.existsSync(backupDir) ? fs.readdirSync(backupDir) : [];

  const again = makeCollab(storage).collab;
  assert.equal((await again.peek('plan', 'p')).data.title, 'Hi');
  assert.equal((await call(again, 'evi', 'GET', ['plan', 'p'])).status, 200);
  const after = fs.existsSync(backupDir) ? fs.readdirSync(backupDir) : [];
  assert.deepEqual(after, before, 'reading/peeking a doc creates no backup files');

  const loadedBefore = again.loadedCount();
  assert.equal((await post(again, 'evi', 'locked', [{ op: 'inc', path: ['n'], by: 1 }])).status, 403);
  assert.equal(again.loadedCount(), loadedBefore, 'refused POST /ops does not keep an uncreated doc in loaded');
  await again.close();
});
