-- [RoomForty] Taint-free custom `/rf unlock` HUD Mover & Mover Inspector
-- (Wave 6.1a — Midnight 12.1.7).
--
-- Features (GQ-6 §3 + mockup polish #2):
--   * Registers named HUD anchors with default position & label.
--   * Optional 10px magnetic snap grid + center crosshair when unlocked.
--   * Floating Mover Inspector (Point, X, Y, 1px arrow nudge, Snap toggle,
--     Reset, Lock HUD) that auto-docks away from the active anchor (bottom vs
--     top) so top-center anchors like Moving Timeline are never covered.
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

function Mover.IsUnlocked()
  return unlocked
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
  local defaultAnchor = {
    point = opts.point or "CENTER",
    relPoint = opts.relPoint or opts.point or "CENTER",
    x = opts.x or 0,
    y = opts.y or 0,
  }
  anchors[key] = {
    key = key,
    frame = frame,
    label = opts.label or key,
    default = defaultAnchor,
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
    inspectorFrame.title:SetText("Select a HUD anchor to nudge")
    inspectorFrame.coords:SetText("Drag any highlighted box or click to select")
    return
  end
  local saved = RF.Profile and RF.Profile.GetAnchor(entry.key, entry.default) or entry.default
  inspectorFrame.title:SetText(entry.label .. "  (" .. (saved.point or "CENTER") .. ")")
  inspectorFrame.coords:SetText(string.format("X: %d   Y: %d", saved.x or 0, saved.y or 0))

  -- Mockup polish #2: auto-dock away from top-center anchors so Moving Timeline
  -- or upper reminders are never obscured by the inspector bar.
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
        entry.overlay:SetBackdropBorderColor(pal.accent[1], pal.accent[2], pal.accent[3], 1)
        entry.overlay:SetBackdropColor(pal.accentSoft[1], pal.accentSoft[2], pal.accentSoft[3], 0.35)
      else
        entry.overlay:SetBackdropBorderColor(pal.borderStrong[1], pal.borderStrong[2], pal.borderStrong[3], 0.85)
        entry.overlay:SetBackdropColor(pal.panelBg[1], pal.panelBg[2], pal.panelBg[3], 0.45)
      end
    end
  end
end

local function saveFramePosition(entry)
  if not entry or not entry.frame then
    return
  end
  local cx, cy = entry.frame:GetCenter()
  local ux, uy = UIParent:GetCenter()
  if not cx or not ux then
    return
  end
  local x = snapValue(cx - ux)
  local y = snapValue(cy - uy)
  RF.Profile.SetAnchor(entry.key, "CENTER", "CENTER", x, y)
  Mover.ApplyAnchor(entry.key)
  updateInspector()
end

function Mover.Nudge(dx, dy)
  local entry = selectedKey and anchors[selectedKey]
  if not entry then
    return
  end
  local saved = RF.Profile.GetAnchor(entry.key, entry.default) or entry.default
  local x = (saved.x or 0) + (dx or 0)
  local y = (saved.y or 0) + (dy or 0)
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
    hLine:SetColorTexture(56 / 255, 189 / 255, 248 / 255, 0.25)
    hLine:SetHeight(1)
    hLine:SetPoint("LEFT", gridFrame, "LEFT")
    hLine:SetPoint("RIGHT", gridFrame, "RIGHT")
    hLine:SetPoint("CENTER", gridFrame, "CENTER", 0, 0)

    local vLine = gridFrame:CreateTexture(nil, "OVERLAY")
    vLine:SetColorTexture(56 / 255, 189 / 255, 248 / 255, 0.25)
    vLine:SetWidth(1)
    vLine:SetPoint("TOP", gridFrame, "TOP")
    vLine:SetPoint("BOTTOM", gridFrame, "BOTTOM")
    vLine:SetPoint("CENTER", gridFrame, "CENTER", 0, 0)
  end

  if not inspectorFrame then
    inspectorFrame = CreateFrame("Frame", "RoomFortyMoverInspector", UIParent, "BackdropTemplate")
    inspectorFrame:SetSize(460, 62)
    inspectorFrame:SetFrameStrata("DIALOG")
    inspectorFrame:SetPoint("TOP", UIParent, "TOP", 0, -28)
    RF.Theme.ApplyBackdrop(inspectorFrame, "panelSolid", "borderStrong")
    inspectorFrame:Hide()

    local title = inspectorFrame:CreateFontString(nil, "OVERLAY")
    title:SetPoint("TOPLEFT", 12, -8)
    RF.Theme.StyleFontString(title, 12, "headerText")
    inspectorFrame.title = title

    local coords = inspectorFrame:CreateFontString(nil, "OVERLAY")
    coords:SetPoint("BOTTOMLEFT", 12, 9)
    RF.Theme.StyleFontString(coords, 11, "textMuted")
    inspectorFrame.coords = coords

    local btnLeft = RF.Theme.CreateButton(inspectorFrame, "<", 24, 22, function() Mover.Nudge(-1, 0) end)
    btnLeft:SetPoint("RIGHT", inspectorFrame, "RIGHT", -240, 0)
    local btnRight = RF.Theme.CreateButton(inspectorFrame, ">", 24, 22, function() Mover.Nudge(1, 0) end)
    btnRight:SetPoint("LEFT", btnLeft, "RIGHT", 4, 0)
    local btnUp = RF.Theme.CreateButton(inspectorFrame, "^", 24, 22, function() Mover.Nudge(0, 1) end)
    btnUp:SetPoint("LEFT", btnRight, "RIGHT", 4, 0)
    local btnDown = RF.Theme.CreateButton(inspectorFrame, "v", 24, 22, function() Mover.Nudge(0, -1) end)
    btnDown:SetPoint("LEFT", btnUp, "RIGHT", 4, 0)

    local btnSnap = RF.Theme.CreateButton(inspectorFrame, "Snap", 50, 22, function()
      local cur = RF.Profile.Get("core.snapGrid")
      RF.Profile.SetOverride("core.snapGrid", not cur)
      RF.Print("Mover snap grid: " .. (not cur and "ON" or "OFF"))
    end)
    btnSnap:SetPoint("LEFT", btnDown, "RIGHT", 8, 0)

    local btnReset = RF.Theme.CreateButton(inspectorFrame, "Reset", 54, 22, function()
      if selectedKey then
        RF.Profile.ResetAnchor(selectedKey)
        Mover.ApplyAnchor(selectedKey)
        updateInspector()
      end
    end)
    btnReset:SetPoint("LEFT", btnSnap, "RIGHT", 6, 0)

    local btnLock = RF.Theme.CreateButton(inspectorFrame, "Lock", 54, 22, function()
      Mover.Lock()
    end)
    btnLock:SetPoint("LEFT", btnReset, "RIGHT", 6, 0)

    inspectorFrame.buttons = { btnLeft, btnRight, btnUp, btnDown, btnSnap, btnReset, btnLock }
  end
end

local function restyleInspector()
  if not inspectorFrame then
    return
  end
  RF.Theme.ApplyBackdrop(inspectorFrame, "panelSolid", "borderStrong")
  RF.Theme.StyleFontString(inspectorFrame.title, 12, "headerText")
  RF.Theme.StyleFontString(inspectorFrame.coords, 11, "textMuted")
  if type(inspectorFrame.buttons) == "table" then
    for i = 1, #inspectorFrame.buttons do
      local b = inspectorFrame.buttons[i]
      RF.Theme.ApplyBackdrop(b, "panelElevated", "border")
      if b.label then
        RF.Theme.StyleFontString(b.label, 11, "headerText")
      end
    end
  end
  if unlocked then
    highlightSelected()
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
  RF.Theme.ApplyBackdrop(ov, "panelBg", "borderStrong")

  local label = ov:CreateFontString(nil, "OVERLAY")
  label:SetPoint("CENTER")
  RF.Theme.StyleFontString(label, 11, "headerText")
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
  unlocked = true
  if RF.IsWoW then
    ensureGridAndInspector()
    restyleInspector()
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
    restyleInspector()
  end)
  RF.RegisterCallback("SETTING_CHANGED", Mover, function(_, key)
    if key == "core.theme" or key == "core.font" or key == "core.fontOutline" or key == "core.fontShadow" then
      restyleInspector()
    end
  end)
  local frame = CreateFrame("Frame")
  frame:RegisterEvent("PLAYER_REGEN_DISABLED")
  frame:RegisterEvent("ACTIVE_PLAYER_SPECIALIZATION_CHANGED")
  frame:SetScript("OnEvent", function(_, event)
    if event == "PLAYER_REGEN_DISABLED" then
      Mover.Lock()
    elseif event == "ACTIVE_PLAYER_SPECIALIZATION_CHANGED" then
      if RF.Profile and RF.Profile.Get("core.specProfileSync") and type(GetSpecialization) == "function" then
        local idx = GetSpecialization()
        local specId = idx and GetSpecializationInfo(idx)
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
