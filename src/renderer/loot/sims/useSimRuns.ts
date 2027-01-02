// [RoomFortyRecorder] Starting and cancelling our own sims, from the Team tab
// and My wishlist.
import React from 'react';
import {
  Answer,
  cancelSim,
  clearSimQueue,
  getSimQueue,
  getSims,
  startSims,
} from '../api';
import type { SimRecord, SimStartAnswer } from '../model';
import { isSimsV2, MYTHIC_ST, pastedSims, SimPick, SimQueue } from './derive';
import { useSimQueue } from './useSimQueue';

export type SimAsk = {
  /** 'raid', or one character. */
  cids: string[] | 'raid';
  /** Who that is, as asked. */
  chars: { cid: string; spec: number }[];
  pasted: SimRecord[];
  /** When it was asked, for the sims' ages. */
  at: number;
  what: SimPick;
};

type Options = {
  /** A raider, for their own characters. */
  own?: boolean;
  /** The server queued what was asked for. */
  onSent?: (what: SimPick) => void;
};

export const useSimRuns = (
  enabled: boolean,
  active: boolean,
  { own = false, onSent }: Options = {},
) => {
  const { answer, unreachable, reload } = useSimQueue(enabled, active, own);
  const queue: SimQueue | null = answer?.available ? answer : null;
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [left, setLeft] = React.useState<SimStartAnswer | null>(null);
  const [ask, setAsk] = React.useState<SimAsk | null>(null);
  const [picked, setPicked] = React.useState<SimPick>(MYTHIC_ST);
  // An older server has no choices.
  const what = isSimsV2(answer) ? picked : MYTHIC_ST;

  /** One start per part; what they leave out is listed together. */
  const send = async (
    parts: { cids: string[] | 'raid'; replace: boolean }[],
    asked: SimPick,
  ) => {
    setAsk(null);
    setBusy(true);
    setError(null);
    const out: SimStartAnswer = { queued: [], kept: [], skipped: [] };
    let failed = false;
    for (const { cids, replace } of parts) {
      const r = await startSims(cids, replace, asked.content, asked.targets);
      if (!r.ok) {
        setError(r.error);
        failed = true;
        break;
      }
      out.queued.push(...r.data.queued);
      out.kept.push(...r.data.kept);
      out.skipped.push(...r.data.skipped);
    }
    setLeft(out);
    setBusy(false);
    if (!failed && !out.kept.length && !out.skipped.length) onSent?.(asked);
    reload();
  };

  const keep = (asked: SimAsk) =>
    send([{ cids: asked.cids, replace: false }], asked.what);

  /**
   * Only what the question listed, as it listed it, is replaced: a sim pasted
   * since then stays.
   */
  const replace = async (asked: SimAsk) => {
    setAsk(null);
    setBusy(true);
    const r = await getSims();
    if (!r.ok) {
      setBusy(false);
      setError(r.error);
      return;
    }
    const now = pastedSims(r.data.sims ?? {}, asked.chars, asked.what);
    const listed = asked.pasted
      .filter((s) =>
        now.some(
          (n) =>
            n.cid === s.cid && n.key === s.key && n.importedAt === s.importedAt,
        ),
      )
      .map((s) => s.cid);
    const rest = asked.chars
      .map((c) => c.cid)
      .filter((cid) => !listed.includes(cid));
    await send(
      [
        { cids: listed, replace: true },
        { cids: rest, replace: false },
      ].filter((part) => part.cids.length),
      asked.what,
    );
  };

  /** Ask first when a pasted sim would be replaced. */
  const sim = async (
    cids: SimAsk['cids'],
    chars: { cid: string; spec: number }[],
    asked: SimPick = what,
  ) => {
    setBusy(true);
    const r = await getSims();
    setBusy(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    const pasted = pastedSims(r.data.sims ?? {}, chars, asked);
    if (pasted.length)
      setAsk({ cids, chars, pasted, at: Date.now(), what: asked });
    else await send([{ cids, replace: false }], asked);
  };

  /** Delete in order, then ask again. */
  const remove = async (calls: (() => Promise<Answer<unknown>>)[]) => {
    setBusy(true);
    setError(null);
    for (const call of calls) {
      const r = await call();
      if (!r.ok) setError(r.error);
    }
    setBusy(false);
    reload();
  };

  const cancel = (job: string) =>
    remove([
      async () => {
        const r = await cancelSim(job);
        // The server leaves a sim that an officer asked for.
        if (own && r.ok && r.data.deleted === false) {
          return {
            ok: false as const,
            error:
              "That sim wasn't cancelled. You can only cancel sims you asked for.",
          };
        }
        return r;
      },
    ]);

  // The waiting ones first, so none starts when the running one stops. Ask
  // again for what runs: it may have changed since it was shown.
  const cancelAll = () =>
    remove([
      clearSimQueue,
      async () => {
        const now = await getSimQueue();
        if (!now.ok || !now.data.available || !now.data.running) return now;
        return cancelSim(now.data.running.id);
      },
    ]);

  /** Take people off the "Not simmed" list. */
  const dismiss = (cids: string[]) => {
    const gone = new Set(cids);
    setLeft(
      (l) =>
        l && {
          ...l,
          kept: l.kept.filter((cid) => !gone.has(cid)),
          skipped: l.skipped.filter((s) => !gone.has(s.cid)),
        },
    );
    return remove(
      (queue?.failed ?? [])
        .filter((f) => gone.has(f.cid))
        .map((f) => () => cancelSim(f.id)),
    );
  };

  /** Forget what was said about the last ask. */
  const reset = React.useCallback(() => {
    setError(null);
    setLeft(null);
    setAsk(null);
  }, []);

  return {
    queue,
    what,
    setWhat: setPicked,
    reload,
    reset,
    unreachable,
    busy,
    error,
    left,
    ask,
    sim,
    keep,
    replace,
    cancel,
    cancelAll,
    dismiss,
    closeAsk: () => setAsk(null),
  };
};

export type SimRuns = ReturnType<typeof useSimRuns>;
