-- The reminder engine and LivePush.
local t = ...
local assertEqual, assertTrue, assertFalse, test = t.assertEqual, t.assertTrue, t.assertFalse, t.test
local RF, Reminders = t.RF, t.Reminders

test("Engine fires personal cues only (showShared visuals-only), time==0 phase cues, pre-pull, and reload recovery", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  RF.Audio.ResetForTests()
  RF.EncounterBus.ResetForTests()

  RF.Profile.SetOverride("reminders.showShared", true)
  _G.RoomForty_Data = {
    plans = {
      {
        encounterId = 3420,
        difficultyId = 16,
        planRev = 5000,
        rows = {
          r1 = { name = "Aegispal", realm = "Area 52", key = "aegispal-area52", class = "PALADIN" },
          r2 = { name = "Teammate", realm = "Area 52", key = "teammate-area52", class = "PRIEST" },
        },
        cds = {
          c1 = { row = "r1", spellId = 31821, t = 10, timer = "pull", countdown = 3, note = "Aura Mastery" },
          c2 = { row = "r2", spellId = 62618, t = 10, timer = "pull", countdown = 3, note = "Teammate Barrier" },
          c3 = { row = "r1", spellId = 642, ph = 2, pt = 0, timer = "phase", countdown = 0, note = "Instant P2" },
        },
        notes = {},
      },
    },
    bossTimelines = {
      ["3420-16"] = {
        duration = 200,
        phases = { { n = 1, t = 0, label = "P1" }, { n = 2, t = 60, label = "P2" } },
      },
    },
  }

  local identity = {
    name = "Aegispal", nameRealm = "Aegispal-Area52", key = "aegispal-area52",
    classToken = "PALADIN", classId = 2, specId = 65, role = "healer", range = "melee", subgroup = 1,
  }

  RF.EncounterBus.StartEncounter(3420, "Sszorak", 16, 20, 100)
  Reminders.Engine.StartSession(3420, 16, 100, identity)

  -- Both c1 (mine) and c2 (teammate) are visible, but ONLY c1 fires countdown & cue audio!
  local vis1, ev1 = Reminders.Engine.Evaluate(107.2)
  assertEqual(#vis1, 2)
  assertEqual(#ev1, 1)
  assertEqual(ev1[1].id, "cd:c1")

  local _, ev2 = Reminders.Engine.Evaluate(110.0)
  assertEqual(#ev2, 1)
  assertEqual(ev2[1].id, "cd:c1")

  -- GQ-7: time == 0 on Phase 2 start fires immediately at phase start (t=150).
  Reminders.Engine.SetPhase(2, 150, "bigwigs")
  local _, evP2 = Reminders.Engine.Evaluate(150.0)
  assertEqual(#evP2, 1)
  assertEqual(evP2[1].text, "Instant P2")

  -- Mid-pull /reload recovery skips already-passed c1 (t=10) without replaying audio.
  Reminders.Engine.StopSession()
  Reminders.Engine.RecoverSession({ encounterId = 3420, difficultyId = 16, startedAt = 100, phase = 1 }, 130, identity)
  local _, evRec = Reminders.Engine.Evaluate(130.1)
  assertEqual(#evRec, 0)

  Reminders.Engine.StopSession()
  _G.RoomForty_Data = nil
end)

test("C17: LivePush.OnReadyCheck gates auto-push on raid instance and matching difficulty", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  RF.Comms.ResetForTests()
  _G.RoomForty_Data = {
    week = Reminders.PlanMerge.CurrentRaidWeek(),
    plans = {
      { encounterId = 3420, difficultyId = 15, week = Reminders.PlanMerge.CurrentRaidWeek(), planRev = 5000, rows = {}, cds = {}, notes = {} },
      { encounterId = 3420, difficultyId = 16, week = Reminders.PlanMerge.CurrentRaidWeek(), planRev = 6000, rows = {}, cds = {}, notes = {} },
    },
  }
  _G.UnitIsGroupLeader = function() return true end
  local inInst, instType, instDiff = false, "none", 16
  _G.IsInInstance = function() return inInst, instType end
  _G.GetInstanceInfo = function() return "Raid", instType, instDiff end

  -- In town (not raid): OnReadyCheck must NOT push!
  Reminders.Engine.LoadBoss(3420, 16)
  assertFalse(Reminders.LivePush.OnReadyCheck())

  -- In Heroic raid (diff 15) with Mythic plan loaded: must NOT push wrong difficulty!
  inInst, instType, instDiff = true, "raid", 15
  assertFalse(Reminders.LivePush.OnReadyCheck())
  for _, p in ipairs(_G.RoomForty_Data.plans) do p.notes = { n = { t = 5, who = "all", text = "Line" } } end

  -- LoadDefaultPreview inside Heroic raid picks diff 15 automatically -> OnReadyCheck pushes!
  Reminders.Engine.LoadDefaultPreview()
  local active = Reminders.Engine.GetActivePlan()
  assertEqual(active.difficultyId, 15)
  assertTrue(Reminders.LivePush.OnReadyCheck())

  _G.UnitIsGroupLeader = nil
  _G.IsInInstance = nil
  _G.GetInstanceInfo = nil
  _G.RoomForty_Data = nil
end)

-- ---- 11. Follow-up regressions (F1, F5, F6, Comms secret sender) -----------

test("F1: Loaded but silent boss mod still allows static timeline phase fallback until boss mod reports", function()
  RF.EncounterBus.ResetForTests()
  local bwCbs = {}
  _G.BigWigsLoader = {
    RegisterMessage = function(_, name, fn) bwCbs[name] = fn end,
  }
  RF.EncounterBus.HookBossMods()
  assertTrue(RF.EncounterBus.HasBossMod())

  -- Boss mod is loaded, but silent (e.g. outdated module for new boss).
  RF.EncounterBus.StartEncounter(3420, "NewBoss", 16, 20, 100)
  local phases = { { n = 1, t = 0 }, { n = 2, t = 120 } }
  RF.EncounterBus.CheckTimelinePhases(phases, 230)
  assertEqual(RF.EncounterBus.GetState().phase, 2)
  assertEqual(RF.EncounterBus.GetState().phaseSource, "timeline")
  assertEqual(RF.EncounterBus.GetState().phaseStartedAt, 230)

  -- If BigWigs later reports stage 2 at t=245, it overrides timeline phaseStartedAt and owns future stages.
  bwCbs["BigWigs_SetStage"]("BigWigs_SetStage", {}, 2)
  assertEqual(RF.EncounterBus.GetState().phase, 2)
  assertEqual(RF.EncounterBus.GetState().phaseSource, "bigwigs")

  -- Once BigWigs has reported, timeline fallback stays off for stage 3.
  local phases3 = { { n = 1, t = 0 }, { n = 2, t = 120 }, { n = 3, t = 200 } }
  RF.EncounterBus.CheckTimelinePhases(phases3, 400)
  assertEqual(RF.EncounterBus.GetState().phase, 2)

  _G.BigWigsLoader = nil
end)

test("F5: Audio ignores foreign TTS FINISHED before our STARTED while watchdog nil still recovers", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  RF.Audio.ResetForTests()

  local calls = {}
  _G.C_VoiceChat = {
    SpeakText = function(_, text) calls[#calls + 1] = text end,
  }

  RF.Audio.Speak("Ours", { module = "Reminders" })
  RF.Audio.Speak("Next", { module = "Reminders" })
  assertEqual(#calls, 1)

  -- Foreign addon's FINISHED (id 999) arrives before our STARTED: must NOT prematurely advance queue!
  RF.Audio.OnTTSFinished(999)
  assertEqual(#calls, 1)
  assertEqual(RF.Audio.GetTTSState().active, "Ours")

  -- Watchdog timeout (nil utteranceId) still recovers and advances queue cleanly.
  RF.Audio.OnTTSFinished(nil)
  assertEqual(#calls, 2)
  assertEqual(calls[2], "Next")

  RF.Audio.OnTTSFinished(nil)
  _G.C_VoiceChat = nil
end)

test("C2: Audio.OnTTSFailed advances queue immediately while awaiting start without 6s watchdog stall", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  RF.Audio.ResetForTests()

  local calls = {}
  _G.C_VoiceChat = {
    SpeakText = function(_, text) calls[#calls + 1] = text end,
  }

  RF.Audio.Speak("Failing cue", { module = "Reminders" })
  RF.Audio.Speak("Queued follow-up", { module = "Reminders" })
  assertEqual(#calls, 1)
  assertEqual(RF.Audio.GetTTSState().active, "Failing cue")

  -- FAILED fires before STARTED (with arbitrary status code, not utteranceId): must advance immediately.
  RF.Audio.OnTTSFailed(4)
  assertEqual(#calls, 2)
  assertEqual(calls[2], "Queued follow-up")
  assertEqual(RF.Audio.GetTTSState().active, "Queued follow-up")

  -- FAILED after STARTED also advances cleanly regardless of utteranceId.
  RF.Audio.OnTTSStarted(77)
  RF.Audio.OnTTSFailed(999)
  assertFalse(RF.Audio.GetTTSState().speaking)
  _G.C_VoiceChat = nil
end)

test("F6: RecoverEncounterOnLogin without saved encounter clears stale encounter fields", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  RF.EncounterBus.ResetForTests()
  RF.EncounterBus.StartEncounter(3420, "StaleBoss", 16, 20, 50)
  RF.EncounterBus.SetPhase(2, "manual", 90)
  -- Wipe persisted record to simulate unpersisted mid-pull /reload
  _G.RoomFortyDB.activeEncounter = nil
  _G.IsEncounterInProgress = function() return true end

  local recovered = RF.EncounterBus.RecoverEncounterOnLogin(200)
  assertFalse(recovered)
  local st = RF.EncounterBus.GetState()
  assertTrue(st.inEncounter)
  assertEqual(st.encounterId, nil)
  assertEqual(st.encounterName, nil)
  assertEqual(st.phase, 1)
  assertEqual(st.startedAt, 200)
  assertEqual(st.phaseSource, "pull")

  _G.IsEncounterInProgress = nil
end)

test("Comms.IsAuthorizedOfficerSender checks secret before string comparison (Nit)", function()
  local secretSender = setmetatable({}, {
    __eq = function() error("secret value comparison forbidden") end,
  })
  _G.issecretvalue = function(v) return v == secretSender end
  local ok, allowed = pcall(RF.Comms.IsAuthorizedOfficerSender, secretSender)
  assertTrue(ok, "must not error when sender is secret")
  assertFalse(allowed)
  _G.issecretvalue = nil
end)

test("Every FontString is created with a font template, so SetText can never hit 'Font not set'", function()
  local files = {
    "Audio", "Break", "Comms", "EncounterBus", "Glow", "Init", "Mover", "Preview", "Profile", "ReadyCheck", "Settings", "Sounds", "Theme", "Widgets",
  }
  local paths = {}
  for i = 1, #files do paths[#paths + 1] = "assets/addon/RoomForty/" .. files[i] .. ".lua" end
  for _, n in ipairs({ "Display", "Engine", "LivePush", "NoteParser", "PlanMerge", "TagMatcher", "TimelineModel", "TimelineCanvas", "TimelineSpellbook", "TimelineEditor", "TimelineEdit", "TimelineWindow" }) do
    paths[#paths + 1] = "assets/addon/RoomForty_Reminders/" .. n .. ".lua"
  end
  for _, n in ipairs({ "Core", "AutoInvite", "Consumables", "Tooltips", "Repair", "BattleRes", "CombatTimer", "CombatLog" }) do
    paths[#paths + 1] = "assets/addon/RoomForty_QoL/" .. n .. ".lua"
  end
  for _, n in ipairs({ "Core", "Sealed", "Choices", "Saved", "Learned", "Recorder", "Engine", "Native", "Display", "Warnings", "Results", "Test" }) do
    paths[#paths + 1] = "assets/addon/RoomForty_Timers/" .. n .. ".lua"
  end
  local bad = {}
  for _, path in ipairs(paths) do
    local fh = assert(io.open(path, "r"))
    local n = 0
    for line in fh:lines() do
      n = n + 1
      for args in line:gmatch("CreateFontString(%b())") do
        local _, commas = args:gsub(",", "")
        if commas < 2 then bad[#bad + 1] = path .. ":" .. n end
      end
    end
    fh:close()
  end
  assertEqual(#bad, 0, "CreateFontString without a template at " .. table.concat(bad, ", "))
end)
