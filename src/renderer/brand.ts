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
 * Cooldown planner (wave 2b): boss mechanic kinds and spell categories, for
 * inline styles and SVG. Same values as the `mech-*` / `cat-*` Tailwind
 * colours (tailwind.config.js); raid DR uses the brand accent.
 */
export const MECH_COLORS = {
  raid: '#E8875A',
  tank: '#E07A9B',
  soak: '#C9BE62',
  debuff: '#B48AE6',
  move: '#5FB7D6',
  other: '#958C83',
} as const;

export const SPELL_CATEGORY_COLORS = {
  healing: '#A6D08A',
  raidDr: BRAND,
  external: '#F0A3C8',
  personal: '#9FB3C8',
  movement: '#5FB7D6',
  utility: '#958C83',
} as const;

/** A spell's sunken sub-row in the planner (`row-sub`). */
export const ROW_SUB = 'hsl(var(--row-sub))';
