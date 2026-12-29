-- [RoomForty] Our own sounds (slice 6.8): the voice clips and alert sounds in the folder
-- `RoomForty_Sounds`, which the Toolkit app installs. It comes before us in the load
-- order and leaves its index in `RoomForty_SoundPack`. Without it, everything here
-- answers nil and callers go on with speech, SharedMedia or the game's own sounds.

local RF = _G.RoomForty
local Sounds = {}
RF.Sounds = Sounds

local ROOT = "Interface\\AddOns\\RoomForty_Sounds\\"
local ALERT_PREFIX = "Toolkit: "
local VOICE_PREFIX = "Toolkit voice: "
local COUNTDOWN_PREFIX = "RF Countdown "

local index, indexedPack = nil, nil

--- A callout text as the index has it: lower case, letters and digits only. Nil for a text
--- with other alphabets in it, since what is left could read as another callout.
local function keyOf(text)
  if type(text) ~= "string" or RF.IsSecret(text) or string.find(text, "[\128-\255]") then
    return nil
  end
  local key = string.gsub(string.lower(text), "[^a-z0-9]", "")
  return key ~= "" and key or nil
end

local function build(pack)
  local out = { byName = {}, byText = {}, numbers = {}, alerts = {}, voices = {} }
  local function add(name, entry)
    entry.name = name
    out.byName[string.lower(name)] = entry
  end
  for i = 1, #pack.alerts do
    local row = pack.alerts[i]
    local alert = { path = ROOT .. row[3], label = ALERT_PREFIX .. row[2] .. " \194\183 " .. row[1] }
    add(ALERT_PREFIX .. row[1], alert)
    out.alerts[#out.alerts + 1] = alert
  end
  for i = 1, #pack.voice do
    local row = pack.voice[i]
    local clip = { path = ROOT .. row[3], seconds = row[2], text = row[1] }
    add(VOICE_PREFIX .. row[1], clip)
    clip.label = clip.name
    out.voices[#out.voices + 1] = clip
    for k = 4, #row do
      out.byText[row[k]] = clip
    end
    local n = tonumber(row[1])
    if n then
      out.numbers[n] = clip
      out.byName[string.lower(COUNTDOWN_PREFIX .. n)] = clip
    end
  end
  return out
end

local function get()
  local pack = _G.RoomForty_SoundPack
  if pack ~= indexedPack then
    indexedPack = pack
    -- A format from a later Toolkit is one we can't read.
    local readable = type(pack) == "table" and pack.format == 1
      and type(pack.alerts) == "table" and type(pack.voice) == "table"
    index = readable and build(pack) or nil
  end
  return index
end

--- The file of one of our sounds by the name lists and plans use, or nil.
function Sounds.Path(name)
  local all = get()
  local entry = all and type(name) == "string" and all.byName[string.lower(name)]
  return entry and entry.path or nil
end

--- The voice clip behind a name picked from a list, or nil for any other sound.
function Sounds.VoiceClip(name)
  local all = get()
  local entry = all and type(name) == "string" and all.byName[string.lower(name)]
  return entry and entry.text and entry or nil
end

--- The voice clip that says this callout text, or nil.
function Sounds.ClipFor(text)
  local all = get()
  local key = all and keyOf(text)
  return key and all.byText[key] or nil
end

--- The voice clip of a countdown number (1 to 10), or nil.
function Sounds.Number(n)
  local all = get()
  return all and all.numbers[n] or nil
end

--- Alert sounds by kind, quiet to loud: `{ name, label }` each. Don't change the list.
function Sounds.Alerts()
  local all = get()
  return all and all.alerts or {}
end

--- Voice clips, the same way.
function Sounds.Voices()
  local all = get()
  return all and all.voices or {}
end

--- Offer the alert sounds to other addons. Voice clips stay out: 609 names would bury
--- everyone's lists.
function Sounds.RegisterMedia()
  local ok, lsm = pcall(_G.LibStub, "LibSharedMedia-3.0", true)
  if not ok or not lsm or type(lsm.Register) ~= "function" then
    return false
  end
  local alerts = Sounds.Alerts()
  for i = 1, #alerts do
    pcall(lsm.Register, lsm, "sound", alerts[i].name, alerts[i].path)
  end
  return #alerts > 0
end

if RF.IsWoW then
  -- By login every addon that brings the library has loaded it.
  local frame = CreateFrame("Frame")
  frame:RegisterEvent("PLAYER_LOGIN")
  frame:SetScript("OnEvent", function()
    Sounds.RegisterMedia()
  end)
end

return Sounds
