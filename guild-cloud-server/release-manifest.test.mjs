import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  MANIFEST_NAME,
  buildManifest,
  parseServerFiles,
  sha256,
} from '../.github/scripts/server-manifest.mjs';

// The Release workflow writes server-files.sha256 and update-server.ps1
// checks every file against it. These tests keep the two sides in step.

const dir = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(dir, '..');
const script = path.join(root, '.github', 'scripts', 'server-manifest.mjs');
const updater = fs.readFileSync(path.join(dir, 'update-server.ps1'), 'utf8');
const workflow = fs.readFileSync(path.join(root, '.github', 'workflows', 'release.yml'), 'utf8');

// Every line update-server.ps1's Read-Manifest accepts, and nothing else.
const UPDATER_LINE =
  /^(#.*|version v\d+\.\d+\.\d+|commit [0-9a-f]{40}|sha256 [0-9a-f]{64} [A-Za-z0-9._-]+)$/;

test('buildManifest writes lines the updater reads', () => {
  const text = buildManifest({
    version: 'v1.9.170',
    commit: 'a'.repeat(40),
    files: [
      { name: 'server.mjs', bytes: Buffer.from('console.log(1)\n') },
      { name: 'update-server.cmd', bytes: Buffer.from('@echo off\r\n') },
    ],
  });
  const lines = text.trimEnd().split('\n');
  for (const line of lines) assert.match(line, UPDATER_LINE);
  assert.ok(lines.includes('version v1.9.170'));
  assert.ok(lines.includes(`commit ${'a'.repeat(40)}`));
  assert.ok(lines.includes(`sha256 ${sha256(Buffer.from('@echo off\r\n'))} update-server.cmd`));
  assert.ok(text.endsWith('\n') && !text.includes('\r'));
});

test('buildManifest refuses a bad version or commit', () => {
  assert.throws(() => buildManifest({ version: '1.9.170', commit: 'a'.repeat(40), files: [] }));
  assert.throws(() => buildManifest({ version: 'v1.9.170', commit: 'abc', files: [] }));
  assert.throws(() => buildManifest({ version: 'v1.9.170', commit: 'A'.repeat(40), files: [] }));
});

test('parseServerFiles refuses what the updater refuses', () => {
  assert.deepEqual(parseServerFiles('# c\nserver.mjs\r\n\n .env.example \n'), ['server.mjs', '.env.example']);
  assert.throws(() => parseServerFiles('# only a comment\n'), /empty/);
  assert.throws(() => parseServerFiles('.env\n'), /refuses/);
  assert.throws(() => parseServerFiles('..\n'), /refuses/);
  assert.throws(() => parseServerFiles('sub/dir.mjs\n'), /refuses/);
  assert.throws(() => parseServerFiles('a b.mjs\n'), /refuses/);
  assert.throws(() => parseServerFiles('a.mjs\na.mjs\n'), /twice/);
});

test('the real server-files.txt makes a list for HEAD', () => {
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rf-sums-')), MANIFEST_NAME);
  const env = { ...process.env };
  delete env.GITHUB_SHA;
  execFileSync(process.execPath, [script, out], { cwd: root, env, stdio: 'pipe' });
  const text = fs.readFileSync(out, 'utf8');
  const listed = parseServerFiles(fs.readFileSync(path.join(dir, 'server-files.txt'), 'utf8'));
  const named = text
    .split('\n')
    .filter((l) => l.startsWith('sha256 '))
    .map((l) => l.split(' ')[2]);
  assert.deepEqual(named, listed);
  for (const line of text.trimEnd().split('\n')) assert.match(line, UPDATER_LINE);
});

test('update-server.ps1 and release.yml agree on the list', () => {
  assert.ok(updater.includes(`$ManifestName = '${MANIFEST_NAME}'`));
  assert.ok(updater.includes("$TrustedUploader = 'github-actions[bot]'"));
  // Same file-name rule on both sides.
  assert.ok(updater.includes("$file -notmatch '^[A-Za-z0-9._-]+$'"));
  assert.ok(workflow.includes(`node .github/scripts/server-manifest.mjs release/build/${MANIFEST_NAME}`));
  // Uploaded on both paths (new draft and updated draft), and the updated
  // draft is re-pointed at the commit being built.
  assert.equal(workflow.match(/gh release (create|upload) [^\n]*latest\.yml "\$sums"/g)?.length, 2);
  assert.ok(workflow.includes('gh release edit "$tag" --target "${{ github.sha }}"'));
  // Windows PowerShell 5.1 reads a BOM-less script as the ANSI code page.
  assert.ok(!/[^\x00-\x7f]/.test(updater), 'update-server.ps1 must stay plain ASCII');
});
