-- [RoomForty_Loot] Before a pull: who can't pass by themselves? Someone without
-- the addon, or with loot off, has to press Pass by hand, or they can win a drop
-- the council gives to someone else. The loot leader's addon runs the version
-- check at a ready check and says so in chat. When all is well it says nothing.

local RF = _G.RoomForty
local Loot = RF.Loot

local Check = {}
Loot.Check = Check

local ANSWER_TIME = 6 -- seconds for the raid's answers, once we have asked
local SAY_AGAIN = 30 * 60 -- the same names again only after this long

local waiting = nil -- the check whose answers we wait for
local said, saidAt = nil, 0

--- "no answer: Bob, Cat · loot off: Dan" for rows of the version check, or nil.
function Check.Describe(rows)
  local names, order = {}, {}
  for _, r in ipairs(rows) do
    local gap = r.online and r.loot.gap
    if gap then
      if not names[gap] then
        names[gap], order[#order + 1] = {}, gap
      end
      table.insert(names[gap], r.name)
    end
  end
  if #order == 0 then return nil end
  table.sort(order)
  local parts = {}
  for i, gap in ipairs(order) do
    table.sort(names[gap])
    parts[i] = gap .. ": " .. table.concat(names[gap], ", ")
  end
  return table.concat(parts, " · ")
end

local function report(id)
  if waiting ~= id then return end
  waiting = nil
  local RC = RF.ReadyCheck
  -- Another check since, or a fight that holds the answers back: we can't tell.
  if RC.GetActiveVersionReqId() ~= id or RF.Comms.IsLockedDown() or not Loot.Running() then return end
  local text = Check.Describe((RC.BuildVersionMatrixRows(RC.GetVersionResponses(), RC.CollectCurrentRoster(), {})))
  if not text then
    said = nil
  elseif text ~= said or RF.ServerTime() - saidAt >= SAY_AGAIN then
    said, saidAt = text, RF.ServerTime()
    RF.Print("Loot: these raiders must press Pass themselves. " .. text .. ". /rf ver shows everyone.")
  end
end

function Check.Run()
  if waiting or not (type(IsInRaid) == "function" and IsInRaid()) then return end
  if not Loot.Running() or RF.Comms.IsLockedDown() then return end
  local sent
  RF.ReadyCheck.RunVersionCheck(true, function() sent = true end)
  local id = RF.ReadyCheck.GetActiveVersionReqId()
  waiting = id
  C_Timer.After(ANSWER_TIME, function()
    if sent then report(id) elseif waiting == id then waiting = nil end
  end)
end

RF.RegisterCallback("READY_CHECK_STARTED", Check, Check.Run)

return Check
