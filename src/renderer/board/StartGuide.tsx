// [RoomFortyRecorder] Strategy board: a guide with no pages yet. Officers
// start it empty or copy another one.
import React from 'react';
import { Button } from '../components/Button/Button';
import Spinner from '../components/Spinner/Spinner';
import { friendlyError } from '../friendlyError';
import { getDoc } from '../plans/api';
import type { BoardListEntry } from './api';
import type { CollabOp } from '../plans/model';
import {
  BOARD_TYPE,
  BoardData,
  DIFFICULTY_LABEL,
  EMPTY_BOARD,
  sortedPages,
} from './model';
import { addPage, copyGuide, newId, setShown } from './ops';

type Props = {
  guideId: string;
  /** What is left of it, when its last page was deleted. */
  data: BoardData;
  guides: BoardListEntry[];
  nameOf: (encounterId: number) => string;
  send: (ops: CollabOp[]) => void;
  /** Takes back my own deleting of the last page. */
  undo?: () => void;
  onStarted: (pageId: string) => void;
};

const Start = ({
  guideId,
  data,
  guides,
  nameOf,
  send,
  undo,
  onStarted,
}: Props) => {
  const sources = guides
    .filter((g) => g.id !== guideId && !g.broken && (g.pages ?? 0) > 0)
    .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
  const [picked, setPicked] = React.useState<string | null>(null);
  const source = sources.find((g) => g.id === picked) ?? sources[0];
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  // Gone, or on another guide: a late answer is dropped.
  const alive = React.useRef(true);
  React.useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const empty = () => {
    const id = newId('p');
    send([
      ...(data.shown ? setShown(false) : []),
      ...addPage(EMPTY_BOARD, id, null, { title: '', phase: 'Phase 1' }),
    ]);
    onStarted(id);
  };

  const copy = async () => {
    if (!source) return;
    setBusy(true);
    setError(null);
    const r = await getDoc<BoardData>(BOARD_TYPE, source.id);
    if (!alive.current) return;
    setBusy(false);
    if (!r.ok) {
      setError(friendlyError(r.error));
      return;
    }
    const from = { ...EMPTY_BOARD, ...r.data.data };
    const first = sortedPages(from)[0]?.[0];
    if (!first) {
      setError('That guide has no pages any more.');
      return;
    }
    send(copyGuide(from, data));
    onStarted(first);
  };

  return (
    <div className="mx-auto mt-12 flex max-w-xl flex-col items-center gap-3 rounded-lg border border-panel-line bg-panel p-6 text-center">
      <h2 className="m-0 font-display text-lg font-semibold text-foreground-lighter">
        No guide for this boss yet
      </h2>
      <Button size="sm" disabled={busy} onClick={empty}>
        Start with an empty page
      </Button>
      {source && (
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Guide to copy"
            disabled={busy}
            className="h-9 rounded-md border border-panel-line bg-panel px-2 text-sm text-foreground-lighter"
            value={source.id}
            onChange={(e) => setPicked(e.target.value)}
          >
            {sources.map((g) => (
              <option key={g.id} value={g.id}>
                {nameOf(g.encounterId)} · {DIFFICULTY_LABEL[g.difficultyId]}
              </option>
            ))}
          </select>
          <Button size="sm" variant="outline" disabled={busy} onClick={copy}>
            Copy another guide
          </Button>
          {busy && <Spinner size={14} label="Copying the guide…" />}
        </div>
      )}
      {undo && (
        <Button size="sm" variant="ghost" onClick={undo}>
          Undo my last change
        </Button>
      )}
      {error && (
        <div role="alert" className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-error-text">
            Couldn&apos;t copy the guide: {error}
          </span>
          <Button size="sm" variant="outline" onClick={copy}>
            Try again
          </Button>
        </div>
      )}
      <p className="m-0 text-[13px] text-foreground">
        Raiders don&apos;t see it until you turn on &apos;Raiders can see
        this&apos;.
      </p>
    </div>
  );
};

const StartGuide = (props: Props) => {
  const { guideId } = props;
  return <Start key={guideId} {...props} />;
};

export default StartGuide;
