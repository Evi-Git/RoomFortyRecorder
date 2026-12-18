#!/usr/bin/env node
/**
 * [RoomFortyRecorder] Builds the files for an addon-only GitHub release
 * (`addon-v<version>`, see `.github/workflows/addon-release.yml`):
 *
 *   <out>/roomforty-addon-<version>.json         { format, manifest, files: { rel: base64 } }
 *   <out>/roomforty-addon-<version>.json.sha256  "<sha256>  roomforty-addon-<version>.json"
 *
 * The Toolkit downloads both, checks the bundle against the .sha256 and every
 * file against the manifest, then installs it like the addon built into the app.
 *
 * Usage: node tools/addon/build-release.mjs [--out dist-addon]
 * Prints the version on the last line.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ADDON_ROOT = path.join(ROOT, 'assets', 'addon');
const outIdx = process.argv.indexOf('--out');
const OUT = path.resolve(ROOT, outIdx > 0 ? process.argv[outIdx + 1] : 'dist-addon');

const sha256Hex = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

const manifest = JSON.parse(fs.readFileSync(path.join(ADDON_ROOT, 'manifest.json'), 'utf8'));
if (!/^\d+\.\d+\.\d+$/.test(manifest.version)) {
  throw new Error(`Addon version must be x.y.z, got ${manifest.version}`);
}
const files = {};
for (const [rel, hash] of Object.entries(manifest.files)) {
  const bytes = fs.readFileSync(path.join(ADDON_ROOT, rel));
  if (sha256Hex(bytes) !== hash) {
    throw new Error(`${rel} does not match manifest.json. Run: node tools/addon/build-manifest.mjs`);
  }
  files[rel] = bytes.toString('base64');
}

const name = `roomforty-addon-${manifest.version}.json`;
const bundle = Buffer.from(`${JSON.stringify({ format: 1, manifest, files })}\n`, 'utf8');
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, name), bundle);
fs.writeFileSync(path.join(OUT, `${name}.sha256`), `${sha256Hex(bundle)}  ${name}\n`);
console.log(`Wrote ${name} (${Object.keys(files).length} files, ${bundle.length} bytes)`);
console.log(manifest.version);
