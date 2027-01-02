import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadEnvFile } from './env-file.mjs';
import { cli, main } from './simc-check.mjs';
import { fakeGameData, fakeSimc, GAME_DATA_ENV } from './simc-test-data.mjs';
import { RAID_ZONES } from './season.mjs';

const ID = 'MadeUpReport0001';
const worn = (text, ilevel = 690) => ({ name: 'x', encoded_item: `made_up,${text}`, ilevel });
const row = (id, slot, mean, more = {}) => ({
  name: `1320/500/raid-myth/${id}/700/${more.enchant ?? 0}/${slot}////${more.catalyst ?? ''}`,
  mean,
  mean_error: 2,
});

const report = () => ({
  simbot: {
    meta: {
      rawFormData: {
        profile: { identity: { specId: 66, name: 'Secretname' } },
        droptimizerItems: [{ id: row(200, 'neck', 0).name, item: { id: 200, name: 'Made-up Chain', inventoryType: 2 } }],
      },
    },
  },
  sim: {
    options: { fight_style: 'Patchwerk', max_time: 300, desired_targets: 1 },
    players: [
      {
        name: 'Secretname',
        race: 'human',
        level: 90,
        talents: 'CIEAAAAAAAAAAAAAAAAAAAAAAAAAAA',
        gear: {
          shoulders: worn('id=50,bonus_id=1/2,enchant_id=7'),
          neck: worn('id=51,gem_id=9,input=C:/evil.simc'),
          main_hand: worn('id=52'),
        },
        collected_data: { dps: { mean: 2000, mean_std_dev: 2 } },
      },
    ],
    profilesets: {
      results: [
        row(200, 'neck', 2040),
        row(201, 'shoulders', 1900),
        { name: '1320/500/raid-myth/202/700/0/trinket1///swap_trinket/', mean: 2100, mean_error: 2 },
      ],
    },
  },
});

const world = () => {
  const fake = fakeSimc();
  const lines = [];
  const options = { env: { GUILD_CLOUD_SIMC_PATH: fake.path }, command: fake.command, out: (l) => lines.push(l), cores: 8 };
  return { fake, lines, options, text: () => lines.join('\n') };
};

const saved = (data) => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rf-check-')), 'data.json');
  fs.writeFileSync(file, JSON.stringify(data));
  return file;
};

test('says what is wrong with the path', async () => {
  const w = world();
  assert.equal(await main([], { ...w.options, env: {} }), 1);
  assert.equal(await main([], { ...w.options, env: { GUILD_CLOUD_SIMC_PATH: '/no/simc' } }), 1);
  w.fake.mode({ crash: true });
  assert.equal(await main([], w.options), 1);
  assert.match(w.text(), /not set[\s\S]*not a file[\s\S]*Something broke/);
});

test('the check says the version, the threads and what a raid takes', async () => {
  const w = world();
  let time = 0;
  // The test sim "takes" 10 s: twice the measured PC.
  assert.equal(await main([], { ...w.options, now: () => (time += 5000) - 5000 }), 0, w.text());
  assert.match(w.text(), /Version 1210-01/);
  assert.match(w.text(), /8 cores; a sim uses 4 threads/);
  assert.match(w.text(), /about 5 minutes/);
});

test('compares a saved report row by row, from checked numbers only', async () => {
  const w = world();
  w.fake.mode({ gains: { 200: 1.02, 201: 1.0 } });
  assert.equal(await main([saved(report())], w.options), 0, w.text());
  const [input] = w.fake.calls().map((c) => c.input);
  assert.match(input, /^shoulder=,id=50,bonus_id=1\/2,enchant_id=7,ilevel=690$/m);
  assert.match(input, /profileset\."1320\/500\/raid-myth\/200\/700\/0\/neck\/\/\/\/"=neck=,id=200,gem_id=9,ilevel=700/);
  assert.doesNotMatch(input, /evil|Secretname|made_up/);
  assert.match(w.text(), /Made-up Chain \(neck 700\)\s+\+2\.00%\s+\+2\.00%\s+[+-]0\.00%\s+yes/);
  assert.match(w.text(), /Item 201 \(shoulder 700\)\s+-5\.00%\s+\+0\.00%\s+\+5\.00%\s+NO/);
  assert.match(w.text(), /1 row of the report left out/);
  assert.match(w.text(), /Summary: 1 of 2 rows agree within both errors; the largest difference is \+5\.00% on Item 201/);
  assert.doesNotMatch(w.text(), /Secretname/);
});

test('a catalyst row is worn as the tier piece; a link is fetched from Raidbots', async () => {
  const w = world();
  const data = report();
  const tier = row(203, 'hands', 2010, { catalyst: '203' });
  data.sim.profilesets.results = [tier];
  data.simbot.meta.rawFormData.droptimizerItems = [{ id: tier.name, item: { id: 9004 } }];
  const asked = [];
  const fetchImpl = async (url) => {
    asked.push(url);
    return new Response(JSON.stringify(data));
  };
  assert.equal(await main([`https://www.raidbots.com/simbot/report/${ID}`], { ...w.options, fetchImpl }), 0, w.text());
  assert.deepEqual(asked, [`https://www.raidbots.com/reports/${ID}/data.json`]);
  assert.match(w.fake.calls()[0].input, /=hands=,id=9004,redirected_base_stats=203,ilevel=700/);
});

test('a report that cannot be used says why and starts nothing', async () => {
  const w = world();
  const noTalents = report();
  delete noTalents.sim.players[0].talents;
  for (const arg of [saved({}), saved(noTalents), 'https://evil.example/x']) {
    assert.equal(await main([arg], w.options), 1);
  }
  assert.equal(w.fake.calls().length, 0);
  assert.match(w.text(), /no gear[\s\S]*talents[\s\S]*Only Raidbots/);
});

test('.env lines: quotes off, the environment wins', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-env-'));
  fs.writeFileSync(path.join(dir, '.env'), '# note\r\nA="C:\\simc\\simc.exe"\r\nB=2\r\n');
  const env = { B: 'kept' };
  loadEnvFile(dir, env);
  assert.deepEqual(env, { B: 'kept', A: 'C:\\simc\\simc.exe' });
});

test('every failure says one next step, with the exit code of a crash', async () => {
  const w = world();
  const ends = async (args, more, expected) => {
    w.lines.length = 0;
    assert.equal(await main(args, { ...w.options, ...more }), 1);
    assert.match(w.lines.at(-1), expected);
  };
  await ends([], { env: {} }, /is not set.*Set it to the full path of simc\.exe/);
  await ends([], { env: { GUILD_CLOUD_SIMC_PATH: '/no/simc' } }, /not a file.*Set it to the full path/);
  await ends([], { env: { GUILD_CLOUD_SIMC_PATH: path.dirname(w.fake.path) } }, /is a folder.*Pick simc\.exe inside it/);
  await ends([], { command: ['/no/simc'] }, /could not start.*does not end in simc\.exe.*Windows Security/);
  await ends([], { command: [process.execPath, '-e', 'process.exit(53)'] }, /no result \(exit code 53\)\. Run vc_redist\.x64\.exe/);
  w.fake.mode({ crash: true });
  await ends([], {}, /Something broke \(exit code 1\)\. Download SimulationCraft again/);
  await ends([os.tmpdir()], {}, /That is a folder.*Try another Raidbots Droptimizer/);
  await ends([saved({})], {}, /no gear\. Try another/);
});

test('the short test says it is starting and gives up, naming the program to use', async () => {
  const w = world();
  w.fake.mode({ hang: true });
  assert.equal(await main([], { ...w.options, testLimitMs: 300 }), 1);
  assert.match(w.lines[0], /^Starting SimulationCraft/);
  assert.match(w.lines.at(-1), /took too long\. .*simc\.exe, not SimulationCraft\.exe/);
});

test('a comparison that runs out of time is a report too big, not a wrong program', async () => {
  const w = world();
  w.fake.mode({ hang: true });
  const env = { ...w.options.env, GUILD_CLOUD_SIMC_TIMEOUT_MINUTES: '0.005' };
  assert.equal(await main([saved(report())], { ...w.options, env }), 1);
  assert.match(w.lines.at(-1), /took too long\. This report is too big for the time limit/);
});

test('a SimC that knows none of the items says to update it', async () => {
  for (const rows of [2, 20]) {
    const w = world();
    const ids = Array.from({ length: rows }, (_, i) => 300 + i);
    const data = report();
    data.sim.profilesets.results = ids.map((id) => row(id, 'neck', 2000));
    w.fake.mode({ unknown: ids });
    assert.equal(await main([saved(data)], w.options), 1);
    assert.match(w.lines.at(-1), /older than the items\. Update it/, `${rows} rows`);
  }
});

test('a .env only administrators may read asks for an administrator prompt', async () => {
  for (const code of ['EACCES', 'EPERM']) {
    const lines = [];
    const load = () => {
      throw Object.assign(new Error('denied'), { code });
    };
    assert.equal(await cli([], '/x', { load, out: (l) => lines.push(l) }), 1);
    assert.match(lines[0], /Open the command prompt as administrator and run this again/);
  }
});

test('started through a linked folder it still runs', () => {
  const link = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rf-link-')), 'server');
  fs.symlinkSync(path.dirname(fileURLToPath(import.meta.url)), link, 'junction');
  const env = { ...process.env, GUILD_CLOUD_SIMC_PATH: '/no/simc' };
  let said = '';
  try {
    said = execFileSync(process.execPath, [path.join(link, 'simc-check.mjs')], { env, encoding: 'utf8' });
  } catch (error) {
    said = error.stdout;
  }
  assert.match(said, /not a file/);
});

test('the check ends with one line on the tier pieces, and never fails over them', async () => {
  const storage = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-check-tier-'));
  const api = fakeGameData();
  const opens = RAID_ZONES.find((z) => z.name === 'The Worldcore').from;
  let at = opens - 30 * 86400000;
  const line = async (more = {}) => {
    const w = world();
    const env = { ...w.options.env, ...GAME_DATA_ENV, GUILD_CLOUD_STORAGE_PATH: storage, ...more };
    assert.equal(await main([], { ...w.options, env, fetchImpl: api.fetchImpl, now: () => at }), 0, w.text());
    assert.equal(w.lines.filter((l) => l.includes('Tier pieces')).length, 1);
    return w.lines.at(-1);
  };
  assert.match(await line({ GUILD_CLOUD_BLIZZARD_CLIENT_ID: '' }), /^Tier pieces of The Venomous Abyss: not all known\. Blizzard API keys are not set in the server \.env\. Without them/);
  api.down = 403;
  assert.match(await line(), /^Tier pieces of The Venomous Abyss: not all known\. Blizzard API .* failed \(403\)\. Without them/);
  api.down = null;
  assert.match(await line(), /: Blizzard has none for any class\. Without them, tokens and catalyst versions are left out, unless a pasted Raidbots sim happens to name the piece\.$/);
  api.season(2055);
  assert.match(await line(), /^Tier pieces of The Venomous Abyss: all known/);
  const asked = api.calls.length;
  assert.match(await line(), /all known/);
  assert.equal(api.calls.length, asked, 'kept where the server finds it');
  assert.ok(JSON.parse(fs.readFileSync(path.join(storage, 'loot', 'tier-sets.json'), 'utf8')).raids['2055-2067']);

  // From a week before it opens: the next raid.
  at = opens - 7 * 86400000 - 1;
  assert.match(await line(), /The Venomous Abyss/);
  at += 1;
  api.season(2116, ['DEATHKNIGHT', 'DEMONHUNTER', 'DRUID', 'EVOKER', 'HUNTER', 'MAGE', 'MONK', 'PALADIN', 'PRIEST', 'ROGUE', 'SHAMAN', 'WARLOCK']);
  assert.match(await line(), /^Tier pieces of The Worldcore: Blizzard has none for Warrior\. Without them/);

  RAID_ZONES.push({ name: 'Some Later Raid', from: at });
  assert.match(await line(), /^Tier pieces of Some Later Raid: its set numbers are not in tier-sets\.mjs yet/);
  RAID_ZONES.pop();
});
