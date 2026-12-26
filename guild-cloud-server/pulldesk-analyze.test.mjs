// Pull desk analysis against the real Mythic log in tests/logs.
// Run from the repo root: node --test guild-cloud-server/pulldesk-analyze.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzePull, parseNote, splitArgs } from './pulldesk-analyze.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const beloren = path.join(here, '../tests/logs/retail/beloren_boss_hp.txt');

// The analysis also works on an unfiltered slice, which is what this uses.
const slice = () => {
  const lines = fs.readFileSync(beloren, 'utf8').split('\n');
  const start = lines.findIndex((l) => l.includes('  ENCOUNTER_START,'));
  const end = lines.findIndex((l) => l.includes('  ENCOUNTER_END,'));
  return lines.slice(start, end + 1).join('\n');
};

test('splitArgs keeps quoted commas and nested lists', () => {
  assert.deepEqual(splitArgs('A,"b, c",(1,2),[x]'), ['A', 'b, c', ['1', '2'], ['x']]);
});

test('Mythic wipe: deaths, killing blows and wipe cause', () => {
  const note = [
    '{time:0:38}Rubiscomonk {spell:388615}',
    'time:63;tag:Zinic;spellid:102342;',
    '{time:1:20}Livs {spell:33206}',
    '{time:0:30,p2}Zinic {spell:740}',
  ].join('\n');
  const report = analyzePull(slice(), { note, avoidable: [1241932] });

  assert.equal(report.encounterId, 3182);
  assert.equal(report.difficulty, 'Mythic');
  assert.equal(report.result, 'wipe');
  assert.equal(report.roster.length, 20);
  assert.equal(report.deaths.length, 20);

  const first = report.deaths[0];
  assert.equal(first.name, 'Psiethyr');
  assert.equal(first.killingBlow.spellName, 'Voidlight Rupture');
  assert.equal(first.killingBlow.amount, 497059);
  assert.equal(first.killingBlow.overkill, 205131);

  assert.equal(report.wipe.massDeath.spellName, 'Erupting Void Echo');
  assert.equal(report.wipe.massDeath.count, 14);

  const status = Object.fromEntries(
    report.plan.items.map((item) => [item.name + item.spellId, item.status]),
  );
  assert.equal(status.Rubiscomonk388615, 'ontime');
  assert.equal(status.Zinic102342, 'ontime');
  assert.equal(status.Livs33206, 'missed');
  assert.equal(report.plan.phaseSkipped, 1);

  assert.equal(report.avoidable.length, 20);
  // Each hit moment has a time (ticks within 5 s merged), for Watch buttons.
  report.avoidable.forEach((row) =>
    row.spells.forEach((spell) => {
      assert.ok(spell.times.length >= 1);
      assert.equal(spell.times.reduce((n, m) => n + m.hits, 0), spell.hits);
      spell.times.forEach((m, i) => {
        assert.ok(m.t >= 0 && m.t <= report.duration + 1);
        if (i > 0) assert.ok(m.t - spell.times[i - 1].t > 0);
      });
    }),
  );
  assert.equal(report.spellNames[1241932], 'Voidlight Convergence');
});

test('wowutils NSRT export: only tag: names are assigned', () => {
  const note = [
    "EncounterID:3492;Difficulty:Mythic;Name:Ula'tek",
    '',
    'time:22;ph:1;tag:Alpha;spellid:642;',
    // glowunit and text name other raiders; only Bravo is assigned.
    'time:69;ph:1;tag:Bravo;spellid:29166;text:Innervate Charlie;glowunit:Charlie;TTS:Innervate Charlie;',
    'time:213;ph:1;bossSpell:1311609;tag:Alpha;spellid:204018;',
    // Text reminder for several raiders: nothing to check.
    'time:30;ph:1;tag:Alpha Bravo;text:pick up egg;colors:0.16 1 0.16 1;DisplayType:Text;',
    'time:40;ph:2;tag:Charlie;spellid:98008;',
    'time:41;ph:2.5;tag:Charlie;spellid:98008;', // an intermission
    'time:50;ph:1;tag:Benched;spellid:97462;',
    '',
    'Pick up Egg',
    'Melee: Alpha Bravo',
  ].join('\n');

  const parsed = parseNote(note, ['Alpha', 'Bravo', 'Charlie']);
  assert.equal(parsed.encounterId, 3492);
  assert.deepEqual(
    parsed.assignments.map((a) => `${a.t} ${a.name} ${a.spellId}`),
    ['22 Alpha 642', '69 Bravo 29166', '213 Alpha 204018'],
  );
  assert.equal(parsed.phaseSkipped, 2);
  assert.equal(parsed.unmatched, 1);
  assert.deepEqual(parsed.missingNames, ['Benched']);
});

test('MRT note names are matched against the roster', () => {
  const parsed = parseNote(
    '{time:1:00}|cff00ff98Zinic|r and Livs {spell:740}\n{time:0:10}Benchguy {spell:1}',
    ['Zinic', 'Livs'],
  );
  assert.deepEqual(
    parsed.assignments.map((a) => a.name).sort(),
    ['Livs', 'Zinic'],
  );
  assert.equal(parsed.unmatched, 1);
});

test('avoidable by name catches every spell ID an ability hits as', () => {
  // Wrong ID, right name: still counted (Venom Roar casts as one ID, hits as two).
  const byName = analyzePull(slice(), { avoidable: [{ id: 1, name: 'Voidlight Convergence' }] });
  const byId = analyzePull(slice(), { avoidable: [1241932] });
  const total = (r) => r.avoidable.reduce((n, row) => n + row.hits, 0);
  assert.ok(total(byId) > 0);
  // By name also catches the other IDs it hits as.
  assert.ok(total(byName) >= total(byId));
  const ids = new Set(byName.avoidable.flatMap((r) => r.spells.map((s) => s.spellId)));
  assert.ok(ids.has(1241932));
  // Every enemy spell that hit the raid is listed with its ID and totals.
  const vc = byId.damageTaken.find((d) => d.spellId === 1241932);
  assert.equal(vc.spellName, 'Voidlight Convergence');
  assert.ok(vc.hits >= total(byId));
});

test('combat potions by name are counted per raider, not as defensives', () => {
  const text = slice();
  // Pretend one raider cast a combat potion.
  const line = text.split('\n').find((l) => l.includes('  SPELL_CAST_SUCCESS,Player-'));
  const fields = line.split(',');
  fields[10] = '"Light\'s Potential"';
  const withPotion = text.replace(line, fields.join(','));
  const report = analyzePull(withPotion, { combatPotions: ["Light's Potential"] });
  const user = report.defensives.players.find((p) => p.combatPotions > 0);
  assert.ok(user, 'someone has a combat potion');
  assert.equal(user.combatPotions, 1);
  assert.ok(user.uses.some((u) => u.kind === 'combatPotion' && u.ability === "Light's Potential"));
  // Not listed as something that was "ready" at a death.
  report.deaths.forEach((d) => (d.available || []).forEach((a) => assert.notEqual(a.kind, 'combatPotion')));
});

test("meters come from the app's line after ENCOUNTER_END", () => {
  const meters = { v: 2, source: 'app', bucketSeconds: 5, duration: 172, damage: [{ name: 'Evi', total: 100, abilities: [] }], healing: [], taken: [], mitigation: [] };
  const withMeters = `${slice()}\nROOMFORTY_METERS ${JSON.stringify(meters)}\n`;
  assert.deepEqual(analyzePull(withMeters, {}).meters, meters);
  // Older apps: no meters line, no meters (the log alone is filtered).
  assert.equal(analyzePull(slice(), {}).meters, undefined);
  // A cut-off line is ignored.
  assert.equal(analyzePull(`${slice()}\nROOMFORTY_METERS {"v":2,"so`, {}).meters, undefined);
});

test('options.plan replaces the note: its assignments are checked, source and plan id are on the report', () => {
  const note = '{time:1:20}Livs {spell:33206}';
  const plan = {
    assignments: [
      { name: 'rubiscomonk', spellId: 388615, t: 38 }, // any case of a roster name
      { name: 'Zinic', spellId: 102342, t: 63 },
    ],
    phaseSkipped: 2,
    planId: '3182-16-2026-12-01',
    planVersion: 7,
  };
  const report = analyzePull(slice(), { note, plan });
  assert.equal(report.plan.source, 'plan');
  assert.equal(report.plan.planId, '3182-16-2026-12-01');
  assert.equal(report.plan.planVersion, 7);
  assert.equal(report.plan.phaseSkipped, 2);
  assert.equal(report.plan.parsed, 2);
  assert.deepEqual(report.plan.items.map((i) => `${i.name}${i.spellId}:${i.status}`), ['Rubiscomonk388615:ontime', 'Zinic102342:ontime']);
  // without a plan it is the note, as before
  const noted = analyzePull(slice(), { note });
  assert.equal(noted.plan.source, 'note');
  assert.equal('planId' in noted.plan, false);
  assert.deepEqual(noted.plan.items.map((i) => i.name), ['Livs']);
});

test('Stampeding Roar cast under another form id matches the catalog id (plan and note)', () => {
  // Zinic's Rejuvenation (774) cast line, rewritten as Stampeding Roar from caster form (106898).
  const text = slice().replace(/,774,"Rejuvenation",/, ',106898,"Stampeding Roar",');
  assert.ok(text.includes(',106898,"Stampeding Roar",'));
  const never = (item) => item.status === 'missed' && item.nearest === null;
  const plan = (spellId) => ({ assignments: [{ name: 'Zinic', spellId, t: 0 }], phaseSkipped: 0, planId: 'x', planVersion: 1 });
  assert.equal(never(analyzePull(text, { plan: plan(77764) }).plan.items[0]), false, 'plan: 106898 counts as 77764');
  assert.equal(never(analyzePull(text, { plan: plan(77761) }).plan.items[0]), false, 'plan: 77761 is the same spell too');
  assert.equal(never(analyzePull(text, { note: 'time:0;tag:Zinic;spellid:77764;' }).plan.items[0]), false, 'note');
  assert.equal(never(analyzePull(text, { plan: plan(77765) }).plan.items[0]), true, 'another spell is not an alias');
});

test('a cooldown cast at the exact assigned second (delta === 0) is not overwritten by a later cast', () => {
  // Synthetic minimal pull: one player casts spell 100 at t=10s (exact) and again at t=20s (+10s late).
  const log = [
    '10/21/2026 20:00:00.000  ENCOUNTER_START,3182,"Test Boss",16,20,1',
    '10/21/2026 20:00:00.000  COMBATANT_INFO,Player-1-00000001,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,65',
    '10/21/2026 20:00:10.000  SPELL_CAST_SUCCESS,Player-1-00000001,"Alice-Area52",0x514,0x0,0000000000000000,nil,0x80000000,0x80000000,100,"Test CD",0x2',
    '10/21/2026 20:00:20.000  SPELL_CAST_SUCCESS,Player-1-00000001,"Alice-Area52",0x514,0x0,0000000000000000,nil,0x80000000,0x80000000,100,"Test CD",0x2',
    '10/21/2026 20:00:30.000  ENCOUNTER_END,3182,"Test Boss",16,20,1',
  ].join('\n');
  const report = analyzePull(log, {
    plan: {
      assignments: [{ name: 'Alice', spellId: 100, t: 10 }],
      phaseSkipped: 0,
      planId: 'p1',
      planVersion: 1,
    },
  });
  assert.equal(report.plan.items.length, 1);
  assert.equal(report.plan.items[0].delta, 0);
  assert.equal(report.plan.items[0].status, 'ontime');
});
