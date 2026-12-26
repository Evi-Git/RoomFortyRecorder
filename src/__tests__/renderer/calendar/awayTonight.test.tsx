/** @jest-environment jsdom */
// Once tonight's raid has started the server treats today as past for time
// away. The app must offer what the server accepts.
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import AwaySection from '../../../renderer/calendar/month/AwaySection';
import {
  awayAction,
  awayOpenDate,
  endAwayOps,
} from '../../../renderer/calendar/month/logic';

// Thursdays 8 PM to 11 PM; 2026-12-24 is a Thursday.
const config = {
  tz: 'America/New_York',
  schedules: {
    sabcdef: {
      days: [4],
      start: '20:00',
      end: '23:00',
      difficultyId: 16 as const,
      title: '',
      from: '2026-12-01',
      until: null,
    },
  },
};
const at = (time: string) => Date.parse(`2026-12-24T${time}:00-05:00`);
const entry = {
  id: 'a1',
  pid: 'p1',
  name: 'Aa',
  mine: true,
  from: '2026-12-24',
  to: '2026-12-27',
  by: 'd1',
};

test('an entry from today: Remove before the raid, End early after it starts', () => {
  const before = awayOpenDate(config, at('19:00'));
  const after = awayOpenDate(config, at('21:00'));
  expect([before, after]).toEqual(['2026-12-24', '2026-12-25']);
  expect(awayAction(entry, false, before)).toBe('remove');
  expect(awayAction(entry, false, after)).toBe('end');
  // Ending it then keeps tonight away, as the server requires.
  expect(endAwayOps(entry, after, 'd1')[0]).toMatchObject({
    value: { to: '2026-12-24' },
  });
});

test('after the start the form offers no time away from today', () => {
  render(
    <AwaySection
      rows={[entry]}
      today="2026-12-24"
      open="2026-12-25"
      players={[{ pid: 'p1', name: 'Aa' }]}
      defaultPid="p1"
      canPickPlayer={false}
      canAdd
      addReason=""
      canChange
      canRemove={() => true}
      onAdd={() => {}}
      onRemove={() => {}}
      onEnd={() => {}}
      upcomingMine={1}
      guildZone=""
    />,
  );
  screen.getByRole('button', { name: /^End time away early/ });
  const from = screen.getByLabelText('Away from') as HTMLInputElement;
  expect(from.min).toBe('2026-12-25');
  fireEvent.change(from, { target: { value: '2026-12-24' } });
  screen.getByText(/time away can start tomorrow at the earliest/);
  const add = screen.getByRole('button', { name: 'Add time away' });
  expect((add as HTMLButtonElement).disabled).toBe(true);
});

test('an entry ending today, once the raid has started, has no button', () => {
  render(
    <AwaySection
      rows={[{ ...entry, from: '2026-12-22', to: '2026-12-24' }]}
      today="2026-12-24"
      open="2026-12-25"
      players={[{ pid: 'p1', name: 'Aa' }]}
      defaultPid="p1"
      canPickPlayer={false}
      canAdd
      addReason=""
      canChange
      canRemove={() => true}
      onAdd={() => {}}
      onRemove={() => {}}
      onEnd={() => {}}
      upcomingMine={1}
      guildZone=""
    />,
  );
  expect(screen.queryByRole('button', { name: /^(End|Remove)/ })).toBeNull();
});
