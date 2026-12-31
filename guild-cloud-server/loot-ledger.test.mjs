import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCollab } from './collab.mjs';
import { registerRosterTypes } from './roster.mjs';
import { createLoot, registerLootTypes } from './loot.mjs';
import { difficultyFromInstance, parseRclcTime, splitPlayerName } from './loot-ledger.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const RCLC_RAW = fs.readFileSync(path.join(HERE, 'tests', 'loot', 'rclc-export.json'), 'utf8');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rf-loot-ledger-'));
const set = (p, value) => ({ op: 'set', path: p, value });

const ids = {
  officer: '30000000001',
  alice: '30000000002',
  bob: '30000000003',
  pug: '30000000004',
  denied: '30000000009',
};
const caps = {
  officer: ['rosterView', 'rosterEdit', 'lootView', 'lootEdit'],
  alice: ['rosterView', 'lootView'],
  bob: ['rosterView', 'lootView'],
  pug: ['rosterView', 'lootView'],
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

let opCounter = 0;
const makeHarness = async ({ withSeasons = true } = {}) => {
  const storage = tmp();
  const collab = createCollab({ storage: tmp(), can, charactersOf: () => [], sweepMs: 3600000, log: () => {} });
  registerRosterTypes(collab);
  registerLootTypes(collab);
  const postDoc = async (type, id, ops) => {
    const res = {};
    opCounter += 1;
    await collab.handle({ method: 'POST', url: '/x', body: { opId: `led-op-${opCounter}`, ops } }, res, [type, id, 'ops'], {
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
    set(['chars', 'hbob0002'], { player: 'pbob0001', name: 'Hyphenalt', realm: 'Azjol-Nerub', class: 'MAGE', spec: 63, status: 'alt' }),
  ]);
  if (withSeasons) {
    await postDoc('loot', 'settings', [
      // Two seasons so award-time season assignment is tested.
      set(['seasons', 'smid1'], { label: 'Season 1', startAt: 1780000000000, raids: [1310] }),
      set(['seasons', 'smid2'], { label: 'Season 2', startAt: 1790000000000, raids: [1320] }),
    ]);
  }

  const lootJournal = {
    season: {
      zone: async () => ({
        encounters: [
          { id: 6001, name: 'First Warden' },
          { id: 6002, name: 'Second Sentinel' },
        ],
      }),
    },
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
      encounterLoot: async (j) => {
        if (j === 5001) return { instance: { id: 1320 }, items: [{ id: 900001, name: 'Synthetic Idol' }, { id: 900010, name: 'Warden Cowl' }] };
        if (j === 5002) return { instance: { id: 1320 }, items: [{ id: 900002, name: 'Synthetic Breastplate' }] };
        return null;
      },
      items: async () => ({ items: {}, pending: 0 }),
    },
  };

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
    now: () => 1795000000000,
    log: () => {},
  });

  const call = async (user, method, rest, { body, query = '' } = {}) => {
    const res = {};
    const person = who(user);
    await loot.handle({ method, url: `/loot/${rest.join('/')}${query}`, body }, res, rest, {
      readBody,
      json,
      fail: (r, status, error) => json(r, status, { error }),
      url: new URL(`http://localhost/loot/${rest.join('/')}${query}`),
      person,
      can: (k) => can(person, k),
    });
    return res;
  };

  return { loot, storage, auditEvents, sent, call, postDoc };
};

test('RCLC pure helpers parse servertime, Name-Realm and instance difficulty', () => {
  assert.equal(parseRclcTime({ servertime: '1793158514' }), 1793158514000);
  assert.deepEqual(splitPlayerName('Aegispal-Area52'), { name: 'Aegispal', realm: 'Area52' });
  assert.equal(difficultyFromInstance('Synthetic Vault-Mythic - Flexible Raiding'), 16);
  assert.equal(difficultyFromInstance('Synthetic Vault-Heroic'), 15);
  assert.equal(difficultyFromInstance('Older Raid-Normal'), 14);
  assert.equal(difficultyFromInstance('Eastern Kingdoms-'), null);
  assert.equal(difficultyFromInstance(''), null);
});

test('RCLC preview parses kinds, reused responseIDs, seasons by award time, outdoor null difficulty, unmatched players and warnings without saving', async () => {
  const { loot, call } = await makeHarness();

  // Raiders cannot preview or import.
  const deniedPreview = await call('alice', 'POST', ['ledger', 'preview'], { body: { text: RCLC_RAW } });
  assert.equal(deniedPreview.status, 403);

  const prev = await call('officer', 'POST', ['ledger', 'preview'], { body: { text: RCLC_RAW } });
  assert.equal(prev.status, 200, JSON.stringify(prev.body));
  assert.equal(prev.body.total, 6);
  assert.equal(prev.body.newCount, 6);
  assert.equal(prev.body.duplicateCount, 0);
  assert.equal(prev.body.matchedCount, 5);
  assert.deepEqual(prev.body.unmatchedPlayers, ['Pugrogue-Illidan']);
  assert.deepEqual(prev.body.unknownResponses, ['Custom Guild Button']);
  assert.ok(prev.body.warnings.some((w) => w.includes('Pugrogue-Illidan')));
  assert.ok(prev.body.warnings.some((w) => w.includes('Custom Guild Button')));

  const byId = Object.fromEntries(prev.body.rows.map((r) => [r.id, r]));

  // Reused responseID "1": Absolute BIS -> bis, 1p -> tier.
  assert.equal(byId['1793158514-1'].kind, 'bis');
  assert.equal(byId['1793158514-1'].cid, 'halice01');
  assert.equal(byId['1793158514-1'].difficultyId, 16);
  assert.equal(byId['1793158514-1'].encounterId, 6001);
  assert.equal(byId['1793158514-1'].season, 'smid2');
  assert.equal(byId['1793158514-1'].ilvl, null);
  assert.equal(byId['1793158514-1'].note, 'Big upgrade');

  assert.equal(byId['1793158574-2'].kind, 'tier');
  assert.equal(byId['1793158574-2'].cid, 'hbob0001');
  assert.equal(byId['1793158574-2'].difficultyId, 15);

  // Outdoor BONUSROLL: system id -> bonus, difficultyId: null.
  assert.equal(byId['1790729264-3'].kind, 'bonus');
  assert.equal(byId['1790729264-3'].difficultyId, null);
  assert.equal(byId['1790729264-3'].encounterId, 6001);

  // Personal loot with boss "Unknown": resolved from itemId 900002 -> 6002.
  assert.equal(byId['1792530000-4'].kind, 'personal');
  assert.equal(byId['1792530000-4'].encounterId, 6002);

  // Old-season unmatched player with unknown response: season smid1, cid null, kind other.
  assert.equal(byId['1786392000-5'].season, 'smid1');
  assert.equal(byId['1786392000-5'].cid, null);
  assert.equal(byId['1786392000-5'].kind, 'other');
  assert.equal(byId['1786392000-5'].difficultyId, 14);

  // OS/M+ -> offspec.
  assert.equal(byId['1793158634-6'].kind, 'offspec');

  // Preview saved nothing.
  assert.equal((await loot.ledger.rowsOf('all')).length, 0);
});

test('RCLC import dedupes on id, filters by season and ownership, supports hand entry add/edit/delete, audit, notify and flush', async () => {
  const { loot, storage, auditEvents, sent, call } = await makeHarness();

  // Import once: 6 rows added.
  const imp1 = await call('officer', 'POST', ['ledger', 'import'], { body: { text: RCLC_RAW } });
  assert.equal(imp1.status, 200, JSON.stringify(imp1.body));
  assert.equal(imp1.body.imported, 6);
  assert.equal(imp1.body.duplicates, 0);
  assert.equal(auditEvents[0].action, 'loot.ledger.import');
  // Officer + Alice + Bob notified (both Alice and Bob received rows).
  assert.deepEqual(
    sent.map((s) => s.discordId).sort(),
    [ids.officer, ids.alice, ids.bob].sort(),
  );

  // Re-importing the exact same export adds 0 rows (all 6 deduped).
  const imp2 = await call('officer', 'POST', ['ledger', 'import'], { body: { text: RCLC_RAW } });
  assert.equal(imp2.status, 200);
  assert.equal(imp2.body.imported, 0);
  assert.equal(imp2.body.duplicates, 6);

  // GET /loot/ledger defaults to current season (smid2 -> 5 rows for officer, 2 for Alice, 3 for Bob).
  const gOfficer = await call('officer', 'GET', ['ledger']);
  assert.equal(gOfficer.status, 200);
  assert.equal(gOfficer.body.season, 'smid2');
  assert.equal(gOfficer.body.rows.length, 5);

  const gAlice = await call('alice', 'GET', ['ledger']);
  assert.equal(gAlice.status, 200);
  assert.equal(gAlice.body.rows.length, 2);
  assert.ok(gAlice.body.rows.every((r) => r.cid === 'halice01'));

  const gBob = await call('bob', 'GET', ['ledger']);
  assert.equal(gBob.body.rows.length, 3);
  assert.ok(gBob.body.rows.every((r) => r.cid === 'hbob0001'));

  // Season filter (?season=smid1) returns the 1 old-season row for officer, 0 for Alice.
  const gOldOfficer = await call('officer', 'GET', ['ledger'], { query: '?season=smid1' });
  assert.equal(gOldOfficer.body.season, 'smid1');
  assert.equal(gOldOfficer.body.rows.length, 1);
  assert.equal(gOldOfficer.body.rows[0].id, '1786392000-5');
  const gOldAlice = await call('alice', 'GET', ['ledger'], { query: '?season=smid1' });
  assert.equal(gOldAlice.body.rows.length, 0);

  // Denied user gets 403.
  assert.equal((await call('denied', 'GET', ['ledger'])).status, 403);

  // Hand entry: add a drop for Alice.
  sent.length = 0;
  const add = await call('officer', 'POST', ['ledger', 'entry'], {
    body: {
      cid: 'halice01',
      itemId: 900055,
      itemName: 'Manual Trinket',
      ilvl: 344,
      bossName: 'First Warden',
      difficultyId: 16,
      kind: 'upgrade',
      response: 'Major Upgrade',
      note: 'Traded after kill',
    },
  });
  assert.equal(add.status, 200, JSON.stringify(add.body));
  const rowId = add.body.row.id;
  assert.equal(add.body.row.source, 'manual');
  assert.equal(add.body.row.name, 'Aegispal');
  assert.equal(add.body.row.season, 'smid2');
  assert.equal(add.body.row.ilvl, 344);
  // Only Alice and Officer notified, NOT Bob.
  assert.deepEqual(
    sent.map((s) => s.discordId).sort(),
    [ids.officer, ids.alice].sort(),
  );

  // Edit the hand entry (same id).
  const edit = await call('officer', 'POST', ['ledger', 'entry'], {
    body: { id: rowId, kind: 'bis', note: 'Actually BiS' },
  });
  assert.equal(edit.status, 200);
  assert.equal(edit.body.row.kind, 'bis');
  assert.equal(edit.body.row.note, 'Actually BiS');
  assert.equal(edit.body.row.itemId, 900055);

  // Flush persists ledger.json to disk.
  await loot.flush();
  const disk = JSON.parse(fs.readFileSync(path.join(storage, 'loot', 'ledger.json'), 'utf8'));
  assert.equal(disk.rows[rowId].kind, 'bis');

  // Delete the hand entry.
  const del = await call('officer', 'DELETE', ['ledger', 'entry', rowId]);
  assert.equal(del.status, 200);
  assert.deepEqual(del.body, { deleted: true });
  assert.equal(auditEvents.at(-1).action, 'loot.ledger.delete');

  const delAgain = await call('officer', 'DELETE', ['ledger', 'entry', rowId]);
  assert.equal(delAgain.status, 200);
  assert.deepEqual(delAgain.body, { deleted: false });
});

test('C1: rows re-bucket dynamically when seasons are added or changed after import', async () => {
  const { call, postDoc } = await makeHarness({ withSeasons: false });

  // Import before any seasons exist: all 6 rows have stored season: null.
  const imp = await call('officer', 'POST', ['ledger', 'import'], { body: { text: RCLC_RAW } });
  assert.equal(imp.status, 200);
  assert.equal(imp.body.imported, 6);

  // Add a season starting at 0: all 6 rows now appear under smid1!
  await postDoc('loot', 'settings', [
    set(['seasons', 'smid1'], { label: 'Season 1', startAt: 0, raids: [1320] }),
  ]);
  const g1 = await call('officer', 'GET', ['ledger']);
  assert.equal(g1.status, 200);
  assert.equal(g1.body.season, 'smid1');
  assert.equal(g1.body.rows.length, 6);
  assert.ok(g1.body.rows.every((r) => r.season === 'smid1'));

  // Add a later season smid2: rows split dynamically by award timestamp.
  await postDoc('loot', 'settings', [
    set(['seasons', 'smid2'], { label: 'Season 2', startAt: 1790000000000, raids: [1320] }),
  ]);
  const g2 = await call('officer', 'GET', ['ledger']);
  assert.equal(g2.body.season, 'smid2');
  assert.equal(g2.body.rows.length, 5);
  const gOld = await call('officer', 'GET', ['ledger'], { query: '?season=smid1' });
  assert.equal(gOld.body.rows.length, 1);
  assert.equal(gOld.body.rows[0].id, '1786392000-5');
});

test('C2: unlinked rows resolve cid dynamically once the character is added to the roster', async () => {
  const { call, postDoc } = await makeHarness();
  await call('officer', 'POST', ['ledger', 'import'], { body: { text: RCLC_RAW } });

  // Pugrogue-Illidan is initially unlinked, so pug sees 0 rows.
  const before = await call('pug', 'GET', ['ledger'], { query: '?season=smid1' });
  assert.equal(before.status, 200);
  assert.equal(before.body.rows.length, 0);

  // Later, Pug claims Pugrogue-Illidan on their roster card.
  await postDoc('roster', 'team', [
    set(['players', 'ppug0001'], { name: 'Pug', role: 'melee', discordId: ids.pug, note: '', order: 3 }),
    set(['chars', 'hpug0001'], { player: 'ppug0001', name: 'Pugrogue', realm: 'Illidan', class: 'ROGUE', spec: 260, status: 'main' }),
  ]);

  const after = await call('pug', 'GET', ['ledger'], { query: '?season=smid1' });
  assert.equal(after.status, 200);
  assert.equal(after.body.rows.length, 1);
  assert.equal(after.body.rows[0].cid, 'hpug0001');
  assert.equal(after.body.rows[0].id, '1786392000-5');
});

test('C3: deleting an RCLC row tombstones its ID so re-importing the same export does not bring it back', async () => {
  const { loot, storage, call } = await makeHarness();
  const imp1 = await call('officer', 'POST', ['ledger', 'import'], { body: { text: RCLC_RAW } });
  assert.equal(imp1.body.imported, 6);

  // Delete one RCLC row.
  const del = await call('officer', 'DELETE', ['ledger', 'entry', '1793158514-1']);
  assert.equal(del.status, 200);
  assert.equal(del.body.deleted, true);

  // Preview treats the deleted RCLC ID as a duplicate (0 new).
  const prev = await call('officer', 'POST', ['ledger', 'preview'], { body: { text: RCLC_RAW } });
  assert.equal(prev.status, 200);
  assert.equal(prev.body.newCount, 0);
  assert.equal(prev.body.duplicateCount, 6);

  // Re-importing adds 0 rows and keeps the deleted row absent.
  const imp2 = await call('officer', 'POST', ['ledger', 'import'], { body: { text: RCLC_RAW } });
  assert.equal(imp2.status, 200);
  assert.equal(imp2.body.imported, 0);
  assert.equal(imp2.body.duplicates, 6);
  const allRows = await loot.ledger.rowsOf('all');
  assert.equal(allRows.length, 5);
  assert.ok(!allRows.some((r) => r.id === '1793158514-1'));

  await loot.flush();
  const disk = JSON.parse(fs.readFileSync(path.join(storage, 'loot', 'ledger.json'), 'utf8'));
  assert.ok(typeof disk.deleted['1793158514-1'] === 'number');
});

test('C7: preview caps sample rows while reporting exact total and newCount', async () => {
  const { call } = await makeHarness();
  const base = JSON.parse(RCLC_RAW)[0];
  const many = Array.from({ length: 35 }, (_, i) => ({
    ...base,
    id: `1793159000-${i + 1}`,
    servertime: String(1793159000 + i),
  }));
  const prev = await call('officer', 'POST', ['ledger', 'preview'], { body: { text: JSON.stringify(many) } });
  assert.equal(prev.status, 200);
  assert.equal(prev.body.total, 35);
  assert.equal(prev.body.newCount, 35);
  assert.equal(prev.body.rows.length, 25);
});

// ---- Wave 6: RoomForty_Loot awards from the Toolkit -----------------------------------

const award = (n, extra = {}) => ({
  rfAwardId: `rfaward-${String(n).padStart(4, '0')}`,
  at: 1792000000000 + n * 1000,
  player: 'Aegispal-Area 52',
  itemId: 900001,
  itemName: 'Synthetic Idol',
  ilvl: 678,
  encounterId: 6001,
  difficultyId: 16,
  response: 'BiS',
  responseId: '1',
  ...extra,
});

test('W6: toolkit awards import deduped on rfAwardId, linked, audited and notified', async () => {
  const { loot, call, auditEvents, sent } = await makeHarness();
  const awards = [award(1), award(2, { player: 'Lumenpriest-Area 52', response: 'Minor Upgrade', note: 'council note' }), award(3, { player: 'Strangerpug-Area 52' })];

  const prev = await call('officer', 'POST', ['ledger', 'preview'], { body: { source: 'toolkit', awards } });
  assert.equal(prev.status, 200);
  assert.equal(prev.body.newCount, 3);
  assert.equal(prev.body.matchedCount, 2);
  assert.deepEqual(prev.body.unmatchedPlayers, ['Strangerpug-Area 52']);
  assert.equal((await loot.ledger.rowsOf('all')).length, 0, 'preview saves nothing');

  sent.length = 0;
  const imp = await call('officer', 'POST', ['ledger', 'import'], { body: { source: 'toolkit', awards: [...awards, award(1)] } });
  assert.equal(imp.status, 200);
  assert.equal(imp.body.imported, 3);
  assert.equal(imp.body.duplicates, 1, 'the repeated award in one batch');
  const rows = await loot.ledger.rowsOf('all');
  const first = rows.find((r) => r.id === 'rf-rfaward-0001');
  assert.equal(first.source, 'toolkit');
  assert.equal(first.cid, 'halice01');
  assert.equal(first.ilvl, 678);
  assert.equal(first.encounterId, 6001);
  assert.equal(first.difficultyId, 16);
  assert.equal(first.season, 'smid2');
  assert.equal(rows.find((r) => r.id === 'rf-rfaward-0002').note, 'council note');
  assert.equal(auditEvents.at(-1).action, 'loot.ledger.import');
  assert.equal(auditEvents.at(-1).detail.source, 'toolkit');
  assert.ok(sent.some((s) => s.event === 'lootLedger'));

  // The Toolkit's next sync sends the same awards again: nothing new.
  const again = await call('officer', 'POST', ['ledger', 'import'], { body: { source: 'toolkit', awards } });
  assert.equal(again.body.imported, 0);
  assert.equal(again.body.duplicates, 3);
});

test('W6: an award with no boss name gets the one its item drops from', async () => {
  const { loot, call } = await makeHarness();
  await call('officer', 'POST', ['ledger', 'import'], {
    body: { source: 'toolkit', awards: [award(1, { itemId: 900001, bossName: '', encounterId: undefined })] },
  });
  const [row] = await loot.ledger.rowsOf('all');
  assert.deepEqual([row.encounterId, row.bossName], [6001, 'First Warden']);
});

test('W6: Blizzard-normalized realms (hyphen dropped) match hyphenated roster realms; ilvl capped at 2000', async () => {
  const { loot, call } = await makeHarness();
  const imp = await call('officer', 'POST', ['ledger', 'import'], {
    body: { source: 'toolkit', awards: [award(1, { player: 'Hyphenalt-AzjolNerub', ilvl: 2001 }), award(2, { player: 'Hyphenalt-Azjol-Nerub' })] },
  });
  assert.equal(imp.status, 200);
  assert.equal(imp.body.imported, 2);
  const rows = await loot.ledger.rowsOf('all');
  const normalized = rows.find((r) => r.id === 'rf-rfaward-0001');
  assert.equal(normalized.cid, 'hbob0002');
  assert.equal(normalized.ilvl, null, 'same 1-2000 range as hand entry');
  assert.equal(rows.find((r) => r.id === 'rf-rfaward-0002').cid, 'hbob0002');
});

test('W6: a deleted toolkit award stays deleted on the next sync', async () => {
  const { loot, call } = await makeHarness();
  await call('officer', 'POST', ['ledger', 'import'], { body: { source: 'toolkit', awards: [award(1), award(2)] } });
  const del = await call('officer', 'DELETE', ['ledger', 'entry', 'rf-rfaward-0001']);
  assert.equal(del.body.deleted, true);
  const again = await call('officer', 'POST', ['ledger', 'import'], { body: { source: 'toolkit', awards: [award(1), award(2)] } });
  assert.equal(again.body.imported, 0);
  assert.deepEqual((await loot.ledger.rowsOf('all')).map((r) => r.id), ['rf-rfaward-0002']);
});

test('W6: toolkit import validates awards and stays officer-only', async () => {
  const { call } = await makeHarness();
  const denied = await call('alice', 'POST', ['ledger', 'import'], { body: { source: 'toolkit', awards: [award(1)] } });
  assert.equal(denied.status, 403);
  assert.equal((await call('officer', 'POST', ['ledger', 'import'], { body: { source: 'toolkit', awards: 'x' } })).status, 400);
  assert.equal((await call('officer', 'POST', ['ledger', 'import'], { body: { source: 'toolkit', awards: [] } })).status, 400);
  const bad = await call('officer', 'POST', ['ledger', 'preview'], {
    body: {
      source: 'toolkit',
      awards: [
        award(1, { rfAwardId: 'short' }),
        award(2, { rfAwardId: '../../etc' }),
        award(3, { itemId: -1 }),
        award(4, { at: 'yesterday' }),
        award(5, { player: '' }),
        award(6, { difficultyId: 99, ilvl: 'high', encounterId: 'x' }),
        'not an award',
      ],
    },
  });
  assert.equal(bad.status, 200);
  assert.equal(bad.body.total, 1);
  assert.equal(bad.body.rows[0].difficultyId, null);
  assert.equal(bad.body.rows[0].ilvl, null);
  assert.ok(bad.body.warnings.some((w) => w.startsWith('Skipped 6 malformed awards')));
});

const importCall = (call, body, user = 'officer') =>
  call(user, 'POST', ['ledger', 'import'], { body: { source: 'toolkit', ...body } });
const rowIds = async (loot) => (await loot.ledger.rowsOf('all')).map((r) => r.id).sort();

test('undone: an imported award leaves the ledger, also when edited by hand, with one audit entry; repeating changes nothing', async () => {
  const { loot, call, auditEvents, sent } = await makeHarness();
  await importCall(call, { awards: [award(1), award(2), award(3)] });
  assert.equal((await call('officer', 'POST', ['ledger', 'entry'], { body: { id: 'rf-rfaward-0001', note: 'fixed by hand' } })).status, 200);

  auditEvents.length = 0;
  sent.length = 0;
  const undone = ['rfaward-0001', 'rfaward-0002'];
  const res = await importCall(call, { awards: [], undone });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual(res.body.undone, undone);
  assert.equal(res.body.removed, 2);
  assert.equal(res.body.imported, 0);
  assert.deepEqual(await rowIds(loot), ['rf-rfaward-0003']);
  assert.deepEqual(auditEvents, [{ by: ids.officer, byName: 'officer', action: 'loot.ledger.undone', target: 'ledger', detail: { removed: 2 } }]);
  assert.ok(sent.some((s) => s.event === 'lootLedger' && s.discordId === ids.alice), 'the owner is told');

  sent.length = 0;
  const again = await importCall(call, { undone });
  assert.equal(again.status, 200);
  assert.deepEqual(again.body.undone, undone);
  assert.equal(again.body.removed, 0);
  assert.equal(auditEvents.length, 1);
  assert.equal(sent.length, 0);
  await loot.close();
});

test('undone: an id with no row yet blocks a copy arriving later, and wins within one call', async () => {
  const { loot, call, auditEvents } = await makeHarness();
  const early = await importCall(call, { undone: ['rfaward-0001'] });
  assert.equal(early.status, 200, JSON.stringify(early.body));
  assert.equal(early.body.removed, 0);
  assert.equal(auditEvents.length, 0, 'nothing was removed');
  const late = await importCall(call, { awards: [award(1)] });
  assert.equal(late.body.imported, 0);
  assert.equal(late.body.duplicates, 1);
  assert.equal(Object.hasOwn(late.body, 'undone'), false, 'the answer is unchanged without undone');

  const both = await importCall(call, { awards: [award(2), award(3)], undone: ['rfaward-0002'] });
  assert.equal(both.body.imported, 1);
  assert.equal(both.body.removed, 0);
  assert.deepEqual(await rowIds(loot), ['rf-rfaward-0003']);
  await loot.close();
});

test('undone: bad ids are skipped, the list is capped at 500, and it needs lootEdit', async () => {
  const { loot, call } = await makeHarness();
  await importCall(call, { awards: [award(1)] });
  const bad = await importCall(call, { undone: ['short', '../../etc/passwd', 7, null, 'x'.repeat(62)] });
  assert.equal(bad.status, 200, JSON.stringify(bad.body));
  assert.deepEqual(bad.body.undone, []);
  assert.equal((await importCall(call, { awards: [award(2)], undone: 'rfaward-0001' })).status, 400);
  const tooMany = Array.from({ length: 501 }, (_, i) => `rfaward-${String(i).padStart(4, '0')}`);
  assert.equal((await importCall(call, { undone: tooMany })).status, 400);
  assert.equal((await importCall(call, { undone: ['rfaward-0001'] }, 'alice')).status, 403);
  assert.equal((await importCall(call, { awards: [], undone: [] })).status, 400);
  assert.deepEqual(await rowIds(loot), ['rf-rfaward-0001']);
  assert.equal((await importCall(call, { undone: tooMany.slice(0, 500) })).body.removed, 1);
  await loot.close();
});

test('a character removed and added again keeps its loot, and its old rows stay editable', async () => {
  const { loot, call, postDoc } = await makeHarness();
  await call('officer', 'POST', ['ledger', 'import'], { body: { text: RCLC_RAW } });
  const before = (await call('alice', 'GET', ['ledger'])).body.rows.length;
  await postDoc('roster', 'team', [{ op: 'del', path: ['chars', 'halice01'] }]);
  // With the character gone, saving its row (with or without the old id) still works.
  const edit = await call('officer', 'POST', ['ledger', 'entry'], { body: { id: '1793158514-1', cid: 'halice01', note: 'kept' } });
  assert.equal(edit.status, 200, JSON.stringify(edit.body));
  await postDoc('roster', 'team', [
    set(['chars', 'halice02'], { player: 'palice01', name: 'Aegispal', realm: 'Area 52', class: 'PALADIN', spec: 66, status: 'main' }),
  ]);
  const after = (await call('alice', 'GET', ['ledger'])).body.rows;
  assert.equal(after.length, before);
  assert.ok(after.every((r) => r.cid === 'halice02'));
  await loot.close();
});

test('mapping an unknown answer after the import changes its rows, but not a kind set by hand', async () => {
  const { loot, call, postDoc } = await makeHarness();
  await call('officer', 'POST', ['ledger', 'import'], { body: { text: RCLC_RAW } });
  const id = '1786392000-5'; // "Custom Guild Button", saved as Other
  const kindNow = async () => (await loot.ledger.rowsOf('all')).find((r) => r.id === id).kind;
  const save = (body) => call('officer', 'POST', ['ledger', 'entry'], { body: { id, ...body } });

  // Saving the row without touching its kind doesn't pin it.
  assert.equal((await save({ kind: 'other', note: 'checked' })).status, 200);
  await postDoc('loot', 'settings', [set(['responses', 'custom-guild-button'], 'tier')]);
  assert.equal(await kindNow(), 'tier');

  // An officer setting Other by hand wins for good.
  assert.equal((await save({ note: 'still follows' })).status, 200);
  assert.equal(await kindNow(), 'tier');
  assert.equal((await save({ kind: 'other' })).status, 200);
  assert.equal(await kindNow(), 'other');
  assert.equal((await save({ note: 'again' })).status, 200);
  assert.equal(await kindNow(), 'other');
  await loot.close();
});

test('a row saved without the unmapped mark keeps its kind when its answer is mapped again', async () => {
  const { loot, call, postDoc } = await makeHarness();
  // Mapped to Other at import, so no mark: the same shape as rows saved before the mark.
  await postDoc('loot', 'settings', [set(['responses', 'custom-guild-button'], 'other')]);
  await call('officer', 'POST', ['ledger', 'import'], { body: { text: RCLC_RAW } });
  const row = async () => (await loot.ledger.rowsOf('all')).find((r) => r.id === '1786392000-5');
  await postDoc('loot', 'settings', [set(['responses', 'custom-guild-button'], 'tier')]);
  assert.equal((await row()).kind, 'other');
  assert.equal((await row()).unmapped, undefined);
  await loot.close();
});
