import {
  difficultyOf,
  hitsLabel,
  lines,
  loadSection,
  loadView,
  nightOf,
  pullFlagsOf,
  roleOf,
  signed,
  sourceText,
} from '../../renderer/pulldesk/format';

describe('pulldesk format helpers', () => {
  it('nightOf counts pulls before 6 AM as the night before', () => {
    expect(nightOf(new Date(2026, 9, 22, 1, 30).getTime())).toBe('2026-10-21');
    expect(nightOf(new Date(2026, 9, 22, 5, 59).getTime())).toBe('2026-10-21');
    expect(nightOf(new Date(2026, 9, 22, 6, 0).getTime())).toBe('2026-10-22');
    expect(nightOf(new Date(2026, 0, 1, 2, 0).getTime())).toBe('2025-12-31');
  });

  it('signed shows the offset with a sign', () => {
    expect(signed(3.24)).toBe('+3.2s');
    expect(signed(-6)).toBe('-6s');
    expect(signed(0)).toBe('±0s');
    expect(signed(0.01)).toBe('±0s');
    expect(signed(75)).toMatch(/^\+/);
    expect(signed(-75)).toMatch(/^-/);
  });

  it('labels counts and sources', () => {
    expect(lines(1)).toBe('1 line');
    expect(lines(2)).toBe('2 lines');
    expect(hitsLabel(1)).toBe('1 hit');
    expect(hitsLabel(0)).toBe('0 hits');
    expect(sourceText('Boss')).toBe(' · Boss');
    expect(sourceText('nil')).toBe('');
    expect(sourceText()).toBe('');
  });

  it('difficultyOf names known ids and falls back', () => {
    expect(difficultyOf(16)).toBe('Mythic');
    expect(difficultyOf(233)).toBe('Mythic');
    expect(difficultyOf(15)).toBe('Heroic');
    expect(difficultyOf(99)).toBe('Difficulty 99');
  });

  it('roleOf finds the raider role or empty', () => {
    const roster = [{ name: 'A', role: 'tank' }];
    expect(roleOf(roster, 'A')).toBe('tank');
    expect(roleOf(roster, 'B')).toBe('');
  });

  it('pullFlagsOf keeps flags in the pull window, sorted, as seconds', () => {
    const flags = [
      { at: 20000, id: 'b' },
      { at: 11000, id: 'a' },
      { at: 500000, id: 'far' },
      { at: 4000, id: 'early' },
    ];
    const out = pullFlagsOf(flags, 10000, 60);
    expect(out.map((f) => f.id)).toEqual(['a', 'b']);
    expect(out[0].t).toBe(1);
    expect(pullFlagsOf(flags, null, 60)).toEqual([]);
  });
});

describe('pulldesk saved choices', () => {
  const store: Record<string, string> = {};
  beforeEach(() => {
    Object.keys(store).forEach((k) => delete store[k]);
    (global as unknown as { localStorage: unknown }).localStorage = {
      getItem: (k: string) => store[k] ?? null,
    };
  });

  it('loadSection and loadView accept known values only', () => {
    expect(loadSection()).toBe('deaths');
    store['rf-pulldesk-section'] = 'plan';
    expect(loadSection()).toBe('plan');
    store['rf-pulldesk-section'] = 'nope';
    expect(loadSection()).toBe('deaths');
    expect(loadView()).toBe('pulls');
    store['rf-pulldesk-view'] = 'journal';
    expect(loadView()).toBe('journal');
  });
});
