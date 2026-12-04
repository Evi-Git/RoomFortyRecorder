// [RoomFortyRecorder] Roster page, Setups: the AutoComp dialog (wave 3). Shows
// the suggestion as a grid (changed seats ringed), a fit score per boss and
// the warnings. Apply writes it as one change (one undo step); Close changes
// nothing.
import React from 'react';
import { Lock } from 'lucide-react';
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
import { activePlayerIds, defaultCharId, seatOf } from './setupModel';

type Saved = Pick<AutoOptions, 'tanks' | 'healers' | 'keepCurrent' | 'perBoss'>;

const isSaved = (v: unknown): v is Saved =>
  isPlainObject(v) &&
  typeof v.tanks === 'number' &&
  typeof v.healers === 'number' &&
  typeof v.keepCurrent === 'boolean' &&
  (v.perBoss === undefined || isPlainObject(v.perBoss));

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
  team: liveTeam,
  setup: liveSetup,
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
  // The inputs are frozen at open (or at Recompute): another officer's edit
  // doesn't change the suggestion under the person reading it.
  const [frozen, setFrozen] = React.useState({
    team: liveTeam,
    setup: liveSetup,
  });
  const { team, setup } = frozen;
  const stale =
    JSON.stringify(liveTeam) !== JSON.stringify(team) ||
    JSON.stringify(liveSetup) !== JSON.stringify(setup);
  const [saved, setSaved] = React.useState<Saved>(() =>
    local.getJson(
      PREF.rosterAutoComp,
      {
        tanks: DEFAULT_AUTO.tanks,
        healers: DEFAULT_AUTO.healers,
        keepCurrent: DEFAULT_AUTO.keepCurrent,
        perBoss: {},
      },
      isSaved,
    ),
  );
  const [round, setRound] = React.useState(0);
  const setBoss = (
    enc: string,
    field: 'tanks' | 'healers',
    text: string,
    max: number,
  ) => {
    const perBoss = { ...(saved.perBoss ?? {}) };
    const entry = { ...(perBoss[enc] ?? {}) };
    if (text === '') delete entry[field];
    else entry[field] = clamp(Number(text), max);
    if (Object.keys(entry).length) perBoss[enc] = entry;
    else delete perBoss[enc];
    change({ ...saved, perBoss });
  };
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
        {stale && (
          <div
            role="status"
            className="flex items-center gap-3 rounded-md border border-warning-border bg-panel px-3 py-1.5 text-sm text-warning"
          >
            The setup changed since you opened this.
            <Button
              size="xs"
              variant="outline"
              onClick={() => setFrozen({ team: liveTeam, setup: liveSetup })}
            >
              Recompute
            </Button>
          </div>
        )}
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
                    <span className="mt-1 flex items-center gap-1 text-[11px] font-normal text-foreground">
                      T
                      <input
                        type="number"
                        aria-label={`Tanks for ${setup.bosses[enc].name}`}
                        className="h-6 w-10 rounded border border-panel-line bg-panel-raised px-1 text-xs text-foreground-lighter"
                        min={0}
                        max={6}
                        placeholder={String(saved.tanks)}
                        value={saved.perBoss?.[enc]?.tanks ?? ''}
                        onChange={(e) =>
                          setBoss(enc, 'tanks', e.target.value, 6)
                        }
                      />
                      H
                      <input
                        type="number"
                        aria-label={`Healers for ${setup.bosses[enc].name}`}
                        className="h-6 w-10 rounded border border-panel-line bg-panel-raised px-1 text-xs text-foreground-lighter"
                        min={0}
                        max={10}
                        placeholder={String(saved.healers)}
                        value={saved.perBoss?.[enc]?.healers ?? ''}
                        onChange={(e) =>
                          setBoss(enc, 'healers', e.target.value, 10)
                        }
                      />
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
                          const pinned = seatOf(setup, enc, pid).lock;
                          return (
                            <td key={enc} className="px-1 py-0.5">
                              <span
                                data-changed={isChanged ? 'true' : 'false'}
                                aria-label={`${team.players[pid].name} on ${setup.bosses[enc].name}: ${seat.in ? 'in' : 'out'}${pinned ? `, pinned ${pinned}` : ''}${isChanged ? ' (changed)' : ''}`}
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
                                {pinned && (
                                  <Lock size={11} aria-hidden="true" />
                                )}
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
            className="m-0 max-h-28 list-none overflow-y-auto p-0 text-xs text-warning"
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
            disabled={ops.length === 0 || stale}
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
