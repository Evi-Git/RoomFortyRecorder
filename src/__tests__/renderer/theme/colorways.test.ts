import {
  CAT_PALETTE,
  CHART_PALETTE,
  CLASS_COLORS,
  COLORWAYS,
  COLORWAY_IDS,
  MECH_PALETTE,
  contrast,
  deriveTokens,
  hslTriplet,
  resolveColorway,
} from '../../../renderer/theme/colorways';
import { READABLE_CLASS_COLOR } from '../../../renderer/classColors';
import {
  CHART_COLORS,
  MECH_COLORS,
  SPELL_CATEGORY_COLORS,
} from '../../../renderer/brand';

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

  it.each(themes)(
    '%s: accent ink and semantic tones read at 4.5:1',
    (_id, r) => {
      const t = r as ReturnType<typeof resolveColorway>;
      expect(contrast(t.accentInk, t.accent)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t.accent, t.surface)).toBeGreaterThanOrEqual(4.5);
      [t.canvas, t.surface, t.surface2].forEach((bg) => {
        expect(contrast(t.success, bg)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(t.warning, bg)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(t.blue, bg)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(t.errorText, bg)).toBeGreaterThanOrEqual(4.5);
      });
    },
  );

  it.each(themes)(
    '%s: class, mechanic, category, and chart colours read on all surfaces and with accentInk',
    (_id, r) => {
      const t = r as ReturnType<typeof resolveColorway>;
      const checkPalette = (
        label: string,
        palette: Record<string, string>,
        extraBgs: string[] = [],
      ) => {
        Object.entries(palette)
          .filter(([k]) => k !== 'UNKNOWN')
          .forEach(([name, hex]) => {
            [t.canvas, t.surface, t.surface2, t.accentInk, ...extraBgs].forEach(
              (bg) => {
                const ratio = contrast(hex, bg);
                if (ratio < 4.5)
                  throw new Error(`${label}.${name} ${hex} on ${bg}: ${ratio}`);
              },
            );
          });
      };
      checkPalette('CLASS', CLASS_COLORS[t.mode], [t.classInk]);
      checkPalette('MECH', MECH_PALETTE[t.mode]);
      checkPalette('CAT', CAT_PALETTE[t.mode]);
      checkPalette('CHART', CHART_PALETTE[t.mode]);
    },
  );

  it('points every class, mech, cat, and chart colour at a variable each theme writes', () => {
    const tokens = deriveTokens(COLORWAYS['warm-linen']);
    Object.entries(READABLE_CLASS_COLOR).forEach(([cls, value]) => {
      const name = `class-${cls.toLowerCase()}`;
      expect(value).toBe(`var(--${name})`);
      expect(tokens[name]).toBe(CLASS_COLORS.light[cls as 'MAGE']);
    });
    Object.entries(MECH_COLORS).forEach(([k, value]) => {
      expect(value).toBe(`hsl(var(--mech-${k}))`);
      expect(tokens[`mech-${k}`]).toBeDefined();
    });
    Object.entries(SPELL_CATEGORY_COLORS)
      .filter(([k]) => k !== 'raidDr')
      .forEach(([k, value]) => {
        expect(value).toBe(`hsl(var(--cat-${k}))`);
        expect(tokens[`cat-${k}`]).toBeDefined();
      });
    Object.entries(CHART_COLORS)
      .filter(([k]) => k !== 'you')
      .forEach(([k, value]) => {
        expect(value).toBe(`hsl(var(--chart-${k}))`);
        expect(tokens[`chart-${k}`]).toBeDefined();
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
