import fs from 'node:fs';
import path from 'node:path';
import type { PlanCd, PlanData, PlanNote } from '../../renderer/plans/model';
import {
  cdSettingsOf,
  DISPLAY_TYPES,
  glowName,
  LOOK_LIMITS,
  resetLines,
  setLineField,
  sharedValue,
} from '../../renderer/plans/look';
import { applyOps, inverseOps } from '../../renderer/plans/sync';

const contract = JSON.parse(
  fs.readFileSync(
    path.resolve(__dirname, '../../../tools/addon/plan-look-contract.json'),
    'utf8',
  ),
);

const plan = {
  v: 1,
  timeline: { pullId: null },
  rows: {},
  cds: {
    c1: { row: 'r1', spellId: 1, t: 5, displayType: 'bar', note: 'Go' },
    c2: { row: 'r1', spellId: 2, t: 6, displayType: 'bar' },
    c3: { row: 'r1', spellId: 6262, itemId: 5512, t: 7, showSpellId: 9 },
  } as Record<string, PlanCd>,
  notes: {
    n1: { t: 8, text: 'Stack', who: 'healer', itemId: 5512 },
  } as Record<string, PlanNote>,
} as PlanData;

describe('plan look', () => {
  it('limits and styles match the contract file', () => {
    expect(LOOK_LIMITS).toEqual(contract.limits);
    expect(DISPLAY_TYPES).toEqual(contract.displayTypes);
  });

  it('shared value: same, none and mixed, over cooldowns and notes', () => {
    expect(sharedValue(plan, ['c1', 'c2'], 'displayType')).toEqual({
      mixed: false,
      value: 'bar',
    });
    expect(sharedValue(plan, ['c1', 'n1'], 'displayType').mixed).toBe(true);
    expect(sharedValue(plan, ['c2', 'n1'], 'duration')).toEqual({
      mixed: false,
      value: undefined,
    });
    expect(sharedValue(plan, ['c1', 'n1'], 'text').mixed).toBe(true);
  });

  it('sets only the lines that differ', () => {
    expect(
      setLineField(plan, ['c1', 'n1', 'gone'], 'displayType', 'bar'),
    ).toEqual([
      { op: 'set', path: ['notes', 'n1', 'displayType'], value: 'bar' },
    ]);
    expect(setLineField(plan, ['c1', 'c3'], 'shownSpell', null)).toEqual([
      { op: 'del', path: ['cds', 'c3', 'showSpellId'] },
    ]);
    // A note shows a spell or an item, not both.
    expect(setLineField(plan, ['n1'], 'shownSpell', 642)).toEqual([
      { op: 'del', path: ['notes', 'n1', 'itemId'] },
      { op: 'set', path: ['notes', 'n1', 'spellId'], value: 642 },
    ]);
  });

  it("a note's text can't be cleared", () => {
    expect(setLineField(plan, ['c1', 'n1'], 'text', null)).toEqual([
      { op: 'del', path: ['cds', 'c1', 'note'] },
    ]);
  });

  it("reset removes every look field and keeps time, raider, item and a note's text", () => {
    const after = applyOps(plan, resetLines(plan, ['c1', 'c3', 'n1']));
    expect(after.cds.c1).toEqual({ row: 'r1', spellId: 1, t: 5 });
    expect(after.cds.c3).toEqual({
      row: 'r1',
      spellId: 6262,
      itemId: 5512,
      t: 7,
    });
    expect(after.notes.n1).toEqual({ t: 8, text: 'Stack', who: 'healer' });
    expect(resetLines(after, ['c1', 'c3', 'n1'])).toEqual([]);
  });

  it('undo of a batch over 200 ops restores every line', () => {
    const cds = Object.fromEntries(
      Array.from({ length: 250 }, (_, i) => [
        `c${i}`,
        { row: 'r1', spellId: 1, t: i, ...(i % 2 ? { duration: 5 } : {}) },
      ]),
    );
    const big = { ...plan, cds };
    const ops = setLineField(big, Object.keys(cds), 'duration', 9);
    expect(ops).toHaveLength(250);
    expect(applyOps(applyOps(big, ops), inverseOps(big, ops))).toEqual(big);
  });

  it('a copy keeps the settings, not the raider, spell and time', () => {
    expect(cdSettingsOf(plan.cds.c3)).toEqual({ itemId: 5512, showSpellId: 9 });
    expect(cdSettingsOf(plan.cds.c1)).toEqual({
      displayType: 'bar',
      note: 'Go',
    });
  });

  it('names a raider the way the addon matches them', () => {
    expect(glowName({ name: 'Bob', realm: "Kel'Thuzad" })).toBe(
      'Bob-KelThuzad',
    );
    expect(glowName({ name: 'Bob', realm: 'Area 52' })).toBe('Bob-Area52');
    expect(glowName({ name: 'Bob', realm: '' })).toBe('Bob');
    // A name added by hand can hold what the server refuses.
    expect(glowName({ name: 'Two; Words', realm: 'Area 52' })).toBe(
      'TwoWords-Area52',
    );
    expect(glowName({ name: 'é'.repeat(24), realm: 'x'.repeat(40) })).toBe(
      `${'é'.repeat(24)}-${'x'.repeat(15)}`,
    );
  });
});
