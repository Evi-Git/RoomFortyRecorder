/**
 * [RoomFortyRecorder] Wave 6 (PR 2): Electron main-process companion bridge
 * between the guild server (`GET /api/guild/:guild/addon/bundle`), bundled
 * `assets/addon/` Lua modules, `<WoW>/_retail_/Interface/AddOns/RoomForty_Data/Data.lua`,
 * and read-only `<WoW>/_retail_/WTF/Account/<acct>/SavedVariables/RoomForty.lua`.
 */
import axios from 'axios';
import { shell } from 'electron';
import fs from 'fs';
import ConfigService from 'config/ConfigService';
import CloudClient from 'storage/CloudClient';
import {
  ensureDataToc,
  inspectManagedAddons,
  installBundledAddons,
  readBundledManifest,
  readInstalledDataHash,
  readInstalledManifest,
  removeProbeAddon,
  uninstallManagedAddons,
  writeDataAddon,
  writeDataStub,
  type InstallResult,
} from './addon/addonInstaller';
import { extractLootAwards, parseSavedVariables } from './addon/luaFormat';
import type {
  AddonBundle,
  AddonSyncRequest,
  AddonSyncResponse,
  AddonSyncStatus,
  SavedVariablesAward,
} from './addon/types';
import {
  addonsDirOf,
  findSavedVariablesLocations,
  resolveWowRetailDir,
  type ResolvedWowDir,
  type SavedVariablesLocation,
} from './addon/wowPath';
import { shouldResyncForLiveEvent } from './addon/resyncFilter';
import LiveEvents from './LiveEvents';
import { send } from './main';
import { getAssetPath } from './util';

const SSE_DEBOUNCE_MS = 2_500;
const SV_DEBOUNCE_MS = 1_500;
const SAFETY_POLL_MS = 30 * 60 * 1000;
const MAX_INGESTED_IDS = 5_000;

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

  private unsubscribeLive: (() => void) | null = null;

  private unsubscribeLiveStatus: (() => void) | null = null;

  private sseTimer: ReturnType<typeof setTimeout> | null = null;

  private svTimer: ReturnType<typeof setTimeout> | null = null;

  private safetyTimer: ReturnType<typeof setInterval> | null = null;

  private svWatchers: fs.FSWatcher[] = [];

  private svLocations: SavedVariablesLocation[] = [];

  private watchersArmed = false;

  private watchedRetailDir: string | null = null;

  private lastAddonsDir: string | null = null;

  private lastResolvedInputs: {
    override: string;
    retailLogPath: string;
  } | null = null;

  private lastResolvedResult: ResolvedWowDir | null = null;

  private lastEtag: string | null = null;

  private hadLiveOpen = false;

  private lastLiveConnectionId: string | null = null;

  private inFlight: Promise<AddonSyncStatus> | null = null;

  private pendingResync = false;

  private pendingForce = false;

  private pendingManual = false;

  /** Only enabled once the server bundle confirms `loot.scope === 'guild'` (lootEdit). */
  private canImportAwards = false;

  private serverSupportsBundle = true;

  private ingestedAwardIds = new Set<string>();

  private status: AddonSyncStatus;

  private constructor() {
    this.status = this.buildInitialStatus();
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

    let state: AddonSyncStatus['state'] = 'signedOut';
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
      bundleHash: null,
      lastSyncedAt: null,
      planCount: 0,
      syncedPlanIds: [],
      accountsCount: locations.length,
      lastAwardImportAt: null,
      importedAwardsCount: 0,
      error: null,
    };
  }

  private bundledRoot(): string {
    return getAssetPath('addon');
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

    const client = CloudClient.getInstance();
    this.refreshEnvironment().catch((err) => {
      console.warn('[WowAddonSync] Initial inspect failed:', String(err));
    });

    client.onSignInChange((next) => {
      if (next.state === 'connected') {
        this.canImportAwards = false;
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
        this.lastEtag = null;
        this.canImportAwards = false;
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

    if (client.signInSnapshot().state === 'connected' && this.status.autoSync) {
      this.syncNow(false, true).catch(() => {});
    }
  }

  /** Stop all timers and filesystem watchers cleanly on app shutdown. */
  public stop(): void {
    this.started = false;
    this.clearTransientTimers();
    if (this.safetyTimer) {
      clearInterval(this.safetyTimer);
      this.safetyTimer = null;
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

  /** Re-resolve WoW paths (e.g. after `retailLogPath` or override changes). */
  public async refreshEnvironment(): Promise<AddonSyncStatus> {
    const autoSync = Boolean(this.cfg.get<boolean>('addonAutoSync'));
    const override = String(this.cfg.get<string>('wowRetailPath') ?? '');
    const retailLogPath = String(this.cfg.get<string>('retailLogPath') ?? '');
    const resolved = this.resolveRetailDirCached(override, retailLogPath);
    const addonsDir = resolved.dir ? addonsDirOf(resolved.dir) : null;

    if (addonsDir !== this.lastAddonsDir) {
      this.lastAddonsDir = addonsDir;
      this.lastEtag = null;
    }

    if (!this.watchersArmed || resolved.dir !== this.watchedRetailDir) {
      this.armSavedVariablesWatchers(resolved.dir);
    }

    const [bundled, installed, dataHash] = await Promise.all([
      readBundledManifest(this.bundledRoot()).catch(() => null),
      addonsDir ? readInstalledManifest(addonsDir) : Promise.resolve(null),
      addonsDir ? readInstalledDataHash(addonsDir) : Promise.resolve(null),
    ]);
    const addons = await inspectManagedAddons(this.bundledRoot(), addonsDir, {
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
    const hasAddon = bundled !== null || installed !== null;
    let nextState = this.status.state;
    if (!resolved.dir) {
      nextState = 'noWowPath';
    } else if (!autoSync && this.status.state !== 'synced') {
      nextState = 'disabled';
    } else if (!connected) {
      nextState = 'signedOut';
    } else if (!hasAddon) {
      nextState = 'standby';
    } else if (
      nextState === 'noWowPath' ||
      nextState === 'disabled' ||
      nextState === 'standby'
    ) {
      nextState = dataHash ? 'synced' : 'signedOut';
    }

    return this.updateStatus({
      state: nextState,
      autoSync,
      wowRetailPath: resolved.dir,
      wowRetailPathOverride: override,
      wowRetailPathOverrideInvalid: resolved.overrideInvalid,
      wowPathSource: resolved.source,
      addonsDir,
      bundledVersion: bundled?.version ?? null,
      installedVersion: installed?.version ?? null,
      addonUpToDate,
      addons,
      bundleHash: dataHash,
      syncedPlanIds:
        nextState === 'synced' || nextState === 'syncing'
          ? this.status.syncedPlanIds
          : [],
      planCount:
        nextState === 'synced' || nextState === 'syncing'
          ? this.status.planCount
          : 0,
      accountsCount: this.svLocations.length,
      error: resolved.dir ? this.status.error : null,
    });
  }

  private armSavedVariablesWatchers(retailDir: string | null): void {
    this.closeWatchers();
    this.watchersArmed = true;
    this.watchedRetailDir = retailDir;
    this.svLocations = retailDir ? findSavedVariablesLocations(retailDir) : [];

    for (const loc of this.svLocations) {
      try {
        const watcher = fs.watch(loc.dir, (_eventType, filename) => {
          if (!filename || String(filename).toLowerCase() === 'roomforty.lua') {
            this.scheduleSavedVariablesScan();
          }
        });
        watcher.on('error', (err) => {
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
    if (!this.canImportAwards || !this.status.autoSync) return;
    if (this.svTimer) clearTimeout(this.svTimer);
    this.svTimer = setTimeout(() => {
      this.svTimer = null;
      this.scanSavedVariablesAwards().catch((err) => {
        console.warn('[WowAddonSync] SavedVariables scan failed:', String(err));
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
    opts: { automatic?: boolean; installResult?: InstallResult } = {},
  ): Promise<AddonSyncStatus> {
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
      return this.updateStatus({ state: 'signedOut', error: null });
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

    this.updateStatus({ state: 'syncing', error: null });

    try {
      const installRes =
        opts.installResult ??
        (await installBundledAddons(this.bundledRoot(), addonsDir));

      // Do not create an orphan RoomForty_Data addon before the bundled RoomForty
      // addon exists (or is already installed).
      if (!installRes.bundledVersion && !installRes.installedVersion) {
        this.lastEtag = null;
        this.canImportAwards = false;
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
          installRes.bundledVersion ?? installRes.installedVersion ?? '1.0.0',
        interfaceVersion: installRes.interfaceVersion ?? undefined,
      };

      if (force) {
        this.lastEtag = null;
        this.serverSupportsBundle = true;
      }

      // Only send If-None-Match when Data.lua + TOC are actually on disk and match.
      if (this.lastEtag) {
        const diskHash = await readInstalledDataHash(addonsDir);
        const expected = unquoteEtag(this.lastEtag);
        if (!diskHash || !expected || diskHash !== expected) {
          this.lastEtag = null;
        }
      }

      let bundleRes = await client.addonBundleRequest(this.lastEtag);

      if (bundleRes.status === 404) {
        this.serverSupportsBundle = false;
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
        const addons = await inspectManagedAddons(
          this.bundledRoot(),
          addonsDir,
        ).catch(() => this.status.addons);
        return this.updateStatus({
          state: 'serverUnsupported',
          installedVersion: installRes.installedVersion,
          bundledVersion: installRes.bundledVersion,
          addonUpToDate: installRes.upToDate,
          addons,
          error: null,
        });
      }

      this.serverSupportsBundle = true;

      if (bundleRes.status === 304) {
        const diskHash = await readInstalledDataHash(addonsDir);
        const expected = unquoteEtag(this.lastEtag);
        if (diskHash && expected && diskHash === expected) {
          await ensureDataToc(addonsDir, tocOpts);
          if (this.canImportAwards && this.svLocations.length > 0) {
            this.scheduleSavedVariablesScan();
          }
          const addons = await inspectManagedAddons(
            this.bundledRoot(),
            addonsDir,
          ).catch(() => this.status.addons);
          return this.updateStatus({
            state: 'synced',
            installedVersion: installRes.installedVersion,
            bundledVersion: installRes.bundledVersion,
            addonUpToDate: installRes.upToDate,
            addons,
            bundleHash: diskHash,
            lastSyncedAt: Date.now(),
            error: null,
          });
        }
        // Disk file disappeared or hash drifted while 304 was in flight: refetch full bundle.
        this.lastEtag = null;
        bundleRes = await client.addonBundleRequest(null);
      }

      if (bundleRes.status !== 200 || !isBundlePayload(bundleRes.data)) {
        throw new Error('Unexpected addon bundle response from guild server');
      }

      const bundle = bundleRes.data;
      const writeRes = await writeDataAddon(addonsDir, bundle, tocOpts);

      this.lastEtag = bundleRes.etag ?? `"${writeRes.bundleHash}"`;
      const syncedPlanIds = extractPlanIds(bundle);
      const planCount = Array.isArray(bundle.plans) ? bundle.plans.length : 0;

      // Only officers/MLs (`loot.scope === 'guild'`) should scan and upload SavedVariables awards.
      const lootScope = extractLootScope(bundle);
      this.canImportAwards = lootScope === 'guild';
      if (this.canImportAwards && this.svLocations.length > 0) {
        this.scheduleSavedVariablesScan();
      }

      if (writeRes.written || installRes.updatedFiles > 0) {
        console.info(
          `[WowAddonSync] Synced Data.lua (${planCount} plans, hash ${writeRes.bundleHash.slice(0, 8)}, addon files updated: ${installRes.updatedFiles})`,
        );
      }

      const addons = await inspectManagedAddons(
        this.bundledRoot(),
        addonsDir,
      ).catch(() => this.status.addons);

      return this.updateStatus({
        state: 'synced',
        installedVersion: installRes.installedVersion,
        bundledVersion: installRes.bundledVersion,
        addonUpToDate: installRes.upToDate,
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
      return this.updateStatus({
        state: 'error',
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
  public installAddons(repair = false): Promise<AddonSyncStatus> {
    const run = async (): Promise<AddonSyncStatus> => {
      while (this.inFlight) {
        await this.inFlight.catch(() => {});
      }
      const env = await this.refreshEnvironment();
      if (!env.wowRetailPath || !env.addonsDir) {
        throw new Error('WoW _retail_ folder is not configured');
      }

      const hadBundledInstalled =
        env.installedVersion !== null ||
        env.addons.some(
          (a) => a.kind === 'bundled' && a.state !== 'notInstalled',
        );

      const res = await installBundledAddons(
        this.bundledRoot(),
        env.addonsDir,
        { force: repair },
      );
      if (!res.bundledVersion) {
        throw new Error(
          'No bundled Room Forty addons are available in this build',
        );
      }

      // C4: Re-installing from a cleanly uninstalled/disabled state opts the
      // raider back into auto-sync so RoomForty_Data doesn't stay missing.
      if (!repair && !hadBundledInstalled && !env.autoSync) {
        this.cfg.set('addonAutoSync', true);
      }

      console.info(
        `[WowAddonSync] ${repair ? 'Repaired' : 'Installed'} RoomForty addons v${res.installedVersion} (${res.updatedFiles} updated, ${res.removedFiles} removed)`,
      );

      const refreshed = await this.refreshEnvironment();
      if (
        CloudClient.getInstance().signInSnapshot().state === 'connected' &&
        (refreshed.autoSync || !refreshed.bundleHash)
      ) {
        return this.performSync(false, { installResult: res });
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

      const res = await uninstallManagedAddons(
        this.bundledRoot(),
        env.addonsDir,
      );
      this.lastEtag = null;
      this.canImportAwards = false;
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
      const addons = await inspectManagedAddons(this.bundledRoot(), addonsDir);
      return this.updateStatus({ addons });
    });
  }

  /**
   * Read-only scan of all discovered `SavedVariables/RoomForty.lua` files for
   * newly recorded loot awards, forwarding them to `POST /loot/ledger/import`.
   */
  public async scanSavedVariablesAwards(): Promise<void> {
    if (!this.canImportAwards || !this.status.autoSync) return;
    const client = CloudClient.getInstance();
    if (client.signInSnapshot().state !== 'connected') return;

    const fresh: SavedVariablesAward[] = [];
    const batchSeen = new Set<string>();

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
    }

    if (fresh.length === 0) return;

    const MAX_AWARDS_PER_POST = 2_000;
    let totalImported = 0;

    try {
      for (let i = 0; i < fresh.length; i += MAX_AWARDS_PER_POST) {
        const batch = fresh.slice(i, i + MAX_AWARDS_PER_POST);
        await client.pullDeskRequest(
          'post',
          '/ledger/import',
          { source: 'toolkit', awards: batch },
          { area: 'loot', viewAsRole: null, timeout: 30000 },
        );

        for (const award of batch) {
          if (this.ingestedAwardIds.size >= MAX_INGESTED_IDS) {
            const oldest = this.ingestedAwardIds.values().next().value;
            if (oldest !== undefined) this.ingestedAwardIds.delete(oldest);
          }
          this.ingestedAwardIds.add(award.rfAwardId);
        }
        totalImported += batch.length;
      }

      console.info(
        `[WowAddonSync] Auto-imported ${totalImported} loot award(s) from SavedVariables`,
      );
      this.updateStatus({
        lastAwardImportAt: Date.now(),
        importedAwardsCount: this.status.importedAwardsCount + totalImported,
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

  /** IPC entry point for the `addonSync` channel. */
  public async handle(
    request: AddonSyncRequest | undefined,
  ): Promise<AddonSyncResponse<AddonSyncStatus | { opened: boolean }>> {
    if (!request || typeof request !== 'object') {
      return { ok: false, error: 'Invalid addonSync request' };
    }

    switch (request.action) {
      case 'status': {
        const current = await this.refreshEnvironment();
        return { ok: true, data: current };
      }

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

      default:
        return { ok: false, error: 'Unknown addonSync action' };
    }
  }
}
