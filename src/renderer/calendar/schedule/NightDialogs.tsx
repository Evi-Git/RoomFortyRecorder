// [RoomFortyRecorder] Calendar, Schedule tab: the small dialogs (wave 4): end
// a schedule, add a one-off night, cancel a night with a note.
import React from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '../../components/Dialog/Dialog';
import { Button } from '../../components/Button/Button';
import { fieldClass } from '../../roster/team/look';
import { CALENDAR_LIMITS, Schedule } from '../model';
import {
  DateField,
  DifficultyField,
  Field,
  StaleNotice,
  TimeField,
  TitleField,
} from './fields';
import {
  cleanNote,
  emptyExtra,
  endDefault,
  endProblem,
  ExtraForm,
  extraProblem,
} from './logic';

type ShellProps = {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
};
const Shell = ({ open, onClose, children }: ShellProps) => (
  <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
    <DialogContent className="max-w-md">{open && children}</DialogContent>
  </Dialog>
);

// ---- End a schedule ---------------------------------------------------------------

const EndForm = ({
  schedule,
  today,
  onEnd,
  onClose,
  stale,
  onReload,
}: {
  schedule: Schedule;
  today: string;
  onEnd: (until: string) => void;
  onClose: () => void;
  stale: boolean;
  onReload: () => void;
}) => {
  const [until, setUntil] = React.useState(endDefault(schedule, today));
  const problem = endProblem(schedule, until, today);
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (problem || stale) return;
        onEnd(until);
        onClose();
      }}
    >
      <div>
        <DialogTitle>End this schedule</DialogTitle>
        <DialogDescription>
          Nights up to and including the date you pick stay on the calendar.
          Nothing after it happens. Past nights and their post outs are kept.
        </DialogDescription>
      </div>
      <DateField
        label="Last raid date"
        value={until}
        onChange={setUntil}
        min={endDefault(schedule, today)}
      />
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
          variant="destructive"
          size="sm"
          disabled={Boolean(problem) || stale}
        >
          End schedule
        </Button>
      </DialogFooter>
    </form>
  );
};

export const EndScheduleDialog = (props: {
  schedule: Schedule | null;
  today: string;
  onEnd: (until: string) => void;
  onClose: () => void;
  /** Someone else changed `schedule` since the dialog opened: no saving. */
  stale: boolean;
  onReload: () => void;
}) => (
  <Shell open={Boolean(props.schedule)} onClose={props.onClose}>
    {props.schedule && (
      <EndForm
        key={JSON.stringify(props.schedule)}
        {...props}
        schedule={props.schedule}
      />
    )}
  </Shell>
);

// ---- One-off night ----------------------------------------------------------------

const ExtraFormView = ({
  today,
  extraCount,
  zoneLabel,
  onAdd,
  onClose,
}: {
  today: string;
  extraCount: number;
  zoneLabel: string;
  onAdd: (form: ExtraForm) => void;
  onClose: () => void;
}) => {
  const [form, setForm] = React.useState<ExtraForm>(() => emptyExtra(today));
  const patch = (p: Partial<ExtraForm>) => setForm((f) => ({ ...f, ...p }));
  const problem = extraProblem(form, { extraCount });
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (problem) return;
        onAdd(form);
        onClose();
      }}
    >
      <div>
        <DialogTitle>Add a one-off night</DialogTitle>
        <DialogDescription>
          A single extra raid, outside the weekly schedules. Times are in the
          guild&apos;s time zone ({zoneLabel}).
        </DialogDescription>
      </div>
      <DateField
        label="Date"
        value={form.date}
        onChange={(date) => patch({ date })}
      />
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
      {problem && (
        <p role="alert" className="m-0 text-sm text-error-text">
          {problem}
        </p>
      )}
      <DialogFooter className="gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={Boolean(problem)}>
          Add night
        </Button>
      </DialogFooter>
    </form>
  );
};

export const ExtraNightDialog = (props: {
  open: boolean;
  today: string;
  extraCount: number;
  zoneLabel: string;
  onAdd: (form: ExtraForm) => void;
  onClose: () => void;
}) => (
  <Shell open={props.open} onClose={props.onClose}>
    <ExtraFormView {...props} />
  </Shell>
);

// ---- Cancel a night ---------------------------------------------------------------

const CancelForm = ({
  label,
  onCancel,
  onClose,
}: {
  label: string;
  onCancel: (note: string) => void;
  onClose: () => void;
}) => {
  const [note, setNote] = React.useState('');
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        onCancel(cleanNote(note));
        onClose();
      }}
    >
      <div>
        <DialogTitle>Cancel this night</DialogTitle>
        <DialogDescription>
          {label} will show as cancelled. Post outs already sent stay, and you
          can restore the night any time.
        </DialogDescription>
      </div>
      <Field
        label="Note (optional)"
        hint={`${note.length}/${CALENDAR_LIMITS.note}`}
      >
        <input
          className={fieldClass}
          value={note}
          maxLength={CALENDAR_LIMITS.note}
          autoFocus
          autoComplete="off"
          placeholder="Holiday, boss tuning…"
          onChange={(e) => setNote(e.target.value)}
        />
      </Field>
      <DialogFooter className="gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>
          Keep it
        </Button>
        <Button type="submit" variant="destructive" size="sm">
          Cancel night
        </Button>
      </DialogFooter>
    </form>
  );
};

export const CancelNightDialog = (props: {
  label: string | null;
  onCancel: (note: string) => void;
  onClose: () => void;
}) => (
  <Shell open={props.label !== null} onClose={props.onClose}>
    {props.label !== null && <CancelForm {...props} label={props.label} />}
  </Shell>
);
