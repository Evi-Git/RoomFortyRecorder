// [RoomFortyRecorder] Loot (WoWUtils wave 5): wishlists, sims, the loot
// ledger and the season's loot table. No React here. It mirrors
// guild-cloud-server/loot.mjs (doc shapes, keys, kinds, who may change
// what); docs/Loot.md has the same shapes in prose. Keep the three in step.
//
// Two kinds of shared document (collab.mjs):
// - `wishlist/<pid>`: one per roster card. Its owner (the card's Discord
//   member, with lootView) and lootEdit see and change it; nobody else.
// - `loot/settings`: tracked contents, seasons, the RCLC response map.
//   Everyone with lootView reads it; lootEdit changes it.
// Sims and the ledger are server-owned (HTTP only, see api.ts).
import type { CollabOp } from '../plans/model';
import type { RosterData } from '../roster/model';
import { dateOk, zonedDate } from '../calendar/model';
import { weekStartAt } from '../roster/setups/signups';

export type { CollabOp };

export const WISHLIST_TYPE = 'wishlist';
export const LOOT_TYPE = 'loot';
export const SETTINGS_ID = 'settings';

export const LOOT_LIMITS = {
  charsPerWishlist: 8,
  itemsPerChar: 80,
  wantPerChar: 40,
  note: 120,
  seasons: 12,
  raidsPerSeason: 6,
  label: 40,
  responses: 60,
  responseKey: 40,
} as const;

// ---- Contents, targets, ranks, kinds -----------------------------------------------

export type LootContent = 'raid-myth' | 'raid-heroic' | 'mplus';
export const CONTENTS: readonly LootContent[] = [
  'raid-myth',
  'raid-heroic',
  'mplus',
];
export const CONTENT_LABEL: Record<LootContent, string> = {
  'raid-myth': 'Raid Mythic',
  'raid-heroic': 'Raid Heroic',
  mplus: 'Mythic+',
};

export type SimTargets = 'st' | '2t' | 'aoe';
export const TARGETS: readonly SimTargets[] = ['st', '2t', 'aoe'];
export const TARGETS_LABEL: Record<SimTargets, string> = {
  st: 'Single target',
  '2t': 'Two targets',
  aoe: 'AoE',
};

export type WishRank = 1 | 2 | 3 | 4 | 5;
/** WoWUtils' five ranks (fixed names). */
export const RANK_LABEL: Record<WishRank, string> = {
  1: 'Best in Slot',
  2: 'Major Upgrade',
  3: 'Sidegrade',
  4: 'Catalyst Only',
  5: 'Do not want',
};
export const RANKS: readonly WishRank[] = [1, 2, 3, 4, 5];

export type LootKind =
  | 'bis'
  | 'upgrade'
  | 'tier'
  | 'offspec'
  | 'tmog'
  | 'catalyst'
  | 'bonus'
  | 'personal'
  | 'other';
export const KINDS: readonly LootKind[] = [
  'bis',
  'upgrade',
  'tier',
  'offspec',
  'tmog',
  'catalyst',
  'bonus',
  'personal',
  'other',
];
/** "Loot this season" counts only these (council awards). */
export const COUNCIL_KINDS: readonly LootKind[] = [
  'bis',
  'upgrade',
  'tier',
  'offspec',
  'tmog',
  'catalyst',
];
export const KIND_LABEL: Record<LootKind, string> = {
  bis: 'BiS',
  upgrade: 'Upgrade',
  tier: 'Tier',
  offspec: 'Off-spec',
  tmog: 'Transmog',
  catalyst: 'Catalyst',
  bonus: 'Bonus roll',
  personal: 'Personal loot',
  other: 'Other',
};

/** Raid difficulty id -> sim content (Setups chips). */
export const DIFFICULTY_CONTENT: Record<number, LootContent> = {
  16: 'raid-myth',
  15: 'raid-heroic',
};

// ---- Pure helpers (same rules as loot.mjs) -------------------------------------------

/** 1 -> st, 2 -> 2t, 3+ -> aoe (unknown: st). */
export const targetsOf = (
  enemyCount: number | null | undefined,
): SimTargets => {
  const n = Number(enemyCount);
  if (n >= 3) return 'aoe';
  if (n === 2) return '2t';
  return 'st';
};

/** A sim's key within its character: `raid-myth.66.st`. */
export const simKey = (s: {
  content: LootContent;
  specId: number;
  targets: SimTargets;
}) => `${s.content}.${Number(s.specId)}.${s.targets}`;

const SIM_KEY =
  /^(raid-myth|raid-heroic|mplus)\.([1-9][0-9]{0,4})\.(st|2t|aoe)$/;
export const parseSimKey = (
  key: string,
): { content: LootContent; specId: number; targets: SimTargets } | null => {
  const m = SIM_KEY.exec(key);
  return m
    ? {
        content: m[1] as LootContent,
        specId: Number(m[2]),
        targets: m[3] as SimTargets,
      }
    : null;
};

/** Both rings, both trinkets as one slot ("M+ covers it" compares these). */
export const slotGroup = (slot: string) => {
  const s = String(slot || '').toLowerCase();
  if (/^trinket[12]?$/.test(s)) return 'trinket';
  if (/^finger[12]?$/.test(s)) return 'finger';
  return s;
};

/** The settings map key for an RCLC response's text ("OS/M+" -> "os-m"). */
export const responseKey = (text: string) =>
  String(text ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, LOOT_LIMITS.responseKey)
    .replace(/-+$/g, '');

// ---- My card -------------------------------------------------------------------------

/** My card in the team: the player whose discordId is mine. */
export const myLootPid = (
  players: RosterData['players'],
  discordId: string | null,
): string | null => {
  if (!discordId) return null;
  const hit = Object.entries(players ?? {}).find(
    ([, p]) => p?.discordId === discordId,
  );
  return hit ? hit[0] : null;
};

/** A card's characters, mains first, then alts, inactive last. */
export const cidsOf = (team: RosterData, pid: string | null): string[] => {
  if (!pid) return [];
  const order = { main: 0, alt: 1, inactive: 2 } as Record<string, number>;
  return Object.entries(team.chars ?? {})
    .filter(([, c]) => c?.player === pid)
    .sort(
      ([, a], [, b]) =>
        (order[a.status] ?? 3) - (order[b.status] ?? 3) ||
        a.name.localeCompare(b.name),
    )
    .map(([cid]) => cid);
};

// ---- wishlist/<pid> -------------------------------------------------------------------

export type WishItem = {
  rank: WishRank;
  /** 0 to 120 characters. */
  note: string;
  /** An off-spec tag (spec id); none = the character's main spec. */
  spec?: number;
  /** When it was ranked or its note last changed (epoch ms). */
  at: number;
};

export type WishChar = {
  /** itemId -> rank entry (at most 80). */
  items: Record<string, WishItem>;
  /** itemId -> when it was crossed off as obtained. */
  got: Record<string, number>;
  /** Journal encounter id -> the difficulties they want in for. */
  want: Record<string, 'heroic' | 'mythic' | 'both'>;
};

export type WishlistData = {
  v: 1;
  /** Roster character id -> its wishlist (at most 8 characters). */
  chars: Record<string, WishChar>;
};

export const EMPTY_WISHLIST: WishlistData = { v: 1, chars: {} };
export const EMPTY_WISH_CHAR: WishChar = { items: {}, got: {}, want: {} };

/** Ops: rank an item (adds the character first when it isn't on the list yet). */
export const rankItem = (
  data: WishlistData,
  cid: string,
  itemId: number,
  item: WishItem,
): CollabOp[] => [
  ...(data.chars[cid]
    ? []
    : [{ op: 'set' as const, path: ['chars', cid], value: EMPTY_WISH_CHAR }]),
  { op: 'set', path: ['chars', cid, 'items', String(itemId)], value: item },
];

export const unrankItem = (cid: string, itemId: number): CollabOp[] => [
  { op: 'del', path: ['chars', cid, 'items', String(itemId)] },
];

/** Cross an item off (at = now) or back on (null). */
export const markGot = (
  data: WishlistData,
  cid: string,
  itemId: number,
  at: number | null,
): CollabOp[] => {
  if (at === null)
    return [{ op: 'del', path: ['chars', cid, 'got', String(itemId)] }];
  return [
    ...(data.chars[cid]
      ? []
      : [{ op: 'set' as const, path: ['chars', cid], value: EMPTY_WISH_CHAR }]),
    { op: 'set', path: ['chars', cid, 'got', String(itemId)], value: at },
  ];
};

/** "Want in" for a boss (journal encounter id); null clears it. */
export const setWant = (
  data: WishlistData,
  cid: string,
  journalEncounterId: number,
  want: 'heroic' | 'mythic' | 'both' | null,
): CollabOp[] => {
  const p = ['chars', cid, 'want', String(journalEncounterId)];
  if (want === null) return [{ op: 'del', path: p }];
  return [
    ...(data.chars[cid]
      ? []
      : [{ op: 'set' as const, path: ['chars', cid], value: EMPTY_WISH_CHAR }]),
    { op: 'set', path: p, value: want },
  ];
};

// ---- loot/settings ----------------------------------------------------------------------

export type LootSeason = {
  label: string;
  /** When it starts (epoch ms); the current season is the latest one started. */
  startAt: number;
  /** Journal instance ids of the season's raids, in order (at most 6). */
  raids: number[];
};

export type LootSettings = {
  v: 1;
  contents: Record<LootContent, boolean>;
  /** Season id (`s` + 2-20 of a-z0-9) -> season. */
  seasons: Record<string, LootSeason>;
  /** responseKey(text) -> kind. */
  responses: Record<string, LootKind>;
  /** Our own sims: the weekly run and raiders simming, off until turned on. */
  sims?: { weekly?: boolean; raiders?: boolean };
  /** Mythic item levels for our own sims, by journal instance id. */
  simLevels?: Record<string, SimLevels>;
  /** The same for Heroic (server v2). */
  simLevelsHeroic?: Record<string, SimLevels>;
};

/** One raid's item levels for our own sims. */
export type SimLevels = { ilvl?: number; bosses?: Record<string, number> };

export const DEFAULT_RESPONSES: Record<string, LootKind> = {
  'absolute-bis': 'bis',
  'actually-bis': 'bis',
  'major-upgrade': 'upgrade',
  'minor-upgrade': 'upgrade',
  ilvl: 'upgrade',
  'mainspec-need': 'upgrade',
  '1p': 'tier',
  '2p': 'tier',
  '4p': 'tier',
  'os-m': 'offspec',
  'off-spec': 'offspec',
  tmog: 'tmog',
  catalyze: 'catalyst',
};

export const EMPTY_SETTINGS: LootSettings = {
  v: 1,
  contents: { 'raid-myth': true, 'raid-heroic': true, mplus: true },
  seasons: {},
  responses: DEFAULT_RESPONSES,
};

/**
 * The start to save for a season's start date (yyyy-mm-dd): the game reset
 * (15:00 UTC) on that date in the guild's zone, or `previous` when its date is
 * still the same and it has started by `now`. NaN for no date.
 */
export const seasonStartAt = (
  date: string,
  tz: string,
  previous?: number,
  now: number = Date.now(),
): number => {
  if (
    previous !== undefined &&
    previous <= now &&
    zonedDate(previous, tz) === date
  )
    return previous;
  if (!dateOk(date)) return NaN;
  const reset = weekStartAt(date);
  // Far east of UTC, 15:00 UTC is already the next day there.
  return zonedDate(reset, tz) === date ? reset : reset - 86400000;
};

/** The season an instant falls in (latest `startAt <= at`), or null. */
export const seasonAt = (
  settings: Pick<LootSettings, 'seasons'>,
  at: number,
): (LootSeason & { id: string }) | null => {
  let best: (LootSeason & { id: string }) | null = null;
  Object.entries(settings.seasons ?? {}).forEach(([id, s]) => {
    if (!s || !Number.isFinite(s.startAt) || s.startAt > at) return;
    if (!best || s.startAt > best.startAt) best = { id, ...s };
  });
  return best;
};

/**
 * A sim from a season before the one running at `now`: shown, but no longer
 * used. No season found counts as current.
 */
export const isOldSim = (
  settings: Pick<LootSettings, 'seasons'>,
  simmedAt: number,
  now: number,
): boolean => {
  const current = seasonAt(settings, now);
  const ran = seasonAt(settings, simmedAt);
  return Boolean(current && ran && ran.startAt < current.startAt);
};

// ---- GET /loot/table ---------------------------------------------------------------------

export type LootTableItem = {
  id: number;
  name: string;
  /** Blizzard's quality type ('EPIC'...), '' while not fetched yet. */
  quality: string;
  /** Blizzard's inventory type ('HEAD', 'TRINKET', 'TWOHWEAPON'...), '' while not fetched. */
  slot: string;
  icon: string | null;
  /** Blizzard item class (2 weapon, 4 armor...), null while not fetched. */
  itemClass: number | null;
  /** Blizzard item subclass (armor type, weapon type), null while not fetched. */
  subclass: number | null;
  /** 'str' | 'agi' | 'int' the item can have; [] none (rings, trinkets...); null not fetched. */
  mainStats: ('str' | 'agi' | 'int')[] | null;
  /** Tier tokens only: classes that can use it ('MAGE'...), [] when Blizzard names none. */
  classes?: string[];
  /** Tier tokens only: the set piece it becomes, 'ANY' for the any-slot token. */
  tokenSlot?: 'HEAD' | 'SHOULDER' | 'CHEST' | 'HAND' | 'LEGS' | 'ANY';
};

export type LootTableBoss = {
  /** Journal encounter id: the key everywhere in Loot (wishlists, sims, Team). */
  journalId: number;
  /** Combat-log encounter id (setups, plans, pulls), when matched. */
  encounterId: number | null;
  name: string;
  /** null: the journal couldn't be read yet (counted in `pending`). */
  items: LootTableItem[] | null;
};

export type LootTableRaid = {
  /** Journal instance id. */
  id: number;
  name: string;
  bosses: LootTableBoss[];
  /** Blizzard's journal has no raid with this id. */
  missing?: true;
};

export type LootTable = {
  season: (LootSeason & { id: string }) | null;
  raids: LootTableRaid[];
  /** Bosses or items still being fetched: ask again in a few seconds. */
  pending: number;
  builtAt: number;
};

// ---- Our own sims (simc-queue.mjs) ----------------------------------------------------

/** What our own sims can run on. */
export type SimContent = 'raid-myth' | 'raid-heroic';

export type SimJob = {
  id: string;
  cid: string;
  content: LootContent;
  specId: number;
  reason: 'person' | 'weekly';
  /** Servers before v2 send none: one target. */
  targets?: SimTargets;
  /** Running and waiting, raiders only: they asked, so they may cancel. */
  mine?: boolean;
};

/**
 * GET /loot/simc. `available: false`: SimC isn't set up on the server, the
 * server is too `old`, or raiders can't sim. `v` is 2 from the server that has
 * Heroic and more targets. `own`: a raider's answer, their characters only.
 */
export type SimQueueAnswer =
  | { available: false; old?: true; v?: number; own?: boolean }
  | {
      available: true;
      v?: number;
      own?: boolean;
      /** Raiders only: how many more they may ask for. */
      left?: { waiting: number; today: number };
      running: (SimJob & { stage: number; stages: number }) | null;
      /** `ahead`: how many run or wait before it (not all servers send it). */
      queue: (SimJob & { ahead?: number })[];
      blocked: {
        why: string;
        until: number | null;
        /** 'raid', 'pull', 'restart', 'busy' or 'calendar'. */
        kind: string;
      } | null;
      failed: {
        id: string;
        cid: string;
        content: LootContent;
        targets?: SimTargets;
        message: string;
      }[];
    };

/** POST /loot/simc: what was queued, kept (a pasted sim stays) and left out. */
export type SimStartAnswer = {
  queued: string[];
  kept: string[];
  skipped: { cid: string; message: string }[];
};

// ---- Sims (loot-sims.mjs; Neon) --------------------------------------------------------

export type SimLevel = { ilvl: number | null; gain: number; pct: number };

export type SimItem = {
  /** Journal encounter id (null: not in the loot table, e.g. tier pieces). */
  journalEncounterId: number | null;
  /** Combat-log encounter id, when matched. */
  encounterId: number | null;
  instanceId: number | null;
  slot: string;
  swapTag?: string;
  /** The level this row was simmed at (Raidbots), or the primary level's (QE Live). */
  ilvl: number | null;
  /** Upgrade track label, when the source has one. */
  track?: string | null;
  /** Primary gain: absolute (DPS/HPS) and percent. QE Live: the `max` level. */
  gain: number;
  pct: number;
  /** The noisiest row's mean error (Raidbots), for "within noise". */
  meanError?: number | null;
  /** QE Live: every level it simmed. `vault` = QE's `bonus` row. */
  levels?: { drop?: SimLevel; max?: SimLevel; vault?: SimLevel };
  /** Raidbots catalyst row, never mixed into `gain`. */
  catalyst?: { gain: number; pct: number; source: string };
};

export type SimRecord = {
  cid: string;
  /** simKey({ content, specId, targets }). */
  key: string;
  content: LootContent;
  specId: number;
  targets: SimTargets;
  source: 'raidbots' | 'qelive' | 'simc';
  /** Our own sims: the SimulationCraft version. */
  simcVersion?: string;
  reportId: string;
  /** Raw difficulty text from the source (`raid-voidforged-myth`, QE index). */
  rawDifficulty: string | null;
  /** The season `simmedAt` falls in (older servers: the one at import). */
  season: string | null;
  /** When the sim ran (the source's own time). */
  simmedAt: number;
  importedAt: number;
  /** Discord id and name of who imported it. */
  by: string;
  byName: string;
  metric: 'dps' | 'hps';
  baseline: number | null;
  fightStyle: string | null;
  fightLength: number | null;
  enemyCount: number | null;
  /** Mean equipped item level at sim time (re-sim hint). */
  charIlvl: number | null;
  /** Imports: how `charIlvl` counts two-handers (server). */
  ilvlRule?: number;
  /** Raidbots smart-sim stage reached. */
  stage: number | null;
  /** itemId -> best row for that item. */
  items: Record<string, SimItem>;
  warnings: string[];
};

/** GET /loot/sims: cid -> key -> record (own characters, or everyone's for lootEdit). */
export type SimsAnswer = { sims: Record<string, Record<string, SimRecord>> };

/** POST /loot/sims/preview { text } -> what would be saved. */
export type SimPreview = {
  provider: 'raidbots' | 'qelive';
  reportId: string;
  /** One record per content the report fills (QE Live may fill raid and M+). */
  records: Omit<SimRecord, 'cid' | 'importedAt' | 'by' | 'byName'>[];
  /** Characters the caller may import for; `match` = the report names it. */
  candidates: {
    cid: string;
    pid: string;
    name: string;
    realm: string;
    match: boolean;
  }[];
  /** A message when nothing can be imported (e.g. character not on a card). */
  problems: string[];
};

// ---- Ledger (loot-ledger.mjs; W3) ---------------------------------------------------------

export type LedgerRow = {
  /** RCLC id (`<servertime>-<n>`) or a server id for hand entries. */
  id: string;
  at: number;
  season: string | null;
  /** Roster character id, or null (not matched to a card). */
  cid: string | null;
  name: string;
  realm: string;
  itemId: number;
  itemName: string;
  ilvl: number | null;
  /** Combat-log encounter id, when known. */
  encounterId: number | null;
  bossName: string;
  instance: string;
  /** null: outside a raid (an outdoor bonus roll). */
  difficultyId: number | null;
  response: string;
  responseId: string;
  kind: LootKind;
  note?: string;
  source: 'rclc' | 'manual' | 'toolkit';
  by: string;
};

/** GET /loot/ledger?season= */
export type LedgerAnswer = {
  season: string | null;
  rows: LedgerRow[];
};
