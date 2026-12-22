import { RecStatus } from '../../main/types';
import { VideoCategory } from '../../types/VideoCategory';
import {
  attentionChips,
  problemList,
  bossRows,
  dateLine,
  homeTitle,
  isRaidNightToday,
  latestNight,
  nightStats,
  recorderFix,
  topLogsDifficulty,
  weekCounts,
  WEEK_MS,
  type AttentionInput,
  type HomePull,
} from '../../renderer/home/model';

let n = 0;
const pull = (over: Partial<HomePull>): HomePull => {
  n += 1;
  return {
    id: `p${n}`,
    encounterId: 1,
    encounterName: 'Alpha',
    difficultyId: 16,
    night: '2026-11-25',
    pullNumber: n,
    result: 'wipe',
    bossPercent: 50,
    duration: 120,
    createdAt: n * 1000,
    ...over,
  };
};

describe('night stats', () => {
  const pulls = [
    pull({ bossPercent: 60 }),
    pull({ bossPercent: 20 }),
    pull({ duration: 4, bossPercent: 99 }),
    pull({ result: 'kill', bossPercent: 0 }),
    pull({ encounterId: 2, encounterName: 'Beta', bossPercent: null }),
    pull({ night: '2026-11-20', bossPercent: 1 }),
  ];
  it('counts the night only, leaves resets out, splits kills and wipes', () => {
    const s = nightStats(pulls, '2026-11-25', false);
    expect([s.pulls, s.kills, s.wipes]).toEqual([4, 1, 3]);
  });
  it('counts resets when Show resets is on', () => {
    expect(nightStats(pulls, '2026-11-25', true).pulls).toBe(5);
  });
  it('gives each boss its lowest boss % and whether it died', () => {
    const [a, b] = nightStats(pulls, '2026-11-25', false).bosses;
    expect(a).toMatchObject({
      encounterName: 'Alpha',
      pulls: 3,
      kills: 1,
      bestPercent: 20,
      killed: true,
    });
    expect(b).toMatchObject({
      encounterName: 'Beta',
      bestPercent: null,
      killed: false,
    });
  });
  it('is empty for a night with no pulls', () => {
    expect(nightStats(pulls, '2026-01-01', false)).toMatchObject({
      pulls: 0,
      bosses: [],
    });
  });
});

describe('boss rows', () => {
  const pulls = [
    pull({
      night: '2026-11-18',
      encounterId: 1,
      encounterName: 'Alpha',
      createdAt: 100,
    }),
    pull({
      night: '2026-11-25',
      encounterId: 2,
      encounterName: 'Beta',
      createdAt: 300,
      id: 'beta-new',
    }),
    pull({
      night: '2026-11-25',
      encounterId: 2,
      encounterName: 'Beta',
      createdAt: 200,
      bossPercent: 10,
    }),
    pull({
      night: '2026-11-25',
      encounterId: 1,
      difficultyId: 15,
      encounterName: 'Alpha',
      createdAt: 250,
    }),
    pull({
      encounterId: 3,
      encounterName: 'Gamma',
      duration: 3,
      createdAt: 400,
    }),
  ];
  it('lists the most recently pulled first, skipping reset-only bosses', () => {
    const rows = bossRows(pulls, false);
    expect(rows.map((r) => `${r.encounterName}:${r.difficultyId}`)).toEqual([
      'Beta:16',
      'Alpha:15',
      'Alpha:16',
    ]);
  });
  it('points at the newest pull and its night', () => {
    const beta = bossRows(pulls, false)[0];
    expect(beta).toMatchObject({
      latestPullId: 'beta-new',
      latestNight: '2026-11-25',
      pulls: 2,
      bestPercent: 10,
    });
  });
  it('keeps resets with Show resets, and obeys the limit', () => {
    expect(bossRows(pulls, true)[0].encounterName).toBe('Gamma');
    expect(bossRows(pulls, true, 2)).toHaveLength(2);
  });
});

describe('small helpers', () => {
  it('finds the newest night and tonight', () => {
    const nights = [{ night: '2026-11-18' }, { night: '2026-11-25' }];
    expect(latestNight(nights)).toBe('2026-11-25');
    expect(latestNight([])).toBeUndefined();
    expect(isRaidNightToday(nights, '2026-11-25')).toBe(true);
    expect(isRaidNightToday(nights, '2026-11-26')).toBe(false);
  });
  it('words the header', () => {
    const d = new Date(2026, 10, 30, 12);
    expect(dateLine(d, false)).toBe('Monday, November 30');
    expect(dateLine(d, true)).toBe('Monday, November 30 · raid night');
    expect(homeTitle('Puzzlebox')).toBe('Your week, Puzzlebox');
    expect(homeTitle('  ')).toBe('Your week');
    expect(homeTitle(undefined)).toBe('Your week');
  });
  it('maps difficulties for Top logs', () => {
    expect(topLogsDifficulty(16)).toBe(16);
    expect(topLogsDifficulty(233)).toBe(16);
    expect(topLogsDifficulty(15)).toBe(15);
    expect(topLogsDifficulty(14)).toBeUndefined();
  });
});

describe('attention chips', () => {
  const ok: AttentionInput = {
    recorder: { tone: 'good', pulse: false, text: 'Ready to record' },
    server: { tone: 'quiet', lead: 'Guild server 1.9.178', trail: 'connected' },
    signIn: { state: 'connected' },
    savedName: 'Puzzlebox',
    signInLabel: 'Connected',
    addon: null,
    crashReports: [],
    serverCheck: { state: 'current', server: '1.9.178' },
    watcher: null,
    pull: null,
    failedUploads: 0,
    updateState: 'upToDate',
    updateReady: false,
    appVersion: '1.9.178',
  };
  const ids = (i: AttentionInput) => attentionChips(i).map((c) => c.id);

  it('says All set plus the good chips when nothing is wrong', () => {
    const chips = attentionChips(ok);
    expect(chips.map((c) => c.text)).toEqual([
      'All set',
      'App up to date · 1.9.178',
      'Guild server 1.9.178',
    ]);
  });
  it('flags a recorder that is not ready and links where the fix is', () => {
    const chips = attentionChips({
      ...ok,
      recorder: { tone: 'bad', pulse: false, text: 'Not ready: bad folder' },
      recorderAction: { kind: 'settings', tab: 'game' },
    });
    expect(chips[0]).toMatchObject({
      id: 'recorder',
      tone: 'bad',
      action: { kind: 'settings', tab: 'game' },
    });
  });
  it('picks the Settings tab from the recorder problem', () => {
    const inv = RecStatus.InvalidConfig;
    expect(recorderFix(inv, 'Retail log path is not a folder')).toEqual({
      kind: 'settings',
      tab: 'game',
    });
    expect(recorderFix(inv, 'Storage path is invalid')).toEqual({
      kind: 'settings',
      tab: 'application',
    });
    expect(recorderFix(inv, 'Buffer path same as storage')).toEqual({
      kind: 'settings',
      tab: 'application',
    });
    expect(recorderFix(inv, '')).toEqual({
      kind: 'settings',
      tab: 'application',
    });
    expect(recorderFix(RecStatus.FatalError, 'OBS crashed')).toEqual({
      kind: 'details',
    });
  });
  it('does not flag waiting for WoW', () => {
    expect(
      ids({
        ...ok,
        recorder: { tone: 'quiet', pulse: false, text: 'Waiting for WoW' },
      }),
    ).toContain('allset');
  });
  it('flags a server that needs an update and links to Updates', () => {
    const chips = attentionChips({
      ...ok,
      server: {
        tone: 'warn',
        lead: 'Guild server 1.9.150',
        trail: 'needs an update',
      },
      serverCheck: { state: 'behind', server: '1.9.150', needed: '1.9.178' },
    });
    expect(chips[0]).toMatchObject({
      id: 'serverbehind',
      text: 'Guild server 1.9.150 needs an update',
      action: { kind: 'updates' },
    });
    expect(chips.map((c) => c.id)).not.toContain('serverok');
  });
  it('flags a signed-out or broken server sign-in', () => {
    const chips = attentionChips({
      ...ok,
      signIn: { state: 'offline', attempt: 1, nextRetryAt: 0 },
      server: { tone: 'bad', lead: 'Guild server: Offline', trail: '' },
    });
    expect(chips[0]).toMatchObject({
      id: 'signin',
      tone: 'bad',
      text: 'Guild server: Offline',
      action: { kind: 'settings', tab: 'pro' },
    });
  });
  it('sends a ready app update to Updates and drops "up to date"', () => {
    const chips = attentionChips({ ...ok, updateReady: true });
    expect(chips.find((c) => c.id === 'update')?.action).toEqual({
      kind: 'updates',
    });
    expect(chips.map((c) => c.id)).not.toContain('app');
  });
  it('counts failed uploads beside the watcher, in the ranked order', () => {
    const chips = attentionChips({
      ...ok,
      watcher: {
        tone: 'warn',
        text: "Can't see the combat log folder, retrying…",
        title: 'x',
      },
      failedUploads: 2,
    });
    expect(chips.slice(0, 2).map((c) => [c.id, c.tone])).toEqual([
      ['watcher', 'warn'],
      ['uploads', 'bad'],
    ]);
    expect(chips[0].action).toEqual({ kind: 'settings', tab: 'game' });
    expect(chips[1]).toMatchObject({
      text: '2 uploads failed',
      action: { kind: 'details' },
    });
    expect(attentionChips({ ...ok, failedUploads: 1 })[0].text).toBe(
      '1 upload failed',
    );
  });
  it('counts an unsent last pull beside failed uploads', () => {
    const pullLine = {
      tone: 'warn' as const,
      text: 'Last pull: queued',
      title: '',
    };
    expect(ids({ ...ok, pull: pullLine })).toContain('pull');
    expect(ids({ ...ok, pull: pullLine, failedUploads: 1 })).toEqual(
      expect.arrayContaining(['uploads', 'pull']),
    );
    expect(ids({ ...ok, pull: { ...pullLine, tone: 'quiet' } })).toContain(
      'allset',
    );
  });
  it('claims "up to date" only when the updater says so', () => {
    const texts = (updateState: AttentionInput['updateState']) =>
      attentionChips({ ...ok, updateState }).map((c) => c.text);
    expect(texts('upToDate')).toContain('App up to date · 1.9.178');
    expect(texts('downloading')).toContain('Downloading update');
    ['idle', 'checking', 'error'].forEach((st) => {
      const t = texts(st as AttentionInput['updateState']);
      expect(t.some((x) => /up to date|Downloading/.test(x))).toBe(false);
    });
  });
  it('claims nothing before the first sign-in answer', () => {
    const chips = attentionChips({ ...ok, signIn: null });
    expect(chips.map((c) => c.id)).toEqual(['app']);
  });
  it('leaves the version out when it is not known', () => {
    expect(
      attentionChips({ ...ok, appVersion: undefined }).map((c) => c.text),
    ).toContain('App up to date');
  });
});

describe('problem list', () => {
  const none: AttentionInput = {
    recorder: { tone: 'quiet', pulse: false, text: 'Waiting for WoW' },
    watcher: null,
    signIn: { state: 'connected' },
    savedName: 'Puzzlebox',
    server: { tone: 'quiet', lead: 'Guild server', trail: '' },
    signInLabel: 'Connected',
    failedUploads: 0,
    pull: null,
    addon: null,
    crashReports: [],
    serverCheck: { state: 'behind', server: '1.0.0', needed: '1.0.1' },
    updateState: 'ready',
    updateReady: true,
  };
  const ids = (patch: Partial<AttentionInput>) =>
    problemList({ ...none, ...patch }).map((p) => p.id);

  it('leaves out an older server and a waiting app update', () => {
    expect(ids({})).toEqual([]);
  });

  it('ranks everything in the spec order, whatever its colour', () => {
    expect(
      ids({
        crashReports: [{ date: new Date(0), reason: 'OBS stopped' }],
        addon: {
          tone: 'warn',
          text: 'Repair addon',
          title: '',
          fix: 'updates',
        },
        pull: { tone: 'warn', text: 'Last pull: queued', title: '' },
        failedUploads: 1,
        signIn: { state: 'signedOut' },
        watcher: { tone: 'warn', text: 'No folder', title: '' },
        recorder: { tone: 'bad', pulse: false, text: 'Not ready' },
      }),
    ).toEqual([
      'recorder',
      'watcher',
      'signin',
      'uploads',
      'pull',
      'addon',
      'crash',
    ]);
  });

  it('reads off with no saved name as not signed in', () => {
    const off = { signIn: { state: 'off' as const } };
    expect(ids({ ...off, savedName: '' })).toEqual(['signin']);
    expect(ids({ ...off, savedName: '  ' })).toEqual(['signin']);
    // Switched off on purpose: the name is still saved.
    expect(ids({ ...off, savedName: 'Puzzlebox' })).toEqual([]);
  });

  it('flags expired and refused sign-ins, and nothing before an answer', () => {
    expect(ids({ signIn: { state: 'expired', reason: '' } })).toEqual([
      'signin',
    ]);
    expect(ids({ signIn: { state: 'refused', reason: 'no' } })).toEqual([
      'signin',
    ]);
    expect(ids({ signIn: null })).toEqual([]);
  });

  it('sends each problem to where it is fixed', () => {
    const [addon] = problemList({
      ...none,
      addon: { tone: 'warn', text: 'x', title: '', fix: 'wowFolder' },
    });
    expect(addon.action).toEqual({
      kind: 'settings',
      tab: 'game',
      section: 'addon',
    });
    const crash = problemList({
      ...none,
      crashReports: [
        { date: new Date(0), reason: 'a' },
        { date: new Date(1), reason: 'b' },
      ],
    })[0];
    expect(crash).toMatchObject({
      text: '2 crash reports',
      title: 'b',
      action: { kind: 'details' },
    });
  });
});

describe('recordings this week', () => {
  const now = Date.UTC(2026, 10, 30, 12);
  const v = (name: string, category: VideoCategory, ageMs: number) => ({
    videoName: name,
    category,
    mtime: now - ageMs,
  });
  it('counts the last 7 days per category and each recording once', () => {
    const c = weekCounts(
      [
        v('a', VideoCategory.Raids, 1000),
        v('a', VideoCategory.Raids, 1000),
        v('b', VideoCategory.Raids, WEEK_MS - 1000),
        v('c', VideoCategory.Raids, WEEK_MS + 1000),
        v('d', VideoCategory.Clips, 5),
      ],
      now,
    );
    expect(c[VideoCategory.Raids]).toBe(2);
    expect(c[VideoCategory.Clips]).toBe(1);
    expect(c[VideoCategory.MythicPlus]).toBe(0);
  });
});
