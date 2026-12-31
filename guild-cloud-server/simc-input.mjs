// [RoomFortyRecorder] Our own sims: a character and its item rows -> the text
// SimulationCraft reads. Pure, no I/O.
//
// SimC reads a word without "=" as a file to open, and has options that write
// files. So nothing is copied through as text: every line is written here from
// a known key, and every value is a checked number or matches a strict pattern.
// No character name goes in.

import { SimcError, simcSlot, specOf } from './simc-items.mjs';

const GEAR_SLOTS = [
  'head', 'neck', 'shoulder', 'back', 'chest', 'wrist', 'hands', 'waist', 'legs', 'feet',
  'finger1', 'finger2', 'trinket1', 'trinket2', 'main_hand', 'off_hand',
];
const RACES = new Set([
  'blood_elf', 'dark_iron_dwarf', 'dracthyr', 'draenei', 'dwarf', 'earthen', 'gnome', 'goblin', 'haranir',
  'highmountain_tauren', 'human', 'kul_tiran', 'lightforged_draenei', 'maghar_orc', 'mechagnome', 'night_elf',
  'nightborne', 'orc', 'pandaren', 'tauren', 'troll', 'undead', 'void_elf', 'vulpera', 'worgen', 'zandalari_troll',
]);
const TALENTS = /^[A-Za-z0-9+/]{20,300}$/;
const FIGHT_STYLES = new Set(['Patchwerk', 'CastingPatchwerk', 'HecticAddCleave', 'LightMovement', 'HeavyMovement']);
// The armory's stat names (lower case) SimC can read back.
const STATS = ['str', 'agi', 'int', 'sta', 'crit', 'haste', 'mastery', 'vers', 'leech', 'runspeed', 'avoidance'];

const int = (v, max = 99999999) => (Number.isInteger(v) && v > 0 && v <= max ? v : null);
const ints = (list, count) => (Array.isArray(list) ? list.map((v) => int(v)).filter(Boolean).slice(0, count) : []);

/** `,id=1,bonus_id=2/3,...`, or '' for an empty slot (null). */
export const itemText = (item) => {
  if (item === null) return '';
  const id = int(item?.itemId);
  if (!id) throw new SimcError('An item has no usable id');
  const parts = [`id=${id}`];
  const add = (key, value) => value && parts.push(`${key}=${value}`);
  add('bonus_id', ints(item.bonusIds, 30).join('/'));
  add('enchant_id', int(item.enchantId));
  const gems = ints(item.gemIds, 4);
  add('gem_id', gems.join('/'));
  // One group per gem, "0" for none.
  const gemBonus = gems.map((_, i) => ints(item.gemBonusIds?.[i], 10).join(':') || '0');
  if (gemBonus.some((g) => g !== '0')) add('gem_bonus_id', gemBonus.join('/'));
  add('crafted_stats', ints(item.craftedStats, 2).join('/'));
  add('drop_level', int(item.dropLevel, 999));
  add('redirected_base_stats', int(item.redirectId));
  // The armory's own stats, as SimC's armory import uses them (catalyst pieces need
  // it). Never beside ilevel=: SimC would scale them up again. The bonus ids give
  // the level then.
  const stats = parts.some((p) => p.startsWith('bonus_id='))
    ? STATS.filter((k) => int(item.stats?.[k])).map((k) => `${item.stats[k]}${k}`).join('_')
    : '';
  add('stats', stats);
  if (!stats) add('ilevel', int(item.ilvl, 9999));
  return `,${parts.join(',')}`;
};

const number = (value, fallback, min, max) => {
  const n = value === undefined ? fallback : value;
  if (typeof n !== 'number' || !(n >= min && n <= max)) throw new SimcError('A sim setting is out of range');
  return n;
};

/** The profileset name, in Raidbots' order: what parseRaidbotsReport reads back. */
const rowKey = (item) => {
  const enchant = int(item.wear?.[item.slot]?.enchantId) ?? 0;
  const key = [
    int(item.instanceId) ?? '', int(item.journalEncounterId) ?? '', item.difficulty, int(item.itemId), int(item.ilvl),
    enchant, item.slot, '', '', item.swapTag ?? '', item.catalyst ?? '',
  ].join('/');
  // No "." in a profileset name (SimC wiki), and nothing that could end the quotes.
  const ok = GEAR_SLOTS.includes(item.slot)
    && /^\d*\/\d*\/raid-(?:myth|heroic)\/\d+\/\d+\/\d+\/[a-z0-9_]+\/\/\/(?:swap_[a-z]+)?\/\d*$/.test(key);
  if (!ok) throw new SimcError('Bad item row');
  return key;
};

/**
 * @param {object} o
 * @param {object} o.character  { class, specId, race, level, talents, gear } (character-profiles.mjs parseSimCharacter)
 * @param {object[]} o.items    simc-items.mjs itemRows
 * @param {object} [o.options]  { targets, maxTime, fightStyle, targetError, iterations, threads }
 * @returns {{ text: string, rows: object[], warnings: string[] }} one profileset per row
 */
export const buildSimcInput = ({ character, items, options = {} }) => {
  const s = specOf(Number(character?.specId));
  if (character.class && character.class !== s.cls.toUpperCase()) throw new SimcError("The character's class and spec don't match");
  if (typeof character.talents !== 'string' || !TALENTS.test(character.talents)) {
    throw new SimcError('Blizzard has no talents for this character. Log out in raid gear, then try again.');
  }
  const level = int(character.level, 199);
  if (!level) throw new SimcError("Blizzard has no level for this character");

  const gear = new Map();
  for (const item of character.gear ?? []) {
    const slot = simcSlot(item?.slot);
    if (GEAR_SLOTS.includes(slot)) gear.set(slot, item);
  }
  if (!gear.has('main_hand')) throw new SimcError('Blizzard has no recent gear for this character. Log out in raid gear, then try again.');

  const fightStyle = options.fightStyle ?? 'Patchwerk';
  if (!FIGHT_STYLES.has(fightStyle)) throw new SimcError('Unknown fight style');
  const warnings = [];
  const lines = [`${s.cls}="Baseline"`, `level=${level}`];
  if (RACES.has(character.race)) lines.push(`race=${character.race}`);
  else warnings.push('Race unknown, SimC used its default');
  lines.push(
    `spec=${s.name}`,
    `talents=${character.talents}`,
    ...GEAR_SLOTS.filter((slot) => gear.has(slot)).map((slot) => `${slot}=${itemText(gear.get(slot))}`),
    `iterations=${Math.round(number(options.iterations, 100000, 1, 1000000))}`,
    `target_error=${number(options.targetError, 0.1, 0.01, 10)}`,
    `desired_targets=${Math.round(number(options.targets, 1, 1, 20))}`,
    `max_time=${Math.round(number(options.maxTime, 300, 30, 900))}`,
    `fight_style=${fightStyle}`,
    `threads=${Math.round(number(options.threads, 1, 1, 128))}`,
    // SimC's own setting: the idle priority class on Windows.
    'process_priority=low',
    'optimal_raid=1',
    'report_details=0',
    'calculate_scale_factors=0',
  );

  const rows = [];
  const seen = new Set();
  for (const item of items ?? []) {
    const key = rowKey(item);
    if (seen.has(key)) continue;
    seen.add(key);
    const changes = Object.entries(item.wear);
    changes.forEach(([slot, worn], i) => {
      if (!GEAR_SLOTS.includes(slot)) throw new SimcError('Bad item row');
      lines.push(`profileset."${key}"${i ? '+' : ''}=${slot}=${itemText(worn)}`);
    });
    rows.push({
      key,
      itemId: item.itemId,
      slot: item.slot,
      ...(item.swapTag ? { swapTag: item.swapTag } : {}),
      ilvl: item.ilvl,
      journalEncounterId: item.journalEncounterId ?? null,
      instanceId: item.instanceId ?? null,
      ...(item.catalyst ? { catalyst: item.catalyst } : {}),
    });
  }
  return { text: `${lines.join('\n')}\n`, rows, warnings };
};
