/** @jest-environment jsdom */
// Undoing a change to something another officer has just removed: the page
// keeps drawing what is there, and leaves the removed line out of what it sends.
import React from 'react';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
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

// The add popup is placed at the click; jsdom has no DOMRect.
global.DOMRect ??= class {
  x = 0;

  y = 0;

  width = 0;

  height = 0;
} as unknown as typeof DOMRect;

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

it('undo after someone else removed the note: no crash, nothing sent', async () => {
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

  mocked.postDocOps.mockClear();
  // Throws here (React re-throws a render error) when the note is half drawn.
  await act(async () => doc.undo());
  expect(screen.queryByTestId('tl-note')).toBeNull();
  // Nothing is left to send, so nothing is refused and the history stays.
  expect(mocked.postDocOps).not.toHaveBeenCalled();
  expect(doc.saving).toBe(false);
  expect(doc.refusal).toBeNull();
  expect(doc.canRedo).toBe(true);
  expect(doc.plan.notes).toEqual({});
});

// Two notes, loaded; the other officer's removals arrive by `theyRemove`.
const OTHER = 'nbbbbbbbbbb';
const twoNotes = async () => {
  mocked.postDocOps.mockReset();
  mocked.subscribeDocs.mockResolvedValue({
    ok: true,
    data: { docs: [{ type: 'plan', id: ID }], refused: [] },
  } as never);
  mocked.docOpsSince.mockResolvedValue({
    ok: true,
    data: { version: 1, batches: [] },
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
        notes: {
          [NOTE]: { t: 10, text: 'Stack' },
          [OTHER]: { t: 30, text: 'Spread' },
        },
      },
    },
  } as never);
  render(<Page />);
  await waitFor(() => screen.getAllByTestId('tl-note'));
};
const saved = (version: number) => ({ ok: true, data: { version } }) as never;
const theirs = (version: number) => ({
  version,
  opId: 'theirs',
  ops: removeNote(NOTE),
});
const theyRemove = (version: number) =>
  act(async () =>
    emit({
      event: 'doc',
      data: { type: 'plan', id: ID, ...theirs(version) },
    }),
  );
const sent = (call: number) => mocked.postDocOps.mock.calls[call][4];
const both = [...setNoteField(NOTE, 't', 20), ...setNoteField(OTHER, 't', 40)];

it('undo and redo still change the lines that are left', async () => {
  await twoNotes();
  mocked.postDocOps.mockResolvedValueOnce(saved(2));
  await act(async () => doc.send(both));
  await theyRemove(3);

  mocked.postDocOps.mockResolvedValueOnce(saved(4));
  await act(async () => doc.undo());
  expect(sent(1)).toEqual(setNoteField(OTHER, 't', 30));

  mocked.postDocOps.mockResolvedValueOnce(saved(5));
  await act(async () => doc.redo());
  expect(sent(2)).toEqual(setNoteField(OTHER, 't', 40));
  expect(doc.refusal).toBeNull();
  expect(doc.canUndo).toBe(true);
});

it('a removal not heard of yet: the refused undo is sent again without it', async () => {
  await twoNotes();
  mocked.postDocOps.mockResolvedValueOnce(saved(2));
  await act(async () => doc.send(both));

  mocked.postDocOps
    .mockResolvedValueOnce({
      ok: false,
      status: 403,
      error: "That note isn't on this plan",
    } as never)
    .mockResolvedValueOnce(saved(4));
  mocked.docOpsSince.mockResolvedValueOnce({
    ok: true,
    data: { version: 3, batches: [theirs(3)] },
  } as never);
  await act(async () => doc.undo());
  await waitFor(() => expect(doc.saving).toBe(false));
  expect(sent(2)).toEqual(setNoteField(OTHER, 't', 30));
  expect(doc.refusal).toBeNull();
  expect(doc.canRedo).toBe(true);
  expect(doc.plan.notes[OTHER].t).toBe(30);
});

it('a later split batch leaves out a line removed meanwhile', async () => {
  await twoNotes();
  let answer: (a: unknown) => void = () => {};
  mocked.postDocOps
    .mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }) as never,
    )
    .mockResolvedValueOnce(saved(4));
  await act(async () => doc.send([setNoteField(OTHER, 'text', 'Move'), both]));
  await theyRemove(2);
  await act(async () => answer(saved(3)));
  await waitFor(() => expect(doc.saving).toBe(false));
  expect(sent(1)).toEqual(setNoteField(OTHER, 't', 40));
  expect(doc.refusal).toBeNull();
});

it('a poll already on its way does not decide what a refused undo leaves out', async () => {
  await twoNotes();
  mocked.postDocOps.mockResolvedValueOnce(saved(2));
  await act(async () => doc.send(both));

  // Asked before the removal: it answers that nothing happened.
  let answer: (v: never) => void = () => {};
  mocked.docOpsSince.mockReturnValueOnce(
    new Promise((resolve) => {
      answer = resolve;
    }) as never,
  );
  await act(async () => emit({ event: 'resync', data: null }));
  mocked.docOpsSince.mockResolvedValueOnce({
    ok: true,
    data: { version: 3, batches: [theirs(3)] },
  } as never);
  mocked.postDocOps.mockResolvedValueOnce({
    ok: false,
    status: 400,
    error: 'That line is gone',
  } as never);
  await act(async () => doc.undo());
  mocked.postDocOps.mockResolvedValueOnce(saved(4));
  await act(async () =>
    answer({ ok: true, data: { version: 2, batches: [] } } as never),
  );

  expect(doc.refusal).toBeNull();
  expect(sent(2)).toEqual(setNoteField(OTHER, 't', 30));
});

it('a new assignment: nothing but control characters is no text, and the time stays within the limit', async () => {
  const win = { a: 0, b: 4000 };
  Object.assign(lane as object, {
    win,
    timeline: { phases: [], casts: [], duration: 4000 },
    timeAt: () => 3000,
  });
  await twoNotes();
  mocked.postDocOps.mockResolvedValueOnce(saved(2));
  fireEvent.click(document.querySelector('[data-lane="notes"]')!);
  const text = screen.getByPlaceholderText(/./);
  const add = () => screen.getByRole('button', { name: 'Add' });
  fireEvent.change(text, { target: { value: '\u007f' } });
  expect(add()).toHaveProperty('disabled', true);
  fireEvent.change(text, { target: { value: 'Stack' } });
  await act(async () => fireEvent.click(add()));
  expect((sent(0)[0] as { value: { t: number } }).value.t).toBe(1800);
});
