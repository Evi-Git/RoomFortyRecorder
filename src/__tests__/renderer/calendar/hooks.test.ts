/** Shared calendar hooks and words (useCalendar.ts, signupSlots.ts, format.ts). */
// The hooks module pulls in the Electron bridge; only sendAnswer is used here.
jest.mock('../../../renderer/plans/usePlanDoc', () => ({}));
jest.mock('../../../renderer/usePermissions', () => ({}));
jest.mock('../../../renderer/roster/useRoster', () => ({}));

import { assignSlots, sameSlots } from '../../../renderer/calendar/signupSlots';
import { cleanNote, guildTime } from '../../../renderer/calendar/format';
import {
  sendAnswer,
  sendPost,
  SignupsWeeks,
} from '../../../renderer/calendar/useCalendar';
import type { Night } from '../../../renderer/calendar/model';

describe('assignSlots', () => {
  it('fills free slots in order', () => {
    expect(assignSlots([], ['a', 'b', 'c'], 4)).toEqual(['a', 'b', 'c', null]);
  });
  it('keeps weeks that stay in their slot when the list moves', () => {
    const prev = assignSlots([], ['a', 'b', 'c', 'd', 'e'], 7);
    // Next month: the first two weeks are gone, two new ones come.
    const next = assignSlots(prev, ['c', 'd', 'e', 'f', 'g'], 7);
    expect(next[2]).toBe('c');
    expect(next[3]).toBe('d');
    expect(next[4]).toBe('e');
    expect(next.slice(0, 2).sort()).toEqual(['f', 'g']);
    expect(next.slice(5)).toEqual([null, null]);
  });
  it('gives a returning week a slot and drops extras past the count', () => {
    expect(assignSlots(['a', null], ['b', 'a', 'c'], 2)).toEqual(['a', 'b']);
  });
  it('is stable when nothing changes', () => {
    const prev = assignSlots([], ['a', 'b'], 3);
    expect(sameSlots(assignSlots(prev, ['b', 'a'], 3), prev)).toBe(true);
  });
});

describe('cleanNote', () => {
  it('drops control characters like the server refuses them, trims, caps', () => {
    expect(cleanNote('  a\u0000b\nc\u007f ', 120)).toBe('abc');
    expect(cleanNote('x'.repeat(200), 120)).toHaveLength(120);
  });
});

describe('guildTime', () => {
  const ms = Date.UTC(2026, 11, 8, 9, 0);
  it("names the guild's weekday when its date isn't the viewer's", () => {
    // 22:00 Monday in Pago Pago; on the viewer's clock it is already Tuesday.
    expect(guildTime(ms, 'Pacific/Pago_Pago')).toMatch(/^Mon 10:00 PM /);
  });
  it('is empty when the guild reads the viewer clock', () => {
    const own = Intl.DateTimeFormat().resolvedOptions().timeZone;
    expect(guildTime(ms, own)).toBe('');
  });
});

describe('sendAnswer', () => {
  const night = { id: '2026-12-08-sabc', week: '2026-12-08' } as Night;
  const weeksOf = (status: string) => {
    const send = jest.fn();
    const weeks = {
      byWeek: { [night.week]: { status, send } },
    } as unknown as SignupsWeeks;
    return { weeks, send };
  };
  it('sends nothing unless the week is loaded', () => {
    ['loading', 'failed'].forEach((status) => {
      const { weeks, send } = weeksOf(status);
      expect(sendAnswer(weeks, night, 'p1', 'present', 'd1')).toBe(false);
      expect(send).not.toHaveBeenCalled();
    });
  });
  it("pins the op to the night's own week and cleans the note", () => {
    const { weeks, send } = weeksOf('ready');
    expect(sendAnswer(weeks, night, 'p1', 'late', 'd1', ' hi\u0000 ')).toBe(
      true,
    );
    expect(send).toHaveBeenCalledTimes(1);
    const [ops, options] = send.mock.calls[0];
    expect(options).toEqual({ docId: '2026-12-08' });
    expect(JSON.stringify(ops)).toContain('"note":"hi"');
  });
});

describe('sendPost', () => {
  const night = { id: '2026-12-08-sabc', week: '2026-12-08' } as Night;
  const send = jest.fn();
  const weeks = {
    byWeek: { [night.week]: { status: 'ready', send } },
  } as unknown as SignupsWeeks;
  const me = {
    pid: 'p1',
    posted: 'in' as const,
    note: '',
    away: false,
    onTimeAway: false,
  };
  it('posts out with the reason, and nothing when nothing changes', () => {
    sendPost(weeks, night, me, 'in', 'x', 'd1');
    expect(send).not.toHaveBeenCalled();
    sendPost(weeks, night, me, 'out', 'Work', 'd1');
    expect(send.mock.calls[0][0][0].value).toMatchObject({
      status: 'absent',
      note: 'Work',
    });
  });
});
