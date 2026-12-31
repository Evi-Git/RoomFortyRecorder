// [RoomFortyRecorder] Pure helper for the Home "My loot" card (wave 5):
// my sim ages per content and top 3 upgrades from the season's loot table
// (using the next raid night's difficulty when scheduled).
import {
  CONTENTS,
  DIFFICULTY_CONTENT,
  LootContent,
  LootTable,
  simKey,
  SimRecord,
} from '../loot/model';
import type { RosterData } from '../roster/model';

export type MyLootUpgrade = {
  itemId: number;
  itemName: string;
  bossName: string;
  gain: number;
  pct: number;
};

export type MyLootSummary = {
  charName: string | null;
  content: LootContent;
  simAges: Record<LootContent, number | null>;
  topUpgrades: MyLootUpgrade[];
};

/**
 * Derive my sim ages per content and top 3 upgrades from the season's loot table
 * (using the next raid night's difficulty when scheduled) for the first character
 * on my roster card (main spec, ST — no silent fallback to off-spec sims).
 */
export const deriveMyLoot = ({
  cids,
  team,
  simsByCid,
  table,
  nextDifficultyId,
  isOld = () => false,
}: {
  cids: readonly string[];
  team: RosterData;
  simsByCid: Record<string, Record<string, SimRecord>>;
  table: LootTable | null;
  nextDifficultyId: number | null;
  /** A sim from an earlier season: its age still shows, its gains don't. */
  isOld?: (simmedAt: number) => boolean;
}): MyLootSummary => {
  const cid = cids[0] ?? null;
  const char = cid ? team.chars[cid] : undefined;
  const charSims = cid ? simsByCid[cid] : undefined;

  const simAges: Record<LootContent, number | null> = {
    'raid-myth': null,
    'raid-heroic': null,
    mplus: null,
  };
  if (charSims) {
    Object.values(charSims).forEach((rec) => {
      if (!CONTENTS.includes(rec.content)) return;
      const cur = simAges[rec.content];
      if (cur === null || rec.simmedAt > cur)
        simAges[rec.content] = rec.simmedAt;
    });
  }

  const preferredContent: LootContent =
    (nextDifficultyId ? DIFFICULTY_CONTENT[nextDifficultyId] : undefined) ??
    'raid-myth';

  const pickSim = (content: LootContent): SimRecord | null => {
    if (!charSims || !char?.spec) return null;
    const sim = charSims[simKey({ content, specId: char.spec, targets: 'st' })];
    return sim && !isOld(sim.simmedAt) ? sim : null;
  };

  let chosenContent: LootContent = preferredContent;
  let sim = pickSim(preferredContent);
  if (!sim && preferredContent !== 'raid-myth') {
    sim = pickSim('raid-myth');
    if (sim) chosenContent = 'raid-myth';
  }
  if (!sim && preferredContent !== 'raid-heroic') {
    sim = pickSim('raid-heroic');
    if (sim) chosenContent = 'raid-heroic';
  }

  const itemInfo = new Map<number, { name: string; bossName: string }>();
  (table?.raids ?? []).forEach((raid) => {
    raid.bosses.forEach((boss) => {
      (boss.items ?? []).forEach((it) => {
        if (!itemInfo.has(it.id)) {
          itemInfo.set(it.id, { name: it.name, bossName: boss.name });
        }
      });
    });
  });

  const upgrades: MyLootUpgrade[] = [];
  if (sim) {
    Object.entries(sim.items ?? {}).forEach(([idStr, it]) => {
      if (it.gain <= 0 || it.pct <= 0) return;
      const itemId = Number(idStr);
      const info = itemInfo.get(itemId);
      // Only include bosses from the season's raids when the loot table is loaded.
      if (itemInfo.size > 0 && !info) return;
      upgrades.push({
        itemId,
        itemName: info?.name ?? `Item #${itemId}`,
        bossName: info?.bossName ?? 'Raid drop',
        gain: it.gain,
        pct: it.pct,
      });
    });
  }
  upgrades.sort((a, b) => b.pct - a.pct || b.gain - a.gain);

  return {
    charName: char?.name ?? null,
    content: chosenContent,
    simAges,
    topUpgrades: upgrades.slice(0, 3),
  };
};
