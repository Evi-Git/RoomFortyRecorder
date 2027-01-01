// The real server with Discord stubbed: two members whose roles map to
// different buckets, the owner changing the role map and a person's overrides,
// and what each of them can do on the very next request.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { freePort, stopChild } from './test-helpers.mjs';

const dir = path.dirname(fileURLToPath(import.meta.url));
const harness = path.join(dir, '..', 'tools', 'harness');

const SECRET = 'perm-e2e-secret-value-long-enough-0123';
const GUILD = 'Room Forty';
const OWNER = '100000000000000001';
const ALICE = '100000000000000011'; // Raider
const CARL = '100000000000000012'; // Trial
const LOST = '100000000000000013'; // a role nobody maps
const G = `/api/guild/${encodeURIComponent(GUILD)}`;
const PD = `${G}/pulldesk`;

const tokenFor = (discordId, userName) => {
  const now = Math.floor(Date.now() / 1000);
  const body = Buffer.from(
    JSON.stringify({ action: 'session', guild: GUILD, discordId, userName, iat: now, exp: now + 3600 }),
  ).toString('base64url');
  return `${body}.${crypto.createHmac('sha256', SECRET).update(body).digest('base64url')}`;
};

// Discord's OAuth endpoints, which the shared stub doesn't answer: the "code"
// is the Discord ID of whoever signs in.
const OAUTH_PRELOAD = `
const inner = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  const reply = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (url.hostname === 'discord.com' && url.pathname.endsWith('/oauth2/token')) {
    return reply({ access_token: 'tok-' + new URLSearchParams(String(init.body)).get('code') });
  }
  if (url.hostname === 'discord.com' && url.pathname.endsWith('/users/@me')) {
    const id = String(init.headers.Authorization).replace('Bearer tok-', '');
    return reply({ id, username: 'user' + id.slice(-2) });
  }
  return inner(input, init);
};
`;

const startServer = async () => {
  const port = await freePort();
  const fixtureFile = path.join(os.tmpdir(), `rf-discord-permse2e-${port}.json`);
  const writeFixture = (extra = {}) =>
    fs.writeFileSync(
      fixtureFile,
      JSON.stringify({
        roles: [
          { id: '1', name: 'Raider', position: 2 },
          { id: '2', name: 'Trial', position: 1 },
          { id: '3', name: 'Alumni', position: 3 },
        ],
        members: { [ALICE]: ['1'], [CARL]: ['2'], [LOST]: ['3'], [OWNER]: [] },
        ...extra,
      }),
    );
  writeFixture();
  const oauthFile = path.join(os.tmpdir(), `rf-oauth-stub-${port}.mjs`);
  fs.writeFileSync(oauthFile, OAUTH_PRELOAD);
  const storage = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-perm-e2e-'));
  fs.writeFileSync(
    path.join(storage, 'state.json'),
    JSON.stringify({
      videos: [],
      chats: [],
      links: [],
      knownUsers: {
        [ALICE]: { userName: 'Alice', lastLogin: 100 },
        [CARL]: { userName: 'Carl', lastLogin: 200 },
        [LOST]: { userName: 'Lost', lastLogin: 300 },
      },
      nextMessageId: 1,
    }),
  );
  const child = spawn(
    process.execPath,
    [
      '--import', path.join(harness, 'aws-stub.mjs'),
      '--import', path.join(harness, 'discord-stub.mjs'),
      '--import', oauthFile,
      path.join(dir, 'server.mjs'),
    ],
    {
      env: {
        PATH: process.env.PATH,
        RF_HARNESS_AWS_STUB: '1',
        RF_HARNESS_DISCORD_FIXTURE: fixtureFile,
        GUILD_CLOUD_DISCORD_BOT_TOKEN: 'stub',
        GUILD_CLOUD_DISCORD_CLIENT_ID: 'client',
        GUILD_CLOUD_DISCORD_CLIENT_SECRET: 'secret',
        GUILD_CLOUD_DISCORD_REDIRECT_URI: 'https://example.test/auth/discord/callback',
        GUILD_CLOUD_DISCORD_GUILD_ID: '1234',
        GUILD_CLOUD_DISCORD_ALLOWED_ROLES: 'Raider,Trial',
        GUILD_CLOUD_HOST: '127.0.0.1',
        GUILD_CLOUD_PORT: String(port),
        GUILD_CLOUD_STORAGE_PATH: storage,
        GUILD_CLOUD_SECRET: SECRET,
        GUILD_CLOUD_ADMIN_SECRET: 'perm-e2e-admin',
        GUILD_CLOUD_GUILD: GUILD,
        GUILD_CLOUD_OWNER_IDS: OWNER,
        GUILD_CLOUD_RATE_LIMIT: 'off',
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
  const call = async (method, url, { who, headers = {}, body } = {}) => {
    const res = await fetch(`${base}${url}`, {
      method,
      redirect: 'manual',
      headers: {
        'Content-Type': 'application/json',
        ...(who ? { Authorization: `Bearer ${tokenFor(...who)}` } : {}),
        ...headers,
      },
      body: ['GET', 'HEAD'].includes(method) ? undefined : JSON.stringify(body ?? {}),
    });
    return { status: res.status, body: await res.json().catch(() => null), location: res.headers.get('location') };
  };
  const stop = async () => {
    child.removeAllListeners('exit');
    await stopChild(child);
    fs.rmSync(storage, { recursive: true, force: true });
    fs.rmSync(fixtureFile, { force: true });
    fs.rmSync(oauthFile, { force: true });
  };
  return { call, stop, storage, base };
};

const owner = [OWNER, 'Owner'];
const alice = [ALICE, 'Alice'];
const carl = [CARL, 'Carl'];
const lost = [LOST, 'Lost'];

// Signs in through the OAuth callback as `id` and answers where it redirected.
const signIn = async (call, id) => {
  const start = await call('GET', '/auth/discord/start?callback=http://127.0.0.1:5555/callback');
  const state = new URL(start.location).searchParams.get('state');
  return call('GET', `/auth/discord/callback?state=${state}&code=${id}`);
};

test('the role map decides who signs in and which bucket they get, and a change applies on the next request', { timeout: 120000 }, async () => {
  const { call, stop } = await startServer();
  try {
    // Today's setup, untouched: both roles sign in, both see Analysis (everyone does).
    assert.equal((await call('GET', `${PD}/season`, { who: alice })).status, 200);
    assert.equal((await call('GET', `${PD}/season`, { who: carl })).status, 200);
    assert.equal((await call('GET', `${PD}/season`, { who: lost })).status, 401, 'a role that never signed in still does not');
    assert.match(
      (await call('GET', `${PD}/season`, { who: lost })).body.error,
      /Your Discord roles no longer allow access/,
    );

    const table = await call('GET', `${G}/permissions`, { who: owner });
    assert.equal(table.status, 200);
    assert.equal(table.body.version, 2);
    assert.deepEqual(Object.keys(table.body.roleMap).sort(), ['raider', 'trial']);
    // The derived buckets: Officer and Raider+ had grants, everyone else is Member.
    assert.deepEqual(table.body.buckets.map((b) => b.id), ['officer', 'raider-plus', 'member']);
    assert.deepEqual((await call('GET', `${G}/permissions/me`, { who: alice })).body.buckets, ['member']);

    // Raider and Trial go in different buckets: raiders see Analysis, trials do not.
    const saved = await call('PUT', `${G}/permissions`, {
      who: owner,
      body: {
        buckets: [
          { id: 'raider', name: 'Raider', rank: 2, grants: ['analysisView', 'planView'] },
          { id: 'trial', name: 'Trial', rank: 1, grants: ['planView'] },
        ],
        roleMap: { raider: 'raider', trial: 'trial' },
      },
    });
    assert.equal(saved.status, 200);
    assert.equal((await call('GET', `${PD}/season`, { who: alice })).status, 200);
    const denied = await call('GET', `${PD}/season`, { who: carl });
    assert.equal(denied.status, 403);
    assert.equal(denied.body.error, 'Your Discord role cannot see Analysis');
    const aliceMe = await call('GET', `${G}/permissions/me`, { who: alice });
    const carlMe = await call('GET', `${G}/permissions/me`, { who: carl });
    assert.deepEqual([aliceMe.body.buckets, carlMe.body.buckets], [['raider'], ['trial']]);
    assert.deepEqual([aliceMe.body.can.analysisView, carlMe.body.can.analysisView], [true, false]);
    assert.deepEqual([aliceMe.body.can.planView, carlMe.body.can.planView], [true, true]);

    // View as a bucket: exactly that bucket; admin routes ignore it.
    assert.equal((await call('GET', `${PD}/season`, { who: owner, headers: { 'X-View-As-Role': 'raider' } })).status, 200);
    assert.equal((await call('GET', `${PD}/season`, { who: owner, headers: { 'X-View-As-Role': 'trial' } })).status, 403);
    assert.equal((await call('GET', `${PD}/season`, { who: owner, headers: { 'X-View-As-Role': 'ghost' } })).status, 403);
    assert.equal((await call('GET', `${G}/permissions`, { who: owner, headers: { 'X-View-As-Role': 'trial' } })).status, 200);
    assert.equal((await call('GET', `${PD}/season`, { who: alice, headers: { 'X-View-As-Role': 'trial' } })).status, 200, 'not the owner: header ignored');

    // Take the trial role off the map: Carl is out on his very next request.
    assert.equal(
      (await call('PUT', `${G}/permissions`, {
        who: owner,
        body: { buckets: saved.body.buckets, roleMap: { raider: 'raider' } },
      })).status,
      200,
    );
    const out = await call('GET', `${G}/permissions/me`, { who: carl });
    assert.equal(out.status, 401);
    assert.match(out.body.error, /no longer allow access/);
    assert.equal((await call('GET', `${G}/permissions/me`, { who: alice })).status, 200);
    // The lock-out guard.
    const empty = await call('PUT', `${G}/permissions`, { who: owner, body: { buckets: saved.body.buckets, roleMap: {} } });
    assert.equal(empty.status, 400);
    assert.equal(empty.body.error, 'At least one Discord role must be able to sign in');
    assert.equal((await call('GET', `${G}/permissions/me`, { who: alice })).status, 200);
    // The owner is always let in, with no role at all.
    assert.equal((await call('GET', `${G}/permissions/me`, { who: owner })).status, 200);
    // And back in again.
    await call('PUT', `${G}/permissions`, { who: owner, body: { buckets: saved.body.buckets, roleMap: { raider: 'raider', trial: 'trial' } } });
    assert.equal((await call('GET', `${G}/permissions/me`, { who: carl })).status, 200);
  } finally {
    await stop();
  }
});

test('the sign-in callback uses the role map too', { timeout: 120000 }, async () => {
  const { call, stop } = await startServer();
  try {
    const ok = await signIn(call, ALICE);
    assert.equal(ok.status, 302);
    assert.match(ok.location, /^http:\/\/127\.0\.0\.1:5555\/callback\?.*code=/);
    assert.match((await signIn(call, LOST)).location, /error=missing_room_forty_role/);
    // The owner has no Discord role here and still gets in.
    assert.match((await signIn(call, OWNER)).location, /code=/);

    // Let Alumni in, and Trial out.
    const table = await call('GET', `${G}/permissions`, { who: owner });
    const saved = await call('PUT', `${G}/permissions`, {
      who: owner,
      body: { buckets: table.body.buckets, roleMap: { raider: 'member', alumni: 'member' } },
    });
    assert.equal(saved.status, 200);
    assert.match((await signIn(call, LOST)).location, /code=/);
    assert.match((await signIn(call, CARL)).location, /error=missing_room_forty_role/);
  } finally {
    await stop();
  }
});

test('overrides apply at once, and the owner sees roles, buckets, overrides, versions and characters', { timeout: 120000 }, async () => {
  const { call, stop, storage } = await startServer();
  try {
    await call('PUT', `${G}/permissions`, {
      who: owner,
      body: {
        buckets: [
          { id: 'raider', name: 'Raider', rank: 2, grants: ['analysisView', 'planView', 'planEditOwn'] },
          { id: 'trial', name: 'Trial', rank: 1, grants: ['planView'] },
        ],
        roleMap: { raider: 'raider', trial: 'trial' },
      },
    });
    assert.equal((await call('GET', `${PD}/season`, { who: carl })).status, 403);
    const v = { 'X-App-Version': '1.9.178', 'X-Addon-Version': '0.2.6' };
    await call('GET', `${G}/permissions/me`, { who: alice, headers: v });
    await call('GET', `${G}/permissions/me`, { who: carl, headers: { 'X-App-Version': 'not a version', 'X-Addon-Version': 'none' } });
    await call('GET', `${G}/permissions/me`, { who: alice, headers: { 'X-Addon-Version': 'not one' } });

    // Allow for Carl, deny for Alice.
    let r = await call('PUT', `${G}/permissions/members/${CARL}/overrides`, { who: owner, body: { overrides: { analysisView: true } } });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.overrides, { analysisView: true });
    assert.equal((await call('GET', `${PD}/season`, { who: carl })).status, 200);
    r = await call('PUT', `${G}/permissions/members/${ALICE}/overrides`, { who: owner, body: { overrides: { analysisView: false, planEditOwn: false } } });
    assert.equal(r.status, 200);
    const denied = await call('GET', `${PD}/season`, { who: alice });
    assert.equal(denied.status, 403);
    const me = await call('GET', `${G}/permissions/me`, { who: alice });
    assert.deepEqual(me.body.overrides, { analysisView: false, planEditOwn: false });
    assert.equal(me.body.can.planEditOwn, false);
    // Not the owner's own row, not for anyone else, not unknown keys.
    assert.equal((await call('PUT', `${G}/permissions/members/${OWNER}/overrides`, { who: owner, body: { overrides: { analysisView: false } } })).status, 400);
    assert.equal((await call('PUT', `${G}/permissions/members/${CARL}/overrides`, { who: alice, body: { overrides: { analysisView: true } } })).status, 403);
    assert.equal((await call('PUT', `${G}/permissions/members/${CARL}/overrides`, { who: owner, body: { overrides: { nope: true } } })).status, 400);
    assert.equal((await call('PUT', `${G}/permissions/members/123/overrides`, { who: owner, body: { overrides: { analysisView: true } } })).status, 400);

    // The characters, as the app reports them and as an officer links them.
    const g1 = 'Player-3676-0A1B2C3D';
    assert.equal((await call('POST', `${G}/members/me/characters`, { who: alice, body: { guid: g1, name: 'Evi', realm: 'Area 52', region: 'US' } })).body.linked, true);
    assert.equal((await call('PUT', `${G}/members/${CARL}/characters`, { who: alice, body: { add: [{ name: 'Cy', realm: 'Area 52' }] } })).status, 403);
    const linked = await call('PUT', `${G}/members/${CARL}/characters`, { who: owner, body: { add: [{ name: 'Cy', realm: 'Area 52' }] } });
    assert.equal(linked.status, 200);
    assert.equal(linked.body.characters[0].source, 'manual');
    const list = await call('GET', `${G}/members`, { who: carl });
    assert.equal(list.status, 200);
    assert.deepEqual(list.body.members.map((m) => m.userName), ['Alice', 'Carl', 'Owner'], 'Lost has no mapped role: not listed');
    assert.deepEqual(list.body.members.find((m) => m.discordId === ALICE).buckets, ['raider']);
    assert.equal(list.body.members.find((m) => m.discordId === ALICE).characters[0].name, 'Evi');
    assert.equal('guid' in list.body.members.find((m) => m.discordId === ALICE).characters[0], false, 'public member list omits guids');
    assert.ok(!JSON.stringify(list.body).includes('overrides') && !JSON.stringify(list.body).includes('1.9.178'));
    assert.ok(!JSON.stringify(list.body).includes('addonVersion') && !JSON.stringify(list.body).includes('0.2.6'));

    // Owner view.
    const full = await call('GET', `${G}/permissions/members`, { who: owner });
    assert.equal(full.status, 200);
    const row = (id) => full.body.members.find((m) => m.discordId === id);
    assert.deepEqual([row(ALICE).roles, row(ALICE).buckets, row(ALICE).appVersion], [['raider'], ['raider'], '1.9.178']);
    assert.deepEqual(row(ALICE).overrides, { analysisView: false, planEditOwn: false });
    assert.equal(row(ALICE).characters[0].name, 'Evi');
    assert.equal(row(ALICE).characters[0].guid, g1);
    assert.equal(typeof row(ALICE).lastSeenAt, 'number');
    assert.equal(row(ALICE).online, false);
    assert.equal(row(CARL).appVersion, null, 'a bad X-App-Version is ignored');
    // Alice's later requests carried a bad header or none: the value stays.
    assert.deepEqual([row(ALICE).addonVersion, row(CARL).addonVersion], ['0.2.6', 'none']);
    assert.deepEqual(row(LOST).roles, ['alumni']);
    assert.deepEqual(row(LOST).buckets, []);
    assert.equal(full.body.members[0].discordId === ALICE || full.body.members[0].discordId === CARL, true, 'seen most recently first');
    assert.equal((await call('GET', `${G}/permissions/members`, { who: alice })).status, 403);

    // /docs honors X-View-As-Role when the owner previews a rank without planView.
    const planPath = `${G}/docs/plan/3182-16-2026-12-01`;
    assert.equal((await call('GET', planPath, { who: owner })).status, 200);
    assert.equal((await call('GET', planPath, { who: owner, headers: { 'X-View-As-Role': 'raider' } })).status, 200);
    const addGuest = await call('PUT', `${G}/permissions`, {
      who: owner,
      body: {
        buckets: [
          { id: 'raider', name: 'Raider', rank: 3, grants: ['analysisView', 'planView', 'planEditOwn'] },
          { id: 'trial', name: 'Trial', rank: 2, grants: ['planView'] },
          { id: 'guest', name: 'Guest', rank: 1, grants: [] },
        ],
        roleMap: { raider: 'raider', trial: 'trial' },
      },
    });
    assert.equal(addGuest.status, 200);
    assert.equal((await call('GET', planPath, { who: owner, headers: { 'X-View-As-Role': 'guest' } })).status, 403);

    // Overrides and characters were written at once.
    const file = JSON.parse(fs.readFileSync(path.join(storage, 'members.json'), 'utf8'));
    assert.deepEqual(file.people[CARL].overrides, { analysisView: true });
    assert.equal(file.people[CARL].characters[0].key, 'cy-area52');

    // Remove from the members list: signed out first; overrides go, characters stay.
    const listed = async () =>
      (await call('GET', `${G}/permissions/members`, { who: owner })).body.members.map((m) => m.discordId);
    assert.equal((await call('POST', `${G}/permissions/remove`, { who: owner, body: { discordId: CARL } })).status, 409);
    assert.equal((await call('POST', `${G}/permissions/remove`, { who: alice, body: { discordId: CARL } })).status, 403);
    assert.equal((await call('POST', `${G}/permissions/remove`, { who: owner, body: { discordId: OWNER } })).status, 400);
    assert.equal((await call('POST', `${G}/permissions/sign-out`, { who: owner, body: { discordId: CARL } })).status, 200);
    assert.ok((await listed()).includes(CARL));
    assert.equal((await call('POST', `${G}/permissions/remove`, { who: owner, body: { discordId: CARL } })).status, 200);
    assert.ok(!(await listed()).includes(CARL));
    assert.equal((await call('POST', `${G}/permissions/remove`, { who: owner, body: { discordId: CARL } })).status, 400, 'already gone');
    const after = JSON.parse(fs.readFileSync(path.join(storage, 'members.json'), 'utf8'));
    assert.deepEqual(after.people[CARL].overrides, {});
    assert.equal(after.people[CARL].characters[0].key, 'cy-area52');
    const removedLog = (await call('GET', `${G}/audit?limit=50`, { who: owner })).body.entries.find((e) => e.action === 'member.remove');
    assert.equal(removedLog.target, CARL);
    assert.equal(removedLog.detail.targetName, 'Carl');
    const signOutLog = (await call('GET', `${G}/audit?limit=50`, { who: owner })).body.entries.find(
      (e) => e.action === 'member.signOut' && e.target === CARL,
    );
    assert.equal(signOutLog.detail.targetName, 'Carl');
  } finally {
    await stop();
  }
});

test('aura sounds: an officer writes a rule, a raider cannot, and it reaches the bundle', { timeout: 60000 }, async () => {
  const { call, stop } = await startServer();
  try {
    const rule = { spellId: 900101, name: 'Synthetic Brand', on: 'gain', unit: 'me', sound: 'Raid Warning' };
    const edit = (who, opId) =>
      call('POST', `${G}/docs/auras/3009/ops`, { who, body: { opId, ops: [{ op: 'set', path: ['rules', 'uabc1234'], value: rule }] } });
    assert.equal((await edit(owner, 'e2e-aura-1')).status, 200);
    const refused = await edit(alice, 'e2e-aura-2');
    assert.equal(refused.status, 403);
    assert.equal(refused.body.error, 'Only officers can change aura sounds');
    const list = await call('GET', `${G}/auras`, { who: alice });
    assert.equal(list.status, 200);
    assert.deepEqual(list.body.docs.map((d) => [d.id, d.rules]), [['3009', 1]]);
    assert.deepEqual((await call('GET', `${G}/addon/bundle`, { who: alice })).body.auraRules, { 3009: [{ id: 'uabc1234', ...rule }] });
  } finally {
    await stop();
  }
});

test('without planView the planner routes are refused, the boss debuffs too', { timeout: 60000 }, async () => {
  const { call, stop } = await startServer();
  try {
    const boss = '?encounterId=3182&difficultyId=16';
    const routes = ['/plans', '/plans/bosses', `/plans/roster${boss}`, `/plans/debuffs${boss}`, `/plans/timeline${boss}`];
    const answers = () => Promise.all(routes.map(async (route) => [route, (await call('GET', `${G}${route}`, { who: alice })).status]));
    // No pulls yet, so there is no timeline to give.
    assert.deepEqual(await answers(), routes.map((route) => [route, route.startsWith('/plans/timeline') ? 404 : 200]));
    const denied = await call('PUT', `${G}/permissions/members/${ALICE}/overrides`, { who: owner, body: { overrides: { planView: false } } });
    assert.equal(denied.status, 200);
    assert.deepEqual(await answers(), routes.map((route) => [route, 403]));
  } finally {
    await stop();
  }
});

test('CORS lets the app send its version', { timeout: 60000 }, async () => {
  const { stop, base } = await startServer();
  try {
    const options = await fetch(`${base}${G}/members`, { method: 'OPTIONS' });
    assert.equal(options.status, 204);
    assert.match(options.headers.get('access-control-allow-headers'), /X-App-Version/);
    assert.match(options.headers.get('access-control-allow-headers'), /X-Addon-Version/);
    assert.match(options.headers.get('access-control-allow-headers'), /X-View-As-Role/);
  } finally {
    await stop();
  }
});
