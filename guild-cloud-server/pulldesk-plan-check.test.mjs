// The Dashboard plan check reads that week's cooldown plan (plans.mjs) in place
// of the boss note, and rechecks recent pulls when the plan changes.
// Real Mythic log from tests/logs; times are relative to now.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { createPullDesk } from './pulldesk.mjs';
import { createCollab } from './collab.mjs';
import { registerPlanType, createPlanLookup, planAssignments, planDocId, weekOf, PLAN_TYPE } from './plans.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const lines = fs.readFileSync(path.join(here, '../tests/logs/retail/beloren_boss_hp.txt'), 'utf8').split('\n');
const start = lines.findIndex((l) => l.includes('  ENCOUNTER_START,'));
const end = lines.findIndex((l) => l.includes('  ENCOUNTER_END,'));
const slice = `${lines.slice(start, end + 1).join('\n')}\n`;
const encounterId = 3182;
const HOUR = 3600000;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const pullBody = (startedAt, difficultyId = 16) => ({
  encounterId,
  encounterName: "Belo'ren, Child of Al'ar",
  difficultyId,
  startedAt,
  duration: 172,
  result: false,
  bossPercent: 61,
});

const set = (p, value) => ({ op: 'set', path: p, value });
const row = (name, extra = {}) => ({ name, realm: '', class: '', spec: '', order: 1, inactive: false, ...extra });

const setup = async ({ debounce = 40, withPlans = true } = {}) => {
  const storage = await fsp.mkdtemp(path.join(os.tmpdir(), 'pd-plan-'));
  const collab = createCollab({ storage, can: async () => true, charactersOf: () => [], sweepMs: 3600000, log: () => {} });
  registerPlanType(collab);
  const desk = createPullDesk({
    storage,
    readBody: async (req) => req.body || {},
    json: (res, status, body) => Object.assign(res, { status, body }),
    fail: (res, status, error) => Object.assign(res, { status, body: { error } }),
    memberRoleNames: async () => ['officer'],
    journal: { configured: false, talents: async () => null, spells: async () => ({ spells: {} }) },
    botToken: '',
    env: {},
    wcl: { configured: false },
    plans: withPlans ? createPlanLookup(collab) : undefined,
    planDebounceMs: debounce,
  });
  await desk.ready();
  const call = async (method, rest, body) => {
    const req = body instanceof Buffer ? Object.assign(Readable.from([body]), { method }) : { method, body };
    Object.assign(req, { cloudUserId: '1', cloudUserName: 'Raider1' });
    const res = {
      writeHead(status) {
        this.status = status;
      },
      end(data) {
        this.raw = data;
      },
    };
    await desk.handle(req, res, rest, new URL('http://x/'));
    return res;
  };
  const planPost = (id, ops) =>
    collab.handle(
      { method: 'POST', url: '/x', body: { opId: `op-${Math.random()}`, ops } },
      {},
      [PLAN_TYPE, id, 'ops'],
      { readBody: async (req) => req.body, json: (r, s, b) => Object.assign(r, { status: s, body: b }), fail: () => {}, person: { discordId: 'off', userName: 'Off', owner: true } },
    );
  const send = async (startedAt, difficultyId = 16) => {
    const claim = await call('POST', ['backfill'], pullBody(startedAt, difficultyId));
    const id = claim.body.pullId;
    const put = await call('PUT', ['pulls', id, 'log'], zlib.gzipSync(slice));
    assert.equal(put.body?.status, 'ready', JSON.stringify(put.body));
    return id;
  };
  const report = async (id) => JSON.parse(await fsp.readFile(path.join(storage, 'pulldesk', 'reports', `${id}.json`), 'utf8'));
  const close = async () => {
    await desk.idle();
    await desk.close();
    await collab.close();
    await fsp.rm(storage, { recursive: true, force: true });
  };
  return { desk, collab, call, planPost, send, report, close, storage };
};

const row1 = 'rrubis001';
const row2 = 'rzinic001';
const row3 = 'rlivs0001';
const planOps = [
  set(['rows', row1], row('Rubiscomonk', { order: 1 })),
  set(['rows', row2], row('Zinic', { order: 2, inactive: true })),
  set(['rows', row3], row('livs', { order: 3 })),
  set(['cds', 'crubis001'], { row: row1, spellId: 388615, t: 38 }),
  set(['cds', 'czinic001'], { row: row2, spellId: 102342, t: 63 }), // inactive row: left out
  set(['cds', 'clivs0001'], { row: row3, spellId: 33206, t: 80, timer: 'pull', ph: 2, pt: 5 }), // timed from the pull: kept (case of the name is the roster's)
  set(['cds', 'clivs0002'], { row: row3, spellId: 740, t: 90, timer: 'phase', ph: 2, pt: 5 }), // phase 2 from its phase: skipped, counted
  set(['cds', 'clivs0003'], { row: row3, spellId: 741, t: 20, ph: 1, pt: 20 }), // phase 1: kept
];

test('planAssignments: rows that exist and are active; phase cooldowns in a later phase are counted, not checked', () => {
  const data = {
    rows: { a1: row('Evi'), a2: row('Bob', { inactive: true }) },
    cds: {
      c1: { row: 'a1', spellId: 5, t: 30 },
      c2: { row: 'a2', spellId: 6, t: 10 },
      c3: { row: 'gone', spellId: 7, t: 10 },
      c4: { row: 'a1', spellId: 8, t: 5, ph: 3, pt: 2 }, // no timer, has phases: from the phase
      c5: { row: 'a1', spellId: 9, t: 6, ph: 3, pt: 2, timer: 'pull' },
      c6: { row: 'a1', spellId: 10, t: 7, ph: 1, pt: 7, timer: 'phase' },
      c7: 'junk',
    },
  };
  assert.deepEqual(planAssignments(data), {
    used: true,
    assignments: [
      { name: 'Evi', spellId: 9, t: 6 },
      { name: 'Evi', spellId: 10, t: 7 },
      { name: 'Evi', spellId: 5, t: 30 },
    ].sort((a, b) => a.t - b.t),
    phaseSkipped: 1,
  });
  assert.equal(planAssignments({ rows: { a2: row('Bob', { inactive: true }) }, cds: { c2: { row: 'a2', spellId: 6, t: 10 } } }).used, false);
  assert.equal(planAssignments({ rows: { a1: row('Evi') }, cds: {} }).used, false);
  assert.equal(planAssignments(null).used, false);
  assert.equal(planAssignments({ rows: [], cds: [] }).used, false);
  // only phase cooldowns in a later phase: the plan counts as having cooldowns
  const late = planAssignments({ rows: { a1: row('Evi') }, cds: { c: { row: 'a1', spellId: 1, t: 1, ph: 2, pt: 1, timer: 'phase' } } });
  assert.deepEqual([late.used, late.assignments.length, late.phaseSkipped], [true, 0, 1]);
});

test('a pull is checked against that week\'s plan: source plan, assignments from the cooldowns', async () => {
  const s = await setup();
  try {
    const startedAt = Date.now() - HOUR;
    const planId = planDocId(encounterId, 16, weekOf(startedAt));
    assert.equal((await s.planPost(planId, planOps)).status, 200);
    const id = await s.send(startedAt);
    const { plan } = await s.report(id);
    assert.equal(plan.source, 'plan');
    assert.equal(plan.planId, planId);
    assert.equal(plan.planVersion, 1);
    assert.equal(plan.phaseSkipped, 1);
    assert.equal(plan.noteEncounterId, null);
    assert.deepEqual(plan.unmatched, 0);
    assert.deepEqual(plan.missingNames, []);
    const by = Object.fromEntries(plan.items.map((item) => [`${item.name}${item.spellId}`, item.status]));
    assert.equal(by.Rubiscomonk388615, 'ontime');
    assert.equal(by.Zinic102342, undefined, 'inactive row');
    assert.equal(by.Livs33206, 'missed'); // the roster's spelling of the name
    assert.equal(by.Livs740, undefined, 'phase 2 cooldown');
    assert.equal(plan.parsed, 3);
  } finally {
    await s.close();
  }
});

test('no plan, an empty plan, a plan of inactive raiders, or another week: the boss note as before', async () => {
  const s = await setup();
  try {
    const note = ['{time:0:38}Rubiscomonk {spell:388615}', 'time:63;tag:Zinic;spellid:102342;'].join('\n');
    assert.equal((await s.call('PUT', ['bosses', String(encounterId), 'note'], { note })).status, 200);
    const startedAt = Date.now() - HOUR;
    const planId = planDocId(encounterId, 16, weekOf(startedAt));

    let id = await s.send(startedAt);
    let { plan } = await s.report(id);
    assert.equal(plan.source, 'note');
    assert.equal(plan.planId, undefined);
    assert.equal(plan.parsed, 2);

    // an empty plan, then one whose only raider is inactive
    await s.planPost(planId, [set(['rows', row1], row('Rubiscomonk', { inactive: true }))]);
    await s.planPost(planId, [set(['cds', 'crubis001'], { row: row1, spellId: 388615, t: 38 })]);
    id = await s.send(startedAt + 600000);
    ({ plan } = await s.report(id));
    assert.equal(plan.source, 'note');
    assert.equal(plan.parsed, 2);

    // a plan for another week's reset does not count
    const other = planDocId(encounterId, 16, weekOf(startedAt - 8 * 24 * HOUR));
    await s.planPost(other, planOps);
    id = await s.send(startedAt + 1200000);
    ({ plan } = await s.report(id));
    assert.equal(plan.source, 'note');
    // ... nor another difficulty's
    await s.planPost(planDocId(encounterId, 15, weekOf(startedAt)), planOps);
    id = await s.send(startedAt + 1800000);
    ({ plan } = await s.report(id));
    assert.equal(plan.source, 'note');
  } finally {
    await s.close();
  }
});

test('flex Mythic (233) uses the Mythic plan; without a plans hook the note is used', async () => {
  const s = await setup();
  try {
    const startedAt = Date.now() - HOUR;
    await s.planPost(planDocId(encounterId, 16, weekOf(startedAt)), planOps);
    const id = await s.send(startedAt, 233);
    assert.equal((await s.report(id)).plan.source, 'plan');
  } finally {
    await s.close();
  }
  const bare = await setup({ withPlans: false });
  try {
    const id = await bare.send(Date.now() - HOUR);
    assert.equal((await bare.report(id)).plan.source, 'note');
  } finally {
    await bare.close();
  }
});

test('a plan change rechecks that week\'s recent pulls once, 30 s (here 40 ms) after the last change', async () => {
  const s = await setup();
  try {
    const startedAt = Date.now() - HOUR;
    const planId = planDocId(encounterId, 16, weekOf(startedAt));
    const id = await s.send(startedAt);
    assert.equal((await s.report(id)).plan.source, 'note');

    // a pull from an older week is not rechecked
    const oldWeek = await s.send(Date.now() - 9 * 24 * HOUR);
    const before = (await s.report(oldWeek)).plan;

    // three quick edits are one recheck
    const seen = [];
    const off = s.collab.onCommit((c) => seen.push(c.version));
    await s.planPost(planId, planOps.slice(0, 4));
    await s.planPost(planId, [set(['cds', 'crubis001', 'note'], 'x')]);
    await s.planPost(planId, [set(['cds', 'crubis001', 'note'], 'y')]);
    off();
    assert.deepEqual(seen, [1, 2, 3]);
    assert.equal((await s.report(id)).plan.source, 'note', 'not rechecked yet: debounced');
    await sleep(300);
    await s.desk.idle();
    const after = (await s.report(id)).plan;
    assert.equal(after.source, 'plan');
    assert.equal(after.planVersion, 3);
    assert.deepEqual((await s.report(oldWeek)).plan, before);

    // an edit that cannot change the check (a cooldown note) is not rechecked
    await s.planPost(planId, [set(['cds', 'crubis001', 'note'], 'z')]);
    await s.planPost(planId, [set(['abilities', '1234'], { kind: 'soak' })]);
    await sleep(300);
    await s.desk.idle();
    assert.equal((await s.report(id)).plan.planVersion, 3);

    // one that can (a new time) rechecks, with the new version
    await s.planPost(planId, [set(['cds', 'crubis001', 't'], 39)]);
    await sleep(300);
    await s.desk.idle();
    assert.equal((await s.report(id)).plan.planVersion, 6);

    // removing every cooldown goes back to the note
    await s.planPost(planId, [{ op: 'del', path: ['cds', 'crubis001'] }]);
    await sleep(300);
    await s.desk.idle();
    assert.equal((await s.report(id)).plan.source, 'note');
  } finally {
    await s.close();
  }
});

test('a plan change rechecks the whole week, not only the last 24 hours; names on the plan but not in the pull are listed', async () => {
  const s = await setup();
  try {
    const startedAt = Date.now() - 30 * HOUR;
    const planId = planDocId(encounterId, 16, weekOf(startedAt));
    const id = await s.send(startedAt);
    assert.equal((await s.report(id)).plan.source, 'note');
    await s.planPost(planId, [...planOps, set(['rows', 'rbench001'], row('Benchwarmer', { order: 4 })), set(['cds', 'cbench001'], { row: 'rbench001', spellId: 740, t: 10 })]);
    await sleep(300);
    await s.desk.idle();
    const { plan } = await s.report(id);
    assert.equal(plan.source, 'plan');
    assert.deepEqual(plan.missingNames, ['Benchwarmer']);
    assert.equal(plan.items.some((i) => i.name === 'Benchwarmer'), false);
  } finally {
    await s.close();
  }
});

test('rosterOf: the names, specs and roles in a pull\'s report, or null without a report', async () => {
  const s = await setup();
  try {
    const id = await s.send(Date.now() - HOUR);
    const roster = await s.desk.rosterOf(id);
    assert.equal(roster.length, 20);
    assert.ok(roster.some((p) => p.name === 'Rubiscomonk' && p.specId > 0 && typeof p.role === 'string'));
    assert.deepEqual(Object.keys(roster[0]).sort(), ['name', 'role', 'specId']);
    assert.equal(await s.desk.rosterOf('nope'), null);
  } finally {
    await s.close();
  }
});
