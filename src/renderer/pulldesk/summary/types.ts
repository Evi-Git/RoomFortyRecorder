import type { PrepSummary } from '../../Consumables';

export type Cause = { name: string; count: number; spellId?: number | null };

export type Raider = {
  name: string;
  role: string;
  /** Present on servers from 1.9.151; without it the name stays plain. */
  specId?: number;
  pulls: number;
  deaths: number;
  earlyDeaths: number;
  firstDeaths: number;
  planChecked: number;
  planMissed: number;
  planOff: number;
  avoidableHits: number;
  avoidableDamage: number;
  defensives: number;
  potions: number;
  healthstones: number;
  earlyDeathCauses: Record<string, number>;
};

export type AvoidableRow = {
  name: string;
  spellIds: number[];
  hits: number;
  damage: number;
  deaths: number;
  pulls: number;
  raidersHit: number;
  raiders: {
    name: string;
    hits: number;
    damage: number;
    deaths: number;
    // Indexes of the pulls they were hit in (newer servers).
    pulls?: number[];
  }[];
};

export type PullRow = {
  id: string;
  night: string;
  pullNumber: number;
  totalPullNumber?: number;
  result: 'kill' | 'wipe' | string;
  bossPercent: number | null;
  duration: number;
  reset?: boolean;
  deaths: number | null;
  cause: string | null;
  source?: 'app' | 'wcl';
};

export type BossNight = {
  encounterId: number;
  encounterName: string;
  difficultyId: number;
  pulls: number;
  kills: number;
  bestPercent: number | null;
  medianPercent: number | null;
  combatSeconds: number;
  longestPull: number | null;
  causes: Cause[];
  raiders: Raider[];
  pullsList: PullRow[];
  spellIds?: Record<string, number>;
  avoidable?: AvoidableRow[];
  consumables?: PrepSummary | null;
};

export type NightIndex = {
  night: string;
  bosses: {
    encounterId: number;
    encounterName: string;
    difficultyId: number;
    pulls: number;
    kills: number;
    firstKillAt?: number;
  }[];
};

export type Progression = {
  encounterId: number;
  encounterName: string;
  difficultyId: number;
  pulls: number;
  kills: number;
  nights: {
    night: string;
    pulls: number;
    kills: number;
    bestPercent: number | null;
    medianPercent: number | null;
    combatSeconds: number;
    topCause: Cause | null;
    causes: Cause[];
  }[];
  series: {
    n: number;
    night: string;
    percent: number | null;
    kill: boolean;
    id: string;
    source?: 'app' | 'wcl';
  }[];
  firstKill: { pull: number; night: string } | null;
  causes: Cause[];
  spellIds?: Record<string, number>;
  avoidable?: AvoidableRow[];
  consumables?: PrepSummary | null;
  raiders: Raider[];
  trend: {
    name: string;
    role: string;
    specId?: number;
    nights: Record<
      string,
      { pulls: number; earlyDeaths: number; rate: number }
    >;
  }[];
};
