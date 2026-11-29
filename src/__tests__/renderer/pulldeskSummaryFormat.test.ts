import {
  avoidableTotals,
  bestSoFar,
  bossKey,
  isMythic,
  nameStyle,
  specsOf,
} from '../../renderer/pulldesk/summary/format';
import type {
  AvoidableRow,
  Raider,
} from '../../renderer/pulldesk/summary/types';

const row: AvoidableRow = {
  name: 'Fire',
  spellIds: [1],
  hits: 6,
  damage: 600,
  deaths: 3,
  pulls: 3,
  raidersHit: 2,
  raiders: [
    { name: 'A', hits: 4, damage: 400, deaths: 2, pulls: [0, 1, 2] },
    { name: 'B', hits: 2, damage: 200, deaths: 1, pulls: [2] },
    { name: 'C', hits: 0, damage: 0, deaths: 0 },
  ],
};

describe('summary format helpers', () => {
  it('bossKey joins encounter and difficulty', () => {
    expect(bossKey(2820, 16)).toBe('2820:16');
  });

  it('isMythic covers mythic and flex mythic only', () => {
    expect(isMythic(16)).toBe(true);
    expect(isMythic(233)).toBe(true);
    expect(isMythic(15)).toBe(false);
  });

  it('nameStyle is undefined without a spec', () => {
    expect(nameStyle()).toBeUndefined();
    expect(nameStyle(0)).toBeUndefined();
    expect(nameStyle(71)?.color).toBeTruthy();
  });

  it('specsOf maps names to spec ids and skips unknown specs', () => {
    const raiders = [
      { name: 'A', specId: 71 },
      { name: 'B' },
    ] as unknown as Raider[];
    expect(specsOf(raiders)).toEqual({ A: 71 });
  });

  it('avoidableTotals returns the row itself when nobody is left out', () => {
    expect(avoidableTotals(row, undefined)).toBe(row);
    expect(avoidableTotals(row, new Set())).toBe(row);
  });

  it('avoidableTotals recomputes from the raiders still included', () => {
    const t = avoidableTotals(row, new Set(['A']));
    expect(t.hits).toBe(2);
    expect(t.damage).toBe(200);
    expect(t.deaths).toBe(1);
    expect(t.raidersHit).toBe(1);
    expect(t.pulls).toBe(1);
    expect(avoidableTotals(row, new Set(['A', 'B', 'C'])).pulls).toBe(0);
  });

  it('bestSoFar is a running minimum, a kill counts as 0', () => {
    expect(
      bestSoFar([
        { percent: 80, kill: false },
        { percent: 90, kill: false },
        { percent: null, kill: false },
        { percent: 40, kill: false },
        { percent: 12, kill: true },
      ]),
    ).toEqual([80, 80, 80, 40, 0]);
    expect(bestSoFar([])).toEqual([]);
  });
});
