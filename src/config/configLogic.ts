/**
 * [RoomFortyRecorder] Settings store safety (audit M13). Pure: no Electron
 * or file imports, so Jest can test all of it.
 *
 * electron-store is NOT given the schema on purpose: it throws on any saved
 * value that breaks a rule, which would stop the app from starting. Instead:
 * - `sanitizeValue` checks one value: converts safe cases (a number saved as
 *   text), clamps out-of-range numbers, and otherwise says it's unusable.
 *   It never rounds: overlay scale and positions are fractional.
 * - `planStartup` runs pending migrations, then fixes or drops bad values and
 *   retired keys (unknown keys are kept), and returns the new store plus a
 *   list of changes to log. ConfigService backs up the file before writing.
 */

export type SchemaType = 'string' | 'boolean' | 'integer' | 'number' | 'array';

export type SchemaEntry = {
  type: SchemaType | string;
  default: unknown;
  minimum?: number;
  maximum?: number;
};

export type Schema = Record<string, SchemaEntry>;

export type ConfigObject = Record<string, unknown>;

/** Bump with every new migration, to that migration's version. */
export const CONFIG_VERSION = 1;

/** Store key holding the version of the last migration that ran. */
export const CONFIG_VERSION_KEY = 'configVersion';

export type Migration = {
  /** Runs when the store's configVersion is below this. 2, 3, … in order. */
  version: number;
  name: string;
  /** Changes `cfg` in place (it's a copy). May throw; nothing is lost then. */
  run: (cfg: ConfigObject) => void;
};

/**
 * Migrations, oldest first. To rename a key: add the new key to the schema,
 * add a migration that calls `renameKey`, add the old key to RETIRED_KEYS,
 * and set CONFIG_VERSION to the migration's version. Never edit or remove a
 * migration that has shipped.
 *
 * Version 1 is the baseline (1.9.171): it has no steps and only marks the
 * store as checked.
 */
export const MIGRATIONS: readonly Migration[] = [];

/**
 * Keys that have left the schema and may be deleted from the store. A key
 * removed from the schema must be listed here (a test checks), so a rename
 * can't drop a setting without a migration having moved it first.
 */
export const RETIRED_KEYS: readonly string[] = [];

/** Move a value from `from` to `to`, unless `to` already has one. */
export const renameKey = (cfg: ConfigObject, from: string, to: string) => {
  if (!(from in cfg)) return;
  if (!(to in cfg)) cfg[to] = cfg[from];
  delete cfg[from];
};

export type SanitizeResult =
  | { ok: true; value: unknown; fixed?: string }
  | { ok: false; reason: string };

const describe = (value: unknown): string => {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'a list';
  return `a ${typeof value}`;
};

const toNumber = (value: unknown): number | undefined => {
  if (typeof value === 'number')
    return Number.isFinite(value) ? value : undefined;
  // Plain decimal text only ("30", "-1", "0.5"), not "0x1F" or "1e3".
  if (typeof value === 'string' && /^-?\d+(\.\d+)?$/.test(value.trim())) {
    return Number(value.trim());
  }
  return undefined;
};

/**
 * Check one value against its schema entry. `fixed` says what was changed
 * when the value is usable only after a change.
 */
export const sanitizeValue = (
  entry: SchemaEntry,
  value: unknown,
): SanitizeResult => {
  switch (entry.type) {
    case 'string':
      if (typeof value === 'string') return { ok: true, value };
      if (typeof value === 'number' && Number.isFinite(value)) {
        return { ok: true, value: String(value), fixed: 'was a number' };
      }
      return { ok: false, reason: `expected text, got ${describe(value)}` };

    case 'boolean':
      if (typeof value === 'boolean') return { ok: true, value };
      if (value === 'true' || value === 'false') {
        return { ok: true, value: value === 'true', fixed: 'was text' };
      }
      return { ok: false, reason: `expected on/off, got ${describe(value)}` };

    case 'integer':
    case 'number': {
      // 'integer' is not rounded: a rounded overlay scale moves the overlay.
      let n = toNumber(value);
      if (n === undefined) {
        return {
          ok: false,
          reason: `expected a number, got ${describe(value)}`,
        };
      }
      const notes: string[] = [];
      if (typeof value !== 'number') notes.push('was text');
      if (entry.minimum !== undefined && n < entry.minimum) {
        n = entry.minimum;
        notes.push(`below the minimum ${entry.minimum}`);
      }
      if (entry.maximum !== undefined && n > entry.maximum) {
        n = entry.maximum;
        notes.push(`above the maximum ${entry.maximum}`);
      }
      return notes.length
        ? { ok: true, value: n, fixed: notes.join(', ') }
        : { ok: true, value: n };
    }

    case 'array':
      if (Array.isArray(value)) return { ok: true, value };
      return { ok: false, reason: `expected a list, got ${describe(value)}` };

    default:
      // Unknown schema type: leave the value alone rather than guess.
      return { ok: true, value };
  }
};

/** What a read returns: the saved value if usable, else the default. */
export const readValue = (entry: SchemaEntry, stored: unknown): unknown => {
  if (stored === null || stored === undefined) return entry.default;
  const result = sanitizeValue(entry, stored);
  return result.ok ? result.value : entry.default;
};

export type ConfigChange = {
  key: string;
  /** undefined: the key wasn't in the store. */
  from: unknown;
  /** undefined: the key is removed (reads then use the default). */
  to: unknown;
  reason: string;
};

export type StartupPlan = {
  next: ConfigObject;
  changes: ConfigChange[];
  fromVersion: number;
  toVersion: number;
  /** The store was written by a newer app: nothing was migrated or dropped. */
  newerStore: boolean;
  /** A migration threw; its version and later ones were not applied. */
  migrationError?: { version: number; name: string; message: string };
};

const clone = (cfg: ConfigObject): ConfigObject =>
  JSON.parse(JSON.stringify(cfg)) as ConfigObject;

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

type PlanOptions = {
  currentVersion?: number;
  migrations?: readonly Migration[];
  retiredKeys?: readonly string[];
};

/**
 * Work out what the store should look like after this start. Never throws.
 * Keys that are simply missing stay missing (reads use the default), so a
 * changed default still reaches everyone who never set the value.
 */
export const planStartup = (
  stored: ConfigObject,
  schema: Schema,
  options: PlanOptions = {},
): StartupPlan => {
  const currentVersion = options.currentVersion ?? CONFIG_VERSION;
  const migrations = options.migrations ?? MIGRATIONS;
  const retired = options.retiredKeys ?? RETIRED_KEYS;

  const before = clone(stored);
  let next = clone(stored);
  const reasons = new Map<string, string>();

  const rawVersion = toNumber(before[CONFIG_VERSION_KEY]);
  const fromVersion =
    rawVersion !== undefined && rawVersion >= 0 ? Math.floor(rawVersion) : 0;
  const newerStore = fromVersion > currentVersion;
  let toVersion = fromVersion;
  let migrationError: StartupPlan['migrationError'];

  if (!newerStore) {
    const pending = [...migrations]
      .filter((m) => m.version > fromVersion && m.version <= currentVersion)
      .sort((a, b) => a.version - b.version);

    for (const migration of pending) {
      const attempt = clone(next);
      try {
        migration.run(attempt);
      } catch (error) {
        migrationError = {
          version: migration.version,
          name: migration.name,
          message: error instanceof Error ? error.message : String(error),
        };
        break;
      }
      Object.keys({ ...next, ...attempt }).forEach((key) => {
        if (!same(next[key], attempt[key]) && !reasons.has(key)) {
          reasons.set(
            key,
            `migration ${migration.version} (${migration.name})`,
          );
        }
      });
      next = attempt;
      toVersion = migration.version;
    }

    // No error: every step up to the current version is done (including
    // versions that have no migration, like the baseline).
    if (!migrationError) toVersion = currentVersion;
  }

  // A store from a newer app may use a key differently than we know; leave
  // it untouched (reads still fall back to the default per value).
  Object.keys(newerStore ? {} : next).forEach((key) => {
    if (key === CONFIG_VERSION_KEY) return;
    const entry = schema[key];

    if (!entry) {
      // Left the schema. Drop it only if it's known to be retired and this
      // store isn't from a newer app (whose keys we don't know). Anything
      // else stays: dropping an unknown key is how settings get lost.
      if (retired.includes(key) && !migrationError) {
        delete next[key];
        if (!reasons.has(key)) reasons.set(key, 'retired setting');
      }
      return;
    }

    const value = next[key];
    if (value === null || value === undefined) {
      delete next[key];
      if (!reasons.has(key)) reasons.set(key, 'empty value');
      return;
    }

    const result = sanitizeValue(entry, value);
    if (!result.ok) {
      delete next[key];
      if (!reasons.has(key))
        reasons.set(key, `${result.reason}; using the default`);
    } else if (result.fixed) {
      next[key] = result.value;
      if (!reasons.has(key)) reasons.set(key, result.fixed);
    }
  });

  if (!newerStore && toVersion !== fromVersion) {
    next[CONFIG_VERSION_KEY] = toVersion;
  }

  const changes: ConfigChange[] = [];
  Object.keys({ ...before, ...next }).forEach((key) => {
    if (key === CONFIG_VERSION_KEY) return;
    if (same(before[key], next[key])) return;
    changes.push({
      key,
      from: before[key],
      to: next[key],
      reason: reasons.get(key) ?? 'changed',
    });
  });

  return { next, changes, fromVersion, toVersion, newerStore, migrationError };
};

/** Whether the plan changes anything on disk. */
export const planWrites = (plan: StartupPlan): boolean =>
  plan.changes.length > 0 || plan.toVersion !== plan.fromVersion;

/** Backup file name beside the store, one per app version. */
export const backupFileName = (storeName: string, appVersion: string) =>
  `${storeName}.backup-${appVersion.replace(/[^0-9A-Za-z.-]/g, '_')}.json`;

/** How many settings backups to keep (newest first). */
export const BACKUPS_KEPT = 3;

/** What goes in a backup: the store without secret keys. */
export const backupContent = (
  stored: ConfigObject,
  isSecret: (key: string) => boolean,
): ConfigObject =>
  Object.fromEntries(Object.entries(stored).filter(([key]) => !isSecret(key)));

/** Whether a file name in the store's folder is one of its backups. */
export const isBackupName = (storeName: string, name: string): boolean =>
  name.startsWith(`${storeName}.backup-`) && name.endsWith('.json');

/**
 * Backups to delete: those beyond the newest `keep`, by modified time.
 * `files` are names in the store's folder; others are ignored.
 */
export const backupsToPrune = (
  storeName: string,
  files: { name: string; mtimeMs: number }[],
  keep = BACKUPS_KEPT,
): string[] =>
  files
    .filter((f) => isBackupName(storeName, f.name))
    .sort((a, b) => b.mtimeMs - a.mtimeMs)
    .slice(keep)
    .map((f) => f.name);

/**
 * A write the settings page should hear about (the page keeps what the user
 * typed until told otherwise). `refused`: the value was unusable and the old
 * one stays.
 */
export type ConfigCorrection = {
  key: string;
  /** What is stored now (what the page should show). */
  value: unknown;
  /** What the page asked to store (the toast compares it with the limits). */
  requested?: unknown;
  refused: boolean;
};

/**
 * What to tell the renderer after a write: null when the stored value is
 * exactly what it asked for, else the stored value. A converted value ("30"
 * saved as 30) counts, so the page's state gets the right type.
 */
export const correctionAfterWrite = (
  key: string,
  requested: unknown,
  stored: unknown,
  refused: boolean,
): ConfigCorrection | null =>
  !refused && same(requested, stored)
    ? null
    : { key, value: stored, requested, refused };

/** Reads a `configCorrected` message from the main process; null if malformed. */
export const parseCorrection = (payload: unknown): ConfigCorrection | null => {
  if (typeof payload !== 'object' || payload === null) return null;
  const { key, value, requested, refused } = payload as Record<string, unknown>;
  if (typeof key !== 'string' || !key) return null;
  return { key, value, requested, refused: refused === true };
};

/**
 * The page's settings with one corrected value put in. Returns the same
 * object when nothing differs (so React doesn't re-render), and ignores a
 * key the page doesn't hold.
 */
export const applyCorrection = <T extends object>(
  config: T,
  correction: ConfigCorrection,
): T => {
  if (!(correction.key in config)) return config;
  const current = (config as Record<string, unknown>)[correction.key];
  if (same(current, correction.value)) return config;
  return { ...config, [correction.key]: correction.value };
};

/**
 * A short plain sentence for a correction worth a toast: a number held at
 * its limit, or a value that couldn't be used. Null for quiet fixes (text
 * saved as a number) and for values too long to show.
 */
export const correctionNote = (
  entry: SchemaEntry | undefined,
  correction: ConfigCorrection,
): string | null => {
  const { value, refused } = correction;
  if (!refused) {
    if (typeof value !== 'number' || !entry) return null;
    // Only a real clamp: the requested number was beyond the limit ("10000"
    // converted to 10000 is a quiet fix).
    const asked = Number(correction.requested);
    if (
      entry.maximum !== undefined &&
      value === entry.maximum &&
      asked > entry.maximum
    ) {
      return `Set to ${value}, the most allowed`;
    }
    if (
      entry.minimum !== undefined &&
      value === entry.minimum &&
      asked < entry.minimum
    ) {
      return `Set to ${value}, the least allowed`;
    }
    return null;
  }
  const shown =
    typeof value === 'number' || typeof value === 'boolean'
      ? String(value)
      : typeof value === 'string' && value.length > 0 && value.length <= 40
        ? value
        : null;
  return shown === null
    ? "That value can't be used; the old one is kept"
    : `That value can't be used; kept ${shown}`;
};

/** One log line per change; `mask` hides secret values. */
export const describeChanges = (
  changes: ConfigChange[],
  mask: (key: string) => boolean,
): string[] =>
  changes.map((c) => {
    const show = (v: unknown) => {
      if (v === undefined) return '(unset)';
      if (mask(c.key)) return '**********';
      const text = JSON.stringify(v);
      return text.length > 120 ? `${text.slice(0, 117)}...` : text;
    };
    return `${c.key}: ${show(c.from)} -> ${show(c.to)} (${c.reason})`;
  });
