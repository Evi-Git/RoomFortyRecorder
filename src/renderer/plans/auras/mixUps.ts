// [RoomFortyRecorder] Which other debuffs a picture also lights up for. The game
// doesn't let an addon pick a boss debuff on a raider by its ID, so a picture
// goes by traits (`look`). This compares them with what our pulls saw. Pure.
//
// The game's check (Blizzard_AuraContainerUtil.lua, DoesAuraPassCandidateFilters):
// "at most N seconds" is the debuff's whole length, N included, and one without
// an end never passes it.
import { AuraRule, Debuff, DIFFS, Look, PICTURE_LIMITS } from './model';

/** One boss's debuffs for each difficulty we have pulled. */
export type SeenDebuffs = ReadonlyMap<number, readonly Debuff[]>;

export type MixUps = {
  /** The other debuffs short enough, by name. */
  also: string[];
  /** The ones whose length our pulls don't tell. */
  unsure: string[];
  /**
   * The rule's own debuff by its length: 'yes', or 'no' (too long), where it was
   * seen; 'partly' when it is too long on some difficulties only; 'unsure' when
   * our pulls don't tell.
   */
  own: 'yes' | 'partly' | 'no' | 'unsure';
  /** There are pulls to compare with. */
  compared: boolean;
};

/** The times in a log are this close to the real ones, in seconds. */
const SLACK = 0.3;
/** With a length of its own, a debuff mostly lasts as long as the longest one. */
const STEADY = 0.5;

const fits = (d: Debuff, maxDur: number | undefined) => {
  if (maxDur === undefined) return 'yes';
  if (!d.seconds) return 'unsure';
  // With a length of its own, a longer one is only a late line in the log.
  const length = d.seconds - d.typical <= STEADY ? d.typical : d.seconds;
  if (length <= maxDur + SLACK) return 'yes';
  // Renewed while it was on: each one may be shorter than the time we saw.
  return d.refreshed ? 'unsure' : 'no';
};

const listsFor = (rule: Pick<AuraRule, 'diffs'>, seen: SeenDebuffs) =>
  (rule.diffs ?? [...DIFFS]).map((d) => seen.get(d) ?? []);

/** Looked up for each difficulty on its own: a debuff can be shorter on one. */
export const mixUps = (rule: AuraRule, seen: SeenDebuffs): MixUps => {
  const maxDur = rule.look?.maxDur;
  const found = new Map<number, { label: string; sure: boolean }>();
  const mine = new Set<string>();
  const lists = listsFor(rule, seen);
  for (const d of lists.flat()) {
    const fit = fits(d, maxDur);
    if (d.id === rule.spellId) mine.add(fit);
    else if (fit !== 'no' && !(rule.unit === 'cotank' && d.tanks === 0)) {
      found.set(d.id, {
        label: d.name === rule.name ? `${d.name} (${d.id})` : d.name,
        sure: fit === 'yes' || !!found.get(d.id)?.sure,
      });
    }
  }
  const named = (sure: boolean) => [
    ...new Set(
      [...found.values()].filter((f) => f.sure === sure).map((f) => f.label),
    ),
  ];
  const also = named(true);
  let own: MixUps['own'] = 'unsure';
  if (mine.has('no')) own = mine.size > 1 ? 'partly' : 'no';
  else if (mine.has('yes') && mine.size === 1) own = 'yes';
  return {
    also,
    unsure: named(false).filter((name) => !also.includes(name)),
    own,
    compared: lists.some((list) => list.length > 0),
  };
};

/** What the card says about them, all by name. `seen` null: a rule for every boss. */
export const mixUpText = (rule: AuraRule, seen: SeenDebuffs | null) => {
  if (!seen) return "On every boss, so we can't list what else it shows for.";
  const { also, unsure, own, compared } = mixUps(rule, seen);
  if (!compared)
    return "No debuffs seen yet on this rule's difficulties, so we can't say what else it shows for.";
  // Our logs hold neither trait, so with one of them set nothing is certain.
  const { dispel, boss } = rule.look ?? {};
  const kind = [dispel, boss && 'boss'].filter(Boolean).join(' ');
  if (!also.length && !unsure.length) {
    if (own === 'no') return 'No debuff our pulls saw fits these.';
    if (own === 'yes' && !kind)
      return 'Only this one, as far as our pulls show.';
    return [
      'Nothing else, as far as our pulls show.',
      kind && `Our logs don't say if this one is a ${kind} debuff.`,
    ]
      .filter(Boolean)
      .join(' ');
  }
  return [
    also.length &&
      `${kind ? 'May also show' : 'Also shows'} for: ${also.join(', ')}.`,
    unsure.length &&
      `Length not known, so maybe also for: ${unsure.join(', ')}.`,
    kind && `Our logs don't say which of them are ${kind} debuffs.`,
  ]
    .filter(Boolean)
    .join(' ');
};

/**
 * A debuff's own length in our pulls. `steady`: it ended after the same time
 * again and again, so that is its real length. Otherwise it was dispelled or
 * soaked at times, or has no length at all and goes when the boss says so. One
 * that was renewed while it was on is never `steady`: each is shorter than what
 * we saw.
 */
const lengthOf = (
  rule: Pick<AuraRule, 'spellId' | 'diffs'>,
  seen: SeenDebuffs,
) => {
  const same = listsFor(rule, seen)
    .flat()
    .filter((d) => d.id === rule.spellId);
  const longest = Math.max(0, ...same.map((d) => d.seconds));
  const mostly = Math.max(0, ...same.map((d) => d.typical));
  const often =
    same.length > 1 || same.some((d) => d.pulls > 1 || d.people > 1);
  const renewed = same.some((d) => d.refreshed);
  return {
    longest,
    mostly,
    renewed,
    steady: longest > 0 && often && !renewed && longest - mostly <= STEADY,
  };
};

/**
 * What a new picture goes by: the length our pulls saw, if it is a real one (a
 * debuff without a length never passes "at most"). Not "boss debuffs only" on
 * top: one from an add or the ground may not count as such, and would never
 * show. Without a length, that is all there is.
 */
export const firstLook = (
  rule: Pick<AuraRule, 'spellId' | 'diffs'>,
  seen: SeenDebuffs | null,
): Look => {
  const { mostly, steady } = lengthOf(rule, seen ?? new Map());
  const [min, max] = PICTURE_LIMITS.maxDur;
  const maxDur = Math.max(min, Math.ceil(mostly - SLACK));
  return steady && maxDur <= max ? { maxDur } : { boss: true };
};

/** What our pulls say about the debuff's own length, for under the boxes. */
export const lengthHint = (rule: AuraRule, seen: SeenDebuffs) => {
  const { longest, mostly, renewed, steady } = lengthOf(rule, seen);
  // The boss may also end one without a length after the same time again and again.
  if (steady)
    return `Our pulls saw it last ${mostly} s. If its tooltip has no length, leave the length empty.`;
  return [
    longest
      ? `Our pulls saw it last up to ${longest} s, mostly ${mostly} s.`
      : "Our pulls don't tell how long it lasts.",
    longest > 0 &&
      renewed &&
      'It was renewed while it was on, so each one may be shorter.',
    'Use the length in its tooltip. If it has no length, leave the length empty.',
  ]
    .filter(Boolean)
    .join(' ');
};
