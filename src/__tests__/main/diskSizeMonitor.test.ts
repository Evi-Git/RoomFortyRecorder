import { FileInfo } from '../../main/types';

const mockGet = jest.fn();
const mockGetSortedVideos = jest.fn();
const mockGetMetadataForVideo = jest.fn();
const mockDeleteVideoDisk = jest.fn();
const mockRefreshStatus = jest.fn();
const mockRefreshVideos = jest.fn();

jest.mock('../../config/ConfigService', () => ({
  __esModule: true,
  default: {
    getInstance: () => ({
      get: mockGet,
    }),
  },
}));

jest.mock('../../main/util', () => ({
  getSortedVideos: (...args: unknown[]) => mockGetSortedVideos(...args),
  getMetadataForVideo: (...args: unknown[]) => mockGetMetadataForVideo(...args),
  deleteVideoDisk: (...args: unknown[]) => mockDeleteVideoDisk(...args),
}));

jest.mock('../../storage/DiskClient', () => ({
  __esModule: true,
  default: {
    getInstance: () => ({
      refreshStatus: mockRefreshStatus,
      refreshVideos: mockRefreshVideos,
    }),
  },
}));

import DiskSizeMonitor, {
  selectFilesForDeletion,
} from '../../storage/DiskSizeMonitor';

const file = (name: string, size: number, mtime = 1): FileInfo => ({
  name,
  size,
  mtime,
  birthTime: mtime,
});

describe('selectFilesForDeletion', () => {
  it('evicts the oldest file even when it is larger than bytesToFree', () => {
    const oldest = file('a.mp4', 800);
    const newer = file('b.mp4', 400);
    expect(selectFilesForDeletion([oldest, newer], 500)).toEqual([oldest]);
  });

  it('evicts multiple files until bytesToFree is met and stops', () => {
    const files = [file('a.mp4', 300), file('b.mp4', 300), file('c.mp4', 300)];
    expect(selectFilesForDeletion(files, 500)).toEqual([files[0], files[1]]);
  });

  it('returns empty when bytesToFree <= 0', () => {
    expect(selectFilesForDeletion([file('a.mp4', 500)], 0)).toEqual([]);
    expect(selectFilesForDeletion([file('a.mp4', 500)], -10)).toEqual([]);
  });
});

describe('DiskSizeMonitor.run', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGet.mockImplementation((key: string) => {
      if (key === 'storagePath') return '/videos';
      if (key === 'maxStorage') return 1; // 1 GB
      return undefined;
    });
  });

  it('returns early when under limit without reading metadata or deleting', async () => {
    mockGetSortedVideos.mockResolvedValue([file('/videos/a.mp4', 100)]);
    await new DiskSizeMonitor().run();
    expect(mockGetMetadataForVideo).not.toHaveBeenCalled();
    expect(mockDeleteVideoDisk).not.toHaveBeenCalled();
  });

  it('skips files whose metadata read fails transiently instead of deleting them', async () => {
    const gb = 1024 ** 3;
    const files = [
      file('/videos/locked.mp4', Math.round(0.6 * gb)),
      file('/videos/old.mp4', Math.round(0.6 * gb)),
    ];
    mockGetSortedVideos.mockResolvedValue(files);
    mockGetMetadataForVideo.mockImplementation(async (name: string) => {
      if (name.includes('locked')) {
        throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' });
      }
      return { protected: false };
    });

    await new DiskSizeMonitor().run();
    expect(mockDeleteVideoDisk).toHaveBeenCalledTimes(1);
    expect(mockDeleteVideoDisk).toHaveBeenCalledWith('/videos/old.mp4');
  });

  it('evicts aged ENOENT and corrupt-JSON orphans while protecting fresh ones', async () => {
    const gb = 1024 ** 3;
    const now = Date.now();
    const twoHoursAgo = now - 2 * 60 * 60 * 1000;
    const fiveMinutesAgo = now - 5 * 60 * 1000;
    const files = [
      file('/videos/old-missing.mp4', Math.round(0.4 * gb), twoHoursAgo),
      file('/videos/old-corrupt.mp4', Math.round(0.4 * gb), twoHoursAgo),
      file('/videos/fresh-missing.mp4', Math.round(0.4 * gb), fiveMinutesAgo),
    ];
    mockGetSortedVideos.mockResolvedValue(files);
    mockGetMetadataForVideo.mockImplementation(async (name: string) => {
      if (name.includes('missing')) {
        throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
      }
      throw new SyntaxError('Unexpected end of JSON input');
    });

    await new DiskSizeMonitor().run();
    expect(mockDeleteVideoDisk).toHaveBeenCalledWith('/videos/old-missing.mp4');
    expect(mockDeleteVideoDisk).not.toHaveBeenCalledWith(
      '/videos/fresh-missing.mp4',
    );
  });

  it('serializes overlapping run() calls across instances', async () => {
    const gb = 1024 ** 3;
    let active = 0;
    let maxActive = 0;
    let deleted = false;

    mockGetSortedVideos.mockImplementation(async () =>
      deleted
        ? [file('/videos/b.mp4', Math.round(0.5 * gb))]
        : [
            file('/videos/a.mp4', Math.round(0.6 * gb)),
            file('/videos/b.mp4', Math.round(0.5 * gb)),
          ],
    );
    mockGetMetadataForVideo.mockResolvedValue({ protected: false });
    mockDeleteVideoDisk.mockImplementation(async () => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((r) => setTimeout(r, 15));
      deleted = true;
      active -= 1;
    });

    await Promise.all([
      new DiskSizeMonitor().run(),
      new DiskSizeMonitor().run(),
    ]);
    expect(maxActive).toBe(1);
    expect(mockDeleteVideoDisk).toHaveBeenCalledTimes(1);
  });
});
