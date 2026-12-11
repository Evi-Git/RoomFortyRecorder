import type { WoWCharacterClassType } from 'main/constants';
import { CLASS_COLORS } from './theme/colorways';

/**
 * [RoomFortyRecorder] Class colours for the app: the Atmospheric Glass
 * spec's WCAG-tuned tints (theme/colorways.ts `CLASS_COLORS`), one set for
 * dark colorways and one for light. Each reads at 4.5:1 or better on every
 * colorway's page and surfaces (colorways.test.ts). `main/constants` keeps
 * Blizzard's exact values (upstream); the renderer reads these, via
 * `getWoWClassColor` in rendererutils.
 *
 * Values are CSS variable references (`var(--class-priest)`), written onto
 * `<html>` per mode by theme/appearance.ts, so every mounted tab switches
 * live on a dark ↔ light change without re-rendering (no mutable module
 * state for the React Compiler to memoize). Like `brand.ts`: fine for CSS
 * and SVG, not for canvas or colour maths (`plans/timeline/geometry.ts`
 * `withAlpha` falls back to `color-mix` for these).
 */
export const READABLE_CLASS_COLOR = Object.fromEntries(
  Object.keys(CLASS_COLORS.dark).map((cls) => [
    cls,
    `var(--class-${cls.toLowerCase()})`,
  ]),
) as Record<WoWCharacterClassType, string>;
