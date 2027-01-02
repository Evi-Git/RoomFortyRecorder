import test from 'node:test';
import { EventEmitter } from 'node:events';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { createCollab } from './collab.mjs';
import { createLiveHub } from './live.mjs';
import { registerRosterTypes } from './roster.mjs';
import { BOARD_TYPE, COLORS, KINDS, LIMITS, createBoardPics, createBoards, parseBoardId, pictureInfo, validateBoardOp } from './boards.mjs';

// Made-up fixtures only: no real raiders, plans or pictures.
const CONTRACT = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../tools/board/board-contract.json'), 'utf8'));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rf-boards-'));
const set = (p, value) => ({ op: 'set', path: p, value });
const del = (p) => ({ op: 'del', path: p });
const DAY = 86400000;

const caps = { officer: ['planView', 'planEditAll', 'rosterView', 'rosterEdit'], raider: ['planView', 'planEditOwn'], guest: [] };
const who = (name) => ({ discordId: `id-${name}`, userName: name, owner: false });
const json = (res, status, body) => {
  res.status = status;
  res.body = body;
};
const fail = (res, status, error) => json(res, status, { error });

const u16 = (n) => [n >> 8, n & 255];
const png = (w, h) => Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, ...Buffer.from('IHDR'), 0, 0, ...u16(w), 0, 0, ...u16(h), 8, 2, 0, 0, 0, 1, 2, 3, 4]);
// A start, a 16-byte APP0, then the frame with its size.
const jpg = (w, h) => Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, ...Buffer.alloc(14), 0xff, 0xc2, 0, 17, 8, ...u16(h), ...u16(w), 3, 0, 0, 0]);
const le = (n, size) => Array.from({ length: size }, (_, i) => Math.floor(n / 256 ** i) % 256);
const webp = (kind, rest) => Buffer.concat([Buffer.from(`RIFF0000WEBP${kind}0000`), Buffer.from(rest), Buffer.alloc(12)]);
const PNG = png(960, 540);
const JPG = jpg(640, 360);
const WEBP = webp('VP8X', [0, 0, 0, 0, ...le(799, 3), ...le(449, 3)]);

const page = (over = {}) => ({ title: 'Pull', phase: 'Phase 1', pos: 1, text: '', ...over });
const boss = (over = {}) => ({ page: 'pabc1234', kind: 'boss', x: 0.5, y: 0.5, z: 1, ...over });

let opCounter = 0;
const setup = ({ now = Date.now, hub = null, seasonBosses, log = () => {}, slow = 0 } = {}) => {
  const storage = tmp();
  const can = async (person, key) => {
    if (slow && person.userName === 'raider') await new Promise((resolve) => setTimeout(resolve, slow));
    return caps[person.userName].includes(key);
  };
  const collab = createCollab({ storage, hub, can, now, sweepMs: 3600000, log });
  registerRosterTypes(collab);
  const members = { charactersOf: (id) => (id === 'id-raider' ? [{ name: 'Linkedalt', key: 'linkedalt-azjolnerub' }] : []) };
  const boards = createBoards({ storage, collab, hub, members, now, log, seasonBosses });
  const doc = async (user, method, rest, body, query = '') => {
    const res = {};
    await collab.handle({ method, url: `/x${query}`, body }, res, rest, { readBody: async (req) => req.body ?? {}, json, fail, person: who(user) });
    return res;
  };
  const post = (user, id, ops, type = BOARD_TYPE) => {
    opCounter += 1;
    return doc(user, 'POST', [type, id, 'ops'], { opId: `board-op-${opCounter}`, ops });
  };
  const get = (user, id) => doc(user, 'GET', [BOARD_TYPE, id]);
  const call = async (user, method, rest, bytes = null, headers = {}) => {
    const res = { writeHead: (status, h) => Object.assign(res, { status, headers: h }), end: (body) => Object.assign(res, { body }) };
    const req = Object.assign(Readable.from(bytes ? [bytes] : []), { method, headers });
    await boards.handle(req, res, rest, { json, fail, person: who(user), can: (key) => can({ userName: user }, key) });
    return res;
  };
  return { boards, collab, doc, post, get, call, storage };
};

test('the limits, colors, kinds and ids are the contract file’s', () => {
  assert.deepEqual(LIMITS, CONTRACT.limits);
  assert.deepEqual(COLORS, CONTRACT.colors);
  assert.deepEqual(KINDS, CONTRACT.kinds);
  for (const id of CONTRACT.docIds.valid) assert.ok(parseBoardId(id), id);
  for (const id of CONTRACT.docIds.invalid) assert.equal(parseBoardId(id), null, id);
});

test('validate: every thing in the contract file, whole and field by field', () => {
  for (const item of CONTRACT.items.valid) {
    assert.equal(validateBoardOp(set(['items', 'iabc1234'], item)), true, JSON.stringify(item));
    for (const [field, value] of Object.entries(item)) {
      const expected = field === 'kind' ? "That isn't part of a strategy guide" : true;
      assert.equal(validateBoardOp(set(['items', 'iabc1234', field], value)), expected, field);
    }
  }
  for (const { why, item } of CONTRACT.items.invalid) {
    assert.equal(typeof validateBoardOp(set(['items', 'iabc1234'], item)), 'string', why);
  }
});

test('validate: pages, groups and the switch', () => {
  const ok = [
    set(['shown'], true),
    set(['pages', 'pabc1234'], page({ text: 'Line one\n@{habc1234} soaks with @{gabc1234}' })),
    set(['pages', 'pabc1234', 'pic'], `${'a'.repeat(64)}.webp`),
    del(['pages', 'pabc1234', 'pic']),
    del(['pages', 'pabc1234']),
    set(['groups', 'gabc1234'], { name: 'Soak 1', color: 'blue', who: ['habc1234', 'hdef1234'] }),
    set(['groups', 'gabc1234', 'who'], []),
    del(['items', 'iabc1234', 'label']),
  ];
  for (const op of ok) assert.equal(validateBoardOp(op), true, JSON.stringify(op));
  const bad = [
    set(['shown'], 'yes'),
    del(['shown']),
    set(['shown', 'x'], true),
    set(['v'], 2),
    set(['pages'], {}),
    set(['pages', 'abc'], page()),
    set(['pages', 'pabc1234'], { title: 'x' }),
    set(['pages', 'pabc1234'], page({ html: '<b>' })),
    set(['pages', 'pabc1234', 'title'], 'x'.repeat(81)),
    set(['pages', 'pabc1234', 'title'], 'two\nlines'),
    set(['pages', 'pabc1234', 'text'], 'x'.repeat(4001)),
    set(['pages', 'pabc1234', 'text'], 'tab\u0000'),
    set(['pages', 'pabc1234', 'pos'], Infinity),
    set(['pages', 'pabc1234', 'pic'], '../../state.json'),
    set(['pages', 'pabc1234', 'pic'], `${'a'.repeat(64)}.svg`),
    set(['pages', 'pabc1234', 'pic'], 'https://example.com/a.png'),
    del(['pages', 'pabc1234', 'title']),
    set(['groups', 'gabc1234', 'name'], '  '),
    set(['groups', 'gabc1234', 'who'], ['Someone']),
    set(['groups', 'gabc1234', 'who'], ['habc1234', 'habc1234']),
    set(['groups', 'gabc1234', 'who', '0'], 'habc1234'),
    del(['items', 'iabc1234', 'x']),
    { op: 'inc', path: ['items', 'iabc1234', 'x'], by: 0.1 },
  ];
  for (const op of bad) assert.equal(typeof validateBoardOp(op), 'string', JSON.stringify(op));
});

test('officers write; a raider reads only a guide that is switched on and changes nothing; without planView there is nothing', async () => {
  const { collab, post, get, call } = setup();
  const id = '3182-16';
  assert.equal((await post('officer', id, [set(['pages', 'pabc1234'], page()), set(['items', 'iabc1234'], boss())])).status, 200);
  // Not switched on yet.
  assert.equal((await get('raider', id)).status, 403);
  assert.deepEqual((await call('raider', 'GET', [])).body.guides, []);
  assert.equal((await call('officer', 'GET', [])).body.guides[0].shown, false);
  assert.equal((await get('raider', '9999-16')).status, 403, 'a guide nobody made');

  assert.equal((await post('officer', id, [set(['shown'], true)])).status, 200);
  assert.equal((await get('raider', id)).body.data.items.iabc1234.kind, 'boss');
  assert.deepEqual((await call('raider', 'GET', [])).body.guides.map((g) => [g.id, g.encounterId, g.difficultyId, g.shown, g.pages]), [[id, 3182, 16, true, 1]]);
  for (const op of [set(['shown'], false), set(['items', 'iabc1234', 'x'], 0.1), del(['pages', 'pabc1234']), set(['groups', 'gabc1234'], { name: 'A', color: 'red', who: [] })]) {
    const res = await post('raider', id, [op]);
    assert.equal(res.status, 403);
    assert.equal(res.body.error, 'Only officers can change a strategy guide');
  }

  assert.equal((await get('guest', id)).status, 403);
  for (const rest of [[], ['people'], ['pic', `${'a'.repeat(64)}.png`]]) assert.equal((await call('guest', 'GET', rest)).status, 403);
  assert.equal((await post('officer', 'always', [set(['shown'], true)])).status, 403);
  await collab.close();
});

test('a field needs its thing and its kind; a thing needs its page', async () => {
  const { collab, post, get } = setup();
  const id = '3182-16';
  assert.equal((await post('officer', id, [set(['items', 'iabc1234'], boss())])).body.error, "That page isn't there any more");
  await post('officer', id, [set(['pages', 'pabc1234'], page()), set(['pages', 'pdef1234'], page()), set(['items', 'iabc1234'], boss())]);
  assert.equal((await post('officer', id, [set(['items', 'igone123', 'x'], 0.1)])).body.error, "That isn't on the map any more");
  assert.equal((await post('officer', id, [set(['groups', 'ggone123', 'name'], 'A')])).body.error, "That group isn't there any more");
  assert.equal((await post('officer', id, [set(['items', 'iabc1234', 'mark'], 1)])).status, 403, 'a boss has no marker');
  assert.equal((await post('officer', id, [set(['items', 'iabc1234', 'phase'], 'Phase 1')])).status, 403, 'on a page and shared at once');
  assert.equal((await post('officer', id, [set(['items', 'iabc1234', 'page'], 'pdef1234')])).status, 200, 'to another page');
  const { page: _page, ...rest } = boss();
  assert.equal((await post('officer', id, [set(['items', 'iabc1234'], { ...rest, phase: 'Phase 1' })])).status, 200, 'shared, set whole');
  assert.equal((await post('officer', id, [set(['items', 'iabc1234', 'phase'], 'Intermission')])).status, 200, 'its phase renamed');
  assert.deepEqual((await get('officer', id)).body.data.items.iabc1234, { ...rest, phase: 'Intermission' });
  const chip = { page: 'pabc1234', kind: 'group', x: 0.5, y: 0.5, z: 1, gid: 'gabc1234' };
  assert.equal((await post('officer', id, [set(['groups', 'gabc1234'], { name: 'A', color: 'red', who: [] }), set(['items', 'ichip123'], chip)])).status, 200);
  await post('officer', id, [del(['groups', 'gabc1234'])]);
  // Undoing a deleted page brings a chip back whose group went meanwhile.
  assert.equal((await post('officer', id, [del(['items', 'ichip123'])])).status, 200);
  assert.equal((await post('officer', id, [set(['items', 'ichip123'], chip)])).status, 200);
  // A table pasted from a sheet has tabs.
  assert.equal((await post('officer', id, [set(['pages', 'pabc1234', 'text'], 'Name\tJob\nOne\tSoak')])).status, 200);
  // Taking something off a guide nobody made doesn't make one.
  assert.equal((await post('officer', '555-16', [del(['items', 'iabc1234'])])).status, 403);
  assert.deepEqual(await collab.listIds(BOARD_TYPE), [id]);
  // A batch with one bad op changes nothing.
  assert.equal((await post('officer', id, [del(['items', 'iabc1234']), set(['items', 'iabc1234', 'x'], 0.1)])).status, 403);
  assert.ok((await get('officer', id)).body.data.items.iabc1234);
  await collab.close();
});

test('limits: pages, groups, things on a page and shared things of a phase', async () => {
  const { collab, post } = setup();
  const id = '3182-16';
  const many = (n, fn) => Array.from({ length: n }, (_, i) => fn(String(i).padStart(6, '0')));
  assert.equal((await post('officer', id, many(40, (n) => set(['pages', `p${n}`], page())))).status, 200);
  assert.equal((await post('officer', id, [set(['pages', 'pextra12'], page())])).body.error, 'A guide can have at most 40 pages');
  assert.equal((await post('officer', id, [set(['pages', 'p000001'], page({ title: 'Again' }))])).status, 200, 'an existing page set whole');
  assert.equal((await post('officer', id, many(40, (n) => set(['groups', `g${n}`], { name: 'G', color: 'red', who: [] })))).status, 200);
  assert.equal((await post('officer', id, [set(['groups', 'gextra12'], { name: 'G', color: 'red', who: [] })])).body.error, 'A guide can have at most 40 groups');
  const full = 'There can be at most 150 things on a page';
  assert.equal((await post('officer', id, many(150, (n) => set(['items', `i${n}`], boss({ page: 'p000001' }))))).status, 200);
  assert.equal((await post('officer', id, [set(['items', 'iextra12'], boss({ page: 'p000001' }))])).body.error, full);
  assert.equal((await post('officer', id, [set(['items', 'iextra12'], boss({ page: 'p000002' }))])).status, 200);
  assert.equal((await post('officer', id, [set(['items', 'iextra12', 'page'], 'p000001')])).body.error, full, 'nor moved there');
  const { page: _page, ...shared } = boss();
  assert.equal((await post('officer', id, many(150, (n) => set(['items', `is${n}`], { ...shared, phase: 'Phase 1' })))).status, 200);
  assert.equal((await post('officer', id, [set(['items', 'iextra34'], { ...shared, phase: 'Phase 1' })])).body.error, full);
  assert.equal((await post('officer', id, [set(['items', 'is000001', 'x'], 0.3)])).status, 200, 'a full page can still be edited');
  await collab.close();
});

test('pictures: PNG, JPEG and WebP by their first bytes, 3 MB, officers only, sent with nosniff', async () => {
  const { collab, post, call, storage } = setup();
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>');
  assert.deepEqual(pictureInfo(PNG), { ext: 'png', width: 960, height: 540 });
  assert.deepEqual(pictureInfo(JPG), { ext: 'jpg', width: 640, height: 360 });
  assert.deepEqual(pictureInfo(WEBP), { ext: 'webp', width: 800, height: 450 });
  assert.deepEqual(pictureInfo(webp('VP8 ', [0, 0, 0, 0x9d, 1, 0x2a, ...le(300, 2), ...le(200, 2)])), { ext: 'webp', width: 300, height: 200 });
  assert.deepEqual(pictureInfo(webp('VP8L', [0x2f, ...le(299 + 199 * 16384, 4)])), { ext: 'webp', width: 300, height: 200 });
  const broken = [svg, Buffer.alloc(0), Buffer.from('<html>'), Buffer.from([0xff, 0xd8, 0xff, 0]), JPG.subarray(0, 24), PNG.subarray(0, 20), png(0, 5), webp('XXXX', [])];
  for (const bytes of broken) assert.equal(pictureInfo(bytes), null);
  for (const [bytes, type] of [[PNG, 'image/png'], [JPG, 'image/jpeg'], [WEBP, 'image/webp']]) {
    const saved = await call('officer', 'POST', ['pic'], bytes);
    assert.equal(saved.status, 200);
    assert.match(saved.body.pic, /^[a-f0-9]{64}\.(png|jpg|webp)$/);
    const sent = await call('raider', 'GET', ['pic', saved.body.pic]);
    assert.equal(sent.status, 200);
    assert.equal(sent.headers['Content-Type'], type);
    assert.equal(sent.headers['X-Content-Type-Options'], 'nosniff');
    assert.equal(sent.headers['Content-Security-Policy'], "default-src 'none'");
    assert.ok(sent.body.equals(bytes));
    assert.equal((await call('guest', 'GET', ['pic', saved.body.pic])).status, 403);
    assert.equal((await call('officer', 'POST', ['pic'], bytes)).body.pic, saved.body.pic, 'the same picture is one file');
  }
  assert.equal(fs.readdirSync(path.join(storage, 'board-pics')).length, 3);
  assert.equal((await call('officer', 'POST', ['pic'], svg)).status, 415);
  assert.equal((await call('raider', 'POST', ['pic'], PNG)).status, 403);
  const big = Buffer.concat([PNG, Buffer.alloc(LIMITS.picBytes)]);
  assert.equal((await call('officer', 'POST', ['pic'], big)).status, 413);
  assert.equal((await call('officer', 'POST', ['pic'], PNG, { 'content-length': String(big.length) })).status, 413);
  assert.equal((await call('officer', 'POST', ['pic'], png(LIMITS.picSide + 1, 10))).status, 413);
  assert.equal((await call('officer', 'POST', ['pic'], png(10, LIMITS.picSide))).status, 200);
  // Files that are there: the router decodes %2F before the name gets here.
  fs.writeFileSync(path.join(storage, 'state.json'), '{}');
  fs.writeFileSync(path.join(storage, 'board-pics', 'notes.txt'), 'mine');
  for (const name of ['../state.json', '..\\state.json', 'notes.txt', `${'b'.repeat(64)}.png`]) assert.equal((await call('officer', 'GET', ['pic', name])).status, 404, name);
  // A page can only have a picture that is here.
  const pic = `${'c'.repeat(64)}.png`;
  assert.equal((await post('officer', '3182-16', [set(['pages', 'pabc1234'], page({ pic }))])).status, 403);
  await post('officer', '3182-16', [set(['pages', 'pabc1234'], page())]);
  assert.equal((await post('officer', '3182-16', [set(['pages', 'pabc1234', 'pic'], pic)])).status, 403);
  await collab.close();
});

test('pictures no guide uses go after 30 days, used ones stay, and a guide that cannot be read stops the clean-up', async (t) => {
  let at = Date.now();
  const { boards, collab, post, call, storage } = setup({ now: () => at });
  const save = async (bytes) => (await call('officer', 'POST', ['pic'], bytes)).body.pic;
  const files = () => fs.readdirSync(path.join(storage, 'board-pics')).sort();
  const [used, unused, later] = [await save(PNG), await save(JPG), await save(WEBP)];
  assert.equal(await boards.cleanPics(), 0, 'no guide at all: nothing goes');
  await post('officer', '3182-16', [set(['pages', 'pabc1234'], page({ pic: used }))]);
  await collab.flush();
  at += 29 * DAY;
  assert.equal(await boards.cleanPics(), 0);
  await save(WEBP); // added again: its 30 days start over
  at += 2 * DAY;
  assert.equal(await boards.cleanPics(), 1);
  assert.deepEqual(files(), [used, later].sort());
  assert.ok(!files().includes(unused));
  // Put on a page again: its 30 days start over too.
  await post('officer', '3182-16', [set(['pages', 'pother12'], page({ pic: later }))]);
  await post('officer', '3182-16', [del(['pages', 'pother12'])]);
  // Taken off the page: 30 days from when it was last in use.
  await post('officer', '3182-16', [del(['pages', 'pabc1234', 'pic'])]);
  at += 29 * DAY;
  assert.equal(await boards.cleanPics(), 0);
  assert.deepEqual(files(), [used, later].sort());
  await collab.flush();
  fs.writeFileSync(path.join(storage, 'docs', 'boards', '1-16.json'), '{"version":1,"data":[]}');
  at += 9 * DAY;
  await assert.rejects(boards.cleanPics());
  assert.deepEqual(files(), [used, later].sort());
  fs.rmSync(path.join(storage, 'docs', 'boards', '1-16.json'));
  // The folder of guides can't be listed, though one is in memory: wait.
  const { readdir } = fsp;
  const busy = t.mock.method(fsp, 'readdir', async (dir, ...rest) => {
    if (String(dir).endsWith('boards')) throw Object.assign(new Error('busy'), { code: 'EBUSY' });
    return readdir(dir, ...rest);
  });
  await assert.rejects(boards.cleanPics());
  busy.mock.restore();
  assert.equal(await boards.cleanPics(), 2);
  await collab.close();
});

test('the picture store keeps its hands off other files', async () => {
  const storage = tmp();
  fs.mkdirSync(path.join(storage, 'board-pics'));
  fs.writeFileSync(path.join(storage, 'board-pics', 'notes.txt'), 'mine');
  const pics = createBoardPics({ storage, now: () => Date.now() + 90 * DAY });
  assert.equal(await pics.clean(new Set()), 0);
  assert.deepEqual(fs.readdirSync(path.join(storage, 'board-pics')), ['notes.txt']);
});

test('the picture store: a limit, and touch is true while the clean-up runs', async (t) => {
  let at = Date.now();
  const pics = createBoardPics({ storage: tmp(), now: () => at, max: 2 });
  const names = [await pics.save(PNG, 'png'), await pics.save(JPG, 'jpg')];
  assert.equal(await pics.save(WEBP, 'webp'), null);
  assert.equal(await pics.save(PNG, 'png'), names[0], 'one that is here is no new one');
  at += 31 * DAY;
  // An officer uses it again right after the clean-up looked how old it is.
  const { stat } = fsp;
  let there = null;
  t.mock.method(fsp, 'stat', async (...args) => {
    const found = await stat(...args);
    if (String(args[0]).endsWith(names[0])) there ??= pics.touch(names[0]);
    await new Promise((resolve) => setTimeout(resolve, 30));
    return found;
  });
  await pics.clean(new Set());
  assert.equal(await there, (await pics.names()).includes(names[0]), 'what touch says is true after the clean-up');
});

test('names come from the roster: a rename shows, someone who left is missing, mine are marked', async () => {
  const { collab, post, call } = setup();
  const player = (over) => ({ name: 'Player', role: 'tank', discordId: null, note: 'private note', order: 1, ...over });
  const char = (over) => ({ player: 'pone1234', name: 'Firstname', realm: 'Area 52', class: 'PALADIN', spec: 66, status: 'main', ...over });
  await post('officer', 'team', [
    set(['players', 'pone1234'], player({ discordId: '100000000000000001' })),
    set(['chars', 'hone1234'], char()),
    set(['chars', 'htwo1234'], char({ name: 'Linkedalt', realm: 'Azjol-Nerub', class: 'MAGE', spec: 62, status: 'alt' })),
  ], 'roster');
  const people = async () => (await call('raider', 'GET', ['people'])).body.people;
  assert.deepEqual(await people(), {
    hone1234: { name: 'Firstname', class: 'PALADIN', spec: 66, role: 'tank', status: 'main' },
    htwo1234: { name: 'Linkedalt', class: 'MAGE', spec: 62, role: 'tank', status: 'alt', mine: true },
  });
  await post('officer', 'team', [set(['chars', 'hone1234', 'name'], 'Renamed'), del(['chars', 'htwo1234'])], 'roster');
  assert.deepEqual(Object.values(await people()).map((c) => c.name), ['Renamed']);
  await collab.close();
});

test('my roster card marks all its characters as mine', async () => {
  const { boards, collab, post } = setup();
  await post('officer', 'team', [
    set(['players', 'pone1234'], { name: 'P', role: 'tank', discordId: '100000000000000001', note: '', order: 1 }),
    set(['chars', 'hone1234'], { player: 'pone1234', name: 'Firstname', realm: '', class: 'PALADIN', spec: 66, status: 'main' }),
  ], 'roster');
  assert.equal((await boards.people('100000000000000001')).hone1234.mine, true);
  assert.equal((await boards.people('100000000000000002')).hone1234.mine, undefined);
  await collab.close();
});

test('the list has the season’s bosses, and still answers when they or one guide cannot be read', async () => {
  const bosses = [{ encounterId: 3182, name: 'Test Boss' }];
  const { collab, post, call, storage } = setup({ seasonBosses: async () => bosses });
  await post('officer', '3182-16', [set(['pages', 'pabc1234'], page()), set(['shown'], true)]);
  await collab.flush();
  fs.writeFileSync(path.join(storage, 'docs', 'boards', '1-16.json'), '{"version":1,"data":[]}');
  const officer = (await call('officer', 'GET', [])).body;
  assert.deepEqual(officer.bosses, bosses);
  assert.deepEqual(officer.guides.map((g) => [g.id, g.broken === true]), [['3182-16', false], ['1-16', true]]);
  assert.deepEqual((await call('raider', 'GET', [])).body.guides.map((g) => g.id), ['3182-16']);
  await collab.close();
  const other = setup({ seasonBosses: async () => { throw new Error('down'); } });
  assert.deepEqual((await other.call('officer', 'GET', [])).body, { guides: [], bosses: [] });
  await other.collab.close();
});

test('hiding a guide stops its live changes at once, however slow the permissions are; what was written while hidden stays hidden', async () => {
  const hub = createLiveHub({});
  const open = (name) => {
    const stream = Object.assign(new EventEmitter(), { text: '', writableLength: 0, writeHead: () => {}, flushHeaders: () => {}, end: () => {}, setTimeout: () => {} });
    stream.write = (chunk) => {
      stream.text += chunk;
      return true;
    };
    const req = Object.assign(new EventEmitter(), { headers: {}, socket: { setTimeout: () => {}, setNoDelay: () => {}, setKeepAlive: () => {} } });
    hub.handle(req, stream, who(name));
    return { stream, id: hub.connections().find((c) => c.discordId === `id-${name}`).connectionId };
  };
  const { collab, post, doc } = setup({ hub, slow: 50 });
  const id = '3182-16';
  const [raider, officer] = [open('raider'), open('officer')];
  const follow = (name, conn) => doc(name, 'POST', ['subscribe'], { connectionId: conn.id, docs: [{ type: BOARD_TYPE, id }] });
  const title = (text) => set(['pages', 'pabc1234', 'title'], text);
  const lists = () => raider.stream.text.split('event: boards').length - 1;

  await post('officer', id, [set(['pages', 'pabc1234'], page({ title: 'FIRST DRAFT' }))]);
  assert.equal(lists(), 1, 'a new guide is announced, without its id');
  assert.ok(!raider.stream.text.includes('3182'));
  assert.equal((await follow('raider', raider)).body.docs.length, 0);
  await post('officer', id, [title('Final'), set(['shown'], true)]);
  assert.equal(lists(), 2);
  assert.equal((await follow('raider', raider)).body.docs.length, 1);
  assert.equal((await follow('officer', officer)).body.docs.length, 1);
  const caughtUp = await doc('raider', 'GET', [BOARD_TYPE, id, 'ops'], undefined, '?since=0');
  assert.deepEqual(caughtUp.body, { version: 2, reset: true });

  await post('officer', id, [title('Seen')]);
  assert.ok(raider.stream.text.includes('Seen'));
  await post('officer', id, [set(['shown'], false)]);
  await post('officer', id, [title('SECRET')]);
  assert.ok(!raider.stream.text.includes('SECRET'));
  assert.equal(lists(), 3, 'and the app is told to look again');
  assert.equal((await follow('raider', raider)).body.docs.length, 0);
  assert.equal((await follow('officer', officer)).body.docs.length, 1, 'an officer follows it again');
  await post('officer', id, [title('Public')]);
  await post('officer', id, [set(['shown'], true)]);
  const again = await doc('raider', 'GET', [BOARD_TYPE, id, 'ops'], undefined, '?since=3');
  assert.deepEqual(again.body, { version: 7, reset: true });
  assert.ok(officer.stream.text.includes('Public'));

  // Hidden and edited in one batch: the edit doesn't go out with it.
  assert.equal((await follow('raider', raider)).body.docs.length, 1);
  await post('officer', id, [set(['shown'], false), title('SAME BATCH')]);
  assert.ok(!raider.stream.text.includes('SAME BATCH'));
  // Hidden while the raider's rights are looked up: not followed after all.
  await post('officer', id, [set(['shown'], true)]);
  const asking = follow('raider', raider);
  await new Promise((resolve) => setTimeout(resolve, 5));
  await post('officer', id, [set(['shown'], false)]);
  assert.equal((await asking).body.docs.length, 0);
  // A refused switch does nothing, now or with the next change.
  await post('officer', id, [set(['shown'], true)]);
  assert.equal((await follow('raider', raider)).body.docs.length, 1);
  const before = lists();
  assert.equal((await post('officer', id, [set(['shown'], false), set(['items', 'igone1234', 'x'], 0.2)])).status, 403);
  await post('officer', id, [title('Still here')]);
  assert.ok(raider.stream.text.includes('Still here'));
  assert.equal(lists(), before);
  hub.close?.();
  await collab.close();
});
