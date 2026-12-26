// Pre-flight checks for the Release workflow. Fails the run early, with a
// plain-English message, instead of producing an installer that updates from
// the wrong place or overwrites an existing release.

import { execFileSync, execSync } from 'node:child_process';
import fs from 'node:fs';

const fail = (message) => {
  console.error(`\n::error::${message}\n`);
  process.exit(1);
};

const root = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const app = JSON.parse(fs.readFileSync('release/app/package.json', 'utf8'));
const publish = root.build?.publish ?? {};
const [repoOwner, repoName] = (process.env.GITHUB_REPOSITORY || '/').split('/');

if (JSON.stringify(root).includes('YOUR_GITHUB_USERNAME')) {
  fail(
    'package.json still contains YOUR_GITHUB_USERNAME. Replace every occurrence ' +
      'with your GitHub username (see TAKEOVER.md, step 3).',
  );
}

if (
  publish.provider !== 'github' ||
  String(publish.owner).toLowerCase() !== repoOwner.toLowerCase() ||
  String(publish.repo).toLowerCase() !== repoName.toLowerCase()
) {
  fail(
    `package.json "build.publish" points at ${publish.owner}/${publish.repo}, ` +
      `but this workflow is running in ${repoOwner}/${repoName}. Installed apps ` +
      'would look for updates in the wrong repository. Fix build.publish in package.json.',
  );
}

const version = app.version;
if (!/^\d+\.\d+\.\d+$/.test(version || '')) {
  fail(`release/app/package.json has an invalid version: "${version}". Use e.g. 1.4.1.`);
}

const tag = `v${version}`;
const existing = execSync(`git ls-remote --tags origin refs/tags/${tag}`, {
  encoding: 'utf8',
}).trim();
if (existing) {
  fail(
    `${tag} is already released. Bump "version" in release/app/package.json ` +
      'before running the Release workflow again.',
  );
}

// The addon must not change under a version that is already out: the Toolkit
// then installs it without a word, and /rf ver shows two different addons as
// one version. Compare with the newest Toolkit and addon release tags.
const MANIFEST = 'assets/addon/manifest.json';
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
const files = (manifest) => JSON.stringify(Object.entries(manifest.files || {}).sort());
const addon = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
try {
  const newest = {};
  for (const line of git('ls-remote', '--tags', '--refs', 'origin').split('\n')) {
    const m = line.match(/refs\/tags\/((v|addon-v)(\d+)\.(\d+)\.(\d+))$/);
    if (!m) continue;
    const [, name, kind, ...parts] = m;
    const order = parts.map((n) => n.padStart(8, '0')).join('.');
    if (!newest[kind] || order > newest[kind].order) newest[kind] = { name, order };
  }
  // The workflow's checkout is shallow and has no tags: fetch each one by name.
  const depth = git('rev-parse', '--is-shallow-repository').trim() === 'true' ? ['--depth=1'] : [];
  for (const { name } of Object.values(newest)) {
    git('fetch', '--quiet', '--no-tags', ...depth, 'origin', `refs/tags/${name}`);
    // Releases from before the addon have no manifest.
    if (!git('ls-tree', 'FETCH_HEAD', '--', MANIFEST).trim()) continue;
    const released = JSON.parse(git('show', `FETCH_HEAD:${MANIFEST}`));
    if (released.version === addon.version && files(released) !== files(addon)) {
      fail(
        `The addon files changed since ${name}, but the addon version is still ${addon.version}. ` +
          'Bump the addon version first (every .toc and RoomForty/Init.lua, then ' +
          'node tools/addon/build-manifest.mjs), then run the Release workflow again.',
      );
    }
  }
} catch (error) {
  fail(`Could not compare the addon with the released tags, so nothing was checked: ${error.message}`);
}

console.log(`OK: building ${tag}, updates will be served from ${repoOwner}/${repoName}.`);
