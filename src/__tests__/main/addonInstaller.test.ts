import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  atomicWriteFile,
  inspectManagedAddons,
  installBundledAddons,
  isSafeManifestPath,
  readInstalledDataHash,
  readInstalledManifest,
  removeProbeAddon,
  sha256Hex,
  tocLoadSignature,
  uninstallManagedAddons,
  writeDataAddon,
  writeDataStub,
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
      previousVersion: null,
      needsGameRestart: false,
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
      // A first install is new to WoW: it needs a restart, not a /reload.
      previousVersion: null,
      needsGameRestart: true,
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
    expect(r2.needsGameRestart).toBe(false);

    // Same file list, one file edited: /reload is enough.
    const coreV11 = '-- RoomForty Core v1.0.1\n';
    await fs.promises.writeFile(
      path.join(bundled, 'RoomForty', 'Core.lua'),
      coreV11,
    );
    await fs.promises.writeFile(
      path.join(bundled, 'manifest.json'),
      JSON.stringify({
        ...manifestV1,
        version: '1.0.1',
        files: {
          ...manifestV1.files,
          'RoomForty/Core.lua': sha256Hex(coreV11),
        },
      }),
    );
    const rEdit = await installBundledAddons(bundled, addons);
    expect(rEdit).toMatchObject({
      previousVersion: '1.0.0',
      installedVersion: '1.0.1',
      updatedFiles: 1,
      needsGameRestart: false,
    });
    await fs.promises.writeFile(
      path.join(bundled, 'RoomForty', 'Core.lua'),
      coreContent,
    );
    await fs.promises.writeFile(
      path.join(bundled, 'manifest.json'),
      JSON.stringify(manifestV1),
    );
    // Going back a version takes the raider's own click.
    expect(await installBundledAddons(bundled, addons)).toMatchObject({
      installedVersion: '1.0.1',
      updatedFiles: 0,
      keptNewer: true,
    });
    await installBundledAddons(bundled, addons, { allowOlder: true });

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
      // A file was added and one removed: WoW needs a restart.
      previousVersion: '1.0.0',
      needsGameRestart: true,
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

  test('a .toc version bump needs only /reload; a load-list, Interface or SavedVariables change needs a restart (#289 N1)', async () => {
    const bundled = path.join(tmpRoot, 'bundled');
    const addons = path.join(tmpRoot, 'AddOns');
    await fs.promises.mkdir(path.join(bundled, 'RoomForty'), {
      recursive: true,
    });
    const toc = (version: string, extra = '', iface = '120107') =>
      [
        `## Interface: ${iface}`,
        '## Title: Room Forty',
        `## Notes: Core v${version}`,
        `## Version: ${version}`,
        `## X-RoomForty-MinToolkit: 1.9.${version === '1.0.0' ? 192 : 194}`,
        '## SavedVariables: RoomFortyDB',
        '# a comment',
        '',
        'Init.lua',
        extra,
      ]
        .filter((l) => l !== '')
        .join('\r\n');
    let release = 0;
    const ship = async (version: string, tocText: string, lua: string) => {
      await fs.promises.writeFile(
        path.join(bundled, 'RoomForty', 'RoomForty.toc'),
        tocText,
      );
      await fs.promises.writeFile(
        path.join(bundled, 'RoomForty', 'Init.lua'),
        lua,
      );
      const manifest: AddonManifest = {
        version,
        interfaceVersion: '120107',
        files: {
          'RoomForty/RoomForty.toc': sha256Hex(tocText),
          'RoomForty/Init.lua': sha256Hex(lua),
        },
      };
      await fs.promises.writeFile(
        path.join(bundled, 'manifest.json'),
        JSON.stringify(manifest),
      );
      release += 1;
      return installBundledAddons(bundled, addons);
    };

    expect(
      (await ship('1.0.0', toc('1.0.0'), '-- v1\n')).needsGameRestart,
    ).toBe(true);

    // A typical addon release: Lua fix + Version/Notes/MinToolkit bump.
    const bump = await ship('1.0.1', toc('1.0.1'), '-- v1.0.1\n');
    expect(bump).toMatchObject({
      previousVersion: '1.0.0',
      updatedFiles: 2,
      needsGameRestart: false,
    });

    // Repair (force) rewrites every file but changes nothing WoW loads.
    const repair = await installBundledAddons(bundled, addons, { force: true });
    expect(repair).toMatchObject({ updatedFiles: 2, needsGameRestart: false });

    // The .toc loads a different file list: restart.
    expect(
      (await ship('1.0.2', toc('1.0.2', 'Extra.lua'), '-- v1.0.2\n'))
        .needsGameRestart,
    ).toBe(true);
    // Interface change: restart.
    expect(
      (await ship('1.0.3', toc('1.0.3', 'Extra.lua', '120200'), '-- v1.0.3\n'))
        .needsGameRestart,
    ).toBe(true);
    // SavedVariables change: restart.
    expect(
      (
        await ship(
          '1.0.4',
          toc('1.0.4', 'Extra.lua', '120200').replace(
            'RoomFortyDB',
            'RoomFortyDB, RoomFortyCharDB',
          ),
          '-- v1.0.4\n',
        )
      ).needsGameRestart,
    ).toBe(true);
    expect(release).toBe(5);
  });

  test('tocLoadSignature ignores display metadata, comments, blank lines, CRLF and BOM', () => {
    const a =
      '\uFEFF## Interface: 120107\r\n## Version: 0.2.0\r\n## Title-deDE: Raum\r\n## IconTexture: x\r\n# note\r\n\r\n## OptionalDeps: BigWigs\r\nInit.lua\r\n';
    const b =
      '## Interface: 120107\n## Version: 0.3.0\n## Notes: new\n## X-RoomForty-MinToolkit: 1.9.194\n## OptionalDeps: BigWigs\nInit.lua\n';
    expect(tocLoadSignature(a)).toBe(tocLoadSignature(b));
    expect(tocLoadSignature(a)).toBe(
      '## Interface: 120107\n## OptionalDeps: BigWigs\nInit.lua',
    );
    expect(tocLoadSignature(b)).not.toBe(
      tocLoadSignature(b.replace('BigWigs', 'BigWigs, DBM-Core')),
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
    expect(rawLua).toContain('RoomForty_Data.plans[1] = (function()');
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

  test('inspectManagedAddons reports install/modified/update states, repair restores files, and uninstall preserves third-party addons & SavedVariables', async () => {
    const bundled = path.join(tmpRoot, 'bundled-mgr');
    const retailDir = path.join(tmpRoot, '_retail_mgr');
    const addons = path.join(retailDir, 'Interface', 'AddOns');
    const svFile = path.join(
      retailDir,
      'WTF',
      'Account',
      '123456#1',
      'SavedVariables',
      'RoomForty.lua',
    );
    const otherAddon = path.join(addons, 'BigWigs', 'BigWigs.toc');

    const writeSrc = async (rel: string, content: string) => {
      const full = path.join(bundled, rel);
      await fs.promises.mkdir(path.dirname(full), { recursive: true });
      await fs.promises.writeFile(full, content, 'utf8');
      return sha256Hex(content);
    };

    const hCoreToc = await writeSrc(
      'RoomForty/RoomForty.toc',
      '## Interface: 120107\n## Title: Room Forty\n## Notes: Core raid suite.\nInit.lua\n',
    );
    const hCoreLua = await writeSrc('RoomForty/Init.lua', 'RoomForty = {}\n');
    const hRemToc = await writeSrc(
      'RoomForty_Reminders/RoomForty_Reminders.toc',
      '## Interface: 120107\n## Title: Room Forty Reminders\n## Notes: Live raid reminders.\n',
    );

    const manifestV1: AddonManifest = {
      version: '0.1.0',
      interfaceVersion: '120107',
      files: {
        'RoomForty/RoomForty.toc': hCoreToc,
        'RoomForty/Init.lua': hCoreLua,
        'RoomForty_Reminders/RoomForty_Reminders.toc': hRemToc,
      },
    };
    await fs.promises.writeFile(
      path.join(bundled, 'manifest.json'),
      JSON.stringify(manifestV1),
      'utf8',
    );

    // Before install: all rows report notInstalled, RoomForty core listed first.
    const before = await inspectManagedAddons(bundled, addons);
    expect(before.map((a) => a.id)).toEqual([
      'RoomForty',
      'RoomForty_Reminders',
      'RoomForty_Data',
    ]);
    expect(before[0].title).toBe('Room Forty');
    expect(before[0].description).toBe('Core raid suite.');
    expect(before.every((a) => a.state === 'notInstalled')).toBe(true);

    // Install bundled addons -> both bundled rows are up to date, Data still notInstalled.
    await installBundledAddons(bundled, addons);
    const installed = await inspectManagedAddons(bundled, addons);
    expect(installed[0].state).toBe('installed');
    expect(installed[1].state).toBe('installed');
    expect(installed[2].state).toBe('notInstalled');

    // Corrupt a file on disk -> inspect flags modified with driftedFiles === 1.
    await fs.promises.writeFile(
      path.join(addons, 'RoomForty', 'Init.lua'),
      '-- user edited\n',
      'utf8',
    );
    const drifted = await inspectManagedAddons(bundled, addons);
    expect(drifted[0].state).toBe('modified');
    expect(drifted[0].driftedFiles).toBe(1);

    // Repair (`force: true`) rewrites all bundled files and clears drift.
    const repairRes = await installBundledAddons(bundled, addons, {
      force: true,
    });
    expect(repairRes.updatedFiles).toBe(3);
    const repaired = await inspectManagedAddons(bundled, addons);
    expect(repaired[0].state).toBe('installed');
    expect(repaired[0].driftedFiles).toBe(0);

    // Bump bundled manifest version -> inspect flags updateAvailable.
    const manifestV2: AddonManifest = { ...manifestV1, version: '0.2.0' };
    await fs.promises.writeFile(
      path.join(bundled, 'manifest.json'),
      JSON.stringify(manifestV2),
      'utf8',
    );
    const outdated = await inspectManagedAddons(bundled, addons);
    expect(outdated[0].state).toBe('updateAvailable');
    expect(outdated[0].installedVersion).toBe('0.1.0');
    expect(outdated[0].bundledVersion).toBe('0.2.0');

    // Write RoomForty_Data, a third-party addon, and SavedVariables; uninstall removes ONLY RoomForty*.
    await writeDataAddon(addons, {
      schemaVersion: 1,
      bundleHash: 'data-hash',
      generatedAt: 1700000000000,
    });
    await fs.promises.mkdir(path.dirname(otherAddon), { recursive: true });
    await fs.promises.writeFile(otherAddon, '## Title: BigWigs\n', 'utf8');
    await fs.promises.mkdir(path.dirname(svFile), { recursive: true });
    await fs.promises.writeFile(svFile, 'RoomFortyDB = {}\n', 'utf8');

    const uninst = await uninstallManagedAddons(bundled, addons);
    expect(uninst.removedDirs.sort()).toEqual([
      'RoomForty',
      'RoomForty_Data',
      'RoomForty_Reminders',
    ]);
    expect(fs.existsSync(path.join(addons, 'RoomForty'))).toBe(false);
    expect(fs.existsSync(path.join(addons, 'RoomForty_Reminders'))).toBe(false);
    expect(fs.existsSync(path.join(addons, 'RoomForty_Data'))).toBe(false);
    expect(fs.existsSync(otherAddon)).toBe(true);
    expect(fs.existsSync(svFile)).toBe(true);
  });

  test('inspectManagedAddons classifies same-version content updates (C3) and newly added bundle addons (C6) as updateAvailable', async () => {
    const bundled = path.join(tmpRoot, 'bundled-c3c6');
    const addons = path.join(tmpRoot, 'AddOns-c3c6');

    const writeSrc = async (rel: string, content: string) => {
      const full = path.join(bundled, rel);
      await fs.promises.mkdir(path.dirname(full), { recursive: true });
      await fs.promises.writeFile(full, content, 'utf8');
      return sha256Hex(content);
    };

    const hCoreToc = await writeSrc(
      'RoomForty/RoomForty.toc',
      '## Interface: 120107\n## Title: Room Forty\nAudio.lua\n',
    );
    const hAudioV1 = await writeSrc('RoomForty/Audio.lua', '-- audio v1\n');
    const manifestV1: AddonManifest = {
      version: '0.1.0',
      interfaceVersion: '120107',
      files: {
        'RoomForty/RoomForty.toc': hCoreToc,
        'RoomForty/Audio.lua': hAudioV1,
      },
    };
    await fs.promises.writeFile(
      path.join(bundled, 'manifest.json'),
      JSON.stringify(manifestV1),
      'utf8',
    );

    await installBundledAddons(bundled, addons);

    // Same-version bundle content change (Audio.lua updated while version stays 0.1.0):
    // installed file still matches .rf-manifest.json -> updateAvailable, NOT modified (C3).
    const hAudioV2 = await writeSrc('RoomForty/Audio.lua', '-- audio v2 fix\n');
    // New addon added to bundle (RoomForty_Loot) while RoomForty is already installed -> updateAvailable (C6).
    const hLootToc = await writeSrc(
      'RoomForty_Loot/RoomForty_Loot.toc',
      '## Interface: 120107\n## Title: Room Forty Loot\n',
    );
    const manifestV1b: AddonManifest = {
      version: '0.1.0',
      interfaceVersion: '120107',
      files: {
        'RoomForty/RoomForty.toc': hCoreToc,
        'RoomForty/Audio.lua': hAudioV2,
        'RoomForty_Loot/RoomForty_Loot.toc': hLootToc,
      },
    };
    await fs.promises.writeFile(
      path.join(bundled, 'manifest.json'),
      JSON.stringify(manifestV1b),
      'utf8',
    );

    const inspected = await inspectManagedAddons(bundled, addons);
    const core = inspected.find((a) => a.id === 'RoomForty');
    const loot = inspected.find((a) => a.id === 'RoomForty_Loot');
    expect(core?.state).toBe('updateAvailable');
    expect(core?.driftedFiles).toBe(1);
    expect(loot?.state).toBe('updateAvailable');

    // If user also tampers with Audio.lua locally (matches neither installed nor bundled) -> modified.
    await fs.promises.writeFile(
      path.join(addons, 'RoomForty', 'Audio.lua'),
      '-- manual tamper\n',
      'utf8',
    );
    const tampered = await inspectManagedAddons(bundled, addons);
    expect(tampered.find((a) => a.id === 'RoomForty')?.state).toBe('modified');
  });

  test('a rename refused for a moment is retried in place', async () => {
    const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'rf-ren-'));
    const real = fs.promises.rename;
    let refused = 0;
    const spy = jest
      .spyOn(fs.promises, 'rename')
      .mockImplementation(async (from, to) => {
        if (refused < 2) {
          refused += 1;
          throw Object.assign(new Error('EBUSY: rename'), { code: 'EBUSY' });
        }
        return real(from, to);
      });
    try {
      const target = path.join(dir, 'A.lua');
      await atomicWriteFile(target, 'new');
      expect(await fs.promises.readFile(target, 'utf8')).toBe('new');
      expect(await fs.promises.readdir(dir)).toEqual(['A.lua']);
    } finally {
      spy.mockRestore();
      await fs.promises.rm(dir, { recursive: true, force: true });
    }
  });
});

describe('Data.lua placeholder & leftover dev probe (QA Q1, Q18)', () => {
  let addons: string;

  beforeEach(async () => {
    addons = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'rf-stub-'));
  });

  afterEach(async () => {
    await fs.promises.rm(addons, { recursive: true, force: true });
  });

  const dataFile = () => path.join(addons, 'RoomForty_Data', 'Data.lua');
  const bundle = {
    schemaVersion: 1,
    bundleHash: 'real-hash',
    generatedAt: 1700000000000,
  };

  test('writes a placeholder that never counts as synced, and a real bundle replaces it', async () => {
    expect(await writeDataStub(addons, 'serverUnsupported')).toBe(true);
    const lua = await fs.promises.readFile(dataFile(), 'utf8');
    expect(lua).toContain('status = "serverUnsupported"');
    expect(
      fs.existsSync(path.join(addons, 'RoomForty_Data', 'RoomForty_Data.toc')),
    ).toBe(true);
    expect(await readInstalledDataHash(addons)).toBeNull();
    // Nothing to do the second time.
    expect(await writeDataStub(addons, 'serverUnsupported')).toBe(false);

    expect((await writeDataAddon(addons, bundle)).written).toBe(true);
    expect(await fs.promises.readFile(dataFile(), 'utf8')).not.toContain(
      'serverUnsupported',
    );
    expect(await readInstalledDataHash(addons)).toBe('real-hash');
  });

  test('never replaces real synced data, and drops a hash whose Data.lua is gone', async () => {
    await writeDataAddon(addons, bundle);
    const real = await fs.promises.readFile(dataFile(), 'utf8');
    expect(await writeDataStub(addons, 'serverUnsupported')).toBe(false);
    expect(await fs.promises.readFile(dataFile(), 'utf8')).toBe(real);

    await fs.promises.unlink(dataFile());
    expect(await writeDataStub(addons, 'serverUnsupported')).toBe(true);
    expect(await readInstalledDataHash(addons)).toBeNull();
  });

  test('lists RoomForty_Probe only when present and removes only that folder', async () => {
    const bundled = path.join(addons, 'no-bundle');
    const ids = async () =>
      (await inspectManagedAddons(bundled, addons)).map((a) => a.id);
    expect(await ids()).not.toContain('RoomForty_Probe');
    expect(await removeProbeAddon(addons)).toBe(false);

    for (const name of ['RoomForty_Probe', 'RoomForty', 'BigWigs']) {
      await fs.promises.mkdir(path.join(addons, name), { recursive: true });
    }
    const probe = (await inspectManagedAddons(bundled, addons)).find(
      (a) => a.id === 'RoomForty_Probe',
    );
    expect(probe?.kind).toBe('probe');

    expect(await removeProbeAddon(addons)).toBe(true);
    expect((await fs.promises.readdir(addons)).sort()).toEqual([
      'BigWigs',
      'RoomForty',
    ]);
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
