// [RoomFortyRecorder] Team tab, officers: "Sim the raid", what runs and waits,
// and who was left out and why.
import React from 'react';
import { X } from 'lucide-react';
import { Button } from '../../components/Button/Button';
import Spinner from '../../components/Spinner/Spinner';
import type { RosterData } from '../../roster/model';
import {
  blockedLine,
  inBrackets,
  isSimsV2,
  leftOut,
  notSimmed,
  pickNote,
  queueLine,
  raidMains,
  UNREACHABLE_NOTE,
} from './derive';
import ReplaceSimsDialog from './ReplaceSimsDialog';
import SimChoices, { ContentChoice } from './SimChoices';
import type { SimRuns } from './useSimRuns';

type Props = {
  runs: SimRuns;
  team: RosterData;
  contents: ContentChoice[];
};

const SimPanel = ({ runs, team, contents }: Props) => {
  const { queue, busy, error, left } = runs;
  if (!queue) {
    return runs.unreachable ? (
      <p className="m-0 text-xs text-foreground">{UNREACHABLE_NOTE}</p>
    ) : null;
  }
  const nameOf = (cid: string) => team.chars?.[cid]?.name ?? 'Unknown';
  const line = queueLine(queue, nameOf);
  const waiting = Boolean(queue.running) || queue.queue.length > 0;
  const blocked = waiting ? blockedLine(queue.blocked) : null;
  const skipped = notSimmed(
    [
      ...queue.failed.map((f) => ({ ...f, note: pickNote(f) })),
      ...leftOut(left),
    ],
    nameOf,
  );

  return (
    <section
      aria-label="Our sims"
      className="surface-panel flex flex-col gap-2 px-4 py-3 text-xs"
    >
      <div className="flex flex-wrap items-center gap-3">
        <Button
          size="sm"
          disabled={busy}
          onClick={() => runs.sim('raid', raidMains(team))}
        >
          Sim the raid
        </Button>
        {isSimsV2(queue) && (
          <SimChoices
            contents={contents}
            what={runs.what}
            onChange={runs.setWhat}
          />
        )}
        {queue.running && <Spinner size={14} decorative />}
        <span role="status" className="num text-foreground-lighter">
          {line}
        </span>
        {blocked && <span className="text-warning">{blocked}</span>}
        {waiting && (
          <Button
            variant="ghost"
            size="xs"
            disabled={busy}
            onClick={runs.cancelAll}
          >
            Cancel all
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" className="m-0 text-error-text">
          {error}
        </p>
      )}
      {skipped.length > 0 && (
        <div>
          <div className="flex items-center gap-2">
            <p className="m-0 font-medium text-foreground-lighter">
              Not simmed
            </p>
            <Button
              variant="ghost"
              size="xs"
              aria-label="Clear the Not simmed list"
              disabled={busy}
              onClick={() => runs.dismiss(skipped)}
            >
              Clear
            </Button>
          </div>
          <ul className="m-0 list-none p-0 text-foreground">
            {skipped.map((s) => (
              <li key={s.message} className="flex items-center gap-1.5">
                <span>
                  {s.names}: {s.message}
                </span>
                <button
                  type="button"
                  aria-label={`Dismiss ${s.names}${inBrackets(s.note)}`}
                  title="Dismiss"
                  disabled={busy}
                  onClick={() => runs.dismiss([s])}
                  className="rounded p-0.5 hover:bg-panel-raised hover:text-foreground-lighter disabled:opacity-50"
                >
                  <X size={13} />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <ReplaceSimsDialog runs={runs} nameOf={nameOf} />
    </section>
  );
};

export default SimPanel;
