// A made-up team report (GET /roster/report) for the 20 seeded raiders of
// scenes.mjs SAMPLE_ROSTER_OPS, for the Roster Report scenes. Never real data.
// `rosterReportFixture({ armory })` builds it relative to now.
const HOUR = 3600_000;
const SLOTS = ['HEAD', 'NECK', 'SHOULDER', 'BACK', 'CHEST', 'WRIST', 'HANDS', 'WAIST', 'LEGS', 'FEET', 'FINGER_1', 'FINGER_2', 'TRINKET_1', 'TRINKET_2', 'MAIN_HAND', 'OFF_HAND'];
const TIER = new Set(['HEAD', 'SHOULDER', 'CHEST', 'HANDS', 'LEGS']);
const ENCHANTABLE = new Set(['HEAD', 'SHOULDER', 'CHEST', 'LEGS', 'FEET', 'FINGER_1', 'FINGER_2', 'MAIN_HAND']);
const SOCKETS = { NECK: 2, FINGER_1: 1, WRIST: 1 };
const TRACKS = ['Champion 4/6', 'Hero 1/6', 'Hero 3/6', 'Hero 4/6', 'Myth 1/6', 'Myth 2/6'];
const BOSSES = [
  [3176, 'Imperator Averzian'],
  [3177, 'Vorasius'],
  [3178, 'Fallen-King Salhadaar'],
  [3179, 'Vaelgor & Ezzorak'],
  [3180, 'Lightblinded Vanguard'],
  [3181, 'Crown of the Cosmos'],
  [3306, 'Chimaerus'],
  [3182, "Belo'ren"],
];
const TWO_HAND = new Set([73, 250, 252, 254, 105, 102, 270, 269]);

// name, realm, class, spec, base ilvl, tier, M+ rating, quirks
const CHARS = [
  ['Ascendclap', 'TwistingNether', 'WARRIOR', 73, 724, 4, 2840, {}],
  ['Cordidk', 'TwistingNether', 'DEATHKNIGHT', 250, 721, 4, 2410, { enchants: ['FEET'] }],
  ['Rubiscomonk', 'TwistingNether', 'MONK', 270, 719, 2, 2150, {}],
  ['Zinic', 'TwistingNether', 'DRUID', 105, 726, 4, 3010, { week: 6 }],
  ['Livs', 'TwistingNether', 'PRIEST', 256, 716, 4, 1980, { sockets: 1 }],
  ['Odonkey', 'TwistingNether', 'MONK', 269, 712, 2, 1720, { enchants: ['HEAD', 'LEGS'] }],
  ['Psiethyr', 'TwistingNether', 'DEATHKNIGHT', 252, 709, 4, 2260, {}],
  ['Skoopi', 'TwistingNether', 'ROGUE', 261, 704, 2, 2020, { forgot: 'HEAD' }],
  ['Fartfarmer', 'TwistingNether', 'WARLOCK', 266, 722, 4, 2630, {}],
  ['Fitzyy', 'TwistingNether', 'WARLOCK', 266, 698, 0, 1450, { enchants: ['CHEST'], sockets: 2 }],
  ['Twati', 'Draenor', 'HUNTER', 254, 717, 4, 0, { noExternal: true }],
  ['Meraned', 'TwistingNether', 'HUNTER', 254, 713, 4, 2340, { stale: 3 }],
  ['Flakecope', 'TwistingNether', 'DEMONHUNTER', 1480, 710, 2, 1860, {}],
  ['Yargi', 'Kazzak', 'DEMONHUNTER', 1480, 0, 0, 0, { logOnly: true }],
  ['Nuggetpriest', 'Kazzak', 'PRIEST', 258, 705, 4, 1590, { stale: 3 }],
  ['Dragonper', 'TwistingNether', 'EVOKER', 1473, 728, 5, 2780, {}],
  ['Catza', 'TwistingNether', 'DRUID', 102, 715, 4, 2190, { enchants: ['FINGER_1', 'FINGER_2', 'MAIN_HAND'] }],
  ['Lobedanz', 'TwistingNether', 'MAGE', 64, 720, 4, 2500, {}],
  ['Visk', 'Sunstrider', 'MAGE', 64, 0, 0, 0, { notFound: true }],
  ['Vutar', 'TwistingNether', 'MAGE', 64, 711, 3, 1670, { noExternal: true }],
  // alts (Odonkeypal, Ascendshaman, Lobedruid)
  ['Odonkeypal', 'TwistingNether', 'PALADIN', 65, 688, 0, 900, { enchants: ['HEAD', 'SHOULDER', 'CHEST', 'LEGS'], sockets: 1 }],
  ['Ascendshaman', 'TwistingNether', 'SHAMAN', 264, 694, 0, 0, { noExternal: true }],
  ['Lobedruid', 'TwistingNether', 'DRUID', 105, 702, 2, 1300, {}],
];

// Midnight item levels (~265-295): the old made-up values (~690-730) squeezed onto that scale.
const scale = (v) => (v ? Math.round(280 + (v - 701) * 0.45) : 0);
const characterKey = (name, realm) => `${name.toLowerCase()}-${realm.toLowerCase().replace(/[\s'’`]/g, '')}`;

const rng = (seed) => {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
};

export const rosterReportFixture = ({ armory = 'ok', raiderio = 'ok', now = Date.now() } = {}) => {
  const characters = CHARS.map(([name, realm, cls, spec, oldBase, tier, rating, q], index) => {
    const base = scale(oldBase);
    const rand = rng(index * 7919 + 13);
    const key = characterKey(name, realm);
    const fetched = now - (q.stale ? q.stale * 24 * HOUR : (1 + Math.floor(rand() * 3)) * HOUR);
    const empty = {
      key, name, realm, class: cls, specId: spec, ilvl: null, gear: [], tier: 0,
      missing: { enchants: [], sockets: 0 }, mplus: null, raid: null, week: [],
      vault: { raid: 0, dungeons: 0 }, lastLogin: null,
      sources: { armory: null, raiderio: null, log: now - 2 * HOUR }, errors: [],
    };
    if (q.notFound) return { ...empty, sources: { armory: null, raiderio: null, log: null }, errors: ['Not found on the armory'] };
    const week = BOSSES.slice(0, q.week ?? Math.floor(rand() * 5) + 1).map(([encounterId, bn]) => ({ encounterId, name: bn, difficultyId: 16 }));
    const heroic = BOSSES.slice(0, 2 + Math.floor(rand() * 3)).map(([encounterId, bn]) => ({ encounterId, name: bn, difficultyId: 15 }));
    const killed = [...week, ...(index % 3 === 0 ? heroic : [])];
    if (q.logOnly) {
      return { ...empty, week: killed, tier: null };
    }
    let tiered = 0;
    const gear = [];
    for (const slot of SLOTS) {
      if (slot === 'OFF_HAND' && TWO_HAND.has(spec)) continue;
      const isTier = TIER.has(slot) && tiered < tier;
      if (isTier) tiered += 1;
      let ilvl = base + Math.round((rand() - 0.5) * 6);
      if (q.forgot === slot) ilvl = base - 30;
      if (armory === 'off') continue;
      const missingEnchant = (q.enchants ?? []).includes(slot);
      const sockets = SOCKETS[slot] ?? 0;
      gear.push({
        slot, itemId: 200000 + index * 40 + SLOTS.indexOf(slot), ilvl,
        name: `Fixture ${slot.toLowerCase().replace('_', ' ')} ${index}`,
        quality: 'EPIC', track: TRACKS[Math.floor(rand() * TRACKS.length)],
        enchant: ENCHANTABLE.has(slot) && !missingEnchant ? 'Fixture Enchant' : null,
        enchantable: ENCHANTABLE.has(slot), sockets, gems: sockets,
        tier: isTier,
      });
    }
    let toEmpty = q.sockets ?? 0;
    for (const g of gear) if (toEmpty > 0 && g.sockets > 0) { g.gems = Math.max(0, g.sockets - 1); toEmpty -= 1; }
    const missingEnchants = gear.filter((g) => g.enchantable && g.enchant === null).map((g) => g.slot);
    const emptySockets = gear.reduce((n, g) => n + (g.sockets - g.gems), 0);
    const hasMplus = !q.noExternal && rating > 0;
    return {
      ...empty,
      ilvl: armory === 'off' ? null : base,
      gear,
      tier: armory === 'off' ? 0 : tier,
      missing: { enchants: missingEnchants, sockets: emptySockets },
      mplus: hasMplus
        ? { rating, weekRuns: Math.floor(rand() * 9), weekBest: Array.from({ length: Math.floor(rand() * 6) }, (_, i) => 12 - i * 1 - Math.floor(rand() * 2)).sort((a, b) => b - a) }
        : null,
      raid: q.noExternal ? null : { summary: `${Math.min(8, 2 + (index % 7))}/8 ${index % 4 === 0 ? 'M' : 'H'}`, normal: 8, heroic: 6 + (index % 3), mythic: index % 7, total: 8 },
      week: killed,
      vault: { raid: Math.min(3, Math.floor(week.length / 2)), dungeons: hasMplus ? Math.min(3, Math.floor(rand() * 4)) : 0 },
      lastLogin: fetched - 3 * HOUR,
      sources: {
        armory: armory === 'off' ? null : fetched,
        raiderio: q.noExternal || raiderio === 'off' ? null : fetched,
        log: now - 2 * HOUR,
      },
    };
  });
  return {
    ok: true,
    data: {
      updatedAt: now - 42 * 60_000,
      refreshing: false,
      nextRefreshAt: null,
      sources: { armory, raiderio },
      characters,
    },
  };
};
