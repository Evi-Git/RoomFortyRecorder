import {
  absentAllWeek,
  badgesFor,
  nightOuts,
  benchMessage,
  benchOps,
  setupNights,
  signupsLoaded,
  summarize,
  summaryLine,
  weekStartAt,
} from '../../../renderer/roster/setups/signups';
import {
  nightsBetween,
  type CalendarConfig,
  type SignupsData,
} from '../../../renderer/calendar/model';
import type { SetupData } from '../../../renderer/roster/model';

// Mon/Tue/Wed Mythic 8:00-11:30 PM Eastern (like the harness), plus a
// Thursday Heroic.
const config: CalendarConfig = {
  v: 1,
  tz: 'America/New_York',
  schedules: {
    sraidmythic: {
      days: [1, 2, 3],
      start: '20:00',
      end: '23:30',
      difficultyId: 16,
      from: '2026-11-01',
      until: null,
    },
    sraidheroic: {
      days: [4],
      start: '20:00',
      end: '23:30',
      difficultyId: 15,
      from: '2026-11-01',
      until: null,
    },
  },
  extra: {},
  cancelled: {},
  marks: {},
};
// The raid week of Tue Dec 1, 2026: Tue 1, Wed 2, Mon 7 (Mythic), Thu 3 Heroic.
const WEEK = '2026-12-01';

describe('setupNights', () => {
  it('week starts Tuesday 15:00 UTC', () => {
    expect(new Date(weekStartAt(WEEK)).toISOString()).toBe(
      '2026-12-01T15:00:00.000Z',
    );
  });
  it('a Monday raid belongs to the previous raid week', () => {
    const nights = setupNights(config, WEEK, 16);
    expect(nights.map((n) => n.date)).toEqual([
      '2026-12-01',
      '2026-12-02',
      '2026-12-07',
    ]);
    expect(nights.every((n) => n.week === WEEK)).toBe(true);
  });
  it('only this difficulty', () => {
    expect(setupNights(config, WEEK, 15).map((n) => n.date)).toEqual([
      '2026-12-03',
    ]);
  });
  it('skips cancelled nights', () => {
    const [first] = setupNights(config, WEEK, 16);
    const cancelled = {
      ...config,
      cancelled: { [first.id]: { by: 'd', at: 1 } },
    };
    expect(setupNights(cancelled, WEEK, 16)).toHaveLength(2);
  });
  it('a week with no schedule has no nights', () => {
    expect(setupNights({ ...config, schedules: {} }, WEEK, 16)).toEqual([]);
  });
});

const nights = setupNights(config, WEEK, 16);
const [n1, n2, n3] = nights;
const answer = (
  status: 'present' | 'absent' | 'late' | 'tentative',
  note?: string,
) => ({
  status,
  by: 'd',
  at: 1,
  ...(note ? { note } : {}),
});
const signups: SignupsData = {
  nights: {
    [n1.id]: {
      a: answer('absent'),
      b: answer('present'),
      c: answer('late', 'Work'),
      d: answer('absent'),
    },
    [n2.id]: {
      a: answer('absent'),
      b: answer('present'),
      c: answer('present'),
      d: answer('present'),
    },
    [n3.id]: {
      a: answer('absent'),
      b: answer('present'),
      c: answer('tentative'),
    },
  },
};
const away = {
  away: { x1: { pid: 'e', from: '2026-12-01', to: '2026-12-07', by: 'd' } },
};
const pids = ['a', 'b', 'c', 'd', 'e', 'f'];

describe('badgesFor', () => {
  const badges = badgesFor(nights, pids, signups, away);
  it('lists Out and Late nights with the weekday', () => {
    expect(badges.get('a')?.map((b) => b.text)).toEqual([
      'Tue Out',
      'Wed Out',
      'Mon Out',
    ]);
    // Tentative reads as In.
    expect(badges.get('c')?.map((b) => b.text)).toEqual(['Tue Late']);
    expect(badges.get('c')?.[0].note).toBe('Work');
  });
  it('time away reads as Out and says so', () => {
    expect(badges.get('e')?.every((b) => b.status === 'out' && b.away)).toBe(
      true,
    );
  });
  it('players who are in every night have none', () => {
    expect(badges.has('b')).toBe(false);
    expect(badges.has('f')).toBe(false);
  });
});

describe('nightOuts', () => {
  const byNight = nightOuts(
    nights,
    badgesFor(nights, pids, signups, away),
    (p) => p.toUpperCase(),
  );
  it('names who is Out, then who is Late, for every night of the week', () => {
    expect(byNight.map((n) => n.nightId)).toEqual([n1.id, n2.id, n3.id]);
    expect(byNight[0].label).toBe('Tue, Dec 1');
    expect(byNight[0].people.map((p) => `${p.name} ${p.title}`)).toEqual([
      'A Out',
      'D Out',
      'E Out (time away)',
      'C Late: Work',
    ]);
    expect(byNight[1].people.map((p) => p.name)).toEqual(['A', 'E']);
  });
  it('keeps a night with everyone in', () => {
    expect(nightOuts([n1], new Map(), String)[0].people).toEqual([]);
  });
});

describe('summary', () => {
  it('counts per player and night', () => {
    const s = summarize(nights, pids, signups, away);
    expect(s.nights).toBe(3);
    // a x3, d x1, e x3 out; c late once; everyone else in.
    expect(s.counts).toEqual({ out: 7, late: 1, in: 10 });
  });
  it('reads as one line, leaving out zeros', () => {
    expect(summaryLine({ nights: 3, counts: { out: 4, late: 2, in: 9 } })).toBe(
      '3 nights · 4 out · 2 late',
    );
    expect(summaryLine({ nights: 1, counts: { out: 0, late: 0, in: 3 } })).toBe(
      '1 night · nobody out',
    );
  });
});

describe('absentAllWeek', () => {
  it('needs Absent on every night (answers and time away both count)', () => {
    expect(absentAllWeek(nights, pids, signups, away)).toEqual(['a', 'e']);
  });
  it('no nights, nobody', () => {
    expect(absentAllWeek([], pids, signups, away)).toEqual([]);
  });
  it('an answer beats time away', () => {
    const present = { nights: { [n1.id]: { e: answer('present') } } };
    expect(absentAllWeek(nights, ['e'], present, away)).toEqual([]);
  });
});

describe('benchOps', () => {
  const setup: SetupData = {
    bosses: {
      '1': { name: 'One', order: 1, off: false },
      '2': { name: 'Two', order: 2, off: false },
      '3': { name: 'Three', order: 3, off: true },
    },
    seats: {
      '1': {
        a: { in: true, char: null, lock: null },
        e: { in: true, char: 'c1', lock: null },
      },
      '2': {
        a: { in: true, char: null, lock: 'in' },
        e: { in: false, char: null, lock: null },
      },
      '3': {
        a: { in: true, char: null, lock: null },
      },
    },
  };
  const plan = benchOps(setup, ['a', 'e', 'zz']);
  it('leaves switched-off bosses alone', () => {
    expect(plan.ops.some((o) => 'path' in o && o.path.includes('3'))).toBe(
      false,
    );
  });
  it('seats out (an empty seat is removed), keeps a character choice, skips what is already out', () => {
    expect(plan.ops).toEqual([
      { op: 'del', path: ['seats', '1', 'a'] },
      {
        op: 'set',
        path: ['seats', '1', 'e'],
        value: { in: false, char: 'c1', lock: null },
      },
    ]);
  });
  it('counts players and bosses it changed', () => {
    expect(plan.players).toBe(2);
    expect(plan.bosses).toBe(1);
  });
  it('leaves seats pinned in, and says how many', () => {
    expect(plan.locked).toBe(1);
    expect(plan.lockedPlayers).toBe(1);
    expect(
      plan.ops.some((o) => 'path' in o && o.path.join('/') === 'seats/2/a'),
    ).toBe(false);
  });
  it('never puts anyone in', () => {
    expect(
      plan.ops.every(
        (o) =>
          o.op === 'del' ||
          (o.op === 'set' && (o.value as { in: boolean }).in === false),
      ),
    ).toBe(true);
  });
  it('nothing to do makes no ops', () => {
    expect(benchOps(setup, []).ops).toEqual([]);
  });
  it('words the result', () => {
    expect(benchMessage(plan)).toEqual({
      title: 'Benched 2 players on 1 boss',
      note: '1 player pinned in stays seated (1 seat skipped).',
    });
    expect(
      benchMessage({
        ops: [],
        players: 1,
        bosses: 1,
        locked: 0,
        lockedPlayers: 0,
      }).title,
    ).toBe('Benched 1 player on 1 boss');
    expect(benchMessage(benchOps(setup, [])).title).toBe('Nobody to bench');
  });
});

describe('sanity: shared nights helper', () => {
  it('nightsBetween agrees with setupNights', () => {
    const from = weekStartAt(WEEK);
    const all = nightsBetween(config, from, from + 7 * 86400000);
    expect(all.length).toBe(4);
  });
});

describe('signupsLoaded', () => {
  const ok = { calendar: 'ready', signups: 'ready', away: 'ready' } as const;
  it('needs every document, time away included', () => {
    expect(signupsLoaded(true, ok)).toBe(true);
    expect(signupsLoaded(true, { ...ok, away: 'loading' })).toBe(false);
    expect(signupsLoaded(true, { ...ok, away: 'failed' })).toBe(false);
    expect(signupsLoaded(true, { ...ok, signups: 'failed' })).toBe(false);
    expect(signupsLoaded(true, { ...ok, calendar: 'loading' })).toBe(false);
    expect(signupsLoaded(false, ok)).toBe(false);
  });
});
