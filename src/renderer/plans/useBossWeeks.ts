// [RoomFortyRecorder] Cooldown plans: the raid weeks that have a plan for one
// boss and difficulty (GET /plans?encounterId&difficultyId), newest first.
import React from 'react';
import { listPlans } from './api';
import type { PlanListEntry } from './model';

export type BossWeeks =
  | { status: 'loading'; plans: PlanListEntry[] }
  | { status: 'ready'; plans: PlanListEntry[] }
  | { status: 'failed'; plans: PlanListEntry[]; error: string };

/**
 * The plans this boss has, refreshed when `refreshKey` changes (e.g. the
 * plan was started). Only plans that were started (version > 0).
 */
export const useBossWeeks = (
  encounterId: number,
  difficultyId: number,
  refreshKey: string | number = '',
): BossWeeks => {
  const key = `${encounterId}-${difficultyId}|${refreshKey}`;
  const [loaded, setLoaded] = React.useState<{
    key: string;
    result: BossWeeks;
  } | null>(null);
  React.useEffect(() => {
    let live = true;
    listPlans(encounterId, difficultyId).then((r) => {
      if (!live) return;
      setLoaded({
        key,
        result: r.ok
          ? {
              status: 'ready',
              plans: r.data.plans
                .filter((p) => p.version > 0)
                .sort((a, b) => b.week.localeCompare(a.week)),
            }
          : { status: 'failed', plans: [], error: r.error },
      });
    });
    return () => {
      live = false;
    };
  }, [key, encounterId, difficultyId]);
  // Another boss's answer is not this boss's.
  return loaded && loaded.key.split('|')[0] === key.split('|')[0]
    ? loaded.result
    : { status: 'loading', plans: [] };
};
