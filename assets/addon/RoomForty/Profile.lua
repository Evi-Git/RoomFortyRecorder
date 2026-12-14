-- [RoomForty] Profile & 3-tier customization provenance engine (Wave 6.1a).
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
  ["core.theme"] = "glass", -- "glass" (Atmospheric Glass) | "native" (WoW-Native)
  ["core.font"] = "Friz Quadrata TT",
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

  ["audio.enabled"] = true,
  ["audio.channel"] = "Master", -- "Master" | "SFX" | "Dialog"
  ["audio.ttsEnabled"] = true,
  ["audio.ttsOverSound"] = false, -- Default: OGG > TTS > Sound
  ["audio.ttsVoiceId"] = 0,
  ["audio.ttsRate"] = 0,
  ["audio.ttsVolume"] = 100,
  ["audio.muteDialogueInCombat"] = false,
  ["audio.muteSfxInCombat"] = false,
  ["audio.countdownEnabled"] = true,
  ["audio.countdownFrom"] = 5,

  ["modules.Reminders.enabled"] = true,
  ["modules.Reminders.muted"] = false,
  ["modules.Loot.enabled"] = true,
  ["modules.Loot.muted"] = false,
  ["modules.Timers.enabled"] = true,
  ["modules.Timers.muted"] = false,

  ["reminders.displayMode"] = "bar", -- "bar" | "icon" | "text" | "circle"
  ["reminders.growth"] = "DOWN", -- "DOWN" | "UP" | "LEFT" | "RIGHT"
  ["reminders.lookahead"] = 8,
  ["reminders.barWidth"] = 240,
  ["reminders.barHeight"] = 26,
  ["reminders.iconSize"] = 42,
  ["reminders.fontSize"] = 13,
  ["reminders.maxVisible"] = 6,
  ["reminders.showShared"] = false,
  ["reminders.iconGlow"] = true,
  ["reminders.autoPushOnReadyCheck"] = true,

  ["note.enabled"] = true,
  ["note.personalOnly"] = true,
  ["note.showOutsideRaid"] = true,
  ["note.dynamicCountdown"] = true,
  ["note.hidePassed"] = true,
  ["note.fontSize"] = 12,
  ["note.width"] = 280,
  ["note.height"] = 210,
}

-- Setting catalog metadata for `/rf` Search and `Overrides Only (N)` filter.
Profile.SCHEMA = {
  { key = "core.theme", pillar = "Core", page = "Appearance & Media", label = "Addon Skin", kind = "select", options = { { "glass", "Atmospheric Glass" }, { "native", "WoW-Native" } }, desc = "Switch between Room Forty dark glass and classic WoW gold-trim framing." },
  { key = "core.font", pillar = "Core", page = "Appearance & Media", label = "Global Font", kind = "lsm_font", desc = "LibSharedMedia font inherited by Reminders, Notes, Timers, and Loot." },
  { key = "core.fontOutline", pillar = "Core", page = "Appearance & Media", label = "Font Outline", kind = "select", options = { { "NONE", "None" }, { "OUTLINE", "Outline" }, { "THICKOUTLINE", "Thick Outline" } }, desc = "Font stroke style for combat legibility." },
  { key = "core.barTexture", pillar = "Core", page = "Appearance & Media", label = "Bar Texture", kind = "lsm_statusbar", desc = "LibSharedMedia statusbar texture for reminder and timer bars." },
  { key = "core.iconBorder", pillar = "Core", page = "Appearance & Media", label = "Crisp 1px Icon Border", kind = "toggle", desc = "Applies ~30% icon zoom and a crisp 1px border." },
  { key = "core.snapGrid", pillar = "Core", page = "Appearance & Media", label = "Mover Snap Grid", kind = "toggle", desc = "Snap frames to the 10px grid while /rf unlock is active." },

  { key = "audio.enabled", pillar = "Core", page = "Audio & Muter", label = "Master Addon Audio", kind = "toggle", desc = "Global audio enable across all Room Forty modules." },
  { key = "audio.channel", pillar = "Core", page = "Audio & Muter", label = "Audio Channel", kind = "select", options = { { "Master", "Master" }, { "SFX", "Sound Effects" }, { "Dialog", "Dialog" } }, desc = "WoW mixer channel for OGG and sound alerts." },
  { key = "audio.ttsEnabled", pillar = "Core", page = "Audio & Muter", label = "Enable Native TTS", kind = "toggle", desc = "Sequentially queued C_VoiceChat.SpeakText callouts (zero overlap)." },
  { key = "audio.ttsOverSound", pillar = "Core", page = "Audio & Muter", label = "Prefer TTS Over OGG Pack", kind = "toggle", desc = "Default plays LSM .ogg voice packs first; enable to force OS TTS." },
  { key = "audio.ttsRate", pillar = "Core", page = "Audio & Muter", label = "TTS Speech Rate", kind = "slider", min = -10, max = 10, step = 1, desc = "Native TTS speed adjustment (-10 slower to +10 faster)." },
  { key = "audio.ttsVolume", pillar = "Core", page = "Audio & Muter", label = "TTS Volume", kind = "slider", min = 0, max = 100, step = 5, desc = "Native TTS output volume (0-100)." },
  { key = "audio.muteDialogueInCombat", pillar = "Core", page = "Audio & Muter", label = "Mute Boss Dialogue in Combat", kind = "toggle", desc = "Uses per-file MuteSoundFile when provided; CVar fallback also silences OS TTS on 12.1.7." },
  { key = "audio.muteSfxInCombat", pillar = "Core", page = "Audio & Muter", label = "Mute Spell SFX in Combat", kind = "toggle", desc = "Temporarily ducks spell SFX during encounters and recovers after crash." },
  { key = "audio.countdownEnabled", pillar = "Core", page = "Audio & Muter", label = "Auditory 5-1 Countdown", kind = "toggle", desc = "Speaks or plays countdown cues before assigned cooldowns." },
  { key = "audio.countdownFrom", pillar = "Core", page = "Audio & Muter", label = "Countdown Start (sec)", kind = "slider", min = 1, max = 10, step = 1, desc = "Seconds before a reminder to begin numeric countdown." },

  { key = "core.readyCheckBar", pillar = "Core", page = "Profiles & Ready Check", label = "Personal Ready Check Audit", kind = "toggle", desc = "Shows compact Flask/Food/Raid Buff/Gateway Shard audit on Ready Check." },
  { key = "core.readyCheckGatewayCheck", pillar = "Core", page = "Profiles & Ready Check", label = "Check Gateway Control Shard", kind = "toggle", desc = "Disable if you bind Gateway Control Shard via BindPad or an external keybinder." },
  { key = "core.specProfileSync", pillar = "Core", page = "Profiles & Ready Check", label = "Auto-Switch Profile on Spec Change", kind = "toggle", desc = "Switches profile on spec change (bind with /rf profile spec <name>)." },

  { key = "modules.Reminders.enabled", pillar = "Reminders", page = "Combat Displays", label = "Enable Reminders Module", kind = "toggle", desc = "Independent toggle for safe dual-running alongside NSRT." },
  { key = "modules.Reminders.muted", pillar = "Reminders", page = "Combat Displays", label = "Mute Reminders Audio", kind = "toggle", desc = "Keep reminder visuals visible while muting audio during dual-run." },
  { key = "reminders.displayMode", pillar = "Reminders", page = "Combat Displays", label = "Display Mode", kind = "select", options = { { "bar", "Bars" }, { "icon", "Icons" }, { "text", "Text" }, { "circle", "Circles" } }, desc = "Visual style for active personal cooldown and text reminders." },
  { key = "reminders.growth", pillar = "Reminders", page = "Combat Displays", label = "Growth Direction", kind = "select", options = { { "DOWN", "Down" }, { "UP", "Up" }, { "LEFT", "Left" }, { "RIGHT", "Right" } }, desc = "Direction new reminder rows or icons stack from the anchor." },
  { key = "reminders.lookahead", pillar = "Reminders", page = "Combat Displays", label = "Lookahead Window (sec)", kind = "slider", min = 3, max = 30, step = 1, desc = "How many seconds ahead upcoming reminders appear on screen." },
  { key = "reminders.barWidth", pillar = "Reminders", page = "Combat Displays", label = "Bar Width (px)", kind = "slider", min = 140, max = 400, step = 10, desc = "Width of reminder bars." },
  { key = "reminders.barHeight", pillar = "Reminders", page = "Combat Displays", label = "Bar Height (px)", kind = "slider", min = 18, max = 44, step = 2, desc = "Height of reminder bars." },
  { key = "reminders.iconSize", pillar = "Reminders", page = "Combat Displays", label = "Icon / Circle Size (px)", kind = "slider", min = 28, max = 72, step = 2, desc = "Size of Icon and Circle reminder displays." },
  { key = "reminders.fontSize", pillar = "Reminders", page = "Combat Displays", label = "Reminder Font Size", kind = "slider", min = 10, max = 24, step = 1, desc = "Text size for reminder labels and timers." },
  { key = "reminders.maxVisible", pillar = "Reminders", page = "Combat Displays", label = "Max Simultaneous Reminders", kind = "slider", min = 2, max = 12, step = 1, desc = "Maximum reminders rendered at once." },
  { key = "reminders.showShared", pillar = "Reminders", page = "Combat Displays", label = "Show Other Raiders' Cooldowns", kind = "toggle", desc = "Visuals only; off by default. Never plays audio for teammates' CDs." },
  { key = "reminders.iconGlow", pillar = "Reminders", page = "Combat Displays", label = "Urgent Icon Highlight", kind = "toggle", desc = "Highlights reminders when under 3 seconds remaining." },

  { key = "note.enabled", pillar = "Reminders", page = "Static Raid Note", label = "Enable Static Raid Note", kind = "toggle", desc = "Displays your boss assignment overview on screen." },
  { key = "note.personalOnly", pillar = "Reminders", page = "Static Raid Note", label = "Personal Assignments Only", kind = "toggle", desc = "Filters the raid note down to lines matching your character, role, or group." },
  { key = "note.showOutsideRaid", pillar = "Reminders", page = "Static Raid Note", label = "Show Outside of Raid", kind = "toggle", desc = "Keep the note visible in town so you can review and position it." },
  { key = "note.dynamicCountdown", pillar = "Reminders", page = "Static Raid Note", label = "Live In-Combat Countdowns", kind = "toggle", desc = "Shows live remaining seconds next to upcoming note rows during combat." },
  { key = "note.hidePassed", pillar = "Reminders", page = "Static Raid Note", label = "Auto-Hide Passed Rows", kind = "toggle", desc = "Prunes completed assignments during a pull so upcoming lines stay on top." },
  { key = "note.fontSize", pillar = "Reminders", page = "Static Raid Note", label = "Note Font Size", kind = "slider", min = 9, max = 18, step = 1, desc = "Font size inside the static raid note panel." },

  { key = "reminders.autoPushOnReadyCheck", pillar = "Reminders", page = "Live Push & Paste", label = "Officer: Push Newer Plan on Ready Check", kind = "toggle", desc = "Automatically pushes active raid boss plan over RAID comms when your planRev is newer." },

  { key = "modules.Timers.enabled", pillar = "Timers", page = "Module Status", label = "Enable Timers Module (Wave 6.3)", kind = "toggle", desc = "Independent toggle for RoomForty_Timers when installed." },
  { key = "modules.Timers.muted", pillar = "Timers", page = "Module Status", label = "Mute Timers Audio", kind = "toggle", desc = "Keep boss timer visuals active while muting RoomForty_Timers audio." },

  { key = "modules.Loot.enabled", pillar = "Loot", page = "Module Status", label = "Enable Loot Module (Wave 6.2)", kind = "toggle", desc = "Independent toggle for RoomForty_Loot when installed." },
  { key = "modules.Loot.muted", pillar = "Loot", page = "Module Status", label = "Mute Loot Chimes", kind = "toggle", desc = "Silence loot roll popup and trade prompt audio cues." },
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
  end
  local p = db.profiles[db.activeProfile]
  p.overrides = p.overrides or {}
  p.guildSnapshot = p.guildSnapshot or {}
  p.anchors = p.anchors or {}
  db.specProfiles = db.specProfiles or {}
  db.livePush = db.livePush or {}
  db.personalReminders = db.personalReminders or {}
  db.pastedNotes = db.pastedNotes or {}
  db.lootAwards = db.lootAwards or {}
  return db
end

function Profile.Init()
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
  end
  db.activeProfile = name
  Profile.SyncGuildDefaults()
  RF.FireCallback("PROFILE_CHANGED", name)
end

function Profile.BindCurrentSpec(profileName)
  local db = ensureDB()
  local name = (type(profileName) == "string" and profileName ~= "") and profileName or db.activeProfile
  if not db.profiles[name] then
    db.profiles[name] = { overrides = {}, guildSnapshot = {}, anchors = {} }
  end
  if type(GetSpecialization) == "function" and type(GetSpecializationInfo) == "function" then
    local idx = GetSpecialization()
    local specId = idx and GetSpecializationInfo(idx)
    if specId and not RF.IsSecret(specId) then
      db.specProfiles[specId] = name
      return specId, name
    end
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
  local p = Profile.GetActiveProfile()
  if p.overrides[key] ~= nil then
    return p.overrides[key]
  end
  return Profile.GetGuildDefault(key)
end

--- Returns provenance state for a setting key:
---   "guild"    -> no personal override
---   "override" -> personal override active, guild default unchanged since override
---   "updated"  -> personal override active AND guild default changed since override
function Profile.GetProvenance(key)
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

function Profile.ResetToGuildDefault(key)
  local p = Profile.GetActiveProfile()
  p.overrides[key] = nil
  p.guildSnapshot[key] = nil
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

--- Search & filter schema rows for the `/rf` Settings window.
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

-- Anchor storage helpers for `/rf unlock` Mover.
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
