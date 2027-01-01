-- [RoomForty_Auras] Module bootstrap: which display runs on which unit, and when.
-- Blizzard's AuraContainer frames find and draw the auras; we never read one.
-- Switched off, it makes no frame and registers no event.

local RF = _G.RoomForty
local Auras = RF.GetModule("Auras") or RF.RegisterModule("Auras", {})
RF.Auras = Auras

local WORLD_EVENT = "PLAYER_ENTERING_WORLD"
local ROSTER_EVENTS = { "GROUP_ROSTER_UPDATE", "PLAYER_ROLES_ASSIGNED" }
local FIGHT_EVENT, SPEC_EVENT = "PLAYER_REGEN_DISABLED", "ACTIVE_PLAYER_SPECIALIZATION_CHANGED"
local NAME_EVENT = "UNIT_NAME_UPDATE" -- raid frames sorted by name are sorted again
local DIFFICULTY_EVENT = "PLAYER_DIFFICULTY_CHANGED"
-- Blizzard locks the buttons while auras are secret. A changed look waits for these.
local RETRY_EVENTS = { "ADDON_RESTRICTION_STATE_CHANGED", "PLAYER_REGEN_ENABLED" }

local frame = nil
local registered = {}
local wasOn = nil -- nil until the login's first look
local due = false -- the group or a role changed, and the pictures are not planned again yet

function Auras.IsOn()
  return RF.IsModuleEnabled("Auras") == true
end

local function inPlace()
  local where = RF.Profile.Get("auras.where")
  if where == "everywhere" then return true end
  if type(IsInInstance) ~= "function" then return false end
  local ok, inside, kind = pcall(IsInInstance)
  if not ok or RF.IsSecret(inside) or RF.IsSecret(kind) then return false end
  if where == "instances" then return kind == "party" or kind == "raid" end -- no delves, arenas or battlegrounds
  return kind == "raid"
end

local function listen(events, want)
  if want and not frame then
    if type(CreateFrame) ~= "function" then return end
    frame = CreateFrame("Frame")
    frame:SetScript("OnEvent", function(_, event, unit) Auras.OnEvent(event, unit) end)
  end
  if not frame then return end
  for _, event in ipairs(events) do
    if want and not registered[event] then
      registered[event] = pcall(frame.RegisterEvent, frame, event)
    elseif not want and registered[event] then
      pcall(frame.UnregisterEvent, frame, event)
      registered[event] = nil
    end
  end
end

-- Healers.lua and Pictures.lua came with an update, and the game finds a new file only
-- after a restart. Until then the rest works without them.
local function healers(what, ...)
  return Auras.Healers and Auras.Healers[what](...)
end
local function pictures(what, ...)
  return Auras.Pictures and Auras.Pictures[what](...)
end

-- Names change all the time on nameplates, bosses and pets.
local function isGroupUnit(unit)
  if RF.IsSecret(unit) or type(unit) ~= "string" then return false end
  return unit == "player" or string.match(unit, "^raid%d+$") ~= nil or string.match(unit, "^party%d+$") ~= nil
end

--- Hear about the end of a fight only while something waits for it.
function Auras.WatchPending()
  listen(RETRY_EVENTS, Auras.Display.IsPending() or pictures("IsPending") or healers("IsPending"))
end

local function tellAboutOthers()
  local nsrt = type(C_AddOns) == "table" and type(C_AddOns.IsAddOnLoaded) == "function"
    and C_AddOns.IsAddOnLoaded("NorthernSkyRaidTools")
  if not _G.BigWigsLoader and not nsrt then return end
  RF.Print("BigWigs or NSRT can show the same debuffs. Switch one of them off.")
end

--- Apply the on/off switch and the settings. Safe to call at any time.
function Auras.Refresh()
  if not RF.IsWoW then return end
  local on = Auras.IsOn()
  local forHealers = on and (RF.Profile.Get("auras.glow") == true or RF.Profile.Get("auras.overview") == true)
  local byRule = on and pictures("IsWanted")
  listen({ WORLD_EVENT }, on)
  listen(ROSTER_EVENTS, forHealers or byRule or on and RF.Profile.Get("auras.cotank") == true)
  -- At a fight's start, a look still to come is made before the buttons lock.
  listen({ FIGHT_EVENT }, forHealers or byRule)
  listen({ NAME_EVENT }, forHealers or on and pictures("AnyOnRaid"))
  listen({ SPEC_EVENT }, forHealers or byRule)
  listen({ DIFFICULTY_EVENT }, byRule)
  if on and wasOn == false then tellAboutOthers() end -- switched on, not logged in with it on
  wasOn = on
  local active = on and inPlace()
  Auras.Display.Update(active)
  pictures("Update", active) -- before the healers, who draw the ones on raid frames
  healers("Update", active)
  Auras.WatchPending()
end

--- Plan the pictures now, if that waits for the next frame.
function Auras.Settle()
  if not due then return end
  due = false
  pictures("Update", Auras.IsOn() and inPlace())
end

-- Events that arrive together lead to one planning, in the next frame. A look of the healers
-- makes it on the way.
local function planSoon()
  local queued = due
  due = true
  if healers("Later") or queued then return end
  C_Timer.After(0, function()
    Auras.Settle()
    Auras.WatchPending()
  end)
end

function Auras.OnEvent(event, unit)
  if event == "PLAYER_REGEN_ENABLED" or event == "ADDON_RESTRICTION_STATE_CHANGED" then
    Auras.Display.Retry()
    pictures("Retry")
    healers("Retry")
  elseif event == WORLD_EVENT then
    Auras.Refresh()
  elseif event == FIGHT_EVENT then
    Auras.Settle()
    healers("OnFightStart")
  elseif event == SPEC_EVENT then
    pictures("Update", Auras.IsOn() and inPlace())
    healers("Later", true)
  elseif event == NAME_EVENT then
    if isGroupUnit(unit) then healers("Later") end
  else
    Auras.Display.UpdateCoTank(Auras.IsOn() and inPlace())
    if pictures("IsWanted") then planSoon() else healers("Later") end
  end
  Auras.WatchPending()
end

Auras.OnEnable = Auras.Refresh
Auras.OnDisable = Auras.Refresh

RF.RegisterCallback("CORE_READY", Auras, Auras.Refresh)
RF.RegisterCallback("PROFILE_CHANGED", Auras, Auras.Refresh)
RF.RegisterCallback("SETTING_CHANGED", Auras, function(_, key)
  key = tostring(key or "")
  -- `core.*` too: fonts, bar texture and icon crop are part of the look.
  if string.sub(key, 1, 6) == "auras." or string.sub(key, 1, 14) == "modules.Auras."
    or string.sub(key, 1, 5) == "core." then
    Auras.Refresh()
  end
end)
-- The boss says which pictures show. ENCOUNTER_RECOVERED comes after a /reload in a fight.
local function onBoss()
  pictures("OnBoss")
  healers("OnBoss")
  Auras.WatchPending()
end
for _, event in ipairs({ "ENCOUNTER_STARTED", "ENCOUNTER_RECOVERED", "ENCOUNTER_ENDED" }) do
  RF.RegisterCallback(event, Auras, onBoss)
end
local function setPreviewing(on)
  Auras.Display.SetPreviewing(on)
  pictures("SetPreviewing", on)
  healers("SetPreviewing", on)
end
RF.RegisterCallback("PREVIEW_ENTERED", Auras, function() setPreviewing(true) end)
RF.RegisterCallback("PREVIEW_EXITED", Auras, function() setPreviewing(false) end)
