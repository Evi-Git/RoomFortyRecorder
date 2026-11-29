import { formatDuration } from '../format';
import { classColor } from '../logs/format';
import { DIFFICULTY_NAME } from './constants';
import type { Section, View } from './types';
import { local, PREF } from '../prefs';

// The raid night a moment belongs to: the server counts pulls before 6 AM
// as the night before (guild-cloud-server/pulldesk.mjs nightOf).
export const NIGHT_CUTOFF_MS = 6 * 60 * 60 * 1000;
export const nightOf = (ms: number) => {
  const d = new Date(ms - NIGHT_CUTOFF_MS);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export const todayKey = () => nightOf(Date.now());

export const lines = (count: number) =>
  `${count} ${count === 1 ? 'line' : 'lines'}`;

// "+3.2s" / "-6s": how far a cast was from its assigned time.
export const signed = (seconds: number) => {
  const rounded = Math.round(seconds * 10) / 10;
  if (Math.abs(rounded) >= 60) {
    return `${rounded < 0 ? '-' : '+'}${formatDuration(Math.abs(rounded))}`;
  }
  return `${rounded > 0 ? '+' : rounded < 0 ? '-' : '±'}${Math.abs(rounded)}s`;
};

// Environment damage has "nil" as its source in older reports.
export const sourceText = (source?: string) =>
  source && source !== 'nil' ? ` · ${source}` : '';

export const hitsLabel = (count: number) =>
  `${count} ${count === 1 ? 'hit' : 'hits'}`;

export const difficultyOf = (id: number) =>
  DIFFICULTY_NAME[id] ?? `Difficulty ${id}`;

export const loadSection = (): Section => {
  try {
    const saved = local.getString(PREF.pulldeskSection, '');
    if (
      saved === 'deaths' ||
      saved === 'defensives' ||
      saved === 'plan' ||
      saved === 'avoidable' ||
      saved === 'consumables' ||
      saved === 'meters'
    ) {
      return saved;
    }
  } catch {
    // Storage unavailable: start on Deaths.
  }
  return 'deaths';
};

export const loadView = (): View => {
  try {
    const saved = local.getString(PREF.pulldeskView, '');
    if (
      saved === 'pulls' ||
      saved === 'night' ||
      saved === 'progression' ||
      saved === 'reclears' ||
      saved === 'compare' ||
      saved === 'journal'
    ) {
      return saved;
    }
  } catch {
    // Storage unavailable: start on Pulls.
  }
  return 'pulls';
};

/** A raider's class colour, from the report's roster (spec id by name). */
export const nameColor = (
  roster: { name: string; specId: number }[] | undefined,
  name: string,
) => {
  const spec = roster?.find((player) => player.name === name)?.specId;
  return typeof spec === 'number' ? classColor(spec) : undefined;
};

export const roleOf = (
  roster: { name: string; role: string }[],
  name: string,
) => roster.find((player) => player.name === name)?.role || '';

/** Flags raised on Watch live during a pull, as seconds into it. */
export const pullFlagsOf = <F extends { at: number }>(
  flags: F[],
  startedAt: number | null,
  duration: number,
) => {
  if (!startedAt) return [];
  const start = startedAt;
  return flags
    .filter(
      (f) => f.at >= start - 5000 && f.at <= start + duration * 1000 + 10000,
    )
    .map((f) => ({ ...f, t: Math.max(0, (f.at - start) / 1000) }))
    .sort((a, b) => a.t - b.t);
};
