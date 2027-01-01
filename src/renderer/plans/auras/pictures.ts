// [RoomFortyRecorder] Aura rules: the picture a rule shows, and the ops that
// change it. The server refuses a picture that doesn't fit whose debuff it is,
// so what belongs together goes out as one op (docs/AddonSync.md, Auras).
import type { CollabOp } from '../model';
import {
  addRule,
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

export const DISPELS = ['Magic', 'Curse', 'Disease', 'Poison', 'Bleed'];

/** The whole rule in the section it belongs in, from the one it is in. */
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

/** Whose debuff. A picture that doesn't fit there becomes one that does. */
export const setUnit = (
  id: string,
  rule: AuraRule,
  unit: string,
): CollabOp[] => {
  const fitting = picturesFor(unit);
  if (!rule.show || fitting.includes(rule.show.as))
    return setRuleField(id, 'unit', unit, sectionOf(rule));
  if (fitting.length)
    return replaceRule(id, rule, {
      ...rule,
      unit,
      show: { ...rule.show, as: fitting[0] },
    });
  const { show, look, ...sound } = rule;
  return sectionOf(rule) === 'pictures' ? [] : addRule(id, { ...sound, unit });
};

/** `null`: no sound, only for a rule with a picture. */
export const setSound = (
  id: string,
  rule: AuraRule,
  sound: string | null,
): CollabOp[] => {
  if (sound !== null && rule.sound !== undefined)
    return setRuleField(id, 'sound', sound);
  if (sound !== null) return replaceRule(id, rule, { ...rule, sound });
  const { sound: had, ...rest } = rule;
  return had !== undefined && rest.show ? replaceRule(id, rule, rest) : [];
};

/** The most picture rules that can be on together on one boss, on any one difficulty. */
export const picturesNeeded = (rules: AuraRule[]) =>
  Math.max(
    ...DIFFS.map((d) => rules.filter((r) => r.show && isOnFor(r, d)).length),
  );
