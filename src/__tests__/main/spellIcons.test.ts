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
    // The save comes 2 s later, when the temp folder is gone, and its warning
    // after the tests are done fails the whole run.
    jest
      .spyOn(
        SpellIcons.prototype as unknown as { scheduleSave: () => void },
        'scheduleSave',
      )
      .mockImplementation(() => {});
  });

  afterEach(async () => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
    await fs.promises.rm(userDataDir, { recursive: true, force: true });
  });

  it('does not re-query guild server for cached-404 ("") spells', async () => {
    // Seed cache with a known iconless spell (12345 -> '').
    await fs.promises.writeFile(
      path.join(userDataDir, 'spell-icons.json'),
      JSON.stringify({
        12345: '',
        'until:12345': String(Date.now() + 60_000),
        999: 'inv_sword_04',
      }),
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

  it('asks again for an old "no icon" answer, and picks the new icon up', async () => {
    // As an older app saved it (no time), and one whose day has passed.
    await fs.promises.writeFile(
      path.join(userDataDir, 'spell-icons.json'),
      JSON.stringify({ 111: '', 222: '', 'until:222': String(Date.now() - 1) }),
    );
    mockPullDeskRequest.mockResolvedValue({
      spells: { 111: { icon: 'inv_new_season' } },
    });
    global.fetch = jest.fn().mockResolvedValue({ status: 404, ok: false });

    const icons = new SpellIcons();
    expect(await icons.get([111, 222])).toEqual({ 111: 'inv_new_season' });
    expect(mockPullDeskRequest).toHaveBeenCalledTimes(1);
    expect(global.fetch).toHaveBeenCalledTimes(1);

    // Still none: quiet again for a day.
    await icons.get([111, 222]);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['the guild server', { 111: { icon: 'inv_new_season' } }],
    ['Wowhead', {}],
  ])(
    'drops the "ask again" time once %s has the icon',
    async (_from, spells) => {
      await fs.promises.writeFile(
        path.join(userDataDir, 'spell-icons.json'),
        JSON.stringify({ 111: '', 'until:111': String(Date.now() - 1) }),
      );
      mockPullDeskRequest.mockResolvedValue({ spells });
      global.fetch = jest.fn().mockResolvedValue({
        status: 200,
        ok: true,
        json: async () => ({ icon: 'inv_new_season' }),
      });

      const icons = new SpellIcons();
      expect(await icons.get([111])).toEqual({ 111: 'inv_new_season' });
      expect((icons as unknown as { cache: object }).cache).toEqual({
        111: 'inv_new_season',
      });
    },
  );
});
