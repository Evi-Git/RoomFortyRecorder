-- [RoomForty] Raid-frame glow: highlight the frames of named raiders
-- (`glowunit:` in raid notes, e.g. who gets an external; Wave 6.1c).
--
--   * Finds a raider's frame through LibGetFrame-1.0 when any loaded addon ships it,
--     else by the global names the common raid-frame addons use.
--   * Never parents to, writes to or hooks a raid frame: the glow is our own
--     non-secure frame on UIParent that only anchors to it (no taint).

local RF = _G.RoomForty
local Glow = {}
RF.Glow = Glow

local EDGE = 2

-- `%d` runs over each listed range. Order = preference.
local FRAME_PATTERNS = {
  { "ERFGroupHeader%dUnitButton%d", 8, 5 }, -- EllesmereUI
  { "ERFFlatHeaderUnitButton%d", 40 },
  { "ERFPartyHeaderUnitButton%d", 5 },
  { "CellRaidFrameHeader%dUnitButton%d", 8, 5 }, -- Cell
  { "CellRaidFrameHeader0UnitButton%d", 40 }, -- Cell with combined groups
  { "CellPartyFrameHeaderUnitButton%d", 5 },
  { "Vd%dH%d", 10, 40 }, -- VuhDo
  { "Grid2LayoutHeader%dUnitButton%d", 8, 40 }, -- Grid2
  { "ElvUF_Raid1Group%dUnitButton%d", 8, 5 }, -- ElvUI
  { "ElvUF_Raid2Group%dUnitButton%d", 8, 5 },
  { "ElvUF_Raid3Group%dUnitButton%d", 8, 5 },
  { "ElvUF_Raid1Group1UnitButton%d", 40 }, -- ElvUI sorted raid-wide: one group of 40
  { "ElvUF_Raid2Group1UnitButton%d", 40 },
  { "ElvUF_Raid3Group1UnitButton%d", 40 },
  { "ElvUF_PartyGroup%dUnitButton%d", 1, 5 },
  { "CompactRaidGroup%dMember%d", 8, 5 }, -- Blizzard
  { "CompactRaidFrame%d", 40 },
  { "CompactPartyFrameMember%d", 5 },
}

local frameNames = {} -- per pattern, made once
local lastPattern = nil -- where the last frame was found: the next one is there, too
local active = {} -- id -> { names, color, overlays = { frame, ... } }
local free = {}

local function namesOf(p)
  local names = frameNames[p]
  if names then
    return names
  end
  names = {}
  local pat = FRAME_PATTERNS[p]
  for a = 1, pat[2] do
    if pat[3] then
      for b = 1, pat[3] do
        names[#names + 1] = string.format(pat[1], a, b)
      end
    else
      names[#names + 1] = string.format(pat[1], a)
    end
  end
  frameNames[p] = names
  return names
end

-- ---- Raider name -> unit token -----------------------------------------------

local RAID_UNITS, PARTY_UNITS = {}, { "player", "party1", "party2", "party3", "party4" }
for i = 1, 40 do
  RAID_UNITS[i] = "raid" .. i
end

-- Last roster whose names were all readable: name keys by place in the unit list.
local roster = { short = {}, full = {}, size = -1, raid = false }

local function groupState()
  local raid = type(IsInRaid) == "function" and IsInRaid() == true
  local size = type(GetNumGroupMembers) == "function" and GetNumGroupMembers() or 0
  return raid, size
end

-- The units to look at, and how many of them.
local function groupUnits(raid, size)
  if raid then
    return RAID_UNITS, math.min(size, #RAID_UNITS)
  end
  return PARTY_UNITS, #PARTY_UNITS
end

-- `short, full` name keys, or nil; the third result is true when the name is secret.
local function readMember(unit)
  local n, realm = UnitName(unit)
  if RF.IsSecret(n) or RF.IsSecret(realm) then
    return nil, nil, true
  end
  if not n then
    return nil, nil, false
  end
  if (realm == nil or realm == "") and type(GetNormalizedRealmName) == "function" then
    realm = GetNormalizedRealmName()
  end
  return RF.AddonKey(n, ""), RF.AddonKey(n, realm), false
end

--- Remember who is which unit while names are readable. When they are not, the old
--- list is kept only while the group size is the same: someone leaving or joining
--- mid-fight shifts the `raidN` tokens, and no glow beats a glow on the wrong raider.
function Glow.CacheRoster()
  if type(UnitName) ~= "function" then
    return
  end
  local raid, size = groupState()
  local units, count = groupUnits(raid, size)
  for i = 1, count do
    local n, realm = UnitName(units[i])
    if RF.IsSecret(n) or RF.IsSecret(realm) then
      if raid ~= roster.raid or size ~= roster.size then
        roster.size = -1
      end
      return
    end
  end
  for i = 1, count do
    roster.short[i], roster.full[i] = readMember(units[i])
  end
  roster.size, roster.raid = size, raid
end

--- Group unit token for a raider name (`Name` or `Name-Realm`), or nil.
function Glow.FindUnit(name)
  if type(name) ~= "string" or type(UnitName) ~= "function" then
    return nil
  end
  local wanted = RF.AddonKey(name)
  if wanted == "" then
    return nil
  end
  local withRealm = string.find(name, "-", 1, true) ~= nil
  local raid, size = groupState()
  local units, count = groupUnits(raid, size)
  if roster.raid == raid and roster.size == size then
    local keys = withRealm and roster.full or roster.short
    for i = 1, count do
      if keys[i] == wanted then
        local short, full, secret = readMember(units[i])
        if secret or (withRealm and full or short) == wanted then
          return units[i]
        end
        break -- not the same raid any more
      end
    end
  end
  for i = 1, count do
    local short, full = readMember(units[i])
    if short and (withRealm and full or short) == wanted then
      return units[i]
    end
  end
  return nil
end

-- ---- Unit token -> raid frame ------------------------------------------------

local function usable(frame)
  if type(frame) ~= "table" then
    return false
  end
  if type(frame.IsForbidden) == "function" and frame:IsForbidden() then
    return false
  end
  local ok, shown = pcall(frame.IsVisible, frame)
  return ok and not RF.IsSecret(shown) and shown == true
end

local function frameUnit(frame)
  local unit = frame.unit
  if RF.IsSecret(unit) then
    return nil
  end
  if (unit == nil or unit == "") and type(frame.GetAttribute) == "function" then
    local ok, attr = pcall(frame.GetAttribute, frame, "unit")
    unit = ok and attr or nil
  end
  if RF.IsSecret(unit) then
    return nil
  end
  return unit
end

local function isPlayerUnit(unit)
  if type(UnitIsUnit) ~= "function" then
    return unit == "player"
  end
  local ok, same = pcall(UnitIsUnit, unit, "player")
  return ok and not RF.IsSecret(same) and same == true
end

local function findAmong(names, unit, isPlayer)
  for i = 1, #names do
    local frame = _G[names[i]]
    if frame and usable(frame) then
      local shown = frameUnit(frame)
      if shown == unit or (isPlayer and shown == "player") then
        return frame
      end
    end
  end
  return nil
end

--- The visible raid frame that shows `unit`, or nil.
function Glow.FindFrame(unit)
  if type(_G.LibStub) == "table" or type(_G.LibStub) == "function" then
    local okLib, lgf = pcall(_G.LibStub, "LibGetFrame-1.0", true)
    if okLib and type(lgf) == "table" and type(lgf.GetUnitFrame) == "function" then
      local ok, frame = pcall(lgf.GetUnitFrame, unit)
      if ok and usable(frame) then
        return frame
      end
    end
  end
  -- VuhDo shows you as "player", not "raidN", even in a raid.
  local isPlayer = isPlayerUnit(unit)
  local found = lastPattern and findAmong(namesOf(lastPattern), unit, isPlayer)
  if found then
    return found
  end
  for p = 1, #FRAME_PATTERNS do
    found = findAmong(namesOf(p), unit, isPlayer)
    if found then
      lastPattern = p
      return found
    end
  end
  return nil
end

local function newOverlay()
  local f = CreateFrame("Frame", nil, UIParent)
  f.edges = {}
  for i = 1, 4 do
    f.edges[i] = f:CreateTexture(nil, "OVERLAY")
  end
  f.edges[1]:SetPoint("TOPLEFT", f, "TOPLEFT", 0, 0)
  f.edges[1]:SetPoint("TOPRIGHT", f, "TOPRIGHT", 0, 0)
  f.edges[1]:SetHeight(EDGE)
  f.edges[2]:SetPoint("BOTTOMLEFT", f, "BOTTOMLEFT", 0, 0)
  f.edges[2]:SetPoint("BOTTOMRIGHT", f, "BOTTOMRIGHT", 0, 0)
  f.edges[2]:SetHeight(EDGE)
  f.edges[3]:SetPoint("TOPLEFT", f, "TOPLEFT", 0, 0)
  f.edges[3]:SetPoint("BOTTOMLEFT", f, "BOTTOMLEFT", 0, 0)
  f.edges[3]:SetWidth(EDGE)
  f.edges[4]:SetPoint("TOPRIGHT", f, "TOPRIGHT", 0, 0)
  f.edges[4]:SetPoint("BOTTOMRIGHT", f, "BOTTOMRIGHT", 0, 0)
  f.edges[4]:SetWidth(EDGE)
  if type(f.CreateAnimationGroup) == "function" then
    f.pulse = f:CreateAnimationGroup()
    f.pulse:SetLooping("BOUNCE")
    local fade = f.pulse:CreateAnimation("Alpha")
    fade:SetFromAlpha(1)
    fade:SetToAlpha(0.35)
    fade:SetDuration(0.45)
  end
  return f
end

local READY = 2 -- glows kept ready for the first pull

--- Make what the first glow needs, for a plan that has one: names and frames take a
--- moment that a pull shouldn't.
function Glow.Prepare()
  if not RF.IsWoW then
    return
  end
  for p = 1, #FRAME_PATTERNS do
    namesOf(p)
  end
  for _ = #free + 1, next(active) == nil and READY or 0 do
    local f = newOverlay()
    f:Hide()
    free[#free + 1] = f
  end
end

local ABOVE_HIGH = { DIALOG = true, FULLSCREEN = true, FULLSCREEN_DIALOG = true, TOOLTIP = true }
-- Clears the raid frame's own children (health bar, text, icons) on the same strata.
local LEVELS_ABOVE = 100
local MAX_LEVEL = 10000

-- HIGH already covers raid frames on a lower strata; on HIGH or above, go by level.
local function raiseAbove(f, target)
  local strata, level = "HIGH", LEVELS_ABOVE
  local okStrata, s = pcall(target.GetFrameStrata, target)
  if okStrata and not RF.IsSecret(s) and (s == "HIGH" or ABOVE_HIGH[s]) then
    strata = s
    local okLevel, l = pcall(target.GetFrameLevel, target)
    if okLevel and not RF.IsSecret(l) and type(l) == "number" then
      level = math.min(MAX_LEVEL, l + LEVELS_ABOVE)
    end
  end
  f:SetFrameStrata(strata)
  f:SetFrameLevel(level)
end
Glow.RaiseAbove = raiseAbove -- for the glows of RoomForty_Auras

local function releaseOverlays(entry)
  for i = 1, #entry.overlays do
    local f = entry.overlays[i]
    if f.pulse then
      f.pulse:Stop()
    end
    f:Hide()
    f:ClearAllPoints()
    free[#free + 1] = f
  end
  entry.overlays = {}
end

local function attachOverlays(entry)
  releaseOverlays(entry)
  if not RF.IsWoW then
    return 0
  end
  local col = entry.color or RF.Theme.GetColor("accentCyan", "accentCyan")
  for i = 1, #entry.names do
    local unit = Glow.FindUnit(entry.names[i])
    local target = unit and Glow.FindFrame(unit)
    if target then
      local f = table.remove(free) or newOverlay()
      local ok = pcall(f.SetAllPoints, f, target)
      if ok then
        raiseAbove(f, target)
        for e = 1, 4 do
          f.edges[e]:SetColorTexture(col[1], col[2], col[3], 1)
        end
        f:Show()
        if f.pulse then
          f.pulse:Play()
        end
        entry.overlays[#entry.overlays + 1] = f
      else
        f:Hide()
        free[#free + 1] = f
      end
    end
  end
  return #entry.overlays
end

--- Glow the raid frames of `names` until `Stop(id)`. Returns how many were found.
function Glow.Start(id, names, color)
  if id == nil or type(names) ~= "table" then
    return 0
  end
  Glow.Stop(id)
  local entry = { names = names, color = color, overlays = {} }
  active[id] = entry
  return attachOverlays(entry)
end

function Glow.Stop(id)
  local entry = active[id]
  if entry then
    active[id] = nil
    releaseOverlays(entry)
  end
end

function Glow.IsActive(id)
  return active[id] ~= nil
end

--- Frames are re-sorted when the group changes: look every glowing raider up again.
function Glow.Refresh()
  for _, entry in pairs(active) do
    attachOverlays(entry)
  end
end

-- Nobody reads the group for a glow that can't show.
local function wanted()
  return RF.IsModuleEnabled("Reminders") and RF.Profile.Get("reminders.glowUnits") ~= false
end

if RF.IsWoW then
  local events = CreateFrame("Frame")
  events:RegisterEvent("GROUP_ROSTER_UPDATE")
  events:RegisterEvent("PLAYER_ENTERING_WORLD")
  local pending = false
  RF.RegisterCallback("PROFILE_CHANGED", Glow, function()
    if wanted() then
      Glow.CacheRoster()
    end
  end)
  RF.RegisterCallback("SETTING_CHANGED", Glow, function(_, key)
    if (key == "modules.Reminders.enabled" or key == "reminders.glowUnits") and wanted() then
      Glow.CacheRoster()
    end
  end)
  events:SetScript("OnEvent", function()
    lastPattern = nil -- the preferred frames may be there only now
    if not wanted() then
      roster.size = -1 -- who is who may be different when it is switched on again
      return
    end
    Glow.CacheRoster()
    if next(active) == nil or pending then
      return
    end
    -- Next frame: raid-frame addons rebind their buttons on this same event.
    pending = true
    C_Timer.After(0, function()
      pending = false
      Glow.Refresh()
    end)
  end)
end

return Glow
