/**
 * [RoomFortyRecorder] The cards on Home, in order. A new card (next raid,
 * cooldowns, roster) is one component plus one line here.
 */
import BossesCard from './BossesCard';
import CharactersCard from './CharactersCard';
import LastNightCard from './LastNightCard';
import LiveNowCard from './LiveNowCard';
import MyLootCard from './MyLootCard';
import NextRaidCard from './NextRaidCard';
import PlanCard from './PlanCard';
import RecordingsCard from './RecordingsCard';
import type { HomeCard } from './types';

export const HOME_CARDS: HomeCard[] = [
  { id: 'next-raid', needs: 'calendarView', Component: NextRaidCard },
  { id: 'my-loot', needs: 'lootView', Component: MyLootCard },
  { id: 'last-night', needs: 'analysisView', Component: LastNightCard },
  { id: 'bosses', needs: 'analysisView', Component: BossesCard },
  { id: 'live', needs: 'liveWatch', Component: LiveNowCard },
  { id: 'plans', needs: 'planView', Component: PlanCard },
  { id: 'characters', Component: CharactersCard },
  { id: 'recordings', Component: RecordingsCard },
];
