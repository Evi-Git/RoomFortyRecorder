import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCollab } from './collab.mjs';
import {
  AURA_TYPE,
  DISPELS,
  LIMITS,
  PICTURES,
  PICTURE_LIMITS,
  auraBundle,
  createAuraRules,
  isAuraDocId,
  registerAuraType,
  validateAuraOp,
} from './aura-rules.mjs';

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
  assert.equal(half.body.error, "That rule isn't there any more");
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
  assert.equal(more.body.error, 'A boss can have at most 60 rules');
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
  assert.deepEqual((await list()).body, { docs: [], pictures: true });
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

// ---- Pictures ---------------------------------------------------------------------

const PICS = CONTRACT.pictures;
const sectionFor = (rule) => (Object.hasOwn(rule, 'sound') ? 'rules' : 'pictures');
const ICON = { spellId: 900101, name: 'Synthetic Brand', on: 'gain', unit: 'me', show: { as: 'icon' }, look: { maxDur: 8 } };

test('pictures: the lists and limits are the contract file’s', () => {
  assert.deepEqual(PICTURES, PICS.as);
  assert.deepEqual(DISPELS, PICS.dispel);
  assert.deepEqual(PICTURE_LIMITS, PICS.limits);
});

test('pictures: every rule in the contract file, where it belongs', () => {
  for (const { why, rule } of PICS.valid) {
    const section = sectionFor(rule);
    assert.equal(validateAuraOp(set([section, 'uabc1234'], rule)), true, why);
    // The other way round an old Toolkit would show a rule it can't draw.
    assert.equal(typeof validateAuraOp(set([section === 'rules' ? 'pictures' : 'rules', 'uabc1234'], rule)), 'string', why);
  }
  for (const { why, rule } of PICS.invalid) {
    for (const section of ['rules', 'pictures']) {
      assert.equal(typeof validateAuraOp(set([section, 'uabc1234'], rule)), 'string', `${section}: ${why}`);
    }
  }
  for (const dispel of PICS.dispel) assert.equal(validateAuraOp(set(['pictures', 'uabc1234', 'look'], { dispel })), true, dispel);
});

test('pictures: a field at a time; what does not fit together is refused', async () => {
  const { collab, post, get } = setup();
  const id = 'uabc1234';
  const both = { ...RULE, show: ICON.show, look: ICON.look };
  await post('officer', '3009', [set(['rules', id], both), set(['pictures', 'udef1234'], ICON)]);
  const refused = async (op, error) => {
    const res = await post('officer', '3009', [op]);
    assert.ok(res.status === 400 || res.status === 403, JSON.stringify(op));
    assert.equal(res.body.error, error);
  };
  // What a Toolkit without pictures can do to a rule that has one.
  await refused(set(['rules', id, 'unit'], 'boss'), "This rule has a picture, and that can't be on the boss. Update the Toolkit to take it off");
  await refused(set(['rules', id, 'unit'], 'raid'), "This rule has a picture that can't be on anyone in the raid. Update the Toolkit to change it");
  await refused(set(['rules', id, 'show'], { as: 'glow' }), 'This rule has a glow, which is only for anyone in the raid. Update the Toolkit to change it');
  await refused(del(['rules', id, 'look']), 'Say what the picture goes by: a length, a dispel type or boss debuffs');
  for (const field of ['show', 'look']) await refused(del(['pictures', 'udef1234', field]), "That can't be removed on its own");
  await refused(set(['pictures', 'udef1234', 'sound'], 'Clear'), "That isn't part of an aura sound rule");
  await refused(set(['pictures', id], ICON), 'That rule is there already');
  await refused(set(['rules', 'udef1234'], RULE), 'That rule is there already');
  assert.deepEqual((await get('officer', '3009')).body.data, { rules: { [id]: both }, pictures: { udef1234: ICON } });

  const edits = [
    set(['rules', id, 'unit'], 'cotank'),
    set(['rules', id, 'sound'], 'Clear'),
    del(['rules', id, 'show']),
    del(['rules', id, 'look']),
    set(['rules', id, 'look'], { boss: true }),
    set(['rules', id, 'show'], { as: 'text', text: 'Out' }),
    set(['pictures', 'udef1234', 'look'], { dispel: 'Magic' }),
  ];
  for (const op of edits) assert.equal((await post('officer', '3009', [op])).status, 200, JSON.stringify(op));
  assert.equal((await post('raider', '3009', [set(['pictures', 'udef1234', 'off'], true)])).status, 403);
  await collab.close();
});

test('pictures: a sound comes off and back on in one batch, the rule keeps its id', async () => {
  const { collab, post, get } = setup();
  const both = { ...RULE, show: ICON.show, look: ICON.look };
  const { sound, ...alone } = both;
  await post('officer', '3009', [set(['rules', 'uabc1234'], both)]);
  assert.equal((await post('officer', '3009', [del(['rules', 'uabc1234']), set(['pictures', 'uabc1234'], alone)])).status, 200);
  assert.deepEqual((await get('officer', '3009')).body.data, { rules: {}, pictures: { uabc1234: alone } });
  assert.equal((await post('officer', '3009', [del(['pictures', 'uabc1234']), set(['rules', 'uabc1234'], { ...alone, sound })])).status, 200);
  assert.deepEqual((await get('officer', '3009')).body.data, { rules: { uabc1234: both }, pictures: {} });
  await collab.close();
});

test('pictures: they count towards the 60 rules of a doc', async () => {
  const { collab, post } = setup();
  const id = (i) => `u${String(i).padStart(6, '0')}`;
  const full = Array.from({ length: LIMITS.rules }, (_, i) => (i % 2 ? set(['pictures', id(i)], ICON) : set(['rules', id(i)], RULE)));
  assert.equal((await post('officer', '3009', full)).status, 200);
  for (const op of [set(['pictures', id(99)], ICON), set(['rules', id(99)], RULE)]) {
    assert.equal((await post('officer', '3009', [op])).body.error, 'A boss can have at most 60 rules');
  }
  await collab.close();
});

test('pictures: auraBundle gives the contract’s auraRules, in any order', () => {
  const docs = Object.entries(PICS.sample.docs);
  const got = auraBundle(docs);
  assert.equal(JSON.stringify(got), JSON.stringify(PICS.sample.auraRules));
  const turned = (v) => (v !== null && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).reverse().map(([k, x]) => [k, turned(x)])) : v);
  assert.equal(JSON.stringify(auraBundle(docs.reverse().map(([id, data]) => [id, turned(data)]))), JSON.stringify(got));
});

test('pictures: one that an older server let go wrong is not sent, and can be put right', async () => {
  const { collab, post, get, storage } = setup();
  const wrong = { ...RULE, unit: 'raid', show: ICON.show, look: ICON.look };
  fs.mkdirSync(path.join(storage, 'docs', 'auras'), { recursive: true });
  fs.writeFileSync(path.join(storage, 'docs', 'auras', '3009.json'), JSON.stringify({ version: 1, data: { rules: { uabc1234: wrong } } }));
  assert.deepEqual(auraBundle([['3009', { rules: { uabc1234: wrong } }]]), { 3009: [{ id: 'uabc1234', ...RULE, unit: 'raid' }] });
  // Without a sound nothing is left of it.
  assert.deepEqual(auraBundle([['3009', { rules: {}, pictures: { uabc1234: { ...ICON, look: 'damaged' }, udef1234: ICON } }]]), { 3009: [{ id: 'udef1234', ...ICON }] });
  const at = (field) => ['rules', 'uabc1234', field];
  // An older Toolkit can still change the sound; the picture is changed by a newer one.
  for (const op of [set(at('sound'), 'Clear'), set(at('show'), { as: 'glow' })]) {
    assert.equal((await post('officer', '3009', [op])).status, 200, JSON.stringify(op));
  }
  assert.equal((await post('officer', '3009', [set(at('unit'), 'me')])).status, 403);
  assert.deepEqual((await get('officer', '3009')).body.data.rules.uabc1234, { ...wrong, sound: 'Clear', show: { as: 'glow' } });
  await collab.close();
});

test('pictures: the same id in both sections: the one with the sound wins', () => {
  const pictures = { uabc1234: { ...ICON, name: 'Only a picture' }, udef1234: ICON };
  assert.deepEqual(auraBundle([['3009', { rules: { uabc1234: RULE }, pictures }]]), {
    3009: [{ id: 'uabc1234', ...RULE }, { id: 'udef1234', ...ICON }],
  });
  // Also when it is switched off: the picture doesn't come back in its place.
  assert.deepEqual(auraBundle([['3009', { rules: { uabc1234: { ...RULE, off: true } }, pictures }]]), { 3009: [{ id: 'udef1234', ...ICON }] });
});

test('pictures: what servers and Toolkits up to 1.9.202 read always has a sound', () => {
  for (const { rules } of Object.values(PICS.sample.docs)) {
    for (const rule of Object.values(rules)) assert.equal(typeof rule.sound, 'string');
  }
  assert.equal(validateAuraOp(del(['rules', 'uabc1234', 'sound'])), "That can't be removed on its own");
});

test('list: rules without a sound are counted on their own', async () => {
  const { collab, post } = setup();
  await post('officer', '3009', [set(['rules', 'uabc1234'], RULE), set(['pictures', 'udef1234'], ICON), set(['pictures', 'ughi1234'], ICON)]);
  const res = {};
  await createAuraRules({ collab }).handle({ method: 'GET' }, res, [], { json, fail });
  assert.deepEqual(res.body.docs.map((d) => [d.id, d.rules, d.pictures]), [['3009', 1, 2]]);
  await collab.close();
});
