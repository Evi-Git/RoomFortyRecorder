import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fsp from 'node:fs/promises';
import { createMembers, characterKey } from './members.mjs';

const A = '100000000000000001';
const B = '100000000000000002';
const C = '100000000000000003';
const G1 = 'Player-3676-0A1B2C3D';
const G2 = 'Player-3676-0A1B2C3E';

const make = async (options = {}) => {
  const storage = options.storage ?? (await fsp.mkdtemp(path.join(os.tmpdir(), 'members-')));
  const clock = { t: 1_000_000 };
  const changes = [];
  const audits = [];
  const members = createMembers({
    storage,
    now: () => clock.t,
    onChange: (c) => changes.push(c),
    audit: { append: (e) => audits.push(e) },
    knownUsers: () => [
      { discordId: A, userName: 'Anna' },
      { discordId: B, userName: 'Ben' },
      { discordId: C, userName: 'Cy' },
    ],
    ...options,
  });
  await members.ready();
  // A new members.json is written once at the start (who was here before).
  members.stats.writes = 0;
  return { members, storage, clock, changes, audits };
};

const io = {
  readBody: async (req) => req.body,
  json: (r, status, body) => Object.assign(r, { status, body }),
  fail: (r, status, error) => Object.assign(r, { status, body: { error } }),
};
const call = (members, who, method, rest, body) => {
  const res = {};
  return members.handle({ method, body, headers: {}, cloudUserId: who, cloudUserName: `name-${who}` }, res, rest, io).then(() => res);
};
const me = (id, userName = `name-${id}`) => ({ discordId: id, userName });

test('character keys: lower-case name, realm without spaces and apostrophes', () => {
  assert.equal(characterKey('Evi', 'Area 52'), 'evi-area52');
  assert.equal(characterKey('Évi', "Quel'Thalas"), 'évi-quelthalas');
  assert.equal(characterKey('Evi', 'Azjol-Nerub'), 'evi-azjol-nerub');
  assert.equal(characterKey('Evi', ''), 'evi');
});

test('touch: last seen, app version (a bad header is ignored), name; events only when something changed', async () => {
  const { members, clock, changes } = await make();
  members.touch(A, 'Anna', '1.9.178');
  assert.deepEqual(changes, [{ kind: 'members', discordId: A }]);
  let row = members.get(A);
  assert.deepEqual([row.userName, row.appVersion, row.lastSeenAt, row.online], ['Anna', '1.9.178', 1_000_000, false]);
  clock.t += 5000;
  members.touch(A, 'Anna', '1.9.178');
  assert.equal(members.get(A).lastSeenAt, 1_005_000);
  assert.equal(changes.length, 1, 'a plain request is not a change');
  for (const bad of ['v1', '1.0\n', ' 1.0', '1.0 beta', `1.${'0'.repeat(40)}`, '', undefined, null, ['1.0'], 5, '1.0;drop', '-1', '.1']) {
    members.touch(A, 'Anna', bad);
    assert.equal(members.get(A).appVersion, '1.9.178', `ignored: ${JSON.stringify(bad)}`);
  }
  members.touch(A, 'Anna', '1.9.179-beta.2+x');
  assert.equal(members.get(A).appVersion, '1.9.179-beta.2+x');
  assert.equal(changes.length, 2);
  members.touch(A, 'Anna W', '1.9.179-beta.2+x');
  assert.equal(members.get(A).userName, 'Anna W');
  // Not an id: nothing is stored.
  members.touch('../x', 'Evil', '1.0');
  members.touch(undefined, 'Evil', '1.0');
  assert.equal(members.all().length, 1);
  assert.equal(members.get('nope'), null);
});

test('touch: addon version or "none"; a bad or missing one keeps the old value; survives a restart', async () => {
  const { members, storage, changes } = await make();
  members.touch(A, 'Anna', '1.9.178');
  assert.equal(members.get(A).addonVersion, null);
  members.touch(A, 'Anna', '1.9.178', '0.2.6');
  assert.equal(members.get(A).addonVersion, '0.2.6');
  assert.equal(changes.length, 2);
  for (const bad of ['None', 'v1', '1.0 beta', `1.${'0'.repeat(40)}`, '', undefined, null, ['1.0'], 5]) {
    members.touch(A, 'Anna', '1.9.178', bad);
    assert.equal(members.get(A).addonVersion, '0.2.6', `ignored: ${JSON.stringify(bad)}`);
  }
  assert.equal(changes.length, 2);
  members.touch(A, 'Anna', '1.9.178', 'none');
  assert.equal(members.get(A).addonVersion, 'none');
  assert.equal(changes.length, 3);
  await members.close();
  const again = await make({ storage });
  assert.equal(again.members.get(A).addonVersion, 'none');
  await again.members.close();
  const file = path.join(storage, 'members.json');
  const raw = JSON.parse(await fsp.readFile(file, 'utf8'));
  raw.people[A].addonVersion = 'x y';
  await fsp.writeFile(file, JSON.stringify(raw));
  assert.equal((await make({ storage })).members.get(A).addonVersion, null);
});

test('joinedAt: the first sign-in, kept for good; 0 for whoever was here before it was recorded', async () => {
  const D = '100000000000000004';
  const E = '100000000000000005';
  // A file from before: Ben was seen; E only has an override, set before they
  // ever signed in. Anna is known to the server but has no presence on file.
  const storage = await fsp.mkdtemp(path.join(os.tmpdir(), 'members-'));
  const person = (lastSeenAt) => ({ userName: '', appVersion: null, lastSeenAt, overrides: {}, characters: [] });
  await fsp.writeFile(path.join(storage, 'members.json'), JSON.stringify({ version: 1, people: { [B]: person(5), [E]: person(null) } }));
  const { members, clock } = await make({ storage, knownUsers: () => [{ discordId: A, userName: 'Anna' }] });
  assert.deepEqual([A, B, D, E].map(members.joinedAt), [0, 0, null, null]);
  assert.equal(members.get(A), null, 'being here before makes no entry of its own');
  for (const t of [2_000_000, 3_000_000]) {
    clock.t = t;
    for (const id of [A, B, D, E]) members.touch(id, 'x', '1.0');
  }
  assert.deepEqual([A, B, D, E].map(members.joinedAt), [0, 0, 2_000_000, 2_000_000]);
  await members.close();
  // After a restart, someone the server knows by now is still new, not "here before".
  const again = await make({ storage, knownUsers: () => [A, B, C, D].map((discordId) => ({ discordId, userName: 'x' })) });
  assert.deepEqual([A, B, C, D, E].map(again.members.joinedAt), [0, 0, null, 2_000_000, 2_000_000]);
  await again.members.close();
});

test('joinedAt survives a restart right away: neither the start nor a first sign-in waits for the timer', async () => {
  const D = '100000000000000004';
  const onDisk = async (storage) => JSON.parse(await fsp.readFile(path.join(storage, 'members.json'), 'utf8'));
  const { members, storage } = await make({ flushMs: 3600000 });
  assert.deepEqual((await onDisk(storage)).hereBefore, [A, B, C]);
  members.touch(D, 'Dee', '1.0');
  members.touch(D, 'Dee', '1.0');
  members.touch(A, 'Anna', '1.0');
  const end = Date.now() + 5000;
  while (members.stats.writes < 1 && Date.now() < end) await new Promise((r) => setTimeout(r, 10));
  assert.equal(members.stats.writes, 1, 'one write for the first sign-in, none for the other visits');
  // No flush: the server stopped here. Dee is known to it by now, and still new.
  const again = await make({ storage, knownUsers: () => [A, B, C, D].map((discordId) => ({ discordId, userName: 'x' })) });
  assert.deepEqual([A, D].map(again.members.joinedAt), [0, 1_000_000]);
  await members.close();
});

test('online comes from the hook', async () => {
  const { members } = await make({ isOnline: (id) => id === A });
  members.touch(A, 'Anna', null);
  members.touch(B, 'Ben', null);
  assert.deepEqual(members.all().map((m) => [m.discordId, m.online]), [[A, true], [B, false]]);
});

test('presence is not written per request: many touches, no writes until the timer or a flush', async () => {
  const { members, storage } = await make({ flushMs: 60000 });
  for (let i = 0; i < 500; i += 1) members.touch(A, 'Anna', '1.9.178');
  for (let i = 0; i < 500; i += 1) members.touch(B, 'Ben', '1.9.178');
  assert.equal(members.stats.writes, 0);
  assert.deepEqual(JSON.parse(await fsp.readFile(path.join(storage, 'members.json'), 'utf8')).people, {});
  await members.flush();
  assert.equal(members.stats.writes, 1);
  await members.flush(); // nothing new
  assert.equal(members.stats.writes, 1);
  // A fresh start reads it back.
  const again = await make({ storage });
  assert.equal(again.members.get(A).appVersion, '1.9.178');
  assert.equal(again.members.get(B).lastSeenAt, 1_000_000);
  members.touch(A, 'Anna', '1.9.178');
  await members.close();
  assert.equal(members.stats.writes, 2);
});

test('the timer writes presence once for a burst of requests', async () => {
  // Wait for the write to land instead of a fixed sleep: on a slow CI disk
  // the 40 ms timer plus the file write can take longer than 150 ms. Then
  // wait several timer periods more to prove the burst gave exactly one write
  // (slowness can delay a write but never add one).
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const writesReach = async (n) => {
    const end = Date.now() + 5000;
    while (members.stats.writes < n && Date.now() < end) await sleep(10);
    assert.equal(members.stats.writes, n, `timed out waiting for write ${n}`);
  };
  const { members } = await make({ flushMs: 40 });
  for (let i = 0; i < 300; i += 1) members.touch(A, 'Anna', '1.0');
  assert.equal(members.stats.writes, 0);
  await writesReach(1);
  await sleep(200);
  assert.equal(members.stats.writes, 1, 'one burst, one write');
  for (let i = 0; i < 300; i += 1) members.touch(A, 'Anna', '1.0');
  await writesReach(2);
  await sleep(200);
  assert.equal(members.stats.writes, 2, 'second burst, one more write');
  await members.close();
});

test('overrides: kept per person, written at once, null removes, only booleans', async () => {
  const { members, storage } = await make();
  assert.deepEqual(await members.setOverrides(A, { liveWatch: false, recruit: true }), { liveWatch: false, recruit: true });
  assert.equal(members.stats.writes, 1);
  assert.deepEqual(members.overridesOf(A), { liveWatch: false, recruit: true });
  assert.deepEqual(await members.setOverrides(A, { liveWatch: null }), { recruit: true });
  await assert.rejects(members.setOverrides(A, { liveWatch: 'yes' }), /true, false or null/);
  await assert.rejects(members.setOverrides(A, { 'bad key': true }), /Unknown capability/);
  await assert.rejects(members.setOverrides('../etc', { recruit: true }), /Unknown member/);
  assert.deepEqual(members.overridesOf(A), { recruit: true }, 'a refused change left nothing behind');
  assert.deepEqual(members.overridesOf('unknown'), {});
  const again = await make({ storage });
  assert.deepEqual(again.members.overridesOf(A), { recruit: true });
  // Hand-edited junk in the file is dropped on load.
  const file = path.join(storage, 'members.json');
  const raw = JSON.parse(await fsp.readFile(file, 'utf8'));
  raw.people[A].overrides = { recruit: true, evil: 'x', '__proto__': true, 'a b': false };
  raw.people[A].appVersion = 'x y';
  raw.people.notanid = { overrides: { recruit: true } };
  await fsp.writeFile(file, JSON.stringify(raw));
  const third = await make({ storage });
  assert.deepEqual(third.members.overridesOf(A), { recruit: true });
  assert.equal(third.members.get(A).appVersion, null);
  assert.equal(third.members.get('notanid'), null);
});

test('a members.json nobody can read is left alone and changes are refused', async () => {
  const storage = await fsp.mkdtemp(path.join(os.tmpdir(), 'members-'));
  const file = path.join(storage, 'members.json');
  await fsp.writeFile(file, '{ not json');
  const { members } = await make({ storage });
  await assert.rejects(members.setOverrides(A, { recruit: true }), (e) => e.status === 503);
  members.touch(A, 'Anna', '1.0');
  assert.equal(await members.flush(), false);
  assert.equal(await fsp.readFile(file, 'utf8'), '{ not json');
  assert.equal(members.joinedAt(C), 0, 'nobody loses nights over a damaged file');
  assert.equal(members.stats.writes, 0);
});

test('an auto report links the character, and the same report again changes nothing', async () => {
  const { members, changes, audits } = await make();
  const body = { guid: G1, name: ' Evi ', realm: 'Area 52', region: 'us' };
  const first = await members.reportCharacter(me(A), body);
  assert.equal(first.linked, true);
  assert.deepEqual(
    { ...first.character, addedAt: undefined },
    { key: 'evi-area52', guid: G1, name: 'Evi', realm: 'Area 52', region: 'US', source: 'auto', addedAt: undefined, addedBy: A },
  );
  assert.equal(members.stats.writes, 1);
  const kinds = changes.length;
  const again = await members.reportCharacter(me(A), body);
  assert.equal(again.linked, true);
  assert.equal(members.charactersOf(A).length, 1);
  assert.equal(members.stats.writes, 1, 'nothing to write');
  assert.equal(changes.length, kinds, 'no event for nothing');
  assert.equal(audits.length, 0, 'auto links are audited only when a character moves');
  // The guid's hex is any case.
  await members.reportCharacter(me(A), { ...body, guid: G1.toLowerCase().replace('player', 'Player') });
  assert.equal(members.charactersOf(A).length, 1);
  assert.equal(members.ownerOf(G1), A);
  assert.equal(members.ownerOf('evi-area52'), A);
  assert.equal(members.ownerOf('Evi-Area52'), A);
  assert.equal(members.ownerOf(G2), null);
  assert.equal(members.ownerOf(undefined), null);
});

test('a report with bad parts is refused', async () => {
  const { members } = await make();
  for (const body of [
    {},
    { guid: 'Creature-0-1-2-3-4-5', name: 'Evi', realm: 'x' },
    { guid: G1 },
    { guid: G1, name: '' },
    { guid: G1, name: 'x'.repeat(41), realm: 'r' },
    { guid: G1, name: 'Evi', realm: 'r'.repeat(41) },
    { guid: G1, name: 'Ev\u0000i', realm: 'r' },
    { guid: G1, name: 'Evi\n', realm: 'r\u0007' },
    { guid: G1, name: 5, realm: 'r' },
    { guid: `${G1}; drop`, name: 'Evi', realm: 'r' },
    null,
  ]) {
    await assert.rejects(members.reportCharacter(me(A), body), (e) => e.status === 400, JSON.stringify(body));
  }
  assert.equal(members.charactersOf(A).length, 0);
  // A realm is optional; a nonsense region is dropped.
  const ok = await members.reportCharacter(me(A), { guid: G1, name: 'Evi', region: 'nonsense!' });
  assert.deepEqual([ok.character.key, ok.character.realm, ok.character.region], ['evi', '', null]);
});

test('once claimed, a character is locked to that member and cannot be claimed by another guid or rename', async () => {
  let clock = 1_700_000_000_000;
  const { members, changes, audits } = await make({ now: () => clock });
  await members.reportCharacter(me(A, 'Anna'), { guid: G1, name: 'Evi', realm: 'Area 52' });
  changes.length = 0;
  // Another member reporting the same guid is refused and audited once per cooldown window.
  assert.deepEqual(
    await members.reportCharacter(me(B, 'Ben'), { guid: G1, name: 'Evi', realm: 'Area 52' }),
    { linked: false, reason: 'claimed' },
  );
  // Another member reporting a different guid with the same name+realm is also refused (rate-limited audit).
  assert.deepEqual(
    await members.reportCharacter(me(B, 'Ben'), { guid: G2, name: 'Evi', realm: 'Area 52' }),
    { linked: false, reason: 'claimed' },
  );
  // Another member renaming their own character onto Anna's name+realm is refused.
  await members.reportCharacter(me(B, 'Ben'), { guid: G2, name: 'Benchar', realm: 'Area 52' });
  assert.deepEqual(
    await members.reportCharacter(me(B, 'Ben'), { guid: G2, name: 'Evi', realm: 'Area 52' }),
    { linked: false, reason: 'claimed' },
  );
  assert.equal(members.ownerOf(G1), A);
  assert.equal(members.ownerOf('evi-area52'), A);
  assert.deepEqual(members.charactersOf(B).map((c) => c.key), ['benchar-area52']);
  assert.equal(audits.length, 1);
  assert.equal(audits[0].action, 'characters.refused');
  assert.deepEqual(audits[0].detail, {
    key: 'evi-area52',
    character: { name: 'Evi', realm: 'Area 52' },
    holder: A,
    holderName: 'Anna',
    reason: 'claimed',
  });
  // After the cooldown window passes, another refusal is audited again.
  clock += 61 * 60 * 1000;
  assert.deepEqual(
    await members.reportCharacter(me(B, 'Ben'), { guid: G1, name: 'Evi', realm: 'Area 52' }),
    { linked: false, reason: 'claimed' },
  );
  assert.equal(audits.length, 2);
});

test('a manual link is never taken by an auto report, before or after its guid is known', async () => {
  const { members, audits } = await make();
  // The officer links Evi to Anna by hand: no guid yet.
  const set = await members.setCharacters(me(C, 'Cy'), A, { add: [{ name: 'Evi', realm: 'Area 52', region: 'US' }] });
  assert.equal(set.characters.length, 1);
  assert.deepEqual([set.characters[0].source, set.characters[0].guid, set.characters[0].addedBy], ['manual', null, C]);
  // Ben's app records a character with that name and realm: refused.
  assert.deepEqual(await members.reportCharacter(me(B), { guid: G1, name: 'Evi', realm: 'Area 52' }), { linked: false, reason: 'manual' });
  assert.equal(members.charactersOf(B).length, 0);
  // Anna's own report fills the guid; it stays manual.
  const own = await members.reportCharacter(me(A), { guid: G1, name: 'Evi', realm: 'Area 52' });
  assert.deepEqual([own.linked, own.character.source, own.character.guid, own.character.addedBy], [true, 'manual', G1, C]);
  assert.equal(members.charactersOf(A).length, 1);
  // Now the guid is known: Ben still can't take it with the same guid OR a different guid.
  assert.deepEqual(await members.reportCharacter(me(B), { guid: G1, name: 'Evi', realm: 'Area 52' }), { linked: false, reason: 'manual' });
  assert.deepEqual(await members.reportCharacter(me(B), { guid: G2, name: 'Evi', realm: 'Area 52' }), { linked: false, reason: 'manual' });
  assert.equal(members.charactersOf(B).length, 0);
  assert.equal(members.ownerOf(G1), A);
  assert.equal(audits.filter((a) => a.action === 'characters.auto').length, 0);
  assert.equal(audits.filter((a) => a.action === 'characters.refused').length, 1);
  // Same guid, different name on the manual person's list: still not taken.
  assert.equal((await members.reportCharacter(me(B), { guid: G1, name: 'Evi2', realm: 'Area 52' })).linked, false);
});

test('a manual add by an officer takes an auto link and drops the old guid; a manual link elsewhere is refused', async () => {
  const { members, audits, changes } = await make();
  await members.reportCharacter(me(A), { guid: G1, name: 'Evi', realm: 'Area 52' });
  changes.length = 0;
  const moved = await members.setCharacters(me(C), B, { add: [{ name: 'EVI', realm: 'area 52' }] });
  assert.deepEqual(moved.characters.map((c) => [c.key, c.source, c.guid]), [['evi-area52', 'manual', null]]);
  assert.equal(members.charactersOf(A).length, 0);
  assert.deepEqual(audits.map((a) => a.action).sort(), ['characters.add', 'characters.remove']);
  assert.deepEqual([...new Set(changes.map((c) => c.discordId))].sort(), [A, B]);
  // The real owner can now attach their own guid on the next report.
  const attached = await members.reportCharacter(me(B), { guid: G2, name: 'Evi', realm: 'Area 52' });
  assert.deepEqual([attached.linked, attached.character.source, attached.character.guid], [true, 'manual', G2]);
  await assert.rejects(
    members.setCharacters(me(C), A, { add: [{ name: 'Evi', realm: 'Area 52' }] }),
    /already linked to Ben by hand/,
  );
  assert.equal(members.charactersOf(B).length, 1, 'a refused change left both lists alone');
  assert.equal(members.charactersOf(A).length, 0);
  // An auto entry on the same person becomes manual and keeps its own guid.
  await members.reportCharacter(me(A), { guid: G1, name: 'Eve', realm: 'Area 52' });
  const up = await members.setCharacters(me(C), A, { add: [{ name: 'Eve', realm: 'Area 52' }] });
  assert.equal(up.characters[0].source, 'manual');
  assert.equal(up.characters[0].guid, G1);
  // Remove by key, case-insensitively; an unknown key is ignored.
  const gone = await members.setCharacters(me(C), A, { remove: ['EVE-Area52', 'nobody-nowhere'] });
  assert.deepEqual(gone.characters, []);
});

test('character audits keep names and realms as shown, and whose they were (N5)', async () => {
  const { members, audits } = await make();
  // Linked by hand, then unlinked: the entry still names Evi-Area 52 and Anna.
  await members.setCharacters(me(C, 'Cy'), A, { add: [{ name: 'Evi', realm: 'Area 52' }] });
  await members.setCharacters(me(C, 'Cy'), A, { remove: ['evi-area52'] });
  assert.deepEqual(
    audits.map((a) => [a.action, a.target, a.detail]),
    [
      ['characters.add', A, { keys: ['evi-area52'], characters: [{ name: 'Evi', realm: 'Area 52' }], targetName: 'Anna' }],
      ['characters.remove', A, { keys: ['evi-area52'], characters: [{ name: 'Evi', realm: 'Area 52' }], targetName: 'Anna' }],
    ],
  );
  // An auto link moved by hand names both people.
  audits.length = 0;
  await members.reportCharacter(me(A), { guid: G1, name: 'Evi', realm: 'Area 52' });
  await members.setCharacters(me(C, 'Cy'), B, { add: [{ name: 'Evi', realm: 'Area 52' }] });
  const moved = audits.find((a) => a.action === 'characters.remove');
  assert.deepEqual(moved.detail, {
    keys: ['evi-area52'],
    characters: [{ name: 'Evi', realm: 'Area 52' }],
    targetName: 'Anna',
    movedTo: B,
    movedToName: 'Ben',
  });
  // Nobody's id stands in for a missing name in an error.
  const lonely = await make({ knownUsers: () => [{ discordId: A, userName: 'Anna' }, { discordId: B, userName: '' }] });
  await lonely.members.setCharacters(me(C), B, { add: [{ name: 'Evi', realm: 'Area 52' }] });
  await assert.rejects(
    lonely.members.setCharacters(me(C), A, { add: [{ name: 'Evi', realm: 'Area 52' }] }),
    (error) => /already linked to another member by hand/.test(error.message) && !error.message.includes(B),
  );
});

test('setCharacters needs real parts and a known member', async () => {
  const { members } = await make();
  await assert.rejects(members.setCharacters(me(C), '999', { add: [{ name: 'Evi', realm: 'x' }] }), /Unknown member/);
  await assert.rejects(members.setCharacters(me(C), 'abc', {}), /Unknown member/);
  await assert.rejects(members.setCharacters(me(C), A, { add: [{ name: 'Evi' }] }), /needs a realm/);
  await assert.rejects(members.setCharacters(me(C), A, { add: [{ name: '', realm: 'x' }] }), /name/);
  await assert.rejects(members.setCharacters(me(C), A, { add: 'x' }), /lists/);
  await assert.rejects(members.setCharacters(me(C), A, { remove: [5] }), /text/);
  await assert.rejects(members.setCharacters(me(C), A, { add: Array.from({ length: 21 }, (_, i) => ({ name: `N${i}`, realm: 'r' })) }), /Too many/);
  assert.deepEqual((await members.setCharacters(me(C), A, {})).characters, []);
  assert.equal(members.stats.writes, 0, 'an empty request writes nothing');
});

test('at most 40 characters a person: the oldest auto ones drop first', async () => {
  const { members, clock } = await make();
  const guid = (n) => `Player-1-${n.toString(16).toUpperCase().padStart(8, '0')}`;
  await members.setCharacters(me(C), A, { add: [{ name: 'Mainchar', realm: 'Area 52' }] });
  for (let n = 1; n <= 45; n += 1) {
    clock.t += 1000;
    await members.reportCharacter(me(A), { guid: guid(n), name: `Alt${n}`, realm: 'Area 52' });
  }
  const list = members.charactersOf(A);
  assert.equal(list.length, 40);
  assert.ok(list.some((c) => c.source === 'manual'), 'the manual one stays');
  assert.deepEqual(list.filter((c) => c.source === 'auto').map((c) => c.name).slice(0, 2), ['Alt7', 'Alt8']);
  assert.equal(members.ownerOf(guid(1)), null);
  assert.equal(members.ownerOf(guid(45)), A);

  // 40 manual ones: nothing to drop.
  const full = await make();
  for (let n = 0; n < 2; n += 1) {
    await full.members.setCharacters(me(C), B, { add: Array.from({ length: 20 }, (_, i) => ({ name: `M${n}x${i}`, realm: 'r' })) });
  }
  assert.equal(full.members.charactersOf(B).length, 40);
  assert.deepEqual(await full.members.reportCharacter(me(B), { guid: G1, name: 'New', realm: 'r' }), { linked: false, reason: 'full' });
  await assert.rejects(full.members.setCharacters(me(C), B, { add: [{ name: 'Extra', realm: 'r' }] }), /at most 40/);
  assert.equal(full.members.charactersOf(B).length, 40);
});

test('characters survive a restart', async () => {
  const { members, storage } = await make();
  await members.reportCharacter(me(A), { guid: G1, name: 'Evi', realm: 'Area 52', region: 'US' });
  await members.setCharacters(me(C), B, { add: [{ name: 'Bo', realm: 'Stormrage' }] });
  const again = await make({ storage });
  assert.equal(again.members.charactersOf(A)[0].guid, G1);
  assert.equal(again.members.charactersOf(B)[0].source, 'manual');
  assert.equal(again.members.ownerOf('bo-stormrage'), B);
});

test('the routes: who may call what, and what /members leaves out', async () => {
  const roles = { [A]: { owner: false, rolesKnown: true, allowed: true, buckets: ['raider'] }, [B]: { owner: false, rolesKnown: false, allowed: false, buckets: [] }, [C]: { owner: false, rolesKnown: true, allowed: false, buckets: [] }, [D_OWNER()]: { owner: true, rolesKnown: true, allowed: false, buckets: [] } };
  const manage = new Set();
  const { members } = await make({
    accessOf: async (id) => roles[id],
    knownUsers: () => [
      { discordId: A, userName: 'Anna' },
      { discordId: B, userName: 'Ben' },
      { discordId: C, userName: 'Cy' },
      { discordId: D_OWNER(), userName: 'Boss' },
    ],
    can: async (req, key) => key === 'charactersManage' && manage.has(req.cloudUserId),
  });
  members.touch(A, 'Anna', '1.9.178');
  await members.setOverrides(A, { liveWatch: false });
  await members.reportCharacter(me(A), { guid: G1, name: 'Evi', realm: 'Area 52' });

  // Everyone signed in reads the list: names, buckets, characters, nothing else.
  const list = await call(members, A, 'GET', []);
  assert.equal(list.status, 200);
  assert.deepEqual(list.body.members.map((m) => m.userName), ['Anna', 'Ben', 'Boss'], 'Cy no longer has an allowed role');
  assert.deepEqual(Object.keys(list.body.members[0]).sort(), ['buckets', 'characters', 'discordId', 'userName']);
  assert.deepEqual(list.body.members[0].buckets, ['raider']);
  assert.deepEqual(list.body.members[1].buckets, [], 'roles unknown right now: listed without buckets');
  assert.equal(list.body.members[0].characters[0].name, 'Evi');
  assert.equal('guid' in list.body.members[0].characters[0], false, 'no guids in public member list');
  assert.ok(!JSON.stringify(list.body).includes('liveWatch'), 'no overrides');
  assert.ok(!JSON.stringify(list.body).includes('1.9.178'), 'no versions');
  assert.ok(!JSON.stringify(list.body).includes('lastSeen'), 'no presence');

  // Reporting: the caller's own character only.
  let r = await call(members, B, 'POST', ['me', 'characters'], { guid: G2, name: 'Bo', realm: 'x' });
  assert.deepEqual([r.status, r.body.linked], [200, true]);
  assert.equal(members.ownerOf(G2), B);
  r = await call(members, B, 'POST', ['me', 'characters'], { guid: G2, name: 'Bo', realm: 'x', discordId: A });
  assert.equal(members.ownerOf(G2), B, 'a discordId in the body is ignored');
  r = await call(members, B, 'POST', ['me', 'characters'], { guid: 'nope', name: 'Bo' });
  assert.equal(r.status, 400);
  r = await call(members, B, 'POST', ['me', 'characters'], { guid: G1, name: 'Evi', realm: 'Area 52' });
  assert.deepEqual([r.status, r.body.linked, r.body.reason], [200, false, 'claimed']); // locked to A
  assert.equal(members.ownerOf(G1), A);

  // Linking someone else's needs charactersManage.
  r = await call(members, B, 'PUT', [A, 'characters'], { add: [{ name: 'Zed', realm: 'x' }] });
  assert.deepEqual([r.status, r.body.error], [403, 'Your Discord role cannot link characters']);
  assert.equal(members.charactersOf(A).length, 1);
  manage.add(B);
  r = await call(members, B, 'PUT', [A, 'characters'], { add: [{ name: 'Zed', realm: 'x' }] });
  assert.equal(r.status, 200);
  assert.equal(r.body.characters.some((c) => c.name === 'Zed'), true);
  r = await call(members, B, 'PUT', ['404', 'characters'], { add: [{ name: 'Zed', realm: 'x' }] });
  assert.equal(r.status, 400);
  r = await call(members, B, 'PUT', [A, 'characters'], { add: [{ name: 'Nope' }] });
  assert.equal(r.status, 400);
  // Wrong shapes and methods are 404, never a handler guess.
  assert.equal((await call(members, A, 'DELETE', [])).status, 404);
  assert.equal((await call(members, A, 'GET', ['me', 'characters'])).status, 404);
  assert.equal((await call(members, A, 'PUT', ['me', 'characters'], {})).status, 404);
  assert.equal((await call(members, A, 'POST', [A, 'characters'], {})).status, 404);
  assert.equal((await call(members, A, 'GET', ['x', 'y', 'z'])).status, 404);
});
const D_OWNER = () => '100000000000000009';

test('a failed save puts back only the people that change touched', async () => {
  const { members, storage } = await make();
  await members.reportCharacter(me(A), { guid: G1, name: 'Evi', realm: 'Area 52' });
  await members.reportCharacter(me(C), { guid: G2, name: 'Cy', realm: 'Area 52' });
  // Make the next write fail: the storage folder is replaced by a file.
  await fsp.rm(storage, { recursive: true, force: true });
  await fsp.writeFile(storage, 'not a folder');
  // Officer moves A's auto-linked character to B while saving fails...
  const pending = members.setCharacters(me(C), B, { add: [{ name: 'Evi', realm: 'Area 52' }] });
  await assert.rejects(pending);
  // ...A's character is back with A, B has nothing, C is untouched.
  assert.equal(members.ownerOf(G1), A);
  assert.equal(members.charactersOf(B).length, 0);
  assert.equal(members.ownerOf(G2), C);
  await fsp.rm(storage, { force: true });
});

test('a refused override never stays on disk when a first sign-in is saved at the same moment', async () => {
  const { members, storage } = await make({ flushMs: 60_000 });
  const D = '100000000000000004';
  const file = path.join(storage, 'members.json');
  // The first write fails, the ones after it work.
  const real = fsp.rename;
  let failures = 1;
  fsp.rename = async (...args) => {
    if (failures > 0 && String(args[1]) === file) {
      failures -= 1;
      throw Object.assign(new Error('EBUSY'), { code: 'EIO' });
    }
    return real(...args);
  };
  try {
    const refused = assert.rejects(members.setOverrides(A, { planEditAll: true }));
    // Queued behind the failing write, with the override still in memory.
    await new Promise((r) => { setImmediate(r); });
    members.touch(D, 'Dee', '1.9.198');
    await refused;
    assert.deepEqual(members.overridesOf(A), {});
    await new Promise((r) => { setImmediate(r); });
    await members.flush();
    const saved = JSON.parse(await fsp.readFile(file, 'utf8'));
    assert.ok(saved.people[D], 'the first sign-in is saved');
    assert.deepEqual(saved.people[A]?.overrides ?? {}, {}, 'the refused override is not');
  } finally {
    fsp.rename = real;
  }
});

test('a renamed guid never leaves two entries with one key on a person', async () => {
  const { members } = await make();
  await members.reportCharacter(me(A), { guid: G1, name: 'Evi', realm: 'Area 52' });
  await members.reportCharacter(me(A), { guid: G2, name: 'Eve', realm: 'Area 52' });
  // G2 is renamed to Evi (an old Evi entry with another guid exists): one Evi.
  const r = await members.reportCharacter(me(A), { guid: G2, name: 'Evi', realm: 'Area 52' });
  assert.equal(r.linked, true);
  const list = members.charactersOf(A);
  assert.deepEqual(list.map((c) => [c.key, c.guid]), [['evi-area52', G2]]);
  // A hand-made entry without a guid takes the renamed guid and stays manual.
  await members.setCharacters(me(C), A, { add: [{ name: 'Zed', realm: 'Area 52' }] });
  await members.reportCharacter(me(A), { guid: G1, name: 'Old', realm: 'Area 52' });
  const merged = await members.reportCharacter(me(A), { guid: G1, name: 'Zed', realm: 'Area 52' });
  assert.deepEqual([merged.linked, merged.character.source, merged.character.guid], [true, 'manual', G1]);
  const keys = members.charactersOf(A).map((c) => c.key);
  assert.equal(new Set(keys).size, keys.length);
  assert.ok(!keys.includes('old-area52'));
});

test('GET members/me: the caller\'s own entry, even when the list leaves them out', async () => {
  const roles = {
    [A]: { owner: false, rolesKnown: true, allowed: true, buckets: ['raider'] },
    [C]: { owner: false, rolesKnown: true, allowed: false, buckets: [] },
  };
  const { members } = await make({ accessOf: async (id) => roles[id] });
  await members.reportCharacter(me(A), { guid: G1, name: 'Evi', realm: 'Area 52' });
  await members.reportCharacter(me(C), { guid: G2, name: 'Cyra', realm: 'Area 52' });

  let r = await call(members, A, 'GET', ['me']);
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(r.body).sort(), ['buckets', 'characters', 'discordId', 'userName']);
  assert.deepEqual([r.body.discordId, r.body.userName, r.body.buckets], [A, 'Anna', ['raider']]);
  assert.equal(r.body.characters[0].name, 'Evi');
  assert.equal('guid' in r.body.characters[0], false);
  const list = await call(members, A, 'GET', []);
  assert.deepEqual(list.body.members.find((m) => m.discordId === A), r.body, 'same shape as the list entry');

  // Not in the list (no allowed role), still answered, with their own characters.
  assert.ok(!(await call(members, C, 'GET', [])).body.members.some((m) => m.discordId === C));
  r = await call(members, C, 'GET', ['me']);
  assert.equal(r.status, 200);
  assert.equal(r.body.discordId, C);
  assert.equal(r.body.characters[0].name, 'Cyra');
  assert.deepEqual(r.body.buckets, []);

  // Someone never seen: their request's name, no characters.
  r = await call(members, '100000000000000077', 'GET', ['me']);
  assert.deepEqual([r.status, r.body.userName, r.body.characters], [200, 'name-100000000000000077', []]);
  assert.equal((await call(members, A, 'POST', ['me'], {})).status, 404);
});

test('allCharacters: every character of every person, with who has it', async () => {
  const { members } = await make();
  assert.deepEqual(members.allCharacters(), []);
  await members.setCharacters(me(C), A, { add: [{ name: 'Evi', realm: 'Area 52' }, { name: 'Eviii', realm: 'Area 52' }] });
  await members.setCharacters(me(C), B, { add: [{ name: 'Bob', realm: 'Tichondrius' }] });
  const all = members.allCharacters().sort((a, b) => a.name.localeCompare(b.name));
  assert.equal(all.length, 3);
  assert.equal(all[0].name, 'Bob');
  assert.equal(all[0].realm, 'Tichondrius');
  assert.equal(all[0].discordId, B);
  assert.equal(all[2].name, 'Eviii');
  assert.equal(all[2].discordId, A);
  assert.deepEqual(Object.keys(all[0]).sort(), ['discordId', 'name', 'realm', 'userName']);
  // a copy: changing it changes nothing
  all[0].name = 'x';
  assert.equal(members.allCharacters().some((c) => c.name === 'x'), false);
});

test('clearOverrides drops every override and keeps the characters', async () => {
  const { members, storage } = await make();
  await members.setOverrides(A, { liveWatch: false, recruit: true });
  await members.setCharacters(me(B), A, { add: [{ name: 'Anna', realm: "Zul'jin" }] });
  const writes = members.stats.writes;
  assert.deepEqual(await members.clearOverrides(A), {});
  assert.deepEqual(members.overridesOf(A), {});
  assert.equal(members.charactersOf(A).length, 1);
  assert.equal(members.stats.writes, writes + 1);
  // Nothing to clear: no write.
  await members.clearOverrides(A);
  await members.clearOverrides(C);
  assert.equal(members.stats.writes, writes + 1);
  const again = await make({ storage });
  assert.deepEqual(again.members.overridesOf(A), {});
  assert.equal(again.members.charactersOf(A).length, 1);
});
