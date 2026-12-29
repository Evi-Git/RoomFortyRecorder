/**
 * [RoomFortyRecorder] Wave 6.8: installing the sound pack.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  sha256Hex,
  uninstallManagedAddons,
} from '../../main/addon/addonInstaller';
import { inspectSoundPack, installSoundPack } from '../../main/addon/soundPack';

const TOC = 'RoomForty_Sounds/RoomForty_Sounds.toc';
const A = 'RoomForty_Sounds/Voice/A.ogg';
const B = 'RoomForty_Sounds/Alerts/b.ogg';
const BASE = {
  [TOC]: '## Title: Toolkit - Sounds\n## Notes: Clips.\n',
  [A]: 'clip-a',
  [B]: 'clip-b',
};

describe('sound pack installer', () => {
  let tmp: string;
  let packRoot: string;
  let addonsDir: string;

  const ship = async (files: Record<string, string>, version = '1.0.0') => {
    await fs.promises.rm(packRoot, { recursive: true, force: true });
    for (const [rel, text] of Object.entries(files)) {
      const file = path.join(packRoot, rel);
      await fs.promises.mkdir(path.dirname(file), { recursive: true });
      await fs.promises.writeFile(file, text);
    }
    await fs.promises.writeFile(
      path.join(packRoot, 'manifest.json'),
      JSON.stringify({
        version,
        files: Object.fromEntries(
          Object.entries(files).map(([rel, text]) => [rel, sha256Hex(text)]),
        ),
      }),
    );
  };
  const install = (force = false) =>
    installSoundPack(packRoot, addonsDir, { force });
  const row = (addonInstalled = true) =>
    inspectSoundPack(packRoot, addonsDir, addonInstalled);
  const onDisk = (rel: string) => path.join(addonsDir, rel);
  const read = (rel: string) => fs.readFileSync(onDisk(rel), 'utf8');

  beforeEach(async () => {
    tmp = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'rf-sounds-'));
    packRoot = path.join(tmp, 'pack');
    addonsDir = path.join(tmp, 'AddOns');
    await fs.promises.mkdir(addonsDir, { recursive: true });
    await ship(BASE);
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await fs.promises.rm(tmp, { recursive: true, force: true });
  });

  test('a first pass that failed at the very end still asks for a restart', async () => {
    await install();
    await fs.promises.unlink(onDisk('RoomForty_Sounds/.rf-sounds.json'));
    expect(await install()).toMatchObject({ updatedFiles: 0, changed: true });
    expect(await install()).toMatchObject({ updatedFiles: 0, changed: false });
  });

  test('a build without a pack does nothing', async () => {
    await fs.promises.rm(packRoot, { recursive: true });
    expect(await install()).toEqual({
      updatedFiles: 0,
      removedFiles: 0,
      version: null,
      changed: false,
    });
    expect(await row()).toBeNull();
    expect(fs.readdirSync(addonsDir)).toEqual([]);
  });

  test('first install writes every file and the record', async () => {
    expect(await row(false)).toMatchObject({ state: 'notInstalled' });
    expect(await row()).toMatchObject({
      id: 'RoomForty_Sounds',
      title: 'Toolkit - Sounds',
      description: 'Clips.',
      kind: 'bundled',
      state: 'updateAvailable',
    });
    expect(await install()).toMatchObject({
      updatedFiles: 3,
      version: '1.0.0',
      changed: true,
    });
    expect(read(A)).toBe('clip-a');
    expect(JSON.parse(read('RoomForty_Sounds/.rf-sounds.json'))).toMatchObject({
      version: '1.0.0',
    });
    expect(await row()).toMatchObject({
      state: 'installed',
      installedVersion: '1.0.0',
      driftedFiles: 0,
    });
    // Without the addon there is nothing for the sounds to belong to.
    expect(await row(false)).toMatchObject({ state: 'notInstalled' });
  });

  test('unchanged: nothing is read or written', async () => {
    await install();
    const reads = jest.spyOn(fs.promises, 'readFile');
    const writes = jest.spyOn(fs.promises, 'writeFile');
    expect(await install()).toMatchObject({ updatedFiles: 0, changed: false });
    expect(writes).not.toHaveBeenCalled();
    // Only the two manifests: no sound is hashed.
    expect(reads.mock.calls.map((c) => path.basename(String(c[0])))).toEqual([
      'manifest.json',
      '.rf-sounds.json',
    ]);
  });

  test('writes only what changed and removes what is gone', async () => {
    await install();
    await ship({ [TOC]: BASE[TOC], [A]: 'clip-a2' }, '1.0.1');
    expect(await row()).toMatchObject({
      state: 'updateAvailable',
      installedVersion: '1.0.0',
    });
    expect(await install()).toMatchObject({
      updatedFiles: 1,
      removedFiles: 1,
      changed: true,
    });
    expect(read(A)).toBe('clip-a2');
    expect(fs.existsSync(onDisk(B))).toBe(false);
    expect(await row()).toMatchObject({ state: 'installed' });
  });

  test('a missing or cut file shows as modified and is put back', async () => {
    await install();
    await fs.promises.unlink(onDisk(A));
    await fs.promises.writeFile(onDisk(B), 'cut');
    expect(await row()).toMatchObject({ state: 'modified', driftedFiles: 2 });
    expect(await install()).toMatchObject({ updatedFiles: 2, changed: true });
    expect(await row()).toMatchObject({ state: 'installed' });
  });

  test('force compares every file and writes only what is damaged', async () => {
    await install();
    expect(await install(true)).toMatchObject({
      updatedFiles: 0,
      changed: false,
    });
    // Same size: only a Repair finds it.
    await fs.promises.writeFile(onDisk(A), 'clip-x');
    expect(await install(true)).toMatchObject({
      updatedFiles: 1,
      changed: true,
    });
    expect(read(A)).toBe('clip-a');
  });

  test('a Repair that fails halfway leaves an update waiting, and the next one says restart', async () => {
    await install();
    await fs.promises.writeFile(onDisk(A), 'clip-x');
    await fs.promises.writeFile(onDisk(B), 'clip-y');
    const good = await fs.promises.readFile(path.join(packRoot, B));
    await fs.promises.writeFile(path.join(packRoot, B), 'broken');
    await expect(install(true)).rejects.toThrow('checksum');
    expect((await row())?.state).toBe('updateAvailable');

    await fs.promises.writeFile(path.join(packRoot, B), good);
    expect(await install()).toMatchObject({ changed: true });
    expect(read(A) + read(B)).toBe('clip-aclip-b');
    expect((await row())?.state).toBe('installed');
  });

  test('an update that fails halfway still removes the old clips in the end', async () => {
    await install();
    const next = { [TOC]: BASE[TOC], [B]: 'clip-c' };
    await ship({ ...next, 'RoomForty_Sounds/Voice/Z.ogg': 'z' }, '1.1.0');
    const last = path.join(packRoot, 'RoomForty_Sounds/Voice/Z.ogg');
    await fs.promises.writeFile(last, 'broken');
    await expect(install()).rejects.toThrow('checksum');
    expect(read(B)).toBe('clip-c');
    await fs.promises.writeFile(last, 'z');
    expect(await install()).toMatchObject({ changed: true, removedFiles: 1 });
    expect(fs.existsSync(onDisk(A))).toBe(false);
  });

  test('uninstall leaves the sounds for last: WoW may hold one of them', async () => {
    await install();
    await fs.promises.mkdir(onDisk('RoomForty'), { recursive: true });
    await fs.promises.writeFile(
      onDisk('RoomForty/.rf-manifest.json'),
      JSON.stringify({
        version: '1.0.0',
        files: { 'RoomForty/a.lua': 'x', 'RoomForty_Timers/b.lua': 'x' },
      }),
    );
    await fs.promises.mkdir(onDisk('RoomForty_Timers'));
    const { removedDirs } = await uninstallManagedAddons(packRoot, addonsDir);
    expect(removedDirs).toEqual([
      'RoomForty',
      'RoomForty_Timers',
      'RoomForty_Sounds',
    ]);
  });

  test('a damaged source file is refused and nothing is recorded', async () => {
    await fs.promises.writeFile(path.join(packRoot, A), 'damaged');
    await expect(install()).rejects.toThrow('checksum mismatch');
    expect(fs.existsSync(onDisk(A))).toBe(false);
    expect(fs.existsSync(onDisk('RoomForty_Sounds/.rf-sounds.json'))).toBe(
      false,
    );
  });

  test('an entry outside the pack folder is refused', async () => {
    await ship({ 'RoomForty/Core.lua': '-- no' });
    await expect(install()).rejects.toThrow('Invalid sound pack entry');
    expect(fs.readdirSync(addonsDir)).toEqual([]);
  });

  test('uninstall removes the pack', async () => {
    await install();
    const res = await uninstallManagedAddons(
      path.join(tmp, 'no-addon'),
      addonsDir,
    );
    expect(res.removedDirs).toContain('RoomForty_Sounds');
    expect(fs.existsSync(onDisk('RoomForty_Sounds'))).toBe(false);
  });
});
