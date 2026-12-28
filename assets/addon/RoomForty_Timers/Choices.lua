-- [RoomForty_Timers] A raider's choices per boss ability, kept per profile. Only
-- changed fields are stored; anything of the wrong type reads as the default.

local RF = _G.RoomForty
local Timers = RF.Timers
local Choices = {}
Timers.Choices = Choices

local FIELDS = {
  color = "color", bar = "flag", emphasize = "flag", message = "flag", countdown = "flag",
  name = "name", soundWarn = "sound", soundCast = "sound", soundSoon = "sound",
}
-- `emphasize` (big text) has no default: unset follows Blizzard's own level.
local DEFAULTS = { bar = true, message = true, countdown = false }
local NAME_MAX = 60

local out, outColor = {}, {}

local function channel(value)
  return type(value) == "number" and value >= 0 and value <= 1
end

local function valid(kind, value)
  if kind == "flag" then
    return type(value) == "boolean"
  elseif kind == "color" then
    return type(value) == "table" and channel(value.r) and channel(value.g) and channel(value.b)
  elseif type(value) ~= "string" or value == "" then
    return false
  elseif kind == "name" and #value > NAME_MAX then
    -- Characters, not bytes: count everything but UTF-8 continuation bytes.
    local _, count = string.gsub(value, "[^\128-\191]", "")
    return count <= NAME_MAX
  end
  return true
end

local function profileStore()
  local store = RF.Profile.GetActiveProfile().timerChoices
  return type(store) == "table" and store or nil
end

local function stored(encounterId, spellId)
  local store = profileStore()
  local boss = store and store[tostring(encounterId)]
  local entry = type(boss) == "table" and boss[spellId] or nil
  return type(entry) == "table" and entry or nil
end

--- The choices for one ability, defaults filled in. The table is reused: read it now.
function Choices.Get(encounterId, spellId)
  local entry = stored(encounterId, spellId)
  for field, kind in pairs(FIELDS) do
    local value = entry and entry[field]
    if value == nil or not valid(kind, value) then
      value = DEFAULTS[field]
    elseif kind == "color" then
      outColor.r, outColor.g, outColor.b = value.r, value.g, value.b
      value = outColor
    end
    out[field] = value
  end
  return out
end

--- Call `fn(encounterId, spellId)` for every ability with a choice of its own.
function Choices.Each(fn)
  for bossKey, boss in pairs(profileStore() or {}) do
    if type(boss) == "table" and tonumber(bossKey) then
      for spellId in pairs(boss) do
        if type(spellId) == "number" then fn(tonumber(bossKey), spellId) end
      end
    end
  end
end

-- Keep the profile sparse: no empty ability, boss or store.
local function prune(profile, bossKey, spellId)
  local boss = profile.timerChoices[bossKey]
  if boss[spellId] and not next(boss[spellId]) then boss[spellId] = nil end
  if not next(boss) then profile.timerChoices[bossKey] = nil end
  if not next(profile.timerChoices) then profile.timerChoices = nil end
end

--- Set one field (`nil` goes back to the default). Returns ok, reason.
function Choices.Set(encounterId, spellId, field, value)
  local kind = FIELDS[field]
  if not kind or not tonumber(encounterId) or type(spellId) ~= "number" then
    return false, "Unknown boss timer setting."
  end
  if value ~= nil and not valid(kind, value) then
    return false, "That value can't be used."
  end
  if value ~= nil and kind == "sound" then
    -- Blizzard takes files only, and the built-in names are sound kits.
    local _, isKit = RF.Theme.FetchSound(value)
    if isKit then return false, "This sound can't be used for boss timers." end
  end
  if kind == "color" and value then value = { r = value.r, g = value.g, b = value.b } end
  if value == DEFAULTS[field] then value = nil end

  local profile = RF.Profile.GetActiveProfile()
  local bossKey = tostring(encounterId)
  if type(profile.timerChoices) ~= "table" then profile.timerChoices = {} end
  if type(profile.timerChoices[bossKey]) ~= "table" then profile.timerChoices[bossKey] = {} end
  local boss = profile.timerChoices[bossKey]
  if type(boss[spellId]) ~= "table" then boss[spellId] = {} end
  boss[spellId][field] = value
  prune(profile, bossKey, spellId)
  Timers.ChoicesChanged()
  return true
end

function Choices.Reset(encounterId, spellId)
  local profile = RF.Profile.GetActiveProfile()
  local bossKey = tostring(encounterId)
  local boss = profileStore() and profile.timerChoices[bossKey]
  if type(boss) ~= "table" then return end
  if spellId == nil then
    for id in pairs(boss) do boss[id] = nil end
  else
    boss[spellId] = nil
  end
  prune(profile, bossKey, spellId or 0)
  Timers.ChoicesChanged()
end

function Timers.ChoicesChanged()
  if Timers.IsOn() then Timers.Refresh() end
  if Timers.Display then Timers.Display.Refresh() end
end
