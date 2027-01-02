// [RoomFortyRecorder] Our own sims: which drops of the loot table a character
// can use, and what they would wear to try each one. Pure, no I/O.
//
// Every row follows from data: the loot table's Blizzard item details, the
// class and spec table below and the `content` passed in. What that data can't
// answer is skipped with a warning.

import { isTokenItem } from './journal.mjs';

export class SimcError extends Error {
  constructor(message) {
    super(message);
    this.status = 400;
  }
}

const HEALER = 'Healers use QE Live. Paste a QE Live link.';
const HEALER_SPECS = new Set([65, 105, 256, 257, 264, 270, 1468]);

// Blizzard weapon subclass ids.
const AXE1 = 0;
const AXE2 = 1;
const BOW = 2;
const GUN = 3;
const MACE1 = 4;
const MACE2 = 5;
const POLEARM = 6;
const SWORD1 = 7;
const SWORD2 = 8;
const GLAIVE = 9;
const STAFF = 10;
const FIST = 13;
const DAGGER = 15;
const CROSSBOW = 18;
const WAND = 19;

const TWO_HANDERS = [AXE2, MACE2, SWORD2, POLEARM];
const DH_WEAPONS = [GLAIVE, AXE1, SWORD1, FIST];
const CASTER = [STAFF, DAGGER, SWORD1, WAND];

// spec id -> [SimC class, SimC spec, armor subclass, main stat, main-hand weapons,
// off-hand weapons, other off-hand items]. Class rules, not season data.
const spec = (cls, name, armor, stat, main, off = [], held = []) => ({ cls, name, armor, stat, main, off, held });
const dk = (name, main, off) => spec('deathknight', name, 4, 'str', main, off);
const dh = (name, stat, weapons = DH_WEAPONS) => spec('demonhunter', name, 2, stat, weapons, weapons);
const evoker = (name) => spec('evoker', name, 3, 'int', [DAGGER, FIST, SWORD1, MACE1, AXE1, STAFF, SWORD2, MACE2, AXE2], [], ['HOLDABLE']);
const hunter = (name) => spec('hunter', name, 3, 'agi', [BOW, GUN, CROSSBOW]);
const mage = (name) => spec('mage', name, 1, 'int', CASTER, [], ['HOLDABLE']);
const lock = (name) => spec('warlock', name, 1, 'int', CASTER, [], ['HOLDABLE']);
const MONK = [STAFF, POLEARM, AXE1, MACE1, SWORD1, FIST];
const monk = (name) => spec('monk', name, 2, 'agi', MONK, [AXE1, MACE1, SWORD1, FIST]);
const rogue = (name, main, off) => spec('rogue', name, 2, 'agi', main, off);
const OUTLAW = [SWORD1, AXE1, MACE1, FIST];

export const SPECS = {
  250: dk('blood', TWO_HANDERS),
  251: dk('frost', [...TWO_HANDERS, AXE1, MACE1, SWORD1], [AXE1, MACE1, SWORD1]),
  252: dk('unholy', TWO_HANDERS),
  577: dh('havoc', 'agi'),
  581: dh('vengeance', 'agi'),
  1480: dh('devourer', 'int', [...DH_WEAPONS, DAGGER]),
  102: spec('druid', 'balance', 2, 'int', [STAFF, DAGGER, MACE1, FIST, MACE2, POLEARM], [], ['HOLDABLE']),
  103: spec('druid', 'feral', 2, 'agi', [STAFF, POLEARM, MACE2]),
  104: spec('druid', 'guardian', 2, 'agi', [STAFF, POLEARM, MACE2]),
  1467: evoker('devastation'),
  1473: evoker('augmentation'),
  253: hunter('beast_mastery'),
  254: hunter('marksmanship'),
  255: spec('hunter', 'survival', 3, 'agi', [AXE2, SWORD2, POLEARM, STAFF, AXE1, SWORD1, FIST, DAGGER], [AXE1, SWORD1, FIST, DAGGER]),
  62: mage('arcane'),
  63: mage('fire'),
  64: mage('frost'),
  268: monk('brewmaster'),
  269: monk('windwalker'),
  66: spec('paladin', 'protection', 4, 'str', [SWORD1, MACE1, AXE1], [], ['SHIELD']),
  70: spec('paladin', 'retribution', 4, 'str', TWO_HANDERS),
  258: spec('priest', 'shadow', 1, 'int', [STAFF, DAGGER, MACE1, WAND], [], ['HOLDABLE']),
  259: rogue('assassination', [DAGGER], [DAGGER]),
  260: rogue('outlaw', OUTLAW, [...OUTLAW, DAGGER]),
  261: rogue('subtlety', [DAGGER], [DAGGER, ...OUTLAW]),
  262: spec('shaman', 'elemental', 3, 'int', [DAGGER, FIST, MACE1, AXE1, STAFF, MACE2, AXE2], [], ['SHIELD', 'HOLDABLE']),
  263: spec('shaman', 'enhancement', 3, 'agi', [AXE1, MACE1, FIST, DAGGER], [AXE1, MACE1, FIST, DAGGER]),
  265: lock('affliction'),
  266: lock('demonology'),
  267: lock('destruction'),
  71: spec('warrior', 'arms', 4, 'str', TWO_HANDERS),
  72: spec('warrior', 'fury', 4, 'str', [...TWO_HANDERS, ...OUTLAW], [...TWO_HANDERS, ...OUTLAW]),
  73: spec('warrior', 'protection', 4, 'str', [SWORD1, MACE1, AXE1, FIST], [], ['SHIELD']),
};
/** The one spec that holds a two-hander in each hand. */
const TITAN_GRIP = 72;

export const specOf = (specId) => {
  if (HEALER_SPECS.has(specId)) throw new SimcError(HEALER);
  if (!Object.hasOwn(SPECS, specId)) throw new SimcError("SimC can't sim this spec yet. Paste a Raidbots link.");
  return SPECS[specId];
};

/** Blizzard's inventory type -> SimC slots. */
const SLOTS_OF = {
  HEAD: ['head'],
  NECK: ['neck'],
  SHOULDER: ['shoulder'],
  CLOAK: ['back'],
  CHEST: ['chest'],
  ROBE: ['chest'],
  WRIST: ['wrist'],
  HAND: ['hands'],
  WAIST: ['waist'],
  LEGS: ['legs'],
  FEET: ['feet'],
  FINGER: ['finger1', 'finger2'],
  TRINKET: ['trinket1', 'trinket2'],
};
const ARMOR_SLOTS = new Set(['head', 'shoulder', 'chest', 'wrist', 'hands', 'waist', 'legs', 'feet']);
const PARTNER = {
  finger1: 'finger2', finger2: 'finger1', trinket1: 'trinket2', trinket2: 'trinket1', main_hand: 'off_hand', off_hand: 'main_hand',
};
/** Tier slot names (tokens and `content.tierSets`) -> SimC slot. */
const TIER_SLOTS = { HEAD: 'head', SHOULDER: 'shoulder', CHEST: 'chest', HAND: 'hands', LEGS: 'legs' };
const WEAPON_TYPES = new Set(['WEAPON', 'TWOHWEAPON', 'WEAPONMAINHAND', 'WEAPONOFFHAND', 'RANGED', 'RANGEDRIGHT']);

/** Armory slot key (FINGER_1) -> SimC slot (finger1). */
export const simcSlot = (key) => String(key).toLowerCase().replace(/_(\d)$/, '$1');

/** Whether an inventory type takes both hands. Wands are RANGEDRIGHT and take one. */
export const isTwoHander = (inv, subclass) => inv === 'TWOHWEAPON' || inv === 'RANGED' || (inv === 'RANGEDRIGHT' && subclass !== WAND);

/** A worn item is a two-hander when nothing else can go with it. Armory gear keeps no subclass, so a wand is told apart by the class. */
export const wornTwoHander = (item, cls) =>
  item?.inv === 'TWOHWEAPON' || item?.inv === 'RANGED' || (item?.inv === 'RANGEDRIGHT' && cls !== 'mage' && cls !== 'warlock' && cls !== 'priest');

/**
 * @param {object} o
 * @param {object} o.character  { class, specId, gear: [{ slot, itemId, inv, enchantId, gemIds, ... }] }
 * @param {object} o.table      GET /loot/table (docs/Loot.md)
 * @param {object} o.content    { difficulty: 'raid-myth' | 'raid-heroic', ilvl,
 *   bossIlvl?: { <journalId>: ilvl }, tierSets?: { <CLASS>: { HEAD, SHOULDER, CHEST, HAND, LEGS } },
 *   pastRaids?: number[] } (raids of a season before: `tierSets` are not theirs)
 * @returns {{ items: object[], warnings: string[] }} one entry per item and place to try it
 */
export const itemRows = ({ character, table, content }) => {
  const s = specOf(Number(character?.specId));
  const specId = Number(character.specId);
  const classToken = s.cls.toUpperCase();
  const difficulty = content?.difficulty;
  if (difficulty !== 'raid-myth' && difficulty !== 'raid-heroic') throw new SimcError('Unknown difficulty');

  const worn = new Map((character.gear ?? []).map((g) => [simcSlot(g.slot), g]));
  const ofClass = content.tierSets?.[classToken] ?? null;
  let tier = ofClass; // none in a raid of a season before: its tokens give other pieces
  const tierIds = new Set(Object.values(tier ?? {}).map(Number));
  const items = [];
  const seen = new Set();
  const skipped = new Map(); // reason -> item names
  const skip = (reason, item) => {
    if (!skipped.has(reason)) skipped.set(reason, new Set());
    if (item) skipped.get(reason).add(String(item.name || `Item ${item.id}`).slice(0, 60));
  };

  const push = (row) => {
    const key = [row.instanceId, row.journalEncounterId, row.itemId, row.slot, row.catalyst].join('|');
    if (seen.has(key)) return;
    seen.add(key);
    items.push(row);
  };

  /** The new item with what the worn one in that slot has: its enchant and gems. */
  const dressed = (slot, itemId, ilvl, isWeapon, extra = {}) => {
    const old = worn.get(slot);
    // An off-hand weapon enchant doesn't fit a shield or a held item, and back.
    const enchantFits = slot !== 'off_hand' || (isWeapon && WEAPON_TYPES.has(old?.inv));
    return {
      itemId,
      ilvl,
      ...(enchantFits && old?.enchantId ? { enchantId: old.enchantId } : {}),
      ...(old?.gemIds?.length ? { gemIds: old.gemIds, gemBonusIds: old.gemBonusIds } : {}),
      ...extra,
    };
  };

  /** Two of one ring, trinket or weapon can't be counted on: only replace the copy already worn. */
  const otherCopy = (slot, itemId) =>
    PARTNER[slot] && worn.get(PARTNER[slot])?.itemId === itemId && worn.get(slot)?.itemId !== itemId;

  const addGear = (item, base) => {
    const inv = String(item.slot).toUpperCase();
    const row = (slot, wear, extra = {}) => push({ ...base, itemId: item.id, slot, wear, ...extra });
    const main = worn.get('main_hand');
    const holdsTwo = wornTwoHander(main, s.cls) && !worn.has('off_hand');
    const needsPartner = 'Not simmed, you wear a two-hander and these need a second item';

    if (item.itemClass === 2) {
      if (!WEAPON_TYPES.has(inv)) return skip('Not simmed, unknown weapon type', item);
      const canMain = inv !== 'WEAPONOFFHAND' && s.main.includes(item.subclass);
      const canOff = inv !== 'WEAPONMAINHAND' && s.off.includes(item.subclass);
      if (isTwoHander(inv, item.subclass) && specId !== TITAN_GRIP) {
        if (canMain) row('main_hand', { main_hand: dressed('main_hand', item.id, base.ilvl, true), off_hand: null });
        return undefined;
      }
      for (const [slot, can] of [['main_hand', canMain], ['off_hand', canOff]]) {
        if (!can || otherCopy(slot, item.id)) continue;
        if (holdsTwo && specId !== TITAN_GRIP) {
          skip(needsPartner, item);
          continue;
        }
        row(slot, { [slot]: dressed(slot, item.id, base.ilvl, true) });
      }
      return undefined;
    }

    if (inv === 'SHIELD' || inv === 'HOLDABLE') {
      if (!s.held.includes(inv)) return undefined;
      if (holdsTwo) return skip(needsPartner, item);
      return row('off_hand', { off_hand: dressed('off_hand', item.id, base.ilvl, false) });
    }

    const slots = Object.hasOwn(SLOTS_OF, inv) ? SLOTS_OF[inv] : null;
    if (!slots) return skip('Not simmed, unknown slot', item);
    if (ARMOR_SLOTS.has(slots[0])) {
      if (!(item.subclass >= 1 && item.subclass <= 4)) return skip('Not simmed, unknown armor type', item);
      if (item.subclass !== s.armor) return undefined;
    }
    for (const slot of slots) {
      if (otherCopy(slot, item.id)) continue;
      row(slot, { [slot]: dressed(slot, item.id, base.ilvl, false) });
    }

    // The catalyst: the class's tier piece with this item's stats.
    const tierSlot = Object.keys(TIER_SLOTS).find((k) => TIER_SLOTS[k] === slots[0]);
    if (!tierSlot || tierIds.has(item.id)) return undefined;
    const piece = Number(tier?.[tierSlot]);
    if (!Number.isInteger(piece) || piece <= 0) return skip('Catalyst versions not simmed, the tier pieces are not known', item);
    return row(slots[0], { [slots[0]]: dressed(slots[0], piece, base.ilvl, false, { redirectId: item.id }) }, { catalyst: String(item.id) });
  };

  const addToken = (item, base) => {
    if (item.classes?.length && !item.classes.includes(classToken)) return;
    const slots = item.tokenSlot === 'ANY' ? Object.keys(TIER_SLOTS) : [item.tokenSlot];
    for (const name of slots) {
      const piece = Number(tier?.[name]);
      if (!Object.hasOwn(TIER_SLOTS, name) || !Number.isInteger(piece) || piece <= 0) {
        skip('Not simmed, the tier piece this token gives is not known', item);
        continue;
      }
      const slot = TIER_SLOTS[name];
      push({ ...base, itemId: piece, slot, wear: { [slot]: dressed(slot, piece, base.ilvl, false) } });
    }
  };

  for (const raid of table?.raids ?? []) {
    tier = content.pastRaids?.includes(raid.id) ? null : ofClass;
    for (const boss of raid.bosses ?? []) {
      if (!boss.items) {
        skip("Some bosses' drops are not loaded yet");
        continue;
      }
      const ilvl = content.bossIlvl?.[boss.journalId] ?? content.ilvl;
      if (!Number.isInteger(ilvl) || ilvl <= 0) throw new SimcError('No item level given for this difficulty');
      const base = { ilvl, difficulty, journalEncounterId: boss.journalId ?? null, instanceId: raid.id ?? null };
      for (const item of boss.items) {
        if (!Number.isInteger(item?.id) || item.id <= 0) continue;
        if (item.itemClass === null || item.itemClass === undefined) skip('Not simmed, no item details yet', item);
        else if (isTokenItem(item)) addToken(item, base);
        else if (item.itemClass === 2 || item.itemClass === 4) {
          if (!item.slot) skip('Not simmed, unknown slot', item);
          // Blizzard lists every main stat an item can show; none means it has none.
          else if (!item.mainStats?.length || item.mainStats.includes(s.stat)) addGear(item, base);
        }
      }
    }
  }

  const warnings = [...skipped].map(([reason, names]) => {
    if (!names.size) return reason;
    const list = [...names];
    return `${reason}: ${list.slice(0, 5).join(', ')}${list.length > 5 ? ` and ${list.length - 5} more` : ''}`;
  });
  return { items, warnings };
};
