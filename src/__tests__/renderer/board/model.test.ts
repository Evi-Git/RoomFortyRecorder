import {
  BoardData,
  BoardItem,
  BoardPeople,
  boardId,
  clockText,
  itemsOn,
  mineOf,
  myPages,
  pagesByPhase,
  parseText,
} from 'renderer/board/model';

const page = (pos: number, phase: string, text = '') => ({
  title: `Page ${pos}`,
  phase,
  pos,
  text,
});
const at = { x: 0.5, y: 0.5 };
const data: BoardData = {
  shown: true,
  pages: {
    pcccccc: page(3, 'Two', 'Soak with @{gsoak111}'),
    paaaaaa: page(1, 'One'),
    pbbbbbb: page(2, 'One', '@{hmine111} taunts'),
    pdddddd: page(4, 'Two', '@{gother11} and <b>@{hother11}</b>'),
  },
  items: {
    iraider1: { ...at, z: 3, page: 'paaaaaa', kind: 'raider', cid: 'hmine111' },
    iother11: { ...at, z: 2, page: 'paaaaaa', kind: 'raider', cid: 'hother11' },
    ishared1: { ...at, z: 2.5, phase: 'One', kind: 'boss' },
    ielse111: { ...at, z: 1, phase: 'Two', kind: 'boss' },
    iorphan1: { ...at, z: 1, page: 'pgone11', kind: 'boss' },
  } as Record<string, BoardItem>,
  groups: {
    gsoak111: { name: 'Soak 1', color: 'blue', who: ['hmine111'] },
    gother11: { name: 'Soak 2', color: 'red', who: ['hother11'] },
  },
};
const people: BoardPeople = {
  hmine111: {
    name: 'Mine',
    class: 'MAGE',
    spec: 62,
    role: 'ranged',
    status: 'main',
    mine: true,
  },
  hother11: { name: 'Other', class: '', spec: 0, role: '', status: 'main' },
};

test('pages in order, cut by phase', () => {
  expect(
    pagesByPhase(data).map((p) => [p.phase, p.pages.map(([id]) => id)]),
  ).toEqual([
    ['One', ['paaaaaa', 'pbbbbbb']],
    ['Two', ['pcccccc', 'pdddddd']],
  ]);
});

test('a page shows its own things and its phase’s shared ones, by z', () => {
  const ids = (id: string) => itemsOn(data, id).map(([iid]) => iid);
  expect(ids('paaaaaa')).toEqual(['iother11', 'ishared1', 'iraider1']);
  expect(ids('pbbbbbb')).toEqual(['ishared1']);
  expect(ids('pcccccc')).toEqual(['ielse111']);
  expect(ids('pgone11')).toEqual([]);
});

test('text: chips by id, everything else as it is', () => {
  expect(parseText('a @{hmine111}\n<b>@{x} @{gsoak111}')).toEqual([
    { text: 'a ' },
    { cid: 'hmine111' },
    { text: '\n<b>@{x} ' },
    { gid: 'gsoak111' },
  ]);
  expect(parseText('')).toEqual([]);
});

test('my jobs: my spot, my groups, and either in the text', () => {
  const mine = mineOf(data, people);
  expect([...mine.gids]).toEqual(['gsoak111']);
  expect([...myPages(data, mine)].sort()).toEqual([
    'paaaaaa',
    'pbbbbbb',
    'pcccccc',
  ]);
  expect(myPages(data, mineOf(data, {})).size).toBe(0);
});

test('ids and times', () => {
  expect(boardId(3182, 233)).toBe('3182-16');
  expect(boardId(0, 16)).toBeNull();
  expect(clockText(95)).toBe('1:35');
});
