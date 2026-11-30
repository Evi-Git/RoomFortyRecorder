/**
 * [RoomFortyRecorder] Logs → Analyze: starting widgets per spec (1.9.111).
 *
 * GENERATED from WoWAnalyzer (github.com/WoWAnalyzer/WoWAnalyzer, 2026-11-16):
 * each spec's graded abilities (its Abilities module: cast efficiency
 * suggestions, cooldowns, charges and recommended efficiency) and the
 * talent entry IDs from its talent tables, plus the hand-picked layer in
 * tools/analyze-presets/curated/ (buff and DoT uptimes, procs, cooldown
 * windows, sections). Only facts (spell IDs, names, cooldowns) are taken.
 * Regenerate rather than hand-edit; the guild
 * preset (shared on the server) overrides these.
 */
import type { WidgetSpec } from './analyze';

/** spec ID -> widgets. */
export const SPEC_PRESETS: Record<number, WidgetSpec[]> = {
  '250': [
    {
      id: 'active',
      kind: 'activeTime',
      section: 'Core Skills',
    },
    {
      id: 'up-195181',
      kind: 'buffUptime',
      spell: {
        name: 'Bone Shield',
        id: 195181,
      },
      title: 'Bone Shield uptime',
      target: 0.95,
      section: 'Core Skills',
    },
    {
      id: 'up-55078',
      kind: 'buffUptime',
      on: 'enemies',
      spell: {
        name: 'Blood Plague',
        id: 55078,
      },
      title: 'Blood Plague uptime',
      target: 0.95,
      section: 'Core Skills',
    },
    {
      id: 'waste',
      kind: 'resourceWaste',
      section: 'Core Skills',
    },
    {
      id: 'ce-50842',
      kind: 'castEfficiency',
      spell: {
        name: 'Blood Boil',
        id: 50842,
      },
      charges: 2,
      target: 0.85,
      talent: [96305],
      section: 'Core Skills',
      title: 'Blood Boil charges',
    },
    {
      id: 'n-43265',
      kind: 'count',
      what: 'casts',
      spells: [
        {
          name: 'Death and Decay',
          id: 43265,
        },
      ],
      title: 'Death and Decay casts',
      section: 'Core Skills',
    },
    {
      id: 'n-49998',
      kind: 'count',
      what: 'casts',
      spells: [
        {
          name: 'Death Strike',
          id: 49998,
        },
      ],
      title: 'Death Strike casts',
      section: 'Death Strike',
    },
    {
      id: 'ce-49028',
      kind: 'castEfficiency',
      spell: {
        name: 'Dancing Rune Weapon',
        id: 49028,
      },
      cooldown: 90.0,
      target: 0.9,
      talent: [96269],
      section: 'Cooldowns',
    },
    {
      id: 'cw-49028',
      kind: 'cooldownWindow',
      spell: {
        name: 'Dancing Rune Weapon',
        id: 49028,
      },
      ends: 'buff',
      spells: [
        {
          name: 'Heart Strike',
          id: 206930,
        },
        {
          name: 'Vampiric Strike',
          id: 433895,
        },
      ],
      min: 4,
      show: 'table',
      title: 'Dancing Rune Weapon: Heart Strikes',
      section: 'Cooldowns',
      talent: [96269],
    },
    {
      id: 'n-55233',
      kind: 'count',
      what: 'casts',
      spells: [
        {
          name: 'Vampiric Blood',
          id: 55233,
        },
      ],
      title: 'Vampiric Blood casts',
      section: 'Defensives',
    },
    {
      id: 'ce-48792',
      kind: 'castEfficiency',
      spell: {
        name: 'Icebound Fortitude',
        id: 48792,
      },
      cooldown: 120,
      target: 0.5,
      section: 'Defensives',
      talent: [96210],
    },
    {
      id: 'ce-48707',
      kind: 'castEfficiency',
      spell: {
        name: 'Anti-Magic Shell',
        id: 48707,
      },
      cooldown: 60,
      target: 0.5,
      optional: true,
      section: 'Defensives',
      talentCooldowns: [
        {
          cooldown: 40,
          talent: [96174],
        },
      ],
    },
    {
      id: 'breakdown',
      kind: 'breakdown',
      metric: 'damage',
      section: 'Breakdown',
    },
  ],
  '251': [
    {
      id: 'active',
      kind: 'activeTime',
      section: 'Resource Use',
    },
    {
      id: 'waste',
      kind: 'resourceWaste',
      section: 'Resource Use',
    },
    {
      id: 'up-55095',
      kind: 'buffUptime',
      on: 'enemies',
      spell: {
        name: 'Frost Fever',
        id: 55095,
      },
      title: 'Frost Fever uptime',
      section: 'Resource Use',
    },
    {
      id: 'proc-51124',
      kind: 'procConsumption',
      spell: {
        name: 'Killing Machine',
        id: 51124,
      },
      spells: [
        {
          name: 'Obliterate',
          id: 49020,
        },
        {
          name: 'Frostscythe',
          id: 207230,
        },
      ],
      title: 'Killing Machine used',
      section: 'Proc Usage',
    },
    {
      id: 'proc-59052',
      kind: 'procConsumption',
      spell: {
        name: 'Rime',
        id: 59052,
      },
      spells: [
        {
          name: 'Howling Blast',
          id: 49184,
        },
      ],
      title: 'Rime used',
      target: 0.95,
      section: 'Proc Usage',
    },
    {
      id: 'ce-51271',
      kind: 'castEfficiency',
      spell: {
        name: 'Pillar of Frost',
        id: 51271,
      },
      cooldown: 45,
      target: 0.85,
      section: 'Cooldowns',
      talent: [125874],
    },
    {
      id: 'cw-51271',
      kind: 'cooldownWindow',
      spell: {
        name: 'Pillar of Frost',
        id: 51271,
      },
      ends: 'buff',
      spells: [
        {
          name: 'Obliterate',
          id: 49020,
        },
        {
          name: 'Frost Strike',
          id: 49143,
        },
        {
          name: 'Frostscythe',
          id: 207230,
        },
      ],
      min: 5,
      show: 'table',
      title: 'Pillar of Frost: spenders inside',
      section: 'Cooldowns',
      talent: [125874],
    },
    {
      id: 'ce-1249658',
      kind: 'castEfficiency',
      spell: {
        name: 'Breath of Sindragosa',
        id: 1249658,
      },
      cooldown: 90,
      target: 0.9,
      section: 'Cooldowns',
      talent: [96222],
    },
    {
      id: 'ce-279302',
      kind: 'castEfficiency',
      spell: {
        name: "Frostwyrm's Fury",
        id: 279302,
      },
      cooldown: 90,
      target: 0.9,
      section: 'Cooldowns',
      exact: true,
      talent: [96236],
    },
    {
      id: 'ce-439843',
      kind: 'castEfficiency',
      spell: {
        name: "Reaper's Mark",
        id: 439843,
      },
      cooldown: 45,
      target: 0.9,
      section: 'Cooldowns',
      talent: [117659],
    },
    {
      id: 'ce-48707',
      kind: 'castEfficiency',
      spell: {
        name: 'Anti-Magic Shell',
        id: 48707,
      },
      cooldown: 60,
      target: 0.5,
      optional: true,
      section: 'Defensives',
      talentCooldowns: [
        {
          cooldown: 40,
          talent: [96174],
        },
      ],
    },
    {
      id: 'ce-48792',
      kind: 'castEfficiency',
      spell: {
        name: 'Icebound Fortitude',
        id: 48792,
      },
      cooldown: 120,
      target: 0.4,
      optional: true,
      section: 'Defensives',
      talent: [96210],
    },
    {
      id: 'breakdown',
      kind: 'breakdown',
      metric: 'damage',
      section: 'Breakdown',
    },
  ],
  '252': [
    {
      id: 'active',
      kind: 'activeTime',
      section: 'Active Time',
    },
    {
      id: 'up-191587',
      kind: 'buffUptime',
      on: 'enemies',
      spell: {
        name: 'Virulent Plague',
        id: 191587,
      },
      title: 'Virulent Plague uptime',
      target: 0.95,
      section: 'Core Spells and Buffs',
    },
    {
      id: 'up-1240996',
      kind: 'buffUptime',
      on: 'enemies',
      spell: {
        name: 'Dread Plague',
        id: 1240996,
      },
      title: 'Dread Plague uptime',
      target: 0.99,
      section: 'Core Spells and Buffs',
    },
    {
      id: 'proc-81340',
      kind: 'procConsumption',
      spell: {
        name: 'Sudden Doom',
        id: 81340,
      },
      spells: [
        {
          name: 'Death Coil',
          id: 47541,
        },
        {
          name: 'Necrotic Coil',
          id: 1242174,
        },
      ],
      goodSpells: [
        {
          name: 'Epidemic',
          id: 207317,
        },
      ],
      title: 'Sudden Doom used',
      target: 0.9,
      section: 'Core Spells and Buffs',
      talent: [96328],
    },
    {
      id: 'ce-1247378',
      kind: 'castEfficiency',
      spell: {
        name: 'Putrefy',
        id: 1247378,
      },
      cooldown: 30.0,
      talent: [133522],
      section: 'Core Spells and Buffs',
      charges: 3,
    },
    {
      id: 'ce-343294',
      kind: 'castEfficiency',
      spell: {
        name: 'Soul Reaper',
        id: 343294,
      },
      cooldown: 15,
      target: 0.8,
      optional: true,
      section: 'Core Spells and Buffs',
      talent: [96314],
    },
    {
      id: 'waste',
      kind: 'resourceWaste',
      section: 'Resource Use',
    },
    {
      id: 'ce-1233448',
      kind: 'castEfficiency',
      spell: {
        name: 'Dark Transformation',
        id: 1233448,
      },
      cooldown: 45.0,
      talent: [96322],
      section: 'Cooldown Tracking',
    },
    {
      id: 'ce-42650',
      kind: 'castEfficiency',
      spell: {
        name: 'Army of the Dead',
        id: 42650,
      },
      cooldown: 90.0,
      talent: [96333],
      section: 'Cooldown Tracking',
    },
    {
      id: 'ce-48707',
      kind: 'castEfficiency',
      spell: {
        name: 'Anti-Magic Shell',
        id: 48707,
      },
      cooldown: 60,
      target: 0.5,
      optional: true,
      section: 'Defensives',
      talentCooldowns: [
        {
          cooldown: 40,
          talent: [96174],
        },
      ],
    },
    {
      id: 'ce-48792',
      kind: 'castEfficiency',
      spell: {
        name: 'Icebound Fortitude',
        id: 48792,
      },
      cooldown: 120,
      target: 0.4,
      optional: true,
      section: 'Defensives',
      talent: [96210],
    },
    {
      id: 'breakdown',
      kind: 'breakdown',
      metric: 'damage',
      section: 'Breakdown',
    },
  ],
  '1480': [
    {
      id: 'active',
      kind: 'activeTime',
      section: 'Core',
    },
    {
      id: 'waste',
      kind: 'resourceWaste',
      section: 'Core',
    },
    {
      id: 'n-1226019',
      kind: 'count',
      what: 'casts',
      spells: [
        {
          name: 'Reap',
          id: 1226019,
        },
        {
          name: 'Cull',
          id: 1245453,
        },
        {
          name: 'Void Ray',
          id: 473728,
        },
        {
          name: 'Collapsing Star',
          id: 1221150,
        },
      ],
      title: 'Reap, Cull, Void Ray, Collapsing Star casts',
      section: 'Core',
    },
    {
      id: 'proc-1223157',
      kind: 'procConsumption',
      spell: {
        name: 'Voidstep',
        id: 1223157,
      },
      spells: [
        {
          name: 'Vengeful Retreat',
          id: 198793,
        },
      ],
      target: 0.9,
      title: 'Voidstep used',
      section: 'Procs',
      talent: [133531],
    },
    {
      id: 'n-1245414',
      kind: 'count',
      what: 'casts',
      spells: [
        {
          name: 'Voidblade',
          id: 1245414,
        },
      ],
      title: 'Voidblade casts',
      section: 'Cooldowns',
      talent: [134272],
    },
    {
      id: 'n-1246169',
      kind: 'count',
      what: 'casts',
      spells: [
        {
          name: 'The Hunt',
          id: 1246169,
        },
      ],
      title: 'The Hunt casts',
      section: 'Cooldowns',
      talent: [135736],
    },
    {
      id: 'ce-198589',
      kind: 'castEfficiency',
      spell: {
        name: 'Blur',
        id: 198589,
      },
      cooldown: 60,
      charges: 2,
      target: 0.6,
      section: 'Defensives',
    },
    {
      id: 'breakdown',
      kind: 'breakdown',
      metric: 'damage',
      section: 'Breakdown',
    },
  ],
  '577': [
    {
      id: 'active',
      kind: 'activeTime',
      section: 'Core',
    },
    {
      id: 'waste',
      kind: 'resourceWaste',
      section: 'Core',
    },
    {
      id: 'ce-258920',
      kind: 'castEfficiency',
      spell: {
        name: 'Immolation Aura',
        id: 258920,
      },
      cooldown: 30,
      charges: 2,
      target: 0.95,
      section: 'Core',
    },
    {
      id: 'ce-185123',
      kind: 'castEfficiency',
      spell: {
        name: 'Throw Glaive',
        id: 185123,
      },
      cooldown: 9,
      charges: 2,
      target: 0.8,
      optional: true,
      section: 'Core',
    },
    {
      id: 'n-188499',
      kind: 'count',
      what: 'casts',
      spells: [
        {
          name: 'Blade Dance',
          id: 188499,
        },
        {
          name: 'Death Sweep',
          id: 210152,
        },
      ],
      title: 'Blade Dance casts',
      section: 'Core',
    },
    {
      id: 'n-213243',
      kind: 'count',
      what: 'casts',
      spells: [
        {
          name: 'Felblade',
          id: 213243,
        },
      ],
      title: 'Felblade casts',
      section: 'Core',
    },
    {
      id: 'up-208628',
      kind: 'buffUptime',
      spell: {
        name: 'Exergy',
        id: 208628,
      },
      title: 'Exergy uptime',
      target: 0.55,
      section: 'Core',
      talent: [112943],
    },
    {
      id: 'n-198013',
      kind: 'count',
      what: 'casts',
      spells: [
        {
          name: 'Eye Beam',
          id: 198013,
        },
      ],
      title: 'Eye Beam casts',
      section: 'Cooldowns',
    },
    {
      id: 'ce-258860',
      kind: 'castEfficiency',
      spell: {
        name: 'Essence Break',
        id: 258860,
      },
      cooldown: 30,
      target: 0.8,
      talent: [112956],
      section: 'Cooldowns',
    },
    {
      id: 'cw-258860',
      kind: 'cooldownWindow',
      spell: {
        name: 'Essence Break',
        id: 258860,
      },
      ends: 4,
      spells: [
        {
          name: 'Annihilation',
          id: 201427,
        },
        {
          name: 'Death Sweep',
          id: 210152,
        },
        {
          name: 'Chaos Strike',
          id: 162794,
        },
        {
          name: 'Blade Dance',
          id: 188499,
        },
      ],
      min: 3,
      show: 'table',
      title: 'Essence Break: buffed casts',
      section: 'Cooldowns',
      talent: [112956],
    },
    {
      id: 'ce-370965',
      kind: 'castEfficiency',
      spell: {
        name: 'The Hunt',
        id: 370965,
      },
      cooldown: 60,
      target: 0.8,
      talent: [112830],
      section: 'Cooldowns',
    },
    {
      id: 'ce-200166',
      kind: 'castEfficiency',
      spell: {
        name: 'Metamorphosis',
        id: 200166,
      },
      target: 0.8,
      section: 'Cooldowns',
      cooldown: 120,
    },
    {
      id: 'up-162264',
      kind: 'buffUptime',
      spell: {
        name: 'Metamorphosis',
        id: 162264,
      },
      title: 'Metamorphosis uptime',
      section: 'Cooldowns',
    },
    {
      id: 'ce-198589',
      kind: 'castEfficiency',
      spell: {
        name: 'Blur',
        id: 198589,
      },
      cooldown: 60,
      target: 0.6,
      section: 'Defensives',
      charges: 2,
    },
    {
      id: 'ce-196718',
      kind: 'castEfficiency',
      spell: {
        name: 'Darkness',
        id: 196718,
      },
      cooldown: 300,
      target: 0.5,
      optional: true,
      section: 'Defensives',
      talent: [112921],
    },
    {
      id: 'breakdown',
      kind: 'breakdown',
      metric: 'damage',
      section: 'Breakdown',
    },
  ],
  '581': [
    {
      id: 'active',
      kind: 'activeTime',
      section: 'Core',
    },
    {
      id: 'waste',
      kind: 'resourceWaste',
      section: 'Core',
    },
    {
      id: 'up-247456',
      kind: 'buffUptime',
      on: 'enemies',
      spell: {
        name: 'Frailty',
        id: 247456,
      },
      title: 'Frailty uptime',
      target: 0.9,
      section: 'Core',
      talent: [112893],
    },
    {
      id: 'ce-263642',
      kind: 'castEfficiency',
      spell: {
        name: 'Fracture',
        id: 263642,
      },
      charges: 2,
      target: 0.9,
      section: 'Rotation',
      title: 'Fracture charges',
    },
    {
      id: 'n-258920',
      kind: 'count',
      what: 'casts',
      spells: [
        {
          name: 'Immolation Aura',
          id: 258920,
        },
      ],
      title: 'Immolation Aura casts',
      section: 'Rotation',
    },
    {
      id: 'ce-204596',
      kind: 'castEfficiency',
      spell: {
        name: 'Sigil of Flame',
        id: 204596,
      },
      target: 0.9,
      optional: true,
      section: 'Rotation',
      cooldown: 30,
      talentCooldowns: [
        {
          cooldown: 25.5,
          talent: [112878],
        },
      ],
    },
    {
      id: 'n-247454',
      kind: 'count',
      what: 'casts',
      spells: [
        {
          name: 'Spirit Bomb',
          id: 247454,
        },
      ],
      title: 'Spirit Bomb casts',
      section: 'Rotation',
    },
    {
      id: 'ce-212084',
      kind: 'castEfficiency',
      spell: {
        name: 'Fel Devastation',
        id: 212084,
      },
      cooldown: 40.0,
      target: 0.8,
      talent: [112908],
      section: 'Cooldowns',
    },
    {
      id: 'ce-390163',
      kind: 'castEfficiency',
      spell: {
        name: 'Sigil of Spite',
        id: 390163,
      },
      target: 0.9,
      talent: [112894],
      section: 'Cooldowns',
      cooldown: 60,
      talentCooldowns: [
        {
          cooldown: 51,
          talent: [112878],
        },
      ],
    },
    {
      id: 'ce-207407',
      kind: 'castEfficiency',
      spell: {
        name: 'Soul Carver',
        id: 207407,
      },
      cooldown: 60,
      target: 0.8,
      optional: true,
      section: 'Cooldowns',
      talent: [112898],
    },
    {
      id: 'ce-203720',
      kind: 'castEfficiency',
      spell: {
        name: 'Demon Spikes',
        id: 203720,
      },
      cooldown: 20,
      charges: 2,
      target: 0.8,
      section: 'Defensive Cooldowns and Mitigation',
    },
    {
      id: 'n-204021',
      kind: 'count',
      what: 'casts',
      spells: [
        {
          name: 'Fiery Brand',
          id: 204021,
        },
      ],
      title: 'Fiery Brand casts',
      section: 'Defensive Cooldowns and Mitigation',
    },
    {
      id: 'up-207771',
      kind: 'buffUptime',
      on: 'enemies',
      spell: {
        name: 'Fiery Brand',
        id: 207771,
      },
      title: 'Fiery Brand uptime',
      target: 0.2,
      section: 'Defensive Cooldowns and Mitigation',
    },
    {
      id: 'n-187827',
      kind: 'count',
      what: 'casts',
      spells: [
        {
          name: 'Metamorphosis',
          id: 187827,
        },
      ],
      title: 'Metamorphosis casts',
      section: 'Defensive Cooldowns and Mitigation',
    },
    {
      id: 'breakdown',
      kind: 'breakdown',
      metric: 'damage',
      section: 'Breakdown',
    },
  ],
  '102': [
    {
      id: 'active',
      kind: 'activeTime',
      section: 'Core',
    },
    {
      id: 'up-164812',
      kind: 'buffUptime',
      on: 'enemies',
      spell: {
        name: 'Moonfire',
        id: 164812,
      },
      title: 'Moonfire uptime',
      target: 0.9,
      section: 'Core',
    },
    {
      id: 'up-164815',
      kind: 'buffUptime',
      on: 'enemies',
      spell: {
        name: 'Sunfire',
        id: 164815,
      },
      title: 'Sunfire uptime',
      target: 0.9,
      section: 'Core',
    },
    {
      id: 'waste',
      kind: 'resourceWaste',
      title: 'Astral Power wasted',
      section: 'Core',
    },
    {
      id: 'up-48517',
      kind: 'buffUptime',
      spell: {
        name: 'Eclipse (Solar)',
        id: 48517,
      },
      title: 'Solar Eclipse up',
      section: 'Eclipse',
      talent: [109858],
    },
    {
      id: 'up-48518',
      kind: 'buffUptime',
      spell: {
        name: 'Eclipse (Lunar)',
        id: 48518,
      },
      title: 'Lunar Eclipse up',
      section: 'Eclipse',
      talent: [109858],
    },
    {
      id: 'ce-1233346',
      kind: 'castEfficiency',
      spell: {
        name: 'Solar Eclipse',
        id: 1233346,
      },
      cooldown: 32,
      charges: 2,
      title: 'Eclipse',
      section: 'Eclipse',
      forms: [
        {
          name: 'Lunar Eclipse',
          id: 1233272,
        },
      ],
      talent: [109858],
    },
    {
      id: 'up-279709',
      kind: 'buffUptime',
      spell: {
        name: 'Starlord',
        id: 279709,
      },
      title: 'Starlord up',
      section: 'Rotation',
      talent: [109840],
    },
    {
      id: 'proc-450360',
      kind: 'procConsumption',
      spell: {
        name: 'Touch the Cosmos',
        id: 450360,
      },
      spells: [
        {
          name: 'Starsurge',
          id: 78674,
        },
        {
          name: 'Starfall',
          id: 191034,
        },
      ],
      title: 'Touch the Cosmos used',
      section: 'Rotation',
      talent: [109857],
    },
    {
      id: 'proc-393944',
      kind: 'procConsumption',
      spell: {
        name: "Starweaver's Weft",
        id: 393944,
      },
      spells: [
        {
          name: 'Starsurge',
          id: 78674,
        },
      ],
      title: 'Free Starsurge used',
      section: 'Rotation',
      talent: [109873],
    },
    {
      id: 'proc-393942',
      kind: 'procConsumption',
      spell: {
        name: "Starweaver's Warp",
        id: 393942,
      },
      spells: [
        {
          name: 'Starfall',
          id: 191034,
        },
      ],
      title: 'Free Starfall used',
      section: 'Rotation',
      talent: [109873],
    },
    {
      id: 'ce-102560',
      kind: 'castEfficiency',
      spell: {
        name: 'Incarnation: Chosen of Elune',
        id: 102560,
      },
      cooldown: 60,
      target: 0.9,
      title: 'Incarnation',
      section: 'Cooldowns',
      charges: 2,
      talent: [109839],
    },
    {
      id: 'cw-102560',
      kind: 'cooldownWindow',
      spell: {
        name: 'Incarnation: Chosen of Elune',
        id: 102560,
      },
      ends: 'buff',
      spells: [
        {
          name: 'Wrath',
        },
        {
          name: 'Starfire',
        },
        {
          name: 'Starsurge',
        },
        {
          name: 'Starfall',
        },
      ],
      min: 12,
      show: 'table',
      title: 'Incarnation: casts inside',
      section: 'Cooldowns',
      talent: [109839],
    },
    {
      id: 'ce-205636',
      kind: 'castEfficiency',
      spell: {
        name: 'Force of Nature',
        id: 205636,
      },
      target: 0.9,
      talent: [109844],
      section: 'Cooldowns',
      cooldown: 30,
    },
    {
      id: 'ce-202770',
      kind: 'castEfficiency',
      spell: {
        name: 'Fury of Elune',
        id: 202770,
      },
      target: 0.9,
      talent: [109859],
      section: 'Cooldowns',
    },
    {
      id: 'ce-88747',
      kind: 'castEfficiency',
      spell: {
        name: 'Wild Mushroom',
        id: 88747,
      },
      cooldown: 30.0,
      charges: 3,
      target: 0.9,
      talent: [128232],
      section: 'Cooldowns',
    },
    {
      id: 'breakdown',
      kind: 'breakdown',
      metric: 'damage',
      section: 'Breakdown',
    },
  ],
  '103': [
    {
      id: 'active',
      kind: 'activeTime',
      section: 'Core Rotation',
    },
    {
      id: 'waste',
      kind: 'resourceWaste',
      title: 'Energy wasted',
      section: 'Core Rotation',
    },
    {
      id: 'up-155722',
      kind: 'buffUptime',
      on: 'enemies',
      spell: {
        name: 'Rake',
        id: 155722,
      },
      title: 'Rake uptime',
      target: 0.95,
      section: 'Core Rotation',
    },
    {
      id: 'up-1079',
      kind: 'buffUptime',
      on: 'enemies',
      spell: {
        name: 'Rip',
        id: 1079,
      },
      title: 'Rip uptime',
      target: 0.95,
      section: 'Core Rotation',
    },
    {
      id: 'proc-135700',
      kind: 'procConsumption',
      spell: {
        name: 'Clearcasting',
        id: 135700,
      },
      spells: [
        {
          name: 'Shred',
          id: 5221,
        },
        {
          name: 'Swipe',
          id: 106785,
        },
      ],
      title: 'Clearcasting used',
      section: 'Advanced Rotation',
      talent: [103187],
    },
    {
      id: 'up-69369',
      kind: 'buffUptime',
      spell: {
        name: 'Predatory Swiftness',
        id: 69369,
      },
      title: 'Predatory Swiftness up',
      section: 'Advanced Rotation',
    },
    {
      id: 'ce-5217',
      kind: 'castEfficiency',
      spell: {
        name: "Tiger's Fury",
        id: 5217,
      },
      cooldown: 30.0,
      target: 0.9,
      talent: [103188],
      section: 'Cooldowns',
    },
    {
      id: 'ce-106951',
      kind: 'castEfficiency',
      spell: {
        name: 'Berserk',
        id: 106951,
      },
      target: 0.9,
      talent: [103162],
      section: 'Cooldowns',
      cooldown: 180,
      talentCooldowns: [
        {
          cooldown: 120,
          talent: [103161],
        },
      ],
    },
    {
      id: 'cw-106951',
      kind: 'cooldownWindow',
      spell: {
        name: 'Berserk',
        id: 106951,
      },
      ends: 'buff',
      spells: [
        {
          name: 'Ferocious Bite',
          id: 22568,
        },
        {
          name: 'Rip',
          id: 1079,
        },
        {
          name: 'Primal Wrath',
          id: 285381,
        },
      ],
      min: 3,
      show: 'table',
      title: 'Berserk: finishers inside',
      section: 'Cooldowns',
    },
    {
      id: 'ce-391528',
      kind: 'castEfficiency',
      spell: {
        name: 'Convoke the Spirits',
        id: 391528,
      },
      target: 0.9,
      talent: [109838, 103177, 103200, 103119],
      section: 'Cooldowns',
      cooldown: 120,
      talentCooldowns: [
        {
          cooldown: 60,
          talent: [103176],
        },
      ],
    },
    {
      id: 'ce-274837',
      kind: 'castEfficiency',
      spell: {
        name: 'Feral Frenzy',
        id: 274837,
      },
      target: 0.9,
      talent: [103175],
      section: 'Cooldowns',
      cooldown: 45,
      talentCooldowns: [
        {
          cooldown: 30,
          talent: [103174],
        },
      ],
    },
    {
      id: 'ce-1244258',
      kind: 'castEfficiency',
      spell: {
        name: 'Chomp',
        id: 1244258,
      },
      cooldown: 20.0,
      target: 0.8,
      talent: [134212],
      section: 'Cooldowns',
    },
    {
      id: 'breakdown',
      kind: 'breakdown',
      metric: 'damage',
      section: 'Breakdown',
    },
  ],
  '104': [
    {
      id: 'active',
      kind: 'activeTime',
      section: 'Rotation',
    },
    {
      id: 'n-33917',
      kind: 'count',
      what: 'casts',
      spells: [
        {
          name: 'Mangle',
          id: 33917,
        },
      ],
      title: 'Mangle casts',
      section: 'Rotation',
    },
    {
      id: 'n-77758',
      kind: 'count',
      what: 'casts',
      spells: [
        {
          name: 'Thrash',
          id: 77758,
        },
      ],
      title: 'Thrash casts',
      section: 'Rotation',
    },
    {
      id: 'up-164812',
      kind: 'buffUptime',
      on: 'enemies',
      spell: {
        name: 'Moonfire',
        id: 164812,
      },
      title: 'Moonfire uptime',
      section: 'Rotation',
    },
    {
      id: 'up-192081',
      kind: 'buffUptime',
      spell: {
        name: 'Ironfur',
        id: 192081,
      },
      title: 'Ironfur up',
      target: 0.9,
      section: 'Ironfur',
    },
    {
      id: 'waste',
      kind: 'resourceWaste',
      title: 'Rage wasted',
      section: 'Rage',
    },
    {
      id: 'n-6807',
      kind: 'count',
      what: 'casts',
      spells: [
        {
          name: 'Maul',
          id: 6807,
        },
      ],
      title: 'Maul casts',
      section: 'Rage',
    },
    {
      id: 'ce-22812',
      kind: 'castEfficiency',
      spell: {
        name: 'Barkskin',
        id: 22812,
      },
      cooldown: 30,
      title: 'Barkskin',
      section: 'Major Defensives',
    },
    {
      id: 'ce-102558',
      kind: 'castEfficiency',
      spell: {
        name: 'Incarnation: Guardian of Ursoc',
        id: 102558,
      },
      cooldown: 120,
      title: 'Incarnation: Guardian of Ursoc',
      section: 'Offensive Cooldowns',
      optional: true,
    },
    {
      id: 'ce-1270292',
      kind: 'castEfficiency',
      spell: {
        name: 'Lunar Beam',
        id: 1270292,
      },
      cooldown: 30,
      title: 'Lunar Beam',
      section: 'Offensive Cooldowns',
      talent: [114700],
    },
    {
      id: 'ce-1252871',
      kind: 'castEfficiency',
      spell: {
        name: 'Red Moon',
        id: 1252871,
      },
      cooldown: 30,
      title: 'Red Moon',
      section: 'Offensive Cooldowns',
      talent: [135336],
    },
    {
      id: 'breakdown',
      kind: 'breakdown',
      metric: 'damage',
      section: 'Breakdown',
    },
  ],
  '105': [
    {
      id: 'active',
      kind: 'activeTime',
      section: 'Always Be Casting',
    },
    {
      id: 'up-1227806',
      kind: 'buffUptime',
      on: 'allies',
      spell: {
        name: 'Lifebloom',
        id: 1227806,
      },
      title: 'Lifebloom on average',
      section: 'Core Spells and Buffs',
      measure: 'average',
    },
    {
      id: 'up-774',
      kind: 'buffUptime',
      on: 'allies',
      measure: 'average',
      spell: {
        name: 'Rejuvenation',
        id: 774,
      },
      title: 'Rejuvenation on average',
      section: 'Core Spells and Buffs',
    },
    {
      id: 'up-1232285',
      kind: 'buffUptime',
      spell: {
        name: 'Efflorescence',
        id: 1232285,
      },
      title: 'Efflorescence up',
      section: 'Core Spells and Buffs',
    },
    {
      id: 'proc-16870',
      kind: 'procConsumption',
      spell: {
        name: 'Clearcasting',
        id: 16870,
      },
      spells: [
        {
          name: 'Regrowth',
          id: 8936,
        },
      ],
      title: 'Clearcasting used on Regrowth',
      section: 'Core Spells and Buffs',
    },
    {
      id: 'n-18562',
      kind: 'count',
      what: 'casts',
      spells: [
        {
          name: 'Swiftmend',
          id: 18562,
        },
      ],
      title: 'Swiftmend casts',
      section: 'Core Spells and Buffs',
    },
    {
      id: 'ce-48438',
      kind: 'castEfficiency',
      spell: {
        name: 'Wild Growth',
        id: 48438,
      },
      cooldown: 10,
      title: 'Wild Growth',
      section: 'Core Spells and Buffs',
      talent: [103283],
    },
    {
      id: 'ce-132158',
      kind: 'castEfficiency',
      spell: {
        name: "Nature's Swiftness",
        id: 132158,
      },
      cooldown: 60,
      target: 0.8,
      title: "Nature's Swiftness",
      section: 'Core Spells and Buffs',
      talent: [103101],
    },
    {
      id: 'ce-391528',
      kind: 'castEfficiency',
      spell: {
        name: 'Convoke the Spirits',
        id: 391528,
      },
      cooldown: 60,
      target: 0.8,
      title: 'Convoke the Spirits',
      section: 'Healing Cooldowns',
      talent: [109838, 103177, 103200, 103119],
    },
    {
      id: 'ce-33891',
      kind: 'castEfficiency',
      spell: {
        name: 'Incarnation: Tree of Life',
        id: 33891,
      },
      cooldown: 180.0,
      target: 0.8,
      talent: [103120],
      section: 'Healing Cooldowns',
    },
    {
      id: 'ce-29166',
      kind: 'castEfficiency',
      spell: {
        name: 'Innervate',
        id: 29166,
      },
      cooldown: 180.0,
      target: 0.8,
      talent: [103324],
      section: 'Healing Cooldowns',
    },
    {
      id: 'breakdown',
      kind: 'breakdown',
      metric: 'healing',
      section: 'Breakdown',
    },
  ],
  '1473': [
    {
      id: 'active',
      kind: 'activeTime',
      section: 'Core Rotation',
    },
    {
      id: 'up-395296',
      kind: 'buffUptime',
      section: 'Core Rotation',
      title: 'Ebon Might on yourself',
      spell: {
        name: 'Ebon Might',
        id: 395296,
      },
      target: 0.9,
    },
    {
      id: 'up-395152',
      kind: 'buffUptime',
      on: 'allies',
      measure: 'average',
      section: 'Core Rotation',
      title: 'Ebon Might on allies (average)',
      spell: {
        name: 'Ebon Might',
        id: 395152,
      },
    },
    {
      id: 'up-410089',
      kind: 'buffUptime',
      on: 'allies',
      measure: 'average',
      section: 'Core Rotation',
      title: 'Prescience on allies (average)',
      spell: {
        name: 'Prescience',
        id: 410089,
      },
    },
    {
      id: 'n-395152',
      section: 'Core Rotation',
      kind: 'count',
      what: 'casts',
      spells: [
        {
          name: 'Ebon Might',
          id: 395152,
        },
      ],
      title: 'Ebon Might casts',
    },
    {
      id: 'ce-409311',
      kind: 'castEfficiency',
      section: 'Core Rotation',
      title: 'Prescience',
      spell: {
        name: 'Prescience',
        id: 409311,
      },
      cooldown: 12,
      charges: 2,
      target: 0.9,
    },
    {
      id: 'n-396286',
      section: 'Core Rotation',
      kind: 'count',
      what: 'casts',
      spells: [
        {
          name: 'Upheaval',
          id: 396286,
        },
      ],
      title: 'Upheaval casts',
    },
    {
      section: 'Core Rotation',
      id: 'n-382266',
      kind: 'count',
      what: 'casts',
      spells: [
        {
          name: 'Fire Breath',
          id: 382266,
        },
      ],
      title: 'Fire Breath casts',
    },
    {
      id: 'proc-392268',
      kind: 'procConsumption',
      section: 'Procs',
      title: 'Essence Burst used',
      spell: {
        name: 'Essence Burst',
        id: 392268,
      },
      spells: [
        {
          name: 'Eruption',
          id: 395160,
        },
      ],
      target: 0.9,
    },
    {
      id: 'ce-403631',
      kind: 'castEfficiency',
      section: 'Cooldowns',
      title: 'Breath of Eons',
      spell: {
        name: 'Breath of Eons',
        id: 403631,
      },
      cooldown: 80,
      target: 0.95,
      talent: [115536],
    },
    {
      id: 'cw-403631',
      kind: 'cooldownWindow',
      section: 'Cooldowns',
      title: 'Breath of Eons window',
      spell: {
        name: 'Breath of Eons',
        id: 403631,
      },
      ends: 10,
      min: 3,
      show: 'table',
      spells: [
        {
          name: 'Eruption',
          id: 395160,
        },
        {
          name: 'Ebon Might',
          id: 395152,
        },
        {
          name: 'Upheaval',
          id: 396286,
        },
        {
          name: 'Fire Breath',
          id: 382266,
        },
        {
          name: 'Prescience',
          id: 409311,
        },
      ],
      talent: [115536],
    },
    {
      id: 'ce-404977',
      kind: 'castEfficiency',
      spell: {
        name: 'Time Skip',
        id: 404977,
      },
      target: 0.95,
      talent: [115533],
      section: 'Cooldowns',
      title: 'Time Skip',
      cooldown: 135,
    },
    {
      id: 'breakdown',
      kind: 'breakdown',
      metric: 'damage',
      section: 'Breakdown',
    },
  ],
  '1467': [
    {
      id: 'active',
      kind: 'activeTime',
      section: 'Core',
    },
    {
      id: 'proc-359618',
      kind: 'procConsumption',
      section: 'Core',
      title: 'Essence Burst used',
      spell: {
        name: 'Essence Burst',
        id: 359618,
      },
      spells: [
        {
          name: 'Disintegrate',
          id: 356995,
        },
        {
          name: 'Pyre',
          id: 357211,
        },
      ],
      target: 0.9,
    },
    {
      id: 'proc-375802',
      kind: 'procConsumption',
      section: 'Core',
      title: 'Burnout used',
      spell: {
        name: 'Burnout',
        id: 375802,
      },
      spells: [
        {
          name: 'Living Flame',
          id: 361469,
        },
      ],
      target: 0.9,
    },
    {
      section: 'Core',
      id: 'n-382266',
      kind: 'count',
      what: 'casts',
      spells: [
        {
          name: 'Fire Breath',
          id: 382266,
        },
      ],
      title: 'Fire Breath casts',
    },
    {
      id: 'n-359073',
      section: 'Core',
      kind: 'count',
      what: 'casts',
      spells: [
        {
          name: 'Eternity Surge',
          id: 359073,
        },
      ],
      title: 'Eternity Surge casts',
    },
    {
      id: 'ce-375087',
      kind: 'castEfficiency',
      spell: {
        name: 'Dragonrage',
        id: 375087,
      },
      cooldown: 120.0,
      target: 0.95,
      talent: [115643],
      section: 'Cooldowns',
      title: 'Dragonrage',
    },
    {
      id: 'cw-375087',
      kind: 'cooldownWindow',
      section: 'Cooldowns',
      title: 'Dragonrage window',
      spell: {
        name: 'Dragonrage',
        id: 375087,
      },
      ends: 'buff',
      min: 6,
      show: 'table',
      spells: [
        {
          name: 'Disintegrate',
          id: 356995,
        },
        {
          name: 'Fire Breath',
          id: 382266,
        },
        {
          name: 'Eternity Surge',
          id: 359073,
        },
        {
          name: 'Shattering Star',
          id: 370452,
        },
        {
          name: 'Pyre',
          id: 357211,
        },
      ],
    },
    {
      id: 'ce-370553',
      kind: 'castEfficiency',
      section: 'Cooldowns',
      title: 'Tip the Scales',
      spell: {
        name: 'Tip the Scales',
        id: 370553,
      },
      cooldown: 120,
      optional: true,
    },
    {
      id: 'breakdown',
      kind: 'breakdown',
      metric: 'damage',
      section: 'Breakdown',
    },
  ],
  '1468': [
    {
      id: 'active',
      kind: 'activeTime',
      section: 'Core Spells and Buffs',
    },
    {
      id: 'proc-369299',
      kind: 'procConsumption',
      section: 'Core Spells and Buffs',
      title: 'Essence Burst used',
      spell: {
        name: 'Essence Burst',
        id: 369299,
      },
      spells: [
        {
          name: 'Emerald Blossom',
          id: 355913,
        },
        {
          name: 'Echo',
          id: 364343,
        },
      ],
      target: 0.9,
    },
    {
      id: 'up-364343',
      kind: 'buffUptime',
      on: 'allies',
      measure: 'average',
      section: 'Core Spells and Buffs',
      title: 'Echoes out (average)',
      spell: {
        name: 'Echo',
        id: 364343,
      },
      talent: [115653],
    },
    {
      id: 'up-366155',
      kind: 'buffUptime',
      on: 'allies',
      measure: 'average',
      section: 'Core Spells and Buffs',
      title: 'Reversions out (average)',
      spell: {
        name: 'Reversion',
        id: 366155,
      },
    },
    {
      id: 'ce-355936',
      kind: 'castEfficiency',
      section: 'Core Spells and Buffs',
      title: 'Dream Breath',
      spell: {
        name: 'Dream Breath',
        id: 355936,
      },
      cooldown: 20,
      target: 0.9,
      charges: 2,
    },
    {
      id: 'ce-363534',
      kind: 'castEfficiency',
      section: 'Healing cooldowns',
      title: 'Rewind',
      spell: {
        name: 'Rewind',
        id: 363534,
      },
      cooldown: 240,
      optional: true,
      talent: [115651],
    },
    {
      id: 'ce-359816',
      kind: 'castEfficiency',
      spell: {
        name: 'Dream Flight',
        id: 359816,
      },
      cooldown: 120.0,
      talent: [115573],
      section: 'Healing cooldowns',
      title: 'Dream Flight',
      optional: true,
    },
    {
      id: 'breakdown',
      kind: 'breakdown',
      metric: 'healing',
      section: 'Breakdown',
    },
  ],
  '253': [
    {
      id: 'active',
      kind: 'activeTime',
      section: 'Core',
    },
    {
      id: 'waste',
      kind: 'resourceWaste',
      section: 'Core',
      title: 'Focus wasted',
    },
    {
      id: 'up-272790',
      kind: 'buffUptime',
      on: 'allies',
      section: 'Core',
      title: 'Pet Frenzy uptime',
      spell: {
        name: 'Frenzy',
        id: 272790,
      },
      target: 0.9,
      spells: [
        {
          name: 'Barbed Shot',
          id: 217200,
        },
      ],
    },
    {
      id: 'ce-34026',
      kind: 'castEfficiency',
      spell: {
        name: 'Kill Command',
        id: 34026,
      },
      target: 0.85,
      talent: [126408],
      section: 'Core',
      title: 'Kill Command',
      cooldown: 6,
      charges: 2,
    },
    {
      id: 'ce-217200',
      kind: 'castEfficiency',
      section: 'Core',
      title: 'Barbed Shot',
      spell: {
        name: 'Barbed Shot',
        id: 217200,
      },
      cooldown: 12,
      charges: 2,
      target: 0.9,
    },
    {
      id: 'ce-19574',
      kind: 'castEfficiency',
      spell: {
        name: 'Bestial Wrath',
        id: 19574,
      },
      target: 0.9,
      talent: [126402],
      section: 'Cooldowns',
      title: 'Bestial Wrath',
      cooldown: 30,
    },
    {
      id: 'cw-19574',
      kind: 'cooldownWindow',
      section: 'Cooldowns',
      title: 'Bestial Wrath window',
      spell: {
        name: 'Bestial Wrath',
        id: 19574,
      },
      ends: 'buff',
      min: 4,
      show: 'table',
      spells: [
        {
          name: 'Kill Command',
          id: 34026,
        },
        {
          name: 'Barbed Shot',
          id: 217200,
        },
        {
          name: 'Cobra Shot',
          id: 193455,
        },
        {
          name: 'Dire Beast',
          id: 132764,
        },
      ],
    },
    {
      id: 'breakdown',
      kind: 'breakdown',
      metric: 'damage',
      section: 'Breakdown',
    },
  ],
  '254': [
    {
      id: 'active',
      kind: 'activeTime',
      section: 'Core',
    },
    {
      id: 'waste',
      kind: 'resourceWaste',
      section: 'Core',
      title: 'Focus wasted',
    },
    {
      id: 'proc-260242',
      kind: 'procConsumption',
      section: 'Procs',
      title: 'Precise Shots used',
      spell: {
        name: 'Precise Shots',
        id: 260242,
      },
      spells: [
        {
          name: 'Arcane Shot',
          id: 185358,
        },
        {
          name: 'Multi-Shot',
          id: 257620,
        },
      ],
      target: 0.9,
    },
    {
      id: 'proc-194594',
      kind: 'procConsumption',
      section: 'Procs',
      title: 'Lock and Load used',
      spell: {
        name: 'Lock and Load',
        id: 194594,
      },
      spells: [
        {
          name: 'Aimed Shot',
          id: 19434,
        },
      ],
      target: 0.9,
      talent: [132193],
    },
    {
      id: 'ce-19434',
      kind: 'castEfficiency',
      spell: {
        name: 'Aimed Shot',
        id: 19434,
      },
      charges: 2,
      target: 0.9,
      talent: [128404],
      section: 'Rotation',
      title: 'Aimed Shot',
      cooldown: 12,
    },
    {
      section: 'Rotation',
      id: 'n-257044',
      kind: 'count',
      what: 'casts',
      spells: [
        {
          name: 'Rapid Fire',
          id: 257044,
        },
      ],
      title: 'Rapid Fire casts',
    },
    {
      id: 'ce-288613',
      kind: 'castEfficiency',
      spell: {
        name: 'Trueshot',
        id: 288613,
      },
      target: 0.95,
      talent: [128367],
      section: 'Cooldowns',
      title: 'Trueshot',
      cooldown: 120,
    },
    {
      id: 'cw-288613',
      kind: 'cooldownWindow',
      section: 'Cooldowns',
      title: 'Trueshot window',
      spell: {
        name: 'Trueshot',
        id: 288613,
      },
      ends: 'buff',
      min: 6,
      show: 'table',
      spells: [
        {
          name: 'Aimed Shot',
          id: 19434,
        },
        {
          name: 'Rapid Fire',
          id: 257044,
        },
        {
          name: 'Volley',
          id: 260243,
        },
      ],
    },
    {
      id: 'ce-260243',
      kind: 'castEfficiency',
      spell: {
        name: 'Volley',
        id: 260243,
      },
      cooldown: 45.0,
      target: 0.9,
      talent: [128376],
      section: 'Cooldowns',
      title: 'Volley',
      optional: true,
    },
    {
      id: 'up-257044',
      kind: 'buffUptime',
      on: 'enemies',
      section: 'Debuffs',
      title: "Spotter's Mark uptime",
      spell: {
        name: "Spotter's Mark: Rapid Fire",
        id: 1301098,
      },
    },
    {
      id: 'breakdown',
      kind: 'breakdown',
      metric: 'damage',
      section: 'Breakdown',
    },
  ],
  '255': [
    {
      id: 'active',
      kind: 'activeTime',
      section: 'Core',
    },
    {
      id: 'waste',
      kind: 'resourceWaste',
      section: 'Core',
      title: 'Focus wasted',
    },
    {
      id: 'ce-259489',
      kind: 'castEfficiency',
      spell: {
        name: 'Kill Command',
        id: 259489,
      },
      charges: 2,
      talent: [126314],
      section: 'Core',
      title: 'Kill Command',
      cooldown: 5,
      target: 0.85,
    },
    {
      section: 'Core',
      id: 'n-259495',
      kind: 'count',
      what: 'casts',
      spells: [
        {
          name: 'Wildfire Bomb',
          id: 259495,
        },
      ],
      title: 'Wildfire Bomb casts',
    },
    {
      id: 'ce-1261193',
      kind: 'castEfficiency',
      section: 'Core',
      title: 'Boomstick',
      spell: {
        name: 'Boomstick',
        id: 1261193,
      },
      cooldown: 45,
      optional: true,
      talent: [135515],
    },
    {
      id: 'up-1253171',
      kind: 'buffUptime',
      on: 'enemies',
      section: 'Core',
      title: 'Wildfire Bomb burning',
      spell: {
        name: 'Wildfire Bomb',
        id: 1253171,
      },
    },
    {
      id: 'ce-1253859',
      kind: 'castEfficiency',
      spell: {
        name: 'Takedown',
        id: 1253859,
      },
      target: 0.85,
      talent: [135514],
      section: 'Cooldowns',
      title: 'Takedown',
      cooldown: 90,
    },
    {
      id: 'cw-1253859',
      kind: 'cooldownWindow',
      section: 'Cooldowns',
      title: 'Takedown window',
      spell: {
        name: 'Takedown',
        id: 1253859,
      },
      ends: 'buff',
      min: 4,
      show: 'table',
      spells: [
        {
          name: 'Kill Command',
          id: 259489,
        },
        {
          name: 'Wildfire Bomb',
          id: 259495,
        },
        {
          name: 'Raptor Strike',
          id: 186270,
        },
        {
          name: 'Boomstick',
          id: 1261193,
        },
      ],
    },
    {
      id: 'breakdown',
      kind: 'breakdown',
      metric: 'damage',
      section: 'Breakdown',
    },
  ],
  '62': [
    {
      id: 'active',
      kind: 'activeTime',
      section: 'Core',
    },
    {
      id: 'proc-263725',
      kind: 'procConsumption',
      section: 'Rotation',
      title: 'Clearcasting used',
      target: 0.9,
      spell: {
        name: 'Clearcasting',
        id: 263725,
      },
      spells: [
        {
          name: 'Arcane Missiles',
          id: 5143,
        },
      ],
    },
    {
      id: 'proc-1295942',
      kind: 'procConsumption',
      section: 'Rotation',
      title: 'Prismatic Bolt proc used',
      spell: {
        name: 'Prismatic Bolt!',
        id: 1295942,
      },
      spells: [
        {
          name: 'Prismatic Bolt',
          id: 1295924,
        },
      ],
      target: 0.9,
    },
    {
      id: 'ce-153626',
      kind: 'castEfficiency',
      spell: {
        name: 'Arcane Orb',
        id: 153626,
      },
      cooldown: 20.0,
      talent: [128689],
      section: 'Rotation',
      title: 'Arcane Orb',
      charges: 2,
    },
    {
      id: 'ce-365350',
      kind: 'castEfficiency',
      spell: {
        name: 'Arcane Surge',
        id: 365350,
      },
      cooldown: 90.0,
      target: 0.9,
      talent: [126519],
      section: 'Cooldowns',
      title: 'Arcane Surge',
    },
    {
      id: 'cw-365350',
      kind: 'cooldownWindow',
      section: 'Cooldowns',
      title: 'Casting during Arcane Surge',
      spell: {
        name: 'Arcane Surge',
        id: 365350,
      },
      ends: 'buff',
      min: 10,
      show: 'table',
      spells: [
        {
          name: 'Arcane Blast',
          id: 30451,
        },
        {
          name: 'Arcane Barrage',
          id: 44425,
        },
        {
          name: 'Arcane Missiles',
          id: 5143,
        },
        {
          name: 'Prismatic Bolt',
          id: 1295924,
        },
        {
          name: 'Arcane Orb',
          id: 153626,
        },
      ],
    },
    {
      id: 'ce-321507',
      kind: 'castEfficiency',
      spell: {
        name: 'Touch of the Magi',
        id: 321507,
      },
      cooldown: 45.0,
      target: 0.9,
      talent: [126538],
      section: 'Cooldowns',
      title: 'Touch of the Magi',
    },
    {
      id: 'cw-321507',
      kind: 'cooldownWindow',
      section: 'Cooldowns',
      title: 'Casting during Touch of the Magi',
      spell: {
        name: 'Touch of the Magi',
        id: 321507,
      },
      ends: 12,
      min: 7,
      show: 'table',
      spells: [
        {
          name: 'Arcane Blast',
          id: 30451,
        },
        {
          name: 'Arcane Barrage',
          id: 44425,
        },
        {
          name: 'Arcane Missiles',
          id: 5143,
        },
        {
          name: 'Prismatic Bolt',
          id: 1295924,
        },
        {
          name: 'Arcane Orb',
          id: 153626,
        },
      ],
    },
    {
      id: 'breakdown',
      kind: 'breakdown',
      metric: 'damage',
      section: 'Breakdown',
    },
  ],
  '63': [
    {
      id: 'active',
      kind: 'activeTime',
      section: 'Core',
    },
    {
      id: 'proc-48108',
      kind: 'procConsumption',
      section: 'Heating Up & Hot Streak',
      title: 'Hot Streak used',
      target: 0.9,
      spell: {
        name: 'Hot Streak!',
        id: 48108,
      },
      spells: [
        {
          name: 'Pyroblast',
          id: 11366,
        },
      ],
      goodSpells: [
        {
          name: 'Flamestrike',
          id: 2120,
        },
      ],
    },
    {
      id: 'n-108853',
      kind: 'count',
      what: 'casts',
      section: 'Heating Up & Hot Streak',
      title: 'Fire Blast casts',
      spells: [
        {
          name: 'Fire Blast',
          id: 108853,
        },
      ],
    },
    {
      id: 'up-383395',
      kind: 'buffUptime',
      section: 'Buffs & Procs',
      title: 'Feel the Burn',
      spell: {
        name: 'Feel the Burn',
        id: 383395,
      },
      talent: [124760],
    },
    {
      id: 'ce-190319',
      kind: 'castEfficiency',
      spell: {
        name: 'Combustion',
        id: 190319,
      },
      target: 0.9,
      talent: [124756],
      section: 'Cooldowns',
      title: 'Combustion',
      cooldown: 60,
    },
    {
      id: 'cw-190319',
      kind: 'cooldownWindow',
      section: 'Cooldowns',
      title: 'Hot Streak spenders in Combustion',
      spell: {
        name: 'Combustion',
        id: 190319,
      },
      ends: 'buff',
      min: 4,
      show: 'table',
      spells: [
        {
          name: 'Pyroblast',
          id: 11366,
        },
        {
          name: 'Flamestrike',
          id: 2120,
        },
        {
          name: 'Fire Blast',
          id: 108853,
        },
      ],
    },
    {
      id: 'ce-153561',
      kind: 'castEfficiency',
      section: 'Cooldowns',
      title: 'Meteor',
      spell: {
        name: 'Meteor',
        id: 153561,
      },
      cooldown: 30,
      target: 0.9,
      optional: true,
      talent: [124786],
    },
    {
      id: 'breakdown',
      kind: 'breakdown',
      metric: 'damage',
      section: 'Breakdown',
    },
  ],
  '64': [
    {
      id: 'active',
      kind: 'activeTime',
      section: 'Core',
    },
    {
      id: 'proc-190446',
      kind: 'procConsumption',
      section: 'Procs',
      title: 'Brain Freeze used',
      target: 0.95,
      spell: {
        name: 'Brain Freeze',
        id: 190446,
      },
      spells: [
        {
          name: 'Flurry',
          id: 44614,
        },
      ],
    },
    {
      id: 'proc-44544',
      kind: 'procConsumption',
      section: 'Procs',
      title: 'Fingers of Frost used',
      target: 0.9,
      spell: {
        name: 'Fingers of Frost',
        id: 44544,
      },
      spells: [
        {
          name: 'Ice Lance',
          id: 30455,
        },
      ],
    },
    {
      id: 'proc-1222865',
      kind: 'procConsumption',
      section: 'Procs',
      title: 'Glacial Spike ready used',
      target: 0.9,
      spell: {
        name: 'Glacial Spike!',
        id: 1222865,
      },
      spells: [
        {
          name: 'Glacial Spike',
          id: 199786,
        },
      ],
    },
    {
      id: 'n-44614',
      kind: 'count',
      what: 'casts',
      section: 'Procs',
      title: 'Flurry casts',
      spells: [
        {
          name: 'Flurry',
          id: 44614,
        },
      ],
    },
    {
      id: 'n-84714',
      kind: 'count',
      what: 'casts',
      section: 'Cooldowns',
      title: 'Frozen Orb casts',
      spells: [
        {
          name: 'Frozen Orb',
          id: 84714,
        },
      ],
    },
    {
      id: 'ce-205021',
      kind: 'castEfficiency',
      spell: {
        name: 'Ray of Frost',
        id: 205021,
      },
      cooldown: 60,
      talent: [80216],
      section: 'Cooldowns',
      title: 'Ray of Frost',
      talentCooldowns: [
        {
          cooldown: 60,
          charges: 2,
          talent: [137032],
        },
      ],
    },
    {
      id: 'breakdown',
      kind: 'breakdown',
      metric: 'damage',
      section: 'Breakdown',
    },
  ],
  '268': [
    {
      id: 'active',
      kind: 'activeTime',
      section: 'Core Skills',
    },
    {
      id: 'up-215479',
      kind: 'buffUptime',
      spell: {
        name: 'Shuffle',
        id: 215479,
      },
      title: 'Shuffle up',
      target: 0.98,
      section: 'Stagger Management',
    },
    {
      id: 'up-123725',
      kind: 'buffUptime',
      on: 'enemies',
      spell: {
        name: 'Breath of Fire',
        id: 123725,
      },
      title: 'Breath of Fire on enemies',
      section: 'Stagger Management',
    },
    {
      id: 'n-119582',
      kind: 'count',
      what: 'casts',
      spells: [
        {
          name: 'Purifying Brew',
          id: 119582,
        },
        {
          name: 'Celestial Infusion',
          id: 1241059,
        },
      ],
      title: 'Purifying Brew + Celestial Infusion casts',
      section: 'Stagger Management',
    },
    {
      id: 'proc-228563',
      kind: 'procConsumption',
      spell: {
        name: 'Blackout Combo',
        id: 228563,
      },
      spells: [
        {
          name: 'Tiger Palm',
          id: 100780,
        },
      ],
      title: 'Blackout Combo spent on Tiger Palm',
      target: 0.95,
      section: 'Rotation & Cooldowns',
      talent: [124996],
    },
    {
      id: 'n-121253',
      kind: 'count',
      what: 'casts',
      spells: [
        {
          name: 'Keg Smash',
          id: 121253,
        },
        {
          name: 'Breath of Fire',
          id: 115181,
        },
      ],
      title: 'Keg Smash + Breath of Fire casts',
      section: 'Rotation & Cooldowns',
    },
    {
      id: 'n-132578',
      kind: 'count',
      what: 'casts',
      spells: [
        {
          name: 'Invoke Niuzao, the Black Ox',
          id: 132578,
        },
      ],
      title: 'Invoke Niuzao casts',
      section: 'Rotation & Cooldowns',
      talent: [124849],
    },
    {
      id: 'ce-325153',
      kind: 'castEfficiency',
      spell: {
        name: 'Exploding Keg',
        id: 325153,
      },
      cooldown: 60,
      title: 'Exploding Keg',
      section: 'Rotation & Cooldowns',
      talent: [125001],
    },
    {
      id: 'ce-123986',
      kind: 'castEfficiency',
      spell: {
        name: 'Chi Burst',
        id: 123986,
      },
      cooldown: 30,
      title: 'Chi Burst',
      section: 'Rotation & Cooldowns',
      talent: [126501],
    },
    {
      id: 'ce-115203',
      kind: 'castEfficiency',
      spell: {
        name: 'Fortifying Brew',
        id: 115203,
      },
      cooldown: 120,
      title: 'Fortifying Brew',
      section: 'Major Defensives',
      optional: true,
    },
    {
      id: 'breakdown',
      kind: 'breakdown',
      metric: 'damage',
      section: 'Breakdown',
    },
  ],
  '270': [
    {
      id: 'active',
      kind: 'activeTime',
      section: 'Core Spells and Buffs',
    },
    {
      id: 'ce-115151',
      kind: 'castEfficiency',
      spell: {
        name: 'Renewing Mist',
        id: 115151,
      },
      cooldown: 9,
      charges: 2,
      title: 'Renewing Mist',
      section: 'Core Spells and Buffs',
    },
    {
      id: 'up-119611',
      kind: 'buffUptime',
      on: 'allies',
      spell: {
        name: 'Renewing Mist',
        id: 119611,
      },
      title: 'Renewing Mist on average',
      section: 'Core Spells and Buffs',
      measure: 'average',
    },
    {
      id: 'n-116680',
      kind: 'count',
      what: 'casts',
      spells: [
        {
          name: 'Thunder Focus Tea',
          id: 116680,
        },
      ],
      title: 'Thunder Focus Tea casts',
      section: 'Core Spells and Buffs',
    },
    {
      id: 'n-467307',
      kind: 'count',
      what: 'casts',
      spells: [
        {
          name: 'Rushing Wind Kick',
          id: 467307,
        },
      ],
      title: 'Rushing Wind Kick casts',
      section: 'Core Spells and Buffs',
    },
    {
      id: 'proc-392883',
      kind: 'procConsumption',
      spell: {
        name: 'Vivacious Vivification',
        id: 392883,
      },
      spells: [
        {
          name: 'Vivify',
          id: 116670,
        },
      ],
      title: 'Vivacious Vivification used on Vivify',
      section: 'Core Spells and Buffs',
      talent: [124935, 136515, 136519],
    },
    {
      id: 'proc-1260565',
      kind: 'procConsumption',
      spell: {
        name: 'Spiritfont',
        id: 1260565,
      },
      spells: [
        {
          name: 'Enveloping Mist',
          id: 124682,
        },
        {
          name: 'Rushing Wind Kick',
          id: 467307,
        },
      ],
      title: 'Spiritfont spent',
      section: 'Core Spells and Buffs',
      exact: true,
      talent: [135749],
    },
    {
      id: 'n-115294',
      kind: 'count',
      what: 'casts',
      spells: [
        {
          name: 'Mana Tea',
          id: 115294,
        },
      ],
      title: 'Mana Tea casts',
      section: 'Mana',
      talent: [124920],
    },
    {
      id: 'ce-322118',
      kind: 'castEfficiency',
      spell: {
        name: "Invoke Yu'lon, the Jade Serpent",
        id: 322118,
      },
      talent: [124915],
      section: 'Healing Cooldowns',
      cooldown: 120,
      talentCooldowns: [
        {
          cooldown: 60,
          talent: [124894],
        },
      ],
    },
    {
      id: 'ce-325197',
      kind: 'castEfficiency',
      spell: {
        name: 'Invoke Chi-Ji, the Red Crane',
        id: 325197,
      },
      talent: [124914],
      optional: true,
      section: 'Healing Cooldowns',
      cooldown: 120,
      talentCooldowns: [
        {
          cooldown: 60,
          talent: [124894],
        },
      ],
    },
    {
      id: 'ce-443028',
      kind: 'castEfficiency',
      spell: {
        name: 'Celestial Conduit',
        id: 443028,
      },
      cooldown: 90,
      title: 'Celestial Conduit',
      section: 'Healing Cooldowns',
      talent: [136562],
    },
    {
      id: 'ce-115310',
      kind: 'castEfficiency',
      spell: {
        name: 'Revival',
        id: 115310,
      },
      cooldown: 180,
      title: 'Revival',
      section: 'Healing Cooldowns',
      optional: true,
    },
    {
      id: 'ce-116849',
      kind: 'castEfficiency',
      spell: {
        name: 'Life Cocoon',
        id: 116849,
      },
      talent: [124875],
      cooldown: 45,
      section: 'Healing Cooldowns',
    },
    {
      id: 'breakdown',
      kind: 'breakdown',
      metric: 'healing',
      section: 'Breakdown',
    },
  ],
  '269': [
    {
      id: 'active',
      kind: 'activeTime',
      section: 'Core Spells and Buffs',
    },
    {
      id: 'waste',
      kind: 'resourceWaste',
      title: 'Energy wasted',
      section: 'Core Spells and Buffs',
    },
    {
      id: 'n-113656',
      kind: 'count',
      what: 'casts',
      spells: [
        {
          name: 'Fists of Fury',
          id: 113656,
        },
        {
          name: 'Rising Sun Kick',
          id: 107428,
        },
      ],
      title: 'Fists of Fury + Rising Sun Kick casts',
      section: 'Core Spells and Buffs',
    },
    {
      id: 'ce-152175',
      kind: 'castEfficiency',
      spell: {
        name: 'Whirling Dragon Punch',
        id: 152175,
      },
      target: 0.85,
      talent: [134452],
      section: 'Core Spells and Buffs',
    },
    {
      id: 'ce-392983',
      kind: 'castEfficiency',
      spell: {
        name: 'Strike of the Windlord',
        id: 392983,
      },
      target: 0.95,
      talent: [125014],
      section: 'Core Spells and Buffs',
    },
    {
      id: 'ce-1217413',
      kind: 'castEfficiency',
      spell: {
        name: 'Slicing Winds',
        id: 1217413,
      },
      cooldown: 30.0,
      target: 0.95,
      talent: [126307],
      section: 'Core Spells and Buffs',
    },
    {
      id: 'up-196741',
      kind: 'buffUptime',
      spell: {
        name: 'Hit Combo',
        id: 196741,
      },
      title: 'Hit Combo up',
      section: 'Core Spells and Buffs',
      talent: [125023],
    },
    {
      id: 'proc-116768',
      kind: 'procConsumption',
      spell: {
        name: 'Blackout Kick!',
        id: 116768,
      },
      spells: [
        {
          name: 'Blackout Kick',
          id: 100784,
        },
      ],
      title: 'Blackout Kick! used',
      section: 'Other cooldowns, buffs and procs',
      talent: [125022],
    },
    {
      id: 'proc-325202',
      kind: 'procConsumption',
      spell: {
        name: 'Dance of Chi-Ji',
        id: 325202,
      },
      spells: [
        {
          name: 'Spinning Crane Kick',
          id: 101546,
        },
      ],
      title: 'Dance of Chi-Ji used',
      section: 'Other cooldowns, buffs and procs',
      talent: [124834],
    },
    {
      id: 'up-202090',
      kind: 'buffUptime',
      spell: {
        name: 'Teachings of the Monastery',
        id: 202090,
      },
      title: 'Teachings of the Monastery up',
      section: 'Other cooldowns, buffs and procs',
    },
    {
      id: 'ce-122470',
      kind: 'castEfficiency',
      spell: {
        name: 'Touch of Karma',
        id: 122470,
      },
      cooldown: 90.0,
      target: 0.6,
      section: 'Other cooldowns, buffs and procs',
    },
    {
      id: 'ce-1249625',
      kind: 'castEfficiency',
      spell: {
        name: 'Zenith',
        id: 1249625,
      },
      charges: 2,
      target: 0.95,
      talent: [124826],
      cooldown: 60,
      section: 'Major cooldowns',
    },
    {
      id: 'ce-123904',
      kind: 'castEfficiency',
      spell: {
        name: 'Invoke Xuen, the White Tiger',
        id: 123904,
      },
      target: 0.95,
      talent: [125062],
      section: 'Major cooldowns',
      cooldown: 120,
      talentCooldowns: [
        {
          cooldown: 90,
          talent: [136744],
        },
      ],
    },
    {
      id: 'ce-1248989',
      kind: 'castEfficiency',
      spell: {
        name: 'Celestial Conduit',
        id: 1248989,
      },
      cooldown: 90.0,
      target: 0.95,
      talent: [136745],
      section: 'Major cooldowns',
    },
    {
      id: 'breakdown',
      kind: 'breakdown',
      metric: 'damage',
      section: 'Breakdown',
    },
  ],
  '65': [
    {
      id: 'active',
      kind: 'activeTime',
      section: 'Always Be Casting',
    },
    {
      id: 'ce-20473',
      kind: 'castEfficiency',
      spell: {
        name: 'Holy Shock',
        id: 20473,
      },
      target: 0.8,
      talent: [102534],
      section: 'Core',
      title: 'Holy Shock',
    },
    {
      id: 'ce-375576',
      kind: 'castEfficiency',
      spell: {
        name: 'Divine Toll',
        id: 375576,
      },
      talent: [102465, 136496, 135564],
      section: 'Core',
      title: 'Divine Toll',
      target: 0.8,
      cooldown: 60,
      talentCooldowns: [
        {
          cooldown: 30,
          talent: [115465, 115168, 115467],
        },
      ],
    },
    {
      id: 'ce-114165',
      kind: 'castEfficiency',
      spell: {
        name: 'Holy Prism',
        id: 114165,
      },
      cooldown: 30.0,
      talent: [133480],
      section: 'Core',
      title: 'Holy Prism',
      optional: true,
    },
    {
      id: 'proc-223819',
      kind: 'procConsumption',
      title: 'Divine Purpose used',
      section: 'Core',
      spell: {
        name: 'Divine Purpose',
        id: 223819,
      },
      spells: [
        {
          name: 'Light of Dawn',
          id: 85222,
        },
        {
          name: 'Eternal Flame',
          id: 156322,
        },
        {
          name: 'Word of Glory',
          id: 85673,
        },
      ],
      target: 0.9,
      talent: [128246, 128244],
    },
    {
      id: 'proc-54149',
      kind: 'procConsumption',
      title: 'Infusion of Light used',
      section: 'Infusion of Light',
      spell: {
        name: 'Infusion of Light',
        id: 54149,
      },
      spells: [
        {
          name: 'Flash of Light',
          id: 19750,
        },
        {
          name: 'Judgment',
          id: 275773,
        },
      ],
      target: 0.9,
    },
    {
      id: 'up-1244893',
      kind: 'buffUptime',
      on: 'allies',
      title: 'Beacon of the Savior uptime',
      section: 'Beacons',
      spell: {
        name: 'Beacon of the Savior',
        id: 1244893,
      },
      target: 0.9,
      talent: [137019],
    },
    {
      id: 'up-156910',
      kind: 'buffUptime',
      on: 'allies',
      title: 'Beacon of Faith uptime',
      section: 'Beacons',
      spell: {
        name: 'Beacon of Faith',
        id: 156910,
      },
      target: 0.9,
      talent: [102533],
    },
    {
      id: 'up-200025',
      kind: 'buffUptime',
      on: 'allies',
      title: 'Beacon of Virtue targets (average)',
      section: 'Beacons',
      spell: {
        name: 'Beacon of Virtue',
        id: 200025,
      },
      measure: 'average',
      talent: [102532],
    },
    {
      id: 'ce-200025',
      kind: 'castEfficiency',
      title: 'Beacon of Virtue',
      section: 'Beacons',
      spell: {
        name: 'Beacon of Virtue',
        id: 200025,
      },
      cooldown: 15,
      talent: [102532],
    },
    {
      id: 'cw-200025',
      kind: 'cooldownWindow',
      title: 'Beacon of Virtue window',
      section: 'Beacons',
      spell: {
        name: 'Beacon of Virtue',
        id: 200025,
      },
      ends: 'buff',
      min: 4,
      show: 'table',
      spells: [
        {
          name: 'Holy Shock',
          id: 20473,
        },
        {
          name: 'Flash of Light',
          id: 19750,
        },
        {
          name: 'Judgment',
          id: 275773,
        },
        {
          name: 'Light of Dawn',
          id: 85222,
        },
        {
          name: 'Eternal Flame',
          id: 156322,
        },
        {
          name: 'Holy Prism',
          id: 114165,
        },
        {
          name: 'Divine Toll',
          id: 375576,
        },
      ],
      talent: [102532],
    },
    {
      id: 'ce-31884',
      kind: 'castEfficiency',
      spell: {
        name: 'Avenging Wrath',
        id: 31884,
      },
      cooldown: 120.0,
      talent: [102569, 102448, 102519],
      section: 'Healing cooldowns',
      title: 'Avenging Wrath',
    },
    {
      id: 'cw-31884',
      kind: 'cooldownWindow',
      title: 'Avenging Wrath window',
      section: 'Healing cooldowns',
      spell: {
        name: 'Avenging Wrath',
        id: 31884,
      },
      ends: 'buff',
      min: 3,
      show: 'table',
      spells: [
        {
          name: 'Holy Shock',
          id: 20473,
        },
        {
          name: 'Judgment',
          id: 275773,
        },
        {
          name: 'Holy Prism',
          id: 114165,
        },
        {
          name: 'Divine Toll',
          id: 375576,
        },
        {
          name: 'Light of Dawn',
          id: 85222,
        },
      ],
      talent: [102569, 102448, 102519],
    },
    {
      id: 'ce-216331',
      kind: 'castEfficiency',
      spell: {
        name: 'Avenging Crusader',
        id: 216331,
      },
      cooldown: 60.0,
      talent: [102568],
      section: 'Healing cooldowns',
      title: 'Avenging Crusader',
      optional: true,
    },
    {
      id: 'ce-1241275',
      kind: 'castEfficiency',
      spell: {
        name: "Tyr's Deliverance",
        id: 1241275,
      },
      cooldown: 90.0,
      talent: [102573],
      section: 'Healing cooldowns',
      title: "Tyr's Deliverance",
      optional: true,
    },
    {
      id: 'ce-31821',
      kind: 'castEfficiency',
      spell: {
        name: 'Aura Mastery',
        id: 31821,
      },
      target: 0.6,
      talent: [102548],
      section: 'Healing cooldowns',
      title: 'Aura Mastery',
      cooldown: 180,
      talentCooldowns: [
        {
          cooldown: 150,
          talent: [102547],
        },
      ],
    },
    {
      id: 'ce-498',
      kind: 'castEfficiency',
      title: 'Divine Protection',
      section: 'Defensives',
      spell: {
        name: 'Divine Protection',
        id: 498,
      },
      cooldown: 60,
      target: 0.6,
      talentCooldowns: [
        {
          cooldown: 42,
          talent: [102603],
        },
      ],
    },
    {
      id: 'breakdown',
      kind: 'breakdown',
      metric: 'healing',
      section: 'Breakdown',
    },
  ],
  '66': [
    {
      id: 'active',
      kind: 'activeTime',
      section: 'Core Skills',
    },
    {
      id: 'waste',
      kind: 'resourceWaste',
      section: 'Core Skills',
      title: 'Holy Power wasted',
    },
    {
      id: 'ce-275779',
      kind: 'castEfficiency',
      spell: {
        name: 'Judgment',
        id: 275779,
      },
      optional: true,
      section: 'Rotation',
      title: 'Judgment',
    },
    {
      id: 'proc-85416',
      kind: 'procConsumption',
      section: 'Rotation',
      title: 'Grand Crusader used',
      spell: {
        name: 'Grand Crusader',
        id: 85416,
      },
      spells: [
        {
          name: "Avenger's Shield",
          id: 31935,
        },
      ],
      target: 0.9,
    },
    {
      id: 'proc-327510',
      kind: 'procConsumption',
      section: 'Resource Use',
      title: 'Shining Light used (free Word of Glory)',
      spell: {
        name: 'Shining Light',
        id: 327510,
      },
      spells: [
        {
          name: 'Word of Glory',
          id: 85673,
        },
      ],
      exact: true,
    },
    {
      id: 'proc-223819',
      kind: 'procConsumption',
      section: 'Resource Use',
      title: 'Divine Purpose used',
      spell: {
        name: 'Divine Purpose',
        id: 223819,
      },
      spells: [
        {
          name: 'Shield of the Righteous',
          id: 53600,
        },
        {
          name: 'Word of Glory',
          id: 85673,
        },
      ],
      target: 0.9,
      talent: [128246, 128244],
    },
    {
      id: 'up-132403',
      kind: 'buffUptime',
      section: 'Active Mitigation',
      title: 'Shield of the Righteous uptime',
      spell: {
        name: 'Shield of the Righteous',
        id: 132403,
      },
      target: 0.5,
    },
    {
      id: 'up-188370',
      kind: 'buffUptime',
      section: 'Active Mitigation',
      title: 'Consecration uptime (standing in it)',
      spell: {
        name: 'Consecration',
        id: 188370,
      },
      target: 0.95,
    },
    {
      id: 'ce-389539',
      kind: 'castEfficiency',
      spell: {
        name: 'Sentinel',
        id: 389539,
      },
      cooldown: 60,
      target: 0.9,
      talent: [102466],
      section: 'Cooldowns',
      title: 'Sentinel',
    },
    {
      id: 'cw-389539',
      kind: 'cooldownWindow',
      section: 'Cooldowns',
      title: 'Sentinel window',
      spell: {
        name: 'Sentinel',
        id: 389539,
      },
      ends: 'buff',
      min: 4,
      show: 'table',
      spells: [
        {
          name: "Avenger's Shield",
          id: 31935,
        },
        {
          name: 'Judgment',
          id: 275779,
        },
        {
          name: 'Hammer of Wrath',
          id: 1241413,
        },
        {
          name: 'Blessed Hammer',
          id: 204019,
        },
        {
          name: 'Divine Toll',
          id: 375576,
        },
      ],
    },
    {
      id: 'ce-375576',
      kind: 'castEfficiency',
      spell: {
        name: 'Divine Toll',
        id: 375576,
      },
      cooldown: 60,
      target: 0.9,
      talent: [102465, 136496, 135564],
      section: 'Cooldowns',
      title: 'Divine Toll',
      optional: true,
    },
    {
      id: 'ce-31850',
      kind: 'castEfficiency',
      section: 'Defensives',
      title: 'Ardent Defender',
      spell: {
        name: 'Ardent Defender',
        id: 31850,
      },
      cooldown: 120,
      optional: true,
      talentCooldowns: [
        {
          cooldown: 84,
          talent: [102603],
        },
      ],
      talent: [102445],
    },
    {
      id: 'breakdown',
      kind: 'breakdown',
      metric: 'damage',
      section: 'Breakdown',
    },
  ],
  '70': [
    {
      id: 'active',
      kind: 'activeTime',
      section: 'Core',
    },
    {
      id: 'waste',
      kind: 'resourceWaste',
      section: 'Core',
      title: 'Holy Power wasted',
    },
    {
      id: 'up-383346',
      kind: 'buffUptime',
      on: 'enemies',
      section: 'Core',
      title: 'Expurgation uptime',
      spell: {
        name: 'Expurgation',
        id: 383346,
      },
      target: 0.95,
      talent: [114830],
    },
    {
      id: 'ce-184575',
      kind: 'castEfficiency',
      spell: {
        name: 'Blade of Justice',
        id: 184575,
      },
      target: 0.75,
      talent: [102498],
      section: 'Core',
      title: 'Blade of Justice',
      cooldown: 10,
      charges: 2,
    },
    {
      id: 'ce-20271',
      kind: 'castEfficiency',
      spell: {
        name: 'Judgment',
        id: 20271,
      },
      optional: true,
      section: 'Core',
      title: 'Judgment',
      cooldown: 10,
      charges: 2,
    },
    {
      id: 'proc-406086',
      kind: 'procConsumption',
      section: 'Core',
      title: 'Art of War used',
      spell: {
        name: 'Art of War',
        id: 406086,
      },
      spells: [
        {
          name: 'Blade of Justice',
          id: 184575,
        },
      ],
      goodSpells: [
        {
          name: 'Hammer of Wrath',
          id: 1241413,
        },
      ],
      target: 0.9,
      talent: [102493],
    },
    {
      id: 'proc-408458',
      kind: 'procConsumption',
      section: 'Core',
      title: 'Divine Purpose used',
      spell: {
        name: 'Divine Purpose',
        id: 408458,
      },
      spells: [
        {
          name: 'Final Verdict',
          id: 383328,
        },
        {
          name: 'Divine Storm',
          id: 53385,
        },
        {
          name: "Templar's Verdict",
          id: 85256,
        },
      ],
      target: 0.9,
    },
    {
      id: 'ce-255937',
      kind: 'castEfficiency',
      spell: {
        name: 'Wake of Ashes',
        id: 255937,
      },
      cooldown: 30.0,
      target: 0.85,
      talent: [102497],
      section: 'Cooldowns',
      title: 'Wake of Ashes',
    },
    {
      id: 'ce-31884',
      kind: 'castEfficiency',
      spell: {
        name: 'Avenging Wrath',
        id: 31884,
      },
      cooldown: 60.0,
      target: 0.9,
      talent: [102569, 102448, 102519],
      section: 'Cooldowns',
      title: 'Avenging Wrath',
    },
    {
      id: 'cw-31884',
      kind: 'cooldownWindow',
      section: 'Cooldowns',
      title: 'Avenging Wrath window',
      spell: {
        name: 'Avenging Wrath',
        id: 31884,
      },
      ends: 'buff',
      min: 6,
      show: 'table',
      spells: [
        {
          name: 'Wake of Ashes',
          id: 255937,
        },
        {
          name: 'Execution Sentence',
          id: 343527,
        },
        {
          name: 'Blade of Justice',
          id: 184575,
        },
        {
          name: 'Final Verdict',
          id: 383328,
        },
        {
          name: 'Divine Storm',
          id: 53385,
        },
        {
          name: 'Hammer of Wrath',
          id: 1241413,
        },
      ],
      talent: [102569, 102448, 102519],
    },
    {
      id: 'ce-343527',
      kind: 'castEfficiency',
      section: 'Cooldowns',
      title: 'Execution Sentence',
      spell: {
        name: 'Execution Sentence',
        id: 343527,
      },
      cooldown: 60,
      target: 0.9,
      talent: [115435],
    },
    {
      id: 'ce-375576',
      kind: 'castEfficiency',
      section: 'Cooldowns',
      title: 'Divine Toll',
      spell: {
        name: 'Divine Toll',
        id: 375576,
      },
      cooldown: 60,
      target: 0.9,
      talentCooldowns: [
        {
          cooldown: 30,
          talent: [115465, 115168, 115467],
        },
      ],
      talent: [102465, 136496, 135564],
    },
    {
      id: 'breakdown',
      kind: 'breakdown',
      metric: 'damage',
      section: 'Breakdown',
    },
  ],
  '256': [
    {
      id: 'active',
      kind: 'activeTime',
      section: 'Short cooldowns',
    },
    {
      id: 'up-194384',
      kind: 'buffUptime',
      on: 'allies',
      measure: 'average',
      section: 'Short cooldowns',
      title: 'Atonements up (average)',
      spell: {
        name: 'Atonement',
        id: 194384,
      },
    },
    {
      id: 'ce-47540',
      kind: 'castEfficiency',
      section: 'Short cooldowns',
      title: 'Penance',
      spell: {
        name: 'Penance',
        id: 47540,
      },
      cooldown: 9,
      charges: 2,
      target: 0.9,
    },
    {
      id: 'proc-198069',
      kind: 'procConsumption',
      spell: {
        name: 'Power of the Dark Side',
        id: 198069,
      },
      spells: [
        {
          name: 'Penance',
          id: 47540,
        },
      ],
      goodSpells: [
        {
          name: 'Dark Reprimand',
        },
      ],
      title: 'Power of the Dark Side used',
      section: 'Short cooldowns',
    },
    {
      id: 'ce-194509',
      kind: 'castEfficiency',
      spell: {
        name: 'Power Word: Radiance',
        id: 194509,
      },
      talent: [103722],
      section: 'Short cooldowns',
      title: 'Power Word: Radiance',
      cooldown: 18,
      charges: 2,
    },
    {
      id: 'up-589',
      kind: 'buffUptime',
      on: 'enemies',
      section: 'DoTs',
      title: 'Shadow Word: Pain uptime',
      spell: {
        name: 'Shadow Word: Pain',
        id: 589,
      },
      target: 0.9,
    },
    {
      id: 'ce-472433',
      kind: 'castEfficiency',
      spell: {
        name: 'Evangelism',
        id: 472433,
      },
      cooldown: 90.0,
      talent: [103702],
      section: 'Cooldowns',
      title: 'Evangelism',
    },
    {
      id: 'ce-421453',
      kind: 'castEfficiency',
      spell: {
        name: 'Ultimate Penitence',
        id: 421453,
      },
      cooldown: 240.0,
      talent: [116182],
      section: 'Cooldowns',
      title: 'Ultimate Penitence',
    },
    {
      id: 'ce-33206',
      kind: 'castEfficiency',
      section: 'Defensives',
      title: 'Pain Suppression',
      spell: {
        name: 'Pain Suppression',
        id: 33206,
      },
      cooldown: 180,
      optional: true,
    },
    {
      id: 'ce-19236',
      kind: 'castEfficiency',
      section: 'Defensives',
      title: 'Desperate Prayer',
      spell: {
        name: 'Desperate Prayer',
        id: 19236,
      },
      cooldown: 90,
      optional: true,
    },
    {
      id: 'breakdown',
      kind: 'breakdown',
      metric: 'healing',
      section: 'Breakdown',
    },
  ],
  '257': [
    {
      id: 'active',
      kind: 'activeTime',
      section: 'Core',
    },
    {
      id: 'n-2050',
      kind: 'count',
      what: 'casts',
      section: 'Holy Words',
      title: 'Holy Word: Serenity casts',
      spells: [
        {
          name: 'Holy Word: Serenity',
          id: 2050,
        },
      ],
    },
    {
      id: 'n-88625',
      kind: 'count',
      what: 'casts',
      section: 'Holy Words',
      title: 'Holy Word: Chastise casts',
      spells: [
        {
          name: 'Holy Word: Chastise',
          id: 88625,
        },
      ],
    },
    {
      id: 'proc-114255',
      kind: 'procConsumption',
      section: 'Core Spells',
      title: 'Surge of Light used',
      spell: {
        name: 'Surge of Light',
        id: 114255,
      },
      spells: [
        {
          name: 'Flash Heal',
          id: 2061,
        },
      ],
      goodSpells: [
        {
          name: 'Prayer of Healing',
          id: 596,
        },
        {
          name: 'Benediction',
          id: 1262763,
        },
      ],
      target: 0.9,
      talent: [103868],
    },
    {
      id: 'n-33076',
      kind: 'count',
      what: 'casts',
      section: 'Core Spells',
      title: 'Prayer of Mending casts',
      spells: [
        {
          name: 'Prayer of Mending',
          id: 33076,
        },
      ],
    },
    {
      id: 'ce-200183',
      kind: 'castEfficiency',
      spell: {
        name: 'Apotheosis',
        id: 200183,
      },
      cooldown: 120.0,
      target: 0.3,
      talent: [103748],
      section: 'Healing Cooldowns',
      title: 'Apotheosis',
    },
    {
      id: 'cw-200183',
      kind: 'cooldownWindow',
      section: 'Healing Cooldowns',
      title: 'Holy Words in Apotheosis',
      spell: {
        name: 'Apotheosis',
        id: 200183,
      },
      ends: 'buff',
      min: 3,
      show: 'table',
      spells: [
        {
          name: 'Holy Word: Serenity',
          id: 2050,
        },
        {
          name: 'Holy Word: Sanctify',
          id: 34861,
        },
      ],
      talent: [103748],
    },
    {
      id: 'ce-64843',
      kind: 'castEfficiency',
      spell: {
        name: 'Divine Hymn',
        id: 64843,
      },
      target: 0.3,
      talent: [103755],
      section: 'Healing Cooldowns',
      title: 'Divine Hymn',
      cooldown: 180,
      talentCooldowns: [
        {
          cooldown: 120,
          talent: [103747],
        },
      ],
    },
    {
      id: 'ce-47788',
      kind: 'castEfficiency',
      section: 'Defensives',
      title: 'Guardian Spirit',
      spell: {
        name: 'Guardian Spirit',
        id: 47788,
      },
      cooldown: 180,
      optional: true,
    },
    {
      id: 'ce-19236',
      kind: 'castEfficiency',
      section: 'Defensives',
      title: 'Desperate Prayer',
      spell: {
        name: 'Desperate Prayer',
        id: 19236,
      },
      cooldown: 90,
      target: 0.35,
      optional: true,
    },
    {
      id: 'breakdown',
      kind: 'breakdown',
      metric: 'healing',
      section: 'Breakdown',
    },
  ],
  '258': [
    {
      id: 'active',
      kind: 'activeTime',
      section: 'Core',
    },
    {
      id: 'waste',
      kind: 'resourceWaste',
      section: 'Core',
      title: 'Insanity wasted',
    },
    {
      id: 'up-34914',
      kind: 'buffUptime',
      on: 'enemies',
      section: 'DoTs',
      title: 'Vampiric Touch uptime',
      spell: {
        name: 'Vampiric Touch',
        id: 34914,
      },
      target: 0.95,
    },
    {
      id: 'up-589',
      kind: 'buffUptime',
      on: 'enemies',
      section: 'DoTs',
      title: 'Shadow Word: Pain uptime',
      spell: {
        name: 'Shadow Word: Pain',
        id: 589,
      },
      target: 0.95,
    },
    {
      id: 'up-335467',
      kind: 'buffUptime',
      on: 'enemies',
      section: 'DoTs',
      title: 'Shadow Word: Madness uptime',
      spell: {
        name: 'Shadow Word: Madness',
        id: 335467,
      },
      target: 0.8,
    },
    {
      id: 'proc-1242171',
      kind: 'procConsumption',
      section: 'Proc Usage',
      title: 'Void Volley used',
      target: 0.9,
      spell: {
        name: 'Void Volley',
        id: 1242171,
      },
      spells: [
        {
          name: 'Void Volley',
          id: 1242173,
        },
      ],
    },
    {
      id: 'proc-391401',
      kind: 'procConsumption',
      spell: {
        name: 'Mind Flay: Insanity',
        id: 391401,
      },
      spells: [
        {
          name: 'Mind Flay: Insanity',
          id: 391403,
        },
      ],
      title: 'Mind Flay: Insanity used',
      section: 'Proc Usage',
      exact: true,
    },
    {
      id: 'ce-228260',
      kind: 'castEfficiency',
      spell: {
        name: 'Voidform',
        id: 228260,
      },
      cooldown: 120.0,
      target: 0.95,
      talent: [103674],
      section: 'Cooldowns',
      title: 'Voidform',
    },
    {
      id: 'cw-228260',
      kind: 'cooldownWindow',
      section: 'Cooldowns',
      title: 'Inside Voidform',
      spell: {
        name: 'Voidform',
        id: 228260,
      },
      ends: 'buff',
      min: 5,
      show: 'table',
      spells: [
        {
          name: 'Shadow Word: Madness',
          id: 335467,
        },
        {
          name: 'Void Volley',
          id: 1242173,
        },
        {
          name: 'Mind Blast',
          id: 8092,
        },
        {
          name: 'Tentacle Slam',
          id: 1227280,
        },
        {
          name: 'Mind Flay: Insanity',
          id: 391403,
        },
      ],
    },
    {
      id: 'ce-120644',
      kind: 'castEfficiency',
      section: 'Cooldowns',
      title: 'Halo',
      spell: {
        name: 'Halo',
        id: 120644,
      },
      cooldown: 60,
      optional: true,
    },
    {
      id: 'ce-8092',
      kind: 'castEfficiency',
      spell: {
        name: 'Mind Blast',
        id: 8092,
      },
      talent: [103865],
      section: 'Cooldowns',
      title: 'Mind Blast',
      cooldown: 8,
      target: 0.5,
      charges: 2,
    },
    {
      id: 'ce-47585',
      kind: 'castEfficiency',
      section: 'Defensives',
      title: 'Dispersion',
      spell: {
        name: 'Dispersion',
        id: 47585,
      },
      cooldown: 120,
      optional: true,
    },
    {
      id: 'ce-19236',
      kind: 'castEfficiency',
      section: 'Defensives',
      title: 'Desperate Prayer',
      spell: {
        name: 'Desperate Prayer',
        id: 19236,
      },
      cooldown: 90,
      optional: true,
    },
    {
      id: 'breakdown',
      kind: 'breakdown',
      metric: 'damage',
      section: 'Breakdown',
    },
  ],
  '259': [
    {
      id: 'active',
      kind: 'activeTime',
      section: 'Core',
    },
    {
      id: 'waste',
      kind: 'resourceWaste',
      title: 'Energy wasted',
      section: 'Core',
    },
    {
      id: 'up-1943',
      kind: 'buffUptime',
      on: 'enemies',
      spell: {
        name: 'Rupture',
        id: 1943,
      },
      title: 'Rupture uptime',
      target: 0.95,
      section: 'Core Rotation',
    },
    {
      id: 'up-703',
      kind: 'buffUptime',
      on: 'enemies',
      spell: {
        name: 'Garrote',
        id: 703,
      },
      title: 'Garrote uptime',
      target: 0.9,
      section: 'Core Rotation',
    },
    {
      id: 'up-315496',
      kind: 'buffUptime',
      spell: {
        name: 'Slice and Dice',
        id: 315496,
      },
      title: 'Slice and Dice up',
      target: 0.95,
      section: 'Core Rotation',
    },
    {
      id: 'up-32645',
      kind: 'buffUptime',
      spell: {
        name: 'Envenom',
        id: 32645,
      },
      title: 'Envenom up',
      section: 'Core Rotation',
    },
    {
      id: 'n-1247227',
      kind: 'count',
      what: 'casts',
      spells: [
        {
          name: 'Crimson Tempest',
          id: 1247227,
        },
      ],
      title: 'Crimson Tempest casts',
      section: 'Core Rotation',
      talent: [117139],
    },
    {
      id: 'ce-360194',
      kind: 'castEfficiency',
      spell: {
        name: 'Deathmark',
        id: 360194,
      },
      cooldown: 120,
      target: 0.9,
      title: 'Deathmark',
      section: 'Cooldowns',
      talent: [112662],
    },
    {
      id: 'cw-360194',
      kind: 'cooldownWindow',
      spell: {
        name: 'Deathmark',
        id: 360194,
      },
      ends: 16,
      spells: [
        {
          name: 'Kingsbane',
          id: 385627,
        },
      ],
      min: 1,
      show: 'table',
      title: 'Deathmark with Kingsbane',
      section: 'Cooldowns',
      talent: [112662],
    },
    {
      id: 'ce-385627',
      kind: 'castEfficiency',
      spell: {
        name: 'Kingsbane',
        id: 385627,
      },
      cooldown: 60.0,
      target: 0.9,
      talent: [112663],
      section: 'Cooldowns',
    },
    {
      id: 'cw-385627',
      kind: 'cooldownWindow',
      spell: {
        name: 'Kingsbane',
        id: 385627,
      },
      ends: 14,
      spells: [
        {
          name: 'Envenom',
          id: 32645,
        },
        {
          name: 'Shiv',
          id: 5938,
        },
      ],
      min: 2,
      show: 'table',
      title: 'Kingsbane window: Envenom and Shiv',
      section: 'Cooldowns',
      talent: [112663],
    },
    {
      id: 'ce-1856',
      kind: 'castEfficiency',
      spell: {
        name: 'Vanish',
        id: 1856,
      },
      cooldown: 120,
      target: 0.9,
      title: 'Vanish',
      section: 'Cooldowns',
    },
    {
      id: 'ce-5938',
      kind: 'castEfficiency',
      spell: {
        name: 'Shiv',
        id: 5938,
      },
      cooldown: 15,
      title: 'Shiv',
      section: 'Cooldowns',
      optional: true,
      charges: 1,
    },
    {
      id: 'breakdown',
      kind: 'breakdown',
      metric: 'damage',
      section: 'Breakdown',
    },
  ],
  '260': [
    {
      id: 'active',
      kind: 'activeTime',
      section: 'Core Skills',
    },
    {
      id: 'up-315496',
      kind: 'buffUptime',
      spell: {
        name: 'Slice and Dice',
        id: 315496,
      },
      title: 'Slice and Dice up',
      target: 0.95,
      section: 'Core Skills',
    },
    {
      id: 'up-1214909',
      kind: 'buffUptime',
      spell: {
        name: 'Roll the Bones',
        id: 1214909,
      },
      title: 'Roll the Bones up',
      target: 0.95,
      section: 'Core Skills',
    },
    {
      id: 'waste',
      kind: 'resourceWaste',
      title: 'Energy wasted',
      section: 'Resource Use',
    },
    {
      id: 'proc-195627',
      kind: 'procConsumption',
      spell: {
        name: 'Opportunity',
        id: 195627,
      },
      spells: [
        {
          name: 'Pistol Shot',
          id: 185763,
        },
      ],
      title: 'Opportunity used on Pistol Shot',
      section: 'Core Rotation',
    },
    {
      id: 'proc-386270',
      kind: 'procConsumption',
      spell: {
        name: 'Audacity',
        id: 386270,
      },
      spells: [
        {
          name: 'Ambush',
          id: 8676,
        },
      ],
      title: 'Audacity used on Ambush',
      section: 'Core Rotation',
      talent: [112527],
    },
    {
      id: 'ce-315341',
      kind: 'castEfficiency',
      spell: {
        name: 'Between the Eyes',
        id: 315341,
      },
      cooldown: 45,
      title: 'Between the Eyes',
      section: 'Core Rotation',
    },
    {
      id: 'ce-1214909',
      kind: 'castEfficiency',
      spell: {
        name: 'Roll the Bones',
        id: 1214909,
      },
      cooldown: 45,
      title: 'Roll the Bones',
      section: 'Core Rotation',
    },
    {
      id: 'ce-13750',
      kind: 'castEfficiency',
      spell: {
        name: 'Adrenaline Rush',
        id: 13750,
      },
      cooldown: 180.0,
      target: 0.9,
      talent: [112545],
      section: 'Cooldowns',
    },
    {
      id: 'cw-13750',
      kind: 'cooldownWindow',
      spell: {
        name: 'Adrenaline Rush',
        id: 13750,
      },
      ends: 'buff',
      spells: [
        {
          name: 'Between the Eyes',
          id: 315341,
        },
        {
          name: 'Dispatch',
          id: 2098,
        },
      ],
      min: 3,
      show: 'table',
      title: 'Adrenaline Rush: finishers inside',
      section: 'Cooldowns',
    },
    {
      id: 'ce-271877',
      kind: 'castEfficiency',
      spell: {
        name: 'Blade Rush',
        id: 271877,
      },
      talent: [112535],
      section: 'Cooldowns',
      cooldown: 60,
    },
    {
      id: 'ce-51690',
      kind: 'castEfficiency',
      spell: {
        name: 'Killing Spree',
        id: 51690,
      },
      talent: [117148],
      section: 'Cooldowns',
      cooldown: 180,
      talentCooldowns: [
        {
          cooldown: 162,
          talent: [117715],
        },
      ],
    },
    {
      id: 'ce-381989',
      kind: 'castEfficiency',
      spell: {
        name: 'Keep it Rolling',
        id: 381989,
      },
      cooldown: 360,
      title: 'Keep it Rolling',
      section: 'Cooldowns',
      talent: [112538],
    },
    {
      id: 'ce-1856',
      kind: 'castEfficiency',
      spell: {
        name: 'Vanish',
        id: 1856,
      },
      cooldown: 120,
      title: 'Vanish',
      section: 'Cooldowns',
    },
    {
      id: 'breakdown',
      kind: 'breakdown',
      metric: 'damage',
      section: 'Breakdown',
    },
  ],
  '261': [
    {
      id: 'active',
      kind: 'activeTime',
      section: 'Resource Use',
    },
    {
      id: 'waste',
      kind: 'resourceWaste',
      title: 'Energy wasted',
      section: 'Resource Use',
    },
    {
      id: 'up-315496',
      kind: 'buffUptime',
      spell: {
        name: 'Slice and Dice',
        id: 315496,
      },
      title: 'Slice and Dice up',
      target: 0.95,
      section: 'Core Rotation',
    },
    {
      id: 'up-196911',
      kind: 'buffUptime',
      spell: {
        name: 'Shadow Techniques',
        id: 196911,
      },
      title: 'Shadow Techniques up',
      section: 'Core Rotation',
    },
    {
      id: 'up-441326',
      kind: 'buffUptime',
      spell: {
        name: 'Flawless Form',
        id: 441326,
      },
      title: 'Flawless Form up',
      section: 'Core Rotation',
    },
    {
      id: 'cw-185313',
      kind: 'cooldownWindow',
      spell: {
        name: 'Shadow Dance',
        id: 185313,
      },
      ends: 'buff',
      spells: [
        {
          name: 'Secret Technique',
          id: 280719,
        },
      ],
      min: 1,
      show: 'table',
      title: 'Shadow Dance with Secret Technique',
      section: 'Core Rotation',
    },
    {
      id: 'cw-121471',
      kind: 'cooldownWindow',
      spell: {
        name: 'Shadow Blades',
        id: 121471,
      },
      ends: 'buff',
      spells: [
        {
          name: 'Shadow Dance',
          id: 185313,
        },
        {
          name: 'Secret Technique',
          id: 280719,
        },
      ],
      min: 2,
      show: 'table',
      title: 'Shadow Blades: Dance and Secret Technique',
      section: 'Core Rotation',
    },
    {
      id: 'ce-185313',
      kind: 'castEfficiency',
      spell: {
        name: 'Shadow Dance',
        id: 185313,
      },
      cooldown: 20,
      charges: 2,
      target: 0.95,
      title: 'Shadow Dance',
      section: 'Cooldowns',
    },
    {
      id: 'ce-121471',
      kind: 'castEfficiency',
      spell: {
        name: 'Shadow Blades',
        id: 121471,
      },
      cooldown: 90.0,
      talent: [112614],
      target: 0.9,
      section: 'Cooldowns',
    },
    {
      id: 'ce-426591',
      kind: 'castEfficiency',
      spell: {
        name: "Goremaw's Bite",
        id: 426591,
      },
      cooldown: 45.0,
      target: 0.9,
      talent: [112612],
      section: 'Cooldowns',
    },
    {
      id: 'n-280719',
      kind: 'count',
      what: 'casts',
      spells: [
        {
          name: 'Secret Technique',
          id: 280719,
        },
      ],
      title: 'Secret Technique casts',
      section: 'Cooldowns',
    },
    {
      id: 'ce-1856',
      kind: 'castEfficiency',
      spell: {
        name: 'Vanish',
        id: 1856,
      },
      cooldown: 120,
      target: 0.8,
      title: 'Vanish',
      section: 'Cooldowns',
    },
    {
      id: 'breakdown',
      kind: 'breakdown',
      metric: 'damage',
      section: 'Breakdown',
    },
  ],
  '262': [
    {
      id: 'active',
      kind: 'activeTime',
      section: 'Guide',
    },
    {
      id: 'up-188389',
      kind: 'buffUptime',
      on: 'enemies',
      section: 'Guide',
      title: 'Flame Shock uptime',
      spell: {
        name: 'Flame Shock',
        id: 188389,
      },
      target: 0.95,
    },
    {
      id: 'proc-77762',
      kind: 'procConsumption',
      section: 'Guide',
      title: 'Lava Surge used',
      spell: {
        name: 'Lava Surge',
        id: 77762,
      },
      spells: [
        {
          name: 'Lava Burst',
          id: 51505,
        },
      ],
      target: 0.9,
    },
    {
      id: 'ce-117014',
      kind: 'castEfficiency',
      spell: {
        name: 'Elemental Blast',
        id: 117014,
      },
      target: 0.6,
      talent: [127924],
      section: 'Guide',
      title: 'Elemental Blast',
      cooldown: 12,
      charges: 2,
    },
    {
      id: 'ce-443454',
      kind: 'castEfficiency',
      section: 'Guide',
      title: 'Ancestral Swiftness',
      spell: {
        name: 'Ancestral Swiftness',
        id: 443454,
      },
      cooldown: 30,
      optional: true,
    },
    {
      id: 'waste',
      kind: 'resourceWaste',
      section: 'Resource usage',
      title: 'Maelstrom wasted',
    },
    {
      id: 'ce-191634',
      kind: 'castEfficiency',
      spell: {
        name: 'Stormkeeper',
        id: 191634,
      },
      target: 0.9,
      talent: [101859],
      section: 'Cooldowns',
      title: 'Stormkeeper',
      cooldown: 45,
    },
    {
      id: 'cw-191634',
      kind: 'cooldownWindow',
      section: 'Cooldowns',
      title: 'Stormkeeper used on Lightning',
      spell: {
        name: 'Stormkeeper',
        id: 191634,
      },
      ends: 'buff',
      min: 2,
      show: 'table',
      spells: [
        {
          name: 'Lightning Bolt',
          id: 188196,
        },
        {
          name: 'Chain Lightning',
          id: 188443,
        },
        {
          name: 'Lava Burst',
          id: 51505,
        },
      ],
      talent: [101859],
    },
    {
      id: 'ce-114050',
      kind: 'castEfficiency',
      spell: {
        name: 'Ascendance',
        id: 114050,
      },
      target: 0.9,
      talent: [101860],
      section: 'Cooldowns',
      title: 'Ascendance',
      cooldown: 120,
    },
    {
      id: 'cw-114050',
      kind: 'cooldownWindow',
      section: 'Cooldowns',
      title: 'Ascendance window',
      spell: {
        name: 'Ascendance',
        id: 114050,
      },
      ends: 'buff',
      min: 5,
      show: 'table',
      spells: [
        {
          name: 'Lava Burst',
          id: 51505,
        },
        {
          name: 'Elemental Blast',
          id: 117014,
        },
        {
          name: 'Earthquake',
          id: 61882,
        },
        {
          name: 'Earth Shock',
          id: 8042,
        },
        {
          name: 'Lightning Bolt',
          id: 188196,
        },
      ],
      talent: [101860],
    },
    {
      id: 'breakdown',
      kind: 'breakdown',
      metric: 'damage',
      section: 'Breakdown',
    },
  ],
  '263': [
    {
      id: 'active',
      kind: 'activeTime',
      section: 'Always Be Casting',
    },
    {
      id: 'up-188389',
      kind: 'buffUptime',
      on: 'enemies',
      section: 'Core',
      title: 'Flame Shock uptime',
      spell: {
        name: 'Flame Shock',
        id: 188389,
      },
      target: 0.9,
    },
    {
      id: 'proc-201846',
      kind: 'procConsumption',
      section: 'Core',
      title: 'Stormsurge used',
      spell: {
        name: 'Stormsurge',
        id: 201846,
      },
      spells: [
        {
          name: 'Stormstrike',
          id: 17364,
        },
        {
          name: 'Windstrike',
          id: 115356,
        },
      ],
      target: 0.9,
    },
    {
      id: 'proc-454015',
      kind: 'procConsumption',
      section: 'Core',
      title: 'Tempest proc used',
      spell: {
        name: 'Tempest',
        id: 454015,
      },
      spells: [
        {
          name: 'Tempest',
          id: 452201,
        },
      ],
      target: 0.9,
    },
    {
      id: 'cw-466772',
      kind: 'cooldownWindow',
      section: 'Cooldowns',
      title: 'Doom Winds window',
      spell: {
        name: 'Doom Winds buff',
        id: 466772,
      },
      ends: 'buff',
      min: 5,
      show: 'table',
      spells: [
        {
          name: 'Stormstrike',
          id: 17364,
        },
        {
          name: 'Windstrike',
          id: 115356,
        },
        {
          name: 'Crash Lightning',
          id: 187874,
        },
        {
          name: 'Lava Lash',
          id: 60103,
        },
        {
          name: 'Tempest',
          id: 452201,
        },
      ],
    },
    {
      id: 'ce-114051',
      kind: 'castEfficiency',
      section: 'Cooldowns',
      title: 'Ascendance',
      spell: {
        name: 'Ascendance',
        id: 114051,
      },
      cooldown: 120,
      optional: true,
      talent: [114291],
    },
    {
      id: 'cw-114051',
      kind: 'cooldownWindow',
      section: 'Cooldowns',
      title: 'Ascendance window',
      spell: {
        name: 'Ascendance',
        id: 114051,
      },
      ends: 'buff',
      min: 6,
      show: 'table',
      spells: [
        {
          name: 'Windstrike',
          id: 115356,
        },
        {
          name: 'Stormstrike',
          id: 17364,
        },
        {
          name: 'Lava Lash',
          id: 60103,
        },
        {
          name: 'Crash Lightning',
          id: 187874,
        },
        {
          name: 'Tempest',
          id: 452201,
        },
      ],
      talent: [114291],
    },
    {
      id: 'breakdown',
      kind: 'breakdown',
      metric: 'damage',
      section: 'Breakdown',
    },
  ],
  '264': [
    {
      id: 'active',
      kind: 'activeTime',
      section: 'Always Be Casting',
    },
    {
      id: 'up-383648',
      kind: 'buffUptime',
      on: 'allies',
      section: 'Core Spells and Buffs',
      title: 'Earth Shield uptime',
      spell: {
        name: 'Earth Shield',
        id: 383648,
      },
      target: 0.9,
      talent: [127871],
    },
    {
      id: 'up-61295',
      kind: 'buffUptime',
      on: 'allies',
      measure: 'average',
      section: 'Core Spells and Buffs',
      title: 'Riptides out (average)',
      spell: {
        name: 'Riptide',
        id: 61295,
      },
    },
    {
      id: 'proc-53390',
      kind: 'procConsumption',
      section: 'Core Spells and Buffs',
      title: 'Tidal Waves used',
      spell: {
        name: 'Tidal Waves',
        id: 53390,
      },
      spells: [
        {
          name: 'Healing Wave',
          id: 77472,
        },
        {
          name: 'Chain Heal',
          id: 1064,
        },
      ],
      target: 0.5,
    },
    {
      id: 'ce-61295',
      kind: 'castEfficiency',
      section: 'Core Spells and Buffs',
      title: 'Riptide',
      spell: {
        name: 'Riptide',
        id: 61295,
      },
      cooldown: 5,
      charges: 2,
      optional: true,
    },
    {
      id: 'ce-1221348',
      kind: 'castEfficiency',
      section: 'Core Spells and Buffs',
      title: 'Surging Totem',
      spell: {
        name: 'Surging Totem',
        id: 444995,
      },
      cooldown: 25,
      target: 0.9,
      talent: [117474],
    },
    {
      id: 'ce-73685',
      kind: 'castEfficiency',
      section: 'Core Spells and Buffs',
      title: 'Unleash Life',
      spell: {
        name: 'Unleash Life',
        id: 73685,
      },
      cooldown: 20,
      target: 0.9,
      talent: [114811],
    },
    {
      id: 'ce-114052',
      kind: 'castEfficiency',
      section: 'Healing Cooldowns',
      title: 'Ascendance',
      spell: {
        name: 'Ascendance',
        id: 114052,
      },
      cooldown: 180,
      target: 0.9,
      talent: [101912],
    },
    {
      id: 'cw-114052',
      kind: 'cooldownWindow',
      section: 'Healing Cooldowns',
      title: 'Ascendance window',
      spell: {
        name: 'Ascendance',
        id: 114052,
      },
      ends: 'buff',
      min: 8,
      show: 'table',
      spells: [
        {
          name: 'Riptide',
          id: 61295,
        },
        {
          name: 'Chain Heal',
          id: 1064,
        },
        {
          name: 'Healing Wave',
          id: 77472,
        },
        {
          name: 'Healing Rain',
          id: 73920,
        },
        {
          name: 'Unleash Life',
          id: 73685,
        },
      ],
      talent: [101912],
    },
    {
      id: 'ce-98008',
      kind: 'castEfficiency',
      section: 'Healing Cooldowns',
      title: 'Spirit Link Totem',
      spell: {
        name: 'Spirit Link Totem',
        id: 98008,
      },
      cooldown: 180,
      optional: true,
      talent: [101924],
    },
    {
      id: 'ce-108280',
      kind: 'castEfficiency',
      section: 'Healing Cooldowns',
      title: 'Healing Tide Totem',
      spell: {
        name: 'Healing Tide Totem',
        id: 108280,
      },
      cooldown: 180,
      optional: true,
      talentCooldowns: [
        {
          cooldown: 120,
          talent: [127921, 101913],
        },
      ],
      talent: [135486],
    },
    {
      id: 'ce-378081',
      kind: 'castEfficiency',
      section: 'Healing Cooldowns',
      title: "Nature's Swiftness",
      spell: {
        name: "Nature's Swiftness",
        id: 378081,
      },
      cooldown: 60,
      optional: true,
    },
    {
      id: 'breakdown',
      kind: 'breakdown',
      metric: 'healing',
      section: 'Breakdown',
    },
  ],
  '265': [
    {
      id: 'active',
      kind: 'activeTime',
      section: 'Always Be Casting',
    },
    {
      id: 'up-980',
      kind: 'buffUptime',
      on: 'enemies',
      section: 'Dot Uptimes',
      title: 'Agony uptime',
      spell: {
        name: 'Agony',
        id: 980,
      },
      target: 0.95,
    },
    {
      id: 'up-445474',
      kind: 'buffUptime',
      on: 'enemies',
      section: 'Dot Uptimes',
      title: 'Wither uptime',
      spell: {
        name: 'Wither',
        id: 445474,
      },
      target: 0.95,
      talent: [117437],
    },
    {
      id: 'up-48181',
      kind: 'buffUptime',
      on: 'enemies',
      section: 'Dot Uptimes',
      title: 'Haunt uptime',
      spell: {
        name: 'Haunt',
        id: 48181,
      },
      target: 0.9,
      talent: [91552],
    },
    {
      id: 'up-1259790',
      kind: 'buffUptime',
      on: 'enemies',
      section: 'Unstable Affliction',
      title: 'Unstable Affliction uptime',
      spell: {
        name: 'Unstable Affliction',
        id: 1259790,
      },
      target: 0.9,
    },
    {
      id: 'proc-264571',
      kind: 'procConsumption',
      section: 'Unstable Affliction',
      title: 'Nightfall used',
      spell: {
        name: 'Nightfall',
        id: 264571,
      },
      spells: [
        {
          name: 'Shadow Bolt',
          id: 686,
        },
      ],
      target: 0.9,
      goodSpells: [
        {
          name: 'Malefic Grasp',
          id: 1261153,
        },
        {
          name: 'Unstable Affliction',
          id: 1259790,
        },
      ],
      talent: [91568],
    },
    {
      id: 'ce-48181',
      kind: 'castEfficiency',
      spell: {
        name: 'Haunt',
        id: 48181,
      },
      cooldown: 15.0,
      target: 0.95,
      talent: [91552],
      section: 'Cooldown Usage',
      title: 'Haunt',
    },
    {
      id: 'ce-1257052',
      kind: 'castEfficiency',
      spell: {
        name: 'Dark Harvest',
        id: 1257052,
      },
      cooldown: 60.0,
      talent: [136120],
      section: 'Cooldown Usage',
      title: 'Dark Harvest',
    },
    {
      id: 'ce-205180',
      kind: 'castEfficiency',
      spell: {
        name: 'Summon Darkglare',
        id: 205180,
      },
      cooldown: 120.0,
      target: 0.9,
      talent: [91554],
      section: 'Cooldown Usage',
      title: 'Summon Darkglare',
    },
    {
      id: 'ce-442726',
      kind: 'castEfficiency',
      section: 'Cooldown Usage',
      title: 'Malevolence',
      spell: {
        name: 'Malevolence',
        id: 442726,
      },
      cooldown: 60,
      target: 0.9,
      talent: [117439],
    },
    {
      id: 'waste',
      kind: 'resourceWaste',
      section: 'Resource Usage',
      title: 'Soul shards wasted',
    },
    {
      id: 'breakdown',
      kind: 'breakdown',
      metric: 'damage',
      section: 'Breakdown',
    },
  ],
  '266': [
    {
      id: 'active',
      kind: 'activeTime',
      section: 'Core',
    },
    {
      id: 'waste',
      kind: 'resourceWaste',
      section: 'Core',
      title: 'Soul shards wasted',
    },
    {
      id: 'proc-264173',
      kind: 'procConsumption',
      section: 'Procs',
      title: 'Demonic Core used',
      target: 0.9,
      spell: {
        name: 'Demonic Core',
        id: 264173,
      },
      spells: [
        {
          name: 'Demonbolt',
          id: 264178,
        },
      ],
    },
    {
      id: 'proc-433885',
      kind: 'procConsumption',
      section: 'Procs',
      title: 'Ruination used',
      target: 0.9,
      spell: {
        name: 'Ruination',
        id: 433885,
      },
      spells: [
        {
          name: 'Ruination',
          id: 434635,
        },
      ],
      talent: [117427],
    },
    {
      id: 'proc-433891',
      kind: 'procConsumption',
      section: 'Procs',
      title: 'Infernal Bolt used',
      target: 0.9,
      spell: {
        name: 'Infernal Bolt',
        id: 433891,
      },
      spells: [
        {
          name: 'Infernal Bolt',
          id: 434506,
        },
      ],
      talent: [117427],
    },
    {
      id: 'ce-265187',
      kind: 'castEfficiency',
      spell: {
        name: 'Summon Demonic Tyrant',
        id: 265187,
      },
      cooldown: 60.0,
      target: 0.9,
      talent: [125850],
      section: 'Cooldowns',
      title: 'Summon Demonic Tyrant',
    },
    {
      id: 'cw-265187',
      kind: 'cooldownWindow',
      section: 'Cooldowns',
      title: "Hand of Gul'dan in Tyrant window",
      spell: {
        name: 'Summon Demonic Tyrant',
        id: 265187,
      },
      ends: 'buff',
      min: 5,
      show: 'table',
      spells: [
        {
          name: "Hand of Gul'dan",
          id: 105174,
        },
        {
          name: 'Ruination',
          id: 434635,
        },
      ],
    },
    {
      id: 'ce-104316',
      kind: 'castEfficiency',
      spell: {
        name: 'Call Dreadstalkers',
        id: 104316,
      },
      cooldown: 20.0,
      target: 0.9,
      talent: [125837],
      section: 'Cooldowns',
      title: 'Call Dreadstalkers',
    },
    {
      id: 'ce-1276452',
      kind: 'castEfficiency',
      spell: {
        name: 'Grimoire: Imp Lord',
        id: 1276452,
      },
      cooldown: 120.0,
      target: 0.9,
      talent: [136726],
      section: 'Cooldowns',
      title: 'Grimoire: Imp Lord',
    },
    {
      id: 'ce-196277',
      kind: 'castEfficiency',
      spell: {
        name: 'Implosion',
        id: 196277,
      },
      cooldown: 15.0,
      target: 0.9,
      talent: [125836],
      section: 'Cooldowns',
      title: 'Implosion',
    },
    {
      id: 'breakdown',
      kind: 'breakdown',
      metric: 'damage',
      section: 'Breakdown',
    },
  ],
  '267': [
    {
      id: 'active',
      kind: 'activeTime',
      section: 'Core',
    },
    {
      id: 'up-445474',
      kind: 'buffUptime',
      on: 'enemies',
      section: 'DoT Uptime',
      title: 'Wither uptime',
      spell: {
        name: 'Wither',
        id: 445474,
      },
      target: 0.95,
      talent: [117437],
    },
    {
      id: 'proc-117828',
      kind: 'procConsumption',
      section: 'Backdraft Usage',
      title: 'Backdraft used',
      target: 0.9,
      spell: {
        name: 'Backdraft',
        id: 117828,
      },
      spells: [
        {
          name: 'Incinerate',
          id: 29722,
        },
      ],
      goodSpells: [
        {
          name: 'Chaos Bolt',
          id: 116858,
        },
        {
          name: 'Soul Fire',
          id: 6353,
        },
      ],
      talent: [91590],
    },
    {
      id: 'ce-1122',
      kind: 'castEfficiency',
      spell: {
        name: 'Summon Infernal',
        id: 1122,
      },
      target: 0.9,
      talent: [91502],
      section: 'Cooldown Usage',
      title: 'Summon Infernal',
      cooldown: 90,
    },
    {
      id: 'ce-442726',
      kind: 'castEfficiency',
      spell: {
        name: 'Malevolence',
        id: 442726,
      },
      cooldown: 60.0,
      target: 0.9,
      talent: [117439],
      section: 'Cooldown Usage',
      title: 'Malevolence',
    },
    {
      id: 'ce-17962',
      kind: 'castEfficiency',
      spell: {
        name: 'Conflagrate',
        id: 17962,
      },
      charges: 2,
      target: 0.95,
      talent: [91591],
      section: 'Cooldown Usage',
      title: 'Conflagrate',
      cooldown: 13,
    },
    {
      id: 'n-17877',
      kind: 'count',
      what: 'casts',
      section: 'Cooldown Usage',
      title: 'Shadowburn casts',
      spells: [
        {
          name: 'Shadowburn',
          id: 17877,
        },
      ],
      talent: [91582],
    },
    {
      id: 'ce-6353',
      kind: 'castEfficiency',
      spell: {
        name: 'Soul Fire',
        id: 6353,
      },
      target: 0.9,
      talent: [134221],
      section: 'Cooldown Usage',
      title: 'Soul Fire',
      cooldown: 45,
    },
    {
      id: 'ce-196447',
      kind: 'castEfficiency',
      spell: {
        name: 'Channel Demonfire',
        id: 196447,
      },
      target: 0.95,
      talent: [128599],
      section: 'Cooldown Usage',
      title: 'Channel Demonfire',
    },
    {
      id: 'cw-80240',
      kind: 'cooldownWindow',
      section: 'Havoc Usage',
      title: 'Chaos Bolt during Havoc',
      spell: {
        name: 'Havoc',
        id: 80240,
      },
      ends: 'buff',
      min: 1,
      show: 'table',
      spells: [
        {
          name: 'Chaos Bolt',
          id: 116858,
        },
      ],
      talent: [91493],
    },
    {
      id: 'ce-80240',
      kind: 'castEfficiency',
      section: 'Havoc Usage',
      title: 'Havoc',
      spell: {
        name: 'Havoc',
        id: 80240,
      },
      cooldown: 30,
      optional: true,
      talent: [91493],
    },
    {
      id: 'waste',
      kind: 'resourceWaste',
      section: 'Resource Usage',
      title: 'Soul shards wasted',
    },
    {
      id: 'breakdown',
      kind: 'breakdown',
      metric: 'damage',
      section: 'Breakdown',
    },
  ],
  '71': [
    {
      id: 'active',
      kind: 'activeTime',
      section: 'Always Be Casting',
    },
    {
      id: 'waste',
      kind: 'resourceWaste',
      section: 'Always Be Casting',
    },
    {
      id: 'up-262115',
      kind: 'buffUptime',
      on: 'enemies',
      spell: {
        name: 'Deep Wounds',
        id: 262115,
      },
      title: 'Deep Wounds uptime',
      target: 0.8,
      section: 'Rotation',
    },
    {
      id: 'up-388539',
      kind: 'buffUptime',
      on: 'enemies',
      spell: {
        name: 'Rend',
        id: 388539,
      },
      title: 'Rend uptime',
      target: 0.7,
      section: 'Rotation',
      talent: [135597],
    },
    {
      id: 'n-12294',
      kind: 'count',
      what: 'casts',
      spells: [
        {
          name: 'Mortal Strike',
          id: 12294,
        },
      ],
      title: 'Mortal Strike casts',
      section: 'Rotation',
    },
    {
      id: 'ce-7384',
      kind: 'castEfficiency',
      spell: {
        name: 'Overpower',
        id: 7384,
      },
      cooldown: 12,
      charges: 2,
      target: 0.8,
      section: 'Rotation',
    },
    {
      id: 'ce-107574',
      kind: 'castEfficiency',
      spell: {
        name: 'Avatar',
        id: 107574,
      },
      cooldown: 60,
      target: 0.8,
      talent: [136703, 112285, 112305],
      section: 'Cooldowns',
    },
    {
      id: 'cw-107574',
      kind: 'cooldownWindow',
      spell: {
        name: 'Avatar',
        id: 107574,
      },
      ends: 'buff',
      spells: [
        {
          name: 'Mortal Strike',
          id: 12294,
        },
        {
          name: 'Execute',
          id: 281000,
        },
        {
          name: 'Overpower',
          id: 7384,
        },
      ],
      min: 4,
      show: 'table',
      title: 'Avatar: spenders inside',
      section: 'Cooldowns',
      talent: [136703, 112285, 112305],
    },
    {
      id: 'ce-167105',
      kind: 'castEfficiency',
      spell: {
        name: 'Colossus Smash',
        id: 167105,
      },
      cooldown: 30,
      target: 0.8,
      talent: [112144],
      section: 'Cooldowns',
    },
    {
      id: 'cw-167105',
      kind: 'cooldownWindow',
      spell: {
        name: 'Colossus Smash',
        id: 167105,
      },
      ends: 10,
      spells: [
        {
          name: 'Mortal Strike',
          id: 12294,
        },
        {
          name: 'Execute',
          id: 281000,
        },
      ],
      min: 3,
      show: 'table',
      title: 'Colossus Smash: Mortal Strikes inside',
      section: 'Cooldowns',
      talent: [112144],
    },
    {
      id: 'n-446035',
      kind: 'count',
      what: 'casts',
      spells: [
        {
          name: 'Bladestorm',
          id: 446035,
        },
      ],
      title: 'Bladestorm casts',
      section: 'Cooldowns',
    },
    {
      id: 'ce-118038',
      kind: 'castEfficiency',
      spell: {
        name: 'Die by the Sword',
        id: 118038,
      },
      cooldown: 120,
      target: 0.4,
      optional: true,
      section: 'Defensives',
    },
    {
      id: 'ce-97462',
      kind: 'castEfficiency',
      spell: {
        name: 'Rallying Cry',
        id: 97462,
      },
      cooldown: 180,
      target: 0.6,
      optional: true,
      section: 'Defensives',
    },
    {
      id: 'breakdown',
      kind: 'breakdown',
      metric: 'damage',
      section: 'Breakdown',
    },
  ],
  '72': [
    {
      id: 'active',
      kind: 'activeTime',
      section: 'Always Be Casting',
    },
    {
      id: 'waste',
      kind: 'resourceWaste',
      section: 'Always Be Casting',
    },
    {
      id: 'up-184362',
      kind: 'buffUptime',
      spell: {
        name: 'Enrage',
        id: 184362,
      },
      title: 'Enrage uptime',
      target: 0.7,
      section: 'Rotation',
    },
    {
      id: 'n-184367',
      kind: 'count',
      what: 'casts',
      spells: [
        {
          name: 'Rampage',
          id: 184367,
        },
        {
          name: 'Bloodthirst',
          id: 23881,
        },
        {
          name: 'Bloodbath',
          id: 335096,
        },
        {
          name: 'Raging Blow',
          id: 85288,
        },
        {
          name: 'Crushing Blow',
          id: 335097,
        },
        {
          name: 'Execute',
          id: 5308,
        },
      ],
      title: 'Core spell casts',
      section: 'Rotation',
    },
    {
      id: 'ce-85288',
      kind: 'castEfficiency',
      spell: {
        name: 'Raging Blow',
        id: 85288,
      },
      cooldown: 8,
      charges: 2,
      target: 0.8,
      section: 'Rotation',
      forms: [
        {
          name: 'Crushing Blow',
          id: 335097,
        },
      ],
    },
    {
      id: 'proc-85739',
      kind: 'procConsumption',
      spell: {
        name: 'Whirlwind',
        id: 85739,
      },
      spells: [
        {
          name: 'Rampage',
          id: 184367,
        },
        {
          name: 'Bloodthirst',
          id: 23881,
        },
        {
          name: 'Bloodbath',
          id: 335096,
        },
        {
          name: 'Raging Blow',
          id: 85288,
        },
        {
          name: 'Crushing Blow',
          id: 335097,
        },
      ],
      title: 'Whirlwind (Meat Cleaver) stacks used',
      section: 'Rotation',
    },
    {
      id: 'n-1719',
      kind: 'count',
      what: 'casts',
      spells: [
        {
          name: 'Recklessness',
          id: 1719,
        },
      ],
      title: 'Recklessness casts',
      section: 'Cooldowns',
    },
    {
      id: 'cw-1719',
      kind: 'cooldownWindow',
      spell: {
        name: 'Recklessness',
        id: 1719,
      },
      ends: 'buff',
      spells: [
        {
          name: 'Rampage',
          id: 184367,
        },
        {
          name: 'Bloodthirst',
          id: 23881,
        },
        {
          name: 'Bloodbath',
          id: 335096,
        },
        {
          name: 'Raging Blow',
          id: 85288,
        },
        {
          name: 'Crushing Blow',
          id: 335097,
        },
      ],
      min: 6,
      show: 'table',
      title: 'Recklessness: core casts inside',
      section: 'Cooldowns',
      talent: [112281],
    },
    {
      id: 'n-446035',
      kind: 'count',
      what: 'casts',
      spells: [
        {
          name: 'Bladestorm',
          id: 446035,
        },
      ],
      title: 'Bladestorm casts',
      section: 'Cooldowns',
    },
    {
      id: 'ce-385059',
      kind: 'castEfficiency',
      spell: {
        name: "Odyn's Fury",
        id: 385059,
      },
      cooldown: 45.0,
      target: 0.95,
      talent: [136735],
      section: 'Cooldowns',
    },
    {
      id: 'ce-97462',
      kind: 'castEfficiency',
      spell: {
        name: 'Rallying Cry',
        id: 97462,
      },
      cooldown: 180,
      target: 0.6,
      optional: true,
      section: 'Defensives',
    },
    {
      id: 'ce-23920',
      kind: 'castEfficiency',
      spell: {
        name: 'Spell Reflection',
        id: 23920,
      },
      cooldown: 25,
      target: 0.3,
      optional: true,
      section: 'Defensives',
    },
    {
      id: 'breakdown',
      kind: 'breakdown',
      metric: 'damage',
      section: 'Breakdown',
    },
  ],
  '73': [
    {
      id: 'active',
      kind: 'activeTime',
      section: 'Core',
    },
    {
      id: 'waste',
      kind: 'resourceWaste',
      section: 'Core',
    },
    {
      id: 'n-23922',
      kind: 'count',
      what: 'casts',
      spells: [
        {
          name: 'Shield Slam',
          id: 23922,
        },
      ],
      title: 'Shield Slam casts',
      section: 'Core',
    },
    {
      id: 'proc-5302',
      kind: 'procConsumption',
      spell: {
        name: 'Revenge',
        id: 5302,
      },
      spells: [
        {
          name: 'Revenge',
          id: 6572,
        },
      ],
      title: 'Free Revenge used',
      section: 'Core',
    },
    {
      id: 'n-6572',
      kind: 'count',
      what: 'casts',
      spells: [
        {
          name: 'Shield Slam',
          id: 23922,
        },
        {
          name: 'Revenge',
          id: 6572,
        },
        {
          name: 'Thunder Clap',
          id: 6343,
        },
        {
          name: 'Thunder Blast',
          id: 435222,
        },
        {
          name: 'Execute',
          id: 163201,
        },
      ],
      title: 'Core spell casts',
      section: 'Core',
    },
    {
      id: 'up-132404',
      kind: 'buffUptime',
      spell: {
        name: 'Shield Block',
        id: 132404,
      },
      title: 'Shield Block uptime',
      section: 'Mitigation',
    },
    {
      id: 'ce-2565',
      kind: 'castEfficiency',
      spell: {
        name: 'Shield Block',
        id: 2565,
      },
      cooldown: 16,
      charges: 2,
      target: 0.8,
      section: 'Mitigation',
    },
    {
      id: 'up-190456',
      kind: 'buffUptime',
      spell: {
        name: 'Ignore Pain',
        id: 190456,
      },
      title: 'Ignore Pain uptime',
      section: 'Mitigation',
    },
    {
      id: 'ce-107574',
      kind: 'castEfficiency',
      spell: {
        name: 'Avatar',
        id: 107574,
      },
      cooldown: 50,
      talent: [136703, 112285, 112305],
      section: 'Cooldowns',
    },
    {
      id: 'cw-107574',
      kind: 'cooldownWindow',
      spell: {
        name: 'Avatar',
        id: 107574,
      },
      ends: 'buff',
      spells: [
        {
          name: 'Shield Slam',
          id: 23922,
        },
        {
          name: 'Revenge',
          id: 6572,
        },
        {
          name: 'Thunder Clap',
          id: 6343,
        },
        {
          name: 'Thunder Blast',
          id: 435222,
        },
      ],
      min: 4,
      show: 'table',
      title: 'Avatar: core casts inside',
      section: 'Cooldowns',
      talent: [136703, 112285, 112305],
    },
    {
      id: 'ce-385954',
      kind: 'castEfficiency',
      spell: {
        name: 'Shield Charge',
        id: 385954,
      },
      cooldown: 45.0,
      talent: [112173],
      section: 'Cooldowns',
    },
    {
      id: 'n-871',
      kind: 'count',
      what: 'casts',
      spells: [
        {
          name: 'Shield Wall',
          id: 871,
        },
      ],
      title: 'Shield Wall casts',
      section: 'Defensives',
    },
    {
      id: 'n-1160',
      kind: 'count',
      what: 'casts',
      spells: [
        {
          name: 'Demoralizing Shout',
          id: 1160,
        },
      ],
      title: 'Demoralizing Shout casts',
      section: 'Defensives',
    },
    {
      id: 'ce-23920',
      kind: 'castEfficiency',
      spell: {
        name: 'Spell Reflection',
        id: 23920,
      },
      cooldown: 20,
      target: 0.25,
      optional: true,
      section: 'Defensives',
      talent: [112253],
    },
    {
      id: 'breakdown',
      kind: 'breakdown',
      metric: 'damage',
      section: 'Breakdown',
    },
  ],
};

/** spec ID -> WoWAnalyzer's guide sections (shown as a hint), and patch. */
export const SPEC_GUIDE: Record<
  number,
  { sections: string[]; patch: string | null }
> = {
  '250': {
    sections: ['Core Skills', 'Death Strike', 'Cooldowns'],
    patch: '12.0.1',
  },
  '251': {
    sections: ['Resource Use', 'Proc Usage', 'Cooldowns'],
    patch: '12.0.7',
  },
  '252': {
    sections: [],
    patch: '12.0.7',
  },
  '1480': {
    sections: ['Disclaimer', 'Core', 'Procs', 'Defensives', 'Cooldowns'],
    patch: '12.0.0',
  },
  '577': {
    sections: ['Core', 'Cooldowns', 'Defensives'],
    patch: '12.1.0',
  },
  '581': {
    sections: [
      'Core',
      'Defensive Cooldowns and Mitigation',
      'Rotation',
      'Cooldowns',
    ],
    patch: '12.0.7',
  },
  '102': {
    sections: ['Core', 'Rotation', 'DoTs', 'Eclipse', 'Cooldowns'],
    patch: '12.0.1',
  },
  '103': {
    sections: [
      'Resource Use',
      'Core Rotation',
      'Advanced Rotation',
      'Cooldowns',
    ],
    patch: '12.1.0',
  },
  '104': {
    sections: [
      'Rage',
      'Rotation',
      'Offensive Cooldowns',
      'Major Defensives',
      'Ironfur',
    ],
    patch: '12.0.1',
  },
  '105': {
    sections: [
      'Always Be Casting',
      'Core Spells and Buffs',
      'Healing Cooldowns',
    ],
    patch: '12.1.0',
  },
  '1473': {
    sections: ['Cooldowns', 'Preface', 'Core Rotation', 'Defensives'],
    patch: '12.1.0',
  },
  '1467': {
    sections: [
      'Cooldowns',
      'Core Rotation (Experimental)',
      'Damage Efficiency',
      'Core',
      'Dragonrage',
      'Preface',
      'Defensives',
      'Disintegrate',
    ],
    patch: '12.1.0',
  },
  '1468': {
    sections: ['Core Spells and Buffs', 'Healing cooldowns'],
    patch: '12.1.0',
  },
  '253': {
    sections: ['Resource Use'],
    patch: '12.0.7',
  },
  '254': {
    sections: [],
    patch: '11.0.5',
  },
  '255': {
    sections: [
      'Resource Use',
      'Tip of the Spear',
      'Rotation',
      'Active Time',
      'Cooldowns',
      'Defensives',
      'Preface',
      'Action Priority List',
      'Hero Talents',
    ],
    patch: '12.0.7',
  },
  '62': {
    sections: [
      'Preface & Disclaimers',
      'Core',
      'Burn Phase',
      'Rotational Abilities',
      'Cooldowns',
    ],
    patch: '12.1.5',
  },
  '63': {
    sections: [
      'Preface & Disclaimers',
      'Core',
      'Heating Up & Hot Streak',
      'Buffs & Procs',
      'Cooldowns',
      'Talents',
    ],
    patch: '12.0.7',
  },
  '64': {
    sections: ['Core', 'Procs', 'Cooldowns'],
    patch: '12.0.7',
  },
  '268': {
    sections: [
      'Core Skills',
      'Stagger Management',
      'Rotation & Cooldowns',
      'Master of Harmony',
    ],
    patch: '12.1.0',
  },
  '270': {
    sections: [
      'Core Spells and Buffs',
      'Healing Cooldowns',
      'Core Rotation',
      'Mana',
      'Other cooldowns, buffs, and procs',
      'Defensives',
    ],
    patch: '12.1',
  },
  '269': {
    sections: [
      'Preface & Disclaimers',
      'Core Spells and Buffs',
      'Major cooldowns',
      'Other cooldowns, buffs and procs',
      'Core Rotation',
    ],
    patch: '12.1.0',
  },
  '65': {
    sections: [
      'Always Be Casting',
      'Beacons',
      'Healing cooldowns',
      'Core',
      'Core Rotation',
      'Defensives',
      'Infusion of Light',
    ],
    patch: '12.0',
  },
  '66': {
    sections: [
      'Core Skills',
      'Rotation',
      'Resource Use',
      'Defensive Cooldowns',
      'Active Mitigation',
    ],
    patch: '12.0.7',
  },
  '70': {
    sections: ['Core', 'Cooldowns'],
    patch: '12.1',
  },
  '256': {
    sections: ['Short cooldowns', 'DoTs', 'Defensives'],
    patch: '12.0.1',
  },
  '257': {
    sections: ['Holy Words', 'Core Spells', 'Healing Cooldowns', 'Defensives'],
    patch: '12.0.1',
  },
  '258': {
    sections: [
      'Core',
      'Insanity',
      'DoTs',
      'Active Time',
      'Cooldowns',
      'Core Spells',
      'Short Cooldowns',
      'Major Cooldowns',
      'Proc Usage',
      'Action Priority List',
      'Active Time Graph',
      'Defensives',
      'Shadowform',
    ],
    patch: '12.1',
  },
  '259': {
    sections: ['Resource Use', 'Core Rotation', 'Cooldowns'],
    patch: '12.0.0',
  },
  '260': {
    sections: ['Core Skills', 'Resource Use', 'Core rotation', 'Cooldowns'],
    patch: '12.0.7',
  },
  '261': {
    sections: ['Resource Use', 'Core Rotation', 'Cooldowns'],
    patch: '12.1.0',
  },
  '262': {
    sections: [],
    patch: '12.1.0',
  },
  '263': {
    sections: [
      'Preface & Disclaimers',
      'Hero Talent',
      'Always Be Casting',
      'Resources',
      'Core',
      'Defensive and utility',
      'Core Spells and Buffs',
      'Healing Cooldowns',
      'Advanced HoT and Buff tracking',
      'Defensives',
    ],
    patch: '12.1.0',
  },
  '264': {
    sections: [
      'Always Be Casting',
      'Core Spells and Buffs',
      'Healing Cooldowns',
      'Advanced HoT and Buff tracking',
      'Defensives',
    ],
    patch: '12.1.5',
  },
  '265': {
    sections: [
      'Always Be Casting',
      'Dot Uptimes',
      'Unstable Affliction',
      'Cooldown Usage',
      'Dark Harvest',
      'Shard Instability',
      'Defensives',
      'Healthstone Tracker',
      'Resource Usage',
      'Resource Use',
    ],
    patch: '12.1.5',
  },
  '266': {
    sections: [
      'Core',
      'Cooldowns',
      'Cooldown Usage',
      'Demonic Tyrant',
      'Defensives',
      'Healthstone Tracker',
      'Resource Use',
    ],
    patch: '12.1.0',
  },
  '267': {
    sections: [
      'Core',
      'DoT Uptime',
      'Cooldown Usage',
      'Rotation',
      'Backdraft Usage',
      'Havoc Usage',
      'Defensives',
      'Healthstone Tracker',
      'Resource Usage',
      'Preparation',
      'Resource Use',
    ],
    patch: '12.1.0',
  },
  '71': {
    sections: [
      'Preface & Disclaimers',
      'Always Be Casting',
      'Cooldowns',
      'Rotation',
    ],
    patch: '12.1',
  },
  '72': {
    sections: [
      'Preface & Disclaimers',
      'Always Be Casting',
      'Cooldowns',
      'Rotation',
    ],
    patch: '12.1',
  },
  '73': {
    sections: [],
    patch: '12.0.7',
  },
};
