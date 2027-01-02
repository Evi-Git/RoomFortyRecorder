/**
 * [RoomFortyRecorder] Every place in the app you can go to, in one list.
 * The sidebar (layout A: grouped), Home and the Ctrl+K palette all read it,
 * so a page added here shows up in all three.
 *
 * Groups, top to bottom in the sidebar: Home on its own, then Raid (empty
 * until the cooldown planner and friends arrive; an empty group isn't
 * shown), Review, Media. `setup` items live in the sidebar's bottom icon
 * row, not in a group.
 */
import {
  ArrowBigUpDash,
  CalendarClock,
  CalendarDays,
  Castle,
  Clapperboard,
  ClipboardList,
  Cog,
  Gem,
  HardHat,
  Home,
  LucideIcon,
  Map as MapIcon,
  MonitorCog,
  Radio,
  ScrollText,
  ShieldCheck,
  Swords,
  Trophy,
  Tv,
  Users,
} from 'lucide-react';
import { Pages } from 'main/types';
import { Language } from 'localisation/phrases';
import { VideoCategory } from 'types/VideoCategory';
import {
  getLocaleCategoryLabel,
  getLocalePhrase,
} from 'localisation/translations';
import { Phrase } from 'localisation/phrases';
import { allows, Permissions } from '../usePermissions';
import { Where } from './goTo';

export type DestinationGroup = 'home' | 'raid' | 'review' | 'media' | 'setup';

export type Destination = {
  /** Stable id (palette "recently opened", tests, harness). */
  id: string;
  /** English name; `destinationLabel` gives the localised one. */
  label: string;
  group: DestinationGroup;
  icon: LucideIcon;
  /** Extra words the palette matches (lower case). */
  keywords: string[];
  /** A capability key the person needs, or 'owner'. None = everyone. */
  needs?: string;
  /** Only in the Ctrl+K palette (a tab of a page the sidebar already lists). */
  paletteOnly?: true;
  to: Where;
};

/** Sidebar group headings, in order. */
export const GROUPS: {
  id: Exclude<DestinationGroup, 'home' | 'setup'>;
  label: string;
}[] = [
  { id: 'raid', label: 'Raid' },
  { id: 'review', label: 'Review' },
  { id: 'media', label: 'Media' },
];

export const DESTINATIONS: Destination[] = [
  {
    id: 'home',
    label: 'Home',
    group: 'home',
    icon: Home,
    keywords: ['your week', 'start', 'landing'],
    to: { page: Pages.Home },
  },
  {
    id: 'plans',
    label: 'Cooldown plans',
    group: 'raid',
    icon: CalendarClock,
    keywords: [
      'cooldowns',
      'cd plan',
      'assignments',
      'nsrt',
      'note',
      'wowutils',
      'my assignments',
    ],
    needs: 'planView',
    to: { page: Pages.Plans },
  },
  {
    id: 'board',
    label: 'Strategy',
    group: 'raid',
    icon: MapIcon,
    keywords: [
      'strategy',
      'board',
      'guide',
      'raid plan',
      'raidplan',
      'map',
      'positions',
      'assignments',
      'my jobs',
      'tactics',
    ],
    needs: 'planView',
    to: { page: Pages.Board },
  },
  {
    id: 'plans-auras',
    label: 'Aura sounds',
    group: 'raid',
    icon: CalendarClock,
    keywords: ['auras', 'debuff sound', 'private aura', 'alerts'],
    needs: 'planView',
    paletteOnly: true,
    to: { page: Pages.Plans, target: { view: 'auras' } },
  },
  {
    id: 'roster',
    label: 'Roster',
    group: 'raid',
    icon: Users,
    keywords: ['raid team', 'team', 'players', 'mains', 'alts', 'roster'],
    needs: 'rosterView',
    to: { page: Pages.Roster },
  },
  {
    id: 'roster-team',
    label: 'Raid team',
    group: 'raid',
    icon: Users,
    keywords: ['team', 'players', 'mains', 'alts', 'roster'],
    needs: 'rosterView',
    paletteOnly: true,
    to: { page: Pages.Roster, target: { tab: 'team' } },
  },
  {
    id: 'roster-setups',
    label: 'Setups',
    group: 'raid',
    icon: Users,
    keywords: [
      'setup',
      'comp',
      'autocomp',
      'bench',
      'who is in',
      'roster setups',
    ],
    needs: 'rosterView',
    paletteOnly: true,
    to: { page: Pages.Roster, target: { tab: 'setups' } },
  },
  {
    id: 'roster-report',
    label: 'Team report',
    group: 'raid',
    icon: Users,
    keywords: [
      'audit',
      'raid team report',
      'gear',
      'enchants',
      'gems',
      'item level',
      'ilvl',
      'vault',
      'mythic+',
      'rating',
    ],
    needs: 'rosterView',
    paletteOnly: true,
    to: { page: Pages.Roster, target: { tab: 'report' } },
  },
  // Wave 4: the calendar (calendar/*)
  {
    id: 'calendar',
    label: 'Calendar',
    group: 'raid',
    icon: CalendarDays,
    keywords: [
      'raid nights',
      'schedule',
      'post out',
      'signups',
      'sign up',
      'rsvp',
      'absent',
      'late',
      'time away',
      'vacation',
    ],
    needs: 'calendarView',
    to: { page: Pages.Calendar },
  },
  {
    id: 'calendar-attendance',
    label: 'Attendance',
    group: 'raid',
    icon: CalendarDays,
    keywords: ['attendance', 'no-show', 'who showed up', 'benched', 'calendar'],
    needs: 'calendarView',
    paletteOnly: true,
    to: { page: Pages.Calendar, target: { tab: 'attendance' } },
  },
  {
    id: 'calendar-schedule',
    label: 'Raid schedule',
    group: 'raid',
    icon: CalendarDays,
    keywords: [
      'raid days',
      'raid times',
      'cancel raid',
      'extra night',
      'time zone',
    ],
    needs: 'calendarEdit',
    paletteOnly: true,
    to: { page: Pages.Calendar, target: { tab: 'schedule' } },
  },
  // Wave 5: loot (loot/*)
  {
    id: 'loot',
    label: 'Loot',
    group: 'raid',
    icon: Gem,
    keywords: [
      'wishlist',
      'bis',
      'best in slot',
      'droptimizer',
      'raidbots',
      'sims',
      'qe live',
      'upgrades',
      'gear',
    ],
    needs: 'lootView',
    to: { page: Pages.Loot },
  },
  {
    id: 'loot-ledger',
    label: 'Loot ledger',
    group: 'raid',
    icon: Gem,
    keywords: [
      'loot history',
      'rclootcouncil',
      'rclc',
      'who got',
      'awarded',
      'bonus roll',
    ],
    needs: 'lootView',
    paletteOnly: true,
    to: { page: Pages.Loot, target: { tab: 'ledger' } },
  },
  {
    id: 'loot-team',
    label: 'Team loot',
    group: 'raid',
    icon: Gem,
    keywords: ['team wishlists', 'who needs', 'boss loot', 'loot council'],
    needs: 'lootEdit',
    paletteOnly: true,
    to: { page: Pages.Loot, target: { tab: 'team' } },
  },
  {
    id: 'loot-settings',
    label: 'Loot settings',
    group: 'raid',
    icon: Gem,
    keywords: ['season', 'raids', 'responses', 'tracked contents'],
    needs: 'lootEdit',
    paletteOnly: true,
    to: { page: Pages.Loot, target: { tab: 'settings' } },
  },
  {
    id: 'dashboard',
    label: 'Dashboard',
    group: 'review',
    icon: ClipboardList,
    keywords: ['pulls', 'wipes', 'night', 'report', 'pull desk'],
    needs: 'analysisView',
    to: { page: Pages.PullDesk },
  },
  {
    id: 'logs',
    label: 'Logs',
    group: 'review',
    icon: ScrollText,
    keywords: ['meters', 'damage', 'healing', 'casts', 'analyze'],
    needs: 'analysisView',
    to: { page: Pages.Logs },
  },
  {
    id: 'toplogs',
    label: 'Top logs',
    group: 'review',
    icon: Trophy,
    keywords: ['rankings', 'warcraft logs', 'time trial', 'best'],
    needs: 'analysisView',
    to: { page: Pages.TopLogs },
  },
  {
    id: 'raids',
    label: 'Raids',
    group: 'media',
    icon: Swords,
    keywords: ['recordings', 'videos', 'raid videos'],
    to: { category: VideoCategory.Raids },
  },
  {
    id: 'mythicplus',
    label: 'Mythic+',
    group: 'media',
    icon: Castle,
    keywords: ['recordings', 'videos', 'dungeons', 'keys', 'm+'],
    to: { category: VideoCategory.MythicPlus },
  },
  {
    id: 'clips',
    label: 'Clips',
    group: 'media',
    icon: Clapperboard,
    keywords: ['recordings', 'videos', 'clip'],
    to: { category: VideoCategory.Clips },
  },
  {
    id: 'manual',
    label: 'Manual',
    group: 'media',
    icon: HardHat,
    keywords: ['recordings', 'videos', 'manual recording'],
    to: { category: VideoCategory.Manual },
  },
  {
    id: 'instantreplay',
    label: 'Instant replay',
    group: 'media',
    icon: Radio,
    keywords: ['replay', 'buffer'],
    to: { page: Pages.InstantReplay },
  },
  {
    id: 'live',
    label: 'Watch live',
    group: 'media',
    icon: Tv,
    keywords: ['stream', 'live', 'watch'],
    needs: 'liveWatch',
    to: { page: Pages.Live },
  },
  {
    id: 'settings',
    label: 'Settings',
    group: 'setup',
    icon: Cog,
    keywords: ['options', 'preferences', 'config'],
    to: { page: Pages.Settings },
  },
  {
    id: 'scene',
    label: 'Scene',
    group: 'setup',
    icon: MonitorCog,
    keywords: ['obs', 'capture', 'video source', 'overlay', 'chat'],
    to: { page: Pages.SceneEditor },
  },
  {
    id: 'admin',
    label: 'Admin',
    group: 'setup',
    icon: ShieldCheck,
    keywords: ['members', 'permissions', 'ranks', 'roles', 'activity'],
    needs: 'owner',
    to: { page: Pages.Admin },
  },
  {
    id: 'updates',
    label: 'Updates',
    group: 'setup',
    icon: ArrowBigUpDash,
    keywords: [
      'update',
      'check for updates',
      'version',
      'restart',
      'addon',
      'server',
    ],
    to: { page: Pages.Updates },
  },
];

/** May this person see the destination? (Unknown permissions = yes, as `allows`.) */
export const canSee = (d: Destination, p: Permissions | null) => {
  if (!d.needs) return true;
  if (d.needs === 'owner') return Boolean(p?.owner);
  return allows(p, d.needs);
};

export const visibleDestinations = (p: Permissions | null) =>
  DESTINATIONS.filter((d) => canSee(d, p));

export const destinationById = (id: string) =>
  DESTINATIONS.find((d) => d.id === id);

/** The name as the app shows it in the chosen language. */
export const destinationLabel = (d: Destination, language: Language) => {
  if ('category' in d.to)
    return getLocaleCategoryLabel(language, d.to.category);
  switch (d.id) {
    case 'settings':
      return getLocalePhrase(language, Phrase.GeneralButtonText);
    case 'scene':
      return getLocalePhrase(language, Phrase.SceneButtonText);
    case 'instantreplay':
      return getLocalePhrase(language, Phrase.InstantReplayLabel);
    default:
      return d.label;
  }
};

/** The page a tab is on, as a destination id (for "current" highlighting). */
export const destinationIdOf = (page: Pages, category: VideoCategory) => {
  const found = DESTINATIONS.find((d) =>
    'category' in d.to
      ? page === Pages.None && d.to.category === category
      : d.to.page === page,
  );
  return found?.id;
};
