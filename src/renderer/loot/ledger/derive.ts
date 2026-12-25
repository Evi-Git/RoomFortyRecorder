// [RoomFortyRecorder] Pure grouping, counting and filter helpers for the Loot
// Ledger tab (wave 5). "Loot this season" counts COUNCIL_KINDS only; bonus and
// personal rows are listed but counted apart (docs/Loot.md).
import type { RosterData } from '../../roster/model';
import { COUNCIL_KINDS, LedgerRow, LootKind } from '../model';

export type LedgerView = 'table' | 'player' | 'boss';

export type LedgerPreview = {
  rows: LedgerRow[];
  total: number;
  newCount: number;
  duplicateCount: number;
  matchedCount: number;
  unmatchedPlayers: string[];
  unknownResponses: string[];
  warnings: string[];
};

export type LedgerImportResult = {
  imported: number;
  duplicates: number;
  total: number;
  warnings: string[];
};

const COUNCIL_SET = new Set<LootKind>(COUNCIL_KINDS);

export const isCouncilKind = (kind: LootKind): boolean => COUNCIL_SET.has(kind);

export const difficultyLabel = (difficultyId: number | null): string => {
  if (difficultyId === 16) return 'Mythic';
  if (difficultyId === 15) return 'Heroic';
  if (difficultyId === 14) return 'Normal';
  if (difficultyId === 17) return 'LFR';
  return '—';
};

export const formatAwardDate = (at: number): string => {
  if (!Number.isFinite(at) || at <= 0) return '—';
  const d = new Date(at);
  return d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
};

export type LedgerFilter = {
  search: string;
  kind: LootKind | 'all' | 'council';
  difficulty: number | 'all';
};

export const filterLedgerRows = (
  rows: readonly LedgerRow[],
  filter: LedgerFilter,
): LedgerRow[] => {
  const q = filter.search.trim().toLowerCase();
  return rows.filter((r) => {
    if (filter.kind === 'council' && !isCouncilKind(r.kind)) return false;
    if (
      filter.kind !== 'all' &&
      filter.kind !== 'council' &&
      r.kind !== filter.kind
    ) {
      return false;
    }
    if (filter.difficulty !== 'all' && r.difficultyId !== filter.difficulty) {
      return false;
    }
    if (!q) return true;
    return (
      r.name.toLowerCase().includes(q) ||
      r.itemName.toLowerCase().includes(q) ||
      r.bossName.toLowerCase().includes(q) ||
      r.response.toLowerCase().includes(q) ||
      (r.note ? r.note.toLowerCase().includes(q) : false)
    );
  });
};

export type PlayerLedgerSummary = {
  key: string;
  cid: string | null;
  name: string;
  realm: string;
  wowClass: string | null;
  councilCount: number;
  byKind: Partial<Record<LootKind, number>>;
  bonusCount: number;
  personalCount: number;
  otherCount: number;
  rows: LedgerRow[];
};

/**
 * Group rows by roster character (cid) when matched, else by Name-Realm.
 * Sorted by council awards descending, then total rows descending, then name.
 */
export const groupByPlayer = (
  rows: readonly LedgerRow[],
  team: RosterData,
): PlayerLedgerSummary[] => {
  const map = new Map<string, PlayerLedgerSummary>();
  rows.forEach((r) => {
    const key = r.cid
      ? `cid:${r.cid}`
      : `raw:${r.name.toLowerCase()}-${r.realm.toLowerCase()}`;
    let entry = map.get(key);
    if (!entry) {
      const char = r.cid ? team.chars[r.cid] : undefined;
      entry = {
        key,
        cid: r.cid,
        name: char?.name ?? r.name,
        realm: char?.realm ?? r.realm,
        wowClass: char?.class ?? null,
        councilCount: 0,
        byKind: {},
        bonusCount: 0,
        personalCount: 0,
        otherCount: 0,
        rows: [],
      };
      map.set(key, entry);
    }
    entry.rows.push(r);
    entry.byKind[r.kind] = (entry.byKind[r.kind] ?? 0) + 1;
    if (isCouncilKind(r.kind)) entry.councilCount += 1;
    else if (r.kind === 'bonus') entry.bonusCount += 1;
    else if (r.kind === 'personal') entry.personalCount += 1;
    else entry.otherCount += 1;
  });

  return [...map.values()].sort(
    (a, b) =>
      b.councilCount - a.councilCount ||
      b.rows.length - a.rows.length ||
      a.name.localeCompare(b.name),
  );
};

export type BossLedgerSummary = {
  key: string;
  bossName: string;
  encounterId: number | null;
  councilCount: number;
  rows: LedgerRow[];
};

export const groupByBoss = (
  rows: readonly LedgerRow[],
): BossLedgerSummary[] => {
  const map = new Map<string, BossLedgerSummary>();
  rows.forEach((r) => {
    const bossName = r.bossName.trim() || 'Unknown boss';
    // By name first: awards imported before the raid zone was set have no id.
    const norm = r.bossName.toLowerCase().replace(/[^a-z0-9]/g, '');
    // A name with no a-z or 0-9 (another script) and no id keeps its own group.
    const key =
      !norm && r.encounterId !== null
        ? `enc:${r.encounterId}`
        : `name:${norm || r.bossName.trim().toLowerCase()}`;
    let entry = map.get(key);
    if (!entry) {
      entry = {
        key,
        bossName,
        encounterId: r.encounterId,
        councilCount: 0,
        rows: [],
      };
      map.set(key, entry);
    }
    entry.encounterId ??= r.encounterId;
    entry.rows.push(r);
    if (isCouncilKind(r.kind)) entry.councilCount += 1;
  });

  return [...map.values()].sort(
    (a, b) =>
      b.rows.length - a.rows.length || a.bossName.localeCompare(b.bossName),
  );
};
