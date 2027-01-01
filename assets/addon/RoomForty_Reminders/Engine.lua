-- [RoomForty_Reminders] Encounter & Test Reminder Scheduler (Wave 6.1a).
--
-- Pure-logic scheduler (`Engine.Evaluate`) paired with WoW `OnUpdate` ticker
-- (0.05s cadence during encounters or `/tk test`). Fires `OGG > TTS > Sound`
-- cues and `5-4-3-2-1` countdowns via `RoomForty.Audio`.
--
-- `Evaluate` runs 20 times a second for a whole pull, so it must not create
-- garbage (QA Q3): rows, lists and the comparator are reused between ticks.
-- `tools/addon/test_lua.lua` fails if a tick starts allocating again.

local RF = _G.RoomForty
local Reminders = RF.GetModule("Reminders") or RF.RegisterModule("Reminders", {})
local Engine = {}
Reminders.Engine = Engine

local runtime = {
  active = false,
  testMode = false,
  pullCountdownEndAt = 0,
  encounterId = nil,
  difficultyId = nil,
  bossExplicit = false,
  plan = nil,
  planSource = nil,
  timeline = nil,
  reminders = {},
  allLines = {},
  staticLines = {},
  assignments = {},
  pasteInfo = nil,
  preTest = nil,
  startedAt = 0,
  phase = 1,
  phaseStartedAt = {},
  firedCues = {},
  firedCountdowns = {},
  countedAloud = {}, -- lines whose countdown was heard, until its 0
  -- Reminders whose "Sound file" warning has played (Warning Style = sound).
  firedWarnings = {},
  warnedAt = nil, -- when the shared warning sound last played
  activeVisible = {},
  activeGlows = {},
  -- A `/tk timeline` simulation: `{ endAt }` in seconds from its pull, else nil.
  -- It is also `testMode`, so everything that leaves a test alone leaves it alone.
  sim = nil,
}

local ticker = nil -- runs `Tick` while there is something to play, else hidden

-- Called by everything that starts something; the ticker hides itself again.
local function wake()
  if ticker then
    ticker:Show()
  end
end

-- A callout comes this long before its line.
local CUE_LEAD = 0.15
-- Warnings this close together share the one warning sound.
local WARN_SHARE_SECONDS = 0.5
local TEST_SECONDS = 30
-- Pull timers that end this close together are one and the same.
local SAME_PULL_SECONDS = 1.5
-- A phase that really starts this close to its saved time has had its first callouts.
local SAME_START_SECONDS = 1.5
-- A simulation runs on this long after the fight and its last reminder.
local SIM_TAIL = 2

local function stopGlows()
  for id in pairs(runtime.activeGlows) do
    runtime.activeGlows[id] = nil
    if RF.Glow then
      RF.Glow.Stop(id)
    end
  end
end

local function getSetting(key, fallback)
  if RF.Profile and RF.Profile.Get then
    local v = RF.Profile.Get(key)
    if v ~= nil then
      return v
    end
  end
  return fallback
end

local function currentInstanceDifficulty()
  if type(GetInstanceInfo) == "function" then
    local ok, _, instType, diffId = pcall(GetInstanceInfo)
    diffId = ok and RF.RaidDifficulty(diffId)
    if instType == "raid" and type(diffId) == "number" and diffId >= 14 and diffId <= 17 then
      return diffId
    end
  end
  return nil
end

function Engine.GetRuntime()
  return runtime
end

function Engine.GetActivePlan()
  return runtime.plan, runtime.planSource, runtime.timeline
end

function Engine.IsExplicitBoss()
  return runtime.bossExplicit == true
end

function Reminders:GetHighestPlanRev()
  local highest = 0
  local data = RF.GetData()
  if type(data) == "table" and type(data.plans) == "table" then
    for i = 1, #data.plans do
      local rev = tonumber(data.plans[i] and data.plans[i].planRev) or 0
      if rev > highest then highest = rev end
    end
  end
  local db = RF.Profile and RF.Profile.GetDB()
  if type(db) == "table" and type(db.livePush) == "table" then
    for _, p in pairs(db.livePush) do
      local rev = tonumber(p and p.planRev) or 0
      if rev > highest then highest = rev end
    end
  end
  return highest
end

local function compilePlan(plan, timeline, bossKey, identity, db)
  return Reminders.PlanMerge.CompilePlan(plan, timeline, identity, {
    includeShared = getSetting("reminders.showShared", false),
    bossKey = bossKey,
    db = db,
  })
end

-- Plans load before the pull: make the frames their lines need then, not in the fight.
local function prepare(lines)
  if #lines == 0 or not RF.IsModuleEnabled("Reminders") then
    return
  end
  if Reminders.Display and Reminders.Display.Prepare then
    Reminders.Display.Prepare(#lines)
  end
  for i = 1, RF.Glow and getSetting("reminders.glowUnits", true) ~= false and #lines or 0 do
    if lines[i].glowUnits and lines[i].isMine then
      RF.Glow.Prepare()
      return
    end
  end
end

--- Load a boss plan (e.g. on zone-in, boss preview, `/tk boss`, or encounter start).
function Engine.LoadBoss(encounterId, difficultyId, identityOverride, isExplicit)
  -- Loading a boss takes the runtime back, so a simulation ends first.
  Engine.StopSimulation()
  local plan, source, timeline = Reminders.PlanMerge.SelectActivePlan(encounterId, difficultyId)
  runtime.encounterId = encounterId
  runtime.difficultyId = difficultyId
  if isExplicit ~= nil then
    runtime.bossExplicit = (isExplicit == true)
  end
  runtime.plan = plan
  runtime.planSource = source
  runtime.timeline = timeline

  local bossKey = Reminders.PlanMerge.BossKey(encounterId, difficultyId)
  local compiled, allLines, staticLines, assignments =
    compilePlan(plan, timeline, bossKey, identityOverride or RF.GetPlayerIdentity())
  if RF.EncounterBus then
    RF.EncounterBus.SetSavedPhases(timeline and timeline.phases)
  end
  runtime.reminders = compiled
  runtime.allLines = allLines
  runtime.staticLines = staticLines
  runtime.assignments = assignments
  runtime.pasteInfo = Reminders.PlanMerge.GetActivePasteInfo(bossKey, plan)
  prepare(compiled)
  -- Reminder ids can disappear with the old plan; the next tick restarts live glows.
  stopGlows()
  -- An officer's ready-check push lands after the ready check opened.
  if RF.ReadyCheck and RF.ReadyCheck.IsReadyCheckActive and RF.ReadyCheck.IsReadyCheckActive() then
    Engine.ShowAssignments()
  end

  if Reminders.Display and Reminders.Display.RenderNote then
    Reminders.Display.RenderNote(runtime, 0)
  end
  return compiled, allLines, staticLines
end

--- Show this raider's `assign:` lines for the loaded boss on the ready-check panel.
function Engine.ShowAssignments()
  if not RF.ReadyCheck or not RF.ReadyCheck.ShowAssignments then
    return
  end
  if not RF.IsModuleEnabled("Reminders") or getSetting("reminders.readyCheckAssignments", true) == false then
    RF.ReadyCheck.ShowAssignments(nil)
    return
  end
  local lines = {}
  for i = 1, #runtime.assignments do
    lines[i] = Reminders.NoteParser.FormatText(runtime.assignments[i])
  end
  RF.ReadyCheck.ShowAssignments(lines)
end

--- Recompile what is loaded after a setting, push or paste changed. `/tk test`
--- owns the runtime while it plays, so it only gets redrawn.
function Engine.Reload()
  if runtime.testMode then
    if Reminders.Display and Reminders.Display.RenderNote then
      Reminders.Display.RenderNote(runtime, 0)
    end
  elseif runtime.encounterId then
    Engine.LoadBoss(runtime.encounterId, runtime.difficultyId)
  else
    Engine.LoadDefaultPreview()
  end
end

--- Collect unique `(encounterId, difficultyId)` boss plans available in Data.lua,
--- livePush, and (last) bosses that only have lines of the raider's own.
--- `isCurrentWeek`: the plan that plays there is one for this raid week.
function Engine.ListAvailableBosses()
  local seen = {}
  local list = {}
  local data = RF.GetData()
  local currentWeek = (type(data) == "table" and type(data.week) == "string") and data.week or nil
  local liveWeek = Reminders.PlanMerge.CurrentRaidWeek()
  if currentWeek and liveWeek and liveWeek > currentWeek then
    currentWeek = liveWeek
  end
  if type(data) == "table" and type(data.plans) == "table" then
    for i = 1, #data.plans do
      local p = data.plans[i]
      if type(p) == "table" and tonumber(p.encounterId) then
        local enc = tonumber(p.encounterId)
        local diff = tonumber(p.difficultyId) or 16
        local key = Reminders.PlanMerge.BossKey(enc, diff)
        local current = currentWeek == nil or p.week == currentWeek
        if not seen[key] then
          seen[key] = { key = key, encounterId = enc, difficultyId = diff, isCurrentWeek = current }
          list[#list + 1] = seen[key]
        elseif current then
          -- The Toolkit sends two weeks, the earlier one first.
          seen[key].isCurrentWeek = true
        end
      end
    end
  end
  local db = RF.Profile and RF.Profile.GetDB()
  if type(db) == "table" and type(db.livePush) == "table" then
    local pushWeek = currentWeek or liveWeek -- also for someone who never synced
    for key, p in pairs(db.livePush) do
      if type(p) == "table" and tonumber(p.encounterId) and not Reminders.PlanMerge.IsOldPush(p, liveWeek) then
        local enc, diff = tonumber(p.encounterId), tonumber(p.difficultyId) or 16
        -- Next week's draft can be pushed too. A pushed note has no week: it is for now.
        local current = pushWeek == nil or p.week == nil or p.week == pushWeek
        local known = seen[key]
        if not known then
          seen[key] = { key = key, encounterId = enc, difficultyId = diff, isCurrentWeek = current }
          list[#list + 1] = seen[key]
        elseif current and not known.isCurrentWeek then
          -- Pushed over last week's synced plan.
          local _, source = Reminders.PlanMerge.SelectActivePlan(enc, diff)
          known.isCurrentWeek = source == "livePush"
        end
      end
    end
  end
  local lineKeys = Reminders.PlanMerge.ListLineKeys(db)
  for i = 1, #lineKeys do
    local key = lineKeys[i]
    local enc, diff = string.match(key, "^(%d+)%-(%d+)$")
    enc = tonumber(enc)
    if enc and enc > 0 and not seen[key] then
      seen[key] = true
      list[#list + 1] = {
        key = key,
        encounterId = enc,
        difficultyId = tonumber(diff),
        isCurrentWeek = false,
        ownLinesOnly = true,
      }
    end
  end
  table.sort(list, function(a, b)
    if a.ownLinesOnly ~= b.ownLinesOnly then
      return b.ownLinesOnly == true
    end
    if a.isCurrentWeek ~= b.isCurrentWeek then
      return a.isCurrentWeek
    end
    if a.encounterId ~= b.encounterId then
      return a.encounterId < b.encounterId
    end
    return a.difficultyId < b.difficultyId
  end)
  return list
end

--- This raid week's plan in numbers, for Overview: `bosses`, `mine` (reminders this
--- raider gets, over all of them) and `changedAt` (its last edit, server time).
--- `older`: with no plan for this week, an earlier one plays.
function Engine.WeekSummary()
  local PlanMerge = Reminders.PlanMerge
  local identity = RF.GetPlayerIdentity()
  local out = { bosses = 0, mine = 0, changedAt = nil, older = false }
  local liveWeek, counted = PlanMerge.CurrentRaidWeek(), {}
  for _, boss in ipairs(Engine.ListAvailableBosses()) do
    local plan, _, timeline = PlanMerge.SelectActivePlan(boss.encounterId, boss.difficultyId)
    if plan and boss.isCurrentWeek then
      if not counted[boss.encounterId] then -- once for Heroic and Mythic
        counted[boss.encounterId] = true
        out.bosses = out.bosses + 1
      end
      out.mine = out.mine + #PlanMerge.CompilePlan(plan, timeline, identity, { bossKey = boss.key })
      local changedAt = (tonumber(plan.planRev) or 0) / 1000000
      if changedAt > (out.changedAt or 0) then out.changedAt = changedAt end
    elseif plan and type(plan.week) == "string" and liveWeek and plan.week < liveWeek then
      out.older = true
    end
  end
  return out
end

--- Switch active boss plan manually via `/tk boss [id|next]` (C17).
function Engine.SelectBoss(arg)
  local bosses = Engine.ListAvailableBosses()
  if #bosses == 0 then
    RF.Print("No boss plans loaded in Data.lua or livePush.")
    return false
  end
  local trimmed = RF.Trim(tostring(arg or ""))
  if trimmed ~= "" then
    -- Picking a boss ends `/tk test` or a simulation, so the pick is what stays.
    Engine.CancelTest()
  end
  if trimmed == "" then
    local parts = {}
    for i = 1, #bosses do
      local b = bosses[i]
      local mark = (b.encounterId == runtime.encounterId and b.difficultyId == runtime.difficultyId) and "*" or ""
      parts[#parts + 1] = mark .. b.key
    end
    RF.Print("Loaded bosses: " .. table.concat(parts, ", ") .. " (use /tk boss <id> or /tk boss next)")
    return true
  end
  if string.lower(trimmed) == "next" then
    local idx = 1
    for i = 1, #bosses do
      if bosses[i].encounterId == runtime.encounterId and bosses[i].difficultyId == runtime.difficultyId then
        idx = (i % #bosses) + 1
        break
      end
    end
    local target = bosses[idx]
    Engine.LoadBoss(target.encounterId, target.difficultyId, nil, true)
    RF.Print("Active boss plan set to " .. target.key)
    return true
  end
  local encNum = tonumber(trimmed)
  local instDiff = currentInstanceDifficulty()
  for i = 1, #bosses do
    local b = bosses[i]
    if b.key == trimmed or (encNum and b.encounterId == encNum and (not instDiff or b.difficultyId == instDiff)) then
      Engine.LoadBoss(b.encounterId, b.difficultyId, nil, true)
      RF.Print("Active boss plan set to " .. b.key)
      return true
    end
  end
  if encNum then
    for i = 1, #bosses do
      if bosses[i].encounterId == encNum then
        Engine.LoadBoss(bosses[i].encounterId, bosses[i].difficultyId, nil, true)
        RF.Print("Active boss plan set to " .. bosses[i].key)
        return true
      end
    end
  end
  RF.PrintError("No plan found for boss '" .. trimmed .. "'.")
  return false
end

--- Pick a default preview plan when out of combat, preferring current raid
--- instance difficulty & current raid week over an arbitrary `plans[1]` (C17).
function Engine.LoadDefaultPreview()
  local bosses = Engine.ListAvailableBosses()
  if #bosses > 0 then
    local instDiff = currentInstanceDifficulty()
    if instDiff then
      for i = 1, #bosses do
        if bosses[i].difficultyId == instDiff and bosses[i].isCurrentWeek then
          return Engine.LoadBoss(bosses[i].encounterId, bosses[i].difficultyId, nil, false)
        end
      end
      for i = 1, #bosses do
        if bosses[i].difficultyId == instDiff then
          return Engine.LoadBoss(bosses[i].encounterId, bosses[i].difficultyId, nil, false)
        end
      end
    end
    return Engine.LoadBoss(bosses[1].encounterId, bosses[1].difficultyId, nil, false)
  end
  -- Only an untagged paste is left to show (bosses with lines of their own are listed above).
  if #Reminders.PlanMerge.ListPastedKeys() > 0 then
    return Engine.LoadBoss(0, 16, nil, false)
  end
  stopGlows()
  runtime.plan = nil
  runtime.planSource = nil
  runtime.timeline = nil
  runtime.encounterId = nil
  runtime.difficultyId = nil
  runtime.bossExplicit = false
  runtime.reminders = {}
  runtime.allLines = {}
  runtime.staticLines = {}
  runtime.assignments = {}
  runtime.pasteInfo = nil
  if Reminders.Display and Reminders.Display.RenderNote then
    Reminders.Display.RenderNote(runtime, 0)
  end
end

function Engine.StartSession(encounterId, difficultyId, now, identityOverride)
  -- A real pull: a test or simulation goes first, its queued speech with it.
  Engine.CancelTest()
  local t = now or RF.Now()
  Engine.LoadBoss(encounterId, difficultyId, identityOverride, true)
  wake()
  runtime.active = true
  runtime.testMode = false
  runtime.preTest = nil
  runtime.pullCountdownEndAt = 0
  runtime.startedAt = t
  runtime.phase = 1
  runtime.phaseStartedAt = { [1] = t }
  runtime.firedCues = {}
  runtime.firedCountdowns = {}
  runtime.countedAloud = {}
  runtime.firedWarnings = {}
  runtime.warnedAt = nil
  runtime.activeVisible = {}
end

--- Recover an in-progress encounter after a mid-pull `/reload`, pre-marking
--- already-passed cues so stale audio never replays.
function Engine.RecoverSession(encState, now, identityOverride)
  if type(encState) ~= "table" or not encState.encounterId then
    return false
  end
  local t = now or RF.Now()
  Engine.LoadBoss(encState.encounterId, encState.difficultyId or 16, identityOverride, true)
  wake()
  runtime.active = true
  runtime.testMode = false
  runtime.preTest = nil
  runtime.pullCountdownEndAt = 0
  runtime.startedAt = encState.startedAt or t
  runtime.phase = tonumber(encState.phase) or 1
  runtime.phaseStartedAt = { [1] = runtime.startedAt }
  if runtime.phase > 1 then
    runtime.phaseStartedAt[runtime.phase] = encState.phaseStartedAt or t
  end
  runtime.firedCues = {}
  runtime.firedCountdowns = {}
  runtime.countedAloud = {}
  runtime.firedWarnings = {}
  runtime.warnedAt = nil
  runtime.activeVisible = {}
  for i = 1, #runtime.reminders do
    local rem = runtime.reminders[i]
    local remaining = Engine.RemainingFor(rem, t)
    if remaining ~= nil and remaining < -0.5 then
      runtime.firedCues[rem.id] = true
    end
  end
  return true
end

function Engine.SetPhase(phaseNum, now, source)
  local n = tonumber(phaseNum)
  if not n or not runtime.active then
    return
  end
  local t = now or RF.Now()
  -- A start a boss mod or Blizzard's own timers told us, not a saved time's guess.
  local isReal = source == "bigwigs" or source == "dbm" or source == "timers"
  runtime.phase = n
  -- A real start replaces an earlier static timeline phase start (C6).
  local guess = runtime.phaseStartedAt[n]
  if not guess or isReal then
    runtime.phaseStartedAt[n] = t
  end
  if isReal then
    -- The saved times were ahead of the fight: those phases haven't started yet.
    for stage in pairs(runtime.phaseStartedAt) do
      if stage > n then
        runtime.phaseStartedAt[stage] = nil
      end
    end
    -- Nor were this phase's lines due yet that a saved time already played: they play
    -- again, unless the guess was right to about a second.
    for i = 1, (guess and math.abs(t - guess) <= SAME_START_SECONDS) and 0 or #runtime.reminders do
      local rem = runtime.reminders[i]
      if rem.timer == "phase" and (rem.stage or rem.ph) == n and (Engine.RemainingFor(rem, t) or -1) >= 0 then
        runtime.firedCues[rem.id] = nil
        runtime.firedCountdowns[rem.id] = nil
        runtime.countedAloud[rem.id] = nil
        runtime.firedWarnings[rem.id] = nil
      end
    end
  end
end

function Engine.StartPullCountdown(seconds, now)
  local sec = tonumber(seconds) or 0
  if runtime.testMode then
    if sec <= 0 then
      return -- nothing to call off: a test has no countdown of its own
    end
    Engine.CancelTest()
  end
  if sec <= 0 then
    runtime.pullCountdownEndAt = 0
    if not runtime.active then
      stopGlows()
    end
    if not runtime.active and Reminders.Display and Reminders.Display.ClearReminders then
      Reminders.Display.ClearReminders()
    end
    return
  end
  local t = now or RF.Now()
  local running = runtime.pullCountdownEndAt
  runtime.pullCountdownEndAt = t + sec
  wake()
  -- One pull timer reaches us up to four times (our own call, the game's, the boss
  -- mod's and the raid's): what was said stays said.
  if running > t and math.abs(t + sec - running) <= SAME_PULL_SECONDS then
    return
  end
  runtime.firedCues = {}
  runtime.firedCountdowns = {}
  runtime.countedAloud = {}
  runtime.firedWarnings = {}
  runtime.warnedAt = nil
end

-- One step of putting things back: an error is reported and the rest still runs.
local function safely(fn, ...)
  local ok, err = pcall(fn, ...)
  if not ok then
    RF.PrintError("Reminders: " .. tostring(err))
  end
end

function Engine.StopSession()
  local wasTest = runtime.testMode
  local preTest = runtime.preTest
  -- State first, so that nothing stays stuck when drawing throws.
  runtime.preTest = nil
  runtime.sim = nil
  runtime.active = false
  runtime.testMode = false
  runtime.pullCountdownEndAt = 0
  runtime.activeVisible = {}
  safely(stopGlows)
  if Reminders.Display then
    if Reminders.Display.ClearReminders then
      safely(Reminders.Display.ClearReminders)
    end
    if Reminders.Display.RenderNote then
      safely(Reminders.Display.RenderNote, runtime, 0)
    end
  end
  if not wasTest then
    return
  end
  -- A test or simulation also raised the rows and showed its Stop bar.
  if Reminders.Display and Reminders.Display.SetRaised then
    safely(Reminders.Display.SetRaised, false)
  end
  if RF.Widgets then
    safely(RF.Widgets.HideTestBar, "live")
  end
  -- Q6: `/tk test` loads sample rows into the runtime; put back what was there.
  if preTest then
    safely(Engine.LoadBoss, preTest.encounterId, preTest.difficultyId, nil, true)
  else
    safely(Engine.LoadDefaultPreview)
  end
  -- Last, so whoever shows the test sees things as they now are.
  RF.FireCallback("LIVE_TEST_CHANGED", false)
end

--- Seconds a reminder without a countdown of its own is warned before; 0 is not at
--- all. The spoken numbers are asked for (`audio.countdownEvery`); whoever picked the
--- warning sound gets it before every reminder.
function Engine.DefaultCountdown()
  if getSetting("audio.warnStyle", "countdown") ~= "sound" and getSetting("audio.countdownEvery", false) ~= true then
    return 0
  end
  return tonumber(getSetting("audio.countdownFrom", 5)) or 5
end

-- How fast a simulation runs; kept until the interface reloads.
Engine.SIM_SPEEDS = { 1, 2, 5, 10 }
local VOICE_SPEED = 2 -- faster than this the voice would fall behind
local simSpeed = 1

--- `now` on the clock reminders run on: the game's, or a simulation's own.
function Engine.Clock(now)
  local t, sim = now or RF.Now(), runtime.sim
  if not sim then
    return t
  end
  return sim.at + (t - sim.real) * simSpeed
end

function Engine.GetSimSpeed()
  return simSpeed
end

--- Also while one runs: it goes on from where it is.
function Engine.SetSimSpeed(speed, now)
  local sim = runtime.sim
  if sim then
    local t = now or RF.Now() -- one reading: a second would be a moment later
    sim.at, sim.real = Engine.Clock(t), t
  end
  simSpeed = tonumber(speed) or 1
end

--- What comes in those last seconds: numbers aloud, or the sound picked in `/tk`.
function Engine.WarningName()
  return getSetting("audio.warnStyle", "countdown") == "sound" and "Warning sound" or "Spoken countdown"
end

--- Compute remaining seconds for a reminder entry given current runtime clocks.
--- Returns `remaining` (number) or `nil` if the reminder's phase hasn't started yet.
function Engine.RemainingFor(rem, now)
  local t = now or RF.Now()
  -- Pre-pull reminder (`time < 0`, GQ-7 NSRT v12.1.31): active only during pull countdown.
  if rem.prePull == true or (tonumber(rem.t) and tonumber(rem.t) < 0) then
    if runtime.active or runtime.pullCountdownEndAt <= 0 then
      return nil
    end
    -- e.g. `time:-5` fires 5s before pullEndAt.
    return (runtime.pullCountdownEndAt + (tonumber(rem.t) or 0)) - t
  end
  if not runtime.active then
    return nil
  end
  if rem.timer == "phase" and (rem.ph or 1) > 1 then
    local pStart = runtime.phaseStartedAt[rem.stage or rem.ph]
    if not pStart then
      return nil
    end
    return (pStart + (rem.pt or 0)) - t
  end
  return (runtime.startedAt + (rem.t or rem.absT or 0)) - t
end

-- A countdown number is skipped when a callout is due sooner than this after it. A
-- reminder's own "1" comes 0.85s before its callout; the rest is room for slow frames.
local NUMBER_CLEARANCE = 0.6
-- A callout earlier than this takes the place of the "1" (a tick can be late, too).
local ZERO_CUE_MAX = 0.3

local NOTHING = {}
local rowPool = {}
local visible = {}
local events = {}

local function bySoonest(a, b)
  if a.remaining ~= b.remaining then
    return a.remaining < b.remaining
  end
  return tostring(a.entry.id) < tostring(b.entry.id)
end

local function truncate(list, size)
  for i = #list, size + 1, -1 do
    list[i] = nil
  end
end

-- A simulation has no boss mod, and `CheckTimelinePhases` needs a real encounter:
-- start the saved timeline's phases as playback reaches them.
local function advanceSimPhases(t)
  local phases = runtime.timeline and runtime.timeline.phases
  if type(phases) ~= "table" then
    return
  end
  local elapsed = t - runtime.startedAt
  for i = 1, #phases do
    local p = phases[i]
    if type(p) == "table" and type(p.n) == "number" and type(p.t) == "number" then
      local stage = p.stage or p.n
      if stage > runtime.phase and elapsed >= p.t then
        runtime.phase = stage
        runtime.phaseStartedAt[stage] = runtime.startedAt + p.t
      end
    end
  end
end

--- Evaluate active reminders at timestamp `now`:
---   * Updates `runtime.activeVisible` with upcoming reminders inside `lookahead`
---     (up to `maxVisible`), keeping expired reminders visible for a brief 1.2s
---     "NOW!" flash before pruning.
---   * Fires `5..1` countdown ticks and on-time audio cues via `RoomForty.Audio`
---     ONLY for personal (`rem.isMine`) reminders (never teammates' shared CDs).
---   * Glows `rem.glowUnits` raid frames while a personal reminder is in its window.
--- Returns `activeVisible`, `eventsFired` (for unit test assertions). Both tables and
--- their rows are REUSED by the next call: read them, never keep them.
function Engine.Evaluate(now)
  local t = now or RF.Now()
  local sim = runtime.sim
  if sim and not runtime.active and t >= runtime.startedAt then
    -- The simulated pull, after its countdown.
    stopGlows()
    runtime.active = true
    runtime.pullCountdownEndAt = 0
  end
  local inPullCountdown = (not runtime.active) and (runtime.pullCountdownEndAt > 0)
  if inPullCountdown and t > (runtime.pullCountdownEndAt + 1.5) then
    runtime.pullCountdownEndAt = 0
    inPullCountdown = false
    stopGlows()
    if Reminders.Display and Reminders.Display.ClearReminders then
      Reminders.Display.ClearReminders()
    end
  end
  if not runtime.active and not inPullCountdown then
    return NOTHING, NOTHING
  end
  if not RF.IsModuleEnabled("Reminders") then
    -- Turned off without `OnDisable` (guild defaults can): the session ends here.
    Reminders:OnDisable()
    return NOTHING, NOTHING
  end

  -- Advance static timeline phase fallback when no boss mod has taken over.
  if runtime.active and not runtime.testMode and RF.EncounterBus and runtime.timeline and runtime.timeline.phases then
    RF.EncounterBus.CheckTimelinePhases(runtime.timeline.phases, t)
  elseif sim and runtime.active then
    advanceSimPhases(t)
  end

  local defaultLookahead = tonumber(getSetting("reminders.lookahead", 8)) or 8
  local maxVisible = tonumber(getSetting("reminders.maxVisible", 6)) or 6
  local defaultCountdown = Engine.DefaultCountdown()
  local glowEnabled = RF.Glow ~= nil and getSetting("reminders.glowUnits", true) ~= false
  local countdownLead = RF.Audio and RF.Audio.GetCountdownLead() or 0
  local warnWithSound = getSetting("audio.warnStyle", "countdown") == "sound"
  local warnEnabled = getSetting("audio.countdownEnabled", true) ~= false
  -- A faster simulation keeps what still makes sense: the voice up to 2x, numbers
  -- (one a second) only at normal speed, sound files always.
  local mute = sim ~= nil and simSpeed > VOICE_SPEED
  local uncounted = sim ~= nil and simSpeed > 1
  -- Only the soonest reminder counts down aloud; two at once would mix their numbers.
  local soonest, soonestLeft, soonestSec = nil, nil, nil
  local nextCueIn = math.huge
  local countdownEnds = false
  local visibleCount = 0
  truncate(events, 0)

  for i = 1, #runtime.reminders do
    local rem = runtime.reminders[i]
    local remaining = Engine.RemainingFor(rem, t)
    if remaining ~= nil then
      local lookahead = tonumber(rem.duration) or defaultLookahead
      local inWindow = remaining <= lookahead and remaining >= -1.2
      if inWindow then
        visibleCount = visibleCount + 1
        local row = rowPool[visibleCount]
        if not row then
          row = {}
          rowPool[visibleCount] = row
        end
        row.entry = rem
        row.remaining = remaining
        row.lookahead = lookahead
        row.progress = math.max(0, math.min(1, 1 - (remaining / math.max(0.1, lookahead))))
        row.urgent = remaining <= 3.0
        visible[visibleCount] = row
      end

      if rem.glowUnits and rem.isMine then
        local wantGlow = inWindow and glowEnabled
        if wantGlow and not runtime.activeGlows[rem.id] then
          runtime.activeGlows[rem.id] = true
          RF.Glow.Start(rem.id, rem.glowUnits, rem.colors)
        elseif not wantGlow and runtime.activeGlows[rem.id] then
          runtime.activeGlows[rem.id] = nil
          if RF.Glow then
            RF.Glow.Stop(rem.id)
          end
        end
      end

      -- Audio cues & countdowns fire ONLY for personal reminders (`rem.isMine`),
      -- never for teammates when `reminders.showShared` is enabled.
      if rem.isMine and not rem.muted then
        local cdFrom = tonumber(rem.countdown) or defaultCountdown
        local cueAt = tonumber(rem.ttsTimer) or CUE_LEAD
        local untilTick = remaining - countdownLead
        if warnWithSound then
          -- One sound at the warning time instead of spoken numbers; skipped when the
          -- callout itself is already due.
          if warnEnabled and cdFrom and cdFrom >= 1 and remaining <= cdFrom and remaining > cueAt
            and not runtime.firedWarnings[rem.id] then
            runtime.firedWarnings[rem.id] = true
            -- Reminders warning together share one sound (`#288 N2`), also a few
            -- ticks apart. A clock that jumped back starts over.
            local last = runtime.warnedAt
            if RF.Audio and not (last and t >= last and t - last < WARN_SHARE_SECONDS) then
              runtime.warnedAt = t
              RF.Audio.PlayWarningSound("Reminders")
            end
            events[#events + 1] = { kind = "warn", id = rem.id }
          end
        elseif cdFrom and cdFrom >= 1 and untilTick > 0 and untilTick <= cdFrom
          -- No numbers once the callout is due or said (`ttsTimer` can put it first).
          and remaining > cueAt and not runtime.firedCues[rem.id] then
          local sec = math.ceil(untilTick)
          if sec >= 1 and sec <= cdFrom then
            -- Lowest second already counted for this reminder: each one fires once.
            local lastSec = runtime.firedCountdowns[rem.id]
            local isNew = not lastSec or sec < lastSec
            if isNew then
              runtime.firedCountdowns[rem.id] = sec
            end
            if not soonestLeft or remaining < soonestLeft then
              soonest, soonestLeft, soonestSec = rem, remaining, isNew and sec or nil
            end
          end
        end

        -- The 0 comes as long before the line as a callout does. A callout early enough
        -- to take the "1" cut the countdown short, and then it has no 0.
        if runtime.countedAloud[rem.id] and remaining <= CUE_LEAD then
          runtime.countedAloud[rem.id] = nil
          countdownEnds = countdownEnds or (remaining >= -0.5 and cueAt <= ZERO_CUE_MAX)
        end

        -- On-time main audio cue (supports `TTSTimer` lead-time override and `time == 0` phase-start).
        local cueThreshold = tonumber(rem.ttsTimer) or CUE_LEAD
        if remaining <= cueThreshold and remaining >= -1.0 and not runtime.firedCues[rem.id] then
          runtime.firedCues[rem.id] = true
          local speech = rem.ttsText or (Reminders.NoteParser and Reminders.NoteParser.ToSpeechText(rem.text)) or rem.text
          if RF.Audio then
            local clip = mute and RF.Sounds and RF.Sounds.VoiceClip(rem.soundName) or nil
            RF.Audio.PlayCue({
              module = "Reminders",
              soundName = not clip and rem.soundName or nil,
              noFallback = rem.noSound or (mute and (clip ~= nil or not rem.ttsDisabled)) or nil,
              ttsText = speech,
              ttsDisabled = rem.ttsDisabled == true or mute,
            })
          end
          events[#events + 1] = { kind = "cue", id = rem.id, text = speech }
        elseif remaining > cueThreshold and not runtime.firedCues[rem.id] then
          nextCueIn = math.min(nextCueIn, remaining - cueThreshold)
        end
      end
    end
  end

  -- Numbers are requested `countdownLead` early, so look that much further ahead.
  local clearance = NUMBER_CLEARANCE
  if soonestSec and RF.Audio then
    clearance = math.max(clearance, RF.Audio.CountdownLength(soonestSec))
  end
  if soonestSec and not uncounted and nextCueIn >= clearance + countdownLead then
    if RF.Audio and RF.Audio.PlayCountdownTick(soonestSec, "Reminders") then
      runtime.countedAloud[soonest.id] = true
    end
    events[#events + 1] = { kind = "countdown", id = soonest.id, sec = soonestSec }
  end

  if countdownEnds and RF.Audio then
    RF.Audio.PlayCountdownEnd("Reminders")
    events[#events + 1] = { kind = "zero" }
  end

  truncate(visible, visibleCount)
  table.sort(visible, bySoonest)
  truncate(visible, maxVisible)

  runtime.activeVisible = visible

  if Reminders.Display then
    if Reminders.Display.RenderReminders then
      Reminders.Display.RenderReminders(visible)
    end
    if runtime.active and Reminders.Display.RenderNote then
      Reminders.Display.RenderNote(runtime, t - runtime.startedAt, true)
    end
  end

  -- Auto-stop a test after its synthetic reminders, a simulation after the fight.
  if runtime.testMode and (t - runtime.startedAt) > (sim and sim.endAt or TEST_SECONDS) then
    Engine.StopSession()
    RF.Print(sim and "Simulation finished." or "Live reminder test complete.")
  end

  return visible, events
end

function Engine.IsTestRunning()
  return runtime.testMode == true
end

--- Stop a running `/tk test` at once, voice included. False when none is running.
function Engine.CancelTest()
  if not runtime.testMode then
    return false
  end
  local simulating = runtime.sim ~= nil
  Engine.StopSession()
  if RF.Audio then
    RF.Audio.ClearTTSQueue()
  end
  RF.Print(simulating and "Simulation stopped." or "Live reminder test stopped.")
  return true
end

function Engine.IsSimulating()
  return runtime.sim ~= nil
end

--- `CancelTest` for a simulation only: a running `/tk test` is left alone.
function Engine.StopSimulation()
  return runtime.sim ~= nil and Engine.CancelTest()
end

--- `/tk test` and the Settings button: start, or stop when one is already running.
function Engine.HandleTestCommand(arg)
  if RF.IsCancelWord(arg) then
    if not Engine.CancelTest() then
      RF.Print("No reminder test is running.")
    end
    return
  end
  if Engine.CancelTest() then
    return
  end
  if RF.Preview and RF.Preview.IsActive() then
    RF.Preview.Exit()
  end
  Engine.RunLiveTest()
end

-- What `/tk test` and a simulation share: they take the runtime over until
-- `StopSession` loads the boss that was there again. The plan is a stand-in for
-- encounter 0, so a ready check has nothing to push.
local function takeOver(startedAt, difficultyId, reminders)
  if not runtime.testMode then
    runtime.preTest = (runtime.bossExplicit and runtime.encounterId)
        and { encounterId = runtime.encounterId, difficultyId = runtime.difficultyId }
      or nil
  end
  wake()
  runtime.active = true
  runtime.testMode = true
  runtime.pullCountdownEndAt = 0
  runtime.encounterId = 0
  runtime.difficultyId = difficultyId
  runtime.bossExplicit = false
  runtime.plan = { encounterId = 0, difficultyId = difficultyId, planRev = 0 }
  runtime.planSource = "test"
  runtime.timeline = nil
  runtime.reminders = reminders
  runtime.allLines = reminders
  runtime.staticLines = {}
  runtime.assignments = {}
  runtime.pasteInfo = nil
  runtime.startedAt = startedAt
  runtime.phase = 1
  runtime.phaseStartedAt = { [1] = startedAt }
  runtime.firedCues = {}
  runtime.firedCountdowns = {}
  runtime.countedAloud = {}
  runtime.firedWarnings = {}
  runtime.warnedAt = nil
  runtime.activeVisible = {}
  stopGlows()
end

local function announceTest(barLabel)
  if RF.Widgets then
    RF.Widgets.ShowTestBar("live", barLabel, Engine.CancelTest)
  end
  RF.FireCallback("LIVE_TEST_CHANGED", true)
end

--- Run `/tk test` 30-second synthetic reminder simulation out of raid.
function Engine.RunLiveTest(now)
  Engine.StopSimulation()
  if runtime.active and not runtime.testMode then
    RF.PrintError("Reminder test is not available during a boss pull.")
    return false
  end
  if not RF.IsModuleEnabled("Reminders") then
    RF.PrintError("Reminders are turned off in /tk settings.")
    return false
  end
  if type(InCombatLockdown) == "function" and InCombatLockdown() then
    RF.PrintError("Not in combat.")
    return false
  end
  local t = now or RF.Now()
  -- Spaced so each countdown starts after the previous callout has been spoken.
  local sample = {
    { id = "test-1", kind = "cd", isMine = true, ownerName = "You", timer = "pull", ph = 1, pt = 4, t = 4, absT = 4, spellId = 62618, text = "Power Word: Barrier", countdown = 3, duration = 8 },
    { id = "test-2", kind = "note", isMine = true, ownerName = "Everyone", timer = "pull", ph = 1, pt = 12, t = 12, absT = 12, text = "Stack on {rt1} for Soak", countdown = 3, duration = 8 },
    { id = "test-3", kind = "cd", isMine = true, ownerName = "You", timer = "pull", ph = 1, pt = 25, t = 25, absT = 25, spellId = 31821, text = "Aura Mastery + Healthstone", countdown = 10, duration = 10 },
  }
  takeOver(t, 16, sample)
  runtime.staticLines = { "Live Test Mode — drag frames with /tk move" }
  RF.Print("Running 30s live reminder test. Esc or /tk test stops it.")
  announceTest("REMINDER TEST RUNNING")
  Engine.Evaluate(t)
  return true
end

-- ---- Simulate (`/tk timeline`) ---------------------------------------------

local function simulationBlocked()
  if not RF.IsModuleEnabled("Reminders") then
    return "Reminders are turned off in /tk settings."
  end
  local bus = RF.EncounterBus and RF.EncounterBus.GetState()
  if (runtime.active and not runtime.testMode) or (bus and bus.inEncounter)
    or RF.EncounterInProgress() then
    return "Not during a boss pull."
  end
  if type(InCombatLockdown) == "function" and InCombatLockdown() then
    return "Not in combat."
  end
  -- A test's own countdown is not a pull timer: starting again replaces it.
  if (runtime.pullCountdownEndAt > 0 and not runtime.testMode) or (bus and bus.pullEndAt > RF.Now()) then
    return "A pull timer is running."
  end
  if RF.ReadyCheck and RF.ReadyCheck.IsReadyCheckActive and RF.ReadyCheck.IsReadyCheckActive() then
    return "A ready check is open."
  end
  return nil
end

-- The phases the saved timeline gives a time for: a line in another never plays.
local function timedPhases(timeline)
  local phases = type(timeline) == "table" and timeline.phases or nil
  local reached = { [1] = true }
  for i = 1, #(phases or {}) do
    if type(phases[i]) == "table" and type(phases[i].n) == "number" then
      reached[phases[i].n] = true
    end
  end
  return reached
end

local function canPlay(line, reached)
  return line.timer ~= "phase" or reached[line.ph or 1] == true
end

-- When the last reminder that can play, or the saved fight, is over.
local function simulationEnd(lines, timeline)
  local reached = timedPhases(timeline)
  local last = type(timeline) == "table" and tonumber(timeline.duration) or 0
  for i = 1, #lines do
    local line = lines[i]
    if canPlay(line, reached) then
      last = math.max(last, tonumber(line.absT) or 0)
    end
  end
  return last + SIM_TAIL
end

-- What a pull from 0:00 would have played before `t` counts as played: callouts,
-- countdown numbers and warning sounds. A line right at `t` still plays.
local function markPlayed(t)
  local countdownFrom = Engine.DefaultCountdown()
  local lead = RF.Audio and RF.Audio.GetCountdownLead() or 0
  for i = 1, #runtime.reminders do
    local rem = runtime.reminders[i]
    local remaining = Engine.RemainingFor(rem, t)
    if remaining ~= nil then
      if remaining < (tonumber(rem.ttsTimer) or CUE_LEAD) - CUE_LEAD - 0.001 then
        runtime.firedCues[rem.id] = true
      end
      if remaining < (tonumber(rem.countdown) or countdownFrom) - 0.001 then
        runtime.firedWarnings[rem.id] = true
      end
      -- `Evaluate` says numbers below this one only: the rest were due already.
      runtime.firedCountdowns[rem.id] = math.floor(remaining - lead + 0.001) + 1
    end
  end
end

--- Play this raider's reminders for a boss from `from` seconds after the pull
--- (negative: during the pull countdown) as a pull would: the same compiled lines,
--- and the saved timeline's phases. Returns true, or false and why not. It ends
--- through `CancelTest`, or by itself after the fight.
function Engine.StartSimulation(encounterId, difficultyId, from, now)
  local why = simulationBlocked()
  if why then
    return false, why
  end
  -- No boss would read as the untagged paste ("0-16") and play that.
  if (tonumber(encounterId) or 0) <= 0 then
    return false, "No boss to play yet."
  end
  local Practice = Reminders.TimelinePractice
  local plan, _, timeline, db
  if Practice and Practice.Is(encounterId) then
    plan, timeline, db = Practice.Get(difficultyId)
  else
    plan, _, timeline = Reminders.PlanMerge.SelectActivePlan(encounterId, difficultyId)
  end
  local bossKey = Reminders.PlanMerge.BossKey(encounterId, difficultyId)
  local lines, allLines, staticLines = compilePlan(plan, timeline, bossKey, RF.GetPlayerIdentity(), db)
  if #lines == 0 then
    return false, "No reminders of yours to play on this boss."
  end
  local reached, playable = timedPhases(timeline), false
  for i = 1, #lines do
    playable = playable or canPlay(lines[i], reached)
  end
  if not playable then
    return false, "Your reminders are in phases the saved timeline has no time for."
  end
  Engine.CancelTest()
  if RF.Preview and RF.Preview.IsActive() then
    RF.Preview.Exit()
  end
  from = tonumber(from) or 0
  local t = now or RF.Now()
  local ok, err = pcall(function()
    takeOver(t - from, difficultyId, lines)
    runtime.sim = { endAt = from + SIM_TAIL, at = t, real = t }
    runtime.allLines, runtime.staticLines, runtime.timeline = allLines, staticLines, timeline
    runtime.sim.endAt = math.max(simulationEnd(lines, timeline), from + SIM_TAIL)
    if from < 0 then
      -- The pull countdown first: `Evaluate` starts the pull at 0:00.
      runtime.active = false
      runtime.pullCountdownEndAt = runtime.startedAt
    else
      advanceSimPhases(t)
    end
    markPlayed(t)
    if Reminders.Display then
      if Reminders.Display.SetRaised then
        Reminders.Display.SetRaised(true)
      end
      if Reminders.Display.RenderNote then
        Reminders.Display.RenderNote(runtime, t - runtime.startedAt)
      end
    end
    announceTest("SIMULATING THE FIGHT")
    Engine.Evaluate(t)
  end)
  if not ok then
    Engine.CancelTest()
    RF.PrintError("Simulation failed: " .. tostring(err))
    return false, "The simulation failed to start."
  end
  return true
end

--- The ticker's step. An error must not leave a simulation behind (reminders
--- raised, the loaded boss gone), so that one is caught and ends it.
function Engine.Tick(now)
  if not runtime.sim then
    Engine.Evaluate(now)
    return
  end
  local ok, err = pcall(Engine.Evaluate, Engine.Clock(now))
  if not ok then
    Engine.CancelTest()
    RF.PrintError("Simulation failed: " .. tostring(err))
  end
end

--- Zone changes pick a new default boss; combat or a pull ends a test or simulation.
function Engine.OnGameEvent(event)
  if event == "PLAYER_REGEN_DISABLED" or event == "ENCOUNTER_START" then
    Engine.CancelTest()
  elseif event == "ZONE_CHANGED_NEW_AREA" and not runtime.active and not runtime.testMode
    and not runtime.bossExplicit and RF.IsModuleEnabled("Reminders") then
    Engine.LoadDefaultPreview()
  end
end

-- ---- Live WoW Runtime Hooks ------------------------------------------------

function Reminders:OnEnable()
  -- Turned back on during a pull: go on where the fight is.
  local bus = RF.EncounterBus and RF.EncounterBus.GetState()
  if bus and bus.inEncounter and Engine.RecoverSession(bus) then
    return
  end
  Engine.LoadDefaultPreview()
end

function Reminders:OnDisable()
  Engine.CancelTest() -- `/tk test` or a simulation, queued speech included
  Engine.StopSession()
  if Reminders.Display and Reminders.Display.HideAll then
    Reminders.Display.HideAll()
  end
end

-- A profile switch or a settings reset turns the module off and on without
-- `OnDisable` and `OnEnable`.
local function followModuleSwitch()
  if not RF.IsModuleEnabled("Reminders") then
    Reminders:OnDisable()
    return
  end
  local bus = RF.EncounterBus and RF.EncounterBus.GetState()
  if not runtime.active and bus and bus.inEncounter and Engine.RecoverSession(bus) then
    return
  end
  Engine.Reload()
end

if RF.IsWoW then
  RF.RegisterCallback("CORE_READY", Engine, function()
    if RF.IsModuleEnabled("Reminders") and not runtime.active then
      Engine.LoadDefaultPreview()
    end
  end)

  RF.RegisterCallback("ENCOUNTER_STARTED", Engine, function(_, encState)
    if RF.IsModuleEnabled("Reminders") and encState then
      Engine.StartSession(encState.encounterId, encState.difficultyId)
    end
  end)

  RF.RegisterCallback("ENCOUNTER_RECOVERED", Engine, function(_, encState)
    if RF.IsModuleEnabled("Reminders") and encState then
      Engine.RecoverSession(encState)
    end
  end)

  RF.RegisterCallback("PHASE_CHANGED", Engine, function(_, phaseNum, startedAt, source)
    Engine.SetPhase(phaseNum, startedAt, source)
  end)

  RF.RegisterCallback("ENCOUNTER_ENDED", Engine, function()
    Engine.StopSession()
  end)

  RF.RegisterCallback("PULL_STARTED", Engine, function(_, sec)
    Engine.CancelTest() -- `/tk test` or a simulation
    if RF.IsModuleEnabled("Reminders") and not runtime.active then
      Engine.StartPullCountdown(sec)
    end
  end)

  RF.RegisterCallback("PULL_CANCELED", Engine, function()
    Engine.StartPullCountdown(0)
  end)

  RF.RegisterCallback("RUN_LIVE_TEST", Engine, function(_, arg)
    Engine.HandleTestCommand(arg)
  end)

  -- Move on screen hides live reminders, so a test would go on as sound only.
  RF.RegisterCallback("PREVIEW_ENTERED", Engine, function()
    Engine.CancelTest()
  end)

  RF.RegisterCallback("SELECT_BOSS", Engine, function(_, arg)
    if Engine.SelectBoss(arg) and RF.Trim(tostring(arg or "")) ~= "" then
      Reminders.LivePush.OnPicked()
    end
  end)

  RF.RegisterCallback("PLAN_UPDATED", Engine, function(_, encId, diffId, extra)
    if not RF.IsModuleEnabled("Reminders") then
      return
    end
    if runtime.testMode then
      -- The test owns the runtime: the pushed boss is the one to put back.
      if not extra and encId and encId > 0 then
        runtime.preTest = { encounterId = encId, difficultyId = diffId }
      end
    elseif runtime.active or (extra and runtime.encounterId) then
      -- Mid-pull, only the plan of the boss and difficulty being fought may reload.
      -- Nor does an officer's send of another boss's plan change what is loaded.
      if runtime.encounterId == encId and (runtime.difficultyId or 16) == (diffId or 16) then
        Engine.LoadBoss(encId, diffId)
      end
    else
      Engine.LoadBoss(encId, diffId, nil, encId ~= nil and encId > 0)
    end
  end)

  RF.RegisterCallback("SETTING_CHANGED", Engine, function(_, key)
    if key == "modules.Reminders.enabled" then
      followModuleSwitch()
    elseif RF.IsModuleEnabled("Reminders") and (string.sub(tostring(key or ""), 1, 10) == "reminders."
      or string.sub(tostring(key or ""), 1, 5) == "note." or string.sub(tostring(key or ""), 1, 5) == "core.") then
      Engine.Reload()
    end
  end)

  RF.RegisterCallback("PROFILE_CHANGED", Engine, followModuleSwitch)

  RF.RegisterCallback("READY_CHECK_STARTED", Engine, function()
    Engine.CancelTest() -- `LivePush` does too: either may be called first
    Engine.ShowAssignments()
  end)

  ticker = CreateFrame("Frame")
  ticker:RegisterEvent("ZONE_CHANGED_NEW_AREA")
  ticker:RegisterEvent("PLAYER_REGEN_DISABLED")
  ticker:RegisterEvent("ENCOUNTER_START")
  ticker:SetScript("OnEvent", function(_, event)
    Engine.OnGameEvent(event)
  end)
  local accum = 0
  ticker:SetScript("OnUpdate", function(self, elapsed)
    if not runtime.active and runtime.pullCountdownEndAt <= 0 then
      self:Hide() -- its events still come
      return
    end
    accum = accum + elapsed
    if accum >= 0.05 then
      accum = 0
      Engine.Tick(RF.Now())
    end
  end)
end

return Engine
