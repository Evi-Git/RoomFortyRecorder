/**
 * [RoomFortyRecorder] Loads the palette's boss list once when the palette
 * first opens and keeps it for 5 minutes (it is the same data the Dashboard
 * and Top logs fetch). Failures aren't kept, so the next open tries again.
 */
import { loadSeason } from '../logs/BossStrip';
import type { CalendarNight } from '../logs/nightCalendar';
import { buildBosses, BossEntry, PalettePull } from './bossModel';

const ipc = window.electron.ipcRenderer;

export const BOSS_CACHE_MS = 5 * 60 * 1000;
/** How far back the newest-pull lookup reaches. */
const PULL_DAYS = 30;

type Answer<T> = { ok: true; data: T } | { ok: false };

const ask = <T>(request: Record<string, unknown>) =>
  (ipc.invoke('pullDesk', [request]) as Promise<Answer<T>>).catch(
    () => ({ ok: false }) as Answer<T>,
  );

let cache: { at: number; bosses: BossEntry[] } | null = null;
let flight: Promise<BossEntry[]> | null = null;

export const loadBosses = (): Promise<BossEntry[]> => {
  if (cache && Date.now() - cache.at < BOSS_CACHE_MS)
    return Promise.resolve(cache.bosses);
  flight ??= Promise.all([
    loadSeason(),
    ask<{ nights: CalendarNight[] }>({ action: 'nights' }),
    ask<{ pulls: PalettePull[] }>({ action: 'list', days: PULL_DAYS }),
  ])
    .then(([season, nights, pulls]) => {
      const bosses = buildBosses(
        season,
        nights.ok && Array.isArray(nights.data?.nights)
          ? nights.data.nights
          : [],
        pulls.ok && Array.isArray(pulls.data?.pulls) ? pulls.data.pulls : [],
      );
      // Nothing (server down, or no pulls yet and no season): try again later.
      if (nights.ok || season.length) cache = { at: Date.now(), bosses };
      return bosses;
    })
    .finally(() => {
      flight = null;
    });
  return flight;
};

/** Tests and "the server changed": forget what was loaded. */
export const forgetBosses = () => {
  cache = null;
};
