import type { DefensiveKind, PlanStatus } from './types';

export const REFRESH_MS = 30000;

// Seconds of video to show before a death or an assignment.
export const WATCH_LEAD_SECONDS = 10;
// Avoidable hits are short: start the video just before the hit.
export const HIT_LEAD_SECONDS = 4;
// Recordings and the report agree on the pull start within this.
export const VIDEO_MATCH_MS = 2 * 60 * 1000;

// [RoomFortyRecorder] Difficulty filter for the pull list (a heroic group
// raiding alongside the mythic one made the list confusing).
export const DIFFICULTY_NAME: Record<number, string> = {
  14: 'Normal',
  15: 'Heroic',
  16: 'Mythic',
  233: 'Mythic', // flex Mythic (Kith'ix)
  17: 'LFR',
};
export const DIFFICULTY_ORDER = ['Mythic', 'Heroic', 'Normal', 'LFR'];
export const DIFFICULTY_BADGE: Record<string, string> = {
  Mythic: 'text-mech-raid border-mech-raid/40 bg-mech-raid/10',
  Heroic: 'text-mech-debuff border-mech-debuff/40 bg-mech-debuff/10',
  Normal: 'text-success border-success-border/40 bg-success/10',
  LFR: 'text-blue-accent border-blue-accent-border/40 bg-blue-accent/10',
};
export const difficultyOf = (id: number) =>
  DIFFICULTY_NAME[id] ?? `Difficulty ${id}`;

export const STATUS_STYLE: Record<
  PlanStatus,
  { label: string; className: string }
> = {
  ontime: { label: 'On time', className: 'text-success' },
  late: { label: 'Late', className: 'text-warning' },
  early: { label: 'Early', className: 'text-warning' },
  missed: { label: 'Missed', className: 'text-error-text' },
  dead: { label: 'Died before it', className: 'text-foreground' },
};

export const KIND_LABEL: Record<DefensiveKind, string> = {
  personal: 'Personal',
  immunity: 'Immunity',
  external: 'External',
  raid: 'Raid',
  potion: 'Potion',
  healthstone: 'Healthstone',
  combatPotion: 'Combat potion',
};

export const KIND_STYLE: Record<DefensiveKind, string> = {
  personal: 'text-blue-accent',
  immunity: 'text-mech-debuff',
  external: 'text-success',
  raid: 'text-brand',
  potion: 'text-error-text',
  healthstone: 'text-cat-healing',
  combatPotion: 'text-warning',
};

export const SECONDARY_BUTTON =
  'inline-flex h-9 items-center gap-x-1.5 whitespace-nowrap rounded-lg border border-panel-line bg-panel-raised px-3 text-[13px] font-medium text-foreground-lighter shadow-control transition-colors hover:border-foreground/30 hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60 disabled:pointer-events-none disabled:opacity-50';

export const WATCH_LINK =
  'inline-flex items-center gap-x-1 whitespace-nowrap rounded-sm px-1 text-[13px] font-medium text-brand enabled:hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60 disabled:cursor-default disabled:opacity-40';

// Report sections share one card: a summary row, a row of muted column
// labels, then rows of 40 px (the Deaths list's look).
export const SECTION_CARD = 'surface-card overflow-hidden text-sm';

// A row of a section card (the whole row is the expand button).
export const SECTION_ROW =
  'flex min-h-10 w-full items-center gap-x-3 px-3 py-2 text-left hover:bg-panel-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand/60';

// A row inside an expanded section row: aligned with the Raider column
// (px-3 + the 14 px chevron + gap-x-3).
export const SECTION_SUBROW =
  'flex min-h-9 items-center gap-x-3 py-1 pl-[38px] pr-3';

// A time in a section: Inter with tabular numbers, like the Deaths list.
export const TIME_CELL = 'tabular-nums text-foreground';

// Neutral tag or time chip: colour is kept for meaning.
export const CHIP =
  'inline-flex items-center gap-x-1 rounded border border-panel-line bg-panel-raised px-2 py-0.5 text-[13px] tabular-nums text-foreground';
