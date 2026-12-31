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
