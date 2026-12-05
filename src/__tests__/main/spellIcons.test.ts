import fs from 'fs';
import os from 'os';
import path from 'path';

let userDataDir = '';
const mockPullDeskReady = jest.fn();
const mockPullDeskRequest = jest.fn();

jest.mock('electron', () => ({
  app: {
    getPath: () => userDataDir,
  },
}));

jest.mock('storage/CloudClient', () => ({
  __esModule: true,
  default: {
    getInstance: () => ({
      pullDeskReady: mockPullDeskReady,
      pullDeskRequest: mockPullDeskRequest,
    }),
  },
}));

import SpellIcons from '../../main/SpellIcons';

describe('SpellIcons', () => {
  const originalFetch = global.fetch;

  beforeEach(async () => {
    jest.clearAllMocks();
    userDataDir = await fs.promises.mkdtemp(
      path.join(os.tmpdir(), 'rf-spellicons-'),
    );
    mockPullDeskReady.mockReturnValue(true);
  });

  afterEach(async () => {
    global.fetch = originalFetch;
    await fs.promises.rm(userDataDir, { recursive: true, force: true });
  });

  it('does not re-query guild server for cached-404 ("") spells', async () => {
    // Seed cache with a known iconless spell (12345 -> '').
    await fs.promises.writeFile(
      path.join(userDataDir, 'spell-icons.json'),
      JSON.stringify({ 12345: '', 999: 'inv_sword_04' }),
    );
    global.fetch = jest.fn();

    const icons = new SpellIcons();
    const res = await icons.get([12345, 999]);
    expect(res).toEqual({ 999: 'inv_sword_04' });
    expect(mockPullDeskRequest).not.toHaveBeenCalled();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('only queries uncached spells and caches 404 as empty string', async () => {
    jest.useFakeTimers();
    try {
      mockPullDeskRequest.mockResolvedValue({ spells: {} });
      global.fetch = jest.fn().mockResolvedValue({ status: 404, ok: false });

      const icons = new SpellIcons();
      await icons.get([55555]);
      expect(mockPullDeskRequest).toHaveBeenCalledTimes(1);
      expect(global.fetch).toHaveBeenCalledTimes(1);

      // Second call must skip both guild server and Wowhead.
      await icons.get([55555]);
      expect(mockPullDeskRequest).toHaveBeenCalledTimes(1);
      expect(global.fetch).toHaveBeenCalledTimes(1);
      jest.clearAllTimers();
    } finally {
      jest.useRealTimers();
    }
  });
});
