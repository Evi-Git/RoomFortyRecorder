// [RoomFortyRecorder] Calendar, Schedule tab: small form fields shared by
// the dialogs (wave 4): a day picker, a 24-hour time box with its 12-hour
// hint, the difficulty select and a date box.
import React from 'react';
import { Button } from '../../components/Button/Button';
import { cn } from '../../components/utils';
import { SimpleSelect } from '../../components/Select/SimpleSelect';
import { useScopedIds } from '../../components/SettingsCard/SettingsCard';
import { fieldClass } from '../../roster/team/look';
import { Schedule } from '../model';
import {
  DAY_SHORT,
  DIFFICULTY_CHOICES,
  endsNextDay,
  hint12,
  WEEK_ORDER,
} from './logic';

export const Field = ({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: React.ReactNode;
  children: React.ReactNode;
}) => (
  <label className="grid gap-1 text-xs text-foreground">
    <span>{label}</span>
    {children}
    {hint ? <span className="text-[11px]">{hint}</span> : null}
  </label>
);

/** Shown when someone else changed the schedule an open dialog is about. */
export const StaleNotice = ({ onReload }: { onReload: () => void }) => (
  <div
    role="status"
    className="flex items-center justify-between gap-3 rounded-md border border-warning-border bg-panel px-3 py-1.5 text-sm text-warning"
  >
    This schedule was changed meanwhile
    <Button type="button" size="xs" variant="outline" onClick={onReload}>
      Reload
    </Button>
  </div>
);

export const DayPicker = ({
  days,
  onChange,
}: {
  days: number[];
  onChange: (days: number[]) => void;
}) => (
  <fieldset className="m-0 grid gap-1 border-0 p-0">
    <legend className="mb-1 p-0 text-xs text-foreground">Days</legend>
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Days">
      {WEEK_ORDER.map((d) => {
        const on = days.includes(d);
        return (
          <button
            key={d}
            type="button"
            role="checkbox"
            aria-checked={on}
            onClick={() =>
              onChange(on ? days.filter((x) => x !== d) : [...days, d])
            }
            className={cn(
              'h-8 w-12 rounded-md border text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand',
              on
                ? 'border-brand bg-panel-raised text-foreground-lighter'
                : 'border-panel-line text-foreground hover:text-foreground-lighter',
            )}
          >
            {DAY_SHORT[d]}
          </button>
        );
      })}
    </div>
  </fieldset>
);

export const TimeField = ({
  label,
  value,
  onChange,
  nextDayOf,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  /** For an end time: the start, to say "next day". */
  nextDayOf?: string;
}) => {
  const hint = hint12(value);
  const next = nextDayOf !== undefined && endsNextDay(nextDayOf, value);
  return (
    <Field
      label={label}
      hint={
        value && !hint
          ? 'Use 24-hour hh:mm, like 20:00'
          : `${hint}${next ? ' (the next day)' : ''}`
      }
    >
      <input
        className={cn(fieldClass, 'w-28 tabular-nums')}
        value={value}
        placeholder="20:00"
        maxLength={5}
        inputMode="numeric"
        autoComplete="off"
        onChange={(e) => onChange(e.target.value.trim())}
      />
    </Field>
  );
};

export const DateField = ({
  label,
  value,
  onChange,
  hint,
  min,
  max,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: React.ReactNode;
  min?: string;
  max?: string;
}) => (
  <Field label={label} hint={hint}>
    <input
      type="date"
      className={cn(fieldClass, 'w-40 [color-scheme:dark]')}
      value={value}
      min={min}
      max={max}
      onChange={(e) => onChange(e.target.value)}
    />
  </Field>
);

export const DifficultyField = ({
  value,
  onChange,
}: {
  value: Schedule['difficultyId'];
  onChange: (v: Schedule['difficultyId']) => void;
}) => {
  const id = useScopedIds();
  return (
    <div className="grid gap-1 text-xs text-foreground">
      <span id={id('difficulty-label')}>Difficulty</span>
      <SimpleSelect
        aria-label="Difficulty"
        value={String(value)}
        onChange={(v) => onChange(Number(v) as Schedule['difficultyId'])}
        options={DIFFICULTY_CHOICES.map((d) => ({
          value: String(d.id),
          label: d.label,
        }))}
        className="h-8 w-32 rounded-md bg-panel-raised"
      />
    </div>
  );
};

export const TitleField = ({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) => (
  <Field label="Title (optional)" hint={`${value.trim().length}/40`}>
    <input
      className={fieldClass}
      value={value}
      maxLength={40}
      autoComplete="off"
      placeholder="Mythic"
      onChange={(e) => onChange(e.target.value)}
    />
  </Field>
);
