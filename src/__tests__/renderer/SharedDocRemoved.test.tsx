/** @jest-environment jsdom */
// Undoing a change to something another officer has just removed: the page
// keeps drawing what is there, and shows the server's refusal.
import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import type { LiveEvent } from '../../renderer/liveEvents';
import * as api from '../../renderer/plans/api';
import { PlanDoc, usePlanDoc } from '../../renderer/plans/usePlanDoc';
import { PlanEditorProvider } from '../../renderer/plans/editor';
import { TlProvider } from '../../renderer/plans/timeline/context';
import NotesLane from '../../renderer/plans/timeline/NotesLane';
import { removeNote, setNoteField } from '../../renderer/plans/model';

let emit: (e: LiveEvent) => void = () => {};
jest.mock('../../renderer/liveEvents', () => ({
  subscribeLive: (fn: (e: LiveEvent) => void) => {
    emit = fn;
    return () => {};
  },
}));
jest.mock('../../renderer/logs/SpellIcon', () => ({
  __esModule: true,
  default: () => null,
  useSpell: () => null,
}));
jest.mock('../../renderer/plans/api', () => ({
  PLAN_TYPE: 'plan',
  isRefusal: (a: { ok: boolean; status?: number }) => !a.ok && !!a.status,
  getDoc: jest.fn(),
  postDocOps: jest.fn(),
  docOpsSince: jest.fn(),
  subscribeDocs: jest.fn(),
  unsubscribeDocs: jest.fn(),
}));

// jsdom has no structuredClone.
global.structuredClone ??= <T,>(v: T): T => JSON.parse(JSON.stringify(v));

const mocked = api as jest.Mocked<typeof api>;
const ID = '3182-16-2026-12-22';
const NOTE = 'naaaaaaaaaa';
const lane = {
  win: { a: 0, b: 400 },
  pxPerSec: 2,
  timeline: { phases: [], casts: [], duration: 400 },
  timeAt: () => 0,
} as unknown as React.ComponentProps<typeof TlProvider>['value'];

let doc: PlanDoc;
const Page = () => {
  const live = usePlanDoc(ID);
  React.useEffect(() => {
    doc = live;
  });
  if (live.status !== 'ready') return <p>loading</p>;
  const editor = {
    plan: live.plan,
    doc: live,
    mayEditAll: true,
    selection: new Set(),
  };
  return (
    <PlanEditorProvider
      value={
        editor as unknown as React.ComponentProps<
          typeof PlanEditorProvider
        >['value']
      }
    >
      <TlProvider value={lane}>
        <NotesLane onAdded={() => {}} />
      </TlProvider>
    </PlanEditorProvider>
  );
};

it('undo after someone else removed the note: no crash, and the refusal shows', async () => {
  mocked.subscribeDocs.mockResolvedValue({
    ok: true,
    data: { docs: [{ type: 'plan', id: ID }], refused: [] },
  } as never);
  mocked.docOpsSince.mockResolvedValue({
    ok: true,
    data: { version: 3, batches: [] },
  } as never);
  mocked.getDoc.mockResolvedValue({
    ok: true,
    data: {
      version: 1,
      data: {
        v: 1,
        timeline: { pullId: null },
        rows: {},
        cds: {},
        notes: { [NOTE]: { t: 10, text: 'Stack' } },
      },
    },
  } as never);
  mocked.postDocOps.mockReturnValue(new Promise(() => {}) as never);
  render(<Page />);
  await waitFor(() => screen.getByTestId('tl-note'));

  mocked.postDocOps.mockResolvedValueOnce({
    ok: true,
    data: { version: 2 },
  } as never);
  await act(async () => doc.send(setNoteField(NOTE, 't', 20)));
  await act(async () =>
    emit({
      event: 'doc',
      data: {
        type: 'plan',
        id: ID,
        version: 3,
        opId: 'theirs',
        ops: removeNote(NOTE),
      },
    }),
  );
  expect(screen.queryByTestId('tl-note')).toBeNull();
  expect(doc.canUndo).toBe(true);

  let answer: (a: unknown) => void = () => {};
  mocked.postDocOps.mockReturnValueOnce(
    new Promise((resolve) => {
      answer = resolve;
    }) as never,
  );
  // Throws here (React re-throws a render error) when the note is half drawn.
  await act(async () => doc.undo());
  expect(screen.queryByTestId('tl-note')).toBeNull();
  expect(doc.saving).toBe(true);

  await act(async () =>
    answer({ ok: false, status: 403, error: "That note isn't on this plan" }),
  );
  expect(doc.refusal).toBe("That note isn't on this plan");
  expect(doc.saving).toBe(false);
  expect(doc.plan.notes).toEqual({});
});
