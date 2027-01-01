// Our own sims in the real server (aws + discord stubs): what server.mjs has to
// connect, with a made-up armory and a stand-in for SimC.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { alive, character, fakeSimc, gearOf } from './simc-test-data.mjs';
import { freePort, stopChild, until } from './test-helpers.mjs';

const dir = path.dirname(fileURLToPath(import.meta.url));
const harness = path.join(dir, '..', 'tools', 'harness');
const SECRET = 'simc-server-test-secret-long-enough';
const GUILD = 'Room Forty';
const OWNER = '100000000000000001';

/** server.mjs on `storage`, and calls to it as the owner. */
const startServer = async (storage, env = {}) => {
  const port = await freePort();
  const fixture = path.join(storage, 'discord.json');
  fs.writeFileSync(fixture, JSON.stringify({ roles: [], members: {} }));
  // A temp folder of its own: a server with a SimC path clears the run folders
  // in it when it starts, also those of sims in the test files running beside this.
  const temp = path.join(storage, 'temp');
  fs.mkdirSync(temp);
  const child = spawn(process.execPath, ['--import', path.join(harness, 'aws-stub.mjs'), '--import', path.join(harness, 'discord-stub.mjs'), path.join(dir, 'server.mjs')], {
    env: {
      PATH: process.env.PATH,
      TMPDIR: temp,
      TEMP: temp,
      TMP: temp,
      RF_HARNESS_AWS_STUB: '1',
      RF_HARNESS_DISCORD_FIXTURE: fixture,
      GUILD_CLOUD_DISCORD_BOT_TOKEN: 'stub',
      GUILD_CLOUD_DISCORD_GUILD_ID: '1234',
      GUILD_CLOUD_HOST: '127.0.0.1',
      GUILD_CLOUD_PORT: String(port),
      GUILD_CLOUD_STORAGE_PATH: storage,
      GUILD_CLOUD_SECRET: SECRET,
      GUILD_CLOUD_GUILD: GUILD,
      GUILD_CLOUD_OWNER_IDS: OWNER,
      ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (out += d));
  await until(() => out.includes('Listening on '), 'the server to start', 20000).catch((error) => {
    throw new Error(out, { cause: error });
  });
  const base = `http://127.0.0.1:${port}`;
  const now = Math.floor(Date.now() / 1000);
  const session = Buffer.from(JSON.stringify({ action: 'session', guild: GUILD, discordId: OWNER, userName: 'Officer', iat: now, exp: now + 3600 })).toString('base64url');
  const token = `${session}.${crypto.createHmac('sha256', SECRET).update(session).digest('base64url')}`;
  const call = async (method, url, body) => {
    const res = await fetch(`${base}/api/guild/${encodeURIComponent(GUILD)}${url}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };
  const edit = async (doc, ops) => {
    const res = await call('POST', `/docs/${doc}/ops`, { opId: `simc-server-${doc.replace('/', '-')}`, ops: ops.map(([at, value]) => ({ op: 'set', path: at, value })) });
    assert.equal(res.status, 200, JSON.stringify(res.body));
  };
  return { base, call, edit, stop: () => stopChild(child) };
};

const PLAYER = [['players', 'pteam001'], { name: 'P', role: 'tank', discordId: '20000000002', note: '', order: 1 }];
const char = (cid, name) => [['chars', cid], { player: 'pteam001', name, realm: 'Area 52', class: 'PALADIN', spec: 66, status: 'main' }];

/** Blizzard's armory with one answer for everybody, and the paths it was asked for. */
const startArmory = async () => {
  const asked = [];
  const answers = [
    [/^\/token$/, { access_token: 't', expires_in: 3600 }],
    [/\/equipment$/, { equipped_items: [{ slot: { type: 'NECK' }, item: { id: 101 }, level: { value: 690 } }] }],
    [/\/specializations$/, { specializations: [{ specialization: { id: 66 }, loadouts: [{ is_active: true, talent_loadout_code: 'CODE' }] }] }],
    [/^\/profile\/wow\/character\/area-52\/[a-z]+$/, { level: 90, race: { name: 'Human' }, character_class: { name: 'Paladin' }, active_spec: { id: 66 } }],
  ];
  const server = http.createServer((req, res) => {
    const { pathname } = new URL(req.url, 'http://x');
    asked.push(pathname);
    const answer = answers.find(([match]) => match.test(pathname))?.[1];
    res.writeHead(answer ? 200 : 404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(answer ?? {}));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  return {
    asked,
    env: {
      GUILD_CLOUD_BLIZZARD_CLIENT_ID: 'id',
      GUILD_CLOUD_BLIZZARD_CLIENT_SECRET: 'secret',
      GUILD_CLOUD_BLIZZARD_API: url,
      GUILD_CLOUD_BLIZZARD_OAUTH: `${url}/token`,
      GUILD_CLOUD_RAIDERIO_API: `${url}/raiderio`,
    },
    stop: () => {
      server.closeAllConnections();
      server.close();
    },
  };
};

test('the roster asks the armory for talents only while the SimC path is a file', { timeout: 60000 }, async () => {
  const storage = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-simc-server-'));
  const simc = path.join(storage, 'simc.exe');
  const armory = await startArmory();
  const server = await startServer(storage, { ...armory.env, GUILD_CLOUD_SIMC_PATH: simc });
  /** What a refresh of one character saved. */
  const refreshed = async (key) => {
    await until(async () => (await server.call('POST', '/roster/refresh', { keys: [key] })).body.queued === 1, `the refresh of ${key}`);
    const saved = () => JSON.parse(fs.readFileSync(path.join(storage, 'roster', 'profiles.json'), 'utf8')).chars[key]?.armory?.data;
    return until(saved, `the armory's answer for ${key}`);
  };
  try {
    await server.edit('roster/team', [PLAYER, char('haaaaaa1', 'Aaa'), char('hbbbbbb1', 'Bbb')]);
    const without = await refreshed('aaa-area52');
    assert.equal(without.gear.length, 1);
    assert.equal(without.sim, undefined);
    assert.deepEqual(armory.asked.filter((p) => p.endsWith('/specializations')), []);

    fs.writeFileSync(simc, '');
    assert.equal((await refreshed('bbb-area52')).sim.talents, 'CODE');
  } finally {
    await server.stop();
    armory.stop();
    fs.rmSync(storage, { recursive: true, force: true });
  }
});

/** simc-fake.mjs as a program of its own, which the SimC path must be. */
const fakeProgram = () => {
  const fake = fakeSimc();
  fs.writeFileSync(fake.path, `#!${process.execPath}\n${fs.readFileSync(fake.path, 'utf8')}`);
  fs.chmodSync(fake.path, 0o755);
  return fake;
};
const noScripts = process.platform === 'win32' && 'Windows starts no script as a program';

test('the flush before an update stops the running sim, which waits in the queue', { timeout: 60000, skip: noScripts }, async () => {
  const storage = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-simc-server-'));
  const write = (file, value) => {
    fs.mkdirSync(path.join(storage, path.dirname(file)), { recursive: true });
    fs.writeFileSync(path.join(storage, file), JSON.stringify(value));
  };
  const at = Date.now();
  const raid = { id: 1320, name: 'Test Vault' };
  write('journal/instance-1320.json', { at, instance: { ...raid, encounters: [{ id: 500, name: 'Warden' }] } });
  write('journal/raw-500.json', { name: 'Warden', instance: raid, items: [{ item: { id: 200, name: 'Item 200' } }] });
  write('journal/items.json', { 200: { name: 'Item 200', slot: 'NECK', itemClass: 4, subclass: 0, mainStats: [] } });
  const sim = character(66, [gearOf('MAIN_HAND', 100, { inv: 'WEAPON' }), gearOf('NECK', 101)]);
  write('roster/profiles.json', { v: 1, chars: { 'aaa-area52': { armory: { at, data: { gear: [], sim } } } } });
  const fake = fakeProgram();
  fake.mode({ hang: true });
  const server = await startServer(storage, { GUILD_CLOUD_SIMC_PATH: fake.path });
  let pid = null;
  try {
    await server.edit('roster/team', [PLAYER, char('haaaaaa1', 'Aaa')]);
    await server.edit('loot/settings', [
      [['seasons', 'smid2'], { label: 'Season 2', startAt: 1700000000000, raids: [raid.id] }],
      [['simLevels', String(raid.id)], { ilvl: 700 }],
    ]);
    const { body: asked } = await server.call('POST', '/loot/simc', { cids: ['haaaaaa1'], content: 'raid-myth' });
    assert.equal(asked.queued?.length, 1, JSON.stringify(asked));
    ({ pid } = await until(() => fake.calls()[0], 'the sim to start'));

    const flushed = await (await fetch(`${server.base}/internal/flush`, { method: 'POST' })).json();
    assert.equal(flushed.ok, true, JSON.stringify(flushed));
    assert.ok(!alive(pid), 'stopped');
    const { body: after } = await server.call('GET', '/loot/simc');
    assert.deepEqual([after.running, after.queue.map((j) => j.cid), after.blocked?.kind], [null, ['haaaaaa1'], 'restart']);
  } finally {
    await server.stop();
    if (pid && alive(pid)) process.kill(pid, 'SIGKILL');
    fs.rmSync(path.dirname(fake.path), { recursive: true, force: true });
    fs.rmSync(storage, { recursive: true, force: true });
  }
});
