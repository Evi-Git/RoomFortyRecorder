/**
 * [RoomFortyRecorder] Atmospheric Glass v2.0 colorways (spec:
 * RoomForty-Notes/decisions/2026-12-11-atmospheric-glass-v2-spec.md §4).
 *
 * The one source of truth for theme colours. `deriveTokens` turns a
 * colorway into every CSS variable the app reads: the spec's own names
 * (`--bg-canvas`, `--accent`, `--glass-fill`, …, hex/rgba) and the older
 * Tailwind token names (`--panel`, `--foreground`, `--brand`, …, as
 * `H S% L%` triplets so `hsl(var(--x) / 0.5)` keeps working). Pure: no DOM,
 * so the contrast tests can check every theme.
 */
import type { WoWCharacterClassType } from 'main/constants';

export type ThemeMode = 'dark' | 'light';

export type Colorway = {
  id: ColorwayId;
  label: string;
  mode: ThemeMode;
  canvas: string;
  surface: string;
  surface2: string;
  accent: string;
  accentInk: string;
  textPrimary: string;
  textSecondary: string;
  washPrimary: string;
  washSecondary: string;
  washTertiary?: string;
  glassFill: string;
  hudFill: string;
};

export const COLORWAY_IDS = [
  'champagne-titanium',
  'pure-obsidian',
  'void-spire',
  'abyssal-astral',
  'forge-ember',
  'forest-dusk',
  'alabaster-glass',
  'warm-linen',
] as const;

export type ColorwayId = (typeof COLORWAY_IDS)[number];

/** Closest to the Room Forty brass and the v2 icon. */
export const DEFAULT_COLORWAY: ColorwayId = 'champagne-titanium';

export const COLORWAYS: Record<ColorwayId, Colorway> = {
  'pure-obsidian': {
    id: 'pure-obsidian',
    label: 'Pure Obsidian',
    mode: 'dark',
    canvas: '#08090B',
    surface: '#111317',
    surface2: '#181B21',
    accent: '#E6E8EE',
    accentInk: '#08090B',
    textPrimary: '#F1F5F9',
    textSecondary: '#9CA3AF',
    washPrimary: 'rgba(203, 213, 225, 0.10)',
    washSecondary: 'rgba(148, 163, 184, 0.06)',
    glassFill: 'rgba(17, 19, 23, 0.72)',
    hudFill: 'rgba(14, 16, 20, 0.74)',
  },
  'void-spire': {
    id: 'void-spire',
    label: 'Void Spire',
    mode: 'dark',
    canvas: '#0A0618',
    surface: '#140E29',
    surface2: '#1C1538',
    accent: '#A78BFA',
    accentInk: '#0A0618',
    textPrimary: '#F5F2FF',
    textSecondary: '#B4A8D6',
    washPrimary: 'rgba(139, 92, 246, 0.22)',
    washSecondary: 'rgba(217, 70, 239, 0.14)',
    glassFill: 'rgba(24, 15, 48, 0.72)',
    hudFill: 'rgba(18, 11, 38, 0.74)',
  },
  'abyssal-astral': {
    id: 'abyssal-astral',
    label: 'Abyssal Astral',
    mode: 'dark',
    canvas: '#041017',
    surface: '#0A1B26',
    surface2: '#102635',
    accent: '#38BDF8',
    accentInk: '#041017',
    textPrimary: '#F0F9FF',
    textSecondary: '#93B8CE',
    washPrimary: 'rgba(56, 189, 248, 0.18)',
    washSecondary: 'rgba(14, 165, 233, 0.11)',
    glassFill: 'rgba(10, 27, 38, 0.72)',
    hudFill: 'rgba(7, 21, 30, 0.74)',
  },
  'forge-ember': {
    id: 'forge-ember',
    label: 'Forge Ember',
    mode: 'dark',
    canvas: '#130A07',
    surface: '#1F120D',
    surface2: '#2A1912',
    accent: '#F59E0B',
    accentInk: '#130A07',
    textPrimary: '#FDF6EE',
    textSecondary: '#C6AE9B',
    washPrimary: 'rgba(245, 158, 11, 0.18)',
    washSecondary: 'rgba(234, 88, 12, 0.13)',
    glassFill: 'rgba(31, 18, 13, 0.74)',
    hudFill: 'rgba(24, 14, 10, 0.76)',
  },
  'forest-dusk': {
    id: 'forest-dusk',
    label: 'Forest Dusk',
    mode: 'dark',
    canvas: '#080A06',
    surface: '#10140D',
    surface2: '#171D13',
    accent: '#89AF5A',
    accentInk: '#080A06',
    textPrimary: '#F2F5EC',
    textSecondary: '#A9B59E',
    washPrimary: 'rgba(137, 175, 90, 0.16)',
    washSecondary: 'rgba(76, 163, 100, 0.10)',
    washTertiary: 'rgba(120, 95, 65, 0.08)',
    glassFill: 'rgba(16, 20, 13, 0.74)',
    hudFill: 'rgba(12, 16, 10, 0.76)',
  },
  'champagne-titanium': {
    id: 'champagne-titanium',
    label: 'Champagne Titanium',
    mode: 'dark',
    canvas: '#12110E',
    surface: '#1C1A16',
    surface2: '#26231D',
    accent: '#E2C799',
    accentInk: '#12110E',
    textPrimary: '#F7F3EC',
    textSecondary: '#BDB4A4',
    washPrimary: 'rgba(226, 199, 153, 0.16)',
    washSecondary: 'rgba(180, 152, 108, 0.09)',
    glassFill: 'rgba(28, 26, 22, 0.74)',
    hudFill: 'rgba(22, 20, 17, 0.76)',
  },
  'alabaster-glass': {
    id: 'alabaster-glass',
    label: 'Alabaster Glass',
    mode: 'light',
    canvas: '#EAF0F8',
    surface: '#FFFFFF',
    surface2: '#F3F6FB',
    accent: '#2563EB',
    accentInk: '#FFFFFF',
    textPrimary: '#0F172A',
    textSecondary: '#475569',
    washPrimary: 'rgba(59, 130, 246, 0.15)',
    washSecondary: 'rgba(147, 197, 253, 0.22)',
    glassFill: 'rgba(255, 255, 255, 0.72)',
    hudFill: 'rgba(255, 255, 255, 0.78)',
  },
  'warm-linen': {
    id: 'warm-linen',
    label: 'Warm Linen',
    mode: 'light',
    canvas: '#F3ECE3',
    surface: '#FCF9F5',
    surface2: '#F5EFE7',
    accent: '#B54F22',
    accentInk: '#FFFFFF',
    textPrimary: '#261B14',
    textSecondary: '#624F43',
    washPrimary: 'rgba(234, 158, 92, 0.18)',
    washSecondary: 'rgba(245, 208, 152, 0.22)',
    glassFill: 'rgba(252, 249, 245, 0.74)',
    hudFill: 'rgba(252, 249, 245, 0.80)',
  },
};

/** Spec §5: WCAG-tuned WoW class colours per mode. */
export const CLASS_COLORS: Record<
  ThemeMode,
  Record<WoWCharacterClassType, string>
> = {
  dark: {
    DEATHKNIGHT: '#FF4D6D',
    DEMONHUNTER: '#C75CFF',
    DRUID: '#FF8C38',
    EVOKER: '#3FC79D',
    HUNTER: '#AAD372',
    MAGE: '#40C7EB',
    MONK: '#00FF98',
    PALADIN: '#F48CBA',
    PRIEST: '#F0F4F8',
    ROGUE: '#FFF468',
    SHAMAN: '#3393FF',
    WARLOCK: '#A395FF',
    WARRIOR: '#D4A679',
    UNKNOWN: 'grey',
  },
  light: {
    DEATHKNIGHT: '#B91C1C',
    DEMONHUNTER: '#7E22CE',
    DRUID: '#B03A0A', // spec #C2410C: 4.4:1 on Warm Linen canvas
    EVOKER: '#0F766E',
    HUNTER: '#3F6212',
    MAGE: '#0369A1',
    MONK: '#047857',
    PALADIN: '#BE185D',
    PRIEST: '#334155',
    ROGUE: '#8F5706', // spec #A16207: 4.2:1 on Warm Linen canvas
    SHAMAN: '#1D4ED8',
    WARLOCK: '#5B21B6',
    WARRIOR: '#7C4A21',
    UNKNOWN: '#64748B',
  },
};

/** Mechanic kind colours per mode (Cooldown Planner; >= 4.5:1 on all surfaces). */
export const MECH_PALETTE: Record<
  ThemeMode,
  Record<'raid' | 'tank' | 'soak' | 'debuff' | 'move' | 'other', string>
> = {
  dark: {
    raid: '#E8875A',
    tank: '#E07A9B',
    soak: '#C9BE62',
    debuff: '#B48AE6',
    move: '#5FB7D6',
    other: '#A69E95',
  },
  light: {
    raid: '#B83C0B',
    tank: '#A61C4D',
    soak: '#7C6200',
    debuff: '#6D28D9',
    move: '#0369A1',
    other: '#57534E',
  },
};

/** Spell category colours per mode (Cooldown Planner; >= 4.5:1 on all surfaces). */
export const CAT_PALETTE: Record<
  ThemeMode,
  Record<'healing' | 'external' | 'personal' | 'movement' | 'utility', string>
> = {
  dark: {
    healing: '#A6D08A',
    external: '#F0A3C8',
    personal: '#9FB3C8',
    movement: '#5FB7D6',
    utility: '#A69E95',
  },
  light: {
    healing: '#2F6B1A',
    external: '#A21CAF',
    personal: '#335C75',
    movement: '#0369A1',
    utility: '#57534E',
  },
};

/** Time-trial / comparison chart series colours per mode (>= 4.5:1 on all surfaces). */
export const CHART_PALETTE: Record<
  ThemeMode,
  Record<'them' | 'good' | 'late' | 'bad' | 'fewer', string>
> = {
  dark: {
    them: '#8FA3FF',
    good: '#4ADE80',
    late: '#E5A55F',
    bad: '#F07A7A',
    fewer: '#C48BE0',
  },
  light: {
    them: '#2D46B9',
    good: '#157336',
    late: '#9A4D06',
    bad: '#B91C1C',
    fewer: '#7E22CE',
  },
};

/**
 * The strategy board's ink, the same in every colorway: it is drawn on map
 * pictures as well as on our own grid. Every mark has a `halo` around it, so
 * it reads on a dark and on a light map.
 */
export const BOARD_INK = {
  red: '#E5484D',
  orange: '#F2762E',
  yellow: '#F5C518',
  green: '#3FB950',
  teal: '#2DB8A8',
  blue: '#3B8EEA',
  purple: '#9B6DF0',
  pink: '#EC6CB9',
  white: '#F8FAFC',
  gray: '#9AA4B2',
  black: '#16181D',
} as const;
/** Around ink: dark, except around black. */
export const BOARD_HALO = { dark: '#0B0D11', light: '#F8FAFC' } as const;

type Semantic = {
  success: string;
  successBorder: string;
  error: string;
  errorBorder: string;
  errorText: string;
  warning: string;
  warningBorder: string;
  blue: string;
  blueBorder: string;
  destructive: string;
  destructiveInk: string;
  classInk: string;
  statusRec: string;
  statusReady: string;
};

/** Status colours per mode (pills, dots, error text; >= 4.5:1 on all surfaces). */
const SEMANTIC: Record<ThemeMode, Semantic> = {
  dark: {
    success: '#2FD480',
    successBorder: '#22A762',
    error: '#981B1B',
    errorBorder: '#701414',
    errorText: '#E36464',
    warning: '#EAB308',
    warningBorder: '#AA8209',
    blue: '#38BDF8',
    blueBorder: '#0284C7',
    destructive: '#831D1D',
    destructiveInk: '#F8FAFC',
    classInk: '#090A0D',
    statusRec: '#F0525A',
    statusReady: '#2FD480',
  },
  light: {
    success: '#157336',
    successBorder: '#166534',
    error: '#DC2626',
    errorBorder: '#B91C1C',
    errorText: '#B91C1C',
    warning: '#9A4D06',
    warningBorder: '#7C3E05',
    blue: '#1D4ED8',
    blueBorder: '#1E40AF',
    destructive: '#B91C1C',
    destructiveInk: '#FFFFFF',
    classInk: '#FFFFFF',
    statusRec: '#DC2626',
    statusReady: '#157336',
  },
};

// ---- colour maths (hex in, hex out) ----

type Rgb = [number, number, number];

const parse = (hex: string): Rgb => {
  const h = hex.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;
};

const toHex = ([r, g, b]: Rgb) =>
  `#${[r, g, b]
    .map((v) =>
      Math.round(Math.min(255, Math.max(0, v)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`.toUpperCase();

/** `a` moved `t` (0–1) of the way toward `b`. */
export const mix = (a: string, b: string, t: number) => {
  const [x, y] = [parse(a), parse(b)];
  return toHex([0, 1, 2].map((i) => x[i] + (y[i] - x[i]) * t) as Rgb);
};

const luminance = (hex: string) => {
  const [r, g, b] = parse(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** WCAG contrast ratio of two #RRGGBB colours. */
export const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

/** Nudges `fg` toward `toward` until it reads at `min` on every `bg`. */
const readable = (fg: string, bgs: string[], toward: string, min = 4.5) => {
  let out = fg;
  for (let t = 0.05; t <= 1.0001; t += 0.05) {
    if (bgs.every((bg) => contrast(out, bg) >= min)) return out;
    out = mix(fg, toward, t);
  }
  return out;
};

/** `H S% L%` for the older `hsl(var(--x))` tokens. */
export const hslTriplet = (hex: string) => {
  const [r, g, b] = parse(hex).map((v) => v / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
  }
  const f = (n: number) => Math.round(n * 10) / 10;
  return `${f(h)} ${f(s * 100)}% ${f(l * 100)}%`;
};

const rgba = (hex: string, a: number) => {
  const [r, g, b] = parse(hex);
  return `rgba(${r}, ${g}, ${b}, ${a})`;
};

/** The hex colours a colorway resolves to (contrast tests read these). */
export const resolveColorway = (c: Colorway) => {
  const dark = c.mode === 'dark';
  const sem = SEMANTIC[c.mode];
  const line = mix(c.surface2, c.textPrimary, dark ? 0.1 : 0.12);
  const card = mix(c.surface2, c.textPrimary, dark ? 0.07 : 0.05);
  const popover = dark ? mix(c.surface2, c.textPrimary, 0.1) : c.surface;
  // Muted text must still read on the busiest surfaces it sits on.
  const textSecondary = readable(
    c.textSecondary,
    [c.surface, c.surface2, card],
    c.textPrimary,
  );
  const textMuted = readable(
    mix(textSecondary, c.surface, 0.2),
    [c.canvas, c.surface, c.surface2],
    c.textPrimary,
  );
  return {
    ...c,
    textSecondary,
    textMuted,
    line,
    card,
    popover,
    popoverInset: mix(popover, c.textPrimary, 0.08),
    secondary: mix(c.surface2, c.textPrimary, 0.12),
    hover: mix(c.surface2, c.textPrimary, 0.06),
    panelDeep: mix(c.canvas, c.surface, 0.55),
    rowSub: mix(c.canvas, c.surface, 0.7),
    backgroundHigher: mix(c.canvas, c.surface, 0.5),
    brandSoft: mix(c.accent, c.textPrimary, dark ? 0.3 : 0.25),
    softText: mix(textSecondary, c.textPrimary, 0.5),
    ...sem,
    errorText: readable(sem.errorText, [c.surface, c.surface2], c.textPrimary),
  };
};

export type ResolvedColorway = ReturnType<typeof resolveColorway>;

/** Every CSS custom property (name without `--`) for one colorway. */
export const deriveTokens = (c: Colorway): Record<string, string> => {
  const r = resolveColorway(c);
  const dark = c.mode === 'dark';
  const t = hslTriplet;
  const tokens: Record<string, string> = {
    // Spec names (hex / rgba).
    'bg-canvas': r.canvas,
    'bg-surface': r.surface,
    'bg-surface-2': r.surface2,
    accent: r.accent,
    'accent-ink': r.accentInk,
    'text-primary': r.textPrimary,
    'text-secondary': r.textSecondary,
    'text-muted': r.textMuted,
    'line-color': r.line,
    'wash-primary': r.washPrimary,
    'wash-secondary': r.washSecondary,
    'wash-tertiary': r.washTertiary ?? 'transparent',
    'glass-fill': r.glassFill,
    'hud-fill': r.hudFill,
    'glass-solid': r.surface,
    'hud-solid': mix(r.canvas, r.surface, 0.6),
    'overlay-fill': rgba(r.canvas, dark ? 0.6 : 0.35),
    'specular-color': dark
      ? 'rgba(255, 255, 255, 0.08)'
      : 'rgba(255, 255, 255, 0.7)',
    // Layer 3 opaque data surface rhythm (borders & soft card elevation; zero blur).
    'border-subtle': rgba(r.textPrimary, dark ? 0.09 : 0.1),
    'border-strong': rgba(r.textPrimary, dark ? 0.17 : 0.18),
    'shadow-card': dark
      ? 'inset 0 1px 0 0 var(--specular-edge), 0 8px 24px -12px rgba(0, 0, 0, 0.55), 0 2px 6px -2px rgba(0, 0, 0, 0.35)'
      : 'inset 0 1px 0 0 var(--specular-edge), 0 6px 20px -10px rgba(15, 23, 42, 0.1), 0 1px 3px 0 rgba(15, 23, 42, 0.06)',
    'shadow-control': dark
      ? '0 1px 2px 0 rgba(0, 0, 0, 0.22)'
      : '0 1px 2px 0 rgba(15, 23, 42, 0.07)',
    'shimmer-base': r.surface2,
    'shimmer-peak': mix(r.surface2, r.textPrimary, dark ? 0.07 : 0.05),
    'status-rec': r.statusRec,
    'status-ready': c.id === 'forest-dusk' ? '#4CA364' : r.statusReady,

    // Older Tailwind tokens (H S% L%).
    background: t(r.canvas),
    'background-higher': t(r.backgroundHigher),
    'background-dark-gradient-from': t(
      dark ? mix(r.canvas, '#000000', 0.25) : r.canvas,
    ),
    'background-dark-gradient-to': t(r.canvas),
    walnut: t(r.canvas),
    panel: t(r.surface),
    'panel-deep': t(r.panelDeep),
    'panel-raised': t(r.surface2),
    'panel-line': t(r.line),
    'row-sub': t(r.rowSub),
    // Selected rows: surface-2 plus an accent bar. Class colours only reach
    // 4.5:1 here, never on panel-line (that is for lines and borders).
    'row-selected': t(r.surface2),
    foreground: t(r.textSecondary),
    'foreground-lighter': t(r.textPrimary),
    muted: t(mix(r.surface, r.surface2, 0.5)),
    'muted-foreground': t(r.textSecondary),
    'accent-hover': t(r.hover),
    'accent-hover-foreground': t(r.textPrimary),
    popover: t(r.popover),
    'popover-foreground': t(r.textPrimary),
    'popover-border': t(r.line),
    'popover-inset': t(r.popoverInset),
    border: t(r.line),
    input: t(r.line),
    card: t(r.card),
    'card-foreground': t(r.softText),
    primary: t(r.accent),
    'primary-foreground': t(r.accentInk),
    secondary: t(r.secondary),
    'secondary-foreground': t(r.softText),
    destructive: t(r.destructive),
    'destructive-foreground': t(r.destructiveInk),
    'class-ink': t(r.classInk),
    ring: t(r.accent),
    brand: t(r.accent),
    'brand-soft': t(r.brandSoft),
    success: t(r.success),
    'success-border': t(r.successBorder),
    error: t(r.error),
    'error-border': t(r.errorBorder),
    'error-foreground': t(r.errorText),
    warning: t(r.warning),
    'warning-border': t(r.warningBorder),
    'blue-accent': t(r.blue),
    'blue-accent-border': t(r.blueBorder),
    'video-item-background': t(r.surface),
    'video-item-background-hover': t(r.surface2),
    'video-item-border': t(r.line),
    'video-item-foreground': t(r.softText),
  };
  Object.entries(CLASS_COLORS[c.mode]).forEach(([cls, hex]) => {
    tokens[`class-${cls.toLowerCase()}`] = hex;
  });
  Object.entries(MECH_PALETTE[c.mode]).forEach(([k, hex]) => {
    tokens[`mech-${k}`] = t(hex);
  });
  Object.entries(CAT_PALETTE[c.mode]).forEach(([k, hex]) => {
    tokens[`cat-${k}`] = t(hex);
  });
  Object.entries(CHART_PALETTE[c.mode]).forEach(([k, hex]) => {
    tokens[`chart-${k}`] = t(hex);
  });
  return tokens;
};

export const isColorwayId = (v: unknown): v is ColorwayId =>
  typeof v === 'string' && (COLORWAY_IDS as readonly string[]).includes(v);
