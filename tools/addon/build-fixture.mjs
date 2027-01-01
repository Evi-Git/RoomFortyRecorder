#!/usr/bin/env node
/**
 * [RoomFortyRecorder] Wave 6 (F2): deterministic `tools/addon/fixture_data.lua`
 * generator and drift check.
 *
 * Runs the real server `createAddonSync` bundle builder -> real Electron
 * `formatDataLua` serializer so any schema or serialization drift between
 * server, Electron, and the Lua 5.1 addon suite fails CI immediately.
 *
 * Usage:
 *   node --experimental-strip-types tools/addon/build-fixture.mjs
 *   node --experimental-strip-types tools/addon/build-fixture.mjs --check
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCollab } from '../../guild-cloud-server/collab.mjs';
import { registerRosterTypes } from '../../guild-cloud-server/roster.mjs';
import { registerLootTypes } from '../../guild-cloud-server/loot.mjs';
import { registerPlanType } from '../../guild-cloud-server/plans.mjs';
import { createAddonSync } from '../../guild-cloud-server/addon-sync.mjs';
import { createPersonal } from '../../guild-cloud-server/personal.mjs';
import { createPace } from '../../guild-cloud-server/pace.mjs';
import { formatDataLua } from '../../src/main/addon/luaFormat.ts';

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
);
const FIXTURE_PATH = path.join(ROOT, 'tools', 'addon', 'fixture_data.lua');

// Fixed synthetic timestamp (Wednesday in raid week 2026-12-15) for deterministic output.
const NOW = Date.UTC(2026, 11, 16, 12, 0, 0);
const WEEK = '2026-12-15';
const set = (p, value) => ({ op: 'set', path: p, value });

const IDS = {
  officer: '50000000001',
  alice: '50000000002',
  alexa: '50000000003',
};
const CAPS = {
  officer: [
    'planView',
    'planEditAll',
    'rosterView',
    'rosterEdit',
    'lootView',
    'lootEdit',
  ],
  // lootEdit puts Alice on the loot council in `loot.setup`.
  alice: ['planView', 'rosterView', 'lootView', 'lootEdit'],
  alexa: ['planView', 'rosterView', 'lootView'],
};

const who = (name) => ({ discordId: IDS[name], userName: name, owner: false });
const nameOf = (discordId) =>
  Object.keys(IDS).find((k) => IDS[k] === discordId);
const can = async (person, key) => (CAPS[person.userName] ?? []).includes(key);
const canUser = async (discordId, key) =>
  (CAPS[nameOf(discordId)] ?? []).includes(key);

const json = (res, status, body, headers = {}) => {
  res.status = status;
  res.body = body;
  res.headers = headers;
};
const fail = (res, status, error) => json(res, status, { error });
const readBody = async (req) => req.body ?? {};

const buildGeneratedFixture = async () => {
  const storage = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-addon-fixture-'));
  try {
    const collab = createCollab({
      storage,
      can,
      charactersOf: () => [],
      now: () => NOW,
      sweepMs: 3_600_000,
      log: () => {},
    });
    registerRosterTypes(collab);
    registerLootTypes(collab);
    registerPlanType(collab);

    let opSeq = 0;
    const post = async (user, type, id, ops) => {
      const res = {};
      opSeq += 1;
      await collab.handle(
        { method: 'POST', url: '/x', body: { opId: `fx-op-${opSeq}`, ops } },
        res,
        [type, id, 'ops'],
        { readBody, json, fail, person: who(user) },
      );
      if (res.status !== 200) {
        throw new Error(
          `Fixture collab op failed (${type}/${id}): ${JSON.stringify(res.body)}`,
        );
      }
    };

    // Synthetic guild roster (includes accented capital Ålexa for C7 coverage).
    await post('officer', 'roster', 'team', [
      set(['players', 'palice01'], {
        name: 'Alice',
        role: 'healer',
        discordId: IDS.alice,
        note: '',
        order: 1,
      }),
      set(['players', 'palexa02'], {
        name: 'Alexa',
        role: 'healer',
        discordId: IDS.alexa,
        note: '',
        order: 2,
      }),
      set(['chars', 'halice01'], {
        player: 'palice01',
        name: 'Aegispal',
        realm: 'Area 52',
        class: 'PALADIN',
        spec: 65,
        status: 'main',
      }),
      set(['chars', 'halexa02'], {
        player: 'palexa02',
        name: 'Ålexa',
        realm: 'Area 52',
        class: 'PRIEST',
        spec: 256,
        status: 'main',
      }),
    ]);

    // Lines with every look field, and an item (tools/addon/plan-look-contract.json).
    const { full } = JSON.parse(
      fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'plan-look-contract.json'), 'utf8'),
    );

    await post('officer', 'plan', `3420-16-${WEEK}`, [
      set(['rows', 'rabc1234'], {
        name: 'Aegispal',
        realm: 'Area 52',
        class: 'PALADIN',
        spec: 'Holy',
        order: 1,
        inactive: false,
      }),
      set(['rows', 'rdef5678'], {
        name: 'Ålexa',
        realm: 'Area 52',
        class: 'PRIEST',
        spec: 'Discipline',
        order: 2,
        inactive: false,
      }),
      set(['cds', 'cabc1234'], {
        row: 'rabc1234',
        spellId: 31821,
        t: 20,
        note: 'Fixture Aura Mastery',
      }),
      set(['cds', 'cdef5678'], {
        row: 'rdef5678',
        spellId: 62618,
        t: 135,
        note: 'Fixture Barrier',
      }),
      set(['cds', 'cfull001'], { row: 'rabc1234', ...full.cd }),
      set(['cds', 'citem001'], { row: 'rabc1234', ...full.item }),
      set(['notes', 'nfull001'], { who: 'row:rabc1234', ...full.note }),
      set(['abilities', '444001'], { kind: 'raid' }),
      set(['timeline'], { pullId: 'pull-fixture-1' }),
    ]);

    const loot = {
      table: async () => ({
        season: { id: 'smid2', label: 'Season 2' },
        raids: [
          {
            id: 1320,
            name: 'Synthetic Raid',
            bosses: [
              {
                encounterId: 3420,
                items: [
                  {
                    id: 900001,
                    name: 'Synthetic Trinket',
                    slot: 'TRINKET',
                    itemClass: 4,
                    subclass: 0,
                  },
                ],
              },
            ],
          },
        ],
      }),
      sims: { simsOf: async () => ({}) },
      ledger: { rowsOf: async () => [] },
    };

    const bossTimelines = {
      savedFor: async (encounterId, _difficultyId, pullId) => ({
        pullId: pullId ?? 'pull-fixture-1',
        timeline: {
          v: 1,
          pullId: pullId ?? 'pull-fixture-1',
          encounterId,
          duration: 330,
          phases: [
            { n: 1, t: 0, label: 'P1' },
            { n: 2, t: 120, label: 'P2' },
          ],
          casts: [
            { t: 12, spellId: 444001, kind: 'begin', npcId: 1 },
            // A channel: it lands at 15, then ticks to 18.
            { t: 15, spellId: 444001, kind: 'cast', npcId: 1, e: 18, ticks: [16, 17, 18] },
          ],
          abilities: {
            444001: { name: 'Void Eruption', npcId: 1, count: 5 },
          },
          npcs: {},
        },
      }),
    };

    // The pulls of tools/addon/pace-contract.json, picked by the real pace.mjs.
    const paceContract = JSON.parse(
      fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'pace-contract.json'), 'utf8'),
    );
    const pulls = Object.entries(paceContract.pace).flatMap(([key, { npc, kill, best }]) => {
      const [encounterId, difficultyId] = key.split('-').map(Number);
      return [[kill, 'kill'], [best, 'wipe']]
        .filter(([pull]) => pull)
        .map(([pull, result]) => ({
          id: `${key}-${result}`,
          encounterId,
          difficultyId,
          startedAt: pull.at * 1000,
          createdAt: (pull.at + pull.seconds) * 1000,
          duration: pull.seconds,
          result,
          reset: false,
          pace: { bosses: 1, npc, left: pull.left ?? 0 },
          hp: pull.hp,
        }));
    });
    const pace = createPace({
      pullDesk: () => ({ pullsFor: () => pulls, paceLine: async (id) => pulls.find((p) => p.id === id).hp }),
      log: () => {},
    });

    const personal = createPersonal({ storage, now: () => NOW, log: () => {} });
    const sync = createAddonSync({
      collab,
      loot,
      bossTimelines,
      pace,
      hub: null,
      personal,
      canUser,
      now: () => NOW,
      debounceMs: 5,
      log: () => {},
    });

    // Personal layer: Alexa's own edits (tools/addon/personal-contract.json) go in
    // through the real PUT, so the bundle carries her `personal` section.
    const contract = JSON.parse(
      fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'personal-contract.json'), 'utf8'),
    );
    const putRes = {};
    await sync.handle({ method: 'PUT', headers: {}, body: { buckets: contract.buckets } }, putRes, ['personal'], {
      json,
      fail,
      readBody,
      guild: 'fixture-guild',
      person: who('alexa'),
      can: async (key) => (CAPS.alexa ?? []).includes(key),
    });
    if (putRes.status !== 200) {
      throw new Error(`Fixture personal PUT failed: ${putRes.status} ${JSON.stringify(putRes.body)}`);
    }

    const res = {
      writeHead(status, h) {
        this.status = status;
        this.headers = h;
      },
      end() {
        this.ended = true;
      },
    };
    await sync.handle({ method: 'GET', headers: {} }, res, ['bundle'], {
      json,
      fail,
      guild: 'fixture-guild',
      person: who('alexa'),
      can: async (key) => (CAPS.alexa ?? []).includes(key),
    });
    if (res.status !== 200 || !res.body) {
      throw new Error(
        `Unexpected addon bundle response: ${res.status} ${JSON.stringify(res.body)}`,
      );
    }

    const header =
      '-- Generated by `node --experimental-strip-types tools/addon/build-fixture.mjs` (F2).\n' +
      '-- Real server `createAddonSync` bundle -> Electron `formatDataLua` output.\n';
    return header + formatDataLua(res.body);
  } finally {
    fs.rmSync(storage, { recursive: true, force: true });
  }
};

const checkOnly = process.argv.includes('--check');
const expected = await buildGeneratedFixture();

if (checkOnly) {
  let actual = '';
  try {
    actual = fs.readFileSync(FIXTURE_PATH, 'utf8');
  } catch {
    console.error(
      'tools/addon/fixture_data.lua is missing. Run: node --experimental-strip-types tools/addon/build-fixture.mjs',
    );
    process.exit(1);
  }
  if (actual !== expected) {
    console.error(
      'tools/addon/fixture_data.lua is out of date with server addon-sync + formatDataLua. Run: node --experimental-strip-types tools/addon/build-fixture.mjs',
    );
    process.exit(1);
  }
  console.log('fixture_data.lua OK (matches real addon-sync -> formatDataLua)');
} else {
  fs.writeFileSync(FIXTURE_PATH, expected, 'utf8');
  console.log(
    `Wrote tools/addon/fixture_data.lua (${Buffer.byteLength(expected, 'utf8')} bytes)`,
  );
}
