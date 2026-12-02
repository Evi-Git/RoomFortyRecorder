// [RoomFortyRecorder] Roster page, Setups: the AutoComp dialog (wave 3). Shows
// the suggestion as a grid (changed seats ringed), a fit score per boss and
// the warnings. Apply writes it as one change (one undo step); Close changes
// nothing.
import React from 'react';
import { Button } from '../../components/Button/Button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '../../components/Dialog/Dialog';
import { cn } from '../../components/utils';
import { classColorOf, tint } from '../../plans/grid/rowLook';
import { isPlainObject, local, PREF } from '../../prefs';
import {
  type CollabOp,
  RAID_SIZE,
  ROLE_LABEL,
  ROLES,
  type RosterData,
  type SetupData,
} from '../model';
import {
  applyOps,
  autoComp,
  changedSeats,
  DEFAULT_AUTO,
  type AutoOptions,
} from './autocomp';
import { activePlayerIds, defaultCharId } from './setupModel';

type Saved = Pick<AutoOptions, 'tanks' | 'healers' | 'keepCurrent'>;

const isSaved = (v: unknown): v is Saved =>
  isPlainObject(v) &&
  typeof v.tanks === 'number' &&
  typeof v.healers === 'number' &&
  typeof v.keepCurrent === 'boolean';

const clamp = (n: number, max: number) =>
  Math.max(0, Math.min(max, Math.round(Number.isFinite(n) ? n : 0)));

const scoreTone = (score: number) =>
  score >= 90
    ? 'text-success'
    : score >= 70
      ? 'text-warning'
      : 'text-error-text';

const field =
  'h-8 w-16 rounded-md border border-panel-line bg-panel-raised px-2 text-sm text-foreground-lighter focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand';

const AutoCompDialog = ({
  team,
  setup,
  difficultyId,
  onApply,
  onClose,
}: {
  team: RosterData;
  setup: SetupData;
  difficultyId: number;
  onApply: (ops: CollabOp[]) => void;
  onClose: () => void;
}) => {
  const [saved, setSaved] = React.useState<Saved>(() =>
    local.getJson(
      PREF.rosterAutoComp,
      {
        tanks: DEFAULT_AUTO.tanks,
        healers: DEFAULT_AUTO.healers,
        keepCurrent: DEFAULT_AUTO.keepCurrent,
      },
      isSaved,
    ),
  );
  const [round, setRound] = React.useState(0);
  const change = (next: Saved) => {
    setSaved(next);
    local.setJson(PREF.rosterAutoComp, next);
  };
  const size = RAID_SIZE[difficultyId] ?? 20;
  const options: AutoOptions = {
    raidSize: size,
    ...saved,
    seed: 1 + round * 7919,
  };
  const result = autoComp(team, setup, options);
  const changed = changedSeats(team, setup, result);
  const ops = applyOps(setup, result);
  const pids = activePlayerIds(team);
  const groups = ROLES.map((role) => ({
    role,
    pids: pids.filter((pid) => team.players[pid]?.role === role),
  })).filter((g) => g.pids.length);
  const changes = Object.values(changed).reduce((n, s) => n + s.size, 0);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[90vh] max-w-5xl flex-col gap-3 overflow-hidden">
        <div>
          <DialogTitle>AutoComp</DialogTitle>
          <DialogDescription>
            A suggested roster for every boss that counts. Nothing changes until
            you apply it.
          </DialogDescription>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <label className="flex items-center gap-2">
            Tanks
            <input
              type="number"
              aria-label="Tanks per boss"
              className={field}
              min={0}
              max={6}
              value={saved.tanks}
              onChange={(e) =>
                change({ ...saved, tanks: clamp(Number(e.target.value), 6) })
              }
            />
          </label>
          <label className="flex items-center gap-2">
            Healers
            <input
              type="number"
              aria-label="Healers per boss"
              className={field}
              min={0}
              max={10}
              value={saved.healers}
              onChange={(e) =>
                change({ ...saved, healers: clamp(Number(e.target.value), 10) })
              }
            />
          </label>
          <span className="text-foreground">
            {size - saved.tanks - saved.healers} damage · {size} in the raid
          </span>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              className="accent-brand"
              checked={saved.keepCurrent}
              onChange={(e) =>
                change({ ...saved, keepCurrent: e.target.checked })
              }
            />
            Keep current seats
          </label>
        </div>
        <div className="min-h-0 flex-1 overflow-auto rounded-lg border border-panel-line">
          <table
            className="w-full border-separate border-spacing-0 text-xs"
            aria-label="Suggested setup"
          >
            <thead>
              <tr>
                <th className="sticky left-0 bg-panel-deep px-3 py-1.5 text-left font-normal text-foreground">
                  Player
                </th>
                {result.bosses.map((enc) => (
                  <th
                    key={enc}
                    className="min-w-[88px] bg-panel-deep px-2 py-1.5 text-left font-normal"
                  >
                    <span
                      className="block truncate font-display text-sm font-bold text-foreground-lighter"
                      title={setup.bosses[enc].name}
                    >
                      {setup.bosses[enc].name}
                    </span>
                    <span
                      className={cn(
                        'font-semibold tabular-nums',
                        scoreTone(result.scores[enc]),
                      )}
                      data-testid={`auto-score-${enc}`}
                    >
                      Fit {result.scores[enc]}
                    </span>
                    <span className="ml-1 text-foreground tabular-nums">
                      {result.counts[enc].seated}/{size}
                    </span>
                  </th>
                ))}
                <th className="bg-panel-deep px-2 py-1.5 text-right font-normal text-foreground">
                  Sits out
                </th>
              </tr>
            </thead>
            <tbody>
              {groups.map((g) => (
                <React.Fragment key={g.role}>
                  <tr>
                    <th
                      colSpan={result.bosses.length + 2}
                      className="bg-panel px-3 py-1 text-left font-medium text-foreground"
                    >
                      {ROLE_LABEL[g.role]}
                    </th>
                  </tr>
                  {g.pids.map((pid) => {
                    const lead = team.chars[defaultCharId(team, pid) ?? ''];
                    const color = classColorOf(lead?.class ?? '');
                    return (
                      <tr key={pid}>
                        <th
                          scope="row"
                          className="sticky left-0 bg-panel px-3 py-0.5 text-left font-semibold"
                          style={{ color }}
                        >
                          {team.players[pid].name}
                        </th>
                        {result.bosses.map((enc) => {
                          const seat = result.seats[enc][pid];
                          const alt =
                            seat.in && seat.char && team.chars[seat.char];
                          const isChanged = changed[enc].has(pid);
                          return (
                            <td key={enc} className="px-1 py-0.5">
                              <span
                                data-changed={isChanged ? 'true' : 'false'}
                                aria-label={`${team.players[pid].name} on ${setup.bosses[enc].name}: ${seat.in ? 'in' : 'out'}${isChanged ? ' (changed)' : ''}`}
                                role="img"
                                className={cn(
                                  'flex h-6 items-center justify-center rounded text-[11px] font-semibold',
                                  seat.in
                                    ? ''
                                    : 'border border-dashed border-panel-line',
                                  isChanged && 'ring-2 ring-brand',
                                )}
                                style={
                                  seat.in
                                    ? {
                                        background: tint(
                                          classColorOf(
                                            (alt ? alt.class : lead?.class) ??
                                              '',
                                          ),
                                          30,
                                        ),
                                        color: classColorOf(
                                          (alt ? alt.class : lead?.class) ?? '',
                                        ),
                                      }
                                    : undefined
                                }
                              >
                                {alt ? alt.name.slice(0, 2) : ''}
                              </span>
                            </td>
                          );
                        })}
                        <td className="px-2 text-right tabular-nums text-foreground">
                          {result.benched[pid]}
                        </td>
                      </tr>
                    );
                  })}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
        {result.warnings.length > 0 && (
          <ul
            className="m-0 max-h-24 list-none overflow-y-auto p-0 text-xs text-warning"
            aria-label="Warnings"
          >
            {result.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        )}
        <div className="flex items-center gap-3">
          <Button
            size="sm"
            disabled={ops.length === 0}
            onClick={() => {
              onApply(ops);
              onClose();
            }}
          >
            Apply to setup
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setRound((n) => n + 1)}
          >
            Regenerate
          </Button>
          <Button size="sm" variant="ghost" onClick={onClose}>
            Close
          </Button>
          <span className="text-xs text-foreground">
            {changes === 0
              ? 'Matches the setup already.'
              : `${changes} seat${changes === 1 ? '' : 's'} would change.`}
          </span>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default AutoCompDialog;
