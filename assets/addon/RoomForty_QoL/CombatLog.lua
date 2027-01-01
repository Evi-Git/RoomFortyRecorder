-- [RoomForty_QoL] Records the combat log in the kinds of places the player chose: on
-- when you enter one, off a few seconds after you leave. Only what we turned on is
-- turned off again.

local RF = _G.RoomForty
local QoL = RF.QoL
local CombatLog = {}
QoL.CombatLog = CombatLog

local LEAVE_SECONDS = 5
local LOOK_AGAIN_SECONDS = 2 -- when the game doesn't know the difficulty yet
local ADVANCED = "advancedCombatLogging"

local frame, listening = nil, {}
local seen = nil -- the visit on which logging was seen to
local lookingAgain = false
local stopId = 0
local stopping = false
local advancedLater = false -- turn advanced logging on after combat

local function isOn()
  return QoL.IsEnabled() and QoL.Get("qol.autoCombatLog", true) == true
end

-- By difficulty id: the ids of the "Record In" setting.
local BY_DIFFICULTY = {
  raid = { [16] = "raidMythic", [15] = "raidHeroic", [14] = "raidNormal", [17] = "raidFinder" },
  party = { [8] = "keystone", [23] = "dungeonMythic", [2] = "dungeonHeroic", [1] = "dungeonNormal" },
  scenario = { [208] = "delve" },
}

local function pvp(name)
  local fn = type(C_PvP) == "table" and C_PvP[name]
  if type(fn) ~= "function" then return false end
  local ok, yes = pcall(fn)
  return ok and not RF.IsSecret(yes) and yes == true
end

-- What kind of place this is (nil: none we know) and which visit. `unsure` when the
-- game hasn't said the difficulty yet.
local function place()
  if type(IsInInstance) ~= "function" or type(GetInstanceInfo) ~= "function" then return nil end
  local inside, instance = IsInInstance()
  if not inside or RF.IsSecret(instance) then return nil end
  local _, _, difficulty, _, _, _, _, map = GetInstanceInfo()
  local visit = instance .. tostring(RF.SafeNumber(map))
  if instance == "arena" then return "arena", visit end
  if instance == "pvp" then
    if pvp("IsRatedSoloRBG") or pvp("IsSoloRBG") then return "bgBlitz", visit end
    return pvp("IsRatedBattleground") and "bgRated" or "bg", visit
  end
  local list = BY_DIFFICULTY[instance]
  if not list then return nil end
  difficulty = RF.RaidDifficulty(RF.SafeNumber(difficulty))
  if not difficulty or difficulty == 0 then return nil, nil, true end
  return list[difficulty] or (instance == "scenario" and "scenario") or nil, visit
end

-- The kind and the visit when this place is one to record.
local function wanted()
  if not isOn() then return nil end
  local kind, visit = place()
  if not kind then return nil end
  local list = QoL.Get("qol.combatLogIn")
  if RF.Profile.HasChoice(list, kind) then return kind, visit end
  -- A key starts in a Mythic dungeon; the log should be on before it does.
  if kind == "dungeonMythic" and RF.Profile.HasChoice(list, "keystone") then return "keystone", visit end
  return nil
end

local function say(text)
  if QoL.Get("qol.combatLogChat", true) == true then RF.Print(text) end
end

local function nameOf(kind)
  for _, item in ipairs(RF.Profile.SCHEMA) do
    if item.key == "qol.combatLogIn" then return RF.Profile.ChoiceNames(kind, item.options) end
  end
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
  if isOn() or ours() then
    want.ZONE_CHANGED_NEW_AREA = true
    want.PLAYER_DIFFICULTY_CHANGED = true
    want.CHALLENGE_MODE_START = true
    want.PVP_MATCH_ACTIVE = true -- by now the game knows which kind of match it is
  end
  if advancedLater then want.PLAYER_REGEN_ENABLED = true end
  QoL.Listen(frame, listening, want)
end

local function start()
  local kind, visit = wanted()
  if not kind then return end
  local now = logging()
  if now == nil then return end
  if now then
    seen = visit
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
    seen = visit
    setOurs(true)
    say((advanced and "Combat log and Advanced Combat Logging on: " or "Combat log on: ") .. nameOf(kind) .. ".")
  end
  relisten()
end

local stopSoon

local function stop(id)
  if id ~= stopId then return end
  stopping = false
  if wanted() or not ours() then return end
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
  local kind, visit = wanted()
  if kind then
    stopId, stopping = stopId + 1, false
    -- Once per visit: someone who turns it off inside keeps it off until a pull.
    if seen ~= visit then start() end
  else
    seen = nil
    if ours() then stopSoon() end
  end
  relisten()
end

function CombatLog.OnEvent(event, isInitialLogin)
  if event == "PLAYER_REGEN_ENABLED" then
    advancedLater = false
    if isOn() and advancedOff() and turnAdvancedOn() then
      say("Advanced Combat Logging is on.")
    end
    relisten()
    return
  end
  -- A new game session: whatever logs now was not started by us.
  if event == "PLAYER_ENTERING_WORLD" and isInitialLogin == true then setOurs(false) end
  CombatLog.Check()
  if not (isOn() or ours()) then return end -- nothing to look again for
  local _, _, unsure = place()
  if unsure and not lookingAgain then
    lookingAgain = true
    C_Timer.After(LOOK_AGAIN_SECONDS, function()
      lookingAgain = false
      CombatLog.Check()
    end)
  end
end

function CombatLog.Refresh(fromSetting)
  if not frame and RF.IsWoW then
    frame = CreateFrame("Frame")
    frame:SetScript("OnEvent", function(_, event, arg1) CombatLog.OnEvent(event, arg1) end)
  end
  if not isOn() then
    seen, advancedLater = nil, false
  end
  relisten()
  -- At login PLAYER_ENTERING_WORLD follows and does the looking.
  if fromSetting and (isOn() or ours()) then CombatLog.Check() end
end

QoL.WatchSettings(CombatLog, CombatLog.Refresh)
-- The pull timer comes before the pull, so the log has its first line.
RF.RegisterCallback("PULL_STARTED", CombatLog, start)
RF.RegisterCallback("ENCOUNTER_STARTED", CombatLog, start)

return CombatLog
