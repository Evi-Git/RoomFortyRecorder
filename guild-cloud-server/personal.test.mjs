import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createPersonal, PersonalError, OVER_CAP_MESSAGE } from './personal.mjs';

// Synthetic ids only.
const NOW = Date.UTC(2026, 11, 20, 12);
const contract = JSON.parse(fs.readFileSync(new URL('../tools/addon/personal-contract.json', import.meta.url), 'utf8'));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rf-personal-'));
const make = (opts = {}) => {
  const storage = tmp();
  return { storage, p: createPersonal({ storage, now: () => NOW, log: () => {}, ...opts }) };
};
const ID = '60000000001';
const bucket = (rev, overrides = { 'cd:a': { muted: true } }, custom = []) => ({ rev, overrides, custom });

test('no sound ("") and no glow (glowOff) survive a round trip', async () => {
  const { p } = make();
  const overrides = { 'cd:a': { soundName: '', glowOff: true } };
  await p.merge(ID, { '3009-16': bucket(1000, overrides) });
  assert.deepEqual((await p.read(ID)).buckets['3009-16'].overrides, overrides);
  await assert.rejects(p.merge(ID, { '3009-16': bucket(2000, { 'cd:a': { glowOff: 'yes' } }) }), /bad "glowOff"/);
});

test('contract round-trip: PUT the fixture buckets, read them back equal', async () => {
  const { p } = make({ now: () => contract.rev + 1000 });
  const { doc, changed } = await p.merge(ID, contract.buckets);
  assert.equal(changed, true);
  assert.deepEqual((await p.read(ID)).buckets, contract.buckets);
  assert.equal(doc.rev, contract.rev);
  assert.equal(p.view('g', ID, doc).owner, p.ownerOf('g', ID));
  assert.match(p.ownerOf('g', ID), /^[0-9a-f]{12}$/);
});

test('empty read', async () => {
  const { p } = make();
  assert.deepEqual(await p.read(ID), { rev: 0, buckets: {} });
});

test('newest bucket wins in both directions; stale PUT does not clobber', async () => {
  const { p } = make();
  await p.merge(ID, { '1-1': bucket(1000, { 'cd:a': { muted: true } }) });
  const newer = await p.merge(ID, { '1-1': bucket(2000, { 'cd:a': { hidden: true } }) });
  assert.equal(newer.changed, true);
  const stale = await p.merge(ID, { '1-1': bucket(1500, { 'cd:a': { offset: 9 } }) });
  assert.equal(stale.changed, false);
  assert.deepEqual((await p.read(ID)).buckets['1-1'].overrides, { 'cd:a': { hidden: true } });
  const same = await p.merge(ID, { '1-1': bucket(2000, { 'cd:a': { offset: 9 } }) });
  assert.equal(same.changed, false);
});

test('buckets merge independently', async () => {
  const { p } = make();
  await p.merge(ID, { '1-1': bucket(1000), '2-2': bucket(3000) });
  await p.merge(ID, { '1-1': bucket(2000, { 'cd:b': { muted: true } }), '2-2': bucket(500) });
  const doc = await p.read(ID);
  assert.equal(doc.buckets['1-1'].rev, 2000);
  assert.equal(doc.buckets['2-2'].rev, 3000);
  assert.equal(doc.rev, 3000);
});

test('a tombstone is kept and beats an older non-empty bucket', async () => {
  const { p } = make();
  await p.merge(ID, { '1-1': bucket(1000) });
  await p.merge(ID, { '1-1': { rev: 2000, overrides: {}, custom: [] } });
  assert.deepEqual((await p.read(ID)).buckets['1-1'], { rev: 2000, overrides: {}, custom: [] });
  const old = await p.merge(ID, { '1-1': bucket(1500) });
  assert.equal(old.changed, false);
});

test('future rev (more than a day ahead) is rejected, near-future accepted', async () => {
  const { p } = make();
  await assert.rejects(p.merge(ID, { '1-1': bucket(NOW + 25 * 3600000) }), (e) => e instanceof PersonalError && e.status === 400);
  await p.merge(ID, { '1-1': bucket(NOW + 3600000) });
});

test('bad shapes are 400 and write nothing', async () => {
  const { p, storage } = make();
  const cases = [
    { 'x-1': bucket(1) },
    { '1-1-1': bucket(1) },
    { '1-1': bucket(0) },
    { '1-1': bucket(1.5) },
    { '1-1': bucket('5') },
    { '1-1': { rev: 5, overrides: { 'cd:a': 'x' }, custom: [] } },
    { '1-1': { rev: 5, overrides: { 'cd:a': { muted: 'yes' } }, custom: [] } },
    { '1-1': { rev: 5, overrides: { 'cd:a': { text: 'x'.repeat(501) } }, custom: [] } },
    { '1-1': { rev: 5, overrides: { 'a\u0001b': { muted: true } }, custom: [] } },
    { '1-1': { rev: 5, overrides: {}, custom: [{ id: 'a', kind: 'line', source: 'paste', at: 'x', baseRev: 1 }] } },
    { '1-1': { rev: 5, overrides: {}, custom: [{ kind: 'line', source: 'paste', at: 1, baseRev: 1 }] } },
    { '1-1': { rev: 5, overrides: {}, custom: [{ id: 'a', kind: 'line', source: 'paste', at: 1, baseRev: 1, deep: { a: { b: 1 } } }] } },
    { '1-1': { rev: 5, overrides: {}, custom: Array.from({ length: 1001 }, (_, i) => ({ id: `${i}`, kind: 'line', source: 'paste', at: 1, baseRev: 1 })) } },
    [1],
    'x',
  ];
  for (const c of cases) {
    await assert.rejects(p.merge(ID, c), (e) => e instanceof PersonalError && e.status === 400, JSON.stringify(c).slice(0, 80));
  }
  assert.equal(fs.existsSync(path.join(storage, 'personal')), false);
});

test('unknown override fields are dropped; an override with only unknown fields vanishes', async () => {
  const { p } = make();
  await p.merge(ID, { '1-1': { rev: 5, overrides: { 'cd:a': { muted: true, evil: 'x', color: 1 }, 'cd:b': { junk: 1 } }, custom: [] } });
  assert.deepEqual((await p.read(ID)).buckets['1-1'].overrides, { 'cd:a': { muted: true } });
});

test('an edit to a plan line may hold everything a reminder has, each checked', async () => {
  const { p } = make();
  const full = {
    spellId: 31884, displayType: 'icontext', colors: [0.5, 0.25, 1, 1], duration: 12, ttsDisabled: true, ttsTimer: 1.5,
    glowUnits: ['Mate', 'Bob-Area52'], tag: '65', text: 'Mine', countdown: 0,
  };
  await p.merge(ID, { '1-1': { rev: 5, overrides: { 'cd:a': full, 'cd:b': { itemId: 5512 } }, custom: [] } });
  assert.deepEqual((await p.read(ID)).buckets['1-1'].overrides, { 'cd:a': full, 'cd:b': { itemId: 5512 } });
  const bad = [
    { spellId: 1.5 }, { spellId: '642' }, { itemId: 0 }, { displayType: 1 }, { displayType: 'x'.repeat(501) }, { colors: [] },
    { colors: [1, 1, 1, 1, 1] }, { colors: ['1', 1, 1] }, { colors: { a: 1 } }, { duration: 'x' }, { ttsDisabled: 'yes' },
    { ttsTimer: null }, { glowUnits: [1] }, { glowUnits: [['x']] }, { glowUnits: Array.from({ length: 65 }, () => 'x') }, { tag: 65 },
  ];
  for (const o of bad) {
    await assert.rejects(p.merge(ID, { '1-1': { rev: 6, overrides: { 'cd:a': o }, custom: [] } }), (e) => e.status === 400, JSON.stringify(o).slice(0, 60));
  }
  assert.deepEqual((await p.read(ID)).buckets['1-1'].overrides['cd:a'], full);
});

test('a pasted reminder with colors, glowUnits and booleans passes', async () => {
  const { p } = make();
  const entry = {
    id: 'paste:1:1', kind: 'reminder', source: 'paste', at: 1, baseRev: 1, timer: 'phase', prePull: false, t: 12.5, ph: 2, pt: 12.5, tag: 'everyone',
    spellId: 1234, text: 'Soak', countdown: 3, duration: 5, ttsDisabled: true, soundName: 'Raid Warning', displayType: 'bar',
    colors: [1, 0.5, 0, false], glowUnits: ['Alice', 'Bob'],
  };
  await p.merge(ID, { '1-1': { rev: 5, overrides: {}, custom: [entry] } });
  assert.deepEqual((await p.read(ID)).buckets['1-1'].custom, [entry]);
});

test('a long pasted note line (color codes, tokens) passes up to 4,000 chars; longer is 400', async () => {
  const { p } = make();
  const line = (text) => ({ id: 'paste:1:1', kind: 'line', source: 'paste', at: 1, baseRev: 1, text });
  const long = `|cffff0000{spell:12345}|r {rt1} `.repeat(150).slice(0, 4000);
  await p.merge(ID, { '1-1': { rev: 5, overrides: {}, custom: [line(long)] } });
  assert.equal((await p.read(ID)).buckets['1-1'].custom[0].text.length, 4000);
  await assert.rejects(p.merge(ID, { '1-1': { rev: 6, overrides: {}, custom: [line('x'.repeat(4001))] } }), (e) => e.status === 400);
  assert.equal((await p.read(ID)).buckets['1-1'].rev, 5);
});

test('Lua empty-table quirks: overrides [] -> {}, custom {} -> []', async () => {
  const { p } = make();
  await p.merge(ID, { '1-1': { rev: 5, overrides: [], custom: {} } });
  assert.deepEqual((await p.read(ID)).buckets['1-1'], { rev: 5, overrides: {}, custom: [] });
  await p.merge(ID, []);
});

test('over the cap: 413 with the message, nothing written, earlier data intact', async () => {
  const { p } = make({ maxBytes: 2000 });
  await p.merge(ID, { '1-1': bucket(1000) });
  const before = await p.read(ID);
  const big = { id: 'p', kind: 'line', source: 'paste', at: 1, baseRev: 1 };
  const custom = Array.from({ length: 10 }, (_, i) => ({ ...big, id: `p${i}`, text: 'x'.repeat(400) }));
  await assert.rejects(
    p.merge(ID, { '1-1': { rev: 2000, overrides: {}, custom } }),
    (e) => e instanceof PersonalError && e.status === 413 && e.message === OVER_CAP_MESSAGE,
  );
  assert.deepEqual(await p.read(ID), before);
});

test('concurrent PUTs both land', async () => {
  const { p } = make();
  await Promise.all(Array.from({ length: 12 }, (_, i) => p.merge(ID, { [`${i + 1}-1`]: bucket(1000 + i) })));
  assert.equal(Object.keys((await p.read(ID)).buckets).length, 12);
});

test('file names: digits only, anything else rejected; users are separate files', async () => {
  const { p, storage } = make();
  for (const bad of ['', '../x', '12a', null, undefined, '1/2']) {
    await assert.rejects(p.merge(bad, {}), (e) => e instanceof PersonalError && e.status === 403);
    await assert.rejects(p.read(bad), (e) => e instanceof PersonalError);
  }
  await p.merge(ID, { '1-1': bucket(1) });
  await p.merge('60000000002', { '2-2': bucket(1) });
  assert.deepEqual(fs.readdirSync(path.join(storage, 'personal')).sort(), [`${ID}.json`, '60000000002.json']);
  assert.deepEqual(Object.keys((await p.read(ID)).buckets), ['1-1']);
});
