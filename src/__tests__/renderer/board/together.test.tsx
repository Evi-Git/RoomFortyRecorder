/** @jest-environment jsdom */
// The page with the real shared document against a small server in memory:
// what two officers do to each other. Made-up data.
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import BoardPage from '../../../renderer/board/BoardPage';
import { BoardData, EMPTY_BOARD } from '../../../renderer/board/model';
import type { LiveEvent } from '../../../renderer/liveEvents';
import type { CollabOp } from '../../../renderer/plans/model';
import { applyOps, valueAt } from '../../../renderer/plans/sync';

const mockEmit = new Set<(e: LiveEvent) => void>();
const mockServer = {
  data: {} as BoardData,
  version: 0,
  batches: [] as unknown[],
  online: true,
};
/** As the server takes it: nothing for a thing or on a page that isn't there. */
const mockCommit = (ops: CollabOp[], opId: string) => {
  let { data } = mockServer;
  for (const o of ops) {
    const page = (o as { value?: { page?: string } }).value?.page;
    const gone =
      (o.path.length === 3 && !valueAt(data, o.path.slice(0, 2))) ||
      (o.path[0] === 'items' && page && !data.pages[page]) ||
      // To make a thing shared, or not, it is set whole.
      (o.path[2] === 'phase' &&
        o.path[0] === 'items' &&
        !('phase' in data.items[o.path[1]]));
    if (gone) return { ok: false, status: 403, error: 'That is gone' };
    data = applyOps(data, [o]);
  }
  mockServer.data = data;
  mockServer.version += 1;
  const batch = { version: mockServer.version, ops, opId };
  mockServer.batches.push(batch);
  return { ok: true, data: { version: mockServer.version } };
};

jest.mock('../../../renderer/liveEvents', () => ({
  subscribeLive: (fn: (e: LiveEvent) => void) => {
    mockEmit.add(fn);
    return () => mockEmit.delete(fn);
  },
}));
jest.mock('../../../renderer/images', () => ({
  classImages: {},
  roleImages: {},
  specImages: {},
}));
jest.mock('../../../renderer/usePermissions', () => {
  const me = { viewAs: null };
  return { usePermissions: () => me, allows: () => true };
});
jest.mock('../../../renderer/plans/api', () => {
  const copy = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
  const off = { ok: false, error: 'offline' };
  return {
    isRefusal: (a: { ok: boolean; status?: number }) => !a.ok && !!a.status,
    isSignedOut: () => false,
    listBosses: async () => ({ ok: true, data: { bosses: [] } }),
    getDoc: async () => ({
      ok: true,
      data: copy({
        data: mockServer.data,
        version: mockServer.version,
        updatedAt: 1,
      }),
    }),
    postDocOps: async (
      _type: string,
      _id: string,
      opId: string,
      _base: number,
      ops: CollabOp[],
    ) => (mockServer.online ? mockCommit(copy(ops), opId) : off),
    docOpsSince: async (_type: string, _id: string, since: number) =>
      mockServer.online
        ? {
            ok: true,
            data: copy({
              version: mockServer.version,
              batches: mockServer.batches.filter(
                (b) => (b as { version: number }).version > since,
              ),
            }),
          }
        : off,
    subscribeDocs: async (type: string, ids: string[]) => ({
      ok: true,
      data: { docs: ids.map((id) => ({ type, id })), refused: [] },
    }),
    unsubscribeDocs: async () => {},
  };
});
jest.mock('../../../renderer/board/useBoards', () => ({
  useBoardList: () => ({
    status: 'ready',
    guides: [
      {
        id: '9001-16',
        encounterId: 9001,
        difficultyId: 16,
        pages: 1,
        shown: true,
      },
    ],
    bosses: [{ encounterId: 9001, name: 'First' }],
    error: null,
    reload: () => {},
  }),
  useBoardPeople: () => ({
    people: {},
    loaded: true,
    failed: false,
    reload: () => {},
  }),
  usePicture: () => ({ url: null, failed: false, retry: () => {} }),
}));
globalThis.structuredClone ??= <T,>(v: T): T => JSON.parse(JSON.stringify(v));

const START = {
  ...EMPTY_BOARD,
  v: 1,
  shown: true,
  pages: { pone12345: { title: 'Pull', phase: 'P1', pos: 1, text: 'Start.' } },
  items: {
    iadd12345: {
      page: 'pone12345',
      kind: 'add',
      x: 0.25,
      y: 0.5,
      z: 1,
    },
    iboss1234: { phase: 'P1', kind: 'boss', x: 0.5, y: 0.5, z: 2 },
  },
} as unknown as BoardData;

const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i += 1) await null;
  });
/** Another officer's change, also told to this app. */
const other = async (ops: CollabOp[]) => {
  const { version } = mockServer;
  expect(mockCommit(ops, `other-${version}`).ok).toBe(true);
  if (!mockServer.online) return;
  await act(async () => {
    mockEmit.forEach((fn) =>
      fn({
        event: 'doc',
        data: {
          type: 'boards',
          id: '9001-16',
          version: version + 1,
          ops,
          opId: `other-${version}`,
          by: { discordId: '2', userName: 'Other' },
        },
      } as never),
    );
  });
  await settle();
};
const set = (path: string[], value: unknown) =>
  ({ op: 'set', path, value }) as CollabOp;
const key = (k: string, more = {}, on: Element = document.body) => {
  fireEvent.keyDown(on, { key: k, ...more });
  fireEvent.keyUp(on, { key: k });
};
const undo = () => key('z', { ctrlKey: true });
const pick = (id: string) => {
  const on = document.querySelector(`[data-thing="${id}"]`) as Element;
  const press = (type: string) =>
    new MouseEvent(type, { bubbles: true, clientX: 1, clientY: 1 });
  fireEvent(on, press('pointerdown'));
  fireEvent(window, press('pointerup'));
};
const click = async (name: string | RegExp) => {
  fireEvent.click(screen.getByRole('button', { name }));
  await settle();
};
let view: ReturnType<typeof render>;
const open = async (data: BoardData) => {
  Object.assign(mockServer, { data, version: 1, batches: [], online: true });
  view = render(<BoardPage />);
  await settle();
  if (Object.keys(data.pages).length) await click('Edit');
};
const text = () =>
  screen.getByRole('textbox', {
    name: 'Text of this page',
  }) as HTMLTextAreaElement;
const online = async () => {
  mockServer.online = true;
  await act(async () => {
    mockEmit.forEach((fn) =>
      fn({ event: 'liveStatus', data: { state: 'open' } } as never),
    );
  });
  await settle();
};

beforeEach(() => {
  localStorage.clear();
  Element.prototype.getBoundingClientRect = () =>
    ({ left: 0, top: 0, width: 800, height: 450 }) as DOMRect;
});

test('starting a guide is not undone: others may be writing in it', async () => {
  await open({ ...START, pages: {}, items: {} } as BoardData);
  await click('Start with an empty page');
  const [pid] = Object.keys(mockServer.data.pages);
  await other([set(['pages', pid, 'text'], 'Theirs')]);
  undo();
  await settle();
  expect(mockServer.data.pages[pid].text).toBe('Theirs');
});

test('deleting the only page can be undone', async () => {
  await open(START);
  await click('Page menu: Pull');
  await click('Delete');
  await click('Delete this page?');
  expect(mockServer.data.pages).toEqual({});
  await click('Undo my last change');
  expect(mockServer.data.pages).toEqual(START.pages);
  expect(mockServer.data.items).toEqual(START.items);
});

test('offline work stays when someone deleted one of the things', async () => {
  await open(START);
  mockServer.online = false;
  pick('iadd12345');
  key('ArrowRight');
  await settle();
  pick('iboss1234');
  key('ArrowRight');
  fireEvent.change(text(), { target: { value: 'Start. Mine.' } });
  fireEvent.blur(text());
  await settle();
  await other([{ op: 'del', path: ['items', 'iadd12345'] } as CollabOp]);
  await online();
  expect(mockServer.data.items.iadd12345).toBeUndefined();
  expect(mockServer.data.items.iboss1234.x).toBe(0.5025);
  expect(mockServer.data.pages.pone12345.text).toBe('Start. Mine.');
  expect(screen.queryByText('That is gone')).toBeNull();
});

test('two officers in one text: both stay, and undo takes only mine', async () => {
  await open(START);
  text().focus();
  fireEvent.change(text(), { target: { value: 'Start. Mine.' } });
  await other([set(['pages', 'pone12345', 'text'], 'Theirs. Start.')]);
  fireEvent.blur(text());
  await settle();
  expect(mockServer.data.pages.pone12345.text).toBe('Theirs. Start. Mine.');
  expect(text().value).toBe('Theirs. Start. Mine.');
  await other([set(['pages', 'pone12345', 'text'], 'Theirs. Start. Mine. 2')]);
  text().blur();
  undo();
  await settle();
  expect(mockServer.data.pages.pone12345.text).toBe('Theirs. Start. 2');
});

test('holding an arrow key is one change and one step back', async () => {
  await open(START);
  pick('iboss1234');
  for (let i = 0; i < 120; i += 1)
    fireEvent.keyDown(document.body, { key: 'ArrowDown' });
  await settle();
  expect(mockServer.version).toBe(1);
  fireEvent.keyUp(document.body, { key: 'ArrowDown' });
  await settle();
  expect(mockServer.version).toBe(2);
  expect(mockServer.data.items.iboss1234.y).toBe(0.8);
  undo();
  await settle();
  expect(mockServer.data.items.iboss1234.y).toBe(0.5);
});

test('a page name typed but not left is saved when editing ends', async () => {
  await open(START);
  fireEvent.change(screen.getByRole('textbox', { name: 'Page name' }), {
    target: { value: 'Renamed' },
  });
  await click('Edit');
  expect(mockServer.data.pages.pone12345.title).toBe('Renamed');
});

const TWO = {
  ...START,
  pages: {
    ...START.pages,
    ptwo12345: { title: 'Two', phase: 'P1', pos: 2, text: '' },
  },
} as BoardData;

test('offline: a new thing on a page someone deletes takes nothing else along', async () => {
  await open(TWO);
  mockServer.online = false;
  pick('iadd12345');
  key('d', { ctrlKey: true });
  await settle();
  await click(/^2 ?Two$/);
  fireEvent.change(text(), { target: { value: 'Kept' } });
  fireEvent.blur(text());
  await other([
    { op: 'del', path: ['items', 'iadd12345'] } as CollabOp,
    { op: 'del', path: ['pages', 'pone12345'] } as CollabOp,
  ]);
  await online();
  expect(mockServer.data.pages.ptwo12345.text).toBe('Kept');
  expect(screen.queryByText('That is gone')).toBeNull();
});

test('closing the tab saves what was just typed', async () => {
  await open(START);
  fireEvent.change(text(), { target: { value: 'Start. Last words.' } });
  fireEvent.change(screen.getByRole('textbox', { name: 'Page name' }), {
    target: { value: 'Renamed' },
  });
  view.unmount();
  await settle();
  expect(mockServer.data.pages.pone12345).toMatchObject({
    text: 'Start. Last words.',
    title: 'Renamed',
  });
});

test("someone else's text leaves the cursor where it is", async () => {
  await open(START);
  text().focus();
  text().setSelectionRange(2, 2);
  fireEvent.select(text());
  await other([set(['pages', 'pone12345', 'text'], 'Start. More.')]);
  expect(text().value).toBe('Start. More.');
  expect(text().selectionStart).toBe(2);
  await other([set(['pages', 'pone12345', 'text'], 'New. Start. More.')]);
  expect(text().selectionStart).toBe(7);
});

test('undoing a page I added leaves it when someone wrote on it', async () => {
  await open(START);
  await click('Add page');
  const pid = Object.keys(mockServer.data.pages).find(
    (id) => id !== 'pone12345',
  ) as string;
  await other([set(['pages', pid, 'text'], 'Theirs')]);
  undo();
  await settle();
  expect(mockServer.data.pages[pid].text).toBe('Theirs');
});

test('a nudge is saved before the next key does its work', async () => {
  await open(START);
  pick('iboss1234');
  fireEvent.keyDown(document.body, { key: 'ArrowDown' });
  undo();
  await settle();
  expect(mockServer.version).toBe(3);
  expect(mockServer.data.items.iboss1234.y).toBe(0.5);
});

test('a boss without a guide: nothing is saved yet, so no line about it', async () => {
  await open(START);
  await other([{ op: 'del', path: ['pages', 'pone12345'] } as CollabOp]);
  expect(screen.queryByTestId('board-sync')).toBeNull();
});

test('the line about saving shows while editing, not while reading', async () => {
  await open(START);
  expect(screen.getByTestId('board-sync')).toBeTruthy();
  await click('Edit');
  expect(screen.queryByTestId('board-sync')).toBeNull();
});

const TEXT = ['pages', 'pone12345', 'text'];
const save = async (value: string) => {
  fireEvent.change(text(), { target: { value } });
  fireEvent.blur(text());
  await settle();
};

test.each([
  ['puts theirs before it', 'Start. Tanks left.\nHealers right.'],
  ['mends a word', 'Start.\nHealers Right.'],
  ['takes it out', 'Start.'],
])('someone %s right after my save: that stays', async (_what, theirs) => {
  await open(START);
  await save('Start.\nHealers right.');
  await other([set(TEXT, theirs)]);
  expect(mockServer.data.pages.pone12345.text).toBe(theirs);
  expect(text().value).toBe(theirs);
});

test('what I undid stays away when someone writes', async () => {
  await open(START);
  await save('Start. Mine.');
  undo();
  await settle();
  await other([set(TEXT, 'Start.\nTheirs.')]);
  expect(mockServer.data.pages.pone12345.text).toBe('Start.\nTheirs.');
});

test('someone writes before my words while I type on: each once', async () => {
  await open(START);
  await save('Start.\nHealers right.');
  fireEvent.change(text(), { target: { value: 'Start.\nHealers right. Go' } });
  await other([set(TEXT, 'Start. Tanks left.\nHealers right.')]);
  fireEvent.blur(text());
  await settle();
  expect(mockServer.data.pages.pone12345.text).toBe(
    'Start. Tanks left.\nHealers right. Go',
  );
});

test('undoing a copied page someone wrote on leaves its things too', async () => {
  await open(START);
  await click('Page menu: Pull');
  await click(/^Duplicate/);
  const pid = Object.keys(mockServer.data.pages).find(
    (id) => id !== 'pone12345',
  ) as string;
  await other([set(['pages', pid, 'text'], 'Theirs')]);
  undo();
  await settle();
  expect(mockServer.data.pages[pid].text).toBe('Theirs');
  const on = Object.values(mockServer.data.items).filter((i) => i.page === pid);
  expect(on).toHaveLength(1);
});

test('closing the tab saves a nudge whose key is still down', async () => {
  await open(START);
  pick('iadd12345');
  fireEvent.keyDown(document.body, { key: 'ArrowRight' });
  view.unmount();
  await settle();
  expect(mockServer.data.items.iadd12345.x).toBe(0.2525);
});

test('closing the tab saves a label being typed', async () => {
  await open(START);
  pick('iadd12345');
  fireEvent.change(screen.getByRole('textbox', { name: 'Label' }), {
    target: { value: 'Big one' },
  });
  view.unmount();
  await settle();
  expect(mockServer.data.items.iadd12345).toMatchObject({ label: 'Big one' });
});

test('offline: a phase is renamed also when a shared thing is no longer one', async () => {
  await open(TWO);
  mockServer.online = false;
  fireEvent.change(screen.getByLabelText('Phase'), {
    target: { value: 'New' },
  });
  await click('Rename P1 on all 2 pages');
  await other([
    set(['items', 'iboss1234'], {
      page: 'pone12345',
      kind: 'boss',
      x: 0.5,
      y: 0.5,
      z: 2,
    }),
  ]);
  await online();
  expect(mockServer.data.pages.ptwo12345.phase).toBe('New');
  expect(mockServer.data.items.iboss1234).not.toHaveProperty('phase');
});

const groups = (...names: string[]) => ({
  ...START,
  groups: Object.fromEntries(
    names.map((name, i) => [
      `ggroup${100 + i}`,
      { name, color: 'blue', who: [] },
    ]),
  ),
});
/** Type `value`, the cursor behind `to`, and take the first suggestion. */
const suggest = async (value: string, to: string) => {
  const el = text();
  // As a browser does it: the cursor is there when the change is told.
  Object.getOwnPropertyDescriptor(
    HTMLTextAreaElement.prototype,
    'value',
  )?.set?.call(el, value);
  el.setSelectionRange(to.length, to.length);
  fireEvent.input(el);
  fireEvent.keyDown(el, { key: 'Enter' });
  fireEvent.blur(el);
  await settle();
};

test('a group renamed after I typed goes by its new name', async () => {
  await open(groups('Group 1') as BoardData);
  await save('See @Group 1 here');
  expect(mockServer.data.pages.pone12345.text).toBe('See @{ggroup100} here');
  await other([set(['groups', 'ggroup100', 'name'], 'Left')]);
  expect(text().value).toBe('See @Left here');
  await save(`${text().value}, @Left too`);
  expect(mockServer.data.pages.pone12345.text).toBe(
    'See @{ggroup100} here, @{ggroup100} too',
  );
});

test('a suggestion stays who was picked, whatever follows it', async () => {
  await open(groups('Soak', 'Soak 1') as BoardData);
  await suggest('@So1 goes left', '@So');
  expect(mockServer.data.pages.pone12345.text).toMatch(
    /^@\{ggroup100\} 1 goes left$/,
  );
});

test('a new start cannot be undone into the old guide', async () => {
  await open(START);
  await click('Page menu: Pull');
  await click('Delete');
  await click('Delete this page?');
  expect(screen.getByText('Undo my last change')).toBeTruthy();
  await click('Start with an empty page');
  expect(mockServer.data.shown).toBe(false);
  undo();
  await settle();
  expect(mockServer.data.pages).not.toHaveProperty('pone12345');
});
