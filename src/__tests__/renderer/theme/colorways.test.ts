import {
  CLASS_COLORS,
  COLORWAYS,
  COLORWAY_IDS,
  contrast,
  deriveTokens,
  hslTriplet,
  resolveColorway,
} from '../../../renderer/theme/colorways';
import { READABLE_CLASS_COLOR } from '../../../renderer/classColors';

const themes = COLORWAY_IDS.map((id) => [id, resolveColorway(COLORWAYS[id])]);

describe('colorways', () => {
  it('has all 8 spec colorways, two of them light', () => {
    expect(COLORWAY_IDS).toHaveLength(8);
    expect(
      COLORWAY_IDS.filter((id) => COLORWAYS[id].mode === 'light').sort(),
    ).toEqual(['alabaster-glass', 'warm-linen']);
  });

  it.each(themes)('%s: text reads at 4.5:1 on every surface', (_id, r) => {
    const t = r as ReturnType<typeof resolveColorway>;
    [t.canvas, t.surface, t.surface2].forEach((bg) => {
      expect(contrast(t.textPrimary, bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t.textSecondary, bg)).toBeGreaterThanOrEqual(4.5);
    });
    expect(contrast(t.textSecondary, t.card)).toBeGreaterThanOrEqual(4.5);
    [t.canvas, t.surface, t.surface2].forEach((bg) => {
      expect(contrast(t.textMuted, bg)).toBeGreaterThanOrEqual(4.5);
    });
    expect(contrast(t.textPrimary, t.line)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(themes)('%s: accent ink and accent text read', (_id, r) => {
    const t = r as ReturnType<typeof resolveColorway>;
    expect(contrast(t.accentInk, t.accent)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(t.accent, t.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(t.errorText, t.surface)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(themes)(
    '%s: class colours read on the page, surfaces and selected rows (surface-2)',
    (_id, r) => {
      const t = r as ReturnType<typeof resolveColorway>;
      Object.entries(CLASS_COLORS[t.mode])
        .filter(([k]) => k !== 'UNKNOWN')
        .forEach(([cls, hex]) => {
          [t.canvas, t.surface, t.surface2].forEach((bg) => {
            const ratio = contrast(hex, bg);
            if (ratio < 4.5)
              throw new Error(`${cls} ${hex} on ${bg}: ${ratio}`);
          });
        });
    },
  );

  it('points every class colour at a variable each theme writes', () => {
    const tokens = deriveTokens(COLORWAYS['warm-linen']);
    Object.entries(READABLE_CLASS_COLOR).forEach(([cls, value]) => {
      const name = `class-${cls.toLowerCase()}`;
      expect(value).toBe(`var(--${name})`);
      expect(tokens[name]).toBe(CLASS_COLORS.light[cls as 'MAGE']);
    });
  });

  it('gives every theme the same token names', () => {
    const names = Object.keys(deriveTokens(COLORWAYS['void-spire'])).sort();
    COLORWAY_IDS.forEach((id) =>
      expect(Object.keys(deriveTokens(COLORWAYS[id])).sort()).toEqual(names),
    );
  });

  it('writes hsl triplets the older tokens expect', () => {
    expect(hslTriplet('#FFFFFF')).toBe('0 0% 100%');
    expect(hslTriplet('#000000')).toBe('0 0% 0%');
    expect(deriveTokens(COLORWAYS['pure-obsidian']).panel).toMatch(
      /^[\d.]+ [\d.]+% [\d.]+%$/,
    );
  });
});
