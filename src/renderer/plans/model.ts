// Cooldown plans: the data shape and the pure helpers the planner builds on.
// No React here. It mirrors guild-cloud-server/plans.mjs (ids, weeks, who may
// change what); keep the two in step. The rules are in docs/CooldownPlans.md.
//
// Validation messages are not repeated in the app: when the server refuses a
// batch, its message is shown as it is.

import type { PlanLook } from './look';

// ---- Data ---------------------------------------------------------------------

export type PlanRow = {
  /** 1 to 24 characters. */
  name: string;
  /** 0 to 40 characters. */
  realm: string;
  /** WoW class token such as "PALADIN"; "" when unknown. */
  class: string;
  spec: string;
  order: number;
  inactive: boolean;
};

export type PlanAnchor = { spellId: number; n: number };

/**
 * How the in-game reminder is timed (wave 2b): from the start of its phase
 * (NSRT `ph`/`time`, follows the boss mod; the default when the plan's
 * timeline has phases) or from the pull (always phase 1).
 */
export type TimerMode = 'pull' | 'phase';

/** Who a general assignment (a plan note) is for. */
export type NoteWho =
  | 'all'
  | 'tank'
  | 'healer'
  | 'dps'
  | 'melee'
  | 'ranged'
  | `g${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8}`
  | `class:${string}`
  | `spec:${number}`
  | `row:${string}`;

/** What a boss ability is, for its colour and filters (officers set it per plan). */
export type AbilityKind =
  | 'raid'
  | 'tank'
  | 'soak'
  | 'debuff'
  | 'move'
  | 'other';

export type PlanAbility = { kind: AbilityKind; hidden?: boolean };

export type PlanCd = {
  row: string;
  spellId: number;
  /** Seconds from the pull's start on the reference timeline, 0 to 1800. */
  t: number;
  /** Phase number (1 to 9) and seconds from that phase's start, for NSRT. */
  ph?: number;
  pt?: number;
  note?: string;
  /** The boss cast this cooldown covers (spell id, and which cast of it). */
  anchor?: PlanAnchor;
  /** Wave 2b. Left out: 'phase' when the plan's timeline has phases. */
  timer?: TimerMode;
  /**
   * Seconds of countdown before the cast in game (NSRT `countdown`), 0 to 10.
   * 0 = none. Left out: each raider's own setting.
   */
  countdown?: number;
  /** The item it is about (potion, healthstone, on-use gear); `spellId` is then its use spell. */
  itemId?: number;
  /** Show this spell's icon and name in game instead (WoWUtils' spell ID override). */
  showSpellId?: number;
} & PlanLook;

export type PlanNote = {
  t: number;
  text: string;
  ph?: number;
  pt?: number;
  /** Wave 2b. Left out: everyone. */
  who?: NoteWho;
  timer?: TimerMode;
  /** As on a cooldown. */
  countdown?: number;
  /** An icon for the note: a spell's or an item's (a spell wins). */
  spellId?: number;
  itemId?: number;
} & PlanLook;

export type PlanData = {
  v: 1;
  timeline: { pullId: string | null };
  rows: Record<string, PlanRow>;
  cds: Record<string, PlanCd>;
  notes: Record<string, PlanNote>;
  /** Wave 2b: boss abilities by spell id (decimal string). Missing = not set. */
  abilities?: Record<string, PlanAbility>;
};

/** The boss timeline a plan is laid out on (guild server, boss-timeline.mjs). */
export type Timeline = {
  v: 1;
  pullId: string;
  encounterId: number;
  difficultyId: number;
  /** Seconds, 0.1 s steps. */
  duration: number;
  phases: { n: number; t: number; label: string }[];
  casts: {
    t: number;
    spellId: number;
    kind: 'begin' | 'cast';
    npcId: number;
  }[];
  abilities: Record<string, { name: string; npcId: number; count: number }>;
  npcs: Record<string, { name: string }>;
};

/** One line of `GET /plans`. */
export type PlanListEntry = {
  id: string;
  encounterId: number;
  difficultyId: number;
  /** 'yyyy-mm-dd', the raid week's reset day. */
  week: string;
  version: number;
  updatedAt: number | null;
  updatedBy: { discordId: string; userName: string } | null;
  rows: number;
  cds: number;
};

export const EMPTY_PLAN: PlanData = {
  v: 1,
  timeline: { pullId: null },
  rows: {},
  cds: {},
  notes: {},
};

export const PLAN_LIMITS = {
  rows: 40,
  cds: 600,
  notes: 200,
  abilities: 200,
  maxTime: 1800,
  opsPerBatch: 200,
} as const;

// ---- Ids and weeks ------------------------------------------------------------

export const DIFFICULTY_IDS = [14, 15, 16, 17] as const;

const DAY = 86400000;
const HOUR = 3600000;
const pad = (n: number, width = 2) => String(n).padStart(width, '0');
const ymd = (date: Date) =>
  `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;

/** The raid week `ms` falls in: the date of the newest Tuesday 15:00 UTC at or before it. */
export const weekOf = (ms: number): string => {
  const shifted = new Date(ms - 15 * HOUR);
  const back = (shifted.getUTCDay() - 2 + 7) % 7;
  return ymd(
    new Date(
      Date.UTC(
        shifted.getUTCFullYear(),
        shifted.getUTCMonth(),
        shifted.getUTCDate(),
      ) -
        back * DAY,
    ),
  );
};

const PLAN_ID =
  /^([1-9][0-9]{0,7})-(14|15|16|17)-([0-9]{4})-([0-9]{2})-([0-9]{2})$/;

/** `{ encounterId, difficultyId, week }` for a plan doc id, or null when it is not one. */
export const parsePlanId = (
  id: unknown,
): { encounterId: number; difficultyId: number; week: string } | null => {
  const m = typeof id === 'string' ? PLAN_ID.exec(id) : null;
  if (!m) return null;
  const [year, month, day] = [Number(m[3]), Number(m[4]), Number(m[5])];
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  )
    return null;
  if (date.getUTCDay() !== 2) return null;
  return {
    encounterId: Number(m[1]),
    difficultyId: Number(m[2]),
    week: `${m[3]}-${m[4]}-${m[5]}`,
  };
};

/**
 * A boss's name from the planner's bosses list (`planBosses`): the row for
 * this difficulty, else any difficulty's (a Mythic plan for a boss pulled only
 * on Heroic, or a list still loading), else "Boss <id>". The server names a
 * boss it has no name for "Boss <id>" too, so a real name anywhere wins.
 */
export const bossNameOf = (
  list:
    | readonly {
        encounterId: number;
        difficultyId: number;
        encounterName?: string | null;
      }[]
    | null
    | undefined,
  encounterId: number,
  difficultyId?: number,
): string => {
  const generic = `Boss ${encounterId}`;
  const named = (b: { encounterId: number; encounterName?: string | null }) =>
    b.encounterId === encounterId &&
    !!b.encounterName &&
    b.encounterName !== generic;
  const rows = list ?? [];
  return (
    rows.find((b) => b.difficultyId === difficultyId && named(b))
      ?.encounterName ??
    rows.find(named)?.encounterName ??
    generic
  );
};

/** The doc id for a boss, difficulty and week ('yyyy-mm-dd'), or null when those do not make a plan id. */
export const planDocId = (
  encounterId: number,
  difficultyId: number,
  week: string,
): string | null => {
  const id = `${encounterId}-${difficultyId}-${week}`;
  return parsePlanId(id) ? id : null;
};

/** `lower(name)-lower(realm)`, the realm without spaces and apostrophes (members.mjs `characterKey`). */
export const characterKey = (name: string, realm?: string | null): string => {
  const n = String(name).toLowerCase();
  const r = String(realm ?? '')
    .toLowerCase()
    .replace(/[\s'’`]/g, '');
  return r ? `${n}-${r}` : n;
};

const BASE36 = '0123456789abcdefghijklmnopqrstuvwxyz';

/** A new row, cooldown or note id: the prefix and 10 random lower-case base 36 characters. */
export const newId = (prefix: 'r' | 'c' | 'n'): string => {
  let out = '';
  while (out.length < 10) {
    const bytes = new Uint8Array(16);
    globalThis.crypto.getRandomValues(bytes);
    for (const b of bytes) {
      if (b < 252 && out.length < 10) out += BASE36[b % 36]; // 252 = 7 * 36: no modulo bias
    }
  }
  return prefix + out;
};

// ---- Who may change what ------------------------------------------------------

/** Is this row one of my characters? `myCharacterKeys` are `characterKey`s. */
export const ownRow = (
  row: Pick<PlanRow, 'name' | 'realm'> | null | undefined,
  myCharacterKeys: ReadonlySet<string> | readonly string[],
): boolean => {
  if (!row) return false;
  // "Azjol-Nerub" and "AzjolNerub" are one realm; names have no hyphen, so
  // every hyphen after the first is the realm's (same rule as plans.mjs).
  const compact = (k: string) => k.replace(/(?<=-.*)-/g, '');
  const key = compact(characterKey(row.name, row.realm));
  return [...myCharacterKeys].some((mine) => compact(mine) === key);
};

export type PlanGrants = { planEditAll: boolean; planEditOwn: boolean };

/**
 * May this person change a cooldown? Same rule as the server: planEditAll
 * may; otherwise planEditOwn and every row the change touches must be theirs:
 * the cooldown's current row (`cd`, null for a new one) and the row it would
 * end up on (`targetRowId`).
 */
export const canEditCd = (
  grants: PlanGrants,
  myCharacterKeys: ReadonlySet<string> | readonly string[],
  rows: Record<string, PlanRow>,
  cd: Pick<PlanCd, 'row'> | null,
  targetRowId: string | null = null,
): boolean => {
  if (grants.planEditAll) return true;
  if (!grants.planEditOwn) return false;
  const mine = (rowId: string) =>
    ownRow(Object.hasOwn(rows, rowId) ? rows[rowId] : null, myCharacterKeys);
  if (cd && !mine(cd.row)) return false;
  if (targetRowId !== null && !mine(targetRowId)) return false;
  return true;
};

// ---- Ops ----------------------------------------------------------------------

/** One change in a batch, as collab (guild-cloud-server/collab.mjs) takes it. */
export type CollabOp =
  | { op: 'set'; path: string[]; value: unknown }
  | { op: 'del'; path: string[] }
  | { op: 'inc'; path: string[]; by: number };

/** Cut ops into batches of at most 200, keeping their order. */
export const splitOps = (
  ops: readonly CollabOp[],
  max: number = PLAN_LIMITS.opsPerBatch,
): CollabOp[][] => {
  const out: CollabOp[][] = [];
  for (let i = 0; i < ops.length; i += max) out.push(ops.slice(i, i + max));
  return out;
};

const clampTime = (t: number) =>
  Number.isFinite(t)
    ? Math.min(PLAN_LIMITS.maxTime, Math.max(0, Math.round(t * 10) / 10))
    : 0;

export const addRow = (rowId: string, row: PlanRow): CollabOp[] => [
  { op: 'set', path: ['rows', rowId], value: row },
];

/**
 * Remove a raider: their cooldowns first, then the row (the server does not
 * cascade). Can be more than 200 ops, so it comes back already in batches
 * (send them in order).
 */
export const removeRow = (
  plan: Pick<PlanData, 'cds'>,
  rowId: string,
): CollabOp[][] => {
  const ops: CollabOp[] = Object.keys(plan.cds)
    .filter((id) => plan.cds[id].row === rowId)
    .sort()
    .map((id): CollabOp => ({ op: 'del', path: ['cds', id] }));
  ops.push({ op: 'del', path: ['rows', rowId] });
  return splitOps(ops);
};

export const addCd = (cdId: string, cd: PlanCd): CollabOp[] => [
  { op: 'set', path: ['cds', cdId], value: cd },
];

/**
 * Move a cooldown in time (seconds, clamped to 0..1800 and rounded to 0.1 s).
 * `phase` sets or (null) clears the phase and the time from its start.
 */
export const moveCd = (
  cdId: string,
  t: number,
  phase?: { ph: number; pt: number } | null,
): CollabOp[] => {
  const ops: CollabOp[] = [
    { op: 'set', path: ['cds', cdId, 't'], value: clampTime(t) },
  ];
  if (phase === null) {
    ops.push(
      { op: 'del', path: ['cds', cdId, 'ph'] },
      { op: 'del', path: ['cds', cdId, 'pt'] },
    );
  } else if (phase) {
    ops.push(
      { op: 'set', path: ['cds', cdId, 'ph'], value: phase.ph },
      { op: 'set', path: ['cds', cdId, 'pt'], value: clampTime(phase.pt) },
    );
  }
  return ops;
};

/**
 * Switch a cooldown's or note's timer (null: the default), timer first so
 * Versions describes it as a timer change, then the fields that keep it in
 * place (layout.ts `timerPin`).
 */
export const switchTimer = (
  section: 'cds' | 'notes',
  id: string,
  timer: TimerMode | null,
  pin: { t?: number; ph?: number; pt?: number },
): CollabOp[] => {
  const ops: CollabOp[] = [
    timer === null
      ? { op: 'del', path: [section, id, 'timer'] }
      : { op: 'set', path: [section, id, 'timer'], value: timer },
  ];
  if (pin.t !== undefined)
    ops.push({ op: 'set', path: [section, id, 't'], value: clampTime(pin.t) });
  if (pin.ph !== undefined && pin.pt !== undefined)
    ops.push(
      { op: 'set', path: [section, id, 'ph'], value: pin.ph },
      { op: 'set', path: [section, id, 'pt'], value: clampTime(pin.pt) },
    );
  return ops;
};

export const setCdRow = (cdId: string, rowId: string): CollabOp[] => [
  { op: 'set', path: ['cds', cdId, 'row'], value: rowId },
];

export const removeCd = (cdId: string): CollabOp[] => [
  { op: 'del', path: ['cds', cdId] },
];

export const setTimelinePull = (pullId: string | null): CollabOp[] => [
  { op: 'set', path: ['timeline', 'pullId'], value: pullId },
];

// ---- Wave 2b ------------------------------------------------------------------

export const ABILITY_KINDS: readonly AbilityKind[] = [
  'raid',
  'tank',
  'soak',
  'debuff',
  'move',
  'other',
];

/** Same pattern as the server's (plans.mjs `WHO`). */
export const WHO_PATTERN =
  /^(all|tank|healer|dps|melee|ranged|g[1-8]|class:[A-Z]{4,12}|spec:[1-9][0-9]{1,3}|row:r[a-z0-9]{6,20})$/;

export const isNoteWho = (value: unknown): value is NoteWho =>
  typeof value === 'string' && WHO_PATTERN.test(value);

type CdSetting = 'note' | 'anchor' | 'timer' | 'countdown';

/** Set (or, with null, remove) one optional setting of a cooldown. */
export const setCdSetting = <K extends CdSetting>(
  cdId: string,
  key: K,
  value: PlanCd[K] | null,
): CollabOp[] =>
  value === null || value === undefined
    ? [{ op: 'del', path: ['cds', cdId, key] }]
    : [{ op: 'set', path: ['cds', cdId, key], value }];

export const addNote = (noteId: string, note: PlanNote): CollabOp[] => [
  { op: 'set', path: ['notes', noteId], value: note },
];

type NoteSetting = 'who' | 'timer' | 'countdown' | 'ph' | 'pt';

/** Change a note's text, time or one optional setting (null removes it). */
export const setNoteField = <K extends 'text' | 't' | NoteSetting>(
  noteId: string,
  key: K,
  value: PlanNote[K] | null,
): CollabOp[] =>
  value === null || value === undefined
    ? [{ op: 'del', path: ['notes', noteId, key] }]
    : [
        {
          op: 'set',
          path: ['notes', noteId, key],
          value:
            key === 't' || key === 'pt' ? clampTime(value as number) : value,
        },
      ];

export const removeNote = (noteId: string): CollabOp[] => [
  { op: 'del', path: ['notes', noteId] },
];

/** Set a boss ability's kind/hidden (officers), or forget it (null). */
export const setAbility = (
  spellId: number,
  ability: PlanAbility | null,
): CollabOp[] =>
  ability === null
    ? [{ op: 'del', path: ['abilities', String(spellId)] }]
    : [{ op: 'set', path: ['abilities', String(spellId)], value: ability }];

type RowField = 'name' | 'realm' | 'class' | 'spec' | 'order' | 'inactive';

export const setRowField = <K extends RowField>(
  rowId: string,
  key: K,
  value: PlanRow[K],
): CollabOp[] => [{ op: 'set', path: ['rows', rowId, key], value }];
