-- [RoomForty] Visual theme engine: Atmospheric Glass + WoW-Native tokens
-- matching `decisions/assets/2026-12-13-wave6-addon-suite-mockup.html`, plus
-- optional LibSharedMedia-3.0 lookup with clean built-in fallbacks.

local RF = _G.RoomForty
local Theme = {}
RF.Theme = Theme

local WHITE_TEX = "Interface\\Buttons\\WHITE8x8"
local DEFAULT_FONT = "Fonts\\FRIZQT__.TTF"
local DEFAULT_BAR = "Interface\\TargetingFrame\\UI-StatusBar"

-- Exact RGBA palettes converted from the approved Wave 6 HTML mockup.
Theme.PALETTES = {
  glass = {
    name = "Atmospheric Glass",
    panelBg = { 11 / 255, 15 / 255, 25 / 255, 0.84 },
    panelSolid = { 14 / 255, 19 / 255, 32 / 255, 0.95 },
    panelElevated = { 22 / 255, 30 / 255, 48 / 255, 0.90 },
    border = { 148 / 255, 163 / 255, 184 / 255, 0.24 },
    borderStrong = { 56 / 255, 189 / 255, 248 / 255, 0.55 },
    accent = { 56 / 255, 189 / 255, 248 / 255, 1.0 },
    accentSoft = { 56 / 255, 189 / 255, 248 / 255, 0.18 },
    accentText = { 125 / 255, 211 / 255, 252 / 255, 1.0 },
    headerText = { 241 / 255, 245 / 255, 249 / 255, 1.0 },
    textPrimary = { 226 / 255, 232 / 255, 240 / 255, 1.0 },
    textMuted = { 148 / 255, 163 / 255, 184 / 255, 1.0 },
    barBg = { 15 / 255, 23 / 255, 42 / 255, 0.88 },
    divider = { 148 / 255, 163 / 255, 184 / 255, 0.16 },
    success = { 52 / 255, 211 / 255, 153 / 255, 1.0 },
    warning = { 245 / 255, 158 / 255, 11 / 255, 1.0 },
    danger = { 248 / 255, 113 / 255, 113 / 255, 1.0 },
  },
  native = {
    name = "WoW-Native",
    panelBg = { 22 / 255, 18 / 255, 14 / 255, 0.92 },
    panelSolid = { 26 / 255, 21 / 255, 16 / 255, 0.97 },
    panelElevated = { 38 / 255, 31 / 255, 23 / 255, 0.94 },
    border = { 196 / 255, 154 / 255, 78 / 255, 0.55 },
    borderStrong = { 245 / 255, 198 / 255, 92 / 255, 0.85 },
    accent = { 234 / 255, 179 / 255, 8 / 255, 1.0 },
    accentSoft = { 234 / 255, 179 / 255, 8 / 255, 0.20 },
    accentText = { 253 / 255, 224 / 255, 71 / 255, 1.0 },
    headerText = { 248 / 255, 223 / 255, 164 / 255, 1.0 },
    textPrimary = { 243 / 255, 234 / 255, 216 / 255, 1.0 },
    textMuted = { 181 / 255, 164 / 255, 137 / 255, 1.0 },
    barBg = { 15 / 255, 12 / 255, 9 / 255, 0.92 },
    divider = { 196 / 255, 154 / 255, 78 / 255, 0.26 },
    success = { 52 / 255, 211 / 255, 153 / 255, 1.0 },
    warning = { 245 / 255, 158 / 255, 11 / 255, 1.0 },
    danger = { 248 / 255, 113 / 255, 113 / 255, 1.0 },
  },
}

Theme.CLASS_COLORS = {
  WARRIOR = { 0.78, 0.61, 0.43 },
  PALADIN = { 0.96, 0.55, 0.73 },
  HUNTER = { 0.67, 0.83, 0.45 },
  ROGUE = { 1.00, 0.96, 0.41 },
  PRIEST = { 1.00, 1.00, 1.00 },
  DEATHKNIGHT = { 0.77, 0.12, 0.23 },
  SHAMAN = { 0.00, 0.44, 0.87 },
  MAGE = { 0.25, 0.78, 0.92 },
  WARLOCK = { 0.53, 0.53, 0.93 },
  MONK = { 0.00, 1.00, 0.59 },
  DRUID = { 1.00, 0.49, 0.04 },
  DEMONHUNTER = { 0.64, 0.19, 0.79 },
  EVOKER = { 0.20, 0.58, 0.50 },
}

local function getLSM()
  if type(_G.LibStub) == "table" or type(_G.LibStub) == "function" then
    local ok, lib = pcall(_G.LibStub, "LibSharedMedia-3.0", true)
    if ok and lib then
      return lib
    end
  end
  return nil
end

function Theme.GetPalette()
  local key = RF.Profile and RF.Profile.Get("core.theme") or "glass"
  return Theme.PALETTES[key] or Theme.PALETTES.glass
end

function Theme.GetFont(overrideName)
  local name = overrideName or (RF.Profile and RF.Profile.Get("core.font")) or "Friz Quadrata TT"
  local lsm = getLSM()
  if lsm and type(lsm.Fetch) == "function" then
    local path = lsm:Fetch("font", name, true)
    if path then
      return path
    end
  end
  if name == "Arial Narrow" then
    return "Fonts\\ARIALN.TTF"
  elseif name == "Skurri" then
    return "Fonts\\SKURRI.TTF"
  elseif name == "Morpheus" then
    return "Fonts\\MORPHEUS.TTF"
  end
  return DEFAULT_FONT
end

function Theme.GetFontFlags()
  local outline = RF.Profile and RF.Profile.Get("core.fontOutline") or "OUTLINE"
  if outline == "NONE" then
    return ""
  end
  return outline
end

function Theme.GetBarTexture(overrideName)
  local name = overrideName or (RF.Profile and RF.Profile.Get("core.barTexture")) or "Flat"
  local lsm = getLSM()
  if lsm and type(lsm.Fetch) == "function" then
    local path = lsm:Fetch("statusbar", name, true)
    if path then
      return path
    end
  end
  if name == "Flat" then
    return WHITE_TEX
  end
  return DEFAULT_BAR
end

function Theme.FetchSound(soundName)
  if type(soundName) ~= "string" or soundName == "" then
    return nil
  end
  local lsm = getLSM()
  if lsm and type(lsm.Fetch) == "function" then
    local path = lsm:Fetch("sound", soundName, true)
    if path then
      return path
    end
  end
  return nil
end

function Theme.ListMedia(mediaType)
  local lsm = getLSM()
  if lsm and type(lsm.List) == "function" then
    local list = lsm:List(mediaType)
    if type(list) == "table" and #list > 0 then
      return list
    end
  end
  if mediaType == "font" then
    return { "Friz Quadrata TT", "Arial Narrow", "Skurri", "Morpheus" }
  elseif mediaType == "statusbar" then
    return { "Flat", "Blizzard" }
  end
  return {}
end

function Theme.GetClassHex(classToken)
  local c = Theme.CLASS_COLORS[classToken]
  if not c then
    return "e2e8f0"
  end
  return string.format("%02x%02x%02x", math.floor(c[1] * 255), math.floor(c[2] * 255), math.floor(c[3] * 255))
end

-- ---- WoW Frame Styling Helpers (BackdropTemplate safe on 12.1.7) -----------

local FLAT_BACKDROP = {
  bgFile = WHITE_TEX,
  edgeFile = WHITE_TEX,
  edgeSize = 1,
  insets = { left = 1, right = 1, top = 1, bottom = 1 },
}

function Theme.ApplyBackdrop(frame, bgKey, borderKey)
  if not frame or type(frame.SetBackdrop) ~= "function" then
    return
  end
  local pal = Theme.GetPalette()
  frame:SetBackdrop(FLAT_BACKDROP)
  local bg = pal[bgKey or "panelBg"] or pal.panelBg
  local bd = pal[borderKey or "border"] or pal.border
  frame:SetBackdropColor(bg[1], bg[2], bg[3], bg[4])
  frame:SetBackdropBorderColor(bd[1], bd[2], bd[3], bd[4])
end

function Theme.StyleFontString(fs, size, colorKey)
  if not fs then
    return
  end
  local pal = Theme.GetPalette()
  fs:SetFont(Theme.GetFont(), size or 12, Theme.GetFontFlags())
  local c = pal[colorKey or "textPrimary"] or pal.textPrimary
  fs:SetTextColor(c[1], c[2], c[3], c[4] or 1)
  if RF.Profile and RF.Profile.Get("core.fontShadow") then
    fs:SetShadowOffset(1, -1)
    fs:SetShadowColor(0, 0, 0, 0.85)
  else
    fs:SetShadowOffset(0, 0)
  end
end

function Theme.ApplyIconCrop(tex)
  if not tex or type(tex.SetTexCoord) ~= "function" then
    return
  end
  local zoom = (RF.Profile and RF.Profile.Get("core.iconBorder")) and (RF.Profile.Get("core.iconZoom") or 0.08) or 0
  tex:SetTexCoord(zoom, 1 - zoom, zoom, 1 - zoom)
end

function Theme.CreateButton(parent, label, width, height, onClick)
  local btn = CreateFrame("Button", nil, parent, "BackdropTemplate")
  btn:SetSize(width or 96, height or 24)
  Theme.ApplyBackdrop(btn, "panelElevated", "border")
  local text = btn:CreateFontString(nil, "OVERLAY")
  text:SetPoint("CENTER")
  Theme.StyleFontString(text, 11, "headerText")
  text:SetText(label or "")
  btn.label = text

  btn:SetScript("OnEnter", function(self)
    local pal = Theme.GetPalette()
    self:SetBackdropColor(pal.accentSoft[1], pal.accentSoft[2], pal.accentSoft[3], 0.35)
    self:SetBackdropBorderColor(pal.borderStrong[1], pal.borderStrong[2], pal.borderStrong[3], pal.borderStrong[4])
  end)
  btn:SetScript("OnLeave", function(self)
    Theme.ApplyBackdrop(self, "panelElevated", "border")
  end)
  if type(onClick) == "function" then
    btn:SetScript("OnClick", onClick)
  end
  return btn
end

return Theme
