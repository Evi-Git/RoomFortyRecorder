-- [RoomForty_Loot] Before a pull: who can't pass by themselves? Someone without
-- the addon, or with loot off, has to press Pass by hand, or they can win a drop
-- the council gives to someone else. The loot leader's addon runs the version
-- check at a ready check and says so in chat. When all is well it says nothing.

local RF = _G.RoomForty
local Loot = RF.Loot

local Check = {}
Loot.Check = Check

local ANSWER_TIME = 6 -- seconds for the raid's answers, once our question is out
local SEND_TIME = 12 -- seconds for the question to get out (the game may throttle us)
local SAY_AGAIN = 30 * 60 -- the same names again only after this long

local waiting = nil -- the check whose answers we wait for
local said, saidAt = nil, 0

--- "no answer: Bob, Cat · loot off: Dan" for rows of the version check, or nil.
function Check.Describe(rows)
  local names, order = {}, {}
  for _, r in ipairs(rows) do
    -- Someone who answered and left the raid can't roll any more.
    local gap = r.inRoster and r.online and r.loot.gap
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
    RF.Print("Loot: these raiders must press Pass themselves. " .. text .. ". /tk ver shows everyone.")
  end
end

function Check.Run()
  if waiting or not (C_Timer and C_Timer.After) then return end
  if not Loot.InRaid() or not Loot.Running() or not Loot.IsGuildRaid() then return end
  local other = Loot.OtherCouncil()
  if other then RF.PrintError(other) end
  if RF.Comms.IsLockedDown() then return end
  local id, sent = nil, false
  local function listen()
    C_Timer.After(ANSWER_TIME, function() report(id) end)
  end
  RF.ReadyCheck.RunVersionCheck(true, function()
    sent = true
    if id then listen() end -- it had to wait; else it left at once, see below
  end)
  id = RF.ReadyCheck.GetActiveVersionReqId()
  waiting = id
  if sent then listen() end
  C_Timer.After(SEND_TIME, function()
    if not sent and waiting == id then waiting = nil end
  end)
end

RF.RegisterCallback("READY_CHECK_STARTED", Check, Check.Run)

return Check
