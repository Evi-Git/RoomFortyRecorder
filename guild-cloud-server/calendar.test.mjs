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
    set(['marks', '2026-12-14-sroom4001', 'pevi0001'], 'benched'), del(['marks', '2026-12-14-sroom4001', 'pevi0001']), del(['marks', '2026-12-14-sroom4001']),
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
