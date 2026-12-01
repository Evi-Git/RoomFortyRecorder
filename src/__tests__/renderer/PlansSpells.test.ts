import { specializationById } from '../../main/constants';
import { PLAN_SPELLS } from '../../renderer/plans/spellsData';
import {
  SPELL_CATEGORIES,
  planSpell,
  spellsFor,
} from '../../renderer/plans/spells';

const classTokens = new Set(
  Object.values(specializationById).map((s) => s.class),
);
const specsOf = (token: string) =>
  Object.entries(specializationById)
    .filter(([, s]) => s.class === token)
    .map(([id]) => Number(id));

describe('plan spell catalog', () => {
  it('has a useful number of entries', () => {
    expect(PLAN_SPELLS.length).toBeGreaterThanOrEqual(80);
    expect(PLAN_SPELLS.length).toBeLessThanOrEqual(140);
  });

  it('has unique spell ids that are positive integers', () => {
    const ids = PLAN_SPELLS.map((s) => s.spellId);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(Number.isInteger(id) && id > 0).toBe(true);
  });

  it('uses known class tokens and specs of that class', () => {
    for (const s of PLAN_SPELLS) {
      expect(classTokens.has(s.class as never)).toBe(true);
      if (s.specs !== null) {
        expect(s.specs.length).toBeGreaterThan(0);
        for (const spec of s.specs) {
          expect(specializationById[spec]?.class).toBe(s.class);
        }
      }
    }
  });

  it('uses valid categories, names and times', () => {
    for (const s of PLAN_SPELLS) {
      expect(SPELL_CATEGORIES).toContain(s.category);
      expect(s.name.trim()).not.toBe('');
      expect(s.duration).toBeGreaterThanOrEqual(0);
      expect(s.cd).toBeGreaterThan(0);
      if (s.charges === undefined) {
        expect(s.cd).toBeGreaterThanOrEqual(s.duration);
      } else {
        expect(s.charges).toBeGreaterThan(1);
      }
    }
  });

  it('has abbreviations of 1-3 characters, unique per class', () => {
    const seen = new Set<string>();
    for (const s of PLAN_SPELLS) {
      expect(s.abbr.length).toBeGreaterThanOrEqual(1);
      expect(s.abbr.length).toBeLessThanOrEqual(3);
      const key = `${s.class}:${s.abbr.toLowerCase()}`;
      expect(seen.has(key)).toBe(false);
      seen.add(key);
    }
  });

  it('gives every healer spec at least two healing or raid DR spells', () => {
    const healers = Object.entries(specializationById).filter(
      ([, s]) => s.role === 'healer',
    );
    expect(healers.length).toBeGreaterThanOrEqual(7);
    for (const [id, spec] of healers) {
      const n = spellsFor(spec.class, Number(id)).filter(
        (s) => s.category === 'healing' || s.category === 'raidDr',
      ).length;
      expect(n).toBeGreaterThanOrEqual(2);
    }
  });

  it('keeps the starter entries', () => {
    for (const id of [
      740, 115310, 31821, 64843, 62618, 108280, 98008, 97462, 363534,
    ]) {
      expect(planSpell(id)).not.toBeNull();
    }
  });

  it('is ordered by class, then category', () => {
    const rank = (c: string) => SPELL_CATEGORIES.indexOf(c as never);
    for (let i = 1; i < PLAN_SPELLS.length; i++) {
      const a = PLAN_SPELLS[i - 1];
      const b = PLAN_SPELLS[i];
      if (a.class === b.class) {
        expect(rank(b.category)).toBeGreaterThanOrEqual(rank(a.category));
      } else {
        expect(a.class < b.class).toBe(true);
      }
    }
  });

  it('every class has spells for each of its specs', () => {
    for (const token of classTokens) {
      for (const spec of specsOf(token)) {
        expect(spellsFor(token, spec).length).toBeGreaterThan(0);
      }
    }
  });
});
