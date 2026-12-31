// [RoomFortyRecorder] Starting and cancelling our own sims from the Team tab.
import React from 'react';
import { cancelSim, getSims, startSims } from '../api';
import type { SimRecord, SimStartAnswer } from '../model';
import { pastedSims, SimQueue } from './derive';
import { useSimQueue } from './useSimQueue';

export type SimAsk = {
  /** 'raid', or one character. */
  cids: string[] | 'raid';
  pasted: SimRecord[];
  /** When it was asked, for the sims' ages. */
  at: number;
};

export const useSimRuns = (enabled: boolean) => {
  const { answer, reload } = useSimQueue(enabled);
  const queue: SimQueue | null = answer?.available ? answer : null;
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [left, setLeft] = React.useState<SimStartAnswer | null>(null);
  const [ask, setAsk] = React.useState<SimAsk | null>(null);

  const send = async (cids: SimAsk['cids'], replace: boolean) => {
    setAsk(null);
    setBusy(true);
    const r = await startSims(cids, replace);
    setBusy(false);
    setError(r.ok ? null : r.error);
    if (r.ok) setLeft(r.data);
    reload();
  };

  /** Ask first when a pasted sim would be replaced. */
  const sim = async (
    cids: SimAsk['cids'],
    chars: { cid: string; spec: number }[],
  ) => {
    setBusy(true);
    const r = await getSims();
    setBusy(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    const pasted = pastedSims(r.data.sims ?? {}, chars);
    if (pasted.length) setAsk({ cids, pasted, at: Date.now() });
    else await send(cids, false);
  };

  const cancel = async (jobs: string[]) => {
    setBusy(true);
    setError(null);
    // One at a time, so a waiting job doesn't start in between.
    for (const job of jobs) {
      const r = await cancelSim(job);
      if (!r.ok) setError(r.error);
    }
    setBusy(false);
    reload();
  };

  return {
    queue,
    busy,
    error,
    left,
    ask,
    sim,
    send,
    cancel,
    closeAsk: () => setAsk(null),
  };
};

export type SimRuns = ReturnType<typeof useSimRuns>;
