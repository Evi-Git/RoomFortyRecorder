// Pre-flight checks for the Addon Release workflow. An addon release goes live
// for every raider within ~30 minutes, with no publish step, so this refuses
// anything that isn't a clean, new, documented version from main.
//
// Writes the release notes (the version's section of docs/ADDON_CHANGELOG.md)
// to the path given as the first argument.

import fs from 'node:fs';
import { compareVersions, releasedAddons, sameFiles } from './addon-tags.mjs';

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
let released;
try {
  released = releasedAddons();
} catch (error) {
  fail(`Could not compare the addon with the released tags, so nothing was checked: ${error.message}`);
}
for (const { name, kind, version: tagged, manifest: out } of released) {
  const theirs = kind === 'addon-v' ? tagged : out?.version;
  if (!theirs) continue;
  const order = compareVersions(version, theirs);
  if (order === 0 && kind === 'addon-v') {
    fail(`${tag} is already released. Bump the addon version (every .toc and Init.lua) first.`);
  }
  // Releasing the very addon a Toolkit release carries is fine: it reaches
  // raiders who haven't updated the Toolkit yet.
  if (order === 0 && !sameFiles(out, manifest)) {
    fail(
      `Toolkit ${name} already carries addon ${version} with different files. ` +
        'Bump the addon version (every .toc and Init.lua) first.',
    );
  }
  if (order < 0) fail(`${tag} is older than addon ${theirs} in ${name}. Addon versions only move up.`);
}

const changelog = fs.readFileSync('docs/ADDON_CHANGELOG.md', 'utf8');
const escaped = version.replace(/\./g, '\\.');
const section = changelog.match(new RegExp(`^## \\[${escaped}\\][^\\n]*\\n([\\s\\S]*?)(?=^## \\[|(?![\\s\\S]))`, 'm'));
if (!section || !section[1].trim()) {
  fail(`docs/ADDON_CHANGELOG.md has no notes under "## [${version}]". Add them first.`);
}
fs.writeFileSync(notesPath, `${section[1].trim()}\n`);

console.log(`OK: releasing ${tag}${manifest.minToolkit ? ` (needs Toolkit ${manifest.minToolkit}+)` : ''}.`);
