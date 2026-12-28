-- [RoomForty_Reminders] Combat-safe non-secure HUD Display (Wave 6.1c).
--
-- Renders five independently movable anchors registered with `RoomForty.Mover`
-- and shared directly with `RoomForty.Preview`:
--   1. `remindersBars`    — Atmospheric Glass status bars (Q9 single-line truncation
--                           or optional 2-line growth, Q10 raid-target/note icons)
--   2. `remindersIcons`   — Square cropped icons with countdown overlay
--   3. `remindersText`    — Bold centered combat callout lines
--   4. `remindersCircles` — Hollow countdown rings with the name above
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
  elseif mode == "text" or mode == "icontext" then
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
    return RF.Theme.ResolveReminderIcon(rem.spellId, rem.rawText or rem.text, rem.itemId)
  end
  return "Interface\\Icons\\INV_Misc_Note_01"
end

local TEXT_ANCHOR_WIDTH = 320

local anchorsReady = false

local function ensureAnchors()
  if anchorsReady or not RF.IsWoW then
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

    local hdr = noteAnchor:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
    hdr:SetPoint("TOPLEFT", 10, -7)
    hdr:SetPoint("RIGHT", noteAnchor, "RIGHT", -10, 0)
    hdr:SetJustifyH("LEFT")
    hdr:SetWordWrap(false)
    RF.Theme.StyleFontString(hdr, 11.5, "accentText", "hud")
    hdr:SetText("RAID NOTE")
    noteAnchor.header = hdr

    local body = noteAnchor:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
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
  anchorsReady = true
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

-- Reminders sit on `MEDIUM`; while the timeline simulates they go above its window.
local ITEM_STRATA, RAISED_STRATA = "MEDIUM", "FULLSCREEN"
local raised = false

-- A row and everything in it: children take its strata and set none of their own.
local function setStrata(w, strata)
  w:SetFrameStrata(strata)
  w.bar:SetFrameStrata(strata)
  w.iconFrame:SetFrameStrata(strata)
  w.overlay:SetFrameStrata(strata)
  if w.ring then
    w.ring:SetFrameStrata(strata)
  end
end

--- Draw reminders above the timeline window, or back where they belong.
function Display.SetRaised(on)
  on = on == true
  if on == raised then
    return
  end
  raised = on
  for i = 1, #itemPool do
    setStrata(itemPool[i], on and RAISED_STRATA or ITEM_STRATA)
  end
end

local function acquireItem(idx)
  local w = itemPool[idx]
  if w then
    return w
  end
  w = CreateFrame("Frame", nil, UIParent, "BackdropTemplate")
  w:SetFrameStrata(ITEM_STRATA)
  w.bar = CreateFrame("StatusBar", nil, w)
  w.bar:SetAllPoints(w)
  w.bar:SetMinMaxValues(0, 1)

  w.iconFrame = CreateFrame("Frame", nil, w, "BackdropTemplate")
  w.iconTex = w.iconFrame:CreateTexture(nil, "ARTWORK")
  w.iconTex:SetPoint("TOPLEFT", 1, -1)
  w.iconTex:SetPoint("BOTTOMRIGHT", -1, 1)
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

  w.label = w.overlay:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  w.timer = w.overlay:CreateFontString(nil, "OVERLAY", "GameFontHighlight")

  if raised then
    setStrata(w, RAISED_STRATA)
  end
  itemPool[idx] = w
  return w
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

-- Resolved reminder settings, rebuilt only when a setting changed or a new set of
-- reminders appears (so a SharedMedia texture that loads late is still picked up).
-- `rev` goes up when rows must be restyled.
local style = { rev = 0 }
local styleProfileRev = nil
local styleStale = true

local function refreshStyle()
  local profileRev = RF.Profile.GetRevision()
  if not styleStale and styleProfileRev == profileRev then
    return style
  end
  local barTex = RF.Theme.GetBarTexture()
  if styleProfileRev ~= profileRev or style.barTex ~= barTex then
    style.rev = style.rev + 1
  end
  styleStale = false
  styleProfileRev = profileRev

  style.defaultMode = getSetting("reminders.displayMode", "icontext")
  style.barGrowth = getSetting("reminders.growth", "DOWN")
  style.barW = tonumber(getSetting("reminders.barWidth", 268)) or 268
  style.barH = tonumber(getSetting("reminders.barHeight", 26)) or 26
  style.barSpacing = tonumber(getSetting("reminders.barSpacing", 6)) or 6
  style.barTwoLine = getSetting("reminders.barTwoLine", false) == true
  style.barFontSize = tonumber(getSetting("reminders.fontSize", 12)) or 12
  style.barTex = barTex

  style.iconSz = tonumber(getSetting("reminders.iconSize", 48)) or 48
  style.iconGrowth = getSetting("reminders.iconGrowth", "RIGHT")
  style.iconSpacing = tonumber(getSetting("reminders.iconSpacing", 8)) or 8
  style.iconFontSize = tonumber(getSetting("reminders.iconFontSize", 12)) or 12
  style.iconTimerSize = tonumber(getSetting("reminders.iconTimerSize", 18)) or 18

  style.textFontSize = tonumber(getSetting("reminders.textFontSize", 22)) or 22
  style.textGrowth = getSetting("reminders.textGrowth", "DOWN")
  style.textSpacing = tonumber(getSetting("reminders.textSpacing", 6)) or 6

  style.circleSz = tonumber(getSetting("reminders.circleSize", 56)) or 56
  style.circleGrowth = getSetting("reminders.circleGrowth", "DOWN")
  style.circleSpacing = tonumber(getSetting("reminders.circleSpacing", 10)) or 10
  style.circleFontSize = tonumber(getSetting("reminders.circleFontSize", 14)) or 14

  style.decThresh = tonumber(getSetting("reminders.decimalsThreshold", 3)) or 3
  style.urgentGlow = getSetting("reminders.iconGlow", true) == true

  style.allowBars = getSetting("reminders.groupBarsEnabled", true) ~= false
  style.allowIcons = getSetting("reminders.groupIconsEnabled", true) ~= false
  style.allowText = getSetting("reminders.groupTextEnabled", true) ~= false
  style.allowCircles = getSetting("reminders.groupCirclesEnabled", true) ~= false
  return style
end

--- Number that changes exactly when `formatRemaining` would print something else,
--- so the countdown string is only built when it is needed.
local function remainingKey(rem, decThreshold)
  if rem <= 0 then
    return -1
  end
  if rem < decThreshold then
    return 100000 + math.floor(rem * 10 + 0.5)
  end
  return math.ceil(rem)
end

-- Rows may be up. The engine clears on every tick with nothing to show.
local rowsUp = false

function Display.ClearReminders()
  if not rowsUp then
    return
  end
  rowsUp = false
  styleStale = true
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

  local st = refreshStyle()
  rowsUp = true
  local defaultMode = st.defaultMode
  local barGrowth, barW, barH, barSpacing = st.barGrowth, st.barW, st.barH, st.barSpacing
  local barTwoLine, barFontSize, barTex = st.barTwoLine, st.barFontSize, st.barTex
  local iconSz, iconGrowth, iconSpacing = st.iconSz, st.iconGrowth, st.iconSpacing
  local iconFontSize, iconTimerSize = st.iconFontSize, st.iconTimerSize
  local textFontSize, textGrowth, textSpacing = st.textFontSize, st.textGrowth, st.textSpacing
  local circleSz, circleGrowth, circleSpacing = st.circleSz, st.circleGrowth, st.circleSpacing
  local circleFontSize = st.circleFontSize
  local pal = RF.Theme.GetPalette()

  local idxBar, idxIcon, idxText, idxCircle = 0, 0, 0, 0
  local renderedCount = 0

  for i = 1, #visibleList do
    local item = visibleList[i]
    local rem = item.entry
    local effMode = rem.displayType or defaultMode
    if effMode ~= "bar" and effMode ~= "icon" and effMode ~= "text" and effMode ~= "icontext" and effMode ~= "circle" then
      effMode = defaultMode
    end
    -- The same rows in the same place; only the label starts with the icon.
    local withIcon = effMode == "icontext"
    if withIcon then
      effMode = "text"
    end

    local enabledGroup = (effMode == "bar" and st.allowBars)
      or (effMode == "icon" and st.allowIcons)
      or (effMode == "text" and st.allowText)
      or (effMode == "circle" and st.allowCircles)

    if enabledGroup then
      renderedCount = renderedCount + 1
      local w = acquireItem(renderedCount)
      local isUrgent = item.urgent == true
      local borderKey = (isUrgent and st.urgentGlow) and "statusRed" or "borderHairline"
      -- The note's own `colors:`; nil for most reminders.
      local custom = rem.colors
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

      -- C5: `st.rev` covers every setting; the rest is what can differ per row.
      local restyled = w._styleRev ~= st.rev or w._mode ~= effMode or w._gIdx ~= gIdx
        or w._urgent ~= isUrgent or w._custom ~= custom
      if restyled then
        w._styleRev, w._mode, w._gIdx, w._urgent, w._custom = st.rev, effMode, gIdx, isUrgent, custom
        if w.ring then
          w.ring:Hide()
        end
        if effMode == "icon" then
          w:SetSize(iconSz, iconSz)
          positionItem(w, anchorFrame, gIdx, iconSz, iconSz, iconGrowth, iconSpacing, 16, false)
          RF.Theme.ApplyBackdrop(w, "bgShell", borderKey)
          w.bar:Hide()
          w.iconFrame:ClearAllPoints()
          w.iconFrame:SetAllPoints(w)
          RF.Theme.ApplyBackdrop(w.iconFrame, "bgShell", borderKey)
          if custom and not (isUrgent and st.urgentGlow) then
            w.iconFrame:SetBackdropBorderColor(custom[1], custom[2], custom[3], 1)
          end
          RF.Theme.ApplyIconCrop(w.iconTex)
          w.iconFrame:Show()

          w.timer:ClearAllPoints()
          w.timer:SetPoint("CENTER", w.overlay, "CENTER", 0, 0)
          RF.Theme.StyleFontString(w.timer, iconTimerSize, isUrgent and "statusAmber" or "textPrimary", "hud")

          w.label:ClearAllPoints()
          w.label:SetPoint("TOP", w.overlay, "BOTTOM", 0, -2)
          w.label:SetWidth(RF.Widgets.IconLabelWidth(iconSz, iconSpacing, iconGrowth))
          w.label:SetJustifyH("CENTER")
          w.label:SetWordWrap(false)
          w.label:SetNonSpaceWrap(false)
          w.label:SetMaxLines(1)
          RF.Theme.StyleFontString(w.label, iconFontSize, "textPrimary", "hud")
        elseif effMode == "circle" then
          local cellW, cellH = RF.Widgets.GetRingCell(circleSz, circleFontSize)
          w:SetSize(cellW, cellH)
          positionItem(w, anchorFrame, gIdx, cellW, cellH, circleGrowth, circleSpacing, 0, false)
          w:SetBackdrop(nil)
          w.bar:Hide()
          w.iconFrame:Hide()
          if not w.ring then
            w.ring = RF.Widgets.CreateCountdownRing(w)
            if raised then
              w.ring:SetFrameStrata(RAISED_STRATA)
            end
          end
          w.ring:Layout(w, circleSz, w.label)
          local ringCol = custom or (isUrgent and st.urgentGlow and pal.statusAmber) or pal.textPrimary
          w.ring:SetSwipeColor(ringCol[1], ringCol[2], ringCol[3], 1)
          w.ring:Show()
          RF.Theme.StyleFontString(w.label, circleFontSize, "textPrimary", "hud")
          -- The label carries the countdown; the timer is cleared below and needs a font first.
          RF.Theme.StyleFontString(w.timer, circleFontSize, "textPrimary", "hud")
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
          -- Big Text shows its countdown in the label; the timer is cleared below and needs a font first.
          RF.Theme.StyleFontString(w.timer, textFontSize, "textPrimary", "hud")
          if custom then
            w.label:SetTextColor(custom[1], custom[2], custom[3], 1)
          end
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
          local barCol = custom or (isUrgent and pal.statusRed) or pal.accentCyan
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

      -- Per-tick updates: touch a widget only when what it shows changed.
      local entryChanged = restyled or w._entry ~= rem
      local remKey = remainingKey(item.remaining, st.decThresh)
      if entryChanged then
        w._entry = rem
        -- Text-only reminders have no icon of their own.
        w._prefix = (withIcon or effMode == "circle") and (rem.spellId or rem.itemId)
          and RF.Widgets.InlineIcon(resolveReminderIcon(rem)) or ""
        if effMode == "bar" or effMode == "icon" then
          w.iconTex:SetTexture(resolveReminderIcon(rem))
          w.label:SetText(getFormattedText(rem))
        else
          w.timer:SetText("")
        end
      end
      if entryChanged or w._remKey ~= remKey then
        w._remKey = remKey
        local remStr = formatRemaining(item.remaining, st.decThresh)
        if effMode == "text" then
          local tHex = isUrgent and "f87171" or "38bdf8"
          w.label:SetText(w._prefix .. getFormattedText(rem) .. "  |cff" .. tHex .. "(" .. remStr .. ")|r")
        elseif effMode == "circle" then
          w.label:SetText(RF.Widgets.FormatRingLabel(nil, w._prefix .. getFormattedText(rem), remStr))
        else
          w.timer:SetText(remStr)
        end
      end
      if effMode == "bar" then
        w.bar:SetValue(item.progress)
      elseif effMode == "circle" then
        w.ring:SetRemaining(item.remaining, item.lookahead or 8)
      end

      w:Show()
    end
  end

  for i = renderedCount + 1, #itemPool do
    itemPool[i]:Hide()
  end
end

local NOTE_TICK_SECONDS = 0.25
local NOTE_MAX_LINES = 14

-- What the note panel currently shows, so a tick rebuilds only lines whose second
-- changed and touches the font strings only when the result differs (QA Q3).
local note = { lines = {}, count = 0, static = {}, staticSrc = nil, headerKey = nil, lastElapsed = nil }

local function pasteAgeText(at)
  local age = at and (RF.ServerTime() - at) or 0
  if age >= 86400 then
    return string.format(" · %dd old", math.floor(age / 86400))
  elseif age >= 3600 then
    return string.format(" · %dh old", math.floor(age / 3600))
  end
  return ""
end

--- Where the shown assignments come from, e.g. `Synced + pasted note · 2d old`.
function Display.DescribeSource(source, pasteInfo)
  if not pasteInfo then
    return Display.GetSourceLabel(source)
  end
  local age = pasteAgeText(pasteInfo.at)
  if source == nil or source == "paste" then
    return Display.GetSourceLabel("paste") .. age
  end
  return Display.GetSourceLabel(source) .. " + pasted note" .. age
end

-- `|cff..m:ss|r` per whole second: every line shares them, so counting down a long
-- plan doesn't build the same clock text over and over.
local clockTags = {}

local function clockTag(seconds)
  local tag = clockTags[seconds]
  if not tag then
    tag = "|cff38bdf8" .. formatClock(seconds) .. "|r"
    clockTags[seconds] = tag
  end
  return tag
end

-- One scheduled line. `key` is what its time tag shows; the string is cached on the
-- entry and rebuilt only when that (or a setting) changes.
local function noteLine(rem, key, showOwner, profileRev)
  if rem._noteKey == key and rem._noteRev == profileRev then
    return rem._noteText
  end
  if rem._noteRev ~= profileRev then
    local namePart = ""
    if showOwner and rem.ownerName then
      local hex = rem.ownerClass and RF.Theme.GetClassHex(rem.ownerClass) or "e2e8f0"
      namePart = string.format("|cff%s%s|r: ", hex, tostring(rem.ownerName))
    end
    rem._noteTail = "  " .. namePart .. getFormattedText(rem)
  end
  local timeTag
  if key == "static" then
    local phPrefix = (rem.timer == "phase" and (rem.ph or 1) > 1) and ("P" .. tostring(rem.ph) .. "+") or ""
    timeTag = "|cff94a3b8" .. phPrefix .. formatClock(rem.t or rem.absT or 0) .. "|r"
  elseif key == "now" then
    timeTag = "|cfffbbf24NOW|r"
  else
    timeTag = clockTag(key)
  end
  rem._noteKey = key
  rem._noteRev = profileRev
  rem._noteText = timeTag .. rem._noteTail
  return rem._noteText
end

local function setNoteHeader(key, sourceTag, status)
  if note.headerKey ~= key then
    note.headerKey = key
    noteAnchor.header:SetText("RAID NOTE" .. sourceTag .. (status and (" · " .. status) or ""))
  end
end

-- The note's size and what is shown change rarely: a tick leaves them alone.
local function setShown(region, shown)
  if region:IsShown() ~= shown then
    region[shown and "Show" or "Hide"](region)
  end
end

local function sizeNote(width, height)
  if math.abs(noteAnchor:GetWidth() - width) > 0.5 or math.abs(noteAnchor:GetHeight() - height) > 0.5 then
    noteAnchor:SetSize(width, height)
  end
end

--- Draw the raid note. `isTick` marks the engine's 20 Hz calls: those redraw at most
--- four times a second, every other caller redraws at once.
function Display.RenderNote(runtime, elapsed, isTick)
  if not RF.IsWoW then
    return
  end
  if not RF.IsModuleEnabled("Reminders") then
    note.lastElapsed = nil
    if noteAnchor then setShown(noteAnchor, false) end
    return
  end
  if isTick and note.lastElapsed and elapsed >= note.lastElapsed and (elapsed - note.lastElapsed) < NOTE_TICK_SECONDS then
    return
  end
  note.lastElapsed = isTick and elapsed or nil
  if RF.Preview and RF.Preview.IsActive and RF.Preview.IsActive() then
    if noteAnchor then setShown(noteAnchor, false) end
    return
  end
  ensureAnchors()
  if not noteAnchor then
    return
  end
  local enabled = getSetting("note.enabled", true)
  local showOutside = getSetting("note.showOutsideRaid", false)
  local inRaid = (type(IsInRaid) == "function" and IsInRaid()) or runtime.active
  if not enabled or (not inRaid and not showOutside and not (RF.Mover and RF.Mover.IsUnlocked())) then
    setShown(noteAnchor, false)
    return
  end

  local noteW = tonumber(getSetting("note.width", 276)) or 276
  local noteH = tonumber(getSetting("note.height", 210)) or 210
  local profileRev = RF.Profile.GetRevision()
  if noteAnchor._styleRev ~= profileRev then
    noteAnchor._styleRev = profileRev
    RF.Theme.ApplyGlassFrame(noteAnchor, "bgShell", { specular = true })
    RF.Theme.StyleFontString(noteAnchor.header, 11.5, "accentText", "hud")
    RF.Theme.StyleFontString(noteAnchor.body, tonumber(getSetting("note.fontSize", 12)) or 12, "textPrimary", "hud")
  end

  local viewMode = getSetting("note.viewMode", "personal")
  local personalOnly = (viewMode == "personal")
  local textOnly = (viewMode == "text")
  local dynamicCd = getSetting("note.dynamicCountdown", true)
  local hidePassed = getSetting("note.hidePassed", true)
  local now = isTick and (runtime.startedAt + elapsed) or Reminders.Engine.Clock()

  local changed = not isTick
  if note.staticSrc ~= runtime.staticLines or not isTick then
    note.staticSrc = runtime.staticLines
    note.static = {}
    if type(runtime.staticLines) == "table" then
      for i = 1, #runtime.staticLines do
        note.static[i] = Reminders.NoteParser.FormatText(runtime.staticLines[i])
      end
    end
  end

  local lines = note.lines
  local count = #note.static
  for i = 1, count do
    if lines[i] ~= note.static[i] then
      lines[i] = note.static[i]
      changed = true
    end
  end

  local hadScheduledSource = false
  if not textOnly then
    local src = personalOnly and runtime.reminders or runtime.allLines
    if type(src) == "table" then
      hadScheduledSource = (#src > 0)
      for i = 1, #src do
        local rem = src[i]
        local remaining = runtime.active and Reminders.Engine.RemainingFor(rem, now) or nil
        local passed = remaining ~= nil and remaining < -2.0
        if not (runtime.active and hidePassed and passed) then
          local key = "static"
          if runtime.active and dynamicCd and remaining ~= nil then
            key = (remaining <= 0) and "now" or math.floor(remaining + 0.5)
          end
          local text = noteLine(rem, key, not personalOnly, profileRev)
          count = count + 1
          if lines[count] ~= text then
            lines[count] = text
            changed = true
          end
        end
        if count >= NOTE_MAX_LINES then
          break
        end
      end
    end
  end
  if count ~= note.count then
    changed = true
  end
  for i = #lines, count + 1, -1 do
    lines[i] = nil
  end
  note.count = count

  -- The load that changed the source may have drawn nothing (note hidden outside a
  -- raid), so ticks check too.
  if not isTick or note.source ~= runtime.planSource or note.pasteInfo ~= runtime.pasteInfo then
    note.source = runtime.planSource
    note.pasteInfo = runtime.pasteInfo
    local srcLbl = Display.DescribeSource(runtime.planSource, runtime.pasteInfo)
    note.sourceTag = srcLbl and (" · " .. srcLbl) or ""
    note.headerKey = nil
  end
  local sourceTag = note.sourceTag or ""

  -- GQ-10 §2 / Q15 / C7: Collapse to a sleek 26px single-line pill when empty,
  -- distinguishing missing plan vs empty view/completed rows.
  if count == 0 then
    sizeNote(noteW, 26)
    setShown(noteAnchor.body, false)
    local data = RF.GetData()
    if data and data.status == "serverUnsupported" then
      setNoteHeader("server", "", "|cfffbbf24Server outdated, tell an officer|r")
    elseif runtime.active and hidePassed and hadScheduledSource then
      -- Also for a boss with only your own lines, which has no plan.
      setNoteHeader("done", sourceTag, "|cff4ade80All done|r")
    elseif not runtime.plan and not runtime.pasteInfo then
      setNoteHeader("noplan", sourceTag, "|cff64748bNo plan loaded|r")
    elseif textOnly then
      setNoteHeader("notext", sourceTag, "|cff64748bNo text note|r")
    elseif personalOnly then
      setNoteHeader("nomine", sourceTag, "|cff64748bNo assignments for you|r")
    else
      setNoteHeader("empty", sourceTag, "|cff64748bNo reminders in plan|r")
    end
  else
    sizeNote(noteW, noteH)
    setNoteHeader("lines", sourceTag)
    if changed then
      noteAnchor.body:SetText(table.concat(lines, "\n", 1, count))
    end
    setShown(noteAnchor.body, true)
  end
  setShown(noteAnchor, true)
end

function Display.HideAll()
  Display.ClearReminders()
  if noteAnchor then
    setShown(noteAnchor, false)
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
