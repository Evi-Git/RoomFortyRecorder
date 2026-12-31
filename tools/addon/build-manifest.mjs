#!/usr/bin/env node
/**
 * [RoomFortyRecorder] Wave 6: deterministic `assets/addon/manifest.json`
 * generator and integrity checker.
 *
 * Usage:
 *   node tools/addon/build-manifest.mjs          # regenerate assets/addon/manifest.json
 *   node tools/addon/build-manifest.mjs --check  # exit 1 if manifest.json is stale
 *   node tools/addon/build-manifest.mjs --check-versions  # only the version check
 *
 * Only release PRs commit manifest.json, so it may be stale on main.
 *
 * All three refuse when a .toc or RoomForty/Init.lua has another version than
 * RoomForty.toc: the suite has one version.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ADDON_ROOT = path.join(ROOT, 'assets', 'addon');
const MANIFEST_PATH = path.join(ADDON_ROOT, 'manifest.json');
const CORE_TOC = path.join(ADDON_ROOT, 'RoomForty', 'RoomForty.toc');

const sha256Hex = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

const parseCoreTocMeta = () => {
  const raw = fs.readFileSync(CORE_TOC, 'utf8');
  const verMatch = raw.match(/^##\s*Version:\s*(.+)$/m);
  // The whole list: the Toolkit writes it into RoomForty_Data.toc, and WoW calls an
  // addon out of date on a game version it doesn't name.
  const ifaceMatch = raw.match(/^##\s*Interface:\s*(\d+(?:\s*,\s*\d+)*)/m);
  // Oldest Toolkit that can run this addon (it reads Data.lua the Toolkit writes).
  // Toolkits older than this skip a downloaded addon release.
  const minToolkitMatch = raw.match(/^##\s*X-RoomForty-MinToolkit:\s*(\S+)/m);
  if (!verMatch) throw new Error('RoomForty.toc is missing ## Version');
  if (!ifaceMatch) throw new Error('RoomForty.toc is missing ## Interface');
  return {
    version: verMatch[1].trim(),
    interfaceVersion: ifaceMatch[1].trim(),
    minToolkit: minToolkitMatch ? minToolkitMatch[1].trim() : undefined,
  };
};

const walkFiles = (dir, base = dir, out = []) => {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const ent of entries) {
    if (ent.name.startsWith('.')) continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      walkFiles(full, base, out);
    } else if (ent.isFile()) {
      const rel = path.relative(base, full).split(path.sep).join('/');
      if (rel === 'manifest.json') continue;
      out.push(rel);
    }
  }
  return out;
};

const buildManifest = () => {
  const { version, interfaceVersion, minToolkit } = parseCoreTocMeta();
  const relFiles = walkFiles(ADDON_ROOT);
  const files = {};
  for (const rel of relFiles) {
    files[rel] = sha256Hex(fs.readFileSync(path.join(ADDON_ROOT, rel)));
  }
  return minToolkit ? { version, interfaceVersion, minToolkit, files } : { version, interfaceVersion, files };
};

/** Every file whose version isn't the suite's, as one line each. */
const versionProblems = ({ version, files }) => {
  const found = Object.keys(files)
    .filter((rel) => rel.toLowerCase().endsWith('.toc'))
    .map((rel) => [rel, /^##\s*Version:\s*(\S+)/m]);
  found.push(['RoomForty/Init.lua', /^\s*RF\.VERSION\s*=\s*"([^"]+)"/m]);
  return found.flatMap(([rel, pattern]) => {
    const full = path.join(ADDON_ROOT, rel);
    const theirs = fs.existsSync(full) ? fs.readFileSync(full, 'utf8').match(pattern)?.[1] : undefined;
    return theirs === version ? [] : [`assets/addon/${rel} has ${theirs ? `version ${theirs}` : 'no version'}`];
  });
};

const checkOnly = process.argv.includes('--check');
const manifest = buildManifest();
const expected = `${JSON.stringify(manifest, null, 2)}\n`;

const problems = versionProblems(manifest);
if (problems.length > 0) {
  console.error(`RoomForty.toc says ${manifest.version}, but ${problems.join('; ')}. Use one version everywhere.`);
  process.exit(1);
}

if (process.argv.includes('--check-versions')) {
  console.log(`Addon versions OK (${manifest.version})`);
} else if (checkOnly) {
  let actual = '';
  try {
    actual = fs.readFileSync(MANIFEST_PATH, 'utf8');
  } catch {
    console.error('assets/addon/manifest.json is missing. Run: node tools/addon/build-manifest.mjs');
    process.exit(1);
  }
  if (actual !== expected) {
    console.error('assets/addon/manifest.json is out of date. Run: node tools/addon/build-manifest.mjs');
    process.exit(1);
  }
  console.log(`manifest.json OK (${Object.keys(JSON.parse(expected).files).length} files)`);
} else {
  fs.writeFileSync(MANIFEST_PATH, expected, 'utf8');
  const parsed = JSON.parse(expected);
  console.log(`Wrote assets/addon/manifest.json v${parsed.version} (Interface ${parsed.interfaceVersion}, ${Object.keys(parsed.files).length} files)`);
}
