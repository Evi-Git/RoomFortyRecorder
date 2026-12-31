/** @jest-environment jsdom */
// Plans > Aura sounds: the guild's sound rules, live between officers.
import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';

type Request = Record<string, unknown> & { action: string };

const ROOT = path.resolve(__dirname, '../../../..');
let can = { planView: true, planEditAll: true };
let oldServer = false;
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
            bosses: [16, 15].map((difficultyId) => ({
              encounterId: 3182,
              encounterName: 'Fixture Boss',
              difficultyId,
              pulls: 5,
              kills: 1,
              lastPullAt: difficultyId,
              hasTimeline: true,
            })),
          },
        };
      if (req.action === 'auraList')
        return oldServer ? gone : { ok: true, data: { docs: listed } };
      if (req.action === 'planDebuffs') {
        const debuffs =
          req.difficultyId === 16
            ? [debuff(900101, 'Berserk'), debuff(900102, 'Synthetic Brand')]
            : [debuff(900102, 'Synthetic Brand', { pulls: 7, stacks: 3 })];
        return { ok: true, data: { pulls: 9, debuffs } };
      }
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

beforeEach(() => {
  jest.useFakeTimers();
  can = { planView: true, planEditAll: true };
  oldServer = false;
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
  await step(
    () => {
      const box = card().getByLabelText('Sound');
      fireEvent.change(box, { target: { value: 'Berserk -Toolkit voice' } });
      fireEvent.blur(box);
    },
    { op: 'set', path: at('sound'), value: 'Berserk -Toolkit voice' },
  );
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

test('an emptied sound box keeps the sound, and Play asks for its file', async () => {
  stored();
  await open();
  const box = card().getByLabelText('Sound') as HTMLInputElement;
  fireEvent.change(box, { target: { value: '' } });
  fireEvent.blur(box);
  await settle();
  expect(sent).toEqual([]);
  expect(box.value).toBe('Ping -Toolkit');
  fireEvent.click(card().getByRole('button', { name: 'Play Ping -Toolkit' }));
  await settle();
  expect(played).toEqual([model.soundFile('Ping -Toolkit')]);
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
  expect((card().getByLabelText('Sound') as HTMLInputElement).disabled).toBe(
    true,
  );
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
    .soundNames({})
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
