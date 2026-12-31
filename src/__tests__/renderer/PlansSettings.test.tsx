/** @jest-environment jsdom */

import { act, fireEvent, render, screen } from '@testing-library/react';
import type { PlanEditor } from '../../renderer/plans/editor';
import { PlanEditorProvider } from '../../renderer/plans/editor';
import CastSettings from '../../renderer/plans/CastSettings';
import LinesSettings from '../../renderer/plans/LinesSettings';
import NoteSettings from '../../renderer/plans/NoteSettings';
import ReminderSettings from '../../renderer/plans/ReminderSettings';
import type { PlanData } from '../../renderer/plans/model';
import { planSpell } from '../../renderer/plans/spells';
import type { GlowGridProps } from '../../renderer/plans/GlowGrid';

jest.mock('../../renderer/logs/SpellIcon', () => ({
  __esModule: true,
  default: () => null,
  useSpell: () => null,
}));
jest.mock('../../renderer/AbilityCard', () => ({ GameIcon: () => null }));
// Item 424242 is known at once; the rest are looked up as usual.
jest.mock('../../renderer/plans/itemInfo', () => {
  const real = jest.requireActual('../../renderer/plans/itemInfo');
  const known = { state: 'ready', info: { name: 'Late Potion' } };
  return {
    ...real,
    useItems: (ids: (number | undefined)[]) => {
      const rest = real.useItems(ids);
      return {
        get: (id?: number) => (id === 424242 ? known : rest.get(id)),
      };
    },
  };
});
// Items aren't looked up here (PlansItems.test.tsx does that).
jest.mock('../../renderer/plans/api', () => ({
  getPlanItems: () => new Promise(() => {}),
}));

let glow: GlowGridProps | null = null;
jest.mock('../../renderer/plans/GlowGrid', () => ({
  __esModule: true,
  default: (props: GlowGridProps) => {
    glow = props;
    return null;
  },
}));

const plan: PlanData = {
  v: 1,
  timeline: { pullId: null },
  rows: {
    r1: {
      name: 'Fixture-Aldra',
      realm: '',
      class: 'PRIEST',
      spec: '257',
      order: 1,
      inactive: false,
    },
  },
  cds: {
    c1: { row: 'r1', spellId: 64843, t: 10, displayType: 'bar', note: 'Go' },
    c2: { row: 'r1', spellId: 64843, t: 20, displayType: 'circle' },
    c3: { row: 'r1', spellId: 64843, t: 30, displayType: 'circle', note: 'Go' },
    c4: { row: 'r1', spellId: 64843, t: 40 },
  },
  notes: {
    n1: { t: 50, text: 'Stack' },
    n2: { t: 60, text: 'Spread', glowUnits: ['Mate'] },
  },
};
const FIVE = ['c1', 'c2', 'c3', 'n1', 'n2'];

const editor = (over: Partial<PlanEditor> = {}) => {
  const send = jest.fn();
  const value = {
    plan,
    doc: { plan, send },
    timeline: { status: 'ready', timeline: null },
    lookSupported: true,
    mayEditAll: true,
    mayEditCd: () => true,
    selection: new Set<string>(),
    ...over,
  } as unknown as PlanEditor;
  return { send, value };
};

const show = (node: React.ReactNode, over: Partial<PlanEditor> = {}) => {
  const { send, value } = editor(over);
  const view = render(
    <PlanEditorProvider value={value}>{node}</PlanEditorProvider>,
  );
  return { send, view };
};

const box = (name: string) => screen.getByLabelText(name) as HTMLInputElement;
const type = (name: string, value: string) => {
  fireEvent.change(box(name), { target: { value } });
  fireEvent.blur(box(name));
};

/** Every control of the form, by its accessible name. */
const controls = (root: Element) =>
  [...root.querySelectorAll('input, select, button[role="switch"]')]
    .map(
      (el) =>
        el.getAttribute('aria-label') ??
        root.querySelector(`label[for="${el.id}"]`)?.firstChild?.textContent,
    )
    .filter((name) => name !== 'Countdown' && name !== 'Text')
    .sort();

describe('plan line settings', () => {
  it('suggests the pack’s alert sounds once, after the built-in ones', () => {
    const cds = { c1: { ...plan.cds.c1, soundName: 'Glass tap -Toolkit' } };
    const { view } = show(<ReminderSettings ids={['c1']} />, {
      plan: { ...plan, cds },
      doc: { plan: { ...plan, cds }, send: jest.fn() },
    } as unknown as Partial<PlanEditor>);
    const offered = [...view.container.querySelectorAll('datalist option')].map(
      (o) => o.getAttribute('value'),
    );
    expect(offered.indexOf('Glass tap -Toolkit')).toBe(
      offered.indexOf('PvP Queue Ready') + 1,
    );
    expect(offered.filter((n) => n === 'Glass tap -Toolkit')).toHaveLength(1);
  });

  it("an item's line says its name, and a shown spell lends its mark", () => {
    const items: PlanData = {
      ...plan,
      cds: {
        c1: { row: 'r1', spellId: 6262, itemId: 424242, t: 10 },
        c2: { row: 'r1', spellId: 64843, showSpellId: 108280, t: 20 },
      },
    };
    const over = { plan: items, doc: { plan: items, send: jest.fn() } };
    show(<ReminderSettings ids={['c1']} />, over as never);
    expect(box('Says').placeholder).toBe('Late Potion');
    const lines = show(
      <LinesSettings ids={['c2', 'n1']} onClose={() => undefined} />,
      over as never,
    );
    expect(lines.view.container.textContent).toContain(planSpell(108280)!.abbr);
    lines.view.unmount();
    const cast = show(
      <CastSettings cdId="c2" onClose={() => undefined} />,
      over as never,
    );
    expect(cast.view.container.textContent).toContain(planSpell(108280)!.abbr);
  });

  it('one change on five lines is one send', () => {
    const { send } = show(<ReminderSettings ids={FIVE} />);
    fireEvent.change(box('Style'), { target: { value: 'icon' } });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toHaveLength(5);
    expect(send.mock.calls[0][0][0]).toEqual({
      op: 'set',
      path: ['cds', 'c1', 'displayType'],
      value: 'icon',
    });
  });

  it('Mixed shows, and leaving it alone sends nothing', () => {
    const { send } = show(<ReminderSettings ids={['c1', 'n2']} />);
    expect(box('Style').value).toBe('mixed');
    const text = box('Text');
    expect(text.value).toBe('');
    expect(text.placeholder).toBe('Mixed');
    for (const name of [
      'Text',
      'Spell ID',
      'Seconds on screen',
      'Says',
      'Seconds early',
      'Sound',
    ]) {
      fireEvent.focus(box(name));
      fireEvent.keyDown(box(name), { key: 'Enter' });
      fireEvent.blur(box(name));
    }
    // Typed and erased again is still untouched.
    fireEvent.change(text, { target: { value: 'x' } });
    type('Text', '');
    expect(send).not.toHaveBeenCalled();
  });

  it('a shared value that is emptied clears the field; a bad number is dropped', () => {
    const { send } = show(<ReminderSettings ids={['c1', 'c3']} />);
    type('Reminder text', '');
    expect(send).toHaveBeenLastCalledWith([
      { op: 'del', path: ['cds', 'c1', 'note'] },
      { op: 'del', path: ['cds', 'c3', 'note'] },
    ]);
    send.mockClear();
    type('Spell ID', 'abc');
    type('Seconds on screen', 'soon');
    expect(send).not.toHaveBeenCalled();
    type('Seconds on screen', '99');
    expect(send.mock.calls[0][0][0]).toMatchObject({ value: 60 });
  });

  it('pasted tabs and control characters become spaces', () => {
    const { send } = show(<ReminderSettings ids={['c4']} />);
    type('Reminder text', '\tStack\tleft\u007f');
    expect(send).toHaveBeenLastCalledWith([
      { op: 'set', path: ['cds', 'c4', 'note'], value: 'Stack left' },
    ]);
  });

  it('the color wheel sends once', () => {
    const { send } = show(<ReminderSettings ids={['c1', 'n1']} />);
    const wheel = box('Color');
    fireEvent.input(wheel, { target: { value: '#102030' } });
    fireEvent.input(wheel, { target: { value: '#ff8000' } });
    expect(send).not.toHaveBeenCalled();
    act(() => {
      wheel.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toEqual([
      { op: 'set', path: ['cds', 'c1', 'colors'], value: [1, 0.502, 0, 1] },
      { op: 'set', path: ['notes', 'n1', 'colors'], value: [1, 0.502, 0, 1] },
    ]);
  });

  it('the color wheel drops its draft once sent', () => {
    show(<ReminderSettings ids={['c4']} />);
    const wheel = box('Color');
    fireEvent.input(wheel, { target: { value: '#ff0000' } });
    act(() => {
      wheel.dispatchEvent(new Event('change', { bubbles: true }));
    });
    // The shared color is still the old one (as after Clear or Undo).
    expect(wheel.parentElement!.textContent).toBe('Default');
    expect(wheel.parentElement!.getAttribute('style')).toBeFalsy();
  });

  it("a class swatch stores the game's own class color", () => {
    const { send } = show(<ReminderSettings ids={['c4']} />);
    fireEvent.click(screen.getByRole('button', { name: 'Priest color' }));
    expect(send.mock.calls[0][0][0]).toMatchObject({ value: [1, 1, 1, 1] });
  });

  it('countdown: the raider’s setting, off and seconds', () => {
    const { send } = show(<ReminderSettings ids={['c4']} />);
    expect(box('Countdown').value).toBe('');
    fireEvent.change(box('Countdown'), { target: { value: '0' } });
    expect(send).toHaveBeenLastCalledWith([
      { op: 'set', path: ['cds', 'c4', 'countdown'], value: 0 },
    ]);
  });

  it('each line gets its own glow list, in one send', () => {
    const { send } = show(<ReminderSettings ids={['c4', 'n2']} />);
    expect(glow?.lists).toEqual({ c4: [], n2: ['Mate'] });
    act(() => glow?.onChange({ c4: ['Mate'], n2: [] }));
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith([
      { op: 'set', path: ['cds', 'c4', 'glowUnits'], value: ['Mate'] },
      { op: 'del', path: ['notes', 'n2', 'glowUnits'] },
    ]);
  });

  it('Reset all is one send, and off when there is nothing to reset', () => {
    const { send, view } = show(<ReminderSettings ids={['c1', 'n2']} />);
    fireEvent.click(screen.getByRole('button', { name: 'Reset all' }));
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toHaveLength(3);
    view.unmount();
    show(<ReminderSettings ids={['c4', 'n1']} />);
    expect(screen.getByRole('button', { name: 'Reset all' })).toHaveProperty(
      'disabled',
      true,
    );
  });

  it("a raider's panel leaves out lines that aren't theirs", () => {
    const { send } = show(
      <LinesSettings ids={['c1', 'c2', 'n1']} onClose={() => undefined} />,
      { mayEditAll: false, mayEditCd: (cd) => cd === plan.cds.c2 },
    );
    expect(screen.getByRole('note').textContent).toContain(
      '1 of 3 can be changed',
    );
    fireEvent.change(box('Style'), { target: { value: 'icon' } });
    expect(send).toHaveBeenCalledWith([
      { op: 'set', path: ['cds', 'c2', 'displayType'], value: 'icon' },
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Remove 1' }));
    expect(send).toHaveBeenLastCalledWith([{ op: 'del', path: ['cds', 'c2'] }]);
  });

  it('lists eight lines and counts the rest', () => {
    const cds = Object.fromEntries(
      Array.from({ length: 11 }, (_, i) => [
        `c${i}`,
        { row: 'r1', spellId: 64843, t: i },
      ]),
    );
    const many = { ...plan, cds };
    show(<LinesSettings ids={Object.keys(cds)} onClose={() => undefined} />, {
      plan: many,
      doc: { plan: many, send: jest.fn() } as never,
    });
    expect(screen.getAllByRole('listitem')).toHaveLength(9);
    expect(screen.getByText('+3 more')).toBeTruthy();
  });

  it('a cooldown opened with others selected shows them together', () => {
    show(<CastSettings cdId="c1" onClose={() => undefined} />, {
      selection: new Set(['c1', 'n1']),
    });
    expect(
      screen.getByRole('region', { name: '2 lines settings' }),
    ).toBeTruthy();
  });

  it('an older server shows text and countdown only', () => {
    show(<ReminderSettings ids={['c4']} />, { lookSupported: false });
    expect(controls(screen.getByTestId('reminder-settings'))).toEqual([
      'Reminder text',
    ]);
    expect(box('Countdown')).toBeTruthy();
    expect(
      [...box('Countdown').querySelectorAll('option')].map((o) =>
        o.getAttribute('value'),
      ),
    ).toEqual(['', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10']);
    expect(screen.getByTestId('reminder-settings').textContent).toContain(
      'needs an update',
    );
  });

  it('an existing note has every control a cooldown has', () => {
    const first = show(<ReminderSettings ids={['c4']} />);
    const cooldown = controls(screen.getByTestId('reminder-settings')).filter(
      (name) => name !== 'Reminder text',
    );
    first.view.unmount();
    show(<NoteSettings noteId="n1" onClose={() => undefined} />);
    expect(cooldown.length).toBeGreaterThan(6);
    expect(controls(screen.getByTestId('reminder-settings'))).toEqual(cooldown);
    for (const name of ['At', 'For', 'Timer in game', 'Text'])
      expect(box(name)).toBeTruthy();
    expect(screen.getByRole('button', { name: /item's icon/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Remove' })).toBeTruthy();
  });

  it("leaving a note's At field without typing moves nothing", () => {
    const { send } = show(
      <NoteSettings noteId="n1" onClose={() => undefined} />,
      {
        plan: { ...plan, notes: { n1: { t: 184.4, text: 'Stack' } } },
      },
    );
    fireEvent.focus(box('At'));
    fireEvent.blur(box('At'));
    fireEvent.keyDown(box('At'), { key: 'Enter' });
    expect(send).not.toHaveBeenCalled();

    type('At', '3:10');
    expect(send.mock.calls.flat(2)).toMatchObject([
      { value: 190 },
      { path: ['notes', 'n1', 'ph'] },
      { path: ['notes', 'n1', 'pt'] },
    ]);
  });
});
