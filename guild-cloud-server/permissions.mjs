// [RoomFortyRecorder] Who can do what, edited by the owner in the app (Admin
// page). One file: <storage>/permissions.json (version 2).
//
//   GUILD_CLOUD_OWNER_IDS  Discord user IDs (comma-separated) with every
//                          capability, always, and the only ones who can edit
//                          this or "view as" a bucket.
//
// Discord roles only decide who may sign in and drop each person into a
// preset "bucket" (a rank such as Trial, Raider, Officer): the role map is
// { discord role name (lower case): bucket id }. A person's grants are the
// union of their buckets' grants, then the owner's per-person overrides
// ({ capability: true | false }, kept by members.mjs), then IMPLIES.
//
// Until the owner first saves, the buckets and role map are derived in memory
// from the old setup (a version 1 permissions.json, or the .env role lists),
// so nothing changes on update: see `deriveV2`. The first save writes
// version 2 and keeps the old file as permissions.v1.json.
//
// "View as": the owner's app sends `X-View-As-Role: <bucket id>`, and every
// check for that request answers as exactly that bucket's grants (no
// overrides). Admin routes ignore it, so the owner can always switch back.

import { constants as fsConstants } from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { readJsonSafe, writeJsonSafe } from './safe-json.mjs';

export const EVERYONE = '@everyone';

const list = (value) =>
  String(value ?? '')
    .split(',')
    .map((role) => role.trim().toLowerCase())
    .filter(Boolean);

// An empty .env list meant "everyone" for these settings.
const orEveryone = (roles) => (roles.length ? roles : [EVERYONE]);

// The .env settings that name Discord roles, with what each falls back to when
// it is not set at all. A role is matched the way `granted` does it: names are
// trimmed and lower-cased, and compared whole ("Raider+" is a different role
// from "Raider").
const ROLE_SETTINGS = [
  { name: 'GUILD_CLOUD_DISCORD_ALLOWED_ROLES', fallback: '' },
  { name: 'GUILD_CLOUD_LIVE_VIEWER_ROLES', fallback: 'Raider+,Officer' },
  // Unset, this follows the live viewer roles, which are checked above.
  { name: 'GUILD_CLOUD_PULLDESK_EDITOR_ROLES', fallback: '', inherits: true },
  { name: 'GUILD_CLOUD_COACH_OFFICER_ROLES', fallback: 'Officer' },
  { name: 'GUILD_CLOUD_RECRUIT_ROLES', fallback: 'Officer' },
];

/**
 * One warning line per configured role name that matches no Discord role, so a
 * typo ("Raider +") is seen at start-up instead of silently locking people out.
 * `discordRoleNames` are the guild's role names as Discord has them.
 */
export const unmatchedRoleWarnings = (env = {}, discordRoleNames = []) => {
  const known = new Set(discordRoleNames.map((name) => String(name).trim().toLowerCase()));
  const shown = discordRoleNames.map((name) => String(name).trim()).filter((name) => name && name !== EVERYONE);
  const lines = [];
  for (const setting of ROLE_SETTINGS) {
    const value = env[setting.name];
    const isDefault = value === undefined || value === null;
    if (isDefault && setting.inherits) continue;
    for (const raw of String(isDefault ? setting.fallback : value).split(',')) {
      const role = raw.trim();
      if (!role || role.toLowerCase() === EVERYONE || known.has(role.toLowerCase())) continue;
      lines.push(
        `[guild-cloud] Role "${role}" in ${setting.name}${isDefault ? ' (default)' : ''} matches no Discord role (roles: ${shown.join(', ')})`,
      );
    }
  }
  return lines;
};

/** The capabilities, in the order the Admin page shows them. */
export const capabilities = (env = {}) => {
  const liveViewers = list(env.GUILD_CLOUD_LIVE_VIEWER_ROLES ?? 'Raider+,Officer');
  const editors = list(
    env.GUILD_CLOUD_PULLDESK_EDITOR_ROLES ?? env.GUILD_CLOUD_LIVE_VIEWER_ROLES ?? 'Raider+,Officer',
  );
  const officers = list(env.GUILD_CLOUD_COACH_OFFICER_ROLES ?? 'Officer');
  const recruiters = list(env.GUILD_CLOUD_RECRUIT_ROLES ?? 'Officer');
  return [
    {
      key: 'analysisView',
      group: 'Analysis',
      label: 'See Analysis',
      help: 'Pull reports, Night summary, Progression and the Journal.',
      defaults: [EVERYONE],
    },
    {
      key: 'analysisEdit',
      group: 'Analysis',
      label: 'Edit Analysis',
      help: 'Boss settings, the avoidable list, cooldown notes, imports, Re-run and the combat potion list.',
      defaults: orEveryone(editors),
    },
    {
      key: 'watcherManage',
      group: 'Analysis',
      label: 'Manage top-guild watcher',
      help: 'Pick the guilds Progression compares against and run the crawl.',
      defaults: orEveryone(officers),
    },
    {
      key: 'liveWatch',
      group: 'Live',
      label: 'Watch live streams',
      help: 'See and watch who is live. Anyone signed in can go live.',
      defaults: orEveryone(liveViewers),
    },
    {
      key: 'videoManage',
      group: 'Recordings',
      label: 'Manage anyone’s recordings',
      help: 'Delete, protect, tag or replace recordings other people uploaded (everyone can manage their own).',
      defaults: orEveryone(officers),
    },
    {
      key: 'chatModerate',
      group: 'Recordings',
      label: 'Delete anyone’s chat messages',
      help: 'Remove video chat messages other people wrote (everyone can delete their own).',
      defaults: orEveryone(officers),
    },
    {
      key: 'clipSendOwn',
      group: 'Coaching',
      label: 'Send clips to their own channel',
      help: 'Send to Discord, to the personal channel an officer mapped for them.',
      defaults: [EVERYONE],
    },
    {
      key: 'clipSendAny',
      group: 'Coaching',
      label: 'Send clips to any channel',
      help: 'Any raider’s channel or a main text channel (the channel override).',
      defaults: orEveryone(officers),
    },
    {
      key: 'clipChannels',
      group: 'Coaching',
      label: 'Edit personal channels',
      help: 'Map raiders to their personal Discord channels.',
      defaults: orEveryone(officers),
    },
    {
      key: 'flagsModerate',
      group: 'Coaching',
      label: 'Edit anyone’s flags',
      help: 'Rename or delete flags other people made (everyone can edit their own).',
      defaults: orEveryone(officers),
    },
    {
      key: 'recruit',
      group: 'Recruiting',
      label: 'Recruiting page',
      help: 'The /recruit web page.',
      defaults: orEveryone(recruiters),
    },
    // Wave 1 (WoWUtils replacement). No .env setting behind these: the
    // migration gives them to buckets itself (see `deriveV2`).
    {
      key: 'planView',
      group: 'Plans',
      label: 'See cooldown plans',
      help: "Open the raid's cooldown plans and strategy guides, and your own assignments.",
      defaults: [],
    },
    {
      key: 'planEditOwn',
      group: 'Plans',
      label: 'Edit their own plan rows',
      help: 'Move their own cooldowns on a plan.',
      defaults: [],
    },
    {
      key: 'planEditAll',
      group: 'Plans',
      label: "Edit everyone's plan rows",
      help: "Move anyone's cooldowns, add and remove rows, change boss timelines, write strategy guides.",
      defaults: [],
    },
    {
      key: 'charactersManage',
      group: 'People',
      label: 'Link characters to people',
      help: 'Add or remove which WoW characters belong to which member.',
      defaults: [],
    },
    // Wave 3 (roster). Added to a saved permissions.json by `upgradeModel`.
    {
      key: 'rosterView',
      group: 'Roster',
      label: 'See the roster',
      help: 'Open the raid team, setups and the team report, and edit their own roster card.',
      defaults: [],
      since: 3,
      // Whoever may see cooldown plans (a rank the owner emptied stays empty).
      upgrade: (grants) => grants.has('planView'),
    },
    {
      key: 'rosterEdit',
      group: 'Roster',
      label: 'Edit the roster and setups',
      help: "Add and remove players, change anyone's characters, build setups and refresh the team report.",
      defaults: [],
      since: 3,
      upgrade: (grants) => grants.has('planEditAll'),
    },
    // Wave 4 (calendar). Each rank starts with what it has on the roster.
    {
      key: 'calendarView',
      group: 'Calendar',
      label: 'See the calendar',
      help: "See raid nights, everyone's signups and attendance, and answer for themselves.",
      defaults: [],
      since: 4,
      upgrade: (grants) => grants.has('rosterView'),
    },
    {
      key: 'calendarEdit',
      group: 'Calendar',
      label: 'Run the calendar',
      help: "Change the raid schedule, add or cancel nights, answer for anyone and correct attendance.",
      defaults: [],
      since: 4,
      upgrade: (grants) => grants.has('rosterEdit'),
    },
    // Wave 5 (loot). Each rank starts with what it has on the roster. Raiders
    // see only their own loot data; lootEdit sees and runs everyone's.
    {
      key: 'lootView',
      group: 'Loot',
      label: 'See their own loot',
      help: 'Open the Loot page: their own wishlist, sims and loot history, and import their own sims.',
      defaults: [],
      since: 5,
      upgrade: (grants) => grants.has('rosterView'),
    },
    {
      key: 'lootEdit',
      group: 'Loot',
      label: "See and run everyone's loot",
      help: "See and edit everyone's wishlists and sims, the Team view, sim gains on setups, the loot ledger and Loot settings.",
      defaults: [],
      since: 5,
      upgrade: (grants) => grants.has('rosterEdit'),
    },
  ];
};

/**
 * The capability list's level. A saved permissions.json records the level it
 * was saved at (`capsLevel`; none = 2, wave 1). A capability with a higher
 * `since` is new to that file: `upgradeModel` gives it to the buckets its
 * `upgrade(grants)` picks, in memory, and the next save writes it down.
 */
export const CAPS_LEVEL = 5;

/** A saved model with the capabilities added since `level` (a copy). */
export const upgradeModel = (model, caps, level) => {
  const added = caps.filter((cap) => Number.isInteger(cap.since) && cap.since > level && typeof cap.upgrade === 'function');
  if (!added.length) return model;
  const order = caps.map((c) => c.key);
  return {
    ...model,
    buckets: model.buckets.map((bucket) => {
      const grants = new Set(bucket.grants);
      // One level at a time, so a level-4 rule sees what level 3 handed out.
      for (const lvl of [...new Set(added.map((cap) => cap.since))].sort((a, b) => a - b)) {
        const before = new Set(grants);
        for (const cap of added) if (cap.since === lvl && cap.upgrade(before)) grants.add(cap.key);
      }
      return { ...bucket, grants: order.filter((key) => grants.has(key)) };
    }),
  };
};


/**
 * A capability that only works together with these others. It counts only
 * when the other is also allowed, after the person's overrides.
 */
export const IMPLIES = {
  analysisEdit: ['analysisView'],
  watcherManage: ['analysisView'],
  planEditOwn: ['planView'],
  planEditAll: ['planView'],
  rosterEdit: ['rosterView'],
  // The calendar reads the roster (cards, names), so it counts only with rosterView.
  calendarView: ['rosterView'],
  calendarEdit: ['calendarView', 'rosterView'],
  // Loot reads the roster (cards, characters), so it counts only with rosterView.
  lootView: ['rosterView'],
  lootEdit: ['lootView', 'rosterView'],
};

/** The bucket everyone's own (`@everyone`) grants were moved into. */
export const MEMBER_BUCKET = 'member';
const BUCKET_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const MAX_BUCKETS = 20;
const MAX_ROLE_MAP = 100;
const MAX_RANK = 1000000;
const OFFICER_LIKE = /officer|admin|leader|guild ?master|\bgm\b|council|owner|\blead\b/i;
const NO_SIGN_IN_MESSAGE = 'At least one Discord role must be able to sign in';

const cleanRole = (role) => String(role ?? '').trim().toLowerCase().slice(0, 100);

// Role names are user-controlled keys ("constructor", "__proto__"): keep them
// in objects with no prototype and always ask with Object.hasOwn.
const dict = (entries = []) => {
  const out = Object.create(null);
  for (const [key, value] of entries) out[key] = value;
  return out;
};
const has = (object, key) => Object.hasOwn(object, key);

/** A bucket id from a role name: "Raider+" -> "raider-plus". */
export const slugOf = (name) => {
  const slug = String(name ?? '')
    .toLowerCase()
    .replace(/\+/g, ' plus ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
  return slug || 'role';
};

const titleCase = (name) =>
  String(name)
    .split(' ')
    .map((word) => (word ? word[0].toUpperCase() + word.slice(1) : word))
    .join(' ');

/**
 * Run `fn` over `items` with at most `limit` at a time, and stop waiting after
 * `ms` (items not done by then are `undefined`; they keep running and only
 * fill caches). Used so listing everyone's Discord roles can't hang a request.
 */
export const mapLimit = async (items, limit, fn, ms) => {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      try {
        results[i] = await fn(items[i], i);
      } catch {
        results[i] = undefined;
      }
    }
  };
  const workers = Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  let timer;
  await Promise.race([
    workers,
    new Promise((resolve) => {
      timer = setTimeout(resolve, ms);
    }),
  ]);
  clearTimeout(timer);
  return results;
};

/**
 * The buckets and role map that give every person exactly the access they
 * have today, derived from the version 1 setup: the saved table `savedV1`
 * ({ grants: { cap: roles[] } }) or, where a capability isn't in it, that
 * capability's .env default. Pure: nothing is read or written.
 *
 *  - One bucket per role named in any grant list (not `@everyone`): the
 *    capabilities whose list has that role or `@everyone`.
 *  - A `member` bucket with the `@everyone` grants, lowest rank.
 *  - roleMap: every sign-in role (GUILD_CLOUD_DISCORD_ALLOWED_ROLES) -> its
 *    own bucket, else `member`.
 *  - grantOnly (not in the contract): a role that had grants but is not a
 *    sign-in role. It must keep adding its bucket for people who got in by
 *    another role, or they would lose what they have today; it still lets
 *    nobody in.
 *  - The new capabilities: planView and planEditOwn for every bucket,
 *    planEditAll and charactersManage for buckets that have videoManage.
 *
 * `discordRoles` ([{ name, position }]) only names and ranks the buckets.
 */
export const deriveV2 = ({ caps, savedV1 = null, env = {}, discordRoles = [] }) => {
  const grantsFor = (cap) => {
    const stored = savedV1?.grants?.[cap.key];
    return Array.isArray(stored) ? stored : cap.defaults;
  };
  const everyone = new Set();
  const byRole = new Map();
  for (const cap of caps) {
    for (const entry of grantsFor(cap)) {
      if (entry === EVERYONE) everyone.add(cap.key);
      // A name that isn't already trimmed and lower-case never matched a
      // person's role in version 1 (their names are), so it grants nothing.
      else if (typeof entry === 'string' && entry && entry === entry.trim().toLowerCase()) {
        if (!byRole.has(entry)) byRole.set(entry, new Set());
        byRole.get(entry).add(cap.key);
      }
    }
  }

  const withNew = (set) => {
    set.add('planView');
    set.add('planEditOwn');
    if (set.has('videoManage')) {
      set.add('planEditAll');
      set.add('charactersManage');
    }
    // Wave 3: the same rules as upgradeModel uses for a saved file (every
    // derived bucket has planView, added just above).
    set.add('rosterView');
    if (set.has('planEditAll')) set.add('rosterEdit');
    // Wave 4: the calendar follows the roster.
    set.add('calendarView');
    if (set.has('rosterEdit')) set.add('calendarEdit');
    // Wave 5: loot follows the roster too.
    set.add('lootView');
    if (set.has('rosterEdit')) set.add('lootEdit');
    return set;
  };
  const inOrder = (set) => caps.map((c) => c.key).filter((key) => set.has(key));

  const known = new Map();
  for (const role of discordRoles) {
    const lower = cleanRole(role?.name);
    if (!lower) continue;
    const prev = known.get(lower);
    if (!prev || (role.position || 0) > prev.position) {
      known.set(lower, { name: String(role.name).trim(), position: role.position || 0 });
    }
  }

  const taken = new Set([MEMBER_BUCKET]);
  const idOf = new Map();
  const roleBuckets = [];
  for (const role of [...byRole.keys()].sort()) {
    const base = slugOf(role);
    let id = base;
    for (let n = 2; taken.has(id); n += 1) id = `${base.slice(0, 40 - `-${n}`.length)}-${n}`;
    taken.add(id);
    idOf.set(role, id);
    const grants = withNew(new Set([...everyone, ...byRole.get(role)]));
    const name = (known.get(role)?.name || titleCase(role)).slice(0, 40).trim() || id;
    const position = known.get(role)?.position;
    const score = position ?? (OFFICER_LIKE.test(role) ? 1e6 : 0);
    roleBuckets.push({ id, name, grants, score });
  }
  roleBuckets.sort((a, b) => a.score - b.score || a.grants.size - b.grants.size || (a.id < b.id ? -1 : 1));
  const buckets = [
    ...roleBuckets
      .map((b, i) => ({ id: b.id, name: b.name, rank: i + 1, grants: inOrder(b.grants) }))
      .reverse(),
    { id: MEMBER_BUCKET, name: 'Member', rank: 0, grants: inOrder(withNew(new Set(everyone))) },
  ];

  const signIn = [...new Set(String(env.GUILD_CLOUD_DISCORD_ALLOWED_ROLES ?? '').split(',').map(cleanRole))].filter(
    (role) => role && role !== EVERYONE,
  );
  const roleMap = dict(signIn.map((role) => [role, idOf.get(role) ?? MEMBER_BUCKET]));
  const grantOnly = dict(
    [...byRole.keys()].filter((role) => !signIn.includes(role)).sort().map((role) => [role, idOf.get(role)]),
  );
  return { version: 2, buckets, roleMap, grantOnly, updatedAt: null, updatedBy: null };
};

/**
 * Check an owner's { buckets, roleMap, grantOnly? } (or a version 2 file).
 * Returns { model } or { error } with a plain message.
 * `previous` is the model being replaced (names deleted buckets in the message).
 */
const validateModel = (body, caps, previous) => {
  const capOrder = caps.map((c) => c.key);
  const capKeys = new Set(capOrder);
  if (!body || typeof body !== 'object' || !Array.isArray(body.buckets) || !body.roleMap || typeof body.roleMap !== 'object' || Array.isArray(body.roleMap)) {
    return { error: 'Expected { buckets, roleMap }' };
  }
  if (body.buckets.length > MAX_BUCKETS) return { error: `At most ${MAX_BUCKETS} buckets` };
  if (Object.keys(body.roleMap).length > MAX_ROLE_MAP) return { error: `At most ${MAX_ROLE_MAP} roles in the role map` };

  const buckets = [];
  const ids = new Set();
  for (const raw of body.buckets) {
    if (!raw || typeof raw !== 'object') return { error: 'Each bucket must be an object' };
    const id = typeof raw.id === 'string' ? raw.id : '';
    if (!BUCKET_ID.test(id)) {
      return { error: `Bucket id "${String(raw.id).slice(0, 40)}" is not valid (lower-case letters, digits and dashes, up to 40)` };
    }
    if (ids.has(id)) return { error: `Two buckets have the id "${id}"` };
    ids.add(id);
    const name = typeof raw.name === 'string' ? raw.name.trim() : '';
    if (name.length < 1 || name.length > 40) return { error: `Bucket "${id}" needs a name of 1 to 40 characters` };
    if (!Number.isInteger(raw.rank) || Math.abs(raw.rank) > MAX_RANK) {
      return { error: `Bucket "${name}" needs a whole-number rank` };
    }
    if (!Array.isArray(raw.grants)) return { error: `Bucket "${name}" needs a list of grants` };
    // Unknown capability keys are dropped (an older app, a removed key).
    const wanted = new Set(raw.grants.filter((key) => typeof key === 'string' && capKeys.has(key)));
    buckets.push({ id, name, rank: raw.rank, grants: capOrder.filter((key) => wanted.has(key)) });
  }

  const previousName = (id) => previous?.buckets.find((b) => b.id === id)?.name;
  const mapRoles = (raw, label) => {
    const out = dict();
    for (const [role, id] of Object.entries(raw)) {
      const key = cleanRole(role);
      if (!key || key === EVERYONE) continue;
      if (typeof id !== 'string' || !ids.has(id)) {
        const old = typeof id === 'string' ? previousName(id) : undefined;
        if (old && label === 'roleMap') return { error: `Move the roles off ${old} first` };
        if (label === 'roleMap') return { error: `Role "${key.slice(0, 40)}" points at a bucket that doesn't exist` };
        continue; // grantOnly: a deleted bucket's entries just go
      }
      out[key] = id;
    }
    return { out };
  };
  const mapped = mapRoles(body.roleMap, 'roleMap');
  if (mapped.error) return { error: mapped.error };
  if (Object.keys(mapped.out).length === 0) return { error: NO_SIGN_IN_MESSAGE };

  let grantOnly = previous?.grantOnly ?? dict();
  if (body.grantOnly !== undefined) {
    if (!body.grantOnly || typeof body.grantOnly !== 'object' || Array.isArray(body.grantOnly)) {
      return { error: 'grantOnly must be an object' };
    }
    if (Object.keys(body.grantOnly).length > MAX_ROLE_MAP) return { error: `At most ${MAX_ROLE_MAP} grant-only roles` };
    grantOnly = mapRoles(body.grantOnly, 'grantOnly').out;
  } else {
    grantOnly = dict(Object.entries(grantOnly).filter(([, id]) => ids.has(id)));
  }
  buckets.sort((a, b) => b.rank - a.rank || (a.id < b.id ? -1 : 1));
  return { model: { version: 2, buckets, roleMap: mapped.out, grantOnly } };
};

/**
 * @param {object} options
 * @param {string} options.storage
 * @param {object} options.env
 * @param {(discordId: string) => Promise<string[]|null>} options.memberRoleNames lower-case names
 * @param {() => Promise<{id:string,name:string,position:number,color:number}[]>} [options.guildRoles]
 * @param {() => {now:number,members:object[]}} [options.listMembers] everyone who has signed in
 * @param {(discordId: string) => Promise<boolean>} [options.signOutMember] false when unknown
 * @param {(discordId: string) => Record<string, boolean>} [options.overridesOf] one person's overrides (members.mjs)
 * @param {(discordId: string, patch: object) => Promise<Record<string, boolean>>} [options.setOverrides]
 * @param {(discordId: string) => {characters?: object[], appVersion?: string|null, addonVersion?: string|null, lastSeenAt?: number|null}} [options.memberExtras]
 * @param {(discordId: string) => boolean} [options.isOnline]
 * @param {(change: {kind: string, discordId?: string}) => void} [options.onChange]
 * @param {{append: (entry: object) => void}} [options.audit]
 */
export const createPermissions = ({
  storage,
  env = {},
  memberRoleNames,
  // Before asking about many people at once: one Discord request for all.
  warmMemberRoles = async () => {},
  guildRoles,
  listMembers,
  signOutMember,
  // Takes a signed-out person off the members list: 'removed', 'unknown' or
  // 'signed-in' (they must be signed out first).
  removeMember,
  overridesOf = () => ({}),
  setOverrides,
  memberExtras = () => ({}),
  isOnline = () => false,
  onChange = () => {},
  audit = { append: () => {} },
  // Only tests change this.
  wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}) => {
  const file = path.join(storage, 'permissions.json');
  const caps = capabilities(env);
  const capKeys = new Set(caps.map((c) => c.key));
  const owners = new Set(
    String(env.GUILD_CLOUD_OWNER_IDS ?? '')
      .split(',')
      .map((id) => id.trim())
      .filter((id) => /^\d{5,25}$/.test(id)),
  );

  // What is on disk: null (nothing), 'v1' (the old table) or 'v2'.
  let onDisk = null;
  let legacy = null; // the version 1 file's content, while that is what's on disk
  let fileMeta = { updatedAt: null, updatedBy: null };
  let model = null;
  // Looked up by id and role name on every request.
  let bucketById = new Map();
  let grantSets = new Map();

  const useModel = (next) => {
    model = next;
    bucketById = new Map(model.buckets.map((b) => [b.id, b]));
    grantSets = new Map(model.buckets.map((b) => [b.id, new Set(b.grants)]));
  };
  const derive = (discordRoles = []) =>
    deriveV2({ caps, savedV1: legacy, env, discordRoles });

  // A file that is there but can't be read stops the start, as state.json does:
  // on the .env setup people would get the wrong access, and the next save
  // would write it over the owner's ranks. Antivirus or a backup tool can hold
  // a file for a few seconds when the PC starts, so keep trying for about 12 s
  // (the updater waits 45 s for the server).
  const readSaved = async () => {
    let waited = 0;
    for (let ms = 100; ; ms = Math.min(ms * 2, 1000)) {
      try {
        return await readJsonSafe(file);
      } catch (error) {
        // Damaged with no backup that reads: the message says what to do.
        if (error.code === 'DAMAGED_JSON') throw error;
        if (waited >= 12000) {
          throw new Error(`${file} can't be read (${error.message}). Close whatever is using it, then start the server again.`, { cause: error });
        }
        if (!waited) console.warn(`[permissions] ${file} can't be read (${error.message}); trying again for a few seconds`);
        await wait(ms);
        waited += ms;
      }
    }
  };

  let loaded = null;
  const ready = () => {
    loaded ??= readSaved()
      .then(({ value }) => {
        if (value && typeof value === 'object' && !Array.isArray(value)) {
          if (value.version === 2 && value.reset === true) {
            // The owner pressed Reset: the same as no file, but a file, so a
            // restart can't bring an older copy back from backups/.
            onDisk = 'reset';
            useModel(derive());
            return;
          }
          if (value.version === 2) {
            const checked = validateModel(value, caps, null);
            if (checked.error) {
              console.warn(`[permissions] permissions.json is not usable (${checked.error}); using the .env setup instead`);
            } else {
              onDisk = 'v2';
              fileMeta = { updatedAt: value.updatedAt ?? null, updatedBy: value.updatedBy ?? null };
              const level = Number.isInteger(value.capsLevel) ? value.capsLevel : 2;
              useModel(upgradeModel(checked.model, caps, level));
              return;
            }
          } else {
            onDisk = 'v1';
            legacy = value;
            fileMeta = { updatedAt: value.updatedAt ?? null, updatedBy: value.updatedBy ?? null };
          }
        }
        useModel(derive());
      });
    return loaded;
  };

  const isOwner = (discordId) => owners.has(String(discordId ?? ''));

  // The bucket the owner is viewing as, or null.
  const viewAsOf = (req) => {
    if (!isOwner(req?.cloudUserId)) return null;
    const raw = req?.headers?.['x-view-as-role'];
    const id = cleanRole(Array.isArray(raw) ? raw[0] : raw);
    return id || null;
  };
  // A bucket id to view as, or null for one that doesn't exist. The old
  // "@everyone" view means the member bucket.
  const viewBucket = (id) => {
    const wanted = id === EVERYONE ? MEMBER_BUCKET : id;
    return bucketById.has(wanted) ? wanted : null;
  };

  const rankOf = (id) => bucketById.get(id)?.rank ?? 0;
  const byRankDesc = (ids) => [...ids].sort((a, b) => rankOf(b) - rankOf(a) || (a < b ? -1 : 1));

  /** The bucket ids a person's Discord roles put them in (highest rank first). */
  const bucketsOf = (roleNames) => {
    const ids = new Set();
    for (const role of roleNames ?? []) {
      const lower = String(role).trim().toLowerCase();
      if (has(model.roleMap, lower)) ids.add(model.roleMap[lower]);
      if (has(model.grantOnly, lower)) ids.add(model.grantOnly[lower]);
    }
    return byRankDesc([...ids].filter((id) => bucketById.has(id)));
  };

  /** Can someone with these Discord roles sign in? (The owner always can.) */
  const signInAllowed = (roleNames) =>
    Array.isArray(roleNames) && roleNames.some((role) => has(model.roleMap, String(role).trim().toLowerCase()));
  /** The Discord role names (lower-case) that let people sign in. */
  const signInRoles = () => Object.keys(model.roleMap);

  // Every capability for a set of bucket ids and one person's overrides:
  // union of the buckets' grants, overrides on top, then IMPLIES.
  const evaluate = (bucketIds, overrides) => {
    const union = new Set();
    for (const id of bucketIds) for (const key of grantSets.get(id) ?? []) union.add(key);
    const direct = {};
    for (const cap of caps) {
      const o = overrides && has(overrides, cap.key) ? overrides[cap.key] : undefined;
      direct[cap.key] = o === true ? true : o === false ? false : union.has(cap.key);
    }
    const out = {};
    for (const cap of caps) {
      out[cap.key] = direct[cap.key] && (IMPLIES[cap.key] || []).every((needed) => direct[needed]);
    }
    return out;
  };
  const everything = () => Object.fromEntries(caps.map((c) => [c.key, true]));

  // Roles Discord can't tell us (down, nothing cached): the member bucket, the
  // same as the `@everyone` grants those people had before buckets.
  const grantBucketIds = (roleNames) =>
    roleNames == null ? (bucketById.has(MEMBER_BUCKET) ? [MEMBER_BUCKET] : []) : bucketsOf(roleNames);

  /** Every capability for a Discord ID (no request): { [key]: boolean }. */
  const grantsOf = async (discordId) => {
    await ready();
    if (isOwner(discordId)) return everything();
    const roles = await memberRoleNames(discordId);
    // Roles known and none of them lets this person in (any more): nothing,
    // overrides and grant-only buckets included. Unknown: the member bucket.
    if (roles != null && !signInAllowed(roles)) return evaluate([], null);
    return evaluate(grantBucketIds(roles), overridesOf(discordId));
  };

  /** Can this signed-in request do `key`? Honors "view as". */
  const can = async (req, key) => {
    await ready();
    if (!capKeys.has(key)) return false;
    const viewAs = viewAsOf(req);
    if (viewAs) {
      const bucket = viewBucket(viewAs);
      return evaluate(bucket ? [bucket] : [], null)[key];
    }
    if (isOwner(req?.cloudUserId)) return true;
    const discordId = req?.cloudUserId;
    return (await grantsOf(discordId))[key];
  };

  /** Same, for a Discord ID without a request (web sessions, MediaMTX). */
  const canUser = async (discordId, key) => {
    await ready();
    if (!capKeys.has(key)) return false;
    return (await grantsOf(discordId))[key];
  };

  /**
   * canUser, but says so when it doesn't know: null when Discord can't give
   * this person's roles and the answer depends on them. canUser answers "no"
   * there, which would silently drop officers from a list built from it.
   */
  const checkUser = async (discordId, key) => {
    await ready();
    if (!capKeys.has(key)) return false;
    if (isOwner(discordId)) return true;
    const roles = await memberRoleNames(discordId);
    const overrides = overridesOf(discordId);
    if (roles != null) return signInAllowed(roles) && evaluate(bucketsOf(roles), overrides)[key];
    // Yes without roles is a yes. Otherwise it is only a sure no when no
    // bucket could grant it (an override forbids it, or nothing has it).
    if (evaluate(grantBucketIds(null), overrides)[key]) return true;
    return evaluate([...bucketById.keys()], overrides)[key] ? null : false;
  };

  /**
   * What the server knows about a person's access: their roles (null when
   * Discord can't say), whether those let them in, and their buckets.
   */
  const accessOf = async (discordId) => {
    await ready();
    const owner = isOwner(discordId);
    const roles = await memberRoleNames(discordId);
    if (roles == null) return { owner, rolesKnown: false, allowed: owner, buckets: [] };
    return { owner, rolesKnown: true, allowed: owner || signInAllowed(roles), buckets: bucketsOf(roles) };
  };

  const writeModel = async (next, { by }) => {
    const body = { ...next, capsLevel: CAPS_LEVEL, updatedAt: Date.now(), updatedBy: by };
    // The first save over a version 1 table keeps that table, for a rollback.
    if (onDisk === 'v1') {
      await fsp.copyFile(file, path.join(storage, 'permissions.v1.json'), fsConstants.COPYFILE_EXCL).catch((error) => {
        if (error.code !== 'EEXIST') throw error;
      });
    }
    await writeJsonSafe(file, JSON.stringify(body, null, 1), { backup: true });
    onDisk = 'v2';
    legacy = null;
    fileMeta = { updatedAt: body.updatedAt, updatedBy: body.updatedBy };
    useModel(next);
  };

  /** One line per role map / grant-only name that matches no Discord role (names known only). */
  const roleWarnings = (discordRoleNames) => {
    if (!discordRoleNames?.length) return [];
    const known = new Set(discordRoleNames.map((n) => String(n).trim().toLowerCase()));
    const lines = [];
    for (const role of Object.keys(model.roleMap)) {
      if (!known.has(role)) lines.push(`[permissions] Role "${role}" in the role map matches no Discord role: people with only that role can't sign in`);
    }
    for (const role of Object.keys(model.grantOnly)) {
      if (!known.has(role)) lines.push(`[permissions] Role "${role}" (grant-only) matches no Discord role`);
    }
    return lines;
  };
  let lastWarned = '';
  const warnOnce = (lines) => {
    const key = lines.join('\n');
    if (key === lastWarned) return;
    lastWarned = key;
    for (const line of lines) console.warn(line);
  };

  const rowOf = (m, roles) => {
    const extras = memberExtras(m.discordId) ?? {};
    const row = {
      discordId: m.discordId,
      userName: m.userName,
      lastLogin: m.lastLogin,
      signedOut: m.signedOut,
      ...(isOwner(m.discordId) ? { owner: true } : {}),
      roles: roles ?? [],
      buckets: roles ? bucketsOf(roles) : [],
      overrides: { ...(overridesOf(m.discordId) ?? {}) },
      characters: extras.characters ?? [],
      appVersion: extras.appVersion ?? null,
      addonVersion: extras.addonVersion ?? null,
      lastSeenAt: extras.lastSeenAt ?? null,
      online: Boolean(isOnline(m.discordId)),
    };
    if (!roles) row.rolesUnknown = true;
    return row;
  };
  const sortKey = (row) => row.lastSeenAt ?? (row.lastLogin || 0) * 1000;

  const audited = (req, entry) => {
    try {
      audit.append({ at: Date.now(), by: req.cloudUserId ?? null, byName: req.cloudUserName ?? '', ...entry });
    } catch (error) {
      console.warn('[permissions] audit failed', error?.message || error);
    }
  };

  const safeBody = async (req, res, readBody, fail, max) => {
    try {
      return { body: await readBody(req, max) };
    } catch {
      fail(res, 400, 'Invalid request body');
      return null;
    }
  };

  /**
   * Routes under /api/guild/:guild/permissions:
   *   GET  /me                what this person (or the bucket they view as) can do
   *   GET  /                  buckets, role map, capabilities (owner only)
   *   PUT  /                  { buckets, roleMap } (owner only)
   *   GET  /members           who has signed in, with roles, buckets, overrides,
   *                           characters, app version, presence (owner only)
   *   PUT  /members/:id/overrides  { overrides: { cap: true | false | null } } (owner only)
   *   POST /sign-out          { discordId } ends that person's sessions (owner only)
   *   POST /remove            { discordId } takes a signed-out person off the
   *                           members list and drops their overrides; their
   *                           characters stay linked to them (owner only)
   *   POST /reset             back to the derived defaults (owner only)
   */
  const handle = async (req, res, rest, { readBody, json, fail }) => {
    await ready();
    const [first] = rest;
    if (first === 'me' && req.method === 'GET') {
      const viewAs = viewAsOf(req);
      const owner = isOwner(req.cloudUserId);
      if (viewAs) {
        const bucket = viewBucket(viewAs);
        return json(res, 200, {
          owner,
          viewAs,
          // The rank's name, so the app never shows its id (a slug).
          viewAsName: (bucket && bucketById.get(bucket)?.name) || null,
          roles: [],
          buckets: bucket ? [bucket] : [],
          overrides: {},
          can: evaluate(bucket ? [bucket] : [], null),
        });
      }
      const roles = await memberRoleNames(req.cloudUserId);
      const overrides = { ...(overridesOf(req.cloudUserId) ?? {}) };
      return json(res, 200, {
        owner,
        viewAs,
        roles: roles || [],
        buckets: bucketsOf(roles),
        overrides,
        can: owner ? everything() : evaluate(grantBucketIds(roles), overrides),
      });
    }

    if (!isOwner(req.cloudUserId)) return fail(res, 403, 'Only the owner can change permissions');

    // Owner only and never "view as": the isOwner check above ignores it.
    if (first === 'members' && rest.length === 1 && req.method === 'GET') {
      if (!listMembers) return fail(res, 404, 'Not found');
      const { now, members } = listMembers();
      // Discord gets 8 s in all: the member list first (at most 5 s), then
      // one lookup per person still unknown.
      const started = Date.now();
      await warmMemberRoles(members.map((m) => m.discordId));
      const left = Math.max(3000, 8000 - (Date.now() - started));
      const roles = await mapLimit(members, 8, (m) => memberRoleNames(m.discordId), left);
      const rows = members
        .map((m, i) => rowOf(m, Array.isArray(roles[i]) ? roles[i] : null))
        .sort((a, b) => sortKey(b) - sortKey(a));
      return json(res, 200, { now, members: rows });
    }

    if (first === 'members' && rest.length === 3 && rest[2] === 'overrides' && req.method === 'PUT') {
      if (!listMembers || !setOverrides) return fail(res, 404, 'Not found');
      const discordId = rest[1];
      if (isOwner(discordId)) return fail(res, 400, "The owner's permissions can't be limited here.");
      const member = listMembers().members.find((m) => m.discordId === discordId);
      if (!member) return fail(res, 400, 'Unknown member');
      const read = await safeBody(req, res, readBody, fail, 8 * 1024);
      if (!read) return undefined;
      const given = read.body?.overrides;
      if (!given || typeof given !== 'object' || Array.isArray(given)) return fail(res, 400, 'Expected { overrides }');
      const patch = {};
      const entries = Object.entries(given);
      if (entries.length > caps.length) return fail(res, 400, 'Too many overrides');
      for (const [key, value] of entries) {
        if (!capKeys.has(key)) return fail(res, 400, `Unknown capability "${key.slice(0, 40)}"`);
        if (value !== true && value !== false && value !== null) {
          return fail(res, 400, `Override for "${key}" must be true, false or null`);
        }
        patch[key] = value;
      }
      await setOverrides(discordId, patch);
      audited(req, {
        action: 'member.overrides',
        target: discordId,
        detail: { overrides: patch, targetName: member.userName ?? '' },
      });
      onChange({ kind: 'permissions', discordId });
      onChange({ kind: 'members', discordId });
      const [names] = await mapLimit([member], 1, (m) => memberRoleNames(m.discordId), 5000);
      return json(res, 200, rowOf(member, Array.isArray(names) ? names : null));
    }

    if (first === 'sign-out' && req.method === 'POST') {
      if (!signOutMember) return fail(res, 404, 'Not found');
      const read = await safeBody(req, res, readBody, fail, 4 * 1024);
      if (!read) return undefined;
      const body = read.body;
      const discordId = typeof body?.discordId === 'string' ? body.discordId : '';
      if (isOwner(discordId)) return fail(res, 400, "The owner can't be signed out here.");
      // Their name, for the activity log: readable even after they're removed.
      const targetName = listMembers?.().members.find((m) => m.discordId === discordId)?.userName ?? '';
      if (!discordId || !(await signOutMember(discordId))) {
        return fail(res, 400, 'Unknown member');
      }
      audited(req, { action: 'member.signOut', target: discordId, detail: { targetName } });
      onChange({ kind: 'members', discordId });
      return json(res, 200, {});
    }

    if (first === 'remove' && req.method === 'POST') {
      if (!removeMember) return fail(res, 404, 'Not found');
      const read = await safeBody(req, res, readBody, fail, 4 * 1024);
      if (!read) return undefined;
      const discordId = typeof read.body?.discordId === 'string' ? read.body.discordId : '';
      if (isOwner(discordId)) return fail(res, 400, "The owner can't be removed.");
      // Their name, for the activity log: once removed, the app can't look it up.
      const targetName = listMembers?.().members.find((m) => m.discordId === discordId)?.userName ?? '';
      const result = discordId ? await removeMember(discordId) : 'unknown';
      if (result === 'signed-in') return fail(res, 409, 'Sign them out first.');
      if (result !== 'removed') return fail(res, 400, 'Unknown member');
      audited(req, { action: 'member.remove', target: discordId, detail: { targetName } });
      onChange({ kind: 'members', discordId });
      return json(res, 200, {});
    }

    let roleList = [];
    let roleError = '';
    try {
      roleList = guildRoles ? await guildRoles() : [];
    } catch (error) {
      roleError = error.message;
    }
    const discordNames = roleList.map((r) => String(r.name).trim().toLowerCase());
    // The owner's own role (named like them, e.g. "Evi") isn't a role to map:
    // the owner already has everything.
    const personal = String(req.cloudUserName ?? '').trim().toLowerCase();
    roleList = roleList.filter((r) => r.name.toLowerCase() !== personal);

    const describe = () => ({
      version: 2,
      capabilities: caps.map(({ key, group, label, help }) => ({
        key,
        group,
        label,
        help,
        ...(IMPLIES[key] ? { implies: [...IMPLIES[key]] } : {}),
      })),
      buckets: model.buckets,
      roleMap: model.roleMap,
      grantOnly: model.grantOnly,
      roles: roleList,
      roleError,
      roleWarnings: roleWarnings(discordNames),
      customized: onDisk === 'v1' || onDisk === 'v2',
      updatedAt: fileMeta.updatedAt,
      updatedBy: fileMeta.updatedBy,
    });

    if (!first && req.method === 'GET') {
      // Until the owner saves, the names and ranks come from Discord as soon
      // as we can see it (the access derived stays the same).
      if (onDisk !== 'v2' && roleList.length) useModel(derive(roleList));
      const answer = describe();
      warnOnce(answer.roleWarnings);
      return json(res, 200, answer);
    }

    if (!first && req.method === 'PUT') {
      const read = await safeBody(req, res, readBody, fail, 64 * 1024);
      if (!read) return undefined;
      const checked = validateModel(read.body, caps, model);
      if (checked.error) return fail(res, 400, checked.error);
      // Discord's list is known and none of the roles that sign in are on it
      // (renamed or deleted): saving would lock everyone but the owner out.
      if (discordNames.length && !Object.keys(checked.model.roleMap).some((role) => discordNames.includes(role))) {
        return fail(
          res,
          400,
          'None of the roles that can sign in exist in Discord any more. Check their names (a renamed or deleted role locks its people out).',
        );
      }
      await writeModel(checked.model, { by: req.cloudUserName || req.cloudUserId });
      audited(req, {
        action: 'permissions.save',
        detail: { buckets: model.buckets.length, roles: Object.keys(model.roleMap).length },
      });
      onChange({ kind: 'permissions' });
      return json(res, 200, describe());
    }

    if (first === 'reset' && req.method === 'POST') {
      // A marker file, not a delete: with no file the next start would put
      // the newest backup (an old role map) back. permissions.v1.json stays.
      await writeJsonSafe(
        file,
        JSON.stringify({ version: 2, reset: true, updatedAt: Date.now(), updatedBy: req.cloudUserName || req.cloudUserId }, null, 1),
        { backup: true },
      );
      onDisk = 'reset';
      legacy = null;
      fileMeta = { updatedAt: null, updatedBy: null };
      useModel(derive(roleList));
      audited(req, { action: 'permissions.reset' });
      onChange({ kind: 'permissions' });
      return json(res, 200, { ok: true });
    }

    return fail(res, 404, 'Not found');
  };

  return {
    ready,
    can,
    canUser,
    checkUser,
    isOwner,
    handle,
    capabilities: caps,
    configured: owners.size > 0,
    signInAllowed,
    signInRoles,
    bucketsOf,
    grantsOf,
    accessOf,
    roleWarnings,
  };
};
