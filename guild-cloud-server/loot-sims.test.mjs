import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCollab } from './collab.mjs';
import { registerRosterTypes } from './roster.mjs';
import { createLoot, registerLootTypes } from './loot.mjs';
import { detectReportSource, parseQeLiveReport, specIdFromName } from './loot-sims.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES = path.join(HERE, 'tests', 'loot');
const RAIDBOTS_RAW = fs.readFileSync(path.join(FIXTURES, 'raidbots-droptimizer.json'), 'utf8');
const QELIVE_RAW = fs.readFileSync(path.join(FIXTURES, 'qelive-upgradereport.json'), 'utf8');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rf-loot-sims-'));
const set = (p, value) => ({ op: 'set', path: p, value });

const ids = {
  officer: '20000000001',
  alice: '20000000002',
  bob: '20000000003',
  outsider: '20000000004',
  denied: '20000000009',
};
const caps = {
  officer: ['rosterView', 'rosterEdit', 'lootView', 'lootEdit'],
  alice: ['rosterView', 'lootView'],
  bob: ['rosterView', 'lootView'],
  outsider: ['rosterView', 'lootView'],
  denied: ['rosterView'],
};
const who = (name) => ({ discordId: ids[name], userName: name, owner: false });
const can = async (person, key) => (caps[person.userName] ?? []).includes(key);
const canUser = async (discordId, key) => {
  const name = Object.entries(ids).find(([, v]) => v === discordId)?.[0];
  return (caps[name] ?? []).includes(key);
};

const json = (res, status, body) => {
  res.status = status;
  res.body = body;
};
const readBody = async (req) => req.body ?? {};

const makeResponse = (text, { status = 200, headers = {}, stream = false } = {}) => {
  const hdrs = new Map(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v)]));
  const res = {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (k) => hdrs.get(k.toLowerCase()) ?? null },
    text: async () => text,
  };
  if (stream) {
    const buf = Buffer.from(text, 'utf8');
    res.body = new ReadableStream({
      start(controller) {
        const half = Math.ceil(buf.length / 2);
        if (half > 0) controller.enqueue(buf.subarray(0, half));
        if (buf.length > half) controller.enqueue(buf.subarray(half));
        controller.close();
      },
    });
  }
  return res;
};

let opCounter = 0;
const seedCollab = async () => {
  const collab = createCollab({ storage: tmp(), can, charactersOf: () => [], sweepMs: 3600000, log: () => {} });
  registerRosterTypes(collab);
  registerLootTypes(collab);
  const postDoc = async (type, id, ops) => {
    const res = {};
    opCounter += 1;
    await collab.handle({ method: 'POST', url: '/x', body: { opId: `sim-op-${opCounter}`, ops } }, res, [type, id, 'ops'], {
      readBody,
      json,
      fail: (r, status, error) => json(r, status, { error }),
      person: who('officer'),
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
  };
  await postDoc('roster', 'team', [
    set(['players', 'palice01'], { name: 'Alice', role: 'tank', discordId: ids.alice, note: '', order: 1 }),
    set(['players', 'pbob0001'], { name: 'Bob', role: 'healer', discordId: ids.bob, note: '', order: 2 }),
    set(['chars', 'halice01'], { player: 'palice01', name: 'Aegispal', realm: 'Area 52', class: 'PALADIN', spec: 66, status: 'main' }),
    set(['chars', 'hbob0001'], { player: 'pbob0001', name: 'Lumenpriest', realm: 'Area 52', class: 'PRIEST', spec: 257, status: 'main' }),
  ]);
  await postDoc('loot', 'settings', [
    set(['seasons', 'smid2'], { label: 'Season 2', startAt: 1700000000000, raids: [1320] }),
  ]);
  return collab;
};

const makeLootJournal = () => ({
  season: {
    zone: async () => ({
      encounters: [
        { id: 6001, name: 'First Warden' },
        { id: 6002, name: 'Second Sentinel' },
      ],
    }),
  },
  // Officer override for 6001 -> 5001; 6002 relies on name match.
  journalIdOf: (combatId) => (combatId === 6001 ? 5001 : null),
  journal: {
    instance: async (id) =>
      id === 1320
        ? {
            id: 1320,
            name: 'Synthetic Vault',
            encounters: [
              { id: 5001, name: 'First Warden' },
              { id: 5002, name: 'Second Sentinel' },
            ],
          }
        : null,
    encounterLoot: async (journalId) => {
      if (journalId === 5001) {
        return {
          instance: { id: 1320 },
          items: [
            { id: 900001, name: 'Synthetic Idol' },
            { id: 900010, name: 'Warden Cowl' },
          ],
        };
      }
      if (journalId === 5002) {
        return {
          instance: { id: 1320 },
          items: [{ id: 900002, name: 'Synthetic Breastplate' }],
        };
      }
      return null;
    },
    items: async (itemIds) => {
      const catalog = {
        900001: { name: 'Synthetic Idol', quality: 'EPIC', slot: 'TRINKET', icon: 'inv_trinket', itemClass: 4, subclass: 0, mainStats: [] },
        900002: { name: 'Synthetic Breastplate', quality: 'EPIC', slot: 'CHEST', icon: 'inv_chest', itemClass: 4, subclass: 4, mainStats: ['str'] },
        900010: { name: 'Warden Cowl', quality: 'EPIC', slot: 'HEAD', icon: 'inv_helm', itemClass: 4, subclass: 1, mainStats: ['int'] },
        900020: { name: 'Dungeon Signet', quality: 'EPIC', slot: 'FINGER', icon: 'inv_ring', itemClass: 4, subclass: 0, mainStats: [] },
      };
      const items = {};
      for (const id of itemIds) if (catalog[id]) items[id] = catalog[id];
      return { items, pending: 0 };
    },
  },
});

const makeHarness = async ({ fetchImpl, now = () => 1791000000000, members = null, lootJournal = makeLootJournal(), extra = {} } = {}) => {
  const storage = tmp();
  const collab = await seedCollab();
  const auditEvents = [];
  const sent = [];
  const hub = {
    connections: () => [
      { discordId: ids.officer },
      { discordId: ids.alice },
      { discordId: ids.bob },
    ],
    sendTo: (discordId, event, data) => {
      sent.push({ discordId, event, data });
      return 1;
    },
  };
  const loot = createLoot({
    storage,
    collab,
    hub,
    audit: { append: (entry) => auditEvents.push(entry) },
    canUser,
    pullDesk: () => ({ lootJournal }),
    members,
    now,
    log: () => {},
    fetchImpl,
  });
  Object.assign(loot.context, extra);

  const call = async (user, method, rest, body = undefined) => {
    const res = {};
    const person = who(user);
    await loot.handle({ method, url: `/loot/${rest.join('/')}`, body }, res, rest, {
      readBody,
      json,
      fail: (r, status, error) => json(r, status, { error }),
      person,
      can: (k) => can(person, k),
    });
    return res;
  };

  return { loot, storage, auditEvents, sent, call };
};

// ---- Provider detection & strict ID validation -----------------------------------------

test('detectReportSource recognizes Raidbots and QE Live URLs and bare IDs and rejects unsafe inputs', () => {
  assert.deepEqual(detectReportSource('https://www.raidbots.com/simbot/report/SynthRbReport000001/?tab=gear#top'), {
    provider: 'raidbots',
    reportId: 'SynthRbReport000001',
    url: 'https://www.raidbots.com/reports/SynthRbReport000001/data.json',
  });
  assert.deepEqual(detectReportSource('raidbots.com/reports/SynthRbReport000001/index.html#section'), {
    provider: 'raidbots',
    reportId: 'SynthRbReport000001',
    url: 'https://www.raidbots.com/reports/SynthRbReport000001/data.json',
  });
  assert.deepEqual(detectReportSource('SynthRbReport000001'), {
    provider: 'raidbots',
    reportId: 'SynthRbReport000001',
    url: 'https://www.raidbots.com/reports/SynthRbReport000001/data.json',
  });

  assert.deepEqual(detectReportSource('https://questionablyepic.com/live/upgradereport/synthqerep01/?x=1#bot'), {
    provider: 'qelive',
    reportId: 'synthqerep01',
    url: 'https://questionablyepic.com/api/getUpgradeReport.php?reportID=synthqerep01',
  });
  assert.deepEqual(detectReportSource('https://www.questionablyepic.com/api/getUpgradeReport.php?reportID=synth_qe-12'), {
    provider: 'qelive',
    reportId: 'synth_qe-12',
    url: 'https://questionablyepic.com/api/getUpgradeReport.php?reportID=synth_qe-12',
  });
  assert.deepEqual(detectReportSource('synthqereport'), {
    provider: 'qelive',
    reportId: 'synthqereport',
    url: 'https://questionablyepic.com/api/getUpgradeReport.php?reportID=synthqereport',
  });

  // SSRF and malformed inputs must be rejected.
  for (const bad of [
    '',
    '   ',
    'http://127.0.0.1:8080/reports/SynthRbReport000001',
    'https://evil.example/simbot/report/SynthRbReport000001',
    'https://www.raidbots.com.evil.com/simbot/report/SynthRbReport000001',
    'https://www.raidbots.com/simbot/report/../../etc/passwd',
    'https://www.raidbots.com/simbot/report/short',
    'https://questionablyepic.com/live/upgradereport/bad$id!',
    'SynthRbReport000001 extra',
    'SynthRbReport\n000001',
    'file:///etc/passwd',
  ]) {
    assert.throws(() => detectReportSource(bad), `should reject: ${bad}`);
  }
});

test('specIdFromName covers every spec in src/main/constants.ts specializationById', () => {
  const src = fs.readFileSync(path.join(HERE, '..', 'src', 'main', 'constants.ts'), 'utf8');
  const start = src.indexOf('const specializationById');
  const end = src.indexOf('const wowInstallSearchPaths', start);
  assert.ok(start > 0 && end > start);
  const block = src.slice(start, end);
  let count = 0;
  for (const m of block.matchAll(/(\d+):\s*\{[^}]*?label:\s*'([^']+)'[^}]*?name:\s*'([^']+)'/gs)) {
    const id = Number(m[1]);
    const full = `${m[3]} ${m[2]}`;
    assert.equal(specIdFromName(full), id, `specIdFromName("${full}") should be ${id}`);
    count += 1;
  }
  assert.ok(count >= 40, `expected at least 40 specs, saw ${count}`);
});

// ---- Raidbots parsing & preview --------------------------------------------------------

test('Raidbots preview parses identity, charIlvl, best row collapse, worst meanError, catalyst, stage, track and boss mapping', async () => {
  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push({ url, redirect: opts.redirect });
    return makeResponse(RAIDBOTS_RAW, { stream: true });
  };
  const { call } = await makeHarness({ fetchImpl });

  const res = await call('alice', 'POST', ['sims', 'preview'], {
    text: 'https://www.raidbots.com/simbot/report/SynthRbReport000001/',
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://www.raidbots.com/reports/SynthRbReport000001/data.json');
  assert.equal(calls[0].redirect, 'error');

  assert.equal(res.body.provider, 'raidbots');
  assert.equal(res.body.reportId, 'SynthRbReport000001');
  assert.deepEqual(res.body.problems, []);
  assert.equal(res.body.candidates.length, 1);
  assert.equal(res.body.candidates[0].cid, 'halice01');
  assert.equal(res.body.candidates[0].match, true);

  assert.equal(res.body.records.length, 1);
  const rec = res.body.records[0];
  assert.equal(rec.key, 'raid-myth.66.st');
  assert.equal(rec.content, 'raid-myth');
  assert.equal(rec.specId, 66);
  assert.equal(rec.targets, 'st');
  assert.equal(rec.rawDifficulty, 'raid-voidforged-myth');
  assert.equal(rec.season, 'smid2');
  assert.equal(rec.simmedAt, 1790000000123);
  assert.equal(rec.metric, 'dps');
  assert.equal(rec.baseline, 100000);
  assert.equal(rec.fightStyle, 'Patchwerk');
  assert.equal(rec.fightLength, 300);
  assert.equal(rec.enemyCount, 1);
  assert.equal(rec.stage, 2);
  // 16 slots: 9x340 + 6x332 + 1x344 = 5396 / 16 = 337.25 -> 337.3
  assert.equal(rec.charIlvl, 337.3);

  // Duplicate item 900001 collapsed to highest gain (+1500, trinket1, swap_doubleonuse) with worst meanError (900).
  const item1 = rec.items['900001'];
  assert.equal(item1.journalEncounterId, 5001);
  assert.equal(item1.encounterId, 6001);
  assert.equal(item1.instanceId, 1320);
  assert.equal(item1.slot, 'trinket1');
  assert.equal(item1.swapTag, 'swap_doubleonuse');
  assert.equal(item1.ilvl, 341);
  assert.equal(item1.track, 'Voidforged (Myth)');
  assert.equal(item1.gain, 1500);
  assert.equal(item1.pct, 1.5);
  assert.equal(item1.meanError, 900);
  assert.equal(item1.catalyst, undefined);

  // Item 900002: raw row (+800) kept in gain; catalyst row (+2500) kept strictly in catalyst; boss matched by name (6002).
  const item2 = rec.items['900002'];
  assert.equal(item2.journalEncounterId, 5002);
  assert.equal(item2.encounterId, 6002);
  assert.equal(item2.gain, 800);
  assert.equal(item2.pct, 0.8);
  assert.deepEqual(item2.catalyst, { gain: 2500, pct: 2.5, source: '900002' });

  // Catalyst-only item 900003: gain stays 0, catalyst holds +1200.
  const item3 = rec.items['900003'];
  assert.equal(item3.gain, 0);
  assert.equal(item3.pct, 0);
  assert.deepEqual(item3.catalyst, { gain: 1200, pct: 1.2, source: '900003' });

  // Unmatched boss 5003 keeps encounterId: null and warns.
  const item4 = rec.items['900004'];
  assert.equal(item4.journalEncounterId, 5003);
  assert.equal(item4.encounterId, null);
  assert.ok(rec.warnings.some((w) => w.includes('Unmapped Herald') && w.includes('5003')));

  // Trash row (-97) gets null encounter ids.
  const item5 = rec.items['900005'];
  assert.equal(item5.journalEncounterId, null);
  assert.equal(item5.encounterId, null);

  // Unsupported raid-normal row skipped with warning.
  assert.equal(rec.items['900006'], undefined);
  assert.ok(rec.warnings.some((w) => w.includes('Skipped 1 unsupported')));
});

// ---- QE Live double-decoded parsing (raid + mplus) -------------------------------------

test('QE Live preview double-decodes JSON, keeps drop/max/vault with primary=max, splits raid+mplus, keeps unmapped raid items', async () => {
  const fetchImpl = async (url) => {
    assert.equal(url, 'https://questionablyepic.com/api/getUpgradeReport.php?reportID=synthqerep01');
    return makeResponse(QELIVE_RAW, { stream: true });
  };
  const { call } = await makeHarness({ fetchImpl });

  const res = await call('bob', 'POST', ['sims', 'preview'], {
    text: 'https://questionablyepic.com/live/upgradereport/synthqerep01',
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.provider, 'qelive');
  assert.equal(res.body.candidates[0].cid, 'hbob0001');
  assert.equal(res.body.candidates[0].match, true);
  assert.equal(res.body.records.length, 2);

  const raid = res.body.records.find((r) => r.content === 'raid-myth');
  const mplus = res.body.records.find((r) => r.content === 'mplus');
  assert.ok(raid && mplus);

  assert.equal(raid.key, 'raid-myth.257.st');
  assert.equal(raid.metric, 'hps');
  assert.equal(raid.targets, 'st');
  assert.equal(raid.rawDifficulty, 'qe-raid-3');
  assert.equal(raid.simmedAt, Date.parse('Tue, 13 Oct 2026 22:27:51 GMT'));
  // Baseline from largest positive percDiff (3000 / 0.00857 = 350058)
  assert.ok(raid.baseline >= 349000 && raid.baseline <= 351000, `baseline=${raid.baseline}`);
  // 10x334 + 6x330 = 5320 / 16 = 332.5
  assert.equal(raid.charIlvl, 332.5);

  // Mapped raid item 900010: primary = max (+2000), all 3 levels stored, boss from loot table.
  const mapped = raid.items['900010'];
  assert.equal(mapped.journalEncounterId, 5001);
  assert.equal(mapped.encounterId, 6001);
  assert.equal(mapped.instanceId, 1320);
  assert.equal(mapped.slot, 'head');
  assert.equal(mapped.gain, 2000);
  assert.equal(mapped.pct, 0.571);
  assert.deepEqual(mapped.levels, {
    drop: { ilvl: 321, gain: 0, pct: 0 },
    max: { ilvl: 334, gain: 2000, pct: 0.571 },
    vault: { ilvl: 334, gain: 2000, pct: 0.571 },
  });

  // Unmapped raid item 900011 (e.g. class tier piece): kept with journalEncounterId: null + warning.
  const unmapped = raid.items['900011'];
  assert.ok(unmapped);
  assert.equal(unmapped.journalEncounterId, null);
  assert.equal(unmapped.encounterId, null);
  assert.equal(unmapped.gain, 3000);
  assert.ok(raid.warnings.some((w) => w.includes('not in the loot table')));
  assert.ok(raid.warnings.some((w) => w.includes('Crafted/Delves')));

  // M+ record: item 900020 has primary = max (0) and vault (+1400), slot resolved via journal.items.
  assert.equal(mplus.key, 'mplus.257.st');
  assert.equal(mplus.rawDifficulty, 'qe-dungeon-7');
  const dung = mplus.items['900020'];
  assert.equal(dung.slot, 'finger');
  assert.equal(dung.gain, 0);
  assert.equal(dung.levels.max.ilvl, 321);
  assert.equal(dung.levels.vault.ilvl, 334);
  assert.equal(dung.levels.vault.gain, 1400);
  assert.equal(dung.levels.vault.pct, 0.4);
});

test('QE Live respects ufSettings Heroic (2) and never assumes difficulty when missing', async () => {
  const heroicPayload = JSON.stringify(
    JSON.stringify({
      id: 'qeheroic01',
      playername: 'Lumenpriest',
      realm: 'Area52',
      spec: 'Holy Priest',
      ufSettings: { raid: [2], dungeon: 0 },
      results: [
        { item: 900010, dropLoc: 'Raid', dropType: 'max', dropDifficulty: '', level: 321, rawDiff: 0, percDiff: 0 },
      ],
    }),
  );
  const unknownDiffPayload = JSON.stringify(
    JSON.stringify({
      id: 'qeunknown1',
      playername: 'Lumenpriest',
      realm: 'Area52',
      spec: 'Holy Priest',
      results: [
        { item: 900010, dropLoc: 'Raid', dropType: 'max', dropDifficulty: '', level: 321, rawDiff: 1000, percDiff: 0.3 },
      ],
    }),
  );

  const fetchImpl = async (url) => makeResponse(url.includes('qeheroic01') ? heroicPayload : unknownDiffPayload);
  const { call } = await makeHarness({ fetchImpl });

  const hRes = await call('bob', 'POST', ['sims', 'preview'], { text: 'qeheroic01' });
  assert.equal(hRes.status, 200);
  assert.equal(hRes.body.records.length, 1);
  assert.equal(hRes.body.records[0].content, 'raid-heroic');
  assert.equal(hRes.body.records[0].baseline, null); // no positive rows -> null

  const uRes = await call('bob', 'POST', ['sims', 'preview'], { text: 'qeunknown1' });
  assert.equal(uRes.status, 200);
  assert.equal(uRes.body.records.length, 0);
  assert.ok(uRes.body.problems.length > 0);
});

// ---- Ownership, members hint, import, privacy, delete, audit, notify, flush ------------

test('preview tells caller to add character to their Roster card first when linked in members but not on roster', async () => {
  const members = {
    charactersOf: (discordId) =>
      discordId === ids.outsider ? [{ name: 'Aegispal', realm: 'Area 52', key: 'aegispal-area52' }] : [],
  };
  const { call } = await makeHarness({
    fetchImpl: async () => makeResponse(RAIDBOTS_RAW),
    members,
  });

  const res = await call('outsider', 'POST', ['sims', 'preview'], { text: 'SynthRbReport000001' });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.candidates, []);
  assert.ok(res.body.problems.includes('Add this character to your Roster card first'));

  // Also when caller has a card (Bob) with a different char, and links Aegispal in members.
  const members2 = {
    charactersOf: (discordId) =>
      discordId === ids.bob ? [{ name: 'Aegispal', realm: 'Area 52', key: 'aegispal-area52' }] : [],
  };
  const h2 = await makeHarness({ fetchImpl: async () => makeResponse(RAIDBOTS_RAW), members: members2 });
  const res2 = await h2.call('bob', 'POST', ['sims', 'preview'], { text: 'SynthRbReport000001' });
  assert.equal(res2.status, 200);
  assert.equal(res2.body.candidates[0].match, false);
  assert.ok(res2.body.problems.includes('Add this character to your Roster card first'));
});

test('a report without simcItems still counts a lone main hand twice', async () => {
  const report = JSON.parse(RAIDBOTS_RAW);
  delete report.simbot.meta.rawFormData.simcItems;
  const preview = async (gear) => {
    report.sim.players[0].gear = gear;
    const h = await makeHarness({ fetchImpl: async () => makeResponse(JSON.stringify(report)) });
    const res = await h.call('alice', 'POST', ['sims', 'preview'], { text: 'SynthRbReport000001' });
    return res.body.records[0].charIlvl;
  };
  assert.equal(await preview({ head: { ilevel: 700 }, main_hand: { ilevel: 710 } }), 706.7);
  assert.equal(await preview({ head: { ilevel: 700 }, main_hand: { ilevel: 710 }, off_hand: { ilevel: 710 } }), 706.7);
  assert.equal(await preview({ head: { ilevel: 700 }, neck: { ilevel: 704 } }), 702);
});

test('import, GET privacy, DELETE, audit, notify, simsOf and flush work end to end', async () => {
  const fetchImpl = async (url) =>
    makeResponse(url.includes('raidbots.com') ? RAIDBOTS_RAW : QELIVE_RAW);
  const { loot, storage, auditEvents, sent, call } = await makeHarness({ fetchImpl });

  // Denied user gets 403.
  const denied = await call('denied', 'GET', ['sims']);
  assert.equal(denied.status, 403);

  // Alice cannot import for Bob's character.
  const cross = await call('alice', 'POST', ['sims', 'import'], { text: 'SynthRbReport000001', cid: 'hbob0001' });
  assert.equal(cross.status, 403);

  // Alice imports her Raidbots sim.
  const impA = await call('alice', 'POST', ['sims', 'import'], { text: 'SynthRbReport000001', cid: 'halice01' });
  assert.equal(impA.status, 200, JSON.stringify(impA.body));
  assert.deepEqual(impA.body.saved, ['raid-myth.66.st']);

  // Notify went ONLY to Alice (owner) and Officer (lootEdit), NOT Bob; payload is ids only.
  assert.deepEqual(
    sent.map((s) => [s.discordId, s.event, s.data]).sort(),
    [
      [ids.officer, 'lootSims', { cid: 'halice01' }],
      [ids.alice, 'lootSims', { cid: 'halice01' }],
    ].sort(),
  );
  assert.equal(auditEvents[0].action, 'loot.sim.import');
  assert.equal(auditEvents[0].target, 'halice01');

  // Officer imports Bob's QE Live sim (saves both raid-myth and mplus).
  sent.length = 0;
  const impB = await call('officer', 'POST', ['sims', 'import'], { text: 'synthqerep01', cid: 'hbob0001' });
  assert.equal(impB.status, 200, JSON.stringify(impB.body));
  assert.deepEqual(impB.body.saved.sort(), ['mplus.257.st', 'raid-myth.257.st']);
  assert.deepEqual(
    sent.map((s) => s.discordId).sort(),
    [ids.officer, ids.bob].sort(),
  );

  // GET /loot/sims: Alice sees only halice01; Bob sees only hbob0001; Officer sees both.
  const getA = await call('alice', 'GET', ['sims']);
  assert.deepEqual(Object.keys(getA.body.sims), ['halice01']);
  const getB = await call('bob', 'GET', ['sims']);
  assert.deepEqual(Object.keys(getB.body.sims), ['hbob0001']);
  const getO = await call('officer', 'GET', ['sims']);
  assert.deepEqual(Object.keys(getO.body.sims).sort(), ['halice01', 'hbob0001']);

  // simsOf returns requested characters without permission checks.
  const onlyBob = await loot.sims.simsOf(['hbob0001']);
  assert.deepEqual(Object.keys(onlyBob), ['hbob0001']);
  assert.equal(onlyBob.hbob0001['mplus.257.st'].items['900020'].levels.vault.gain, 1400);

  // Flush writes sims.json to disk.
  await loot.flush();
  const savedFile = JSON.parse(fs.readFileSync(path.join(storage, 'loot', 'sims.json'), 'utf8'));
  assert.equal(JSON.stringify(savedFile).match(/"ilvlRule":2/g)?.length, 3, 'every imported record says how it counted');
  assert.ok(savedFile.sims.halice01['raid-myth.66.st']);
  assert.ok(savedFile.sims.hbob0001['mplus.257.st']);

  // Alice cannot delete Bob's sim.
  const delCross = await call('alice', 'DELETE', ['sims', 'hbob0001', 'mplus.257.st']);
  assert.equal(delCross.status, 403);

  // Alice deletes her own sim; second delete returns deleted: false.
  const delOwn = await call('alice', 'DELETE', ['sims', 'halice01', 'raid-myth.66.st']);
  assert.equal(delOwn.status, 200);
  assert.deepEqual(delOwn.body, { deleted: true });
  assert.equal(auditEvents.at(-1).action, 'loot.sim.delete');

  const delAgain = await call('alice', 'DELETE', ['sims', 'halice01', 'raid-myth.66.st']);
  assert.equal(delAgain.status, 200);
  assert.deepEqual(delAgain.body, { deleted: false });
});

// ---- Target buckets coexist (st / 2t / aoe) --------------------------------------------

test('ST, 2T and AoE Raidbots sims coexist under separate keys', async () => {
  const makeTargetReport = (targets) => {
    const obj = JSON.parse(RAIDBOTS_RAW);
    obj.sim.options.desired_targets = targets;
    return JSON.stringify(obj);
  };
  const fetchImpl = async (url) => {
    if (url.includes('ReportTarget1')) return makeResponse(makeTargetReport(1));
    if (url.includes('ReportTarget2')) return makeResponse(makeTargetReport(2));
    return makeResponse(makeTargetReport(5));
  };
  const { loot, call } = await makeHarness({ fetchImpl });

  for (const id of ['ReportTarget1', 'ReportTarget2', 'ReportTarget5']) {
    const r = await call('alice', 'POST', ['sims', 'import'], { text: id, cid: 'halice01' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
  const all = await loot.sims.simsOf(['halice01']);
  assert.deepEqual(Object.keys(all.halice01).sort(), ['raid-myth.66.2t', 'raid-myth.66.aoe', 'raid-myth.66.st']);
});

// ---- Fetch hardening: single flight, 10 MB streamed cap, timeout, redirect, rate limit -

test('per-id single flight deduplicates concurrent fetches for the same report', async () => {
  let fetchCount = 0;
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const fetchImpl = async () => {
    fetchCount += 1;
    await gate;
    return makeResponse(RAIDBOTS_RAW);
  };
  const { call } = await makeHarness({ fetchImpl });

  const p1 = call('alice', 'POST', ['sims', 'preview'], { text: 'SynthRbReport000001' });
  const p2 = call('officer', 'POST', ['sims', 'preview'], { text: 'SynthRbReport000001' });
  release();
  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(r1.status, 200);
  assert.equal(r2.status, 200);
  assert.equal(fetchCount, 1);
});

test('streamed byte cap rejects oversized reports without buffering past the limit and saves nothing', async () => {
  const chunk = Buffer.alloc(1024 * 1024, 'a'); // 1 MB chunks
  const fetchImpl = async () => ({
    ok: true,
    status: 200,
    headers: { get: () => null }, // no Content-Length: must enforce on stream!
    body: new ReadableStream({
      start(controller) {
        for (let i = 0; i < 12; i += 1) controller.enqueue(chunk);
        controller.close();
      },
    }),
  });
  const { loot, call } = await makeHarness({ fetchImpl });

  const res = await call('alice', 'POST', ['sims', 'import'], { text: 'SynthRbReport000001', cid: 'halice01' });
  assert.equal(res.status, 413);
  assert.match(res.body.error, /10 MB/);
  assert.deepEqual(await loot.sims.simsOf(['halice01']), {});
});

test('fetch timeout and redirect rejection fail cleanly and save nothing', async () => {
  const hangFetch = (_url, { signal }) =>
    new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('Aborted')));
    });
  const hTimeout = await makeHarness({ fetchImpl: hangFetch, extra: { fetchTimeoutMs: 30 } });
  const rTimeout = await hTimeout.call('alice', 'POST', ['sims', 'import'], {
    text: 'SynthRbReport000001',
    cid: 'halice01',
  });
  assert.equal(rTimeout.status, 504);
  assert.deepEqual(await hTimeout.loot.sims.simsOf(['halice01']), {});

  const redirectFetch = async () => {
    throw new TypeError('fetch failed: unexpected redirect');
  };
  const hRedir = await makeHarness({ fetchImpl: redirectFetch });
  const rRedir = await hRedir.call('alice', 'POST', ['sims', 'preview'], { text: 'SynthRbReport000001' });
  assert.equal(rRedir.status, 502);
  assert.match(rRedir.body.error, /redirect/i);
});

test('rate limit enforces 5 imports per person per 10 minutes', async () => {
  let clock = 1791000000000;
  const { call } = await makeHarness({
    fetchImpl: async () => makeResponse(RAIDBOTS_RAW),
    now: () => clock,
  });

  for (let i = 0; i < 5; i += 1) {
    const r = await call('alice', 'POST', ['sims', 'import'], { text: 'SynthRbReport000001', cid: 'halice01' });
    assert.equal(r.status, 200, `import ${i + 1} failed: ${JSON.stringify(r.body)}`);
    clock += 1000;
  }

  // 6th within 10 min is rate limited.
  const blocked = await call('alice', 'POST', ['sims', 'import'], { text: 'SynthRbReport000001', cid: 'halice01' });
  assert.equal(blocked.status, 429);

  // Another person is unaffected.
  const other = await call('officer', 'POST', ['sims', 'import'], { text: 'SynthRbReport000001', cid: 'halice01' });
  assert.equal(other.status, 200);

  // After 10 minutes pass since the first import, Alice can import again.
  clock += 10 * 60 * 1000;
  const resumed = await call('alice', 'POST', ['sims', 'import'], { text: 'SynthRbReport000001', cid: 'halice01' });
  assert.equal(resumed.status, 200);
});

// ---- Review regressions (C1–C7) --------------------------------------------------------

test('C1: QE Live preview/import returns 503 while loot table is pending; Raidbots still succeeds', async () => {
  let fetched = 0;
  const fetchImpl = async (url) => {
    fetched += 1;
    return makeResponse(url.includes('raidbots') ? RAIDBOTS_RAW : QELIVE_RAW);
  };
  const pendingJournal = makeLootJournal();
  pendingJournal.journal.encounterLoot = async (journalId) =>
    journalId === 5001 ? { instance: { id: 1320 }, items: [{ id: 900001, name: 'Synthetic Idol' }] } : undefined;

  const { loot, call } = await makeHarness({ fetchImpl, lootJournal: pendingJournal });

  const qePrev = await call('bob', 'POST', ['sims', 'preview'], { text: 'synthqelive1' });
  assert.equal(qePrev.status, 503);
  assert.match(qePrev.body.error, /loot table is still loading/i);

  const qeImp = await call('bob', 'POST', ['sims', 'import'], { text: 'synthqelive1', cid: 'hbob0001' });
  assert.equal(qeImp.status, 503);
  assert.deepEqual(await loot.sims.simsOf(['hbob0001']), {});
  assert.equal(fetched, 0, 'QE Live should not fetch upstream while loot table is pending');

  // Raidbots gets boss/slot from the report itself and still works while pending.
  const rbPrev = await call('alice', 'POST', ['sims', 'preview'], { text: 'SynthRbReport000001' });
  assert.equal(rbPrev.status, 200);
});

test('C1: QE Live fills slot from journal.items when table item has empty slot', async () => {
  let journalItemsCalls = 0;
  const lj = makeLootJournal();
  const baseItems = lj.journal.items;
  lj.journal.items = async (itemIds) => {
    journalItemsCalls += 1;
    const base = await baseItems(itemIds);
    // First call builds the table: return empty slot for 900010 with pending: 0.
    if (journalItemsCalls === 1) {
      if (base.items[900010]) base.items[900010] = { ...base.items[900010], slot: '' };
      return base;
    }
    // Second call is parseQeLiveReport's missingSlotIds fallback: return real slot.
    return base;
  };
  const { call } = await makeHarness({ fetchImpl: async () => makeResponse(QELIVE_RAW), lootJournal: lj });
  const prev = await call('bob', 'POST', ['sims', 'preview'], { text: 'synthqelive1' });
  assert.equal(prev.status, 200, JSON.stringify(prev.body));
  const myth = prev.body.records.find((r) => r.content === 'raid-myth');
  assert.equal(myth.items['900010'].slot, 'head');
});

test('C2: timeout while reading streamed body returns 504 instead of 500', async () => {
  const stallBodyFetch = async (_url, { signal }) => ({
    ok: true,
    status: 200,
    headers: { get: () => null },
    body: {
      getReader() {
        return {
          read: () =>
            new Promise((_resolve, reject) => {
              signal.addEventListener('abort', () => {
                const err = new Error('The operation was aborted');
                err.name = 'AbortError';
                reject(err);
              });
            }),
          cancel: async () => {},
          releaseLock: () => {},
        };
      },
    },
  });
  const { loot, call } = await makeHarness({ fetchImpl: stallBodyFetch, extra: { fetchTimeoutMs: 25 } });
  const res = await call('alice', 'POST', ['sims', 'import'], { text: 'SynthRbReport000001', cid: 'halice01' });
  assert.equal(res.status, 504);
  assert.match(res.body.error, /timed out/i);
  assert.deepEqual(await loot.sims.simsOf(['halice01']), {});
});

test('C4: redirect error on error.cause returns 502 redirect message', async () => {
  const redirectCauseFetch = async () => {
    const err = new TypeError('fetch failed');
    err.cause = new Error('unexpected redirect');
    throw err;
  };
  const { call } = await makeHarness({ fetchImpl: redirectCauseFetch });
  const res = await call('alice', 'POST', ['sims', 'preview'], { text: 'SynthRbReport000001' });
  assert.equal(res.status, 502);
  assert.match(res.body.error, /redirect/i);
});

test('C3 & C7: dungeon-mythic10 maps to mplus and unsupported-row warning is not duplicated across records', async () => {
  const rb = JSON.parse(RAIDBOTS_RAW);
  rb.sim.profilesets.results.push(
    { name: '2000/9001/dungeon-mythic10/900099/289/3/1', mean: 103000, mean_error: 40 },
    { name: '1320/5001/raid-lfr/900001/260/1/1', mean: 100500, mean_error: 40 },
  );
  const { call } = await makeHarness({ fetchImpl: async () => makeResponse(JSON.stringify(rb)) });
  const prev = await call('alice', 'POST', ['sims', 'preview'], { text: 'SynthRbReport000001' });
  assert.equal(prev.status, 200, JSON.stringify(prev.body));
  const mplus = prev.body.records.find((r) => r.content === 'mplus');
  assert.ok(mplus, 'dungeon-mythic10 row should map to mplus');
  assert.equal(mplus.items['900099'].track, 'M+');
  assert.equal(mplus.items['900099'].gain, 3000);
  const unsupportedWarnings = prev.body.records.flatMap((r) =>
    r.warnings.filter((w) => /unsupported difficulty/i.test(w)),
  );
  assert.equal(unsupportedWarnings.length, 1);
});

test('C6: QE Live coerces numeric string level, rawDiff, and percDiff', async () => {
  const inner = JSON.parse(JSON.parse(QELIVE_RAW));
  inner.results = inner.results.map((row) => ({
    ...row,
    level: String(row.level),
    rawDiff: String(row.rawDiff),
    percDiff: String(row.percDiff),
  }));
  const encoded = JSON.stringify(JSON.stringify(inner));
  const { call } = await makeHarness({ fetchImpl: async () => makeResponse(encoded) });
  const prev = await call('bob', 'POST', ['sims', 'preview'], { text: 'synthqelive1' });
  assert.equal(prev.status, 200, JSON.stringify(prev.body));
  const myth = prev.body.records.find((r) => r.content === 'raid-myth');
  assert.ok(myth.items['900010'].gain > 0);
  assert.ok(myth.items['900010'].ilvl > 0);
  assert.ok(myth.items['900010'].pct > 0);
});

test('a sim\'s season is read from simmedAt, and an earlier one is marked old', async () => {
  const fetchImpl = async () => makeResponse(RAIDBOTS_RAW); // simmed at 1790000000123
  const seasons = {};
  const { loot, call } = await makeHarness({
    fetchImpl,
    now: () => 1796000000000,
    extra: { settings: async () => ({ seasons }) },
  });
  const imported = await call('alice', 'POST', ['sims', 'import'], { text: 'SynthRbReport000001', cid: 'halice01' });
  assert.equal(imported.status, 200, JSON.stringify(imported.body));

  const read = async () => {
    const officer = (await call('officer', 'GET', ['sims'])).body.sims.halice01['raid-myth.66.st'];
    const own = (await call('alice', 'GET', ['sims'])).body.sims.halice01['raid-myth.66.st'];
    const inner = (await loot.sims.simsOf(['halice01'])).halice01['raid-myth.66.st'];
    const all = [officer, own, inner].map((r) => ({ season: r.season, old: r.old === true }));
    assert.deepEqual(all[1], all[0]);
    assert.deepEqual(all[2], all[0]);
    return all[0];
  };

  // No season configured, then none that reaches back to the sim: current.
  assert.deepEqual(await read(), { season: null, old: false });
  seasons.smid3 = { label: 'S3', startAt: 1795000000000, raids: [] };
  assert.deepEqual(await read(), { season: null, old: false });
  // A season added after the import still takes the sim.
  seasons.smid2 = { label: 'S2', startAt: 1780000000000, raids: [] };
  assert.deepEqual(await read(), { season: 'smid2', old: true });
  delete seasons.smid3;
  assert.deepEqual(await read(), { season: 'smid2', old: false });
});

test('a QE Live report with a date only counts as the end of that day, at most now', async () => {
  const report = JSON.parse(JSON.parse(QELIVE_RAW));
  delete report.timeCreated;
  report.dateCreated = '2027 - 02 - 23';
  const simmedAt = async (now) =>
    (await parseQeLiveReport(JSON.stringify(report), { reportId: 'x', season: null, now: () => now, lookup: { itemMeta: new Map(), resolveCombatId: () => null } }))
      .records[0].simmedAt;
  assert.equal(await simmedAt(Date.parse('2027-03-01T00:00:00Z')), Date.parse('2027-02-23T23:59:59.999Z'));
  assert.equal(await simmedAt(Date.parse('2027-02-23T18:00:00Z')), Date.parse('2027-02-23T18:00:00Z'));
});

test('a sim from a later season than the current one is not old', async () => {
  const seasons = {
    smid1: { label: 'S1', startAt: 1780000000000, raids: [] },
    smid2: { label: 'S2', startAt: 1788000000000, raids: [] },
  };
  // The sim (1790000000123) is ahead of the server's clock.
  const { loot, call } = await makeHarness({
    fetchImpl: async () => makeResponse(RAIDBOTS_RAW),
    now: () => 1785000000000,
    extra: { settings: async () => ({ seasons }) },
  });
  await call('alice', 'POST', ['sims', 'import'], { text: 'SynthRbReport000001', cid: 'halice01' });
  const sim = (await loot.sims.simsOf(['halice01'])).halice01['raid-myth.66.st'];
  assert.equal(sim.season, 'smid2');
  assert.equal(sim.old, undefined);
});
