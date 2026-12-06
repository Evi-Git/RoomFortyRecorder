// [RoomFortyRecorder] Display-only sim gain calculation for Roster Setups
// (wave 5, D7, docs/Loot.md "Setups chips"):
// Per seat: sum of positive `pct` from that boss's drops for the setup's
// difficulty content (16 -> raid-myth, 15 -> raid-heroic), the seat's
// character, main spec, ST. Boss total = sum over seated players.
import {
  DIFFICULTY_CONTENT,
  LootTable,
  simKey,
  SimRecord,
} from '../../loot/model';
import type { RosterData, SetupData } from '../model';
import { activePlayerIds, playedCharId, seatOf } from './setupModel';

export type SeatSimItem = {
  itemId: number;
  name: string;
  gain: number;
  pct: number;
};

export type SeatSimGain = {
  totalPct: number;
  items: SeatSimItem[];
};

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Sum of positive `pct` gains on a boss for one character (main spec, ST,
 * setup difficulty content). Returns null when the difficulty has no tracked
 * raid content (e.g. Normal) or no matching sim exists.
 */
export const seatBossSimGain = (
  simsByCid: Record<string, Record<string, SimRecord>> | null | undefined,
  cid: string | null,
  mainSpecId: number,
  difficultyId: number,
  encounterId: string,
  table: LootTable | null | undefined,
): SeatSimGain | null => {
  const content = DIFFICULTY_CONTENT[difficultyId];
  if (!content || !cid || !mainSpecId || !simsByCid) return null;

  const charSims = simsByCid[cid];
  if (!charSims) return null;
  const sim = charSims[simKey({ content, specId: mainSpecId, targets: 'st' })];
  if (!sim) return null;

  const encNum = Number(encounterId);
  const journalIdsForBoss = new Set<number>();
  const itemNames = new Map<number, string>();
  (table?.raids ?? []).forEach((raid) => {
    raid.bosses.forEach((boss) => {
      if (boss.encounterId === encNum) journalIdsForBoss.add(boss.journalId);
      (boss.items ?? []).forEach((it) => itemNames.set(it.id, it.name));
    });
  });

  const items: SeatSimItem[] = [];
  let total = 0;
  Object.entries(sim.items ?? {}).forEach(([idStr, it]) => {
    if (it.pct <= 0) return;
    const matchesBoss =
      it.encounterId === encNum ||
      (it.journalEncounterId !== null &&
        journalIdsForBoss.has(it.journalEncounterId));
    if (!matchesBoss) return;
    const itemId = Number(idStr);
    items.push({
      itemId,
      name: itemNames.get(itemId) ?? `Item #${itemId}`,
      gain: it.gain,
      pct: it.pct,
    });
    total += it.pct;
  });

  items.sort((a, b) => b.pct - a.pct || a.name.localeCompare(b.name));
  return { totalPct: round2(total), items };
};

/** Sum of positive `pct` gains across all seated (`seat.in`) players on a boss. */
export const bossTotalSimGain = (
  setup: SetupData,
  team: RosterData,
  encounterId: string,
  difficultyId: number,
  simsByCid: Record<string, Record<string, SimRecord>> | null | undefined,
  table: LootTable | null | undefined,
): number => {
  if (!DIFFICULTY_CONTENT[difficultyId] || !simsByCid) return 0;
  let sum = 0;
  activePlayerIds(team).forEach((pid) => {
    const seat = seatOf(setup, encounterId, pid);
    if (!seat.in) return;
    const cid = playedCharId(team, pid, seat);
    const char = cid ? team.chars[cid] : undefined;
    if (!cid || !char) return;
    const gain = seatBossSimGain(
      simsByCid,
      cid,
      char.spec,
      difficultyId,
      encounterId,
      table,
    );
    if (gain) sum += gain.totalPct;
  });
  return round2(sum);
};
