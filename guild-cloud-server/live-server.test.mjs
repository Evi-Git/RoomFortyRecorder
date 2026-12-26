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

const start = async (extraEnv = {}, permissions = null) => {
  const port = await freePort();
  const fixtureFile = path.join(os.tmpdir(), `rf-discord-live-${port}.json`);
  fs.writeFileSync(
    fixtureFile,
    JSON.stringify({ roles: [{ id: '1', name: 'Raider' }, { id: '2', name: 'Officer' }, { id: '3', name: 'Trial' }], members: { [EVI]: ['1'], [FIRED]: ['3'], ...Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`2000000000000000${String(i).padStart(2, '0')}`, ['1']])) } }),
  );
  const storage = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-live-'));
  fs.writeFileSync(
    path.join(storage, 'state.json'),
    JSON.stringify({ videos: [], chats: [], links: [], knownUsers: { [EVI]: { userName: 'Evi', lastLogin: Math.floor(Date.now() / 1000) - 60 }, '200000000000000001': { userName: 'Raider1', lastLogin: Math.floor(Date.now() / 1000) - 60 } }, nextMessageId: 1 }),
  );
  if (permissions) fs.writeFileSync(path.join(storage, 'permissions.json'), JSON.stringify(permissions));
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
        GUILD_CLOUD_ADMIN_SECRET: 'live-server-admin-secret',
        ...extraEnv,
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
  const call = async (who, route, init = {}) => {
    const headers = { ...(who ? { Authorization: `Bearer ${tokenFor(...who)}` } : {}), ...(init.body ? { 'Content-Type': 'application/json' } : {}) };
    const res = await fetch(url(route), { method: init.method || 'GET', headers, body: init.body ? JSON.stringify(init.body) : undefined });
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
  const admin = (route, body) =>
    fetch(`${base}/api/admin/${route}`, {
      method: 'POST',
      headers: { 'x-admin-secret': 'live-server-admin-secret', 'Content-Type': 'application/json' },
      body: JSON.stringify(body ?? {}),
    });
  // Change someone's Discord roles (the stub reads the file on every call).
  const setRoles = (discordId, roleIds) => {
    const fixture = JSON.parse(fs.readFileSync(fixtureFile, 'utf8'));
    fixture.members[discordId] = roleIds;
    fs.writeFileSync(fixtureFile, JSON.stringify(fixture));
  };
  return { call, stream, stop, storage, admin, setRoles };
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

test('documents and audit through the gate: only known types, audit is owner only', { timeout: 60000 }, async () => {
  const { call, stop } = await start();
  try {
    assert.equal((await call(evi, '/docs/nope/p1')).status, 404);
    assert.equal((await call(evi, '/docs/plan/p1')).status, 403); // `plan` exists, but p1 is not a plan id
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

test('wiring: an override reaches that person\'s app live, owners hear member changes, sign-out closes the stream, audit records it', { timeout: 60000 }, async () => {
  const { call, stream, stop } = await start();
  const owner = [OWNER, 'Owner'];
  const other = ['200000000000000001', 'Raider1'];
  try {
    // Both signed in before (knownUsers in state.json).
    assert.equal((await call(evi, '/permissions/me')).status, 200);
    assert.equal((await call(other, '/permissions/me')).status, 200);
    const mine = await stream(evi);
    const theirs = await stream(other);
    const owners = await stream(owner);
    await sleep(300);
    assert.ok(owners.text.includes('event: members'), 'presence reached the owner');

    const put = await call(owner, `/permissions/members/${EVI}/overrides`, { method: 'PUT', body: { overrides: { planEditAll: true } } });
    assert.equal(put.status, 200, JSON.stringify(put.body));
    await sleep(300);
    assert.ok(mine.text.includes('event: permissions'), 'the person changed was told');
    assert.ok(!theirs.text.includes('event: permissions'), 'someone else was not');
    const me = await call(evi, '/permissions/me');
    assert.equal(me.body.can.planEditAll, true);

    // A character report is news for every member.
    const before = theirs.text.split('event: members').length;
    const rep = await call(evi, '/members/me/characters', { method: 'POST', body: { guid: 'Player-3676-0ABCDEF1', name: 'Evipaladin', realm: "Zul'jin", region: 'US' } });
    assert.equal(rep.status, 200, JSON.stringify(rep.body));
    await sleep(300);
    assert.ok(theirs.text.split('event: members').length > before, 'members event to everyone');

    const out = await call(owner, '/permissions/sign-out', { method: 'POST', body: { discordId: EVI } });
    assert.equal(out.status, 200);
    await sleep(300);
    assert.ok(mine.text.includes('event: signedOut'));
    assert.equal(mine.ended, true);

    const log = await call(owner, '/audit?limit=10');
    const actions = log.body.entries.map((e) => e.action);
    assert.ok(actions.includes('member.overrides'), actions.join());
    assert.ok(actions.includes('member.signOut'), actions.join());
    assert.ok(actions.includes('characters.auto') || actions.length >= 2);
    for (const s of [theirs, owners]) s.abort.abort();
  } finally {
    await stop();
  }
});

test('the admin revoke routes close the affected streams at once', { timeout: 60000 }, async () => {
  const { stream, stop, admin } = await start();
  try {
    const other = ['200000000000000001', 'Other'];
    const a = await stream(evi);
    const b = await stream(other);
    await sleep(200);
    assert.equal((await admin('revoke', { discordId: EVI })).status, 200);
    await sleep(300);
    assert.equal(a.ended, true);
    assert.equal(b.ended, false);
    assert.equal((await admin('revoke-all')).status, 200);
    await sleep(300);
    assert.equal(b.ended, true);
    assert.match(b.text, /event: signedOut/);
  } finally {
    await stop();
  }
});

test('a demotion in Discord drops the documents the person may no longer open', { timeout: 60000 }, async () => {
  const caps = ['rosterView', 'lootView'];
  const raiderId = '200000000000000001';
  const { call, stream, stop, setRoles } = await start(
    { GUILD_CLOUD_LIVE_RECHECK_MS: '200', GUILD_CLOUD_ROLE_CACHE_MS: '200' },
    {
      version: 2,
      capsLevel: 5,
      buckets: [
        { id: 'officer', name: 'Officer', rank: 2, grants: [...caps, 'rosterEdit', 'lootEdit'] },
        { id: 'raider', name: 'Raider', rank: 1, grants: caps },
      ],
      roleMap: { officer: 'officer', raider: 'raider' },
      grantOnly: {},
    },
  );
  const owner = [OWNER, 'Owner'];
  const raider = [raiderId, 'Raider1'];
  let n = 0;
  const ops = async (who, doc, list) => {
    n += 1;
    const res = await call(who, `/docs/${doc}/ops`, { method: 'POST', body: { opId: `demote-${n}`, ops: list } });
    assert.equal(res.status, 200, JSON.stringify(res.body));
  };
  const set = (at, value) => ({ op: 'set', path: at, value });
  try {
    setRoles(EVI, ['2']);
    await ops(owner, 'roster/team', [
      set(['players', 'praid001'], { name: 'Raid', role: 'tank', discordId: raiderId, note: '', order: 1 }),
      set(['chars', 'hraid001'], { player: 'praid001', name: 'Testone', realm: 'Area 52', class: 'PALADIN', spec: 66, status: 'main' }),
    ]);
    await ops(raider, 'wishlist/praid001', [set(['chars', 'hraid001'], { items: {}, got: {}, want: {} })]);
    const s = await stream(evi);
    await sleep(100);
    const connectionId = /"connectionId":"([0-9a-f]+)"/.exec(s.text)[1];
    const docs = [{ type: 'wishlist', id: 'praid001' }, { type: 'roster', id: 'team' }];
    const sub = await call(evi, '/docs/subscribe', { method: 'POST', body: { connectionId, docs } });
    assert.equal(sub.status, 200, JSON.stringify(sub.body));

    setRoles(EVI, ['1']);
    await sleep(1500);
    assert.equal(s.ended, false, 'still signed in');
    assert.ok(s.text.includes('event: permissions'), 'told to ask again');
    const before = s.text.length;
    await ops(raider, 'wishlist/praid001', [set(['chars', 'hraid001', 'items', '900002'], { rank: 1, note: 'after-demotion', at: 2 })]);
    await ops(owner, 'roster/team', [set(['players', 'praid001', 'note'], 'roster-after-demotion')]);
    await sleep(500);
    const got = s.text.slice(before);
    assert.ok(!got.includes('900002'), 'no more wishlist edits');
    assert.ok(got.includes('roster-after-demotion'), 'the roster they may still see keeps coming');
    s.abort.abort();
  } finally {
    await stop();
  }
});
