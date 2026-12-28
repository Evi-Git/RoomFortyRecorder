-- [RoomForty] 5-Anchor Interactive Preview Mode & Inline Gear Popovers
-- (Wave 6.1c — GQ-11 + TimelineReminders tr-26 / tr-27 layout).
--
-- Features:
--   * One-click Preview Mode (`/rf preview` or Settings header button) hides
--     the settings shell and shows 5 draggable Atmospheric Glass anchors:
--       1. Icons         (`remindersIcons`)
--       2. Big Text      (`remindersText`)
--       3. Bars          (`remindersBars`)
--       4. Circles       (`remindersCircles`)
--       5. Raid Note     (`raidNote`) — w/ live All / Personal / Text view tabs
--   * Top Preview control bar with per-anchor show/hide toggles (TR tr-26) and
--     Exit Preview button.
--   * Each anchor has a crisp gear button opening an inline live-updating
--     `RF.GearPopover` (`RF.SliderWithInput`, `RF.ToggleSwitch`, `RF.Dropdown`)
--     pushed onto the independent Escape stack so Esc closes only the popover.
--   * Looping fake alerts run with zero per-frame table allocations and stop
--     immediately on `PLAYER_REGEN_DISABLED`.

local RF = _G.RoomForty
local Preview = {}
RF.Preview = Preview

local GEAR_ICON = "Interface\\Buttons\\UI-OptionsButton"
local CYCLE_DURATION = 10.0

Preview.ANCHORS = {
  {
    id = "icons",
    anchorKey = "remindersIcons",
    label = "Icons",
    toggleKey = "reminders.groupIconsEnabled",
    width = 180,
    height = 48,
    savePoint = "TOPLEFT",
    default = { point = "TOPLEFT", relPoint = "CENTER", x = -370, y = 194 },
  },
  {
    id = "text",
    anchorKey = "remindersText",
    label = "Big Text",
    toggleKey = "reminders.groupTextEnabled",
    width = 320,
    height = 30,
    savePoint = "TOP",
    default = { point = "TOP", relPoint = "CENTER", x = 0, y = 225 },
  },
  {
    id = "bars",
    anchorKey = "remindersBars",
    label = "Bars",
    toggleKey = "reminders.groupBarsEnabled",
    width = 268,
    height = 28,
    savePoint = "TOPLEFT",
    default = { point = "TOPLEFT", relPoint = "CENTER", x = -414, y = 54 },
  },
  {
    id = "circles",
    anchorKey = "remindersCircles",
    label = "Circles",
    toggleKey = "reminders.groupCirclesEnabled",
    width = 180,
    height = 56,
    savePoint = "TOPLEFT",
    default = { point = "TOPLEFT", relPoint = "CENTER", x = 190, y = 178 },
  },
  {
    id = "note",
    anchorKey = "raidNote",
    label = "On-Screen Raid Note",
    toggleKey = "note.enabled",
    width = 276,
    height = 210,
    savePoint = "TOPLEFT",
    default = { point = "TOPLEFT", relPoint = "LEFT", x = 24, y = 245 },
  },
}

local SAMPLE_ICONS = {
  { name = "Aura Mastery", icon = "Interface\\Icons\\Spell_Holy_AuraMastery", offset = 0.0, dur = 8.0 },
  { name = "Spirit Link", icon = "Interface\\Icons\\Spell_Shaman_SpiritLink", offset = 3.2, dur = 8.0 },
}

local SAMPLE_TEXTS = {
  { text = "Stack on |TInterface\\TargetingFrame\\UI-RaidTargetingIcon_1:16|t Star — Soak", offset = 0.5, dur = 8.0 },
  { text = "Use Personal Defensive", icon = "Interface\\Icons\\Spell_Holy_DivineProtection", offset = 4.5, dur = 8.0 },
}

local SAMPLE_BARS = {
  { name = "Power Word: Barrier", icon = "Interface\\Icons\\Spell_Holy_PowerWordBarrier", offset = 0.0, dur = 9.0 },
  { name = "Soak Guillotine (Left)", icon = "Interface\\TargetingFrame\\UI-RaidTargetingIcon_8", offset = 2.8, dur = 9.0 },
  { name = "Taunt Swap", icon = "Interface\\Icons\\Spell_Nature_Reincarnation", offset = 5.4, dur = 9.0 },
}

local SAMPLE_CIRCLES = {
  { name = "Dispel", icon = "Interface\\Icons\\Spell_Holy_DispelMagic", offset = 1.0, dur = 8.0 },
  { name = "Healthstone", icon = "Interface\\Icons\\INV_Stone_04", offset = 4.2, dur = 8.0 },
}

local active = false
local controlBar = nil
local anchorFrames = {}
local activePopover = nil
local openGearId = nil
local tickFrame = nil
local elapsedCycle = 0
local visibleMask = { icons = true, text = true, bars = true, circles = true, note = true }

-- ---- Groups from other modules ----------------------------------------------

--- Add a group to Preview Mode. `def` needs id, label, anchorKey, width, height,
--- savePoint and default (as Mover takes them), rows (gear rows, as above),
--- build(stage, samples) to make the sample widgets once and layout(stage, samples)
--- to fill, size and style them. Optional: shortLabel and buttonWidth (control bar
--- toggle), shown (false starts it switched off) and update(samples, t).
--- layout may return growUp, extraBelow and a drag handle width. Returns false,
--- adding nothing, for a taken id or a missing id, label, anchorKey, default,
--- rows, build or layout.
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
  visibleMask[def.id] = def.shown ~= false
  return true
end

--- A group's own code must not take the rest of Preview down with it.
local function runGroup(def, fn, ...)
  local ok, a, b, c = pcall(fn, ...)
  if ok then
    return a, b, c
  end
  if not def.reported then
    def.reported = true
    RF.PrintError(def.label .. " preview failed: " .. tostring(a))
  end
end

-- ---- Pure Lua helpers (tested in tools/addon/test_lua.lua) -----------------

function Preview.IsActive()
  return active
end

function Preview.GetAnchorConfigs()
  return Preview.ANCHORS
end

function Preview.GetAnchorFrame(id)
  return anchorFrames[id]
end

function Preview.GetOpenGearId()
  return openGearId
end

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

-- ---- Inline Gear Popover Builder (GQ-11 + TR tr-27) ------------------------

local function closeGearPopover()
  if activePopover and activePopover:IsShown() then
    activePopover:Hide()
  end
  openGearId = nil
end

local function getProfileNum(key, fallback)
  local v = RF.Profile and RF.Profile.Get(key)
  return tonumber(v) or fallback
end

local function getProfileVal(key, fallback)
  local v = RF.Profile and RF.Profile.Get(key)
  if v == nil then return fallback end
  return v
end

local function buildGearRowsForAnchor(anchorDef)
  local id = anchorDef.id
  if anchorDef.rows then
    return anchorDef.rows
  elseif id == "icons" then
    return {
      { kind = "slider", key = "reminders.iconSize", label = "Icon Size", min = 28, max = 76, step = 2 },
      { kind = "slider", key = "reminders.iconSpacing", label = "Spacing", min = 0, max = 24, step = 2 },
      { kind = "slider", key = "reminders.iconTimerSize", label = "Timer Font", min = 12, max = 28, step = 1 },
      { kind = "slider", key = "reminders.iconFontSize", label = "Label Font", min = 9, max = 20, step = 1 },
      { kind = "slider", key = "reminders.decimalsThreshold", label = "Decimals Under (s)", min = 0, max = 10, step = 1 },
      { kind = "dropdown", key = "reminders.iconGrowth", label = "Grow Direction", options = { { "RIGHT", "Right" }, { "LEFT", "Left" }, { "DOWN", "Down" }, { "UP", "Up" } } },
      { kind = "toggle", key = "reminders.iconGlow", label = "Urgent Highlight (<3s)" },
    }
  elseif id == "text" then
    return {
      { kind = "slider", key = "reminders.textFontSize", label = "Text Font Size", min = 12, max = 36, step = 1 },
      { kind = "slider", key = "reminders.textSpacing", label = "Line Spacing", min = 2, max = 24, step = 2 },
      { kind = "slider", key = "reminders.decimalsThreshold", label = "Decimals Under (s)", min = 0, max = 10, step = 1 },
      { kind = "dropdown", key = "reminders.textGrowth", label = "Stack Direction", options = { { "DOWN", "Down" }, { "UP", "Up" } } },
      { kind = "toggle", key = "reminders.iconGlow", label = "Urgent Highlight (<3s)" },
    }
  elseif id == "bars" then
    return {
      { kind = "slider", key = "reminders.barWidth", label = "Bar Width", min = 160, max = 420, step = 4 },
      { kind = "slider", key = "reminders.barHeight", label = "Bar Height", min = 18, max = 44, step = 2 },
      { kind = "slider", key = "reminders.barSpacing", label = "Bar Spacing", min = 2, max = 16, step = 2 },
      { kind = "slider", key = "reminders.fontSize", label = "Bar Font Size", min = 10, max = 22, step = 1 },
      { kind = "slider", key = "reminders.decimalsThreshold", label = "Decimals Under (s)", min = 0, max = 10, step = 1 },
      { kind = "dropdown", key = "reminders.growth", label = "Stack Direction", options = { { "DOWN", "Down" }, { "UP", "Up" } } },
      { kind = "toggle", key = "reminders.barTwoLine", label = "Allow 2-Line Labels" },
    }
  elseif id == "circles" then
    return {
      { kind = "slider", key = "reminders.circleSize", label = "Circle Size", min = 32, max = 80, step = 2 },
      { kind = "slider", key = "reminders.circleSpacing", label = "Spacing", min = 2, max = 24, step = 2 },
      { kind = "slider", key = "reminders.circleFontSize", label = "Label Font", min = 9, max = 20, step = 1 },
      { kind = "slider", key = "reminders.decimalsThreshold", label = "Decimals Under (s)", min = 0, max = 10, step = 1 },
      { kind = "dropdown", key = "reminders.circleGrowth", label = "Grow Direction", options = { { "RIGHT", "Right" }, { "LEFT", "Left" }, { "DOWN", "Down" }, { "UP", "Up" } } },
    }
  else
    return {
      { kind = "dropdown", key = "note.viewMode", label = "Note View", options = { { "personal", "Personal Reminders" }, { "all", "All Reminders" }, { "text", "Text Note Only" } } },
      { kind = "slider", key = "note.width", label = "Note Width", min = 200, max = 420, step = 4 },
      { kind = "slider", key = "note.fontSize", label = "Note Font Size", min = 9, max = 18, step = 1 },
      { kind = "toggle", key = "note.showOutsideRaid", label = "Show Outside of Raid" },
      { kind = "toggle", key = "note.dynamicCountdown", label = "Live Countdowns" },
      { kind = "toggle", key = "note.hidePassed", label = "Auto-Hide Passed Rows" },
    }
  end
end

local function refreshAllPreviews()
  if not active or not RF.IsWoW then
    return
  end
  for i = 1, #Preview.ANCHORS do
    local def = Preview.ANCHORS[i]
    local af = anchorFrames[def.id]
    if af and af.ApplyLayout then
      af.ApplyLayout()
    end
  end
end

local function openGearPopover(anchorDef, anchorFrame)
  if openGearId == anchorDef.id and activePopover and activePopover:IsShown() then
    closeGearPopover()
    return
  end
  closeGearPopover()
  openGearId = anchorDef.id

  if not activePopover then
    local pop = RF.Widgets.CreateWindowShell({
      name = "RoomFortyPreviewGearPopover",
      width = 312,
      height = 340,
      headerHeight = 36,
      title = "Anchor Settings",
      clamped = true,
      titleSize = 13,
      strata = "FULLSCREEN_DIALOG",
      movable = true,
      onClose = function()
        openGearId = nil
      end,
    })
    pop._rows = {}
    pop.resetBtn = RF.Widgets.CreateButton(pop.body, {
      label = "Reset Anchor Position",
      width = 284,
      height = 26,
      fontSize = 11.5,
      variant = "secondary",
      onClick = function()
        if pop._activeDef then
          RF.Profile.ResetAnchor(pop._activeDef.anchorKey)
          if RF.Mover then
            RF.Mover.ApplyAnchor(pop._activeDef.anchorKey)
          end
          local af = anchorFrames[pop._activeDef.id]
          if af and af.SyncPosition then
            af.SyncPosition()
          end
        end
      end,
    })
    pop.resetBtn:SetPoint("BOTTOM", pop.body, "BOTTOM", 0, 10)
    activePopover = pop
  end

  local pop = activePopover
  pop._activeDef = anchorDef
  pop.titleText:SetText(anchorDef.label .. " Settings")

  for i = 1, #pop._rows do
    pop._rows[i]:Hide()
  end

  local specs = buildGearRowsForAnchor(anchorDef)
  local y = -10
  for i = 1, #specs do
    local sp = specs[i]
    local row = pop._rows[i]
    if not row then
      row = CreateFrame("Frame", nil, pop.body)
      row:SetSize(288, 42)
      row.lbl = row:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
      row.lbl:SetPoint("TOPLEFT", row, "TOPLEFT", 0, 0)
      RF.Theme.StyleFontString(row.lbl, 11.5, "textSecondary", "window")

      row.slider = RF.Widgets.CreateSliderWithInput(row, { width = 288, compact = true, showMinMax = false })
      row.slider:SetPoint("TOPLEFT", row, "TOPLEFT", 0, -16)

      row.toggle = RF.Widgets.CreateToggleSwitch(row, { compact = true, showLabel = true })
      row.toggle:SetPoint("RIGHT", row, "RIGHT", 0, 0)

      row.dropdown = RF.Widgets.CreateDropdown(row, { width = 160, height = 24 })
      row.dropdown:SetPoint("RIGHT", row, "RIGHT", 0, 0)

      pop._rows[i] = row
    end

    row:ClearAllPoints()
    row:SetPoint("TOPLEFT", pop.body, "TOPLEFT", 12, y)
    row.lbl:SetText(sp.label)
    row.slider:Hide()
    row.toggle:Hide()
    row.dropdown:Hide()

    local h = 30
    if sp.kind == "slider" then
      h = 46
      row:SetHeight(h)
      row.lbl:ClearAllPoints()
      row.lbl:SetPoint("TOPLEFT", row, "TOPLEFT", 0, 0)
      row.slider:Configure({
        min = sp.min,
        max = sp.max,
        step = sp.step,
        value = getProfileNum(sp.key, sp.min),
        onChange = function(v)
          RF.Profile.SetOverride(sp.key, v)
          refreshAllPreviews()
        end,
      })
      row.slider:Show()
    elseif sp.kind == "toggle" then
      h = 28
      row:SetHeight(h)
      row.lbl:ClearAllPoints()
      row.lbl:SetPoint("LEFT", row, "LEFT", 0, 0)
      row.toggle:SetValue(getProfileVal(sp.key, false) == true, true)
      row.toggle:SetOnChange(function(v)
        RF.Profile.SetOverride(sp.key, v)
        refreshAllPreviews()
      end)
      row.toggle:Show()
    elseif sp.kind == "dropdown" then
      h = 30
      row:SetHeight(h)
      row.lbl:ClearAllPoints()
      row.lbl:SetPoint("LEFT", row, "LEFT", 0, 0)
      row.dropdown:SetOptions(sp.options)
      row.dropdown:SetValue(getProfileVal(sp.key, sp.options[1][1]), true)
      row.dropdown:SetOnChange(function(v)
        RF.Profile.SetOverride(sp.key, v)
        refreshAllPreviews()
      end)
      row.dropdown:Show()
    end

    row:Show()
    y = y - (h + 6)
  end

  local totalH = 36 + math.abs(y) + 48
  pop:SetHeight(math.max(180, totalH))
  pop:ClearAllPoints()
  local refFrame = anchorFrame.handle or anchorFrame
  local ax = refFrame:GetCenter() or 0
  local ux = UIParent:GetCenter() or 0
  if ax > ux then
    pop:SetPoint("TOPRIGHT", refFrame, "TOPLEFT", -10, 0)
  else
    pop:SetPoint("TOPLEFT", refFrame, "TOPRIGHT", 10, 0)
  end
  pop:Show()
end

-- ---- Preview Anchor Construction & Live Sample Rendering -------------------

local function getCanonicalRect(anchorDef)
  local rect = RF.Mover and RF.Mover.GetHudAnchorRect and RF.Mover.GetHudAnchorRect(anchorDef.anchorKey)
  if rect then
    return rect
  end
  return {
    width = anchorDef.width,
    height = anchorDef.height,
    savePoint = anchorDef.savePoint or "TOPLEFT",
    default = anchorDef.default,
  }
end

local function applyAnchorPoint(frame, anchorDef)
  local rect = getCanonicalRect(anchorDef)
  local saved = RF.Profile and RF.Profile.GetAnchor(anchorDef.anchorKey, rect.default) or rect.default
  frame:ClearAllPoints()
  frame:SetPoint(
    saved.point or rect.savePoint or "TOPLEFT",
    UIParent,
    saved.relPoint or saved.point or "CENTER",
    saved.x or 0,
    saved.y or 0
  )
  if frame.coordText then
    frame.coordText:SetText(string.format("%d, %d", math.floor((saved.x or 0) + 0.5), math.floor((saved.y or 0) + 0.5)))
  end
end

local function createPreviewAnchor(anchorDef)
  local rect = getCanonicalRect(anchorDef)
  -- C3: The draggable root frame IS the canonical HUD content rect (matching
  -- Display.lua anchor frame size & corner 1:1). The 26px drag handle rides 6px
  -- above it so saving `f` always stores the exact live HUD content corner.
  local f = CreateFrame("Frame", "RoomFortyPreviewAnchor_" .. anchorDef.id, UIParent)
  f:SetSize(rect.width, rect.height)
  f:SetFrameStrata("DIALOG")
  f:SetMovable(true)
  f.stage = f
  f.samples = {}

  local handle = CreateFrame("Frame", nil, f, "BackdropTemplate")
  handle:SetSize(math.max(220, rect.width), 26)
  local function positionHandle(growUp, extraBelow)
    handle:ClearAllPoints()
    if growUp then
      local gap = -(extraBelow or 6)
      if rect.savePoint == "TOP" then
        handle:SetPoint("TOP", f, "BOTTOM", 0, gap)
      else
        handle:SetPoint("TOPLEFT", f, "BOTTOMLEFT", 0, gap)
      end
    else
      if rect.savePoint == "TOP" then
        handle:SetPoint("BOTTOM", f, "TOP", 0, 6)
      else
        handle:SetPoint("BOTTOMLEFT", f, "TOPLEFT", 0, 6)
      end
    end
  end
  positionHandle(false)
  handle:EnableMouse(true)
  handle:RegisterForDrag("LeftButton")
  RF.Theme.ApplyGlassFrame(handle, "bgAccentBtn", { hairlineKey = "accentCyan", specular = true })
  f.handle = handle

  local title = handle:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  title:SetPoint("LEFT", handle, "LEFT", 10, 0)
  RF.Theme.StyleFontString(title, 11.5, "textPrimary", "window")
  title:SetText(anchorDef.label)
  f.title = title

  local gearBtn = RF.Widgets.CreateButton(handle, {
    icon = GEAR_ICON,
    iconSize = 14,
    width = 24,
    height = 20,
    variant = "secondary",
    tooltipTitle = anchorDef.label .. " Settings",
    tooltip = "Open inline sliders and options for this display group.",
    onClick = function()
      openGearPopover(anchorDef, f)
    end,
  })
  gearBtn:SetPoint("RIGHT", handle, "RIGHT", -4, 0)
  f.gearBtn = gearBtn

  local coordText = handle:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  coordText:SetPoint("RIGHT", gearBtn, "LEFT", -8, 0)
  RF.Theme.StyleFontString(coordText, 10, "accentText", "window")
  f.coordText = coordText

  handle:SetScript("OnDragStart", function()
    if type(InCombatLockdown) == "function" and InCombatLockdown() then
      return
    end
    f:StartMoving()
  end)
  handle:SetScript("OnDragStop", function()
    f:StopMovingOrSizing()
    -- C3 & C18: Save the content rect's canonical corner using Mover.SaveFramePosition
    -- (respects core.snapGrid and core.snapSize).
    if RF.Mover and type(RF.Mover.SaveFramePosition) == "function" then
      RF.Mover.SaveFramePosition(anchorDef.anchorKey, f, rect.savePoint)
    end
    applyAnchorPoint(f, anchorDef)
  end)

  local stage = f

  -- Build group-specific sample widgets once (reused every tick -> zero GC)
  if anchorDef.build then
    runGroup(anchorDef, anchorDef.build, stage, f.samples)
  elseif anchorDef.id == "icons" then
    for i = 1, #SAMPLE_ICONS do
      local item = CreateFrame("Frame", nil, stage, "BackdropTemplate")
      item.icon = item:CreateTexture(nil, "ARTWORK")
      item.icon:SetPoint("TOPLEFT", 1, -1)
      item.icon:SetPoint("BOTTOMRIGHT", -1, 1)
      item.icon:SetTexture(SAMPLE_ICONS[i].icon)
      item.timer = item:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
      item.timer:SetPoint("CENTER", 0, 0)
      item.label = item:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
      item.label:SetPoint("TOP", item, "BOTTOM", 0, -2)
      -- WoW errors on SetText before a font is set; ApplyLayout restyles it later.
      RF.Theme.StyleFontString(item.timer, 18, "textPrimary", "hud")
      RF.Theme.StyleFontString(item.label, 12, "textPrimary", "hud")
      item.label:SetText(SAMPLE_ICONS[i].name)
      f.samples[i] = item
    end
  elseif anchorDef.id == "text" then
    for i = 1, #SAMPLE_TEXTS do
      local row = CreateFrame("Frame", nil, stage)
      row.label = row:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
      row.label:SetPoint("CENTER", row, "CENTER", 0, 0)
      row.label:SetJustifyH("CENTER")
      f.samples[i] = row
    end
  elseif anchorDef.id == "bars" then
    for i = 1, #SAMPLE_BARS do
      local row = CreateFrame("Frame", nil, stage, "BackdropTemplate")
      row.iconFrame = CreateFrame("Frame", nil, row, "BackdropTemplate")
      row.iconTex = row.iconFrame:CreateTexture(nil, "ARTWORK")
      row.iconTex:SetPoint("TOPLEFT", 1, -1)
      row.iconTex:SetPoint("BOTTOMRIGHT", -1, 1)
      row.iconTex:SetTexture(SAMPLE_BARS[i].icon)
      row.bar = CreateFrame("StatusBar", nil, row)
      row.bar:SetMinMaxValues(0, 1)
      row.label = row.bar:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
      row.label:SetJustifyH("LEFT")
      row.timer = row.bar:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
      row.timer:SetJustifyH("RIGHT")
      f.samples[i] = row
    end
  elseif anchorDef.id == "circles" then
    for i = 1, #SAMPLE_CIRCLES do
      local item = CreateFrame("Frame", nil, stage)
      item.ring = RF.Widgets.CreateCountdownRing(item)
      item.label = item:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
      -- WoW errors on SetText before a font is set; ApplyLayout restyles it later.
      RF.Theme.StyleFontString(item.label, 14, "textPrimary", "hud")
      f.samples[i] = item
    end
  elseif anchorDef.id == "note" then
    local panel = CreateFrame("Frame", nil, stage, "BackdropTemplate")
    panel:SetPoint("TOPLEFT", stage, "TOPLEFT", 0, 0)
    RF.Theme.ApplyGlassFrame(panel, "bgShell", { specular = true })
    f.notePanel = panel

    -- 3-view switcher right inside the note preview header (GQ-11)
    local tabBar = CreateFrame("Frame", nil, panel)
    tabBar:SetHeight(24)
    tabBar:SetPoint("TOPLEFT", panel, "TOPLEFT", 6, -6)
    tabBar:SetPoint("TOPRIGHT", panel, "TOPRIGHT", -6, -6)
    local tabDefs = {
      { id = "all", label = "All" },
      { id = "personal", label = "Personal" },
      { id = "text", label = "Text" },
    }
    panel.tabs = {}
    local tx = 0
    for t = 1, #tabDefs do
      local td = tabDefs[t]
      local tb = RF.Widgets.CreateButton(tabBar, {
        label = td.label,
        width = 74,
        height = 20,
        fontSize = 10.5,
        variant = "secondary",
        onClick = function()
          RF.Profile.SetOverride("note.viewMode", td.id)
          refreshAllPreviews()
        end,
      })
      tb:SetPoint("LEFT", tabBar, "LEFT", tx, 0)
      tb._modeId = td.id
      panel.tabs[t] = tb
      tx = tx + 78
    end

    local body = panel:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
    body:SetPoint("TOPLEFT", tabBar, "BOTTOMLEFT", 4, -8)
    body:SetPoint("BOTTOMRIGHT", panel, "BOTTOMRIGHT", -10, 10)
    body:SetJustifyH("LEFT")
    body:SetJustifyV("TOP")
    panel.body = body
  end

  function f.SyncPosition()
    applyAnchorPoint(f, anchorDef)
  end

  function f.ApplyLayout()
    local pal = RF.Theme.GetPalette()
    if anchorDef.layout then
      local growUp, extraBelow, handleWidth = runGroup(anchorDef, anchorDef.layout, stage, f.samples)
      handle:SetWidth(math.max(220, handleWidth or rect.width))
      positionHandle(growUp, extraBelow)
    elseif anchorDef.id == "icons" then
      local sz = getProfileNum("reminders.iconSize", 48)
      local sp = getProfileNum("reminders.iconSpacing", 8)
      local grow = getProfileVal("reminders.iconGrowth", "RIGHT")
      local tSz = getProfileNum("reminders.iconTimerSize", 18)
      local lSz = getProfileNum("reminders.iconFontSize", 12)
      -- C24: Move handle below sample 1 + its label when stacking UP.
      positionHandle(grow == "UP", lSz + 10)
      for i = 1, #f.samples do
        local item = f.samples[i]
        item:SetSize(sz, sz)
        item:ClearAllPoints()
        local step = i - 1
        if grow == "LEFT" then
          item:SetPoint("TOPRIGHT", stage, "TOPRIGHT", -step * (sz + sp), 0)
        elseif grow == "DOWN" then
          item:SetPoint("TOPLEFT", stage, "TOPLEFT", 0, -step * (sz + sp + 16))
        elseif grow == "UP" then
          item:SetPoint("BOTTOMLEFT", stage, "BOTTOMLEFT", 0, step * (sz + sp + 16))
        else
          item:SetPoint("TOPLEFT", stage, "TOPLEFT", step * (sz + sp), 0)
        end
        RF.Theme.ApplyBackdrop(item, "bgShell", "borderHairline")
        RF.Theme.ApplyIconCrop(item.icon)
        RF.Theme.StyleFontString(item.timer, tSz, "textPrimary", "hud")
        RF.Theme.StyleFontString(item.label, lSz, "textPrimary", "hud")
        item.label:SetWidth(RF.Widgets.IconLabelWidth(sz, sp, grow))
        item.label:SetWordWrap(false)
        item.label:SetNonSpaceWrap(false)
        item.label:SetMaxLines(1)
      end
    elseif anchorDef.id == "text" then
      local fSz = getProfileNum("reminders.textFontSize", 22)
      local sp = getProfileNum("reminders.textSpacing", 6)
      local grow = getProfileVal("reminders.textGrowth", "DOWN")
      local lineH = fSz + 6
      positionHandle(grow == "UP", 6)
      for i = 1, #f.samples do
        local row = f.samples[i]
        row:SetSize(rect.width, lineH)
        row:ClearAllPoints()
        local step = i - 1
        local yOff = step * (lineH + sp)
        if grow == "UP" then
          row:SetPoint("BOTTOM", stage, "BOTTOM", 0, yOff)
        else
          row:SetPoint("TOP", stage, "TOP", 0, -yOff)
        end
        RF.Theme.StyleFontString(row.label, fSz, "textPrimary", "hud")
      end
    elseif anchorDef.id == "bars" then
      local bw = getProfileNum("reminders.barWidth", 268)
      local bh = getProfileNum("reminders.barHeight", 26)
      local sp = getProfileNum("reminders.barSpacing", 6)
      local fSz = getProfileNum("reminders.fontSize", 12)
      local grow = getProfileVal("reminders.growth", "DOWN")
      local twoLine = getProfileVal("reminders.barTwoLine", false) == true
      local barTex = RF.Theme.GetBarTexture()
      handle:SetWidth(math.max(220, bw))
      positionHandle(grow == "UP", 6)
      for i = 1, #f.samples do
        local row = f.samples[i]
        local effH = twoLine and math.max(bh, fSz * 2 + 10) or bh
        row:SetSize(bw, effH)
        row:ClearAllPoints()
        local step = i - 1
        if grow == "UP" then
          row:SetPoint("BOTTOMLEFT", stage, "BOTTOMLEFT", 0, step * (effH + sp))
        else
          row:SetPoint("TOPLEFT", stage, "TOPLEFT", 0, -step * (effH + sp))
        end
        RF.Theme.ApplyBackdrop(row, "barBg", "borderHairline")
        row.iconFrame:SetSize(effH, effH)
        row.iconFrame:ClearAllPoints()
        row.iconFrame:SetPoint("LEFT", row, "LEFT", 0, 0)
        RF.Theme.ApplyBackdrop(row.iconFrame, "bgShell", "borderOuter")
        RF.Theme.ApplyIconCrop(row.iconTex)

        row.bar:ClearAllPoints()
        row.bar:SetPoint("TOPLEFT", row.iconFrame, "TOPRIGHT", 1, -1)
        row.bar:SetPoint("BOTTOMRIGHT", row, "BOTTOMRIGHT", -1, 1)
        row.bar:SetStatusBarTexture(barTex)
        row.bar:SetStatusBarColor(pal.accentCyan[1], pal.accentCyan[2], pal.accentCyan[3], 0.50)

        row.timer:ClearAllPoints()
        row.timer:SetPoint("RIGHT", row.bar, "RIGHT", -6, 0)
        RF.Theme.StyleFontString(row.timer, fSz, "accentText", "hud")

        row.label:ClearAllPoints()
        row.label:SetPoint("LEFT", row.bar, "LEFT", 8, 0)
        row.label:SetPoint("RIGHT", row.timer, "LEFT", -8, 0)
        row.label:SetWordWrap(twoLine)
        if type(row.label.SetMaxLines) == "function" then
          row.label:SetMaxLines(twoLine and 2 or 1)
        end
        RF.Theme.StyleFontString(row.label, fSz, "textPrimary", "hud")
        row.label:SetText(SAMPLE_BARS[i].name)
      end
    elseif anchorDef.id == "circles" then
      local sz = getProfileNum("reminders.circleSize", 56)
      local sp = getProfileNum("reminders.circleSpacing", 10)
      local grow = getProfileVal("reminders.circleGrowth", "DOWN")
      local lSz = getProfileNum("reminders.circleFontSize", 14)
      local cellW, cellH = RF.Widgets.GetRingCell(sz, lSz)
      positionHandle(grow == "UP")
      for i = 1, #f.samples do
        local item = f.samples[i]
        item:SetSize(cellW, cellH)
        item:ClearAllPoints()
        local step = i - 1
        if grow == "LEFT" then
          item:SetPoint("TOPRIGHT", stage, "TOPRIGHT", -step * (cellW + sp), 0)
        elseif grow == "RIGHT" then
          item:SetPoint("TOPLEFT", stage, "TOPLEFT", step * (cellW + sp), 0)
        elseif grow == "UP" then
          item:SetPoint("BOTTOMLEFT", stage, "BOTTOMLEFT", 0, step * (cellH + sp))
        else
          item:SetPoint("TOPLEFT", stage, "TOPLEFT", 0, -step * (cellH + sp))
        end
        item.ring:Layout(item, sz, item.label)
        RF.Theme.StyleFontString(item.label, lSz, "textPrimary", "hud")
      end
    elseif anchorDef.id == "note" and f.notePanel then
      local nw = getProfileNum("note.width", 276)
      local nh = getProfileNum("note.height", 210)
      local fSz = getProfileNum("note.fontSize", 11.5)
      local viewMode = getProfileVal("note.viewMode", "personal")
      f:SetSize(nw, nh)
      handle:SetWidth(math.max(256, nw))
      f.notePanel:SetSize(nw, nh)
      RF.Theme.StyleFontString(f.notePanel.body, fSz, "textPrimary", "hud")
      for t = 1, #f.notePanel.tabs do
        local tb = f.notePanel.tabs[t]
        tb:SetActiveState(tb._modeId == viewMode)
      end
      if viewMode == "all" then
        f.notePanel.body:SetText(
          "|cff38bdf80:18|r  |cfff48cbaTankOne|r: Taunt Swap\n" ..
          "|cff38bdf80:32|r  |cffffffffHealerOne|r: Power Word: Barrier\n" ..
          "|cff38bdf80:45|r  |cff0070ddHealerTwo|r: Spirit Link Totem\n" ..
          "|cff94a3b81:05|r  |cff3fc7ebDpsOne|r: Soak Star"
        )
      elseif viewMode == "text" then
        f.notePanel.body:SetText(
          "|cff38bdf8Phase 1:|r Stack on Star for Guillotine.\n" ..
          "|cff38bdf8Phase 2:|r Bait orbs clockwise around room.\n" ..
          "|cff94a3b8Intermission:|r Gate across on first knockback."
        )
      else
        f.notePanel.body:SetText(
          "|cff38bdf80:18|r  Aura Mastery + Healthstone\n" ..
          "|cff38bdf80:45|r  Stack on Star for Soak\n" ..
          "|cff94a3b81:15|r  Personal Defensive"
        )
      end
    end
  end

  function f.UpdateSamples(t)
    local dec = getProfileNum("reminders.decimalsThreshold", 3)
    local glowOn = getProfileVal("reminders.iconGlow", true) == true
    local pal = RF.Theme.GetPalette()

    if anchorDef.build then
      if anchorDef.update then
        runGroup(anchorDef, anchorDef.update, f.samples, t)
      end
    elseif anchorDef.id == "icons" then
      for i = 1, #SAMPLE_ICONS do
        local rem = Preview.GetSampleCountdown(t, SAMPLE_ICONS[i].offset, SAMPLE_ICONS[i].dur)
        local item = f.samples[i]
        item.timer:SetText(Preview.FormatRemaining(rem, dec))
        local urgent = glowOn and rem < 3.0
        local bd = urgent and pal.statusRed or pal.borderHairline
        item:SetBackdropBorderColor(bd[1], bd[2], bd[3], urgent and 1.0 or 0.65)
      end
    elseif anchorDef.id == "text" then
      for i = 1, #SAMPLE_TEXTS do
        local rem = Preview.GetSampleCountdown(t, SAMPLE_TEXTS[i].offset, SAMPLE_TEXTS[i].dur)
        local urgent = glowOn and rem < 3.0
        local colHex = urgent and "f87171" or "38bdf8"
        local icon = getProfileVal("reminders.displayMode", "icontext") == "icontext" and SAMPLE_TEXTS[i].icon or nil
        f.samples[i].label:SetText(string.format("%s%s  |cff%s(%s)|r", RF.Widgets.InlineIcon(icon), SAMPLE_TEXTS[i].text, colHex, Preview.FormatRemaining(rem, dec)))
      end
    elseif anchorDef.id == "bars" then
      for i = 1, #SAMPLE_BARS do
        local rem, prog = Preview.GetSampleCountdown(t, SAMPLE_BARS[i].offset, SAMPLE_BARS[i].dur)
        local row = f.samples[i]
        row.bar:SetValue(prog)
        row.timer:SetText(Preview.FormatRemaining(rem, dec))
        local urgent = glowOn and rem < 3.0
        local col = urgent and pal.statusRed or pal.accentCyan
        row.bar:SetStatusBarColor(col[1], col[2], col[3], urgent and 0.65 or 0.48)
        row:SetBackdropBorderColor(col[1], col[2], col[3], urgent and 0.95 or 0.45)
      end
    elseif anchorDef.id == "circles" then
      for i = 1, #SAMPLE_CIRCLES do
        local sample = SAMPLE_CIRCLES[i]
        local rem = Preview.GetSampleCountdown(t, sample.offset, sample.dur)
        local item = f.samples[i]
        local col = glowOn and rem < 3.0 and pal.statusAmber or pal.textPrimary
        item.ring:SetSwipeColor(col[1], col[2], col[3], 1)
        item.ring:SetRemaining(rem, sample.dur)
        item.label:SetText(RF.Widgets.FormatRingLabel(sample.icon, sample.name, Preview.FormatRemaining(rem, dec)))
      end
    end
  end

  f:Hide()
  return f
end

local function ensureControlBar()
  if controlBar or not RF.IsWoW then
    return
  end
  local bar = CreateFrame("Frame", "RoomFortyPreviewBar", UIParent, "BackdropTemplate")
  bar:SetSize(640, 44)
  bar:SetPoint("TOP", UIParent, "TOP", 0, -20)
  bar:SetFrameStrata("DIALOG")
  RF.Theme.ApplyGlassFrame(bar, "bgShell", { hairlineKey = "accentCyan", specular = true })
  bar:Hide()

  local badge = bar:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  badge:SetPoint("LEFT", bar, "LEFT", 14, 0)
  RF.Theme.StyleFontString(badge, 12, "accentCyan", "window")
  badge:SetText("PREVIEW MODE")

  -- Per-anchor visibility toggles (TR tr-26)
  bar.toggles = {}
  bar.nextX = 122

  local exitBtn = RF.Widgets.CreateButton(bar, {
    label = "Exit Preview",
    tooltipTitle = "Exit Preview",
    tooltip = "Press Esc to exit",
    width = 96,
    height = 26,
    fontSize = 11.5,
    variant = "accent",
    onClick = function()
      Preview.Exit(false)
    end,
  })
  exitBtn:SetPoint("RIGHT", bar, "RIGHT", -10, 0)
  RF.Widgets.CloseOnEscape(bar, function()
    Preview.Exit(false)
  end)
  controlBar = bar
end

--- A toggle for every group that has none yet; the bar widens to fit them.
local function addToggles()
  local bar = controlBar
  local function addToggle(def)
    local w = def.buttonWidth or ((def.id == "note") and 78 or 66)
    local tb = RF.Widgets.CreateButton(bar, {
      label = def.shortLabel or ((def.id == "note") and "Raid Note" or def.label),
      width = w,
      height = 24,
      fontSize = 11,
      active = visibleMask[def.id],
      tooltipTitle = "Toggle " .. def.label,
      tooltip = "Show or hide the " .. def.label .. " anchor during Preview Mode.",
      onClick = function(self)
        visibleMask[def.id] = not visibleMask[def.id]
        self:SetActiveState(visibleMask[def.id])
        local af = anchorFrames[def.id]
        if af then
          if visibleMask[def.id] then
            af:Show()
          else
            if openGearId == def.id then
              closeGearPopover()
            end
            af:Hide()
          end
        end
      end,
    })
    tb:SetPoint("LEFT", bar, "LEFT", bar.nextX, 0)
    bar.toggles[def.id] = tb
    bar.nextX = bar.nextX + w + 6
  end
  for i = 1, #Preview.ANCHORS do
    local def = Preview.ANCHORS[i]
    if not bar.toggles[def.id] then
      runGroup(def, addToggle, def)
    end
  end
  bar:SetWidth(bar.nextX + 146) -- room for Exit Preview: 640 with the five built-in groups
end

local function ensureTickFrame()
  if tickFrame or not RF.IsWoW then
    return
  end
  tickFrame = CreateFrame("Frame")
  tickFrame:Hide()
  local accum = 0
  tickFrame:SetScript("OnUpdate", function(_, dt)
    if not active then
      return
    end
    elapsedCycle = (elapsedCycle + (dt or 0)) % CYCLE_DURATION
    accum = accum + (dt or 0)
    if accum < 0.05 then
      return
    end
    accum = 0
    for i = 1, #Preview.ANCHORS do
      local def = Preview.ANCHORS[i]
      local af = anchorFrames[def.id]
      if af and af:IsShown() and af.UpdateSamples then
        af.UpdateSamples(elapsedCycle)
      end
    end
  end)
end

--- Build a group's anchor the first time, then place, fill and show it.
local function showAnchor(def)
  if not anchorFrames[def.id] then
    anchorFrames[def.id] = createPreviewAnchor(def)
  end
  local af = anchorFrames[def.id]
  af.SyncPosition()
  af.ApplyLayout()
  af.UpdateSamples(elapsedCycle)
  if visibleMask[def.id] then
    af:Show()
  else
    af:Hide()
  end
  return true
end

-- ---- Public API ------------------------------------------------------------

function Preview.Enter()
  if type(InCombatLockdown) == "function" and InCombatLockdown() then
    RF.PrintError("Cannot open Preview Mode during combat.")
    return false
  end
  if RF.Mover and RF.Mover.IsUnlocked() then
    RF.Mover.Lock()
  end
  active = true
  elapsedCycle = 0
  if RF.IsWoW then
    ensureControlBar()
    addToggles()
    ensureTickFrame()
    controlBar:Show()
    for i = 1, #Preview.ANCHORS do
      local def = Preview.ANCHORS[i]
      -- A group that can't be shown is left out; Preview still opens fully.
      if not def.broken and not runGroup(def, showAnchor, def) then
        def.broken = true
        anchorFrames[def.id] = nil
        local stray = _G["RoomFortyPreviewAnchor_" .. def.id]
        if stray then stray:Hide() end
      end
    end
    tickFrame:Show()
  end
  RF.FireCallback("PREVIEW_ENTERED")
  return true
end

function Preview.Exit(silent)
  if not active then
    return
  end
  active = false
  if RF.IsWoW then
    closeGearPopover()
    if tickFrame then tickFrame:Hide() end
    if controlBar then controlBar:Hide() end
    for i = 1, #Preview.ANCHORS do
      local af = anchorFrames[Preview.ANCHORS[i].id]
      if af then af:Hide() end
    end
  end
  RF.FireCallback("PREVIEW_EXITED")
  if not silent and RF.IsWoW and RF.Mover then
    RF.Mover.ApplyAllAnchors()
  end
end

function Preview.Toggle()
  if active then
    Preview.Exit(false)
  else
    Preview.Enter()
  end
end

if RF.IsWoW then
  local ev = CreateFrame("Frame")
  ev:RegisterEvent("PLAYER_REGEN_DISABLED")
  ev:SetScript("OnEvent", function()
    if active then
      Preview.Exit(true)
    end
  end)
  RF.RegisterCallback("PROFILE_CHANGED", Preview, function()
    if active then
      for i = 1, #Preview.ANCHORS do
        local af = anchorFrames[Preview.ANCHORS[i].id]
        if af then
          af.SyncPosition()
          af.ApplyLayout()
        end
      end
    end
  end)
end

return Preview
