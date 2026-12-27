import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { createCollab } from './collab.mjs';
import { createMembers } from './members.mjs';
import { createPullDesk } from './pulldesk.mjs';
import { registerRosterTypes, ROSTER_TYPE, ROSTER_ID, SETUP_TYPE } from './roster.mjs';
import {
  registerCalendarTypes,
  CALENDAR_TYPE,
  SIGNUPS_TYPE,
  CONFIG_ID,
  AWAY_ID,
  addDays,
  zonedDate,
  zonedToUtc,
} from './calendar.mjs';
import { weekOf } from './plans.mjs';
import { createAttendance, participantsOf, raidDateOf } from './attendance.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const MINUTE = 60000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const TZ = 'America/New_York';

const OFFICER = '10000000001';
const ALICE_ID = '10000000002';
const BOB_ID = '10000000003';
const CARA_ID = '10000000004';
const DAVE_ID = '10000000005';
const EVE_ID = '10000000006';
const FRANK_ID = '10000000007';
const GINA_ID = '10000000008';

const P_ALICE = 'palice001';
const P_BOB = 'pbob00002';
const P_CARA = 'pcara0003';
const P_DAVE = 'pdave0004';
const P_EVE = 'peve00005';
const P_FRANK = 'pfrank006';
const P_UNLINKED = 'punlink07';
const P_UNLINKED2 = 'punlink08';

const set = (p, value) => ({ op: 'set', path: p, value });
const json = (res, status, body) => {
  res.status = status;
  res.body = body;
};
const fail = (res, status, error) => {
  res.status = status;
  res.body = { error };
};
const readBody = async (req) => req.body ?? {};

// Pick a recent Monday in TZ relative to a reference clock so tests pass now
// and with the clock 120 days ahead (always inside collab's signup window).
const recentMonday = (refMs) => {
  let d = zonedDate(refMs - 7 * DAY, TZ);
  while (new Date(Date.parse(`${d}T00:00:00Z`)).getUTCDay() !== 1) d = addDays(d, -1);
  return d;
};

let opSeq = 0;
const postDoc = async (collab, type, id, ops) => {
  const res = {};
  opSeq += 1;
  await collab.handle(
    { method: 'POST', url: '/x', body: { opId: `att-${opSeq}`, ops } },
    res,
    [type, id, 'ops'],
    {
      readBody,
      json,
      fail,
      person: { discordId: OFFICER, userName: 'Officer', owner: true },
      can: async () => true,
    },
  );
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body;
};

const writeReport = async (storage, id, report) => {
  const dir = path.join(storage, 'pulldesk', 'reports');
  await fsp.mkdir(dir, { recursive: true });
  await fsp.writeFile(path.join(dir, `${id}.json`), JSON.stringify(report));
};

const makeEnv = async ({ nowMs = Date.now(), withMembers = true, knownIds = null } = {}) => {
  const storage = await fsp.mkdtemp(path.join(os.tmpdir(), 'rf-att-'));
  let clock = nowMs;
  const now = () => clock;
  const collab = createCollab({
    storage,
    can: async () => true,
    charactersOf: () => [],
    sweepMs: 3600000,
    log: () => {},
    now,
  });
  registerRosterTypes(collab);
  registerCalendarTypes(collab);

  const known = [
    { discordId: OFFICER, userName: 'Officer' },
    { discordId: ALICE_ID, userName: 'Alice' },
    { discordId: BOB_ID, userName: 'Bob' },
    { discordId: CARA_ID, userName: 'Cara' },
    { discordId: DAVE_ID, userName: 'Dave' },
    { discordId: EVE_ID, userName: 'Eve' },
    { discordId: FRANK_ID, userName: 'Frank' },
    { discordId: GINA_ID, userName: 'Gina' },
  ].filter((u) => !knownIds || knownIds.includes(u.discordId));
  const members = withMembers
    ? createMembers({ storage, knownUsers: () => known, now })
    : null;
  if (members) await members.ready();

  const pulls = [];
  const mockPullDesk = { allPulls: () => pulls };
  const attendance = createAttendance({
    storage,
    collab,
    pullDesk: () => mockPullDesk,
    members,
    now,
    log: () => {},
  });

  const addPull = async (pull, roster) => {
    pulls.push(pull);
    await writeReport(storage, pull.id, {
      id: pull.id,
      encounterId: pull.encounterId,
      encounterName: pull.encounterName,
      difficultyId: pull.difficultyId,
      startedAt: pull.startedAt,
      duration: pull.duration,
      result: pull.result,
      roster,
    });
  };

  const get = async (query) => {
    const res = {};
    await attendance.handle(
      { method: 'GET' },
      res,
      [],
      { json, fail, url: new URL(`http://x/api/guild/g/attendance${query}`) },
    );
    return res;
  };

  const cleanup = async () => {
    await attendance.close();
    await collab.flush();
    if (members) await members.flush();
    await fsp.rm(storage, { recursive: true, force: true });
  };

  return {
    storage,
    collab,
    members,
    pulls,
    mockPullDesk,
    attendance,
    addPull,
    get,
    setNow: (ms) => {
      clock = ms;
    },
    cleanup,
  };
};

// ---- Pure helpers ----------------------------------------------------------------

test('participantsOf filters bystanders when any specId > 0 and keeps all WCL entries', () => {
  const real = participantsOf([
    { guid: 'Player-1-A', name: 'Alice-Zuljin', specId: 264 },
    { guid: 'Player-1-B', name: 'Bystander', specId: 0 },
    { guid: 'Player-1-C', name: 'Bob', specId: 71 },
  ]);
  assert.deepEqual(real, [
    { guid: 'Player-1-A', name: 'Alice', specId: 264 },
    { guid: 'Player-1-C', name: 'Bob', specId: 71 },
  ]);

  const wcl = participantsOf([
    { name: 'Alice', role: 'healer', specId: 0 },
    { name: 'Bob', role: 'dps', specId: 0 },
    { name: 'Alice', role: 'healer', specId: 0 }, // deduped
  ]);
  assert.deepEqual(wcl, [
    { guid: null, name: 'Alice', specId: 0 },
    { guid: null, name: 'Bob', specId: 0 },
  ]);
});

test('raidDateOf uses guild-time 6 AM cut-off including across DST', () => {
  // 2026-11-01 is US fall-back DST day in America/New_York.
  assert.equal(raidDateOf(zonedToUtc('2026-10-31', '23:30', TZ), TZ), '2026-10-31');
  assert.equal(raidDateOf(zonedToUtc('2026-11-01', '01:30', TZ), TZ), '2026-10-31');
  assert.equal(raidDateOf(zonedToUtc('2026-11-01', '05:59', TZ), TZ), '2026-10-31');
  assert.equal(raidDateOf(zonedToUtc('2026-11-01', '06:00', TZ), TZ), '2026-11-01');
});

// ---- HTTP validation -------------------------------------------------------------

test('GET /attendance validates query params and 120-day range cap', async () => {
  const env = await makeEnv();
  try {
    const t0 = Date.now() - 10 * DAY;
    assert.equal((await env.get('')).status, 400);
    assert.equal((await env.get(`?from=${t0}`)).status, 400);
    assert.equal((await env.get(`?from=abc&to=${t0 + DAY}`)).status, 400);
    assert.equal((await env.get(`?from=${t0}&to=${t0}`)).status, 400);
    assert.equal((await env.get(`?from=${t0}&to=${t0 - 1000}`)).status, 400);
    assert.equal((await env.get(`?from=${t0}&to=${t0 + 120 * DAY + 1}`)).status, 400);
    assert.equal((await env.get('?from=999999999999000&to=999999999999999')).status, 400);
    assert.equal((await env.get('?from=-1000&to=1000')).status, 400);
    assert.equal((await env.get(`?from=${t0}&to=${t0 + 120 * DAY}`)).status, 200);

    const badPath = {};
    await env.attendance.handle(
      { method: 'GET' },
      badPath,
      ['extra'],
      { json, fail, url: new URL(`http://x/api/guild/g/attendance/extra?from=${t0}&to=${t0 + DAY}`) },
    );
    assert.equal(badPath.status, 404);

    const badMethod = {};
    await env.attendance.handle(
      { method: 'POST' },
      badMethod,
      [],
      { json, fail, url: new URL(`http://x/api/guild/g/attendance?from=${t0}&to=${t0 + DAY}`) },
    );
    assert.equal(badMethod.status, 404);
  } finally {
    await env.cleanup();
  }
});

// ---- The rules: there unless posted out, marks, no logs, Monday week, away --------

test('everyone is there unless they posted out or were marked; upcoming, no logs, cancelled & Monday week', async () => {
  const baseNow = Date.now();
  const mon = recentMonday(baseNow); // past Monday
  const tue = addDays(mon, 1); // past Tuesday (new raid week)
  const wed = addDays(mon, 2); // past Wednesday (cancelled)
  const thu = addDays(mon, 3); // past Thursday (no logs -> unknown)
  const nextTue = addDays(tue, 14); // future Tuesday (upcoming)
  const nowMs = zonedToUtc(addDays(thu, 1), '12:00', TZ);

  const env = await makeEnv({ nowMs });
  try {
    // Roster: 6 players.
    await postDoc(env.collab, ROSTER_TYPE, ROSTER_ID, [
      set(['players', P_ALICE], { name: 'Alice', role: 'healer', discordId: ALICE_ID, note: '', order: 1 }),
      set(['players', P_BOB], { name: 'Bob', role: 'tank', discordId: BOB_ID, note: '', order: 2 }),
      set(['players', P_CARA], { name: 'Cara', role: 'melee', discordId: CARA_ID, note: '', order: 3 }),
      set(['players', P_DAVE], { name: 'Dave', role: 'ranged', discordId: DAVE_ID, note: '', order: 4 }),
      set(['players', P_EVE], { name: 'Eve', role: 'melee', discordId: EVE_ID, note: '', order: 5 }),
      set(['players', P_FRANK], { name: 'Frank', role: 'ranged', discordId: FRANK_ID, note: '', order: 6 }),
      set(['chars', 'halice001'], { player: P_ALICE, name: 'Aliceheal', realm: "Zul'jin", class: 'SHAMAN', spec: 264, status: 'main' }),
      set(['chars', 'hbob00001'], { player: P_BOB, name: 'Bobtank', realm: "Zul'jin", class: 'WARRIOR', spec: 73, status: 'main' }),
    ]);

    const sid = 'smain001';
    const monNightId = `${mon}-${sid}`;
    const tueNightId = `${tue}-${sid}`;
    const wedNightId = `${wed}-${sid}`;
    const thuNightId = `${thu}-${sid}`;
    const nextTueNightId = `${nextTue}-${sid}`;

    // Schedule Mon/Tue/Wed/Thu 20:00-23:30 Mythic; Wed cancelled; marks on Mon & Thu.
    await postDoc(env.collab, CALENDAR_TYPE, CONFIG_ID, [
      set(['tz'], TZ),
      set(['schedules', sid], { days: [1, 2, 3, 4], start: '20:00', end: '23:30', difficultyId: 16, from: mon, until: null }),
      set(['cancelled', wedNightId], { by: OFFICER, at: nowMs, note: 'Holiday' }),
      // Officer marks: Frank Out and Dave a no-show on Mon, Eve There on Thu (no logs).
      set(['marks', monNightId, P_FRANK], 'excused'),
      set(['marks', monNightId, P_DAVE], 'noshow'),
      set(['marks', thuNightId, P_EVE], 'benched'),
    ]);

    // Time away: Cara is away on Monday.
    await postDoc(env.collab, CALENDAR_TYPE, AWAY_ID, [
      set(['away', 'aaway0001'], { pid: P_CARA, from: mon, to: mon, note: 'Travel', by: OFFICER }),
    ]);

    // Monday's raid week is the Tuesday BEFORE Monday!
    const monStart = zonedToUtc(mon, '20:00', TZ);
    const monWeek = weekOf(monStart);
    assert.equal(monWeek, addDays(mon, -6), 'Monday belongs to previous Tuesday raid week');

    const tueStart = zonedToUtc(tue, '20:00', TZ);
    const tueWeek = weekOf(tueStart);
    assert.equal(tueWeek, tue);

    // Answers for Monday's week. Only Absent is a post out; Cara is on time away.
    await postDoc(env.collab, SIGNUPS_TYPE, monWeek, [
      set(['nights', monNightId, P_ALICE], { status: 'present', by: OFFICER, at: nowMs }),
      set(['nights', monNightId, P_BOB], { status: 'present', by: OFFICER, at: nowMs }),
      set(['nights', monNightId, P_DAVE], { status: 'standby', by: OFFICER, at: nowMs }),
      set(['nights', monNightId, P_EVE], { status: 'late', by: OFFICER, at: nowMs }),
      set(['nights', monNightId, P_FRANK], { status: 'present', by: OFFICER, at: nowMs }),
    ]);

    // Setups don't matter: Bob is seated out, Eve in, and both were there.
    await postDoc(env.collab, SETUP_TYPE, `16-${monWeek}`, [
      set(['bosses', '3182'], { name: "Belo'ren", order: 1, off: false }),
      set(['seats', '3182', P_BOB], { in: false }),
      set(['seats', '3182', P_EVE], { in: true }),
    ]);

    // Tuesday: Bob posts out, Frank posts out but plays anyway, the rest are there.
    await postDoc(env.collab, SIGNUPS_TYPE, tueWeek, [
      set(['nights', tueNightId, P_ALICE], { status: 'present', by: OFFICER, at: nowMs }),
      set(['nights', tueNightId, P_BOB], { status: 'absent', note: 'Work', by: OFFICER, at: nowMs }),
      set(['nights', tueNightId, P_CARA], { status: 'tentative', by: OFFICER, at: nowMs }),
      set(['nights', tueNightId, P_DAVE], { status: 'standby', by: OFFICER, at: nowMs }),
      // Eve never answers.
      set(['nights', tueNightId, P_FRANK], { status: 'absent', by: OFFICER, at: nowMs }),
    ]);

    // Pulls on Monday:
    // 1. Early pull at 19:15 (within startAt - 60m), flex Mythic 233 -> normalizes to 16
    // 2. Reset (< 10s) at 20:05 — must be excluded!
    // 3. Overtime pull at 00:45 next day (within endAt + 90m), WCL import
    await env.addPull(
      {
        id: 'p-mon-1',
        encounterId: 3182,
        encounterName: "Belo'ren",
        difficultyId: 233,
        startedAt: monStart - 45 * MINUTE,
        duration: 180,
        result: 'wipe',
        reset: false,
        source: 'app',
      },
      [
        { guid: 'Player-1-ALICE', name: 'Aliceheal', specId: 264 },
        { guid: 'Player-1-BYSTANDER', name: 'Bobtank', specId: 0 }, // bystander -> filtered out!
      ],
    );
    await env.addPull(
      {
        id: 'p-mon-reset',
        encounterId: 3182,
        encounterName: "Belo'ren",
        difficultyId: 16,
        startedAt: monStart + 5 * MINUTE,
        duration: 6.2,
        result: 'wipe',
        reset: true,
        source: 'app',
      },
      [{ guid: 'Player-1-BOB', name: 'Bobtank', specId: 73 }],
    );
    await env.addPull(
      {
        id: 'p-mon-2',
        encounterId: 3176,
        encounterName: 'Averzian',
        difficultyId: 16,
        startedAt: zonedToUtc(mon, '23:30', TZ) + 75 * MINUTE,
        duration: 240,
        result: 'kill',
        reset: false,
        source: 'wcl',
      },
      [{ name: 'Aliceheal', role: 'healer', specId: 0 }],
    );

    // Pull on Tuesday: Alice & Frank attend.
    const G_FRANK = 'Player-3674-0000F111';
    await env.addPull(
      {
        id: 'p-tue-1',
        encounterId: 3182,
        encounterName: "Belo'ren",
        difficultyId: 16,
        startedAt: tueStart + 30 * MINUTE,
        duration: 210,
        result: 'kill',
        reset: false,
        source: 'app',
      },
      [
        { guid: 'Player-3674-0000A001', name: 'Aliceheal', specId: 264 },
        { guid: G_FRANK, name: 'Frankdps', specId: 63 },
      ],
    );
    // Link Frank's GUID in members so Frank matches via Tier 1 even though he has no char on roster/team!
    await env.members.reportCharacter(
      { discordId: FRANK_ID, userName: 'Frank' },
      { guid: G_FRANK, name: 'Frankdps', realm: "Zul'jin" },
    );

    // Pull on Thursday: ONLY a reset (< 10s), so Thursday still has pulls: 0 -> unknown!
    await env.addPull(
      {
        id: 'p-thu-reset',
        encounterId: 3182,
        encounterName: "Belo'ren",
        difficultyId: 16,
        startedAt: zonedToUtc(thu, '20:10', TZ),
        duration: 4.5,
        result: 'wipe',
        reset: true,
        source: 'app',
      },
      [{ guid: 'Player-3674-0000A001', name: 'Aliceheal', specId: 264 }],
    );

    const from = zonedToUtc(mon, '00:00', TZ);
    const to = zonedToUtc(addDays(nextTue, 1), '00:00', TZ);
    const res = await env.get(`?from=${from}&to=${to}`);
    assert.equal(res.status, 200);
    const { nights } = res.body;
    const byId = new Map(nights.map((n) => [n.nightId, n]));

    // Monday: 2 non-reset pulls (1 WCL, 1 kill). Bob and Eve had none and still were there.
    const monNight = byId.get(monNightId);
    assert.ok(monNight);
    assert.equal(monNight.pulls, 2);
    assert.equal(monNight.wclPulls, 1);
    assert.deepEqual(monNight.encounters, [
      { encounterId: 3182, name: "Belo'ren", pulls: 1, kills: 0 },
      { encounterId: 3176, name: 'Averzian', pulls: 1, kills: 1 },
    ]);
    assert.deepEqual(monNight.players[P_ALICE], { result: 'attended', pulls: 2, status: 'present', marked: false });
    assert.deepEqual(monNight.players[P_BOB], { result: 'attended', pulls: 0, status: 'present', marked: false });
    assert.deepEqual(monNight.players[P_CARA], { result: 'excused', pulls: 0, status: 'absent', marked: false });
    assert.deepEqual(monNight.players[P_DAVE], { result: 'noshow', pulls: 0, status: 'standby', marked: true });
    assert.deepEqual(monNight.players[P_EVE], { result: 'attended', pulls: 0, status: 'late', marked: false });
    assert.deepEqual(monNight.players[P_FRANK], { result: 'excused', pulls: 0, status: 'present', marked: true });

    // Tuesday: only Bob is out. Frank's pull (GUID match) beats his post out.
    const tueNight = byId.get(tueNightId);
    assert.equal(tueNight.pulls, 1);
    assert.deepEqual(tueNight.players[P_ALICE], { result: 'attended', pulls: 1, status: 'present', marked: false });
    assert.deepEqual(tueNight.players[P_BOB], { result: 'excused', pulls: 0, status: 'absent', marked: false });
    assert.deepEqual(tueNight.players[P_CARA], { result: 'attended', pulls: 0, status: 'tentative', marked: false });
    assert.deepEqual(tueNight.players[P_DAVE], { result: 'attended', pulls: 0, status: 'standby', marked: false });
    assert.deepEqual(tueNight.players[P_EVE], { result: 'attended', pulls: 0, status: 'pending', marked: false });
    assert.deepEqual(tueNight.players[P_FRANK], { result: 'attended', pulls: 1, status: 'absent', marked: false });
    // Everyone here had signed in before sign-ins were recorded: no start dates.
    assert.deepEqual(res.body.starts, {});
    assert.deepEqual(tueNight.early, {});

    // Wednesday: cancelled -> no players, 0 pulls.
    const wedNight = byId.get(wedNightId);
    assert.equal(wedNight.cancelled, true);
    assert.deepEqual(wedNight.players, {});
    assert.equal(wedNight.pulls, 0);

    // Thursday: only a reset -> pulls: 0 -> unknown for unmarked, There (marked) for Eve.
    const thuNight = byId.get(thuNightId);
    assert.equal(thuNight.pulls, 0);
    assert.equal(thuNight.players[P_ALICE].result, 'unknown');
    assert.deepEqual(thuNight.players[P_EVE], { result: 'attended', pulls: 0, status: 'pending', marked: true });

    // Future Tuesday: upcoming.
    const futureNight = byId.get(nextTueNightId);
    assert.equal(futureNight.players[P_ALICE].result, 'upcoming');
    assert.equal(futureNight.players[P_ALICE].marked, false);
  } finally {
    await env.cleanup();
  }
});

// ---- Start dates: a member's first sign-in ---------------------------------------

test('nights count from the first sign-in: earlier ones are listed apart, whatever happened or was marked', async () => {
  const mon = recentMonday(Date.now());
  const [tue, wed] = [addDays(mon, 1), addDays(mon, 2)];
  const at = (date, time = '20:00') => zonedToUtc(date, time, TZ);
  // Alice was here before sign-ins were recorded; Bob, Cara and Dave were not.
  const env = await makeEnv({ nowMs: at(mon, '10:00'), knownIds: [OFFICER, ALICE_ID] });
  try {
    const sid = 'sstart001';
    const id = (date) => `${date}-${sid}`;
    const card = (name, discordId, order) => ({ name, role: 'melee', discordId, note: '', order });
    await postDoc(env.collab, ROSTER_TYPE, ROSTER_ID, [
      set(['players', P_ALICE], card('Alice', ALICE_ID, 1)),
      set(['players', P_BOB], card('Bob', BOB_ID, 2)),
      set(['players', P_CARA], card('Cara', CARA_ID, 3)),
      set(['players', P_DAVE], card('Dave', DAVE_ID, 4)),
      set(['players', P_UNLINKED], card('Una', null, 5)),
      set(['chars', 'hbob00001'], { player: P_BOB, name: 'Bobtank', realm: "Zul'jin", class: 'WARRIOR', spec: 73, status: 'main' }),
    ]);
    await postDoc(env.collab, CALENDAR_TYPE, CONFIG_ID, [
      set(['tz'], TZ),
      set(['schedules', sid], { days: [1, 2, 3], start: '20:00', end: '23:30', difficultyId: 16, from: mon, until: wed }),
      set(['marks', id(mon), P_CARA], 'noshow'),
    ]);
    for (const date of [mon, tue]) {
      await env.addPull(
        { id: `p-start-${date}`, encounterId: 3182, encounterName: "Belo'ren", difficultyId: 16, startedAt: at(date, '20:15'), duration: 150, result: 'wipe', reset: false, source: 'app' },
        [{ guid: 'Player-1-B0B', name: 'Bobtank', specId: 73 }],
      );
    }
    // Bob signs in for the first time on Tuesday afternoon, Cara exactly at the
    // start of Tuesday's raid. Later visits change nothing. Dave never does.
    env.setNow(at(tue, '15:00'));
    env.members.touch(BOB_ID, 'Bob', '1.9.196');
    env.setNow(at(tue));
    env.members.touch(CARA_ID, 'Cara', '1.9.196');
    env.setNow(at(wed, '12:00'));
    env.members.touch(ALICE_ID, 'Alice', '1.9.196');
    env.members.touch(BOB_ID, 'Bob', '1.9.196');

    const body = await env.attendance.report(at(mon, '00:00'), at(addDays(wed, 1), '00:00'));
    assert.deepEqual(body.starts, { [P_BOB]: at(tue, '15:00'), [P_CARA]: at(tue), [P_DAVE]: null });
    const night = (date) => body.nights.find((n) => n.nightId === id(date));
    assert.deepEqual(night(mon).early, { [P_BOB]: 1, [P_CARA]: 0, [P_DAVE]: 0 });
    assert.deepEqual(Object.keys(night(mon).players).sort(), [P_ALICE, P_UNLINKED].sort());
    assert.equal(night(mon).players[P_UNLINKED].result, 'attended', 'a card linked to nobody has no start date');
    assert.deepEqual(night(tue).early, { [P_DAVE]: 0 });
    assert.equal(night(tue).players[P_BOB].result, 'attended');
    assert.equal(night(tue).players[P_CARA].result, 'attended');
    // Nothing to leave out yet on a night to come, even for someone not in the app.
    assert.deepEqual(night(wed).early, {});
    assert.equal(night(wed).players[P_DAVE].result, 'upcoming');
  } finally {
    await env.cleanup();
  }
});

// ---- Player resolution tiers, ambiguity, multi-char swap -------------------------

test('player resolution: GUID -> unique roster char -> linked member char; ambiguous never guessed', async () => {
  const mon = recentMonday(Date.now());
  const monStart = zonedToUtc(mon, '20:00', TZ);
  const nowMs = monStart + 6 * HOUR;
  const env = await makeEnv({ nowMs });
  try {
    await postDoc(env.collab, ROSTER_TYPE, ROSTER_ID, [
      set(['players', P_ALICE], { name: 'Alice', role: 'healer', discordId: ALICE_ID, note: '', order: 1 }),
      set(['players', P_BOB], { name: 'Bob', role: 'tank', discordId: BOB_ID, note: '', order: 2 }),
      set(['players', P_CARA], { name: 'Cara', role: 'melee', discordId: CARA_ID, note: '', order: 3 }),
      set(['players', P_UNLINKED], { name: 'UnlinkedOne', role: 'ranged', discordId: null, note: '', order: 4 }),
      set(['players', P_UNLINKED2], { name: 'UnlinkedTwo', role: 'ranged', discordId: null, note: '', order: 5 }),
      // Unique char on Alice's card, plus duplicate char name "Twinname" across two realms on two cards.
      set(['chars', 'halice001'], { player: P_ALICE, name: 'Alicemain', realm: "Zul'jin", class: 'PRIEST', spec: 256, status: 'main' }),
      set(['chars', 'htwin0001'], { player: P_UNLINKED, name: 'Twinname', realm: "Zul'jin", class: 'MAGE', spec: 63, status: 'main' }),
      set(['chars', 'htwin0002'], { player: P_UNLINKED2, name: 'Twinname', realm: 'Area 52', class: 'MAGE', spec: 63, status: 'main' }),
      set(['chars', 'hsolo0001'], { player: P_UNLINKED, name: 'Solocard', realm: "Zul'jin", class: 'HUNTER', spec: 253, status: 'alt' }),
    ]);

    await postDoc(env.collab, CALENDAR_TYPE, CONFIG_ID, [
      set(['tz'], TZ),
      set(['schedules', 'sres0001'], { days: [1], start: '20:00', end: '23:30', difficultyId: 16, from: mon, until: null }),
    ]);

    const G_ALICE_ALT = 'Player-3674-0000A112';
    const G_GINA = 'Player-3674-00009999';

    // Alice has an alt GUID reported in members (not on roster/team).
    await env.members.reportCharacter(
      { discordId: ALICE_ID, userName: 'Alice' },
      { guid: G_ALICE_ALT, name: 'Alicealt', realm: "Zul'jin" },
    );
    // Bob has a linked character in members (not on roster/team) -> Tier 3 match on WCL pull (no GUID).
    await env.members.setCharacters(
      { discordId: OFFICER, userName: 'Officer' },
      BOB_ID,
      { add: [{ name: 'Boblinked', realm: "Zul'jin" }] },
    );
    // Both Bob and Cara link "Sharedalt" on different realms -> Tier 3 ambiguous on WCL pull!
    await env.members.setCharacters(
      { discordId: OFFICER, userName: 'Officer' },
      BOB_ID,
      { add: [{ name: 'Sharedalt', realm: "Zul'jin" }] },
    );
    await env.members.setCharacters(
      { discordId: OFFICER, userName: 'Officer' },
      CARA_ID,
      { add: [{ name: 'Sharedalt', realm: 'Area 52' }] },
    );
    // Gina (NO roster card!) owns GUID G_GINA named "Alicemain" on another realm:
    // must NOT be misattributed to Alice's card!
    await env.members.reportCharacter(
      { discordId: GINA_ID, userName: 'Gina' },
      { guid: G_GINA, name: 'Alicemain', realm: 'Illidan' },
    );

    // Pull 1: Alice on main (Tier 2), Gina's GUID named Alicemain (not Alice!),
    // Solocard (Tier 2 unlinked), Twinname (Tier 2 ambiguous), Randompug (unmatched).
    await env.addPull(
      {
        id: 'p-res-1',
        encounterId: 3182,
        encounterName: "Belo'ren",
        difficultyId: 16,
        startedAt: monStart + 15 * MINUTE,
        duration: 150,
        result: 'wipe',
        reset: false,
        source: 'app',
      },
      [
        { guid: 'Player-3674-0000A111', name: 'Alicemain', specId: 256 },
        { guid: G_GINA, name: 'Alicemain', specId: 256 },
        { guid: 'Player-3674-0000C111', name: 'Solocard', specId: 253 },
        { guid: 'Player-3674-0000D111', name: 'Twinname', specId: 63 },
        { guid: 'Player-3674-0000E111', name: 'Randompug', specId: 71 },
      ],
    );
    // Pull 2: Alice swaps to alt (Tier 1 GUID -> sums to 2 pulls on Alice!),
    // WCL import: Boblinked (Tier 3), Sharedalt (Tier 3 ambiguous).
    await env.addPull(
      {
        id: 'p-res-2',
        encounterId: 3182,
        encounterName: "Belo'ren",
        difficultyId: 16,
        startedAt: monStart + 40 * MINUTE,
        duration: 180,
        result: 'kill',
        reset: false,
        source: 'wcl',
      },
      [
        { guid: G_ALICE_ALT, name: 'Alicealt', specId: 0 },
        { name: 'Boblinked', specId: 0 },
        { name: 'Sharedalt', specId: 0 },
      ],
    );

    const res = await env.get(`?from=${monStart - HOUR}&to=${monStart + 5 * HOUR}`);
    assert.equal(res.status, 200);
    const night = res.body.nights[0];
    assert.equal(night.players[P_ALICE].pulls, 2);
    assert.equal(night.players[P_ALICE].result, 'attended');
    assert.equal(night.players[P_BOB].pulls, 1);
    assert.equal(night.players[P_BOB].result, 'attended');
    assert.equal(night.players[P_UNLINKED].pulls, 1);
    assert.equal(night.players[P_UNLINKED2].pulls, 0);

    const unmatchedByName = Object.fromEntries(night.unmatched.map((u) => [u.name, u]));
    assert.deepEqual(unmatchedByName.Twinname, { name: 'Twinname', pulls: 1, ambiguous: true });
    assert.deepEqual(unmatchedByName.Sharedalt, { name: 'Sharedalt', pulls: 1, ambiguous: true });
    assert.deepEqual(unmatchedByName.Randompug, { name: 'Randompug', pulls: 1, ambiguous: false });
    assert.deepEqual(unmatchedByName.Alicemain, { name: 'Alicemain', pulls: 1, ambiguous: false });
  } finally {
    await env.cleanup();
  }
});

test('player resolution: a namesake with another GUID is not the raider', async () => {
  const mon = recentMonday(Date.now());
  const monStart = zonedToUtc(mon, '20:00', TZ);
  const env = await makeEnv({ nowMs: monStart + 6 * HOUR });
  try {
    await postDoc(env.collab, ROSTER_TYPE, ROSTER_ID, [
      set(['players', P_ALICE], { name: 'Alice', role: 'healer', discordId: ALICE_ID, note: '', order: 1 }),
      set(['chars', 'halice001'], { player: P_ALICE, name: 'Alicemain', realm: "Zul'jin", class: 'PRIEST', spec: 256, status: 'main' }),
    ]);
    await postDoc(env.collab, CALENDAR_TYPE, CONFIG_ID, [
      set(['tz'], TZ),
      set(['schedules', 'sres0001'], { days: [1], start: '20:00', end: '23:30', difficultyId: 16, from: mon, until: null }),
    ]);
    await env.members.reportCharacter(
      { discordId: ALICE_ID, userName: 'Alice' },
      { guid: 'Player-3674-0000A111', name: 'Alicemain', realm: "Zul'jin" },
    );
    await env.addPull(
      { id: 'p-name-1', encounterId: 3182, encounterName: 'Boss', difficultyId: 16, startedAt: monStart + 15 * MINUTE, duration: 150, result: 'wipe', reset: false, source: 'app' },
      [{ guid: 'Player-9-0000FFFF', name: 'Alicemain', specId: 256 }],
    );
    const res = await env.get(`?from=${monStart - HOUR}&to=${monStart + 5 * HOUR}`);
    assert.equal(res.body.nights[0].players[P_ALICE].pulls, 0);
  } finally {
    await env.cleanup();
  }
});

// ---- Back-to-back nights, nearby boundary, & unscheduled 6 AM cut-off ------------

test('overlapping nights prefer in-window/difficulty; unscheduled nights group by 6 AM cut-off and list attendees only', async () => {
  const mon = recentMonday(Date.now());
  const sat = addDays(mon, 5);
  const sun = addDays(mon, 6);
  const nowMs = zonedToUtc(addDays(sun, 1), '12:00', TZ);
  const env = await makeEnv({ nowMs });
  try {
    await postDoc(env.collab, ROSTER_TYPE, ROSTER_ID, [
      set(['players', P_ALICE], { name: 'Alice', role: 'healer', discordId: ALICE_ID, note: '', order: 1 }),
      set(['players', P_BOB], { name: 'Bob', role: 'tank', discordId: BOB_ID, note: '', order: 2 }),
      set(['chars', 'halice001'], { player: P_ALICE, name: 'Alice', realm: "Zul'jin", class: 'PRIEST', spec: 256, status: 'main' }),
      set(['chars', 'hbob00001'], { player: P_BOB, name: 'Bob', realm: "Zul'jin", class: 'WARRIOR', spec: 73, status: 'main' }),
    ]);

    // Back-to-back on Monday: Heroic 19:00-20:30, then Mythic 20:30-23:30.
    await postDoc(env.collab, CALENDAR_TYPE, CONFIG_ID, [
      set(['tz'], TZ),
      set(['schedules', 'sheroic1'], { days: [1], start: '19:00', end: '20:30', difficultyId: 15, from: mon, until: null }),
      set(['schedules', 'smythic1'], { days: [1], start: '20:30', end: '23:30', difficultyId: 16, from: mon, until: null }),
    ]);

    // Pull at 20:15 (inside Heroic AND in Mythic's -60m buffer) -> must land in Heroic.
    await env.addPull(
      {
        id: 'p-heroic',
        encounterId: 3182,
        encounterName: "Belo'ren",
        difficultyId: 15,
        startedAt: zonedToUtc(mon, '20:15', TZ),
        duration: 120,
        result: 'kill',
        reset: false,
        source: 'app',
      },
      [{ guid: 'Player-1-A', name: 'Alice', specId: 256 }],
    );
    // Pull at 20:45 (inside Mythic AND in Heroic's +90m buffer) -> must land in Mythic.
    await env.addPull(
      {
        id: 'p-mythic',
        encounterId: 3176,
        encounterName: 'Averzian',
        difficultyId: 16,
        startedAt: zonedToUtc(mon, '20:45', TZ),
        duration: 200,
        result: 'wipe',
        reset: false,
        source: 'app',
      },
      [{ guid: 'Player-1-B', name: 'Bob', specId: 73 }],
    );
    // Unscheduled pulls: Sat 23:15 + Sun 01:30 (before 6 AM -> same Sat night!) + Sun 14:00 (separate Sun night).
    await env.addPull(
      {
        id: 'p-sat-1',
        encounterId: 3182,
        encounterName: "Belo'ren",
        difficultyId: 15,
        startedAt: zonedToUtc(sat, '23:15', TZ),
        duration: 180,
        result: 'wipe',
        reset: false,
        source: 'app',
      },
      [{ guid: 'Player-1-A', name: 'Alice', specId: 256 }],
    );
    await env.addPull(
      {
        id: 'p-sat-2',
        encounterId: 3182,
        encounterName: "Belo'ren",
        difficultyId: 15,
        startedAt: zonedToUtc(sun, '01:30', TZ),
        duration: 160,
        result: 'kill',
        reset: false,
        source: 'app',
      },
      [{ guid: 'Player-1-A', name: 'Alice', specId: 256 }],
    );
    await env.addPull(
      {
        id: 'p-sun-1',
        encounterId: 3176,
        encounterName: 'Averzian',
        difficultyId: 14,
        startedAt: zonedToUtc(sun, '14:00', TZ),
        duration: 140,
        result: 'kill',
        reset: false,
        source: 'app',
      },
      [{ guid: 'Player-1-B', name: 'Bob', specId: 73 }],
    );

    const from = zonedToUtc(mon, '00:00', TZ);
    const to = zonedToUtc(addDays(sun, 1), '00:00', TZ);
    const res = await env.get(`?from=${from}&to=${to}`);
    assert.equal(res.status, 200);
    const { nights } = res.body;
    assert.equal(nights.length, 4);

    assert.equal(nights[0].nightId, `${mon}-sheroic1`);
    assert.equal(nights[0].pulls, 1);
    assert.equal(nights[0].players[P_ALICE].result, 'attended');
    assert.equal(nights[0].players[P_BOB].pulls, 0);

    assert.equal(nights[1].nightId, `${mon}-smythic1`);
    assert.equal(nights[1].pulls, 1);
    assert.equal(nights[1].players[P_BOB].result, 'attended');
    assert.equal(nights[1].players[P_ALICE].pulls, 0);

    // Saturday unscheduled night merges 23:15 Sat + 01:30 Sun; lists ONLY Alice (not Bob!).
    assert.equal(nights[2].nightId, null);
    assert.equal(nights[2].date, sat);
    assert.equal(nights[2].pulls, 2);
    assert.equal(nights[2].difficultyId, 15);
    assert.deepEqual(Object.keys(nights[2].players), [P_ALICE]);
    assert.deepEqual(nights[2].players[P_ALICE], { result: 'attended', pulls: 2, status: 'pending', marked: false });

    // Sunday unscheduled night lists ONLY Bob.
    assert.equal(nights[3].nightId, null);
    assert.equal(nights[3].date, sun);
    assert.equal(nights[3].pulls, 1);
    assert.equal(nights[3].difficultyId, 14);
    assert.deepEqual(Object.keys(nights[3].players), [P_BOB]);

    // Query starting mid-night (Mon 20:40): p-mythic at 20:45 belongs to Mythic (which started at 20:30 < from),
    // so it must NOT create a bogus unscheduled night!
    const midFrom = zonedToUtc(mon, '20:40', TZ);
    const midTo = zonedToUtc(addDays(mon, 1), '06:00', TZ);
    const mid = await env.get(`?from=${midFrom}&to=${midTo}`);
    assert.equal(mid.status, 200);
    assert.deepEqual(mid.body.nights, []);
  } finally {
    await env.cleanup();
  }
});

test("a pickup group's Normal or Heroic pulls make nobody attend; a guild run, also in splits, does", async () => {
  const mon = recentMonday(Date.now());
  const env = await makeEnv({ nowMs: zonedToUtc(addDays(mon, 6), '12:00', TZ) });
  const pid = (i) => `ppug${String(i).padStart(4, '0')}`;
  const team = (from, to) =>
    Array.from({ length: to - from }, (_, i) => ({ guid: null, name: `Raider${'abcdefghijklmnopqrstuvwxyz'[from + i]}`, specId: 73 }));
  const stranger = { guid: null, name: 'Stranger', specId: 73 };
  try {
    await postDoc(env.collab, ROSTER_TYPE, ROSTER_ID, team(0, 24).flatMap((c, i) => [
      set(['players', pid(i)], { name: c.name, role: 'tank', discordId: null, note: '', order: i + 1 }),
      set(['chars', `h${pid(i)}`], { player: pid(i), name: c.name, realm: "Zul'jin", class: 'WARRIOR', spec: 73, status: 'main' }),
    ]));
    await postDoc(env.collab, CALENDAR_TYPE, CONFIG_ID, [
      set(['tz'], TZ),
      set(['schedules', 'sheroic1'], { days: [1, 2, 3], start: '20:00', end: '23:00', difficultyId: 15, from: mon, until: null }),
    ]);
    const pull = (id, day, at, difficultyId, roster) =>
      env.addPull(
        { id, encounterId: 3182, encounterName: 'Boss', difficultyId, startedAt: zonedToUtc(addDays(mon, day), at, TZ), duration: 120, result: 'kill', reset: false, source: 'app' },
        roster,
      );
    // Monday: no raid, two members pug at raid time. Tuesday: 9 of us is not
    // a guild run. Wednesday: two splits of 5 are, together.
    await pull('p1', 0, '20:30', 15, [...team(0, 2), stranger]);
    await pull('p2', 1, '20:30', 14, team(0, 9));
    await pull('p3', 2, '20:30', 15, [...team(0, 5), stranger]);
    await pull('p4', 2, '20:40', 15, [...team(5, 10), stranger]);
    // One of us who sat out pugs in the same hours: not part of it.
    await pull('p7', 2, '20:50', 15, [...team(11, 12), stranger]);
    // Off days: a Heroic pug is no raid night, a Mythic pull still is.
    await pull('p5', 4, '15:00', 15, [...team(0, 1), stranger]);
    await pull('p6', 5, '15:00', 16, [...team(0, 1), stranger]);

    const res = await env.get(`?from=${zonedToUtc(mon, '00:00', TZ)}&to=${zonedToUtc(addDays(mon, 6), '10:00', TZ)}`);
    assert.equal(res.status, 200);
    const [m, t, w, off, ...rest] = res.body.nights;
    assert.deepEqual([m.pulls, m.players[pid(0)].result, m.players[pid(20)].result], [0, 'unknown', 'unknown']);
    assert.deepEqual([t.pulls, t.players[pid(0)].result], [0, 'unknown']);
    assert.deepEqual([w.pulls, w.players[pid(0)].result, w.players[pid(20)].result], [2, 'attended', 'attended']);
    assert.deepEqual([off.nightId, off.difficultyId, off.pulls], [null, 16, 1]);
    assert.deepEqual(rest, []);
  } finally {
    await env.cleanup();
  }
});

test("a guild Mythic night doesn't make a pickup Heroic run in the same hours count", async () => {
  const mon = recentMonday(Date.now());
  const env = await makeEnv({ nowMs: zonedToUtc(addDays(mon, 6), '12:00', TZ) });
  const pid = (i) => `ppug${String(i).padStart(4, '0')}`;
  const team = (from, to) =>
    Array.from({ length: to - from }, (_, i) => ({ guid: null, name: `Raider${'abcdefghijklmnopqrstuvwxyz'[from + i]}`, specId: 73 }));
  const stranger = { guid: null, name: 'Stranger', specId: 73 };
  try {
    await postDoc(env.collab, ROSTER_TYPE, ROSTER_ID, team(0, 24).flatMap((c, i) => [
      set(['players', pid(i)], { name: c.name, role: 'tank', discordId: null, note: '', order: i + 1 }),
      set(['chars', `h${pid(i)}`], { player: pid(i), name: c.name, realm: "Zul'jin", class: 'WARRIOR', spec: 73, status: 'main' }),
    ]));
    await postDoc(env.collab, CALENDAR_TYPE, CONFIG_ID, [
      set(['tz'], TZ),
      set(['schedules', 'smythic1'], { days: [1], start: '20:00', end: '23:00', difficultyId: 16, from: mon, until: null }),
    ]);
    const pull = (id, day, at, difficultyId, roster) =>
      env.addPull(
        { id, encounterId: 3182, encounterName: 'Boss', difficultyId, startedAt: zonedToUtc(addDays(mon, day), at, TZ), duration: 120, result: 'kill', reset: false, source: 'app' },
        roster,
      );
    // Monday: 20 raid Mythic while the 21st, who posted out, pugs Heroic.
    const start = zonedToUtc(mon, '20:00', TZ);
    await postDoc(env.collab, SIGNUPS_TYPE, weekOf(start), [
      set(['nights', `${mon}-smythic1`, pid(20)], { status: 'absent', note: '', by: OFFICER, at: start - DAY }),
    ]);
    await pull('m1', 0, '20:30', 16, team(0, 20));
    await pull('m2', 0, '20:45', 15, [...team(20, 21), stranger]);
    // Friday, nothing scheduled: the same.
    await pull('m3', 4, '20:30', 16, team(0, 20));
    await pull('m4', 4, '20:45', 15, [...team(20, 21), stranger]);
    // Saturday: Mythic, then 10 of us on Heroic. Both are ours.
    await pull('m5', 5, '20:30', 16, team(0, 20));
    await pull('m6', 5, '21:30', 15, team(10, 20));

    const res = await env.get(`?from=${zonedToUtc(mon, '00:00', TZ)}&to=${zonedToUtc(addDays(mon, 6), '10:00', TZ)}`);
    assert.equal(res.status, 200);
    const [m, f, s, ...rest] = res.body.nights;
    assert.deepEqual([m.pulls, m.unmatched, m.players[pid(0)].result], [1, [], 'attended']);
    assert.deepEqual([m.players[pid(20)].result, m.players[pid(20)].pulls], ['excused', 0]);
    assert.deepEqual([f.nightId, f.pulls, f.unmatched, Object.hasOwn(f.players, pid(20))], [null, 1, [], false]);
    assert.deepEqual([s.pulls, s.players[pid(0)].pulls, s.players[pid(10)].pulls], [2, 1, 2]);
    assert.deepEqual(rest, []);
  } finally {
    await env.cleanup();
  }
});

test('how many of us make a guild run: half of a small roster, and an empty one makes none', async () => {
  const mon = recentMonday(Date.now());
  const pid = (i) => `ppug${String(i).padStart(4, '0')}`;
  const names = ['Raidera', 'Raiderb', 'Raiderc', 'Raiderd', 'Raidere', 'Raiderf'];
  const run = async (rosterSize, here) => {
    const env = await makeEnv({ nowMs: zonedToUtc(addDays(mon, 6), '12:00', TZ) });
    try {
      if (rosterSize) {
        await postDoc(env.collab, ROSTER_TYPE, ROSTER_ID, names.slice(0, rosterSize).flatMap((name, i) => [
          set(['players', pid(i)], { name, role: 'tank', discordId: null, note: '', order: i + 1 }),
          set(['chars', `h${pid(i)}`], { player: pid(i), name, realm: "Zul'jin", class: 'WARRIOR', spec: 73, status: 'main' }),
        ]));
      }
      await env.addPull(
        { id: 'n1', encounterId: 3182, encounterName: 'Boss', difficultyId: 15, startedAt: zonedToUtc(addDays(mon, 2), '20:30', TZ), duration: 120, result: 'kill', reset: false, source: 'app' },
        [...names.slice(0, here), 'Stranger'].map((name) => ({ guid: null, name, specId: 73 })),
      );
      const res = await env.get(`?from=${zonedToUtc(mon, '00:00', TZ)}&to=${zonedToUtc(addDays(mon, 6), '10:00', TZ)}`);
      assert.equal(res.status, 200);
      return res.body.nights.length;
    } finally {
      await env.cleanup();
    }
  };
  assert.equal(await run(6, 3), 1, 'three of six');
  assert.equal(await run(6, 2), 0, 'two of six');
  assert.equal(await run(0, 0), 0, 'nobody on the roster yet');
});

// ---- Caching, disk persistence, corrupt cache recovery, & real pulldesk hook -----

test('participation index persists across restarts without re-reading reports, and recovers if corrupt', async () => {
  const mon = recentMonday(Date.now());
  const monStart = zonedToUtc(mon, '20:00', TZ);
  const nowMs = monStart + 4 * HOUR;
  const env = await makeEnv({ nowMs });
  try {
    await postDoc(env.collab, ROSTER_TYPE, ROSTER_ID, [
      set(['players', P_ALICE], { name: 'Alice', role: 'healer', discordId: ALICE_ID, note: '', order: 1 }),
      set(['chars', 'halice001'], { player: P_ALICE, name: 'Alice', realm: "Zul'jin", class: 'PRIEST', spec: 256, status: 'main' }),
    ]);
    await env.addPull(
      {
        id: 'p-cached-1',
        encounterId: 3182,
        encounterName: "Belo'ren",
        difficultyId: 16,
        startedAt: monStart + 10 * MINUTE,
        duration: 150,
        result: 'kill',
        reset: false,
        source: 'app',
      },
      [{ guid: 'Player-1-A', name: 'Alice', specId: 256 }],
    );

    const first = await env.attendance.report(monStart - HOUR, monStart + 2 * HOUR);
    assert.equal(first.nights.length, 1);
    assert.equal(first.nights[0].players[P_ALICE].pulls, 1);
    await env.attendance.flush();

    // Remove the raw report file: a restarted attendance instance must serve from attendance-index.json!
    const reportPath = path.join(env.storage, 'pulldesk', 'reports', 'p-cached-1.json');
    const savedRaw = await fsp.readFile(reportPath, 'utf8');
    await fsp.rm(reportPath);

    const restarted = createAttendance({
      storage: env.storage,
      collab: env.collab,
      pullDesk: () => env.mockPullDesk,
      members: env.members,
      now: () => nowMs,
      log: () => {},
    });
    // onReport + flush before ready()/report() must merge with, not wipe, the disk cache.
    const cached2 = {
      id: 'p-cached-2',
      encounterId: 3182,
      encounterName: "Belo'ren",
      difficultyId: 16,
      startedAt: monStart + 25 * MINUTE,
      duration: 140,
      result: 'wipe',
      reset: false,
      source: 'app',
    };
    env.pulls.push(cached2);
    restarted.onReport(cached2, { roster: [{ guid: 'Player-3674-0000A001', name: 'Alice', specId: 256 }] });
    await restarted.flush();
    const second = await restarted.report(monStart - HOUR, monStart + 2 * HOUR);
    assert.equal(second.nights.length, 1);
    assert.equal(second.nights[0].players[P_ALICE].pulls, 2);
    await restarted.close();
    env.pulls.pop();

    // Corrupt index file + restored report file -> rebuilds cleanly without throwing.
    await fsp.writeFile(reportPath, savedRaw);
    await fsp.writeFile(path.join(env.storage, 'attendance-index.json'), '{not valid json');
    const rebuilt = createAttendance({
      storage: env.storage,
      collab: env.collab,
      pullDesk: () => env.mockPullDesk,
      members: env.members,
      now: () => nowMs,
      log: () => {},
    });
    const third = await rebuilt.report(monStart - HOUR, monStart + 2 * HOUR);
    assert.equal(third.nights.length, 1);
    assert.equal(third.nights[0].players[P_ALICE].pulls, 1);
    await rebuilt.close();
  } finally {
    await env.cleanup();
  }
});

test('real pulldesk onReport hook indexes analyzed combat logs immediately', async () => {
  const storage = await fsp.mkdtemp(path.join(os.tmpdir(), 'rf-att-pd-'));
  const lines = fs.readFileSync(path.join(here, '../tests/logs/retail/beloren_boss_hp.txt'), 'utf8').split('\n');
  const start = lines.findIndex((l) => l.includes('  ENCOUNTER_START,'));
  const end = lines.findIndex((l) => l.includes('  ENCOUNTER_END,'));
  const gz = zlib.gzipSync(`${lines.slice(start, end + 1).join('\n')}\n`);

  const nowMs = Date.now();
  const pullStartedAt = nowMs - 2 * HOUR;
  const collab = createCollab({ storage, can: async () => true, charactersOf: () => [], sweepMs: 3600000, log: () => {}, now: () => nowMs });
  registerRosterTypes(collab);
  registerCalendarTypes(collab);

  let attendance;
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
    onReport: (pull, report) => attendance.onReport(pull, report),
  });
  attendance = createAttendance({ storage, collab, pullDesk: () => desk, now: () => nowMs, log: () => {} });

  try {
    await desk.ready();
    await postDoc(collab, ROSTER_TYPE, ROSTER_ID, [
      set(['players', P_ALICE], { name: 'Rubisco', role: 'healer', discordId: null, note: '', order: 1 }),
      set(['chars', 'hrub00001'], { player: P_ALICE, name: 'Rubiscomonk', realm: 'Twisting Nether', class: 'MONK', spec: 270, status: 'main' }),
    ]);

    const callDesk = async (method, rest, body) => {
      const req = body instanceof Buffer ? Object.assign(Readable.from([body]), { method }) : { method, body };
      Object.assign(req, { cloudUserId: '1', cloudUserName: 'Raider1' });
      const res = { writeHead(s) { this.status = s; }, end(d) { this.raw = d; } };
      await desk.handle(req, res, rest, new URL('http://x/'));
      return res;
    };

    const claim = await callDesk('POST', ['backfill'], {
      encounterId: 3182,
      encounterName: "Belo'ren, Child of Al'ar",
      difficultyId: 16,
      startedAt: pullStartedAt,
      duration: 172,
      result: false,
      bossPercent: 61,
    });
    const put = await callDesk('PUT', ['pulls', claim.body.pullId, 'log'], gz);
    assert.equal(put.body?.status, 'ready');
    assert.equal(desk.allPulls().length, 1);

    const out = await attendance.report(pullStartedAt - HOUR, nowMs);
    assert.equal(out.nights.length, 1);
    assert.equal(out.nights[0].pulls, 1);
    assert.equal(out.nights[0].encounters[0].encounterId, 3182);
    assert.equal(out.nights[0].players[P_ALICE].result, 'attended');
    assert.equal(out.nights[0].players[P_ALICE].pulls, 1);
    assert.ok(out.nights[0].unmatched.length > 0, 'other raiders in the log appear as unmatched');
  } finally {
    await attendance.close();
    await desk.idle();
    await desk.close();
    await collab.flush();
    await fsp.rm(storage, { recursive: true, force: true });
  }
});

// ---- Edge cases: cancelled night pulls, partial setup, mark over attended --------

test('cancelled night pulls fall through to unscheduled; a mark wins over the logs; former players only count what is known', async () => {
  const mon = recentMonday(Date.now());
  const tue = addDays(mon, 1);
  const monStart = zonedToUtc(mon, '20:00', TZ);
  const tueStart = zonedToUtc(tue, '20:00', TZ);
  const nowMs = tueStart + 6 * HOUR;
  const env = await makeEnv({ nowMs });
  try {
    const sid = 'sedge001';
    const monId = `${mon}-${sid}`;
    const tueId = `${tue}-${sid}`;
    const tueWeek = weekOf(tueStart);
    await postDoc(env.collab, ROSTER_TYPE, ROSTER_ID, [
      set(['players', P_ALICE], { name: 'Alice', role: 'healer', discordId: ALICE_ID, note: '', order: 1 }),
      set(['players', P_BOB], { name: 'Bob', role: 'tank', discordId: BOB_ID, note: '', order: 2 }),
      set(['players', 'pgone0002'], { name: 'Gone', role: 'melee', discordId: null, note: '', order: 3 }),
      set(['chars', 'halice001'], { player: P_ALICE, name: 'Alice', realm: "Zul'jin", class: 'PRIEST', spec: 256, status: 'main' }),
      set(['chars', 'hbob00001'], { player: P_BOB, name: 'Bob', realm: "Zul'jin", class: 'WARRIOR', spec: 73, status: 'main' }),
    ]);
    await postDoc(env.collab, CALENDAR_TYPE, CONFIG_ID, [
      set(['tz'], TZ),
      set(['schedules', sid], { days: [1, 2], start: '20:00', end: '23:30', difficultyId: 16, from: mon, until: null }),
      set(['cancelled', monId], { by: OFFICER, at: nowMs }),
      // Alice was in the pulls, but the officer's word wins (and keeps her pulls).
      set(['marks', tueId, P_ALICE], 'noshow'),
      // Former player (not in roster/team) has an officer mark on Tuesday.
      set(['marks', tueId, 'pgone0001'], 'excused'),
    ]);
    await postDoc(env.collab, SIGNUPS_TYPE, tueWeek, [
      set(['nights', tueId, P_ALICE], { status: 'present', by: OFFICER, at: nowMs }),
      set(['nights', tueId, P_BOB], { status: 'present', by: OFFICER, at: nowMs }),
      // Another former player answered Present and had no pulls: nothing to count.
      set(['nights', tueId, 'pgone0002'], { status: 'present', by: OFFICER, at: nowMs }),
    ]);
    await postDoc(env.collab, ROSTER_TYPE, ROSTER_ID, [{ op: 'del', path: ['players', 'pgone0002'] }]);

    // Pull during cancelled Monday -> falls through to an unscheduled night!
    await env.addPull(
      { id: 'p-can-1', encounterId: 3182, encounterName: "Belo'ren", difficultyId: 16, startedAt: monStart + 20 * MINUTE, duration: 150, result: 'wipe', reset: false, source: 'app' },
      [{ guid: 'Player-3674-0000A001', name: 'Alice', specId: 256 }],
    );
    await env.addPull(
      { id: 'p-part-1', encounterId: 3182, encounterName: "Belo'ren", difficultyId: 16, startedAt: tueStart + 15 * MINUTE, duration: 150, result: 'kill', reset: false, source: 'app' },
      [{ guid: 'Player-3674-0000A001', name: 'Alice', specId: 256 }],
    );
    await env.addPull(
      { id: 'p-part-2', encounterId: 3176, encounterName: 'Averzian', difficultyId: 16, startedAt: tueStart + 35 * MINUTE, duration: 160, result: 'wipe', reset: false, source: 'app' },
      [{ guid: 'Player-3674-0000A001', name: 'Alice', specId: 256 }],
    );

    const res = await env.get(`?from=${zonedToUtc(mon, '00:00', TZ)}&to=${zonedToUtc(addDays(tue, 1), '00:00', TZ)}`);
    assert.equal(res.status, 200);
    const { nights } = res.body;
    const cancelledMon = nights.find((n) => n.nightId === monId);
    const unschedMon = nights.find((n) => n.nightId === null && n.date === mon);
    const tueNight = nights.find((n) => n.nightId === tueId);

    assert.equal(cancelledMon.cancelled, true);
    assert.deepEqual(cancelledMon.players, {});
    assert.equal(cancelledMon.pulls, 0);

    assert.ok(unschedMon, 'pull during cancelled night falls through to unscheduled');
    assert.equal(unschedMon.pulls, 1);
    assert.deepEqual(Object.keys(unschedMon.players), [P_ALICE]);

    assert.deepEqual(tueNight.players[P_ALICE], { result: 'noshow', pulls: 2, status: 'present', marked: true });
    assert.deepEqual(tueNight.players[P_BOB], { result: 'attended', pulls: 0, status: 'present', marked: false });
    assert.equal(tueNight.players.pgone0002, undefined);
    // Nor are they listed while the night is running or still to come.
    for (const ms of [tueStart + HOUR, tueStart - HOUR]) {
      env.setNow(ms);
      // eslint-disable-next-line no-await-in-loop -- one clock at a time
      const early = await env.attendance.report(tueStart - HOUR, tueStart + HOUR);
      assert.equal(early.nights[0].nightId, tueId);
      assert.equal(early.nights[0].players[P_BOB].result, 'upcoming');
      assert.equal(early.nights[0].players.pgone0002, undefined);
    }
    assert.deepEqual(tueNight.players.pgone0001, { result: 'excused', pulls: 0, status: 'pending', marked: true });
  } finally {
    await env.cleanup();
  }
});

// ---- Review fixes: C1, C2, C3, C7, C9, C10 --------------------------------------

test('C1: back-to-back nights of different difficulty prefer matching difficulty over in-window', async () => {
  const mon = recentMonday(Date.now());
  const nowMs = zonedToUtc(addDays(mon, 1), '12:00', TZ);
  const env = await makeEnv({ nowMs });
  try {
    await postDoc(env.collab, ROSTER_TYPE, ROSTER_ID, [
      set(['players', P_ALICE], { name: 'Alice', role: 'healer', discordId: ALICE_ID, note: '', order: 1 }),
      set(['players', P_BOB], { name: 'Bob', role: 'tank', discordId: BOB_ID, note: '', order: 2 }),
      set(['chars', 'halice001'], { player: P_ALICE, name: 'Alice', realm: "Zul'jin", class: 'PRIEST', spec: 256, status: 'main' }),
      set(['chars', 'hbob00001'], { player: P_BOB, name: 'Bob', realm: "Zul'jin", class: 'WARRIOR', spec: 73, status: 'main' }),
    ]);
    await postDoc(env.collab, CALENDAR_TYPE, CONFIG_ID, [
      set(['tz'], TZ),
      set(['schedules', 'sheroic1'], { days: [1], start: '19:00', end: '20:30', difficultyId: 15, from: mon, until: null }),
      set(['schedules', 'smythic1'], { days: [1], start: '20:30', end: '23:30', difficultyId: 16, from: mon, until: null }),
    ]);

    // Direction 1: Heroic pull running 5 min over into Mythic's span (20:35) -> must match Heroic!
    await env.addPull(
      {
        id: 'p-c1-heroic-late',
        encounterId: 3182,
        encounterName: "Belo'ren",
        difficultyId: 15,
        startedAt: zonedToUtc(mon, '20:35', TZ),
        duration: 150,
        result: 'kill',
        reset: false,
        source: 'app',
      },
      [{ guid: 'Player-3674-0000A001', name: 'Alice', specId: 256 }],
    );
    // Direction 2: Mythic pull starting 5 min early inside Heroic's span (20:25) -> must match Mythic!
    await env.addPull(
      {
        id: 'p-c1-mythic-early',
        encounterId: 3176,
        encounterName: 'Averzian',
        difficultyId: 16,
        startedAt: zonedToUtc(mon, '20:25', TZ),
        duration: 180,
        result: 'wipe',
        reset: false,
        source: 'app',
      },
      [{ guid: 'Player-3674-0000B001', name: 'Bob', specId: 73 }],
    );

    const res = await env.get(`?from=${zonedToUtc(mon, '00:00', TZ)}&to=${zonedToUtc(addDays(mon, 1), '00:00', TZ)}`);
    assert.equal(res.status, 200);
    const heroic = res.body.nights.find((n) => n.nightId === `${mon}-sheroic1`);
    const mythic = res.body.nights.find((n) => n.nightId === `${mon}-smythic1`);
    assert.equal(heroic.pulls, 1);
    assert.equal(heroic.players[P_ALICE].result, 'attended');
    assert.equal(heroic.players[P_BOB].pulls, 0);
    assert.equal(mythic.pulls, 1);
    assert.equal(mythic.players[P_BOB].result, 'attended');
    assert.equal(mythic.players[P_ALICE].pulls, 0);
  } finally {
    await env.cleanup();
  }
});

test('C2 & C3: syncPulls never overwrites concurrent onReport, and prunes pulls removed from allPulls()', async () => {
  const mon = recentMonday(Date.now());
  const monStart = zonedToUtc(mon, '20:00', TZ);
  const nowMs = monStart + 6 * HOUR;
  const env = await makeEnv({ nowMs });
  try {
    await postDoc(env.collab, ROSTER_TYPE, ROSTER_ID, [
      set(['players', P_ALICE], { name: 'Alice', role: 'healer', discordId: ALICE_ID, note: '', order: 1 }),
      set(['players', P_BOB], { name: 'Bob', role: 'tank', discordId: BOB_ID, note: '', order: 2 }),
      set(['chars', 'halice001'], { player: P_ALICE, name: 'Alice', realm: "Zul'jin", class: 'PRIEST', spec: 256, status: 'main' }),
      set(['chars', 'hbob00001'], { player: P_BOB, name: 'Bob', realm: "Zul'jin", class: 'WARRIOR', spec: 73, status: 'main' }),
    ]);

    const pull = {
      id: 'p-race-1',
      encounterId: 3182,
      encounterName: "Belo'ren",
      difficultyId: 16,
      startedAt: monStart + 20 * MINUTE,
      duration: 180,
      result: 'wipe',
      reset: false,
      source: 'wcl',
    };
    await env.addPull(pull, [{ name: 'Alice', specId: 0 }]);

    // First sync caches WCL pull (Alice only).
    const first = await env.attendance.report(monStart - HOUR, monStart + 2 * HOUR);
    assert.equal(first.nights[0].players[P_ALICE].pulls, 1);
    assert.equal(first.nights[0].players[P_BOB], undefined);

    // Simulate WCL -> real log upgrade starting while disk still holds the old WCL report:
    // source changes so syncPulls queues a read; pause readFile mid-flight, then fire onReport with Bob!
    pull.source = 'app';
    const realReadFile = fsp.readFile;
    let releaseRead;
    const readStarted = new Promise((resolve) => {
      fsp.readFile = async (file, ...args) => {
        if (String(file).endsWith('p-race-1.json')) {
          resolve();
          await new Promise((r) => {
            releaseRead = r;
          });
        }
        return realReadFile.call(fsp, file, ...args);
      };
    });

    let afterRace;
    try {
      const inFlight = env.attendance.report(monStart - HOUR, monStart + 2 * HOUR);
      await readStarted;
      // onReport fires with fresh app-log players (Alice + Bob) before the stale disk read resolves.
      env.attendance.onReport(pull, {
        roster: [
          { guid: 'Player-3674-0000A001', name: 'Alice', specId: 256 },
          { guid: 'Player-3674-0000B001', name: 'Bob', specId: 73 },
        ],
      });
      fsp.readFile = realReadFile;
      releaseRead();
      afterRace = await inFlight;
    } finally {
      fsp.readFile = realReadFile;
      if (releaseRead) releaseRead();
    }
    assert.equal(afterRace.nights[0].players[P_ALICE].pulls, 1);
    assert.equal(afterRace.nights[0].players[P_BOB].pulls, 1, 'C2: stale sync read must not overwrite fresher onReport');
    // Subsequent requests still have Bob too.
    const nextReq = await env.attendance.report(monStart - HOUR, monStart + 2 * HOUR);
    assert.equal(nextReq.nights[0].players[P_BOB].pulls, 1);

    // C3: pull leaves allPulls() (e.g. failed re-analysis) -> pruned from index & no longer counted!
    env.pulls.length = 0;
    const afterPrune = await env.attendance.report(monStart - HOUR, monStart + 2 * HOUR);
    assert.deepEqual(afterPrune.nights, []);
  } finally {
    await env.cleanup();
  }
});

test('C7 & C9: in-progress night keeps 0-pull players upcoming until endAt + 90m; nameless unmatched reads Unknown', async () => {
  const mon = recentMonday(Date.now());
  const monStart = zonedToUtc(mon, '20:00', TZ);
  const monEnd = zonedToUtc(mon, '23:30', TZ);
  // 30 min into the raid (still in progress!).
  const env = await makeEnv({ nowMs: monStart + 30 * MINUTE });
  try {
    const sid = 'slive001';
    const monId = `${mon}-${sid}`;
    const monWeek = weekOf(monStart);
    await postDoc(env.collab, ROSTER_TYPE, ROSTER_ID, [
      set(['players', P_ALICE], { name: 'Alice', role: 'healer', discordId: ALICE_ID, note: '', order: 1 }),
      set(['players', P_BOB], { name: 'Bob', role: 'tank', discordId: BOB_ID, note: '', order: 2 }),
      set(['players', P_CARA], { name: 'Cara', role: 'melee', discordId: CARA_ID, note: '', order: 3 }),
      set(['chars', 'halice001'], { player: P_ALICE, name: 'Alice', realm: "Zul'jin", class: 'PRIEST', spec: 256, status: 'main' }),
    ]);
    await postDoc(env.collab, CALENDAR_TYPE, CONFIG_ID, [
      set(['tz'], TZ),
      set(['schedules', sid], { days: [1], start: '20:00', end: '23:30', difficultyId: 16, from: mon, until: null }),
      set(['marks', monId, P_CARA], 'excused'),
    ]);
    await postDoc(env.collab, SIGNUPS_TYPE, monWeek, [
      set(['nights', monId, P_ALICE], { status: 'present', by: OFFICER, at: monStart - HOUR }),
      set(['nights', monId, P_BOB], { status: 'present', by: OFFICER, at: monStart - HOUR }),
    ]);
    await env.addPull(
      {
        id: 'p-live-1',
        encounterId: 3182,
        encounterName: "Belo'ren",
        difficultyId: 16,
        startedAt: monStart + 10 * MINUTE,
        duration: 150,
        result: 'wipe',
        reset: false,
        source: 'app',
      },
      [
        { guid: 'Player-3674-0000A001', name: 'Alice', specId: 256 },
        { guid: 'Player-3674-0000DEAD', name: '', specId: 71 },
      ],
    );

    const live = await env.attendance.report(monStart - HOUR, monEnd + 2 * HOUR);
    const nLive = live.nights[0];
    assert.equal(nLive.players[P_ALICE].result, 'attended');
    assert.equal(nLive.players[P_BOB].result, 'upcoming', 'C7: not decided while the raid is still running');
    assert.equal(nLive.players[P_CARA].result, 'excused', 'officer mark still applies during running night');
    assert.equal(nLive.players[P_CARA].marked, true);
    assert.deepEqual(nLive.unmatched, [{ name: 'Unknown', pulls: 1, ambiguous: false }]);

    // Once past endAt + 90m, Bob was there (on the bench).
    env.setNow(monEnd + 91 * MINUTE);
    const after = await env.attendance.report(monStart - HOUR, monEnd + 2 * HOUR);
    assert.equal(after.nights[0].players[P_BOB].result, 'attended');
  } finally {
    await env.cleanup();
  }
});

test('C10: schedule split (until + new schedule), one-off extra night, and flex Mythic 233 via real pulldesk', async () => {
  const mon = recentMonday(Date.now());
  const tue = addDays(mon, 1);
  const thu = addDays(mon, 3);
  const nowMs = zonedToUtc(addDays(thu, 1), '12:00', TZ);
  const env = await makeEnv({ nowMs });
  try {
    await postDoc(env.collab, ROSTER_TYPE, ROSTER_ID, [
      set(['players', P_ALICE], { name: 'Alice', role: 'healer', discordId: ALICE_ID, note: '', order: 1 }),
      set(['chars', 'halice001'], { player: P_ALICE, name: 'Alice', realm: "Zul'jin", class: 'PRIEST', spec: 256, status: 'main' }),
    ]);
    // Old schedule ended Monday; new schedule starts Tuesday at 21:00; one-off extra night on Thursday.
    const extraId = `${thu}-xbonus01`;
    await postDoc(env.collab, CALENDAR_TYPE, CONFIG_ID, [
      set(['tz'], TZ),
      set(['schedules', 'sold0001'], { days: [1, 2], start: '20:00', end: '23:00', difficultyId: 16, from: mon, until: mon }),
      set(['schedules', 'snew0001'], { days: [1, 2], start: '21:00', end: '23:30', difficultyId: 16, from: tue, until: null }),
      set(['extra', extraId], { date: thu, start: '19:30', end: '22:00', difficultyId: 15, title: 'Farm' }),
    ]);
    await env.addPull(
      { id: 'p-old-mon', encounterId: 3182, encounterName: "Belo'ren", difficultyId: 16, startedAt: zonedToUtc(mon, '20:15', TZ), duration: 150, result: 'kill', reset: false, source: 'app' },
      [{ guid: 'Player-3674-0000A001', name: 'Alice', specId: 256 }],
    );
    await env.addPull(
      { id: 'p-new-tue', encounterId: 3176, encounterName: 'Averzian', difficultyId: 233, startedAt: zonedToUtc(tue, '21:15', TZ), duration: 150, result: 'kill', reset: false, source: 'app' },
      [{ guid: 'Player-3674-0000A001', name: 'Alice', specId: 256 }],
    );
    await env.addPull(
      { id: 'p-extra-thu', encounterId: 3182, encounterName: "Belo'ren", difficultyId: 15, startedAt: zonedToUtc(thu, '20:00', TZ), duration: 120, result: 'kill', reset: false, source: 'app' },
      [{ guid: 'Player-3674-0000A001', name: 'Alice', specId: 256 }],
    );

    const res = await env.get(`?from=${zonedToUtc(mon, '00:00', TZ)}&to=${zonedToUtc(addDays(thu, 1), '00:00', TZ)}`);
    assert.equal(res.status, 200);
    assert.deepEqual(
      res.body.nights.map((n) => [n.nightId, n.pulls, n.difficultyId]),
      [
        [`${mon}-sold0001`, 1, 16],
        [`${tue}-snew0001`, 1, 16],
        [extraId, 1, 15],
      ],
    );
    assert.ok(res.body.nights.every((n) => n.players[P_ALICE].result === 'attended'));
  } finally {
    await env.cleanup();
  }

  // Real pulldesk with flex Mythic 233: allPulls() & onReport normalize 233 -> 16.
  const storage = await fsp.mkdtemp(path.join(os.tmpdir(), 'rf-att-233-'));
  const lines = fs.readFileSync(path.join(here, '../tests/logs/retail/beloren_boss_hp.txt'), 'utf8').split('\n');
  const start = lines.findIndex((l) => l.includes('  ENCOUNTER_START,'));
  const end = lines.findIndex((l) => l.includes('  ENCOUNTER_END,'));
  const gz = zlib.gzipSync(`${lines.slice(start, end + 1).join('\n')}\n`);
  const pullStartedAt = Date.now() - 2 * HOUR;
  const collab = createCollab({ storage, can: async () => true, charactersOf: () => [], sweepMs: 3600000, log: () => {} });
  registerRosterTypes(collab);
  registerCalendarTypes(collab);
  let att;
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
    onReport: (p, r) => att.onReport(p, r),
  });
  att = createAttendance({ storage, collab, pullDesk: () => desk, log: () => {} });
  try {
    await desk.ready();
    const callDesk = async (method, rest, body) => {
      const req = body instanceof Buffer ? Object.assign(Readable.from([body]), { method }) : { method, body };
      Object.assign(req, { cloudUserId: '1', cloudUserName: 'Raider1' });
      const res = { writeHead(s) { this.status = s; }, end(d) { this.raw = d; } };
      await desk.handle(req, res, rest, new URL('http://x/'));
      return res;
    };
    const claim = await callDesk('POST', ['backfill'], {
      encounterId: 3182,
      encounterName: "Belo'ren, Child of Al'ar",
      difficultyId: 233,
      startedAt: pullStartedAt,
      duration: 172,
      result: false,
      bossPercent: 61,
    });
    const put = await callDesk('PUT', ['pulls', claim.body.pullId, 'log'], gz);
    assert.equal(put.body?.status, 'ready');
    assert.equal(desk.allPulls()[0].difficultyId, 16);
    const out = await att.report(pullStartedAt - HOUR, Date.now());
    assert.equal(out.nights[0].difficultyId, 16);
  } finally {
    await att.close();
    await desk.idle();
    await desk.close();
    await collab.flush();
    await fsp.rm(storage, { recursive: true, force: true });
  }
});

// ---- Clock 120 days ahead --------------------------------------------------------

test('attendance works identically with the clock 120 days ahead', async () => {
  const futureNow = Date.now() + 120 * DAY;
  const mon = recentMonday(futureNow);
  const monStart = zonedToUtc(mon, '20:00', TZ);
  const env = await makeEnv({ nowMs: monStart + 5 * HOUR });
  try {
    await postDoc(env.collab, ROSTER_TYPE, ROSTER_ID, [
      set(['players', P_ALICE], { name: 'Alice', role: 'healer', discordId: ALICE_ID, note: '', order: 1 }),
      set(['chars', 'halice001'], { player: P_ALICE, name: 'Alice', realm: "Zul'jin", class: 'PRIEST', spec: 256, status: 'main' }),
    ]);
    await postDoc(env.collab, CALENDAR_TYPE, CONFIG_ID, [
      set(['tz'], TZ),
      set(['schedules', 'sfut0001'], { days: [1], start: '20:00', end: '23:30', difficultyId: 16, from: mon, until: null }),
    ]);
    await env.addPull(
      {
        id: 'p-fut-1',
        encounterId: 3182,
        encounterName: "Belo'ren",
        difficultyId: 16,
        startedAt: monStart + 20 * MINUTE,
        duration: 180,
        result: 'kill',
        reset: false,
        source: 'app',
      },
      [{ guid: 'Player-1-A', name: 'Alice', specId: 256 }],
    );

    const res = await env.get(`?from=${monStart - HOUR}&to=${monStart + 10 * DAY}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.computedAt, monStart + 5 * HOUR);
    assert.equal(res.body.nights[0].players[P_ALICE].result, 'attended');
    assert.equal(res.body.nights[1].players[P_ALICE].result, 'upcoming');
  } finally {
    await env.cleanup();
  }
});
