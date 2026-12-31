// [RoomFortyRecorder] Guild aura sounds: the `auras` shared document type
// (collab.mjs) and the boss list. The addon gets the rules in its bundle
// (addon-sync.mjs).
//
// One doc per boss, all difficulties: id `always` or `<encounterId>`. The rule
// shape, who may change what and the limits are in docs/AuraRules.md; the
// values are in tools/addon/aura-rules-contract.json.
//
//   GET /api/guild/:guild/auras   the docs that exist

import { DIFFICULTIES } from './plans.mjs';

/** The collab type name. */
export const AURA_TYPE = 'auras';

export const LIMITS = { rules: 60, name: 80, sound: 100, who: 10, every: 5 };

const ON = ['gain', 'stack', 'fade'];
const UNITS = ['me', 'cotank', 'raid', 'boss'];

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
  notDeletable: "That can't be removed on its own",
};

const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v, max) => typeof v === 'string' && v.length >= 1 && v.length <= max && !CONTROL.test(v);
// Every index is read, so a list with holes is refused.
const listOk = (v, max, ok) => Array.isArray(v) && v.length >= 1 && v.length <= max && Array.from(v).every(ok);

// field -> [validator for a `set` value, message]. The order is the bundle's.
const FIELDS = {
  spellId: [(v) => Number.isInteger(v) && v >= 1 && v <= 9999999, MSG.spell],
  name: [(v) => str(v, LIMITS.name), MSG.name],
  on: [(v) => ON.includes(v), MSG.on],
  unit: [(v) => UNITS.includes(v), MSG.unit],
  sound: [(v) => str(v, LIMITS.sound), MSG.sound],
  who: [(v) => listOk(v, LIMITS.who, (w) => typeof w === 'string' && WHO.test(w)), MSG.who],
  diffs: [(v) => listOk(v, DIFFICULTIES.length, (d) => DIFFICULTIES.includes(d)) && new Set(v).size === v.length, MSG.diffs],
  every: [(v) => typeof v === 'number' && v >= 0 && v <= LIMITS.every, MSG.every],
  off: [(v) => typeof v === 'boolean', MSG.off],
};
const REQUIRED = ['spellId', 'name', 'on', 'unit', 'sound'];
const OPTIONAL = ['who', 'diffs', 'every', 'off'];

/** Why `value` can't be that field, or null. */
const fieldProblem = (key, value) => {
  // The game would play the Raid Warning for it.
  if (key === 'sound' && typeof value === 'string' && ['', 'none'].includes(value.trim().toLowerCase())) return MSG.noSound;
  const [ok, message] = FIELDS[key];
  return ok(value) ? null : message;
};

const validateRule = (rule) => {
  if (!isPlain(rule)) return MSG.shape;
  if (Object.keys(rule).some((key) => !Object.hasOwn(FIELDS, key))) return MSG.shape;
  if (REQUIRED.some((key) => !Object.hasOwn(rule, key))) return MSG.shape;
  for (const [key, value] of Object.entries(rule)) {
    const problem = fieldProblem(key, value);
    if (problem) return problem;
  }
  return true;
};

/** Does this op change an aura sound doc in a way the type allows? true, or the message to show. */
export const validateAuraOp = (op) => {
  const p = Array.isArray(op?.path) ? op.path : [];
  const [section, id, field] = p;
  if (section !== 'rules' || p.length < 2 || p.length > 3 || !RULE_ID.test(id)) return MSG.notRule;
  if (p.length === 2) {
    if (op.op === 'del') return true;
    return op.op === 'set' ? validateRule(op.value) : MSG.notRule;
  }
  if (!Object.hasOwn(FIELDS, field)) return MSG.notRule;
  if (op.op === 'del') return OPTIONAL.includes(field) || MSG.notDeletable;
  if (op.op !== 'set') return MSG.notRule;
  return fieldProblem(field, op.value) ?? true;
};

// ---- Authorization --------------------------------------------------------------

/** Who may apply `op` to `doc`: true or the message to show. */
export const authorizeAuraOp = async (person, op, doc, ctx) => {
  if (!isAuraDocId(ctx?.id ?? doc?.id)) return 'Not an aura sound list';
  if (!(await ctx.can(person, 'planEditAll'))) return 'Only officers can change aura sounds';
  const rules = isPlain(doc.data?.rules) ? doc.data.rules : {};
  const [, id] = op.path;
  const exists = Object.hasOwn(rules, id);
  // A field of a rule that isn't there would leave a half-made one (removing is a no-op).
  if (op.path.length === 3 && op.op === 'set' && !exists) return "That sound rule isn't there any more";
  if (op.path.length === 2 && op.op === 'set' && !exists && Object.keys(rules).length >= LIMITS.rules) {
    return `A boss can have at most ${LIMITS.rules} sound rules`;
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

/**
 * `auraRules` from `[docId, data]` pairs: rules sorted by id, `off` ones and
 * empty docs left out. Keys are always in the same order, so the bundle hash
 * only changes with the rules.
 */
export const auraBundle = (docs) => {
  const out = {};
  for (const [docId, data] of [...docs].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const rules = isPlain(data?.rules) ? data.rules : {};
    const sent = [];
    for (const id of Object.keys(rules).sort()) {
      const rule = rules[id];
      if (!isPlain(rule) || rule.off === true) continue;
      const fields = Object.keys(FIELDS).filter((k) => k !== 'off' && Object.hasOwn(rule, k));
      sent.push({ id, ...Object.fromEntries(fields.map((k) => [k, rule[k]])) });
    }
    if (sent.length) out[docId] = sent;
  }
  return out;
};

// ---- The boss list ------------------------------------------------------------------

/**
 * GET /api/guild/:guild/auras : the docs that exist with their number of rules
 * (`off` ones included), `always` first, read through collab so unsaved edits
 * count. A doc that can't be read is `{ id, broken: true }`: it also fails
 * every bundle (collab logs which).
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
        const rules = isPlain(doc.data?.rules) ? Object.keys(doc.data.rules).length : 0;
        return { id, rules, updatedAt: doc.updatedAt ?? null };
      }),
    );
    return json(res, 200, { docs: found.filter(Boolean) });
  };
  return { handle };
};
