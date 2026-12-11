import {
  ago,
  clampGroupDelta,
  clampWindow,
  nearestCast,
  packLines,
  parseClock,
  planPaste,
  pasteNotice,
  snapSeconds,
  subRowsFor,
  tickStep,
  ticksFor,
  visibleBossCasts,
  whoLabel,
  withAlpha,
  zoomAround,
} from '../../renderer/plans/timeline/geometry';

const rows = {
  rrow00001: {
    name: 'Puzzlebox',
    realm: '',
    class: 'SHAMAN',
    spec: '264',
    order: 1,
    inactive: false,
  },
  rrow00002: {
    name: 'Shadeaux',
    realm: '',
    class: 'PRIEST',
    spec: '257',
    order: 2,
    inactive: false,
  },
};

describe('timeline geometry', () => {
  it('picks tick steps and ticks', () => {
    expect(tickStep(360)).toBe(30);
    expect(tickStep(20)).toBe(2);
    expect(ticksFor({ a: 0, b: 60 }).slice(0, 3)).toEqual([0, 5, 10]);
  });

  it('keeps windows inside the fight', () => {
    expect(clampWindow({ a: -5, b: 20 }, 300)).toEqual({ a: 0, b: 25 });
    expect(clampWindow({ a: 290, b: 330 }, 300)).toEqual({ a: 260, b: 300 });
    const z = zoomAround({ a: 0, b: 300 }, 300, 0.5, 100);
    expect(z.b - z.a).toBe(150);
    expect(z.a).toBeCloseTo(100 - (100 / 300) * 150);
  });

  it('clamps a group move as a group', () => {
    expect(clampGroupDelta([5, 100], -20, 300)).toBe(-5);
    expect(clampGroupDelta([5, 295], 20, 300)).toBe(5);
    expect(clampGroupDelta([], 3, 300)).toBe(0);
  });

  it('snaps to visible boss casts only', () => {
    const tl = {
      casts: [
        { t: 10, spellId: 1, kind: 'cast' as const, npcId: 0 },
        { t: 20, spellId: 2, kind: 'cast' as const, npcId: 0 },
        { t: 30, spellId: 1, kind: 'cast' as const, npcId: 0 },
      ],
    };
    const all = visibleBossCasts(tl, undefined);
    expect(all.map((c) => c.n)).toEqual([1, 1, 2]);
    const visible = visibleBossCasts(tl, {
      '2': { kind: 'raid', hidden: true },
    });
    expect(visible).toHaveLength(2);
    expect(nearestCast(visible, 29.2, 1.5)).toMatchObject({ spellId: 1, n: 2 });
    expect(nearestCast(visible, 20, 1.5)).toBeNull();
    expect(snapSeconds(2)).toBe(1.5);
    expect(snapSeconds(10)).toBeCloseTo(0.6);
  });

  it('lists placed spells first and honours hidden categories', () => {
    const subs = subRowsFor([108280], 'SHAMAN', 264, new Set());
    expect(subs[0].spellId).toBe(108280);
    expect(new Set(subs.map((s) => s.spellId)).size).toBe(subs.length);
    const hidden = subRowsFor(
      [108280],
      'SHAMAN',
      264,
      new Set(subs.map((s) => s.category)),
    );
    expect(hidden).toEqual([]);
  });

  it('plans a paste', () => {
    const clip = {
      items: [
        { row: 'rrow00001', spellId: 108280, dt: 0, settings: { note: 'x' } },
        { row: 'rrow00001', spellId: 98008, dt: 10, settings: {} },
      ],
    };
    const own = planPaste(clip, 50, null, rows, 300, () => true);
    expect(own.items.map((i) => [i.row, i.t])).toEqual([
      ['rrow00001', 50],
      ['rrow00001', 60],
    ]);
    const other = planPaste(clip, 50, 'rrow00002', rows, 300, () => true);
    expect(other.items.every((i) => i.row === 'rrow00002')).toBe(true);
    const mixed = planPaste(
      { items: [clip.items[0], { ...clip.items[1], row: 'rrow00002' }] },
      50,
      'rrow00002',
      rows,
      300,
      (r) => r === 'rrow00001',
    );
    expect(mixed.items).toHaveLength(1);
    expect(pasteNotice(mixed, 2)).toBe(
      "1 of 2 pasted: the others are someone else's rows.",
    );
    expect(pasteNotice(own, 2)).toBe('');
    expect(planPaste(clip, 295, null, rows, 300, () => true).items[1].t).toBe(
      300,
    );
  });

  it('labels who a note is for', () => {
    expect(whoLabel(undefined, rows)).toBe('All');
    expect(whoLabel('g3', rows)).toBe('G3');
    expect(whoLabel('class:PALADIN', rows)).toBe('Paladin');
    expect(whoLabel('row:rrow00002', rows)).toBe('Shadeaux');
    expect(whoLabel('spec:65', rows)).toBe('Holy Paladin');
  });

  it('packs overlapping items onto lines', () => {
    expect(
      packLines([
        { start: 0, size: 10 },
        { start: 5, size: 10 },
        { start: 12, size: 4 },
      ]),
    ).toEqual([0, 1, 0]);
  });

  it('parses clock text and relative times', () => {
    expect(parseClock('1:05')).toBe(65);
    expect(parseClock('65')).toBe(65);
    expect(parseClock('1:05.5')).toBe(65.5);
    expect(parseClock('abc')).toBeNull();
    expect(ago(0, 10_000)).toBe('just now');
    expect(ago(0, 180_000)).toBe('3 min ago');
    expect(withAlpha('#3E9BFF', 0.5)).toBe('rgba(62, 155, 255, 0.5)');
    expect(withAlpha('var(--class-mage)', 0.38)).toBe(
      'color-mix(in srgb, var(--class-mage) 38%, transparent)',
    );
  });
});
