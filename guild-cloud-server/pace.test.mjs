// The boss's finer health line in the pull report, the pulls pace.mjs picks
// from, and the one-time read of older pulls. Made-up fights, except one.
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
import { analyzePull, PACE_MAX_POINTS, PACE_STEP, readPace } from './pulldesk-analyze.mjs';
import { createPace, MAX_BUNDLE_KEYS, pickPulls } from './pace.mjs';
import { createPullDesk, PREP_VERSION } from './pulldesk.mjs';
import { freePort, stopChild, until } from './test-helpers.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const contract = JSON.parse(fs.readFileSync(path.join(here, '../tools/addon/pace-contract.json'), 'utf8'));
const BOSS = 240001;
const RAIDER = 'Aegisvow';

// ---- Made-up logs ---------------------------------------------------------------

const stamp = (t) => {
  const ms = Math.round(t * 1000);
  const two = (n) => String(n).padStart(2, '0');
  return `12/20/2026 20:${two(Math.floor(ms / 60000))}:${two(Math.floor(ms / 1000) % 60)}.${String(ms % 1000).padStart(3, '0')}`;
};
/** One hit on an enemy, which has `hp` (tenths of a percent of `max`) left after it. */
const hit = (t, hp, { npc = BOSS, copy = 1, max = 1e9, flags = '0xa48' } = {}) => {
  const guid = `Creature-0-1-2913-1-${npc}-00000000${String(copy).padStart(2, '0')}`;
  return [
    t,
    `SPELL_DAMAGE,Player-1-00000001,"${RAIDER}-Area52-US",0x512,0x80000000,${guid},"Enemy, the ${npc}th",${flags},0x80000000,585,"Smite",0x2,${guid},0000000000000000,${Math.round((hp / 1000) * max)},${max},0,0,0,0,0,0,0,0,0,12.50,13.50,2913,1.2,90,1000,1000,-1,2,0,0,0,nil,nil,nil`,
  ];
};
const fight = (hits, { seconds, kill = false, encounterId = 3540, difficultyId = 16, end = true }) =>
  `${[
    `${stamp(0)}  ENCOUNTER_START,${encounterId},"Test Boss",${difficultyId},20,2913`,
    ...hits.sort((a, b) => a[0] - b[0]).map(([t, line]) => `${stamp(t)}  ${line}`),
    ...(end ? [`${stamp(seconds)}  ENCOUNTER_END,${encounterId},"Test Boss",${difficultyId},20,${kill ? 1 : 0},${Math.round(seconds * 1000)}`] : []),
  ].join('\n')}\n`;
/** A boss at `line` (one value every 3 s), hit at exactly those moments. */
const along = (line, more) => line.map((hp, i) => hit(i * PACE_STEP, hp, more));
const steady = (from, to, seconds, more, start = 1) => {
  const hits = [];
  for (let t = start; t < seconds; t += 1) hits.push(hit(t, from + ((to - from) * t) / seconds, more));
  return hits;
};
/** The report's line, the same when only that is read. */
const paceOf = (text) => {
  const { pace } = analyzePull(text);
  assert.deepEqual(readPace(text.split('\n')), pace, 'the quick reader agrees');
  return pace;
};
const numbers = (pace) => pace.hp.split(',').map(Number);

// ---- The line ----------------------------------------------------------------------

test('the line is as the contract gives it', () => {
  assert.equal(PACE_STEP, contract.step);
  assert.equal(PACE_MAX_POINTS, contract.maxPoints);
  const { npc, kill, best } = contract.pace['3540-16'];
  const line = (hp) => hp.split(',').map(Number);
  assert.deepEqual(paceOf(fight(along(line(kill.hp), { npc }), { seconds: kill.seconds, kill: true })), { step: 3, bosses: 1, npc, left: 0, hp: kill.hp });
  assert.deepEqual(paceOf(fight(along(line(best.hp), { npc }), { seconds: best.seconds })), { step: 3, bosses: 1, npc, left: best.left, hp: best.hp });
});

test('between two hits the line runs straight, from full health at the pull', () => {
  // Hit at 2 s (98%), 4 s (94%) and 8.5 s (85%); the pull ends at 12.4 s.
  const pace = paceOf(fight([hit(2, 980), hit(4, 940), hit(8.5, 850)], { seconds: 12.4 }));
  assert.deepEqual(numbers(pace), [1000, 960, 900, 850, 850]);
  assert.equal(pace.left, 850);
  // The same as a kill: down to nothing at the end.
  assert.deepEqual(numbers(paceOf(fight([hit(2, 980), hit(4, 940), hit(8.5, 850)], { seconds: 12.4, kill: true }))), [1000, 960, 900, 741, 87]);
});

test('a full line has one value every 3 s of the length the bundle gives, rounded up or down', () => {
  for (const seconds of [23.6, 24, 24.4]) assert.equal(numbers(paceOf(fight(steady(1000, 500, seconds), { seconds }))).length, 9, String(seconds));
  assert.equal(numbers(paceOf(fight(steady(1000, 500, 1500), { seconds: 1500 }))).length, PACE_MAX_POINTS, 'no more than 20 minutes');
});

// The addon (Pace.lua) takes a line that ends more than 6 s before the pull did
// for one that was cut, and draws no bar from there on.
const ADDON_SLACK = 6;
/** Seconds from the line's last value to the end of the pull, as the bundle gives it. */
const shortBy = (pace, seconds) => Math.round(seconds) - (numbers(pace).length - 1) * PACE_STEP;

test("a kill's line reaches its end, whatever its length; a cut one stops well before", () => {
  for (let tenths = 110; tenths < 210; tenths += 1) {
    const seconds = tenths / 10;
    const late = shortBy(paceOf(fight(steady(1000, 0, seconds), { seconds, kill: true })), seconds);
    assert.ok(late >= 0 && late < PACE_STEP, `${seconds} s: ${late}`);
  }
  // The boss died a while before the encounter ended: still the whole line.
  assert.ok(shortBy(paceOf(fight(steady(1000, 0, 60), { seconds: 90, kill: true })), 90) < PACE_STEP);
  const reborn = paceOf(fight([...steady(1000, 10, 60), ...steady(1000, 0, 120, {}, 70)], { seconds: 120, kill: true }));
  assert.ok(shortBy(reborn, 120) > ADDON_SLACK);
  assert.ok(shortBy(paceOf(fight(steady(1000, 500, 60), { seconds: 90, kill: true })), 90) > ADDON_SLACK, 'a hole at the end');
  for (const { kill } of Object.values(contract.pace)) if (kill) assert.ok(kill.seconds - (line(kill.hp).length - 1) * contract.step <= ADDON_SLACK);
});

test('two bosses: no line, also when the second one comes later', () => {
  const both = (max, start, copy = 1) => [...steady(1000, 400, 60), ...steady(1000, 400, 60, { npc: 240009, max, copy }, start)];
  assert.deepEqual(paceOf(fight(both(1e9, 1), { seconds: 60 })), { step: 3, bosses: 2 });
  assert.deepEqual(paceOf(fight(both(3e8, 40), { seconds: 60 })), { step: 3, bosses: 2 });
  assert.equal(paceOf(fight(both(2.9e8, 40), { seconds: 60 })).bosses, 1, 'under 30% of its health is an add');
  // Two of the same kind, like the bosses of a council sharing an id.
  const council = (size) => Array.from({ length: size }, (_, i) => steady(1000, 400, 60, { copy: i + 1 })).flat();
  for (const size of [2, 4]) assert.deepEqual(paceOf(fight(council(size), { seconds: 60 })), { step: 3, bosses: size });
});

test('adds with more health than the boss are never taken for it', () => {
  const big = (copies) => Array.from({ length: copies }, (_, i) => steady(1000, 10, 60, { npc: 240009, max: 2e9, copy: i + 1 }, 20 + i)).flat();
  assert.deepEqual(paceOf(fight([...steady(1000, 400, 60), ...big(1)], { seconds: 60 })), { step: 3, bosses: 2 });
  const many = paceOf(fight([...steady(1000, 400, 60), ...big(4)], { seconds: 60 }));
  assert.equal(many.npc, BOSS, 'more than three of a kind are adds');
  assert.equal(many.left, 410);
  // The old line follows the enemy with the most health.
  assert.ok(analyzePull(fight([...steady(1000, 400, 60), ...big(1)], { seconds: 60 })).bossPercent < 5);
});

test('a heal that is no second health bar leaves the line whole', () => {
  // A missed interrupt at 1:00: up by `points`, then on as before.
  const healing = (points, kill) => {
    const hits = [];
    for (let t = 1; t < 300; t += 1) hits.push(hit(t, 1000 - (t * 1000) / 300 - (t > 60 ? 0 : points * 10)));
    return paceOf(fight(hits, { seconds: 300, kill }));
  };
  for (const points of [2, 5, 15]) {
    const pace = healing(points, true);
    assert.equal(pace.healed, undefined, `${points} points`);
    assert.equal(shortBy(pace, 300), 0, `${points} points`);
    assert.ok(numbers(pace)[21] > numbers(pace)[20], 'the line shows it');
  }
  // The line says what was left, not the app.
  assert.deepEqual([healing(15, false).healed, healing(15, false).left], [undefined, 3]);
  assert.equal(healing(25, true).healed, true);
});

test('a second health bar: the line ends where the boss was last 10 points above its lowest', () => {
  // Down to 13% at 29 s, and 25% at 25 s. Then back, at once or over some seconds.
  for (const back of [[], [hit(30, 250)], [hit(30, 200), hit(30.5, 300)]]) {
    const pace = paceOf(fight([...steady(1000, 100, 30), ...back, ...steady(1000, 700, 60, {}, 31)], { seconds: 60 }));
    assert.equal(pace.healed, true);
    assert.deepEqual(numbers(pace), [1000, 910, 820, 730, 640, 550, 460, 370, 280]);
    assert.equal(pace.left, 705, 'what was left is from the end of the pull');
  }
  // Even if all of it took a moment, the addon can tell that the line was cut.
  const burst = [...steady(1000, 400, 50), hit(55, 150), hit(56, 30), hit(57, 300)];
  assert.ok(shortBy(paceOf(fight(burst, { seconds: 60, kill: true })), 60) > ADDON_SLACK);
});

test('no line: the boss came later, nothing was hit, or the log has no end', () => {
  const none = { step: 3, bosses: 0 };
  assert.deepEqual(paceOf(fight(steady(1000, 400, 60, {}, 11), { seconds: 60 })), none);
  assert.deepEqual(paceOf(fight([hit(2, 500, { npc: 240009, max: 1e6 }), ...steady(1000, 400, 60, {}, 11)], { seconds: 60 })), none, 'a small one first');
  assert.deepEqual(paceOf(fight([], { seconds: 60 })), none);
  assert.deepEqual(paceOf(fight(steady(1000, 400, 60), { seconds: 60, end: false })), none);
});

test('friends and what raiders control are no bosses', () => {
  const friend = (flags) => steady(1000, 400, 60, { npc: 240009, max: 5e9, flags });
  for (const flags of ['0xa18', '0x2114', '0x2148']) assert.equal(paceOf(fight([...steady(1000, 400, 60), ...friend(flags)], { seconds: 60 })).npc, BOSS, flags);
});

test('a hole in the log: the line ends before it, unless nothing was lost in it', () => {
  const hole = (to) => [...steady(1000, 800, 30), ...[50, 51, 52, 53].map((t) => hit(t, to))];
  assert.equal(numbers(paceOf(fight(hole(400), { seconds: 54 }))).length, 10);
  assert.equal(numbers(paceOf(fight(hole(790), { seconds: 54 }))).length, 19, 'nobody could hit it for a while');
  const unseenKill = paceOf(fight(steady(1000, 500, 30), { seconds: 90, kill: true }));
  assert.equal(numbers(unseenKill).length, 10, 'half of it is not made up');
});

test('a real log: the boss of two health bars, read both ways', () => {
  const text = fs.readFileSync(path.join(here, '../tests/logs/retail/beloren_boss_hp.txt'), 'utf8');
  const pace = paceOf(text);
  assert.deepEqual([pace.bosses, pace.npc, pace.left, pace.healed], [1, 240387, 818, true]);
  assert.equal(pace.hp.slice(0, 31), '1000,980,939,892,843,795,753,71');
  assert.equal(numbers(pace).at(-1), 117);
});

// ---- The picks -----------------------------------------------------------------------

const DAY = 86400;
let made = 0;
/** One pull as the pull desk's pullsFor() gives it. */
const pull = (more = {}) => {
  made += 1;
  const startedAt = (1798600000 + made * 600) * 1000;
  return {
    id: `p${made}`,
    encounterId: 3540,
    difficultyId: 16,
    startedAt,
    createdAt: startedAt + 305000,
    result: 'wipe',
    duration: 300,
    bossPercent: null,
    reset: false,
    ...more,
    pace: more.pace === undefined ? { bosses: 1, npc: BOSS, left: 500 } : more.pace,
  };
};
const left = (n, more = {}) => ({ pace: { bosses: 1, npc: BOSS, left: n, ...more } });
const kill = (more = {}) => pull({ result: 'kill', ...left(0), ...more });
const ids = (pulls) => pickPulls(pulls).map((p) => [p.key, p.kill?.id ?? null, p.best?.id ?? null]);

test('the last kill is the newest; the best pull has the least left, then the longest', () => {
  const old = kill();
  const a = pull(left(124, {}));
  const b = pull({ ...left(124), duration: 320 });
  const c = pull({ ...left(125), duration: 900 });
  const last = kill();
  assert.deepEqual(ids([c, last, a, old, b]), [['3540-16', last.id, b.id]]);
  assert.equal(pickPulls([a, b, c])[0].left, 124);
  assert.deepEqual(ids([a, b, c]), [['3540-16', null, b.id]], 'before the first kill');
  // The same on every server and after every restart.
  const twin = pull({ ...left(124), duration: 320 });
  assert.deepEqual(ids([twin, b]), ids([b, twin]));
});

test('a PC clock that is days ahead does not make its kill the last one', async () => {
  const ahead = kill();
  ahead.startedAt += 3 * DAY * 1000;
  const last = kill();
  assert.deepEqual(ids([ahead, last]), [['3540-16', last.id, null]]);
  const dated = async (...pulls) => {
    const desk = { pullsFor: () => pulls, paceLine: async () => '1000,0' };
    return (await createPace({ pullDesk: () => desk }).bundlePart())['3540-16'].kill.at;
  };
  assert.equal(await dated(ahead, last), last.startedAt / 1000, 'a right clock says when it started');
  assert.equal(await dated(ahead), ahead.createdAt / 1000, 'a wrong one gets the right day');
});

test('each difficulty has its own; resets, other difficulties and pulls without a line are out', () => {
  const heroic = kill({ difficultyId: 15 });
  const reset = pull({ ...left(1), reset: true });
  const lfr = kill({ difficultyId: 17 });
  const bare = kill({ pace: null });
  const mythic = pull();
  assert.deepEqual(ids([heroic, reset, lfr, bare, mythic]), [['3540-15', heroic.id, null], ['3540-16', null, mythic.id]]);
});

test('a fight with two bosses has no entry, whatever a short wipe saw', () => {
  const two = { pace: { bosses: 2 } };
  assert.deepEqual(ids([pull(), kill(two), pull()]), []);
  assert.deepEqual(ids([pull(left(700)), pull({ ...two, duration: 320 }), pull(left(600))]), [], 'before the first kill too');
  // The last kill saw the whole fight: one wipe with a second big enemy changes nothing.
  const one = kill();
  const wipe = pull();
  assert.deepEqual(ids([pull(two), one, wipe]), [['3540-16', one.id, wipe.id]]);
  // No kill has a line: a wipe from before the boss came doesn't stand in.
  assert.deepEqual(ids([pull(), kill({ pace: { bosses: 0 } })]), []);
  // Another enemy's line is not compared with.
  assert.deepEqual(ids([one, pull({ pace: { bosses: 1, npc: 240009, left: 10 } })]), [['3540-16', one.id, null]]);
});

test('one odd pull neither takes the bar away nor is compared with', () => {
  const two = { pace: { bosses: 2 } };
  const onlyAnAdd = (n) => ({ pace: { bosses: 1, npc: 240009, left: n } });
  const good = pull({ ...left(200), duration: 400 });
  // A wipe in the first wave saw too few of the big adds to know them for adds.
  assert.deepEqual(ids([good, pull({ ...two, duration: 70 })]), [['3540-16', null, good.id]]);
  // Someone pulled by accident, and only an add was hit.
  const accident = pull({ ...onlyAnAdd(30), duration: 14 });
  assert.deepEqual(ids([good, accident]), [['3540-16', null, good.id]]);
  assert.equal(pickPulls([good, accident])[0].npc, BOSS);
  // Here the boss can't be hit at first: the short wipe saw only its guard.
  assert.deepEqual(ids([pull({ pace: { bosses: 0 }, duration: 400 }), accident]), []);
  // The longest wipe has no boss in its log (hit late, or no end): the next one decides.
  const blind = pull({ pace: { bosses: 0 }, duration: 420 });
  assert.deepEqual(ids([good, blind]), [['3540-16', null, good.id]]);
  // The longest of many missed the second boss: still a fight with two.
  const pair = [1, 2, 3].map(() => pull({ ...two, duration: 300 }));
  assert.deepEqual(ids([...pair, pull({ ...left(300), duration: 340 })]), []);
  // Many short wipes that took big adds for bosses don't outvote it.
  const short = [1, 2, 3].map(() => pull({ ...two, duration: 70 }));
  assert.deepEqual(ids([...short, good]), [['3540-16', null, good.id]]);
  // With more gear a kill is too fast for the fourth big add: the kill before it stays.
  const slow = kill({ duration: 310 });
  assert.deepEqual(ids([slow, kill({ ...two, duration: 180 })]), [['3540-16', slow.id, null]]);
  assert.deepEqual(ids([slow, kill({ ...onlyAnAdd(0), duration: 180 })]), [['3540-16', slow.id, null]]);
  // A kill where the boss was hit late says nothing, however long it was.
  assert.deepEqual(ids([slow, kill({ pace: { bosses: 0 }, duration: 500 })]), [['3540-16', slow.id, null]]);
});

test('with two health bars the app says how far a pull got', () => {
  const first = pull({ ...left(300), bossPercent: 65 });
  const second = pull({ ...left(800, { healed: true }), bossPercent: 40 });
  assert.deepEqual(ids([first, second]), [['3540-16', null, second.id]]);
  assert.equal(pickPulls([first, second])[0].left, 400);
  // An add that healed is not a second bar of the boss.
  const add = pull({ ...left(900, { healed: true, npc: 999 }), bossPercent: 90, duration: 20 });
  const far = pull({ ...left(100), bossPercent: 50 });
  assert.deepEqual(ids([add, pull({ ...left(300), bossPercent: 5 }), far]), [['3540-16', null, far.id]]);
  // With one, the line itself does: the app may have followed an add.
  const real = pull({ ...left(200), bossPercent: 20 });
  assert.deepEqual(ids([pull({ ...left(600), bossPercent: 1 }), real]), [['3540-16', null, real.id]]);
});

test('at most 40 entries, the bosses we pulled last, in a fixed order', () => {
  const many = Array.from({ length: MAX_BUNDLE_KEYS + 5 }, (_, i) => kill({ encounterId: 4000 - i }));
  const keys = pickPulls(many).map((p) => p.key);
  assert.equal(keys.length, MAX_BUNDLE_KEYS);
  assert.ok(!keys.includes('4000-16') && keys.includes(`${4000 - MAX_BUNDLE_KEYS - 4}-16`));
  assert.deepEqual(keys, [...keys].sort());
});

// ---- The real pull desk ----------------------------------------------------------------

const quiet = () => {};
const METERS = (rules) => `ROOMFORTY_METERS ${JSON.stringify({ v: 4, rules, source: 'app', bucketSeconds: 5, duration: 24, damage: [], healing: [], taken: [], mitigation: [] })}\n`;
const setup = async ({ storage = null, runsOf, wcl = { configured: false }, log = quiet } = {}) => {
  const dir = storage ?? (await fsp.mkdtemp(path.join(os.tmpdir(), 'pd-pace-')));
  let pace = null;
  const told = [];
  const desk = createPullDesk({
    storage: dir,
    readBody: async (req) => req.body || {},
    json: (res, status, body) => Object.assign(res, { status, body }),
    fail: (res, status, error) => Object.assign(res, { status, body: { error } }),
    memberRoleNames: async () => ['officer'],
    journal: { configured: false, talents: async () => null, spells: async () => ({ spells: {} }) },
    botToken: '',
    env: { GUILD_CLOUD_PULLDESK_LOG_DAYS: '36500' },
    wcl,
    runsOf,
    onPace: () => pace?.changed(),
  });
  pace = createPace({ pullDesk: () => desk, onChange: () => told.push(1), pauseMs: 0, waitMs: 5, log });
  await desk.ready();
  await pace.changed();
  const call = async (method, rest, body, query = '') => {
    const req = body instanceof Buffer ? Object.assign(Readable.from([body]), { method }) : { method, body };
    Object.assign(req, { cloudUserId: '1', cloudUserName: 'Uploader' });
    const res = { writeHead(s) { this.status = s; }, end(d) { this.raw = d; } };
    await desk.handle(req, res, rest, new URL(`http://x/${query}`));
    return res;
  };
  /** One pull sent by a raider's app. Returns its id. */
  const send = async (at, hits, { seconds, kill: won = false, encounterId = 3540, difficultyId = 16 }) => {
    const claim = await call('POST', ['backfill'], { encounterId, encounterName: 'Test Boss', difficultyId, startedAt: at * 1000, duration: seconds, result: won });
    const put = await call('PUT', ['pulls', claim.body.pullId, 'log'], zlib.gzipSync(fight(hits, { seconds, kill: won, encounterId, difficultyId }) + METERS(1)));
    assert.equal(put.body?.status, 'ready', JSON.stringify(put.body));
    return claim.body.pullId;
  };
  const close = async (keep = false) => {
    pace.close();
    await pace.changed();
    await desk.idle();
    await desk.close();
    await desk.flush();
    if (!keep) await fsp.rm(dir, { recursive: true, force: true });
  };
  return { dir, desk, pace, told, call, send, close };
};
const line = (hp) => hp.split(',').map(Number);
const reportOf = (dir, id) => JSON.parse(fs.readFileSync(path.join(dir, 'pulldesk', 'reports', `${id}.json`), 'utf8'));
const indexFile = (dir) => path.join(dir, 'pulldesk', 'index.json');
const indexOf = (dir) => JSON.parse(fs.readFileSync(indexFile(dir), 'utf8'));
/** Sends the contract's three pulls. */
const sendContract = async (s) => {
  const [one, two] = [contract.pace['3540-16'], contract.pace['3541-15']];
  return [
    await s.send(one.kill.at, along(line(one.kill.hp), { npc: one.npc }), { seconds: one.kill.seconds, kill: true }),
    await s.send(one.best.at, along(line(one.best.hp), { npc: one.npc }), { seconds: one.best.seconds }),
    await s.send(two.best.at, along(line(two.best.hp), { npc: two.npc }), { seconds: two.best.seconds, encounterId: 3541, difficultyId: 15 }),
  ];
};
/** What 1.9.202 leaves of a pull it analyzed: a report without the line, and its own version. */
const asOldServer = (dir, which = () => true) => {
  const index = indexOf(dir);
  for (const p of index.pulls.filter(which)) {
    p.prepVersion = 3;
    const { pace, ...report } = reportOf(dir, p.id);
    void pace;
    fs.writeFileSync(path.join(dir, 'pulldesk', 'reports', `${p.id}.json`), JSON.stringify({ ...report, kept: p.id }));
  }
  fs.writeFileSync(indexFile(dir), JSON.stringify(index));
};

test('from the logs to the addon: the same as the contract, flex Mythic with Mythic, no raider names', async () => {
  const s = await setup();
  try {
    await sendContract(s);
    assert.deepEqual(await s.pace.bundlePart(), contract.pace);
    await s.send(contract.pace['3540-16'].kill.at + 7200, along([1000, 500, 200, 0]), { seconds: 9.4, kill: true });
    assert.deepEqual(await s.pace.bundlePart(), contract.pace, 'a reset is no kill');
    const flex = { at: contract.pace['3540-16'].kill.at + 7300, seconds: 12, hp: '1000,700,500,200,0' };
    await s.send(flex.at, along(line(flex.hp)), { seconds: 12, kill: true, difficultyId: 233 });
    const part = await s.pace.bundlePart();
    assert.deepEqual(part['3540-16'].kill, flex);
    assert.ok(!JSON.stringify(part).includes(RAIDER));
    assert.ok(!JSON.stringify(indexOf(s.dir).pulls.map((p) => p.pace)).includes(RAIDER));
  } finally {
    await s.close();
  }
});

test('the addon is told of a new kill and a better pull, not of every pull', async () => {
  const s = await setup();
  try {
    const wipe = (at, end) => s.send(at, steady(1000, end, 30), { seconds: 30 });
    const now = 1798600000;
    await wipe(now, 500);
    await s.pace.changed();
    assert.equal(s.told.length, 1);
    const before = JSON.stringify(await s.pace.bundlePart());
    for (const [i, end] of [700, 510, 900].entries()) await wipe(now + 600 * (i + 1), end);
    const again = (await s.desk.pullsFor()).at(-1).id;
    await s.call('POST', ['pulls', again, 'reanalyze'], {});
    await s.pace.changed();
    assert.equal(s.told.length, 1);
    assert.equal(JSON.stringify(await s.pace.bundlePart()), before, 'so the bundle keeps its hash');
    await wipe(now + 3000, 300);
    await s.pace.changed();
    assert.equal(s.told.length, 2);
    await s.send(now + 3600, steady(1000, 0, 30), { seconds: 30, kill: true });
    await s.pace.changed();
    assert.equal(s.told.length, 3);
  } finally {
    await s.close();
  }
});

test('pickup groups and imports are never compared with, and a pull that turns out ours is', async (t) => {
  const runs = new Map();
  let meanwhile = null;
  const s = await setup({
    runsOf: async (pulls) => {
      meanwhile = await s?.pace.bundlePart();
      return new Map(pulls.map((p) => [p.id, runs.get(p.startedAt) ?? 'guild']));
    },
  });
  try {
    const now = Math.floor(Date.now() / 1000) - 7200;
    await s.send(now, steady(1000, 500, 30), { seconds: 30 });
    await s.pace.changed();
    const ours = await s.pace.bundlePart();
    runs.set((now + 600) * 1000, 'personal');
    await s.send(now + 600, steady(1000, 100, 30), { seconds: 30, kill: true });
    await s.pace.changed();
    assert.deepEqual(await s.pace.bundlePart(), ours);
    assert.deepEqual(meanwhile, ours, 'not while the server works out whose run it is either');
    assert.equal(s.told.length, 1);
    // Its raiders got their roster cards, and someone opens the Dashboard a minute later.
    runs.clear();
    const clock = Date.now;
    t.mock.method(Date, 'now', () => clock() + 61000);
    await s.call('GET', ['pulls'], undefined, '?days=7');
    await until(() => s.told.length === 2, 'the addon to be told');
    assert.equal((await s.pace.bundlePart())['3540-16'].kill.at, now + 600);
  } finally {
    await s.close();
  }
  // An import has a report without a line, and no log to read one from.
  const before = await setup();
  const [id] = await sendContract(before);
  await before.close(true);
  const index = indexOf(before.dir);
  Object.assign(index.pulls.find((p) => p.id === id), { source: 'wcl', prepVersion: 3 });
  fs.writeFileSync(indexFile(before.dir), JSON.stringify(index));
  const after = await setup({ storage: before.dir });
  try {
    assert.equal(after.desk.withoutPace().length, 0);
    assert.deepEqual(Object.keys((await after.pace.bundlePart())['3540-16']), ['npc', 'best']);
  } finally {
    await after.close();
  }
});

test('an import that makes a hidden pull ours tells the addon', async () => {
  const now = Math.floor(Date.now() / 1000) - 7200;
  const report = {
    code: 'aBcD1234EfGh5678',
    startTime: now * 1000,
    title: 'Night',
    fights: [{ id: 1, encounterID: 3540, name: 'Test Boss', difficulty: 4, startTime: 0, endTime: 30000, kill: false, fightPercentage: 50, friendlyPlayers: [1] }],
    masterData: { actors: [{ id: 1, name: 'Someone' }], abilities: [] },
  };
  const s = await setup({
    wcl: { configured: true, query: async () => ({ reportData: { report } }) },
    runsOf: async (pulls) => new Map(pulls.map((p) => [p.id, 'personal'])),
  });
  try {
    await s.send(now, steady(1000, 500, 30), { seconds: 30, difficultyId: 15 });
    await s.pace.changed();
    assert.deepEqual(await s.pace.bundlePart(), {});
    const done = await s.call('POST', ['import'], { reports: [report.code] });
    assert.equal(done.body.results[0].skipped, 1, JSON.stringify(done.body));
    await until(() => s.told.length === 1, 'the addon to be told');
    assert.equal((await s.pace.bundlePart())['3540-15'].best.at, now);
  } finally {
    await s.close();
  }
});

// ---- Older pulls -------------------------------------------------------------------------

test('older pulls get their line from the log once, and nothing else of their report changes', async () => {
  const first = await setup();
  const sent = await sendContract(first);
  await first.close(true);
  asOldServer(first.dir);
  const s = await setup({ storage: first.dir });
  try {
    await s.desk.idle();
    assert.deepEqual(await s.pace.bundlePart(), {}, 'nothing to compare with yet, and no error');
    const before = sent.map((id) => reportOf(s.dir, id));
    await s.pace.catchUp();
    assert.deepEqual(await s.pace.bundlePart(), contract.pace);
    assert.equal(s.told.length > 0, true, 'the addon is told');
    before.forEach((report, i) => {
      const { pace, ...rest } = reportOf(s.dir, sent[i]);
      assert.equal(pace.bosses, 1);
      assert.deepEqual(rest, report);
    });
    assert.deepEqual(indexOf(s.dir).pulls.map((p) => p.prepVersion), [PREP_VERSION, PREP_VERSION, PREP_VERSION], 'saved');
  } finally {
    await s.close(true);
  }
  const lines = [];
  const again = await setup({ storage: first.dir, log: (l) => lines.push(l) });
  try {
    await again.pace.catchUp();
    assert.deepEqual(lines, [], 'the next start reads nothing again');
  } finally {
    await again.close();
  }
});

test('a pull that is coming in goes first', async () => {
  const first = await setup();
  await sendContract(first);
  await first.close(true);
  asOldServer(first.dir);
  const s = await setup({ storage: first.dir });
  try {
    // Tonight's pull ended: its log is on the way.
    const claim = await s.call('POST', ['claim'], { encounterId: 3540, encounterName: 'Test Boss', difficultyId: 16, duration: 24, result: false });
    const { busy, addPace } = s.desk;
    let looks = 0;
    let reads = 0;
    Object.assign(s.desk, {
      busy: () => {
        looks += 1;
        return busy();
      },
      addPace: (id) => {
        reads += 1;
        return addPace(id);
      },
    });
    const run = s.pace.catchUp();
    await until(() => looks > 3 || reads, 'a few looks at the server');
    assert.equal(reads, 0, 'it waits');
    await until(async () => (await s.call('POST', ['claim'], { encounterId: 3540, difficultyId: 16, duration: 24, result: false })).body.upload, 'the claim window to close');
    const put = await s.call('PUT', ['pulls', claim.body.pullId, 'log'], zlib.gzipSync(fight(steady(1000, 50, 24), { seconds: 24 })));
    assert.equal(put.body.status, 'ready');
    await run;
    assert.equal(s.desk.withoutPace().length, 0, 'then it goes on');
    assert.equal((await s.pace.bundlePart())['3540-16'].best.left, 90);
  } finally {
    await s.close();
  }
});

test('a newer log that arrives while its pull is being read is taken, and has the last word', async (t) => {
  const first = await setup();
  const [id] = await sendContract(first);
  await first.close(true);
  asOldServer(first.dir);
  const s = await setup({ storage: first.dir });
  try {
    // The first write of the report takes longer than the whole analysis.
    const { rename } = fsp;
    let writing = false;
    t.mock.method(fsp, 'rename', async (from, to) => {
      if (!writing && to.endsWith(`${id}.json`)) {
        writing = true;
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
      return rename(from, to);
    });
    const reading = s.desk.addPace(id);
    await until(() => writing, 'the report to be written');
    const put = await s.call('PUT', ['pulls', id, 'log'], zlib.gzipSync(fight(steady(1000, 0, 24), { seconds: 24, kill: true }) + METERS(2)), '?rules=2');
    await reading;
    assert.equal(put.body.status, 'ready');
    const report = reportOf(s.dir, id);
    assert.equal(report.kept, undefined);
    assert.equal(report.pace.hp, '1000,875,750,625,500,375,250,125,0');
    assert.equal((await s.pace.bundlePart())['3540-16'].kill.hp, report.pace.hp);
    assert.equal(indexOf(s.dir).pulls.find((p) => p.id === id).metersRules, 2);
  } finally {
    await s.close();
  }
});

test('a pull being analyzed gets its line from that, never from its older log', async () => {
  const first = await setup();
  const [id] = await sendContract(first);
  await first.close(true);
  asOldServer(first.dir);
  // The newer log's report is written, and the server still works out whose run it is.
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  let working = false;
  const s = await setup({
    storage: first.dir,
    runsOf: async (pulls) => {
      working = true;
      await gate;
      return new Map(pulls.map((p) => [p.id, 'guild']));
    },
  });
  try {
    const sending = s.call('PUT', ['pulls', id, 'log'], zlib.gzipSync(fight(steady(1000, 0, 24), { seconds: 24, kill: true }) + METERS(2)), '?rules=2');
    await until(() => working, 'the analysis');
    await s.desk.addPace(id);
    release();
    assert.equal((await sending).body.status, 'ready');
    assert.equal(reportOf(s.dir, id).pace.hp, '1000,875,750,625,500,375,250,125,0');
  } finally {
    release();
    await s.close();
  }
});

test('reading an older pull does not stop our own sims, but what waits behind it does', async () => {
  const first = await setup();
  const [id] = await sendContract(first);
  await first.close(true);
  asOldServer(first.dir);
  const s = await setup({ storage: first.dir });
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  try {
    const reading = s.desk.addPace(id);
    assert.equal(s.desk.busy(), null);
    const log = fs.readFileSync(path.join(first.dir, 'pulldesk', 'logs', `${id}.log.gz`));
    const timeline = s.desk.buildTimeline(() => gate.then(() => log), { encounterId: 3540 });
    assert.equal(s.desk.busy(), 'A pull is being analyzed');
    await reading;
    assert.equal(s.desk.busy(), 'A pull is being analyzed', 'its turn came');
    release();
    await timeline;
    assert.equal(s.desk.busy(), null);
  } finally {
    release();
    await s.close();
  }
});

test('of each boss the last kill and the best wipe are read first, and the addon is told right after', async () => {
  const read = [];
  const is = (id, encounterId, result, more) => pull({ id, encounterId, result, pace: null, ...more });
  const todo = [
    is('A, 30%', 3540, 'wipe', { bossPercent: 30 }),
    is('A, older kill', 3540, 'kill', { startedAt: 1000 }),
    is('B, 60%', 3541, 'wipe', { bossPercent: 60 }),
    is('A, 5%', 3540, 'wipe', { bossPercent: 5 }),
    is('A, last kill', 3540, 'kill', { startedAt: 2000 }),
    is('A, 5%, longer', 3540, 'wipe', { bossPercent: 5, duration: 400 }),
    is('B, 20%', 3541, 'wipe', { bossPercent: 20 }),
  ];
  const desk = {
    busy: () => null,
    withoutPace: () => todo,
    addPace: async (id) => {
      read.push(id);
      Object.assign(todo.find((p) => p.id === id), left(300));
    },
    pullsFor: () => todo,
    paceLine: async () => '1000,500,0',
  };
  const pace = createPace({ pullDesk: () => desk, onChange: () => read.push('told'), pauseMs: 0, log: quiet });
  await pace.changed();
  await pace.catchUp();
  const first = read.slice(0, 3);
  assert.deepEqual(first, ['A, last kill', 'A, 5%, longer', 'B, 20%']);
  assert.ok(read.indexOf('told') < 5, read.join(' | '));
  assert.deepEqual(read.filter((id) => id !== 'told').slice(3), ['A, older kill', 'A, 5%', 'B, 60%', 'A, 30%']);
});

test('a restart goes on where it stopped; a log that cannot be read stops nothing', async () => {
  const first = await setup();
  const sent = [];
  for (let i = 0; i < 25; i += 1) sent.push(await first.send(1798600000 + i * 600, steady(1000, 900 - i, 12), { seconds: 12 }));
  await first.close(true);
  asOldServer(first.dir);
  fs.writeFileSync(path.join(first.dir, 'pulldesk', 'logs', `${sent[0]}.log.gz`), 'damaged');
  const s = await setup({ storage: first.dir });
  const { addPace } = s.desk;
  let read = 0;
  s.desk.addPace = async (id) => {
    await addPace(id);
    read += 1;
    if (read === 22) s.pace.close();
  };
  await s.pace.catchUp();
  await s.close(true);
  assert.equal(read, 22);
  const t = await setup({ storage: first.dir });
  try {
    assert.equal(t.desk.withoutPace().length, 5, 'the first 20 are saved');
    // The best pulls were read first.
    assert.equal((await t.pace.bundlePart())['3540-16'].best.at, 1798600000 + 24 * 600);
    await t.pace.catchUp();
    assert.equal(t.desk.withoutPace().length, 0, 'the damaged one is not tried again and again');
    assert.equal(indexOf(t.dir).pulls.filter((p) => p.prepVersion === PREP_VERSION).length, 24);
  } finally {
    await t.close();
  }
});

test('back to 1.9.202 and forward again: a report it made anew is not used until it is read', async () => {
  const first = await setup();
  const sent = await sendContract(first);
  await first.close(true);
  // The older server checked the kill against a new plan. Its index keeps what it doesn't know.
  asOldServer(first.dir, (p) => p.id === sent[0]);
  assert.ok(indexOf(first.dir).pulls.every((p) => p.pace), 'the stale note is still there');
  const s = await setup({ storage: first.dir });
  try {
    assert.deepEqual(Object.keys((await s.pace.bundlePart())['3540-16']), ['npc', 'best']);
    await s.pace.catchUp();
    assert.deepEqual(await s.pace.bundlePart(), contract.pace);
    // A report that lost its line some other way: the next best stands in.
    fs.writeFileSync(path.join(s.dir, 'pulldesk', 'reports', `${sent[0]}.json`), '{"v":2}');
  } finally {
    await s.close(true);
  }
  const t = await setup({ storage: first.dir });
  try {
    assert.deepEqual(Object.keys((await t.pace.bundlePart())['3540-16']), ['npc', 'best']);
  } finally {
    await t.close();
  }
});

// ---- The real server -----------------------------------------------------------------------

/** server.mjs on `storage`. `ask` sends a request as the owner. */
const startServer = async (storage, env = {}) => {
  const harness = path.join(here, '../tools/harness');
  const discord = path.join(storage, 'discord.json');
  const owner = '100000000000000001';
  fs.writeFileSync(discord, JSON.stringify({ roles: [], members: { [owner]: [] } }));
  const secret = 'pace-test-secret-value-long-enough-0123';
  const port = await freePort();
  const child = spawn(process.execPath, ['--import', path.join(harness, 'aws-stub.mjs'), '--import', path.join(harness, 'discord-stub.mjs'), path.join(here, 'server.mjs')], {
    env: {
      PATH: process.env.PATH,
      RF_HARNESS_AWS_STUB: '1',
      RF_HARNESS_DISCORD_FIXTURE: discord,
      GUILD_CLOUD_DISCORD_BOT_TOKEN: 'stub',
      GUILD_CLOUD_DISCORD_GUILD_ID: '1234',
      GUILD_CLOUD_HOST: '127.0.0.1',
      GUILD_CLOUD_PORT: String(port),
      GUILD_CLOUD_STORAGE_PATH: storage,
      GUILD_CLOUD_SECRET: secret,
      GUILD_CLOUD_ADMIN_SECRET: 'pace-test-admin-secret',
      GUILD_CLOUD_GUILD: 'Room Forty',
      GUILD_CLOUD_OWNER_IDS: owner,
      ...env,
    },
    stdio: 'ignore',
  });
  const now = Math.floor(Date.now() / 1000);
  const body = Buffer.from(JSON.stringify({ action: 'session', guild: 'Room Forty', discordId: owner, userName: 'Officer', iat: now, exp: now + 3600 })).toString('base64url');
  const headers = { Authorization: `Bearer ${body}.${crypto.createHmac('sha256', secret).update(body).digest('base64url')}` };
  const ask = (rest, options = {}) => fetch(`http://127.0.0.1:${port}/api/guild/Room%20Forty/${rest}`, { ...options, headers });
  const stop = async () => {
    await stopChild(child);
    await fsp.rm(storage, { recursive: true, force: true });
  };
  return { ask, stop };
};

test('the real server reads older pulls into the bundle before the clean-up deletes their logs', { timeout: 60000 }, async () => {
  const first = await setup();
  const sent = await sendContract(first);
  await first.close(true);
  asOldServer(first.dir);
  // A month ago, so the first clean-up is the last chance to read them.
  const ago = 31 * DAY;
  const index = indexOf(first.dir);
  for (const p of index.pulls) {
    p.startedAt -= ago * 1000;
    p.createdAt -= ago * 1000;
    p.logAt = p.createdAt;
  }
  fs.writeFileSync(indexFile(first.dir), JSON.stringify(index));
  const expected = structuredClone(contract.pace);
  for (const pulls of Object.values(expected)) for (const p of [pulls.kill, pulls.best]) if (p) p.at -= ago;
  const server = await startServer(first.dir, { GUILD_CLOUD_CLEANUP_DELAY_MS: '200' });
  try {
    const logs = sent.map((id) => path.join(first.dir, 'pulldesk', 'logs', `${id}.log.gz`));
    await until(() => !logs.some((file) => fs.existsSync(file)), 'the clean-up', 40000);
    const bundle = await (await server.ask('addon/bundle')).json();
    assert.deepEqual(bundle.pace, expected);
  } finally {
    await server.stop();
  }
});

test('the first pull after a restart already tells the addon', { timeout: 60000 }, async () => {
  const server = await startServer(await fsp.mkdtemp(path.join(os.tmpdir(), 'pd-pace-')));
  try {
    const events = await until(() => server.ask('events'), 'the server to be up', 20000);
    let heard = '';
    (async () => {
      for await (const chunk of events.body) heard += Buffer.from(chunk).toString();
    })().catch(() => {});
    const sent = { encounterId: 3540, encounterName: 'Test Boss', difficultyId: 16, startedAt: Date.now() - 600000, duration: 30, result: true };
    const claim = await (await server.ask('pulldesk/backfill', { method: 'POST', body: JSON.stringify(sent) })).json();
    const log = zlib.gzipSync(fight(steady(1000, 0, 30), { seconds: 30, kill: true }));
    const put = await server.ask(`pulldesk/pulls/${claim.pullId}/log`, { method: 'PUT', body: log });
    assert.equal((await put.json()).status, 'ready');
    await until(() => /event: addonBundle\ndata: .*"pace"/.test(heard), 'the hint');
  } finally {
    await server.stop();
  }
});
