/** @jest-environment jsdom */
// More recently pulled bosses than a setup holds (a new season): the newest
// ones are ticked, not the lowest encounter ids.
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import StartSetup from '../../../renderer/roster/setups/StartSetup';

const DAY = 86400000;

const bosses = (count: number, from: number, name: string, ago: number) =>
  Array.from({ length: count }, (_, i) => ({
    encounterId: from + i,
    encounterName: `${name} ${i + 1}`,
    difficultyId: 15,
    pulls: 5,
    kills: 0,
    lastPullAt: Date.now() - ago * DAY,
    hasTimeline: false,
  }));

test('every new boss is ticked when old ones have to be cut', () => {
  const onStart = jest.fn();
  render(
    <StartSetup
      bosses={[...bosses(9, 3100, 'Old', 20), ...bosses(6, 3300, 'New', 1)]}
      difficultyId={15}
      week="2027-03-02"
      canEdit
      onStart={onStart}
      onCopyLast={() => {}}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Start this week' }));
  const names = onStart.mock.calls[0][0].map((b: { name: string }) => b.name);
  expect(names).toHaveLength(12);
  expect(names.filter((n: string) => n.startsWith('New'))).toHaveLength(6);
});
