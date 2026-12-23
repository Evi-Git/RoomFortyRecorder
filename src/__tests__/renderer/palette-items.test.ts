/** @jest-environment jsdom */

jest.mock('../../renderer/usePermissions', () => ({
  allows: (p: { can: Record<string, boolean> } | null, key: string) =>
    !p || p.can[key] !== false,
}));

import { Pages } from '../../main/types';
import { Language } from '../../localisation/phrases';
import { VideoCategory } from '../../types/VideoCategory';
import { buildBosses } from '../../renderer/palette/bossModel';
import {
  buildItems,
  flatten,
  MAX_RECENT,
  MAX_RESULTS,
  pushRecent,
  search,
} from '../../renderer/palette/items';

const perms = (can: Record<string, boolean>, owner = false) => ({
  owner,
  viewAs: null,
  roles: [],
  can,
});

const season = [
  { encounterId: 1, name: "Kith'ix" },
  { encounterId: 2, name: "Ula'tek" },
  { encounterId: 3, name: 'Old Boss', inZone: false },
];
const nights = [
  {
    night: '2026-11-20',
    bosses: [
      {
        encounterId: 1,
        encounterName: "Kith'ix",
        difficultyId: 15,
        pulls: 4,
        kills: 1,
      },
      {
        encounterId: 2,
        encounterName: "Ula'tek",
        difficultyId: 15,
        pulls: 2,
        kills: 0,
      },
    ],
  },
  {
    night: '2026-11-27',
    bosses: [
      {
        encounterId: 1,
        encounterName: "Kith'ix",
        difficultyId: 16,
        pulls: 6,
        kills: 0,
      },
      {
        encounterId: 2,
        encounterName: "Ula'tek",
        difficultyId: 16,
        pulls: 0,
        kills: 0,
      },
    ],
  },
];
const pulls = [
  {
    id: 'a',
    encounterId: 1,
    night: '2026-11-27',
    startedAt: 100,
    duration: 200,
  },
  {
    id: 'b',
    encounterId: 1,
    night: '2026-11-27',
    startedAt: 300,
    duration: 250,
  },
  { id: 'c', encounterId: 1, night: '2026-11-27', startedAt: 500, duration: 3 },
];

describe('buildBosses', () => {
  const bosses = buildBosses(season, nights, pulls);

  it('lists the current raid in order', () => {
    expect(bosses.map((b) => b.name)).toEqual(["Kith'ix", "Ula'tek"]);
  });

  it('uses the newest night with a real pull and its newest non-reset pull', () => {
    expect(bosses[0]).toMatchObject({
      night: '2026-11-27',
      pullId: 'b',
      difficultyId: 16,
    });
  });

  it('skips a night that only had resets, and picks Heroic when only Heroic was pulled', () => {
    expect(bosses[1]).toMatchObject({ night: '2026-11-20', difficultyId: 15 });
    expect(bosses[1].pullId).toBeUndefined();
  });

  it('the last pull prefers the difficulty Top logs opens at', () => {
    const mixed = buildBosses(season, nights, [
      {
        id: 'm',
        encounterId: 1,
        night: '2026-11-27',
        difficultyId: 16,
        startedAt: 100,
        duration: 200,
      },
      {
        id: 'n',
        encounterId: 1,
        night: '2026-11-27',
        difficultyId: 14,
        startedAt: 900,
        duration: 200,
      },
    ]);
    expect(mixed[0].pullId).toBe('m');
  });

  it('works without a season list (older server)', () => {
    expect(buildBosses([], nights, []).map((b) => b.name)).toEqual([
      "Kith'ix",
      "Ula'tek",
    ]);
  });

  it('a boss never pulled opens Top logs at Mythic with no night', () => {
    const b = buildBosses(season, [], [])[0];
    expect(b).toMatchObject({ difficultyId: 16 });
    expect(b.night).toBeUndefined();
  });
});

describe('items', () => {
  const bosses = buildBosses(season, nights, pulls);
  const ids = (p: ReturnType<typeof perms> | null) =>
    buildItems({ permissions: p, language: Language.ENGLISH, bosses }).map(
      (i) => i.id,
    );

  it('an owner sees every page, the bosses, settings and actions', () => {
    const list = ids(perms({}, true));
    expect(list).toEqual(
      expect.arrayContaining([
        'page:home',
        'page:dashboard',
        'page:admin',
        'page:updates',
        'boss:pulls:1',
        'boss:top:1',
        'boss:logs:1',
        'settings:game',
        'scene:audio',
        'action:update',
        'action:golive',
      ]),
    );
  });

  it('a raider without analysisView has no bosses and no Dashboard, Logs or Top logs', () => {
    const list = ids(perms({ analysisView: false }));
    expect(list.filter((i) => i.startsWith('boss:'))).toEqual([]);
    expect(list).not.toContain('page:dashboard');
    expect(list).not.toContain('page:logs');
    expect(list).not.toContain('page:toplogs');
    expect(list).not.toContain('page:admin');
    expect(list).toContain('page:raids');
  });

  it('only offers "last pull in Logs" when a pull is known', () => {
    const list = ids(perms({}));
    expect(list).toContain('boss:logs:1');
    expect(list).not.toContain('boss:logs:2');
  });

  it('opens the right place', () => {
    const items = buildItems({
      permissions: null,
      language: Language.ENGLISH,
      bosses,
    });
    const run = (id: string, newTab = false) => {
      const goTo = jest.fn();
      items.find((i) => i.id === id)!.run(goTo, { newTab });
      return goTo.mock.calls[0];
    };
    expect(run('boss:pulls:1')).toEqual([
      { page: Pages.PullDesk, target: { night: '2026-11-27', pullId: 'b' } },
      { newTab: false },
    ]);
    expect(run('boss:pulls:2')[0]).toEqual({
      page: Pages.PullDesk,
      target: { night: '2026-11-20' },
    });
    expect(run('boss:top:2')[0]).toEqual({
      page: Pages.TopLogs,
      target: { encounterId: 2, difficultyId: 15 },
    });
    expect(run('boss:logs:1')[0]).toEqual({
      page: Pages.Logs,
      target: { night: '2026-11-27', pullId: 'b' },
    });
    expect(run('settings:game', true)).toEqual([
      { page: Pages.Settings, target: { tab: 'game' } },
      { newTab: true },
    ]);
    expect(run('page:clips')[0]).toEqual({ category: VideoCategory.Clips });
  });
});

describe('search', () => {
  const items = buildItems({
    permissions: perms({}, true),
    language: Language.ENGLISH,
    bosses: buildBosses(season, nights, pulls),
  });

  it('empty query: recent first, then the pages not already listed', () => {
    const groups = search(items, '', ['page:logs', 'gone', 'boss:top:1']);
    expect(groups[0].key).toBe('recent');
    expect(groups[0].rows.map((r) => r.item.id)).toEqual([
      'page:logs',
      'boss:top:1',
    ]);
    expect(groups[1].key).toBe('pages');
    expect(groups[1].rows.map((r) => r.item.id)).not.toContain('page:logs');
  });

  it('empty query without recents: the pages', () => {
    expect(search(items, '').map((g) => g.key)).toEqual(['pages']);
  });

  it('"kith" finds the boss, in a fixed group order', () => {
    const groups = search(items, 'kith');
    expect(groups.map((g) => g.key)).toEqual(['bosses']);
    expect(groups[0].rows.map((r) => r.item.id).sort()).toEqual([
      'boss:logs:1',
      'boss:pulls:1',
      'boss:top:1',
    ]);
    expect(groups[0].rows[0].ranges).toEqual([[0, 4]]);
  });

  it('"combat log" reaches Settings through a keyword', () => {
    const rows = flatten(search(items, 'combat log'));
    expect(rows[0].item.id).toBe('settings:game');
    expect(rows[0].keyword).toBe('Combat log folder');
  });

  it('finds the microphone settings on the Scene page', () => {
    expect(flatten(search(items, 'mic'))[0].item.id).toBe('scene:audio');
  });

  it('groups come out Pages, Bosses, Settings, Actions', () => {
    const keys = search(items, 'l').map((g) => g.key);
    const order = ['pages', 'bosses', 'settings', 'actions'];
    expect(keys).toEqual(order.filter((k) => keys.includes(k as never)));
  });

  it('nothing matches "zzz"', () => {
    expect(search(items, 'zzz')).toEqual([]);
  });

  it('caps the list', () => {
    const many = Array.from({ length: 80 }, (_, i) => ({
      ...items[0],
      id: `x${i}`,
      title: `Thing ${i}`,
    }));
    expect(flatten(search(many, 'thing'))).toHaveLength(MAX_RESULTS);
  });
});

describe('pushRecent', () => {
  it('puts the newest first, drops repeats, keeps 8', () => {
    let r: string[] = [];
    for (let i = 0; i < 12; i += 1) r = pushRecent(r, `i${i}`);
    expect(r).toHaveLength(MAX_RECENT);
    expect(r[0]).toBe('i11');
    expect(pushRecent(r, 'i9')[0]).toBe('i9');
    expect(pushRecent(r, 'i9').filter((x) => x === 'i9')).toHaveLength(1);
  });
});
