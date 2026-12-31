import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import { runSimc, runStages, survivors, threadsFor } from './simc-runner.mjs';
import { itemRows } from './simc-items.mjs';
import { CONTENT, alive, character, drop, fakeSimc, gearOf, tableOf } from './simc-test-data.mjs';

const code = (c) => (e) => e.code === c;
const INPUT = 'paladin="Baseline"\nprofileset."1/2/raid-myth/3/700/0/neck////"=neck=,id=3\n';

test('threads: half the cores at most, at least one', () => {
  assert.equal(threadsFor({}, 16), 8);
  assert.equal(threadsFor({ GUILD_CLOUD_SIMC_THREADS: '4' }, 16), 4);
  assert.equal(threadsFor({ GUILD_CLOUD_SIMC_THREADS: '64' }, 16), 8);
  assert.equal(threadsFor({ GUILD_CLOUD_SIMC_THREADS: 'all' }, 6), 3);
  assert.equal(threadsFor({}, 1), 1);
});

test('one run: the report comes back, all output is read, no secrets go along', async () => {
  const fake = fakeSimc();
  process.env.GUILD_CLOUD_SECRET_FOR_TEST = 'x';
  try {
    const json = await runSimc({ command: fake.command, input: INPUT, timeoutMs: 20000 });
    assert.equal(json.sim.profilesets.results.length, 1);
    assert.equal(fake.calls()[0].input, INPUT);
    assert.ok(!fake.calls()[0].env.some((k) => k.startsWith('GUILD_CLOUD')));
  } finally {
    delete process.env.GUILD_CLOUD_SECRET_FOR_TEST;
  }
});

/** A child that never ends, whatever it is sent. */
const stubborn = (seen) => (program, args, options) => {
  const child = Object.assign(new EventEmitter(), {
    pid: 0,
    stdout: Object.assign(new EventEmitter(), { destroy: () => {} }),
    stderr: Object.assign(new EventEmitter(), { destroy: () => {} }),
    kill: (signal) => seen.kills.push(signal),
    unref: () => {},
  });
  Object.assign(seen, { program, args, options });
  return child;
};

test('the program gets an argument list and never a shell; a process that ignores the kill is left behind', async () => {
  const seen = { kills: [] };
  const program = '/opt/a folder/simc; rm -rf $HOME';
  await assert.rejects(
    runSimc({ command: [program], input: INPUT, timeoutMs: 20, killWaitMs: 20, spawnImpl: stubborn(seen) }),
    code('timeout'),
  );
  assert.equal(seen.program, program);
  assert.equal(seen.args.length, 2);
  assert.match(seen.args[0], /in\.simc$/);
  assert.match(seen.args[1], /^json2=.*out\.json$/);
  assert.equal(seen.options.shell, undefined);
  assert.deepEqual(seen.kills, ['SIGKILL']);
  assert.ok(!fs.existsSync(seen.args[0]), 'the input file is deleted');
});

test('time limit and stop kill the process', async () => {
  const fake = fakeSimc();
  fake.mode({ hang: true });
  await assert.rejects(runSimc({ command: fake.command, input: INPUT, timeoutMs: 1500 }), code('timeout'));
  const controller = new AbortController();
  const run = runSimc({ command: fake.command, input: INPUT, timeoutMs: 60000, signal: controller.signal });
  while (fake.calls().length < 2) await new Promise((r) => setTimeout(r, 20));
  const { pid } = fake.calls()[1];
  assert.equal(os.getPriority(pid), os.constants.priority.PRIORITY_LOW);
  controller.abort();
  await assert.rejects(run, code('stopped'));
  assert.ok(fake.calls().every((c) => !alive(c.pid)));
});

test('a run that fills the disk is stopped', async () => {
  const fake = fakeSimc();
  fake.mode({ flood: 4096 });
  await assert.rejects(
    runSimc({ command: fake.command, input: INPUT, timeoutMs: 8000, maxDiskBytes: 2048, diskLookMs: 20 }),
    /wrote too much/,
  );
  assert.ok(fake.calls().every((c) => !alive(c.pid)));
});

test('a missing program and a crash say so', async () => {
  const fake = fakeSimc();
  fake.mode({ crash: true });
  await assert.rejects(runSimc({ command: ['/no/such/simc'], input: INPUT, timeoutMs: 5000 }), code('no-simc'));
  await assert.rejects(runSimc({ command: fake.command, input: INPUT, timeoutMs: 20000 }), /SimC stopped: Something broke/);
});

test('survivors: clear losers go, anything within both errors stays', () => {
  const rows = [
    { name: 'up', mean: 105, mean_error: 1 },
    { name: 'close', mean: 98.5, mean_error: 1 },
    { name: 'down', mean: 90, mean_error: 1 },
  ];
  assert.deepEqual(survivors(rows, { mean: 100, error: 1 }), ['up', 'close']);
});

const paladin = () => character(66, [gearOf('MAIN_HAND', 100, { inv: 'WEAPON' }), gearOf('NECK', 101, { bonusIds: [7], stats: { haste: 50 } })]);
const itemsFor = (c) =>
  itemRows({
    character: c,
    table: tableOf([drop(200, 'NECK', 4, 0), drop(201, 'CLOAK', 4, 1), drop(202, 'WAIST', 4, 4)]),
    content: CONTENT,
  }).items;

const through = (fake) => (input) => runSimc({ command: fake.command, input, timeoutMs: 20000 });

test('stages drop clear losers and keep every row\'s last result', async () => {
  const fake = fakeSimc();
  fake.mode({ gains: { 201: 0.9 } });
  const c = paladin();
  const stages = [];
  const { json, rows } = await runStages({ character: c, items: itemsFor(c), run: through(fake), onStage: (s) => stages.push(s.rows) });
  assert.deepEqual(stages, [3, 2, 2]);
  assert.deepEqual(fake.calls().map((x) => /target_error=(\S+)/.exec(x.input)[1]), ['1', '0.2', '0.1']);
  assert.equal(rows.length, 3);
  assert.deepEqual(json.sim.profilesets.results.map((r) => r.simbot.stage).sort(), [1, 3, 3]);
});

test('an item SimC does not know is left out and the run goes on', async () => {
  const fake = fakeSimc();
  fake.mode({ unknown: [201] });
  const c = paladin();
  const { json, rows } = await runStages({ character: c, items: itemsFor(c), run: through(fake) });
  assert.equal(rows.length, 3);
  assert.equal(json.sim.profilesets.results.length, 2);
});

test('a worn item SimC reads at another level loses its armory stats and runs once again', async () => {
  const fake = fakeSimc();
  fake.mode({ seen: { neck: { ilevel: 720 } } });
  const c = paladin();
  await runStages({ character: c, items: itemsFor(c), run: through(fake) });
  const neck = fake.calls().map((x) => /^neck=(.*)$/m.exec(x.input)[1]);
  assert.equal(neck.length, 4);
  assert.match(neck[0], /stats=50haste/);
  assert.ok(neck.slice(1).every((line) => !line.includes('stats=') && line.includes('ilevel=690')));
});
