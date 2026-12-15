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
  { "Vd%dH%d", 5, 40 }, -- VuhDo
  { "Grid2LayoutHeader%dUnitButton%d", 8, 40 }, -- Grid2
  { "ElvUF_Raid1Group%dUnitButton%d", 8, 5 }, -- ElvUI
  { "ElvUF_Raid2Group%dUnitButton%d", 8, 5 },
  { "ElvUF_Raid3Group%dUnitButton%d", 8, 5 },
  { "ElvUF_PartyGroup%dUnitButton%d", 1, 5 },
  { "CompactRaidGroup%dMember%d", 8, 5 }, -- Blizzard
  { "CompactRaidFrame%d", 40 },
  { "CompactPartyFrameMember%d", 5 },
}

local frameNames = nil
local active = {} -- id -> { names, color, overlays = { frame, ... } }
local free = {}

local function allFrameNames()
  if frameNames then
    return frameNames
  end
  frameNames = {}
  for p = 1, #FRAME_PATTERNS do
    local pat = FRAME_PATTERNS[p]
    for a = 1, pat[2] do
      if pat[3] then
        for b = 1, pat[3] do
          frameNames[#frameNames + 1] = string.format(pat[1], a, b)
        end
      else
        frameNames[#frameNames + 1] = string.format(pat[1], a)
      end
    end
  end
  return frameNames
end

--- Group unit token for a raider name (`Name` or `Name-Realm`), or nil.
function Glow.FindUnit(name)
  if type(name) ~= "string" or type(UnitName) ~= "function" then
    return nil
  end
  local wanted = RF.AddonKey(name)
  local wantsRealm = string.find(name, "-", 1, true) ~= nil
  if wanted == "" then
    return nil
  end
  local function matches(unit)
    local n, realm = UnitName(unit)
    if not n or RF.IsSecret(n) or RF.IsSecret(realm) then
      return false
    end
    if not wantsRealm then
      return RF.AddonKey(n, "") == wanted
    end
    if (realm == nil or realm == "") and type(GetNormalizedRealmName) == "function" then
      realm = GetNormalizedRealmName()
    end
    return RF.AddonKey(n, realm) == wanted
  end
  local inRaid = type(IsInRaid) == "function" and IsInRaid()
  if inRaid then
    for i = 1, GetNumGroupMembers() do
      local unit = "raid" .. tostring(i)
      if matches(unit) then
        return unit
      end
    end
    return nil
  end
  if matches("player") then
    return "player"
  end
  for i = 1, 4 do
    local unit = "party" .. tostring(i)
    if matches(unit) then
      return unit
    end
  end
  return nil
end

local function usable(frame)
  if type(frame) ~= "table" then
    return false
  end
  if type(frame.IsForbidden) == "function" and frame:IsForbidden() then
    return false
  end
  local ok, shown = pcall(function()
    return frame:IsVisible()
  end)
  return ok and not RF.IsSecret(shown) and shown == true
end

local function frameUnit(frame)
  local unit = frame.unit
  if unit == nil and type(frame.GetAttribute) == "function" then
    local ok, attr = pcall(frame.GetAttribute, frame, "unit")
    unit = ok and attr or nil
  end
  if RF.IsSecret(unit) then
    return nil
  end
  return unit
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
  local names = allFrameNames()
  for i = 1, #names do
    local frame = _G[names[i]]
    if frame and usable(frame) and frameUnit(frame) == unit then
      return frame
    end
  end
  return nil
end

local function newOverlay()
  local f = CreateFrame("Frame", nil, UIParent)
  f:SetFrameStrata("HIGH")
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

if RF.IsWoW then
  local events = CreateFrame("Frame")
  events:RegisterEvent("GROUP_ROSTER_UPDATE")
  events:SetScript("OnEvent", function()
    if next(active) ~= nil then
      Glow.Refresh()
    end
  end)
end

return Glow
