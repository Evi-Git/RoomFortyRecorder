import React from 'react';
import { AlertTriangle, Copy, RotateCcw } from 'lucide-react';
import { friendlyError } from '../../friendlyError';
import { cn } from '../utils';
import Spinner from '../Spinner/Spinner';

/**
 * [RoomFortyRecorder] One look for "it's loading", "there's nothing here"
 * and "it went wrong" across pages. Each sets `data-state` so tests and
 * agents can wait on it.
 */

/**
 * A placeholder in the shape of what's coming (keeps the layout still), with
 * the low-contrast shimmer sweep (theme/motion.css; flat with reduced motion).
 * Opaque on purpose: skeletons are data surfaces, never glass.
 */
export const Skeleton = ({ className }: { className?: string }) => (
  <div data-state="loading" className={cn('ag-shimmer', className)} />
);

const Shim = ({ className }: { className?: string }) => (
  <div className={cn('ag-shimmer', className)} />
);

const ROW_KEYS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

/** Rows of a data table (meters, members, ledger...). */
export const TableSkeleton = ({
  rows = 6,
  className,
}: {
  rows?: number;
  className?: string;
}) => (
  <div
    data-state="loading"
    aria-hidden
    className={cn(
      'rounded-md border border-panel-line bg-panel px-3.5 py-1.5',
      className,
    )}
  >
    {ROW_KEYS.slice(0, rows).map((k, i) => (
      <div
        key={k}
        className="grid grid-cols-[24px_1.2fr_74px_0.7fr_0.7fr] items-center gap-x-2.5 border-b border-panel-line py-[7px] last:border-b-0"
      >
        <Shim className="h-5 w-5 rounded-full" />
        <Shim className={cn('h-2.5', i % 2 ? 'w-3/5' : 'w-4/5')} />
        <Shim className="h-2.5 w-full" />
        <Shim className="h-2.5 w-4/5" />
        <Shim className="h-2.5 w-3/5" />
      </div>
    ))}
  </div>
);

/** A grid of cards (videos, home cards, analysis panels). */
export const CardGridSkeleton = ({
  cards = 3,
  className,
}: {
  cards?: number;
  className?: string;
}) => (
  <div
    data-state="loading"
    aria-hidden
    className={cn('grid grid-cols-1 gap-2.5 sm:grid-cols-3', className)}
  >
    {ROW_KEYS.slice(0, cards).map((k) => (
      <div
        key={k}
        className="flex flex-col gap-y-2 rounded-[10px] border border-panel-line bg-panel p-2"
      >
        <Shim className="aspect-video w-full" />
        <Shim className="h-2.5 w-3/4" />
        <Shim className="h-2 w-1/2" />
      </div>
    ))}
  </div>
);

/** Lanes of a timeline (boss timeline, cooldown planner). */
export const TimelineSkeleton = ({
  lanes = 4,
  className,
}: {
  lanes?: number;
  className?: string;
}) => (
  <div
    data-state="loading"
    aria-hidden
    className={cn(
      'flex flex-col gap-y-2 rounded-md border border-panel-line bg-panel p-3.5',
      className,
    )}
  >
    {ROW_KEYS.slice(0, lanes).map((k, i) => (
      <div
        key={k}
        className="grid grid-cols-[64px_minmax(0,1fr)] items-center gap-x-2.5"
      >
        <Shim className="h-2.5 w-full" />
        <div className="relative h-[18px] overflow-hidden rounded-md border border-panel-line bg-panel-deep">
          {/* Staggered blocks so lanes don't line up like a table. */}
          <div
            className="absolute top-[3px] bottom-[3px] ag-shimmer rounded"
            style={{ left: `${8 + i * 13}%`, width: `${18 + (i % 2) * 10}%` }}
          />
        </div>
      </div>
    ))}
  </div>
);

export type LoadingShape = 'block' | 'table' | 'cards' | 'timeline';

/**
 * The page-level "it's loading": a 14px spinner beside calm text, then a
 * skeleton shaped like what's coming.
 */
export const LoadingState = ({
  label,
  shape = 'block',
}: {
  label: string;
  shape?: LoadingShape;
}) => (
  <div className="flex flex-col gap-y-2.5" data-state="loading">
    <Spinner size={14} label={label} />
    {shape === 'table' && <TableSkeleton />}
    {shape === 'cards' && <CardGridSkeleton />}
    {shape === 'timeline' && <TimelineSkeleton />}
    {shape === 'block' && (
      <>
        <Skeleton className="h-8 w-[420px] max-w-full" />
        <Skeleton className="h-40 w-full" />
      </>
    )}
  </div>
);

export const EmptyState = ({
  children,
  action,
}: React.PropsWithChildren<{ action?: React.ReactNode }>) => (
  <div
    className="flex items-center gap-x-3 text-sm text-foreground"
    data-state="empty"
  >
    <span>{children}</span>
    {action}
  </div>
);

/**
 * A friendly line for the error, Try again when there's something to retry,
 * and Copy details with the raw text for a bug report.
 */
export const ErrorState = ({
  error,
  what,
  onRetry,
  compact = false,
  message,
}: {
  /** The raw error text (from the server, the network...). */
  error: string;
  /** What failed, e.g. "Couldn't load this night". */
  what?: string;
  onRetry?: () => void;
  compact?: boolean;
  /** Replaces the friendly line when the caller knows better (the raw text stays under Copy details). */
  message?: string;
}) => {
  const [copied, setCopied] = React.useState(false);
  const friendly = message ?? friendlyError(error);
  const copy = () => {
    navigator.clipboard
      ?.writeText(error)
      .then(() => setCopied(true))
      .catch(() => {});
  };
  return (
    <div
      role="alert"
      data-state="failed"
      className={cn(
        'flex flex-wrap items-center gap-x-3 gap-y-1 text-sm',
        !compact &&
          'rounded-md border border-error-border bg-error/15 px-3 py-2',
      )}
    >
      <AlertTriangle size={15} className="text-error-text shrink-0" />
      <span className="text-foreground-lighter">
        {what ? `${what}: ` : ''}
        <span className="text-foreground">{friendly}</span>
      </span>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="flex items-center gap-x-1 text-xs text-brand hover:underline"
        >
          <RotateCcw size={12} /> Try again
        </button>
      )}
      {friendly !== error && (
        <button
          type="button"
          onClick={copy}
          title={error}
          className="flex items-center gap-x-1 text-xs text-foreground hover:text-foreground-lighter"
        >
          <Copy size={12} /> {copied ? 'Copied' : 'Copy details'}
        </button>
      )}
    </div>
  );
};
