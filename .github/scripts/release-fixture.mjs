// A throwaway repo for the release pre-flight tests: releases with their addon,
// then a last commit checked from a shallow, tagless clone like the workflow's.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BUILD_MANIFEST = 'tools/addon/build-manifest.mjs';

const git = (cwd, ...args) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], {
    cwd,
    stdio: 'pipe',
  });

const write = (dir, file, text) => {
  fs.mkdirSync(path.join(dir, path.dirname(file)), { recursive: true });
  fs.writeFileSync(path.join(dir, file), text);
};

/**
 * One commit: `version` is the Toolkit's (`lock` = package-lock.json's when it
 * differs), `addon` the suite's version, `lua` its code. `edit(dir)` changes
 * files after manifest.json was built. `tag` releases the commit.
 */
const commit = (dir, { version = '1.0.0', lock = version, addon = '0.2.5', lua = 'a', edit, tag }) => {
  write(dir, 'package.json', JSON.stringify({ build: { publish: { provider: 'github', owner: 'o', repo: 'r' } } }));
  write(dir, 'release/app/package.json', JSON.stringify({ version }));
  write(dir, 'release/app/package-lock.json', JSON.stringify({ version, packages: { '': { version: lock } } }));
  const toc = `## Interface: 120107\n## Version: ${addon}\n`;
  write(dir, 'assets/addon/RoomForty/RoomForty.toc', toc);
  write(dir, 'assets/addon/RoomForty_Loot/RoomForty_Loot.toc', toc);
  write(dir, 'assets/addon/RoomForty/Init.lua', `RF.VERSION = "${addon}"\n-- ${lua}\n`);
  write(dir, 'docs/ADDON_CHANGELOG.md', `# Changelog\n\n## [${addon}] - 2026-01-01\n- Notes for ${addon}\n`);
  write(dir, BUILD_MANIFEST, fs.readFileSync(path.join(HERE, '..', '..', BUILD_MANIFEST)));
  execFileSync(process.execPath, [BUILD_MANIFEST], { cwd: dir, stdio: 'pipe' });
  edit?.(dir);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', `${version} / ${addon}`, '--allow-empty');
  if (tag) git(dir, 'tag', tag);
};

/** Commit each of `commits` in order, then run `script` on the last one. */
export const runOn = (t, script, commits, args = []) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'release-fixture-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const origin = path.join(root, 'origin');
  fs.mkdirSync(origin);
  git(origin, 'init', '-q', '-b', 'main');
  for (const c of commits) commit(origin, c);
  const clone = path.join(root, 'clone');
  git(root, 'clone', '-q', '--depth=1', '--no-tags', pathToFileURL(origin).href, clone);
  return spawnSync(process.execPath, [path.join(HERE, script), ...args.map((a) => path.join(root, a))], {
    cwd: clone,
    encoding: 'utf8',
    env: { ...process.env, GITHUB_REPOSITORY: 'o/r', GITHUB_REF: 'refs/heads/main' },
  });
};

/** Replace `from` with `to` in one file (for `edit`). */
export const change = (file, from, to) => (dir) => {
  const full = path.join(dir, file);
  fs.writeFileSync(full, fs.readFileSync(full, 'utf8').replace(from, to));
};
