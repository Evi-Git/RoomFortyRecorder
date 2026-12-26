// [RoomFortyRecorder] Cooldown plans: one placed cooldown's details and
// settings (design D's cast panel: at, covers, ready again, timer, countdown,
// note, snap to a boss cast, remove). Used by the Timeline (side panel) and
// the Grid (Alt+right-click, 'popover'). Every field change is one send.
import React from 'react';
import { X } from 'lucide-react';
import { getWoWClassColor } from '../rendererutils';
import type { WoWCharacterClassType } from 'main/constants';
import { Button } from '../components/Button/Button';
import { cn } from '../components/utils';
import { usePlanEditor } from './editor';
import {
  castWindows,
  clock,
  anchoredCast,
  hasPhases,
  phaseFieldsFor,
  timerOf,
  timerPin,
} from './layout';
import { CATEGORY_LABEL, planSpell } from './spells';
import {
  moveCd,
  removeCd,
  setCdSetting,
  switchTimer,
  TimerMode,
} from './model';
import ChipIcon from './timeline/ChipIcon';
import {
  nearestCast,
  parseClock,
  phaseLabel,
  rowClass,
  visibleBossCasts,
} from './timeline/geometry';

export type CastSettingsProps = {
  cdId: string;
  onClose: () => void;
  /** 'panel' beside the timeline, 'popover' over the grid. */
  variant?: 'panel' | 'popover';
};

const FIELD =
  'h-8 w-full rounded-md border border-input bg-walnut px-2 text-[13px] text-foreground-lighter disabled:opacity-100';

/** A text field that applies on blur or Enter; remote changes replace the draft. */
const useDraft = (stored: string) => {
  const [draft, setDraft] = React.useState<{
    base: string;
    text: string;
  } | null>(null);
  const text = draft && draft.base === stored ? draft.text : stored;
  return {
    text,
    edit: (v: string) => setDraft({ base: stored, text: v }),
    done: () => setDraft(null),
    dirty: text !== stored,
  };
};

const CastSettings = ({
  cdId,
  onClose,
  variant = 'panel',
}: CastSettingsProps) => {
  const { plan, doc, timeline: tl, mayEditCd } = usePlanEditor();
  const uid = React.useId();
  const cd = Object.hasOwn(plan.cds, cdId) ? plan.cds[cdId] : null;
  const at = useDraft(cd ? clock(cd.t) : '');
  const note = useDraft(cd?.note ?? '');
  const row = cd && Object.hasOwn(plan.rows, cd.row) ? plan.rows[cd.row] : null;
  if (!cd || !row) return null;

  const timeline = tl.timeline;
  const spell = planSpell(cd.spellId);
  const name = spell?.name ?? `Spell ${cd.spellId}`;
  const color = getWoWClassColor(
    (rowClass(row) || 'UNKNOWN') as WoWCharacterClassType,
  );
  const may = mayEditCd(cd);
  const win = castWindows(plan, cd.row, cd.spellId).find(
    (w) => w.cdId === cdId,
  );
  const casts = visibleBossCasts(timeline, plan.abilities);
  const anchored =
    cd.anchor && timeline ? anchoredCast(timeline, cd.anchor) : null;
  const bossName = (id: number) =>
    timeline?.abilities[String(id)]?.name ?? `Spell ${id}`;
  const near = nearestCast(casts, cd.t, 10);
  const phased = hasPhases(timeline);
  const timer = timerOf(cd, timeline);
  const tag = phaseLabel(cd, timeline);

  const applyTime = () => {
    // Untouched: the field rounds to whole seconds, the stored time doesn't.
    if (!at.dirty) return at.done();
    const v = parseClock(at.text);
    at.done();
    if (v === null || v === cd.t) return;
    const t = Math.min(1800, v);
    const ops = moveCd(cdId, t, phaseFieldsFor(timeline, t));
    if (cd.anchor && anchored && Math.abs(anchored.t - t) > 1.5)
      ops.push(...setCdSetting(cdId, 'anchor', null));
    doc.send(ops);
  };
  const snap = () => {
    if (!near) return;
    doc.send([
      ...moveCd(cdId, near.t, phaseFieldsFor(timeline, near.t)),
      ...setCdSetting(cdId, 'anchor', { spellId: near.spellId, n: near.n }),
    ]);
  };
  const setTimer = (m: TimerMode) => {
    if (m === timer) return;
    const def = hasPhases(timeline) ? 'phase' : 'pull';
    const stored = Object.hasOwn(doc.plan.cds, cdId) ? doc.plan.cds[cdId] : cd;
    const value = m === def ? null : m;
    // Pinned where it's drawn now: 'pull' keeps the placed `t`, 'phase' the
    // phase that time falls in (layout.ts `timerPin`).
    const pin = timerPin(stored, value ?? undefined, timeline);
    if (!pin) return;
    doc.send(switchTimer('cds', cdId, value, pin));
  };
  const applyNote = () => {
    const v = note.text.trim();
    note.done();
    if (v === (cd.note ?? '')) return;
    doc.send(setCdSetting(cdId, 'note', v || null));
  };

  const timerOption = (
    m: TimerMode,
    label: string,
    help: string,
    disabled?: string,
  ) => (
    <button
      key={m}
      type="button"
      aria-pressed={timer === m}
      disabled={!may || !!disabled}
      onClick={() => setTimer(m)}
      className={cn(
        'flex flex-col items-start gap-0.5 rounded-lg border px-2.5 py-2 text-left disabled:cursor-default',
        timer === m
          ? 'border-brand bg-panel-raised'
          : 'border-panel-line bg-panel',
        !may && timer !== m && 'hidden',
      )}
    >
      <span className="text-[13px] font-medium text-foreground-lighter">
        {label}
      </span>
      <span className="text-xs text-foreground">{disabled ?? help}</span>
    </button>
  );

  return (
    <section
      aria-label={`${name} settings`}
      data-testid="cast-settings"
      className={cn(
        'flex flex-col gap-3.5 text-[13px] text-foreground-lighter',
        variant === 'popover' && 'w-[320px] p-4',
      )}
    >
      <div className="flex items-center gap-2.5">
        <ChipIcon
          spellId={cd.spellId}
          size={36}
          mark={spell?.abbr}
          className="rounded-lg"
          style={{ background: color }}
        />
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 className="m-0 truncate font-display text-lg font-bold leading-[22px]">
            {name}
          </h2>
          <span style={{ color }}>
            {row.name}
            {spell && (
              <span className="text-foreground">
                {' '}
                · {CATEGORY_LABEL[spell.category]}
              </span>
            )}
          </span>
        </div>
        <Button variant="ghost" size="xs" aria-label="Close" onClick={onClose}>
          <X size={16} />
        </Button>
      </div>

      <div className="grid grid-cols-[96px_minmax(0,1fr)] items-center gap-x-3 gap-y-1.5">
        <label htmlFor={`${uid}-at`} className="text-foreground">
          At
        </label>
        <span className="flex items-center gap-2 tabular-nums">
          {may ? (
            <input
              id={`${uid}-at`}
              className={cn(FIELD, 'w-20')}
              value={at.text}
              onChange={(e) => at.edit(e.target.value)}
              onBlur={applyTime}
              onKeyDown={(e) => e.key === 'Enter' && applyTime()}
            />
          ) : (
            <span>{clock(cd.t)}</span>
          )}
          {tag && <span className="text-foreground">· {tag}</span>}
        </span>
        <span className="text-foreground">Covers</span>
        <span className="flex flex-wrap items-center gap-2">
          <span>
            {cd.anchor
              ? `${bossName(cd.anchor.spellId)}${anchored ? ` at ${clock(anchored.t)}` : ''}`
              : 'Nothing yet'}
          </span>
          {may && cd.anchor && (
            <button
              type="button"
              className="text-brand hover:text-brand-soft"
              onClick={() => doc.send(setCdSetting(cdId, 'anchor', null))}
            >
              Clear
            </button>
          )}
        </span>
        <span className="text-foreground">Ready again</span>
        <span className="tabular-nums">{win ? clock(win.readyAt) : '–'}</span>
      </div>

      {win?.onCooldown && (
        <p
          role="note"
          className="m-0 rounded-lg border border-panel-line bg-panel-deep px-3 py-2.5 text-error-text"
        >
          Still on cooldown here: ready at {clock(win.readyFrom ?? cd.t)}.
        </p>
      )}

      <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0">
        <legend className="mb-1.5 p-0 text-foreground">Timer in game</legend>
        {timerOption(
          'phase',
          'From phase',
          'Follows the boss mod when a phase starts late.',
          phased ? undefined : 'This boss has no phases.',
        )}
        {timerOption('pull', 'From pull', 'Counts from the pull, always.')}
      </fieldset>

      <label
        className="flex flex-col gap-1.5 text-foreground"
        htmlFor={`${uid}-note`}
      >
        Reminder text
        {may ? (
          <input
            id={`${uid}-note`}
            className={FIELD}
            maxLength={120}
            placeholder="Shown with the icon in NSRT"
            value={note.text}
            onChange={(e) => note.edit(e.target.value)}
            onBlur={applyNote}
            onKeyDown={(e) => e.key === 'Enter' && applyNote()}
          />
        ) : (
          <span className="text-foreground-lighter">{cd.note || 'None'}</span>
        )}
      </label>

      <label
        className="flex flex-col gap-1.5 text-foreground"
        htmlFor={`${uid}-cd`}
      >
        Countdown
        {may ? (
          <select
            id={`${uid}-cd`}
            className={FIELD}
            value={cd.countdown ?? 0}
            onChange={(e) => {
              const n = Number(e.target.value);
              doc.send(setCdSetting(cdId, 'countdown', n ? n : null));
            }}
          >
            <option value={0}>Off</option>
            {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
              <option key={n} value={n}>
                {n} s before
              </option>
            ))}
          </select>
        ) : (
          <span className="text-foreground-lighter">
            {cd.countdown ? `${cd.countdown} s before` : 'Off'}
          </span>
        )}
      </label>

      {may && (
        <div className="flex gap-2">
          <Button
            size="xs"
            variant="secondary"
            disabled={!near}
            title={near ? undefined : 'No boss cast within 10 s'}
            onClick={snap}
          >
            Snap to boss cast
          </Button>
          <Button
            size="xs"
            variant="ghost"
            className="border border-input text-error-text"
            onClick={() => {
              doc.send(removeCd(cdId));
              onClose();
            }}
          >
            Remove
          </Button>
        </div>
      )}
      <p className="m-0 text-foreground">
        You can move your own cooldowns; officers can move everyone&apos;s.
        Every change is in Versions.
      </p>
    </section>
  );
};

export default CastSettings;
