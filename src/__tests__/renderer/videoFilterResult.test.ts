import VideoFilter from '../../renderer/VideoFilter';
import type { RendererVideo } from '../../main/types';
import { Language, Phrase } from '../../localisation/phrases';
import { getLocalePhrase } from '../../localisation/translations';

jest.mock('../../renderer/images', () => ({
  specImages: {},
  affixImages: {},
  classImages: {},
}));

const tags = (upgradeLevel: number | undefined) => {
  const video = {
    category: 'Mythic+',
    result: true,
    upgradeLevel,
    combatants: [],
    affixes: [],
  } as unknown as RendererVideo;
  const filter = VideoFilter as unknown as {
    getDungeonSuggestions(v: RendererVideo, l: Language): unknown[];
  };
  return JSON.stringify(filter.getDungeonSuggestions(video, Language.ENGLISH));
};

test('only a key known to be over time is searchable as Depleted', () => {
  const depleted = getLocalePhrase(Language.ENGLISH, Phrase.Depleted);
  expect(tags(0)).toContain(depleted);
  // A dungeon without known timers: no upgrade level, so no result to search.
  expect(tags(undefined)).not.toContain(depleted);
});
