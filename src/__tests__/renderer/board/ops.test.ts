import contract from '../../../../tools/board/board-contract.json';
import {
  BOARD_LIMITS,
  BoardData,
  BoardItem,
  itemsOn,
  sortedPages,
} from '../../../renderer/board/model';
import * as ops from '../../../renderer/board/ops';
import { applyOps, inverseOps } from '../../../renderer/plans/sync';
import type { CollabOp } from '../../../renderer/plans/model';

const page = (title: string, phase: string, pos: number) => ({
  title,
  phase,
  pos,
  text: '',
});
const boss = { kind: 'boss', x: 0.5, y: 0.5, z: 1 } as const;
const GUIDE: BoardData = {
  v: 1,
  shown: true,
  pages: {
    pone: page('One', 'P1', 1),
    ptwo: page('Two', 'P1', 2),
    pthree: page('Three', 'P2', 3),
  },
  items: {
    iboss: { ...boss, phase: 'P1' },
    ichip: { page: 'pone', kind: 'group', x: 0.2, y: 0.9, z: 2, gid: 'gsoak' },
    iline: {
      page: 'pone',
      kind: 'line',
      x: 0.1,
      y: 0.1,
      x2: 0.9,
      y2: 0.3,
      z: 3,
    },
    imark: { phase: 'P2', kind: 'marker', x: 0.1, y: 0.2, z: 4, mark: 1 },
  } as Record<string, BoardItem>,
  groups: { gsoak: { name: 'Soak', color: 'blue', who: ['ha'] } },
};
const does = (list: CollabOp[], data = GUIDE) => applyOps(data, list);
const order = (data: BoardData) => sortedPages(data).map(([id]) => id);

/** What the server checks: a thing's page is there, in every step. */
const allowed = (list: CollabOp[], start = GUIDE) => {
  let data = start;
  list.forEach((op) => {
    data = applyOps(data, [op]);
    const [section, id] = op.path;
    const item = section === 'items' ? data.items[id] : undefined;
    if (op.op === 'set' && item?.page)
      expect(data.pages[item.page]).toBeTruthy();
  });
  return data;
};
/** Do it, then undo it: the same guide again. */
const roundTrip = (list: CollabOp[], start = GUIDE) => {
  const after = allowed(list, start);
  const back = allowed(inverseOps(start, list), after);
  expect(back).toEqual(start);
  return after;
};

test('ids are what the server takes', () => {
  (['p', 'i', 'g'] as const).forEach((prefix) => {
    for (let n = 0; n < 50; n += 1)
      expect(ops.newId(prefix)).toMatch(new RegExp(`^${prefix}[a-z0-9]{10}$`));
  });
});

test('a new page goes after the open one, in its phase', () => {
  const after = roundTrip(ops.addPage(GUIDE, 'pnew', 'pone'));
  expect(order(after)).toEqual(['pone', 'pnew', 'ptwo', 'pthree']);
  expect(after.pages.pnew.phase).toBe('P1');
  expect(order(does(ops.addPage(GUIDE, 'pnew', null)))).toEqual([
    'pone',
    'ptwo',
    'pthree',
    'pnew',
  ]);
  const first = does(
    ops.addPage({ ...GUIDE, pages: {}, items: {} }, 'pnew', null),
  );
  expect(first.pages.pnew).toMatchObject({ phase: 'Phase 1', pos: 1 });
});

test('there is always room between two pages', () => {
  let data = GUIDE;
  for (let n = 0; n < 60; n += 1) {
    data = does(ops.addPage(data, `pnew${n}`, 'pone'), data);
    expect(order(data).slice(0, 2)).toEqual(['pone', `pnew${n}`]);
  }
});

test('a page moves within its phase, then joins the next one', () => {
  let data = roundTrip(ops.movePage(GUIDE, 'pone', 1));
  expect(order(data)).toEqual(['ptwo', 'pone', 'pthree']);
  data = roundTrip(ops.movePage(data, 'pone', 1), data);
  expect(order(data)).toEqual(['ptwo', 'pone', 'pthree']);
  expect(data.pages.pone.phase).toBe('P2');
  expect(ops.movePage(GUIDE, 'pone', -1)).toEqual([]);
  const same = {
    ...GUIDE,
    pages: { ...GUIDE.pages, ptwo: page('Two', 'P1', 1) },
  };
  expect(order(does(ops.movePage(same, 'pone', 1), same))).toEqual([
    'ptwo',
    'pone',
    'pthree',
  ]);
});

test('the only page of a phase takes its shared things along', () => {
  const after = roundTrip(ops.setPhase(GUIDE, 'pthree', 'P3'));
  expect(after.items.imark.phase).toBe('P3');
  // P1 has another page: its boss stays there.
  expect(does(ops.setPhase(GUIDE, 'pone', 'P2')).items.iboss.phase).toBe('P1');
  const named = roundTrip(ops.renamePhase(GUIDE, 'P1', 'Start'));
  expect(named.pages.ptwo.phase).toBe('Start');
  expect(named.items.iboss.phase).toBe('Start');
});

test('a page that joins a phase keeps its things to itself', () => {
  const start: BoardData = {
    ...GUIDE,
    items: { ...GUIDE.items, itwo: { ...boss, phase: 'P2' } as BoardItem },
  };
  const after = roundTrip(ops.movePage(start, 'pthree', -1), start);
  expect(after.pages.pthree.phase).toBe('P1');
  expect(after.items.itwo).toMatchObject({ page: 'pthree', kind: 'boss' });
  expect(after.items.itwo).not.toHaveProperty('phase');
  expect(itemsOn(after, 'pone').map(([id]) => id)).not.toContain('itwo');
});

test('a copied page has its own things, and shares the shared ones', () => {
  let n = 0;
  const after = roundTrip(
    ops.duplicatePage(GUIDE, 'pone', 'pcopy', () => `inew${(n += 1)}`),
  );
  expect(order(after)).toEqual(['pone', 'pcopy', 'ptwo', 'pthree']);
  expect(after.pages.pcopy.title).toBe('One (copy)');
  expect(itemsOn(after, 'pcopy').map(([id]) => id)).toEqual([
    'iboss',
    'inew1',
    'inew2',
  ]);
  expect(
    Object.values(after.items).filter((i) => i.kind === 'boss'),
  ).toHaveLength(1);
});

test('a deleted page goes with its things, and undo brings them all back', () => {
  const after = roundTrip(ops.deletePage(GUIDE, 'pone'));
  expect(Object.keys(after.items)).toEqual(['iboss', 'imark']);
  // The last page of a phase takes the shared things.
  expect(
    roundTrip(ops.deletePage(GUIDE, 'pthree')).items.imark,
  ).toBeUndefined();
});

test('new things go on top, as many as fit', () => {
  const { ids, ops: list } = ops.addItems(GUIDE, { page: 'ptwo' }, [
    { kind: 'boss', x: 0.1, y: 0.1 },
    { kind: 'add', x: 0.2, y: 0.1 },
  ]);
  const after = roundTrip(list);
  expect(ids.map((id) => after.items[id].z)).toEqual([5, 6]);
  const many = Array.from(
    { length: 200 },
    () => ({ kind: 'add', x: 0, y: 0 }) as const,
  );
  expect(ops.addItems(GUIDE, { page: 'pone' }, many).ids).toHaveLength(
    BOARD_LIMITS.perPage - 2,
  );
});

test('moving together stops where the first one reaches the edge', () => {
  expect(ops.movedBy(GUIDE, ['iboss', 'iline', 'igone'], 0.3, -0.5)).toEqual({
    iboss: { x: 0.6, y: 0.4 },
    iline: { x: 0.2, y: 0, x2: 1, y2: 0.2 },
  });
  expect(ops.movedBy(GUIDE, [], 1, 1)).toEqual({});
});

test('only what changed is sent, and an optional field can go', () => {
  expect(
    ops.patchItem(GUIDE, 'iboss', { x: 0.5, label: 'Big', rot: undefined }),
  ).toEqual([{ op: 'set', path: ['items', 'iboss', 'label'], value: 'Big' }]);
  const labelled = does(ops.patchItem(GUIDE, 'iboss', { label: 'Big' }));
  expect(
    roundTrip(ops.patchItem(labelled, 'iboss', { label: undefined }), labelled),
  ).toEqual(GUIDE);
  expect(ops.patchItem(GUIDE, 'igone', { x: 1 })).toEqual([]);
});

test('shared and back: set whole, with one of page and phase', () => {
  const list = ops.placeItems(GUIDE, ['iline', 'iboss'], { phase: 'P1' });
  expect(list).toHaveLength(1);
  const shared = roundTrip(list);
  expect(shared.items.iline).toMatchObject({ phase: 'P1', z: 3, x2: 0.9 });
  expect('page' in shared.items.iline).toBe(false);
  const own = does(ops.placeItems(shared, ['iline'], { page: 'ptwo' }), shared);
  expect(own.items.iline.page).toBe('ptwo');
  expect('phase' in own.items.iline).toBe(false);
});

test('to the front and the back, keeping their order', () => {
  const z = (data: BoardData) => itemsOn(data, 'pone').map(([id]) => id);
  expect(z(does(ops.restack(GUIDE, ['iboss', 'ichip'], 1)))).toEqual([
    'iline',
    'iboss',
    'ichip',
  ]);
  expect(z(does(ops.restack(GUIDE, ['iline', 'ichip'], -1)))).toEqual([
    'ichip',
    'iline',
    'iboss',
  ]);
});

test('groups: in, out, full, and gone with their chips', () => {
  const two = does(ops.toggleInGroup(GUIDE, 'gsoak', 'hb'));
  expect(two.groups.gsoak.who).toEqual(['ha', 'hb']);
  expect(
    does(ops.toggleInGroup(two, 'gsoak', 'ha'), two).groups.gsoak.who,
  ).toEqual(['hb']);
  const full = does(
    ops.setGroup(
      'gsoak',
      'who',
      Array.from({ length: BOARD_LIMITS.inGroup }, (_, i) => `h${i}`),
    ),
  );
  expect(ops.toggleInGroup(full, 'gsoak', 'hnew')).toEqual([]);
  const list = ops.deleteGroup(GUIDE, 'gsoak');
  expect(list.map((op) => op.path[0])).toEqual(['items', 'groups']);
  expect(roundTrip(list).items.ichip).toBeUndefined();
});

test('a copied guide is not shared yet and leaves lost things behind', () => {
  const lost = {
    ...GUIDE,
    items: { ...GUIDE.items, ilost: { ...boss, page: 'pgone' } as BoardItem },
  };
  const empty: BoardData = { v: 1, pages: {}, items: {}, groups: {} };
  expect(allowed(ops.copyGuide(lost, empty), empty)).toEqual({
    ...GUIDE,
    shown: false,
  });
  // Nor what its own last page left behind.
  const left: BoardData = {
    ...empty,
    shown: true,
    items: { iold: { ...boss, phase: 'P9' } as BoardItem },
    groups: { gold: { name: 'Old', color: 'red', who: [] } },
  };
  expect(allowed(ops.copyGuide(lost, left), left)).toEqual({
    ...GUIDE,
    shown: false,
  });
});

test('two phases whose shared things do not fit together stay two', () => {
  const many = (phase: string) =>
    Array.from({ length: 80 }, (_, i) => [
      `i${phase}${i}`,
      { ...boss, phase } as BoardItem,
    ]);
  const full = {
    ...GUIDE,
    items: Object.fromEntries([...many('P1'), ...many('P2')]),
  };
  expect(ops.renamePhase(full, 'P1', 'P2')).toEqual([]);
  expect(ops.renamePhase(full, 'P1', 'New')).toHaveLength(82);
});

test('copies of every kind keep what makes them valid', () => {
  contract.items.valid.forEach((item) => {
    const data = { ...GUIDE, items: { i1: item as BoardItem } };
    const [copy] = ops.copiesOf(data, ['i1'], 0.02);
    const rest = Object.fromEntries(
      Object.entries(item).filter(
        ([field]) => !['page', 'phase', 'z', 'x', 'y'].includes(field),
      ),
    );
    expect(copy).toMatchObject(
      'x2' in rest
        ? { ...rest, x2: expect.any(Number), y2: expect.any(Number) }
        : rest,
    );
    expect('z' in copy || 'page' in copy || 'phase' in copy).toBe(false);
  });
});

test('pasted text loses what the server refuses', () => {
  const value = (list: CollabOp[]) => (list[0] as { value: unknown }).value;
  const pasted = 'One\u0007\tTwo\r\nThree\u200b\u0085';
  expect(value(ops.setPage('pone', 'text', pasted))).toBe(
    'One\tTwo\nThree\u200b',
  );
  expect(value(ops.setPage('pone', 'title', pasted))).toBe(
    'One Two Three\u200b',
  );
  expect(value(ops.addPage(GUIDE, 'pnew', null, { title: 'A\tB' }))).toEqual(
    expect.objectContaining({ title: 'A B' }),
  );
  expect(
    value(ops.addGroup('gnew', { name: 'A\nB', color: 'red', who: ['haaa'] })),
  ).toEqual({ name: 'A B', color: 'red', who: ['haaa'] });
  expect(value(ops.patchItem(GUIDE, 'iboss', { label: 'X\u0000\tY' }))).toBe(
    'X Y',
  );
});
