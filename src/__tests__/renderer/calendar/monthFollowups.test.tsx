/** @jest-environment jsdom */
// Two raiders with one name in the grid; one Try again for two failed loads.
import React from 'react';
import { render, screen } from '@testing-library/react';
import MonthGrid from '../../../renderer/calendar/month/MonthGrid';
import NightDetail from '../../../renderer/calendar/month/NightDetail';
import {
  localDateOf,
  monthView,
  retryFailed,
} from '../../../renderer/calendar/month/logic';

test('Try again reloads everything that failed, and is not there otherwise', () => {
  const week = jest.fn();
  const away = jest.fn();
  const retry = (a: string | undefined, b: string) =>
    retryFailed({ status: a, reload: week }, { status: b, reload: away });
  retry('failed', 'failed')?.();
  expect([week, away].map((f) => f.mock.calls.length)).toEqual([1, 1]);
  retry('ready', 'failed')?.();
  expect([week, away].map((f) => f.mock.calls.length)).toEqual([1, 2]);
  expect(retry('ready', 'loading')).toBeUndefined();
  expect(retry(undefined, 'ready')).toBeUndefined();
});

test('Try again only stands beside the reason it can fix', () => {
  const night = {
    id: '2026-12-24-sabcdef',
    startAt: Date.parse('2026-12-24T20:00:00-05:00'),
    difficultyId: 16,
    title: '',
  } as unknown as React.ComponentProps<typeof NightDetail>['night'];
  const person = {
    pid: 'p1',
    name: 'Aldra',
    role: 'healer',
    posted: 'none',
    note: '',
  } as unknown as React.ComponentProps<typeof NightDetail>['people'][number];
  const detail = (reason: string, myPid: string | null = 'p1') => (
    <NightDetail
      night={night}
      tz="America/New_York"
      people={[person]}
      myPid={myPid}
      access={{ ok: false, reason }}
      canEditAll={false}
      cancelNote=""
      canSend
      signupsProblem="Couldn't load time away."
      onRetry={() => {}}
      onPost={() => {}}
    />
  );
  const button = () => screen.queryByRole('button', { name: 'Try again' });
  const view = render(detail('This raid is over.'));
  expect(button()).toBeNull();
  view.rerender(detail("Couldn't load time away."));
  expect(button()).toBeTruthy();
  // No roster card: the load problem still comes first.
  view.rerender(detail('Claim your spot on the roster first.', null));
  expect(screen.getByRole('note').textContent).toContain(
    "Couldn't load time away.",
  );
  expect(button()).toBeTruthy();
});

test('two raiders with the same name are both listed, without a key warning', () => {
  const error = jest.spyOn(console, 'error').mockImplementation(() => {});
  const startAt = Date.parse('2026-12-24T20:00:00-05:00');
  const night = {
    id: '2026-12-24-sabcdef',
    startAt,
    endAt: startAt + 3 * 3600_000,
    difficultyId: 16,
    title: '',
  } as unknown as React.ComponentProps<
    typeof MonthGrid
  >['byDate'][string][number];
  render(
    <MonthGrid
      monthKey="2026-12-01"
      weeks={monthView('2026-12-01').weeks}
      byDate={{ [localDateOf(startAt)]: [night] }}
      tz="America/New_York"
      today="2026-12-20"
      now={startAt - 86_400_000}
      selectedId={null}
      picked={null}
      pickReason={() => ''}
      info={() => ({
        mine: null,
        counts: { in: 18, out: 2, late: 0 } as never,
        out: { names: ['Aldra', 'Aldra'], more: 0 },
      })}
      onSelect={() => {}}
      onMonth={() => {}}
    />,
  );
  expect(screen.getAllByText('Aldra')).toHaveLength(2);
  expect(error).not.toHaveBeenCalled();
  error.mockRestore();
});
