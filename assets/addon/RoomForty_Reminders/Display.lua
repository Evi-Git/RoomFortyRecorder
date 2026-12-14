-- [RoomForty_Reminders] Combat-safe non-secure HUD Display (Wave 6.1a).
--
-- Renders two independently movable anchors registered with `RoomForty.Mover`:
--   1. Personal Cooldown Reminders (`bar` / `icon` / `text` / `circle` modes,
--      directional growth, LSM font/bar texture, ~30% icon crop + 1px border,
--      urgent <3s highlight).
--   2. Static Raid Note (Personal-only or Shared toggle, live in-combat
--      countdowns, auto-hide passed rows, class-colored names, Show Outside Raid).

local RF = _G.RoomForty
local Reminders = RF.GetModule("Reminders") or RF.RegisterModule("Reminders", {})
local Display = {}
Reminders.Display = Display

local DEFAULT_ICON = 134400 -- Inv_Misc_QuestionMark
local reminderAnchor = nil
local noteAnchor = nil
local itemPool = {}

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

local function getSpellIcon(spellId)
  if spellId and type(C_Spell) == "table" and type(C_Spell.GetSpellTexture) == "function" then
    local ok, tex = pcall(C_Spell.GetSpellTexture, spellId)
    if ok and tex and not RF.IsSecret(tex) then
      return tex
    end
  end
  return DEFAULT_ICON
end

local function ensureAnchors()
  if not RF.IsWoW then
    return
  end
  if not reminderAnchor then
    reminderAnchor = CreateFrame("Frame", "RoomFortyRemindersAnchor", UIParent)
    reminderAnchor:SetSize(240, 34)
    reminderAnchor:SetFrameStrata("MEDIUM")
    if RF.Mover then
      RF.Mover.RegisterAnchor("reminders", reminderAnchor, {
        label = "My Reminders",
        point = "CENTER",
        x = -260,
        y = 110,
      })
    end
  end

  if not noteAnchor then
    noteAnchor = CreateFrame("Frame", "RoomFortyRaidNoteFrame", UIParent, "BackdropTemplate")
    noteAnchor:SetSize(getSetting("note.width", 280), getSetting("note.height", 210))
    noteAnchor:SetFrameStrata("LOW")
    RF.Theme.ApplyBackdrop(noteAnchor, "panelBg", "border")

    local hdr = noteAnchor:CreateFontString(nil, "OVERLAY")
    hdr:SetPoint("TOPLEFT", 10, -8)
    RF.Theme.StyleFontString(hdr, 11, "accentText")
    hdr:SetText("RAID NOTE")
    noteAnchor.header = hdr

    local body = noteAnchor:CreateFontString(nil, "OVERLAY")
    body:SetPoint("TOPLEFT", 10, -26)
    body:SetPoint("BOTTOMRIGHT", -10, 10)
    body:SetJustifyH("LEFT")
    body:SetJustifyV("TOP")
    RF.Theme.StyleFontString(body, getSetting("note.fontSize", 12), "textPrimary")
    noteAnchor.body = body

    if RF.Mover then
      RF.Mover.RegisterAnchor("raidNote", noteAnchor, {
        label = "Static Raid Note",
        point = "LEFT",
        relPoint = "LEFT",
        x = 24,
        y = 140,
      })
    end
  end
end

local function acquireItem(idx)
  local w = itemPool[idx]
  if w then
    return w
  end
  w = CreateFrame("Frame", nil, reminderAnchor, "BackdropTemplate")
  w.bar = CreateFrame("StatusBar", nil, w)
  w.bar:SetAllPoints(w)
  w.bar:SetMinMaxValues(0, 1)

  w.iconFrame = CreateFrame("Frame", nil, w, "BackdropTemplate")
  w.iconTex = w.iconFrame:CreateTexture(nil, "ARTWORK")
  w.iconTex:SetPoint("TOPLEFT", 1, -1)
  w.iconTex:SetPoint("BOTTOMRIGHT", -1, 1)

  w.label = w:CreateFontString(nil, "OVERLAY")
  w.timer = w:CreateFontString(nil, "OVERLAY")

  itemPool[idx] = w
  return w
end

local function positionItem(widget, idx, width, height, growth)
  local step = idx - 1
  local gap = 6
  widget:ClearAllPoints()
  if growth == "UP" then
    widget:SetPoint("BOTTOMLEFT", reminderAnchor, "BOTTOMLEFT", 0, step * (height + gap))
  elseif growth == "LEFT" then
    widget:SetPoint("TOPRIGHT", reminderAnchor, "TOPRIGHT", -step * (width + gap), 0)
  elseif growth == "RIGHT" then
    widget:SetPoint("TOPLEFT", reminderAnchor, "TOPLEFT", step * (width + gap), 0)
  else
    widget:SetPoint("TOPLEFT", reminderAnchor, "TOPLEFT", 0, -step * (height + gap))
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
  ensureAnchors()
  if not RF.IsModuleEnabled("Reminders") or type(visibleList) ~= "table" or #visibleList == 0 then
    Display.ClearReminders()
    return
  end

  local mode = getSetting("reminders.displayMode", "bar")
  local growth = getSetting("reminders.growth", "DOWN")
  local barW = tonumber(getSetting("reminders.barWidth", 240)) or 240
  local barH = tonumber(getSetting("reminders.barHeight", 26)) or 26
  local iconSz = tonumber(getSetting("reminders.iconSize", 42)) or 42
  local fontSize = tonumber(getSetting("reminders.fontSize", 13)) or 13
  local urgentGlow = getSetting("reminders.iconGlow", true)
  local themeKey = tostring(getSetting("core.theme", "glass"))
  local fontKey = tostring(getSetting("core.font", "")) .. ":" .. tostring(getSetting("core.fontOutline", ""))
  local pal = RF.Theme.GetPalette()
  local barTex = RF.Theme.GetBarTexture()

  for i = #visibleList + 1, #itemPool do
    itemPool[i]:Hide()
  end

  for i = 1, #visibleList do
    local item = visibleList[i]
    local rem = item.entry
    local w = acquireItem(i)
    local textFormatted = getFormattedText(rem)
    local remStr = (item.remaining <= 0) and "NOW!" or string.format("%.1f", item.remaining)
    local isUrgent = item.urgent == true
    local borderKey = (isUrgent and urgentGlow) and "borderStrong" or "border"
    local effMode = rem.displayType or mode
    if effMode ~= "bar" and effMode ~= "icon" and effMode ~= "text" and effMode ~= "circle" then
      effMode = mode
    end

    local styleKey = table.concat({
      effMode, growth, tostring(i), tostring(barW), tostring(barH), tostring(iconSz),
      tostring(fontSize), themeKey, fontKey, tostring(barTex), borderKey, isUrgent and "U" or "N",
    }, "|")

    if w._styleKey ~= styleKey then
      w._styleKey = styleKey
      if effMode == "icon" or effMode == "circle" then
        w:SetSize(iconSz, iconSz)
        positionItem(w, i, iconSz, iconSz, growth)
        RF.Theme.ApplyBackdrop(w, "panelSolid", borderKey)
        w.bar:Hide()
        w.iconFrame:ClearAllPoints()
        w.iconFrame:SetAllPoints(w)
        RF.Theme.ApplyBackdrop(w.iconFrame, "panelSolid", borderKey)
        RF.Theme.ApplyIconCrop(w.iconTex)
        w.iconFrame:Show()

        w.timer:ClearAllPoints()
        w.timer:SetPoint("CENTER", w, "CENTER", 0, 0)
        RF.Theme.StyleFontString(w.timer, fontSize + 2, isUrgent and "warning" or "headerText")

        w.label:ClearAllPoints()
        w.label:SetPoint("TOP", w, "BOTTOM", 0, -2)
        RF.Theme.StyleFontString(w.label, math.max(10, fontSize - 2), "textPrimary")
      elseif effMode == "text" then
        w:SetSize(barW, barH)
        positionItem(w, i, barW, barH, growth)
        w:SetBackdrop(nil)
        w.bar:Hide()
        w.iconFrame:Hide()

        w.label:ClearAllPoints()
        w.label:SetPoint("LEFT", w, "LEFT", 0, 0)
        RF.Theme.StyleFontString(w.label, fontSize + 2, isUrgent and "warning" or "headerText")
      else
        -- Default: "bar"
        w:SetSize(barW, barH)
        positionItem(w, i, barW, barH, growth)
        RF.Theme.ApplyBackdrop(w, "barBg", borderKey)

        w.iconFrame:ClearAllPoints()
        w.iconFrame:SetPoint("LEFT", w, "LEFT", 0, 0)
        w.iconFrame:SetSize(barH, barH)
        RF.Theme.ApplyBackdrop(w.iconFrame, "panelSolid", borderKey)
        RF.Theme.ApplyIconCrop(w.iconTex)
        w.iconFrame:Show()

        w.bar:ClearAllPoints()
        w.bar:SetPoint("TOPLEFT", w.iconFrame, "TOPRIGHT", 1, -1)
        w.bar:SetPoint("BOTTOMRIGHT", w, "BOTTOMRIGHT", -1, 1)
        w.bar:SetStatusBarTexture(barTex)
        local barCol = isUrgent and pal.warning or pal.accent
        w.bar:SetStatusBarColor(barCol[1], barCol[2], barCol[3], 0.55)
        w.bar:Show()

        w.label:ClearAllPoints()
        w.label:SetPoint("LEFT", w.bar, "LEFT", 6, 0)
        w.label:SetPoint("RIGHT", w.timer, "LEFT", -6, 0)
        w.label:SetJustifyH("LEFT")
        RF.Theme.StyleFontString(w.label, fontSize, "headerText")

        w.timer:ClearAllPoints()
        w.timer:SetPoint("RIGHT", w.bar, "RIGHT", -6, 0)
        RF.Theme.StyleFontString(w.timer, fontSize, isUrgent and "warning" or "accentText")
      end
    end

    -- Per-tick lightweight updates only (icon texture on change, value, text).
    if effMode == "icon" or effMode == "circle" then
      if w._spellId ~= rem.spellId then
        w._spellId = rem.spellId
        w.iconTex:SetTexture(getSpellIcon(rem.spellId))
      end
      w.timer:SetText(remStr)
      w.label:SetText(textFormatted)
    elseif effMode == "text" then
      w.label:SetText(textFormatted .. "  |cff7dd3fc" .. remStr .. "|r")
      w.timer:SetText("")
    else
      if w._spellId ~= rem.spellId then
        w._spellId = rem.spellId
        w.iconTex:SetTexture(getSpellIcon(rem.spellId))
      end
      w.bar:SetValue(item.progress)
      w.label:SetText(textFormatted)
      w.timer:SetText(remStr)
    end

    w:Show()
  end
end

function Display.RenderNote(runtime, elapsed)
  if not RF.IsWoW then
    return
  end
  ensureAnchors()
  if not noteAnchor then
    return
  end
  local enabled = RF.IsModuleEnabled("Reminders") and getSetting("note.enabled", true)
  local showOutside = getSetting("note.showOutsideRaid", true)
  local inRaid = (type(IsInRaid) == "function" and IsInRaid()) or runtime.active
  if not enabled or (not inRaid and not showOutside and not (RF.Mover and RF.Mover.IsUnlocked())) then
    noteAnchor:Hide()
    return
  end

  local noteFontSize = tonumber(getSetting("note.fontSize", 12)) or 12
  local noteStyleKey = table.concat({
    tostring(getSetting("core.theme", "glass")),
    tostring(getSetting("core.font", "")),
    tostring(getSetting("core.fontOutline", "")),
    tostring(noteFontSize),
  }, "|")
  if noteAnchor._styleKey ~= noteStyleKey then
    noteAnchor._styleKey = noteStyleKey
    RF.Theme.ApplyBackdrop(noteAnchor, "panelBg", "border")
    RF.Theme.StyleFontString(noteAnchor.header, 11, "accentText")
    RF.Theme.StyleFontString(noteAnchor.body, noteFontSize, "textPrimary")
  end

  local personalOnly = getSetting("note.personalOnly", true)
  local dynamicCd = getSetting("note.dynamicCountdown", true)
  local hidePassed = getSetting("note.hidePassed", true)

  local lines = {}
  if type(runtime.staticLines) == "table" then
    for i = 1, #runtime.staticLines do
      lines[#lines + 1] = Reminders.NoteParser.FormatText(runtime.staticLines[i])
    end
  end

  local src = personalOnly and runtime.reminders or runtime.allLines
  if type(src) == "table" then
    for i = 1, #src do
      local rem = src[i]
      local remaining = runtime.active and Reminders.Engine.RemainingFor(rem) or nil
      local passed = remaining ~= nil and remaining < -2.0
      if not (runtime.active and hidePassed and passed) then
        local timeTag
        if runtime.active and dynamicCd and remaining ~= nil then
          if remaining <= 0 then
            timeTag = "|cfff59e0bNOW|r"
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

  local sourceTag = runtime.planSource and (" · " .. tostring(runtime.planSource)) or ""
  noteAnchor.header:SetText("RAID NOTE" .. sourceTag)
  if #lines == 0 then
    noteAnchor.body:SetText("|cff94a3b8No assignments loaded for this boss.\nRun Room Forty Toolkit sync or /rf paste.|r")
  else
    noteAnchor.body:SetText(table.concat(lines, "\n"))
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
end

return Display
