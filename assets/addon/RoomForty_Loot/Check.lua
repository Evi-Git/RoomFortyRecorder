-- [RoomForty_Loot] Before a pull: who can't pass by themselves? Someone without
-- the addon, or with loot off, has to press Pass by hand, or they can win a drop
-- the council gives to someone else. The loot leader's addon runs the version
-- check at a ready check and says so in chat. When all is well it says nothing.
-- Also: which bosses here the leader already killed this week, as the game may give
-- them no roll there.

local RF = _G.RoomForty
local Loot = RF.Loot

local Check = {}
Loot.Check = Check

local ANSWER_TIME = 6 -- seconds for the raid's answers, once our question is out
local SEND_TIME = 12 -- seconds for the question to get out (the game may throttle us)
local SAY_AGAIN = 30 * 60 -- the same names again only after this long

local MAX_BOSSES = 40
local MYTHIC = 16 -- you only get into the raid you are saved to: what you killed is dead there

local waiting = nil -- the check whose answers we wait for
local said, saidAt = nil, 0
local saidSaved = nil -- the bosses we last warned of

-- ---- Bosses the leader has killed before --------------------------------------

local function number(v)
  return not RF.IsSecret(v) and type(v) == "number" and v or nil
end

-- The raid we are in: its journal id, map and difficulty as the game numbers it.
local function here()
  local journal = C_EncounterJournal
  if type(GetInstanceInfo) ~= "function" or type(journal) ~= "table"
    or type(journal.GetInstanceForGameMap) ~= "function" then
    return nil
  end
  local ok, _, kind, difficulty, _, _, _, _, map = pcall(GetInstanceInfo)
  difficulty, map = number(difficulty), number(map)
  if not ok or RF.IsSecret(kind) or kind ~= "raid" or not difficulty or not map then return nil end
  local found, instanceId = pcall(journal.GetInstanceForGameMap, map)
  instanceId = found and number(instanceId) or 0 -- 0: the journal doesn't have this raid
  return instanceId > 0 and instanceId or nil, map, difficulty
end

--- `{ { id, name } }`: bosses of this raid this character killed this week on this
--- difficulty, those of tonight not counted. Nil when the game doesn't say: outside the
--- raid, or before it has read our lockouts.
function Loot.SavedBosses()
  local locks = C_RaidLocks
  if not Loot.locksKnown or not Loot.InRaid() or type(locks) ~= "table"
    or type(locks.IsEncounterComplete) ~= "function" or type(EJ_GetEncounterInfoByIndex) ~= "function" then
    return nil
  end
  local instanceId, map, difficulty = here()
  local out, known = {}, 0
  for i = 1, instanceId and MAX_BOSSES or 0 do
    -- The 7th return is the id ENCOUNTER_START uses.
    local ok, name, _, _, _, _, _, id = pcall(EJ_GetEncounterInfoByIndex, i, instanceId)
    if not ok or RF.IsSecret(name) or type(name) ~= "string" then break end
    id = number(id)
    local asked, done = false, nil
    if id then asked, done = pcall(locks.IsEncounterComplete, map, id, difficulty) end
    if not asked or RF.IsSecret(done) then return nil end
    known = known + 1
    if done == true and not (Loot.Rolls and Loot.Rolls.DiedHere(id, RF.RaidDifficulty(difficulty))) then
      out[#out + 1] = { id = id, name = name }
    end
  end
  if known == 0 then return nil end
  return out, difficulty
end

--- What the loot leader should know about them before a pull, or nil.
function Check.SavedText()
  local bosses, difficulty = Loot.SavedBosses()
  if not bosses or #bosses == 0 or difficulty == MYTHIC then return nil end
  local names = {}
  for i, boss in ipairs(bosses) do names[i] = boss.name end
  local one = #names == 1
  return "You already killed " .. table.concat(names, ", ") .. " this week. If this raid kills "
    .. (one and "it" or "one of them") .. " again, you may get no roll on the loot, and raiders are told to roll for themselves. "
    .. "Give the raid lead to a council member who hasn't killed it, or use Hand over in /tk loot council."
end

local function warnSaved()
  local text = Check.SavedText()
  if text and text ~= saidSaved then RF.PrintError("Loot: " .. text) end
  saidSaved = text
end

-- ---- Who can't pass ------------------------------------------------------------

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

local function weRoll()
  return Loot.InRaid() and Loot.Running() and (Loot.IsGuildRaid())
end

function Check.Run()
  if waiting or not (C_Timer and C_Timer.After) then return end
  if not weRoll() then return end
  local other = Loot.OtherCouncil()
  if other then RF.PrintError(other) end
  warnSaved()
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
-- For a raid that pulls without a ready check.
RF.RegisterCallback("PULL_STARTED", Check, function()
  if weRoll() then warnSaved() end
  Loot.TellRun() -- the difficulty may have changed since
end)

return Check
