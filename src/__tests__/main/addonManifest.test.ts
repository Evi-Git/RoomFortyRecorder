/**
 * [RoomFortyRecorder] Wave 6.1a: integrity & Midnight 12.1.7 hygiene tests for
 * bundled WoW addon sources under `assets/addon/` and `assets/addon/manifest.json`.
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');
const ADDON_ROOT = path.join(REPO_ROOT, 'assets', 'addon');
const MANIFEST_PATH = path.join(ADDON_ROOT, 'manifest.json');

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
  const manifest = JSON.parse(
    fs.readFileSync(MANIFEST_PATH, 'utf8'),
  ) as Manifest;

  it('has valid version, Midnight 12.1.7 interfaceVersion, and exact SHA-256 hashes for every file', () => {
    expect(manifest.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(manifest.interfaceVersion).toBe('120107');

    const diskFiles = walkAddonFiles(ADDON_ROOT);
    const manifestFiles = Object.keys(manifest.files).sort();
    expect(manifestFiles).toEqual(diskFiles);

    for (const rel of diskFiles) {
      const actual = sha256Hex(fs.readFileSync(path.join(ADDON_ROOT, rel)));
      expect(manifest.files[rel]).toBe(actual);
    }
  });

  it('lists every .lua file referenced by each .toc and declares Interface 120107', () => {
    const tocFiles = Object.keys(manifest.files).filter((f) =>
      f.endsWith('.toc'),
    );
    expect(tocFiles).toEqual([
      'RoomForty/RoomForty.toc',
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
        expect(Object.hasOwn(manifest.files, relPath)).toBe(true);
        expect(fs.existsSync(path.join(ADDON_ROOT, relPath))).toBe(true);
      }
    }
  });

  it('never calls Midnight 12.1 removed WoW globals or Lua 5.2+ constructs', () => {
    const luaFiles = Object.keys(manifest.files).filter((f) =>
      f.endsWith('.lua'),
    );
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
