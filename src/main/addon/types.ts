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
  /** Signed in, but the guild server hasn't answered yet (or can't be reached). */
  | 'waiting'
  | 'standby'
  | 'syncing'
  | 'synced'
  | 'serverUnsupported'
  | 'error';

export type ManagedAddonState =
  | 'installed'
  | 'updateAvailable'
  | 'modified'
  | 'notInstalled';

/** Per-addon inspection row surfaced by the Settings Addon Manager. */
export type ManagedAddonInfo = {
  /** Folder name inside `Interface/AddOns/` (e.g. `RoomForty`, `RoomForty_Reminders`, `RoomForty_Data`). */
  id: string;
  /** Human-readable title parsed from the `.toc` (or fallback). */
  title: string;
  /** Short description parsed from `## Notes` (or fallback). */
  description: string;
  /**
   * `bundled` = shipped in `assets/addon/` (or the sound pack); `data` =
   * generated `RoomForty_Data` bridge; `probe` = leftover developer probe,
   * listed only so it can be removed.
   */
  kind: 'bundled' | 'data' | 'probe';
  state: ManagedAddonState;
  bundledVersion: string | null;
  installedVersion: string | null;
  /** Number of files tracked for this addon folder. */
  fileCount: number;
  /** Number of files missing or failing SHA-256 verification on disk. */
  driftedFiles: number;
};

/**
 * Snapshot pushed from the main process (`addonSyncState`) and returned by
 * `addonSync` IPC `{ action: 'status' | 'syncNow' | 'installAddons' | 'uninstallAddons' | 'removeProbe' | 'setConfig' }`.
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
  /** Per-addon install/version/integrity snapshot for the Addon Manager UI. */
  addons: ManagedAddonInfo[];
  /** False until the addon folders have been looked at for the first time. */
  inspected?: boolean;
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
  /** Personal reminder layer sync (SavedVariables -> server). */
  personal: PersonalSyncStatus;
  /** Plain error message when `state === 'error'`, else null. */
  error: string | null;
  /** Addon-only updates from `addon-v*` GitHub releases (see `addonUpdater.ts`). */
  addonUpdate: AddonUpdateStatus;
  /** Set when an install changed the addon version, so the app can say to /reload. */
  addonNotice: AddonUpdateNotice | null;
};

export type PersonalSyncStatus = {
  /** Epoch ms of the last successful upload, else null. */
  lastUploadAt: number | null;
  /** Buckets uploaded this session. */
  uploadedBuckets: number;
  /** Readable reason the last upload failed (e.g. the 512 KB limit), else null. */
  error: string | null;
};

export type AddonUpdateStatus = {
  /** Where the addon being installed comes from: built into the app, or downloaded. */
  source: 'app' | 'download';
  /** Version of the downloaded addon in use, when `source === 'download'`. */
  downloadedVersion: string | null;
  checking: boolean;
  /** Epoch ms of the last finished check. */
  lastCheckedAt: number | null;
  /** Plain reason the last check failed, else null. */
  error: string | null;
  /** Newest addon release needs a newer Toolkit than this one. */
  needsToolkit: { version: string; minToolkit: string } | null;
};

export type AddonUpdateNotice = {
  from: string | null;
  to: string;
  /** Files were added or removed, or a `.toc` changed: `/reload` isn't enough. */
  needsGameRestart: boolean;
  /** Epoch ms; a new value means a new notice. */
  at: number;
};

/** One guild aura rule as the bundle sends it (`docs/AuraRules.md`). */
export type AuraRule = {
  id: string;
  spellId: number;
  name: string;
  on: 'gain' | 'stack' | 'fade';
  unit: 'me' | 'cotank' | 'raid' | 'boss';
  /** Absent: only a picture. */
  sound?: string;
  /** A picture and what it goes by (`docs/AddonSync.md`, Pictures): both or neither. */
  show?: { as: 'icon' | 'bar' | 'text' | 'ring' | 'glow'; text?: string };
  look?: { maxDur?: number; dispel?: string; boss?: true };
  /** Absent: for everyone. */
  who?: string[];
  /** Difficulty ids; absent: all. */
  diffs?: number[];
  /** Seconds between two plays. */
  every?: number;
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
  /** Learned boss timer lengths, by `encounterId-difficultyId` (newer servers). */
  timerLengths?: Record<string, unknown>;
  /** Guild aura sounds and pictures, by `always` or encounter id (newer servers). */
  auraRules?: Record<string, AuraRule[]>;
  /** The caller's personal layer (absent on older servers). */
  personal?: { rev: number; owner: string; buckets: Record<string, unknown> };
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
  /** Oldest Toolkit version that can run this addon (`## X-RoomForty-MinToolkit`). */
  minToolkit?: string;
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

/** The parts of the `/loot/ledger/import` answer the Toolkit reads. */
export type LootImportAnswer = {
  /** Awards that were new to the ledger. */
  imported?: number;
  /** Undone ids the server recorded; an older server leaves this out. */
  undone?: string[];
};

export type AddonSyncRequest =
  | { action: 'status' }
  | { action: 'syncNow'; force?: boolean }
  | { action: 'installAddons'; repair?: boolean }
  | { action: 'uninstallAddons' }
  | { action: 'removeProbe' }
  | {
      action: 'setConfig';
      autoSync?: boolean;
      wowRetailPath?: string;
    }
  | { action: 'openAddonsDir' }
  | { action: 'checkAddonUpdate' }
  // Personal layer b: the "My personal edits" view. Each answers PersonalEditsView.
  | { action: 'personalEdits' }
  /** Drop one override (`reminderId`) or one custom entry (`customId`) from bucket `key`. */
  | {
      action: 'personalDismiss';
      key: string;
      reminderId?: string;
      customId?: string;
    }
  /** Tombstone bucket `key` (all overrides and custom entries for that boss). */
  | { action: 'personalClearBoss'; key: string }
  /** Remove every `source === 'paste'` custom entry from every bucket. */
  | { action: 'personalClearPastes' };

/** Fields a raider can set on one guild reminder (wire: `overrides[reminderId]`). */
export type PersonalOverrideFields = {
  hidden?: boolean;
  muted?: boolean;
  /** Seconds added to the reminder's time (negative = earlier). */
  offset?: number;
  countdown?: number;
  text?: string;
  /** `''` is no sound, not the plan's. */
  soundName?: string;
  ttsText?: string;
  spellId?: number;
  itemId?: number;
  /** `icontext`, `text`, `icon`, `bar` or `circle`. */
  displayType?: string;
  /** Has its own color. */
  colored?: boolean;
  /** Seconds it shows before its time. */
  duration?: number;
  ttsDisabled?: boolean;
  /** Seconds the voice or sound comes early. */
  ttsTimer?: number;
  glowUnits?: string[];
  /** Nobody's raid frame glows, whatever the plan says. */
  glowOff?: boolean;
  /** Plays on this spec only (its ID). */
  tag?: string;
};

/** One override, labelled from the boss's current plan in the last synced bundle. */
export type PersonalOverrideView = {
  /** `cd:<cdId>` or `note:<noteId>` (anything else: kind `other`). */
  reminderId: string;
  kind: 'cd' | 'note' | 'other';
  /**
   * Not in the boss's current plan ("your edit to a removed line"). Computed on
   * read, never stored. Always false when the boss has no plan in the bundle.
   */
  orphan: boolean;
  /** The plan line's own text (`cd.note` or `note.text`), else null (renderer falls back to the spell name). */
  label: string | null;
  /** The spell the line shows (a cooldown's `showSpellId` wins over its own). */
  spellId: number | null;
  /** The item the line shows instead of that spell. */
  itemId: number | null;
  /** A player's name: a cooldown's owner, or the row a note targets (`row:<id>`). Else null. */
  who: string | null;
  /**
   * A note for a group, not a player: its `NoteWho` token (`all` when unset,
   * `healer`, `class:PALADIN`, `spec:105`, `g1`…) for the renderer's `whoLabel`.
   * Null for cooldowns, row-targeted notes and orphans.
   */
  audience: string | null;
  /** Plan time in seconds: from the pull, or from phase start when `timer === 'phase'`. Null when orphaned. */
  t: number | null;
  timer: 'pull' | 'phase' | null;
  ph: number | null;
  fields: PersonalOverrideFields;
};

/** One added line, pasted note line or added reminder (wire: `custom[i]`). */
export type PersonalCustomView = {
  id: string;
  /** e.g. `line`, `reminder`. */
  kind: string;
  /** e.g. `paste` (Clear pastes removes these), `added`. */
  source: string;
  text: string | null;
  spellId: number | null;
  t: number | null;
  timer: 'pull' | 'phase' | null;
  ph: number | null;
  /** Epoch seconds the entry was made in game. */
  at: number;
  /** Turned off or silenced in game. */
  hidden?: boolean;
  muted?: boolean;
};

export type PersonalBossView = {
  /** `<encounterId>-<difficultyId>`; `0-16` = a pasted note with no EncounterID header. */
  key: string;
  encounterId: number;
  difficultyId: number;
  rev: number;
  /** The last synced bundle has a plan for this boss (this or next raid week). */
  hasPlan: boolean;
  overrides: PersonalOverrideView[];
  custom: PersonalCustomView[];
};

export type PersonalEditsView = {
  /** False when signed out, the server has no personal layer, or no bundle synced yet. */
  available: boolean;
  /** Bosses with at least one edit (tombstones left out), sorted by key. */
  bosses: PersonalBossView[];
  /** Custom entries with `source === 'paste'` across all bosses. */
  pasteCount: number;
  /** Epoch ms the server copy was last read or written, else null. */
  updatedAt: number | null;
  /**
   * With `available: false`: the last bundle this session synced had no
   * personal section (a server from before the personal layer). Unset while
   * signed out or before the first bundle.
   */
  unsupported?: boolean;
};

export type AddonSyncResponse<T = AddonSyncStatus> =
  | { ok: true; data: T }
  | { ok: false; error: string };
