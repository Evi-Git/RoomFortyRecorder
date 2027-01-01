-- [RoomForty] Move on screen (`/tk move`, also `/tk preview` and `/tk unlock`).
--
-- Everything we show in a fight stands on the screen with samples, each in a box to
-- drag. A bar at the bottom has the picked one's name, arrows, position, snap, its
-- sizes, Put it back and Done. The live displays are hidden meanwhile (they listen
-- to PREVIEW_ENTERED and PREVIEW_EXITED), so nothing is drawn twice.
--   * `/tk` steps aside and comes back on its page with Done or Escape. The start of a
--     fight ends it too, and then nothing opens.
--   * What is switched off isn't there, unless you come from its page of `/tk`.
--   * A display is a group (`Preview.RegisterGroup`). The five of the reminders are here.
--   * `Preview.PaintStill` draws a group's samples once, standing still, for `/tk`.
-- Positions are kept by Mover.lua.

local RF = _G.RoomForty
local Preview = {}
RF.Preview = Preview

local CYCLE_DURATION = 10.0
local BOX_PAD, TAG_H = 4, 19
local BAR_H, BAR_EDGE = 54, 22
local GRID_STEP = 40

local function num(key, fallback)
  return tonumber(RF.Profile.Get(key)) or fallback
end

local function setting(key, fallback)
  local v = RF.Profile.Get(key)
  if v == nil then return fallback end
  return v
end

-- ---- Pure Lua helpers ------------------------------------------------------

--- Compute deterministic remaining seconds & progress [0..1] on a looping cycle.
function Preview.GetSampleCountdown(cycleTime, offset, duration)
  local dur = math.max(1.0, tonumber(duration) or 8.0)
  local t = ((tonumber(cycleTime) or 0) + (tonumber(offset) or 0)) % CYCLE_DURATION
  local rem = dur - (t % dur)
  if rem < 0 then rem = 0 end
  local progress = rem / dur
  return rem, progress
end

function Preview.FormatRemaining(rem, decThreshold)
  local thresh = tonumber(decThreshold)
  if thresh == nil then thresh = 3 end
  if rem <= 0.05 then
    return "NOW!"
  end
  if rem < thresh then
    return string.format("%.1f", rem)
  end
  return string.format("%d", math.ceil(rem))
end

local function timeLeft(rem)
  return Preview.FormatRemaining(rem, num("reminders.decimalsThreshold", 3))
end

-- ---- The five reminder groups ----------------------------------------------
-- They look as Display.lua draws them, in the same places.

-- Puts item `i` of a stack on the stage.
local function stackItem(item, stage, i, w, h, gap, grow, centered)
  item:SetSize(w, h)
  item:ClearAllPoints()
  local side = centered and "" or "LEFT"
  if grow == "LEFT" then
    item:SetPoint("TOPRIGHT", stage, "TOPRIGHT", -(i - 1) * (w + gap), 0)
  elseif grow == "RIGHT" then
    item:SetPoint("TOPLEFT", stage, "TOPLEFT", (i - 1) * (w + gap), 0)
  elseif grow == "UP" then
    item:SetPoint("BOTTOM" .. side, stage, "BOTTOM" .. side, 0, (i - 1) * (h + gap))
  else
    item:SetPoint("TOP" .. side, stage, "TOP" .. side, 0, -(i - 1) * (h + gap))
  end
end

--- What a stack of `n` covers: left, top, width and height, from the stage's top left
--- corner (as a group's `layout` answers).
function Preview.StackRect(stage, n, w, h, gap, grow)
  if grow == "LEFT" or grow == "RIGHT" then
    local width = n * (w + gap) - gap
    return grow == "LEFT" and stage:GetWidth() - width or 0, 0, width, h
  end
  local height = n * (h + gap) - gap
  return 0, grow == "UP" and height - stage:GetHeight() or 0, w, height
end

local GROW_4 = { { "RIGHT", "Right" }, { "LEFT", "Left" }, { "DOWN", "Down" }, { "UP", "Up" } }
local GROW_2 = { { "DOWN", "Down" }, { "UP", "Up" } }
local TENTHS = { kind = "slider", key = "reminders.decimalsThreshold", label = "Tenths below (seconds)", min = 0, max = 10, step = 1 }
local HIGHLIGHT = { kind = "toggle", key = "reminders.iconGlow", label = "Highlight the last 3 seconds" }

local BARRIER, SPIRIT_LINK = "Interface\\Icons\\Spell_Holy_PowerWordBarrier", "Interface\\Icons\\Spell_Shaman_SpiritLink"

-- In its last seconds, for who wants to see that: as the live reminders do.
local function isUrgent(rem)
  return rem <= 3 and setting("reminders.iconGlow", true) == true
end

local icons = {
  id = "icons", label = "Reminder icons", anchorKey = "remindersIcons", page = "reminders",
  needs = { "modules.Reminders.enabled", "reminders.groupIconsEnabled" },
  items = {
    { name = "Barrier", icon = BARRIER, offset = 0.0, dur = 8.0 },
    { name = "Spirit Link", icon = SPIRIT_LINK, offset = 3.2, dur = 8.0 },
  },
  rows = {
    { kind = "slider", key = "reminders.iconSize", label = "Icon size", min = 28, max = 76, step = 2 },
    { kind = "slider", key = "reminders.iconSpacing", label = "Space between", min = 0, max = 24, step = 2 },
    { kind = "slider", key = "reminders.iconTimerSize", label = "Number size", min = 12, max = 28, step = 1 },
    { kind = "slider", key = "reminders.iconFontSize", label = "Name size", min = 9, max = 20, step = 1 },
    TENTHS,
    { kind = "dropdown", key = "reminders.iconGrowth", label = "New ones go", options = GROW_4 },
    HIGHLIGHT,
    { kind = "toggle", key = "reminders.groupIconsEnabled", label = "Show reminder icons" },
  },
}

function icons.make(stage, sample)
  local item = CreateFrame("Frame", nil, stage, "BackdropTemplate")
  item.icon = item:CreateTexture(nil, "ARTWORK")
  item.icon:SetPoint("TOPLEFT", 1, -1)
  item.icon:SetPoint("BOTTOMRIGHT", -1, 1)
  item.icon:SetTexture(sample.icon)
  item.timer = item:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  item.timer:SetPoint("CENTER", 0, 0)
  item.label = item:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  item.label:SetPoint("TOP", item, "BOTTOM", 0, -2)
  RF.Theme.StyleFontString(item.label, 12, "textPrimary", "hud") -- no text without a font
  item.label:SetText(sample.name)
  return item
end

function icons.layout(stage, samples, sideways)
  local size, space = num("reminders.iconSize", 48), num("reminders.iconSpacing", 8)
  local grow, font = sideways or setting("reminders.iconGrowth", "RIGHT"), num("reminders.iconFontSize", 12)
  local gap = (grow == "UP" or grow == "DOWN") and space + 16 or space
  local nameW = RF.Widgets.IconLabelWidth(size, space, grow)
  for i, item in ipairs(samples) do
    stackItem(item, stage, i, size, size, gap, grow)
    RF.Theme.ApplyBackdrop(item, "bgShell", "borderHairline")
    RF.Theme.ApplyIconCrop(item.icon)
    RF.Theme.StyleFontString(item.timer, num("reminders.iconTimerSize", 18), "textPrimary", "hud")
    RF.Theme.StyleFontString(item.label, font, "textPrimary", "hud")
    item.label:SetWidth(nameW)
    item.label:SetWordWrap(false)
    item.label:SetNonSpaceWrap(false)
    item.label:SetMaxLines(1)
  end
  local l, t, w, h = Preview.StackRect(stage, #samples, size, size, gap, grow)
  local over = math.max(0, nameW - size)
  return l - over / 2, t, w + over, h + font + 6 -- the name under the last one
end

function icons.draw(item, _, rem)
  local urgent = isUrgent(rem)
  item.timer:SetText(timeLeft(rem))
  local c = RF.Theme.GetColor(urgent and "statusAmber" or "textPrimary")
  item.timer:SetTextColor(c[1], c[2], c[3], 1)
  local border = RF.Theme.GetColor(urgent and "statusRed" or "borderHairline")
  item:SetBackdropBorderColor(border[1], border[2], border[3], border[4])
end

local text = {
  id = "text", label = "Reminders", anchorKey = "remindersText", page = "reminders",
  needs = { "modules.Reminders.enabled", "reminders.groupTextEnabled" },
  items = {
    { name = "Barrier", icon = BARRIER, offset = 0.5, dur = 8.0 },
    { name = "Stack on |TInterface\\TargetingFrame\\UI-RaidTargetingIcon_1:16|t Star", offset = 4.5, dur = 8.0 },
  },
  rows = {
    { kind = "slider", key = "reminders.textFontSize", label = "Text size", min = 12, max = 36, step = 1 },
    { kind = "slider", key = "reminders.textSpacing", label = "Space between", min = 2, max = 24, step = 2 },
    TENTHS,
    { kind = "dropdown", key = "reminders.textGrowth", label = "New ones go", options = GROW_2 },
    HIGHLIGHT,
    { kind = "toggle", key = "reminders.groupTextEnabled", label = "Show big text reminders" },
  },
}

function text.make(stage)
  local row = CreateFrame("Frame", nil, stage)
  row.label = row:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  row.label:SetPoint("CENTER", row, "CENTER", 0, 0)
  row.label:SetJustifyH("CENTER")
  return row
end

function text.layout(stage, samples)
  local font, gap, grow = num("reminders.textFontSize", 22), num("reminders.textSpacing", 6), setting("reminders.textGrowth", "DOWN")
  local width = stage:GetWidth()
  for i, row in ipairs(samples) do
    stackItem(row, stage, i, stage:GetWidth(), font + 6, gap, grow, true)
    RF.Theme.StyleFontString(row.label, font, "textPrimary", "hud")
    text.draw(row, text.items[i], text.items[i].dur)
    width = math.max(width, math.ceil(row.label:GetStringWidth()) + 8)
  end
  local l, t, _, h = Preview.StackRect(stage, #samples, width, font + 6, gap, grow)
  return l + (stage:GetWidth() - width) / 2, t, width, h
end

function text.draw(row, sample, rem)
  local urgent = isUrgent(rem)
  local c = RF.Theme.GetColor(urgent and "statusRed" or "textPrimary")
  row.label:SetTextColor(c[1], c[2], c[3], 1)
  local icon = setting("reminders.displayMode", "icontext") ~= "text" and sample.icon or nil
  row.label:SetText(string.format("%s%s  |cff%s(%s)|r", RF.Widgets.InlineIcon(icon), sample.name, urgent and "f87171" or "38bdf8", timeLeft(rem)))
end

local bars = {
  id = "bars", label = "Reminder bars", anchorKey = "remindersBars", page = "reminders",
  needs = { "modules.Reminders.enabled", "reminders.groupBarsEnabled" },
  items = {
    { name = "Power Word: Barrier", icon = BARRIER, offset = 0.0, dur = 9.0 },
    { name = "Spirit Link Totem", icon = SPIRIT_LINK, offset = 2.8, dur = 9.0 },
    { name = "Taunt swap", icon = "Interface\\Icons\\Spell_Nature_Reincarnation", offset = 5.4, dur = 9.0 },
  },
  rows = {
    { kind = "slider", key = "reminders.barWidth", label = "Bar width", min = 160, max = 420, step = 4 },
    { kind = "slider", key = "reminders.barHeight", label = "Bar height", min = 18, max = 44, step = 2 },
    { kind = "slider", key = "reminders.barSpacing", label = "Space between", min = 2, max = 16, step = 2 },
    { kind = "slider", key = "reminders.fontSize", label = "Text size", min = 10, max = 22, step = 1 },
    TENTHS,
    { kind = "dropdown", key = "reminders.growth", label = "New ones go", options = GROW_2 },
    { kind = "toggle", key = "reminders.barTwoLine", label = "Two lines for long names" },
    HIGHLIGHT,
    { kind = "toggle", key = "reminders.groupBarsEnabled", label = "Show reminder bars" },
  },
}

function bars.make(stage, sample)
  local row = CreateFrame("Frame", nil, stage, "BackdropTemplate")
  row.iconFrame = CreateFrame("Frame", nil, row, "BackdropTemplate")
  row.iconFrame:SetPoint("LEFT", row, "LEFT", 0, 0)
  row.iconTex = row.iconFrame:CreateTexture(nil, "ARTWORK")
  row.iconTex:SetPoint("TOPLEFT", 1, -1)
  row.iconTex:SetPoint("BOTTOMRIGHT", -1, 1)
  row.iconTex:SetTexture(sample.icon)
  row.bar = CreateFrame("StatusBar", nil, row)
  row.bar:SetMinMaxValues(0, 1)
  row.bar:SetPoint("TOPLEFT", row.iconFrame, "TOPRIGHT", 1, -1)
  row.bar:SetPoint("BOTTOMRIGHT", row, "BOTTOMRIGHT", -1, 1)
  row.timer = row.bar:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  row.timer:SetPoint("RIGHT", row.bar, "RIGHT", -6, 0)
  row.timer:SetJustifyH("RIGHT")
  row.label = row.bar:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  row.label:SetPoint("LEFT", row.bar, "LEFT", 8, 0)
  row.label:SetPoint("RIGHT", row.timer, "LEFT", -8, 0)
  row.label:SetJustifyH("LEFT")
  RF.Theme.StyleFontString(row.label, 12, "textPrimary", "hud")
  row.label:SetText(sample.name)
  return row
end

function bars.layout(stage, samples)
  local width, height, font = num("reminders.barWidth", 268), num("reminders.barHeight", 26), num("reminders.fontSize", 12)
  local gap, grow = num("reminders.barSpacing", 6), setting("reminders.growth", "DOWN")
  local twoLine = setting("reminders.barTwoLine", false) == true
  if twoLine then height = math.max(height, font * 2 + 10) end
  for i, row in ipairs(samples) do
    stackItem(row, stage, i, width, height, gap, grow)
    RF.Theme.ApplyBackdrop(row, "barBg", "borderHairline")
    row.iconFrame:SetSize(height, height)
    RF.Theme.ApplyBackdrop(row.iconFrame, "bgShell", "borderOuter")
    RF.Theme.ApplyIconCrop(row.iconTex)
    row.bar:SetStatusBarTexture(RF.Theme.GetBarTexture())
    RF.Theme.StyleFontString(row.timer, font, "accentText", "hud")
    RF.Theme.StyleFontString(row.label, font, "textPrimary", "hud")
    row.label:SetWordWrap(twoLine)
    row.label:SetMaxLines(twoLine and 2 or 1)
  end
  return Preview.StackRect(stage, #samples, width, height, gap, grow)
end

function bars.draw(row, _, rem, progress)
  local urgent = isUrgent(rem)
  row.bar:SetValue(progress)
  local fill = RF.Theme.GetColor(urgent and "statusRed" or "accentCyan")
  row.bar:SetStatusBarColor(fill[1], fill[2], fill[3], urgent and 0.62 or 0.48)
  row.timer:SetText(timeLeft(rem))
  local c = RF.Theme.GetColor(urgent and "statusAmber" or "accentText")
  row.timer:SetTextColor(c[1], c[2], c[3], 1)
  local border = RF.Theme.GetColor(urgent and "statusRed" or "borderHairline")
  row:SetBackdropBorderColor(border[1], border[2], border[3], border[4])
end

local circles = {
  id = "circles", label = "Reminder circles", anchorKey = "remindersCircles", page = "reminders",
  needs = { "modules.Reminders.enabled", "reminders.groupCirclesEnabled" },
  items = {
    { name = "Barrier", icon = BARRIER, offset = 1.0, dur = 8.0 },
    { name = "Healthstone", icon = "Interface\\Icons\\INV_Stone_04", offset = 4.2, dur = 8.0 },
  },
  rows = {
    { kind = "slider", key = "reminders.circleSize", label = "Circle size", min = 32, max = 80, step = 2 },
    { kind = "slider", key = "reminders.circleSpacing", label = "Space between", min = 2, max = 24, step = 2 },
    { kind = "slider", key = "reminders.circleFontSize", label = "Text size", min = 9, max = 20, step = 1 },
    TENTHS,
    { kind = "dropdown", key = "reminders.circleGrowth", label = "New ones go", options = GROW_4 },
    HIGHLIGHT,
    { kind = "toggle", key = "reminders.groupCirclesEnabled", label = "Show reminder circles" },
  },
}

function circles.make(stage)
  local item = CreateFrame("Frame", nil, stage)
  item.ring = RF.Widgets.CreateCountdownRing(item)
  item.label = item:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  return item
end

function circles.layout(stage, samples, sideways)
  local size, font = num("reminders.circleSize", 56), num("reminders.circleFontSize", 14)
  local gap, grow = num("reminders.circleSpacing", 10), sideways or setting("reminders.circleGrowth", "DOWN")
  local w, h = RF.Widgets.GetRingCell(size, font)
  for i, item in ipairs(samples) do
    stackItem(item, stage, i, w, h, gap, grow)
    item.ring:Layout(item, size, item.label)
    RF.Theme.StyleFontString(item.label, font, "textPrimary", "hud")
  end
  return Preview.StackRect(stage, #samples, w, h, gap, grow)
end

function circles.draw(item, sample, rem)
  local c = RF.Theme.GetColor(isUrgent(rem) and "statusAmber" or "textPrimary")
  item.ring:SetSwipeColor(c[1], c[2], c[3], 1)
  item.ring:SetRemaining(rem, sample.dur)
  item.label:SetText(RF.Widgets.FormatRingLabel(sample.icon, sample.name, timeLeft(rem)))
end

local NOTE_LINES = {
  personal = "|cff38bdf80:18|r  Aura Mastery\n|cff38bdf80:45|r  Stack on Star\n|cff94a3b81:15|r  Personal defensive",
  all = "|cff38bdf80:18|r  |cfff48cbaTank|r: Taunt swap\n|cff38bdf80:32|r  |cffffffffHealer|r: Barrier\n"
    .. "|cff38bdf80:45|r  |cff0070ddHealer|r: Spirit Link Totem\n|cff94a3b81:05|r  |cff3fc7ebDamage|r: Soak Star",
  text = "|cff38bdf8Phase 1:|r Stack on Star.\n|cff38bdf8Phase 2:|r Bait orbs clockwise.\n|cff94a3b8Intermission:|r Gate on the first knockback.",
}

local note = {
  id = "note", label = "Raid note", anchorKey = "raidNote", page = "note", needs = { "modules.Reminders.enabled", "note.enabled" },
  items = { {} },
  rows = {
    { kind = "dropdown", key = "note.viewMode", label = "Lines", options = { { "personal", "Only mine" }, { "all", "Everyone's" }, { "text", "Written note" } } },
    { kind = "slider", key = "note.width", label = "Width", min = 200, max = 420, step = 4 },
    { kind = "slider", key = "note.fontSize", label = "Text size", min = 9, max = 18, step = 1 },
    { kind = "toggle", key = "note.showOutsideRaid", label = "Also show outside a raid" },
    { kind = "toggle", key = "note.dynamicCountdown", label = "Count down in the fight" },
    { kind = "toggle", key = "note.hidePassed", label = "Hide lines that are done" },
  },
}

function note.make(stage)
  local panel = CreateFrame("Frame", nil, stage, "BackdropTemplate")
  panel:SetPoint("TOPLEFT", stage, "TOPLEFT", 0, 0)
  panel.header = panel:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  panel.header:SetPoint("TOPLEFT", 10, -7)
  panel.body = panel:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  panel.body:SetPoint("TOPLEFT", 10, -25)
  panel.body:SetPoint("BOTTOMRIGHT", -10, 10)
  panel.body:SetJustifyH("LEFT")
  panel.body:SetJustifyV("TOP")
  return panel
end

function note.layout(stage, samples)
  local panel, w, h = samples[1], num("note.width", 276), num("note.height", 210)
  stage:SetSize(w, h)
  panel:SetSize(w, h)
  RF.Theme.ApplyGlassFrame(panel, "bgShell", { specular = true })
  RF.Theme.StyleFontString(panel.header, 11.5, "accentText", "hud")
  panel.header:SetText("RAID NOTE")
  RF.Theme.StyleFontString(panel.body, num("note.fontSize", 12), "textPrimary", "hud")
  panel.body:SetText(NOTE_LINES[setting("note.viewMode", "personal")] or NOTE_LINES.personal)
end

Preview.ANCHORS = { icons, text, bars, circles, note }

for _, def in ipairs(Preview.ANCHORS) do
  local rect = RF.Mover.GetHudAnchorRect(def.anchorKey) -- the live one's
  def.width, def.height, def.savePoint, def.default = rect.width, rect.height, rect.savePoint, rect.default
  function def.build(stage, samples)
    for i, sample in ipairs(def.items) do samples[i] = def.make(stage, sample) end
  end
  if def.draw then
    function def.update(samples, t)
      for i, item in ipairs(samples) do
        local sample = def.items[i]
        def.draw(item, sample, Preview.GetSampleCountdown(t, sample.offset, sample.dur))
      end
    end
  end
end

-- ---- Groups ----------------------------------------------------------------

local active = false
local cameFrom = nil -- the page `/tk` was on; nil when it wasn't open
local frames = {} -- by group id: its stage on the screen
local selected = nil -- the picked group
local changed = {} -- groups with something changed in Size and look, until the next Enter
local bar, sizes, grid, tickFrame = nil, nil, nil, nil
local elapsedCycle = 0

--- Add a display to Move on screen. `def` needs id, label, anchorKey, width, height,
--- savePoint and default (as Mover takes them), rows (what "Size and look" offers),
--- build(stage, samples) to make the sample widgets once, and layout(stage, samples)
--- to fill, size and style them. layout may return what the samples cover: left, top,
--- width and height, from the stage's top left corner; without, it is the stage.
--- Optional: update(samples, t), 20 times a second; page, the page of `/tk` that picks
--- it; needs, the switches without which it isn't shown in a fight; tagAt, the corner of
--- the box its name stands at, "TOPLEFT" without. Returns false, adding nothing, for a taken id or a missing id, label, anchorKey, default, rows,
--- build or layout.
function Preview.RegisterGroup(def)
  if type(def) ~= "table" or type(def.id) ~= "string" or type(def.label) ~= "string"
    or type(def.anchorKey) ~= "string" or type(def.default) ~= "table" or type(def.rows) ~= "table"
    or type(def.build) ~= "function" or type(def.layout) ~= "function" then
    return false
  end
  for i = 1, #Preview.ANCHORS do
    if Preview.ANCHORS[i].id == def.id then
      return false
    end
  end
  Preview.ANCHORS[#Preview.ANCHORS + 1] = def
  return true
end

--- A group's own code must not take the rest down with it.
local function runGroup(def, fn, ...)
  local ok, a, b, c, d = pcall(fn, ...)
  if ok then
    return a, b, c, d
  end
  if not def.reported then
    def.reported = true
    RF.PrintError(def.label .. " preview failed: " .. tostring(a))
  end
end

local function isOn(def)
  for _, key in ipairs(def.needs or {}) do
    if RF.Profile.Get(key) ~= true then return false end
  end
  return true
end

-- What you would see in a fight, and what you came to place. One switched off in Size and
-- look stays, to switch it on again.
local function isWanted(def)
  return isOn(def) or def == selected or changed[def] or (cameFrom ~= nil and def.page == cameFrom)
end

function Preview.IsActive()
  return active
end

function Preview.GetAnchorConfigs()
  return Preview.ANCHORS
end

function Preview.GetAnchorFrame(id)
  return frames[id]
end

function Preview.GetSelectedId()
  return selected and selected.id or nil
end

--- The group that shows reminders of a style (`reminders.displayMode`).
function Preview.GroupForStyle(style)
  return style == "bar" and bars or style == "icon" and icons or style == "circle" and circles or text
end

--- `def`'s samples in `holder`, once and standing still: one early and one in its last
--- three seconds, side by side where they can be. Only the first when both don't fit.
--- For a page of `/tk`, and only for the reminder groups.
function Preview.PaintStill(holder, def)
  holder.stills = holder.stills or {}
  for _, still in pairs(holder.stills) do still:Hide() end
  local stage = holder.stills[def.id]
  if not stage then
    stage = CreateFrame("Frame", nil, holder)
    stage.samples = {}
    holder.stills[def.id] = stage
    runGroup(def, def.build, stage, stage.samples)
  end
  stage:Show() -- a hidden text may have no size yet
  local l, t, w, h
  for count = 2, 1, -1 do
    local shown = {}
    for i, item in ipairs(stage.samples) do
      item:SetShown(i <= count)
      if i <= count then shown[i] = item end
    end
    stage:SetSize(def.width, def.height)
    l, t, w, h = runGroup(def, def.layout, stage, shown, "RIGHT")
    if not h then return end
    if h <= holder:GetHeight() - 8 then break end
  end
  for i = 1, 2 do
    local rem = i == 1 and 6 or 2.4
    runGroup(def, def.draw, stage.samples[i], def.items[i], rem, rem / def.items[i].dur)
    local ring = stage.samples[i].ring
    if ring and type(ring.Pause) == "function" then ring:Pause() end
  end
  stage:ClearAllPoints()
  stage:SetPoint("TOPLEFT", holder, "TOPLEFT", (holder:GetWidth() - w) / 2 - l, -(holder:GetHeight() - h) / 2 - t)
end

-- ---- "Size and look": the picked group's settings next to it ---------------

local function closeSizes()
  RF.Widgets.CloseAllDropdowns()
  if sizes then sizes:Hide() end
end

function Preview.GetOpenSizesId()
  return sizes and sizes:IsShown() and sizes.def.id or nil
end

local function createSizesRow(parent)
  local row = CreateFrame("Frame", nil, parent)
  row:SetWidth(288)
  row.lbl = row:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  RF.Theme.StyleFontString(row.lbl, 13, "textSoft", "window")
  row.slider = RF.Widgets.CreateSliderWithInput(row, { width = 288, compact = true, showMinMax = false })
  row.slider:SetPoint("TOPLEFT", row, "TOPLEFT", 0, -18)
  row.toggle = RF.Widgets.CreateToggleSwitch(row, { compact = true, showLabel = false })
  row.toggle:SetPoint("RIGHT", row, "RIGHT", 0, 0)
  row.dropdown = RF.Widgets.CreateDropdown(row, { width = 160, height = 26, fontSize = 13 })
  row.dropdown:SetPoint("RIGHT", row, "RIGHT", 0, 0)
  return row
end

local function paintSizesRow(row, spec)
  local def = sizes.def -- the row may be another group's by the time a box saves
  local function save(v)
    if not active then return end -- a number half typed when a fight began
    changed[def] = true
    RF.Profile.SetOverride(spec.key, v)
  end
  row.lbl:SetText(spec.label)
  row.lbl:ClearAllPoints()
  row.slider:SetShown(spec.kind == "slider")
  row.toggle:SetShown(spec.kind == "toggle")
  row.dropdown:SetShown(spec.kind == "dropdown")
  if spec.kind == "slider" then
    row.lbl:SetPoint("TOPLEFT", row, "TOPLEFT", 0, 0)
    row.slider:Configure({ min = spec.min, max = spec.max, step = spec.step, value = num(spec.key, spec.min), onChange = save })
    row:SetHeight(46)
  else
    row.lbl:SetPoint("LEFT", row, "LEFT", 0, 0)
    row:SetHeight(28)
    if spec.kind == "toggle" then
      row.toggle:SetValue(setting(spec.key, false) == true, true)
      row.toggle:SetOnChange(save)
    else
      row.dropdown:SetOptions(spec.options)
      row.dropdown:SetValue(setting(spec.key, spec.options[1][1]), true)
      row.dropdown:SetOnChange(save)
    end
  end
  row:Show()
end

local function openSizes(def)
  if not sizes then
    sizes = RF.Widgets.CreateWindowShell({
      name = "RoomFortyMoveSizes", width = 312, height = 340, headerHeight = 38, titleSize = 15,
      clamped = true, strata = "FULLSCREEN_DIALOG",
    })
    sizes.rows = {}
  end
  RF.Widgets.CloseAllDropdowns() -- the rows are shared: a menu left open would be another group's
  sizes.def = def
  sizes.titleText:SetText(def.label)
  local y = -12
  for i, spec in ipairs(def.rows) do
    local row = sizes.rows[i] or createSizesRow(sizes.body)
    sizes.rows[i] = row
    row:ClearAllPoints()
    row:SetPoint("TOPLEFT", sizes.body, "TOPLEFT", 10, y)
    paintSizesRow(row, spec)
    y = y - row:GetHeight() - 6
  end
  for i = #def.rows + 1, #sizes.rows do sizes.rows[i]:Hide() end
  sizes:SetHeight(42 - y + 6)
  -- On the side with more room.
  local box = frames[def.id].box
  sizes:ClearAllPoints()
  if (box:GetCenter() or 0) > (UIParent:GetCenter() or 0) then
    sizes:SetPoint("TOPRIGHT", box, "TOPLEFT", -10, 0)
  else
    sizes:SetPoint("TOPLEFT", box, "TOPRIGHT", 10, 0)
  end
  sizes:Show()
end

-- ---- The names -------------------------------------------------------------

local hangTag

local function rectOf(box)
  local left, top = box:GetLeft(), box:GetTop()
  return left and top and { left, top, left + box:GetWidth(), top - box:GetHeight() }
end

local function covers(a, b)
  return a[1] < b[3] and b[1] < a[3] and a[4] < b[2] and b[4] < a[2]
end

-- Each name goes to the first corner of its box where it covers no other box or name.
local function placeTags()
  local taken, groups = {}, {}
  for _, def in ipairs(Preview.ANCHORS) do
    local f = frames[def.id]
    local rect = f and f:IsShown() and rectOf(f.box)
    if rect then
      groups[#groups + 1] = { f = f, rect = rect, first = def.tagAt or "TOPLEFT" }
      taken[#taken + 1] = rect
    end
  end
  local most = UIParent:GetHeight()
  for _, g in ipairs(groups) do
    local width, found = g.f.tag:GetWidth(), nil
    for _, corner in ipairs({ g.first, "TOPLEFT", "BOTTOMLEFT", "TOPRIGHT", "BOTTOMRIGHT" }) do
      local left = string.find(corner, "RIGHT", 1, true) and g.rect[3] - width or g.rect[1]
      local top = string.find(corner, "TOP", 1, true) and g.rect[2] + 2 + TAG_H or g.rect[4] - 2
      local at, free = { left, top, left + width, top - TAG_H }, top <= most and top - TAG_H >= 0
      for _, other in ipairs(taken) do
        free = free and (other == g.rect or not covers(at, other))
      end
      if free then
        found = { corner, at }
        break
      end
    end
    hangTag(g.f, found and found[1] or g.first)
    if found then taken[#taken + 1] = found[2] end
  end
end

-- ---- The bar and the picked box --------------------------------------------

local function savedAnchor(def)
  return RF.Profile.GetAnchor(def.anchorKey, def.default)
end

local function paintBox(def)
  local f = frames[def.id]
  local on, picked = isOn(def), def == selected
  f:SetAlpha((on or picked) and 1 or 0.55)
  local edge = RF.Theme.GetColor(picked and "accentCyan" or f.hovered and "accentText" or "textSecondary")
  local bg = RF.Theme.GetColor(picked and "bgAccentBtn" or "bgShell")
  RF.Theme.ApplyBackdrop(f.box, "bgShell", "borderHairline")
  f.box:SetBackdropColor(bg[1], bg[2], bg[3], picked and 0.6 or 0.4)
  f.box:SetBackdropBorderColor(edge[1], edge[2], edge[3], picked and 1 or 0.8)
  RF.Theme.ApplyBackdrop(f.tag, picked and "bgToggleOn" or "bgShell", picked and "accentCyan" or "borderHairline")
  f.tag.label:SetText(on and def.label or def.label .. " (off)")
  f.tag:SetWidth(math.ceil(f.tag.label:GetStringWidth()) + 14)
end

-- At the bottom, or on top while the picked box is down there.
local function dockBar()
  local box = frames[selected.id].box
  local left, top = box:GetLeft(), box:GetTop()
  local width, height = box:GetWidth(), box:GetHeight()
  local under = false
  if left and top then
    local reach, middle = bar:GetWidth() / 2, UIParent:GetCenter()
    under = top - height < BAR_EDGE + BAR_H + 8 and left < middle + reach and left + width > middle - reach
  end
  bar:ClearAllPoints()
  bar:SetPoint(under and "TOP" or "BOTTOM", UIParent, under and "TOP" or "BOTTOM", 0, under and -BAR_EDGE or BAR_EDGE)
end

local function whole(v)
  return math.floor((v or 0) + 0.5)
end

local function paintBar()
  if not bar or not selected then return end
  local at = savedAnchor(selected)
  bar.name:SetText(selected.label)
  bar.updating = true
  bar.xBox:SetText(tostring(whole(at.x)))
  bar.yBox:SetText(tostring(whole(at.y)))
  bar.updating = false
  bar.snapBtn:SetLabel(string.format("Snap to %d px", num("core.snapSize", 10)))
  bar.snapBtn:SetActiveState(RF.Profile.Get("core.snapGrid") == true)
  bar.sizesBtn:SetEnabledState(#selected.rows > 0)
  bar.backBtn:SetEnabledState(at ~= selected.default)
  bar.Arrange()
  dockBar()
end

function Preview.Select(id)
  local def = nil
  for _, d in ipairs(Preview.ANCHORS) do
    if d.id == id and frames[id] then def = d end
  end
  if not def then return end
  selected = def
  frames[id]:Show() -- first: a hidden name has no size
  for _, d in ipairs(Preview.ANCHORS) do
    if frames[d.id] and frames[d.id]:IsShown() then paintBox(d) end
  end
  frames[id]:Raise() -- over one it shares a place with
  if sizes and sizes:IsShown() and sizes.def ~= def then
    if #def.rows > 0 then openSizes(def) else closeSizes() end
  end
  placeTags()
  paintBar()
end

local function applyPosition(def)
  RF.Mover.ApplyAnchor(def.anchorKey) -- the live one, hidden meanwhile
  frames[def.id].SyncPosition()
  placeTags()
  paintBar()
end

--- Moves the picked group to `x`, `y`; nil leaves one as it is. The place it has already
--- saves nothing, so one that never moved keeps following the default.
function Preview.SetPosition(x, y)
  if not selected then return end
  local at = savedAnchor(selected)
  local newX, newY = whole(tonumber(x) or at.x), whole(tonumber(y) or at.y)
  if newX == whole(at.x) and newY == whole(at.y) then
    paintBar() -- what was typed may not be a number
    return
  end
  RF.Profile.SetAnchor(selected.anchorKey, at.point, at.relPoint, newX, newY)
  applyPosition(selected)
end

--- One press of an arrow: to the next line of the grid, or with Shift or without the
--- grid by a pixel (without the grid, Shift is 10).
function Preview.Nudge(dx, dy)
  if not selected then return end
  local shift = type(_G.IsShiftKeyDown) == "function" and _G.IsShiftKeyDown() == true
  local snap, step = RF.Profile.Get("core.snapGrid") == true, num("core.snapSize", 10)
  local function moved(value, dir)
    if dir == 0 then
      return value
    elseif snap and not shift then
      return (dir > 0 and math.floor(value / step) + 1 or math.ceil(value / step) - 1) * step
    end
    return value + dir * (shift and not snap and 10 or 1)
  end
  local at = savedAnchor(selected)
  Preview.SetPosition(moved(at.x or 0, dx), moved(at.y or 0, dy))
end

local function coordinate(name, axis)
  local label = bar:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  RF.Theme.StyleFontString(label, 14, "textSoft", "window")
  label:SetText(name)
  local cancel = false
  local box = RF.Widgets.CreateEditBox(bar, {
    width = 54, height = 28, fontSize = 13.5,
    onEnter = function(_, self) self:ClearFocus() end, -- which saves
    onEscape = function()
      cancel = true
      paintBar()
    end,
  })
  box:SetJustifyH("CENTER")
  box:HookScript("OnEditFocusLost", function(self)
    if cancel then
      cancel = false
    elseif active and not bar.updating then -- not when a fight took the bar away
      Preview.SetPosition(axis == "x" and self:GetText() or nil, axis == "y" and self:GetText() or nil)
    end
  end)
  box:SetPoint("LEFT", label, "RIGHT", 5, 0)
  return label, box
end

local function ensureBar()
  if bar then return end
  local W = RF.Widgets
  bar = CreateFrame("Frame", "RoomFortyMoveBar", UIParent, "BackdropTemplate")
  bar:SetHeight(BAR_H)
  bar:SetFrameStrata("FULLSCREEN")
  bar:SetFrameLevel(100) -- above the names of the boxes
  bar:EnableMouse(true) -- a click between two buttons doesn't reach what is behind
  RF.Theme.ApplyGlassFrame(bar, "bgShell", { specular = true })
  bar:Hide()
  W.CloseOnEscape(bar, function() Preview.Done() end)

  -- In a row, from the left. Without a width it is a button, as wide as its words.
  local parts = {}
  local function put(widget, width, gap)
    parts[#parts + 1] = { widget, width, gap }
  end
  function bar.Arrange()
    local x = 16
    for _, part in ipairs(parts) do
      part[1]:SetPoint("LEFT", bar, "LEFT", x, 0)
      x = x + (part[2] or part[1]:GetWidth()) + part[3]
    end
    bar:SetWidth(x)
  end
  local function button(label, width, tip, onClick, variant)
    return W.CreateButton(bar, { label = label, width = width, height = 32, fontSize = 14, variant = variant, tooltip = tip, onClick = onClick })
  end
  bar.name = bar:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  bar.name:SetWidth(124)
  bar.name:SetJustifyH("LEFT")
  bar.name:SetWordWrap(false)
  RF.Theme.StyleFontString(bar.name, 15.5, "textPrimary", "window")
  put(bar.name, 124, 10)
  bar.arrows = {}
  for i, a in ipairs({ { "left", -1, 0 }, { "up", 0, 1 }, { "down", 0, -1 }, { "right", 1, 0 } }) do
    bar.arrows[a[1]] = W.CreateButton(bar, {
      arrow = a[1], width = 30, height = 30, tooltip = "One step. With Shift one pixel, or 10 without the grid.",
      onClick = function() Preview.Nudge(a[2], a[3]) end,
    })
    put(bar.arrows[a[1]], 30, i == 4 and 14 or 3)
  end
  local xLabel, yLabel
  xLabel, bar.xBox = coordinate("X", "x")
  put(xLabel, 68, 8)
  yLabel, bar.yBox = coordinate("Y", "y")
  put(yLabel, 68, 14)
  bar.snapBtn = button("", 106, "Drag and step along a grid. The step is on the page Fonts and look.", function()
    RF.Profile.SetOverride("core.snapGrid", RF.Profile.Get("core.snapGrid") ~= true)
  end)
  put(bar.snapBtn, nil, 8)
  bar.sizesBtn = button("Size and look", 106, nil, function()
    if Preview.GetOpenSizesId() == selected.id then closeSizes() else openSizes(selected) end
  end)
  put(bar.sizesBtn, nil, 8)
  bar.backBtn = button("Put it back", 92, "Where it was at first.", function()
    RF.Profile.ResetAnchor(selected.anchorKey)
    applyPosition(selected)
  end)
  put(bar.backBtn, nil, 8)
  bar.doneBtn = button("Done", 70, "Escape does the same.", function() Preview.Done() end, "accent")
  put(bar.doneBtn, nil, 14)
  bar.Arrange()
end

-- The screen a little darker, with lines from its middle.
local function ensureGrid()
  if not grid then
    grid = CreateFrame("Frame", "RoomFortyMoveGrid", UIParent)
    grid:SetAllPoints(UIParent)
    grid:SetFrameStrata("BACKGROUND")
    grid:Hide()
    local dim = grid:CreateTexture(nil, "BACKGROUND")
    dim:SetAllPoints(grid)
    dim:SetColorTexture(0.027, 0.047, 0.071, 0.34)
    grid.lines = {}
  end
  local w, h = UIParent:GetWidth(), UIParent:GetHeight()
  if grid.w == w and grid.h == h then return end
  grid.w, grid.h = w, h
  local used = 0
  local function line(across, offset)
    used = used + 1
    local tex = grid.lines[used] or grid:CreateTexture(nil, "BORDER")
    grid.lines[used] = tex
    local c = RF.Theme.GetColor("accentText")
    tex:SetColorTexture(c[1], c[2], c[3], offset == 0 and 0.32 or 0.09)
    tex:ClearAllPoints()
    if across then tex:SetSize(w, 1) else tex:SetSize(1, h) end
    tex:SetPoint("CENTER", grid, "CENTER", across and 0 or offset, across and offset or 0)
    tex:Show()
  end
  for _, across in ipairs({ false, true }) do
    local reach = math.floor((across and h or w) / 2 / GRID_STEP)
    for i = -reach, reach do line(across, i * GRID_STEP) end
  end
  for i = used + 1, #grid.lines do grid.lines[i]:Hide() end
end

-- ---- A group on the screen -------------------------------------------------

-- The name on a corner of its box, outside it.
local CORNERS = {
  TOPLEFT = { "BOTTOMLEFT", 0, 2 }, TOPRIGHT = { "BOTTOMRIGHT", 0, 2 },
  BOTTOMLEFT = { "TOPLEFT", 0, -2 }, BOTTOMRIGHT = { "TOPRIGHT", 0, -2 },
}

function hangTag(f, corner)
  local c = CORNERS[corner]
  f.tag:ClearAllPoints()
  f.tag:SetPoint(c[1], f.box, corner, c[2], c[3])
end

local function createStage(def)
  -- The stage is the live display's own frame: same size, same corner. The box stands
  -- around what the samples cover.
  local f = CreateFrame("Frame", "RoomFortyPreviewAnchor_" .. def.id, UIParent)
  f:SetSize(def.width, def.height)
  f:SetFrameStrata("DIALOG")
  f:SetMovable(true)
  f:SetClampedToScreen(true) -- one that was off the screen is in reach again
  f.samples = {}

  local function handle()
    local part = CreateFrame("Frame", nil, f, "BackdropTemplate")
    part:EnableMouse(true)
    part:RegisterForDrag("LeftButton")
    part:SetScript("OnEnter", function()
      f.hovered = true
      paintBox(def)
    end)
    part:SetScript("OnLeave", function()
      f.hovered = false
      paintBox(def)
    end)
    part:SetScript("OnHide", function() f.hovered = false end)
    part:SetScript("OnMouseDown", function() Preview.Select(def.id) end)
    part:SetScript("OnDragStart", function()
      if type(InCombatLockdown) == "function" and InCombatLockdown() then return end
      Preview.Select(def.id)
      f:StartMoving()
    end)
    part:SetScript("OnDragStop", function()
      f:StopMovingOrSizing()
      if not active then return end -- a fight took it away
      RF.Mover.SaveFramePosition(def.anchorKey, f, def.savePoint) -- along the grid
      applyPosition(def)
    end)
    return part
  end
  local box = handle()
  box:SetFrameLevel(f:GetFrameLevel())
  f.box = box

  -- Above every box, so one that lies under another can still be picked and dragged.
  local tag = handle()
  tag:SetFrameStrata("FULLSCREEN")
  tag:SetHeight(TAG_H)
  tag.label = tag:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  tag.label:SetPoint("LEFT", tag, "LEFT", 7, 0)
  RF.Theme.StyleFontString(tag.label, 13, "textPrimary", "window")
  f.tag = tag

  hangTag(f, def.tagAt or "TOPLEFT")

  runGroup(def, def.build, f, f.samples)

  function f.SyncPosition()
    local at = savedAnchor(def)
    f:ClearAllPoints()
    f:SetPoint(at.point or def.savePoint, UIParent, at.relPoint or at.point or "CENTER", at.x or 0, at.y or 0)
  end

  function f.ApplyLayout()
    local l, t, w, h = runGroup(def, def.layout, f, f.samples)
    if not h then
      l, t, w, h = 0, 0, f:GetWidth(), f:GetHeight()
    end
    box:ClearAllPoints()
    box:SetPoint("TOPLEFT", f, "TOPLEFT", l - BOX_PAD, t + BOX_PAD)
    box:SetSize(w + 2 * BOX_PAD, h + 2 * BOX_PAD)
    paintBox(def)
    f.UpdateSamples(elapsedCycle) -- at once, or the numbers would jump at every change
  end

  function f.UpdateSamples(t)
    if def.update then runGroup(def, def.update, f.samples, t) end
  end
  return f
end

--- Build a group the first time, then place, fill and show it.
local function showGroup(def)
  local f = frames[def.id] or createStage(def)
  frames[def.id] = f
  f.SyncPosition()
  f:Show() -- a hidden text may have no size yet
  f.ApplyLayout()
  f:SetShown(isWanted(def))
  return true
end

local function refreshAll()
  for _, def in ipairs(Preview.ANCHORS) do
    local f = frames[def.id]
    if f then
      f.SyncPosition()
      f:Show()
      f.ApplyLayout()
      f:SetShown(isWanted(def))
    end
  end
  placeTags()
  paintBar()
end

local function ensureTicker()
  if tickFrame then return end
  tickFrame = CreateFrame("Frame")
  tickFrame:Hide()
  local accum = 0
  tickFrame:SetScript("OnUpdate", function(_, dt)
    elapsedCycle = (elapsedCycle + (dt or 0)) % CYCLE_DURATION
    accum = accum + (dt or 0)
    if accum < 0.05 then
      return
    end
    accum = 0
    for i = 1, #Preview.ANCHORS do
      local f = frames[Preview.ANCHORS[i].id]
      if f and f:IsShown() then f.UpdateSamples(elapsedCycle) end
    end
  end)
end

-- What to pick first: a display of the page you come from, else your reminders.
local function firstPick()
  for _, def in ipairs(Preview.ANCHORS) do
    if cameFrom and def.page == cameFrom and cameFrom ~= "reminders" and frames[def.id] then return def end
  end
  return Preview.GroupForStyle(RF.Profile.Get("reminders.displayMode"))
end

-- ---- Public API ------------------------------------------------------------

function Preview.Enter()
  if type(InCombatLockdown) == "function" and InCombatLockdown() then
    RF.PrintError("You can't move things in a fight.")
    return false
  end
  if active then
    return true
  end
  cameFrom = RF.Settings and RF.Settings.StepAside() or nil
  selected, changed = nil, {}
  active = true
  elapsedCycle = 0
  if RF.IsWoW then
    ensureGrid()
    ensureBar()
    ensureTicker()
    for _, def in ipairs(Preview.ANCHORS) do
      -- One that can't be shown is left out; the rest still opens.
      if not def.broken and not runGroup(def, showGroup, def) then
        def.broken = true
        frames[def.id] = nil
        local stray = _G["RoomFortyPreviewAnchor_" .. def.id]
        if stray then stray:Hide() end
      end
    end
    grid:Show()
    tickFrame:Show()
    bar:Show() -- first: hidden words have no width, and the buttons are placed by it
    Preview.Select(firstPick().id)
  end
  RF.FireCallback("PREVIEW_ENTERED")
  return true
end

--- Ends it and leaves `/tk` closed: for a fight, a test, or another window.
function Preview.Exit()
  if not active then
    return
  end
  active, cameFrom = false, nil
  if RF.IsWoW then
    closeSizes()
    tickFrame:Hide()
    grid:Hide()
    bar:Hide()
    for _, f in pairs(frames) do
      f:StopMovingOrSizing()
      f:Hide()
    end
  end
  RF.FireCallback("PREVIEW_EXITED")
end

--- Ends it and brings `/tk` back, if that was open before.
function Preview.Done()
  if active and bar then -- a number still being typed counts
    bar.xBox:ClearFocus()
    bar.yBox:ClearFocus()
    for _, row in ipairs(sizes and sizes.rows or {}) do row.slider.editBox:ClearFocus() end
  end
  local back = active and cameFrom ~= nil
  Preview.Exit()
  if back then RF.Settings.ComeBack() end
end

function Preview.Toggle()
  if active then
    Preview.Done()
  else
    Preview.Enter()
  end
end

if RF.IsWoW then
  local ev = CreateFrame("Frame")
  ev:RegisterEvent("PLAYER_REGEN_DISABLED")
  ev:SetScript("OnEvent", Preview.Exit)
  RF.RegisterCallback("SETTING_CHANGED", Preview, function()
    if active then refreshAll() end
  end)
  RF.RegisterCallback("PROFILE_CHANGED", Preview, function()
    if not active then return end
    refreshAll()
    -- Filled again too, also a box being typed in: that number was for the profile before.
    if Preview.GetOpenSizesId() then openSizes(sizes.def) end
  end)
end

return Preview
