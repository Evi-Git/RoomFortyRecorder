import {
  accept,
  applyOps,
  dropGone,
  initialSync,
  inverseOps,
  queue,
  rebase,
  receive,
  refuse,
  restart,
  viewOf,
} from '../../renderer/plans/sync';
import { EMPTY_PLAN, PlanData } from '../../renderer/plans/model';

const row = {
  name: 'Puzzlebox',
  realm: "Zul'jin",
  class: 'SHAMAN',
  spec: '264',
  order: 1,
  inactive: false,
};

const withRow: PlanData = applyOps(EMPTY_PLAN, [
  { op: 'set', path: ['rows', 'rabcdef1'], value: row },
]);

describe('applyOps', () => {
  it('sets, deletes and increments like the server, without changing the input', () => {
    const a = applyOps(withRow, [
      {
        op: 'set',
        path: ['cds', 'cabcdef1'],
        value: { row: 'rabcdef1', spellId: 108280, t: 110 },
      },
      { op: 'inc', path: ['cds', 'cabcdef1', 't'], by: 5 },
      { op: 'del', path: ['rows', 'rmissing1'] },
    ]);
    expect(a.cds.cabcdef1.t).toBe(115);
    expect(withRow.cds).toEqual({});
    const b = applyOps(a, [{ op: 'del', path: ['cds', 'cabcdef1'] }]);
    expect(b.cds).toEqual({});
  });

  it('does not create parents for a delete', () => {
    expect(
      applyOps(EMPTY_PLAN, [{ op: 'del', path: ['abilities', '123'] }]),
    ).toEqual(EMPTY_PLAN);
  });
});

describe('inverseOps', () => {
  it('undoes a set, a new entry and an increment', () => {
    const ops = [
      { op: 'set' as const, path: ['rows', 'rabcdef1', 'order'], value: 5 },
      {
        op: 'set' as const,
        path: ['cds', 'cnew00001'],
        value: { row: 'rabcdef1', spellId: 1, t: 2 },
      },
      { op: 'inc' as const, path: ['cds', 'cnew00001', 't'], by: 3 },
    ];
    const after = applyOps(withRow, ops);
    expect(applyOps(after, inverseOps(withRow, ops))).toEqual(withRow);
  });

  it('undoes a delete', () => {
    const ops = [{ op: 'del' as const, path: ['rows', 'rabcdef1'] }];
    expect(applyOps(applyOps(withRow, ops), inverseOps(withRow, ops))).toEqual(
      withRow,
    );
  });
});

describe('sync', () => {
  const setT = (t: number) => [
    { op: 'set' as const, path: ['timeline', 'pullId'], value: `p${t}` },
  ];

  it('shows our pending change on top of the server copy', () => {
    const s = queue(initialSync(withRow, 3), { opId: 'a', ops: setT(1) });
    expect(viewOf(s, 'plan').timeline.pullId).toBe('p1');
    expect(s.base.timeline.pullId).toBeNull();
  });

  it('accepts straight away when nothing came between', () => {
    let s = queue(initialSync(withRow, 3), { opId: 'a', ops: setT(1) });
    const r = accept(s, 'a', 4);
    s = r.state;
    expect(r.gap).toBe(false);
    expect(s.version).toBe(4);
    expect(s.pending).toEqual([]);
    expect(s.base.timeline.pullId).toBe('p1');
  });

  it('waits for the batches in between, then settles ours by its echo', () => {
    let s = queue(initialSync(withRow, 3), { opId: 'a', ops: setT(1) });
    const r = accept(s, 'a', 5);
    expect(r.gap).toBe(true);
    s = r.state;
    s = receive(s, { version: 4, ops: setT(9), opId: 'other' }).state;
    // Someone else's change lands under ours.
    expect(viewOf(s, 'plan').timeline.pullId).toBe('p1');
    s = receive(s, { version: 5, ops: setT(1), opId: 'a' }).state;
    expect(s.pending).toEqual([]);
    expect(s.version).toBe(5);
  });

  it('flags a gap and ignores repeats', () => {
    const s = initialSync(withRow, 3);
    expect(receive(s, { version: 5, ops: [], opId: 'x' }).gap).toBe(true);
    expect(receive(s, { version: 3, ops: setT(2), opId: 'x' }).state).toBe(s);
  });

  it('drops a refused batch and everything after it', () => {
    let s = initialSync(withRow, 3);
    s = queue(s, { opId: 'a', ops: setT(1) });
    s = queue(s, { opId: 'b', ops: setT(2) });
    s = queue(s, { opId: 'c', ops: setT(3) });
    s = refuse(s, 'b');
    expect(s.pending.map((p) => p.opId)).toEqual(['a']);
  });

  it('a fresh copy that already holds our accepted batch settles it', () => {
    let s = queue(initialSync(withRow, 3), { opId: 'a', ops: setT(1) });
    s = accept(s, 'a', 6).state;
    s = rebase(s, applyOps(withRow, setT(1)), 7);
    expect(s.pending).toEqual([]);
    expect(s.version).toBe(7);
  });

  it('ignores an older copy', () => {
    const s = initialSync(withRow, 5);
    expect(rebase(s, EMPTY_PLAN, 4)).toBe(s);
  });

  it('takes an older copy when the server went back, keeping what is unsent', () => {
    let s = queue(initialSync(withRow, 5), { opId: 'a', ops: setT(1) });
    s = queue(accept(s, 'a', 7).state, { opId: 'b', ops: setT(2) });
    s = restart(s, EMPTY_PLAN, 4);
    expect(s.version).toBe(4);
    expect(s.base).toBe(EMPTY_PLAN);
    // 'a' was accepted by the server that lost it: it goes out again.
    expect(s.accepted).toEqual({});
    expect(s.pending.map((p) => p.opId)).toEqual(['a', 'b']);
  });

  // One waiting change on a document of `type`, on top of `base`.
  const shown = (type: string, base: unknown, path: string[], value: unknown) =>
    viewOf(
      queue(initialSync(base, 3), {
        opId: 'a',
        ops: [{ op: 'set', path, value }],
      }),
      type,
    );

  it.each([
    ['plan', 'rows', 'inactive'],
    ['plan', 'cds', 't'],
    ['plan', 'notes', 't'],
    ['plan', 'abilities', 'hidden'],
    ['roster', 'players', 'note'],
    ['roster', 'chars', 'status'],
    ['setup', 'bosses', 'off'],
    ['calendar', 'schedules', 'until'],
  ])(
    'a waiting change to a removed %s %s item shows nothing',
    (type, section, field) => {
      const gone = { [section]: {} };
      expect(shown(type, gone, [section, 'x', field], 1)).toEqual(gone);
      expect(
        shown(type, { [section]: { x: { a: 1 } } }, [section, 'x', field], 1),
      ).toEqual({ [section]: { x: { a: 1, [field]: 1 } } });
    },
  );

  it('leaves out a waiting increment too, but not on an item just added', () => {
    const inc = { op: 'inc' as const, path: ['notes', 'n1', 't'], by: 5 };
    const base = initialSync(EMPTY_PLAN, 3);
    expect(
      viewOf(queue(base, { opId: 'a', ops: [inc] }), 'plan').notes,
    ).toEqual({});
    const added = queue(base, {
      opId: 'a',
      ops: [
        { op: 'set', path: ['notes', 'n1'], value: { t: 1, text: 'x' } },
        inc,
      ],
    });
    expect(viewOf(added, 'plan').notes).toEqual({ n1: { t: 6, text: 'x' } });
  });

  const CHAR = { items: { '1': { rank: 1 } }, got: {}, want: {} };

  it.each([
    ['a removed character, its whole section', ['chars', 'c', 'items']],
    ['a removed character, a new item', ['chars', 'c', 'items', '1']],
    ['a removed character, a got time', ['chars', 'c', 'got', '1']],
    [
      'a removed character, an item field',
      ['chars', 'c', 'items', '1', 'note'],
    ],
  ])('a waiting wishlist change to %s shows nothing', (_name, path) => {
    expect(shown('wishlist', { chars: {} }, path, 1)).toEqual({ chars: {} });
  });

  it('leaves out a field of a removed wishlist item', () => {
    const doc = { chars: { c: CHAR } };
    expect(
      shown('wishlist', doc, ['chars', 'c', 'items', '2', 'note'], 'x'),
    ).toEqual(doc);
    expect(
      shown('wishlist', doc, ['chars', 'c', 'items', '1', 'note'], 'x'),
    ).toEqual({
      chars: { c: { ...CHAR, items: { '1': { rank: 1, note: 'x' } } } },
    });
  });

  it('shows changes to a wishlist character added by an earlier one', () => {
    const state = queue(initialSync<object>({ chars: {} }, 3), {
      opId: 'a',
      ops: [
        { op: 'set', path: ['chars', 'c'], value: CHAR },
        { op: 'set', path: ['chars', 'c', 'items', '1', 'rank'], value: 2 },
        { op: 'set', path: ['chars', 'c', 'got', '1'], value: 5 },
      ],
    });
    expect(viewOf(state, 'wishlist')).toEqual({
      chars: { c: { items: { '1': { rank: 2 } }, got: { '1': 5 }, want: {} } },
    });
  });

  it('leaves out a waiting change to a removed setup seat', () => {
    const gone = { seats: { '1': {} } };
    expect(shown('setup', gone, ['seats', '1', 'p', 'role'], 'x')).toEqual(
      gone,
    );
    expect(shown('setup', gone, ['seats', '1', 'p'], { role: 'x' })).toEqual({
      seats: { '1': { p: { role: 'x' } } },
    });
  });

  it.each([
    ['signups', 'nights'],
    ['calendar', 'marks'],
    ['setup', 'seats'],
  ])('%s %s still make their parents', (type, section) => {
    expect(shown(type, {}, [section, 'n1', 'p1'], 'x')).toEqual({
      [section]: { n1: { p1: 'x' } },
    });
  });
});

describe('dropGone', () => {
  const field = (id: string) => ({
    op: 'set' as const,
    path: ['cds', id, 't'],
    value: 9,
  });

  it('keeps an entry set whole and the fields that follow it', () => {
    const s = queue(initialSync(withRow, 1), {
      opId: 'a',
      ops: [{ op: 'set', path: ['cds', 'c9'], value: { ...row } }, field('c9')],
      skipGone: true,
    });
    expect(dropGone(s, 'plan', 'a')).toBe(s);
  });

  it('leaves out the removal of something already gone', () => {
    const s = queue(initialSync(withRow, 1), {
      opId: 'a',
      ops: [
        { op: 'del', path: ['cds', 'gone'] },
        { op: 'del', path: ['rows', 'rabcdef1'] },
      ],
      skipGone: true,
    });
    expect(dropGone(s, 'plan', 'a').pending[0].ops).toEqual([
      { op: 'del', path: ['rows', 'rabcdef1'] },
    ]);
  });

  it('drops a batch with nothing left, and leaves other batches alone', () => {
    const gone = { opId: 'a', ops: [field('gone')] };
    const marked = queue(initialSync(withRow, 1), {
      ...gone,
      skipGone: true,
    });
    expect(dropGone(marked, 'plan', 'a').pending).toEqual([]);
    const plain = queue(initialSync(withRow, 1), gone);
    expect(dropGone(plain, 'plan', 'a')).toBe(plain);
  });
});
