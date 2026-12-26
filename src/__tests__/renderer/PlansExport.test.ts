import {
  allNotes,
  bossNote,
  myNote,
  noteAppliesTo,
  nsrtPhase,
  whoLabel,
  whoTag,
} from '../../renderer/plans/export';
import { rowSpecText } from '../../renderer/plans/grid/rowLook';
import type { PlanData } from '../../renderer/plans/model';

const row = (name: string, spec: string, cls: string, inactive = false) => ({
  name,
  realm: "Zul'jin",
  class: cls,
  spec,
  order: 1,
  inactive,
});

const plan: PlanData = {
  v: 1,
  timeline: { pullId: null },
  rows: {
    rtank00001: row('Evipaladin', '66', 'PALADIN'),
    rheal00001: row('Puzzlebox', '264', 'SHAMAN'),
    rheal00002: row('Shadeaux', '257', 'PRIEST', true),
    rdps000001: row('Weird;Na:me', '63', 'MAGE'),
  },
  cds: {
    c1: { row: 'rheal00001', spellId: 108280, t: 125.4 },
    c2: {
      row: 'rheal00001',
      spellId: 98008,
      t: 40,
      countdown: 3,
      note: 'Soak: left; now',
    },
    c3: { row: 'rheal00002', spellId: 64843, t: 70 },
    c4: { row: 'rdps000001', spellId: 190319, t: 10 },
    c5: {
      row: 'rtank00001',
      spellId: 31884,
      t: 200,
      ph: 2,
      pt: 20,
      timer: 'phase',
    },
  },
  notes: {
    n1: { t: 30, text: 'Stack in the middle' },
    n2: { t: 60, text: 'Heal up', who: 'healer' },
    n3: { t: 90, text: 'Just you', who: 'row:rheal00001' },
    n4: { t: 95, text: 'Gone', who: 'row:rheal00002' },
  },
};
const phases = [
  { n: 1, t: 0, label: 'P1' },
  { n: 2, t: 180, label: 'P2' },
];
const src = {
  plan,
  timeline: null,
  encounterId: 3513,
  difficultyId: 16,
  bossName: "Kith'ix",
};

describe('bossNote', () => {
  it('writes the header and lines by time, pull timer without phases', () => {
    const { text, reminders } = bossNote(src);
    const lines = text.split('\n');
    expect(lines[0]).toBe("EncounterID:3513;Difficulty:Mythic;Name:Kith'ix;");
    expect(lines.slice(1)).toEqual([
      'time:10;ph:1;tag:WeirdName;spellid:190319;',
      'time:30;ph:1;tag:everyone;text:Stack in the middle;',
      'time:40;ph:1;tag:Puzzlebox;spellid:98008;countdown:3;text:Soak left now;',
      'time:60;ph:1;tag:healer;text:Heal up;',
      'time:90;ph:1;tag:Puzzlebox;text:Just you;',
      'time:125;ph:1;tag:Puzzlebox;spellid:108280;',
      'time:20;ph:2;tag:Evipaladin;spellid:31884;',
    ]);
    expect(reminders).toBe(7);
  });

  it('times from the phase when the timeline has phases', () => {
    const lines = bossNote({ ...src, timeline: { phases } }).text.split('\n');
    // worked out from the active timeline's phases
    expect(lines).toContain('time:20;ph:2;tag:Evipaladin;spellid:31884;');
    expect(lines).toContain('time:125;ph:1;tag:Puzzlebox;spellid:108280;');
    // a newer reference pull whose phase 2 came 15 s earlier: a phase-timed
    // cast keeps its phase and seconds into it (WoWUtils' "from phase")
    const shifted = bossNote({
      ...src,
      timeline: {
        phases: [
          { n: 1, t: 0, label: 'P1' },
          { n: 2, t: 165, label: 'P2' },
        ],
      },
    }).text.split('\n');
    expect(shifted).toContain('time:20;ph:2;tag:Evipaladin;spellid:31884;');
    // still last: it now sits at 185 s, after the 125 s cast
    expect(shifted.indexOf('time:20;ph:2;tag:Evipaladin;spellid:31884;')).toBe(
      shifted.length - 1,
    );
    const late = bossNote({
      ...src,
      timeline: { phases },
      plan: {
        ...plan,
        cds: { x: { row: 'rheal00001', spellId: 1, t: 190.4 } },
        notes: {},
      },
    });
    expect(late.text).toContain('time:10;ph:2;tag:Puzzlebox;spellid:1;');
  });

  it('timer pull on a plan with phases writes the time from the pull', () => {
    const p: PlanData = {
      ...plan,
      cds: {
        x: {
          row: 'rheal00001',
          spellId: 1,
          t: 200,
          ph: 2,
          pt: 20,
          timer: 'pull',
        },
      },
      notes: {},
    };
    expect(bossNote({ ...src, plan: p, timeline: { phases } }).text).toContain(
      'time:200;ph:1;tag:Puzzlebox;spellid:1;',
    );
  });

  it("writes NSRT's phase numbers: an intermission is a half", () => {
    const coiled = [
      { n: 1, t: 0, label: 'Stage One' },
      { n: 2, t: 60, label: 'Stage Two' },
      { n: 3, t: 120, label: 'Intermission: The Coil' },
      { n: 4, t: 160, label: 'Stage Three' },
    ];
    const cd = (ph: number) => ({
      row: 'rheal00001',
      spellId: ph,
      t: 0,
      ph,
      pt: 10,
    });
    const { text } = bossNote({
      ...src,
      timeline: { phases: coiled },
      plan: {
        ...plan,
        cds: { a: cd(2), b: cd(3), c: cd(4) },
        notes: { n: { t: 125, text: 'By its time' } },
      },
    });
    expect(text.split('\n').slice(1)).toEqual([
      'time:10;ph:2;tag:Puzzlebox;spellid:2;',
      'time:5;ph:2.5;tag:everyone;text:By its time;',
      'time:10;ph:2.5;tag:Puzzlebox;spellid:3;',
      'time:10;ph:3;tag:Puzzlebox;spellid:4;',
    ]);
  });

  it('numbers phases without a name, past the last one, and by the flag', () => {
    const at = (labels: string[], flags: (boolean | undefined)[] = []) =>
      labels.map((label, i) => ({
        n: i + 1,
        t: i * 40,
        label,
        ...(flags[i] === undefined ? {} : { intermission: flags[i] }),
      }));
    const all = (p: ReturnType<typeof at>, count = p.length) =>
      Array.from({ length: count }, (_, i) => nsrtPhase(i + 1, p));
    expect(all(at(['Phase 1', 'Phase 2', 'Phase 3']))).toEqual([1, 2, 3]);
    expect(
      all(at(['Stage One', 'Intermission 1', 'Intermission 2', 'Stage Two'])),
    ).toEqual([1, 1.5, 1.75, 2]);
    expect(all(at(['P1', 'P2', 'Intermission']), 5)).toEqual([1, 2, 2.5, 3, 4]);
    expect(
      all(at(['P1', 'The Void', 'Intermission?'], [false, true, false])),
    ).toEqual([1, 1.5, 2]);
    expect(nsrtPhase(3, [])).toBe(3);
  });

  it('leaves out inactive rows and notes for them', () => {
    const { text } = bossNote(src);
    expect(text).not.toContain('Shadeaux');
    expect(text).not.toContain('spellid:64843');
    expect(text).not.toContain('Gone');
  });

  it('cleans names and text of separators', () => {
    const { text } = bossNote(src);
    expect(text).toContain('tag:WeirdName;');
    expect(text).not.toMatch(/text:[^;]*:/);
  });

  it('header only for an empty plan, LFR named', () => {
    const r = bossNote({
      ...src,
      difficultyId: 17,
      plan: { ...plan, cds: {}, notes: {} },
    });
    expect(r).toEqual({
      text: "EncounterID:3513;Difficulty:LFR;Name:Kith'ix;",
      reminders: 0,
    });
  });
});

describe('whoTag', () => {
  it('maps audiences to NSRT tags', () => {
    expect(whoTag(undefined, plan.rows)).toBe('everyone');
    expect(whoTag('dps', plan.rows)).toBe('damager');
    expect(whoTag('g3', plan.rows)).toBe('group3');
    expect(whoTag('class:PRIEST', plan.rows)).toBe('5');
    expect(whoTag('spec:264', plan.rows)).toBe('264');
    expect(whoTag('melee', plan.rows)).toBe('melee');
    expect(whoTag('row:rheal00001', plan.rows)).toBe('Puzzlebox');
    expect(whoTag('row:rgone00001', plan.rows)).toBeNull();
  });
});

describe('myNote', () => {
  const keys = new Set(['puzzlebox-zuljin']);
  it('has my rows and the notes that apply to me', () => {
    const { text, reminders } = myNote({ ...src, myKeys: keys });
    expect(text.split('\n').slice(1)).toEqual([
      'time:30;ph:1;tag:everyone;text:Stack in the middle;',
      'time:40;ph:1;tag:Puzzlebox;spellid:98008;countdown:3;text:Soak left now;',
      'time:60;ph:1;tag:healer;text:Heal up;',
      'time:90;ph:1;tag:Puzzlebox;text:Just you;',
      'time:125;ph:1;tag:Puzzlebox;spellid:108280;',
    ]);
    expect(reminders).toBe(5);
  });
  it('drops notes for other roles and nothing when no rows are mine', () => {
    const tank = myNote({ ...src, myKeys: new Set(['evipaladin-zuljin']) });
    expect(tank.text).not.toContain('Heal up');
    expect(tank.text).toContain('spellid:31884');
    expect(myNote({ ...src, myKeys: new Set(['nobody']) }).reminders).toBe(1);
  });
  it('noteAppliesTo: groups count for everyone', () => {
    expect(noteAppliesTo('g5', [])).toBe(true);
    expect(noteAppliesTo('healer', [])).toBe(false);
  });
});

describe('allNotes', () => {
  it('joins bosses with a blank line and skips empty ones', () => {
    const a = bossNote(src);
    const empty = bossNote({ ...src, plan: { ...plan, cds: {}, notes: {} } });
    const all = allNotes([a, empty, a]);
    expect(all.text).toBe(`${a.text}\n\n${a.text}`);
    expect(all.reminders).toBe(14);
  });
});

describe('class and spec labels (N13)', () => {
  test('whoLabel spells classes and names specs', () => {
    expect(whoLabel('class:DEATHKNIGHT', {})).toBe('Death Knight');
    expect(whoLabel('class:demonhunter', {})).toBe('Demon Hunter');
    expect(whoLabel('spec:264', {})).toBe('Restoration Shaman');
    expect(whoLabel('spec:1', {})).toBe('One spec');
  });
  test('a row with a class and no spec reads as the class', () => {
    expect(rowSpecText({ class: 'DEMONHUNTER', spec: '' })).toBe(
      'Demon Hunter',
    );
  });
});

describe('how a line looks and sounds (6.7)', () => {
  const of = (cds: PlanData['cds'], notes: PlanData['notes'] = {}) =>
    bossNote({ ...src, plan: { ...plan, cds, notes } })
      .text.split('\n')
      .slice(1);
  const cd = { row: 'rheal00001', spellId: 98008, t: 40 };

  it('writes style, seconds, voice, sound, color and glow', () => {
    const look = {
      displayType: 'bar' as const,
      duration: 12,
      ttsText: 'aura; now\nplease',
      ttsTimer: 0,
      soundName: '|cFF4BAAC8BigWigs: Clear|r;\n',
      colors: [0.5, 0.25, 1, 1] as [number, number, number, number],
      glowUnits: ['Mate', 'Bob-Area52', 'Ba d;Name'],
    };
    const keys =
      'DisplayType:Bar;dur:12;TTS:aura now please;TTSTimer:0;' +
      'sound:|cFF4BAAC8BigWigs: Clear|r;colors:0.5 0.25 1 1;' +
      'glowunit:Mate Bob-Area52 BadName;';
    expect(of({ c1: { ...cd, countdown: 3, note: 'Aura', ...look } })).toEqual([
      `time:40;ph:1;tag:Puzzlebox;spellid:98008;countdown:3;text:Aura;${keys}`,
    ]);
    expect(
      of({}, { n1: { t: 30, text: 'Stack', spellId: 642, ...look } }),
    ).toEqual([`time:30;ph:1;tag:everyone;spellid:642;text:Stack;${keys}`]);
    expect(
      of(
        {},
        {
          n1: {
            t: 30,
            text: 'Stack',
            displayType: 'icontext',
            ttsDisabled: true,
            ttsText: 'unused',
            countdown: 0,
            itemId: 5512,
          },
        },
      ),
    ).toEqual([
      'time:30;ph:1;tag:everyone;text:Stack;DisplayType:Text;TTS:false;',
    ]);
  });

  it('an item exports its use spell', () => {
    expect(of({ c1: { ...cd, spellId: 6262, itemId: 5512 } })).toEqual([
      'time:40;ph:1;tag:Puzzlebox;spellid:6262;',
    ]);
    expect(of({ c1: { ...cd, showSpellId: 642 } })).toEqual([
      'time:40;ph:1;tag:Puzzlebox;spellid:642;',
    ]);
  });

  it('a plain line is unchanged', () => {
    expect(
      of(
        { c1: { ...cd, countdown: 0, note: 'Soak' } },
        { n1: { t: 30, text: 'Stack', countdown: 5 } },
      ),
    ).toEqual([
      'time:30;ph:1;tag:everyone;countdown:5;text:Stack;',
      'time:40;ph:1;tag:Puzzlebox;spellid:98008;text:Soak;',
    ]);
  });
});
