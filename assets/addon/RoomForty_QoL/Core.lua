-- [RoomForty_QoL] Module bootstrap, setting helpers, and secret-safe utilities (Wave 6.4a).

local RF = _G.RoomForty
local QoL = {}
RF.QoL = QoL

function QoL.IsEnabled()
  if type(RF.IsModuleEnabled) == "function" then
    return RF.IsModuleEnabled("QoL") == true
  end
  return RF.Profile and type(RF.Profile.Get) == "function" and RF.Profile.Get("modules.QoL.enabled") == true or false
end

function QoL.Get(key, fallback)
  if RF.Profile and type(RF.Profile.Get) == "function" then
    local val = RF.Profile.Get(key)
    if val ~= nil then return val end
  end
  return fallback
end

function QoL.ShortName(name)
  if RF.IsSecret(name) or type(name) ~= "string" then return "" end
  local trimmed = RF.Trim(name)
  if trimmed == "" then return "" end
  return RF.Trim(string.match(trimmed, "^([^%-]+)") or trimmed)
end

-- The look every display shares (the General page).
local LOOK_KEYS = {
  ["core.hudFont"] = true, ["core.fontOutline"] = true, ["core.fontShadow"] = true,
  ["core.iconBorder"] = true, ["core.iconZoom"] = true,
}

--- Call `refresh(false)` at login and `refresh(true)` whenever a setting or the
--- profile may have changed what a QoL feature should do.
function QoL.WatchSettings(owner, refresh)
  RF.RegisterCallback("CORE_READY", owner, function() refresh(false) end)
  RF.RegisterCallback("PROFILE_CHANGED", owner, function() refresh(true) end)
  RF.RegisterCallback("SETTING_CHANGED", owner, function(_, key)
    key = tostring(key or "")
    if string.sub(key, 1, 4) == "qol." or key == "modules.QoL.enabled" or LOOK_KEYS[key] then refresh(true) end
  end)
end

--- Register exactly the events in `want`; `have` remembers what is registered.
function QoL.Listen(frame, have, want)
  for event in pairs(have) do
    if not want[event] then
      frame:UnregisterEvent(event)
      have[event] = nil
    end
  end
  for event in pairs(want) do
    if not have[event] then
      frame:RegisterEvent(event)
      have[event] = true
    end
  end
end

function QoL.EncounterInProgress()
  if C_InstanceEncounter and C_InstanceEncounter.IsEncounterInProgress then
    return C_InstanceEncounter.IsEncounterInProgress() == true
  end
  return type(IsEncounterInProgress) == "function" and IsEncounterInProgress() == true
end

-- ---- Movable displays (battle res, combat timer) ---------------------------

local GAP = 4
local OPPOSITE = { RIGHT = "LEFT", LEFT = "RIGHT", TOP = "BOTTOM", BOTTOM = "TOP" }
local TEXT_SIDES = { { "RIGHT", "Right" }, { "LEFT", "Left" }, { "TOP", "Above" }, { "BOTTOM", "Below" } }

--- The body both displays share: an icon and, on one side of it, a text area.
function QoL.CreateIconText(name, parent)
  local d = CreateFrame("Frame", name, parent)
  d.icon = d:CreateTexture(nil, "ARTWORK")
  d.text = CreateFrame("Frame", nil, d)
  d.label = d.text:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  return d
end

--- Put `fs` where the text of `d` goes: against the icon's side of the text area.
function QoL.PlaceIconText(d, fs)
  local side = d.textSide
  fs:ClearAllPoints()
  fs:SetPoint(OPPOSITE[side], d.text, OPPOSITE[side], 0, 0)
  fs:SetJustifyH(side == "RIGHT" and "LEFT" or side == "LEFT" and "RIGHT" or "CENTER")
end

--- Lay `d` out from the settings `<prefix>Size`, `FontSize` and `TextSide`.
--- `chars` is the longest text in font sizes. Returns the font size.
function QoL.LayoutIconText(d, prefix, chars)
  local size = tonumber(QoL.Get(prefix .. "Size")) or 32
  local font = tonumber(QoL.Get(prefix .. "FontSize")) or 16
  local side = QoL.Get(prefix .. "TextSide")
  if not OPPOSITE[side] then side = "RIGHT" end
  local textW, textH = math.ceil(font * chars), font + 6
  local stacked = side == "TOP" or side == "BOTTOM"
  d:SetSize(stacked and math.max(size, textW) or size + GAP + textW,
    stacked and size + GAP + textH or math.max(size, textH))
  d.icon:SetSize(size, size)
  d.icon:ClearAllPoints()
  d.icon:SetPoint(OPPOSITE[side], d, OPPOSITE[side], 0, 0)
  d.text:SetSize(textW, textH)
  d.text:ClearAllPoints()
  d.text:SetPoint(side, d, side, 0, 0)
  d.textSide = side
  QoL.PlaceIconText(d, d.label)
  RF.Theme.ApplyIconCrop(d.icon)
  RF.Theme.StyleFontString(d.label, font, "textPrimary", "hud")
  return font
end

--- Wire a movable display: its anchor, the samples for /rf unlock and Preview,
--- and the Preview gear. `display` gives id, label, buttonWidth, prefix (settings
--- keys), anchorKey, frameName, anchor (default position), create(name, parent),
--- style(frame), sample(frame, t), refresh(fromSetting) and animate. It must not
--- draw over its frame while `unlocked` or `previewing` is set.
function QoL.RegisterDisplay(display)
  local function frame()
    if not display.frame then
      display.frame = display.create(display.frameName, UIParent)
      display.frame:SetFrameStrata("MEDIUM")
      display.frame:Hide()
      display.style(display.frame)
      RF.Mover.RegisterAnchor(display.anchorKey, display.frame, display.anchor)
    end
    return display.frame
  end

  local function sampleLive()
    display.style(frame())
    display.sample(display.frame, 0)
    display.frame:Show()
  end

  QoL.WatchSettings(display, function(fromSetting)
    display.style(frame())
    display.refresh(fromSetting)
    if display.unlocked then sampleLive() end
  end)
  RF.RegisterCallback("MOVER_UNLOCKED", display, function()
    display.unlocked = true
    frame()
    display.refresh(false) -- stops anything running on the live frame
    sampleLive()
  end)
  RF.RegisterCallback("MOVER_LOCKED", display, function()
    display.unlocked = false
    display.refresh(false)
  end)
  RF.RegisterCallback("PREVIEW_ENTERED", display, function()
    display.previewing = true
    if display.frame then
      display.frame:Hide()
      display.refresh(false) -- stops anything running on the live frame
    end
  end)
  RF.RegisterCallback("PREVIEW_EXITED", display, function()
    display.previewing = false
    display.refresh(false)
  end)

  RF.Preview.RegisterGroup({
    id = display.id, anchorKey = display.anchorKey, label = display.label, buttonWidth = display.buttonWidth,
    width = 100, height = 40, savePoint = "TOPLEFT", default = display.anchor,
    rows = {
      { kind = "slider", key = display.prefix .. "Size", label = "Icon Size", min = 20, max = 72, step = 2 },
      { kind = "slider", key = display.prefix .. "FontSize", label = "Text Size", min = 10, max = 32, step = 1 },
      { kind = "dropdown", key = display.prefix .. "TextSide", label = "Text Side", options = TEXT_SIDES },
    },
    build = function(stage, samples)
      samples[1] = display.create(nil, stage)
      samples[1]:SetPoint("TOPLEFT", stage, "TOPLEFT", 0, 0)
    end,
    layout = function(stage, samples)
      local sample = samples[1]
      display.style(sample)
      display.sample(sample, 0)
      stage:SetSize(sample:GetWidth(), sample:GetHeight())
      return false, nil, sample:GetWidth()
    end,
    update = display.animate and function(samples, t) display.sample(samples[1], t) end or nil,
  })
end

function QoL:OnEnable()
  if QoL.Consumables and type(QoL.Consumables.RefreshBanner) == "function" then
    QoL.Consumables.RefreshBanner()
  end
end

function QoL:OnDisable()
  if QoL.Consumables and type(QoL.Consumables.HideBanner) == "function" then
    QoL.Consumables.HideBanner()
  end
end

RF.RegisterModule("QoL", QoL)

return QoL
