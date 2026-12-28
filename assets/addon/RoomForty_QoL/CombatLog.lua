-- [RoomForty_QoL] Records the combat log in raids: on when you enter one, off a
-- few seconds after you leave. Only what we turned on is turned off again.

local RF = _G.RoomForty
local QoL = RF.QoL
local CombatLog = {}
QoL.CombatLog = CombatLog

local LEAVE_SECONDS = 5
local ADVANCED = "advancedCombatLogging"

local frame, listening = nil, {}
local seen = false -- logging was seen to on this raid visit
local stopId = 0
local stopping = false
local advancedLater = false -- turn advanced logging on after combat

local function isOn()
  return QoL.IsEnabled() and QoL.Get("qol.autoCombatLog", true) == true
end

local function inRaidInstance()
  if type(IsInInstance) ~= "function" then return false end
  local _, kind = IsInInstance()
  return kind == "raid"
end

-- "We turned it on" is saved, so it holds over a /reload.
local function ours()
  return RF.Profile.GetDB().combatLogOurs == true
end

local function setOurs(value)
  RF.Profile.GetDB().combatLogOurs = value or nil
end

-- True or false; nil when the game won't say.
local function logging(set)
  if type(LoggingCombat) ~= "function" then return nil end
  local ok, now
  if set == nil then ok, now = pcall(LoggingCombat) else ok, now = pcall(LoggingCombat, set) end
  if not ok or RF.IsSecret(now) or type(now) ~= "boolean" then return nil end
  return now
end

local function turn(on)
  local now = logging(on)
  if now == nil then now = logging() end
  return now == on
end

local function advancedOff()
  if type(C_CVar) ~= "table" then return false end
  local ok, value = pcall(C_CVar.GetCVar, ADVANCED)
  return ok and not RF.IsSecret(value) and value ~= nil and value ~= "1"
end

local function turnAdvancedOn()
  pcall(C_CVar.SetCVar, ADVANCED, "1")
  return not advancedOff()
end

local function relisten()
  if not frame then return end
  local want = { PLAYER_ENTERING_WORLD = true }
  if isOn() or ours() then want.ZONE_CHANGED_NEW_AREA = true end
  if advancedLater then want.PLAYER_REGEN_ENABLED = true end
  QoL.Listen(frame, listening, want)
end

local function start()
  if not isOn() or not inRaidInstance() then return end
  local now = logging()
  if now == nil then return end
  if now then
    seen = true
    return
  end
  setOurs(false)
  -- Before the log starts, so its first line already says it is advanced.
  local advanced = false
  if advancedOff() then
    if type(InCombatLockdown) == "function" and InCombatLockdown() then
      advancedLater = true
    else
      advanced = turnAdvancedOn()
    end
  end
  if turn(true) then
    seen = true
    setOurs(true)
    RF.Print(advanced and "Combat log and Advanced Combat Logging on for this raid." or "Combat log on for this raid.")
  end
  relisten()
end

local stopSoon

local function stop(id)
  if id ~= stopId then return end
  stopping = false
  if inRaidInstance() or not ours() then return end
  -- A ghost running back is not leaving.
  if type(UnitIsDeadOrGhost) == "function" and UnitIsDeadOrGhost("player") then
    stopSoon()
    return
  end
  if logging() == false or turn(false) then setOurs(false) end
  relisten()
end

stopSoon = function()
  if stopping then return end
  stopping = true
  stopId = stopId + 1
  local id = stopId
  C_Timer.After(LEAVE_SECONDS, function() stop(id) end)
end

--- Look at where we are and what the log is doing.
function CombatLog.Check()
  if ours() and logging() == false then setOurs(false) end
  if inRaidInstance() then
    stopId, stopping = stopId + 1, false
    -- Once per visit: someone who turns it off inside keeps it off until a pull.
    if not seen then start() end
  else
    seen = false
    if ours() then stopSoon() end
  end
  relisten()
end

function CombatLog.OnEvent(event, isInitialLogin)
  if event == "PLAYER_REGEN_ENABLED" then
    advancedLater = false
    if isOn() and advancedOff() and turnAdvancedOn() then
      RF.Print("Advanced Combat Logging is on.")
    end
    relisten()
    return
  end
  -- A new game session: whatever logs now was not started by us.
  if event == "PLAYER_ENTERING_WORLD" and isInitialLogin == true then setOurs(false) end
  CombatLog.Check()
end

function CombatLog.Refresh(fromSetting)
  if not frame and RF.IsWoW then
    frame = CreateFrame("Frame")
    frame:SetScript("OnEvent", function(_, event, arg1) CombatLog.OnEvent(event, arg1) end)
  end
  if not isOn() then
    seen, advancedLater = false, false
  end
  relisten()
  -- At login PLAYER_ENTERING_WORLD follows and does the looking.
  if fromSetting and isOn() then CombatLog.Check() end
end

QoL.WatchSettings(CombatLog, CombatLog.Refresh)
-- The pull timer comes before the pull, so the log has its first line.
RF.RegisterCallback("PULL_STARTED", CombatLog, start)
RF.RegisterCallback("ENCOUNTER_STARTED", CombatLog, start)

return CombatLog
