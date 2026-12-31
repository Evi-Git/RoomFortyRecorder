import fs from 'fs';
import os from 'os';
import path from 'path';
import axios from 'axios';
import {
  readInstalledManifest,
  sha256Hex,
} from '../../main/addon/addonInstaller';
import type {
  AddonBundle,
  AddonManifest,
  AddonSyncStatus,
  PersonalEditsView,
} from '../../main/addon/types';

// ---- Mocks for Electron / main-process singletons --------------------------

const mockConfig: Record<string, unknown> = {
  addonAutoSync: true,
  wowRetailPath: '',
  retailLogPath: '',
};

let mockUser = 'Aldra';
let mockSignInState: 'connected' | 'signedOut' | 'connecting' | 'offline' =
  'connected';
const signInListeners: Array<(s: { state: string }) => void> = [];
const liveEventListeners: Array<
  (ev: { event: string; data: unknown }) => void
> = [];
const liveStatusListeners: Array<
  (status: { state: string; connectionId: string | null }) => void
> = [];
const sentStatuses: AddonSyncStatus[] = [];
let mockBundledRoot = '';
/** The app's own sound pack; empty (no pack) unless a test writes one. */
let mockSoundsRoot = '';

const mockAddonBundleRequest = jest.fn();
const mockPullDeskRequest = jest.fn();
const mockAddonPersonalRequest = jest.fn();

jest.mock('electron', () => ({
  shell: { openPath: jest.fn(async () => '') },
}));

jest.mock('../../config/ConfigService', () => ({
  __esModule: true,
  default: {
    getInstance: () => ({
      get: (k: string) => mockConfig[k],
      set: (k: string, v: unknown) => {
        mockConfig[k] = v;
      },
    }),
  },
}));

jest.mock('../../storage/CloudClient', () => ({
  __esModule: true,
  default: {
    getInstance: () => ({
      signInSnapshot: () => ({ state: mockSignInState }),
      get currentUser() {
        return mockUser;
      },
      onSignInChange: (fn: (s: { state: string }) => void) => {
        signInListeners.push(fn);
      },
      addonBundleRequest: (...args: unknown[]) =>
        mockAddonBundleRequest(...args),
      pullDeskRequest: (...args: unknown[]) => mockPullDeskRequest(...args),
      addonPersonalRequest: (...args: unknown[]) =>
        mockAddonPersonalRequest(...args),
    }),
  },
}));

jest.mock('../../main/LiveEvents', () => ({
  __esModule: true,
  default: {
    getInstance: () => ({
      onEvent: (fn: (ev: { event: string; data: unknown }) => void) => {
        liveEventListeners.push(fn);
        return () => {
          const i = liveEventListeners.indexOf(fn);
          if (i >= 0) liveEventListeners.splice(i, 1);
        };
      },
      onStatus: (
        fn: (status: { state: string; connectionId: string | null }) => void,
      ) => {
        liveStatusListeners.push(fn);
        return () => {
          const i = liveStatusListeners.indexOf(fn);
          if (i >= 0) liveStatusListeners.splice(i, 1);
        };
      },
    }),
  },
}));

let mockWowRunning = false;
const mockWowStopped: Array<() => void> = [];
jest.mock('../../utils/Poller', () => ({
  __esModule: true,
  default: {
    getInstance: () => ({
      isWowRunning: () => mockWowRunning,
      on: (_event: string, fn: () => void) => {
        mockWowStopped.push(fn);
      },
      off: (_event: string, fn: () => void) => {
        const i = mockWowStopped.indexOf(fn);
        if (i >= 0) mockWowStopped.splice(i, 1);
      },
    }),
  },
}));

jest.mock('../../main/main', () => ({
  send: (channel: string, payload: AddonSyncStatus) => {
    if (channel === 'addonSyncState') sentStatuses.push({ ...payload });
  },
}));

jest.mock('../../main/util', () => ({
  getAssetPath: (name: string) =>
    name === 'addon-sounds' ? mockSoundsRoot : mockBundledRoot,
}));

import WowAddonSync from '../../main/WowAddonSync';
import { installAppVersionHeader } from '../../main/appVersionHeader';
import {
  ADDON_DOWNLOAD_PREFIX,
  ADDON_RELEASES_URL,
  type HttpGet,
} from '../../main/addon/addonUpdater';

/** An `addon-v<version>` GitHub release as the Addon Release workflow makes it. */
const fakeAddonGitHub = (version: string, files: Record<string, string>) => {
  const manifest: AddonManifest = {
    version,
    interfaceVersion: '120107',
    files: Object.fromEntries(
      Object.entries(files).map(([rel, text]) => [rel, sha256Hex(text)]),
    ),
  };
  const bundle = Buffer.from(
    JSON.stringify({
      format: 1,
      manifest,
      files: Object.fromEntries(
        Object.entries(files).map(([rel, text]) => [
          rel,
          Buffer.from(text).toString('base64'),
        ]),
      ),
    }),
  );
  const name = `roomforty-addon-${version}.json`;
  const get: HttpGet = async (url) => {
    if (url === ADDON_RELEASES_URL) {
      return {
        status: 200,
        data: [
          {
            tag_name: `addon-v${version}`,
            draft: false,
            assets: [
              { name, browser_download_url: `${ADDON_DOWNLOAD_PREFIX}${name}` },
              {
                name: `${name}.sha256`,
                browser_download_url: `${ADDON_DOWNLOAD_PREFIX}${name}.sha256`,
              },
            ],
          },
        ],
      };
    }
    if (url === `${ADDON_DOWNLOAD_PREFIX}${name}`)
      return { status: 200, data: bundle };
    if (url === `${ADDON_DOWNLOAD_PREFIX}${name}.sha256`) {
      return {
        status: 200,
        data: Buffer.from(`${sha256Hex(bundle)}  ${name}`),
      };
    }
    return { status: 404, data: null };
  };
  return { get };
};

const makeBundle = (overrides: Partial<AddonBundle> = {}): AddonBundle => ({
  schemaVersion: 1,
  bundleHash: 'hash0001',
  generatedAt: 1765670000000,
  week: '2026-12-15',
  plans: [
    { planId: '3001-16-2026-12-15', encounterId: 3001, difficultyId: 16 },
  ],
  bossTimelines: {},
  roster: { players: {}, chars: {}, byCharacterKey: {} },
  loot: { scope: 'self', season: null, items: {}, chars: {} },
  timerOverrides: {},
  ...overrides,
});

const writeBundledAddon = async (
  root: string,
  version = '1.0.0',
  interfaceVersion = '120107',
) => {
  await fs.promises.mkdir(path.join(root, 'RoomForty'), { recursive: true });
  const lua = `-- RoomForty Core ${version}\n`;
  await fs.promises.writeFile(path.join(root, 'RoomForty', 'Core.lua'), lua);
  const manifest: AddonManifest = {
    version,
    interfaceVersion,
    files: { 'RoomForty/Core.lua': sha256Hex(lua) },
  };
  await fs.promises.writeFile(
    path.join(root, 'manifest.json'),
    JSON.stringify(manifest),
  );
};

describe('WowAddonSync orchestration (C1-C4, C8, C10, Nits)', () => {
  let tmpRoot: string;
  let retailDir: string;
  let addonsDir: string;

  beforeEach(async () => {
    mockWowRunning = false;
    tmpRoot = await fs.promises.mkdtemp(
      path.join(os.tmpdir(), 'rf-sync-orch-'),
    );
    mockBundledRoot = path.join(tmpRoot, 'bundled');
    mockSoundsRoot = path.join(tmpRoot, 'sounds');
    retailDir = path.join(tmpRoot, 'WoW', '_retail_');
    addonsDir = path.join(retailDir, 'Interface', 'AddOns');
    await fs.promises.mkdir(path.join(retailDir, 'Logs'), { recursive: true });
    await fs.promises.mkdir(
      path.join(retailDir, 'WTF', 'Account', '12345#1', 'SavedVariables'),
      { recursive: true },
    );

    mockConfig.addonAutoSync = true;
    mockConfig.wowRetailPath = '';
    mockConfig.retailLogPath = path.join(retailDir, 'Logs');
    mockSignInState = 'connected';
    signInListeners.length = 0;
    liveEventListeners.length = 0;
    liveStatusListeners.length = 0;
    sentStatuses.length = 0;
    mockAddonBundleRequest.mockReset();
    mockPullDeskRequest.mockReset();
    mockAddonPersonalRequest.mockReset();
    WowAddonSync.resetForTests();
  });

  afterEach(async () => {
    WowAddonSync.resetForTests();
    // A sync may still be writing its last file (ENOTEMPTY): try again.
    await fs.promises.rm(tmpRoot, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 50,
    });
  });

  /** Wait for `check`, not for a fixed time: a busy machine is slow. */
  const when = async (check: () => boolean) => {
    for (const end = Date.now() + 15_000; !check() && Date.now() < end; ) {
      await new Promise((r) => setTimeout(r, 5));
    }
    expect(check()).toBe(true);
  };

  test('says whether the addon folders have been looked at yet', async () => {
    const sync = WowAddonSync.getInstance();
    expect(sync.getStatus().inspected).toBe(false);
    const res = await sync.refreshEnvironment();
    expect(res.inspected).toBe(true);
  });

  /** What a request to the guild server says about the addon right now. */
  const addonHeader = () => {
    const api = 'https://guild.example.com/api';
    const http = axios.create({
      adapter: async (config) => ({
        data: config.headers.get('X-Addon-Version') ?? null,
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
      }),
    });
    installAppVersionHeader(http, api, () => '1.9.200');
    return async () => (await http.get(`${api}/x`)).data;
  };

  /** A sound pack in the app: one clip, plus its .toc. */
  const writeSoundPack = async (clip = 'ogg-1') => {
    const files: Record<string, string> = {
      'RoomForty_Sounds/RoomForty_Sounds.toc':
        '## Interface: 120107\n## Title: Toolkit - Sounds\n',
      'RoomForty_Sounds/Voice/A.ogg': clip,
    };
    for (const [rel, text] of Object.entries(files)) {
      const file = path.join(mockSoundsRoot, rel);
      await fs.promises.mkdir(path.dirname(file), { recursive: true });
      await fs.promises.writeFile(file, text);
    }
    await fs.promises.writeFile(
      path.join(mockSoundsRoot, 'manifest.json'),
      JSON.stringify({
        version: '1.0.0',
        files: Object.fromEntries(
          Object.entries(files).map(([rel, t]) => [rel, sha256Hex(t)]),
        ),
      }),
    );
  };

  test('tells X-Addon-Version what is installed, and nothing before looking', async () => {
    const sent = addonHeader();

    await writeBundledAddon(mockBundledRoot);
    mockSignInState = 'signedOut';
    const sync = WowAddonSync.getInstance();
    expect(await sent()).toBeNull();

    await sync.refreshEnvironment();
    expect(await sent()).toBe('none');

    await sync.installAddons();
    expect(await sent()).toBe('1.0.0');

    await writeBundledAddon(mockBundledRoot, '1.0.1');
    await sync.installAddons();
    expect(await sent()).toBe('1.0.1');

    // Installed, but the manifest can't be read: unknown, never "none".
    const manifest = path.join(addonsDir, 'RoomForty', '.rf-manifest.json');
    await fs.promises.writeFile(manifest, '{ half');
    await sync.refreshEnvironment();
    expect(await sent()).toBeNull();
    // Nor does the app's own manifest open: only the sounds have a row.
    await writeSoundPack();
    const own = path.join(mockBundledRoot, 'manifest.json');
    const good = await fs.promises.readFile(own);
    await fs.promises.writeFile(own, '{ half');
    await sync.refreshEnvironment();
    expect(sync.getStatus().addons.map((a) => a.id)).toEqual([
      'RoomForty_Sounds',
    ]);
    expect(await sent()).toBeNull();
    await fs.promises.writeFile(own, good);

    await sync.uninstallAddons();
    expect(await sent()).toBe('none');

    mockConfig.retailLogPath = '';
    await sync.refreshEnvironment();
    expect(sync.getStatus().wowRetailPath).toBeNull();
    // A PC without WoW must not replace what the gaming PC reported.
    expect(await sent()).toBeNull();
  });

  test('a sync that updates the addon says so in its own request, also when that fails', async () => {
    const sent = addonHeader();
    const during: unknown[] = [];
    mockAddonBundleRequest.mockImplementation(async () => {
      during.push(await sent());
      throw new Error('server down');
    });
    const sync = WowAddonSync.getInstance();
    for (const version of ['1.0.0', '1.0.1']) {
      await writeBundledAddon(mockBundledRoot, version);
      const res = await sync.syncNow(false);
      expect(res.state).toBe('error');
      expect(during.pop()).toBe(version);
      expect(await sent()).toBe(version);
    }
  });

  test('says nothing about the addon when its folders could not be checked', async () => {
    const sent = addonHeader();
    // Files are there, but neither manifest can be read.
    await fs.promises.mkdir(path.join(addonsDir, 'RoomForty'), {
      recursive: true,
    });
    await fs.promises.writeFile(
      path.join(addonsDir, 'RoomForty', '.rf-manifest.json'),
      '{ half',
    );
    const sync = WowAddonSync.getInstance();
    await sync.refreshEnvironment();
    expect(sync.getStatus().inspected).toBe(true);
    expect(await sent()).toBeNull();
  });

  test('stays in standby without writing RoomForty_Data when no bundled manifest exists (C4)', async () => {
    const sync = WowAddonSync.getInstance();
    const res = await sync.syncNow(false);

    expect(res.state).toBe('standby');
    expect(res.installedVersion).toBeNull();
    expect(res.bundledVersion).toBeNull();
    expect(mockAddonBundleRequest).not.toHaveBeenCalled();
    expect(fs.existsSync(path.join(addonsDir, 'RoomForty_Data'))).toBe(false);
  });

  test('recovers from 304 when Data.lua is deleted on disk and updates TOC on interfaceVersion bump (C1, C3)', async () => {
    await writeBundledAddon(mockBundledRoot, '1.0.0', '120107');
    const bundle = makeBundle({ bundleHash: 'aaaa1111' });
    mockAddonBundleRequest.mockResolvedValueOnce({
      status: 200,
      data: bundle,
      etag: '"aaaa1111"',
    });

    const sync = WowAddonSync.getInstance();
    const first = await sync.syncNow(false);
    expect(first.state).toBe('synced');
    expect(first.syncedPlanIds).toEqual(['3001-16-2026-12-15']);
    const dataFile = path.join(addonsDir, 'RoomForty_Data', 'Data.lua');
    const tocFile = path.join(
      addonsDir,
      'RoomForty_Data',
      'RoomForty_Data.toc',
    );
    expect(fs.existsSync(dataFile)).toBe(true);
    expect(await fs.promises.readFile(tocFile, 'utf8')).toContain(
      '## Interface: 120107',
    );

    // Bump bundled interfaceVersion; next sync gets 304 and still updates RoomForty_Data.toc (C3).
    await writeBundledAddon(mockBundledRoot, '1.0.1', '120200');
    mockAddonBundleRequest.mockResolvedValueOnce({
      status: 304,
      data: null,
      etag: '"aaaa1111"',
    });
    const on304 = await sync.syncNow(false);
    expect(on304.state).toBe('synced');
    expect(mockAddonBundleRequest).toHaveBeenLastCalledWith('"aaaa1111"');
    expect(await fs.promises.readFile(tocFile, 'utf8')).toContain(
      '## Interface: 120200',
    );

    // User deletes Data.lua; next sync clears ETag (or refetches on 304) and restores Data.lua (C1).
    await fs.promises.unlink(dataFile);
    mockAddonBundleRequest.mockResolvedValueOnce({
      status: 200,
      data: bundle,
      etag: '"aaaa1111"',
    });
    const restored = await sync.syncNow(false);
    expect(restored.state).toBe('synced');
    expect(mockAddonBundleRequest).toHaveBeenLastCalledWith(null);
    expect(fs.existsSync(dataFile)).toBe(true);
  });

  test('resets lastEtag when retailLogPath changes to another WoW install (C1)', async () => {
    await writeBundledAddon(mockBundledRoot, '1.0.0', '120107');
    const bundle = makeBundle({ bundleHash: 'bbbb2222' });
    mockAddonBundleRequest.mockResolvedValueOnce({
      status: 200,
      data: bundle,
      etag: '"bbbb2222"',
    });

    const sync = WowAddonSync.getInstance();
    await sync.syncNow(false);

    // Switch retailLogPath to a second WoW installation.
    const retailDir2 = path.join(tmpRoot, 'WoW2', '_retail_');
    await fs.promises.mkdir(path.join(retailDir2, 'Logs'), { recursive: true });
    mockConfig.retailLogPath = path.join(retailDir2, 'Logs');

    mockAddonBundleRequest.mockResolvedValueOnce({
      status: 200,
      data: bundle,
      etag: '"bbbb2222"',
    });
    const second = await sync.syncNow(false);
    expect(second.state).toBe('synced');
    expect(mockAddonBundleRequest).toHaveBeenLastCalledWith(null);
    expect(
      fs.existsSync(
        path.join(
          retailDir2,
          'Interface',
          'AddOns',
          'RoomForty_Data',
          'Data.lua',
        ),
      ),
    ).toBe(true);
  });

  test('handles 404 -> serverUnsupported and recovers on force sync (C10)', async () => {
    await writeBundledAddon(mockBundledRoot);
    mockAddonBundleRequest.mockResolvedValueOnce({
      status: 404,
      data: null,
      etag: null,
    });

    const sync = WowAddonSync.getInstance();
    const unsupported = await sync.syncNow(false);
    expect(unsupported.state).toBe('serverUnsupported');
    // Q1: the addon is told why there are no plans, without looking synced.
    const dataLua = path.join(addonsDir, 'RoomForty_Data', 'Data.lua');
    expect(fs.readFileSync(dataLua, 'utf8')).toContain('serverUnsupported');
    expect(unsupported.bundleHash).toBeNull();
    expect(
      unsupported.addons.find((a) => a.id === 'RoomForty_Data')?.state,
    ).toBe('notInstalled');

    mockAddonBundleRequest.mockResolvedValueOnce({
      status: 200,
      data: makeBundle({ bundleHash: 'cccc3333' }),
      etag: '"cccc3333"',
    });
    const recovered = await sync.syncNow(true);
    expect(recovered.state).toBe('synced');
    expect(recovered.bundleHash).toBe('cccc3333');
    expect(fs.readFileSync(dataLua, 'utf8')).not.toContain('serverUnsupported');
  });

  test('a refresh after the sign-in came back leaves "waiting" behind', async () => {
    await writeBundledAddon(mockBundledRoot);
    mockAddonBundleRequest.mockResolvedValueOnce({
      status: 200,
      data: makeBundle(),
      etag: '"w1"',
    });
    const sync = WowAddonSync.getInstance();
    await sync.syncNow(false);
    mockSignInState = 'offline';
    expect((await sync.refreshEnvironment()).state).toBe('waiting');
    mockSignInState = 'connected';
    expect(await sync.refreshEnvironment()).toMatchObject({
      state: 'synced',
      planCount: 1,
      syncedPlanIds: ['3001-16-2026-12-15'],
    });
  });

  test.each([
    ['the same account', 'Aldra', 1],
    ['another account', 'Borin', 0],
  ])(
    'signing out and in as %s: %s has %i plans until the sync',
    async (_as, user, count) => {
      await writeBundledAddon(mockBundledRoot);
      const answer = { status: 200, data: makeBundle(), etag: '"w2"' };
      mockAddonBundleRequest.mockResolvedValue(answer);
      const sync = WowAddonSync.getInstance();
      const signIn = (state: typeof mockSignInState) => {
        mockSignInState = state;
        signInListeners.forEach((fn) => fn({ state }));
      };
      await sync.start();
      await sync.syncNow(false);
      signIn('signedOut');
      expect(sync.getStatus().planCount).toBe(0);
      // The sync after signing in is held up.
      let finish: () => void = () => {};
      mockAddonBundleRequest.mockReturnValue(
        new Promise((resolve) => {
          finish = () => resolve(answer);
        }),
      );
      const asked = mockAddonBundleRequest.mock.calls.length;
      mockUser = user;
      signIn('connected');
      await until(() => mockAddonBundleRequest.mock.calls.length > asked);
      expect(sync.getStatus().planCount).toBe(count);
      finish();
      await sync.syncNow(false);
      mockUser = 'Aldra';
    },
  );

  test.each(['connecting', 'offline'] as const)(
    'says "waiting", not "signed out", while the sign-in is %s',
    async (state) => {
      await writeBundledAddon(mockBundledRoot);
      mockSignInState = state;
      const sync = WowAddonSync.getInstance();
      expect(sync.getStatus().state).toBe('waiting');
      expect((await sync.refreshEnvironment()).state).toBe('waiting');
      expect((await sync.syncNow(false)).state).toBe('waiting');
      mockSignInState = 'signedOut';
      expect((await sync.refreshEnvironment()).state).toBe('signedOut');
      mockSignInState = 'connected';
      mockAddonBundleRequest.mockResolvedValueOnce({
        status: 200,
        data: makeBundle(),
        etag: '"w1"',
      });
      expect((await sync.syncNow(false)).state).toBe('synced');
    },
  );

  test('removeProbe deletes only the leftover RoomForty_Probe folder (Q18)', async () => {
    for (const name of ['RoomForty_Probe', 'RoomForty']) {
      await fs.promises.mkdir(path.join(addonsDir, name), { recursive: true });
    }
    const sync = WowAddonSync.getInstance();
    const before = await sync.handle({ action: 'status' });
    expect(JSON.stringify(before)).toContain('RoomForty_Probe');
    const res = await sync.handle({ action: 'removeProbe' });
    expect(res.ok).toBe(true);
    expect(JSON.stringify(res)).not.toContain('RoomForty_Probe');
    expect(fs.readdirSync(addonsDir)).toEqual(['RoomForty']);
  });

  test('N9: removeProbe waits for a running sync and leaves the sync state alone', async () => {
    await writeBundledAddon(mockBundledRoot);
    await fs.promises.mkdir(path.join(addonsDir, 'RoomForty_Probe'), {
      recursive: true,
    });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    mockAddonBundleRequest.mockImplementationOnce(async () => {
      await gate;
      return { status: 404, data: null, etag: null };
    });
    const sync = WowAddonSync.getInstance();
    mockSignInState = 'signedOut';
    await sync.installAddons();
    mockSignInState = 'connected';
    mockConfig.addonAutoSync = false;
    // Manual sync with auto-sync off, answered while the probe is being removed.
    const syncing = sync.syncNow(true);
    const removing = sync.removeProbe();
    await new Promise((r) => setTimeout(r, 20));
    expect(fs.existsSync(path.join(addonsDir, 'RoomForty_Probe'))).toBe(true);
    release();
    await syncing;
    const after = await removing;
    expect(fs.existsSync(path.join(addonsDir, 'RoomForty_Probe'))).toBe(false);
    expect(after.state).toBe('serverUnsupported');
    expect(JSON.stringify(sync.getStatus())).not.toContain('RoomForty_Probe');
  });

  test('a reconnect after a 404 asks the (restarted) server again and replaces the stub', async () => {
    await writeBundledAddon(mockBundledRoot);
    mockAddonBundleRequest.mockResolvedValueOnce({
      status: 404,
      data: null,
      etag: null,
    });
    const sync = WowAddonSync.getInstance();
    sync.start();
    liveStatusListeners.forEach((fn) =>
      fn({ state: 'open', connectionId: 'conn-1' }),
    );
    await when(() => sync.getStatus().state === 'serverUnsupported');

    mockAddonBundleRequest.mockResolvedValueOnce({
      status: 200,
      data: makeBundle({ bundleHash: 'dddd4444' }),
      etag: '"dddd4444"',
    });
    liveStatusListeners.forEach((fn) =>
      fn({ state: 'open', connectionId: 'conn-2' }),
    );
    await when(() => sync.getStatus().bundleHash === 'dddd4444');
    await when(() => sync.getStatus().state === 'synced');
    expect(sync.getStatus().bundleHash).toBe('dddd4444');
  }, 40000);

  test('coalesces concurrent syncNow(false) + syncNow(true) and runs queued forced sync (C10)', async () => {
    await writeBundledAddon(mockBundledRoot);
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    mockAddonBundleRequest
      .mockImplementationOnce(async () => {
        await firstGate;
        return {
          status: 200,
          data: makeBundle({ bundleHash: 'first111' }),
          etag: '"first111"',
        };
      })
      .mockResolvedValueOnce({
        status: 200,
        data: makeBundle({ bundleHash: 'second22' }),
        etag: '"second22"',
      });

    const sync = WowAddonSync.getInstance();
    const p1 = sync.syncNow(false);
    const p2 = sync.syncNow(true);
    expect(p2).toBe(p1);
    releaseFirst();
    await p1;

    // The queued forced sync runs from finally().
    await until(() => sync.getStatus().bundleHash === 'second22');
    expect(mockAddonBundleRequest).toHaveBeenCalledTimes(2);
    expect(mockAddonBundleRequest).toHaveBeenNthCalledWith(2, null);
    expect(sync.getStatus().bundleHash).toBe('second22');
  });

  test('gates SavedVariables award import on loot.scope === guild and backs off on 403 (C8, C10)', async () => {
    await writeBundledAddon(mockBundledRoot);
    const svFile = path.join(
      retailDir,
      'WTF',
      'Account',
      '12345#1',
      'SavedVariables',
      'RoomForty.lua',
    );
    await fs.promises.writeFile(
      svFile,
      `RoomFortyDB = { lootAwards = { [1] = { rfAwardId = "rfaward-0001", itemId = 900001, player = "Aldra-Zuljin", response = "BiS", at = 1765670400 } } }\n`,
    );

    // 1) Raider bundle (loot.scope === 'self'): never POSTs to /ledger/import.
    mockAddonBundleRequest.mockResolvedValueOnce({
      status: 200,
      data: makeBundle({
        bundleHash: 'raider01',
        loot: { scope: 'self', season: null, items: {}, chars: {} },
      }),
      etag: '"raider01"',
    });
    const sync = WowAddonSync.getInstance();
    await sync.syncNow(false);
    await sync.scanSavedVariablesAwards();
    expect(mockPullDeskRequest).not.toHaveBeenCalled();

    // 2) Officer bundle (loot.scope === 'guild'): POSTs awards, and backs off on 403.
    mockAddonBundleRequest.mockResolvedValueOnce({
      status: 200,
      data: makeBundle({
        bundleHash: 'officer1',
        loot: { scope: 'guild', season: null, items: {}, chars: {} },
      }),
      etag: '"officer1"',
    });
    const err403 = Object.assign(new Error('Forbidden'), {
      isAxiosError: true,
      response: { status: 403, data: { error: 'Forbidden' } },
    });
    jest
      .spyOn(axios, 'isAxiosError')
      .mockImplementation((e) =>
        Boolean((e as { isAxiosError?: boolean })?.isAxiosError),
      );
    mockPullDeskRequest.mockRejectedValueOnce(err403);

    await sync.syncNow(true);
    await sync.scanSavedVariablesAwards();
    expect(mockPullDeskRequest).toHaveBeenCalledTimes(1);

    // After 403, subsequent scan does not retry until next guild bundle confirms lootEdit.
    await sync.scanSavedVariablesAwards();
    expect(mockPullDeskRequest).toHaveBeenCalledTimes(1);

    // Next guild bundle succeeds -> awards import cleanly.
    mockAddonBundleRequest.mockResolvedValueOnce({
      status: 200,
      data: makeBundle({
        bundleHash: 'officer2',
        loot: { scope: 'guild', season: null, items: {}, chars: {} },
      }),
      etag: '"officer2"',
    });
    mockPullDeskRequest.mockResolvedValueOnce({ imported: 1 });
    await sync.syncNow(true);
    await sync.scanSavedVariablesAwards();
    expect(mockPullDeskRequest).toHaveBeenCalledTimes(2);
    expect(sync.getStatus().importedAwardsCount).toBe(1);

    jest.restoreAllMocks();
  });

  describe('undone loot awards', () => {
    const award = (id: string) =>
      `["${id}"] = { rfAwardId = "${id}", itemId = 900001, player = "Aldra-Zuljin", at = 1765670400 },`;
    const tombstone = (id: string) =>
      `["${id}"] = { rfAwardId = "${id}", undone = true, at = 1765670400 },`;

    const writeAwards = (entries: string[]) =>
      fs.promises.writeFile(
        path.join(
          retailDir,
          'WTF',
          'Account',
          '12345#1',
          'SavedVariables',
          'RoomForty.lua',
        ),
        `RoomFortyDB = { lootAwards = { ${entries.join(' ')} } }\n`,
      );

    const officerSync = async () => {
      mockAddonBundleRequest.mockResolvedValueOnce({
        status: 200,
        data: makeBundle({
          loot: { scope: 'guild', season: null, items: {}, chars: {} },
        }),
        etag: '"officer1"',
      });
      const sync = WowAddonSync.getInstance();
      await sync.syncNow(true);
      return sync;
    };

    const sent = () => mockPullDeskRequest.mock.calls.map((call) => call[2]);

    test('are sent once, also for an award already sent and with no new awards', async () => {
      await writeBundledAddon(mockBundledRoot);
      await writeAwards([award('rfaward-0001')]);
      const sync = await officerSync();
      mockPullDeskRequest.mockResolvedValue({ imported: 1 });
      await sync.scanSavedVariablesAwards();
      expect(sent()[0]).not.toHaveProperty('undone');

      await writeAwards([tombstone('rfaward-0001')]);
      mockPullDeskRequest.mockResolvedValue({ undone: ['rfaward-0001'] });
      await sync.scanSavedVariablesAwards();
      await sync.scanSavedVariablesAwards();
      expect(sent()).toHaveLength(2);
      expect(sent()[1]).toEqual({
        source: 'toolkit',
        awards: [],
        undone: ['rfaward-0001'],
      });
      expect(sync.getStatus().importedAwardsCount).toBe(1);
    });

    test('stay unsent with an older server and go again once per bundle sync', async () => {
      await writeBundledAddon(mockBundledRoot);
      await writeAwards([award('rfaward-0002'), tombstone('rfaward-0001')]);
      const sync = await officerSync();
      // An older server imports the awards and ignores `undone`.
      mockPullDeskRequest.mockResolvedValue({ imported: 1 });
      await sync.scanSavedVariablesAwards();
      await sync.scanSavedVariablesAwards();
      expect(sent()).toHaveLength(1);
      expect(sent()[0]).toMatchObject({ undone: ['rfaward-0001'] });

      // Next sync: a call without awards, which the older server refuses.
      jest
        .spyOn(axios, 'isAxiosError')
        .mockImplementation((e) =>
          Boolean((e as { isAxiosError?: boolean })?.isAxiosError),
        );
      mockPullDeskRequest.mockRejectedValue(
        Object.assign(new Error('There are no loot awards to import'), {
          isAxiosError: true,
          response: { status: 400 },
        }),
      );
      await officerSync();
      await sync.scanSavedVariablesAwards();
      await sync.scanSavedVariablesAwards();
      expect(sent()).toHaveLength(2);

      // The server is updated.
      mockPullDeskRequest.mockResolvedValue({ undone: ['rfaward-0001'] });
      await officerSync();
      await sync.scanSavedVariablesAwards();
      await officerSync();
      await sync.scanSavedVariablesAwards();
      expect(sent()).toHaveLength(3);
      expect(sent()[2]).toEqual({
        source: 'toolkit',
        awards: [],
        undone: ['rfaward-0001'],
      });
      jest.restoreAllMocks();
    });

    test('one scan at a time: a second one does not send the same awards', async () => {
      await writeBundledAddon(mockBundledRoot);
      await writeAwards([award('rfaward-0001')]);
      const sync = await officerSync();
      let release: () => void = () => {};
      mockPullDeskRequest.mockImplementation(async () => {
        await new Promise<void>((r) => {
          release = r;
        });
        return { imported: 1 };
      });
      const first = sync.scanSavedVariablesAwards();
      const second = sync.scanSavedVariablesAwards();
      await when(() => mockPullDeskRequest.mock.calls.length > 0);
      expect(sent()).toHaveLength(1);
      release();
      await Promise.all([first, second]);
      expect(sent()).toHaveLength(1);
      expect(sync.getStatus().importedAwardsCount).toBe(1);
    });

    test('another account sends them again; awards the ledger had are not counted', async () => {
      await writeBundledAddon(mockBundledRoot);
      await writeAwards([award('rfaward-0001'), tombstone('rfaward-0002')]);
      const sync = await officerSync();
      // start() and each sign-in begin a sync of their own, and `syncNow` only
      // hands back the one already running: wait until none is left.
      const settled = () => {
        const s = sync as unknown as { inFlight: Promise<unknown> | null };
        return when(() => !s.inFlight);
      };
      sync.start(); // registers the sign-in listener
      mockPullDeskRequest.mockResolvedValue({
        imported: 1,
        undone: ['rfaward-0002'],
      });
      await sync.scanSavedVariablesAwards();
      // A scan the watcher started may be the one sending.
      await when(() => sent().length === 1);
      await settled();

      const bundle = {
        status: 200,
        data: makeBundle({
          loot: { scope: 'guild', season: null, items: {}, chars: {} },
        }),
        etag: '"officer2"',
      };
      mockAddonBundleRequest.mockResolvedValue(bundle);
      mockPullDeskRequest.mockResolvedValue({
        imported: 0,
        undone: ['rfaward-0002'],
      });
      (['signedOut', 'connected'] as const).forEach((state) => {
        mockSignInState = state;
        signInListeners.forEach((fn) => fn({ state }));
      });
      await sync.syncNow(false);
      await settled();
      await sync.scanSavedVariablesAwards();
      await when(() => sent().length >= 2);
      expect(sent()).toHaveLength(2);
      expect(sent()[1]).toMatchObject({
        awards: [{ rfAwardId: 'rfaward-0001' }],
        undone: ['rfaward-0002'],
      });
      expect(sync.getStatus().importedAwardsCount).toBe(1);
      // The syncs the sign-in started finish before the folder goes.
      await settled();
      expect(sync.getStatus().state).toBe('synced');
    });

    test('timer lengths an older server refused are offered again after the next bundle sync', async () => {
      await writeBundledAddon(mockBundledRoot);
      await writeAwards([]);
      const sync = await officerSync();
      await fs.promises.writeFile(
        path.join(
          retailDir,
          'WTF',
          'Account',
          '12345#1',
          'SavedVariables',
          'RoomForty.lua',
        ),
        'RoomFortyDB = { timerLog = { v = 1, pulls = { { id = "3010-15-1767657600", encounterId = 3010, difficultyId = 15, startedAt = 1767657600, seconds = 90, timers = { { 0, 20, 20, 1 } } } } } }\n',
      );
      const { sendTimerLogs } = sync as unknown as {
        sendTimerLogs: () => Promise<void>;
      };
      const lengths = () =>
        mockPullDeskRequest.mock.calls.filter((call) => call[1] === '/lengths');
      const { AxiosError } = jest.requireActual('axios');
      const missing = new AxiosError('no');
      missing.response = { status: 404 } as never;
      mockPullDeskRequest.mockRejectedValue(missing);
      await sendTimerLogs.call(sync);
      await sendTimerLogs.call(sync);
      expect(lengths()).toHaveLength(1);

      mockPullDeskRequest.mockResolvedValue({ saved: 1 });
      mockAddonBundleRequest.mockResolvedValueOnce({
        status: 200,
        data: makeBundle({}),
        etag: '"officer3"',
      });
      await sync.syncNow(false);
      await sendTimerLogs.call(sync);
      expect(lengths()).toHaveLength(2);
    });

    test('an answer that comes after a sign-out is not remembered', async () => {
      await writeBundledAddon(mockBundledRoot);
      await writeAwards([award('rfaward-0001')]);
      const sync = await officerSync();
      sync.start();
      let release: () => void = () => {};
      mockPullDeskRequest.mockImplementationOnce(async () => {
        await new Promise<void>((r) => {
          release = r;
        });
        return { imported: 1 };
      });
      const scanning = sync.scanSavedVariablesAwards();
      await when(() => mockPullDeskRequest.mock.calls.length > 0);
      mockSignInState = 'signedOut';
      signInListeners.forEach((fn) => fn({ state: 'signedOut' }));
      release();
      await scanning;
      expect(sync.getStatus().importedAwardsCount).toBe(0);
    });

    test('go at most 500 to a call, in the same calls as the awards', async () => {
      await writeBundledAddon(mockBundledRoot);
      const ids = Array.from(
        { length: 501 },
        (_, i) => `rfgone-${String(i).padStart(4, '0')}`,
      );
      await writeAwards([award('rfaward-0001'), ...ids.map(tombstone)]);
      const sync = await officerSync();
      mockPullDeskRequest.mockImplementation(async (...args: unknown[]) => ({
        undone: (args[2] as { undone?: string[] }).undone,
      }));
      await sync.scanSavedVariablesAwards();
      expect(
        sent().map((body) => {
          const b = body as { awards: unknown[]; undone: string[] };
          return [b.awards.length, b.undone.length];
        }),
      ).toEqual([
        [1, 500],
        [0, 1],
      ]);
    });
  });

  test('triggers catch-up sync on LiveEvents reconnect and 30-min safety poll (C2)', async () => {
    jest.useFakeTimers();
    try {
      const sync = WowAddonSync.getInstance();
      const syncSpy = jest
        .spyOn(sync, 'syncNow')
        .mockResolvedValue(sync.getStatus());
      const envSpy = jest
        .spyOn(sync, 'refreshEnvironment')
        .mockResolvedValue(sync.getStatus());

      sync.start();
      const initialCalls = syncSpy.mock.calls.length;

      // Initial open does not trigger an extra reconnect sync.
      liveStatusListeners.forEach((fn) =>
        fn({ state: 'open', connectionId: 'conn-1' }),
      );
      jest.advanceTimersByTime(3_000);
      expect(syncSpy.mock.calls.length).toBe(initialCalls);

      // Drop and reconnect with a new connectionId -> triggers catch-up sync.
      liveStatusListeners.forEach((fn) =>
        fn({ state: 'closed', connectionId: null }),
      );
      liveStatusListeners.forEach((fn) =>
        fn({ state: 'open', connectionId: 'conn-2' }),
      );
      jest.advanceTimersByTime(3_000);
      expect(syncSpy.mock.calls.length).toBe(initialCalls + 1);

      // Slow safety-net poll triggers after 30 minutes.
      jest.advanceTimersByTime(30 * 60 * 1000);
      expect(syncSpy.mock.calls.length).toBe(initialCalls + 2);

      syncSpy.mockRestore();
      envSpy.mockRestore();
    } finally {
      jest.useRealTimers();
    }
  });

  test('does not re-arm fs.watch handles when retailDir is unchanged (Nit 3)', async () => {
    const watchSpy = jest.spyOn(fs, 'watch');
    try {
      const sync = WowAddonSync.getInstance();
      await sync.refreshEnvironment();
      const firstCount = watchSpy.mock.calls.length;
      expect(firstCount).toBe(1);

      await sync.refreshEnvironment();
      await sync.handle({ action: 'status' });
      expect(watchSpy.mock.calls.length).toBe(firstCount);
    } finally {
      watchSpy.mockRestore();
    }
  });

  test('addon-only update: downloads a newer addon release, installs it and says /reload, survives a restart, and yields to a newer app', async () => {
    await writeBundledAddon(mockBundledRoot, '1.0.0', '120107');
    mockSignInState = 'signedOut';
    const cacheDir = path.join(tmpRoot, 'userData', 'addon-updates');
    let sync = WowAddonSync.getInstance();
    sync.setAddonUpdateDepsForTests({
      cacheDir: () => cacheDir,
      appVersion: () => '1.9.194',
      get: fakeAddonGitHub('1.0.1', {
        'RoomForty/Core.lua': '-- RoomForty Core 1.0.1\n',
      }).get,
    });
    await sync.installAddons(false);
    expect((await readInstalledManifest(addonsDir))?.version).toBe('1.0.0');

    const after = await sync.checkAddonUpdate();
    expect(after.addonUpdate).toMatchObject({
      source: 'download',
      downloadedVersion: '1.0.1',
      checking: false,
      error: null,
    });
    expect((await readInstalledManifest(addonsDir))?.version).toBe('1.0.1');
    expect(
      await fs.promises.readFile(
        path.join(addonsDir, 'RoomForty', 'Core.lua'),
        'utf8',
      ),
    ).toBe('-- RoomForty Core 1.0.1\n');
    // Same files, new contents: /reload is enough.
    expect(after.addonNotice).toMatchObject({
      from: '1.0.0',
      to: '1.0.1',
      needsGameRestart: false,
    });

    // After a Toolkit restart the download is used before the first install,
    // so the built-in 1.0.0 is never put back.
    WowAddonSync.resetForTests();
    sync = WowAddonSync.getInstance();
    sync.setAddonUpdateDepsForTests({
      cacheDir: () => cacheDir,
      appVersion: () => '1.9.194',
    });
    sync.start();
    // A status read right at startup already sees the download (#289 N5).
    const early = await sync.refreshEnvironment();
    expect(early.bundledVersion).toBe('1.0.1');
    expect(early.addonUpdate.source).toBe('download');
    const restarted = await sync.installAddons(false);
    expect(restarted.addonUpdate.source).toBe('download');
    expect((await readInstalledManifest(addonsDir))?.version).toBe('1.0.1');
    sync.stop();

    // A Toolkit update that carries a newer addon wins over the download.
    await writeBundledAddon(mockBundledRoot, '1.1.0', '120107');
    WowAddonSync.resetForTests();
    sync = WowAddonSync.getInstance();
    sync.setAddonUpdateDepsForTests({
      cacheDir: () => cacheDir,
      appVersion: () => '1.9.195',
    });
    sync.start();
    const newerApp = await sync.installAddons(false);
    expect(newerApp.addonUpdate.source).toBe('app');
    expect((await readInstalledManifest(addonsDir))?.version).toBe('1.1.0');
    sync.stop();
  });

  test('addon-only update: a raider without the addons installed is left alone until they install', async () => {
    await writeBundledAddon(mockBundledRoot, '1.0.0', '120107');
    mockSignInState = 'signedOut';
    const sync = WowAddonSync.getInstance();
    sync.setAddonUpdateDepsForTests({
      cacheDir: () => path.join(tmpRoot, 'userData', 'addon-updates'),
      appVersion: () => '1.9.194',
      get: fakeAddonGitHub('1.0.1', {
        'RoomForty/Core.lua': '-- RoomForty Core 1.0.1\n',
      }).get,
    });
    const res = await sync.checkAddonUpdate();
    expect(res.addonUpdate.downloadedVersion).toBe('1.0.1');
    expect(res.addonNotice).toBeNull();
    expect(fs.existsSync(path.join(addonsDir, 'RoomForty'))).toBe(false);

    // The download is ready for when they install again.
    const installed = await sync.installAddons(false);
    expect(installed.installedVersion).toBe('1.0.1');
    expect(installed.addonNotice).toMatchObject({
      from: null,
      to: '1.0.1',
      needsGameRestart: true,
    });
  });

  test('addon-only update: Uninstall clicked while a download runs wins; the download does not reinstall or re-enable auto-sync (#289 N2)', async () => {
    await writeBundledAddon(mockBundledRoot, '1.0.0', '120107');
    mockSignInState = 'signedOut';
    const sync = WowAddonSync.getInstance();
    await sync.installAddons(false);
    expect(mockConfig.addonAutoSync).toBe(true);

    // Click Uninstall while the check re-reads the AddOns folder after the
    // download: the narrow window where the old guard saw stale settings.
    let armed = false;
    let uninstall: Promise<AddonSyncStatus> | null = null;
    const github = fakeAddonGitHub('1.0.1', {
      'RoomForty/Core.lua': '-- RoomForty Core 1.0.1\n',
    });
    sync.setAddonUpdateDepsForTests({
      cacheDir: () => path.join(tmpRoot, 'userData', 'addon-updates'),
      appVersion: () => '1.9.194',
      get: async (url, o) => {
        if (url !== ADDON_RELEASES_URL) armed = true;
        return github.get(url, o);
      },
    });
    const original = sync.refreshEnvironment.bind(sync);
    const spy = jest
      .spyOn(sync, 'refreshEnvironment')
      .mockImplementation(() => {
        const p = original();
        if (armed && !uninstall) uninstall = sync.uninstallAddons();
        return p;
      });

    const checked = await sync.checkAddonUpdate();
    expect(uninstall).not.toBeNull();
    const removed = await uninstall!;
    spy.mockRestore();

    expect(removed.autoSync).toBe(false);
    expect(checked.addonUpdate.downloadedVersion).toBe('1.0.1');
    expect(mockConfig.addonAutoSync).toBe(false);
    expect(await readInstalledManifest(addonsDir)).toBeNull();
    expect(fs.existsSync(path.join(addonsDir, 'RoomForty'))).toBe(false);
    expect(sync.getStatus().autoSync).toBe(false);
  });

  test('addon-only update: a failed check is reported and changes nothing', async () => {
    await writeBundledAddon(mockBundledRoot, '1.0.0', '120107');
    const sync = WowAddonSync.getInstance();
    sync.setAddonUpdateDepsForTests({
      cacheDir: () => path.join(tmpRoot, 'userData', 'addon-updates'),
      appVersion: () => '1.9.194',
      get: async () => ({ status: 500, data: null }),
    });
    const res = await sync.handle({ action: 'checkAddonUpdate' });
    expect(res.ok).toBe(true);
    const status = (res as { data: AddonSyncStatus }).data;
    expect(status.addonUpdate.error).toMatch(/500/);
    expect(status.addonUpdate.source).toBe('app');
    expect(status.addonUpdate.lastCheckedAt).not.toBeNull();
  });

  test('installAddons works while signed out and uninstallAddons removes folders and pauses autoSync', async () => {
    await writeBundledAddon(mockBundledRoot);
    mockSignInState = 'signedOut';
    const sync = WowAddonSync.getInstance();

    // Standalone install works without Discord sign-in or server bundle.
    const installRes = await sync.handle({ action: 'installAddons' });
    expect(installRes.ok).toBe(true);
    if (!installRes.ok || !('addons' in installRes.data)) {
      throw new Error('Expected AddonSyncStatus');
    }
    expect(installRes.data.installedVersion).toBe('1.0.0');
    expect(installRes.data.addonUpToDate).toBe(true);
    expect(
      installRes.data.addons.find((a) => a.id === 'RoomForty')?.state,
    ).toBe('installed');
    expect(mockAddonBundleRequest).not.toHaveBeenCalled();

    // Repair rewrites files cleanly even when already up to date.
    const repairRes = await sync.handle({
      action: 'installAddons',
      repair: true,
    });
    expect(repairRes.ok).toBe(true);

    // Uninstall removes managed folders and pauses autoSync so SSE does not reinstall.
    const uninstRes = await sync.handle({ action: 'uninstallAddons' });
    expect(uninstRes.ok).toBe(true);
    if (!uninstRes.ok || !('addons' in uninstRes.data)) {
      throw new Error('Expected AddonSyncStatus');
    }
    expect(uninstRes.data.state).toBe('disabled');
    expect(uninstRes.data.autoSync).toBe(false);
    expect(mockConfig.addonAutoSync).toBe(false);
    expect(uninstRes.data.installedVersion).toBeNull();
    expect(uninstRes.data.addons.find((a) => a.id === 'RoomForty')?.state).toBe(
      'notInstalled',
    );
  });

  test('C1: live SSE event and coalesced syncNow during uninstallAddons cannot reinstall folders or flip state back to synced', async () => {
    await writeBundledAddon(mockBundledRoot);
    let releaseSync!: () => void;
    const syncGate = new Promise<void>((resolve) => {
      releaseSync = resolve;
    });

    mockAddonBundleRequest.mockImplementationOnce(async () => {
      await syncGate;
      return {
        status: 200,
        data: makeBundle({ bundleHash: 'inflight1' }),
        etag: '"inflight1"',
      };
    });

    const sync = WowAddonSync.getInstance();
    sync.start();
    // Initial start() kicks off syncNow(false, true) which blocks on syncGate.
    await when(() => mockAddonBundleRequest.mock.calls.length === 1);

    // Arm an SSE debounce timer right before uninstall AND queue a coalesced resync.
    liveEventListeners.forEach((fn) => fn({ event: 'addonBundle', data: {} }));
    sync.syncNow(false, true).catch(() => {});

    // User clicks Uninstall while sync is in flight and SSE timer is armed.
    const uninstallPromise = sync.uninstallAddons();

    // While uninstall is waiting on inFlight, another SSE event and syncNow arrive.
    liveEventListeners.forEach((fn) => fn({ event: 'addonBundle', data: {} }));
    sync.syncNow(false, true).catch(() => {});

    // Release the in-flight sync so uninstall can finish.
    releaseSync();
    const uninst = await uninstallPromise;

    expect(uninst.state).toBe('disabled');
    expect(uninst.autoSync).toBe(false);
    expect(mockConfig.addonAutoSync).toBe(false);
    expect(fs.existsSync(path.join(addonsDir, 'RoomForty'))).toBe(false);
    expect(fs.existsSync(path.join(addonsDir, 'RoomForty_Data'))).toBe(false);

    // Fire another SSE event and wait past the 2.5 s debounce window; nothing should recreate the folders.
    liveEventListeners.forEach((fn) => fn({ event: 'addonBundle', data: {} }));
    await new Promise((r) => setTimeout(r, 2_700));
    expect(mockAddonBundleRequest).toHaveBeenCalledTimes(1);
    expect(sync.getStatus().state).toBe('disabled');
    expect(fs.existsSync(path.join(addonsDir, 'RoomForty'))).toBe(false);
    expect(fs.existsSync(path.join(addonsDir, 'RoomForty_Data'))).toBe(false);
  });

  test('C4 & C5: syncNow after uninstall does not reinstall addons, while Install re-enables autoSync and syncs RoomForty_Data', async () => {
    await writeBundledAddon(mockBundledRoot);
    mockAddonBundleRequest.mockResolvedValue({
      status: 200,
      data: makeBundle({ bundleHash: 'reinst01' }),
      etag: '"reinst01"',
    });

    const sync = WowAddonSync.getInstance();
    await sync.syncNow(false);
    expect(fs.existsSync(path.join(addonsDir, 'RoomForty'))).toBe(true);
    expect(fs.existsSync(path.join(addonsDir, 'RoomForty_Data'))).toBe(true);

    // Uninstall removes addons and pauses autoSync.
    await sync.uninstallAddons();
    expect(fs.existsSync(path.join(addonsDir, 'RoomForty'))).toBe(false);
    expect(fs.existsSync(path.join(addonsDir, 'RoomForty_Data'))).toBe(false);
    const callsBeforeManualSync = mockAddonBundleRequest.mock.calls.length;

    // C5: Manual syncNow(true) while uninstalled & autoSync off must NOT reinstall addons.
    const afterSync = await sync.syncNow(true);
    expect(afterSync.state).toBe('disabled');
    expect(fs.existsSync(path.join(addonsDir, 'RoomForty'))).toBe(false);
    expect(fs.existsSync(path.join(addonsDir, 'RoomForty_Data'))).toBe(false);
    expect(mockAddonBundleRequest.mock.calls.length).toBe(
      callsBeforeManualSync,
    );

    // C4: Clicking Install from uninstalled state re-enables autoSync and immediately syncs Data.lua.
    const reinstalled = await sync.installAddons(false);
    expect(reinstalled.state).toBe('synced');
    expect(reinstalled.autoSync).toBe(true);
    expect(mockConfig.addonAutoSync).toBe(true);
    expect(reinstalled.bundleHash).toBe('reinst01');
    expect(fs.existsSync(path.join(addonsDir, 'RoomForty'))).toBe(true);
    expect(
      fs.existsSync(path.join(addonsDir, 'RoomForty_Data', 'Data.lua')),
    ).toBe(true);
  });

  describe('personal layer', () => {
    const svPath = () =>
      path.join(
        retailDir,
        'WTF',
        'Account',
        '12345#1',
        'SavedVariables',
        'RoomForty.lua',
      );
    const SV = (owner: string | null) =>
      `RoomFortyDB = {${owner ? ` personalRemindersOwner = "${owner}",` : ''} lootAwards = {}, personalReminders = {
        ["1-16"] = { rev = 200, overrides = { ["cd:a"] = { muted = true } }, custom = {} },
        ["2-16"] = { rev = 50, overrides = {}, custom = {} },
      } }\n`;
    const bundleWith = (personal?: AddonBundle['personal']) =>
      makeBundle({
        bundleHash: `p${Math.random().toString(36).slice(2, 10)}`,
        ...(personal ? { personal } : {}),
      });
    const serverDoc = {
      rev: 100,
      owner: 'aaaaaaaaaaaa',
      buckets: {
        '1-16': { rev: 100, overrides: {}, custom: [] },
        '2-16': { rev: 50, overrides: {}, custom: [] },
      },
    };

    test('uploads only newer buckets and does not re-upload', async () => {
      await writeBundledAddon(mockBundledRoot);
      await fs.promises.writeFile(svPath(), SV('aaaaaaaaaaaa'));
      mockAddonBundleRequest.mockResolvedValueOnce({
        status: 200,
        data: bundleWith(serverDoc),
        etag: '"x1"',
      });
      mockAddonPersonalRequest.mockResolvedValue({
        status: 200,
        data: {
          personal: {
            owner: 'aaaaaaaaaaaa',
            buckets: {
              '1-16': { rev: 200, overrides: {}, custom: [] },
              '2-16': { rev: 50, overrides: {}, custom: [] },
            },
          },
        },
      });
      const sync = WowAddonSync.getInstance();
      await sync.syncNow(false);
      await sync.scanSavedVariablesPersonal();
      expect(mockAddonPersonalRequest).toHaveBeenCalledTimes(1);
      const [method, body] = mockAddonPersonalRequest.mock.calls[0];
      expect(method).toBe('put');
      expect(Object.keys(body.buckets)).toEqual(['1-16']);
      expect(sync.getStatus().personal).toMatchObject({
        uploadedBuckets: 1,
        error: null,
      });
      expect(sync.getStatus().personal?.lastUploadAt).not.toBeNull();
      await sync.scanSavedVariablesPersonal();
      expect(mockAddonPersonalRequest).toHaveBeenCalledTimes(1);
      expect(mockPullDeskRequest).not.toHaveBeenCalled();
      expect(sync.getStatus().state).toBe('synced');
    });

    test('skips a SavedVariables file stamped for another owner', async () => {
      await writeBundledAddon(mockBundledRoot);
      await fs.promises.writeFile(svPath(), SV('bbbbbbbbbbbb'));
      mockAddonBundleRequest.mockResolvedValueOnce({
        status: 200,
        data: bundleWith(serverDoc),
        etag: '"x2"',
      });
      const sync = WowAddonSync.getInstance();
      await sync.syncNow(false);
      await sync.scanSavedVariablesPersonal();
      expect(mockAddonPersonalRequest).not.toHaveBeenCalled();
    });

    test.each([403, 404])(
      'a PUT refused with %i asks for the whole bundle next time',
      async (status) => {
        await writeBundledAddon(mockBundledRoot);
        await fs.promises.writeFile(svPath(), SV(null));
        // Both requests get the bundle whose hash is on disk.
        const data = bundleWith(serverDoc);
        const answer = { status: 200, data, etag: `"${data.bundleHash}"` };
        mockAddonBundleRequest.mockResolvedValue(answer);
        mockAddonPersonalRequest.mockResolvedValue({ status, data: {} });
        const sync = WowAddonSync.getInstance();
        const personal = async () => {
          const res = await sync.handle({ action: 'personalEdits' });
          return res.ok && (res.data as PersonalEditsView).available;
        };
        await sync.syncNow(false);
        expect(await personal()).toBe(true);
        await sync.scanSavedVariablesPersonal();
        expect(await personal()).toBe(false);
        await sync.syncNow(false);
        expect(mockAddonBundleRequest).toHaveBeenLastCalledWith(null);
        expect(await personal()).toBe(true);
      },
    );

    test('records the 413 message without changing the sync state', async () => {
      await writeBundledAddon(mockBundledRoot);
      await fs.promises.writeFile(svPath(), SV(null));
      mockAddonBundleRequest.mockResolvedValueOnce({
        status: 200,
        data: bundleWith(serverDoc),
        etag: '"x3"',
      });
      mockAddonPersonalRequest.mockResolvedValueOnce({
        status: 413,
        data: { error: 'Personal edits exceed 512 KB' },
      });
      const sync = WowAddonSync.getInstance();
      await sync.syncNow(false);
      await sync.scanSavedVariablesPersonal();
      expect(sync.getStatus().personal?.error).toBe(
        'Personal edits exceed 512 KB',
      );
      expect(sync.getStatus().state).toBe('synced');
    });

    test('does nothing when the bundle has no personal section, and stops after 404', async () => {
      await writeBundledAddon(mockBundledRoot);
      await fs.promises.writeFile(svPath(), SV(null));
      mockAddonBundleRequest.mockResolvedValueOnce({
        status: 200,
        data: bundleWith(),
        etag: '"x4"',
      });
      const sync = WowAddonSync.getInstance();
      await sync.syncNow(false);
      await sync.scanSavedVariablesPersonal();
      expect(mockAddonPersonalRequest).not.toHaveBeenCalled();

      mockAddonBundleRequest.mockResolvedValueOnce({
        status: 200,
        data: bundleWith(serverDoc),
        etag: '"x5"',
      });
      mockAddonPersonalRequest.mockResolvedValue({ status: 404, data: {} });
      await sync.syncNow(true);
      await sync.scanSavedVariablesPersonal();
      await sync.scanSavedVariablesPersonal();
      expect(mockAddonPersonalRequest).toHaveBeenCalledTimes(1);
      expect(sync.getStatus().personal?.error).toBeNull();
    });

    test('a PUT answered after sign-out (or an account switch) is dropped', async () => {
      await writeBundledAddon(mockBundledRoot);
      await fs.promises.writeFile(svPath(), SV('aaaaaaaaaaaa'));
      mockAddonBundleRequest.mockResolvedValueOnce({
        status: 200,
        data: bundleWith(serverDoc),
        etag: '"x6"',
      });
      let release: () => void = () => {};
      const gate = new Promise<void>((r) => {
        release = r;
      });
      mockAddonPersonalRequest.mockImplementationOnce(async () => {
        await gate;
        return {
          status: 200,
          data: { personal: { owner: 'aaaaaaaaaaaa', buckets: {} } },
        };
      });
      const sync = WowAddonSync.getInstance();
      await sync.syncNow(false);
      sync.start(); // registers the sign-in listener
      const scanning = sync.scanSavedVariablesPersonal();
      await until(() => mockAddonPersonalRequest.mock.calls.length === 1);
      expect(mockAddonPersonalRequest).toHaveBeenCalledTimes(1);
      mockSignInState = 'signedOut';
      signInListeners.forEach((fn) => fn({ state: 'signedOut' }));
      release();
      await scanning;
      expect(sync.getStatus().personal).toEqual({
        lastUploadAt: null,
        uploadedBuckets: 0,
        error: null,
      });
      // serverPersonal stayed cleared: a later scan sends nothing.
      mockSignInState = 'connected';
      await sync.scanSavedVariablesPersonal();
      expect(mockAddonPersonalRequest).toHaveBeenCalledTimes(1);
      sync.stop();
    });

    test('a SavedVariables change during an upload re-runs the scan afterwards', async () => {
      await writeBundledAddon(mockBundledRoot);
      await fs.promises.writeFile(svPath(), SV('aaaaaaaaaaaa'));
      mockAddonBundleRequest.mockResolvedValueOnce({
        status: 200,
        data: bundleWith(serverDoc),
        etag: '"x7"',
      });
      let release: () => void = () => {};
      const gate = new Promise<void>((r) => {
        release = r;
      });
      mockAddonPersonalRequest
        .mockImplementationOnce(async () => {
          await gate;
          return {
            status: 200,
            data: {
              personal: {
                owner: 'aaaaaaaaaaaa',
                buckets: {
                  '1-16': { rev: 200, overrides: {}, custom: [] },
                  '2-16': { rev: 50, overrides: {}, custom: [] },
                },
              },
            },
          };
        })
        .mockResolvedValueOnce({ status: 200, data: {} });
      const sync = WowAddonSync.getInstance();
      await sync.syncNow(false);
      sync.start(); // the re-run only happens while the sync is started
      const first = sync.scanSavedVariablesPersonal();
      await when(() => mockAddonPersonalRequest.mock.calls.length === 1);
      // A second /reload writes a newer 2-16 while the first PUT is out.
      await fs.promises.writeFile(
        svPath(),
        SV('aaaaaaaaaaaa').replace('rev = 50,', 'rev = 300,'),
      );
      await sync.scanSavedVariablesPersonal();
      expect(mockAddonPersonalRequest).toHaveBeenCalledTimes(1);
      release();
      await first;
      await new Promise((r) => setTimeout(r, 50));
      expect(mockAddonPersonalRequest).toHaveBeenCalledTimes(2);
      expect(
        Object.keys(mockAddonPersonalRequest.mock.calls[1][1].buckets),
      ).toEqual(['2-16']);
      sync.stop();
    });

    describe('personal session guard', () => {
      const putOk = {
        status: 200,
        data: {
          personal: {
            owner: 'aaaaaaaaaaaa',
            buckets: { '1-16': { rev: 200, overrides: {}, custom: [] } },
          },
        },
      };
      const prep = async () => {
        await writeBundledAddon(mockBundledRoot);
        await fs.promises.writeFile(svPath(), SV('aaaaaaaaaaaa'));
        mockAddonBundleRequest.mockResolvedValueOnce({
          status: 200,
          data: bundleWith(serverDoc),
          etag: '"s1"',
        });
        const sync = WowAddonSync.getInstance();
        await sync.syncNow(false);
        return sync;
      };
      const gated = () => {
        let release: () => void = () => {};
        const gate = new Promise<void>((r) => {
          release = r;
        });
        return { gate, release };
      };

      test('a same-user bundle sync landing mid-PUT keeps the PUT result', async () => {
        const sync = await prep();
        const { gate, release } = gated();
        mockAddonPersonalRequest.mockImplementationOnce(async () => {
          await gate;
          return putOk;
        });
        const scanning = sync.scanSavedVariablesPersonal();
        await when(() => mockAddonPersonalRequest.mock.calls.length > 0);
        mockAddonBundleRequest.mockResolvedValueOnce({
          status: 200,
          data: bundleWith(serverDoc),
          etag: '"s2"',
        });
        await sync.syncNow(true);
        release();
        await scanning;
        expect(sync.getStatus().personal.lastUploadAt).not.toBeNull();
        expect(sync.getStatus().personal.uploadedBuckets).toBe(1);
      });

      test('a network error after sign-out does not write personal.error', async () => {
        const sync = await prep();
        sync.start();
        const { gate, release } = gated();
        mockAddonPersonalRequest.mockImplementationOnce(async () => {
          await gate;
          throw new Error('socket hang up');
        });
        const scanning = sync.scanSavedVariablesPersonal();
        await new Promise((r) => setTimeout(r, 20));
        mockSignInState = 'signedOut';
        signInListeners.forEach((fn) => fn({ state: 'signedOut' }));
        release();
        await scanning;
        expect(sync.getStatus().personal.error).toBeNull();
        mockSignInState = 'connected';
        sync.stop();
      });

      test('sign-out resets earlier counts and errors', async () => {
        const sync = await prep();
        sync.start();
        mockAddonPersonalRequest.mockResolvedValueOnce(putOk);
        await sync.scanSavedVariablesPersonal();
        await fs.promises.writeFile(
          svPath(),
          SV('aaaaaaaaaaaa').replace('rev = 50,', 'rev = 300,'),
        );
        mockAddonPersonalRequest.mockResolvedValueOnce({
          status: 413,
          data: { error: 'too big' },
        });
        await sync.scanSavedVariablesPersonal();
        expect(sync.getStatus().personal).toMatchObject({
          uploadedBuckets: 1,
          error: 'too big',
        });
        mockSignInState = 'signedOut';
        signInListeners.forEach((fn) => fn({ state: 'signedOut' }));
        expect(sync.getStatus().personal).toEqual({
          lastUploadAt: null,
          uploadedBuckets: 0,
          error: null,
        });
        mockSignInState = 'connected';
        sync.stop();
      });

      test("an account switch during the disk read never uploads A's edits as B", async () => {
        const sync = await prep();
        sync.start();
        // Unstamped, so only the session check can hold it back.
        await fs.promises.writeFile(svPath(), SV(null));
        const { gate, release } = gated();
        const real = fs.promises.readFile;
        let held = false;
        const read = jest
          .spyOn(fs.promises, 'readFile')
          .mockImplementation((async (file: string, options: 'utf8') => {
            const text = await real(file, options);
            if (!held && file === svPath()) {
              held = true;
              await gate;
            }
            return text;
          }) as unknown as typeof fs.promises.readFile);
        try {
          mockAddonPersonalRequest.mockResolvedValue(putOk);
          const scanning = sync.scanSavedVariablesPersonal();
          await when(() => held);
          mockAddonBundleRequest.mockResolvedValueOnce({
            status: 200,
            data: bundleWith({ ...serverDoc, owner: 'bbbbbbbbbbbb' }),
            etag: '"s2"',
          });
          mockSignInState = 'signedOut';
          signInListeners.forEach((fn) => fn({ state: 'signedOut' }));
          mockSignInState = 'connected';
          signInListeners.forEach((fn) => fn({ state: 'connected' }));
          await sync.syncNow(false);
          release();
          await scanning;
          expect(mockAddonPersonalRequest).not.toHaveBeenCalled();
        } finally {
          read.mockRestore();
          sync.stop();
        }
      });

      test('after stop() a pending re-scan does not PUT', async () => {
        const sync = await prep();
        sync.start();
        const { gate, release } = gated();
        mockAddonPersonalRequest.mockImplementationOnce(async () => {
          await gate;
          return putOk;
        });
        const first = sync.scanSavedVariablesPersonal();
        await when(() => mockAddonPersonalRequest.mock.calls.length === 1);
        await sync.scanSavedVariablesPersonal(); // sets pendingPersonalScan
        sync.stop();
        release();
        await first;
        await new Promise((r) => setTimeout(r, 50));
        expect(mockAddonPersonalRequest).toHaveBeenCalledTimes(1);
      });
    });

    describe('my personal edits', () => {
      // The sync a change forces runs on its own and writes Data.lua; let it
      // finish before the temp folder goes (ENOTEMPTY otherwise).
      const settleSync = async (sync: WowAddonSync) => {
        const s = sync as unknown as { inFlight: Promise<unknown> | null };
        for (let i = 0; i < 10 && s.inFlight; i += 1) {
          await s.inFlight.catch(() => {});
        }
      };
      afterEach(async () => {
        await settleSync(WowAddonSync.getInstance());
      });

      const now = Date.now();
      const doc = {
        rev: now,
        owner: 'aaaaaaaaaaaa',
        buckets: {
          '1-16': {
            rev: 100,
            overrides: { 'cd:a': { muted: true }, 'cd:gone': { hidden: true } },
            custom: [],
          },
          '2-16': {
            rev: 50,
            overrides: {},
            custom: [{ id: 'p1', kind: 'line', source: 'paste', text: 'Hi' }],
          },
        },
      };
      const planned = () =>
        makeBundle({
          bundleHash: `q${Math.random().toString(36).slice(2, 10)}`,
          personal: doc as unknown as AddonBundle['personal'],
          plans: [
            {
              planId: '1-16-2026-12-15',
              encounterId: 1,
              difficultyId: 16,
              week: '2026-12-15',
              planRev: 1,
              rows: { r: { name: 'Fixture-Aldra' } },
              cds: { a: { row: 'r', spellId: 5, t: 10, note: 'Soak' } },
              notes: {},
            },
          ],
        });
      // SV older than the server copy, so the pre-mutation scan uploads nothing.
      const oldSv = `RoomFortyDB = { personalRemindersOwner = "aaaaaaaaaaaa", personalReminders = {
        ["1-16"] = { rev = 10, overrides = {}, custom = {} } } }\n`;
      const setup = async (sv = oldSv) => {
        await writeBundledAddon(mockBundledRoot);
        await fs.promises.writeFile(svPath(), sv);
        mockAddonBundleRequest.mockResolvedValue({
          status: 200,
          data: planned(),
          etag: '"pe1"',
        });
        const sync = WowAddonSync.getInstance();
        return sync;
      };

      test('is unavailable before a sync and available after', async () => {
        const sync = await setup();
        const before = await sync.handle({ action: 'personalEdits' });
        expect(before).toEqual({
          ok: true,
          data: {
            available: false,
            bosses: [],
            pasteCount: 0,
            updatedAt: null,
          },
        });
        await sync.syncNow(false);
        const after = await sync.handle({ action: 'personalEdits' });
        expect(after.ok && after.data).toMatchObject({
          available: true,
          pasteCount: 1,
        });
        const view = (after as { data: PersonalEditsView }).data;
        expect(view.bosses.map((b) => b.key)).toEqual(['1-16', '2-16']);
        const o = view.bosses[0].overrides;
        expect(o.map((x) => [x.reminderId, x.orphan, x.label])).toEqual([
          ['cd:a', false, 'Soak'],
          ['cd:gone', true, null],
        ]);
      });

      test.each([403, 404])(
        'a change the server answers %i to is said, and the copy dropped',
        async (status) => {
          const sync = await setup();
          await sync.syncNow(false);
          mockAddonPersonalRequest.mockResolvedValueOnce({ status, data: {} });
          const res = await sync.handle({
            action: 'personalDismiss',
            key: '1-16',
            reminderId: 'cd:gone',
          });
          expect(res).toEqual({
            ok: false,
            error: "This guild server isn't sending personal edits yet.",
          });
          expect(await sync.handle({ action: 'personalEdits' })).toMatchObject({
            data: { available: false },
          });
        },
      );

      test('dismiss PUTs one higher-rev bucket, updates the view and forces a sync', async () => {
        const sync = await setup();
        await sync.syncNow(false);
        mockAddonPersonalRequest.mockResolvedValueOnce({
          status: 200,
          data: {},
        });
        const bundleCalls = mockAddonBundleRequest.mock.calls.length;
        const res = await sync.handle({
          action: 'personalDismiss',
          key: '1-16',
          reminderId: 'cd:gone',
        });
        expect(mockAddonPersonalRequest).toHaveBeenCalledTimes(1);
        const body = mockAddonPersonalRequest.mock.calls[0][1];
        expect(Object.keys(body.buckets)).toEqual(['1-16']);
        expect(body.buckets['1-16'].rev).toBeGreaterThan(100);
        expect(Object.keys(body.buckets['1-16'].overrides)).toEqual(['cd:a']);
        const view = (res as { data: PersonalEditsView }).data;
        expect(res.ok).toBe(true);
        expect(view.bosses[0].overrides.map((x) => x.reminderId)).toEqual([
          'cd:a',
        ]);
        await until(
          () => mockAddonBundleRequest.mock.calls.length > bundleCalls,
        );
        expect(mockAddonBundleRequest.mock.calls.length).toBeGreaterThan(
          bundleCalls,
        );
      });

      test('a PUT answer merges by rev instead of replacing the server copy (#296 A4)', async () => {
        const sync = await setup();
        await sync.syncNow(false);
        // An answer that lags our copy for 2-16 (another PC's newer edit
        // landed meanwhile) must not roll that bucket back.
        mockAddonPersonalRequest.mockResolvedValueOnce({
          status: 200,
          data: {
            personal: {
              owner: 'aaaaaaaaaaaa',
              buckets: {
                '1-16': {
                  rev: now + 5,
                  overrides: { 'cd:a': { muted: true } },
                  custom: [],
                },
                '2-16': { rev: 10, overrides: {}, custom: [] },
              },
            },
          },
        });
        const res = await sync.handle({
          action: 'personalDismiss',
          key: '1-16',
          reminderId: 'cd:gone',
        });
        const view = (res as { data: PersonalEditsView }).data;
        expect(view.bosses.map((b) => b.key)).toEqual(['1-16', '2-16']);
        expect(view.pasteCount).toBe(1);
        expect(view.bosses[0].overrides.map((x) => x.reminderId)).toEqual([
          'cd:a',
        ]);
      });

      test('a PUT answer without buckets keeps the copy plus what was sent (#296 A4)', async () => {
        const sync = await setup();
        await sync.syncNow(false);
        mockAddonPersonalRequest.mockResolvedValueOnce({
          status: 200,
          data: { personal: { owner: 'aaaaaaaaaaaa' } },
        });
        const res = await sync.handle({
          action: 'personalDismiss',
          key: '1-16',
          reminderId: 'cd:gone',
        });
        const view = (res as { data: PersonalEditsView }).data;
        expect(view.bosses.map((b) => b.key)).toEqual(['1-16', '2-16']);
        expect(view.bosses[0].overrides.map((x) => x.reminderId)).toEqual([
          'cd:a',
        ]);
      });

      test('a reconnect refetches the full bundle, so the personal copy comes back (#296 C10)', async () => {
        const sync = await setup();
        // The ETag matches Data.lua on disk, so main sends If-None-Match.
        const b = planned();
        mockAddonBundleRequest.mockImplementation(
          async (etag: string | null) =>
            etag
              ? { status: 304, data: null, etag }
              : { status: 200, data: b, etag: `"${b.bundleHash}"` },
        );
        await sync.syncNow(false);
        sync.start();
        await new Promise((r) => setTimeout(r, 20));
        await settleSync(sync);
        const before = await sync.handle({ action: 'personalEdits' });
        expect(before.ok && before.data).toMatchObject({ available: true });
        signInListeners.forEach((fn) => fn({ state: 'connecting' }));
        signInListeners.forEach((fn) => fn({ state: 'connected' }));
        await new Promise((r) => setTimeout(r, 20));
        await settleSync(sync);
        const after = await sync.handle({ action: 'personalEdits' });
        expect(after.ok && after.data).toMatchObject({ available: true });
        sync.stop();
      });

      test('flags a bundle without a personal section (#296 C8)', async () => {
        const sync = await setup();
        mockAddonBundleRequest.mockResolvedValue({
          status: 200,
          data: makeBundle({ bundleHash: 'nopers01' }),
          etag: '"np1"',
        });
        await sync.syncNow(false);
        const res = await sync.handle({ action: 'personalEdits' });
        expect(res.ok && res.data).toMatchObject({
          available: false,
          unsupported: true,
        });
      });

      test('clear pastes tombstones the paste-only bucket', async () => {
        const sync = await setup();
        await sync.syncNow(false);
        mockAddonPersonalRequest.mockResolvedValueOnce({
          status: 200,
          data: {},
        });
        const res = await sync.handle({ action: 'personalClearPastes' });
        const body = mockAddonPersonalRequest.mock.calls[0][1];
        expect(body.buckets['2-16']).toMatchObject({
          overrides: {},
          custom: [],
        });
        expect(body.buckets['2-16'].rev).toBeGreaterThan(50);
        const view = (res as { data: PersonalEditsView }).data;
        expect(view.pasteCount).toBe(0);
        expect(view.bosses.map((b) => b.key)).toEqual(['1-16']);
      });

      test('surfaces the 413 message and keeps the old view', async () => {
        const sync = await setup();
        await sync.syncNow(false);
        mockAddonPersonalRequest.mockResolvedValueOnce({
          status: 413,
          data: { error: 'Personal edits exceed 512 KB' },
        });
        const res = await sync.handle({
          action: 'personalClearBoss',
          key: '1-16',
        });
        expect(res).toEqual({
          ok: false,
          error: 'Personal edits exceed 512 KB',
        });
        const view = await sync.handle({ action: 'personalEdits' });
        expect((view as { data: PersonalEditsView }).data.bosses).toHaveLength(
          2,
        );
      });

      test('refuses a change while signed out', async () => {
        const sync = await setup();
        await sync.syncNow(false);
        mockSignInState = 'signedOut';
        const res = await sync.handle({
          action: 'personalClearBoss',
          key: '1-16',
        });
        expect(res).toEqual({
          ok: false,
          error: 'Sign in to the guild server to change your personal edits.',
        });
        expect(mockAddonPersonalRequest).not.toHaveBeenCalled();
        mockSignInState = 'connected';
      });

      test('uploads newer game edits before the dismiss PUT', async () => {
        const sync = await setup(
          `RoomFortyDB = { personalRemindersOwner = "aaaaaaaaaaaa", personalReminders = {
            ["1-16"] = { rev = 150, overrides = { ["cd:a"] = { muted = true } }, custom = {} } } }\n`,
        );
        await sync.syncNow(false);
        mockAddonPersonalRequest.mockResolvedValue({ status: 200, data: {} });
        await sync.handle({ action: 'personalClearBoss', key: '2-16' });
        const calls = mockAddonPersonalRequest.mock.calls;
        expect(calls).toHaveLength(2);
        expect(Object.keys(calls[0][1].buckets)).toEqual(['1-16']);
        expect(calls[0][1].buckets['1-16'].rev).toBe(150);
        expect(Object.keys(calls[1][1].buckets)).toEqual(['2-16']);
      });
    });
  });

  const writeAddonFiles = async (
    version: string,
    files: Record<string, string>,
  ) => {
    await fs.promises.rm(mockBundledRoot, { recursive: true, force: true });
    for (const [rel, text] of Object.entries(files)) {
      const file = path.join(mockBundledRoot, rel);
      await fs.promises.mkdir(path.dirname(file), { recursive: true });
      await fs.promises.writeFile(file, text);
    }
    await fs.promises.writeFile(
      path.join(mockBundledRoot, 'manifest.json'),
      JSON.stringify({
        version,
        interfaceVersion: '120107',
        files: Object.fromEntries(
          Object.entries(files).map(([rel, text]) => [rel, sha256Hex(text)]),
        ),
      }),
    );
  };

  const toc = (version: string, list: string[], extra = '') =>
    `## Interface: 120107\n## Version: ${version}\n${extra}${list.join('\n')}\n`;

  const twoFileAddon = (version: string, n: string, extra = '') => ({
    'RoomForty/A.lua': `a${n}`,
    'RoomForty/RoomForty.toc': toc(version, ['A.lua', 'Z.lua'], extra),
    'RoomForty/Z.lua': `z${n}`,
  });

  const addonFile = (name: string) =>
    fs.readFileSync(path.join(addonsDir, 'RoomForty', name), 'utf8');

  /** Refuse renames onto `name`, as an antivirus or WoW holding it would. */
  const lockFile = (name: string) => {
    const real = fs.promises.rename;
    const lock = { on: true };
    const spy = jest
      .spyOn(fs.promises, 'rename')
      .mockImplementation(async (from, to) => {
        if (lock.on && String(to).endsWith(name)) {
          throw Object.assign(new Error('EPERM: rename'), { code: 'EPERM' });
        }
        return real(from, to);
      });
    return { lock, restore: () => spy.mockRestore() };
  };

  /** Make the 30 s install retry fire after 20 ms. */
  const fastRetry = () => {
    const real = global.setTimeout;
    return jest
      .spyOn(global, 'setTimeout')
      .mockImplementation(((fn: () => void, ms?: number) =>
        real(fn, ms === 30_000 ? 20 : ms)) as typeof setTimeout);
  };

  const until = async (check: () => boolean) => {
    for (let i = 0; i < 300 && !check(); i += 1) {
      await new Promise((r) => setTimeout(r, 20));
    }
  };

  const retries = (spy: jest.SpyInstance) =>
    spy.mock.calls.filter((c) => c[1] === 30_000).length;

  test('a failed install is retried soon, and still asks for a restart', async () => {
    mockAddonBundleRequest.mockResolvedValue({
      status: 200,
      data: makeBundle(),
      etag: '"hash0001"',
    });
    const sync = WowAddonSync.getInstance();
    await writeAddonFiles('0.1.0', twoFileAddon('0.1.0', '1'));
    await sync.syncNow(false);
    // The .toc goes through, the file after it does not.
    await writeAddonFiles(
      '0.2.0',
      twoFileAddon('0.2.0', '2', '## Dependencies: X\n'),
    );
    const { lock, restore } = lockFile('Z.lua');
    const timers = fastRetry();
    try {
      expect((await sync.syncNow(false)).state).toBe('error');
      expect([addonFile('A.lua'), addonFile('Z.lua')]).toEqual(['a2', 'z1']);
      lock.on = false;
      await until(() => sync.getStatus().state === 'synced');
      expect(addonFile('Z.lua')).toBe('z2');
      expect(sync.getStatus().addonNotice).toMatchObject({
        from: '0.1.0',
        to: '0.2.0',
        needsGameRestart: true,
      });
      expect(retries(timers)).toBe(1);
    } finally {
      timers.mockRestore();
      restore();
    }
  }, 20000);

  test('a file that stays locked is retried three times, then left alone', async () => {
    mockSignInState = 'signedOut';
    const sync = WowAddonSync.getInstance();
    await writeAddonFiles('0.1.0', twoFileAddon('0.1.0', '1'));
    await sync.installAddons(false);
    await writeAddonFiles('0.2.0', twoFileAddon('0.2.0', '2'));
    const { restore } = lockFile('Z.lua');
    const timers = fastRetry();
    try {
      await expect(sync.installAddons(false)).rejects.toThrow('EPERM');
      await until(() => retries(timers) === 3);
      await new Promise((r) => setTimeout(r, 2500));
      expect(retries(timers)).toBe(3);
    } finally {
      timers.mockRestore();
      restore();
    }
  }, 20000);

  test('a newer sync cancels the pending install retry', async () => {
    mockSignInState = 'signedOut';
    const sync = WowAddonSync.getInstance();
    await writeAddonFiles('0.1.0', twoFileAddon('0.1.0', '1'));
    await sync.installAddons(false);
    await writeAddonFiles('0.2.0', twoFileAddon('0.2.0', '2'));
    const { lock, restore } = lockFile('Z.lua');
    const cleared = jest.spyOn(global, 'clearTimeout');
    const timers = jest.spyOn(global, 'setTimeout');
    try {
      await expect(sync.installAddons(false)).rejects.toThrow('EPERM');
      const index = timers.mock.calls.findIndex((c) => c[1] === 30_000);
      expect(index).toBeGreaterThanOrEqual(0);
      const handle = timers.mock.results[index].value;
      lock.on = false;
      await sync.syncNow(false);
      expect(cleared).toHaveBeenCalledWith(handle);
    } finally {
      timers.mockRestore();
      cleared.mockRestore();
      restore();
    }
  }, 20000);

  /** Renames that went through onto `name`, once `lockFile` is in place. */
  const writesOf = (name: string) =>
    jest
      .mocked(fs.promises.rename)
      .mock.calls.filter((c) => String(c[1]).endsWith(name)).length;

  test('a half-finished Install by hand is retried, and turns auto-sync on', async () => {
    mockSignInState = 'signedOut';
    mockConfig.addonAutoSync = false;
    const sync = WowAddonSync.getInstance();
    await writeAddonFiles('0.1.0', twoFileAddon('0.1.0', '1'));
    const { lock, restore } = lockFile('Z.lua');
    const timers = fastRetry();
    try {
      await expect(sync.installAddons(false)).rejects.toThrow('EPERM');
      expect(addonFile('A.lua')).toBe('a1');
      lock.on = false;
      await until(() => mockConfig.addonAutoSync === true);
      expect(mockConfig.addonAutoSync).toBe(true);
      expect(addonFile('Z.lua')).toBe('z1');
    } finally {
      timers.mockRestore();
      restore();
    }
  }, 20000);

  test('Install clicked again after it failed halfway turns auto-sync on too', async () => {
    mockSignInState = 'signedOut';
    mockConfig.addonAutoSync = false;
    const sync = WowAddonSync.getInstance();
    await writeAddonFiles('0.1.0', twoFileAddon('0.1.0', '1'));
    const { lock, restore } = lockFile('Z.lua');
    try {
      await expect(sync.installAddons(false)).rejects.toThrow('EPERM');
      expect(addonFile('A.lua')).toBe('a1');
      lock.on = false;
      await sync.installAddons(false);
      expect(addonFile('Z.lua')).toBe('z1');
      expect(mockConfig.addonAutoSync).toBe(true);
      // Done: a later update by hand leaves the switch alone.
      mockConfig.addonAutoSync = false;
      await writeAddonFiles('0.2.0', twoFileAddon('0.2.0', '2'));
      await sync.installAddons(false);
      expect(mockConfig.addonAutoSync).toBe(false);
    } finally {
      restore();
    }
  }, 20000);

  test('Repair after an Install that failed halfway turns auto-sync on too', async () => {
    mockSignInState = 'signedOut';
    mockConfig.addonAutoSync = false;
    const sync = WowAddonSync.getInstance();
    await writeAddonFiles('0.1.0', twoFileAddon('0.1.0', '1'));
    const { lock, restore } = lockFile('Z.lua');
    try {
      await expect(sync.installAddons(false)).rejects.toThrow('EPERM');
      lock.on = false;
      await sync.installAddons(true);
      expect(addonFile('Z.lua')).toBe('z1');
      expect(mockConfig.addonAutoSync).toBe(true);
      // A Repair of what is installed never touches the switch.
      mockConfig.addonAutoSync = false;
      await sync.installAddons(true);
      expect(mockConfig.addonAutoSync).toBe(false);
    } finally {
      restore();
    }
  }, 20000);

  test('auto-sync switched on and off again after a failed Install stays off after the Repair', async () => {
    mockSignInState = 'signedOut';
    mockConfig.addonAutoSync = false;
    const sync = WowAddonSync.getInstance();
    await writeAddonFiles('0.1.0', twoFileAddon('0.1.0', '1'));
    const { lock, restore } = lockFile('Z.lua');
    try {
      await expect(sync.installAddons(false)).rejects.toThrow('EPERM');
      await sync.handle({ action: 'setConfig', autoSync: true });
      await sync.handle({ action: 'setConfig', autoSync: false });
      lock.on = false;
      await sync.installAddons(true);
      expect(addonFile('Z.lua')).toBe('z1');
      expect(mockConfig.addonAutoSync).toBe(false);
    } finally {
      restore();
    }
  }, 20000);

  test('auto-sync turned off while an Install fails stays off when the retry succeeds', async () => {
    mockSignInState = 'signedOut';
    mockConfig.addonAutoSync = true;
    const sync = WowAddonSync.getInstance();
    await writeAddonFiles('0.1.0', twoFileAddon('0.1.0', '1'));
    const { lock, restore } = lockFile('Z.lua');
    const timers = fastRetry();
    try {
      await expect(sync.installAddons(false)).rejects.toThrow('EPERM');
      mockConfig.addonAutoSync = false; // switched off mid-install
      lock.on = false;
      const last = path.join(addonsDir, 'RoomForty', 'Z.lua');
      await until(() => fs.existsSync(last));
      expect(addonFile('Z.lua')).toBe('z1');
      // The switch is decided right after the last file.
      await new Promise((r) => setTimeout(r, 300));
      expect(mockConfig.addonAutoSync).toBe(false);
    } finally {
      timers.mockRestore();
      restore();
    }
  }, 20000);

  test('a failed Repair is retried as a Repair', async () => {
    mockSignInState = 'signedOut';
    mockConfig.addonAutoSync = false;
    const sync = WowAddonSync.getInstance();
    await writeAddonFiles('0.1.0', twoFileAddon('0.1.0', '1'));
    await sync.installAddons(false);
    mockConfig.addonAutoSync = false;
    const { lock, restore } = lockFile('Z.lua');
    const timers = fastRetry();
    try {
      await expect(sync.installAddons(true)).rejects.toThrow('EPERM');
      const before = writesOf('Z.lua');
      lock.on = false;
      // The files are unchanged: only a Repair writes them again.
      await until(() => writesOf('Z.lua') > before);
      expect(writesOf('Z.lua')).toBe(before + 1);
      expect(mockConfig.addonAutoSync).toBe(false);
    } finally {
      timers.mockRestore();
      restore();
    }
  }, 20000);

  test.each([
    ['auto-sync off', false, 200],
    ['a server without bundles', true, 404],
  ])(
    'a failed Sync now is retried with %s',
    async (_name, autoSync, status) => {
      mockAddonBundleRequest.mockResolvedValue({
        status,
        data: status === 200 ? makeBundle() : null,
        etag: null,
      });
      const sync = WowAddonSync.getInstance();
      await writeAddonFiles('0.1.0', twoFileAddon('0.1.0', '1'));
      await sync.syncNow(false);
      mockConfig.addonAutoSync = autoSync;
      await writeAddonFiles('0.2.0', twoFileAddon('0.2.0', '2'));
      const { lock, restore } = lockFile('Z.lua');
      const timers = fastRetry();
      try {
        expect((await sync.syncNow(false)).state).toBe('error');
        lock.on = false;
        const settled = status === 200 ? 'synced' : 'serverUnsupported';
        await until(() => sync.getStatus().state === settled);
        expect(addonFile('Z.lua')).toBe('z2');
      } finally {
        timers.mockRestore();
        restore();
      }
    },
    20000,
  );

  test('an install failing after stop() schedules no retry', async () => {
    mockSignInState = 'signedOut';
    const sync = WowAddonSync.getInstance();
    await writeAddonFiles('0.1.0', twoFileAddon('0.1.0', '1'));
    const { restore } = lockFile('Z.lua');
    const timers = fastRetry();
    try {
      const running = sync.installAddons(false);
      sync.stop();
      await expect(running).rejects.toThrow('EPERM');
      expect(retries(timers)).toBe(0);
    } finally {
      timers.mockRestore();
      restore();
    }
  });

  test.each([
    ['Sync now', (sync: WowAddonSync) => sync.syncNow(false)],
    ['Install', (sync: WowAddonSync) => sync.installAddons(false)],
  ])('%s after stop() does nothing', async (_name, run) => {
    const sync = WowAddonSync.getInstance();
    await writeAddonFiles('0.1.0', twoFileAddon('0.1.0', '1'));
    sync.stop();
    await run(sync);
    expect(fs.existsSync(path.join(addonsDir, 'RoomForty'))).toBe(false);
    expect(mockAddonBundleRequest).not.toHaveBeenCalled();
  });

  test.each([
    ['WoW stayed open', false, true],
    ['WoW was closed in between', true, false],
  ])(
    'a small update after one that needs a restart: %s',
    async (_name, closed, restart) => {
      mockSignInState = 'signedOut';
      mockWowRunning = true;
      const sync = WowAddonSync.getInstance();
      sync.start();
      const addon = (version: string, n: string, files: string[]) =>
        writeAddonFiles(version, {
          ...Object.fromEntries(
            files.map((f) => [`RoomForty/${f}`, f === 'A.lua' ? n : f]),
          ),
          'RoomForty/RoomForty.toc': toc(version, files),
        });
      await addon('0.1.0', '1', ['A.lua']);
      await sync.installAddons(false);
      mockWowStopped.forEach((fn) => fn()); // the first install is loaded
      await addon('0.2.0', '2', ['A.lua', 'B.lua']);
      await sync.installAddons(false);
      expect(sync.getStatus().addonNotice?.needsGameRestart).toBe(true);
      if (closed) mockWowStopped.forEach((fn) => fn());
      await addon('0.2.1', '3', ['A.lua', 'B.lua']);
      await sync.installAddons(false);
      expect(sync.getStatus().addonNotice).toMatchObject({
        from: closed ? '0.2.0' : '0.1.0',
        to: '0.2.1',
        needsGameRestart: restart,
      });
    },
  );

  const gameEdits = `RoomFortyDB = { personalRemindersOwner = "aaaaaaaaaaaa", personalReminders = { ["1-16"] = { rev = 200, overrides = { ["cd:a"] = { muted = true } }, custom = {} } } }\n`;

  const personalBundle = (owner = 'aaaaaaaaaaaa') => ({
    status: 200,
    data: makeBundle({ personal: { rev: 1, owner, buckets: {} } }),
    etag: '"hash0001"',
  });

  const savedVariablesDir = (account: string) =>
    path.join(retailDir, 'WTF', 'Account', account, 'SavedVariables');

  test('a WoW account folder made while the Toolkit runs is read', async () => {
    await writeBundledAddon(mockBundledRoot);
    mockAddonBundleRequest.mockResolvedValue(personalBundle());
    mockAddonPersonalRequest.mockResolvedValue({ status: 200, data: {} });
    const sync = WowAddonSync.getInstance();
    await sync.syncNow(false);
    expect(sync.getStatus().accountsCount).toBe(1);

    const dir = savedVariablesDir('777#1');
    await fs.promises.mkdir(dir, { recursive: true });
    await fs.promises.writeFile(path.join(dir, 'RoomForty.lua'), gameEdits);
    expect((await sync.refreshEnvironment()).accountsCount).toBe(2);
    await until(() => mockAddonPersonalRequest.mock.calls.length > 0);
    expect(mockAddonPersonalRequest).toHaveBeenCalledTimes(1);
  }, 20000);

  test('an account folder deleted and made again is noticed and watched', async () => {
    await writeBundledAddon(mockBundledRoot);
    mockAddonBundleRequest.mockResolvedValue(personalBundle());
    mockAddonPersonalRequest.mockResolvedValue({ status: 200, data: {} });
    const real = global.setInterval;
    const timers = jest
      .spyOn(global, 'setInterval')
      .mockImplementation(((fn: () => void, ms?: number) =>
        real(fn, ms === 15_000 ? 50 : ms)) as typeof setInterval);
    try {
      const sync = WowAddonSync.getInstance();
      sync.start();
      await until(() => sync.getStatus().state === 'synced');
      await fs.promises.rm(path.join(retailDir, 'WTF'), { recursive: true });
      await until(() => sync.getStatus().accountsCount === 0);
      const dir = savedVariablesDir('12345#1');
      await fs.promises.mkdir(dir, { recursive: true });
      await until(() => sync.getStatus().accountsCount === 1);
      // Written after the folder was picked up: only a new watch sees this.
      await new Promise((r) => setTimeout(r, 2000));
      expect(mockAddonPersonalRequest).not.toHaveBeenCalled();
      await fs.promises.writeFile(path.join(dir, 'RoomForty.lua'), gameEdits);
      await until(() => mockAddonPersonalRequest.mock.calls.length > 0);
      expect(mockAddonPersonalRequest).toHaveBeenCalledTimes(1);
    } finally {
      timers.mockRestore();
    }
  }, 30000);

  test('the plan list survives one failed sync followed by a 304', async () => {
    await writeBundledAddon(mockBundledRoot);
    const sync = WowAddonSync.getInstance();
    mockAddonBundleRequest.mockResolvedValueOnce({
      status: 200,
      data: makeBundle(),
      etag: '"hash0001"',
    });
    await sync.syncNow(false);
    mockAddonBundleRequest.mockRejectedValueOnce(new Error('timeout'));
    expect((await sync.syncNow(false)).state).toBe('error');
    mockAddonBundleRequest.mockResolvedValueOnce({ status: 304 });
    const again = await sync.syncNow(false);
    expect(again).toMatchObject({
      state: 'synced',
      planCount: 1,
      syncedPlanIds: ['3001-16-2026-12-15'],
    });
  });

  test('game edits stamped for another account are said, not silently skipped', async () => {
    await writeBundledAddon(mockBundledRoot);
    const file = path.join(savedVariablesDir('12345#1'), 'RoomForty.lua');
    await fs.promises.writeFile(file, gameEdits);
    mockAddonBundleRequest.mockResolvedValue(personalBundle('mainmainmain'));
    mockAddonPersonalRequest.mockResolvedValue({ status: 200, data: {} });
    const sync = WowAddonSync.getInstance();
    await sync.syncNow(false);
    await sync.scanSavedVariablesPersonal();
    expect(mockAddonPersonalRequest).not.toHaveBeenCalled();
    expect(sync.getStatus().personal.error).toBe(
      "This PC's WoW edits belong to another Discord account",
    );

    // The file is this account's again: the line goes.
    await fs.promises.writeFile(
      file,
      gameEdits.replace('aaaaaaaaaaaa', 'mainmainmain'),
    );
    await sync.scanSavedVariablesPersonal();
    expect(sync.getStatus().personal.error).toBeNull();
  });

  const signIn = (state: 'connected' | 'signedOut') => {
    mockSignInState = state;
    signInListeners.forEach((fn) => fn({ state }));
  };

  const heldBundle = () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => {
      release = r;
    });
    mockAddonBundleRequest.mockImplementationOnce(async () => {
      await gate;
      return personalBundle();
    });
    return () => release();
  };

  test('signing out during a sync writes nothing and stays signed out', async () => {
    await writeBundledAddon(mockBundledRoot);
    const release = heldBundle();
    const sync = WowAddonSync.getInstance();
    sync.start();
    await until(() => mockAddonBundleRequest.mock.calls.length === 1);
    signIn('signedOut');
    release();
    await sync.syncNow(false);
    expect(sync.getStatus().state).toBe('signedOut');
    const view = await sync.handle({ action: 'personalEdits' });
    expect((view as { data: PersonalEditsView }).data.available).toBe(false);
    expect(
      fs.existsSync(path.join(addonsDir, 'RoomForty_Data', 'Data.lua')),
    ).toBe(false);
  });

  test("an account switch during a sync never uploads A's game edits as B", async () => {
    await writeBundledAddon(mockBundledRoot);
    await fs.promises.writeFile(
      path.join(savedVariablesDir('12345#1'), 'RoomForty.lua'),
      gameEdits,
    );
    const release = heldBundle(); // A's answer, slow
    let releaseB: () => void = () => {};
    mockAddonBundleRequest.mockImplementationOnce(async () => {
      await new Promise<void>((r) => {
        releaseB = r;
      });
      return personalBundle('bbbbbbbbbbbb');
    });
    mockAddonPersonalRequest.mockResolvedValue({ status: 200, data: {} });
    const sync = WowAddonSync.getInstance();
    sync.start();
    await until(() => mockAddonBundleRequest.mock.calls.length === 1);
    signIn('signedOut');
    signIn('connected');
    release();
    // The dropped sync is followed by B's own.
    await until(() => mockAddonBundleRequest.mock.calls.length === 2);
    await new Promise((r) => setTimeout(r, 2500)); // past the scan delay
    expect(mockAddonPersonalRequest).not.toHaveBeenCalled();
    releaseB();
    await until(() => sync.getStatus().state === 'synced');
    expect(sync.getStatus().state).toBe('synced');
  }, 20000);

  test('setting the log folder after signing in syncs the addon', async () => {
    await writeBundledAddon(mockBundledRoot);
    mockConfig.retailLogPath = '';
    mockAddonBundleRequest.mockResolvedValue(personalBundle());
    const sync = WowAddonSync.getInstance();
    expect((await sync.syncNow(false)).state).toBe('noWowPath');
    mockConfig.retailLogPath = path.join(retailDir, 'Logs');
    await sync.reconfigure();
    expect(sync.getStatus().state).toBe('synced');
    // An unrelated settings change later asks for nothing.
    await sync.reconfigure();
    expect(mockAddonBundleRequest).toHaveBeenCalledTimes(1);
  });

  test('a damaged Data.lua is written again, also on Sync now and Repair', async () => {
    await writeBundledAddon(mockBundledRoot);
    mockAddonBundleRequest.mockImplementation(async (etag: string | null) =>
      etag ? { status: 304 } : personalBundle(),
    );
    const sync = WowAddonSync.getInstance();
    await sync.syncNow(false);
    const dir = path.join(addonsDir, 'RoomForty_Data');
    const file = path.join(dir, 'Data.lua');
    const good = await fs.promises.readFile(file, 'utf8');
    const damage = () => fs.promises.writeFile(file, good.slice(0, 40));
    const read = () => fs.promises.readFile(file, 'utf8');

    await damage();
    await sync.syncNow(false); // an ordinary sync notices
    expect(await read()).toBe(good);

    // Older Toolkits read the whole hash file as the hash.
    expect(
      (
        await fs.promises.readFile(path.join(dir, '.rf-bundle-hash'), 'utf8')
      ).trim(),
    ).toBe('hash0001');

    // No record yet (an older Toolkit wrote it): one rewrite, then quiet.
    await fs.promises.rm(path.join(dir, '.rf-data-record'));
    const rename = jest.spyOn(fs.promises, 'rename');
    const writes = () =>
      rename.mock.calls.filter((c) => String(c[1]).endsWith('Data.lua')).length;
    try {
      await sync.syncNow(false);
      await sync.syncNow(false);
      expect(writes()).toBe(1);
      await sync.syncNow(true);
      expect(writes()).toBe(2);
      await sync.installAddons(true);
      expect(writes()).toBe(3);
    } finally {
      rename.mockRestore();
    }
  });

  test('a sync still running at stop() leaves no folder watcher behind', async () => {
    const sync = WowAddonSync.getInstance();
    await sync.refreshEnvironment();
    sync.stop();
    const watch = jest.spyOn(fs, 'watch');
    try {
      await sync.refreshEnvironment();
      expect(watch).not.toHaveBeenCalled();
    } finally {
      watch.mockRestore();
    }
  });

  const soundRow = (status: AddonSyncStatus) =>
    status.addons.find((a) => a.id === 'RoomForty_Sounds');

  const installedClip = () =>
    path.join(addonsDir, 'RoomForty_Sounds', 'Voice', 'A.ogg');

  test('new sounds beside the same addon version: a restart notice', async () => {
    mockSignInState = 'signedOut';
    await writeBundledAddon(mockBundledRoot);
    const sync = WowAddonSync.getInstance();
    await sync.installAddons(false);

    // The Toolkit update that brings the sounds.
    await writeSoundPack();
    const waiting = await sync.refreshEnvironment();
    expect(soundRow(waiting)?.state).toBe('updateAvailable');
    expect(waiting.addonUpToDate).toBe(false);

    const after = await sync.installAddons(false);
    expect(after.addonNotice).toMatchObject({
      from: '1.0.0',
      to: '1.0.0',
      needsGameRestart: true,
    });
    expect(soundRow(after)?.state).toBe('installed');
    expect(after.addonUpToDate).toBe(true);

    // A Repair that finds nothing wrong has no news.
    const repaired = await sync.installAddons(true);
    expect(repaired.addonNotice?.at).toBe(after.addonNotice?.at);

    // One that does: only a Repair looks inside a clip of the right size.
    await fs.promises.writeFile(installedClip(), 'ogg-x');
    await sync.installAddons(false);
    expect(fs.readFileSync(installedClip(), 'utf8')).toBe('ogg-x');
    await sync.installAddons(true);
    expect(fs.readFileSync(installedClip(), 'utf8')).toBe('ogg-1');
  });

  test('sounds installed by a sync that then fails are not still waiting', async () => {
    await writeBundledAddon(mockBundledRoot);
    const sync = WowAddonSync.getInstance();
    await sync.installAddons(false);
    await writeSoundPack();
    mockAddonBundleRequest.mockRejectedValue(new Error('server down'));
    const res = await sync.syncNow(false);
    expect(res.state).toBe('error');
    expect(res.addonNotice?.needsGameRestart).toBe(true);
    expect(soundRow(res)?.state).toBe('installed');
  });

  test('a sound pack that fails keeps the addon installed, and is retried', async () => {
    mockSignInState = 'signedOut';
    await writeBundledAddon(mockBundledRoot);
    await writeSoundPack();
    const clip = path.join(mockSoundsRoot, 'RoomForty_Sounds/Voice/A.ogg');
    await fs.promises.writeFile(clip, 'damaged');
    const sync = WowAddonSync.getInstance();
    const real = global.setTimeout;
    let retried = 0;
    const timers = jest.spyOn(global, 'setTimeout').mockImplementation(((
      fn: () => void,
      ms?: number,
    ) =>
      ms === 30_000
        ? real(() => {
            retried += 1;
            fn();
          }, 20)
        : real(fn, ms)) as typeof setTimeout);
    const tries = () => timers.mock.calls.filter((c) => c[1] === 30_000).length;
    try {
      const first = await sync.installAddons(false);
      expect(first.installedVersion).toBe('1.0.0');
      expect(first.addonNotice).toMatchObject({ from: null, to: '1.0.0' });
      expect(soundRow(first)?.state).toBe('updateAvailable');

      // Three retries, then left alone: the addon's success resets nothing.
      // The third one has run and finished, so a fourth would be there by now.
      const busy = sync as unknown as { addonOpInFlight: unknown };
      await when(() => retried === 3 && !busy.addonOpInFlight);
      expect(tries()).toBe(3);

      await fs.promises.writeFile(clip, 'ogg-1');
      const fixed = await sync.installAddons(false);
      expect(soundRow(fixed)?.state).toBe('installed');
      expect(fs.readFileSync(installedClip(), 'utf8')).toBe('ogg-1');
    } finally {
      timers.mockRestore();
    }
  });

  test('the sounds come from the app, whichever addon is installed', async () => {
    mockSignInState = 'signedOut';
    await writeBundledAddon(mockBundledRoot);
    await writeSoundPack();
    const sync = WowAddonSync.getInstance();
    sync.setAddonUpdateDepsForTests({
      cacheDir: () => path.join(tmpRoot, 'userData', 'addon-updates'),
      appVersion: () => '1.9.194',
      get: fakeAddonGitHub('1.0.1', {
        'RoomForty/Core.lua': '-- RoomForty Core 1.0.1\n',
      }).get,
    });
    await sync.checkAddonUpdate();
    const res = await sync.installAddons(false);
    expect(res.addonUpdate.source).toBe('download');
    expect(res.installedVersion).toBe('1.0.1');
    expect(fs.existsSync(installedClip())).toBe(true);
    expect(soundRow(res)?.state).toBe('installed');

    await sync.uninstallAddons();
    expect(fs.existsSync(path.join(addonsDir, 'RoomForty_Sounds'))).toBe(false);
  });

  test('a leftover sounds folder alone still counts as no addon', async () => {
    mockSignInState = 'signedOut';
    await writeBundledAddon(mockBundledRoot);
    await writeSoundPack();
    const sync = WowAddonSync.getInstance();
    await sync.installAddons(false);
    await fs.promises.rm(path.join(addonsDir, 'RoomForty'), {
      recursive: true,
    });

    const res = await sync.refreshEnvironment();
    expect(soundRow(res)?.state).toBe('notInstalled');
    expect(
      res.addons
        .filter((a) => a.kind === 'bundled')
        .every((a) => a.state === 'notInstalled'),
    ).toBe(true);
  });

  test('an automatic sync leaves a newer addon alone; Install writes the older one', async () => {
    mockAddonBundleRequest.mockResolvedValue({
      status: 200,
      data: makeBundle(),
      etag: '"hash0001"',
    });
    const sync = WowAddonSync.getInstance();
    await writeAddonFiles('0.2.13', twoFileAddon('0.2.13', '1'));
    await sync.syncNow(false);
    // A test build copied in by hand: only the .toc says it is newer.
    const byHand = path.join(addonsDir, 'RoomForty');
    await fs.promises.writeFile(path.join(byHand, 'A.lua'), 'test build');
    await fs.promises.writeFile(
      path.join(byHand, 'RoomForty.toc'),
      '## Interface: 120200, 120107\n## Version: 0.3.0\nA.lua\nZ.lua\n',
    );

    for (const run of [
      () => sync.syncNow(false, true),
      () => sync.syncNow(true),
      () => sync.installAddons(false, { automatic: true }),
    ]) {
      const res = await run();
      expect(res).toMatchObject({
        state: 'synced',
        installedVersion: '0.3.0',
        bundledVersion: '0.2.13',
        addonUpToDate: true,
        addonNotice: expect.objectContaining({ to: '0.2.13' }),
      });
      expect(addonFile('A.lua')).toBe('test build');
    }
    const rows = sync.getStatus().addons;
    expect(rows.filter((a) => a.kind === 'bundled')).toEqual([
      expect.objectContaining({
        state: 'installed',
        installedVersion: '0.3.0',
        driftedFiles: 0,
      }),
    ]);
    const dataToc = await fs.promises.readFile(
      path.join(addonsDir, 'RoomForty_Data', 'RoomForty_Data.toc'),
      'utf8',
    );
    expect(dataToc).toContain('## Interface: 120200, 120107\n');
    expect(dataToc).toContain('## Version: 0.3.0\n');

    const repaired = await sync.installAddons(true);
    expect(addonFile('A.lua')).toBe('a1');
    expect(repaired.installedVersion).toBe('0.2.13');
  }, 20000);

  const marker = () => path.join(addonsDir, 'RoomForty', '.rf-installing');

  test.each([
    ['a Repair to an older version', true],
    ['an upgrade whose download is then lost', false],
  ])(
    'a half-finished install is finished by the next sync: %s',
    async (_name, repair) => {
      mockAddonBundleRequest.mockResolvedValue({
        status: 200,
        data: makeBundle(),
        etag: '"hash0001"',
      });
      const sync = WowAddonSync.getInstance();
      const first = repair ? '0.3.0' : '0.2.0';
      await writeAddonFiles(first, twoFileAddon(first, '1'));
      await sync.syncNow(false);
      expect(fs.existsSync(marker())).toBe(false);

      // Down for the Repair; up, to a download, for the upgrade.
      const next = repair ? '0.2.0' : '0.3.0';
      await writeAddonFiles(next, twoFileAddon(next, '2'));
      const { restore } = lockFile('Z.lua');
      try {
        if (repair) {
          await expect(sync.installAddons(true)).rejects.toThrow('EPERM');
        } else {
          expect((await sync.syncNow(false)).state).toBe('error');
        }
      } finally {
        restore();
      }
      expect([addonFile('A.lua'), addonFile('Z.lua')]).toEqual(['a2', 'z1']);
      expect(fs.existsSync(marker())).toBe(true);
      // The download is gone: the app is back on its built-in 0.2.0.
      if (!repair) {
        await writeAddonFiles('0.2.0', twoFileAddon('0.2.0', '1'));
      }

      const res = await sync.syncNow(false, true);
      const n = repair ? '2' : '1';
      expect([addonFile('A.lua'), addonFile('Z.lua')]).toEqual([
        `a${n}`,
        `z${n}`,
      ]);
      expect(res.installedVersion).toBe('0.2.0');
      expect(res.addons.find((a) => a.id === 'RoomForty')).toMatchObject({
        state: 'installed',
        driftedFiles: 0,
      });
      expect(fs.existsSync(marker())).toBe(false);
    },
    20000,
  );

  test.each([
    ['a file changed', 'RoomForty/A.lua'],
    ['a file missing', 'RoomForty/Z.lua'],
    ['a file of an addon only the newer version has', 'RoomForty_New/N.lua'],
  ])('a damaged newer addon needs repair: %s', async (name, rel) => {
    const sync = WowAddonSync.getInstance();
    mockSignInState = 'signedOut';
    await writeAddonFiles('0.3.0', {
      ...twoFileAddon('0.3.0', '3'),
      'RoomForty_New/N.lua': 'n3',
    });
    await sync.installAddons(false);
    await writeAddonFiles('0.2.0', twoFileAddon('0.2.0', '2'));
    const whole = await sync.refreshEnvironment();
    expect(whole.addons.map((a) => a.state)).not.toContain('modified');

    const file = path.join(addonsDir, rel);
    if (name === 'a file missing') await fs.promises.rm(file);
    else await fs.promises.writeFile(file, 'damaged');

    const res = await sync.refreshEnvironment();
    expect(res.addons.find((a) => a.id === rel.split('/')[0])).toMatchObject({
      state: 'modified',
      installedVersion: '0.3.0',
      driftedFiles: 1,
    });
    expect(res.addonUpToDate).toBe(false);

    // A sync says the same.
    mockSignInState = 'connected';
    mockAddonBundleRequest.mockResolvedValue({
      status: 200,
      data: makeBundle(),
      etag: '"hash0001"',
    });
    const synced = await sync.syncNow(false);
    expect(synced.state).toBe('synced');
    expect(synced.addonUpToDate).toBe(false);
  });

  test('a build copied in by hand over a newer install is no damage', async () => {
    const sync = WowAddonSync.getInstance();
    mockSignInState = 'signedOut';
    await writeAddonFiles('0.3.0', twoFileAddon('0.3.0', '3'));
    await sync.installAddons(false);
    await writeAddonFiles('0.2.0', twoFileAddon('0.2.0', '2'));
    for (const [rel, content] of Object.entries(twoFileAddon('0.4.0', '4'))) {
      await fs.promises.writeFile(path.join(addonsDir, rel), content);
    }

    const res = await sync.refreshEnvironment();
    expect(res.addons.find((a) => a.id === 'RoomForty')).toMatchObject({
      state: 'installed',
      installedVersion: '0.4.0',
    });
  });

  test('a finished install counts when Windows keeps its marker', async () => {
    const sync = WowAddonSync.getInstance();
    mockSignInState = 'signedOut';
    await writeAddonFiles('0.2.0', twoFileAddon('0.2.0', '1'));
    await sync.installAddons(false);
    await writeAddonFiles('0.3.0', {
      ...twoFileAddon('0.3.0', '3'),
      'RoomForty_New/N.lua': 'n3',
    });
    const real = fs.promises.rm;
    const spy = jest
      .spyOn(fs.promises, 'rm')
      .mockImplementation(async (target, options) => {
        if (target === marker()) throw new Error('EPERM');
        return real(target, options);
      });
    try {
      const res = await sync.installAddons(false);
      expect(res.installedVersion).toBe('0.3.0');
      expect(res.addonNotice).toMatchObject({
        from: '0.2.0',
        to: '0.3.0',
        needsGameRestart: true,
      });
    } finally {
      spy.mockRestore();
    }
    expect(fs.existsSync(marker())).toBe(true);
    await sync.installAddons(false);
    expect(fs.existsSync(marker())).toBe(false);
  }, 20000);

  test('uninstall removes what a half-finished install left', async () => {
    const sync = WowAddonSync.getInstance();
    mockSignInState = 'signedOut';
    await writeAddonFiles('0.2.0', twoFileAddon('0.2.0', '1'));
    const { restore } = lockFile('Z.lua');
    try {
      await expect(sync.installAddons(false)).rejects.toThrow('EPERM');
    } finally {
      restore();
    }
    expect(fs.existsSync(marker())).toBe(true);
    await sync.uninstallAddons();
    expect(fs.existsSync(marker())).toBe(false);
  }, 20000);
});
