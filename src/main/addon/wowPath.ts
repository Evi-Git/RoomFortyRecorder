/**
 * [RoomFortyRecorder] Wave 6: WoW `_retail_` directory discovery & read-only
 * `WTF/Account/<acct>/SavedVariables/RoomForty.lua` locator.
 * Pure filesystem helpers (injectable fs ops for unit testing on Linux).
 */
import fs from 'fs';
import path from 'path';
import type { WowPathSource } from './types';

const EXCLUDED_FLAVOURS =
  /(?:^|[/\\])_(?:ptr|xptr|beta|classic|classic_era|classic_beta|classic_ptr)_?(?:$|[/\\])/i;

const RETAIL_SEGMENT = /(?:^|[/\\])_retail_(?:$|[/\\])/i;

/** Default Battle.net Agent database location on Windows. */
export const DEFAULT_PRODUCT_DB_PATH =
  'C:\\ProgramData\\Battle.net\\Agent\\product.db';

/**
 * Normalize a user-supplied or log-derived path to `<WoW>/_retail_`.
 * Accepts:
 *   - `<WoW>/_retail_/Logs` (standard `retailLogPath`)
 *   - `<WoW>/_retail_/Interface/AddOns`
 *   - `<WoW>/_retail_`
 *   - `<WoW>` (only when `allowParentOfRetail` is true and `<WoW>/_retail_` exists)
 * Rejects PTR, Beta, and Classic paths.
 */
export const deriveRetailDirFromPath = (
  rawPath: string | null | undefined,
  opts: {
    existsSync?: (p: string) => boolean;
    allowParentOfRetail?: boolean;
  } = {},
): string | null => {
  if (!rawPath || typeof rawPath !== 'string') return null;
  const trimmed = rawPath.trim().replace(/[/\\]+$/, '');
  if (!trimmed) return null;
  if (EXCLUDED_FLAVOURS.test(trimmed)) return null;

  // Detect Windows-style drive/UNC paths even when running unit tests on Linux.
  const isWin = /^[A-Za-z]:[/\\]/.test(trimmed) || trimmed.startsWith('\\\\');
  const p = isWin ? path.win32 : path.posix;
  const normalized = p.normalize(trimmed);

  // If `_retail_` appears anywhere in the path, truncate right after `_retail_`.
  const match = /(?:^|[/\\])(_retail_)(?:$|[/\\])/i.exec(normalized);
  if (match && match.index !== undefined) {
    const endIdx =
      match.index +
      match[0].length -
      (match[0].endsWith('/') || match[0].endsWith('\\') ? 1 : 0);
    return normalized.slice(0, endIdx);
  }

  // If the user picked the top-level `World of Warcraft` folder, accept `<dir>/_retail_`
  // when it exists on disk.
  if (opts.allowParentOfRetail) {
    const candidate = p.join(normalized, '_retail_');
    const exists = opts.existsSync ?? fs.existsSync;
    if (exists(candidate)) return candidate;
  }

  return null;
};

/**
 * Extract candidate `_retail_` install roots from Battle.net's binary
 * `product.db` protobuf file. Excludes PTR, Beta, and Classic installs.
 */
export const parseProductDbRetailPaths = (buf: Buffer): string[] => {
  if (!Buffer.isBuffer(buf) || buf.length === 0) return [];
  // Scan ASCII/UTF-8 runs for Windows (`C:/...` or `C:\...`) paths mentioning
  // World of Warcraft or `_retail_`.
  const seen = new Set<string>();
  const results: string[] = [];

  // Extract printable ASCII runs without forbidden Windows path characters.
  const forbidden = new Set(['"', '<', '>', '|', '*', '?']);
  const runs: string[] = [];
  let start = -1;
  for (let i = 0; i <= buf.length; i += 1) {
    const b = i < buf.length ? buf[i] : 0;
    const ch = String.fromCharCode(b);
    const printable = b >= 0x20 && b <= 0x7e && !forbidden.has(ch);
    if (printable) {
      if (start === -1) start = i;
    } else if (start !== -1) {
      if (i - start >= 6) {
        runs.push(buf.subarray(start, i).toString('latin1'));
      }
      start = -1;
    }
  }

  const driveRe = /[A-Za-z]:[/\\].{3,220}/;
  for (const run of runs) {
    const match = driveRe.exec(run);
    if (!match) continue;
    const raw = match[0].replace(/[/\\]+$/, '');
    if (EXCLUDED_FLAVOURS.test(raw)) continue;

    let candidate: string | null = null;
    if (RETAIL_SEGMENT.test(raw)) {
      candidate = deriveRetailDirFromPath(raw);
    } else if (/world of warcraft/i.test(raw)) {
      const wowMatch = /^(.*?world of warcraft)(?:$|[/\\])/i.exec(raw);
      if (wowMatch) {
        candidate = path.win32.join(
          path.win32.normalize(wowMatch[1]),
          '_retail_',
        );
      }
    }

    if (!candidate) continue;
    const key = candidate.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      results.push(candidate);
    }
  }
  return results;
};

export type ResolveWowDirInput = {
  override?: string | null;
  retailLogPath?: string | null;
  productDbPath?: string | null;
  existsSync?: (p: string) => boolean;
  readFileSync?: (p: string) => Buffer;
};

export type ResolvedWowDir = {
  dir: string | null;
  source: WowPathSource;
  overrideInvalid: boolean;
};

/**
 * Resolve `<WoW>/_retail_` in priority order:
 * 1. Explicit user override (`wowRetailPath`)
 * 2. Derived from `retailLogPath` (`<WoW>/_retail_/Logs` -> `<WoW>/_retail_`)
 * 3. Battle.net `product.db` fallback (Windows)
 */
export const resolveWowRetailDir = (
  input: ResolveWowDirInput,
): ResolvedWowDir => {
  const existsSync = input.existsSync ?? fs.existsSync;
  const readFileSync = input.readFileSync ?? fs.readFileSync;

  const hasOverride =
    typeof input.override === 'string' && input.override.trim().length > 0;
  const fromOverride = deriveRetailDirFromPath(input.override, {
    existsSync,
    allowParentOfRetail: true,
  });
  if (fromOverride && existsSync(fromOverride)) {
    return { dir: fromOverride, source: 'override', overrideInvalid: false };
  }
  const overrideInvalid = hasOverride;

  const fromLog = deriveRetailDirFromPath(input.retailLogPath, {
    existsSync,
    allowParentOfRetail: false,
  });
  if (fromLog && existsSync(fromLog)) {
    return { dir: fromLog, source: 'retailLogPath', overrideInvalid };
  }

  const dbPath =
    input.productDbPath !== undefined
      ? input.productDbPath
      : process.platform === 'win32'
        ? DEFAULT_PRODUCT_DB_PATH
        : null;

  if (dbPath && existsSync(dbPath)) {
    try {
      const buf = readFileSync(dbPath);
      const candidates = parseProductDbRetailPaths(buf);
      for (const candidate of candidates) {
        if (existsSync(candidate)) {
          return { dir: candidate, source: 'productDb', overrideInvalid };
        }
      }
    } catch {
      // Unreadable product.db is non-fatal.
    }
  }

  return { dir: null, source: 'none', overrideInvalid };
};

export const addonsDirOf = (retailDir: string): string => {
  const isWin =
    /^[A-Za-z]:[/\\]/.test(retailDir) || retailDir.startsWith('\\\\');
  const p = isWin ? path.win32 : path.posix;
  return p.join(retailDir, 'Interface', 'AddOns');
};

export const wtfAccountDirOf = (retailDir: string): string => {
  const isWin =
    /^[A-Za-z]:[/\\]/.test(retailDir) || retailDir.startsWith('\\\\');
  const p = isWin ? path.win32 : path.posix;
  return p.join(retailDir, 'WTF', 'Account');
};

export type SavedVariablesLocation = {
  account: string;
  dir: string;
  file: string;
};

/**
 * Enumerate read-only `<retailDir>/WTF/Account/<acct>/SavedVariables/` folders
 * for the given SavedVariables filename (defaults to `RoomForty.lua`).
 * Never writes under `WTF/`.
 */
export const findSavedVariablesLocations = (
  retailDir: string,
  fileName = 'RoomForty.lua',
): SavedVariablesLocation[] => {
  const accountRoot = wtfAccountDirOf(retailDir);
  if (!fs.existsSync(accountRoot)) return [];

  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(accountRoot, { withFileTypes: true });
  } catch {
    return [];
  }

  const locations: SavedVariablesLocation[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    // Skip WoW's shared top-level `SavedVariables` folder (not an account).
    if (entry.name.toLowerCase() === 'savedvariables') continue;
    const svDir = path.join(accountRoot, entry.name, 'SavedVariables');
    if (fs.existsSync(svDir)) {
      locations.push({
        account: entry.name,
        dir: svDir,
        file: path.join(svDir, fileName),
      });
    }
  }
  return locations.sort((a, b) => a.account.localeCompare(b.account));
};
