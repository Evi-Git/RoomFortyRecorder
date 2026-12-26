/** @jest-environment jsdom */
// A field that was only looked at must not write anything: not a rounded
// time, and not old text over someone else's change.
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';

window.electron = {
  ipcRenderer: {
    on: () => () => {},
    sendSync: () => undefined,
    sendMessage: () => {},
    invoke: async () => ({ ok: false, error: 'not here' }),
  },
} as unknown as typeof window.electron;
globalThis.ResizeObserver ??= class {
  observe() {}

  disconnect() {}

  unobserve() {}
};
globalThis.DOMRect ??= class {
  constructor(
    public x: number,
    public y: number,
    public width: number,
    public height: number,
  ) {}
} as unknown as typeof DOMRect;
jest.mock('../../../renderer/logs/SpellIcon', () => ({
  __esModule: true,
  default: () => null,
  useSpell: () => null,
}));
jest.mock('../../../renderer/images', () => ({ specImages: {} }));

const { PlanEditorProvider } = require('../../../renderer/plans/editor');
const CastSettings = require('../../../renderer/plans/CastSettings').default;
const NoteSettings = require('../../../renderer/plans/NoteSettings').default;
const PlayerCard = require('../../../renderer/roster/team/PlayerCard').default;

const timeline = {
  v: 1,
  pullId: 'p',
  duration: 400,
  phases: [
    { n: 1, t: 0, label: 'P1' },
    { n: 2, t: 184.4, label: 'P2' },
  ],
  casts: [],
  abilities: {},
  npcs: {},
};

const planWith = (noteText: string) => ({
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
  cds: {
    caaaaaaaaaa: {
      row: 'raaaaaaaaaa',
      spellId: 45438,
      t: 184.4,
      ph: 2,
      pt: 0,
    },
  },
  notes: { naaaaaaaaaa: { t: 10, text: noteText } },
});

const editor = (plan: unknown, send: jest.Mock) => ({
  plan,
  doc: { plan, send },
  timeline: { status: 'ready', timeline, pulls: [], pull: null, error: null },
  mayEditCd: () => true,
  mayEditAll: true,
  selection: new Set(),
  setSelection: () => {},
  hiddenCategories: new Set(),
  active: true,
});

test('leaving the At field without typing moves nothing', () => {
  const send = jest.fn();
  render(
    <PlanEditorProvider value={editor(planWith(''), send)}>
      <CastSettings cdId="caaaaaaaaaa" onClose={() => {}} />
    </PlanEditorProvider>,
  );
  const at = screen.getByLabelText('At');
  fireEvent.focus(at);
  fireEvent.blur(at);
  fireEvent.keyDown(at, { key: 'Enter' });
  expect(send).not.toHaveBeenCalled();
});

const team = (name: string, note: string) => ({
  v: 1,
  players: {
    paaaaaa: { name, role: 'tank', discordId: null, note, order: 0 },
  },
  chars: {},
  settings: {},
});

const card = (send: jest.Mock, name: string, note: string) => (
  <PlayerCard
    pid="paaaaaa"
    data={team(name, note)}
    isMe={false}
    mayEdit
    mayManage
    linkedName={null}
    ilvlByKey={new Map()}
    gearFloor={0}
    actions={{
      send,
      addCharacter() {},
      removePlayer() {},
      linkMember() {},
    }}
  />
);

const sent = (send: jest.Mock) => send.mock.calls.flat(2);

test('an untouched card note leaves a newer note alone; a typed one saves', () => {
  const send = jest.fn();
  const { rerender } = render(card(send, 'Zed', 'old note'));
  fireEvent.click(screen.getByLabelText('Edit note for Zed'));
  rerender(card(send, 'Zed', 'their new note'));
  fireEvent.blur(screen.getByLabelText('Note for Zed'));
  expect(sent(send)).toEqual([]);

  fireEvent.click(screen.getByLabelText('Edit note for Zed'));
  fireEvent.change(screen.getByLabelText('Note for Zed'), {
    target: { value: 'mine' },
  });
  fireEvent.blur(screen.getByLabelText('Note for Zed'));
  expect(sent(send)).toMatchObject([{ value: 'mine' }]);
});

test('an untouched rename field leaves a newer name alone', async () => {
  const send = jest.fn();
  const { rerender } = render(card(send, 'Zed', ''));
  fireEvent.click(screen.getByLabelText('Card menu for Zed'));
  fireEvent.click(await screen.findByText('Rename'));
  rerender(card(send, 'Zedd', ''));
  fireEvent.blur(screen.getByLabelText('Name of Zedd'));
  expect(sent(send)).toEqual([]);
});

test('an untouched assignment text leaves newer wording alone', () => {
  const send = jest.fn();
  const view = (text: string) => (
    <PlanEditorProvider value={editor(planWith(text), send)}>
      <NoteSettings noteId="naaaaaaaaaa" onClose={() => {}} />
    </PlanEditorProvider>
  );
  const { rerender } = render(view('old text'));
  rerender(view('their new text'));
  const field = screen.getByLabelText('Text');
  fireEvent.focus(field);
  fireEvent.blur(field);
  expect(send).not.toHaveBeenCalled();

  fireEvent.change(field, { target: { value: 'mine' } });
  fireEvent.blur(field);
  expect(sent(send)).toMatchObject([{ value: 'mine' }]);
});
