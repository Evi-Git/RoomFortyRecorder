-- [RoomForty_Loot] The guild-wide loot setup: answer buttons and the council.
-- Both come from Data.lua, never from anyone's own settings, so whoever leads
-- loot gets the same ones with nothing to set up.

local RF = _G.RoomForty
local Loot = RF.RegisterModule("Loot", {})
RF.Loot = Loot
Loot.Words = {} -- /tk loot <word> -> function(rest), filled by the other files

local Setup = {}
Loot.Setup = Setup

local function answer(id, label, short, kind, on)
  return { id = id, label = label, short = short, kind = kind, on = on }
end

-- Used when the server is too old to send `loot.setup`. In button order.
local BUILTIN = {
  answer("absolute-bis", "Absolute BIS", "BIS", "bis", "gear"),
  answer("major-upgrade", "Major Upgrade", "Major", "upgrade", "gear"),
  answer("minor-upgrade", "Minor Upgrade", "Minor", "upgrade", "gear"),
  answer("1p", "1p", "1p", "tier", "token"),
  answer("2p", "2p", "2p", "tier", "token"),
  answer("4p", "4p", "4p", "tier", "token"),
  answer("catalyze", "Catalyze", "Catalyze", "catalyst", "token"),
  answer("os-m", "OS/M+", "OS/M+", "offspec", "both"),
  answer("tmog", "Tmog", "Tmog", "tmog", "both"),
  answer("pass", "Pass", "Pass", "other", "both"),
}

local function lootData()
  local data = RF.GetData()
  return data and type(data.loot) == "table" and data.loot or nil
end

local function guildSetup()
  local loot = lootData()
  local setup = loot and loot.setup
  if type(setup) == "table" and type(setup.answers) == "table" and #setup.answers > 0
    and type(setup.council) == "table" then
    return setup
  end
  return nil
end

--- Why there is no guild setup, in words a window can show, or nil.
function Setup.Reason()
  if guildSetup() then return nil end
  if not lootData() then return "No guild data yet: sync with the Toolkit, then /reload" end
  return "The guild server needs an update"
end

--- Every answer button, in order.
function Setup.All()
  local setup = guildSetup()
  return setup and setup.answers or BUILTIN
end

--- The buttons for a tier token or for a piece of gear.
function Setup.Answers(isToken)
  local want = isToken and "token" or "gear"
  local out = {}
  for _, a in ipairs(Setup.All()) do
    if a.on == want or a.on == "both" then out[#out + 1] = a end
  end
  return out
end

--- The buttons for gear your class can't wear: its looks, or pass. Nil without a Tmog button.
function Setup.LooksAnswers()
  local out, looks = {}, false
  for _, a in ipairs(Setup.Answers(false)) do
    if a.kind == "tmog" or a.id == "pass" then out[#out + 1] = a end
    looks = looks or a.kind == "tmog"
  end
  return looks and out or nil
end

function Setup.Answer(id)
  for _, a in ipairs(Setup.All()) do
    if a.id == id then return a end
  end
  return nil
end

function Setup.ItemId(itemString)
  return tonumber(string.match(tostring(itemString or ""), "item:(%d+)"))
end

function Setup.IsToken(itemId)
  local loot = lootData()
  local item = loot and type(loot.items) == "table" and loot.items[itemId]
  return type(item) == "table" and item.token == true
end

function Setup.Council()
  local setup = guildSetup()
  return setup and setup.council or {}
end

function Setup.IsCouncil(key)
  if type(key) ~= "string" or key == "" then return false end
  for _, k in ipairs(Setup.Council()) do
    if k == key then return true end
  end
  return false
end

function Setup.AmCouncil()
  return Setup.IsCouncil(RF.GetPlayerKey())
end

return Setup
