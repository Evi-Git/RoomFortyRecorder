import type { RendererVideo } from 'main/types';
import { getDungeonName } from 'renderer/rendererutils';

const name = (mapID?: number, zoneID?: number) =>
  getDungeonName({ mapID, zoneID } as RendererVideo);

test("a dungeon's name comes from its key, else from the place", () => {
  expect(name(541, 725)).toBe('The Stonecore');
  expect(name(99999, 3062)).toBe("Thraegar's Stand");
  expect(name(undefined, 3062)).toBe("Thraegar's Stand");
  expect(name(99999, 1)).toBe('Unknown Map');
  expect(name()).toBe('Unknown Map');
});
