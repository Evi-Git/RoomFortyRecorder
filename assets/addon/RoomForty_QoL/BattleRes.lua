-- [RoomForty_QoL] Battle res tracker: charges left and the time to the next one,
-- in raid boss fights and Mythic+ only (Wave 6.4b). Off by default.
--
-- Charges and recharge can be secret in combat. They only go to widgets that
-- accept secrets, and nothing is compared before RF.IsSecret says it may be.

local RF = _G.RoomForty
local QoL = RF.QoL
local BattleRes = {}
QoL.BattleRes = BattleRes

local SPELL_ID = 20484 -- Rebirth: the shared raid and key charges are read through it
local RECHECK_SECONDS = 1.5 -- charges and key state can arrive just after the start
local READ_SECONDS, RETRY_SECONDS = 1, 3 -- reading while up, and while hidden in a fight
local FALLBACK_ICON = "Interface\\Icons\\Spell_Nature_Reincarnation"

local OFF = {}
local IDLE = { ENCOUNTER_START = true, CHALLENGE_MODE_START = true, PLAYER_ENTERING_WORLD = true }
local ACTIVE = {
  ENCOUNTER_START = true, ENCOUNTER_END = true, CHALLENGE_MODE_START = true, CHALLENGE_MODE_COMPLETED = true,
  CHALLENGE_MODE_RESET = true, PLAYER_ENTERING_WORLD = true, SPELL_UPDATE_CHARGES = true,
}

local listener, listening = nil, {}
local wasOn, encounter, keyRunning = false, false, false
local chargesAt, chargesQueued = 0, false
local ticker, period = nil, nil -- reads the charges during a fight
local display

BattleRes.listening = listening

function BattleRes.IsOn()
  return QoL.IsEnabled() and QoL.Get("qol.battleRes", false) == true
end

local function keyActive()
  return C_ChallengeMode ~= nil and C_ChallengeMode.IsChallengeModeActive() == true
end

local function readState()
  encounter, keyRunning = QoL.EncounterInProgress(), keyActive()
end

--- A raid boss fight or a running Mythic+ key.
function BattleRes.InFight()
  if type(IsInInstance) ~= "function" then return false end
  local _, kind = IsInInstance()
  return (kind == "raid" and encounter) or (kind == "party" and keyRunning) or false
end

local function newCooldown(parent)
  local cooldown = CreateFrame("Cooldown", nil, parent, "CooldownFrameTemplate")
  cooldown.noCooldownCount = true -- OmniCC: the game's own numbers are enough
  cooldown:SetDrawEdge(false)
  cooldown:SetDrawBling(false)
  return cooldown
end

local function create(name, parent)
  local d = QoL.CreateIconText(name, parent)
  local texture
  if C_Spell and C_Spell.GetSpellTexture then texture = C_Spell.GetSpellTexture(SPELL_ID) end
  if not RF.IsSecret(texture) and texture == nil then texture = FALLBACK_ICON end
  d.icon:SetTexture(texture)
  d.swipe = newCooldown(d)
  d.swipe:SetAllPoints(d.icon)
  d.swipe:SetHideCountdownNumbers(true)
  -- The time to the next res is a second cooldown with only its numbers, beside
  -- the icon: the client can count a secret recharge down, Lua can't.
  d.timeLeft = newCooldown(d.text)
  d.timeLeft:SetAllPoints(d.text)
  d.timeLeft:SetDrawSwipe(false)
  d.timeLeft:SetHideCountdownNumbers(false)
  d.timeLeft:SetCountdownAbbrevThreshold(3600)
  d.overlay = CreateFrame("Frame", nil, d)
  d.overlay:SetAllPoints(d.icon)
  d.overlay:SetFrameLevel(d.swipe:GetFrameLevel() + 1)
  d.count = d.overlay:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  d.count:SetPoint("CENTER", d.overlay, "CENTER", 0, 0)
  return d
end

local function style(d)
  local font = QoL.LayoutIconText(d, "qol.battleRes", 3.2)
  RF.Theme.StyleFontString(d.count, font + 2, "textPrimary", "hud")
  local countdown = d.timeLeft:GetCountdownFontString()
  RF.Theme.StyleFontString(countdown, font, "textPrimary", "hud")
  QoL.PlaceIconText(d, countdown)
end

local function setCount(d, charges, red)
  local palette = RF.Theme.GetPalette()
  local color = red and palette.statusRed or palette.textPrimary
  d.count:SetText(charges)
  d.count:SetTextColor(color[1], color[2], color[3], 1)
end

local function sample(d)
  setCount(d, "2", false)
  d.swipe:Clear()
  d.timeLeft:Clear()
  d.label:SetText("1:23")
end

-- A duration object may hold secret numbers; only the widget reads them.
local function feed(cooldown, duration)
  if not RF.IsSecret(duration) and duration == nil then
    cooldown:Clear()
  elseif not pcall(cooldown.SetCooldownFromDurationObject, cooldown, duration) then
    cooldown:Clear()
  end
end

--- False when the game gives no charges: show nothing rather than guess.
local function render(d)
  if not (C_Spell and C_Spell.GetSpellCharges) then return false end
  local info = C_Spell.GetSpellCharges(SPELL_ID)
  if RF.IsSecret(info) or type(info) ~= "table" then return false end
  local charges = info.currentCharges
  local secret = RF.IsSecret(charges)
  if not secret and type(charges) ~= "number" then return false end
  setCount(d, charges, not secret and charges == 0)
  d.label:SetText("")
  local duration
  if C_Spell.GetSpellChargeDuration then duration = C_Spell.GetSpellChargeDuration(SPELL_ID) end
  feed(d.swipe, duration)
  feed(d.timeLeft, duration)
  return true
end

local draw

-- Someone else using a res may raise no event for you, so read during the fight:
-- every second while up, more slowly while there is nothing to show yet.
local function setTicking(seconds)
  if period == seconds then return end
  if ticker then ticker:Cancel() end
  ticker, period = nil, seconds
  if seconds then ticker = C_Timer.NewTicker(seconds, function() draw() end) end
end

function draw()
  local d = display.frame
  local live = d ~= nil and not (display.unlocked or display.previewing)
  local fighting = live and BattleRes.IsOn() and BattleRes.InFight()
  local show = fighting and render(d)
  if show then
    d:Show()
  elseif live then
    d:Hide()
  end
  setTicking(show and READ_SECONDS or fighting and RETRY_SECONDS or nil)
end

local function listen(want)
  if listener then QoL.Listen(listener, listening, want) end
end

function BattleRes.Refresh()
  if not BattleRes.IsOn() then
    wasOn = false
    listen(OFF)
  else
    if not listener then
      listener = CreateFrame("Frame")
      listener:SetScript("OnEvent", function(_, event) BattleRes.OnEvent(event) end)
    end
    if not wasOn then
      wasOn = true
      readState()
    end
    listen(BattleRes.InFight() and ACTIVE or IDLE)
  end
  draw()
end

local function resync()
  if BattleRes.IsOn() then
    readState()
    BattleRes.Refresh()
  end
end

local function redrawCharges()
  chargesQueued, chargesAt = false, RF.Now()
  draw()
end

-- While it is hidden this event notices charges turning up before the retry does.
-- It fires for every charge spell you use: read at most once a second.
local function onCharges()
  if period == READ_SECONDS or chargesQueued then return end
  local wait = chargesAt + 1 - RF.Now()
  if wait <= 0 then
    redrawCharges()
  else
    chargesQueued = true
    C_Timer.After(wait, redrawCharges)
  end
end

function BattleRes.OnEvent(event)
  if event == "SPELL_UPDATE_CHARGES" then
    onCharges()
    return
  end
  if event == "PLAYER_ENTERING_WORLD" then
    readState()
  elseif event == "ENCOUNTER_START" then
    encounter = true
  elseif event == "ENCOUNTER_END" then
    encounter = false
  elseif event == "CHALLENGE_MODE_START" then
    keyRunning = true
  elseif event == "CHALLENGE_MODE_COMPLETED" or event == "CHALLENGE_MODE_RESET" then
    keyRunning = false
  end
  BattleRes.Refresh()
  if event == "PLAYER_ENTERING_WORLD" then
    C_Timer.After(RECHECK_SECONDS, resync)
  elseif event == "ENCOUNTER_START" or event == "CHALLENGE_MODE_START" then
    C_Timer.After(RECHECK_SECONDS, BattleRes.Refresh)
  end
end

display = {
  id = "battleRes", label = "Battle Res", buttonWidth = 78, prefix = "qol.battleRes",
  anchorKey = "qolBattleRes", frameName = "RoomFortyQoLBattleRes",
  anchor = { label = "Battle Res", point = "TOPLEFT", relPoint = "CENTER", savePoint = "TOPLEFT", x = 380, y = 150 },
  create = create, style = style, sample = sample, refresh = BattleRes.Refresh,
}
if RF.IsWoW then QoL.RegisterDisplay(display) end

return BattleRes
