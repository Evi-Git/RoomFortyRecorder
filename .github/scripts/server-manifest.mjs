// Writes server-files.sha256 for the Release workflow: the SHA-256 of every
// file in guild-cloud-server/server-files.txt, as stored in git at the commit
// being released. update-server.ps1 refuses to install a release unless every
// file it downloads matches this list, the list was uploaded by GitHub
// Actions, and the release's tag points at the commit named here.
//
// Hashes come from the git blobs, not the working tree: raw.githubusercontent
// serves the blob, and a Windows checkout could differ in line endings.
//
// Usage: node .github/scripts/server-manifest.mjs <out file>

import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const MANIFEST_NAME = 'server-files.sha256';

// Same rule as update-server.ps1: plain file names only, never the secrets file.
const SAFE_NAME = /^[A-Za-z0-9._-]+$/;

export function parseServerFiles(text) {
  const names = String(text)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));
  if (names.length === 0) throw new Error('server-files.txt is empty.');
  const seen = new Set();
  for (const name of names) {
    if (!SAFE_NAME.test(name) || name === '.env' || name === '.' || name === '..') {
      throw new Error(`server-files.txt lists '${name}', which the updater refuses.`);
    }
    if (seen.has(name)) throw new Error(`server-files.txt lists '${name}' twice.`);
    seen.add(name);
  }
  return names;
}

export function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

// files: [{ name, bytes }]. One "key value" pair per line, so the PowerShell
// side can read it with a plain split.
export function buildManifest({ version, commit, files }) {
  if (!/^v\d+\.\d+\.\d+$/.test(version)) throw new Error(`Bad version tag '${version}'.`);
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error(`Bad commit '${commit}'.`);
  const lines = [
    '# Room Forty guild server files. update-server.ps1 checks every file against',
    '# this list before installing it. Made by the Release workflow; do not edit.',
    `version ${version}`,
    `commit ${commit}`,
  ];
  for (const { name, bytes } of files) lines.push(`sha256 ${sha256(bytes)} ${name}`);
  return `${lines.join('\n')}\n`;
}

function gitBlob(commit, path) {
  return execFileSync('git', ['cat-file', 'blob', `${commit}:${path}`], {
    maxBuffer: 64 * 1024 * 1024,
  });
}

function main() {
  const out = process.argv[2];
  if (!out) throw new Error('Usage: node .github/scripts/server-manifest.mjs <out file>');
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  if (process.env.GITHUB_SHA && process.env.GITHUB_SHA !== commit) {
    throw new Error(`Checked-out commit ${commit} is not GITHUB_SHA ${process.env.GITHUB_SHA}.`);
  }
  const app = JSON.parse(gitBlob(commit, 'release/app/package.json').toString('utf8'));
  const names = parseServerFiles(gitBlob(commit, 'guild-cloud-server/server-files.txt'));
  const files = names.map((name) => ({ name, bytes: gitBlob(commit, `guild-cloud-server/${name}`) }));
  fs.writeFileSync(out, buildManifest({ version: `v${app.version}`, commit, files }));
  console.log(`Wrote ${out}: ${files.length} server files at ${commit.slice(0, 7)} for v${app.version}.`);
}

const invoked =
  process.argv[1] &&
  path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
if (invoked) {
  try {
    main();
  } catch (error) {
    console.error(`\n::error::${error.message}\n`);
    process.exit(1);
  }
}
