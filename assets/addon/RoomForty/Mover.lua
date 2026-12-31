-- [RoomForty] Where our displays stand on the screen: each registers an anchor with a
-- default position, and Move on screen (Preview.lua) or dragging a window saves another
-- one in the profile. Also switches the profile with your spec
-- (`core.specProfileSync`).

local RF = _G.RoomForty
local Mover = {}
RF.Mover = Mover

local anchors = {}
local anchorOrder = {}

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

-- One rect and corner per reminder display, for the live one (Display.lua) and its
-- sample (Preview.lua), so both stand in the same pixels.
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
    default = defaultAnchor,
    savePoint = opts.savePoint or (rect and rect.savePoint) or "CENTER",
    combatProtected = opts.combatProtected == true,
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

if RF.IsWoW then
  RF.RegisterCallback("PROFILE_CHANGED", Mover, function()
    Mover.ApplyAllAnchors()
  end)
  local frame = CreateFrame("Frame")
  frame:RegisterEvent("ACTIVE_PLAYER_SPECIALIZATION_CHANGED")
  frame:RegisterEvent("PLAYER_LOGIN")
  frame:SetScript("OnEvent", function()
    if RF.Profile and RF.Profile.Get("core.specProfileSync") then
      local specId = RF.GetSpecInfo()
      local db = RF.Profile.GetDB()
      local mapped = specId and db.specProfiles and db.specProfiles[specId]
      if mapped and mapped ~= RF.Profile.GetActiveProfileName() then
        RF.Profile.SelectProfile(mapped)
      end
    end
  end)
end

return Mover
