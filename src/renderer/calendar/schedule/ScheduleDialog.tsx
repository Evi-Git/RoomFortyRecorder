// [RoomFortyRecorder] Calendar, Schedule tab: add a raid schedule, or edit
// one from a date on (wave 4). A change of days, times or difficulty never
// changes a schedule in place: the old one ends the day before "Apply from"
// and a new one starts that day, so nights before it keep their time and
// their signups (and the nights from then on start over). A title-only edit
// is the one in-place change; no change at all can't be saved.
import React from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '../../components/Dialog/Dialog';
import { Button } from '../../components/Button/Button';
import { shortNight } from '../../clock';
import { Schedule } from '../model';
import {
  DateField,
  DayPicker,
  DifficultyField,
  StaleNotice,
  TimeField,
  TitleField,
} from './fields';
import {
  changeKind,
  describeChange,
  editStart,
  emptyForm,
  formOf,
  formProblem,
  ScheduleForm,
  scheduleBody,
} from './logic';

export type ScheduleDialogProps = {
  open: boolean;
  /** The schedule being edited, or null to add a new one. */
  editing: { sid: string; schedule: Schedule } | null;
  today: string;
  tomorrow: string;
  scheduleCount: number;
  zoneLabel: string;
  onAdd: (body: ReturnType<typeof scheduleBody>, from: string) => void;
  onChange: (
    sid: string,
    old: Schedule,
    body: ReturnType<typeof scheduleBody>,
    from: string,
  ) => void;
  onClose: () => void;
  /** Someone else changed `editing` since the dialog opened: no saving. */
  stale: boolean;
  onReload: () => void;
};

const ScheduleDialog = (props: ScheduleDialogProps) => (
  <Dialog open={props.open} onOpenChange={(next) => !next && props.onClose()}>
    <DialogContent className="max-w-lg">
      {props.open && (
        <Form key={JSON.stringify(props.editing?.schedule)} {...props} />
      )}
    </DialogContent>
  </Dialog>
);

const Form = ({
  editing,
  today,
  tomorrow,
  scheduleCount,
  zoneLabel,
  onAdd,
  onChange,
  onClose,
  stale,
  onReload,
}: ScheduleDialogProps) => {
  const [form, setForm] = React.useState<ScheduleForm>(() =>
    editing
      ? formOf(editing.schedule, editStart(editing.schedule, tomorrow))
      : emptyForm(today),
  );
  const patch = (p: Partial<ScheduleForm>) => setForm((f) => ({ ...f, ...p }));
  const problem = formProblem(form, {
    scheduleCount,
    adds: !editing || editing.schedule.from < form.from,
    edit: editing ? { today, until: editing.schedule.until } : undefined,
  });
  const body = scheduleBody(form);
  const unchanged =
    editing !== null &&
    changeKind(editing.schedule, body, form.from) === 'none';
  const preview = editing
    ? describeChange(editing.schedule, body, form.from, shortNight)
    : '';

  const submit = () => {
    if (problem || unchanged || stale) return;
    if (editing) onChange(editing.sid, editing.schedule, body, form.from);
    else onAdd(body, form.from);
    onClose();
  };

  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div>
        <DialogTitle>
          {editing ? 'Edit schedule' : 'Add a schedule'}
        </DialogTitle>
        <DialogDescription>
          {editing
            ? 'Nights before the date you pick keep their old time and post outs. The new times apply from that date on.'
            : `A weekly raid. Times are in the guild's time zone (${zoneLabel}); everyone sees their own clock.`}
        </DialogDescription>
      </div>

      <DayPicker days={form.days} onChange={(days) => patch({ days })} />

      <div className="flex flex-wrap items-start gap-4">
        <TimeField
          label="Start"
          value={form.start}
          onChange={(start) => patch({ start })}
        />
        <TimeField
          label="End"
          value={form.end}
          nextDayOf={form.start}
          onChange={(end) => patch({ end })}
        />
        <DifficultyField
          value={form.difficultyId}
          onChange={(difficultyId) => patch({ difficultyId })}
        />
      </div>

      <TitleField value={form.title} onChange={(title) => patch({ title })} />

      <DateField
        label={editing ? 'Apply from' : 'Starts on'}
        value={form.from}
        onChange={(from) => patch({ from })}
        min={editing ? today : undefined}
        max={editing?.schedule.until ?? undefined}
        hint={
          editing
            ? 'The first night that uses the new times. Today or later.'
            : form.from < today
              ? 'Nights before today will appear in attendance.'
              : 'The first date it can happen on.'
        }
      />

      {preview && (
        <p
          className="m-0 rounded-md border border-panel-line bg-panel-deep px-3 py-2 text-sm text-foreground-lighter"
          data-testid="schedule-preview"
        >
          {preview}
        </p>
      )}
      {problem && (
        <p role="alert" className="m-0 text-sm text-error-text">
          {problem}
        </p>
      )}

      {stale && <StaleNotice onReload={onReload} />}

      <DialogFooter className="gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>
          Cancel
        </Button>
        <Button
          type="submit"
          size="sm"
          disabled={Boolean(problem) || unchanged || stale}
        >
          {editing ? 'Save change' : 'Add schedule'}
        </Button>
      </DialogFooter>
    </form>
  );
};

export default ScheduleDialog;
