import { cursorIn, mergeText, mergeUndo } from '../../../renderer/board/merge';
import { BoardData, EMPTY_BOARD } from '../../../renderer/board/model';
import type { CollabOp } from '../../../renderer/plans/model';

describe('two changes to one text', () => {
  const base = 'Tanks left.\nHealers right.';
  it('keeps both when they are in different places', () => {
    const mine = 'Two tanks left.\nHealers right.'.replace('Two t', 'T');
    expect(mergeText(base, `${mine}\nMine.`, `First.\n${base}`)).toBe(
      `First.\n${base}\nMine.`,
    );
    expect(mergeText(base, `First.\n${base}`, `${base}\nTheirs.`)).toBe(
      `First.\n${base}\nTheirs.`,
    );
  });

  it('puts mine below theirs when they are in the same place', () => {
    expect(mergeText('', 'A line', 'B line')).toBe('B line\nA line');
    expect(mergeText('Go left.', 'Go right.', 'Go up.')).toBe(
      'Go up.\nGo right.',
    );
    expect(mergeText('Go left.', 'Go right.', 'Go up.', false)).toBe('Go up.');
  });

  it('one change, or the same one twice', () => {
    expect(mergeText(base, base, 'x')).toBe('x');
    expect(mergeText(base, 'x', base)).toBe('x');
    expect(mergeText(base, 'x', 'x')).toBe('x');
  });

  it('never cuts a chip apart', () => {
    expect(
      mergeText('@{haaaaaa} soaks', '@{haaaaab} soaks', '@{haaaaaa} soaks 2'),
    ).toBe('@{haaaaab} soaks 2');
    expect(
      mergeText('@{haaaaaa} soaks', '@{haaaaab} soaks', '@{hbbbbbb} soaks'),
    ).toBe('@{hbbbbbb} soaks\n@{haaaaab} soaks');
  });
});

describe('two writers at one spot', () => {
  it('keeps both, whoever goes on with the line first', () => {
    const mine = 'Start. Tanks go left';
    const theirs = 'Start.\nHealers right.';
    const both = 'Start. Tanks go left\nHealers right.';
    expect(mergeText('Start.', mine, theirs)).toBe(both);
    expect(mergeText('Start.', theirs, mine)).toBe(both);
    expect(mergeText('A\n', 'A\n\nB', 'A\nC')).toBe('A\nC\nB');
  });

  it('comes out with each sentence once, however the saves fall', () => {
    const say = ['Tanks go left at the start.', 'Healers stand right of them.'];
    let seed = 11;
    const next = (n: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % n;
    };
    for (let round = 0; round < 300; round += 1) {
      let server = '';
      // Each writes on behind their own words.
      const who = say.map((words) => ({ words, done: 0, base: '', text: '' }));
      const save = (w: (typeof who)[number]) => {
        server = mergeText(w.base, w.text, server);
        w.base = server;
        w.text = server;
      };
      while (who.some((w) => w.done < w.words.length)) {
        const w = who[next(2)];
        const step = w.words.slice(w.done, w.done + 1 + next(7));
        const at = w.text.indexOf(w.words.slice(0, w.done)) + w.done;
        w.text = w.text.slice(0, at) + step + w.text.slice(at);
        w.done += step.length;
        if (next(3) === 0) save(w);
      }
      who.forEach(save);
      expect(server.split('\n').sort()).toEqual([...say].sort());
    }
  });

  it('keeps the cursor before the same words', () => {
    expect(cursorIn('abc', 'abc def', 2)).toBe(2);
    expect(cursorIn('abc', 'new abc', 2)).toBe(6);
    expect(cursorIn('abc', 'x', 2)).toBe(1);
  });
});

describe('undo after someone else changed the same', () => {
  const START: BoardData = {
    ...EMPTY_BOARD,
    pages: {
      pone12345: { title: 'C', phase: '', pos: 1, text: 'Hi. Left. Mine.' },
    },
    items: {},
    groups: {
      gone12345: { name: 'G', color: 'red', who: ['b', 'c', 'd'] },
      gtwo12345: { name: 'G', color: 'red', who: ['d'] },
    },
  };
  const set = (path: string[], value: unknown) =>
    ({ op: 'set', path, value }) as CollabOp;
  const back = (path: string[], value: unknown, wrote: unknown) =>
    (
      mergeUndo([set(path, value)], [set(path, wrote)], START)[0] as {
        value: unknown;
      }
    ).value;
  it('takes back only my part', () => {
    // I added c; then d was added and a left.
    expect(
      back(['groups', 'gone12345', 'who'], ['a', 'b'], ['a', 'b', 'c']),
    ).toEqual(['b', 'd']);
    // I took a out; then b left.
    expect(back(['groups', 'gtwo12345', 'who'], ['a', 'b'], ['b'])).toEqual([
      'd',
      'a',
    ]);
    const page = ['pages', 'pone12345'];
    expect(back([...page, 'text'], 'Left.', 'Left. Mine.')).toBe('Hi. Left.');
    expect(back([...page, 'title'], 'A', 'B')).toBe('A');
  });

  it('a page I added stays, with its things, when someone else used it', () => {
    const del = (...path: string[]) => ({ op: 'del', path }) as CollabOp;
    const page = ['pages', 'pone12345'];
    const mine = START.pages.pone12345;
    const thing = { page: 'pone12345', kind: 'boss', x: 0, y: 0, z: 1 };
    const doc = {
      ...START,
      items: { imine1234: thing, ishared12: { ...thing, page: undefined } },
    } as unknown as BoardData;
    const gone = [del('items', 'imine1234'), del(...page)];
    const asked = (was: unknown, now = doc) =>
      mergeUndo(gone, [set(page, was)], now);
    expect(asked(mine)).toEqual(gone);
    expect(asked({ ...mine, text: '' })).toEqual([]);
    expect(asked({ ...mine, pic: 'a.png' })).toEqual([]);
    const items = { ...doc.items, itheirs12: thing } as BoardData['items'];
    expect(asked(mine, { ...doc, items })).toEqual([]);
    // Adding it again would write over theirs.
    expect(mergeUndo([set(page, mine)], [del(...page)], START)).toEqual([]);
  });
});
