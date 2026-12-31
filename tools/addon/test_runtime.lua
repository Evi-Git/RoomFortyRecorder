-- Pasting, /tk break and pull, speech sync and countdown sounds.
local t = ...
local assertEqual, assertTrue, assertFalse, test = t.assertEqual, t.assertTrue, t.assertFalse, t.test
local RF, Reminders, TESTER, guildPlan, bigPlanData = t.RF, t.Reminders, t.TESTER, t.guildPlan, t.bigPlanData
local tickGarbage = t.tickGarbage

-- ---- 16. Wave 6.1c runtime fixes (Q1/Q2/Q6/Q7, C27, NSRT grammar parity) ----

test("Q2: A pasted note adds to the guild plan instead of replacing it, and never cues a repeat", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  -- The plan was last edited long BEFORE the paste: that used to make the paste win outright.
  _G.RoomForty_Data = { plans = { guildPlan(5000) } }
  Reminders.LivePush.ApplyPastedNote(table.concat({
    "EncounterID:3420;Difficulty:Mythic;Name:Boss;",
    "Bring two healthstones",
    "time:21;ph:1;tag:Aegispal;spellid:31821;text:Aura Mastery;", -- repeats c1 (1s off)
    "time:40;ph:1;tag:healer;text:Healer stack;",
    "time:50;ph:1;tag:tank;text:Tank swap;",
    "assign:Soak left;tag:Aegispal;",
    "assign:Soak right;tag:tank;",
  }, "\n"), false)

  local plan, src = Reminders.PlanMerge.SelectActivePlan(3420, 16)
  assertEqual(src, "data", "the synced plan must stay active")
  local mine, all, static, assigns = Reminders.PlanMerge.CompilePlan(plan, nil, TESTER, {})
  assertEqual(#mine, 2, "plan CD + healer line; the repeated Aura Mastery is dropped")
  assertEqual(mine[1].id, "cd:c1")
  assertEqual(mine[2].text, "Healer stack")
  assertEqual(#all, 3, "the tank line is listed for the All view")
  assertEqual(static[1], "Bring two healthstones")
  assertEqual(#assigns, 1)
  assertEqual(assigns[1], "Soak left")

  -- Each op records the plan revision it was pasted on, for the later personal-layer sync.
  local bucket = _G.RoomFortyDB.personalReminders["3420-16"]
  assertEqual(bucket.custom[1].baseRev, 5000)
  assertEqual(bucket.custom[1].source, "paste")
  _G.RoomForty_Data = nil
end)

test("N1: A paste on a multi-phase boss drops phase 1 repeats, and still tells phases apart", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  local timeline = { phases = { { n = 1, t = 0 }, { n = 2, t = 120 } } }
  local plan = guildPlan(5000)
  plan.cds.c1.timer = nil -- what the server sends: phase 1, timer "phase"
  plan.cds.c2 = { row = "r1", spellId = 31821, t = 150, ph = 2, pt = 30, note = "Aura Mastery" }
  Reminders.LivePush.ApplyPastedNote(table.concat({
    "EncounterID:3420;Difficulty:Mythic;Name:Boss;",
    "time:20;ph:1;tag:Aegispal;spellid:31821;", -- c1
    "time:30;ph:2;tag:Aegispal;spellid:31821;", -- c2
    "time:30;ph:1;tag:Aegispal;spellid:31821;text:New;", -- c2's time, but in phase 1
  }, "\n"), false)
  local mine = Reminders.PlanMerge.CompilePlan(plan, timeline, TESTER, {})
  assertEqual(#mine, 3)
  assertEqual(mine[1].id, "cd:c1")
  assertEqual(mine[1].timer, "phase")
  assertEqual(mine[2].text, "New")
  assertEqual(mine[3].id, "cd:c2")
end)

test("N3: A pasted line is only a repeat for the same teammate, however the note names them", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  local plan = guildPlan(5000)
  plan.rows.r2 = { name = "Bubbles", realm = "Area 52", key = "bubbles-area52", class = "PALADIN" }
  plan.cds = { b = { row = "r2", spellId = 31821, t = 30, timer = "pull", note = "Aura Mastery" } }
  plan.notes = {
    n1 = { who = "g2", t = 60, timer = "pull", text = "Soak" },
    n2 = { who = "class:PRIEST", t = 70, timer = "pull", text = "Fade" },
    n3 = { who = "row:r2", t = 80, timer = "pull", text = "Bait" },
    n4 = { who = "dps", t = 90, timer = "pull", text = "Burn" },
  }
  local function allWith(...)
    Reminders.LivePush.ApplyPastedNote("EncounterID:3420;Difficulty:Mythic;\n" .. table.concat({ ... }, "\n"), false)
    local _, all = Reminders.PlanMerge.CompilePlan(plan, nil, TESTER, {})
    return #all
  end
  assertEqual(allWith("time:30;tag:bubbles;spellid:31821;"), 5, "same raider, no realm")
  assertEqual(allWith("time:30;tag:Bubbles-Area52;spellid:31821;"), 5, "same raider, with realm")
  assertEqual(allWith("time:31;tag:Otherpal;spellid:31821;"), 6, "another raider's Aura Mastery")
  assertEqual(allWith("time:30;tag:Bubbles-Illidan;spellid:31821;"), 6, "same name, another realm")
  assertEqual(allWith("time:30;tag:Bubbles Otherpal;spellid:31821;"), 6, "a second raider was added")
  -- The Toolkit's own export of those notes (`whoTag` in plans/export.ts).
  assertEqual(allWith("time:60;tag:group2;text:Soak;", "time:70;tag:5;text:Fade;",
    "time:80;tag:Bubbles;text:Bait;", "time:90;tag:damager;text:Burn;"), 5, "exported notes are repeats")
end)

test("N2: /tk break cancels on cancel/stop/off and never starts a break from a typo", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  RF.Comms.ResetForTests()
  RF.EncounterBus.ResetForTests()
  local realSend, sent = RF.Comms.Send, {}
  RF.Comms.Send = function(kind, payload) sent[#sent + 1] = kind .. payload.sec end
  for _, typo in ipairs({ "10m", "cancle", "-5", "nan", "inf", "0x5", "5 5", "0.5", "0.01", "61" }) do
    assertFalse(RF.EncounterBus.RequestBreak(typo), typo)
  end
  assertEqual(#sent, 0, "nothing may be broadcast")
  for _, word in ipairs({ "cancel", " STOP ", "off", "0" }) do
    assertTrue(RF.EncounterBus.RequestBreak(word))
    assertEqual(sent[#sent], "BREAK0", word)
  end
  assertTrue(RF.EncounterBus.RequestBreak(""))
  assertEqual(sent[#sent], "BREAK300")
  assertTrue(RF.EncounterBus.RequestBreak("7.5"))
  assertEqual(sent[#sent], "BREAK450")
  RF.Comms.Send = realSend
  RF.EncounterBus.ResetForTests()
end)

-- Speech as measured in game (probe 12.1.7): it starts 0.25s after SpeakText, a callout
-- lasts ~2s and a number ~1.1s with its trailing silence.
local function withFakeVoice(fn)
  local voice = { clock = 1000, spoken = {}, pending = {}, nextId = 0 }
  local realTime, realVoice = _G.GetTime, _G.C_VoiceChat
  _G.GetTime = function() return voice.clock end
  _G.C_VoiceChat = {
    SpeakText = function(_, text)
      local id = voice.nextId
      voice.nextId = id + 1
      local length = tonumber(text) and 1.1 or 2.0
      voice.spoken[#voice.spoken + 1] = { text = text, at = voice.clock + 0.25, ends = voice.clock + 0.25 + length }
      table.insert(voice.pending, { at = voice.clock + 0.25, run = function() RF.Audio.OnTTSStarted(id) end })
      table.insert(voice.pending, { at = voice.clock + 0.25 + length, run = function() RF.Audio.OnTTSFinished(id) end })
    end,
  }
  function voice.step(dt)
    voice.clock = voice.clock + dt
    table.sort(voice.pending, function(a, b) return a.at < b.at end)
    while voice.pending[1] and voice.pending[1].at <= voice.clock do
      table.remove(voice.pending, 1).run()
    end
  end
  local ok, err = pcall(fn, voice)
  _G.GetTime, _G.C_VoiceChat = realTime, realVoice
  RF.Audio.ResetForTests()
  if not ok then error(err, 0) end
end

-- A number is heard for under 0.85s (the rest is silence), and never starts during a callout.
local function assertNumbersClearOfCallouts(spoken)
  for _, number in ipairs(spoken) do
    for _, callout in ipairs(spoken) do
      if tonumber(number.text) and not tonumber(callout.text) then
        assertTrue(number.at >= callout.ends or callout.at - number.at >= 0.849,
          string.format("'%s' at %.2f talks over '%s' at %.2f", number.text, number.at - 1000, callout.text, callout.at - 1000))
      end
    end
  end
end

test("Speech sync: /tk test says every number on its second and every callout at zero", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  RF.Audio.ResetForTests()
  withFakeVoice(function(voice)
    local E = Reminders.Engine
    E.LoadDefaultPreview()
    E.RunLiveTest(1000)
    local due = {}
    for _, rem in ipairs(E.GetRuntime().reminders) do
      for n = rem.countdown, 1, -1 do
        due[#due + 1] = { text = tostring(n), at = 1000 + rem.t - n }
      end
      due[#due + 1] = { text = Reminders.NoteParser.ToSpeechText(rem.text), at = 1000 + rem.t }
    end
    while voice.clock < 1031 do
      voice.step(0.05)
      E.Evaluate(voice.clock)
    end
    if os.getenv("RF_SHOW_SPEECH") then
      for _, s in ipairs(voice.spoken) do print(string.format("        %5.2fs  %s", s.at - 1000, s.text)) end
    end
    assertEqual(#voice.spoken, #due)
    for i, want in ipairs(due) do
      local got = voice.spoken[i]
      assertEqual(got.text, want.text, "line " .. i)
      assertTrue(math.abs(got.at - want.at) <= 0.2, string.format("'%s' started at %.2f, due %.2f", want.text, got.at, want.at))
    end
    assertFalse(E.GetRuntime().active)
  end)
end)

test("Speech sync: crossing countdowns never mix numbers, talk over a callout, or delay one", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  RF.Audio.ResetForTests()
  withFakeVoice(function(voice)
    local E = Reminders.Engine
    E.LoadDefaultPreview()
    E.RunLiveTest(1000)
    -- The old /tk test: the third countdown starts before the second callout.
    local rows = E.GetRuntime().reminders
    for i, t in ipairs({ 4, 8, 12 }) do rows[i].t, rows[i].absT, rows[i].pt = t, t, t end
    while voice.clock < 1016 do
      voice.step(0.05)
      E.Evaluate(voice.clock)
    end
    local callouts = {}
    assertNumbersClearOfCallouts(voice.spoken)
    for _, s in ipairs(voice.spoken) do
      if tonumber(s.text) then
        local left = (s.at < 1004 and 1004 or s.at < 1008 and 1008 or 1012) - s.at
        assertTrue(math.abs(left - tonumber(s.text)) <= 0.2, string.format("'%s' with %.2fs left", s.text, left))
      else
        callouts[#callouts + 1] = s.at - 1000
      end
    end
    assertEqual(#callouts, 3)
    for i, t in ipairs({ 4, 8, 12 }) do
      assertTrue(math.abs(callouts[i] - t) <= 0.2, string.format("callout %d at %.2f", i, callouts[i]))
    end
    E.StopSession()
  end)
end)

test("Speech sync: no number starts right before a callout, whatever the spacing, countdown or ttsTimer", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  withFakeVoice(function(voice)
    local E = Reminders.Engine
    -- Runs two reminders, the first due at 8s, and returns what was spoken.
    local function run(gap, firstCountdown, ttsTimer, tick)
      RF.Audio.ResetForTests()
      voice.clock, voice.spoken, voice.pending = 1000, {}, {}
      E.LoadDefaultPreview()
      E.RunLiveTest(1000)
      local rows = E.GetRuntime().reminders
      rows[3] = nil
      rows[1].t, rows[1].countdown, rows[1].ttsTimer = 8, firstCountdown, ttsTimer
      rows[2].t, rows[2].countdown = 8 + gap, 5
      while voice.clock < 1016 do
        voice.step(tick or 0.05)
        E.Evaluate(voice.clock)
      end
      E.StopSession()
      assertNumbersClearOfCallouts(voice.spoken)
      return voice.spoken
    end
    for gap = 2.5, 5, 0.25 do
      run(gap, 3)
      run(gap, 0)
      run(gap, 3, 2)
      run(gap, 3, 0)
    end
    -- The guard leaves a reminder's own countdown whole, also at about 7 fps.
    for _, tick in ipairs({ 0.05, 0.15 }) do
      local spoken = run(5, 3, nil, tick)
      for i, text in ipairs({ "3", "2", "1" }) do assertEqual(spoken[i].text, text) end
    end
  end)
end)

test("Countdown sounds: ttsOverSound speaks numbers, and a sound pack keeps its own full countdown", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  local realFetch, realPlay, played = RF.Theme.FetchSound, _G.PlaySoundFile, {}
  RF.Theme.FetchSound = function(name)
    return name:match("^RF Countdown") and name or nil
  end
  local ok, err = pcall(withFakeVoice, function(voice)
    _G.PlaySoundFile = function(path) played[#played + 1] = path; return true end
    local A, E = RF.Audio, Reminders.Engine
    A.ResetForTests()
    E.LoadDefaultPreview()
    E.RunLiveTest(1000)
    while voice.clock < 1006 do
      voice.step(0.05)
      E.Evaluate(voice.clock)
    end
    E.StopSession()
    assertEqual(table.concat(played, ","), "RF Countdown 3,RF Countdown 2,RF Countdown 1")
    -- A pack number is skipped during a callout too.
    A.ResetForTests()
    A.Speak("Callout", { module = "Reminders" })
    assertEqual(A.PlayCountdownTick(2, "Reminders"), nil)

    A.ResetForTests()
    assertEqual(A.GetCountdownLead(), 0)
    assertEqual(A.PlayCountdownTick(2, "Reminders"), "ogg")
    RF.Profile.SetOverride("audio.ttsOverSound", true)
    assertEqual(A.GetCountdownLead(), 0.25)
    assertEqual(A.PlayCountdownTick(2, "Reminders"), "tts")
    -- Without speech the pack is still better than silence.
    RF.Profile.SetOverride("audio.ttsEnabled", false)
    assertEqual(A.GetCountdownLead(), 0)
    assertEqual(A.PlayCountdownTick(2, "Reminders"), "ogg")
  end)
  RF.Theme.FetchSound, _G.PlaySoundFile = realFetch, realPlay
  if not ok then error(err, 0) end
end)

test("Warning Style 'Sound file': one sound at each reminder's warning time, no numbers, callouts on time", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  local realPlay, played = _G.PlaySound, {}
  local ok, err = pcall(withFakeVoice, function(voice)
    _G.PlaySound = function(id) played[#played + 1] = { id = id, at = voice.clock - 1000 }; return true end
    local E = Reminders.Engine
    RF.Profile.SetOverride("audio.warnStyle", "sound")
    E.LoadDefaultPreview()
    E.RunLiveTest(1000)
    while voice.clock < 1027 do
      voice.step(0.05)
      E.Evaluate(voice.clock)
    end
    E.StopSession()
    -- /tk test: callouts at 4s (countdown 3), 12s (3) and 25s (10).
    assertEqual(#played, 3, "one warning per reminder")
    local want = { 1, 9, 15 }
    for i = 1, 3 do
      assertEqual(played[i].id, 8959, "default warning sound is Raid Warning")
      assertTrue(math.abs(played[i].at - want[i]) <= 0.06, string.format("warning %d at %.2fs, want %ds", i, played[i].at, want[i]))
    end
    local callouts = 0
    for _, sp in ipairs(voice.spoken) do
      assertTrue(tonumber(sp.text) == nil, "no spoken numbers with Sound file, heard " .. sp.text)
      callouts = callouts + 1
    end
    assertEqual(callouts, 3, "callouts are still spoken at zero")

    -- Warnings off: no sound, no numbers, callouts only.
    played = {}
    voice.spoken = {}
    RF.Profile.SetOverride("audio.countdownEnabled", false)
    E.LoadDefaultPreview()
    E.RunLiveTest(voice.clock)
    local stopAt = voice.clock + 27
    while voice.clock < stopAt do
      voice.step(0.05)
      E.Evaluate(voice.clock)
    end
    E.StopSession()
    assertEqual(#played, 0, "no warning sound when warnings are off")
    assertEqual(#voice.spoken, 3)
  end)
  _G.PlaySound = realPlay
  RF.Profile.ResetActiveProfileOverrides()
  if not ok then error(err, 0) end
end)

test("Warning Sound picker: built-in sounds first, then SharedMedia without repeats; names resolve to play", function()
  local realStub = _G.LibStub
  local lsm = {
    List = function(_, t) return t == "sound" and { "None", "Raid Warning", "BigWigs: Alarm" } or {} end,
    Fetch = function(_, t, name) return t == "sound" and name == "BigWigs: Alarm" and "Interface\\Alarm.ogg" or nil end,
  }
  _G.LibStub = function() return lsm end
  local ok, err = pcall(function()
    -- No SOUNDKIT outside the game: only the sounds with a known ID are offered.
    assertEqual(table.concat(RF.Theme.ListSounds(), ","), "Raid Warning,Ready Check,BigWigs: Alarm")
    assertEqual(RF.Theme.FetchSound("Raid Warning"), 8959)
    assertEqual(RF.Theme.FetchSound("BigWigs: Alarm"), "Interface\\Alarm.ogg")
    _G.SOUNDKIT = { RAID_WARNING = 8959, READY_CHECK = 8960, ALARM_CLOCK_WARNING_3 = 12889, PVP_THROUGH_QUEUE = 8459 }
    assertEqual(#RF.Theme.ListSounds(), 5)
    assertEqual(RF.Theme.FetchSound("Alarm Clock"), 12889)
  end)
  _G.LibStub, _G.SOUNDKIT = realStub, nil
  if not ok then error(err, 0) end
end)

test("#288 N1: SharedMedia FileDataIDs play through PlaySoundFile; built-in names through PlaySound", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  RF.Audio.ResetForTests()
  local realStub, realPlay, realFile = _G.LibStub, _G.PlaySound, _G.PlaySoundFile
  local kit, file = {}, {}
  local lsm = {
    List = function(_, t) return t == "sound" and { "LSM FileID", "LSM Path" } or {} end,
    Fetch = function(_, t, name)
      if t ~= "sound" then return nil end
      if name == "LSM FileID" then return 567458 end
      if name == "LSM Path" then return "Interface\\Alarm.ogg" end
      return nil
    end,
  }
  _G.LibStub = function() return lsm end
  _G.PlaySound = function(id) kit[#kit + 1] = id; return true end
  _G.PlaySoundFile = function(f) file[#file + 1] = f; return true end
  local ok, err = pcall(function()
    local snd, isKit = RF.Theme.FetchSound("LSM FileID")
    assertEqual(snd, 567458)
    assertEqual(isKit, false)
    snd, isKit = RF.Theme.FetchSound("Raid Warning")
    assertEqual(snd, 8959)
    assertEqual(isKit, true)

    RF.Profile.SetOverride("audio.warnSound", "LSM FileID")
    assertEqual(RF.Audio.PlayWarningSound("Reminders"), "ogg")
    RF.Profile.SetOverride("audio.warnSound", "LSM Path")
    assertEqual(RF.Audio.PlayWarningSound("Reminders"), "ogg")
    RF.Profile.SetOverride("audio.warnSound", "Raid Warning")
    assertEqual(RF.Audio.PlayWarningSound("Reminders"), "ogg")
    assertEqual(table.concat(file, ","), "567458,Interface\\Alarm.ogg", "SharedMedia sounds use PlaySoundFile")
    assertEqual(table.concat(kit, ","), "8959", "only the built-in name uses PlaySound, no Raid Warning fallback")

    -- A cue named after a SharedMedia FileDataID plays as a file too.
    file = {}
    assertEqual(RF.Audio.PlayCue({ module = "Reminders", soundName = "LSM FileID", ttsDisabled = true }), "ogg")
    assertEqual(file[1], 567458)
  end)
  _G.LibStub, _G.PlaySound, _G.PlaySoundFile = realStub, realPlay, realFile
  RF.Profile.ResetActiveProfileOverrides()
  if not ok then error(err, 0) end
end)

test("#288 N2: reminders warning on the same tick share one warning sound", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  local realPlay, played = _G.PlaySound, {}
  local ok, err = pcall(withFakeVoice, function(voice)
    _G.PlaySound = function(id) played[#played + 1] = { id = id, at = voice.clock - 1000 }; return true end
    local E = Reminders.Engine
    RF.Profile.SetOverride("audio.warnStyle", "sound")
    E.LoadDefaultPreview()
    E.RunLiveTest(1000)
    local rt = E.GetRuntime()
    local twin = {}
    for k, v in pairs(rt.reminders[1]) do twin[k] = v end
    twin.id = "test-1-twin"
    table.insert(rt.reminders, 2, twin)
    while voice.clock < 1023 do
      voice.step(0.05)
      E.Evaluate(voice.clock)
    end
    assertTrue(rt.firedWarnings["test-1"] and rt.firedWarnings["test-1-twin"], "both reminders count as warned")
    E.StopSession()
    assertEqual(#played, 3, "two reminders at 4s give one sound, not two")
  end)
  _G.PlaySound = realPlay
  RF.Profile.ResetActiveProfileOverrides()
  if not ok then error(err, 0) end
end)

test("N3: numbers whose speech events never come are forgotten", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  RF.Audio.ResetForTests()
  withFakeVoice(function(voice)
    for _ = 1, 50 do
      voice.pending = {}
      voice.clock = voice.clock + 1.1
      RF.Audio.PlayCountdownTick(1, "Reminders")
    end
    assertEqual(#voice.spoken, 50)
    assertEqual(RF.Audio.GetTTSState().pendingStarts, 1)
  end)
end)

test("Speech sync: countdown events never advance the callout queue, and stale callouts are dropped", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  RF.Audio.ResetForTests()
  withFakeVoice(function(voice)
    voice.pending = {}
    local said = voice.spoken
    RF.Audio.PlayCountdownTick(1, "Reminders")
    RF.Audio.Speak("First", { module = "Reminders" })
    RF.Audio.Speak("Second", { module = "Reminders" })
    RF.Audio.OnTTSStarted(0)
    RF.Audio.OnTTSStarted(1)
    RF.Audio.OnTTSFinished(0) -- the number
    assertEqual(#said, 2)
    assertEqual(RF.Audio.GetTTSState().active, "First")
    voice.clock = voice.clock + 5
    RF.Audio.OnTTSFinished(1)
    assertEqual(#said, 2, "a callout 5s late must not be spoken")
    assertFalse(RF.Audio.GetTTSState().speaking)
    -- A failed number leaves the queue alone.
    RF.Audio.PlayCountdownTick(1, "Reminders")
    RF.Audio.Speak("Third", { module = "Reminders" })
    RF.Audio.OnTTSFailed(0)
    assertEqual(RF.Audio.GetTTSState().active, "Third")
    assertEqual(RF.Audio.PlayCountdownTick(2, "Reminders"), nil)
  end)
end)

test("/tk pull cancels on cancel/stop/off and never starts a timer from a typo", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  RF.Comms.ResetForTests()
  RF.EncounterBus.ResetForTests()
  local realSend, sent, blizzard = RF.Comms.Send, {}, {}
  RF.Comms.Send = function(kind, payload) sent[#sent + 1] = kind .. payload.sec end
  _G.C_PartyInfo = { DoCountdown = function(sec) blizzard[#blizzard + 1] = sec end }
  for _, typo in ipairs({ "10s", "cancle", "-5", "nan", "inf", "0x5", "5 5", "0.5", "61" }) do
    assertFalse(RF.EncounterBus.RequestPull(typo), typo)
  end
  assertEqual(#sent + #blizzard, 0, "nothing may be broadcast")
  assertTrue(RF.EncounterBus.RequestPull(""))
  assertEqual(sent[#sent], "PULL10")
  assertTrue(RF.EncounterBus.GetState().pullEndAt > 0)
  for _, word in ipairs({ "cancel", " STOP ", "off", "0" }) do
    assertTrue(RF.EncounterBus.RequestPull(word))
    assertEqual(sent[#sent], "PULL0", word)
    assertEqual(blizzard[#blizzard], 0, word)
    assertEqual(RF.EncounterBus.GetState().pullEndAt, 0)
  end
  assertTrue(RF.EncounterBus.RequestPull("7"))
  assertEqual(blizzard[#blizzard], 7)

  local before = #sent
  _G.IsInRaid = function() return true end
  assertFalse(RF.EncounterBus.RequestPull("10"), "raiders without assist can't start one")
  _G.IsInRaid = nil
  RF.EncounterBus.StartEncounter(3420, "Boss", 16, 20, 100)
  assertFalse(RF.EncounterBus.RequestPull("10"), "not during a boss pull")
  assertEqual(#sent, before)
  _G.C_PartyInfo = nil
  RF.Comms.Send = realSend
  RF.EncounterBus.ResetForTests()
end)

test("Q2: Re-pasting replaces the last paste; clearing keeps the raider's own reminders", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  local own = { id = "mine-1", t = 5, text = "My own" }
  _G.RoomFortyDB.personalReminders["3420-16"] = { custom = { own } }
  local header = "EncounterID:3420;Difficulty:Mythic;\n"
  Reminders.LivePush.ApplyPastedNote(header .. "time:10;text:First;", false)
  Reminders.LivePush.ApplyPastedNote(header .. "time:11;text:Second;", false)
  local custom = _G.RoomFortyDB.personalReminders["3420-16"].custom
  assertEqual(#custom, 2)
  assertEqual(custom[2].text, "Second")

  assertEqual(Reminders.LivePush.ClearPastedNotes(), 1)
  custom = _G.RoomFortyDB.personalReminders["3420-16"].custom
  assertEqual(#custom, 1)
  assertEqual(custom[1], own)

  -- /tk push clear clears both kinds.
  Reminders.LivePush.ApplyPastedNote(header .. "time:10;text:Third;", false)
  _G.RoomFortyDB.livePush["3420-16"] = guildPlan(6000)
  local pushes, pastes = Reminders.LivePush.ClearLivePush("")
  assertEqual(pushes, 1)
  assertEqual(pastes, 1)
end)

test("Q2: 0.1.0 pastedNotes move into the personal layer once", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  local at = RF.ServerTime() - 2 * 86400
  _G.RoomFortyDB.pastedNotes = {
    ["3420-16"] = {
      encounterId = 3420, difficultyId = 16, planRev = at * 1000000 + 2,
      reminders = { { id = "paste-1", t = 10, ph = 1, pt = 10, tag = "everyone", text = "Old paste", colors = "1 0 0 1" } },
      staticLines = { "Old line" },
    },
    broken = "not a plan",
  }
  assertEqual(Reminders.PlanMerge.MigratePastedNotes(), 1)
  assertEqual(_G.RoomFortyDB.pastedNotes, nil)
  local info = Reminders.PlanMerge.GetPasteInfo("3420-16")
  assertEqual(info.count, 2)
  assertEqual(info.at, at)
  assertEqual(Reminders.Display.DescribeSource("data", info), "Synced + pasted note · 2d old")
  assertEqual(Reminders.Display.DescribeSource("paste", info), "Pasted Note · 2d old")
  local mine = Reminders.PlanMerge.CompilePlan(nil, nil, TESTER, { bossKey = "3420-16" })
  assertEqual(mine[1].colors[1], 1)
  assertEqual(Reminders.PlanMerge.MigratePastedNotes(), 0)
end)

test("Q2: Apply & Push keeps one copy for the officer, and falls back to a local paste when sending fails", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  RF.Comms.ResetForTests()
  _G.UnitIsGroupLeader = function() return true end
  local header = "EncounterID:3420;Difficulty:Mythic;\n"
  Reminders.LivePush.ApplyPastedNote(header .. "time:10;text:Older local;", false)
  Reminders.LivePush.ApplyPastedNote(header .. "time:10;text:Shared;\nassign:Soak;tag:everyone;", true)
  assertEqual(Reminders.PlanMerge.GetPasteInfo("3420-16"), nil)
  assertEqual(_G.RoomFortyDB.livePush["3420-16"].reminders[1].text, "Shared")
  local _, _, _, assigns = Reminders.PlanMerge.CompilePlan(_G.RoomFortyDB.livePush["3420-16"], nil, TESTER, {})
  assertEqual(assigns[1], "Soak")

  local kept = _G.RoomFortyDB.livePush["3420-16"]
  local realSend = RF.Comms.Send
  RF.Comms.Send = function() return 0, 0, 99999, "payload_too_large" end
  _G.RoomFortyDB.livePush["3420-16"].planRev = 1
  Reminders.LivePush.ApplyPastedNote(header .. "time:10;text:Too big;", true)
  RF.Comms.Send = realSend
  assertEqual(_G.RoomFortyDB.livePush["3420-16"], kept, "the previous push must be restored")
  assertEqual(Reminders.PlanMerge.GetPasteInfo("3420-16").count, 1)
  _G.UnitIsGroupLeader = nil
end)

test("Q6: /tk test puts back what was loaded, refuses mid-pull, and survives a setting change", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  _G.RoomForty_Data = nil
  local E = Reminders.Engine
  E.LoadDefaultPreview()
  E.RunLiveTest(100)
  assertEqual(E.GetRuntime().planSource, "test")
  E.Reload() -- what SETTING_CHANGED runs
  assertEqual(#E.GetRuntime().reminders, 3, "changing a setting must not wipe the running test")
  E.Evaluate(127)
  assertTrue(E.GetRuntime().active, "the last line, at 25 s, is seen out")
  E.Evaluate(131)
  assertFalse(E.GetRuntime().active)
  assertEqual(E.GetRuntime().planSource, nil)
  assertEqual(#E.GetRuntime().reminders, 0)
  assertEqual(#E.GetRuntime().staticLines, 0)

  -- A boss picked with /tk boss comes back, still explicit; running the test twice keeps it.
  _G.RoomForty_Data = { plans = { guildPlan(5000) } }
  E.LoadBoss(3420, 16, TESTER, true)
  E.RunLiveTest(200)
  E.RunLiveTest(205)
  E.Evaluate(236)
  assertEqual(E.GetRuntime().encounterId, 3420)
  assertEqual(E.GetRuntime().planSource, "data")
  assertTrue(E.IsExplicitBoss())

  E.StartSession(3420, 16, 300, TESTER)
  assertFalse(E.RunLiveTest(301))
  assertEqual(E.GetRuntime().planSource, "data")
  assertTrue(E.GetRuntime().active)
  E.StopSession()
  E.LoadDefaultPreview()
  _G.RoomForty_Data = nil
end)

test("Q7: Breaks interoperate with BigWigs/DBM, start once per break, and are officer-only", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  RF.Comms.ResetForTests()
  RF.EncounterBus.ResetForTests()
  local started, canceled = 0, 0
  local owner = {}
  RF.RegisterCallback("BREAK_STARTED", owner, function() started = started + 1 end)
  RF.RegisterCallback("BREAK_CANCELED", owner, function() canceled = canceled + 1 end)
  local clock = 1000
  _G.GetTime = function() return clock end
  local leader = true
  _G.IsInGroup = function(category) return category == nil end
  _G.IsInRaid = function() return true end
  _G.GetNumGroupMembers = function() return 2 end
  _G.GetNormalizedRealmName = function() return "Area52" end
  _G.UnitName = function(u)
    if u == "player" or u == "raid1" then return "Officer", nil end
    if u == "raid2" then return "Raider", nil end
  end
  _G.UnitIsGroupLeader = function(u) return leader and (u == "player" or u == "raid1") end
  _G.UnitIsGroupAssistant = function() return false end
  local sent = {}
  _G.C_ChatInfo = { SendAddonMessage = function(prefix, msg, ch) sent[#sent + 1] = { prefix, msg, ch } return 0 end }

  assertTrue(RF.EncounterBus.RequestBreak(5))
  local d5
  for i = 1, #sent do if sent[i][1] == "D5" then d5 = sent[i] end end
  assertTrue(d5 ~= nil, "BigWigs/DBM users must be told")
  assertEqual(d5[2], "\t1\tBT\t300")
  assertEqual(d5[3], "RAID")
  -- Our own D5 echo and BigWigs' callback are the same break.
  clock = 1001
  assertFalse(RF.EncounterBus.HandleBossModMessage("\t1\tBT\t300", "RAID", "Officer-Area52"))
  assertEqual(started, 1)
  assertTrue(RF.Break.IsRunning())

  -- Cancel, also echoed.
  assertTrue(RF.EncounterBus.RequestBreak(0))
  RF.EncounterBus.HandleBossModMessage("\t1\tBT\t0", "RAID", "Officer-Area52")
  assertEqual(canceled, 1)
  assertFalse(RF.Break.IsRunning())

  -- DBM-style message with a filled first field; raiders, whispers, junk and other D5 traffic are ignored.
  assertTrue(RF.EncounterBus.HandleBossModMessage("Officer-Area52\t1\tBT\t600", "RAID", "Officer-Area52"))
  RF.EncounterBus.StartBreak(0)
  assertFalse(RF.EncounterBus.HandleBossModMessage("\t1\tBT\t600", "RAID", "Raider-Area52"))
  assertFalse(RF.EncounterBus.HandleBossModMessage("\t1\tBT\t600", "WHISPER", "Officer-Area52"))
  assertFalse(RF.EncounterBus.HandleBossModMessage("\t1\tBT\t30", "RAID", "Officer-Area52"))
  assertFalse(RF.EncounterBus.HandleBossModMessage("\t1\tBT\t999999", "RAID", "Officer-Area52"))
  assertFalse(RF.EncounterBus.HandleBossModMessage("\t1\tV\t300", "RAID", "Officer-Area52"))
  assertEqual(started, 2)

  -- Not for non-officers, out-of-range lengths, or combat (it would be queued and start late).
  leader = false
  assertFalse(RF.EncounterBus.RequestBreak(5))
  leader = true
  assertFalse(RF.EncounterBus.RequestBreak(61))
  RF.Comms.SetInEncounter(true)
  assertFalse(RF.EncounterBus.RequestBreak(5))
  RF.Comms.SetInEncounter(false)

  -- A pull ends the break.
  RF.EncounterBus.RequestBreak(5)
  RF.EncounterBus.StartEncounter(3420, "Boss", 16, 20, clock)
  assertFalse(RF.Break.IsRunning())

  RF.UnregisterCallback("BREAK_STARTED", owner)
  RF.UnregisterCallback("BREAK_CANCELED", owner)
  RF.EncounterBus.ResetForTests()
  for _, g in ipairs({ "GetTime", "IsInGroup", "IsInRaid", "GetNumGroupMembers", "GetNormalizedRealmName",
    "UnitName", "UnitIsGroupLeader", "UnitIsGroupAssistant", "C_ChatInfo" }) do
    _G[g] = nil
  end
end)

test("C27: A version reply without a reqId never replaces the one that matched our check", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  RF.ReadyCheck.RunVersionCheck()
  local reqId = RF.ReadyCheck.GetActiveVersionReqId()
  assertTrue(RF.ReadyCheck.HandleVersionResponse({ ver = "0.1.0", reqId = reqId, addons = { Details = "v1" } }, "Raider-Area52"))
  assertFalse(RF.ReadyCheck.HandleVersionResponse({ ver = "0.1.0", addons = {} }, "Raider-Area52"))
  assertEqual(RF.ReadyCheck.GetVersionResponses()["raider-area52"].addons.Details, "v1")
  -- A 1.9.192 client that only ever answers without an id still counts.
  assertTrue(RF.ReadyCheck.HandleVersionResponse({ ver = "0.1.0" }, "Legacy-Area52"))
  assertTrue(RF.ReadyCheck.HandleVersionResponse({ ver = "0.1.1" }, "Legacy-Area52"))
  assertFalse(RF.ReadyCheck.HandleVersionResponse({ ver = "0.1.1" }, " "), "N10: unreadable sender")
  assertEqual(RF.ReadyCheck.GetVersionResponses()[""], nil)
end)

test("NSRT grammar: glowunit, colors and assign parse, compile, and reject junk from a push", function()
  local P = Reminders.NoteParser
  local blocks = P.Parse(table.concat({
    "EncounterID:3420;Difficulty:Mythic;",
    "time:30;tag:Aegispal;spellid:10060;glowunit:Healera Magebee-Area52;colors:0.2 0.4 0.6 1;DisplayType:Text;text:PI;",
    "assign:Soak {rt1};tag:group1 tank;",
    "assign:Everyone stacks;",
  }, "\n"))
  local r = blocks[1].reminders[1]
  assertEqual(#r.glowUnits, 2)
  assertEqual(r.glowUnits[2], "Magebee-Area52")
  assertEqual(r.colors[3], 0.6)
  assertEqual(#blocks[1].staticLines, 0, "assign lines are not free text")
  assertEqual(blocks[1].assignments[1].tag, "group1 tank")
  assertEqual(blocks[1].assignments[2].tag, "everyone")

  local mine, _, _, assigns = Reminders.PlanMerge.CompilePlan(blocks[1], nil, TESTER, { db = {} })
  assertEqual(mine[1].displayType, "text")
  assertEqual(mine[1].colors[1], 0.2)
  assertEqual(mine[1].glowUnits[1], "Healera")
  assertEqual(#assigns, 2)

  assertEqual(P.ParseColors("255 128 0")[1], 1)
  assertEqual(P.ParseColors("red"), nil)
  assertEqual(P.ParseColors("1 x 0"), nil)
  assertEqual(P.ParseColors({ {}, 1, 1 }), nil)
  assertEqual(P.ParseGlowUnits({ {}, 5 }), nil)
  blocks[1].planRev = 5
  assertTrue(Reminders.PlanMerge.ValidatePlanPayload(blocks[1]))
  blocks[1].assignments = { { text = {} } }
  assertFalse(Reminders.PlanMerge.ValidatePlanPayload(blocks[1]))
end)

test("Q3: The reminder tick creates no garbage (engine)", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  RF.EncounterBus.ResetForTests()
  RF.Profile.SetOverride("audio.enabled", false)
  RF.Profile.SetOverride("reminders.showShared", true)
  _G.RoomForty_Data = bigPlanData()
  local me = { name = "Tester", nameRealm = "Tester-Area52", key = "tester-area52", classToken = "PALADIN", role = "healer" }
  Reminders.Engine.StartSession(3420, 16, 100, me)
  -- 12s..17s into the pull: rows in view, changing order, two cues a second.
  local kb = tickGarbage(Reminders.Engine, 112)
  assertTrue(#Reminders.Engine.GetRuntime().activeVisible >= 6, "the test must run with rows on screen")
  if os.getenv("RF_SHOW_GARBAGE") then print(string.format("        engine: %.1f KB / 5 s", kb)) end
  assertTrue(kb < 4, string.format("100 engine ticks allocated %.1f KB (budget 4 KB)", kb))
  Reminders.Engine.StopSession()
  _G.RoomForty_Data = nil
end)
