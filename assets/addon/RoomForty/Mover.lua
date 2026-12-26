-- [RoomForty] Taint-free custom `/rf unlock` HUD Mover & Mover Inspector
-- (Wave 6.1c — Atmospheric Glass GQ-10, Q8 arrow textures + editable X/Y).
--
-- Features:
--   * Registers named HUD anchors with default position & label.
--   * Optional magnetic snap grid + center crosshair when unlocked.
--   * Floating 564x44 Atmospheric Glass Mover Inspector with crisp texture arrow
--     nudge buttons (no blank ASCII glyphs; Shift+Click = 10px), editable X/Y
--     numeric boxes, Snap toggle, Reset, and Lock HUD.
--   * Auto-docks away from the active anchor (bottom vs top).
--   * Immediately locks and hides overlays on PLAYER_REGEN_DISABLED (combat).
--   * Read-only spec-change listener (`core.specProfileSync`) for automatic
--     profile switching without registering frames into Blizzard Edit Mode.

local RF = _G.RoomForty
local Mover = {}
RF.Mover = Mover

local anchors = {}
local anchorOrder = {}
local unlocked = false
local selectedKey = nil
local gridFrame = nil
local inspectorFrame = nil

local function snapValue(val)
  if RF.Profile and RF.Profile.Get("core.snapGrid") then
    local step = tonumber(RF.Profile.Get("core.snapSize")) or 10
    if step > 1 then
      return math.floor((val / step) + 0.5) * step
    end
  end
  return math.floor(val + 0.5)
end

Mover.SnapValue = snapValue

-- C3: Single canonical anchor rect + savePoint contract shared by Preview.lua,
-- Display.lua, and Mover.lua so Preview and live combat HUD align pixel-for-pixel.
Mover.HUD_ANCHOR_RECTS = {
  remindersBars = {
    width = 268,
    height = 28,
    savePoint = "TOPLEFT",
    default = { point = "TOPLEFT", relPoint = "CENTER", x = -414, y = 54 },
  },
  remindersIcons = {
    width = 180,
    height = 48,
    savePoint = "TOPLEFT",
    default = { point = "TOPLEFT", relPoint = "CENTER", x = -370, y = 194 },
  },
  remindersText = {
    width = 320,
    height = 30,
    savePoint = "TOP",
    default = { point = "TOP", relPoint = "CENTER", x = 0, y = 225 },
  },
  remindersCircles = {
    width = 180,
    height = 56,
    savePoint = "TOPLEFT",
    default = { point = "TOPLEFT", relPoint = "CENTER", x = 190, y = 178 },
  },
  raidNote = {
    width = 276,
    height = 210,
    savePoint = "TOPLEFT",
    default = { point = "TOPLEFT", relPoint = "LEFT", x = 24, y = 245 },
  },
}

function Mover.GetHudAnchorRect(key)
  return Mover.HUD_ANCHOR_RECTS[key]
end

function Mover.IsUnlocked()
  return unlocked
end

function Mover.GetAnchorEntry(key)
  return anchors[key]
end

function Mover.GetRegisteredKeys()
  local out = {}
  for i = 1, #anchorOrder do
    out[i] = anchorOrder[i]
  end
  return out
end

function Mover.ApplyAnchor(key)
  local entry = anchors[key]
  if not entry or not entry.frame then
    return
  end
  if type(InCombatLockdown) == "function" and InCombatLockdown() and entry.combatProtected then
    return
  end
  local saved = RF.Profile and RF.Profile.GetAnchor(key, entry.default) or entry.default
  if not saved then
    return
  end
  entry.frame:ClearAllPoints()
  entry.frame:SetPoint(
    saved.point or "CENTER",
    UIParent,
    saved.relPoint or saved.point or "CENTER",
    saved.x or 0,
    saved.y or 0
  )
end

function Mover.RegisterAnchor(key, frame, opts)
  opts = opts or {}
  if not anchors[key] then
    anchorOrder[#anchorOrder + 1] = key
  end
  local rect = Mover.HUD_ANCHOR_RECTS[key]
  local def = rect and rect.default or nil
  local defaultAnchor = {
    point = opts.point or (def and def.point) or "CENTER",
    relPoint = opts.relPoint or (def and def.relPoint) or opts.point or "CENTER",
    x = (opts.x ~= nil) and opts.x or (def and def.x) or 0,
    y = (opts.y ~= nil) and opts.y or (def and def.y) or 0,
  }
  anchors[key] = {
    key = key,
    frame = frame,
    label = opts.label or key,
    default = defaultAnchor,
    savePoint = opts.savePoint or (rect and rect.savePoint) or "CENTER",
    combatProtected = opts.combatProtected == true,
    overlay = nil,
  }
  if RF.IsWoW and frame then
    Mover.ApplyAnchor(key)
  end
  return anchors[key]
end

function Mover.ApplyAllAnchors()
  for i = 1, #anchorOrder do
    Mover.ApplyAnchor(anchorOrder[i])
  end
end

local function updateInspector()
  if not inspectorFrame or not unlocked then
    return
  end
  local entry = selectedKey and anchors[selectedKey]
  if not entry then
    inspectorFrame.title:SetText("Select a HUD anchor")
    inspectorFrame.xBox:SetText("0")
    inspectorFrame.yBox:SetText("0")
    return
  end
  local saved = RF.Profile and RF.Profile.GetAnchor(entry.key, entry.default) or entry.default
  inspectorFrame.title:SetText(entry.label)
  inspectorFrame._updatingInputs = true
  inspectorFrame.xBox:SetText(tostring(math.floor((saved.x or 0) + 0.5)))
  inspectorFrame.yBox:SetText(tostring(math.floor((saved.y or 0) + 0.5)))
  inspectorFrame._updatingInputs = false
  if inspectorFrame.btnSnap then
    inspectorFrame.btnSnap:SetActiveState(RF.Profile and RF.Profile.Get("core.snapGrid") == true)
  end

  -- Auto-dock away from top-center anchors so upper HUD elements are never obscured.
  inspectorFrame:ClearAllPoints()
  if (saved.y or 0) > 80 then
    inspectorFrame:SetPoint("BOTTOM", UIParent, "BOTTOM", 0, 28)
  else
    inspectorFrame:SetPoint("TOP", UIParent, "TOP", 0, -28)
  end
end

local function highlightSelected()
  local pal = RF.Theme.GetPalette()
  for i = 1, #anchorOrder do
    local entry = anchors[anchorOrder[i]]
    if entry and entry.overlay then
      if entry.key == selectedKey then
        entry.overlay:SetBackdropBorderColor(pal.accentCyan[1], pal.accentCyan[2], pal.accentCyan[3], 1)
        entry.overlay:SetBackdropColor(pal.bgAccentBtn[1], pal.bgAccentBtn[2], pal.bgAccentBtn[3], 0.45)
      else
        entry.overlay:SetBackdropBorderColor(pal.borderHairline[1], pal.borderHairline[2], pal.borderHairline[3], 0.90)
        entry.overlay:SetBackdropColor(pal.bgShell[1], pal.bgShell[2], pal.bgShell[3], 0.55)
      end
    end
  end
end

function Mover.ComputeAnchorCoords(frame, savePoint)
  if not frame or not UIParent then
    return nil
  end
  local ux, uy = UIParent:GetCenter()
  if not ux or not uy then
    return nil
  end
  local pt = savePoint or "CENTER"
  if pt == "TOPLEFT" then
    local left, top = frame:GetLeft(), frame:GetTop()
    if left and top then
      return "TOPLEFT", "CENTER", snapValue(left - ux), snapValue(top - uy)
    end
  elseif pt == "TOP" then
    local cx = frame:GetCenter()
    local top = frame:GetTop()
    if cx and top then
      return "TOP", "CENTER", snapValue(cx - ux), snapValue(top - uy)
    end
  end
  local cx, cy = frame:GetCenter()
  if not cx or not cy then
    return nil
  end
  return "CENTER", "CENTER", snapValue(cx - ux), snapValue(cy - uy)
end

function Mover.SaveFramePosition(key, frame, savePoint)
  if not key or not frame then
    return nil
  end
  local entry = anchors[key]
  local rect = Mover.HUD_ANCHOR_RECTS[key]
  local pt = savePoint or (entry and entry.savePoint) or (rect and rect.savePoint) or "CENTER"
  local point, relPoint, x, y = Mover.ComputeAnchorCoords(frame, pt)
  if not point then
    return nil
  end
  RF.Profile.SetAnchor(key, point, relPoint, x, y)
  Mover.ApplyAnchor(key)
  return point, relPoint, x, y
end

local function saveFramePosition(entry)
  if not entry or not entry.frame then
    return
  end
  Mover.SaveFramePosition(entry.key, entry.frame, entry.savePoint)
  updateInspector()
end

function Mover.SetSelectedPosition(x, y)
  local entry = selectedKey and anchors[selectedKey]
  if not entry then
    return
  end
  local saved = RF.Profile.GetAnchor(entry.key, entry.default) or entry.default
  local nx = tonumber(x)
  local ny = tonumber(y)
  if nx == nil then nx = saved.x or 0 end
  if ny == nil then ny = saved.y or 0 end
  RF.Profile.SetAnchor(entry.key, saved.point or "CENTER", saved.relPoint or "CENTER", nx, ny)
  Mover.ApplyAnchor(entry.key)
  updateInspector()
end

function Mover.Nudge(dx, dy)
  local entry = selectedKey and anchors[selectedKey]
  if not entry then
    return
  end
  local mult = (type(_G.IsShiftKeyDown) == "function" and _G.IsShiftKeyDown()) and 10 or 1
  local saved = RF.Profile.GetAnchor(entry.key, entry.default) or entry.default
  local x = (saved.x or 0) + (dx or 0) * mult
  local y = (saved.y or 0) + (dy or 0) * mult
  RF.Profile.SetAnchor(entry.key, saved.point or "CENTER", saved.relPoint or "CENTER", x, y)
  Mover.ApplyAnchor(entry.key)
  updateInspector()
end

local function ensureGridAndInspector()
  if not RF.IsWoW then
    return
  end
  if not gridFrame then
    gridFrame = CreateFrame("Frame", "RoomFortyMoverGrid", UIParent)
    gridFrame:SetAllPoints(UIParent)
    gridFrame:SetFrameStrata("BACKGROUND")
    gridFrame:Hide()

    local hLine = gridFrame:CreateTexture(nil, "OVERLAY")
    hLine:SetColorTexture(0.220, 0.741, 0.973, 0.22)
    hLine:SetHeight(1)
    hLine:SetPoint("LEFT", gridFrame, "LEFT")
    hLine:SetPoint("RIGHT", gridFrame, "RIGHT")
    hLine:SetPoint("CENTER", gridFrame, "CENTER", 0, 0)

    local vLine = gridFrame:CreateTexture(nil, "OVERLAY")
    vLine:SetColorTexture(0.220, 0.741, 0.973, 0.22)
    vLine:SetWidth(1)
    vLine:SetPoint("TOP", gridFrame, "TOP")
    vLine:SetPoint("BOTTOM", gridFrame, "BOTTOM")
    vLine:SetPoint("CENTER", gridFrame, "CENTER", 0, 0)
  end

  if not inspectorFrame then
    -- GQ-10 §2: 564x44 Atmospheric Glass floating dock bar
    inspectorFrame = CreateFrame("Frame", "RoomFortyMoverInspector", UIParent, "BackdropTemplate")
    inspectorFrame:SetSize(616, 44)
    inspectorFrame:SetFrameStrata("DIALOG")
    inspectorFrame:SetPoint("TOP", UIParent, "TOP", 0, -28)
    RF.Theme.ApplyGlassFrame(inspectorFrame, "bgShell", { hairlineKey = "accentCyan", specular = true })
    inspectorFrame:Hide()
    RF.Widgets.CloseOnEscape(inspectorFrame, function()
      Mover.Lock()
    end)

    local title = inspectorFrame:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
    title:SetPoint("LEFT", inspectorFrame, "LEFT", 12, 0)
    title:SetWidth(134)
    title:SetJustifyH("LEFT")
    title:SetWordWrap(false)
    RF.Theme.StyleFontString(title, 12, "textPrimary", "window")
    inspectorFrame.title = title

    local xLbl = inspectorFrame:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
    xLbl:SetPoint("LEFT", title, "RIGHT", 6, 0)
    RF.Theme.StyleFontString(xLbl, 11, "textMuted", "window")
    xLbl:SetText("X")

    local xBox = RF.Widgets.CreateEditBox(inspectorFrame, {
      width = 58,
      height = 26,
      fontSize = 11.5,
      onEnter = function(val, self)
        if not inspectorFrame._updatingInputs then
          Mover.SetSelectedPosition(val, nil)
        end
        if self and type(self.ClearFocus) == "function" then
          self:ClearFocus()
        end
      end,
      onEscape = function()
        inspectorFrame._cancelEdit = true
        updateInspector()
      end,
    })
    xBox:SetJustifyH("CENTER")
    xBox:SetPoint("LEFT", xLbl, "RIGHT", 4, 0)
    xBox:HookScript("OnEditFocusLost", function(self)
      if inspectorFrame._cancelEdit then
        inspectorFrame._cancelEdit = false
        return
      end
      if not inspectorFrame._updatingInputs then
        Mover.SetSelectedPosition(self:GetText(), nil)
      end
    end)
    inspectorFrame.xBox = xBox

    local yLbl = inspectorFrame:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
    yLbl:SetPoint("LEFT", xBox, "RIGHT", 8, 0)
    RF.Theme.StyleFontString(yLbl, 11, "textMuted", "window")
    yLbl:SetText("Y")

    local yBox = RF.Widgets.CreateEditBox(inspectorFrame, {
      width = 58,
      height = 26,
      fontSize = 11.5,
      onEnter = function(val, self)
        if not inspectorFrame._updatingInputs then
          Mover.SetSelectedPosition(nil, val)
        end
        if self and type(self.ClearFocus) == "function" then
          self:ClearFocus()
        end
      end,
      onEscape = function()
        inspectorFrame._cancelEdit = true
        updateInspector()
      end,
    })
    yBox:SetJustifyH("CENTER")
    yBox:SetPoint("LEFT", yLbl, "RIGHT", 4, 0)
    yBox:HookScript("OnEditFocusLost", function(self)
      if inspectorFrame._cancelEdit then
        inspectorFrame._cancelEdit = false
        return
      end
      if not inspectorFrame._updatingInputs then
        Mover.SetSelectedPosition(nil, self:GetText())
      end
    end)
    inspectorFrame.yBox = yBox

    -- Q8: Crisp 26x26 texture arrow buttons (zero ASCII glyph fallback issues)
    local btnLeft = RF.Widgets.CreateButton(inspectorFrame, {
      arrow = "left",
      width = 26,
      height = 26,
      tooltipTitle = "Nudge Left",
      tooltip = "Click: 1px · Shift+Click: 10px",
      onClick = function() Mover.Nudge(-1, 0) end,
    })
    btnLeft:SetPoint("LEFT", yBox, "RIGHT", 10, 0)

    local btnRight = RF.Widgets.CreateButton(inspectorFrame, {
      arrow = "right",
      width = 26,
      height = 26,
      tooltipTitle = "Nudge Right",
      tooltip = "Click: 1px · Shift+Click: 10px",
      onClick = function() Mover.Nudge(1, 0) end,
    })
    btnRight:SetPoint("LEFT", btnLeft, "RIGHT", 2, 0)

    local btnUp = RF.Widgets.CreateButton(inspectorFrame, {
      arrow = "up",
      width = 26,
      height = 26,
      tooltipTitle = "Nudge Up",
      tooltip = "Click: 1px · Shift+Click: 10px",
      onClick = function() Mover.Nudge(0, 1) end,
    })
    btnUp:SetPoint("LEFT", btnRight, "RIGHT", 2, 0)

    local btnDown = RF.Widgets.CreateButton(inspectorFrame, {
      arrow = "down",
      width = 26,
      height = 26,
      tooltipTitle = "Nudge Down",
      tooltip = "Click: 1px · Shift+Click: 10px",
      onClick = function() Mover.Nudge(0, -1) end,
    })
    btnDown:SetPoint("LEFT", btnUp, "RIGHT", 2, 0)

    local btnSnap = RF.Widgets.CreateButton(inspectorFrame, {
      label = "Snap",
      width = 50,
      height = 26,
      fontSize = 11.5,
      tooltipTitle = "Grid Snap",
      tooltip = "Toggle magnetic snapping when dragging HUD anchors.",
      onClick = function()
        local cur = RF.Profile.Get("core.snapGrid")
        RF.Profile.SetOverride("core.snapGrid", not cur)
        updateInspector()
      end,
    })
    btnSnap:SetPoint("LEFT", btnDown, "RIGHT", 8, 0)
    inspectorFrame.btnSnap = btnSnap

    local btnReset = RF.Widgets.CreateButton(inspectorFrame, {
      label = "Reset",
      width = 54,
      height = 26,
      fontSize = 11.5,
      tooltipTitle = "Reset Anchor",
      tooltip = "Restore the selected HUD anchor to its default position.",
      onClick = function()
        if selectedKey then
          RF.Profile.ResetAnchor(selectedKey)
          Mover.ApplyAnchor(selectedKey)
          updateInspector()
        end
      end,
    })
    btnReset:SetPoint("LEFT", btnSnap, "RIGHT", 6, 0)

    local btnLock = RF.Widgets.CreateButton(inspectorFrame, {
      label = "Lock HUD",
      width = 76,
      height = 26,
      fontSize = 11.5,
      variant = "accent",
      tooltipTitle = "Lock HUD",
      tooltip = "Save anchor positions and return to normal play. Esc does the same.",
      onClick = function()
        Mover.Lock()
      end,
    })
    btnLock:SetPoint("LEFT", btnReset, "RIGHT", 6, 0)
  end
end

local function ensureOverlay(entry)
  if entry.overlay or not entry.frame then
    return
  end
  local ov = CreateFrame("Frame", nil, entry.frame, "BackdropTemplate")
  ov:SetAllPoints(entry.frame)
  ov:SetFrameStrata("DIALOG")
  ov:EnableMouse(true)
  ov:RegisterForDrag("LeftButton")
  RF.Theme.ApplyBackdrop(ov, "bgShell", "borderHairline")

  local label = ov:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  label:SetPoint("CENTER")
  RF.Theme.StyleFontString(label, 11.5, "textPrimary", "hud")
  label:SetText(entry.label)

  ov:SetScript("OnMouseDown", function()
    selectedKey = entry.key
    highlightSelected()
    updateInspector()
  end)
  ov:SetScript("OnDragStart", function()
    if type(InCombatLockdown) == "function" and InCombatLockdown() then
      return
    end
    selectedKey = entry.key
    highlightSelected()
    entry.frame:SetMovable(true)
    entry.frame:StartMoving()
  end)
  ov:SetScript("OnDragStop", function()
    entry.frame:StopMovingOrSizing()
    saveFramePosition(entry)
  end)
  ov:Hide()
  entry.overlay = ov
end

function Mover.Unlock()
  if type(InCombatLockdown) == "function" and InCombatLockdown() then
    RF.PrintError("Cannot unlock HUD anchors during combat.")
    return false
  end
  -- Unlocking again would note every sample shown here as shown before the unlock.
  if unlocked then
    return true
  end
  if RF.Preview and RF.Preview.IsActive and RF.Preview.IsActive() then
    RF.Preview.Exit(true)
  end
  unlocked = true
  if RF.IsWoW then
    ensureGridAndInspector()
    if gridFrame then gridFrame:Show() end
    if inspectorFrame then inspectorFrame:Show() end
    for i = 1, #anchorOrder do
      local entry = anchors[anchorOrder[i]]
      if entry and entry.frame then
        ensureOverlay(entry)
        entry.wasShownBeforeUnlock = (type(entry.frame.IsShown) == "function" and entry.frame:IsShown() == true)
        entry.frame:Show()
        if entry.overlay then
          entry.overlay:Show()
        end
        if not selectedKey then
          selectedKey = entry.key
        end
      end
    end
    highlightSelected()
    updateInspector()
    -- Windows shown as anchors joined the Escape list above us: Escape locks first.
    if inspectorFrame then RF.Widgets.PushDialog(inspectorFrame) end
  end
  RF.FireCallback("MOVER_UNLOCKED")
  return true
end

function Mover.Lock()
  if not unlocked then
    return
  end
  unlocked = false
  if RF.IsWoW then
    if gridFrame then gridFrame:Hide() end
    if inspectorFrame then inspectorFrame:Hide() end
    for i = 1, #anchorOrder do
      local entry = anchors[anchorOrder[i]]
      if entry then
        if entry.frame and type(entry.frame.StopMovingOrSizing) == "function" then
          pcall(entry.frame.StopMovingOrSizing, entry.frame)
        end
        if entry.overlay then
          entry.overlay:Hide()
        end
        if entry.frame and entry.wasShownBeforeUnlock == false then
          entry.frame:Hide()
        end
        entry.wasShownBeforeUnlock = nil
      end
    end
  end
  RF.FireCallback("MOVER_LOCKED")
end

function Mover.Toggle()
  if unlocked then
    Mover.Lock()
  else
    Mover.Unlock()
  end
end

if RF.IsWoW then
  RF.RegisterCallback("PROFILE_CHANGED", Mover, function()
    Mover.ApplyAllAnchors()
    if unlocked then
      updateInspector()
    end
  end)
  RF.RegisterCallback("SETTING_CHANGED", Mover, function(_, key)
    if key == "core.snapGrid" and unlocked then
      updateInspector()
    end
  end)
  local frame = CreateFrame("Frame")
  frame:RegisterEvent("PLAYER_REGEN_DISABLED")
  frame:RegisterEvent("ACTIVE_PLAYER_SPECIALIZATION_CHANGED")
  frame:RegisterEvent("PLAYER_LOGIN")
  frame:SetScript("OnEvent", function(_, event)
    if event == "PLAYER_REGEN_DISABLED" then
      Mover.Lock()
    elseif event == "ACTIVE_PLAYER_SPECIALIZATION_CHANGED" or event == "PLAYER_LOGIN" then
      if RF.Profile and RF.Profile.Get("core.specProfileSync") then
        local specId = RF.GetSpecInfo()
        local db = RF.Profile.GetDB()
        local mapped = specId and db.specProfiles and db.specProfiles[specId]
        if mapped and mapped ~= RF.Profile.GetActiveProfileName() then
          RF.Profile.SelectProfile(mapped)
        end
      end
    end
  end)
end

return Mover
