import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_BOSSES,
  analyzeBossReport,
  mergeBossTotals,
  parseSummary,
  playerKey,
  progressionFights,
  raidAverages,
  roleForSpec,
  rolesFromPlayerDetails,
  serverSlug,
  specBreakdown,
  specCountsFromPlayerDetails,
  specPullsOf,
  specsFromPlayerDetails,
} from './recruit-analyze.mjs';
import {
  bossParse,
  metricsFor,
  playedSpecs,
  rankCandidates,
  specKey,
  specsCounted,
  specsOffIn,
} from './recruit-score.mjs';

const altar = DEFAULT_BOSSES.find((b) => b.name === 'The Coiled Altar');
const ulatek = DEFAULT_BOSSES.find((b) => b.name === "Ula'tek");

const abilities = [
  { gameID: 1, name: 'Venom Rupture' },
  { gameID: 2, name: 'Toxic Spit' },
  { gameID: 3, name: 'Volatile Venom' },
  { gameID: 4, name: 'Mutagenic Venom' },
  { gameID: 5, name: 'Wail of Terror' },
  { gameID: 6, name: 'Pummel' },
  { gameID: 7, name: 'Noxious Shell' },
];
const actors = [
  { id: 10, name: 'Armsguy', server: "Kel'Thuzad", subType: 'Warrior' },
  { id: 11, name: 'Locky', server: 'Area 52', subType: 'Warlock' },
  { id: 12, name: 'Other', server: 'Illidan', subType: 'Mage' },
];

test('server slugs match Warcraft Logs', () => {
  assert.equal(serverSlug("Kel'Thuzad"), 'kelthuzad');
  assert.equal(serverSlug('Area 52'), 'area-52');
  assert.equal(playerKey('Armsguy', "Kel'Thuzad"), 'Armsguy-kelthuzad');
});

test('early deaths skip excused abilities and deaths after the wipe call', () => {
  const fights = [
    { id: 1, startTime: 0, endTime: 300000, kill: false, wipeCalledTime: 200000, friendlyPlayers: [10, 11, 12] },
  ];
  const deaths = [
    // Rupture victim first: excused, doesn't use up the cutoff.
    { type: 'death', fight: 1, timestamp: 50000, targetID: 12, killingAbilityGameID: 1 },
    { type: 'death', fight: 1, timestamp: 60000, targetID: 10, killingAbilityGameID: 2 },
    { type: 'death', fight: 1, timestamp: 70000, targetID: 11, killingAbilityGameID: 2 },
    // Third real death: past the cutoff of 2.
    { type: 'death', fight: 1, timestamp: 80000, targetID: 12, killingAbilityGameID: 2 },
    // After the wipe call.
    { type: 'death', fight: 1, timestamp: 210000, targetID: 10, killingAbilityGameID: 2 },
  ];
  const result = analyzeBossReport({
    boss: altar,
    fights,
    actors,
    abilities,
    specs: new Map([[10, 'Arms'], [11, 'Affliction']]),
    deaths,
    deathCutoff: 2,
  });
  const arms = result.players['Armsguy-kelthuzad'];
  const lock = result.players['Locky-area-52'];
  const other = result.players['Other-illidan'];
  assert.equal(arms.earlyDeaths, 1);
  assert.equal(arms.lateDeaths, 1);
  assert.equal(arms.spec, 'Arms');
  assert.equal(lock.earlyDeaths, 1);
  assert.equal(other.excusedDeaths, 1);
  assert.equal(other.earlyDeaths, 0);
  assert.equal(other.lateDeaths, 1);
  assert.deepEqual(arms.deathCauses, { 'Toxic Spit': 1 });
});

test('orbs and Wail of Terror kicks count per eligible pull', () => {
  const fights = [
    { id: 1, startTime: 0, kill: false, friendlyPlayers: [10, 11, 12] },
    { id: 2, startTime: 400000, kill: false, friendlyPlayers: [10, 11, 12] },
    // A short wipe with no mechanics: not eligible.
    { id: 3, startTime: 800000, kill: false, friendlyPlayers: [10, 11, 12] },
  ];
  const debuffs = [
    { type: 'applydebuff', fight: 1, timestamp: 10000, targetID: 10, abilityGameID: 3 },
    { type: 'applydebuff', fight: 1, timestamp: 20000, targetID: 10, abilityGameID: 4 },
    { type: 'applydebuff', fight: 2, timestamp: 410000, targetID: 11, abilityGameID: 3 },
    { type: 'removedebuff', fight: 2, timestamp: 420000, targetID: 11, abilityGameID: 3 },
  ];
  const interrupts = [
    { type: 'interrupt', fight: 1, timestamp: 30000, sourceID: 10, abilityGameID: 6, extraAbilityGameID: 5 },
    // Interrupting something else doesn't count.
    { type: 'interrupt', fight: 2, timestamp: 430000, sourceID: 10, abilityGameID: 6, extraAbilityGameID: 2 },
  ];
  const result = analyzeBossReport({ boss: altar, fights, actors, abilities, specs: new Map(), debuffs, interrupts });
  assert.equal(result.mechanicPulls.orbs, 2);
  assert.equal(result.mechanicPulls.kicks, 1);
  const arms = result.players['Armsguy-kelthuzad'];
  assert.deepEqual(arms.mechanics.orbs, { count: 2, pulls: 2, pullsDone: 1 });
  assert.deepEqual(arms.mechanics.kicks, { count: 1, pulls: 1, pullsDone: 1 });
  assert.equal(result.players['Locky-area-52'].mechanics.orbs.count, 1);
  assert.equal(arms.pulls, 3);
});

test('eggs only count before 2:30 into the pull', () => {
  const fights = [{ id: 1, startTime: 1000000, kill: false, friendlyPlayers: [10, 11] }];
  const debuffs = [
    { type: 'applydebuff', fight: 1, timestamp: 1000000 + 60000, targetID: 10, abilityGameID: 7 },
    { type: 'applydebuff', fight: 1, timestamp: 1000000 + 140000, targetID: 10, abilityGameID: 7 },
    // After 2:30: free-for-all eggs, ignored.
    { type: 'applydebuff', fight: 1, timestamp: 1000000 + 200000, targetID: 11, abilityGameID: 7 },
  ];
  const result = analyzeBossReport({ boss: ulatek, fights, actors, abilities, specs: new Map(), debuffs });
  assert.equal(result.players['Armsguy-kelthuzad'].mechanics.eggs.count, 2);
  assert.equal(result.players['Locky-area-52'].mechanics.eggs.count, 0);
});

test('progression pulls stop at the first kill across reports', () => {
  const reports = [
    { code: 'B', reportStart: 2000, fights: [{ id: 1, startTime: 100, kill: false }, { id: 2, startTime: 200, kill: true }, { id: 3, startTime: 300, kill: true }] },
    { code: 'A', reportStart: 1000, fights: [{ id: 5, startTime: 100, kill: false }] },
    { code: 'C', reportStart: 9000, fights: [{ id: 1, startTime: 100, kill: true }] },
  ];
  const { selected, firstKill } = progressionFights(reports);
  assert.equal(firstKill, 2200);
  assert.deepEqual([...selected.get('B')], [1, 2]);
  assert.deepEqual([...selected.get('A')], [5]);
  assert.equal(selected.has('C'), false);
});

test('merging reports and raid averages', () => {
  const fights = [{ id: 1, startTime: 0, kill: false, friendlyPlayers: [10, 11] }];
  const debuffs = [{ type: 'applydebuff', fight: 1, timestamp: 5000, targetID: 10, abilityGameID: 3 }];
  const part = analyzeBossReport({ boss: altar, fights, actors, abilities, specs: new Map(), debuffs });
  const total = mergeBossTotals(mergeBossTotals(null, part), part);
  assert.equal(total.pulls, 2);
  assert.equal(total.players['Armsguy-kelthuzad'].mechanics.orbs.count, 2);
  const avg = raidAverages(total, altar);
  assert.equal(avg.orbs, 0.5); // Armsguy 1/pull, Locky 0/pull
});

test('specs and parses from API JSON', () => {
  const specs = specsFromPlayerDetails({
    data: { playerDetails: { dps: [{ id: 10, specs: [{ spec: 'Arms', count: 5 }, { spec: 'Fury', count: 1 }] }] } },
  });
  assert.equal(specs.get(10), 'Arms');
  const parse = parseSummary(
    { ranks: [{ rankPercent: 90, spec: 'Arms' }, { rankPercent: 70, spec: 'Arms' }, { rankPercent: 99, spec: 'Fury' }] },
    'Arms',
  );
  assert.deepEqual(parse, { best: 90, median: 80, kills: 2 });
});

test('ranking favours parse + few deaths + assigned mechanics', () => {
  const make = (name, median, earlyDeaths, eggs) => ({
    key: name,
    name,
    bosses: {
      "Ula'tek": {
        pulls: 40,
        earlyDeaths,
        parse: { best: median + 5, median },
        mechanics: { eggs: { count: eggs, pulls: 40, pullsDone: eggs, raidAvg: 10 / 40, assignedShare: 0.5, label: 'Eggs' } },
      },
    },
  });
  const ranked = rankCandidates(
    [make('Star', 90, 2, 36), make('Parser', 95, 12, 0), make('Average', 60, 6, 8), make('Weak', 40, 14, 0)],
    { minPulls: 10 },
  );
  assert.equal(ranked[0].name, 'Star');
  assert.equal(ranked.at(-1).name, 'Weak');
  assert.ok(ranked[0].metrics.assigned.length === 1);
  assert.ok(ranked[0].reasons.some((r) => r.includes('assigned')));
  // Weights change the order: pure parse puts Parser first.
  const byParse = rankCandidates(
    [make('Star', 90, 2, 36), make('Parser', 95, 12, 0)],
    { minPulls: 10, weights: { parse: 100, deaths: 0, mechanics: 0 } },
  );
  assert.equal(byParse[0].name, 'Parser');
});

test('roles: from playerDetails, else from the spec name', () => {
  const roles = rolesFromPlayerDetails({ data: { playerDetails: { tanks: [{ id: 1 }], healers: [{ id: 2 }], dps: [{ id: 3 }] } } });
  assert.deepEqual([...roles.entries()], [[1, 'tank'], [2, 'healer'], [3, 'dps']]);
  assert.equal(roleForSpec('Warrior', 'Arms'), 'dps');
  assert.equal(roleForSpec('Paladin', 'Protection'), 'tank');
  assert.equal(roleForSpec('Priest', 'Holy'), 'healer');
  assert.equal(roleForSpec('Demon Hunter', 'Devourer'), 'dps');
  assert.equal(roleForSpec('Evoker', 'Preservation'), 'healer');
});

test('parseCookies tolerates malformed percent-escapes without throwing', async () => {
  const { parseCookies } = await import('./recruit.mjs');
  const parsed = parseCookies('bad=%E0%A4%A; rf_session=good%20token');
  assert.equal(parsed.bad, '%E0%A4%A');
  assert.equal(parsed.rf_session, 'good token');
});

test('pulls are counted per spec, and older cached reports still add up', () => {
  const details = {
    data: { playerDetails: { dps: [{ id: 11, specs: [{ spec: 'Demonology', count: 3 }, { spec: 'Affliction', count: 1 }] }] } },
  };
  const fights = [1, 2, 3, 4, 5].map((id) => ({ id, startTime: id * 1000, kill: false, friendlyPlayers: [11] }));
  const part = analyzeBossReport({
    boss: altar, fights, actors, abilities, specs: specsFromPlayerDetails(details), specCounts: specCountsFromPlayerDetails(details),
  });
  const lock = part.players['Locky-area-52'];
  // Warcraft Logs only accounts for 4 of the 5 pulls: the main spec takes the rest.
  assert.deepEqual(lock.specPulls, { Affliction: 1, Demonology: 4 });

  // A report cached before specs were counted: all its pulls go to its main spec.
  const old = JSON.parse(JSON.stringify(part));
  delete old.players['Locky-area-52'].specPulls;
  old.players['Locky-area-52'].spec = 'Affliction';
  old.players['Locky-area-52'].pulls = 9;
  assert.deepEqual({ ...specPullsOf(old.players['Locky-area-52']) }, { Affliction: 9 });
  const total = mergeBossTotals(mergeBossTotals(null, part), old);
  assert.deepEqual(total.players['Locky-area-52'].specPulls, { Affliction: 10, Demonology: 4 });
  assert.equal(total.players['Locky-area-52'].spec, 'Affliction', 'the most played spec, not the first seen');
  assert.deepEqual(lock.specPulls, { Affliction: 1, Demonology: 4 }, 'merging leaves the cached part alone');
});

test('a player changing role is not counted twice', () => {
  const specs = [{ spec: 'Protection', count: 4 }, { spec: 'Arms', count: 6 }];
  const counts = specCountsFromPlayerDetails({ playerDetails: { tanks: [{ id: 1, specs }], dps: [{ id: 1, specs }] } });
  assert.deepEqual(counts.get(1), { Protection: 4, Arms: 6 });
});

test('each spec keeps its own parses, only for the role recruited for', () => {
  const rows = specBreakdown(
    { BeastMastery: 20, Marksmanship: 30 },
    { ranks: [{ spec: 'Beast Mastery', rankPercent: 80 }, { spec: 'Marksmanship', rankPercent: 60 }, { spec: 'Survival', rankPercent: 95.55 }] },
    'Hunter', 'dps',
  );
  assert.deepEqual(rows.map((r) => [r.spec, r.pulls, r.parse.median]), [['Marksmanship', 30, 60], ['BeastMastery', 20, 80], ['Survival', 0, 95.6]]);
  const druid = specBreakdown({ Balance: 5 }, { ranks: [{ spec: 'Restoration', rankPercent: 99 }, { spec: 'Balance', rankPercent: 50 }] }, 'Druid', 'dps');
  assert.deepEqual(druid.map((r) => r.spec), ['Balance']);
});

const warlock = () => {
  const spec = (name, pulls, percents) => ({ spec: name, pulls, percents, parse: { best: Math.max(...percents), median: percents[0], kills: percents.length } });
  return {
    key: 'g|Locky', name: 'Locky', className: 'Warlock', spec: 'Demonology',
    bosses: {
      'The Coiled Altar': { pulls: 40, earlyDeaths: 4, parse: { best: 70, median: 70, kills: 1 }, specs: [spec('Affliction', 40, [70])] },
      "Ula'tek": { pulls: 62, earlyDeaths: 2, parse: { best: 90, median: 80, kills: 2 }, specs: [spec('Demonology', 60, [90]), spec('Affliction', 2, [70])] },
    },
  };
};

test('one player on two specs is one row, and the parse follows the chosen specs', () => {
  const c = warlock();
  assert.deepEqual(playedSpecs(c).map((s) => [s.spec, s.pulls]), [['Demonology', 60], ['Affliction', 42]]);
  assert.equal(metricsFor(c).parse, 75); // 70 and 80, both bosses.
  const demo = { specs: new Set([specKey('Warlock', 'Demonology')]) };
  assert.equal(metricsFor(c, demo).parse, 90);
  assert.equal(bossParse(c, c.bosses['The Coiled Altar'], demo), null);
  // Deaths stay the whole player's.
  assert.equal(metricsFor(c, demo).pulls, 102);
  assert.equal(metricsFor(c, demo).earlyDeaths, 6);
  assert.equal(rankCandidates([c], { minPulls: 10 }).length, 1);
  assert.notEqual(specKey('Mage', 'Frost'), specKey('DeathKnight', 'Frost'));
  assert.equal(specKey('Death Knight', 'Frost'), specKey('DeathKnight', 'Frost'));
});

test('one odd pull does not list a player under that spec', () => {
  const c = warlock();
  c.bosses['The Coiled Altar'].specs = [{ spec: 'Demonology', pulls: 38, percents: [] }, { spec: 'Destruction', pulls: 2, percents: [] }];
  assert.deepEqual(playedSpecs(c).map((s) => s.spec), ['Demonology']);
});

test('results from before specs were kept still show and rank', () => {
  const c = warlock();
  Object.values(c.bosses).forEach((b) => { delete b.specs; });
  assert.deepEqual(playedSpecs(c).map((s) => [s.spec, s.pulls]), [['Demonology', 102]]);
  assert.equal(metricsFor(c).parse, 75);
  assert.equal(metricsFor(c, { specs: new Set([specKey('Warlock', 'Demonology')]) }).parse, 75);
});

const keysOf = (className, ...names) => new Set(names.map((n) => specKey(className, n)));

test('only specs with a chip on this tab can be switched off', () => {
  const off = keysOf('Warlock', 'Affliction');
  // Warlock isn't picked here: no chips, so nothing is off, no filter, no note.
  assert.equal(specsOffIn(off, new Set()).size, 0);
  assert.equal(specsOffIn(off, keysOf('Mage', 'Frost')).size, 0);
  assert.equal(specsCounted([warlock()], specsOffIn(off, new Set()), new Set()), null);
  assert.deepEqual([...specsOffIn(off, keysOf('Warlock', 'Affliction', 'Demonology'))], [...off]);

  // Same class, other tab: Balance was switched off on DPS, Tanks only has a
  // Guardian chip, so the bear's two Balance pulls stay as they are.
  const bear = {
    className: 'Druid', spec: 'Guardian',
    bosses: {
      "Ula'tek": {
        pulls: 42, earlyDeaths: 0, parse: { best: 80, median: 60, kills: 2 },
        specs: [{ spec: 'Guardian', pulls: 40, percents: [80] }, { spec: 'Balance', pulls: 2, percents: [40] }],
      },
    },
  };
  const chips = keysOf('Druid', 'Guardian');
  const applied = specsOffIn(keysOf('Druid', 'Balance'), chips);
  assert.equal(applied.size, 0);
  assert.equal(specsCounted([bear], applied, chips), null);
});

test('a class with a spec switched off counts only the specs with a chip that are on', () => {
  const c = warlock();
  // Two Destruction pulls on the Altar, behind Affliction, and a farm kill on
  // Destruction on Ula'tek with no counted pulls.
  c.bosses['The Coiled Altar'] = {
    pulls: 40, earlyDeaths: 0, parse: { best: 70, median: 55, kills: 2 },
    specs: [
      { spec: 'Affliction', pulls: 38, percents: [70] },
      { spec: 'Destruction', pulls: 2, percents: [40] },
    ],
  };
  c.bosses["Ula'tek"].specs = [
    { spec: 'Demonology', pulls: 60, percents: [65] },
    { spec: 'Destruction', pulls: 0, percents: [5] },
  ];
  c.bosses["Ula'tek"].parse = { best: 65, median: 35, kills: 2 };
  const chips = new Set(playedSpecs(c).map((s) => s.key));
  assert.deepEqual([...chips].sort(), [...keysOf('Warlock', 'Affliction', 'Demonology')].sort());

  const off = keysOf('Warlock', 'Affliction');
  const specs = specsCounted([c], off, chips);
  assert.deepEqual([...specs], [...keysOf('Warlock', 'Demonology')]);
  assert.equal(bossParse(c, c.bosses['The Coiled Altar'], { specs }), null);
  assert.equal(bossParse(c, c.bosses["Ula'tek"], { specs }), 65);
  assert.equal(metricsFor(c, { specs }).parse, 65);

  // A class with nothing off counts everything, the odd pull too.
  const mage = {
    className: 'Mage', spec: 'Frost',
    bosses: {
      "Ula'tek": {
        pulls: 32, earlyDeaths: 0, parse: { best: 80, median: 60, kills: 2 },
        specs: [{ spec: 'Frost', pulls: 30, percents: [80] }, { spec: 'Fire', pulls: 2, percents: [40] }],
      },
    },
  };
  const both = specsCounted([c, mage], off, new Set([...chips, ...keysOf('Mage', 'Frost')]));
  assert.ok(both.has(specKey('Mage', 'Fire')));
  assert.equal(metricsFor(mage, { specs: both }).parse, 60);
});

// The page's own script has no test harness, so check that it still calls these.
test('the page filters parses through the tested helpers', async () => {
  const fs = await import('node:fs/promises');
  const page = await fs.readFile(new URL('./recruit-page.html', import.meta.url), 'utf8');
  const render = page.slice(page.indexOf('const render = () => {'));
  assert.match(
    render,
    /renderClassFilter\(base\);\s+off = specsOffIn\(specsOff, chips\);[\s\S]+specs = specsCounted\(\[\.\.\.pool, \.\.\.benchPool\], off, chips\);[\s\S]+if \(off\.size && rows\.length\)/,
  );
  assert.match(page, /chips = new Set\(picked\.flatMap\(/);
});

test('a boss whose ranks name no spec keeps its parse while another spec is off', () => {
  const c = warlock();
  c.bosses["Ula'tek"] = {
    pulls: 30, earlyDeaths: 0, parse: { best: 77, median: null, kills: 3 },
    specs: [{ spec: 'Demonology', pulls: 30, percents: [], parse: { best: null, median: null, kills: 0 } }],
  };
  const chips = keysOf('Warlock', 'Affliction', 'Demonology');
  const specs = specsCounted([c], keysOf('Warlock', 'Affliction'), chips);
  assert.equal(bossParse(c, c.bosses["Ula'tek"], { specs }), 77);
});

test('someone listed under two roles gets the spec they played most, whichever list it is in', () => {
  const entry = (spec, count) => [{ id: 10, specs: [{ spec, count }] }];
  const main = (playerDetails) => specsFromPlayerDetails({ playerDetails }).get(10);
  assert.equal(main({ tanks: entry('Protection', 15), dps: entry('Arms', 1) }), 'Protection');
  assert.equal(main({ tanks: entry('Protection', 1), dps: entry('Arms', 15) }), 'Arms');
  assert.equal(main({ healers: entry('Holy', 9), dps: entry('Retribution', 2) }), 'Holy');

  // Pulls Warcraft Logs didn't account for go to that spec, also with one report.
  const details = { playerDetails: { tanks: entry('Protection', 15), dps: entry('Arms', 1) } };
  const fights = Array.from({ length: 20 }, (_, i) => ({ id: i + 1, startTime: i * 1000, kill: false, friendlyPlayers: [10] }));
  const part = analyzeBossReport({
    boss: altar, fights, actors, abilities, specs: specsFromPlayerDetails(details), specCounts: specCountsFromPlayerDetails(details),
  });
  const total = mergeBossTotals(null, part).players['Armsguy-kelthuzad'];
  assert.equal(total.spec, 'Protection');
  assert.deepEqual(total.specPulls, { Arms: 1, Protection: 19 });
});

test('a display name with replacement patterns is shown as typed', async () => {
  const { createRecruit } = await import('./recruit.mjs');
  const userName = "A$&B$'C$`D$$E";
  const recruit = createRecruit({
    storage: '/nowhere', env: {}, sessionFromToken: () => ({ discordId: '1', userName }), canUser: async () => true,
  });
  const out = {};
  const res = { writeHead: (status) => { out.status = status; }, end: (body) => { out.body = body; } };
  await recruit.handlePage({ headers: { cookie: 'rf_session=x' } }, res, ['recruit'], new URL('http://x/recruit'));
  assert.equal(out.status, 200);
  assert.ok(out.body.includes('<span>A$&amp;B$&#39;C$`D$$E · </span>'));
});

test('the page can load its scoring, colours and font', async () => {
  const { createRecruit } = await import('./recruit.mjs');
  const recruit = createRecruit({ storage: '/nowhere', env: {}, sessionFromToken: () => null });
  const get = async (name) => {
    const out = {};
    const res = { writeHead: (status, headers) => Object.assign(out, { status, headers }), end: (body) => { out.body = body; } };
    await recruit.handlePage({ headers: {} }, res, ['recruit', name], new URL(`http://x/recruit/${name}`));
    return out;
  };
  const files = { 'score.mjs': /^text\/javascript/, 'theme.css': /^text\/css/, 'inter.woff2': /^font\/woff2$/ };
  for (const [name, type] of Object.entries(files)) {
    const got = await get(name); // eslint-disable-line no-await-in-loop
    assert.equal(got.status, 200, name);
    assert.match(got.headers['Content-Type'], type);
    assert.ok(got.body.length > 1000, name);
  }
  assert.equal((await get('settings.json')).status, 404);
});
