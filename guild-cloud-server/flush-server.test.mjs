import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The real server (aws + discord stubs): POST /internal/flush writes what the
// server holds for later (presence, likes) and only answers this PC.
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
  const fixtureFile = path.join(os.tmpdir(), `rf-discord-flush-${port}.json`);
  fs.writeFileSync(fixtureFile, JSON.stringify({ roles: [{ id: '1', name: 'Raider' }], members: { [EVI]: ['1'] } }));
  const storage = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-flush-'));
  fs.writeFileSync(
    path.join(storage, 'state.json'),
    JSON.stringify({
      videos: [],
      chats: [],
      links: [{ id: 'l1', guild: GUILD, key: 'a.mp4', likes: 0 }],
      knownUsers: { [EVI]: { userName: 'Evi', lastLogin: Math.floor(Date.now() / 1000) - 60 } },
      nextMessageId: 1,
    }),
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
        GUILD_CLOUD_LIKE_SAVE_MS: '600000',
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
  const call = async (who, route) => {
    const res = await fetch(`${base}/api/guild/${encodeURIComponent(GUILD)}${route}`, { headers: { Authorization: `Bearer ${tokenFor(...who)}` } });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  const stop = async () => {
    child.removeAllListeners('exit');
    child.kill();
    await new Promise((r) => (child.exitCode === null ? child.once('exit', r) : r()));
    fs.rmSync(storage, { recursive: true, force: true });
    fs.rmSync(fixtureFile, { force: true });
  };
  const read = (name) => {
    try {
      return JSON.parse(fs.readFileSync(path.join(storage, name), 'utf8'));
    } catch {
      return null;
    }
  };
  return { base, call, stop, read };
};

const evi = [EVI, 'Evi'];

test('flush: presence and likes reach the disk now, and the answer says how long it took', { timeout: 60000 }, async () => {
  const { base, call, stop, read } = await start();
  try {
    assert.equal((await call(evi, '/permissions/me')).status, 200); // presence is held in memory
    const like = await fetch(`${base}/link/l1/like`, { method: 'POST' });
    assert.equal(like.status, 200);
    assert.equal(read('state.json').links[0].likes, 0, 'likes wait for their timer');
    assert.equal(read('members.json')?.people?.[EVI]?.lastSeenAt ?? null, null, 'presence waits for its timer');

    const res = await fetch(`${base}/internal/flush`, { method: 'POST' });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.ok(Number.isFinite(body.ms) && body.ms >= 0 && body.ms < 10000, JSON.stringify(body));
    assert.equal(read('state.json').links[0].likes, 1);
    assert.ok(JSON.stringify(read('members.json')).includes(EVI), 'members.json written');
    assert.ok(read('members.json').people[EVI].lastSeenAt > 0);

    // Nothing waiting: still fine.
    assert.equal((await (await fetch(`${base}/internal/flush`, { method: 'POST' })).json()).ok, true);
  } finally {
    await stop();
  }
});

test('flush: a request that came through the proxy gets the plain 404 and saves nothing', { timeout: 60000 }, async () => {
  const { base, call, stop, read } = await start();
  try {
    await call(evi, '/permissions/me');
    await fetch(`${base}/link/l1/like`, { method: 'POST' });
    const viaProxy = await fetch(`${base}/internal/flush`, { method: 'POST', headers: { 'X-Forwarded-For': '203.0.113.9' } });
    assert.equal(viaProxy.status, 404);
    assert.equal(await viaProxy.text(), 'Not found');
    const unknown = await fetch(`${base}/internal/nope`, { method: 'POST' });
    assert.equal(unknown.status, 404);
    assert.equal(read('state.json').links[0].likes, 0, 'the refused request flushed nothing');
    assert.equal((await fetch(`${base}/internal/flush`)).status, 404, 'GET is not a flush');
  } finally {
    await stop();
  }
});
