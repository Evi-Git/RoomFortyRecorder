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

import { weekOf } from './plans.mjs';
import { characterKey } from './members.mjs';
import { CLASS_OF_SPEC } from './plan-info.mjs';
import { createCharacterProfiles } from './character-profiles.mjs';

export const ROSTER_TYPE = 'roster';
export const SETUP_TYPE = 'setup';
export const ROSTER_ID = 'team';
export const LIMITS = { players: 60, chars: 200, bosses: 12, seatsPerBoss: 60, charsPerCard: 8 };

const DAY = 86400000;
const MAX_WEEKS_AHEAD = 4;

const PLAYER_ID = /^p[a-z0-9]{6,20}$/;
// 'prototype' fits the pattern but is never a real id, and no seat op could address it.
const RESERVED_IDS = new Set(['prototype', 'constructor', '__proto__']);
const playerIdOk = (id) => typeof id === 'string' && PLAYER_ID.test(id) && !RESERVED_IDS.has(id);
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

// ---- Validation helpers ----------------------------------------------------------------

// eslint-disable-next-line no-control-regex -- the point is to refuse control characters
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
const DISCORD_ID = /^\d{5,25}$/;
const CLASS_TOKEN = /^[A-Z]{0,20}$/;
const ROLES = ['tank', 'healer', 'melee', 'ranged'];
const STATUSES = ['main', 'alt', 'inactive'];
const LOCKS = ['in', 'out'];

const str = (v, min, max) => typeof v === 'string' && v.length >= min && v.length <= max && !CONTROL.test(v);
/** A name: not blank once trimmed. `exact` also refuses leading/trailing spaces. */
const nameStr = (v, max, exact = false) => str(v, 1, max) && v.trim().length > 0 && (!exact || v === v.trim());
const int = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
const finite = (v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1e9;
const countOf = (v) => (isPlain(v) ? Object.keys(v).length : 0);

const MSG = {
  notRoster: "That isn't part of the roster",
  notSetup: "That isn't part of a setup",
  name: 'A name must be 1 to 24 characters',
  charName: 'A character name must be 1 to 24 characters, with no spaces at the ends',
  discordTaken: 'That member already has a roster card',
  role: 'A role must be tank, healer, melee or ranged',
  discordId: 'That is not a member id',
  note: 'A note can be at most 120 characters',
  order: 'An order must be a number',
  realm: 'A realm name can be at most 40 characters',
  class: 'A class must be a class token such as PALADIN, or empty',
  spec: 'A spec must be a whole number from 0 to 99999',
  status: 'A status must be main, alt or inactive',
  player: 'A character needs a player id',
  floor: 'The gear floor must be a whole number from 1 to 999',
  shape: "That doesn't look like a roster entry",
  notDeletable: "That can't be removed on its own",
  bossName: 'A boss name must be 1 to 60 characters',
  bool: 'That must be true or false',
  seatChar: 'A seat needs a character id or none',
  lock: 'A lock must be in, out or none',
  seatIn: 'A seat must say whether the player is in',
  seats: 'A boss can seat at most 60 players',
};

// field -> [validator for a `set` value, message]
const PLAYER_FIELDS = {
  name: [(v) => nameStr(v, 24), MSG.name],
  role: [(v) => ROLES.includes(v), MSG.role],
  discordId: [(v) => v === null || (typeof v === 'string' && DISCORD_ID.test(v)), MSG.discordId],
  note: [(v) => str(v, 0, 120), MSG.note],
  order: [finite, MSG.order],
};
const CHAR_FIELDS = {
  player: [(v) => playerIdOk(v), MSG.player],
  name: [(v) => nameStr(v, 24, true), MSG.charName],
  realm: [(v) => str(v, 0, 40), MSG.realm],
  class: [(v) => typeof v === 'string' && CLASS_TOKEN.test(v), MSG.class],
  spec: [(v) => int(v, 0, 99999), MSG.spec],
  status: [(v) => STATUSES.includes(v), MSG.status],
};
const BOSS_FIELDS = {
  name: [(v) => nameStr(v, 60), MSG.bossName],
  order: [finite, MSG.order],
  off: [(v) => typeof v === 'boolean', MSG.bool],
};
const SEAT_FIELDS = {
  in: [(v) => typeof v === 'boolean', MSG.seatIn],
  char: [(v) => v === null || (typeof v === 'string' && CHAR_ID.test(v)), MSG.seatChar],
  lock: [(v) => v === null || LOCKS.includes(v), MSG.lock],
};

/** Every field of `fields` is checked; `required` must be present; nothing else is allowed. */
const checkEntry = (fields, required, value) => {
  if (!isPlain(value)) return MSG.shape;
  for (const key of Object.keys(value)) if (!Object.hasOwn(fields, key)) return MSG.shape;
  for (const key of required) if (!Object.hasOwn(value, key)) return MSG.shape;
  for (const [key, v] of Object.entries(value)) {
    const [ok, message] = fields[key];
    if (!ok(v)) return message;
  }
  return true;
};

/** Validate a `set`/`del` on an entry or one field of it. */
const checkFieldOp = (op, def, notPart) => {
  const { fields, required, del } = def;
  if (op.path.length === 2) {
    if (op.op === 'del') return true;
    if (op.op === 'set') return checkEntry(fields, required, op.value);
    return notPart;
  }
  const field = op.path[2];
  if (!Object.hasOwn(fields, field)) return notPart;
  if (op.op === 'set') {
    const [ok, message] = fields[field];
    return ok(op.value) ? true : message;
  }
  if (op.op === 'del') return del.includes(field) ? true : MSG.notDeletable;
  return notPart;
};

const PLAYER_DEF = { fields: PLAYER_FIELDS, required: ['name', 'role', 'discordId', 'note', 'order'], del: [] };
const CHAR_DEF = { fields: CHAR_FIELDS, required: ['player', 'name', 'realm', 'class', 'spec', 'status'], del: [] };
const BOSS_DEF = { fields: BOSS_FIELDS, required: ['name', 'order', 'off'], del: [] };
// A seat may leave out `char` and `lock` (they mean "their main" and "not pinned").
const SEAT_DEF = { fields: SEAT_FIELDS, required: ['in'], del: ['char', 'lock'] };

// ---- roster/team ----------------------------------------------------------------

const ONLY_OFFICERS = 'Only officers can change that';
const ONLY_OWN = 'You can only change your own roster card';
const NO_PLAYER = "That player isn't on the roster";
const NO_CHAR = "That character isn't on the roster";
const FULL = 'The roster is full';
const HAS_CHARS = "Remove that player's characters first";

/** Paths the roster type knows (values are checked by `validateRosterOp`). */
const rosterPathOk = (path) => {
  const [section, id] = path;
  if (section === 'players') return path.length >= 2 && path.length <= 3 && playerIdOk(id);
  if (section === 'chars') return path.length >= 2 && path.length <= 3 && CHAR_ID.test(id);
  if (section === 'settings') return path.length === 2 && id === 'gearFloor';
  return false;
};

/** Does this op change the roster in a way the type allows? true, or the message to show. */
export const validateRosterOp = (op) => {
  if (!Array.isArray(op?.path) || !rosterPathOk(op.path)) return MSG.notRoster;
  if (op.op === 'inc') return MSG.notRoster; // nothing on the roster is a count
  const [section] = op.path;
  if (section === 'settings') {
    if (op.op === 'del') return true;
    return op.op === 'set' && int(op.value, 1, 999) ? true : MSG.floor;
  }
  return checkFieldOp(op, section === 'players' ? PLAYER_DEF : CHAR_DEF, MSG.notRoster);
};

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
  const officer = await ctx.can(person, 'rosterEdit');
  const data = doc.data ?? {};
  const me = String(person.discordId ?? '');
  const mine = officer ? null : cardOf(data, me);
  const [section, id, field] = op.path;
  const whole = op.path.length === 2;

  if (section === 'players') {
    const existing = own(data.players, id);
    // A field of someone who isn't there would leave a half-made card.
    if (!whole && op.op !== 'del' && existing === undefined) return NO_PLAYER;
    if (whole && op.op === 'set' && existing === undefined && countOf(data.players) + 1 > LIMITS.players) return FULL;
    // A card with characters on it is removed after them (removePlayer sends them first).
    if (officer && whole && op.op === 'del' && existing !== undefined) {
      if (Object.values(isPlain(data.chars) ? data.chars : {}).some((c) => isPlain(c) && c.player === id)) return HAS_CHARS;
    }
    // One card per member: an officer can't put a member id on two cards (a raider's own card is covered below).
    const nextId = whole && op.op === 'set' ? op.value.discordId : field === 'discordId' && op.op === 'set' ? op.value : null;
    if (officer && typeof nextId === 'string') {
      for (const [otherId, other] of Object.entries(isPlain(data.players) ? data.players : {})) {
        if (otherId !== id && isPlain(other) && other.discordId === nextId) return MSG.discordTaken;
      }
    }
    if (officer) return true;
    // A card for myself, when I have none.
    if (whole && op.op === 'set' && existing === undefined) {
      if (cardOf(data, me)) return 'You already have a roster card';
      return op.value.discordId === me ? true : ONLY_OWN;
    }
    if (op.path.length === 3 && op.op === 'set' && field === 'note' && mine && id === mine) return true;
    return mine && id === mine ? ONLY_OFFICERS : ONLY_OWN;
  }

  if (section === 'chars') {
    const existing = own(data.chars, id);
    if (!whole && op.op !== 'del' && existing === undefined) return NO_CHAR;
    // The card a character ends up on must exist.
    const target = whole && op.op === 'set' ? op.value.player : field === 'player' && op.op === 'set' ? op.value : existing?.player;
    if (op.op === 'set' && !Object.hasOwn(isPlain(data.players) ? data.players : {}, target)) return NO_PLAYER;
    if (whole && op.op === 'set' && existing === undefined && countOf(data.chars) + 1 > LIMITS.chars) return FULL;
    // The same character (name + realm) never twice, on one card or two.
    if (op.op === 'set' && (whole || field === 'name' || field === 'realm')) {
      const next = whole ? op.value : { ...existing, [field]: op.value };
      const key = characterKey(next.name, next.realm);
      for (const [otherId, other] of Object.entries(isPlain(data.chars) ? data.chars : {})) {
        if (otherId === id || !isPlain(other) || characterKey(other.name, other.realm) !== key) continue;
        const card = own(data.players, other.player)?.name ?? 'another';
        return `${next.realm ? `${next.name}-${next.realm}` : next.name} is already on ${card}'s card`;
      }
    }
    if (officer) return true;
    // Raiders: only on their own card, never moving a character to or from another card.
    if (!mine) return ONLY_OWN;
    if (existing !== undefined && existing.player !== mine) return ONLY_OWN;
    if (op.op === 'set' && target !== mine) return ONLY_OWN;
    if (whole && op.op === 'set' && existing === undefined) {
      const onCard = Object.values(isPlain(data.chars) ? data.chars : {}).filter((c) => isPlain(c) && c.player === mine).length;
      if (onCard >= LIMITS.charsPerCard) return `You can have at most ${LIMITS.charsPerCard} characters on your card`;
    }
    return true;
  }

  // settings
  return officer ? true : ONLY_OFFICERS;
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
    if (path.length === 2) return true; // a whole boss's seats (del, or set to clear / carry forward)
    return path.length >= 3 && path.length <= 4 && playerIdOk(pid);
  }
  return false;
};

/** Does this op change a setup in a way the type allows? true, or the message to show. */
export const validateSetupOp = (op) => {
  if (!Array.isArray(op?.path) || !setupPathOk(op.path)) return MSG.notSetup;
  if (op.op === 'inc') return MSG.notSetup;
  const [section] = op.path;
  if (section === 'bosses') return checkFieldOp(op, BOSS_DEF, MSG.notSetup);
  if (op.path.length === 2) {
    // The seats of one boss: gone, or a whole map of seats.
    if (op.op === 'del') return true;
    if (op.op !== 'set') return MSG.notSetup;
    if (!isPlain(op.value)) return MSG.shape;
    if (Object.keys(op.value).length > LIMITS.seatsPerBoss) return MSG.seats;
    for (const [pid, seat] of Object.entries(op.value)) {
      if (!playerIdOk(pid)) return MSG.shape;
      const problem = checkEntry(SEAT_FIELDS, SEAT_DEF.required, seat);
      if (problem !== true) return problem;
    }
    return true;
  }
  // ['seats', enc, pid] or ['seats', enc, pid, field]
  if (op.path.length === 3) {
    if (op.op === 'del') return true;
    return op.op === 'set' ? checkEntry(SEAT_FIELDS, SEAT_DEF.required, op.value) : MSG.notSetup;
  }
  const field = op.path[3];
  if (!Object.hasOwn(SEAT_FIELDS, field)) return MSG.notSetup;
  if (op.op === 'set') return SEAT_FIELDS[field][0](op.value) ? true : SEAT_FIELDS[field][1];
  if (op.op === 'del') return SEAT_DEF.del.includes(field) ? true : MSG.notDeletable;
  return MSG.notSetup;
};

const NO_BOSS_ENTRY = "That boss isn't on this setup";
const NO_SEAT = "That seat isn't on this setup";
const SETUP_FULL = 'This setup is full';

export const authorizeSetupOp = async (person, op, doc, ctx) => {
  const parsed = parseSetupId(ctx?.id ?? doc?.id);
  if (!parsed) return 'Not a setup';
  const current = weekOf((ctx.now ?? Date.now)());
  const latest = new Date(Date.parse(`${current}T00:00:00Z`) + MAX_WEEKS_AHEAD * 7 * DAY).toISOString().slice(0, 10);
  if (parsed.week > latest) return 'That raid week is too far ahead';
  if (!(await ctx.can(person, 'rosterEdit'))) return 'Only officers can change setups';

  const data = doc.data ?? {};
  const [section, enc, pid, field] = op.path;
  if (section === 'bosses') {
    const existing = own(data.bosses, enc);
    if (op.path.length === 3 && op.op !== 'del' && existing === undefined) return NO_BOSS_ENTRY;
    if (op.path.length === 2 && op.op === 'set' && existing === undefined && countOf(data.bosses) + 1 > LIMITS.bosses) return SETUP_FULL;
    return true;
  }
  const boss = own(data.seats, enc);
  // A boss's seats appearing: at most as many bosses as a setup holds.
  // Empty seat maps (left behind by an undo) don't count.
  const filled = isPlain(data.seats) ? Object.values(data.seats).filter((s) => countOf(s) > 0).length : 0;
  if (countOf(boss) === 0 && op.op !== 'del' && filled + 1 > LIMITS.bosses) return SETUP_FULL;
  if (op.path.length >= 3) {
    const seat = own(boss, pid);
    if (op.path.length === 4 && op.op !== 'del' && seat === undefined) return NO_SEAT;
    if (op.path.length === 3 && op.op === 'set' && seat === undefined && countOf(boss) + 1 > LIMITS.seatsPerBoss) return SETUP_FULL;
  }
  void field;
  return true;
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

const SEEN_REPORTS = 40; // newest pulls read for GET /characters
const SEEN_SCAN = 400; // pulls looked at, whether or not their report exists
const SEEN_MAX = 200;
const lower = (v) => String(v ?? '').trim().toLowerCase();

/**
 * @param {object} options
 * @param {object} options.collab  collab.mjs (peek reads roster/team; onCommit)
 * @param {() => object} [options.pullDesk]
 * @param {object} [options.members]  members.mjs
 * @param {object} [options.hub]  live.mjs (broadcast)
 * @param {object} [options.env]
 * @param {string} [options.storage]
 * @param {() => boolean} [options.simsReady]  our own sims can run (simc-queue.mjs)
 * @param {object} [options.profileOptions] test hooks for character-profiles (fetchImpl, now, limits, log, warn)
 */
export const createRoster = ({ collab, pullDesk = () => null, members = null, hub = null, env = {}, storage, simsReady, profileOptions = {} } = {}) => {
  /** The roster's characters that count (not inactive): [{ key, name, realm, class, spec }]. */
  const rosterChars = async () => {
    const team = await collab?.peek?.(ROSTER_TYPE, ROSTER_ID);
    const chars = isPlain(team?.data?.chars) ? Object.values(team.data.chars) : [];
    return chars
      .filter((c) => isPlain(c) && c.status !== 'inactive' && typeof c.name === 'string')
      .map((c) => ({ key: characterKey(c.name, c.realm), name: c.name, realm: c.realm ?? '', class: c.class ?? '', spec: c.spec ?? 0 }));
  };

  const profiles = storage
    ? createCharacterProfiles({
        storage,
        env,
        pullDesk,
        members,
        rosterChars,
        onUpdate: () => hub?.broadcast?.('rosterReport', {}),
        simsReady,
        ...profileOptions,
      })
    : null;
  const stopListening = collab?.onCommit?.((change) => {
    if (change.type === ROSTER_TYPE && change.id === ROSTER_ID) profiles?.rosterChanged();
  });
  profiles?.start();

  const seen = async () => {
    const desk = pullDesk();
    const byName = new Map();
    const pulls = (desk?.pullsFor?.() ?? []).filter((p) => !p.reset).sort((a, b) => b.startedAt - a.startedAt);
    let read = 0;
    let scanned = 0;
    for (const p of pulls) {
      if (read >= SEEN_REPORTS || scanned >= SEEN_SCAN) break;
      scanned += 1;
      // eslint-disable-next-line no-await-in-loop
      const list = await desk.rosterOf?.(p.id);
      if (!list) continue;
      read += 1;
      for (const person of list) {
        const key = lower(person?.name);
        if (!key) continue;
        const e = byName.get(key) ?? { name: String(person.name).trim(), specId: 0, pulls: 0, lastSeenAt: p.startedAt };
        if (!e.specId && person.specId > 0) e.specId = person.specId;
        e.pulls += 1;
        byName.set(key, e);
      }
    }
    const linked = new Map();
    for (const c of members?.allCharacters?.() ?? []) linked.set(lower(c.name), [...(linked.get(lower(c.name)) ?? []), c]);
    // The guild's members (Blizzard), offered to pick from: nothing is added by itself.
    // Waits a few seconds at most: a slow Blizzard answer comes on a later open.
    const { members: inGuild = [], status: guild = null } = (await profiles?.guildMembers?.({ quick: true }).catch(() => null)) ?? {};
    const guildByName = new Map();
    for (const g of inGuild) guildByName.set(lower(g.name), [...(guildByName.get(lower(g.name)) ?? []), g]);
    const guildByKey = new Map(inGuild.map((g) => [characterKey(g.name, g.realm), g]));
    // Linked characters by name and realm: a name two members linked (on different realms) still finds its member.
    const linkedByKey = new Map((members?.allCharacters?.() ?? []).filter((c) => c.realm).map((c) => [characterKey(c.name, c.realm), c]));
    const memberOf = (c) => (c ? { discordId: c.discordId, userName: c.userName } : null);
    const fromGuild = (g) => (g ? { inGuild: true, level: g.level ?? null } : { inGuild: false, level: null });
    const out = [];
    for (const [key, e] of byName) {
      const one = linked.get(key)?.length === 1 ? linked.get(key)[0] : null;
      // The log has no realm: a linked character, else the guild's only member of that name, gives it.
      const g = one?.realm ? guildByKey.get(characterKey(one.name, one.realm)) ?? null : guildByName.get(key)?.length === 1 ? guildByName.get(key)[0] : null;
      const realm = one?.realm || g?.realm || '';
      out.push({
        name: e.name,
        realm,
        class: CLASS_OF_SPEC.get(e.specId) || g?.class || '',
        specId: e.specId,
        lastSeenAt: e.lastSeenAt,
        pulls: e.pulls,
        member: memberOf(one ?? (realm ? linkedByKey.get(characterKey(e.name, realm)) : null)),
        ...fromGuild(g),
      });
    }
    // Linked characters never seen in a pull.
    for (const [key, list] of linked) {
      if (byName.has(key) || list.length !== 1) continue;
      const c = list[0];
      const g = c.realm ? guildByKey.get(characterKey(c.name, c.realm)) ?? null : guildByName.get(key)?.length === 1 ? guildByName.get(key)[0] : null;
      out.push({ name: c.name, realm: c.realm || g?.realm || '', class: g?.class ?? '', specId: 0, lastSeenAt: 0, pulls: 0, member: memberOf(c), ...fromGuild(g) });
    }
    const sorted = out.sort((a, b) => b.lastSeenAt - a.lastSeenAt || b.pulls - a.pulls || a.name.localeCompare(b.name)).slice(0, SEEN_MAX);
    // Then the guild's other members, highest level first.
    const listed = new Set(sorted.map((c) => (c.realm ? characterKey(c.name, c.realm) : null)).filter(Boolean));
    const rest = inGuild
      .filter((g) => !listed.has(characterKey(g.name, g.realm)))
      .sort((a, b) => (b.level ?? 0) - (a.level ?? 0) || a.name.localeCompare(b.name))
      .map((g) => {
        const m = linkedByKey.get(characterKey(g.name, g.realm));
        return { name: g.name, realm: g.realm, class: g.class, specId: 0, lastSeenAt: 0, pulls: 0, member: memberOf(m), inGuild: true, level: g.level ?? null };
      });
    return { characters: [...sorted, ...rest], guild };
  };

  const handle = async (req, res, rest, { json, fail, readBody }) => {
    const [first] = rest;
    if (rest.length !== 1) return fail(res, 404, 'Unknown API route');
    if (first === 'report' && req.method === 'GET') {
      if (!profiles) return fail(res, 503, 'The roster report is not available');
      return json(res, 200, await profiles.report(await rosterChars()));
    }
    if (first === 'refresh' && req.method === 'POST') {
      if (!profiles) return fail(res, 503, 'The roster report is not available');
      let body;
      try {
        body = (await readBody(req, 32 * 1024)) ?? {};
      } catch (error) {
        return /too large/i.test(error?.message || '') ? fail(res, 413, 'Request body too large') : fail(res, 400, 'Invalid JSON');
      }
      if (!isPlain(body)) return fail(res, 400, 'Expected a JSON object');
      const keys = body.keys;
      if (keys !== undefined && (!Array.isArray(keys) || keys.length > LIMITS.chars || keys.some((k) => typeof k !== 'string' || k.length > 100))) {
        return fail(res, 400, 'keys must be a list of character keys');
      }
      if (Array.isArray(keys) && keys.length === 0) return json(res, 200, { queued: 0, nextRefreshAt: null });
      const result = await profiles.refresh(await rosterChars(), keys);
      if (!result.ok) return json(res, result.status, { error: result.message, nextRefreshAt: result.nextRefreshAt ?? null });
      return json(res, 200, { queued: result.queued, nextRefreshAt: result.nextRefreshAt, ...(result.running ? { running: true } : {}) });
    }
    if (first === 'characters' && req.method === 'GET') return json(res, 200, await seen());
    return fail(res, 404, 'Unknown API route');
  };
  return {
    handle,
    profiles,
    flush: () => profiles?.flush?.(),
    close: () => {
      stopListening?.();
      return profiles?.close();
    },
  };
};
