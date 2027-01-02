// [RoomFortyRecorder] Guild aura sounds and pictures: the planner's "Aura
// sounds" view. One shared document per boss, or `always` for every boss
// (docs/AuraRules.md).
import React from 'react';
import { Redo2, Undo2 } from 'lucide-react';
import { Button } from '../../components/Button/Button';
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from '../../components/States/States';
import { subscribeLive } from '../../liveEvents';
import { allows, usePermissions } from '../../usePermissions';
import { TabContext } from '../../tabs/tabs';
import { getDoc, listAuraDocs, PlanBoss } from '../api';
import { hasModalDialog, isTyping } from '../editor';
import { bossNameOf, type CollabOp } from '../model';
import SyncStatus from '../SyncStatus';
import { useSharedDoc } from '../usePlanDoc';
import AddAura from './AddAura';
import {
  addRule,
  allRules,
  ALWAYS,
  AURA_TYPE,
  AuraData,
  EMPTY_AURAS,
  LIMITS,
  newRule,
  newRuleId,
  nextOn,
  PICTURE_LIMITS,
  placesNeeded,
  SOUND_PLACES,
  sortedRules,
} from './model';
import { picturesNeeded } from './pictures';
import RuleCard from './RuleCard';
import { useSeen } from './useSeen';

/** The last addon that only plays sounds. */
const LAST_WITHOUT_PICTURES = '0.2.14';

const OLD =
  'The guild server needs an update for aura sounds. Ask the owner to run the server update.';

type Listed =
  | { status: 'loading' }
  | { status: 'old' }
  | {
      status: 'ready';
      counts: Map<string, number>;
      broken: string[];
      /** The list of docs itself couldn't be loaded. */
      failed: boolean;
      /** An older server doesn't say so. Not asked (`failed`): taken as yes, so no rule is hidden. */
      pictures: boolean;
    };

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
  const docId = encounterId === null ? ALWAYS : String(encounterId);

  const [listed, setListed] = React.useState<Listed>({ status: 'loading' });
  const [asked, setAsked] = React.useState(0);
  // The server may have been updated while this was open.
  React.useEffect(
    () =>
      subscribeLive(({ event }) => {
        if (event === 'resync') setAsked((n) => n + 1);
      }),
    [],
  );
  React.useEffect(() => {
    let live = true;
    listAuraDocs().then((r) => {
      if (!live) return;
      if (!r.ok && r.status === 404) setListed({ status: 'old' });
      // Any other failure only costs the counts; the document says why.
      else
        setListed((was) =>
          // A list that is here already is better than none.
          !r.ok && was.status === 'ready' && !was.failed
            ? was
            : {
                status: 'ready',
                counts: new Map(
                  r.ok
                    ? r.data.docs.map((d) => [
                        d.id,
                        (d.rules ?? 0) + (d.pictures ?? 0),
                      ])
                    : [],
                ),
                broken: r.ok
                  ? r.data.docs.filter((d) => d.broken).map((d) => d.id)
                  : [],
                failed: !r.ok,
                pictures: !r.ok || r.data.pictures === true,
              },
        );
    });
    return () => {
      live = false;
    };
  }, [docId, asked]);

  // The other lists' rules, for the counts of sound places and pictures.
  // `missing`: the ones that couldn't be read.
  const [others, setOthers] = React.useState<{
    lists: [string, AuraData['rules']][];
    missing: string[];
  }>({ lists: [], missing: [] });
  React.useEffect(() => {
    if (listed.status !== 'ready') return undefined;
    let live = true;
    const ids = [...listed.counts.keys()];
    Promise.all(
      ids.map((id) =>
        listed.broken.includes(id) ? null : getDoc<AuraData>(AURA_TYPE, id),
      ),
    ).then((answers) => {
      if (!live) return;
      setOthers({
        lists: answers.map((r, i) => [
          ids[i],
          allRules((r?.ok && r.data.data) || EMPTY_AURAS),
        ]),
        missing: ids.filter((_, i) => !answers[i]?.ok),
      });
    });
    return () => {
      live = false;
    };
  }, [listed]);

  const doc = useSharedDoc<AuraData>(
    AURA_TYPE,
    listed.status === 'ready' ? docId : null,
    EMPTY_AURAS,
  );
  const pictures = listed.status === 'ready' && listed.pictures;
  // A server from before pictures refuses a change to a rule without a sound.
  const rules = pictures
    ? allRules(doc.data)
    : (doc.data.rules ?? EMPTY_AURAS.rules);
  const send = (ops: CollabOp[]) => {
    if (canEdit && ops.length) doc.send(ops);
  };

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // A select or a checkbox has no undo of its own, and is where the focus often is.
      const typing =
        isTyping(e.target) &&
        !(e.target as HTMLElement).matches('select, input[type="checkbox"]');
      if (!active || !canEdit || typing || hasModalDialog()) return;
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

  // One entry per boss, whatever the difficulty. A boss with sounds but no
  // pulls here (or the one shown) is listed by its number.
  const names = new Map(
    bosses.map((b) => [
      b.encounterId,
      bossNameOf(bosses, b.encounterId, b.difficultyId),
    ]),
  );
  [...(listed.status === 'ready' ? listed.counts.keys() : []), docId]
    .filter((id) => id !== ALWAYS && !names.has(Number(id)))
    .forEach((id) => names.set(Number(id), bossNameOf(bosses, Number(id))));
  const options = [...names].sort((a, b) => a[1].localeCompare(b[1]));
  const difficulties = [
    ...new Set(
      bosses
        .filter((b) => b.encounterId === encounterId)
        .map((b) => (b.difficultyId === 233 ? 16 : b.difficultyId)),
    ),
  ]
    .sort()
    .join(',');

  const hasPictures = pictures && Object.values(rules).some((r) => r.show);
  const { found, retry } = useSeen(
    canEdit || hasPictures ? encounterId : null,
    difficulties,
  );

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
  const lists = [
    ...others.lists.filter(([id]) => id !== docId),
    [docId, rules] as const,
  ].map(([id, r]) => [id, Object.values(r)] as const);
  const places = placesNeeded(lists.flatMap(([, r]) => r));
  // On a boss, its own pictures and the ones for every boss can be on.
  const always = lists.find(([id]) => id === ALWAYS)?.[1] ?? [];
  const bossLists = lists.filter(
    ([id]) => id !== ALWAYS && (encounterId === null || id === docId),
  );
  const shown = Math.max(
    picturesNeeded(always),
    ...bossLists.map(([, r]) => picturesNeeded([...always, ...r])),
  );
  // The one shown is counted from the live document.
  const incomplete = listed.failed || others.missing.some((id) => id !== docId);
  const inUse = list.flatMap(([, r]) =>
    r.sound === undefined ? [] : [String(r.sound)],
  );
  const broken = listed.broken.map((id) =>
    id === ALWAYS ? 'Every boss' : (names.get(Number(id)) ?? `Boss ${id}`),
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
          {options.map(([id, name]) => (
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
        {pictures &&
          ` A rule can also show a picture, or only a picture. Raiders need an addon newer than ${LAST_WITHOUT_PICTURES} to see it.`}
        {canEdit
          ? !pictures && ' For pictures, the guild server needs an update.'
          : ' Only officers can change them.'}
      </p>

      {(places > SOUND_PLACES || incomplete) && (
        <p role="status" className="m-0 text-[13px] text-warning">
          {places > SOUND_PLACES &&
            `Together the guild's rules can need ${incomplete ? 'at least ' : ''}${places} sound places for a raider and the game has ${SOUND_PLACES}, so some may not play. Use fewer "anyone in the raid" rules. `}
          {incomplete &&
            "Not every list loaded, so the count of the game's sound places is incomplete."}
        </p>
      )}

      {pictures && shown > PICTURE_LIMITS.perBoss && (
        <p role="status" className="m-0 text-[13px] text-warning">
          {encounterId === null ? 'A boss' : 'This boss'} can have {shown}{' '}
          pictures on at once, the ones for every boss included. The addon shows{' '}
          {PICTURE_LIMITS.perBoss}, so some may not show.
        </p>
      )}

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

      {doc.status === 'loading' && <LoadingState label="Loading the rules…" />}
      {doc.status === 'failed' && (
        <ErrorState
          error={doc.error ?? ''}
          what="Couldn't load these rules"
          onRetry={doc.reload}
        />
      )}
      {doc.status === 'ready' && (
        <div className="flex flex-col gap-3 lg:flex-row">
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            {list.length ? (
              <ul
                aria-label="Sounds and pictures"
                className="m-0 flex list-none flex-col gap-2 p-0"
              >
                {list.map(([id, rule]) => (
                  <RuleCard
                    key={id}
                    id={id}
                    rule={rule}
                    inUse={inUse}
                    pictures={pictures}
                    found={encounterId === null ? null : found}
                    canEdit={canEdit}
                    send={send}
                  />
                ))}
              </ul>
            ) : (
              <EmptyState>
                {encounterId === null
                  ? 'Nothing for every boss yet.'
                  : 'Nothing for this boss yet.'}
              </EmptyState>
            )}
            {encounterId !== null && !!everyBoss && (
              <p className="m-0 text-xs text-foreground">
                What is under Every boss counts here too.
              </p>
            )}
          </div>
          {canEdit && (
            <AddAura
              encounterId={encounterId}
              found={found}
              onRetry={retry}
              nextOn={(spellId) => nextOn(rules, spellId)}
              full={list.length >= LIMITS.rules}
              onAdd={(spellId, name) => {
                const on = nextOn(rules, spellId);
                if (on)
                  send(addRule(newRuleId(), { ...newRule(spellId, name), on }));
              }}
            />
          )}
        </div>
      )}
    </div>
  );
};

export default AuraSounds;
