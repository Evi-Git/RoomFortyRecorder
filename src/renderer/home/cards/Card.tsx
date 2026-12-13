/**
 * [RoomFortyRecorder] The shell every Home card uses (section, serif title,
 * brass link top-right) and the loading / error looks, so a later card is
 * one component and one line in cards/index.ts.
 */
import React from 'react';
import { useScopedIds } from '../../components/SettingsCard/SettingsCard';
import type { GoTo, Where } from '../../nav/goTo';
import { ErrorState, Skeleton } from '../../components/States/States';
import { cn } from '../../components/utils';

export const FOCUS =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60';

/** An accent text link that goes somewhere; Ctrl/Cmd-click and middle-click open a new tab. */
export const GoLink = ({
  goTo,
  to,
  children,
  label,
  className,
}: {
  goTo: GoTo;
  to: Where;
  children: React.ReactNode;
  /** Screen-reader name when the visible text alone is vague. */
  label?: string;
  className?: string;
}) => (
  <button
    type="button"
    aria-label={label}
    onClick={(e) => goTo(to, { newTab: e.ctrlKey || e.metaKey })}
    onAuxClick={(e) => {
      if (e.button === 1) goTo(to, { newTab: true });
    }}
    className={cn(
      'rounded-sm text-[13px] font-medium text-brand hover:underline',
      FOCUS,
      className,
    )}
  >
    {children}
  </button>
);

export const Card = ({
  id,
  title,
  link,
  children,
}: {
  id: string;
  title: string;
  link?: React.ReactNode;
  children: React.ReactNode;
}) => {
  // Unique even with two Home tabs mounted.
  const scoped = useScopedIds();
  return (
    <section
      aria-labelledby={scoped(`card-${id}`)}
      data-card={id}
      className="surface-card flex flex-col gap-y-3.5 p-5"
    >
      <div className="flex items-baseline justify-between gap-x-3">
        <h2
          id={scoped(`card-${id}`)}
          className="m-0 font-display text-[17px] font-semibold tracking-[-0.015em] leading-tight text-foreground-lighter"
        >
          {title}
        </h2>
        {link}
      </div>
      {children}
    </section>
  );
};

export const CardLoading = () => (
  <div className="flex flex-col gap-y-2" data-state="loading">
    <Skeleton className="h-8 w-full" />
    <Skeleton className="h-8 w-3/4" />
  </div>
);

export const CardError = ({
  error,
  what,
  onRetry,
}: {
  error: string;
  what: string;
  onRetry: () => void;
}) => <ErrorState error={error} what={what} onRetry={onRetry} compact />;
