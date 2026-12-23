-- [RoomForty_Reminders] Cooldowns for the recharge tail and the "still recharging"
-- warning in `/rf timeline`.
--
-- GENERATED from tools/plan-spells/catalog.tsv by tools/addon/build-spell-cooldowns.mjs.
-- Edit the .tsv, not this file.

local RF = _G.RoomForty
local Reminders = RF.GetModule("Reminders") or RF.RegisterModule("Reminders", {})

-- spellId -> seconds of cooldown and active time; `charges` only when more than one.
Reminders.SpellCooldowns = {
  [498] = { cd = 60, dur = 8 }, -- Divine Protection
  [633] = { cd = 600, dur = 0 }, -- Lay on Hands
  [642] = { cd = 300, dur = 8 }, -- Divine Shield
  [740] = { cd = 180, dur = 6 }, -- Tranquility
  [871] = { cd = 180, dur = 8 }, -- Shield Wall
  [1022] = { cd = 300, dur = 10 }, -- Blessing of Protection
  [1044] = { cd = 25, dur = 8 }, -- Blessing of Freedom
  [1160] = { cd = 45, dur = 8 }, -- Demoralizing Shout
  [2825] = { cd = 300, dur = 40 }, -- Bloodlust
  [5277] = { cd = 120, dur = 10 }, -- Evasion
  [6940] = { cd = 120, dur = 12 }, -- Blessing of Sacrifice
  [8143] = { cd = 60, dur = 13 }, -- Tremor Totem
  [10060] = { cd = 120, dur = 20 }, -- Power Infusion
  [12975] = { cd = 180, dur = 15 }, -- Last Stand
  [15286] = { cd = 120, dur = 12 }, -- Vampiric Embrace
  [19236] = { cd = 90, dur = 10 }, -- Desperate Prayer
  [20484] = { cd = 600, dur = 0 }, -- Rebirth
  [20707] = { cd = 600, dur = 0 }, -- Soulstone
  [22812] = { cd = 60, dur = 8 }, -- Barkskin
  [23920] = { cd = 25, dur = 5 }, -- Spell Reflection
  [29166] = { cd = 180, dur = 8 }, -- Innervate
  [31224] = { cd = 120, dur = 5 }, -- Cloak of Shadows
  [31821] = { cd = 180, dur = 8 }, -- Aura Mastery
  [31850] = { cd = 120, dur = 8 }, -- Ardent Defender
  [31884] = { cd = 120, dur = 20 }, -- Avenging Wrath
  [32182] = { cd = 300, dur = 40 }, -- Heroism
  [32375] = { cd = 120, dur = 0 }, -- Mass Dispel
  [33206] = { cd = 180, dur = 8 }, -- Pain Suppression
  [33891] = { cd = 180, dur = 30 }, -- Incarnation: Tree of Life
  [34477] = { cd = 30, dur = 8 }, -- Misdirection
  [45438] = { cd = 240, dur = 10 }, -- Ice Block
  [47585] = { cd = 120, dur = 6 }, -- Dispersion
  [47788] = { cd = 180, dur = 10 }, -- Guardian Spirit
  [48707] = { cd = 60, dur = 5 }, -- Anti-Magic Shell
  [48743] = { cd = 120, dur = 0 }, -- Death Pact
  [48792] = { cd = 120, dur = 8 }, -- Icebound Fortitude
  [49028] = { cd = 90, dur = 8 }, -- Dancing Rune Weapon
  [51052] = { cd = 240, dur = 8 }, -- Anti-Magic Zone
  [53480] = { cd = 60, dur = 12 }, -- Roar of Sacrifice
  [55233] = { cd = 90, dur = 10 }, -- Vampiric Blood
  [61336] = { cd = 180, dur = 6 }, -- Survival Instincts
  [61999] = { cd = 600, dur = 0 }, -- Raise Ally
  [62618] = { cd = 180, dur = 10 }, -- Power Word: Barrier
  [64843] = { cd = 180, dur = 5 }, -- Divine Hymn
  [73325] = { cd = 90, dur = 0 }, -- Leap of Faith
  [77764] = { cd = 120, dur = 8 }, -- Stampeding Roar
  [80353] = { cd = 300, dur = 40 }, -- Time Warp
  [86659] = { cd = 300, dur = 8 }, -- Guardian of Ancient Kings
  [97462] = { cd = 180, dur = 10 }, -- Rallying Cry
  [98008] = { cd = 180, dur = 6 }, -- Spirit Link Totem
  [102342] = { cd = 90, dur = 12 }, -- Ironbark
  [104773] = { cd = 180, dur = 8 }, -- Unending Resolve
  [108199] = { cd = 90, dur = 0 }, -- Gorefiend's Grasp
  [108271] = { cd = 120, dur = 12 }, -- Astral Shift
  [108280] = { cd = 180, dur = 10 }, -- Healing Tide Totem
  [108416] = { cd = 60, dur = 20 }, -- Dark Pact
  [109304] = { cd = 120, dur = 0 }, -- Exhilaration
  [110959] = { cd = 120, dur = 6 }, -- Greater Invisibility
  [114018] = { cd = 360, dur = 15 }, -- Shroud of Concealment
  [114052] = { cd = 180, dur = 15 }, -- Ascendance
  [115203] = { cd = 120, dur = 15 }, -- Fortifying Brew
  [115310] = { cd = 180, dur = 0 }, -- Revival
  [116849] = { cd = 120, dur = 12 }, -- Life Cocoon
  [118038] = { cd = 120, dur = 8 }, -- Die by the Sword
  [121536] = { cd = 20, dur = 5, charges = 3 }, -- Angelic Feather
  [122470] = { cd = 90, dur = 10 }, -- Touch of Karma
  [184364] = { cd = 120, dur = 8 }, -- Enraged Regeneration
  [184662] = { cd = 90, dur = 15 }, -- Shield of Vengeance
  [186265] = { cd = 180, dur = 8 }, -- Aspect of the Turtle
  [187827] = { cd = 180, dur = 15 }, -- Metamorphosis
  [192077] = { cd = 120, dur = 5 }, -- Wind Rush Totem
  [196718] = { cd = 300, dur = 8 }, -- Darkness
  [198589] = { cd = 60, dur = 10 }, -- Blur
  [200183] = { cd = 120, dur = 20 }, -- Apotheosis
  [204018] = { cd = 180, dur = 10 }, -- Blessing of Spellwarding
  [204021] = { cd = 60, dur = 10 }, -- Fiery Brand
  [216331] = { cd = 60, dur = 12 }, -- Avenging Crusader
  [264667] = { cd = 360, dur = 40 }, -- Primal Rage
  [264735] = { cd = 120, dur = 6 }, -- Survival of the Fittest
  [322118] = { cd = 120, dur = 12 }, -- Invoke Yu'lon, the Jade Serpent
  [325197] = { cd = 120, dur = 12 }, -- Invoke Chi-Ji, the Red Crane
  [342245] = { cd = 60, dur = 10 }, -- Alter Time
  [357170] = { cd = 60, dur = 8 }, -- Time Dilation
  [359816] = { cd = 120, dur = 15 }, -- Dream Flight
  [363534] = { cd = 240, dur = 0 }, -- Rewind
  [363916] = { cd = 90, dur = 12 }, -- Obsidian Scales
  [370537] = { cd = 90, dur = 0 }, -- Stasis
  [370665] = { cd = 60, dur = 0 }, -- Rescue
  [374227] = { cd = 120, dur = 8 }, -- Zephyr
  [374348] = { cd = 90, dur = 8 }, -- Renewing Blaze
  [374968] = { cd = 120, dur = 10 }, -- Time Spiral
  [375576] = { cd = 60, dur = 0 }, -- Divine Toll
  [388615] = { cd = 180, dur = 0 }, -- Restoral
  [390386] = { cd = 300, dur = 40 }, -- Fury of the Aspects
  [391054] = { cd = 600, dur = 0 }, -- Intercession
  [391528] = { cd = 120, dur = 4 }, -- Convoke the Spirits
  [406732] = { cd = 180, dur = 10 }, -- Spatial Paradox
  [414658] = { cd = 240, dur = 6 }, -- Ice Cold
  [421453] = { cd = 240, dur = 6 }, -- Ultimate Penitence
  [443028] = { cd = 90, dur = 4 }, -- Celestial Conduit
  [466904] = { cd = 360, dur = 40 }, -- Harrier's Cry
  [472433] = { cd = 90, dur = 0 }, -- Evangelism
  [1241275] = { cd = 90, dur = 20 }, -- Tyr's Deliverance
}
