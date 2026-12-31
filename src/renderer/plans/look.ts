// [RoomFortyRecorder] Cooldown plans: how a line looks and sounds in game, for
// everyone (style, color, voice, sound, glow...). Field names are the addon's
// own (PlanMerge.lua CONTENT_FIELDS), so a raider's personal override replaces
// them one by one. Pure; no React. Limits and the field lists are pinned in
// tools/addon/plan-look-contract.json, which the server and addon tests read too.
import type { CollabOp, PlanCd, PlanData, PlanNote, PlanRow } from './model';

export const DISPLAY_TYPES = [
  'icontext',
  'text',
  'icon',
  'bar',
  'circle',
] as const;
export type DisplayType = (typeof DISPLAY_TYPES)[number];

/** Same numbers as the server's (plans.mjs `LOOK`) and the in-game editor's. */
export const LOOK_LIMITS = {
  duration: [1, 60],
  ttsTimer: [0, 30],
  countdown: [0, 10],
  ttsText: 200,
  soundName: 100,
  glowUnits: 10,
  glowName: 64,
} as const;

/** What an officer can set on a plan's cooldown or note. Missing = the raider's own default. */
export type PlanLook = {
  displayType?: DisplayType;
  /** r, g, b, a, each 0 to 1 (a is always 1). */
  colors?: [number, number, number, number];
  /** Seconds it is on screen before its time. */
  duration?: number;
  /** Only ever stored as true: voice off. */
  ttsDisabled?: boolean;
  /** Spoken instead of the shown text. */
  ttsText?: string;
  /** Seconds before its time that the voice or sound plays. */
  ttsTimer?: number;
  /** A sound's SharedMedia or built-in name. */
  soundName?: string;
  /** Raiders whose raid frames glow: `Name` or `Name-Realm`. */
  glowUnits?: string[];
};

export const LOOK_KEYS = [
  'displayType',
  'colors',
  'duration',
  'ttsDisabled',
  'ttsText',
  'ttsTimer',
  'soundName',
  'glowUnits',
] as const satisfies readonly (keyof PlanLook)[];

/** What the settings panel edits, whatever the line keeps it under (`storedKey`). */
export type LineField = keyof PlanLook | 'text' | 'countdown' | 'shownSpell';

type FieldValue = {
  [K in keyof PlanLook]-?: NonNullable<PlanLook[K]>;
} & { text: string; countdown: number; shownSpell: number };

export type LineIds = readonly string[];
type Lines = Pick<PlanData, 'cds' | 'notes'>;

/** Cooldown ids start with c, note ids with n (`newId`). */
export const isNoteId = (id: string) => id.startsWith('n');

export const lineOf = (plan: Lines, id: string): PlanCd | PlanNote | null => {
  const section = isNoteId(id) ? plan.notes : plan.cds;
  return Object.hasOwn(section, id) ? section[id] : null;
};

const storedKey = (id: string, field: LineField): string => {
  const note = isNoteId(id);
  if (field === 'text') return note ? 'text' : 'note';
  if (field === 'shownSpell') return note ? 'spellId' : 'showSpellId';
  return field;
};

export const lineValue = <F extends LineField>(
  plan: Lines,
  id: string,
  field: F,
): FieldValue[F] | undefined => {
  const line = lineOf(plan, id) as Record<string, unknown> | null;
  return line?.[storedKey(id, field)] as FieldValue[F] | undefined;
};

const same = (a: unknown, b: unknown) =>
  a === b || JSON.stringify(a) === JSON.stringify(b);

/** What several lines have in common: one value (or none), or `mixed`. */
export type Shared<T> = { mixed: boolean; value: T | undefined };

export const sharedValue = <F extends LineField>(
  plan: Lines,
  ids: LineIds,
  field: F,
): Shared<FieldValue[F]> => {
  const values = ids
    .filter((id) => lineOf(plan, id))
    .map((id) => lineValue(plan, id, field));
  return values.every((v) => same(v, values[0]))
    ? { mixed: false, value: values[0] }
    : { mixed: true, value: undefined };
};

/**
 * Set (or, with null, clear) one field on every line: send the result in one
 * `doc.send`, which is one undo step. Lines that already have it are left
 * alone. A note's text can't be cleared. On a note a spell replaces its item.
 */
export const setLineField = <F extends LineField>(
  plan: Lines,
  ids: LineIds,
  field: F,
  value: FieldValue[F] | null,
): CollabOp[] =>
  ids.flatMap((id): CollabOp[] => {
    const line = lineOf(plan, id) as Record<string, unknown> | null;
    if (!line) return [];
    const section = isNoteId(id) ? 'notes' : 'cds';
    const key = storedKey(id, field);
    const drop: CollabOp[] =
      section === 'notes' && field === 'shownSpell' && 'itemId' in line
        ? [{ op: 'del', path: [section, id, 'itemId'] }]
        : [];
    if (value === null) {
      if (key === 'text' || !(key in line)) return drop;
      return [...drop, { op: 'del', path: [section, id, key] }];
    }
    if (same(line[key], value)) return drop;
    return [...drop, { op: 'set', path: [section, id, key], value }];
  });

const RESET_CD = [...LOOK_KEYS, 'note', 'countdown', 'showSpellId'] as const;
const RESET_NOTE = [...LOOK_KEYS, 'countdown', 'spellId', 'itemId'] as const;

/** Reset all: back to a plain line. Time, timer, raider, spell or item, and a note's text and audience stay. */
export const resetLines = (plan: Lines, ids: LineIds): CollabOp[] =>
  ids.flatMap((id) => {
    const line = lineOf(plan, id);
    if (!line) return [];
    const section = isNoteId(id) ? 'notes' : 'cds';
    return (isNoteId(id) ? RESET_NOTE : RESET_CD)
      .filter((key) => key in line)
      .map((key): CollabOp => ({ op: 'del', path: [section, id, key] }));
  });

/** What a copied cooldown keeps besides its raider, spell and time. */
export type CdSettings = Partial<
  Pick<PlanCd, 'note' | 'timer' | 'countdown' | 'itemId' | 'showSpellId'>
> &
  PlanLook;

const CD_SETTINGS = [
  'note',
  'timer',
  'countdown',
  'itemId',
  'showSpellId',
  ...LOOK_KEYS,
] as const;

export const cdSettingsOf = (cd: PlanCd): CdSettings =>
  Object.fromEntries(
    CD_SETTINGS.filter((key) => cd[key] !== undefined).map((key) => [
      key,
      cd[key],
    ]),
  );

/** A raider as `glowUnits` names them: the realm without spaces, apostrophes and hyphens (RF.AddonKey drops them too). */
export const glowName = (who: Pick<PlanRow, 'name' | 'realm'>): string => {
  // A hand-added name can hold what the server refuses, or be too long for it.
  const name = who.name.replace(/[\s;:,|]/g, '');
  const realm = who.realm.replace(/[\s'’`;:,|-]/g, '');
  const chars = Array.from(realm ? `${name}-${realm}` : name);
  while (new TextEncoder().encode(chars.join('')).length > LOOK_LIMITS.glowName)
    chars.pop();
  return chars.join('');
};
