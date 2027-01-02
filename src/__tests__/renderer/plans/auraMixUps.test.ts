// Which other debuffs a picture also lights up for (plans/auras/mixUps.ts).
import fs from 'fs';
import path from 'path';
import {
  firstLook,
  lengthHint,
  mixUps,
  mixUpText,
} from '../../../renderer/plans/auras/mixUps';
import {
  AuraRule,
  Debuff,
  Look,
  PICTURE_LIMITS,
} from '../../../renderer/plans/auras/model';
import {
  DISPELS,
  PICTURES,
  setSound,
} from '../../../renderer/plans/auras/pictures';

const debuff = (
  id: number,
  name: string,
  seconds: number,
  extra: Partial<Debuff> = {},
): Debuff => ({
  id,
  name,
  pulls: 3,
  people: 4,
  seconds,
  typical: seconds,
  stacks: 0,
  refreshed: false,
  tanks: 1,
  ...extra,
});
const BRAND = debuff(900101, 'Synthetic Brand', 8);
const rule = (look: Look, extra: Partial<AuraRule> = {}): AuraRule => ({
  spellId: 900101,
  name: 'Synthetic Brand',
  on: 'gain',
  unit: 'me',
  show: { as: 'icon' },
  look,
  ...extra,
});
const mythic = (...others: Debuff[]) => new Map([[16, [BRAND, ...others]]]);

test('"at most" takes the number itself, and nothing longer', () => {
  const seen = mythic(
    debuff(1, 'Short', 3),
    debuff(2, 'Same', 8.1),
    debuff(3, 'Longer', 9),
  );
  expect(mixUps(rule({ maxDur: 8 }), seen)).toEqual({
    also: ['Short', 'Same'],
    unsure: [],
    own: 'yes',
    compared: true,
  });
  expect(mixUpText(rule({ maxDur: 8 }), seen)).toBe(
    'Also shows for: Short, Same.',
  );
  expect(mixUpText(rule({ maxDur: 8 }), mythic(debuff(3, 'Longer', 9)))).toBe(
    'Only this one, as far as our pulls show.',
  );
});

test('a steady one is as long as it mostly was, not as its longest', () => {
  const steady = (seconds: number, typical: number) =>
    mixUps(rule({ maxDur: 8 }), mythic(debuff(1, 'Mark', seconds, { typical })))
      .also;
  expect(steady(8.5, 8)).toEqual(['Mark']);
  expect(steady(8.6, 8)).toEqual([]); // not steady: it did last longer
  expect(steady(9, 9)).toEqual([]);
  const own = new Map([
    [16, [debuff(900101, 'Synthetic Brand', 8.5, { typical: 8 })]],
  ]);
  expect(firstLook(rule({}), own)).toEqual({ maxDur: 8 });
  expect(mixUps(rule({ maxDur: 8 }), own).own).toBe('yes');
  expect(lengthHint(rule({ maxDur: 8 }), own)).toMatch(
    /^Our pulls saw it last 8 s\./,
  );
});

test('a length nobody measured never counts as the only one', () => {
  const text = mixUpText(rule({ maxDur: 8 }), mythic(debuff(1, 'Endless', 0)));
  expect(text).toBe('Length not known, so maybe also for: Endless.');
  expect(
    mixUpText(
      rule({ maxDur: 8 }),
      mythic(debuff(1, 'Endless', 0), debuff(2, 'Short', 3)),
    ),
  ).toBe(
    'Also shows for: Short. Length not known, so maybe also for: Endless.',
  );
});

test('renewed while it was on: the time we saw can be several in a row', () => {
  const stacking = debuff(1, 'Stacking', 40, { refreshed: true });
  expect(mixUps(rule({ maxDur: 8 }), mythic(stacking)).unsure).toEqual([
    'Stacking',
  ]);
  expect(mixUps(rule({ maxDur: 40 }), mythic(stacking)).also).toEqual([
    'Stacking',
  ]);
});

test("each of the rule's difficulties is looked at on its own", () => {
  const seen = new Map([
    [15, [BRAND, debuff(1, 'Mark', 6), debuff(2, 'Heroic only', 2)]],
    [16, [BRAND, debuff(1, 'Mark', 12), debuff(3, 'Mythic only', 2)]],
  ]);
  const also = (diffs?: number[]) =>
    mixUps(rule({ maxDur: 8 }, { diffs }), seen).also;
  // 12 s on Mythic, and still short enough on Heroic.
  expect(also()).toEqual(['Mark', 'Heroic only', 'Mythic only']);
  expect(also([16])).toEqual(['Mythic only']);
  // The list beside the card can be full: of the other difficulties.
  expect(mixUpText(rule({ maxDur: 8 }, { diffs: [14] }), seen)).toMatch(
    /^No debuffs seen yet on this rule's difficulties, /,
  );
});

test('our logs hold no dispel type and no boss debuffs, so nothing is certain then', () => {
  const seen = mythic(debuff(1, 'Short', 3), debuff(2, 'Endless', 0));
  expect(mixUpText(rule({ maxDur: 8, dispel: 'Magic' }), seen)).toBe(
    "May also show for: Short. Length not known, so maybe also for: Endless. Our logs don't say which of them are Magic debuffs.",
  );
  expect(mixUpText(rule({ boss: true }), seen)).toBe(
    "May also show for: Short, Endless. Our logs don't say which of them are boss debuffs.",
  );
});

test('"only this one" is said when it is known, not when this one may not fit', () => {
  const long = mythic(debuff(1, 'Longer', 30));
  const text = (look: Look, seen = long, extra = {}) =>
    mixUpText(rule(look, extra), seen);
  expect(text({ maxDur: 8 })).toBe('Only this one, as far as our pulls show.');
  // Too short for the debuff itself, whatever else is set.
  const none = 'No debuff our pulls saw fits these.';
  expect(text({ maxDur: 2 })).toBe(none);
  expect(text({ maxDur: 2, dispel: 'Magic' })).toBe(none);
  // Our logs don't say what it is.
  const nothing = 'Nothing else, as far as our pulls show.';
  const unsure = (kind: string) =>
    `${nothing} Our logs don't say if this one is a ${kind} debuff.`;
  expect(text({ maxDur: 8, dispel: 'Magic' })).toBe(unsure('Magic'));
  expect(text({ maxDur: 8, boss: true })).toBe(unsure('boss'));
  expect(text({ maxDur: 8, dispel: 'Curse', boss: true })).toBe(
    unsure('Curse boss'),
  );
  // Nobody saw how long it lasts, or saw it at all.
  const endless = new Map([[16, [debuff(900101, 'Synthetic Brand', 0)]]]);
  expect(text({ maxDur: 8 }, endless)).toBe(nothing);
  expect(text({ maxDur: 8 }, long, { spellId: 900999 })).toBe(
    'Also shows for: Synthetic Brand (900101).',
  );
  expect(text({ maxDur: 2 }, long, { spellId: 900999 })).toBe(nothing);
  // Short enough on Heroic only.
  const differs = new Map([
    [15, [debuff(900101, 'Synthetic Brand', 5)]],
    [16, [debuff(900101, 'Synthetic Brand', 12)]],
  ]);
  expect(mixUps(rule({ maxDur: 8 }), differs).own).toBe('partly');
  expect(text({ maxDur: 8 }, differs)).toBe(nothing);
  expect(text({ maxDur: 8 }, differs, { diffs: [15] })).toMatch(/^Only this/);
});

test('on the co-tank: not the ones no tank ever got', () => {
  const seen = mythic(
    debuff(1, 'On tanks', 3),
    debuff(2, 'On the others', 3, { tanks: 0 }),
    debuff(3, 'Not told', 3, { tanks: undefined }),
  );
  const look = { maxDur: 8 };
  expect(mixUps(rule(look, { unit: 'cotank' }), seen).also).toEqual([
    'On tanks',
    'Not told',
  ]);
  expect(mixUps(rule(look), seen).also).toHaveLength(3);
});

test('another spell of the same name is told apart by its ID', () => {
  expect(
    mixUpText(rule({ maxDur: 8 }), mythic(debuff(7, 'Synthetic Brand', 4))),
  ).toBe('Also shows for: Synthetic Brand (7).');
});

test('a long list is not cut: each one is named', () => {
  const many = Array.from({ length: 20 }, (_, i) => debuff(i + 1, `D${i}`, 2));
  expect(mixUpText(rule({ maxDur: 8 }), mythic(...many))).toBe(
    `Also shows for: ${many.map((d) => d.name).join(', ')}.`,
  );
});

test('nothing to compare with: it says so', () => {
  expect(mixUpText(rule({ maxDur: 8 }), new Map())).toMatch(/can't say/);
  expect(mixUpText(rule({ maxDur: 8 }), new Map([[16, []]]))).toMatch(
    /can't say/,
  );
  expect(mixUpText(rule({ maxDur: 8 }), null)).toMatch(/^On every boss/);
});

test('a picture starts with the length our pulls saw, longest difficulty first', () => {
  const of = (...seconds: number[]) =>
    firstLook(
      rule({}),
      new Map(
        seconds.map((s, i) => [14 + i, [debuff(900101, 'Synthetic Brand', s)]]),
      ),
    );
  expect(of(8)).toEqual({ maxDur: 8 });
  expect(of(5.9, 8.2)).toEqual({ maxDur: 8 });
  expect(of(8.4)).toEqual({ maxDur: 9 });
  expect(of(0.2)).toEqual({ maxDur: 1 });
  expect(of(600.2)).toEqual({ maxDur: 600 });
  // No length, or one the server doesn't take.
  expect(of(0)).toEqual({ boss: true });
  expect(of(700)).toEqual({ boss: true });
  expect(firstLook(rule({}), null)).toEqual({ boss: true });
  // It shows for the debuff it was made for.
  for (const s of [0.2, 5.9, 8.2, 8.4, 600.2])
    expect(
      mixUps(
        rule(of(s)),
        new Map([[16, [debuff(900101, 'Synthetic Brand', s)]]]),
      ).own,
    ).toBe('yes');
});

test('a length that changes, or was seen once, is not taken for the real one', () => {
  const of = (extra: Partial<Debuff>) => {
    const seen = new Map([
      [16, [debuff(900101, 'Synthetic Brand', 77.4, extra)]],
    ]);
    return [
      firstLook(rule({}), seen),
      lengthHint(rule({ boss: true }), seen),
    ] as const;
  };
  const tooltip =
    ' Use the length in its tooltip. If it has no length, leave the length empty.';
  expect(of({ typical: 23 })).toEqual([
    { boss: true },
    `Our pulls saw it last up to 77.4 s, mostly 23 s.${tooltip}`,
  ]);
  expect(of({ typical: 76.4 })[0]).toEqual({ boss: true });
  expect(of({ typical: 77.2 })[0]).toEqual({ maxDur: 77 });
  expect(of({ pulls: 1, people: 1 })[0]).toEqual({ boss: true });
  expect(of({ pulls: 1, people: 2 })).toEqual([
    { maxDur: 78 },
    'Our pulls saw it last 77.4 s. If its tooltip has no length, leave the length empty.',
  ]);
  expect(lengthHint(rule({ boss: true }), new Map())).toBe(
    `Our pulls don't tell how long it lasts.${tooltip}`,
  );
});

test("only the rule's own difficulties say how long it lasts", () => {
  const seen = new Map([
    [15, [debuff(900101, 'Synthetic Brand', 6)]],
    [16, [debuff(900101, 'Synthetic Brand', 10)]],
  ]);
  const heroic = rule({}, { diffs: [15] });
  expect(firstLook(heroic, seen)).toEqual({ maxDur: 6 });
  expect(lengthHint(heroic, seen)).toMatch(/^Our pulls saw it last 6 s\./);
  expect(firstLook(rule({}), seen)).toEqual({ maxDur: 10 });
  expect(firstLook(rule({}, { diffs: [14] }), seen)).toEqual({ boss: true });
});

test('one that was renewed while it was on is shorter than what we saw', () => {
  const seen = new Map([
    [16, [debuff(900101, 'Synthetic Brand', 16, { refreshed: true })]],
  ]);
  expect(firstLook(rule({}), seen)).toEqual({ boss: true });
  expect(lengthHint(rule({ boss: true }), seen)).toBe(
    'Our pulls saw it last up to 16 s, mostly 16 s. It was renewed while it was on, so each one may be shorter. Use the length in its tooltip. If it has no length, leave the length empty.',
  );
});

test('renewed, but never seen to end: nothing it could be shorter than', () => {
  const seen = new Map([
    [16, [debuff(900101, 'Synthetic Brand', 0, { refreshed: true })]],
  ]);
  expect(lengthHint(rule({ boss: true }), seen)).not.toMatch(/renewed/);
});

test('the sound stays when the server would not take the picture alone', () => {
  const both = rule({ maxDur: 8 }, { sound: 'Horn' });
  expect(setSound('u1', both, null)).toHaveLength(2);
  expect(setSound('u1', { ...both, unit: 'boss' }, null)).toEqual([]);
  expect(setSound('u1', { ...both, look: undefined }, null)).toEqual([]);
});

test("the debuff's own length: a picture too short for it", () => {
  const seen = mythic();
  expect(mixUps(rule({ maxDur: 7 }), seen).own).toBe('no');
  expect(mixUps(rule({ dispel: 'Magic' }), seen).own).toBe('yes');
  expect(lengthHint(rule({ maxDur: 8 }), seen)).toBe(
    'Our pulls saw it last 8 s. If its tooltip has no length, leave the length empty.',
  );
});

test('the lists and limits are the contract file’s', () => {
  const { pictures } = JSON.parse(
    fs.readFileSync(
      path.resolve(
        __dirname,
        '../../../../tools/addon/aura-rules-contract.json',
      ),
      'utf8',
    ),
  );
  expect(PICTURES).toEqual(pictures.as);
  expect(DISPELS).toEqual(pictures.dispel);
  expect(PICTURE_LIMITS).toEqual(pictures.limits);
});
