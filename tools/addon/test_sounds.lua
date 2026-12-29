-- Our own voice clips and alert sounds (slice 6.8). Loaded by test_lua.lua.
local t = ...
local test, assertEqual, assertTrue, assertFalse = t.test, t.assertEqual, t.assertTrue, t.assertFalse
local fight, fightPlan = t.fight, t.fightPlan

local PACK_INDEX = "assets/addon-sounds/RoomForty_Sounds/Index.lua"
local TARGET = "Alerts\\target-low.ogg"

local function fakePack()
  local voice = {
    { "Rally", 0.57, "Voice\\Rally.ogg", "rally", "rallyingcry" },
    { "AOE", 0.74, "Voice\\AOE.ogg", "aoe" },
  }
  for n = 10, 1, -1 do voice[#voice + 1] = { tostring(n), n == 6 and 0.7 or 0.45, "Voice\\" .. n .. ".ogg", "n" .. n, tostring(n) } end
  return { format = 1, version = "1.0.0", voice = voice, alerts = {
    { "Glass tap", "Info", "Alerts\\glass-tap.ogg" },
    { "Siren", "Warning", "Alerts\\siren.ogg" },
    { "Target (low)", "On you", TARGET },
  } }
end

-- A game with the pack in it, which notes every file, speech and stop as "what@second".
local function withPack(opts, fn)
  fight(opts, function(g)
    if opts.pack ~= false then _G.RoomForty_SoundPack = opts.pack or fakePack() end
    g.played, g.stopped = {}, {}
    _G.PlaySoundFile = function(path)
      if opts.missing and string.find(path, opts.missing, 1, true) then return nil end
      g.played[#g.played + 1] = { at = g.now, path = path, name = string.match(path, "([^\\]+)%.ogg$") or path }
      return true, #g.played
    end
    _G.StopSound = function(handle) g.stopped[#g.stopped + 1] = handle end
    g.RF.Audio.ResetForTests()
    function g.files()
      local out = {}
      for i, p in ipairs(g.played) do out[i] = p.name end
      return table.concat(out, " ")
    end
    fn(g, g.RF.Audio)
  end)
end

local function cue(at, countdown, extra)
  local plan = fightPlan({ a = { at } })
  local cd = plan.cds.a
  cd.countdown = countdown
  for k, v in pairs(extra or {}) do cd[k] = v end
  return { plan }
end

test("6.8 countdown: our numbers on the second, then Target (low) with the callout", function()
  withPack({ plans = cue(15, 10) }, function(g)
    g.start()
    g.run(20)
    assertEqual(g.files(), "10 9 8 7 6 5 4 3 2 1 target-low")
    for i = 1, 10 do
      local off = g.played[i].at - g.pull - (15 - (11 - i))
      assertTrue(off >= 0 and off <= 0.08, "number " .. (11 - i) .. " is off by " .. off)
    end
    local zero = g.played[11].at - g.pull
    assertTrue(zero >= 14.84 and zero <= 14.93, "0 at " .. zero)
    assertEqual(#g.spoken, 1, "the callout is Windows speech")
    assertEqual(g.spoken[1].text, "a")
    assertTrue(math.abs(g.spoken[1].at - g.played[11].at) < 0.001, "at the same moment")
  end)
end)

test("6.8 sound at 0: only after a countdown that was heard; None and another sound", function()
  withPack({ plans = cue(10) }, function(g)
    g.start(); g.run(14)
    assertEqual(g.files(), "", "a line without a countdown has no 0")
    assertEqual(g.said(), "a@10")
  end)
  withPack({ plans = cue(10, 3) }, function(g)
    g.RF.Profile.SetOverride("audio.countdownEnd", "None")
    g.start(); g.run(14)
    assertEqual(g.files(), "3 2 1")
  end)
  withPack({ plans = cue(10, 3) }, function(g)
    g.RF.Profile.SetOverride("audio.countdownEnd", "Siren -Toolkit")
    g.start(); g.run(14)
    assertEqual(g.files(), "3 2 1 siren")
  end)
  for _, off in ipairs({ "audio.countdownEnabled", "audio.enabled" }) do
    withPack({ plans = cue(10, 3) }, function(g)
      g.RF.Profile.SetOverride(off, false)
      g.start(); g.run(14)
      assertEqual(g.files(), "", off)
    end)
  end
  withPack({ plans = cue(10, 3, { ttsDisabled = true, soundName = "Siren -Toolkit" }) }, function(g)
    g.start(); g.run(14)
    assertEqual(g.files(), "3 2 1 siren target-low", "with the line's own sound too")
  end)
end)

test("6.8 sound at 0: a pull that ends during the countdown has none, nor does the next", function()
  withPack({ plans = cue(10, 5) }, function(g)
    g.start(); g.run(8.5)
    g.finish(); g.run(5)
    assertEqual(g.files(), "5 4 3 2")
    g.start(); g.run(4)
    assertEqual(g.files(), "5 4 3 2")
    -- The next pull's callout is due with no number heard in it.
    g.RF.Audio.PlayCountdownTick = function() return nil end
    g.run(8)
    assertEqual(g.files(), "5 4 3 2")
  end)
end)

test("6.8 sound at 0: none after an early callout, or long after the line", function()
  withPack({ plans = cue(10, 5, { ttsTimer = 3 }) }, function(g)
    g.start(); g.run(14)
    assertEqual(g.files(), "5 4")
    assertEqual(g.said(), "a@7")
  end)
  -- Early enough to take the "1", or not.
  for early, want in pairs({ [0.8] = "5 4 3 2", [0.35] = "5 4 3 2", [0.3] = "5 4 3 2 1 target-low" }) do
    withPack({ plans = cue(10, 5, { ttsTimer = early }) }, function(g)
      g.start(); g.run(14)
      assertEqual(g.files(), want, early .. " s early")
    end)
  end
  withPack({ plans = cue(10, 5) }, function(g)
    g.start(); g.run(9.5)
    g.now = g.now + 1.2 -- the game froze
    g.run(1)
    assertEqual(g.files(), "5 4 3 2 1")
  end)
end)

test("6.8 sound at 0: a phase the boss mod corrects starts its countdown over", function()
  withPack({ plans = cue(10, 5) }, function(g)
    g.start(); g.run(6)
    assertTrue(next(g.rt.countedAloud) ~= nil)
    local rem = g.rt.reminders[1]
    rem.timer, rem.ph, rem.stage = "phase", 2, nil
    g.rt.phaseStartedAt[2] = g.now - 6
    rem.pt = 10
    g.Rem.Engine.SetPhase(2, g.now, "bigwigs")
    assertEqual(next(g.rt.countedAloud), nil)
  end)
end)

test("6.8 sound at 0: a reload, a new pull timer and a test forget what was counted", function()
  withPack({ plans = cue(10, 5) }, function(g)
    local E = g.Rem.Engine
    local function leftOver() g.rt.countedAloud = { x = true } end
    leftOver()
    E.RecoverSession({ encounterId = 3429, difficultyId = 16, startedAt = g.now }, g.now)
    assertEqual(next(g.rt.countedAloud), nil, "reload")
    E.StopSession()
    leftOver()
    E.StartPullCountdown(10, g.now)
    assertEqual(next(g.rt.countedAloud), nil, "pull timer")
    E.StopSession()
    leftOver()
    g.inEncounter = false
    E.RunLiveTest(g.now)
    assertEqual(next(g.rt.countedAloud), nil, "test")
  end)
end)

test("6.8 sound at 0: a reminder's countdown silences the timers' one", function()
  withPack({ plans = {} }, function(g, A)
    A.PlayCountdownTick(1, "Reminders")
    g.now = g.now + 0.9
    assertEqual(A.PlayCountdownEnd("Timers"), nil)
    assertEqual(A.PlayCountdownEnd("Reminders"), "ogg")
    g.now = g.now + 1
    assertEqual(A.PlayCountdownEnd("Timers"), "ogg")
  end)
end)

test("6.8 voice: Windows speech unless the raider chooses ours", function()
  withPack({ plans = {} }, function(g, A)
    A.Speak("Rallying Cry", { module = "Reminders" })
    g.run(3)
    assertEqual(g.files(), "")
    assertEqual(g.spoken[1].text, "Rallying Cry")
    g.RF.Profile.SetOverride("audio.voice", "toolkit")
    for _, text in ipairs({ "Rallying Cry", "a.o.e!", "Rally the troops", "Rally \195\169" }) do
      A.Speak(text, { module = "Reminders" })
      g.run(3)
    end
    assertEqual(g.files(), "Rally AOE")
    assertEqual(#g.spoken, 3, "no clip says those")
    assertEqual(g.spoken[2].text, "Rally the troops")
    g.RF.Profile.SetOverride("audio.ttsEnabled", false)
    assertFalse(A.Speak("Rally", { module = "Reminders" }))
    g.run(1)
    assertEqual(g.files(), "Rally AOE", "callouts off is off for clips too")
  end)
end)

test("6.8 voice: a clip picked for a line plays with either voice, and with callouts off", function()
  for _, set in ipairs({ {}, { "audio.voice", "toolkit" }, { "audio.ttsEnabled", false }, { "audio.ttsOverSound", true } }) do
    withPack({ plans = cue(10, nil, { soundName = "Rally -Toolkit voice" }) }, function(g)
      if set[1] then g.RF.Profile.SetOverride(set[1], set[2]) end
      g.start(); g.run(14)
      assertEqual(g.files(), "Rally")
      assertEqual(#g.spoken, 0)
    end)
  end
  -- The file is gone: read out, or silent with callouts off, and the next one still comes.
  withPack({ plans = {}, missing = "Rally" }, function(g, A)
    A.PlayCue({ module = "Reminders", soundName = "Rally -Toolkit voice" })
    g.run(1)
    assertEqual(g.spoken[1].text, "Rally")
    g.RF.Profile.SetOverride("audio.ttsEnabled", false)
    A.PlayCue({ module = "Reminders", soundName = "Rally -Toolkit voice" })
    A.PlayCue({ module = "Reminders", soundName = "AOE -Toolkit voice" })
    g.run(1)
    assertEqual(#g.spoken, 1)
    assertEqual(g.files(), "AOE")
    -- One that waits behind the missing file isn't stuck there.
    A.PlayCountdownTick(6, "Timers") -- so that both wait
    A.PlayCue({ module = "Reminders", soundName = "Rally -Toolkit voice" })
    A.PlayCue({ module = "Reminders", soundName = "AOE -Toolkit voice" })
    g.run(2)
    assertEqual(g.files(), "AOE 6 AOE")
  end)
end)

test("6.8 voice: clips, speech and numbers never talk over each other", function()
  withPack({ plans = {} }, function(g, A)
    g.RF.Profile.SetOverride("audio.voice", "toolkit")
    A.Speak("Rally", { module = "Reminders" })
    A.Speak("AOE", { module = "Reminders" })
    A.Speak("Something else", { module = "Reminders" })
    assertEqual(A.PlayCountdownTick(3, "Reminders"), nil, "no number during a clip")
    -- Another addon's speech ends: that says nothing about our clip.
    A.OnTTSFinished(77)
    A.OnTTSFailed()
    assertEqual(g.files(), "Rally")
    g.run(3)
    assertEqual(g.files(), "Rally AOE")
    assertTrue(g.played[2].at - g.played[1].at >= 0.57)
    assertTrue(g.spoken[1].at - g.played[2].at >= 0.74)

    -- A callout waits for the end of a number, and is said once.
    assertEqual(A.PlayCountdownTick(6, "Timers"), "ogg")
    local from = g.now
    assertTrue(A.Speak("Rally", { module = "Reminders" }), "accepted")
    assertTrue(A.Speak("AOE", { module = "Reminders" }))
    assertEqual(#g.played, 3)
    g.run(3)
    assertEqual(g.files(), "Rally AOE 6 Rally AOE")
    assertTrue(g.played[4].at - from >= 0.7 and g.played[4].at - from < 0.75)

    -- While it waits no other number starts.
    A.PlayCountdownTick(6, "Timers")
    A.Speak("Rally", { module = "Reminders" })
    g.run(0.3)
    assertEqual(A.PlayCountdownTick(5, "Reminders"), nil)
    g.run(3)
    assertEqual(g.files(), "Rally AOE 6 Rally AOE 6 Rally")
  end)
end)

test("6.8 voice: a number that would run into a callout is skipped", function()
  -- "6" lasts 0.7 s; b is due 0.65 s after it.
  local plan = fightPlan({ a = { 16 }, b = { 10.8 } })
  plan.cds.a.countdown = 6
  withPack({ plans = { plan } }, function(g)
    g.start(); g.run(20)
    local text = " " .. g.files() .. " "
    assertFalse(string.find(text, " 6 ", 1, true) ~= nil, text)
  end)
end)

test("6.8 voice: Stop and the end of a fight stop a clip, not somebody else's speech", function()
  withPack({ plans = {} }, function(g, A)
    local stops = 0
    _G.C_VoiceChat.StopSpeakingText = function() stops = stops + 1 end
    g.RF.Profile.SetOverride("audio.voice", "toolkit")
    A.Speak("Rally", { module = "Reminders", owner = "me" })
    A.Speak("AOE", { module = "Reminders" })
    A.StopSpeech("me")
    assertEqual(table.concat(g.stopped, ","), "1")
    assertEqual(stops, 0)
    assertEqual(g.files(), "Rally AOE", "what waited behind it comes now")
    g.run(0.66) -- the first clip would have ended here
    assertTrue(A.GetTTSState().speaking, "the second one still plays")
    A.ClearTTSQueue()
    assertEqual(table.concat(g.stopped, ","), "1,2")
    assertFalse(A.GetTTSState().speaking)
    A.PlayCountdownTick(6, "Reminders")
    A.ClearTTSQueue()
    assertEqual(table.concat(g.stopped, ","), "1,2,3", "a number too")
    -- A stop while a callout waits for a number: nothing of it is left.
    A.PlayCountdownTick(6, "Reminders")
    A.Speak("Rally", { module = "Reminders" })
    g.run(0.3)
    A.ClearTTSQueue()
    assertEqual(A.PlayCountdownTick(6, "Reminders"), "ogg")
    A.Speak("AOE", { module = "Reminders" })
    local from, before = g.now, #g.played
    g.run(0.68) -- the old wait ends in here
    assertEqual(#g.played, before)
    g.run(0.1)
    assertEqual(g.played[#g.played].name, "AOE")
    assertTrue(g.played[#g.played].at - from >= 0.7)
    -- Stop in the editor finds a picked clip by its owner.
    g.run(1)
    A.PlayCue({ module = "Reminders", soundName = "Rally -Toolkit voice", owner = "me" })
    assertTrue(A.HasSpeech("me"))
  end)
end)

test("6.8 simulate: past the voice's speed picked clips are quiet, sounds play", function()
  local E
  for _, case in ipairs({ { 1, "Rally" }, { 10, "" } }) do
    withPack({ plans = cue(5, nil, { soundName = "Rally -Toolkit voice", ttsDisabled = true }) }, function(g)
      E = g.Rem.Engine
      g.inEncounter = false
      E.SetSimSpeed(case[1])
      assertTrue(E.StartSimulation(3429, 16, 0))
      local warned = 0
      _G.PlaySound = function() warned = warned + 1; return true, 1 end
      g.run(7)
      E.SetSimSpeed(1)
      assertEqual(warned, 0, "no raid warning in its place")
      assertEqual(g.files(), case[2], "at " .. case[1] .. "x")
    end)
  end
end)

test("6.8 countdown: always ours, whatever another pack or the voice settings say", function()
  withPack({ plans = {} }, function(g, A)
    _G.LibStub = function()
      return { Fetch = function() return "Interface\\other.ogg" end, List = function() return {} end }
    end
    assertEqual(A.GetCountdownLead(), 0)
    A.PlayCountdownTick(4, "Reminders")
    assertEqual(g.files(), "4")
    g.RF.Profile.SetOverride("audio.ttsOverSound", true)
    assertEqual(A.GetCountdownLead(), 0)
    assertEqual(A.PlayCountdownTick(3, "Reminders"), "ogg")
    g.RF.Profile.SetOverride("audio.ttsEnabled", false)
    assertEqual(A.PlayCountdownTick(2, "Reminders"), "ogg")
    assertEqual(g.files(), "4 3 2")
  end)
end)

test("6.8 without the folder, or with one from a later Toolkit, all is as before", function()
  local later = fakePack()
  later.format = 2
  for _, pack in ipairs({ false, later }) do
    withPack({ plans = cue(10, 3), pack = pack }, function(g, A)
      g.RF.Profile.SetOverride("audio.voice", "toolkit")
      g.start(); g.run(14)
      assertEqual(g.files(), "")
      assertEqual(#g.spoken, 4, "3 2 1 and the callout")
      assertEqual(#g.RF.Sounds.Alerts() + #g.RF.Sounds.Voices(), 0)
      assertFalse(g.RF.Sounds.RegisterMedia())
      assertEqual(A.PlayCue({ module = "Reminders", soundName = "Rally -Toolkit voice", ttsText = "Fallback" }), "tts")
    end)
  end
end)

test("6.8 countdown: with the game's sound off, the numbers are spoken as before", function()
  withPack({ plans = {}, missing = "Voice" }, function(g, A)
    assertEqual(A.PlayCountdownTick(3, "Reminders"), "tts")
    assertEqual(g.spoken[1].text, "3")
  end)
end)

test("6.8 lists: alerts by kind, voice clips only where a line's sound is picked", function()
  withPack({ plans = {} }, function(g)
    local registered = {}
    local lsm = {
      Register = function(_, kind, name, path) registered[#registered + 1] = kind .. ":" .. name .. "=" .. path end,
      List = function() return { "None", "Zed", "|cffe8b450Siren -Toolkit|r" } end,
      Fetch = function() return nil end,
    }
    _G.LibStub = function() return lsm end
    g.fire("PLAYER_LOGIN")
    assertEqual(#registered, 3, "alerts only")
    assertEqual(registered[1], "sound:|cffe8b450Glass tap -Toolkit|r=Interface\\AddOns\\RoomForty_Sounds\\Alerts\\glass-tap.ogg")
    local function names(withVoice)
      local out = {}
      for i, o in ipairs(g.RF.Theme.SoundOptions(withVoice)) do out[i] = o[1] end
      return table.concat(out, ",")
    end
    local plain = names()
    assertTrue(string.find(plain, "Glass tap -Toolkit,Siren -Toolkit,Target (low) -Toolkit,Zed", 1, true) ~= nil, plain)
    assertFalse(string.find(plain, "voice", 1, true) ~= nil)
    assertTrue(string.find(names(true), "Zed,Rally -Toolkit voice,AOE -Toolkit voice", 1, true) ~= nil)
    for _, o in ipairs(g.RF.Theme.SoundOptions(true)) do
      if o[1] == "Siren -Toolkit" then assertEqual(o[2], "|cffe8b450Siren -Toolkit|r") end
    end
    -- Plans and pasted notes may lose the case.
    local siren = "Interface\\AddOns\\RoomForty_Sounds\\Alerts\\siren.ogg"
    assertEqual(g.RF.Theme.FetchSound("siren -toolkit"), siren)
    assertEqual(g.RF.Theme.FetchSound("|cffe8b450Siren -Toolkit|r"), siren, "as SharedMedia names it")
    assertEqual(g.RF.Sounds.Label("Zed"), "Zed")
    -- Plans made with Toolkit 1.9.201 have the names of then.
    assertEqual(g.RF.Theme.FetchSound("Toolkit: Siren"), siren)
    assertEqual(g.RF.Sounds.Label("Toolkit: Siren"), "|cffe8b450Siren -Toolkit|r")
    assertEqual(g.RF.Sounds.VoiceClip("Toolkit voice: Rally").text, "Rally")
    local P = g.RF.Profile
    P.SetOverride("audio.countdownEnd", "None")
    P.GetActiveProfile().guildSnapshot["audio.countdownEnd"] = "Toolkit: Target (low)"
    assertEqual(P.GetProvenance("audio.countdownEnd"), "updated")
    P.Init()
    assertEqual(P.GetProvenance("audio.countdownEnd"), "override", "the old name of the default is no news")
    assertFalse(string.find(names(true), "Toolkit: ", 1, true) ~= nil, "not listed")
  end)
end)

test("6.8 the shipped pack: every number, the default 0, and the texts plans use", function()
  local file = io.open(PACK_INDEX, "r")
  if not file then
    print("        (skipped: this checkout has no sound pack yet)")
    return
  end
  file:close()
  local chunk = assert(loadfile(PACK_INDEX))
  fight({}, function(g)
    chunk()
    local S = g.RF.Sounds
    for n = 1, 10 do
      local clip = S.Number(n)
      assertTrue(clip and clip.seconds > 0.2 and clip.seconds < 0.85, "number " .. n)
      assertEqual(S.Path("RF Countdown " .. n), clip.path)
    end
    assertEqual(S.Path(g.RF.Profile.Get("audio.countdownEnd")), "Interface\\AddOns\\RoomForty_Sounds\\" .. TARGET)
    for text, name in pairs({ ["Rallying Cry"] = "Rally", ["Power Word: Barrier"] = "Barrier", ["A.O.E"] = "AOE" }) do
      local clip = S.ClipFor(text)
      assertEqual(clip and clip.name, name .. " -Toolkit voice")
    end
    assertEqual(#S.Alerts(), 175)
    assertEqual(#S.Voices(), 609)
  end)
end)
