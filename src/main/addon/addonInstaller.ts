/**
 * [RoomFortyRecorder] Wave 6: atomic addon installer (`assets/addon/` ->
 * `<WoW>/_retail_/Interface/AddOns/`) and `RoomForty_Data` generator.
 * Pure Node fs + crypto (no Electron imports) for full Linux unit testing.
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import semver from 'semver';
import { retryOperation } from '../fullLogCache';
import {
  DATA_STUB_MARKER,
  formatDataLua,
  formatDataStubLua,
  formatDataToc,
} from './luaFormat';
import type {
  AddonBundle,
  AddonManifest,
  ManagedAddonInfo,
  ManagedAddonState,
} from './types';

const INSTALLED_MANIFEST_REL = path.join('RoomForty', '.rf-manifest.json');
/**
 * There while an install is under way, and left behind by one that failed: the
 * versions on disk then describe a mix, not a newer addon.
 */
const INSTALLING_REL = path.join('RoomForty', '.rf-installing');
const CORE_TOC_REL = path.join('RoomForty', 'RoomForty.toc');
const DATA_ADDON_DIR = 'RoomForty_Data';
/** The sound pack (`soundPack.ts`); in no addon manifest. */
export const SOUND_PACK_DIR = 'RoomForty_Sounds';
const DATA_HASH_FILE = '.rf-bundle-hash';
/**
 * What this Toolkit wrote into `Data.lua`. A separate file: older Toolkits read
 * the whole of `.rf-bundle-hash` as the hash.
 */
const DATA_RECORD_FILE = '.rf-data-record';
/** Bump when `formatDataLua` changes, so every PC writes `Data.lua` again. */
const DATA_FORMAT = 1;
/** Developer-only API probe (never bundled); shouldn't stay on a raider's PC. */
const PROBE_ADDON_DIR = 'RoomForty_Probe';
const MANAGED_ADDON_FOLDER_RE = /^RoomForty(?:_[A-Za-z0-9]+)?$/;

let tmpSeq = 0;

export const sha256Hex = (data: Buffer | string): string =>
  crypto.createHash('sha256').update(data).digest('hex');

/**
 * Reject absolute paths, drive letters, null bytes, and `..` traversal in
 * manifest relative file paths.
 */
export const isSafeManifestPath = (relPath: string): boolean => {
  if (!relPath || typeof relPath !== 'string') return false;
  if (relPath.includes('\0')) return false;
  if (relPath.startsWith('/') || relPath.startsWith('\\')) return false;
  if (/^[A-Za-z]:/.test(relPath)) return false;
  const segments = relPath.split(/[/\\]/);
  if (segments.some((s) => s === '' || s === '.' || s === '..')) return false;
  return true;
};

export const assertInsideDir = (
  baseDir: string,
  targetPath: string,
): string => {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(targetPath);
  const rel = path.relative(resolvedBase, resolvedTarget);
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Refusing path outside target root: ${targetPath}`);
  }
  return resolvedTarget;
};

/**
 * Write a file atomically via a sibling `.rf-tmp-*` file + rename, so WoW
 * never reads a half-written `.lua` or `.toc` file on `/reload`.
 */
export const atomicWriteFile = async (
  targetPath: string,
  content: Buffer | string,
): Promise<void> => {
  const dir = path.dirname(targetPath);
  await fs.promises.mkdir(dir, { recursive: true });
  tmpSeq += 1;
  const tmpPath = path.join(
    dir,
    `.${path.basename(targetPath)}.rf-tmp-${process.pid}-${tmpSeq}`,
  );
  try {
    await fs.promises.writeFile(tmpPath, content);
    // Windows can refuse a rename for a moment (antivirus, WoW reading it).
    let lastError: unknown;
    const renamed = await retryOperation(async () => {
      try {
        await fs.promises.rename(tmpPath, targetPath);
      } catch (error) {
        lastError = error;
        throw error;
      }
    });
    if (!renamed) throw lastError;
  } catch (error) {
    await fs.promises.unlink(tmpPath).catch(() => {});
    throw error;
  }
};

export const readManifestJson = async (
  filePath: string,
): Promise<AddonManifest | null> => {
  try {
    const raw = await fs.promises.readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<AddonManifest>;
    if (
      !parsed ||
      typeof parsed.version !== 'string' ||
      !parsed.files ||
      typeof parsed.files !== 'object' ||
      Array.isArray(parsed.files)
    ) {
      return null;
    }
    const files: Record<string, string> = {};
    for (const [rel, hash] of Object.entries(parsed.files)) {
      if (!isSafeManifestPath(rel) || typeof hash !== 'string') {
        throw new Error(`Invalid manifest entry: ${rel}`);
      }
      files[rel] = hash.toLowerCase();
    }
    return {
      version: parsed.version,
      interfaceVersion:
        typeof parsed.interfaceVersion === 'string'
          ? parsed.interfaceVersion
          : undefined,
      ...(typeof parsed.minToolkit === 'string'
        ? { minToolkit: parsed.minToolkit }
        : {}),
      files,
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return null;
    throw error;
  }
};

export const readBundledManifest = async (
  bundledRoot: string,
): Promise<AddonManifest | null> =>
  readManifestJson(path.join(bundledRoot, 'manifest.json'));

export const readInstalledManifest = async (
  addonsDir: string,
): Promise<AddonManifest | null> => {
  try {
    return await readManifestJson(path.join(addonsDir, INSTALLED_MANIFEST_REL));
  } catch {
    return null;
  }
};

export type InstallResult = {
  bundledVersion: string | null;
  installedVersion: string | null;
  /** Version that was installed before this call (null on a first install). */
  previousVersion: string | null;
  /**
   * WoW only picks up added or removed files and `.toc` changes after a full
   * restart; other changes load with `/reload`.
   */
  needsGameRestart: boolean;
  interfaceVersion: string | null;
  updatedFiles: number;
  removedFiles: number;
  upToDate: boolean;
  /** The sound pack changed with this install (its counts are included). */
  soundsChanged?: boolean;
  /** Nothing was written: the addon on disk is newer than the Toolkit's. */
  keptNewer?: boolean;
};

export type NewerInstalled = {
  version: string;
  interfaceVersion: string | null;
};

/**
 * The addon on disk when its version is higher than `bundledVersion`, else
 * null. A build copied in by hand changes only the `.toc`, not the manifest, so
 * the higher of the two counts. Null after an unfinished install, so the next
 * one puts the mix right.
 */
export const readNewerInstalled = async (
  addonsDir: string,
  bundledVersion: string,
  installed: AddonManifest | null,
): Promise<NewerInstalled | null> => {
  if (fs.existsSync(path.join(addonsDir, INSTALLING_REL))) return null;
  const toc = await fs.promises
    .readFile(path.join(addonsDir, CORE_TOC_REL), 'utf8')
    .catch(() => '');
  const tocLine = (name: string) =>
    new RegExp(`^##[ \\t]*${name}[ \\t]*:(.*)$`, 'm').exec(toc)?.[1].trim();

  let newest = semver.valid(bundledVersion);
  if (!newest) return null;
  let version: string | null = null;
  for (const candidate of [installed?.version, tocLine('Version')]) {
    const valid = candidate ? semver.valid(candidate) : null;
    if (candidate && valid && semver.gt(valid, newest)) {
      newest = valid;
      version = candidate;
    }
  }
  if (!version) return null;
  return {
    version,
    interfaceVersion:
      tocLine('Interface') || installed?.interfaceVersion || null,
  };
};

/**
 * `.toc` lines WoW only shows in the AddOns list. Changing them never needs a
 * game restart, and every addon release bumps `## Version:` (`#289 N1`).
 */
const TOC_DISPLAY_ONLY_RE =
  /^##\s*(?:version|author|title|notes|category|group|icontexture|iconatlas|x-[^:]*)(?:-[a-z]{4})?\s*:/i;

/**
 * The parts of a `.toc` that decide what WoW loads: `## Interface`,
 * dependencies, `SavedVariables`, `LoadOnDemand` and the file list. Display
 * metadata, `#` comments, blank lines, line endings and a BOM are ignored.
 * Two `.toc` texts with the same signature only need a `/reload`.
 */
export const tocLoadSignature = (text: string): string =>
  text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(
      (line) =>
        line !== '' &&
        !(line.startsWith('#') && !line.startsWith('##')) &&
        !TOC_DISPLAY_ONLY_RE.test(line),
    )
    .join('\n');

/**
 * Install or update bundled `assets/addon/` files into `Interface/AddOns/`.
 * Only rewrites files whose on-disk SHA-256 differs from the manifest (unless
 * `opts.force` is true, which repairs/rewrites every bundled file); removes
 * obsolete files tracked by the prior `.rf-manifest.json`.
 *
 * A newer addon on disk is left alone unless `opts.allowOlder` is set (the
 * raider's own Install or Repair click).
 *
 * When `assets/addon/manifest.json` does not exist yet (e.g. before PR 3 ships
 * the Lua addon sources), returns cleanly with `bundledVersion: null`.
 */
export const installBundledAddons = async (
  bundledRoot: string,
  addonsDir: string,
  opts: { force?: boolean; allowOlder?: boolean } = {},
): Promise<InstallResult> => {
  const bundled = await readBundledManifest(bundledRoot);
  const prevInstalled = await readInstalledManifest(addonsDir);

  if (!bundled) {
    return {
      bundledVersion: null,
      installedVersion: prevInstalled?.version ?? null,
      previousVersion: prevInstalled?.version ?? null,
      needsGameRestart: false,
      interfaceVersion: prevInstalled?.interfaceVersion ?? null,
      updatedFiles: 0,
      removedFiles: 0,
      upToDate: true,
    };
  }

  const newer = opts.allowOlder
    ? null
    : await readNewerInstalled(addonsDir, bundled.version, prevInstalled);
  if (newer) {
    return {
      bundledVersion: bundled.version,
      installedVersion: newer.version,
      previousVersion: newer.version,
      needsGameRestart: false,
      interfaceVersion:
        newer.interfaceVersion ?? bundled.interfaceVersion ?? null,
      updatedFiles: 0,
      removedFiles: 0,
      upToDate: true,
      keptNewer: true,
    };
  }

  await fs.promises.mkdir(addonsDir, { recursive: true });

  const marker = assertInsideDir(
    addonsDir,
    path.join(addonsDir, INSTALLING_REL),
  );
  let marked = false;
  const markInstalling = async () => {
    if (marked) return;
    await atomicWriteFile(marker, `${bundled.version}\n`);
    marked = true;
  };

  let updatedFiles = 0;
  // A `.toc` whose load list, dependencies or Interface changed needs a game
  // restart; a `## Version:` bump alone does not (`#289 N1`).
  let tocLoadChanged = false;
  // An earlier pass wrote a new `.toc` and then failed: what it replaced is no
  // longer on disk to compare, so assume WoW needs the restart.
  let tocFromFailedPass = false;
  for (const [rel, expectedHash] of Object.entries(bundled.files)) {
    const srcPath = assertInsideDir(bundledRoot, path.join(bundledRoot, rel));
    const dstPath = assertInsideDir(addonsDir, path.join(addonsDir, rel));
    const isToc = rel.toLowerCase().endsWith('.toc');

    let existing: Buffer | null = null;
    if (!opts.force || isToc) {
      try {
        existing = await fs.promises.readFile(dstPath);
      } catch {
        existing = null;
      }
    }
    const needsWrite =
      opts.force || !existing || sha256Hex(existing) !== expectedHash;
    if (
      isToc &&
      existing &&
      prevInstalled &&
      prevInstalled.files[rel] !== expectedHash &&
      sha256Hex(existing) === expectedHash
    ) {
      tocFromFailedPass = true;
    }

    if (needsWrite) {
      const srcBytes = await fs.promises.readFile(srcPath);
      const actualHash = sha256Hex(srcBytes);
      if (actualHash !== expectedHash) {
        throw new Error(
          `Bundled addon checksum mismatch for ${rel} (expected ${expectedHash}, got ${actualHash})`,
        );
      }
      if (
        isToc &&
        (!existing ||
          tocLoadSignature(existing.toString('utf8')) !==
            tocLoadSignature(srcBytes.toString('utf8')))
      ) {
        tocLoadChanged = true;
      }
      await markInstalling();
      await atomicWriteFile(dstPath, srcBytes);
      updatedFiles += 1;
    }
  }

  // Clean up files that belonged to a previous RoomForty bundle version and are
  // no longer present in the new manifest.
  let removedFiles = 0;
  if (prevInstalled) {
    for (const oldRel of Object.keys(prevInstalled.files)) {
      if (Object.hasOwn(bundled.files, oldRel)) continue;
      if (!isSafeManifestPath(oldRel)) continue;
      const oldPath = assertInsideDir(addonsDir, path.join(addonsDir, oldRel));
      await markInstalling();
      try {
        await fs.promises.unlink(oldPath);
        removedFiles += 1;
      } catch {
        // Already gone.
      }
    }
  }

  const manifestDst = assertInsideDir(
    addonsDir,
    path.join(addonsDir, INSTALLED_MANIFEST_REL),
  );
  if (
    updatedFiles > 0 ||
    removedFiles > 0 ||
    prevInstalled?.version !== bundled.version ||
    prevInstalled?.interfaceVersion !== bundled.interfaceVersion
  ) {
    await atomicWriteFile(manifestDst, `${JSON.stringify(bundled, null, 2)}\n`);
  }
  // Also one left by an earlier try: everything is in place now.
  await fs.promises.rm(marker, { force: true });

  const prevFiles = prevInstalled?.files ?? {};
  const newKeys = Object.keys(bundled.files);
  const needsGameRestart =
    tocFromFailedPass ||
    ((updatedFiles > 0 || removedFiles > 0) &&
      (!prevInstalled ||
        tocLoadChanged ||
        newKeys.length !== Object.keys(prevFiles).length ||
        newKeys.some((rel) => !Object.hasOwn(prevFiles, rel))));

  return {
    bundledVersion: bundled.version,
    installedVersion: bundled.version,
    previousVersion: prevInstalled?.version ?? null,
    needsGameRestart,
    interfaceVersion: bundled.interfaceVersion ?? null,
    updatedFiles,
    removedFiles,
    upToDate: true,
  };
};

const dataRecordOf = (content: Buffer | string): string =>
  `${DATA_FORMAT} ${sha256Hex(content)}`;

/** True while `Data.lua` is still exactly what this Toolkit's format wrote. */
export const isDataIntact = async (addonsDir: string): Promise<boolean> => {
  const dataDir = path.join(addonsDir, DATA_ADDON_DIR);
  try {
    const [data, record] = await Promise.all([
      fs.promises.readFile(path.join(dataDir, 'Data.lua')),
      fs.promises.readFile(path.join(dataDir, DATA_RECORD_FILE), 'utf8'),
    ]);
    return record.trim() === dataRecordOf(data);
  } catch {
    return false;
  }
};

export type WriteDataResult = {
  written: boolean;
  bundleHash: string;
  dataFile: string;
};

/**
 * Ensure `RoomForty_Data/RoomForty_Data.toc` matches the current addon and WoW
 * `## Interface` version. Returns true if the TOC was written/updated.
 */
export const ensureDataToc = async (
  addonsDir: string,
  opts: { version?: string; interfaceVersion?: string } = {},
): Promise<boolean> => {
  const dataDir = assertInsideDir(
    addonsDir,
    path.join(addonsDir, DATA_ADDON_DIR),
  );
  const tocPath = path.join(dataDir, 'RoomForty_Data.toc');
  const expectedToc = formatDataToc(opts.version, opts.interfaceVersion);
  try {
    const existingToc = await fs.promises.readFile(tocPath, 'utf8');
    if (existingToc === expectedToc) return false;
  } catch {
    // Missing or unreadable — write fresh.
  }
  await atomicWriteFile(tocPath, expectedToc);
  return true;
};

/**
 * Atomically write `Interface/AddOns/RoomForty_Data/RoomForty_Data.toc` and
 * `Data.lua`. Unless `rewrite` is set, skips disk writes when `.rf-bundle-hash`
 * matches, `Data.lua` is intact, and `RoomForty_Data.toc` matches the requested
 * version/interface.
 */
export const writeDataAddon = async (
  addonsDir: string,
  bundle: AddonBundle,
  opts: {
    version?: string;
    interfaceVersion?: string;
    /** True once the bundle must no longer be written (signed out). */
    stale?: () => boolean;
    /** Sync now / Repair: write even when nothing seems to differ. */
    rewrite?: boolean;
  } = {},
): Promise<WriteDataResult> => {
  const dataDir = assertInsideDir(
    addonsDir,
    path.join(addonsDir, DATA_ADDON_DIR),
  );
  const tocPath = path.join(dataDir, 'RoomForty_Data.toc');
  const dataPath = path.join(dataDir, 'Data.lua');
  const hashPath = path.join(dataDir, DATA_HASH_FILE);
  const hash = String(bundle.bundleHash || sha256Hex(JSON.stringify(bundle)));
  const expectedToc = formatDataToc(opts.version, opts.interfaceVersion);

  try {
    const existingHash = (await fs.promises.readFile(hashPath, 'utf8')).trim();
    if (
      !opts.rewrite &&
      existingHash === hash &&
      (await isDataIntact(addonsDir))
    ) {
      let existingToc = '';
      try {
        existingToc = await fs.promises.readFile(tocPath, 'utf8');
      } catch {
        existingToc = '';
      }
      if (existingToc === expectedToc) {
        return { written: false, bundleHash: hash, dataFile: dataPath };
      }
      await atomicWriteFile(tocPath, expectedToc);
      return { written: true, bundleHash: hash, dataFile: dataPath };
    }
  } catch {
    // Missing or unreadable hash file — write fresh.
  }

  await atomicWriteFile(tocPath, expectedToc);
  if (opts.stale?.()) {
    return { written: false, bundleHash: hash, dataFile: dataPath };
  }
  const data = formatDataLua(bundle);
  await atomicWriteFile(dataPath, data);
  await atomicWriteFile(
    path.join(dataDir, DATA_RECORD_FILE),
    `${dataRecordOf(data)}\n`,
  );
  await atomicWriteFile(hashPath, `${hash}\n`);

  return { written: true, bundleHash: hash, dataFile: dataPath };
};

/**
 * Write the "guild server needs an update" placeholder `Data.lua`. Never replaces
 * real synced data (older plans beat none) and writes no bundle hash, so the next
 * real bundle always overwrites it. Returns true when a file was written.
 */
export const writeDataStub = async (
  addonsDir: string,
  status: 'serverUnsupported',
  opts: { version?: string; interfaceVersion?: string } = {},
): Promise<boolean> => {
  const dataDir = assertInsideDir(
    addonsDir,
    path.join(addonsDir, DATA_ADDON_DIR),
  );
  const dataPath = path.join(dataDir, 'Data.lua');
  const stub = formatDataStubLua(status);

  let existing: string | null = null;
  try {
    existing = await fs.promises.readFile(dataPath, 'utf8');
  } catch (error) {
    // Unreadable is not missing: leave whatever is there alone.
    if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') return false;
  }
  if (existing !== null && !existing.startsWith(DATA_STUB_MARKER)) return false;

  // A hash left behind by deleted data would pass the placeholder off as synced.
  await fs.promises.rm(path.join(dataDir, DATA_HASH_FILE), { force: true });
  const tocWritten = await ensureDataToc(addonsDir, opts);
  if (existing === stub) return tocWritten;
  await atomicWriteFile(dataPath, stub);
  return true;
};

export const readInstalledDataHash = async (
  addonsDir: string,
): Promise<string | null> => {
  try {
    const dataDir = path.join(addonsDir, DATA_ADDON_DIR);
    const hashPath = path.join(dataDir, DATA_HASH_FILE);
    const dataPath = path.join(dataDir, 'Data.lua');
    const tocPath = path.join(dataDir, 'RoomForty_Data.toc');
    if (!fs.existsSync(dataPath) || !fs.existsSync(tocPath)) return null;
    const val = (await fs.promises.readFile(hashPath, 'utf8')).trim();
    return val || null;
  } catch {
    return null;
  }
};

const stripWowColorCodes = (text: string): string =>
  text
    .replace(/\|c[0-9a-fA-F]{8}/g, '')
    .replace(/\|r/g, '')
    .trim();

export const readTocMeta = async (
  dir: string,
  addonId: string,
): Promise<{ title: string; notes: string }> => {
  const fallbackTitle = addonId.replace(/_/g, ' ');
  try {
    const raw = await fs.promises.readFile(
      path.join(dir, `${addonId}.toc`),
      'utf8',
    );
    const titleMatch = raw.match(/^##\s*Title:\s*(.+)$/m);
    const notesMatch = raw.match(/^##\s*Notes:\s*(.+)$/m);
    return {
      title: titleMatch ? stripWowColorCodes(titleMatch[1]) : fallbackTitle,
      notes: notesMatch ? stripWowColorCodes(notesMatch[1]) : '',
    };
  } catch {
    return { title: fallbackTitle, notes: '' };
  }
};

const groupManifestFilesByAddon = (
  files: Record<string, string>,
): Map<string, Array<[string, string]>> => {
  const grouped = new Map<string, Array<[string, string]>>();
  for (const [rel, hash] of Object.entries(files)) {
    const folder = rel.split('/')[0];
    if (!folder || !MANAGED_ADDON_FOLDER_RE.test(folder)) continue;
    const list = grouped.get(folder) ?? [];
    list.push([rel, hash]);
    grouped.set(folder, list);
  }
  return grouped;
};

/**
 * Inspect bundled Room Forty addons plus `RoomForty_Data` against the target
 * `Interface/AddOns/` directory so Settings can show per-addon install,
 * update, and SHA-256 file integrity status.
 */
export const inspectManagedAddons = async (
  bundledRoot: string,
  addonsDir: string | null,
  preloaded?: {
    bundled?: AddonManifest | null;
    installed?: AddonManifest | null;
    dataHash?: string | null;
  },
): Promise<ManagedAddonInfo[]> => {
  const [bundled, installed, dataHash] = await Promise.all([
    preloaded && 'bundled' in preloaded
      ? Promise.resolve(preloaded.bundled ?? null)
      : readBundledManifest(bundledRoot).catch(() => null),
    preloaded && 'installed' in preloaded
      ? Promise.resolve(preloaded.installed ?? null)
      : addonsDir
        ? readInstalledManifest(addonsDir)
        : Promise.resolve(null),
    preloaded && 'dataHash' in preloaded
      ? Promise.resolve(preloaded.dataHash ?? null)
      : addonsDir
        ? readInstalledDataHash(addonsDir)
        : Promise.resolve(null),
  ]);

  const out: ManagedAddonInfo[] = [];
  const newer =
    addonsDir && bundled
      ? await readNewerInstalled(addonsDir, bundled.version, installed)
      : null;

  if (bundled) {
    const grouped = groupManifestFilesByAddon(bundled.files);
    // A newer install is checked against its own manifest. When only the
    // `.toc` is newer (a build copied in by hand) there is nothing to check by.
    const installedSemver = semver.valid(installed?.version);
    const ownFiles =
      newer &&
      installed &&
      installedSemver &&
      semver.gt(installedSemver, bundled.version)
        ? groupManifestFilesByAddon(installed.files)
        : null;
    const ids = new Set([...grouped.keys(), ...(ownFiles?.keys() ?? [])]);
    const folderIds = Array.from(ids).sort((a, b) => {
      if (a === 'RoomForty') return -1;
      if (b === 'RoomForty') return 1;
      return a.localeCompare(b);
    });

    for (const id of folderIds) {
      const entries = ownFiles?.get(id) ?? grouped.get(id) ?? [];
      // A folder only the newer version has: its title is on disk.
      const metaRoot = grouped.has(id) || !addonsDir ? bundledRoot : addonsDir;
      const meta = await readTocMeta(path.join(metaRoot, id), id);
      let presentCount = 0;
      let matchingCount = 0;
      let bundleUpdatedCount = 0;
      let localModifiedCount = 0;

      if (addonsDir) {
        for (const [rel, expectedHash] of entries) {
          const prevHash = installed?.files[rel];
          try {
            const dstPath = assertInsideDir(
              addonsDir,
              path.join(addonsDir, rel),
            );
            const existing = await fs.promises.readFile(dstPath);
            presentCount += 1;
            const diskHash = sha256Hex(existing);
            if (diskHash === expectedHash) {
              matchingCount += 1;
            } else if (prevHash !== undefined && diskHash === prevHash) {
              // Untouched file from the installed manifest while the bundle changed.
              bundleUpdatedCount += 1;
            } else {
              localModifiedCount += 1;
            }
          } catch {
            // Missing file: new bundled file if absent from installed manifest,
            // otherwise a missing/deleted local file.
            if (installed !== null && prevHash === undefined) {
              bundleUpdatedCount += 1;
            } else {
              localModifiedCount += 1;
            }
          }
        }
      }

      const fileCount = entries.length;
      const driftedFiles = fileCount - matchingCount;
      const isNewAddonInBundle =
        installed !== null &&
        entries.length > 0 &&
        entries.every(([rel]) => !(rel in installed.files));
      let state: ManagedAddonState;
      let installedVersion: string | null = null;

      if (!addonsDir) {
        state = 'notInstalled';
      } else if (ownFiles?.has(id)) {
        state = matchingCount < entries.length ? 'modified' : 'installed';
        installedVersion = newer?.version ?? null;
      } else if (newer) {
        // The Toolkit's files say nothing about a newer version's.
        if (presentCount === 0 && isNewAddonInBundle) continue;
        state = presentCount === 0 ? 'notInstalled' : 'installed';
        installedVersion = presentCount === 0 ? null : newer.version;
      } else if (presentCount === 0) {
        if (isNewAddonInBundle) {
          state = 'updateAvailable';
        } else {
          state = 'notInstalled';
        }
      } else if (installed && installed.version !== bundled.version) {
        state = 'updateAvailable';
        installedVersion = installed.version;
      } else if (localModifiedCount > 0) {
        state = 'modified';
        installedVersion = installed?.version ?? null;
      } else if (bundleUpdatedCount > 0) {
        state = 'updateAvailable';
        installedVersion = installed?.version ?? null;
      } else {
        state = 'installed';
        installedVersion = installed?.version ?? bundled.version;
      }

      out.push({
        id,
        title: meta.title,
        description: meta.notes,
        kind: 'bundled',
        state,
        bundledVersion: bundled.version,
        installedVersion,
        fileCount,
        driftedFiles: newer && !ownFiles?.has(id) ? 0 : driftedFiles,
      });
    }
  }

  if (bundled || installed || dataHash) {
    out.push({
      id: DATA_ADDON_DIR,
      title: 'Toolkit - Data',
      description: 'Auto-synced guild raid plans, timelines, roster & loot.',
      kind: 'data',
      state: dataHash ? 'installed' : 'notInstalled',
      bundledVersion: bundled?.version ?? null,
      installedVersion: dataHash
        ? (newer?.version ?? installed?.version ?? bundled?.version ?? null)
        : null,
      fileCount: 2,
      driftedFiles: dataHash ? 0 : 2,
    });
  }

  if (addonsDir && (await isProbeInstalled(addonsDir))) {
    out.push({
      id: PROBE_ADDON_DIR,
      title: 'Toolkit Probe',
      description:
        'Developer test addon. Raiders don\u2019t need it: remove it to free up memory in WoW.',
      kind: 'probe',
      state: 'installed',
      bundledVersion: null,
      installedVersion: null,
      fileCount: 0,
      driftedFiles: 0,
    });
  }

  return out;
};

const isProbeInstalled = async (addonsDir: string): Promise<boolean> => {
  try {
    const dir = path.join(addonsDir, PROBE_ADDON_DIR);
    return (await fs.promises.stat(dir)).isDirectory();
  } catch {
    return false;
  }
};

/** Delete the leftover developer probe addon folder. Returns true if it existed. */
export const removeProbeAddon = async (addonsDir: string): Promise<boolean> => {
  if (!(await isProbeInstalled(addonsDir))) return false;
  const dir = assertInsideDir(addonsDir, path.join(addonsDir, PROBE_ADDON_DIR));
  await fs.promises.rm(dir, { recursive: true, force: true });
  return true;
};

export type UninstallResult = {
  removedDirs: string[];
};

/**
 * Remove only Room Forty managed addon folders (`RoomForty`, `RoomForty_*`,
 * `RoomForty_Data`) from `Interface/AddOns/`. Never touches SavedVariables
 * under `WTF/Account/` or any third-party WoW addons.
 */
export const uninstallManagedAddons = async (
  bundledRoot: string,
  addonsDir: string,
): Promise<UninstallResult> => {
  const [bundled, installed] = await Promise.all([
    readBundledManifest(bundledRoot).catch(() => null),
    readInstalledManifest(addonsDir),
  ]);

  const candidates = new Set<string>([
    'RoomForty',
    DATA_ADDON_DIR,
    PROBE_ADDON_DIR,
  ]);
  for (const manifest of [bundled, installed]) {
    if (!manifest) continue;
    for (const rel of Object.keys(manifest.files)) {
      const folder = rel.split('/')[0];
      if (folder && MANAGED_ADDON_FOLDER_RE.test(folder)) {
        candidates.add(folder);
      }
    }
  }

  // Last: WoW may be playing one of its files, and the rest must still go.
  candidates.delete(SOUND_PACK_DIR);
  candidates.add(SOUND_PACK_DIR);

  const removedDirs: string[] = [];
  for (const folder of candidates) {
    if (!MANAGED_ADDON_FOLDER_RE.test(folder)) continue;
    const targetDir = assertInsideDir(addonsDir, path.join(addonsDir, folder));
    if (fs.existsSync(targetDir)) {
      await fs.promises.rm(targetDir, { recursive: true, force: true });
      removedDirs.push(folder);
    }
  }

  return { removedDirs };
};
