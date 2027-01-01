#!/usr/bin/env node
/**
 * [RoomFortyRecorder] Draws `assets/addon/RoomForty/Media/Icons.tga`: the line
 * icons of the `/tk` window, white in one sheet of 32 px cells (tinted in game).
 * Our own drawings, as SVG paths on a 20 x 20 grid. The logo is filled: the 4 and
 * the keyhole of `assets/brand/keyhole-40.svg`. The disc fills its cell: round
 * handles, and the ends of a switch.
 *
 * Usage:
 *   node tools/addon/build-icons.mjs          # write the texture
 *   node tools/addon/build-icons.mjs --check  # exit 1 if the file or the names in Theme.lua differ
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ADDON = path.join(ROOT, 'assets', 'addon', 'RoomForty');
const OUT = path.join(ADDON, 'Media', 'Icons.tga');

const CELL = 32;
const COLS = 8;
const ROWS = 4; // 256 x 128: WoW needs powers of two
const SCALE = CELL / 20;
const STROKE = 1.5 * SCALE;

const ICONS = {
  home: 'M3 9.5L10 3.5l7 6V17h-5v-4.5H8V17H3z',
  bell: 'M10 2.5a5 5 0 0 0-5 5c0 4.5-2 6-2 6h14s-2-1.5-2-6a5 5 0 0 0-5-5zM8.5 16.5a1.7 1.7 0 0 0 3 0',
  note: 'M5 2.5h7l3.5 3.5V17.5H5zM12 2.5V6h3.5M7.5 9.5h5.5M7.5 12.5h5.5',
  timeline: 'M2.5 5h9M6 10h11.5M4 15h7M2.5 2.5v15',
  clock: 'M10 17.5a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM10 6.5v4l2.5 2M8 1.5h4',
  chest: 'M3 8.5h14v8.5H3zM3 8.5l2-5h10l2 5M8 8.5v3h4v-3',
  check: 'M4 10.5l4 4 8-9',
  share: 'M10 12.5V3M6.5 6L10 2.5 13.5 6M3.5 11v6h13v-6',
  invite: 'M8 10a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2 17c0-3.5 2.5-5 6-5s6 1.5 6 5M16 6v5M13.5 8.5h5',
  feast: 'M3 10h14c0 4-3 7-7 7s-7-3-7-7zM7 7c0-1.5 1.5-1.5 1.5-3M11.5 7c0-1.5 1.5-1.5 1.5-3',
  shield: 'M10 2.5l6.5 2.5v5c0 4-2.7 6.5-6.5 7.7C6.2 16.5 3.5 14 3.5 10V5zM7 10l2.2 2.2L13 8',
  heart: 'M10 17s-6.5-4-6.5-8.5A3.5 3.5 0 0 1 10 6.5a3.5 3.5 0 0 1 6.5 2C16.5 13 10 17 10 17zM10 9v4M8 11h4',
  wrench: 'M12.5 3a4 4 0 0 0-3.7 5.5L3 14.3 5.7 17l5.8-5.8A4 4 0 0 0 17 7.5l-2.5 1.5-2-2L14 4.5c-.5-1-1-1.5-1.5-1.5z',
  log: 'M3 4.5h9M3 9h6M3 13.500h4M13.5 17a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM13.5 13.4v.2',
  sound: 'M3 8v4h3l4.5 3.5v-11L6 8zM13.5 7.5a3.5 3.5 0 0 1 0 5M15.5 5a7 7 0 0 1 0 10',
  font: 'M3 16.5L8 4l5 12.5M4.7 12.5h6.6M13.5 16.5l2-5 2 5',
  person: 'M10 9.5a3.3 3.3 0 1 0 0-6.6 3.3 3.3 0 0 0 0 6.6zM3.5 17.5c0-4 3-5.5 6.5-5.5s6.5 1.5 6.5 5.5',
  search: 'M8.5 14a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11zM12.5 12.5L17 17',
  logo: [
    'M21.28 47.65L5.85 47.65L5.85 41.72L19 20.99L28.56 20.99L28.56 41.66L32.41 41.66L32.41 47.65L28.56 47.65L28.56 53L21.28 53L21.28 47.65ZM13.39 41.66L21.45 41.66L21.45 29.07L21.19 29.07L13.39 41.40Z',
    'M36 24a10 10 0 1 1 20 0a10 10 0 1 1 -20 0Z',
    'M40 29L52 29L56 53L36 53Z',
  ],
  move: 'M10 2v16M2 10h16M10 2L7.5 4.5M10 2l2.5 2.5M10 18l-2.5-2.5M10 18l2.5-2.5M2 10l2.5-2.5M2 10l2.5 2.5M18 10l-2.5-2.5M18 10l-2.5 2.5',
  close: 'M5 5l10 10M15 5L5 15',
  down: 'M4.5 7.5L10 13l5.500-5.5',
  right: 'M7.5 4.5L13 10l-5.5 5.5',
  disc: { fill: 'M10 0.3a9.7 9.7 0 1 1 0 19.4 9.7 9.7 0 0 1 0-19.4Z' },
};
// The mark is about 50 x 39 on a 64 grid: as wide as the cell, in its middle.
const MARK_SCALE = 19 / 50.15;
const markPoint = ([x, y]) => [10 + (x - 30.925) * MARK_SCALE, 10 + (y - 33.5) * MARK_SCALE];

/** One SVG path (absolute and relative M L H V C S A Z) as polylines. */
function flatten(d) {
  const lines = [];
  let line = null;
  let [x, y, cx, cy] = [0, 0, 0, 0]; // the pen, and the last curve's second handle
  const to = (nx, ny) => { line.push([nx, ny]); [x, y] = [nx, ny]; };
  const curve = (x1, y1, x2, y2, x3, y3) => {
    const [x0, y0] = [x, y];
    for (let i = 1; i <= 16; i += 1) {
      const t = i / 16;
      const u = 1 - t;
      const mix = (a, b, c, e) => u ** 3 * a + 3 * u * u * t * b + 3 * u * t * t * c + t ** 3 * e;
      to(mix(x0, x1, x2, x3), mix(y0, y1, y2, y3));
    }
    [cx, cy] = [x2, y2];
  };
  // Circles only (rx = ry), which is all the drawings use.
  const arc = (radius, large, sweep, ex, ey) => {
    const [x0, y0] = [x, y];
    const half = Math.hypot(ex - x0, ey - y0) / 2;
    const r = Math.max(radius, half);
    const side = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, r * r - half * half)) / (2 * half);
    const mx = (x0 + ex) / 2 - side * (ey - y0);
    const my = (y0 + ey) / 2 + side * (ex - x0);
    const from = Math.atan2(y0 - my, x0 - mx);
    let turn = Math.atan2(ey - my, ex - mx) - from;
    if (sweep && turn < 0) turn += 2 * Math.PI;
    if (!sweep && turn > 0) turn -= 2 * Math.PI;
    for (let i = 1; i <= 24; i += 1) {
      const a = from + (turn * i) / 24;
      to(mx + r * Math.cos(a), my + r * Math.sin(a));
    }
  };
  for (const [, letter, rest] of d.matchAll(/([a-zA-Z])([^a-zA-Z]*)/g)) {
    const n = (rest.match(/-?(?:\d+\.?\d*|\.\d+)/g) ?? []).map(Number);
    const kind = letter.toUpperCase();
    const size = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, A: 7, Z: 0 }[kind];
    if (size === undefined || (size ? n.length % size : n.length)) throw new Error(`Bad path: ${letter}${rest}`);
    for (let i = 0; i < Math.max(1, size ? n.length / size : 1); i += 1) {
      const v = n.slice(i * size, (i + 1) * size);
      const [bx, by] = letter === kind ? [0, 0] : [x, y];
      if (kind === 'M' && i === 0) { line = []; lines.push(line); to(bx + v[0], by + v[1]); }
      else if (kind === 'M' || kind === 'L') to(bx + v[0], by + v[1]);
      else if (kind === 'H') to(bx + v[0], y);
      else if (kind === 'V') to(x, by + v[0]);
      else if (kind === 'C') curve(bx + v[0], by + v[1], bx + v[2], by + v[3], bx + v[4], by + v[5]);
      else if (kind === 'S') curve(2 * x - cx, 2 * y - cy, bx + v[0], by + v[1], bx + v[2], by + v[3]);
      else if (kind === 'A') arc(v[0], v[3], v[4], bx + v[5], by + v[6]);
      else if (kind === 'Z') to(...line[0]);
      if (kind !== 'C' && kind !== 'S') [cx, cy] = [x, y];
    }
  }
  return lines;
}

function distance(px, py, [ax, ay], [bx, by]) {
  const [dx, dy] = [bx - ax, by - ay];
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

/** How far a point is from the nearest line. */
function nearest(px, py, lines) {
  let near = Infinity;
  for (const line of lines) {
    for (let i = 1; i < line.length; i += 1) near = Math.min(near, distance(px, py, line[i - 1], line[i]));
  }
  return near;
}

/** Is it inside a filled shape? A line within another one is a hole. */
function inside(px, py, lines) {
  let odd = false;
  for (const line of lines) {
    for (let i = 1; i < line.length; i += 1) {
      const [[ax, ay], [bx, by]] = [line[i - 1], line[i]];
      if (ay > py !== by > py && px < ax + ((py - ay) * (bx - ax)) / (by - ay)) odd = !odd;
    }
  }
  return odd;
}

const clamp = (v) => Math.max(0, Math.min(1, v));

/** How much of a pixel an icon covers: `(x, y)` in, 0 to 1 out. */
function painter(icon) {
  if (typeof icon === 'string') {
    const lines = flatten(icon);
    return (x, y) => clamp(STROKE / 2 - nearest(x, y, lines) * SCALE + 0.5);
  }
  if (!Array.isArray(icon)) {
    const lines = flatten(icon.fill);
    return (x, y) => clamp(nearest(x, y, lines) * SCALE * (inside(x, y, lines) ? 1 : -1) + 0.5);
  }
  const shapes = icon.map((d) => flatten(d).map((line) => line.map(markPoint)));
  return (x, y) => Math.max(...shapes.map((s) => clamp(nearest(x, y, s) * SCALE * (inside(x, y, s) ? 1 : -1) + 0.5)));
}

const names = Object.keys(ICONS);
if (names.length > COLS * ROWS) throw new Error('The sheet is full: make it bigger here and in Theme.lua.');
const [width, height] = [COLS * CELL, ROWS * CELL];
const header = Buffer.alloc(18);
header[2] = 2; // uncompressed true colour
header.writeUInt16LE(width, 12);
header.writeUInt16LE(height, 14);
header[16] = 32; // BGRA
header[17] = 8; // 8 alpha bits, last row first
const pixels = Buffer.alloc(width * height * 4, 255);
for (let i = 3; i < pixels.length; i += 4) pixels[i] = 0;
names.forEach((name, index) => {
  const cover = painter(ICONS[name]);
  for (let y = 0; y < CELL; y += 1) {
    for (let x = 0; x < CELL; x += 1) {
      const alpha = cover((x + 0.5) / SCALE, (y + 0.5) / SCALE);
      const at = ((height - 1 - Math.floor(index / COLS) * CELL - y) * width + (index % COLS) * CELL + x) * 4;
      pixels[at + 3] = Math.round(alpha * 255);
    }
  }
});
const tga = Buffer.concat([header, pixels]);

const inTheme = /local ICONS = \{([^}]*)\}/.exec(fs.readFileSync(path.join(ADDON, 'Theme.lua'), 'utf8'));
const themeNames = [...(inTheme?.[1] ?? '').matchAll(/"([^"]+)"/g)].map((m) => m[1]);
if (themeNames.join() !== names.join()) {
  console.error(`ICONS in Theme.lua must list: ${names.map((n) => `"${n}"`).join(', ')}`);
  process.exit(1);
}
if (process.argv.includes('--check')) {
  if (!fs.existsSync(OUT) || !fs.readFileSync(OUT).equals(tga)) {
    console.error('Icons.tga is out of date. Run: node tools/addon/build-icons.mjs');
    process.exit(1);
  }
  console.log(`Icons.tga OK (${names.length} icons)`);
} else {
  fs.writeFileSync(OUT, tga);
  console.log(`Wrote ${path.relative(ROOT, OUT)} (${names.length} icons, ${tga.length} bytes)`);
}
