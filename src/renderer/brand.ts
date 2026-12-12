/**
 * [RoomFortyRecorder] Theme colours for places that need a colour string
 * (video markers, tags, MUI props, inline styles, SVG). They are CSS
 * variable references, so they follow the active colorway
 * (theme/colorways.ts) — usable anywhere CSS reads a colour, not in canvas
 * or colour maths. Styling in CSS/Tailwind uses the `brand` / `panel-*`
 * Tailwind colours instead.
 */
export const BRAND = 'hsl(var(--brand))';
/** Same as the `panel-line` Tailwind token, for inline styles. */
export const PANEL_LINE = 'hsl(var(--panel-line))';
export const BRAND_SOFT = 'hsl(var(--brand-soft))';

/**
 * Cooldown planner: boss mechanic kinds and spell categories, for inline
 * styles and SVG. Follow the active colorway's dark/light WCAG palettes
 * (theme/colorways.ts); raid DR uses the brand accent.
 */
export const MECH_COLORS = {
  raid: 'hsl(var(--mech-raid))',
  tank: 'hsl(var(--mech-tank))',
  soak: 'hsl(var(--mech-soak))',
  debuff: 'hsl(var(--mech-debuff))',
  move: 'hsl(var(--mech-move))',
  other: 'hsl(var(--mech-other))',
} as const;

export const SPELL_CATEGORY_COLORS = {
  healing: 'hsl(var(--cat-healing))',
  raidDr: BRAND,
  external: 'hsl(var(--cat-external))',
  personal: 'hsl(var(--cat-personal))',
  movement: 'hsl(var(--cat-movement))',
  utility: 'hsl(var(--cat-utility))',
} as const;

/** Time-trial & comparison chart series colours (theme/colorways.ts). */
export const CHART_COLORS = {
  you: BRAND,
  them: 'hsl(var(--chart-them))',
  good: 'hsl(var(--chart-good))',
  late: 'hsl(var(--chart-late))',
  bad: 'hsl(var(--chart-bad))',
  fewer: 'hsl(var(--chart-fewer))',
} as const;

/** A spell's sunken sub-row in the planner (`row-sub`). */
export const ROW_SUB = 'hsl(var(--row-sub))';
