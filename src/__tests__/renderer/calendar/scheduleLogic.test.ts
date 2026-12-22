import {
  daysText,
  changeKind,
  cleanNote,
  cleanTitle,
  describeChange,
  difficultyLabel,
  editOps,
  editStart,
  emptyExtra,
  emptyForm,
  endDefault,
  endProblem,
  endsNextDay,
  extraBody,
  extraProblem,
  formProblem,
  hint12,
  kindOf,
  recentExtraCount,
  retitleOps,
  runningCount,
  scheduleBody,
  splitSchedules,
  timeSpan,
  weeksAheadRange,
  zoneChoices,
} from '../../../renderer/calendar/schedule/logic';
import { shortNight } from '../../../renderer/clock';
import { zonedDate } from '../../../renderer/calendar/model';
import type { Schedule } from '../../../renderer/calendar/model';

const base: Schedule = {
  days: [1, 2, 3],
  start: '20:00',
  end: '23:30',
  difficultyId: 16,
  from: '2026-11-01',
  until: null,
};
const fmt = (d: string) => d.slice(5);

describe('words', () => {
  test('days read Monday first, Sunday last', () => {
    expect(daysText([3, 1, 2])).toBe('Mon, Tue, Wed');
    expect(daysText([0, 6, 5])).toBe('Fri, Sat, Sun');
  });
  test('12-hour hint', () => {
    expect(hint12('20:00')).toBe('8:00 PM');
    expect(hint12('00:15')).toBe('12:15 AM');
    expect(hint12('12:00')).toBe('12:00 PM');
    expect(hint12('25:00')).toBe('');
  });
  test('past midnight', () => {
    expect(endsNextDay('22:00', '01:00')).toBe(true);
    expect(endsNextDay('20:00', '23:30')).toBe(false);
    expect(timeSpan('22:00', '01:00')).toBe('10:00 PM – 1:00 AM (+1 day)');
  });
});

describe('time zones', () => {
  test('the viewer zone and the current zone are offered once', () => {
    const groups = zoneChoices('Asia/Tokyo', 'Europe/Madrid');
    const all = groups.flatMap((g) => g.zones.map(([z]) => z));
    expect(all).toContain('America/New_York');
    expect(all.filter((z) => z === 'Europe/Madrid')).toHaveLength(1);
    expect(all.filter((z) => z === 'Asia/Tokyo')).toHaveLength(1);
  });
  test('a common zone as the viewer zone is not repeated', () => {
    const all = zoneChoices('America/New_York', 'America/New_York').flatMap(
      (g) => g.zones.map(([z]) => z),
    );
    expect(all.filter((z) => z === 'America/New_York')).toHaveLength(1);
  });
});

describe('form checks', () => {
  const ok = { ...emptyForm('2026-12-01'), days: [1] };
  const room = { scheduleCount: 1, adds: true };
  test('a good form passes', () => {
    expect(formProblem(ok, room)).toBeNull();
  });
  test.each([
    [{ days: [] }, /day/],
    [{ start: '8pm' }, /Start/],
    [{ end: '24:00' }, /End/],
    [{ title: 'x'.repeat(41) }, /40/],
    [{ from: '2026-02-31' }, /date/],
  ])('refuses %j', (patch, re) => {
    expect(formProblem({ ...ok, ...patch }, room)).toMatch(re);
  });
  test('20 schedules is the limit, for adds only', () => {
    expect(formProblem(ok, { scheduleCount: 20, adds: true })).toMatch(/20/);
    expect(formProblem(ok, { scheduleCount: 20, adds: false })).toBeNull();
  });
  test('body is trimmed, ordered, and has no empty title', () => {
    expect(scheduleBody({ ...ok, days: [3, 1, 0], title: '  ' })).toEqual({
      days: [1, 3, 0],
      start: '20:00',
      end: '23:30',
      difficultyId: 16,
      until: null,
    });
    expect(scheduleBody({ ...ok, title: ' Mythic ' }).title).toBe('Mythic');
  });
});

describe('current, upcoming and past', () => {
  test('kinds', () => {
    expect(kindOf(base, '2026-12-01')).toBe('current');
    expect(kindOf(base, '2026-10-01')).toBe('upcoming');
    expect(kindOf({ ...base, until: '2026-11-30' }, '2026-12-01')).toBe('past');
    // the last day itself is still current
    expect(kindOf({ ...base, until: '2026-12-01' }, '2026-12-01')).toBe(
      'current',
    );
  });
  test('split sorts both lists', () => {
    const got = splitSchedules(
      {
        sb: { ...base, from: '2026-12-20' },
        sa: base,
        sp1: { ...base, from: '2026-01-01', until: '2026-02-01' },
        sp2: { ...base, from: '2026-03-01', until: '2026-04-01' },
      },
      '2026-12-01',
    );
    expect(got.active.map(([id]) => id)).toEqual(['sa', 'sb']);
    expect(got.past.map(([id]) => id)).toEqual(['sp2', 'sp1']);
  });
  test('ending: default and check', () => {
    expect(endDefault(base, '2026-12-01')).toBe('2026-12-01');
    expect(endDefault({ ...base, from: '2027-01-01' }, '2026-12-01')).toBe(
      '2027-01-01',
    );
    expect(endProblem(base, '2026-10-31', '2026-10-01')).toMatch(/starts/);
    expect(endProblem(base, '2026-11-01', '2026-10-01')).toBeNull();
    expect(endProblem(base, 'nope', '2026-10-01')).toMatch(/date/);
    // R5: not before today
    expect(endProblem(base, '2026-11-20', '2026-12-01')).toMatch(/today/);
    expect(endProblem(base, '2026-12-01', '2026-12-01')).toBeNull();
  });
});

describe('describeChange', () => {
  const next = (patch: Partial<Schedule>) => ({
    days: base.days,
    start: base.start,
    end: base.end,
    difficultyId: base.difficultyId,
    until: null,
    ...patch,
  });
  test('adds and ends days', () => {
    expect(
      describeChange(base, next({ days: [2, 3, 4] }), '2026-12-10', fmt),
    ).toBe(
      'Adds Thu nights from 12-10; Mon nights end after 12-09. Post outs, cancellations and marks for nights from 12-10 on start over.',
    );
  });
  test('time change on kept days', () => {
    expect(
      describeChange(base, next({ start: '19:00' }), '2026-12-10', fmt),
    ).toBe(
      'Mon, Tue, Wed nights from 12-10: now 7:00 PM – 11:30 PM. Post outs, cancellations and marks for nights from 12-10 on start over.',
    );
  });
  test('nothing and title only', () => {
    expect(describeChange(base, next({}), '2026-12-10', fmt)).toBe(
      'Nothing changes.',
    );
    expect(
      describeChange(base, next({ title: 'Heroic night' }), '2026-12-10', fmt),
    ).toMatch(/title/);
  });
  test('a split says the post outs from that date on start over', () => {
    expect(
      describeChange(base, next({ start: '19:00' }), '2026-12-10', fmt),
    ).toBe(
      'Mon, Tue, Wed nights from 12-10: now 7:00 PM – 11:30 PM. Post outs, cancellations and marks for nights from 12-10 on start over.',
    );
  });
  test('a title-only change keeps the post outs', () => {
    expect(
      describeChange(base, next({ title: 'Heroic night' }), '2026-12-10', fmt),
    ).toMatch(/stay/);
  });
  test('a schedule that has not started is replaced', () => {
    expect(
      describeChange(
        { ...base, from: '2026-12-20' },
        next({ start: '19:00' }),
        '2026-12-10',
        fmt,
      ),
    ).toMatch(/replaced/);
  });
});

describe('one-off nights', () => {
  test('checks', () => {
    const f = emptyExtra('2026-12-12');
    expect(extraProblem(f, { extraCount: 0 })).toBeNull();
    expect(extraProblem({ ...f, start: '' }, { extraCount: 0 })).toMatch(
      /Start/,
    );
    expect(extraProblem(f, { extraCount: 200 })).toMatch(/200/);
  });
});

describe('fix round: R3, R5, R4 checks', () => {
  const ok = { ...emptyForm('2026-12-06'), days: [1] };
  test('R5: an edit cannot apply before today, nor after the end', () => {
    const room = { scheduleCount: 1, adds: true };
    expect(
      formProblem(ok, { ...room, edit: { today: '2026-12-07', until: null } }),
    ).toMatch(/today or later/);
    expect(
      formProblem(ok, { ...room, edit: { today: '2026-12-01', until: null } }),
    ).toBeNull();
    expect(
      formProblem(ok, {
        ...room,
        edit: { today: '2026-12-01', until: '2026-12-05' },
      }),
    ).toMatch(new RegExp(`ends on ${shortNight('2026-12-05')}`));
  });
  test('R5: a new schedule may start in the past', () => {
    expect(
      formProblem(emptyForm('2026-01-01'), { scheduleCount: 0, adds: true }),
    ).toMatch(/day/); // only the missing day is wrong
    expect(
      formProblem(
        { ...emptyForm('2026-01-01'), days: [1] },
        { scheduleCount: 0, adds: true },
      ),
    ).toBeNull();
  });
  test('R3: only running schedules count toward the cap', () => {
    const schedules: Record<string, Schedule> = {
      a: base,
      b: { ...base, until: '2026-11-30' },
      c: { ...base, from: '2027-01-01' },
    };
    expect(runningCount(schedules, '2026-12-01')).toBe(2);
    expect(formProblem(ok, { scheduleCount: 20, adds: true })).toMatch(
      /20 running/,
    );
  });
});

describe('wave 4 nf2: N3 what kind of edit is this', () => {
  const next = (patch: Partial<Schedule> = {}) => ({
    days: [3, 2, 1],
    start: base.start,
    end: base.end,
    difficultyId: base.difficultyId,
    until: null,
    ...patch,
  });
  const NEXT_WEEK = '2026-12-10';
  test('nothing changed (the day order does not count) is none', () => {
    expect(changeKind(base, next(), NEXT_WEEK)).toBe('none');
    expect(editOps('sabcdef', base, next(), NEXT_WEEK)).toEqual([]);
  });
  test('a title only is changed in place, not split', () => {
    expect(changeKind(base, next({ title: 'Prog' }), NEXT_WEEK)).toBe('title');
    expect(
      editOps('sabcdef', base, next({ title: 'Prog' }), NEXT_WEEK),
    ).toEqual([
      { op: 'set', path: ['schedules', 'sabcdef', 'title'], value: 'Prog' },
    ]);
  });
  test('clearing the title deletes it in place', () => {
    const titled = { ...base, title: 'Prog' };
    expect(changeKind(titled, next(), NEXT_WEEK)).toBe('title');
    expect(editOps('sabcdef', titled, next(), NEXT_WEEK)).toEqual([
      { op: 'del', path: ['schedules', 'sabcdef', 'title'] },
    ]);
    expect(retitleOps('sabcdef', undefined)).toHaveLength(1);
  });
  test('days, times or difficulty on a running schedule split it', () => {
    ['days', 'start', 'end', 'difficultyId'].forEach((field) => {
      const patch =
        field === 'days'
          ? { days: [1, 2] }
          : field === 'start'
            ? { start: '19:00' }
            : field === 'end'
              ? { end: '23:00' }
              : { difficultyId: 15 as const };
      expect(changeKind(base, next(patch), NEXT_WEEK)).toBe('split');
    });
    const ops = editOps('sabcdef', base, next({ start: '19:00' }), NEXT_WEEK);
    expect(ops).toHaveLength(2);
    expect(ops[0]).toEqual({
      op: 'set',
      path: ['schedules', 'sabcdef', 'until'],
      value: '2026-12-09',
    });
  });
  test('a schedule that has not started is replaced under its own id', () => {
    const future = { ...base, from: '2026-12-20' };
    expect(changeKind(future, next({ start: '19:00' }), NEXT_WEEK)).toBe(
      'replace',
    );
    expect(
      editOps('sabcdef', future, next({ start: '19:00' }), NEXT_WEEK)[0].path,
    ).toEqual(['schedules', 'sabcdef']);
  });
});

describe('wave 4 nf2: N16 edit ending today, dates, DST', () => {
  test('an edit of a schedule that ends today opens on today, with no error', () => {
    const ends = { ...base, until: '2026-12-05' };
    const from = editStart(ends, '2026-12-06');
    expect(from).toBe('2026-12-05');
    expect(
      formProblem(
        { ...emptyForm(from), days: [1] },
        {
          scheduleCount: 1,
          adds: false,
          edit: { today: '2026-12-05', until: ends.until },
        },
      ),
    ).toBeNull();
    expect(editStart(base, '2026-12-06')).toBe('2026-12-06');
    expect(editStart({ ...base, until: '2026-12-20' }, '2026-12-06')).toBe(
      '2026-12-06',
    );
  });
  test('messages name dates the way the page does, not as yyyy-mm-dd', () => {
    const problem = formProblem(
      { ...emptyForm('2026-12-10'), days: [1] },
      {
        scheduleCount: 1,
        adds: false,
        edit: { today: '2026-12-01', until: '2026-12-05' },
      },
    )!;
    expect(problem).toContain(shortNight('2026-12-05'));
    expect(problem).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    const ending = endProblem(
      { ...base, from: '2026-12-20' },
      '2026-12-19',
      '2026-12-01',
    )!;
    expect(ending).toContain(shortNight('2026-12-20'));
    expect(ending).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });
  test('the eight weeks end at guild midnight of a calendar date, across DST', () => {
    // US clocks go forward on 2027-03-14: 8 weeks from 2027-03-08 span it.
    const { from, to } = weeksAheadRange('2027-03-08', 'America/New_York', 8);
    expect(zonedDate(from, 'America/New_York')).toBe('2027-03-08');
    expect(zonedDate(to, 'America/New_York')).toBe('2027-05-03');
    expect(zonedDate(to - 1, 'America/New_York')).toBe('2027-05-02');
    // Raw 8 * 7 * 24 h would land an hour off (23:00 the night before).
    expect(to - from).not.toBe(8 * 7 * 86400000);
  });
});

describe('wave 4 nf2: N9 one-off cap counts the last year only', () => {
  const key = (date: string, n: number) =>
    `${date}-x${String(n).padStart(6, '0')}`;
  test('old nights do not count, recent and future ones do', () => {
    const extra: Record<string, unknown> = {};
    for (let i = 0; i < 250; i += 1) extra[key('2025-01-01', i)] = {};
    extra[key('2025-12-05', 1)] = {}; // exactly a year back: counts
    extra[key('2025-12-04', 2)] = {}; // a day older: does not
    extra[key('2026-12-12', 3)] = {};
    extra['not-a-night-id'] = {};
    expect(recentExtraCount(extra, '2026-12-05')).toBe(2);
  });
  test('an old pile no longer blocks adding a night', () => {
    const extra: Record<string, unknown> = {};
    for (let i = 0; i < 250; i += 1) extra[key('2024-01-01', i)] = {};
    const count = recentExtraCount(extra, '2026-12-05');
    expect(
      extraProblem(emptyExtra('2026-12-12'), { extraCount: count }),
    ).toBeNull();
  });
});

describe('wave 4 nf2: N17 titles and labels', () => {
  test('control characters are stripped from titles and notes, like the server', () => {
    expect(cleanTitle('  Pro\u0000g\n\tnight\u0085 ')).toBe('Prognight');
    expect(
      scheduleBody({ ...emptyForm('2026-12-06'), days: [1], title: 'A\u0007B' })
        .title,
    ).toBe('AB');
    expect(
      extraBody({ ...emptyExtra('2026-12-12'), title: 'X\u007fY' }).title,
    ).toBe('XY');
    expect(cleanNote('no\u0000te')).toBe('note');
  });
  test('an unknown difficulty has no raw id in its label', () => {
    expect(difficultyLabel(99)).toBe('Other difficulty');
    expect(difficultyLabel(99)).not.toMatch(/99/);
  });
});
