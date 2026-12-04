// [RoomFortyRecorder] Roster, Raid team: the changes a card can make, as ops
// for the shared team document (wave 3). Pure: every function reads the
// current data and returns the ops (one list = one undo step).
import {
  addChar,
  addPlayer,
  characterKey,
  charsOf,
  CollabOp,
  makeMain,
  newRosterId,
  removeChar,
  removePlayer,
  Role,
  ROLES,
  ROSTER_LIMITS,
  RosterChar,
  RosterData,
  setCharField,
  setPlayerField,
  CharStatus,
} from '../model';
import { classOfSpec, roleOfSpec } from '../classData';

export const NAME_MAX = 24;
export const REALM_MAX = 40;
export const NOTE_MAX = 120;

/** A character about to be added to a card. */
export type CharSeed = {
  name: string;
  realm: string;
  class: string;
  spec: number;
};

export const cleanText = (text: string, max: number): string =>
  // The server refuses control characters in names.
  [...text]
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code > 31 && !(code >= 127 && code <= 159);
    })
    .join('')
    .trim()
    .slice(0, max);

/** Characters that may be added: room left on the team. */
export const roomForChars = (data: RosterData, extra = 1): boolean =>
  Object.keys(data.chars).length + extra <= ROSTER_LIMITS.chars;

export const roomForPlayers = (data: RosterData, extra = 1): boolean =>
  Object.keys(data.players).length + extra <= ROSTER_LIMITS.players;

/** Is this character (name + realm) on the team already? Returns its id. */
export const findChar = (
  data: RosterData,
  name: string,
  realm: string,
): string | null => {
  const key = characterKey(name, realm);
  return (
    Object.entries(data.chars).find(
      ([, c]) => characterKey(c.name, c.realm) === key,
    )?.[0] ?? null
  );
};

/** The card a character is on already (name + realm), or null. */
export const ownerOf = (
  data: RosterData,
  name: string,
  realm: string,
): { cid: string; pid: string; playerName: string } | null => {
  const cid = findChar(data, name, realm);
  if (!cid) return null;
  const pid = data.chars[cid].player;
  return { cid, pid, playerName: data.players[pid]?.name ?? 'another player' };
};

/** Most characters a raider (no rosterEdit) may have on their own card (server cap). */
export const RAIDER_CHAR_CAP = 8;

/** The order value that puts a player last in their role group. */
export const nextOrder = (data: RosterData, role: Role): number =>
  Object.values(data.players)
    .filter((p) => p.role === role)
    .reduce((max, p) => Math.max(max, p.order), -1) + 1;

/**
 * The class and spec a seed ends with: the class follows the spec when only
 * the spec is known, and a spec of another class is dropped.
 */
export const normalizeSeed = (seed: CharSeed): CharSeed => {
  const name = cleanText(seed.name, NAME_MAX);
  const realm = cleanText(seed.realm, REALM_MAX);
  let { class: cls, spec } = seed;
  if (spec && !classOfSpec(spec)) spec = 0;
  if (spec && cls && classOfSpec(spec) !== cls) spec = 0;
  if (spec && !cls) cls = classOfSpec(spec);
  return { name, realm, class: cls, spec };
};

/** The role a list of seeds plays (the first with a known spec), or null. */
export const roleOfSeeds = (seeds: CharSeed[]): Role | null => {
  for (const s of seeds) {
    const role = s.spec ? roleOfSpec(s.spec) : null;
    if (role) return role;
  }
  return null;
};

export type NewCard = {
  name: string;
  role: Role;
  discordId: string | null;
  note?: string;
  /** Sort order in the role group (default: last). */
  order?: number;
  /** The first one is the main. */
  chars: CharSeed[];
};

/** A new player card with its characters (the first is the main). */
export const newCardOps = (
  data: RosterData,
  card: NewCard,
): { pid: string; ops: CollabOp[] } => {
  const pid = newRosterId('p');
  const ops: CollabOp[] = [
    ...addPlayer(pid, {
      name: cleanText(card.name, NAME_MAX) || 'Player',
      role: card.role,
      discordId: card.discordId,
      note: cleanText(card.note ?? '', NOTE_MAX),
      order: card.order ?? nextOrder(data, card.role),
    }),
  ];
  const seen = new Set<string>();
  let first = true;
  card.chars.forEach((raw) => {
    const seed = normalizeSeed(raw);
    const key = characterKey(seed.name, seed.realm);
    // Never send a character that is on a card already (the server refuses it).
    if (!seed.name || seen.has(key) || findChar(data, seed.name, seed.realm))
      return;
    seen.add(key);
    const char: RosterChar = {
      player: pid,
      name: seed.name,
      realm: seed.realm,
      class: seed.class,
      spec: seed.spec,
      status: first ? 'main' : 'alt',
    };
    first = false;
    ops.push(...addChar(newRosterId('h'), char));
  });
  return { pid, ops };
};

/** Add a character to a card; it is the main when the card has none. */
export const addCharOps = (
  data: RosterData,
  pid: string,
  raw: CharSeed,
): CollabOp[] => {
  const seed = normalizeSeed(raw);
  if (!seed.name || !data.players[pid] || findChar(data, seed.name, seed.realm))
    return [];
  const hasMain = charsOf(data, pid).some(([, c]) => c.status === 'main');
  return addChar(newRosterId('h'), {
    player: pid,
    name: seed.name,
    realm: seed.realm,
    class: seed.class,
    spec: seed.spec,
    status: hasMain ? 'alt' : 'main',
  });
};

/** The alt that takes over when the main goes (null when there is none). */
const successor = (
  data: RosterData,
  pid: string,
  leaving: string,
): string | null =>
  charsOf(data, pid).find(
    ([id, c]) => id !== leaving && c.status === 'alt',
  )?.[0] ?? null;

/**
 * Set a character's status. Main: the old main becomes an alt. Inactive or
 * alt on a main: the first alt becomes the main so the card keeps one.
 * Marking an inactive character active makes it the main if the card has none.
 */
export const setStatusOps = (
  data: RosterData,
  cid: string,
  status: CharStatus,
): CollabOp[] => {
  const char = data.chars[cid];
  if (!char || char.status === status) return [];
  if (status === 'main') return makeMain(data, cid);
  if (char.status === 'main') {
    const next = successor(data, char.player, cid);
    return [
      ...setCharField(cid, 'status', status),
      ...(next ? setCharField(next, 'status', 'main') : []),
    ];
  }
  if (status === 'alt' && char.status === 'inactive') {
    const hasMain = charsOf(data, char.player).some(
      ([, c]) => c.status === 'main',
    );
    if (!hasMain) return makeMain(data, cid);
  }
  return setCharField(cid, 'status', status);
};

/** Remove a character; its card's first alt becomes the main if it was one. */
export const removeCharOps = (data: RosterData, cid: string): CollabOp[] => {
  const char = data.chars[cid];
  if (!char) return [];
  const next =
    char.status === 'main' ? successor(data, char.player, cid) : null;
  return [
    ...removeChar(cid),
    ...(next ? setCharField(next, 'status', 'main') : []),
  ];
};

/** Change a character's class and spec together (the spec must fit the class). */
export const setSpecOps = (
  data: RosterData,
  cid: string,
  spec: number,
): CollabOp[] => {
  const char = data.chars[cid];
  if (!char) return [];
  const cls = classOfSpec(spec);
  return [
    ...(cls && cls !== char.class ? setCharField(cid, 'class', cls) : []),
    ...setCharField(cid, 'spec', spec),
  ];
};

export const setClassOps = (
  data: RosterData,
  cid: string,
  cls: string,
): CollabOp[] => {
  const char = data.chars[cid];
  if (!char || char.class === cls) return [];
  return [
    ...setCharField(cid, 'class', cls),
    // A spec of the old class no longer fits.
    ...(char.spec && classOfSpec(char.spec) !== cls
      ? setCharField(cid, 'spec', 0)
      : []),
  ];
};

/** The players of a role in display order (ids). */
export const roleGroup = (data: RosterData, role: Role): string[] =>
  Object.entries(data.players)
    .filter(([, p]) => p.role === role)
    .sort(([, a], [, b]) => a.order - b.order || a.name.localeCompare(b.name))
    .map(([id]) => id);

/** Move a card one place up (-1) or down (1) inside its role. */
export const moveOps = (
  data: RosterData,
  pid: string,
  direction: -1 | 1,
): CollabOp[] => {
  const player = data.players[pid];
  if (!player) return [];
  const ids = roleGroup(data, player.role);
  const at = ids.indexOf(pid);
  const to = at + direction;
  if (at < 0 || to < 0 || to >= ids.length) return [];
  [ids[at], ids[to]] = [ids[to], ids[at]];
  // Renumber the group so equal `order` values can't hide the move.
  return ids.flatMap((id, i) =>
    data.players[id].order === i ? [] : setPlayerField(id, 'order', i),
  );
};

/** Change a player's role; they go last in the new group. */
export const setRoleOps = (
  data: RosterData,
  pid: string,
  role: Role,
): CollabOp[] => {
  const player = data.players[pid];
  if (!player || player.role === role) return [];
  return [
    ...setPlayerField(pid, 'role', role),
    ...setPlayerField(pid, 'order', nextOrder(data, role)),
  ];
};

export const renameOps = (
  data: RosterData,
  pid: string,
  name: string,
): CollabOp[] => {
  const clean = cleanText(name, NAME_MAX);
  if (!clean || !data.players[pid] || data.players[pid].name === clean)
    return [];
  return setPlayerField(pid, 'name', clean);
};

export const noteOps = (
  data: RosterData,
  pid: string,
  note: string,
): CollabOp[] => {
  const clean = cleanText(note, NOTE_MAX);
  if (!data.players[pid] || data.players[pid].note === clean) return [];
  return setPlayerField(pid, 'note', clean);
};

export const linkMemberOps = (
  pid: string,
  discordId: string | null,
): CollabOp[] => setPlayerField(pid, 'discordId', discordId);

export const removePlayerOps = removePlayer;

export const isRole = (value: string): value is Role =>
  (ROLES as readonly string[]).includes(value);
