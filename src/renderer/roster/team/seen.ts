// [RoomFortyRecorder] Roster, Raid team: characters seen in our pulls and the
// ones members have linked, as suggestions for "Add character" and as the
// seeds of a new card (wave 3). Pure.
import { characterKey, RosterData, SeenCharacter } from '../model';
import { CharSeed, findChar } from './ops';

export type LinkedChar = { name: string; realm?: string };

export type Member = {
  discordId: string;
  userName: string;
  characters: LinkedChar[];
};

/** Lower-case without accents, for matching what a person types. */
export const fold = (text: string): string =>
  text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const seenIndex = (seen: SeenCharacter[]) => {
  const byKey = new Map<string, SeenCharacter>();
  const byName = new Map<string, SeenCharacter[]>();
  seen.forEach((s) => {
    byKey.set(characterKey(s.name, s.realm), s);
    const name = fold(s.name);
    byName.set(name, [...(byName.get(name) ?? []), s]);
  });
  return { byKey, byName };
};

/**
 * The seen entry for a linked character: the same name and realm, else (no
 * realm known) the only seen character with that name.
 */
export const seenFor = (
  linked: LinkedChar,
  seen: SeenCharacter[],
): SeenCharacter | null => {
  const { byKey, byName } = seenIndex(seen);
  const hit = byKey.get(characterKey(linked.name, linked.realm ?? ''));
  if (hit) return hit;
  if (!linked.realm) {
    const same = byName.get(fold(linked.name)) ?? [];
    if (same.length === 1) return same[0];
  }
  return null;
};

/** A character to add, from a linked one (class and spec from what was seen). */
export const seedOf = (
  linked: LinkedChar,
  seen: SeenCharacter[],
): CharSeed & { lastSeenAt: number } => {
  const hit = seenFor(linked, seen);
  return {
    name: linked.name,
    realm: linked.realm || hit?.realm || '',
    class: hit?.class ?? '',
    spec: hit?.specId ?? 0,
    lastSeenAt: hit?.lastSeenAt ?? 0,
  };
};

/**
 * A member's linked characters as seeds, the main first: the one seen in a
 * pull most recently, else the first linked.
 */
export const seedsOfMember = (
  member: Pick<Member, 'characters'>,
  seen: SeenCharacter[],
): (CharSeed & { lastSeenAt: number })[] => {
  const seeds = member.characters.map((c) => seedOf(c, seen));
  const best = seeds.reduce(
    (at, s, i) => (s.lastSeenAt > seeds[at].lastSeenAt ? i : at),
    0,
  );
  return seeds.length
    ? [seeds[best], ...seeds.filter((_, i) => i !== best)]
    : [];
};

export const SUGGESTION_LIMIT = 8;

/**
 * Seen characters (and the guild's members) that match what is typed (name
 * or realm contains it), not on the team yet. Characters of the card's own
 * member come first, then the newest seen, then the highest level. Nothing
 * typed: the newest.
 */
export const suggestions = (
  seen: SeenCharacter[],
  data: RosterData,
  typed: string,
  memberId: string | null,
  limit = SUGGESTION_LIMIT,
): SeenCharacter[] => {
  const q = fold(typed.trim());
  const onTeamNames = new Set(
    Object.values(data.chars).map((c) => fold(c.name)),
  );
  // On the team with no realm: a suggestion of that name (now with a realm,
  // from the guild) is most likely the same character.
  const realmlessNames = new Set(
    Object.values(data.chars)
      .filter((c) => !c.realm)
      .map((c) => fold(c.name)),
  );
  return seen
    .filter(
      (s) =>
        !findChar(data, s.name, s.realm) &&
        // Seen without a realm: the same name on the team is the same character.
        !(!s.realm && onTeamNames.has(fold(s.name))) &&
        !realmlessNames.has(fold(s.name)) &&
        (!q || fold(s.name).includes(q) || fold(s.realm).includes(q)),
    )
    .sort((a, b) => {
      const mine = (s: SeenCharacter) =>
        memberId && s.member?.discordId === memberId ? 1 : 0;
      const starts = (s: SeenCharacter) =>
        q && fold(s.name).startsWith(q) ? 1 : 0;
      return (
        mine(b) - mine(a) ||
        starts(b) - starts(a) ||
        b.lastSeenAt - a.lastSeenAt ||
        (b.level ?? 0) - (a.level ?? 0) ||
        a.name.localeCompare(b.name)
      );
    })
    .slice(0, limit);
};

export const seedOfSeen = (s: SeenCharacter): CharSeed => ({
  name: s.name,
  realm: s.realm,
  class: s.class,
  spec: s.specId,
});
