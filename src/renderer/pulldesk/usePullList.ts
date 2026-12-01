import React from 'react';
import { CalendarNight, daysToCover } from '../logs/nightCalendar';
import { isReset } from '../resets';
import { call, ipc } from './api';
import { REFRESH_MS } from './constants';
import { todayKey } from './format';
import type { PullSummary } from './types';
import { PullTarget, planTarget } from './target';

/**
 * The Pulls tab's list: which raid nights are shown, the pulls on them, and
 * which pull is selected. Refetches every 30 s, when a pull is sent, and when
 * `listTick` is bumped (`loadPulls`).
 */
export const usePullList = (showResets: boolean) => {
  // The list effect reads the switch without re-running when it changes.
  const showResetsRef = React.useRef(showResets);
  React.useEffect(() => {
    showResetsRef.current = showResets;
  }, [showResets]);
  // Where the list opens: the newest pull, skipping resets while they're hidden.
  const firstPull = (list: PullSummary[]) =>
    (showResetsRef.current ? undefined : list.find((p) => !isReset(p))) ??
    list[0];

  const [pulls, setPulls] = React.useState<PullSummary[]>([]);
  const [error, setError] = React.useState('');
  const [loading, setLoading] = React.useState(true);
  // Which raid nights the Pulls tab lists (newest first); null = the newest
  // raid night, following a new one as it starts.
  const [picked, setPicked] = React.useState<string[] | null>(null);
  const [nightList, setNightList] = React.useState<CalendarNight[]>([]);
  const shownNights = React.useMemo(
    () => picked ?? (nightList[0] ? [nightList[0].night] : []),
    [picked, nightList],
  );
  const nightsKey = shownNights.join(',');
  // A pull opened from a summary stays open even if it's older than the list.
  const openedRef = React.useRef<string | null>(null);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);

  // Bumping this refetches the list.
  const [listTick, setListTick] = React.useState(0);
  const loadPulls = () => setListTick((tick) => tick + 1);

  React.useEffect(() => {
    let cancelled = false;

    const wanted = nightsKey ? nightsKey.split(',') : [];
    const days = daysToCover([...wanted].sort()[0], todayKey());
    // The timer and "a pull was sent" can both ask at once: only the newest
    // answer is used, so an older one never overwrites it.
    let asked = 0;
    const fetchList = () => {
      asked += 1;
      const mine = asked;
      // The calendar's nights too, so a new raid night shows up.
      call<{ nights: CalendarNight[] }>({ action: 'nights' }).then((r) => {
        if (!cancelled && mine === asked && r.ok) setNightList(r.data.nights);
      });
      return call<{ pulls: PullSummary[] }>({ action: 'list', days }).then(
        (response) => {
          if (cancelled || mine !== asked) return;
          setLoading(false);
          if (!response.ok) {
            setError(response.error);
            return;
          }
          setError('');
          const list = wanted.length
            ? response.data.pulls.filter((p) => wanted.includes(p.night))
            : response.data.pulls;
          setPulls(list);
          // Picking other nights moves to their newest pull.
          setSelectedId((current) =>
            current &&
            (current === openedRef.current ||
              list.some((p) => p.id === current))
              ? current
              : (firstPull(list)?.id ?? null),
          );
        },
      );
    };

    fetchList();
    const timer = setInterval(fetchList, REFRESH_MS);
    const unsubscribe = ipc.on('pullDeskUpdated', fetchList);
    return () => {
      cancelled = true;
      clearInterval(timer);
      unsubscribe?.();
    };
  }, [nightsKey, listTick]);

  // Open the list at a raid night (and a pull): Ctrl+K and Home use it.
  const showTarget = (target: PullTarget) => {
    const plan = planTarget(
      target,
      shownNights.length === 1 ? shownNights[0] : undefined,
      pulls,
      showResets,
    );
    openedRef.current = plan.opened;
    // The newest night keeps following new raid nights (picked = null).
    setPicked(
      nightList[0] && plan.night === nightList[0].night ? null : [plan.night],
    );
    setSelectedId(plan.selectedId);
  };

  return {
    showTarget,
    pulls,
    error,
    loading,
    setPicked,
    nightList,
    shownNights,
    openedRef,
    selectedId,
    setSelectedId,
    listTick,
    loadPulls,
    firstPull,
  };
};
