import { describeChange } from '../../renderer/plans/describe';
import {
  addCd,
  addNote,
  addRow,
  moveCd,
  removeCd,
  removeNote,
  removeRow,
  setAbility,
  setCdSetting,
  setNoteField,
  setRowField,
  setTimelinePull,
  switchTimer,
  type PlanData,
} from '../../renderer/plans/model';

const plan: PlanData = {
  v: 1,
  timeline: { pullId: null },
  rows: {
    rpuzzle0001: {
      name: 'Puzzlebox',
      realm: '',
      class: 'SHAMAN',
      spec: '264',
      order: 1,
      inactive: false,
    },
  },
  cds: {
    c1: { row: 'rpuzzle0001', spellId: 108280, t: 110 },
    c2: { row: 'rpuzzle0001', spellId: 98008, t: 95 },
  },
  notes: {},
};
const evi = { userName: 'Evi' };
const d = (ops: Parameters<typeof describeChange>[0], context = {}) =>
  describeChange(ops, evi, plan, context);

describe('describeChange', () => {
  it('moved', () => {
    expect(d(moveCd('c1', 200, { ph: 2, pt: 20 }))).toBe(
      'Evi moved Healing Tide Totem to 3:20',
    );
    expect(d([...moveCd('c1', 200), ...moveCd('c2', 10)])).toBe(
      'Evi moved 2 cooldowns',
    );
  });
  it('placed', () => {
    expect(
      d(addCd('cx', { row: 'rpuzzle0001', spellId: 108280, t: 110 })),
    ).toBe('Evi placed Healing Tide Totem for Puzzlebox at 1:50');
  });
  it('removed cooldowns and raiders', () => {
    expect(d([...removeCd('a'), ...removeCd('b'), ...removeCd('c')])).toBe(
      'Evi removed 3 cooldowns',
    );
    expect(d(removeCd('a'))).toBe('Evi removed a cooldown');
    expect(d(removeRow({ cds: {} }, 'rpuzzle0001').flat())).toBe(
      'Evi removed a raider',
    );
    expect(
      d(
        removeRow(
          { cds: { c1: plan.cds.c1, c2: plan.cds.c2 } },
          'rpuzzle0001',
        ).flat(),
      ),
    ).toBe('Evi removed a raider');
  });
  it('added raiders', () => {
    const row = (name: string) => ({
      name,
      realm: '',
      class: '',
      spec: '',
      order: 1,
      inactive: false,
    });
    expect(
      d([
        ...addRow('ra', row('Puzzlebox')),
        ...addRow('rb', row('B')),
        ...addRow('rc', row('C')),
        ...addRow('rd', row('D')),
        ...addRow('re', row('E')),
      ]),
    ).toBe('Evi added Puzzlebox and 4 others');
    expect(d(addRow('ra', row('Solo')))).toBe('Evi added Solo');
  });
  it('reminder text, timer, countdown, anchor', () => {
    expect(d(setCdSetting('c2', 'note', 'Soak it'))).toBe(
      "Evi set Spirit Link Totem's reminder text",
    );
    expect(d(setCdSetting('c2', 'note', null))).toBe(
      "Evi cleared Spirit Link Totem's reminder text",
    );
    expect(d(setCdSetting('c2', 'timer', 'pull'))).toBe(
      "Evi set Spirit Link Totem's timer to the pull",
    );
    // a switch that also pins the time reads as a timer change, not a move
    expect(d(switchTimer('cds', 'c2', 'pull', { t: 100 }))).toBe(
      "Evi set Spirit Link Totem's timer to the pull",
    );
    expect(d(switchTimer('cds', 'c2', null, { ph: 2, pt: 5 }))).toBe(
      "Evi reset Spirit Link Totem's timer",
    );
    expect(d(setCdSetting('c2', 'countdown', 3))).toBe(
      "Evi set Spirit Link Totem's countdown to 3 s",
    );
    expect(d(setCdSetting('c2', 'anchor', { spellId: 5, n: 1 }))).toBe(
      'Evi linked Spirit Link Totem to a boss cast',
    );
  });
  it('absent and present', () => {
    expect(d(setRowField('rpuzzle0001', 'inactive', true))).toBe(
      'Evi marked Puzzlebox absent',
    );
    expect(d(setRowField('rpuzzle0001', 'inactive', false))).toBe(
      'Evi marked Puzzlebox present',
    );
  });
  it('timeline and start', () => {
    expect(d(setTimelinePull('abc'))).toBe('Evi changed the boss timeline');
    expect(d(setTimelinePull(null), { first: true })).toBe(
      'Evi started the plan',
    );
  });
  it('boss abilities', () => {
    const abilityName = () => 'Dread Breath';
    expect(d(setAbility(123, { kind: 'raid' }), { abilityName })).toBe(
      'Evi set Dread Breath to Raid damage',
    );
    expect(d(setAbility(123, { kind: 'raid' }))).toBe(
      'Evi set a boss ability to Raid damage',
    );
    expect(d(setAbility(123, null), { abilityName })).toBe(
      'Evi reset Dread Breath',
    );
  });
  it('general assignments', () => {
    expect(d(addNote('n1', { t: 30, text: 'Stack' }))).toBe(
      'Evi added a general assignment: Stack',
    );
    expect(d(setNoteField('n1', 'text', 'x'))).toBe(
      'Evi changed a general assignment',
    );
    expect(d(setNoteField('n1', 'who', 'healer'))).toBe(
      'Evi changed who a general assignment is for',
    );
    expect(d(removeNote('n1'))).toBe('Evi removed a general assignment');
  });
  it('several kinds: the first and a count', () => {
    expect(
      d([
        ...moveCd('c1', 200),
        ...setCdSetting('c2', 'note', 'x'),
        ...removeNote('n1'),
        ...removeCd('q'),
      ]),
    ).toBe('Evi moved Healing Tide Totem to 3:20 and 3 more changes');
  });
  it('someone unknown, nothing known', () => {
    expect(describeChange(setTimelinePull('a'), null, plan)).toBe(
      'Someone changed the boss timeline',
    );
    expect(
      describeChange([{ op: 'set', path: ['zzz', 'a'], value: 1 }], evi, plan),
    ).toBe('Evi changed one thing');
  });

  it('look changes in words, one and many', () => {
    const lines: PlanData = {
      ...plan,
      cds: {
        ...plan.cds,
        c3: { row: 'rpuzzle0001', spellId: 6262, itemId: 5512, t: 5 },
      },
    };
    const set = (path: string[], value: unknown) =>
      ({ op: 'set', path, value }) as const;
    const say = (ops: Parameters<typeof describeChange>[0]) =>
      describeChange(ops, evi, lines);
    expect(say([set(['cds', 'c1', 'displayType'], 'bar')])).toBe(
      'Evi changed how Healing Tide Totem shows in game',
    );
    // Several fields of one line are one change.
    expect(
      say([
        set(['cds', 'c3', 'duration'], 5),
        { op: 'del', path: ['cds', 'c3', 'colors'] },
      ]),
    ).toBe('Evi changed how Healthstone shows in game');
    expect(
      say(
        ['c1', 'c2', 'c3'].map((id) => set(['cds', id, 'ttsDisabled'], true)),
      ),
    ).toBe('Evi changed how 3 cooldowns show in game');
    expect(say([set(['notes', 'n1', 'soundName'], 'Alarm Clock')])).toBe(
      'Evi changed how a general assignment shows in game',
    );
    expect(
      say([
        { op: 'del', path: ['notes', 'n1', 'itemId'] },
        set(['notes', 'n1', 'spellId'], 642),
        set(['notes', 'n2', 'glowUnits'], ['Mate']),
      ]),
    ).toBe('Evi changed how 2 general assignments show in game');
    expect(say([set(['cds', 'c1', 'countdown'], 0)])).toBe(
      "Evi turned off Healing Tide Totem's countdown",
    );
    expect(say([set(['cds', 'c3', 'note'], 'Now')])).toBe(
      "Evi set Healthstone's reminder text",
    );
    expect(
      say(
        addCd('cx', { row: 'rpuzzle0001', spellId: 6262, itemId: 5512, t: 5 }),
      ),
    ).toBe('Evi placed Healthstone for Puzzlebox at 0:05');
  });
});
