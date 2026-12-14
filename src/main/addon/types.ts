/**
 * [RoomFortyRecorder] Wave 6: shared types for the Electron <-> WoW addon
 * companion bridge (PR 2). Pure TypeScript, no Electron imports, safe for
 * both main-process modules and renderer components/tests.
 */

export type WowPathSource = 'override' | 'retailLogPath' | 'productDb' | 'none';

export type AddonSyncState =
  | 'disabled'
  | 'noWowPath'
  | 'signedOut'
  | 'standby'
  | 'syncing'
  | 'synced'
  | 'serverUnsupported'
  | 'error';

/**
 * Snapshot pushed from the main process (`addonSyncState`) and returned by
 * `addonSync` IPC `{ action: 'status' | 'syncNow' | 'setConfig' }`.
 */
export type AddonSyncStatus = {
  state: AddonSyncState;
  autoSync: boolean;
  /** Resolved `<WoW>/_retail_` folder, or null if not found. */
  wowRetailPath: string | null;
  /** Manual override stored in config (empty string when auto-detecting). */
  wowRetailPathOverride: string;
  /** True when the user saved a non-empty override that isn't a valid `_retail_` folder. */
  wowRetailPathOverrideInvalid: boolean;
  wowPathSource: WowPathSource;
  /** `<wowRetailPath>/Interface/AddOns`, or null when no WoW path. */
  addonsDir: string | null;
  /** Version installed in `Interface/AddOns/RoomForty/.rf-manifest.json`. */
  installedVersion: string | null;
  /** Version bundled inside `assets/addon/manifest.json` (null until PR 3). */
  bundledVersion: string | null;
  addonUpToDate: boolean;
  /** Last written `RoomForty_Data` bundle hash (SHA-256). */
  bundleHash: string | null;
  /** Epoch ms of the last successful sync (or 304 check). */
  lastSyncedAt: number | null;
  /** Number of active boss plans included in the last synced bundle. */
  planCount: number;
  /** Plan doc IDs (`<encounterId>-<difficultyId>-<week>`) in the last synced bundle. */
  syncedPlanIds: string[];
  /** Number of WoW account folders found under `WTF/Account/`. */
  accountsCount: number;
  /** Epoch ms of the last successful auto-ingested loot award batch. */
  lastAwardImportAt: number | null;
  /** Count of loot awards ingested this session. */
  importedAwardsCount: number;
  /** Plain error message when `state === 'error'`, else null. */
  error: string | null;
};

/**
 * Payload returned by `GET /api/guild/:guild/addon/bundle` (PR 1).
 * Extra keys are preserved verbatim into `RoomForty_Data/Data.lua` so minor
 * server schema additions work without requiring an immediate app update.
 */
export type AddonBundle = {
  schemaVersion: number;
  bundleHash: string;
  generatedAt: number | string;
  guild?: string;
  week?: string;
  plans?: unknown[];
  bossTimelines?: Record<string, unknown>;
  roster?: Record<string, unknown>;
  loot?: Record<string, unknown>;
  timerOverrides?: Record<string, unknown>;
  [extra: string]: unknown;
};

/**
 * Bundled addon manifest at `assets/addon/manifest.json` (shipped in PR 3+).
 * Every key in `files` is a POSIX relative path under `Interface/AddOns/`,
 * e.g. `RoomForty/RoomForty.toc`, mapped to its lowercase hex SHA-256 digest.
 */
export type AddonManifest = {
  version: string;
  interfaceVersion?: string;
  files: Record<string, string>;
};

/**
 * Normalized loot award parsed from `WTF/Account/<acct>/SavedVariables/RoomForty.lua`
 * (`RoomFortyDB.lootAwards`) for auto-ingest into `POST /loot/ledger/import`
 * (`source: 'toolkit'`, see `docs/AddonSync.md`).
 */
export type SavedVariablesAward = {
  /** Matches `^[A-Za-z0-9_-]{8,61}$`; server stores row id `rf-<rfAwardId>`. */
  rfAwardId: string;
  /** Epoch milliseconds when the item was awarded. */
  at: number;
  /** Winner character as `Name-Realm`. */
  player: string;
  itemId: number;
  itemName?: string;
  ilvl?: number;
  encounterId?: number;
  /** 14 (Normal) | 15 (Heroic) | 16 (Mythic) | 17 (LFR). */
  difficultyId?: number;
  bossName?: string;
  instance?: string;
  response: string;
  responseId?: string;
  note?: string;
};

export type AddonSyncRequest =
  | { action: 'status' }
  | { action: 'syncNow'; force?: boolean }
  | {
      action: 'setConfig';
      autoSync?: boolean;
      wowRetailPath?: string;
    }
  | { action: 'openAddonsDir' };

export type AddonSyncResponse<T = AddonSyncStatus> =
  | { ok: true; data: T }
  | { ok: false; error: string };
