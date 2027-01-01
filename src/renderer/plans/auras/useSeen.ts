// [RoomFortyRecorder] The debuffs our pulls saw on one boss, for each
// difficulty: "Add" lists them, and a picture is compared with them.
import React from 'react';
import { subscribeLive } from '../../liveEvents';
import { getDebuffs } from '../api';
import type { SeenDebuffs } from './mixUps';

export type Found =
  | { status: 'loading' }
  | { status: 'old' }
  | { status: 'failed'; error: string }
  | { status: 'ready'; seen: SeenDebuffs };

const LOADING: Found = { status: 'loading' };

/** An empty list asks again: the server may still be reading old pulls. */
const EMPTY_RETRY_MS = 30000;

/** `difficulties`: the ones the guild has pulled, comma-separated. */
export const useSeen = (encounterId: number | null, difficulties: string) => {
  const key = `${encounterId}:${difficulties}`;
  const [answer, setAnswer] = React.useState<{
    key: string;
    found: Found;
  } | null>(null);
  const [attempt, setAttempt] = React.useState(0);
  React.useEffect(() => {
    if (encounterId === null) return undefined;
    let live = true;
    const asked = difficulties.split(',').filter(Boolean).map(Number);
    Promise.all(asked.map((d) => getDebuffs(encounterId, d))).then(
      (answers) => {
        if (!live) return;
        const bad = answers.find((a) => !a.ok);
        let found: Found;
        if (bad && !bad.ok)
          found =
            bad.status === 404
              ? { status: 'old' }
              : { status: 'failed', error: bad.error };
        else
          found = {
            status: 'ready',
            seen: new Map(
              answers.map((a, i) => [asked[i], a.ok ? a.data.debuffs : []]),
            ),
          };
        setAnswer((was) =>
          // Asked again by itself: what is shown stays, and the next ask may work.
          found.status === 'failed' && was?.key === key ? was : { key, found },
        );
      },
    );
    return () => {
      live = false;
    };
  }, [encounterId, difficulties, key, attempt]);
  // The last boss's list never shows under this one.
  const found = answer?.key === key ? answer.found : LOADING;
  const again =
    found.status === 'old' ||
    (found.status === 'ready' &&
      [...found.seen.values()].every((list) => !list.length));
  React.useEffect(() => {
    if (!again) return undefined;
    const ask = () => setAttempt((n) => n + 1);
    const id = window.setInterval(ask, EMPTY_RETRY_MS);
    const stop = subscribeLive(({ event }) => {
      if (event === 'resync') ask();
    });
    return () => {
      window.clearInterval(id);
      stop();
    };
  }, [again]);
  return {
    found,
    retry: () => {
      setAnswer(null);
      setAttempt((n) => n + 1);
    },
  };
};
