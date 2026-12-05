import test from 'node:test';
import assert from 'node:assert/strict';
import { createDiscordRoles, ROLE_CACHE_MS, ROLE_RETRY_MS, MEMBER_CONCURRENCY } from './discord-roles.mjs';

const API = 'https://discord.test/api';
const ROLES = [
  { id: 'r1', name: 'Officers' },
  { id: 'r2', name: 'Raider' },
];

// A fake Discord. `members`: id -> role ids. Options shape the answers.
const fakeDiscord = ({ members = {}, memberStatus = () => 200, listStatus = () => 200, delayMs = 5 } = {}) => {
  const calls = { roles: 0, member: [], list: [], maxActive: 0 };
  let active = 0;
  const reply = (status, body, headers = {}) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
  const fetchImpl = async (input) => {
    const url = new URL(String(input));
    active += 1;
    calls.maxActive = Math.max(calls.maxActive, active);
    try {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      if (url.pathname.endsWith('/roles')) {
        calls.roles += 1;
        return reply(200, ROLES);
      }
      const one = /\/members\/([^/]+)$/.exec(url.pathname);
      if (one) {
        const id = decodeURIComponent(one[1]);
        calls.member.push(id);
        const status = memberStatus(id, calls.member.filter((x) => x === id).length);
        if (status === 429) return reply(429, { retry_after: 1.5 }, { 'Retry-After': '1.5' });
        if (status !== 200) return reply(status, { message: 'no' });
        return members[id] ? reply(200, { roles: members[id] }) : reply(404, { message: 'Unknown Member' });
      }
      if (url.pathname.endsWith('/members')) {
        const after = url.searchParams.get('after') || '';
        const limit = Number(url.searchParams.get('limit'));
        calls.list.push({ after, limit });
        const status = listStatus(calls.list.length);
        if (status === 429) return reply(429, { retry_after: 2 });
        if (status !== 200) return reply(status, { message: 'Missing Access' });
        const ids = Object.keys(members).sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : 1));
        const page = ids.filter((id) => !after || BigInt(id) > BigInt(after)).slice(0, limit);
        return reply(200, page.map((id) => ({ user: { id }, roles: members[id] })));
      }
      return reply(404, {});
    } finally {
      active -= 1;
    }
  };
  return { fetchImpl, calls };
};

const setup = (discord, extra = {}) => {
  let clock = 1_000_000;
  const waits = [];
  const warnings = [];
  const roles = createDiscordRoles({
    api: API,
    guildId: 'g1',
    botToken: 'token',
    fetchImpl: discord.fetchImpl,
    now: () => clock,
    wait: async (ms) => {
      waits.push(ms);
    },
    warn: (line) => warnings.push(line),
    ...extra,
  });
  return { roles, waits, warnings, advance: (ms) => (clock += ms) };
};

const ids = (n, from = 100) => Array.from({ length: n }, (_, i) => String(from + i));

test('role names are lower case; not in the server is []; nothing configured is null', async () => {
  const discord = fakeDiscord({ members: { 100: ['r1', 'r2'] } });
  const { roles } = setup(discord);
  assert.deepEqual(await roles.memberRoleNames('100'), ['officers', 'raider']);
  assert.deepEqual(await roles.memberRoleNames('999'), []);
  const off = createDiscordRoles({ api: API, guildId: '', botToken: '', fetchImpl: discord.fetchImpl });
  assert.equal(await off.memberRoleNames('100'), null);
});

test('many people at once: never more than MEMBER_CONCURRENCY member calls in flight', async () => {
  const everyone = ids(25);
  const discord = fakeDiscord({ members: Object.fromEntries(everyone.map((id) => [id, ['r2']])) });
  const { roles, warnings } = setup(discord);
  const got = await Promise.all(everyone.map((id) => roles.memberRoleNames(id)));
  assert.ok(got.every((names) => names.length === 1 && names[0] === 'raider'));
  assert.equal(discord.calls.member.length, 25);
  // The roles call can overlap the member calls; member calls alone stay capped.
  assert.ok(discord.calls.maxActive <= MEMBER_CONCURRENCY + 1, `max in flight ${discord.calls.maxActive}`);
  assert.deepEqual(warnings, []);
});

test('the same person asked about together shares one call, then the cache answers for 5 minutes', async () => {
  const discord = fakeDiscord({ members: { 100: ['r1'] } });
  const { roles, advance } = setup(discord);
  await Promise.all([roles.memberRoleNames('100'), roles.memberRoleNames('100'), roles.memberRoleNames('100')]);
  assert.equal(discord.calls.member.length, 1);
  await roles.memberRoleNames('100');
  assert.equal(discord.calls.member.length, 1);
  advance(ROLE_CACHE_MS + 1);
  await roles.memberRoleNames('100');
  assert.equal(discord.calls.member.length, 2);
});

test('a 429 waits the time Discord asks, then tries once more', async () => {
  const discord = fakeDiscord({ members: { 100: ['r1'] }, memberStatus: (id, n) => (n === 1 ? 429 : 200) });
  const { roles, waits, warnings } = setup(discord);
  assert.deepEqual(await roles.memberRoleNames('100'), ['officers']);
  assert.equal(discord.calls.member.length, 2);
  assert.ok(waits.includes(1500), `waits ${waits}`);
  assert.deepEqual(warnings, []);
});

test('two 429s in a row: the lookup fails (old names kept), and is not retried for 30 s', async () => {
  let limited = false;
  const discord = fakeDiscord({ members: { 100: ['r1'] }, memberStatus: () => (limited ? 429 : 200) });
  const { roles, warnings, advance } = setup(discord);
  assert.deepEqual(await roles.memberRoleNames('100'), ['officers']);
  advance(ROLE_CACHE_MS + 1);
  limited = true;
  assert.deepEqual(await roles.memberRoleNames('100'), ['officers']);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /\[live\] Role lookup failed Discord member request failed: 429/);
  const calls = discord.calls.member.length;
  await roles.memberRoleNames('100');
  assert.equal(discord.calls.member.length, calls);
  advance(ROLE_RETRY_MS + 1);
  limited = false;
  await roles.memberRoleNames('100');
  assert.equal(discord.calls.member.length, calls + 1);
});

test('a first lookup that fails answers null', async () => {
  const discord = fakeDiscord({ memberStatus: () => 500 });
  const { roles } = setup(discord);
  assert.equal(await roles.memberRoleNames('100'), null);
});

test('warmMemberRoles: one member-list request fills everyone asked about', async () => {
  const everyone = ids(25);
  const members = Object.fromEntries(everyone.slice(0, 20).map((id) => [id, ['r2']]));
  members[everyone[0]] = ['r1', 'r2'];
  members['5000'] = ['r1']; // in the server, not asked about
  const discord = fakeDiscord({ members });
  const { roles, warnings } = setup(discord);
  await roles.warmMemberRoles(everyone);
  assert.equal(discord.calls.list.length, 1);
  const got = await Promise.all(everyone.map((id) => roles.memberRoleNames(id)));
  assert.equal(discord.calls.member.length, 0);
  assert.deepEqual(got[0], ['officers', 'raider']);
  assert.deepEqual(got[1], ['raider']);
  assert.deepEqual(got[24], []); // not in the server
  // Not asked about: not cached, so a lookup still asks Discord.
  await roles.memberRoleNames('5000');
  assert.equal(discord.calls.member.length, 1);
  assert.deepEqual(warnings, []);
});

test('warmMemberRoles skips short lists and people already known', async () => {
  const discord = fakeDiscord({ members: { 100: ['r1'], 101: ['r1'], 102: ['r1'] } });
  const { roles } = setup(discord);
  await roles.warmMemberRoles(['100', '101']);
  assert.equal(discord.calls.list.length, 0);
  await roles.memberRoleNames('100');
  await roles.warmMemberRoles(['100', '101', '102']); // only two unknown
  assert.equal(discord.calls.list.length, 0);
});

test('warmMemberRoles reads every page', async () => {
  const everyone = ids(1005, 10_000);
  const discord = fakeDiscord({ members: Object.fromEntries(everyone.map((id) => [id, ['r2']])), delayMs: 0 });
  const { roles } = setup(discord);
  await roles.warmMemberRoles(everyone);
  assert.equal(discord.calls.list.length, 2);
  assert.equal(discord.calls.list[1].after, everyone[999]);
  assert.deepEqual(await roles.memberRoleNames(everyone[1004]), ['raider']);
  assert.equal(discord.calls.member.length, 0);
});

test('no Server Members intent (403): one warning, then people are looked up one at a time for an hour', async () => {
  const everyone = ids(10);
  const discord = fakeDiscord({ members: Object.fromEntries(everyone.map((id) => [id, ['r2']])), listStatus: () => 403 });
  const { roles, warnings, advance } = setup(discord);
  await roles.warmMemberRoles(everyone);
  assert.equal(discord.calls.list.length, 1);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /Server Members intent/);
  const got = await Promise.all(everyone.map((id) => roles.memberRoleNames(id)));
  assert.ok(got.every((names) => names[0] === 'raider'));
  assert.equal(discord.calls.member.length, 10);
  advance(ROLE_CACHE_MS + 1);
  await roles.warmMemberRoles(everyone);
  assert.equal(discord.calls.list.length, 1); // still off
  assert.equal(warnings.length, 1);
  advance(60 * 60 * 1000);
  await roles.warmMemberRoles(everyone);
  assert.equal(discord.calls.list.length, 2); // tried again
});

test('a 429 on the member list waits and tries once more', async () => {
  const everyone = ids(5);
  const discord = fakeDiscord({
    members: Object.fromEntries(everyone.map((id) => [id, ['r1']])),
    listStatus: (n) => (n === 1 ? 429 : 200),
  });
  const { roles, waits } = setup(discord);
  await roles.warmMemberRoles(everyone);
  assert.equal(discord.calls.list.length, 2);
  assert.ok(waits.includes(2000));
  assert.deepEqual(await roles.memberRoleNames(everyone[4]), ['officers']);
  assert.equal(discord.calls.member.length, 0);
});

test('a failed member list never throws; lookups still work', async () => {
  const everyone = ids(5);
  const discord = fakeDiscord({ members: Object.fromEntries(everyone.map((id) => [id, ['r1']])), listStatus: () => 500 });
  const { roles, warnings } = setup(discord);
  await roles.warmMemberRoles(everyone);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /member list unavailable/);
  assert.deepEqual(await roles.memberRoleNames(everyone[0]), ['officers']);
  // Not asked again (or warned again) for 30 s.
  await roles.warmMemberRoles(everyone);
  assert.equal(discord.calls.list.length, 1);
  assert.equal(warnings.length, 1);
});
