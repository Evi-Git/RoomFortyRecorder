/**
 * Harness stand-in for the guild server's wave 1 admin routes (ranks, members
 * with per-person overrides, audit, live status), until the real server has
 * them. Stateful: edits made in a scene stick for that page load. Loaded by
 * mock.ts; `__harnessInit.adminReal = true` switches it off to talk to a real
 * v2 server. Plain data only (made-up names, no real people).
 */

import { weekOf } from '../../src/renderer/plans/model';

type Bucket = { id: string; name: string; rank: number; grants: string[] };
type Character = {
  key: string;
  guid: string | null;
  name: string;
  realm: string;
  region: string | null;
  source: 'auto' | 'manual';
  addedAt: number;
  addedBy: string | null;
};
type Member = {
  discordId: string;
  userName: string;
  lastLogin: number;
  signedOut: boolean;
  owner?: boolean;
  roles: string[];
  buckets: string[];
  rolesUnknown?: boolean;
  overrides: Record<string, boolean>;
  characters: Character[];
  appVersion: string | null;
  /** `none`: no addon on their PC; null: their app hasn't said. */
  addonVersion: string | null;
  lastSeenAt: number | null;
  online: boolean;
};

const MIN = 60000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const now = Date.now();

const cap = (
  key: string,
  group: string,
  label: string,
  help: string,
  implies?: string[],
) => ({
  key,
  group,
  label,
  help,
  ...(implies ? { implies } : {}),
});

const CAPABILITIES = [
  cap(
    'analysisView',
    'Analysis',
    'See Analysis',
    'Pull reports, Night summary, Progression and the Journal.',
  ),
  cap(
    'analysisEdit',
    'Analysis',
    'Edit Analysis',
    'Boss settings, the avoidable list, cooldown notes, imports, Re-run and the combat potion list.',
    ['analysisView'],
  ),
  cap(
    'watcherManage',
    'Analysis',
    'Manage top-guild watcher',
    'Pick the guilds Progression compares against and run the crawl.',
    ['analysisView'],
  ),
  cap(
    'liveWatch',
    'Live',
    'Watch live streams',
    'See and watch who is live. Anyone signed in can go live.',
  ),
  cap(
    'videoManage',
    'Recordings',
    'Manage anyone’s recordings',
    'Delete, protect, tag or replace recordings other people uploaded (everyone can manage their own).',
  ),
  cap(
    'chatModerate',
    'Recordings',
    'Delete anyone’s chat messages',
    'Remove video chat messages other people wrote (everyone can delete their own).',
  ),
  cap(
    'clipSendOwn',
    'Coaching',
    'Send clips to their own channel',
    'Send to Discord, to the personal channel an officer mapped for them.',
  ),
  cap(
    'clipSendAny',
    'Coaching',
    'Send clips to any channel',
    'Any raider’s channel or a main text channel (the channel override).',
  ),
  cap(
    'clipChannels',
    'Coaching',
    'Edit personal channels',
    'Map raiders to their personal Discord channels.',
  ),
  cap(
    'flagsModerate',
    'Coaching',
    'Edit anyone’s flags',
    'Rename or delete flags other people made (everyone can edit their own).',
  ),
  cap('recruit', 'Recruiting', 'Recruiting page', 'The /recruit web page.'),
  cap(
    'planView',
    'Plans',
    'See cooldown plans',
    'Open the raid’s cooldown plans and your own assignments.',
  ),
  cap(
    'planEditOwn',
    'Plans',
    'Edit their own plan rows',
    'Move their own cooldowns on a plan.',
    ['planView'],
  ),
  cap(
    'planEditAll',
    'Plans',
    'Edit everyone’s plan rows',
    'Move anyone’s cooldowns, add and remove rows, change boss timelines.',
    ['planView'],
  ),
  cap(
    'charactersManage',
    'People',
    'Link characters to people',
    'Add or remove which WoW characters belong to which member.',
  ),
];
const ALL = CAPABILITIES.map((c) => c.key);

const DEFAULT_BUCKETS: Bucket[] = [
  { id: 'officer', name: 'Officer', rank: 4, grants: [...ALL] },
  {
    id: 'raider',
    name: 'Raider',
    rank: 3,
    grants: [
      'analysisView',
      'liveWatch',
      'clipSendOwn',
      'planView',
      'planEditOwn',
    ],
  },
  {
    id: 'trial',
    name: 'Trial',
    rank: 2,
    grants: ['analysisView', 'clipSendOwn', 'planView'],
  },
  { id: 'member', name: 'Member', rank: 1, grants: ['clipSendOwn'] },
];
const DEFAULT_ROLE_MAP: Record<string, string> = {
  officer: 'officer',
  raider: 'raider',
  trial: 'trial',
  'friends & family': 'member',
};
const DEFAULT_GRANT_ONLY: Record<string, string> = { recruiter: 'raider' };
const ROLES = [
  { id: 'r1', name: 'Officer', position: 9, color: 0xe67e22 },
  { id: 'r2', name: 'Raider', position: 8, color: 0x3498db },
  { id: 'r3', name: 'Trial', position: 7, color: 0x1abc9c },
  { id: 'r4', name: 'Friends & Family', position: 5, color: 0x9b59b6 },
  { id: 'r5', name: 'Recruiter', position: 4, color: 0 },
  { id: 'r6', name: 'Raid Bots', position: 2, color: 0x95a5a6 },
];

const ch = (
  name: string,
  realm: string,
  source: 'auto' | 'manual',
  ago: number,
): Character => ({
  key: `${name.toLowerCase()}-${realm.toLowerCase().replace(/[ ']/g, '')}`,
  guid: source === 'auto' ? `Player-1234-0${name.length}ABCDEF` : null,
  name,
  realm,
  region: 'US',
  source,
  addedAt: now - ago,
  addedBy: source === 'auto' ? null : 'd1',
});

const seedMembers = (): Member[] => [
  {
    discordId: 'd1',
    userName: 'Evi',
    lastLogin: (now - 3 * MIN) / 1000,
    signedOut: false,
    owner: true,
    roles: ['officer'],
    buckets: ['officer'],
    overrides: {},
    characters: [ch('Evithra', "Zul'jin", 'auto', 40 * DAY)],
    appVersion: '1.9.177',
    addonVersion: '0.2.6',
    lastSeenAt: now - 10000,
    online: true,
  },
  {
    discordId: 'd2',
    userName: 'Puzzlebox',
    lastLogin: (now - 2 * HOUR) / 1000,
    signedOut: false,
    roles: ['raider', 'officer'],
    buckets: ['officer', 'raider'],
    overrides: {},
    characters: [
      ch('Puzzlebox', "Zul'jin", 'auto', 20 * DAY),
      ch('Puzzlepal', "Zul'jin", 'manual', 8 * DAY),
    ],
    appVersion: '1.9.177',
    addonVersion: '0.2.6',
    lastSeenAt: now - 20000,
    online: true,
  },
  {
    discordId: 'd3',
    userName: 'Brindle',
    lastLogin: (now - 5 * MIN) / 1000,
    signedOut: false,
    roles: ['raider'],
    buckets: ['raider'],
    overrides: { planEditAll: true, clipSendOwn: false },
    characters: [
      ch('Brindle', 'Area 52', 'auto', 30 * DAY),
      ch('Brindlette', 'Area 52', 'auto', 12 * DAY),
      ch('Brindlecat', 'Area 52', 'manual', 2 * DAY),
      ch('Brindleboo', 'Area 52', 'auto', 1 * DAY),
    ],
    appVersion: '1.9.177',
    addonVersion: '0.2.5',
    lastSeenAt: now - 5 * MIN,
    online: false,
  },
  {
    discordId: 'd4',
    userName: 'Wafflehound',
    lastLogin: (now - 30 * HOUR) / 1000,
    signedOut: false,
    roles: ['raider'],
    buckets: ['raider'],
    overrides: {},
    characters: [ch('Wafflehound', 'Stormrage', 'auto', 50 * DAY)],
    appVersion: '1.9.160',
    addonVersion: null,
    lastSeenAt: now - 27 * HOUR,
    online: false,
  },
  {
    discordId: 'd5',
    userName: 'Tessaly',
    lastLogin: (now - 3 * DAY) / 1000,
    signedOut: false,
    roles: ['trial'],
    buckets: ['trial'],
    overrides: {},
    characters: [ch('Tessaly', 'Illidan', 'auto', 6 * DAY)],
    appVersion: '1.9.177',
    addonVersion: 'none',
    lastSeenAt: now - 3 * DAY,
    online: false,
  },
  {
    discordId: 'd6',
    userName: 'Gnomeregan Jim',
    lastLogin: (now - 9 * DAY) / 1000,
    signedOut: true,
    roles: ['friends & family'],
    buckets: ['member'],
    overrides: {},
    characters: [],
    appVersion: '1.9.171',
    addonVersion: null,
    lastSeenAt: now - 9 * DAY,
    online: false,
  },
  {
    discordId: 'd7',
    userName: 'Mossback',
    lastLogin: (now - 70 * MIN) / 1000,
    signedOut: false,
    roles: ['raider'],
    buckets: ['raider'],
    overrides: {},
    characters: [ch('Mossback', 'Sargeras', 'auto', 15 * DAY)],
    appVersion: '1.9.177',
    addonVersion: '0.2.6',
    lastSeenAt: now - 70 * MIN,
    online: false,
  },
  {
    discordId: 'd8',
    userName: 'Quillfeather',
    lastLogin: (now - 20 * DAY) / 1000,
    signedOut: false,
    roles: [],
    buckets: [],
    rolesUnknown: true,
    overrides: {},
    characters: [],
    appVersion: null,
    addonVersion: null,
    lastSeenAt: null,
    online: false,
  },
];

const AUDIT = (): Record<string, unknown>[] => [
  {
    at: now - 4 * MIN,
    by: 'd1',
    byName: 'Evi',
    action: 'member.overrides',
    target: 'd3',
    detail: { overrides: { planEditAll: true } },
  },
  {
    at: now - 40 * MIN,
    by: 'd2',
    byName: 'Puzzlebox',
    action: 'characters.auto',
    target: 'd2',
    detail: { guid: 'Player-1234-0ABCDEF', key: 'puzzlebox-zuljin', from: 'd7' },
  },
  { at: now - 3 * HOUR, by: 'd1', byName: 'Evi', action: 'permissions.save', detail: { buckets: 4, roles: 4 } },
  {
    at: now - 5 * HOUR,
    by: 'd1',
    byName: 'Evi',
    action: 'characters.add',
    target: 'd2',
    detail: { keys: ['puzzlepal-zuljin'] },
  },
  {
    at: now - 1 * DAY,
    by: 'd3',
    byName: 'Brindle',
    action: 'doc.ops',
    // Belo'ren (beloren_boss_hp.txt), Mythic, this raid week.
    target: `plan/3182-16-${weekOf(now)}`,
    detail: { count: 1, ops: 7, firstVersion: 12, lastVersion: 12 },
  },
  {
    at: now - 1 * DAY - 20 * MIN,
    by: 'd3',
    byName: 'Brindle',
    action: 'doc.ops',
    target: `setup/16-${weekOf(now)}`,
    detail: { count: 1, ops: 2, firstVersion: 3, lastVersion: 3 },
  },
  {
    at: now - 1 * DAY - 40 * MIN,
    by: 'd1',
    byName: 'Evi',
    action: 'doc.ops',
    target: 'roster/team',
    detail: { count: 1, ops: 1, firstVersion: 9, lastVersion: 9 },
  },
  {
    at: now - 1 * DAY - HOUR,
    by: 'd1',
    byName: 'Evi',
    action: 'member.signOut',
    target: 'd6',
  },
  {
    at: now - 2 * DAY,
    by: 'd1',
    byName: 'Evi',
    action: 'member.overrides',
    target: 'd3',
    detail: { overrides: { clipSendOwn: false } },
  },
  { at: now - 6 * DAY, by: 'd1', byName: 'Evi', action: 'permissions.reset' },
];

const state = {
  buckets: structuredClone(DEFAULT_BUCKETS),
  roleMap: { ...DEFAULT_ROLE_MAP },
  grantOnly: { ...DEFAULT_GRANT_ONLY },
  customized: false,
  updatedAt: null as number | null,
  members: seedMembers(),
  audit: AUDIT(),
  viewAs: null as string | null,
};

const permissions = () => ({
  version: 2,
  capabilities: CAPABILITIES,
  buckets: state.buckets,
  roleMap: state.roleMap,
  grantOnly: state.grantOnly,
  roles: ROLES,
  roleError: '',
  customized: state.customized,
  updatedAt: state.updatedAt,
  updatedBy: state.updatedAt ? 'Evi' : null,
});

const memberRow = (m: Member) => ({
  ...m,
  buckets: bucketsOf(m.roles, m.rolesUnknown),
});

const bucketsOf = (roles: string[], unknown?: boolean) => {
  if (unknown) return [];
  const signIn = roles.some((r) => state.roleMap[r]);
  const ids = signIn
    ? [
        ...new Set(
          roles
            .flatMap((r) => [state.roleMap[r], state.grantOnly[r]])
            .filter(Boolean),
        ),
      ]
    : [];
  return state.buckets
    .filter((b) => ids.includes(b.id))
    .sort((a, b) => b.rank - a.rank)
    .map((b) => b.id);
};

const ok = (data: unknown) => ({ ok: true as const, data });
const fail = (error: string) => ({ ok: false as const, error });

const record = (entry: Record<string, unknown>) =>
  state.audit.unshift({ at: Date.now(), by: 'd1', byName: 'Evi', ...entry });

export const adminMock = (req: Record<string, any>): unknown | undefined => {
  switch (req.action) {
    case 'permissions':
      return ok(permissions());
    case 'setPermissions': {
      // Strict, like the main process: it forwards only these fields.
      const extra = Object.keys(req).filter(
        (k) => !['action', 'buckets', 'roleMap', 'grantOnly'].includes(k),
      );
      if (extra.length) return fail(`Unexpected fields: ${extra.join(', ')}`);
      const buckets = req.buckets as Bucket[];
      const roleMap = req.roleMap as Record<string, string>;
      if (!Object.keys(roleMap).length)
        return fail(
          'Map at least one Discord role to a rank, or nobody could sign in.',
        );
      state.buckets = structuredClone(buckets);
      state.roleMap = { ...roleMap };
      state.grantOnly = { ...(req.grantOnly ?? state.grantOnly) };
      state.customized = true;
      state.updatedAt = Date.now();
      record({ action: 'permissions.save', detail: { buckets: state.buckets.length, roles: Object.keys(state.roleMap).length } });
      return ok(permissions());
    }
    case 'resetPermissions':
      state.buckets = structuredClone(DEFAULT_BUCKETS);
      state.roleMap = { ...DEFAULT_ROLE_MAP };
      state.grantOnly = { ...DEFAULT_GRANT_ONLY };
      state.customized = false;
      state.updatedAt = null;
      record({ action: 'permissions.reset' });
      return ok(permissions());
    case 'permissionMembers':
      return ok({
        now: Math.floor(Date.now() / 1000),
        members: state.members.map(memberRow),
      });
    case 'members':
      return ok({
        members: state.members.map((m) => ({
          discordId: m.discordId,
          userName: m.userName,
          buckets: bucketsOf(m.roles, m.rolesUnknown),
          characters: m.characters,
        })),
      });
    case 'membersMe': {
      // The harness user signs in as Puzzlebox (scenes' cloudDiscordName).
      const m = state.members.find((x) => x.userName === 'Puzzlebox');
      return m
        ? ok({
            discordId: m.discordId,
            userName: m.userName,
            buckets: bucketsOf(m.roles, m.rolesUnknown),
            characters: m.characters,
          })
        : undefined;
    }
    case 'setMemberOverrides': {
      const m = state.members.find((x) => x.discordId === req.discordId);
      if (!m) return fail('Not found');
      if (m.owner) return fail("The owner's permissions can't be changed");
      Object.entries(req.overrides as Record<string, boolean | null>).forEach(
        ([key, value]) => {
          if (value === null) delete m.overrides[key];
          else m.overrides[key] = value;
          record({
            action: 'member.overrides',
            target: m.discordId,
            detail: { overrides: { [key]: value } },
          });
        },
      );
      return ok(memberRow(m));
    }
    case 'setMemberCharacters': {
      const m = state.members.find((x) => x.discordId === req.discordId);
      if (!m) return fail('Not found');
      (req.remove as string[] | undefined)?.forEach((key) => {
        m.characters = m.characters.filter((c) => c.key !== key);
        record({
          action: 'characters.remove',
          target: m.discordId,
          detail: { keys: [key] },
        });
      });
      (req.add as { name: string; realm: string }[] | undefined)?.forEach(
        ({ name, realm }) => {
          m.characters.push({
            ...ch(name, realm, 'manual', 0),
            addedAt: Date.now(),
          });
          record({
            action: 'characters.add',
            target: m.discordId,
            detail: { keys: [m.characters[m.characters.length - 1].key] },
          });
        },
      );
      return ok({ characters: m.characters });
    }
    case 'signOutMember': {
      const m = state.members.find((x) => x.discordId === req.discordId);
      if (!m) return fail('Not found');
      m.signedOut = true;
      m.online = false;
      record({ action: 'member.signOut', target: m.discordId });
      return ok({});
    }
    case 'removeMember': {
      const m = state.members.find((x) => x.discordId === req.discordId);
      if (!m) return fail('Unknown member');
      if (!m.signedOut) return fail('Sign them out first.');
      state.members = state.members.filter((x) => x !== m);
      record({
        action: 'member.remove',
        target: m.discordId,
        detail: { targetName: m.userName },
      });
      return ok({});
    }
    case 'audit': {
      const limit = Math.min(Number(req.limit) || 100, 500);
      const list = state.audit.filter(
        (e) =>
          (!req.before || (e.at as number) < req.before) &&
          (!req.actionFilter || e.action === req.actionFilter),
      );
      return ok({ entries: list.slice(0, limit), more: list.length > limit });
    }
    case 'liveStatus':
      return ok({
        state: 'open',
        connectionId: 'harness-1',
        since: now - 12 * MIN,
      });
    case 'setViewAs': {
      state.viewAs = req.role ?? null;
      return ok(viewAsAnswer());
    }
    case 'permissionsMe':
      // Only while viewing as a rank; otherwise the real (owner) answer stands.
      return state.viewAs ? ok(viewAsAnswer()) : undefined;
    default:
      return undefined;
  }
};

const viewAsAnswer = () => {
  const b = state.buckets.find((x) => x.id === state.viewAs);
  return {
    owner: true,
    viewAs: state.viewAs,
    roles: [],
    buckets: ['officer'],
    overrides: {},
    can: Object.fromEntries(
      ALL.map((k) => [k, b ? b.grants.includes(k) : false]),
    ),
  };
};
