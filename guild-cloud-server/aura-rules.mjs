// [RoomFortyRecorder] Guild aura sounds and pictures: the `auras` shared
// document type (collab.mjs) and the boss list. The addon gets the rules in its
// bundle (addon-sync.mjs).
//
// One doc per boss, all difficulties: id `always` or `<encounterId>`. The rule
// shape, who may change what and the limits are in docs/AuraRules.md (pictures:
// docs/AddonSync.md); the values are in tools/addon/aura-rules-contract.json.
//
//   GET /api/guild/:guild/auras   the docs that exist

import { DIFFICULTIES } from './plans.mjs';

/** The collab type name. */
export const AURA_TYPE = 'auras';

export const LIMITS = { rules: 60, name: 80, sound: 100, who: 10, every: 5 };

/** `look.maxDur` is in seconds. `perBoss` is the addon's cap; the page warns, the server doesn't refuse. */
export const PICTURE_LIMITS = { text: 24, maxDur: [1, 600], perBoss: 30 };

const ON = ['gain', 'stack', 'fade'];
const ON_A_RAIDER = ['icon', 'bar', 'text', 'ring'];
/** Whose aura a rule can watch, and the pictures that fit there. */
export const PICTURES = { me: ON_A_RAIDER, cotank: ON_A_RAIDER, raid: ['glow'], boss: [] };
const UNITS = Object.keys(PICTURES);
const KINDS = [...new Set(Object.values(PICTURES).flat())];
/** The game's names (AuraUtil.DispellableDebuffTypes). */
export const DISPELS = ['Magic', 'Curse', 'Disease', 'Poison', 'Bleed'];

const DOC_ID = /^(always|[1-9][0-9]{0,7})$/;
const RULE_ID = /^u[a-z0-9]{6,20}$/;
// Who a plan note is for (plans.mjs), without its `row:`.
const WHO = /^(all|tank|healer|dps|melee|ranged|g[1-8]|class:[A-Z]{4,12}|spec:[1-9][0-9]{1,3})$/;
// eslint-disable-next-line no-control-regex -- the point is to refuse control characters
const CONTROL = /[\u0000-\u001f\u007f]/;

/** Is this the id of an aura sound doc? */
export const isAuraDocId = (id) => typeof id === 'string' && DOC_ID.test(id);

// ---- Validation -----------------------------------------------------------------

const MSG = {
  notRule: "That isn't part of an aura sound rule",
  shape: "That doesn't look like an aura sound rule",
  spell: 'A spell id must be a whole number from 1 to 9999999',
  name: 'A debuff name must be 1 to 80 characters',
  on: 'A sound plays on gain, stack or fade',
  unit: 'A rule watches me, the other tank, the raid or the boss',
  sound: 'A sound name must be 1 to 100 characters',
  noSound: 'Pick a sound: a rule can\'t play "None"',
  who: 'A rule can be for 1 to 10 groups',
  diffs: 'Pick at least one difficulty, each only once',
  every: 'Seconds between plays must be 0 to 5',
  off: 'Off must be true or false',
  show: `A picture is an icon, a bar, big text, a ring or a glow, with at most ${PICTURE_LIMITS.text} characters of text`,
  look: 'A picture goes by a length of 1 to 600 seconds, a dispel type or boss debuffs',
  noLook: 'Say what the picture goes by: a length, a dispel type or boss debuffs',
  noPicture: 'A rule needs a sound or a picture',
  // A Toolkit that knows pictures changes them along with `unit`.
  onBoss: "This rule has a picture, and that can't be on the boss. Update the Toolkit to take it off",
  onRaid: "This rule has a picture that can't be on anyone in the raid. Update the Toolkit to change it",
  notRaid: 'This rule has a glow, which is only for anyone in the raid. Update the Toolkit to change it',
  twice: 'That rule is there already',
  notDeletable: "That can't be removed on its own",
};

const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v, max) => typeof v === 'string' && v.length >= 1 && v.length <= max && !CONTROL.test(v);
// Every index is read, so a list with holes is refused.
const listOk = (v, max, ok) => Array.isArray(v) && v.length >= 1 && v.length <= max && Array.from(v).every(ok);
// Of `show` and `look`, in the bundle's order.
const SHOW_KEYS = ['as', 'text'];
const LOOK_KEYS = ['maxDur', 'dispel', 'boss'];

const isShow = (v) =>
  isPlain(v) &&
  Object.keys(v).every((key) => SHOW_KEYS.includes(key)) &&
  KINDS.includes(v.as) &&
  (v.text === undefined || str(v.text, PICTURE_LIMITS.text));
const isLook = (v) => {
  if (!isPlain(v) || !Object.keys(v).length || Object.keys(v).some((key) => !LOOK_KEYS.includes(key))) return false;
  const [min, max] = PICTURE_LIMITS.maxDur;
  return (
    (v.maxDur === undefined || (typeof v.maxDur === 'number' && v.maxDur >= min && v.maxDur <= max)) &&
    (v.dispel === undefined || DISPELS.includes(v.dispel)) &&
    (v.boss === undefined || v.boss === true)
  );
};

// field -> [validator for a `set` value, message]. The order is the bundle's.
const FIELDS = {
  spellId: [(v) => Number.isInteger(v) && v >= 1 && v <= 9999999, MSG.spell],
  name: [(v) => str(v, LIMITS.name), MSG.name],
  on: [(v) => ON.includes(v), MSG.on],
  unit: [(v) => UNITS.includes(v), MSG.unit],
  sound: [(v) => str(v, LIMITS.sound), MSG.sound],
  show: [isShow, MSG.show],
  look: [isLook, MSG.look],
  who: [(v) => listOk(v, LIMITS.who, (w) => typeof w === 'string' && WHO.test(w)), MSG.who],
  diffs: [(v) => listOk(v, DIFFICULTIES.length, (d) => DIFFICULTIES.includes(d)) && new Set(v).size === v.length, MSG.diffs],
  every: [(v) => typeof v === 'number' && v >= 0 && v <= LIMITS.every, MSG.every],
  off: [(v) => typeof v === 'boolean', MSG.off],
};
const REQUIRED = ['spellId', 'name', 'on', 'unit'];
const OPTIONAL = ['who', 'diffs', 'every', 'off'];
// A rule with a sound is in `rules`, one with only a picture in `pictures`.
// Toolkits and servers up to 1.9.202 read only `rules`, and need a sound there.
const SECTIONS = {
  rules: { required: [...REQUIRED, 'sound'], optional: [...OPTIONAL, 'show', 'look'] },
  pictures: { required: [...REQUIRED, 'show', 'look'], optional: OPTIONAL },
};
const otherSection = (section) => (section === 'rules' ? 'pictures' : 'rules');

/** Why `value` can't be that field, or null. */
const fieldProblem = (key, value) => {
  // The game would play the Raid Warning for it.
  if (key === 'sound' && typeof value === 'string' && ['', 'none'].includes(value.trim().toLowerCase())) return MSG.noSound;
  const [ok, message] = FIELDS[key];
  return ok(value) ? null : message;
};

/** What doesn't fit together in a rule whose fields are fine, or null. */
const pictureProblem = (rule) => {
  if (!Object.hasOwn(rule, 'show')) return null;
  if (!Object.hasOwn(rule, 'look')) return MSG.noLook;
  if (PICTURES[rule.unit]?.includes(rule.show?.as)) return null;
  if (rule.unit === 'boss') return MSG.onBoss;
  return rule.unit === 'raid' ? MSG.onRaid : MSG.notRaid;
};

const validateRule = (section, rule) => {
  const { required, optional } = SECTIONS[section];
  if (!isPlain(rule)) return MSG.shape;
  if (!Object.hasOwn(rule, 'sound') && !Object.hasOwn(rule, 'show')) return MSG.noPicture;
  if (Object.keys(rule).some((key) => !required.includes(key) && !optional.includes(key))) return MSG.shape;
  if (required.some((key) => !Object.hasOwn(rule, key))) return section === 'pictures' && !Object.hasOwn(rule, 'look') ? MSG.noLook : MSG.shape;
  for (const [key, value] of Object.entries(rule)) {
    const problem = fieldProblem(key, value);
    if (problem) return problem;
  }
  return pictureProblem(rule) ?? true;
};

/** Does this op change an aura sound doc in a way the type allows? true, or the message to show. */
export const validateAuraOp = (op) => {
  const p = Array.isArray(op?.path) ? op.path : [];
  const [section, id, field] = p;
  if (!Object.hasOwn(SECTIONS, section) || p.length < 2 || p.length > 3 || !RULE_ID.test(id)) return MSG.notRule;
  if (p.length === 2) {
    if (op.op === 'del') return true;
    return op.op === 'set' ? validateRule(section, op.value) : MSG.notRule;
  }
  const { required, optional } = SECTIONS[section];
  if (!required.includes(field) && !optional.includes(field)) return MSG.notRule;
  if (op.op === 'del') return optional.includes(field) || MSG.notDeletable;
  if (op.op !== 'set') return MSG.notRule;
  return fieldProblem(field, op.value) ?? true;
};

const sectionOf = (data, section) => (isPlain(data?.[section]) ? data[section] : {});

// ---- Authorization --------------------------------------------------------------

/** Who may apply `op` to `doc`: true or the message to show. */
export const authorizeAuraOp = async (person, op, doc, ctx) => {
  if (!isAuraDocId(ctx?.id ?? doc?.id)) return 'Not an aura sound list';
  if (!(await ctx.can(person, 'planEditAll'))) return 'Only officers can change aura sounds';
  const [section, id, field] = op.path;
  const rules = sectionOf(doc.data, section);
  const others = sectionOf(doc.data, otherSection(section));
  const exists = Object.hasOwn(rules, id);
  if (op.path.length === 3) {
    // A field of a rule that isn't there would leave a half-made one (removing is a no-op).
    if (!exists) return op.op === 'set' ? "That rule isn't there any more" : true;
    const next = { ...rules[id], [field]: op.value };
    if (op.op === 'del') delete next[field];
    // One that didn't fit before (a server from before pictures took the change) stays editable.
    return (pictureProblem(rules[id]) === null && pictureProblem(next)) || true;
  }
  if (op.op !== 'set' || exists) return true;
  if (Object.hasOwn(others, id)) return MSG.twice;
  if (Object.keys(rules).length + Object.keys(others).length >= LIMITS.rules) {
    return `A boss can have at most ${LIMITS.rules} rules`;
  }
  return true;
};

/** Who may open an aura sound doc. */
export const viewAuras = async (person, ctx) => isAuraDocId(ctx?.id) && (await ctx.can(person, 'planView')) === true;

/** The `auras` document type, as collab.registerDocType takes it. */
export const auraDocType = {
  view: viewAuras,
  authorize: authorizeAuraOp,
  validate: validateAuraOp,
  initial: () => ({ rules: {} }),
};

/**
 * Register the `auras` document type on a collab engine.
 * @param {ReturnType<import('./collab.mjs').createCollab>} collab
 */
export const registerAuraType = (collab) => {
  collab.registerDocType(AURA_TYPE, auraDocType);
};

// ---- The addon bundle -------------------------------------------------------------

const inOrder = (value, keys) => Object.fromEntries(keys.filter((k) => Object.hasOwn(value, k)).map((k) => [k, value[k]]));

/** A rule as the addon gets it: without a picture that doesn't fit, or a `look` left without one. */
const bundleRule = (id, rule) => {
  const sent = { id, ...inOrder(rule, Object.keys(FIELDS).filter((k) => k !== 'off')) };
  if (isPlain(sent.show) && isPlain(sent.look) && !pictureProblem(sent)) {
    sent.show = inOrder(sent.show, SHOW_KEYS);
    sent.look = inOrder(sent.look, LOOK_KEYS);
  } else {
    delete sent.show;
    delete sent.look;
  }
  return sent;
};

/**
 * `auraRules` from `[docId, data]` pairs: rules with a sound, a picture or both
 * in one list sorted by id, `off` ones and empty docs left out. Keys are always
 * in the same order, so the bundle hash only changes with the rules.
 */
export const auraBundle = (docs) => {
  const out = {};
  for (const [docId, data] of [...docs].sort(([a], [b]) => (a < b ? -1 : 1))) {
    // An id in both (after a rollback): the one with the sound wins.
    const rules = { ...sectionOf(data, 'pictures'), ...sectionOf(data, 'rules') };
    const sent = [];
    for (const id of Object.keys(rules).sort()) {
      const rule = rules[id];
      if (!isPlain(rule) || rule.off === true) continue;
      const built = bundleRule(id, rule);
      // A damaged picture goes, and without a sound nothing is left of the rule.
      if (built.sound !== undefined || built.show) sent.push(built);
    }
    if (sent.length) out[docId] = sent;
  }
  return out;
};

// ---- The boss list ------------------------------------------------------------------

/**
 * GET /api/guild/:guild/auras : the docs that exist with their number of rules
 * (`off` ones included; `pictures` are the ones without a sound), `always`
 * first, read through collab so unsaved edits count. A doc that can't be read is
 * `{ id, broken: true }`: it also fails every bundle (collab logs which).
 * `pictures: true` beside `docs`: this server knows pictures (an older one
 * doesn't say, and refuses them).
 * @param {object} options
 * @param {ReturnType<import('./collab.mjs').createCollab>} [options.collab]
 */
export const createAuraRules = ({ collab } = {}) => {
  const handle = async (req, res, rest, { json, fail }) => {
    if (rest.length !== 0 || req.method !== 'GET') return fail(res, 404, 'Unknown API route');
    if (!collab) return fail(res, 503, 'Aura sounds are not available');
    const ids = (await collab.listIds(AURA_TYPE)).filter(isAuraDocId);
    // `always` is 0, then the bosses by number.
    ids.sort((a, b) => (Number(a) || 0) - (Number(b) || 0));
    const found = await Promise.all(
      ids.map(async (id) => {
        let doc;
        try {
          doc = await collab.peek(AURA_TYPE, id, { strict: true });
        } catch {
          return { id, broken: true };
        }
        if (!doc) return null;
        const [rules, pictures] = ['rules', 'pictures'].map((section) => Object.keys(sectionOf(doc.data, section)).length);
        return { id, rules, pictures, updatedAt: doc.updatedAt ?? null };
      }),
    );
    return json(res, 200, { docs: found.filter(Boolean), pictures: true });
  };
  return { handle };
};
