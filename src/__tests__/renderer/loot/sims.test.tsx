/** @jest-environment jsdom */
// [RoomFortyRecorder] Our own sims in the app: the Team tab's buttons and
// queue, Loot settings and the "Our sim" label.
import React from 'react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  within,
} from '@testing-library/react';
import {
  notSimmed,
  ownSimTitle,
  pastedBossLevels,
  pastedSims,
  raidMains,
  simSourceLabel,
} from '../../../renderer/loot/sims/derive';
import type { SimRecord } from '../../../renderer/loot/model';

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
  calls: [] as string[],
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
      server.calls.push(
        `${req.method} ${req.path}${req.body ? ` ${JSON.stringify(req.body)}` : ''}`,
      );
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
import LootPage from '../../../renderer/loot/LootPage';
import { local, PREF } from '../../../renderer/prefs';
import { refreshPermissions } from '../../../renderer/usePermissions';
import { TabContext } from '../../../renderer/tabs/tabs';
import { useSimQueue } from '../../../renderer/loot/sims/useSimQueue';
import { LOOT_PATH } from '../../../main/lootPath';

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
  class: 'MAGE',
  spec: 63,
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
const ALL = {
  rosterView: true,
  rosterEdit: true,
  lootView: true,
  lootEdit: true,
};
const OTHER = 'hbbbbbb2';
const boss = (journalId: number, name: string) => ({
  journalId,
  encounterId: journalId,
  name,
  items: [],
});
const table = {
  season: null,
  raids: [
    {
      id: 1320,
      name: 'Fixture Raid',
      bosses: [boss(1, 'First Boss'), boss(2, 'Second Boss')],
    },
  ],
  pending: 0,
  builtAt: 0,
};
const overviewChar = (cid: string, name: string) => ({
  cid,
  name,
  realm: 'Zuljin',
  class: 'MAGE',
  spec: 63,
  status: 'main',
  simAge: { 'raid-myth': null, 'raid-heroic': null, mplus: null },
  rankedCount: 0,
  gotCount: 0,
  lootCount: 0,
  lootByKind: {},
  bonusCount: 0,
  personalCount: 0,
  want: {},
});
const overview = {
  season: null,
  builtAt: 0,
  bosses: [],
  players: [
    { pid: 'p1', name: 'Mine', chars: [overviewChar(CID, 'Minechar')] },
    { pid: 'p2', name: 'Other', chars: [overviewChar(OTHER, 'Otherchar')] },
  ],
};

const record = (over: Partial<SimRecord> = {}): SimRecord => ({
  cid: CID,
  key: 'raid-myth.63.st',
  content: 'raid-myth',
  specId: 63,
  targets: 'st',
  source: 'raidbots',
  reportId: 'x',
  rawDifficulty: null,
  season: null,
  simmedAt: Date.now() - 3 * 86400000,
  importedAt: 0,
  by: '1',
  byName: 'Fixture',
  metric: 'dps',
  baseline: 1,
  fightStyle: null,
  fightLength: null,
  enemyCount: 1,
  charIlvl: 700,
  stage: null,
  items: {},
  warnings: [],
  ...over,
});

const idle = {
  available: true,
  running: null,
  queue: [],
  blocked: null,
  failed: [],
};
const job = (id: string, cid: string) => ({
  id,
  cid,
  content: 'raid-myth',
  specId: 63,
  reason: 'person',
});

let simc: unknown;
let sims: Record<string, Record<string, SimRecord>>;
let started: unknown;

/** Let every request and the state updates behind it finish. */
const settle = async () => {
  for (let i = 0; i < 8; i += 1) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
};

beforeEach(() => {
  server.can = { ...ALL };
  server.posts.length = 0;
  server.calls.length = 0;
  server.docs = {
    'roster/team': { data: team, version: 3 },
  };
  simc = idle;
  sims = {};
  started = { queued: ['jaaaaaa1'], kept: [], skipped: [] };
  server.loot = async (path, body) => {
    if (path.startsWith('/table')) return { ok: true, data: table };
    if (path === '/overview') return { ok: true, data: overview };
    if (path === '/sims') return { ok: true, data: { sims } };
    if (path === '/simc' && body) return { ok: true, data: started };
    if (path === '/simc') {
      return simc === 404
        ? { ok: false, status: 404, error: 'Unknown API route' }
        : { ok: true, data: simc };
    }
    return { ok: true, data: { season: null, rows: [], deleted: true } };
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
type View = Awaited<ReturnType<typeof open>>;
const click = async (el: HTMLElement) => {
  fireEvent.click(el);
  await settle();
};
const byPlayer = (view: View) => click(view.getByText('By player'));
const posted = () => server.calls.filter((c) => c.startsWith('post /simc'));

test('the app lets the sim routes through, and nothing else under them', () => {
  expect(LOOT_PATH.test('/simc')).toBe(true);
  expect(LOOT_PATH.test('/simc/jabc123def')).toBe(true);
  ['/simc/', '/simc/../sims', '/simc/x1', '/simc?all=1'].forEach((path) =>
    expect(LOOT_PATH.test(path)).toBe(false),
  );
});

describe('Team tab', () => {
  test.each([
    ['switched off', { available: false }],
    ['an older server', 404],
  ])('%s: no button, no column, no line', async (_, answer) => {
    simc = answer;
    const view = await open('team');
    await byPlayer(view);
    expect(view.container.textContent).toContain('Otherchar');
    expect(view.queryByText('Sim the raid')).toBeNull();
    expect(view.queryByText('Our sim')).toBeNull();
    expect(view.queryByLabelText('Sim Minechar')).toBeNull();
  });

  test('without pasted sims it starts at once', async () => {
    const view = await open('team');
    await click(view.getByText('Sim the raid'));
    expect(view.queryByText('Replace pasted sims?')).toBeNull();
    expect(posted()).toEqual([
      'post /simc {"cids":"raid","content":"raid-myth"}',
    ]);
  });

  test('a pasted sim is only replaced after asking', async () => {
    sims = { [CID]: { 'raid-myth.63.st': record() } };
    const view = await open('team');
    await click(view.getByText('Sim the raid'));
    expect(view.baseElement.textContent).toContain(
      'Minechar: Raidbots sim, 3d ago',
    );
    expect(posted()).toEqual([]);
    await click(view.getByText('Keep them, sim the rest'));
    await click(view.getByText('Sim the raid'));
    await click(view.getByText('Replace'));
    expect(posted()).toEqual([
      'post /simc {"cids":"raid","content":"raid-myth"}',
      `post /simc {"cids":["${CID}"],"content":"raid-myth","replace":true}`,
      `post /simc {"cids":["${OTHER}"],"content":"raid-myth"}`,
    ]);
  });

  test('a sim pasted while the question is open is not replaced', async () => {
    sims = { [CID]: { 'raid-myth.63.st': record() } };
    const view = await open('team');
    await click(view.getByText('Sim the raid'));
    sims = {
      ...sims,
      [OTHER]: { 'raid-myth.63.st': record({ cid: OTHER }) },
    };
    act(() => live('lootSims', { cid: OTHER }));
    await settle();
    await click(view.getByText('Replace'));
    expect(posted()).toEqual([
      `post /simc {"cids":["${CID}"],"content":"raid-myth","replace":true}`,
      `post /simc {"cids":["${OTHER}"],"content":"raid-myth"}`,
    ]);
  });

  test('a listed sim that changed since the question is kept', async () => {
    const at = (cid: string, importedAt: number) => ({
      'raid-myth.63.st': record({ cid, importedAt }),
    });
    sims = { [CID]: at(CID, 1), [OTHER]: at(OTHER, 1) };
    const view = await open('team');
    await click(view.getByText('Sim the raid'));
    sims = { [CID]: at(CID, 2), [OTHER]: at(OTHER, 1) };
    await click(view.getByText('Replace'));
    expect(posted()).toEqual([
      `post /simc {"cids":["${OTHER}"],"content":"raid-myth","replace":true}`,
      `post /simc {"cids":["${CID}"],"content":"raid-myth"}`,
    ]);
  });

  test('no block line while nothing waits or runs', async () => {
    simc = {
      ...idle,
      blocked: { kind: 'calendar', why: 'No calendar.', until: null },
    };
    const view = await open('team');
    expect(view.getByText('Sim the raid')).toBeTruthy();
    expect(view.container.textContent).not.toContain('No calendar.');
  });

  test('the queue hook answers nothing once it is switched off', async () => {
    const view = renderHook(({ on }) => useSimQueue(on, true), {
      initialProps: { on: true },
    });
    await settle();
    expect(view.result.current.answer).toEqual(idle);
    view.rerender({ on: false });
    expect(view.result.current.answer).toBeNull();
  });

  test('Cancel all cancels what runs after the waiting ones are gone', async () => {
    simc = { ...idle, running: { ...job('jrunning1', CID), stage: 1 } };
    const view = await open('team');
    // Another one started since this was shown.
    simc = { ...idle, running: { ...job('jrunning2', OTHER), stage: 1 } };
    await click(view.getByText('Cancel all'));
    expect(server.calls.filter((c) => c.startsWith('delete'))).toEqual([
      'delete /simc',
      'delete /simc/jrunning2',
    ]);
  });

  test('an older answer never replaces a newer one', async () => {
    const view = await open('team');
    const answer = server.loot;
    const waiting: ((a: Answer) => void)[] = [];
    server.loot = (path, body) =>
      path === '/simc'
        ? new Promise((resolve) => {
            waiting.push(resolve);
          })
        : answer(path, body);
    act(() => live('lootSimQueue'));
    act(() => live('lootSimQueue'));
    const queued = (n: number) => ({
      ok: true,
      data: {
        ...idle,
        queue: Array.from({ length: n }, (_, i) => job(`jwaiting${i}`, CID)),
      },
    });
    await act(async () => waiting[1](queued(2)));
    await act(async () => waiting[0](queued(1)));
    await settle();
    expect(view.container.textContent).toContain('2 waiting');
  });

  test('gone as soon as lootEdit is, and nothing more is asked', async () => {
    simc = { ...idle, queue: [job('jwaiting1', CID)] };
    const view = await open('team');
    expect(view.getByText('Sim the raid')).toBeTruthy();
    server.can = { ...ALL, rosterEdit: false, lootEdit: false };
    act(() => live('permissions'));
    await settle();
    expect(view.queryByText('Sim the raid')).toBeNull();
    // Now a raider, and this server's answer has nothing for one.
    expect(view.queryByText('Sim this character')).toBeNull();
    server.can = { ...ALL };
    await act(async () => {
      refreshPermissions();
    });
  });

  test('one raider: the button asks about their pasted sim alone', async () => {
    sims = { [CID]: { 'raid-myth.63.st': record() } };
    const view = await open('team');
    await byPlayer(view);
    await click(view.getByLabelText('Sim Otherchar'));
    expect(posted()).toEqual([
      `post /simc {"cids":["${OTHER}"],"content":"raid-myth"}`,
    ]);
    await click(view.getByLabelText('Sim Minechar'));
    expect(view.queryByText('Keep them, sim the rest')).toBeNull();
    await click(view.getByText('Cancel'));
    expect(posted()).toHaveLength(1);
  });

  test('says what runs and waits, and cancels one or all', async () => {
    simc = {
      ...idle,
      running: { ...job('jrunning1', CID), stage: 2, stages: 3 },
      queue: [job('jwaiting1', OTHER)],
    };
    const view = await open('team');
    expect(
      within(view.getByRole('region', { name: 'Our sims' })).getByRole('status')
        .textContent,
    ).toBe('Simming Minechar, 2 of 3 · 1 waiting');
    await byPlayer(view);
    await click(view.getByLabelText('Cancel the sim for Otherchar'));
    expect(server.calls).toContain('delete /simc/jwaiting1');
    expect(server.calls).not.toContain('delete /simc/jrunning1');

    server.calls.length = 0;
    await click(view.getByText('Cancel all'));
    expect(server.calls.filter((c) => c.startsWith('delete'))).toEqual([
      'delete /simc',
      'delete /simc/jrunning1',
    ]);
  });

  test('healers get "QE Live", no button, and no replace question', async () => {
    server.docs['roster/team'] = {
      version: 3,
      data: {
        ...team,
        chars: {
          ...team.chars,
          [OTHER]: { ...team.chars[OTHER], class: 'PRIEST', spec: 257 },
        },
      },
    };
    sims = {
      [OTHER]: {
        'raid-myth.257.st': record({
          cid: OTHER,
          specId: 257,
          source: 'qelive',
        }),
      },
    };
    const answer = server.loot;
    server.loot = async (path, body) =>
      path === '/overview'
        ? {
            ok: true,
            data: {
              ...overview,
              players: [
                overview.players[0],
                {
                  ...overview.players[1],
                  chars: [{ ...overviewChar(OTHER, 'Otherchar'), spec: 257 }],
                },
              ],
            },
          }
        : answer(path, body);
    const view = await open('team');
    await byPlayer(view);
    expect(view.queryByLabelText('Sim Otherchar')).toBeNull();
    expect(view.getByText('QE Live').getAttribute('title')).toContain(
      'Healers use QE Live',
    );
    await click(view.getByText('Sim the raid'));
    expect(view.queryByText('Replace pasted sims?')).toBeNull();
    expect(posted()).toHaveLength(1);
  });

  test('a reason can be dismissed, or the whole list cleared', async () => {
    simc = {
      ...idle,
      failed: [
        { id: 'jfailed01', cid: CID, content: 'raid-myth', message: 'A.' },
        { id: 'jfailed02', cid: OTHER, content: 'raid-myth', message: 'B.' },
      ],
    };
    started = {
      queued: [],
      kept: [],
      skipped: [{ cid: 'hcccccc3', message: 'C.' }],
    };
    const view = await open('team');
    await click(view.getByText('Sim the raid'));
    const deleted = () => server.calls.filter((c) => c.startsWith('delete'));

    await click(view.getByLabelText('Dismiss Unknown'));
    expect(deleted()).toEqual([]);
    expect(view.container.textContent).not.toContain('C.');

    await click(view.getByLabelText('Dismiss Minechar'));
    expect(deleted()).toEqual(['delete /simc/jfailed01']);

    server.calls.length = 0;
    await click(view.getByLabelText('Clear the Not simmed list'));
    expect(deleted()).toEqual([
      'delete /simc/jfailed01',
      'delete /simc/jfailed02',
    ]);
  });

  test('says why it waits, and follows lootSimQueue', async () => {
    const until = new Date(2026, 11, 31, 21, 0).getTime();
    const view = await open('team');
    simc = {
      ...idle,
      queue: [job('jwaiting1', CID)],
      blocked: { kind: 'raid', why: 'Sims wait until raid is over', until },
    };
    act(() => live('lootSimQueue', { cid: CID }));
    await settle();
    expect(view.container.textContent).toContain(
      'Sims wait until raid is over (from 9:00 PM)',
    );
    simc = {
      ...idle,
      queue: [job('jwaiting1', CID)],
      blocked: {
        why: 'A pull is running (Fixture Boss)',
        until,
        kind: 'pull',
      },
    };
    act(() => live('lootSimQueue', { cid: CID }));
    await settle();
    expect(view.container.textContent).toContain(
      'A pull is running (Fixture Boss)',
    );
    expect(view.container.textContent).not.toContain('(from ');
    simc = {
      ...idle,
      queue: [job('jwaiting1', CID)],
      blocked: { kind: 'raid', why: 'Sims wait until raid is over', until },
    };
    act(() => live('lootSimQueue', { cid: CID }));
    await settle();
    expect(
      within(view.getByRole('region', { name: 'Our sims' })).getByRole('status')
        .textContent,
    ).toBe('1 waiting');
  });

  test('lists everyone left out once, by reason', async () => {
    simc = {
      ...idle,
      failed: [
        {
          id: 'jfailed01',
          cid: CID,
          content: 'raid-myth',
          message: 'No armory data.',
        },
      ],
    };
    started = {
      queued: [],
      kept: [],
      skipped: [{ cid: OTHER, message: 'Healers use QE Live.' }],
    };
    const view = await open('team');
    await click(view.getByText('Sim the raid'));
    const items = view
      .getByRole('region', { name: 'Our sims' })
      .querySelectorAll('li');
    expect([...items].map((li) => li.textContent)).toEqual([
      'Minechar: No armory data.',
      'Otherchar: Healers use QE Live.',
    ]);
  });

  test("shows the server's reason when it can't start", async () => {
    const answer = server.loot;
    server.loot = async (path, body) =>
      path === '/simc' && body
        ? { ok: false, status: 400, error: 'No Mythic item level.' }
        : answer(path, body);
    const view = await open('team');
    await click(view.getByText('Sim the raid'));
    expect(view.getByRole('alert').textContent).toBe('No Mythic item level.');
  });
});

describe('asking again', () => {
  let shown: 'visible' | 'hidden';
  beforeEach(() => {
    shown = 'visible';
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => shown,
    });
    jest.useFakeTimers({ doNotFake: ['setTimeout', 'clearTimeout'] });
  });
  afterEach(() => {
    jest.useRealTimers();
    shown = 'visible';
  });

  const gets = () => server.calls.filter((c) => c === 'get /simc').length;
  const after30s = async () => {
    server.calls.length = 0;
    await act(async () => {
      jest.advanceTimersByTime(30000);
    });
    await settle();
    return gets();
  };
  const setShown = async (next: 'visible' | 'hidden') => {
    shown = next;
    server.calls.length = 0;
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await settle();
  };

  test('only while something waits', async () => {
    simc = {
      ...idle,
      blocked: { why: "The raid calendar can't be read", until: null },
    };
    await open('team');
    expect(await after30s()).toBe(0);
    simc = { ...idle, queue: [job('jwaiting1', CID)] };
    act(() => live('lootSimQueue'));
    await settle();
    expect(await after30s()).toBe(1);
  });

  test('not while the window is hidden, and at once when shown', async () => {
    simc = { ...idle, queue: [job('jwaiting1', CID)] };
    await open('team');
    await setShown('hidden');
    expect(await after30s()).toBe(0);
    await setShown('visible');
    expect(gets()).toBe(1);
  });

  test('not while another app tab is in front', async () => {
    simc = { ...idle, queue: [job('jwaiting1', CID)] };
    local.setString(PREF.lootTab, 'team');
    const page = (active: boolean) => (
      <TabContext.Provider value={{ active } as never}>
        <LootPage />
      </TabContext.Provider>
    );
    const view = render(page(true));
    await settle();
    view.rerender(page(false));
    await settle();
    expect(await after30s()).toBe(0);
    server.calls.length = 0;
    view.rerender(page(true));
    await settle();
    expect(gets()).toBe(1);
  });

  test.each(['team', 'settings'])(
    '%s: a failed first answer is not "off", and is retried',
    async (tab) => {
      const answer = server.loot;
      let down = true;
      server.loot = async (path, body) =>
        down && path === '/simc'
          ? { ok: false, error: 'connect ECONNREFUSED' }
          : answer(path, body);
      const view = await open(tab);
      expect(view.container.textContent).toContain(
        "Couldn't ask the server about our sims. Trying again.",
      );
      expect(view.container.textContent).not.toContain('Our own sims are off');
      down = false;
      expect(await after30s()).toBe(1);
      expect(view.container.textContent).not.toContain("Couldn't ask");
    },
  );
});

describe('Loot settings', () => {
  test('switched off: one line saying how to switch it on', async () => {
    simc = { available: false };
    const view = await open('settings');
    expect(view.container.textContent).toContain('docs/GuildCloudServer.md');
    expect(view.queryByText('Weekly run')).toBeNull();
  });

  test('an older server (404) counts as switched off, and says it needs the update', async () => {
    simc = 404;
    const view = await open('settings');
    expect(view.container.textContent).toContain('Our own sims are off');
    expect(view.container.textContent).toContain('needs an update first');
    expect(view.container.textContent).not.toContain('GuildCloudServer.md');
  });

  test.each(['0', '2001', '7.5', 'high'])(
    'item level %s is refused with a sentence',
    async (value) => {
      const view = await open('settings');
      const field = view.getByLabelText('Item level, Second Boss');
      fireEvent.change(field, { target: { value } });
      fireEvent.blur(field);
      await settle();
      expect(view.getByRole('alert').textContent).toBe(
        'Enter a whole number from 1 to 2000',
      );
      expect(server.posts).toEqual([]);
    },
  );

  test('a typed level wins over the pasted sims, and says so', async () => {
    sims = {
      [CID]: {
        'raid-myth.63.st': record({
          items: {
            '5': {
              journalEncounterId: 1,
              encounterId: 1,
              instanceId: 1320,
              slot: 'head',
              ilvl: 710,
              gain: 1,
              pct: 1,
            },
          },
        }),
      },
    };
    const view = await open('settings');
    const field = view.getByLabelText('Item level, First Boss');
    expect(field.getAttribute('placeholder')).toBe('710 from sims');
    fireEvent.change(field, { target: { value: '720' } });
    fireEvent.blur(field);
    await settle();
    expect(view.container.textContent).toContain(
      '710 from sims; your 720 counts',
    );
  });

  test('weekly run is off until turned on', async () => {
    const view = await open('settings');
    const toggle = view.getByLabelText('Weekly run');
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(view.container.textContent).toContain(
      'The first run is the Tuesday after you switch it on.',
    );
    await click(toggle);
    expect(JSON.stringify(server.posts)).toContain(
      '{"op":"set","path":["sims","weekly"],"value":true}',
    );
  });

  test('item levels: says what is missing and saves per raid and boss', async () => {
    sims = {
      [CID]: {
        'raid-myth.63.st': record({
          items: {
            '5': {
              journalEncounterId: 1,
              encounterId: 1,
              instanceId: 1320,
              slot: 'head',
              ilvl: 710,
              gain: 1,
              pct: 1,
            },
          },
        }),
      },
    };
    const view = await open('settings');
    expect(view.container.textContent).toContain(
      'No Mythic item level yet for: Second Boss.',
    );
    const field = view.getByLabelText('Item level, Second Boss');
    fireEvent.change(field, { target: { value: '720' } });
    fireEvent.blur(field);
    await settle();
    expect(JSON.stringify(server.posts)).toContain(
      '{"op":"set","path":["simLevels","1320"],"value":{"bosses":{"2":720}}}',
    );
    expect(view.container.textContent).not.toContain('No Mythic item level');

    fireEvent.change(view.getByLabelText('Item level, Second Boss'), {
      target: { value: '' },
    });
    fireEvent.blur(view.getByLabelText('Item level, Second Boss'));
    await settle();
    expect(JSON.stringify(server.posts)).toContain(
      '{"op":"del","path":["simLevels","1320"]}',
    );
  });
});

describe('a raider without lootEdit', () => {
  test('sees only their own sim, and no queue or buttons', async () => {
    server.can = { ...ALL, rosterEdit: false, lootEdit: false };
    // Permissions are cached across tests.
    await act(async () => {
      refreshPermissions();
    });
    await settle();
    sims = {
      [CID]: {
        'raid-myth.63.st': record({ source: 'simc', simcVersion: '1100-01' }),
      },
    };
    const view = await open('team'); // lands on My wishlist
    expect(view.queryByText('Sim the raid')).toBeNull();
    // It asks, and an older server's answer shows nothing.
    expect(server.calls.filter((c) => c.includes('/simc'))).toEqual([
      'get /simc',
    ]);
    expect(view.queryByText('Sim this character')).toBeNull();
    const label = view.getByText(/Our sim ·/);
    expect(label.getAttribute('title')).toContain('SimulationCraft 1100-01');
    expect(label.getAttribute('title')).toContain('Omnium talents');
    expect(view.container.textContent).not.toContain('QE Live ·');
  });
});

// ---- Raiders, Heroic and more targets (server v2) -------------------------------------

const officer = { ...idle, v: 2 };
const raider = {
  ...idle,
  v: 2,
  own: true,
  left: { waiting: 3, today: 6 },
};
const mine = (over: object = {}) => ({ ...job('jmine001', CID), ...over });
const block = (view: View) =>
  view.queryByRole('region', { name: 'Our sim of this character' });
const choose = (view: View, group: string, label: string) =>
  click(within(view.getByRole('group', { name: group })).getByText(label));
const simButton = (view: View) =>
  view.getByRole('button', { name: 'Sim this character' }) as HTMLButtonElement;
const deletes = () => server.calls.filter((c) => c.startsWith('delete'));

const asRaider = async () => {
  server.can = { ...ALL, rosterEdit: false, lootEdit: false };
  await act(async () => {
    refreshPermissions();
  });
  await settle();
};
const asOfficer = async () => {
  server.can = { ...ALL };
  await act(async () => {
    refreshPermissions();
  });
};

describe('an older server shows the page as it was', () => {
  beforeEach(asOfficer);
  test('Team: no choices', async () => {
    const view = await open('team');
    expect(view.getByText('Sim the raid')).toBeTruthy();
    expect(view.queryByRole('group', { name: 'Targets to sim' })).toBeNull();
    expect(view.queryByRole('group', { name: 'Difficulty to sim' })).toBeNull();
  });

  test('My wishlist: no block for an officer either', async () => {
    const view = await open('mine');
    expect(block(view)).toBeNull();
  });

  test('Settings: no raider switch and no Heroic levels', async () => {
    const view = await open('settings');
    expect(view.getByText('Mythic item levels')).toBeTruthy();
    expect(view.queryByText('Raiders can sim themselves')).toBeNull();
    expect(view.queryByText('Heroic item levels')).toBeNull();
  });
});

describe('a raider on My wishlist', () => {
  beforeEach(async () => {
    await asRaider();
    simc = raider;
  });
  afterEach(asOfficer);

  test.each([
    ['the switch off', { v: 2, available: false, own: true }],
    ['an answer without v', idle],
    ['SimC not set up', { available: false }],
    ['a server without the route', 404],
  ])('%s: nothing new', async (_, answer) => {
    simc = answer;
    const view = await open('mine');
    expect(block(view)).toBeNull();
    expect(view.queryByRole('alert')).toBeNull();
  });

  test('a server that refuses: nothing shown, nothing polled', async () => {
    const answer = server.loot;
    server.loot = async (path, body) =>
      path === '/simc'
        ? { ok: false, status: 403, error: 'Only officers can sim for now' }
        : answer(path, body);
    jest.useFakeTimers({ doNotFake: ['setTimeout', 'clearTimeout'] });
    try {
      const view = await open('mine');
      expect(block(view)).toBeNull();
      server.calls.length = 0;
      await act(async () => {
        jest.advanceTimersByTime(60000);
      });
      expect(server.calls).not.toContain('get /simc');
    } finally {
      jest.useRealTimers();
    }
  });

  test('the block goes once the server refuses', async () => {
    const view = await open('mine');
    expect(block(view)).not.toBeNull();
    const answer = server.loot;
    server.loot = async (path, body) =>
      path === '/simc'
        ? { ok: false, status: 403, error: 'Not allowed' }
        : answer(path, body);
    act(() => live('resync'));
    await settle();
    expect(block(view)).toBeNull();
  });

  test("the server's refusal is shown, for that character only", async () => {
    server.docs['roster/team'] = {
      version: 3,
      data: {
        ...team,
        chars: {
          ...team.chars,
          halt0001: { ...char('Zaltchar', 'p1'), status: 'alt' },
        },
      },
    };
    const answer = server.loot;
    const why = 'That was your 6th sim today. Try again tomorrow.';
    server.loot = async (path, body) =>
      path === '/simc' && body
        ? { ok: false, status: 429, error: why }
        : answer(path, body);
    const view = await open('mine');
    await click(simButton(view));
    expect(view.getByRole('alert').textContent).toBe(why);
    fireEvent.change(view.getByLabelText('Character'), {
      target: { value: 'halt0001' },
    });
    await settle();
    expect(view.queryByRole('alert')).toBeNull();
  });

  test.each([
    ['a server that lets them sim', raider, 1],
    ['an older server', idle, 0],
  ])('%s: polls while something waits: %#', async (_, answer, polls) => {
    simc = { ...answer, queue: [mine({ ahead: 1 })] };
    jest.useFakeTimers({ doNotFake: ['setTimeout', 'clearTimeout'] });
    try {
      await open('mine');
      server.calls.length = 0;
      await act(async () => {
        jest.advanceTimersByTime(30000);
      });
      await settle();
      expect(server.calls.filter((c) => c === 'get /simc')).toHaveLength(polls);
    } finally {
      jest.useRealTimers();
    }
  });

  test('the switch going on is seen without leaving the page', async () => {
    simc = { v: 2, available: false, own: true };
    const view = await open('mine');
    expect(block(view)).toBeNull();
    simc = raider;
    act(() =>
      live('doc', {
        type: 'loot',
        id: 'settings',
        version: 1,
        opId: 'someone',
        ops: [{ op: 'set', path: ['sims', 'raiders'], value: true }],
      }),
    );
    await settle();
    expect(block(view)).not.toBeNull();
  });

  test.each([
    [{ ahead: 2, targets: '2t' }, '2 targets: 2 sims before yours'],
    [{ ahead: 0, content: 'raid-heroic' }, 'Heroic: yours is next'],
    [{ ahead: 2, targets: 'st' }, '2 sims before yours'],
  ])('a waiting sim reads %j as "%s"', async (over, line) => {
    simc = { ...raider, queue: [mine(over)] };
    const view = await open('mine');
    expect(within(block(view)!).getByRole('status').textContent).toBe(line);
  });

  const chosen = (view: View) =>
    within(view.getByRole('group', { name: 'Difficulty to sim' }))
      .getAllByRole('button')
      .find((b) => b.getAttribute('aria-pressed') === 'true')?.textContent;
  const look = (view: View, content: string) =>
    choose(view, 'Sim content', content);

  test('the sim choice follows what the page shows', async () => {
    const view = await open('mine');
    expect(chosen(view)).toBe('Mythic');
    await look(view, 'Raid Heroic');
    expect(chosen(view)).toBe('Heroic');
    await look(view, 'Mythic+');
    expect(chosen(view)).toBe('Heroic');
    await look(view, 'Raid Mythic');
    expect(chosen(view)).toBe('Mythic');
    // Still a choice of its own, and the page stays.
    await choose(view, 'Difficulty to sim', 'Heroic');
    expect(chosen(view)).toBe('Heroic');
    await click(simButton(view));
    expect(posted()[0]).toContain('"content":"raid-heroic"');
  });

  test('a block drawn anew starts with what the page shows', async () => {
    const view = await open('mine');
    await look(view, 'Raid Heroic');
    // Another viewer draws the block anew; the page stays on Heroic.
    server.viewAs = 'raider';
    try {
      await act(async () => {
        refreshPermissions();
      });
      await settle();
      expect(chosen(view)).toBe('Heroic');
    } finally {
      server.viewAs = null;
    }
  });

  test('starts a sim of the chosen difficulty and targets', async () => {
    const view = await open('mine');
    await click(simButton(view));
    await choose(view, 'Difficulty to sim', 'Heroic');
    await choose(view, 'Targets to sim', '5 targets');
    await click(simButton(view));
    expect(posted()).toEqual([
      `post /simc {"cids":["${CID}"],"content":"raid-myth"}`,
      `post /simc {"cids":["${CID}"],"content":"raid-heroic","targets":"aoe"}`,
    ]);
  });

  test('asks before replacing a pasted sim of what was chosen', async () => {
    sims = { [CID]: { 'raid-myth.63.st': record() } };
    const view = await open('mine');
    await choose(view, 'Difficulty to sim', 'Heroic');
    await click(simButton(view));
    // The Mythic sim stays as it is: nothing to ask.
    expect(view.queryByText(/Replace pasted/)).toBeNull();
    sims = {
      [CID]: {
        'raid-heroic.63.st': record({
          key: 'raid-heroic.63.st',
          content: 'raid-heroic',
        }),
      },
    };
    await click(simButton(view));
    expect(view.baseElement.textContent).toContain(
      'Minechar: Raidbots sim, 3d ago',
    );
    await click(view.getByText('Replace'));
    expect(posted()[1]).toBe(
      `post /simc {"cids":["${CID}"],"content":"raid-heroic","replace":true}`,
    );
  });

  test('shows what was simmed once the sim is done', async () => {
    sims = {
      [CID]: { 'raid-myth.63.st': record({ source: 'simc' }) },
    };
    const view = await open('mine');
    await choose(view, 'Difficulty to sim', 'Heroic');
    await choose(view, 'Targets to sim', '2 targets');
    await click(simButton(view));
    const heroic = (targets: 'st' | '2t') =>
      record({
        source: 'simc',
        content: 'raid-heroic',
        targets,
        key: `raid-heroic.63.${targets}`,
      });
    sims = {
      [CID]: {
        ...sims[CID],
        'raid-heroic.63.st': heroic('st'),
        'raid-heroic.63.2t': heroic('2t'),
      },
    };
    act(() => live('lootSims', { cid: CID }));
    await settle();
    expect(view.container.textContent).toContain(
      'Our sim · Raid Heroic (Two targets)',
    );
  });

  test('says how many are before mine and why, and cancels', async () => {
    const until = new Date(2026, 11, 31, 21, 0).getTime();
    simc = {
      ...raider,
      queue: [mine({ ahead: 2, targets: 'st', mine: true })],
      blocked: { kind: 'raid', why: 'Sims wait until raid is over', until },
    };
    const view = await open('mine');
    const text = () => within(block(view)!).getByRole('status').textContent;
    expect(text()).toContain('2 sims before yours');
    expect(text()).toContain('Sims wait until raid is over (from 9:00 PM)');
    await click(view.getByLabelText('Cancel the sim for Minechar'));
    expect(deletes()).toEqual(['delete /simc/jmine001']);
    expect(view.queryByRole('alert')).toBeNull();

    simc = {
      ...raider,
      running: {
        ...mine({ content: 'raid-heroic', targets: '2t' }),
        stage: 2,
        stages: 3,
      },
    };
    act(() => live('lootSimQueue', { cid: CID }));
    await settle();
    expect(text()).toContain('Heroic, 2 targets: simming, 2 of 3');
  });

  test.each([
    ['asked for by me', { mine: true }, true],
    ["an officer's", { mine: false }, false],
    ['without the flag', {}, false],
    ['with a flag that is no boolean', { mine: 'yes' }, false],
  ])('Cancel for a waiting or running sim %s: %#', async (_, flag, shown) => {
    const cancel = () => view.queryByLabelText('Cancel the sim for Minechar');
    simc = { ...raider, queue: [mine({ ahead: 0, ...flag })] };
    const view = await open('mine');
    expect(block(view)!.textContent).toContain('Yours is next');
    expect(cancel() !== null).toBe(shown);
    simc = { ...raider, running: { ...mine(flag), stage: 1, stages: 3 } };
    act(() => live('lootSimQueue', { cid: CID }));
    await settle();
    expect(block(view)!.textContent).toContain('Simming, 1 of 3');
    expect(cancel() !== null).toBe(shown);
  });

  test('a sim that just finished is no error: ask again', async () => {
    simc = { ...raider, queue: [mine({ ahead: 0, mine: true })] };
    const view = await open('mine');
    const answer = server.loot;
    server.loot = async (path, body) =>
      path === '/simc/jmine001'
        ? { ok: true, data: { deleted: false } }
        : answer(path, body);
    simc = raider;
    await click(view.getByLabelText('Cancel the sim for Minechar'));
    expect(view.queryByRole('alert')).toBeNull();
    expect(block(view)!.textContent).not.toContain('Yours is next');
  });

  test('says why a sim failed, and dismisses it', async () => {
    simc = {
      ...raider,
      failed: [
        {
          id: 'jfailed01',
          cid: CID,
          content: 'raid-heroic',
          targets: 'st',
          message: 'No armory data.',
        },
      ],
    };
    const view = await open('mine');
    expect(block(view)!.textContent).toContain('No armory data. (Heroic)');
    await click(view.getByLabelText('Dismiss Minechar (Heroic)'));
    expect(deletes()).toEqual(['delete /simc/jfailed01']);
  });

  test.each([
    [{ waiting: 3, today: 3 }, false, null],
    [{ waiting: 3, today: 2 }, false, '2 more today'],
    [
      { waiting: 3, today: 0 },
      true,
      'That was your 6th sim today. Try again tomorrow.',
    ],
    [
      { waiting: 0, today: 4 },
      true,
      'You have 3 sims waiting. Wait for one to finish.',
    ],
  ])('the limit: %j', async (left, disabled, line) => {
    simc = { ...raider, left };
    const view = await open('mine');
    expect(simButton(view).disabled).toBe(disabled);
    const text = block(view)!.textContent;
    if (line) expect(text).toContain(line);
    else expect(text).not.toContain('today');
    const described = simButton(view).getAttribute('aria-describedby');
    expect(described && document.getElementById(described)?.textContent).toBe(
      disabled ? line : null,
    );
  });

  test('a healer gets the note and no button', async () => {
    server.docs['roster/team'] = {
      version: 3,
      data: {
        ...team,
        chars: {
          ...team.chars,
          [CID]: { ...team.chars[CID], class: 'PRIEST', spec: 257 },
        },
      },
    };
    const view = await open('mine');
    expect(block(view)!.textContent).toBe(
      'Healers use QE Live. Paste a QE Live link.',
    );
  });
});

describe('officers with a server v2', () => {
  beforeEach(async () => {
    await asOfficer();
    simc = officer;
  });

  test('My wishlist: the block on their own character, without limits', async () => {
    simc = {
      ...officer,
      queue: [job('jother01', OTHER), mine({ reason: 'weekly' })],
    };
    const view = await open('mine');
    expect(simButton(view).disabled).toBe(false);
    expect(block(view)!.textContent).toContain('1 sim before yours');
    expect(block(view)!.textContent).not.toContain('today');
    expect(view.getByLabelText('Cancel the sim for Minechar')).toBeTruthy();
  });

  test('My wishlist: a sim that was done already is no error', async () => {
    simc = { ...officer, queue: [mine()] };
    const view = await open('mine');
    const answer = server.loot;
    server.loot = async (path, body) =>
      path === '/simc/jmine001'
        ? { ok: true, data: { deleted: false } }
        : answer(path, body);
    await click(view.getByLabelText('Cancel the sim for Minechar'));
    expect(view.queryByRole('alert')).toBeNull();
  });

  test('Team: the choices count for the raid and By player', async () => {
    sims = {
      [OTHER]: {
        'raid-heroic.63.aoe': record({
          cid: OTHER,
          content: 'raid-heroic',
          targets: 'aoe',
          key: 'raid-heroic.63.aoe',
        }),
      },
    };
    const view = await open('team');
    await choose(view, 'Difficulty to sim', 'Heroic');
    await choose(view, 'Targets to sim', '5 targets');
    await byPlayer(view);
    await click(view.getByLabelText('Sim Minechar'));
    await click(view.getByLabelText('Sim Otherchar'));
    expect(view.baseElement.textContent).toContain(
      'Otherchar: Raidbots sim, 3d ago',
    );
    await click(view.getByText('Replace'));
    await click(view.getByText('Sim the raid'));
    await click(view.getByText('Keep them, sim the rest'));
    const what = '"content":"raid-heroic","targets":"aoe"';
    expect(posted()).toEqual([
      `post /simc {"cids":["${CID}"],${what}}`,
      `post /simc {"cids":["${OTHER}"],${what},"replace":true}`,
      `post /simc {"cids":"raid",${what}}`,
    ]);
  });

  test('Team: a waiting Mythic sim leaves a Sim button for Heroic', async () => {
    simc = { ...officer, queue: [mine({ targets: 'st' })] };
    const view = await open('team');
    await byPlayer(view);
    expect(view.queryByLabelText('Sim Minechar')).toBeNull();
    await choose(view, 'Difficulty to sim', 'Heroic');
    expect(view.getByLabelText('Sim Minechar')).toBeTruthy();
    expect(view.getByLabelText('Cancel the sim for Minechar')).toBeTruthy();
  });

  test('Team: the lines say Heroic and the targets', async () => {
    simc = {
      ...officer,
      running: {
        ...mine({ content: 'raid-heroic', targets: 'st' }),
        stage: 1,
        stages: 3,
      },
      queue: [{ ...job('jwaiting1', OTHER), targets: '2t' }],
      failed: [
        {
          id: 'jfailed01',
          cid: OTHER,
          content: 'raid-heroic',
          targets: 'aoe',
          message: 'No.',
        },
        {
          id: 'jfailed02',
          cid: OTHER,
          content: 'raid-myth',
          targets: 'st',
          message: 'Gone.',
        },
      ],
    };
    const view = await open('team');
    const panel = view.getByRole('region', { name: 'Our sims' });
    expect(within(panel).getByRole('status').textContent).toBe(
      'Simming Minechar (Heroic), 1 of 3 · 1 waiting (2 targets)',
    );
    expect(
      [...panel.querySelectorAll('li')].map((li) => li.textContent),
    ).toEqual(['Otherchar: No. (Heroic, 5 targets)', 'Otherchar: Gone.']);
    await byPlayer(view);
    expect(view.container.textContent).toContain('Simming (Heroic)');
    expect(view.container.textContent).toContain('Waiting (2 targets)');
  });

  test('Team: waiting sims of different kinds', async () => {
    simc = {
      ...officer,
      queue: [
        mine({ targets: 'st' }),
        { ...job('jwaiting1', OTHER), content: 'raid-heroic', targets: 'st' },
      ],
    };
    const view = await open('team');
    expect(
      within(view.getByRole('region', { name: 'Our sims' })).getByRole('status')
        .textContent,
    ).toBe('2 waiting (incl. Heroic)');
  });

  test('Settings: the raider switch', async () => {
    const view = await open('settings');
    const toggle = view.getByLabelText('Raiders can sim themselves');
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(view.container.textContent).toContain(
      '3 waiting and 6 a day, and never around raid time',
    );
    await click(toggle);
    expect(JSON.stringify(server.posts)).toContain(
      '{"op":"set","path":["sims","raiders"],"value":true}',
    );
  });

  test('Settings: Heroic levels leave the Mythic ones alone', async () => {
    server.docs['loot/settings'] = {
      version: 1,
      data: {
        v: 1,
        contents: {},
        seasons: {},
        responses: {},
        simLevels: { 1320: { ilvl: 700 } },
      },
    };
    sims = {
      [CID]: {
        'raid-heroic.63.st': record({
          content: 'raid-heroic',
          items: {
            '5': {
              journalEncounterId: 1,
              encounterId: 1,
              instanceId: 1320,
              slot: 'head',
              ilvl: 697,
              gain: 1,
              pct: 1,
            },
          },
        }),
      },
    };
    const view = await open('settings');
    const field = view.getByLabelText('Heroic item level, Second Boss');
    expect(
      view
        .getByLabelText('Heroic item level, First Boss')
        .getAttribute('placeholder'),
    ).toBe('697 from sims');
    // The Heroic sim says nothing about Mythic.
    expect(
      view.getByLabelText('Item level, First Boss').getAttribute('placeholder'),
    ).toBeNull();
    expect(view.container.textContent).toContain(
      'No Heroic item level yet for: Second Boss. These are not simmed on Heroic.',
    );
    fireEvent.change(field, { target: { value: '710' } });
    fireEvent.blur(field);
    await settle();
    const ops = JSON.stringify(server.posts);
    expect(ops).toContain(
      '{"op":"set","path":["simLevelsHeroic","1320"],"value":{"bosses":{"2":710}}}',
    );
    expect(ops).not.toContain('["simLevels",');
    expect(
      (
        view.getByLabelText(
          'Item level, All of Fixture Raid',
        ) as HTMLInputElement
      ).value,
    ).toBe('700');
  });
});

// ---- Late answers, and the other review findings --------------------------------------

const ALT = 'halt0001';
const withAlt = () => {
  server.docs['roster/team'] = {
    version: 3,
    data: {
      ...team,
      chars: {
        ...team.chars,
        [ALT]: { ...char('Zaltchar', 'p1'), status: 'alt' },
      },
    },
  };
};
const switchToAlt = async (view: View) => {
  fireEvent.change(view.getByLabelText('Character'), {
    target: { value: ALT },
  });
  await settle();
};
/** Keep the next answers of one call back until they are let through. */
const hold = (match: (path: string, body: unknown) => boolean) => {
  const answer = server.loot;
  const held: ((a?: Answer) => void)[] = [];
  server.loot = (path, body) =>
    match(path, body)
      ? new Promise((resolve) => {
          held.push((a) => resolve(a ?? answer(path, body)));
        })
      : answer(path, body);
  return async (a?: Answer) => {
    server.loot = answer;
    await act(async () => held.forEach((release) => release(a)));
    await settle();
  };
};
const untracked = (...contents: string[]) => {
  server.docs['loot/settings'] = {
    version: 1,
    data: {
      v: 1,
      contents: Object.fromEntries(contents.map((c) => [c, false])),
      seasons: {},
      responses: {},
    },
  };
};
const failure = (id: string, content: string, message: string) => ({
  id,
  cid: CID,
  content,
  targets: 'st',
  message,
});

describe('a late answer after another character was picked', () => {
  beforeEach(async () => {
    await asRaider();
    simc = raider;
    withAlt();
    sims = { [CID]: { 'raid-myth.63.st': record() } };
  });
  afterEach(asOfficer);

  test('asks nothing about the last character', async () => {
    const view = await open('mine');
    const release = hold((path) => path === '/sims');
    await click(simButton(view));
    await switchToAlt(view);
    expect(simButton(view).disabled).toBe(false);
    await release();
    expect(view.queryByText(/Replace pasted/)).toBeNull();
    expect(posted()).toEqual([]);
  });

  test('shows no error of the last one, and asks for the queue', async () => {
    sims = {};
    const view = await open('mine');
    const release = hold((path, body) => path === '/simc' && Boolean(body));
    await click(simButton(view));
    await switchToAlt(view);
    server.calls.length = 0;
    await release({ ok: false, status: 429, error: 'Too many.' });
    expect(view.queryByRole('alert')).toBeNull();
    expect(server.calls).toContain('get /simc');
    expect(simButton(view).disabled).toBe(false);
  });

  test("does not move the new character's page", async () => {
    sims = {};
    const view = await open('mine');
    await choose(view, 'Difficulty to sim', 'Heroic');
    const release = hold((path, body) => path === '/simc' && Boolean(body));
    await click(simButton(view));
    await switchToAlt(view);
    await release();
    expect(
      within(view.getByRole('group', { name: 'Sim content' }))
        .getByText('Raid Mythic')
        .closest('button')!
        .getAttribute('aria-pressed'),
    ).toBe('true');
  });

  test('a replace that was confirmed still goes, for that character', async () => {
    const view = await open('mine');
    await click(simButton(view));
    const release = hold((path) => path === '/sims');
    await click(view.getByText('Replace'));
    await switchToAlt(view);
    await release();
    expect(posted()).toEqual([
      `post /simc {"cids":["${CID}"],"content":"raid-myth","replace":true}`,
    ]);
    expect(simButton(view).disabled).toBe(false);
  });

  test('what replaces nothing is still started, for that character', async () => {
    sims = {};
    const view = await open('mine');
    const release = hold((path) => path === '/sims');
    await click(simButton(view));
    await switchToAlt(view);
    await release();
    expect(posted()).toEqual([
      `post /simc {"cids":["${CID}"],"content":"raid-myth"}`,
    ]);
    expect(simButton(view).disabled).toBe(false);
  });
});

describe('Not simmed lines', () => {
  beforeEach(asOfficer);
  const two = [
    failure('jfailed01', 'raid-myth', 'No armory data.'),
    failure('jfailed02', 'raid-heroic', 'No armory data.'),
  ];

  test.each(['mine', 'team'])(
    '%s: dismissing the Heroic one leaves the Mythic one',
    async (tab) => {
      simc = { ...officer, failed: two };
      const view = await open(tab);
      await click(view.getByLabelText('Dismiss Minechar (Heroic)'));
      expect(deletes()).toEqual(['delete /simc/jfailed02']);
    },
  );

  test('dismissing the Mythic failure leaves a kept Heroic sim', async () => {
    simc = { ...officer, failed: [two[0]] };
    started = { queued: [], kept: [CID], skipped: [] };
    const view = await open('mine');
    await choose(view, 'Difficulty to sim', 'Heroic');
    await click(simButton(view));
    await click(view.getByLabelText('Dismiss Minechar'));
    expect(deletes()).toEqual(['delete /simc/jfailed01']);
    expect(view.container.textContent).toContain(
      'Kept the pasted sim. (Heroic)',
    );
  });

  test.each(['mine', 'team'])(
    '%s: a kept Heroic sim does not hide a Mythic failure',
    async (tab) => {
      simc = { ...officer, failed: [two[0]] };
      started = { queued: [], kept: [CID], skipped: [] };
      const view = await open(tab);
      await choose(view, 'Difficulty to sim', 'Heroic');
      await click(
        tab === 'mine' ? simButton(view) : view.getByText('Sim the raid'),
      );
      const text = () => view.container.textContent;
      expect(text()).toContain('No armory data.');
      expect(text()).toContain('Kept the pasted sim. (Heroic)');
      await click(view.getByLabelText('Dismiss Minechar (Heroic)'));
      expect(text()).not.toContain('Kept the pasted sim.');
      expect(text()).toContain('No armory data.');
      expect(deletes()).toEqual([]);
    },
  );
});

describe('the place in line', () => {
  beforeEach(asOfficer);
  const weekly = { ...job('jweekly01', OTHER), reason: 'weekly' };

  test.each([
    ['as the server says', [weekly, mine({ ahead: 4 })], '4 sims before yours'],
    ['past the weekly ones', [weekly, mine()], 'Yours is next'],
    [
      'behind every asked-for one',
      [mine({ reason: 'weekly' }), job('jother01', OTHER)],
      '1 sim before yours',
    ],
  ])('%s', async (_, queue, line) => {
    simc = { ...officer, queue };
    const view = await open('mine');
    expect(within(block(view)!).getByRole('status').textContent).toContain(
      line,
    );
  });
});

describe('asking again from My wishlist', () => {
  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['setTimeout', 'clearTimeout'] });
  });
  afterEach(async () => {
    jest.useRealTimers();
    await asOfficer();
  });
  const after = async (ms: number) => {
    server.calls.length = 0;
    await act(async () => {
      jest.advanceTimersByTime(ms);
    });
    await settle();
    return server.calls.filter((c) => c === 'get /simc').length;
  };

  test('at the daily limit: now and then, until it lifts', async () => {
    await asRaider();
    simc = { ...raider, left: { waiting: 3, today: 0 } };
    const view = await open('mine');
    expect(await after(30000)).toBe(0);
    simc = raider;
    expect(await after(570000)).toBe(1);
    expect(simButton(view).disabled).toBe(false);
    expect(await after(600000)).toBe(0);
  });

  test('an officer on an older server: no polling', async () => {
    await asOfficer();
    simc = { ...idle, queue: [job('jwaiting1', CID)] };
    await open('mine');
    expect(await after(60000)).toBe(0);
  });
});

describe('only the tracked raid difficulties', () => {
  beforeEach(async () => {
    await asOfficer();
    simc = officer;
  });

  test('neither: the block asks nothing', async () => {
    untracked('raid-myth', 'raid-heroic');
    const view = await open('mine');
    expect(block(view)).toBeNull();
    expect(server.calls).not.toContain('get /simc');
  });

  test('Team offers no untracked Heroic', async () => {
    untracked('raid-heroic');
    const view = await open('team');
    expect(
      within(
        view.getByRole('group', { name: 'Difficulty to sim' }),
      ).queryByText('Heroic'),
    ).toBeNull();
  });

  test('Team sims what is tracked', async () => {
    untracked('raid-myth');
    const view = await open('team');
    await click(view.getByText('Sim the raid'));
    expect(posted()).toEqual([
      'post /simc {"cids":"raid","content":"raid-heroic"}',
    ]);
  });

  test('Team with neither: Mythic', async () => {
    untracked('raid-myth', 'raid-heroic');
    const view = await open('team');
    expect(view.queryByRole('group', { name: 'Difficulty to sim' })).toBeNull();
    await click(view.getByText('Sim the raid'));
    expect(posted()).toEqual([
      'post /simc {"cids":"raid","content":"raid-myth"}',
    ]);
  });

  test('Settings: no Heroic levels or warning', async () => {
    untracked('raid-heroic');
    const view = await open('settings');
    expect(view.getByText('Mythic item levels')).toBeTruthy();
    expect(view.container.textContent).not.toContain('Heroic item level');
  });
});

describe('what the question and the block keep', () => {
  beforeEach(asOfficer);

  test.each([
    ['Heroic', '1 target', 'Replace pasted Heroic sims?'],
    ['Heroic', '5 targets', 'Replace pasted Heroic sims (5 targets)?'],
    ['Mythic', '2 targets', 'Replace pasted sims (2 targets)?'],
  ])('the question names %s, %s', async (difficulty, targets, title) => {
    simc = officer;
    const content = difficulty === 'Heroic' ? 'raid-heroic' : 'raid-myth';
    const count = { '1 target': 'st', '2 targets': '2t', '5 targets': 'aoe' }[
      targets
    ] as 'st';
    sims = { [CID]: { a: record({ content, targets: count }) } };
    const view = await open('mine');
    await choose(view, 'Difficulty to sim', difficulty);
    await choose(view, 'Targets to sim', targets);
    await click(simButton(view));
    expect(view.getByRole('dialog').textContent).toContain(title);
  });

  test('another viewer starts with a clean block', async () => {
    simc = officer;
    const answer = server.loot;
    server.loot = async (path, body) =>
      path === '/simc' && body
        ? { ok: false, status: 400, error: 'No item level.' }
        : answer(path, body);
    const view = await open('mine');
    await click(simButton(view));
    expect(view.getByRole('alert').textContent).toBe('No item level.');
    server.viewAs = 'officer';
    try {
      await act(async () => {
        refreshPermissions();
      });
      await settle();
      expect(block(view)).not.toBeNull();
      expect(view.queryByRole('alert')).toBeNull();
    } finally {
      server.viewAs = null;
    }
  });

  test('a server gone back to v1 is asked for Mythic on one target', async () => {
    simc = officer;
    const view = await open('team');
    await choose(view, 'Difficulty to sim', 'Heroic');
    await choose(view, 'Targets to sim', '5 targets');
    simc = idle;
    act(() => live('lootSimQueue'));
    await settle();
    await click(view.getByText('Sim the raid'));
    expect(posted()).toEqual([
      'post /simc {"cids":"raid","content":"raid-myth"}',
    ]);
  });
});

describe('derive', () => {
  // Labels leave the year out only in the current year.
  beforeEach(() => {
    jest.useFakeTimers({
      now: new Date(2026, 11, 31, 22),
      doNotFake: [
        'setTimeout',
        'setInterval',
        'setImmediate',
        'queueMicrotask',
        'nextTick',
      ],
    });
  });
  afterEach(() => {
    jest.useRealTimers();
  });
  test('the tooltip carries the date, version and warnings', () => {
    const title = ownSimTitle(
      record({
        source: 'simc',
        simcVersion: '1100-01',
        simmedAt: new Date(2026, 11, 31, 21, 0).getTime(),
        warnings: ['Skipped one item.'],
      }),
    );
    expect(title).toBe(
      'Simmed Dec 31, 9:00 PM with SimulationCraft 1100-01.\nLeaves out the Omnium talents.\nSkipped one item.',
    );
  });

  test('the raid is its mains on a card', () => {
    const chars = {
      a: { ...char('A', 'p1'), status: 'main' },
      b: { ...char('B', 'p1'), status: 'alt' },
      c: { ...char('C', 'p1'), status: 'inactive' },
      d: { ...char('D', 'gone'), status: 'main' },
    };
    expect(raidMains({ ...team, chars } as never).map((c) => c.cid)).toEqual([
      'a',
    ]);
  });

  test('a source this app does not know is just "Sim"', () => {
    expect(simSourceLabel('simc')).toBe('Our sim');
    expect(simSourceLabel('other')).toBe('Sim');
  });

  test('only a pasted Mythic sim of the spec would be replaced', () => {
    const all = {
      [CID]: {
        a: record({ source: 'simc' }),
        b: record({ content: 'mplus' }),
        c: record({ specId: 64 }),
      },
      [OTHER]: { d: record({ cid: OTHER, source: 'qelive' }) },
    };
    const who = (spec: number) =>
      pastedSims(all, [
        { cid: CID, spec },
        { cid: OTHER, spec },
      ]).map((s) => s.cid);
    expect(who(63)).toEqual([OTHER]);
    expect(who(0)).toEqual([CID, OTHER]);
  });

  test('boss levels come from current pasted Raidbots sims of the raid', () => {
    const item = {
      journalEncounterId: 1,
      encounterId: 1,
      instanceId: 1320,
      slot: 'head',
      ilvl: 710,
      gain: 1,
      pct: 1,
    };
    const levels = (over: Partial<SimRecord>, old = false) =>
      pastedBossLevels(
        { [CID]: { a: record({ items: { '5': item }, ...over }) } },
        table.raids,
        () => old,
      );
    expect(levels({})).toEqual({ 1: 710 });
    expect(levels({ source: 'simc' })).toEqual({});
    expect(levels({ content: 'raid-heroic' })).toEqual({});
    expect(levels({}, true)).toEqual({});
  });

  test('one line per reason', () => {
    expect(
      notSimmed(
        [
          { cid: 'a', message: 'x' },
          { cid: 'b', message: 'x' },
          { cid: 'a', message: 'x' },
        ],
        (cid) => cid.toUpperCase(),
      ),
    ).toEqual([
      { message: 'x', note: '', ids: [], cids: ['a', 'b'], names: 'A, B' },
    ]);
  });
});
