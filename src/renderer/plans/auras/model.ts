// [RoomFortyRecorder] Guild aura sounds: the `auras` shared document (one per
// boss, or `always`), its ops and the debuff list behind "Add". The server's
// rules are in docs/AuraRules.md. What a rule shows is in pictures.ts.
import type { CollabOp, NoteWho } from '../model';
import { planText } from '../planItems';
import { BUILTIN_SOUNDS } from '../sounds';
import { TOOLKIT_SOUNDS } from '../toolkitSounds';
import { ALERT_FILES, VOICE_CLIPS } from './toolkitClips';

export const AURA_TYPE = 'auras';
export const ALWAYS = 'always';
export const DIFFS = [14, 15, 16, 17] as const;
export const DIFF_LABEL: Record<number, string> = {
  14: 'Normal',
  15: 'Heroic',
  16: 'Mythic',
  17: 'LFR',
};
export const LIMITS = { rules: 60, name: 80, sound: 100, who: 10 };

export const PICTURE_LIMITS = { text: 24, maxDur: [1, 600], perBoss: 30 };

/** What a picture goes by: at least one of these. */
export type Look = {
  /** Seconds, 1 to 600: debuffs that last at most this long. */
  maxDur?: number;
  dispel?: string;
  /** Only ever stored as true: only what the game calls a boss debuff. */
  boss?: boolean;
};

/** The values a newer server may add are kept and shown as they are. */
export type AuraRule = {
  spellId: number;
  name: string;
  on: string;
  unit: string;
  /** Absent: only a picture. */
  sound?: string;
  /** A picture; `text` is what a big text says instead of the debuff's name. */
  show?: { as: string; text?: string };
  look?: Look;
  who?: NoteWho[];
  diffs?: number[];
  every?: number;
  off?: boolean;
};

/**
 * Rules with a sound are in `rules`, the ones with only a picture in
 * `pictures`: a Toolkit from before pictures reads `rules` and needs a sound.
 */
export type AuraData = {
  rules: Record<string, AuraRule>;
  pictures?: Record<string, AuraRule>;
};
export type Section = keyof AuraData;
export const EMPTY_AURAS: AuraData = { rules: {} };

export const allRules = (data: AuraData): AuraData['rules'] => ({
  ...data.pictures,
  ...data.rules,
});

export const sectionOf = (rule: AuraRule): Section =>
  rule.sound === undefined ? 'pictures' : 'rules';

export const UNIT_LABEL: Record<string, string> = {
  me: 'On me',
  cotank: 'On my co-tank',
  raid: 'On anyone in the raid',
  boss: 'On the boss',
};

export const ON_LABEL: Record<string, string> = {
  gain: 'When it lands',
  stack: 'When it gains a stack',
  fade: 'When it ends',
};

/** The game's own sounds that work for an aura, as in the addon's Rules.lua. */
const GAME_SOUNDS = ['Raid Warning', 'Ready Check'];

const plain = (name: string) =>
  name.replace(/\|c[0-9a-f]{8}|\|r/gi, '').toLowerCase();

/** The game takes this many sounds in all (the addon's Sounds.MAX). */
export const SOUND_PLACES = 200;
/**
 * How many of them one rule takes on a difficulty: one for each unit it
 * watches. A Mythic raid is 20, the others up to 30.
 */
const placesOf = (unit: string, difficulty: number) => {
  if (unit === 'raid') return difficulty === 16 ? 20 : 30;
  return unit === 'boss' ? 5 : 1;
};

export const isOnFor = (rule: AuraRule, difficulty: number) =>
  !rule.off && (!rule.diffs || rule.diffs.includes(difficulty));

/**
 * The most places the rules need together, on any one difficulty. Rules for
 * the same moment, unit, spell and sound are registered once.
 */
export const placesNeeded = (rules: AuraRule[]) =>
  Math.max(
    ...DIFFS.map((d) => {
      const places = new Map<string, number>();
      rules
        .filter((r) => r.sound !== undefined && isOnFor(r, d))
        .forEach((r) =>
          places.set(
            [r.on, r.unit, r.spellId, plain(String(r.sound))].join('|'),
            placesOf(r.unit, d),
          ),
        );
      return [...places.values()].reduce((sum, n) => sum + n, 0);
    }),
  );

/** What may not work as people think (docs/AuraRules.md). */
export const ruleWarnings = (rule: AuraRule): string[] => {
  const out: string[] = [];
  if (rule.sound === undefined)
    return rule.unit === 'cotank' ? ['Only tanks have a co-tank.'] : out;
  // The game's aura sounds take a file. Only two of its own have a known one
  // (docs/AddonSync.md); another name plays the raider's warning sound.
  if (!soundFile(rule.sound) && BUILTIN_SOUNDS.includes(rule.sound)) {
    if (!GAME_SOUNDS.includes(rule.sound))
      out.push(
        "The game can't use this sound here: raiders hear their warning sound.",
      );
  } else if (!soundFile(rule.sound))
    out.push(
      "Not a Toolkit sound: raiders who don't have it hear their warning sound.",
    );
  if (rule.on === 'stack') out.push('Plays on every stack added.');
  if (rule.unit === 'raid')
    out.push(
      `Anyone in the raid: this can play often. It takes one of the game's ${SOUND_PLACES} sound places for each raider (${
        rule.diffs?.every((d) => d === 16)
          ? '20 in Mythic'
          : '30 in a full raid'
      }).`,
    );
  if (rule.unit === 'cotank') out.push('Only tanks have a co-tank to hear it.');
  return out;
};

// ---- Sounds ---------------------------------------------------------------------

const VOICE = ' -Toolkit voice';

export const VOICE_SOUNDS: readonly string[] = VOICE_CLIPS.map(
  (c) => `${c[0]}${VOICE}`,
);

/** A sound of the guild's own pick that needs no voice clip. */
export const DEFAULT_SOUND = 'Target -Toolkit';

const FILES = new Map<string, string>([
  ...TOOLKIT_SOUNDS.map((n, i) => [plain(n), ALERT_FILES[i]] as const),
  ...VOICE_CLIPS.map((c) => [plain(`${c[0]}${VOICE}`), c[1]] as const),
]);

/** The sound pack file behind a name; null for a game or SharedMedia sound. */
export const soundFile = (name: string) => FILES.get(plain(name)) ?? null;

/** The picker's groups. `inUse`: the sounds the rules have now. */
export const soundGroups = (inUse: readonly string[]) => {
  const alerts = [...GAME_SOUNDS, ...TOOLKIT_SOUNDS];
  const known = new Set([...alerts, ...VOICE_SOUNDS]);
  const own = [...new Set(inUse)].filter((n) => !known.has(n));
  return [
    { label: 'Alerts', names: alerts },
    { label: 'Voice', names: VOICE_SOUNDS },
    { label: 'Other in use', names: own.sort((a, b) => a.localeCompare(b)) },
  ];
};

/** A name without the pack's ending, for under its group's heading. */
export const shortSound = (name: string) =>
  name.replace(/ -Toolkit( voice)?$/, '');

/** The voice clip that says the debuff's name, else the default sound. */
export const soundFor = (debuffName: string) => {
  const key = debuffName.toLowerCase().replace(/[^a-z0-9]/g, '');
  const clip = key && VOICE_CLIPS.find((c) => c.slice(2).includes(key));
  return clip ? `${clip[0]}${VOICE}` : DEFAULT_SOUND;
};

// ---- Ops ------------------------------------------------------------------------

export const newRuleId = () =>
  `u${Array.from({ length: 10 }, () => Math.floor(Math.random() * 36).toString(36)).join('')}`;

export const ruleName = (name: string, spellId: number) =>
  planText(name).slice(0, LIMITS.name).trim() || `Spell ${spellId}`;

/** A new rule: on me, when it lands, everyone, every difficulty. */
export const newRule = (spellId: number, name: string): AuraRule => ({
  spellId,
  name: ruleName(name, spellId),
  on: 'gain',
  unit: 'me',
  sound: soundFor(name),
});

export const addRule = (id: string, rule: AuraRule): CollabOp[] => [
  { op: 'set', path: ['rules', id], value: rule },
];

export const removeRule = (
  id: string,
  section: Section = 'rules',
): CollabOp[] => [{ op: 'del', path: [section, id] }];

/** One field; `undefined` takes an optional one away. */
export const setRuleField = <F extends keyof AuraRule>(
  id: string,
  field: F,
  value: AuraRule[F] | undefined,
  section: Section = 'rules',
): CollabOp[] => [
  value === undefined
    ? { op: 'del', path: [section, id, field] }
    : { op: 'set', path: [section, id, field], value },
];

/**
 * The "when" a new rule for this spell would get: the first of these without a
 * rule on me for everyone on every difficulty already. null: all three exist.
 */
export const nextOn = (rules: AuraData['rules'], spellId: number) =>
  ['gain', 'fade', 'stack'].find(
    (on) =>
      !Object.values(rules).some(
        (r) =>
          r.spellId === spellId &&
          r.on === on &&
          r.unit === 'me' &&
          r.sound !== undefined &&
          !r.who &&
          !r.diffs,
      ),
  ) ?? null;

/** By debuff name, so a change never moves a rule around. */
export const sortedRules = (rules: AuraData['rules']): [string, AuraRule][] =>
  Object.entries(rules).sort(
    ([a, x], [b, y]) =>
      String(x.name).localeCompare(String(y.name)) || a.localeCompare(b),
  );

// ---- Debuffs seen in our pulls ----------------------------------------------------

/** One debuff of `GET plans/debuffs` (docs/PullDesk.md). */
export type Debuff = {
  id: number;
  name: string;
  pulls: number;
  people: number;
  seconds: number;
  typical: number;
  stacks: number;
  /** Put on someone who still had it, so `seconds` can be several in a row. */
  refreshed?: boolean;
  /** Tanks who got it, summed over the pulls. */
  tanks?: number;
};

/** Several difficulties' lists as one, the spells seen in most pulls first. */
export const mergeDebuffs = (lists: (readonly Debuff[])[]): Debuff[] => {
  const spells = new Map<number, Debuff & { timed: number }>();
  for (const d of lists.flat()) {
    const timed = d.typical > 0 ? d.pulls : 0;
    const have = spells.get(d.id);
    if (!have) {
      spells.set(d.id, { ...d, timed });
      continue;
    }
    const total = have.timed + timed;
    if (total)
      have.typical =
        Math.round(
          ((have.typical * have.timed + d.typical * timed) / total) * 10,
        ) / 10;
    have.timed = total;
    have.pulls += d.pulls;
    have.people = Math.max(have.people, d.people);
    have.seconds = Math.max(have.seconds, d.seconds);
    have.stacks = Math.max(have.stacks, d.stacks);
  }
  return [...spells.values()]
    .map(
      (d): Debuff => ({
        id: d.id,
        name: d.name,
        pulls: d.pulls,
        people: d.people,
        seconds: d.seconds,
        typical: d.typical,
        stacks: d.stacks,
      }),
    )
    .sort((a, b) => b.pulls - a.pulls || b.people - a.people || a.id - b.id);
};

export const debuffFacts = (d: Debuff) => {
  const some = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const seconds = d.typical || d.seconds;
  return [
    some(d.pulls, 'pull'),
    `${d.people} ${d.people === 1 ? 'person' : 'people'}`,
    seconds ? `${seconds} s` : '',
    d.stacks > 1 ? `${d.stacks} stacks` : '',
  ]
    .filter(Boolean)
    .join(' · ');
};
