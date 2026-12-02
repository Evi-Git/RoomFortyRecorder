// [RoomFortyRecorder] The roster (WoWUtils wave 3): two shared document types
// (collab.mjs) and the roster routes.
//
//   roster/team                       the raid team: players, characters, settings
//   setup/<difficultyId>-<yyyy-mm-dd> who plays each boss in one raid week
//
//   GET  /api/guild/:guild/roster/report      the team report (rosterView)
//   POST /api/guild/:guild/roster/refresh     fetch fresh armory data (rosterEdit)
//   GET  /api/guild/:guild/roster/characters  characters seen in our pulls (rosterView)
//
// Shapes: docs/Roster.md, and src/renderer/roster/model.ts in the app (keep
// them in step). Who may change what:
//   - rosterEdit (officers): everything.
//   - rosterView: their own card only: add a card for themselves when they
//     have none, its note, and the characters on it.
//
// FOUNDATION: the doc types below check paths, ids and access. The `server`
// worker hardens value validation (every field, limits) and builds the
// report, refresh and characters routes (character-profiles.mjs).

import { weekOf } from './plans.mjs';

export const ROSTER_TYPE = 'roster';
export const SETUP_TYPE = 'setup';
export const ROSTER_ID = 'team';
export const LIMITS = { players: 60, chars: 200, bosses: 12, seatsPerBoss: 60 };

const DAY = 86400000;
const MAX_WEEKS_AHEAD = 4;

const PLAYER_ID = /^p[a-z0-9]{6,20}$/;
const CHAR_ID = /^h[a-z0-9]{6,20}$/;
const ENCOUNTER_ID = /^[1-9][0-9]{0,7}$/;
const SETUP_ID = /^(14|15|16|17)-([0-9]{4})-([0-9]{2})-([0-9]{2})$/;

const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const own = (v, key) => (isPlain(v) && Object.hasOwn(v, key) ? v[key] : undefined);

/** `{ difficultyId, week }` for a setup doc id (a real Tuesday), or null. */
export const parseSetupId = (id) => {
  const m = typeof id === 'string' ? SETUP_ID.exec(id) : null;
  if (!m) return null;
  const [y, mo, d] = [Number(m[2]), Number(m[3]), Number(m[4])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
  if (date.getUTCDay() !== 2) return null;
  return { difficultyId: Number(m[1]), week: `${m[2]}-${m[3]}-${m[4]}` };
};

// ---- roster/team ----------------------------------------------------------------

const ONLY_OFFICERS = 'Only officers can change that';
const ONLY_OWN = 'You can only change your own roster card';

/** Paths the roster type knows (values are checked by `validateRosterOp`). */
const rosterPathOk = (path) => {
  const [section, id] = path;
  if (section === 'players') return path.length >= 2 && path.length <= 3 && PLAYER_ID.test(id);
  if (section === 'chars') return path.length >= 2 && path.length <= 3 && CHAR_ID.test(id);
  if (section === 'settings') return path.length === 2 && id === 'gearFloor';
  return false;
};

/** FOUNDATION: paths and ids only; the server worker adds every value check. */
export const validateRosterOp = (op) =>
  Array.isArray(op?.path) && rosterPathOk(op.path) ? true : "That isn't part of the roster";

/** The player id of this member's card, or null. */
const cardOf = (data, discordId) => {
  for (const [pid, p] of Object.entries(isPlain(data?.players) ? data.players : {})) {
    if (isPlain(p) && p.discordId === discordId) return pid;
  }
  return null;
};

export const authorizeRosterOp = async (person, op, doc, ctx) => {
  if ((ctx?.id ?? doc?.id) !== ROSTER_ID) return 'Not the roster';
  if (!(await ctx.can(person, 'rosterView'))) return "Your rank can't see the roster";
  if (await ctx.can(person, 'rosterEdit')) return true;
  const data = doc.data ?? {};
  const me = String(person.discordId ?? '');
  const mine = cardOf(data, me);
  const [section, id, field] = op.path;

  if (section === 'players') {
    const existing = own(data.players, id);
    // A card for myself, when I have none.
    if (op.path.length === 2 && op.op === 'set' && existing === undefined) {
      if (mine) return 'You already have a roster card';
      return isPlain(op.value) && op.value.discordId === me ? true : ONLY_OWN;
    }
    if (op.path.length === 3 && op.op === 'set' && field === 'note' && id === mine && mine) return true;
    return mine && id === mine ? ONLY_OFFICERS : ONLY_OWN;
  }
  if (section === 'chars') {
    if (!mine) return ONLY_OWN;
    const existing = own(data.chars, id);
    if (existing !== undefined && existing.player !== mine) return ONLY_OWN;
    if (op.path.length === 2 && op.op === 'set' && own(op.value, 'player') !== mine) return ONLY_OWN;
    if (op.path.length === 3) {
      if (existing === undefined && op.op !== 'del') return ONLY_OWN;
      if (field === 'player' && op.op === 'set' && op.value !== mine) return ONLY_OWN;
    }
    return true;
  }
  return ONLY_OFFICERS;
};

export const rosterDocType = {
  view: async (person, ctx) => ctx?.id === ROSTER_ID && (await ctx.can(person, 'rosterView')) === true,
  authorize: authorizeRosterOp,
  validate: validateRosterOp,
  initial: () => ({ v: 1, players: {}, chars: {}, settings: {} }),
};

// ---- setup/<difficultyId>-<week> ----------------------------------------------------

const setupPathOk = (path) => {
  const [section, enc, pid] = path;
  if (section === 'bosses') return path.length >= 2 && path.length <= 3 && ENCOUNTER_ID.test(enc);
  if (section === 'seats') {
    if (!ENCOUNTER_ID.test(enc ?? '')) return false;
    if (path.length === 2) return true; // a whole boss's seats (del, or set {} to clear)
    return path.length >= 3 && path.length <= 4 && PLAYER_ID.test(pid);
  }
  return false;
};

/** FOUNDATION: paths and ids only; the server worker adds every value check. */
export const validateSetupOp = (op) =>
  Array.isArray(op?.path) && setupPathOk(op.path) ? true : "That isn't part of a setup";

export const authorizeSetupOp = async (person, op, doc, ctx) => {
  const parsed = parseSetupId(ctx?.id ?? doc?.id);
  if (!parsed) return 'Not a setup';
  const current = weekOf((ctx.now ?? Date.now)());
  const latest = new Date(Date.parse(`${current}T00:00:00Z`) + MAX_WEEKS_AHEAD * 7 * DAY).toISOString().slice(0, 10);
  if (parsed.week > latest) return 'That raid week is too far ahead';
  return (await ctx.can(person, 'rosterEdit')) ? true : 'Only officers can change setups';
};

export const setupDocType = {
  view: async (person, ctx) => parseSetupId(ctx?.id) !== null && (await ctx.can(person, 'rosterView')) === true,
  authorize: authorizeSetupOp,
  validate: validateSetupOp,
  initial: () => ({ v: 1, bosses: {}, seats: {} }),
};

/** Register both document types on a collab engine. */
export const registerRosterTypes = (collab) => {
  collab.registerDocType(ROSTER_TYPE, rosterDocType);
  collab.registerDocType(SETUP_TYPE, setupDocType);
};

// ---- Routes -----------------------------------------------------------------------

/**
 * FOUNDATION: answers the routes' shapes with nothing in them. The server
 * worker builds them (character-profiles.mjs).
 * @param {object} options
 * @param {object} options.collab  collab.mjs (peek reads roster/team)
 */
export const createRoster = ({ collab } = {}) => {
  const handle = async (req, res, rest, { json, fail }) => {
    const [first] = rest;
    if (rest.length !== 1) return fail(res, 404, 'Unknown API route');
    if (first === 'report' && req.method === 'GET') {
      const team = await collab?.peek?.(ROSTER_TYPE, ROSTER_ID);
      void team;
      return json(res, 200, {
        updatedAt: null,
        refreshing: false,
        nextRefreshAt: null,
        sources: { armory: 'off', raiderio: 'off' },
        characters: [],
      });
    }
    if (first === 'refresh' && req.method === 'POST') return json(res, 200, { queued: 0, nextRefreshAt: null });
    if (first === 'characters' && req.method === 'GET') return json(res, 200, { characters: [] });
    return fail(res, 404, 'Unknown API route');
  };
  return { handle, close: () => {} };
};
