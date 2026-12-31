import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fsp from 'node:fs/promises';
import { createPermissions, upgradeModel, deriveV2, capabilities, EVERYONE, IMPLIES, unmatchedRoleWarnings, CAPS_LEVEL } from './permissions.mjs';
import { createMembers } from './members.mjs';

const ROLES = { '1': ['officer'], '2': ['raider'], '3': ['trial'], '9': ['evi', 'officer'] };

const setup = async (env = {}, extra = {}) => {
  const storage = await fsp.mkdtemp(path.join(os.tmpdir(), 'perm-'));
  const perms = createPermissions({
    storage,
    env: { GUILD_CLOUD_OWNER_IDS: '99999', GUILD_CLOUD_DISCORD_ALLOWED_ROLES: 'officer,raider,trial,evi', ...env },
    memberRoleNames: async (id) => ROLES[id] ?? [],
    guildRoles: async () => [
      { id: 'a', name: 'Officer', position: 3, color: 0 },
      { id: 'b', name: 'Raider', position: 2, color: 0 },
      { id: 'c', name: 'Trial', position: 1, color: 0 },
      { id: 'd', name: 'Evi', position: 9, color: 0 },
    ],
    ...extra,
  });
  const res = () => ({});
  const io = {
    readBody: async (req) => req.body,
    json: (r, status, body) => Object.assign(r, { status, body }),
    fail: (r, status, error) => Object.assign(r, { status, body: { error } }),
  };
  const call = async (who, method, rest, body, headers = {}) =>
    perms.handle({ method, body, headers, cloudUserId: who, cloudUserName: who }, res(), rest, io);
  return { storage, perms, call };
};

const req = (id, viewAs) => ({ cloudUserId: id, headers: viewAs ? { 'x-view-as-role': viewAs } : {} });

test('defaults follow the old .env role lists', async () => {
  const { perms } = await setup({ GUILD_CLOUD_LIVE_VIEWER_ROLES: 'Raider,Officer' });
  assert.equal(await perms.can(req('2'), 'liveWatch'), true);
  assert.equal(await perms.can(req('3'), 'liveWatch'), false);
  assert.equal(await perms.can(req('3'), 'analysisView'), true); // everyone
  assert.equal(await perms.can(req('2'), 'clipSendAny'), false);
  assert.equal(await perms.can(req('1'), 'clipSendAny'), true);
  assert.equal(await perms.can(req('1'), 'nonsense'), false);
});

// A save of the current model with one change, the way the Admin page sends it.
const saveWith = async (call, change) => {
  const got = await call('99999', 'GET', []);
  const next = {
    buckets: got.body.buckets.map((b) => ({ ...b })),
    roleMap: { ...got.body.roleMap },
  };
  change(next);
  return call('99999', 'PUT', [], next);
};

test('owner can do everything; view as a bucket answers as exactly that bucket', async () => {
  const { perms, call } = await setup();
  assert.equal(await perms.can(req('99999'), 'recruit'), true);
  // "trial" has no bucket of its own (no grants), so viewing as it grants nothing.
  assert.equal(await perms.can(req('99999', 'trial'), 'clipSendAny'), false);
  assert.equal(await perms.can(req('99999', 'trial'), 'analysisView'), false);
  assert.equal(await perms.can(req('99999', 'officer'), 'clipSendAny'), true);
  assert.equal(await perms.can(req('99999', 'officer'), 'liveWatch'), true);
  assert.equal(await perms.can(req('99999', 'member'), 'analysisView'), true);
  assert.equal(await perms.can(req('99999', 'member'), 'liveWatch'), false);
  // The old "@everyone" view is the member bucket.
  assert.equal(await perms.can(req('99999', EVERYONE), 'analysisView'), true);
  // Someone else can't use the header.
  assert.equal(await perms.can(req('3', 'officer'), 'clipSendAny'), false);
  const me = await call('99999', 'GET', ['me'], undefined, { 'x-view-as-role': 'member' });
  assert.equal(me.body.owner, true);
  assert.equal(me.body.viewAs, 'member');
  // The rank's name, so the app never shows the slug (N12).
  assert.equal(me.body.viewAsName, 'Member');
  assert.deepEqual(me.body.buckets, ['member']);
  assert.equal(me.body.can.liveWatch, false);
  assert.equal(me.body.can.analysisView, true);
  assert.equal(me.body.can.planView, true);
  const unknown = await call('99999', 'GET', ['me'], undefined, { 'x-view-as-role': 'nope' });
  assert.deepEqual(unknown.body.buckets, []);
  assert.equal(unknown.body.viewAsName, null);
  assert.ok(Object.values(unknown.body.can).every((v) => v === false));
});

test('view as ignores the owner\'s own overrides and the owner\'s roles', async () => {
  const members = createMembers({ storage: await fsp.mkdtemp(path.join(os.tmpdir(), 'perm-m-')) });
  const { perms } = await setup({}, { overridesOf: members.overridesOf, setOverrides: members.setOverrides });
  await members.setOverrides('1', { liveWatch: false });
  assert.equal(await perms.can(req('1'), 'liveWatch'), false);
  // Viewing as the officer bucket is the bucket alone, whoever is looking.
  assert.equal(await perms.can(req('99999', 'officer'), 'liveWatch'), true);
});

test('Edit Analysis needs See Analysis too (1.9.159), after overrides', async () => {
  const members = createMembers({ storage: await fsp.mkdtemp(path.join(os.tmpdir(), 'perm-m-')) });
  const { perms, call } = await setup({}, { overridesOf: members.overridesOf, setOverrides: members.setOverrides });
  // Officers may edit, trials may only see; then trials lose See Analysis
  // while keeping Edit: they can do neither.
  const put = (trial) =>
    call('99999', 'PUT', [], {
      buckets: [
        { id: 'officer', name: 'Officer', rank: 2, grants: ['analysisView', 'analysisEdit'] },
        { id: 'trial', name: 'Trial', rank: 1, grants: trial },
      ],
      roleMap: { officer: 'officer', trial: 'trial', raider: 'trial' },
    });
  assert.equal((await put(['analysisView', 'analysisEdit'])).status, 200);
  assert.equal(await perms.can(req('3'), 'analysisEdit'), true);
  assert.equal((await put(['analysisEdit'])).status, 200);
  assert.equal(await perms.can(req('3'), 'analysisEdit'), false);
  assert.equal(await perms.canUser('3', 'analysisEdit'), false);
  assert.equal(await perms.can(req('1'), 'analysisEdit'), true);
  // "View as" trial answers the same; the owner themselves keeps everything.
  assert.equal(await perms.can(req('99999', 'trial'), 'analysisEdit'), false);
  assert.equal(await perms.can(req('99999'), 'analysisEdit'), true);
  assert.equal((await call('3', 'GET', ['me'])).body.can.analysisEdit, false);

  // An override that denies See Analysis takes Edit Analysis away too.
  await members.setOverrides('1', { analysisView: false });
  assert.equal(await perms.can(req('1'), 'analysisView'), false);
  assert.equal(await perms.can(req('1'), 'analysisEdit'), false);
  // Allowing Edit alone (no See) does nothing; allowing both works.
  await members.setOverrides('3', { analysisEdit: true });
  assert.equal(await perms.can(req('3'), 'analysisEdit'), false);
  await members.setOverrides('3', { analysisView: true });
  assert.equal(await perms.can(req('3'), 'analysisEdit'), true);
  // The new plan capabilities follow the same rule.
  await members.setOverrides('2', { planView: false, planEditOwn: true, planEditAll: true });
  assert.equal(await perms.can(req('2'), 'planEditOwn'), false);
  assert.equal(await perms.can(req('2'), 'planEditAll'), false);
  // And so does the roster.
  await members.setOverrides('2', { rosterView: false, rosterEdit: true });
  assert.equal(await perms.can(req('2'), 'rosterEdit'), false);
  await members.setOverrides('2', { rosterView: true });
  assert.equal(await perms.can(req('2'), 'rosterEdit'), true);
});

test('overrides: allow beats no grant, deny beats a grant, null removes, the owner is untouched', async () => {
  const members = createMembers({ storage: await fsp.mkdtemp(path.join(os.tmpdir(), 'perm-m-')) });
  const { perms, call } = await setup({}, {
    overridesOf: members.overridesOf,
    setOverrides: members.setOverrides,
    listMembers: () => ({
      now: 1,
      members: ['1', '2', '3', '99999'].map((discordId) => ({ discordId, userName: `u${discordId}`, lastLogin: 1, signedOut: false })),
    }),
  });
  // Raider: no clipSendAny; officer: has it.
  assert.equal(await perms.can(req('2'), 'clipSendAny'), false);
  assert.equal(await perms.can(req('1'), 'clipSendAny'), true);
  let r = await call('99999', 'PUT', ['members', '2', 'overrides'], { overrides: { clipSendAny: true, liveWatch: false } });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.overrides, { clipSendAny: true, liveWatch: false });
  assert.deepEqual(r.body.buckets, ['member']);
  assert.equal(await perms.can(req('2'), 'clipSendAny'), true);
  assert.equal(await perms.canUser('2', 'clipSendAny'), true);
  // raider is in the member bucket here, which has no liveWatch; officers do.
  r = await call('99999', 'PUT', ['members', '1', 'overrides'], { overrides: { liveWatch: false } });
  assert.equal(r.status, 200);
  assert.equal(await perms.can(req('1'), 'liveWatch'), false);
  assert.equal((await call('1', 'GET', ['me'])).body.can.liveWatch, false);
  assert.deepEqual((await call('1', 'GET', ['me'])).body.overrides, { liveWatch: false });
  assert.equal((await call('1', 'GET', ['me'])).body.can.clipSendAny, true);
  // null removes it again.
  r = await call('99999', 'PUT', ['members', '1', 'overrides'], { overrides: { liveWatch: null } });
  assert.deepEqual(r.body.overrides, {});
  assert.equal(await perms.can(req('1'), 'liveWatch'), true);
  // Only the owner; never the owner's own row; known keys and values only.
  assert.equal((await call('1', 'PUT', ['members', '2', 'overrides'], { overrides: { liveWatch: true } })).status, 403);
  assert.equal((await call('99999', 'PUT', ['members', '99999', 'overrides'], { overrides: { liveWatch: false } })).status, 400);
  assert.equal((await call('99999', 'PUT', ['members', '2', 'overrides'], { overrides: { nonsense: true } })).status, 400);
  assert.equal((await call('99999', 'PUT', ['members', '2', 'overrides'], { overrides: { liveWatch: 'yes' } })).status, 400);
  assert.equal((await call('99999', 'PUT', ['members', '2', 'overrides'], { overrides: [] })).status, 400);
  assert.equal((await call('99999', 'PUT', ['members', '2', 'overrides'], {})).status, 400);
  assert.equal((await call('99999', 'PUT', ['members', '404', 'overrides'], { overrides: { liveWatch: true } })).status, 400);
  assert.equal((await call('99999', 'PUT', ['members', '__proto__', 'overrides'], { overrides: { liveWatch: true } })).status, 400);
  // The owner's answer never depends on overrides.
  assert.equal(await perms.can(req('99999'), 'liveWatch'), true);
});

test('only the owner reads and saves buckets; a saved role map applies and survives a restart', async () => {
  const { perms, call, storage } = await setup();
  assert.equal((await call('1', 'GET', [])).status, 403);
  assert.equal((await call('1', 'PUT', [], {})).status, 403);
  const table = await call('99999', 'GET', []);
  assert.equal(table.status, 200);
  assert.equal(table.body.version, 2);
  assert.equal(table.body.customized, false);
  assert.equal(table.body.roles.length, 4);
  // The owner is "99999" here; as "Evi", their own role is left out.
  const asEvi = await perms.handle(
    { method: 'GET', headers: {}, cloudUserId: '99999', cloudUserName: 'Evi' },
    {},
    [],
    { readBody: async () => ({}), json: (r, status, body) => Object.assign(r, { status, body }), fail: () => {} },
  );
  assert.ok(!asEvi.body.roles.some((r) => r.name === 'Evi'));
  const keys = table.body.capabilities.map((c) => c.key);
  assert.deepEqual(keys.slice(-10), ['planView', 'planEditOwn', 'planEditAll', 'charactersManage', 'rosterView', 'rosterEdit', 'calendarView', 'calendarEdit', 'lootView', 'lootEdit']);
  assert.deepEqual(table.body.capabilities.find((c) => c.key === 'lootEdit').implies, ['lootView', 'rosterView']);
  assert.deepEqual(table.body.capabilities.find((c) => c.key === 'lootView').implies, ['rosterView']);
  assert.deepEqual(table.body.capabilities.find((c) => c.key === 'rosterEdit').implies, ['rosterView']);
  assert.deepEqual(table.body.capabilities.find((c) => c.key === 'calendarEdit').implies, ['calendarView', 'rosterView']);
  assert.deepEqual(table.body.capabilities.find((c) => c.key === 'calendarView').implies, ['rosterView']);
  assert.deepEqual(table.body.capabilities.find((c) => c.key === 'analysisEdit').implies, ['analysisView']);
  assert.deepEqual(table.body.capabilities.find((c) => c.key === 'planEditAll').implies, ['planView']);
  assert.equal(table.body.capabilities.find((c) => c.key === 'liveWatch').implies, undefined);
  assert.ok(table.body.buckets.every((b) => /^[a-z0-9][a-z0-9-]{0,39}$/.test(b.id)));
  // Discord names the buckets as Discord shows them.
  assert.equal(table.body.buckets.find((b) => b.id === 'officer').name, 'Officer');
  assert.equal(table.body.roleMap.officer, 'officer');

  // Trial raises its grants; the raider role joins the trial bucket.
  const put = await saveWith(call, (next) => {
    next.buckets.push({ id: 'trial', name: ' Trial ', rank: 1, grants: ['liveWatch', 'bogusKey', 'liveWatch'] });
    next.roleMap.trial = 'trial';
    next.roleMap.RAIDER = 'trial';
  });
  assert.equal(put.status, 200);
  assert.equal(put.body.customized, true);
  assert.deepEqual(put.body.buckets.find((b) => b.id === 'trial'), { id: 'trial', name: 'Trial', rank: 1, grants: ['liveWatch'] });
  assert.equal(put.body.roleMap.raider, 'trial');
  assert.equal(await perms.can(req('3'), 'liveWatch'), true);
  assert.equal(await perms.can(req('2'), 'liveWatch'), true);
  assert.equal(await perms.can(req('3'), 'analysisView'), false, 'only what the bucket grants');
  // Survives a restart (a fresh module over the same storage).
  const again = createPermissions({
    storage,
    env: { GUILD_CLOUD_DISCORD_ALLOWED_ROLES: 'something-else' },
    memberRoleNames: async (id) => ROLES[id] ?? [],
  });
  assert.equal(await again.canUser('3', 'liveWatch'), true);
  await again.ready();
  assert.equal(again.signInAllowed(['trial']), true);
  assert.equal(again.signInAllowed(['something-else']), false, 'the saved map replaces the .env list');
  assert.deepEqual([...again.signInRoles()].sort(), ['evi', 'officer', 'raider', 'trial']);
  // Reset goes back to the derived defaults.
  assert.equal((await call('99999', 'POST', ['reset'])).status, 200);
  assert.equal(await perms.can(req('3'), 'liveWatch'), false);
  assert.equal((await call('99999', 'GET', [])).body.customized, false);
  assert.equal((await call('1', 'POST', ['reset'])).status, 403);
});

test('PUT checks its input and says why in plain words', async () => {
  const { call, perms } = await setup();
  const base = () => ({
    buckets: [{ id: 'officer', name: 'Officer', rank: 2, grants: ['liveWatch'] }, { id: 'member', name: 'Member', rank: 0, grants: [] }],
    roleMap: { officer: 'officer', raider: 'member' },
  });
  const bad = async (change, message) => {
    const next = base();
    change(next);
    const r = await call('99999', 'PUT', [], next);
    assert.equal(r.status, 400, message);
    assert.match(r.body.error, message);
    return r;
  };
  assert.equal((await call('99999', 'PUT', [], base())).status, 200);
  await bad((n) => (n.buckets[1].id = 'officer'), /Two buckets/);
  await bad((n) => (n.buckets[1].id = 'Member'), /not valid/);
  await bad((n) => (n.buckets[1].id = '-x'), /not valid/);
  await bad((n) => (n.buckets[1].id = 'a'.repeat(41)), /not valid/);
  await bad((n) => (n.buckets[1].name = '   '), /name of 1 to 40/);
  await bad((n) => (n.buckets[1].name = 'x'.repeat(41)), /name of 1 to 40/);
  await bad((n) => (n.buckets[1].rank = 1.5), /rank/);
  await bad((n) => (n.buckets[1].grants = 'liveWatch'), /list of grants/);
  await bad((n) => (n.roleMap.raider = 'ghost'), /doesn't exist/);
  await bad((n) => (n.roleMap = []), /Expected/);
  await bad((n) => (n.buckets = {}), /Expected/);
  await bad((n) => (n.roleMap = {}), /At least one Discord role must be able to sign in/);
  await bad((n) => (n.roleMap = { '@everyone': 'member', '  ': 'member' }), /At least one Discord role/);
  await bad((n) => (n.buckets = Array.from({ length: 21 }, (_, i) => ({ id: `b${i}`, name: `B${i}`, rank: i, grants: [] }))), /At most 20 buckets/);
  await bad((n) => (n.roleMap = Object.fromEntries(Array.from({ length: 101 }, (_, i) => [`r${i}`, 'member']))), /At most 100/);
  // A bucket the role map still uses can't be deleted.
  const del = await bad((n) => {
    n.buckets = n.buckets.filter((b) => b.id !== 'officer');
    n.roleMap = { officer: 'officer', raider: 'member' };
  }, /Move the roles off Officer first/);
  assert.equal(del.body.error, 'Move the roles off Officer first');
  // With the roles moved, it can go.
  const ok = await call('99999', 'PUT', [], {
    buckets: [{ id: 'member', name: 'Member', rank: 0, grants: [] }],
    roleMap: { officer: 'member', raider: 'member' },
  });
  assert.equal(ok.status, 200);
  assert.equal(await perms.can(req('1'), 'liveWatch'), false);
  // Exactly 20 buckets and 100 roles are fine.
  const full = await call('99999', 'PUT', [], {
    buckets: Array.from({ length: 20 }, (_, i) => ({ id: `b${i}`, name: `B${i}`, rank: i, grants: [] })),
    roleMap: { officer: 'b0', ...Object.fromEntries(Array.from({ length: 99 }, (_, i) => [`r${i}`, 'b0'])) },
  });
  assert.equal(full.status, 200);
  // A refused save changed nothing.
  assert.equal((await call('99999', 'GET', [])).body.buckets.length, 20);
});

test('the role map decides who may sign in; the next call sees a change at once', async () => {
  const { perms, call } = await setup({ GUILD_CLOUD_DISCORD_ALLOWED_ROLES: 'raider,officer' });
  await perms.ready();
  assert.equal(perms.signInAllowed(['raider']), true);
  assert.equal(perms.signInAllowed(['Officer']), true);
  assert.equal(perms.signInAllowed(['trial']), false);
  assert.equal(perms.signInAllowed(['trial', 'raider']), true);
  assert.equal(perms.signInAllowed([]), false);
  assert.equal(perms.signInAllowed(null), false);
  assert.equal(perms.signInAllowed(['constructor', '__proto__', 'toString']), false);
  assert.equal(perms.isOwner('99999'), true);
  // Let trial in, and raider out.
  const put = await saveWith(call, (next) => {
    next.roleMap = { officer: 'officer', trial: 'member' };
  });
  assert.equal(put.status, 200);
  assert.equal(perms.signInAllowed(['trial']), true);
  assert.equal(perms.signInAllowed(['raider']), false);
  assert.deepEqual(perms.signInRoles().sort(), ['officer', 'trial']);
  assert.equal((await saveWith(call, (next) => (next.roleMap = {}))).status, 400);
  assert.equal(perms.signInAllowed(['trial']), true, 'a refused save leaves the map as it was');
  assert.deepEqual(perms.bucketsOf(['trial', 'officer', 'x']), ['officer', 'member']);
});

test('roles that are Object.prototype names are just names', async () => {
  const names = ['constructor', '__proto__', 'hasOwnProperty'];
  const { perms, call } = await setup({}, { memberRoleNames: async () => names, guildRoles: async () => names.map((name, i) => ({ id: String(i), name, position: i, color: 0 })) });
  await perms.ready();
  assert.deepEqual(perms.bucketsOf(names), []);
  const put = await call('99999', 'PUT', [], {
    buckets: [{ id: 'member', name: 'Member', rank: 0, grants: ['analysisView'] }],
    roleMap: JSON.parse('{"__proto__": "member", "constructor": "member"}'),
  });
  assert.equal(put.status, 200);
  assert.deepEqual(perms.bucketsOf(names), ['member']);
  assert.equal(perms.signInAllowed(['__proto__']), true);
  assert.equal(perms.signInAllowed(['toString']), false);
  assert.equal(await perms.canUser('5', 'analysisView'), true);
});

test('/permissions/me keeps its old fields and adds buckets and overrides', async () => {
  const members = createMembers({ storage: await fsp.mkdtemp(path.join(os.tmpdir(), 'perm-m-')) });
  const { call } = await setup({}, { overridesOf: members.overridesOf });
  await members.setOverrides('9', { clipSendAny: false });
  const me = await call('9', 'GET', ['me']);
  assert.equal(me.status, 200);
  assert.deepEqual(Object.keys(me.body).sort(), ['buckets', 'can', 'overrides', 'owner', 'roles', 'viewAs']);
  assert.equal(me.body.owner, false);
  assert.equal(me.body.viewAs, null);
  assert.deepEqual(me.body.roles, ['evi', 'officer']);
  assert.deepEqual(me.body.buckets, ['officer', 'member']); // evi has no grants of its own: it signs in to member
  assert.deepEqual(me.body.overrides, { clipSendAny: false });
  assert.equal(me.body.can.clipSendAny, false);
  assert.equal(me.body.can.videoManage, true);
  assert.equal(me.body.can.planEditAll, true);
  assert.equal(me.body.can.charactersManage, true);
  assert.deepEqual(Object.keys(me.body.can), capabilities({}).map((c) => c.key));
  const raider = await call('2', 'GET', ['me']);
  assert.equal(raider.body.can.planView, true);
  assert.equal(raider.body.can.planEditOwn, true);
  assert.equal(raider.body.can.planEditAll, false);
  assert.equal(raider.body.can.charactersManage, false);
  const owner = await call('99999', 'GET', ['me']);
  assert.equal(owner.body.owner, true);
  assert.ok(Object.values(owner.body.can).every(Boolean));
});

test('recording and chat moderation default to officers and can be granted', async () => {
  const { perms, call } = await setup();
  for (const key of ['videoManage', 'chatModerate']) {
    assert.equal(await perms.can(req('1'), key), true); // officer
    assert.equal(await perms.can(req('2'), key), false); // raider
    assert.equal(await perms.can(req('99999'), key), true); // owner
  }
  const table = await call('99999', 'GET', []);
  const video = table.body.capabilities.find((c) => c.key === 'videoManage');
  assert.equal(video.group, 'Recordings');
  assert.deepEqual(table.body.buckets.find((b) => b.id === 'officer').grants.includes('videoManage'), true);

  const put = await saveWith(call, (next) => {
    next.buckets.find((b) => b.id === 'member').grants.push('videoManage');
    next.roleMap.raider = 'member';
  });
  assert.equal(put.status, 200);
  assert.equal(await perms.can(req('2'), 'videoManage'), true);
  assert.equal(await perms.can(req('2'), 'chatModerate'), false);
});

test('only the owner lists members and signs one out; the list has roles, buckets, overrides and presence', async () => {
  const signedOut = [];
  const known = ['1', '2', '99999'];
  const changes = [];
  const audits = [];
  const { call } = await setup(
    {},
    {
      listMembers: () => ({
        now: 500,
        members: [
          { discordId: '1', userName: 'Old', lastLogin: 100, signedOut: false },
          { discordId: '99999', userName: 'Boss', lastLogin: 300, signedOut: false },
          { discordId: '2', userName: 'New', lastLogin: 200, signedOut: true },
          { discordId: '77', userName: 'Lost', lastLogin: 50, signedOut: false },
        ],
      }),
      memberRoleNames: async (id) => (id === '77' ? null : (ROLES[id] ?? [])),
      overridesOf: (id) => (id === '1' ? { liveWatch: false } : {}),
      memberExtras: (id) =>
        id === '1'
          ? { appVersion: '1.9.178', lastSeenAt: 1_000_000, characters: [{ key: 'a-b' }] }
          : id === '2'
            ? { lastSeenAt: 2_000 }
            : {},
      isOnline: (id) => id === '1',
      onChange: (c) => changes.push(c),
      audit: { append: (e) => audits.push(e) },
      signOutMember: async (id) => {
        if (!known.includes(id)) return false;
        signedOut.push(id);
        return true;
      },
    },
  );

  let r = await call('99999', 'GET', ['members'], undefined, { 'x-view-as-role': 'trial' });
  assert.equal(r.status, 200);
  assert.equal(r.body.now, 500);
  // Seen most recently first (lastSeenAt in ms, else lastLogin).
  assert.deepEqual(r.body.members.map((m) => m.userName), ['Old', 'Boss', 'Lost', 'New']);
  assert.deepEqual(r.body.members.map((m) => m.owner), [undefined, true, undefined, undefined]);
  const old = r.body.members[0];
  assert.deepEqual(old.roles, ['officer']);
  assert.deepEqual(old.buckets, ['officer']);
  assert.deepEqual(old.overrides, { liveWatch: false });
  assert.equal(old.appVersion, '1.9.178');
  assert.equal(old.lastSeenAt, 1_000_000);
  assert.equal(old.online, true);
  assert.deepEqual(old.characters, [{ key: 'a-b' }]);
  const fresh = r.body.members.find((m) => m.userName === 'New');
  assert.deepEqual([fresh.appVersion, fresh.lastSeenAt, fresh.online, fresh.characters], [null, 2000, false, []]);
  const lost = r.body.members.find((m) => m.userName === 'Lost');
  assert.deepEqual([lost.roles, lost.buckets, lost.rolesUnknown], [[], [], true]);
  assert.equal(old.rolesUnknown, undefined);

  for (const who of ['1', '9']) {
    r = await call(who, 'GET', ['members']);
    assert.equal(r.status, 403);
    r = await call(who, 'POST', ['sign-out'], { discordId: '2' });
    assert.equal(r.status, 403);
  }
  assert.deepEqual(signedOut, []);

  r = await call('99999', 'POST', ['sign-out'], { discordId: '2' });
  assert.equal(r.status, 200);
  assert.deepEqual(signedOut, ['2']);
  assert.deepEqual(audits.map((a) => [a.action, a.target, a.by]), [['member.signOut', '2', '99999']]);
  // The name is kept, so the line stays readable after they're removed.
  assert.equal(typeof audits[0].detail.targetName, 'string');
  assert.ok(audits[0].detail.targetName.length > 0);
  assert.ok(changes.some((c) => c.kind === 'members'));

  r = await call('99999', 'POST', ['sign-out'], { discordId: '777' });
  assert.equal(r.status, 400);
  r = await call('99999', 'POST', ['sign-out'], {});
  assert.equal(r.status, 400);
  r = await call('99999', 'POST', ['sign-out'], { discordId: '99999' });
  assert.equal(r.status, 400);
  assert.equal(r.body.error, "The owner can't be signed out here.");
  assert.deepEqual(signedOut, ['2']);
});

test('saving, resetting and overriding tell the rest of the server (onChange, audit)', async () => {
  const changes = [];
  const audits = [];
  const members = createMembers({ storage: await fsp.mkdtemp(path.join(os.tmpdir(), 'perm-m-')) });
  const { call } = await setup(
    {},
    {
      onChange: (c) => changes.push(c),
      audit: { append: (e) => audits.push(e) },
      overridesOf: members.overridesOf,
      setOverrides: members.setOverrides,
      listMembers: () => ({ now: 1, members: [{ discordId: '2', userName: 'R', lastLogin: 1, signedOut: false }] }),
    },
  );
  assert.equal((await saveWith(call, () => {})).status, 200);
  assert.equal((await call('99999', 'PUT', ['members', '2', 'overrides'], { overrides: { recruit: true } })).status, 200);
  assert.equal((await call('99999', 'POST', ['reset'])).status, 200);
  assert.deepEqual(audits.map((a) => a.action), ['permissions.save', 'member.overrides', 'permissions.reset']);
  // The name goes with it, so the entry reads right after they're removed (N6).
  assert.deepEqual(audits[1].detail, { overrides: { recruit: true }, targetName: 'R' });
  assert.equal(audits[1].target, '2');
  assert.ok(audits.every((a) => a.by === '99999' && typeof a.at === 'number'));
  assert.deepEqual(changes.filter((c) => c.kind === 'permissions').map((c) => c.discordId), [undefined, '2', undefined]);
  assert.ok(changes.some((c) => c.kind === 'members' && c.discordId === '2'));
});

// ---- The migration: everyone keeps exactly the access they have today -------------

// The version 1 rules, as they were before buckets (the oracle).
const V1_IMPLIES = { analysisEdit: ['analysisView'], watcherManage: ['analysisView'] };
const v1Answer = (env, saved) => {
  const caps = capabilities(env).slice(0, 11);
  const grantsFor = (key) => {
    const stored = saved?.grants?.[key];
    return Array.isArray(stored) ? stored : caps.find((c) => c.key === key).defaults;
  };
  const granted = (key, roles) => {
    const grants = grantsFor(key);
    if (grants.includes(EVERYONE)) return true;
    return Boolean(roles?.some((role) => grants.includes(String(role).toLowerCase())));
  };
  return (key, roles) => (V1_IMPLIES[key] || []).every((n) => granted(n, roles)) && granted(key, roles);
};
const OLD_KEYS = capabilities({}).slice(0, 11).map((c) => c.key);

const subsets = (items, max) => {
  const out = [[]];
  const walk = (start, chosen) => {
    for (let i = start; i < items.length; i += 1) {
      const next = [...chosen, items[i]];
      if (next.length > max) continue;
      out.push(next);
      walk(i + 1, next);
    }
  };
  walk(0, []);
  return out;
};

const UNIVERSE = ['officer', 'raider', 'raider+', 'trial', 'alt', 'evi', 'nobody', 'constructor'];

// One scenario: an .env, maybe a saved version 1 table. Every person (every
// set of up to 3 roles, and "roles unknown") answers every capability the
// same before and after. Returns the module for more checks.
const proveSame = async (name, env, savedV1, { saveFirst = false } = {}) => {
  const storage = await fsp.mkdtemp(path.join(os.tmpdir(), 'perm-mig-'));
  if (savedV1) await fsp.writeFile(path.join(storage, 'permissions.json'), JSON.stringify(savedV1));
  const current = { roles: [] };
  const fullEnv = { GUILD_CLOUD_OWNER_IDS: '99999', ...env };
  const perms = createPermissions({ storage, env: fullEnv, memberRoleNames: async () => current.roles });
  const call = async (method, rest, body) => {
    const res = {};
    await perms.handle({ method, body, headers: {}, cloudUserId: '99999', cloudUserName: 'Owner' }, res, rest, {
      readBody: async () => body,
      json: (r, status, b) => Object.assign(r, { status, body: b }),
      fail: (r, status, error) => Object.assign(r, { status, body: { error } }),
    });
    return res;
  };
  await perms.ready();
  if (saveFirst) {
    // The owner opens the Admin page and saves what it shows, unchanged.
    const got = await call('GET', []);
    const put = await call('PUT', [], { buckets: got.body.buckets, roleMap: got.body.roleMap, grantOnly: got.body.grantOnly });
    assert.equal(put.status, 200, `${name}: saving the derived model`);
  }
  const old = v1Answer(fullEnv, savedV1);
  const signIn = new Set(String(fullEnv.GUILD_CLOUD_DISCORD_ALLOWED_ROLES ?? '').split(',').map((r) => r.trim().toLowerCase()).filter(Boolean));
  let checked = 0;
  for (const roles of [...subsets(UNIVERSE, 3), null]) {
    current.roles = roles;
    const label = `${name} roles=${JSON.stringify(roles)}`;
    const mayIn = roles !== null && roles.some((r) => signIn.has(r));
    assert.equal(perms.signInAllowed(roles), roles !== null && mayIn, `${label}: sign-in`);
    const me = (await call('GET', ['me'])).body; // the owner here: use canUser for a plain person
    assert.ok(me.owner);
    for (const key of OLD_KEYS) {
      const want = old(key, roles);
      const got = await perms.canUser('5', key);
      if (roles === null || mayIn) assert.equal(got, want, `${label}: ${key}`);
      // Somebody who can't sign in has no access to anything at all; they
      // must never have more than before.
      else assert.ok(!got || want, `${label}: ${key} (cannot sign in)`);
      checked += 1;
    }
    // The new plan capabilities: everyone in has planView/planEditOwn; the
    // officer-like (videoManage) have planEditAll and charactersManage.
    if (roles === null || mayIn) {
      assert.equal(await perms.canUser('5', 'planView'), true, `${label}: planView`);
      assert.equal(await perms.canUser('5', 'planEditOwn'), true, `${label}: planEditOwn`);
      const officerLike = old('videoManage', roles);
      assert.equal(await perms.canUser('5', 'planEditAll'), officerLike, `${label}: planEditAll`);
      assert.equal(await perms.canUser('5', 'charactersManage'), officerLike, `${label}: charactersManage`);
      assert.equal(await perms.canUser('5', 'rosterView'), true, `${label}: rosterView`);
      assert.equal(await perms.canUser('5', 'rosterEdit'), officerLike, `${label}: rosterEdit`);
    }
  }
  assert.ok(checked > 1000);
  return { perms, storage, call };
};

const SAVED_V1 = {
  grants: {
    analysisView: ['@everyone'],
    analysisEdit: ['officer', 'raider+'],
    watcherManage: ['officer'],
    liveWatch: ['raider', 'raider+', 'officer', 'trial'],
    videoManage: ['officer', 'alt'],
    chatModerate: ['officer'],
    clipSendOwn: ['@everyone'],
    clipSendAny: ['officer'],
    clipChannels: [],
    flagsModerate: ['officer', 'Raider'], // not lower-case: never matched anyone
    recruit: ['officer', 'trial'],
  },
  columns: ['officer', 'raider'],
  updatedAt: 5,
  updatedBy: 'Owner',
};

const SCENARIOS = {
  // Saved table: a role with grants that is not a sign-in role (raider+, alt),
  // a sign-in role without grants (evi), @everyone grants, two-role people.
  'saved table': [{ GUILD_CLOUD_DISCORD_ALLOWED_ROLES: 'raider,trial,officer,evi' }, SAVED_V1],
  // No file: the .env defaults (raider+ is a viewer but not a sign-in role).
  'absent table, .env defaults': [{ GUILD_CLOUD_DISCORD_ALLOWED_ROLES: 'raider,trial,officer' }, null],
  'absent table, custom .env': [
    {
      GUILD_CLOUD_DISCORD_ALLOWED_ROLES: 'raider,officer,trial',
      GUILD_CLOUD_LIVE_VIEWER_ROLES: '',
      GUILD_CLOUD_COACH_OFFICER_ROLES: 'Officer,Trial',
      GUILD_CLOUD_PULLDESK_EDITOR_ROLES: 'raider',
      GUILD_CLOUD_RECRUIT_ROLES: '',
    },
    null,
  ],
  'everyone has the officer powers': [
    { GUILD_CLOUD_DISCORD_ALLOWED_ROLES: 'raider,officer' },
    { grants: { videoManage: ['@everyone'], liveWatch: ['trial', 'alt'] } },
  ],
  // Saved earlier than a capability existed: that one keeps its .env default.
  'a saved table missing some capabilities': [
    { GUILD_CLOUD_DISCORD_ALLOWED_ROLES: 'raider,trial,officer', GUILD_CLOUD_COACH_OFFICER_ROLES: 'alt' },
    { grants: { liveWatch: ['trial'], analysisView: ['raider'] } },
  ],
  'a role called member and one that slugs like another': [
    { GUILD_CLOUD_DISCORD_ALLOWED_ROLES: 'raider,member,officer' },
    { grants: { liveWatch: ['member', 'raider', 'raider+'], recruit: ['officer'], analysisEdit: ['raider+'] } },
  ],
  // Edit without See: the old rule made those people unable to do either.
  'edit without see (IMPLIES binds)': [
    { GUILD_CLOUD_DISCORD_ALLOWED_ROLES: 'raider,trial,officer' },
    { grants: { analysisView: ['officer'], analysisEdit: ['officer', 'trial', 'raider'], watcherManage: ['trial', 'officer'] } },
  ],
  'no sign-in roles configured': [{}, null],
};

for (const [name, [env, saved]] of Object.entries(SCENARIOS)) {
  test(`migration keeps every access: ${name}`, async () => {
    await proveSame(name, env, saved);
  });
  // With no sign-in role at all there is nothing a save could keep.
  if (name !== 'no sign-in roles configured') test(`migration keeps every access after the owner saves the derived model unchanged: ${name}`, async () => {
    await proveSame(`${name} (saved)`, env, saved, { saveFirst: true });
  });
}

test('the migration writes nothing until the owner saves, then keeps permissions.v1.json', async () => {
  const { perms, storage, call } = await proveSame('v1 file', SCENARIOS['saved table'][0], SAVED_V1);
  const before = await fsp.readFile(path.join(storage, 'permissions.json'), 'utf8');
  assert.deepEqual(JSON.parse(before), SAVED_V1);
  // (Reading makes the usual start-up copy in backups/; nothing else appears.)
  assert.deepEqual((await fsp.readdir(storage)).filter((n) => n !== 'backups'), ['permissions.json']);
  assert.equal((await call('GET', [])).body.customized, true);

  const got = await call('GET', []);
  const put = await call('PUT', [], { buckets: got.body.buckets, roleMap: got.body.roleMap });
  assert.equal(put.status, 200);
  // A save without grantOnly keeps what the migration found.
  assert.deepEqual(put.body.grantOnly, got.body.grantOnly);
  assert.equal(await fsp.readFile(path.join(storage, 'permissions.v1.json'), 'utf8'), before);
  const written = JSON.parse(await fsp.readFile(path.join(storage, 'permissions.json'), 'utf8'));
  assert.equal(written.version, 2);
  assert.ok(Array.isArray(written.buckets) && written.roleMap && written.updatedAt);
  assert.equal(written.grants, undefined);
  // A second save doesn't replace the v1 copy.
  assert.equal((await call('PUT', [], { buckets: got.body.buckets, roleMap: got.body.roleMap })).status, 200);
  assert.equal(await fsp.readFile(path.join(storage, 'permissions.v1.json'), 'utf8'), before);
  void perms;
});

test('an absent file is not written on first load or by reads, and no v1 copy is made on a first save', async () => {
  const { storage, call } = await setup();
  assert.deepEqual(await fsp.readdir(storage), []);
  await call('99999', 'GET', []);
  await call('1', 'GET', ['me']);
  assert.deepEqual(await fsp.readdir(storage), []);
  // ...and with nobody able to sign in, a save is refused (the lock-out guard).
  const none = await setup({ GUILD_CLOUD_DISCORD_ALLOWED_ROLES: '' });
  assert.equal((await saveWith(none.call, () => {})).status, 400);
  assert.deepEqual(await fsp.readdir(none.storage), []);
  assert.equal((await saveWith(call, () => {})).status, 200);
  assert.ok((await fsp.readdir(storage)).includes('permissions.json'));
  assert.ok(!(await fsp.readdir(storage)).includes('permissions.v1.json'));
});

test('a version 2 file that cannot work (an empty role map) falls back to the .env setup', async () => {
  const storage = await fsp.mkdtemp(path.join(os.tmpdir(), 'perm-bad-'));
  await fsp.writeFile(
    path.join(storage, 'permissions.json'),
    JSON.stringify({ version: 2, buckets: [{ id: 'member', name: 'Member', rank: 0, grants: [] }], roleMap: {} }),
  );
  const perms = createPermissions({
    storage,
    env: { GUILD_CLOUD_DISCORD_ALLOWED_ROLES: 'raider' },
    memberRoleNames: async () => ['raider'],
  });
  await perms.ready();
  assert.equal(perms.signInAllowed(['raider']), true);
  assert.equal(await perms.canUser('5', 'analysisView'), true);
});

// A saved version 2 file in a storage folder of its own, and permissions on it.
// Its waits are only noted, not sat out.
const savedRanks = async () => {
  const { storage, call } = await setup();
  assert.equal((await saveWith(call, () => {})).status, 200);
  const waits = [];
  const perms = createPermissions({ storage, env: {}, memberRoleNames: async () => [], wait: async (ms) => waits.push(ms) });
  return { storage, file: path.join(storage, 'permissions.json'), perms, waits };
};

const total = (waits) => waits.reduce((sum, ms) => sum + ms, 0);

test('a permissions.json that cannot be read is never replaced by the .env setup', async (t) => {
  const { file, perms, waits } = await savedRanks();
  const warn = t.mock.method(console, 'warn', () => {});
  await fsp.rm(file);
  await fsp.mkdir(file); // reading a folder fails
  await assert.rejects(perms.ready(), /permissions\.json can't be read/);
  assert.ok(total(waits) >= 12000 && total(waits) < 15000, `waited ${total(waits)} ms`);
  assert.equal(warn.mock.callCount(), 1);
});

test('a permissions.json held for a couple of seconds is read in the end', async (t) => {
  const { file, perms, waits } = await savedRanks();
  t.mock.method(console, 'warn', () => {});
  const real = fsp.readFile;
  t.mock.method(fsp, 'readFile', async (name, ...rest) => {
    if (name === file && total(waits) < 2000) throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' });
    return real(name, ...rest);
  });
  await perms.ready();
  assert.ok(total(waits) >= 2000);
  assert.equal(perms.signInAllowed(['raider']), true);
});

test('a damaged permissions.json held for a couple of seconds comes back from its backup', async (t) => {
  const { storage, file, perms, waits } = await savedRanks();
  t.mock.method(console, 'warn', () => {});
  t.mock.method(console, 'error', () => {});
  await fsp.mkdir(path.join(storage, 'backups'), { recursive: true });
  await fsp.copyFile(file, path.join(storage, 'backups', 'permissions.2026-01-01T00-00-00.json'));
  await fsp.writeFile(file, '{ "version": 2,');
  const real = fsp.rename;
  t.mock.method(fsp, 'rename', async (from, to) => {
    if (from === file && total(waits) < 2000) throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' });
    return real(from, to);
  });
  await perms.ready();
  assert.ok(total(waits) >= 2000);
  assert.equal(perms.signInAllowed(['raider']), true);
});

test('a damaged permissions.json with no backup that reads stops too', async () => {
  const { storage, file, perms } = await savedRanks();
  await fsp.rm(path.join(storage, 'backups'), { recursive: true, force: true });
  await fsp.writeFile(file, '{ "version": 2,');
  await assert.rejects(perms.ready(), /is damaged .* no backup/);
});

test('derived buckets: ids are unique and valid, ranks follow Discord, names come from Discord', () => {
  const caps = capabilities({});
  const saved = {
    grants: {
      liveWatch: ['raider+', 'raider', 'member', 'officer', '!!!', 'a'.repeat(60)],
      recruit: ['officer'],
    },
  };
  const discordRoles = [
    { name: 'Officer', position: 9 },
    { name: 'Raider', position: 5 },
    { name: 'Raider+', position: 6 },
  ];
  const a = deriveV2({ caps, savedV1: saved, env: { GUILD_CLOUD_DISCORD_ALLOWED_ROLES: 'raider,officer' }, discordRoles });
  const b = deriveV2({ caps, savedV1: saved, env: { GUILD_CLOUD_DISCORD_ALLOWED_ROLES: 'raider,officer' }, discordRoles: [...discordRoles].reverse() });
  assert.deepEqual(a, b, 'deterministic');
  const ids = a.buckets.map((x) => x.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.match(id, /^[a-z0-9][a-z0-9-]{0,39}$/);
  assert.equal(a.buckets.find((x) => x.id === 'member').name, 'Member');
  assert.equal(a.buckets.find((x) => x.id === 'member').rank, 0);
  assert.equal(a.roleMap.raider, 'raider');
  assert.ok(a.buckets.some((x) => x.id === 'raider-plus'), 'Raider+ slugs as raider-plus');
  assert.equal(a.roleMap.officer, 'officer');
  // "member" the role is not the member bucket.
  assert.equal(a.buckets.find((x) => x.name === 'Member' && x.id !== 'member').id, 'member-2');
  assert.equal(a.buckets.find((x) => x.id === 'raider-plus').name, 'Raider+');
  const rank = (id) => a.buckets.find((x) => x.id === id).rank;
  assert.ok(rank('officer') > rank('raider-plus') && rank('raider-plus') > rank('raider') && rank('raider') > rank('member'));
  assert.deepEqual(a.buckets.map((x) => x.rank), [...a.buckets.map((x) => x.rank)].sort((x, y) => y - x), 'highest rank first');
  for (const bucket of a.buckets) {
    assert.ok(bucket.name.length >= 1 && bucket.name.length <= 40);
    assert.ok(Number.isInteger(bucket.rank));
  }
  // Without Discord: officer-like names rank highest, the same every time.
  const c = deriveV2({ caps, savedV1: saved, env: {} });
  assert.equal(c.buckets[0].id, 'officer');
  assert.deepEqual(c, deriveV2({ caps, savedV1: saved, env: {} }));
  assert.equal(c.buckets.find((x) => x.id === 'raider-plus').name, 'Raider+');
});

test('the Admin page gets Discord names for derived buckets once Discord answers', async () => {
  const { call } = await setup();
  const got = await call('99999', 'GET', []);
  assert.deepEqual(got.body.buckets.map((b) => b.name), ['Officer', 'Raider+', 'Member']);
  assert.deepEqual(got.body.buckets.map((b) => b.id), ['officer', 'raider-plus', 'member']);
  assert.ok(got.body.buckets[0].rank > got.body.buckets[1].rank && got.body.buckets[1].rank > 0);
});

test("the app's Admin grid shows the same needs as IMPLIES", async () => {
  const file = new URL('../src/renderer/admin/capabilityNeeds.ts', import.meta.url);
  const text = await fsp.readFile(file, 'utf8');
  // Comments out first, so a commented-out entry can't count.
  const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  const body = code.match(/CAPABILITY_NEEDS[^=]*=\s*\{([^}]*)\}/)?.[1];
  assert.ok(body, 'CAPABILITY_NEEDS object not found');
  const needs = {};
  for (const line of body.split('\n').filter((l) => l.trim())) {
    // Every line must be one `key: ['needed', ...],` pair, so nothing slips past.
    const match = line.match(/^\s*(\w+):\s*\[((?:\s*'\w+',?)*)\s*\],?\s*$/);
    assert.ok(match, `Unexpected line in CAPABILITY_NEEDS: ${line.trim()}`);
    needs[match[1]] = [...match[2].matchAll(/'(\w+)'/g)].map((m) => m[1]);
  }
  assert.deepEqual(needs, IMPLIES);
});

test('role names in .env that match no Discord role are reported, compared the way permissions compare', () => {
  const discord = ['@everyone', 'Officer', 'Raider+', 'Trial'];
  // Case and spaces around a name don't matter; "Raider +" is not "Raider+".
  const lines = unmatchedRoleWarnings(
    {
      GUILD_CLOUD_DISCORD_ALLOWED_ROLES: ' officer , Raider +,TRIAL',
      GUILD_CLOUD_LIVE_VIEWER_ROLES: 'raider+',
      GUILD_CLOUD_COACH_OFFICER_ROLES: '@everyone',
      GUILD_CLOUD_RECRUIT_ROLES: 'Offcer',
    },
    discord,
  );
  assert.deepEqual(lines, [
    '[guild-cloud] Role "Raider +" in GUILD_CLOUD_DISCORD_ALLOWED_ROLES matches no Discord role (roles: Officer, Raider+, Trial)',
    '[guild-cloud] Role "Offcer" in GUILD_CLOUD_RECRUIT_ROLES matches no Discord role (roles: Officer, Raider+, Trial)',
  ]);
});

test('unset role settings are checked against their defaults and say so', () => {
  assert.deepEqual(unmatchedRoleWarnings({}, ['Officer', 'Raider+']), []);
  const lines = unmatchedRoleWarnings({}, ['Officer', 'Raider']);
  assert.deepEqual(lines, [
    '[guild-cloud] Role "Raider+" in GUILD_CLOUD_LIVE_VIEWER_ROLES (default) matches no Discord role (roles: Officer, Raider)',
  ]);
  // Set to empty on purpose: nothing to check. Editors follow viewers when unset.
  assert.deepEqual(unmatchedRoleWarnings({ GUILD_CLOUD_LIVE_VIEWER_ROLES: '', GUILD_CLOUD_COACH_OFFICER_ROLES: '', GUILD_CLOUD_RECRUIT_ROLES: '' }, []), []);
  assert.equal(unmatchedRoleWarnings({ GUILD_CLOUD_PULLDESK_EDITOR_ROLES: 'Nope' }, ['Officer', 'Raider+']).length, 1);
});

// ---- Sign-in eligibility, reset, renamed roles ---------------------------------------

test('nobody keeps access once no role of theirs lets them in: overrides and grant-only buckets included', async () => {
  const members = createMembers({ storage: await fsp.mkdtemp(path.join(os.tmpdir(), 'perm-m-')) });
  const roles = { current: ['raider'] };
  // "raider+" has grants (liveWatch by default) but is not a sign-in role: grant-only.
  const { perms } = await setup(
    { GUILD_CLOUD_DISCORD_ALLOWED_ROLES: 'raider,officer' },
    { memberRoleNames: async () => roles.current, overridesOf: members.overridesOf, setOverrides: members.setOverrides },
  );
  await members.setOverrides('7', { recruit: true, liveWatch: true });
  assert.equal(await perms.canUser('7', 'recruit'), true, 'signed in: the override applies');
  // Their only mapped role goes: nothing at all, overrides included.
  roles.current = ['alumni'];
  for (const key of ['recruit', 'liveWatch', 'analysisView', 'clipSendOwn']) assert.equal(await perms.canUser('7', key), false, key);
  assert.equal(await perms.can(req('7'), 'recruit'), false);
  roles.current = [];
  assert.equal(await perms.canUser('7', 'recruit'), false);
  // Only a grant-only role (raider+): not signed in, so nothing.
  roles.current = ['raider+'];
  assert.equal(await perms.canUser('7', 'liveWatch'), false);
  assert.equal(await perms.canUser('8', 'liveWatch'), false);
  // Roles unknown (Discord down): the member bucket, as before, and overrides.
  roles.current = null;
  assert.equal(await perms.canUser('8', 'analysisView'), true);
  assert.equal(await perms.canUser('8', 'liveWatch'), false);
  assert.equal(await perms.canUser('7', 'recruit'), true);
  // The owner is unaffected.
  roles.current = [];
  assert.equal(await perms.canUser('99999', 'recruit'), true);
  assert.equal(await perms.can(req('99999'), 'recruit'), true);
});

test('reset sticks: a restart (and backups) can not bring the old map back', async () => {
  const { storage, call, perms } = await setup();
  const env = { GUILD_CLOUD_OWNER_IDS: '99999', GUILD_CLOUD_DISCORD_ALLOWED_ROLES: 'officer,raider,trial,evi' };
  const put = await saveWith(call, (next) => {
    next.roleMap = { trial: 'member' };
  });
  assert.equal(put.status, 200);
  // A second save: the first one is now in backups/ as the newest copy.
  assert.equal((await saveWith(call, (next) => (next.roleMap = { trial: 'member', raider: 'member' }))).status, 200);
  assert.equal((await call('99999', 'POST', ['reset'])).status, 200);
  assert.deepEqual(perms.signInRoles().sort(), ['evi', 'officer', 'raider', 'trial']);
  const marker = JSON.parse(await fsp.readFile(path.join(storage, 'permissions.json'), 'utf8'));
  assert.equal(marker.version, 2);
  assert.equal(marker.reset, true);
  // New process, same storage.
  const again = createPermissions({ storage, env, memberRoleNames: async () => ['trial'] });
  await again.ready();
  assert.deepEqual(again.signInRoles().sort(), ['evi', 'officer', 'raider', 'trial']);
  assert.equal(again.signInAllowed(['raider']), true);
  const res = {};
  await again.handle({ method: 'GET', headers: {}, cloudUserId: '99999', cloudUserName: 'Owner' }, res, [], {
    readBody: async () => ({}),
    json: (r, status, body) => Object.assign(r, { status, body }),
    fail: () => {},
  });
  assert.equal(res.body.customized, false);
  // And the owner can save again from there.
  const second = await saveWith(call, () => {});
  assert.equal(second.status, 200);
  assert.equal(second.body.customized, true);
});

test('renamed or deleted Discord roles: warnings, and a save with no real role is refused', async () => {
  const warned = [];
  const realWarn = console.warn;
  console.warn = (line) => warned.push(String(line));
  try {
    const { call, perms } = await setup({ GUILD_CLOUD_DISCORD_ALLOWED_ROLES: 'officer,raider,old-name' });
    // Discord has Officer, Raider, Trial, Evi: "old-name" matches none.
    const got = await call('99999', 'GET', []);
    // old-name (role map) and raider+ (grant-only, from the .env default live viewers).
    assert.equal(got.body.roleWarnings.length, 2);
    assert.ok(got.body.roleWarnings.some((w) => /"old-name" in the role map matches no Discord role/.test(w)));
    assert.ok(got.body.roleWarnings.some((w) => /"raider\+" \(grant-only\) matches no Discord role/.test(w)));
    assert.ok(warned.some((w) => /old-name/.test(w)));
    const count = warned.length;
    await call('99999', 'GET', []);
    assert.equal(warned.length, count, 'the same warning is not repeated');
    assert.equal(perms.roleWarnings(['officer', 'raider']).length, 2);
    assert.deepEqual(perms.roleWarnings([]), [], 'Discord list unknown: nothing to say');
    // Refuse a map where none of the roles exist.
    const bad = await saveWith(call, (next) => (next.roleMap = { gone: 'member', 'old-name': 'member' }));
    assert.equal(bad.status, 400);
    assert.match(bad.body.error, /^None of the roles that can sign in exist in Discord any more/);
    assert.equal(perms.signInAllowed(['officer']), true, 'nothing changed');
    // One real role is enough (a stale one only warns).
    assert.equal((await saveWith(call, (next) => (next.roleMap = { raider: 'member', gone: 'member' }))).status, 200);
  } finally {
    console.warn = realWarn;
  }
  // Discord's list unknown (it failed): never blocks.
  const down = await setup({}, { guildRoles: async () => { throw new Error('down'); } });
  const put = await saveWith(down.call, (next) => (next.roleMap = { whatever: 'member' }));
  assert.equal(put.status, 200);
  assert.deepEqual((await down.call('99999', 'GET', [])).body.roleWarnings, []);
});

test('sign-out with a broken body is a 400, not a crash', async () => {
  const io2 = {
    readBody: async () => { throw new SyntaxError('bad json'); },
    json: (r, status, body) => Object.assign(r, { status, body }),
    fail: (r, status, error) => Object.assign(r, { status, body: { error } }),
  };
  const { perms } = await setup({}, { signOutMember: async () => true });
  const res = {};
  await perms.handle({ method: 'POST', headers: {}, cloudUserId: '99999', cloudUserName: 'x' }, res, ['sign-out'], io2);
  assert.equal(res.status, 400);
});

// Wave 3: a permissions.json saved before the roster capabilities existed
// (no capsLevel) gets them at load: rosterView where the owner gave
// planView, rosterEdit where they gave planEditAll. Saving writes capsLevel, and from then
// on what the owner saved is kept (a bucket without rosterView stays so).
test('a saved file from before the roster gets rosterView with planView and rosterEdit with planEditAll', async () => {
  const storage = await fsp.mkdtemp(path.join(os.tmpdir(), 'perm-up-'));
  const saved = {
    version: 2,
    buckets: [
      { id: 'officer', name: 'Officer', rank: 3, grants: ['analysisView', 'planView', 'planEditOwn', 'planEditAll'] },
      { id: 'lead', name: 'Lead', rank: 2, grants: ['planView', 'planEditAll'] },
      { id: 'raider', name: 'Raider', rank: 1, grants: ['analysisView', 'planView', 'planEditOwn'] },
      { id: 'member', name: 'Member', rank: 0, grants: ['planView'] },
      { id: 'guest', name: 'Guest', rank: -1, grants: [] },
    ],
    roleMap: { officer: 'officer', lead: 'lead', raider: 'raider', trial: 'member', guest: 'guest' },
    grantOnly: {},
    updatedAt: 1,
    updatedBy: 'Evi',
  };
  await fsp.writeFile(path.join(storage, 'permissions.json'), JSON.stringify(saved));
  const roles = { 1: ['officer'], 2: ['lead'], 3: ['raider'], 4: ['trial'], 5: ['guest'] };
  const make = () =>
    createPermissions({
      storage,
      env: { GUILD_CLOUD_OWNER_IDS: '99999', GUILD_CLOUD_DISCORD_ALLOWED_ROLES: 'officer,raider' },
      memberRoleNames: async (id) => roles[id] ?? [],
    });
  const perms = make();
  for (const id of ['1', '2', '3', '4']) assert.equal(await perms.canUser(id, 'rosterView'), true, `${id} rosterView`);
  assert.equal(await perms.canUser('5', 'rosterView'), false, 'a rank without planView stays without the roster');
  assert.equal(await perms.canUser('1', 'rosterEdit'), true);
  assert.equal(await perms.canUser('2', 'rosterEdit'), true);
  assert.equal(await perms.canUser('3', 'rosterEdit'), false);
  assert.equal(await perms.canUser('4', 'rosterEdit'), false);
  // Nothing else changed, and nothing was written.
  assert.equal(await perms.canUser('4', 'analysisView'), false);
  assert.equal(await perms.canUser('3', 'planEditAll'), false);
  assert.equal(JSON.parse(await fsp.readFile(path.join(storage, 'permissions.json'), 'utf8')).capsLevel, undefined);

  // The owner takes rosterView off the member bucket and saves.
  const call = async (method, rest, body) => {
    const res = {};
    await perms.handle({ method, body, headers: {}, cloudUserId: '99999', cloudUserName: 'Owner' }, res, rest, {
      readBody: async () => body,
      json: (r, status, b) => Object.assign(r, { status, body: b }),
      fail: (r, status, error) => Object.assign(r, { status, body: { error } }),
    });
    return res;
  };
  const got = await call('GET', []);
  const buckets = got.body.buckets.map((b) => (b.id === 'member' ? { ...b, grants: b.grants.filter((k) => k !== 'rosterView') } : b));
  assert.equal((await call('PUT', [], { buckets, roleMap: got.body.roleMap, grantOnly: got.body.grantOnly })).status, 200);
  assert.equal(JSON.parse(await fsp.readFile(path.join(storage, 'permissions.json'), 'utf8')).capsLevel, CAPS_LEVEL);
  // A restart keeps the owner's choice (no second upgrade).
  const again = make();
  assert.equal(await again.canUser('4', 'rosterView'), false);
  assert.equal(await again.canUser('3', 'rosterView'), true);
  assert.equal(await again.canUser('2', 'rosterEdit'), true);
});

test('upgradeModel applies added capabilities level by level', () => {
  const caps = [
    { key: 'a' },
    { key: 'b', since: 3, upgrade: (g) => g.has('a') },
    { key: 'c', since: 4, upgrade: (g) => g.has('b') },
  ];
  const model = { buckets: [{ id: 'x', grants: ['a'] }, { id: 'y', grants: [] }] };
  const from2 = upgradeModel(model, caps, 2);
  assert.deepEqual(from2.buckets.map((b) => b.grants), [['a', 'b', 'c'], []]);
  const from3 = upgradeModel(model, caps, 3);
  assert.deepEqual(from3.buckets.map((b) => b.grants), [['a'], []]);
});

test('remove: owner only, never the owner, signed out first, logged with the name', async () => {
  const audits = [];
  const changes = [];
  const state = { '2': 'signed-out', '3': 'signed-in' };
  const removed = [];
  const { call } = await setup(
    {},
    {
      listMembers: () => ({
        now: 1,
        members: [
          { discordId: '2', userName: 'Gone', lastLogin: 1, signedOut: true },
          { discordId: '3', userName: 'Here', lastLogin: 1, signedOut: false },
        ],
      }),
      audit: { append: (e) => audits.push(e) },
      onChange: (c) => changes.push(c),
      removeMember: async (id) => {
        if (!state[id]) return 'unknown';
        if (state[id] === 'signed-in') return 'signed-in';
        removed.push(id);
        delete state[id];
        return 'removed';
      },
    },
  );

  // Not the owner (and "view as" doesn't help anyone else).
  let r = await call('1', 'POST', ['remove'], { discordId: '2' });
  assert.equal(r.status, 403);
  // The owner can't remove themself.
  r = await call('99999', 'POST', ['remove'], { discordId: '99999' });
  assert.equal(r.status, 400);
  // Still signed in: sign them out first.
  r = await call('99999', 'POST', ['remove'], { discordId: '3' });
  assert.equal(r.status, 409);
  assert.match(r.body.error, /Sign them out first/);
  // Unknown or missing id.
  r = await call('99999', 'POST', ['remove'], { discordId: '404' });
  assert.equal(r.status, 400);
  r = await call('99999', 'POST', ['remove'], {});
  assert.equal(r.status, 400);
  assert.deepEqual(removed, []);
  assert.equal(audits.length, 0);

  // Signed out: removed, logged with their name, owners' lists refresh.
  r = await call('99999', 'POST', ['remove'], { discordId: '2' }, { 'x-view-as-role': 'trial' });
  assert.equal(r.status, 200);
  assert.deepEqual(removed, ['2']);
  assert.equal(audits.length, 1);
  assert.equal(audits[0].action, 'member.remove');
  assert.equal(audits[0].target, '2');
  assert.deepEqual(audits[0].detail, { targetName: 'Gone' });
  assert.deepEqual(changes, [{ kind: 'members', discordId: '2' }]);
});

test('remove without a server hook answers 404', async () => {
  const { call } = await setup();
  const r = await call('99999', 'POST', ['remove'], { discordId: '2' });
  assert.equal(r.status, 404);
});

// Wave 4: a file saved at level 3 gets the calendar capabilities where the
// rank has the roster ones; a file from before the roster gets both steps.
test('a saved level-3 file gets calendarView with rosterView and calendarEdit with rosterEdit', async () => {
  const storage = await fsp.mkdtemp(path.join(os.tmpdir(), 'perm-up4-'));
  const saved = {
    version: 2,
    capsLevel: 3,
    buckets: [
      { id: 'officer', name: 'Officer', rank: 3, grants: ['planView', 'planEditAll', 'rosterView', 'rosterEdit'] },
      { id: 'raider', name: 'Raider', rank: 1, grants: ['planView', 'rosterView'] },
      { id: 'member', name: 'Member', rank: 0, grants: ['planView'] },
    ],
    roleMap: { officer: 'officer', raider: 'raider', trial: 'member' },
    grantOnly: {},
    updatedAt: 1,
    updatedBy: 'Evi',
  };
  await fsp.writeFile(path.join(storage, 'permissions.json'), JSON.stringify(saved));
  const roles = { 1: ['officer'], 2: ['raider'], 3: ['trial'] };
  const perms = createPermissions({
    storage,
    env: { GUILD_CLOUD_OWNER_IDS: '99999', GUILD_CLOUD_DISCORD_ALLOWED_ROLES: 'officer,raider,trial' },
    memberRoleNames: async (id) => roles[id] ?? [],
  });
  assert.equal(await perms.canUser('1', 'calendarView'), true);
  assert.equal(await perms.canUser('1', 'calendarEdit'), true);
  assert.equal(await perms.canUser('2', 'calendarView'), true);
  assert.equal(await perms.canUser('2', 'calendarEdit'), false);
  assert.equal(await perms.canUser('3', 'calendarView'), false, 'the owner took the roster off this rank: no calendar either');

  // A file from before the roster (no capsLevel): roster then calendar, level by level.
  const old = { ...saved, capsLevel: undefined, buckets: [{ id: 'officer', name: 'Officer', rank: 3, grants: ['planView', 'planEditAll'] }, { id: 'raider', name: 'Raider', rank: 1, grants: ['planView'] }] };
  const storage2 = await fsp.mkdtemp(path.join(os.tmpdir(), 'perm-up4b-'));
  await fsp.writeFile(path.join(storage2, 'permissions.json'), JSON.stringify(old));
  const perms2 = createPermissions({
    storage: storage2,
    env: { GUILD_CLOUD_OWNER_IDS: '99999', GUILD_CLOUD_DISCORD_ALLOWED_ROLES: 'officer,raider' },
    memberRoleNames: async (id) => roles[id] ?? [],
  });
  assert.equal(await perms2.canUser('1', 'calendarEdit'), true);
  assert.equal(await perms2.canUser('2', 'calendarView'), true);
  assert.equal(await perms2.canUser('2', 'calendarEdit'), false);
});

test('with no saved file, ranks derived from .env get the calendar with the roster', async () => {
  const storage = await fsp.mkdtemp(path.join(os.tmpdir(), 'perm-env4-'));
  const roles = { 1: ['officers'], 2: ['raider'] };
  const perms = createPermissions({
    storage,
    env: {
      GUILD_CLOUD_OWNER_IDS: '99999',
      GUILD_CLOUD_DISCORD_ALLOWED_ROLES: 'officers,raider',
      GUILD_CLOUD_COACH_OFFICER_ROLES: 'officers',
    },
    memberRoleNames: async (id) => roles[id] ?? [],
  });
  for (const key of ['rosterView', 'calendarView']) assert.equal(await perms.canUser('2', key), true, key);
  assert.equal(await perms.canUser('2', 'calendarEdit'), false);
  assert.equal(await perms.canUser('1', 'rosterEdit'), true);
  assert.equal(await perms.canUser('1', 'calendarEdit'), true);
});

// Wave 5: a file saved at level 4 gets lootView with rosterView and lootEdit
// with rosterEdit; ranks derived from .env get them with the roster.
test('a saved level-4 file gets lootView with rosterView and lootEdit with rosterEdit', async () => {
  const storage = await fsp.mkdtemp(path.join(os.tmpdir(), 'perm-up5-'));
  const saved = {
    version: 2,
    capsLevel: 4,
    buckets: [
      { id: 'officer', name: 'Officer', rank: 3, grants: ['planView', 'planEditAll', 'rosterView', 'rosterEdit', 'calendarView', 'calendarEdit'] },
      { id: 'raider', name: 'Raider', rank: 1, grants: ['planView', 'rosterView', 'calendarView'] },
      { id: 'member', name: 'Member', rank: 0, grants: ['planView'] },
    ],
    roleMap: { officer: 'officer', raider: 'raider', trial: 'member' },
    grantOnly: {},
    updatedAt: 1,
    updatedBy: 'Evi',
  };
  await fsp.writeFile(path.join(storage, 'permissions.json'), JSON.stringify(saved));
  const roles = { 1: ['officer'], 2: ['raider'], 3: ['trial'] };
  const perms = createPermissions({
    storage,
    env: { GUILD_CLOUD_OWNER_IDS: '99999', GUILD_CLOUD_DISCORD_ALLOWED_ROLES: 'officer,raider,trial' },
    memberRoleNames: async (id) => roles[id] ?? [],
  });
  assert.equal(await perms.canUser('1', 'lootView'), true);
  assert.equal(await perms.canUser('1', 'lootEdit'), true);
  assert.equal(await perms.canUser('2', 'lootView'), true);
  assert.equal(await perms.canUser('2', 'lootEdit'), false);
  assert.equal(await perms.canUser('3', 'lootView'), false, 'no roster on this rank: no loot either');

  const storage2 = await fsp.mkdtemp(path.join(os.tmpdir(), 'perm-env5-'));
  const perms2 = createPermissions({
    storage: storage2,
    env: { GUILD_CLOUD_OWNER_IDS: '99999', GUILD_CLOUD_DISCORD_ALLOWED_ROLES: 'officers,raider', GUILD_CLOUD_COACH_OFFICER_ROLES: 'officers' },
    memberRoleNames: async (id) => ({ 1: ['officers'], 2: ['raider'] })[id] ?? [],
  });
  assert.equal(await perms2.canUser('2', 'lootView'), true);
  assert.equal(await perms2.canUser('2', 'lootEdit'), false);
  assert.equal(await perms2.canUser('1', 'lootEdit'), true);
});

test('checkUser says "unknown" (null) only when Discord could change the answer', async () => {
  let roles = ['officer'];
  const overrides = {};
  const { perms } = await setup({}, { memberRoleNames: async () => roles, overridesOf: (id) => overrides[id] ?? {} });
  assert.equal(await perms.checkUser('1', 'lootEdit'), true);
  assert.equal(await perms.checkUser('1', 'nonsense'), false);
  roles = [];
  assert.equal(await perms.checkUser('1', 'lootEdit'), false, 'known to be gone: a sure no');

  roles = null; // Discord can't say
  assert.equal(await perms.checkUser('1', 'lootEdit'), null);
  assert.equal(await perms.canUser('1', 'lootEdit'), false, 'canUser still answers no');
  assert.equal(await perms.checkUser('99999', 'lootEdit'), true, 'the owner needs no roles');
  assert.equal(await perms.checkUser('1', 'planView'), true, 'the member bucket grants it anyway');
  overrides['1'] = { lootEdit: true, lootView: true, rosterView: true };
  assert.equal(await perms.checkUser('1', 'lootEdit'), true, 'the override decides');
  overrides['1'] = { lootEdit: false };
  assert.equal(await perms.checkUser('1', 'lootEdit'), false, 'forbidden whatever the roles');
});
