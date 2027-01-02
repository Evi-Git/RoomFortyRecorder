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
import type { SimContent, SimRecord, SimStartAnswer } from '../model';
import {
  isSimsV2,
  KEPT_LINE,
  MYTHIC_ST,
  NotSimmedLine,
  pastedSims,
  pickNote,
  SimLeft,
  SimPick,
  SimQueue,
  withNote,
} from './derive';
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
  /** For the My wishlist block. */
  block?: boolean;
  /** The raid difficulties Loot settings tracks; none: Mythic. */
  contents: { key: SimContent }[];
  /** The server queued what was asked for. */
  onSent?: (what: SimPick) => void;
};

export const useSimRuns = (
  enabled: boolean,
  active: boolean,
  { own = false, block = false, contents, onSent }: Options,
) => {
  const { answer, unreachable, reload } = useSimQueue(enabled, active, {
    own,
    block,
  });
  const queue: SimQueue | null = answer?.available ? answer : null;
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [left, setLeft] = React.useState<SimLeft | null>(null);
  const [ask, setAsk] = React.useState<SimAsk | null>(null);
  const [picked, setPicked] = React.useState<SimPick>(MYTHIC_ST);
  const tracked = contents.some((c) => c.key === picked.content)
    ? picked
    : { ...picked, content: contents[0]?.key ?? MYTHIC_ST.content };
  // An older server has no choices.
  const what = isSimsV2(answer) ? tracked : MYTHIC_ST;
  // Bumped by `reset`: what was asked before it is no longer shown.
  const asks = React.useRef(0);

  /** One start per part; what they leave out is listed together. */
  const send = async (
    parts: { cids: string[] | 'raid'; replace: boolean }[],
    asked: SimPick,
    mine: number,
  ) => {
    if (mine === asks.current) {
      setAsk(null);
      setBusy(true);
      setError(null);
    }
    const out: SimStartAnswer = { queued: [], kept: [], skipped: [] };
    let failure: string | null = null;
    for (const { cids, replace } of parts) {
      const r = await startSims(cids, replace, asked.content, asked.targets);
      if (!r.ok) {
        failure = r.error;
        break;
      }
      out.queued.push(...r.data.queued);
      out.kept.push(...r.data.kept);
      out.skipped.push(...r.data.skipped);
    }
    reload();
    if (mine !== asks.current) return;
    setError(failure);
    setLeft({ ...out, what: asked });
    setBusy(false);
    if (failure === null && !out.kept.length && !out.skipped.length)
      onSent?.(asked);
  };

  const keep = (asked: SimAsk) =>
    send([{ cids: asked.cids, replace: false }], asked.what, asks.current);

  /**
   * Only what the question listed, as it listed it, is replaced: a sim pasted
   * since then stays.
   */
  const replace = async (asked: SimAsk) => {
    const mine = asks.current;
    setAsk(null);
    setBusy(true);
    const r = await getSims();
    if (!r.ok) {
      if (mine !== asks.current) return;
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
      mine,
    );
  };

  /** Ask first when a pasted sim would be replaced. */
  const sim = async (
    cids: SimAsk['cids'],
    chars: { cid: string; spec: number }[],
  ) => {
    const mine = asks.current;
    setBusy(true);
    const r = await getSims();
    // About someone who is no longer shown: no question and no error, but what
    // replaces nothing is still started.
    const gone = mine !== asks.current;
    if (!gone) setBusy(false);
    if (!r.ok) {
      if (!gone) setError(r.error);
      return;
    }
    const pasted = pastedSims(r.data.sims ?? {}, chars, what);
    if (!pasted.length) await send([{ cids, replace: false }], what, mine);
    else if (!gone) setAsk({ cids, chars, pasted, at: Date.now(), what });
  };

  /** Delete in order, then ask again. */
  const remove = async (calls: (() => Promise<Answer<unknown>>)[]) => {
    const mine = asks.current;
    setBusy(true);
    setError(null);
    for (const call of calls) {
      const r = await call();
      if (!r.ok && mine === asks.current) setError(r.error);
    }
    reload();
    if (mine === asks.current) setBusy(false);
  };

  // `deleted: false` mostly means it just finished: asking again shows that.
  const cancel = (job: string) => remove([() => cancelSim(job)]);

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

  /** Take lines off the "Not simmed" list. */
  const dismiss = (lines: NotSimmedLine[]) => {
    setLeft((l) => {
      if (!l) return l;
      const stays = (cid: string, message: string) =>
        !lines.some(
          (line) =>
            line.cids.includes(cid) &&
            line.message === withNote(message, pickNote(l.what)),
        );
      return {
        ...l,
        kept: l.kept.filter((cid) => stays(cid, KEPT_LINE)),
        skipped: l.skipped.filter((x) => stays(x.cid, x.message)),
      };
    });
    return remove(
      lines.flatMap((line) => line.ids).map((id) => () => cancelSim(id)),
    );
  };

  /** Drop what was said and asked: another character or viewer. */
  const reset = React.useCallback(() => {
    asks.current += 1;
    setBusy(false);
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
