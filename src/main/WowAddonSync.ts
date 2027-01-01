/**
 * [RoomFortyRecorder] Wave 6 (PR 2): Electron main-process companion bridge
 * between the guild server (`GET /api/guild/:guild/addon/bundle`), bundled
 * `assets/addon/` Lua modules, `<WoW>/_retail_/Interface/AddOns/RoomForty_Data/Data.lua`,
 * and read-only `<WoW>/_retail_/WTF/Account/<acct>/SavedVariables/RoomForty.lua`.
 */
import axios from 'axios';
import { app, shell } from 'electron';
import fs from 'fs';
import path from 'path';
import ConfigService from 'config/ConfigService';
import CloudClient from 'storage/CloudClient';
import Poller from 'utils/Poller';
import { WowProcessEvent } from './types';
import {
  SOUND_PACK_DIR,
  ensureDataToc,
  inspectManagedAddons,
  installBundledAddons,
  isDataIntact,
  readBundledManifest,
  readInstalledDataHash,
  readInstalledManifest,
  readNewerInstalled,
  removeProbeAddon,
  uninstallManagedAddons,
  writeDataAddon,
  writeDataStub,
  type InstallResult,
} from './addon/addonInstaller';
import {
  extractLootAwards,
  extractUndoneAwardIds,
  parseSavedVariables,
} from './addon/luaFormat';
import {
  buildPlanIndex,
  clearBoss,
  clearPastes,
  describePersonal,
  dismissEdit,
  type PlanIndex,
} from './addon/personalEdits';
import {
  bucketsToUpload,
  extractPersonal,
  mergeFiles,
  mergeNewest,
  normalizeBuckets,
  type PersonalBuckets,
} from './addon/personalSync';
import { TimerLogSender } from './addon/timerLog';
import { inspectSoundPack, installSoundPack } from './addon/soundPack';
import type {
  AddonBundle,
  AddonSyncRequest,
  AddonSyncResponse,
  AddonSyncStatus,
  PersonalEditsView,
  SavedVariablesAward,
  LootImportAnswer,
  ManagedAddonInfo,
} from './addon/types';
import {
  addonsDirOf,
  findSavedVariablesLocations,
  resolveWowRetailDir,
  type ResolvedWowDir,
  type SavedVariablesLocation,
} from './addon/wowPath';
import { shouldResyncForLiveEvent } from './addon/resyncFilter';
import {
  MAX_BUNDLE_BYTES,
  checkAddonRelease,
  chooseAddonSource,
  readDownloadedAddon,
  toolkitCanRun,
  type AddonSource,
  type HttpGet,
} from './addon/addonUpdater';
import { NO_ADDON, setAddonVersionSource } from './appVersionHeader';
import LiveEvents from './LiveEvents';
import { send } from './main';
import { getAssetPath } from './util';

const SSE_DEBOUNCE_MS = 2_500;
const SV_DEBOUNCE_MS = 1_500;
const SAFETY_POLL_MS = 30 * 60 * 1000;
const MAX_INGESTED_IDS = 5_000;

/** Add an id to a sent-list, dropping the oldest once it is full. */
const rememberId = (ids: Set<string>, id: string): void => {
  if (ids.size >= MAX_INGESTED_IDS) {
    const oldest = ids.values().next().value;
    if (oldest !== undefined) ids.delete(oldest);
  }
  ids.add(id);
};
/** Addon-only releases: first check shortly after start, then every 30 minutes. */
const ADDON_CHECK_FIRST_MS = 20_000;
const ADDON_CHECK_EVERY_MS = 30 * 60 * 1000;
/** A failed addon install can leave a mix of two versions, so try again soon. */
const INSTALL_RETRY_MS = 30_000;
const MAX_INSTALL_RETRIES = 3;
/** How often to look for new or re-created WoW account folders. */
const ACCOUNT_CHECK_MS = 15_000;

/** Changes when an account folder appears, goes, or is deleted and made again. */
const accountsSignature = (locations: SavedVariablesLocation[]): string =>
  locations
    .map((loc) => {
      try {
        const stat = fs.statSync(loc.dir);
        return `${loc.dir}:${stat.ino}:${stat.birthtimeMs}`;
      } catch {
        return `${loc.dir}:gone`;
      }
    })
    .join('|');

const OTHER_ACCOUNT_NOTE =
  "This PC's WoW edits belong to another Discord account";

const appVersionOrNull = (): string | null => {
  try {
    return app?.getVersion?.() ?? null;
  } catch {
    return null;
  }
};

export const githubGet: HttpGet = async (url, opts) => {
  const res = await axios.get(url, {
    responseType: opts.binary ? 'arraybuffer' : 'json',
    timeout: 20_000,
    maxContentLength: MAX_BUNDLE_BYTES,
    maxRedirects: 5,
    validateStatus: () => true,
    headers: {
      'User-Agent': `RoomFortyToolkit/${appVersionOrNull() ?? 'dev'}`,
      Accept: opts.binary
        ? 'application/octet-stream'
        : 'application/vnd.github+json',
      ...(opts.etag ? { 'If-None-Match': opts.etag } : {}),
    },
  });
  const etag = res.headers?.etag;
  return {
    status: res.status,
    data: opts.binary ? Buffer.from(res.data as ArrayBuffer) : res.data,
    etag: typeof etag === 'string' ? etag : null,
  };
};

export type AddonUpdateDeps = {
  cacheDir: () => string | null;
  appVersion: () => string | null;
  get: HttpGet;
};

const defaultAddonUpdateDeps: AddonUpdateDeps = {
  cacheDir: () => {
    try {
      const dir = app?.getPath?.('userData');
      return dir ? path.join(dir, 'addon-updates') : null;
    } catch {
      return null;
    }
  },
  appVersion: appVersionOrNull,
  get: githubGet,
};

export { shouldResyncForLiveEvent };

const isBundlePayload = (value: unknown): value is AddonBundle => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const obj = value as Record<string, unknown>;
  return (
    typeof obj.schemaVersion === 'number' &&
    typeof obj.bundleHash === 'string' &&
    obj.bundleHash.length > 0
  );
};

const unquoteEtag = (etag: string | null): string | null => {
  if (!etag) return null;
  const trimmed = etag.trim().replace(/^W\//, '');
  if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
    return trimmed.slice(1, -1);
  }
  return trimmed || null;
};

const extractServerPersonal = (
  bundle: AddonBundle,
): { owner: string; buckets: PersonalBuckets } | null => {
  const p = bundle.personal;
  if (!p || typeof p !== 'object' || Array.isArray(p)) return null;
  return {
    owner: typeof p.owner === 'string' ? p.owner : '',
    buckets: normalizeBuckets(p.buckets),
  };
};

const extractPlanIds = (bundle: AddonBundle): string[] => {
  if (!Array.isArray(bundle.plans)) return [];
  const ids: string[] = [];
  for (const entry of bundle.plans) {
    if (
      entry &&
      typeof entry === 'object' &&
      'planId' in entry &&
      typeof (entry as { planId?: unknown }).planId === 'string'
    ) {
      ids.push((entry as { planId: string }).planId);
    }
  }
  return ids;
};

const extractLootScope = (bundle: AddonBundle): 'guild' | 'self' | null => {
  if (
    !bundle.loot ||
    typeof bundle.loot !== 'object' ||
    Array.isArray(bundle.loot)
  ) {
    return null;
  }
  const scope = (bundle.loot as { scope?: unknown }).scope;
  if (scope === 'guild' || scope === 'self') return scope;
  return null;
};

const describeError = (error: unknown): string => {
  if (axios.isAxiosError(error)) {
    const serverMsg =
      error.response?.data &&
      typeof error.response.data === 'object' &&
      'error' in error.response.data &&
      typeof (error.response.data as { error?: unknown }).error === 'string'
        ? (error.response.data as { error: string }).error
        : null;
    if (serverMsg) return serverMsg;
    if (error.response?.status) return `HTTP ${error.response.status}`;
    return error.message || 'Network error';
  }
  return error instanceof Error ? error.message : String(error);
};

/** A newer addon was left alone, so only its files say whether it is whole. */
const isUpToDate = (
  install: { upToDate: boolean; keptNewer?: boolean },
  addons: ManagedAddonInfo[],
): boolean =>
  install.keptNewer
    ? addons.every((a) => a.kind !== 'bundled' || a.state === 'installed')
    : install.upToDate;

export default class WowAddonSync {
  private static instance: WowAddonSync | null = null;

  public static getInstance(): WowAddonSync {
    WowAddonSync.instance ??= new WowAddonSync();
    return WowAddonSync.instance;
  }

  /** Tests only: stop active timers/watchers and clear singleton instance. */
  public static resetForTests(): void {
    if (WowAddonSync.instance) {
      WowAddonSync.instance.stop();
      WowAddonSync.instance = null;
    }
  }

  private readonly cfg = ConfigService.getInstance();

  private started = false;

  /** A sync still running at `stop()` must not arm the watchers again. */
  private stopped = false;

  private unsubscribeLive: (() => void) | null = null;

  private unsubscribeLiveStatus: (() => void) | null = null;

  private sseTimer: ReturnType<typeof setTimeout> | null = null;

  private svTimer: ReturnType<typeof setTimeout> | null = null;

  private installRetryTimer: ReturnType<typeof setTimeout> | null = null;

  private installRetries = 0;
  /**
   * How things stood before the first try of an install that hasn't finished:
   * half-installed files must not look like addons that were there before, to
   * its retry or to the next click on Install. Null once one went through.
   */
  private unfinishedInstall: { wasMissing: boolean; autoSync: boolean } | null =
    null;

  private safetyTimer: ReturnType<typeof setInterval> | null = null;

  /** A "restart WoW" notice was raised and that WoW has not closed since. */
  private restartOwed = false;

  private readonly onWowStopped = () => {
    this.restartOwed = false;
  };

  private svWatchers: fs.FSWatcher[] = [];

  private svLocations: SavedVariablesLocation[] = [];

  private watchersArmed = false;

  private watchedRetailDir: string | null = null;

  private watchedSignature = '';

  private watcherFailed = false;

  private accountCheckTimer: ReturnType<typeof setInterval> | null = null;

  private lastAddonsDir: string | null = null;

  private lastResolvedInputs: {
    override: string;
    retailLogPath: string;
  } | null = null;

  private lastResolvedResult: ResolvedWowDir | null = null;

  private lastEtag: string | null = null;

  /** Plans in the bundle `lastEtag` names; a 304 shows them again. */
  private lastPlans: { ids: string[]; count: number } = { ids: [], count: 0 };

  /** Who `lastPlans` was synced for. */
  private plansUser = '';

  private hadLiveOpen = false;

  private lastLiveConnectionId: string | null = null;

  private inFlight: Promise<AddonSyncStatus> | null = null;

  private pendingResync = false;

  private pendingForce = false;

  private pendingManual = false;

  /** Only enabled once the server bundle confirms `loot.scope === 'guild'` (lootEdit). */
  private canImportAwards = false;

  /** Server's copy of this raider's personal layer; null when the bundle had none. */
  private serverPersonal: { owner: string; buckets: PersonalBuckets } | null =
    null;

  /** Plan labels for `serverPersonal`, from the same bundle; null with it. */
  private personalPlanIndex: PlanIndex | null = null;

  private personalUpdatedAt: number | null = null;

  /** The last bundle 200 this session carried no personal section (an older server). */
  private personalMissing = false;

  /** Bumped whenever the personal layer is invalidated (not on a normal bundle 200). */
  private personalSession = 0;

  /**
   * Bumped only on sign-in changes, so a sync can tell that its answer is for
   * someone else. (`personalSession` also moves within one account.)
   */
  private signInSession = 0;

  private personalScanInFlight = false;

  /** The running personal scan, so a mutation can wait for it. */
  private personalScanRun: Promise<void> | null = null;

  /** A SavedVariables change arrived while a personal PUT was in flight. */
  private pendingPersonalScan = false;

  private serverSupportsBundle = true;

  /** One award scan at a time: two would send the same awards twice. */
  private awardScanInFlight = false;

  /** A SavedVariables change arrived while an award scan was running. */
  private pendingAwardScan = false;

  private ingestedAwardIds = new Set<string>();

  /** Undone ids the server has recorded; apart from the awards already sent. */
  private sentUndoneIds = new Set<string>();

  /** The server didn't take `undone` (older server): wait for the next bundle sync. */
  private undoneDeferred = false;

  private readonly timerLog = new TimerLogSender();

  private status: AddonSyncStatus;

  /** Downloaded addon, used only while it is newer than the built-in one. */
  private downloadedAddon: AddonSource | null = null;

  /** Resolves once a downloaded addon (if any) has been checked on disk. */
  private downloadedReady: Promise<void> = Promise.resolve();

  private addonUpdateDeps: AddonUpdateDeps = defaultAddonUpdateDeps;

  private addonCheckTimer: ReturnType<typeof setTimeout> | null = null;

  private addonCheckInterval: ReturnType<typeof setInterval> | null = null;

  private addonCheckInFlight: Promise<AddonSyncStatus> | null = null;

  private addonReleasesEtag: string | null = null;

  private addonNeedsToolkit = new Map<string, string>();

  /** Tests: swap the cache folder, app version and HTTP. */
  public setAddonUpdateDepsForTests(deps: Partial<AddonUpdateDeps>): void {
    this.addonUpdateDeps = { ...this.addonUpdateDeps, ...deps };
  }

  private constructor() {
    this.status = this.buildInitialStatus();
    setAddonVersionSource(() => this.addonVersionToReport());
  }

  /** What X-Addon-Version says; null (nothing sent) while that isn't known. */
  private addonVersionToReport(): string | null {
    const { inspected, addonsDir, installedVersion, addons } = this.status;
    // A PC without WoW says nothing about the one they raid on.
    if (!inspected || !addonsDir) return null;
    if (installedVersion) return installedVersion;
    // Files but no readable manifest (locked for a moment, a half-finished
    // first install, copied in by hand): there is an addon, so not "none".
    // No rows at all: the folders couldn't be checked.
    const rows = addons.filter(
      (a) => a.kind === 'bundled' && a.id !== SOUND_PACK_DIR,
    );
    const missing =
      rows.length > 0 && rows.every((a) => a.state === 'notInstalled');
    return missing ? NO_ADDON : null;
  }

  private resolveRetailDirCached(
    override: string,
    retailLogPath: string,
  ): ResolvedWowDir {
    if (
      this.lastResolvedInputs &&
      this.lastResolvedResult &&
      this.lastResolvedResult.dir !== null &&
      this.lastResolvedInputs.override === override &&
      this.lastResolvedInputs.retailLogPath === retailLogPath &&
      fs.existsSync(this.lastResolvedResult.dir)
    ) {
      return this.lastResolvedResult;
    }
    const resolved = resolveWowRetailDir({ override, retailLogPath });
    this.lastResolvedInputs = { override, retailLogPath };
    this.lastResolvedResult = resolved;
    return resolved;
  }

  /**
   * What to say while not connected. "Signed out" only when that is known: at
   * launch the sign-in is still being checked, and an unreachable server says
   * nothing about it.
   */
  private notConnectedState(): 'signedOut' | 'waiting' {
    const { state } = CloudClient.getInstance().signInSnapshot();
    return state === 'connecting' || state === 'offline'
      ? 'waiting'
      : 'signedOut';
  }

  private buildInitialStatus(): AddonSyncStatus {
    const autoSync = Boolean(this.cfg.get<boolean>('addonAutoSync'));
    const override = String(this.cfg.get<string>('wowRetailPath') ?? '');
    const retailLogPath = String(this.cfg.get<string>('retailLogPath') ?? '');
    const resolved = this.resolveRetailDirCached(override, retailLogPath);
    const addonsDir = resolved.dir ? addonsDirOf(resolved.dir) : null;
    this.lastAddonsDir = addonsDir;
    const locations = resolved.dir
      ? findSavedVariablesLocations(resolved.dir)
      : [];

    let state: AddonSyncStatus['state'] = this.notConnectedState();
    if (!resolved.dir) state = 'noWowPath';
    else if (!autoSync) state = 'disabled';

    return {
      state,
      autoSync,
      wowRetailPath: resolved.dir,
      wowRetailPathOverride: override,
      wowRetailPathOverrideInvalid: resolved.overrideInvalid,
      wowPathSource: resolved.source,
      addonsDir,
      installedVersion: null,
      bundledVersion: null,
      addonUpToDate: true,
      addons: [],
      inspected: false,
      bundleHash: null,
      lastSyncedAt: null,
      planCount: 0,
      syncedPlanIds: [],
      accountsCount: locations.length,
      lastAwardImportAt: null,
      importedAwardsCount: 0,
      personal: { lastUploadAt: null, uploadedBuckets: 0, error: null },
      error: null,
      addonUpdate: {
        source: 'app',
        downloadedVersion: null,
        checking: false,
        lastCheckedAt: null,
        error: null,
        needsToolkit: null,
      },
      addonNotice: null,
    };
  }

  /** Folder the addon installs from: a newer download, else the one in the app. */
  private bundledRoot(): string {
    return this.downloadedAddon?.root ?? getAssetPath('addon');
  }

  /**
   * Use `candidate` (a verified download) only while it is newer than the
   * addon built into this app and this app can run it.
   */
  private async adoptDownloadedAddon(
    candidate: AddonSource | null,
  ): Promise<void> {
    const builtInRoot = getAssetPath('addon');
    const builtInManifest = await readBundledManifest(builtInRoot).catch(
      () => null,
    );
    const builtIn = builtInManifest
      ? { root: builtInRoot, manifest: builtInManifest }
      : null;
    const appVersion = this.addonUpdateDeps.appVersion();
    const usable =
      candidate &&
      (!appVersion || toolkitCanRun(candidate.manifest, appVersion))
        ? candidate
        : null;
    const chosen = chooseAddonSource(builtIn, usable);
    this.downloadedAddon = chosen && chosen === usable ? usable : null;
    this.updateStatus({
      addonUpdate: {
        ...this.status.addonUpdate,
        source: this.downloadedAddon ? 'download' : 'app',
        downloadedVersion: this.downloadedAddon?.manifest.version ?? null,
      },
    });
  }

  private async loadDownloadedAddon(): Promise<void> {
    const cacheDir = this.addonUpdateDeps.cacheDir();
    if (!cacheDir) return;
    const cached = await readDownloadedAddon(cacheDir);
    await this.adoptDownloadedAddon(cached);
  }

  /**
   * Remember an install that changed the addon version or the sounds, for the
   * /reload-or-restart notice.
   */
  private noteAddonInstall(res: InstallResult): void {
    const addonUnchanged =
      (res.updatedFiles + res.removedFiles === 0 && !res.needsGameRestart) ||
      res.previousVersion === res.installedVersion;
    if (!res.installedVersion || (addonUnchanged && !res.soundsChanged)) {
      return;
    }
    // WoW still has the file list from before the first of these updates, so
    // a later small one must not turn "restart WoW" into "/reload".
    const pending = this.restartOwed ? this.status.addonNotice : null;
    const needsGameRestart = pending !== null || res.needsGameRestart;
    this.restartOwed =
      needsGameRestart && Poller.getInstance().isWowRunning() === true;
    this.updateStatus({
      addonNotice: {
        from: pending ? pending.from : res.previousVersion,
        to: res.installedVersion,
        needsGameRestart,
        at: Date.now(),
      },
    });
  }

  /**
   * Look for a newer addon-only release on GitHub, download and verify it, and
   * install it when the addons are installed and auto-sync is on.
   */
  public checkAddonUpdate(): Promise<AddonSyncStatus> {
    if (this.addonCheckInFlight) return this.addonCheckInFlight;
    const run = async (): Promise<AddonSyncStatus> => {
      await this.downloadedReady;
      const cacheDir = this.addonUpdateDeps.cacheDir();
      const appVersion = this.addonUpdateDeps.appVersion();
      if (!cacheDir || !appVersion) return this.getStatus();
      this.updateStatus({
        addonUpdate: { ...this.status.addonUpdate, checking: true },
      });
      let error: string | null = null;
      let needsToolkit = this.status.addonUpdate.needsToolkit;
      try {
        const have = await readBundledManifest(this.bundledRoot()).catch(
          () => null,
        );
        const res = await checkAddonRelease({
          get: this.addonUpdateDeps.get,
          cacheDir,
          appVersion,
          haveVersion: have?.version ?? null,
          etag: this.addonReleasesEtag,
          needsToolkit: this.addonNeedsToolkit,
        });
        if (res.etag !== undefined) this.addonReleasesEtag = res.etag ?? null;
        if (res.kind === 'needsToolkit') {
          needsToolkit = { version: res.version, minToolkit: res.minToolkit };
        } else if (res.kind !== 'notModified') {
          needsToolkit = null;
        }
        if (res.kind === 'downloaded') {
          await this.adoptDownloadedAddon(res.source);
          console.info(
            `[WowAddonSync] Downloaded addon v${res.source.manifest.version}`,
          );
          // Same rule as sync (C5): never reinstall what the raider removed.
          // That guard runs inside the addon queue, so an Uninstall clicked
          // while this was downloading still wins (`#289 N2`).
          await this.installAddons(false, { automatic: true });
        }
      } catch (err) {
        error = describeError(err);
        console.warn('[WowAddonSync] Addon update check failed:', error);
      }
      return this.updateStatus({
        addonUpdate: {
          ...this.status.addonUpdate,
          checking: false,
          lastCheckedAt: Date.now(),
          error,
          needsToolkit,
        },
      });
    };
    const p = run().finally(() => {
      this.addonCheckInFlight = null;
    });
    this.addonCheckInFlight = p;
    return p;
  }

  private updateStatus(patch: Partial<AddonSyncStatus>): AddonSyncStatus {
    this.status = { ...this.status, ...patch };
    send('addonSyncState', this.status);
    return this.status;
  }

  public getStatus(): AddonSyncStatus {
    return { ...this.status };
  }

  /** Start sign-in, SSE, safety-poll, and SavedVariables watchers. Call once on app ready. */
  public start(): void {
    if (this.started) return;
    this.started = true;
    this.stopped = false;

    Poller.getInstance().on(WowProcessEvent.STOPPED, this.onWowStopped);

    const client = CloudClient.getInstance();
    // A downloaded addon must be known before the first install, or the
    // built-in one would be installed over it and then swapped back.
    this.downloadedReady = this.loadDownloadedAddon().catch((err) => {
      console.warn(
        '[WowAddonSync] Downloaded addon check failed:',
        String(err),
      );
    });
    this.downloadedReady
      .then(() => this.refreshEnvironment())
      .catch((err) => {
        console.warn('[WowAddonSync] Initial inspect failed:', String(err));
      });

    if (this.addonUpdateDeps.cacheDir()) {
      this.addonCheckTimer = setTimeout(() => {
        this.checkAddonUpdate().catch(() => {});
      }, ADDON_CHECK_FIRST_MS);
      this.addonCheckTimer.unref?.();
      this.addonCheckInterval = setInterval(() => {
        this.checkAddonUpdate().catch(() => {});
      }, ADDON_CHECK_EVERY_MS);
      this.addonCheckInterval.unref?.();
    }

    client.onSignInChange((next) => {
      if (next.state === 'connected') {
        this.signInSession += 1;
        // A scan still waiting would upload under the new account.
        if (this.svTimer) clearTimeout(this.svTimer);
        this.svTimer = null;
        this.canImportAwards = false;
        this.forgetSentAwards();
        this.clearServerPersonal();
        if (client.currentUser !== this.plansUser) {
          this.lastPlans = { ids: [], count: 0 };
        }
        // Both just cleared come only from a bundle 200: a 304 here would
        // leave the personal copy (and award scope) empty until the guild's
        // bundle next changed. Ask for the full bundle.
        this.lastEtag = null;
        this.updateStatus({
          personal: { lastUploadAt: null, uploadedBuckets: 0, error: null },
        });
        this.serverSupportsBundle = true;
        if (this.status.autoSync) {
          this.syncNow(false, true).catch(() => {});
        }
      } else if (
        next.state === 'off' ||
        next.state === 'signedOut' ||
        next.state === 'expired' ||
        next.state === 'refused'
      ) {
        this.signInSession += 1;
        this.lastEtag = null;
        this.canImportAwards = false;
        this.forgetSentAwards();
        this.clearServerPersonal();
        this.pendingPersonalScan = false;
        this.hadLiveOpen = false;
        this.lastLiveConnectionId = null;
        this.clearTransientTimers();
        this.updateStatus({
          state: !this.status.wowRetailPath
            ? 'noWowPath'
            : this.status.autoSync
              ? 'signedOut'
              : 'disabled',
          syncedPlanIds: [],
          planCount: 0,
          error: null,
          personal: { lastUploadAt: null, uploadedBuckets: 0, error: null },
        });
      }
    });

    const live = LiveEvents.getInstance();
    this.unsubscribeLive = live.onEvent((ev) => {
      if (!this.status.autoSync || !this.serverSupportsBundle) return;
      if (shouldResyncForLiveEvent(ev)) {
        this.scheduleSseSync();
      }
    });

    this.unsubscribeLiveStatus = live.onStatus((liveStatus) => {
      if (liveStatus.state === 'open') {
        const reconnected =
          this.hadLiveOpen &&
          liveStatus.connectionId !== this.lastLiveConnectionId;
        this.hadLiveOpen = true;
        this.lastLiveConnectionId = liveStatus.connectionId;
        if (reconnected && this.status.autoSync) {
          // A server update restarts the server, so ask again after a 404 (Q1).
          this.serverSupportsBundle = true;
          this.scheduleSseSync();
        }
      }
    });

    this.safetyTimer = setInterval(() => {
      if (
        this.status.autoSync &&
        this.serverSupportsBundle &&
        CloudClient.getInstance().signInSnapshot().state === 'connected'
      ) {
        this.syncNow(false, true).catch(() => {});
      }
    }, SAFETY_POLL_MS);
    this.safetyTimer.unref?.();

    // Polled, not watched: a watch on a parent folder can stop Windows from
    // renaming or deleting `WTF`.
    this.accountCheckTimer = setInterval(() => {
      if (this.watchersArmed && this.refreshWatchers(this.watchedRetailDir)) {
        this.updateStatus({ accountsCount: this.svLocations.length });
      }
    }, ACCOUNT_CHECK_MS);
    this.accountCheckTimer.unref?.();

    if (client.signInSnapshot().state === 'connected' && this.status.autoSync) {
      this.syncNow(false, true).catch(() => {});
    }
  }

  /** Stop all timers and filesystem watchers cleanly on app shutdown. */
  public stop(): void {
    if (this.started) {
      Poller.getInstance().off(WowProcessEvent.STOPPED, this.onWowStopped);
    }
    this.started = false;
    this.stopped = true;
    this.personalSession += 1;
    this.pendingPersonalScan = false;
    this.clearTransientTimers();
    if (this.safetyTimer) {
      clearInterval(this.safetyTimer);
      this.safetyTimer = null;
    }
    if (this.addonCheckTimer) {
      clearTimeout(this.addonCheckTimer);
      this.addonCheckTimer = null;
    }
    if (this.addonCheckInterval) {
      clearInterval(this.addonCheckInterval);
      this.addonCheckInterval = null;
    }
    if (this.accountCheckTimer) {
      clearInterval(this.accountCheckTimer);
      this.accountCheckTimer = null;
    }
    this.closeWatchers();
    this.watchersArmed = false;
    this.watchedRetailDir = null;
    this.hadLiveOpen = false;
    this.lastLiveConnectionId = null;
    this.unsubscribeLive?.();
    this.unsubscribeLive = null;
    this.unsubscribeLiveStatus?.();
    this.unsubscribeLiveStatus = null;
  }

  private clearTransientTimers(): void {
    if (this.sseTimer) {
      clearTimeout(this.sseTimer);
      this.sseTimer = null;
    }
    if (this.svTimer) {
      clearTimeout(this.svTimer);
      this.svTimer = null;
    }
    this.cancelInstallRetry();
  }

  private cancelInstallRetry(): void {
    if (this.installRetryTimer) {
      clearTimeout(this.installRetryTimer);
      this.installRetryTimer = null;
    }
    this.installRetries = 0;
  }

  /** `again` re-runs the operation that failed. */
  private scheduleInstallRetry(again: () => Promise<unknown>): void {
    if (
      this.stopped ||
      this.installRetryTimer ||
      this.installRetries >= MAX_INSTALL_RETRIES
    ) {
      return;
    }
    this.installRetries += 1;
    this.installRetryTimer = setTimeout(() => {
      this.installRetryTimer = null;
      again().catch(() => {});
    }, INSTALL_RETRY_MS);
    this.installRetryTimer.unref?.();
  }

  /**
   * Run a sync again. Signed out, a sync never reaches the install, so install
   * on its own. A sync asked for by hand stays one: the retry must not stop at
   * auto-sync being off, or at a server without bundles.
   */
  private retrySync(
    force: boolean,
    automatic: boolean,
  ): Promise<AddonSyncStatus> {
    return CloudClient.getInstance().signInSnapshot().state === 'connected'
      ? this.startSync(force, automatic)
      : this.startInstall(false, { automatic });
  }

  /**
   * The bundled addons' rows plus the sound pack's. The pack is always the
   * app's own, whichever folder the addon comes from.
   */
  private async inspectAddons(
    addonsDir: string | null,
    preloaded?: Parameters<typeof inspectManagedAddons>[2],
  ): Promise<AddonSyncStatus['addons']> {
    const rows = await inspectManagedAddons(
      this.bundledRoot(),
      addonsDir,
      preloaded,
    );
    const installed =
      Boolean(addonsDir && (await readInstalledManifest(addonsDir))) ||
      rows.some((a) => a.kind === 'bundled' && a.state !== 'notInstalled');
    const sounds = await inspectSoundPack(
      getAssetPath('addon-sounds'),
      addonsDir,
      installed,
    ).catch((error) => {
      console.warn('[WowAddonSync] Sound pack check failed:', String(error));
      return null;
    });
    if (!sounds) return rows;
    // With the other addons, ahead of the data and probe rows.
    const at = rows.filter((a) => a.kind === 'bundled').length;
    return [...rows.slice(0, at), sounds, ...rows.slice(at)];
  }

  /**
   * `installBundledAddons` and then the sound pack, with a retry on the way if
   * either fails. A failed pack keeps the addon's result.
   */
  private async installOrRetry(
    addonsDir: string,
    again: () => Promise<unknown>,
    opts: { force?: boolean; allowOlder?: boolean } = {},
  ): Promise<InstallResult> {
    let res: InstallResult;
    try {
      res = await installBundledAddons(this.bundledRoot(), addonsDir, opts);
      this.unfinishedInstall = null;
    } catch (error) {
      this.scheduleInstallRetry(again);
      throw error;
    }

    if (res.installedVersion) {
      try {
        const sounds = await installSoundPack(
          getAssetPath('addon-sounds'),
          addonsDir,
          opts,
        );
        res = {
          ...res,
          updatedFiles: res.updatedFiles + sounds.updatedFiles,
          removedFiles: res.removedFiles + sounds.removedFiles,
          needsGameRestart: res.needsGameRestart || sounds.changed,
          soundsChanged: sounds.changed,
        };
      } catch (error) {
        console.warn(
          '[WowAddonSync] Sound pack install failed:',
          String(error),
        );
        this.scheduleInstallRetry(again);
        return res;
      }
    }
    // Only now: cancelling also resets the count of tries.
    this.cancelInstallRetry();
    return res;
  }

  private closeWatchers(): void {
    for (const watcher of this.svWatchers) {
      try {
        watcher.close();
      } catch {
        // Ignore already-closed watchers.
      }
    }
    this.svWatchers = [];
  }

  /**
   * A base setting changed. A WoW folder found just now, with the raider
   * already signed in, gets its sync here rather than at the next plan change.
   */
  public async reconfigure(): Promise<void> {
    const before = this.status.wowRetailPath;
    const { wowRetailPath } = await this.refreshEnvironment();
    if (
      wowRetailPath &&
      wowRetailPath !== before &&
      CloudClient.getInstance().signInSnapshot().state === 'connected'
    ) {
      await this.syncNow(false, true);
    }
  }

  /** Re-resolve WoW paths (e.g. after `retailLogPath` or override changes). */
  public async refreshEnvironment(): Promise<AddonSyncStatus> {
    // Until the downloaded addon is checked, `bundledRoot()` would report the
    // built-in one (`#289 N5`). `loadDownloadedAddon` never calls back here.
    await this.downloadedReady;
    const autoSync = Boolean(this.cfg.get<boolean>('addonAutoSync'));
    const override = String(this.cfg.get<string>('wowRetailPath') ?? '');
    const retailLogPath = String(this.cfg.get<string>('retailLogPath') ?? '');
    const resolved = this.resolveRetailDirCached(override, retailLogPath);
    const addonsDir = resolved.dir ? addonsDirOf(resolved.dir) : null;

    if (addonsDir !== this.lastAddonsDir) {
      this.lastAddonsDir = addonsDir;
      this.unfinishedInstall = null; // that was another WoW folder
      this.lastEtag = null;
    }

    this.refreshWatchers(resolved.dir);

    const [bundled, installed, dataHash] = await Promise.all([
      readBundledManifest(this.bundledRoot()).catch(() => null),
      addonsDir ? readInstalledManifest(addonsDir) : Promise.resolve(null),
      addonsDir ? readInstalledDataHash(addonsDir) : Promise.resolve(null),
    ]);
    const addons = await this.inspectAddons(addonsDir, {
      bundled,
      installed,
      dataHash,
    }).catch(() => []);

    const bundledRows = addons.filter((a) => a.kind === 'bundled');
    const addonUpToDate =
      !bundled ||
      (bundledRows.length > 0
        ? bundledRows.every((a) => a.state === 'installed')
        : installed !== null && installed.version === bundled.version);

    const connected =
      CloudClient.getInstance().signInSnapshot().state === 'connected';
    const newer =
      addonsDir && bundled
        ? await readNewerInstalled(addonsDir, bundled.version, installed)
        : null;
    const hasAddon = bundled !== null || installed !== null;
    let nextState = this.status.state;
    if (!resolved.dir) {
      nextState = 'noWowPath';
    } else if (!autoSync && this.status.state !== 'synced') {
      nextState = 'disabled';
    } else if (!connected) {
      nextState = this.notConnectedState();
    } else if (!hasAddon) {
      nextState = 'standby';
    } else if (
      nextState === 'noWowPath' ||
      nextState === 'disabled' ||
      nextState === 'standby'
    ) {
      nextState = dataHash ? 'synced' : 'signedOut';
    } else if (
      dataHash &&
      (nextState === 'waiting' || nextState === 'signedOut')
    ) {
      nextState = 'synced';
    }

    // Back from "waiting" or signed out: the last plans written, until a sync.
    const back =
      (this.status.state === 'waiting' || this.status.state === 'signedOut') &&
      nextState === 'synced';
    return this.updateStatus({
      state: nextState,
      autoSync,
      wowRetailPath: resolved.dir,
      wowRetailPathOverride: override,
      wowRetailPathOverrideInvalid: resolved.overrideInvalid,
      wowPathSource: resolved.source,
      addonsDir,
      bundledVersion: bundled?.version ?? null,
      installedVersion: newer?.version ?? installed?.version ?? null,
      addonUpToDate,
      addons,
      inspected: true,
      bundleHash: dataHash,
      syncedPlanIds:
        nextState === 'synced' || nextState === 'syncing'
          ? back
            ? this.lastPlans.ids
            : this.status.syncedPlanIds
          : [],
      planCount:
        nextState === 'synced' || nextState === 'syncing'
          ? back
            ? this.lastPlans.count
            : this.status.planCount
          : 0,
      accountsCount: this.svLocations.length,
      error: resolved.dir ? this.status.error : null,
    });
  }

  /**
   * (Re-)arm the SavedVariables watchers when the WoW folder or its account
   * folders changed, or a watcher failed. True when folders changed under us,
   * in which case they are also scanned: a file may already be waiting.
   */
  private refreshWatchers(retailDir: string | null): boolean {
    if (this.stopped) return false;
    const sameDir = this.watchersArmed && retailDir === this.watchedRetailDir;
    if (
      sameDir &&
      !this.watcherFailed &&
      accountsSignature(
        retailDir ? findSavedVariablesLocations(retailDir) : [],
      ) === this.watchedSignature
    ) {
      return false;
    }
    this.armSavedVariablesWatchers(retailDir);
    if (sameDir) this.scheduleSavedVariablesScan();
    return sameDir;
  }

  private armSavedVariablesWatchers(retailDir: string | null): void {
    this.closeWatchers();
    this.watcherFailed = false;
    this.watchersArmed = true;
    this.watchedRetailDir = retailDir;
    this.svLocations = retailDir ? findSavedVariablesLocations(retailDir) : [];
    this.watchedSignature = accountsSignature(this.svLocations);

    for (const loc of this.svLocations) {
      try {
        const watcher = fs.watch(loc.dir, (_eventType, filename) => {
          if (!filename || String(filename).toLowerCase() === 'roomforty.lua') {
            this.scheduleSavedVariablesScan();
          }
        });
        watcher.on('error', (err) => {
          this.watcherFailed = true;
          console.warn(
            `[WowAddonSync] SavedVariables watcher error (${loc.account}):`,
            String(err),
          );
        });
        this.svWatchers.push(watcher);
      } catch (err) {
        console.warn(
          `[WowAddonSync] Could not watch SavedVariables (${loc.account}):`,
          String(err),
        );
      }
    }
  }

  private scheduleSseSync(): void {
    if (!this.status.autoSync || !this.serverSupportsBundle) return;
    if (this.sseTimer) clearTimeout(this.sseTimer);
    this.sseTimer = setTimeout(() => {
      this.sseTimer = null;
      if (!this.status.autoSync || !this.serverSupportsBundle) return;
      this.syncNow(false, true).catch(() => {});
    }, SSE_DEBOUNCE_MS);
  }

  private scheduleSavedVariablesScan(): void {
    if (!this.canImportAwards && !this.serverPersonal) return;
    if (!this.status.autoSync) return;
    if (this.svTimer) clearTimeout(this.svTimer);
    this.svTimer = setTimeout(() => {
      this.svTimer = null;
      this.sendTimerLogs().catch(() => {});
      this.scanSavedVariablesAwards().catch((err) => {
        console.warn('[WowAddonSync] SavedVariables scan failed:', String(err));
      });
      this.scanSavedVariablesPersonal().catch((err) => {
        console.warn('[WowAddonSync] Personal layer scan failed:', String(err));
      });
    }, SV_DEBOUNCE_MS);
  }

  private drainPendingResync(): void {
    if (!this.pendingResync || this.inFlight || this.addonOpInFlight) return;
    const nextForce = this.pendingForce;
    const wasManual = this.pendingManual;
    this.pendingResync = false;
    this.pendingForce = false;
    this.pendingManual = false;
    if (wasManual || (this.status.autoSync && this.serverSupportsBundle)) {
      this.syncNow(nextForce, !wasManual).catch(() => {});
    }
  }

  /**
   * Run one install-check + bundle sync cycle. Concurrent calls coalesce so
   * disk writes and network fetches never race.
   */
  public syncNow(force = false, automatic = false): Promise<AddonSyncStatus> {
    // Any newer sync takes over from a pending install retry.
    this.cancelInstallRetry();
    return this.startSync(force, automatic);
  }

  private startSync(
    force: boolean,
    automatic: boolean,
  ): Promise<AddonSyncStatus> {
    if (this.stopped) return Promise.resolve(this.getStatus());
    if (automatic && (!this.status.autoSync || !this.serverSupportsBundle)) {
      return Promise.resolve(this.getStatus());
    }

    if (this.addonOpInFlight) {
      if (!automatic || (this.status.autoSync && this.serverSupportsBundle)) {
        this.pendingResync = true;
        if (force) this.pendingForce = true;
        if (!automatic) this.pendingManual = true;
      }
      return this.addonOpInFlight;
    }

    if (this.inFlight) {
      this.pendingResync = true;
      if (force) this.pendingForce = true;
      if (!automatic) this.pendingManual = true;
      return this.inFlight;
    }

    const run = this.performSync(force, { automatic }).finally(() => {
      this.inFlight = null;
      if (!this.addonOpInFlight) {
        this.drainPendingResync();
      }
    });
    this.inFlight = run;
    return run;
  }

  private async performSync(
    force: boolean,
    opts: {
      automatic?: boolean;
      installResult?: InstallResult;
      repair?: boolean;
    } = {},
  ): Promise<AddonSyncStatus> {
    await this.downloadedReady;
    await this.refreshEnvironment();

    if (opts.automatic && !this.status.autoSync) {
      return this.getStatus();
    }

    const { addonsDir, wowRetailPath } = this.status;
    if (!wowRetailPath || !addonsDir) {
      return this.updateStatus({ state: 'noWowPath', error: null });
    }

    const client = CloudClient.getInstance();
    if (client.signInSnapshot().state !== 'connected') {
      return this.updateStatus({
        state: this.notConnectedState(),
        error: null,
      });
    }

    // C5: Never silently reinstall bundled addons when auto-sync is off and
    // nothing is installed (e.g. after an explicit uninstall).
    if (!opts.installResult && !this.status.autoSync) {
      const hasInstalledBundled =
        this.status.installedVersion !== null ||
        this.status.addons.some(
          (a) => a.kind === 'bundled' && a.state !== 'notInstalled',
        );
      if (!hasInstalledBundled) {
        return this.updateStatus({ state: 'disabled', error: null });
      }
    }

    // Checked before every write below: after a sign-out or account switch,
    // whatever this sync still holds belongs to someone else.
    const session = this.signInSession;
    const stale = () => this.signInSession !== session;
    const drop = () => {
      // Still (or again) signed in: run again for the account that is now.
      if (client.signInSnapshot().state === 'connected') {
        this.pendingResync = true;
        if (!opts.automatic) this.pendingManual = true;
      }
      return this.getStatus();
    };

    this.updateStatus({ state: 'syncing', error: null });

    try {
      let installRes = opts.installResult;
      if (!installRes) {
        const automatic = Boolean(opts.automatic);
        // An automatic retry is never forced.
        installRes = await this.installOrRetry(addonsDir, () =>
          this.retrySync(!automatic && force, automatic),
        );
        this.noteAddonInstall(installRes);
        // The requests below already say which addon this PC has.
        this.updateStatus({ installedVersion: installRes.installedVersion });
      }
      if (stale()) return drop();

      // Do not create an orphan RoomForty_Data addon before the bundled RoomForty
      // addon exists (or is already installed).
      if (!installRes.bundledVersion && !installRes.installedVersion) {
        this.lastEtag = null;
        this.canImportAwards = false;
        this.clearServerPersonal();
        return this.updateStatus({
          state: 'standby',
          installedVersion: null,
          bundledVersion: null,
          addonUpToDate: true,
          bundleHash: null,
          planCount: 0,
          syncedPlanIds: [],
          error: null,
        });
      }

      const tocOpts = {
        version:
          installRes.installedVersion ?? installRes.bundledVersion ?? '1.0.0',
        interfaceVersion: installRes.interfaceVersion ?? undefined,
      };

      // Repair asks for the whole bundle too: a 304 writes nothing.
      const rewrite = force || Boolean(opts.repair);
      if (opts.repair) this.lastEtag = null;

      if (force) {
        this.lastEtag = null;
        this.serverSupportsBundle = true;
      }

      // Only send If-None-Match when Data.lua + TOC are actually on disk and match.
      if (this.lastEtag) {
        const diskHash = await readInstalledDataHash(addonsDir);
        const expected = unquoteEtag(this.lastEtag);
        if (
          !diskHash ||
          !expected ||
          diskHash !== expected ||
          !(await isDataIntact(addonsDir))
        ) {
          this.lastEtag = null;
        }
      }

      let bundleRes = await client.addonBundleRequest(this.lastEtag);
      if (stale()) return drop();

      if (bundleRes.status === 404) {
        this.serverSupportsBundle = false;
        this.clearServerPersonal();
        // Q1: let the addon say why it has no plans. Best effort: failing to
        // write the note must not hide the real state.
        await writeDataStub(addonsDir, 'serverUnsupported', tocOpts).catch(
          (err) => {
            console.warn(
              '[WowAddonSync] Could not write Data.lua placeholder:',
              String(err),
            );
          },
        );
        const addons = await this.inspectAddons(addonsDir).catch(
          () => this.status.addons,
        );
        if (stale()) return drop();
        return this.updateStatus({
          state: 'serverUnsupported',
          installedVersion: installRes.installedVersion,
          bundledVersion: installRes.bundledVersion,
          addonUpToDate: isUpToDate(installRes, addons),
          addons,
          error: null,
        });
      }

      this.serverSupportsBundle = true;
      // The server may have been updated since: offer undone awards and timer
      // lengths again.
      this.undoneDeferred = false;
      this.timerLog.retry();

      if (bundleRes.status === 304) {
        const diskHash = await readInstalledDataHash(addonsDir);
        const expected = unquoteEtag(this.lastEtag);
        if (stale()) return drop();
        if (diskHash && expected && diskHash === expected) {
          await ensureDataToc(addonsDir, tocOpts);
          if (stale()) return drop();
          if (
            (this.canImportAwards || this.serverPersonal) &&
            this.svLocations.length > 0
          ) {
            this.scheduleSavedVariablesScan();
          }
          const addons = await this.inspectAddons(addonsDir).catch(
            () => this.status.addons,
          );
          if (stale()) return drop();
          return this.updateStatus({
            state: 'synced',
            installedVersion: installRes.installedVersion,
            bundledVersion: installRes.bundledVersion,
            addonUpToDate: isUpToDate(installRes, addons),
            addons,
            bundleHash: diskHash,
            lastSyncedAt: Date.now(),
            planCount: this.lastPlans.count,
            syncedPlanIds: this.lastPlans.ids,
            error: null,
          });
        }
        // Disk file disappeared or hash drifted while 304 was in flight: refetch full bundle.
        this.lastEtag = null;
        bundleRes = await client.addonBundleRequest(null);
        if (stale()) return drop();
      }

      if (bundleRes.status !== 200 || !isBundlePayload(bundleRes.data)) {
        throw new Error('Unexpected addon bundle response from guild server');
      }

      const bundle = bundleRes.data;
      const writeRes = await writeDataAddon(addonsDir, bundle, {
        ...tocOpts,
        stale,
        rewrite,
      });
      if (stale()) return drop();

      this.lastEtag = bundleRes.etag ?? `"${writeRes.bundleHash}"`;
      const syncedPlanIds = extractPlanIds(bundle);
      const planCount = Array.isArray(bundle.plans) ? bundle.plans.length : 0;
      this.lastPlans = { ids: syncedPlanIds, count: planCount };
      this.plansUser = client.currentUser;

      // Only officers/MLs (`loot.scope === 'guild'`) should scan and upload SavedVariables awards.
      const lootScope = extractLootScope(bundle);
      this.canImportAwards = lootScope === 'guild';
      this.serverPersonal = extractServerPersonal(bundle);
      this.personalMissing = this.serverPersonal === null;
      this.personalPlanIndex = this.serverPersonal
        ? buildPlanIndex(bundle)
        : null;
      this.personalUpdatedAt = this.serverPersonal ? Date.now() : null;
      if (
        (this.canImportAwards || this.serverPersonal) &&
        this.svLocations.length > 0
      ) {
        this.scheduleSavedVariablesScan();
      }

      if (writeRes.written || installRes.updatedFiles > 0) {
        console.info(
          `[WowAddonSync] Synced Data.lua (${planCount} plans, hash ${writeRes.bundleHash.slice(0, 8)}, addon files updated: ${installRes.updatedFiles})`,
        );
      }

      const addons = await this.inspectAddons(addonsDir).catch(
        () => this.status.addons,
      );
      if (stale()) return drop();

      return this.updateStatus({
        state: 'synced',
        installedVersion: installRes.installedVersion,
        bundledVersion: installRes.bundledVersion,
        addonUpToDate: isUpToDate(installRes, addons),
        addons,
        bundleHash: writeRes.bundleHash,
        lastSyncedAt: Date.now(),
        planCount,
        syncedPlanIds,
        error: null,
      });
    } catch (error) {
      const msg = describeError(error);
      console.warn('[WowAddonSync] Sync failed:', msg);
      // The addon or its sounds may be installed by now all the same.
      const addons = await this.inspectAddons(addonsDir).catch(
        () => this.status.addons,
      );
      if (stale()) return drop();
      return this.updateStatus({
        state: 'error',
        addons,
        error: msg,
      });
    }
  }

  private addonOpInFlight: Promise<AddonSyncStatus> | null = null;

  /** Run AddOns-folder operations one at a time; `syncNow` waits behind them. */
  private queueAddonOp(
    run: () => Promise<AddonSyncStatus>,
  ): Promise<AddonSyncStatus> {
    const prev = this.addonOpInFlight;
    const next = (prev ? prev.catch(() => {}) : Promise.resolve())
      .then(run)
      .finally(() => {
        if (this.addonOpInFlight === next) {
          this.addonOpInFlight = null;
          this.drainPendingResync();
        }
      });
    this.addonOpInFlight = next;
    return next;
  }

  /**
   * Standalone install / update / repair of bundled Room Forty WoW addons
   * (`assets/addon/` -> `<WoW>/_retail_/Interface/AddOns/`). Works even when
   * signed out or before the guild server enables `/addon/bundle`.
   */
  public installAddons(
    repair = false,
    opts: { automatic?: boolean } = {},
  ): Promise<AddonSyncStatus> {
    this.cancelInstallRetry();
    // The raider's own click is the one thing that may replace a newer addon.
    return this.startInstall(repair, {
      ...opts,
      allowOlder: !opts.automatic,
    });
  }

  private startInstall(
    repair: boolean,
    opts: { automatic?: boolean; allowOlder?: boolean },
  ): Promise<AddonSyncStatus> {
    if (this.stopped) return Promise.resolve(this.getStatus());
    const run = async (): Promise<AddonSyncStatus> => {
      while (this.inFlight) {
        await this.inFlight.catch(() => {});
      }
      await this.downloadedReady;
      const env = await this.refreshEnvironment();
      if (!env.wowRetailPath || !env.addonsDir) {
        if (opts.automatic) return env;
        throw new Error('WoW _retail_ folder is not configured');
      }

      const isMissing =
        env.installedVersion === null &&
        !env.addons.some(
          (a) => a.kind === 'bundled' && a.state !== 'notInstalled',
        );
      // An automatic install (a downloaded update) only updates addons that
      // are installed with auto-sync on, and never turns auto-sync back on.
      if (opts.automatic && (!env.autoSync || isMissing)) {
        return env;
      }
      const first = this.unfinishedInstall ?? {
        wasMissing: isMissing,
        autoSync: env.autoSync,
      };
      if (!opts.automatic) this.unfinishedInstall = first;

      const res = await this.installOrRetry(
        env.addonsDir,
        opts.automatic
          ? () => this.retrySync(false, true)
          : () =>
              this.startInstall(repair, {
                automatic: false,
                allowOlder: opts.allowOlder,
              }),
        { force: repair, allowOlder: opts.allowOlder },
      );
      if (!res.bundledVersion) {
        throw new Error(
          'No bundled Toolkit addons are available in this build',
        );
      }
      this.noteAddonInstall(res);

      // C4: Re-installing from a cleanly uninstalled/disabled state opts the
      // raider back into auto-sync so RoomForty_Data doesn't stay missing. Not
      // when it was on at first: then they have just turned it off. A Repair
      // counts too: that is what the button says once an Install failed halfway.
      if (
        !opts.automatic &&
        first.wasMissing &&
        !first.autoSync &&
        !env.autoSync
      ) {
        this.cfg.set('addonAutoSync', true);
      }

      console.info(
        `[WowAddonSync] ${repair ? 'Repaired' : 'Installed'} RoomForty addons v${res.installedVersion} (${res.updatedFiles} updated, ${res.removedFiles} removed)`,
      );

      const refreshed = await this.refreshEnvironment();
      if (
        CloudClient.getInstance().signInSnapshot().state === 'connected' &&
        (repair || refreshed.autoSync || !refreshed.bundleHash)
      ) {
        return this.performSync(false, { installResult: res, repair });
      }
      return refreshed;
    };

    return this.queueAddonOp(run);
  }

  /**
   * Remove only managed Room Forty addon folders from `Interface/AddOns/`.
   * Preserves `WTF/Account/.../SavedVariables/RoomForty.lua` and pauses
   * auto-sync so live SSE events don't silently reinstall them.
   */
  public uninstallAddons(): Promise<AddonSyncStatus> {
    // C1: Flip autoSync off and cancel pending timers/resyncs immediately,
    // before awaiting any in-flight sync, so SSE events cannot re-arm a sync.
    this.cfg.set('addonAutoSync', false);
    this.updateStatus({ autoSync: false });
    this.pendingResync = false;
    this.pendingForce = false;
    this.pendingManual = false;
    this.clearTransientTimers();

    const run = async (): Promise<AddonSyncStatus> => {
      this.cfg.set('addonAutoSync', false);
      this.updateStatus({ autoSync: false });
      this.pendingResync = false;
      this.pendingForce = false;
      this.pendingManual = false;
      this.clearTransientTimers();
      while (this.inFlight) {
        await this.inFlight.catch(() => {});
      }
      this.pendingResync = false;
      this.pendingForce = false;
      this.pendingManual = false;
      this.clearTransientTimers();

      const env = await this.refreshEnvironment();
      if (!env.wowRetailPath || !env.addonsDir) {
        throw new Error('WoW _retail_ folder is not configured');
      }

      this.unfinishedInstall = null;
      const res = await uninstallManagedAddons(
        this.bundledRoot(),
        env.addonsDir,
      );
      this.lastEtag = null;
      this.canImportAwards = false;
      this.clearServerPersonal();
      this.cfg.set('addonAutoSync', false);

      console.info(
        `[WowAddonSync] Uninstalled RoomForty addons (${res.removedDirs.join(', ') || 'none present'})`,
      );

      const refreshed = await this.refreshEnvironment();
      return this.updateStatus({
        ...refreshed,
        state: 'disabled',
        autoSync: false,
        bundleHash: null,
        planCount: 0,
        syncedPlanIds: [],
        error: null,
      });
    };

    return this.queueAddonOp(run);
  }

  /** Delete the leftover `RoomForty_Probe` developer addon, nothing else. */
  public removeProbe(): Promise<AddonSyncStatus> {
    return this.queueAddonOp(async () => {
      while (this.inFlight) {
        await this.inFlight.catch(() => {});
      }
      const { addonsDir } = this.status.addonsDir
        ? this.status
        : await this.refreshEnvironment();
      if (!addonsDir) {
        throw new Error('WoW _retail_ folder is not configured');
      }
      if (await removeProbeAddon(addonsDir)) {
        console.info('[WowAddonSync] Removed RoomForty_Probe');
      }
      // Only the addon list changed: a full environment refresh would turn an
      // error or "server outdated" state into "disabled" when auto-sync is off.
      const addons = await this.inspectAddons(addonsDir);
      return this.updateStatus({ addons });
    });
  }

  /**
   * Read-only scan of all discovered `SavedVariables/RoomForty.lua` files for
   * newly recorded loot awards and undone ids, forwarding them to
   * `POST /loot/ledger/import`.
   */
  public async scanSavedVariablesAwards(): Promise<void> {
    if (this.awardScanInFlight) {
      this.pendingAwardScan = true;
      return;
    }
    this.awardScanInFlight = true;
    try {
      do {
        this.pendingAwardScan = false;
        await this.runAwardScan();
      } while (this.pendingAwardScan && this.started);
    } finally {
      this.awardScanInFlight = false;
    }
  }

  /** Boss timer lengths from SavedVariables, for any signed-in member. */
  private async sendTimerLogs(): Promise<void> {
    const client = CloudClient.getInstance();
    if (
      !this.status.autoSync ||
      client.signInSnapshot().state !== 'connected'
    ) {
      return;
    }
    const session = this.signInSession;
    await this.timerLog.send(
      this.svLocations.map((loc) => loc.file),
      {
        stale: () => this.signInSession !== session,
        post: (body) =>
          client.pullDeskRequest('post', '/lengths', body, {
            area: 'timers',
            viewAsRole: null,
          }),
      },
    );
  }

  /** What was sent belongs to the account and server it was sent to. */
  private forgetSentAwards(): void {
    this.ingestedAwardIds.clear();
    this.sentUndoneIds.clear();
    this.undoneDeferred = false;
    this.timerLog.reset();
  }

  private async runAwardScan(): Promise<void> {
    if (!this.canImportAwards || !this.status.autoSync) return;
    const client = CloudClient.getInstance();
    if (client.signInSnapshot().state !== 'connected') return;
    // Signed out or switched account meanwhile: stop, and remember nothing.
    const session = this.signInSession;
    const stale = () => this.signInSession !== session;

    const fresh: SavedVariablesAward[] = [];
    const batchSeen = new Set<string>();
    const undoneSeen = new Set<string>();

    for (const loc of this.svLocations) {
      let raw: string;
      try {
        raw = await fs.promises.readFile(loc.file, 'utf8');
      } catch {
        continue;
      }
      const db = parseSavedVariables(raw, 'RoomFortyDB');
      const awards = extractLootAwards(db);
      for (const award of awards) {
        if (
          this.ingestedAwardIds.has(award.rfAwardId) ||
          batchSeen.has(award.rfAwardId)
        ) {
          continue;
        }
        batchSeen.add(award.rfAwardId);
        fresh.push(award);
      }
      for (const id of extractUndoneAwardIds(db)) {
        if (!this.sentUndoneIds.has(id)) undoneSeen.add(id);
      }
    }

    if (stale()) return;
    const undone = this.undoneDeferred ? [] : [...undoneSeen];
    if (fresh.length === 0 && undone.length === 0) return;

    const MAX_AWARDS_PER_POST = 2_000;
    const MAX_UNDONE_PER_POST = 500;
    const posts = Math.max(
      Math.ceil(fresh.length / MAX_AWARDS_PER_POST),
      Math.ceil(undone.length / MAX_UNDONE_PER_POST),
    );
    let totalImported = 0;
    let totalNew = 0;
    let totalUndone = 0;

    try {
      for (let i = 0; i < posts; i += 1) {
        const batch = fresh.slice(
          i * MAX_AWARDS_PER_POST,
          (i + 1) * MAX_AWARDS_PER_POST,
        );
        const undoneBatch = this.undoneDeferred
          ? []
          : undone.slice(
              i * MAX_UNDONE_PER_POST,
              (i + 1) * MAX_UNDONE_PER_POST,
            );
        if (batch.length === 0 && undoneBatch.length === 0) break;

        let answer: LootImportAnswer | undefined;
        try {
          answer = await client.pullDeskRequest<LootImportAnswer>(
            'post',
            '/ledger/import',
            {
              source: 'toolkit',
              awards: batch,
              ...(undoneBatch.length > 0 ? { undone: undoneBatch } : {}),
            },
            { area: 'loot', viewAsRole: null, timeout: 30000 },
          );
          if (stale()) return;
        } catch (error) {
          if (stale()) return;
          // An older server refuses a call without awards.
          if (
            batch.length === 0 &&
            axios.isAxiosError(error) &&
            error.response?.status === 400
          ) {
            this.undoneDeferred = true;
            break;
          }
          throw error;
        }

        for (const award of batch) {
          rememberId(this.ingestedAwardIds, award.rfAwardId);
        }
        totalImported += batch.length;
        // Awards sent again (another account, an app restart) are not new.
        totalNew += answer?.imported ?? batch.length;

        if (undoneBatch.length === 0) continue;
        if (Array.isArray(answer?.undone)) {
          for (const id of answer.undone) {
            rememberId(this.sentUndoneIds, id);
          }
          totalUndone += answer.undone.length;
        } else {
          // Ignored: keep them for after the server update.
          this.undoneDeferred = true;
        }
      }

      if (totalImported === 0 && totalUndone === 0) return;
      console.info(
        `[WowAddonSync] Auto-imported ${totalImported} loot award(s) and sent ${totalUndone} undone from SavedVariables`,
      );
      if (totalNew === 0) return;
      this.updateStatus({
        lastAwardImportAt: Date.now(),
        importedAwardsCount: this.status.importedAwardsCount + totalNew,
      });
    } catch (error) {
      if (axios.isAxiosError(error)) {
        const code = error.response?.status;
        if (code === 403 || code === 404) {
          // Raider without lootEdit (403) or older server (404): stop retrying
          // until the next bundle confirms lootEdit.
          this.canImportAwards = false;
          return;
        }
      }
      console.warn(
        '[WowAddonSync] Loot award auto-import failed:',
        describeError(error),
      );
    }
  }

  /**
   * Read-only scan of SavedVariables for the personal reminder layer; PUTs the
   * buckets newer than the server's copy. Never writes SavedVariables: the
   * server's answer reaches the game through the next `Data.lua` sync.
   */
  public async scanSavedVariablesPersonal(): Promise<void> {
    if (!this.serverPersonal || !this.status.autoSync) return;
    if (this.personalScanInFlight) {
      this.pendingPersonalScan = true;
      return;
    }
    const run = this.runPersonalScan();
    this.personalScanRun = run;
    try {
      await run;
    } finally {
      if (this.personalScanRun === run) this.personalScanRun = null;
    }
  }

  private clearServerPersonal(): void {
    this.personalSession += 1;
    this.serverPersonal = null;
    this.personalPlanIndex = null;
    this.personalUpdatedAt = null;
    this.personalMissing = false;
  }

  private async runPersonalScan(): Promise<void> {
    const client = CloudClient.getInstance();
    if (client.signInSnapshot().state !== 'connected') return;

    this.personalScanInFlight = true;
    const session = this.personalSession;
    try {
      const dbs: Array<Record<string, unknown> | null> = [];
      for (const loc of this.svLocations) {
        try {
          const raw = await fs.promises.readFile(loc.file, 'utf8');
          dbs.push(parseSavedVariables(raw, 'RoomFortyDB'));
        } catch {
          // unreadable file: skip
        }
      }
      // Switched account (or signed out) during the read: these edits must not
      // go up under whoever is signed in now.
      if (this.personalSession !== session) return;
      const known = this.serverPersonal;
      if (!known) return;
      const local = mergeFiles(dbs, known.owner || null);
      const toSend = bucketsToUpload(local, known.buckets);
      const count = Object.keys(toSend).length;
      // A file stamped for another account is skipped on purpose; say so.
      const otherAccount = dbs.some((db) => {
        const { owner } = extractPersonal(db);
        return Boolean(owner && known.owner && owner !== known.owner);
      });
      const note = otherAccount ? OTHER_ACCOUNT_NOTE : null;
      const shown = this.status.personal?.error ?? null;
      if (note ? shown !== note : shown === OTHER_ACCOUNT_NOTE) {
        this.setPersonalStatus({ error: note });
      }
      if (count === 0) return;

      const res = await client.addonPersonalRequest('put', {
        buckets: toSend,
      });
      // Signed out, uninstalled, switched account or lost `personal` while the
      // PUT was out: this answer belongs to a session that is gone.
      if (this.personalSession !== session) return;
      const data = (res.data ?? {}) as {
        error?: unknown;
        personal?: { owner?: unknown; buckets?: unknown };
      };
      if (res.status === 403 || res.status === 404) {
        // No Discord identity (403) or older server (404): stop until the next
        // bundle shows `personal` again. Ask for that bundle in full: a 304
        // would say nothing about it.
        this.lastEtag = null;
        this.clearServerPersonal();
        return;
      }
      if (res.status === 413) {
        const msg =
          typeof data.error === 'string' && data.error
            ? data.error
            : 'Your personal edits are too large to sync.';
        this.setPersonalStatus({ error: msg });
        return;
      }
      if (res.status >= 200 && res.status < 300) {
        this.applyPersonalAnswer(data.personal, toSend);
        this.setPersonalStatus({
          lastUploadAt: Date.now(),
          uploadedBuckets: (this.status.personal?.uploadedBuckets ?? 0) + count,
          error: note,
        });
        console.info(
          `[WowAddonSync] Uploaded ${count} personal reminder bucket(s)`,
        );
      }
    } catch (error) {
      if (this.personalSession !== session) return;
      this.setPersonalStatus({
        error: `Couldn't sync your personal edits: ${describeError(error)}`,
      });
    } finally {
      this.personalScanInFlight = false;
      if (this.pendingPersonalScan) {
        this.pendingPersonalScan = false;
        if (this.started) this.scanSavedVariablesPersonal().catch(() => {});
      }
    }
  }

  /** Fold a PUT answer into the CURRENT server copy (a bundle may have replaced it meanwhile). */
  private applyPersonalAnswer(
    answer: { owner?: unknown; buckets?: unknown } | undefined,
    sent: PersonalBuckets,
  ): void {
    const cur = this.serverPersonal;
    if (!cur) return;
    // Merge, never replace: a newer bundle (another PC's edit) may have landed
    // while the PUT was in the air. Tombstones carry a higher rev, so clears win.
    const theirs =
      answer?.buckets !== undefined ? normalizeBuckets(answer.buckets) : sent;
    this.serverPersonal = {
      owner: typeof answer?.owner === 'string' ? answer.owner : cur.owner,
      buckets: mergeNewest(cur.buckets, theirs),
    };
    this.personalUpdatedAt = Date.now();
  }

  private personalView(): PersonalEditsView {
    if (!this.serverPersonal) {
      return {
        available: false,
        bosses: [],
        pasteCount: 0,
        updatedAt: null,
        ...(this.personalMissing ? { unsupported: true } : {}),
      };
    }
    return describePersonal(
      this.serverPersonal.buckets,
      this.personalPlanIndex,
      this.personalUpdatedAt,
    );
  }

  private async settlePersonalScans(): Promise<void> {
    while (this.personalScanInFlight && this.personalScanRun) {
      await this.personalScanRun.catch(() => {});
    }
  }

  /**
   * Apply one change to the server copy: flush game edits first (so a dismiss
   * cannot overwrite them), PUT only the changed buckets, then force a sync so
   * the next `Data.lua` carries the change to the game.
   */
  private async mutatePersonal(
    build: (buckets: PersonalBuckets, nowMs: number) => PersonalBuckets | null,
  ): Promise<AddonSyncResponse<PersonalEditsView>> {
    const client = CloudClient.getInstance();
    if (!this.serverPersonal || client.signInSnapshot().state !== 'connected') {
      return {
        ok: false,
        error: 'Sign in to the guild server to change your personal edits.',
      };
    }
    await this.settlePersonalScans();
    await this.scanSavedVariablesPersonal();
    await this.settlePersonalScans();
    const known = this.serverPersonal;
    if (!known) {
      return {
        ok: false,
        error: 'Sign in to the guild server to change your personal edits.',
      };
    }
    if (this.personalScanInFlight) {
      return {
        ok: false,
        error: 'Still saving your last change. Try again in a moment.',
      };
    }
    this.personalScanInFlight = true;
    const session = this.personalSession;
    try {
      const change = build(known.buckets, Date.now());
      if (!change) return { ok: true, data: this.personalView() };
      const res = await client.addonPersonalRequest('put', { buckets: change });
      if (this.personalSession !== session) {
        return {
          ok: false,
          error: 'You signed out while saving. Nothing changed on this PC.',
        };
      }
      const data = (res.data ?? {}) as {
        error?: unknown;
        personal?: { owner?: unknown; buckets?: unknown };
      };
      if (res.status === 413) {
        return {
          ok: false,
          error:
            typeof data.error === 'string' && data.error
              ? data.error
              : 'Your personal edits are too large to sync.',
        };
      }
      if (res.status === 403 || res.status === 404) {
        this.lastEtag = null;
        this.clearServerPersonal();
        return {
          ok: false,
          error: "This guild server isn't sending personal edits yet.",
        };
      }
      if (res.status < 200 || res.status >= 300) {
        return {
          ok: false,
          error: `Couldn't save your change (HTTP ${res.status}).`,
        };
      }
      this.applyPersonalAnswer(data.personal, change);
      this.syncNow(true).catch(() => {});
      return { ok: true, data: this.personalView() };
    } catch (error) {
      return {
        ok: false,
        error: `Couldn't save your change: ${describeError(error)}`,
      };
    } finally {
      this.personalScanInFlight = false;
      if (this.pendingPersonalScan) {
        this.pendingPersonalScan = false;
        if (this.started) this.scanSavedVariablesPersonal().catch(() => {});
      }
    }
  }

  private setPersonalStatus(
    patch: Partial<NonNullable<AddonSyncStatus['personal']>>,
  ): void {
    this.updateStatus({
      personal: { ...this.status.personal, ...patch },
    });
  }

  /** IPC entry point for the `addonSync` channel. */
  public async handle(
    request: AddonSyncRequest | undefined,
  ): Promise<
    AddonSyncResponse<AddonSyncStatus | { opened: boolean } | PersonalEditsView>
  > {
    if (!request || typeof request !== 'object') {
      return { ok: false, error: 'Invalid addonSync request' };
    }

    switch (request.action) {
      case 'status': {
        const current = await this.refreshEnvironment();
        return { ok: true, data: current };
      }

      case 'personalEdits':
        return { ok: true, data: this.personalView() };

      case 'personalDismiss':
        return this.mutatePersonal((b, now) =>
          dismissEdit(
            b,
            request.key,
            { reminderId: request.reminderId, customId: request.customId },
            now,
          ),
        );

      case 'personalClearBoss':
        return this.mutatePersonal((b, now) => clearBoss(b, request.key, now));

      case 'personalClearPastes':
        return this.mutatePersonal((b, now) => clearPastes(b, now));

      case 'syncNow': {
        const next = await this.syncNow(Boolean(request.force));
        return { ok: true, data: next };
      }

      case 'installAddons': {
        try {
          const next = await this.installAddons(Boolean(request.repair));
          return { ok: true, data: next };
        } catch (error) {
          return { ok: false, error: describeError(error) };
        }
      }

      case 'uninstallAddons': {
        try {
          const next = await this.uninstallAddons();
          return { ok: true, data: next };
        } catch (error) {
          return { ok: false, error: describeError(error) };
        }
      }

      case 'removeProbe': {
        try {
          return { ok: true, data: await this.removeProbe() };
        } catch (error) {
          return { ok: false, error: describeError(error) };
        }
      }

      case 'setConfig': {
        if (typeof request.autoSync === 'boolean') {
          this.cfg.set('addonAutoSync', request.autoSync);
          if (!request.autoSync) {
            this.updateStatus({ autoSync: false });
            this.clearTransientTimers();
            // Their choice from here on: finishing an install keeps it off.
            if (this.unfinishedInstall) this.unfinishedInstall.autoSync = true;
            if (!this.pendingManual) {
              this.pendingResync = false;
              this.pendingForce = false;
            }
          }
        }
        if (typeof request.wowRetailPath === 'string') {
          this.cfg.set('wowRetailPath', request.wowRetailPath.trim());
          this.lastResolvedInputs = null;
          this.lastResolvedResult = null;
          this.lastEtag = null;
        }
        const refreshed = await this.refreshEnvironment();
        if (
          refreshed.autoSync &&
          refreshed.wowRetailPath &&
          CloudClient.getInstance().signInSnapshot().state === 'connected'
        ) {
          const synced = await this.syncNow(true);
          return { ok: true, data: synced };
        }
        return { ok: true, data: refreshed };
      }

      case 'openAddonsDir': {
        const { addonsDir } = this.status;
        if (!addonsDir) {
          return { ok: false, error: 'WoW _retail_ folder is not configured' };
        }
        try {
          await fs.promises.mkdir(addonsDir, { recursive: true });
          const errMsg = await shell.openPath(addonsDir);
          if (errMsg) return { ok: false, error: errMsg };
          return { ok: true, data: { opened: true } };
        } catch (error) {
          return { ok: false, error: describeError(error) };
        }
      }

      case 'checkAddonUpdate': {
        return { ok: true, data: await this.checkAddonUpdate() };
      }

      default:
        return { ok: false, error: 'Unknown addonSync action' };
    }
  }
}
