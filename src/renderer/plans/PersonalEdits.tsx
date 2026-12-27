// [RoomFortyRecorder] Cooldown plans, My personal edits (personal layer b):
// what a raider changed in game, per boss (reminders they hid, muted, retimed
// or retexted, lines they added, notes they pasted), with Dismiss for one
// edit, Clear boss and Clear pastes. An edit to a line an officer later
// removed stays here, flagged, until the raider dismisses it.
import React from 'react';
import type {
  AddonSyncState,
  PersonalBossView,
  PersonalCustomView,
  PersonalOverrideView,
} from 'main/addon/types';
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from '../components/States/States';
import { Button } from '../components/Button/Button';
import { StatusPill } from '../components/StatusPill/StatusPill';
import { timeOfDay } from '../clock';
import { useAddonSync } from '../addon/useAddonSync';
import {
  usePersonalEdits,
  type DismissTarget,
} from '../addon/usePersonalEdits';
import SpellIcon from '../logs/SpellIcon';
import { difficultyLabel, whoLabel } from './export';
import { clock } from './layout';
import type { NoteWho } from './model';
import type { PlanBoss } from './api';
import { planSpell } from './spells';
import { CdIcon } from './grid/chips';
import { useItem } from './itemInfo';
import { cdName } from './planItems';

const NO_BOSS_KEY = '0-16';

/** Who a line is for: a player's name as is, a note's group as a label ("Healers"). */
const whoText = (o: PersonalOverrideView): string | null => {
  if (o.who) return o.who;
  return o.audience ? whoLabel(o.audience as NoteWho, {}) : null;
};

/**
 * States a sync leaves as they are, so their message can stay up while one
 * runs. A sync is what resolves signedOut / noWowPath / disabled (e.g. right
 * after signing in), so those give way to the skeleton instead.
 */
const SYNC_KEEPS: ReadonlySet<AddonSyncState> = new Set<AddonSyncState>([
  'serverUnsupported',
  'standby',
  'error',
]);

/** Why the view can't show edits right now, by addon sync state. */
const unavailableText = (state: AddonSyncState | null): string => {
  switch (state) {
    case 'noWowPath':
      return "World of Warcraft wasn't found on this PC. Pick its _retail_ folder in Settings → Game to see your personal edits.";
    case 'disabled':
      return 'Addon sync is off. Turn on Auto-sync in Settings → Game to see your personal edits.';
    case 'serverUnsupported':
      return "This guild server isn't sending personal edits yet.";
    case 'signedOut':
      return 'Sign in to the guild server to see your personal edits.';
    case 'standby':
      return "The Room Forty addon isn't installed. Install it in Settings → Game to see your personal edits.";
    case 'error':
      return "Couldn't sync with the guild server. Your personal edits show after the next sync that works.";
    default:
      return 'Your personal edits show once the addon finishes its first sync with the guild server.';
  }
};

const truncate = (s: string, n: number) =>
  s.length > n ? `${s.slice(0, n - 1)}…` : s;

/** m:ss, with the sign a line before the pull needs ("-0:10"). */
const signedClock = (t: number) =>
  Math.round(t) < 0 ? `-${clock(-t)}` : clock(t);

/** "P2 1:20" for a phase timer, "1:20" for a pull timer, '' when unknown. */
const timeText = (x: {
  t: number | null;
  timer: 'pull' | 'phase' | null;
  ph: number | null;
}) => {
  if (x.t == null) return '';
  return x.timer === 'phase' && x.ph != null
    ? `P${x.ph} ${signedClock(x.t)}`
    : signedClock(x.t);
};

type ChipData = { text: string; title?: string; itemId?: number };

const chipsOf = (o: PersonalOverrideView): ChipData[] => {
  const f = o.fields;
  const chips: ChipData[] = [];
  if (f.hidden) chips.push({ text: 'Hidden' });
  if (f.muted) chips.push({ text: 'Muted' });
  if (f.offset) {
    const n = Math.abs(f.offset);
    chips.push({ text: `${n} s ${f.offset < 0 ? 'earlier' : 'later'}` });
  }
  if (f.text)
    chips.push({ text: `Text: “${truncate(f.text, 40)}”`, title: f.text });
  if (f.soundName === '') chips.push({ text: 'No sound' });
  else if (f.soundName) chips.push({ text: 'Sound', title: f.soundName });
  if (f.ttsText) chips.push({ text: 'Spoken text', title: f.ttsText });
  if (f.countdown != null)
    chips.push({
      text: f.countdown === 0 ? 'No countdown' : `Countdown ${f.countdown} s`,
    });
  if (f.spellId != null)
    chips.push({ text: `Spell: ${planSpell(f.spellId)?.name ?? f.spellId}` });
  if (f.itemId != null) chips.push({ text: 'Item', itemId: f.itemId });
  if (f.displayType)
    chips.push({ text: STYLE_NAMES[f.displayType] ?? 'Own style' });
  if (f.colored) chips.push({ text: 'Color' });
  if (f.duration != null) chips.push({ text: `Shows ${f.duration} s before` });
  if (f.ttsDisabled) chips.push({ text: 'Voice off' });
  if (f.ttsTimer) chips.push({ text: `Cue ${f.ttsTimer} s early` });
  if (f.glowOff) chips.push({ text: 'No glow' });
  else if (f.glowUnits?.length)
    chips.push({ text: 'Glow', title: f.glowUnits.join(', ') });
  if (f.tag) chips.push({ text: 'One spec only' });
  return chips;
};

const STYLE_NAMES: Record<string, string> = {
  icontext: 'Big Text + Icon',
  text: 'Big Text',
  icon: 'Icon',
  bar: 'Bar',
  circle: 'Circle',
};

/** A button that asks once more before it does something big. */
const ConfirmButton = ({
  label,
  confirmLabel,
  ariaLabel,
  disabled,
  onConfirm,
}: {
  label: string;
  confirmLabel: string;
  ariaLabel?: string;
  disabled: boolean;
  onConfirm: () => void;
}) => {
  const [asking, setAsking] = React.useState(false);
  if (!asking)
    return (
      <Button
        variant="outline"
        size="xs"
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => setAsking(true)}
      >
        {label}
      </Button>
    );
  return (
    <span className="inline-flex items-center gap-1">
      <Button
        variant="destructive"
        size="xs"
        disabled={disabled}
        onClick={() => {
          setAsking(false);
          onConfirm();
        }}
      >
        {confirmLabel}
      </Button>
      <Button variant="ghost" size="xs" onClick={() => setAsking(false)}>
        Cancel
      </Button>
    </span>
  );
};

const CHIP =
  'rounded border border-panel-line px-1.5 py-px text-xs text-foreground';

/** An item's chip: its icon and name. */
const ItemChip = ({ itemId }: { itemId: number }) => {
  const item = useItem(itemId).info;
  const cd = { spellId: 0, itemId };
  return (
    <span className={`${CHIP} inline-flex items-center gap-1`}>
      {item?.icon && <CdIcon cd={cd} />}
      {cdName(cd, item?.name)}
    </span>
  );
};

const Chip = ({ text, title, itemId }: ChipData) =>
  itemId != null ? (
    <ItemChip itemId={itemId} />
  ) : (
    <span title={title} className={CHIP}>
      {text}
    </span>
  );

const OverrideRow = ({
  o,
  busy,
  onDismiss,
}: {
  o: PersonalOverrideView;
  busy: boolean;
  onDismiss: () => void;
}) => {
  const spell = o.spellId != null ? planSpell(o.spellId) : null;
  const item = useItem(o.itemId ?? undefined).info;
  // The plan line's item or shown spell, named and drawn as the planner does.
  const shown =
    o.itemId != null
      ? { spellId: o.spellId ?? 0, itemId: o.itemId }
      : o.spellId != null
        ? { spellId: o.spellId }
        : null;
  const name =
    o.label ?? (shown ? cdName(shown, item?.name) : null) ?? o.reminderId;
  const time = timeText(o);
  const who = whoText(o);
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
      {o.itemId != null && (item?.icon || o.spellId != null) && (
        <CdIcon cd={shown!} />
      )}
      {o.itemId == null && o.spellId != null && (
        <SpellIcon spellId={o.spellId} name={spell?.name} />
      )}
      <span className="min-w-0 text-sm text-foreground-lighter">{name}</span>
      {time && <span className="num text-xs text-foreground">{time}</span>}
      {who && <span className="text-xs text-foreground">{who}</span>}
      {o.orphan && (
        <StatusPill tone="warning" size="xs">
          Your edit to a removed line
        </StatusPill>
      )}
      <span className="flex flex-wrap items-center gap-1">
        {chipsOf(o).map((c) => (
          <Chip key={c.text} {...c} />
        ))}
      </span>
      <Button
        variant="ghost"
        size="xs"
        className="ml-auto"
        aria-label={`Dismiss edit to ${name}`}
        disabled={busy}
        onClick={onDismiss}
      >
        Dismiss
      </Button>
    </li>
  );
};

const CustomRow = ({
  c,
  busy,
  onDismiss,
}: {
  c: PersonalCustomView;
  busy: boolean;
  onDismiss: () => void;
}) => {
  const spell = c.spellId != null ? planSpell(c.spellId) : null;
  const name = c.text?.trim() || spell?.name || 'Added line';
  const time = timeText(c);
  const pasted = c.source === 'paste';
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
      <Chip text={pasted ? 'Pasted' : 'Added'} />
      {c.spellId != null && (
        <SpellIcon spellId={c.spellId} name={spell?.name} />
      )}
      {time && <span className="num text-xs text-foreground">{time}</span>}
      <span className="min-w-0 text-sm text-foreground-lighter" title={name}>
        {truncate(name, 120)}
      </span>
      {c.hidden && <Chip text="Hidden" />}
      {c.muted && <Chip text="Muted" />}
      <Button
        variant="ghost"
        size="xs"
        className="ml-auto"
        aria-label={`Dismiss ${pasted ? 'pasted' : 'added'} line ${truncate(name, 40)}`}
        disabled={busy}
        onClick={onDismiss}
      >
        Dismiss
      </Button>
    </li>
  );
};

const BossCard = ({
  b,
  title,
  busy,
  onDismiss,
  onClear,
}: {
  b: PersonalBossView;
  title: string;
  busy: boolean;
  onDismiss: (target: DismissTarget) => void;
  onClear: () => void;
}) => {
  const headingId = `personal-boss-${b.key}`;
  return (
    <section
      aria-labelledby={headingId}
      className="rounded-lg border border-panel-line bg-panel p-4"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3
          id={headingId}
          className="font-display text-base text-foreground-lighter"
        >
          {title}
        </h3>
        {b.key !== NO_BOSS_KEY && (
          <span className="text-xs text-foreground">
            {difficultyLabel(b.difficultyId)}
          </span>
        )}
        <span className="ml-auto">
          <ConfirmButton
            label="Clear boss"
            confirmLabel="Confirm clear"
            ariaLabel={`Clear all edits for ${title}`}
            disabled={busy}
            onConfirm={onClear}
          />
        </span>
      </div>
      {!b.hasPlan && b.key !== NO_BOSS_KEY && (
        <p className="mt-1 text-xs text-foreground">
          No plan for this boss in the last sync, so removed lines can&apos;t be
          flagged.
        </p>
      )}
      {b.overrides.length > 0 && (
        <>
          <h4 className="mt-3 text-xs font-semibold uppercase tracking-wide text-foreground">
            Reminder edits
          </h4>
          <ul className="divide-y divide-panel-line">
            {b.overrides.map((o) => (
              <OverrideRow
                key={o.reminderId}
                o={o}
                busy={busy}
                onDismiss={() => onDismiss({ reminderId: o.reminderId })}
              />
            ))}
          </ul>
        </>
      )}
      {b.custom.length > 0 && (
        <>
          <h4 className="mt-3 text-xs font-semibold uppercase tracking-wide text-foreground">
            Added lines &amp; pasted notes
          </h4>
          <ul className="divide-y divide-panel-line">
            {b.custom.map((c) => (
              <CustomRow
                key={c.id}
                c={c}
                busy={busy}
                onDismiss={() => onDismiss({ customId: c.id })}
              />
            ))}
          </ul>
        </>
      )}
    </section>
  );
};

const PersonalEdits = ({
  bosses,
  selectedKey,
}: {
  bosses: PlanBoss[];
  selectedKey?: string;
}) => {
  const { status } = useAddonSync();
  const p = usePersonalEdits();
  const { view } = p;
  // A server without the personal layer reads like `serverUnsupported`. Any
  // other `synced` without edits is one no sync has filled yet (e.g. Auto-sync
  // just turned on, or signed back in): a sync is coming.
  const raw = status?.state ?? null;
  const state =
    raw === 'synced' && view && !view.available
      ? view.unsupported
        ? 'serverUnsupported'
        : 'syncing'
      : raw;
  // The last state a sync doesn't change (SYNC_KEEPS): its message stays up
  // through later syncs; with none, a sync in progress shows the skeleton.
  const [settled, setSettled] = React.useState<AddonSyncState | null>(null);
  let carry = settled;
  if (state && state !== 'syncing')
    carry = SYNC_KEEPS.has(state) ? state : null;
  if (carry !== settled) setSettled(carry);

  const nameOf = (b: PersonalBossView) => {
    if (b.key === NO_BOSS_KEY) return 'Pasted note without a boss';
    const hit =
      bosses.find(
        (x) =>
          x.encounterId === b.encounterId && x.difficultyId === b.difficultyId,
      ) ?? bosses.find((x) => x.encounterId === b.encounterId);
    return hit?.encounterName || `Encounter ${b.encounterId}`;
  };

  const upload = status?.personal;
  const header = (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <p className="max-w-3xl text-sm text-foreground">
        Edits you make in game (<code>/rf timeline</code>) show here after a{' '}
        <code>/reload</code>. Changes you make here reach the game after your
        next <code>/reload</code>.
      </p>
      {upload?.error ? (
        <span role="alert" className="text-sm text-error-text">
          {upload.error}
        </span>
      ) : (
        upload?.lastUploadAt != null && (
          <span className="text-xs text-foreground">
            Last upload{' '}
            <span className="num">{timeOfDay(upload.lastUploadAt)}</span>
          </span>
        )
      )}
      {view && view.pasteCount > 0 && (
        <ConfirmButton
          label={`Clear pastes (${view.pasteCount})`}
          confirmLabel="Confirm clear"
          disabled={p.busy}
          onConfirm={p.clearPastes}
        />
      )}
    </div>
  );

  let body: React.ReactNode;
  if (!view && p.loading) {
    body = <LoadingState label="Loading your edits…" shape="cards" />;
  } else if (!view) {
    body = (
      <ErrorState
        error={p.error ?? ''}
        what="Couldn't load your personal edits"
        onRetry={p.reload}
      />
    );
  } else if (
    !view.available &&
    !settled &&
    (state === 'syncing' || state === null)
  ) {
    body = (
      <LoadingState label="Syncing with the guild server…" shape="cards" />
    );
  } else if (!view.available) {
    body = (
      <EmptyState>
        {unavailableText(state === 'syncing' ? settled : state)}
      </EmptyState>
    );
  } else if (view.bosses.length === 0) {
    body = (
      <EmptyState>
        No personal edits yet. Hide, mute or retime a reminder in game, or add a
        line, and it will show up here.
      </EmptyState>
    );
  } else {
    const ordered = [...view.bosses].sort(
      (a, b) => Number(b.key === selectedKey) - Number(a.key === selectedKey),
    );
    body = (
      <div className="flex flex-col gap-y-3">
        {ordered.map((b) => (
          <BossCard
            key={b.key}
            b={b}
            title={nameOf(b)}
            busy={p.busy}
            onDismiss={(target) => p.dismiss(b.key, target)}
            onClear={() => p.clearBoss(b.key)}
          />
        ))}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-y-4">
      {header}
      {view && p.saveError && (
        <div role="alert" className="text-sm text-error-text">
          {p.saveError}
        </div>
      )}
      {view && p.error && (
        <div role="alert" className="text-sm text-error-text">
          {p.error}
        </div>
      )}
      {body}
    </div>
  );
};

export default PersonalEdits;
