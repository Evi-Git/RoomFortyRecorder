/** @jest-environment jsdom */
// Plans > Aura sounds: the guild's sound rules, live between officers.
import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { Pages } from 'main/types';

type Request = Record<string, unknown> & { action: string };

const ROOT = path.resolve(__dirname, '../../../..');
let can = { planView: true, planEditAll: true };
let oldServer = false;
let noDebuffs = false;
/** The server hasn't read the old pulls yet. */
let unread = false;
let away = false;
let failing: string[] = [];
let held: ((encounterId: number) => Promise<void>) | null = null;
let listed: unknown[] = [];
let docs: Record<string, { version: number; data: unknown }> = {};
const sent: unknown[][] = [];
const got: Request[] = [];
const played: unknown[] = [];
const listeners: ((payload: unknown) => void)[] = [];

const debuff = (id: number, name: string, extra = {}) => ({
  id,
  name,
  pulls: 3,
  people: 4,
  seconds: 12,
  typical: 8,
  stacks: 0,
  ...extra,
});

window.electron = {
  ipcRenderer: {
    on: (channel: string, fn: (payload: unknown) => void) => {
      if (channel === 'liveEvent') listeners.push(fn);
      return () => {};
    },
    sendSync: () => undefined,
    sendMessage: () => {},
    invoke: async (channel: string, [req]: [Request]) => {
      if (channel === 'toolkitSound') {
        played.push(req);
        return null;
      }
      if (channel !== 'pullDesk') return null;
      got.push(req);
      const gone = { ok: false, error: 'Unknown API route', status: 404 };
      if (req.action === 'permissionsMe')
        return {
          ok: true,
          data: { owner: false, viewAs: null, roles: [], can },
        };
      if (req.action === 'planBosses')
        return {
          ok: true,
          data: {
            bosses: [
              ...[16, 15].map((difficultyId) => ({
                encounterId: 3182,
                encounterName: 'Fixture Boss',
                difficultyId,
                pulls: 5,
                kills: 1,
                lastPullAt: difficultyId,
                hasTimeline: true,
              })),
            ],
          },
        };
      if (away && ['auraList', 'planDebuffs'].includes(req.action as string))
        return { ok: false, error: 'connect ECONNREFUSED' };
      if (req.action === 'auraList')
        return oldServer ? gone : { ok: true, data: { docs: listed } };
      if (req.action === 'planDebuffs') {
        if (noDebuffs) return gone;
        if (unread) return { ok: true, data: { pulls: 0, debuffs: [] } };
        if (held) await held(req.encounterId as number);
        if (req.encounterId === 3183)
          return {
            ok: true,
            data: { pulls: 1, debuffs: [debuff(900103, 'Other Boss Mark')] },
          };
        const debuffs =
          req.difficultyId === 16
            ? [debuff(900101, 'Berserk'), debuff(900102, 'Synthetic Brand')]
            : [debuff(900102, 'Synthetic Brand', { pulls: 7, stacks: 3 })];
        return { ok: true, data: { pulls: 9, debuffs } };
      }
      if (req.action === 'docGet' && failing.includes(req.id as string))
        return { ok: false, error: 'Server error', status: 500 };
      if (req.action === 'docGet' && req.type === 'auras') {
        const doc = docs[req.id as string] ?? {
          version: 0,
          data: { rules: {} },
        };
        return { ok: true, data: structuredClone(doc) };
      }
      if (req.action === 'docOps') {
        sent.push(req.ops as unknown[]);
        const id = req.id as string;
        const doc = docs[id] ?? { version: 0, data: { rules: {} } };
        const { applyOps } = jest.requireActual('../../../renderer/plans/sync');
        docs[id] = {
          version: doc.version + 1,
          data: applyOps(doc.data, req.ops),
        };
        return { ok: true, data: { version: docs[id].version } };
      }
      if (req.action === 'docSince')
        return { ok: true, data: { version: 0, batches: [] } };
      return gone;
    },
  },
} as unknown as typeof window.electron;
globalThis.ResizeObserver ??= class {
  observe() {}

  disconnect() {}

  unobserve() {}
};
globalThis.structuredClone ??= <T,>(v: T): T => JSON.parse(JSON.stringify(v));
jest.mock('../../../renderer/logs/SpellIcon', () => ({
  __esModule: true,
  default: () => null,
  useSpell: (id: number) => (id ? { name: `Looked up ${id}` } : null),
  // The server knows no spell 900000.
  loadSpellTexts: async (ids: number[]) =>
    new Map(
      ids
        .filter((id) => id !== 900000)
        .map((id) => [id, { name: `Looked up ${id}` }]),
    ),
}));
jest.mock('../../../renderer/images', () => ({ specImages: {} }));
jest.mock('../../../renderer/addon/useAddonSync', () => ({
  useAddonSync: () => ({ status: null, syncNow: async () => ({ ok: true }) }),
}));

const PlansPage = require('../../../renderer/plans/PlansPage').default;
const model = require('../../../renderer/plans/auras/model');
const { refreshPermissions } = require('../../../renderer/usePermissions');

const contract = JSON.parse(
  fs.readFileSync(
    path.join(ROOT, 'tools/addon/aura-rules-contract.json'),
    'utf8',
  ),
);

/** The server's own op check (guild-cloud-server/aura-rules.mjs). */
const serverSays = (ops: unknown[]) =>
  JSON.parse(
    execFileSync(process.execPath, [
      '--input-type=module',
      '-e',
      `const { validateAuraOp } = await import(${JSON.stringify(
        `file://${path.join(ROOT, 'guild-cloud-server/aura-rules.mjs')}`,
      )});
       process.stdout.write(JSON.stringify(${JSON.stringify(ops)}.map(validateAuraOp)));`,
    ]).toString(),
  );

const RULE = {
  spellId: 900101,
  name: 'Synthetic Brand',
  on: 'gain',
  unit: 'me',
  sound: 'Ping -Toolkit',
};

// Every sound in the open picker is a lot for jsdom on a busy machine.
jest.setTimeout(20000);

const settle = async () => {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(400);
  });
};

const open = async () => {
  localStorage.setItem('rf-plans-view', 'auras');
  render(<PlansPage />);
  await act(async () => {
    await refreshPermissions();
  });
  await settle();
};

const card = (name = 'Synthetic Brand') =>
  within(screen.getByRole('listitem', { name: `${name} sound` }));

const openPicker = () => {
  fireEvent.click(card().getByRole('button', { name: /^Sound:/ }));
};
const pickSound = (search: string, name: string) => {
  openPicker();
  const list = within(screen.getByRole('dialog', { name: 'Pick a sound' }));
  fireEvent.change(list.getByLabelText('Search sounds'), {
    target: { value: search },
  });
  fireEvent.click(list.getByRole('button', { name }));
};

beforeEach(() => {
  jest.useFakeTimers();
  can = { planView: true, planEditAll: true };
  oldServer = false;
  noDebuffs = false;
  unread = false;
  away = false;
  listed = [];
  failing = [];
  held = null;
  docs = {};
  sent.length = 0;
  got.length = 0;
  played.length = 0;
});
afterEach(() => {
  jest.useRealTimers();
});

const stored = (rule: object = RULE) => {
  docs['3182'] = { version: 1, data: { rules: { uaaa000001: rule } } };
};

test('debuffs of every difficulty merge, and one click makes a rule the server accepts', async () => {
  await open();
  const rows = within(
    screen.getByRole('list', { name: 'Debuffs from our pulls' }),
  ).getAllByRole('button');
  expect(rows.map((r) => r.textContent)).toEqual([
    'Synthetic Brand10 pulls · 4 people · 8 s · 3 stacks',
    'Berserk3 pulls · 4 people · 8 s',
  ]);
  fireEvent.click(rows[0]);
  fireEvent.click(rows[1]);
  await settle();
  const ops = sent.flat() as {
    op: string;
    path: string[];
    value: Record<string, unknown>;
  }[];
  expect(ops.map((o) => [o.op, o.path[0], o.value])).toEqual([
    [
      'set',
      'rules',
      {
        spellId: 900102,
        name: 'Synthetic Brand',
        on: 'gain',
        unit: 'me',
        sound: model.DEFAULT_SOUND,
      },
    ],
    [
      'set',
      'rules',
      {
        spellId: 900101,
        name: 'Berserk',
        on: 'gain',
        unit: 'me',
        sound: 'Berserk -Toolkit voice',
      },
    ],
  ]);
  expect(serverSays(ops)).toEqual([true, true]);
  expect(model.LIMITS).toEqual({
    rules: contract.limits.rulesPerDoc,
    name: contract.limits.name,
    sound: contract.limits.sound,
    who: contract.limits.who,
  });
  expect(screen.getAllByRole('listitem', { name: / sound$/ })).toHaveLength(2);
});

test('any spell can be added by its ID, also for every boss', async () => {
  await open();
  fireEvent.change(screen.getByLabelText('Boss'), {
    target: { value: 'always' },
  });
  await settle();
  expect(screen.getByText(/Pick a boss to choose/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Another spell by ID'), {
    target: { value: '900999' },
  });
  await settle();
  fireEvent.click(screen.getByRole('button', { name: 'Add' }));
  await settle();
  expect(got.find((r) => r.action === 'docOps')).toMatchObject({
    id: 'always',
  });
  expect(sent.flat()).toMatchObject([
    { value: { spellId: 900999, name: 'Looked up 900999' } },
  ]);
  expect(serverSays(sent.flat())).toEqual([true]);
});

test('each control sends one small op the server accepts, and unknown fields stay', async () => {
  stored({ ...RULE, volume: 3 });
  await open();
  const at = (field: string) => ['rules', 'uaaa000001', field];
  const step = async (act_: () => void, op: object) => {
    sent.length = 0;
    act_();
    await settle();
    expect(sent.flat()).toEqual([op]);
    expect(serverSays(sent.flat())).toEqual([true]);
  };
  const select = (name: string | RegExp, value: string) => () => {
    fireEvent.change(card().getByLabelText(name), { target: { value } });
  };
  const press = (name: string) => () => {
    fireEvent.click(card().getByRole('button', { name }));
  };
  await step(select('Whose debuff', 'raid'), {
    op: 'set',
    path: at('unit'),
    value: 'raid',
  });
  expect(card().getByText(/can play often/)).toBeTruthy();
  await step(select('When', 'stack'), {
    op: 'set',
    path: at('on'),
    value: 'stack',
  });
  expect(card().getByText('Plays on every stack added.')).toBeTruthy();
  await step(() => pickSound('berserk', 'Berserk -Toolkit voice'), {
    op: 'set',
    path: at('sound'),
    value: 'Berserk -Toolkit voice',
  });
  await step(select('How often', '2'), {
    op: 'set',
    path: at('every'),
    value: 2,
  });
  await step(select('How often', ''), { op: 'del', path: at('every') });
  await step(select('Add who hears it', 'tank'), {
    op: 'set',
    path: at('who'),
    value: ['tank'],
  });
  await step(press('Remove Tanks'), { op: 'del', path: at('who') });
  await step(press('LFR'), {
    op: 'set',
    path: at('diffs'),
    value: [14, 15, 16],
  });
  await step(press('LFR'), { op: 'del', path: at('diffs') });
  const toggle = () => {
    fireEvent.click(card().getByRole('switch'));
  };
  await step(toggle, { op: 'set', path: at('off'), value: true });
  await step(toggle, { op: 'del', path: at('off') });
});

test('the sound picker groups, searches, plays and takes a typed name', async () => {
  stored({ ...RULE, sound: 'My Horn' });
  await open();
  openPicker();
  // Label and DOM queries: a role query over 800 sounds takes seconds.
  const dialog = screen.getByRole('dialog', { name: 'Pick a sound' });
  const list = within(dialog);
  expect(
    [...dialog.querySelectorAll('[role="group"]')].map((g) =>
      g.getAttribute('aria-label'),
    ),
  ).toEqual(['Alerts', 'Voice', 'Other in use']);
  fireEvent.click(list.getByLabelText('Hear Ping -Toolkit'));
  await settle();
  expect(played).toEqual([model.soundFile('Ping -Toolkit')]);
  expect(sent).toEqual([]);
  const search = list.getByLabelText('Search sounds');
  fireEvent.keyDown(search, { key: 'ArrowDown' });
  expect(document.activeElement?.textContent).toBe('Raid Warning');
  fireEvent.change(search, { target: { value: 'Some Addon Horn' } });
  fireEvent.keyDown(search, { key: 'Enter' });
  await settle();
  expect(sent.flat()).toEqual([
    {
      op: 'set',
      path: ['rules', 'uaaa000001', 'sound'],
      value: 'Some Addon Horn',
    },
  ]);
  expect(screen.queryByRole('dialog', { name: 'Pick a sound' })).toBeNull();
});

test('a deleted rule comes back with Ctrl+Z', async () => {
  stored();
  await open();
  fireEvent.click(card().getByRole('button', { name: /^Delete/ }));
  await settle();
  expect(screen.queryByRole('listitem', { name: / sound$/ })).toBeNull();
  fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
  await settle();
  expect(sent.flat()).toEqual([
    { op: 'del', path: ['rules', 'uaaa000001'] },
    { op: 'set', path: ['rules', 'uaaa000001'], value: RULE },
  ]);
});

test('without planEditAll the rules can only be read and heard', async () => {
  can = { planView: true, planEditAll: false };
  stored({ ...RULE, off: true });
  await open();
  expect(card().getByText('Off')).toBeTruthy();
  expect(card().queryByRole('switch')).toBeNull();
  expect(card().queryByRole('button', { name: /^Delete/ })).toBeNull();
  expect(card().queryByLabelText('Add who hears it')).toBeNull();
  expect(
    (card().getByLabelText('Whose debuff') as HTMLSelectElement).disabled,
  ).toBe(true);
  expect(
    (card().getByRole('button', { name: /^Sound:/ }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  // A change that gets through a disabled control is still not sent.
  fireEvent.change(card().getByLabelText('Whose debuff'), {
    target: { value: 'raid' },
  });
  await settle();
  expect(sent).toEqual([]);
  expect(screen.queryByRole('region', { name: 'Add a sound' })).toBeNull();
  expect(
    (card().getByRole('button', { name: /^Play/ }) as HTMLButtonElement)
      .disabled,
  ).toBe(false);
});

test('an older server says it needs the update and no document is opened', async () => {
  oldServer = true;
  await open();
  expect(screen.getByText(/needs an update for aura sounds/)).toBeTruthy();
  expect(got.some((r) => r.action === 'docGet' && r.type === 'auras')).toBe(
    false,
  );
});

test("a list the server can't read is said out loud", async () => {
  listed = [{ id: '3182', broken: true }];
  await open();
  expect(screen.getByRole('alert').textContent).toMatch(
    /can't read the sounds of Fixture Boss\./,
  );
  listed = [];
});

test("another officer's change shows up", async () => {
  stored();
  await open();
  await act(async () => {
    listeners.forEach((fn) =>
      fn({
        event: 'doc',
        data: {
          type: 'auras',
          id: '3182',
          version: 2,
          opId: 'theirs',
          ops: [
            { op: 'set', path: ['rules', 'uaaa000001', 'on'], value: 'fade' },
          ],
        },
      }),
    );
  });
  expect((card().getByLabelText('When') as HTMLSelectElement).value).toBe(
    'fade',
  );
});

test('every sound the page offers is in the pack', () => {
  const pack = path.join(ROOT, 'assets/addon-sounds/RoomForty_Sounds');
  const toolkit = model
    .soundGroups([])
    .flatMap((g: { names: string[] }) => g.names)
    .filter((n: string) => !['Raid Warning', 'Ready Check'].includes(n));
  expect(toolkit).toContain(model.DEFAULT_SOUND);
  toolkit.forEach((name: string) => {
    expect(fs.existsSync(path.join(pack, model.soundFile(name)))).toBe(true);
  });
  expect(model.ruleWarnings({ ...RULE, sound: 'Ready Check' })).toHaveLength(0);
  expect(model.ruleWarnings({ ...RULE, sound: 'Alarm Clock' })).toHaveLength(1);
  expect(model.ruleWarnings({ ...RULE, sound: 'Raid Warning' })).toHaveLength(
    0,
  );
});

test('the palette entry opens the view', async () => {
  const { setPageTarget } = require('../../../renderer/nav/targets');
  const { destinationById } = require('../../../renderer/nav/destinations');
  localStorage.setItem('rf-plans-view', 'timeline');
  const { to } = destinationById('plans-auras');
  setPageTarget(to.page, to.target);
  render(<PlansPage />);
  await settle();
  expect(screen.getByTestId('aura-sounds')).toBeTruthy();
});

test("a waiting edit of a rule someone deleted isn't drawn as half a rule", () => {
  const { viewOf } = require('../../../renderer/plans/sync');
  const state = {
    base: { rules: {} },
    version: 2,
    accepted: {},
    pending: [
      { opId: 'a', ops: model.setRuleField('uaaa000001', 'on', 'fade') },
    ],
  };
  expect(viewOf(state, 'auras')).toEqual({ rules: {} });
});

const target = async (to: object) => {
  const { setPageTarget } = require('../../../renderer/nav/targets');
  await act(async () => {
    setPageTarget(Pages.Plans, to);
  });
  await settle();
};

test('a boss with sounds but no pulls is in the box by its number', async () => {
  listed = [{ id: '3999', rules: 1 }];
  await open();
  const box = screen.getByLabelText('Boss') as HTMLSelectElement;
  expect([...box.options].map((o) => o.textContent)).toContain('Boss 3999 (1)');
  fireEvent.change(box, { target: { value: '3999' } });
  await settle();
  // The planner has no such boss, so it stays: the box must still show it.
  await target({ encounterId: 4000, difficultyId: 16, view: 'auras' });
  expect((screen.getByLabelText('Boss') as HTMLSelectElement).value).toBe(
    '4000',
  );
});

test("a link to a boss's plan leaves the sounds and Every boss", async () => {
  await open();
  const box = () => screen.getByLabelText('Boss') as HTMLSelectElement;
  fireEvent.change(box(), { target: { value: 'always' } });
  await target({ encounterId: 3182, difficultyId: 16, view: 'auras' });
  expect(box().value).toBe('3182');
  await target({ encounterId: 3182, difficultyId: 16 });
  expect(screen.queryByTestId('aura-sounds')).toBeNull();
});

test("Ctrl+Z works from a select, and the planner's shortcuts stay out", async () => {
  stored();
  await open();
  const unit = () => card().getByLabelText('Whose debuff');
  fireEvent.change(unit(), { target: { value: 'boss' } });
  await settle();
  sent.length = 0;
  fireEvent.keyDown(unit(), { key: 'z', ctrlKey: true });
  await settle();
  expect(sent.flat()).toEqual([
    { op: 'set', path: ['rules', 'uaaa000001', 'unit'], value: 'me' },
  ]);
  fireEvent.keyDown(unit(), { key: 'y', ctrlKey: true });
  await settle();
  expect(sent.flat()).toHaveLength(2);
});

test('read-only: nothing takes Ctrl+Z, the planner included', async () => {
  can = { planView: true, planEditAll: false };
  await open();
  // True: nobody called preventDefault.
  expect(fireEvent.keyDown(window, { key: 'z', ctrlKey: true })).toBe(true);
});

test('a spell is added once its name is here, or without one', async () => {
  await open();
  const type = (value: string) => {
    fireEvent.change(screen.getByLabelText('Another spell by ID'), {
      target: { value },
    });
  };
  const add = () =>
    screen.getByRole('button', { name: 'Add' }) as HTMLButtonElement;
  type('900000');
  expect(add().disabled).toBe(true);
  fireEvent.keyDown(screen.getByLabelText('Another spell by ID'), {
    key: 'Enter',
  });
  await settle();
  expect(sent).toEqual([]);
  expect(screen.getByText('No spell found with this ID')).toBeTruthy();
  fireEvent.click(add());
  await settle();
  expect(sent.flat()).toMatchObject([{ value: { name: 'Spell 900000' } }]);
  // The card shows the name once the app has it.
  expect(card('Looked up 900000')).toBeTruthy();
});

test('no second rule the same as a default one, but one for another when', async () => {
  await open();
  const row = () =>
    screen.getByRole('button', { name: /^Berserk/ }) as HTMLButtonElement;
  for (const label of ['', 'Add: when it ends', 'Add: when it gains a stack']) {
    expect(row().textContent).toContain(label);
    fireEvent.click(row());
    await settle();
    await settle();
  }
  expect(row().disabled).toBe(true);
  expect(row().textContent).toContain('Added');
  expect(
    sent.flat().map((o) => (o as { value: { on: string } }).value.on),
  ).toEqual(['gain', 'fade', 'stack']);
});

test("the page says when the guild's rules need more than the game has", async () => {
  const raid = { ...RULE, unit: 'raid' };
  const many = (n: number, extra = {}) =>
    Object.fromEntries(
      Array.from({ length: n }, (_, i) => [
        `ubbb00000${i}`,
        { ...raid, spellId: 800000 + i, ...extra },
      ]),
    );
  listed = [{ id: '3999', rules: 6 }];
  docs['3999'] = { version: 1, data: { rules: many(6) } };
  stored();
  await open();
  // 6 x 30 + 1 on this boss.
  expect(screen.queryByText(/sound places for a raider/)).toBeNull();
  fireEvent.change(card().getByLabelText('Whose debuff'), {
    target: { value: 'raid' },
  });
  await settle();
  expect(screen.getByText(/can need 210 sound places/)).toBeTruthy();
  expect(card().getByText(/30 in a full raid/)).toBeTruthy();
  expect(
    model.placesNeeded([
      { ...raid, diffs: [15] },
      { ...raid, diffs: [16] },
      { ...raid, off: true },
      { ...RULE, unit: 'boss' },
    ]),
  ).toBe(35);
  // 20 raiders in Mythic.
  expect(model.placesNeeded([{ ...raid, diffs: [16] }])).toBe(20);
  // The same moment, unit, spell and sound is one registration.
  expect(model.placesNeeded([raid, { ...raid, who: ['tank'] }])).toBe(30);
  expect(model.placesNeeded([raid, { ...raid, sound: 'Raid Warning' }])).toBe(
    60,
  );
  expect(model.ruleWarnings({ ...raid, diffs: [16] })[0]).toMatch(
    /20 in Mythic/,
  );
  expect(screen.getByText(/some may not play/)).toBeTruthy();
});

test("the only difficulty picked can't be taken away", async () => {
  stored({ ...RULE, diffs: [16] });
  await open();
  const mythic = card().getByRole('button', {
    name: 'Mythic',
  }) as HTMLButtonElement;
  expect(mythic.disabled).toBe(true);
  expect(mythic.title).toBe('At least one difficulty');
});

test('an old server without the debuff list says so', async () => {
  noDebuffs = true;
  await open();
  expect(screen.getByText(/needs an update to list debuffs/)).toBeTruthy();
});

const live = async (event: string) => {
  await act(async () => {
    listeners.forEach((fn) => fn({ event }));
  });
  await settle();
};

test('an empty list asks again every 30 seconds, and stops once it has debuffs', async () => {
  unread = true;
  await open();
  expect(screen.getByText(/After a server update it can take/)).toBeTruthy();
  unread = false;
  await act(async () => {
    jest.advanceTimersByTime(30000);
  });
  await settle();
  expect(screen.getByRole('button', { name: /Synthetic Brand/ })).toBeTruthy();
  const asked = got.filter((r) => r.action === 'planDebuffs').length;
  await act(async () => {
    jest.advanceTimersByTime(90000);
  });
  await live('resync');
  expect(got.filter((r) => r.action === 'planDebuffs')).toHaveLength(asked);
});

test('"needs an update" goes away after the update, also when the first ask fails', async () => {
  oldServer = true;
  await open();
  expect(screen.getByText(/needs an update for aura sounds/)).toBeTruthy();
  oldServer = false;
  away = true;
  await live('resync');
  away = false;
  expect(screen.queryByText(/needs an update for aura sounds/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /try again/i }));
  await settle();
  expect(screen.getByRole('button', { name: /Synthetic Brand/ })).toBeTruthy();
});

test('a server that is away for a moment leaves the page as it was', async () => {
  unread = true;
  listed = [{ id: '3999', rules: 4 }];
  await open();
  const options = () => screen.getAllByRole('combobox')[0].textContent;
  const before = options();
  expect(before).toContain('3999');
  away = true;
  await act(async () => {
    jest.advanceTimersByTime(30000);
  });
  await live('resync');
  expect(screen.getByText(/After a server update it can take/)).toBeTruthy();
  expect(options()).toBe(before);
  away = false;
  unread = false;
  await live('resync');
  expect(screen.getByRole('button', { name: /Synthetic Brand/ })).toBeTruthy();
});

test('an open page notices that the server was updated', async () => {
  oldServer = true;
  noDebuffs = true;
  await open();
  expect(screen.getByText(/needs an update for aura sounds/)).toBeTruthy();
  oldServer = false;
  noDebuffs = false;
  await live('resync');
  expect(screen.queryByText(/needs an update/)).toBeNull();
  expect(screen.getByRole('button', { name: /Synthetic Brand/ })).toBeTruthy();
});

// Rendered alone: on the page the list also goes away while the next boss's
// rules load, which would hide a broken `key`.
test("a late debuff list of the boss you left doesn't show", async () => {
  const AddAura = require('../../../renderer/plans/auras/AddAura').default;
  const waiting: Record<number, (() => void)[]> = {};
  held = (id) =>
    new Promise<void>((resolve) => {
      (waiting[id] ??= []).push(resolve);
    });
  /** Answer what is waiting for a boss. */
  const answer = async (id: number) => {
    await act(async () => waiting[id].splice(0).forEach((done) => done()));
  };
  const of = (encounterId: number) => (
    <AddAura
      encounterId={encounterId}
      difficulties="16"
      nextOn={() => 'gain'}
      full={false}
      onAdd={() => {}}
    />
  );
  const listOf = (name: RegExp) => screen.queryByRole('button', { name });
  const view = render(of(3182));
  await answer(3182);
  expect(listOf(/^Berserk/)).toBeTruthy();
  view.rerender(of(3183));
  // Still on its way: the last boss's list is gone.
  expect(listOf(/^Berserk/)).toBeNull();
  view.rerender(of(3182));
  await answer(3182);
  await answer(3183);
  expect(listOf(/^Berserk/)).toBeTruthy();
  expect(listOf(/^Other Boss/)).toBeNull();
});

test('a boss with sounds but no pulls can be picked and gets the new rules', async () => {
  listed = [{ id: '3999', rules: 1 }];
  docs['3999'] = {
    version: 1,
    data: { rules: { uccc000001: { ...RULE, name: 'Old Mark' } } },
  };
  await open();
  const box = () => screen.getByLabelText('Boss') as HTMLSelectElement;
  fireEvent.change(box(), { target: { value: '3999' } });
  await settle();
  expect(box().value).toBe('3999');
  expect(card('Old Mark')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Another spell by ID'), {
    target: { value: '900999' },
  });
  await settle();
  got.length = 0;
  fireEvent.click(screen.getByRole('button', { name: 'Add' }));
  await settle();
  expect(got.filter((r) => r.action === 'docOps').map((r) => r.id)).toEqual([
    '3999',
  ]);
  // Back to a boss the planner has.
  fireEvent.change(box(), { target: { value: '3182' } });
  await settle();
  expect(box().value).toBe('3182');
});

test('two quick clicks on a debuff make one rule', async () => {
  await open();
  const row = () => screen.getByRole('button', { name: /^Berserk/ });
  fireEvent.click(row());
  await act(async () => {
    await jest.advanceTimersByTimeAsync(150);
  });
  fireEvent.click(row());
  await settle();
  expect(sent.flat()).toHaveLength(1);
});

test('Enter in the picker: nothing without a search, a whole name first', async () => {
  stored();
  await open();
  const enter = async (value: string) => {
    openPicker();
    const search = screen.getByLabelText('Search sounds');
    fireEvent.change(search, { target: { value } });
    fireEvent.keyDown(search, { key: 'Enter' });
    await settle();
  };
  const sounds = () => sent.flat().map((o) => (o as { value: string }).value);
  await enter('');
  expect(sounds()).toEqual([]);
  expect(screen.getByRole('dialog', { name: 'Pick a sound' })).toBeTruthy();
  openPicker();
  await enter('left');
  await enter('In');
  await enter('raid warning');
  expect(sounds()).toEqual([
    'Left -Toolkit voice',
    'In -Toolkit voice',
    'Raid Warning',
  ]);
});

test('the arrows move from a Play button to the next row', async () => {
  stored();
  await open();
  openPicker();
  const play = () => screen.getByLabelText('Hear Glass tap (low) -Toolkit');
  play().focus();
  fireEvent.keyDown(play(), { key: 'ArrowDown' });
  expect(document.activeElement?.textContent).toBe('Glass tap (high)');
  play().focus();
  fireEvent.keyDown(play(), { key: 'ArrowUp' });
  expect(document.activeElement?.textContent).toBe('Glass tap');
});

test("a list that didn't load: the count says it is incomplete", async () => {
  const rules = (n: number) =>
    Object.fromEntries(
      Array.from({ length: n }, (_, i) => [
        `uddd00000${i}`,
        { ...RULE, unit: 'raid', spellId: 800000 + i },
      ]),
    );
  listed = [
    { id: '3998', rules: 1 },
    { id: '3999', rules: 7 },
  ];
  failing = ['3998'];
  docs['3999'] = { version: 1, data: { rules: rules(1) } };
  stored();
  await open();
  expect(screen.getByText(/count .* is incomplete/)).toBeTruthy();
  expect(screen.queryByText(/may not play/)).toBeNull();
});

test('known to be over with a list missing: it says at least', async () => {
  listed = [
    { id: '3998', rules: 1 },
    { id: '3999', rules: 7 },
  ];
  failing = ['3998'];
  docs['3999'] = {
    version: 1,
    data: {
      rules: Object.fromEntries(
        Array.from({ length: 7 }, (_, i) => [
          `uddd00000${i}`,
          { ...RULE, unit: 'raid', spellId: 800000 + i },
        ]),
      ),
    },
  };
  await open();
  expect(screen.getByText(/at least 210 sound places/)).toBeTruthy();
  expect(screen.getByText(/incomplete/)).toBeTruthy();
});
