// The timer length store and route (timer-lengths.mjs). All synthetic.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createTimerLengths, matchPulls, cleanPull, KEEP_PULLS } from './timer-lengths.mjs';
import { createBossTimelines } from './boss-timeline.mjs';

const matchPull = (one, recordings) => matchPulls([one], recordings)[0];
const contract = JSON.parse(fs.readFileSync(new URL('../tools/addon/timer-lengths.contract.json', import.meta.url), 'utf8'));
const NOW = Date.UTC(2027, 0, 6);
const START = 1767657600;
const SPELL = 1100001;

const pull = (startedAt = START, extra = {}) => ({
  encounterId: 3010,
  difficultyId: 15,
  startedAt,
  seconds: 90,
  kill: false,
  build: 'x',
  bossMod: false,
  timers: [[0, 20, 20, 1], [20, 20, 40, 1], [40, 20, 60, 1]],
  ...extra,
});
/** The guild's recorded pull of it; the recorder's clock is `drift` s off. */
const recorded = (id, startedAt, drift = 0, extra = {}) => ({ id, encounterId: 3010, difficultyId: 15, startedAt: (startedAt + drift) * 1000, duration: 90, result: 'wipe', hasFull: true, ...extra });

const fakeTimelines = (have = {}) => {
  const revisions = new Map();
  const listeners = new Set();
  const wanted = [];
  return {
    wanted,
    peeks: [],
    revisionOf: (id) => revisions.get(id) ?? 0,
    async peek(p) {
      this.peeks.push(p.id);
      return have[p.id] ?? null;
    },
    want: (p) => wanted.push(p.id),
    onSaved: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    save(id, timeline) {
      have[id] = timeline;
      revisions.set(id, (revisions.get(id) ?? 0) + 1);
      listeners.forEach((fn) => fn(id));
    },
  };
};
const timeline = () => ({
  phases: [{ n: 1, t: 0, label: 'Phase 1' }],
  // The same ability under a second id: known by its name.
  casts: [20.1, 40, 60.2].flatMap((t) => [SPELL, SPELL + 1].map((spellId) => ({ t, spellId, kind: 'cast', npcId: 1 }))),
  abilities: { [SPELL]: { name: 'Smash' }, [SPELL + 1]: { name: 'Smash' } },
});

const setup = async (t, { pulls = [], timelines = fakeTimelines(), now = () => NOW, onLook = () => {} } = {}) => {
  const storage = await fsp.mkdtemp(path.join(os.tmpdir(), 'rf-timers-'));
  let changes = 0;
  const make = () =>
    createTimerLengths({ storage, pullDesk: () => ({ pullsFor: () => (onLook(), pulls) }), timelines, now, onChange: () => (changes += 1), log: () => {} });
  const store = make();
  t.after(() => fsp.rm(storage, { recursive: true, force: true }));
  const post = async (body) => {
    let answer;
    const json = (res, status, out) => (answer = { status, body: out });
    await store.handle({ method: 'POST' }, {}, ['lengths'], {
      json,
      fail: (res, status, error) => json(res, status, { error }),
      readBody: async () => body,
    });
    return answer;
  };
  const saved = async (key = '3010-15') => JSON.parse(await fsp.readFile(path.join(storage, 'addon', 'timer-lengths', `${key}.json`), 'utf8')).pulls;
  return { storage, store, post, saved, timelines, pulls, make, changes: () => changes };
};

test('contract: the request is answered as written', async (t) => {
  const { post, saved } = await setup(t);
  const res = await post(contract.request);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, contract.answer);
  const stored = await saved();
  assert.deepEqual(stored.map((p) => p.startedAt), [1767658000, 1767657600]);
  assert.deepEqual(stored[1].timers, contract.request.pulls[0].timers);
  // Nothing about who sent it, and no id.
  assert.deepEqual(Object.keys(stored[0]).sort(), ['bossMod', 'build', 'kill', 'seconds', 'startedAt', 'timers']);
  assert.deepEqual((await post(contract.request)).body, { saved: 0, known: 2, skipped: 0 });
});

test('the same pull from many raiders counts once, the fullest record kept', async (t) => {
  const { post, saved } = await setup(t);
  await post({ v: 1, pulls: [pull()] });
  // A raider who saw fewer casts, and one with as many: the first stays.
  assert.deepEqual((await post({ v: 1, pulls: [pull(START + 4, { seconds: 92, timers: [[0, 20, 20, 1]] })] })).body, { saved: 0, known: 1, skipped: 0 });
  await post({ v: 1, pulls: [pull(START - 3, { build: 'tie' })] });
  assert.equal((await saved())[0].build, 'x');
  await post({ v: 1, pulls: [pull(START + 5, { build: 'more', timers: [...pull().timers, [60, 20, 80, 1]] })] });
  assert.deepEqual((await saved()).map((p) => p.build), ['more']);
  // Another start, or another length, is another pull.
  await post({ v: 1, pulls: [pull(START + 200), pull(START + 5, { seconds: 60 })] });
  assert.equal((await saved()).length, 3);
});

test('twenty raiders posting at once lose nothing and write one file', async (t) => {
  const { post, saved } = await setup(t);
  const answers = await Promise.all(
    Array.from({ length: 20 }, (_, i) => post({ v: 1, pulls: [pull(), pull(START + 1000 + i * 100)] })),
  );
  assert.equal(answers.reduce((n, a) => n + a.body.saved, 0), 21);
  assert.equal(answers.reduce((n, a) => n + a.body.known, 0), 19);
  assert.equal((await saved()).length, 21);
});

test('bad input is skipped or refused, never a 500', async (t) => {
  const { post, saved } = await setup(t);
  const bad = [
    null,
    'x',
    pull(START, { difficultyId: 8 }),
    pull(START, { seconds: 19 }),
    pull(START, { seconds: 3601 }),
    pull(START, { encounterId: -1 }),
    pull(START, { encounterId: '../../x' }),
    pull(NOW / 1000 + 200000),
    pull(START, { timers: [] }),
    pull(START, { timers: [[0, 901, 1, 1]] }),
    pull(START, { timers: [[0, 0, 1, 1]] }),
    pull(START, { timers: [[0, 10, 10, 4]] }),
    pull(START, { timers: [[0, null, 10, 1]] }),
    pull(START, { timers: Array(301).fill([0, 20, 20, 1]) }),
  ];
  assert.deepEqual((await post({ v: 1, pulls: [...bad, pull()] })).body, { saved: 1, known: 0, skipped: bad.length });
  assert.equal((await saved()).length, 1);
  for (const body of [null, {}, { v: 2, pulls: [] }, { v: 1, pulls: {} }, { v: 1, pulls: Array(21).fill(pull()) }]) {
    assert.equal((await post(body)).status, 400);
  }
  assert.equal(cleanPull(pull(), NOW).key, '3010-15');
});

test('only the newest pulls of a boss are kept', async (t) => {
  const { post, saved } = await setup(t);
  for (let i = 0; i < 5; i += 1) await post({ v: 1, pulls: Array.from({ length: 20 }, (_, j) => pull(START + (i * 20 + j) * 100)) });
  const stored = await saved();
  assert.equal(stored.length, KEEP_PULLS);
  assert.equal(stored[0].startedAt, START + 9900);
  assert.deepEqual((await post({ v: 1, pulls: [pull()] })).body, { saved: 0, known: 1, skipped: 0 });
});

test('a damaged file starts over', async (t) => {
  const { storage, post, saved } = await setup(t);
  await fsp.mkdir(path.join(storage, 'addon', 'timer-lengths'), { recursive: true });
  await fsp.writeFile(path.join(storage, 'addon', 'timer-lengths', '3010-15.json'), '{');
  assert.equal((await post({ v: 1, pulls: [pull()] })).body.saved, 1);
  assert.equal((await saved()).length, 1);
});

test('matching: close in start and length, with the same end, never a guess', () => {
  const mine = pull();
  assert.equal(matchPull(mine, [recorded('a', START, 119)])?.id, 'a');
  assert.equal(matchPull(mine, [recorded('a', START, -121)]), null);
  assert.equal(matchPull(mine, [recorded('a', START, 0, { duration: 92.5 })]), null);
  // The recorder's clock may be 90 s off: the closest can be the pull before.
  assert.equal(matchPull(mine, [recorded('before', START, 0), recorded('mine', START, 90)]), null);
  assert.equal(matchPull(mine, [recorded('kill', START, 0, { result: 'kill' }), recorded('mine', START, 90)])?.id, 'mine');
  assert.equal(matchPull(pull(START, { kill: true }), [recorded('a', START)]), null);
});

test('learns from recorded pulls, asks for missing timelines, and notices them', async (t) => {
  let clock = NOW;
  const pulls = [recorded('p1', START, 30), recorded('p2', START + 500, 30)];
  const timelines = fakeTimelines({ p1: timeline() });
  const { post, store, changes } = await setup(t, { pulls, timelines, now: () => clock });
  await post({ v: 1, pulls: [pull(), pull(START + 500)] });
  const first = (await store.bundlePart())['3010-15'];
  assert.deepEqual(first, { pulls: 1, lengths: [[20, SPELL, 1, 3, 3, 0]], phases: [] });
  assert.ok(timelines.wanted.includes('p2'));
  // Asked again, nothing is read again.
  const peeks = timelines.peeks.length;
  await store.bundlePart();
  assert.equal(timelines.peeks.length, peeks);
  // The timeline arrives.
  const before = changes();
  timelines.save('p2', timeline());
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(changes(), before + 1);
  assert.deepEqual((await store.bundlePart())['3010-15'], { pulls: 2, lengths: [[20, SPELL, 1, 6, 6, 1]], phases: [] });
  // A pull whose log turns up later is found after a while.
  const lately = NOW / 1000 - 3600;
  await post({ v: 1, pulls: [pull(lately)] });
  await store.bundlePart();
  pulls.push(recorded('p3', lately, 30));
  timelines.save('p3', timeline());
  assert.equal((await store.bundlePart())['3010-15'].pulls, 2);
  clock += 6 * 60 * 1000;
  assert.equal((await store.bundlePart())['3010-15'].pulls, 3);
});

test('pulls that can never be learned from are not looked at again and again', async (t) => {
  let clock = NOW;
  let looks = 0;
  const lately = NOW / 1000 - 3600;
  // Recorded, but with neither a timeline nor a log; and one nobody recorded.
  const pulls = [recorded('gone', START, 0, { hasFull: false })];
  const timelines = fakeTimelines();
  const { store, post } = await setup(t, { pulls, timelines, now: () => clock, onLook: () => (looks += 1) });
  await post({ v: 1, pulls: [pull(), pull(START + 5000)] });
  await store.bundlePart();
  const first = looks;
  clock += 60 * 60 * 1000;
  await store.bundlePart();
  assert.equal(looks, first);
  assert.deepEqual(timelines.wanted, []);
  // Its timeline turns up after all.
  timelines.save('gone', timeline());
  assert.equal((await store.bundlePart())['3010-15'].pulls, 1);
  // One from today is looked for again, until it is a day old.
  await post({ v: 1, pulls: [pull(lately)] });
  await store.bundlePart();
  const second = looks;
  clock += 6 * 60 * 1000;
  await store.bundlePart();
  assert.equal(looks, second + 1);
  clock += 24 * 60 * 60 * 1000;
  await store.bundlePart(); // the last look
  const last = looks;
  clock += 60 * 60 * 1000;
  await store.bundlePart();
  assert.equal(looks, last);
});

test('a wipe whose full log comes later still gets its timeline', async (t) => {
  let clock = NOW;
  const lately = NOW / 1000 - 600;
  const wipe = recorded('p1', lately, 0, { hasFull: false });
  const timelines = fakeTimelines();
  const { store, post } = await setup(t, { pulls: [wipe], timelines, now: () => clock });
  await post({ v: 1, pulls: [pull(lately)] });
  await store.bundlePart();
  assert.deepEqual(timelines.wanted, []);
  wipe.hasFull = true;
  clock += 6 * 60 * 1000;
  await store.bundlePart();
  assert.deepEqual(timelines.wanted, ['p1']);
});

test('two pulls that fit one recorded pull both wait', async (t) => {
  let clock = NOW;
  const lately = NOW / 1000 - 3600;
  const pulls = [recorded('first', lately)];
  const timelines = fakeTimelines({ first: timeline(), third: timeline() });
  const { store, post } = await setup(t, { pulls, timelines, now: () => clock });
  // The same length, 90 s apart; the second one's recording isn't here yet.
  await post({ v: 1, pulls: [pull(lately), pull(lately + 90)] });
  assert.deepEqual(await store.bundlePart(), {});
  // It comes, for a recorder whose clock is right 100 s apart: still no guess.
  pulls.push(recorded('second', lately + 100));
  clock += 6 * 60 * 1000;
  assert.deepEqual(await store.bundlePart(), {});
  // Others of that boss teach as before.
  await post({ v: 1, pulls: [pull(lately + 1000)] });
  pulls.push(recorded('third', lately + 1000));
  clock += 6 * 60 * 1000;
  assert.equal((await store.bundlePart())['3010-15'].pulls, 1);
});

test('matching: a recording two stored pulls fit is nobody\'s, also when one of them fits another too', () => {
  // Three equal wipes 110 s apart, a recorder 90 s ahead, the last not recorded.
  const mine = [pull(START), pull(START + 110), pull(START + 220)];
  const have = [recorded('one', START, 90), recorded('two', START + 110, 90)];
  assert.deepEqual(matchPulls(mine, have), [null, null, null]);
  // Far enough apart, each finds its own.
  const apart = [pull(START), pull(START + 300)];
  assert.deepEqual(matchPulls(apart, [recorded('one', START, 90), recorded('two', START + 300, 90)]).map((p) => p?.id), ['one', 'two']);
});

test('a pull that waits is found without another post, and nothing new is not learned again', async (t) => {
  let clock = NOW;
  const lately = NOW / 1000 - 3600;
  const pulls = [recorded('p1', lately)];
  const timelines = fakeTimelines({ p1: timeline(), p2: timeline() });
  const { store, post } = await setup(t, { pulls, timelines, now: () => clock });
  await post({ v: 1, pulls: [pull(lately), pull(lately + 500)] });
  const first = await store.learned('3010-15');
  assert.equal(first.entry.pulls, 1);
  clock += 6 * 60 * 1000;
  const again = await store.learned('3010-15');
  assert.notEqual(again, first); // looked again
  assert.equal(again.entry, first.entry); // and kept what it knew
  pulls.push(recorded('p2', lately + 500));
  clock += 6 * 60 * 1000;
  assert.equal((await store.learned('3010-15')).entry.pulls, 2);
  // A new version of a timeline is learned from.
  timelines.save('p2', { ...timeline(), casts: [] });
  assert.equal((await store.learned('3010-15')).entry.lengths[0][5], 0);
});

test('one bundle looks at a limited number of bosses, and warming does its work ahead', async (t) => {
  let looks = 0;
  // Nothing recorded: no boss teaches anything.
  const { store, make, post } = await setup(t, { onLook: () => (looks += 1) });
  for (let i = 0; i < 100; i += 20) {
    await post({ v: 1, pulls: Array.from({ length: 20 }, (_, j) => pull(START + (i + j) * 1000, { encounterId: 3000 + i + j })) });
  }
  await store.bundlePart();
  looks = 0;
  const fresh = make();
  await fresh.warm();
  assert.equal(looks, 80);
  assert.deepEqual(await fresh.bundlePart(), {});
  assert.equal(looks, 80);
});

test('the bundle holds the bosses raided last, after a restart too', async (t) => {
  const pulls = [];
  const have = {};
  for (let i = 0; i < 45; i += 1) {
    pulls.push(recorded(`p${i}`, START + i * 1000, 0, { encounterId: 3000 + i }));
    have[`p${i}`] = timeline();
  }
  // The fake desk answers by start time, so every boss finds its own pull.
  const { store, make, post } = await setup(t, { pulls, timelines: fakeTimelines(have) });
  for (let i = 0; i < 45; i += 20) {
    await post({ v: 1, pulls: Array.from({ length: Math.min(20, 45 - i) }, (_, j) => pull(START + (i + j) * 1000, { encounterId: 3000 + i + j })) });
  }
  const out = await store.bundlePart();
  assert.equal(Object.keys(out).length, 40);
  assert.ok(out['3044-15'] && !out['3004-15']);
  assert.equal(JSON.stringify(await make().bundlePart()), JSON.stringify(out));
});

test('a wipe gets its timeline built from the full log, and bosses are learned from it', async (t) => {
  const storage = await fsp.mkdtemp(path.join(os.tmpdir(), 'rf-timers-bt-'));
  t.after(() => fsp.rm(storage, { recursive: true, force: true }));
  const desk = {
    pullsFor: () => [recorded('p1', START)],
    readFullLog: async () => 'log',
    buildTimeline: async (loader) => {
      await loader();
      return { duration: 90, ...timeline(), npcs: {}, enemy: {} };
    },
  };
  const bossTimelines = createBossTimelines({ storage, pullDesk: () => desk, backfillDelayMs: -1, log: () => {} });
  const store = createTimerLengths({ storage, pullDesk: () => desk, timelines: bossTimelines, now: () => NOW, log: () => {} });
  await store.add([pull()]);
  await store.learned('3010-15');
  await bossTimelines.idle();
  assert.equal(bossTimelines.revisionOf('p1'), 1);
  assert.equal((await store.learned('3010-15')).entry.lengths[0][1], SPELL);
});
