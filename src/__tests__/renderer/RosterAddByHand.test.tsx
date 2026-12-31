/** @jest-environment jsdom */

// The roster dialog's "add by hand" form.
import { fireEvent, render, screen } from '@testing-library/react';
import { PlanEditorProvider } from '../../renderer/plans/editor';
import type { PlanEditor } from '../../renderer/plans/editor';
import RosterDialog from '../../renderer/plans/roster/RosterDialog';

jest.mock('../../renderer/plans/api', () => ({
  getDoc: () => new Promise(() => {}),
  getRoster: () => new Promise(() => {}),
}));

it('a name of nothing but control characters leaves Add off', () => {
  const editor = {
    plan: { v: 1, rows: {}, cds: {}, notes: {} },
    doc: { send: jest.fn() },
    encounterId: 1,
    difficultyId: 16,
    week: '2026-12-22',
    bossName: 'Boss',
  } as unknown as PlanEditor;
  render(
    <PlanEditorProvider value={editor}>
      <RosterDialog onClose={() => {}} />
    </PlanEditorProvider>,
  );
  const add = () => screen.getByRole('button', { name: 'Add' });
  fireEvent.change(screen.getByLabelText('Class'), {
    target: { value: 'PRIEST' },
  });
  fireEvent.change(screen.getByLabelText('Name'), {
    target: { value: '\u007f' },
  });
  expect(add()).toHaveProperty('disabled', true);
  fireEvent.change(screen.getByLabelText('Name'), {
    target: { value: 'Aldra' },
  });
  expect(add()).toHaveProperty('disabled', false);
});
