// [RoomFortyRecorder] Cooldown plans: one general assignment's details and
// settings (time, who, timer, then the same form a cooldown has). Officers.
import React from 'react';
import { X } from 'lucide-react';
import { Button } from '../components/Button/Button';
import { usePlanEditor } from './editor';
import { clock, hasPhases, phaseFieldsFor, timerPin } from './layout';
import { LineIcon } from './LinesSettings';
import { removeNote, setNoteField, switchTimer, TimerMode } from './model';
import ReminderSettings, { FIELD, useDraft } from './ReminderSettings';
import { parseClock } from './timeline/geometry';
import { WhoSelect } from './timeline/NotesLane';

const NoteSettings = ({
  noteId,
  onClose,
}: {
  noteId: string;
  onClose: () => void;
}) => {
  const { plan, doc, timeline: tl, mayEditAll } = usePlanEditor();
  const uid = React.useId();
  const note = Object.hasOwn(plan.notes, noteId) ? plan.notes[noteId] : null;
  const at = useDraft(note ? clock(note.t) : '');
  if (!note || !mayEditAll) return null;
  const timeline = tl.timeline;

  const applyTime = () => {
    // Untouched: the field rounds to whole seconds, the stored time doesn't.
    if (!at.dirty) return;
    const v = parseClock(at.text);
    at.done();
    if (v === null || v === note.t) return;
    const t = Math.min(1800, v);
    const ph = phaseFieldsFor(timeline, t);
    doc.send([
      ...setNoteField(noteId, 't', t),
      ...setNoteField(noteId, 'ph', ph ? ph.ph : null),
      ...setNoteField(noteId, 'pt', ph ? ph.pt : null),
    ]);
  };
  // The timer first (Versions describes it as a timer change), then only the
  // fields that keep it where it's drawn now: 'pull' keeps the placed `t`,
  // 'phase' the phase that time falls in (layout.ts `timerPin`). Default and
  // the mode it defaults to change only the stored setting.
  const setTimer = (v: '' | TimerMode) => {
    const stored = Object.hasOwn(doc.plan.notes, noteId)
      ? doc.plan.notes[noteId]
      : note;
    if ((stored.timer ?? '') === v) return;
    const pin = timerPin(stored, v === '' ? undefined : v, timeline);
    doc.send(switchTimer('notes', noteId, v === '' ? null : v, pin ?? {}));
  };

  return (
    <section
      aria-label="General assignment settings"
      data-testid="note-settings"
      className="flex flex-col gap-3.5 text-[13px] text-foreground-lighter"
    >
      <div className="flex items-center gap-2.5">
        <LineIcon id={noteId} size={36} />
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 className="m-0 truncate font-display text-lg font-bold leading-[22px]">
            {note.text}
          </h2>
          <span className="text-foreground">General assignment</span>
        </div>
        <Button variant="ghost" size="xs" aria-label="Close" onClick={onClose}>
          <X size={16} />
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label
          className="flex flex-col gap-1.5 text-foreground"
          htmlFor={`${uid}-at`}
        >
          At
          <input
            id={`${uid}-at`}
            className={FIELD}
            value={at.text}
            onChange={(e) => at.edit(e.target.value)}
            onBlur={applyTime}
            onKeyDown={(e) => e.key === 'Enter' && applyTime()}
          />
        </label>
        <label
          className="flex flex-col gap-1.5 text-foreground"
          htmlFor={`${uid}-who`}
        >
          For
          <WhoSelect
            id={`${uid}-who`}
            value={note.who ?? 'all'}
            onChange={(who) => {
              if (who !== (note.who ?? 'all'))
                doc.send(
                  setNoteField(noteId, 'who', who === 'all' ? null : who),
                );
            }}
          />
        </label>
      </div>
      <label
        className="flex flex-col gap-1.5 text-foreground"
        htmlFor={`${uid}-timer`}
      >
        Timer in game
        <select
          id={`${uid}-timer`}
          className={FIELD}
          value={note.timer ?? ''}
          onChange={(e) => {
            const v = e.target.value;
            setTimer(v === 'pull' || v === 'phase' ? v : '');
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

      <ReminderSettings ids={[noteId]} />

      <Button
        size="xs"
        variant="ghost"
        className="self-start border border-input text-error-text"
        onClick={() => {
          doc.send(removeNote(noteId));
          onClose();
        }}
      >
        Remove
      </Button>
    </section>
  );
};

export default NoteSettings;
