// [RoomFortyRecorder] Cooldown plans, Timeline view: general assignments (the
// plan's notes) as dashed brass chips on one lane. Officers click empty lane
// space to add one, click a note to select it and open its settings (Ctrl+click
// adds it to the selection), drag to move it.
import React from 'react';
import * as PopoverPrimitive from '@radix-ui/react-popover';
import { specializationById } from 'main/constants';
import { Button } from '../../components/Button/Button';
import { cn } from '../../components/utils';
import {
  addNote,
  isNoteWho,
  newId,
  NoteWho,
  PlanNote,
  PLAN_LIMITS,
  setNoteField,
  TimerMode,
} from '../model';
import { usePlanEditor } from '../editor';
import { planText } from '../planItems';
import { clock, hasPhases, phaseFieldsFor } from '../layout';
import {
  classLabel,
  inWindow,
  packLines,
  pct,
  rowClass,
  specLabel,
  tenth,
  whoLabel,
} from './geometry';
import { useTl } from './context';
import { NAME_COL } from './TimeHeader';

type Anchor = { x: number; y: number };
type Adding = { t: number; at: Anchor };

const FIELD =
  'h-8 w-full rounded-md border border-input bg-walnut px-2 text-[13px] text-foreground-lighter';

/** The roles, groups and classes a line can be for (also aura sounds). */
export const GroupOptions = () => {
  const classes = React.useMemo(
    () =>
      [
        ...new Set(
          Object.values(specializationById).map((s) => s.class as string),
        ),
      ].sort((a, b) => classLabel(a).localeCompare(classLabel(b))),
    [],
  );
  return (
    <>
      <option value="tank">Tanks</option>
      <option value="healer">Healers</option>
      <option value="dps">DPS</option>
      <option value="melee">Melee</option>
      <option value="ranged">Ranged</option>
      <optgroup label="Groups">
        {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
          <option key={n} value={`g${n}`}>
            Group {n}
          </option>
        ))}
      </optgroup>
      <optgroup label="Classes">
        {classes.map((c) => (
          <option key={c} value={`class:${c}`}>
            {classLabel(c)}
          </option>
        ))}
      </optgroup>
    </>
  );
};

export const WhoSelect = ({
  value,
  onChange,
  id,
}: {
  value: string;
  onChange: (v: NoteWho) => void;
  id: string;
}) => {
  const { plan } = usePlanEditor();
  const inPlan = new Set(Object.values(plan.rows).map((r) => rowClass(r)));
  const specs = Object.entries(specializationById)
    .filter(([, s]) => inPlan.has(s.class))
    .map(([specId]) => Number(specId));
  const raiders = Object.entries(plan.rows).sort(
    (a, b) => a[1].order - b[1].order || a[1].name.localeCompare(b[1].name),
  );
  return (
    <select
      id={id}
      className={FIELD}
      value={value}
      onChange={(e) => {
        if (isNoteWho(e.target.value)) onChange(e.target.value);
      }}
    >
      <option value="all">Everyone</option>
      <GroupOptions />
      {specs.length > 0 && (
        <optgroup label="Specs">
          {specs.map((s) => (
            <option key={s} value={`spec:${s}`}>
              {specLabel(s)}
            </option>
          ))}
        </optgroup>
      )}
      {raiders.length > 0 && (
        <optgroup label="Raiders">
          {raiders.map(([id2, r]) => (
            <option key={id2} value={`row:${id2}`}>
              {r.name}
            </option>
          ))}
        </optgroup>
      )}
    </select>
  );
};

/** A new general assignment; an existing one is edited in the side panel. */
const NotePopover = ({
  adding,
  onClose,
  onAdded,
}: {
  adding: Adding;
  onClose: () => void;
  onAdded: (id: string) => void;
}) => {
  const { doc, lookSupported } = usePlanEditor();
  const { timeline } = useTl();
  const uid = React.useId();
  const [draft, setDraft] = React.useState<{
    text: string;
    who: NoteWho;
    timer: '' | TimerMode;
    countdown: number | '';
  }>({ text: '', who: 'all', timer: '', countdown: '' });
  const { t } = adding;
  const anchor = React.useMemo(
    () => ({
      getBoundingClientRect: () => new DOMRect(adding.at.x, adding.at.y, 0, 0),
    }),
    [adding.at.x, adding.at.y],
  );
  const virtualRef = React.useMemo(() => ({ current: anchor }), [anchor]);

  const add = () => {
    const text = planText(draft.text);
    if (!text) return;
    const note: PlanNote = { t, text, ...phaseFieldsFor(timeline, t) };
    if (draft.who !== 'all') note.who = draft.who;
    if (draft.timer) note.timer = draft.timer;
    if (draft.countdown !== '') note.countdown = draft.countdown;
    const id = newId('n');
    doc.send(addNote(id, note));
    onClose();
    onAdded(id);
  };
  const patch = (next: Partial<typeof draft>) =>
    setDraft({ ...draft, ...next });
  return (
    <PopoverPrimitive.Root open onOpenChange={(o) => !o && onClose()}>
      <PopoverPrimitive.Anchor virtualRef={virtualRef} />
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          side="bottom"
          align="start"
          sideOffset={6}
          aria-label="New general assignment"
          data-testid="tl-note-popover"
          className="glass-overlay ag-pop z-50 flex w-72 flex-col gap-3 rounded-lg border border-panel-line p-3 text-[13px] text-foreground-lighter outline-none"
        >
          <label className="flex flex-col gap-1 text-foreground">
            Text
            <input
              className={FIELD}
              value={draft.text}
              maxLength={200}
              placeholder="Stack in the middle"
              onChange={(e) => patch({ text: e.target.value })}
              onKeyDown={(e) => e.key === 'Enter' && add()}
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label
              className="flex flex-col gap-1 text-foreground"
              htmlFor={`${uid}-t`}
            >
              At
              <input
                id={`${uid}-t`}
                className={FIELD}
                disabled
                value={clock(t)}
              />
            </label>
            <label
              className="flex flex-col gap-1 text-foreground"
              htmlFor={`${uid}-w`}
            >
              For
              <WhoSelect
                id={`${uid}-w`}
                value={draft.who}
                onChange={(who) => patch({ who })}
              />
            </label>
            <label
              className="flex flex-col gap-1 text-foreground"
              htmlFor={`${uid}-m`}
            >
              Timer in game
              <select
                id={`${uid}-m`}
                className={FIELD}
                value={draft.timer}
                onChange={(e) => {
                  const v =
                    e.target.value === 'pull' || e.target.value === 'phase'
                      ? e.target.value
                      : '';
                  patch({ timer: v });
                }}
              >
                <option value="">Default</option>
                <option value="phase" disabled={!hasPhases(timeline)}>
                  {hasPhases(timeline)
                    ? 'From phase'
                    : 'From phase (this boss has no phases)'}
                </option>
                <option value="pull">From pull</option>
              </select>
            </label>
            <label
              className="flex flex-col gap-1 text-foreground"
              htmlFor={`${uid}-c`}
            >
              Countdown
              <select
                id={`${uid}-c`}
                className={FIELD}
                value={draft.countdown}
                onChange={(e) =>
                  patch({
                    countdown:
                      e.target.value === '' ? '' : Number(e.target.value),
                  })
                }
              >
                <option value="">Raider&apos;s setting</option>
                {lookSupported && <option value={0}>Off</option>}
                {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                  <option key={n} value={n}>
                    {n} s
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="flex justify-between gap-2">
            <Button size="xs" disabled={!planText(draft.text)} onClick={add}>
              Add
            </Button>
            <Button size="xs" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
          </div>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
};

const LINE_H = 28;

const NotesLane = ({ onAdded }: { onAdded: (id: string) => void }) => {
  const { win, pxPerSec, timeline, timeAt, chipClick, chipContext } = useTl();
  const { plan, mayEditAll, doc, selection } = usePlanEditor();
  const [adding, setAdding] = React.useState<Adding | null>(null);
  const ref = React.useRef<HTMLDivElement>(null);
  const notes = React.useMemo(
    () =>
      Object.entries(plan.notes)
        .map(([id, note]) => ({ id, note }))
        .sort((a, b) => a.note.t - b.note.t || a.id.localeCompare(b.id)),
    [plan.notes],
  );
  const visible = notes.filter((n) => inWindow(win, n.note.t));
  const pps = pxPerSec || 1;
  const lines = packLines(
    visible.map(({ note }) => ({
      start: note.t,
      size:
        (24 +
          note.text.length * 6.5 +
          36 +
          (note.who && note.who !== 'all' ? 40 : 0)) /
        pps,
    })),
    4 / pps,
  );
  const lineCount = Math.max(1, ...lines.map((l) => l + 1));

  const startNoteDrag = (e: React.PointerEvent, id: string, t0: number) => {
    if (e.button !== 0 || e.ctrlKey || e.metaKey || e.altKey) return;
    if (!mayEditAll) return;
    const el = e.currentTarget as HTMLElement;
    const x0 = e.clientX;
    let moved = false;
    let dt = 0;
    const move = (m: PointerEvent) => {
      if (!moved && Math.abs(m.clientX - x0) < 4) return;
      moved = true;
      dt = Math.round(timeAt(m.clientX) - timeAt(x0));
      dt = Math.min(Math.max(dt, -t0), timeline.duration - t0);
      el.style.transform = `translateX(${dt * pps}px)`;
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      el.style.transform = '';
      if (moved) {
        el.dataset.dragged = '1';
        setTimeout(() => delete el.dataset.dragged, 0);
        if (dt) {
          const t = tenth(t0 + dt);
          const ph = phaseFieldsFor(timeline, t);
          doc.send([
            ...setNoteField(id, 't', t),
            ...setNoteField(id, 'ph', ph ? ph.ph : null),
            ...setNoteField(id, 'pt', ph ? ph.pt : null),
          ]);
        }
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  return (
    <section aria-label="General assignments" data-testid="tl-notes">
      <div
        className="grid border-t border-panel-line"
        style={{ gridTemplateColumns: `${NAME_COL}px minmax(0,1fr)` }}
      >
        <div className="sticky left-0 z-10 flex items-center bg-panel-deep pl-3 text-[13px] font-medium">
          General
        </div>
        <div
          ref={ref}
          data-lane="notes"
          title={mayEditAll ? 'Click to add a general assignment' : undefined}
          onClick={(e) => {
            if (!mayEditAll || e.target !== e.currentTarget) return;
            setAdding({
              t: Math.max(
                0,
                Math.min(
                  PLAN_LIMITS.maxTime,
                  timeline.duration,
                  Math.round(timeAt(e.clientX)),
                ),
              ),
              at: { x: e.clientX, y: e.clientY },
            });
          }}
          className={cn(
            'relative',
            mayEditAll && 'cursor-copy hover:bg-panel-raised',
          )}
          style={{ height: lineCount * LINE_H + 8 }}
        >
          {visible.length === 0 && (
            <span className="pointer-events-none absolute left-2 top-2 text-xs text-foreground">
              {mayEditAll
                ? 'Click here to add a reminder for everyone, a role, a group or a class'
                : 'No general assignments'}
            </span>
          )}
          {visible.map(({ id, note }, i) => (
            <button
              key={id}
              type="button"
              data-testid="tl-note"
              data-chip={mayEditAll ? '' : undefined}
              data-cd={mayEditAll ? id : undefined}
              data-selected={selection.has(id) ? '1' : undefined}
              aria-pressed={mayEditAll ? selection.has(id) : undefined}
              title={`${note.text} · ${clock(note.t)} · ${whoLabel(note.who, plan.rows)}`}
              onPointerDown={(e) => startNoteDrag(e, id, note.t)}
              onClick={(e) => {
                if ((e.currentTarget as HTMLElement).dataset.dragged) return;
                if (mayEditAll) chipClick(e, id);
              }}
              onContextMenu={(e) => chipContext(e, id)}
              className={cn(
                'absolute flex h-6 items-center gap-1.5 whitespace-nowrap rounded-md border border-dashed border-brand bg-panel-raised px-2 text-xs text-foreground-lighter',
                mayEditAll ? 'cursor-grab' : 'cursor-default',
                selection.has(id) && 'ring-2 ring-brand',
              )}
              style={{ left: pct(win, note.t), top: 4 + lines[i] * LINE_H }}
            >
              {note.who && note.who !== 'all' && (
                <span className="rounded bg-panel-raised px-1 text-foreground">
                  {whoLabel(note.who, plan.rows)}
                </span>
              )}
              {note.text}
              <span className="tabular-nums text-foreground">
                {clock(note.t)}
              </span>
            </button>
          ))}
        </div>
      </div>
      {adding && (
        <NotePopover
          adding={adding}
          onClose={() => setAdding(null)}
          onAdded={onAdded}
        />
      )}
    </section>
  );
};

export default NotesLane;
