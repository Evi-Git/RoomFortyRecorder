// [RoomFortyRecorder] Roster, Raid team: "Start from members" (wave 3): one
// card for every guild member who has linked characters, with the role of
// their newest spec. Pure: `planFromMembers` says what would be created (for
// the confirm), `opsOfPlan` makes the ops.
import {
  characterKey,
  CollabOp,
  Role,
  ROSTER_LIMITS,
  RosterData,
  SeenCharacter,
} from '../model';
import { roleOfSpec } from '../classData';
import { CharSeed, cleanText, NAME_MAX, newCardOps, nextOrder } from './ops';
import { Member, seedsOfMember } from './seen';

export type PlannedCard = {
  discordId: string;
  name: string;
  role: Role;
  /** The first is the main. */
  chars: CharSeed[];
};

export type MembersPlan = {
  cards: PlannedCard[];
  /** Members left out: nothing linked, or already on the team. */
  skipped: number;
  /** Linked characters left out because they are on a card already. */
  conflicts: { name: string; player: string }[];
  /** Cards or characters dropped because the team is full. */
  truncated: boolean;
};

/**
 * Who would be added. Members with no linked characters, and members who
 * already have a card, are skipped. Characters are the newest seen as the
 * main; the member's other characters seen in a pull come as alts (linked
 * characters never seen stay out: recordings link a lot of them).
 */
export const planFromMembers = (
  members: Member[],
  seen: SeenCharacter[],
  data: RosterData,
): MembersPlan => {
  const onTeam = new Set(
    Object.values(data.players)
      .map((p) => p.discordId)
      .filter((id): id is string => Boolean(id)),
  );
  const taken = new Set(
    Object.values(data.chars).map((c) => characterKey(c.name, c.realm)),
  );
  const cards: PlannedCard[] = [];
  let skipped = 0;
  const conflicts: MembersPlan['conflicts'] = [];
  let truncated = false;
  let players = Object.keys(data.players).length;
  let chars = Object.keys(data.chars).length;
  const ownerName = new Map(
    Object.values(data.chars).map((c) => [
      characterKey(c.name, c.realm),
      data.players[c.player]?.name ?? 'another player',
    ]),
  );
  const sorted = [...members].sort((a, b) =>
    a.userName.localeCompare(b.userName),
  );
  sorted.forEach((member) => {
    if (onTeam.has(member.discordId) || !member.characters.length) {
      skipped += 1;
      return;
    }
    const seeds = seedsOfMember(member, seen);
    const anySeen = seeds.some((s) => s.lastSeenAt > 0);
    const wanted = (
      anySeen ? seeds.filter((s) => s.lastSeenAt > 0) : seeds.slice(0, 1)
    )
      .filter((s) => {
        const key = characterKey(s.name, s.realm);
        if (!s.name) return false;
        if (!taken.has(key)) return true;
        conflicts.push({
          name: s.name,
          player: ownerName.get(key) ?? 'another card',
        });
        return false;
      })
      .map(
        (s): CharSeed => ({
          name: s.name,
          realm: s.realm,
          class: s.class,
          spec: s.spec,
        }),
      );
    if (!wanted.length) {
      skipped += 1;
      return;
    }
    if (players + 1 > ROSTER_LIMITS.players) {
      truncated = true;
      return;
    }
    const room = ROSTER_LIMITS.chars - chars;
    if (room < 1) {
      truncated = true;
      return;
    }
    const chosen = wanted.slice(0, room);
    if (chosen.length < wanted.length) truncated = true;
    const cardName =
      cleanText(member.userName || chosen[0].name, NAME_MAX) || chosen[0].name;
    chosen.forEach((s) => {
      taken.add(characterKey(s.name, s.realm));
      ownerName.set(characterKey(s.name, s.realm), cardName);
    });
    players += 1;
    chars += chosen.length;
    const main = chosen[0];
    cards.push({
      discordId: member.discordId,
      name: cleanText(member.userName || main.name, NAME_MAX) || main.name,
      role: (main.spec ? roleOfSpec(main.spec) : null) ?? 'ranged',
      chars: chosen,
    });
  });
  return { cards, skipped, truncated, conflicts };
};

/** Characters in a plan. */
export const planCharCount = (plan: MembersPlan): number =>
  plan.cards.reduce((n, c) => n + c.chars.length, 0);

/** One batch of ops that creates every planned card. */
export const opsOfPlan = (data: RosterData, plan: MembersPlan): CollabOp[] => {
  // Each card goes last in its role, after the ones made before it.
  const next = new Map<Role, number>();
  return plan.cards.flatMap((card) => {
    const order = next.get(card.role) ?? nextOrder(data, card.role);
    next.set(card.role, order + 1);
    return newCardOps(data, { ...card, order }).ops;
  });
};
