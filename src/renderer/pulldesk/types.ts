import type { Prep } from '../Consumables';

export type PlanStatus = 'ontime' | 'late' | 'early' | 'missed' | 'dead';

export type PullSummary = {
  id: string;
  encounterId: number;
  encounterName: string;
  difficultyId: number;
  night: string;
  pullNumber: number;
  totalPullNumber: number;
  reset?: boolean;
  createdAt: number;
  startedAt: number | null;
  uploadedBy: string | null;
  status: string;
  result: 'kill' | 'wipe';
  duration: number;
  bossPercent: number | null;
  deaths: number | null;
  wipeText: string | null;
  plan: Record<PlanStatus, number> | null;
  avoidableHits: number | null;
  error: string | null;
};

export type Hit = {
  t: number;
  spellId: number;
  spellName: string;
  source: string;
  amount: number;
  overkill: number;
};

export type DefensiveKind =
  | 'personal'
  | 'immunity'
  | 'external'
  | 'raid'
  | 'potion'
  | 'healthstone'
  | 'combatPotion';

export type Available = {
  ability: string;
  kind: DefensiveKind;
  status: 'ready' | 'cooldown';
  readyIn: number;
  lastUsed: number | null;
  usedCount: number;
};

export type Defensives = {
  players: {
    name: string;
    role: string;
    specId: number;
    diedAt: number | null;
    personal: number;
    external: number;
    raid: number;
    potions: number;
    healthstones: number;
    uses: {
      t: number;
      ability: string;
      kind: DefensiveKind;
      target?: string;
    }[];
  }[];
  raid: { t: number; name: string; ability: string }[];
  warlockInRaid: boolean;
};

export type Report = {
  prep?: Prep | null;
  id: string;
  encounterId: number;
  encounterName: string;
  difficultyId: number;
  difficulty: string;
  result: 'kill' | 'wipe';
  duration: number;
  bossPercent: number | null;
  bossHpCurve: [number, number][];
  roster: { guid: string; name: string; specId: number; role: string }[];
  deaths: {
    t: number;
    name: string;
    role: string;
    killingBlow: Omit<Hit, 't'> | null;
    lastHits: Hit[];
    // Reports from 1.8.11 on.
    available?: Available[];
  }[];
  defensives?: Defensives;
  wipe: { text: string } | null;
  plan: {
    parsed: number;
    phaseSkipped: number;
    unmatched: number;
    missingNames?: string[];
    noteEncounterId?: number | null;
    /** That boss's name, when the guild has pulled it (server 1.9.188+). */
    noteEncounterName?: string | null;
    // What the check used: that week's cooldown plan, or the boss note
    // (missing on older reports: the note). planId/planVersion only with a plan.
    source?: 'plan' | 'note';
    planId?: string | null;
    planVersion?: number | null;
    items: {
      t: number;
      name: string;
      spellId: number;
      spellName: string | null;
      status: PlanStatus;
      delta: number | null;
      // Missed only: the closest cast of that spell anywhere in the pull.
      nearest?: number | null;
    }[];
    summary: Record<PlanStatus, number>;
  };
  avoidable: {
    name: string;
    hits: number;
    damage: number;
    bySpell: Record<string, number>;
    // Reports from 1.8.5 on; older ones only have bySpell counts.
    spells?: {
      spellId: number;
      spellName: string | null;
      hits: number;
      damage: number;
      // 1.9.8+: when each hit landed; ticks within 5 s are one moment
      // (t = first tick, end = last tick).
      times?: { t: number; end?: number; hits: number; damage: number }[];
    }[];
  }[];
  spellNames?: Record<string, string | null>;
  pullNumber: number;
  totalPullNumber: number;
  reset?: boolean;
  startedAt: number | null;
  uploadedBy: string | null;
};

export type BossSettings = {
  encounterId: number;
  note: string;
  noteUpdatedAt: number | null;
  noteUpdatedBy: string | null;
  avoidable: { id: number; name: string | null }[];
  channelId: string;
  effectiveChannelId: string;
  /** The server default channel's name (no "#"), when Discord says; '' when this boss has its own channel. */
  effectiveChannelName?: string;
};

export type Response<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; signedOut?: boolean };

export type Section =
  | 'deaths'
  | 'meters'
  | 'defensives'
  | 'plan'
  | 'avoidable'
  | 'consumables';

export type View =
  | 'pulls'
  | 'night'
  | 'progression'
  | 'reclears'
  | 'compare'
  | 'journal';

export type FindVideo = (
  name?: string,
) => import('main/types').RendererVideo | undefined;

export type WatchVideo = (
  video: import('main/types').RendererVideo,
  seconds: number,
  lead?: number,
) => void;
