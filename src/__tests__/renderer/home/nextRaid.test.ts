import {
  answersReady,
  cancelledLine,
  countsFor,
  keptNote,
  myAnswerState,
  pickNextNight,
  whenLabel,
} from '../../../renderer/home/nextRaid';
import type { Night } from '../../../renderer/calendar/model';

const HOUR = 3600000;
const night = (
  id: string,
  startAt: number,
  extra: Partial<Night> = {},
): Night => ({
  id,
  date: '2026-12-07',
  start: '20:00',
  end: '23:30',
  startAt,
  endAt: startAt + 3.5 * HOUR,
  week: '2026-12-01',
  difficultyId: 16,
  title: '',
  scheduleId: 's1',
  cancelled: false,
  ...extra,
});

describe('pickNextNight', () => {
  const now = new Date(2026, 11, 7, 12, 0).getTime();
  it('takes the first night that has not ended, in any input order', () => {
    const a = night('a', now - 10 * HOUR);
    const b = night('b', now + 2 * HOUR);
    const c = night('c', now + 26 * HOUR);
    expect(pickNextNight([c, b, a], now)).toEqual({ next: b, cancelled: null });
  });
  it('a night under way still counts', () => {
    const a = night('a', now - HOUR);
    expect(pickNextNight([a], now).next).toBe(a);
  });
  it('skips cancelled nights but reports a cancelled very-next one', () => {
    const a = night('a', now + 2 * HOUR, { cancelled: true });
    const b = night('b', now + 26 * HOUR);
    expect(pickNextNight([a, b], now)).toEqual({ next: b, cancelled: a });
  });
  it('does not report a cancelled night that is not the very next', () => {
    const a = night('a', now + 2 * HOUR);
    const b = night('b', now + 26 * HOUR, { cancelled: true });
    expect(pickNextNight([a, b], now)).toEqual({ next: a, cancelled: null });
  });
  it('all cancelled: no next, the first is reported', () => {
    const a = night('a', now + 2 * HOUR, { cancelled: true });
    expect(pickNextNight([a], now)).toEqual({ next: null, cancelled: a });
  });
  it('nothing in range', () => {
    expect(pickNextNight([], now)).toEqual({ next: null, cancelled: null });
  });
});

describe('whenLabel', () => {
  const now = new Date(2026, 11, 7, 9, 0).getTime();
  const at = (d: number, h: number, m = 0) => ({
    startAt: new Date(2026, 11, d, h, m).getTime(),
    endAt: 0,
  });
  it('under way', () => {
    expect(whenLabel({ startAt: now - 1, endAt: now + 1 }, now)).toBe(
      'Under way now',
    );
  });
  it('minutes and hours', () => {
    expect(whenLabel(at(7, 9, 40), now)).toBe('in 40 minutes');
    expect(whenLabel(at(7, 9, 1), now)).toBe('in 1 minute');
    expect(whenLabel(at(7, 12), now)).toBe('in 3 hours');
    expect(whenLabel(at(7, 10), now)).toBe('in 1 hour');
  });
  it('tonight, today, tomorrow, days', () => {
    expect(whenLabel(at(7, 20), now)).toBe('tonight');
    expect(whenLabel(at(7, 16), now)).toBe('today');
    expect(whenLabel(at(8, 20), now)).toBe('tomorrow');
    expect(whenLabel(at(10, 20), now)).toBe('in 3 days');
  });
});

describe('cancelledLine', () => {
  it('names the weekday', () => {
    const wed = new Date(2026, 11, 9, 20).getTime();
    expect(cancelledLine({ startAt: wed })).toBe(
      "Wednesday's raid is cancelled",
    );
  });
});

describe('countsFor', () => {
  const n = { id: 'n1', date: '2026-12-07' };
  const signups = {
    nights: {
      n1: {
        p1: { status: 'present' as const, by: 'd', at: 1 },
        p2: { status: 'late' as const, by: 'd', at: 1 },
      },
    },
  };
  const away = {
    away: { a1: { pid: 'p3', from: '2026-12-06', to: '2026-12-08', by: 'd' } },
  };
  it('counts answers, time away as Absent, the rest as Pending', () => {
    expect(countsFor(n, ['p1', 'p2', 'p3', 'p4'], signups, away)).toEqual({
      present: 1,
      late: 1,
      tentative: 0,
      standby: 0,
      absent: 1,
      pending: 1,
    });
  });
});

describe('myAnswerState', () => {
  const now = new Date(2026, 11, 7, 12).getTime();
  const open = night('a', now + 2 * HOUR);
  const started = night('b', now - HOUR);
  it('no card', () => {
    expect(
      myAnswerState(open, { pid: null, calendarEdit: true }, now).noCard,
    ).toBe(true);
  });
  it('raider before the start', () => {
    expect(
      myAnswerState(open, { pid: 'p', calendarEdit: false }, now).open,
    ).toBe(true);
  });
  it('raider after the start', () => {
    const r = myAnswerState(started, { pid: 'p', calendarEdit: false }, now);
    expect(r.open).toBe(false);
    expect(r.reason).toMatch(/closed/);
  });
  it('officer after the start', () => {
    expect(
      myAnswerState(started, { pid: 'p', calendarEdit: true }, now).open,
    ).toBe(true);
  });
  it('cancelled closes it for raiders, not officers', () => {
    const c = night('c', now + HOUR, { cancelled: true });
    expect(myAnswerState(c, { pid: 'p', calendarEdit: false }, now).open).toBe(
      false,
    );
    expect(myAnswerState(c, { pid: 'p', calendarEdit: true }, now).open).toBe(
      true,
    );
  });
  it('waits for the signups document', () => {
    const me = { pid: 'p', calendarEdit: true };
    expect(myAnswerState(open, me, now, 'loading')).toMatchObject({
      open: false,
      reason: 'Loading signups…',
    });
    expect(myAnswerState(open, me, now, 'failed').open).toBe(false);
    expect(myAnswerState(open, me, now, 'ready').open).toBe(true);
  });
});

describe('keptNote', () => {
  it('keeps the note of a stored answer when only the status changes', () => {
    expect(keptNote({ note: 'back at 9', away: false })).toBe('back at 9');
  });
  it('drops the time-away note and handles no answer', () => {
    expect(keptNote({ note: 'holiday', away: true })).toBe('');
    expect(keptNote(null)).toBe('');
  });
});

describe('answersReady', () => {
  it('counts mean something only once signups and time away are loaded', () => {
    expect(answersReady('ready', 'ready')).toBe(true);
    expect(answersReady('loading', 'ready')).toBe(false);
    expect(answersReady('failed', 'ready')).toBe(false);
    expect(answersReady('ready', 'failed')).toBe(false);
  });
});
