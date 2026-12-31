// Made-up characters and drops for the simc-*.test.mjs files.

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
