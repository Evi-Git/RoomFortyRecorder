-- [RoomForty_Reminders] Encounter & Test Reminder Scheduler (Wave 6.1a).
--
-- Pure-logic scheduler (`Engine.Evaluate`) paired with WoW `OnUpdate` ticker
-- (0.05s cadence during encounters or `/rf test`). Fires `OGG > TTS > Sound`
-- cues and `5-4-3-2-1` countdowns via `RoomForty.Audio`.

local RF = _G.RoomForty
local Reminders = RF.GetModule("Reminders") or RF.RegisterModule("Reminders", {})
local Engine = {}
Reminders.Engine = Engine

local runtime = {
  active = false,
  testMode = false,
  encounterId = nil,
  difficultyId = nil,
  plan = nil,
  planSource = nil,
  timeline = nil,
  reminders = {},
  allLines = {},
  staticLines = {},
  startedAt = 0,
  phase = 1,
  phaseStartedAt = {},
  firedCues = {},
  firedCountdowns = {},
  activeVisible = {},
}

local function getSetting(key, fallback)
  if RF.Profile and RF.Profile.Get then
    local v = RF.Profile.Get(key)
    if v ~= nil then
      return v
    end
  end
  return fallback
end

function Engine.GetRuntime()
  return runtime
end

function Engine.GetActivePlan()
  return runtime.plan, runtime.planSource, runtime.timeline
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

--- Load a boss plan (e.g. on zone-in, boss preview, or encounter start).
function Engine.LoadBoss(encounterId, difficultyId, identityOverride)
  local plan, source, timeline = Reminders.PlanMerge.SelectActivePlan(encounterId, difficultyId)
  runtime.encounterId = encounterId
  runtime.difficultyId = difficultyId
  runtime.plan = plan
  runtime.planSource = source
  runtime.timeline = timeline

  local identity = identityOverride or RF.GetPlayerIdentity()
  local includeShared = getSetting("reminders.showShared", false)
  local compiled, allLines, staticLines = Reminders.PlanMerge.CompilePlan(plan, timeline, identity, {
    includeShared = includeShared,
  })
  runtime.reminders = compiled
  runtime.allLines = allLines
  runtime.staticLines = staticLines

  if Reminders.Display and Reminders.Display.RenderNote then
    Reminders.Display.RenderNote(runtime, 0)
  end
  return compiled, allLines, staticLines
end

--- Pick a default preview plan when out of combat (first plan in Data.lua or livePush).
function Engine.LoadDefaultPreview()
  local data = RF.GetData()
  if type(data) == "table" and type(data.plans) == "table" and #data.plans > 0 then
    local p = data.plans[1]
    return Engine.LoadBoss(p.encounterId, p.difficultyId)
  end
  local db = RF.Profile and RF.Profile.GetDB()
  if type(db) == "table" and type(db.livePush) == "table" then
    for _, p in pairs(db.livePush) do
      if type(p) == "table" and p.encounterId then
        return Engine.LoadBoss(p.encounterId, p.difficultyId or 16)
      end
    end
  end
  if type(db) == "table" and type(db.pastedNotes) == "table" then
    for _, p in pairs(db.pastedNotes) do
      if type(p) == "table" and p.encounterId ~= nil then
        return Engine.LoadBoss(p.encounterId, p.difficultyId or 16)
      end
    end
  end
  runtime.plan = nil
  runtime.reminders = {}
  runtime.allLines = {}
  runtime.staticLines = {}
  if Reminders.Display and Reminders.Display.RenderNote then
    Reminders.Display.RenderNote(runtime, 0)
  end
end

function Engine.StartSession(encounterId, difficultyId, now, identityOverride)
  local t = now or RF.Now()
  Engine.LoadBoss(encounterId, difficultyId, identityOverride)
  runtime.active = true
  runtime.testMode = false
  runtime.startedAt = t
  runtime.phase = 1
  runtime.phaseStartedAt = { [1] = t }
  runtime.firedCues = {}
  runtime.firedCountdowns = {}
  runtime.activeVisible = {}
end

function Engine.SetPhase(phaseNum, now)
  local n = tonumber(phaseNum)
  if not n or not runtime.active then
    return
  end
  local t = now or RF.Now()
  runtime.phase = n
  if not runtime.phaseStartedAt[n] then
    runtime.phaseStartedAt[n] = t
  end
end

function Engine.StopSession()
  runtime.active = false
  runtime.testMode = false
  runtime.activeVisible = {}
  if Reminders.Display then
    if Reminders.Display.ClearReminders then
      Reminders.Display.ClearReminders()
    end
    if Reminders.Display.RenderNote then
      Reminders.Display.RenderNote(runtime, 0)
    end
  end
end

--- Compute remaining seconds for a reminder entry given current runtime clocks.
--- Returns `remaining` (number) or `nil` if the reminder's phase hasn't started yet.
function Engine.RemainingFor(rem, now)
  local t = now or RF.Now()
  if rem.timer == "phase" and (rem.ph or 1) > 1 then
    local pStart = runtime.phaseStartedAt[rem.ph]
    if not pStart then
      return nil
    end
    return (pStart + (rem.pt or 0)) - t
  end
  return (runtime.startedAt + (rem.t or rem.absT or 0)) - t
end

--- Evaluate active reminders at timestamp `now`:
---   * Updates `runtime.activeVisible` with upcoming reminders inside `lookahead`
---     (up to `maxVisible`), keeping expired reminders visible for a brief 1.2s
---     "NOW!" flash before pruning.
---   * Fires `5..1` countdown ticks and on-time audio cues via `RoomForty.Audio`.
--- Returns `activeVisible`, `eventsFired` (for unit test assertions).
function Engine.Evaluate(now)
  if not runtime.active then
    return {}, {}
  end
  if not RF.IsModuleEnabled("Reminders") then
    return {}, {}
  end
  local t = now or RF.Now()

  -- Advance static timeline phase fallback when no boss mod has taken over.
  if not runtime.testMode and RF.EncounterBus and runtime.timeline and runtime.timeline.phases then
    RF.EncounterBus.CheckTimelinePhases(runtime.timeline.phases, t)
  end

  local defaultLookahead = tonumber(getSetting("reminders.lookahead", 8)) or 8
  local maxVisible = tonumber(getSetting("reminders.maxVisible", 6)) or 6
  local defaultCountdown = tonumber(getSetting("audio.countdownFrom", 5)) or 5
  local visible = {}
  local events = {}

  for i = 1, #runtime.reminders do
    local rem = runtime.reminders[i]
    local remaining = Engine.RemainingFor(rem, t)
    if remaining ~= nil then
      local lookahead = tonumber(rem.duration) or defaultLookahead
      if remaining <= lookahead and remaining >= -1.2 then
        visible[#visible + 1] = {
          entry = rem,
          remaining = remaining,
          lookahead = lookahead,
          progress = math.max(0, math.min(1, 1 - (remaining / math.max(0.1, lookahead)))),
          urgent = remaining <= 3.0,
        }
      end

      -- Auditory countdown (5..1)
      if not rem.muted then
        local cdFrom = tonumber(rem.countdown) or defaultCountdown
        if cdFrom and cdFrom >= 1 and remaining > 0 and remaining <= cdFrom then
          local sec = math.ceil(remaining)
          if sec >= 1 and sec <= cdFrom then
            local cdKey = rem.id .. ":" .. tostring(sec)
            if not runtime.firedCountdowns[cdKey] then
              runtime.firedCountdowns[cdKey] = true
              if RF.Audio then
                RF.Audio.PlayCountdownTick(sec, "Reminders")
              end
              events[#events + 1] = { kind = "countdown", id = rem.id, sec = sec }
            end
          end
        end

        -- On-time main audio cue (when crossing 0.15s)
        if remaining <= 0.15 and remaining >= -1.0 and not runtime.firedCues[rem.id] then
          runtime.firedCues[rem.id] = true
          local speech = rem.ttsText or (Reminders.NoteParser and Reminders.NoteParser.ToSpeechText(rem.text)) or rem.text
          if RF.Audio then
            RF.Audio.PlayCue({
              module = "Reminders",
              soundName = rem.soundName,
              ttsText = speech,
            })
          end
          events[#events + 1] = { kind = "cue", id = rem.id, text = speech }
        end
      end
    end
  end

  table.sort(visible, function(a, b)
    if a.remaining ~= b.remaining then
      return a.remaining < b.remaining
    end
    return tostring(a.entry.id) < tostring(b.entry.id)
  end)

  if #visible > maxVisible then
    local trimmed = {}
    for i = 1, maxVisible do
      trimmed[i] = visible[i]
    end
    visible = trimmed
  end

  runtime.activeVisible = visible

  if Reminders.Display then
    if Reminders.Display.RenderReminders then
      Reminders.Display.RenderReminders(visible)
    end
    if Reminders.Display.RenderNote then
      Reminders.Display.RenderNote(runtime, t - runtime.startedAt)
    end
  end

  -- Auto-stop test mode after all synthetic reminders finish.
  if runtime.testMode and (t - runtime.startedAt) > 16 then
    Engine.StopSession()
    RF.Print("Live reminder test complete.")
  end

  return visible, events
end

--- Run `/rf test` 15-second synthetic reminder simulation out of raid.
function Engine.RunLiveTest(now)
  local t = now or RF.Now()
  local sample = {
    { id = "test-1", kind = "cd", isMine = true, ownerName = "You", timer = "pull", ph = 1, pt = 4, t = 4, absT = 4, spellId = 62618, text = "Power Word: Barrier", countdown = 3, duration = 8 },
    { id = "test-2", kind = "note", isMine = true, ownerName = "Everyone", timer = "pull", ph = 1, pt = 8, t = 8, absT = 8, text = "Stack on {rt1} Star for Soak", countdown = 3, duration = 8 },
    { id = "test-3", kind = "cd", isMine = true, ownerName = "You", timer = "pull", ph = 1, pt = 12, t = 12, absT = 12, spellId = 31821, text = "Aura Mastery + Healthstone", countdown = 5, duration = 10 },
  }
  runtime.active = true
  runtime.testMode = true
  runtime.encounterId = 0
  runtime.difficultyId = 16
  runtime.plan = { encounterId = 0, difficultyId = 16, planRev = 0 }
  runtime.planSource = "test"
  runtime.timeline = nil
  runtime.reminders = sample
  runtime.allLines = sample
  runtime.staticLines = { "Live Test Mode — drag frames with /rf unlock" }
  runtime.startedAt = t
  runtime.phase = 1
  runtime.phaseStartedAt = { [1] = t }
  runtime.firedCues = {}
  runtime.firedCountdowns = {}
  runtime.activeVisible = {}
  RF.Print("Running 15s live reminder test...")
  Engine.Evaluate(t)
end

-- ---- Live WoW Runtime Hooks ------------------------------------------------

function Reminders:OnEnable()
  Engine.LoadDefaultPreview()
end

function Reminders:OnDisable()
  Engine.StopSession()
  if Reminders.Display and Reminders.Display.HideAll then
    Reminders.Display.HideAll()
  end
end

if RF.IsWoW then
  RF.RegisterCallback("CORE_READY", Engine, function()
    if RF.IsModuleEnabled("Reminders") then
      Engine.LoadDefaultPreview()
    end
  end)

  RF.RegisterCallback("ENCOUNTER_STARTED", Engine, function(_, encState)
    if RF.IsModuleEnabled("Reminders") and encState then
      Engine.StartSession(encState.encounterId, encState.difficultyId)
    end
  end)

  RF.RegisterCallback("PHASE_CHANGED", Engine, function(_, phaseNum, startedAt)
    Engine.SetPhase(phaseNum, startedAt)
  end)

  RF.RegisterCallback("ENCOUNTER_ENDED", Engine, function()
    Engine.StopSession()
  end)

  RF.RegisterCallback("RUN_LIVE_TEST", Engine, function()
    Engine.RunLiveTest()
  end)

  RF.RegisterCallback("PLAN_UPDATED", Engine, function(_, encId, diffId)
    if runtime.active and not runtime.testMode and runtime.encounterId == encId then
      Engine.LoadBoss(encId, diffId)
    elseif not runtime.active then
      Engine.LoadBoss(encId, diffId)
    end
  end)

  RF.RegisterCallback("SETTING_CHANGED", Engine, function(_, key)
    if string.sub(tostring(key or ""), 1, 10) == "reminders." or string.sub(tostring(key or ""), 1, 5) == "note." or string.sub(tostring(key or ""), 1, 5) == "core." then
      if runtime.encounterId then
        Engine.LoadBoss(runtime.encounterId, runtime.difficultyId)
      else
        Engine.LoadDefaultPreview()
      end
    end
  end)

  local ticker = CreateFrame("Frame")
  local accum = 0
  ticker:SetScript("OnUpdate", function(_, elapsed)
    if not runtime.active then
      return
    end
    accum = accum + elapsed
    if accum >= 0.05 then
      accum = 0
      Engine.Evaluate(RF.Now())
    end
  end)
end

return Engine
