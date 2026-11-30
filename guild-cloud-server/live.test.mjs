import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createLiveHub } from './live.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A real http server whose /events?who=<id>&owner=1 goes to the hub.
const setup = async (options = {}) => {
  const hub = createLiveHub(options);
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    hub.handle(req, res, {
      discordId: url.searchParams.get('who'),
      userName: `name-${url.searchParams.get('who')}`,
      owner: url.searchParams.get('owner') === '1',
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const clients = [];
  // A plain Node client that collects parsed frames.
  const open = (who, { owner = false, pause = false } = {}) =>
    new Promise((resolve, reject) => {
      const req = http.get({ host: '127.0.0.1', port, path: `/events?who=${who}&owner=${owner ? 1 : 0}` }, (res) => {
        const client = { res, req, status: res.statusCode, headers: res.headers, raw: '', frames: [], closed: false };
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          client.raw += chunk;
          for (const block of client.raw.split('\n\n').slice(0, -1)) {
            if (!client.frames.includes(block)) client.frames.push(block);
          }
        });
        res.on('close', () => {
          client.closed = true;
        });
        if (pause) res.pause();
        client.events = (name) =>
          client.frames
            .filter((f) => f.includes(`event: ${name}\n`))
            .map((f) => ({ id: Number(/^id: (\d+)/m.exec(f)[1]), data: JSON.parse(/^data: (.*)$/m.exec(f)[1]) }));
        clients.push(client);
        resolve(client);
      });
      req.on('error', reject);
    });
  const stop = async () => {
    for (const c of clients) c.req.destroy();
    hub.close();
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  };
  return { hub, open, stop };
};

const until = async (fn, ms = 2000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return;
    await sleep(10);
  }
  assert.fail('timed out waiting');
};

test('stream: headers, retry, hello with a connection id, increasing ids', async () => {
  const { hub, open, stop } = await setup();
  try {
    const c = await open('1');
    assert.equal(c.status, 200);
    assert.equal(c.headers['content-type'], 'text/event-stream; charset=utf-8');
    assert.equal(c.headers['cache-control'], 'no-cache, no-transform');
    assert.equal(c.headers['x-accel-buffering'], 'no');
    await until(() => c.events('hello').length === 1);
    assert.ok(c.raw.startsWith('retry: 3000\n\n'));
    const [{ data }] = c.events('hello');
    assert.ok(data.connectionId && typeof data.serverTime === 'number');
    assert.equal(hub.connections()[0].connectionId, data.connectionId);
    hub.sendTo('1', 'members', {});
    hub.sendTo('1', 'members', {});
    await until(() => c.events('members').length === 2);
    const ids = [...c.events('hello'), ...c.events('members')].map((e) => e.id);
    assert.deepEqual(ids, [...ids].sort((a, b) => a - b));
    assert.equal(new Set(ids).size, ids.length);
  } finally {
    await stop();
  }
});

test('heartbeat comment arrives on the interval', async () => {
  const { open, stop } = await setup({ heartbeatMs: 30 });
  try {
    const c = await open('1');
    await until(() => c.raw.split(': ping\n\n').length > 3);
  } finally {
    await stop();
  }
});

test('sendTo, sendToOwners, broadcast, send(filter) and topics reach the right streams only', async () => {
  const { hub, open, stop } = await setup();
  try {
    const a = await open('a');
    const a2 = await open('a');
    const b = await open('b');
    const o = await open('o', { owner: true });
    await until(() => [a, a2, b, o].every((c) => c.events('hello').length === 1));
    assert.equal(hub.sendTo('a', 'permissions', {}), 2);
    assert.equal(hub.sendTo('nobody', 'permissions', {}), 0);
    assert.equal(hub.sendToOwners('members', {}), 1);
    assert.equal(hub.broadcast('x', { n: 1 }), 4);
    assert.equal(hub.send((p) => p.userName === 'name-b', 'only-b', {}), 1);
    const [ha] = a.events('hello');
    assert.equal(hub.subscribe(ha.data.connectionId, 'doc:t:1'), true);
    assert.equal(hub.subscribe('nope', 'doc:t:1'), false);
    assert.equal(hub.publish('doc:t:1', 'doc', { v: 1 }), 1);
    await until(() => a.events('doc').length === 1);
    assert.equal(hub.unsubscribe(ha.data.connectionId, 'doc:t:1'), true);
    assert.equal(hub.publish('doc:t:1', 'doc', { v: 2 }), 0);
    await sleep(50);
    assert.equal(a.events('permissions').length, 1);
    assert.equal(a2.events('permissions').length, 1);
    assert.equal(b.events('permissions').length, 0);
    assert.equal(o.events('members').length, 1);
    assert.equal(b.events('members').length, 0);
    assert.equal(b.events('only-b').length, 1);
    assert.equal(a2.events('doc').length, 0);
    assert.equal(a.events('only-b').length, 0);
    assert.equal(a.events('x')[0].data.n, 1);
  } finally {
    await stop();
  }
});

test('a fifth stream for one person closes the oldest', async () => {
  const { hub, open, stop } = await setup();
  try {
    const cs = [];
    for (let i = 0; i < 4; i += 1) cs.push(await open('p'));
    await until(() => cs.every((c) => c.events('hello').length === 1));
    const fifth = await open('p');
    await until(() => cs[0].closed);
    assert.equal(hub.connections().filter((c) => c.discordId === 'p').length, 4);
    assert.ok(!cs[1].closed && !fifth.closed);
  } finally {
    await stop();
  }
});

test('the total cap answers 503 (and a person at their cap still swaps)', async () => {
  const { hub, open, stop } = await setup({ maxTotal: 3, maxPerPerson: 2 });
  try {
    await open('a');
    await open('a');
    await open('b');
    const refused = await open('c');
    assert.equal(refused.status, 503);
    assert.equal(hub.connections().length, 3);
    const swap = await open('a');
    assert.equal(swap.status, 200);
    assert.equal(hub.connections().length, 3);
  } finally {
    await stop();
  }
});

test('a disconnect cleans up: no streams, topics or timers left', async () => {
  const { hub, open, stop } = await setup({ heartbeatMs: 20 });
  const c = await open('a');
  await until(() => c.events('hello').length === 1);
  hub.subscribe(c.events('hello')[0].data.connectionId, 't');
  c.req.destroy();
  await until(() => hub.connections().length === 0);
  assert.equal(hub.publish('t', 'x', {}), 0);
  await stop();
  // The test process exiting at all proves no timer is left holding it.
});

test('a client that stops reading is dropped, not buffered forever', async () => {
  const { hub, open, stop } = await setup({ maxBufferBytes: 64 * 1024 });
  try {
    const slow = await open('slow', { pause: true });
    const fast = await open('fast');
    await until(() => hub.connections().length === 2);
    const blob = { pad: 'x'.repeat(200 * 1024) };
    for (let i = 0; i < 60 && hub.connections().length === 2; i += 1) {
      hub.broadcast('big', blob);
      await sleep(5);
    }
    assert.equal(hub.connections().length, 1);
    assert.equal(hub.connections()[0].discordId, 'fast');
    void slow;
    void fast;
  } finally {
    await stop();
  }
});

test('presence: online on first stream, offline only after the debounce, reconnect does not flap', async () => {
  const { hub, open, stop } = await setup({ presenceDebounceMs: 80 });
  try {
    const flips = [];
    hub.onPresence((id, online) => flips.push(`${id}:${online}`));
    const c1 = await open('a');
    const c2 = await open('a');
    await until(() => hub.connections().length === 2);
    assert.deepEqual(flips, ['a:true']);
    assert.equal(hub.isOnline('a'), true);
    assert.deepEqual(hub.onlineIds(), ['a']);
    c1.req.destroy();
    await until(() => hub.connections().length === 1);
    assert.deepEqual(flips, ['a:true']);
    c2.req.destroy();
    await until(() => hub.connections().length === 0);
    const c3 = await open('a'); // inside the debounce
    await sleep(150);
    assert.deepEqual(flips, ['a:true']);
    c3.req.destroy();
    await until(() => flips.length === 2, 1000);
    assert.deepEqual(flips, ['a:true', 'a:false']);
    assert.equal(hub.isOnline('a'), false);
  } finally {
    await stop();
  }
});

test('stillAllowed false: signedOut is sent and the stream closes; errors keep it open', async () => {
  const allowed = { a: true, b: true, c: true };
  const { hub, open, stop } = await setup({
    heartbeatMs: 20,
    recheckMs: 30,
    stillAllowed: async (id) => {
      if (id === 'c') throw new Error('Discord is down');
      return allowed[id];
    },
  });
  try {
    const a = await open('a');
    const b = await open('b');
    const c = await open('c');
    await until(() => [a, b, c].every((x) => x.events('hello').length === 1));
    allowed.a = false;
    await until(() => a.closed);
    assert.equal(a.events('signedOut').length, 1);
    assert.ok(!b.closed && !c.closed);
    assert.equal(hub.isOnline('a'), true); // announced offline only after the debounce
  } finally {
    await stop();
  }
});

test('the re-check is rate limited per tick', async () => {
  const asked = [];
  const { open, stop } = await setup({
    heartbeatMs: 150,
    recheckMs: 10,
    recheckPerTick: 2,
    stillAllowed: async (id) => {
      asked.push(id);
      return true;
    },
  });
  try {
    for (const id of ['a', 'b', 'c', 'd', 'e']) await open(id);
    await sleep(220); // one tick
    assert.ok(asked.length <= 2, `asked ${asked.length}`);
    await until(() => new Set(asked).size === 5, 1500);
  } finally {
    await stop();
  }
});

test('closePerson ends their streams', async () => {
  const { hub, open, stop } = await setup();
  try {
    const a = await open('a');
    await until(() => a.events('hello').length === 1);
    assert.equal(hub.closePerson('a'), 1);
    await until(() => a.closed);
    assert.equal(a.events('signedOut').length, 1);
  } finally {
    await stop();
  }
});

test('server timeouts do not cut a stream', async () => {
  const hub = createLiveHub({ heartbeatMs: 100 });
  const server = http.createServer((req, res) => hub.handle(req, res, { discordId: 'a', userName: 'A', owner: false }));
  server.requestTimeout = 300;
  server.headersTimeout = 200;
  server.keepAliveTimeout = 200;
  server.timeout = 300; // the old per-socket timeout
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  let closed = false;
  const req = http.get({ host: '127.0.0.1', port: server.address().port, path: '/' }, (res) => {
    res.resume();
    res.on('close', () => {
      closed = true;
    });
  });
  req.on('error', () => {});
  await sleep(1500);
  assert.equal(closed, false);
  req.destroy();
  hub.close();
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
});
