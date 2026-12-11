import type { WoWCharacterClassType } from 'main/constants';
import { CLASS_COLORS, type ThemeMode } from './theme/colorways';

/**
 * [RoomFortyRecorder] Class colours for the app: the Atmospheric Glass
 * spec's WCAG-tuned tints (theme/colorways.ts `CLASS_COLORS`), one set for
 * dark colorways and one for light. Each reads at 4.5:1 or better on every
 * colorway's page and surfaces (colorways.test.ts). `main/constants` keeps
 * Blizzard's exact values (upstream); the renderer reads these, via
 * `getWoWClassColor` in rendererutils.
 *
 * The object is updated in place when the mode changes (theme/appearance.ts),
 * so a page picks the new set up the next time it renders.
 */
export const READABLE_CLASS_COLOR: Record<WoWCharacterClassType, string> = {
  ...CLASS_COLORS.dark,
};

export const setClassColorMode = (mode: ThemeMode) => {
  Object.assign(READABLE_CLASS_COLOR, CLASS_COLORS[mode]);
};
