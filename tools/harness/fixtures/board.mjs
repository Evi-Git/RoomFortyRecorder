// Example data for the strategy board scenes: a made-up raid team, a made-up
// boss plan and a map picture drawn here. No real raiders, plans or pictures.
import zlib from 'node:zlib';

const TEAM = [
  ['Alder', 'WARRIOR', 73, 'tank'], ['Birch', 'PALADIN', 66, 'tank'],
  ['Cedar', 'PRIEST', 257, 'healer'], ['Dahlia', 'SHAMAN', 264, 'healer'], ['Elm', 'DRUID', 105, 'healer'], ['Fern', 'EVOKER', 1468, 'healer'],
  ['Gorse', 'ROGUE', 259, 'melee'], ['Hazel', 'DEMONHUNTER', 577, 'melee'], ['Iris', 'DEATHKNIGHT', 252, 'melee'], ['Juniper', 'MONK', 269, 'melee'], ['Kelp', 'WARRIOR', 72, 'melee'], ['Larch', 'PALADIN', 70, 'melee'],
  ['Maple', 'MAGE', 63, 'ranged'], ['Nettle', 'WARLOCK', 267, 'ranged'], ['Oak', 'HUNTER', 254, 'ranged'], ['Poplar', 'DRUID', 102, 'ranged'], ['Quince', 'SHAMAN', 262, 'ranged'], ['Rowan', 'PRIEST', 258, 'ranged'], ['Sorrel', 'EVOKER', 1467, 'ranged'], ['Thistlewood', 'MAGE', 64, 'ranged'],
];
const pid = (i) => `pboard${String(i).padStart(3, '0')}`;
export const boardCid = (i) => `hboard${String(i).padStart(3, '0')}`;
/** Someone who left the roster. */
const LEFT = 'hboardgone';

export const BOARD_ENCOUNTER = 9001;
export const BOARD_GUIDE = `${BOARD_ENCOUNTER}-16`;
export const BOARD_BOSS_NAME = 'The Example Warden';

const set = (path, value) => ({ op: 'set', path, value });

/** The raid team; Cedar's card is the harness user's (`me`, a Discord id). */
export const boardRosterOps = (me) => [
  ...TEAM.map(([name, , , role], i) => set(['players', pid(i)], { name, role, discordId: i === 2 ? me : null, note: '', order: i })),
  ...TEAM.map(([name, cls, spec], i) => set(['chars', boardCid(i)], { player: pid(i), name, realm: 'Area52', class: cls, spec, status: 'main' })),
];

const GROUPS = {
  gsoakone: { name: 'Soak 1', color: 'blue', who: [2, 6, 7, 12, 13].map(boardCid) },
  gsoaktwo: { name: 'Soak 2', color: 'orange', who: [3, 8, 9, 14, 15].map(boardCid) },
  gleftsid: { name: 'Left side', color: 'green', who: [0, 4, 10, 16, 17].map(boardCid) },
};

/** A guide of four pages in two phases. `pic` is the name of a saved picture, for the first page. */
export const boardGuideOps = (pic, shown = true) => {
  const items = {};
  let n = 0;
  const add = (place, kind, x, y, more = {}) => {
    n += 1;
    items[`iboard${String(n).padStart(3, '0')}`] = { ...place, kind, x, y, z: n, ...more };
  };
  const one = { phase: 'Phase 1' };
  const two = { phase: 'Phase 2' };
  add(one, 'boss', 0.5, 0.42, { label: 'Warden', rot: 0 });
  add(one, 'marker', 0.3, 0.2, { mark: 1 });
  add(one, 'marker', 0.7, 0.2, { mark: 3 });
  const spread = { page: 'pagepull1' };
  add(spread, 'cone', 0.5, 0.42, { w: 0.2, angle: 70, color: 'red', label: 'Breath' });
  TEAM.forEach((_, i) => {
    if (i < 2) add(spread, 'raider', 0.44 + i * 0.12, 0.2, { cid: boardCid(i), ...(i === 0 ? { label: 'Pulls' } : {}) });
    else {
      // Two rows of nine below the boss.
      const back = i > 10;
      const col = back ? i - 11 : i - 2;
      add(spread, 'raider', 0.14 + col * 0.09, back ? 0.86 : 0.68, { cid: boardCid(i) });
    }
  });
  const soak = { page: 'pagesoak1' };
  add(soak, 'circle', 0.22, 0.62, { w: 0.18, color: 'blue', label: 'Soak 1' });
  add(soak, 'circle', 0.78, 0.62, { w: 0.18, color: 'orange', label: 'Soak 2' });
  add(soak, 'group', 0.22, 0.87, { gid: 'gsoakone' });
  add(soak, 'group', 0.78, 0.87, { gid: 'gsoaktwo' });
  add(soak, 'arrow', 0.45, 0.6, { x2: 0.33, y2: 0.62, color: 'blue', thick: 3 });
  add(soak, 'arrow', 0.55, 0.6, { x2: 0.67, y2: 0.62, color: 'orange', thick: 3, dash: true });
  add(soak, 'clock', 0.5, 0.08, { t: 45, label: 'First soak' });
  add(soak, 'raider', 0.5, 0.75, { cid: LEFT });
  add(two, 'boss', 0.5, 0.5, { label: 'Warden' });
  add(two, 'rect', 0.16, 0.5, { w: 0.2, h: 0.8, color: 'gray', label: 'Broken' });
  add(two, 'cross', 0.16, 0.3, { w: 0.06 });
  const ring = { page: 'pagering1' };
  add(ring, 'donut', 0.5, 0.5, { w: 0.42, inner: 0.55, color: 'purple', label: 'Shadow ring' });
  add(ring, 'icon', 0.5, 0.25, { icon: 'role:healer', label: 'In' });
  add(ring, 'icon', 0.62, 0.3, { icon: 'class:MAGE' });
  add(ring, 'add', 0.85, 0.25, { label: 'Guard', rot: 225 });
  add(ring, 'line', 0.66, 0.5, { x2: 0.82, y2: 0.3, color: 'white' });
  add(ring, 'text', 0.82, 0.8, { text: 'Kill the guards\nbefore the ring', color: 'yellow' });
  const last = { page: 'pagelast1' };
  add(last, 'group', 0.4, 0.75, { gid: 'gleftsid' });
  add(last, 'raider', 0.62, 0.75, { cid: boardCid(1) });
  return [
    set(['shown'], shown),
    ...Object.entries(GROUPS).map(([gid, g]) => set(['groups', gid], g)),
    set(['pages', 'pagepull1'], { title: 'Pull and spread', phase: 'Phase 1', pos: 1, text: `@{${boardCid(0)}} pulls to the star, @{${boardCid(1)}} taunts at 2 stacks.\nEveryone else holds the half circle. Nobody stands in front of the boss.`, ...(pic ? { pic } : {}) }),
    set(['pages', 'pagesoak1'], { title: 'Two soaks', phase: 'Phase 1', pos: 2, text: '@{gsoakone} goes left, @{gsoaktwo} goes right. Leave one healer with each group.\nThe others stay behind the boss.' }),
    set(['pages', 'pagering1'], { title: 'Ring and guards', phase: 'Phase 2', pos: 3, text: `The left platform is gone. Run in when the ring grows.\n@{${boardCid(2)}} uses a big cooldown here.` }),
    set(['pages', 'pagelast1'], { title: 'Last stand: everything at once until it is dead', phase: 'Phase 2', pos: 4, text: '' }),
    ...Object.entries(items).map(([iid, item]) => set(['items', iid], item)),
  ];
};

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const chunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  let c = 0xffffffff;
  for (const b of body) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE((c ^ 0xffffffff) >>> 0, body.length + 4);
  return out;
};

/** A round stone platform over a dark pit, as a PNG in base64. */
export const boardPicture = (width = 960, height = 540) => {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const r = Math.hypot(x - width / 2, (y - height / 2) * 1.15) / height;
      const ring = Math.abs(r - 0.52) < 0.012 || Math.abs(r - 0.2) < 0.006;
      const tile = (Math.floor(x / 30) + Math.floor(y / 30)) % 2 ? 6 : 0;
      const [red, green, blue] = r > 0.56 ? [22, 24, 34] : ring ? [150, 132, 96] : [84 + tile, 80 + tile, 76 + tile];
      raw.set([red, green, blue], y * (width * 3 + 1) + 1 + x * 3);
    }
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', head),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]).toString('base64');
};
