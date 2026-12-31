import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCollab } from './collab.mjs';
import { AURA_TYPE, LIMITS, auraBundle, createAuraRules, isAuraDocId, registerAuraType, validateAuraOp } from './aura-rules.mjs';

// Synthetic fixtures only: no real raiders, logs or reports.
const CONTRACT = JSON.parse(fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), '../tools/addon/aura-rules-contract.json'), 'utf8'));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rf-auras-'));
const set = (p, value) => ({ op: 'set', path: p, value });
const del = (p) => ({ op: 'del', path: p });

const caps = { officer: ['planView', 'planEditAll'], raider: ['planView', 'planEditOwn'], guest: [] };
const who = (name) => ({ discordId: `id-${name}`, userName: name, owner: false });
const json = (res, status, body) => {
  res.status = status;
  res.body = body;
};
const fail = (res, status, error) => json(res, status, { error });
const readBody = async (req) => req.body ?? {};

let opCounter = 0;
const setup = ({ log = () => {} } = {}) => {
  const storage = tmp();
  const collab = createCollab({ storage, can: async (person, key) => caps[person.userName].includes(key), sweepMs: 3600000, log });
  registerAuraType(collab);
  const call = async (user, method, rest, body) => {
    const res = {};
    await collab.handle({ method, url: '/x', body }, res, rest, { readBody, json, fail, person: who(user) });
    return res;
  };
  const post = (user, id, ops) => {
    opCounter += 1;
    return call(user, 'POST', [AURA_TYPE, id, 'ops'], { opId: `aura-op-${opCounter}`, ops });
  };
  const get = (user, id) => call(user, 'GET', [AURA_TYPE, id]);
  return { collab, post, get, storage };
};

const RULE = CONTRACT.valid[0].rule;

test('the limits and lists are the contract file’s', () => {
  const { rulesPerDoc, name, sound, who: groups, every } = CONTRACT.limits;
  assert.deepEqual(LIMITS, { rules: rulesPerDoc, name, sound, who: groups, every: every[1] });
  for (const id of CONTRACT.docIds.valid) assert.equal(isAuraDocId(id), true, id);
  for (const id of CONTRACT.docIds.invalid) assert.equal(isAuraDocId(id), false, id);
});

test('validate: every rule and rule id in the contract file', () => {
  for (const { why, rule } of CONTRACT.valid) assert.equal(validateAuraOp(set(['rules', 'uabc1234'], rule)), true, why);
  for (const { why, rule } of CONTRACT.invalid) {
    assert.equal(typeof validateAuraOp(set(['rules', 'uabc1234'], rule)), 'string', why);
  }
  for (const id of CONTRACT.ruleIds.valid) assert.equal(validateAuraOp(set(['rules', id], RULE)), true, id);
  for (const id of CONTRACT.ruleIds.invalid) assert.equal(typeof validateAuraOp(set(['rules', id], RULE)), 'string', id);
});

test('validate: one field at a time, no inc, only optional fields come off', () => {
  const at = (field) => ['rules', 'uabc1234', field];
  assert.equal(validateAuraOp(set(at('sound'), 'Clear')), true);
  assert.equal(validateAuraOp(set(at('every'), 6)), 'Seconds between plays must be 0 to 5');
  for (const field of CONTRACT.optional) assert.equal(validateAuraOp(del(at(field))), true, field);
  assert.equal(validateAuraOp(del(at('spellId'))), "That can't be removed on its own");
  assert.equal(validateAuraOp(del(['rules', 'uabc1234'])), true);
  for (const op of [
    { op: 'inc', path: at('every'), by: 1 },
    { op: 'inc', path: ['rules', 'uabc1234'], by: 1 },
    set(['rules'], {}),
    set(['other', 'uabc1234'], RULE),
    set(at('volume'), 1),
    set([...at('who'), '0'], 'tank'),
  ]) {
    assert.equal(validateAuraOp(op), "That isn't part of an aura sound rule", JSON.stringify(op));
  }
});

test('officers edit; a raider may look and not change; no planView, no look', async () => {
  const { collab, post, get } = setup();
  assert.equal((await post('officer', '3009', [set(['rules', 'uabc1234'], RULE)])).status, 200);
  for (const op of [set(['rules', 'uabc1234', 'off'], true), del(['rules', 'uabc1234']), set(['rules', 'udef1234'], RULE)]) {
    const res = await post('raider', '3009', [op]);
    assert.equal(res.status, 403);
    assert.equal(res.body.error, 'Only officers can change aura sounds');
  }
  assert.deepEqual((await get('raider', '3009')).body.data, { rules: { uabc1234: RULE } });
  assert.equal((await get('guest', '3009')).status, 403);
  assert.equal((await get('officer', '3009-16')).status, 403);
  assert.equal((await post('officer', 'sometimes', [set(['rules', 'uabc1234'], RULE)])).status, 403);
  await collab.close();
});

test('a batch with one bad op changes nothing; a field needs its rule', async () => {
  const { collab, post, get } = setup();
  const bad = await post('officer', 'always', [set(['rules', 'uabc1234'], RULE), set(['rules', 'udef1234'], { ...RULE, on: 'x' })]);
  assert.equal(bad.status, 400);
  assert.equal(bad.body.error, 'A sound plays on gain, stack or fade');
  const half = await post('officer', 'always', [set(['rules', 'uabc1234', 'sound'], 'Clear')]);
  assert.equal(half.status, 403);
  assert.equal(half.body.error, "That sound rule isn't there any more");
  assert.deepEqual((await get('officer', 'always')).body.data, { rules: {} });
  await collab.close();
});

test('at most 60 rules in a doc; a full one can still be changed', async () => {
  const { collab, post } = setup();
  const id = (i) => `u${String(i).padStart(6, '0')}`;
  const full = Array.from({ length: LIMITS.rules }, (_, i) => set(['rules', id(i)], RULE));
  assert.equal((await post('officer', '3009', full)).status, 200);
  const more = await post('officer', '3009', [set(['rules', id(99)], RULE)]);
  assert.equal(more.status, 403);
  assert.equal(more.body.error, 'A boss can have at most 60 sound rules');
  assert.equal((await post('officer', '3009', [set(['rules', id(0)], RULE)])).status, 200);
  assert.equal((await post('officer', '3009', [del(['rules', id(0)]), set(['rules', id(99)], RULE)])).status, 200);
  await collab.close();
});

test('auraBundle: the contract’s documents give its auraRules, in any order', () => {
  const docs = Object.entries(CONTRACT.sample.docs);
  const got = auraBundle(docs);
  assert.deepEqual(got, CONTRACT.sample.auraRules);
  const reversed = docs.reverse().map(([id, data]) => [
    id,
    { rules: Object.fromEntries(Object.entries(data.rules).reverse().map(([k, rule]) => [k, Object.fromEntries(Object.entries(rule).reverse())])) },
  ]);
  assert.equal(JSON.stringify(auraBundle(reversed)), JSON.stringify(got));
});

test('list: always first, then bosses, with how many rules each has', async () => {
  const { collab, post } = setup();
  const aura = createAuraRules({ collab });
  const list = async (rest = [], method = 'GET') => {
    const res = {};
    await aura.handle({ method }, res, rest, { json, fail });
    return res;
  };
  assert.deepEqual((await list()).body, { docs: [] });
  await post('officer', '3010', [set(['rules', 'uabc1234'], { ...RULE, off: true })]);
  await post('officer', '999', [set(['rules', 'uabc1234'], RULE), set(['rules', 'udef1234'], RULE)]);
  await post('officer', 'always', [set(['rules', 'uabc1234'], RULE)]);
  const { status, body } = await list();
  assert.equal(status, 200);
  assert.deepEqual(body.docs.map((d) => [d.id, d.rules]), [['always', 1], ['999', 2], ['3010', 1]]);
  assert.ok(body.docs.every((d) => Number.isFinite(d.updatedAt)));
  assert.equal((await list(['3010'])).status, 404);
  assert.equal((await list([], 'POST')).status, 404);
  await collab.close();
});

test('a sound of "None" is refused, whole or as one field', () => {
  for (const sound of ['None', 'none', 'NONE', ' None ', '  ']) {
    for (const op of [set(['rules', 'uabc1234'], { ...RULE, sound }), set(['rules', 'uabc1234', 'sound'], sound)]) {
      assert.equal(validateAuraOp(op), 'Pick a sound: a rule can\'t play "None"');
    }
  }
  assert.equal(validateAuraOp(set(['rules', 'uabc1234', 'sound'], 'None of it')), true);
});

test('list: a doc that cannot be read is listed as broken and logged once', async () => {
  const lines = [];
  const { collab, post, storage } = setup({ log: (...args) => lines.push(args.join(' ')) });
  await post('officer', 'always', [set(['rules', 'uabc1234'], RULE)]);
  fs.mkdirSync(path.join(storage, 'docs', 'auras'), { recursive: true });
  fs.writeFileSync(path.join(storage, 'docs', 'auras', '3009.json'), JSON.stringify({ version: 'x' }));
  const res = {};
  await createAuraRules({ collab }).handle({ method: 'GET' }, res, [], { json, fail });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.docs.map((d) => [d.id, d.rules, d.broken]), [['always', 1, undefined], ['3009', undefined, true]]);
  assert.deepEqual(lines.filter((l) => l.includes('3009')).length, 1, lines.join('\n'));
  await collab.close();
});
