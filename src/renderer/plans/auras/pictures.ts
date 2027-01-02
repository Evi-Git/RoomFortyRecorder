// [RoomFortyRecorder] Aura rules: the picture a rule shows, and the ops that
// change it. The server refuses a picture that doesn't fit whose debuff it is
// after any op, so the order of a batch matters (docs/AuraRules.md).
import type { CollabOp } from '../model';
import {
  AuraRule,
  DIFFS,
  isOnFor,
  Look,
  removeRule,
  sectionOf,
  setRuleField,
} from './model';

export const PICTURE_LABEL: Record<string, string> = {
  icon: 'Icon',
  bar: 'Bar',
  text: 'Big text',
  ring: 'Ring',
  glow: 'Glow on raid frames',
};

const ON_A_RAIDER = ['icon', 'bar', 'text', 'ring'];
/** The pictures that fit whose debuff it is, as on the server. */
export const PICTURES: Record<string, readonly string[]> = {
  me: ON_A_RAIDER,
  cotank: ON_A_RAIDER,
  raid: ['glow'],
  boss: [],
};
export const picturesFor = (unit: string) => PICTURES[unit] ?? [];

/**
 * A picture that can't be on whose debuff it is: a server from before pictures
 * let `unit` change under it. The addon never gets it. What a newer server added
 * is not for us to judge.
 */
export const isMisfit = (rule: AuraRule) =>
  !!rule.show &&
  Object.hasOwn(PICTURES, rule.unit) &&
  Object.hasOwn(PICTURE_LABEL, rule.show.as) &&
  !picturesFor(rule.unit).includes(rule.show.as);

export const DISPELS = ['Magic', 'Curse', 'Disease', 'Poison', 'Bleed'];

/** Without the fields that are undefined: those are gone, not empty. */
export const filled = <T extends object>(value: T) =>
  Object.fromEntries(
    Object.entries(value).filter(([, v]) => v !== undefined),
  ) as T;

/**
 * The whole rule in the section it belongs in, from the one it is in. Only where
 * single fields can't do it: what someone else changed meanwhile is written over,
 * and Ctrl+Z puts the rule back as it was here.
 */
const replaceRule = (
  id: string,
  before: AuraRule,
  after: AuraRule,
): CollabOp[] => {
  const [from, to] = [sectionOf(before), sectionOf(after)];
  const put: CollabOp = { op: 'set', path: [to, id], value: after };
  return from === to ? [put] : [...removeRule(id, from), put];
};

/** `null`: no picture, only for a rule with a sound. */
export const setPicture = (
  id: string,
  rule: AuraRule,
  as: string | null,
  /** What a first picture goes by. */
  look: Look,
): CollabOp[] => {
  const section = sectionOf(rule);
  if (as === null)
    return section === 'pictures'
      ? []
      : [
          ...setRuleField(id, 'show', undefined),
          ...setRuleField(id, 'look', undefined),
        ];
  return [
    ...(rule.look ? [] : setRuleField(id, 'look', look, section)),
    ...setRuleField(id, 'show', { ...rule.show, as }, section),
  ];
};

/**
 * Whose debuff. A picture that doesn't fit there becomes one that does; the boss
 * has none. With a sound the picture comes off first, so it goes field by field.
 */
export const setUnit = (
  id: string,
  rule: AuraRule,
  unit: string,
): CollabOp[] => {
  const fitting = picturesFor(unit);
  if (!rule.show || fitting.includes(rule.show.as))
    return setRuleField(id, 'unit', unit, sectionOf(rule));
  const show = fitting.length ? { ...rule.show, as: fitting[0] } : undefined;
  if (sectionOf(rule) === 'pictures')
    return show ? replaceRule(id, rule, { ...rule, unit, show }) : [];
  return [
    ...setRuleField(id, 'show', undefined),
    ...(show ? [] : setRuleField(id, 'look', undefined)),
    ...setRuleField(id, 'unit', unit),
    ...(show ? setRuleField(id, 'show', show) : []),
  ];
};

/** The picture can be there without the sound: the server takes no other on its own. */
export const canStandAlone = (rule: AuraRule) =>
  !!rule.show && !!rule.look && !isMisfit(rule);

/** `null`: no sound, only for a rule with a picture that can stand alone. */
export const setSound = (
  id: string,
  rule: AuraRule,
  sound: string | null,
): CollabOp[] => {
  if (sound !== null && rule.sound !== undefined)
    return setRuleField(id, 'sound', sound);
  if (sound !== null) return replaceRule(id, rule, { ...rule, sound });
  return rule.sound !== undefined && canStandAlone(rule)
    ? replaceRule(id, rule, filled({ ...rule, sound: undefined }))
    : [];
};

/** The most picture rules that can be on together on one boss, on any one difficulty. */
export const picturesNeeded = (rules: AuraRule[]) =>
  Math.max(
    ...DIFFS.map(
      (d) =>
        rules.filter((r) => r.show && !isMisfit(r) && isOnFor(r, d)).length,
    ),
  );
