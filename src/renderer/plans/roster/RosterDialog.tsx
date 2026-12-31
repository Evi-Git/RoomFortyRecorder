// [RoomFortyRecorder] Cooldown plans: the roster editor (officers). Who is in
// the plan, their spec, absent, order and removal; add raiders seen on this
// boss lately, or by hand. Every action is one send (one undo step).
import React from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '../../components/Dialog/Dialog';
import { Button } from '../../components/Button/Button';
import MiniSwitch from '../../components/Switch/MiniSwitch';
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from '../../components/States/States';
import { cn } from '../../components/utils';
import { usePlanEditor } from '../editor';
import { getDoc, getRoster, RosterPlayer } from '../api';
import {
  EMPTY_ROSTER,
  EMPTY_SETUP,
  setupDocId,
  type RosterData,
  type SetupData,
} from '../../roster/model';
import {
  planLinkChange,
  planLinkEmpty,
  planLinkOps,
} from '../../roster/setups/planLink';
import { groupedRows, ROLE_LABEL, specIdOf } from '../layout';
import {
  addRow,
  characterKey,
  newId,
  PLAN_LIMITS,
  PlanRow,
  removeRow,
  setRowField,
} from '../model';
import { planText } from '../planItems';
import { classOfSpec } from '../spells';
import { classColorOf, rowColor, rowSpecText } from '../grid/rowLook';
import {
  CLASS_OPTIONS,
  inPlan,
  moveOps,
  NAME_MAX,
  newRow,
  REALM_MAX,
  specsOfClass,
} from './rosterModel';

const fieldClass =
  'h-8 rounded-md border border-panel-line bg-panel-raised px-2 text-sm text-foreground-lighter focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand';

const SpecSelect = ({
  classToken,
  value,
  onChange,
  label,
}: {
  classToken: string;
  value: number;
  onChange: (specId: number) => void;
  label: string;
}) => (
  <select
    aria-label={label}
    className={cn(fieldClass, 'w-40')}
    value={value}
    onChange={(e) => onChange(Number(e.target.value))}
  >
    {value === 0 && <option value={0}>Unknown spec</option>}
    {specsOfClass(classToken).map((s) => (
      <option key={s.id} value={s.id}>
        {s.name}
      </option>
    ))}
  </select>
);

type SeenState =
  | { status: 'loading' }
  | { status: 'failed'; error: string }
  | { status: 'ready'; players: RosterPlayer[] };

const RosterRow = ({
  rowId,
  row,
  first,
  last,
  suggestion,
}: {
  rowId: string;
  row: PlanRow;
  first: boolean;
  last: boolean;
  /** A realm the roster route knows for this name. */
  suggestion: string;
}) => {
  const { plan, doc } = usePlanEditor();
  // While the field has focus it shows what is typed; otherwise the plan's
  // realm (so other officers' changes show up). Sent only when it changed.
  const [edit, setEdit] = React.useState<{ from: string; text: string } | null>(
    null,
  );
  const realm = edit ? edit.text : row.realm;
  const [confirm, setConfirm] = React.useState(false);
  const cds = Object.values(plan.cds).filter((cd) => cd.row === rowId).length;
  const color = rowColor(row);
  const specId = specIdOf(row);
  const commitRealm = () => {
    if (!edit) return;
    const next = planText(edit.text).slice(0, REALM_MAX);
    setEdit(null);
    if (next !== edit.from.trim()) doc.send(setRowField(rowId, 'realm', next));
  };
  return (
    <li
      className="flex flex-wrap items-center gap-2 border-t border-panel-line py-1.5 first:border-t-0"
      data-roster-row={row.name}
    >
      <span
        className="w-32 shrink-0 truncate font-semibold"
        style={{ color: row.inactive ? undefined : color }}
        title={rowSpecText(row)}
      >
        <span className={row.inactive ? 'text-foreground' : undefined}>
          {row.name}
        </span>
      </span>
      <input
        aria-label={`Realm of ${row.name}`}
        className={cn(fieldClass, 'w-36')}
        value={realm}
        maxLength={REALM_MAX}
        placeholder="Realm"
        onFocus={() => setEdit({ from: row.realm, text: row.realm })}
        onChange={(e) =>
          setEdit({ from: edit?.from ?? row.realm, text: e.target.value })
        }
        onBlur={commitRealm}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
      />
      <SpecSelect
        label={`Spec of ${row.name}`}
        classToken={row.class || classOfSpec(specId)}
        value={specId}
        onChange={(id) => {
          const ops = setRowField(rowId, 'spec', String(id));
          doc.send(
            row.class
              ? ops
              : [...ops, ...setRowField(rowId, 'class', classOfSpec(id))],
          );
        }}
      />
      <label className="flex items-center gap-1.5 text-xs text-foreground">
        <MiniSwitch
          checked={row.inactive}
          label={`Absent: ${row.name}`}
          onChange={(on) => doc.send(setRowField(rowId, 'inactive', on))}
        />
        Absent
      </label>
      <div className="flex-1" />
      <Button
        variant="ghost"
        size="xs"
        aria-label={`Move ${row.name} up`}
        disabled={first}
        onClick={() => doc.send(moveOps(plan, rowId, -1))}
      >
        <ArrowUp size={14} />
      </Button>
      <Button
        variant="ghost"
        size="xs"
        aria-label={`Move ${row.name} down`}
        disabled={last}
        onClick={() => doc.send(moveOps(plan, rowId, 1))}
      >
        <ArrowDown size={14} />
      </Button>
      {confirm ? (
        <span className="flex items-center gap-2 text-xs">
          <span className="text-foreground-lighter">
            Also removes their {cds} cooldown{cds === 1 ? '' : 's'}.
          </span>
          <Button
            variant="outline"
            size="xs"
            onClick={() => doc.send(removeRow(plan, rowId))}
          >
            Remove {row.name}
          </Button>
          <Button variant="ghost" size="xs" onClick={() => setConfirm(false)}>
            Keep
          </Button>
        </span>
      ) : (
        <Button
          variant="ghost"
          size="xs"
          aria-label={`Remove ${row.name}`}
          onClick={() =>
            cds ? setConfirm(true) : doc.send(removeRow(plan, rowId))
          }
        >
          Remove
        </Button>
      )}
      {!row.realm.trim() && (
        <p className="m-0 flex w-full flex-wrap items-center gap-2 text-xs text-foreground">
          Add the realm so {row.name} can move their own cooldowns.
          {suggestion && (
            <Button
              variant="outline"
              size="xs"
              onClick={() => doc.send(setRowField(rowId, 'realm', suggestion))}
            >
              Use {suggestion}
            </Button>
          )}
        </p>
      )}
    </li>
  );
};

const seenKey = (p: RosterPlayer) => characterKey(p.name, p.realm);

const AddFromPulls = ({
  room,
  state,
  reload,
}: {
  room: number;
  state: SeenState;
  reload: () => void;
}) => {
  const { plan, doc } = usePlanEditor();
  const [picked, setPicked] = React.useState<ReadonlySet<string>>(new Set());
  if (state.status === 'loading')
    return <LoadingState label="Looking at recent pulls…" />;
  if (state.status === 'failed')
    return (
      <ErrorState
        error={state.error}
        what="Couldn't load the raiders seen on this boss"
        onRetry={reload}
      />
    );
  if (!state.players.length)
    return (
      <EmptyState>
        No raiders seen on this boss yet. Add them by hand.
      </EmptyState>
    );
  const fresh = state.players.filter((p) => !inPlan(p, plan.rows));
  if (!fresh.length)
    return (
      <EmptyState>
        Everyone seen on this boss lately is already in the plan.
      </EmptyState>
    );
  const chosen = fresh.filter((p) => picked.has(seenKey(p)));
  const toggle = (p: RosterPlayer) => {
    const next = new Set(picked);
    if (next.has(seenKey(p))) next.delete(seenKey(p));
    else next.add(seenKey(p));
    setPicked(next);
  };
  const add = () => {
    const ops = chosen.flatMap((p, i) =>
      addRow(
        newId('r'),
        newRow(
          plan,
          {
            name: p.name,
            realm: p.realm,
            class: p.class || classOfSpec(p.specId),
            specId: p.specId,
          },
          i,
        ),
      ),
    );
    doc.send(ops);
    setPicked(new Set());
  };
  return (
    <div className="flex flex-col gap-2">
      <ul className="m-0 flex max-h-56 list-none flex-col overflow-y-auto p-0">
        {fresh.map((p) => {
          const token = p.class || classOfSpec(p.specId);
          return (
            <li
              key={seenKey(p)}
              className="border-t border-panel-line first:border-t-0"
            >
              <label className="flex cursor-pointer items-center gap-2.5 py-1.5 text-sm">
                <input
                  type="checkbox"
                  className="accent-brand"
                  checked={picked.has(seenKey(p))}
                  onChange={() => toggle(p)}
                />
                <span
                  className="w-32 shrink-0 truncate font-semibold"
                  style={{ color: classColorOf(token) }}
                >
                  {p.name}
                </span>
                <span className="w-44 shrink-0 truncate text-xs text-foreground">
                  {rowSpecText({ class: token, spec: String(p.specId) })}
                  {p.realm ? ` · ${p.realm}` : ''}
                </span>
                <span className="flex-1 truncate text-xs text-foreground">
                  {p.member ? `linked to ${p.member.userName}` : ''}
                </span>
                <span className="text-xs text-foreground">
                  {p.pulls} pull{p.pulls === 1 ? '' : 's'}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      <div className="flex items-center gap-3">
        <Button
          size="xs"
          disabled={!chosen.length || chosen.length > room}
          onClick={add}
        >
          Add selected{chosen.length ? ` (${chosen.length})` : ''}
        </Button>
        <Button
          variant="ghost"
          size="xs"
          onClick={() =>
            setPicked(new Set(fresh.slice(0, room).map((p) => seenKey(p))))
          }
        >
          Select all
        </Button>
        {chosen.length > room && (
          <span className="text-xs text-warning">
            Only {room} more fit in a plan.
          </span>
        )}
      </div>
    </div>
  );
};

const AddByHand = ({ room }: { room: number }) => {
  const { plan, doc } = usePlanEditor();
  const [name, setName] = React.useState('');
  const [realm, setRealm] = React.useState('');
  const [classToken, setClassToken] = React.useState('');
  const [specId, setSpecId] = React.useState(0);
  const [error, setError] = React.useState<string | null>(null);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const raider = { name: planText(name), realm: planText(realm) };
    if (!raider.name || !classToken) return;
    if (inPlan(raider, plan.rows)) {
      setError(`${raider.name} is already in the plan.`);
      return;
    }
    doc.send(
      addRow(
        newId('r'),
        newRow(plan, { ...raider, class: classToken, specId }),
      ),
    );
    setName('');
    setError(null);
  };
  return (
    <form className="flex flex-wrap items-center gap-2" onSubmit={submit}>
      <input
        aria-label="Name"
        className={cn(fieldClass, 'w-36')}
        placeholder="Name"
        maxLength={NAME_MAX}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <input
        aria-label="Realm"
        className={cn(fieldClass, 'w-36')}
        placeholder="Realm (optional)"
        maxLength={REALM_MAX}
        value={realm}
        onChange={(e) => setRealm(e.target.value)}
      />
      <select
        aria-label="Class"
        className={cn(fieldClass, 'w-40')}
        value={classToken}
        onChange={(e) => {
          setClassToken(e.target.value);
          setSpecId(0);
        }}
      >
        <option value="">Class</option>
        {CLASS_OPTIONS.map((c) => (
          <option key={c.token} value={c.token}>
            {c.label}
          </option>
        ))}
      </select>
      <select
        aria-label="Spec"
        className={cn(fieldClass, 'w-40')}
        value={specId}
        disabled={!classToken}
        onChange={(e) => setSpecId(Number(e.target.value))}
      >
        <option value={0}>Spec (optional)</option>
        {specsOfClass(classToken).map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
      <Button
        type="submit"
        size="xs"
        disabled={!planText(name) || !classToken || room < 1}
      >
        Add
      </Button>
      {error && <span className="text-xs text-error-text">{error}</span>}
    </form>
  );
};

const Section = ({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) => (
  <section className="flex flex-col gap-2">
    <h3 className="m-0 font-display text-base font-bold">{title}</h3>
    {children}
  </section>
);

/** What a setup holds for one boss of one week, tagged with what it was read for. */
type SetupLinkState = {
  key: string;
  team: RosterData;
  setup: SetupData;
} | null;

/** "Use this week's setup": shown only when the week's setup has this boss (and it isn't off). */
const SetupLink = () => {
  const { plan, doc, encounterId, difficultyId, week } = usePlanEditor();
  const id = setupDocId(difficultyId, week);
  const key = `${id}|${encounterId}`;
  const [state, setState] = React.useState<SetupLinkState>(null);
  React.useEffect(() => {
    let live = true;
    if (!id) return undefined;
    Promise.all([
      getDoc<SetupData>('setup', id),
      getDoc<RosterData>('roster', 'team'),
    ]).then(([s, t]) => {
      if (!live) return;
      const boss = s.ok
        ? s.data.data?.bosses?.[String(encounterId)]
        : undefined;
      setState(
        s.ok && t.ok && s.data.version > 0 && boss && !boss.off
          ? {
              key: `${id}|${encounterId}`,
              team: t.data.data ?? EMPTY_ROSTER,
              setup: s.data.data ?? EMPTY_SETUP,
            }
          : null,
      );
    });
    return () => {
      live = false;
    };
  }, [id, encounterId]);
  // A result read for another boss or week is not this one's.
  if (!state || state.key !== key) return null;
  const change = planLinkChange(state.team, state.setup, encounterId, plan);
  const parts = [
    change.add.length && `add ${change.add.length}`,
    change.activate.length && `mark ${change.activate.length} present`,
    change.deactivate.length && `mark ${change.deactivate.length} absent`,
  ].filter(Boolean);
  return (
    <Section title="This week's setup">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="text-foreground">
          The setup has {change.seated} raider{change.seated === 1 ? '' : 's'}{' '}
          in on this boss.{' '}
          {planLinkEmpty(change)
            ? 'The plan already matches.'
            : `Using it will ${parts.join(', ')}.`}
          {change.skipped > 0 && ` ${change.skipped} don't fit in the plan.`}
          {change.offTeam > 0 &&
            ` ${change.offTeam} raider${change.offTeam === 1 ? '' : 's'} on the plan ${change.offTeam === 1 ? "isn't" : "aren't"} on the team and stay${change.offTeam === 1 ? 's' : ''} as they are.`}
        </span>
        <Button
          size="xs"
          variant="outline"
          disabled={planLinkEmpty(change)}
          onClick={() => doc.send(planLinkOps(plan, change))}
        >
          Use this week&apos;s setup
        </Button>
      </div>
    </Section>
  );
};

const RosterDialog = ({ onClose }: { onClose: () => void }) => {
  const { plan, encounterId, difficultyId, bossName } = usePlanEditor();
  const [seen, setSeen] = React.useState<SeenState>({ status: 'loading' });
  const [tries, setTries] = React.useState(0);
  React.useEffect(() => {
    let live = true;
    getRoster(encounterId, difficultyId).then((r) => {
      if (!live) return;
      setSeen(
        r.ok
          ? { status: 'ready', players: r.data.players }
          : { status: 'failed', error: r.error },
      );
    });
    return () => {
      live = false;
    };
  }, [encounterId, difficultyId, tries]);
  const realmOf = (name: string) =>
    (seen.status === 'ready' &&
      seen.players.find(
        (p) => p.realm && p.name.toLowerCase() === name.toLowerCase(),
      )?.realm) ||
    '';
  const groups = groupedRows(plan);
  const count = Object.keys(plan.rows).length;
  const room = PLAN_LIMITS.rows - count;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[88vh] max-w-3xl flex-col gap-4 overflow-y-auto">
        <div>
          <DialogTitle>Roster</DialogTitle>
          <DialogDescription>
            Who is in this plan: {bossName}, this difficulty, this raid week.
            {room <= 0
              ? ` The plan is full (${PLAN_LIMITS.rows} raiders).`
              : ` ${count} of ${PLAN_LIMITS.rows} raiders.`}
          </DialogDescription>
        </div>
        <Section title="Raiders">
          {groups.length === 0 && (
            <EmptyState>No raiders yet. Add some below.</EmptyState>
          )}
          {groups.map((g) => (
            <div key={g.group}>
              <h4 className="m-0 mb-1 text-xs font-medium text-foreground">
                {ROLE_LABEL[g.group]}
              </h4>
              <ul className="m-0 list-none p-0">
                {g.rows.map((e, i) => (
                  <RosterRow
                    key={e.id}
                    rowId={e.id}
                    row={e.row}
                    first={i === 0}
                    last={i === g.rows.length - 1}
                    suggestion={realmOf(e.row.name)}
                  />
                ))}
              </ul>
            </div>
          ))}
        </Section>
        <SetupLink />
        <Section title="Add raiders seen on this boss">
          {room <= 0 ? (
            <EmptyState>
              The plan holds {PLAN_LIMITS.rows} raiders. Remove one to add
              another.
            </EmptyState>
          ) : (
            <AddFromPulls
              room={room}
              state={seen}
              reload={() => {
                setSeen({ status: 'loading' });
                setTries((n) => n + 1);
              }}
            />
          )}
        </Section>
        <Section title="Add by hand">
          <AddByHand room={room} />
        </Section>
      </DialogContent>
    </Dialog>
  );
};

export default RosterDialog;
