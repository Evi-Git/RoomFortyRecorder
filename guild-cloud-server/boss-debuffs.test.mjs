// boss-debuffs-extract.mjs (what counts as a boss debuff) and boss-debuffs.mjs
// (reading, storing, merging and serving them).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { extractBossDebuffs } from './boss-debuffs-extract.mjs';
import { createBossDebuffs, KEEP_PULLS, MAX_SPELLS, mergeDebuffs } from './boss-debuffs.mjs';
import { createAnalysisPool } from './analysis-pool.mjs';
import { createPullDesk } from './pulldesk.mjs';
import { freePort, stopChild, until } from './test-helpers.mjs';

const dir = path.dirname(fileURLToPath(import.meta.url));
const LOGS = path.join(dir, '../tests/logs/retail');

const temp = [];
const tempDir = async () => {
  const made = await fsp.mkdtemp(path.join(os.tmpdir(), 'rf-debuffs-'));
  temp.push(made);
  return made;
};
test.after(() => temp.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

// ---- Made-up logs ---------------------------------------------------------------------

const stamp = (s) => `4/30/2026 20:${String(Math.floor(s / 60)).padStart(2, '0')}:${(s % 60).toFixed(4).padStart(7, '0')}`;
const unit = (guid, name, flags) => `${guid},${name === 'nil' ? 'nil' : `"${name}"`},${flags},0x80000000`;
const BOSS = unit('Creature-0-1-1-1-100-000001', 'Big, Bad Boss', '0x10a48');
const NOBODY = unit('0000000000000000', 'nil', '0x80000000');
const AAA = unit('Player-1-00000001', 'Aaa-Realm', '0x514');
const BBB = unit('Player-1-00000002', 'Bbb-Realm', '0x514');
const CCC = unit('Player-1-00000003', 'Ccc-Realm', '0x514');
const PET = unit('Creature-0-1-1-1-200-000002', 'Treant', '0x2114');
const CONTROLLED = unit('Creature-0-1-1-1-300-000003', 'Turned Add', '0x2148');
const COPY = unit('Creature-0-1-1-1-400-000004', 'Aaa', '0xa48');
const ENEMY = unit('Creature-0-1-1-1-500-000005', 'Add', '0xa48');

const at = (s, text) => `${stamp(s)}  ${text}`;
const aura = (s, event, from, to, id, name, extra = '') => at(s, `SPELL_AURA_${event},${from},${to},${id},"${name}",0x1,DEBUFF${extra}`);
const on = (s, from, to, id, name = `Spell ${id}`) => aura(s, 'APPLIED', from, to, id, name);
const off = (s, from, to, id, name = `Spell ${id}`) => aura(s, 'REMOVED', from, to, id, name);
const info = (s, who, spec) => at(s, `COMBATANT_INFO,${who.split(',')[0]},${Array(23).fill(0).join(',')},${spec},[(1,2,3)],(0),[],[]`);
const died = (s, who, feign = 0) => at(s, `UNIT_DIED,${NOBODY},${who},${feign}`);
const fight = (lines, { from = 0, to = 100, id = 3000 } = {}) =>
  [at(from, `ENCOUNTER_START,${id},"Made Up, the Boss",16,20,1`), ...lines, at(to, `ENCOUNTER_END,${id},"Made Up, the Boss",16,20,0,${(to - from) * 1000}`)].join('\n');

const read = (lines, options) => extractBossDebuffs(fight(lines, options), { encounterId: 3000 });
const ids = (debuffs) => debuffs.map((d) => d.id).sort((a, b) => a - b);

test('counts, roles, times, sources and first, with no raider names or ids', () => {
  const out = read([
    info(0, AAA, 250),
    info(0, BBB, 257),
    info(0, CCC, 64),
    on(10, BOSS, AAA, 1, 'Burn, "slowly"'.replaceAll('"', '')),
    on(10, BOSS, BBB, 1, 'Burn, slowly'),
    on(10, BOSS, CCC, 1, 'Burn, slowly'),
    off(14, BOSS, AAA, 1),
    off(16.04, BOSS, BBB, 1),
    off(22, BOSS, CCC, 1),
    on(30, BOSS, AAA, 1, 'Burn, slowly'),
    off(36, BOSS, AAA, 1),
  ]);
  assert.deepEqual(out, [
    { id: 1, name: 'Burn, slowly', hits: 4, people: 3, tanks: 1, healers: 1, dps: 1, seconds: 12, typical: 6, stacks: 0, refreshed: false, source: ['Big, Bad Boss'], first: 10 },
  ]);
  assert.doesNotMatch(JSON.stringify(out), /Player-|Aaa|Bbb|Ccc/);
});

test('stacks and refreshes are noted; buffs, pets as targets and other encounters are not', () => {
  const out = read([
    on(1, BOSS, AAA, 2),
    aura(2, 'APPLIED_DOSE', BOSS, AAA, 2, 'Spell 2', ',2'),
    aura(3, 'APPLIED_DOSE', BOSS, AAA, 2, 'Spell 2', ',5'),
    aura(4, 'REMOVED_DOSE', BOSS, AAA, 2, 'Spell 2', ',4'),
    on(5, BOSS, AAA, 3),
    aura(6, 'REFRESH', BOSS, AAA, 3, 'Spell 3'),
    at(7, `SPELL_AURA_APPLIED,${BOSS},${AAA},4,"A buff",0x1,BUFF`),
    on(8, BOSS, PET, 5),
    on(9, BOSS, ENEMY, 6),
  ]);
  assert.deepEqual(out.map((d) => [d.id, d.stacks, d.refreshed]), [[2, 5, true], [3, 0, true]]);
  assert.deepEqual(extractBossDebuffs(fight([on(1, BOSS, AAA, 2)], { id: 9 }), { encounterId: 3000 }), []);
});

test('a spell our side casts or applies anywhere is left out; the copy onto a pet is not that', () => {
  const out = read([
    // From a guardian, a mind controlled unit and a player: never boss debuffs.
    on(1, PET, AAA, 10),
    on(1, CONTROLLED, AAA, 11),
    on(1, AAA, BBB, 12),
    // The boss has these too, but our side uses them: reflected.
    on(2, BOSS, AAA, 20),
    on(2, BOSS, AAA, 21),
    on(2, BOSS, AAA, 22),
    at(3, `SPELL_CAST_SUCCESS,${BBB},${ENEMY},20,"Spell 20",0x1,0,0`),
    on(4, BBB, ENEMY, 21),
    on(5, PET, CCC, 22),
    // A raider's boss debuff, copied onto their own pet: still the boss's.
    on(6, BOSS, AAA, 30),
    on(6, AAA, PET, 30),
    // No unit is the fight itself.
    on(7, NOBODY, AAA, 40),
  ]);
  assert.deepEqual(ids(out), [30, 40]);
  assert.deepEqual(out.find((d) => d.id === 40).source, []);
});

test('times cut short by a death or the end of the pull, or started before it, do not count', () => {
  const out = read(
    [
      off(3, BOSS, AAA, 1), // on them from before: no time, no hit
      on(10, BOSS, AAA, 1),
      off(13, BOSS, AAA, 1),
      on(20, BOSS, AAA, 1),
      off(69.9, BOSS, AAA, 1), // removed, then the death
      died(70, AAA),
      on(20, BOSS, BBB, 1),
      died(80, BBB),
      off(80, BOSS, BBB, 1), // the death, then removed
      on(20, BOSS, CCC, 1),
      died(21, CCC, 1), // Feign Death
      off(28, BOSS, CCC, 1),
      on(30, BOSS, CCC, 1),
      off(99.8, BOSS, CCC, 1), // cleared as the pull ended
      on(40, BOSS, BBB, 2), // still up at the end
    ],
    { to: 100 },
  );
  const [one, two] = [1, 2].map((id) => out.find((d) => d.id === id));
  assert.deepEqual([one.hits, one.people, one.seconds, one.typical], [5, 3, 8, 5.5]);
  assert.deepEqual([two.hits, two.seconds, two.typical], [1, 0, 0]);
});

test('a source named like a raider (a copy of them) is not kept, and at most three are', () => {
  const lines = [on(1, COPY, AAA, 1), ...['One', 'Two', 'Three', 'Four'].map((n, i) => on(2 + i, unit(`Creature-0-1-1-1-6-00000${i}`, n, '0xa48'), BBB, 1))];
  assert.deepEqual(read(lines)[0].source, ['One', 'Two', 'Three']);
});

test('breaking a fear or root does not make it ours', () => {
  const out = read([
    on(1, BOSS, AAA, 1),
    on(1, BOSS, BBB, 2),
    // Broken by a raider, who is named as the source.
    at(3, `SPELL_AURA_BROKEN,${CCC},${AAA},1,"Spell 1",0x1,DEBUFF`),
    at(3, `SPELL_AURA_BROKEN_SPELL,${PET},${BBB},2,"Spell 2",0x1,99,"Bolt",32,DEBUFF`),
    off(3, BOSS, AAA, 1),
    off(3, BOSS, BBB, 2),
  ]);
  assert.deepEqual(out.map((d) => [d.id, d.seconds]), [[1, 2], [2, 2]]);
});

test("a player's spell logged with no unit is told by its flags", () => {
  const unitless = (flags) => unit('0000000000000000', 'nil', flags);
  const out = read([on(1, unitless('0x511'), AAA, 376105), on(1, unitless('0x512'), BBB, 376105), on(2, unitless('0xa48'), AAA, 2), on(2, unitless('0x10a48'), AAA, 3), on(2, unitless('0xa18'), AAA, 4)]);
  assert.deepEqual(ids(out), [2, 3, 4]);
});

test('a log without years that runs over New Year keeps its times', () => {
  const line = (when, text) => `${when}  ${text}`;
  const out = extractBossDebuffs(
    [
      line('12/31 23:59:50.000', 'ENCOUNTER_START,3000,"x",16,20,1'),
      line('12/31 23:59:55.000', `SPELL_AURA_APPLIED,${BOSS},${AAA},1,"Spell 1",0x1,DEBUFF`),
      line('1/1 00:00:05.000', `SPELL_AURA_REMOVED,${BOSS},${AAA},1,"Spell 1",0x1,DEBUFF`),
      line('1/1 00:00:06.000', `SPELL_AURA_APPLIED,${BOSS},${AAA},2,"Spell 2",0x1,DEBUFF`),
      line('1/1 00:00:30.000', 'ENCOUNTER_END,3000,"x",16,20,0,40000'),
    ].join('\n'),
  );
  assert.deepEqual(out.map((d) => [d.id, d.seconds, d.first]), [[1, 10, 5], [2, 0, 16]]);
});

test('the pool reads debuffs in its worker and inline, the same', async () => {
  const text = fight([on(1, BOSS, unit('Player-1-00000004', 'Zoë-Realm', '0x514'), 1, 'Fläche'), off(5, BOSS, unit('Player-1-00000004', 'Zoë-Realm', '0x514'), 1, 'Fläche')]).replaceAll('\n', '\r\n');
  const gz = zlib.gzipSync(text);
  const worker = createAnalysisPool({});
  const inline = createAnalysisPool({ inline: true });
  try {
    const direct = extractBossDebuffs(text, { encounterId: 3000 });
    assert.equal(direct[0].name, 'Fläche');
    assert.deepEqual((await worker.run('debuffs', gz, { encounterId: 3000 })).debuffs, direct);
    assert.deepEqual((await inline.run('debuffs', gz, { encounterId: 3000 })).debuffs, direct);
  } finally {
    worker.close();
    inline.close();
  }
});

// ---- The real logs --------------------------------------------------------------------

const realLog = (name, encounterId) => {
  const out = extractBossDebuffs(fs.readFileSync(path.join(LOGS, name), 'utf8'), { encounterId });
  return new Map(out.map((d) => [d.id, d]));
};
const CLASS_SPELLS = [228645, 55078, 3600, 1784, 5215, 87204];

test("Belo'ren: the boss's debuffs and no class spells", () => {
  const by = realLog('beloren_boss_hp.txt', 3182);
  const row = (id) => [by.get(id)?.name, by.get(id)?.people, by.get(id)?.seconds];
  assert.deepEqual(row(1241163), ['Void Feather', 20, 151.7]);
  assert.deepEqual(row(1241162), ['Light Feather', 20, 152.3]);
  // Everyone died with it on, so there is no time to give.
  assert.deepEqual(row(1262573), ['Ashen Benediction', 19, 0]);
  assert.deepEqual(row(1266404), ['Void Burn', 6, 6]);
  assert.deepEqual(row(1241339), ['Void Dive', 3, 8]);
  assert.deepEqual(row(1242091), ['Void Quill', 3, 6]);
  assert.equal(by.size, 12);
  CLASS_SPELLS.forEach((id) => assert.ok(!by.has(id), `${id}`));
});

test('Coiled Altar: the boss debuffs, stacks, and no class spells', () => {
  const by = realLog('coiled_altar_boss_hp.txt', 3429);
  assert.deepEqual([by.get(1299838).name, by.get(1299838).people, by.get(1299838).stacks, by.get(1299838).seconds], ['Venom Rupture', 29, 9, 10.1]);
  assert.deepEqual([by.get(1286947).name, by.get(1286947).people], ['Suffocating Darkness', 28]);
  assert.deepEqual([by.get(1307425).name, by.get(1307425).people], ['Guillotine', 14]);
  assert.equal(by.size, 21);
  CLASS_SPELLS.forEach((id) => assert.ok(!by.has(id), `${id}`));
});

// ---- Storing and serving (a fake pull desk) --------------------------------------------

const NOW = Date.now();
const HOUR = 3600 * 1000;
const pull = (id, hoursAgo, extra = {}) => ({
  id,
  encounterId: 3000,
  difficultyId: 16,
  startedAt: NOW - hoursAgo * HOUR,
  result: 'wipe',
  duration: 100,
  hasFull: true,
  ...extra,
});
const debuff = (id, extra = {}) => ({ id, name: `Spell ${id}`, hits: 2, people: 2, tanks: 0, healers: 1, dps: 1, seconds: 6, typical: 4, stacks: 0, refreshed: false, source: ['Boss'], first: 5, ...extra });

const setup = async (pulls, { answer = () => [debuff(1)], storage } = {}) => {
  const reads = [];
  const logs = [];
  const desk = {
    pulls,
    pullsFor: (encounterId = null, difficultyId = null) =>
      desk.pulls.filter((p) => !p.personal && (encounterId === null || p.encounterId === encounterId) && (difficultyId === null || p.difficultyId === difficultyId)),
    ready: async () => {},
    readFullLog: async (id) => id,
    readDebuffs: async (loader) => {
      const id = await loader();
      reads.push(id);
      return answer(id);
    },
  };
  const where = storage ?? (await tempDir());
  const debuffs = createBossDebuffs({ storage: where, pullDesk: () => desk, backfillDelayMs: -1, log: (line) => logs.push(line) });
  const get = async (query = 'encounterId=3000&difficultyId=16', method = 'GET') => {
    const res = {};
    await debuffs.handle({ method }, res, [], {
      url: new URL(`http://x/?${query}`),
      json: (r, status, body) => Object.assign(r, { status, body }),
      fail: (r, status, error) => Object.assign(r, { status, body: { error } }),
    });
    return res;
  };
  const file = (key = '3000-16') => path.join(where, 'pulldesk', 'debuffs', `${key}.json`);
  const saved = (key) => JSON.parse(fs.readFileSync(file(key), 'utf8'));
  return { desk, debuffs, reads, logs, get, file, saved, storage: where };
};

test('a pass asked for while one still reads waits for it, and both count right', async () => {
  const s = await setup([pull('a', 1), pull('b', 2), pull('c', 3)]);
  assert.deepEqual(await Promise.all([s.debuffs.backfill(), s.debuffs.backfill()]), [3, 0]);
  assert.deepEqual(s.reads, ['a', 'b', 'c']);
});

test('the pass reads kills and wipes of 30 s or more, once each, also after a restart', async () => {
  const s = await setup([
    pull('kill', 1, { result: 'kill' }),
    pull('wipe', 2),
    pull('flex', 3, { difficultyId: 16 }),
    pull('short', 4, { duration: 29 }),
    pull('reset', 5, { duration: 4 }),
    pull('nolog', 6, { hasFull: false }),
    pull('import', 7, { source: 'wcl' }),
    pull('own-run', 8, { personal: true }),
  ]);
  assert.equal(await s.debuffs.backfill(), 3);
  assert.deepEqual(s.reads, ['kill', 'wipe', 'flex']);
  assert.equal(await s.debuffs.backfill(), 0);
  const again = await setup(s.desk.pulls, { storage: s.storage });
  assert.equal(await again.debuffs.backfill(), 0);
  assert.deepEqual(again.reads, []);
  assert.deepEqual(s.saved().v, 1);
  assert.deepEqual(s.saved().pulls.kill, { at: s.desk.pulls[0].startedAt, seconds: 100, kill: true, debuffs: [debuff(1)] });
});

test('onFullLog reads at once, files flex Mythic as Mythic, and re-reads a replaced log', async () => {
  let spell = 1;
  const s = await setup([pull('p1', 1)], { answer: () => [debuff(spell)] });
  s.debuffs.onFullLog(pull('p1', 1, { difficultyId: 233, duration: undefined, claimDuration: 80 }));
  s.debuffs.onFullLog(pull('own', 1, { run: 'personal' }));
  s.debuffs.onFullLog(pull('import', 1, { source: 'wcl' }));
  s.debuffs.onFullLog(pull('short', 1, { duration: 12 }));
  await s.debuffs.idle();
  assert.deepEqual(s.reads, ['p1']);
  assert.equal(s.saved().pulls.p1.seconds, 80);
  spell = 2;
  s.debuffs.onFullLog(pull('p1', 1), { replaced: true });
  await s.debuffs.idle();
  assert.deepEqual(s.saved().pulls.p1.debuffs.map((d) => d.id), [2]);
});

test('a replaced log that could not be read keeps the old data and is read by a later pass', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  let fail = false;
  const s = await setup([pull('p1', 1)], {
    answer: () => {
      if (fail) throw new Error('broken');
      return [debuff(1)];
    },
  });
  await s.debuffs.backfill();
  fail = true;
  s.debuffs.onFullLog(s.desk.pulls[0], { replaced: true });
  await s.debuffs.idle();
  assert.equal(s.saved().pulls.p1.debuffs.length, 1);
  assert.equal(s.saved().pulls.p1.stale, true);
  // A pass 12 hours later tries once more, and a restart does too.
  t.mock.timers.tick(12 * HOUR);
  await s.debuffs.backfill();
  assert.equal(s.reads.length, 3);
  assert.equal(s.saved().pulls.p1.debuffs.length, 1);
  const again = await setup(s.desk.pulls, { storage: s.storage });
  assert.equal(await again.debuffs.backfill(), 1);
  assert.equal(again.saved().pulls.p1.stale, undefined);
});

test('the newest 60 pulls are kept, older ones are not read again, spells are capped', async () => {
  const pulls = Array.from({ length: KEEP_PULLS + 5 }, (_, i) => pull(`p${i}`, i + 1));
  const many = Array.from({ length: MAX_SPELLS + 10 }, (_, i) => debuff(i + 1));
  const s = await setup(pulls.slice(5), { answer: () => many });
  await s.debuffs.backfill();
  assert.equal(Object.keys(s.saved().pulls).length, KEEP_PULLS);
  assert.equal(s.saved().pulls.p5.debuffs.length, MAX_SPELLS);
  // Five newer pulls push the five oldest out.
  s.desk.pulls = pulls;
  await s.debuffs.backfill();
  assert.deepEqual(s.saved().older.sort(), ['p60', 'p61', 'p62', 'p63', 'p64']);
  assert.ok(s.saved().pulls.p0 && !s.saved().pulls.p64);
  // One older than all 60 is not even opened.
  s.desk.pulls = [...pulls, pull('ancient', 500)];
  const before = s.reads.length;
  await s.debuffs.backfill();
  await s.debuffs.backfill();
  assert.equal(s.reads.length, before);
});

const names = (s) => fs.readdirSync(path.dirname(s.file()));

test('a damaged file is moved aside and built again from the logs', async () => {
  for (const damage of ['{ half', '{"v":1,"pulls":{"p0":{"at":1}}}', '[]']) {
    const s = await setup([pull('p1', 1)]);
    await fsp.mkdir(path.dirname(s.file()), { recursive: true });
    await fsp.writeFile(s.file(), damage);
    assert.equal(await s.debuffs.backfill(), 1, damage);
    assert.deepEqual(Object.keys(s.saved().pulls), ['p1']);
    const aside = names(s).find((n) => n.startsWith('3000-16.json.damaged-'));
    assert.equal(fs.readFileSync(path.join(path.dirname(s.file()), aside), 'utf8'), damage);
    assert.equal(s.logs.filter((l) => l.includes('3000-16')).length, 1);
  }
});

test('writes keep a backup, and a damaged file comes back from it', async () => {
  for (const damage of ['{ half', '{}']) {
    const s = await setup([pull('p1', 1)]);
    await s.debuffs.backfill();
    s.desk.pulls.push(pull('p2', 2));
    await s.debuffs.backfill();
    await fsp.writeFile(s.file(), damage);
    // p1 is in the backup; only p2 is read again.
    assert.equal(await s.debuffs.backfill(), 1, damage);
    assert.deepEqual(s.reads, ['p1', 'p2', 'p2']);
    assert.equal((await s.get()).body.pulls, 2);
  }
});

test('wrong shape, good backup', async () => {
  const s = await setup([pull('p1', 1)]);
  await s.debuffs.backfill();
  s.desk.pulls.push(pull('p2', 2));
  await s.debuffs.backfill();
  await fsp.writeFile(s.file(), '{}');
  // The very first read gives the backup.
  assert.equal((await s.get()).body.pulls, 1);
});

test('wrong shape in the file and its backup: the file is kept, however often it is read', async (t) => {
  // All in the same instant but for the clock's last digits.
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const s = await setup([pull('p1', 1)]);
  const backups = path.join(path.dirname(s.file()), 'backups');
  await fsp.mkdir(backups, { recursive: true });
  await fsp.writeFile(s.file(), '{"main":1}');
  await fsp.writeFile(path.join(backups, '3000-16.2026-01-01T00-00-00.json'), '{"backup":1}');
  const kept = () => names(s).filter((n) => n.includes('.damaged-')).map((n) => fs.readFileSync(path.join(path.dirname(s.file()), n), 'utf8'));
  await s.get();
  assert.deepEqual(kept().sort(), ['{"backup":1}', '{"main":1}']);
  t.mock.timers.tick(1);
  await s.get();
  assert.ok(kept().includes('{"main":1}'));
});

test('a file the disk will not give is left alone, and its logs are not opened', async () => {
  const s = await setup([pull('p1', 1)]);
  await fsp.mkdir(s.file(), { recursive: true }); // reading a folder fails with EISDIR
  assert.equal(await s.debuffs.backfill(), 0);
  s.debuffs.onFullLog(s.desk.pulls[0], { replaced: true });
  await s.debuffs.idle();
  assert.deepEqual(s.reads, []);
  assert.deepEqual(names(s), ['3000-16.json']);
  assert.equal((await s.get()).status, 500);
  // The log was fine: the next pass after the disk gives the file reads it.
  await fsp.rmdir(s.file());
  assert.equal(await s.debuffs.backfill(), 1);
});

test('a log that cannot be read is left alone for 12 hours by every pass, and a gone log is no failure', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const s = await setup([pull('p1', 1), pull('p2', 2)], {
    answer: (id) => {
      throw Object.assign(new Error('nope'), { code: id === 'p2' ? 'ENOENT' : undefined });
    },
  });
  const readsOf = (id) => s.reads.filter((r) => r === id).length;
  await s.debuffs.backfill();
  assert.deepEqual([readsOf('p1'), readsOf('p2')], [1, 1]);
  // The clean-up asks for a pass after every upload of the night.
  for (let pass = 0; pass < 3; pass += 1) {
    t.mock.timers.tick(HOUR);
    await s.debuffs.backfill();
  }
  assert.deepEqual([readsOf('p1'), readsOf('p2')], [1, 4]);
  assert.equal(s.logs.filter((l) => l.includes('failed')).length, 1);
  t.mock.timers.tick(9 * HOUR);
  await s.debuffs.backfill();
  assert.equal(readsOf('p1'), 2);
});

test('a log that arrives after a damaged one is read at once, also when that one was gone already', async () => {
  for (const replaced of [true, false]) {
    let damaged = true;
    const s = await setup([pull('p1', 1)], {
      answer: () => {
        if (damaged) throw Object.assign(new Error('incorrect data check'), { code: 'Z_DATA_ERROR' });
        return [debuff(1)];
      },
    });
    await s.debuffs.backfill();
    damaged = false;
    s.debuffs.onFullLog(s.desk.pulls[0], { replaced });
    await s.debuffs.idle();
    assert.equal((await s.get()).body.pulls, 1, `replaced: ${replaced}`);
  }
});

test('a pass asked for while a damaged log is being read does not read it again', async () => {
  let fail = null;
  const s = await setup([pull('p1', 1)], {
    answer: () => {
      if (fail) throw new Error('read again');
      return new Promise((_, reject) => (fail = reject));
    },
  });
  s.debuffs.onFullLog(s.desk.pulls[0]);
  await until(() => fail, 'the log to be opened');
  const pass = s.debuffs.backfill();
  await new Promise(setImmediate);
  await s.get(); // takes its turn at the file after the pass, so the pass has queued the pull
  fail(new Error('incorrect data check'));
  assert.equal(await pass, 0);
  assert.deepEqual(s.reads, ['p1']);
});

test('a log that was locked for a moment is read by the next pass', async () => {
  const s = await setup([pull('p1', 1)]);
  const { readFullLog } = s.desk;
  s.desk.readFullLog = async () => {
    throw Object.assign(new Error('EBUSY: resource busy or locked, open'), { code: 'EBUSY', syscall: 'open' });
  };
  s.debuffs.onFullLog(s.desk.pulls[0]);
  await s.debuffs.idle();
  assert.equal(s.logs.filter((l) => l.includes('EBUSY')).length, 1);
  s.desk.readFullLog = readFullLog;
  assert.equal(await s.debuffs.backfill(), 1);
});

test('a bigger log that arrives during the read is still read after a restart', async () => {
  let s = null;
  s = await setup([pull('p1', 1)], {
    answer: () => {
      if (s.reads.length > 1) throw new Error('the server went down');
      s.debuffs.onFullLog(s.desk.pulls[0], { replaced: true });
      return [debuff(1)];
    },
  });
  await s.debuffs.backfill();
  await s.debuffs.idle();
  assert.equal(s.saved().pulls.p1.stale, true);
  const again = await setup(s.desk.pulls, { storage: s.storage, answer: () => [debuff(2)] });
  assert.equal(await again.debuffs.backfill(), 1);
  assert.deepEqual(again.saved().pulls.p1.debuffs, [debuff(2)]);
});

test('two writers of one file take turns', async () => {
  let s = null;
  let replace = false;
  s = await setup([pull('p2', 2)], {
    answer: (id) => {
      if (id === 'p1') s.debuffs.onFullLog(s.desk.pulls[0], { replaced: true }); // marks p2 while p1 is stored
      else if (replace) throw new Error('broken');
      return [debuff(1)];
    },
  });
  await s.debuffs.backfill();
  replace = true;
  s.desk.pulls.push(pull('p1', 1));
  await s.debuffs.backfill();
  await s.debuffs.idle();
  assert.deepEqual(Object.keys(s.saved().pulls).sort(), ['p1', 'p2']);
  assert.equal(s.saved().pulls.p2.stale, true);
});

test('the merged answer: most seen first, people the most, roles summed, hits averaged', async () => {
  const merged = mergeDebuffs([
    { at: 1, debuffs: [debuff(1, { hits: 1, people: 1, seconds: 3, typical: 2, source: ['A'] }), debuff(2, { people: 9 })] },
    { at: 2, debuffs: [debuff(1, { hits: 4, people: 4, seconds: 9, typical: 5, stacks: 3, refreshed: true, source: ['B', 'A'] })] },
  ]);
  assert.deepEqual(merged[0], { id: 1, name: 'Spell 1', pulls: 2, people: 4, tanks: 0, healers: 2, dps: 2, hits: 2.5, seconds: 9, typical: 3.5, stacks: 3, refreshed: true, sources: ['B', 'A'] });
  assert.deepEqual(merged.map((d) => d.id), [1, 2]);
});

test('the route: merged, empty when there is nothing, personal runs left out, 400 and 405', async () => {
  const s = await setup([pull('p1', 1), pull('p2', 2)]);
  assert.deepEqual((await s.get()).body, { encounterId: 3000, difficultyId: 16, pulls: 0, debuffs: [] });
  await s.debuffs.backfill();
  const full = await s.get('encounterId=3000&difficultyId=233');
  assert.deepEqual([full.status, full.body.difficultyId, full.body.pulls, full.body.debuffs[0].pulls], [200, 16, 2, 2]);
  s.desk.pulls[0].personal = true;
  assert.equal((await s.get()).body.pulls, 1);
  assert.equal((await s.get('encounterId=3000')).status, 400);
  assert.equal((await s.get(undefined, 'POST')).status, 405);
});

// ---- With the real pull desk, and the real server ---------------------------------------

const LOG = zlib.gzipSync(fight([info(0, AAA, 250), on(10, BOSS, AAA, 1), off(14, BOSS, AAA, 1)]));

const realDesk = async (storage, extra = {}) => {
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
    ...extra,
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
  return { desk, call };
};

test('the daily clean-up reads the debuffs from the full log before deleting it', async () => {
  const storage = await tempDir();
  const first = await realDesk(storage);
  const claimed = await first.call('POST', ['backfill'], { encounterId: 3000, encounterName: 'x', difficultyId: 16, startedAt: Date.now() - 60 * 24 * HOUR, duration: 100, result: false, bossPercent: 50 });
  const id = claimed.body.pullId;
  await first.call('PUT', ['pulls', id, 'log'], LOG);
  assert.equal((await first.call('PUT', ['pulls', id, 'full'], LOG)).body.status, 'stored');
  first.desk.close();
  await first.desk.flush();
  const indexFile = path.join(storage, 'pulldesk', 'index.json');
  const index = JSON.parse(fs.readFileSync(indexFile, 'utf8'));
  index.pulls.forEach((p) => Object.assign(p, { logAt: 1, createdAt: 1 }));
  fs.writeFileSync(indexFile, JSON.stringify(index));

  let debuffs = null;
  const again = await realDesk(storage, { onHousekeep: () => debuffs.backfill() });
  debuffs = createBossDebuffs({ storage, pullDesk: () => again.desk, backfillDelayMs: -1, log: () => {} });
  try {
    assert.equal(await again.desk.housekeep(), 1);
    assert.equal(fs.readdirSync(path.join(storage, 'pulldesk', 'full')).length, 0);
    const saved = JSON.parse(fs.readFileSync(path.join(storage, 'pulldesk', 'debuffs', '3000-16.json'), 'utf8'));
    assert.deepEqual(saved.pulls[id].debuffs.map((d) => [d.id, d.tanks, d.seconds]), [[1, 1, 4]]);
  } finally {
    debuffs.close();
    again.desk.close();
  }
});

const SECRET = 'debuffs-test-secret-value-long-enough';
const GUILD = 'Room Forty';
const OWNER = '100000000000000001';

/** server.mjs on `storage`, and calls to it as the owner. `preload`: a module that runs before it. */
const startServer = async (storage, env = {}, preload = 'data:text/javascript,') => {
  const port = await freePort();
  const fixture = path.join(storage, 'discord.json');
  fs.writeFileSync(fixture, JSON.stringify({ roles: [], members: {} }));
  const harness = path.join(dir, '../tools/harness');
  const child = spawn(process.execPath, ['--import', path.join(harness, 'aws-stub.mjs'), '--import', path.join(harness, 'discord-stub.mjs'), '--import', preload, path.join(dir, 'server.mjs')], {
    env: {
      PATH: process.env.PATH,
      RF_HARNESS_AWS_STUB: '1',
      RF_HARNESS_DISCORD_FIXTURE: fixture,
      GUILD_CLOUD_DISCORD_BOT_TOKEN: 'stub',
      GUILD_CLOUD_DISCORD_GUILD_ID: '1234',
      GUILD_CLOUD_HOST: '127.0.0.1',
      GUILD_CLOUD_PORT: String(port),
      GUILD_CLOUD_STORAGE_PATH: storage,
      GUILD_CLOUD_SECRET: SECRET,
      GUILD_CLOUD_ADMIN_SECRET: 'debuffs-test-admin-secret',
      GUILD_CLOUD_GUILD: GUILD,
      GUILD_CLOUD_OWNER_IDS: OWNER,
      ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  const base = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`server did not start\n${out}`)), 20000);
    const onData = (d) => {
      out += d;
      const m = /Listening on (http:\/\/\S+)/.exec(out);
      if (!m) return;
      clearTimeout(timer);
      resolve(m[1]);
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
  });
  const now = Math.floor(Date.now() / 1000);
  const body = Buffer.from(JSON.stringify({ action: 'session', guild: GUILD, discordId: OWNER, userName: 'Officer', iat: now, exp: now + 3600 })).toString('base64url');
  const token = `${body}.${crypto.createHmac('sha256', SECRET).update(body).digest('base64url')}`;
  const api = `${base}/api/guild/${encodeURIComponent(GUILD)}`;
  const call = async (method, url, sent) => {
    const res = await fetch(`${api}${url}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': Buffer.isBuffer(sent) ? 'application/gzip' : 'application/json' },
      body: sent === undefined || Buffer.isBuffer(sent) ? sent : JSON.stringify(sent),
    });
    return { status: res.status, body: await res.json() };
  };
  const debuffs = () => call('GET', '/plans/debuffs?encounterId=3000&difficultyId=16');
  return { api, call, debuffs, log: () => out, stop: () => stopChild(child) };
};

/** A storage folder with one pull in the index. */
const seeded = async (extra) => {
  const storage = await tempDir();
  fs.mkdirSync(path.join(storage, 'pulldesk'), { recursive: true });
  const entry = { ...pull('p1', 1), night: '2026-11-30', createdAt: NOW - HOUR, status: 'ready', hasFull: false, ...extra };
  fs.writeFileSync(path.join(storage, 'pulldesk', 'index.json'), JSON.stringify({ pulls: [entry], bosses: {}, settings: {} }));
  return storage;
};

test('the real server serves it to the owner, and not without a session', async () => {
  const storage = await seeded();
  fs.mkdirSync(path.join(storage, 'pulldesk', 'debuffs'), { recursive: true });
  fs.writeFileSync(path.join(storage, 'pulldesk', 'debuffs', '3000-16.json'), JSON.stringify({ v: 1, pulls: { p1: { at: NOW - HOUR, seconds: 100, kill: false, debuffs: [debuff(7)] } }, older: [] }));
  const server = await startServer(storage);
  try {
    const res = await server.debuffs();
    assert.equal(res.status, 200);
    assert.deepEqual([res.body.pulls, res.body.debuffs[0].id, res.body.debuffs[0].sources], [1, 7, ['Boss']]);
    assert.equal((await fetch(`${server.api}/plans/debuffs?encounterId=3000&difficultyId=16`)).status, 401);
  } finally {
    await server.stop();
  }
});

test('the real server reads a full log as soon as it is uploaded', async () => {
  const storage = await tempDir();
  const server = await startServer(storage);
  try {
    const claim = await server.call('POST', '/pulldesk/backfill', { encounterId: 3000, encounterName: 'x', difficultyId: 16, startedAt: Date.now() - HOUR, duration: 100, result: false, bossPercent: 50 });
    const id = claim.body.pullId;
    await server.call('PUT', `/pulldesk/pulls/${id}/log`, LOG);
    assert.equal((await server.call('PUT', `/pulldesk/pulls/${id}/full`, LOG)).body.status, 'stored');
    // Well before the start-up pass.
    await until(async () => (await server.debuffs()).body.pulls === 1, 'the debuffs of the upload');
  } finally {
    await server.stop();
  }
});

// server.mjs gets a timeline reader that fails on every full log.
const BROKEN_TIMELINES = (() => {
  const real = JSON.stringify(new URL('./boss-timeline.mjs', import.meta.url).href);
  const broken = `
    import { createBossTimelines as create } from ${real};
    export * from ${real};
    export const createBossTimelines = (options) => ({ ...create(options), onFullLog: () => { throw new Error('broken on purpose'); } });
  `;
  const hooks = `
    export const resolve = async (specifier, context, next) => {
      const found = await next(specifier, context);
      if (found.url !== ${real} || !context.parentURL.endsWith('/server.mjs')) return found;
      return { url: 'data:text/javascript,' + encodeURIComponent(${JSON.stringify(broken)}), shortCircuit: true };
    };
  `;
  const preload = `
    import { register } from 'node:module';
    register('data:text/javascript,' + encodeURIComponent(${JSON.stringify(hooks)}));
  `;
  return `data:text/javascript,${encodeURIComponent(preload)}`;
})();

test('the debuffs are read from a full log that the timeline reader fails on', async () => {
  const storage = await tempDir();
  const server = await startServer(storage, {}, BROKEN_TIMELINES);
  try {
    const claim = await server.call('POST', '/pulldesk/backfill', { encounterId: 3000, encounterName: 'x', difficultyId: 16, startedAt: Date.now() - HOUR, duration: 100, result: true, bossPercent: 0 });
    const id = claim.body.pullId;
    await server.call('PUT', `/pulldesk/pulls/${id}/log`, LOG);
    // The pass after that upload would read the full log too: it is over first.
    await until(() => server.log().includes('Read boss debuffs from 0 pulls'), 'the pass after the upload');
    assert.equal((await server.call('PUT', `/pulldesk/pulls/${id}/full`, LOG)).body.status, 'stored');
    assert.match(server.log(), new RegExp(`Full log hook for ${id} failed: broken on purpose`));
    await until(async () => (await server.debuffs()).body.pulls === 1, 'the debuffs of the upload');
  } finally {
    await server.stop();
  }
});

test("the real server's daily clean-up reads an old log before deleting it", async () => {
  const storage = await seeded({ hasFull: true, logAt: 1, createdAt: 1 });
  const full = path.join(storage, 'pulldesk', 'full', 'p1.log.gz');
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, LOG);
  const server = await startServer(storage, { GUILD_CLOUD_CLEANUP_DELAY_MS: '200' });
  try {
    await until(() => !fs.existsSync(full), 'the old log to be deleted');
    assert.equal((await server.debuffs()).body.pulls, 1);
  } finally {
    await server.stop();
  }
});
