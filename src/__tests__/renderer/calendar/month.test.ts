/** The Calendar tab's rules (src/renderer/calendar/month/logic.ts). */
import {
  awayAction,
  awayAddError,
  awayError,
  awayStarted,
  endAwayOps,
  tonightStarted,
  RAIDER_AWAY_CAP,
  bulkOps,
  awayRows,
  bulkEligible,
  countsLine,
  othersOut,
  countPosted,
  defaultNightId,
  eligibleIds,
  groupByPosted,
  keptNote,
  postChange,
  standingFor,
  monthKeyOf,
  monthView,
  myAnswerAccess,
  nightsByDate,
  nightsInMonth,
  pickReason,
  signupsReason,
  peopleFor,
  pruneSelection,
  sortedPlayers,
  toggleSelected,
  weeksFit,
  weeksOf,
} from '../../../renderer/calendar/month/logic';
import {
  CalendarConfig,
  nightsBetween,
  Night,
  SignupsData,
  AwayData,
} from '../../../renderer/calendar/model';

const config: CalendarConfig = {
  v: 1,
  tz: 'America/New_York',
  schedules: {
    sabcdef12: {
      days: [1, 2, 3],
      start: '20:00',
      end: '23:30',
      difficultyId: 16,
      from: '2026-01-01',
      until: null,
      title: 'Mythic',
    },
  },
  extra: {},
  cancelled: {},
  marks: {},
};

const players = {
  p3: {
    name: 'Zed',
    role: 'ranged' as const,
    discordId: null,
    note: '',
    order: 0,
  },
  p1: {
    name: 'Tanky',
    role: 'tank' as const,
    discordId: 'd1',
    note: '',
    order: 1,
  },
  p2: {
    name: 'Anna',
    role: 'tank' as const,
    discordId: null,
    note: '',
    order: 0,
  },
  p4: {
    name: 'Heal',
    role: 'healer' as const,
    discordId: null,
    note: '',
    order: 0,
  },
};

// A viewer in Paris (UTC+1 in December): the guild's 8 PM ET Monday is 2 AM Tuesday.
const parisDate = (ms: number) =>
  new Date(ms + 3600000).toISOString().slice(0, 10);
const parisMidnight = (date: string) =>
  Date.parse(`${date}T00:00:00Z`) - 3600000;

const dec = () => {
  const v = monthView('2026-12-01', parisMidnight);
  return { v, nights: nightsBetween(config, v.fromMs, v.toMs) };
};

describe('month grid', () => {
  it('keys a month by its first day', () => {
    expect(monthKeyOf('2026-12-19')).toBe('2026-12-01');
  });
  it('covers whole Sunday-first weeks and the nights in them', () => {
    const { v, nights } = dec();
    // December 2026 starts on a Tuesday: the grid begins Sunday Nov 29.
    expect(v.weeks[0][0].date).toBe('2026-11-29');
    expect(v.weeks).toHaveLength(5);
    expect(nights[0].date).toBe('2026-11-30');
    expect(nights[nights.length - 1].date).toBe('2026-12-30');
    expect(nightsInMonth(nights, '2026-12-01', parisDate)[0].date).toBe(
      '2026-11-30',
    );
    // Monday Nov 30 (guild) is Tuesday Dec 1 in Paris: in December.
    expect(
      nightsInMonth(nights, '2026-12-01', parisDate).some(
        (n) => n.date === '2026-11-30',
      ),
    ).toBe(true);
  });
  it('groups nights by date and finds their weeks', () => {
    const { nights } = dec();
    const by = nightsByDate(nights, parisDate);
    // Monday 8 PM ET is Tuesday 2 AM in Paris: the cell is the viewer's day.
    expect(by['2026-12-01']).toHaveLength(1);
    expect(by['2026-12-07']).toBeUndefined();
    expect(by['2026-12-08'][0].date).toBe('2026-12-07');
    expect(by['2026-12-04']).toBeUndefined();
    // Monday Nov 30 belongs to the week of Tuesday Nov 24.
    expect(weeksOf(nights)[0]).toBe('2026-11-24');
    expect(weeksFit(nights)).toBe(true);
  });
});

describe('default night', () => {
  it('is the next night that has not ended', () => {
    const { nights } = dec();
    const noon = Date.parse('2026-12-08T17:00:00Z'); // Tue 12:00 ET
    expect(defaultNightId(nights, noon)).toMatch(/^2026-12-08-/);
    // during the night: still that night
    expect(
      defaultNightId(
        nights,
        nights.find((n) => n.date === '2026-12-08')!.startAt + 3600000,
      ),
    ).toMatch(/^2026-12-08-/);
  });
  it('skips cancelled nights, and falls back to the last one', () => {
    const { nights } = dec();
    const noon = Date.parse('2026-12-08T17:00:00Z');
    const cancelled = nights.map((n) =>
      n.date === '2026-12-08' ? { ...n, cancelled: true } : n,
    );
    expect(defaultNightId(cancelled, noon)).toMatch(/^2026-12-09-/);
    expect(defaultNightId(nights, Date.parse('2027-02-01T00:00:00Z'))).toBe(
      nights[nights.length - 1].id,
    );
    expect(defaultNightId([], 0)).toBeNull();
  });
});

describe('who may post', () => {
  const night = nightsBetween(
    config,
    Date.parse('2026-12-08T00:00:00Z'),
    Date.parse('2026-12-09T12:00:00Z'),
  )[0];
  const before = night.startAt - 1000;
  const after = night.startAt + 1000;
  it('needs a card', () => {
    expect(
      myAnswerAccess(night, before, { pid: null, calendarEdit: true }).ok,
    ).toBe(false);
  });
  it('lets a raider answer before the start only', () => {
    expect(
      myAnswerAccess(night, before, { pid: 'p1', calendarEdit: false }).ok,
    ).toBe(true);
    const late = myAnswerAccess(night, after, {
      pid: 'p1',
      calendarEdit: false,
    });
    expect(late.ok).toBe(false);
    expect(late.reason).toMatch(/started/);
  });
  it('refuses a raider on a cancelled night', () => {
    const r = myAnswerAccess({ ...night, cancelled: true }, before, {
      pid: 'p1',
      calendarEdit: false,
    });
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/cancelled/);
  });
  it('lets an officer answer any time', () => {
    expect(
      myAnswerAccess(night, after, { pid: 'p1', calendarEdit: true }).ok,
    ).toBe(true);
    expect(
      myAnswerAccess({ ...night, cancelled: true }, after, {
        pid: 'p1',
        calendarEdit: true,
      }).ok,
    ).toBe(true);
  });
});

describe('people by post', () => {
  const night = nightsBetween(
    config,
    Date.parse('2026-12-08T00:00:00Z'),
    Date.parse('2026-12-09T12:00:00Z'),
  )[0];
  const signups: SignupsData = {
    nights: {
      [night.id]: {
        p1: { status: 'present', by: 'd1', at: 1 },
        p3: { status: 'late', note: 'Work', by: 'x', at: 1 },
      },
    },
  };
  const away: AwayData = {
    away: {
      aabcdef12: {
        pid: 'p2',
        from: '2026-12-01',
        to: '2026-12-10',
        by: 'x',
        note: 'Trip',
      },
    },
  };
  it('orders cards by role, then order', () => {
    expect(sortedPlayers(players).map(([id]) => id)).toEqual([
      'p2',
      'p1',
      'p4',
      'p3',
    ]);
  });
  it('reads posts and time away; everything else is In', () => {
    const rows = peopleFor(night, players, signups, away);
    const by = Object.fromEntries(rows.map((r) => [r.pid, r]));
    expect(by.p1).toMatchObject({ posted: 'in', note: '' });
    expect(by.p3).toMatchObject({ posted: 'late', note: 'Work' });
    expect(by.p2).toMatchObject({
      posted: 'out',
      away: true,
      onTimeAway: true,
      note: 'Trip',
    });
    expect(by.p4.posted).toBe('in');
  });
  it('groups and counts Out first', () => {
    const rows = peopleFor(night, players, signups, away);
    const groups = groupByPosted(rows);
    expect(groups.map((g) => g.posted)).toEqual(['out', 'late', 'in']);
    expect(groups[0].people.map((p) => p.pid)).toEqual(['p2']);
    const counts = countPosted(rows);
    expect(counts).toEqual({ out: 1, late: 1, in: 2 });
    expect(countsLine(counts)).toBe('1 out · 1 late · 2 in');
  });
  it('names who else is out in the grid, and hides at least two behind "more"', () => {
    const team = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        pid: `p${i}`,
        name: `N${i}`,
        role: 'melee' as const,
        posted: 'out' as const,
        note: '',
        away: false,
        onTimeAway: false,
      }));
    const late = {
      ...team(1)[0],
      pid: 'late',
      name: 'L',
      posted: 'late' as const,
    };
    expect(othersOut([...team(3), late], 'p1')).toEqual({
      names: ['N0', 'N2'],
      more: 0,
    });
    expect(othersOut(team(4), null).names).toHaveLength(4);
    expect(othersOut(team(5), null)).toEqual({
      names: ['N0', 'N1', 'N2'],
      more: 2,
    });
    expect(othersOut([late], null)).toEqual({ names: [], more: 0 });
  });
  it('an own answer beats time away, which still covers the night', () => {
    const own: SignupsData = {
      nights: { [night.id]: { p2: { status: 'present', by: 'x', at: 1 } } },
    };
    expect(standingFor(night, 'p2', own, away)).toEqual({
      posted: 'in',
      note: '',
      away: false,
      onTimeAway: true,
    });
  });
});

describe('postChange', () => {
  const here = { posted: 'in', note: '', away: false, onTimeAway: false };
  const gone = {
    posted: 'out' as const,
    note: 'Trip',
    away: true,
    onTimeAway: true,
  };
  it('posts out with the typed reason', () => {
    expect(postChange({ ...here, posted: 'in' }, 'out', ' Work ')).toEqual({
      status: 'absent',
      note: 'Work',
    });
  });
  it('In clears the answer and drops the reason', () => {
    expect(
      postChange({ ...here, posted: 'late', note: 'x' }, 'in', 'x'),
    ).toEqual({ status: null, note: '' });
  });
  it('In during time away stores present', () => {
    expect(postChange(gone, 'in', '')).toEqual({
      status: 'present',
      note: '',
    });
  });
  it('sends nothing when nothing changes', () => {
    expect(postChange({ ...here, posted: 'in' }, 'in', 'typed')).toBeNull();
    expect(postChange(gone, 'out', '')).toBeNull();
    expect(
      postChange({ ...here, posted: 'out', note: 'x' }, 'out', 'x'),
    ).toBeNull();
  });
  it('a time away note is not carried onto a post', () => {
    expect(keptNote(gone)).toBe('');
    expect(keptNote({ note: 'back at 9', away: false })).toBe('back at 9');
  });
});

describe('bulk selection', () => {
  const nights: Night[] = nightsBetween(
    config,
    Date.parse('2026-12-07T00:00:00Z'),
    Date.parse('2026-12-15T00:00:00Z'),
  );
  const now = nights[1].startAt - 1;
  it('only takes upcoming, uncancelled nights', () => {
    expect(bulkEligible(nights[0], now)).toBe(false);
    expect(bulkEligible(nights[1], now)).toBe(true);
    expect(bulkEligible({ ...nights[1], cancelled: true }, now)).toBe(false);
    expect(eligibleIds(nights, now)).toEqual(nights.slice(1).map((n) => n.id));
  });
  it('toggles and prunes', () => {
    expect(toggleSelected([], 'a')).toEqual(['a']);
    expect(toggleSelected(['a', 'b'], 'a')).toEqual(['b']);
    expect(
      pruneSelection([nights[0].id, nights[1].id, 'gone'], nights, now),
    ).toEqual([nights[1].id]);
  });
});

describe('posting several nights', () => {
  const nights = nightsBetween(
    config,
    Date.parse('2026-12-07T00:00:00Z'),
    Date.parse('2026-12-15T12:00:00Z'),
  );
  const none = () => undefined;
  const paths = (ops: ReturnType<typeof bulkOps>) =>
    Object.values(ops)
      .flat()
      .map((o) => (o as { path: string[] }).path[1]);

  it('writes one list per raid week', () => {
    const ops = bulkOps(nights, 'p1', 'late', 'd1', '  Work  ', 5, none, null);
    expect(Object.keys(ops)).toEqual(['2026-12-01', '2026-12-08']);
    expect(ops['2026-12-08']).toHaveLength(3);
    expect(ops['2026-12-01'][0]).toEqual({
      op: 'set',
      path: ['nights', nights[0].id, 'p1'],
      value: { status: 'late', by: 'd1', at: 5, note: 'Work' },
    });
  });
  it('I can make it clears only what is stored', () => {
    const stored: SignupsData = {
      nights: { [nights[0].id]: { p1: { status: 'absent', by: 'd', at: 1 } } },
    };
    const ops = bulkOps(nights, 'p1', 'in', 'd1', '', 5, () => stored, null);
    expect(ops).toEqual({
      '2026-12-01': [{ op: 'del', path: ['nights', nights[0].id, 'p1'] }],
    });
    expect(bulkOps(nights, 'p1', 'in', 'd1', '', 5, none, null)).toEqual({});
  });
  it('I can make it stores present inside time away, night by night', () => {
    const away: AwayData = {
      away: {
        a1: {
          pid: 'p1',
          from: nights[0].date,
          to: nights[0].date,
          by: 'd1',
        },
      },
    };
    const ops = bulkOps(nights, 'p1', 'in', 'd1', '', 5, none, away);
    expect(paths(ops)).toEqual([nights[0].id]);
    expect(ops['2026-12-01'][0]).toMatchObject({
      value: { status: 'present' },
    });
  });
  it('keeps the reason of a night already posted that way', () => {
    const stored: SignupsData = {
      nights: {
        [nights[0].id]: {
          p1: { status: 'absent', note: 'Work', by: 'd', at: 1 },
        },
      },
    };
    const ops = bulkOps(nights, 'p1', 'out', 'd1', ' ', 5, () => stored, null);
    expect(paths(ops)).toEqual(nights.slice(1).map((n) => n.id));
  });
});

describe('time away', () => {
  it('checks the dates', () => {
    expect(awayError('2026-12-01', '2026-12-10')).toBeNull();
    expect(awayError('2026-12-01', '2026-12-01')).toBeNull();
    expect(awayError('', '2026-12-10')).toMatch(/Pick/);
    expect(awayError('2026-12-10', '2026-12-01')).toMatch(/before/);
  });
  it('allows exactly 180 days', () => {
    expect(awayError('2026-01-01', '2026-06-29')).toBeNull(); // day 180
    expect(awayError('2026-01-01', '2026-06-30')).toMatch(/180/);
  });
  const away: AwayData = {
    away: {
      amine: { pid: 'p1', from: '2026-12-20', to: '2026-12-22', by: 'd1' },
      aother: { pid: 'p2', from: '2026-12-10', to: '2026-12-12', by: 'x' },
      aold: { pid: 'p1', from: '2026-11-01', to: '2026-11-02', by: 'd1' },
    },
  };
  it('lists mine, or everyone for officers, not the past', () => {
    const mine = awayRows(
      away,
      players,
      { pid: 'p1', calendarEdit: false },
      '2026-12-05',
    );
    expect(mine.map((r) => r.id)).toEqual(['amine']);
    const all = awayRows(
      away,
      players,
      { pid: 'p1', calendarEdit: true },
      '2026-12-05',
    );
    expect(all.map((r) => [r.id, r.name, r.mine])).toEqual([
      ['aother', 'Anna', false],
      ['amine', 'Tanky', true],
    ]);
    expect(
      awayRows(away, players, { pid: null, calendarEdit: false }, '2026-12-05'),
    ).toEqual([]);
  });
});

describe('signups readiness', () => {
  const night = nightsBetween(
    config,
    Date.parse('2026-12-08T00:00:00Z'),
    Date.parse('2026-12-09T12:00:00Z'),
  )[0];
  it('says why a week cannot be answered yet', () => {
    expect(signupsReason('ready')).toBe('');
    expect(signupsReason('loading')).toMatch(/Loading/);
    expect(signupsReason('failed')).toMatch(/Couldn't load/);
    expect(signupsReason(undefined)).toMatch(/Couldn't load/);
  });
  it('explains why a night cannot be picked', () => {
    const before = night.startAt - 1000;
    expect(pickReason(night, before, 'ready')).toBe('');
    expect(pickReason(night, before, 'loading')).toMatch(/Loading/);
    expect(pickReason(night, night.startAt + 1, 'ready')).toBe(
      'Already started',
    );
    expect(pickReason({ ...night, cancelled: true }, before, 'ready')).toBe(
      'Cancelled',
    );
  });
});

describe('time away rules for raiders', () => {
  const today = '2026-12-05';
  const row = {
    id: 'a1',
    name: 'Tanky',
    mine: true,
    pid: 'p1',
    from: '2026-12-01',
    to: '2026-12-10',
    by: 'd1',
    note: 'Trip',
  };
  it('a started entry can only be ended early', () => {
    expect(awayStarted(row, today)).toBe(true);
    expect(awayAction(row, false, today)).toBe('end');
    const later = { from: '2026-12-05', to: '2026-12-10' };
    expect(awayAction(later, false, today)).toBe('remove');
    expect(awayAction({ ...later, from: '2026-12-20' }, false, today)).toBe(
      'remove',
    );
  });
  it('has nothing to end on a started entry that stops before the open date', () => {
    expect(awayAction({ ...row, to: '2026-12-04' }, false, today)).toBe('none');
    expect(awayAction({ ...row, to: today }, false, today)).toBe('end');
    expect(awayAction({ ...row, to: '2026-12-04' }, true, today)).toBe(
      'remove',
    );
  });
  it('officers always remove', () => {
    expect(awayAction(row, true, today)).toBe('remove');
  });
  it('ending early keeps the entry and sets to = yesterday', () => {
    expect(endAwayOps(row, today, 'd1')).toEqual([
      {
        op: 'set',
        path: ['away', 'a1'],
        value: {
          pid: 'p1',
          from: '2026-12-01',
          to: '2026-12-04',
          by: 'd1',
          note: 'Trip',
        },
      },
    ]);
  });
  it('ending early keeps tonight once a raid has started', () => {
    const [op] = endAwayOps(row, today, 'd1', true);
    expect((op as { value: { to: string } }).value.to).toBe(today);
    const config = {
      tz: 'America/New_York',
      schedules: {},
      extra: {
        '2026-12-05-xraid0001': {
          date: '2026-12-05',
          start: '20:00',
          end: '23:30',
          difficultyId: 16 as const,
        },
      },
      cancelled: {},
    };
    const at = (iso: string) => tonightStarted(config, Date.parse(iso));
    expect(at('2026-12-06T00:30:00Z')).toBe(false); // 19:30 in New York
    expect(at('2026-12-06T04:50:00Z')).toBe(true); // 23:50
  });
  it('ending early names the sender, not whoever added the entry', () => {
    // An officer (d9) added it; the raider (d1) ends it: the server needs by = d1.
    const byOfficer = { ...row, by: 'd9' };
    const [op] = endAwayOps(byOfficer, today, 'd1');
    expect((op as { value: { by: string } }).value.by).toBe('d1');
  });
  it('raiders cannot start before today, nor keep more than 20 upcoming', () => {
    expect(awayAddError('2026-12-04', '2026-12-06', false, today, 0)).toMatch(
      /before today/,
    );
    expect(
      awayAddError('2026-12-05', '2026-12-06', false, today, 0),
    ).toBeNull();
    expect(
      awayAddError('2026-12-05', '2026-12-06', false, today, RAIDER_AWAY_CAP),
    ).toMatch(/At most 20/);
  });
  it('officers may back-date and ignore the cap', () => {
    expect(
      awayAddError('2026-12-01', '2026-12-06', true, today, 99),
    ).toBeNull();
    expect(awayAddError('2026-12-06', '2026-12-01', true, today, 0)).toMatch(
      /before/,
    );
  });
});
