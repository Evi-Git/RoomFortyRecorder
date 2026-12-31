-- [RoomForty] Unified Encounter, Phase, Pull/Break & Native Timeline Bus
-- (Wave 6.1a — Midnight 12.1.7).
--
-- Probe-verified 12.1.7 facts (samples/probe-12.1.7-lfr-kill.lua §7):
--   * ENCOUNTER_START(encounterID, encounterName, difficultyID, groupSize)
--   * ENCOUNTER_END(encounterID, encounterName, difficultyID, groupSize, success, bossHealthInfo)
--   * ENCOUNTER_STATE_CHANGED(isActive)
--   * ENCOUNTER_TIMELINE_EVENT_ADDED(eventInfo) fires even when Blizzard's
--     visual timeline is disabled (IsFeatureEnabled == false). eventInfo.id
--     and duration are plain; spellID/spellName/iconFileID are SECRET.
--   * Phase detection: hooks BigWigs (`BigWigs_SetStage`), DBM (`DBM_SetStage`),
--     and falls back to Data.lua `bossTimelines[enc-diff].phases` timestamps so
--     phase-relative reminders keep working with zero CLEU. Between the two ranks
--     "timers": a phase start learned from Blizzard's timers (RoomForty_Timers).
--   * One clock: `state.phase` counts as Northern Sky notes do: 1, 2, 2.5 (an
--     intermission), 3. It never repeats a number, also where a boss mod does.

local RF = _G.RoomForty
local Bus = {}
RF.EncounterBus = Bus

local state = {
  inEncounter = false,
  encounterId = nil,
  encounterName = nil,
  difficultyId = nil,
  groupSize = nil,
  startedAt = 0,
  phase = 1,
  phaseStartedAt = 0,
  phaseSource = "pull",
  -- The last phase that isn't a guess from the saved times, and who said so.
  realPhase = 1,
  bossMod = nil,
  bossStage = nil, -- the boss mod's own number for it
  savedPhases = nil,
  -- The last phase Blizzard's timers started, and when.
  timersStage = nil,
  timersStartedAt = nil,
  pullEndAt = 0,
  breakEndAt = 0,
  lastBossHealth = nil,
}

local hookedBigWigs = false
local hookedDBM = false

function Bus.GetState()
  return state
end

function Bus.GetElapsed(now)
  if not state.inEncounter then
    return 0
  end
  return math.max(0, (now or RF.Now()) - state.startedAt)
end

function Bus.GetPhaseElapsed(now)
  if not state.inEncounter then
    return 0
  end
  return math.max(0, (now or RF.Now()) - state.phaseStartedAt)
end

function Bus.HasBossMod()
  return hookedBigWigs or hookedDBM
end

-- ---- Phase numbers ---------------------------------------------------------

local NUMBER_WORDS = { one = 1, two = 2, three = 3, four = 4, five = 5, six = 6, seven = 7, eight = 8, nine = 9, ten = 10 }

-- 3 for "Stage Three: ...", "Phase 3" and "P3"; nil when the label has no whole number.
local function labelNumber(label)
  local text = string.lower(tostring(label or ""))
  local word = string.match(text, "%f[%a]stage%s+([%w%.]+)") or string.match(text, "%f[%a]phase%s+([%w%.]+)")
    or string.match(text, "%f[%w]p(%d[%d%.]*)")
  local n = word and (NUMBER_WORDS[word] or tonumber(word))
  return n and n % 1 == 0 and n or nil
end

local function isIntermission(phase)
  if type(phase.intermission) == "boolean" then
    return phase.intermission
  end
  return string.find(string.lower(tostring(phase.label or "")), "intermission", 1, true) ~= nil
end

-- A second intermission in a row goes halfway to the next whole number (1.5, 1.75).
local function nextStage(last, half)
  local whole = math.floor(last) + 1
  return half and (last + whole) / 2 or whole
end

--- Number a saved timeline's phases as the clock does: writes `stage` next to `n`
--- (`n` counts every phase and is what plans store). Returns them in time order.
function Bus.NumberPhases(phases)
  local order = {}
  for i = 1, type(phases) == "table" and #phases or 0 do
    local p = phases[i]
    if type(p) == "table" and type(p.n) == "number" and type(p.t) == "number" then
      order[#order + 1] = p
    end
  end
  table.sort(order, function(a, b)
    if a.t ~= b.t then
      return a.t < b.t
    end
    return a.n < b.n
  end)
  local last = 0
  for i = 1, #order do
    last = nextStage(last, i > 1 and isIntermission(order[i]))
    order[i].stage = last
  end
  return order
end

--- The saved phases of the boss being fought: their labels place a boss mod's stage.
function Bus.SetSavedPhases(phases)
  local order = Bus.NumberPhases(phases)
  state.savedPhases = #order > 1 and order or nil
end

-- The phase a boss mod's `stage` starts. Its number is only a name: bosses repeat
-- them (1, 2, 1, 2), so a change is the next phase, unless a later saved phase has
-- that same number in its label (an intermission was skipped).
local function phaseForStage(stage, isFirst)
  local base, saved = state.realPhase, state.savedPhases
  local here, later = nil, nil
  for i = 1, #(saved or {}) do
    local p = saved[i]
    local number = p.stage % 1 == 0 and labelNumber(p.label) or nil
    if p.stage == base then
      here = number
    elseif p.stage > base and number == stage and not later then
      later = p.stage
    end
  end
  if isFirst and stage == (here or base) then
    return base
  end
  if later then
    return later
  end
  -- With nothing saved to count along, the mod's own number is the best there is.
  if stage > base and (not saved or (isFirst and stage == state.phase)) then
    return stage
  end
  if isFirst and stage < base then
    return base
  end
  return nextStage(base, stage % 1 > 0)
end

local function resetPhase(t)
  state.phase = 1
  state.phaseStartedAt = t
  state.phaseSource = "pull"
  state.realPhase = 1
  state.bossMod, state.bossStage = nil, nil
  state.timersStage, state.timersStartedAt = nil, nil
end

local function persistActiveEncounter()
  local db = RF.Profile and RF.Profile.GetDB()
  if type(db) ~= "table" then
    return
  end
  if state.inEncounter then
    db.activeEncounter = {
      encounterId = state.encounterId,
      encounterName = state.encounterName,
      difficultyId = state.difficultyId,
      groupSize = state.groupSize,
      startedEpoch = RF.ServerTime() - math.max(0, RF.Now() - state.startedAt),
      phase = state.phase,
      phaseStartedEpoch = RF.ServerTime() - math.max(0, RF.Now() - state.phaseStartedAt),
      -- `GetTime` runs on over a /reload and is exact; server time is whole seconds.
      startedClock = state.startedAt,
      phaseStartedClock = state.phaseStartedAt,
      phaseSource = state.phaseSource,
      realPhase = state.realPhase,
      timersStage = state.timersStage,
      timersStartedEpoch = state.timersStartedAt and RF.ServerTime() - math.max(0, RF.Now() - state.timersStartedAt),
      timersStartedClock = state.timersStartedAt,
    }
  else
    db.activeEncounter = nil
  end
end

function Bus.StartEncounter(encounterId, encounterName, difficultyId, groupSize, now)
  local t = now or RF.Now()
  state.inEncounter = true
  state.encounterId = RF.SafeNumber(encounterId, 0)
  state.encounterName = RF.SafeString(encounterName, "Boss")
  state.difficultyId = RF.RaidDifficulty(RF.SafeNumber(difficultyId, 16))
  state.groupSize = RF.SafeNumber(groupSize, 20)
  state.startedAt = t
  resetPhase(t)
  state.savedPhases = nil -- `ENCOUNTER_STARTED` loads this boss's
  state.pullEndAt = 0
  state.lastBossHealth = nil
  if state.breakEndAt > 0 then
    Bus.StartBreak(0, nil)
  end
  persistActiveEncounter()
  RF.FireCallback("ENCOUNTER_STARTED", state)
end

function Bus.EndEncounter(encounterId, encounterName, difficultyId, groupSize, success, bossHealthInfo)
  local wasActive = state.inEncounter
  state.inEncounter = false
  state.lastBossHealth = (type(bossHealthInfo) == "table" and not RF.IsSecret(bossHealthInfo)) and bossHealthInfo or nil
  persistActiveEncounter()
  local info = {
    encounterId = RF.SafeNumber(encounterId, state.encounterId),
    encounterName = RF.SafeString(encounterName, state.encounterName),
    difficultyId = RF.RaidDifficulty(RF.SafeNumber(difficultyId, state.difficultyId)),
    groupSize = RF.SafeNumber(groupSize, state.groupSize),
    success = RF.SafeNumber(success, 0) == 1,
    bossHealthInfo = state.lastBossHealth,
    wasActive = wasActive,
  }
  RF.FireCallback("ENCOUNTER_ENDED", info)
end

-- Seconds since a saved moment, by `GetTime` when it agrees with the server's time.
local function savedElapsed(epoch, clock, epochNow, now)
  local byServer = math.max(0, epochNow - (tonumber(epoch) or epochNow))
  local byClock = tonumber(clock) and now - clock
  return byClock and math.abs(byClock - byServer) <= 2 and math.max(0, byClock) or byServer
end

-- After a real login the saved pull may be over and another one running: only a quick
-- way back in still counts as the same pull.
local RELOG_SECONDS = 60

--- Recover encounter clocks after a mid-pull `/reload` (or a quick relog, `isRelog`)
--- when WoW reports `IsEncounterInProgress() == true`. Otherwise we are in a fight
--- that began at an unknown time, and play nothing.
function Bus.RecoverEncounterOnLogin(now, isRelog)
  if not RF.EncounterInProgress() then
    local db = RF.Profile and RF.Profile.GetDB()
    if type(db) == "table" then
      db.activeEncounter = nil
    end
    return false
  end
  local db = RF.Profile and RF.Profile.GetDB()
  local saved = type(db) == "table" and db.activeEncounter or nil
  local t = now or RF.Now()
  local epochNow = RF.ServerTime()
  if isRelog and type(saved) == "table" and epochNow - (tonumber(saved.leftEpoch) or 0) >= RELOG_SECONDS then
    saved = nil
  end
  if type(saved) == "table" and tonumber(saved.encounterId) and (epochNow - (tonumber(saved.startedEpoch) or 0)) < 1800 then
    local elapsed = savedElapsed(saved.startedEpoch, saved.startedClock, epochNow, t)
    local phaseElapsed = savedElapsed(saved.phaseStartedEpoch, saved.phaseStartedClock, epochNow, t)
    state.inEncounter = true
    state.encounterId = saved.encounterId
    state.encounterName = saved.encounterName or "Boss"
    state.difficultyId = RF.RaidDifficulty(saved.difficultyId or 16)
    state.groupSize = saved.groupSize or 20
    state.startedAt = t - elapsed
    state.phase = tonumber(saved.phase) or 1
    state.phaseStartedAt = t - phaseElapsed
    -- Never a boss mod: BigWigs doesn't engage again after a /reload, so the saved
    -- times go on until one does report.
    state.phaseSource = "recovered"
    state.realPhase = tonumber(saved.realPhase) or state.phase
    state.bossMod, state.bossStage = nil, nil
    state.timersStage, state.timersStartedAt = tonumber(saved.timersStage), nil
    if state.timersStage then
      state.timersStartedAt = t - savedElapsed(saved.timersStartedEpoch, saved.timersStartedClock, epochNow, t)
    end
    if RF.Comms then
      RF.Comms.SetInEncounter(true)
    end
    RF.FireCallback("ENCOUNTER_RECOVERED", state)
    return true
  end
  if type(db) == "table" then
    db.activeEncounter = nil -- or the next /reload would bring the old pull back
  end
  state.inEncounter = true
  state.encounterId = nil
  state.encounterName = nil
  state.difficultyId = 0
  state.groupSize = 0
  state.startedAt = t
  resetPhase(t)
  state.lastBossHealth = nil
  if RF.Comms then
    RF.Comms.SetInEncounter(true)
  end
  return false
end

--- After a loading screen: end a fight we left that never sent `ENCOUNTER_END`.
function Bus.EndLeftEncounter()
  if not state.inEncounter or RF.EncounterInProgress() then
    return
  end
  Bus.EndEncounter()
  if RF.Comms then
    RF.Comms.SetInEncounter(false)
  end
end

--- `phaseNum`: a boss mod's own stage number, else a phase as the clock counts it.
function Bus.SetPhase(phaseNum, source, now)
  local n = RF.SafeNumber(phaseNum, nil)
  if not n or n < 1 then
    return false
  end
  if not state.inEncounter then
    return false
  end
  local isBossMod = (source == "bigwigs" or source == "dbm")
  if isBossMod then
    -- The first boss mod to report owns the fight: two would count each phase twice.
    if (state.bossMod and state.bossMod ~= source) or n == state.bossStage then
      return false
    end
    local stage = n
    n = phaseForStage(stage, state.bossMod == nil)
    state.bossMod, state.bossStage = source, stage
  end
  if source == "timers" then
    -- A boss mod that has reported knows better.
    if state.bossMod then
      return false
    end
    state.timersStage, state.timersStartedAt = n, now or RF.Now()
  end
  if source == "timeline" then
    -- Only yield to a boss mod that has actually reported for this encounter (F1).
    if state.phaseSource == "bigwigs" or state.phaseSource == "dbm" then
      return false
    end
    if n == state.phase then
      return false
    end
  end
  if source ~= "timeline" then
    state.realPhase = n
  end
  if n == state.phase then
    if source == "timers" then
      local guessed = state.phaseSource == "timeline"
      state.phaseSource = source
      if guessed then
        -- The real start replaces the saved time's.
        state.phaseStartedAt = now or RF.Now()
      end
      persistActiveEncounter()
      if guessed then
        RF.FireCallback("PHASE_CHANGED", n, state.phaseStartedAt, source)
      end
      return guessed
    end
    if isBossMod then
      if state.phaseSource == "timeline" then
        -- Boss mod replaces an earlier static timeline phase estimate (C6).
        state.phaseStartedAt = now or RF.Now()
        state.phaseSource = source
        persistActiveEncounter()
        RF.FireCallback("PHASE_CHANGED", n, state.phaseStartedAt, state.phaseSource)
        return true
      end
      -- Record boss mod ownership even on stage 1 so timeline fallback stays off (C6).
      state.phaseSource = source
      persistActiveEncounter()
    end
    return false
  end
  state.phase = n
  state.phaseStartedAt = now or RF.Now()
  state.phaseSource = source or "manual"
  persistActiveEncounter()
  RF.FireCallback("PHASE_CHANGED", n, state.phaseStartedAt, state.phaseSource)
  return true
end

--- Static timeline fallback when neither BigWigs nor DBM has reported for this fight.
function Bus.CheckTimelinePhases(phases, now)
  if not state.inEncounter or type(phases) ~= "table" then
    return
  end
  if state.phaseSource == "bigwigs" or state.phaseSource == "dbm" then
    return
  end
  local elapsed = Bus.GetElapsed(now)
  local limit = nil
  if state.timersStage then
    -- A learned start is waited for, not guessed. Phases before it count on from
    -- the last learned one.
    local learned = RF.Timers and RF.Timers.Learned
    limit = learned and learned.NextPhase(state.encounterId, state.difficultyId, state.realPhase)
    for i = 1, #phases do
      local p = phases[i]
      if type(p) == "table" and type(p.t) == "number" and (p.stage or p.n) == state.timersStage then
        elapsed = (now or RF.Now()) - state.timersStartedAt + p.t
      end
    end
  end
  local targetPhase = state.phase
  for i = 1, #phases do
    local p = phases[i]
    if type(p) == "table" and type(p.n) == "number" and type(p.t) == "number" then
      local stage = p.stage or p.n
      if stage > targetPhase and elapsed >= p.t and not (limit and stage >= limit) then
        targetPhase = stage
      end
    end
  end
  if targetPhase > state.phase then
    Bus.SetPhase(targetPhase, "timeline", now)
  end
end

-- ---- Pull & Break Timers (Blizzard + RF40 + BigWigs/DBM interop) -----------

function Bus.StartPull(seconds, sender)
  local sec = RF.SafeNumber(seconds, 0)
  if sec <= 0 then
    state.pullEndAt = 0
    RF.FireCallback("PULL_CANCELED", sender)
    return
  end
  state.pullEndAt = RF.Now() + sec
  RF.FireCallback("PULL_STARTED", sec, state.pullEndAt, sender)
end

local PULL_MAX_SECONDS = 60

-- Number typed after `/tk pull` or `/tk break`: nothing = the default, a cancel word = 0,
-- and nil for anything else, so a typo never starts a timer for the whole raid.
local function parseTimerArg(input, default)
  local text = string.lower(RF.Trim(tostring(input or "")))
  if text == "" then
    return default
  end
  if RF.IsCancelWord(text) then
    return 0
  end
  return string.match(text, "^%d+%.?%d*$") and tonumber(text) or nil
end

--- `/tk pull [seconds]` (0, cancel, stop or off cancels). Returns true when the pull
--- timer was sent.
function Bus.RequestPull(input)
  local typed = parseTimerArg(input, 10)
  local sec = typed and math.floor(typed)
  if not sec or sec > PULL_MAX_SECONDS or (typed > 0 and sec < 1) then
    RF.PrintError("Use /tk pull <1-60 seconds>, or /tk pull cancel.")
    return false
  end
  if type(IsInRaid) == "function" and IsInRaid() and not RF.IsOfficer() then
    RF.PrintError("Only the Raid Leader or an Assistant can start a pull timer.")
    return false
  end
  -- Queued comms would reach everyone else late, so don't queue one.
  if state.inEncounter or (RF.Comms and RF.Comms.IsLockedDown()) then
    RF.PrintError("Can't start or cancel a pull timer during combat.")
    return false
  end
  -- Blizzard's countdown; BigWigs and DBM follow it. 0 cancels.
  if type(C_PartyInfo) == "table" and type(C_PartyInfo.DoCountdown) == "function" then
    pcall(C_PartyInfo.DoCountdown, sec)
  end
  if RF.Comms then
    RF.Comms.Send("PULL", { sec = sec })
  end
  Bus.StartPull(sec, RF.GetPlayerNameRealm())
  return true
end

-- BigWigs and DBM share one break message: prefix `D5`, text
-- `<empty>\t<protocol 1>\tBT\t<seconds>` (0 = cancel), 1 to 60 minutes, honoured only
-- from a leader or assistant (checked against both addons' public source, 2026-12-15).
local DBM_PREFIX = "D5"
local BREAK_MIN_SECONDS = 60
local BREAK_MAX_SECONDS = 3600
-- One break reaches us up to three times (RF40, D5, and BigWigs' own callback).
local BREAK_REPEAT_SECONDS = 2

function Bus.StartBreak(seconds, sender)
  local sec = RF.SafeNumber(seconds, nil)
  if not sec or sec ~= sec or sec > BREAK_MAX_SECONDS then
    return false
  end
  local db = RF.Profile and RF.Profile.GetDB()
  local now = RF.Now()
  if sec <= 0 then
    local wasRunning = state.breakEndAt > now
    state.breakEndAt = 0
    if db then db.breakEndEpoch = nil end
    if wasRunning then
      RF.FireCallback("BREAK_CANCELED", sender)
    end
    return wasRunning
  end
  if state.inEncounter then
    return false
  end
  local newEnd = now + sec
  if state.breakEndAt > now and math.abs(newEnd - state.breakEndAt) <= BREAK_REPEAT_SECONDS then
    return false
  end
  state.breakEndAt = newEnd
  if db then
    db.breakEndEpoch = RF.ServerTime() + sec
  end
  RF.FireCallback("BREAK_STARTED", sec, state.breakEndAt, sender)
  return true
end

--- Tell BigWigs and DBM users about a break started with `/tk break`.
local function sendBossModBreak(sec)
  if type(IsInGroup) ~= "function" or not IsInGroup() then
    return false
  end
  if type(C_ChatInfo) ~= "table" or type(C_ChatInfo.SendAddonMessage) ~= "function" then
    return false
  end
  local channel = "PARTY"
  if LE_PARTY_CATEGORY_INSTANCE and IsInGroup(LE_PARTY_CATEGORY_INSTANCE) then
    channel = "INSTANCE_CHAT"
  elseif type(IsInRaid) == "function" and IsInRaid() then
    channel = "RAID"
  end
  return pcall(C_ChatInfo.SendAddonMessage, DBM_PREFIX, string.format("\t1\tBT\t%d", sec), channel)
end

--- Handle a `D5` addon message; only its break timer matters here.
function Bus.HandleBossModMessage(message, channel, sender)
  if RF.IsSecret(message) or RF.IsSecret(sender) or type(message) ~= "string" then
    return false
  end
  if RF.IsSecret(channel) or channel ~= "RAID" and channel ~= "PARTY" and channel ~= "INSTANCE_CHAT" then
    return false
  end
  local secText = string.match(message, "^[^\t]*\t%d+\tBT\t(%d+)")
  local sec = tonumber(secText)
  if not sec or (sec > 0 and sec < BREAK_MIN_SECONDS) then
    return false
  end
  if not RF.Comms or not RF.Comms.IsAuthorizedOfficerSender(sender) then
    return false
  end
  return Bus.StartBreak(sec, sender)
end

--- `/tk break [minutes]` (0, cancel, stop or off cancels). Returns true when the
--- break was sent.
function Bus.RequestBreak(input)
  local minutes = parseTimerArg(input, 5)
  local sec = minutes and math.floor(minutes * 60)
  if not sec or sec > BREAK_MAX_SECONDS or (minutes > 0 and sec < BREAK_MIN_SECONDS) then
    RF.PrintError("Use /tk break <1-60 minutes>, or /tk break cancel.")
    return false
  end
  local inGroup = type(IsInGroup) == "function" and IsInGroup()
  if inGroup and not RF.IsOfficer() then
    RF.PrintError("Only the Raid Leader or an Assistant can start a break.")
    return false
  end
  -- Queued comms would start everyone else's break late, so don't queue one.
  if state.inEncounter or (RF.Comms and RF.Comms.IsLockedDown()) then
    RF.PrintError("Can't start or cancel a break during combat.")
    return false
  end
  if RF.Comms then
    RF.Comms.Send("BREAK", { sec = sec })
  end
  sendBossModBreak(sec)
  if not Bus.StartBreak(sec, RF.GetPlayerNameRealm()) and sec == 0 then
    RF.Print("No break is running.")
  end
  return true
end

function Bus.RestorePersistedBreak()
  local db = RF.Profile and RF.Profile.GetDB()
  if db and type(db.breakEndEpoch) == "number" then
    local rem = db.breakEndEpoch - RF.ServerTime()
    if rem > 1 and rem <= BREAK_MAX_SECONDS then
      state.breakEndAt = RF.Now() + rem
      RF.FireCallback("BREAK_STARTED", rem, state.breakEndAt, "persisted")
    else
      db.breakEndEpoch = nil
    end
  end
end

-- ---- Boss Mod Stage Hooks (BigWigs & DBM — zero CLEU) ----------------------

local function onDBMSetStage(_, _, _, stage, encounterId)
  local enc = RF.SafeNumber(encounterId, nil)
  if enc and state.encounterId and state.encounterId > 0 and enc ~= state.encounterId then
    return
  end
  Bus.SetPhase(stage, "dbm")
end

function Bus.HookBossMods()
  if not hookedBigWigs and type(_G.BigWigsLoader) == "table" and type(_G.BigWigsLoader.RegisterMessage) == "function" then
    hookedBigWigs = true
    pcall(_G.BigWigsLoader.RegisterMessage, Bus, "BigWigs_SetStage", function(_, _, stage)
      Bus.SetPhase(stage, "bigwigs")
    end)
    pcall(_G.BigWigsLoader.RegisterMessage, Bus, "BigWigs_StartPull", function(_, _, sec, nick)
      Bus.StartPull(sec, nick)
    end)
    pcall(_G.BigWigsLoader.RegisterMessage, Bus, "BigWigs_StopPull", function(_, _, reasonOrName)
      Bus.StartPull(0, reasonOrName)
    end)
    pcall(_G.BigWigsLoader.RegisterMessage, Bus, "BigWigs_StartBreak", function(_, _, sec, nick)
      Bus.StartBreak(sec, nick)
    end)
    pcall(_G.BigWigsLoader.RegisterMessage, Bus, "BigWigs_StopBreak", function(_, _, _, nick)
      Bus.StartBreak(0, nick)
    end)
  end
  if not hookedDBM and type(_G.DBM) == "table" and type(_G.DBM.RegisterCallback) == "function" then
    hookedDBM = true
    local already = type(_G.DBM.IsCallbackRegistered) == "function"
      and _G.DBM:IsCallbackRegistered("DBM_SetStage", onDBMSetStage)
    if not already then
      -- DBM_SetStage tuple: (event, mod, modId, stage, encounterId, stageTotal) (C3 / GQ-7).
      -- DBM_Pull is boss engage (not /pull), so it is intentionally not hooked.
      pcall(_G.DBM.RegisterCallback, _G.DBM, "DBM_SetStage", onDBMSetStage)
    end
  end
end

function Bus.ResetForTests()
  state.inEncounter = false
  state.encounterId = nil
  state.encounterName = nil
  state.difficultyId = nil
  state.groupSize = nil
  state.startedAt = 0
  resetPhase(0)
  state.savedPhases = nil
  state.pullEndAt = 0
  state.breakEndAt = 0
  state.lastBossHealth = nil
  hookedBigWigs = false
  hookedDBM = false
end

-- ---- Live WoW Event Registration -------------------------------------------

if RF.IsWoW then
  local frame = CreateFrame("Frame")
  frame:RegisterEvent("PLAYER_LOGIN")
  frame:RegisterEvent("PLAYER_LOGOUT")
  frame:RegisterEvent("PLAYER_ENTERING_WORLD")
  frame:RegisterEvent("ADDON_LOADED")
  frame:RegisterEvent("ENCOUNTER_START")
  frame:RegisterEvent("ENCOUNTER_END")
  frame:RegisterEvent("ENCOUNTER_STATE_CHANGED")
  frame:RegisterEvent("CHAT_MSG_ADDON")
  frame:RegisterEvent("START_PLAYER_COUNTDOWN")
  frame:RegisterEvent("CANCEL_PLAYER_COUNTDOWN")

  frame:SetScript("OnEvent", function(_, event, arg1, arg2, arg3, arg4, arg5, arg6)
    if event == "CHAT_MSG_ADDON" then
      if not RF.IsSecret(arg1) and arg1 == DBM_PREFIX then
        Bus.HandleBossModMessage(arg2, arg3, arg4)
      end
    elseif event == "PLAYER_LOGIN" then
      if type(C_ChatInfo) == "table" and type(C_ChatInfo.RegisterAddonMessagePrefix) == "function" then
        C_ChatInfo.RegisterAddonMessagePrefix(DBM_PREFIX)
      end
      Bus.HookBossMods()
      Bus.RestorePersistedBreak()
      if RF.Comms then
        RF.Comms.RegisterHandler("PULL", Bus, function(_, payload, sender)
          if type(payload) == "table" and RF.Comms.IsAuthorizedOfficerSender(sender) then
            Bus.StartPull(payload.sec, sender)
          end
        end)
        RF.Comms.RegisterHandler("BREAK", Bus, function(_, payload, sender)
          if type(payload) == "table" and RF.Comms.IsAuthorizedOfficerSender(sender) then
            Bus.StartBreak(payload.sec, sender)
          end
        end)
      end
    elseif event == "PLAYER_ENTERING_WORLD" then
      -- Comes right after PLAYER_LOGIN, and is what tells a login from a /reload.
      if arg1 == true or arg2 == true then
        Bus.RecoverEncounterOnLogin(nil, arg1 == true)
      else
        Bus.EndLeftEncounter()
      end
    elseif event == "PLAYER_LOGOUT" then
      local db = RF.Profile and RF.Profile.GetDB()
      if state.inEncounter and type(db) == "table" and type(db.activeEncounter) == "table" then
        db.activeEncounter.leftEpoch = RF.ServerTime()
      end
    elseif event == "ADDON_LOADED" then
      if arg1 == "BigWigs" or arg1 == "BigWigs_Core" or arg1 == "DBM-Core" then
        Bus.HookBossMods()
      end
    elseif event == "ENCOUNTER_START" then
      Bus.StartEncounter(arg1, arg2, arg3, arg4)
    elseif event == "ENCOUNTER_END" then
      Bus.EndEncounter(arg1, arg2, arg3, arg4, arg5, arg6)
    elseif event == "ENCOUNTER_STATE_CHANGED" then
      RF.FireCallback("ENCOUNTER_STATE_CHANGED", arg1)
    elseif event == "START_PLAYER_COUNTDOWN" then
      -- arg1 = initiatedBy, arg2 = timeRemaining, arg3 = totalTime (GQ-7 native pull sync)
      -- Hidden in raids and dungeons; read as 0 it would cancel a running pull timer.
      if RF.IsSecret(arg2) then return end
      Bus.StartPull(arg2, "Blizzard")
    elseif event == "CANCEL_PLAYER_COUNTDOWN" then
      Bus.StartPull(0, "Blizzard")
    end
  end)
end

return Bus
