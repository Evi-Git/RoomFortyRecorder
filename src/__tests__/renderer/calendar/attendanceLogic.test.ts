import {
  buildRows,
  cellTitle,
  attendanceState,
  customProblem,
  difficultyWord,
  effective,
  markable,
  MARK_CHOICES,
  newestFirst,
  nightWords,
  rangeFor,
  rateCell,
  rateText,
  RESULT_GLYPH,
  summarize,
  unmatchedNights,
  unseen,
  wclNights,
  MAX_DAYS,
  RANGES,
} from '../../../renderer/calendar/attendance/logic';
import type {
  AttendanceNight,
  AttendancePlayer,
  AttendanceResult,
} from '../../../renderer/calendar/model';

const P = (
  result: AttendanceResult,
  extra: Partial<AttendancePlayer> = {},
): AttendancePlayer => ({
  result,
  pulls: 0,
  status: 'pending',
  marked: false,
  ...extra,
});

let n = 0;
const night = (
  players: Record<string, AttendancePlayer>,
  extra: Partial<AttendanceNight> = {},
): AttendanceNight => {
  n += 1;
  return {
    nightId: `2026-12-0${n}-sabc123`,
    date: `2026-12-0${n}`,
    startAt: Date.UTC(2026, 11, n, 1),
    endAt: Date.UTC(2026, 11, n, 4),
    difficultyId: 16,
    cancelled: false,
    pulls: 20,
    encounters: [],
    wclPulls: 0,
    players,
    unmatched: [],
    ...extra,
  };
};

describe('ranges', () => {
  const now = Date.UTC(2026, 11, 5, 14, 37);
  test('presets run from N days back to tomorrow, on the hour', () => {
    const r = rangeFor('4w', now, null)!;
    expect(r.to).toBe(Date.UTC(2026, 11, 6, 14));
    expect(r.to - r.from).toBe(28 * 86400000);
  });
  test('every preset fits in one call', () => {
    RANGES.filter((x) => x.key !== 'custom').forEach((x) => {
      const r = rangeFor(x.key, now, null)!;
      expect((r.to - r.from) / 86400000).toBeLessThanOrEqual(MAX_DAYS);
    });
  });
  test('custom needs a valid range', () => {
    expect(rangeFor('custom', now, null)).toBeNull();
    expect(
      rangeFor('custom', now, { from: '2026-12-09', to: '2026-12-01' }),
    ).toBeNull();
    const r = rangeFor('custom', now, {
      from: '2026-12-01',
      to: '2026-12-07',
    })!;
    // Guild-time midnights (America/New_York by default), whatever the PC's zone.
    expect(r.from).toBe(Date.parse('2026-12-01T05:00:00Z'));
    expect(r.to).toBe(Date.parse('2026-12-08T05:00:00Z'));
  });
  test('custom problems', () => {
    expect(customProblem({ from: '', to: '2026-12-01' })).toMatch(/both/);
    expect(customProblem({ from: '2026-12-02', to: '2026-12-01' })).toMatch(
      /before/,
    );
    expect(customProblem({ from: '2026-01-01', to: '2026-12-01' })).toMatch(
      /120/,
    );
    expect(customProblem({ from: '2026-01-01', to: '2026-04-30' })).toBeNull();
  });
});

describe('summary and rate', () => {
  test('rate is there over there, out and no-show', () => {
    const nights = [
      night({ a: P('attended', { pulls: 9 }) }),
      night({ a: P('attended', { status: 'late' }) }),
      night({ a: P('noshow') }),
      night({ a: P('excused', { status: 'absent' }) }),
      night({ a: P('unknown', { status: 'late' }) }),
      night({ a: P('upcoming') }),
    ];
    const s = summarize('a', nights);
    expect(s).toMatchObject({ there: 2, out: 1, noshow: 1, late: 1 });
    expect(s.rate).toBe(0.5);
    expect(rateText(s.rate)).toBe('50%');
  });
  test("an older server's pending and benched read as There", () => {
    const nights = [night({ a: P('pending') }), night({ a: P('benched') })];
    expect(effective(nights[0], 'a', {})!.result).toBe('attended');
    expect(effective(nights[1], 'a', {})!.result).toBe('attended');
    expect(summarize('a', nights)).toMatchObject({ there: 2, rate: 1 });
    expect(RESULT_GLYPH.pending).toBe(RESULT_GLYPH.attended);
    expect(cellTitle(nights[0], 'Abe', P('attended'), 'd')).toMatch(
      /There · 0\/20 pulls/,
    );
  });
  test('cancelled and unscheduled nights never count', () => {
    const nights = [
      night({ a: P('noshow') }, { cancelled: true }),
      night({ a: P('noshow') }, { nightId: null }),
      night({ a: P('attended') }),
    ];
    expect(summarize('a', nights).rate).toBe(1);
  });
  test('no counted nights: no rate', () => {
    expect(summarize('a', [night({ a: P('unknown') })]).rate).toBeNull();
    expect(rateText(null)).toBe('–');
    expect(rateText(0.666)).toBe('67%');
  });
  test('a mark in the live config wins over the report', () => {
    const nt = night({ a: P('noshow') });
    const marked = (mark: 'benched' | 'excused' | 'noshow') =>
      effective(nt, 'a', { [nt.nightId!]: { a: mark } });
    expect(marked('benched')).toMatchObject({
      result: 'attended',
      marked: true,
    });
    expect(marked('excused')!.result).toBe('excused');
    expect(marked('noshow')!.result).toBe('noshow');
    expect(effective(nt, 'a', {})).toMatchObject({ marked: false });
    expect(MARK_CHOICES.map((c) => c.label)).toEqual([
      'There',
      'Out',
      'No-show',
      'Clear the mark',
    ]);
  });
  test('nights before the first sign-in never count or take a mark', () => {
    const nt = night({}, { early: { a: 3, b: 0 } });
    const marks = { [nt.nightId!]: { a: 'noshow' as const } };
    expect(effective(nt, 'a', marks)).toBeUndefined();
    expect(summarize('a', [nt], marks).rate).toBeNull();
    expect(cellTitle(nt, 'Abe', undefined, 'd', 3)).toMatch(
      /Before they joined the app · 3\/20 pulls/,
    );
    expect(cellTitle(nt, 'Abe', undefined, 'd', 0)).toMatch(/joined the app$/);
  });
});

describe('the rate cell', () => {
  const from = Date.UTC(2026, 11, 1);
  const joined = Date.UTC(2027, 0, 5, 17);
  const sum = { there: 10, out: 2, noshow: 0, late: 1, rate: 10 / 12 };
  test('rate, out and no-shows', () => {
    expect(rateCell(sum, undefined, from)).toEqual({
      main: '83%',
      line: 'out 2 of 12 · 0 no-shows',
      since: null,
      title: '12 counted nights: 10 there, 2 out, 0 no-shows. 1 late.',
    });
    expect(rateCell({ ...sum, noshow: 1 }, undefined, from).line).toBe(
      'out 2 of 13 · 1 no-show',
    );
  });
  test('says since when they started inside the range', () => {
    const cell = rateCell(sum, joined, from);
    expect(cell.since).toBe('since Jan 5');
    expect(cell.title).toMatch(/Counted since Jan 5\.$/);
    expect(rateCell(sum, from, from).since).toBeNull();
  });
  test('never signed in, or nothing counted', () => {
    expect(rateCell(sum, null, from)).toMatchObject({
      main: 'Not in the app yet',
      line: null,
    });
    const none = { there: 0, out: 0, noshow: 0, late: 0, rate: null };
    expect(rateCell(none, undefined, from)).toMatchObject({
      main: '–',
      line: null,
    });
  });
});

describe('no pulls and no post out', () => {
  const team = {
    players: Object.fromEntries(
      ['a', 'b', 'c', 'd', 'e'].map((id, order) => [
        id,
        {
          name: id.toUpperCase(),
          role: 'ranged',
          discordId: null,
          note: '',
          order,
        },
      ]),
    ),
  } as never;
  const players = {
    a: P('attended'),
    b: P('attended', { pulls: 5 }),
    c: P('excused'),
    d: P('pending'),
    e: P('attended', { marked: true }),
    gone: P('attended'),
  };
  const last = night(players);
  const older = { ...night({ a: P('attended') }), startAt: last.startAt - 1 };
  const running = {
    ...night({ a: P('upcoming'), b: P('attended', { pulls: 2 }) }),
    startAt: last.startAt + 1,
  };
  const later = [
    { ...running, players: {}, pulls: 0 },
    { ...running, cancelled: true },
    { ...running, nightId: null },
    running,
  ];
  test('the latest finished night with pulls, roster players only', () => {
    const list = unseen([older, last, ...later], team)!;
    expect(list.night).toBe(last);
    expect(list.players.map((p) => p.name)).toEqual(['A', 'D']);
  });
  test('a mark or an early start takes a player off', () => {
    const marks = { [last.nightId!]: { a: 'noshow' as const } };
    expect(unseen([last], team, marks)!.players.map((p) => p.pid)).toEqual([
      'd',
    ]);
    expect(unseen([{ ...last, early: { a: 0, d: 0 } }], team)).toBeNull();
    expect(unseen([], team)).toBeNull();
  });
});

describe('rows', () => {
  const team = {
    players: {
      pt: { name: 'Tank', role: 'tank', discordId: null, note: '', order: 0 },
      pr2: { name: 'Zed', role: 'ranged', discordId: null, note: '', order: 1 },
      pr1: { name: 'Abe', role: 'ranged', discordId: null, note: '', order: 0 },
    },
  } as const;
  const nights = [
    night({
      pt: P('attended'),
      pr1: P('noshow'),
      pr2: P('attended'),
      pgone: P('attended'),
    }),
    night({
      pt: P('attended'),
      pr1: P('attended'),
      pr2: P('noshow'),
      pgone: P('noshow'),
    }),
  ];
  test('role order, with a removed group last', () => {
    const groups = buildRows(team as never, nights, 'role');
    expect(groups.map((g) => g.label)).toEqual([
      'Tanks',
      'Ranged',
      'Removed from roster',
    ]);
    expect(groups[1].rows.map((r) => r.name)).toEqual(['Abe', 'Zed']);
    expect(groups[2].rows[0]).toMatchObject({ removed: true, pid: 'pgone' });
  });
  test('by name and by rate are flat', () => {
    const byName = buildRows(team as never, nights, 'name');
    expect(byName[0].rows.map((r) => r.name)).toEqual(['Abe', 'Tank', 'Zed']);
    const byRate = buildRows(team as never, nights, 'rate');
    expect(byRate[0].rows[0].name).toBe('Tank');
    expect(byRate[byRate.length - 1].key).toBe('removed');
  });
  test('newest night first', () => {
    expect(newestFirst(nights)[0]).toBe(nights[1]);
  });
});

describe('words', () => {
  const nt = night({
    a: P('attended', { pulls: 14, status: 'late', marked: true }),
  });
  test('cell title', () => {
    expect(cellTitle(nt, 'Abe', nt.players.a, 'Mon, Dec 7')).toBe(
      "Abe · Mon, Dec 7 · Mythic\nThere · said they'd be late · 14/20 pulls · marked by an officer",
    );
  });
  test('a post out is mentioned, other answers are not', () => {
    const absent = P('upcoming', { status: 'absent' });
    expect(cellTitle(nt, 'Abe', absent, 'd')).toMatch(/Upcoming · posted out$/);
    const present = P('excused', { status: 'present' });
    expect(cellTitle(nt, 'Abe', present, 'd')).toMatch(/Out · 0\/20 pulls$/);
  });
  test('cell titles for upcoming, cancelled, missing', () => {
    expect(cellTitle(nt, 'Abe', P('upcoming'), 'd')).not.toMatch(/pulls/);
    expect(
      cellTitle({ ...nt, cancelled: true }, 'Abe', undefined, 'd'),
    ).toMatch(/cancelled/);
    expect(cellTitle(nt, 'Abe', undefined, 'd')).toMatch(/Not on the roster/);
  });
  test('unscheduled and cancelled in the column words', () => {
    expect(nightWords({ ...nt, nightId: null }, 'Dec 7')).toBe(
      'Dec 7 · Mythic · Unscheduled',
    );
  });
  test('only past, scheduled, live nights take a mark', () => {
    expect(markable(nt, nt.startAt + 1)).toBe(true);
    expect(markable(nt, nt.startAt - 1)).toBe(false);
    expect(markable({ ...nt, nightId: null }, nt.startAt + 1)).toBe(false);
    expect(markable({ ...nt, cancelled: true }, nt.startAt + 1)).toBe(false);
  });
  test('footer lists', () => {
    const a = night({}, { wclPulls: 5 });
    const b = night(
      {},
      { unmatched: [{ name: 'X', pulls: 3, ambiguous: true }] },
    );
    expect(wclNights([a, b])).toEqual([a]);
    expect(unmatchedNights([a, b])).toEqual([b]);
  });
});

describe('fix round: R12', () => {
  test('a custom range runs between guild-time midnights', () => {
    const r = rangeFor(
      'custom',
      0,
      { from: '2026-12-01', to: '2026-12-07' },
      'America/New_York',
    )!;
    expect(r.from).toBe(Date.UTC(2026, 11, 1, 5)); // midnight ET = 05:00 UTC
    expect(r.to).toBe(Date.UTC(2026, 11, 8, 5));
    const paris = rangeFor(
      'custom',
      0,
      { from: '2026-12-01', to: '2026-12-07' },
      'Europe/Paris',
    )!;
    expect(paris.from).toBe(Date.UTC(2026, 10, 30, 23));
  });
  test('120 days across a DST change still fits one call', () => {
    // 2026-11-01 is the US fall-back day: 120 calendar days is 120 days + 1 h.
    const r = rangeFor(
      'custom',
      0,
      { from: '2026-10-15', to: '2027-02-11' },
      'America/New_York',
    )!;
    expect(customProblem({ from: '2026-10-15', to: '2027-02-11' })).toBeNull();
    expect(r.to - r.from).toBeLessThanOrEqual(120 * 86400000);
  });
  test('the unscheduled tooltip says not in a pull', () => {
    const nt = night({}, { nightId: null });
    expect(cellTitle(nt, 'Abe', undefined, 'd')).toMatch(/Not in a pull/);
    expect(cellTitle(night({}), 'Abe', undefined, 'd')).toMatch(/roster/);
  });
});

describe('wave 4 nf2: N12 effective() follows the contract', () => {
  const marks = (id: string) => ({ [id]: { a: 'excused' as const } });
  test('a mark does not apply to a night that has not started (upcoming)', () => {
    const up = night({ a: P('upcoming', { status: 'present' }) });
    expect(effective(up, 'a', marks(up.nightId!))).toMatchObject({
      result: 'upcoming',
      marked: false,
    });
  });
  test('a mark does not apply to a cancelled night', () => {
    const c = night({}, { cancelled: true });
    expect(effective(c, 'a', marks(c.nightId!))).toBeUndefined();
  });
  test('a mark still wins on a night that is over', () => {
    const over = night({ a: P('noshow') });
    expect(effective(over, 'a', marks(over.nightId!))).toMatchObject({
      result: 'excused',
      marked: true,
    });
  });
  test('an upcoming night with a stale mark is left out of the summary', () => {
    const up = night({ a: P('upcoming') });
    const s = summarize('a', [up], marks(up.nightId!));
    expect(s.out).toBe(0);
  });
});

describe('wave 4 nf2: N12 the report state', () => {
  const report = { nights: [] } as never;
  test('nothing to ask is idle, never an endless loading', () => {
    expect(attendanceState(null, 'k', null, false).status).toBe('idle');
    expect(attendanceState(null, 'k', report, false)).toEqual({
      status: 'idle',
      report,
    });
  });
  test('an answer to another request is loading, with the last report', () => {
    const answered = {
      key: 'old',
      result: { status: 'ready' as const, report },
    };
    expect(attendanceState(answered, 'k', report, true)).toEqual({
      status: 'loading',
      report,
    });
    expect(attendanceState(answered, 'old', report, true).status).toBe('ready');
  });
  test('failed and old answers', () => {
    expect(
      attendanceState(
        { key: 'k', result: { status: 'failed', error: 'x' } },
        'k',
        null,
        true,
      ),
    ).toMatchObject({ status: 'failed', error: 'x' });
    expect(
      attendanceState(
        { key: 'k', result: { status: 'old' } },
        'k',
        report,
        true,
      ),
    ).toEqual({
      status: 'old',
      report: null,
    });
  });
});

describe('wave 4 nf2: N17 no raw ids in labels', () => {
  test('a player who left the roster is "Former player"', () => {
    const gone = night({ 'p-abcd1234': P('attended') });
    const rows = buildRows({ players: {} } as never, [gone], 'role');
    expect(rows[0].rows[0].name).toBe('Former player');
  });
  test('an unknown difficulty reads "Other difficulty"', () => {
    expect(difficultyWord(99)).toBe('Other difficulty');
  });
});
