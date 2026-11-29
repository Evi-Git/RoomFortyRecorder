// The start-up warning for .env role names that match no Discord role: logged
// after the server is listening, and Discord being down doesn't stop start-up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const harness = path.join(dir, '..', 'tools', 'harness');

const freePort = () =>
  new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });

// Starts server.mjs against the Discord stub and resolves with its output once
// `until` matches (or rejects after 20 s).
const runServer = async (fixture, until) => {
  const port = await freePort();
  const fixtureFile = path.join(os.tmpdir(), `rf-discord-roles-${port}.json`);
  fs.writeFileSync(fixtureFile, JSON.stringify(fixture));
  const storage = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-role-warning-'));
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
        GUILD_CLOUD_LIVE_VIEWER_ROLES: 'Raider +,Officer',
        GUILD_CLOUD_HOST: '127.0.0.1',
        GUILD_CLOUD_PORT: String(port),
        GUILD_CLOUD_STORAGE_PATH: storage,
        GUILD_CLOUD_SECRET: 'k3Jq-role-warning-test-secret-0123456789',
        GUILD_CLOUD_ADMIN_SECRET: 'admin-role-warning-test',
        GUILD_CLOUD_GUILD: 'Room Forty',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  let out = '';
  try {
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`no match\n${out}`)), 20000);
      const onData = (d) => {
        out += d;
        if (until.test(out)) {
          clearTimeout(timer);
          resolve({ out });
        }
      };
      child.stdout.on('data', onData);
      child.stderr.on('data', onData);
      child.on('exit', () => reject(new Error(`server exited\n${out}`)));
    });
  } finally {
    child.removeAllListeners('exit');
    child.kill();
    fs.rmSync(storage, { recursive: true, force: true });
    fs.rmSync(fixtureFile, { force: true });
  }
};

test('a role name that matches no Discord role is logged at start-up', async () => {
  const { out } = await runServer(
    { roles: [{ id: '1', name: 'Raider', position: 1 }, { id: '2', name: 'Officer', position: 2 }] },
    /Role "Raider \+" in GUILD_CLOUD_LIVE_VIEWER_ROLES matches no Discord role \(roles: Officer, Raider\)/,
  );
  assert.ok(out.indexOf('Listening on') < out.indexOf('matches no Discord role'), 'logged after listening');
  assert.ok(!/Role "Raider" in/.test(out), 'a matching name is not reported');
});

test('with Discord down the server still starts and says the check could not run', async () => {
  const { out } = await runServer({ fail: true }, /Could not check the configured role names/);
  assert.match(out, /Listening on/);
  assert.ok(out.indexOf('Listening on') < out.indexOf('Could not check'), 'start-up came first');
});
