import { fold, matchItem } from '../../renderer/palette/match';

describe('fold', () => {
  it('drops case, accents and apostrophes, and maps back to the source', () => {
    const f = fold("Kith'ix Écho");
    expect(f.text).toBe('kithix echo');
    // "ix" in "kithix" sits at source index 5-6 (after the apostrophe).
    expect(f.map[4]).toBe(5);
  });
});

describe('matchItem', () => {
  it('matches without apostrophes or case', () => {
    expect(matchItem('kithix', "Kith'ix top logs")).not.toBeNull();
    expect(matchItem('ULATEK', "Ula'tek pulls")).not.toBeNull();
    expect(matchItem("kith'ix", "Kith'ix top logs")).not.toBeNull();
  });

  it('ignores accents', () => {
    expect(matchItem('echo', 'Écho')).not.toBeNull();
    expect(matchItem('écho', 'Echo')).not.toBeNull();
  });

  it('highlights the matched part of the title in source positions', () => {
    const m = matchItem('kith', "Kith'ix top logs");
    expect(m?.ranges).toEqual([[0, 4]]);
    // A match that spans the apostrophe covers it.
    expect(matchItem('kithix', "Kith'ix top logs")?.ranges).toEqual([[0, 7]]);
  });

  it('ranks a word start above the inside of a word', () => {
    const start = matchItem('log', 'Top logs');
    const inside = matchItem('log', 'Backlog');
    expect(start!.score).toBeGreaterThan(inside!.score);
  });

  it('ranks the first word above a later word', () => {
    expect(matchItem('top', 'Top logs')!.score).toBeGreaterThan(
      matchItem('logs', 'Top logs')!.score,
    );
  });

  it('ranks the title above a keyword', () => {
    const title = matchItem('dash', 'Dashboard', ['pulls']);
    const keyword = matchItem('pull', 'Dashboard', ['pulls']);
    expect(title!.score).toBeGreaterThan(keyword!.score);
  });

  it('reports the keyword that carried the match', () => {
    const m = matchItem('combat', 'Settings › Game', [
      'Retail',
      'Combat log folder',
    ]);
    expect(m?.keyword).toBe('Combat log folder');
    expect(m?.ranges).toEqual([]);
    expect(matchItem('game', 'Settings › Game', ['Retail'])?.keyword).toBe(
      undefined,
    );
  });

  it('needs every word to match', () => {
    expect(matchItem('top kith', "Kith'ix top logs")).not.toBeNull();
    expect(matchItem('top zzz', "Kith'ix top logs")).toBeNull();
    expect(
      matchItem('settings log', 'Settings › Game', ['Combat log folder']),
    ).not.toBeNull();
  });

  it('matches nothing for an unknown word', () => {
    expect(matchItem('zzz', 'Dashboard', ['pulls'])).toBeNull();
  });

  it('matches everything for an empty query', () => {
    expect(matchItem('  ', 'Dashboard')).toEqual({ score: 0, ranges: [] });
  });
});
