// [RoomFortyRecorder] My wishlist: "Sim this character", and where that
// character's sims stand. Raiders see it when officers let them.
import React from 'react';
import { X } from 'lucide-react';
import { Button } from '../../components/Button/Button';
import { useScopedIds } from '../../components/SettingsCard/SettingsCard';
import Spinner from '../../components/Spinner/Spinner';
import type { LootContent, SimContent, SimJob } from '../model';
import {
  blockedLine,
  HEALER_NOTE,
  inBrackets,
  isHealer,
  isSimsV2,
  notSimmed,
  pickNote,
  SimPick,
} from './derive';
import ReplaceSimsDialog from './ReplaceSimsDialog';
import SimChoices from './SimChoices';
import { useSimRuns } from './useSimRuns';

type Props = {
  cid: string;
  name: string;
  /** The roster's spec: what gets simmed. */
  spec: number;
  contents: { key: SimContent; label: string }[];
  /** What the page shows: the choice follows it (not Mythic+). */
  viewContent: LootContent;
  officer: boolean;
  enabled: boolean;
  active: boolean;
  /** Loot settings' switch: ask the server again when it changes. */
  raiders: boolean;
  onSent: (what: SimPick) => void;
};

const beforeMine = (ahead: number) => {
  if (ahead === 0) return 'Yours is next';
  return `${ahead} ${ahead === 1 ? 'sim' : 'sims'} before yours`;
};

/** "Heroic: yours is next"; the status alone for Mythic on one target. */
const withPick = (note: string, status: string) =>
  note ? `${note}: ${status[0].toLowerCase()}${status.slice(1)}` : status;

const SimMine = ({
  cid,
  name,
  spec,
  contents,
  viewContent,
  officer,
  enabled,
  active,
  raiders,
  onSent,
}: Props) => {
  const sid = useScopedIds();
  const runs = useSimRuns(enabled, active, { own: !officer, onSent });
  const { queue, reload, reset, setWhat } = runs;

  // So nobody looks at Heroic and sims Mythic by mistake.
  const [followed, setFollowed] = React.useState<LootContent | null>(null);
  if (followed !== viewContent) {
    setFollowed(viewContent);
    if (viewContent !== 'mplus') {
      setWhat((pick) => ({ ...pick, content: viewContent }));
    }
  }

  const switched = React.useRef(raiders);
  React.useEffect(() => {
    if (switched.current === raiders) return;
    switched.current = raiders;
    reload();
  }, [raiders, reload]);

  // Another character: what was said is about the last one.
  const [shownFor, setShownFor] = React.useState(cid);
  if (shownFor !== cid) {
    setShownFor(cid);
    reset();
  }

  if (!queue || !isSimsV2(queue) || !contents.length) return null;

  const what: SimPick = contents.some((c) => c.key === runs.what.content)
    ? runs.what
    : { ...runs.what, content: contents[0].key };
  const healer = isHealer(spec);
  const { running, left } = queue;
  const jobs: (SimJob & { status: string; waits: boolean })[] = [
    ...(running?.cid === cid
      ? [
          {
            ...running,
            status: running.stage
              ? `Simming, ${running.stage} of ${running.stages}`
              : 'Simming',
            waits: false,
          },
        ]
      : []),
    ...queue.queue.flatMap((job, i) =>
      job.cid === cid
        ? [
            {
              ...job,
              status: beforeMine(job.ahead ?? i + (running ? 1 : 0)),
              waits: true,
            },
          ]
        : [],
    ),
  ];
  const blocked = jobs.some((j) => j.waits) ? blockedLine(queue.blocked) : null;
  const reasons = notSimmed(
    [
      ...queue.failed
        .filter((f) => f.cid === cid)
        .map((f) => ({ ...f, note: pickNote(f) })),
      ...(runs.left?.kept.includes(cid)
        ? [{ cid, message: 'Kept the pasted sim.' }]
        : []),
      ...(runs.left?.skipped.filter((s) => s.cid === cid) ?? []),
    ],
    () => name,
  );

  let limit: string | null = null;
  if (left && left.today <= 0) {
    limit = 'That was your 6th sim today. Try again tomorrow.';
  } else if (left && left.waiting <= 0) {
    limit = 'You have 3 sims waiting. Wait for one to finish.';
  }

  return (
    <section
      aria-label="Our sim of this character"
      className="surface-panel flex flex-col gap-2 px-4 py-3 text-xs"
    >
      {healer ? (
        <p className="m-0 text-foreground">{HEALER_NOTE}</p>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <Button
            size="sm"
            disabled={runs.busy || limit !== null}
            aria-describedby={limit ? sid('limit') : undefined}
            onClick={() => runs.sim([cid], [{ cid, spec }], what)}
          >
            Sim this character
          </Button>
          <SimChoices contents={contents} what={what} onChange={runs.setWhat} />
          {limit && (
            <span id={sid('limit')} className="text-foreground">
              {limit}
            </span>
          )}
          {!limit && left && left.today <= 2 && (
            <span className="num text-foreground">{`${left.today} more today`}</span>
          )}
        </div>
      )}
      <div role="status" className="flex flex-col gap-1 empty:hidden">
        {jobs.map((job) => (
          <div key={job.id} className="flex flex-wrap items-center gap-2">
            {!job.waits && <Spinner size={14} decorative />}
            <span className="num text-foreground-lighter">
              {withPick(pickNote(job), job.status)}
            </span>
            {job.waits && blocked && (
              <span className="text-warning">{blocked}</span>
            )}
            {(officer || job.mine === true) && (
              <Button
                variant="ghost"
                size="xs"
                aria-label={`Cancel the sim for ${name}${inBrackets(pickNote(job))}`}
                disabled={runs.busy}
                onClick={() => runs.cancel(job.id)}
              >
                Cancel
              </Button>
            )}
          </div>
        ))}
        {reasons.map((r) => (
          <div key={r.message} className="flex items-center gap-1.5">
            <span className="text-foreground">{r.message}</span>
            <button
              type="button"
              aria-label={`Dismiss ${name}`}
              title="Dismiss"
              disabled={runs.busy}
              onClick={() => runs.dismiss([cid])}
              className="rounded p-0.5 hover:bg-panel-raised hover:text-foreground-lighter disabled:opacity-50"
            >
              <X size={13} />
            </button>
          </div>
        ))}
      </div>
      {runs.error && (
        <p role="alert" className="m-0 text-error-text">
          {runs.error}
        </p>
      )}
      <ReplaceSimsDialog runs={runs} nameOf={() => name} />
    </section>
  );
};

export default SimMine;
