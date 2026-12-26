// [RoomFortyRecorder] Roster page, Setups: a raid week with no setup yet. An
// officer picks the bosses (the ones the guild has pulled at this difficulty,
// in encounter id order; bosses with a pull in the last 60 days are ticked)
// and starts the week, or copies an earlier week. Everyone else is told.
import React from 'react';
import { Button } from '../../components/Button/Button';
import { EmptyState } from '../../components/States/States';
import { monthDay, nightDate } from '../../clock';
import type { PlanBoss } from '../../plans/api';
import { DIFFICULTY_NAME, RAID_SIZE, SETUP_LIMITS } from '../model';
import type { StartBoss } from './setupModel';

const RECENT_MS = 60 * 86400000;

/** One entry per encounter at this difficulty, by encounter id. */
export const startCandidates = (
  bosses: readonly PlanBoss[],
  difficultyId: number,
): PlanBoss[] =>
  [
    ...new Map(
      bosses
        .filter((b) => b.difficultyId === difficultyId)
        .map((b) => [b.encounterId, b] as const),
    ).values(),
  ].sort((a, b) => a.encounterId - b.encounterId);

const StartSetup = ({
  bosses,
  difficultyId,
  week,
  canEdit,
  onStart,
  onCopyLast,
  copying = false,
}: {
  bosses: PlanBoss[];
  difficultyId: number;
  week: string;
  canEdit: boolean;
  onStart: (picked: StartBoss[]) => void;
  onCopyLast: () => void;
  /** "Start from last week" is looking for an earlier setup. */
  copying?: boolean;
}) => {
  const [now] = React.useState(() => Date.now());
  const list = startCandidates(bosses, difficultyId);
  const recent = list.filter((b) => now - b.lastPullAt < RECENT_MS);
  const [picked, setPicked] = React.useState<ReadonlySet<number> | null>(null);
  // More than a setup holds: the most recently pulled win, so a new season's
  // bosses aren't the ones cut.
  const ticked =
    picked ??
    new Set(
      [...(recent.length ? recent : list)]
        .sort((a, b) => b.lastPullAt - a.lastPullAt)
        .slice(0, SETUP_LIMITS.bosses)
        .map((b) => b.encounterId),
    );
  const difficulty = DIFFICULTY_NAME[difficultyId] ?? String(difficultyId);
  if (!list.length)
    return (
      <EmptyState>
        The guild has no {difficulty} boss pulls yet. A setup lists the bosses
        you have pulled, so record a pull with Send my Logs on first.
      </EmptyState>
    );
  if (!canEdit)
    return (
      <EmptyState>
        No {difficulty} setup for the week of {monthDay(nightDate(week))} yet.
        An officer starts it.
      </EmptyState>
    );
  const toggle = (id: number) => {
    const next = new Set(ticked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setPicked(next);
  };
  const chosen = list.filter((b) => ticked.has(b.encounterId));
  return (
    <section
      className="surface-card flex max-w-xl flex-col gap-3 p-5"
      aria-label="Start this week"
    >
      <h2 className="m-0 font-display text-lg font-bold">
        Start the week of {monthDay(nightDate(week))}
      </h2>
      <p className="m-0 text-sm text-foreground">
        Pick the {difficulty} bosses for this week. Everyone&apos;s main is
        seated on each when the team has {RAID_SIZE[difficultyId] ?? 20} mains
        or fewer; otherwise run AutoComp.
      </p>
      <ul className="m-0 flex list-none flex-col gap-1 p-0">
        {list.map((b) => (
          <li key={b.encounterId}>
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="accent-brand"
                checked={ticked.has(b.encounterId)}
                onChange={() => toggle(b.encounterId)}
              />
              {b.encounterName}
              <span className="text-xs text-foreground">
                {b.pulls} pull{b.pulls === 1 ? '' : 's'}
              </span>
            </label>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          size="sm"
          disabled={!chosen.length || chosen.length > SETUP_LIMITS.bosses}
          onClick={() =>
            onStart(
              chosen.map((b) => ({
                encounterId: b.encounterId,
                name: b.encounterName,
              })),
            )
          }
        >
          Start this week
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={copying}
          onClick={onCopyLast}
        >
          {copying ? 'Looking…' : 'Start from last week'}
        </Button>
        {chosen.length > SETUP_LIMITS.bosses && (
          <span className="text-xs text-warning">
            A setup holds {SETUP_LIMITS.bosses} bosses.
          </span>
        )}
      </div>
    </section>
  );
};

export default StartSetup;
