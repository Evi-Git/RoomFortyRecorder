-- [RoomForty] Raid break bar + chat lines (QA Q7; Wave 6.1c).
--
-- Only shows what `RoomForty.EncounterBus` says: breaks can come from `/tk break`
-- (here or on another client), or from a BigWigs/DBM break in the same raid.

local RF = _G.RoomForty
local Break = {}
RF.Break = Break

local BAR_WIDTH, BAR_HEIGHT = 268, 28
local BREAK_ICON = "Interface\\Icons\\INV_Misc_Fork&Knife"

local bar = nil
local driver = nil -- ticks while a break runs, else hidden: a hidden frame still gets its events
local total = 0
local endAt = 0

function Break.FormatTime(seconds)
  local s = math.max(0, math.ceil(tonumber(seconds) or 0))
  return string.format("%d:%02d", math.floor(s / 60), s % 60)
end

local function describeLength(seconds)
  local s = math.floor((tonumber(seconds) or 0) + 0.5)
  if s % 60 == 0 then
    return string.format("%d minute%s", s / 60, s == 60 and "" or "s")
  end
  return Break.FormatTime(s)
end

local function shortSender(sender)
  if type(sender) ~= "string" or RF.IsSecret(sender) or sender == "" then
    return nil
  end
  return string.match(sender, "^([^%-]+)") or sender
end

function Break.IsRunning(now)
  return endAt > (now or RF.Now())
end

-- The live bar, and its sample in Move on screen.
local function createBar(name, parent)
  local bar = CreateFrame("Frame", name, parent, "BackdropTemplate")
  bar:SetSize(BAR_WIDTH, BAR_HEIGHT)
  bar.icon = bar:CreateTexture(nil, "ARTWORK")
  bar.icon:SetPoint("TOPLEFT", bar, "TOPLEFT", 1, -1)
  bar.icon:SetSize(BAR_HEIGHT - 2, BAR_HEIGHT - 2)
  bar.icon:SetTexture(BREAK_ICON)

  bar.fill = CreateFrame("StatusBar", nil, bar)
  bar.fill:SetPoint("TOPLEFT", bar, "TOPLEFT", BAR_HEIGHT, -1)
  bar.fill:SetPoint("BOTTOMRIGHT", bar, "BOTTOMRIGHT", -1, 1)
  bar.fill:SetMinMaxValues(0, 1)

  bar.label = bar.fill:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  bar.label:SetPoint("LEFT", bar.fill, "LEFT", 8, 0)
  bar.timer = bar.fill:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  bar.timer:SetPoint("RIGHT", bar.fill, "RIGHT", -6, 0)
  return bar
end

local ANCHOR = { point = "TOP", relPoint = "TOP", savePoint = "TOP", x = 0, y = -190 }

local function ensureBar()
  if bar or not RF.IsWoW then
    return bar
  end
  bar = createBar("RoomFortyBreakBar", UIParent)
  bar:SetFrameStrata("MEDIUM")
  bar:Hide()
  if RF.Mover then
    RF.Mover.RegisterAnchor("breakBar", bar, ANCHOR)
  end
  return bar
end

local function styleBar(bar)
  RF.Theme.ApplyBackdrop(bar, "barBg", "borderHairline")
  RF.Theme.ApplyIconCrop(bar.icon)
  bar.fill:SetStatusBarTexture(RF.Theme.GetBarTexture())
  local col = RF.Theme.GetColor("accentCyan", "accentCyan")
  bar.fill:SetStatusBarColor(col[1], col[2], col[3], 0.48)
  RF.Theme.StyleFontString(bar.label, 12, "textPrimary", "hud")
  RF.Theme.StyleFontString(bar.timer, 12, "accentText", "hud")
  bar.label:SetText("Break")
end

local function draw(now)
  local left = math.max(0, endAt - now)
  bar.fill:SetValue(total > 0 and (left / total) or 1)
  local whole = math.ceil(left)
  if bar._whole ~= whole then
    bar._whole = whole
    bar.timer:SetText(Break.FormatTime(left))
  end
end

--- Show or hide the bar to match the running break and the setting.
function Break.Refresh()
  if not RF.IsWoW then
    return
  end
  if driver then
    driver[endAt > 0 and "Show" or "Hide"](driver)
  end
  ensureBar()
  bar._whole = nil
  styleBar(bar)
  local now = RF.Now()
  draw(now)
  local moving = RF.Preview ~= nil and RF.Preview.IsActive() -- which shows a sample
  bar:SetShown(Break.IsRunning(now) and RF.Profile.Get("core.breakBar") ~= false and not moving)
end

function Break.OnStarted(seconds, breakEndAt, sender)
  total = tonumber(seconds) or 0
  endAt = tonumber(breakEndAt) or (RF.Now() + total)
  if sender == "persisted" then
    RF.Print("Break still running: " .. Break.FormatTime(total) .. " left.")
  else
    local who = shortSender(sender)
    RF.Print("Break: " .. describeLength(total) .. (who and (" (started by " .. who .. ")") or "") .. ".")
  end
  Break.Refresh()
end

function Break.OnCanceled(sender)
  local wasRunning = Break.IsRunning()
  endAt = 0
  if wasRunning then
    local who = shortSender(sender)
    RF.Print("Break ended early" .. (who and (" by " .. who) or "") .. ".")
  end
  Break.Refresh()
end

function Break.OnFinished()
  endAt = 0
  RF.Print("Break is over.")
  -- With our bar off, BigWigs or DBM already announces the end.
  if RF.Audio and RF.Profile.Get("core.breakBar") ~= false then
    RF.Audio.PlayCue({ ttsText = "Break is over" })
  end
  Break.Refresh()
end

--- One frame of the running break (exposed for tests).
function Break.Tick(now)
  if endAt <= 0 then
    return
  end
  if now >= endAt then
    Break.OnFinished()
  elseif bar and bar:IsShown() then
    draw(now)
  end
end

RF.RegisterCallback("BREAK_STARTED", Break, function(_, seconds, breakEndAt, sender)
  Break.OnStarted(seconds, breakEndAt, sender)
end)
RF.RegisterCallback("BREAK_CANCELED", Break, function(_, sender)
  Break.OnCanceled(sender)
end)

if RF.IsWoW then
  driver = CreateFrame("Frame")
  driver:Hide()
  driver:RegisterEvent("PLAYER_LOGIN")
  driver:SetScript("OnEvent", function()
    -- Register and style the bar at login, so a saved place holds from the first break.
    Break.Refresh()
  end)
  local accum = 0
  driver:SetScript("OnUpdate", function(_, elapsed)
    accum = accum + elapsed
    if accum >= 0.1 then
      accum = 0
      Break.Tick(RF.Now())
    end
  end)
  RF.RegisterCallback("SETTING_CHANGED", Break, function(_, key)
    if bar and string.sub(tostring(key or ""), 1, 5) == "core." then
      Break.Refresh()
    end
  end)
  RF.RegisterCallback("PROFILE_CHANGED", Break, function()
    if bar then
      Break.Refresh()
    end
  end)
  for _, event in ipairs({ "PREVIEW_ENTERED", "PREVIEW_EXITED" }) do
    RF.RegisterCallback(event, Break, Break.Refresh)
  end
  if RF.Preview then
    RF.Preview.RegisterGroup({
      id = "break", label = "Break timer", anchorKey = "breakBar", page = "ready", needs = { "core.breakBar" },
      width = BAR_WIDTH, height = BAR_HEIGHT, savePoint = ANCHOR.savePoint, default = ANCHOR, rows = {},
      build = function(stage, samples)
        samples[1] = createBar(nil, stage)
        samples[1]:SetPoint("TOPLEFT", stage, "TOPLEFT", 0, 0)
      end,
      layout = function(_, samples)
        styleBar(samples[1])
        samples[1].fill:SetValue(0.84)
        samples[1].timer:SetText("4:12")
      end,
    })
  end
end

return Break
