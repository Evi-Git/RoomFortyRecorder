-- [RoomForty_QoL] Combat timer: time in this fight as m:ss (Wave 6.4b). Off by
-- default. A boss fight runs from ENCOUNTER_START to ENCOUNTER_END whatever you
-- do in it; other fights follow your own combat. A fight whose start was not
-- seen (/reload, switched on mid-fight) is not shown: no guessed times.

local RF = _G.RoomForty
local QoL = RF.QoL
local CombatTimer = {}
QoL.CombatTimer = CombatTimer

local HOLD_SECONDS = 5 -- how long the final time stays up
local LOAD_SECONDS = 3 -- combat reported this soon after a load was already running
local ICON = "Interface\\Icons\\INV_Misc_PocketWatch_01"

local OFF = {}
local IDLE = { ENCOUNTER_START = true, PLAYER_ENTERING_WORLD = true, PLAYER_REGEN_DISABLED = true }
local IDLE_BOSS = { ENCOUNTER_START = true, PLAYER_ENTERING_WORLD = true }
local BUSY = {
  ENCOUNTER_START = true, ENCOUNTER_END = true, PLAYER_ENTERING_WORLD = true,
  PLAYER_REGEN_DISABLED = true, PLAYER_REGEN_ENABLED = true,
}
local BUSY_BOSS = { ENCOUNTER_START = true, ENCOUNTER_END = true, PLAYER_ENTERING_WORLD = true }

local listener, listening = nil, {}
local wasOn, wasBossOnly = false, false
local encounter = false -- a boss fight is running
local blocked = false -- in a fight whose start was not seen
local startAt, final = nil, nil -- running since / the time being held
local generation = 0
local loadedAt = -LOAD_SECONDS
local perSecond, nextAt = 1, 0
local display

CombatTimer.listening = listening

function CombatTimer.IsOn()
  return QoL.IsEnabled() and QoL.Get("qol.combatTimer", false) == true
end

local function bossOnly()
  return QoL.Get("qol.combatTimerBossOnly", false) == true
end

local function inCombat()
  return InCombatLockdown() == true or UnitAffectingCombat("player") == true
end

function CombatTimer.Format(seconds, tenths)
  local total = math.floor(math.max(0, seconds) * 10 + 0.001)
  local clock = string.format("%d:%02d", math.floor(total / 600), math.floor(total / 10) % 60)
  return tenths and (clock .. "." .. (total % 10)) or clock
end

local function write(d, elapsed)
  d.label:SetText(CombatTimer.Format(elapsed, perSecond == 10))
end

--- Redraw and wait for the next whole second (or tenth) of the fight.
local function tick(d)
  local elapsed = RF.Now() - startAt
  write(d, elapsed)
  nextAt = startAt + (math.floor(elapsed * perSecond + 0.001) + 1) / perSecond
end

local function onUpdate(d)
  if startAt and RF.Now() >= nextAt then tick(d) end
end

local function setColor(d, key)
  local color = RF.Theme.GetPalette()[key]
  d.label:SetTextColor(color[1], color[2], color[3], 1)
end

--- The one place that decides what the live timer shows.
local function show()
  local d = display.frame
  if not d then return end
  if display.unlocked or display.previewing then
    d:SetScript("OnUpdate", nil)
    return
  end
  d:SetScript("OnUpdate", startAt and onUpdate or nil)
  if startAt then
    setColor(d, "textPrimary")
    tick(d)
    d:Show()
  elseif final then
    setColor(d, "accentText")
    write(d, final)
    d:Show()
  else
    d:Hide()
  end
end

local function listen(want)
  if listener then QoL.Listen(listener, listening, want) end
end

local function update()
  if CombatTimer.IsOn() then
    perSecond = QoL.Get("qol.combatTimerTenths", false) == true and 10 or 1
    local busy = startAt or blocked or encounter
    if bossOnly() then
      listen(busy and BUSY_BOSS or IDLE_BOSS)
    else
      listen(busy and BUSY or IDLE)
    end
  else
    listen(OFF)
  end
  show()
end

local function clear()
  startAt, final = nil, nil
  generation = generation + 1
end

local function start(at)
  clear()
  startAt = at
end

local function stop()
  if not startAt then return end
  local lasted = RF.Now() - startAt
  clear()
  if QoL.Get("qol.combatTimerHold", true) == true then
    final = lasted
    local held = generation
    C_Timer.After(HOLD_SECONDS, function()
      if generation == held then
        final = nil
        show()
      end
    end)
  end
end

function CombatTimer.OnEvent(event, isLogin, isReload)
  if not CombatTimer.IsOn() then return end
  if event == "ENCOUNTER_START" then
    -- The pull wins over your own combat starting a moment before it.
    if not (encounter and startAt) then start(RF.Now()) end
    encounter, blocked = true, false
  elseif event == "ENCOUNTER_END" then
    encounter, blocked = false, false
    stop()
  elseif event == "PLAYER_REGEN_DISABLED" then
    if RF.Now() - loadedAt < LOAD_SECONDS then
      blocked = true
    elseif not (bossOnly() or encounter or blocked or startAt) then
      start(RF.Now())
    end
  elseif event == "PLAYER_REGEN_ENABLED" then
    if not encounter then -- in a boss fight this is only you dying
      blocked = false
      stop()
    end
  elseif event == "PLAYER_ENTERING_WORLD" then
    encounter = QoL.EncounterInProgress()
    if isLogin or isReload then
      loadedAt = RF.Now()
      clear()
      blocked = encounter or inCombat()
    elseif not encounter and not inCombat() then -- left a fight that never ended
      blocked = false
      stop()
    end
  end
  update()
end

--- Switched on in the middle of a fight: only a boss pull the core saw is timed.
local function join(fromSetting)
  encounter = QoL.EncounterInProgress()
  local bus = fromSetting and RF.EncounterBus and RF.EncounterBus.GetState()
  if encounter and bus and bus.inEncounter and bus.encounterId then
    start(bus.startedAt)
  else
    blocked = encounter or inCombat()
  end
end

function CombatTimer.Refresh(fromSetting)
  if not CombatTimer.IsOn() then
    wasOn, encounter, blocked = false, false, false
    clear()
  else
    if not listener then
      listener = CreateFrame("Frame")
      listener:SetScript("OnEvent", function(_, ...) CombatTimer.OnEvent(...) end)
    end
    if not wasOn then
      wasOn = true
      join(fromSetting)
    end
    local boss = bossOnly()
    if boss and startAt and not encounter then clear() end
    -- Boss-only mode hears no combat events, so what it last knew is stale.
    if wasBossOnly and not boss then blocked = encounter or inCombat() end
    wasBossOnly = boss
    if QoL.Get("qol.combatTimerHold", true) ~= true then final = nil end
  end
  update()
end

local function create(name, parent)
  local d = QoL.CreateIconText(name, parent)
  d.icon:SetTexture(ICON)
  return d
end

local function style(d)
  QoL.LayoutIconText(d, "qol.combatTimer", 4.4)
end

local function sample(d, t)
  d.label:SetText(CombatTimer.Format(83 + (t or 0), QoL.Get("qol.combatTimerTenths", false) == true))
end

display = {
  id = "combatTimer", label = "Combat Timer", buttonWidth = 92, prefix = "qol.combatTimer",
  anchorKey = "qolCombatTimer", frameName = "RoomFortyQoLCombatTimer",
  anchor = { label = "Combat Timer", point = "TOPLEFT", relPoint = "CENTER", savePoint = "TOPLEFT", x = 380, y = 60 },
  create = create, style = style, sample = sample, refresh = CombatTimer.Refresh, animate = true,
}
if RF.IsWoW then QoL.RegisterDisplay(display) end

return CombatTimer
