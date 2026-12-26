// [RoomFortyRecorder] Cooldown plans: a boss and week with no plan yet.
// Officers start it empty or carry forward an earlier week's plan; everyone
// else is pointed at the newest earlier plan.
import React from 'react';
import { Pages } from 'main/types';
import { setPageTarget } from '../nav/targets';
import { Button } from '../components/Button/Button';
import { EmptyState } from '../components/States/States';
import { monthDay, nightDate } from '../clock';
import { friendlyError } from '../friendlyError';
import { getPlanDoc } from './api';
import type { PlanEditor } from './editor';
import {
  type CollabOp,
  type PlanData,
  setTimelinePull,
  splitOps,
} from './model';
import { useBossWeeks } from './useBossWeeks';

const day = (week: string) => monthDay(nightDate(week));

/**
 * Everything of a plan as ops, to write into a new one: the timeline pull
 * (it creates the plan), rows, cooldowns on rows that exist, notes,
 * boss abilities. Ids are per plan, so they carry over as they are.
 */
export const carryForwardOps = (from: PlanData): CollabOp[] => {
  const ops: CollabOp[] = setTimelinePull(from.timeline?.pullId ?? null);
  Object.entries(from.rows).forEach(([id, row]) =>
    ops.push({ op: 'set', path: ['rows', id], value: row }),
  );
  Object.entries(from.cds)
    .filter(([, cd]) => Object.hasOwn(from.rows, cd.row))
    .forEach(([id, cd]) =>
      ops.push({ op: 'set', path: ['cds', id], value: cd }),
    );
  Object.entries(from.notes).forEach(([id, note]) =>
    ops.push({ op: 'set', path: ['notes', id], value: note }),
  );
  Object.entries(from.abilities ?? {}).forEach(([id, ability]) =>
    ops.push({ op: 'set', path: ['abilities', id], value: ability }),
  );
  return ops;
};

const StartPlan = ({ editor }: { editor: PlanEditor }) => {
  const { doc } = editor;
  const [attempt, setAttempt] = React.useState(0);
  const weeks = useBossWeeks(editor.encounterId, editor.difficultyId, attempt);
  const earlier = weeks.plans.filter((p) => p.week < editor.week);
  const [picked, setPicked] = React.useState<string | null>(null);
  const source = earlier.find((p) => p.id === picked) ?? earlier[0] ?? null;
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [total, setTotal] = React.useState(0);
  const busy = loading || (total > 0 && doc.saving);
  const activeDocIdRef = React.useRef(editor.docId);
  const mountedRef = React.useRef(true);
  React.useEffect(() => {
    activeDocIdRef.current = editor.docId;
  }, [editor.docId]);
  React.useEffect(
    () => () => {
      mountedRef.current = false;
    },
    [],
  );

  const carry = async () => {
    if (!source) return;
    const targetDocId = editor.docId;
    setLoading(true);
    setError(null);
    const r = await getPlanDoc(source.id);
    if (!mountedRef.current || activeDocIdRef.current !== targetDocId) return;
    setLoading(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    const ops = carryForwardOps(r.data.data);
    setTotal(ops.length);
    doc.send(splitOps(ops), { undoable: false, docId: targetDocId });
  };

  if (!editor.mayEditAll) {
    return (
      <EmptyState
        action={
          source && (
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                setPageTarget(Pages.Plans, {
                  encounterId: editor.encounterId,
                  difficultyId: editor.difficultyId,
                  week: source.week,
                })
              }
            >
              See {day(source.week)}&apos;s plan
            </Button>
          )
        }
      >
        No plan for {editor.bossName} this week yet. Officers start the plans.
      </EmptyState>
    );
  }

  return (
    <div className="flex flex-col gap-y-3">
      <EmptyState>No plan for {editor.bossName} this week yet.</EmptyState>
      {weeks.status === 'loading' && (
        <p role="status" className="m-0 text-sm text-foreground">
          Looking for earlier plans…
        </p>
      )}
      {weeks.status === 'failed' && (
        <div role="alert" className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-error-text">
            Couldn&apos;t load the earlier plans: {friendlyError(weeks.error)}
          </span>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setAttempt((n) => n + 1)}
          >
            Try again
          </Button>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {source && (
          <>
            <Button size="sm" disabled={busy} onClick={carry}>
              Carry forward from {day(source.week)}
            </Button>
            {earlier.length > 1 && (
              <select
                aria-label="Carry forward from"
                disabled={busy}
                className="h-9 rounded-md border border-panel-line bg-panel px-2 text-sm text-foreground-lighter"
                value={source.id}
                onChange={(e) => setPicked(e.target.value)}
              >
                {earlier.map((p) => (
                  <option key={p.id} value={p.id}>
                    Week of {day(p.week)} · {p.cds}{' '}
                    {p.cds === 1 ? 'cooldown' : 'cooldowns'}
                  </option>
                ))}
              </select>
            )}
          </>
        )}
        <Button
          size="sm"
          // The main button only once we know there is nothing to carry over.
          variant={weeks.status === 'ready' && !source ? 'default' : 'outline'}
          disabled={busy}
          onClick={() => doc.send(setTimelinePull(null), { undoable: false })}
        >
          Start empty
        </Button>
        {busy && (
          <span role="status" className="text-sm text-foreground">
            {loading
              ? 'Loading the earlier plan…'
              : `Copying ${total} changes…`}
          </span>
        )}
      </div>
      {source && (
        <p className="m-0 text-[13px] text-foreground">
          Carrying forward copies the raiders, cooldowns, general assignments
          and boss ability kinds as they were. Nothing changes in last
          week&apos;s plan.
        </p>
      )}
      {error && (
        <p role="alert" className="m-0 text-sm text-error-text">
          {friendlyError(error)}
        </p>
      )}
    </div>
  );
};

export default StartPlan;
