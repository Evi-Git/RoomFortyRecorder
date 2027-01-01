-- [RoomForty] Shared Atmospheric Glass Lua Widget Kit (Wave 6.1c — Midnight 12.1.7).
--
-- Reusable, taint-free UI primitives designed for Settings, Move on screen,
-- Version Matrix, Paste Modal, and upcoming PR 4 `/tk timeline`, `_Timers`,
-- `_QoL`, and `_Auras` pages:
--   * Independent Escape sub-dialog stack (PopDialog / PushDialog — Esc closes
--     only the topmost dialog without closing parents or tainting combat keys).
--   * `RF.WindowShell`              — Double-bordered glass frame + gradient header
--   * `RF.Button`                   — Secondary / Accent / Ghost / Danger / Icon button
--   * `RF.ToggleSwitch`             — Sliding 40x20 (or 36x18) glass switch
--   * `RF.SliderWithInput`          — Clamped slider + numeric EditBox + scroll wheel
--   * `RF.Dropdown`                 — Custom taint-free dropdown menu
--   * `RF.ScrollContainer`          — Slim 6px custom scrollbar (no parchment arrows)
--   * `RF.EditBox`                  — Single-line search/input with clear button
--   * `RF.CollapsibleEditorSection` — Tick-to-expand card (PR 4 Reminder Editor)
--   * `RF.SyncStatusPill`           — Layer A / B / sync status indicator pill
--   * Pure Lua helpers (`ClampStep`, `PushDialog`, `PopDialog`) tested in Lua 5.1.

local RF = _G.RoomForty
local Widgets = {}
RF.Widgets = Widgets

-- ---- Pure Lua helpers (tested headlessly in tools/addon/test_lua.lua) ------

--- Clamp `val` to `[minVal, maxVal]` and snap to `step` without wrapping.
function Widgets.ClampStep(val, minVal, maxVal, step)
  local n = tonumber(val)
  if not n then
    n = tonumber(minVal) or 0
  end
  local lo = tonumber(minVal)
  local hi = tonumber(maxVal)
  local st = tonumber(step)
  if st and st > 0 then
    local base = lo or 0
    local steps = math.floor(((n - base) / st) + 0.5)
    n = base + steps * st
    -- Clean IEEE-754 decimal drift for fractional steps (e.g. 0.05 / 0.1).
    n = math.floor(n * 10000 + 0.5) / 10000
  end
  if lo ~= nil and n < lo then
    n = lo
  end
  if hi ~= nil and n > hi then
    n = hi
  end
  return n
end

function Widgets.FormatNumber(val, step)
  local n = tonumber(val) or 0
  local st = tonumber(step) or 1
  if st >= 1 and math.floor(st) == st then
    return string.format("%d", math.floor(n + 0.5))
  elseif st >= 0.1 then
    return string.format("%.1f", n)
  end
  return string.format("%.2f", n)
end

-- ---- Independent Escape Sub-Dialog Stack -----------------------------------
-- Keeps ONLY the single topmost RoomForty dialog name registered in Blizzard's
-- `UISpecialFrames` so pressing Escape closes one layer at a time with zero
-- combat-protected keyboard hooks.

local dialogStack = {}
local registeredSpecialNames = {}

local function removeFromSpecialFrames(frameName)
  if type(_G.UISpecialFrames) ~= "table" or not frameName then
    return
  end
  for i = #_G.UISpecialFrames, 1, -1 do
    if _G.UISpecialFrames[i] == frameName then
      table.remove(_G.UISpecialFrames, i)
    end
  end
end

local function syncSpecialFrameTop()
  if type(_G.UISpecialFrames) ~= "table" then
    return
  end
  for name in pairs(registeredSpecialNames) do
    removeFromSpecialFrames(name)
  end
  local top = dialogStack[#dialogStack]
  if top and top.name and top.name ~= "" then
    registeredSpecialNames[top.name] = true
    table.insert(_G.UISpecialFrames, top.name)
  end
end

function Widgets.GetDialogStackDepth()
  return #dialogStack
end

function Widgets.GetTopDialogName()
  local top = dialogStack[#dialogStack]
  return top and top.name or nil
end

function Widgets.ResetDialogStack()
  for name in pairs(registeredSpecialNames) do
    removeFromSpecialFrames(name)
  end
  dialogStack = {}
  registeredSpecialNames = {}
end

function Widgets.PushDialog(frame, nameOverride)
  if not frame then
    return
  end
  local name = nameOverride or (type(frame.GetName) == "function" and frame:GetName()) or tostring(frame)
  -- Remove existing entry for this frame so re-focusing moves it to the top.
  for i = #dialogStack, 1, -1 do
    if dialogStack[i].frame == frame then
      table.remove(dialogStack, i)
    end
  end
  dialogStack[#dialogStack + 1] = { frame = frame, name = name }
  registeredSpecialNames[name] = true
  syncSpecialFrameTop()
end

-- A window brought to the front is the next one Escape closes. What it had opened
-- is its child, comes to the front with it, and stays above it. So does an open
-- menu, which is above every window.
local function raiseDialog(frame)
  local below, raised, menus = {}, {}, {}
  for _, entry in ipairs(dialogStack) do
    local up = entry.frame
    while up and up ~= frame do
      up = type(up.GetParent) == "function" and up:GetParent() or nil
    end
    local list = entry.frame._isMenu and menus or up and raised or below
    list[#list + 1] = entry
  end
  if #raised == 0 then return end
  for _, entry in ipairs(raised) do below[#below + 1] = entry end
  for _, entry in ipairs(menus) do below[#below + 1] = entry end
  dialogStack = below
  syncSpecialFrameTop()
end

function Widgets.PopDialog(frame, deferRestore)
  if not frame then
    return
  end
  local removedName = nil
  for i = #dialogStack, 1, -1 do
    if dialogStack[i].frame == frame then
      removedName = dialogStack[i].name
      table.remove(dialogStack, i)
    end
  end
  if removedName then
    removeFromSpecialFrames(removedName)
  end
  -- Defer re-registering the parent window until the next frame so Blizzard's
  -- `CloseSpecialWindows()` loop finishes on the closed child first.
  if deferRestore ~= false and type(_G.C_Timer) == "table" and type(_G.C_Timer.After) == "function" then
    _G.C_Timer.After(0, syncSpecialFrameTop)
  else
    syncSpecialFrameTop()
  end
end

function Widgets.CloseTopDialog()
  local top = dialogStack[#dialogStack]
  if not top then
    return false
  end
  local f = top.frame
  if f and type(f.Hide) == "function" then
    f:Hide()
  else
    Widgets.PopDialog(f, false)
  end
  return true
end

-- Puts `frame` on the Escape stack while it is open. Hiding the whole UI (Alt-Z) isn't
-- closing: it keeps its place, under anything it had opened.
local function stackWhileOpen(frame, name)
  frame:HookScript("OnShow", function(self)
    for i = 1, #dialogStack do
      if dialogStack[i].frame == self then return end
    end
    Widgets.PushDialog(self, name)
  end)
  -- One closed while the whole UI is hidden gets no second OnHide.
  if type(hooksecurefunc) == "function" then
    hooksecurefunc(frame, "Hide", function(self)
      if not self:IsShown() then Widgets.PopDialog(self, true) end
    end)
    hooksecurefunc(frame, "Raise", raiseDialog)
  end
end

--- Let Escape close `frame` one layer at a time, then call `onClose`. For frames that
--- aren't a window shell. Hiding the whole UI (Alt-Z) doesn't count as closing.
function Widgets.CloseOnEscape(frame, onClose)
  stackWhileOpen(frame)
  frame:HookScript("OnHide", function(self)
    if self:IsShown() then
      return
    end
    Widgets.PopDialog(self, true)
    onClose()
  end)
end

-- ---- Running Test Bar ------------------------------------------------------
-- One small "test is running" bar with a Stop button, shared by every test.

local testBar = nil
local testBarOwner = nil
local testBarStop = nil

function Widgets.HideTestBar(owner)
  if testBarOwner ~= owner then
    return
  end
  testBarOwner, testBarStop = nil, nil
  if testBar then
    testBar:Hide()
  end
end

--- Show the bar for `owner`; its Stop button and Escape call `onStop`. Starting a
--- second test stops the first.
function Widgets.ShowTestBar(owner, label, onStop)
  if not RF.IsWoW then
    return
  end
  if testBarOwner and testBarOwner ~= owner and testBarStop then
    testBarStop()
  end
  if not testBar then
    testBar = CreateFrame("Frame", "RoomFortyTestBar", UIParent, "BackdropTemplate")
    testBar:SetSize(300, 36)
    testBar:SetPoint("TOP", UIParent, "TOP", 0, -76) -- below the mover and preview bars
    testBar:SetFrameStrata("DIALOG")
    RF.Theme.ApplyGlassFrame(testBar, "bgShell", { hairlineKey = "accentCyan", specular = true })
    testBar.label = testBar:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
    testBar.label:SetPoint("LEFT", testBar, "LEFT", 14, 0)
    RF.Theme.StyleFontString(testBar.label, 12, "accentCyan", "window")
    testBar.stopBtn = Widgets.CreateButton(testBar, {
      label = "Stop (Esc)",
      width = 92,
      height = 24,
      fontSize = 11.5,
      variant = "accent",
      onClick = function()
        testBar:Hide()
      end,
    })
    testBar.stopBtn:SetPoint("RIGHT", testBar, "RIGHT", -8, 0)
    testBar:Hide()
    Widgets.CloseOnEscape(testBar, function()
      local stop = testBarStop
      testBarOwner, testBarStop = nil, nil
      if stop then
        stop()
      end
    end)
  end
  testBarOwner, testBarStop = owner, onStop
  testBar.label:SetText(label)
  testBar:Show()
end

-- ---- Countdown Ring --------------------------------------------------------
-- Circle reminders: a hollow ring that empties clockwise from the top, with
-- "icon Name (7)" above it. Move on screen and the live HUD both use this.

local RING_TEXTURE = "Interface\\AddOns\\RoomForty\\Media\\Ring.tga"

--- Width of the name under a reminder icon. Side by side a name only has its own
--- icon's slot (icon + spacing), or neighbours run into each other; stacked icons
--- have no neighbour, so the name may overhang. The client cuts it with "...".
function Widgets.IconLabelWidth(size, spacing, growth)
  if growth == "UP" or growth == "DOWN" then
    return math.max(size + 40, 96)
  end
  return size + spacing - 2
end

--- Width and height of one circle including its label line. The width keeps short
--- names apart when circles stack sideways.
function Widgets.GetRingCell(size, fontSize)
  return math.max(size, fontSize * 9), size + fontSize + 6
end

function Widgets.CreateCountdownRing(parent)
  local ring = CreateFrame("Cooldown", nil, parent, "CooldownFrameTemplate")
  ring.noCooldownCount = true -- OmniCC: the label already shows the time
  ring:SetHideCountdownNumbers(true)
  ring:SetDrawBling(false)
  ring:SetDrawEdge(false)
  ring:SetSwipeTexture(RING_TEXTURE)

  --- Place the ring at the bottom of `cell`, under the label line.
  function ring:Layout(cell, size, label)
    self:ClearAllPoints()
    self:SetSize(size, size)
    self:SetPoint("BOTTOM", cell, "BOTTOM", 0, 0)
    label:ClearAllPoints()
    label:SetPoint("BOTTOM", self, "TOP", 0, 4)
    label:SetWidth(0)
    label:SetJustifyH("CENTER")
    label:SetWordWrap(false)
  end

  --- Safe to call every tick: the client animates the sweep, so it only restarts
  --- when the end moved (new reminder, phase change).
  function ring:SetRemaining(remaining, duration)
    if remaining <= 0 then
      if self._endAt then
        self._endAt = nil
        self:Clear()
      end
      return
    end
    local endAt = RF.Now() + remaining
    if self._endAt and self._duration == duration and math.abs(endAt - self._endAt) < 0.15 then
      return
    end
    self._endAt, self._duration = endAt, duration
    self:SetCooldown(endAt - duration, duration)
  end

  return ring
end

--- "icon Name (7)". `icon` is optional.
--- `icon` as part of a text, cropped like every other icon; "" with none.
function Widgets.InlineIcon(icon)
  return icon and string.format("|T%s:0:0:0:0:64:64:5:59:5:59|t ", tostring(icon)) or ""
end

function Widgets.FormatRingLabel(icon, text, remaining)
  return Widgets.InlineIcon(icon) .. text .. " (" .. remaining .. ")"
end

-- ---- Shared Tooltip Helper -------------------------------------------------

function Widgets.AttachTooltip(frame, titleOrFn, bodyOrFn, anchor)
  if not frame or type(frame.HookScript) ~= "function" then
    return
  end
  frame:HookScript("OnEnter", function(self)
    if type(_G.GameTooltip) ~= "table" then
      return
    end
    local title = type(titleOrFn) == "function" and titleOrFn(self) or titleOrFn
    local body = type(bodyOrFn) == "function" and bodyOrFn(self) or bodyOrFn
    if (not title or title == "") and (not body or body == "") then
      return
    end
    _G.GameTooltip:SetOwner(self, anchor or "ANCHOR_RIGHT")
    if title and title ~= "" then
      _G.GameTooltip:AddLine(title, 0.945, 0.961, 0.976)
    end
    if body and body ~= "" then
      _G.GameTooltip:AddLine(body, 0.580, 0.639, 0.722, true)
    end
    _G.GameTooltip:Show()
  end)
  frame:HookScript("OnLeave", function()
    if type(_G.GameTooltip) == "table" then
      _G.GameTooltip:Hide()
    end
  end)
  frame:HookScript("OnHide", function()
    if type(_G.GameTooltip) == "table" then
      _G.GameTooltip:Hide()
    end
  end)
end

--- A chevron: "up", "down", "left" or "right".
function Widgets.CreateArrowTexture(parent, direction, size)
  local tex = parent:CreateTexture(nil, "OVERLAY")
  tex:SetSize(size or 12, size or 12)
  local upright = direction == "up" or direction == "down"
  RF.Theme.SetIcon(tex, upright and "down" or "right", direction == "up" or direction == "left")
  local col = RF.Theme.GetColor("textPrimary")
  tex:SetVertexColor(col[1], col[2], col[3], 0.95)
  return tex
end

-- ---- 1. RF.Button ----------------------------------------------------------

local BUTTON_VARIANTS = {
  secondary = {
    bg = "bgButton",
    bgHover = "bgButtonHover",
    border = "borderHairline",
    borderHover = "accentCyan",
    text = "textPrimary",
  },
  accent = {
    bg = "bgAccentBtn",
    bgHover = "bgAccentBtnHover",
    border = "accentCyan",
    borderHover = "accentCyan",
    text = "textPrimary",
  },
  ghost = {
    bg = "bgWell",
    bgHover = "bgCardHover",
    border = "borderHairline",
    borderHover = "accentCyan",
    text = "textSecondary",
  },
  danger = {
    bg = "bgDangerBtn",
    bgHover = "bgDangerBtnHover",
    border = "statusRed",
    borderHover = "statusRed",
    text = "textPrimary",
  },
}

local fits = setmetatable({}, { __mode = "k" }) -- how each button finds its width

--- Another font for our windows: buttons on the screen get the width for it.
function Widgets.RefitButtons()
  for _, fit in pairs(fits) do fit() end
end

function Widgets.CreateButton(parent, opts)
  opts = opts or {}
  local variantName = opts.variant or "secondary"
  local v = BUTTON_VARIANTS[variantName] or BUTTON_VARIANTS.secondary

  local btn = CreateFrame("Button", opts.name, parent, "BackdropTemplate")
  btn:SetSize(opts.width or 96, opts.height or 26)
  btn._variant = v
  btn._enabled = opts.disabled ~= true
  btn._active = opts.active == true
  btn._hovered = false
  btn._fontSize = opts.fontSize or 13
  -- `width` is the least: a wider font, or a longer label, makes the button wider. A
  -- `fixed` one is as wide as its place and cuts the text instead.
  local leastWidth = opts.width or 96
  local padding = (opts.height or 26) < 24 and 8 or 12

  local text = btn:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  text:SetPoint("CENTER", 0, 0)
  RF.Theme.StyleFontString(text, btn._fontSize, v.text, "window")
  text:SetText(opts.label or "")
  btn.label = text
  if opts.fixed then
    text:SetPoint("LEFT", btn, "LEFT", 8, 0)
    text:SetPoint("RIGHT", btn, "RIGHT", -8, 0)
    text:SetWordWrap(false)
    text:SetJustifyH(opts.justify or "CENTER")
  end

  if opts.arrow then
    btn.iconTex = Widgets.CreateArrowTexture(btn, opts.arrow, opts.iconSize or 12)
    btn.iconTex:SetPoint("CENTER", 0, 0)
    text:SetText("")
  elseif opts.glyph then
    btn.iconTex = btn:CreateTexture(nil, "OVERLAY")
    btn.iconTex:SetSize(opts.iconSize or 12, opts.iconSize or 12)
    btn.iconTex:SetPoint("CENTER", 0, 0)
    RF.Theme.SetIcon(btn.iconTex, opts.glyph)
    text:SetText("")
  elseif opts.icon then
    local ic = btn:CreateTexture(nil, "OVERLAY")
    ic:SetSize(opts.iconSize or 14, opts.iconSize or 14)
    if opts.label and opts.label ~= "" then
      ic:SetPoint("LEFT", btn, "LEFT", 7, 0)
      text:ClearAllPoints()
      text:SetPoint("LEFT", ic, "RIGHT", 5, 0)
    else
      ic:SetPoint("CENTER", 0, 0)
    end
    if opts.isAtlas and type(ic.SetAtlas) == "function" then
      pcall(ic.SetAtlas, ic, opts.icon, false)
    else
      ic:SetTexture(opts.icon)
      if opts.iconCrop then
        RF.Theme.ApplyIconCrop(ic, 0.08)
      end
    end
    btn.iconTex = ic
  end

  local function fit()
    if opts.fixed then return end
    local wide = math.ceil(text:GetStringWidth() or 0)
    if wide == 0 then return end -- only an icon: its size is given; or hidden and not measured yet: OnShow
    local beside = opts.icon and (opts.iconSize or 14) + 5 or 0
    btn:SetWidth(math.max(leastWidth, wide + beside + 2 * padding))
  end

  local function paint()
    local pal = RF.Theme.GetPalette()
    if not btn._enabled then
      RF.Theme.ApplyBackdrop(btn, "bgDisabled", "borderHairline")
      btn:SetBackdropBorderColor(pal.borderHairline[1], pal.borderHairline[2], pal.borderHairline[3], 0.35)
      RF.Theme.StyleFontString(btn.label, btn._fontSize, "textMuted", "window")
      if btn.iconTex then
        btn.iconTex:SetVertexColor(pal.textMuted[1], pal.textMuted[2], pal.textMuted[3], 0.55)
      end
      return
    end
    local bgKey = btn._active and "bgAccentBtn" or (btn._hovered and btn._variant.bgHover or btn._variant.bg)
    local bdKey = (btn._active or btn._hovered) and btn._variant.borderHover or btn._variant.border
    RF.Theme.ApplyBackdrop(btn, bgKey, bdKey)
    local txtKey = (btn._active or btn._hovered) and "textPrimary" or btn._variant.text
    RF.Theme.StyleFontString(btn.label, btn._fontSize, txtKey, "window")
    if btn.iconTex and not opts.keepIconColor then
      local icCol = (btn._active or btn._hovered) and pal.accentCyan or pal.textPrimary
      btn.iconTex:SetVertexColor(icCol[1], icCol[2], icCol[3], 1.0)
    end
  end

  local function refreshVisual()
    paint()
    fit() -- after it: another font may have been picked
  end

  btn.RefreshVisual = refreshVisual

  function btn:SetEnabledState(enabled)
    self._enabled = enabled == true
    self._hovered = false
    if type(self.SetEnabled) == "function" then
      self:SetEnabled(self._enabled)
    end
    refreshVisual()
  end

  function btn:SetActiveState(active)
    self._active = active == true
    refreshVisual()
  end

  function btn:SetVariant(name)
    self._variant = BUTTON_VARIANTS[name] or BUTTON_VARIANTS.secondary
    refreshVisual()
  end

  function btn:SetLabel(str)
    self.label:SetText(str or "")
    fit()
  end

  btn:SetScript("OnEnter", function(self)
    if not self._enabled then
      return
    end
    self._hovered = true
    refreshVisual()
  end)
  btn:SetScript("OnLeave", function(self)
    self._hovered = false
    refreshVisual()
  end)
  btn:SetScript("OnHide", function(self)
    self._hovered = false
    refreshVisual()
  end)
  btn:SetScript("OnShow", fit)
  fits[btn] = fit
  if type(opts.onClick) == "function" then
    btn:SetScript("OnClick", function(self, button)
      if not self._enabled then
        return
      end
      opts.onClick(self, button)
    end)
  end

  if opts.tooltip or opts.tooltipTitle then
    Widgets.AttachTooltip(btn, opts.tooltipTitle, opts.tooltip, opts.tooltipAnchor)
  end

  btn:SetEnabledState(btn._enabled)
  return btn
end

-- ---- 2. RF.WindowShell -----------------------------------------------------

local windowCounter = 0

function Widgets.CreateWindowShell(opts)
  opts = opts or {}
  windowCounter = windowCounter + 1
  local frameName = opts.name or ("RoomFortyWindowShell" .. tostring(windowCounter))
  local width = opts.width or 720
  local height = opts.height or 500
  local headerH = opts.headerHeight or 44

  local f = CreateFrame("Frame", frameName, opts.parent or UIParent, "BackdropTemplate")
  f:SetSize(width, height)
  f:SetPoint(opts.point or "CENTER", opts.relTo or UIParent, opts.relPoint or opts.point or "CENTER", opts.x or 0, opts.y or 0)
  f:SetFrameStrata(opts.strata or "DIALOG")
  if opts.frameLevel then
    f:SetFrameLevel(opts.frameLevel)
  end
  -- Free to go off the screen, out of the way of what is behind: opening it again
  -- brings it home. One that remembers its place (`clamped`) must stay in reach.
  if type(f.SetClampedToScreen) == "function" then
    f:SetClampedToScreen(opts.clamped == true)
  end
  local moved = false
  function f:GoHome()
    local was = moved
    moved = false
    self:ClearAllPoints()
    self:SetPoint(opts.point or "CENTER", opts.relTo or UIParent, opts.relPoint or opts.point or "CENTER", opts.x or 0, opts.y or 0)
    return was
  end
  function f:Drag()
    moved = true
    self:StartMoving()
  end
  function f:Drop()
    self:StopMovingOrSizing()
    if type(self.SetUserPlaced) == "function" then
      self:SetUserPlaced(false) -- or the game puts it back there after a /reload
    end
  end
  f:EnableMouse(true)
  RF.Theme.ApplyGlassFrame(f, "bgShell", { specular = true })

  if opts.movable ~= false then
    f:SetMovable(true)
    f:RegisterForDrag("LeftButton")
    f:SetScript("OnDragStart", function(self)
      if type(InCombatLockdown) == "function" and InCombatLockdown() and opts.lockInCombat then
        return
      end
      self:Drag()
    end)
    f:SetScript("OnDragStop", function(self)
      self:Drop()
    end)
  end

  -- Gradient header bar
  local header = CreateFrame("Frame", nil, f)
  header:SetHeight(headerH)
  header:SetPoint("TOPLEFT", f, "TOPLEFT", 2, -2)
  header:SetPoint("TOPRIGHT", f, "TOPRIGHT", -2, -2)
  local hBg = header:CreateTexture(nil, "BACKGROUND")
  hBg:SetAllPoints(header)
  RF.Theme.ApplyHeaderGradient(hBg, "bgHeaderTop", "bgHeaderBot")
  header.bg = hBg

  local hDiv = header:CreateTexture(nil, "BORDER")
  hDiv:SetHeight(RF.Theme.Pixel(header))
  hDiv:SetPoint("BOTTOMLEFT", header, "BOTTOMLEFT", 0, 0)
  hDiv:SetPoint("BOTTOMRIGHT", header, "BOTTOMRIGHT", 0, 0)
  local divCol = RF.Theme.GetColor("borderHairline")
  hDiv:SetColorTexture(divCol[1], divCol[2], divCol[3], divCol[4])
  header.divider = hDiv
  f.header = header

  -- Our mark, the title, and what it is about
  local logo = header:CreateTexture(nil, "OVERLAY")
  logo:SetSize(opts.logoSize or 24, opts.logoSize or 24)
  logo:SetPoint("LEFT", header, "LEFT", 12, 0)
  RF.Theme.SetIcon(logo, "logo")
  local grey = RF.Theme.GetColor("textSecondary") -- as the subtitle
  logo:SetVertexColor(grey[1], grey[2], grey[3], 1)
  f.logo = logo

  local titleText = header:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  titleText:SetPoint("LEFT", logo, "RIGHT", 9, 0)
  RF.Theme.StyleFontString(titleText, opts.titleSize or 16, "textPrimary", "window")
  titleText:SetText(opts.title or "Toolkit")
  f.titleText = titleText

  local subtitleText = header:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  subtitleText:SetPoint("LEFT", titleText, "RIGHT", 8, -1)
  RF.Theme.StyleFontString(subtitleText, opts.subtitleSize or 12, "textSecondary", "window")
  subtitleText:SetText(opts.subtitle or "")
  f.subtitleText = subtitleText

  if opts.showClose ~= false then
    local closeBtn = Widgets.CreateButton(header, {
      glyph = "close",
      width = 26,
      height = 26,
      variant = "secondary",
      tooltipTitle = "Close",
      tooltip = "Press Esc to close",
      onClick = function()
        f:Hide()
      end,
    })
    closeBtn:SetPoint("RIGHT", header, "RIGHT", -10, 0)
    f.closeBtn = closeBtn
  end

  local body = CreateFrame("Frame", nil, f)
  body:SetPoint("TOPLEFT", f, "TOPLEFT", 2, -(headerH + 2))
  body:SetPoint("BOTTOMRIGHT", f, "BOTTOMRIGHT", -2, 2)
  f.body = body

  -- C13: Hide before hooking OnHide so initial construction never triggers PopDialog/onClose.
  f:Hide()

  if opts.escapeClose ~= false then
    stackWhileOpen(f, frameName)
    f:HookScript("OnHide", function(self)
      -- Still "shown" means the whole UI was hidden: it keeps its place on Escape.
      if not self:IsShown() then Widgets.PopDialog(self, true) end
      if type(opts.onClose) == "function" then
        opts.onClose(self)
      end
    end)
  elseif type(opts.onClose) == "function" then
    f:HookScript("OnHide", function(self)
      opts.onClose(self)
    end)
  end

  return f
end

-- ---- 3. RF.ToggleSwitch ----------------------------------------------------

-- A pill: two round ends and what is between them. `Paint(color, alpha)` tints all of it.
local function createPill(parent, width, height)
  local pill = CreateFrame("Frame", nil, parent)
  pill:SetSize(width, height)
  local first = pill:CreateTexture(nil, "ARTWORK")
  first:SetSize(height / 2, height)
  first:SetPoint("LEFT", pill, "LEFT", 0, 0)
  RF.Theme.SetDisc(first, "left")
  local last = pill:CreateTexture(nil, "ARTWORK")
  last:SetSize(height / 2, height)
  last:SetPoint("RIGHT", pill, "RIGHT", 0, 0)
  RF.Theme.SetDisc(last, "right")
  local middle = pill:CreateTexture(nil, "ARTWORK")
  middle:SetPoint("TOPLEFT", first, "TOPRIGHT", 0, 0)
  middle:SetPoint("BOTTOMRIGHT", last, "BOTTOMLEFT", 0, 0)
  middle:SetTexture(RF.Theme.WHITE_TEX)
  function pill:Paint(color, alpha)
    for _, part in ipairs({ first, middle, last }) do
      part:SetVertexColor(color[1], color[2], color[3], alpha or 1)
    end
  end
  return pill
end

function Widgets.CreateToggleSwitch(parent, opts)
  opts = opts or {}
  local compact = opts.compact == true
  local trackW = opts.width or (compact and 32 or 38)
  local trackH = opts.height or (compact and 16 or 20)
  local gap = 3 -- around the knob, the same on every side
  local knobSz = trackH - 2 * gap
  local showText = opts.showLabel ~= false
  local fontSize = opts.fontSize or 12.5
  local totalW = showText and (trackW + 34) or trackW

  local holder = CreateFrame("Button", nil, parent)
  holder:SetSize(totalW, trackH + 4)
  holder._value = opts.value == true
  holder._enabled = opts.disabled ~= true
  holder._onChange = opts.onChange

  local track = createPill(holder, trackW, trackH)
  track:SetPoint("LEFT", holder, "LEFT", 0, 0)
  holder.track = track

  local knob = track:CreateTexture(nil, "OVERLAY")
  knob:SetSize(knobSz, knobSz)
  RF.Theme.SetDisc(knob)
  holder.knob = knob

  if showText then
    local st = holder:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
    st:SetPoint("LEFT", track, "RIGHT", 8, 0)
    RF.Theme.StyleFontString(st, fontSize, "textSecondary", "window")
    holder.stateLabel = st
  end

  local function refresh()
    local pal = RF.Theme.GetPalette()
    local on, en, hovered = holder._value == true, holder._enabled == true, holder._hovered == true
    knob:ClearAllPoints()
    knob:SetPoint("LEFT", track, "LEFT", on and (trackW - knobSz - gap) or gap, 0)
    local knobCol = en and pal.textPrimary or pal.textMuted
    knob:SetVertexColor(knobCol[1], knobCol[2], knobCol[3], en and (on and 1 or 0.9) or 0.55)
    if not en then
      track:Paint(pal.bgToggleOff, 0.5)
    elseif on then
      track:Paint(hovered and pal.bgToggleOnHover or pal.bgToggleOn)
    else
      track:Paint(hovered and pal.bgToggleOffHover or pal.bgToggleOff)
    end
    if holder.stateLabel then
      RF.Theme.StyleFontString(holder.stateLabel, fontSize, en and on and "textPrimary" or "textMuted", "window")
      holder.stateLabel:SetText(on and "On" or "Off")
    end
  end

  function holder:SetValue(v, silent)
    self._value = (v == true)
    refresh()
    if not silent and type(self._onChange) == "function" then
      self._onChange(self._value)
    end
  end

  function holder:GetValue()
    return self._value
  end

  function holder:SetEnabledState(en)
    self._enabled = (en == true)
    refresh()
  end

  function holder:SetOnChange(fn)
    self._onChange = fn
  end

  holder:SetScript("OnClick", function(self)
    if not self._enabled then
      return
    end
    self:SetValue(not self._value, false)
  end)
  local function hover(on)
    return function(self)
      self._hovered = on
      refresh()
    end
  end
  holder:SetScript("OnEnter", hover(true))
  holder:SetScript("OnLeave", hover(false))
  holder:SetScript("OnHide", hover(false))

  if opts.tooltip or opts.tooltipTitle then
    Widgets.AttachTooltip(holder, opts.tooltipTitle, opts.tooltip)
  end

  refresh()
  return holder
end

-- ---- 4. RF.SliderWithInput (Q5 + GQ-11 gear panels + TR scroll-wheel) ------

local HANDLE = 14 -- the slider's round handle

function Widgets.CreateSliderWithInput(parent, opts)
  opts = opts or {}
  local width = opts.width or 224
  local fontSize = opts.fontSize or 12.5
  local boxW = opts.boxWidth or (opts.compact and 52 or 62)
  local boxH = opts.compact and 22 or 24
  local height = opts.showMinMax and 34 or (boxH + 4)

  local container = CreateFrame("Frame", nil, parent)
  container:SetSize(width, height)
  container:EnableMouseWheel(true)

  local state = {
    min = tonumber(opts.min) or 0,
    max = tonumber(opts.max) or 100,
    step = tonumber(opts.step) or 1,
    value = Widgets.ClampStep(opts.value or opts.min or 0, opts.min or 0, opts.max or 100, opts.step or 1),
    enabled = opts.disabled ~= true,
    onChange = opts.onChange,
    updating = false,
  }
  container._state = state

  -- Clamped numeric EditBox on the right
  local edit = CreateFrame("EditBox", nil, container, "BackdropTemplate")
  edit:SetSize(boxW, boxH)
  edit:SetPoint("RIGHT", container, "RIGHT", 0, opts.showMinMax and 4 or 0)
  edit:SetAutoFocus(false)
  edit:SetJustifyH("CENTER")
  edit:SetTextInsets(4, 4, 0, 0)
  RF.Theme.ApplyBackdrop(edit, "bgControl", "borderHairline")
  RF.Theme.StyleFontString(edit, fontSize, "textPrimary", "window")
  container.editBox = edit

  -- Custom Slider on the left
  local slider = CreateFrame("Slider", nil, container)
  slider:SetOrientation("HORIZONTAL")
  slider:SetHeight(16)
  slider:SetPoint("LEFT", container, "LEFT", 2, opts.showMinMax and 4 or 0)
  slider:SetPoint("RIGHT", edit, "LEFT", -10, 0)
  slider:SetMinMaxValues(state.min, state.max)
  slider:SetValueStep(state.step)
  if type(slider.SetObeyStepOnDrag) == "function" then
    slider:SetObeyStepOnDrag(true)
  end
  slider:EnableMouseWheel(true)
  container.slider = slider

  -- Beside the slider, one level below: a frame on top would cover the handle.
  local trackBg = CreateFrame("Frame", nil, container, "BackdropTemplate")
  slider:SetFrameLevel((trackBg:GetFrameLevel() or 1) + 1)
  trackBg:SetHeight(6)
  trackBg:SetPoint("LEFT", slider, "LEFT", 0, 0)
  trackBg:SetPoint("RIGHT", slider, "RIGHT", 0, 0)
  RF.Theme.ApplyBackdrop(trackBg, "bgControl", "borderHairline")

  local fill = trackBg:CreateTexture(nil, "ARTWORK")
  fill:SetPoint("TOPLEFT", trackBg, "TOPLEFT", 1, -1)
  fill:SetPoint("BOTTOMLEFT", trackBg, "BOTTOMLEFT", 1, 1)
  fill:SetWidth(1)
  local cy = RF.Theme.GetColor("accentCyan")
  fill:SetColorTexture(cy[1], cy[2], cy[3], 0.72)
  container.fill = fill

  local thumb = slider:CreateTexture(nil, "OVERLAY")
  RF.Theme.SetDisc(thumb)
  slider:SetThumbTexture(thumb)
  thumb:SetSize(HANDLE, HANDLE)
  container.thumb = thumb

  if opts.showMinMax then
    local minFs = container:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
    minFs:SetPoint("TOPLEFT", trackBg, "BOTTOMLEFT", 0, -4)
    RF.Theme.StyleFontString(minFs, 9.5, "textMuted", "window")
    minFs:SetText(Widgets.FormatNumber(state.min, state.step))
    container.minLabel = minFs

    local maxFs = container:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
    maxFs:SetPoint("TOPRIGHT", trackBg, "BOTTOMRIGHT", 0, -4)
    RF.Theme.StyleFontString(maxFs, 9.5, "textMuted", "window")
    maxFs:SetText(Widgets.FormatNumber(state.max, state.step))
    container.maxLabel = maxFs
  end

  local function updateFill()
    local span = state.max - state.min
    local pct = (span > 0) and ((state.value - state.min) / span) or 0
    if pct < 0 then pct = 0 elseif pct > 1 then pct = 1 end
    -- To the middle of the handle, which never leaves the line.
    fill:SetWidth(HANDLE / 2 + math.max(0, (trackBg:GetWidth() or 120) - HANDLE) * pct)
  end

  local function applyValue(newVal, silent)
    local clamped = Widgets.ClampStep(newVal, state.min, state.max, state.step)
    local changed = (clamped ~= state.value)
    state.value = clamped
    state.updating = true
    slider:SetValue(clamped)
    edit:SetText(Widgets.FormatNumber(clamped, state.step))
    updateFill()
    state.updating = false
    if not silent and changed and type(state.onChange) == "function" then
      state.onChange(clamped)
    end
  end

  function container:Configure(cfg)
    state.min = tonumber(cfg.min) or 0
    state.max = tonumber(cfg.max) or 100
    state.step = tonumber(cfg.step) or 1
    state.onChange = cfg.onChange
    state.updating = true
    slider:SetMinMaxValues(state.min, state.max)
    slider:SetValueStep(state.step)
    if self.minLabel then
      self.minLabel:SetText(Widgets.FormatNumber(state.min, state.step))
    end
    if self.maxLabel then
      self.maxLabel:SetText(Widgets.FormatNumber(state.max, state.step))
    end
    state.updating = false
    applyValue(cfg.value ~= nil and cfg.value or state.min, true)
    self:SetEnabledState(cfg.disabled ~= true)
  end

  function container:SetValue(v, silent)
    applyValue(v, silent)
  end

  function container:GetValue()
    return state.value
  end

  function container:SetEnabledState(en)
    state.enabled = (en == true)
    if type(slider.SetEnabled) == "function" then
      slider:SetEnabled(state.enabled)
    end
    edit:EnableMouse(state.enabled)
    local pal = RF.Theme.GetPalette()
    if state.enabled then
      RF.Theme.ApplyBackdrop(edit, "bgControl", "borderHairline")
      RF.Theme.StyleFontString(edit, fontSize, "textPrimary", "window")
      thumb:SetVertexColor(pal.textPrimary[1], pal.textPrimary[2], pal.textPrimary[3], 1)
      fill:SetAlpha(1)
    else
      RF.Theme.ApplyBackdrop(edit, "bgDisabled", "borderHairline")
      RF.Theme.StyleFontString(edit, fontSize, "textMuted", "window")
      thumb:SetVertexColor(pal.textMuted[1], pal.textMuted[2], pal.textMuted[3], 1)
      fill:SetAlpha(0.4)
    end
  end

  slider:SetScript("OnValueChanged", function(_, val)
    if state.updating or not state.enabled then
      return
    end
    applyValue(val, false)
  end)

  local function handleWheel(_, delta)
    if not state.enabled then
      return
    end
    local mult = (type(_G.IsShiftKeyDown) == "function" and _G.IsShiftKeyDown()) and 10 or 1
    applyValue(state.value + (delta * state.step * mult), false)
  end
  container:SetScript("OnMouseWheel", handleWheel)
  slider:SetScript("OnMouseWheel", handleWheel)
  trackBg:SetScript("OnSizeChanged", updateFill)

  edit:SetScript("OnEditFocusGained", function(self)
    if not state.enabled then
      self:ClearFocus()
      return
    end
    local pal = RF.Theme.GetPalette()
    self:SetBackdropBorderColor(pal.accentCyan[1], pal.accentCyan[2], pal.accentCyan[3], 1.0)
    self:HighlightText()
  end)
  local function commitEditText(self)
    local parsed = tonumber(RF.Trim(self:GetText() or ""))
    if parsed == nil then
      self:SetText(Widgets.FormatNumber(state.value, state.step))
      return
    end
    applyValue(parsed, false)
  end

  edit:SetScript("OnEditFocusLost", function(self)
    local pal = RF.Theme.GetPalette()
    self:SetBackdropBorderColor(pal.borderHairline[1], pal.borderHairline[2], pal.borderHairline[3], pal.borderHairline[4])
    if state.enabled then
      commitEditText(self)
    end
  end)
  edit:SetScript("OnEnterPressed", function(self)
    if state.enabled then
      commitEditText(self)
    end
    self:ClearFocus()
  end)
  edit:SetScript("OnEscapePressed", function(self)
    self:SetText(Widgets.FormatNumber(state.value, state.step))
    self:ClearFocus()
  end)

  Widgets.AttachTooltip(slider, function()
    return opts.tooltipTitle or "Numeric Range"
  end, function()
    return string.format(
      "Range: %s to %s (step %s)\nScroll wheel adjusts · Shift+Scroll for 10x",
      Widgets.FormatNumber(state.min, state.step),
      Widgets.FormatNumber(state.max, state.step),
      Widgets.FormatNumber(state.step, state.step)
    )
  end, "ANCHOR_TOP")

  applyValue(state.value, true)
  container:SetEnabledState(state.enabled)
  return container
end

-- ---- 5. RF.Dropdown (custom taint-free menu, zero UIDropDownMenu) ----------

local activeDropdownMenu = nil
local activeDropdownCatcher = nil
local dropdownCounter = 0

function Widgets.CloseAllDropdowns()
  if activeDropdownMenu and activeDropdownMenu:IsShown() then
    activeDropdownMenu:Hide()
  end
  if activeDropdownCatcher and activeDropdownCatcher:IsShown() then
    activeDropdownCatcher:Hide()
  end
  activeDropdownMenu = nil
end

local function ensureDropdownCatcher()
  if activeDropdownCatcher or not RF.IsWoW then
    return activeDropdownCatcher
  end
  local c = CreateFrame("Button", "RoomFortyDropdownCatcher", UIParent)
  c:SetAllPoints(UIParent)
  c:SetFrameStrata("FULLSCREEN_DIALOG")
  c:SetFrameLevel(90)
  c:EnableMouse(true)
  c:SetScript("OnClick", function()
    Widgets.CloseAllDropdowns()
  end)
  c:Hide()
  activeDropdownCatcher = c
  return c
end

-- A list longer than this gets a search box on top.
local SEARCH_FROM = 12
local SEARCH_H = 28
-- Rows in view. A list has frames for these and one more, whatever its length: frames
-- are never freed, and the sound list has hundreds of names.
local MENU_ROWS, MENU_TICK_ROWS = 10, 14
local MENU_ROW_H = 24

--- Whether every word typed is somewhere in `label`, whatever the case. Color codes
--- in a SharedMedia name don't count.
function Widgets.MatchesSearch(label, typed)
  label = string.lower((string.gsub(string.gsub(label, "|[cC]%x%x%x%x%x%x%x%x", ""), "|[rR]", "")))
  for word in string.gmatch(string.lower(typed or ""), "%S+") do
    if not string.find(label, word, 1, true) then
      return false
    end
  end
  return true
end

function Widgets.CreateDropdown(parent, opts)
  opts = opts or {}
  dropdownCounter = dropdownCounter + 1
  local width = opts.width or 168
  local height = opts.height or 26
  local fontSize = opts.fontSize or 12.5
  local menuName = "RoomFortyDropdownMenu" .. tostring(dropdownCounter)

  local btn = CreateFrame("Button", nil, parent, "BackdropTemplate")
  btn:SetSize(width, height)
  btn._options = opts.options or {}
  btn._value = opts.value
  btn._enabled = opts.disabled ~= true
  btn._onChange = opts.onChange
  btn._placeholder = opts.placeholder or "Select..."

  local text = btn:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  text:SetPoint("LEFT", btn, "LEFT", 10, 0)
  text:SetPoint("RIGHT", btn, "RIGHT", -24, 0)
  text:SetJustifyH("LEFT")
  text:SetWordWrap(false)
  RF.Theme.StyleFontString(text, fontSize, "textPrimary", "window")
  btn.label = text

  local arrow = Widgets.CreateArrowTexture(btn, "down", 10)
  arrow:SetPoint("RIGHT", btn, "RIGHT", -8, 0)
  btn.arrow = arrow

  local menu = CreateFrame("Frame", menuName, UIParent, "BackdropTemplate")
  menu:SetFrameStrata("TOOLTIP")
  menu:SetFrameLevel(120)
  menu:EnableMouse(true)
  if type(menu.SetClampedToScreen) == "function" then
    menu:SetClampedToScreen(true)
  end
  RF.Theme.ApplyGlassFrame(menu, "bgShell", { hairlineKey = "accentCyan", specular = false })
  menu:Hide()
  menu._rows = {}
  menu._isMenu = true
  btn.menu = menu

  menu:HookScript("OnShow", function(self)
    Widgets.PushDialog(self, menuName)
  end)
  menu:HookScript("OnHide", function(self)
    if self.search then
      self.search:ClearFocus()
    end
    Widgets.PopDialog(self, true)
    if activeDropdownCatcher then
      activeDropdownCatcher:Hide()
    end
    if activeDropdownMenu == self then
      activeDropdownMenu = nil
    end
  end)

  local function findLabel(val)
    if btn._multi then
      return RF.Profile.ChoiceNames(val, btn._options) or btn._none
    end
    for i = 1, #btn._options do
      local opt = btn._options[i]
      local ov = type(opt) == "table" and opt[1] or opt
      local ol = type(opt) == "table" and (opt[2] or tostring(opt[1])) or tostring(opt)
      if ov == val then
        return ol
      end
    end
    return val ~= nil and tostring(val) or btn._placeholder
  end

  local function refreshBtn()
    local pal = RF.Theme.GetPalette()
    if btn._enabled then
      RF.Theme.ApplyBackdrop(btn, "bgControl", "borderHairline")
      RF.Theme.StyleFontString(btn.label, fontSize, "textPrimary", "window")
      btn.arrow:SetVertexColor(pal.textSecondary[1], pal.textSecondary[2], pal.textSecondary[3], 1)
    else
      RF.Theme.ApplyBackdrop(btn, "bgDisabled", "borderHairline")
      RF.Theme.StyleFontString(btn.label, fontSize, "textMuted", "window")
      btn.arrow:SetVertexColor(pal.textMuted[1], pal.textMuted[2], pal.textMuted[3], 0.5)
    end
    btn.label:SetText(findLabel(btn._value))
  end

  local populateMenu, paintRows

  -- With several choices a click ticks one, and the menu stays open.
  local function isChosen(value)
    if btn._multi then
      return RF.Profile.HasChoice(btn._value, value)
    end
    return value == btn._value
  end

  -- A list to tick shows all of its choices at once, if it can.
  local function visibleRows()
    return btn._multi and MENU_TICK_ROWS or MENU_ROWS
  end

  local function choose(value)
    if btn._multi then
      btn:SetValue(RF.Profile.ToggleChoice(btn._value, value, btn._options), false)
      return
    end
    btn:SetValue(value, false)
    Widgets.CloseAllDropdowns()
  end

  local function optionOf(opt)
    if type(opt) == "table" then
      return opt[1], opt[2] or tostring(opt[1]), opt[3]
    end
    return opt, tostring(opt)
  end

  -- Made for the first long list; a short one later hides it.
  local function searchBox()
    if not menu.search then
      menu.search = Widgets.CreateEditBox(menu, {
        height = 22, placeholder = "Search", showClear = true,
        onTextChanged = function()
          if menu:IsShown() then
            populateMenu()
          end
        end,
        onEnter = function()
          if menu._matches and menu._matches[1] ~= nil then
            choose(optionOf(menu._matches[1]))
          end
        end,
        onEscape = Widgets.CloseAllDropdowns,
      })
      menu.search:SetPoint("TOPLEFT", menu, "TOPLEFT", 5, -5)
      menu.search:SetPoint("TOPRIGHT", menu, "TOPRIGHT", -5, -5)
      menu.none = menu:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
      menu.none:SetPoint("TOPLEFT", menu, "TOPLEFT", 12, -(SEARCH_H + 10))
      RF.Theme.StyleFontString(menu.none, 12.5, "textMuted", "window")
      menu.none:SetText("Nothing found")
    end
    return menu.search
  end

  function populateMenu()
    for i = 1, #menu._rows do
      menu._rows[i]:Hide()
    end
    local options, searching = btn._options, not btn._multi and #btn._options > SEARCH_FROM
    if searching then
      local typed = searchBox():GetText() or ""
      if typed ~= "" then
        options = {}
        for i = 1, #btn._options do
          local _, name = optionOf(btn._options[i])
          if Widgets.MatchesSearch(name, typed) then
            options[#options + 1] = btn._options[i]
          end
        end
      end
    end
    if menu.search then
      menu.search[searching and "Show" or "Hide"](menu.search)
      menu.none[searching and #options == 0 and "Show" or "Hide"](menu.none)
    end
    menu._matches = options
    local count = #options
    local rowH = MENU_ROW_H
    local above = searching and SEARCH_H or 0
    local maxVisible = math.min(count, visibleRows())
    local menuW = math.max(btn:GetWidth() or width, btn._menuWidth or opts.menuWidth or width)
    menu:SetSize(menuW, above + math.max(rowH + 8, maxVisible * rowH + 8))

    if not menu.scrollWrap then
      menu.scrollWrap = Widgets.CreateScrollContainer(menu, {
        top = 4, bottom = 4, left = 4, right = 4, onScroll = function() paintRows() end,
      })
    end
    menu.scrollWrap.container:SetPoint("TOPLEFT", menu, "TOPLEFT", 4, -(above + 4))
    local child = menu.scrollWrap.child
    child:SetWidth(menuW - 14)
    child:SetHeight(math.max(rowH, count * rowH))
    menu.scrollWrap.UpdateScrollRange()
    menu.scrollWrap.ScrollToTop()
    paintRows()
  end

  -- A list opens where the chosen one is, with two above it.
  local function showChosen()
    for i, opt in ipairs(btn._multi and {} or menu._matches or {}) do
      if isChosen((optionOf(opt))) then
        menu.scrollWrap.ScrollTo((i - 3) * MENU_ROW_H)
        return
      end
    end
  end

  -- Put the options now in view on the rows.
  function paintRows()
    local options, child, rowH = menu._matches or {}, menu.scrollWrap.child, MENU_ROW_H
    local first = math.floor((menu.scrollWrap.scroll:GetVerticalScroll() or 0) / rowH)
    local pal = RF.Theme.GetPalette()
    local inView = visibleRows() + 1
    for i = 1, math.max(#menu._rows, math.min(#options, inView)) do
      local at = first + i
      if i > inView or options[at] == nil then -- a list with ticks is longer, and shares its rows
        if menu._rows[i] then
          menu._rows[i]:Hide()
        end
      else
        local ov, ol, font = optionOf(options[at])
        local row = menu._rows[i]
        if not row then
          row = CreateFrame("Button", nil, child)
          row:SetHeight(rowH)
          local bg = row:CreateTexture(nil, "BACKGROUND")
          bg:SetAllPoints(row)
          row.bg = bg
          local stripe = row:CreateTexture(nil, "OVERLAY")
          stripe:SetWidth(2)
          stripe:SetPoint("TOPLEFT", row, "TOPLEFT", 0, -2)
          stripe:SetPoint("BOTTOMLEFT", row, "BOTTOMLEFT", 0, 2)
          stripe:SetColorTexture(pal.accentCyan[1], pal.accentCyan[2], pal.accentCyan[3], 1)
          row.stripe = stripe
          local fs = row:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
          fs:SetPoint("RIGHT", row, "RIGHT", -6, 0)
          fs:SetJustifyH("LEFT")
          fs:SetWordWrap(false)
          row.text = fs
          local box = row:CreateTexture(nil, "ARTWORK")
          box:SetSize(12, 12)
          box:SetPoint("LEFT", row, "LEFT", 8, 0)
          box:SetColorTexture(pal.borderHairline[1], pal.borderHairline[2], pal.borderHairline[3], 1)
          row.box = box
          local tick = row:CreateTexture(nil, "OVERLAY")
          tick:SetSize(8, 8)
          tick:SetPoint("CENTER", box, "CENTER", 0, 0)
          tick:SetColorTexture(pal.accentCyan[1], pal.accentCyan[2], pal.accentCyan[3], 1)
          row.tick = tick
          menu._rows[i] = row
        end
        row.text:SetPoint("LEFT", row, "LEFT", btn._multi and 28 or 8, 0)
        row.box[btn._multi and "Show" or "Hide"](row.box)

        row:ClearAllPoints()
        row:SetPoint("TOPLEFT", child, "TOPLEFT", 0, -((at - 1) * rowH))
        row:SetPoint("TOPRIGHT", child, "TOPRIGHT", 0, -((at - 1) * rowH))

        local function style(colorKey)
          RF.Theme.StyleFontString(row.text, 12.5, colorKey, "window")
          if font then
            row.text:SetFont(font, 13, "")
          end
        end
        local function atRest()
          local chosen = isChosen(ov)
          style(chosen and "textPrimary" or "textSecondary")
          if chosen and not btn._multi then
            row.bg:SetColorTexture(pal.bgAccentBtn[1], pal.bgAccentBtn[2], pal.bgAccentBtn[3], 0.65)
            row.stripe:Show()
          else
            row.bg:SetColorTexture(0, 0, 0, 0)
            row.stripe:Hide()
          end
          row.tick[chosen and btn._multi and "Show" or "Hide"](row.tick)
        end
        row.text:SetText(ol)
        atRest()

        row:SetScript("OnEnter", function(self)
          self.bg:SetColorTexture(pal.bgCardHover[1], pal.bgCardHover[2], pal.bgCardHover[3], 0.95)
          style("textPrimary")
        end)
        row:SetScript("OnLeave", atRest)
        row:SetScript("OnClick", function()
          choose(ov)
          if btn._multi then
            row.tick[isChosen(ov) and "Show" or "Hide"](row.tick)
          end
        end)
        row:Show()
      end
    end
  end

  function btn:SetOptions(options)
    self._options = options or {}
    refreshBtn()
  end

  --- The least width of the menu, or nil for the usual one.
  function btn:SetMenuWidth(least)
    self._menuWidth = least
  end

  --- Several choices, as Profile.ToggleChoice saves them; `none` shows for no choice.
  function btn:SetMulti(multi, none)
    self._multi, self._none = multi == true, none or "None"
  end

  function btn:SetValue(val, silent)
    self._value = val
    refreshBtn()
    if not silent and type(self._onChange) == "function" then
      self._onChange(val)
    end
  end

  function btn:GetValue()
    return self._value
  end

  function btn:SetOnChange(fn)
    self._onChange = fn
  end

  function btn:SetEnabledState(en)
    self._enabled = (en == true)
    refreshBtn()
  end

  function btn:CloseMenu()
    if menu:IsShown() then
      menu:Hide()
    end
  end

  btn:SetScript("OnClick", function(self)
    if not self._enabled then
      return
    end
    if menu:IsShown() then
      Widgets.CloseAllDropdowns()
      return
    end
    Widgets.CloseAllDropdowns()
    if menu.search then
      menu.search:SetText("")
    end
    populateMenu()
    menu:ClearAllPoints()
    menu:SetPoint("TOPLEFT", self, "BOTTOMLEFT", 0, -1)
    local catcher = ensureDropdownCatcher()
    if catcher then
      catcher:Show()
    end
    activeDropdownMenu = menu
    menu:Show()
    showChosen()
    -- Type at once. Not in combat: the box would take the movement keys.
    if menu.search and menu.search:IsShown() and not (type(InCombatLockdown) == "function" and InCombatLockdown()) then
      menu.search:SetFocus()
    end
  end)

  btn:SetScript("OnEnter", function(self)
    if not self._enabled then return end
    local pal = RF.Theme.GetPalette()
    self:SetBackdropBorderColor(pal.accentCyan[1], pal.accentCyan[2], pal.accentCyan[3], 0.9)
    self.arrow:SetVertexColor(pal.accentCyan[1], pal.accentCyan[2], pal.accentCyan[3], 1)
  end)
  btn:SetScript("OnLeave", function()
    refreshBtn()
  end)
  btn:SetScript("OnHide", function()
    if menu:IsShown() then
      menu:Hide()
    end
  end)

  refreshBtn()
  return btn
end

-- ---- 6. RF.ScrollContainer (slim 6px custom scrollbar, no parchment) -------

function Widgets.CreateScrollContainer(parent, opts)
  opts = opts or {}
  local padL = opts.left or 0
  local padR = opts.right or 0
  local padT = opts.top or 0
  local padB = opts.bottom or 0
  local wheelStep = opts.wheelStep or 38

  local container = CreateFrame("Frame", nil, parent)
  container:SetPoint("TOPLEFT", parent, "TOPLEFT", padL, -padT)
  container:SetPoint("BOTTOMRIGHT", parent, "BOTTOMRIGHT", -padR, padB)

  local scroll = CreateFrame("ScrollFrame", nil, container)
  scroll:SetPoint("TOPLEFT", container, "TOPLEFT", 0, 0)
  scroll:SetPoint("BOTTOMRIGHT", container, "BOTTOMRIGHT", -10, 0)
  scroll:EnableMouseWheel(true)

  local child = CreateFrame("Frame", nil, scroll)
  child:SetWidth(opts.childWidth or 400)
  child:SetHeight(100)
  scroll:SetScrollChild(child)

  local pal = RF.Theme.GetPalette()
  local track = CreateFrame("Frame", nil, container)
  track:SetWidth(6)
  track:SetPoint("TOPRIGHT", container, "TOPRIGHT", -2, -2)
  track:SetPoint("BOTTOMRIGHT", container, "BOTTOMRIGHT", -2, 2)
  local trackTex = track:CreateTexture(nil, "BACKGROUND")
  trackTex:SetAllPoints(track)
  trackTex:SetColorTexture(pal.scrollTrack[1], pal.scrollTrack[2], pal.scrollTrack[3], pal.scrollTrack[4])

  local bar = CreateFrame("Slider", nil, track)
  bar:SetAllPoints(track)
  bar:SetOrientation("VERTICAL")
  bar:SetMinMaxValues(0, 0)
  bar:SetValue(0)
  local thumb = bar:CreateTexture(nil, "OVERLAY")
  thumb:SetSize(6, 36)
  thumb:SetColorTexture(pal.scrollThumb[1], pal.scrollThumb[2], pal.scrollThumb[3], pal.scrollThumb[4])
  bar:SetThumbTexture(thumb)

  local function updateScrollRange()
    local viewH = scroll:GetHeight() or 0
    local contentH = child:GetHeight() or 0
    local maxScroll = math.max(0, contentH - viewH)
    bar:SetMinMaxValues(0, maxScroll)
    local cur = math.min(maxScroll, math.max(0, scroll:GetVerticalScroll() or 0))
    scroll:SetVerticalScroll(cur)
    bar:SetValue(cur)
    if maxScroll <= 1 then
      track:Hide()
      scroll:SetPoint("BOTTOMRIGHT", container, "BOTTOMRIGHT", 0, 0)
    else
      track:Show()
      scroll:SetPoint("BOTTOMRIGHT", container, "BOTTOMRIGHT", -10, 0)
      local thumbH = math.max(28, math.floor((viewH / math.max(1, contentH)) * math.max(40, viewH)))
      thumb:SetHeight(math.min(math.max(28, viewH - 8), thumbH))
    end
    local viewW = scroll:GetWidth()
    if viewW and viewW > 20 and not opts.fixedChildWidth then
      child:SetWidth(viewW)
    end
  end

  bar:SetScript("OnValueChanged", function(_, value)
    scroll:SetVerticalScroll(value)
    if opts.onScroll then
      opts.onScroll()
    end
  end)
  bar:SetScript("OnEnter", function()
    thumb:SetColorTexture(pal.accentCyan[1], pal.accentCyan[2], pal.accentCyan[3], 0.9)
  end)
  bar:SetScript("OnLeave", function()
    thumb:SetColorTexture(pal.scrollThumb[1], pal.scrollThumb[2], pal.scrollThumb[3], pal.scrollThumb[4])
  end)
  scroll:SetScript("OnMouseWheel", function(_, delta)
    local _, maxScroll = bar:GetMinMaxValues()
    if (maxScroll or 0) <= 0 then
      return
    end
    local cur = scroll:GetVerticalScroll() or 0
    local nextVal = math.max(0, math.min(maxScroll, cur - (delta * wheelStep)))
    bar:SetValue(nextVal)
  end)
  scroll:SetScript("OnSizeChanged", updateScrollRange)

  return {
    container = container,
    scroll = scroll,
    child = child,
    scrollbar = bar,
    track = track,
    UpdateScrollRange = updateScrollRange,
    ScrollToTop = function()
      bar:SetValue(0)
      scroll:SetVerticalScroll(0)
    end,
    ScrollTo = function(y)
      updateScrollRange()
      local _, most = bar:GetMinMaxValues()
      bar:SetValue(math.max(0, math.min(most or 0, y)))
    end,
  }
end

-- ---- 7. RF.EditBox (search & single-line text inputs) ----------------------

function Widgets.CreateEditBox(parent, opts)
  opts = opts or {}
  local width = opts.width or 185
  local height = opts.height or 26

  local box = CreateFrame("EditBox", opts.name, parent, "BackdropTemplate")
  box:SetSize(width, height)
  box:SetAutoFocus(false)
  local leftInset = opts.leftInset or 8
  local rightInset = opts.showClear and 24 or 8
  box:SetTextInsets(leftInset, rightInset, 0, 0)
  RF.Theme.ApplyBackdrop(box, "bgControl", "borderHairline")
  RF.Theme.StyleFontString(box, opts.fontSize or 12.5, "textPrimary", "window")

  local placeholder = box:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  placeholder:SetPoint("LEFT", box, "LEFT", leftInset + 3, 0) -- beside the cursor, not under it
  placeholder:SetPoint("RIGHT", box, "RIGHT", -rightInset, 0)
  placeholder:SetJustifyH("LEFT")
  RF.Theme.StyleFontString(placeholder, opts.fontSize or 12.5, "textMuted", "window")
  placeholder:SetText(opts.placeholder or "")
  box.placeholder = placeholder

  local clearBtn = nil
  if opts.showClear then
    clearBtn = CreateFrame("Button", nil, box)
    clearBtn:SetSize(18, 18)
    clearBtn:SetPoint("RIGHT", box, "RIGHT", -4, 0)
    local cross = clearBtn:CreateTexture(nil, "OVERLAY")
    cross:SetSize(10, 10)
    cross:SetPoint("CENTER", 0, 0)
    RF.Theme.SetIcon(cross, "close")
    local function tint(colorKey)
      local c = RF.Theme.GetColor(colorKey)
      cross:SetVertexColor(c[1], c[2], c[3], 1)
    end
    tint("textSecondary")
    clearBtn:SetScript("OnEnter", function() tint("textPrimary") end)
    clearBtn:SetScript("OnLeave", function() tint("textSecondary") end)
    clearBtn:SetScript("OnClick", function()
      box:SetText("")
      box:ClearFocus()
    end)
    clearBtn:Hide()
    box.clearBtn = clearBtn
  end

  local function updateDecor()
    local txt = box:GetText() or ""
    if txt == "" then
      placeholder:Show()
      if clearBtn then clearBtn:Hide() end
    else
      placeholder:Hide()
      if clearBtn then clearBtn:Show() end
    end
  end

  box:SetScript("OnTextChanged", function(self, userInput)
    updateDecor()
    if type(opts.onTextChanged) == "function" then
      opts.onTextChanged(self:GetText() or "", userInput)
    end
  end)
  box:SetScript("OnEditFocusGained", function(self)
    local pal = RF.Theme.GetPalette()
    self:SetBackdropBorderColor(pal.accentCyan[1], pal.accentCyan[2], pal.accentCyan[3], 1.0)
  end)
  box:SetScript("OnEditFocusLost", function(self)
    local pal = RF.Theme.GetPalette()
    self:SetBackdropBorderColor(pal.borderHairline[1], pal.borderHairline[2], pal.borderHairline[3], pal.borderHairline[4])
  end)
  box:SetScript("OnEscapePressed", function(self)
    if type(opts.onEscape) == "function" then
      opts.onEscape(self)
    end
    self:ClearFocus()
  end)
  box:SetScript("OnEnterPressed", function(self)
    if type(opts.onEnter) == "function" then
      opts.onEnter(self:GetText() or "", self)
    else
      self:ClearFocus()
    end
  end)

  -- A window that stays open in combat must not keep the movement keys.
  box:RegisterEvent("PLAYER_REGEN_DISABLED")
  box:SetScript("OnEvent", function(self)
    self:ClearFocus()
  end)

  updateDecor()
  return box
end

-- ---- 8. RF.CollapsibleEditorSection (GQ-12 PR 4 & future module pages) -----

function Widgets.CreateCollapsibleEditorSection(parent, opts)
  opts = opts or {}
  local width = opts.width or 418
  local headerH = 26
  local contentH = opts.contentHeight or 84

  local sec = CreateFrame("Frame", nil, parent, "BackdropTemplate")
  sec:SetWidth(width)
  RF.Theme.ApplyBackdrop(sec, "bgCard", "borderHairline")
  sec._expanded = opts.expanded == true
  sec._onToggle = opts.onToggle

  local hdr = CreateFrame("Button", nil, sec)
  hdr:SetHeight(headerH)
  hdr:SetPoint("TOPLEFT", sec, "TOPLEFT", 0, 0)
  hdr:SetPoint("TOPRIGHT", sec, "TOPRIGHT", 0, 0)
  sec.header = hdr

  local check = CreateFrame("Frame", nil, hdr, "BackdropTemplate")
  check:SetSize(14, 14)
  check:SetPoint("LEFT", hdr, "LEFT", 8, 0)
  local checkFill = check:CreateTexture(nil, "OVERLAY")
  checkFill:SetPoint("TOPLEFT", 3, -3)
  checkFill:SetPoint("BOTTOMRIGHT", -3, 3)
  local cy = RF.Theme.GetColor("accentCyan")
  checkFill:SetColorTexture(cy[1], cy[2], cy[3], 1)

  local title = hdr:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  title:SetPoint("LEFT", check, "RIGHT", 8, 0)
  RF.Theme.StyleFontString(title, 13, "textPrimary", "window")
  title:SetText(opts.title or "Section")
  sec.title = title

  local chev = Widgets.CreateArrowTexture(hdr, "right", 10)
  chev:SetPoint("RIGHT", hdr, "RIGHT", -10, 0)
  sec.chevron = chev

  local content = CreateFrame("Frame", nil, sec)
  content:SetPoint("TOPLEFT", hdr, "BOTTOMLEFT", 8, -4)
  content:SetPoint("TOPRIGHT", hdr, "BOTTOMRIGHT", -8, -4)
  content:SetHeight(contentH)
  sec.content = content

  local function refresh()
    local pal = RF.Theme.GetPalette()
    if sec._expanded then
      RF.Theme.ApplyBackdrop(check, "bgAccentBtn", "accentCyan")
      checkFill:Show()
      RF.Theme.StyleFontString(title, 13, "textPrimary", "window")
      RF.Theme.SetIcon(chev, "down")
      chev:SetVertexColor(pal.accentCyan[1], pal.accentCyan[2], pal.accentCyan[3], 1)
      content:Show()
      sec:SetHeight(headerH + content:GetHeight() + 10)
    else
      RF.Theme.ApplyBackdrop(check, "bgControl", "borderHairline")
      checkFill:Hide()
      RF.Theme.StyleFontString(title, 13, "textSecondary", "window")
      RF.Theme.SetIcon(chev, "right")
      chev:SetVertexColor(pal.textMuted[1], pal.textMuted[2], pal.textMuted[3], 1)
      content:Hide()
      sec:SetHeight(headerH)
    end
  end

  function sec:SetExpanded(exp, silent)
    self._expanded = (exp == true)
    refresh()
    if not silent and type(self._onToggle) == "function" then
      self._onToggle(self._expanded)
    end
  end

  function sec:IsExpanded()
    return self._expanded
  end

  function sec:SetContentHeight(h)
    content:SetHeight(h or contentH)
    refresh()
  end

  hdr:SetScript("OnClick", function()
    sec:SetExpanded(not sec._expanded, false)
  end)

  refresh()
  return sec
end

-- ---- 9. RF.SyncStatusPill (GQ-10 / GQ-11 status pill) ----------------------

local PILL_TONES = {
  green = { dot = "statusGreen", border = "statusGreen", text = "statusGreen" },
  cyan = { dot = "accentCyan", border = "accentCyan", text = "accentText" },
  amber = { dot = "statusAmber", border = "statusAmber", text = "statusAmber" },
  red = { dot = "statusRed", border = "statusRed", text = "statusRed" },
  muted = { dot = "textMuted", border = "borderHairline", text = "textSecondary" },
}

function Widgets.CreateSyncStatusPill(parent, opts)
  opts = opts or {}
  local pill = CreateFrame("Button", nil, parent, "BackdropTemplate")
  pill:SetHeight(opts.height or 24)
  pill:SetWidth(opts.width or 136)
  RF.Theme.ApplyBackdrop(pill, "bgControl", "borderHairline")

  local dot = pill:CreateTexture(nil, "OVERLAY")
  dot:SetSize(7, 7)
  dot:SetPoint("LEFT", pill, "LEFT", 9, 0)
  dot:SetTexture(RF.Theme.WHITE_TEX)
  pill.dot = dot

  local label = pill:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  label:SetPoint("LEFT", dot, "RIGHT", 6, 0)
  label:SetPoint("RIGHT", pill, "RIGHT", -8, 0)
  label:SetJustifyH("LEFT")
  label:SetWordWrap(false)
  local fontSize = opts.fontSize or 11
  RF.Theme.StyleFontString(label, fontSize, "textSecondary", "window")
  pill.label = label

  function pill:SetStatus(text, tone, autoResize)
    local t = PILL_TONES[tone or "muted"] or PILL_TONES.muted
    local pal = RF.Theme.GetPalette()
    local dCol = pal[t.dot] or pal.textMuted
    local bCol = pal[t.border] or pal.borderHairline
    dot:SetVertexColor(dCol[1], dCol[2], dCol[3], 1.0)
    self:SetBackdropBorderColor(bCol[1], bCol[2], bCol[3], tone == "muted" and 0.55 or 0.72)
    RF.Theme.StyleFontString(label, fontSize, t.text, "window")
    label:SetText(text or "")
    if autoResize ~= false and type(label.GetStringWidth) == "function" then
      local w = math.max(opts.minWidth or 106, math.ceil((label:GetStringWidth() or 80) + 36))
      if opts.maxWidth then
        w = math.min(opts.maxWidth, w)
      end
      self:SetWidth(w)
    end
  end

  if type(opts.onClick) == "function" then
    pill:SetScript("OnClick", opts.onClick)
  end
  if opts.tooltip or opts.tooltipTitle then
    Widgets.AttachTooltip(pill, opts.tooltipTitle, opts.tooltip)
  end

  pill:SetStatus(opts.text or "Not synced", opts.tone or "muted", opts.autoResize)
  return pill
end

-- Top-level namespace aliases matching GQ-11 / GQ-12 contracts
RF.WindowShell = Widgets.CreateWindowShell
RF.Button = Widgets.CreateButton
RF.ToggleSwitch = Widgets.CreateToggleSwitch
RF.SliderWithInput = Widgets.CreateSliderWithInput
RF.Dropdown = Widgets.CreateDropdown
RF.ScrollContainer = Widgets.CreateScrollContainer
RF.CollapsibleEditorSection = Widgets.CreateCollapsibleEditorSection
RF.SyncStatusPill = Widgets.CreateSyncStatusPill

return Widgets
