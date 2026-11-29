// MediaMTX asks the server who may watch (POST /internal/mediamtx-auth).
// Loopback (a proxy on the same PC) is never the home network; LAN addresses
// are, unless GUILD_CLOUD_LIVE_HOME_NETWORK=off. Runs the real server.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const harness = path.join(dir, '..', 'tools', 'harness');
const SECRET = 'k3Jq-mediamtx-auth-test-secret-0123456789';

const freePort = () =>
  new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });

const sessionToken = (discordId, userName) => {
  const now = Math.floor(Date.now() / 1000);
  const body = Buffer.from(
    JSON.stringify({ action: 'session', guild: 'Room Forty', discordId, userName, iat: now, exp: now + 3600 }),
  ).toString('base64url');
  return `${body}.${crypto.createHmac('sha256', SECRET).update(body).digest('base64url')}`;
};

const startServer = async (extraEnv = {}) => {
  const port = await freePort();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-mediamtx-auth-'));
  const fixtureFile = path.join(tmp, 'discord.json');
  fs.writeFileSync(
    fixtureFile,
    JSON.stringify({
      roles: [{ id: '1', name: 'Raider', position: 1 }],
      members: { 42: ['1'], 43: [] },
    }),
  );
  const storage = path.join(tmp, 'storage');
  fs.mkdirSync(storage);
  const child = spawn(
    process.execPath,
    ['--import', path.join(harness, 'aws-stub.mjs'), '--import', path.join(harness, 'discord-stub.mjs'), path.join(dir, 'server.mjs')],
    {
      env: {
        PATH: process.env.PATH,
        RF_HARNESS_AWS_STUB: '1',
        RF_HARNESS_DISCORD_FIXTURE: fixtureFile,
        GUILD_CLOUD_DISCORD_BOT_TOKEN: 'stub',
        GUILD_CLOUD_DISCORD_GUILD_ID: '1234',
        GUILD_CLOUD_DISCORD_ALLOWED_ROLES: 'Raider',
        GUILD_CLOUD_LIVE_VIEWER_ROLES: 'Raider',
        GUILD_CLOUD_LIVE_VIEWER_PASSWORD: 'viewer-pass-for-test',
        GUILD_CLOUD_HOST: '127.0.0.1',
        GUILD_CLOUD_PORT: String(port),
        GUILD_CLOUD_STORAGE_PATH: storage,
        GUILD_CLOUD_SECRET: SECRET,
        GUILD_CLOUD_ADMIN_SECRET: 'admin-mediamtx-auth-test',
        GUILD_CLOUD_GUILD: 'Room Forty',
        ...extraEnv,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  let out = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (out += d));
  const deadline = Date.now() + 20000;
  for (;;) {
    if (/Listening on/.test(out)) break;
    if (child.exitCode !== null) throw new Error(`server exited\n${out}`);
    if (Date.now() > deadline) throw new Error(`server did not start\n${out}`);
    await new Promise((resolve) => setTimeout(resolve, 50)); // eslint-disable-line no-await-in-loop
  }
  const ask = async (body) => {
    const response = await fetch(`http://127.0.0.1:${port}/internal/mediamtx-auth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: 'rf/Raider1', ...body }),
    });
    return response.status;
  };
  return {
    ask,
    output: () => out,
    stop: () => {
      child.kill();
      fs.rmSync(tmp, { recursive: true, force: true });
    },
  };
};

const read = (ip, extra = {}) => ({ action: 'read', ip, ...extra });

test('loopback and LAN viewers, sessions and the viewer password', async () => {
  const server = await startServer();
  try {
    // A viewer proxied on the same PC shows as loopback: no free pass.
    // All of 127/8 is loopback, not just 127.0.0.1.
    for (const ip of ['127.0.0.1', '::1', '::ffff:127.0.0.1', '127.0.0.5', '::ffff:127.0.0.5']) {
      assert.equal(await server.ask(read(ip)), 401, `loopback ${ip} without a login`);
    }
    assert.match(server.output(), /Denied read rf\/Raider1 from 127\.0\.0\.1: no login .*webrtcTrustedProxies/);

    // Real LAN addresses still work, and the log says why.
    for (const ip of ['192.168.1.5', '10.0.0.7', '172.16.4.2', '::ffff:192.168.1.9']) {
      assert.equal(await server.ask(read(ip)), 200, `LAN ${ip}`);
    }
    assert.match(server.output(), /\[live\] Allowed read rf\/Raider1 from 192\.168\.1\.5: home network/);
    assert.equal(await server.ask({ action: 'playback', ip: '192.168.1.5' }), 200);

    // A public address needs a login.
    assert.equal(await server.ask(read('203.0.113.9')), 401);
    assert.equal(await server.ask(read('172.32.0.1')), 401, '172.32 is not private');

    // Session with a viewer role, from loopback and from outside.
    assert.equal(await server.ask(read('127.0.0.1', { token: sessionToken('42', 'Viewer') })), 200);
    assert.equal(await server.ask(read('203.0.113.9', { token: sessionToken('42', 'Viewer') })), 200);
    assert.match(server.output(), /Allowed read rf\/Raider1 from 203\.0\.113\.9: Discord session with a live viewer role/);
    // A session without the role is refused, even from loopback.
    assert.equal(await server.ask(read('127.0.0.1', { token: sessionToken('43', 'NoRole') })), 401);
    // A forged token is just "no login".
    assert.equal(await server.ask(read('127.0.0.1', { token: 'abc.def' })), 401);

    // Viewer password.
    assert.equal(await server.ask(read('127.0.0.1', { user: 'viewer', password: 'viewer-pass-for-test' })), 200);
    assert.equal(await server.ask(read('127.0.0.1', { user: 'viewer', password: 'wrong' })), 401);
    assert.match(server.output(), /Allowed read rf\/Raider1 from 127\.0\.0\.1: viewer password/);

    // Neither tokens nor passwords reach the log.
    assert.ok(!server.output().includes('viewer-pass-for-test'));
    assert.ok(!server.output().includes(sessionToken('42', 'Viewer').split('.')[0].slice(20)));
  } finally {
    server.stop();
  }
});

test('GUILD_CLOUD_LIVE_HOME_NETWORK=off turns the LAN shortcut off', async () => {
  const server = await startServer({ GUILD_CLOUD_LIVE_HOME_NETWORK: 'off' });
  try {
    assert.equal(await server.ask(read('192.168.1.5')), 401);
    assert.equal(await server.ask(read('10.0.0.7')), 401);
    assert.equal(await server.ask(read('192.168.1.5', { token: sessionToken('42', 'Viewer') })), 200);
    assert.equal(await server.ask(read('192.168.1.5', { user: 'viewer', password: 'viewer-pass-for-test' })), 200);
  } finally {
    server.stop();
  }
});
