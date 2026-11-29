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
  Mythic: 'text-orange-300 border-orange-300/40',
  Heroic: 'text-purple-300 border-purple-300/40',
  Normal: 'text-green-300 border-green-300/40',
  LFR: 'text-sky-300 border-sky-300/40',
};
export const difficultyOf = (id: number) =>
  DIFFICULTY_NAME[id] ?? `Difficulty ${id}`;
export const DIFFICULTY_KEY = 'rf-pulldesk-difficulty';

export const STATUS_STYLE: Record<
  PlanStatus,
  { label: string; className: string }
> = {
  ontime: { label: 'On time', className: 'text-green-400' },
  late: { label: 'Late', className: 'text-yellow-400' },
  early: { label: 'Early', className: 'text-yellow-400' },
  missed: { label: 'Missed', className: 'text-red-400' },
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
  personal: 'text-sky-300',
  immunity: 'text-purple-300',
  external: 'text-green-300',
  raid: 'text-brand-soft',
  potion: 'text-red-300',
  healthstone: 'text-emerald-300',
  combatPotion: 'text-amber-300',
};

export const SECONDARY_BUTTON =
  'inline-flex h-9 items-center gap-x-1.5 whitespace-nowrap rounded-lg border border-panel-line bg-panel-line px-3 text-[13px] font-medium text-foreground-lighter transition-colors hover:bg-panel-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60 disabled:pointer-events-none disabled:opacity-50';

export const WATCH_LINK =
  'inline-flex items-center gap-x-1 whitespace-nowrap rounded-sm px-1 text-[13px] font-medium text-brand enabled:hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60 disabled:cursor-default disabled:opacity-40';

// Report sections share one card with a header row of muted labels.
export const SECTION_CARD =
  'overflow-hidden rounded-lg border border-panel-line bg-panel text-sm';
