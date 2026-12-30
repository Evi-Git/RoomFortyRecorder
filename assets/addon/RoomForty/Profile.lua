-- [RoomForty] Profile & 3-tier customization provenance engine (Wave 6.1c).
--
-- Provenance tiers (GQ-6):
--   1. "guild"     — Value inherited from built-in / Data.lua Guild Default.
--   2. "override"  — Sparse personal override in RoomFortyDB (1-click Reset).
--   3. "updated"   — Guild Default changed since the player set a personal
--                    override (amber dot + inline diff + Accept Guild Default).
--
-- Pure Lua 5.1 (zero WoW frame dependencies) so the full provenance logic is
-- covered by `tools/addon/test_lua.lua`.

local RF = _G.RoomForty
local Profile = {}
RF.Profile = Profile

-- Built-in baseline defaults (overridden by Data.lua guildDefaults when present).
Profile.DEFAULTS = {
  ["core.theme"] = "glass", -- Single skin: Atmospheric Glass (kept in DEFAULTS for legacy compatibility)
  ["core.font"] = "PT Sans Narrow",
  ["core.hudFont"] = "Montserrat Narrow",
  ["core.fontOutline"] = "OUTLINE",
  ["core.fontShadow"] = true,
  ["core.barTexture"] = "Flat",
  ["core.iconZoom"] = 0.08, -- ~30% visual border crop (0.08 inset on each edge)
  ["core.iconBorder"] = true,
  ["core.snapGrid"] = true,
  ["core.snapSize"] = 10,
  ["core.specProfileSync"] = false,
  ["core.readyCheckBar"] = true,
  ["core.readyCheckGatewayCheck"] = true,
  ["core.breakBar"] = true,

  ["audio.enabled"] = true,
  ["audio.channel"] = "Master", -- "Master" | "SFX" | "Dialog"
  ["audio.ttsEnabled"] = true,
  ["audio.voice"] = "windows", -- "windows" (text-to-speech) | "toolkit" (our voice clips where one says the same)
  ["audio.ttsOverSound"] = false, -- Default: OGG > TTS > Sound
  ["audio.ttsVoiceId"] = 0,
  ["audio.ttsRate"] = 0,
  ["audio.ttsVolume"] = 100,
  ["audio.muteDialogueInCombat"] = false,
  ["audio.muteSfxInCombat"] = false,
  ["audio.countdownEnabled"] = true,
  ["audio.countdownFrom"] = 5,
  ["audio.countdownEnd"] = "Target (low) -Toolkit", -- the 0 of a countdown heard aloud, or "None"
  ["audio.countdownEvery"] = false, -- off: only lines with a countdown of their own are counted aloud
  ["audio.warnStyle"] = "countdown", -- "countdown" (spoken numbers) | "sound" (one sound file)
  ["audio.warnSound"] = "Raid Warning",

  ["modules.Reminders.enabled"] = true,
  ["modules.Reminders.muted"] = false,
  ["modules.QoL.enabled"] = true,
  ["modules.QoL.muted"] = false,
  ["modules.Loot.enabled"] = true, -- Since 0.2.12: the guild moved over from RCLootCouncil
  ["modules.Loot.muted"] = false,
  ["loot.run"] = true, -- Loot leader only: roll on every drop and ask the raid. On, so a new leader sets nothing up
  ["loot.announce"] = true, -- whoever awards a drop: say it in raid chat
  ["loot.hideVotes"] = false, -- the council window's Hide votes button
  ["modules.Timers.enabled"] = false,
  ["modules.Timers.muted"] = false,

  -- Boss timers (RoomForty_Timers)
  ["timers.estimates"] = true,
  ["timers.useGuesses"] = false,
  ["timers.collect"] = true,
  ["timers.useLearned"] = true,
  ["timers.hideBlizzard"] = true,
  ["timers.barWidth"] = 260,
  ["timers.barHeight"] = 22,
  ["timers.barSpacing"] = 4,
  ["timers.barFontSize"] = 12,
  ["timers.barGrowth"] = "UP", -- "UP": soonest at the bottom | "DOWN": soonest at the top
  ["timers.maxBars"] = 8,
  ["timers.decimalsThreshold"] = 3,
  ["timers.roleIcons"] = true,
  ["timers.big"] = true,
  ["timers.bigFontSize"] = 26,
  ["timers.warnings"] = true,
  ["timers.warningFontSize"] = 24,
  ["timers.soonAt"] = 5,
  ["timers.pullCount"] = true,
  ["timers.resultLines"] = true,
  ["timers.victorySound"] = "None",
  ["timers.wipeSound"] = "None",

  -- Reminder display defaults + independent display groups (GQ-11 Preview Mode)
  ["reminders.displayMode"] = "icontext", -- Default style when a reminder omits displayType: "icontext" | "text" (the Big Text group) | "bar" | "icon" | "circle"
  ["reminders.growth"] = "DOWN", -- Bars growth: "DOWN" | "UP"
  ["reminders.lookahead"] = 8,
  ["reminders.barWidth"] = 268,
  ["reminders.barHeight"] = 26,
  ["reminders.barSpacing"] = 6,
  ["reminders.barTwoLine"] = false,
  ["reminders.iconSize"] = 48,
  ["reminders.iconGrowth"] = "RIGHT",
  ["reminders.iconSpacing"] = 8,
  ["reminders.iconFontSize"] = 12,
  ["reminders.iconTimerSize"] = 18,
  ["reminders.textFontSize"] = 22,
  ["reminders.textGrowth"] = "DOWN",
  ["reminders.textSpacing"] = 6,
  ["reminders.circleSize"] = 56,
  ["reminders.circleGrowth"] = "DOWN",
  ["reminders.circleSpacing"] = 10,
  ["reminders.circleFontSize"] = 14,
  ["reminders.fontSize"] = 12,
  ["reminders.decimalsThreshold"] = 3,
  ["reminders.maxVisible"] = 6,
  ["reminders.showShared"] = false,
  ["reminders.iconGlow"] = true,
  ["reminders.autoPushOnReadyCheck"] = true,
  ["reminders.groupIconsEnabled"] = true,
  ["reminders.groupTextEnabled"] = true,
  ["reminders.groupBarsEnabled"] = true,
  ["reminders.groupCirclesEnabled"] = true,
  ["reminders.glowUnits"] = true,
  ["reminders.readyCheckAssignments"] = true,

  -- On-Screen Raid Note (Q15: hidden outside raid by default; 3 note views)
  ["note.enabled"] = true,
  ["note.viewMode"] = "personal", -- "personal" | "all" | "text"
  ["note.personalOnly"] = true, -- Kept for backward compat with legacy callers
  ["note.showOutsideRaid"] = false,
  ["note.dynamicCountdown"] = true,
  ["note.hidePassed"] = true,
  ["note.fontSize"] = 12,
  ["note.width"] = 276,
  ["note.height"] = 210,

  -- Quality of Life (Raid Group Tools, Consumables, Tooltip IDs)
  ["qol.autoInviteEnabled"] = false,
  ["qol.inviteKeywords"] = "inv",
  ["qol.inviteGuildOnly"] = true,
  ["qol.autoConvertRaid"] = true,
  ["qol.autoAcceptGuildInvites"] = false,
  ["qol.autoPromoteOfficers"] = false,
  ["qol.officerRankIndex"] = 2,
  ["qol.alwaysPromote"] = "",
  ["qol.consumablesEnabled"] = true,
  ["qol.consumableSoulwell"] = true,
  ["qol.consumableFeast"] = true,
  ["qol.consumableCauldron"] = true,
  ["qol.consumableRepair"] = true,
  ["qol.consumableTts"] = false,
  ["qol.consumableDuration"] = 5,
  ["qol.consumableFontSize"] = 22,
  ["qol.tooltipIds"] = true,
  ["qol.autoRepair"] = false,
  ["qol.repairGuildBank"] = false,
  ["qol.battleRes"] = false,
  ["qol.battleResSize"] = 40,
  ["qol.battleResFontSize"] = 16,
  ["qol.battleResTextSide"] = "RIGHT",
  ["qol.combatTimer"] = false,
  ["qol.combatTimerBossOnly"] = false,
  ["qol.combatTimerTenths"] = false,
  ["qol.combatTimerHold"] = true,
  ["qol.combatTimerSize"] = 28,
  ["qol.combatTimerFontSize"] = 20,
  ["qol.combatTimerTextSide"] = "RIGHT",
  ["qol.autoCombatLog"] = true,
  ["qol.combatLogIn"] = "raidMythic,raidHeroic",
  ["qol.combatLogChat"] = true,
}

-- Setting catalog metadata for `/tk` Search and `Overrides Only (N)` filter.
-- Q11: plain-English labels (no internal wave numbers), `requiresModule` disables
-- uninstalled modules cleanly. Q14: plain-English descriptions throughout.
Profile.SCHEMA = {
  { key = "core.hudFont", pillar = "Core", page = "Appearance & Media", label = "On-Screen Font", kind = "lsm_font", desc = "Font of what shows in a fight: reminders, the raid note, timers and notices. Ours, the game's, and those of your SharedMedia addons." },
  { key = "core.font", pillar = "Core", page = "Appearance & Media", label = "Window Font", kind = "lsm_font", desc = "Font of our windows: settings, the timeline and loot." },
  { key = "core.fontOutline", pillar = "Core", page = "Appearance & Media", label = "Combat HUD Outline", kind = "select", options = { { "NONE", "None" }, { "OUTLINE", "Outline" }, { "THICKOUTLINE", "Thick Outline" } }, desc = "Edge outline applied to in-combat HUD bars and raid notes for legibility." },
  { key = "core.barTexture", pillar = "Core", page = "Appearance & Media", label = "Bar Texture", kind = "lsm_statusbar", desc = "Status bar fill texture used by reminder and timer bars." },
  { key = "core.iconBorder", pillar = "Core", page = "Appearance & Media", label = "Crisp 1px Icon Crop", kind = "toggle", desc = "Trims Blizzard icon bevels and adds a sharp 1px dark border." },
  { key = "core.snapGrid", pillar = "Core", page = "Appearance & Media", label = "Snap HUD Anchors to Grid", kind = "toggle", desc = "Aligns dragged HUD frames to the snap grid while positioning anchors." },
  { key = "core.snapSize", pillar = "Core", page = "Appearance & Media", label = "Grid Snap Step (px)", kind = "slider", min = 2, max = 20, step = 2, desc = "Pixel increment used when dragging HUD anchors with snap enabled." },

  { key = "audio.enabled", pillar = "Core", page = "Audio & Muter", label = "Master Addon Audio", kind = "toggle", desc = "Turns all Toolkit sound alerts, countdowns, and spoken cues on or off." },
  { key = "audio.channel", pillar = "Core", page = "Audio & Muter", label = "Audio Channel", kind = "select", options = { { "Master", "Master" }, { "SFX", "Sound Effects" }, { "Dialog", "Dialog" } }, desc = "WoW sound channel used for alert sounds and voice pack files." },
  { key = "audio.ttsEnabled", pillar = "Core", page = "Audio & Muter", label = "Enable Spoken Voice Callouts", kind = "toggle", desc = "Speaks reminder cues one at a time in order so callouts never talk over each other." },
  { key = "audio.voice", pillar = "Core", page = "Audio & Muter", label = "Callout Voice", kind = "select", options = { { "windows", "Windows speech" }, { "toolkit", "Toolkit voice" } }, desc = "Who says your callouts. Toolkit voice plays our recorded clip when one says the same thing, and Windows speech reads the rest. Countdowns always use the recorded numbers." },
  { key = "audio.ttsOverSound", pillar = "Core", page = "Audio & Muter", label = "Prefer Voice Over Sounds", kind = "toggle", desc = "Off: a line with a sound of its own plays that sound. On: its callout is spoken instead, unless the sound is one of our voice clips." },
  { key = "audio.ttsRate", pillar = "Core", page = "Audio & Muter", label = "Voice Callout Speed", kind = "slider", min = -10, max = 10, step = 1, desc = "Adjusts spoken voice speed from -10 (slower) to +10 (faster)." },
  { key = "audio.ttsVolume", pillar = "Core", page = "Audio & Muter", label = "Voice Callout Volume", kind = "slider", min = 0, max = 100, step = 5, desc = "Output volume for spoken voice callouts (0 to 100)." },
  { key = "audio.muteDialogueInCombat", pillar = "Core", page = "Audio & Muter", label = "Mute Boss Dialogue in Combat", kind = "toggle", desc = "Silences boss dialogue during encounters (note: WoW's dialogue channel mute also quiets OS voice callouts)." },
  { key = "audio.muteSfxInCombat", pillar = "Core", page = "Audio & Muter", label = "Mute Spell SFX in Combat", kind = "toggle", desc = "Temporarily lowers spell sound effects during boss pulls and restores them afterwards." },
  { key = "audio.countdownEnabled", pillar = "Core", page = "Audio & Muter", label = "Warn Before Reminders", kind = "toggle", desc = "Lets reminders warn you in the seconds before they are due, with a spoken countdown or a sound (see Warning Style). Off silences both. The numbers on screen always show." },
  { key = "audio.warnStyle", pillar = "Core", page = "Audio & Muter", label = "Warning Style", kind = "select", options = { { "countdown", "Spoken countdown" }, { "sound", "Sound file" } }, desc = "Spoken countdown counts the last seconds aloud. Sound file plays one sound at the warning time instead." },
  { key = "audio.countdownEvery", pillar = "Core", page = "Audio & Muter", label = "Count Down Every Reminder", kind = "toggle", desc = "Spoken countdown before every one of your reminders. Off: only before a line that has a countdown of its own." },
  { key = "audio.countdownEnd", pillar = "Core", page = "Audio & Muter", label = "Sound at Zero", kind = "lsm_sound", none = true, desc = "Sound that ends a spoken countdown, in place of a zero. Picking one plays it." },
  { key = "audio.countdownFrom", pillar = "Core", page = "Audio & Muter", label = "Warning Time (sec)", kind = "slider", min = 1, max = 10, step = 1, desc = "Seconds before a reminder that the countdown starts or the warning sound plays. A note line's own countdown time wins." },
  { key = "audio.warnSound", pillar = "Core", page = "Audio & Muter", label = "Warning Sound", kind = "lsm_sound", desc = "Sound played at the warning time when Warning Style is Sound file. Lists SharedMedia sounds (from BigWigs, DBM or media packs) and a few built-in WoW sounds. Picking one plays it." },

  { key = "core.readyCheckBar", pillar = "Core", page = "Profiles & Ready Check", label = "Personal Ready Check Bar", kind = "toggle", desc = "Shows your Flask, Food, Raid Buffs, and Gateway Shard status during Ready Check." },
  { key = "core.readyCheckGatewayCheck", pillar = "Core", page = "Profiles & Ready Check", label = "Check Gateway Control Shard", kind = "toggle", desc = "Turn off if you bind Gateway Control Shard with BindPad or an external macro addon." },
  { key = "core.breakBar", pillar = "Core", page = "Profiles & Ready Check", label = "Break Timer Bar", kind = "toggle", desc = "Shows a countdown bar for raid breaks, including breaks started from BigWigs or DBM, and says when the break is over. Turn off if your boss mod already does." },
  { key = "core.specProfileSync", pillar = "Core", page = "Profiles & Ready Check", label = "Auto-Switch Profile on Spec Change", kind = "toggle", desc = "Automatically switches to your bound profile whenever you change specialization." },

  { key = "modules.Reminders.enabled", pillar = "Reminders", page = "Combat Displays", label = "Enable Reminders Module", kind = "toggle", desc = "Turn on or off independently so you can safely dual-run alongside other raid addons." },
  { key = "modules.Reminders.muted", pillar = "Reminders", page = "Combat Displays", label = "Mute Reminders Audio", kind = "toggle", desc = "Keep on-screen visuals active while silencing reminder audio during dual-run." },
  { key = "reminders.displayMode", pillar = "Reminders", page = "Combat Displays", label = "Default Display Style", kind = "select", options = { { "icontext", "Big Text + Icon" }, { "text", "Big Text" }, { "bar", "Bars" }, { "icon", "Icons" }, { "circle", "Circles" } }, desc = "Style used when a reminder does not pick its own." },
  { key = "reminders.growth", pillar = "Reminders", page = "Combat Displays", label = "Bar Stack Direction", kind = "select", options = { { "DOWN", "Down" }, { "UP", "Up" } }, desc = "Direction reminder bars stack away from the Bars anchor." },
  { key = "reminders.lookahead", pillar = "Reminders", page = "Combat Displays", label = "Lookahead Window (sec)", kind = "slider", min = 3, max = 30, step = 1, desc = "How many seconds ahead upcoming reminders appear on screen." },
  { key = "reminders.barWidth", pillar = "Reminders", page = "Combat Displays", label = "Bar Width (px)", kind = "slider", min = 160, max = 420, step = 4, desc = "Width of reminder timer bars." },
  { key = "reminders.barHeight", pillar = "Reminders", page = "Combat Displays", label = "Bar Height (px)", kind = "slider", min = 18, max = 44, step = 2, desc = "Height of reminder timer bars." },
  { key = "reminders.barTwoLine", pillar = "Reminders", page = "Combat Displays", label = "Allow 2-Line Bar Labels", kind = "toggle", desc = "Off truncates long labels cleanly on one line; on expands bar height for wrapped text." },
  { key = "reminders.iconSize", pillar = "Reminders", page = "Combat Displays", label = "Icon Size (px)", kind = "slider", min = 28, max = 76, step = 2, desc = "Square size for the Icons display group." },
  { key = "reminders.circleSize", pillar = "Reminders", page = "Combat Displays", label = "Circle Size (px)", kind = "slider", min = 32, max = 80, step = 2, desc = "Size for the Circles countdown display group." },
  { key = "reminders.fontSize", pillar = "Reminders", page = "Combat Displays", label = "Bar Font Size", kind = "slider", min = 10, max = 22, step = 1, desc = "Text size for reminder bar labels and countdown numbers." },
  { key = "reminders.decimalsThreshold", pillar = "Reminders", page = "Combat Displays", label = "Decimal Threshold (sec)", kind = "slider", min = 0, max = 10, step = 1, desc = "Shows tenths of a second when remaining time drops below this value." },
  { key = "reminders.maxVisible", pillar = "Reminders", page = "Combat Displays", label = "Max Simultaneous Reminders", kind = "slider", min = 2, max = 12, step = 1, desc = "Maximum number of active reminders shown at once." },
  { key = "reminders.showShared", pillar = "Reminders", page = "Combat Displays", label = "Show Teammates' Cooldowns", kind = "toggle", desc = "Visuals only; off by default. Never plays audio for other raiders' cooldowns." },
  { key = "reminders.iconGlow", pillar = "Reminders", page = "Combat Displays", label = "Urgent Highlight (<3s)", kind = "toggle", desc = "Highlights reminders in red/amber when fewer than 3 seconds remain." },

  { key = "reminders.glowUnits", pillar = "Reminders", page = "Combat Displays", label = "Glow Target Raid Frames", kind = "toggle", desc = "Highlights the raid frames named in a reminder (for example who gets your external) while it is on screen." },
  { key = "reminders.readyCheckAssignments", pillar = "Reminders", page = "Combat Displays", label = "Assignments on Ready Check", kind = "toggle", desc = "Lists your assignments for the loaded boss when a Ready Check starts." },

  { key = "note.enabled", pillar = "Reminders", page = "Static Raid Note", label = "Enable On-Screen Raid Note", kind = "toggle", desc = "Shows your active boss assignment list on screen." },
  { key = "note.viewMode", pillar = "Reminders", page = "Static Raid Note", label = "Note View Mode", kind = "select", options = { { "personal", "Personal Reminders" }, { "all", "All Reminders" }, { "text", "Text Note Only" } }, desc = "Choose between only your own lines, the full raid assignment list, or free-text raid notes." },
  { key = "note.showOutsideRaid", pillar = "Reminders", page = "Static Raid Note", label = "Show Outside of Raid", kind = "toggle", desc = "Keep the raid note visible in town. Off by default to keep your screen clean." },
  { key = "note.dynamicCountdown", pillar = "Reminders", page = "Static Raid Note", label = "Live Combat Countdowns", kind = "toggle", desc = "Replaces static timestamps with live remaining seconds during a boss pull." },
  { key = "note.hidePassed", pillar = "Reminders", page = "Static Raid Note", label = "Auto-Hide Passed Rows", kind = "toggle", desc = "Hides completed lines during a pull so upcoming assignments stay at the top." },
  { key = "note.fontSize", pillar = "Reminders", page = "Static Raid Note", label = "Note Font Size", kind = "slider", min = 9, max = 18, step = 1, desc = "Text size inside the On-Screen Raid Note panel." },

  { key = "reminders.autoPushOnReadyCheck", pillar = "Reminders", page = "Live Push & Paste", label = "Officer: Auto-Share Plan on Ready Check", kind = "toggle", desc = "Automatically sends your active boss plan to the raid on Ready Check when yours is newer." },

  { key = "modules.QoL.enabled", pillar = "QoL", page = "Raid Group Tools", requiresModule = "QoL", label = "Enable Quality of Life Module", kind = "toggle", desc = "Turn on or off independently so you can disable group, consumable, or tooltip tools anytime." },
  { key = "qol.autoInviteEnabled", pillar = "QoL", page = "Raid Group Tools", requiresModule = "QoL", label = "Auto-Invite on Whisper", kind = "toggle", desc = "Automatically invites players who whisper a matching keyword (supports standard and Battle.net whispers)." },
  { key = "qol.inviteKeywords", pillar = "QoL", page = "Raid Group Tools", requiresModule = "QoL", label = "Invite Keywords", kind = "text", placeholder = "inv, invite, 123", desc = "Comma- or space-separated keywords (case-insensitive) that trigger an automatic group invite." },
  { key = "qol.inviteGuildOnly", pillar = "QoL", page = "Raid Group Tools", requiresModule = "QoL", label = "Guild Members Only", kind = "toggle", desc = "Restricts keyword auto-invites to guild members and Battle.net friends in your guild." },
  { key = "qol.autoConvertRaid", pillar = "QoL", page = "Raid Group Tools", requiresModule = "QoL", label = "Auto-Convert Party to Raid", kind = "toggle", desc = "Automatically converts a 5-player party to a raid when auto-inviting a new member." },
  { key = "qol.autoAcceptGuildInvites", pillar = "QoL", page = "Raid Group Tools", requiresModule = "QoL", label = "Auto-Accept Guild Invites", kind = "toggle", desc = "Automatically accepts party or raid invites from guildmates while out of combat." },
  { key = "qol.autoPromoteOfficers", pillar = "QoL", page = "Raid Group Tools", requiresModule = "QoL", label = "Auto-Promote Guild Officers", kind = "toggle", desc = "Automatically promotes qualifying guild officers to raid assistant when you lead a raid." },
  { key = "qol.officerRankIndex", pillar = "QoL", page = "Raid Group Tools", requiresModule = "QoL", label = "Officer Rank Threshold", kind = "slider", min = 1, max = 10, step = 1, desc = "Promotes guild members at or above this rank number (1 = Guild Master, 2 = rank 2, etc.)." },
  { key = "qol.alwaysPromote", pillar = "QoL", page = "Raid Group Tools", requiresModule = "QoL", label = "Always Promote Names", kind = "text", placeholder = "Name1, Name2", desc = "Comma-separated character names always promoted to raid assistant when you lead a raid (add -Realm for cross-realm players, and keep the commas: a realm can have spaces)." },

  { key = "qol.consumablesEnabled", pillar = "QoL", page = "Consumables & Tooltips", requiresModule = "QoL", label = "Consumable Drop Notices", kind = "toggle", desc = "Shows an on-screen notice when a group member drops a Soulwell, Feast, Cauldron, or Repair Bot." },
  { key = "qol.consumableSoulwell", pillar = "QoL", page = "Consumables & Tooltips", requiresModule = "QoL", label = "Soulwell Notices", kind = "toggle", desc = "Announces Warlock Soulwells dropped by group members." },
  { key = "qol.consumableFeast", pillar = "QoL", page = "Consumables & Tooltips", requiresModule = "QoL", label = "Feast Notices", kind = "toggle", desc = "Announces raid feasts dropped by group members." },
  { key = "qol.consumableCauldron", pillar = "QoL", page = "Consumables & Tooltips", requiresModule = "QoL", label = "Cauldron Notices", kind = "toggle", desc = "Announces flask and potion cauldrons dropped by group members." },
  { key = "qol.consumableRepair", pillar = "QoL", page = "Consumables & Tooltips", requiresModule = "QoL", label = "Repair Bot Notices", kind = "toggle", desc = "Announces repair bots dropped by group members." },
  { key = "qol.consumableTts", pillar = "QoL", page = "Consumables & Tooltips", requiresModule = "QoL", label = "Speak Consumable Notices", kind = "toggle", desc = "Reads consumable drops aloud using Room Forty voice callouts." },
  { key = "qol.consumableDuration", pillar = "QoL", page = "Consumables & Tooltips", requiresModule = "QoL", label = "Notice Duration (sec)", kind = "slider", min = 2, max = 15, step = 1, desc = "How many seconds each consumable drop notice stays visible on screen." },
  { key = "qol.consumableFontSize", pillar = "QoL", page = "Consumables & Tooltips", requiresModule = "QoL", label = "Notice Font Size", kind = "slider", min = 14, max = 40, step = 2, desc = "Text size for on-screen consumable drop notices." },
  { key = "qol.tooltipIds", pillar = "QoL", page = "Consumables & Tooltips", requiresModule = "QoL", label = "Show IDs in Tooltips", kind = "toggle", desc = "Appends Spell ID on spells/auras and Item ID on items in tooltips (combat-safe)." },

  { key = "qol.autoCombatLog", pillar = "QoL", page = "Combat Log", requiresModule = "QoL", label = "Record the Combat Log", kind = "toggle", desc = "Turns the game's combat log on by itself where you choose below, and off when you leave. The Toolkit needs it for logs and recordings." },
  { key = "qol.combatLogIn", pillar = "QoL", page = "Combat Log", requiresModule = "QoL", label = "Record In", kind = "multi", none = "Nowhere", options = {
    { "raidMythic", "Mythic Raid" }, { "raidHeroic", "Heroic Raid" }, { "raidNormal", "Normal Raid" }, { "raidFinder", "LFR" },
    { "keystone", "Mythic+ Dungeons" }, { "dungeonMythic", "Mythic Dungeons" }, { "dungeonHeroic", "Heroic Dungeons" }, { "dungeonNormal", "Normal Dungeons" },
    { "delve", "Delves" }, { "scenario", "Scenarios" },
    { "arena", "Arena" }, { "bgRated", "Rated Battlegrounds" }, { "bgBlitz", "Battleground Blitz" }, { "bg", "Other Battlegrounds" },
  }, desc = "Tick every place to record. Mythic+ begins as you enter the dungeon, so the log has the start of the key." },
  { key = "qol.combatLogChat", pillar = "QoL", page = "Combat Log", requiresModule = "QoL", label = "Say It in Chat", kind = "toggle", desc = "A line in your chat, only for you, when the log goes on." },

  { key = "qol.autoRepair", pillar = "QoL", page = "Repair & Fight Tools", requiresModule = "QoL", label = "Repair Gear at Vendors", kind = "toggle", desc = "Repairs your gear when you open a vendor who can. Chat says what it cost and, when it's certain, who paid. Hold Shift while opening the vendor to skip it." },
  { key = "qol.repairGuildBank", pillar = "QoL", page = "Repair & Fight Tools", requiresModule = "QoL", label = "Use Guild Bank for Repairs", kind = "toggle", desc = "Pays with guild bank money when your rank allows it and it covers the cost, otherwise with your own." },
  { key = "qol.battleRes", pillar = "QoL", page = "Repair & Fight Tools", requiresModule = "QoL", label = "Battle Res Tracker", kind = "toggle", desc = "Shows the battle resses left and the time to the next one, in raid boss fights and Mythic+. Move it with /tk unlock." },
  { key = "qol.battleResSize", pillar = "QoL", page = "Repair & Fight Tools", requiresModule = "QoL", label = "Battle Res Icon Size", kind = "slider", min = 20, max = 72, step = 2, desc = "Size of the battle res icon." },
  { key = "qol.battleResFontSize", pillar = "QoL", page = "Repair & Fight Tools", requiresModule = "QoL", label = "Battle Res Text Size", kind = "slider", min = 10, max = 32, step = 1, desc = "Size of the charge count and the time to the next res." },
  { key = "qol.battleResTextSide", pillar = "QoL", page = "Repair & Fight Tools", requiresModule = "QoL", label = "Battle Res Text Side", kind = "select", options = { { "RIGHT", "Right" }, { "LEFT", "Left" }, { "TOP", "Above" }, { "BOTTOM", "Below" } }, desc = "Which side of the icon the time to the next res is on." },
  { key = "qol.combatTimer", pillar = "QoL", page = "Repair & Fight Tools", requiresModule = "QoL", label = "Combat Timer", kind = "toggle", desc = "Shows how long this fight has lasted. Move it with /tk unlock." },
  { key = "qol.combatTimerBossOnly", pillar = "QoL", page = "Repair & Fight Tools", requiresModule = "QoL", label = "Timer: Boss Fights Only", kind = "toggle", desc = "Shows the timer in boss fights only, not for trash or a target dummy." },
  { key = "qol.combatTimerTenths", pillar = "QoL", page = "Repair & Fight Tools", requiresModule = "QoL", label = "Timer: Show Tenths", kind = "toggle", desc = "Shows tenths of a second." },
  { key = "qol.combatTimerHold", pillar = "QoL", page = "Repair & Fight Tools", requiresModule = "QoL", label = "Timer: Keep the Last Time", kind = "toggle", desc = "Leaves the final time up for 5 seconds after the fight." },
  { key = "qol.combatTimerSize", pillar = "QoL", page = "Repair & Fight Tools", requiresModule = "QoL", label = "Timer Icon Size", kind = "slider", min = 20, max = 72, step = 2, desc = "Size of the combat timer icon." },
  { key = "qol.combatTimerFontSize", pillar = "QoL", page = "Repair & Fight Tools", requiresModule = "QoL", label = "Timer Text Size", kind = "slider", min = 10, max = 32, step = 1, desc = "Size of the combat timer numbers." },
  { key = "qol.combatTimerTextSide", pillar = "QoL", page = "Repair & Fight Tools", requiresModule = "QoL", label = "Timer Text Side", kind = "select", options = { { "RIGHT", "Right" }, { "LEFT", "Left" }, { "TOP", "Above" }, { "BOTTOM", "Below" } }, desc = "Which side of the icon the time is on." },

  { key = "modules.Timers.enabled", pillar = "Timers", page = "Module Status", requiresModule = "Timers", label = "Enable Boss Timers Module", kind = "toggle", desc = "Boss bars, big text and warnings, with sounds, countdowns and a line after each pull. Off by default, so BigWigs or DBM works as before." },
  { key = "modules.Timers.muted", pillar = "Timers", page = "Module Status", requiresModule = "Timers", label = "Mute Boss Timers Audio", kind = "toggle", desc = "Keep boss timers running but without sounds or spoken numbers." },
  { key = "timers.estimates", pillar = "Timers", page = "Module Status", requiresModule = "Timers", label = "Estimate Timers", kind = "toggle", desc = "When Blizzard sends no boss timers, uses the times from a saved pull. Estimates are marked and silent." },
  { key = "timers.collect", pillar = "Timers", page = "Module Status", requiresModule = "Timers", label = "Collect Timer Lengths", kind = "toggle", desc = "Silent. Saves only how long boss timers were, no names, so the Toolkit can learn boss timers. Works beside BigWigs or DBM, also with Boss Timers off." },
  { key = "timers.useLearned", pillar = "Timers", page = "Module Status", requiresModule = "Timers", label = "Use Learned Timers", kind = "toggle", desc = "Names timers and follows phase starts from what the Toolkit learned in past pulls, when it is sure." },
  { key = "timers.pullCount", pillar = "Timers", page = "Module Status", requiresModule = "Timers", label = "Count the Pull Aloud", kind = "toggle", desc = "Speaks the last seconds of a pull timer. Stays quiet with BigWigs or DBM." },
  { key = "timers.resultLines", pillar = "Timers", page = "Module Status", requiresModule = "Timers", label = "Kill and Wipe Lines", kind = "toggle", desc = "Says in your chat how a boss pull went. BigWigs and DBM print their own, so with them this stays quiet." },

  { key = "timers.bosses", pillar = "Timers", page = "Module Status", requiresModule = "Timers", label = "Boss Abilities", kind = "button", button = "Bosses and abilities", event = "TIMERS_CHOICES", desc = "Choose what each boss ability does: bar, big text, message, color and sounds." },
  { key = "timers.hideBlizzard", pillar = "Timers", page = "Bars and text", requiresModule = "Timers", label = "Hide Blizzard's Boss Displays", kind = "toggle", desc = "Makes Blizzard's boss timeline and warnings invisible, since ours show them. Stays off with BigWigs or DBM." },
  { key = "timers.barGrowth", pillar = "Timers", page = "Bars and text", requiresModule = "Timers", label = "Bar Order", kind = "select", options = { { "UP", "Soonest at the bottom" }, { "DOWN", "Soonest at the top" } }, desc = "Which end of the boss bars the next ability is on." },
  { key = "timers.barWidth", pillar = "Timers", page = "Bars and text", requiresModule = "Timers", label = "Boss Bar Width (px)", kind = "slider", min = 160, max = 420, step = 4, desc = "Width of the boss bars." },
  { key = "timers.barHeight", pillar = "Timers", page = "Bars and text", requiresModule = "Timers", label = "Boss Bar Height (px)", kind = "slider", min = 16, max = 40, step = 2, desc = "Height of the boss bars." },
  { key = "timers.barSpacing", pillar = "Timers", page = "Bars and text", requiresModule = "Timers", label = "Boss Bar Spacing (px)", kind = "slider", min = 0, max = 16, step = 2, desc = "Gap between boss bars." },
  { key = "timers.barFontSize", pillar = "Timers", page = "Bars and text", requiresModule = "Timers", label = "Boss Bar Font Size", kind = "slider", min = 9, max = 22, step = 1, desc = "Text size on the boss bars." },
  { key = "timers.maxBars", pillar = "Timers", page = "Bars and text", requiresModule = "Timers", label = "Max Boss Bars", kind = "slider", min = 2, max = 15, step = 1, desc = "Only the soonest abilities get a bar." },
  { key = "timers.decimalsThreshold", pillar = "Timers", page = "Bars and text", requiresModule = "Timers", label = "Tenths Below (sec)", kind = "slider", min = 0, max = 10, step = 1, desc = "Shows tenths of a second when a boss timer drops below this." },
  { key = "timers.roleIcons", pillar = "Timers", page = "Bars and text", requiresModule = "Timers", label = "Role Marks on Bars", kind = "toggle", desc = "Shows Blizzard's tank, healer, damage and effect marks next to the ability name." },
  { key = "timers.big", pillar = "Timers", page = "Bars and text", requiresModule = "Timers", label = "Boss Big Text", kind = "toggle", desc = "Big text for the last seconds of the worst abilities and the ones you pick. It shows every ability if Blizzard's displays are not hidden. With BigWigs or DBM, only picked abilities that Toolkit can name." },
  { key = "timers.bigFontSize", pillar = "Timers", page = "Bars and text", requiresModule = "Timers", label = "Big Text Size", kind = "slider", min = 16, max = 48, step = 2, desc = "Text size of the boss big text." },
  { key = "timers.soonAt", pillar = "Timers", page = "Bars and text", requiresModule = "Timers", label = "Big Text Starts At (sec)", kind = "slider", min = 2, max = 10, step = 1, desc = "How many seconds before the ability the big text shows." },
  { key = "timers.warnings", pillar = "Timers", page = "Bars and text", requiresModule = "Timers", label = "Boss Warnings", kind = "toggle", desc = "Shows Blizzard's boss warnings as Toolkit text." },
  { key = "timers.warningFontSize", pillar = "Timers", page = "Bars and text", requiresModule = "Timers", label = "Warning Text Size", kind = "slider", min = 14, max = 44, step = 2, desc = "Text size of the boss warnings." },
  { key = "timers.victorySound", pillar = "Timers", page = "Module Status", requiresModule = "Timers", label = "Victory Sound", kind = "lsm_sound", none = true, desc = "Played when your raid kills a boss. Stays quiet with BigWigs or DBM." },
  { key = "timers.wipeSound", pillar = "Timers", page = "Module Status", requiresModule = "Timers", label = "Wipe Sound", kind = "lsm_sound", none = true, desc = "Played when your raid wipes on a boss. Stays quiet with BigWigs or DBM." },

  { key = "modules.Loot.enabled", pillar = "Loot", page = "Module Status", requiresModule = "Loot", label = "Enable Loot Council Module", kind = "toggle", desc = "Loot sessions, votes and awards in game. Use this or RCLootCouncil, not both." },
  { key = "loot.run", pillar = "Loot", page = "Module Status", requiresModule = "Loot", label = "Run Loot Council When I Lead Loot", kind = "toggle", desc = "While you are the loot leader, your addon rolls on every raid drop for the guild and asks everyone what they want. Leave it on, so loot carries on when group lead changes." },
  { key = "loot.announce", pillar = "Loot", page = "Module Status", requiresModule = "Loot", label = "Say Awards in Raid Chat", kind = "toggle", desc = "When you award a drop, everyone in the raid sees who gets it, also without the addon." },
  { key = "modules.Loot.muted", pillar = "Loot", page = "Module Status", requiresModule = "Loot", label = "Mute Loot Chimes", kind = "toggle", desc = "Silence loot roll popup and trade reminder chimes." },
}

local SCHEMA_KEYS = {}
for i = 1, #Profile.SCHEMA do
  SCHEMA_KEYS[Profile.SCHEMA[i].key] = true
end

local function valuesEqual(a, b)
  if type(a) ~= type(b) then
    return false
  end
  if type(a) ~= "table" then
    return a == b
  end
  for k, v in pairs(a) do
    if not valuesEqual(v, b[k]) then
      return false
    end
  end
  for k in pairs(b) do
    if a[k] == nil then
      return false
    end
  end
  return true
end

local function copyValue(v)
  if type(v) ~= "table" then
    return v
  end
  local out = {}
  for k, val in pairs(v) do
    out[k] = copyValue(val)
  end
  return out
end

local function convertAnchorToTopLeft(anchor, oldW, oldH)
  if type(anchor) ~= "table" or not anchor.point then
    return anchor
  end
  local pt = anchor.point
  if pt == "TOPLEFT" then
    return copyValue(anchor)
  end
  local x = tonumber(anchor.x) or 0
  local y = tonumber(anchor.y) or 0
  local relPoint = anchor.relPoint or pt
  if pt == "CENTER" then
    x = math.floor((x - oldW / 2) + 0.5)
    y = math.floor((y + oldH / 2) + 0.5)
  elseif pt == "LEFT" then
    y = math.floor((y + oldH / 2) + 0.5)
  elseif pt == "RIGHT" then
    x = math.floor((x - oldW) + 0.5)
    y = math.floor((y + oldH / 2) + 0.5)
  elseif pt == "TOP" then
    x = math.floor((x - oldW / 2) + 0.5)
  elseif pt == "TOPRIGHT" then
    x = math.floor((x - oldW) + 0.5)
  elseif pt == "BOTTOMLEFT" then
    y = math.floor((y + oldH) + 0.5)
  elseif pt == "BOTTOM" then
    x = math.floor((x - oldW / 2) + 0.5)
    y = math.floor((y + oldH) + 0.5)
  elseif pt == "BOTTOMRIGHT" then
    x = math.floor((x - oldW) + 0.5)
    y = math.floor((y + oldH) + 0.5)
  end
  return {
    point = "TOPLEFT",
    relPoint = relPoint,
    x = x,
    y = y,
  }
end

--- C14 / C23 / C26: One-time migration for legacy v1.9.192 saved settings per profile:
---   * `note.personalOnly = false` -> `note.viewMode = "all"`
---   * `anchors.reminders` (240x34) -> `anchors.remindersBars` as TOPLEFT, then deleted
---   * `anchors.raidNote` (saved w x h, or 280x210 default) -> TOPLEFT so collapse never jumps
local function migrateProfileLegacyFields(p)
  if type(p) ~= "table" then
    return
  end
  p.overrides = p.overrides or {}
  p.guildSnapshot = p.guildSnapshot or {}
  p.anchors = p.anchors or {}

  -- 0.2.10 called this default by its old name: the same sound, not a new guild choice.
  if p.guildSnapshot["audio.countdownEnd"] == "Toolkit: Target (low)" then
    p.guildSnapshot["audio.countdownEnd"] = Profile.DEFAULTS["audio.countdownEnd"]
  end

  -- Loot is on for everyone since 0.2.12: having it on is no longer a choice of your own.
  if not p._migratedLootOn then
    if p.overrides["modules.Loot.enabled"] == true then
      p.overrides["modules.Loot.enabled"], p.guildSnapshot["modules.Loot.enabled"] = nil, nil
    end
    p._migratedLootOn = true
  end

  if not p._migratedNoteViewMode then
    if p.overrides["note.personalOnly"] ~= nil and p.overrides["note.viewMode"] == nil then
      if p.overrides["note.personalOnly"] == false then
        p.overrides["note.viewMode"] = "all"
        p.guildSnapshot["note.viewMode"] = p.guildSnapshot["note.viewMode"] or Profile.DEFAULTS["note.viewMode"]
      end
      p.overrides["note.personalOnly"] = nil
      p.guildSnapshot["note.personalOnly"] = nil
    end
    p._migratedNoteViewMode = true
  end

  if not p._migratedRemindersAnchor then
    if type(p.anchors.reminders) == "table" then
      if p.anchors.remindersBars == nil then
        p.anchors.remindersBars = convertAnchorToTopLeft(p.anchors.reminders, 240, 34)
      end
      -- C26: Remove legacy key after migrating so Reset + Create Copy never resurrects it.
      p.anchors.reminders = nil
    end
    p._migratedRemindersAnchor = true
  end

  if not p._migratedNoteAnchor then
    if type(p.anchors.raidNote) == "table" and p.anchors.raidNote.point ~= "TOPLEFT" then
      local oldW = tonumber(p.overrides["note.width"]) or 280
      local oldH = tonumber(p.overrides["note.height"]) or 210
      p.anchors.raidNote = convertAnchorToTopLeft(p.anchors.raidNote, oldW, oldH)
    end
    p._migratedNoteAnchor = true
  end
end

-- Bumped whenever an effective setting can have changed, so per-frame code can
-- cache resolved settings instead of looking up dozens of them every tick.
local revision = 0

function Profile.GetRevision()
  return revision
end

local ACCOUNT_KEY = "core.specProfileSync"

-- The saved table whose profiles are up to date. Settings are read many times a
-- second, so the walk over every profile is not repeated; nil asks for it again.
local migratedDB = nil

local function ensureDB()
  if type(_G.RoomFortyDB) ~= "table" then
    _G.RoomFortyDB = {}
  end
  local db = _G.RoomFortyDB
  db.schemaVersion = db.schemaVersion or RF.SCHEMA_VERSION
  db.activeProfile = db.activeProfile or "Default"
  db.profiles = db.profiles or {}
  if not db.profiles[db.activeProfile] then
    db.profiles[db.activeProfile] = {
      overrides = {},
      guildSnapshot = {},
      anchors = {},
    }
    migratedDB = nil
  end
  db.specProfiles = db.specProfiles or {}
  if migratedDB ~= db then
    for _, prof in pairs(db.profiles) do
      migrateProfileLegacyFields(prof)
    end
    -- The spec switch is one per account: kept in a profile, switching profiles
    -- turned it off. Older saves carry it in the profiles; on anywhere means on.
    for _, prof in pairs(db.profiles) do
      local saved = prof.overrides and prof.overrides[ACCOUNT_KEY]
      if saved ~= nil then
        if saved == true or db.specProfileSync == nil then db.specProfileSync = saved == true end
        prof.overrides[ACCOUNT_KEY] = nil
        if prof.guildSnapshot then prof.guildSnapshot[ACCOUNT_KEY] = nil end
      end
    end
    -- One font became two: what was picked for everything stays on both.
    if not db.fontsSplit then
      db.fontsSplit = true
      for _, prof in pairs(db.profiles) do
        local picked = prof.overrides and prof.overrides["core.font"]
        if picked and prof.overrides["core.hudFont"] == nil then
          prof.overrides["core.hudFont"] = picked
        end
      end
    end
    migratedDB = db
  end
  db.livePush = db.livePush or {}
  db.personalReminders = db.personalReminders or {}
  db.lootAwards = db.lootAwards or {}
  db.lootSessions = db.lootSessions or {}
  db.lootOutbox = db.lootOutbox or {}
  if type(db.trackedVersionAddons) ~= "table" then
    db.trackedVersionAddons = { "BigWigs", "NorthernSkyRaidTools", "RCLootCouncil" }
  end
  return db
end

function Profile.Init()
  migratedDB = nil
  ensureDB()
  Profile.SyncGuildDefaults()
end

function Profile.GetDB()
  return ensureDB()
end

function Profile.GetActiveProfileName()
  return ensureDB().activeProfile
end

function Profile.GetActiveProfile()
  local db = ensureDB()
  local p = db.profiles[db.activeProfile]
  if not p then
    p = { overrides = {}, guildSnapshot = {}, anchors = {} }
    db.profiles[db.activeProfile] = p
    migratedDB = nil
  end
  p.overrides = p.overrides or {}
  p.guildSnapshot = p.guildSnapshot or {}
  p.anchors = p.anchors or {}
  return p
end

function Profile.ListProfiles()
  local db = ensureDB()
  local names = {}
  for k in pairs(db.profiles) do
    names[#names + 1] = k
  end
  table.sort(names)
  return names
end

function Profile.SelectProfile(name)
  if type(name) ~= "string" or name == "" then
    return
  end
  local db = ensureDB()
  if not db.profiles[name] then
    db.profiles[name] = { overrides = {}, guildSnapshot = {}, anchors = {} }
    migratedDB = nil
  end
  db.activeProfile = name
  Profile.SyncGuildDefaults()
  RF.FireCallback("PROFILE_CHANGED", name)
end

function Profile.CreateProfile(name, copyFromName)
  local trimmed = RF.Trim(name or "")
  if trimmed == "" then
    return false, "Profile name cannot be empty."
  end
  local db = ensureDB()
  if db.profiles[trimmed] then
    Profile.SelectProfile(trimmed)
    return true, trimmed
  end
  local src = copyFromName and db.profiles[copyFromName] or nil
  if src then
    db.profiles[trimmed] = {
      overrides = copyValue(src.overrides or {}),
      guildSnapshot = copyValue(src.guildSnapshot or {}),
      anchors = copyValue(src.anchors or {}),
      timerChoices = copyValue(src.timerChoices),
      _migratedNoteViewMode = true,
      _migratedRemindersAnchor = true,
      _migratedNoteAnchor = true,
      _migratedLootOn = true,
    }
  else
    db.profiles[trimmed] = {
      overrides = {},
      guildSnapshot = {},
      anchors = {},
      _migratedNoteViewMode = true,
      _migratedRemindersAnchor = true,
      _migratedNoteAnchor = true,
      _migratedLootOn = true,
    }
  end
  db.activeProfile = trimmed
  migratedDB = nil
  Profile.SyncGuildDefaults()
  RF.FireCallback("PROFILE_CHANGED", trimmed)
  return true, trimmed
end

function Profile.DeleteProfile(name)
  local db = ensureDB()
  if not name or not db.profiles[name] then
    return false, "Profile not found."
  end
  local names = Profile.ListProfiles()
  if #names <= 1 then
    return false, "Cannot delete the last remaining profile."
  end
  db.profiles[name] = nil
  -- C15: Prune any spec bindings pointing at the deleted profile so spec changes
  -- do not silently recreate an empty profile with the deleted name.
  if type(db.specProfiles) == "table" then
    for specId, mapped in pairs(db.specProfiles) do
      if mapped == name then
        db.specProfiles[specId] = nil
      end
    end
  end
  if db.activeProfile == name then
    local fallback = db.profiles["Default"] and "Default" or nil
    if not fallback then
      local remaining = {}
      for k in pairs(db.profiles) do
        remaining[#remaining + 1] = k
      end
      table.sort(remaining)
      fallback = remaining[1] or "Default"
    end
    db.activeProfile = fallback
    Profile.SyncGuildDefaults()
    RF.FireCallback("PROFILE_CHANGED", db.activeProfile)
  end
  return true
end

function Profile.ResetActiveProfileOverrides()
  revision = revision + 1
  local p = Profile.GetActiveProfile()
  p.overrides = {}
  p.guildSnapshot = {}
  migratedDB = nil
  RF.FireCallback("PROFILE_CHANGED", Profile.GetActiveProfileName())
end

function Profile.BindCurrentSpec(profileName)
  local db = ensureDB()
  local name = (type(profileName) == "string" and profileName ~= "") and profileName or db.activeProfile
  if not db.profiles[name] then
    db.profiles[name] = { overrides = {}, guildSnapshot = {}, anchors = {} }
    migratedDB = nil
  end
  local specId = RF.GetSpecInfo()
  if specId and not RF.IsSecret(specId) then
    db.specProfiles[specId] = name
    return specId, name
  end
  return nil, name
end

--- True when the active Data.lua bundle explicitly supplies a guild default for `key`.
function Profile.IsGuildSupplied(key)
  local data = RF.GetData()
  return type(data) == "table" and type(data.guildDefaults) == "table" and data.guildDefaults[key] ~= nil
end

--- Effective Guild Default for a key: Data.lua `guildDefaults[key]` if present,
--- otherwise built-in `Profile.DEFAULTS[key]`.
function Profile.GetGuildDefault(key)
  local data = RF.GetData()
  if data and type(data.guildDefaults) == "table" and data.guildDefaults[key] ~= nil then
    return data.guildDefaults[key]
  end
  return Profile.DEFAULTS[key]
end

--- Effective value: Personal Override when set, else Guild Default.
function Profile.Get(key)
  if key == ACCOUNT_KEY then
    local saved = ensureDB().specProfileSync
    if saved ~= nil then return saved end
    return Profile.GetGuildDefault(key)
  end
  local p = Profile.GetActiveProfile()
  if p.overrides[key] ~= nil then
    return p.overrides[key]
  end
  -- Keep note.personalOnly derived cleanly if user set note.viewMode.
  if key == "note.personalOnly" and p.overrides["note.viewMode"] ~= nil then
    return p.overrides["note.viewMode"] == "personal"
  end
  return Profile.GetGuildDefault(key)
end

--- Returns provenance state for a setting key:
---   "guild"    -> no personal override
---   "override" -> personal override active, guild default unchanged since override
---   "updated"  -> personal override active AND guild default changed since override
function Profile.GetProvenance(key)
  if key == ACCOUNT_KEY then
    return Profile.Get(key) == Profile.GetGuildDefault(key) and "guild" or "override"
  end
  local p = Profile.GetActiveProfile()
  if p.overrides[key] == nil then
    return "guild"
  end
  local currentGuild = Profile.GetGuildDefault(key)
  local snap = p.guildSnapshot[key]
  if snap ~= nil and not valuesEqual(snap, currentGuild) then
    return "updated"
  end
  return "override"
end

function Profile.SetOverride(key, value)
  revision = revision + 1
  if key == ACCOUNT_KEY then
    ensureDB().specProfileSync = value == true
    RF.FireCallback("SETTING_CHANGED", key, value)
    return
  end
  local p = Profile.GetActiveProfile()
  local guildVal = Profile.GetGuildDefault(key)
  if valuesEqual(value, guildVal) then
    p.overrides[key] = nil
    p.guildSnapshot[key] = nil
  else
    p.overrides[key] = copyValue(value)
    p.guildSnapshot[key] = copyValue(guildVal)
  end
  RF.FireCallback("SETTING_CHANGED", key, value)
end

-- ---- Settings with several choices (kind "multi") ----------------------------
-- Saved as the chosen ids with commas between: "raidMythic,raidHeroic".

function Profile.HasChoice(list, id)
  return type(list) == "string" and string.find("," .. list .. ",", "," .. id .. ",", 1, true) ~= nil
end

--- `list` with `id` switched, in the order of `options`.
function Profile.ToggleChoice(list, id, options)
  local out = {}
  for i = 1, #options do
    local one = options[i][1]
    if Profile.HasChoice(list, one) ~= (one == id) then out[#out + 1] = one end
  end
  return table.concat(out, ",")
end

--- The names of the chosen ones, or nil.
function Profile.ChoiceNames(list, options)
  local out = {}
  for i = 1, #options do
    if Profile.HasChoice(list, options[i][1]) then out[#out + 1] = options[i][2] end
  end
  return #out > 0 and table.concat(out, ", ") or nil
end

function Profile.ResetToGuildDefault(key)
  revision = revision + 1
  local p = Profile.GetActiveProfile()
  p.overrides[key] = nil
  p.guildSnapshot[key] = nil
  if key == ACCOUNT_KEY then ensureDB().specProfileSync = nil end
  local guildVal = Profile.GetGuildDefault(key)
  RF.FireCallback("SETTING_CHANGED", key, guildVal)
  return guildVal
end

--- Acknowledge a Guild Updated diff while keeping the personal override.
function Profile.AcknowledgeGuildUpdate(key)
  local p = Profile.GetActiveProfile()
  if p.overrides[key] ~= nil then
    p.guildSnapshot[key] = copyValue(Profile.GetGuildDefault(key))
    RF.FireCallback("SETTING_CHANGED", key, p.overrides[key])
  end
end

--- Called on login / profile switch / Data.lua reload: backfills missing
--- snapshots for existing overrides without pruning overrides that happen to
--- match the current guild default (C9: keeps player pinned if guild flips back).
function Profile.SyncGuildDefaults()
  revision = revision + 1
  local p = Profile.GetActiveProfile()
  for key in pairs(p.overrides) do
    local guildVal = Profile.GetGuildDefault(key)
    if p.guildSnapshot[key] == nil then
      p.guildSnapshot[key] = copyValue(guildVal)
    end
  end
end

function Profile.CountOverrides()
  local p = Profile.GetActiveProfile()
  local count = 0
  for key in pairs(p.overrides) do
    if SCHEMA_KEYS[key] then
      count = count + 1
    end
  end
  return count
end

function Profile.CountGuildUpdated()
  local p = Profile.GetActiveProfile()
  local count = 0
  for key in pairs(p.overrides) do
    if SCHEMA_KEYS[key] and Profile.GetProvenance(key) == "updated" then
      count = count + 1
    end
  end
  return count
end

--- Search & filter schema rows for the `/tk` Settings window.
function Profile.QuerySchema(opts)
  opts = opts or {}
  local query = string.lower(RF.Trim(opts.search or ""))
  local overridesOnly = opts.overridesOnly == true
  local pillar = opts.pillar
  local page = opts.page
  local out = {}
  for i = 1, #Profile.SCHEMA do
    local item = Profile.SCHEMA[i]
    local ok = true
    if pillar and query == "" and not overridesOnly and item.pillar ~= pillar then
      ok = false
    end
    if page and query == "" and not overridesOnly and item.page ~= page then
      ok = false
    end
    if ok and overridesOnly and Profile.GetProvenance(item.key) == "guild" then
      ok = false
    end
    if ok and query ~= "" then
      local hay = string.lower(item.label .. " " .. item.desc .. " " .. item.pillar .. " " .. item.page .. " " .. item.key)
      if not string.find(hay, query, 1, true) then
        ok = false
      end
    end
    if ok then
      out[#out + 1] = item
    end
  end
  return out
end

-- Anchor storage helpers for `/tk unlock` Mover & Preview Mode.
function Profile.GetAnchor(anchorKey, defaultAnchor)
  local p = Profile.GetActiveProfile()
  local saved = p.anchors[anchorKey]
  if type(saved) == "table" and saved.point then
    return saved
  end
  return defaultAnchor
end

function Profile.SetAnchor(anchorKey, point, relPoint, x, y)
  local p = Profile.GetActiveProfile()
  p.anchors[anchorKey] = {
    point = point or "CENTER",
    relPoint = relPoint or point or "CENTER",
    x = math.floor((x or 0) + 0.5),
    y = math.floor((y or 0) + 0.5),
  }
  RF.FireCallback("ANCHOR_CHANGED", anchorKey, p.anchors[anchorKey])
end

function Profile.ResetAnchor(anchorKey)
  local p = Profile.GetActiveProfile()
  p.anchors[anchorKey] = nil
  RF.FireCallback("ANCHOR_CHANGED", anchorKey, nil)
end

return Profile
