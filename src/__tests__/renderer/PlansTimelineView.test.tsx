/** @jest-environment jsdom */

// The timeline's settings panel opens for every way of selecting lines.
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { Clipboard, PlanEditor } from '../../renderer/plans/editor';
import { PlanEditorProvider } from '../../renderer/plans/editor';
import TimelineView from '../../renderer/plans/timeline/TimelineView';
import type { PlanData } from '../../renderer/plans/model';
import { applyOps } from '../../renderer/plans/sync';
import { CdIcon } from '../../renderer/plans/grid/chips';

jest.mock('../../renderer/logs/SpellIcon', () => ({
  __esModule: true,
  default: () => null,
  useSpell: () => null,
}));
jest.mock('../../renderer/AbilityCard', () => ({
  GameIcon: ({ className }: { className: string }) => (
    <span data-testid="game-icon" className={className} />
  ),
}));
// Item 7 is known at once; the rest are looked up as usual (never answered).
jest.mock('../../renderer/plans/itemInfo', () => {
  const real = jest.requireActual('../../renderer/plans/itemInfo');
  return {
    ...real,
    useItem: (id?: number) =>
      id === 7 ? { info: { name: 'Stone', icon: 'inv' } } : real.useItem(id),
  };
});
jest.mock('../../renderer/plans/api', () => ({
  getPlanItems: () => new Promise(() => {}),
}));
jest.mock('../../renderer/plans/GlowGrid', () => ({
  __esModule: true,
  default: () => null,
}));

const start: PlanData = {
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
    c1: { row: 'r1', spellId: 64843, t: 10 },
    c2: { row: 'r1', spellId: 64843, t: 100 },
  },
  notes: { n1: { t: 50, text: 'Stack' } },
};

/** Someone else removes a line: it leaves the plan and the selection. */
let theyRemove: (id: string) => void = () => {};

const Harness = () => {
  const [plan, setPlan] = React.useState(start);
  const [selection, setSelection] = React.useState<ReadonlySet<string>>(
    new Set(),
  );
  const [clipboard, setClipboard] = React.useState<Clipboard | null>(null);
  React.useEffect(() => {
    theyRemove = (id) => {
      setPlan((p) => applyOps(p, [{ op: 'del', path: ['cds', id] }]));
      setSelection((s) => new Set([...s].filter((other) => other !== id)));
    };
  }, []);
  const value = {
    plan,
    doc: {
      plan,
      remote: [],
      send: (ops: Parameters<typeof applyOps>[1]) =>
        setPlan((p) => applyOps(p, ops)),
    },
    timeline: {
      status: 'ready',
      timeline: {
        v: 1,
        pullId: 'p1',
        encounterId: 1,
        difficultyId: 16,
        duration: 300,
        phases: [],
        casts: [],
        abilities: {},
        npcs: {},
      },
      pull: null,
      pulls: [],
      error: null,
    },
    grants: { planEditAll: true, planEditOwn: true },
    lookSupported: true,
    mayEditAll: true,
    mayEditCd: () => true,
    selection,
    setSelection: (ids: Iterable<string>) => setSelection(new Set(ids)),
    clipboard,
    setClipboard,
    hiddenCategories: new Set(),
    setHiddenCategories: () => {},
    pickTimelinePull: () => {},
    active: true,
  } as unknown as PlanEditor;
  return (
    <PlanEditorProvider value={value}>
      <TimelineView />
    </PlanEditorProvider>
  );
};

// Where each chip sits on screen: jsdom lays nothing out.
const LEFT: Record<string, number> = { c1: 10, n1: 50, c2: 100 };

const chip = (id: string) =>
  document.querySelector<HTMLElement>(`[data-chip][data-cd="${id}"]`)!;
const lane = () => document.querySelector<HTMLElement>('[data-lane-row="r1"]')!;
const manyLines = () => screen.queryByTestId('lines-settings');

/** Ctrl+drag a box over empty lane space, from x0 to x1. */
const marquee = (x0: number, x1: number) => {
  fireEvent.pointerDown(lane(), {
    button: 0,
    ctrlKey: true,
    clientX: x0,
    clientY: 0,
  });
  fireEvent.pointerMove(window, { clientX: x1, clientY: 20 });
  fireEvent.pointerUp(window, { clientX: x1, clientY: 20 });
  act(() => {
    jest.runOnlyPendingTimers();
  });
};
const closePanel = () =>
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
const key = (k: string) => fireEvent.keyDown(window, { key: k, ctrlKey: true });

describe('timeline settings panel', () => {
  const realRect = Element.prototype.getBoundingClientRect;

  beforeAll(() => {
    // jsdom has none of these.
    window.structuredClone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
    window.PointerEvent = MouseEvent as typeof PointerEvent;
    window.ResizeObserver = class {
      observe() {}

      unobserve() {}

      disconnect() {}
    };
  });

  beforeEach(() => {
    jest.useFakeTimers();
    Element.prototype.getBoundingClientRect = function rect() {
      const id = (this as HTMLElement).dataset?.cd;
      if (id === undefined) return realRect.call(this);
      const left = LEFT[id] ?? 200;
      return { left, right: left + 5, top: 5, bottom: 15 } as DOMRect;
    };
  });

  afterEach(() => {
    Element.prototype.getBoundingClientRect = realRect;
    jest.useRealTimers();
  });

  it('opens for a box select, notes and cooldowns together', () => {
    render(<Harness />);
    marquee(0, 120);
    expect(manyLines()?.getAttribute('aria-label')).toBe('3 lines settings');

    // Closed with X, and an empty box leaves it closed.
    closePanel();
    expect(manyLines()).toBeNull();
    marquee(400, 500);
    expect(manyLines()).toBeNull();
    // Boxing the same lines again brings it back.
    marquee(0, 120);
    expect(manyLines()).not.toBeNull();
  });

  it('stays open for the lines left when someone removes its own', () => {
    render(<Harness />);
    fireEvent.click(chip('c2'), { ctrlKey: true });
    fireEvent.click(chip('n1'), { ctrlKey: true });
    fireEvent.click(chip('c1'), { ctrlKey: true });
    expect(manyLines()).toBeTruthy();
    act(() => theyRemove('c1'));
    expect(manyLines()).toBeTruthy();
  });

  it('opens for Ctrl+double-click', () => {
    render(<Harness />);
    // A double click is two clicks first: select, then unselect.
    fireEvent.click(chip('c1'), { ctrlKey: true });
    fireEvent.click(chip('c1'), { ctrlKey: true });
    fireEvent.doubleClick(chip('c1'), { ctrlKey: true });
    expect(manyLines()?.getAttribute('aria-label')).toBe('2 lines settings');
  });

  it('opens for pasted cooldowns', () => {
    render(<Harness />);
    marquee(0, 120);
    closePanel();
    key('c');
    key('v');
    expect(manyLines()?.getAttribute('aria-label')).toBe('2 lines settings');
    expect(document.querySelectorAll('[data-chip][data-cd-el]')).toHaveLength(
      4,
    );
  });
});

describe('item icons', () => {
  it('are bordered with the theme line color', () => {
    render(<CdIcon cd={{ spellId: 1, itemId: 7 }} />);
    const { className } = screen.getByTestId('game-icon');
    expect(className).toContain('border-panel-line');
    expect(className).not.toContain('black');
  });
});

describe('new general assignment', () => {
  it('saves pasted tabs as spaces', () => {
    window.structuredClone ??= <T,>(v: T): T => JSON.parse(JSON.stringify(v));
    window.ResizeObserver ??= class {
      observe() {}

      unobserve() {}

      disconnect() {}
    };
    // The popover anchors on a DOMRect, which jsdom lacks.
    window.DOMRect ??= class {} as unknown as typeof DOMRect;
    render(<Harness />);
    fireEvent.click(
      screen.getByTestId('tl-notes').querySelector('[data-lane="notes"]')!,
    );
    fireEvent.change(screen.getByPlaceholderText('Stack in the middle'), {
      target: { value: 'Soak\tleft' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    const texts = screen.getAllByTestId('tl-note').map((n) => n.textContent);
    expect(texts.join('|')).toContain('Soak left');
  });
});
