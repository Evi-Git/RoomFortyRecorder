/**
 * [RoomFortyRecorder] Which bosses the palette offers and where each one
 * opens, from the season list, the raid nights and the recent pulls the
 * Dashboard and Top logs already fetch. Pure, tested in palette-items.test.ts.
 */
import { difficultyName } from '../logs/nightCalendar';
import type { CalendarNight } from '../logs/nightCalendar';
import type { SeasonBoss } from '../logs/bossStripModel';
import { zoneBosses } from '../logs/bossStripModel';
import { isReset } from '../resets';

export type PalettePull = {
  id: string;
  encounterId: number;
  night: string;
  difficultyId?: number;
  startedAt?: number | null;
  createdAt?: number;
  duration?: number | null;
  reset?: boolean;
};

export type BossEntry = {
  encounterId: number;
  name: string;
  /** Newest raid night with a real pull on the boss. */
  night?: string;
  /** That night's newest pull on it, when the recent-pulls list has it. */
  pullId?: string;
  /** Top logs difficulty: Mythic, unless only Heroic was pulled. */
  difficultyId: 15 | 16;
};

const when = (p: PalettePull) => p.startedAt ?? p.createdAt ?? 0;

export const buildBosses = (
  season: SeasonBoss[],
  nights: CalendarNight[],
  pulls: PalettePull[],
): BossEntry[] => {
  let list = zoneBosses(season);
  if (!list.length) {
    // An older server has no season list: use the bosses seen on the nights.
    const seen = new Map<number, string>();
    nights.forEach((n) =>
      n.bosses.forEach((b) => seen.set(b.encounterId, b.encounterName)),
    );
    list = [...seen].map(([encounterId, name]) => ({ encounterId, name }));
  }
  const newestFirst = [...nights].sort((a, b) =>
    b.night.localeCompare(a.night),
  );
  return list.map((boss) => {
    const seen = newestFirst
      .map((n) => ({
        night: n.night,
        rows: n.bosses.filter(
          (b) => b.encounterId === boss.encounterId && b.pulls > 0,
        ),
      }))
      .filter((n) => n.rows.length);
    const modes = new Set(
      seen.flatMap((n) => n.rows.map((r) => difficultyName(r.difficultyId))),
    );
    const heroicOnly = modes.has('Heroic') && !modes.has('Mythic');
    const night = seen[0]?.night;
    const wanted = heroicOnly ? 'Heroic' : 'Mythic';
    const onNight = pulls
      .filter(
        (p) =>
          p.encounterId === boss.encounterId &&
          p.night === night &&
          !isReset(p),
      )
      .sort((a, b) => when(b) - when(a));
    // The newest pull at the difficulty Top logs opens at (else any).
    const last =
      onNight.find(
        (p) =>
          p.difficultyId !== undefined &&
          difficultyName(p.difficultyId) === wanted,
      ) ?? onNight[0];
    return {
      encounterId: boss.encounterId,
      name: boss.name,
      night,
      pullId: last?.id,
      difficultyId: heroicOnly ? 15 : 16,
    };
  });
};
