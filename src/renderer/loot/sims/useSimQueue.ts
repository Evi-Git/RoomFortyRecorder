// [RoomFortyRecorder] Our own sims' queue, live (officers, and raiders for
// their own characters).
import React from 'react';
import { subscribeLive } from '../../liveEvents';
import { getSimQueue } from '../api';
import type { SimQueueAnswer } from '../model';
import { isSimsV2 } from './derive';

// Raid time ending isn't announced: ask again while something waits.
const POLL_MS = 30000;

const onVisibility = (changed: () => void) => {
  document.addEventListener('visibilitychange', changed);
  return () => document.removeEventListener('visibilitychange', changed);
};
const isVisible = () => document.visibilityState !== 'hidden';

/**
 * null until the server answered. A server older than our sims (404) counts
 * as switched off; any other failure keeps the last answer. `unreachable`:
 * there is none yet because asking failed. A hidden tab doesn't poll; it asks
 * again when shown. `own`: a raider, who gets an answer only from a server
 * that lets them sim, and otherwise never polls.
 */
export const useSimQueue = (enabled: boolean, active: boolean, own = false) => {
  const [answer, setAnswer] = React.useState<SimQueueAnswer | null>(null);
  const [failed, setFailed] = React.useState(false);
  const asked = React.useRef(0);
  const reload = React.useCallback(() => {
    asked.current += 1;
    const mine = asked.current;
    getSimQueue()
      .then((r) => {
        if (mine !== asked.current) return;
        // Servers before v2 refuse a raider.
        const refused = own && !r.ok && r.status === 403;
        setFailed(!r.ok && r.status !== 404 && !refused);
        if (r.ok) setAnswer(r.data);
        else if (r.status === 404) setAnswer({ available: false, old: true });
        else if (refused) setAnswer({ available: false });
      })
      .catch(() => {});
  }, [own]);

  const visible = React.useSyncExternalStore(onVisibility, isVisible);
  const shown = enabled && active && visible;
  React.useEffect(() => {
    if (shown) reload();
  }, [shown, reload]);

  React.useEffect(() => {
    if (!enabled) return undefined;
    return subscribeLive(({ event }) => {
      if (event === 'lootSimQueue' || event === 'resync') reload();
    });
  }, [enabled, reload]);

  const usable = !own || (answer?.available === true && isSimsV2(answer));
  const waiting =
    shown &&
    (answer
      ? usable && answer.available && answer.queue.length > 0
      : !own && failed);
  React.useEffect(() => {
    if (!waiting) return undefined;
    const id = window.setInterval(reload, POLL_MS);
    return () => window.clearInterval(id);
  }, [waiting, reload]);

  return {
    answer: enabled && usable ? answer : null,
    unreachable: enabled && !answer && failed,
    reload,
  };
};
