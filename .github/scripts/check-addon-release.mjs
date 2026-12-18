// Pre-flight checks for the Addon Release workflow. An addon release goes live
// for every raider within ~30 minutes, with no publish step, so this refuses
// anything that isn't a clean, new, documented version from main.
//
// Writes the release notes (the version's section of docs/ADDON_CHANGELOG.md)
// to the path given as the first argument.

import { execSync } from 'node:child_process';
import fs from 'node:fs';

const fail = (message) => {
  console.error(`\n::error::${message}\n`);
  process.exit(1);
};

const notesPath = process.argv[2];
if (!notesPath) fail('Usage: check-addon-release.mjs <notes-out-path>');

if (process.env.GITHUB_REF && process.env.GITHUB_REF !== 'refs/heads/main') {
  fail(`Addon releases run from main only (this run is on ${process.env.GITHUB_REF}).`);
}

const manifest = JSON.parse(fs.readFileSync('assets/addon/manifest.json', 'utf8'));
const version = manifest.version;
if (!/^\d+\.\d+\.\d+$/.test(version || '')) {
  fail(`assets/addon/manifest.json has an invalid version: "${version}". Use e.g. 0.2.1.`);
}

if (manifest.minToolkit !== undefined && !/^\d+\.\d+\.\d+$/.test(String(manifest.minToolkit))) {
  // Toolkits treat an unreadable minimum as "any Toolkit can run it".
  fail(`## X-RoomForty-MinToolkit is "${manifest.minToolkit}". Use a Toolkit version like 1.9.194.`);
}

// Every .toc in the bundle, so new plugins (_Loot, _Timers, ...) are checked too.
const tocFiles = Object.keys(manifest.files || {}).filter((f) => f.toLowerCase().endsWith('.toc'));
if (tocFiles.length === 0) fail('assets/addon/manifest.json lists no .toc files.');
for (const rel of tocFiles) {
  const file = `assets/addon/${rel}`;
  const v = (fs.readFileSync(file, 'utf8').match(/^##\s*Version:\s*(\S+)/m) || [])[1];
  if (v !== version) fail(`${file} says ## Version ${v}, but the manifest says ${version}. Bump both.`);
}
const initVersion = (fs.readFileSync('assets/addon/RoomForty/Init.lua', 'utf8').match(/RF\.VERSION\s*=\s*"([^"]+)"/) || [])[1];
if (initVersion !== version) fail(`RoomForty/Init.lua has RF.VERSION "${initVersion}", but the manifest says ${version}.`);

const tag = `addon-v${version}`;
const tags = execSync('git ls-remote --tags origin "refs/tags/addon-v*"', { encoding: 'utf8' })
  .split('\n')
  .map((line) => (line.match(/refs\/tags\/addon-v(\d+)\.(\d+)\.(\d+)$/) || []).slice(1).map(Number))
  .filter((parts) => parts.length === 3);
const cmp = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
const mine = version.split('.').map(Number);
if (tags.some((t) => cmp(t, mine) === 0)) {
  fail(`${tag} is already released. Bump the addon version (every .toc and Init.lua) first.`);
}
const newest = tags.sort(cmp).at(-1);
if (newest && cmp(mine, newest) < 0) {
  fail(`${tag} is older than the newest addon release addon-v${newest.join('.')}. Toolkits only move up.`);
}

const changelog = fs.readFileSync('docs/ADDON_CHANGELOG.md', 'utf8');
const escaped = version.replace(/\./g, '\\.');
const section = changelog.match(new RegExp(`^## \\[${escaped}\\][^\\n]*\\n([\\s\\S]*?)(?=^## \\[|(?![\\s\\S]))`, 'm'));
if (!section || !section[1].trim()) {
  fail(`docs/ADDON_CHANGELOG.md has no notes under "## [${version}]". Add them first.`);
}
fs.writeFileSync(notesPath, `${section[1].trim()}\n`);

console.log(`OK: releasing ${tag}${manifest.minToolkit ? ` (needs Toolkit ${manifest.minToolkit}+)` : ''}.`);
