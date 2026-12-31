-- Audio: speech, sounds and the combat muter.
local t = ...
local assertEqual, assertTrue, assertFalse, test = t.assertEqual, t.assertTrue, t.assertFalse, t.test
local RF = t.RF

-- ---- 4. Audio: 12.0+ SpeakText (C2), utteranceId (C13), FIFO priority, C12 -

test("C2/C13: Audio uses 12.0+ SpeakText(voice, text, rate, vol, true), FIFO priority, and utteranceId filtering", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  RF.Audio.ResetForTests()

  local calls = {}
  _G.C_VoiceChat = {
    SpeakText = function(voiceId, text, rate, volume, allowOverlap)
      calls[#calls + 1] = { voiceId = voiceId, text = text, rate = rate, volume = volume, overlap = allowOverlap }
    end,
  }

  RF.Audio.Speak("First callout", { module = "Reminders" })
  RF.Audio.OnTTSStarted(42)
  RF.Audio.Speak("Normal queued", { module = "Reminders" })
  RF.Audio.Speak("3", { module = "Reminders", priority = true })
  RF.Audio.Speak("2", { module = "Reminders", priority = true })

  -- C2: Verify 12.0+ 5-arg signature (rate=0, volume=100, overlap=true: our queue keeps callouts apart).
  assertEqual(#calls, 1)
  assertEqual(calls[1].voiceId, 0)
  assertEqual(calls[1].text, "First callout")
  assertEqual(calls[1].rate, 0)
  assertEqual(calls[1].volume, 100)
  assertEqual(calls[1].overlap, true)

  -- C13: Another addon's utteranceId (99) must NOT advance our queue.
  RF.Audio.OnTTSFinished(99)
  assertEqual(#calls, 1)
  assertEqual(RF.Audio.GetTTSState().active, "First callout")

  -- Matching utteranceId (42) advances to priority lane in FIFO order ("3", then "2", then "Normal queued").
  RF.Audio.OnTTSFinished(42)
  assertEqual(calls[2].text, "3")
  RF.Audio.OnTTSStarted(43)
  RF.Audio.OnTTSFinished(43)
  assertEqual(calls[3].text, "2")
  RF.Audio.OnTTSStarted(44)
  RF.Audio.OnTTSFinished(44)
  assertEqual(calls[4].text, "Normal queued")
  RF.Audio.OnTTSFinished()
  assertFalse(RF.Audio.GetTTSState().speaking)
  _G.C_VoiceChat = nil
end)

test("6.1b review C3: StopSpeech stops its owner's speech and says what waited behind it", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  RF.Audio.ClearTTSQueue()
  local spoken, stops = {}, 0
  _G.C_VoiceChat = {
    SpeakText = function(_, text) spoken[#spoken + 1] = text end,
    StopSpeakingText = function() stops = stops + 1 end,
  }
  assertEqual((RF.Audio.PlayCue({ ttsText = "Preview", owner = "editor" })), "tts")
  RF.Audio.Speak("Break is over")
  RF.Audio.Speak("Preview two", { owner = "editor" })
  assertTrue(RF.Audio.HasSpeech("editor"))
  RF.Audio.StopSpeech("editor")
  assertEqual(stops, 1)
  assertFalse(RF.Audio.HasSpeech("editor"))
  assertEqual(table.concat(spoken, "|"), "Preview|Break is over")
  assertEqual(RF.Audio.GetTTSState().active, "Break is over")
  -- Someone else is speaking: only the queued one of ours goes.
  RF.Audio.Speak("Preview three", { owner = "editor" })
  assertTrue(RF.Audio.HasSpeech("editor"))
  RF.Audio.StopSpeech("editor")
  RF.Audio.StopSpeech(nil)
  assertEqual(stops, 1)
  assertEqual(RF.Audio.GetTTSState().queued, 0)
  assertEqual(RF.Audio.GetTTSState().active, "Break is over")
  RF.Audio.ClearTTSQueue()
  _G.C_VoiceChat = nil
end)

test("#318 A1: StopSpeech advances the queue once, also when the game ends the speech inside the stop call", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  local ends = {
    { "finished", function() RF.Audio.OnTTSFinished(7) end },
    { "failed", function() RF.Audio.OnTTSFailed() end },
    { "nothing", function() end },
  }
  for _, way in ipairs(ends) do
    for _, started in ipairs({ true, false }) do
      local label = way[1] .. (started and ", started" or ", not started")
      RF.Audio.ClearTTSQueue()
      local spoken = {}
      _G.C_VoiceChat = {
        SpeakText = function(_, text) spoken[#spoken + 1] = text end,
        StopSpeakingText = way[2],
      }
      RF.Audio.Speak("Preview", { owner = "editor" })
      if started then RF.Audio.OnTTSStarted(7) end
      RF.Audio.Speak("One")
      RF.Audio.Speak("Two")
      RF.Audio.StopSpeech("editor")
      assertEqual(table.concat(spoken, "|"), "Preview|One", label)
      local tts = RF.Audio.GetTTSState()
      assertEqual(tts.active, "One", label)
      assertEqual(tts.queued, 1, label)
      assertEqual(tts.pendingStarts, 1, label)
      RF.Audio.OnTTSStarted(8)
      RF.Audio.OnTTSFinished(8)
      assertEqual(table.concat(spoken, "|"), "Preview|One|Two", label)
    end
  end
  RF.Audio.ClearTTSQueue()
  _G.C_VoiceChat = nil
end)

test("Audio respects OGG > TTS > Sound, falls back when PlaySoundFile returns false, and honors ttsDisabled", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  RF.Audio.ResetForTests()

  local playedFiles = {}
  local spoken = {}
  local fileWillPlay = true
  _G.PlaySoundFile = function(path)
    playedFiles[#playedFiles + 1] = path
    return fileWillPlay
  end
  _G.PlaySound = function(id)
    playedFiles[#playedFiles + 1] = id
    return true
  end
  _G.C_VoiceChat = { SpeakText = function(_, text) spoken[#spoken + 1] = text end }

  local mode1 = RF.Audio.PlayCue({ module = "Reminders", soundPath = "Interface\\AddOns\\Pack\\barrier.ogg", ttsText = "Barrier" })
  assertEqual(mode1, "ogg")
  assertEqual(#spoken, 0)

  -- Low fix: when PlaySoundFile returns false (missing .ogg), fall back to TTS.
  fileWillPlay = false
  local modeFallback = RF.Audio.PlayCue({ module = "Reminders", soundPath = "Interface\\AddOns\\Pack\\missing.ogg", ttsText = "Fallback" })
  assertEqual(modeFallback, "tts")
  assertEqual(#spoken, 1)
  RF.Audio.OnTTSFinished()

  -- GQ-7 TTS:false skips TTS and uses fallback sound instead.
  local modeNoTts = RF.Audio.PlayCue({ module = "Reminders", ttsText = "Silent", ttsDisabled = true })
  assertEqual(modeNoTts, "sound")
  assertEqual(#spoken, 1)

  fileWillPlay = true
  RF.Profile.SetOverride("audio.ttsOverSound", true)
  local mode2 = RF.Audio.PlayCue({ module = "Reminders", soundPath = "Interface\\AddOns\\Pack\\barrier.ogg", ttsText = "Barrier" })
  assertEqual(mode2, "tts")
  assertEqual(#spoken, 2)

  RF.Profile.SetOverride("modules.Reminders.muted", true)
  local mode3 = RF.Audio.PlayCue({ module = "Reminders", soundPath = "Interface\\AddOns\\Pack\\barrier.ogg", ttsText = "Barrier" })
  assertEqual(mode3, nil)

  assertTrue(RF.Audio.ExceedsAuraSoundLimit(5.5))
  assertFalse(RF.Audio.ExceedsAuraSoundLimit(4.9))

  _G.PlaySoundFile = nil
  _G.PlaySound = nil
  _G.C_VoiceChat = nil
end)

test("C12/GQ-7: Audio Combat Muter persists CVars for crash recovery and supports per-file MuteSoundFile", function()
  _G.RoomFortyDB = nil
  _G.RoomForty_Data = nil
  RF.Profile.Init()
  RF.Audio.ResetForTests()

  local cvars = { Sound_EnableDialog = "1", Sound_EnableSFX = "1" }
  _G.GetCVar = function(k) return cvars[k] end
  _G.SetCVar = function(k, v) cvars[k] = v end
  _G.IsEncounterInProgress = function() return false end

  RF.Profile.SetOverride("audio.muteDialogueInCombat", true)
  RF.Audio.ApplyCombatMute()
  assertEqual(cvars.Sound_EnableDialog, "0")
  assertEqual(_G.RoomFortyDB.savedAudioCvars.dialog, "1")

  -- Simulate client crash (in-memory state cleared, DB persisted) -> login restores CVar!
  RF.Audio.ResetForTests()
  assertTrue(RF.Audio.RestoreStaleCombatMute())
  assertEqual(cvars.Sound_EnableDialog, "1")
  assertEqual(_G.RoomFortyDB.savedAudioCvars, nil)

  -- GQ-7: When Data.lua supplies muteSoundFileIds, use MuteSoundFile without touching Dialog CVar.
  local muted, unmuted = {}, {}
  _G.MuteSoundFile = function(id) muted[#muted + 1] = id end
  _G.UnmuteSoundFile = function(id) unmuted[#unmuted + 1] = id end
  _G.RoomForty_Data = { muteSoundFileIds = { 567397, 567398 } }
  RF.Audio.ApplyCombatMute()
  assertEqual(cvars.Sound_EnableDialog, "1", "Dialog CVar must stay 1 when MuteSoundFile list is used")
  assertEqual(#muted, 2)
  RF.Audio.RestoreCombatMute()
  assertEqual(#unmuted, 2)

  _G.GetCVar = nil
  _G.SetCVar = nil
  _G.IsEncounterInProgress = nil
  _G.MuteSoundFile = nil
  _G.UnmuteSoundFile = nil
  _G.RoomForty_Data = nil
end)
