import {
  EMPTY_ROSTER,
  RosterChar,
  RosterData,
  SeenCharacter,
} from '../../../renderer/roster/model';
import {
  computeOverview,
  countedChars,
  ilvlMap,
} from '../../../renderer/roster/team/overview';
import {
  planCharCount,
  planFromMembers,
  opsOfPlan,
} from '../../../renderer/roster/team/startFromMembers';
import { seedsOfMember, suggestions } from '../../../renderer/roster/team/seen';

const c = (
  player: string,
  name: string,
  cls: string,
  spec: number,
  status: RosterChar['status'] = 'main',
  realm = 'Draenor',
): RosterChar => ({ player, name, realm, class: cls, spec, status });

const team = (): RosterData => ({
  ...EMPTY_ROSTER,
  players: {
    p1: { name: 'One', role: 'tank', discordId: null, note: '', order: 0 },
    p2: { name: 'Two', role: 'healer', discordId: null, note: '', order: 0 },
    p3: { name: 'Three', role: 'ranged', discordId: null, note: '', order: 0 },
  },
  chars: {
    a: c('p1', 'Tanky', 'WARRIOR', 73),
    b: c('p2', 'Healy', 'PRIEST', 256),
    c: c('p3', 'Mage', 'MAGE', 64),
    d: c('p3', 'Lock', 'WARLOCK', 266, 'alt'),
    e: c('p3', 'Gone', 'ROGUE', 260, 'inactive'),
    f: c('p3', 'Mystery', '', 0),
  },
  settings: { gearFloor: 700 },
});

describe('countedChars', () => {
  it('never counts inactive, and follows the filter', () => {
    const names = (f: 'mains' | 'alts' | 'all') =>
      countedChars(team(), f)
        .map(([, ch]) => ch.name)
        .sort();
    expect(names('mains')).toEqual(['Healy', 'Mage', 'Mystery', 'Tanky']);
    expect(names('alts')).toEqual(['Lock']);
    expect(names('all')).toEqual(['Healy', 'Lock', 'Mage', 'Mystery', 'Tanky']);
  });
  it('ignores characters of a missing player', () => {
    const data = team();
    data.chars.z = c('nobody', 'Orphan', 'MAGE', 64);
    expect(countedChars(data, 'all').some(([id]) => id === 'z')).toBe(false);
  });
});

describe('computeOverview', () => {
  it('counts roles by spec, falling back to the card role', () => {
    const o = computeOverview(team(), 'mains', new Map());
    // Mystery has no spec: it takes its card's role (ranged).
    expect(o.roles).toEqual({ tank: 1, healer: 1, melee: 0, ranged: 2 });
    expect(o.counted).toBe(4);
  });
  it('counts classes, armor and the unknown', () => {
    const o = computeOverview(team(), 'all', new Map());
    expect(o.classes.MAGE).toBe(1);
    expect(o.classes.ROGUE).toBe(0);
    expect(o.armor).toEqual({ plate: 1, mail: 0, leather: 0, cloth: 3 });
    expect(o.unknownClass).toBe(1);
  });
  it('finds the buffs nobody brings and who brings each', () => {
    const o = computeOverview(team(), 'mains', new Map());
    const int = o.buffs.find((b) => b.buff.id === 'int');
    expect(int?.from).toEqual(['Mage']);
    expect(o.missingBuffs.map((b) => b.id)).not.toContain('int');
    expect(o.missingBuffs.map((b) => b.id)).toContain('vers');
    // Alts count under "all" only.
    const withAlt = computeOverview(team(), 'all', new Map());
    expect(withAlt.buffs.find((b) => b.buff.id === 'magic')?.from).toEqual([]);
  });
  it('counts utility', () => {
    const o = computeOverview(team(), 'all', new Map());
    const lust = o.utilities.find((u) => u.utility.id === 'lust');
    expect(lust?.count).toBe(1);
    const brez = o.utilities.find((u) => u.utility.id === 'brez');
    expect(brez?.from).toEqual(['Lock']);
  });
  it('averages known item levels and lists who is under the floor', () => {
    const levels = ilvlMap([
      { key: 'tanky-draenor', ilvl: 720 },
      { key: 'healy-draenor', ilvl: 690 },
      { key: 'mage-draenor', ilvl: null },
    ]);
    const o = computeOverview(team(), 'mains', levels);
    expect(o.ilvl).toBe(705);
    expect(o.ilvlKnown).toBe(2);
    expect(o.under).toEqual([{ name: 'Healy', ilvl: 690 }]);
    expect(o.gearFloor).toBe(700);
  });
  it('no floor, no one is under; no item levels, no average', () => {
    const data = team();
    data.settings = {};
    const o = computeOverview(
      data,
      'mains',
      ilvlMap([{ key: 'healy-draenor', ilvl: 500 }]),
    );
    expect(o.under).toEqual([]);
    expect(computeOverview(data, 'mains', new Map()).ilvl).toBeNull();
  });
});

const seen = (
  name: string,
  realm: string,
  cls: string,
  specId: number,
  lastSeenAt: number,
  member: SeenCharacter['member'] = null,
): SeenCharacter => ({
  name,
  realm,
  class: cls,
  specId,
  lastSeenAt,
  pulls: 3,
  member,
});

describe('suggestions', () => {
  const list = [
    seen('Mage', 'Draenor', 'MAGE', 64, 5), // already on the team
    seen('Brandon', 'Kazzak', 'PALADIN', 65, 10),
    seen('Brenda', 'Kazzak', 'PRIEST', 257, 30),
    seen('Zed', 'Kazzak', 'ROGUE', 260, 20, {
      discordId: '123456',
      userName: 'Zed',
    }),
  ];
  it('leaves out characters already on the team', () => {
    expect(suggestions(list, team(), '', null).map((s) => s.name)).toEqual([
      'Brenda',
      'Zed',
      'Brandon',
    ]);
  });
  it('a seen character without a realm is hidden when that name is on the team', () => {
    const noRealm = [
      seen('Mage', '', 'MAGE', 64, 5),
      seen('Other', '', 'MAGE', 64, 4),
    ];
    expect(suggestions(noRealm, team(), '', null).map((s) => s.name)).toEqual([
      'Other',
    ]);
  });
  it('filters by what is typed, accents ignored, prefix first', () => {
    expect(suggestions(list, team(), 'bren', null).map((s) => s.name)).toEqual([
      'Brenda',
    ]);
    expect(
      suggestions(list, team(), 'KAZ', null).map((s) => s.name),
    ).toHaveLength(3);
  });
  it('a guild member with a realm is hidden when a realmless character of that name is on the team (N4)', () => {
    const data = team();
    data.chars.g = c('p1', 'Norealm', 'MAGE', 64, 'main', '');
    const withRealm = [
      { ...seen('Norealm', "Zul'jin", 'MAGE', 0, 0), inGuild: true, level: 90 },
      { ...seen('Fresh', "Zul'jin", 'MAGE', 0, 0), inGuild: true, level: 90 },
    ];
    expect(suggestions(withRealm, data, '', null).map((s) => s.name)).toEqual([
      'Fresh',
    ]);
  });
  it('puts the card member’s own characters first', () => {
    expect(suggestions(list, team(), '', '123456')[0].name).toBe('Zed');
  });
  it("the guild's members (never seen in a pull) come after the seen ones, highest level first", () => {
    const guild = (name: string, level: number): SeenCharacter => ({
      ...seen(name, "Zul'jin", 'MAGE', 0, 0),
      inGuild: true,
      level,
    });
    const mixed = [
      guild('Bankalt', 12),
      guild('Ana', 90),
      list[1],
      guild('Bo', 90),
    ];
    expect(suggestions(mixed, team(), '', null).map((s) => s.name)).toEqual([
      'Brandon',
      'Ana',
      'Bo',
      'Bankalt',
    ]);
    expect(suggestions(mixed, team(), 'b', null).map((s) => s.name)).toEqual([
      'Brandon',
      'Bo',
      'Bankalt',
    ]);
  });
});

describe('seedsOfMember', () => {
  it('main = the character seen last; class and spec come from the pulls', () => {
    const seeds = seedsOfMember(
      {
        characters: [
          { name: 'Old', realm: 'Kazzak' },
          { name: 'Zed', realm: 'Kazzak' },
        ],
      },
      [
        seen('Zed', 'Kazzak', 'ROGUE', 260, 20),
        seen('Old', 'Kazzak', 'MAGE', 64, 5),
      ],
    );
    expect(seeds.map((s) => s.name)).toEqual(['Zed', 'Old']);
    expect(seeds[0]).toMatchObject({ class: 'ROGUE', spec: 260 });
  });
  it('a linked character with no realm matches the one seen with that name', () => {
    const [s] = seedsOfMember({ characters: [{ name: 'Zed' }] }, [
      seen('Zed', 'Kazzak', 'ROGUE', 260, 20),
    ]);
    expect(s).toMatchObject({ realm: 'Kazzak', spec: 260 });
  });
});

describe('planFromMembers', () => {
  const members = [
    {
      discordId: '1000001',
      userName: 'Zed',
      characters: [
        { name: 'Zed', realm: 'Kazzak' },
        { name: 'Zedalt', realm: 'Kazzak' },
        { name: 'Neverseen', realm: 'Kazzak' },
      ],
    },
    { discordId: '1000002', userName: 'Nobody', characters: [] },
    {
      discordId: '1000003',
      userName: 'Fresh',
      characters: [{ name: 'Fresh', realm: 'Kazzak' }],
    },
  ];
  const seenList = [
    seen('Zed', 'Kazzak', 'ROGUE', 260, 20),
    seen('Zedalt', 'Kazzak', 'MAGE', 64, 10),
  ];
  it('one card per member with characters; seen ones, main first', () => {
    const plan = planFromMembers(members, seenList, EMPTY_ROSTER);
    expect(plan.cards.map((p) => p.name)).toEqual(['Fresh', 'Zed']);
    const zed = plan.cards[1];
    expect(zed.role).toBe('melee');
    expect(zed.chars.map((x) => x.name)).toEqual(['Zed', 'Zedalt']);
    // No pull seen for Fresh: the first linked character comes, unknown spec.
    expect(plan.cards[0].chars).toHaveLength(1);
    expect(plan.cards[0].role).toBe('ranged');
    expect(plan.skipped).toBe(1);
    expect(planCharCount(plan)).toBe(3);
  });
  it('says which card a linked character is on and leaves it out', () => {
    const data = team();
    data.chars.z = c('p2', 'Zedalt', 'MAGE', 64, 'alt', 'Kazzak');
    const plan = planFromMembers(members, seenList, data);
    expect(plan.conflicts).toEqual([{ name: 'Zedalt', player: 'Two' }]);
    const zed = plan.cards.find((p) => p.name === 'Zed');
    expect(zed?.chars.map((x) => x.name)).toEqual(['Zed']);
  });
  it('a character linked to two members goes to the first card only', () => {
    const twice = [
      {
        discordId: '2000001',
        userName: 'Aaa',
        characters: [{ name: 'Shared', realm: 'K' }],
      },
      {
        discordId: '2000002',
        userName: 'Bbb',
        characters: [{ name: 'Shared', realm: 'K' }],
      },
    ];
    const plan = planFromMembers(twice, [], EMPTY_ROSTER);
    expect(plan.cards.map((p) => p.name)).toEqual(['Aaa']);
    expect(plan.skipped).toBe(1);
  });
  it('skips members who already have a card or whose characters are on the team', () => {
    const data = team();
    data.players.p1.discordId = '1000001';
    const plan = planFromMembers(members, seenList, data);
    expect(plan.cards.map((p) => p.name)).toEqual(['Fresh']);
  });
  it('makes ops: a card, then its characters, main first, orders in sequence', () => {
    const plan = planFromMembers(members, seenList, EMPTY_ROSTER);
    const ops = opsOfPlan(EMPTY_ROSTER, plan);
    const players = ops.filter((o) => o.path[0] === 'players');
    const chars = ops.filter((o) => o.path[0] === 'chars');
    expect(players).toHaveLength(2);
    expect(chars).toHaveLength(3);
    const orders = players.map(
      (o) => (o as { value: { order: number } }).value.order,
    );
    expect(orders).toEqual([0, 0]); // different roles, each first in its role
    expect(
      chars.filter((o) => (o as { value: RosterChar }).value.status === 'main'),
    ).toHaveLength(2);
  });
});
