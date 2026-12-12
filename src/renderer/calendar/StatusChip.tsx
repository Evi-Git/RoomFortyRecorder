// [RoomFortyRecorder] A signup status as a small chip (wave 4), the same
// colours everywhere: calendar, Home card, Setups badges.
import React from 'react';
import { cn } from '../components/utils';
import { ShownStatus, STATUS_LABEL } from './model';

export const STATUS_TONE: Record<ShownStatus, string> = {
  present: 'border-success-border bg-success/15 text-foreground-lighter',
  late: 'border-warning-border bg-warning/15 text-foreground-lighter',
  tentative:
    'border-blue-accent-border bg-blue-accent/15 text-foreground-lighter',
  standby: 'border-brand/60 bg-brand/10 text-foreground-lighter',
  absent: 'border-error-border bg-error/15 text-error-text',
  pending: 'border-panel-line bg-panel-deep text-foreground',
};

/** A dot in the status colour (for compact lists and the month grid). */
export const STATUS_DOT: Record<ShownStatus, string> = {
  present: 'bg-success',
  late: 'bg-warning',
  tentative: 'bg-blue-accent',
  standby: 'bg-brand',
  absent: 'bg-error',
  pending: 'bg-panel-line',
};

type Props = {
  status: ShownStatus;
  /** Shown after the label (e.g. "away"). */
  suffix?: string;
  className?: string;
  title?: string;
};

const StatusChip = ({ status, suffix, className, title }: Props) => (
  <span
    data-status={status}
    title={title}
    className={cn(
      'inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs leading-none',
      STATUS_TONE[status],
      className,
    )}
  >
    {STATUS_LABEL[status]}
    {suffix ? <span className="text-foreground">· {suffix}</span> : null}
  </span>
);

export default StatusChip;
