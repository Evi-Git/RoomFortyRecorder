// Unit tests for check-release.mjs: `node --test .github/scripts/check-release.test.mjs`
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'check-release.mjs');

const git = (cwd, ...args) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], {
    cwd,
    stdio: 'pipe',
  });

const write = (dir, file, value) => {
  fs.mkdirSync(path.join(dir, path.dirname(file)), { recursive: true });
  fs.writeFileSync(path.join(dir, file), JSON.stringify(value));
};

// A repo released as v1.0.0 with addon 0.2.5, then `next` committed on top and
// checked from a shallow, tagless clone like the workflow's checkout.
const run = (t, next, addonTag) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'check-release-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const origin = path.join(root, 'origin');
  fs.mkdirSync(origin);
  git(origin, 'init', '-q', '-b', 'main');
  const commit = (version, addon) => {
    write(origin, 'package.json', { build: { publish: { provider: 'github', owner: 'o', repo: 'r' } } });
    write(origin, 'release/app/package.json', { version });
    write(origin, 'assets/addon/manifest.json', addon);
    git(origin, 'add', '-A');
    git(origin, 'commit', '-qm', version);
  };
  commit('1.0.0', { version: '0.2.5', files: { 'RoomForty/Init.lua': 'aa' } });
  git(origin, 'tag', 'v1.0.0');
  if (addonTag) {
    commit('1.0.0', addonTag);
    git(origin, 'tag', `addon-v${addonTag.version}`);
  }
  commit('1.0.1', next);
  const clone = path.join(root, 'clone');
  git(root, 'clone', '-q', '--depth=1', '--no-tags', pathToFileURL(origin).href, clone);
  return spawnSync(process.execPath, [script], {
    cwd: clone,
    encoding: 'utf8',
    env: { ...process.env, GITHUB_REPOSITORY: 'o/r' },
  });
};

test('unchanged addon files pass', (t) => {
  const res = run(t, { version: '0.2.5', files: { 'RoomForty/Init.lua': 'aa' } });
  assert.equal(res.status, 0, res.stderr);
});

test('changed addon files under the released version are refused', (t) => {
  const res = run(t, { version: '0.2.5', files: { 'RoomForty/Init.lua': 'bb' } });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /since v1\.0\.0.*Bump the addon version first/);
});

test('a bumped addon version passes', (t) => {
  const res = run(t, { version: '0.2.6', files: { 'RoomForty/Init.lua': 'bb' } });
  assert.equal(res.status, 0, res.stderr);
});

test('an addon-only release tag counts too', (t) => {
  const res = run(
    t,
    { version: '0.2.6', files: { 'RoomForty/Init.lua': 'cc' } },
    { version: '0.2.6', files: { 'RoomForty/Init.lua': 'bb' } },
  );
  assert.equal(res.status, 1);
  assert.match(res.stderr, /since addon-v0\.2\.6/);
});
