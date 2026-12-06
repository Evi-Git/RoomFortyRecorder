/**
 * The calendar's model (src/renderer/calendar/model.ts) against the same
 * nights as the guild server (guild-cloud-server/calendar.test.mjs reads
 * tests/calendar/nights.json too), plus the app-only helpers.
 */
import fs from 'fs';
import path from 'path';
import {
  changeSchedule,
  myPid,
  nightById,
  nightsBetween,
  parseNightId,
  Schedule,
  statusFor,
  zonedToUtc,
  answerOpen,
} from '../../../renderer/calendar/model';

type Fixture = {
  cases: {
    name: string;
    config: Record<string, unknown>;
    from: string;
    to: string;
    nights: Record<string, unknown>[];
  }[];
};

const fixture: Fixture = JSON.parse(
  fs.readFileSync(
    path.join(__dirname, '../../../../tests/calendar/nights.json'),
    'utf8',
  ),
);

const rm40: Schedule = {
  days: [1, 2, 3],
  start: '20:00',
  end: '23:30',
  difficultyId: 16,
  from: '2026-11-01',
  until: null,
};

describe('nightsBetween (same nights as the server)', () => {
  test.each(fixture.cases.map((c) => [c.name, c] as const))('%s', (_, c) => {
    const got = nightsBetween(
      c.config,
      Date.parse(c.from),
      Date.parse(c.to),
    ).map((n) => ({
      ...n,
      startAt: new Date(n.startAt).toISOString(),
      endAt: new Date(n.endAt).toISOString(),
    }));
    expect(got).toEqual(c.nights);
  });
});

test('zonedToUtc across DST', () => {
  expect(
    new Date(
      zonedToUtc('2027-03-14', '02:30', 'America/New_York'),
    ).toISOString(),
  ).toBe('2027-03-14T07:30:00.000Z');
  expect(
    new Date(
      zonedToUtc('2026-11-01', '01:30', 'America/New_York'),
    ).toISOString(),
  ).toBe('2026-11-01T05:30:00.000Z');
});

test('nightById, parseNightId, statusFor, answerOpen, myPid', () => {
  const config = { tz: 'America/New_York', schedules: { sroom4001: rm40 } };
  const monday = nightById(config, '2026-12-07-sroom4001')!;
  expect(monday.week).toBe('2026-12-01');
  expect(nightById(config, '2026-12-11-sroom4001')).toBeNull();
  expect(parseNightId('2026-12-07-sroom4001')).toEqual({
    date: '2026-12-07',
    key: 'sroom4001',
  });
  expect(parseNightId('junk')).toBeNull();

  const away = {
    away: {
      a1: {
        pid: 'pbob0001',
        from: '2026-12-07',
        to: '2026-12-07',
        by: '1',
        note: 'trip',
      },
    },
  };
  const signups = {
    nights: {
      [monday.id]: { pevi0001: { status: 'late' as const, by: '1', at: 1 } },
    },
  };
  expect(statusFor(monday, 'pevi0001', signups, away)).toEqual({
    status: 'late',
    note: '',
    away: false,
  });
  expect(statusFor(monday, 'pbob0001', signups, away)).toEqual({
    status: 'absent',
    note: 'trip',
    away: true,
  });
  expect(statusFor(monday, 'pnone001', null, null).status).toBe('pending');

  expect(answerOpen(monday, monday.startAt - 1)).toBe(true);
  expect(answerOpen(monday, monday.startAt)).toBe(false);
  expect(answerOpen({ ...monday, cancelled: true }, 0)).toBe(false);

  expect(
    myPid({ pa000001: { discordId: '5' }, pb000001: { discordId: null } }, '5'),
  ).toBe('pa000001');
  expect(myPid({ pb000001: { discordId: null } }, null)).toBeNull();
});

test('changeSchedule ends the old schedule the day before and starts a new one', () => {
  const ops = changeSchedule(
    'sroom4001',
    rm40,
    { ...rm40, start: '19:30' },
    '2026-12-09',
    'snew00001',
  );
  expect(ops).toEqual([
    {
      op: 'set',
      path: ['schedules', 'sroom4001', 'until'],
      value: '2026-12-08',
    },
    {
      op: 'set',
      path: ['schedules', 'snew00001'],
      value: { ...rm40, start: '19:30', from: '2026-12-09' },
    },
  ]);
  // Not started yet: replaced in place, keeping its start date.
  const later = { ...rm40, from: '2027-01-05' };
  expect(
    changeSchedule(
      'sroom4001',
      later,
      { ...later, end: '23:00' },
      '2026-12-09',
    ),
  ).toEqual([
    {
      op: 'set',
      path: ['schedules', 'sroom4001'],
      value: { ...later, end: '23:00' },
    },
  ]);
  // Nights before the change keep their time.
  const config = {
    schedules: {
      sroom4001: { ...rm40, until: '2026-12-08' },
      snew00001: { ...rm40, start: '19:30', from: '2026-12-09' },
    },
  };
  const nights = nightsBetween(
    config,
    Date.parse('2026-12-07T00:00:00Z'),
    Date.parse('2026-12-11T00:00:00Z'),
  );
  expect(nights.map((n) => `${n.id} ${n.start}`)).toEqual([
    '2026-12-07-sroom4001 20:00',
    '2026-12-08-sroom4001 20:00',
    '2026-12-09-snew00001 19:30',
  ]);
});

test('R4: changeSchedule keeps the end date and refuses to start after it', () => {
  const ending = { ...rm40, until: '2026-12-20' };
  const ops = changeSchedule(
    'sroom4001',
    ending,
    { ...ending, start: '19:30' },
    '2026-12-09',
    'snew00001',
  );
  expect(ops[1]).toEqual({
    op: 'set',
    path: ['schedules', 'snew00001'],
    value: {
      ...ending,
      start: '19:30',
      from: '2026-12-09',
      until: '2026-12-20',
    },
  });
  // The form body says until: null; the old end date wins.
  const fromForm = changeSchedule(
    'sroom4001',
    ending,
    { ...ending, until: null },
    '2026-12-09',
    'snew00001',
  );
  expect(fromForm[1]).toMatchObject({ value: { until: '2026-12-20' } });
  // Replaced in place keeps it too.
  expect(
    changeSchedule(
      'sx',
      { ...ending, from: '2027-01-05', until: '2027-02-01' },
      { ...ending, until: null },
      '2026-12-09',
    ),
  ).toEqual([
    {
      op: 'set',
      path: ['schedules', 'sx'],
      value: { ...ending, from: '2027-01-05', until: '2027-02-01' },
    },
  ]);
  // After the end: nothing to change.
  expect(
    changeSchedule('sroom4001', ending, { ...ending }, '2027-01-10'),
  ).toEqual([]);
});
