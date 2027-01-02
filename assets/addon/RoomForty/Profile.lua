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
  ["core.font"] = "Outfit",
  ["core.hudFont"] = "Outfit",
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
  ["modules.Auras.enabled"] = false,

  -- Debuffs and defensives (RoomForty_Auras)
  ["auras.where"] = "raid", -- "raid" | "instances" | "everywhere"
  ["auras.dispelColors"] = true,
  ["auras.swipe"] = true,
  ["auras.mine"] = true,
  ["auras.mineWhich"] = "all", -- "all" | "boss" | "dispel"
  ["auras.mineStyle"] = "icons", -- "icons" | "bars"
  ["auras.mineSize"] = 36,
  ["auras.mineBarWidth"] = 200,
  ["auras.mineMax"] = 6,
  ["auras.mineGrow"] = "RIGHT",
  ["auras.mineSpacing"] = 4,
  ["auras.mineTextSize"] = 14,
  ["auras.cotank"] = true,
  ["auras.cotankWhich"] = "boss", -- "all" | "boss" | "dispel"
  ["auras.cotankStyle"] = "icons", -- "icons" | "bars"
  ["auras.cotankSize"] = 30,
  ["auras.cotankBarWidth"] = 200,
  ["auras.cotankMax"] = 6,
  ["auras.cotankGrow"] = "RIGHT",
  ["auras.cotankSpacing"] = 4,
  ["auras.cotankTextSize"] = 14,
  ["auras.defensives"] = true,
  ["auras.defensivesStyle"] = "icons", -- "icons" | "bars"
  ["auras.defensivesSize"] = 32,
  ["auras.defensivesBarWidth"] = 200,
  ["auras.defensivesMax"] = 6,
  ["auras.defensivesGrow"] = "RIGHT",
  ["auras.defensivesSpacing"] = 4,
  ["auras.defensivesTextSize"] = 14,
  ["auras.glow"] = false,
  ["auras.glowWidth"] = 3,
  ["auras.overview"] = false,
  ["auras.healWho"] = "healers", -- "healers" | "everyone": who sees the two above
  ["auras.overviewWhich"] = "boss", -- "all" | "boss" | "dispel"
  ["auras.overviewEmpty"] = "dim", -- "dim" | "hidden": a raider without a debuff
  ["auras.overviewColumns"] = 2,
  ["auras.overviewSize"] = 20,
  ["auras.overviewBarWidth"] = 112,
  ["auras.overviewSpacing"] = 2,
  ["auras.overviewTextSize"] = 12,
  ["auras.guildSounds"] = true,
  ["auras.mutedSounds"] = "", -- rule ids with commas between
  ["auras.pictures"] = true,
  ["auras.hiddenPictures"] = "", -- rule ids with commas between
  ["auras.picTextSize"] = 32,
  ["auras.picRingSize"] = 96,
  ["auras.picIconSize"] = 44,
  ["auras.picBarSize"] = 24,
  ["auras.picBarWidth"] = 220,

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

  -- Reminder display defaults + independent display groups (Move on screen)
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
  ["qol.pace"] = false,
  ["qol.paceWith"] = "kill", -- "kill" (our last one) | "best" (our best pull)
  ["qol.paceWidth"] = 220,
  ["qol.paceHeight"] = 20,
  ["qol.paceFontSize"] = 13,
  ["qol.autoCombatLog"] = true,
  ["qol.combatLogIn"] = "raidMythic,raidHeroic",
  ["qol.combatLogChat"] = true,
}

-- The pages of `/tk`, in the order of its menu. A setting stands in exactly one of
-- them, so it is found in one place only.
--   section  the menu heading a page stands under
--   master   the feature's own switch: in the page's header, and "Off" in the menu
--   cards    Overview only: the main switches it draws as cards
--   actions  buttons on top: a callback to fire, or a command of `Settings.ACTIONS`
--   old      names from before 0.2.13, for the search
Profile.PAGES = {
  { id = "overview", label = "Overview", icon = "home", intro = "What is on, and what you need before a raid.",
    cards = { -- `off`: who does it instead
      { "modules.Reminders.enabled", icon = "bell", text = "Your calls from the plan" },
      { "note.enabled", icon = "note", text = "Assignments as a list" },
      { "modules.Timers.enabled", icon = "clock", text = "Bars, big text and warnings", off = "Off: BigWigs or DBM does this" },
      { "modules.Auras.enabled", icon = "shield", text = "Debuffs and defensives", off = "Off: BigWigs or NSRT can do this" },
      { "modules.Loot.enabled", icon = "chest", text = "Answers, votes and awards", off = "Off: you press Pass yourself" },
      { "audio.enabled", icon = "sound", text = "Everything you hear from us" },
      { "modules.QoL.enabled", icon = "wrench", text = "Invites, notices, repairs, counters" },
    },
    groups = {
      { "What is on", {
        { key = "modules.QoL.enabled", requiresModule = "QoL", label = "Group and comfort tools", kind = "toggle", old = "Enable Quality of Life Module", desc = "Invites, group notices, the combat log, repairs, tooltips and fight counters." },
      } },
    } },

  { id = "reminders", section = "In the fight", label = "Reminders", icon = "bell", old = "Combat Displays", intro = "Your calls from the plan, shown and spoken in time.",
    master = { key = "modules.Reminders.enabled", kind = "toggle", old = "Enable Reminders Module", desc = "Your calls from the plan." },
    groups = {
      { "Look", {
        { key = "reminders.displayMode", label = "Style", kind = "select", old = "Default Display Style", options = { { "icontext", "Big text with icon" }, { "text", "Big text" }, { "bar", "Bars" }, { "icon", "Icons" }, { "circle", "Circles" } }, desc = "For lines that don't have their own." },
        { key = "reminders.lookahead", label = "Show ahead (seconds)", kind = "slider", min = 3, max = 30, step = 1, old = "Lookahead Window (sec)", desc = "How early a reminder appears." },
        { key = "reminders.maxVisible", label = "At most at once", kind = "slider", min = 2, max = 12, step = 1, old = "Max Simultaneous Reminders", desc = "The rest wait their turn." },
        { key = "reminders.decimalsThreshold", label = "Tenths below (seconds)", kind = "slider", min = 0, max = 10, step = 1, old = "Decimal Threshold (sec)", desc = "Shows tenths of a second when less than this is left." },
        { key = "reminders.iconGlow", label = "Highlight the last 3 seconds", kind = "toggle", old = "Urgent Highlight (<3s)", desc = "The reminder turns amber, then red." },
      } },
      { "Bars", {
        { key = "reminders.growth", label = "New bars go", kind = "select", old = "Bar Stack Direction", options = { { "DOWN", "Down" }, { "UP", "Up" } }, desc = "From the first bar." },
        { key = "reminders.barWidth", label = "Bar width", kind = "slider", min = 160, max = 420, step = 4, old = "Bar Width (px)", desc = "" },
        { key = "reminders.barHeight", label = "Bar height", kind = "slider", min = 18, max = 44, step = 2, old = "Bar Height (px)", desc = "" },
        { key = "reminders.fontSize", label = "Bar text size", kind = "slider", min = 10, max = 22, step = 1, old = "Bar Font Size", desc = "The name and the numbers on a bar." },
        { key = "reminders.barTwoLine", label = "Two lines for long names", kind = "toggle", old = "Allow 2-Line Bar Labels", desc = "Off cuts them short." },
      } },
      { "Icons and circles", {
        { key = "reminders.iconSize", label = "Icon size", kind = "slider", min = 28, max = 76, step = 2, old = "Icon Size (px)", desc = "" },
        { key = "reminders.circleSize", label = "Circle size", kind = "slider", min = 32, max = 80, step = 2, old = "Circle Size (px)", desc = "" },
      } },
      { "More", {
        { key = "reminders.showShared", label = "Show other raiders' cooldowns", kind = "toggle", old = "Show Teammates' Cooldowns", desc = "On screen only, never spoken." },
        { key = "reminders.glowUnits", label = "Light up raid frames", kind = "toggle", old = "Glow Target Raid Frames", desc = "Of the people named in a reminder, for example who gets your external." },
        { key = "modules.Reminders.muted", label = "No sound for reminders", kind = "toggle", old = "Mute Reminders Audio", desc = "They still show." },
      } },
    } },

  { id = "note", section = "In the fight", label = "Raid note", icon = "note", old = "Static Raid Note", intro = "The boss's assignments as a list on your screen.",
    master = { key = "note.enabled", kind = "toggle", old = "Enable On-Screen Raid Note", desc = "The boss's assignments as a list." },
    groups = {
      { "What it shows", {
        { key = "note.viewMode", label = "Lines", kind = "select", old = "Note View Mode", options = { { "personal", "Only mine" }, { "all", "Everyone's" }, { "text", "Written note" } }, desc = "Your own lines, the whole raid's, or the note someone wrote." },
        { key = "note.dynamicCountdown", label = "Count down in the fight", kind = "toggle", old = "Live Combat Countdowns", desc = "Seconds left in place of fixed times." },
        { key = "note.hidePassed", label = "Hide lines that are done", kind = "toggle", old = "Auto-Hide Passed Rows", desc = "The next ones stay on top." },
      } },
      { "Look", {
        { key = "note.fontSize", label = "Text size", kind = "slider", min = 9, max = 18, step = 1, old = "Note Font Size", desc = "" },
        { key = "note.showOutsideRaid", label = "Also show outside a raid", kind = "toggle", old = "Show Outside of Raid", desc = "For setting it up in town." },
      } },
    } },

  { id = "timeline", section = "In the fight", label = "Timeline", icon = "timeline", intro = "The boss, your cooldowns and your reminders on one line of time. It opens in a window of its own.",
    actions = { { "timeline", main = true }, { "timelineTest" } }, groups = {} },

  { id = "timers", section = "In the fight", label = "Boss timers", icon = "clock", old = "Bars and text Module Status", requiresModule = "Timers", intro = "Our own bars, big text and warnings for bosses. While this is off, BigWigs or DBM does it.",
    master = { key = "modules.Timers.enabled", kind = "toggle", old = "Enable Boss Timers Module", desc = "Bars, big text, warnings and sounds for bosses. Off, BigWigs or DBM does this." },
    groups = {
      { "Bosses and abilities", {
        { key = "timers.bosses", label = "What each ability does", kind = "button", button = "Bosses and abilities", event = "TIMERS_CHOICES", old = "Boss Abilities", desc = "Bar, big text, message, color and sounds, for each boss ability." },
      } },
      { "Timers", {
        { key = "timers.hideBlizzard", label = "Hide Blizzard's boss displays", kind = "toggle", desc = "Its timeline and warnings, since ours show them. Stays off with BigWigs or DBM." },
        { key = "timers.useLearned", label = "Use what the Toolkit learned", kind = "toggle", old = "Use Learned Timers", desc = "Names timers and follows phases from past pulls, when it is sure." },
        { key = "timers.estimates", label = "Estimate when Blizzard sends none", kind = "toggle", old = "Estimate Timers", desc = "From a saved pull. Marked, and silent." },
        { key = "timers.collect", label = "Save how long timers were", kind = "toggle", old = "Collect Timer Lengths", desc = "No names, no sound. The Toolkit learns boss timers from it, also with BigWigs or DBM and with boss timers off." },
        { key = "timers.pullCount", label = "Count the pull aloud", kind = "toggle", desc = "Quiet with BigWigs or DBM." },
        { key = "modules.Timers.muted", label = "No sound for boss timers", kind = "toggle", old = "Mute Boss Timers Audio", desc = "No sounds and no spoken numbers. The bars stay." },
      } },
      { "Bars", {
        { key = "timers.barGrowth", label = "Order", kind = "select", old = "Bar Order", options = { { "UP", "Soonest at the bottom" }, { "DOWN", "Soonest at the top" } }, desc = "Which end the next ability is on." },
        { key = "timers.maxBars", label = "At most", kind = "slider", min = 2, max = 15, step = 1, old = "Max Boss Bars", desc = "Only the soonest abilities get a bar." },
        { key = "timers.barWidth", label = "Boss bar width", kind = "slider", min = 160, max = 420, step = 4, old = "Boss Bar Width (px)", desc = "" },
        { key = "timers.barHeight", label = "Boss bar height", kind = "slider", min = 16, max = 40, step = 2, old = "Boss Bar Height (px)", desc = "" },
        { key = "timers.barSpacing", label = "Space between bars", kind = "slider", min = 0, max = 16, step = 2, old = "Boss Bar Spacing (px)", desc = "" },
        { key = "timers.barFontSize", label = "Boss bar text size", kind = "slider", min = 9, max = 22, step = 1, old = "Boss Bar Font Size", desc = "" },
        { key = "timers.decimalsThreshold", label = "Tenths below (seconds)", kind = "slider", min = 0, max = 10, step = 1, old = "Tenths Below (sec)", desc = "Shows tenths of a second when less than this is left." },
        { key = "timers.roleIcons", label = "Role marks", kind = "toggle", old = "Role Marks on Bars", desc = "Blizzard's tank, healer, damage and effect marks next to the name." },
      } },
      { "Big text and warnings", {
        { key = "timers.big", label = "Big text", kind = "toggle", old = "Boss Big Text", desc = "The last seconds of the worst abilities and the ones you pick. All of them if Blizzard's displays show too. With BigWigs or DBM, only picked ones we can name." },
        { key = "timers.soonAt", label = "Big text starts at (seconds)", kind = "slider", min = 2, max = 10, step = 1, old = "Big Text Starts At (sec)", desc = "This long before the ability." },
        { key = "timers.bigFontSize", label = "Big text size", kind = "slider", min = 16, max = 48, step = 2, desc = "" },
        { key = "timers.warnings", label = "Boss warnings", kind = "toggle", desc = "Blizzard's boss warnings as our text." },
        { key = "timers.warningFontSize", label = "Warning text size", kind = "slider", min = 14, max = 44, step = 2, desc = "" },
      } },
      { "After the pull", {
        { key = "timers.resultLines", label = "Say how the pull went", kind = "toggle", old = "Kill and Wipe Lines", desc = "A line in your chat after a kill or wipe. Quiet with BigWigs or DBM." },
        { key = "timers.victorySound", label = "Sound for a kill", kind = "lsm_sound", none = true, old = "Victory Sound", desc = "Quiet with BigWigs or DBM." },
        { key = "timers.wipeSound", label = "Sound for a wipe", kind = "lsm_sound", none = true, old = "Wipe Sound", desc = "Quiet with BigWigs or DBM." },
      } },
    } },

  { id = "auras", section = "In the fight", label = "Auras", icon = "shield", requiresModule = "Auras", intro = "Debuffs, defensives, and the guild's sounds and pictures. While this is off, BigWigs or NSRT can do it.",
    master = { key = "modules.Auras.enabled", kind = "toggle", desc = "Debuffs on you and your co-tank, defensives on you, and the guild's sounds and pictures." },
    groups = {
      { "Where and how", {
        { key = "auras.where", label = "Show them in", kind = "select", options = { { "raid", "Raids" }, { "instances", "Dungeons and raids" }, { "everywhere", "Everywhere" } }, desc = "" },
        { key = "auras.dispelColors", label = "Color borders by dispel type", kind = "toggle", desc = "For debuffs." },
        { key = "auras.swipe", label = "Swipe over the icon", kind = "toggle", desc = "" },
      } },
      { "Debuffs on me", {
        { key = "auras.mine", label = "Show debuffs on me", kind = "toggle", desc = "" },
        { key = "auras.mineWhich", label = "Which debuffs on me", kind = "select", options = { { "all", "All" }, { "boss", "Boss and role ones" }, { "dispel", "Ones the raid can dispel" } }, desc = "Debuffs that players or their pets put on you are left out, also with All." },
        { key = "auras.mineStyle", label = "Debuffs on me: style", kind = "select", options = { { "icons", "Icons" }, { "bars", "Bars" } }, desc = "" },
        { key = "auras.mineGrow", label = "Debuffs on me: new ones go", kind = "select", options = { { "RIGHT", "Right" }, { "LEFT", "Left" }, { "DOWN", "Down" }, { "UP", "Up" } }, desc = "" },
        { key = "auras.mineSize", label = "Debuffs on me: size", kind = "slider", min = 16, max = 72, step = 2, desc = "The icon, or the height of a bar." },
        { key = "auras.mineBarWidth", label = "Debuffs on me: bar width", kind = "slider", min = 100, max = 400, step = 4, desc = "" },
        { key = "auras.mineMax", label = "Debuffs on me: at most", kind = "slider", min = 1, max = 10, step = 1, desc = "" },
        { key = "auras.mineSpacing", label = "Debuffs on me: space between", kind = "slider", min = 0, max = 20, step = 1, desc = "" },
        { key = "auras.mineTextSize", label = "Debuffs on me: text size", kind = "slider", min = 8, max = 32, step = 1, desc = "" },
      } },
      { "Debuffs on my co-tank", {
        { key = "auras.cotank", label = "Show debuffs on my co-tank", kind = "toggle", desc = "Only while you tank in a raid with another tank." },
        { key = "auras.cotankWhich", label = "Which debuffs on my co-tank", kind = "select", options = { { "all", "All" }, { "boss", "Boss and role ones" }, { "dispel", "Ones the raid can dispel" } }, desc = "Debuffs that players or their pets put on your co-tank are left out, also with All." },
        { key = "auras.cotankStyle", label = "Co-tank: style", kind = "select", options = { { "icons", "Icons" }, { "bars", "Bars" } }, desc = "" },
        { key = "auras.cotankGrow", label = "Co-tank: new ones go", kind = "select", options = { { "RIGHT", "Right" }, { "LEFT", "Left" }, { "DOWN", "Down" }, { "UP", "Up" } }, desc = "" },
        { key = "auras.cotankSize", label = "Co-tank: size", kind = "slider", min = 16, max = 72, step = 2, desc = "The icon, or the height of a bar." },
        { key = "auras.cotankBarWidth", label = "Co-tank: bar width", kind = "slider", min = 100, max = 400, step = 4, desc = "" },
        { key = "auras.cotankMax", label = "Co-tank: at most", kind = "slider", min = 1, max = 10, step = 1, desc = "" },
        { key = "auras.cotankSpacing", label = "Co-tank: space between", kind = "slider", min = 0, max = 20, step = 1, desc = "" },
        { key = "auras.cotankTextSize", label = "Co-tank: text size", kind = "slider", min = 8, max = 32, step = 1, desc = "" },
      } },
      { "Defensives on me", {
        { key = "auras.defensives", label = "Show defensives on me", kind = "toggle", desc = "" },
        { key = "auras.defensivesStyle", label = "Defensives: style", kind = "select", options = { { "icons", "Icons" }, { "bars", "Bars" } }, desc = "" },
        { key = "auras.defensivesGrow", label = "Defensives: new ones go", kind = "select", options = { { "RIGHT", "Right" }, { "LEFT", "Left" }, { "DOWN", "Down" }, { "UP", "Up" } }, desc = "" },
        { key = "auras.defensivesSize", label = "Defensives: size", kind = "slider", min = 16, max = 72, step = 2, desc = "The icon, or the height of a bar." },
        { key = "auras.defensivesBarWidth", label = "Defensives: bar width", kind = "slider", min = 100, max = 400, step = 4, desc = "" },
        { key = "auras.defensivesMax", label = "Defensives: at most of each kind", kind = "slider", min = 1, max = 10, step = 1, desc = "" },
        { key = "auras.defensivesSpacing", label = "Defensives: space between", kind = "slider", min = 0, max = 20, step = 1, desc = "" },
        { key = "auras.defensivesTextSize", label = "Defensives: text size", kind = "slider", min = 8, max = 32, step = 1, desc = "" },
      } },
      { "For healers", {
        { key = "auras.glow", label = "Glow on raid frames", kind = "toggle", desc = "Of everyone with a debuff you can dispel, in the color of its type. Room for 27 people, or 25 with guild pictures on you and your co-tank: in a bigger raid, the last raid groups get none. Move on screen shows it only while your own raid frame is visible." },
        { key = "auras.overview", label = "Show debuffs of the raid", kind = "toggle", desc = "A row for each raider, with their debuff as a bar. In a fight nobody changes place. Room for 27 people, as above." },
        { key = "auras.healWho", label = "Who sees these two", kind = "select", options = { { "healers", "Healers" }, { "everyone", "Everyone" } }, desc = "Healers: only while you are in a healer spec." },
        { key = "auras.glowWidth", label = "Glow: thickness", kind = "slider", min = 1, max = 8, step = 1, desc = "" },
        { key = "auras.overviewWhich", label = "Which debuffs of the raid", kind = "select", options = { { "all", "All" }, { "boss", "Boss and role ones" }, { "dispel", "Ones the raid can dispel" } }, desc = "One for each raider, the one that ends first. Debuffs from players or their pets are left out." },
        { key = "auras.overviewEmpty", label = "Raiders without a debuff", kind = "select", options = { { "dim", "Dimmed" }, { "hidden", "Hidden" } }, desc = "Hidden ones keep their place." },
        { key = "auras.overviewColumns", label = "Raid: columns", kind = "slider", min = 1, max = 5, step = 1, desc = "" },
        { key = "auras.overviewSize", label = "Raid: height of a row", kind = "slider", min = 16, max = 40, step = 1, desc = "" },
        { key = "auras.overviewBarWidth", label = "Raid: width of a row", kind = "slider", min = 100, max = 400, step = 4, desc = "" },
        { key = "auras.overviewSpacing", label = "Raid: space between", kind = "slider", min = 0, max = 20, step = 1, desc = "" },
        { key = "auras.overviewTextSize", label = "Raid: text size", kind = "slider", min = 8, max = 32, step = 1, desc = "" },
      } },
      { "From the guild", {
        { key = "auras.guildSounds", label = "Guild sounds", kind = "toggle", desc = "The game plays a sound for the boss debuffs the officers picked. Mute single ones below." },
        { key = "auras.pictures", label = "Guild pictures", kind = "toggle", desc = "An icon, bar, big text or ring for the debuffs the officers picked, or a glow on raid frames. They can also show for a similar debuff. On raid frames there is room for 3 or 4 on one boss, less the two for healers. In a raid at most 27 people get a glow, or 25 with guild pictures on you and your co-tank. Hide single ones below." },
        { key = "auras.picTextSize", label = "Guild big text: size", kind = "slider", min = 16, max = 72, step = 2, desc = "" },
        { key = "auras.picRingSize", label = "Guild rings: size", kind = "slider", min = 48, max = 240, step = 4, desc = "" },
        { key = "auras.picIconSize", label = "Guild icons: size", kind = "slider", min = 24, max = 72, step = 2, desc = "" },
        { key = "auras.picBarSize", label = "Guild bars: height", kind = "slider", min = 16, max = 48, step = 2, desc = "" },
        { key = "auras.picBarWidth", label = "Guild bars: width", kind = "slider", min = 100, max = 400, step = 4, desc = "" },
      } },
    } },

  { id = "loot", section = "In the fight", label = "Loot council", icon = "chest", old = "Module Status", requiresModule = "Loot", intro = "Answers, votes and awards in the game. Use it or RCLootCouncil, not both.",
    master = { key = "modules.Loot.enabled", kind = "toggle", old = "Enable Loot Council Module", desc = "Answers, votes and awards in the game. Use this or RCLootCouncil, not both." },
    actions = { { "lootTest", main = true }, { "lootTrades" }, { "lootBags" } },
    groups = {
      { "Loot council", {
        { key = "loot.run", label = "Run it when I lead loot", kind = "toggle", old = "Run Loot Council When I Lead Loot", desc = "Your addon rolls on every raid drop for the guild and asks everyone what they want. Leave it on, so loot carries on when the lead changes." },
        { key = "loot.announce", label = "Say awards in raid chat", kind = "toggle", old = "Say Awards in Raid Chat", desc = "When you award a drop, everyone in the raid sees who gets it, also without the addon." },
        { key = "modules.Loot.muted", label = "No sound for loot", kind = "toggle", old = "Mute Loot Chimes", desc = "For the loot popup and the trade reminder." },
      } },
    } },

  { id = "ready", section = "With the group", label = "Ready check", icon = "check", old = "Profiles & Ready Check", intro = "What you see when someone asks if the raid is ready.",
    groups = {
      { "On a ready check", {
        { key = "core.readyCheckBar", label = "My flask, food and buffs", kind = "toggle", old = "Personal Ready Check Bar", desc = "A small bar with what is missing." },
        { key = "core.readyCheckGatewayCheck", label = "Also check the gateway shard", kind = "toggle", old = "Check Gateway Control Shard", desc = "Turn it off if you use the shard through BindPad or another macro addon." },
        { key = "reminders.readyCheckAssignments", label = "My jobs for this boss", kind = "toggle", old = "Assignments on Ready Check", desc = "From the plan." },
      } },
      { "Breaks", {
        { key = "core.breakBar", label = "Break timer", kind = "toggle", old = "Break Timer Bar", desc = "Also for breaks from BigWigs or DBM. Says when the break is over." },
      } },
    } },

  { id = "share", section = "With the group", label = "Share the plan", icon = "share", old = "Live Push & Paste", intro = "For the raid leader and assistants. Raiders get it without doing anything.",
    actions = { { "push", main = true }, { "paste" }, { "clearPush" }, { "clearPaste" } },
    groups = {
      { "By itself", {
        { key = "reminders.autoPushOnReadyCheck", label = "Send plans on every ready check", kind = "toggle", old = "Officer: Auto-Share Plan on Ready Check", desc = "Only new ones. Assistants send just the loaded boss." },
      } },
    } },

  { id = "invites", section = "With the group", label = "Invites", icon = "invite", old = "Raid Group Tools", requiresModule = "QoL", intro = "Fill the raid without typing names.",
    groups = {
      { "When someone whispers", {
        { key = "qol.autoInviteEnabled", label = "Invite them", kind = "toggle", old = "Auto-Invite on Whisper", desc = "For in-game and Battle.net whispers with one of your words." },
        { key = "qol.inviteKeywords", label = "Words that count", kind = "text", placeholder = "inv, invite, 123", old = "Invite Keywords", desc = "Put commas between them." },
        { key = "qol.inviteGuildOnly", label = "Only guild members", kind = "toggle", old = "Guild Members Only", desc = "And Battle.net friends who are in the guild." },
        { key = "qol.autoConvertRaid", label = "Turn the party into a raid", kind = "toggle", old = "Auto-Convert Party to Raid", desc = "When the party is full." },
      } },
      { "For me", {
        { key = "qol.autoAcceptGuildInvites", label = "Accept invites from the guild", kind = "toggle", old = "Auto-Accept Guild Invites", desc = "Never in a fight." },
      } },
      { "When I lead", {
        { key = "qol.autoPromoteOfficers", label = "Make officers assistants", kind = "toggle", old = "Auto-Promote Guild Officers", desc = "" },
        { key = "qol.officerRankIndex", label = "Officers are rank", kind = "slider", min = 1, max = 10, step = 1, old = "Officer Rank Threshold", desc = "And everyone above. 1 is the guild master." },
        { key = "qol.alwaysPromote", label = "Always these people", kind = "text", placeholder = "Name1, Name2", old = "Always Promote Names", desc = "Put commas between them, and add -Realm if it isn't yours." },
      } },
    } },

  { id = "drops", section = "With the group", label = "Group notices", icon = "feast", old = "Consumables & Tooltips", requiresModule = "QoL", intro = "A line on screen when someone puts down a feast, soulwell or cauldron.",
    master = { key = "qol.consumablesEnabled", kind = "toggle", old = "Consumable Drop Notices", desc = "When someone puts down a feast, soulwell or cauldron." },
    groups = {
      { "Tell me about", {
        { key = "qol.consumableSoulwell", label = "Soulwells", kind = "toggle", old = "Soulwell Notices", desc = "" },
        { key = "qol.consumableFeast", label = "Feasts", kind = "toggle", old = "Feast Notices", desc = "" },
        { key = "qol.consumableCauldron", label = "Cauldrons", kind = "toggle", old = "Cauldron Notices", desc = "Flasks and potions." },
        { key = "qol.consumableRepair", label = "Repair bots", kind = "toggle", old = "Repair Bot Notices", desc = "" },
      } },
      { "How", {
        { key = "qol.consumableTts", label = "Say it aloud", kind = "toggle", old = "Speak Consumable Notices", desc = "" },
        { key = "qol.consumableDuration", label = "Stays for (seconds)", kind = "slider", min = 2, max = 15, step = 1, old = "Notice Duration (sec)", desc = "" },
        { key = "qol.consumableFontSize", label = "Notice text size", kind = "slider", min = 14, max = 40, step = 2, old = "Notice Font Size", desc = "" },
      } },
    } },

  { id = "version", section = "With the group", label = "Version check", icon = "shield", intro = "Who has the addon, the plan and loot, in your group right now.",
    groups = {} },

  { id = "fight", section = "Just for me", label = "Fight counters", icon = "heart", old = "Repair & Fight Tools", requiresModule = "QoL", intro = "Battle resses left, how long the fight lasts, and if we're ahead of our last kill.",
    groups = {
      { "Battle res", {
        { key = "qol.battleRes", label = "Show battle resses left", kind = "toggle", old = "Battle Res Tracker", desc = "And the time to the next one, in raid boss fights and Mythic+." },
        { key = "qol.battleResSize", label = "Battle res icon size", kind = "slider", min = 20, max = 72, step = 2, desc = "" },
        { key = "qol.battleResFontSize", label = "Battle res text size", kind = "slider", min = 10, max = 32, step = 1, desc = "" },
        { key = "qol.battleResTextSide", label = "Its time goes", kind = "select", old = "Battle Res Text Side", options = { { "RIGHT", "Right of the icon" }, { "LEFT", "Left of it" }, { "TOP", "Above it" }, { "BOTTOM", "Below it" } }, desc = "" },
      } },
      { "Fight timer", {
        { key = "qol.combatTimer", label = "Show how long the fight lasts", kind = "toggle", old = "Combat Timer", desc = "" },
        { key = "qol.combatTimerBossOnly", label = "Only in boss fights", kind = "toggle", old = "Timer: Boss Fights Only", desc = "Not for trash or a target dummy." },
        { key = "qol.combatTimerTenths", label = "Show tenths", kind = "toggle", old = "Timer: Show Tenths", desc = "" },
        { key = "qol.combatTimerHold", label = "Leave the final time up", kind = "toggle", old = "Timer: Keep the Last Time", desc = "For 5 seconds." },
        { key = "qol.combatTimerSize", label = "Fight timer icon size", kind = "slider", min = 20, max = 72, step = 2, old = "Timer Icon Size", desc = "" },
        { key = "qol.combatTimerFontSize", label = "Fight timer text size", kind = "slider", min = 10, max = 32, step = 1, old = "Timer Text Size", desc = "" },
        { key = "qol.combatTimerTextSide", label = "Its time goes", kind = "select", old = "Timer Text Side", options = { { "RIGHT", "Right of the icon" }, { "LEFT", "Left of it" }, { "TOP", "Above it" }, { "BOTTOM", "Below it" } }, desc = "" },
      } },
      { "Pace", {
        { key = "qol.pace", label = "Show if we're ahead of our last kill", kind = "toggle", desc = "A bar with the boss's health against the same second of that kill. Over half full: we're ahead. Only for fights with one boss." },
        { key = "qol.paceWith", label = "Compare with", kind = "select", options = { { "kill", "Our last kill" }, { "best", "Our best pull" } }, desc = "If we don't have that one yet, the other." },
        { key = "qol.paceWidth", label = "Pace bar width", kind = "slider", min = 140, max = 420, step = 4, desc = "" },
        { key = "qol.paceHeight", label = "Pace bar height", kind = "slider", min = 14, max = 40, step = 1, desc = "" },
        { key = "qol.paceFontSize", label = "Pace text size", kind = "slider", min = 10, max = 24, step = 1, desc = "" },
      } },
    } },

  { id = "repair", section = "Just for me", label = "Repairs and tooltips", icon = "wrench", old = "Repair & Fight Tools Consumables & Tooltips", requiresModule = "QoL", intro = "Small things you don't have to do by hand.",
    groups = {
      { "At a vendor", {
        { key = "qol.autoRepair", label = "Repair my gear", kind = "toggle", old = "Repair Gear at Vendors", desc = "Chat says what it cost and, when it's certain, who paid. Hold Shift while you open the vendor to skip it." },
        { key = "qol.repairGuildBank", label = "Pay from the guild bank", kind = "toggle", old = "Use Guild Bank for Repairs", desc = "If your rank may and it covers the cost, else with your own gold." },
      } },
      { "Tooltips", {
        { key = "qol.tooltipIds", label = "Show spell and item IDs", kind = "toggle", old = "Show IDs in Tooltips", desc = "" },
      } },
    } },

  { id = "combatlog", section = "Just for me", label = "Combat log", icon = "log", requiresModule = "QoL", intro = "The game's log, on by itself where you choose. The Toolkit needs it for logs and recordings.",
    master = { key = "qol.autoCombatLog", kind = "toggle", old = "Record the Combat Log", desc = "On by itself where you choose, off when you leave." },
    groups = {
      { "Combat log", {
        { key = "qol.combatLogIn", label = "Record in", kind = "multi", none = "Nowhere", options = {
          { "raidMythic", "Mythic Raid" }, { "raidHeroic", "Heroic Raid" }, { "raidNormal", "Normal Raid" }, { "raidFinder", "LFR" },
          { "keystone", "Mythic+ Dungeons" }, { "dungeonMythic", "Mythic Dungeons" }, { "dungeonHeroic", "Heroic Dungeons" }, { "dungeonNormal", "Normal Dungeons" },
          { "delve", "Delves" }, { "scenario", "Scenarios" },
          { "arena", "Arena" }, { "bgRated", "Rated Battlegrounds" }, { "bgBlitz", "Battleground Blitz" }, { "bg", "Other Battlegrounds" },
        }, desc = "Tick every place to record. Mythic+ begins as you enter the dungeon, so the log has the start of the key." },
        { key = "qol.combatLogChat", label = "Say it in chat", kind = "toggle", desc = "A line only you see, when the log goes on." },
      } },
    } },

  { id = "sound", section = "Just for me", label = "Sound and voice", icon = "sound", old = "Audio & Muter", intro = "Everything you hear from us, in one place.",
    master = { key = "audio.enabled", kind = "toggle", old = "Master Addon Audio", desc = "Everything you hear from us." },
    actions = { { "test", main = true } },
    groups = {
      { "Voice", {
        { key = "audio.ttsEnabled", label = "Speak reminders", kind = "toggle", old = "Enable Spoken Voice Callouts", desc = "One after the other, never over each other." },
        { key = "audio.voice", label = "Callout voice", kind = "select", options = { { "windows", "Windows speech" }, { "toolkit", "Toolkit voice" } }, desc = "Toolkit voice plays our recorded clip when one says the same thing, and Windows reads the rest. Countdowns are always recorded." },
        { key = "audio.ttsOverSound", label = "Speak lines that have a sound", kind = "toggle", old = "Prefer Voice Over Sounds", desc = "Off plays the line's own sound. On speaks it instead, unless the sound is one of our voice clips." },
        { key = "audio.ttsRate", label = "Windows voice speed", kind = "slider", min = -10, max = 10, step = 1, old = "Voice Callout Speed", desc = "" },
        { key = "audio.ttsVolume", label = "Windows voice volume", kind = "slider", min = 0, max = 100, step = 5, old = "Voice Callout Volume", desc = "" },
      } },
      { "Before a reminder", {
        { key = "audio.countdownEnabled", label = "Warn me", kind = "toggle", old = "Warn Before Reminders", desc = "Aloud, in the seconds before. The numbers on screen always show." },
        { key = "audio.warnStyle", label = "With", kind = "select", old = "Warning Style", options = { { "countdown", "A spoken countdown" }, { "sound", "One sound" } }, desc = "" },
        { key = "audio.countdownFrom", label = "This early (seconds)", kind = "slider", min = 1, max = 10, step = 1, old = "Warning Time (sec)", desc = "A line's own countdown time wins." },
        { key = "audio.countdownEvery", label = "Count down every reminder", kind = "toggle", desc = "Off: only lines with a countdown of their own." },
        { key = "audio.countdownEnd", label = "Sound at zero", kind = "lsm_sound", none = true, desc = "Ends a spoken countdown. Picking one plays it." },
        { key = "audio.warnSound", label = "Warning sound", kind = "lsm_sound", desc = "When it warns with one sound. Picking one plays it." },
      } },
      { "The game's own sound", {
        { key = "audio.channel", label = "Play ours on", kind = "select", old = "Audio Channel", options = { { "Master", "Master" }, { "SFX", "Sound effects" }, { "Dialog", "Dialogue" } }, desc = "The game's volume slider they follow." },
        { key = "audio.muteDialogueInCombat", label = "Mute the boss's talking in a fight", kind = "toggle", old = "Mute Boss Dialogue in Combat", desc = "Can make the Windows voice quieter too." },
        { key = "audio.muteSfxInCombat", label = "Mute spell sounds in a boss fight", kind = "toggle", old = "Mute Spell SFX in Combat", desc = "They come back after it." },
      } },
    } },

  { id = "fonts", section = "Just for me", label = "Fonts and look", icon = "font", old = "Appearance & Media", intro = "For everything we show, on screen and in our windows.",
    groups = {
      { "Fonts", {
        { key = "core.hudFont", label = "On screen", kind = "lsm_font", old = "On-Screen Font", desc = "Reminders, the raid note, timers and notices." },
        { key = "core.font", label = "In windows", kind = "lsm_font", old = "Window Font", desc = "This one, the timeline and loot." },
        { key = "core.fontOutline", label = "Outline on screen", kind = "select", old = "Combat HUD Outline", options = { { "NONE", "None" }, { "OUTLINE", "Thin" }, { "THICKOUTLINE", "Thick" } }, desc = "Easier to read over the fight." },
      } },
      { "Bars and icons", {
        { key = "core.barTexture", label = "Bar texture", kind = "lsm_statusbar", desc = "" },
        { key = "core.iconBorder", label = "Clean icon edges", kind = "toggle", old = "Crisp 1px Icon Crop", desc = "Cuts off Blizzard's frame." },
      } },
      { "Moving things on screen", {
        { key = "core.snapGrid", label = "Snap to a grid", kind = "toggle", old = "Snap HUD Anchors to Grid", desc = "So things line up when you drag them." },
        { key = "core.snapSize", label = "Grid step", kind = "slider", min = 2, max = 20, step = 2, old = "Grid Snap Step (px)", desc = "" },
      } },
    } },

  { id = "profiles", section = "Just for me", label = "Profiles", icon = "person", old = "Profiles & Ready Check", intro = "A set of settings for each character or spec.",
    groups = {
      { "By itself", {
        { key = "core.specProfileSync", label = "Switch when I change spec", kind = "toggle", old = "Auto-Switch Profile on Spec Change", desc = "Each spec remembers its profile." },
      } },
    } },
}

-- Every setting in page order, each with its page, for the window, the search and "Changed by me".
Profile.SCHEMA = {}
local PAGE_BY_ID, ITEM_BY_KEY = {}, {}
local function addItem(page, group, item)
  item.page, item.group = page.id, group
  item.requiresModule = item.requiresModule or page.requiresModule
  item.find = string.lower(table.concat({
    item.label, item.old or "", item.desc, item.key, group or "", page.label, page.old or "",
  }, " "))
  Profile.SCHEMA[#Profile.SCHEMA + 1] = item
  ITEM_BY_KEY[item.key] = item
end
for _, page in ipairs(Profile.PAGES) do
  PAGE_BY_ID[page.id] = page
  if page.master then
    page.master.label = page.label
    addItem(page, nil, page.master)
  end
  for _, group in ipairs(page.groups) do
    for _, item in ipairs(group[2]) do
      addItem(page, group[1], item)
    end
  end
end

function Profile.GetPage(id)
  return PAGE_BY_ID[id]
end

function Profile.GetItem(key)
  return ITEM_BY_KEY[key]
end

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
  -- Our new default fonts are not the guild's choice: someone with their own font hears nothing.
  for key, old in pairs({ ["core.font"] = "PT Sans Narrow", ["core.hudFont"] = "Montserrat Narrow" }) do
    if p.guildSnapshot[key] == old then p.guildSnapshot[key] = Profile.DEFAULTS[key] end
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

-- Older versions saved flex Mythic under its own difficulty, "<boss>-233". Moves
-- each to "<boss>-16"; `both(mythic, flex)` when that is taken, else both stay.
local function moveFlexKeys(t, moved, both)
  if type(t) ~= "table" then return end
  local flex = {}
  for key in pairs(t) do
    local enc = type(key) == "string" and string.match(key, "^(%d+)%-233$")
    if enc then flex[key] = enc .. "-16" end
  end
  for old, new in pairs(flex) do
    if t[new] == nil then
      t[new], t[old] = t[old], nil
      if moved then moved(t[new]) end
    elseif both then
      both(t[new], t[old])
      t[old] = nil
    end
  end
end

-- Any Mythic copy on the server is newer than what was saved under 233.
local function yieldToServer(bucket)
  if type(bucket) == "table" then bucket.rev = 1 end
end

local function addStats(into, from)
  if type(into) ~= "table" or type(from) ~= "table" then return end
  into.kills = (into.kills or 0) + (from.kills or 0)
  into.wipes = (into.wipes or 0) + (from.wipes or 0)
  if from.best and (not into.best or from.best < into.best) then
    into.best, into.bestAt = from.best, from.bestAt
  end
  if from.firstKillAt and (not into.firstKillAt or from.firstKillAt < into.firstKillAt) then
    into.firstKillAt = from.firstKillAt
  end
  if (from.lastAt or 0) > (into.lastAt or 0) then into.lastAt = from.lastAt end
  into.name = into.name or from.name
end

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
    moveFlexKeys(db.personalReminders, yieldToServer)
    moveFlexKeys(db.bossStats, nil, addStats)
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
-- Settings that match: `page`, or in all pages `search` and `overridesOnly`.
function Profile.QuerySchema(opts)
  opts = opts or {}
  local query = string.lower(RF.Trim(opts.search or ""))
  local everywhere = query ~= "" or opts.overridesOnly == true or opts.updatedOnly == true
  local out = {}
  for i = 1, #Profile.SCHEMA do
    local item = Profile.SCHEMA[i]
    if (everywhere or not opts.page or item.page == opts.page)
      and (not opts.overridesOnly or Profile.GetProvenance(item.key) ~= "guild")
      and (not opts.updatedOnly or Profile.GetProvenance(item.key) == "updated")
      and (query == "" or string.find(item.find, query, 1, true)) then
      out[#out + 1] = item
    end
  end
  return out
end

-- Where things stand on the screen (Mover.lua, and Preview.lua for Move on screen).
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
