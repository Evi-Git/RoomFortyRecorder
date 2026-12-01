// [RoomFortyRecorder] The planner's spell catalog (see spells.ts for the
// shape). Spell ids are the ones the combat log shows for the cast
// (SPELL_CAST_SUCCESS), so the Dashboard's plan check can match them.
// Order: by class, then category, then name; the editor lists them so.
import type { PlanSpell } from './spells';

export const PLAN_SPELLS: PlanSpell[] = [
  // ---- Druid
  {
    spellId: 740,
    name: 'Tranquility',
    class: 'DRUID',
    specs: [105],
    category: 'healing',
    cd: 180,
    duration: 6,
    abbr: 'Tq',
  },
  // ---- Monk
  {
    spellId: 115310,
    name: 'Revival',
    class: 'MONK',
    specs: [270],
    category: 'healing',
    cd: 180,
    duration: 0,
    abbr: 'Rv',
  },
  // ---- Paladin
  {
    spellId: 31821,
    name: 'Aura Mastery',
    class: 'PALADIN',
    specs: [65],
    category: 'raidDr',
    cd: 180,
    duration: 8,
    abbr: 'AM',
  },
  // ---- Priest
  {
    spellId: 64843,
    name: 'Divine Hymn',
    class: 'PRIEST',
    specs: [257],
    category: 'healing',
    cd: 180,
    duration: 5,
    abbr: 'DH',
  },
  {
    spellId: 62618,
    name: 'Power Word: Barrier',
    class: 'PRIEST',
    specs: [256],
    category: 'raidDr',
    cd: 180,
    duration: 10,
    abbr: 'PB',
  },
  // ---- Shaman
  {
    spellId: 108280,
    name: 'Healing Tide Totem',
    class: 'SHAMAN',
    specs: [264],
    category: 'healing',
    cd: 180,
    duration: 10,
    abbr: 'HT',
  },
  {
    spellId: 98008,
    name: 'Spirit Link Totem',
    class: 'SHAMAN',
    specs: [264],
    category: 'raidDr',
    cd: 180,
    duration: 6,
    abbr: 'SL',
  },
  // ---- Warrior
  {
    spellId: 97462,
    name: 'Rallying Cry',
    class: 'WARRIOR',
    specs: null,
    category: 'raidDr',
    cd: 180,
    duration: 10,
    abbr: 'RC',
  },
  // ---- Evoker
  {
    spellId: 363534,
    name: 'Rewind',
    class: 'EVOKER',
    specs: [1468],
    category: 'healing',
    cd: 240,
    duration: 0,
    abbr: 'Rw',
  },
];
