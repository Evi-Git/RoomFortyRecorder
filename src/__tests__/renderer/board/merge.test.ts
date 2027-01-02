import { mergeText, mergeUndo } from '../../../renderer/board/merge';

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

describe('undo after someone else changed the same', () => {
  const back = (path: string[], value: unknown, wrote: unknown, now: unknown) =>
    mergeUndo({ op: 'set', path, value } as never, wrote, now);
  it('takes back only my part', () => {
    const who = ['groups', 'gone12345', 'who'];
    // I added c; then d was added and a left.
    expect(back(who, ['a', 'b'], ['a', 'b', 'c'], ['b', 'c', 'd'])).toEqual([
      'b',
      'd',
    ]);
    // I took a out; then b left.
    expect(back(who, ['a', 'b'], ['b'], ['d'])).toEqual(['d', 'a']);
    const text = ['pages', 'pone12345', 'text'];
    expect(back(text, 'Left.', 'Left. Mine.', 'Hi. Left. Mine.')).toBe(
      'Hi. Left.',
    );
    expect(back(['pages', 'pone12345', 'title'], 'A', 'B', 'C')).toBe('A');
  });
});
