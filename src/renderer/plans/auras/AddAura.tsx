// Spell names and icons come from a module-level cache that fills in after a
// render (see logs/SpellIcon.tsx), so the React Compiler must not memoize here.
'use no memo';

// [RoomFortyRecorder] Add an aura sound: a debuff our pulls saw on this boss,
// or any spell by its ID.
import React from 'react';
import { Plus } from 'lucide-react';
import { Button } from '../../components/Button/Button';
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from '../../components/States/States';
import SpellIcon, { loadSpellTexts } from '../../logs/SpellIcon';
import { subscribeLive } from '../../liveEvents';
import { getDebuffs } from '../api';
import { FIELD } from '../ReminderSettings';
import { Debuff, debuffFacts, mergeDebuffs } from './model';

type Found =
  | { status: 'loading' }
  | { status: 'old' }
  | { status: 'failed'; error: string }
  | { status: 'ready'; debuffs: Debuff[] };

/** The "when" the next rule for a spell gets; null: it has them all. */
type NextOn = (spellId: number) => string | null;

/** What the button says when that isn't "when it lands". */
const ADD_WHEN: Record<string, string> = {
  fade: 'Add: when it ends',
  stack: 'Add: when it gains a stack',
};

const DOUBLE_CLICK_MS = 600;

/** An empty list asks again: the server may still be reading old pulls. */
const EMPTY_RETRY_MS = 30000;

/** Every difficulty's debuffs of one boss, merged. */
const Seen = ({
  encounterId,
  difficulties,
  nextOn,
  full,
  onAdd,
}: {
  encounterId: number;
  /** The ones the guild has pulled, comma-separated. */
  difficulties: string;
  nextOn: NextOn;
  full: boolean;
  onAdd: (spellId: number, name: string) => void;
}) => {
  // Rows that added just now. A row's button turns into the next "when", so
  // the second click of a double click would add that too.
  const justAdded = React.useRef(new Set<number>());
  const addOnce = (spellId: number, name: string) => {
    if (justAdded.current.has(spellId)) return;
    justAdded.current.add(spellId);
    setTimeout(() => justAdded.current.delete(spellId), DOUBLE_CLICK_MS);
    onAdd(spellId, name);
  };
  const [found, setFound] = React.useState<Found>({ status: 'loading' });
  const [attempt, setAttempt] = React.useState(0);
  React.useEffect(() => {
    let live = true;
    const asked = difficulties.split(',').filter(Boolean).map(Number);
    Promise.all(asked.map((d) => getDebuffs(encounterId, d))).then(
      (answers) => {
        if (!live) return;
        const bad = answers.find((a) => !a.ok);
        if (bad && !bad.ok)
          setFound((was) => {
            if (bad.status === 404) return { status: 'old' };
            // Asked again by itself: what is shown stays, and the next ask may work.
            if (was.status !== 'loading') return was;
            return { status: 'failed', error: bad.error };
          });
        else
          setFound({
            status: 'ready',
            debuffs: mergeDebuffs(
              answers.map((a) => (a.ok ? a.data.debuffs : [])),
            ),
          });
      },
    );
    return () => {
      live = false;
    };
  }, [encounterId, difficulties, attempt]);

  const again =
    found.status === 'old' ||
    (found.status === 'ready' && !found.debuffs.length);
  React.useEffect(() => {
    if (!again) return undefined;
    const ask = () => setAttempt((n) => n + 1);
    const id = window.setInterval(ask, EMPTY_RETRY_MS);
    const stop = subscribeLive(({ event }) => {
      if (event === 'resync') ask();
    });
    return () => {
      window.clearInterval(id);
      stop();
    };
  }, [again]);

  if (found.status === 'loading')
    return <LoadingState label="Loading debuffs…" />;
  if (found.status === 'old')
    return (
      <EmptyState>
        The guild server needs an update to list debuffs. Ask the owner to run
        the server update.
      </EmptyState>
    );
  if (found.status === 'failed')
    return (
      <ErrorState
        error={found.error}
        what="Couldn't load the debuffs"
        onRetry={() => {
          setFound({ status: 'loading' });
          setAttempt((n) => n + 1);
        }}
      />
    );
  if (!found.debuffs.length)
    return (
      <EmptyState>
        No debuffs seen yet. They come from the full logs of our kills and wipes
        of 30 seconds or more. After a server update it can take a while until
        they are all read.
      </EmptyState>
    );
  return (
    <ul
      aria-label="Debuffs from our pulls"
      className="m-0 flex max-h-[55vh] list-none flex-col gap-0.5 overflow-y-auto p-0"
    >
      {found.debuffs.map((d) => {
        const next = nextOn(d.id);
        return (
          <li key={d.id}>
            <button
              type="button"
              disabled={full || !next}
              onClick={() => addOnce(d.id, d.name)}
              className="flex w-full items-center gap-2 rounded-md border-0 bg-transparent px-1.5 py-1 text-left text-foreground-lighter enabled:hover:bg-panel-raised focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand"
            >
              <SpellIcon spellId={d.id} name={d.name} />
              <span className="flex min-w-0 flex-1 flex-col leading-4">
                <span className="truncate text-[13px]">{d.name}</span>
                <span className="text-xs text-foreground num">
                  {debuffFacts(d)}
                </span>
              </span>
              {next === 'gain' ? (
                <Plus size={14} aria-hidden="true" />
              ) : (
                <span className="max-w-[90px] text-right text-xs text-foreground">
                  {next ? ADD_WHEN[next] : 'Added'}
                </span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
};

const ById = ({
  nextOn,
  full,
  onAdd,
}: {
  nextOn: NextOn;
  full: boolean;
  onAdd: (spellId: number, name: string) => void;
}) => {
  const [text, setText] = React.useState('');
  // The server's answer for one ID; name null: it knows no such spell.
  const [looked, setLooked] = React.useState<{
    id: number;
    name: string | null;
  } | null>(null);
  const spellId = Number(text) || 0;
  React.useEffect(() => {
    if (!spellId) return undefined;
    let live = true;
    // Once the typing pauses.
    const timer = setTimeout(() => {
      loadSpellTexts([spellId]).then((found) => {
        if (live)
          setLooked({ id: spellId, name: found.get(spellId)?.name ?? null });
      });
    }, 300);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [spellId]);
  const answer = looked?.id === spellId ? looked : null;
  const next = spellId ? nextOn(spellId) : null;
  const ready = !!answer && !!next && !full;
  const add = () => {
    if (!ready) return;
    onAdd(spellId, answer.name ?? '');
    setText('');
  };
  return (
    <div className="flex flex-col gap-1.5 border-t border-panel-line pt-2">
      <label className="flex flex-col gap-1 text-xs text-foreground">
        Another spell by ID
        <input
          className={FIELD}
          inputMode="numeric"
          maxLength={7}
          value={text}
          onChange={(e) =>
            setText(e.target.value.replace(/\D/g, '').replace(/^0+/, ''))
          }
          onKeyDown={(e) => e.key === 'Enter' && add()}
        />
      </label>
      {spellId > 0 && (
        <div className="flex items-center gap-2" aria-live="polite">
          {answer?.name && <SpellIcon spellId={spellId} />}
          <span className="min-w-0 flex-1">
            {!answer && 'Looking it up…'}
            {answer && (answer.name ?? 'No spell found with this ID')}
          </span>
          <Button size="xs" variant="secondary" disabled={!ready} onClick={add}>
            {next ? (ADD_WHEN[next] ?? 'Add') : 'Added'}
          </Button>
        </div>
      )}
    </div>
  );
};

const AddAura = ({
  encounterId,
  difficulties,
  nextOn,
  full,
  onAdd,
}: {
  /** null: every boss, which has no debuff list of its own. */
  encounterId: number | null;
  difficulties: string;
  nextOn: NextOn;
  full: boolean;
  onAdd: (spellId: number, name: string) => void;
}) => (
  <section
    aria-label="Add a sound"
    className="flex w-full flex-col gap-2 self-start rounded-lg border border-panel-line bg-panel p-3 text-[13px] lg:w-[320px] lg:shrink-0"
  >
    <h2 className="m-0 font-display text-base font-bold">Add</h2>
    {full && (
      <p className="m-0 text-xs text-warning">
        This list is full. Delete a rule to add one.
      </p>
    )}
    {encounterId === null ? (
      <p className="m-0 text-xs text-foreground">
        Pick a boss to choose from its debuffs.
      </p>
    ) : (
      <Seen
        key={`${encounterId}:${difficulties}`}
        encounterId={encounterId}
        difficulties={difficulties}
        nextOn={nextOn}
        full={full}
        onAdd={onAdd}
      />
    )}
    <ById nextOn={nextOn} full={full} onAdd={onAdd} />
  </section>
);

export default AddAura;
