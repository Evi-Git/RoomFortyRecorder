import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCollab } from './collab.mjs';
import { registerRosterTypes } from './roster.mjs';
import {
  CALENDAR_TYPE,
  SIGNUPS_TYPE,
  registerCalendarTypes,
  validateCalendarOp,
  validateSignupsOp,
  nightsBetween,
  nightById,
  statusFor,
  zonedToUtc,
  timeZoneOk,
} from './calendar.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rf-calendar-'));
const set = (p, value) => ({ op: 'set', path: p, value });
const del = (p) => ({ op: 'del', path: p });

const OFFICER = '10000000001';
const EVI = '10000000002';
const BOB = '10000000003';
const ids = { officer: OFFICER, evi: EVI, bob: BOB, denied: '10000000009' };
const caps = {
  officer: ['rosterView', 'rosterEdit', 'calendarView', 'calendarEdit'],
  evi: ['rosterView', 'calendarView'],
  bob: ['rosterView', 'calendarView'],
  denied: ['rosterView'],
};
const who = (name) => ({ discordId: ids[name], userName: name, owner: false });
const can = async (person, key) => (caps[person.userName] ?? []).includes(key);
const json = (res, status, body) => {
  res.status = status;
  res.body = body;
};
const readBody = async (req) => req.body ?? {};

const rm40 = { days: [1, 2, 3], start: '20:00', end: '23:30', difficultyId: 16, from: '2026-11-01', until: null };
const T = (s) => Date.parse(s);

const makeCollab = (now) => {
  const collab = createCollab({ storage: tmp(), can, charactersOf: () => [], sweepMs: 3600000, log: () => {}, now });
  registerRosterTypes(collab);
  registerCalendarTypes(collab);
  return collab;
};
let opCounter = 0;
const post = async (collab, user, type, id, ops) => {
  const res = {};
  opCounter += 1;
  await collab.handle({ method: 'POST', url: '/x', body: { opId: `op-${opCounter}`, ops } }, res, [type, id, 'ops'], {
    readBody,
    json,
    fail: () => {},
    person: who(user),
  });
  return res;
};
const get = async (collab, user, type, id) => {
  const res = {};
  await collab.handle({ method: 'GET', url: '/x' }, res, [type, id], { readBody, json, fail: () => {}, person: who(user) });
  return res;
};

/** A guild with Evi's card (pevi0001), Bob's (pbob0001) and an unclaimed card (pnone001), and the RM40 schedule. */
const seeded = async (now) => {
  const collab = makeCollab(now);
  const card = (name, discordId, order) => ({ name, role: 'healer', discordId, note: '', order });
  assert.equal(
    (
      await post(collab, 'officer', 'roster', 'team', [
        set(['players', 'pevi0001'], card('Evi', EVI, 1)),
        set(['players', 'pbob0001'], card('Bob', BOB, 2)),
        set(['players', 'pnone001'], card('Nobody', null, 3)),
      ])
    ).status,
    200,
  );
  assert.equal((await post(collab, 'officer', CALENDAR_TYPE, 'config', [set(['schedules', 'sroom4001'], rm40)])).status, 200);
  return collab;
};
const answer = (by, status = 'present', extra = {}) => ({ status, by, at: 1, ...extra });

test('nightsBetween gives the nights in tests/calendar/nights.json (the app checks the same file)', () => {
  const fixture = JSON.parse(fs.readFileSync(path.join(here, '../tests/calendar/nights.json'), 'utf8'));
  assert.ok(fixture.cases.length >= 8);
  for (const c of fixture.cases) {
    const got = nightsBetween(c.config, T(c.from), T(c.to)).map((n) => ({
      ...n,
      startAt: new Date(n.startAt).toISOString(),
      endAt: new Date(n.endAt).toISOString(),
    }));
    assert.deepEqual(got, c.nights, c.name);
  }
});

test('zonedToUtc: DST gaps and repeats, and time zone names', () => {
  // 2:30 AM on Mar 14, 2027 doesn't exist in New York: it reads as 3:30 AM EDT.
  assert.equal(new Date(zonedToUtc('2027-03-14', '02:30', 'America/New_York')).toISOString(), '2027-03-14T07:30:00.000Z');
  // 1:30 AM on Nov 1, 2026 happens twice: the first (EDT) one.
  assert.equal(new Date(zonedToUtc('2026-11-01', '01:30', 'America/New_York')).toISOString(), '2026-11-01T05:30:00.000Z');
  assert.equal(timeZoneOk('America/New_York'), true);
  assert.equal(timeZoneOk('Mars/Olympus'), false);
  assert.equal(timeZoneOk(''), false);
  assert.equal(timeZoneOk(42), false);
});

test('nightById finds schedule and one-off nights; statusFor: answer, then time away, then pending', () => {
  const config = {
    tz: 'America/New_York',
    schedules: { sroom4001: rm40 },
    extra: { '2026-12-12-xfarm0001': { date: '2026-12-12', start: '14:00', end: '16:00', difficultyId: 15 } },
  };
  const monday = nightById(config, '2026-12-07-sroom4001');
  assert.equal(monday.week, '2026-12-01');
  assert.equal(nightById(config, '2026-12-12-xfarm0001').difficultyId, 15);
  assert.equal(nightById(config, '2026-12-11-sroom4001'), null, 'Friday is not a raid day');
  assert.equal(nightById(config, '2026-02-30-sroom4001'), null);
  assert.equal(nightById(config, 'junk'), null);

  const signups = { nights: { [monday.id]: { pevi0001: { status: 'late', note: 'work', by: EVI, at: 1 } } } };
  const away = { away: { aaway0001: { pid: 'pevi0001', from: '2026-12-01', to: '2026-12-31', note: 'holidays', by: EVI }, aaway0002: { pid: 'pbob0001', from: '2026-12-07', to: '2026-12-07', by: BOB } } };
  assert.deepEqual(statusFor(monday, 'pevi0001', signups, away), { status: 'late', note: 'work', away: false }, 'an answer beats time away');
  assert.deepEqual(statusFor(monday, 'pbob0001', signups, away), { status: 'absent', note: '', away: true });
  assert.deepEqual(statusFor(nightById(config, '2026-12-08-sroom4001'), 'pbob0001', signups, away), { status: 'pending', note: '', away: false });
  assert.deepEqual(statusFor(monday, 'pnone001', {}, {}), { status: 'pending', note: '', away: false });
});

test('validate: calendar/config, calendar/away and signups ops', () => {
  const okConfig = [
    set(['tz'], 'Europe/Berlin'), del(['tz']), set(['schedules', 'sroom4001'], rm40), set(['schedules', 'sroom4001', 'until'], '2026-12-08'),
    set(['schedules', 'sroom4001', 'until'], null), set(['schedules', 'sroom4001', 'title'], 'Mythic'), del(['schedules', 'sroom4001', 'title']),
    del(['schedules', 'sroom4001']), set(['extra', '2026-12-12-xfarm0001'], { date: '2026-12-12', start: '14:00', end: '16:00', difficultyId: 15, title: 'Farm' }),
    del(['extra', '2026-12-12-xfarm0001']), set(['cancelled', '2026-12-14-sroom4001'], { by: OFFICER, at: 5, note: 'Holiday' }), del(['cancelled', '2026-12-14-sroom4001']),
    set(['marks', '2026-12-14-sroom4001', 'pevi0001'], 'benched'), set(['marks', '2026-12-14-sroom4001', 'pevi0001'], 'noshow'), del(['marks', '2026-12-14-sroom4001', 'pevi0001']), del(['marks', '2026-12-14-sroom4001']),
  ];
  for (const op of okConfig) assert.equal(validateCalendarOp(op, 'config'), true, JSON.stringify(op));
  const badConfig = [
    set(['tz'], 'Mars/Olympus'), set(['schedules', 'sroom4001'], { ...rm40, days: [7] }), set(['schedules', 'sroom4001'], { ...rm40, days: [] }),
    set(['schedules', 'sroom4001'], { ...rm40, days: [1, 1] }), set(['schedules', 'sroom4001'], { ...rm40, start: '8pm' }),
    set(['schedules', 'sroom4001'], { ...rm40, difficultyId: 23 }), set(['schedules', 'sroom4001'], { ...rm40, until: '2026-10-01' }),
    set(['schedules', 'sroom4001'], { ...rm40, extra: 1 }), set(['schedules', 'sroom4001', 'start'], '19:00'), set(['schedules', 'sroom4001', 'days'], [2]),
    set(['schedules', '__proto__'], rm40), set(['schedules', 'x'], rm40), set(['extra', '2026-12-13-xfarm0001'], { date: '2026-12-12', start: '14:00', end: '16:00', difficultyId: 15 }),
    set(['extra', '2026-12-12-sroom4001'], { date: '2026-12-12', start: '14:00', end: '16:00', difficultyId: 15 }),
    set(['cancelled', '2026-12-14-sroom4001'], { by: 'x', at: 1 }), set(['cancelled', 'junk'], { by: OFFICER, at: 1 }),
    set(['marks', '2026-12-14-sroom4001', 'pevi0001'], 'late'), set(['marks', '2026-12-14-sroom4001'], {}), set(['other'], 1),
    { op: 'inc', path: ['schedules', 'sroom4001', 'difficultyId'], by: 1 }, set(['schedules', 'sroom4001', 'title'], 'x'.repeat(41)),
    set(['away', 'aaway0001'], { pid: 'pevi0001', from: '2026-12-01', to: '2026-12-02', by: EVI }),
  ];
  for (const op of badConfig) assert.notEqual(validateCalendarOp(op, 'config'), true, JSON.stringify(op));

  const away = { pid: 'pevi0001', from: '2026-12-01', to: '2026-12-02', by: EVI };
  assert.equal(validateCalendarOp(set(['away', 'aaway0001'], away), 'away'), true);
  assert.equal(validateCalendarOp(set(['away', 'aaway0001'], { ...away, note: 'trip' }), 'away'), true);
  assert.equal(validateCalendarOp(del(['away', 'aaway0001']), 'away'), true);
  for (const bad of [{ ...away, to: '2026-11-30' }, { ...away, to: '2027-06-30' }, { ...away, pid: 'x' }, { ...away, by: undefined }, { ...away, note: 'n'.repeat(121) }]) {
    assert.notEqual(validateCalendarOp(set(['away', 'aaway0001'], bad), 'away'), true, JSON.stringify(bad));
  }
  assert.notEqual(validateCalendarOp(set(['away', 'aaway0001', 'to'], '2026-12-03'), 'away'), true);
  assert.notEqual(validateCalendarOp(set(['tz'], 'UTC'), 'away'), true);
  assert.notEqual(validateCalendarOp(set(['tz'], 'UTC'), 'other'), true);

  assert.equal(validateSignupsOp(set(['nights', '2026-12-07-sroom4001', 'pevi0001'], answer(EVI, 'tentative', { note: 'maybe' }))), true);
  assert.equal(validateSignupsOp(del(['nights', '2026-12-07-sroom4001', 'pevi0001'])), true);
  for (const op of [
    set(['nights', '2026-12-07-sroom4001', 'pevi0001'], answer(EVI, 'pending')), set(['nights', '2026-12-07-sroom4001', 'pevi0001'], { status: 'present' }),
    set(['nights', '2026-12-07-sroom4001', 'pevi0001', 'status'], 'late'), set(['nights', '2026-12-07-sroom4001'], {}), del(['nights', '2026-12-07-sroom4001']),
    set(['nights', 'junk', 'pevi0001'], answer(EVI)), set(['nights', '2026-12-07-sroom4001', '__proto__'], answer(EVI)),
    set(['nights', '2026-12-07-sroom4001', 'pevi0001'], { ...answer(EVI), extra: 1 }),
  ]) {
    assert.notEqual(validateSignupsOp(op), true, JSON.stringify(op));
  }
});

test('config: officers only; everyone with calendarView reads it; a rank without it reads nothing', async () => {
  const collab = await seeded(() => T('2026-12-05T12:00:00Z'));
  assert.equal((await post(collab, 'evi', CALENDAR_TYPE, 'config', [set(['tz'], 'Europe/Berlin')])).status, 403);
  assert.equal((await post(collab, 'officer', CALENDAR_TYPE, 'config', [set(['tz'], 'Europe/Berlin')])).status, 200);
  assert.equal((await get(collab, 'evi', CALENDAR_TYPE, 'config')).body.data.tz, 'Europe/Berlin');
  assert.notEqual((await get(collab, 'denied', CALENDAR_TYPE, 'config')).status, 200);
  assert.notEqual((await get(collab, 'denied', SIGNUPS_TYPE, '2026-12-01')).status, 200);
  assert.notEqual((await get(collab, 'evi', CALENDAR_TYPE, 'other')).status, 200);
  assert.notEqual((await get(collab, 'evi', SIGNUPS_TYPE, '2026-12-02')).status, 200, 'a week id is a Tuesday');
  // Cancelling names who did it.
  assert.equal((await post(collab, 'officer', CALENDAR_TYPE, 'config', [set(['cancelled', '2026-12-14-sroom4001'], { by: EVI, at: 1 })])).status, 403);
  assert.equal((await post(collab, 'officer', CALENDAR_TYPE, 'config', [set(['cancelled', '2026-12-14-sroom4001'], { by: OFFICER, at: 1 })])).status, 200);
  // A bad shape is a 400.
  assert.equal((await post(collab, 'officer', CALENDAR_TYPE, 'config', [set(['schedules', 'sroom4001', 'start'], '19:00')])).status, 400);
});

test('signups: raiders answer only for their own card, before the night starts; officers answer for anyone', async () => {
  let now = T('2026-12-07T20:00:00Z'); // Monday 3 PM ET; the Monday raid starts at 8 PM ET (01:00Z)
  const collab = await seeded(() => now);
  const monday = '2026-12-07-sroom4001';
  const week = '2026-12-01'; // Monday is in the raid week that started the Tuesday before
  const S = (user, ops, w = week) => post(collab, user, SIGNUPS_TYPE, w, ops);

  assert.equal((await S('evi', [set(['nights', monday, 'pevi0001'], answer(EVI, 'late', { note: 'work' }))])).status, 200);
  assert.equal((await S('evi', [set(['nights', monday, 'pbob0001'], answer(EVI))])).status, 403, "not someone else's card");
  assert.equal((await S('evi', [set(['nights', monday, 'pnone001'], answer(EVI))])).status, 403, 'not an unclaimed card');
  assert.equal((await S('evi', [set(['nights', monday, 'pevi0001'], answer(BOB))])).status, 403, 'by must be me');
  assert.equal((await S('evi', [set(['nights', monday, 'pevi0001'], answer(EVI))], '2026-12-08')).status, 403, 'wrong week');
  assert.equal((await S('evi', [set(['nights', '2026-12-11-sroom4001', 'pevi0001'], answer(EVI))], '2026-12-08')).status, 403, 'not a raid night');
  assert.equal((await S('denied', [set(['nights', monday, 'pevi0001'], answer(ids.denied))])).status, 403);
  assert.equal((await S('officer', [set(['nights', monday, 'pnone001'], answer(OFFICER, 'absent'))])).status, 200, 'officer answers for an unclaimed card');
  assert.equal((await S('officer', [set(['nights', monday, 'pghost01'], answer(OFFICER))])).status, 403, 'not on the roster');

  // A member without a card is told to claim one.
  caps.carl = ['calendarView'];
  ids.carl = '10000000004';
  const noCard = await S('carl', [set(['nights', monday, 'pevi0001'], answer(ids.carl))]);
  assert.equal(noCard.status, 403);
  assert.match(noCard.body?.error ?? JSON.stringify(noCard.body), /Claim your spot/);
  delete caps.carl;

  // The night starts: Evi can't change her answer any more; an officer can.
  now = T('2026-12-08T01:00:00Z');
  assert.equal((await S('evi', [del(['nights', monday, 'pevi0001'])])).status, 403);
  assert.equal((await S('officer', [set(['nights', monday, 'pevi0001'], answer(OFFICER, 'present'))])).status, 200);
  const doc = (await get(collab, 'evi', SIGNUPS_TYPE, week)).body.data;
  assert.equal(doc.nights[monday].pevi0001.status, 'present');
  assert.equal(doc.nights[monday].pnone001.status, 'absent');
});

test('signups: a cancelled night refuses raiders; an ended schedule keeps old nights and officers can still clear them', async () => {
  const now = T('2026-12-05T12:00:00Z');
  const collab = await seeded(() => now);
  const mon14 = '2026-12-14-sroom4001';
  assert.equal((await post(collab, 'officer', CALENDAR_TYPE, 'config', [set(['cancelled', mon14], { by: OFFICER, at: 1 })])).status, 200);
  assert.equal((await post(collab, 'evi', SIGNUPS_TYPE, '2026-12-08', [set(['nights', mon14, 'pevi0001'], answer(EVI))])).status, 403);
  // Wednesday Dec 9 answered, then the schedule ends Dec 8: the answer can be removed by an officer only.
  const wed9 = '2026-12-09-sroom4001';
  assert.equal((await post(collab, 'evi', SIGNUPS_TYPE, '2026-12-08', [set(['nights', wed9, 'pevi0001'], answer(EVI))])).status, 200);
  assert.equal((await post(collab, 'officer', CALENDAR_TYPE, 'config', [set(['schedules', 'sroom4001', 'until'], '2026-12-08')])).status, 200);
  assert.equal((await post(collab, 'evi', SIGNUPS_TYPE, '2026-12-08', [del(['nights', wed9, 'pevi0001'])])).status, 403);
  assert.equal((await post(collab, 'officer', SIGNUPS_TYPE, '2026-12-08', [del(['nights', wed9, 'pevi0001'])])).status, 200);
});

test('signups: too far ahead is refused', async () => {
  const collab = await seeded(() => T('2026-12-05T12:00:00Z'));
  const far = '2027-07-05-sroom4001'; // a Monday ~30 weeks out
  assert.equal((await post(collab, 'officer', SIGNUPS_TYPE, '2027-06-29', [set(['nights', far, 'pevi0001'], answer(OFFICER))])).status, 403);
});

test('away: raiders add and remove only their own; officers anyone on the roster', async () => {
  const collab = await seeded(() => T('2026-12-05T12:00:00Z'));
  const A = (user, ops) => post(collab, user, CALENDAR_TYPE, 'away', ops);
  const mine = { pid: 'pevi0001', from: '2026-12-20', to: '2027-01-02', note: 'Holidays', by: EVI };
  assert.equal((await A('evi', [set(['away', 'aevi00001'], mine)])).status, 200);
  assert.equal((await A('bob', [del(['away', 'aevi00001'])])).status, 403);
  assert.equal((await A('bob', [set(['away', 'aevi00001'], { ...mine, pid: 'pbob0001', by: BOB })])).status, 403, "can't take over Evi's entry");
  assert.equal((await A('evi', [set(['away', 'aevi00002'], { ...mine, pid: 'pbob0001' })])).status, 403);
  assert.equal((await A('officer', [set(['away', 'anone0001'], { ...mine, pid: 'pnone001', by: OFFICER })])).status, 200);
  assert.equal((await A('officer', [set(['away', 'aghost001'], { ...mine, pid: 'pghost01', by: OFFICER })])).status, 403);
  assert.equal((await A('evi', [del(['away', 'aevi00001'])])).status, 200);
  assert.equal((await A('denied', [set(['away', 'ax0000001'], { ...mine, by: ids.denied })])).status, 403);
});

// ---- Review fixes (R1–R3, R15) ------------------------------------------------

test('R1: raiders cannot add time away that starts before today, or remove one that started', async () => {
  let now = T('2026-12-10T17:00:00Z'); // Thursday Dec 10, noon ET
  const collab = await seeded(() => now);
  const A = (user, ops) => post(collab, user, CALENDAR_TYPE, 'away', ops);
  const entry = (from, to) => ({ pid: 'pevi0001', from, to, by: EVI });
  // Past nights she never answered would turn from "no answer" into "excused".
  assert.equal((await A('evi', [set(['away', 'aevi00001'], entry('2026-12-07', '2026-12-12'))])).status, 403);
  assert.equal((await A('evi', [set(['away', 'aevi00001'], entry('2026-12-10', '2026-12-12'))])).status, 200, 'today is fine');
  now = T('2026-12-12T17:00:00Z'); // it has started
  assert.equal((await A('evi', [del(['away', 'aevi00001'])])).status, 403, 'removing would un-excuse past nights');
  assert.equal((await A('evi', [set(['away', 'aevi00001'], entry('2026-12-08', '2026-12-12'))])).status, 403, 'start moved earlier');
  const early = await A('evi', [set(['away', 'aevi00001'], entry('2026-12-10', '2026-12-10'))]);
  assert.match(JSON.stringify(early.body), /change when it ends, Dec 11 at the earliest/);
  assert.equal((await A('evi', [set(['away', 'aevi00001'], entry('2026-12-10', '2026-12-11'))])).status, 200, 'back early: ends yesterday');
  assert.equal((await A('evi', [set(['away', 'aevi00001'], entry('2026-12-10', '2026-12-10'))])).status, 403, 'not before yesterday');
  // Officers fix history.
  assert.equal((await A('officer', [set(['away', 'aevi00002'], { ...entry('2026-12-01', '2026-12-02'), by: OFFICER })])).status, 200);
  assert.equal((await A('officer', [del(['away', 'aevi00001'])])).status, 200);
});

test('R2: one raider cannot fill time away for everyone (20 upcoming entries each)', async () => {
  const collab = await seeded(() => T('2026-12-05T17:00:00Z'));
  const A = (user, ops) => post(collab, user, CALENDAR_TYPE, 'away', ops);
  const ops = Array.from({ length: 20 }, (_, i) =>
    set(['away', `aevi${String(i).padStart(5, '0')}`], { pid: 'pevi0001', from: '2026-12-20', to: '2026-12-21', by: EVI }),
  );
  assert.equal((await A('evi', ops)).status, 200);
  assert.equal((await A('evi', [set(['away', 'aevi99999'], { pid: 'pevi0001', from: '2026-12-22', to: '2026-12-23', by: EVI })])).status, 403);
  assert.equal((await A('bob', [set(['away', 'abob00001'], { pid: 'pbob0001', from: '2026-12-22', to: '2026-12-23', by: BOB })])).status, 200, 'Bob still can');
});

test('R3: ended schedules do not count toward the 20 running schedules', async () => {
  const collab = await seeded(() => T('2026-12-05T17:00:00Z'));
  const C = (ops) => post(collab, 'officer', CALENDAR_TYPE, 'config', ops);
  // 25 edits, one a day in November: each ends the old schedule and starts a new one the next day.
  let sid = 'sroom4001';
  for (let i = 0; i < 25; i += 1) {
    const next = `sedit${String(i).padStart(4, '0')}`;
    const day = (d) => `2026-11-${String(d).padStart(2, '0')}`;
    const res = await C([set(['schedules', sid, 'until'], day(i + 1)), set(['schedules', next], { ...rm40, from: day(i + 2) })]);
    assert.equal(res.status, 200, `edit ${i + 1}`);
    sid = next;
  }
  // 20 running schedules is still the cap.
  const running = Array.from({ length: 19 }, (_, i) => set(['schedules', `srun${String(i).padStart(5, '0')}`], { ...rm40, days: [4], from: '2026-12-10' }));
  assert.equal((await C(running)).status, 200);
  const tooMany = await C([set(['schedules', 'srun99999'], { ...rm40, days: [5], from: '2026-12-10' })]);
  assert.equal(tooMany.status, 403);
  assert.match(JSON.stringify(tooMany.body), /running schedules/);
  // Reopening an ended one counts too.
  assert.equal((await C([set(['schedules', 'sroom4001', 'until'], null)])).status, 403);
});

test('R15: caps on one-off nights count the last year and later only', async () => {
  const collab = await seeded(() => T('2028-06-01T17:00:00Z'));
  const C = (ops) => post(collab, 'officer', CALENDAR_TYPE, 'config', ops);
  const old = Array.from({ length: 200 }, (_, i) => {
    const date = new Date(Date.UTC(2026, 0, 1) + i * 86400000).toISOString().slice(0, 10);
    return set(['extra', `${date}-xold${String(i).padStart(5, '0')}`], { date, start: '14:00', end: '16:00', difficultyId: 15 });
  });
  for (let i = 0; i < old.length; i += 50) assert.equal((await C(old.slice(i, i + 50))).status, 200);
  assert.equal((await C([set(['extra', '2028-06-10-xnew00001'], { date: '2028-06-10', start: '14:00', end: '16:00', difficultyId: 15 })])).status, 200);
});

test('R14: calendarView only counts with rosterView', async () => {
  const { createPermissions } = await import('./permissions.mjs');
  const storage = fs.mkdtempSync(path.join(os.tmpdir(), 'perm-cal-'));
  fs.writeFileSync(
    path.join(storage, 'permissions.json'),
    JSON.stringify({
      version: 2,
      capsLevel: 4,
      buckets: [{ id: 'raider', name: 'Raider', rank: 1, grants: ['planView', 'calendarView', 'calendarEdit'] }],
      roleMap: { raider: 'raider' },
      grantOnly: {},
      updatedAt: 1,
      updatedBy: 'Evi',
    }),
  );
  const perms = createPermissions({
    storage,
    env: { GUILD_CLOUD_OWNER_IDS: '99999', GUILD_CLOUD_DISCORD_ALLOWED_ROLES: 'raider' },
    memberRoleNames: async () => ['raider'],
  });
  assert.equal(await perms.canUser('1', 'calendarView'), false);
  assert.equal(await perms.canUser('1', 'calendarEdit'), false);
});

// ---- Neon's review of #259 (N1, N4, N5, N15) ----------------------------------

test('N1: raiders cannot stretch an ended time away back over past nights, or past the 20-entry cap', async () => {
  let now = T('2026-11-02T17:00:00Z');
  const collab = await seeded(() => now);
  const A = (user, ops) => post(collab, user, CALENDAR_TYPE, 'away', ops);
  const entry = (from, to) => ({ pid: 'pevi0001', from, to, by: EVI });
  assert.equal((await A('evi', [set(['away', 'aevi00001'], entry('2026-11-02', '2026-11-03'))])).status, 200);
  now = T('2026-12-10T17:00:00Z'); // a month later: it ended Nov 3
  const stretched = await A('evi', [set(['away', 'aevi00001'], entry('2026-11-02', '2026-12-09'))]);
  assert.equal(stretched.status, 403, 'would excuse every November night she missed');
  assert.match(JSON.stringify(stretched.body), /ended/);
  assert.equal((await A('evi', [set(['away', 'aevi00001'], entry('2026-11-02', '2026-12-20'))])).status, 403, 'into the future too');
  // The cap counts entries still running; an ended one can't be revived to get past it.
  const ops = Array.from({ length: 20 }, (_, i) =>
    set(['away', `aevi${String(i + 10).padStart(5, '0')}`], entry('2026-12-20', '2026-12-21')),
  );
  assert.equal((await A('evi', ops)).status, 200);
  assert.equal((await A('evi', [set(['away', 'aevi00001'], entry('2026-11-02', '2026-12-25'))])).status, 403);
  // Officers still can.
  assert.equal((await A('officer', [set(['away', 'aevi00001'], { ...entry('2026-11-02', '2026-11-30'), by: OFFICER })])).status, 200);
});

test('N5: once tonight\'s raid has started, raiders cannot add or remove time away covering tonight', async () => {
  // RM40 raids Tuesday Dec 8, 8:00 PM ET (01:00Z Dec 9).
  let now = T('2026-12-08T22:00:00Z'); // 5 PM ET, before the raid
  const collab = await seeded(() => now);
  const A = (user, ops) => post(collab, user, CALENDAR_TYPE, 'away', ops);
  const entry = (from, to, pid = 'pevi0001', by = EVI) => ({ pid, from, to, by });
  assert.equal((await A('evi', [set(['away', 'aevi00001'], entry('2026-12-08', '2026-12-08'))])).status, 200, 'before the start');
  now = T('2026-12-09T02:00:00Z'); // 9 PM ET, raid running
  const late = await A('bob', [set(['away', 'abob00001'], entry('2026-12-08', '2026-12-08', 'pbob0001', BOB))]);
  assert.equal(late.status, 403, 'would turn tonight from no answer into excused');
  assert.match(JSON.stringify(late.body), /Tonight's raid has started/);
  assert.equal((await A('bob', [set(['away', 'abob00002'], entry('2026-12-09', '2026-12-12', 'pbob0001', BOB))])).status, 200, 'tomorrow is fine');
  assert.equal((await A('evi', [del(['away', 'aevi00001'])])).status, 403, "tonight's excuse stays");
  // A cancelled night doesn't lock the day.
  assert.equal(
    (await post(collab, 'officer', CALENDAR_TYPE, 'config', [set(['cancelled', '2026-12-08-sroom4001'], { by: OFFICER, at: 1 })])).status,
    200,
  );
  assert.equal((await A('bob', [set(['away', 'abob00003'], entry('2026-12-08', '2026-12-08', 'pbob0001', BOB))])).status, 200);
});

test('N4: schedule until/title change only a schedule that exists, and never end it before it began', async () => {
  const collab = await seeded(() => T('2026-12-05T17:00:00Z'));
  const C = (ops) => post(collab, 'officer', CALENDAR_TYPE, 'config', ops);
  assert.equal((await C([set(['schedules', 'sroom4001', 'until'], '2026-10-31')])).status, 403, 'until before from');
  assert.equal((await C([set(['schedules', 'sroom4001', 'until'], '2026-11-01')])).status, 200, 'ending on its first day is fine');
  assert.equal((await C([set(['schedules', 'sghost001', 'until'], null)])).status, 403, 'no ghost entries');
  assert.equal((await C([set(['schedules', 'sghost001', 'title'], 'Alt night')])).status, 403);
  assert.equal((await C([set(['schedules', 'sroom4001', 'title'], 'Main night')])).status, 200);
  const config = (await get(collab, 'officer', CALENDAR_TYPE, 'config')).body;
  assert.deepEqual(Object.keys(config.data.schedules), ['sroom4001']);
});

test('N15: peek gives frozen data from disk, and reads a doc once per batch', async () => {
  const storage = tmp();
  const first = createCollab({ storage, can, charactersOf: () => [], sweepMs: 3600000, log: () => {} });
  registerRosterTypes(first);
  registerCalendarTypes(first);
  await post(first, 'officer', 'roster', 'team', [set(['players', 'pevi0001'], { name: 'Evi', role: 'healer', discordId: EVI, note: '', order: 1 })]);
  await first.flush?.();
  await first.close?.();
  const collab = createCollab({ storage, can, charactersOf: () => [], sweepMs: 3600000, log: () => {} });
  registerRosterTypes(collab);
  const seen = [];
  let frozen = null;
  collab.registerDocType('probe', {
    view: async () => true,
    authorize: async (_person, _op, _doc, ctx) => {
      const team = await ctx.peek('roster', 'team');
      seen.push(team?.data);
      frozen = Object.isFrozen(team?.data?.players?.pevi0001);
      return team ? true : 'no team';
    },
  });
  const res = await post(collab, 'officer', 'probe', 'p1', [set(['a'], 1), set(['b'], 2), set(['c'], 3)]);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(seen.length, 3);
  assert.ok(seen[0] && seen[1] === seen[0] && seen[2] === seen[0], 'one read for the batch');
  assert.equal(frozen, true);
});

test('F8: ending time away after tonight\'s raid started keeps tonight away', async () => {
  let now = T('2026-12-08T17:00:00Z'); // a raid day, noon ET
  const collab = await seeded(() => now);
  const A = (to) => post(collab, 'evi', CALENDAR_TYPE, 'away', [set(['away', 'aevi00001'], { pid: 'pevi0001', from: '2026-12-08', to, by: EVI })]);
  assert.equal((await A('2026-12-20')).status, 200);
  now = T('2026-12-10T04:50:00Z'); // Wednesday Dec 9, 23:50 ET, after the raid started
  assert.equal((await A('2026-12-08')).status, 403);
  assert.equal((await A('2026-12-09')).status, 200);
});
