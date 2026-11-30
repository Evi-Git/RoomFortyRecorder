import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The real server (aws + discord stubs): the event stream, documents and the
// audit log through the gate.
const dir = path.dirname(fileURLToPath(import.meta.url));
const harness = path.join(dir, '..', 'tools', 'harness');
const SECRET = 'live-server-test-secret-value-long';
const GUILD = 'Room Forty';
const OWNER = '100000000000000001';
const EVI = '100000000000000002';
const FIRED = '100000000000000005';

const tokenFor = (discordId, userName) => {
  const now = Math.floor(Date.now() / 1000);
  const body = Buffer.from(JSON.stringify({ action: 'session', guild: GUILD, discordId, userName, iat: now, exp: now + 3600 })).toString('base64url');
  return `${body}.${crypto.createHmac('sha256', SECRET).update(body).digest('base64url')}`;
};

const freePort = () =>
  new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });

const start = async () => {
  const port = await freePort();
  const fixtureFile = path.join(os.tmpdir(), `rf-discord-live-${port}.json`);
  fs.writeFileSync(
    fixtureFile,
    JSON.stringify({ roles: [{ id: '1', name: 'Raider' }, { id: '3', name: 'Trial' }], members: { [EVI]: ['1'], [FIRED]: ['3'], ...Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`2000000000000000${String(i).padStart(2, '0')}`, ['1']])) } }),
  );
  const storage = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-live-'));
  fs.writeFileSync(
    path.join(storage, 'state.json'),
    JSON.stringify({ videos: [], chats: [], links: [], knownUsers: {}, nextMessageId: 1 }),
  );
  const child = spawn(
    process.execPath,
    ['--import', path.join(harness, 'aws-stub.mjs'), '--import', path.join(harness, 'discord-stub.mjs'), path.join(dir, 'server.mjs')],
    {
      env: {
        PATH: process.env.PATH,
        RF_HARNESS_AWS_STUB: '1',
        RF_HARNESS_R2_KEYS: 'a.mp4',
        RF_HARNESS_DISCORD_FIXTURE: fixtureFile,
        GUILD_CLOUD_DISCORD_BOT_TOKEN: 'stub',
        GUILD_CLOUD_DISCORD_GUILD_ID: '1234',
        GUILD_CLOUD_DISCORD_ALLOWED_ROLES: 'Raider',
        GUILD_CLOUD_HOST: '127.0.0.1',
        GUILD_CLOUD_PORT: String(port),
        GUILD_CLOUD_STORAGE_PATH: storage,
        GUILD_CLOUD_SECRET: SECRET,
        GUILD_CLOUD_GUILD: GUILD,
        GUILD_CLOUD_OWNER_IDS: OWNER,
        GUILD_CLOUD_LIVE_HEARTBEAT_MS: '150',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  const base = await new Promise((resolve, reject) => {
    let out = '';
    const timer = setTimeout(() => reject(new Error(`server did not start\n${out}`)), 20000);
    const onData = (d) => {
      out += d;
      const m = /Listening on (http:\/\/\S+)/.exec(out);
      if (m) {
        clearTimeout(timer);
        resolve(m[1]);
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('exit', () => reject(new Error(`server exited\n${out}`)));
  });
  const url = (route) => `${base}/api/guild/${encodeURIComponent(GUILD)}${route}`;
  const call = async (who, route) => {
    const res = await fetch(url(route), { headers: who ? { Authorization: `Bearer ${tokenFor(...who)}` } : {} });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  // Opens the stream and collects its text.
  const stream = async (who) => {
    const abort = new AbortController();
    const res = await fetch(url('/events'), { headers: { Authorization: `Bearer ${tokenFor(...who)}` }, signal: abort.signal });
    const s = { status: res.status, headers: res.headers, text: '', ended: false, abort };
    if (res.status === 200) {
      (async () => {
        const decoder = new TextDecoder();
        try {
          for await (const chunk of res.body) s.text += decoder.decode(chunk, { stream: true });
        } catch {
          // aborted
        }
        s.ended = true;
      })();
    }
    return s;
  };
  const stop = async () => {
    child.removeAllListeners('exit');
    child.kill();
    await new Promise((r) => (child.exitCode === null ? child.once('exit', r) : r()));
    fs.rmSync(storage, { recursive: true, force: true });
    fs.rmSync(fixtureFile, { force: true });
  };
  return { call, stream, stop, storage };
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const evi = [EVI, 'Evi'];

test('events: 401 without a session, 401 for a revoked role, hello and pings for a member, 5th stream closes the first', { timeout: 60000 }, async () => {
  const { call, stream, stop } = await start();
  try {
    assert.equal((await call(null, '/events')).status, 401);
    assert.equal((await stream([FIRED, 'Fired'])).status, 401);

    const s = await stream(evi);
    assert.equal(s.status, 200);
    assert.equal(s.headers.get('content-type'), 'text/event-stream; charset=utf-8');
    assert.equal(s.headers.get('x-accel-buffering'), 'no');
    await sleep(900); // several heartbeats on a stream that stays open
    assert.match(s.text, /^retry: 3000\n\nid: \d+\nevent: hello\ndata: \{"serverTime":\d+,"connectionId":"[0-9a-f]+"\}\n\n/);
    assert.ok(s.text.split(': ping').length >= 4, s.text);
    assert.equal(s.ended, false);

    const more = [];
    for (let i = 0; i < 4; i += 1) more.push(await stream(evi));
    await sleep(200);
    assert.equal(s.ended, true, 'the oldest stream was closed');
    assert.ok(more.every((m) => !m.ended));
    for (const m of [s, ...more]) m.abort.abort();
  } finally {
    await stop();
  }
});

test('documents and audit through the gate: no type is registered yet, audit is owner only', { timeout: 60000 }, async () => {
  const { call, stop } = await start();
  try {
    assert.equal((await call(evi, '/docs/plan/p1')).status, 404);
    assert.equal((await call(evi, '/audit')).status, 403);
    const r = await call([OWNER, 'Owner'], '/audit?limit=10');
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { entries: [], more: false });
  } finally {
    await stop();
  }
});

test('30 apps reconnecting at once (after a server restart) all get a stream', { timeout: 60000 }, async () => {
  const { stream, stop, call } = await start();
  try {
    const all = await Promise.all(
      Array.from({ length: 30 }, (_, i) => stream([`2000000000000000${String(i).padStart(2, '0')}`, `Raider${i}`])),
    );
    assert.ok(all.every((s) => s.status === 200), all.map((s) => s.status).join());
    await sleep(400);
    assert.ok(all.every((s) => !s.ended && s.text.includes('event: hello')));
    assert.equal((await call(evi, '/usage')).status, 200); // the server still answers
    for (const s of all) s.abort.abort();
  } finally {
    await stop();
  }
});
