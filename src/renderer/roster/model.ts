// [RoomFortyRecorder] The roster (WoWUtils wave 3): the raid team, setups
// and the team report. Shapes shared by every Roster tab, the guild server's
// document types (guild-cloud-server/roster.mjs) and the report route.
// docs/Roster.md has the same shapes in prose; keep them in step.
//
// Two shared documents (collab.mjs), edited live like cooldown plans:
// - `roster/team`: the players, their characters and the team settings.
// - `setup/<difficultyId>-<yyyy-mm-dd>`: who plays each boss in one raid
//   week (the date is that week's US reset, as plan ids use).
import type { CollabOp } from '../plans/model';
import { characterKey, newId as planNewId, weekOf } from '../plans/model';

export { characterKey, weekOf };
export type { CollabOp };

export const ROSTER_TYPE = 'roster';
export const ROSTER_ID = 'team';
export const SETUP_TYPE = 'setup';

export type Role = 'tank' | 'healer' | 'melee' | 'ranged';
export const ROLES: readonly Role[] = ['tank', 'healer', 'melee', 'ranged'];
export const ROLE_LABEL: Record<Role, string> = {
  tank: 'Tanks',
  healer: 'Healers',
  melee: 'Melee',
  ranged: 'Ranged',
};

export type CharStatus = 'main' | 'alt' | 'inactive';
export const CHAR_STATUSES: readonly CharStatus[] = ['main', 'alt', 'inactive'];

/** A person on the raid team (a roster card). */
export type RosterPlayer = {
  /** 1–24 characters, shown on the card. */
  name: string;
  role: Role;
  /** The member this card belongs to (they may edit it), or null. */
  discordId: string | null;
  /** 0–120 characters. */
  note: string;
  /** Sort order inside the role group (lower first). */
  order: number;
};

/** One WoW character on a card. */
export type RosterChar = {
  /** The player id (`players` key) it belongs to. */
  player: string;
  /** 1–24 characters, as the game writes it. */
  name: string;
  /** 0–40 characters, as the game writes it ("Zul'jin"). */
  realm: string;
  /** Class token ('PALADIN'), or '' while unknown. */
  class: string;
  /** Spec id (66 = Protection Paladin), 0 while unknown. */
  spec: number;
  status: CharStatus;
};

export type RosterData = {
  v?: 1;
  /** `p` + 6–20 base 36 characters → player. */
  players: Record<string, RosterPlayer>;
  /** `h` + 6–20 base 36 characters → character. */
  chars: Record<string, RosterChar>;
  settings: {
    /** Item level below which a character counts as "Under" (0 = none). */
    gearFloor?: number;
  };
};

export const EMPTY_ROSTER: RosterData = {
  v: 1,
  players: {},
  chars: {},
  settings: {},
};

export const ROSTER_LIMITS = { players: 60, chars: 200 } as const;

/** One boss in a setup (a column). */
export type SetupBoss = {
  /** 1–60 characters. */
  name: string;
  order: number;
  /** The column is hidden from counts and AutoComp (skipped this week). */
  off: boolean;
};

/** One player's seat on one boss. A player with no seat is out. */
export type Seat = {
  in: boolean;
  /** The character they play there (a `chars` id), null = their main. */
  char: string | null;
  /** Pinned by Lock comp or by hand: AutoComp keeps it. */
  lock: 'in' | 'out' | null;
};

export type SetupData = {
  v?: 1;
  /** Encounter id (decimal string) → boss. */
  bosses: Record<string, SetupBoss>;
  /** Encounter id → player id → seat. */
  seats: Record<string, Record<string, Seat>>;
};

export const EMPTY_SETUP: SetupData = { v: 1, bosses: {}, seats: {} };

export const SETUP_LIMITS = { bosses: 12, seatsPerBoss: 60 } as const;

/** Raid size per difficulty (Mythic is fixed at 20; the others flex 10–30). */
export const RAID_SIZE: Record<number, number> = {
  14: 20,
  15: 20,
  16: 20,
  17: 20,
};

export const DIFFICULTY_NAME: Record<number, string> = {
  14: 'Normal',
  15: 'Heroic',
  16: 'Mythic',
  17: 'LFR',
  233: 'Mythic', // flex Mythic (Kith'ix)
};

const SETUP_ID = /^(14|15|16|17)-([0-9]{4})-([0-9]{2})-([0-9]{2})$/;

/** `{ difficultyId, week }` for a setup doc id, or null. */
export const parseSetupId = (
  id: string,
): { difficultyId: number; week: string } | null => {
  const m = SETUP_ID.exec(id);
  if (!m) return null;
  const [y, mo, d] = [Number(m[2]), Number(m[3]), Number(m[4])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (
    date.getUTCFullYear() !== y ||
    date.getUTCMonth() !== mo - 1 ||
    date.getUTCDate() !== d ||
    date.getUTCDay() !== 2
  )
    return null;
  return { difficultyId: Number(m[1]), week: `${m[2]}-${m[3]}-${m[4]}` };
};

/** The setup doc id for a difficulty and week ('yyyy-mm-dd'), or null. */
export const setupDocId = (difficultyId: number, week: string) => {
  const id = `${difficultyId}-${week}`;
  return parseSetupId(id) ? id : null;
};

/** A new player (`p…`) or character (`h…`) id. */
export const newRosterId = (prefix: 'p' | 'h'): string =>
  prefix + planNewId('r').slice(1);

// ---- Ops ------------------------------------------------------------------------

export const addPlayer = (pid: string, player: RosterPlayer): CollabOp[] => [
  { op: 'set', path: ['players', pid], value: player },
];

export const setPlayerField = <K extends keyof RosterPlayer>(
  pid: string,
  field: K,
  value: RosterPlayer[K],
): CollabOp[] => [{ op: 'set', path: ['players', pid, field], value }];

/** Remove a player and every character on their card. */
export const removePlayer = (data: RosterData, pid: string): CollabOp[] => [
  ...Object.entries(data.chars)
    .filter(([, c]) => c.player === pid)
    .map(([cid]): CollabOp => ({ op: 'del', path: ['chars', cid] })),
  { op: 'del', path: ['players', pid] },
];

export const addChar = (cid: string, char: RosterChar): CollabOp[] => [
  { op: 'set', path: ['chars', cid], value: char },
];

export const setCharField = <K extends keyof RosterChar>(
  cid: string,
  field: K,
  value: RosterChar[K],
): CollabOp[] => [{ op: 'set', path: ['chars', cid, field], value }];

export const removeChar = (cid: string): CollabOp[] => [
  { op: 'del', path: ['chars', cid] },
];

/**
 * Make `cid` its player's main: the old main (if any) becomes an alt. A
 * player has one main at most.
 */
export const makeMain = (data: RosterData, cid: string): CollabOp[] => {
  const char = data.chars[cid];
  if (!char) return [];
  return [
    ...Object.entries(data.chars)
      .filter(
        ([id, c]) =>
          id !== cid && c.player === char.player && c.status === 'main',
      )
      .flatMap(([id]) => setCharField(id, 'status', 'alt')),
    ...setCharField(cid, 'status', 'main'),
  ];
};

export const setGearFloor = (floor: number | null): CollabOp[] =>
  floor
    ? [{ op: 'set', path: ['settings', 'gearFloor'], value: floor }]
    : [{ op: 'del', path: ['settings', 'gearFloor'] }];

export const setBoss = (encounterId: number, boss: SetupBoss): CollabOp[] => [
  { op: 'set', path: ['bosses', String(encounterId)], value: boss },
];

export const setSeat = (
  encounterId: number,
  pid: string,
  seat: Seat,
): CollabOp[] => [
  { op: 'set', path: ['seats', String(encounterId), pid], value: seat },
];

export const removeSeat = (encounterId: number, pid: string): CollabOp[] => [
  { op: 'del', path: ['seats', String(encounterId), pid] },
];

// ---- Reading ----------------------------------------------------------------------

/** A player's characters, main first, then alts, then inactive, by name. */
export const charsOf = (
  data: RosterData,
  pid: string,
): [string, RosterChar][] => {
  const rank: Record<CharStatus, number> = { main: 0, alt: 1, inactive: 2 };
  return Object.entries(data.chars)
    .filter(([, c]) => c.player === pid)
    .sort(
      ([, a], [, b]) =>
        rank[a.status] - rank[b.status] || a.name.localeCompare(b.name),
    );
};

/** The player's main character id, or null. */
export const mainOf = (data: RosterData, pid: string): string | null =>
  charsOf(data, pid).find(([, c]) => c.status === 'main')?.[0] ?? null;

/** Players in display order: by role, then `order`, then name. */
export const playersInOrder = (data: RosterData): [string, RosterPlayer][] =>
  Object.entries(data.players).sort(
    ([, a], [, b]) =>
      ROLES.indexOf(a.role) - ROLES.indexOf(b.role) ||
      a.order - b.order ||
      a.name.localeCompare(b.name),
  );

/** The card that belongs to this member, or null. */
export const playerOfMember = (
  data: RosterData,
  discordId: string | null | undefined,
): string | null => {
  if (!discordId) return null;
  return (
    Object.entries(data.players).find(
      ([, p]) => p.discordId === discordId,
    )?.[0] ?? null
  );
};

/**
 * May this person change this player's card (its characters and note)?
 * Officers (rosterEdit) may change every card; everyone else their own.
 */
export const canEditCard = (
  player: RosterPlayer | undefined,
  me: { discordId: string | null; rosterEdit: boolean },
): boolean =>
  me.rosterEdit ||
  (Boolean(player) &&
    Boolean(me.discordId) &&
    player?.discordId === me.discordId);

// ---- The team report (GET /roster/report) -----------------------------------------

export type SlotKey =
  | 'HEAD'
  | 'NECK'
  | 'SHOULDER'
  | 'BACK'
  | 'CHEST'
  | 'WRIST'
  | 'HANDS'
  | 'WAIST'
  | 'LEGS'
  | 'FEET'
  | 'FINGER_1'
  | 'FINGER_2'
  | 'TRINKET_1'
  | 'TRINKET_2'
  | 'MAIN_HAND'
  | 'OFF_HAND';

export const SLOTS: readonly SlotKey[] = [
  'HEAD',
  'NECK',
  'SHOULDER',
  'BACK',
  'CHEST',
  'WRIST',
  'HANDS',
  'WAIST',
  'LEGS',
  'FEET',
  'FINGER_1',
  'FINGER_2',
  'TRINKET_1',
  'TRINKET_2',
  'MAIN_HAND',
  'OFF_HAND',
];

export const SLOT_LABEL: Record<SlotKey, string> = {
  HEAD: 'Head',
  NECK: 'Neck',
  SHOULDER: 'Shoulders',
  BACK: 'Back',
  CHEST: 'Chest',
  WRIST: 'Wrists',
  HANDS: 'Hands',
  WAIST: 'Waist',
  LEGS: 'Legs',
  FEET: 'Feet',
  FINGER_1: 'Ring 1',
  FINGER_2: 'Ring 2',
  TRINKET_1: 'Trinket 1',
  TRINKET_2: 'Trinket 2',
  MAIN_HAND: 'Main hand',
  OFF_HAND: 'Off hand',
};

export type GearItem = {
  slot: SlotKey;
  itemId: number;
  ilvl: number;
  /** Item name (Blizzard), null when unknown (log-only data). */
  name: string | null;
  /** 'EPIC', 'RARE', … or null. */
  quality: string | null;
  /** Upgrade track as the game shows it ("Hero 4/6"), or null. */
  track: string | null;
  /** The enchant's name, '' when enchanted but unnamed, null when none. */
  enchant: string | null;
  /** This slot takes an enchant this expansion. */
  enchantable: boolean;
  /** Sockets on the item, and how many hold a gem. */
  sockets: number;
  gems: number;
  /** Part of the current tier set. */
  tier: boolean;
};

export type CharacterReport = {
  /** `characterKey(name, realm)`: matches the roster's characters. */
  key: string;
  name: string;
  realm: string;
  class: string;
  specId: number;
  /** Equipped item level (average), null when nothing is known. */
  ilvl: number | null;
  gear: GearItem[];
  /** Tier pieces equipped (0–5). */
  /** Tier pieces equipped (0–5), null when unknown (gear from logs only). */
  tier: number | null;
  missing: { enchants: SlotKey[]; sockets: number };
  mplus: {
    rating: number;
    /** Keys done this raid week. */
    weekRuns: number;
    /** Highest keys this week, best first (up to 8). */
    weekBest: number[];
  } | null;
  raid: {
    /** Raider.io's summary of the current raid, e.g. "6/8 M". */
    summary: string;
    normal: number;
    heroic: number;
    mythic: number;
    total: number;
  } | null;
  /** Bosses killed this raid week in the guild's own pulls. */
  week: { encounterId: number; name: string; difficultyId: number }[];
  /** Great Vault slots unlocked so far (estimate, 0–3 each). */
  vault: { raid: number; dungeons: number };
  /** Epoch ms of the last log-in (armory), or null. */
  lastLogin: number | null;
  /** When each source last answered for this character (epoch ms). */
  sources: {
    armory: number | null;
    raiderio: number | null;
    log: number | null;
  };
  /** Plain messages ("Not found on the armory"). */
  errors: string[];
};

/** 'pending': configured but not asked yet (before the first refresh). */
export type SourceState = 'ok' | 'off' | 'error' | 'pending';

export type RosterReport = {
  /** When the last refresh finished (epoch ms), null before the first. */
  updatedAt: number | null;
  refreshing: boolean;
  /** When an officer may press Refresh again (epoch ms), null = now. */
  nextRefreshAt: number | null;
  sources: { armory: SourceState; raiderio: SourceState };
  characters: CharacterReport[];
};

/**
 * A character seen in the guild's pulls, a linked one, or a member of the
 * guild in game (GET /roster/characters).
 */
export type SeenCharacter = {
  name: string;
  realm: string;
  class: string;
  specId: number;
  /** Epoch ms of the newest pull they were in (0 = never seen in a pull). */
  lastSeenAt: number;
  pulls: number;
  member: { discordId: string; userName: string } | null;
  /** In the guild's member list (Blizzard). Missing from servers before 1.9.185. */
  inGuild?: boolean;
  /** Their level, from the guild's member list (null = not in it). */
  level?: number | null;
};

/** How the guild's member list (Blizzard guild roster) stands. */
export type GuildListStatus = {
  /** off = no Blizzard keys on the server; stale = the last fetch failed, the list is older. */
  state: 'off' | 'pending' | 'ok' | 'stale' | 'error';
  guild: string;
  realm: string;
  at: number | null;
  error: string | null;
};
