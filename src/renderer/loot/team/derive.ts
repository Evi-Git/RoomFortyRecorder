// [RoomFortyRecorder] Pure Boss x Raider matrix and formatting helpers for
// the Loot Team tab (wave 5, N11).
import type {
  LootOverview,
  OverviewBoss,
  OverviewChar,
  OverviewPlayer,
} from './types';

export type RaidContent = 'raid-myth' | 'raid-heroic';

export type MatrixCell = {
  bisCount: number;
  majorCount: number;
  otherRankedCount: number;
  bestPct: number | null;
  want: 'heroic' | 'mythic' | 'both' | null;
  items: { name: string; rank: number | null; pct: number | null }[];
};

export type MatrixRow = {
  player: OverviewPlayer;
  char: OverviewChar;
  cells: Record<number, MatrixCell>; // journalId -> cell
  totalWanted: number;
};

/**
 * Build the Boss x Raider matrix (N11): per character, per boss, count of
 * un-obtained BiS (rank 1) / Major (rank 2) / other ranked items, want-in
 * flag, and best positive sim percent gain for the chosen raid content.
 */
export const buildBossRaiderMatrix = (
  overview: LootOverview,
  content: RaidContent,
  hideObtained = true,
): MatrixRow[] => {
  const rows: MatrixRow[] = [];
  const byCid = new Map<string, MatrixRow>();

  overview.players.forEach((player) => {
    player.chars.forEach((char) => {
      if (char.status === 'inactive') return;
      const cells: Record<number, MatrixCell> = {};
      overview.bosses.forEach((boss) => {
        cells[boss.journalId] = {
          bisCount: 0,
          majorCount: 0,
          otherRankedCount: 0,
          bestPct: null,
          want: char.want[String(boss.journalId)] ?? null,
          items: [],
        };
      });
      const row: MatrixRow = { player, char, cells, totalWanted: 0 };
      rows.push(row);
      byCid.set(char.cid, row);
    });
  });

  overview.bosses.forEach((boss: OverviewBoss) => {
    boss.items.forEach((item) => {
      item.entries.forEach((entry) => {
        if (hideObtained && entry.got) return;
        const row = byCid.get(entry.cid);
        if (!row) return;
        const cell = row.cells[boss.journalId];
        if (!cell) return;
        const gain = entry.gains[content];
        const pct = gain && gain.pct > 0 ? gain.pct : null;
        if (entry.rank === 1) {
          cell.bisCount += 1;
          row.totalWanted += 1;
        } else if (entry.rank === 2) {
          cell.majorCount += 1;
          row.totalWanted += 1;
        } else if (entry.rank !== null && entry.rank < 5) {
          cell.otherRankedCount += 1;
          row.totalWanted += 1;
        }
        if (pct !== null && (cell.bestPct === null || pct > cell.bestPct)) {
          cell.bestPct = pct;
        }
        if ((entry.rank !== null && entry.rank < 5) || pct !== null) {
          cell.items.push({ name: item.name, rank: entry.rank, pct });
        }
      });
    });
  });

  return rows;
};

export const formatAgeShort = (at: number | null, nowMs: number): string => {
  if (at === null || !Number.isFinite(at)) return '—';
  const diff = Math.max(0, nowMs - at);
  const hours = Math.floor(diff / 3600000);
  if (hours < 1) return '<1h';
  if (hours < 48) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
};
