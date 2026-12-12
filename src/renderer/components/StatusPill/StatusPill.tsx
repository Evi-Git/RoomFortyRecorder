import React from 'react';
import { cn } from '../utils';

/**
 * [RoomFortyRecorder] Atmospheric Glass v2.0 status pill (`rounded-full`):
 * one shared pill grammar for kill/timed/depleted results, admin badges,
 * schedule flags, and neutral tags. Every tone uses colorway-aware semantic
 * tokens tuned for >= 4.5:1 contrast across all 8 dark and light colorways.
 */

export type StatusPillTone =
  | 'neutral'
  | 'surface'
  | 'brand'
  | 'success'
  | 'warning'
  | 'error'
  | 'info';

const TONE_CLASS: Record<StatusPillTone, string> = {
  neutral: 'border-panel-line bg-transparent text-foreground font-medium',
  surface:
    'border-panel-line bg-panel-raised text-foreground-lighter font-medium',
  brand: 'border-brand/50 bg-brand/10 text-foreground-lighter font-semibold',
  success: 'border-success-border/60 bg-success/10 text-success font-semibold',
  warning: 'border-warning-border/60 bg-warning/10 text-warning font-semibold',
  error: 'border-error-border/60 bg-error/10 text-error-text font-semibold',
  info: 'border-blue-accent-border/60 bg-blue-accent/10 text-blue-accent font-semibold',
};

const DOT_CLASS: Record<StatusPillTone, string> = {
  neutral: 'bg-foreground',
  surface: 'bg-foreground-lighter',
  brand: 'bg-brand',
  success: 'bg-success',
  warning: 'bg-warning',
  error: 'bg-error-text',
  info: 'bg-blue-accent',
};

const SIZE_CLASS = {
  xs: 'h-5 px-2 text-[11px]',
  sm: 'h-[22px] px-2.5 text-xs',
} as const;

export type StatusPillProps = React.HTMLAttributes<HTMLSpanElement> & {
  tone?: StatusPillTone;
  size?: keyof typeof SIZE_CLASS;
  dot?: boolean;
};

export const StatusPill = ({
  tone = 'neutral',
  size = 'sm',
  dot = false,
  className,
  children,
  ...rest
}: StatusPillProps) => (
  <span
    className={cn(
      'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border leading-none',
      SIZE_CLASS[size],
      TONE_CLASS[tone],
      className,
    )}
    {...rest}
  >
    {dot && (
      <span
        aria-hidden="true"
        className={cn('h-1.5 w-1.5 shrink-0 rounded-full', DOT_CLASS[tone])}
      />
    )}
    {children}
  </span>
);

export default StatusPill;
