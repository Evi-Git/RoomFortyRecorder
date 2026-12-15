-- [RoomForty_Reminders] Combat-safe non-secure HUD Display (Wave 6.1c).
--
-- Renders five independently movable anchors registered with `RoomForty.Mover`
-- and shared directly with `RoomForty.Preview`:
--   1. `remindersBars`    — Atmospheric Glass status bars (Q9 single-line truncation
--                           or optional 2-line growth, Q10 raid-target/note icons)
--   2. `remindersIcons`   — Square cropped icons with countdown overlay
--   3. `remindersText`    — Bold centered combat callout lines
--   4. `remindersCircles` — Radial-ring countdown icon badges
--   5. `raidNote`         — On-Screen Raid Note with 3 views (All / Personal / Text),
--                           hidden outside raid by default (Q15), collapsing to a
--                           26px pill when no boss plan is loaded (GQ-10).

local RF = _G.RoomForty
local Reminders = RF.GetModule("Reminders") or RF.RegisterModule("Reminders", {})
local Display = {}
Reminders.Display = Display

local groupAnchors = {}
local noteAnchor = nil
local itemPool = {}

local SOURCE_LABELS = {
  data = "Synced",
  livePush = "Live Push",
  paste = "Pasted Note",
  test = "Live Test",
  serverUnsupported = "Server Update Needed",
}

local function getSetting(key, fallback)
  if RF.Profile and RF.Profile.Get then
    local v = RF.Profile.Get(key)
    if v ~= nil then
      return v
    end
  end
  return fallback
end

local function formatClock(sec)
  local s = math.max(0, math.floor((tonumber(sec) or 0) + 0.5))
  return string.format("%d:%02d", math.floor(s / 60), s % 60)
end

local function formatRemaining(rem, decThreshold)
  if rem <= 0 then
    return "NOW!"
  end
  local thresh = tonumber(decThreshold)
  if thresh == nil then thresh = 3 end
  if rem < thresh then
    return string.format("%.1f", rem)
  end
  return string.format("%d", math.ceil(rem))
end

--- Pure Lua helper (tested in test_lua.lua): map reminder mode -> anchor key.
function Display.ResolveGroupKey(mode)
  if mode == "icon" then
    return "remindersIcons"
  elseif mode == "text" then
    return "remindersText"
  elseif mode == "circle" then
    return "remindersCircles"
  end
  return "remindersBars"
end

function Display.GetSourceLabel(source)
  if not source or source == "" then
    return nil
  end
  return SOURCE_LABELS[source] or tostring(source)
end

local function resolveReminderIcon(rem)
  if RF.Theme and type(RF.Theme.ResolveReminderIcon) == "function" then
    return RF.Theme.ResolveReminderIcon(rem.spellId, rem.rawText or rem.text)
  end
  return "Interface\\Icons\\INV_Misc_Note_01"
end

local TEXT_ANCHOR_WIDTH = 320

local function ensureAnchors()
  if not RF.IsWoW then
    return
  end

  local defs = {
    { key = "remindersBars", name = "RoomFortyRemindersBarsAnchor", label = "Reminders — Bars", w = 268, h = 28, savePoint = "TOPLEFT", point = "TOPLEFT", relPoint = "CENTER", x = -414, y = 54 },
    { key = "remindersIcons", name = "RoomFortyRemindersIconsAnchor", label = "Reminders — Icons", w = 180, h = 48, savePoint = "TOPLEFT", point = "TOPLEFT", relPoint = "CENTER", x = -370, y = 194 },
    { key = "remindersText", name = "RoomFortyRemindersTextAnchor", label = "Reminders — Big Text", w = TEXT_ANCHOR_WIDTH, h = 30, savePoint = "TOP", point = "TOP", relPoint = "CENTER", x = 0, y = 225 },
    { key = "remindersCircles", name = "RoomFortyRemindersCirclesAnchor", label = "Reminders — Circles", w = 180, h = 56, savePoint = "TOPLEFT", point = "TOPLEFT", relPoint = "CENTER", x = 190, y = 178 },
  }

  for i = 1, #defs do
    local d = defs[i]
    local rect = RF.Mover and RF.Mover.GetHudAnchorRect and RF.Mover.GetHudAnchorRect(d.key)
    local w = (rect and rect.width) or d.w
    local h = (rect and rect.height) or d.h
    local sp = (rect and rect.savePoint) or d.savePoint
    local defPt = (rect and rect.default) or d
    if not groupAnchors[d.key] then
      local anchor = CreateFrame("Frame", d.name, UIParent)
      anchor:SetSize(w, h)
      anchor:SetFrameStrata("MEDIUM")
      groupAnchors[d.key] = anchor
      if RF.Mover then
        RF.Mover.RegisterAnchor(d.key, anchor, {
          label = d.label,
          savePoint = sp,
          point = defPt.point,
          relPoint = defPt.relPoint,
          x = defPt.x,
          y = defPt.y,
        })
      end
    end
  end

  if not noteAnchor then
    local noteRect = RF.Mover and RF.Mover.GetHudAnchorRect and RF.Mover.GetHudAnchorRect("raidNote")
    local noteDef = (noteRect and noteRect.default) or { point = "TOPLEFT", relPoint = "LEFT", x = 24, y = 245 }
    noteAnchor = CreateFrame("Frame", "RoomFortyRaidNoteFrame", UIParent, "BackdropTemplate")
    noteAnchor:SetSize(getSetting("note.width", 276), getSetting("note.height", 210))
    noteAnchor:SetFrameStrata("LOW")
    RF.Theme.ApplyGlassFrame(noteAnchor, "bgShell", { specular = true })

    local hdr = noteAnchor:CreateFontString(nil, "OVERLAY")
    hdr:SetPoint("TOPLEFT", 10, -7)
    hdr:SetPoint("RIGHT", noteAnchor, "RIGHT", -10, 0)
    hdr:SetJustifyH("LEFT")
    hdr:SetWordWrap(false)
    RF.Theme.StyleFontString(hdr, 11.5, "accentText", "hud")
    hdr:SetText("RAID NOTE")
    noteAnchor.header = hdr

    local body = noteAnchor:CreateFontString(nil, "OVERLAY")
    body:SetPoint("TOPLEFT", 10, -25)
    body:SetPoint("BOTTOMRIGHT", -10, 10)
    body:SetJustifyH("LEFT")
    body:SetJustifyV("TOP")
    RF.Theme.StyleFontString(body, getSetting("note.fontSize", 12), "textPrimary", "hud")
    noteAnchor.body = body

    if RF.Mover then
      RF.Mover.RegisterAnchor("raidNote", noteAnchor, {
        label = "On-Screen Raid Note",
        savePoint = (noteRect and noteRect.savePoint) or "TOPLEFT",
        point = noteDef.point,
        relPoint = noteDef.relPoint,
        x = noteDef.x,
        y = noteDef.y,
      })
    end
  end
end

function Display.GetGroupAnchor(key)
  ensureAnchors()
  return groupAnchors[key]
end

function Display.GetNoteAnchor()
  ensureAnchors()
  return noteAnchor
end

function Display.GetItemPool()
  return itemPool
end

local CIRCLE_MASK = "Interface\\Masks\\CircleMaskScalable"

local function acquireItem(idx)
  local w = itemPool[idx]
  if w then
    return w
  end
  w = CreateFrame("Frame", nil, UIParent, "BackdropTemplate")
  w:SetFrameStrata("MEDIUM")
  w.bar = CreateFrame("StatusBar", nil, w)
  w.bar:SetAllPoints(w)
  w.bar:SetMinMaxValues(0, 1)

  -- C25: Centered circular outer ring disc (masked with CircleMaskScalable) so
  -- circle mode never relies on the off-center MiniMap-TrackingBorder texture.
  w.ringDisc = w:CreateTexture(nil, "BACKGROUND")
  w.ringDisc:SetAllPoints(w)
  w.ringDisc:SetColorTexture(0.220, 0.741, 0.973, 0.90)
  if type(w.CreateMaskTexture) == "function" and type(w.ringDisc.AddMaskTexture) == "function" then
    w.ringMask = w:CreateMaskTexture()
    w.ringMask:SetTexture(CIRCLE_MASK, "CLAMPTOBLACKADDITIVE", "CLAMPTOBLACKADDITIVE")
    w.ringMask:SetAllPoints(w.ringDisc)
    w.ringDisc:AddMaskTexture(w.ringMask)
  end
  w.ringDisc:Hide()

  w.iconFrame = CreateFrame("Frame", nil, w, "BackdropTemplate")
  w.iconTex = w.iconFrame:CreateTexture(nil, "ARTWORK")
  w.iconTex:SetPoint("TOPLEFT", 1, -1)
  w.iconTex:SetPoint("BOTTOMRIGHT", -1, 1)
  if type(w.iconFrame.CreateMaskTexture) == "function" and type(w.iconTex.AddMaskTexture) == "function" then
    w.iconCircleMask = w.iconFrame:CreateMaskTexture()
    w.iconCircleMask:SetTexture(CIRCLE_MASK, "CLAMPTOBLACKADDITIVE", "CLAMPTOBLACKADDITIVE")
    w.iconCircleMask:SetAllPoints(w.iconTex)
  end

  -- C4: Dedicated overlay child frame above both iconFrame and bar so countdown
  -- timers and labels always render on top of opaque icons & bar fills.
  w.overlay = CreateFrame("Frame", nil, w)
  w.overlay:SetAllPoints(w)
  if type(w.overlay.SetFrameLevel) == "function" then
    local baseLvl = math.max(
      (type(w.bar.GetFrameLevel) == "function" and w.bar:GetFrameLevel()) or 1,
      (type(w.iconFrame.GetFrameLevel) == "function" and w.iconFrame:GetFrameLevel()) or 1
    )
    w.overlay:SetFrameLevel(baseLvl + 2)
  end

  w.label = w.overlay:CreateFontString(nil, "OVERLAY")
  w.timer = w.overlay:CreateFontString(nil, "OVERLAY")

  itemPool[idx] = w
  return w
end

local function setCircleMaskEnabled(w, enabled)
  if not w.iconCircleMask then
    return
  end
  if enabled and not w._circleMaskActive then
    if type(w.iconTex.AddMaskTexture) == "function" then
      w.iconTex:AddMaskTexture(w.iconCircleMask)
      w._circleMaskActive = true
    end
  elseif not enabled and w._circleMaskActive then
    if type(w.iconTex.RemoveMaskTexture) == "function" then
      w.iconTex:RemoveMaskTexture(w.iconCircleMask)
      w._circleMaskActive = false
    end
  end
end

local function positionItem(widget, anchorFrame, groupIdx, width, height, growth, gap, extraVertical, centerH)
  local step = groupIdx - 1
  local g = gap or 6
  local vStep = height + g + (extraVertical or 0)
  widget:ClearAllPoints()
  if centerH then
    if growth == "UP" then
      widget:SetPoint("BOTTOM", anchorFrame, "BOTTOM", 0, step * vStep)
    else
      widget:SetPoint("TOP", anchorFrame, "TOP", 0, -step * vStep)
    end
  elseif growth == "UP" then
    widget:SetPoint("BOTTOMLEFT", anchorFrame, "BOTTOMLEFT", 0, step * vStep)
  elseif growth == "LEFT" then
    widget:SetPoint("TOPRIGHT", anchorFrame, "TOPRIGHT", -step * (width + g), 0)
  elseif growth == "RIGHT" then
    widget:SetPoint("TOPLEFT", anchorFrame, "TOPLEFT", step * (width + g), 0)
  else
    widget:SetPoint("TOPLEFT", anchorFrame, "TOPLEFT", 0, -step * vStep)
  end
end

function Display.ClearReminders()
  for i = 1, #itemPool do
    itemPool[i]:Hide()
  end
end

local function getFormattedText(rem)
  if rem._formattedText == nil then
    rem._formattedText = Reminders.NoteParser and Reminders.NoteParser.FormatText(rem.text) or (rem.text or "")
  end
  return rem._formattedText
end

function Display.RenderReminders(visibleList)
  if not RF.IsWoW then
    return
  end
  if RF.Preview and RF.Preview.IsActive and RF.Preview.IsActive() then
    Display.ClearReminders()
    return
  end
  ensureAnchors()
  if not RF.IsModuleEnabled("Reminders") or type(visibleList) ~= "table" or #visibleList == 0 then
    Display.ClearReminders()
    return
  end

  local defaultMode = getSetting("reminders.displayMode", "bar")
  local barGrowth = getSetting("reminders.growth", "DOWN")
  local barW = tonumber(getSetting("reminders.barWidth", 268)) or 268
  local barH = tonumber(getSetting("reminders.barHeight", 26)) or 26
  local barSpacing = tonumber(getSetting("reminders.barSpacing", 6)) or 6
  local barTwoLine = getSetting("reminders.barTwoLine", false) == true
  local barFontSize = tonumber(getSetting("reminders.fontSize", 12)) or 12

  local iconSz = tonumber(getSetting("reminders.iconSize", 48)) or 48
  local iconGrowth = getSetting("reminders.iconGrowth", "RIGHT")
  local iconSpacing = tonumber(getSetting("reminders.iconSpacing", 8)) or 8
  local iconFontSize = tonumber(getSetting("reminders.iconFontSize", 12)) or 12
  local iconTimerSize = tonumber(getSetting("reminders.iconTimerSize", 18)) or 18

  local textFontSize = tonumber(getSetting("reminders.textFontSize", 22)) or 22
  local textGrowth = getSetting("reminders.textGrowth", "DOWN")
  local textSpacing = tonumber(getSetting("reminders.textSpacing", 6)) or 6

  local circleSz = tonumber(getSetting("reminders.circleSize", 56)) or 56
  local circleGrowth = getSetting("reminders.circleGrowth", "RIGHT")
  local circleSpacing = tonumber(getSetting("reminders.circleSpacing", 10)) or 10
  local circleFontSize = tonumber(getSetting("reminders.circleFontSize", 12)) or 12

  local decThresh = tonumber(getSetting("reminders.decimalsThreshold", 3)) or 3
  local urgentGlow = getSetting("reminders.iconGlow", true) == true
  local iconBorder = getSetting("core.iconBorder", true) == true
  local fontKey = tostring(getSetting("core.font", "")) .. ":" .. tostring(getSetting("core.fontOutline", ""))
  local pal = RF.Theme.GetPalette()
  local barTex = RF.Theme.GetBarTexture()

  local allowBars = getSetting("reminders.groupBarsEnabled", true) ~= false
  local allowIcons = getSetting("reminders.groupIconsEnabled", true) ~= false
  local allowText = getSetting("reminders.groupTextEnabled", true) ~= false
  local allowCircles = getSetting("reminders.groupCirclesEnabled", true) ~= false

  local idxBar, idxIcon, idxText, idxCircle = 0, 0, 0, 0
  local renderedCount = 0

  for i = 1, #visibleList do
    local item = visibleList[i]
    local rem = item.entry
    local effMode = rem.displayType or defaultMode
    if effMode ~= "bar" and effMode ~= "icon" and effMode ~= "text" and effMode ~= "circle" then
      effMode = defaultMode
    end

    local enabledGroup = (effMode == "bar" and allowBars)
      or (effMode == "icon" and allowIcons)
      or (effMode == "text" and allowText)
      or (effMode == "circle" and allowCircles)

    if enabledGroup then
      renderedCount = renderedCount + 1
      local w = acquireItem(renderedCount)
      local textFormatted = getFormattedText(rem)
      local remStr = formatRemaining(item.remaining, decThresh)
      local isUrgent = item.urgent == true
      local borderKey = (isUrgent and urgentGlow) and "statusRed" or "borderHairline"
      local groupKey = Display.ResolveGroupKey(effMode)
      local anchorFrame = groupAnchors[groupKey]

      local gIdx
      if effMode == "icon" then
        idxIcon = idxIcon + 1
        gIdx = idxIcon
      elseif effMode == "text" then
        idxText = idxText + 1
        gIdx = idxText
      elseif effMode == "circle" then
        idxCircle = idxCircle + 1
        gIdx = idxCircle
      else
        idxBar = idxBar + 1
        gIdx = idxBar
      end

      -- C5: Include all spacing, icon/circle font sizes, and core.iconBorder in styleKey.
      local styleKey = effMode .. "|" .. tostring(gIdx) .. "|" .. tostring(barW) .. "|" .. tostring(barH)
        .. "|" .. tostring(barSpacing) .. "|" .. tostring(iconSz) .. "|" .. tostring(iconSpacing)
        .. "|" .. tostring(iconFontSize) .. "|" .. tostring(iconTimerSize) .. "|" .. tostring(circleSz)
        .. "|" .. tostring(circleSpacing) .. "|" .. tostring(circleFontSize) .. "|" .. tostring(barFontSize)
        .. "|" .. tostring(textFontSize) .. "|" .. tostring(textSpacing) .. "|" .. tostring(barTwoLine)
        .. "|" .. tostring(iconBorder) .. "|" .. fontKey
        .. "|" .. tostring(barTex) .. "|" .. borderKey .. "|" .. (isUrgent and "U" or "N")
        .. "|" .. barGrowth .. "|" .. iconGrowth .. "|" .. textGrowth .. "|" .. circleGrowth

      if w._styleKey ~= styleKey then
        w._styleKey = styleKey
        w.ringDisc:Hide()
        setCircleMaskEnabled(w, effMode == "circle")
        if effMode == "icon" then
          w:SetSize(iconSz, iconSz)
          positionItem(w, anchorFrame, gIdx, iconSz, iconSz, iconGrowth, iconSpacing, 16, false)
          RF.Theme.ApplyBackdrop(w, "bgShell", borderKey)
          w.bar:Hide()
          w.iconFrame:ClearAllPoints()
          w.iconFrame:SetAllPoints(w)
          RF.Theme.ApplyBackdrop(w.iconFrame, "bgShell", borderKey)
          RF.Theme.ApplyIconCrop(w.iconTex)
          w.iconFrame:Show()

          w.timer:ClearAllPoints()
          w.timer:SetPoint("CENTER", w.overlay, "CENTER", 0, 0)
          RF.Theme.StyleFontString(w.timer, iconTimerSize, isUrgent and "statusAmber" or "textPrimary", "hud")

          w.label:ClearAllPoints()
          w.label:SetPoint("TOP", w.overlay, "BOTTOM", 0, -2)
          w.label:SetWidth(math.max(iconSz + 40, 96))
          w.label:SetJustifyH("CENTER")
          w.label:SetWordWrap(false)
          RF.Theme.StyleFontString(w.label, iconFontSize, "textPrimary", "hud")
        elseif effMode == "circle" then
          w:SetSize(circleSz, circleSz)
          positionItem(w, anchorFrame, gIdx, circleSz, circleSz, circleGrowth, circleSpacing, 18, false)
          local ringCol = isUrgent and pal.statusAmber or pal.accentCyan
          if w.ringMask then
            w:SetBackdrop(nil)
            w.ringDisc:SetColorTexture(ringCol[1], ringCol[2], ringCol[3], 0.92)
            w.ringDisc:Show()
          else
            RF.Theme.ApplyBackdrop(w, "bgShell", isUrgent and "statusAmber" or "accentCyan")
            w.ringDisc:Hide()
          end
          w.bar:Hide()
          w.iconFrame:ClearAllPoints()
          w.iconFrame:SetPoint("TOPLEFT", w, "TOPLEFT", 3, -3)
          w.iconFrame:SetPoint("BOTTOMRIGHT", w, "BOTTOMRIGHT", -3, 3)
          w.iconFrame:SetBackdrop(nil)
          RF.Theme.ApplyIconCrop(w.iconTex, 0.10)
          w.iconFrame:Show()

          w.timer:ClearAllPoints()
          w.timer:SetPoint("CENTER", w.overlay, "CENTER", 0, 0)
          RF.Theme.StyleFontString(w.timer, math.max(13, math.floor(circleSz * 0.30)), isUrgent and "statusAmber" or "textPrimary", "hud")

          w.label:ClearAllPoints()
          w.label:SetPoint("TOP", w.overlay, "BOTTOM", 0, -3)
          w.label:SetWidth(math.max(circleSz + 44, 104))
          w.label:SetJustifyH("CENTER")
          w.label:SetWordWrap(false)
          RF.Theme.StyleFontString(w.label, circleFontSize, "textPrimary", "hud")
        elseif effMode == "text" then
          -- C16 / C21: Keep Big Text centered with fixed 320px anchor frame,
          -- and unbounded label width (0) matching Preview so long callouts never clip countdowns.
          local lineH = textFontSize + 6
          w:SetSize(TEXT_ANCHOR_WIDTH, lineH)
          positionItem(w, anchorFrame, gIdx, TEXT_ANCHOR_WIDTH, lineH, textGrowth, textSpacing, 0, true)
          w:SetBackdrop(nil)
          w.bar:Hide()
          w.iconFrame:Hide()

          w.label:ClearAllPoints()
          w.label:SetPoint("CENTER", w.overlay, "CENTER", 0, 0)
          w.label:SetWidth(0)
          w.label:SetJustifyH("CENTER")
          w.label:SetWordWrap(false)
          RF.Theme.StyleFontString(w.label, textFontSize, isUrgent and "statusRed" or "textPrimary", "hud")
        else
          -- Default: "bar" (Q9 single-line truncation or optional 2-line growth)
          local effH = barTwoLine and math.max(barH, barFontSize * 2 + 10) or barH
          w:SetSize(barW, effH)
          positionItem(w, anchorFrame, gIdx, barW, effH, barGrowth, barSpacing, 0, false)
          RF.Theme.ApplyBackdrop(w, "barBg", borderKey)

          w.iconFrame:ClearAllPoints()
          w.iconFrame:SetPoint("LEFT", w, "LEFT", 0, 0)
          w.iconFrame:SetSize(effH, effH)
          RF.Theme.ApplyBackdrop(w.iconFrame, "bgShell", "borderOuter")
          RF.Theme.ApplyIconCrop(w.iconTex)
          w.iconFrame:Show()

          w.bar:ClearAllPoints()
          w.bar:SetPoint("TOPLEFT", w.iconFrame, "TOPRIGHT", 1, -1)
          w.bar:SetPoint("BOTTOMRIGHT", w, "BOTTOMRIGHT", -1, 1)
          w.bar:SetStatusBarTexture(barTex)
          local barCol = isUrgent and pal.statusRed or pal.accentCyan
          w.bar:SetStatusBarColor(barCol[1], barCol[2], barCol[3], isUrgent and 0.62 or 0.48)
          w.bar:Show()

          w.timer:ClearAllPoints()
          w.timer:SetPoint("RIGHT", w.bar, "RIGHT", -6, 0)
          w.timer:SetJustifyH("RIGHT")
          RF.Theme.StyleFontString(w.timer, barFontSize, isUrgent and "statusAmber" or "accentText", "hud")

          w.label:ClearAllPoints()
          w.label:SetWidth(0)
          w.label:SetPoint("LEFT", w.bar, "LEFT", 8, 0)
          w.label:SetPoint("RIGHT", w.timer, "LEFT", -8, 0)
          w.label:SetJustifyH("LEFT")
          w.label:SetWordWrap(barTwoLine)
          if type(w.label.SetNonSpaceWrap) == "function" then
            w.label:SetNonSpaceWrap(false)
          end
          if type(w.label.SetMaxLines) == "function" then
            w.label:SetMaxLines(barTwoLine and 2 or 1)
          end
          RF.Theme.StyleFontString(w.label, barFontSize, "textPrimary", "hud")
        end
      end

      -- Per-tick lightweight updates only (icon texture on change, value, text).
      local iconKey = tostring(rem.spellId or "") .. "|" .. tostring(rem.rawText or rem.text or "")
      if effMode == "icon" or effMode == "circle" then
        if w._iconKey ~= iconKey then
          w._iconKey = iconKey
          w.iconTex:SetTexture(resolveReminderIcon(rem))
        end
        w.timer:SetText(remStr)
        w.label:SetText(textFormatted)
      elseif effMode == "text" then
        local tHex = isUrgent and "f87171" or "38bdf8"
        w.label:SetText(textFormatted .. "  |cff" .. tHex .. "(" .. remStr .. ")|r")
        w.timer:SetText("")
      else
        if w._iconKey ~= iconKey then
          w._iconKey = iconKey
          w.iconTex:SetTexture(resolveReminderIcon(rem))
        end
        w.bar:SetValue(item.progress)
        w.label:SetText(textFormatted)
        w.timer:SetText(remStr)
      end

      w:Show()
    end
  end

  for i = renderedCount + 1, #itemPool do
    itemPool[i]:Hide()
  end
end

function Display.RenderNote(runtime, elapsed)
  if not RF.IsWoW then
    return
  end
  if RF.Preview and RF.Preview.IsActive and RF.Preview.IsActive() then
    if noteAnchor then noteAnchor:Hide() end
    return
  end
  ensureAnchors()
  if not noteAnchor then
    return
  end
  local enabled = RF.IsModuleEnabled("Reminders") and getSetting("note.enabled", true)
  local showOutside = getSetting("note.showOutsideRaid", false)
  local inRaid = (type(IsInRaid) == "function" and IsInRaid()) or runtime.active
  if not enabled or (not inRaid and not showOutside and not (RF.Mover and RF.Mover.IsUnlocked())) then
    noteAnchor:Hide()
    return
  end

  local noteW = tonumber(getSetting("note.width", 276)) or 276
  local noteH = tonumber(getSetting("note.height", 210)) or 210
  local noteFontSize = tonumber(getSetting("note.fontSize", 12)) or 12
  local noteStyleKey = tostring(getSetting("core.font", "")) .. "|" .. tostring(getSetting("core.fontOutline", "")) .. "|" .. tostring(noteFontSize)
  if noteAnchor._styleKey ~= noteStyleKey then
    noteAnchor._styleKey = noteStyleKey
    RF.Theme.ApplyGlassFrame(noteAnchor, "bgShell", { specular = true })
    RF.Theme.StyleFontString(noteAnchor.header, 11.5, "accentText", "hud")
    RF.Theme.StyleFontString(noteAnchor.body, noteFontSize, "textPrimary", "hud")
  end

  local viewMode = getSetting("note.viewMode", "personal")
  local personalOnly = (viewMode == "personal")
  local textOnly = (viewMode == "text")
  local dynamicCd = getSetting("note.dynamicCountdown", true)
  local hidePassed = getSetting("note.hidePassed", true)

  local lines = {}
  if type(runtime.staticLines) == "table" then
    for i = 1, #runtime.staticLines do
      lines[#lines + 1] = Reminders.NoteParser.FormatText(runtime.staticLines[i])
    end
  end

  local hadScheduledSource = false
  if not textOnly then
    local src = personalOnly and runtime.reminders or runtime.allLines
    if type(src) == "table" then
      hadScheduledSource = (#src > 0)
      for i = 1, #src do
        local rem = src[i]
        local remaining = runtime.active and Reminders.Engine.RemainingFor(rem) or nil
        local passed = remaining ~= nil and remaining < -2.0
        if not (runtime.active and hidePassed and passed) then
          local timeTag
          if runtime.active and dynamicCd and remaining ~= nil then
            if remaining <= 0 then
              timeTag = "|cfffbbf24NOW|r"
            else
              timeTag = "|cff38bdf8" .. formatClock(remaining) .. "|r"
            end
          else
            local phPrefix = (rem.timer == "phase" and (rem.ph or 1) > 1) and ("P" .. tostring(rem.ph) .. "+") or ""
            timeTag = "|cff94a3b8" .. phPrefix .. formatClock(rem.t or rem.absT or 0) .. "|r"
          end
          local namePart = ""
          if not personalOnly and rem.ownerName then
            local hex = rem.ownerClass and RF.Theme.GetClassHex(rem.ownerClass) or "e2e8f0"
            namePart = string.format("|cff%s%s|r: ", hex, tostring(rem.ownerName))
          end
          local txt = getFormattedText(rem)
          lines[#lines + 1] = string.format("%s  %s%s", timeTag, namePart, txt)
        end
        if #lines >= 14 then
          break
        end
      end
    end
  end

  local srcLbl = Display.GetSourceLabel(runtime.planSource)
  local sourceTag = srcLbl and (" · " .. srcLbl) or ""
  local data = RF.GetData()

  -- GQ-10 §2 / Q15 / C7: Collapse to a sleek 26px single-line pill when empty,
  -- distinguishing missing plan vs empty view/completed rows.
  if #lines == 0 then
    noteAnchor:SetSize(noteW, 26)
    noteAnchor.body:Hide()
    if data and data.status == "serverUnsupported" then
      noteAnchor.header:SetText("RAID NOTE · |cfffbbf24Guild server needs an update|r")
    elseif not runtime.plan then
      noteAnchor.header:SetText("RAID NOTE" .. sourceTag .. " · |cff64748bNo plan loaded|r")
    elseif textOnly then
      noteAnchor.header:SetText("RAID NOTE" .. sourceTag .. " · |cff64748bNo text note|r")
    elseif runtime.active and hidePassed and hadScheduledSource then
      noteAnchor.header:SetText("RAID NOTE" .. sourceTag .. " · |cff4ade80All done|r")
    elseif personalOnly then
      noteAnchor.header:SetText("RAID NOTE" .. sourceTag .. " · |cff64748bNo assignments for you|r")
    else
      noteAnchor.header:SetText("RAID NOTE" .. sourceTag .. " · |cff64748bNo reminders in plan|r")
    end
  else
    noteAnchor:SetSize(noteW, noteH)
    noteAnchor.header:SetText("RAID NOTE" .. sourceTag)
    noteAnchor.body:SetText(table.concat(lines, "\n"))
    noteAnchor.body:Show()
  end
  noteAnchor:Show()
end

function Display.HideAll()
  Display.ClearReminders()
  if noteAnchor then
    noteAnchor:Hide()
  end
end

if RF.IsWoW then
  RF.RegisterCallback("MOVER_LOCKED", Display, function()
    if Reminders.Engine and Reminders.Engine.GetRuntime then
      Display.RenderNote(Reminders.Engine.GetRuntime(), 0)
    end
  end)
  RF.RegisterCallback("PREVIEW_ENTERED", Display, function()
    Display.HideAll()
  end)
  RF.RegisterCallback("PREVIEW_EXITED", Display, function()
    if Reminders.Engine and Reminders.Engine.GetRuntime then
      Display.RenderNote(Reminders.Engine.GetRuntime(), 0)
    end
  end)
end

return Display
