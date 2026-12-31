// Pre-flight checks for the Release workflow. Fails the run early, with a
// plain-English message, instead of producing an installer that updates from
// the wrong place or overwrites an existing release.

import { execSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { MANIFEST, releasedAddons, sameFiles } from './addon-tags.mjs';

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

const lock = JSON.parse(fs.readFileSync('release/app/package-lock.json', 'utf8'));
const lockVersions = [lock.version, lock.packages?.['']?.version];
if (lockVersions.some((v) => v !== version)) {
  fail(
    `release/app/package-lock.json says ${lockVersions.map((v) => v ?? 'missing').join(' and ')}, but release/app/package.json ` +
      `says ${version}. Set both "version" lines at the top of package-lock.json to ${version}.`,
  );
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

// Every raider's Toolkit checks the bundled addon against manifest.json before
// installing it, so a stale manifest is an installer that can't install the
// addon. This also checks that every .toc and Init.lua have the same version.
const check = spawnSync(process.execPath, ['tools/addon/build-manifest.mjs', '--check'], { encoding: 'utf8' });
if (check.status !== 0) {
  fail(`The addon is not ready to ship. ${(check.stderr || check.error?.message || '').trim()}`);
}

// The addon must not change under a version that is already out: the Toolkit
// then installs it without a word, and /rf ver shows two different addons as
// one version. Compare with the newest Toolkit and addon release tags.
const addon = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
let released;
try {
  released = releasedAddons();
} catch (error) {
  fail(`Could not compare the addon with the released tags, so nothing was checked: ${error.message}`);
}
for (const { name, manifest } of released) {
  if (manifest && manifest.version === addon.version && !sameFiles(manifest, addon)) {
    fail(
      `The addon files changed since ${name}, but the addon version is still ${addon.version}. ` +
        'Bump the addon version first (every .toc and RoomForty/Init.lua, then ' +
        'node tools/addon/build-manifest.mjs), then run the Release workflow again.',
    );
  }
}

console.log(`OK: building ${tag}, updates will be served from ${repoOwner}/${repoName}.`);
