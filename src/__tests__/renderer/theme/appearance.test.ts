/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';
import { PREF } from '../../../renderer/prefs';
import { READABLE_CLASS_COLOR } from '../../../renderer/classColors';
import {
  COLORWAYS,
  DEFAULT_COLORWAY,
  deriveTokens,
} from '../../../renderer/theme/colorways';
import {
  applyAppearance,
  getAppearance,
  setGlass,
  setMotion,
  setTheme,
  useAppearance,
  watchSystemMotion,
} from '../../../renderer/theme/appearance';

type Listener = () => void;

/** A controllable `prefers-reduced-motion` media query. */
const mockReducedMotion = (initial: boolean) => {
  const state = { matches: initial, listeners: [] as Listener[] };
  window.matchMedia = jest.fn().mockImplementation(() => ({
    get matches() {
      return state.matches;
    },
    addEventListener: (_: string, l: Listener) => state.listeners.push(l),
  }));
  return {
    set(matches: boolean) {
      state.matches = matches;
      state.listeners.forEach((l) => l());
    },
  };
};

const html = document.documentElement;

beforeEach(() => {
  localStorage.clear();
  mockReducedMotion(false);
});

describe('appearance', () => {
  it('falls back to defaults for missing or invalid stored values', () => {
    localStorage.setItem(PREF.theme, 'not-a-theme');
    localStorage.setItem(PREF.glass, 'frosted');
    localStorage.setItem(PREF.motion, 'sometimes');
    applyAppearance();
    expect(getAppearance()).toEqual({
      theme: DEFAULT_COLORWAY,
      mode: COLORWAYS[DEFAULT_COLORWAY].mode,
      glass: 'rich',
      motion: 'system',
      reducedMotion: false,
    });
  });

  it('writes the data-* contract, colour scheme and variables to <html>', () => {
    setTheme('alabaster-glass');
    setGlass('solid');
    setMotion('reduced');
    expect(html.dataset.theme).toBe('alabaster-glass');
    expect(html.dataset.mode).toBe('light');
    expect(html.dataset.glass).toBe('solid');
    expect(html.dataset.motion).toBe('reduced');
    expect(html.style.colorScheme).toBe('light');
    const tokens = deriveTokens(COLORWAYS['alabaster-glass']);
    Object.entries(tokens).forEach(([name, value]) => {
      expect(html.style.getPropertyValue(`--${name}`)).toBe(value);
    });
  });

  it('class colours are variables that follow the mode', () => {
    expect(READABLE_CLASS_COLOR.PRIEST).toBe('var(--class-priest)');
    setTheme('alabaster-glass');
    const light = html.style.getPropertyValue('--class-priest');
    const dark = Object.keys(COLORWAYS).find(
      (id) => COLORWAYS[id as keyof typeof COLORWAYS].mode === 'dark',
    ) as keyof typeof COLORWAYS;
    setTheme(dark);
    expect(html.style.getPropertyValue('--class-priest')).not.toBe(light);
  });

  it("motion 'system' follows prefers-reduced-motion live", () => {
    const mq = mockReducedMotion(false);
    setMotion('system');
    watchSystemMotion();
    expect(html.dataset.motion).toBe('normal');
    mq.set(true);
    expect(html.dataset.motion).toBe('reduced');
    expect(getAppearance().reducedMotion).toBe(true);
    setMotion('normal');
    expect(html.dataset.motion).toBe('normal');
  });

  it('useAppearance re-renders subscribers on change', () => {
    setTheme(DEFAULT_COLORWAY);
    const { result } = renderHook(() => useAppearance());
    expect(result.current.theme).toBe(DEFAULT_COLORWAY);
    act(() => setTheme('warm-linen'));
    expect(result.current.theme).toBe('warm-linen');
    expect(result.current.mode).toBe('light');
    act(() => setGlass('subtle'));
    expect(result.current.glass).toBe('subtle');
  });
});
