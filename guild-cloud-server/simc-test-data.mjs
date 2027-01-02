// Made-up characters and drops for the simc-*.test.mjs files.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const drop = (id, slot, itemClass, subclass, mainStats = [], more = {}) => ({ id, name: `Item ${id}`, slot, itemClass, subclass, mainStats, ...more });

export const gearOf = (slot, itemId, more = {}) => ({ slot, itemId, ilvl: 690, inv: '', bonusIds: [], gemIds: [], stats: {}, ...more });

const CLASS_OF = { 62: 'MAGE', 66: 'PALADIN', 72: 'WARRIOR', 251: 'DEATHKNIGHT', 253: 'HUNTER' };
export const character = (specId, gear) => ({
  class: CLASS_OF[specId],
  specId,
  race: 'human',
  level: 90,
  talents: 'CIEAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  gear,
});

export const tableOf = (items) => ({ raids: [{ id: 1320, bosses: [{ journalId: 500, encounterId: 3000, items }] }] });

export const CONTENT = { difficulty: 'raid-myth', ilvl: 700 };

export const TIER = { PALADIN: { HEAD: 9001, SHOULDER: 9002, CHEST: 9003, HAND: 9004, LEGS: 9005 } };

/** A copy of simc-fake.mjs in its own folder: { command, path, mode(), calls() }. */
export const fakeSimc = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-fake-simc-'));
  const file = path.join(dir, 'simc.mjs');
  fs.copyFileSync(fileURLToPath(new URL('./simc-fake.mjs', import.meta.url)), file);
  return {
    path: file,
    command: [process.execPath, file],
    mode: (mode) => fs.writeFileSync(path.join(dir, 'mode.json'), JSON.stringify(mode)),
    calls: () => {
      try {
        return fs.readFileSync(path.join(dir, 'calls.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
      } catch {
        return [];
      }
    },
  };
};

export const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

// Blizzard's class id and armor subclass, in the order the sets are numbered.
export const TIER_CLASSES = {
  DEATHKNIGHT: [6, 4], DEMONHUNTER: [12, 2], DRUID: [11, 2], EVOKER: [13, 3], HUNTER: [3, 3], MAGE: [8, 1], MONK: [10, 2],
  PALADIN: [2, 4], PRIEST: [5, 1], ROGUE: [4, 2], SHAMAN: [7, 3], WARLOCK: [9, 1], WARRIOR: [1, 4],
};

/** An item answer of Blizzard's Game Data API, for a class's piece (the fields that are read, in their places). */
export const pieceAnswer = (id, type, classIds, armor, itemClass = 4) => ({
  id,
  name: `Item ${id}`,
  quality: { type: 'EPIC' },
  item_class: { id: itemClass },
  item_subclass: { id: armor },
  inventory_type: { type },
  preview_item: {
    requirements: {
      level: { value: 90, display_string: 'Requires Level 90' },
      ...(classIds ? { playable_classes: { links: classIds.map((c) => ({ key: { href: 'x' }, name: 'x', id: c })), display_string: 'Classes: x' } } : {}),
    },
  },
});

/** Blizzard's Game Data API: `answers` by path, 404 for the rest. `down`: an error status for all of them. */
export const fakeGameData = () => {
  const api = { answers: new Map(), calls: [], down: null, hold: null };
  const itemPath = (id) => `/data/wow/item/${id}`;
  api.item = (answer) => api.answers.set(itemPath(answer.id), answer);
  api.removeItem = (id) => api.answers.delete(itemPath(id));
  api.set = (id, itemIds) =>
    api.answers.set(`/data/wow/item-set/${id}`, { id, name: `Set ${id}`, items: itemIds.map((n) => ({ key: { href: 'x' }, name: `Item ${n}`, id: n })), effects: [] });
  /** Thirteen class sets from number `first`: piece ids are <set>01 to <set>05, head to legs. */
  api.season = (first, classes = Object.keys(TIER_CLASSES)) => {
    classes.forEach((cls, i) => {
      const [classId, armor] = TIER_CLASSES[cls];
      const ids = ['HEAD', 'SHOULDER', armor === 1 ? 'ROBE' : 'CHEST', 'HAND', 'LEGS'].map((type, n) => {
        const id = (first + i) * 100 + n + 1;
        api.item(pieceAnswer(id, type, [classId], armor));
        return id;
      });
      api.set(first + i, ids);
    });
  };
  api.fetchImpl = async (url) => {
    const { pathname } = new URL(url);
    const ok = (body) => ({ ok: true, status: 200, json: async () => body });
    if (pathname === '/token') return ok({ access_token: 't', expires_in: 3600 });
    api.calls.push(pathname);
    await api.hold;
    if (api.down) return { ok: false, status: api.down, json: async () => ({}) };
    if (pathname === '/data/wow/item-set/index') {
      const ids = [...api.answers.keys()].map((p) => Number(/item-set\/(\d+)$/.exec(p)?.[1])).filter(Boolean);
      return ok({ item_sets: ids.map((id) => ({ key: { href: 'x' }, name: `Set ${id}`, id })) });
    }
    return api.answers.has(pathname) ? ok(api.answers.get(pathname)) : { ok: false, status: 404, json: async () => ({}) };
  };
  return api;
};

/** The settings that make journal.mjs ask `fakeGameData`. */
export const GAME_DATA_ENV = {
  GUILD_CLOUD_BLIZZARD_CLIENT_ID: 'id',
  GUILD_CLOUD_BLIZZARD_CLIENT_SECRET: 'secret',
  GUILD_CLOUD_BLIZZARD_OAUTH: 'https://oauth.example/token',
  GUILD_CLOUD_BLIZZARD_API: 'https://api.example',
};
