-- Simulate and /tk test in the timeline.
local t = ...
local assertEqual, assertTrue, assertFalse, test = t.assertEqual, t.assertTrue, t.assertFalse, t.test
local Reminders, bigPlanData, tickGarbage = t.Reminders, t.bigPlanData, t.tickGarbage

return function(env)
  local MRF, MRem, engineTicker = env.RF, env.Rem, env.engineTicker

  do
    local E, D, Bus = MRem.Engine, MRem.Display, MRF.EncounterBus
    local P = 1000 -- when the pull is, on the client clock
    local clock = P

    -- Tester's cooldowns: before the pull, around the phase 2 start at 0:30, and in it.
    local function fight()
      return {
        week = Reminders.PlanMerge.CurrentRaidWeek(),
        plans = {
          { encounterId = 3420, difficultyId = 16, week = Reminders.PlanMerge.CurrentRaidWeek(), planRev = 5,
            rows = {
              r1 = { name = "Tester", realm = "Area 52", key = "tester-area52", class = "PALADIN" },
              r2 = { name = "Mate", realm = "Area 52", key = "mate-area52", class = "PRIEST" },
            },
            cds = {
              pre = { row = "r1", spellId = 642, t = -5, timer = "pull", countdown = 3, note = "Pre" },
              a = { row = "r1", spellId = 31821, t = 10, timer = "pull", countdown = 3, note = "Alpha" },
              b = { row = "r1", spellId = 31821, ph = 1, pt = 25, timer = "phase", countdown = 3, note = "Bravo" },
              c = { row = "r1", spellId = 31821, ph = 1, pt = 29, timer = "phase", countdown = 5, note = "Charlie" },
              d = { row = "r1", spellId = 31821, ph = 2, pt = 5, timer = "phase", countdown = 3, note = "Delta" },
              e = { row = "r1", spellId = 31821, ph = 2, pt = 18, timer = "phase", countdown = 5, note = "Echo" },
              mate = { row = "r2", spellId = 62618, t = 40, timer = "pull", note = "Theirs" },
            },
            notes = {} },
          { encounterId = 3421, difficultyId = 16, week = Reminders.PlanMerge.CurrentRaidWeek(), planRev = 9,
            rows = { r1 = { name = "Tester", realm = "Area 52", key = "tester-area52", class = "PALADIN" } },
            cds = { z = { row = "r1", spellId = 31821, t = 90, timer = "pull", note = "Other boss" } },
            notes = {} },
        },
        bossTimelines = {
          ["3420-16"] = { duration = 60, casts = {}, abilities = {},
            phases = { { n = 1, t = 0, label = "P1" }, { n = 2, t = 30, label = "P2" } } },
        },
      }
    end

    -- Everything the engine asks to be played, stamped with the time from the pull.
    local heard, cleared = {}, 0
    local real = {
      cue = MRF.Audio.PlayCue, tick = MRF.Audio.PlayCountdownTick,
      warn = MRF.Audio.PlayWarningSound, clear = MRF.Audio.ClearTTSQueue,
    }
    local function stamp(what)
      heard[#heard + 1] = string.format("%.2f %s", clock - P, what)
    end

    -- `loaded`: the boss the raider had loaded (a countdown plays its pre-pull lines).
    local function setUp(loaded)
      E.CancelTest()
      E.StopSession()
      Bus.ResetForTests()
      _G.RoomFortyDB = nil
      MRF.Profile.Init()
      _G.RoomForty_Data = fight()
      D.ClearReminders()
      clock = P
      _G.GetTime = function() return clock end
      E.LoadBoss(loaded or 3421, 16, nil, true)
      heard, cleared = {}, 0
      MRF.Audio.PlayCue = function(opts) stamp("cue " .. opts.ttsText) end
      MRF.Audio.PlayCountdownTick = function(sec) stamp("count " .. sec) end
      MRF.Audio.PlayWarningSound = function() stamp("warn") end
      MRF.Audio.ClearTTSQueue = function() cleared = cleared + 1 end
    end

    -- Ticks on the 20 Hz grid, after `from` up to `to` (seconds from the pull).
    local function ticks(from, to)
      for k = math.floor(from * 20 + 0.5) + 1, math.floor(to * 20 + 0.5) do
        clock = P + k / 20
        E.Tick(clock)
      end
    end

    -- A pull the way the game runs one: countdown, ENCOUNTER_START, ticks.
    local function pull(countdown, to)
      if countdown then
        clock = P - countdown
        MRF.FireCallback("PULL_STARTED", countdown)
        E.Tick(clock)
        ticks(-countdown, -0.05)
      end
      clock = P
      Bus.StartEncounter(3420, "Boss", 16, 20, clock)
      E.Tick(clock)
      ticks(0, to)
    end

    local function simulate(from, to)
      clock = P + from
      local ok, why = E.StartSimulation(3420, 16, from)
      assertTrue(ok, tostring(why))
      ticks(from, to)
    end

    local function since(list, from)
      local out = {}
      for _, entry in ipairs(list) do
        if tonumber(string.match(entry, "^%S+")) >= from - 0.001 then
          out[#out + 1] = entry
        end
      end
      return out
    end

    local function strataOfRows()
      local seen = {}
      for _, w in ipairs(D.GetItemPool()) do
        for _, f in ipairs({ w, w.bar, w.iconFrame, w.overlay, w.ring }) do
          seen[f:GetFrameStrata()] = true
        end
      end
      local out = {}
      for strata in pairs(seen) do out[#out + 1] = strata end
      table.sort(out)
      return table.concat(out, ",")
    end

    test("countdown: spoken numbers only for lines that ask for them, unless you want them for all", function()
      local function heardFor(settings)
        setUp(3420)
        _G.RoomForty_Data.plans[1].cds = {
          own = { row = "r1", spellId = 31821, t = 10, timer = "pull", countdown = 3, note = "Asks" },
          plain = { row = "r1", spellId = 31821, t = 30, timer = "pull", note = "Plain" },
        }
        for key, value in pairs(settings) do MRF.Profile.SetOverride(key, value) end
        E.LoadBoss(3420, 16, nil, true)
        pull(nil, 32)
        local counts, warns, cues = {}, 0, 0
        for _, entry in ipairs(heard) do
          local sec = string.match(entry, "count (%d+)")
          if sec then counts[#counts + 1] = sec end
          if string.find(entry, "warn", 1, true) then warns = warns + 1 end
          if string.find(entry, "cue", 1, true) then cues = cues + 1 end
        end
        E.StopSession()
        assertEqual(cues, 2, "the callouts stay")
        return table.concat(counts, ","), warns
      end
      assertEqual((heardFor({})), "3,2,1", "off by default: the line's own countdown only")
      assertEqual((heardFor({ ["audio.countdownEvery"] = true })), "3,2,1,5,4,3,2,1")
      assertEqual((heardFor({ ["audio.countdownEvery"] = true, ["audio.countdownFrom"] = 4 })), "3,2,1,4,3,2,1")
      -- Whoever picked the warning sound still gets it before every line.
      local counts, warns = heardFor({ ["audio.warnStyle"] = "sound" })
      assertEqual(counts, "")
      assertEqual(warns, 2)
    end)

    test("countdown: a simulation started inside the warning time plays the default warning like a pull", function()
      for _, settings in ipairs({ { ["audio.countdownEvery"] = true }, { ["audio.warnStyle"] = "sound" }, {} }) do
        setUp(3420)
        _G.RoomForty_Data.plans[1].cds = { plain = { row = "r1", spellId = 31821, t = 30, timer = "pull", note = "Plain" } }
        for key, value in pairs(settings) do MRF.Profile.SetOverride(key, value) end
        E.LoadBoss(3420, 16, nil, true)
        pull(nil, 31)
        local expected = table.concat(since(heard, 27), "\n")
        E.StopSession()
        Bus.ResetForTests()
        clock, heard = P, {}
        simulate(27, 31)
        assertEqual(table.concat(heard, "\n"), expected)
      end
    end)

    test("simulate: a sound set to play early does, on the dot", function()
      setUp(3420)
      _G.RoomForty_Data.plans[1].cds = { a = { row = "r1", spellId = 31821, t = 20, timer = "pull", note = "Early", ttsTimer = 5 } }
      simulate(0, 22)
      assertEqual(table.concat(heard, "\n"), "15.00 cue Early")
      E.CancelTest()
    end)

    test("simulate: 2x, 5x and 10x run the fight that much faster, and can change on the way", function()
      for _, speed in ipairs(E.SIM_SPEEDS) do
        setUp(3420)
        E.SetSimSpeed(speed)
        assertEqual(E.GetSimSpeed(), speed)
        assertTrue(E.StartSimulation(3420, 16, 0))
        ticks(0, 6)
        assertTrue(math.abs(E.Clock() - E.GetRuntime().startedAt - 6 * speed) < 1e-6, "at " .. speed .. "x")
        E.CancelTest()
      end
      -- Changing it doesn't jump.
      setUp(3420)
      E.SetSimSpeed(1)
      assertTrue(E.StartSimulation(3420, 16, 0))
      ticks(0, 4)
      E.SetSimSpeed(10)
      assertTrue(math.abs(E.Clock() - E.GetRuntime().startedAt - 4) < 1e-6)
      ticks(4, 5)
      assertTrue(math.abs(E.Clock() - E.GetRuntime().startedAt - 14) < 1e-6)
      E.SetSimSpeed(2)
      ticks(5, 6)
      assertTrue(math.abs(E.Clock() - E.GetRuntime().startedAt - 16) < 1e-6)
      -- It ends by itself, that much sooner, and the real clock is back.
      E.SetSimSpeed(10)
      ticks(6, 16)
      assertFalse(E.IsSimulating())
      assertEqual(E.Clock(123), 123)
      E.SetSimSpeed(1)
    end)

    test("simulate: changing the speed reads the clock once, so no moment gets lost (#355 A4)", function()
      setUp(3420)
      E.SetSimSpeed(1)
      assertTrue(E.StartSimulation(3420, 16, 0))
      local now, moved = MRF.Now, 0
      MRF.Now = function()
        moved = moved + 0.25
        return now() + moved
      end
      E.SetSimSpeed(10)
      MRF.Now = now
      local sim = E.GetRuntime().sim
      assertEqual(sim.at, sim.real, "at 1x until now, so both clocks agree")
      E.CancelTest()
      E.SetSimSpeed(1)
    end)

    test("simulate: numbers only at 1x, the voice up to 2x, sound files always", function()
      setUp(3420)
      _G.RoomForty_Data.plans[1].cds = {
        voice = { row = "r1", spellId = 31821, t = 20, timer = "pull", countdown = 3, note = "Voice" },
        sound = { row = "r1", spellId = 31821, t = 40, timer = "pull", note = "Sound", soundName = "Raid Warning" },
        quiet = { row = "r1", spellId = 31821, t = 50, timer = "pull", note = "Quiet", ttsDisabled = true },
      }
      local function run(speed)
        E.SetSimSpeed(speed)
        local counts, voiced, fell = 0, 0, 0
        MRF.Audio.PlayCountdownTick = function() counts = counts + 1 end
        MRF.Audio.PlayCue = function(opts)
          if opts.soundName then assertEqual(opts.soundName, "Raid Warning") end
          if not opts.ttsDisabled then voiced = voiced + 1 end
          if not opts.soundName and opts.ttsDisabled and not opts.noFallback then fell = fell + 1 end
        end
        clock = P
        assertTrue(E.StartSimulation(3420, 16, 0))
        ticks(0, 52 / speed)
        E.CancelTest()
        return counts .. " " .. voiced .. " " .. fell
      end
      assertEqual(run(1), "3 2 1")
      assertEqual(run(2), "0 2 1")
      assertEqual(run(5), "0 0 1", "a voice line is silent, not a raid warning")
      assertEqual(run(10), "0 0 1")
      E.SetSimSpeed(1)
    end)

    test("timeline: Simulate plays the practice fight, with the changes made to it", function()
      setUp(3420)
      local Practice = MRem.TimelinePractice
      clock = P
      local ok, why = E.StartSimulation(Practice.ENCOUNTER_ID, 16, 0)
      assertTrue(ok, tostring(why))
      ticks(0, 135)
      local all = table.concat(heard, "\n")
      for _, text in ipairs({ "Spread for marks", "Soak left", "Stack now", "Your own line", "Move out" }) do
        assertTrue(string.find(all, "cue " .. text, 1, true) ~= nil, text .. " in " .. all)
      end
      assertTrue(string.find(all, "count 3", 1, true) ~= nil, "Soak left counts down")
      assertEqual(string.find(all, "You hid this one", 1, true), nil)
      E.CancelTest()
      assertEqual(E.GetRuntime().encounterId, 3420, "your boss is back")
      assertEqual(next(_G.RoomFortyDB.personalReminders), nil)
    end)

    test("6.1b simulate: from any point it gives the cues of a real pull, and none from before", function()
      for _, style in ipairs({ "countdown", "sound" }) do
        for _, from in ipairs({ -8, -5.5, 0, 7, 27, 33, 47 }) do
          setUp(3420)
          MRF.Profile.SetOverride("audio.warnStyle", style)
          pull(10, 58)
          local expected = since(heard, from)
          assertTrue(#expected > 0, "the pull must cue something after " .. from)
          E.StopSession()
          Bus.ResetForTests()
          clock, heard = P, {}
          simulate(from, 58)
          assertEqual(table.concat(heard, "\n"), table.concat(expected, "\n"), style .. " from " .. from)
        end
      end
      -- Spot checks on the last word: phase 2 lines play, and nothing earlier does.
      setUp()
      simulate(33, 58)
      local all = table.concat(heard, "\n")
      assertTrue(string.find(all, "34.90 cue Delta", 1, true) ~= nil, all)
      assertTrue(string.find(all, "47.90 cue Echo", 1, true) ~= nil, all)
      assertEqual(string.find(all, "Bravo", 1, true), nil)
      assertEqual(string.find(all, "Theirs", 1, true), nil)
      -- A line right at the start point still plays.
      setUp()
      simulate(35, 36)
      assertTrue(string.find(table.concat(heard, "\n"), "35.00 cue Delta", 1, true) ~= nil)
    end)

    test("6.1b simulate: your hidden and muted lines do what they would in a pull", function()
      setUp()
      _G.RoomFortyDB.personalReminders = { ["3420-16"] = {
        overrides = { ["cd:a"] = { hidden = true }, ["cd:b"] = { muted = true } },
        custom = { { id = "own:1:1", kind = "reminder", source = "added", at = 1, baseRev = 0, t = 12, text = "Stone" } },
      } }
      simulate(0, 28)
      local all = table.concat(heard, "\n")
      assertEqual(string.find(all, "Alpha", 1, true), nil)
      assertEqual(string.find(all, "Bravo", 1, true), nil)
      assertTrue(string.find(all, "cue Stone", 1, true) ~= nil)
      local ids = {}
      for _, rem in ipairs(E.GetRuntime().reminders) do ids[rem.id] = true end
      assertFalse(ids["cd:a"])
      assertTrue(ids["cd:b"], "muted still shows")
    end)

    local function assertLoadedAgain(label)
      local r = E.GetRuntime()
      assertFalse(E.IsSimulating(), label)
      assertFalse(r.testMode, label .. ": test mode")
      assertEqual(r.sim, nil, label)
      assertEqual(r.encounterId, 3421, label .. ": the loaded boss")
      assertEqual(r.plan.encounterId, 3421, label .. ": its plan")
      assertEqual(r.bossExplicit, true, label)
      assertEqual(strataOfRows(), "MEDIUM", label .. ": strata")
      assertFalse(_G.RoomFortyTestBar:IsShown(), label .. ": stop bar")
    end

    test("6.1b simulate: every way of stopping puts the engine and the strata back", function()
      local reasons = {
        { "CancelTest", function() E.CancelTest() end },
        { "stop button", function() _G.RoomFortyTestBar.stopBtn:Fire("OnClick") end },
        { "/tk test", function() MRF.FireCallback("RUN_LIVE_TEST") end },
        { "preview", function() MRF.FireCallback("PREVIEW_ENTERED") end },
        { "combat", function() E.OnGameEvent("PLAYER_REGEN_DISABLED") end },
        { "encounter start", function() E.OnGameEvent("ENCOUNTER_START") end },
        { "ready check", function() MRF.FireCallback("READY_CHECK_STARTED") end },
        { "module off", function() MRem:OnDisable() end },
        { "an error in a tick", function()
          local render = D.RenderReminders
          D.RenderReminders = function() error("boom") end
          clock = clock + 0.05
          E.Tick(clock)
          D.RenderReminders = render
        end },
      }
      for _, reason in ipairs(reasons) do
        setUp()
        local running = {}
        MRF.RegisterCallback("LIVE_TEST_CHANGED", running, function(_, on) running[#running + 1] = on end)
        simulate(8, 9)
        assertTrue(E.IsSimulating(), reason[1])
        assertEqual(strataOfRows(), "FULLSCREEN", reason[1] .. ": raised while playing")
        assertTrue(_G.RoomFortyTestBar:IsShown(), reason[1])
        reason[2]()
        assertLoadedAgain(reason[1])
        assertEqual(cleared, 1, reason[1] .. ": queued speech is cleared")
        assertEqual(running[#running], false, reason[1])
        MRF.UnregisterCallback("LIVE_TEST_CHANGED", running)
      end
    end)

    test("6.1b simulate: a module switched off mid-way, /tk boss and a failed start leave nothing behind", function()
      setUp()
      simulate(8, 9)
      MRF.Profile.SetOverride("modules.Reminders.enabled", false)
      ticks(9, 9.1)
      assertLoadedAgain("profile switch")
      MRF.Profile.SetOverride("modules.Reminders.enabled", true)

      setUp()
      simulate(8, 9)
      MRF.FireCallback("SELECT_BOSS", "3420")
      assertFalse(E.IsSimulating())
      assertEqual(E.GetRuntime().encounterId, 3420, "the boss asked for")
      assertEqual(strataOfRows(), "MEDIUM")

      setUp()
      local render = D.RenderReminders
      D.RenderReminders = function() error("boom") end
      local ok, why = E.StartSimulation(3420, 16, 8)
      D.RenderReminders = render
      assertFalse(ok)
      assertTrue(why ~= nil)
      assertLoadedAgain("failed start")
    end)

    test("6.1b simulate: data arriving mid-way leaves it playing, and it ends after the fight", function()
      setUp()
      simulate(-8, -7)
      MRF.FireCallback("PLAN_UPDATED", 3421, 16)
      E.Reload()
      assertTrue(E.IsSimulating(), "during the countdown too")
      assertEqual(E.GetRuntime().plan.encounterId, 0)
      ticks(-7, 1)
      MRF.FireCallback("PLAN_UPDATED", 3421, 16)
      E.OnGameEvent("ZONE_CHANGED_NEW_AREA")
      E.StartPullCountdown(0) -- someone calls off a countdown
      assertTrue(E.IsSimulating())
      assertEqual(E.GetRuntime().phase, 1)
      ticks(1, 31)
      assertEqual(E.GetRuntime().phase, 2)
      ticks(31, 61.9)
      assertTrue(E.IsSimulating(), "past the 25 s test limit, until the fight is over")
      ticks(61.9, 62.2)
      assertLoadedAgain("end of the fight")
      assertEqual(cleared, 0, "the last callout may finish")
    end)

    test("6.1b simulate: it is refused during a pull, a pull timer, a ready check or with nothing to play", function()
      setUp()
      local function refused(label)
        local ok, why = E.StartSimulation(3420, 16, 0)
        assertFalse(ok, label)
        assertTrue(type(why) == "string" and why ~= "", label)
        assertFalse(E.IsSimulating(), label)
      end
      _G.InCombatLockdown = function() return true end
      refused("combat")
      _G.InCombatLockdown = function() return false end
      MRF.FireCallback("PULL_STARTED", 10)
      refused("pull timer")
      assertTrue(E.GetRuntime().pullCountdownEndAt > 0, "the countdown is untouched")
      MRF.FireCallback("PULL_CANCELED")
      MRF.ReadyCheck.IsReadyCheckActive = (function(was)
        return function() MRF.ReadyCheck.IsReadyCheckActive = was return true end
      end)(MRF.ReadyCheck.IsReadyCheckActive)
      refused("ready check")
      Bus.StartEncounter(3421, "Other", 16, 20, clock)
      refused("pull")
      assertTrue(E.GetRuntime().active)
      Bus.GetState().inEncounter = false
      E.StopSession()
      local ok = E.StartSimulation(3499, 16, 0)
      assertFalse(ok, "no plan, no lines")
      assertEqual(E.GetRuntime().encounterId, 3421)
    end)

    -- `FireCallback` has no fixed order, so try both.
    local function readyCheck(order)
      if order == "as fired" then
        MRF.FireCallback("READY_CHECK_STARTED")
        return
      end
      if order == "push first" then
        MRem.LivePush.OnReadyCheckStarted()
      end
      MRF.UnregisterCallback("READY_CHECK_STARTED", MRem.LivePush)
      MRF.FireCallback("READY_CHECK_STARTED")
      MRF.RegisterCallback("READY_CHECK_STARTED", MRem.LivePush, function() MRem.LivePush.OnReadyCheckStarted() end)
      if order == "engine first" then
        MRem.LivePush.OnReadyCheckStarted()
      end
    end

    test("#317 A4: a plan too large to push is reported once per ready check, whoever is called first", function()
      for i, order in ipairs({ "push first", "engine first" }) do
        setUp()
        _G.UnitIsGroupLeader = function() return true end
        _G.IsInInstance = function() return true, "raid" end
        local realSend, realError, errors = MRF.Comms.Send, MRF.PrintError, {}
        MRF.Comms.Send = function() return 0, 0, 99999, "payload_too_large" end
        MRF.PrintError = function(text) errors[#errors + 1] = text end
        _G.RoomForty_Data.plans[2].planRev = 40 + i
        E.LoadBoss(3421, 16, nil, true)
        simulate(8, 9)
        readyCheck(order)
        MRF.Comms.Send, MRF.PrintError = realSend, realError
        _G.UnitIsGroupLeader, _G.IsInInstance = nil, nil
        assertFalse(E.IsSimulating())
        assertEqual(#errors, 1, order .. ": " .. table.concat(errors, " | "))
        assertTrue(string.find(errors[1], "3421-16", 1, true) ~= nil, errors[1])
      end
    end)

    test("#317 A1: with no boss Simulate plays nothing, an untagged paste included", function()
      setUp()
      MRem.LivePush.ApplyPastedNote("time:10;text:Untagged;", false)
      for _, id in ipairs({ "none", 0 }) do
        local ok, why = E.StartSimulation(id ~= "none" and id or nil, 16, 0)
        assertFalse(ok)
        assertEqual(why, "No boss to play yet.")
        assertFalse(E.IsSimulating())
      end
    end)

    test("#317 A2: starting again during a simulated countdown replaces it", function()
      setUp()
      simulate(-8, -5)
      assertTrue(E.GetRuntime().pullCountdownEndAt > 0)
      local ok, why = E.StartSimulation(3420, 16, -3)
      assertTrue(ok, tostring(why))
      assertTrue(E.IsSimulating())
      assertTrue(math.abs(E.GetRuntime().pullCountdownEndAt - (clock + 3)) < 0.001)
      E.CancelTest()
      assertLoadedAgain("after both")
    end)

    test("6.1b simulate: nothing is pushed while it runs, and a ready check pushes the loaded boss", function()
      for i, order in ipairs({ "as fired", "push first", "engine first" }) do
        setUp()
        _G.UnitIsGroupLeader = function() return true end
        _G.IsInInstance = function() return true, "raid" end
        local realSend, sent = MRF.Comms.Send, {}
        MRF.Comms.Send = function(kind, payload)
          if kind == "PLAN_PUSH" or kind == "PLAN_MORE" then sent[#sent + 1] = payload.encounterId end
          return 1, 1, 10
        end
        _G.RoomForty_Data.plans[2].planRev = 19 + i
        E.LoadBoss(3421, 16, nil, true)
        simulate(8, 9)
        assertFalse(MRem.LivePush.PushActive(true))
        assertFalse(MRem.LivePush.OnReadyCheck())
        assertEqual(#sent, 0, order)
        readyCheck(order)
        assertFalse(E.IsSimulating())
        assertEqual(table.concat(sent, ","), "3421,3420", order) -- the loaded boss first
        MRF.Comms.Send = realSend
        _G.UnitIsGroupLeader, _G.IsInInstance = nil, nil
      end
    end)

    test("6.1b simulate: a pull timer and ENCOUNTER_START over it give exactly a clean pull's cues", function()
      setUp(3420)
      pull(10, 40)
      local clean = table.concat(heard, "\n")
      assertTrue(string.find(clean, "-5.15 cue Pre", 1, true) ~= nil, clean)

      -- A pull timer comes while a simulation is mid-countdown, mid-fight or nearly done.
      for _, from in ipairs({ -8, 7, 33 }) do
        setUp(3420)
        simulate(from, from + 2)
        clock, heard = P - 10, {}
        MRF.FireCallback("PULL_STARTED", 10)
        assertFalse(E.IsSimulating(), "the pull timer ends it")
        E.Tick(clock)
        ticks(-10, -0.05)
        clock = P
        Bus.StartEncounter(3420, "Boss", 16, 20, clock)
        E.Tick(clock)
        ticks(0, 40)
        assertEqual(table.concat(heard, "\n"), clean, "after simulating from " .. from)
        assertEqual(strataOfRows(), "MEDIUM")
      end

      -- No pull timer: the encounter starts straight over a running simulation.
      setUp(3420)
      pull(nil, 40)
      clean = table.concat(heard, "\n")
      for _, from in ipairs({ -8, 7, 33 }) do
        setUp(3420)
        simulate(from, from + 2)
        clock, heard = P, {}
        pull(nil, 40)
        assertFalse(E.IsSimulating())
        assertEqual(table.concat(heard, "\n"), clean, "started over a simulation from " .. from)
        local r = E.GetRuntime()
        assertFalse(r.testMode)
        assertEqual(r.encounterId, 3420)
        assertEqual(r.preTest, nil)
        assertEqual(strataOfRows(), "MEDIUM")
        E.StopSession()
      end
    end)

    test("6.1b simulate: its ticks allocate no more than a pull's", function()
      setUp()
      _G.RoomForty_Data = bigPlanData()
      MRF.Profile.SetOverride("audio.enabled", false)
      MRF.Profile.SetOverride("reminders.showShared", true)
      MRF.Audio.PlayCue, MRF.Audio.PlayCountdownTick = real.cue, real.tick
      -- The engine's budget: the mocked frames allocate on every call, so no drawing.
      local render, renderNote = D.RenderReminders, D.RenderNote
      D.RenderReminders, D.RenderNote = function() end, function() end
      clock = 112
      assertTrue(E.StartSimulation(3420, 16, 12))
      local kb = tickGarbage(E, 112)
      assertTrue(E.IsSimulating())
      assertTrue(#E.GetRuntime().activeVisible >= 6, "the test must run with rows in view")
      D.RenderReminders, D.RenderNote = render, renderNote
      assertTrue(kb < 4, string.format("100 simulated ticks allocated %.1f KB", kb))
      E.CancelTest()
    end)

    -- `/tk test` or a simulation, whichever `kind` says.
    local function begin(kind)
      if kind == "sim" then
        clock = P + 8
        assertTrue(E.StartSimulation(3420, 16, 8))
      else
        E.RunLiveTest(clock)
      end
      assertTrue(E.IsTestRunning(), kind)
    end

    test("6.1b review C1: a boss pushed over /tk test or a simulation is the one put back", function()
      for _, kind in ipairs({ "test", "sim" }) do
        setUp()
        begin(kind)
        MRF.FireCallback("PLAN_UPDATED", 3420, 16)
        MRF.FireCallback("PLAN_UPDATED", 0, 16) -- no boss: nothing to remember
        assertTrue(E.IsTestRunning(), kind .. ": still playing")
        assertEqual(E.GetRuntime().plan.encounterId, 0, kind)
        E.CancelTest()
        local r = E.GetRuntime()
        assertEqual(r.encounterId, 3420, kind)
        assertEqual(r.plan.encounterId, 3420, kind)
        assertTrue(r.bossExplicit, kind)

        setUp()
        begin(kind)
        MRF.FireCallback("PLAN_UPDATED", 3420, 16)
        clock, heard = P - 10, {}
        MRF.FireCallback("PULL_STARTED", 10)
        E.Tick(clock)
        ticks(-10, -0.05)
        assertTrue(string.find(table.concat(heard, "\n"), "cue Pre", 1, true) ~= nil, kind .. ": B's pre-pull line")

        setUp()
        begin(kind)
        MRF.FireCallback("PLAN_UPDATED", 3420, 16)
        local shownFor
        local show = E.ShowAssignments
        E.ShowAssignments = function() shownFor = E.GetRuntime().encounterId end
        MRF.FireCallback("READY_CHECK_STARTED")
        E.ShowAssignments = show
        assertEqual(shownFor, 3420, kind .. ": assignments of B")
      end
    end)

    test("6.1b review C1: /tk boss over /tk test or a simulation ends it, and the pick stays", function()
      for _, kind in ipairs({ "test", "sim" }) do
        setUp()
        begin(kind)
        MRF.FireCallback("SELECT_BOSS", "")
        assertTrue(E.IsTestRunning(), kind .. ": listing changes nothing")
        MRF.FireCallback("SELECT_BOSS", "3420")
        assertFalse(E.IsTestRunning(), kind)
        assertEqual(E.GetRuntime().encounterId, 3420, kind)
        assertEqual(E.GetRuntime().plan.encounterId, 3420, kind)
        assertEqual(strataOfRows(), "MEDIUM", kind)
      end
    end)

    test("6.1b review C2: drawing that throws for the stand-in plan leaves nothing stuck", function()
      setUp(3420)
      pull(nil, 40)
      local clean = table.concat(heard, "\n")
      local targets = { { D, "RenderNote" }, { D, "ClearReminders" }, { MRem.NoteParser, "FormatText" } }
      for _, target in ipairs(targets) do
        for _, when in ipairs({ "start", "run", "stop" }) do
          local label = target[2] .. " at " .. when
          setUp()
          local owner, name = target[1], target[2]
          local original = owner[name]
          local function bad(...)
            local plan = E.GetRuntime().plan
            if plan and plan.encounterId == 0 then
              error("boom")
            end
            return original(...)
          end
          if when == "start" then owner[name] = bad end
          clock = P + 8
          local ran = pcall(E.StartSimulation, 3420, 16, 8)
          assertTrue(ran, label .. ": StartSimulation itself never throws")
          if when == "run" then
            owner[name] = bad
            assertTrue(pcall(ticks, 8, 12), label .. ": nor do its ticks")
          end
          if when == "stop" then owner[name] = bad end
          assertTrue(pcall(E.CancelTest), label .. ": nor stopping")
          owner[name] = original
          assertLoadedAgain(label)
          setUp(3420)
          pull(nil, 40)
          assertEqual(table.concat(heard, "\n"), clean, label .. ": then a clean pull")
          assertEqual(strataOfRows(), "MEDIUM", label)
          E.StopSession()
        end
      end
      -- A real pull's stop with a throwing draw: nothing stays on either.
      setUp(3420)
      pull(nil, 2)
      local clear = D.ClearReminders
      D.ClearReminders = function() error("boom") end
      E.StopSession()
      D.ClearReminders = clear
      assertFalse(E.GetRuntime().active)
    end)

    test("6.1b review C5: a ready check or a pull with no timer ends /tk test and drops its speech", function()
      setUp()
      _G.UnitIsGroupLeader = function() return true end
      _G.IsInInstance = function() return true, "raid" end
      local realSend, sent = MRF.Comms.Send, {}
      MRF.Comms.Send = function(kind, payload)
        if kind == "PLAN_PUSH" or kind == "PLAN_MORE" then sent[#sent + 1] = payload.encounterId end
        return 1, 1, 10
      end
      _G.RoomForty_Data.plans[2].planRev = 30
      E.LoadBoss(3421, 16, nil, true)
      E.RunLiveTest(clock)
      cleared = 0
      readyCheck("push first")
      assertFalse(E.IsTestRunning())
      assertEqual(cleared, 1)
      assertEqual(table.concat(sent, ","), "3421,3420", "each once, the loaded boss first")
      MRF.Comms.Send = realSend
      _G.UnitIsGroupLeader, _G.IsInInstance = nil, nil

      setUp()
      E.RunLiveTest(clock)
      cleared = 0
      E.StartSession(3420, 16, P)
      assertFalse(E.IsTestRunning())
      assertEqual(cleared, 1)
      assertEqual(E.GetRuntime().encounterId, 3420)

      -- During a real pull a ready check touches nothing.
      cleared = 0
      local reminders = E.GetRuntime().reminders
      MRF.FireCallback("READY_CHECK_STARTED")
      assertTrue(E.GetRuntime().active)
      assertEqual(E.GetRuntime().reminders, reminders)
      assertEqual(E.GetRuntime().startedAt, P)
      assertEqual(cleared, 0)
      E.StopSession()
    end)

    test("6.1b review C6: rows and rings made while raised are raised too", function()
      setUp()
      D.SetRaised(true)
      local list = {}
      for i = 1, #D.GetItemPool() + 3 do
        list[i] = { entry = { id = "r" .. i, text = "x", displayType = "circle" }, remaining = 3, lookahead = 8, progress = 0.5 }
      end
      local before = #D.GetItemPool()
      D.RenderReminders(list)
      assertTrue(#D.GetItemPool() > before)
      assertTrue(D.GetItemPool()[#D.GetItemPool()].ring ~= nil)
      assertEqual(strataOfRows(), "FULLSCREEN")
      D.SetRaised(false)
      assertEqual(strataOfRows(), "MEDIUM")
      D.ClearReminders()
    end)

    test("6.1b review C6: Simulate leaves Move on screen, and the ticker calls Tick", function()
      setUp()
      MRF.Preview.Enter()
      clock = P + 8
      assertTrue(E.StartSimulation(3420, 16, 8))
      assertFalse(MRF.Preview.IsActive())
      local tick, ticked = E.Tick, nil
      E.Tick = function(now) ticked = now end
      engineTicker:Fire("OnUpdate", 0.06)
      E.Tick = tick
      assertEqual(ticked, clock)
      E.CancelTest()
    end)

    test("6.1b review C8: with no timed phase for any of your lines, Simulate says why", function()
      setUp()
      _G.RoomForty_Data.bossTimelines["3420-16"].phases = { { n = 1, t = 0, label = "P1" } }
      local cds = _G.RoomForty_Data.plans[1].cds
      cds.pre, cds.a, cds.b, cds.c = nil, nil, nil, nil
      local ok, why = E.StartSimulation(3420, 16, 0)
      assertFalse(ok)
      assertEqual(why, "Your reminders are in phases the saved timeline has no time for.")
      assertFalse(E.IsTestRunning())
      assertEqual(E.GetRuntime().encounterId, 3421)
    end)

    E.CancelTest()
    E.StopSession()
    Bus.ResetForTests()
    MRF.Audio.PlayCue, MRF.Audio.PlayCountdownTick = real.cue, real.tick
    MRF.Audio.PlayWarningSound, MRF.Audio.ClearTTSQueue = real.warn, real.clear
    D.ClearReminders()
    _G.GetTime, _G.RoomForty_Data = nil, nil
  end
end
