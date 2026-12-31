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
import SpellIcon, { useSpell } from '../../logs/SpellIcon';
import { getDebuffs } from '../api';
import { FIELD } from '../ReminderSettings';
import { Debuff, debuffFacts, mergeDebuffs } from './model';

type Found =
  | { status: 'loading' }
  | { status: 'old' }
  | { status: 'failed'; error: string }
  | { status: 'ready'; debuffs: Debuff[] };

/** Every difficulty's debuffs of one boss, merged. */
const Seen = ({
  encounterId,
  difficulties,
  added,
  full,
  onAdd,
}: {
  encounterId: number;
  /** The ones the guild has pulled, comma-separated. */
  difficulties: string;
  added: ReadonlySet<number>;
  full: boolean;
  onAdd: (spellId: number, name: string) => void;
}) => {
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
          setFound(
            bad.status === 404
              ? { status: 'old' }
              : { status: 'failed', error: bad.error },
          );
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
        of 30 seconds or more.
      </EmptyState>
    );
  return (
    <ul
      aria-label="Debuffs from our pulls"
      className="m-0 flex max-h-[55vh] list-none flex-col gap-0.5 overflow-y-auto p-0"
    >
      {found.debuffs.map((d) => (
        <li key={d.id}>
          <button
            type="button"
            disabled={full}
            onClick={() => onAdd(d.id, d.name)}
            className="flex w-full items-center gap-2 rounded-md border-0 bg-transparent px-1.5 py-1 text-left text-foreground-lighter enabled:hover:bg-panel-raised focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand"
          >
            <SpellIcon spellId={d.id} name={d.name} />
            <span className="flex min-w-0 flex-1 flex-col leading-4">
              <span className="truncate text-[13px]">{d.name}</span>
              <span className="text-xs text-foreground num">
                {debuffFacts(d)}
              </span>
            </span>
            {added.has(d.id) ? (
              <span className="text-xs text-foreground">Added</span>
            ) : (
              <Plus size={14} aria-hidden="true" />
            )}
          </button>
        </li>
      ))}
    </ul>
  );
};

const ById = ({
  full,
  onAdd,
}: {
  full: boolean;
  onAdd: (spellId: number, name: string) => void;
}) => {
  const [text, setText] = React.useState('');
  // Looked up once the typing pauses.
  const [settled, setSettled] = React.useState('');
  React.useEffect(() => {
    const timer = setTimeout(() => setSettled(text), 300);
    return () => clearTimeout(timer);
  }, [text]);
  const spellId = Number(text) || 0;
  const spell = useSpell(text === settled ? spellId : 0);
  const add = () => {
    if (!spellId || full) return;
    onAdd(spellId, spell?.name ?? '');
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
          <SpellIcon spellId={spellId} />
          <span className="min-w-0 flex-1 truncate">
            {spell?.name ?? `Spell ${spellId}`}
          </span>
          <Button size="xs" variant="secondary" disabled={full} onClick={add}>
            Add
          </Button>
        </div>
      )}
    </div>
  );
};

const AddAura = ({
  encounterId,
  difficulties,
  added,
  full,
  onAdd,
}: {
  /** null: every boss, which has no debuff list of its own. */
  encounterId: number | null;
  difficulties: string;
  added: ReadonlySet<number>;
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
        added={added}
        full={full}
        onAdd={onAdd}
      />
    )}
    <ById full={full} onAdd={onAdd} />
  </section>
);

export default AddAura;
