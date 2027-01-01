-- [RoomForty] Visual theme engine: Atmospheric Glass (GQ-10 single skin)
-- with crisp 1px double borders, top specular sheen, header gradient,
-- 0.64 UI-scale typography split (opaque windows vs 3D combat HUD), and
-- optional LibSharedMedia-3.0 lookup with clean built-in fallbacks.

local RF = _G.RoomForty
local Theme = {}
RF.Theme = Theme

local WHITE_TEX = "Interface\\Buttons\\WHITE8x8"
local ICON_SHEET = "Interface\\AddOns\\RoomForty\\Media\\Icons.tga"
local DEFAULT_FONT = "Fonts\\FRIZQT__.TTF"
local DEFAULT_BAR = "Interface\\TargetingFrame\\UI-StatusBar"
local FALLBACK_NOTE_ICON = "Interface\\Icons\\INV_Misc_Note_01"

Theme.WHITE_TEX = WHITE_TEX
Theme.FALLBACK_NOTE_ICON = FALLBACK_NOTE_ICON

local RAID_TARGET_ALIASES = {
  star = 1,
  circle = 2,
  diamond = 3,
  triangle = 4,
  moon = 5,
  square = 6,
  cross = 7,
  skull = 8,
}

-- Exact RGBA palette from GQ-10 (`decisions/2026-12-15-wave6-addon-visual-direction.md`).
-- WoW-Native skin was dropped per maintainer (2026-12-15); legacy aliases map onto
-- these Atmospheric Glass tokens so every existing module stays styled seamlessly.
local GLASS_PALETTE = {
  name = "Atmospheric Glass",

  -- GQ-10 primary tokens. The ones of a window's ground are solid: what is behind a
  -- window, or behind an open list, must not show through the text on it.
  bgShell = { 0.043, 0.063, 0.090, 1.00 },       -- #0B1017
  bgHeaderTop = { 0.078, 0.114, 0.161, 1.00 },   -- #141D29
  bgHeaderBot = { 0.051, 0.075, 0.110, 1.00 },   -- #0D131C
  bgSidebar = { 0.055, 0.078, 0.114, 1.00 },     -- #0E141D
  bgWell = { 0.035, 0.051, 0.075, 0.92 },        -- #090D13
  bgCard = { 0.071, 0.098, 0.141, 0.92 },        -- #121924
  bgCardHover = { 0.090, 0.125, 0.180, 0.96 },   -- #17202E
  bgCardAmber = { 0.133, 0.106, 0.067, 0.94 },   -- #221B11
  bgControl = { 0.047, 0.067, 0.098, 0.98 },     -- #0C1119
  bgButton = { 0.094, 0.133, 0.192, 0.96 },      -- #182231
  bgButtonHover = { 0.129, 0.184, 0.263, 0.98 }, -- #212F43
  bgAccentBtn = { 0.071, 0.204, 0.290, 0.96 },   -- #12344A
  bgAccentBtnHover = { 0.102, 0.275, 0.388, 0.98 },
  bgDisabled = { 0.055, 0.075, 0.106, 0.72 },    -- #0E131B
  bgToggleOff = { 0.165, 0.212, 0.275, 0.98 },   -- #2A3646
  bgToggleOffHover = { 0.220, 0.282, 0.365, 1.00 },
  bgToggleOn = { 0.122, 0.561, 0.769, 1.00 },    -- #1F8FC4
  bgToggleOnHover = { 0.161, 0.635, 0.855, 1.00 },
  bgDangerBtn = { 0.240, 0.082, 0.098, 0.96 },
  bgDangerBtnHover = { 0.330, 0.110, 0.125, 0.98 },

  borderOuter = { 0.020, 0.031, 0.047, 1.00 },    -- #05080C
  borderHairline = { 0.220, 0.298, 0.400, 0.55 }, -- #384C66
  specularTop = { 0.580, 0.808, 0.961, 0.16 },    -- #94CEF5
  accentCyan = { 0.220, 0.741, 0.973, 1.00 },     -- #38BDF8
  statusGreen = { 0.204, 0.827, 0.600, 1.00 },    -- #34D399
  statusAmber = { 0.984, 0.749, 0.141, 1.00 },    -- #FBBF24
  statusRed = { 0.973, 0.443, 0.443, 1.00 },      -- #F87171
  textPrimary = { 0.945, 0.961, 0.976, 1.00 },    -- #F1F5F9
  textSecondary = { 0.580, 0.639, 0.722, 1.00 },  -- #94A3B8
  textSoft = { 0.714, 0.761, 0.824, 1.00 },       -- #B6C2D2
  textMuted = { 0.392, 0.455, 0.545, 1.00 },      -- #64748B
  scrollTrack = { 0.031, 0.047, 0.071, 0.92 },    -- #080C12
  scrollThumb = { 0.173, 0.243, 0.333, 0.95 },    -- #2C3E55

  -- Backward-compatible aliases used across core/module files
  panelBg = { 0.043, 0.063, 0.090, 0.92 },
  panelSolid = { 0.043, 0.063, 0.090, 0.96 },
  panelElevated = { 0.071, 0.098, 0.141, 0.92 },
  border = { 0.220, 0.298, 0.400, 0.55 },
  borderStrong = { 0.220, 0.741, 0.973, 0.70 },
  accent = { 0.220, 0.741, 0.973, 1.00 },
  accentSoft = { 0.220, 0.741, 0.973, 0.18 },
  accentText = { 0.490, 0.827, 0.988, 1.00 },
  headerText = { 0.945, 0.961, 0.976, 1.00 },
  barBg = { 0.047, 0.067, 0.098, 0.92 },
  divider = { 0.220, 0.298, 0.400, 0.32 },
  success = { 0.204, 0.827, 0.600, 1.00 },
  warning = { 0.984, 0.749, 0.141, 1.00 },
  danger = { 0.973, 0.443, 0.443, 1.00 },
}

Theme.PALETTES = {
  glass = GLASS_PALETTE,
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

--- Single-skin Atmospheric Glass palette (ignores legacy "native" overrides).
function Theme.GetPalette()
  return GLASS_PALETTE
end

function Theme.GetColor(key, fallbackKey)
  local c = GLASS_PALETTE[key]
  if c then
    return c
  end
  return GLASS_PALETTE[fallbackKey or "textPrimary"]
end

-- Our own, in Media/Fonts (free to ship: OFL.txt there). By name, without spaces.
local OUR_FONTS = {
  "Outfit", "Urbanist", "Montserrat Narrow", "PT Sans Narrow", "Archivo Semi Condensed", "Atkinson Hyperlegible", "Barlow",
  "Barlow Condensed", "Exo 2", "Figtree", "Fira Sans Condensed", "League Spartan", "Montserrat", "Oswald",
  "Poppins", "Rajdhani", "Roboto Condensed", "Sofia Sans Semi Condensed",
}
local ourPaths = {}
for i = 1, #OUR_FONTS do
  ourPaths[OUR_FONTS[i]] = "Interface\\AddOns\\RoomForty\\Media\\Fonts\\"
    .. string.gsub(OUR_FONTS[i], " ", "") .. ".ttf"
end

--- The file of a font by name, else of the one chosen for windows, or with `isHud`
--- for what shows in a fight.
function Theme.GetFont(overrideName, isHud)
  local name = overrideName or (RF.Profile and RF.Profile.Get(isHud and "core.hudFont" or "core.font")) or "Friz Quadrata TT"
  if ourPaths[name] then
    return ourPaths[name]
  end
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

-- Game sounds that work without SharedMedia: name -> SOUNDKIT key and its known ID.
local BUILTIN_SOUNDS = {
  { name = "Raid Warning", kit = "RAID_WARNING", id = 8959 },
  { name = "Ready Check", kit = "READY_CHECK", id = 8960 },
  { name = "Alarm Clock", kit = "ALARM_CLOCK_WARNING_3" },
  { name = "PvP Queue Ready", kit = "PVP_THROUGH_QUEUE" },
}

-- SharedMedia names may carry color codes that a plan or a pasted note lost or kept.
local function plainName(name)
  return (string.lower((string.gsub(string.gsub(name, "|[cC]%x%x%x%x%x%x%x%x", ""), "|[rR]", ""))))
end

local plainKeys = {} -- asked name -> plain name; a countdown asks on every frame

local function plainKey(name)
  local key = plainKeys[name]
  if not key then
    key = plainName(name)
    plainKeys[name] = key
  end
  return key
end

local builtinNames = {} -- plain name -> built-in name
for i = 1, #BUILTIN_SOUNDS do
  builtinNames[plainName(BUILTIN_SOUNDS[i].name)] = BUILTIN_SOUNDS[i].name
end

local function builtinSound(soundName)
  for i = 1, #BUILTIN_SOUNDS do
    local b = BUILTIN_SOUNDS[i]
    if b.name == soundName then
      local kit = type(_G.SOUNDKIT) == "table" and _G.SOUNDKIT[b.kit] or nil
      return tonumber(kit) or b.id
    end
  end
  return nil
end

local plainSounds = { names = {}, count = 0 } -- plain name -> SharedMedia name
local NO_SOUNDS = {}

local function sharedSoundLike(lsm, soundName)
  local key = plainKey(soundName)
  local found = plainSounds.lsm == lsm and plainSounds.names[key]
  if found then
    return found
  end
  local list = type(lsm.List) == "function" and lsm:List("sound") or NO_SOUNDS
  if plainSounds.lsm ~= lsm or #list > plainSounds.count then
    plainSounds.lsm, plainSounds.count, plainSounds.names = lsm, #list, {}
    for i = 1, #list do
      plainSounds.names[plainName(list[i])] = list[i]
    end
  end
  return plainSounds.names[key]
end

--- The sound for a name, and whether it is a SOUNDKIT ID: `id, true` for a built-in
--- name, `pathOrFileId, false` for SharedMedia, or nil. SharedMedia gives file paths
--- or numeric FileDataIDs, which only `PlaySoundFile` plays (`#288 N1`).
function Theme.FetchSound(soundName)
  if type(soundName) ~= "string" or soundName == "" then
    return nil
  end
  local builtin = builtinSound(soundName)
  if builtin then
    return builtin, true
  end
  local ours = RF.Sounds and RF.Sounds.Path(soundName)
  if ours then
    return ours, false
  end
  local lsm = getLSM()
  if lsm and type(lsm.Fetch) ~= "function" then
    lsm = nil
  end
  local path = lsm and lsm:Fetch("sound", soundName, true)
  if path then
    return path, false -- SharedMedia's own exact name beats a built-in spelled differently
  end
  builtin = builtinSound(builtinNames[plainKey(soundName)])
  if builtin then
    return builtin, true
  end
  local name = lsm and sharedSoundLike(lsm, soundName)
  path = name and lsm:Fetch("sound", name, true)
  if path then
    return path, false
  end
  return nil
end

--- Our fonts, the game's, then what SharedMedia has from other addons.
function Theme.ListFonts()
  local out, seen = {}, {}
  local function add(list)
    for i = 1, #(type(list) == "table" and list or {}) do
      if not seen[list[i]] then
        seen[list[i]] = true
        out[#out + 1] = list[i]
      end
    end
  end
  add(OUR_FONTS)
  add({ "Friz Quadrata TT", "Arial Narrow", "Skurri", "Morpheus" })
  local lsm = getLSM()
  add(lsm and type(lsm.List) == "function" and lsm:List("font"))
  return out
end

function Theme.ListMedia(mediaType)
  if mediaType == "font" then
    return Theme.ListFonts()
  end
  local lsm = getLSM()
  if lsm and type(lsm.List) == "function" then
    local list = lsm:List(mediaType)
    if type(list) == "table" and #list > 0 then
      return list
    end
  end
  if mediaType == "sound" then
    return {}
  elseif mediaType == "statusbar" then
    return { "Flat", "Blizzard" }
  end
  return {}
end

--- `{ name, label }` for a dropdown: `ListSounds`, with ours in color.
--- `withVoice` adds our voice clips at the end.
function Theme.SoundOptions(withVoice)
  local out = {}
  local names = Theme.ListSounds()
  for i = 1, #names do
    out[i] = { names[i], RF.Sounds and RF.Sounds.Label(names[i]) or names[i] }
  end
  local voices = withVoice and RF.Sounds and RF.Sounds.Voices() or {}
  for i = 1, #voices do
    out[#out + 1] = { voices[i].name, voices[i].label }
  end
  return out
end

--- Built-in sounds that resolve on this client, our alerts by kind, then SharedMedia
--- sounds (no duplicates).
function Theme.ListSounds()
  local out, seen = {}, {}
  for i = 1, #BUILTIN_SOUNDS do
    local name = BUILTIN_SOUNDS[i].name
    if builtinSound(name) then
      out[#out + 1] = name
      seen[name] = true
    end
  end
  local alerts = RF.Sounds and RF.Sounds.Alerts() or {}
  for i = 1, #alerts do
    out[#out + 1] = alerts[i].name
    seen[alerts[i].name] = true
  end
  local lsmList = Theme.ListMedia("sound")
  for i = 1, #lsmList do
    local name = lsmList[i]
    if not seen[name] and name ~= "None" and not (RF.Sounds and RF.Sounds.Path(name)) then
      out[#out + 1] = name
      seen[name] = true
    end
  end
  return out
end

function Theme.GetClassHex(classToken)
  local c = Theme.CLASS_COLORS[classToken]
  if not c then
    return "e2e8f0"
  end
  return string.format("%02x%02x%02x", math.floor(c[1] * 255), math.floor(c[2] * 255), math.floor(c[3] * 255))
end

--- An item's icon, or nil. The client knows it for every item, seen or not.
function Theme.ItemIcon(itemId)
  itemId = tonumber(itemId)
  if itemId and itemId > 0 and type(C_Item) == "table" and type(C_Item.GetItemIconByID) == "function" then
    local ok, tex = pcall(C_Item.GetItemIconByID, itemId)
    if ok and tex and not RF.IsSecret(tex) then
      return tex
    end
  end
  return nil
end

--- Q10: Resolve an icon texture for a reminder.
--- Uses the item's or spell's texture when it resolves; otherwise extracts `{rtN}` or
--- named raid-target marker from `rawText`; falls back to a neutral note icon (never `?`).
function Theme.ResolveReminderIcon(spellId, rawText, itemId)
  local itemIcon = Theme.ItemIcon(itemId)
  if itemIcon then
    return itemIcon
  end
  if spellId and tonumber(spellId) and tonumber(spellId) > 0 then
    if type(C_Spell) == "table" and type(C_Spell.GetSpellTexture) == "function" then
      local ok, tex = pcall(C_Spell.GetSpellTexture, tonumber(spellId))
      if ok and tex and not RF.IsSecret(tex) then
        return tex
      end
    end
  end
  if type(rawText) == "string" and rawText ~= "" then
    local rtNum = string.match(rawText, "{[rR][tT]([1-8])}")
    if rtNum then
      return "Interface\\TargetingFrame\\UI-RaidTargetingIcon_" .. rtNum
    end
    for token in string.gmatch(rawText, "{(%a+)}") do
      local mapped = RAID_TARGET_ALIASES[string.lower(token)]
      if mapped then
        return "Interface\\TargetingFrame\\UI-RaidTargetingIcon_" .. tostring(mapped)
      end
    end
  end
  return FALLBACK_NOTE_ICON
end

-- ---- WoW Frame Styling Helpers (BackdropTemplate safe on 12.1.7) -----------

--- One line on the screen in the units of `region`. At most UI scales a unit is not a
--- whole number of pixels, and a line one unit thick is drawn thin here and thick there.
function Theme.Pixel(region)
  if type(_G.GetPhysicalScreenSize) ~= "function" or type(region.GetEffectiveScale) ~= "function" then
    return 1
  end
  local _, height = _G.GetPhysicalScreenSize()
  local scale = region:GetEffectiveScale()
  if type(height) ~= "number" or height <= 0 or type(scale) ~= "number" or scale <= 0 then
    return 1
  end
  local pixel = 768 / height / scale
  return pixel * math.max(1, math.floor(1 / pixel + 0.5))
end

local backdrops = {} -- by line width

local function flatBackdrop(frame)
  local line = Theme.Pixel(frame)
  local key = string.format("%.4f", line)
  if not backdrops[key] then
    backdrops[key] = {
      bgFile = WHITE_TEX,
      edgeFile = WHITE_TEX,
      edgeSize = line,
      insets = { left = line, right = line, top = line, bottom = line },
    }
  end
  return backdrops[key]
end

function Theme.ApplyBackdrop(frame, bgKey, borderKey)
  if not frame or type(frame.SetBackdrop) ~= "function" then
    return
  end
  local pal = GLASS_PALETTE
  frame:SetBackdrop(flatBackdrop(frame))
  local bg = pal[bgKey or "bgShell"] or pal.bgShell
  local bd = pal[borderKey or "borderHairline"] or pal.borderHairline
  frame:SetBackdropColor(bg[1], bg[2], bg[3], bg[4])
  frame:SetBackdropBorderColor(bd[1], bd[2], bd[3], bd[4])
end

--- GQ-10 crisp 1px double border (`borderOuter` + inner `borderHairline`) plus
--- optional 1px top specular sheen (`#94CEF5` a=0.16).
function Theme.ApplyGlassFrame(frame, bgKey, opts)
  if not frame then
    return
  end
  opts = opts or {}
  local pal = GLASS_PALETTE
  local outerKey = opts.outerKey or "borderOuter"
  local hairlineKey = opts.hairlineKey or "borderHairline"
  Theme.ApplyBackdrop(frame, bgKey or "bgShell", outerKey)

  if type(frame.CreateTexture) ~= "function" then
    return
  end
  local meta = RF.FrameMeta[frame]
  if not meta then
    meta = {}
    RF.FrameMeta[frame] = meta
  end
  if not meta.hairlines then
    meta.hairlines = {}
    for i, name in ipairs({ "top", "bot", "left", "right", "spec" }) do
      meta.hairlines[name] = frame:CreateTexture(nil, "BORDER", nil, i == 5 and 2 or 1)
    end
  end
  local px, lines = Theme.Pixel(frame), meta.hairlines
  if meta.linePx ~= px then
    meta.linePx = px
    lines.top:SetHeight(px)
    lines.top:SetPoint("TOPLEFT", frame, "TOPLEFT", px, -px)
    lines.top:SetPoint("TOPRIGHT", frame, "TOPRIGHT", -px, -px)
    lines.bot:SetHeight(px)
    lines.bot:SetPoint("BOTTOMLEFT", frame, "BOTTOMLEFT", px, px)
    lines.bot:SetPoint("BOTTOMRIGHT", frame, "BOTTOMRIGHT", -px, px)
    lines.left:SetWidth(px)
    lines.left:SetPoint("TOPLEFT", frame, "TOPLEFT", px, -2 * px)
    lines.left:SetPoint("BOTTOMLEFT", frame, "BOTTOMLEFT", px, 2 * px)
    lines.right:SetWidth(px)
    lines.right:SetPoint("TOPRIGHT", frame, "TOPRIGHT", -px, -2 * px)
    lines.right:SetPoint("BOTTOMRIGHT", frame, "BOTTOMRIGHT", -px, 2 * px)
    lines.spec:SetHeight(px)
    lines.spec:SetPoint("TOPLEFT", frame, "TOPLEFT", 2 * px, -2 * px)
    lines.spec:SetPoint("TOPRIGHT", frame, "TOPRIGHT", -2 * px, -2 * px)
  end

  local hCol = pal[hairlineKey] or pal.borderHairline
  local h = meta.hairlines
  h.top:SetColorTexture(hCol[1], hCol[2], hCol[3], hCol[4])
  h.bot:SetColorTexture(hCol[1], hCol[2], hCol[3], hCol[4])
  h.left:SetColorTexture(hCol[1], hCol[2], hCol[3], hCol[4])
  h.right:SetColorTexture(hCol[1], hCol[2], hCol[3], hCol[4])

  if opts.specular == false then
    h.spec:Hide()
  else
    local sCol = pal.specularTop
    h.spec:SetColorTexture(sCol[1], sCol[2], sCol[3], sCol[4])
    h.spec:Show()
  end
end

--- Update only the inner hairline tint (used for hover/focus/active states).
function Theme.SetGlassHairline(frame, colorKeyOrTable)
  local meta = frame and RF.FrameMeta[frame]
  if not meta or not meta.hairlines then
    return
  end
  local col = type(colorKeyOrTable) == "table" and colorKeyOrTable or Theme.GetColor(colorKeyOrTable, "borderHairline")
  local h = meta.hairlines
  h.top:SetColorTexture(col[1], col[2], col[3], col[4] or 1)
  h.bot:SetColorTexture(col[1], col[2], col[3], col[4] or 1)
  h.left:SetColorTexture(col[1], col[2], col[3], col[4] or 1)
  h.right:SetColorTexture(col[1], col[2], col[3], col[4] or 1)
end

--- Vertical header gradient (`bgHeaderTop` -> `bgHeaderBot`) with safe fallback.
function Theme.ApplyHeaderGradient(tex, topKey, botKey)
  if not tex then
    return
  end
  local top = Theme.GetColor(topKey or "bgHeaderTop", "bgHeaderTop")
  local bot = Theme.GetColor(botKey or "bgHeaderBot", "bgHeaderBot")
  tex:SetColorTexture(1, 1, 1, 1)
  if type(tex.SetGradient) == "function" and type(_G.CreateColor) == "function" then
    local ok = pcall(
      tex.SetGradient,
      tex,
      "VERTICAL",
      _G.CreateColor(bot[1], bot[2], bot[3], bot[4]),
      _G.CreateColor(top[1], top[2], top[3], top[4])
    )
    if ok then
      return
    end
  end
  tex:SetColorTexture(top[1], top[2], top[3], top[4])
end

-- The texts of our windows and their size, for when another font is picked. Weak: a text
-- that is gone is forgotten.
local windowTexts = setmetatable({}, { __mode = "k" })

local function setFont(fs, size, flags, isHud)
  -- The game can't find a font file added since it started, or one from an addon that
  -- is gone: its own font then.
  if fs:SetFont(Theme.GetFont(nil, isHud), size, flags) == false then
    fs:SetFont(DEFAULT_FONT, size, flags)
  end
end

local windowFont = nil

--- After a setting or profile changed. With another font for windows every text made so
--- far gets it, in its own size and color.
function Theme.CheckWindowFont()
  local path = Theme.GetFont()
  if path == windowFont then return end
  windowFont = path
  for fs, size in pairs(windowTexts) do
    setFont(fs, size, "", false)
  end
  RF.Widgets.RefitButtons()
end

--- GQ-10 §3 Typography split:
---   * `context == "hud"` (or `true`): 3D combat HUD -> OUTLINE + (1,-1) shadow @ 1.00 alpha.
---   * `context == "window"` (default): opaque windows -> no outline + (1,-1) shadow @ 0.85-0.90 alpha.
function Theme.StyleFontString(fs, size, colorKey, context)
  if not fs then
    return
  end
  local isHud = (context == "hud" or context == true)
  local flags = isHud and Theme.GetFontFlags() or ""
  setFont(fs, size or 12, flags, isHud)
  windowTexts[fs] = not isHud and (size or 12) or nil
  if not isHud and type(fs.SetSpacing) == "function" then
    fs:SetSpacing(2) -- between the lines of a longer text
  end
  local c = Theme.GetColor(colorKey or "textPrimary", "textPrimary")
  fs:SetTextColor(c[1], c[2], c[3], c[4] or 1)

  local useShadow = true
  if isHud and RF.Profile and RF.Profile.Get("core.fontShadow") == false then
    useShadow = false
  end
  if useShadow then
    local shadowAlpha = isHud and 1.00 or ((colorKey == "textMuted" or colorKey == "textSecondary") and 0.85 or 0.90)
    fs:SetShadowOffset(1, -1)
    fs:SetShadowColor(0, 0, 0, shadowAlpha)
  else
    fs:SetShadowOffset(0, 0)
  end
end

-- The cells of Media/Icons.tga in order (tools/addon/build-icons.mjs draws and checks it).
local ICONS = {
  "home", "bell", "note", "timeline", "clock", "chest", "check", "share",
  "invite", "feast", "shield", "heart", "wrench", "log", "sound", "font",
  "person", "search", "logo", "move", "close", "down", "right", "disc",
}
local iconCells = {}
for i = 1, #ICONS do
  iconCells[ICONS[i]] = i - 1
end

--- One of our line icons, white: the caller tints it. `mirrored`: "down" points up,
--- "right" points left.
function Theme.SetIcon(tex, name, mirrored)
  local cell = iconCells[name]
  if not cell then
    tex:SetTexture(nil)
    return
  end
  local col, row = cell % 8, math.floor(cell / 8)
  tex:SetTexture(ICON_SHEET)
  local left, right, top, bottom = col / 8, (col + 1) / 8, row / 4, (row + 1) / 4
  if mirrored and name == "down" then
    top, bottom = bottom, top
  elseif mirrored then
    left, right = right, left
  end
  tex:SetTexCoord(left, right, top, bottom)
end

-- The disc without the thin empty edge of its cell.
local DISC_EDGE = 0.3 / 20

--- The disc, or with `half` ("left", "right") one round end of a pill.
function Theme.SetDisc(tex, half)
  local cell = iconCells.disc
  local col, row = cell % 8, math.floor(cell / 8)
  tex:SetTexture(ICON_SHEET)
  tex:SetTexCoord(
    (col + (half == "right" and 0.5 or DISC_EDGE)) / 8, (col + (half == "left" and 0.5 or 1 - DISC_EDGE)) / 8,
    (row + DISC_EDGE) / 4, (row + 1 - DISC_EDGE) / 4)
end

function Theme.ApplyIconCrop(tex, customZoom)
  if not tex or type(tex.SetTexCoord) ~= "function" then
    return
  end
  local zoom = customZoom
  if zoom == nil then
    zoom = (RF.Profile and RF.Profile.Get("core.iconBorder") ~= false) and (RF.Profile.Get("core.iconZoom") or 0.08) or 0
  end
  tex:SetTexCoord(zoom, 1 - zoom, zoom, 1 - zoom)
end

--- Backward-compatible convenience button (delegates to RF.Widgets.CreateButton when loaded).
function Theme.CreateButton(parent, label, width, height, onClick)
  if RF.Widgets and type(RF.Widgets.CreateButton) == "function" then
    return RF.Widgets.CreateButton(parent, {
      label = label,
      width = width or 96,
      height = height or 24,
      onClick = onClick,
    })
  end
  local btn = CreateFrame("Button", nil, parent, "BackdropTemplate")
  btn:SetSize(width or 96, height or 24)
  Theme.ApplyBackdrop(btn, "bgButton", "borderHairline")
  local text = btn:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  text:SetPoint("CENTER")
  Theme.StyleFontString(text, 12, "textPrimary", "window")
  text:SetText(label or "")
  btn.label = text
  if type(onClick) == "function" then
    btn:SetScript("OnClick", onClick)
  end
  return btn
end

return Theme
