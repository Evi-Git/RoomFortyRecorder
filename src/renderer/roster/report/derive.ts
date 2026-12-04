// [RoomFortyRecorder] Roster, Report: the pure logic behind the team report
// (wave 3): join the roster to the server's report rows, the "needs
// attention" rules, filters, grouping, sorting, gear-cell colours and how
// fresh the data is. No React here; derive.test.ts covers it.
import {
  characterKey,
  charsOf,
  playersInOrder,
  ROLES,
  SLOT_LABEL,
  SLOTS,
} from '../model';
import type {
  CharacterReport,
  GearItem,
  Role,
  RosterData,
  RosterReport,
  SlotKey,
} from '../model';
import {
  CLASS_INFO,
  classOfSpec,
  isClassToken,
  roleOfSpec,
} from '../classData';

// ---- Rows: the roster joined to the report ---------------------------------------

export type ReportRow = {
  /** The roster character id. */
  cid: string;
  /** The roster player (card) id and its name. */
  pid: string;
  playerName: string;
  status: 'main' | 'alt';
  /** The role the spec plays, else the card's role; null only if neither. */
  role: Role | null;
  /** Class token ('' unknown) and spec id (0 unknown). */
  cls: string;
  spec: number;
  name: string;
  realm: string;
  key: string;
  /** The server's row, or null while it hasn't fetched this character. */
  report: CharacterReport | null;
};

/**
 * Every roster character that isn't inactive, joined to its report row by
 * `characterKey(name, realm)`. Order: the Raid team's (role, card order,
 * main first, then name).
 */
export const joinReport = (
  team: RosterData,
  report: RosterReport | null,
): ReportRow[] => {
  const byKey = new Map<string, CharacterReport>();
  for (const c of report?.characters ?? []) byKey.set(c.key, c);
  const rows: ReportRow[] = [];
  for (const [pid, player] of playersInOrder(team)) {
    for (const [cid, char] of charsOf(team, pid)) {
      if (char.status === 'inactive') continue;
      const key = characterKey(char.name, char.realm);
      const row = byKey.get(key) ?? null;
      const spec = char.spec || row?.specId || 0;
      const cls = char.class || row?.class || classOfSpec(spec);
      rows.push({
        cid,
        pid,
        playerName: player.name,
        status: char.status,
        role: roleOfSpec(spec) ?? player.role,
        cls,
        spec,
        name: char.name,
        realm: char.realm,
        key,
        report: row,
      });
    }
  }
  return rows;
};

// ---- Filters -----------------------------------------------------------------------

export type StatusFilter = 'main' | 'alt' | 'both';
export type GroupBy = 'role' | 'armor' | 'class' | 'none';

export type ReportFilters = {
  status: StatusFilter;
  /** Roles shown (all four = no filter). */
  roles: Role[];
  /** A player (card) id: only their characters. null = everyone. */
  member: string | null;
  group: GroupBy;
  /** The Raid view's difficulty (14 Normal, 15 Heroic, 16 Mythic). */
  difficulty: number;
};

export const DEFAULT_FILTERS: ReportFilters = {
  status: 'both',
  roles: [...ROLES],
  member: null,
  group: 'role',
  difficulty: 16,
};

/** Saved filters from storage (any JSON) → valid filters; bad parts fall back. */
export const parseFilters = (value: unknown): ReportFilters => {
  const v =
    value && typeof value === 'object'
      ? (value as Record<string, unknown>)
      : {};
  const status =
    v.status === 'main' || v.status === 'alt' || v.status === 'both'
      ? v.status
      : DEFAULT_FILTERS.status;
  const group =
    v.group === 'role' ||
    v.group === 'armor' ||
    v.group === 'class' ||
    v.group === 'none'
      ? v.group
      : DEFAULT_FILTERS.group;
  const roles = Array.isArray(v.roles)
    ? ROLES.filter((r) => (v.roles as unknown[]).includes(r))
    : [...ROLES];
  const difficulty =
    v.difficulty === 14 || v.difficulty === 15 || v.difficulty === 16
      ? v.difficulty
      : DEFAULT_FILTERS.difficulty;
  return {
    status,
    group,
    roles: roles.length ? roles : [...ROLES],
    member: typeof v.member === 'string' && v.member ? v.member : null,
    difficulty,
  };
};

export const filterRows = (
  rows: ReportRow[],
  filters: ReportFilters,
): ReportRow[] =>
  rows.filter((r) => {
    if (filters.status !== 'both' && r.status !== filters.status) return false;
    if (filters.member && r.pid !== filters.member) return false;
    if (r.role ? !filters.roles.includes(r.role) : filters.roles.length < 4)
      return false;
    return true;
  });

// ---- Sorting and grouping --------------------------------------------------------

export type SortDir = 'asc' | 'desc';
export type SortValue = number | string | null;

/** Sort by a column's value; missing values go last in either direction. Stable. */
export const sortRows = <T>(
  rows: T[],
  get: (row: T) => SortValue,
  dir: SortDir,
): T[] => {
  const sign = dir === 'asc' ? 1 : -1;
  return rows
    .map((row, index) => ({ row, index, value: get(row) }))
    .sort((a, b) => {
      const an = a.value === null || a.value === undefined;
      const bn = b.value === null || b.value === undefined;
      if (an || bn) return an === bn ? a.index - b.index : an ? 1 : -1;
      const av = a.value as number | string;
      const bv = b.value as number | string;
      const c =
        typeof av === 'string' || typeof bv === 'string'
          ? String(av).localeCompare(String(bv))
          : av - bv;
      return c === 0 ? a.index - b.index : c * sign;
    })
    .map((x) => x.row);
};

export type Section = {
  key: string;
  /** '' for "no grouping". */
  label: string;
  rows: ReportRow[];
  /** Average item level of the rows that have one. */
  avgIlvl: number | null;
};

export const averageIlvl = (rows: ReportRow[]): number | null => {
  const levels = rows
    .map((r) => r.report?.ilvl)
    .filter((n): n is number => typeof n === 'number');
  if (!levels.length) return null;
  return Math.round(levels.reduce((a, b) => a + b, 0) / levels.length);
};

const ARMOR_ORDER = ['plate', 'mail', 'leather', 'cloth'] as const;
const ARMOR_LABEL: Record<string, string> = {
  plate: 'Plate',
  mail: 'Mail',
  leather: 'Leather',
  cloth: 'Cloth',
};
const ROLE_SECTION: Record<Role, string> = {
  tank: 'Tanks',
  healer: 'Healers',
  melee: 'Melee',
  ranged: 'Ranged',
};

const classLabel = (cls: string) =>
  isClassToken(cls) ? CLASS_INFO[cls].name : 'Unknown';

/** Section key and label of a row for a grouping, and where the section sorts. */
const sectionOf = (
  row: ReportRow,
  group: Exclude<GroupBy, 'none'>,
): { key: string; label: string; order: string } => {
  if (group === 'role') {
    const i = row.role ? ROLES.indexOf(row.role) : 9;
    return {
      key: row.role ?? 'unknown',
      label: row.role ? ROLE_SECTION[row.role] : 'Unknown',
      order: String(i),
    };
  }
  if (group === 'armor') {
    const armor = isClassToken(row.cls) ? CLASS_INFO[row.cls].armor : '';
    const i = armor ? ARMOR_ORDER.indexOf(armor) : 9;
    return {
      key: armor || 'unknown',
      label: ARMOR_LABEL[armor] ?? 'Unknown',
      order: String(i),
    };
  }
  const label = classLabel(row.cls);
  return {
    key: row.cls || 'unknown',
    label,
    order: label === 'Unknown' ? '~' : label,
  };
};

/** Split rows (already sorted) into sections; the order inside each is kept. */
export const groupRows = (rows: ReportRow[], group: GroupBy): Section[] => {
  if (group === 'none')
    return rows.length
      ? [{ key: 'all', label: '', rows, avgIlvl: averageIlvl(rows) }]
      : [];
  const sections = new Map<string, Section & { order: string }>();
  for (const row of rows) {
    const s = sectionOf(row, group);
    let section = sections.get(s.key);
    if (!section) {
      section = {
        key: s.key,
        label: s.label,
        order: s.order,
        rows: [],
        avgIlvl: null,
      };
      sections.set(s.key, section);
    }
    section.rows.push(row);
  }
  return [...sections.values()]
    .sort((a, b) => a.order.localeCompare(b.order))
    .map((section) => ({
      key: section.key,
      label: section.label,
      rows: section.rows,
      avgIlvl: averageIlvl(section.rows),
    }));
};

// ---- Freshness -------------------------------------------------------------------

export const STALE_MS = 48 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

/** "just now", "42 min ago", "5 h ago", "3 days ago". */
export const ago = (at: number, now: number): string => {
  const ms = Math.max(0, now - at);
  if (ms < 60_000) return 'just now';
  if (ms < HOUR) return `${Math.floor(ms / 60_000)} min ago`;
  if (ms < 24 * HOUR) return `${Math.floor(ms / HOUR)} h ago`;
  const days = Math.floor(ms / (24 * HOUR));
  return days === 1 ? '1 day ago' : `${days} days ago`;
};

export type Freshness = {
  label: string;
  tone: 'fresh' | 'aging' | 'stale' | 'never';
};

/** How current a source's answer is: under a day fresh, under 48 h aging. */
export const freshness = (at: number | null, now: number): Freshness => {
  if (at === null) return { label: 'Never', tone: 'never' };
  const ms = now - at;
  return {
    label: ago(at, now),
    tone: ms < 24 * HOUR ? 'fresh' : ms < STALE_MS ? 'aging' : 'stale',
  };
};

/** The newest time any source answered for this character, or null. */
export const freshestAt = (report: CharacterReport | null): number | null => {
  if (!report) return null;
  const times = [
    report.sources.armory,
    report.sources.raiderio,
    report.sources.log,
  ].filter((n): n is number => typeof n === 'number');
  return times.length ? Math.max(...times) : null;
};

// ---- Needs attention -------------------------------------------------------------

export type FlagId =
  | 'nodata'
  | 'notfound'
  | 'under'
  | 'enchants'
  | 'sockets'
  | 'tier'
  | 'stale'
  | 'error';

export type Flag = {
  id: FlagId;
  label: string;
  /** A sentence for the tooltip. */
  detail: string;
  severity: 'bad' | 'warn';
};

const slotList = (slots: SlotKey[]) =>
  slots.map((s) => SLOT_LABEL[s]).join(', ');

/** What needs an officer's eye on this character, worst first. */
export const attentionFlags = (
  row: ReportRow,
  opts: { gearFloor: number | null | undefined; now: number },
): Flag[] => {
  const r = row.report;
  if (!r || freshestAt(r) === null)
    return [
      {
        id: 'nodata',
        label: 'No data yet',
        detail: 'The server has not fetched this character yet.',
        severity: 'warn',
      },
    ];
  const flags: Flag[] = [];
  const notFound = r.errors.filter((e) => /not found/i.test(e));
  if (notFound.length)
    flags.push({
      id: 'notfound',
      label: 'Not found',
      detail: notFound.join(' '),
      severity: 'bad',
    });
  else if (r.errors.length)
    flags.push({
      id: 'error',
      label: 'Fetch error',
      detail: r.errors.join(' '),
      severity: 'warn',
    });
  if (opts.gearFloor && r.ilvl !== null && r.ilvl < opts.gearFloor)
    flags.push({
      id: 'under',
      label: `Under ${opts.gearFloor}`,
      detail: `Item level ${r.ilvl} is below the team's floor of ${opts.gearFloor}.`,
      severity: 'bad',
    });
  if (r.missing.enchants.length)
    flags.push({
      id: 'enchants',
      label: 'Missing enchants',
      detail: `No enchant on: ${slotList(r.missing.enchants)}.`,
      severity: 'warn',
    });
  if (r.missing.sockets > 0)
    flags.push({
      id: 'sockets',
      label: 'Empty sockets',
      detail: `${r.missing.sockets} empty socket${r.missing.sockets === 1 ? '' : 's'}.`,
      severity: 'warn',
    });
  if (r.gear.length > 0 && r.tier !== null && r.tier < 4)
    flags.push({
      id: 'tier',
      label: r.tier < 2 ? 'No tier bonus' : 'No 4-piece bonus',
      detail: `${r.tier} of 5 tier pieces equipped${r.tier < 2 ? ' (2 give the first bonus)' : ' (4 give the second bonus)'}.`,
      severity: 'warn',
    });
  const newest = freshestAt(r);
  if (newest !== null && opts.now - newest > STALE_MS)
    flags.push({
      id: 'stale',
      label: 'Stale data',
      detail: `Last updated ${ago(newest, opts.now)}.`,
      severity: 'warn',
    });
  return flags.sort(
    (a, b) => Number(b.severity === 'bad') - Number(a.severity === 'bad'),
  );
};

// ---- Gear ------------------------------------------------------------------------

/** The equipped item in each slot (a slot may be missing: nothing worn). */
export const gearBySlot = (
  report: CharacterReport | null,
): Partial<Record<SlotKey, GearItem>> => {
  const out: Partial<Record<SlotKey, GearItem>> = {};
  for (const item of report?.gear ?? []) out[item.slot] = item;
  return out;
};

export type GearTone = 'ok' | 'low' | 'bad' | 'worst' | 'empty';

/** How far a slot is below the character's average: a forgotten slot stands out. */
export const gearTone = (
  ilvl: number | null | undefined,
  average: number | null,
): GearTone => {
  if (ilvl === null || ilvl === undefined) return 'empty';
  if (average === null) return 'ok';
  const gap = average - ilvl;
  if (gap <= 4) return 'ok';
  if (gap <= 8) return 'low';
  if (gap <= 14) return 'bad';
  return 'worst';
};

/** The average to compare slots with: the reported one, else the slots' mean. */
export const gearAverage = (report: CharacterReport | null): number | null => {
  if (!report) return null;
  if (report.ilvl !== null) return report.ilvl;
  if (!report.gear.length) return null;
  return Math.round(
    report.gear.reduce((a, g) => a + g.ilvl, 0) / report.gear.length,
  );
};

/** Plain lines about one slot, for the tooltip and screen readers. */
export const describeItem = (
  slot: SlotKey,
  item: GearItem | undefined,
): string => {
  if (!item) return `${SLOT_LABEL[slot]}: nothing equipped`;
  const parts = [`${SLOT_LABEL[slot]}: ${item.name ?? 'item'} (${item.ilvl})`];
  if (item.track) parts.push(item.track);
  if (item.tier) parts.push('tier piece');
  if (item.enchantable)
    parts.push(
      item.enchant === null
        ? 'no enchant'
        : `enchant: ${item.enchant || 'yes'}`,
    );
  if (item.sockets > 0)
    parts.push(`${item.gems} of ${item.sockets} sockets filled`);
  return parts.join(', ');
};

// ---- Raid and M+ -----------------------------------------------------------------

export type BossColumn = { encounterId: number; name: string };

/** The bosses anyone in these rows killed this week on a difficulty, by encounter id. */
export const raidBosses = (
  rows: ReportRow[],
  difficultyId: number,
): BossColumn[] => {
  const seen = new Map<number, string>();
  for (const row of rows)
    for (const k of row.report?.week ?? [])
      if (k.difficultyId === difficultyId && !seen.has(k.encounterId))
        seen.set(k.encounterId, k.name);
  return [...seen.entries()]
    .map(([encounterId, name]) => ({ encounterId, name }))
    .sort((a, b) => a.encounterId - b.encounterId);
};

export const killedThisWeek = (
  row: ReportRow,
  encounterId: number,
  difficultyId: number,
): boolean =>
  (row.report?.week ?? []).some(
    (k) => k.encounterId === encounterId && k.difficultyId === difficultyId,
  );

export const weekKills = (row: ReportRow, difficultyId: number): number =>
  new Set(
    (row.report?.week ?? [])
      .filter((k) => k.difficultyId === difficultyId)
      .map((k) => k.encounterId),
  ).size;

/** 0 = no rating, 1–4 brackets (under 1000, 1800, 2400, above). */
export const mplusTier = (
  rating: number | null | undefined,
): 0 | 1 | 2 | 3 | 4 => {
  if (!rating || rating <= 0) return 0;
  if (rating < 1000) return 1;
  if (rating < 1800) return 2;
  if (rating < 2400) return 3;
  return 4;
};

// ---- Header ----------------------------------------------------------------------

/** Lines about sources that aren't answering, for the line under the title. */
export const sourceNotes = (report: RosterReport | null): string[] => {
  if (!report) return [];
  const notes: string[] = [];
  if (
    report.sources.armory === 'pending' ||
    report.sources.raiderio === 'pending'
  )
    notes.push('Not fetched yet: the first refresh has not finished.');
  if (report.sources.armory === 'off')
    notes.push(
      "Armory data is off: add Blizzard API keys to the guild server's .env.",
    );
  else if (report.sources.armory === 'error')
    notes.push("The armory didn't answer; showing older data.");
  if (report.sources.raiderio === 'off') notes.push('Raider.io data is off.');
  else if (report.sources.raiderio === 'error')
    notes.push("Raider.io didn't answer; showing older data.");
  return notes;
};

/** Can an officer press Refresh now, and if not, why (a tooltip line). */
export const refreshAvailability = (
  report: RosterReport | null,
  now: number,
): { disabled: boolean; reason: string } => {
  if (report?.refreshing)
    return { disabled: true, reason: 'A refresh is running.' };
  if (report?.nextRefreshAt && report.nextRefreshAt > now) {
    const mins = Math.max(1, Math.ceil((report.nextRefreshAt - now) / 60_000));
    return {
      disabled: true,
      reason: `You can refresh again in ${mins} min.`,
    };
  }
  return { disabled: false, reason: 'Fetch fresh armory and Raider.io data.' };
};

/** "6 missing enchants · 2 empty sockets" for the Enchants & gems view. */
export const enchantTotals = (
  rows: ReportRow[],
): { enchants: number; sockets: number } =>
  rows.reduce(
    (t, r) => ({
      enchants: t.enchants + (r.report?.missing.enchants.length ?? 0),
      sockets: t.sockets + (r.report?.missing.sockets ?? 0),
    }),
    { enchants: 0, sockets: 0 },
  );

/** Slots with an empty socket: the gear items with more sockets than gems. */
export const emptySocketSlots = (report: CharacterReport | null): SlotKey[] =>
  (report?.gear ?? [])
    .filter((g) => g.sockets > g.gems)
    .map((g) => g.slot)
    .sort((a, b) => SLOTS.indexOf(a) - SLOTS.indexOf(b));
