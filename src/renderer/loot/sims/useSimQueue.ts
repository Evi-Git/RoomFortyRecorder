// [RoomFortyRecorder] Our own sims' queue, live (lootEdit only).
import React from 'react';
import { subscribeLive } from '../../liveEvents';
import { getSimQueue } from '../api';
import type { SimQueueAnswer } from '../model';

// Raid time ending isn't announced: ask again while something waits.
const POLL_MS = 30000;

/**
 * null until the server answered. A server older than our sims (404) counts
 * as switched off; any other failure keeps the last answer.
 */
export const useSimQueue = (enabled: boolean) => {
  const [answer, setAnswer] = React.useState<SimQueueAnswer | null>(null);
  const asked = React.useRef(0);
  const reload = React.useCallback(() => {
    asked.current += 1;
    const mine = asked.current;
    getSimQueue()
      .then((r) => {
        if (mine !== asked.current) return;
        if (r.ok) setAnswer(r.data);
        else if (r.status === 404) setAnswer({ available: false });
      })
      .catch(() => {});
  }, []);

  React.useEffect(() => {
    if (!enabled) return undefined;
    reload();
    return subscribeLive(({ event }) => {
      if (event === 'lootSimQueue' || event === 'resync') reload();
    });
  }, [enabled, reload]);

  const waiting =
    enabled &&
    answer?.available === true &&
    (answer.queue.length > 0 || answer.blocked !== null);
  React.useEffect(() => {
    if (!waiting) return undefined;
    const id = window.setInterval(reload, POLL_MS);
    return () => window.clearInterval(id);
  }, [waiting, reload]);

  return { answer: enabled ? answer : null, reload };
};
