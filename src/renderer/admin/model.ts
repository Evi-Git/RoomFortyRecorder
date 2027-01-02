import { shortDate, shortNight, timeOfDay } from '../clock';
import { parseBoardId } from '../board/model';
import { difficultyName } from '../logs/nightCalendar';
import { parsePlanId } from '../plans/model';
import { parseSetupId, ROSTER_ID } from '../roster/model';
import { CAPABILITY_NEEDS } from './capabilityNeeds';

/**
 * [RoomFortyRecorder] Pure helpers for the Admin page (ranks, members,
 * activity). Shapes follow the wave 1 contract with the guild server.
 */

export type Bucket = {
  id: string;
  name: string;
  rank: number;
  grants: string[];
};

export type Capability = {
  key: string;
  group: string;
  label: string;
  help: string;
  implies?: string[];
};

export type GuildRole = {
  id: string;
  name: string;
  position: number;
  color: number;
};

export type Character = {
  key: string;
  guid: string | null;
  name: string;
  realm: string;
  region: string | null;
  source: 'auto' | 'manual';
  addedAt: number;
  addedBy: string | null;
};

/** Overrides as the server keeps them: true = allow, false = deny. */
export type Overrides = Record<string, boolean>;

export type MemberRow = {
  discordId: string;
  userName: string;
  /** Epoch seconds. */
  lastLogin: number;
  signedOut: boolean;
  owner?: boolean;
  // Everything below is missing from an older guild server's answer.
  roles?: string[];
  buckets?: string[];
  rolesUnknown?: boolean;
  overrides?: Overrides;
  characters?: Character[];
  appVersion?: string | null;
  /** The WoW addon: a version, or "none" when none is installed. */
  addonVersion?: string | null;
  /** Epoch milliseconds. */
  lastSeenAt?: number | null;
  online?: boolean;
};

export const BUCKET_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
export const MAX_BUCKETS = 20;
export const EVERYONE = '@everyone';

// ---- Ranks ------------------------------------------------------------------

/** Highest rank first; equal ranks by name so the order never jumps. */
export const sortBuckets = (buckets: Bucket[]): Bucket[] =>
  [...buckets].sort(
    (a, b) =>
      b.rank - a.rank || a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1),
  );

/** A free bucket id made from a name ("Raider+" -> "raider"). */
export const slugifyBucketId = (name: string, taken: Iterable<string>) => {
  const used = new Set(taken);
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 36) || 'rank';
  if (!used.has(base)) return base;
  for (let n = 2; n < 1000; n += 1) {
    const id = `${base.slice(0, 36 - String(n).length)}-${n}`;
    if (!used.has(id)) return id;
  }
  return `${base}-${Date.now() % 100000}`;
};

/** Gives the buckets ranks 1..n in the order shown (highest first). */
export const renumberRanks = (ordered: Bucket[]): Bucket[] =>
  ordered.map((b, i) => ({ ...b, rank: ordered.length - i }));

/** Swaps a bucket with its neighbour (`-1` = left/higher, `1` = right/lower). */
export const moveBucket = (
  buckets: Bucket[],
  id: string,
  step: -1 | 1,
): Bucket[] => {
  const ordered = sortBuckets(buckets);
  const at = ordered.findIndex((b) => b.id === id);
  const to = at + step;
  if (at < 0 || to < 0 || to >= ordered.length) return buckets;
  const next = [...ordered];
  [next[at], next[to]] = [next[to], next[at]];
  return renumberRanks(next);
};

/** The Discord roles (lower-case names) that still map to a bucket. */
export const rolesUsing = (
  roleMap: Record<string, string>,
  id: string,
  grantOnly: Record<string, string> = {},
) => [
  ...Object.keys(roleMap).filter((role) => roleMap[role] === id),
  ...Object.keys(grantOnly).filter((role) => grantOnly[role] === id),
];

/** What a bucket's capability needs that the bucket lacks (keys). */
export const missingNeeds = (
  key: string,
  grants: readonly string[],
  needs: Record<string, string[]> = CAPABILITY_NEEDS,
): string[] => (needs[key] ?? []).filter((needed) => !grants.includes(needed));

/** The table of needs from the server's capability list (else the built-in). */
export const needsFrom = (capabilities: Capability[]) => {
  const out: Record<string, string[]> = { ...CAPABILITY_NEEDS };
  capabilities.forEach((c) => {
    if (c.implies?.length) out[c.key] = c.implies;
  });
  return out;
};

/** Edits compare equal regardless of key order and list order. */
export const sameDraft = (
  a: {
    buckets: Bucket[];
    roleMap: Record<string, string>;
    grantOnly?: Record<string, string>;
  },
  b: {
    buckets: Bucket[];
    roleMap: Record<string, string>;
    grantOnly?: Record<string, string>;
  },
) => {
  const bucketKey = (list: Bucket[]) =>
    JSON.stringify(
      [...list]
        .sort((x, y) => (x.id < y.id ? -1 : 1))
        .map((x) => [x.id, x.name, x.rank, [...x.grants].sort()]),
    );
  const mapKey = (m: Record<string, string>) =>
    JSON.stringify(Object.entries(m).sort(([x], [y]) => (x < y ? -1 : 1)));
  return (
    bucketKey(a.buckets) === bucketKey(b.buckets) &&
    mapKey(a.roleMap) === mapKey(b.roleMap) &&
    mapKey(a.grantOnly ?? {}) === mapKey(b.grantOnly ?? {})
  );
};

/**
 * Members who can sign in today but would not after the edit: the owner and
 * people whose roles are unknown right now are never counted.
 */
export const accessLosses = (
  members: MemberRow[],
  before: Record<string, string>,
  after: Record<string, string>,
): MemberRow[] =>
  members.filter((m) => {
    if (m.owner || m.signedOut || m.rolesUnknown || !m.roles) return false;
    const had = m.roles.some((r) => Object.hasOwn(before, r));
    const has = m.roles.some((r) => Object.hasOwn(after, r));
    return had && !has;
  });

// ---- App versions -------------------------------------------------------------

const parseVersion = (v: string) => {
  // Build metadata ("+build5") never counts; "-beta.1" marks a pre-release.
  const [noBuild] = v.split('+', 1);
  const dash = noBuild.indexOf('-');
  const core = dash < 0 ? noBuild : noBuild.slice(0, dash);
  const pre = dash < 0 ? '' : noBuild.slice(dash + 1);
  return {
    nums: core.split('.').map((n) => Number.parseInt(n, 10) || 0),
    pre,
  };
};

/**
 * Semver-ish compare: 1.9.177 > 1.9.9; missing parts count as 0; a
 * pre-release ("1.10.0-beta") sorts before its release. Negative when a < b.
 */
export const compareVersions = (a: string, b: string): number => {
  const x = parseVersion(a);
  const y = parseVersion(b);
  const len = Math.max(x.nums.length, y.nums.length);
  for (let i = 0; i < len; i += 1) {
    const d = (x.nums[i] ?? 0) - (y.nums[i] ?? 0);
    if (d !== 0) return d;
  }
  if (x.pre === y.pre) return 0;
  if (!x.pre) return 1;
  if (!y.pre) return -1;
  return x.pre < y.pre ? -1 : 1;
};

/** The newest version among the members' and this app's own. */
export const newestVersion = (
  versions: (string | null | undefined)[],
): string | null =>
  versions.reduce<string | null>(
    (best, v) => (v && (!best || compareVersions(v, best) > 0) ? v : best),
    null,
  );

export const isOutOfDate = (
  version: string | null | undefined,
  newest: string | null,
) => Boolean(version && newest && compareVersions(version, newest) < 0);

// ---- Addon versions -----------------------------------------------------------

export type AddonState =
  | { kind: 'unknown' }
  | { kind: 'missing' }
  | { kind: 'installed'; version: string; outOfDate: boolean };

/** The newest addon anyone has ("none" is not a version). */
export const newestAddonVersion = (
  members: Pick<MemberRow, 'addonVersion'>[],
): string | null =>
  newestVersion(
    members.map((m) => (m.addonVersion === 'none' ? null : m.addonVersion)),
  );

export const addonState = (
  addonVersion: string | null | undefined,
  newest: string | null,
): AddonState => {
  if (!addonVersion) return { kind: 'unknown' };
  if (addonVersion === 'none') return { kind: 'missing' };
  return {
    kind: 'installed',
    version: addonVersion,
    outOfDate: isOutOfDate(addonVersion, newest),
  };
};

// ---- Members ------------------------------------------------------------------

const DAY = 86400000;

/** "Online now", "5 min ago", "Yesterday 9:14 PM", "Nov 7, 9:05 PM". */
export const lastSeenLabel = (
  m: Pick<MemberRow, 'online' | 'lastSeenAt' | 'lastLogin' | 'signedOut'>,
  nowMs: number,
): string => {
  if (m.online) return 'Online now';
  const at = m.lastSeenAt ?? (m.lastLogin ? m.lastLogin * 1000 : 0);
  if (!at) return '—';
  const ago = nowMs - at;
  if (ago < 60000) return 'Just now';
  if (ago < 3600000) return `${Math.floor(ago / 60000)} min ago`;
  const day = (t: number) => {
    const d = new Date(t);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  };
  const days = Math.round((day(nowMs) - day(at)) / DAY);
  if (days === 0) return `Today ${timeOfDay(at)}`;
  if (days === 1) return `Yesterday ${timeOfDay(at)}`;
  return `${shortDate(at)}, ${timeOfDay(at)}`;
};

export type MemberFilter = 'all' | 'online' | 'outdated' | 'custom';

export const hasOverrides = (m: MemberRow) =>
  Object.keys(m.overrides ?? {}).length > 0;

export const filterMembers = (
  members: MemberRow[],
  query: string,
  filter: MemberFilter,
  newest: string | null,
): MemberRow[] => {
  const q = query.trim().toLowerCase();
  const newestAddon = newestAddonVersion(members);
  return members.filter((m) => {
    if (filter === 'online' && !m.online) return false;
    if (filter === 'outdated') {
      const addon = addonState(m.addonVersion, newestAddon);
      const addonBehind =
        addon.kind === 'missing' ||
        (addon.kind === 'installed' && addon.outOfDate);
      if (!addonBehind && !isOutOfDate(m.appVersion, newest)) return false;
    }
    if (filter === 'custom' && !hasOverrides(m)) return false;
    if (!q) return true;
    return (
      m.userName.toLowerCase().includes(q) ||
      (m.characters ?? []).some(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          `${c.name}-${c.realm}`.toLowerCase().includes(q),
      )
    );
  });
};

/** "Puzzlebox-Zul'jin" for a tooltip. */
export const characterLabel = (c: Pick<Character, 'name' | 'realm'>) =>
  c.realm ? `${c.name}-${c.realm}` : c.name;

// ---- One person's permissions ------------------------------------------------

export type CapabilityAccess = {
  key: string;
  /** What their ranks give (before overrides). */
  rankDefault: boolean;
  override: 'default' | 'allow' | 'deny';
  /** After overrides, before "needs". */
  chosen: boolean;
  /** What they can really do: chosen and everything it needs is allowed. */
  effective: boolean;
  /** Labels-to-be: capability keys it needs that are not allowed. */
  lacking: string[];
};

/**
 * The drawer's table: per capability, the rank default, the override and the
 * result, the way permissions.mjs works it out (union of the ranks' grants,
 * overrides, then needs). The owner has everything.
 */
export const personAccess = (
  capabilities: Capability[],
  buckets: Bucket[],
  member: Pick<MemberRow, 'buckets' | 'overrides' | 'owner'>,
  needs: Record<string, string[]> = CAPABILITY_NEEDS,
): CapabilityAccess[] => {
  const mine = new Set(member.buckets ?? []);
  const fromRanks = new Set(
    buckets.filter((b) => mine.has(b.id)).flatMap((b) => b.grants),
  );
  const overrides = member.overrides ?? {};
  const chosen = (key: string) =>
    member.owner
      ? true
      : key in overrides
        ? overrides[key]
        : fromRanks.has(key);
  return capabilities.map((c) => {
    const lacking = (needs[c.key] ?? []).filter((n) => !chosen(n));
    const o = overrides[c.key];
    return {
      key: c.key,
      rankDefault: member.owner ? true : fromRanks.has(c.key),
      override: o === true ? 'allow' : o === false ? 'deny' : 'default',
      chosen: chosen(c.key),
      effective: chosen(c.key) && lacking.length === 0,
      lacking: chosen(c.key) ? lacking : [],
    };
  });
};

/** The overrides after choosing a state for one capability. */
export const withOverride = (
  overrides: Overrides,
  key: string,
  state: 'default' | 'allow' | 'deny',
): Overrides => {
  const next = { ...overrides };
  if (state === 'default') delete next[key];
  else next[key] = state === 'allow';
  return next;
};

/** The request body for `setMemberOverrides`: null removes one. */
export const overrideChange = (
  key: string,
  state: 'default' | 'allow' | 'deny',
): Record<string, boolean | null> => ({
  [key]: state === 'default' ? null : state === 'allow',
});

// ---- Activity -----------------------------------------------------------------

export type AuditEntry = {
  at: number;
  by: string | null;
  byName: string;
  action: string;
  target?: string | null;
  detail?: Record<string, unknown> | null;
};

export type AuditNames = {
  /** Discord id -> name, from the members list. */
  people: Record<string, string>;
  /** Capability key -> label. */
  capabilities: Record<string, string>;
  /** Character key ("name-realm", lower case) -> "Name-Realm", from the members list. */
  characters?: Record<string, string>;
  /** Encounter id -> boss name, from the planner's bosses list (`planBosses`). */
  bosses?: Record<number, string>;
};

export const AUDIT_ACTIONS: { value: string; label: string }[] = [
  { value: 'permissions.save', label: 'Ranks and roles saved' },
  { value: 'permissions.reset', label: 'Ranks reset to defaults' },
  { value: 'member.overrides', label: 'Per-person permissions' },
  { value: 'member.signOut', label: 'Sign-outs' },
  { value: 'member.remove', label: 'Removed from the list' },
  { value: 'characters.add', label: 'Characters linked by hand' },
  { value: 'characters.remove', label: 'Characters unlinked' },
  { value: 'characters.auto', label: 'Characters moved by recordings' },
  { value: 'characters.refused', label: 'Character claims refused' },
  { value: 'doc.ops', label: 'Plan, setup, roster and loot edits' },
  { value: 'loot.ledger.import', label: 'Loot ledger imports' },
  { value: 'loot.ledger.add', label: 'Loot ledger entries added' },
  { value: 'loot.ledger.edit', label: 'Loot ledger entries changed' },
  { value: 'loot.ledger.delete', label: 'Loot ledger entries deleted' },
  { value: 'loot.ledger.undone', label: 'Loot awards undone in game' },
  { value: 'loot.sim.import', label: 'Sims imported' },
  { value: 'loot.sim.delete', label: 'Sims removed' },
  { value: 'server.update', label: 'Server updates' },
];

const str = (v: unknown) => (typeof v === 'string' && v ? v : '');

const nameOf = (id: string | null | undefined, names: AuditNames, hint = '') =>
  (id && names.people[id]) || hint || (id ? 'someone' : 'someone');

const capLabel = (key: string, names: AuditNames) =>
  names.capabilities[key] ?? key;

/**
 * The characters an entry names. The server writes `detail.characters`
 * ({ name, realm }, as shown) beside `detail.keys` (lower-case "name-realm"
 * keys, members.mjs); entries written before 1.9.188 have only the keys, which
 * the members list turns into "Name-Realm" while the character is still
 * linked. Older shapes stay readable.
 */
const detailCharacters = (
  d: Record<string, unknown>,
  names: AuditNames,
): string => {
  const label = (key: string) => names.characters?.[key] ?? key;
  const one = (v: unknown): string => {
    if (typeof v === 'string') return label(v);
    if (v && typeof v === 'object') {
      const o = v as Record<string, unknown>;
      const name = str(o.name);
      const realm = str(o.realm);
      if (name) return realm ? `${name}-${realm}` : name;
      return label(str(o.key));
    }
    return '';
  };
  // The readable names replace the keys they were written beside.
  const shown = Array.isArray(d.characters) && d.characters.length > 0;
  const list = [
    shown ? undefined : d.keys,
    d.characters,
    d.character,
    d.added,
    d.removed,
    d.add,
    d.remove,
  ]
    .flatMap((v) => (Array.isArray(v) ? v : v ? [v] : []))
    .map(one)
    .filter(Boolean);
  if (list.length) return list.join(', ');
  if (str(d.key)) return label(str(d.key));
  const name = str(d.name);
  const realm = str(d.realm);
  return name ? (realm ? `${name}-${realm}` : name) : 'a character';
};

/**
 * Encounter id -> boss name from the planner's bosses list (`planBosses`:
 * newest first, one row per boss and difficulty). The first non-empty name
 * wins, so an older difficulty's row never replaces a newer one.
 */
export const bossNameMap = (
  list: { encounterId: number; encounterName?: string | null }[],
): Record<number, string> => {
  const out: Record<number, string> = {};
  list.forEach((b) => {
    // The server's placeholder for a boss it has no name for doesn't count.
    const generic = b.encounterName === `Boss ${b.encounterId}`;
    if (b.encounterName && !generic && !out[b.encounterId]) {
      out[b.encounterId] = b.encounterName;
    }
  });
  return out;
};

/**
 * "(Mythic, week of Dec 1)" for a difficulty and raid week ('yyyy-mm-dd', a
 * Tuesday); a week in another year names it ("week of Dec 2, 2025"), since
 * the log keeps 13 months.
 */
const weekTag = (difficultyId: number, week: string) =>
  `(${difficultyName(difficultyId)}, week of ${shortNight(week)})`;

/**
 * What a shared document's edits are called and the words naming it, from the
 * audit target (`<type>/<id>`, collab.mjs): a plan is named by boss,
 * difficulty and week, a setup by difficulty and week, the roster needs no
 * name. Ids that don't parse keep the older raw wording.
 */
const docTitle = (
  target: string | null | undefined,
  names: AuditNames,
): { kind: string; on: string } => {
  if (!target) return { kind: 'plan', on: '' };
  const slash = target.indexOf('/');
  const type = slash > 0 ? target.slice(0, slash) : '';
  const id = slash > 0 ? target.slice(slash + 1) : target;
  if (type === 'plan') {
    const plan = parsePlanId(id);
    if (plan) {
      const boss =
        names.bosses?.[plan.encounterId] || `boss ${plan.encounterId}`;
      return {
        kind: 'plan',
        on: ` on ${boss} ${weekTag(plan.difficultyId, plan.week)}`,
      };
    }
  }
  if (type === 'setup') {
    const setup = parseSetupId(id);
    if (setup) {
      return {
        kind: 'setup',
        on: ` ${weekTag(setup.difficultyId, setup.week)}`,
      };
    }
  }
  if (type === 'boards') {
    const guide = parseBoardId(id);
    if (guide) {
      const boss =
        names.bosses?.[guide.encounterId] || `boss ${guide.encounterId}`;
      return {
        kind: 'strategy guide',
        on: ` on ${boss} (${difficultyName(guide.difficultyId)})`,
      };
    }
  }
  if (type === 'roster' && id === ROSTER_ID) return { kind: 'roster', on: '' };
  // Wave 5: wishlist/<pid> and loot/settings.
  if (type === 'wishlist') return { kind: 'wishlist', on: '' };
  if (type === 'loot' && id === 'settings')
    return { kind: 'Loot settings', on: '' };
  // Guild aura sounds (auras/always, auras/<encounterId>).
  if (type === 'auras' && id === 'always')
    return { kind: 'aura sound', on: ' for every fight' };
  if (type === 'auras' && /^[1-9]\d*$/.test(id)) {
    const boss = names.bosses?.[Number(id)] || `boss ${id}`;
    return { kind: 'aura sound', on: ` on ${boss}` };
  }
  // Wave 4: the calendar (calendar/config, calendar/away, signups/<week>).
  if (type === 'calendar' && id === 'config')
    return { kind: 'calendar', on: '' };
  if (type === 'calendar' && id === 'away')
    return { kind: 'time away', on: '' };
  if (type === 'signups' && /^\d{4}-\d{2}-\d{2}$/.test(id)) {
    return { kind: 'post out', on: ` (week of ${shortNight(id)})` };
  }
  return { kind: 'plan', on: ` on ${target.replace(/[/_-]+/g, ' ')}` };
};

/** One sentence for the Activity list. Unknown actions fall back to the key. */
export const describeAudit = (entry: AuditEntry, names: AuditNames): string => {
  const who = entry.byName || nameOf(entry.by, names);
  const d = (entry.detail ?? {}) as Record<string, unknown>;
  const target = nameOf(entry.target, names, str(d.targetName));
  switch (entry.action) {
    case 'permissions.save':
      return `${who} saved ranks and roles`;
    case 'permissions.reset':
      return `${who} reset ranks and roles to the defaults`;
    case 'member.signOut':
      return `${who} signed ${target} out`;
    case 'member.remove':
      return `${who} removed ${target} from the members list`;
    case 'member.overrides': {
      const map = (d.overrides ?? d.changes) as
        | Record<string, boolean | null>
        | undefined;
      const entries: [string, boolean | null][] = map
        ? Object.entries(map)
        : str(d.cap ?? d.key)
          ? [
              [
                str(d.cap ?? d.key),
                typeof d.value === 'boolean' || d.value === null
                  ? (d.value as boolean | null)
                  : typeof d.allow === 'boolean'
                    ? d.allow
                    : null,
              ],
            ]
          : [];
      if (entries.length === 0) return `${who} changed ${target}'s permissions`;
      const parts = entries.map(([key, value]) => {
        const label = capLabel(key, names);
        if (value === true) return `allowed ${target}: ${label}`;
        if (value === false) return `denied ${target}: ${label}`;
        return `reset ${target}: ${label} to their rank`;
      });
      return `${who} ${parts.join('; ')}`;
    }
    case 'characters.add':
      return `${who} linked ${detailCharacters(d, names)} to ${target}`;
    case 'characters.remove': {
      const moved = str(d.movedTo);
      const to = moved ? nameOf(moved, names, str(d.movedToName)) : '';
      return `${who} unlinked ${detailCharacters(d, names)} from ${target}${to ? ` (moved to ${to})` : ''}`;
    }
    case 'characters.auto': {
      const from = str(d.from);
      const base = `${who}'s app linked ${detailCharacters(d, names)}`;
      return from ? `${base} (it was ${nameOf(from, names)}'s)` : base;
    }
    case 'characters.refused': {
      const holder = str(d.holder);
      const base = `${who}'s app tried to claim ${detailCharacters(d, names)}`;
      return holder
        ? `${base} (already linked to ${nameOf(holder, names, str(d.holderName))})`
        : base;
    }
    case 'doc.ops': {
      // `ops` is how many changes the batch held; `count` how many batches.
      const count = Number(d.ops) || Number(d.count) || 0;
      const { kind, on } = docTitle(entry.target, names);
      return `${who} made ${count || 'some'} ${kind} ${count === 1 ? 'edit' : 'edits'}${on}`;
    }
    case 'loot.ledger.import': {
      const n = Number(d.imported) || 0;
      return `${who} imported ${n} loot ledger ${n === 1 ? 'entry' : 'entries'}`;
    }
    case 'loot.ledger.add':
      return `${who} added a loot ledger entry`;
    case 'loot.ledger.edit':
      return `${who} changed a loot ledger entry`;
    case 'loot.ledger.delete':
      return `${who} deleted a loot ledger entry`;
    case 'loot.ledger.undone': {
      const n = Number(d.removed) || 0;
      return `${who} undid ${n || 'some'} loot ${n === 1 ? 'award' : 'awards'} in game`;
    }
    case 'loot.sim.import':
      return `${who} imported a sim`;
    case 'loot.sim.delete':
      return `${who} removed a sim`;
    case 'server.update': {
      // A press of "Update server" (server-update.mjs); `why` when refused.
      if (d.started === false) {
        const why = str(d.why);
        return `${who} tried to update the server${why ? `: ${why}` : ''}`;
      }
      const versions = [str(d.from), str(d.to)].filter(Boolean).join(' to ');
      return `${who} updated the server${versions ? ` (${versions})` : ''}`;
    }
    default: {
      // A person's id reads as their name; anything else stays as written.
      const person =
        (entry.target && names.people[entry.target]) || str(d.targetName);
      const on = person || entry.target || '';
      return `${who}: ${entry.action}${on ? ` ${on}` : ''}`;
    }
  }
};

// ---- Live channel ---------------------------------------------------------------

/**
 * True when the live stream came back after being down (or just came up), so
 * what was missed meanwhile has to be fetched again.
 */
export const reconnected = (
  prev: { state: string } | null,
  next: { state: string } | null,
): boolean => next?.state === 'open' && prev !== null && prev.state !== 'open';
