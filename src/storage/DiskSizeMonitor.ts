import { FileInfo, FileSortDirection } from '../main/types';
import ConfigService from '../config/ConfigService';
import {
  deleteVideoDisk,
  getMetadataForVideo,
  getSortedVideos,
} from '../main/util';
import DiskClient from './DiskClient';

// Had a bug here where we used filter with an async function but that isn't
// valid as it just returns a truthy promise. See issue 323. To get around
// this we do some creative stuff from here:
// https://advancedweb.hu/how-to-use-async-functions-with-array-filter-in-javascript/
const asyncFilter = async (
  fileStream: FileInfo[],
  filter: (file: FileInfo) => Promise<boolean>,
) => {
  const results = await Promise.all(fileStream.map(filter));
  return fileStream.filter((_, index) => results[index]);
};

/**
 * Pick oldest unprotected files to delete until at least `bytesToFree` bytes
 * are reclaimed. Checks `bytesFreed < bytesToFree` before adding each file so
 * an oldest video larger than `bytesToFree` still gets evicted instead of
 * stalling cleanup.
 */
export const selectFilesForDeletion = (
  unprotectedFiles: FileInfo[],
  bytesToFree: number,
): FileInfo[] => {
  if (bytesToFree <= 0) return [];
  let bytesFreed = 0;
  return unprotectedFiles.filter((file) => {
    if (bytesFreed >= bytesToFree) return false;
    bytesFreed += file.size;
    return true;
  });
};

export default class DiskSizeMonitor {
  private static runQueue: Promise<void> = Promise.resolve();

  private cfg = ConfigService.getInstance();

  async run() {
    const next = DiskSizeMonitor.runQueue.then(() => this.runOnce());
    DiskSizeMonitor.runQueue = next.catch(() => {});
    return next;
  }

  private async runOnce() {
    const storageDir = this.cfg.get<string>('storagePath');
    const maxStorageGB = this.cfg.get<number>('maxStorage');

    if (maxStorageGB === 0) {
      console.info('[DiskSizeMonitor] Limitless storage, doing nothing');
      return;
    }

    const maxStorageBytes = maxStorageGB * 1024 ** 3;
    const usage = await this.usage();
    const bytesToFree = usage - maxStorageBytes * 0.95; // Remain slightly under the threshold.

    if (bytesToFree <= 0) {
      return;
    }

    const files = await getSortedVideos(
      storageDir,
      FileSortDirection.OldestFirst,
    );

    console.info(
      '[DiskSizeMonitor] Running, size limit is',
      maxStorageGB,
      'GB',
    );

    const ORPHAN_GRACE_MS = 60 * 60 * 1000;
    const now = Date.now();
    const unprotectedFiles = await asyncFilter(
      files,
      async (file: FileInfo) => {
        try {
          const metadata = await getMetadataForVideo(file.name);
          const isUnprotected = !(metadata.protected || false);
          return isUnprotected;
        } catch (error) {
          const code = (error as NodeJS.ErrnoException)?.code;
          const isPermanentOrphan =
            code === 'ENOENT' || error instanceof SyntaxError;
          if (isPermanentOrphan && now - file.mtime >= ORPHAN_GRACE_MS) {
            console.warn(
              '[DiskSizeMonitor] Treating aged orphan with missing/corrupt metadata as evictable:',
              file.name,
              String(error),
            );
            return true;
          }
          // Never delete a recording because of a transient metadata read error
          // (e.g. antivirus lock or concurrent write) or a fresh cut in progress.
          console.warn(
            '[DiskSizeMonitor] Failed to get metadata for',
            file.name,
            String(error),
          );
          return false;
        }
      },
    );

    const filesForDeletion = selectFilesForDeletion(
      unprotectedFiles,
      bytesToFree,
    );

    console.info(
      `[DiskSizeMonitor] Deleting ${filesForDeletion.length} old video(s)`,
    );

    await Promise.all(
      filesForDeletion.map(async (file) => {
        await deleteVideoDisk(file.name);
      }),
    );

    if (filesForDeletion.length > 0) {
      DiskClient.getInstance().refreshStatus();
      DiskClient.getInstance().refreshVideos();
    }
  }

  public async usage() {
    const storageDir = this.cfg.get<string>('storagePath');
    const files = await getSortedVideos(storageDir);

    if (files.length < 1) {
      return 0;
    }

    return files.map((file) => file.size).reduce((acc, num) => acc + num, 0);
  }
}
