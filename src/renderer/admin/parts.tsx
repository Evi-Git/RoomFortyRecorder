import React from 'react';
import { LiveStatus } from '../liveEvents';
import { cn } from '../components/utils';
import type { Bucket } from './model';

/**
 * [RoomFortyRecorder] Small shared pieces of the Admin tabs: cards, chips,
 * the online dot and the live indicator.
 */

export const roleColor = (color: number) =>
  color ? `#${color.toString(16).padStart(6, '0')}` : 'hsl(30 8% 55%)';

// The Logs tables' look: a rounded box, a header row that stays in view.
export const TABLE_BOX =
  'overflow-auto max-h-[62vh] rounded-lg border border-panel-line bg-panel-deep';
export const TH =
  'sticky top-0 z-10 h-9 bg-panel-deep px-3 text-[13px] font-normal text-foreground whitespace-nowrap';

/** Text field in the settings look (search, names). */
export const FIELD =
  'h-9 rounded-lg border border-panel-line bg-walnut px-3 text-sm text-foreground-lighter placeholder:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60 disabled:opacity-50';

export const Card = ({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: React.ReactNode;
  children: React.ReactNode;
}) => (
  <section className="flex flex-col gap-2.5">
    <div className="flex min-h-9 flex-wrap items-center gap-x-2">
      <h2 className="font-display text-lg font-bold text-foreground-lighter">
        {title}
      </h2>
      {aside && <div className="ml-auto flex items-center gap-2">{aside}</div>}
    </div>
    <div className="flex flex-col gap-y-3 rounded-lg border border-panel-line bg-panel p-[18px]">
      {children}
    </div>
  </section>
);

const PILL =
  'inline-flex h-[22px] items-center whitespace-nowrap rounded-full border px-2 text-xs font-semibold';

export const OwnerChip = () => (
  <span className={cn(PILL, 'border-brand/50 text-brand')}>Owner</span>
);

export const RankChip = ({ bucket }: { bucket: Pick<Bucket, 'name'> }) => (
  <span
    className={cn(
      PILL,
      'border-panel-line bg-panel-raised font-medium text-foreground-lighter',
    )}
  >
    {bucket.name}
  </span>
);

export const WarnChip = ({ children }: { children: React.ReactNode }) => (
  <span className={cn(PILL, 'border-warning-border text-warning')}>
    {children}
  </span>
);

export const NeutralChip = ({
  children,
  title,
}: {
  children: React.ReactNode;
  title?: string;
}) => (
  <span
    title={title}
    className={cn(PILL, 'border-panel-line font-medium text-foreground')}
  >
    {children}
  </span>
);

/** Green when online; nothing when offline (the label is for screen readers). */
export const OnlineDot = ({ online }: { online: boolean | undefined }) => (
  <span
    role="img"
    aria-label={online ? 'Online' : 'Offline'}
    className="inline-flex h-4 w-4 items-center justify-center"
  >
    {online ? (
      <span className="h-2 w-2 rounded-full bg-success" />
    ) : (
      <span className="h-2 w-2 rounded-full border border-panel-line" />
    )}
  </span>
);

/** "Live" / "Reconnecting…" from the live channel; nothing without one. */
export const LiveBadge = ({ live }: { live: LiveStatus | null }) => {
  if (!live || live.state === 'off') return null;
  const open = live.state === 'open';
  return (
    <span
      role="status"
      className={cn(
        'inline-flex items-center gap-x-1.5 text-xs',
        open ? 'text-foreground' : 'text-warning',
      )}
    >
      <span
        aria-hidden
        className={cn(
          'h-2 w-2 rounded-full',
          open ? 'bg-success' : 'animate-pulse bg-warning',
        )}
      />
      {open ? 'Live' : 'Reconnecting…'}
    </span>
  );
};
