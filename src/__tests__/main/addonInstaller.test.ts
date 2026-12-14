import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  installBundledAddons,
  isSafeManifestPath,
  readInstalledDataHash,
  readInstalledManifest,
  sha256Hex,
  writeDataAddon,
} from '../../main/addon/addonInstaller';
import { shouldResyncForLiveEvent } from '../../main/addon/resyncFilter';
import type { AddonBundle, AddonManifest } from '../../main/addon/types';
import {
  addonsDirOf,
  deriveRetailDirFromPath,
  findSavedVariablesLocations,
  parseProductDbRetailPaths,
  resolveWowRetailDir,
} from '../../main/addon/wowPath';

describe('wowPath discovery', () => {
  test('derives _retail_ from logs, addons, or _retail_ itself and rejects PTR/Beta/Classic', () => {
    expect(
      deriveRetailDirFromPath('C:\\Games\\World of Warcraft\\_retail_\\Logs'),
    ).toBe('C:\\Games\\World of Warcraft\\_retail_');
    expect(
      deriveRetailDirFromPath(
        'D:/Blizzard/World of Warcraft/_retail_/Interface/AddOns/',
      ),
    ).toBe('D:\\Blizzard\\World of Warcraft\\_retail_');
    expect(deriveRetailDirFromPath('/opt/wow/_retail_/Logs')).toBe(
      '/opt/wow/_retail_',
    );

    expect(
      deriveRetailDirFromPath('C:\\Games\\World of Warcraft\\_ptr_\\Logs'),
    ).toBeNull();
    expect(
      deriveRetailDirFromPath('C:\\Games\\World of Warcraft\\_beta_\\Logs'),
    ).toBeNull();
    expect(
      deriveRetailDirFromPath(
        'C:\\Games\\World of Warcraft\\_classic_era_\\Logs',
      ),
    ).toBeNull();
    expect(
      deriveRetailDirFromPath('C:\\Games\\World of Warcraft\\_classic_\\Logs'),
    ).toBeNull();
  });

  test('accepts parent World of Warcraft folder when allowParentOfRetail is true', () => {
    const exists = (p: string) =>
      p === 'C:\\Games\\World of Warcraft\\_retail_';
    expect(
      deriveRetailDirFromPath('C:\\Games\\World of Warcraft', {
        allowParentOfRetail: true,
        existsSync: exists,
      }),
    ).toBe('C:\\Games\\World of Warcraft\\_retail_');
  });

  test('parses Retail paths out of synthetic Battle.net product.db bytes', () => {
    const fakeDb = Buffer.concat([
      Buffer.from([0x0a, 0x20, 0x00, 0x01]),
      Buffer.from('C:/Program Files (x86)/World of Warcraft/_ptr_'),
      Buffer.from([0x00, 0x12, 0x18]),
      Buffer.from('D:\\Games\\World of Warcraft'),
      Buffer.from([0x00, 0x08, 0x02]),
      Buffer.from('C:\\Games\\World of Warcraft\\_classic_'),
      Buffer.from([0x00, 0x1a]),
      Buffer.from('d:\\games\\world of warcraft\\_retail_\\Logs'),
    ]);
    expect(parseProductDbRetailPaths(fakeDb)).toEqual([
      'D:\\Games\\World of Warcraft\\_retail_',
    ]);
  });

  test('resolves WoW dir in priority order: override > retailLogPath > productDb > none', () => {
    const existing = new Set([
      '/override/_retail_',
      '/logs/_retail_',
      'C:\\BNet\\World of Warcraft\\_retail_',
      '/fake/product.db',
    ]);
    const existsSync = (p: string) => existing.has(p);
    const readFileSync = () =>
      Buffer.from('prefix\x00C:\\BNet\\World of Warcraft\x00suffix');

    expect(
      resolveWowRetailDir({
        override: '/override/_retail_',
        retailLogPath: '/logs/_retail_/Logs',
        productDbPath: '/fake/product.db',
        existsSync,
        readFileSync,
      }),
    ).toEqual({
      dir: '/override/_retail_',
      source: 'override',
      overrideInvalid: false,
    });

    expect(
      resolveWowRetailDir({
        override: '',
        retailLogPath: '/logs/_retail_/Logs',
        productDbPath: '/fake/product.db',
        existsSync,
        readFileSync,
      }),
    ).toEqual({
      dir: '/logs/_retail_',
      source: 'retailLogPath',
      overrideInvalid: false,
    });

    // Invalid non-empty override flags overrideInvalid while falling back cleanly (Nit 2).
    expect(
      resolveWowRetailDir({
        override: '/not/a/wow/folder',
        retailLogPath: '/logs/_retail_/Logs',
        productDbPath: '/fake/product.db',
        existsSync,
        readFileSync,
      }),
    ).toEqual({
      dir: '/logs/_retail_',
      source: 'retailLogPath',
      overrideInvalid: true,
    });

    expect(
      resolveWowRetailDir({
        override: '',
        retailLogPath: '',
        productDbPath: '/fake/product.db',
        existsSync,
        readFileSync,
      }),
    ).toEqual({
      dir: 'C:\\BNet\\World of Warcraft\\_retail_',
      source: 'productDb',
      overrideInvalid: false,
    });

    expect(
      resolveWowRetailDir({
        override: '',
        retailLogPath: '',
        productDbPath: null,
        existsSync: () => false,
      }),
    ).toEqual({ dir: null, source: 'none', overrideInvalid: false });

    expect(addonsDirOf('C:\\Games\\World of Warcraft\\_retail_')).toBe(
      'C:\\Games\\World of Warcraft\\_retail_\\Interface\\AddOns',
    );
  });
});

describe('addonInstaller & SavedVariables locator', () => {
  let tmpRoot: string;

  beforeEach(async () => {
    tmpRoot = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'rf-addon-'));
  });

  afterEach(async () => {
    await fs.promises.rm(tmpRoot, { recursive: true, force: true });
  });

  test('rejects unsafe manifest paths', () => {
    expect(isSafeManifestPath('RoomForty/Core.lua')).toBe(true);
    expect(isSafeManifestPath('../evil.lua')).toBe(false);
    expect(isSafeManifestPath('RoomForty/../../evil.lua')).toBe(false);
    expect(isSafeManifestPath('/etc/passwd')).toBe(false);
    expect(isSafeManifestPath('C:\\Windows\\system.ini')).toBe(false);
    expect(isSafeManifestPath('RoomForty/a\0b.lua')).toBe(false);
  });

  test('returns cleanly when bundled manifest does not exist yet', async () => {
    const bundled = path.join(tmpRoot, 'bundled');
    const addons = path.join(tmpRoot, 'AddOns');
    const res = await installBundledAddons(bundled, addons);
    expect(res).toEqual({
      bundledVersion: null,
      installedVersion: null,
      interfaceVersion: null,
      updatedFiles: 0,
      removedFiles: 0,
      upToDate: true,
    });
  });

  test('installs atomically, carries interfaceVersion, skips unchanged files, removes obsolete files, and rejects bad checksums', async () => {
    const bundled = path.join(tmpRoot, 'bundled');
    const addons = path.join(tmpRoot, 'AddOns');
    await fs.promises.mkdir(path.join(bundled, 'RoomForty'), {
      recursive: true,
    });

    const coreContent = '-- RoomForty Core v1\n';
    const oldExtra = '-- Old helper\n';
    await fs.promises.writeFile(
      path.join(bundled, 'RoomForty', 'Core.lua'),
      coreContent,
    );
    await fs.promises.writeFile(
      path.join(bundled, 'RoomForty', 'Old.lua'),
      oldExtra,
    );

    const manifestV1: AddonManifest = {
      version: '1.0.0',
      interfaceVersion: '120107',
      files: {
        'RoomForty/Core.lua': sha256Hex(coreContent),
        'RoomForty/Old.lua': sha256Hex(oldExtra),
      },
    };
    await fs.promises.writeFile(
      path.join(bundled, 'manifest.json'),
      JSON.stringify(manifestV1),
    );

    // First install writes both files.
    const r1 = await installBundledAddons(bundled, addons);
    expect(r1).toEqual({
      bundledVersion: '1.0.0',
      installedVersion: '1.0.0',
      interfaceVersion: '120107',
      updatedFiles: 2,
      removedFiles: 0,
      upToDate: true,
    });
    expect((await readInstalledManifest(addons))?.version).toBe('1.0.0');

    // Second run with no changes writes 0 files.
    const r2 = await installBundledAddons(bundled, addons);
    expect(r2.updatedFiles).toBe(0);
    expect(r2.removedFiles).toBe(0);

    // Upgrade v1 -> v2: Core.lua unchanged, Old.lua removed, New.lua added, interfaceVersion bumped.
    const newContent = '-- New module v2\n';
    await fs.promises.writeFile(
      path.join(bundled, 'RoomForty', 'New.lua'),
      newContent,
    );
    const manifestV2: AddonManifest = {
      version: '1.1.0',
      interfaceVersion: '120200, 120107',
      files: {
        'RoomForty/Core.lua': sha256Hex(coreContent),
        'RoomForty/New.lua': sha256Hex(newContent),
      },
    };
    await fs.promises.writeFile(
      path.join(bundled, 'manifest.json'),
      JSON.stringify(manifestV2),
    );

    const r3 = await installBundledAddons(bundled, addons);
    expect(r3).toEqual({
      bundledVersion: '1.1.0',
      installedVersion: '1.1.0',
      interfaceVersion: '120200, 120107',
      updatedFiles: 1,
      removedFiles: 1,
      upToDate: true,
    });
    expect(fs.existsSync(path.join(addons, 'RoomForty', 'Old.lua'))).toBe(
      false,
    );
    expect(fs.existsSync(path.join(addons, 'RoomForty', 'New.lua'))).toBe(true);

    // Tampered source file fails checksum check before writing.
    await fs.promises.writeFile(
      path.join(bundled, 'RoomForty', 'New.lua'),
      '-- Tampered\n',
    );
    await fs.promises.unlink(path.join(addons, 'RoomForty', 'New.lua'));
    await expect(installBundledAddons(bundled, addons)).rejects.toThrow(
      /checksum mismatch/i,
    );
  });

  test('writeDataAddon writes RoomForty_Data atomically, rewrites TOC on interfaceVersion change (C3), and readInstalledDataHash verifies Data.lua exists (C1)', async () => {
    const addons = path.join(tmpRoot, 'AddOns');
    const bundle: AddonBundle = {
      schemaVersion: 1,
      bundleHash: 'hash-aaa',
      generatedAt: 1765670000000,
      plans: [{ planId: '3513-16-2026-12-08', planRev: 5 }],
    };

    const w1 = await writeDataAddon(addons, bundle, {
      version: '1.0.0',
      interfaceVersion: '120107',
    });
    expect(w1.written).toBe(true);
    expect(await readInstalledDataHash(addons)).toBe('hash-aaa');

    const rawLua = await fs.promises.readFile(w1.dataFile, 'utf8');
    expect(rawLua).toContain('RoomForty_Data.plans = (function()');
    const toc1 = await fs.promises.readFile(
      path.join(addons, 'RoomForty_Data', 'RoomForty_Data.toc'),
      'utf8',
    );
    expect(toc1).toContain('## Interface: 120107');

    // Identical hash + identical TOC skips disk rewrite.
    const w2 = await writeDataAddon(addons, bundle, {
      version: '1.0.0',
      interfaceVersion: '120107',
    });
    expect(w2.written).toBe(false);

    // Same bundleHash but new interfaceVersion rewrites RoomForty_Data.toc (C3).
    const wToc = await writeDataAddon(addons, bundle, {
      version: '1.0.0',
      interfaceVersion: '120200',
    });
    expect(wToc.written).toBe(true);
    const toc2 = await fs.promises.readFile(
      path.join(addons, 'RoomForty_Data', 'RoomForty_Data.toc'),
      'utf8',
    );
    expect(toc2).toContain('## Interface: 120200');

    // Deleting Data.lua makes readInstalledDataHash return null even if .rf-bundle-hash remains (C1).
    await fs.promises.unlink(w1.dataFile);
    expect(await readInstalledDataHash(addons)).toBeNull();

    // Updated hash rewrites Data.lua cleanly.
    const w3 = await writeDataAddon(addons, {
      ...bundle,
      bundleHash: 'hash-bbb',
    });
    expect(w3.written).toBe(true);
    expect(await readInstalledDataHash(addons)).toBe('hash-bbb');
  });

  test('findSavedVariablesLocations enumerates accounts and skips shared SavedVariables folder', async () => {
    const retailDir = path.join(tmpRoot, '_retail_');
    await fs.promises.mkdir(
      path.join(retailDir, 'WTF', 'Account', 'SavedVariables'),
      { recursive: true },
    );
    await fs.promises.mkdir(
      path.join(retailDir, 'WTF', 'Account', '123456#1', 'SavedVariables'),
      { recursive: true },
    );
    await fs.promises.mkdir(
      path.join(retailDir, 'WTF', 'Account', 'ACCOUNT2', 'SavedVariables'),
      { recursive: true },
    );

    const locs = findSavedVariablesLocations(retailDir);
    expect(locs.map((l) => l.account)).toEqual(['123456#1', 'ACCOUNT2']);
    expect(
      locs[0].file.endsWith(path.join('SavedVariables', 'RoomForty.lua')),
    ).toBe(true);
  });
});

describe('shouldResyncForLiveEvent', () => {
  test('triggers on addonBundle and permissions only (Nit 1)', () => {
    expect(shouldResyncForLiveEvent({ event: 'addonBundle', data: {} })).toBe(
      true,
    );
    expect(shouldResyncForLiveEvent({ event: 'permissions', data: {} })).toBe(
      true,
    );
    expect(shouldResyncForLiveEvent({ event: 'plan', data: {} })).toBe(false);
    expect(shouldResyncForLiveEvent({ event: 'roster', data: {} })).toBe(false);
    expect(shouldResyncForLiveEvent({ event: 'lootSims', data: {} })).toBe(
      false,
    );
    expect(
      shouldResyncForLiveEvent({
        event: 'doc',
        data: { type: 'plan', id: '3513-16-2026-12-08' },
      }),
    ).toBe(false);
    expect(
      shouldResyncForLiveEvent({
        event: 'liveStatus',
        data: { state: 'open' },
      }),
    ).toBe(false);
  });
});
