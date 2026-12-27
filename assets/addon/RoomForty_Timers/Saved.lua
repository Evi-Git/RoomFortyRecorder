-- [RoomForty_Timers] What a saved boss timeline (Data.lua `bossTimelines`) says.
-- Pure functions: no frames, no game calls.

local RF = _G.RoomForty
local Timers = RF.Timers
local Saved = {}
Timers.Saved = Saved

-- A success this soon after its cast start is the same cast.
local SAME_CAST = 15
-- A guess needs one ability this close, and no other one near.
local HIT, CLEAR = 1.5, 3

local function byTime(a, b)
  if a.t ~= b.t then return a.t < b.t end
  return a.start and not b.start
end

--- `{ ids, byId = { [spellId] = { name, casts = { { t, phase } } } }, phaseAt }`,
--- or nil for a missing or broken timeline.
function Saved.Index(timeline)
  if type(timeline) ~= "table" or type(timeline.casts) ~= "table" then return nil end
  local casts = {}
  for _, c in ipairs(timeline.casts) do
    if type(c) == "table" and type(c[1]) == "number" and type(c[2]) == "number" then
      casts[#casts + 1] = { t = c[1], spellId = c[2], start = c[3] == 1 }
    end
  end
  if #casts == 0 then return nil end
  table.sort(casts, byTime)

  local index = { ids = {}, byId = {}, phaseAt = { [1] = 0 } }
  local phases = {}
  if type(timeline.phases) == "table" then
    -- Keyed as the clock counts (an intermission is 2.5), not by `n`.
    if RF.EncounterBus then RF.EncounterBus.NumberPhases(timeline.phases) end
    for _, p in ipairs(timeline.phases) do
      if type(p) == "table" and type(p.n) == "number" and type(p.t) == "number" then
        phases[#phases + 1] = p
        index.phaseAt[p.stage or p.n] = p.t
      end
    end
  end
  local abilities = type(timeline.abilities) == "table" and timeline.abilities or {}
  local open = {}
  for _, c in ipairs(casts) do
    local id = c.spellId
    local started = open[id]
    open[id] = c.start and c.t or nil
    if c.start or not started or c.t - started > SAME_CAST then
      local ability = index.byId[id]
      if not ability then
        local known = abilities[id] or abilities[tostring(id)]
        ability = { name = type(known) == "table" and type(known.name) == "string" and known.name or nil, casts = {} }
        index.byId[id] = ability
        index.ids[#index.ids + 1] = id
      end
      local phase, latest = 1, -1
      for _, p in ipairs(phases) do
        if p.t <= c.t and p.t > latest then phase, latest = p.stage or p.n, p.t end
      end
      ability.casts[#ability.casts + 1] = { t = c.t, phase = phase }
    end
  end
  table.sort(index.ids)
  return index
end

--- When `spellId` is next expected, in seconds from the pull, or nil. `clock` is
--- `{ phase, startedAt (seconds from the pull), bossMod }` for the running fight.
function Saved.Next(index, spellId, elapsed, clock)
  local ability = index.byId[spellId]
  if not ability then return nil end
  for _, c in ipairs(ability.casts) do
    local at = nil
    if c.phase == clock.phase then
      at = clock.startedAt + (c.t - (index.phaseAt[c.phase] or 0))
    elseif c.phase > clock.phase and not clock.bossMod then
      -- With a boss mod telling us the phases, a phase not begun has no time yet.
      at = c.t
    end
    if at and at > elapsed then return at end
  end
  return nil
end

-- The one ability expected at `at`, and its cast nobody has taken yet.
local function match(index, at, used)
  local spellId, cast, distance = nil, nil, nil
  for _, id in ipairs(index.ids) do
    for _, c in ipairs(index.byId[id].casts) do
      local off = math.abs(c.t - at)
      if off <= CLEAR then
        if spellId and spellId ~= id then return nil end
        spellId = id
        if off <= HIT and not used[c] and (not distance or off < distance) then
          cast, distance = c, off
        end
      end
    end
  end
  if cast then
    used[cast] = true
    return spellId
  end
  return nil
end

--- Which abilities a batch of timers that arrived together are: one spell id per
--- duration, or nil when any one of them is unclear.
function Saved.Guess(index, phaseSavedStart, phaseElapsed, durations)
  local ids, used = {}, {}
  for i = 1, #durations do
    ids[i] = match(index, phaseSavedStart + phaseElapsed + durations[i], used)
    if not ids[i] then return nil end
  end
  return ids
end
