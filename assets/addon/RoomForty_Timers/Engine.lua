-- [RoomForty_Timers] The running timers. Blizzard's encounter timeline first; saved
-- times only when it sends nothing; plus the pull timer and the test's made-up ones.
--
-- A record is plain fields, except `sealed` (only Sealed.lua opens it). The tick runs
-- 20 times a second for a whole pull: no tables, strings or closures in it.

local RF = _G.RoomForty
local Timers = RF.Timers
local Engine = {}
Timers.Engine = Engine

local TICK = 0.05
local ESTIMATE_AFTER = 3
-- Timers that arrive just before ENCOUNTER_START wait this long for it.
local START_WAIT = 1
local SAME_PULL = 1
local WARNING_SOUND_GAP = 0.5
-- EncounterTimelineEventState
local STATE_ACTIVE, STATE_PAUSED, STATE_FINISHED, STATE_CANCELED = 0, 1, 2, 3
-- EncounterEventSoundTrigger
local SOUND_CAST, SOUND_SOON = 1, 2

local records = {} -- key -> record
local list = {} -- the same, soonest first
local batch = {} -- boss timers waiting to be guessed
local ending = {} -- closed by Blizzard, announced on the next tick
local soonNow, queuedNow, expired = {}, {}, {}
local sequence = 0
local lastWarningSound = nil
local ticker = nil

local fight = { sawBoss = false, guessStopped = false, estimating = false, estimateAt = nil }
local lastPull = nil -- what `/tk timers check` tells about the last boss pull

local function setting(key)
  return RF.Profile.Get(key)
end

-- One plain answer from C_EncounterTimeline, or nil.
local function query(name, arg)
  local api = _G.C_EncounterTimeline
  local fn = type(api) == "table" and api[name]
  if type(fn) ~= "function" then return nil end
  local ok, value = pcall(fn, arg)
  if ok and not RF.IsSecret(value) then return value end
  return nil
end

local function encounter()
  local state = RF.EncounterBus and RF.EncounterBus.GetState()
  if state and state.inEncounter then return state end
  return nil
end

-- ---- The list ---------------------------------------------------------------

local function sooner(a, b)
  if a.remaining ~= b.remaining then return a.remaining < b.remaining end
  return a.seq < b.seq
end

-- In place, so sorting every tick costs nothing.
local function sort()
  for i = 2, #list do
    local rec, j = list[i], i - 1
    while j >= 1 and sooner(rec, list[j]) do
      list[j + 1] = list[j]
      j = j - 1
    end
    list[j + 1] = rec
  end
end

-- Estimates whose casts are all past wait for the next phase, which wakes us.
local function idle()
  return #list == 0 and #batch == 0 and not fight.estimateAt
    and not (Timers.Test and Timers.Test.IsRunning())
end

local function onUpdate(self, elapsed)
  self.waited = (self.waited or 0) + (elapsed or 0)
  if self.waited < TICK then return end
  self.waited = 0
  Engine.Tick()
end

function Engine.Wake()
  if not ticker then
    if type(CreateFrame) ~= "function" then return end
    ticker = CreateFrame("Frame")
    ticker:Hide()
    ticker:SetScript("OnUpdate", onUpdate)
  end
  ticker:Show()
end

local function sleepIfIdle()
  if ticker and idle() then ticker:Hide() end
end

local function add(rec)
  sequence = sequence + 1
  rec.seq = sequence
  records[rec.key] = rec
  list[#list + 1] = rec
  sort()
  Engine.Wake()
  RF.FireCallback("TIMERS_STARTED", rec)
end

local function alive(rec)
  return records[rec.key] == rec
end

local function playSound(name)
  local clip = RF.Sounds and RF.Sounds.VoiceClip(name)
  if clip then
    RF.Audio.Speak(clip.text, { module = "Timers", clip = clip })
    return
  end
  local file, isKit = RF.Theme.FetchSound(name)
  if file then RF.Audio.PlayFile(file, "Timers", isKit) end
end

-- Blizzard plays what Native gave it; the rest is ours to play. Never both.
local function cue(rec, field, trigger)
  if rec.kind == "test" then
    if field == "soundSoon" and rec.soonSound then playSound(rec.soonSound) end
    return
  end
  if rec.kind ~= "boss" or not rec.ability then return end
  local name = Timers.Choices.Get(fight.encounterId, rec.ability)[field]
  if name and not (Timers.Native and Timers.Native.IsBound(rec.ability, trigger)) then
    playSound(name)
  end
end

local function finishRecord(rec, reason)
  if not alive(rec) then return end
  records[rec.key] = nil
  for i = #list, 1, -1 do
    if list[i] == rec then table.remove(list, i) end
  end
  if rec.kind == "boss" and fight.stats then
    if reason == "cast" then
      fight.stats.finished = fight.stats.finished + 1
      fight.stats.lateMax = math.max(fight.stats.lateMax, rec.late or 0)
    elseif reason == "canceled" then
      fight.stats.canceled = fight.stats.canceled + 1
    end
  end
  if reason == "cast" then cue(rec, "soundCast", SOUND_CAST) end
  RF.FireCallback("TIMERS_ENDED", rec, reason)
end

local function endKind(kind, reason)
  for i = #list, 1, -1 do
    local rec = list[i]
    if rec and (not kind or rec.kind == kind) then finishRecord(rec, reason) end
  end
end

function Engine.List()
  return list
end

function Engine.Get(key)
  return records[key]
end

function Engine.EndKind(kind, reason)
  endKind(kind, reason)
  sleepIfIdle()
end

-- ---- Abilities: saved times and guesses -------------------------------------

local function savedIndex(state)
  if not state.encounterId then return nil end
  local key = state.encounterId .. "-" .. (state.difficultyId or 0)
  if fight.indexKey ~= key then
    local data = RF.GetData()
    local all = data and data.bossTimelines
    fight.indexKey = key
    fight.encounterId = state.encounterId
    fight.index = type(all) == "table" and Timers.Saved.Index(all[key]) or nil
    -- With Reminders off, nobody else tells the bus how this boss's phases go.
    if fight.index and not state.savedPhases then
      RF.EncounterBus.SetSavedPhases(all[key].phases)
    end
  end
  return fight.index
end

local function abilityName(spellId)
  local saved = fight.index and fight.index.byId[spellId]
  return Timers.Choices.Get(fight.encounterId, spellId).name or (saved and saved.name)
end

local function applyGuess(rec)
  if rec.kind ~= "boss" then return false end
  local ability, label = nil, nil
  if rec.guess and setting(rec.learned and "timers.useLearned" or "timers.useGuesses") then
    ability, label = rec.guess, abilityName(rec.guess)
  end
  if rec.ability == ability and rec.label == label then return false end
  rec.ability, rec.label = ability, label
  return true
end

-- What the server learned about a timer of this length, in the phase we are in.
local function learn(rec)
  local state = encounter()
  if not state or not state.encounterId then return false end
  savedIndex(state) -- names and our own choices go by this boss
  local spellId = setting("timers.useLearned")
    and Timers.Learned.Find(state.encounterId, state.difficultyId, state.phase, rec.duration) or nil
  if not spellId and not rec.learned then return false end
  local known = (spellId and 1 or 0) - (rec.learned and 1 or 0)
  if fight.stats then fight.stats.known = fight.stats.known + known end
  rec.guess, rec.learned = spellId, spellId and true or nil
  return applyGuess(rec)
end

local function dropBatch(counted)
  if counted and fight.stats then
    for i = 1, #batch do
      if not batch[i].learned then fight.stats.unguessed = fight.stats.unguessed + 1 end
    end
  end
  for i = #batch, 1, -1 do batch[i] = nil end
end

local function guessBatch(now)
  local state = encounter()
  if not state then
    if now - batch[1].addedAt >= START_WAIT then dropBatch(false) end
    return
  end
  local index = savedIndex(state)
  local phaseStart = index and index.phaseAt[state.phase]
  if fight.guessStopped or not phaseStart then
    dropBatch(true)
    return
  end
  local durations = {}
  for i = 1, #batch do durations[i] = batch[i].duration end
  local ids = Timers.Saved.Guess(index, phaseStart, math.max(0, batch[1].addedAt - state.phaseStartedAt), durations)
  if not ids then
    fight.guessStopped = true
    dropBatch(true)
    return
  end
  for i = 1, #batch do
    local rec = batch[i]
    if not rec.learned then rec.guess = ids[i] end
    if fight.stats and not rec.learned then
      fight.stats.guessed = fight.stats.guessed + 1
      fight.stats.guesses[#fight.stats.guesses + 1] = {
        at = math.max(0, rec.addedAt - state.startedAt) + rec.duration,
        name = abilityName(ids[i]) or tostring(ids[i]),
      }
    end
    if alive(rec) and applyGuess(rec) then RF.FireCallback("TIMERS_UPDATED", rec) end
  end
  dropBatch(false)
end

-- One estimate per ability, for its next cast.
local function estimate(spellId, now)
  local state = encounter()
  local index = state and savedIndex(state)
  if not index then return end
  local clock = {
    phase = state.phase,
    startedAt = state.phaseStartedAt - state.startedAt,
    bossMod = state.phaseSource == "bigwigs" or state.phaseSource == "dbm",
  }
  local key = "est:" .. spellId
  local rec = records[key]
  local at = Timers.Saved.Next(index, spellId, now - state.startedAt + TICK, clock)
  if not at then
    if rec then finishRecord(rec, "cleared") end
    return
  end
  local endsAt = state.startedAt + at
  if not rec then
    add({
      key = key, kind = "estimate", ability = spellId, label = abilityName(spellId),
      duration = endsAt - now, queue = 0, endsAt = endsAt, remaining = endsAt - now,
      state = "active", blocked = false, soon = false,
    })
  elseif math.abs(endsAt - rec.endsAt) > TICK then
    rec.endsAt, rec.remaining, rec.duration = endsAt, endsAt - now, endsAt - now
    rec.soon = false
    sort()
    RF.FireCallback("TIMERS_UPDATED", rec)
  end
end

local function estimateAll(now)
  local state = encounter()
  local index = state and savedIndex(state)
  if not index then return end
  for i = 1, #index.ids do estimate(index.ids[i], now) end
end

local function startEstimates(now)
  fight.estimateAt = nil
  local state = encounter()
  if not state or not setting("timers.estimates") then return end
  if (tonumber(query("GetEventCountBySource", 0)) or 0) > 0 then return end
  if not savedIndex(state) then return end
  fight.estimating = true
  estimateAll(now)
end

local function stopEstimates()
  fight.estimating, fight.estimateAt = false, nil
  endKind("estimate", "cleared")
end

-- ---- Blizzard's events ------------------------------------------------------

function Engine.Added(info)
  if RF.IsSecret(info) or type(info) ~= "table" then return end
  local id, source = RF.SafeNumber(info.id), RF.SafeNumber(info.source)
  -- 0 is the boss. 1 is another addon's. 2 is Edit Mode's samples, for our test.
  if not id or records[id] or not (source == 0 or (source == 2 and Engine.editMode)) then return end
  -- The Blizzard test listens while we are off; a boss's own timers stay none of our business.
  if source == 0 and not Timers.IsOn() then return end
  local now = RF.Now()
  local duration = RF.SafeNumber(info.duration, 0)
  local remaining = tonumber(query("GetEventTimeRemaining", id)) or duration
  local rec = {
    key = id, id = id, kind = source == 0 and "boss" or "test", sealed = info,
    duration = duration, queue = RF.SafeNumber(info.maxQueueDuration, 0),
    remaining = remaining, endsAt = now + remaining,
    state = query("GetEventState", id) == STATE_PAUSED and "paused" or "active",
    blocked = query("IsEventBlocked", id) == true, soon = false,
    addedAt = now - math.max(0, duration - remaining),
  }
  if rec.kind == "boss" then
    fight.sawBoss = true
    stopEstimates()
    if fight.stats then fight.stats.seen = fight.stats.seen + 1 end
    -- Only a fresh timer's duration says when its cast comes.
    if duration - remaining < 0.5 then
      rec.fresh = true
      learn(rec)
      batch[#batch + 1] = rec
    end
  end
  add(rec)
end

--- Pick up what Blizzard already has running: switched on mid-fight, or `/reload`.
function Engine.Resync()
  local ids = query("GetEventList")
  if type(ids) ~= "table" then return end
  for i = 1, #ids do
    local id = RF.SafeNumber(ids[i])
    local state = id and not records[id] and query("GetEventState", id)
    if state == STATE_ACTIVE or state == STATE_PAUSED then
      local ok, info = pcall(C_EncounterTimeline.GetEventInfo, id)
      if ok then Engine.Added(info) end
    end
  end
end

-- Announced on the next tick: the end of a fight closes every timer too, and those
-- are not casts.
local function close(rec, reason)
  rec.ending = reason
  rec.state = reason == "cast" and "finished" or "canceled"
  if reason == "cast" then
    rec.late = rec.queuedAt and (RF.Now() - rec.queuedAt) or 0
  end
  ending[#ending + 1] = rec
  Engine.Wake()
end

local function live(id)
  local rec = records[RF.SafeNumber(id, 0)]
  if rec and not rec.ending then return rec end
  return nil
end

function Engine.Pause(rec)
  if rec.state == "paused" then return end
  rec.state = "paused"
  RF.FireCallback("TIMERS_UPDATED", rec)
end

function Engine.Resume(rec)
  if rec.state ~= "paused" then return end
  rec.state = rec.remaining > 0 and "active" or "queued"
  if rec.state == "queued" then rec.queuedAt = rec.queuedAt or RF.Now() end
  rec.endsAt = RF.Now() + rec.remaining
  RF.FireCallback("TIMERS_UPDATED", rec)
end

function Engine.Cancel(rec)
  if not rec.ending then close(rec, "canceled") end
end

function Engine.StateChanged(id)
  local rec = live(id)
  if not rec then return end
  local state = query("GetEventState", rec.id)
  if state == STATE_PAUSED then
    rec.remaining = tonumber(query("GetEventTimeRemaining", rec.id)) or rec.remaining
    Engine.Pause(rec)
  elseif state == STATE_ACTIVE then
    Engine.Resume(rec)
  elseif state == STATE_FINISHED then
    close(rec, "cast")
  elseif state == STATE_CANCELED then
    close(rec, "canceled")
  end
end

function Engine.Removed(id)
  local rec = live(id)
  if rec then close(rec, "canceled") end
end

function Engine.BlockChanged(id)
  local rec = live(id)
  if not rec then return end
  local blocked = query("IsEventBlocked", rec.id) == true
  if blocked == rec.blocked then return end
  rec.blocked = blocked
  RF.FireCallback("TIMERS_UPDATED", rec)
end

function Engine.ColorChanged(id)
  local rec = live(id)
  if rec then RF.FireCallback("TIMERS_UPDATED", rec) end
end

function Engine.Warning(info)
  local warning, wantsSound, notShown = Timers.Sealed.Warning(info)
  if not warning then return end
  if fight.stats then
    fight.stats.warnings = fight.stats.warnings + 1
    if notShown then fight.stats.notShown = fight.stats.notShown + 1 end
  end
  RF.FireCallback("TIMERS_WARNING", warning)
  -- Blizzard's sound goes with its message, so hiding that leaves the sound to us.
  if not (wantsSound and warning.severity and Timers.Native and Timers.Native.IsHidingWarnings()) then return end
  local now = RF.Now()
  if lastWarningSound and now - lastWarningSound < WARNING_SOUND_GAP then return end
  local api = _G.C_EncounterWarnings
  if RF.Audio.IsAudioAllowed("Timers") and type(api) == "table" and type(api.PlaySound) == "function" then
    lastWarningSound = now
    pcall(api.PlaySound, warning.severity)
  end
end

-- ---- The fight and the pull timer -------------------------------------------

local function resetFight()
  fight.sawBoss, fight.guessStopped, fight.estimating, fight.estimateAt = false, false, false, nil
  fight.indexKey, fight.index, fight.encounterId = nil, nil, nil
end

local function newStats(state)
  return {
    encounterId = state.encounterId, seen = 0, finished = 0, canceled = 0, lateMax = 0,
    known = 0, guessed = 0, unguessed = 0, warnings = 0, notShown = 0, guesses = {},
  }
end

function Engine.EncounterStarted()
  if not Timers.IsOn() then return end
  local state = encounter()
  if not state then return end
  local now = RF.Now()
  stopEstimates()
  -- Stopped rather than cleared, so the test doesn't report each timer at the pull.
  if Timers.Test then Timers.Test.Stop("Timer test stopped.") end
  endKind("pull", "cleared")
  resetFight()
  fight.stats = newStats(state)
  lastPull = fight.stats
  -- Our first timers can arrive just before this event.
  for i = 1, #list do
    local rec = list[i]
    if rec.kind == "boss" and now - rec.addedAt < START_WAIT then
      fight.sawBoss = true
      fight.stats.seen = fight.stats.seen + 1
      -- Counted before the fight had a name: look it up now.
      rec.learned = nil
      if rec.fresh and learn(rec) then RF.FireCallback("TIMERS_UPDATED", rec) end
    end
  end
  Engine.Resync()
  savedIndex(state)
  if not fight.sawBoss then fight.estimateAt = now + ESTIMATE_AFTER end
  Engine.Wake()
end

function Engine.EncounterEnded()
  if not Timers.IsOn() then return end
  for i = #ending, 1, -1 do ending[i] = nil end
  dropBatch(false)
  fight.stats = nil
  resetFight()
  endKind(nil, "cleared")
  sleepIfIdle()
end

function Engine.PhaseChanged(_, _, startedAt)
  fight.guessStopped = false
  -- The timers that started this phase were looked up in the one before.
  for i = 1, #list do
    local rec = list[i]
    if rec.fresh and startedAt and rec.addedAt >= startedAt - 0.05 and learn(rec) then
      RF.FireCallback("TIMERS_UPDATED", rec)
    end
  end
  if fight.estimating then estimateAll(RF.Now()) end
end

function Engine.PullStarted(seconds, endsAt)
  if not Timers.IsOn() then return end
  local now = RF.Now()
  local rec = records.pull
  -- One pull reaches us up to three times; the numbers already said stay said.
  if rec and math.abs(endsAt - rec.endsAt) <= SAME_PULL then
    rec.endsAt, rec.remaining = endsAt, endsAt - now
    return
  end
  if rec then finishRecord(rec, "cleared") end
  add({
    key = "pull", kind = "pull", label = "Pull", duration = seconds, queue = 0,
    endsAt = endsAt, remaining = endsAt - now, state = "active", blocked = false, soon = false,
  })
end

function Engine.PullCanceled()
  local rec = records.pull
  if rec then finishRecord(rec, "canceled") end
  sleepIfIdle()
end

-- ---- Test records -----------------------------------------------------------

--- A made-up timer for `/tk timers test`. `spec`: key, label, duration, and
--- optionally counts, soonSound, hold (seconds it waits at 0 for its "cast").
function Engine.AddMadeUp(spec)
  local now = RF.Now()
  add({
    key = spec.key, kind = "test", label = spec.label, duration = spec.duration, queue = spec.hold or 0,
    endsAt = now + spec.duration, remaining = spec.duration, state = "active", blocked = false, soon = false,
    counts = spec.counts, soonSound = spec.soonSound, hold = spec.hold or 0,
    big = spec.big, icon = spec.icon,
  })
end

-- ---- Settings and the tick --------------------------------------------------

function Engine.ApplySettings()
  if fight.estimating and not setting("timers.estimates") then stopEstimates() end
  for i = 1, #list do
    local rec = list[i]
    if rec and applyGuess(rec) then RF.FireCallback("TIMERS_UPDATED", rec) end
  end
end

--- Switched off: nothing keeps running.
function Engine.Clear()
  for i = #ending, 1, -1 do ending[i] = nil end
  dropBatch(false)
  fight.stats = nil
  resetFight()
  endKind(nil, "cleared")
  sleepIfIdle()
end

local function wantsCount(rec)
  if rec.state ~= "active" or rec.ending then return false end
  if rec.kind == "pull" then
    return setting("timers.pullCount") == true and not Timers.HasBossMod()
  end
  if rec.kind == "test" then return rec.counts == true end
  -- Estimates never speak.
  return rec.kind == "boss" and rec.ability ~= nil and Timers.Choices.Get(fight.encounterId, rec.ability).countdown
end

-- The sound at 0 comes this early, as a reminder's callout does.
local ZERO_LEAD = 0.15
local tickedAt = nil

-- Only the soonest counts, so two countdowns never mix.
local function countdown()
  for i = 1, #list do
    local rec = list[i]
    if wantsCount(rec) then
      local from = tonumber(setting("audio.countdownFrom")) or 5
      local second = math.ceil(rec.remaining - RF.Audio.GetCountdownLead())
      if second >= 1 and second <= from and (not rec.counted or second < rec.counted) then
        rec.counted = second
        if RF.Audio.PlayCountdownTick(second, "Timers") then rec.countedAloud = true end
      end
      return
    end
  end
end

function Engine.Tick(now)
  now = now or RF.Now()
  while ending[1] do
    local rec = table.remove(ending, 1)
    finishRecord(rec, rec.ending)
  end
  if batch[1] then guessBatch(now) end
  if fight.estimateAt and now >= fight.estimateAt then startEstimates(now) end

  local soonAt = tonumber(setting("timers.soonAt")) or 5
  local zeroNow, gap = false, now - (tickedAt or now)
  tickedAt = now
  for i = 1, #list do
    local rec = list[i]
    if rec.state == "paused" then
      rec.endsAt = now + rec.remaining
    elseif not rec.ending then
      local left = rec.id and tonumber(query("GetEventTimeRemaining", rec.id)) or (rec.endsAt - now)
      left = math.max(0, left)
      rec.remaining, rec.endsAt = left, now + left
      if rec.countedAloud and left <= ZERO_LEAD then
        rec.countedAloud = nil
        zeroNow = zeroNow or gap <= 0.5 -- after a freeze it would be late
      end
      if left <= 0 and rec.state == "active" then
        rec.state, rec.queuedAt = "queued", now
        -- Blizzard says when its own is cast; ours end by themselves.
        if rec.id or (rec.hold or 0) > 0 then queuedNow[#queuedNow + 1] = rec end
      end
      if not rec.soon and left <= soonAt then
        rec.soon = true
        soonNow[#soonNow + 1] = rec
      end
      if not rec.id and rec.state == "queued" and now - rec.queuedAt >= (rec.hold or 0) then
        expired[#expired + 1] = rec
      end
    end
  end
  sort()

  -- Listeners may end or add timers, so they run after the walk.
  while soonNow[1] do
    local rec = table.remove(soonNow, 1)
    if alive(rec) then
      cue(rec, "soundSoon", SOUND_SOON)
      RF.FireCallback("TIMERS_SOON", rec)
    end
  end
  while queuedNow[1] do
    local rec = table.remove(queuedNow, 1)
    if alive(rec) then RF.FireCallback("TIMERS_UPDATED", rec) end
  end
  while expired[1] do
    local rec = table.remove(expired, 1)
    if rec.kind == "estimate" then
      finishRecord(rec, "cleared")
      estimate(rec.ability, now)
    else
      finishRecord(rec, "cast")
    end
  end

  if zeroNow then RF.Audio.PlayCountdownEnd("Timers") end
  countdown()
  if Timers.Test then Timers.Test.OnTick(now) end
  sleepIfIdle()
end

--- The last boss pull's numbers, for `/tk timers check`. Memory only.
function Engine.LastPull()
  return lastPull
end

function Engine.ResetForTests()
  Engine.editMode = nil
  Engine.Clear()
  lastPull, lastWarningSound = nil, nil
end

RF.RegisterCallback("ENCOUNTER_STARTED", Engine, Engine.EncounterStarted)
RF.RegisterCallback("ENCOUNTER_ENDED", Engine, Engine.EncounterEnded)
RF.RegisterCallback("ENCOUNTER_RECOVERED", Engine, function()
  if not Timers.IsOn() then return end
  local state = encounter()
  fight.stats = state and newStats(state) or nil
  lastPull = fight.stats or lastPull
  Engine.Resync()
  if state then savedIndex(state) end
  -- After a reload, running timers are Blizzard's; we don't know enough to estimate.
  fight.sawBoss = true
end)
RF.RegisterCallback("PHASE_CHANGED", Engine, Engine.PhaseChanged)
RF.RegisterCallback("PULL_STARTED", Engine, function(_, seconds, endsAt) Engine.PullStarted(seconds, endsAt) end)
RF.RegisterCallback("PULL_CANCELED", Engine, Engine.PullCanceled)
