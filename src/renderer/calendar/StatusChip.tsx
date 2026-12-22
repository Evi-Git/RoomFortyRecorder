// [RoomFortyRecorder] In / Late / Out as a small chip, the same colours
// everywhere: calendar, Home card, Setups badges.
import React from 'react';
import { cn } from '../components/utils';
import { Posted, POSTED_LABEL } from './model';

export const POSTED_TONE: Record<Posted, string> = {
  in: 'border-success-border bg-success/15 text-foreground-lighter',
  late: 'border-warning-border bg-warning/15 text-foreground-lighter',
  out: 'border-error-border bg-error/15 text-error-text',
};

/** A dot in the same colour (for compact lists and the month grid). */
export const POSTED_DOT: Record<Posted, string> = {
  in: 'bg-success',
  late: 'bg-warning',
  out: 'bg-error',
};

type Props = {
  posted: Posted;
  /** Words instead of "In" / "Late" / "Out". */
  label?: string;
  /** Shown after the label (e.g. "away"). */
  suffix?: string;
  className?: string;
  title?: string;
};

const StatusChip = ({ posted, label, suffix, className, title }: Props) => (
  <span
    data-status={posted}
    title={title}
    className={cn(
      'inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs leading-none',
      POSTED_TONE[posted],
      className,
    )}
  >
    {label ?? POSTED_LABEL[posted]}
    {suffix ? <span className="text-foreground">· {suffix}</span> : null}
  </span>
);

export default StatusChip;
