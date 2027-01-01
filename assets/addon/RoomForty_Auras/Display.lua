-- [RoomForty_Auras] The three displays: Blizzard's aura containers, how their
-- buttons look, and when a changed look can be applied. Healers.lua draws with the
-- same parts.
--
-- A button belongs to Blizzard. While auras are secret we can't touch it, and its
-- size, place, text and shown state are secret: nothing here reads them.

local RF = _G.RoomForty
local Auras = RF.Auras
local Display = {}
Auras.Display = Display

local TEMPLATE = "CustomAuraContainerTemplate"
local WHITE = "Interface\\Buttons\\WHITE8x8"
local PRESERVE_ASSET = 3 -- Enum.CustomAuraButtonDispelTypeTextureStyle.PreserveAsset

-- Harmless debuffs that stay for long. Only spells whose auras are never secret can
-- be left out by ID on a friendly player.
local SKIP = {}
for _, id in ipairs({
  57723, 57724, 80354, 95809, 160455, 264689, 390435, -- Sated, Exhaustion and their like
  26013, 71041, 1313593, -- deserter
  206151, -- Challenger's Burden
}) do
  SKIP[id] = true
end

Display.LIST = {
  { id = "mine", key = "auras.mine", anchorKey = "aurasMine", label = "Debuffs on me", unit = "player",
    harmful = true, which = "all", size = 36, default = { point = "TOPLEFT", relPoint = "CENTER", x = -120, y = -214 } },
  { id = "cotank", key = "auras.cotank", anchorKey = "aurasCoTank", label = "Debuffs on my co-tank",
    harmful = true, which = "boss", size = 30, default = { point = "TOPLEFT", relPoint = "CENTER", x = -120, y = -262 } },
  { id = "defensives", key = "auras.defensives", anchorKey = "aurasDefensives", label = "Defensives on me", unit = "player",
    harmful = false, size = 32, default = { point = "TOPLEFT", relPoint = "CENTER", x = -120, y = -166 } },
}

local previewing = false
local noTemplate = false

--- A whole number from the settings, kept between `min` and `max`.
function Display.Number(key, fallback, min, max)
  local v = tonumber(RF.Profile.Get(key)) or fallback
  return math.max(min, math.min(max, math.floor(v + 0.5)))
end
local number = Display.Number

--- Everything about how a display looks, from the settings. `d.style` is for one that
--- can't be changed, `d.ownName` for bars that name the raider and not the spell.
function Display.Look(d)
  local key = d.key
  local grow = RF.Profile.Get(key .. "Grow")
  if grow ~= "LEFT" and grow ~= "UP" and grow ~= "DOWN" then grow = "RIGHT" end
  local look = {
    style = (d.style or RF.Profile.Get(key .. "Style")) == "bars" and "bars" or "icons",
    ownName = d.ownName,
    size = number(key .. "Size", d.size, 16, 72),
    barW = number(key .. "BarWidth", 200, 100, 400),
    max = number(key .. "Max", 6, 1, 10),
    spacing = number(key .. "Spacing", 4, 0, 20),
    text = number(key .. "TextSize", 14, 8, 32),
    grow = grow,
    harmful = d.harmful,
    dispel = d.harmful and RF.Profile.Get("auras.dispelColors") ~= false,
    swipe = RF.Profile.Get("auras.swipe") ~= false,
    barTex = RF.Theme.GetBarTexture(),
  }
  look.width = look.style == "bars" and look.barW or look.size
  look.height = look.size
  local parts = { look.style, look.size, look.barW, look.max, look.spacing, look.text, look.grow,
    tostring(look.dispel), tostring(look.swipe), look.barTex }
  for _, core in ipairs({ "core.hudFont", "core.fontOutline", "core.fontShadow", "core.iconBorder", "core.iconZoom" }) do
    parts[#parts + 1] = tostring(RF.Profile.Get(core))
  end
  look.signature = table.concat(parts, "|")
  return look
end

-- ---- One button ------------------------------------------------------------

--- Four lines along the inside of `parent`'s edges.
function Display.MakeEdges(parent, layer)
  local lines = {}
  for i, side in ipairs({ { "TOPLEFT", "TOPRIGHT" }, { "BOTTOMLEFT", "BOTTOMRIGHT" },
    { "TOPLEFT", "BOTTOMLEFT" }, { "TOPRIGHT", "BOTTOMRIGHT" } }) do
    local line = parent:CreateTexture(nil, layer)
    line:SetPoint(side[1], parent, side[1], 0, 0)
    line:SetPoint(side[2], parent, side[2], 0, 0)
    lines[i] = line
  end
  return lines
end

function Display.SizeEdges(lines, width)
  for i, line in ipairs(lines) do
    line:SetTexture(WHITE)
    if i <= 2 then line:SetHeight(width) else line:SetWidth(width) end
  end
end

--- Blizzard colors `lines` by the debuff's dispel type and shows them: only for a debuff
--- that can be dispelled, or with `always` for each one. No colors of ours in the
--- options: if they came back without their methods, Blizzard's code would throw before
--- it shows the aura.
function Display.ColorByType(button, lines, always)
  for _, line in ipairs(lines) do
    button:AddDispelTypeTexture(line, { style = PRESERVE_ASSET, showWithoutDispelType = always == true })
  end
end

--- Every part both looks need, as children of `button`.
function Display.MakeParts(button)
  local parts = {}
  parts.icon = button:CreateTexture(nil, "ARTWORK")
  parts.cooldown = CreateFrame("Cooldown", nil, button, "CooldownFrameTemplate")
  parts.cooldown:SetAllPoints(parts.icon)
  parts.cooldown:SetHideCountdownNumbers(true) -- we have our own time text
  parts.cooldown:SetReverse(true)
  parts.cooldown:SetDrawBling(false)
  parts.cooldown:SetDrawEdge(false)
  parts.bar = CreateFrame("StatusBar", nil, button)
  local back = parts.bar:CreateTexture(nil, "BACKGROUND")
  back:SetAllPoints(parts.bar)
  local bg = RF.Theme.GetColor("barBg")
  back:SetColorTexture(bg[1], bg[2], bg[3], bg[4])
  -- Text and border stand above the swipe.
  local top = CreateFrame("Frame", nil, button)
  top:SetAllPoints(button)
  top:SetFrameLevel(button:GetFrameLevel() + 3)
  parts.name = top:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  parts.name:SetJustifyH("LEFT")
  parts.name:SetWordWrap(false)
  parts.time = top:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  parts.count = top:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  -- Our own dark edge, and over it the one Blizzard colors and hides.
  parts.border = Display.MakeEdges(top, "BORDER")
  parts.dispel = Display.MakeEdges(top, "ARTWORK")
  return parts
end

--- Size, place and style the parts. Live buttons and the samples both come through
--- here, so it only writes.
function Display.Style(button, parts, look)
  local bars = look.style == "bars"
  local icon = look.size - 2
  button:SetSize(look.width, look.height)

  parts.icon:ClearAllPoints()
  parts.icon:SetPoint("TOPLEFT", button, "TOPLEFT", 1, -1)
  parts.icon:SetSize(icon, icon)
  RF.Theme.ApplyIconCrop(parts.icon)

  parts.cooldown:SetDrawSwipe(look.swipe)
  if look.swipe then
    parts.cooldown:Show()
  else
    parts.cooldown:Clear()
    parts.cooldown:Hide()
  end

  RF.Theme.StyleFontString(parts.time, look.text, "textPrimary", "hud")
  RF.Theme.StyleFontString(parts.name, look.text, "textPrimary", "hud")
  RF.Theme.StyleFontString(parts.count, look.text, "textPrimary", "hud")
  parts.time:ClearAllPoints()
  parts.count:ClearAllPoints()
  parts.name:ClearAllPoints()
  parts.bar:ClearAllPoints()
  if bars then
    parts.bar:SetPoint("TOPLEFT", button, "TOPLEFT", look.size, -1)
    parts.bar:SetPoint("BOTTOMRIGHT", button, "BOTTOMRIGHT", -1, 1)
    parts.bar:SetStatusBarTexture(look.barTex)
    local color = RF.Theme.GetColor(look.harmful and "bgToggleOn" or "bgAccentBtnHover")
    parts.bar:SetStatusBarColor(color[1], color[2], color[3], color[4])
    parts.bar:Show()
    parts.time:SetPoint("RIGHT", button, "RIGHT", -5, 0)
    parts.name:SetPoint("LEFT", button, "LEFT", look.size + 4, 0)
    parts.name:SetPoint("RIGHT", button, "RIGHT", -look.text * 3, 0)
    parts.name:Show()
    parts.count:SetPoint("BOTTOMRIGHT", button, "BOTTOMLEFT", look.size - 1, 1)
  else
    parts.bar:Hide()
    parts.name:Hide()
    parts.time:SetPoint("CENTER", button, "CENTER", 0, 0)
    parts.count:SetPoint("BOTTOMRIGHT", button, "BOTTOMRIGHT", -1, 1)
  end

  local edge = RF.Theme.GetColor("borderOuter")
  Display.SizeEdges(parts.border, 1)
  Display.SizeEdges(parts.dispel, 1)
  for _, line in ipairs(parts.border) do
    line:SetVertexColor(edge[1], edge[2], edge[3], 1)
    line:Show()
  end
  for _, line in ipairs(parts.dispel) do line:Hide() end
end

--- Style a live button and hand its parts to Blizzard.
function Display.Dress(button, parts, look)
  button:ClearIcon()
  button:ClearDurationCooldown()
  button:ClearDurationText()
  button:ClearDurationBar()
  button:ClearApplicationCount()
  button:ClearSpellName()
  button:ClearDispelTypeTextures()
  Display.Style(button, parts, look)
  button:SetIcon(parts.icon)
  button:SetDurationText(parts.time)
  button:SetApplicationCount(parts.count)
  if look.swipe then button:SetDurationCooldown(parts.cooldown) end
  if look.style == "bars" then
    local direction = Enum and Enum.StatusBarTimerDirection
    button:SetDurationBar(parts.bar, { direction = direction and direction.RemainingTime or 1 })
    if not look.ownName then button:SetSpellName(parts.name) end
  end
  if look.dispel then Display.ColorByType(button, parts.dispel) end
end
local dress = Display.Dress

-- ---- One container ---------------------------------------------------------

--- Say once that `d` failed.
function Display.Report(d, err)
  if d.reported then return end
  d.reported = true
  RF.PrintError(d.label .. " failed: " .. tostring(err))
end
local report = Display.Report

--- The filter and candidate filters for "all", "boss" or "dispel".
function Display.Filter(which)
  local candidates = { isFromPlayerOrPlayerPet = false, excludeSpellIDs = SKIP }
  if which == "boss" then candidates.isBossOrRoleAura = true end
  return which == "dispel" and "HARMFUL|RAID_PLAYER_DISPELLABLE" or "HARMFUL", candidates
end

--- Shortest time left first.
function Display.SortMethod()
  return AuraContainerSortMethod and AuraContainerSortMethod.ExpirationOnly or 5
end

--- One of Blizzard's containers in `parent`, switched off. Nil, and said once, on a game
--- without them.
function Display.NewContainer(parent)
  if noTemplate then return nil end
  local ok, container = pcall(function()
    local c = CreateFrame("AuraContainer", nil, parent, TEMPLATE)
    c:SetEditModePreviewEnabled(false) -- or Edit Mode fills it with made-up auras
    c:SetEnabled(false)
    return c
  end)
  if ok and container then return container end
  noTemplate = true
  RF.PrintError("Aura displays need World of Warcraft 12.1.")
  return nil
end

local function filtersFor(d)
  if not d.harmful then
    return { { key = "external", filter = "HELPFUL|EXTERNAL_DEFENSIVE" },
      { key = "big", filter = "HELPFUL|BIG_DEFENSIVE|!EXTERNAL_DEFENSIVE" } }, ""
  end
  local which = RF.Profile.Get(d.key .. "Which") or d.which
  local filter, candidates = Display.Filter(which)
  return { { key = "debuffs", filter = filter, candidates = candidates } }, which
end

local function groupLayout(look)
  return { elementSpacing = look.spacing, lineSpacing = look.spacing,
    elementWidth = look.width, elementHeight = look.height }
end

-- The container hangs in our frame by the point it grows from. The numbers are
-- AnchorUtil's, for a game where it can't be reached.
local function place(d, look)
  local axis = AnchorUtil and AnchorUtil.FlowLayoutAxis or { Horizontal = 0, Vertical = 1 }
  local way = AnchorUtil and AnchorUtil.FlowDirection or { Left = -1, Right = 1, Up = 1, Down = -1 }
  local grow = look.grow
  local flat = grow == "LEFT" or grow == "RIGHT"
  local point = grow == "RIGHT" and "LEFT" or grow == "LEFT" and "RIGHT" or grow == "UP" and "BOTTOM" or "TOP"
  d.frame:SetSize(look.width, look.height)
  d.container:SetFlowLayoutAxis(flat and axis.Horizontal or axis.Vertical)
  d.container:SetFlowLayoutAnchorPoint(point)
  d.container:SetFlowLayoutGrowthDirection(grow == "LEFT" and way.Left or way.Right, grow == "UP" and way.Up or way.Down)
  d.container:ClearAllPoints()
  d.container:SetPoint(point, d.frame, point, 0, 0)
end

local function create(d)
  if not d.frame then
    d.frame = CreateFrame("Frame", "RoomFortyAuras_" .. d.id, UIParent)
    d.frame:SetFrameStrata("MEDIUM")
    if previewing then d.frame:Hide() end
  end
  local container = Display.NewContainer(d.frame)
  if not container then return false end
  d.container = container
  d.buttons, d.parts = {}, setmetatable({}, { __mode = "k" })
  d.look = Display.Look(d)
  d.frame:SetSize(d.look.width, d.look.height)
  RF.Mover.RegisterAnchor(d.anchorKey, d.frame, { point = d.default.point, relPoint = d.default.relPoint,
    x = d.default.x, y = d.default.y, savePoint = "TOPLEFT" })
  if d.unit then container:SetUnit(d.unit) end
  place(d, d.look)

  -- Runs for each new button before Blizzard locks it, also in a fight.
  local function initializeFrame(button)
    local fine, err = pcall(function()
      button:EnableMouse(false) -- or icons eat clicks
      local parts = Display.MakeParts(button)
      d.parts[button] = parts
      d.buttons[#d.buttons + 1] = button
      dress(button, parts, d.look)
    end)
    if not fine then report(d, err) end
  end

  local groups, which = filtersFor(d)
  for _, group in ipairs(groups) do
    if not container:HasAuraGroup(group.key) then -- a second add throws
      container:AddAuraGroup(group.key, group.filter, {
        maxFrameCount = d.look.max, initializeFrame = initializeFrame, candidateFilters = group.candidates,
        sortMethod = Display.SortMethod(), layout = groupLayout(d.look),
      })
    end
  end
  d.which = which
  d.made = true
  return true
end

-- A changed look is applied as a whole, or not at all while a button is locked.
local function applyLook(d)
  local look = Display.Look(d)
  d.pending = false
  if look.signature == d.look.signature then return end
  for _, button in ipairs(d.buttons) do
    if not button:CanBeAccessedInContext() then
      d.pending = true
      return
    end
  end
  d.look = look
  for _, button in ipairs(d.buttons) do
    local ok, err = pcall(dress, button, d.parts[button], look)
    if not ok then report(d, err) end
  end
  for _, group in ipairs((filtersFor(d))) do
    d.container:SetAuraGroupMaxFrameCount(group.key, look.max)
    d.container:SetAuraGroupLayout(group.key, groupLayout(look))
  end
  place(d, look)
end

-- Which auras: Blizzard lets this change at any time.
local function applyFilters(d)
  local groups, which = filtersFor(d)
  if which == d.which then return end
  for _, group in ipairs(groups) do
    d.container:SetAuraGroupFilterString(group.key, group.filter)
    d.container:SetAuraGroupCandidateFilters(group.key, group.candidates)
  end
  d.which = which
end

local function run(d, wanted)
  if not wanted then
    d.pending = false
    d.on = nil
    if d.container then d.container:SetEnabled(false) end
    return
  end
  if d.container then
    applyLook(d)
    applyFilters(d)
  elseif not create(d) then
    return
  end
  if d.id == "cotank" then
    -- The same unit can be another player now, so by name; a hidden name (nil) is
    -- never the same.
    local on = d.on
    if not on or not on.name or on.name ~= d.had.name or on.unit ~= d.had.unit then
      d.container:SetUnit(d.had.unit)
      d.container:UpdateAllAuras()
    end
    d.on = { unit = d.had.unit, name = d.had.name }
  end
  d.container:SetEnabled(true)
end

local function update(d, active)
  if noTemplate or d.broken then return end
  local ok, err = pcall(function()
    local wanted = active and RF.Profile.Get(d.key) == true
    if d.id == "cotank" then
      local had = d.had
      d.had = nil
      if wanted then
        local group, me = Auras.Units.ReadRaid()
        d.had = Auras.Units.CoTank(group, me, had)
        wanted = d.had ~= nil
      end
    end
    run(d, wanted)
  end)
  if ok then return end
  report(d, err)
  -- Half made: leave it off.
  if d.container and not d.made then
    d.broken = true
    pcall(function() d.container:SetEnabled(false) end)
  end
end

function Display.Update(active)
  for _, d in ipairs(Display.LIST) do update(d, active) end
end

function Display.UpdateCoTank(active)
  update(Display.LIST[2], active)
end

function Display.IsPending()
  for _, d in ipairs(Display.LIST) do
    if d.pending then return true end
  end
  return false
end

function Display.Retry()
  for _, d in ipairs(Display.LIST) do
    if d.pending then
      local ok, err = pcall(applyLook, d)
      if not ok then
        d.pending = false
        report(d, err)
      end
    end
  end
end

function Display.SetPreviewing(on)
  previewing = on
  for _, d in ipairs(Display.LIST) do
    if d.frame then d.frame:SetShown(not on) end
  end
end
