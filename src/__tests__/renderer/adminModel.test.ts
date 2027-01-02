import {
  AUDIT_ACTIONS,
  accessLosses,
  reconnected,
  compareVersions,
  bossNameMap,
  describeAudit,
  addonState,
  filterMembers,
  newestAddonVersion,
  isOutOfDate,
  lastSeenLabel,
  missingNeeds,
  moveBucket,
  newestVersion,
  overrideChange,
  personAccess,
  renumberRanks,
  rolesUsing,
  sameDraft,
  slugifyBucketId,
  sortBuckets,
  withOverride,
  type AuditNames,
  type Bucket,
  type Capability,
  type MemberRow,
} from '../../renderer/admin/model';
import { CAPABILITY_NEEDS } from '../../renderer/admin/capabilityNeeds';

const bucket = (id: string, rank: number, grants: string[] = []): Bucket => ({
  id,
  name: id[0].toUpperCase() + id.slice(1),
  rank,
  grants,
});

const caps: Capability[] = [
  { key: 'planView', group: 'Plans', label: 'See cooldown plans', help: '' },
  {
    key: 'planEditAll',
    group: 'Plans',
    label: "Edit everyone's plan rows",
    help: '',
    implies: ['planView'],
  },
  { key: 'videoManage', group: 'Videos', label: 'Manage videos', help: '' },
];

describe('versions', () => {
  test('compares numbers, not text', () => {
    expect(compareVersions('1.9.177', '1.9.9')).toBeGreaterThan(0);
    expect(compareVersions('1.10.0', '1.9.177')).toBeGreaterThan(0);
    expect(compareVersions('1.9.176', '1.9.177')).toBeLessThan(0);
    expect(compareVersions('1.9', '1.9.0')).toBe(0);
    expect(compareVersions('2', '1.99.99')).toBeGreaterThan(0);
  });
  test('a pre-release is older than its release', () => {
    expect(compareVersions('1.10.0-beta.1', '1.10.0')).toBeLessThan(0);
    expect(compareVersions('1.10.0', '1.10.0-beta.1')).toBeGreaterThan(0);
    expect(compareVersions('1.10.0-beta.1', '1.10.0-beta.2')).toBeLessThan(0);
    expect(compareVersions('1.10.0+build5', '1.10.0')).toBe(0);
  });
  test('newest and out-of-date', () => {
    const newest = newestVersion([
      '1.9.9',
      null,
      '1.9.177',
      undefined,
      '1.9.20',
    ]);
    expect(newest).toBe('1.9.177');
    expect(isOutOfDate('1.9.9', newest)).toBe(true);
    expect(isOutOfDate('1.9.177', newest)).toBe(false);
    expect(isOutOfDate(null, newest)).toBe(false);
    expect(isOutOfDate('1.0.0', null)).toBe(false);
    expect(newestVersion([null, undefined])).toBeNull();
  });
});

describe('ranks', () => {
  test('highest rank first, ties by name', () => {
    const list = [
      bucket('member', 1),
      bucket('officer', 9),
      bucket('raider', 5),
      bucket('alt', 5),
    ];
    expect(sortBuckets(list).map((b) => b.id)).toEqual([
      'officer',
      'alt',
      'raider',
      'member',
    ]);
  });
  test('moving swaps neighbours and renumbers; edges do nothing', () => {
    const list = [
      bucket('officer', 3),
      bucket('raider', 2),
      bucket('member', 1),
    ];
    const down = moveBucket(list, 'officer', 1);
    expect(sortBuckets(down).map((b) => b.id)).toEqual([
      'raider',
      'officer',
      'member',
    ]);
    expect(sortBuckets(down).map((b) => b.rank)).toEqual([3, 2, 1]);
    expect(moveBucket(list, 'officer', -1)).toBe(list);
    expect(moveBucket(list, 'member', 1)).toBe(list);
    expect(moveBucket(list, 'nobody', 1)).toBe(list);
    expect(
      renumberRanks([bucket('a', 0), bucket('b', 0)]).map((b) => b.rank),
    ).toEqual([2, 1]);
  });
  test('ids made from names are valid and unique', () => {
    expect(slugifyBucketId('New rank', [])).toBe('new-rank');
    expect(slugifyBucketId('New rank', ['new-rank'])).toBe('new-rank-2');
    expect(slugifyBucketId('New rank', ['new-rank', 'new-rank-2'])).toBe(
      'new-rank-3',
    );
    expect(slugifyBucketId('  !!  ', [])).toBe('rank');
    const long = slugifyBucketId('x'.repeat(80), ['x'.repeat(36)]);
    expect(long).toMatch(/^[a-z0-9][a-z0-9-]{0,39}$/);
  });
  test('roles using a rank', () => {
    expect(
      rolesUsing(
        { raider: 'raider', trial: 'raider', officer: 'officer' },
        'raider',
      ).sort(),
    ).toEqual(['raider', 'trial']);
    expect(rolesUsing({}, 'raider')).toEqual([]);
  });
  test('needs: the built-in table has the plan lines and flags a rank missing one', () => {
    expect(CAPABILITY_NEEDS.planEditOwn).toEqual(['planView']);
    expect(CAPABILITY_NEEDS.planEditAll).toEqual(['planView']);
    expect(missingNeeds('planEditAll', ['planEditAll'])).toEqual(['planView']);
    expect(missingNeeds('planEditAll', ['planEditAll', 'planView'])).toEqual(
      [],
    );
    expect(missingNeeds('videoManage', [])).toEqual([]);
  });
  test('sameDraft ignores order', () => {
    const a = {
      buckets: [bucket('a', 2, ['x', 'y']), bucket('b', 1)],
      roleMap: { r: 'a', s: 'b' },
    };
    const b = {
      buckets: [bucket('b', 1), bucket('a', 2, ['y', 'x'])],
      roleMap: { s: 'b', r: 'a' },
    };
    expect(sameDraft(a, b)).toBe(true);
    expect(sameDraft(a, { ...b, roleMap: { s: 'b' } })).toBe(false);
    expect(
      sameDraft(a, { ...b, buckets: [bucket('b', 1), bucket('a', 2, ['x'])] }),
    ).toBe(false);
  });
});

describe('who loses access', () => {
  const m = (
    id: string,
    roles: string[] | undefined,
    extra: Partial<MemberRow> = {},
  ): MemberRow => ({
    discordId: id,
    userName: id,
    lastLogin: 1,
    signedOut: false,
    roles,
    ...extra,
  });
  const before = { raider: 'raider', trial: 'trial' };
  test('counts people whose only mapped roles are dropped', () => {
    const after = { raider: 'raider' };
    const lost = accessLosses(
      [
        m('a', ['trial']),
        m('b', ['trial', 'raider']),
        m('c', ['raider']),
        m('d', ['friend']),
      ],
      before,
      after,
    );
    expect(lost.map((x) => x.discordId)).toEqual(['a']);
  });
  test('skips the owner, signed-out people, unknown roles and old rows', () => {
    const lost = accessLosses(
      [
        m('o', ['trial'], { owner: true }),
        m('s', ['trial'], { signedOut: true }),
        m('u', [], { rolesUnknown: true }),
        m('old', undefined),
      ],
      before,
      {},
    );
    expect(lost).toEqual([]);
  });
});

describe('members list', () => {
  const rows: MemberRow[] = [
    {
      discordId: '1',
      userName: 'Puzzlebox',
      lastLogin: 1,
      signedOut: false,
      online: true,
      appVersion: '1.9.177',
      overrides: {},
      characters: [
        {
          key: 'puzzlebox-zuljin',
          guid: null,
          name: 'Puzzlebox',
          realm: "Zul'jin",
          region: null,
          source: 'auto',
          addedAt: 1,
          addedBy: null,
        },
      ],
    },
    {
      discordId: '2',
      userName: 'Evi',
      lastLogin: 1,
      signedOut: false,
      online: false,
      appVersion: '1.9.150',
      overrides: { planEditAll: true },
      characters: [],
    },
    { discordId: '3', userName: 'Old Row', lastLogin: 1, signedOut: false },
  ];
  test('search by name or character', () => {
    expect(
      filterMembers(rows, 'puzz', 'all', '1.9.177').map((r) => r.discordId),
    ).toEqual(['1']);
    expect(
      filterMembers(rows, "zul'jin", 'all', null).map((r) => r.discordId),
    ).toEqual(['1']);
    expect(
      filterMembers(rows, 'evi', 'all', null).map((r) => r.discordId),
    ).toEqual(['2']);
    expect(filterMembers(rows, '  ', 'all', null)).toHaveLength(3);
  });
  test('filters', () => {
    expect(
      filterMembers(rows, '', 'online', null).map((r) => r.discordId),
    ).toEqual(['1']);
    expect(
      filterMembers(rows, '', 'outdated', '1.9.177').map((r) => r.discordId),
    ).toEqual(['2']);
    expect(
      filterMembers(rows, '', 'custom', null).map((r) => r.discordId),
    ).toEqual(['2']);
  });
});

describe('addon versions', () => {
  const row = (discordId: string, addonVersion?: string | null): MemberRow => ({
    discordId,
    userName: discordId,
    lastLogin: 1,
    signedOut: false,
    appVersion: '1.9.177',
    addonVersion,
  });
  const rows = [
    row('new', '0.2.10'),
    row('old', '0.2.9'),
    row('none', 'none'),
    row('unknown', null),
    row('older server'),
  ];

  test('"none" is never compared as a version', () => {
    expect(newestAddonVersion(rows)).toBe('0.2.10');
    expect(newestAddonVersion([row('a', 'none')])).toBeNull();
    expect(addonState('none', '0.2.10')).toEqual({ kind: 'missing' });
    expect(addonState(null, '0.2.10')).toEqual({ kind: 'unknown' });
    expect(addonState(undefined, null)).toEqual({ kind: 'unknown' });
    expect(addonState('0.2.9', '0.2.10')).toEqual({
      kind: 'installed',
      version: '0.2.9',
      outOfDate: true,
    });
    expect(addonState('0.2.10', '0.2.10')).toMatchObject({ outOfDate: false });
  });

  test('the outdated filter also finds an old or missing addon', () => {
    expect(
      filterMembers(rows, '', 'outdated', '1.9.177').map((r) => r.discordId),
    ).toEqual(['old', 'none']);
  });
});

describe('live reconnect', () => {
  test('only a return to open from another state counts', () => {
    expect(reconnected({ state: 'closed' }, { state: 'open' })).toBe(true);
    expect(reconnected({ state: 'connecting' }, { state: 'open' })).toBe(true);
    expect(reconnected({ state: 'open' }, { state: 'open' })).toBe(false);
    expect(reconnected(null, { state: 'open' })).toBe(false);
    expect(reconnected({ state: 'open' }, { state: 'closed' })).toBe(false);
  });
  test('a role called like an Object method is not a mapped role', () => {
    const m = {
      discordId: '1',
      userName: 'x',
      lastLogin: 1,
      signedOut: false,
      roles: ['constructor'],
    };
    expect(accessLosses([m], {}, {})).toEqual([]);
  });
});

describe('last seen', () => {
  const now = new Date(2026, 10, 30, 21, 30).getTime();
  const seen = (at: Date | number | null, online = false) => ({
    online,
    lastSeenAt:
      typeof at === 'object' && at ? at.getTime() : (at as number | null),
    lastLogin: 0,
    signedOut: false,
  });
  // Labels leave the year out only in the current year.
  beforeEach(() => {
    jest.useFakeTimers({ now });
  });
  afterEach(() => {
    jest.useRealTimers();
  });
  test('online, minutes, today, yesterday, older, none', () => {
    expect(lastSeenLabel(seen(null, true), now)).toBe('Online now');
    expect(lastSeenLabel(seen(now - 20000), now)).toBe('Just now');
    expect(lastSeenLabel(seen(now - 5 * 60000), now)).toBe('5 min ago');
    expect(lastSeenLabel(seen(new Date(2026, 10, 30, 8, 5)), now)).toMatch(
      /^Today 8:05\sAM$/,
    );
    expect(lastSeenLabel(seen(new Date(2026, 10, 29, 21, 14)), now)).toMatch(
      /^Yesterday 9:14\sPM$/,
    );
    expect(lastSeenLabel(seen(new Date(2026, 10, 20, 21, 14)), now)).toMatch(
      /^Nov 20, 9:14\sPM$/,
    );
    expect(lastSeenLabel(seen(null), now)).toBe('—');
  });
  test('an old server row falls back to the last sign-in', () => {
    const at = new Date(2026, 10, 29, 21, 14).getTime() / 1000;
    expect(lastSeenLabel({ lastLogin: at, signedOut: false }, now)).toMatch(
      /^Yesterday/,
    );
  });
});

describe("one person's permissions", () => {
  const buckets = [
    bucket('raider', 2, ['planView']),
    bucket('officer', 3, ['planView', 'planEditAll', 'videoManage']),
  ];
  const byKey = (list: ReturnType<typeof personAccess>) =>
    Object.fromEntries(list.map((a) => [a.key, a]));
  test('union of ranks, then overrides, then needs', () => {
    const a = byKey(
      personAccess(caps, buckets, { buckets: ['raider'], overrides: {} }),
    );
    expect(a.planView).toMatchObject({
      rankDefault: true,
      override: 'default',
      effective: true,
    });
    expect(a.planEditAll).toMatchObject({
      rankDefault: false,
      effective: false,
    });
    const two = byKey(
      personAccess(caps, buckets, {
        buckets: ['raider', 'officer'],
        overrides: {},
      }),
    );
    expect(two.videoManage.effective).toBe(true);
    const denied = byKey(
      personAccess(caps, buckets, {
        buckets: ['officer'],
        overrides: { planView: false },
      }),
    );
    expect(denied.planView).toMatchObject({
      rankDefault: true,
      override: 'deny',
      chosen: false,
      effective: false,
    });
    // Edit-all stays chosen but can't work without See plans.
    expect(denied.planEditAll).toMatchObject({
      chosen: true,
      effective: false,
      lacking: ['planView'],
    });
    const allowed = byKey(
      personAccess(caps, buckets, {
        buckets: ['raider'],
        overrides: { planEditAll: true },
      }),
    );
    expect(allowed.planEditAll).toMatchObject({
      override: 'allow',
      effective: true,
      lacking: [],
    });
  });
  test('the owner has everything; an unknown rank gives nothing', () => {
    const o = personAccess(caps, buckets, {
      buckets: [],
      overrides: {},
      owner: true,
    });
    expect(o.every((x) => x.effective)).toBe(true);
    const none = personAccess(caps, buckets, {
      buckets: ['gone'],
      overrides: {},
    });
    expect(none.every((x) => !x.effective)).toBe(true);
  });
  test('override helpers', () => {
    expect(withOverride({ a: true }, 'a', 'default')).toEqual({});
    expect(withOverride({}, 'a', 'deny')).toEqual({ a: false });
    expect(withOverride({ a: false }, 'a', 'allow')).toEqual({ a: true });
    expect(overrideChange('a', 'default')).toEqual({ a: null });
    expect(overrideChange('a', 'allow')).toEqual({ a: true });
    expect(overrideChange('a', 'deny')).toEqual({ a: false });
  });
});

describe('describeAudit', () => {
  const names: AuditNames = {
    people: { '1': 'Evi', '2': 'Puzzlebox' },
    capabilities: { planEditAll: "Edit everyone's plan rows" },
    characters: {
      'puzzlebox-zuljin': "Puzzlebox-Zul'jin",
      'alt-area52': 'Alt-Area 52',
    },
  };
  const at = 1;
  test('saves and resets', () => {
    expect(
      describeAudit(
        { at, by: '1', byName: 'Evi', action: 'permissions.save' },
        names,
      ),
    ).toBe('Evi saved ranks and roles');
    expect(
      describeAudit(
        { at, by: '1', byName: 'Evi', action: 'permissions.reset' },
        names,
      ),
    ).toBe('Evi reset ranks and roles to the defaults');
  });
  test.each([
    [
      { from: 'v1.9.197', to: 'v1.9.198', started: true },
      'Evi updated the server (v1.9.197 to v1.9.198)',
    ],
    [
      { from: null, to: 'v1.9.198', started: true },
      'Evi updated the server (v1.9.198)',
    ],
    [
      {
        from: 'v1.9.198',
        to: null,
        started: false,
        why: 'The server is already on the latest release.',
      },
      'Evi tried to update the server: The server is already on the latest release.',
    ],
    [{ started: false }, 'Evi tried to update the server'],
    [undefined, 'Evi updated the server'],
  ])('server updates: %j', (detail, text) => {
    const entry = {
      at,
      by: '1',
      byName: 'Evi',
      action: 'server.update',
      detail,
    };
    expect(describeAudit(entry, names)).toBe(text);
    expect(AUDIT_ACTIONS.map((a) => a.value)).toContain('server.update');
  });
  test('overrides: allow, deny, remove', () => {
    const e = (overrides: Record<string, boolean | null>) => ({
      at,
      by: '1',
      byName: 'Evi',
      action: 'member.overrides',
      target: '2',
      detail: { overrides },
    });
    expect(describeAudit(e({ planEditAll: true }), names)).toBe(
      "Evi allowed Puzzlebox: Edit everyone's plan rows",
    );
    expect(describeAudit(e({ planEditAll: false }), names)).toBe(
      "Evi denied Puzzlebox: Edit everyone's plan rows",
    );
    expect(describeAudit(e({ planEditAll: null }), names)).toBe(
      "Evi reset Puzzlebox: Edit everyone's plan rows to their rank",
    );
    expect(describeAudit(e({ mystery: true }), names)).toBe(
      'Evi allowed Puzzlebox: mystery',
    );
    expect(
      describeAudit(
        { at, by: '1', byName: 'Evi', action: 'member.overrides', target: '2' },
        names,
      ),
    ).toBe("Evi changed Puzzlebox's permissions");
  });
  test('sign-out and characters', () => {
    expect(
      describeAudit(
        { at, by: '1', byName: 'Evi', action: 'member.signOut', target: '2' },
        names,
      ),
    ).toBe('Evi signed Puzzlebox out');
    // Removed: no longer in the members list, so the name comes from the entry.
    expect(
      describeAudit(
        {
          at,
          by: '1',
          byName: 'Evi',
          action: 'member.remove',
          target: '999',
          detail: { targetName: 'Gone' },
        },
        names,
      ),
    ).toBe('Evi removed Gone from the members list');
    expect(
      describeAudit(
        {
          at,
          by: '2',
          byName: 'Puzzlebox',
          action: 'characters.auto',
          target: '2',
          detail: { guid: 'Player-1-0A', key: 'puzzlebox-zuljin', from: '1' },
        },
        names,
      ),
    ).toBe("Puzzlebox's app linked Puzzlebox-Zul'jin (it was Evi's)");
    // Fallback: the older name + realm shape.
    expect(
      describeAudit(
        {
          at,
          by: '2',
          byName: 'Puzzlebox',
          action: 'characters.auto',
          target: '2',
          detail: { name: 'Puzzlebox', realm: "Zul'jin" },
        },
        names,
      ),
    ).toBe("Puzzlebox's app linked Puzzlebox-Zul'jin");
    expect(
      describeAudit(
        {
          at,
          by: '1',
          byName: 'Evi',
          action: 'characters.add',
          target: '2',
          detail: { keys: ['alt-area52', 'unknown-key'] },
        },
        names,
      ),
    ).toBe('Evi linked Alt-Area 52, unknown-key to Puzzlebox');
    expect(
      describeAudit(
        {
          at,
          by: '1',
          byName: 'Evi',
          action: 'characters.add',
          target: '2',
          detail: { added: [{ name: 'Alt', realm: 'Area-52' }] },
        },
        names,
      ),
    ).toBe('Evi linked Alt-Area-52 to Puzzlebox');
    expect(
      describeAudit(
        {
          at,
          by: '1',
          byName: 'Evi',
          action: 'characters.remove',
          target: '2',
          detail: { keys: ['alt-area52'] },
        },
        names,
      ),
    ).toBe('Evi unlinked Alt-Area 52 from Puzzlebox');
    expect(
      describeAudit(
        {
          at,
          by: '1',
          byName: 'Evi',
          action: 'characters.remove',
          target: '2',
          detail: { keys: ['alt-area52'], movedTo: '1' },
        },
        names,
      ),
    ).toBe('Evi unlinked Alt-Area 52 from Puzzlebox (moved to Evi)');
    expect(
      describeAudit(
        {
          at,
          by: '2',
          byName: 'Puzzlebox',
          action: 'characters.refused',
          target: '2',
          detail: { key: 'alt-area52', holder: '1', reason: 'claimed' },
        },
        names,
      ),
    ).toBe(
      "Puzzlebox's app tried to claim Alt-Area 52 (already linked to Evi)",
    );
  });
  test('plan edits, unknown people and unknown actions', () => {
    expect(
      describeAudit(
        {
          at,
          by: '2',
          byName: 'Puzzlebox',
          action: 'doc.ops',
          target: 'plan/boss-1',
          detail: { count: 1, ops: 3, firstVersion: 4, lastVersion: 4 },
        },
        names,
      ),
    ).toBe('Puzzlebox made 3 plan edits on plan boss 1');
    expect(
      describeAudit(
        {
          at,
          by: '2',
          byName: 'Puzzlebox',
          action: 'doc.ops',
          detail: { count: 1 },
        },
        names,
      ),
    ).toBe('Puzzlebox made 1 plan edit');
    expect(
      describeAudit(
        { at, by: '1', byName: 'Evi', action: 'member.signOut', target: '999' },
        names,
      ),
    ).toBe('Evi signed someone out');
    expect(
      describeAudit(
        { at, by: null, byName: 'Server', action: 'something.new' },
        names,
      ),
    ).toBe('Server: something.new');
  });

  test('names plans by boss, difficulty and week; setups by difficulty and week', () => {
    // The week tag names the year only for another year: pin "now" to Dec 2026.
    jest.useFakeTimers().setSystemTime(new Date(2026, 11, 5, 12));
    const at = 0;
    const edit = (target: string, ops = 3) =>
      describeAudit(
        {
          at,
          by: '1',
          byName: 'Evi',
          action: 'doc.ops',
          target,
          detail: { count: 1, ops, firstVersion: 4, lastVersion: 4 },
        },
        { ...names, bosses: { 3182: "Belo'ren, Child of Al'ar" } },
      );
    expect(edit('plan/3182-16-2026-12-01')).toBe(
      "Evi made 3 plan edits on Belo'ren, Child of Al'ar (Mythic, week of Dec 1)",
    );
    // A boss the bosses list doesn't know (or the list didn't load).
    expect(edit('plan/3421-15-2026-11-24', 1)).toBe(
      'Evi made 1 plan edit on boss 3421 (Heroic, week of Nov 24)',
    );
    expect(edit('setup/16-2026-12-01', 2)).toBe(
      'Evi made 2 setup edits (Mythic, week of Dec 1)',
    );
    expect(edit('roster/team', 5)).toBe('Evi made 5 roster edits');
    // Guild aura sounds, one document per boss and one for every fight.
    expect(edit('auras/3182', 1)).toBe(
      "Evi made 1 aura sound edit on Belo'ren, Child of Al'ar",
    );
    expect(edit('auras/3009', 2)).toBe(
      'Evi made 2 aura sound edits on boss 3009',
    );
    expect(edit('auras/always')).toBe(
      'Evi made 3 aura sound edits for every fight',
    );
    // Strategy guides, one per boss and difficulty.
    expect(edit('boards/3182-16', 2)).toBe(
      "Evi made 2 strategy guide edits on Belo'ren, Child of Al'ar (Mythic)",
    );
    expect(edit('boards/3009-15', 1)).toBe(
      'Evi made 1 strategy guide edit on boss 3009 (Heroic)',
    );
    // Wave 4: the calendar's documents.
    expect(edit('calendar/config', 2)).toBe('Evi made 2 calendar edits');
    expect(edit('calendar/away', 1)).toBe('Evi made 1 time away edit');
    expect(edit('signups/2026-12-01', 3)).toBe(
      'Evi made 3 post out edits (week of Dec 1)',
    );
    // Not a Tuesday, so not a plan id: the raw wording stays.
    expect(edit('plan/3182-16-2026-12-02')).toBe(
      'Evi made 3 plan edits on plan 3182 16 2026 12 02',
    );
    // N3: a week from last year names the year (the log keeps 13 months).
    expect(edit('plan/3182-16-2025-12-02')).toBe(
      "Evi made 3 plan edits on Belo'ren, Child of Al'ar (Mythic, week of Dec 2, 2025)",
    );
    expect(edit('setup/15-2025-12-02', 1)).toBe(
      'Evi made 1 setup edit (Heroic, week of Dec 2, 2025)',
    );
    // N4: only the team roster is "roster edits"; other roster ids keep the raw wording.
    expect(edit('roster/other', 2)).toBe(
      'Evi made 2 plan edits on roster other',
    );
    jest.useRealTimers();
  });

  test('a boss with an empty name shows as "boss <id>" (N2)', () => {
    expect(
      describeAudit(
        {
          at: 0,
          by: '1',
          byName: 'Evi',
          action: 'doc.ops',
          target: 'plan/3182-16-2026-12-01',
          detail: { count: 1, ops: 1 },
        },
        { ...names, bosses: { 3182: '' } },
      ),
    ).toMatch(/^Evi made 1 plan edit on boss 3182 \(Mythic, week of Dec 1/);
  });
});

describe('bossNameMap (N2)', () => {
  test('keeps the first non-empty name per boss from the newest-first list', () => {
    expect(
      bossNameMap([
        { encounterId: 9, encounterName: 'Other (newest)' },
        { encounterId: 3182, encounterName: '' },
        { encounterId: 3182, encounterName: "Kith'ix" },
        { encounterId: 9, encounterName: 'Other (older difficulty)' },
        { encounterId: 5, encounterName: null },
      ]),
    ).toEqual({ 9: 'Other (newest)', 3182: "Kith'ix" });
  });
});

describe('raw ids in Activity (N5, N6)', () => {
  const names: AuditNames = { people: { '1': 'Evi' }, capabilities: {} };
  const at = 1;
  test('characters keep the names stored with the entry, not the bare key', () => {
    expect(
      describeAudit(
        {
          at,
          by: '1',
          byName: 'Evi',
          action: 'characters.remove',
          target: '2',
          detail: {
            keys: ['puzzlebox-zuljin'],
            characters: [{ name: 'Puzzlebox', realm: "Zul'jin" }],
            targetName: 'Puzzle',
            movedTo: '3',
            movedToName: 'Jim',
          },
        },
        names,
      ),
    ).toBe("Evi unlinked Puzzlebox-Zul'jin from Puzzle (moved to Jim)");
    expect(
      describeAudit(
        {
          at,
          by: '2',
          byName: 'Puzzle',
          action: 'characters.refused',
          target: '2',
          detail: {
            key: 'puzzlebox-zuljin',
            character: { name: 'Puzzlebox', realm: "Zul'jin" },
            holder: '3',
            holderName: 'Jim',
            reason: 'claimed',
          },
        },
        names,
      ),
    ).toBe(
      "Puzzle's app tried to claim Puzzlebox-Zul'jin (already linked to Jim)",
    );
  });
  test('a removed person is named from the entry', () => {
    expect(
      describeAudit(
        {
          at,
          by: '1',
          byName: 'Evi',
          action: 'member.overrides',
          target: '2',
          detail: { overrides: {}, targetName: 'Rowan' },
        },
        names,
      ),
    ).toBe("Evi changed Rowan's permissions");
  });
  test('an unknown action names a person by name, anything else as written', () => {
    expect(
      describeAudit(
        { at, by: '1', byName: 'Evi', action: 'member.promoted', target: '1' },
        names,
      ),
    ).toBe('Evi: member.promoted Evi');
    expect(
      describeAudit(
        {
          at,
          by: '1',
          byName: 'Evi',
          action: 'member.promoted',
          target: '2',
          detail: { targetName: 'Rowan' },
        },
        names,
      ),
    ).toBe('Evi: member.promoted Rowan');
    expect(
      describeAudit(
        { at, by: '1', byName: 'Evi', action: 'thing.done', target: 'x/y' },
        names,
      ),
    ).toBe('Evi: thing.done x/y');
  });
  test("the server's Boss <id> placeholder never wins over a real name", () => {
    expect(
      bossNameMap([
        { encounterId: 3182, encounterName: 'Boss 3182' },
        { encounterId: 3182, encounterName: "Belo'ren" },
      ]),
    ).toEqual({ 3182: "Belo'ren" });
  });
});

describe('loot activity', () => {
  const names: AuditNames = { people: {}, capabilities: {} };
  const say = (action: string, target: string, detail = {}) =>
    describeAudit(
      { at: 0, by: '1', byName: 'Evi', action, target, detail },
      names,
    );

  test('reads as what it is, not as a plan edit or a raw key', () => {
    expect(say('doc.ops', 'wishlist/pabc123', { ops: 3 })).toBe(
      'Evi made 3 wishlist edits',
    );
    expect(say('doc.ops', 'loot/settings', { ops: 1 })).toBe(
      'Evi made 1 Loot settings edit',
    );
    expect(say('loot.ledger.import', 'ledger', { imported: 2 })).toBe(
      'Evi imported 2 loot ledger entries',
    );
    expect(say('loot.ledger.delete', 'a-1')).toBe(
      'Evi deleted a loot ledger entry',
    );
    expect(say('loot.ledger.undone', 'ledger', { removed: 2 })).toBe(
      'Evi undid 2 loot awards in game',
    );
    expect(say('loot.ledger.undone', 'ledger', { removed: 1 })).toBe(
      'Evi undid 1 loot award in game',
    );
    expect(AUDIT_ACTIONS.map((a) => a.value)).toContain('loot.ledger.undone');
    expect(say('loot.sim.import', 'haaaaaa1')).toBe('Evi imported a sim');
    expect(AUDIT_ACTIONS.map((a) => a.value)).toContain('loot.ledger.delete');
  });
});
