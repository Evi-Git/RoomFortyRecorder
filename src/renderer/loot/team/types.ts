// [RoomFortyRecorder] Types for GET /loot/overview (mirrors docs/Loot.md "Overview").
import type { LootContent, LootKind, LootSeason, WishRank } from '../model';

export type OverviewGain = {
  gain: number;
  pct: number;
  ilvl: number | null;
  /** A token: the sim is of another boss's drop that gives the same piece. */
  otherBoss?: true;
};

export type OverviewChar = {
  cid: string;
  name: string;
  realm: string;
  class: string;
  spec: number;
  status: string;
  simAge: Record<LootContent, number | null>;
  rankedCount: number;
  gotCount: number;
  lootCount: number;
  lootByKind: Partial<Record<LootKind, number>>;
  bonusCount: number;
  personalCount: number;
  want: Record<string, 'heroic' | 'mythic' | 'both'>;
};

export type OverviewPlayer = {
  pid: string;
  name: string;
  role: string;
  order: number;
  chars: OverviewChar[];
};

export type OverviewItemEntry = {
  pid: string;
  playerName: string;
  cid: string;
  charName: string;
  class: string;
  spec: number;
  rank: WishRank | null;
  note: string;
  wishSpec: number | null;
  got: boolean;
  gotAt: number | null;
  gains: {
    'raid-myth': OverviewGain | null;
    'raid-heroic': OverviewGain | null;
  };
};

export type OverviewBossItem = {
  id: number;
  name: string;
  slot: string;
  quality: string;
  icon: string | null;
  entries: OverviewItemEntry[];
};

export type OverviewBoss = {
  raidId: number;
  raidName: string;
  journalId: number;
  encounterId: number | null;
  name: string;
  items: OverviewBossItem[];
};

export type LootOverview = {
  season: (LootSeason & { id: string }) | null;
  builtAt: number;
  players: OverviewPlayer[];
  bosses: OverviewBoss[];
};
