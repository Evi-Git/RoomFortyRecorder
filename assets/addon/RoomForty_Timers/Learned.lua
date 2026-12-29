-- [RoomForty_Timers] What the guild server learned (Data.lua `timerLengths`): which
-- ability a timer of some length is, and which timers together start a phase.
-- Only `sure` rows count. A missing or broken table knows nothing.

local RF = _G.RoomForty
local Timers = RF.Timers
local Learned = {}
Timers.Learned = Learned

local TOLERANCE = 0.06 + 1e-9
-- Timers this close together arrived as one batch.
local BATCH = 0.3

local function all()
  local data = RF.GetData()
  local lengths = data and data.timerLengths
  return type(lengths) == "table" and lengths or nil
end

local function rows(encounterId, difficultyId, field)
  local bosses = all()
  local boss = bosses and bosses[tostring(encounterId) .. "-" .. tostring(difficultyId)]
  local list = type(boss) == "table" and boss[field]
  return type(list) == "table" and list or nil
end

-- `{ duration, spellId, stage, seen, right, sure }`
local function lengthRow(row)
  if type(row) ~= "table" then return false end
  for i = 1, 6 do
    if type(row[i]) ~= "number" then return false end
  end
  return row[6] == 1
end

-- `{ stage, { durations }, seen, sure }`
local function phaseRow(row)
  if type(row) ~= "table" or type(row[1]) ~= "number" or type(row[2]) ~= "table"
    or type(row[3]) ~= "number" or row[4] ~= 1 or #row[2] == 0 then
    return false
  end
  for i = 1, #row[2] do
    if type(row[2][i]) ~= "number" then return false end
  end
  return true
end

--- The spell a timer of this length is in this phase, or nil.
function Learned.Find(encounterId, difficultyId, stage, duration)
  local list = rows(encounterId, difficultyId, "lengths")
  if not list or type(duration) ~= "number" then return nil end
  local here, any, hereClash, anyClash = nil, nil, false, false
  for i = 1, #list do
    local row = list[i]
    if lengthRow(row) and math.abs(row[1] - duration) <= TOLERANCE then
      local spellId = row[2]
      if row[3] == stage then
        hereClash = hereClash or (here ~= nil and here ~= spellId)
        here = spellId
      elseif row[3] == 0 then
        anyClash = anyClash or (any ~= nil and any ~= spellId)
        any = spellId
      end
    end
  end
  -- This phase's rows beat the any-phase ones, also when they disagree.
  if here then
    if hereClash then return nil end
    return here
  end
  if anyClash then return nil end
  return any
end

local used = {}

-- Every wanted length has its own timer in the batch.
local function allIn(wanted, durations)
  for i = #used, 1, -1 do used[i] = nil end
  for i = 1, #durations do used[i] = false end
  for i = 1, #wanted do
    local found = false
    for j = 1, #durations do
      if not used[j] and math.abs(wanted[i] - durations[j]) <= TOLERANCE then
        used[j], found = true, true
        break
      end
    end
    if not found then return false end
  end
  return true
end

--- The phase that this batch of timers starts: the lowest one after `currentStage`.
function Learned.PhaseFor(encounterId, difficultyId, currentStage, durations)
  local list = rows(encounterId, difficultyId, "phases")
  if not list then return nil end
  local best = nil
  for i = 1, #list do
    local row = list[i]
    if phaseRow(row) and row[1] > currentStage and (not best or row[1] < best) and allIn(row[2], durations) then
      best = row[1]
    end
  end
  return best
end

-- Phases come from here only with the setting on and no BigWigs or DBM loaded. One of
-- those may report a moment after us, and its first stage is counted from the phase
-- we would have set.
local function setsPhases()
  return RF.Profile.Get("timers.useLearned") == true and not Timers.HasBossMod()
end

--- The lowest phase after `stage` whose start we know and would follow, or nil.
function Learned.NextPhase(encounterId, difficultyId, stage)
  if not setsPhases() then return nil end
  local list = rows(encounterId, difficultyId, "phases")
  local best = nil
  for i = 1, list and #list or 0 do
    local row = list[i]
    if phaseRow(row) and row[1] > stage and (not best or row[1] < best) then best = row[1] end
  end
  return best
end

--- True when phase starts were learned for any boss: then we listen, module off or not.
function Learned.ListensForPhases()
  local bosses = setsPhases() and all()
  if not bosses then return false end
  for _, boss in pairs(bosses) do
    local list = type(boss) == "table" and boss.phases
    for i = 1, type(list) == "table" and #list or 0 do
      if phaseRow(list[i]) then return true end
    end
  end
  return false
end

--- For `/tk timers check`: `{ { key, lengths, phases } }`, sure rows only.
function Learned.Summary()
  local out = {}
  for key, boss in pairs(all() or {}) do
    if type(boss) == "table" then
      local lengths, phases = 0, 0
      for _, row in ipairs(type(boss.lengths) == "table" and boss.lengths or {}) do
        if lengthRow(row) then lengths = lengths + 1 end
      end
      for _, row in ipairs(type(boss.phases) == "table" and boss.phases or {}) do
        if phaseRow(row) then phases = phases + 1 end
      end
      out[#out + 1] = { key = tostring(key), lengths = lengths, phases = phases }
    end
  end
  table.sort(out, function(a, b) return a.key < b.key end)
  return out
end

-- ---- Phase starts, from the timers as they arrive ----------------------------

local batch = {} -- lengths of the timers that just came
local came = 0
local frame = nil

local function drop()
  for i = #batch, 1, -1 do batch[i] = nil end
  if frame then frame:Hide() end
end

local function resolve()
  local state = RF.EncounterBus.GetState()
  local stage = state.inEncounter and state.encounterId and setsPhases()
    and Learned.PhaseFor(state.encounterId, state.difficultyId, state.realPhase, batch)
  drop()
  if stage then RF.EncounterBus.SetPhase(stage, "timers", came) end
end

local function onUpdate()
  if batch[1] and RF.Now() - came >= BATCH then resolve() end
end

--- A timer arrived. Only reads its source and length.
function Learned.Arrived(info)
  if RF.IsSecret(info) or type(info) ~= "table" then return end
  local state = RF.EncounterBus and RF.EncounterBus.GetState()
  if not (state and state.inEncounter and state.encounterId) then return end
  local id, duration = RF.SafeNumber(info.id), RF.SafeNumber(info.duration)
  if RF.SafeNumber(info.source) ~= 0 or not id or not duration then return end
  if not Learned.NextPhase(state.encounterId, state.difficultyId, state.realPhase) then return end
  -- One that was already running says nothing about now.
  if duration - Timers.TimeLeft(id, duration) >= 0.5 then return end
  if batch[1] and RF.Now() - came > BATCH then resolve() end
  if not batch[1] then came = RF.Now() end
  batch[#batch + 1] = duration
  if not frame then
    if type(CreateFrame) ~= "function" then return end
    frame = CreateFrame("Frame")
    frame:SetScript("OnUpdate", onUpdate)
  end
  frame:Show()
end

RF.RegisterCallback("ENCOUNTER_STARTED", Learned, drop)
RF.RegisterCallback("ENCOUNTER_ENDED", Learned, drop)
