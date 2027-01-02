/** @jest-environment jsdom */
// Plans > Aura sounds: the guild's sound and picture rules, live between officers.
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
/** Off: a server from before pictures, as in the tests of sounds only. */
let knowsPictures = false;
/** The debuffs by difficulty, instead of the usual ones. */
let seenNow: Record<number, unknown[]> | null = null;
let failing: string[] = [];
let listFails = false;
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
      if (req.action === 'auraList') {
        if (listFails) return { ok: false, error: 'Server error', status: 500 };
        return oldServer
          ? gone
          : {
              ok: true,
              data: { docs: listed, ...(knowsPictures && { pictures: true }) },
            };
      }
      if (req.action === 'planDebuffs') {
        if (noDebuffs) return gone;
        if (unread) return { ok: true, data: { pulls: 0, debuffs: [] } };
        if (held) await held(req.encounterId as number);
        if (seenNow)
          return {
            ok: true,
            data: { pulls: 3, debuffs: seenNow[req.difficultyId as number] },
          };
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

/**
 * What the server does with a batch on a boss's document: "ok", or what it says
 * about the first op it refuses. Its own code, op by op as it applies them.
 */
const serverTakes = (data: unknown, ops: unknown[]) =>
  execFileSync(process.execPath, [
    '--input-type=module',
    '-e',
    `const at = ${JSON.stringify(`file://${path.join(ROOT, 'guild-cloud-server')}/`)};
     const { auraDocType: type } = await import(at + 'aura-rules.mjs');
     const { applyOp } = await import(at + 'collab.mjs');
     let data = ${JSON.stringify(data)};
     let said = 'ok';
     for (const op of ${JSON.stringify(ops)}) {
       const ctx = { id: '3182', can: async () => true };
       const answers = [type.validate(op), await type.authorize({}, op, { data }, ctx)];
       const no = answers.find((a) => a !== true);
       if (no) { said = no; break; }
       data = applyOp(data, op);
     }
     process.stdout.write(said);`,
  ]).toString();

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
  knowsPictures = false;
  seenNow = null;
  listFails = false;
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
  knowsPictures = true;
  await live('resync');
  expect(screen.queryByText(/needs an update/)).toBeNull();
  expect(screen.getByRole('button', { name: /Synthetic Brand/ })).toBeTruthy();
});

// Rendered alone: on the page the list also goes away while the next boss's
// rules load, which would hide a broken `key`.
test("a late debuff list of the boss you left doesn't show", async () => {
  const AddAura = require('../../../renderer/plans/auras/AddAura').default;
  const { useSeen } = require('../../../renderer/plans/auras/useSeen');
  const Add = ({ encounterId }: { encounterId: number }) => {
    const { found, retry } = useSeen(encounterId, '16');
    return (
      <AddAura
        encounterId={encounterId}
        found={found}
        onRetry={retry}
        nextOn={() => 'gain'}
        full={false}
        onAdd={() => {}}
      />
    );
  };
  const waiting: Record<number, (() => void)[]> = {};
  held = (id) =>
    new Promise<void>((resolve) => {
      (waiting[id] ??= []).push(resolve);
    });
  /** Answer what is waiting for a boss. */
  const answer = async (id: number) => {
    await act(async () => waiting[id].splice(0).forEach((done) => done()));
  };
  const of = (encounterId: number) => <Add encounterId={encounterId} />;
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

// ---- Pictures ---------------------------------------------------------------------

const PICTURE = { show: { as: 'icon' }, look: { maxDur: 8 } };
const { sound: ITS_SOUND, ...WITHOUT_SOUND } = RULE;

/** The page on a boss with these rules, and this beside the rule's own debuff. */
const openPictures = async (
  data: object,
  others: unknown[] = [debuff(1, 'Short Mark', { seconds: 3 })],
) => {
  knowsPictures = true;
  const own = debuff(900101, 'Synthetic Brand', { seconds: 8 });
  seenNow = { 15: [own, ...others], 16: [own] };
  docs['3182'] = { version: 1, data };
  await open();
};
const pictureCard = () =>
  within(screen.getByRole('listitem', { name: 'Synthetic Brand picture' }));
const mixUpLine = () => screen.getByTestId('mix-ups').textContent;
/** One change on the page: the batch it sends, which the server must take. */
const change = async (act_: () => void) => {
  const before = structuredClone(docs['3182'].data);
  sent.length = 0;
  act_();
  await settle();
  expect(sent).toHaveLength(1);
  expect(serverTakes(before, sent[0])).toBe('ok');
  return sent[0];
};
/** Another officer's batch: on the server, and live on this page. */
const theirs = async (...ops: object[]) => {
  const { applyOps } = jest.requireActual('../../../renderer/plans/sync');
  const doc = docs['3182'];
  docs['3182'] = { version: doc.version + 1, data: applyOps(doc.data, ops) };
  const data = {
    type: 'auras',
    id: '3182',
    version: doc.version + 1,
    opId: `theirs-${doc.version}`,
    ops,
  };
  await act(async () => listeners.forEach((fn) => fn({ event: 'doc', data })));
};
const pick = (where: ReturnType<typeof within>, name: string, value: string) =>
  fireEvent.change(where.getByLabelText(name), { target: { value } });
const type = (
  where: ReturnType<typeof within>,
  name: string,
  value: string,
) => {
  pick(where, name, value);
  fireEvent.blur(where.getByLabelText(name));
};

test('a picture starts with the length our pulls saw and names who else it shows for', async () => {
  await openPictures({ rules: { uaaa000001: RULE } });
  expect(screen.getByText(/need an addon newer than 0\.2\.14/)).toBeTruthy();
  expect(await change(() => pick(card(), 'Picture', 'icon'))).toEqual([
    { op: 'set', path: ['rules', 'uaaa000001', 'look'], value: { maxDur: 8 } },
    { op: 'set', path: ['rules', 'uaaa000001', 'show'], value: { as: 'icon' } },
  ]);
  expect(mixUpLine()).toBe('Also shows for: Short Mark.');
  expect(
    card().getByText(/saw it last 8 s\. If its tooltip has no length, leave/),
  ).toBeTruthy();
  // The sound stays, and is still there to change.
  expect(card().getByRole('button', { name: /^Sound: Ping/ })).toBeTruthy();
  expect(await change(() => pick(card(), 'Picture', ''))).toEqual([
    { op: 'del', path: ['rules', 'uaaa000001', 'show'] },
    { op: 'del', path: ['rules', 'uaaa000001', 'look'] },
  ]);
  expect(screen.queryByTestId('mix-ups')).toBeNull();
  // One Ctrl+Z brings both back.
  await change(() => fireEvent.keyDown(window, { key: 'z', ctrlKey: true }));
  expect(mixUpLine()).toBe('Also shows for: Short Mark.');
});

test('each trait narrows it, and the last one stays', async () => {
  await openPictures({ rules: { uaaa000001: { ...RULE, ...PICTURE } } });
  const at = ['rules', 'uaaa000001', 'look'];
  const length = 'Lasts at most (seconds)';
  expect(await change(() => type(card(), length, '2,5'))).toEqual([
    { op: 'set', path: at, value: { maxDur: 2.5 } },
  ]);
  expect(mixUpLine()).toBe('No debuff our pulls saw fits these.');
  expect(card().getByRole('status').textContent).toBe(
    'Synthetic Brand lasted longer than 2.5 s in our pulls, so its picture may never show.',
  );
  // Not a length: it goes back to what it was.
  sent.length = 0;
  for (const text of ['soon', '0', '601']) type(card(), length, text);
  await settle();
  expect(sent).toEqual([]);
  expect((card().getByLabelText(length) as HTMLInputElement).value).toBe('2.5');

  // A picture has to go by something: without a length, that is the boss.
  expect(await change(() => type(card(), length, ''))).toEqual([
    { op: 'set', path: at, value: { boss: true } },
  ]);
  // Said out loud while it is on, whoever turned it on.
  const mayNotCount = () =>
    card().queryByText(/may not count as a boss debuff/);
  expect(mayNotCount()).toBeTruthy();
  await change(() => type(card(), length, '8'));
  await change(() =>
    fireEvent.click(card().getByLabelText('Boss debuffs only')),
  );
  expect(mayNotCount()).toBeNull();
  await change(() => pick(card(), 'Dispel type', 'Magic'));
  expect(await change(() => type(card(), length, ''))).toEqual([
    { op: 'set', path: at, value: { dispel: 'Magic' } },
  ]);
  expect(mixUpLine()).toBe(
    "May also show for: Short Mark. Our logs don't say which of them are Magic debuffs.",
  );
  const options = [
    ...(card().getByLabelText('Dispel type') as HTMLSelectElement).options,
  ].map((o) => o.textContent);
  expect(options).toEqual(contract.pictures.dispel);
  await change(() =>
    fireEvent.click(card().getByLabelText('Boss debuffs only')),
  );
  expect(await change(() => pick(card(), 'Dispel type', ''))).toEqual([
    { op: 'set', path: at, value: { boss: true } },
  ]);
  expect(
    (card().getByLabelText('Boss debuffs only') as HTMLInputElement).disabled,
  ).toBe(true);
});

test('Ctrl+Z works right after the checkbox, and not while typing', async () => {
  await openPictures({ rules: { uaaa000001: { ...RULE, ...PICTURE } } });
  const box = () => card().getByLabelText('Boss debuffs only');
  const undoIn = (where: HTMLElement) =>
    fireEvent.keyDown(where, { key: 'z', ctrlKey: true });
  await change(() => fireEvent.click(box()));
  sent.length = 0;
  undoIn(card().getByLabelText('Lasts at most (seconds)'));
  await settle();
  expect(sent).toEqual([]);
  expect(await change(() => undoIn(box()))).toEqual([
    { op: 'set', path: ['rules', 'uaaa000001', 'look'], value: { maxDur: 8 } },
  ]);
});

test('big text has words of its own, or says the name', async () => {
  await openPictures({ rules: { uaaa000001: { ...RULE, ...PICTURE } } });
  await change(() => pick(card(), 'Picture', 'text'));
  const at = ['rules', 'uaaa000001', 'show'];
  const box = () => card().getByLabelText('Text') as HTMLInputElement;
  expect(box().placeholder).toBe('Synthetic Brand');
  expect(box().maxLength).toBe(contract.pictures.limits.text);
  expect(await change(() => type(card(), 'Text', ' Spread\t'))).toEqual([
    { op: 'set', path: at, value: { as: 'text', text: 'Spread' } },
  ]);
  expect(await change(() => type(card(), 'Text', ''))).toEqual([
    { op: 'set', path: at, value: { as: 'text' } },
  ]);
});

test('the sound can go, and come back: the rule moves and keeps its id', async () => {
  const both = { ...RULE, ...PICTURE };
  const alone = { ...WITHOUT_SOUND, ...PICTURE };
  await openPictures({ rules: { uaaa000001: both } });
  openPicker();
  expect(
    await change(() =>
      fireEvent.click(screen.getByText('No sound, only the picture')),
    ),
  ).toEqual([
    { op: 'del', path: ['rules', 'uaaa000001'] },
    { op: 'set', path: ['pictures', 'uaaa000001'], value: alone },
  ]);
  const shown = pictureCard();
  // What is only the sound's is gone, and the picture can't go too.
  for (const gone of ['When', 'How often'])
    expect(shown.queryByLabelText(gone)).toBeNull();
  const kinds = (name: string) =>
    [...(pictureCard().getByLabelText(name) as HTMLSelectElement).options].map(
      (o) => o.value,
    );
  expect(kinds('Picture')).toEqual(['icon', 'bar', 'text', 'ring']);
  expect(kinds('Whose debuff')).toEqual(['me', 'cotank', 'raid']);
  expect(
    await change(() => pick(pictureCard(), 'Add who sees it', 'tank')),
  ).toEqual([
    { op: 'set', path: ['pictures', 'uaaa000001', 'who'], value: ['tank'] },
  ]);

  fireEvent.click(
    pictureCard().getByRole('button', { name: 'Sound: No sound' }),
  );
  const list = within(screen.getByRole('dialog', { name: 'Pick a sound' }));
  expect(list.queryByText('No sound, only the picture')).toBeNull();
  fireEvent.change(list.getByLabelText('Search sounds'), {
    target: { value: 'Ping -Toolkit' },
  });
  expect(
    await change(() =>
      fireEvent.click(list.getByRole('button', { name: ITS_SOUND })),
    ),
  ).toEqual([
    { op: 'del', path: ['pictures', 'uaaa000001'] },
    {
      op: 'set',
      path: ['rules', 'uaaa000001'],
      value: { ...both, who: ['tank'] },
    },
  ]);
  expect(card().getByLabelText('When')).toBeTruthy();
});

test('a boss with nothing yet, and with only a picture: no word of sounds', async () => {
  await openPictures({ rules: {} });
  expect(screen.getByText('Nothing for this boss yet.')).toBeTruthy();
  await theirs({
    op: 'set',
    path: ['pictures', 'uaaa000001'],
    value: { ...WITHOUT_SOUND, ...PICTURE },
  });
  const list = within(
    screen.getByRole('list', { name: 'Sounds and pictures' }),
  );
  expect(
    list.getByRole('listitem', { name: 'Synthetic Brand picture' }),
  ).toBeTruthy();
});

test('without a sound: off, and deleted', async () => {
  const at = ['pictures', 'uaaa000001'];
  await openPictures({
    rules: {},
    pictures: { uaaa000001: { ...WITHOUT_SOUND, ...PICTURE } },
  });
  expect(
    await change(() => fireEvent.click(pictureCard().getByRole('switch'))),
  ).toEqual([{ op: 'set', path: [...at, 'off'], value: true }]);
  expect(
    await change(() =>
      fireEvent.click(pictureCard().getByRole('button', { name: /^Delete/ })),
    ),
  ).toEqual([{ op: 'del', path: at }]);
});

test('whose debuff: a picture that does not fit there becomes one that does', async () => {
  const both = { ...RULE, ...PICTURE };
  await openPictures({ rules: { uaaa000001: both } });
  const unit = (value: string) => () => pick(card(), 'Whose debuff', value);
  const shows = () =>
    (docs['3182'].data as { rules: Record<string, object> }).rules.uaaa000001;
  expect(await change(unit('cotank'))).toEqual([
    { op: 'set', path: ['rules', 'uaaa000001', 'unit'], value: 'cotank' },
  ]);
  await change(unit('raid'));
  expect(shows()).toEqual({ ...both, unit: 'raid', show: { as: 'glow' } });
  await change(unit('me'));
  expect(shows()).toEqual(both);
  // The boss can only have a sound; one Ctrl+Z brings the picture back.
  await change(unit('boss'));
  expect(shows()).toEqual({ ...RULE, unit: 'boss' });
  expect((card().getByLabelText('Picture') as HTMLSelectElement).disabled).toBe(
    true,
  );
  await change(() => fireEvent.keyDown(window, { key: 'z', ctrlKey: true }));
  expect(shows()).toEqual(both);
});

test.each(['raid', 'boss'])(
  "whose debuff, onto the %s: Ctrl+Z leaves another officer's changes alone",
  async (unit) => {
    const both = { ...RULE, ...PICTURE };
    await openPictures({ rules: { uaaa000001: both } });
    const at = ['rules', 'uaaa000001'];
    const undo = () => fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    await change(() => pick(card(), 'Whose debuff', unit));
    await theirs({ op: 'set', path: [...at, 'who'], value: ['healer'] });
    await change(undo);
    expect(docs['3182'].data).toEqual({
      rules: { uaaa000001: { ...both, who: ['healer'] } },
    });
    // A rule they deleted stays deleted.
    await change(() => pick(card(), 'Whose debuff', unit));
    await theirs({ op: 'del', path: at });
    undo();
    await settle();
    expect(docs['3182'].data).toEqual({ rules: {} });
  },
);

test.each([
  ['boss', 'on the boss', ['None', 'Icon'], ''],
  [
    'raid',
    'on anyone in the raid',
    ['None', 'Glow on raid frames', 'Icon'],
    'glow',
  ],
])(
  'a picture a rollback left on the %s: nobody sees it, and it can be put right',
  async (unit, where, kinds, next) => {
    const wrong = { ...RULE, ...PICTURE, unit };
    await openPictures({ rules: { uaaa000001: wrong } });
    expect(
      card().getByText(
        `Nobody sees this picture: it can't be ${where}. Choose another one, or None.`,
      ),
    ).toBeTruthy();
    expect(screen.queryByTestId('mix-ups')).toBeNull();
    // The server takes no such picture on its own.
    openPicker();
    expect(screen.queryByText('No sound, only the picture')).toBeNull();
    openPicker();
    const box = card().getByLabelText('Picture') as HTMLSelectElement;
    expect(box.disabled).toBe(false);
    expect([...box.options].map((o) => o.textContent)).toEqual(kinds);
    await change(() => pick(card(), 'Picture', next));
    expect(docs['3182'].data).toEqual({
      rules: {
        uaaa000001: next ? { ...wrong, show: { as: next } } : { ...RULE, unit },
      },
    });
    expect(card().queryByText(/Nobody sees/)).toBeNull();
    expect(
      require('../../../renderer/plans/auras/pictures').picturesNeeded([wrong]),
    ).toBe(0);
  },
);

test('a server from before pictures: none offered, and it says so', async () => {
  stored({ ...RULE, ...PICTURE });
  docs['3182'].data = {
    ...(docs['3182'].data as object),
    pictures: { uaaa000002: { ...WITHOUT_SOUND, ...PICTURE } },
  };
  await open();
  expect(screen.getByText(/For pictures, the guild server needs/)).toBeTruthy();
  expect(screen.queryByText(/need an addon newer/)).toBeNull();
  expect(
    screen.getAllByRole('listitem', { name: / (sound|picture)$/ }),
  ).toHaveLength(1);
  expect(card().queryByLabelText('Picture')).toBeNull();
  expect(screen.queryByTestId('mix-ups')).toBeNull();
  // The sound is changed on its own, so the picture stays in the document.
  pick(card(), 'When', 'fade');
  pick(card(), 'Whose debuff', 'raid');
  await settle();
  expect(sent.flat().map((o) => (o as { path: string[] }).path[2])).toEqual([
    'on',
    'unit',
  ]);
  expect(docs['3182'].data).toMatchObject({
    rules: { uaaa000001: { ...RULE, ...PICTURE, on: 'fade', unit: 'raid' } },
    pictures: { uaaa000002: { show: { as: 'icon' } } },
  });
});

test('a server from before pictures: no word about too many of them', async () => {
  docs['3182'] = {
    version: 1,
    data: {
      rules: Object.fromEntries(
        Array.from({ length: 31 }, (_, i) => [
          `ue${String(i).padStart(8, '0')}`,
          { ...RULE, ...PICTURE },
        ]),
      ),
    },
  };
  await open();
  expect(screen.queryByText(/some may not show/)).toBeNull();
});

test('a spell added before its name was known has it in every place', async () => {
  const unnamed = { ...RULE, spellId: 900000, name: 'Spell 900000' };
  await openPictures(
    {
      rules: {
        uaaa000001: { ...unnamed, show: { as: 'text' }, look: { maxDur: 2 } },
      },
    },
    [debuff(900000, 'Looked up 900000', { seconds: 9 })],
  );
  const named = card('Looked up 900000');
  expect((named.getByLabelText('Text') as HTMLInputElement).placeholder).toBe(
    'Looked up 900000',
  );
  expect(named.getByText(/^Looked up 900000 lasted longer/)).toBeTruthy();
});

test("the list of bosses didn't load: rules with only a picture are still shown", async () => {
  listFails = true;
  await openPictures({
    rules: {},
    pictures: { uaaa000001: { ...WITHOUT_SOUND, ...PICTURE } },
  });
  expect(pictureCard().getByLabelText('Picture')).toBeTruthy();
});

test('more pictures than the addon shows on one boss', async () => {
  const many = (n: number, prefix: string, extra = {}) =>
    Object.fromEntries(
      Array.from({ length: n }, (_, i) => [
        `u${prefix}${String(i).padStart(7, '0')}`,
        { ...WITHOUT_SOUND, ...PICTURE, ...extra },
      ]),
    );
  listed = [
    { id: 'always', rules: 0, pictures: 10 },
    { id: '3999', rules: 0, pictures: 25 },
  ];
  docs.always = { version: 1, data: { rules: {}, pictures: many(10, 'a') } };
  docs['3999'] = { version: 1, data: { rules: {}, pictures: many(25, 'b') } };
  await openPictures({
    rules: {},
    // On different difficulties they don't add up.
    pictures: {
      ...many(20, 'c', { diffs: [16] }),
      ...many(15, 'd', { diffs: [15] }),
    },
  });
  const note = () => screen.queryByText(/some may not show/)?.textContent;
  expect(note()).toBeUndefined();
  const boxes = screen.getAllByLabelText('Boss') as HTMLSelectElement[];
  expect([...boxes[0].options].map((o) => o.textContent)).toContain(
    'Boss 3999 (25)',
  );
  fireEvent.change(boxes[0], { target: { value: '3999' } });
  await settle();
  expect(note()).toMatch(
    /^This boss can have 35 pictures .* The addon shows 30/,
  );
  fireEvent.change(screen.getByLabelText('Boss'), {
    target: { value: 'always' },
  });
  await settle();
  expect(note()).toMatch(/^A boss can have 35 pictures/);
  listed = [];
});

test('a rule for every boss: it says it cannot list who else', async () => {
  knowsPictures = true;
  docs.always = { version: 1, data: { rules: { uaaa000001: RULE } } };
  docs['3182'] = docs.always;
  await open();
  pick(within(document.body), 'Boss', 'always');
  await settle();
  pick(card(), 'Picture', 'ring');
  await settle();
  expect(sent.flat()).toMatchObject([
    { value: { boss: true } },
    { value: { as: 'ring' } },
  ]);
  expect(mixUpLine()).toMatch(/^On every boss, so we can't list/);
});

test('read-only: who else it shows for is there, and nothing can be changed', async () => {
  can = { planView: true, planEditAll: false };
  await openPictures({ rules: { uaaa000001: { ...RULE, ...PICTURE } } });
  expect(mixUpLine()).toBe('Also shows for: Short Mark.');
  for (const name of [
    'Picture',
    'Lasts at most (seconds)',
    'Dispel type',
    'Boss debuffs only',
  ])
    expect(
      (card().getByLabelText(name) as HTMLInputElement | HTMLSelectElement)
        .disabled,
    ).toBe(true);
  expect(screen.queryByText(/guild server needs an update/)).toBeNull();
});

test("without the boss's debuffs it doesn't claim to know", async () => {
  noDebuffs = true;
  knowsPictures = true;
  stored({ ...RULE, ...PICTURE });
  await open();
  expect(mixUpLine()).toMatch(/didn't load, so we can't say/);
});

test("another officer's picture shows up", async () => {
  await openPictures({ rules: { uaaa000001: RULE } });
  const value = { ...WITHOUT_SOUND, ...PICTURE, name: 'Their Mark' };
  await act(async () => {
    listeners.forEach((fn) =>
      fn({
        event: 'doc',
        data: {
          type: 'auras',
          id: '3182',
          version: 2,
          opId: 'theirs',
          ops: [{ op: 'set', path: ['pictures', 'uzzz000001'], value }],
        },
      }),
    );
  });
  expect(
    screen.getByRole('listitem', { name: 'Their Mark picture' }),
  ).toBeTruthy();
});

test('a picture-only rule takes no sound place and leaves room for a sound', () => {
  const alone = { ...WITHOUT_SOUND, ...PICTURE };
  // One id in both sections (after a rollback): the one with the sound.
  expect(
    model.allRules({
      pictures: { uaaa000001: alone, uaaa000002: alone },
      rules: { uaaa000001: RULE },
    }),
  ).toEqual({ uaaa000001: RULE, uaaa000002: alone });
  expect(model.placesNeeded([alone, RULE])).toBe(1);
  expect(model.nextOn({ uaaa000001: alone }, 900101)).toBe('gain');
  expect(model.nextOn({ uaaa000001: RULE }, 900101)).toBe('fade');
  const { viewOf } = require('../../../renderer/plans/sync');
  const waiting = {
    opId: 'a',
    ops: model.setRuleField('uaaa000001', 'who', ['tank'], 'pictures'),
  };
  expect(
    viewOf(
      { base: { rules: {} }, version: 2, accepted: {}, pending: [waiting] },
      'auras',
    ),
  ).toEqual({ rules: {} });
});
