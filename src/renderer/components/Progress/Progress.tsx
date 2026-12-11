import * as React from 'react';

import { cn } from '../utils';

/**
 * [RoomFortyRecorder] Motion & loading bars (Atmospheric Glass v2.0 §6,
 * theme/motion.css). `Progress` is the determinate bar (6px by default;
 * `sheen` adds the travelling highlight while work is running). `GlideBar`
 * is the quiet indeterminate bar for queued or unknown-length work.
 * `ProgressRing` is the circular form (sidebar upload widget).
 */
type ProgressProps = React.HTMLAttributes<HTMLDivElement> & {
  /** 0–100 (clamped). */
  value?: number | null;
  /** Travelling specular sheen on the fill (hidden with reduced motion). */
  sheen?: boolean;
};

/**
 * Plain divs, not Radix Progress: Radix sets `data-state="loading"` on any
 * bar below 100%, which reads as "page still loading" to harness waits
 * (a disk-usage meter at 36% is not loading).
 */
const Progress = React.forwardRef<HTMLDivElement, ProgressProps>(
  ({ className, value, sheen = false, ...props }, ref) => {
    const pct = Math.max(0, Math.min(100, value || 0));
    return (
      <div
        ref={ref}
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pct)}
        className={cn('ag-progress', className)}
        {...props}
      >
        <div
          className={cn('ag-progress-fill', sheen && 'ag-sheen')}
          style={{ transform: `translateX(-${100 - pct}%)` }}
        />
      </div>
    );
  },
);
Progress.displayName = 'Progress';

/** Indeterminate: a soft accent glide (a still 35% bar with reduced motion). */
export const GlideBar = ({
  className,
  label = 'Working',
}: {
  className?: string;
  /** Accessible name; the bar itself is silent. */
  label?: string;
}) => (
  <div
    role="progressbar"
    aria-label={label}
    aria-busy="true"
    className={cn('ag-glide', className)}
  >
    <div className="ag-glide-bar" />
  </div>
);

/** Circular determinate progress (0–100), e.g. the collapsed upload widget. */
export const ProgressRing = ({
  value,
  size = 40,
  stroke = 3,
  className,
  children,
  label = 'Progress',
}: React.PropsWithChildren<{
  value: number;
  size?: number;
  stroke?: number;
  className?: string;
  label?: string;
}>) => {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, value || 0));
  return (
    <span
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct)}
      className={cn(
        'relative inline-grid shrink-0 place-items-center',
        className,
      )}
      style={{ width: size, height: size }}
    >
      <svg className="ag-ring" width={size} height={size} aria-hidden>
        <circle
          className="ag-ring-track"
          cx={size / 2}
          cy={size / 2}
          r={r}
          strokeWidth={stroke}
        />
        <circle
          className="ag-ring-fill"
          cx={size / 2}
          cy={size / 2}
          r={r}
          strokeWidth={stroke}
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct / 100)}
        />
      </svg>
      {children && (
        <span className="absolute inset-0 grid place-items-center text-foreground-lighter">
          {children}
        </span>
      )}
    </span>
  );
};

export default Progress;
