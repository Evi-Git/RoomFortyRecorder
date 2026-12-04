import {
  EMPTY_ROSTER,
  RosterData,
  RosterChar,
  CollabOp,
} from '../../../renderer/roster/model';
import {
  addCharOps,
  cleanText,
  moveOps,
  newCardOps,
  noteOps,
  removeCharOps,
  renameOps,
  roleGroup,
  setClassOps,
  setRoleOps,
  setSpecOps,
  setStatusOps,
} from '../../../renderer/roster/team/ops';

const char = (
  player: string,
  name: string,
  status: RosterChar['status'],
  spec = 65,
  cls = 'PALADIN',
): RosterChar => ({ player, name, realm: 'Draenor', class: cls, spec, status });

/** Apply set/del ops to a copy of the data (just enough for these tests). */
const apply = (data: RosterData, ops: CollabOp[]): RosterData => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a tiny path walker for plain JSON
  const next = structuredClone(data) as unknown as Record<string, any>;
  ops.forEach((o) => {
    let at = next;
    o.path.slice(0, -1).forEach((k) => {
      at = at[k];
    });
    const last = o.path[o.path.length - 1];
    if (o.op === 'set') at[last] = (o as { value: unknown }).value;
    else delete at[last];
  });
  return next as unknown as RosterData;
};

const team = (): RosterData => ({
  ...EMPTY_ROSTER,
  players: {
    pa: { name: 'A', role: 'healer', discordId: null, note: '', order: 0 },
    pb: { name: 'B', role: 'healer', discordId: null, note: '', order: 1 },
    pc: { name: 'C', role: 'tank', discordId: null, note: '', order: 0 },
  },
  chars: {
    h1: char('pa', 'Alpha', 'main'),
    h2: char('pa', 'Beta', 'alt'),
    h3: char('pa', 'Gamma', 'alt'),
    h4: char('pb', 'Delta', 'main'),
  },
});

describe('newCardOps', () => {
  it('makes the first character the main and the rest alts, dropping repeats', () => {
    const { pid, ops } = newCardOps(team(), {
      name: '  Newbie ',
      role: 'melee',
      discordId: '12345678',
      chars: [
        { name: 'One', realm: 'Zul’jin', class: '', spec: 70 },
        { name: 'Two', realm: '', class: 'MAGE', spec: 0 },
        { name: 'one', realm: 'Zuljin', class: '', spec: 0 },
      ],
    });
    const data = apply(team(), ops);
    expect(pid).toMatch(/^p[a-z0-9]{6,20}$/);
    expect(data.players[pid]).toMatchObject({
      name: 'Newbie',
      role: 'melee',
      discordId: '12345678',
      order: 0,
    });
    const mine = Object.values(data.chars).filter((c) => c.player === pid);
    expect(mine.map((c) => [c.name, c.status])).toEqual([
      ['One', 'main'],
      ['Two', 'alt'],
    ]);
    // The class follows the spec.
    expect(mine[0].class).toBe('PALADIN');
  });

  it('puts the card last in its role', () => {
    const { pid, ops } = newCardOps(team(), {
      name: 'Z',
      role: 'healer',
      discordId: null,
      chars: [],
    });
    expect(apply(team(), ops).players[pid].order).toBe(2);
  });

  it('drops a spec that belongs to another class', () => {
    const { ops } = newCardOps(team(), {
      name: 'Z',
      role: 'healer',
      discordId: null,
      chars: [{ name: 'Mixed', realm: '', class: 'MAGE', spec: 65 }],
    });
    const added = ops.find((o) => o.path[0] === 'chars') as {
      value: RosterChar;
    };
    expect(added.value.spec).toBe(0);
    expect(added.value.class).toBe('MAGE');
  });
});

describe('addCharOps', () => {
  it('is the main when the card has none', () => {
    const data = team();
    const noMain = apply(data, [
      { op: 'set', path: ['chars', 'h4', 'status'], value: 'inactive' },
    ]);
    const ops = addCharOps(noMain, 'pb', {
      name: 'Eps',
      realm: '',
      class: '',
      spec: 0,
    });
    expect((ops[0] as { value: RosterChar }).value.status).toBe('main');
    const alt = addCharOps(data, 'pb', {
      name: 'Eps',
      realm: '',
      class: '',
      spec: 0,
    });
    expect((alt[0] as { value: RosterChar }).value.status).toBe('alt');
  });
  it('ignores an unknown card or an empty name', () => {
    expect(
      addCharOps(team(), 'nope', { name: 'X', realm: '', class: '', spec: 0 }),
    ).toEqual([]);
    expect(
      addCharOps(team(), 'pa', { name: ' ', realm: '', class: '', spec: 0 }),
    ).toEqual([]);
  });
});

describe('status', () => {
  it('make main demotes the old main', () => {
    const data = apply(team(), setStatusOps(team(), 'h2', 'main'));
    expect(data.chars.h1.status).toBe('alt');
    expect(data.chars.h2.status).toBe('main');
  });
  it('a main made inactive hands the main to the first alt', () => {
    const data = apply(team(), setStatusOps(team(), 'h1', 'inactive'));
    expect(data.chars.h1.status).toBe('inactive');
    expect(data.chars.h2.status).toBe('main');
    expect(data.chars.h3.status).toBe('alt');
  });
  it('marking active gives the main to a card that has none', () => {
    const lone = apply(team(), [
      { op: 'set', path: ['chars', 'h4', 'status'], value: 'inactive' },
    ]);
    expect(apply(lone, setStatusOps(lone, 'h4', 'alt')).chars.h4.status).toBe(
      'main',
    );
  });
  it('does nothing when nothing changes', () => {
    expect(setStatusOps(team(), 'h1', 'main')).toEqual([]);
    expect(setStatusOps(team(), 'nope', 'main')).toEqual([]);
  });
});

describe('removeCharOps', () => {
  it('promotes an alt when the main goes', () => {
    const data = apply(team(), removeCharOps(team(), 'h1'));
    expect(data.chars.h1).toBeUndefined();
    expect(data.chars.h2.status).toBe('main');
  });
  it('just removes an alt', () => {
    expect(removeCharOps(team(), 'h3')).toHaveLength(1);
  });
});

describe('spec and class', () => {
  it('a spec sets its class too', () => {
    const data = apply(team(), setSpecOps(team(), 'h1', 62));
    expect(data.chars.h1).toMatchObject({ spec: 62, class: 'MAGE' });
  });
  it('a new class clears a spec that no longer fits', () => {
    const data = apply(team(), setClassOps(team(), 'h1', 'MAGE'));
    expect(data.chars.h1).toMatchObject({ class: 'MAGE', spec: 0 });
    expect(setClassOps(team(), 'h1', 'PALADIN')).toEqual([]);
  });
});

describe('order and role', () => {
  it('moves a card down and renumbers the group', () => {
    const data = apply(team(), moveOps(team(), 'pa', 1));
    expect(roleGroup(data, 'healer')).toEqual(['pb', 'pa']);
  });
  it('does not move past the ends', () => {
    expect(moveOps(team(), 'pa', -1)).toEqual([]);
    expect(moveOps(team(), 'pb', 1)).toEqual([]);
  });
  it('moves cards with equal order values', () => {
    const tied = apply(team(), [
      { op: 'set', path: ['players', 'pb', 'order'], value: 0 },
    ]);
    const data = apply(tied, moveOps(tied, 'pb', -1));
    expect(roleGroup(data, 'healer')).toEqual(['pb', 'pa']);
    expect(data.players.pa.order).not.toBe(data.players.pb.order);
  });
  it('a role change goes last in the new group', () => {
    const data = apply(team(), setRoleOps(team(), 'pa', 'tank'));
    expect(data.players.pa).toMatchObject({ role: 'tank', order: 1 });
  });
});

describe('text fields', () => {
  it('drops C1 control characters too', () => {
    expect(cleanText('A\u0080b\u009fc\u007f', 24)).toBe('Abc');
  });
  it('drops control characters', () => {
    expect(cleanText('Ab\u0000c\n d ', 24)).toBe('Abc d');
  });
  it('trims, limits and skips no-ops', () => {
    expect(renameOps(team(), 'pa', '   ')).toEqual([]);
    expect(renameOps(team(), 'pa', 'A')).toEqual([]);
    const ops = renameOps(team(), 'pa', 'x'.repeat(40));
    expect((ops[0] as { value: string }).value).toHaveLength(24);
    const note = noteOps(team(), 'pa', 'a'.repeat(200));
    expect((note[0] as { value: string }).value).toHaveLength(120);
    expect(noteOps(team(), 'pa', '')).toEqual([]);
  });
});

describe('a character on two cards', () => {
  it('add character refuses one that is on a card already', () => {
    expect(
      addCharOps(team(), 'pb', {
        name: 'alpha',
        realm: 'DRAENOR',
        class: '',
        spec: 0,
      }),
    ).toEqual([]);
  });
  it('a new card skips characters on another card', () => {
    const { ops } = newCardOps(team(), {
      name: 'N',
      role: 'melee',
      discordId: null,
      chars: [
        { name: 'Alpha', realm: 'Draenor', class: '', spec: 0 },
        { name: 'Fresh', realm: 'Draenor', class: '', spec: 0 },
      ],
    });
    const names = ops
      .filter((o) => o.path[0] === 'chars')
      .map((o) => (o as { value: RosterChar }).value.name);
    expect(names).toEqual(['Fresh']);
  });
});
