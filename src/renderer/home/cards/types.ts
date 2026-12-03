import type { RendererVideo } from 'main/types';
import type { CalendarNight } from '../../logs/nightCalendar';
import type { GoTo } from '../../nav/goTo';
import type { Permissions } from '../../usePermissions';
import type { Language } from 'localisation/phrases';
import type { HomePull } from '../model';
import type { CardData } from '../useCardData';

/** What the Dashboard's server calls give Home (last 4 weeks of pulls). */
export type WeekData = { nights: CalendarNight[]; pulls: HomePull[] };

/** Everything a Home card may use. */
export type CardProps = {
  /** This tab is showing: cards fetch only then. */
  active: boolean;
  goTo: GoTo;
  permissions: Permissions | null;
  /** The signed-in Discord name ('' when signed out). */
  userName: string;
  /** Cloud sign-in state (so cards refetch when startup sign-in finishes). */
  signInState?: string;
  language: Language;
  week: CardData<WeekData>;
  videoState: RendererVideo[];
};

export type HomeCard = {
  id: string;
  /** A capability key the person needs; none = everyone. */
  needs?: string;
  Component: React.ComponentType<CardProps>;
};
