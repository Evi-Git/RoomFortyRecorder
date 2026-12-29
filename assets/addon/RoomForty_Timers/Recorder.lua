-- [RoomForty_Timers] How long each of Blizzard's boss timers was, per boss pull, saved
-- for the Toolkit (`RoomFortyDB.timerLog`, docs/AddonSync.md "Timer lengths").
-- Only numbers we can read: never which ability a timer is. Runs with the module off.

local RF = _G.RoomForty
local Timers = RF.Timers
local Recorder = {}
Timers.Recorder = Recorder

local MIN_SECONDS = 20
-- A timer this long before ENCOUNTER_START belongs to the pull.
local EARLY = 1
local MAX_PULLS, MAX_TIMERS = 40, 300
-- What the Toolkit and the server accept; they drop a whole pull for one timer outside.
local EARLIEST, LATEST, LONGEST = -5, 3700, 900
local DIFFICULTIES = { [14] = true, [15] = true, [16] = true, [17] = true }
local CAST, CANCELED, RUNNING = 1, 2, 3
-- EncounterTimelineEventState
local STATE_FINISHED, STATE_CANCELED = 2, 3

local pull = nil -- the one being recorded
local early = {} -- timers that came with no pull yet
local open = {} -- timeline id -> its timer, until it ends
local last = nil -- the last recorded pull's `{ seen, known }`

function Recorder.IsOn()
  return RF.Profile.Get("timers.collect") == true
end

local function drop()
  pull = nil
  for i = #early, 1, -1 do early[i] = nil end
  for id in pairs(open) do open[id] = nil end
end

--- The setting changed: off means nothing is kept.
function Recorder.Apply()
  if not Recorder.IsOn() then drop() end
end

function Recorder.Added(info)
  if not Recorder.IsOn() or RF.IsSecret(info) or type(info) ~= "table" then return end
  local id, duration = RF.SafeNumber(info.id), RF.SafeNumber(info.duration)
  if RF.SafeNumber(info.source) ~= 0 or not id or open[id] or not duration or duration <= 0 then return end
  local now = RF.Now()
  local timer = {
    id = id, duration = duration, came = now,
    began = now - math.max(0, duration - Timers.TimeLeft(id, duration)),
    stage = RF.EncounterBus.GetState().phase,
  }
  if pull then
    if #pull.timers >= MAX_TIMERS then return end
    pull.timers[#pull.timers + 1] = timer
  else
    while early[1] and now - early[1].came > EARLY do
      local old = table.remove(early, 1)
      if open[old.id] == old then open[old.id] = nil end
    end
    if #early >= MAX_TIMERS then return end
    early[#early + 1] = timer
  end
  open[id] = timer
end

local function close(id, how)
  id = RF.SafeNumber(id)
  local timer = id and open[id]
  if not timer then return end
  open[id] = nil
  timer.how, timer.closed = how, RF.Now()
end

function Recorder.StateChanged(id)
  id = RF.SafeNumber(id)
  local api = _G.C_EncounterTimeline
  if not id or not open[id] or type(api) ~= "table" then return end
  local ok, state = pcall(api.GetEventState, id)
  if not ok or RF.IsSecret(state) then return end
  if state == STATE_FINISHED then
    close(id, CAST)
  elseif state == STATE_CANCELED then
    close(id, CANCELED)
  end
end

function Recorder.Removed(id)
  close(id, CANCELED)
end

function Recorder.Started(state)
  pull = nil
  if not Recorder.IsOn() or not DIFFICULTIES[state.difficultyId] or (state.encounterId or 0) <= 0 then
    drop()
    return
  end
  local now = RF.Now()
  pull = {
    encounterId = state.encounterId, difficultyId = state.difficultyId,
    clock = now, startedAt = math.floor(RF.ServerTime()), timers = {},
  }
  for i = 1, #early do
    local timer = early[i]
    if now - timer.came <= EARLY and not (timer.closed and timer.closed < now) then
      pull.timers[#pull.timers + 1] = timer
    elseif open[timer.id] == timer then
      open[timer.id] = nil
    end
    early[i] = nil
  end
end

local function round(value, scale)
  return math.floor(value * scale + 0.5) / scale
end

-- `{ at, duration, ended, how }` as it is saved, or nil for one nobody would accept.
local function entry(timer, clock, now)
  local how, ended = timer.how, timer.closed
  -- What Blizzard closes on the frame the fight ends was still running.
  if not how or ended >= now then how, ended = RUNNING, now end
  local at, duration = round(timer.began - clock, 100), round(timer.duration, 100)
  ended = round(ended - clock, 100)
  if at < EARLIEST or at > LATEST or ended < EARLIEST or ended > LATEST or duration <= 0 or duration > LONGEST then
    return nil
  end
  return { at, duration, ended, how }
end

local function build()
  if type(GetBuildInfo) ~= "function" then return "" end
  local version, number = GetBuildInfo()
  return RF.SafeString(version, "") .. "." .. RF.SafeString(number, "")
end

-- The saved list. A broken or foreign table is replaced.
local function saved()
  local db = RF.Profile.GetDB()
  local log = db.timerLog
  if type(log) ~= "table" or log.v ~= 1 or type(log.pulls) ~= "table" then
    log = { v = 1, pulls = {} }
    db.timerLog = log
  end
  local kept = {}
  for _, p in ipairs(log.pulls) do
    if type(p) == "table" and type(p.timers) == "table" then kept[#kept + 1] = p end
  end
  log.pulls = kept
  return kept
end

--- How many pulls wait for the Toolkit.
function Recorder.Count()
  local log = RF.Profile.GetDB().timerLog
  return type(log) == "table" and type(log.pulls) == "table" and #log.pulls or 0
end

function Recorder.LastPull()
  return last
end

function Recorder.Ended(info)
  local done = pull
  drop()
  if not done or not info.wasActive then return end
  local now = RF.Now()
  local seconds = now - done.clock
  if seconds < MIN_SECONDS or #done.timers == 0 then return end
  local timers, known = {}, 0
  for i = 1, #done.timers do
    local timer = done.timers[i]
    local row = entry(timer, done.clock, now)
    timers[#timers + 1] = row
    local learned = Timers.Learned
    if row and RF.Profile.Get("timers.useLearned")
      and learned.Find(done.encounterId, done.difficultyId, timer.stage, timer.duration) then
      known = known + 1
    end
  end
  if #timers == 0 then return end
  last = { seen = #timers, known = known }
  local pulls = saved()
  pulls[#pulls + 1] = {
    id = done.encounterId .. "-" .. done.difficultyId .. "-" .. done.startedAt,
    encounterId = done.encounterId, difficultyId = done.difficultyId, startedAt = done.startedAt,
    seconds = round(seconds, 10), kill = info.success == true, build = build(),
    bossMod = Timers.HasBossMod(), timers = timers,
  }
  while #pulls > MAX_PULLS do table.remove(pulls, 1) end
end

function Recorder.ResetForTests()
  drop()
  last = nil
end

RF.RegisterCallback("ENCOUNTER_STARTED", Recorder, function(_, state) Recorder.Started(state) end)
RF.RegisterCallback("ENCOUNTER_ENDED", Recorder, function(_, info) Recorder.Ended(info) end)
-- After a /reload in a fight the start is unknown: this pull is not recorded.
RF.RegisterCallback("ENCOUNTER_RECOVERED", Recorder, drop)
-- The timers that started the phase belong to it.
RF.RegisterCallback("PHASE_CHANGED", Recorder, function(_, stage, startedAt)
  for i = 1, pull and #pull.timers or 0 do
    if pull.timers[i].came >= (startedAt or 0) then pull.timers[i].stage = stage end
  end
end)
