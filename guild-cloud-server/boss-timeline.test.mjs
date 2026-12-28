// boss-timeline-extract.mjs (the app's rules, ported) and boss-timeline.mjs
// (building, saving and serving timelines).
//
// The numbers asserted for the two real logs are the same ones
// src/__tests__/renderer/BossTimelineParity.test.ts gets from the app's own
// bossCasts / ourPhases: change them together.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { ALWAYS_CASTS, extractBossTimeline, MAX_CASTS, MAX_TICKS, NOT_CAST_NAMES, NOT_CASTS, SAME_CAST_WINDOW } from './boss-timeline-extract.mjs';
import { createBossTimelines, SAVED_V } from './boss-timeline.mjs';
import { createAnalysisPool } from './analysis-pool.mjs';
import { createPullDesk } from './pulldesk.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const LOGS = path.join(here, '../tests/logs/retail');
const ALTAR = fs.readFileSync(path.join(LOGS, 'coiled_altar_boss_hp.txt'), 'utf8');
const KITHIX = fs.readFileSync(path.join(LOGS, 'kithix_calibration.txt'), 'utf8');
const REFERENCE = {
  phases: [
    [0, 1],
    [120, 2],
    [220, 3],
  ],
  phaseNames: { 1: 'Stage One', 2: 'Stage Two', 3: 'Stage Three' },
  duration: 330,
  enemy: [
    [118, 1285847],
    [121, 1288624],
    [221, 1304028],
  ],
};
const sums = (casts) => casts.filter((c) => c.kind === 'cast').reduce((n, c) => n + c.spellId + Math.round(c.t * 10), 0);

// ---- Extraction (parity with the app) -------------------------------------------

test('coiled altar: the same boss casts as the app', () => {
  const out = extractBossTimeline(ALTAR, { encounterId: 3429 });
  assert.equal(out.v, 1);
  assert.equal(out.encounterId, 3429);
  assert.equal(out.duration, 323.7);
  const casts = out.casts.filter((c) => c.kind === 'cast');
  assert.equal(casts.length, 88);
  assert.deepEqual(
    casts.slice(0, 6).map((c) => [c.t, c.spellId]),
    [
      [0, 1282487],
      [2, 1299960],
      [9.4, 1283290],
      [11.5, 1283290],
      [13.2, 1283290],
      [14, 1283832],
    ],
  );
  assert.deepEqual(
    casts.slice(-3).map((c) => [c.t, c.spellId]),
    [
      [315, 1299960],
      [319.7, 1286918],
      [320, 1307184],
    ],
  );
  assert.equal(sums(out.casts), 114466306);
  // The two bosses of this fight, by creature ID, and no one else.
  assert.deepEqual(Object.keys(out.npcs).sort(), ['257911', '259854']);
  assert.equal(out.npcs[257911].name, "Zul'jan");
  // Cast starts are kept besides the successes, in time order.
  assert.ok(out.casts.some((c) => c.kind === 'begin'));
  assert.deepEqual(
    out.casts.map((c) => c.t),
    [...out.casts.map((c) => c.t)].sort((a, b) => a - b),
  );
  assert.equal(out.abilities[1283290].name, 'Noxious Ground');
  assert.equal(out.abilities[1283290].count, 9);
  assert.equal(out.abilities[1283290].npcId, 257911);
  // One phase without a reference kill.
  assert.deepEqual(out.phases, [{ n: 1, t: 0, label: 'Phase 1' }]);
});

test('coiled altar: phase starts found from a reference kill, as the app finds them', () => {
  const out = extractBossTimeline(ALTAR, { encounterId: 3429, reference: REFERENCE });
  assert.deepEqual(out.phases, [
    { n: 1, t: 0, label: 'Stage One' },
    { n: 2, t: 125.6, label: 'Stage Two' },
    { n: 3, t: 223.2, label: 'Stage Three' },
  ]);
});

test('kithix: the app finds no boss casts there either', () => {
  const out = extractBossTimeline(KITHIX, { encounterId: 3513 });
  assert.deepEqual(out.casts, []);
  assert.equal(out.duration, 292.1);
  assert.deepEqual(out.phases, [{ n: 1, t: 0, label: 'Phase 1' }]);
});

test('lines can come as an iterator; garbled and unknown lines are skipped, never thrown', () => {
  const lines = ALTAR.split('\n').slice(0, 60000);
  const clean = extractBossTimeline(lines, { encounterId: 3429 });
  const dirty = [];
  lines.forEach((l, i) => {
    dirty.push(l);
    if (i % 50 === 0) dirty.push('', 'not a log line', '1/1/2026 00:00:00.000  SPELL_CAST_SUCCESS,"', '9/9  SPELL_DAMAGE,,,,,,,', 'ENCOUNTER_START');
  });
  assert.deepEqual(extractBossTimeline(dirty, { encounterId: 3429 }), clean);
  assert.ok(clean.casts.length > 10);
  // Not even a log.
  for (const input of ['', 'hello\nworld\n', [], [null, 5, {}]]) {
    const out = extractBossTimeline(input);
    assert.deepEqual(out.casts, []);
    assert.equal(out.duration, 0);
  }
});

test('only the wanted encounter is read, and a reference we cannot use gives one phase', () => {
  const other = `${KITHIX}${ALTAR.split('\n').slice(0, 5000).join('\n')}\n`;
  assert.equal(extractBossTimeline(other, { encounterId: 3513 }).encounterId, 3513);
  assert.equal(extractBossTimeline(other, { encounterId: 3513 }).casts.length, 0);
  const second = extractBossTimeline(other, { encounterId: 3429 });
  assert.equal(second.encounterId, 3429);
  assert.ok(second.casts.length > 0);
  const odd = extractBossTimeline(ALTAR.split('\n').slice(0, 20000), { encounterId: 3429, reference: { phases: 'x', enemy: 5 } });
  assert.deepEqual(odd.phases, [{ n: 1, t: 0, label: 'Phase 1' }]);
});

test('at most 5,000 casts are kept', () => {
  const stamp = (ms) => {
    const s = Math.floor(ms / 1000);
    return `10/21/2026 23:${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}-4`;
  };
  const boss = 'Creature-0-1631-3004-15747-259854-00000F39DE';
  const player = 'Player-3676-0EA4ACAC';
  const lines = [`${stamp(0)}  ENCOUNTER_START,3429,"Test",15,20,3004`, `${stamp(0)}  COMBATANT_INFO,${player},1,270,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,62,[(1,2,1)],[(1,2,3)],[],[]`];
  const adv = (id, hp) => `${id},0000000000000000,${hp},${hp},0,0,0,-1,0,0,0,100.0,200.0,1,0.0,80`;
  for (let i = 0; i < 6500; i += 1) {
    // Each pass casts a different spell, 2 s apart (never merged).
    const t = 1000 + i * 2000;
    lines.push(`${stamp(t)}  SPELL_CAST_SUCCESS,${boss},"Boss",0xa48,0x0,0000000000000000,nil,0x80000000,0x80000000,${100000 + i},"Spell ${i}",0x1,${adv(boss, 5000000)}`);
  }
  lines.push(`${stamp(0)}  SPELL_DAMAGE,${player},"Evi-Realm",0x511,0x0,${boss},"Boss",0xa48,0x0,1,"Hit",0x1,${adv(boss, 5000000)},1000,1000,-1,1,0,0,0,nil,nil,nil`);
  const out = extractBossTimeline(lines, { encounterId: 3429 });
  assert.equal(MAX_CASTS, 5000);
  assert.equal(out.casts.length, 5000);
  assert.equal(out.casts[0].spellId, 100000);
  assert.equal(out.casts[4999].spellId, 104999);
  assert.equal(Object.keys(out.abilities).length, 5000);
});

test('procs are not casts and repeats within 1.5 s are one mark (cast and begin alike)', () => {
  const boss = 'Creature-0-1631-3004-15747-259854-00000F39DE';
  const boss2 = 'Creature-0-1631-3004-15747-259854-00000F39DF';
  const player = 'Player-3676-0EA4ACAC';
  const adv = (id) => `${id},0000000000000000,5000000,5000000,0,0,0,-1,0,0,0,100.0,200.0,1,0.0,80`;
  const at = (s) => `10/21/2026 23:00:${String(s).padStart(2, '0')}.000-4`;
  const cast = (s, who, id, name = 'Thing') => `${at(s)}  SPELL_CAST_SUCCESS,${who},"Boss",0xa48,0x0,0000000000000000,nil,0x80000000,0x80000000,${id},"${name}",0x1,${adv(who)}`;
  const begin = (s, who, id) => `${at(s)}  SPELL_CAST_START,${who},"Boss",0xa48,0x0,0000000000000000,nil,0x80000000,0x80000000,${id},"Thing",0x1`;
  const lines = [
    `${at(0)}  ENCOUNTER_START,3429,"Test",15,20,3004`,
    `${at(0)}  SPELL_DAMAGE,${player},"Evi-Realm",0x511,0x0,${boss},"Boss",0xa48,0x0,1,"Hit",0x1,${adv(boss)},1000,1000,-1,1,0,0,0,nil,nil,nil`,
    `${at(0)}  SPELL_DAMAGE,${player},"Evi-Realm",0x511,0x0,${boss2},"Boss",0xa48,0x0,1,"Hit",0x1,${adv(boss2)},1000,1000,-1,1,0,0,0,nil,nil,nil`,
    begin(5, boss, 777),
    begin(5, boss2, 777),
    cast(7, boss, 777),
    cast(7, boss2, 777),
    cast(9, boss, 777),
    cast(9, boss, 204255, 'Soul Fragment'),
    cast(12, boss, 888, 'Other'),
    cast(12, boss, 889, 'Other'),
  ];
  const out = extractBossTimeline(lines, { encounterId: 3429 });
  assert.deepEqual(
    out.casts.map((c) => [c.t, c.spellId, c.kind]),
    [
      [5, 777, 'begin'],
      [7, 777, 'cast'],
      [9, 777, 'cast'],
      [12, 888, 'cast'],
    ],
  );
  assert.equal(out.abilities[777].count, 2);
});

// ---- How long a cast lasts --------------------------------------------------------

test('coiled altar: the channel lasts 8 s with 8 ticks, and instant hits stay points', () => {
  const out = extractBossTimeline(ALTAR, { encounterId: 3429 });
  const lasting = (id) => out.casts.filter((c) => c.spellId === id && c.kind === 'cast').map((c) => [c.t, c.e, c.ticks?.length]);
  // Fangs of the Coiled Altar: its damage is another spell ID with the same name.
  assert.deepEqual(lasting(1282487), [
    [0, 8, 8],
    [85.1, 93.1, 8],
  ]);
  assert.deepEqual(out.casts.find((c) => c.spellId === 1282487).ticks, [1, 2, 3, 4, 5, 6, 7, 8]);
  // Dread Bolt: one hit each, cast every 2 s. Sever: a cast, then one hit.
  for (const id of [1307184, 1299684]) assert.ok(lasting(id).every(([, e]) => e === undefined), String(id));
  // A cast start never lasts by itself.
  assert.ok(out.casts.every((c) => c.kind === 'cast' || (c.e === undefined && c.ticks === undefined)));
  for (const c of out.casts.filter((x) => x.e !== undefined)) {
    assert.ok(c.ticks.length >= 3 && c.ticks[0] >= c.t && c.ticks.at(-1) === c.e, JSON.stringify(c));
  }
});

// Lines of a made-up fight. Times are seconds with up to three decimals.
const BOSS = 'Creature-0-1631-3004-15747-259854-00000F39DE';
const TOTEM = 'Creature-0-1631-3004-15747-111111-00000F39DF';
const STRANGER = 'Creature-0-1631-3004-15747-222222-00000F39E0';
const RAIDERS = ['Player-3676-0EA4ACAC', 'Player-3676-0EA4ACAD'];
const fight = (...lines) => {
  const at = (s) => {
    const ms = Math.round(s * 1000);
    return `10/21/2026 23:${String(Math.floor(ms / 60000)).padStart(2, '0')}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}-4`;
  };
  const adv = (id) => `${id},0000000000000000,5000000,5000000,0,0,0,-1,0,0,0,100.0,200.0,1,0.0,80`;
  const none = '0000000000000000,nil,0x80000000,0x80000000';
  const kinds = {
    cast: (t, id, name, who = BOSS) => `${at(t)}  SPELL_CAST_SUCCESS,${who},"Boss",0xa48,0x0,${none},${id},"${name}",0x1,${adv(who)}`,
    begin: (t, id, name) => `${at(t)}  SPELL_CAST_START,${BOSS},"Boss",0xa48,0x0,${none},${id},"${name}",0x1`,
    hit: (t, id, name, who = BOSS, whom = RAIDERS[0], flags = '0x514') =>
      `${at(t)}  SPELL_DAMAGE,${who},"X",0xa48,0x0,${whom},"Y",${flags},0x0,${id},"${name}",0x1,${adv(whom)},1000,1000,-1,1,0,0,0,nil,nil,nil`,
    miss: (t, id, name) => `${at(t)}  SPELL_PERIODIC_MISSED,${BOSS},"X",0xa48,0x0,${RAIDERS[0]},"Y",0x514,0x0,${id},"${name}",0x1,ABSORB,nil,500,500`,
    summon: (t, who) => `${at(t)}  SPELL_SUMMON,${BOSS},"Boss",0xa48,0x0,${who},"Totem",0xa48,0x0,5,"Summon",0x1`,
  };
  return [
    `${at(0)}  ENCOUNTER_START,3429,"Test",15,20,3004`,
    `${at(0)}  SPELL_DAMAGE,${RAIDERS[0]},"Evi-Realm",0x511,0x0,${BOSS},"Boss",0xa48,0x0,1,"Hit",0x1,${adv(BOSS)},9000,9000,-1,1,0,0,0,nil,nil,nil`,
    ...lines.sort((a, b) => a[1] - b[1]).map(([kind, ...rest]) => kinds[kind](...rest)),
  ];
};
const lengths = (...lines) =>
  extractBossTimeline(fight(...lines), { encounterId: 3429 })
    .casts.filter((c) => c.kind === 'cast')
    .map((c) => (c.e === undefined ? [c.t, c.spellId] : [c.t, c.spellId, c.e, c.ticks]));

test('ticks: raiders hit together are one, absorbed ones count, a long wait ends it, two are not enough', () => {
  assert.deepEqual(
    lengths(
      ['cast', 10, 700, 'Beam'],
      ['hit', 11, 700, 'Beam'],
      ['hit', 11.3, 700, 'Beam', BOSS, RAIDERS[1]],
      ['miss', 12, 700, 'Beam'],
      ['hit', 13, 700, 'Beam'],
      // 3.6 s later: something else (a leftover, another raider walking in).
      ['hit', 16.6, 700, 'Beam'],
      ['cast', 30, 700, 'Beam'],
      ['hit', 31, 700, 'Beam'],
      ['hit', 32, 700, 'Beam'],
      // The first tick may not be further away than that either.
      ['cast', 40, 700, 'Beam'],
      ...[43.6, 44.6, 45.6].map((t) => ['hit', t, 700, 'Beam']),
    ),
    [[10, 700, 13, [11, 12, 13]], [30, 700], [40, 700]],
  );
});

test('ticks belong to the latest cast: the next one of the ability ends it, its cast start too', () => {
  const every = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => ['hit', from + i, 700, 'Beam']);
  assert.deepEqual(lengths(['cast', 10, 700, 'Beam'], ['cast', 15, 700, 'Beam'], ...every(11, 18)), [
    [10, 700, 14, [11, 12, 13, 14]],
    // Logged in the same instant as the cast: its first tick.
    [15, 700, 18, [15, 16, 17, 18]],
  ]);
  assert.deepEqual(lengths(['cast', 10, 700, 'Beam'], ['begin', 14.5, 700, 'Beam'], ['cast', 16.5, 700, 'Beam'], ...every(11, 19)), [
    [10, 700, 14, [11, 12, 13, 14]],
    [16.5, 700, 19, [17, 18, 19]],
  ]);
});

test('damage while it is still being cast gives the cast start no length', () => {
  const lines = fight(['begin', 10, 700, 'Beam'], ['cast', 14, 700, 'Beam'], ...[11, 12, 13].map((t) => ['hit', t, 700, 'Beam']));
  assert.deepEqual(
    extractBossTimeline(lines, { encounterId: 3429 }).casts.map((c) => [c.t, c.kind, c.e]),
    [
      [10, 'begin', undefined],
      [14, 'cast', undefined],
    ],
  );
});

test('ticks under another spell ID count by name, unless that ID is an ability of its own', () => {
  const hits = (id, name, who) => [11, 12, 13].map((t) => ['hit', t, id, name, who]);
  assert.deepEqual(lengths(['cast', 10, 700, 'Beam'], ...hits(701, 'Beam')), [[10, 700, 13, [11, 12, 13]]]);
  assert.deepEqual(lengths(['cast', 10, 700, 'Beam'], ...hits(701, 'Ray')), [[10, 700]]);
  // 701 is cast by itself: its damage is never 700's.
  assert.deepEqual(lengths(['cast', 10, 700, 'Beam'], ['cast', 30, 701, 'Beam'], ...hits(701, 'Beam')), [[10, 700], [30, 701]]);
  // Its own ID is a series: the name isn't asked.
  assert.deepEqual(lengths(['cast', 10, 700, 'Beam'], ...hits(700, 'Beam'), ['hit', 14, 701, 'Beam']), [[10, 700, 13, [11, 12, 13]]]);
});

test('only the same enemy or its summons tick, and only on our side', () => {
  const hits = (who, whom, flags) => [11, 12, 13].map((t) => ['hit', t, 700, 'Beam', who, whom, flags]);
  assert.deepEqual(lengths(['cast', 10, 700, 'Beam'], ...hits(STRANGER)), [[10, 700]]);
  assert.deepEqual(lengths(['cast', 10, 700, 'Beam'], ['summon', 5, TOTEM], ...hits(TOTEM)), [[10, 700, 13, [11, 12, 13]]]);
  // Two bosses: each one's damage is its own.
  assert.deepEqual(lengths(['cast', 10, 700, 'Beam'], ['cast', 30, 800, 'Other', STRANGER], ...hits(STRANGER)), [[10, 700], [30, 800]]);
  // ...and a namesake cast by the other one ends nothing, by the same one it does.
  const beam = [11, 12, 13, 14, 15].map((t) => ['hit', t, 701, 'Beam']);
  assert.deepEqual(lengths(['cast', 10, 700, 'Beam'], ['cast', 13.5, 800, 'Beam', STRANGER], ...beam)[0], [10, 700, 15, [11, 12, 13, 14, 15]]);
  assert.deepEqual(lengths(['cast', 10, 700, 'Beam'], ['cast', 13.5, 800, 'Beam'], ...beam)[0], [10, 700, 13, [11, 12, 13]]);
  // The same spell by the other one is the same lane: it does end it.
  assert.deepEqual(lengths(['cast', 10, 700, 'Beam'], ['cast', 13.5, 700, 'Beam', STRANGER], ...beam)[0], [10, 700, 13, [11, 12, 13]]);
  // An enemy standing in it is no tick; a raider's pet is.
  assert.deepEqual(lengths(['cast', 10, 700, 'Beam'], ...hits(BOSS, STRANGER, '0xa48')), [[10, 700]]);
  assert.deepEqual(lengths(['cast', 10, 700, 'Beam'], ...hits(BOSS, STRANGER, '0x2114')), [[10, 700, 13, [11, 12, 13]]]);
});

test('a very long one keeps its real end and the first ticks', () => {
  const [[, , e, ticks]] = lengths(['cast', 10, 700, 'Aura'], ...Array.from({ length: MAX_TICKS + 20 }, (_, i) => ['hit', 11 + i, 700, 'Aura']));
  assert.equal(e, 10 + MAX_TICKS + 20);
  assert.equal(ticks.length, MAX_TICKS);
  assert.equal(ticks[0], 11);
});

test('the counting rules match the app (src/parsing/MeterRules.ts)', () => {
  const source = fs.readFileSync(path.join(here, '../src/parsing/MeterRules.ts'), 'utf8');
  const setOf = (name) => {
    const body = new RegExp(`export const ${name} = new Set\\(\\[([\\s\\S]*?)\\]\\);`).exec(source)?.[1] ?? '';
    return body.replace(/\/\/.*$/gm, '');
  };
  const numbers = (name) => [...setOf(name).matchAll(/\d+/g)].map((m) => Number(m[0])).sort((a, b) => a - b);
  assert.deepEqual([...NOT_CASTS].sort((a, b) => a - b), numbers('NOT_CASTS'));
  assert.deepEqual([...ALWAYS_CASTS].sort((a, b) => a - b), numbers('ALWAYS_CASTS'));
  assert.deepEqual([...NOT_CAST_NAMES], [...setOf('NOT_CAST_NAMES').matchAll(/'([^']+)'/g)].map((m) => m[1]));
  assert.equal(SAME_CAST_WINDOW, Number(/SAME_CAST_WINDOW = ([\d.]+);/.exec(source)?.[1]));
});

// ---- The pool's second job kind ---------------------------------------------------

const SMALL = zlib.gzipSync(`${ALTAR.split('\n').slice(0, 60000).join('\n')}\n`);

test('the analysis pool builds a timeline in its worker and inline, the same', async () => {
  const worker = createAnalysisPool({});
  const inline = createAnalysisPool({ inline: true });
  try {
    const a = await worker.run('timeline', SMALL, { encounterId: 3429, reference: REFERENCE }, { priority: 'high' });
    const b = await inline.run('timeline', SMALL, { encounterId: 3429, reference: REFERENCE });
    const direct = extractBossTimeline(zlib.gunzipSync(SMALL).toString('utf8'), { encounterId: 3429, reference: REFERENCE });
    assert.deepEqual(a.timeline, direct);
    assert.deepEqual(b.timeline, direct);
    assert.ok(a.timeline.casts.length > 10);
    assert.equal(a.report, undefined);
    assert.equal(worker.stats().mode, 'worker');
  } finally {
    worker.close();
    inline.close();
  }
});

// ---- The route (a fake pull desk) ---------------------------------------------------

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.now();
const pull = (id, ago, extra = {}) => ({
  id,
  encounterId: 3429,
  difficultyId: 16,
  startedAt: NOW - ago * DAY,
  createdAt: NOW - ago * DAY,
  night: '2026-11-30',
  result: 'kill',
  duration: 300,
  hasFull: true,
  reset: false,
  ...extra,
});

const makeDesk = (pulls, { logs = {}, builds = [] } = {}) => {
  const pool = createAnalysisPool({ inline: true });
  const desk = {
    pulls,
    logs: { ...logs },
    builds,
    pullsFor: (encounterId = null, difficultyId = null) =>
      desk.pulls.filter((p) => (encounterId === null || p.encounterId === encounterId) && (difficultyId === null || p.difficultyId === difficultyId)),
    readFullLog: async (id) => {
      if (!desk.logs[id]) throw Object.assign(new Error('gone'), { code: 'ENOENT' });
      return desk.logs[id];
    },
    buildTimeline: async (gz, options, opts) => {
      desk.builds.push({ options, priority: opts?.priority });
      await new Promise((resolve) => setTimeout(resolve, 20));
      return (await pool.run('timeline', gz, options, opts)).timeline;
    },
    ready: async () => {},
    close: () => pool.close(),
  };
  return desk;
};

const asked = async (timelines, query) => {
  const res = {};
  await timelines.handle({ method: 'GET' }, res, [], {
    url: new URL(`http://x/?${query}`),
    json: (r, status, body) => Object.assign(r, { status, body }),
    fail: (r, status, error) => Object.assign(r, { status, body: { error } }),
  });
  return res;
};

const setup = async (desk) => {
  const storage = await fsp.mkdtemp(path.join(os.tmpdir(), 'rf-timeline-'));
  const timelines = createBossTimelines({ storage, pullDesk: () => desk, backfillDelayMs: -1, referenceMs: 0, log: () => {} });
  const get = async (query) => {
    const res = {};
    const url = new URL(`http://x/api/guild/g/plans/timeline?${query}`);
    await timelines.handle(
      { method: 'GET' },
      res,
      [],
      {
        url,
        json: (r, status, body) => Object.assign(r, { status, body }),
        fail: (r, status, error) => Object.assign(r, { status, body: { error } }),
      },
    );
    return res;
  };
  const file = (id) => path.join(storage, 'pulldesk', 'timelines', `${id}.json`);
  return { storage, timelines, get, file, desk };
};

const cleanup = [];
test.after(async () => {
  cleanup.forEach((fn) => fn());
});
const fixture = async (pulls, options) => {
  const desk = makeDesk(pulls, options);
  const s = await setup(desk);
  cleanup.push(() => {
    desk.close();
    s.timelines.close();
    fs.rmSync(s.storage, { recursive: true, force: true });
  });
  return s;
};

test('without a pullId the newest kill is chosen, and the pulls list has kills and wipes, newest first', async () => {
  const { get, file } = await fixture(
    [
      pull('old-kill', 10),
      pull('new-kill', 3),
      pull('newest-wipe', 1, { result: 'wipe' }),
      pull('reset', 0.5, { result: 'wipe', duration: 4, reset: true }),
      pull('no-log', 2, { hasFull: false }),
      pull('heroic', 1, { difficultyId: 15 }),
      pull('other-boss', 1, { encounterId: 3513 }),
    ],
    { logs: { 'old-kill': SMALL, 'new-kill': SMALL, 'newest-wipe': SMALL } },
  );
  const res = await get('encounterId=3429&difficultyId=16');
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.pull.id, 'new-kill');
  assert.equal(res.body.pull.hasTimeline, true);
  assert.equal(res.body.pull.result, 'kill');
  assert.deepEqual(Object.keys(res.body.pull).sort(), ['duration', 'hasTimeline', 'id', 'night', 'result', 'startedAt']);
  assert.deepEqual(
    res.body.pulls.map((p) => [p.id, p.hasTimeline]),
    [
      ['newest-wipe', false],
      ['new-kill', true],
      ['old-kill', false],
    ],
  );
  const t = res.body.timeline;
  assert.equal(t.v, 1);
  assert.equal(t.pullId, 'new-kill');
  assert.equal(t.encounterId, 3429);
  assert.equal(t.difficultyId, 16);
  assert.ok(t.casts.length > 10);
  assert.ok(fs.existsSync(file('new-kill')), 'saved');
  const onDisk = JSON.parse(fs.readFileSync(file('new-kill'), 'utf8'));
  assert.equal(onDisk.phaseSource, 'none');
  assert.ok(Object.keys(onDisk._enemy).length > 0);
  const { _enemy, phaseSource, ...contract } = onDisk;
  assert.equal(contract.v, SAVED_V, 'the file has its own version');
  assert.deepEqual({ ...contract, v: 1 }, t, 'private keys are never sent');
  assert.equal(_enemy === undefined || phaseSource === undefined, false);
});

test('a pullId picks that pull (a wipe too); another boss or difficulty, or a pull without anything, is 404', async () => {
  const { get, desk } = await fixture([pull('kill', 3), pull('wipe', 2, { result: 'wipe' }), pull('no-log', 1, { hasFull: false })], { logs: { kill: SMALL, wipe: SMALL } });
  const wipe = await get('encounterId=3429&difficultyId=16&pullId=wipe');
  assert.equal(wipe.status, 200);
  assert.equal(wipe.body.pull.id, 'wipe');
  assert.equal(wipe.body.timeline.pullId, 'wipe');
  assert.equal(wipe.body.pulls.length, 2);
  for (const query of [
    'encounterId=3513&difficultyId=16&pullId=kill',
    'encounterId=3429&difficultyId=15&pullId=kill',
    'encounterId=3429&difficultyId=16&pullId=no-log',
    'encounterId=3429&difficultyId=16&pullId=nope',
    'encounterId=3429&difficultyId=16&pullId=../../x',
  ]) {
    const res = await get(query);
    assert.equal(res.status, 404, query);
    assert.deepEqual(res.body, { error: 'That pull has no full log or timeline' });
  }
  assert.equal(desk.builds.length, 1, 'nothing else was built');
});

test('no kill, or only kills whose logs are gone: 404 with the contract message', async () => {
  const none = await fixture([pull('wipe', 1, { result: 'wipe' }), pull('gone', 2, { hasFull: false })], { logs: { wipe: SMALL } });
  const res = await none.get('encounterId=3429&difficultyId=16');
  assert.equal(res.status, 404);
  assert.deepEqual(res.body, { error: 'No kill with a full log yet for this boss' });
  // The index says there is a full log, the file is gone: the kill before it is used.
  const gone = await fixture([pull('lost', 1), pull('kept', 5)], { logs: { kept: SMALL } });
  const next = await gone.get('encounterId=3429&difficultyId=16');
  assert.equal(next.status, 200);
  assert.equal(next.body.pull.id, 'kept');
});

test('400 "Pick a boss and difficulty" for a missing or non-numeric id', async () => {
  const { get, desk } = await fixture([pull('kill', 1)], { logs: { kill: SMALL } });
  for (const query of ['', 'encounterId=3429', 'difficultyId=16', 'encounterId=abc&difficultyId=16', 'encounterId=3429&difficultyId=', 'encounterId=0&difficultyId=16', 'encounterId=1.5&difficultyId=16', 'encounterId=-3&difficultyId=16']) {
    const res = await get(query);
    assert.equal(res.status, 400, query);
    assert.deepEqual(res.body, { error: 'Pick a boss and difficulty' });
  }
  assert.equal(desk.builds.length, 0);
});

test('requests for one pull share one build; later requests read the saved file', async () => {
  const { get, desk, timelines, storage } = await fixture([pull('kill', 1)], { logs: { kill: SMALL } });
  const answers = await Promise.all([1, 2, 3, 4].map(() => get('encounterId=3429&difficultyId=16')));
  assert.equal(desk.builds.length, 1);
  assert.equal(desk.builds[0].priority, 'high');
  answers.forEach((a) => {
    assert.equal(a.status, 200);
    assert.deepEqual(a.body.timeline, answers[0].body.timeline);
  });
  // A fresh module reads the file, not the log.
  const again = createBossTimelines({ storage, pullDesk: () => desk, backfillDelayMs: -1, log: () => {} });
  const res = {};
  await again.handle({ method: 'GET' }, res, [], {
    url: new URL('http://x/?encounterId=3429&difficultyId=16'),
    json: (r, status, body) => Object.assign(r, { status, body }),
    fail: (r, status, error) => Object.assign(r, { status, body: { error } }),
  });
  assert.equal(res.status, 200);
  assert.equal(desk.builds.length, 1);
  assert.deepEqual(res.body.timeline, answers[0].body.timeline);
  timelines.close();
  again.close();
});

test('a saved timeline is served after the full log is gone, and still listed', async () => {
  const { get, desk, file } = await fixture([pull('kill', 1)], { logs: { kill: SMALL } });
  const first = await get('encounterId=3429&difficultyId=16');
  assert.equal(first.status, 200);
  // The clean-up deletes the log and clears hasFull.
  desk.logs = {};
  desk.pulls[0].hasFull = false;
  const second = await get('encounterId=3429&difficultyId=16');
  assert.equal(second.status, 200);
  assert.deepEqual(second.body.timeline, first.body.timeline);
  assert.equal(second.body.pulls[0].hasTimeline, true);
  assert.equal((await get('encounterId=3429&difficultyId=16&pullId=kill')).status, 200);
  assert.ok(fs.existsSync(file('kill')));
  assert.equal(desk.builds.length, 1);
});

test('savedIds lists the pulls with a saved timeline, including new ones', async () => {
  const { get, timelines, desk } = await fixture([pull('kill', 1)], { logs: { kill: SMALL } });
  assert.deepEqual([...(await timelines.savedIds())], []);
  assert.equal((await get('encounterId=3429&difficultyId=16')).status, 200);
  desk.logs = {};
  assert.deepEqual([...(await timelines.savedIds())], ['kill']);
});

test('a damaged saved file is built again from the log', async () => {
  const { get, desk, file } = await fixture([pull('kill', 1)], { logs: { kill: SMALL } });
  await get('encounterId=3429&difficultyId=16');
  fs.writeFileSync(file('kill'), '{ not json');
  const storage = path.dirname(path.dirname(path.dirname(file('kill'))));
  const fresh = createBossTimelines({ storage, pullDesk: () => desk, backfillDelayMs: -1, log: () => {} });
  const res = {};
  await fresh.handle({ method: 'GET' }, res, [], {
    url: new URL('http://x/?encounterId=3429&difficultyId=16'),
    json: (r, status, body) => Object.assign(r, { status, body }),
    fail: (r, status, error) => Object.assign(r, { status, body: { error } }),
  });
  assert.equal(res.status, 200);
  assert.equal(desk.builds.length, 2);
  assert.equal(JSON.parse(fs.readFileSync(file('kill'), 'utf8')).pullId, 'kill');
  fresh.close();
});

test('a reference kill from the top logs gives the timeline its phases', async () => {
  const { get, storage } = await fixture([pull('kill', 1)], { logs: { kill: zlib.gzipSync(ALTAR) } });
  const tracks = path.join(storage, 'toplogs', 'tracks');
  fs.mkdirSync(tracks, { recursive: true });
  const row = { code: 'AbCdEfGh', fight: 4, name: 'Someone' };
  fs.writeFileSync(path.join(storage, 'toplogs', 'rankings.json'), JSON.stringify({ lastCrawl: 0, sets: { '3429:5:262:world': { at: 0, rows: [row] }, '9999:5:262:world': { at: 0, rows: [] } } }));
  fs.writeFileSync(
    path.join(tracks, 'AbCdEfGh-4-someone.json'),
    JSON.stringify({ code: 'AbCdEfGh', fight: 4, name: 'Someone', encounterId: 3429, kill: true, duration: 330, casts: [], phases: REFERENCE.phases, phaseNames: REFERENCE.phaseNames, enemy: REFERENCE.enemy }),
  );
  const res = await get('encounterId=3429&difficultyId=16');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.timeline.phases, [
    { n: 1, t: 0, label: 'Stage One' },
    { n: 2, t: 125.6, label: 'Stage Two' },
    { n: 3, t: 223.2, label: 'Stage Three' },
  ]);
  assert.equal(res.body.timeline.casts.filter((c) => c.kind === 'cast').length, 88);
});

const writeReference = (storage, { key = '3429:5:262:world', phaseNames = REFERENCE.phaseNames } = {}) => {
  const tracks = path.join(storage, 'toplogs', 'tracks');
  fs.mkdirSync(tracks, { recursive: true });
  fs.writeFileSync(path.join(storage, 'toplogs', 'rankings.json'), JSON.stringify({ lastCrawl: 0, sets: { [key]: { at: 0, rows: [{ code: 'AbCdEfGh', fight: 4, name: 'Someone' }] } } }));
  fs.writeFileSync(
    path.join(tracks, 'AbCdEfGh-4-someone.json'),
    JSON.stringify({ code: 'AbCdEfGh', fight: 4, name: 'Someone', encounterId: 3429, kill: true, duration: 330, casts: [], phases: REFERENCE.phases, phaseNames, enemy: REFERENCE.enemy }),
  );
};

test('a Mythic reference kill never gives phases to a Heroic timeline', async () => {
  const { get, storage } = await fixture([pull('heroic', 1, { difficultyId: 15 }), pull('mythic', 2)], { logs: { heroic: SMALL, mythic: SMALL } });
  writeReference(storage); // wclDifficulty 5 = Mythic
  const heroic = await get('encounterId=3429&difficultyId=15');
  assert.equal(heroic.status, 200);
  assert.deepEqual(heroic.body.timeline.phases, [{ n: 1, t: 0, label: 'Phase 1' }]);
  const mythic = await get('encounterId=3429&difficultyId=16');
  assert.equal(mythic.body.timeline.pullId, 'mythic');
  assert.equal(mythic.body.timeline.phases.length >= 1, true);
});

test('phases are found later, once, when a reference kill turns up (and then stay put)', async () => {
  const { get, storage, desk, file } = await fixture([pull('kill', 1)], { logs: { kill: zlib.gzipSync(ALTAR) } });
  const first = await get('encounterId=3429&difficultyId=16');
  assert.deepEqual(first.body.timeline.phases, [{ n: 1, t: 0, label: 'Phase 1' }]);
  assert.equal(JSON.parse(fs.readFileSync(file('kill'), 'utf8')).phaseSource, 'none');
  // The log is cleaned up; then a reference appears.
  desk.logs = {};
  desk.pulls[0].hasFull = false;
  writeReference(storage);
  const second = await get('encounterId=3429&difficultyId=16');
  assert.deepEqual(second.body.timeline.phases, [
    { n: 1, t: 0, label: 'Stage One' },
    { n: 2, t: 125.6, label: 'Stage Two' },
    { n: 3, t: 223.2, label: 'Stage Three' },
  ]);
  assert.equal(second.body.timeline.casts.length, first.body.timeline.casts.length);
  assert.equal(JSON.parse(fs.readFileSync(file('kill'), 'utf8')).phaseSource, 'reference');
  assert.equal(desk.builds.length, 1, 'no second build');
  // A newer reference with other names moves nothing.
  writeReference(storage, { phaseNames: { 1: 'A', 2: 'B', 3: 'C' } });
  const third = await get('encounterId=3429&difficultyId=16');
  assert.deepEqual(third.body.timeline.phases, second.body.timeline.phases);
});

test('a file saved without the enemy casts is built again once while the log exists', async () => {
  const { get, desk, file } = await fixture([pull('kill', 1)], { logs: { kill: SMALL } });
  fs.mkdirSync(path.dirname(file('kill')), { recursive: true });
  fs.writeFileSync(file('kill'), JSON.stringify({ v: 1, pullId: 'kill', encounterId: 3429, difficultyId: 16, duration: 1, phases: [{ n: 1, t: 0, label: 'Phase 1' }], casts: [], abilities: {}, npcs: {} }));
  const res = await get('encounterId=3429&difficultyId=16');
  assert.equal(res.status, 200);
  assert.ok(res.body.timeline.casts.length > 10);
  assert.ok(Object.keys(JSON.parse(fs.readFileSync(file('kill'), 'utf8'))._enemy).length > 0);
  await get('encounterId=3429&difficultyId=16');
  assert.equal(desk.builds.length, 1);
  // Without a log it is served as it is.
  const old = await fixture([pull('kill', 1, { hasFull: false })]);
  fs.mkdirSync(path.dirname(old.file('kill')), { recursive: true });
  fs.writeFileSync(old.file('kill'), JSON.stringify({ v: 1, pullId: 'kill', encounterId: 3429, difficultyId: 16, duration: 1, phases: [{ n: 1, t: 0, label: 'Phase 1' }], casts: [], abilities: {}, npcs: {} }));
  const kept = await old.get('encounterId=3429&difficultyId=16');
  assert.equal(kept.status, 200);
  assert.equal(old.desk.builds.length, 0);
});

test('a failed build is not tried again at once, and one request tries at most two builds', async () => {
  const { get, desk } = await fixture([pull('bad1', 1), pull('good', 2), pull('bad2', 3)], { logs: { bad1: Buffer.from('not gzip'), good: SMALL, bad2: Buffer.from('nope') } });
  const first = await get('encounterId=3429&difficultyId=16');
  assert.equal(first.status, 200);
  assert.equal(first.body.pull.id, 'good');
  assert.equal(desk.builds.length, 2, 'bad1, then good');
  const second = await get('encounterId=3429&difficultyId=16');
  assert.equal(second.body.pull.id, 'good');
  assert.equal(desk.builds.length, 2, 'bad1 is skipped without a build');
  const direct = await get('encounterId=3429&difficultyId=16&pullId=bad1');
  assert.equal(direct.status, 500);
  assert.deepEqual(direct.body, { error: "This pull's timeline couldn't be built" });
  assert.equal(desk.builds.length, 2);
  // Three bad kills: two builds, then the contract's 404.
  const bad = await fixture([pull('a', 1), pull('b', 2), pull('c', 3)], { logs: { a: Buffer.from('x'), b: Buffer.from('y'), c: Buffer.from('z') } });
  const none = await bad.get('encounterId=3429&difficultyId=16');
  assert.equal(none.status, 404);
  assert.deepEqual(none.body, { error: 'No kill with a full log yet for this boss' });
  assert.equal(bad.desk.builds.length, 2);
});

test('a bigger full log that replaces the first builds the timeline again', async () => {
  const half = zlib.gzipSync(`${ALTAR.split('\n').slice(0, 30000).join('\n')}\n`);
  const { timelines, get, desk } = await fixture([pull('kill', 1)], { logs: { kill: half } });
  const first = await get('encounterId=3429&difficultyId=16');
  const before = first.body.timeline.casts.length;
  desk.logs.kill = SMALL;
  timelines.onFullLog({ id: 'kill', encounterId: 3429, difficultyId: 16, result: 'kill' }, { replaced: true });
  await timelines.idle();
  const second = await get('encounterId=3429&difficultyId=16');
  assert.ok(second.body.timeline.casts.length > before, `${second.body.timeline.casts.length} > ${before}`);
  assert.equal(desk.builds.at(-1).priority, 'background');
  // A wipe is never rebuilt.
  timelines.onFullLog({ id: 'w', encounterId: 3429, difficultyId: 16, result: 'wipe' }, { replaced: true });
  await timelines.idle();
  assert.equal(desk.builds.length, 2);
});

test('a request does not wait behind a queued background build', async () => {
  const desk = makeDesk([pull('kill', 1)], { logs: { kill: SMALL } });
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const build = desk.buildTimeline;
  desk.buildTimeline = async (gz, options, opts) => {
    if (opts?.priority === 'background') await gate;
    return build(gz, options, opts);
  };
  const s = await setup(desk);
  cleanup.push(() => {
    release();
    desk.close();
    s.timelines.close();
    fs.rmSync(s.storage, { recursive: true, force: true });
  });
  s.timelines.onFullLog({ id: 'kill', encounterId: 3429, difficultyId: 16, result: 'kill' });
  await new Promise((resolve) => setTimeout(resolve, 20));
  const res = await s.get('encounterId=3429&difficultyId=16');
  assert.equal(res.status, 200);
  assert.deepEqual(desk.builds.map((b) => b.priority), ['high']);
  release();
  await s.timelines.idle();
  assert.equal(res.body.timeline.pullId, 'kill');
});

// ---- Background builds -----------------------------------------------------------------

test('onFullLog queues kills only (not wipes, not imported pulls) and builds them in the background', async () => {
  const { timelines, desk, file } = await fixture([], { logs: { kill: SMALL, wipe: SMALL, wcl: SMALL } });
  timelines.onFullLog({ id: 'wipe', encounterId: 3429, difficultyId: 16, result: 'wipe' });
  timelines.onFullLog({ id: 'wcl', encounterId: 3429, difficultyId: 16, result: 'kill', source: 'wcl' });
  timelines.onFullLog({ id: '../bad', encounterId: 3429, difficultyId: 16, result: 'kill' });
  timelines.onFullLog(null);
  timelines.onFullLog({ id: 'kill', encounterId: 3429, difficultyId: 233, result: 'kill' });
  await timelines.idle();
  assert.equal(desk.builds.length, 1);
  assert.equal(desk.builds[0].priority, 'background');
  assert.ok(fs.existsSync(file('kill')));
  assert.ok(!fs.existsSync(file('wipe')));
  assert.ok(!fs.existsSync(file('wcl')));
  const saved = JSON.parse(fs.readFileSync(file('kill'), 'utf8'));
  assert.equal(saved.difficultyId, 16, 'flex Mythic is Mythic');
  // Already saved: a second notice builds nothing.
  timelines.onFullLog({ id: 'kill', encounterId: 3429, difficultyId: 16, result: 'kill' });
  await timelines.idle();
  assert.equal(desk.builds.length, 1);
});

test('the start-up pass builds the missing timelines of kills with a full log, one at a time', async () => {
  const lines = [];
  const desk = makeDesk(
    [pull('a', 5), pull('b', 4), pull('c', 3, { result: 'wipe' }), pull('d', 2, { hasFull: false }), pull('e', 1)],
    { logs: { a: SMALL, b: SMALL, c: SMALL, e: SMALL } },
  );
  let running = 0;
  let overlap = 0;
  const build = desk.buildTimeline;
  desk.buildTimeline = async (...args) => {
    running += 1;
    overlap = Math.max(overlap, running);
    try {
      return await build(...args);
    } finally {
      running -= 1;
    }
  };
  const storage = await fsp.mkdtemp(path.join(os.tmpdir(), 'rf-timeline-'));
  cleanup.push(() => {
    desk.close();
    fs.rmSync(storage, { recursive: true, force: true });
  });
  // b already has its timeline.
  fs.mkdirSync(path.join(storage, 'pulldesk', 'timelines'), { recursive: true });
  fs.writeFileSync(path.join(storage, 'pulldesk', 'timelines', 'b.json'), JSON.stringify({ v: SAVED_V, pullId: 'b', casts: [] }));
  const timelines = createBossTimelines({ storage, pullDesk: () => desk, backfillDelayMs: 20, log: (line) => lines.push(line) });
  await new Promise((resolve) => setTimeout(resolve, 60));
  await timelines.idle();
  assert.deepEqual(desk.builds.map((b) => b.priority), ['background', 'background']);
  assert.equal(overlap, 1);
  assert.deepEqual(lines, ['[pulldesk] Built 2 boss timelines']);
  assert.ok(fs.existsSync(path.join(storage, 'pulldesk', 'timelines', 'a.json')));
  assert.ok(fs.existsSync(path.join(storage, 'pulldesk', 'timelines', 'e.json')));
  assert.ok(!fs.existsSync(path.join(storage, 'pulldesk', 'timelines', 'c.json')));
  timelines.close();
});

test('the start-up pass reads an older saved timeline again once while its log exists, and keeps its phases', async () => {
  const { get, timelines, desk, storage, file } = await fixture(
    [pull('kill', 5), pull('wipe', 4, { result: 'wipe' }), pull('no-log', 3, { hasFull: false }), pull('new', 2), pull('other-wipe', 1, { result: 'wipe' })],
    { logs: { kill: zlib.gzipSync(ALTAR), wipe: SMALL, new: SMALL, 'other-wipe': SMALL } },
  );
  const phases = [
    { n: 1, t: 0, label: 'Stage One' },
    { n: 2, t: 99, label: 'Pinned here' },
  ];
  const old = (pullId, extra = {}) =>
    JSON.stringify({ v: 1, pullId, encounterId: 3429, difficultyId: 16, duration: 1, phases: [{ n: 1, t: 0, label: 'Phase 1' }], casts: [{ t: 1, spellId: 5, kind: 'cast', npcId: 1 }], abilities: {}, npcs: {}, _enemy: { 5: [1] }, phaseSource: 'none', ...extra });
  fs.mkdirSync(path.dirname(file('kill')), { recursive: true });
  fs.writeFileSync(file('kill'), old('kill', { phases, phaseSource: 'reference' }));
  fs.writeFileSync(file('wipe'), old('wipe'));
  fs.writeFileSync(file('no-log'), old('no-log'));
  writeReference(storage);

  // Until then an older file answers, and a request reads no log for it.
  assert.deepEqual((await get('encounterId=3429&difficultyId=16&pullId=kill')).body.timeline.casts, [{ t: 1, spellId: 5, kind: 'cast', npcId: 1 }]);
  assert.equal(desk.builds.length, 0);

  assert.equal(await timelines.backfill(), 3, 'both old ones with a log, and the kill without a timeline');
  const read = (id) => JSON.parse(fs.readFileSync(file(id), 'utf8'));
  assert.equal(read('kill').v, SAVED_V);
  assert.ok(read('kill').casts.some((c) => c.e === 8));
  // Cooldowns are stored by phase: a phase start found before doesn't move.
  assert.deepEqual(read('kill').phases, phases);
  assert.equal(read('kill').phaseSource, 'reference');
  assert.equal(read('wipe').v, SAVED_V);
  assert.equal(read('new').v, SAVED_V);
  // Its log is gone: the old one is all there is, and still good.
  assert.equal(read('no-log').v, 1);
  assert.equal((await get('encounterId=3429&difficultyId=16&pullId=no-log')).status, 200);
  assert.ok(!fs.existsSync(file('other-wipe')));

  assert.equal(await timelines.backfill(), 0, 'once');
});

test('an older saved timeline survives a log that cannot be read', async () => {
  const { timelines, file } = await fixture([pull('kill', 5)], { logs: { kill: Buffer.from('not gzip') } });
  fs.mkdirSync(path.dirname(file('kill')), { recursive: true });
  const body = JSON.stringify({ v: 1, pullId: 'kill', encounterId: 3429, difficultyId: 16, duration: 1, phases: [], casts: [], abilities: {}, npcs: {}, _enemy: {}, phaseSource: 'none' });
  fs.writeFileSync(file('kill'), body);
  assert.equal(await timelines.backfill(), 0);
  assert.equal(fs.readFileSync(file('kill'), 'utf8'), body);
  assert.equal((await timelines.savedFor(3429, 16)).pullId, 'kill');
});

// A request that finds phases for an old file while the start-up pass reads the
// same pull's log again. `slow(file, body)` says which step of the request waits.
const WHOLE = zlib.gzipSync(ALTAR);
const race = async (t, slow) => {
  // What a server before version 2 saved: no phases yet, no lengths.
  const first = await fixture([pull('kill', 5)], { logs: { kill: WHOLE } });
  await first.get('encounterId=3429&difficultyId=16');
  const saved = JSON.parse(fs.readFileSync(first.file('kill'), 'utf8'));
  assert.equal(saved.phaseSource, 'none');
  const old = JSON.stringify({ ...saved, v: 1, casts: saved.casts.map(({ e, ticks, ...cast }) => (void e, void ticks, cast)) });

  const { get, timelines, desk, storage, file } = await fixture([pull('kill', 5)], { logs: { kill: WHOLE } });
  fs.mkdirSync(path.dirname(file('kill')), { recursive: true });
  fs.writeFileSync(file('kill'), old);
  writeReference(storage);
  let asking = null;
  const wait = () => new Promise((resolve) => setTimeout(resolve, 250));
  const { rename, readFile } = fsp;
  t.mock.method(fsp, 'rename', async (from, to) => {
    if (asking && to === file('kill') && slow === 'write' && JSON.parse(fs.readFileSync(from, 'utf8')).v === 1) await wait();
    return rename(from, to);
  });
  t.mock.method(fsp, 'readFile', async (name, ...rest) => {
    const body = await readFile(name, ...rest);
    if (asking && slow === 'reference' && String(name).includes('tracks')) await wait();
    return body;
  });
  // The log has been read; now someone opens the boss, and the rebuild is saved.
  const build = desk.buildTimeline;
  desk.buildTimeline = async (...args) => {
    const out = await build(...args);
    asking = get('encounterId=3429&difficultyId=16&pullId=kill');
    await new Promise((resolve) => setTimeout(resolve, 20));
    return out;
  };
  await timelines.backfill();
  const answer = await asking;
  return { answer, onDisk: JSON.parse(fs.readFileSync(file('kill'), 'utf8')), after: await get('encounterId=3429&difficultyId=16&pullId=kill') };
};

for (const slow of ['write', 'reference']) {
  test(`a request during the re-read never puts the older timeline back (its ${slow} is slow)`, async (t) => {
    const { answer, onDisk, after } = await race(t, slow);
    assert.equal(answer.status, 200);
    assert.equal(onDisk.v, SAVED_V);
    assert.ok(onDisk.casts.some((c) => c.e !== undefined), 'lengths on disk');
    assert.ok(after.body.timeline.casts.some((c) => c.e !== undefined), 'and in memory');
    // The phases someone was shown are the ones that stay.
    assert.ok(onDisk.phases.length >= 2);
    assert.deepEqual(onDisk.phases, answer.body.timeline.phases);
  });
}

test('an old file still being read when the rebuild is saved does not come back from memory', async (t) => {
  const { get, timelines, file } = await fixture([pull('kill', 5)], { logs: { kill: SMALL } });
  fs.mkdirSync(path.dirname(file('kill')), { recursive: true });
  fs.writeFileSync(file('kill'), JSON.stringify({ v: 1, pullId: 'kill', encounterId: 3429, difficultyId: 16, duration: 1, phases: [{ n: 1, t: 0, label: 'Phase 1' }], casts: [], abilities: {}, npcs: {}, _enemy: {}, phaseSource: 'none' }));
  const { readFile } = fsp;
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  let held = false;
  t.mock.method(fsp, 'readFile', async (name, ...rest) => {
    const body = await readFile(name, ...rest);
    if (!held && name === file('kill')) {
      held = true;
      await gate;
    }
    return body;
  });
  const asking = get('encounterId=3429&difficultyId=16&pullId=kill');
  while (!held) await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(await timelines.backfill(), 1);
  release();
  await asking;
  assert.ok((await get('encounterId=3429&difficultyId=16&pullId=kill')).body.timeline.casts.length > 10);
});

test('the pass counts only what it built: a log that is gone after all is none', async () => {
  const { timelines, file } = await fixture([pull('kill', 5)], { logs: {} });
  fs.mkdirSync(path.dirname(file('kill')), { recursive: true });
  const body = JSON.stringify({ v: 1, pullId: 'kill', encounterId: 3429, difficultyId: 16, duration: 1, phases: [], casts: [], abilities: {}, npcs: {}, _enemy: {}, phaseSource: 'none' });
  fs.writeFileSync(file('kill'), body);
  assert.equal(await timelines.backfill(), 0);
  assert.equal(fs.readFileSync(file('kill'), 'utf8'), body);
});

// ---- With the real pull desk -------------------------------------------------------------

const slice = (() => {
  const all = fs.readFileSync(path.join(LOGS, 'beloren_boss_hp.txt'), 'utf8').split('\n');
  const start = all.findIndex((l) => l.includes('  ENCOUNTER_START,'));
  const end = all.findIndex((l) => l.includes('  ENCOUNTER_END,'));
  return `${all.slice(start, end + 1).join('\n')}\n`;
})();
const METERS = { v: 4, source: 'app', bucketSeconds: 5, duration: 172, damage: [], healing: [], taken: [], mitigation: [] };
const BELOREN = zlib.gzipSync(`${slice}ROOMFORTY_METERS ${JSON.stringify(METERS)}\n`);
// The same fight as a kill (the log's ENCOUNTER_END says whether it was one).
const BELOREN_KILL = zlib.gzipSync(`${slice.replace(/(ENCOUNTER_END,3182,[^\n]*,)0,(\d+)\s*\n/, '$11,$2\n')}ROOMFORTY_METERS ${JSON.stringify(METERS)}\n`);

const realDesk = async (storage, extra = {}) => {
  let bossTimelines = null;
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
    onFullLog: (p, info) => bossTimelines.onFullLog(p, info),
    ...extra,
  });
  bossTimelines = createBossTimelines({ storage, pullDesk: () => desk, backfillDelayMs: -1, log: () => {} });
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
  return { desk, bossTimelines, call };
};

test('a stored full log of a kill gets its timeline at once and keeps it through the log clean-up', async () => {
  const storage = await fsp.mkdtemp(path.join(os.tmpdir(), 'rf-timeline-real-'));
  const { desk, bossTimelines, call } = await realDesk(storage);
  cleanup.push(() => {
    desk.close();
    bossTimelines.close();
    fs.rmSync(storage, { recursive: true, force: true });
  });
  const claim = async (result, ago) =>
    (
      await call('POST', ['backfill'], {
        encounterId: 3182,
        encounterName: "Belo'ren, Child of Al'ar",
        difficultyId: 16,
        startedAt: Date.now() - ago * DAY,
        duration: 172,
        result,
        bossPercent: 61,
      })
    ).body.pullId;
  const kill = await claim(true, 60);
  const wipe = await claim(false, 61);
  assert.equal((await call('PUT', ['pulls', kill, 'log'], BELOREN_KILL)).body.status, 'ready');
  assert.equal((await call('PUT', ['pulls', wipe, 'log'], BELOREN)).body.status, 'ready');
  assert.equal((await call('PUT', ['pulls', kill, 'full'], BELOREN_KILL)).body.status, 'stored');
  assert.equal(desk.pullsFor(3182, 16).find((p) => p.id === kill).result, 'kill');
  assert.equal((await call('PUT', ['pulls', wipe, 'full'], BELOREN)).body.status, 'stored');
  await bossTimelines.idle();
  const timelines = path.join(storage, 'pulldesk', 'timelines');
  assert.deepEqual(fs.readdirSync(timelines), [`${kill}.json`], 'a kill gets one, a wipe does not');
  const saved = JSON.parse(fs.readFileSync(path.join(timelines, `${kill}.json`), 'utf8'));
  assert.equal(saved.pullId, kill);
  assert.equal(saved.encounterId, 3182);
  assert.equal(saved.difficultyId, 16);
  assert.ok(saved.casts.length > 0);

  // The accessors the route reads.
  assert.deepEqual(desk.pullsFor(3182, 16).map((p) => p.id).sort(), [kill, wipe].sort());
  assert.deepEqual(desk.pullsFor(3182, 15), []);
  assert.equal((await desk.readFullLog(kill)).length, BELOREN_KILL.length);

  // Age both logs past the retention and run the clean-up.
  const indexFile = path.join(storage, 'pulldesk', 'index.json');
  const index = JSON.parse(fs.readFileSync(indexFile, 'utf8'));
  index.pulls.forEach((p) => {
    p.logAt = Date.now() - 400 * DAY;
    p.createdAt = Date.now() - 400 * DAY;
  });
  fs.writeFileSync(indexFile, JSON.stringify(index));
  desk.close();
  bossTimelines.close();
  const again = await realDesk(storage);
  cleanup.push(() => {
    again.desk.close();
    again.bossTimelines.close();
  });
  assert.equal(await again.desk.housekeep(), 2);
  assert.ok(!fs.existsSync(path.join(storage, 'pulldesk', 'full', `${kill}.log.gz`)), 'the full log is gone');
  assert.deepEqual(fs.readdirSync(timelines), [`${kill}.json`], 'the timeline is not');
});

test('the daily clean-up first builds the timelines still missing, then deletes the logs', async () => {
  const storage = await fsp.mkdtemp(path.join(os.tmpdir(), 'rf-timeline-hk-'));
  let bossTimelines = null;
  const seen = [];
  const { desk, bossTimelines: made, call } = await realDesk(storage, {
    onHousekeep: async () => {
      seen.push(fs.readdirSync(path.join(storage, 'pulldesk', 'full')).length);
      await bossTimelines.backfill();
      seen.push(fs.readdirSync(path.join(storage, 'pulldesk', 'timelines')).length);
    },
  });
  bossTimelines = made;
  cleanup.push(() => {
    desk.close();
    made.close();
    fs.rmSync(storage, { recursive: true, force: true });
  });
  const id = (await call('POST', ['backfill'], { encounterId: 3182, encounterName: 'x', difficultyId: 16, startedAt: Date.now() - 60 * DAY, duration: 172, result: true, bossPercent: 0 })).body.pullId;
  await call('PUT', ['pulls', id, 'log'], BELOREN_KILL);
  await call('PUT', ['pulls', id, 'full'], BELOREN_KILL);
  await made.idle();
  fs.rmSync(path.join(storage, 'pulldesk', 'timelines'), { recursive: true, force: true }); // as if its build had failed
  const index = JSON.parse(fs.readFileSync(path.join(storage, 'pulldesk', 'index.json'), 'utf8'));
  index.pulls.forEach((p) => {
    p.logAt = Date.now() - 400 * DAY;
    p.createdAt = Date.now() - 400 * DAY;
  });
  desk.close();
  made.close();
  fs.writeFileSync(path.join(storage, 'pulldesk', 'index.json'), JSON.stringify(index));
  fs.mkdirSync(path.join(storage, 'pulldesk', 'timelines'), { recursive: true });
  seen.length = 0;
  const again = await realDesk(storage, {
    onHousekeep: async () => {
      seen.push(fs.readdirSync(path.join(storage, 'pulldesk', 'full')).length);
      await bossTimelines.backfill();
      seen.push(fs.readdirSync(path.join(storage, 'pulldesk', 'timelines')).length);
    },
  });
  bossTimelines = again.bossTimelines;
  cleanup.push(() => {
    again.desk.close();
    again.bossTimelines.close();
  });
  assert.equal(await again.desk.housekeep(), 1);
  assert.deepEqual(seen, [1, 1], 'the log was still there, and the timeline was built from it');
  assert.equal(fs.readdirSync(path.join(storage, 'pulldesk', 'full')).length, 0);
  assert.equal(fs.readdirSync(path.join(storage, 'pulldesk', 'timelines')).length, 1);
});

test('savedFor (addon bundle) reads saved timelines only: the chosen pull, else the newest saved kill', async () => {
  const { get, timelines, desk } = await fixture(
    [pull('old-kill', 10), pull('new-kill', 3), pull('a-wipe', 2, { result: 'wipe' }), pull('heroic', 1, { difficultyId: 15 })],
    { logs: { 'old-kill': SMALL, 'new-kill': SMALL, 'a-wipe': SMALL, heroic: SMALL } },
  );
  // Nothing saved yet: no answer, and nothing is built for it.
  assert.equal(await timelines.savedFor(3429, 16, null), null);
  assert.equal(desk.builds.length, 0);

  assert.equal((await get('encounterId=3429&difficultyId=16&pullId=old-kill')).status, 200);
  assert.equal((await get('encounterId=3429&difficultyId=16&pullId=a-wipe')).status, 200);
  const builds = desk.builds.length;

  // The newest *saved* kill (new-kill has no timeline yet).
  const newest = await timelines.savedFor(3429, 16, null);
  assert.equal(newest.pullId, 'old-kill');
  assert.equal(newest.timeline.pullId, 'old-kill');
  assert.equal(newest.timeline._enemy, undefined, 'public shape');
  assert.equal(newest.timeline.phaseSource, undefined);
  // A plan's chosen pull wins, a wipe too.
  assert.equal((await timelines.savedFor(3429, 16, 'a-wipe')).pullId, 'a-wipe');
  // A chosen pull of another difficulty, or an unknown one, falls back.
  assert.equal((await timelines.savedFor(3429, 16, 'heroic')).pullId, 'old-kill');
  assert.equal((await timelines.savedFor(3429, 16, '../x')).pullId, 'old-kill');
  assert.equal(await timelines.savedFor(3429, 15, null), null);
  assert.equal(desk.builds.length, builds, 'savedFor never builds');
});
