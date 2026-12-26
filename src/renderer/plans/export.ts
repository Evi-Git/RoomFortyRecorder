// [RoomFortyRecorder] Cooldown plans -> Northern Sky Raid Tools notes (wave 2b).
// Pure (tested in PlansExport.test.ts). The header and the spell lines are the
// form toplogs/nsrt.ts writes and the Dashboard reads back (`parseNote` in
// guild-cloud-server/pulldesk-analyze.mjs):
//
//   EncounterID:3513;Difficulty:Mythic;Name:Kith'ix;
//   time:13;ph:1;tag:Jawnathanx;spellid:51271;countdown:3;text:Stack on me;
//   time:30;ph:1;tag:healer;text:Stack in the middle;
//
// What NSRT's reader (Reminders.lua, NSI:ProcessReminder) takes per line: a
// line needs `time`, `tag` and `text` and/or `spellid`; `ph` is the phase
// (default 1), `countdown` whole seconds, `dur` seconds on screen. `tag` is a
// space separated list matched against the player: `everyone`, the character
// name, the role (`tank`, `healer`, `damager`: "dps" does not match), the spec
// id, the class id (a number, 1 Warrior ... 13 Evoker), `group1`..`group8`,
// `melee` / `ranged`. A cooldown with a reminder text keeps its spell and
// shows the text in place of the spell's name.
import {
  ownRow,
  type NoteWho,
  type PlanCd,
  type PlanData,
  type PlanNote,
  type PlanRow,
  type Timeline,
} from './model';
import {
  onTimeline,
  phaseAt,
  rangeOfRow,
  roleOfRow,
  specIdOf,
  timerOf,
} from './layout';
import { classOfSpec } from './spells';
import { classLabel, specLabel } from './timeline/geometry';

export type NoteSource = {
  plan: PlanData;
  /** Only its phases are read. Null: no phases known (every time from the pull). */
  timeline: Pick<Timeline, 'phases'> | null;
  encounterId: number;
  difficultyId: number;
  bossName: string;
};

/** A built note: the text and how many reminder lines are in it. */
export type NsrtNote = {
  text: string;
  /** Lines under the header (spell reminders and text reminders). */
  reminders: number;
};

// ---- Pieces ----------------------------------------------------------------------

const DIFFICULTY: Record<number, string> = {
  14: 'Normal',
  15: 'Heroic',
  16: 'Mythic',
  17: 'LFR',
  233: 'Mythic',
};

/** 'Mythic' for a difficulty id (the note header's word). */
export const difficultyLabel = (id: number) => DIFFICULTY[id] ?? 'Mythic';

/** WoW's class ids (NSRT matches the class tag by this number). */
export const CLASS_ID: Record<string, number> = {
  WARRIOR: 1,
  PALADIN: 2,
  HUNTER: 3,
  ROGUE: 4,
  PRIEST: 5,
  DEATHKNIGHT: 6,
  SHAMAN: 7,
  MAGE: 8,
  WARLOCK: 9,
  MONK: 10,
  DRUID: 11,
  DEMONHUNTER: 12,
  EVOKER: 13,
};

/** NSRT splits on ";" and ":"; keep free text safe ("|" starts WoW escape codes). */
const cleanText = (s: string) =>
  s
    .replace(/[;:|\n\r]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** A character name for `tag:`: no separators and no spaces (tags split on spaces). */
const cleanName = (s: string) => s.replace(/[;:|\s]/g, '');

const seconds = (n: number) => Math.max(0, Math.round(n));

/** NSRT's words for the styles; it has no "text with icon", so that is Text. */
const NSRT_DISPLAY = {
  icontext: 'Text',
  text: 'Text',
  icon: 'Icon',
  bar: 'Bar',
  circle: 'Circle',
} as const;

/** The keys NSRT has for how a line looks and sounds; none for a plain line. */
const lookKeys = (item: PlanCd | PlanNote): string => {
  const out: string[] = [];
  if (item.displayType)
    out.push(`DisplayType:${NSRT_DISPLAY[item.displayType]}`);
  if (item.duration) out.push(`dur:${item.duration}`);
  const words = item.ttsText && cleanText(item.ttsText);
  if (item.ttsDisabled) out.push('TTS:false');
  else if (words) out.push(`TTS:${words}`);
  if (item.ttsTimer !== undefined) out.push(`TTSTimer:${item.ttsTimer}`);
  // Sound names keep "|" (color codes) and ":" ("BigWigs: Alarm").
  const sound = item.soundName?.replace(/[;\n\r]/g, ' ').trim();
  if (sound) out.push(`sound:${sound}`);
  if (item.colors) out.push(`colors:${item.colors.join(' ')}`);
  const glow = item.glowUnits?.map(cleanName).filter(Boolean);
  if (glow?.length) out.push(`glowunit:${glow.join(' ')}`);
  return out.map((key) => `${key};`).join('');
};

/** The raider's class token: the row's own, else from the spec id. */
export const classOfRow = (row: Pick<PlanRow, 'class' | 'spec'>) =>
  row.class || classOfSpec(specIdOf(row));

/** The `tag:` for a general assignment's audience, or null when nobody is meant. */
export const whoTag = (
  who: NoteWho | undefined,
  rows: PlanData['rows'],
): string | null => {
  if (!who || who === 'all') return 'everyone';
  if (who === 'tank' || who === 'healer') return who;
  if (who === 'dps') return 'damager';
  if (who === 'melee' || who === 'ranged') return who;
  if (/^g[1-8]$/.test(who)) return `group${who.slice(1)}`;
  if (who.startsWith('class:')) {
    const id = CLASS_ID[who.slice(6)];
    return id ? String(id) : null;
  }
  if (who.startsWith('spec:')) return who.slice(5);
  if (who.startsWith('row:')) {
    const row = Object.hasOwn(rows, who.slice(4)) ? rows[who.slice(4)] : null;
    return row && !row.inactive ? cleanName(row.name) || null : null;
  }
  return null;
};

/** "Everyone", "Healers", "Class Priest", "Puzzlebox"... for lists and badges. */
export const whoLabel = (
  who: NoteWho | undefined,
  rows: PlanData['rows'],
): string => {
  if (!who || who === 'all') return 'Everyone';
  if (who === 'tank') return 'Tanks';
  if (who === 'healer') return 'Healers';
  if (who === 'dps') return 'DPS';
  if (who === 'melee') return 'Melee';
  if (who === 'ranged') return 'Ranged';
  if (/^g[1-8]$/.test(who)) return `Group ${who.slice(1)}`;
  if (who.startsWith('class:')) {
    const token = who.slice(6).toUpperCase();
    return token ? classLabel(token) : 'A class';
  }
  if (who.startsWith('spec:')) {
    return specLabel(Number(who.slice(5))) || 'One spec';
  }
  if (who.startsWith('row:')) {
    const id = who.slice(4);
    return Object.hasOwn(rows, id) ? rows[id].name : 'A raider';
  }
  return 'Everyone';
};

/**
 * Does a general assignment apply to this raider's rows? Groups can't be known
 * (the plan doesn't say who is in which), so a group note counts for everyone.
 */
export const noteAppliesTo = (
  who: NoteWho | undefined,
  mine: { id: string; row: PlanRow }[],
): boolean => {
  if (!who || who === 'all') return true;
  if (/^g[1-8]$/.test(who)) return true;
  return mine.some(({ id, row }) => {
    if (who === 'tank' || who === 'healer' || who === 'dps')
      return roleOfRow(row) === who;
    if (who === 'melee' || who === 'ranged') return rangeOfRow(row) === who;
    if (who.startsWith('class:')) return classOfRow(row) === who.slice(6);
    if (who.startsWith('spec:')) return specIdOf(row) === Number(who.slice(5));
    if (who.startsWith('row:')) return id === who.slice(4);
    return false;
  });
};

/** The rows (id and row) that are one of these characters (`characterKey`s). */
export const myRows = (
  plan: Pick<PlanData, 'rows'>,
  myKeys: ReadonlySet<string> | readonly string[],
) =>
  Object.entries(plan.rows)
    .filter(([, row]) => ownRow(row, myKeys))
    .map(([id, row]) => ({ id, row }))
    .sort(
      (a, b) =>
        a.row.order - b.row.order ||
        a.row.name.localeCompare(b.row.name) ||
        a.id.localeCompare(b.id),
    );

// ---- Timing ----------------------------------------------------------------------

type Timing = { ph: number; time: number };

/** `intermission`: only from a server that sends it; else the label decides. */
type Phase = Timeline['phases'][number] & { intermission?: boolean };

/**
 * NSRT's number for our phase `n`, which counts every phase: NSRT counts 1, 2,
 * 2.5 (an intermission), 3. The addon numbers the same way, so keep them alike
 * (`NumberPhases` in EncounterBus.lua, `convertPhase` in PlanMerge.lua).
 */
export const nsrtPhase = (n: number, phases: readonly Phase[]): number => {
  let stage = 0;
  let lastN = 0;
  for (const [i, p] of [...phases].sort((a, b) => a.t - b.t).entries()) {
    const next = Math.floor(stage) + 1;
    const half =
      i > 0 && (p.intermission ?? /intermission/i.test(p.label ?? ''));
    stage = half ? (stage + next) / 2 : next;
    lastN = p.n;
    if (p.n === n) return stage;
  }
  // A phase this pull never reached: one more for each phase after its last.
  return n > lastN ? Math.floor(stage) + n - lastN : n;
};

/**
 * `time:` and `ph:` for a cooldown or note. Timer 'pull' (the default
 * without phases): seconds from the pull, phase 1. Timer 'phase': the stored
 * phase and seconds into it (they don't change when the plan's reference kill
 * does; layout.ts `placedAt`), else worked out from `t` and the timeline.
 * `ph` is written as NSRT numbers phases.
 */
export const timingOf = (
  item: Pick<PlanCd | PlanNote, 't' | 'ph' | 'pt' | 'timer'>,
  timeline: Pick<Timeline, 'phases'> | null,
): Timing => {
  if (timerOf(item, timeline) === 'pull') {
    return { ph: 1, time: seconds(item.t) };
  }
  const phases = timeline?.phases ?? [];
  if (typeof item.ph === 'number' && typeof item.pt === 'number') {
    return { ph: nsrtPhase(item.ph, phases), time: seconds(item.pt) };
  }
  const at = phaseAt(phases, item.t);
  return { ph: nsrtPhase(at.ph, phases), time: seconds(at.pt) };
};

// ---- Building --------------------------------------------------------------------

type Options = {
  /** Only the cooldowns of these rows (default: every active row). */
  rowIds?: ReadonlySet<string>;
  /** Which general assignments to write (default: all of them). */
  noteFilter?: (note: PlanNote) => boolean;
};

type Line = { t: number; order: string; text: string };

const header = (src: NoteSource) =>
  `EncounterID:${src.encounterId};Difficulty:${
    DIFFICULTY[src.difficultyId] ?? 'Mythic'
  };Name:${cleanText(src.bossName)};`;

const build = (src: NoteSource, options: Options = {}): NsrtNote => {
  const { timeline } = src;
  // Sorted as laid on this timeline (phase-timed casts move with their phase).
  const plan = onTimeline(src.plan, timeline);
  const lines: Line[] = [];

  Object.entries(plan.cds).forEach(([id, cd]) => {
    const row = Object.hasOwn(plan.rows, cd.row) ? plan.rows[cd.row] : null;
    if (!row || row.inactive) return;
    if (options.rowIds && !options.rowIds.has(cd.row)) return;
    const name = cleanName(row.name);
    if (!name) return;
    const { ph, time } = timingOf(cd, timeline);
    const countdown =
      cd.countdown && cd.countdown >= 1
        ? `countdown:${Math.min(10, Math.round(cd.countdown))};`
        : '';
    const text = cd.note && cleanText(cd.note);
    lines.push({
      t: cd.t,
      order: `1${name.toLowerCase()}|${String(cd.spellId).padStart(8, '0')}|${id}`,
      text: `time:${time};ph:${ph};tag:${name};spellid:${
        cd.showSpellId ?? cd.spellId
      };${countdown}${text ? `text:${text};` : ''}${lookKeys(cd)}`,
    });
  });

  Object.entries(plan.notes).forEach(([id, note]) => {
    if (options.noteFilter && !options.noteFilter(note)) return;
    const text = cleanText(note.text);
    if (!text) return;
    const tag = whoTag(note.who, plan.rows);
    if (!tag) return;
    const { ph, time } = timingOf(note, timeline);
    const countdown =
      note.countdown && note.countdown >= 1
        ? `countdown:${Math.min(10, Math.round(note.countdown))};`
        : '';
    lines.push({
      t: note.t,
      order: `0|${id}`,
      text: `time:${time};ph:${ph};tag:${tag};${
        note.spellId ? `spellid:${note.spellId};` : ''
      }${countdown}text:${text};${lookKeys(note)}`,
    });
  });

  lines.sort(
    (a, b) => a.t - b.t || (a.order < b.order ? -1 : a.order > b.order ? 1 : 0),
  );
  return {
    text: [header(src), ...lines.map((l) => l.text)].join('\n'),
    reminders: lines.length,
  };
};

/** The whole boss note: every cooldown on an active row, and every general assignment. */
export const bossNote = (src: NoteSource): NsrtNote => build(src);

/**
 * One person's note: the cooldowns on their characters' rows (`myKeys` are
 * `characterKey`s) and the general assignments that apply to them. `rowIds`
 * picks other rows instead (an officer previewing a raider's sheet).
 */
export const myNote = (
  src: NoteSource & {
    myKeys: ReadonlySet<string> | readonly string[];
    rowIds?: readonly string[];
  },
): NsrtNote => {
  const mine = src.rowIds
    ? src.rowIds
        .filter((id) => Object.hasOwn(src.plan.rows, id))
        .map((id) => ({ id, row: src.plan.rows[id] }))
    : myRows(src.plan, src.myKeys);
  return build(src, {
    rowIds: new Set(mine.map((m) => m.id)),
    noteFilter: (note) => noteAppliesTo(note.who, mine),
  });
};

/** Several bosses' notes in one, a blank line between (NSRT splits them at each EncounterID). */
export const allNotes = (notes: readonly NsrtNote[]): NsrtNote => {
  const used = notes.filter((n) => n.reminders > 0);
  return {
    text: used.map((n) => n.text).join('\n\n'),
    reminders: used.reduce((sum, n) => sum + n.reminders, 0),
  };
};

/** "1 reminder" / "14 reminders". */
export const reminderCount = (n: number) =>
  `${n} reminder${n === 1 ? '' : 's'}`;
