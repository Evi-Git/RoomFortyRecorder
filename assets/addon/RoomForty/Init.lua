-- [RoomForty] Core bootstrap, namespace, secret-safe utilities, normalization,
-- module registry, and callback bus (Wave 6.1a — Midnight 12.1.7).

local ADDON_NAME, ns = ...
ns = ns or {}

local RF = _G.RoomForty or {}
_G.RoomForty = RF

RF.ADDON_NAME = ADDON_NAME or "RoomForty"
RF.VERSION = "0.2.15"
RF.SCHEMA_VERSION = 1
RF.IsWoW = (type(CreateFrame) == "function")

-- Weak-keyed side table for any metadata attached to WoW frames so we never
-- write custom fields directly onto Blizzard frame objects (anti-taint).
RF.FrameMeta = setmetatable({}, { __mode = "k" })

-- ---- Secret-value safety (Midnight 12.0+ / 12.1.7) -------------------------

local issecretvalue = _G.issecretvalue
local canaccessvalue = _G.canaccessvalue

function RF.IsSecret(value)
  local fn = issecretvalue or _G.issecretvalue
  if type(fn) == "function" then
    return fn(value) == true
  end
  return false
end

function RF.CanAccess(value)
  if RF.IsSecret(value) then
    return false
  end
  local fn = canaccessvalue or _G.canaccessvalue
  if type(fn) == "function" then
    return fn(value) == true
  end
  return true
end

function RF.SafeString(value, fallback)
  if RF.IsSecret(value) or value == nil then
    return fallback or ""
  end
  return tostring(value)
end

function RF.SafeNumber(value, fallback)
  if RF.IsSecret(value) or value == nil then
    return fallback
  end
  local n = tonumber(value)
  if n == nil then
    return fallback
  end
  return n
end

--- A raid difficulty as the guild files it: flex Mythic (233) is Mythic (16).
--- For every difficulty the game hands us.
function RF.RaidDifficulty(id)
  if not RF.IsSecret(id) and id == 233 then
    return 16
  end
  return id
end

-- ---- Normalization (matches docs/AddonSync.md & addon-sync.mjs) ------------

function RF.Trim(s)
  if type(s) ~= "string" then
    return ""
  end
  return (string.gsub(s, "^%s*(.-)%s*$", "%1"))
end

--- Build canonical character key `lower(name)-compact(realm)` with spaces,
--- apostrophes, backticks, and hyphens stripped from realm.
function RF.AddonKey(name, realm)
  if RF.IsSecret(name) or RF.IsSecret(realm) then
    return ""
  end
  local n = RF.Trim(tostring(name or ""))
  local r = tostring(realm or "")
  if r == "" then
    local base, embedded = string.match(n, "^([^%-]+)%-(.+)$")
    if base and embedded then
      n = RF.Trim(base)
      r = embedded
    end
  end
  n = string.lower(n)
  -- Strip spaces, ASCII apostrophe, UTF-8 right single quote (\226\128\153), backtick, hyphen.
  r = string.lower(r)
  r = string.gsub(r, "\226\128\153", "")
  r = string.gsub(r, "[%s'`%-]", "")
  if r ~= "" then
    return n .. "-" .. r
  end
  return n
end

--- Canonical `Name-Realm` using Blizzard's normalized realm (no hyphens/spaces).
function RF.GetPlayerNameRealm()
  if type(UnitName) ~= "function" then
    return "Player-Realm"
  end
  local name, realm = UnitName("player")
  if RF.IsSecret(name) or not name then
    return ""
  end
  if RF.IsSecret(realm) or not realm or realm == "" then
    if type(GetNormalizedRealmName) == "function" then
      realm = GetNormalizedRealmName()
    end
  end
  if realm and not RF.IsSecret(realm) and realm ~= "" then
    return name .. "-" .. realm
  end
  return name
end

function RF.GetPlayerKey()
  return RF.AddonKey(RF.GetPlayerNameRealm())
end

--- Returns the player's WoW class token, classId (1..13), specId, role, range,
--- and raid subgroup (1..8 or nil). Safe in both live WoW and Lua 5.1 tests.
local MELEE_SPECS = {
  [71] = true, [72] = true, [73] = true, -- Warrior
  [65] = true, [66] = true, [70] = true, -- Paladin (Holy counts melee in raid)
  [255] = true, -- Survival Hunter
  [259] = true, [260] = true, [261] = true, -- Rogue
  [250] = true, [251] = true, [252] = true, -- Death Knight
  [263] = true, -- Enhancement Shaman
  [268] = true, [269] = true, [270] = true, -- Monk (Mistweaver counts melee)
  [103] = true, [104] = true, -- Feral / Guardian Druid
  [577] = true, [581] = true, -- Demon Hunter
}

RF.CLASS_ID_BY_TOKEN = {
  WARRIOR = 1,
  PALADIN = 2,
  HUNTER = 3,
  ROGUE = 4,
  PRIEST = 5,
  DEATHKNIGHT = 6,
  SHAMAN = 7,
  MAGE = 8,
  WARLOCK = 9,
  MONK = 10,
  DRUID = 11,
  DEMONHUNTER = 12,
  EVOKER = 13,
}

function RF.GetRangeForSpec(specId, classToken)
  if specId and MELEE_SPECS[specId] then
    return "melee"
  end
  if specId and specId > 0 then
    return "ranged"
  end
  if classToken == "WARRIOR" or classToken == "ROGUE" or classToken == "DEATHKNIGHT"
    or classToken == "DEMONHUNTER" or classToken == "PALADIN" or classToken == "MONK" then
    return "melee"
  end
  return "ranged"
end

-- Blizzard will remove the old global names of these at some expansion; until then
-- they stand in where the new ones are missing.

function RF.EncounterInProgress()
  local api = type(C_InstanceEncounter) == "table" and C_InstanceEncounter.IsEncounterInProgress or IsEncounterInProgress
  return type(api) == "function" and api() == true
end

--- `GetSpecializationInfo` of the player's current spec: id, name, description, icon, role.
function RF.GetSpecInfo()
  local api = type(C_SpecializationInfo) == "table" and C_SpecializationInfo or {}
  local getIndex = api.GetSpecialization or GetSpecialization
  local getInfo = api.GetSpecializationInfo or GetSpecializationInfo
  if type(getIndex) ~= "function" or type(getInfo) ~= "function" then
    return nil
  end
  local index = getIndex()
  if index then
    return getInfo(index)
  end
  return nil
end

function RF.GetPlayerIdentity()
  local nameRealm = RF.GetPlayerNameRealm()
  local shortName = string.match(nameRealm, "^([^%-]+)") or nameRealm
  local classToken, classId = "", 0
  if type(UnitClass) == "function" then
    local _, tok, cid = UnitClass("player")
    if not RF.IsSecret(tok) and tok then classToken = tok end
    if not RF.IsSecret(cid) and cid then classId = cid end
  end
  local specId = 0
  local role = "damager"
  local id, _, _, _, specRole = RF.GetSpecInfo()
  if id and not RF.IsSecret(id) then specId = id end
  if specRole == "TANK" then
    role = "tank"
  elseif specRole == "HEALER" then
    role = "healer"
  end
  local subgroup = nil
  if type(IsInRaid) == "function" and IsInRaid() and type(GetNumGroupMembers) == "function" then
    local myShort = string.lower(shortName)
    local myKey = RF.AddonKey(nameRealm)
    for i = 1, GetNumGroupMembers() do
      local rName, _, sub = GetRaidRosterInfo(i)
      if rName and not RF.IsSecret(rName) then
        local rKey = RF.AddonKey(rName)
        local rShort = string.lower(string.match(rName, "^([^%-]+)") or rName)
        -- A name without a realm is from mine; one with a realm must match it.
        if rKey == myKey or (not string.find(rName, "-", 1, true) and rShort == myShort) then
          subgroup = sub
          break
        end
      end
    end
  end
  local range = RF.GetRangeForSpec(specId, classToken)
  local key = RF.AddonKey(nameRealm)
  local data = RF.GetData()
  local pid = data and data.roster and data.roster.byCharacterKey and data.roster.byCharacterKey[key] or nil
  return {
    name = shortName,
    nameRealm = nameRealm,
    key = key,
    playerId = pid,
    classToken = classToken,
    classId = classId,
    specId = specId,
    role = role,
    range = range,
    subgroup = subgroup,
  }
end

-- ---- Data.lua accessor (read-only RoomForty_Data global) -------------------

function RF.GetData()
  local d = _G.RoomForty_Data
  if type(d) == "table" then
    return d
  end
  return nil
end

function RF.GetDataSummary()
  local d = RF.GetData()
  if not d then
    return {
      loaded = false,
      bundleHash = nil,
      generatedAt = nil,
      week = nil,
      planCount = 0,
      hasRoster = false,
      lootScope = nil,
    }
  end
  local planCount = 0
  if type(d.plans) == "table" then
    planCount = #d.plans
  end
  return {
    loaded = true,
    status = d.status,
    bundleHash = d.bundleHash,
    generatedAt = d.generatedAt,
    week = d.week,
    planCount = planCount,
    hasRoster = type(d.roster) == "table",
    lootScope = type(d.loot) == "table" and d.loot.scope or nil,
  }
end

-- ---- Lightweight Callback Bus ----------------------------------------------

local callbacks = {}

function RF.RegisterCallback(event, owner, fn)
  if type(event) ~= "string" or type(fn) ~= "function" then
    return
  end
  callbacks[event] = callbacks[event] or {}
  callbacks[event][owner] = fn
end

function RF.UnregisterCallback(event, owner)
  if callbacks[event] then
    callbacks[event][owner] = nil
  end
end

function RF.FireCallback(event, ...)
  local list = callbacks[event]
  if not list then
    return
  end
  -- Snapshot keys so listeners can safely unregister during dispatch.
  local snapshot = {}
  for owner, fn in pairs(list) do
    snapshot[#snapshot + 1] = { owner, fn }
  end
  for i = 1, #snapshot do
    local entry = snapshot[i]
    local ok, err = pcall(entry[2], entry[1], ...)
    if not ok then
      RF.PrintError("Callback " .. event .. " failed: " .. tostring(err))
    end
  end
end

-- ---- Module Registry (independent enable toggles for zero-risk dual-run) ---

RF.Modules = {}
RF.ModuleOrder = {}

function RF.RegisterModule(name, mod)
  if type(name) ~= "string" or type(mod) ~= "table" then
    return mod
  end
  if not RF.Modules[name] then
    RF.ModuleOrder[#RF.ModuleOrder + 1] = name
  end
  mod.name = name
  RF.Modules[name] = mod
  RF.FireCallback("MODULE_REGISTERED", name, mod)
  return mod
end

function RF.GetModule(name)
  return RF.Modules[name]
end

local moduleEnabledKeys = {}

function RF.IsModuleEnabled(name)
  if RF.Profile and RF.Profile.Get then
    -- Asked on every reminder tick: build each key string once.
    local key = moduleEnabledKeys[name]
    if not key then
      key = "modules." .. name .. ".enabled"
      moduleEnabledKeys[name] = key
    end
    local val = RF.Profile.Get(key)
    if val ~= nil then
      return val == true
    end
  end
  return true
end

function RF.SetModuleEnabled(name, enabled)
  if RF.Profile and RF.Profile.SetOverride then
    RF.Profile.SetOverride("modules." .. name .. ".enabled", enabled == true)
  end
  local mod = RF.Modules[name]
  if mod then
    if enabled and type(mod.OnEnable) == "function" then
      pcall(mod.OnEnable, mod)
    elseif not enabled and type(mod.OnDisable) == "function" then
      pcall(mod.OnDisable, mod)
    end
  end
  RF.FireCallback("MODULE_TOGGLED", name, enabled == true)
end

-- ---- The Encounter Journal --------------------------------------------------

local JOURNAL_API = { "EJ_GetNumTiers", "EJ_GetCurrentTier", "EJ_SelectTier", "EJ_GetInstanceByIndex", "EJ_GetEncounterInfoByIndex" }

-- The raids of the selected tier.
local function listRaids()
  local raids = {}
  for i = 1, 30 do
    local ok, id, name = pcall(EJ_GetInstanceByIndex, i, true)
    if not ok or not id then
      break
    end
    raids[i] = { id = id, name = name }
  end
  return raids
end

--- Call `fn(raids)` (`{ { id, name } }`, oldest first) while the journal's newest tier
--- with raids is selected. The player's own journal shares that selection: not while it
--- is open, and its tier, raid and boss are put back. False when it can't be read now.
--- Staying out of fights is up to the caller.
function RF.WithJournalRaids(fn)
  for _, name in ipairs(JOURNAL_API) do
    if type(_G[name]) ~= "function" then
      return false
    end
  end
  local own = _G.EncounterJournal
  if own and own:IsShown() then
    return false
  end
  local okBefore, before = pcall(EJ_GetCurrentTier)
  local okLatest, latest = pcall(EJ_GetNumTiers)
  if not okBefore or not okLatest or type(before) ~= "number" or before < 1
    or type(latest) ~= "number" or latest < 1 then
    return false
  end
  local selected = before
  local function selectTier(tier)
    if tier == selected then
      return true
    end
    selected = tier
    return (pcall(EJ_SelectTier, tier))
  end
  local ok = selectTier(latest)
  local raids = ok and listRaids() or {}
  if ok and #raids == 0 and latest > 1 then
    -- The last one is "Current Season", which can be empty between two seasons.
    ok = selectTier(latest - 1)
    raids = ok and listRaids() or {}
  end
  if ok then
    pcall(fn, raids)
  end
  if selected ~= before then
    pcall(EJ_SelectTier, before)
    -- That forgets which raid and boss were open, and the journal wouldn't notice.
    if own and own.instanceID and type(EJ_SelectInstance) == "function" then
      pcall(EJ_SelectInstance, own.instanceID)
      if own.encounterID and type(EJ_SelectEncounter) == "function" then
        pcall(EJ_SelectEncounter, own.encounterID)
      end
    end
  end
  return ok
end

-- ---- Chat logging ----------------------------------------------------------

function RF.Print(msg)
  local prefix = "|cff38bdf8Toolkit|r: "
  if DEFAULT_CHAT_FRAME and DEFAULT_CHAT_FRAME.AddMessage then
    DEFAULT_CHAT_FRAME:AddMessage(prefix .. tostring(msg))
  end
end

function RF.PrintError(msg)
  local prefix = "|cfff87171Toolkit|r: "
  if DEFAULT_CHAT_FRAME and DEFAULT_CHAT_FRAME.AddMessage then
    DEFAULT_CHAT_FRAME:AddMessage(prefix .. tostring(msg))
  end
end

function RF.IsOfficer()
  if type(UnitIsGroupLeader) == "function" and UnitIsGroupLeader("player") then
    return true
  end
  if type(UnitIsGroupAssistant) == "function" and UnitIsGroupAssistant("player") then
    return true
  end
  -- Also allow guild loot/plan officers when solo testing out of raid.
  local data = RF.GetData()
  if type(IsInGroup) == "function" and not IsInGroup() then
    if data and type(data.loot) == "table" and data.loot.scope == "guild" then
      return true
    end
  end
  return false
end

local CANCEL_WORDS = { cancel = true, stop = true, off = true, ["0"] = true }

--- True for the words that stop something after a slash command (`/tk test cancel`).
function RF.IsCancelWord(text)
  return CANCEL_WORDS[string.lower(RF.Trim(tostring(text or "")))] == true
end

function RF.Now()
  if type(GetTime) == "function" then
    return GetTime()
  end
  return os.clock()
end

function RF.ServerTime()
  if type(GetServerTime) == "function" then
    return GetServerTime()
  end
  return os.time()
end

--- "2 hours ago" for a number of seconds.
function RF.AgoText(seconds)
  for _, unit in ipairs({ { 86400, "day" }, { 3600, "hour" }, { 60, "minute" } }) do
    local n = math.floor(seconds / unit[1])
    if n >= 1 then
      return string.format("%d %s%s ago", n, unit[2], n == 1 and "" or "s")
    end
  end
  return "just now"
end

-- ---- Core ADDON_LOADED / PLAYER_LOGIN lifecycle ----------------------------

if RF.IsWoW then
  local bootFrame = CreateFrame("Frame")
  bootFrame:RegisterEvent("ADDON_LOADED")
  bootFrame:RegisterEvent("PLAYER_LOGIN")
  bootFrame:RegisterEvent("PLAYER_LOGOUT")
  bootFrame:SetScript("OnEvent", function(_, event, arg1)
    if event == "ADDON_LOADED" and arg1 == RF.ADDON_NAME then
      if RF.Profile and RF.Profile.Init then
        RF.Profile.Init()
      end
      RF.FireCallback("CORE_LOADED")
    elseif event == "PLAYER_LOGIN" then
      if RF.Profile and RF.Profile.SyncGuildDefaults then
        RF.Profile.SyncGuildDefaults()
      end
      RF.FireCallback("CORE_READY")
      for i = 1, #RF.ModuleOrder do
        local name = RF.ModuleOrder[i]
        local mod = RF.Modules[name]
        if mod and RF.IsModuleEnabled(name) and type(mod.OnEnable) == "function" then
          pcall(mod.OnEnable, mod)
        end
      end
    elseif event == "PLAYER_LOGOUT" then
      RF.FireCallback("CORE_LOGOUT")
    end
  end)
end

return RF
