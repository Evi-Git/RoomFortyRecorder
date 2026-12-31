-- [RoomForty_Auras] Who my co-tank is.

local RF = _G.RoomForty
local Units = {}
RF.Auras.Units = Units

local function same(a, b)
  if not b then return false end
  if a.name and b.name then return a.name == b.name end
  return a.unit == b.unit
end

--- The other tank to show, or nil. `group` is a list of { unit, name, role, dead },
--- with `role` false when the game hides it; `me` is my unit in it; `had` is the
--- one shown until now. Pure.
function Units.CoTank(group, me, had)
  local mine, old
  for _, member in ipairs(group) do
    if member.unit == me then
      mine = member
    elseif same(member, had) then
      old = member
    end
  end
  if not mine then return nil end
  if mine.role == false then return old end
  if mine.role ~= "TANK" then return nil end
  if old and old.role == false then return old end
  local first, alive, unsure
  for _, member in ipairs(group) do
    if member ~= mine then
      if member.role == "TANK" then
        first = first or member
        if not member.dead then alive = alive or member end
      elseif member.role == false then
        unsure = true
      end
    end
  end
  if old and old.role == "TANK" and (not old.dead or not alive) then return old end
  return alive or first or (unsure and old) or nil
end

-- A game call's answer, or `fallback` when it fails or is hidden.
local function ask(fn, fallback, ...)
  if type(fn) ~= "function" then return fallback end
  local ok, value = pcall(fn, ...)
  if not ok or RF.IsSecret(value) or value == nil then return fallback end
  return value
end

--- The raid as `CoTank` takes it, and my unit in it. Nothing outside a raid group.
function Units.ReadRaid()
  local group, me = {}, nil
  if not ask(IsInRaid, false) then return group, me end
  -- Not a tank: nothing more to read. A hidden role (false) reads on.
  local mine = ask(UnitGroupRolesAssigned, false, "player")
  if mine and mine ~= "TANK" then return group, me end
  for i = 1, ask(GetNumGroupMembers, 0) do
    local unit = "raid" .. i
    local name, realm
    if type(UnitName) == "function" then
      local ok, a, b = pcall(UnitName, unit)
      if ok and not RF.IsSecret(a) and not RF.IsSecret(b) then name, realm = a, b end
    end
    if name and realm and realm ~= "" then name = name .. "-" .. realm end
    group[#group + 1] = {
      unit = unit, name = name,
      role = ask(UnitGroupRolesAssigned, false, unit),
      dead = ask(UnitIsDeadOrGhost, false, unit) == true,
    }
    if ask(UnitIsUnit, false, unit, "player") == true then me = unit end
  end
  return group, me
end
