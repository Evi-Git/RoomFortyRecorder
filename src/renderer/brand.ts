/**
 * [RoomFortyRecorder] Brand colors for places that need a literal color
 * (video markers, tags, MUI props, inline styles). Styling in CSS/Tailwind
 * uses the --brand token or the `brand` Tailwind color instead; keep these
 * in step with --brand and --brand-soft in App.css.
 */
export const BRAND = '#cca85c';
/** Same as the `panel-line` Tailwind token, for inline styles. */
export const PANEL_LINE = '#2A2521';
export const BRAND_SOFT = '#debf7c';

/**
 * Cooldown planner (wave 2b): boss mechanic kinds and spell categories, for
 * inline styles and SVG. Same values as the `mech-*` / `cat-*` Tailwind
 * colours (tailwind.config.js); raid DR uses the brand brass.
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
export const ROW_SUB = '#1A1714';
