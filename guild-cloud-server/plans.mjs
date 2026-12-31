// [RoomFortyRecorder] Cooldown plans (WoWUtils wave 2): the `plan` shared
// document type (collab.mjs) and the plan list.
//
// One plan per boss, difficulty and raid week: doc id
// `<encounterId>-<difficultyId>-<yyyy>-<mm>-<dd>`, the date being that week's
// US reset (Tuesday, 15:00 UTC). The data shape, who may change what and the
// limits are in docs/CooldownPlans.md. The app mirrors the id, week and
// character-key helpers in src/renderer/plans/model.ts; keep them in step.
//
//   GET /api/guild/:guild/plans[?encounterId=&difficultyId=]   the plans that exist

import { characterKey } from './members.mjs';

/** The collab type name. */
export const PLAN_TYPE = 'plan';

export const DIFFICULTIES = [14, 15, 16, 17];
export const LIMITS = { rows: 40, cds: 600, notes: 200, abilities: 200, maxTime: 1800, listMax: 200 };

/** How a line looks and sounds in game; same numbers as the app's `LOOK_LIMITS` (tools/addon/plan-look-contract.json). */
export const LOOK = {
  displayTypes: ['icontext', 'text', 'icon', 'bar', 'circle'],
  duration: [1, 60],
  ttsTimer: [0, 30],
  countdown: [0, 10],
  ttsText: 200,
  soundName: 100,
  glowUnits: 10,
  glowName: 64,
};

const DAY = 86400000;
const MAX_WEEKS_AHEAD = 4;
const HOUR = 3600000;

const pad = (n, width = 2) => String(n).padStart(width, '0');
const ymd = (date) => `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;

/** The raid week `ms` falls in: the date of the newest Tuesday 15:00 UTC at or before it, as 'yyyy-mm-dd'. */
export const weekOf = (ms) => {
  const shifted = new Date(ms - 15 * HOUR); // Tuesday 15:00 becomes Tuesday 00:00
  const back = (shifted.getUTCDay() - 2 + 7) % 7; // Tuesday is 2
  return ymd(new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()) - back * DAY));
};

const ID = /^([1-9][0-9]{0,7})-(14|15|16|17)-([0-9]{4})-([0-9]{2})-([0-9]{2})$/;

/** `{ encounterId, difficultyId, week }` for a plan doc id, or null when it is not one. */
export const parsePlanId = (id) => {
  const m = typeof id === 'string' ? ID.exec(id) : null;
  if (!m) return null;
  const [year, month, day] = [Number(m[3]), Number(m[4]), Number(m[5])];
  const date = new Date(Date.UTC(year, month - 1, day));
  // Real calendar date (no 2026-02-30) and a Tuesday.
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  if (date.getUTCDay() !== 2) return null;
  return { encounterId: Number(m[1]), difficultyId: Number(m[2]), week: `${m[3]}-${m[4]}-${m[5]}` };
};

/** The doc id for a boss, difficulty and week ('yyyy-mm-dd'), or null when those do not make a plan id. */
export const planDocId = (encounterId, difficultyId, week) => {
  const id = `${encounterId}-${difficultyId}-${week}`;
  return parsePlanId(id) ? id : null;
};

// ---- Validation -----------------------------------------------------------------

const MSG = {
  notPlan: "That isn't part of a cooldown plan",
  name: 'A raider name must be 1 to 24 characters',
  realm: 'A realm name can be at most 40 characters',
  class: 'A class can be at most 20 characters',
  spec: 'A spec can be at most 30 characters',
  order: 'A raider order must be a number',
  inactive: 'Inactive must be true or false',
  row: 'A cooldown needs a raider',
  spell: 'A spell id must be a whole number from 1 to 9999999',
  time: 'That time is outside the fight',
  phase: 'A phase must be a whole number from 1 to 9',
  cdNote: 'A cooldown note can be at most 120 characters',
  timer: 'A timer must be pull or phase',
  countdown: 'A countdown must be a whole number from 0 to 10',
  displayType: "That isn't a reminder style",
  colors: 'A color needs four numbers from 0 to 1',
  duration: 'Seconds on screen must be 1 to 60',
  ttsDisabled: 'Voice off must be true or false',
  ttsText: 'Spoken words must be 1 to 200 characters',
  ttsTimer: 'An early voice must be 0 to 30 seconds',
  soundName: 'A sound name must be 1 to 100 characters',
  glowUnits: 'A line can glow 1 to 10 raiders, each named without spaces',
  itemId: 'An item id must be a whole number from 1 to 9999999',
  who: 'That is not a group a note can be for',
  kind: 'An ability kind must be raid, tank, soak, debuff, move or other',
  hidden: 'Hidden must be true or false',
  anchor: 'An anchor needs a spell id and a cast number from 1 to 999',
  text: 'A note must be 1 to 200 characters',
  pullId: 'That is not a pull id',
  shape: "That doesn't look like a cooldown plan entry",
  notDeletable: "That can't be removed on its own",
  notIncrementable: "That can't be changed by an amount",
};

// eslint-disable-next-line no-control-regex -- the point is to refuse control characters
const CONTROL = /[\u0000-\u001f\u007f]/;
const ROW_ID = /^r[a-z0-9]{6,20}$/;
const CD_ID = /^c[a-z0-9]{6,20}$/;
const NOTE_ID = /^n[a-z0-9]{6,20}$/;
const ABILITY_ID = /^[1-9][0-9]{0,6}$/;
// Same pattern as model.ts WHO_PATTERN in the app.
const WHO = /^(all|tank|healer|dps|melee|ranged|g[1-8]|class:[A-Z]{4,12}|spec:[1-9][0-9]{1,3}|row:r[a-z0-9]{6,20})$/;
const KINDS = ['raid', 'tank', 'soak', 'debuff', 'move', 'other'];
const PULL_ID = /^[A-Za-z0-9_-]{1,64}$/;

const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v, min, max) => typeof v === 'string' && v.length >= min && v.length <= max && !CONTROL.test(v);
const num = (v, min, max) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
const int = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;

// Each check returns true or the message to show.
const check = (ok, message) => (ok ? true : message);

const anchorOk = (v) =>
  isPlain(v) &&
  Object.keys(v).every((k) => k === 'spellId' || k === 'n') &&
  int(v.spellId, 1, 9999999) &&
  int(v.n, 1, 999);

// Every index is read, so a list with holes is refused.
const listOk = (v, min, max, ok) => Array.isArray(v) && v.length >= min && v.length <= max && Array.from(v).every(ok);
// The separators are NSRT's and the addon's: a name with one would be read as two.
const GLOW_NAME = /^[^\s;:,|]+$/;
// Characters are code points, as the addon counts them (two UTF-16 units at most).
const glowName = (v) => str(v, 1, LOOK.glowName * 2) && [...v].length <= LOOK.glowName && GLOW_NAME.test(v);

// field -> [validator for a `set` value, message]
const LOOK_FIELDS = {
  displayType: [(v) => LOOK.displayTypes.includes(v), MSG.displayType],
  colors: [(v) => listOk(v, 4, 4, (n) => num(n, 0, 1)), MSG.colors],
  duration: [(v) => num(v, ...LOOK.duration), MSG.duration],
  ttsDisabled: [(v) => typeof v === 'boolean', MSG.ttsDisabled],
  ttsText: [(v) => str(v, 1, LOOK.ttsText), MSG.ttsText],
  ttsTimer: [(v) => num(v, ...LOOK.ttsTimer), MSG.ttsTimer],
  soundName: [(v) => str(v, 1, LOOK.soundName), MSG.soundName],
  glowUnits: [(v) => listOk(v, 1, LOOK.glowUnits, glowName) && new Set(v).size === v.length, MSG.glowUnits],
  countdown: [(v) => int(v, ...LOOK.countdown), MSG.countdown],
  itemId: [(v) => int(v, 1, 9999999), MSG.itemId],
};
const ROW_FIELDS = {
  name: [(v) => str(v, 1, 24), MSG.name],
  realm: [(v) => str(v, 0, 40), MSG.realm],
  class: [(v) => str(v, 0, 20), MSG.class],
  spec: [(v) => str(v, 0, 30), MSG.spec],
  order: [(v) => typeof v === 'number' && Number.isFinite(v), MSG.order],
  inactive: [(v) => typeof v === 'boolean', MSG.inactive],
};
const CD_FIELDS = {
  row: [(v) => typeof v === 'string' && ROW_ID.test(v), MSG.row],
  spellId: [(v) => int(v, 1, 9999999), MSG.spell],
  t: [(v) => num(v, 0, LIMITS.maxTime), MSG.time],
  ph: [(v) => int(v, 1, 9), MSG.phase],
  pt: [(v) => num(v, 0, LIMITS.maxTime), MSG.time],
  note: [(v) => str(v, 0, 120), MSG.cdNote],
  anchor: [anchorOk, MSG.anchor],
  timer: [(v) => v === 'pull' || v === 'phase', MSG.timer],
  showSpellId: [(v) => int(v, 1, 9999999), MSG.spell],
  ...LOOK_FIELDS,
};
const NOTE_FIELDS = {
  t: [(v) => num(v, 0, LIMITS.maxTime), MSG.time],
  text: [(v) => str(v, 1, 200), MSG.text],
  ph: [(v) => int(v, 1, 9), MSG.phase],
  pt: [(v) => num(v, 0, LIMITS.maxTime), MSG.time],
  who: [(v) => typeof v === 'string' && WHO.test(v), MSG.who],
  timer: [(v) => v === 'pull' || v === 'phase', MSG.timer],
  spellId: [(v) => int(v, 1, 9999999), MSG.spell],
  ...LOOK_FIELDS,
};
const ABILITY_FIELDS = {
  kind: [(v) => KINDS.includes(v), MSG.kind],
  hidden: [(v) => typeof v === 'boolean', MSG.hidden],
};

const LOOK_KEYS = Object.keys(LOOK_FIELDS);
const SECTIONS = {
  rows: { id: ROW_ID, fields: ROW_FIELDS, required: ['name', 'realm', 'class', 'spec', 'order', 'inactive'], del: [], inc: ['order'] },
  cds: { id: CD_ID, fields: CD_FIELDS, required: ['row', 'spellId', 't'], del: ['ph', 'pt', 'note', 'anchor', 'timer', 'showSpellId', ...LOOK_KEYS], inc: ['t', 'pt'] },
  notes: { id: NOTE_ID, fields: NOTE_FIELDS, required: ['t', 'text'], del: ['ph', 'pt', 'who', 'timer', 'spellId', ...LOOK_KEYS], inc: ['t', 'pt'] },
  abilities: { id: ABILITY_ID, fields: ABILITY_FIELDS, required: ['kind'], del: ['hidden'], inc: [] },
};

const ownKeys = (v) => Object.keys(v);

const validateWhole = (section, value) => {
  const def = SECTIONS[section];
  if (!isPlain(value)) return MSG.shape;
  for (const key of ownKeys(value)) if (!Object.hasOwn(def.fields, key)) return MSG.shape;
  for (const key of def.required) if (!Object.hasOwn(value, key)) return MSG.shape;
  for (const [key, v] of Object.entries(value)) {
    const [ok, message] = def.fields[key];
    if (!ok(v)) return message;
  }
  return true;
};

/** Does this op change a cooldown plan in a way the type allows? true, or the message to show. */
export const validatePlanOp = (op) => {
  const p = Array.isArray(op?.path) ? op.path : [];
  const [section, id, field] = p;
  if (section === 'timeline') {
    if (p.length === 1) {
      if (op.op !== 'set') return MSG.notPlan;
      const v = op.value;
      return check(isPlain(v) && ownKeys(v).length === 1 && Object.hasOwn(v, 'pullId') && (v.pullId === null || (typeof v.pullId === 'string' && PULL_ID.test(v.pullId))), MSG.pullId);
    }
    if (p.length === 2 && field === undefined && id === 'pullId') {
      if (op.op !== 'set') return MSG.notPlan;
      return check(op.value === null || (typeof op.value === 'string' && PULL_ID.test(op.value)), MSG.pullId);
    }
    return MSG.notPlan;
  }
  const def = SECTIONS[section];
  if (!def || p.length < 2 || p.length > 3 || !def.id.test(id)) return MSG.notPlan;
  if (p.length === 2) {
    if (op.op === 'del') return true;
    if (op.op === 'set') return validateWhole(section, op.value);
    return MSG.notPlan;
  }
  if (!Object.hasOwn(def.fields, field)) return MSG.notPlan;
  if (op.op === 'set') {
    const [ok, message] = def.fields[field];
    return check(ok(op.value), message);
  }
  if (op.op === 'del') return check(def.del.includes(field), MSG.notDeletable);
  if (op.op === 'inc') {
    if (!def.inc.includes(field)) return MSG.notIncrementable;
    return check(typeof op.by === 'number' && Number.isFinite(op.by), MSG.notIncrementable);
  }
  return MSG.notPlan;
};

// ---- Authorization --------------------------------------------------------------

const ONLY_OFFICERS = 'Only officers can change that';
const ONLY_OWN = 'You can only change your own cooldowns';
const NO_CD = "That cooldown isn't on this plan";
const NO_ROW = "That raider isn't on this plan";
const NO_NOTE = "That note isn't on this plan";
const NO_ABILITY = "That ability isn't on this plan";
const OUTSIDE = 'That time is outside the fight';
const FULL = 'This plan is full';

const countOf = (v) => (isPlain(v) ? Object.keys(v).length : 0);
const own = (v, key) => (isPlain(v) && Object.hasOwn(v, key) ? v[key] : undefined);

/**
 * Who may apply `op` to `doc` (the data as it is before this op).
 * Returns true or the message to show.
 */
export const authorizePlanOp = async (person, op, doc, ctx) => {
  const parsed = parsePlanId(ctx?.id ?? doc?.id);
  if (!parsed) return 'Not a cooldown plan';
  // Past weeks stay editable; a week more than 4 weeks ahead is never a real plan.
  const current = weekOf((ctx.now ?? Date.now)());
  const latest = ymd(new Date(Date.parse(`${current}T00:00:00Z`) + MAX_WEEKS_AHEAD * 7 * DAY));
  if (parsed.week > latest) return 'That raid week is too far ahead';
  const data = doc.data ?? {};
  const [section, id, field] = op.path;
  const all = await ctx.can(person, 'planEditAll');
  // Even a batch that changes nothing would create the doc and use one of the type's slots.
  if (!doc.version && !all) return 'Only officers can start a plan';

  if (section !== 'cds' && !all) return ONLY_OFFICERS;

  const rows = isPlain(data.rows) ? data.rows : {};
  const existing = section === 'timeline' ? undefined : own(data[section], id);

  // What the op needs to exist, and the range an inc must stay in.
  if (op.path.length === 2 && op.op === 'set' && section === 'cds' && !Object.hasOwn(rows, op.value.row)) return NO_ROW;
  if (op.path.length === 3) {
    // A field of something that isn't there would leave a half-made entry (removing one is a no-op).
    if (section !== 'timeline' && op.op !== 'del' && existing === undefined) return { rows: NO_ROW, cds: NO_CD, notes: NO_NOTE, abilities: NO_ABILITY }[section];
    if (section === 'cds' && field === 'row' && op.op === 'set' && !Object.hasOwn(rows, op.value)) return NO_ROW;
  }

  if (op.op === 'inc') {
    if (field === 't' || field === 'pt') {
      const base = typeof existing?.[field] === 'number' && Number.isFinite(existing[field]) ? existing[field] : 0;
      const next = base + op.by;
      if (!Number.isFinite(next) || next < 0 || next > LIMITS.maxTime) return OUTSIDE;
    } else {
      const base = typeof existing?.[field] === 'number' && Number.isFinite(existing[field]) ? existing[field] : 0;
      if (!Number.isFinite(base + op.by)) return 'That number is out of range';
    }
  }

  if (section === 'cds' && !all) {
    if (!(await ctx.can(person, 'planEditOwn'))) return ONLY_OWN;
    // "Azjol-Nerub" (Blizzard) and "AzjolNerub" (combat log) are one realm.
    // Names have no hyphen, so every hyphen after the first is the realm's.
    const compact = (key) => key.replace(/(?<=-.*)-/g, '');
    const mine = new Set((await ctx.charactersOf(person.discordId)).map((c) => compact(c.key)));
    const isMine = (rowId) => {
      const row = typeof rowId === 'string' ? own(rows, rowId) : undefined;
      return Boolean(row) && typeof row.name === 'string' && mine.has(compact(characterKey(row.name, row.realm)));
    };
    // The cd's current row (if it exists) and the row it would end up on.
    if (existing !== undefined && !isMine(existing.row)) return ONLY_OWN;
    if (op.path.length === 2 && op.op === 'set' && !isMine(op.value.row)) return ONLY_OWN;
    if (op.path.length === 3 && field === 'row' && op.op === 'set' && !isMine(op.value)) return ONLY_OWN;
  }

  // Limits on the result: only a new whole entry can grow a section.
  if (op.path.length === 2 && op.op === 'set' && existing === undefined) {
    const max = { rows: LIMITS.rows, cds: LIMITS.cds, notes: LIMITS.notes, abilities: LIMITS.abilities }[section];
    if (max !== undefined && countOf(data[section]) + 1 > max) return FULL;
  }
  return true;
};

/** Who may open a plan. */
export const viewPlan = async (person, ctx) => parsePlanId(ctx?.id) !== null && (await ctx.can(person, 'planView')) === true;

/** The `plan` document type, as collab.registerDocType takes it. */
export const planDocType = {
  view: viewPlan,
  authorize: authorizePlanOp,
  validate: validatePlanOp,
  initial: () => ({ v: 1, timeline: { pullId: null }, rows: {}, cds: {}, notes: {} }),
};

/**
 * Register the `plan` document type on a collab engine.
 * @param {ReturnType<import('./collab.mjs').createCollab>} collab
 */
export const registerPlanType = (collab) => {
  collab.registerDocType(PLAN_TYPE, planDocType);
};

// ---- The Dashboard plan check ---------------------------------------------------------

/**
 * What the Dashboard checks pulls against, read from a plan's data: one
 * assignment per cooldown on a raider (row) that exists and is not inactive.
 * A cooldown timed from its phase's start (`timer: 'phase'`, or no timer on a
 * plan with phases) in a later phase can't be checked (a combat log has no
 * phases): it is counted in `phaseSkipped` instead. `used` is false when the
 * plan has no cooldown on an active raider (the boss note is used then).
 * @returns {{ used: boolean, assignments: {name: string, spellId: number, t: number}[], phaseSkipped: number }}
 */
export const planAssignments = (data) => {
  const rows = isPlain(data?.rows) ? data.rows : {};
  const out = { used: false, assignments: [], phaseSkipped: 0 };
  for (const cd of isPlain(data?.cds) ? Object.values(data.cds) : []) {
    if (!isPlain(cd) || typeof cd.row !== 'string' || !Object.hasOwn(rows, cd.row)) continue;
    const row = rows[cd.row];
    if (!isPlain(row) || row.inactive === true || typeof row.name !== 'string' || !row.name) continue;
    if (!Number.isInteger(cd.spellId) || !num(cd.t, 0, LIMITS.maxTime)) continue;
    out.used = true;
    const timer = cd.timer ?? (Number.isInteger(cd.ph) ? 'phase' : 'pull');
    if (timer === 'phase' && Number.isInteger(cd.ph) && cd.ph > 1) {
      out.phaseSkipped += 1;
      continue;
    }
    out.assignments.push({ name: row.name, spellId: cd.spellId, t: cd.t });
  }
  out.assignments.sort((a, b) => a.t - b.t || (a.name < b.name ? -1 : a.name > b.name ? 1 : a.spellId - b.spellId));
  return out;
};

/**
 * The pull desk's way to the plans: `forPull(encounterId, difficultyId,
 * startedAt)` answers `{ assignments, phaseSkipped, planId, planVersion }` for
 * that week's plan when it has cooldowns (plain data, safe to hand to the
 * analysis worker), else null; `onChange(fn)` calls `fn({ id, encounterId,
 * difficultyId, week, version })` after each accepted change of a plan.
 * @param {ReturnType<import('./collab.mjs').createCollab>} collab
 */
export const createPlanLookup = (collab) => ({
  forPull: async (encounterId, difficultyId, startedAt) => {
    if (!collab || !Number.isFinite(startedAt)) return null;
    const id = planDocId(encounterId, difficultyId === 233 ? 16 : difficultyId, weekOf(startedAt));
    if (!id) return null;
    const doc = await collab.peek(PLAN_TYPE, id);
    if (!doc) return null;
    const found = planAssignments(doc.data);
    if (!found.used) return null;
    return { assignments: found.assignments, phaseSkipped: found.phaseSkipped, planId: id, planVersion: doc.version };
  },
  onChange: (fn) =>
    collab.onCommit((change) => {
      if (change.type !== PLAN_TYPE) return;
      const parsed = parsePlanId(change.id);
      if (parsed) fn({ id: change.id, ...parsed, version: change.version });
    }),
});

// ---- The plan list ----------------------------------------------------------------

const POSITIVE = /^[1-9][0-9]{0,7}$/;

/** Counts for the list: `rows`, and the `cds` whose row exists. */
const countsOf = (data) => {
  const rows = isPlain(data?.rows) ? data.rows : {};
  const cds = isPlain(data?.cds) ? Object.values(data.cds) : [];
  return {
    rows: Object.keys(rows).length,
    cds: cds.filter((cd) => isPlain(cd) && typeof cd.row === 'string' && Object.hasOwn(rows, cd.row)).length,
  };
};

/**
 * GET /api/guild/:guild/plans?encounterId=&difficultyId= : the plans that
 * exist (newest week first, at most 200), read through collab so unsaved
 * edits count.
 * @param {object} options
 * @param {string} [options.storage] the server's storage folder (plans live in collab's docs folder)
 * @param {ReturnType<import('./collab.mjs').createCollab>} [options.collab]
 */
export const createPlans = ({ storage, collab } = {}) => {
  void storage;
  const handle = async (req, res, rest, { json, fail, url }) => {
    if (rest.length !== 0 || req.method !== 'GET') return fail(res, 404, 'Unknown API route');
    if (!collab) return fail(res, 503, 'Cooldown plans are not available');
    const q = url?.searchParams ?? new URL(req.url, 'http://x').searchParams;
    const rawE = q.get('encounterId');
    const rawD = q.get('difficultyId');
    const given = [rawE, rawD].filter((v) => v !== null && v !== '');
    let encounterId = null;
    let difficultyId = null;
    if (given.length === 1) return fail(res, 400, 'Pick a boss and difficulty');
    if (given.length === 2) {
      if (!POSITIVE.test(rawE) || !DIFFICULTIES.includes(Number(rawD)) || !/^[0-9]+$/.test(rawD)) {
        return fail(res, 400, 'Pick a boss and difficulty');
      }
      encounterId = Number(rawE);
      difficultyId = Number(rawD);
    }

    const wanted = [];
    for (const id of await collab.listIds(PLAN_TYPE)) {
      const parsed = parsePlanId(id);
      if (!parsed) continue;
      if (encounterId !== null && (parsed.encounterId !== encounterId || parsed.difficultyId !== difficultyId)) continue;
      wanted.push({ id, ...parsed });
    }
    // Newest week first; the rest only to keep the order stable.
    wanted.sort((a, b) => (a.week < b.week ? 1 : a.week > b.week ? -1 : a.encounterId - b.encounterId || a.difficultyId - b.difficultyId));

    const plans = [];
    for (let i = 0; i < wanted.length && plans.length < LIMITS.listMax; i += 25) {
      const docs = await Promise.all(wanted.slice(i, i + 25).map((w) => collab.peek(PLAN_TYPE, w.id)));
      docs.forEach((doc, k) => {
        if (!doc || plans.length >= LIMITS.listMax) return;
        const w = wanted[i + k];
        plans.push({
          id: w.id,
          encounterId: w.encounterId,
          difficultyId: w.difficultyId,
          week: w.week,
          version: doc.version,
          updatedAt: doc.updatedAt ?? null,
          updatedBy: doc.updatedBy ?? null,
          ...countsOf(doc.data),
        });
      });
    }
    return json(res, 200, { plans });
  };
  return { handle };
};
