// [RoomFortyRecorder] Roster, Raid team: the overview's numbers (wave 3):
// role counts, classes, armor, raid buffs, utility, item level and who is
// under the team's gear floor. Pure; inactive characters are never counted.
import {
  Armor,
  buffCoverage,
  CLASS_INFO,
  CLASS_TOKENS,
  ClassToken,
  classOfSpec,
  isClassToken,
  RAID_BUFFS,
  RaidBuff,
  roleOfSpec,
  Utility,
  UTILITIES,
} from '../classData';
import {
  characterKey,
  Role,
  ROLES,
  RosterChar,
  RosterData,
} from '../model';

export type TeamFilter = 'mains' | 'alts' | 'all';
export const TEAM_FILTERS: { key: TeamFilter; label: string }[] = [
  { key: 'mains', label: 'Mains' },
  { key: 'alts', label: 'Alts' },
  { key: 'all', label: 'All' },
];

export const isTeamFilter = (v: unknown): v is TeamFilter =>
  v === 'mains' || v === 'alts' || v === 'all';

/** The characters the overview counts: not inactive, and what the filter says. */
export const countedChars = (
  data: RosterData,
  filter: TeamFilter,
): [string, RosterChar][] =>
  Object.entries(data.chars).filter(([, c]) => {
    if (!data.players[c.player] || c.status === 'inactive') return false;
    if (filter === 'mains') return c.status === 'main';
    if (filter === 'alts') return c.status === 'alt';
    return true;
  });

/** Class token of a character (its own, else its spec's), or ''. */
export const classTokenOf = (c: Pick<RosterChar, 'class' | 'spec'>): string =>
  c.class || classOfSpec(c.spec);

/** Role of a character: its spec's, else the role of its player's card. */
export const roleOfChar = (data: RosterData, c: RosterChar): Role =>
  (c.spec ? roleOfSpec(c.spec) : null) ?? data.players[c.player]?.role ?? 'ranged';

export type BuffRow = {
  buff: RaidBuff;
  /** Names of the characters that bring it. */
  from: string[];
};

export type UtilityRow = {
  utility: Utility;
  count: number;
  from: string[];
};

export type Overview = {
  counted: number;
  roles: Record<Role, number>;
  classes: Record<ClassToken, number>;
  armor: Record<Armor, number>;
  /** Counted characters with no class known. */
  unknownClass: number;
  buffs: BuffRow[];
  missingBuffs: RaidBuff[];
  utilities: UtilityRow[];
  /** Average item level of the counted characters that have one, or null. */
  ilvl: number | null;
  ilvlKnown: number;
  /** Counted characters below the gear floor (item level known). */
  under: { name: string; ilvl: number }[];
  gearFloor: number;
};

const emptyCounts = <K extends string>(keys: readonly K[]) =>
  Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>;

/**
 * `ilvlByKey`: item level by `characterKey(name, realm)` from the team
 * report (absent or null = unknown).
 */
export const computeOverview = (
  data: RosterData,
  filter: TeamFilter,
  ilvlByKey: ReadonlyMap<string, number | null>,
): Overview => {
  const chars = countedChars(data, filter).map(([, c]) => c);
  const roles = emptyCounts(ROLES);
  const classes = emptyCounts(CLASS_TOKENS);
  const armor = emptyCounts<Armor>(['plate', 'mail', 'leather', 'cloth']);
  let unknownClass = 0;
  const byClass = new Map<string, string[]>();
  chars.forEach((c) => {
    roles[roleOfChar(data, c)] += 1;
    const token = classTokenOf(c);
    if (isClassToken(token)) {
      classes[token] += 1;
      armor[CLASS_INFO[token].armor] += 1;
      byClass.set(token, [...(byClass.get(token) ?? []), c.name]);
    } else unknownClass += 1;
  });
  const namesOf = (tokens: string[]) =>
    tokens.flatMap((t) => byClass.get(t) ?? []);
  const { missing } = buffCoverage(
    chars.map(classTokenOf).filter((t) => t),
  );
  const buffs = RAID_BUFFS.map((buff) => ({
    buff,
    from: namesOf(buff.classes),
  }));
  const utilities = UTILITIES.map((utility) => {
    const from = namesOf(utility.classes);
    return { utility, count: from.length, from };
  });
  const levels = chars.flatMap((c) => {
    const ilvl = ilvlByKey.get(characterKey(c.name, c.realm));
    return typeof ilvl === 'number' && ilvl > 0 ? [{ name: c.name, ilvl }] : [];
  });
  const gearFloor = data.settings.gearFloor ?? 0;
  return {
    counted: chars.length,
    roles,
    classes,
    armor,
    unknownClass,
    buffs,
    missingBuffs: missing,
    utilities,
    ilvl: levels.length
      ? Math.round(levels.reduce((n, l) => n + l.ilvl, 0) / levels.length)
      : null,
    ilvlKnown: levels.length,
    under: gearFloor
      ? levels.filter((l) => l.ilvl < gearFloor).sort((a, b) => a.ilvl - b.ilvl)
      : [],
    gearFloor,
  };
};

/** Item levels by character key from the team report's characters. */
export const ilvlMap = (
  characters: { key: string; ilvl: number | null }[] | undefined,
): Map<string, number | null> =>
  new Map((characters ?? []).map((c) => [c.key, c.ilvl]));
