/**
 * [RoomFortyRecorder] Wave 6.8: integrity of the shipped sound pack
 * (`assets/addon-sounds/`), built by `tools/addon/build-sounds.mjs`.
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { TOOLKIT_SOUNDS } from '../../renderer/plans/toolkitSounds';

const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');
const SOUNDS_ROOT = path.join(REPO_ROOT, 'assets', 'addon-sounds');
const PACK = 'RoomForty_Sounds';

const sha256Hex = (buf: Buffer): string =>
  crypto.createHash('sha256').update(buf).digest('hex');

const walk = (dir: string, out: string[] = []): string[] => {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name.startsWith('.')) continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(full, out);
    else out.push(path.relative(SOUNDS_ROOT, full).split(path.sep).join('/'));
  }
  return out;
};

const read = (rel: string) =>
  fs.readFileSync(path.join(SOUNDS_ROOT, rel), 'utf8');

describe('Sound pack manifest', () => {
  const manifest = JSON.parse(read('manifest.json')) as {
    version: string;
    files: Record<string, string>;
  };
  const listed = Object.keys(manifest.files);

  it('hashes every file, all inside the pack folder', () => {
    expect(manifest.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(listed).toEqual(walk(path.join(SOUNDS_ROOT, PACK)).sort());
    expect(listed.every((rel) => rel.startsWith(`${PACK}/`))).toBe(true);
    const wrong = listed.filter(
      (rel) =>
        sha256Hex(fs.readFileSync(path.join(SOUNDS_ROOT, rel))) !==
        manifest.files[rel],
    );
    expect(wrong).toEqual([]);
  });

  it('has no two names that differ only in case', () => {
    expect(new Set(listed.map((rel) => rel.toLowerCase())).size).toBe(
      listed.length,
    );
  });

  it('declares the same Interface as the addon', () => {
    const iface = (toc: string) => toc.match(/^## Interface:.*$/m)?.[0];
    const core = fs.readFileSync(
      path.join(REPO_ROOT, 'assets/addon/RoomForty/RoomForty.toc'),
      'utf8',
    );
    expect(iface(read(`${PACK}/${PACK}.toc`))).toBe(iface(core));
  });

  it('indexes files that exist, and names the alerts the app offers', () => {
    const index = read(`${PACK}/Index.lua`);
    const files = [...index.matchAll(/"((?:Voice|Alerts)\\\\[^"]+)"/g)].map(
      (m) => `${PACK}/${m[1].replace('\\\\', '/')}`,
    );
    expect(files.length).toBeGreaterThan(700);
    expect(files.filter((rel) => !(rel in manifest.files))).toEqual([]);
    expect(files.length).toBe(
      listed.filter((rel) => rel.endsWith('.ogg')).length,
    );

    const alerts = index.slice(index.indexOf('  alerts = {'));
    expect(
      [...alerts.matchAll(/^ {4}\{ "([^"]+)"/gm)].map(
        (m) => `Toolkit: ${m[1]}`,
      ),
    ).toEqual(TOOLKIT_SOUNDS);
  });
});
