/** @jest-environment jsdom */
// One failed "who am I" at opening must not leave a raider with no characters.
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';

let online = false;
let meDown = false;
let meGate: Promise<void> | null = null;
window.electron = {
  ipcRenderer: {
    on: () => () => {},
    sendSync: () => undefined,
    sendMessage: () => {},
    invoke: async (_channel: string, [req]: { action: string }[]) => {
      if (!online) return { ok: false, error: 'socket hang up' };
      if (req.action === 'permissionsMe')
        return { ok: true, data: { can: { planEditOwn: true } } };
      if (req.action === 'membersMe' && meGate) await meGate;
      if (req.action === 'membersMe' && meDown)
        return { ok: false, error: 'socket hang up' };
      if (req.action === 'membersMe')
        return {
          ok: true,
          data: { discordId: '1', characters: [{ name: 'Aa', realm: '' }] },
        };
      if (req.action === 'planBosses')
        return {
          ok: true,
          data: {
            bosses: [
              {
                encounterId: 3182,
                encounterName: 'Fixture Boss',
                difficultyId: 16,
                pulls: 1,
                kills: 1,
                lastPullAt: 1,
                hasTimeline: true,
              },
            ],
          },
        };
      if (req.action === 'docGet')
        return {
          ok: true,
          data: {
            version: 1,
            data: {
              v: 1,
              timeline: { pullId: null },
              rows: {
                raaaaaaaaaa: {
                  name: 'Aa',
                  realm: '',
                  class: 'MAGE',
                  spec: '62',
                  order: 1,
                  inactive: false,
                },
              },
              cds: {},
              notes: {},
            },
          },
        };
      if (req.action === 'plansList') return { ok: true, data: { plans: [] } };
      return { ok: false, error: 'not here', status: 404 };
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
  useSpell: () => null,
}));
jest.mock('../../../renderer/images', () => ({ specImages: {} }));
jest.mock('../../../renderer/addon/useAddonSync', () => ({
  useAddonSync: () => ({ status: null, syncNow: async () => ({ ok: true }) }),
}));
jest.mock('../../../renderer/plans/PlanActions', () => ({
  __esModule: true,
  default: () => null,
  copyNote: async () => true,
  timelineUsable: () => true,
}));

const PlansPage = require('../../../renderer/plans/PlansPage').default;

const settle = () =>
  act(async () => {
    await new Promise((r) => {
      setTimeout(r, 100);
    });
  });

test('Try again after a blip also asks for my characters again', async () => {
  const { container } = render(<PlansPage />);
  await settle();
  online = true;
  fireEvent.click(screen.getByRole('button', { name: /Try again/ }));
  await settle();
  fireEvent.click(screen.getByText('My assignments'));
  await settle();
  expect(container.textContent).not.toMatch(/isn't linked yet/);
  expect(container.textContent).toMatch(/Aa/);
});

test('a failed "who am I" says so and can be tried again', async () => {
  online = true;
  meDown = true;
  const { container } = render(<PlansPage />);
  await settle();
  fireEvent.click(screen.getByText('My assignments'));
  await settle();
  expect(container.textContent).not.toMatch(/isn't linked yet/);
  expect(container.textContent).toMatch(
    /Couldn't check which characters are yours/,
  );
  meDown = false;
  fireEvent.click(screen.getByRole('button', { name: /Try again/ }));
  await settle();
  expect(container.textContent).not.toMatch(/Couldn't check/);
  expect(container.textContent).toMatch(/Aa/);
});

test('before the first answer it says it is checking, not "not linked"', async () => {
  online = true;
  let open: () => void = () => {};
  meGate = new Promise((r) => {
    open = r;
  });
  const { container } = render(<PlansPage />);
  await settle();
  fireEvent.click(screen.getByText('My assignments'));
  await settle();
  expect(container.textContent).not.toMatch(/isn.t linked yet/);
  expect(container.textContent).toMatch(/Checking which characters are yours/);
  meGate = null;
  open();
  await settle();
  expect(container.textContent).not.toMatch(/Checking which/);
  expect(container.textContent).toMatch(/Aa/);
});
