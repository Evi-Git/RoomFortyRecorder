-- [RoomForty_Timers] `/tk timers`: on and off, a test with made-up timers, a test
-- with Blizzard's Edit Mode samples, a check of what works here, and statistics.

local RF = _G.RoomForty
local Timers = RF.Timers
local Test = {}
Timers.Test = Test

local USAGE = "Use /tk timers [on|off|bosses|test [cancel|blizzard]|check [guesses]|stats [boss id]]."
local MADE_UP = {
  { key = "test:smash", label = "Test Smash", duration = 8, counts = true, big = true,
    icon = "Interface\\Icons\\Ability_Warrior_SavageBlow" },
  { key = "test:soak", label = "Test Soak", duration = 12, soonSound = "Raid Warning",
    icon = "Interface\\Icons\\Spell_Shadow_ShadowBolt" },
  { key = "test:dodge", label = "Test Dodge", duration = 20, icon = "Interface\\Icons\\Spell_Fire_SelfDestruct" },
  { key = "test:adds", label = "Test Adds", duration = 23, hold = 2,
    icon = "Interface\\Icons\\Ability_Creature_Cursed_02" },
}
-- Seconds into the test: what happens to which timer.
local STEPS = {
  { at = 3, key = "test:soak", action = "Pause" },
  { at = 6, key = "test:soak", action = "Resume" },
  { at = 18, key = "test:dodge", action = "Cancel" },
}
local EVENTS = { "PLAYER_REGEN_DISABLED", "READY_CHECK" }
local DIFFICULTY = { [14] = "Normal", [15] = "Heroic", [16] = "Mythic", [17] = "LFR" }

local run = nil -- `{ startedAt, step }`, or `{ blizzard = true, endsAt }`
local frame = nil
local editCancelWaits = false

local function inFight()
  if type(InCombatLockdown) == "function" and InCombatLockdown() then return true end
  return RF.EncounterBus ~= nil and RF.EncounterBus.GetState().inEncounter == true
end

local function cancelEditMode()
  local api = _G.C_EncounterTimeline
  if type(api) == "table" and type(api.CancelEditModeEvents) == "function" then
    pcall(api.CancelEditModeEvents)
  end
end

local function watch(on)
  if not frame then
    if not on or type(CreateFrame) ~= "function" then return end
    frame = CreateFrame("Frame")
    frame:SetScript("OnEvent", function(self, event)
      if event ~= "PLAYER_REGEN_ENABLED" then
        Test.Stop("Timer test stopped.")
      elseif editCancelWaits then
        editCancelWaits = false
        self:UnregisterEvent("PLAYER_REGEN_ENABLED")
        cancelEditMode()
      end
    end)
  end
  for i = 1, #EVENTS do
    pcall(on and frame.RegisterEvent or frame.UnregisterEvent, frame, EVENTS[i])
  end
end

function Test.IsRunning()
  return run ~= nil
end

function Test.Stop(message)
  local was = run
  if not was then return false end
  run = nil -- first, so ending the timers says nothing
  watch(false)
  if was.blizzard then
    -- Blizzard's Edit Mode is left alone in combat.
    if frame and type(InCombatLockdown) == "function" and InCombatLockdown() then
      editCancelWaits = true
      frame:RegisterEvent("PLAYER_REGEN_ENABLED")
    else
      cancelEditMode()
    end
    Timers.Engine.editMode = nil
    Timers.ListenForTest(false)
  end
  Timers.Engine.EndKind("test", "canceled")
  if Timers.Warnings then Timers.Warnings.Clear() end
  if RF.Widgets then RF.Widgets.HideTestBar("timers") end
  if message then RF.Print(message) end
  return true
end

local function cancel()
  Test.Stop("Timer test stopped.")
end

-- The shared start of both tests. False when it can't run now.
local function begin(label)
  if inFight() then
    RF.PrintError("Can't run the boss timer test in combat or a boss fight.")
    return false
  end
  if RF.Preview and RF.Preview.IsActive() then RF.Preview.Exit() end
  Test.Stop()
  -- Before anything speaks: taking the bar stops a running /tk test, voice included.
  if RF.Widgets then RF.Widgets.ShowTestBar("timers", label, cancel) end
  watch(true)
  return true
end

function Test.Start()
  if not begin("BOSS TIMER TEST RUNNING") then return false end
  run = { startedAt = RF.Now(), step = 1 }
  RF.Print("Running a 25s boss timer test. Esc or /tk timers test cancel stops it.")
  for i = 1, #MADE_UP do Timers.Engine.AddMadeUp(MADE_UP[i]) end
  RF.FireCallback("TIMERS_WARNING", Timers.Sealed.MadeUpWarning("Test warning: move out of the fire", 5))
  return true
end

--- Blizzard's own sample timers: shows the real path works without a boss.
function Test.StartBlizzard()
  local api = _G.C_EncounterTimeline
  if type(api) ~= "table" or type(api.AddEditModeEvents) ~= "function" then
    RF.PrintError("Blizzard's test timers aren't available on this game version.")
    return false
  end
  if not begin("BLIZZARD TIMER TEST RUNNING") then return false end
  run = { blizzard = true, endsAt = math.huge }
  Timers.Engine.editMode = true
  Timers.ListenForTest(true)
  Timers.Engine.Wake()
  local ok, seconds = pcall(api.AddEditModeEvents)
  if not ok then
    Test.Stop("Blizzard wouldn't start its test timers.")
    return false
  end
  run.endsAt = RF.Now() + (RF.SafeNumber(seconds) or 30)
  RF.Print("Asked Blizzard for its sample timers.")
  return true
end

function Test.OnTick(now)
  if not run then return end
  if run.blizzard then
    if now >= run.endsAt then Test.Stop("Timer test finished.") end
    return
  end
  local step = STEPS[run.step]
  while step and now - run.startedAt >= step.at do
    local rec = Timers.Engine.Get(step.key)
    if rec then Timers.Engine[step.action](rec) end
    run.step = run.step + 1
    step = STEPS[run.step]
  end
  for i = 1, #MADE_UP do
    if Timers.Engine.Get(MADE_UP[i].key) then return end
  end
  Test.Stop("Timer test finished.")
end

-- What the test says as its timers change.
local function tell(rec, text)
  if run and rec.kind == "test" then
    RF.Print((rec.label or "Blizzard's test timer") .. text)
  end
end

RF.RegisterCallback("TIMERS_STARTED", Test, function(_, rec)
  tell(rec, ": started, " .. math.floor(rec.remaining + 0.5) .. " s.")
end)
RF.RegisterCallback("TIMERS_SOON", Test, function(_, rec)
  tell(rec, " in " .. math.ceil(rec.remaining))
end)
RF.RegisterCallback("TIMERS_UPDATED", Test, function(_, rec)
  local text = rec.state == "paused" and ": paused." or rec.state == "queued" and ": waiting for the cast."
    or ": running."
  tell(rec, text)
end)
RF.RegisterCallback("TIMERS_ENDED", Test, function(_, rec, reason)
  tell(rec, reason == "cast" and ": cast." or ": " .. reason .. ".")
end)
RF.RegisterCallback("PULL_STARTED", Test, function() Test.Stop("Timer test stopped.") end)
RF.RegisterCallback("ENCOUNTER_STARTED", Test, function() Test.Stop("Timer test stopped.") end)
-- Move on screen hides the live timers, so the test would go on as sound only.
RF.RegisterCallback("PREVIEW_ENTERED", Test, function() Test.Stop("Timer test stopped.") end)

-- ---- Check -------------------------------------------------------------------

local function ask(api, name, ...)
  local fn = type(api) == "table" and api[name]
  if type(fn) ~= "function" then return false end
  return pcall(fn, ...)
end

local function yes(api, name)
  local ok, value = ask(api, name)
  if not ok or RF.IsSecret(value) then return "unknown" end
  return value == true and "yes" or "no"
end

local function alphaOf(color)
  if RF.IsSecret(color) or type(color) ~= "table" or RF.IsSecret(color.a) then return nil end
  return color.a
end

-- Set a see-through color on one event, read it back, put the old one back.
local function colorTest()
  if inFight() then return "skipped in combat" end
  local api = _G.C_EncounterEvents
  local listed, ids = ask(api, "GetEventList")
  local id = listed and type(ids) == "table" and RF.SafeNumber(ids[1])
  if not id then return "not available" end
  local had, before = ask(api, "GetEventColor", id, 1)
  if not had or RF.IsSecret(before) then return "not available" end
  local clear = type(CreateColor) == "function" and CreateColor(1, 1, 1, 0) or { r = 1, g = 1, b = 1, a = 0 }
  if not ask(api, "SetEventColor", id, 1, clear) then return "not available" end
  local read, after = ask(api, "GetEventColor", id, 1)
  ask(api, "SetEventColor", id, 1, before)
  local alpha = read and alphaOf(after)
  if not alpha then return "could not be read back" end
  return alpha < 0.01 and "came back transparent" or "did not come back transparent"
end

local function savedBosses()
  local data = RF.GetData()
  local all = data and data.bossTimelines
  local keys = {}
  for key in pairs(type(all) == "table" and all or {}) do keys[#keys + 1] = tostring(key) end
  table.sort(keys)
  local said = false
  for _, key in ipairs(keys) do
    local index = Timers.Saved.Index(all[key])
    if index then
      local known = 0
      for _, id in ipairs(index.ids) do
        if Timers.Native and Timers.Native.EventIds(id) then known = known + 1 end
      end
      said = true
      RF.Print(string.format("Boss %s: %d of %d abilities known to Blizzard.", key, known, #index.ids))
    end
  end
  if not said then RF.Print("No saved boss timelines yet.") end
end

local function lastPull()
  -- Switched off, only the recorder saw the pull.
  local recorded = not Timers.IsOn() and Timers.Recorder.LastPull()
  local pull = not recorded and Timers.Engine.LastPull()
  RF.Print(string.format("%d boss pulls saved for the Toolkit.", Timers.Recorder.Count()))
  if recorded then
    RF.Print(string.format("Last boss pull: %d timers, %d known for sure.", recorded.seen, recorded.known))
    return
  elseif not pull then
    RF.Print("No boss pull since you logged in.")
    return
  end
  RF.Print(string.format("Last boss pull: %d timers seen, %d finished, %d canceled, late by at most %.1f s.",
    pull.seen, pull.finished, pull.canceled, pull.lateMax))
  RF.Print(string.format("Last boss pull: %d timers, %d known for sure.", pull.seen, pull.known))
  RF.Print(string.format("Guessed %d, not guessed %d. %d warnings, %d marked by the game as not to be shown.",
    pull.guessed, pull.unguessed, pull.warnings, pull.notShown))
end

function Test.Check()
  local api = _G.C_EncounterTimeline
  RF.Print("Blizzard's boss timeline: available " .. yes(api, "IsFeatureAvailable")
    .. ", enabled " .. yes(api, "IsFeatureEnabled") .. ".")
  RF.Print(Timers.HasBossMod() and "BigWigs or DBM is loaded, so Blizzard's colors, sounds and displays are left to it."
    or "No BigWigs or DBM found.")
  savedBosses()
  for _, boss in ipairs(Timers.Learned.Summary()) do
    RF.Print(string.format("Boss %s: %d timer lengths and %d phase starts known for sure.", boss.key, boss.lengths, boss.phases))
  end
  RF.Print("Transparent color test: " .. colorTest() .. ".")
  lastPull()
end

function Test.CheckGuesses()
  local pull = Timers.Engine.LastPull()
  if not pull or #pull.guesses == 0 then
    RF.Print("No guesses from the last boss pull.")
    return
  end
  RF.Print("Guesses from the last boss pull. The game doesn't say if they were right: compare with its log in the Toolkit.")
  for _, guess in ipairs(pull.guesses) do
    RF.Print(Timers.Results.Clock(guess.at) .. " " .. guess.name)
  end
end

function Test.Stats(encounterId)
  local all = RF.Profile.GetDB().bossStats
  local keys = {}
  for key in pairs(type(all) == "table" and all or {}) do
    if not encounterId or string.match(key, "^(%d+)%-") == tostring(encounterId) then keys[#keys + 1] = key end
  end
  table.sort(keys)
  if #keys == 0 then
    RF.Print("No boss statistics yet.")
    return
  end
  for _, key in ipairs(keys) do
    local s = all[key]
    local difficulty = tonumber(string.match(key, "%-(%d+)$"))
    RF.Print(string.format("%s (%s): %d kills, %d wipes%s", s.name or key, DIFFICULTY[difficulty] or difficulty or "?",
      s.kills or 0, s.wipes or 0, s.best and (", best " .. Timers.Results.Clock(s.best) .. ".") or "."))
  end
end

local function status()
  if not Timers.IsOn() then
    RF.Print("Boss timers are off. /tk timers on turns them on.")
  elseif Timers.HasBossMod() then
    RF.Print("Boss timers are on: bars and warnings. BigWigs or DBM is loaded, so Blizzard's displays are left to it.")
  else
    RF.Print("Boss timers are on: bars, big text, warnings, sounds and pull results.")
  end
end

function Test.Command(input)
  local command, rest = string.match(string.lower(RF.Trim(tostring(input or ""))), "^(%S*)%s*(.*)$")
  if command == "" then
    status()
  elseif command == "on" or command == "off" then
    RF.SetModuleEnabled("Timers", command == "on")
    status()
  elseif command == "test" then
    if rest == "" then
      Test.Start()
    elseif rest == "blizzard" then
      Test.StartBlizzard()
    elseif RF.IsCancelWord(rest) then
      if not Test.Stop("Timer test stopped.") then RF.Print("No timer test is running.") end
    else
      RF.Print(USAGE)
    end
  elseif command == "check" then
    if rest == "guesses" then Test.CheckGuesses() else Test.Check() end
  elseif command == "bosses" then
    RF.FireCallback("TIMERS_CHOICES", tonumber(rest))
  elseif command == "stats" then
    Test.Stats(tonumber(rest))
  else
    RF.Print(USAGE)
  end
end

RF.RegisterCallback("TIMERS_CMD", Test, function(_, input) Test.Command(input) end)
