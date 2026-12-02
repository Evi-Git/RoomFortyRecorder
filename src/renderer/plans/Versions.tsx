// [RoomFortyRecorder] Cooldown plans, Versions (wave 2b): who changed what,
// newest first, from the server's last 500 batches of this plan.
import React from 'react';
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from '../components/States/States';
import { dateTime, timeOfDay } from '../clock';
import { planOpsSince } from './api';
import { describeChange } from './describe';
import { usePlanEditor } from './editor';
import type { ServerBatch } from './sync';

/** Ask for this many batches back; a server that kept fewer answers `reset`, so ask for fewer. */
const STEPS = [500, 100, 20];

type Loaded =
  | { docId: string; status: 'ready'; batches: ServerBatch[] }
  | { docId: string; status: 'failed'; error: string };

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

const Versions = () => {
  const editor = usePlanEditor();
  const { doc, docId, plan, timeline } = editor;
  const { version } = doc;
  const [loaded, setLoaded] = React.useState<Loaded | null>(null);
  const [tries, setTries] = React.useState(0);
  const [opened] = React.useState(() => new Date());

  // The history for this plan and the newest version in it: loaded once,
  // then only the batches after it are asked for.
  const seen = React.useRef<{
    docId: string;
    version: number;
    batches: ServerBatch[];
  } | null>(null);

  React.useEffect(() => {
    let live = true;
    const done = (batches: ServerBatch[]) => {
      seen.current = { docId, version, batches };
      setLoaded({ docId, status: 'ready', batches });
    };
    const fail = (error: string) => {
      seen.current = null;
      setLoaded({ docId, status: 'failed', error });
    };
    (async () => {
      const prev = seen.current?.docId === docId ? seen.current : null;
      if (prev) {
        if (prev.version >= version) return;
        const r = await planOpsSince(docId, prev.version);
        if (!live) return;
        if (!r.ok) return fail(r.error);
        if (!('reset' in r.data)) {
          const known = new Set(prev.batches.map((b) => b.version));
          const added = r.data.batches.filter((b) => !known.has(b.version));
          return done(
            [...added, ...prev.batches].sort((a, b) => b.version - a.version),
          );
        }
      }
      // First load, or the server no longer has what follows: the whole history.
      for (const back of STEPS) {
        const r = await planOpsSince(docId, Math.max(0, version - back));
        if (!live) return;
        if (!r.ok) return fail(r.error);
        if (!('reset' in r.data)) {
          return done(
            [...r.data.batches].sort((a, b) => b.version - a.version),
          );
        }
      }
      return done([]);
    })();
    return () => {
      live = false;
    };
  }, [docId, version, tries]);

  const mine = loaded?.docId === docId ? loaded : null;
  if (!mine) return <LoadingState label="Loading changes…" />;
  if (mine.status === 'failed') {
    return (
      <ErrorState
        error={mine.error}
        what="Couldn't load the changes"
        onRetry={() => {
          seen.current = null;
          setTries((n) => n + 1);
        }}
      />
    );
  }

  const abilityName = (spellId: number) =>
    timeline.timeline?.abilities[String(spellId)]?.name;
  const when = (at: number | undefined) => {
    if (!at) return '';
    return sameDay(new Date(at), opened) ? timeOfDay(at) : dateTime(at);
  };

  return (
    <section aria-label="Versions" className="flex max-w-3xl flex-col gap-y-3">
      {mine.batches.length === 0 ? (
        <EmptyState>No changes are kept for this plan yet.</EmptyState>
      ) : (
        <ol
          className="m-0 flex list-none flex-col p-0"
          data-testid="plan-versions"
        >
          {mine.batches.map((b) => (
            <li
              key={b.version}
              className="flex items-baseline gap-x-4 border-b border-panel-line py-2 text-sm last:border-b-0"
            >
              <span className="w-28 shrink-0 text-[13px] tabular-nums text-foreground">
                {when(b.at)}
              </span>
              <span className="min-w-0 text-foreground-lighter">
                {describeChange(b.ops, b.by ?? null, plan, {
                  abilityName,
                  first: b.version === 1,
                })}
              </span>
            </li>
          ))}
        </ol>
      )}
      <p className="m-0 text-[13px] text-foreground">
        Older changes aren&apos;t kept.
      </p>
    </section>
  );
};

export default Versions;
