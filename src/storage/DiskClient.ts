import ConfigService from 'config/ConfigService';
import StorageClient from './StorageClient';
import {
  delayedDeleteVideo,
  deleteVideoDisk,
  exists,
  getMetadataForVideo,
  getSortedVideos,
  loadVideoDetailsDisk,
  markForVideoForDelete,
  openSystemExplorer,
  writeMetadataFile,
} from 'main/util';
import { DiskStatus, RendererVideo } from 'main/types';
import DiskSizeMonitor from './DiskSizeMonitor';
import { ipcMain } from 'electron';
import { send } from 'main/main';

/**
 * A client for retrieving resources from the cloud.
 */
export default class DiskClient implements StorageClient {
  /**
   * Singleton instance.
   */
  private static instance: DiskClient;

  /**
   * Singleton instance accessor.
   */
  public static getInstance() {
    if (!this.instance) this.instance = new this();
    return this.instance;
  }

  private constructor() {
    console.info('[DiskClient] Creating disk client');
    this.setupListeners();
  }

  public async ready() {
    const storageDir = ConfigService.getInstance().get<string>('storagePath');

    if (!storageDir) {
      return false;
    }

    return exists(storageDir);
  }

  /**
   * Refresh the disk status on the frontend, does not refresh the videos.
   */
  public async refreshStatus() {
    const rdy = await this.ready();

    if (!rdy) {
      console.warn('[DiskClient] Not ready, no status');
      return;
    }

    const usage = await new DiskSizeMonitor().usage();
    const cfg = ConfigService.getInstance();
    const limit = cfg.get<number>('maxStorage') * 1024 ** 3;
    const status: DiskStatus = { usage, limit };
    send('updateDiskStatus', status);
  }

  /**
   * Get the videos and set them on the frontend.
   */
  public async refreshVideos() {
    const videos = await this.getVideos();
    send('setDiskVideos', videos);
  }

  /**
   * Get the videos.
   */
  private async getVideos() {
    const rdy = await this.ready();

    if (!rdy) {
      console.warn('[DiskClient] Not ready, no videos');
      return [];
    }

    console.info('[DiskClient] Getting videos from disk');

    const storageDir = ConfigService.getInstance().get<string>('storagePath');
    const videos = await getSortedVideos(storageDir);

    if (videos.length === 0) {
      return [];
    }

    // Windows has a 16k file handle limit per process. Load in batches
    // of 1000 to be safe. The real fix here would be to have a local database
    // for managing this stuff rather than reading many thousand files here.
    const batchSize = 1000;
    const videoDetails: RendererVideo[] = [];

    for (let i = 0; i < videos.length; i += batchSize) {
      console.info('[DiskClient] Batch loading videos', i, 'to', i + batchSize);
      const batch = videos.slice(i, i + batchSize);

      const batchPromises = batch.map((video) =>
        loadVideoDetailsDisk(video).catch((e) => e),
      );

      const batchResults = await Promise.all(batchPromises);

      videoDetails.push(
        ...batchResults.filter((result) => !(result instanceof Error)),
      );
    }

    // Any details marked for deletion do it now. We allow for this flag to be
    // set in the metadata to give us a robust mechanism for removing a video
    // that may be open in the player. We hide it from the state as part of a
    // refresh, that guarentees it cannot be loaded in the player.
    videoDetails.filter((video) => video.delete).forEach(delayedDeleteVideo);

    // Return this list of videos without those marked for deletion which may still
    // exist for a short time.
    const toDisplay = videoDetails.filter((video) => !video.delete);
    console.info('[DiskClient] Loaded', toDisplay.length, 'videos from disk');
    return toDisplay;
  }

  public async deleteVideos(videoPaths: string[]) {
    const results = await Promise.allSettled(
      videoPaths.map((videoPath) => this.deleteVideoDisk(videoPath)),
    );
    results.forEach((r, i) => {
      if (r.status === 'rejected') {
        console.error(
          '[DiskClient] Failed to delete video',
          videoPaths[i],
          String(r.reason),
        );
      }
    });
  }

  public async tagVideos(videoPaths: string[], tag: string) {
    const results = await Promise.allSettled(
      videoPaths.map((videoPath) => this.tagVideoDisk(videoPath, tag)),
    );
    results.forEach((r, i) => {
      if (r.status === 'rejected') {
        console.error(
          '[DiskClient] Failed to tag video',
          videoPaths[i],
          String(r.reason),
        );
      }
    });
  }

  public async protectVideos(videoPaths: string[], protect: boolean) {
    const results = await Promise.allSettled(
      videoPaths.map((videoPath) => this.protectVideoDisk(protect, videoPath)),
    );
    results.forEach((r, i) => {
      if (r.status === 'rejected') {
        console.error(
          '[DiskClient] Failed to protect video',
          videoPaths[i],
          String(r.reason),
        );
      }
    });
  }

  /**
   * Put a save marker on a video, protecting it from the file monitor.
   */
  private async protectVideoDisk(protect: boolean, videoPath: string) {
    let metadata;

    try {
      metadata = await getMetadataForVideo(videoPath);
    } catch (err) {
      console.error(
        `[Util] Metadata not found for '${videoPath}', but somehow we managed to load it. This shouldn't happen.`,
        err,
      );

      return;
    }

    if (protect) {
      console.info(`[Util] User set protected ${videoPath}`);
    } else {
      console.info(`[Util] User unprotected ${videoPath}`);
    }

    metadata.protected = protect;
    await writeMetadataFile(videoPath, metadata);
  }

  private async tagVideoDisk(videoPath: string, tag: string) {
    let metadata;

    try {
      metadata = await getMetadataForVideo(videoPath);
    } catch (err) {
      console.error(
        `[Util] Metadata not found for '${videoPath}', but somehow we managed to load it. This shouldn't happen.`,
        err,
      );

      return;
    }

    if (!tag || !/\S/.test(tag)) {
      // empty or whitespace only
      console.info('[Util] User removed tag');
      metadata.tag = undefined;
    } else {
      console.info('[Util] User tagged', videoPath, 'with', tag);
      metadata.tag = tag;
    }

    await writeMetadataFile(videoPath, metadata);
  }

  private async deleteVideoDisk(videoPath: string) {
    try {
      // Bit weird we have to check a boolean here given all the error handling
      // going on. That's just me taking an easy way out rather than fixing this
      // more elegantly. TL;DR deleteVideoDisk doesn't throw anything.
      const success = await deleteVideoDisk(videoPath);

      if (!success) {
        throw new Error('Failed deleting video, will mark for delete');
      }
    } catch (error) {
      // If that didn't work for any reason, try to at least mark it for deletion,
      // so that it can be picked up on refresh and we won't show videos the user
      // intended to delete
      console.warn(
        '[Manager] Failed to directly delete video on disk:',
        String(error),
      );

      markForVideoForDelete(videoPath);
    }
  }

  private setupListeners() {
    ipcMain.on('deleteVideosDisk', async (_event, args) => {
      const videos = args as RendererVideo[];
      const toDelete = videos.filter((v) => !v.cloud).map((v) => v.videoSource);
      if (toDelete.length < 1) return;
      await this.deleteVideos(toDelete);
    });

    ipcMain.on('videoButtonDisk', async (_event, args) => {
      const action = args[0] as string;

      if (action === 'open') {
        // Open only called for disk based video, see openURL for cloud version.
        const src = args[1] as string;
        const cloud = args[2] as boolean;
        if (cloud) {
          console.warn(
            '[DiskClient] Refusing to open cloud video in system explorer',
          );
          return;
        }
        openSystemExplorer(src);
      }

      if (action === 'protect') {
        const protect = args[1] as boolean;
        const videos = args[2] as RendererVideo[];
        const disk = videos.filter((v) => !v.cloud);
        const toProtect = disk.map((v) => v.videoSource);
        await this.protectVideos(toProtect, protect);
      }

      if (action === 'tag') {
        const tag = args[1] as string;
        const videos = args[2] as RendererVideo[];
        const disk = videos.filter((v) => !v.cloud);
        const toTag = disk.map((v) => v.videoSource);
        await this.tagVideos(toTag, tag);
      }
    });
  }
}
