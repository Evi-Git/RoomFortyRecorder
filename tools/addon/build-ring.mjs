#!/usr/bin/env node
/**
 * [RoomFortyRecorder] Draws `assets/addon/RoomForty/Media/Ring.tga`: the hollow
 * white ring that circle reminders sweep away (tinted in game).
 *
 * Usage:
 *   node tools/addon/build-ring.mjs          # write the texture
 *   node tools/addon/build-ring.mjs --check  # exit 1 if the file differs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = path.join(ROOT, 'assets', 'addon', 'RoomForty', 'Media', 'Ring.tga');

const SIZE = 128; // WoW needs a power of two
const OUTER = 62;
const THICKNESS = 8;

const header = Buffer.alloc(18);
header[2] = 2; // uncompressed true colour
header.writeUInt16LE(SIZE, 12);
header.writeUInt16LE(SIZE, 14);
header[16] = 32; // BGRA
header[17] = 8; // 8 alpha bits

const pixels = Buffer.alloc(SIZE * SIZE * 4, 255);
const clamp = (v) => Math.max(0, Math.min(1, v));
for (let y = 0; y < SIZE; y += 1) {
  for (let x = 0; x < SIZE; x += 1) {
    const r = Math.hypot(x + 0.5 - SIZE / 2, y + 0.5 - SIZE / 2);
    // One pixel of falloff on both edges.
    const alpha = clamp(OUTER - r + 0.5) * clamp(r - (OUTER - THICKNESS) + 0.5);
    pixels[(y * SIZE + x) * 4 + 3] = Math.round(alpha * 255);
  }
}
const tga = Buffer.concat([header, pixels]);

if (process.argv.includes('--check')) {
  if (!fs.existsSync(OUT) || !fs.readFileSync(OUT).equals(tga)) {
    console.error('Ring.tga is out of date. Run: node tools/addon/build-ring.mjs');
    process.exit(1);
  }
  console.log('Ring.tga OK');
} else {
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, tga);
  console.log(`Wrote ${path.relative(ROOT, OUT)} (${tga.length} bytes)`);
}
