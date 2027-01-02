// [RoomFortyRecorder] The question before our sim replaces pasted ones.
import React from 'react';
import { Button } from '../../components/Button/Button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/Dialog/Dialog';
import { formatSimAge } from '../mine/derive';
import { SIM_TARGET_CHOICES, simSourceLabel } from './derive';
import type { SimRuns } from './useSimRuns';

type Props = { runs: SimRuns; nameOf: (cid: string) => string };

const ReplaceSimsDialog = ({ runs, nameOf }: Props) => {
  const { ask } = runs;
  // "Replace pasted Heroic sims (5 targets)?"; plain for Mythic on one target.
  const heroic = ask?.what.content === 'raid-heroic' ? 'Heroic ' : '';
  const targets = SIM_TARGET_CHOICES.find(
    (t) => t.key !== 'st' && t.key === ask?.what.targets,
  );
  const title = `Replace pasted ${heroic}sims${targets ? ` (${targets.label})` : ''}?`;
  return (
    <Dialog open={ask !== null} onOpenChange={(o) => !o && runs.closeAsk()}>
      {ask && (
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display text-lg text-foreground-lighter">
              {title}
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
  );
};

export default ReplaceSimsDialog;
