// [RoomFortyRecorder] Team tab, officers: "Sim the raid", what runs and waits,
// and who was left out and why.
import React from 'react';
import { X } from 'lucide-react';
import { Button } from '../../components/Button/Button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/Dialog/Dialog';
import Spinner from '../../components/Spinner/Spinner';
import type { RosterData } from '../../roster/model';
import { formatSimAge } from '../mine/derive';
import {
  blockedLine,
  notSimmed,
  queueLine,
  raidMains,
  simSourceLabel,
  UNREACHABLE_NOTE,
} from './derive';
import type { SimRuns } from './useSimRuns';

type Props = { runs: SimRuns; team: RosterData };

const SimPanel = ({ runs, team }: Props) => {
  const { queue, busy, error, left, ask } = runs;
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
      ...queue.failed,
      ...(left?.kept ?? []).map((cid) => ({
        cid,
        message: 'Kept the pasted sim.',
      })),
      ...(left?.skipped ?? []),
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
              onClick={() => runs.dismiss(skipped.flatMap((s) => s.cids))}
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
                  aria-label={`Dismiss ${s.names}`}
                  title="Dismiss"
                  disabled={busy}
                  onClick={() => runs.dismiss(s.cids)}
                  className="rounded p-0.5 hover:bg-panel-raised hover:text-foreground-lighter disabled:opacity-50"
                >
                  <X size={13} />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <Dialog open={ask !== null} onOpenChange={(o) => !o && runs.closeAsk()}>
        {ask && (
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle className="font-display text-lg text-foreground-lighter">
                Replace pasted sims?
              </DialogTitle>
              <DialogDescription className="text-sm text-foreground">
                Our sim would take the place of:
              </DialogDescription>
            </DialogHeader>
            <ul className="m-0 max-h-60 list-none overflow-y-auto p-0 text-sm text-foreground-lighter">
              {ask.pasted.map((s) => (
                <li key={s.cid}>
                  {`${nameOf(s.cid)}: ${simSourceLabel(s.source)} sim, ${formatSimAge(s.simmedAt, ask.at)}`}
                </li>
              ))}
            </ul>
            <DialogFooter className="gap-2">
              <Button variant="ghost" size="sm" onClick={runs.closeAsk}>
                Cancel
              </Button>
              {ask.cids === 'raid' && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => runs.keep(ask)}
                >
                  Keep them, sim the rest
                </Button>
              )}
              <Button size="sm" onClick={() => runs.replace(ask)}>
                Replace
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </section>
  );
};

export default SimPanel;
