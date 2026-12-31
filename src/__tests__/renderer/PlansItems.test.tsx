/** @jest-environment jsdom */

import React from 'react';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import type { PlanEditor } from '../../renderer/plans/editor';
import type { PlanData } from '../../renderer/plans/model';

// What POST /plans/items answers; a test swaps it.
let itemsAnswer: (ids: number[]) => unknown;
const invoke = jest.fn(async (channel: string, args: unknown[]) => {
  const req = (args?.[0] ?? {}) as { action?: string; ids?: number[] };
  if (req.action === 'planItems') return itemsAnswer(req.ids!);
  if (req.action === 'planRoster') return { ok: true, data: { players: [] } };
  return channel === 'spellIcons' ? {} : { ok: false, error: 'not mocked' };
});
(window as unknown as { electron: unknown }).electron = {
  ipcRenderer: { invoke, on: () => () => {}, sendMessage: () => {} },
};

const ItemPicker = require('../../renderer/plans/ItemPicker').default;
const { forgetItems, useItem } = require('../../renderer/plans/itemInfo');
const { cdName, shownItem } = require('../../renderer/plans/planItems');
const { PlanEditorProvider } = require('../../renderer/plans/editor');
const { TlProvider } = require('../../renderer/plans/timeline/context');
const PlayerRows = require('../../renderer/plans/timeline/PlayerRows').default;
const GridView = require('../../renderer/plans/grid/GridView').default;

const info = (name: string, useSpellId: number) => ({
  name,
  icon: null,
  quality: 'COMMON',
  useSpellId,
});

const answerWith =
  (items: Record<number, ReturnType<typeof info>>) => (ids: number[]) => ({
    ok: true,
    data: {
      items: Object.fromEntries(
        ids.filter((id) => items[id]).map((id) => [id, items[id]]),
      ),
      pending: 0,
    },
  });

const KNOWN = {
  5512: info('Healthstone', 6262),
  241304: info('Silvermoon Health Potion', 1234768),
  999: info('Plain Ring', 0),
};

beforeEach(() => {
  act(() => forgetItems());
  itemsAnswer = answerWith(KNOWN);
});

const picker = async (onPick = jest.fn()) => {
  render(
    <ItemPicker onPick={onPick}>
      <button type="button">Add an item</button>
    </ItemPicker>,
  );
  fireEvent.click(screen.getByText('Add an item'));
  await screen.findByRole('group', { name: 'Healing' });
  return onPick;
};
const itemRow = (id: number) =>
  document.querySelector<HTMLButtonElement>(`[data-item="${id}"]`)!;
const typeId = (value: string) =>
  fireEvent.change(screen.getByLabelText('Item ID'), { target: { value } });

describe('item picker', () => {
  it('the picker gives the item with its use spell', async () => {
    const onPick = await picker();
    await waitFor(() =>
      expect(itemRow(241304).getAttribute('aria-disabled')).toBe('false'),
    );
    fireEvent.click(itemRow(241304));
    expect(onPick).toHaveBeenCalledWith({
      itemId: 241304,
      spellId: 1234768,
      name: 'Silvermoon Health Potion',
    });
  });

  it('a typed ID is picked with Enter, digits only, and arrows move', async () => {
    const onPick = await picker();
    const box = screen.getByLabelText('Item ID') as HTMLInputElement;
    typeId('55x12');
    expect(box.value).toBe('5512');
    await waitFor(() =>
      expect(document.querySelector('[data-typed] button')).not.toBeNull(),
    );
    await waitFor(() =>
      expect(itemRow(5512).textContent).toContain('Healthstone'),
    );
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(onPick).toHaveBeenCalledWith({
      itemId: 5512,
      spellId: 6262,
      name: 'Healthstone',
    });
    fireEvent.click(screen.getByText('Add an item'));
    const first = await waitFor(() => itemRow(5512));
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(itemRow(241304));
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(first);
  });

  it("an item with no use effect can't be picked", async () => {
    const onPick = await picker();
    typeId('999');
    const row = await screen.findByText(
      "Blizzard lists no use effect for this item, so it can't go on the plan",
    );
    fireEvent.click(row);
    expect(onPick).not.toHaveBeenCalled();
    typeId('12345');
    await screen.findByText('No such item');
  });

  it("a lookup that failed isn't 'No such item', and is asked again", async () => {
    itemsAnswer = () => ({
      ok: true,
      data: { items: {}, pending: 0, failed: [12345] },
    });
    await picker();
    typeId('12345');
    await waitFor(() =>
      expect(document.querySelector('[data-typed]')?.textContent).toContain(
        "Couldn't get it from the guild server",
      ),
    );
    expect(screen.queryByText('No such item')).toBeNull();

    itemsAnswer = answerWith({ 12345: info('Late Potion', 77) });
    fireEvent.click(screen.getByText('Add an item'));
    fireEvent.click(screen.getByText('Add an item'));
    typeId('12345');
    await screen.findByText('Late Potion');
  });

  it('a failed lookup is asked again by itself, without the picker', async () => {
    jest.useFakeTimers();
    try {
      itemsAnswer = () => ({ ok: false, error: 'offline' });
      const Name = () => <p>{useItem(12345).info?.name ?? 'Item 12345'}</p>;
      render(<Name />);
      await act(async () => jest.advanceTimersByTimeAsync(10));
      itemsAnswer = answerWith({ 12345: info('Late Potion', 77) });
      await act(async () => jest.advanceTimersByTimeAsync(61000));
      expect(screen.getByText('Late Potion')).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });

  it('asks less and less often, and not at all when nothing shows items', async () => {
    jest.useFakeTimers();
    try {
      let asks = 0;
      itemsAnswer = () => {
        asks += 1;
        return { ok: false, error: 'offline' };
      };
      const Name = () => <p>{useItem(12345).state}</p>;
      const view = render(<Name />);
      const pass = (ms: number) =>
        act(async () => jest.advanceTimersByTimeAsync(ms));
      await pass(10);
      await pass(61000);
      expect(asks).toBe(2);
      await pass(61000);
      expect(asks).toBe(2);
      await pass(61000);
      expect(asks).toBe(3);
      view.unmount();
      await pass(60 * 60000);
      expect(asks).toBe(3);
    } finally {
      jest.useRealTimers();
    }
  });

  it('an older server says so', async () => {
    itemsAnswer = () => ({
      ok: false,
      status: 404,
      error: 'Unknown API route',
    });
    const onPick = await picker();
    await screen.findAllByText('The guild server needs an update for items.');
    fireEvent.click(itemRow(5512));
    expect(onPick).not.toHaveBeenCalled();
    expect(itemRow(5512).getAttribute('aria-disabled')).toBe('true');
  });

  it('asks again while the server is still fetching', async () => {
    let calls = 0;
    itemsAnswer = (ids) => {
      calls += 1;
      return calls === 1
        ? { ok: true, data: { items: {}, pending: ids.length } }
        : answerWith(KNOWN)(ids);
    };
    await picker();
    expect(itemRow(241304).textContent).toContain('Looking it up');
    await waitFor(
      () => expect(itemRow(241304).getAttribute('aria-disabled')).toBe('false'),
      { timeout: 4000 },
    );
    expect(calls).toBe(2);
  });
});

it('a shown spell wins over the item', () => {
  expect(cdName({ spellId: 6262, itemId: 5512 })).toBe('Healthstone');
  const cd = { spellId: 6262, itemId: 5512, showSpellId: 108280 };
  expect(cdName(cd)).toBe('Healing Tide Totem');
  expect(shownItem(cd)).toBeUndefined();
});

const plan = {
  v: 1,
  timeline: { pullId: null },
  rows: {
    r1: {
      name: 'Aldra',
      realm: 'Home',
      class: 'PRIEST',
      spec: '257',
      order: 1,
      inactive: false,
    },
  },
  cds: { c1: { row: 'r1', spellId: 6262, itemId: 5512, t: 20 } },
  notes: {},
  abilities: {},
} as unknown as PlanData;

const timeline = {
  v: 1,
  pullId: 'p',
  encounterId: 1,
  difficultyId: 16,
  duration: 100,
  phases: [],
  casts: [
    { t: 20, spellId: 1, kind: 'cast', npcId: 1 },
    { t: 60, spellId: 1, kind: 'cast', npcId: 1 },
  ],
  abilities: { 1: { name: 'Boom', npcId: 1, count: 2 } },
  npcs: {},
};

const editor = (over: Partial<PlanEditor> = {}) =>
  ({
    plan,
    doc: { send: jest.fn() },
    timeline: { status: 'ready', timeline, pull: null, pulls: [] },
    encounterId: 1,
    difficultyId: 16,
    lookSupported: true,
    mayEditCd: () => true,
    mayEditAll: false,
    selection: new Set<string>(),
    setSelection: jest.fn(),
    clipboard: null,
    setClipboard: jest.fn(),
    hiddenCategories: new Set(),
    active: true,
    ...over,
  }) as unknown as PlanEditor;

const rowClick = jest.fn();
const tl = {
  win: { a: 0, b: 100 },
  timeline,
  mode: 'default',
  onlyRow: null,
  setOnlyRow: () => {},
  panelCd: null,
  rowPointerDown: () => {},
  rowClick,
  chipPointerDown: () => {},
  chipClick: () => {},
  chipDoubleClick: () => {},
  chipContext: () => {},
};

const rows = (value: PlanEditor) =>
  render(
    <PlanEditorProvider value={value}>
      <TlProvider value={tl}>
        <PlayerRows />
      </TlProvider>
    </PlanEditorProvider>,
  );
const lane = (spell: number) =>
  document.querySelector<HTMLElement>(`[data-lane-spell="${spell}"]`)!;

describe('items on the plan', () => {
  it('a placed item is named and drawn as the item in the timeline and the grid', async () => {
    const first = rows(editor());
    const sub = lane(6262).parentElement!;
    expect(sub.textContent).toContain('Healthstone');
    expect(sub.textContent).toContain('Item');
    expect(sub.textContent).not.toContain('Spell 6262');
    expect(screen.getByLabelText('Healthstone at 0:20')).toBeTruthy();
    fireEvent.click(lane(6262));
    expect(rowClick).toHaveBeenLastCalledWith(
      expect.anything(),
      'r1',
      6262,
      5512,
    );
    first.unmount();

    render(
      <PlanEditorProvider value={editor()}>
        <GridView />
      </PlanEditorProvider>,
    );
    expect(screen.getByLabelText('Healthstone for Aldra at 0:20')).toBeTruthy();
    const palette = screen.getByRole('group', { name: 'Items' });
    expect(within(palette).getByText('Healthstone')).toBeTruthy();
  });

  it('a picked item gets an empty lane, and a click there places it', async () => {
    rows(editor());
    expect(lane(1234768)).toBeNull();
    fireEvent.click(screen.getByLabelText('Add an item for Aldra'));
    await waitFor(() =>
      expect(itemRow(241304).getAttribute('aria-disabled')).toBe('false'),
    );
    fireEvent.click(itemRow(241304));
    expect(lane(1234768).parentElement!.textContent).toContain(
      'Silvermoon Health Potion',
    );
    fireEvent.click(lane(1234768));
    expect(rowClick).toHaveBeenLastCalledWith(
      expect.anything(),
      'r1',
      1234768,
      241304,
    );
  });

  const two = {
    ...plan,
    cds: {
      c1: { row: 'r1', spellId: 6262, itemId: 5512, t: 20 },
      c2: { row: 'r1', spellId: 6262, itemId: 5512, t: 60 },
    },
  } as unknown as PlanData;

  const docOf = (value: PlanData) =>
    ({ plan: value, send: jest.fn() }) as unknown as PlanEditor['doc'];

  it("the grid's settings move to the lines left when its own is removed", () => {
    const both = new Set(['c1', 'c2']);
    const grid = (value: PlanEditor) => (
      <PlanEditorProvider value={value}>
        <GridView />
      </PlanEditorProvider>
    );
    const view = render(
      grid(editor({ plan: two, doc: docOf(two), selection: both })),
    );
    fireEvent.contextMenu(
      screen.getByLabelText('Healthstone for Aldra at 0:20'),
      { altKey: true },
    );
    expect(screen.getByTestId('lines-settings')).toBeTruthy();
    // Someone else removes c1; c2 and a third line stay selected.
    const left = {
      ...two,
      cds: {
        c2: two.cds.c2,
        c3: { row: 'r1', spellId: 6262, t: 90 },
      },
    } as unknown as PlanData;
    const rest = new Set(['c2', 'c3']);
    view.rerender(
      grid(editor({ plan: left, doc: docOf(left), selection: rest })),
    );
    expect(screen.getByTestId('lines-settings')).toBeTruthy();
  });

  it('a paste lands on whole tenths of a second', () => {
    const value = editor({
      plan: { ...two, cds: {} },
      timeline: {
        status: 'ready',
        timeline: {
          ...timeline,
          casts: [{ t: 0.1, spellId: 1, kind: 'cast', npcId: 1 }],
        },
        pull: null,
        pulls: [],
      },
      clipboard: {
        items: [{ row: 'r1', spellId: 6262, dt: 0.2, settings: {} }],
      },
    } as unknown as Partial<PlanEditor>);
    render(
      <PlanEditorProvider value={value}>
        <GridView />
      </PlanEditorProvider>,
    );
    fireEvent.mouseEnter(document.querySelector('[data-cell="r1:0"]')!);
    fireEvent.keyDown(window, { key: 'v', ctrlKey: true });
    const [ops] = (value.doc.send as jest.Mock).mock.calls[0];
    expect(ops[0].value.t).toBe(0.3);
  });

  it('stamping an item from the palette stores it', async () => {
    const value = editor();
    render(
      <PlanEditorProvider value={value}>
        <GridView />
      </PlanEditorProvider>,
    );
    const palette = screen.getByRole('group', { name: 'Items' });
    fireEvent.click(within(palette).getByText('Healthstone'));
    expect(screen.getByText('Stamping Healthstone for Aldra')).toBeTruthy();
    fireEvent.click(document.querySelector('[data-cell="r1:1"]')!);
    const [ops] = (value.doc.send as jest.Mock).mock.calls[0];
    expect(ops[0].value).toMatchObject({
      row: 'r1',
      spellId: 6262,
      itemId: 5512,
      t: 60,
    });
  });

  it('an older server offers no items to add', () => {
    const first = rows(editor({ lookSupported: false }));
    expect(screen.queryByLabelText('Add an item for Aldra')).toBeNull();
    first.unmount();
    render(
      <PlanEditorProvider value={editor({ lookSupported: false })}>
        <GridView />
      </PlanEditorProvider>,
    );
    expect(screen.queryByRole('group', { name: 'Items' })).toBeNull();
  });
});
