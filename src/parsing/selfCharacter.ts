import { leadingFields } from './PullLogFilter';

/**
 * [RoomFortyRecorder] Which character the person recording is playing, read
 * from the combat log: the unit that is theirs (AFFILIATION_MINE) and a
 * player (TYPE_PLAYER). No Electron dependencies so it can be tested on real
 * logs.
 */
export type SelfCharacter = {
  /** `Player-<server>-<hex>`. */
  guid: string;
  name: string;
  /** As the log writes it (spaces and hyphens already removed by the game). */
  realm: string;
  /** `US`, `EU`... or null when the log doesn't say (older log format). */
  region: string | null;
};

const AFFILIATION_MINE = 0x1;
const TYPE_PLAYER = 0x400;

const PLAYER_GUID = /^Player-\d+-[0-9A-Fa-f]+$/;
const HEX_FLAGS = /^0x[0-9A-Fa-f]{1,8}$/;
// Region tags the log appends to the realm (`Vutar-TwistingNether-EU`).
const REGION = /^[A-Z]{2}$/;

/**
 * Split `Name-Realm-Region` on the first and last hyphen. A character's name
 * never has a hyphen; a realm might, so everything between is the realm. The
 * last part only counts as a region when it looks like one (two capitals);
 * older logs write just `Name-Realm`.
 */
export const splitUnitName = (
  full: string,
): { name: string; realm: string; region: string | null } | null => {
  const first = full.indexOf('-');
  if (first <= 0) return null;
  const name = full.slice(0, first);
  const rest = full.slice(first + 1);
  const last = rest.lastIndexOf('-');
  if (last > 0 && REGION.test(rest.slice(last + 1))) {
    return { name, realm: rest.slice(0, last), region: rest.slice(last + 1) };
  }
  if (!rest) return null;
  return { name, realm: rest, region: null };
};

/** The recording player's character if this line's source is them, else undefined. */
export const selfFromLine = (line: string): SelfCharacter | undefined => {
  // Cheap check first: this runs on every line until a character is found.
  if (!line.includes(',Player-')) return undefined;
  const [, guid, unit, flagsText] = leadingFields(line, 4);
  if (!guid || !PLAYER_GUID.test(guid)) return undefined;
  if (!flagsText || !HEX_FLAGS.test(flagsText)) return undefined;
  const flags = Number.parseInt(flagsText, 16);
  if (!(flags & AFFILIATION_MINE) || !(flags & TYPE_PLAYER)) return undefined;
  const parts = unit ? splitUnitName(unit) : null;
  if (!parts) return undefined;
  return { guid, ...parts };
};
