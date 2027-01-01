// [RoomFortyRecorder] The debuffs our pulls saw on one boss, for each
// difficulty: "Add" lists them, and a picture is compared with them.
import React from 'react';
import { getDebuffs } from '../api';
import type { SeenDebuffs } from './mixUps';

export type Found =
  | { status: 'loading' }
  | { status: 'old' }
  | { status: 'failed'; error: string }
  | { status: 'ready'; seen: SeenDebuffs };

const LOADING: Found = { status: 'loading' };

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
        setAnswer({ key, found });
      },
    );
    return () => {
      live = false;
    };
  }, [encounterId, difficulties, key, attempt]);
  return {
    // The last boss's list never shows under this one.
    found: answer?.key === key ? answer.found : LOADING,
    retry: () => {
      setAnswer(null);
      setAttempt((n) => n + 1);
    },
  };
};
