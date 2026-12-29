/**
 * [RoomFortyRecorder] Wave 6.8: installs the sound pack
 * (`assets/addon-sounds/` -> `Interface/AddOns/RoomForty_Sounds/`). It ships
 * only with the Toolkit, never in an addon-only release, and is large, so it
 * is hashed only when something seems to differ. Pure Node, like its neighbours.
 */
import fs from 'fs';
import path from 'path';
import {
  SOUND_PACK_DIR,
  assertInsideDir,
  atomicWriteFile,
  isSafeManifestPath,
  readBundledManifest,
  readManifestJson,
  readTocMeta,
  sha256Hex,
} from './addonInstaller';
import type {
  AddonManifest,
  ManagedAddonInfo,
  ManagedAddonState,
} from './types';

/** The manifest of what was installed, written last. */
const RECORD_REL = `${SOUND_PACK_DIR}/.rf-sounds.json`;

const inPack = (rel: string): boolean =>
  isSafeManifestPath(rel) && rel.startsWith(`${SOUND_PACK_DIR}/`);

/** Null when this build has no sound pack. */
const readShipped = async (packRoot: string): Promise<AddonManifest | null> => {
  const shipped = await readBundledManifest(packRoot);
  const stray = Object.keys(shipped?.files ?? {}).find((rel) => !inPack(rel));
  if (stray) throw new Error(`Invalid sound pack entry: ${stray}`);
  return shipped;
};

const readRecord = async (addonsDir: string): Promise<AddonManifest | null> => {
  try {
    return await readManifestJson(path.join(addonsDir, RECORD_REL));
  } catch {
    return null;
  }
};

const sameManifest = (a: AddonManifest, b: AddonManifest): boolean => {
  const files = Object.entries(a.files);
  return (
    a.version === b.version &&
    files.length === Object.keys(b.files).length &&
    files.every(([rel, hash]) => b.files[rel] === hash)
  );
};

/** Files missing from disk, or of another size than shipped. Stats only. */
const countDrifted = async (
  packRoot: string,
  addonsDir: string,
  shipped: AddonManifest,
): Promise<number> => {
  const drifted = await Promise.all(
    Object.keys(shipped.files).map(async (rel) => {
      try {
        const [source, installed] = await Promise.all([
          fs.promises.stat(path.join(packRoot, rel)),
          fs.promises.stat(path.join(addonsDir, rel)),
        ]);
        return source.size !== installed.size;
      } catch {
        return true;
      }
    }),
  );
  return drifted.filter(Boolean).length;
};

export type SoundPackResult = {
  updatedFiles: number;
  removedFiles: number;
  version: string | null;
  /** Something on disk is different now, so WoW needs a restart. */
  changed: boolean;
};

/**
 * Install or update the pack. Writes only the files that differ and removes
 * those an older pack had. `force` (Repair) compares every file's content even
 * when all looks installed.
 */
export const installSoundPack = async (
  packRoot: string,
  addonsDir: string,
  opts: { force?: boolean } = {},
): Promise<SoundPackResult> => {
  const result: SoundPackResult = {
    updatedFiles: 0,
    removedFiles: 0,
    version: null,
    changed: false,
  };
  const shipped = await readShipped(packRoot);
  if (!shipped) return result;
  result.version = shipped.version;

  const record = await readRecord(addonsDir);
  const recorded = record !== null && sameManifest(record, shipped);
  if (
    !opts.force &&
    recorded &&
    (await countDrifted(packRoot, addonsDir, shipped)) === 0
  ) {
    return result;
  }

  // No matching record: an earlier pass may have copied everything and failed
  // at the end, before anybody was told to restart WoW.
  result.changed = !recorded;
  const recordPath = assertInsideDir(
    addonsDir,
    path.join(addonsDir, RECORD_REL),
  );
  for (const [rel, expectedHash] of Object.entries(shipped.files)) {
    const dstPath = assertInsideDir(addonsDir, path.join(addonsDir, rel));
    const existing = await fs.promises.readFile(dstPath).catch(() => null);
    if (existing && sha256Hex(existing) === expectedHash) continue;

    const srcPath = assertInsideDir(packRoot, path.join(packRoot, rel));
    const bytes = await fs.promises.readFile(srcPath);
    if (sha256Hex(bytes) !== expectedHash) {
      throw new Error(`Sound pack checksum mismatch for ${rel}`);
    }
    // Until this pass is through, nothing may say that the pack is installed. A
    // record of another pack doesn't, and it lists the files to remove below.
    if (recorded && result.updatedFiles === 0)
      await fs.promises.rm(recordPath, { force: true });
    await atomicWriteFile(dstPath, bytes);
    result.updatedFiles += 1;
    result.changed = true;
  }

  for (const rel of Object.keys(record?.files ?? {})) {
    if (Object.hasOwn(shipped.files, rel) || !inPack(rel)) continue;
    const oldPath = assertInsideDir(addonsDir, path.join(addonsDir, rel));
    try {
      await fs.promises.unlink(oldPath);
      result.removedFiles += 1;
      result.changed = true;
    } catch {
      // Already gone.
    }
  }

  if (!recorded || result.updatedFiles > 0) {
    await atomicWriteFile(recordPath, `${JSON.stringify(shipped, null, 2)}\n`);
  }
  return result;
};

/** The pack's row in the addon list; null when this build has no pack. */
export const inspectSoundPack = async (
  packRoot: string,
  addonsDir: string | null,
  addonInstalled: boolean,
): Promise<ManagedAddonInfo | null> => {
  const shipped = await readShipped(packRoot);
  if (!shipped) return null;

  const meta = await readTocMeta(
    path.join(packRoot, SOUND_PACK_DIR),
    SOUND_PACK_DIR,
  );
  const fileCount = Object.keys(shipped.files).length;
  let state: ManagedAddonState = 'notInstalled';
  let installedVersion: string | null = null;
  let driftedFiles = fileCount;

  if (addonsDir) {
    const record = await readRecord(addonsDir);
    driftedFiles = await countDrifted(packRoot, addonsDir, shipped);
    if (addonInstalled) {
      installedVersion = record?.version ?? null;
      // A missing folder has no record either.
      if (!record || !sameManifest(record, shipped)) state = 'updateAvailable';
      else state = driftedFiles > 0 ? 'modified' : 'installed';
    }
  }

  return {
    id: SOUND_PACK_DIR,
    title: meta.title,
    description: meta.notes,
    kind: 'bundled',
    state,
    bundledVersion: shipped.version,
    installedVersion,
    fileCount,
    driftedFiles,
  };
};
