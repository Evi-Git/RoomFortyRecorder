/** @jest-environment jsdom */
// [RoomFortyRecorder] The Loot screens and the Home "My loot" card against an
// in-memory guild server behind window.electron.
import React from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import type { CardProps } from '../../../renderer/home/cards/types';

type Listener = (...args: unknown[]) => void;
const listeners = new Map<string, Listener[]>();
const push = (channel: string, ...args: unknown[]) =>
  (listeners.get(channel) ?? []).slice().forEach((fn) => fn(...args));
const live = (event: string, data: unknown = {}) =>
  push('liveEvent', { event, data, id: null });

type Answer = { ok: boolean; [k: string]: unknown };
const server = {
  up: true,
  signedOut: false,
  can: {} as Record<string, boolean>,
  viewAs: null as string | null,
  discordId: '1',
  docs: {} as Record<string, { data: unknown; version: number }>,
  loot: (async () => ({ ok: false })) as (
    path: string,
    body: unknown,
  ) => Promise<Answer>,
  posts: [] as unknown[],
  /** Saves alone fail: the server can't be reached. */
  failSaves: false,
  /** Saves are refused with this message. */
  refuse: '',
};

const invoke = async (channel: string, args: unknown[]): Promise<unknown> => {
  if (channel !== 'pullDesk') return undefined;
  const req = args[0] as Record<string, unknown>;
  if (server.signedOut)
    return { ok: false, signedOut: true, error: 'Sign in with Discord' };
  if (!server.up) return { ok: false, error: 'connect ECONNREFUSED' };
  switch (req.action) {
    case 'permissionsMe':
      return {
        ok: true,
        data: {
          owner: false,
          viewAs: server.viewAs,
          roles: [],
          can: { ...server.can },
        },
      };
    case 'membersMe':
      return {
        ok: true,
        data: {
          discordId: server.discordId,
          userName: 'Fixture',
          characters: [],
        },
      };
    case 'docGet': {
      const doc = server.docs[`${req.type}/${req.id}`];
      return { ok: true, data: doc ?? { data: null, version: 0 } };
    }
    case 'docOps':
      if (server.failSaves) return { ok: false, error: 'connect ECONNREFUSED' };
      if (server.refuse)
        return { ok: false, status: 403, error: server.refuse };
      server.posts.push(req);
      return {
        ok: true,
        data: {
          version:
            (server.docs[`${req.type}/${req.id}`]?.version ?? 0) +
            server.posts.length,
        },
      };
    case 'docSince':
      return { ok: true, data: { batches: [] } };
    case 'docSubscribe':
      return { ok: true, data: { docs: [] } };
    case 'loot':
      return server.loot(String(req.path), req.body);
    default:
      return { ok: false, error: `unhandled ${req.action}` };
  }
};

// jsdom has none.
(globalThis as { structuredClone?: unknown }).structuredClone ??= (
  v: unknown,
) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
(window as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
  observe = () => {};
  unobserve = () => {};
  disconnect = () => {};
};
Object.defineProperty(window, 'electron', {
  value: {
    ipcRenderer: {
      invoke,
      sendMessage: () => {},
      on: (channel: string, fn: Listener) => {
        listeners.set(channel, [...(listeners.get(channel) ?? []), fn]);
        return () =>
          listeners.set(
            channel,
            (listeners.get(channel) ?? []).filter((l) => l !== fn),
          );
      },
    },
  },
});

// Imported here: the app modules read window.electron as they load.
import MyLootCard from '../../../renderer/home/cards/MyLootCard';
import LootPage from '../../../renderer/loot/LootPage';
import UpdatingOverlay from '../../../renderer/components/Brand/UpdatingOverlay';
import { local, PREF } from '../../../renderer/prefs';
import { TabContext } from '../../../renderer/tabs/tabs';

const CID = 'haaaaaa1';
const card = (name: string, discordId: string) => ({
  name,
  discordId,
  role: 'heal',
  order: 1,
});
const char = (name: string, player: string) => ({
  name,
  realm: 'Zuljin',
  class: 'PRIEST',
  spec: 257,
  player,
  status: 'main',
});
const team = {
  v: 1,
  players: { p1: card('Mine', '1'), p2: card('Other', '2') },
  chars: {
    [CID]: char('Minechar', 'p1'),
    hbbbbbb2: char('Otherchar', 'p2'),
  },
};
const emptyTable = { season: null, raids: [], pending: 0, builtAt: 0 };
const ALL = {
  rosterView: true,
  rosterEdit: true,
  lootView: true,
  lootEdit: true,
};

/** Let every request and the state updates behind it finish. */
const settle = async () => {
  for (let i = 0; i < 8; i += 1) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
};

beforeEach(() => {
  server.up = true;
  server.signedOut = false;
  server.viewAs = null;
  server.discordId = '1';
  server.can = { ...ALL };
  server.posts.length = 0;
  server.failSaves = false;
  server.refuse = '';
  server.docs = { 'roster/team': { data: team, version: 3 } };
  server.loot = async (path) => {
    if (path.startsWith('/table')) return { ok: true, data: emptyTable };
    if (path === '/sims') return { ok: true, data: { sims: {} } };
    return { ok: true, data: { season: null, rows: [] } };
  };
});
afterEach(cleanup);

const open = async (tab: string) => {
  local.setString(PREF.lootTab, tab);
  const view = render(
    <TabContext.Provider value={{ active: true } as never}>
      <LootPage />
    </TabContext.Provider>,
  );
  await settle();
  return view;
};

describe('My wishlist', () => {
  test('opened while the server is down, offers Try again, not a card claim', async () => {
    server.up = false;
    const view = await open('mine');
    expect(view.container.textContent).toContain("Couldn't load the raid team");
    expect(view.container.textContent).not.toContain('Claim a Roster card');

    server.up = true;
    fireEvent.click(view.getByText('Try again'));
    await settle();
    expect(view.container.textContent).toContain('Minechar');
  });
});

const addSeason = async (view: ReturnType<typeof render>) => {
  const type = (label: string, value: string) =>
    fireEvent.change(view.getByLabelText(label), { target: { value } });
  type('Season ID', 'smid3');
  type('Season label', 'Midnight S3');
  type('Raid journal instance IDs', '1400');
  fireEvent.click(view.getByText('Save'));
  await settle();
};

describe('Loot settings', () => {
  test('shows no form until the settings loaded, so a save is never lost', async () => {
    server.up = false;
    const view = await open('settings');
    expect(view.container.textContent).toContain("Couldn't load Loot settings");
    expect(view.queryByLabelText('Season ID')).toBeNull();

    server.up = true;
    fireEvent.click(view.getByText('Try again'));
    await settle();
    await addSeason(view);
    expect(server.posts).toHaveLength(1);
  });
});

const award = (id: string, cid: string, name: string) => ({
  id,
  at: 1765000000000,
  season: null,
  cid,
  name,
  realm: 'Zuljin',
  itemId: 5,
  itemName: `Item of ${name}`,
  ilvl: null,
  encounterId: null,
  bossName: 'Boss',
  instance: '',
  difficultyId: 16,
  response: 'BiS',
  responseId: '1',
  kind: 'bis',
  source: 'rclc',
  by: '9',
});

describe("another viewer's rows", () => {
  // The server's rule: everyone's rows with lootEdit, else my own.
  beforeEach(() => {
    server.loot = async (path) => {
      if (path.startsWith('/table')) return { ok: true, data: emptyTable };
      if (path === '/sims') return { ok: true, data: { sims: {} } };
      const mine = award('a-1', CID, 'Minechar');
      const other = award('b-1', 'hbbbbbb2', 'Otherchar');
      return {
        ok: true,
        data: {
          season: null,
          rows: server.can.lootEdit ? [mine, other] : [mine],
        },
      };
    };
  });

  test('the ledger drops them when lootEdit goes (demoted, View As)', async () => {
    const view = await open('ledger');
    expect(view.container.textContent).toContain('Item of Otherchar');

    server.can = { ...ALL, rosterEdit: false, lootEdit: false };
    act(() => live('permissions'));
    await settle();
    expect(view.container.textContent).toContain('Item of Minechar');
    expect(view.container.textContent).not.toContain('Item of Otherchar');
  });

  test('My wishlist asks again when another account signs in', async () => {
    const view = await open('mine');
    expect(view.container.textContent).toContain('Item of Minechar');

    server.discordId = '2';
    server.can = { rosterView: true, lootView: true };
    server.loot = async (path) =>
      path.startsWith('/table')
        ? { ok: true, data: emptyTable }
        : { ok: true, data: { sims: {}, season: null, rows: [] } };
    act(() => live('permissions'));
    await settle();
    expect(view.container.textContent).toContain('Otherchar');
    expect(view.container.textContent).not.toContain('Item of Minechar');
    expect(view.container.textContent).toContain(
      'No loot awarded to Otherchar',
    );
  });
});

describe('RCLootCouncil import', () => {
  test('a preview of text that has since changed is ignored', async () => {
    let release: (a: Answer) => void = () => {};
    const imported: unknown[] = [];
    const answer = server.loot;
    server.loot = (path, body) => {
      if (path === '/ledger/preview')
        return new Promise((r) => {
          release = r;
        });
      if (path === '/ledger/import') imported.push(body);
      return answer(path, body);
    };
    const view = await open('ledger');
    fireEvent.click(view.getByText('Import RCLC'));
    await settle();
    const box = view.getByLabelText('RCLootCouncil JSON');
    fireEvent.change(box, { target: { value: '[A]' } });
    fireEvent.click(view.getByText('Preview'));
    await settle();
    // Still checking A: paste B.
    fireEvent.change(box, { target: { value: '[B]' } });
    await act(async () =>
      release({
        ok: true,
        data: { total: 1, newCount: 1, duplicateCount: 0, warnings: [] },
      }),
    );
    await settle();
    expect(view.queryByText(/Import 1 new row/)).toBeNull();
    expect((view.getByText('Preview') as HTMLButtonElement).disabled).toBe(
      false,
    );
    expect(imported).toHaveLength(0);
  });
});

describe('editing an award', () => {
  test('of a character who left the roster saves it as unlinked', async () => {
    const saved: unknown[] = [];
    server.loot = async (path, body) => {
      if (path.startsWith('/table')) return { ok: true, data: emptyTable };
      if (path === '/ledger/entry') {
        saved.push(body);
        return { ok: true, data: { row: body } };
      }
      return {
        ok: true,
        data: {
          season: null,
          rows: [award('a-1', 'hgone999', 'Leftraider')],
        },
      };
    };
    const view = await open('ledger');
    fireEvent.click(view.getByLabelText('Edit Item of Leftraider'));
    await settle();
    fireEvent.click(view.getByText('Save changes'));
    await settle();
    expect(saved).toEqual([
      expect.objectContaining({ cid: null, name: 'Leftraider' }),
    ]);
  });
});

describe('ledger season picker', () => {
  test('keeps naming the current season when an older one is shown', async () => {
    const season = (label: string, days: number) => ({
      label,
      startAt: Date.now() - days * 86400000,
      raids: [],
    });
    server.docs['loot/settings'] = {
      version: 5,
      data: {
        v: 1,
        contents: {},
        responses: {},
        seasons: {
          smid2: season('Midnight S2', 100),
          smid3: season('Midnight S3', 2),
        },
      },
    };
    server.loot = async (path) =>
      path.startsWith('/table')
        ? { ok: true, data: emptyTable }
        : {
            ok: true,
            data: { season: path.split('season=')[1] ?? 'smid3', rows: [] },
          };
    const view = await open('ledger');
    const select = view.getByLabelText('Season') as HTMLSelectElement;
    fireEvent.change(select, { target: { value: 'smid2' } });
    await settle();
    expect(select.options[0].textContent).toBe('Current season (Midnight S3)');
  });
});

describe('the Updating screen', () => {
  test('goes away when the installer fails to start', () => {
    const view = render(<UpdatingOverlay />);
    act(() => push('appUpdating', '1.9.199'));
    expect(view.container.textContent).toContain('Updating Toolkit');
    act(() => push('updateStatus', { state: 'error', message: 'Failed' }));
    expect(view.container.textContent).toBe('');
  });
});

describe('the loot table', () => {
  let asked: string[];
  let fail: boolean;
  beforeEach(() => {
    asked = [];
    fail = false;
    server.loot = async (path) => {
      if (!path.startsWith('/table'))
        return { ok: true, data: { sims: {}, season: null, rows: [] } };
      asked.push(path);
      return fail
        ? { ok: false, status: 502, error: 'It could not be built' }
        : { ok: true, data: emptyTable };
    };
  });

  test('is asked for again after a season is saved', async () => {
    const view = await open('settings');
    expect(asked).toHaveLength(1);
    await addSeason(view);
    expect(asked).toHaveLength(2);
  });

  test('a failed refresh says so', async () => {
    const view = await open('settings');
    fail = true;
    fireEvent.click(view.getByText('Refresh loot table'));
    await settle();
    expect(view.getByRole('alert').textContent).toBe(
      "Couldn't refresh the loot table: It could not be built",
    );
  });
});

describe('Home "My loot"', () => {
  const props = (signInState: string) =>
    ({
      active: true,
      goTo: () => {},
      permissions: null,
      userName: 'Fixture',
      signInState,
    }) as unknown as CardProps;

  test('recovers once sign-in connects', async () => {
    server.signedOut = true;
    const view = render(<MyLootCard {...props('connecting')} />);
    await settle();
    expect(view.container.textContent).toContain("Couldn't load your loot");
    expect(view.container.textContent).not.toContain('Add your character');

    server.signedOut = false;
    view.rerender(<MyLootCard {...props('connected')} />);
    await settle();
    expect(view.container.textContent).toContain('Minechar');
  });

  test('says so when the sims failed, and can try again', async () => {
    const answer = server.loot;
    server.loot = async (path, body) =>
      path === '/sims'
        ? { ok: false, error: 'connect ECONNREFUSED' }
        : answer(path, body);
    const view = render(<MyLootCard {...props('connected')} />);
    await settle();
    expect(view.container.textContent).toContain("Couldn't load your loot");
    expect(view.container.textContent).not.toContain('None');

    server.loot = answer;
    fireEvent.click(view.getByText('Try again'));
    await settle();
    expect(view.container.textContent).toContain('Minechar');
  });
});

describe('a new raid season', () => {
  const DAY = 86400000;
  const now = Date.now();
  const season = (label: string, days: number) => ({
    label,
    startAt: now - days * DAY,
    raids: [1],
  });
  const seasons = { smid2: season('S2', 100), smid3: season('S3', 10) };
  const drop = (id: number, name: string) => ({
    id,
    name,
    quality: 'EPIC',
    slot: 'TRINKET',
    icon: null,
    itemClass: 4,
    subclass: 0,
    mainStats: [],
  });
  const tableOf = (pending = 0) => ({
    season: { id: 'smid3', ...seasons.smid3 },
    raids: [
      {
        id: 1,
        name: 'New Raid',
        bosses: [
          {
            journalId: 7,
            encounterId: 70,
            name: 'New Boss',
            items: [drop(900, 'New Trinket')],
          },
        ],
      },
    ],
    pending,
    builtAt: 0,
  });
  const simItem = (gain: number) => ({
    journalEncounterId: null,
    encounterId: null,
    instanceId: null,
    slot: 'trinket',
    ilvl: 700,
    gain,
    pct: gain / 1000,
  });
  const sim = (
    content: string,
    days: number,
    items: Record<string, unknown>,
  ) => ({
    cid: CID,
    key: `${content}.257.st`,
    content,
    specId: 257,
    targets: 'st',
    source: 'raidbots',
    season: null,
    simmedAt: now - days * DAY,
    charIlvl: null,
    stage: null,
    items,
  });
  const sims = (...list: ReturnType<typeof sim>[]) =>
    Object.fromEntries(list.map((r) => [r.key, r]));
  const wishItem = { rank: 1, note: '', at: 1 };
  const wishDoc = (
    items: number[],
    got: number[] = [],
  ): { data: unknown; version: number } => ({
    version: 1,
    data: {
      v: 1,
      chars: {
        [CID]: {
          items: Object.fromEntries(items.map((id) => [id, wishItem])),
          got: Object.fromEntries(got.map((id) => [id, 1])),
          want: {},
        },
      },
    },
  });
  let table: unknown;
  let mine: ReturnType<typeof sims>;

  beforeEach(() => {
    table = tableOf();
    mine = {};
    server.docs['loot/settings'] = {
      version: 5,
      data: { v: 1, contents: {}, responses: {}, seasons },
    };
    server.loot = async (path) => {
      if (path.startsWith('/table')) return { ok: true, data: table };
      if (path === '/sims')
        return { ok: true, data: { sims: { [CID]: mine } } };
      return { ok: true, data: { season: 'smid3', rows: [] } };
    };
  });

  const group = (view: ReturnType<typeof render>) =>
    view.queryByRole('region', { name: 'Not in this season' });
  const sentOps = () =>
    (server.posts as { ops: unknown[] }[]).flatMap((p) => p.ops);

  test('a last-season M+ sim does not "cover" a new drop', async () => {
    const raid = sim('raid-myth', 1, { '900': simItem(100) });
    const dungeons = { '555': simItem(500) };
    mine = sims(raid, sim('mplus', 1, dungeons));
    const current = await open('mine');
    expect(current.container.textContent).toContain('M+ covers');
    cleanup();

    mine = sims(raid, sim('mplus', 50, dungeons));
    const view = await open('mine');
    expect(view.container.textContent).toContain('New Trinket');
    expect(view.container.textContent).not.toContain('M+ covers');
  });

  test('a last-season raid sim is marked and lists no "Other / tier"', async () => {
    mine = sims(sim('raid-myth', 50, { '501': simItem(100) }));
    const view = await open('mine');
    expect(view.container.textContent).toContain('from last season, sim again');
    expect(view.container.textContent).not.toContain('Other / tier');
    expect(view.container.textContent).not.toContain('Item #501');
  });

  test('a table still being built calls nothing old', async () => {
    server.docs['wishlist/p1'] = wishDoc([501]);
    table = tableOf(3);
    const view = await open('mine');
    expect(view.container.textContent).toContain('New Trinket');
    expect(group(view)).toBeNull();
  });

  test('neither does a table that failed, or one of another season', async () => {
    server.docs['wishlist/p1'] = wishDoc([501]);
    table = { ...tableOf(), season: { id: 'smid2', ...seasons.smid2 } };
    const stale = await open('mine');
    expect(group(stale)).toBeNull();
    cleanup();

    const answer = server.loot;
    server.loot = async (path, body) =>
      path.startsWith('/table')
        ? { ok: false, status: 502, error: 'no' }
        : answer(path, body);
    const view = await open('mine');
    expect(group(view)).toBeNull();
  });

  test('a rank from this season stays when no sim lists the item', async () => {
    // 777: a tier piece ranked this week. 778: crossed off this week. 779: no time.
    const doc = wishDoc([501, 777, 778, 779], [778]);
    const chars = (
      doc.data as {
        chars: Record<string, Record<string, Record<string, unknown>>>;
      }
    ).chars[CID];
    chars.items['777'] = { ...wishItem, at: now - DAY };
    chars.got['778'] = now - DAY;
    chars.items['779'] = { rank: 1, note: '' };
    server.docs['wishlist/p1'] = doc;
    // A new sim without them, then no sim at all (removed).
    for (const list of [[sim('raid-myth', 1, { '900': simItem(1) })], []]) {
      mine = sims(...list);
      const view = await open('mine');
      expect(group(view)?.textContent).toContain('Item #501');
      expect(group(view)?.querySelectorAll('li')).toHaveLength(1);
      cleanup();
    }
  });

  test('a tier piece of the new raid simmed before the start is not old', async () => {
    // Ranked 3 days before the season began, from a sim that is now old.
    const doc = wishDoc([777, 778]);
    const chars = (
      doc.data as {
        chars: Record<string, Record<string, Record<string, { at: number }>>>;
      }
    ).chars[CID];
    const at = seasons.smid3.startAt - 3 * DAY;
    chars.items['777'] = { ...wishItem, at };
    chars.items['778'] = { ...wishItem, at };
    server.docs['wishlist/p1'] = doc;
    mine = sims(
      sim('raid-myth', 13, {
        '777': { ...simItem(1), instanceId: 1 }, // the new raid
        '778': { ...simItem(1), instanceId: 99 }, // last season's
      }),
    );
    const view = await open('mine');
    expect(group(view)?.textContent).toContain('Item #778');
    expect(group(view)?.textContent).not.toContain('Item #777');
  });

  test('editing a note counts as touching the rank', async () => {
    server.docs['wishlist/p1'] = wishDoc([900]);
    const view = await open('mine');
    fireEvent.click(view.getByText('+ Add note'));
    const box = view.container.querySelector(
      'input[maxlength="120"]',
    ) as HTMLInputElement;
    fireEvent.change(box, { target: { value: 'still want' } });
    fireEvent.blur(box);
    await settle();
    const [op] = sentOps() as { value: { note: string; at: number } }[];
    expect(op.value.note).toBe('still want');
    expect(op.value.at).toBeGreaterThanOrEqual(now);
  });

  test('with no season configured nothing is old', async () => {
    server.docs['wishlist/p1'] = wishDoc([501]);
    server.docs['loot/settings'] = {
      version: 5,
      data: { v: 1, contents: {}, responses: {}, seasons: {} },
    };
    table = { ...tableOf(), season: null };
    const view = await open('mine');
    expect(view.container.textContent).toContain('New Trinket');
    expect(group(view)).toBeNull();
  });

  test('a table with a missing raid calls nothing old', async () => {
    server.docs['wishlist/p1'] = wishDoc([501]);
    const full = tableOf();
    table = {
      ...full,
      raids: [...full.raids, { id: 2, name: '2', bosses: [], missing: true }],
    };
    const view = await open('mine');
    expect(view.container.textContent).toContain('New Trinket');
    expect(group(view)).toBeNull();
  });

  test('neither do sims that have not loaded or failed', async () => {
    server.docs['wishlist/p1'] = wishDoc([501]);
    const answer = server.loot;
    for (const sims_ of [
      () => new Promise<Answer>(() => {}),
      async () => ({ ok: false, status: 500, error: 'no' }),
    ]) {
      server.loot = (path, body) =>
        path === '/sims' ? sims_() : answer(path, body);
      const view = await open('mine');
      expect(view.container.textContent).toContain('New Trinket');
      expect(group(view)).toBeNull();
      cleanup();
    }
  });

  test('"Clear old ranks" removes exactly the old ones, and can be undone', async () => {
    // 900 is in the table, 777 in a current sim; 501 and 502 are old.
    server.docs['wishlist/p1'] = wishDoc([900, 777, 501], [502, 900]);
    mine = sims(sim('raid-myth', 1, { '777': simItem(100) }));
    const view = await open('mine');
    expect(group(view)?.textContent).toContain('Item #501');
    expect(group(view)?.textContent).toContain('Item #502');
    expect(group(view)?.textContent).not.toContain('Item #777');

    fireEvent.click(view.getByText('Clear old ranks'));
    await settle();
    const del = (part: string, id: string) => ({
      op: 'del',
      path: ['chars', CID, part, id],
    });
    expect(sentOps()).toEqual([del('items', '501'), del('got', '502')]);
    expect(group(view)).toBeNull();

    fireEvent.click(view.getByText('Undo'));
    await settle();
    expect(group(view)?.textContent).toContain('Item #501');
    expect(group(view)?.textContent).toContain('Item #502');
  });

  test('a long list is collapsed, and the 80 limit points to it', async () => {
    const ids = Array.from({ length: 80 }, (_, i) => 1000 + i);
    server.docs['wishlist/p1'] = wishDoc(ids);
    const view = await open('mine');
    expect(group(view)?.querySelectorAll('li')).toHaveLength(5);
    fireEvent.click(view.getByText('Show all 80'));
    expect(group(view)?.querySelectorAll('li')).toHaveLength(80);

    server.refuse = 'At most 80 items per character';
    fireEvent.click(view.getByLabelText('Best in Slot for New Trinket'));
    await settle();
    expect(view.getByRole('alert').textContent).toContain(
      'At most 80 items per character. Clearing old ranks frees space.',
    );
  });

  test('the Team tab and Home mark an old sim', async () => {
    server.loot = async (path) => {
      if (path.startsWith('/table')) return { ok: true, data: table };
      if (path === '/sims') {
        const old = sim('raid-myth', 50, { '900': simItem(100) });
        return { ok: true, data: { sims: { [CID]: sims(old) } } };
      }
      return {
        ok: true,
        data: {
          season: null,
          builtAt: 0,
          bosses: [],
          players: [
            {
              pid: 'p1',
              name: 'Mine',
              role: 'heal',
              order: 1,
              chars: [
                {
                  ...char('Minechar', 'p1'),
                  cid: CID,
                  simAge: {
                    'raid-myth': now - 50 * DAY,
                    'raid-heroic': now - DAY,
                    mplus: null,
                  },
                  rankedCount: 0,
                  gotCount: 0,
                  lootCount: 0,
                  lootByKind: {},
                  bonusCount: 0,
                  personalCount: 0,
                  want: {},
                },
              ],
            },
          ],
        },
      };
    };
    const officers = await open('team');
    fireEvent.click(officers.getByText('By player'));
    expect(officers.getByText('50d · last season')).toBeTruthy();
    expect(officers.getByText('24h')).toBeTruthy();
    cleanup();

    const view = render(
      <MyLootCard
        {...({
          active: true,
          goTo: () => {},
          permissions: null,
          userName: 'Fixture',
          signInState: 'connected',
        } as unknown as CardProps)}
      />,
    );
    await settle();
    expect(view.container.textContent).toContain('50d ago · last season');
    // Its gains are not upgrades this season.
    expect(view.container.textContent).toContain('No positive upgrades');
  });

  test('the season form says when the season starts', async () => {
    const view = await open('settings');
    fireEvent.change(view.getByLabelText('Season start date'), {
      target: { value: '2027-02-23' },
    });
    expect(view.container.textContent).toContain(
      "The season starts at that day's reset, 10:00 AM guild time.",
    );
  });
});

// Last: an unsent change keeps retrying after its screen is gone.
describe('a change the server did not get', () => {
  const unsaved = "Can't reach the guild server · not saved yet, retrying";

  test('is said on My wishlist', async () => {
    const trinket = {
      id: 900,
      name: 'Trink',
      quality: 'EPIC',
      slot: 'TRINKET',
      icon: null,
      itemClass: 4,
      subclass: 0,
      mainStats: [],
    };
    const boss = {
      journalId: 9,
      encounterId: null,
      name: 'Boss',
      items: [trinket],
    };
    server.loot = async (path) =>
      path.startsWith('/table')
        ? {
            ok: true,
            data: {
              ...emptyTable,
              raids: [{ id: 1, name: 'Raid', bosses: [boss] }],
            },
          }
        : { ok: true, data: { sims: {}, season: null, rows: [] } };
    const view = await open('mine');
    expect(view.queryByRole('status')).toBeNull();

    server.failSaves = true;
    fireEvent.click(view.getByLabelText('Best in Slot for Trink'));
    await settle();
    expect(view.container.textContent).toContain(unsaved);
  });

  test('is said on Loot settings', async () => {
    const view = await open('settings');
    server.failSaves = true;
    await addSeason(view);
    expect(view.container.textContent).toContain(unsaved);
  });
});
