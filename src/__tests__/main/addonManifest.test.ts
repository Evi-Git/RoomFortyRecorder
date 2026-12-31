/**
 * [RoomFortyRecorder] Wave 6.1a: integrity & Midnight 12.1.7 hygiene tests for
 * bundled WoW addon sources under `assets/addon/`, and the manifest generator.
 * The committed manifest.json is only fresh after a release PR, so it is not
 * read here.
 */
import { spawnSync } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';

const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');
const ADDON_ROOT = path.join(REPO_ROOT, 'assets', 'addon');
const BUILD_MANIFEST = path.join('tools', 'addon', 'build-manifest.mjs');

const sha256Hex = (buf: Buffer): string =>
  crypto.createHash('sha256').update(buf).digest('hex');

const walkAddonFiles = (
  dir: string,
  base = dir,
  out: string[] = [],
): string[] => {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const ent of entries) {
    if (ent.name.startsWith('.')) continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      walkAddonFiles(full, base, out);
    } else if (ent.isFile()) {
      const rel = path.relative(base, full).split(path.sep).join('/');
      if (rel !== 'manifest.json') out.push(rel);
    }
  }
  return out.sort();
};

type Manifest = {
  version: string;
  interfaceVersion: string;
  files: Record<string, string>;
};

describe('Bundled WoW Addon Manifest & 12.1.7 Hygiene', () => {
  const diskFiles = walkAddonFiles(ADDON_ROOT);

  // A copy of the generator and the addon, so nothing in the repo is written.
  let copy: string;
  const copyPath = (rel: string) => path.join(copy, rel);
  const run = (...args: string[]) =>
    spawnSync(process.execPath, [copyPath(BUILD_MANIFEST), ...args], {
      encoding: 'utf8',
    });

  beforeAll(() => {
    copy = fs.mkdtempSync(path.join(os.tmpdir(), 'addon-manifest-'));
    fs.mkdirSync(path.dirname(copyPath(BUILD_MANIFEST)), { recursive: true });
    fs.copyFileSync(
      path.join(REPO_ROOT, BUILD_MANIFEST),
      copyPath(BUILD_MANIFEST),
    );
    fs.cpSync(ADDON_ROOT, copyPath('assets/addon'), { recursive: true });
  });

  afterAll(() => fs.rmSync(copy, { recursive: true, force: true }));

  it('build-manifest.mjs writes the version, every Interface number and every file hash', () => {
    expect(run().status).toBe(0);
    const manifest = JSON.parse(
      fs.readFileSync(copyPath('assets/addon/manifest.json'), 'utf8'),
    ) as Manifest;

    expect(manifest.version).toMatch(/^\d+\.\d+\.\d+$/);
    // The whole line: the Toolkit writes it into RoomForty_Data.toc.
    const core = fs.readFileSync(
      path.join(ADDON_ROOT, 'RoomForty', 'RoomForty.toc'),
      'utf8',
    );
    expect(core).toContain(`## Interface: ${manifest.interfaceVersion}\n`);
    expect(manifest.interfaceVersion).toContain('120200');
    expect(Object.keys(manifest.files).sort()).toEqual(diskFiles);
    for (const rel of diskFiles) {
      const actual = sha256Hex(fs.readFileSync(path.join(ADDON_ROOT, rel)));
      expect(manifest.files[rel]).toBe(actual);
    }
  });

  it('--check-versions accepts a stale manifest but not two versions', () => {
    const manifest = copyPath('assets/addon/manifest.json');
    const init = copyPath('assets/addon/RoomForty/Init.lua');
    const original = fs.readFileSync(init, 'utf8');
    fs.writeFileSync(manifest, 'stale');

    expect(run('--check-versions').status).toBe(0);
    expect(fs.readFileSync(manifest, 'utf8')).toBe('stale');
    expect(run('--check').status).toBe(1);

    fs.writeFileSync(
      init,
      original.replace(/RF\.VERSION = "[^"]+"/, 'RF.VERSION = "9.9.9"'),
    );
    const bad = run('--check-versions');
    fs.writeFileSync(init, original);
    expect(bad.status).toBe(1);
    expect(bad.stderr).toContain('RoomForty/Init.lua has version 9.9.9');
  });

  it('lists every .lua file referenced by each .toc and declares Interface 120107', () => {
    const tocFiles = diskFiles.filter((f) => f.endsWith('.toc'));
    expect(tocFiles).toEqual([
      'RoomForty/RoomForty.toc',
      'RoomForty_Auras/RoomForty_Auras.toc',
      'RoomForty_Loot/RoomForty_Loot.toc',
      'RoomForty_QoL/RoomForty_QoL.toc',
      'RoomForty_Reminders/RoomForty_Reminders.toc',
      'RoomForty_Timers/RoomForty_Timers.toc',
    ]);

    for (const relToc of tocFiles) {
      const tocDir = path.dirname(relToc);
      const raw = fs.readFileSync(path.join(ADDON_ROOT, relToc), 'utf8');
      expect(raw).toMatch(/^## Interface:.*120107/m);

      const listed = raw
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith('#'));
      expect(listed.length).toBeGreaterThan(0);

      for (const file of listed) {
        const relPath = `${tocDir}/${file}`;
        expect(diskFiles).toContain(relPath);
        expect(fs.existsSync(path.join(ADDON_ROOT, relPath))).toBe(true);
      }
    }
  });

  it('never calls Midnight 12.1 removed WoW globals or Lua 5.2+ constructs', () => {
    const luaFiles = diskFiles.filter((f) => f.endsWith('.lua'));
    expect(luaFiles.length).toBeGreaterThanOrEqual(14);

    // Strip line comments so documentation mentions don't trip the guard.
    const stripComments = (src: string) =>
      src
        .split(/\r?\n/)
        .map((line) => line.replace(/--.*$/, ''))
        .join('\n');

    for (const rel of luaFiles) {
      const code = stripComments(
        fs.readFileSync(path.join(ADDON_ROOT, rel), 'utf8'),
      );
      expect(code).not.toMatch(/\bMouseIsOver\s*\(/);
      expect(code).not.toMatch(/\bGetSpellInfo\s*\(/);
      expect(code).not.toMatch(/\bUnitAura\s*\(/);
      expect(code).not.toMatch(/\btable\.unpack\b/);
    }
  });
});
