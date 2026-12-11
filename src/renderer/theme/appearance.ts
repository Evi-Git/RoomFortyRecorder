/**
 * [RoomFortyRecorder] Appearance: which colorway, how much glass, and
 * motion. Saved per PC (renderer/prefs.ts) and written to `<html>` as the
 * spec's attribute contract (Atmospheric Glass v2.0 §1):
 *
 *   <html data-theme="void-spire" data-mode="dark" data-glass="rich" data-motion="normal">
 *
 * plus the colorway's CSS variables (theme/colorways.ts) as inline styles.
 * `applyAppearance()` runs once before React renders (index.tsx), so the
 * first paint is already in the right theme.
 */
import { useSyncExternalStore } from 'react';
import { local, PREF } from '../prefs';
import { setClassColorMode } from '../classColors';
import {
  COLORWAYS,
  DEFAULT_COLORWAY,
  deriveTokens,
  isColorwayId,
  type ColorwayId,
  type ThemeMode,
} from './colorways';

export const GLASS_MODES = ['rich', 'subtle', 'solid'] as const;
export type GlassMode = (typeof GLASS_MODES)[number];

export const MOTION_PREFS = ['system', 'normal', 'reduced'] as const;
export type MotionPref = (typeof MOTION_PREFS)[number];

export type Appearance = {
  theme: ColorwayId;
  mode: ThemeMode;
  glass: GlassMode;
  motion: MotionPref;
  /** What `data-motion` resolves to (system follows Windows). */
  reducedMotion: boolean;
};

const isGlass = (v: unknown): v is GlassMode =>
  (GLASS_MODES as readonly unknown[]).includes(v);
const isMotion = (v: unknown): v is MotionPref =>
  (MOTION_PREFS as readonly unknown[]).includes(v);

const REDUCED_QUERY = '(prefers-reduced-motion: reduce)';

const systemReduced = () => {
  try {
    return window.matchMedia?.(REDUCED_QUERY).matches ?? false;
  } catch {
    return false;
  }
};

const read = (): Appearance => {
  const storedTheme = local.getString(PREF.theme, DEFAULT_COLORWAY);
  const theme = isColorwayId(storedTheme) ? storedTheme : DEFAULT_COLORWAY;
  const storedGlass = local.getString(PREF.glass, 'rich');
  const storedMotion = local.getString(PREF.motion, 'system');
  const motion = isMotion(storedMotion) ? storedMotion : 'system';
  return {
    theme,
    mode: COLORWAYS[theme].mode,
    glass: isGlass(storedGlass) ? storedGlass : 'rich',
    motion,
    reducedMotion:
      motion === 'reduced' || (motion === 'system' && systemReduced()),
  };
};

let current: Appearance | null = null;
const listeners = new Set<() => void>();

export const getAppearance = (): Appearance => {
  if (!current) current = read();
  return current;
};

/** Writes the attribute contract and the colorway's variables to `<html>`. */
export const applyAppearance = (
  root: HTMLElement = document.documentElement,
) => {
  current = read();
  const { theme, mode, glass, reducedMotion } = current;
  root.dataset.theme = theme;
  root.dataset.mode = mode;
  root.dataset.glass = glass;
  root.dataset.motion = reducedMotion ? 'reduced' : 'normal';
  root.style.colorScheme = mode;
  Object.entries(deriveTokens(COLORWAYS[theme])).forEach(([name, value]) =>
    root.style.setProperty(`--${name}`, value),
  );
  setClassColorMode(mode);
  listeners.forEach((l) => l());
};

let watching = false;

/** Follow Windows' "Animation effects" while motion is on System. */
export const watchSystemMotion = () => {
  if (watching) return;
  watching = true;
  try {
    window
      .matchMedia?.(REDUCED_QUERY)
      .addEventListener?.('change', () => applyAppearance());
  } catch {
    // Older Chromium without matchMedia listeners: picked up on next start.
  }
};

export const setTheme = (theme: ColorwayId) => {
  local.setString(PREF.theme, theme);
  applyAppearance();
};

export const setGlass = (glass: GlassMode) => {
  local.setString(PREF.glass, glass);
  applyAppearance();
};

export const setMotion = (motion: MotionPref) => {
  local.setString(PREF.motion, motion);
  applyAppearance();
};

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** The current appearance; re-renders when it changes. */
export const useAppearance = () =>
  useSyncExternalStore(subscribe, getAppearance, getAppearance);
