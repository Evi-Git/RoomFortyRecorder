import { cn } from '../utils';

/**
 * [RoomFortyRecorder] The one loading spinner (Atmospheric Glass v2.0 §6,
 * theme/motion.css): a 1.5px arc, 14px next to calm static text or 20px on
 * its own. Never pair it with pulsing text. Takes `currentColor` (the
 * colorway accent by default); with reduced motion it rests as a still arc.
 * No `data-state`: it also marks long-lived busy states (recording finishing,
 * updater), which harness waits must not block on. Page loads use
 * `LoadingState` / skeletons (components/States).
 */
type SpinnerProps = {
  /** 14 inline next to text, 20 standalone. */
  size?: 14 | 20;
  /** Calm text shown beside it (also the accessible name). */
  label?: string;
  /**
   * Icon-slot use (inside a button, a status dot, next to text that already
   * says what's happening): hidden from assistive tech, no extra live region.
   */
  decorative?: boolean;
  className?: string;
};

export default function Spinner({
  size = 20,
  label,
  decorative = false,
  className = '',
}: SpinnerProps) {
  const silent = Boolean(label) || decorative;
  const svg = (
    <svg
      className={cn('ag-spinner text-brand', !label && className)}
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      strokeWidth={size === 14 ? 2.1 : 1.5}
      aria-hidden={silent ? true : undefined}
      role={silent ? undefined : 'status'}
      aria-label={silent ? undefined : 'Loading'}
    >
      <circle className="ag-spinner-track" cx="10" cy="10" r="8" />
      {/* A quarter-plus arc of the r=8 circle (circumference ≈ 50.3). */}
      <circle
        className="ag-spinner-arc"
        cx="10"
        cy="10"
        r="8"
        strokeDasharray="14 50.3"
      />
    </svg>
  );
  if (!label) return svg;
  return (
    <span
      role="status"
      className={cn('inline-flex items-center gap-x-2 text-sm', className)}
    >
      {svg}
      <span className="text-foreground">{label}</span>
    </span>
  );
}
