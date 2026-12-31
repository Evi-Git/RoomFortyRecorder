// [RoomFortyRecorder] Guild aura sounds: the planner's "Aura sounds" view. One
// shared document per boss, or `always` for every boss (docs/AuraRules.md).
import React from 'react';
import { Redo2, Undo2 } from 'lucide-react';
import { Button } from '../../components/Button/Button';
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from '../../components/States/States';
import { allows, usePermissions } from '../../usePermissions';
import { TabContext } from '../../tabs/tabs';
import { listAuraDocs, PlanBoss } from '../api';
import { hasModalDialog, isTyping } from '../editor';
import { bossNameOf, type CollabOp } from '../model';
import SyncStatus from '../SyncStatus';
import { useSharedDoc } from '../usePlanDoc';
import AddAura from './AddAura';
import {
  addRule,
  ALWAYS,
  AURA_TYPE,
  AuraData,
  EMPTY_AURAS,
  LIMITS,
  newRule,
  newRuleId,
  sortedRules,
  soundNames,
} from './model';
import RuleCard from './RuleCard';

const OLD =
  'The guild server needs an update for aura sounds. Ask the owner to run the server update.';

type Listed =
  | { status: 'loading' }
  | { status: 'old' }
  | { status: 'ready'; counts: Map<string, number>; broken: string[] };

const AuraSounds = ({
  bosses,
  encounterId,
  onPick,
}: {
  bosses: PlanBoss[];
  /** null: the rules for every boss. */
  encounterId: number | null;
  onPick: (encounterId: number | null) => void;
}) => {
  const canEdit = allows(usePermissions(), 'planEditAll');
  const { active } = React.useContext(TabContext);
  const listId = React.useId();
  const docId = encounterId === null ? ALWAYS : String(encounterId);

  const [listed, setListed] = React.useState<Listed>({ status: 'loading' });
  React.useEffect(() => {
    let live = true;
    listAuraDocs().then((r) => {
      if (!live) return;
      if (!r.ok && r.status === 404) setListed({ status: 'old' });
      // Any other failure only costs the counts; the document says why.
      else
        setListed({
          status: 'ready',
          counts: new Map(
            r.ok ? r.data.docs.map((d) => [d.id, d.rules ?? 0]) : [],
          ),
          broken: r.ok
            ? r.data.docs.filter((d) => d.broken).map((d) => d.id)
            : [],
        });
    });
    return () => {
      live = false;
    };
  }, [docId]);

  const doc = useSharedDoc<AuraData>(
    AURA_TYPE,
    listed.status === 'ready' ? docId : null,
    EMPTY_AURAS,
  );
  const rules = doc.data.rules ?? EMPTY_AURAS.rules;
  const send = (ops: CollabOp[]) => {
    if (canEdit) doc.send(ops);
  };

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!active || !canEdit || isTyping(e.target) || hasModalDialog()) return;
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        doc.undo();
      } else if ((key === 'z' && e.shiftKey) || key === 'y') {
        e.preventDefault();
        doc.redo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // One entry per boss, whatever the difficulty.
  const names = [
    ...new Map(
      bosses.map((b) => [
        b.encounterId,
        bossNameOf(bosses, b.encounterId, b.difficultyId),
      ]),
    ),
  ].sort((a, b) => a[1].localeCompare(b[1]));
  const difficulties = [
    ...new Set(
      bosses
        .filter((b) => b.encounterId === encounterId)
        .map((b) => (b.difficultyId === 233 ? 16 : b.difficultyId)),
    ),
  ]
    .sort()
    .join(',');

  if (listed.status === 'loading')
    return <LoadingState label="Loading aura sounds…" />;
  if (listed.status === 'old') return <EmptyState>{OLD}</EmptyState>;

  const count = (id: string) => {
    const n =
      id === docId && doc.status === 'ready'
        ? Object.keys(rules).length
        : listed.counts.get(id);
    return n ? ` (${n})` : '';
  };
  const list = sortedRules(rules);
  const everyBoss = listed.counts.get(ALWAYS);
  const broken = listed.broken.map((id) =>
    id === ALWAYS
      ? 'Every boss'
      : (names.find(([n]) => String(n) === id)?.[1] ?? `Boss ${id}`),
  );

  return (
    <div className="flex flex-col gap-3" data-testid="aura-sounds">
      {broken.length > 0 && (
        <p role="alert" className="text-sm text-warning">
          The guild server can&apos;t read the sounds of {broken.join(', ')}.
          Until that is fixed, nobody&apos;s addon gets new plans or loot. Its
          log says which file.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <select
          aria-label="Boss"
          className="h-8 rounded-md border border-panel-line bg-panel px-2 text-sm text-foreground-lighter"
          value={docId}
          onChange={(e) =>
            onPick(e.target.value === ALWAYS ? null : Number(e.target.value))
          }
        >
          <option value={ALWAYS}>Every boss{count(ALWAYS)}</option>
          {names.map(([id, name]) => (
            <option key={id} value={String(id)}>
              {name}
              {count(String(id))}
            </option>
          ))}
        </select>
        <SyncStatus doc={doc} testId="aura-sync" />
        {canEdit && (
          <div className="flex items-center">
            <Button
              variant="ghost"
              size="xs"
              aria-label="Undo (Ctrl+Z)"
              title="Undo (Ctrl+Z)"
              disabled={!doc.canUndo}
              onClick={doc.undo}
            >
              <Undo2 size={16} />
            </Button>
            <Button
              variant="ghost"
              size="xs"
              aria-label="Redo (Ctrl+Shift+Z)"
              title="Redo (Ctrl+Shift+Z)"
              disabled={!doc.canRedo}
              onClick={doc.redo}
            >
              <Redo2 size={16} />
            </Button>
          </div>
        )}
      </div>

      <p className="m-0 text-[13px] text-foreground">
        The Auras module in /tk must be on to hear these. Sounds don&apos;t know
        phases: a rule plays whenever it happens, for at most 5 seconds.
        {!canEdit && ' Only officers can change them.'}
      </p>

      {doc.refusal && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-md border border-error-border bg-panel px-3 py-2 text-sm"
        >
          <span className="text-error-text">{doc.refusal}</span>
          <Button variant="ghost" size="xs" onClick={doc.clearRefusal}>
            Dismiss
          </Button>
        </div>
      )}

      {doc.status === 'loading' && <LoadingState label="Loading the sounds…" />}
      {doc.status === 'failed' && (
        <ErrorState
          error={doc.error ?? ''}
          what="Couldn't load these sounds"
          onRetry={doc.reload}
        />
      )}
      {doc.status === 'ready' && (
        <div className="flex flex-col gap-3 lg:flex-row">
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            {list.length ? (
              <ul
                aria-label="Sound rules"
                className="m-0 flex list-none flex-col gap-2 p-0"
              >
                {list.map(([id, rule]) => (
                  <RuleCard
                    key={id}
                    id={id}
                    rule={rule}
                    soundList={listId}
                    canEdit={canEdit}
                    send={send}
                  />
                ))}
              </ul>
            ) : (
              <EmptyState>
                {encounterId === null
                  ? 'No sounds for every boss yet.'
                  : 'No sounds for this boss yet.'}
              </EmptyState>
            )}
            {encounterId !== null && !!everyBoss && (
              <p className="m-0 text-xs text-foreground">
                The sounds under Every boss count here too.
              </p>
            )}
          </div>
          {canEdit && (
            <AddAura
              encounterId={encounterId}
              difficulties={difficulties}
              added={new Set(list.map(([, r]) => r.spellId))}
              full={list.length >= LIMITS.rules}
              onAdd={(spellId, name) =>
                send(addRule(newRuleId(), newRule(spellId, name)))
              }
            />
          )}
        </div>
      )}
      <datalist id={listId}>
        {soundNames(rules).map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
    </div>
  );
};

export default AuraSounds;
