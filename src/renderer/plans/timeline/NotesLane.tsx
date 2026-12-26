// [RoomFortyRecorder] Cooldown plans, Timeline view: general assignments (the
// plan's notes) as dashed brass chips on one lane. Officers click empty lane
// space to add one, click a note to edit it, drag to move it.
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
  removeNote,
  setNoteField,
  switchTimer,
  TimerMode,
} from '../model';
import { usePlanEditor } from '../editor';
import { clock, hasPhases, phaseFieldsFor, timerPin } from '../layout';
import {
  classLabel,
  inWindow,
  packLines,
  parseClock,
  pct,
  rowClass,
  specLabel,
  tenth,
  whoLabel,
} from './geometry';
import { useTl } from './context';
import { NAME_COL } from './TimeHeader';

type Anchor = { x: number; y: number };
type Editing =
  | { kind: 'new'; t: number; at: Anchor }
  | { kind: 'edit'; id: string; at: Anchor };

const FIELD =
  'h-8 w-full rounded-md border border-input bg-walnut px-2 text-[13px] text-foreground-lighter';

const WhoSelect = ({
  value,
  onChange,
  id,
}: {
  value: string;
  onChange: (v: NoteWho) => void;
  id: string;
}) => {
  const { plan } = usePlanEditor();
  const classes = React.useMemo(
    () =>
      [
        ...new Set(
          Object.values(specializationById).map((s) => s.class as string),
        ),
      ].sort((a, b) => classLabel(a).localeCompare(classLabel(b))),
    [],
  );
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

const NotePopover = ({
  editing,
  onClose,
}: {
  editing: Editing;
  onClose: () => void;
}) => {
  const { plan, doc } = usePlanEditor();
  const { timeline } = useTl();
  const uid = React.useId();
  const existing = editing.kind === 'edit' ? plan.notes[editing.id] : undefined;
  const [draft, setDraft] = React.useState<{
    text: string;
    who: NoteWho;
    timer: '' | TimerMode;
    countdown: number;
  }>({
    text: existing?.text ?? '',
    who: existing?.who ?? 'all',
    timer: existing?.timer ?? '',
    countdown: existing?.countdown ?? 0,
  });
  const [timeText, setTimeText] = React.useState<string | null>(null);
  // The text the field holds as saved; only a change from it is written, so
  // an untouched field never writes over someone else's.
  const [savedText, setSavedText] = React.useState(existing?.text ?? '');
  const t = editing.kind === 'new' ? editing.t : (existing?.t ?? 0);
  const anchor = React.useMemo(
    () => ({
      getBoundingClientRect: () =>
        new DOMRect(editing.at.x, editing.at.y, 0, 0),
    }),
    [editing.at.x, editing.at.y],
  );
  const virtualRef = React.useMemo(() => ({ current: anchor }), [anchor]);
  if (editing.kind === 'edit' && !existing) return null;

  const isNew = editing.kind === 'new';
  const noteId = editing.kind === 'edit' ? editing.id : '';
  const add = () => {
    const text = draft.text.trim();
    if (!text) return;
    const note: PlanNote = { t, text, ...phaseFieldsFor(timeline, t) };
    if (draft.who !== 'all') note.who = draft.who;
    if (draft.timer) note.timer = draft.timer;
    if (draft.countdown) note.countdown = draft.countdown;
    doc.send(addNote(newId('n'), note));
    onClose();
  };
  const patch = (next: Partial<typeof draft>) =>
    setDraft({ ...draft, ...next });
  // The timer first (Versions describes it as a timer change), then only the
  // fields that keep it where it's drawn now: 'pull' keeps the placed `t`,
  // 'phase' the phase that time falls in (layout.ts `timerPin`). Default and
  // the mode it defaults to change only the stored setting.
  const timerOps = (v: '' | TimerMode) => {
    const stored = Object.hasOwn(doc.plan.notes, noteId)
      ? doc.plan.notes[noteId]
      : existing;
    if (!stored || (stored.timer ?? '') === v) return [];
    const pin = timerPin(stored, v === '' ? undefined : v, timeline);
    return switchTimer('notes', noteId, v === '' ? null : v, pin ?? {});
  };
  const commitText = () => {
    const text = draft.text.trim();
    if (draft.text === savedText) return;
    setSavedText(draft.text);
    if (!isNew && existing && text && text !== existing.text)
      doc.send(setNoteField(noteId, 'text', text));
  };
  const commitTime = () => {
    const v = timeText === null ? null : parseClock(timeText);
    setTimeText(null);
    if (isNew || !existing || v === null || v === existing.t) return;
    const ph = phaseFieldsFor(timeline, v);
    doc.send([
      ...setNoteField(noteId, 't', v),
      ...setNoteField(noteId, 'ph', ph ? ph.ph : null),
      ...setNoteField(noteId, 'pt', ph ? ph.pt : null),
    ]);
  };
  return (
    <PopoverPrimitive.Root open onOpenChange={(o) => !o && onClose()}>
      <PopoverPrimitive.Anchor virtualRef={virtualRef} />
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          side="bottom"
          align="start"
          sideOffset={6}
          aria-label={isNew ? 'New general assignment' : 'General assignment'}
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
              onBlur={commitText}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  if (isNew) add();
                  else commitText();
                }
              }}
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
                disabled={isNew}
                value={timeText ?? clock(t)}
                onChange={(e) => setTimeText(e.target.value)}
                onBlur={commitTime}
                onKeyDown={(e) => e.key === 'Enter' && commitTime()}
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
                onChange={(who) => {
                  patch({ who });
                  if (!isNew)
                    doc.send(
                      setNoteField(noteId, 'who', who === 'all' ? null : who),
                    );
                }}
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
                  const ops = isNew ? [] : timerOps(v);
                  if (ops.length) doc.send(ops);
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
                onChange={(e) => {
                  const v = Number(e.target.value);
                  patch({ countdown: v });
                  if (!isNew)
                    doc.send(setNoteField(noteId, 'countdown', v ? v : null));
                }}
              >
                <option value={0}>Off</option>
                {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                  <option key={n} value={n}>
                    {n} s
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="flex justify-between gap-2">
            {isNew ? (
              <Button size="xs" disabled={!draft.text.trim()} onClick={add}>
                Add
              </Button>
            ) : (
              <Button
                size="xs"
                variant="ghost"
                className="text-error-text"
                onClick={() => {
                  doc.send(removeNote(noteId));
                  onClose();
                }}
              >
                Remove
              </Button>
            )}
            <Button size="xs" variant="ghost" onClick={onClose}>
              {isNew ? 'Cancel' : 'Done'}
            </Button>
          </div>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
};

const LINE_H = 28;

const NotesLane = () => {
  const { win, pxPerSec, timeline, timeAt } = useTl();
  const { plan, mayEditAll, doc } = usePlanEditor();
  const [editing, setEditing] = React.useState<Editing | null>(null);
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
    if (e.button !== 0 || !mayEditAll) return;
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
            setEditing({
              kind: 'new',
              t: Math.max(
                0,
                Math.min(timeline.duration, Math.round(timeAt(e.clientX))),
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
              title={`${note.text} · ${clock(note.t)} · ${whoLabel(note.who, plan.rows)}`}
              onPointerDown={(e) => startNoteDrag(e, id, note.t)}
              onClick={(e) => {
                if ((e.currentTarget as HTMLElement).dataset.dragged) return;
                if (!mayEditAll) return;
                setEditing({
                  kind: 'edit',
                  id,
                  at: { x: e.clientX, y: e.clientY },
                });
              }}
              className={cn(
                'absolute flex h-6 items-center gap-1.5 whitespace-nowrap rounded-md border border-dashed border-brand bg-panel-raised px-2 text-xs text-foreground-lighter',
                mayEditAll ? 'cursor-grab' : 'cursor-default',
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
      {editing && (
        <NotePopover
          key={editing.kind === 'edit' ? editing.id : 'new'}
          editing={editing}
          onClose={() => setEditing(null)}
        />
      )}
    </section>
  );
};

export default NotesLane;
