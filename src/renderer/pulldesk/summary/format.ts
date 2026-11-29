import type { CSSProperties } from 'react';
import { classColor } from '../../logs/format';
import type { AvoidableRow, Raider } from './types';

// Mythic and flex Mythic (Kith'ix).
export const isMythic = (id: number) => id === 16 || id === 233;

/** A raider's readable class colour; plain text when the class isn't known. */
export const nameStyle = (specId?: number): CSSProperties | undefined =>
  specId ? { color: classColor(specId) } : undefined;

export const specsOf = (raiders: Raider[]) =>
  Object.fromEntries(
    raiders.filter((r) => r.specId).map((r) => [r.name, r.specId as number]),
  );

/** A left-out raider: muted and struck through (never faded with opacity). */
export const OUT_NAME = 'text-foreground line-through';

export const ROLE_ITEMS = [
  { key: 'all', label: 'Everyone' },
  { key: 'tank', label: 'Tanks' },
  { key: 'healer', label: 'Healers' },
  { key: 'dps', label: 'DPS' },
];

export const bossKey = (encounterId: number, difficultyId: number) =>
  `${encounterId}:${difficultyId}`;

/** One ability's totals from the raiders still included. */
export const avoidableTotals = (
  row: AvoidableRow,
  out: Set<string> | undefined,
) => {
  if (!out || out.size === 0) return row;
  const kept = row.raiders.filter((r) => !out.has(r.name));
  const pulls = new Set(kept.flatMap((r) => r.pulls ?? []));
  return {
    ...row,
    hits: kept.reduce((n, r) => n + r.hits, 0),
    damage: kept.reduce((n, r) => n + r.damage, 0),
    deaths: kept.reduce((n, r) => n + r.deaths, 0),
    raidersHit: kept.filter((r) => r.hits > 0).length,
    pulls: pulls.size,
  };
};

export const bestSoFar = (
  values: { percent: number | null; kill: boolean }[],
) =>
  values.reduce<number[]>((acc, p) => {
    const prev = acc.length ? acc[acc.length - 1] : 100;
    acc.push(Math.min(prev, p.kill ? 0 : (p.percent ?? 100)));
    return acc;
  }, []);
