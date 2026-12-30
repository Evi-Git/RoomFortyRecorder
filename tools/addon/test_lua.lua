-- [RoomFortyRecorder] Wave 6.1a Pure Lua 5.1 Test Suite
-- Runs directly on `lua5.1 tools/addon/test_lua.lua` (exact WoW Lua 5.1 engine).

local passed = 0
local failed = 0

local function assertEqual(actual, expected, msg)
  if actual ~= expected then
    error(string.format("%s: expected %s, got %s", msg or "assertEqual", tostring(expected), tostring(actual)), 2)
  end
end

local function assertTrue(cond, msg)
  if not cond then
    error(msg or "expected truthy value", 2)
  end
end

local function assertFalse(cond, msg)
  if cond then
    error(msg or "expected falsy value", 2)
  end
end

local function test(name, fn)
  local ok, err = pcall(fn)
  if ok then
    passed = passed + 1
    print("  PASS  " .. name)
  else
    failed = failed + 1
    print("  FAIL  " .. name .. "\n        " .. tostring(err))
  end
end

-- Load Core + Reminders pure Lua modules in TOC order (IsWoW == false).
local function loadAddonFile(relPath)
  local chunk, err = loadfile(relPath)
  if not chunk then
    error("Failed to compile " .. relPath .. ": " .. tostring(err))
  end
  return chunk("RoomForty", {})
end

loadAddonFile("assets/addon/RoomForty/Init.lua")
loadAddonFile("assets/addon/RoomForty/Profile.lua")
loadAddonFile("assets/addon/RoomForty/Theme.lua")
loadAddonFile("assets/addon/RoomForty/Sounds.lua")
loadAddonFile("assets/addon/RoomForty/Widgets.lua")
loadAddonFile("assets/addon/RoomForty/Comms.lua")
loadAddonFile("assets/addon/RoomForty/Audio.lua")
loadAddonFile("assets/addon/RoomForty/EncounterBus.lua")
loadAddonFile("assets/addon/RoomForty/Mover.lua")
loadAddonFile("assets/addon/RoomForty/Glow.lua")
loadAddonFile("assets/addon/RoomForty/Break.lua")
loadAddonFile("assets/addon/RoomForty/Preview.lua")
loadAddonFile("assets/addon/RoomForty/ReadyCheck.lua")
loadAddonFile("assets/addon/RoomForty/Settings.lua")

loadAddonFile("assets/addon/RoomForty_Reminders/TagMatcher.lua")
loadAddonFile("assets/addon/RoomForty_Reminders/NoteParser.lua")
loadAddonFile("assets/addon/RoomForty_Reminders/PlanMerge.lua")
loadAddonFile("assets/addon/RoomForty_Reminders/TimelineModel.lua")
loadAddonFile("assets/addon/RoomForty_Reminders/Engine.lua")
loadAddonFile("assets/addon/RoomForty_Reminders/Display.lua")
loadAddonFile("assets/addon/RoomForty_Reminders/LivePush.lua")
loadAddonFile("assets/addon/RoomForty_Reminders/Personal.lua")
loadAddonFile("assets/addon/RoomForty_Reminders/SpellCooldowns.lua")
loadAddonFile("assets/addon/RoomForty_Reminders/TimelineCanvas.lua")
loadAddonFile("assets/addon/RoomForty_Reminders/TimelineSpellbook.lua")
loadAddonFile("assets/addon/RoomForty_Reminders/TimelineEditor.lua")
loadAddonFile("assets/addon/RoomForty_Reminders/TimelineEdit.lua")
loadAddonFile("assets/addon/RoomForty_Reminders/TimelineWindow.lua")

loadAddonFile("assets/addon/RoomForty_QoL/Core.lua")
loadAddonFile("assets/addon/RoomForty_QoL/AutoInvite.lua")
loadAddonFile("assets/addon/RoomForty_QoL/Consumables.lua")
loadAddonFile("assets/addon/RoomForty_QoL/Tooltips.lua")
loadAddonFile("assets/addon/RoomForty_QoL/Repair.lua")
loadAddonFile("assets/addon/RoomForty_QoL/BattleRes.lua")
loadAddonFile("assets/addon/RoomForty_QoL/CombatTimer.lua")
loadAddonFile("assets/addon/RoomForty_QoL/CombatLog.lua")

local RF = _G.RoomForty
local Reminders = RF.GetModule("Reminders")
local QoL = RF.QoL

print("Running RoomForty Lua 5.1 test suite...")

-- ---- 1. Init & AddonKey normalization --------------------------------------

test("AddonKey strips spaces, apostrophes, and hyphens and preserves accented capitals (C7)", function()
  assertEqual(RF.AddonKey("Aegispal", "Area 52"), "aegispal-area52")
  assertEqual(RF.AddonKey("Hyphenalt", "Azjol-Nerub"), "hyphenalt-azjolnerub")
  assertEqual(RF.AddonKey("Hyphenalt-Azjol-Nerub"), "hyphenalt-azjolnerub")
  assertEqual(RF.AddonKey("Mage", "Mal'Ganis"), "mage-malganis")
  assertEqual(RF.AddonKey("Mage", "Mal\226\128\153Ganis"), "mage-malganis")
  assertEqual(RF.AddonKey("SoloName", ""), "soloname")
  -- C7: ASCII-only lowercase matching server addonKey for accented capitals (Ålexa).
  assertEqual(RF.AddonKey("\195\133lexa", "Area 52"), "\195\133lexa-area52")
end)

test("C1/F2: generated fixture_data.lua (addon-sync -> formatDataLua) loads, validates, and compiles accented raider CDs", function()
  _G.RoomForty_Data = nil
  dofile("tools/addon/fixture_data.lua")
  local summary = RF.GetDataSummary()
  assertTrue(summary.loaded, "RF.GetDataSummary must read _G.RoomForty_Data")
  assertEqual(summary.planCount, 1)
  assertEqual(summary.bundleHash, "3f9a2a605a2fb6d0575215db750f042d")

  local plan, src, timeline = Reminders.PlanMerge.SelectActivePlan(3420, 16, nil, {}, 1797422400)
  assertEqual(src, "data")
  assertTrue(plan ~= nil and timeline ~= nil)
  assertEqual(plan.planRev, 1797422400000001)
  assertEqual(Reminders.PlanMerge.LookupById(timeline.abilities, 444001).name, "Void Eruption")
  -- 6.1c: a cast that lasts has a fourth value; the first three read as before.
  local spans = Reminders.TimelineCanvas.CastSpans(timeline)[444001]
  assertEqual(#spans, 1)
  assertEqual(spans[1].t, 12)
  assertEqual(timeline.casts[2][4].e, 18)
  assertEqual(table.concat(timeline.casts[2][4].ticks, " "), "16 17 18")

  -- F2: Real server plan passes LivePush payload validation and %.17g planRev round-trips through Comms codec.
  _G.GetServerTime = function() return 1797422400 end
  local okValid, validErr = Reminders.PlanMerge.ValidatePlanPayload(plan)
  _G.GetServerTime = nil
  assertTrue(okValid, "generated plan must validate: " .. tostring(validErr))
  local encoded = RF.Comms.EncodePayload({ encounterId = plan.encounterId, planRev = plan.planRev })
  local decoded = RF.Comms.DecodePayload(encoded)
  assertTrue(decoded ~= nil)
  assertEqual(decoded.planRev, plan.planRev)

  -- C7 + C16: Accented player matches their own CD, and omitted `timer` defaults to "phase" on multi-phase timeline.
  local alexa = {
    name = "\195\133lexa", nameRealm = "\195\133lexa-Area52", key = "\195\133lexa-area52",
    classToken = "PRIEST", classId = 5, specId = 256, role = "healer", range = "ranged", subgroup = 1,
  }
  local rems = Reminders.PlanMerge.CompilePlan(plan, timeline, alexa, { db = {} })
  assertEqual(#rems, 1)
  assertEqual(rems[1].text, "Fixture Barrier")
  assertEqual(rems[1].timer, "phase")
  assertEqual(rems[1].ph, 2)
  assertEqual(rems[1].pt, 15)
  _G.RoomForty_Data = nil
end)

test("Secret-value guards return safe fallbacks without Lua errors", function()
  local secretSentinel = {}
  _G.issecretvalue = function(v) return v == secretSentinel end
  assertTrue(RF.IsSecret(secretSentinel))
  assertFalse(RF.CanAccess(secretSentinel))
  assertEqual(RF.SafeString(secretSentinel, "safe"), "safe")
  assertEqual(RF.SafeNumber(secretSentinel, 99), 99)
  assertEqual(RF.AddonKey(secretSentinel, "Area 52"), "")
  assertEqual(RF.SafeString(nil, "fallback"), "fallback")
  assertEqual(RF.SafeNumber("42", 0), 42)
  assertEqual(RF.SafeNumber("not-a-num", 7), 7)
  _G.issecretvalue = nil
end)

-- ---- 2. Profile 3-tier Provenance (C8, C9, schema-only CountOverrides) -----

test("Profile tracks Default -> Personal Override -> Updated -> Keep/Reset without pruning (C8/C9)", function()
  _G.RoomFortyDB = nil
  _G.RoomForty_Data = { guildDefaults = { ["reminders.lookahead"] = 8 } }
  RF.Profile.Init()

  assertTrue(RF.Profile.IsGuildSupplied("reminders.lookahead"))
  assertFalse(RF.Profile.IsGuildSupplied("core.theme"))
  assertEqual(RF.Profile.Get("reminders.lookahead"), 8)
  assertEqual(RF.Profile.GetProvenance("reminders.lookahead"), "guild")
  assertEqual(RF.Profile.CountOverrides(), 0)

  -- User overrides to 12s
  RF.Profile.SetOverride("reminders.lookahead", 12)
  assertEqual(RF.Profile.Get("reminders.lookahead"), 12)
  assertEqual(RF.Profile.GetProvenance("reminders.lookahead"), "override")
  assertEqual(RF.Profile.CountOverrides(), 1)

  -- Non-schema keys do not inflate CountOverrides()
  RF.Profile.SetOverride("internal.hiddenKey", 42)
  assertEqual(RF.Profile.CountOverrides(), 1)

  -- C9: Guild moves default 8 -> 12 (matches player override): SyncGuildDefaults MUST NOT prune override!
  _G.RoomForty_Data.guildDefaults["reminders.lookahead"] = 12
  RF.Profile.SyncGuildDefaults()
  assertEqual(RF.Profile.GetProvenance("reminders.lookahead"), "updated")
  RF.Profile.AcknowledgeGuildUpdate("reminders.lookahead")
  assertEqual(RF.Profile.GetProvenance("reminders.lookahead"), "override")

  -- Guild later flips back 12 -> 8: player stays pinned at 12!
  _G.RoomForty_Data.guildDefaults["reminders.lookahead"] = 8
  RF.Profile.SyncGuildDefaults()
  assertEqual(RF.Profile.Get("reminders.lookahead"), 12)
  assertEqual(RF.Profile.GetProvenance("reminders.lookahead"), "updated")
  assertEqual(RF.Profile.CountGuildUpdated(), 1)

  -- QuerySchema with overridesOnly=true finds it
  local only = RF.Profile.QuerySchema({ overridesOnly = true })
  assertEqual(#only, 1)
  assertEqual(only[1].key, "reminders.lookahead")

  -- 1-click Reset accepts the new guild default (8)
  RF.Profile.ResetToGuildDefault("reminders.lookahead")
  assertEqual(RF.Profile.Get("reminders.lookahead"), 8)
  assertEqual(RF.Profile.GetProvenance("reminders.lookahead"), "guild")
  assertEqual(RF.Profile.CountOverrides(), 0)

  -- C9: SelectProfile runs SyncGuildDefaults on the switched profile.
  _G.RoomFortyDB.profiles["Healing"] = { overrides = { ["reminders.lookahead"] = 15 }, guildSnapshot = {}, anchors = {} }
  RF.Profile.SelectProfile("Healing")
  assertEqual(_G.RoomFortyDB.profiles["Healing"].guildSnapshot["reminders.lookahead"], 8)
  _G.RoomForty_Data = nil
end)

test("Profile QuerySchema matches search across labels and descriptions", function()
  local hits = RF.Profile.QuerySchema({ search = "dialogue" })
  assertTrue(#hits >= 1, "expected dialogue muter setting in search results")
  assertEqual(hits[1].key, "audio.muteDialogueInCombat")
end)

-- ---- 3. Comms chunking, precision, C4 decode guards, C5 auth & C14 limits --

test("Comms splits large payloads <=255 bytes, preserves %.17g planRev precision, and reassembles out-of-order", function()
  RF.Comms.ResetForTests()
  local bigTable = { encounterId = 3420, difficultyId = 16, planRev = 1765680000123, notes = {} }
  for i = 1, 25 do
    bigTable.notes["n" .. i] = { t = i * 10, who = "all", text = "Mechanic callout #" .. i .. " stack on star" }
  end
  local encoded = RF.Comms.EncodePayload(bigTable)
  local chunks = RF.Comms.SplitChunks("PLAN_PUSH", encoded, "42")
  assertTrue(#chunks > 2, "expected multi-chunk split, got " .. tostring(#chunks))
  for i = 1, #chunks do
    assertTrue(#chunks[i] <= 255, "chunk exceeds 255 bytes: " .. tostring(#chunks[i]))
  end

  local receivedPayload = nil
  local receivedSender = nil
  RF.Comms.RegisterHandler("PLAN_PUSH", "testOwner", function(_, payload, sender)
    receivedPayload = payload
    receivedSender = sender
  end)

  for i = #chunks, 1, -1 do
    RF.Comms.ReceiveRaw("RF40", chunks[i], "RAID", "Officer-Area52")
  end
  assertTrue(receivedPayload ~= nil, "reassembled payload should arrive")
  assertEqual(receivedPayload.encounterId, 3420)
  assertEqual(receivedPayload.planRev, 1765680000123)
  assertEqual(receivedPayload.notes["n25"].text, "Mechanic callout #25 stack on star")
  assertEqual(receivedSender, "Officer-Area52")
end)

test("C4: Malformed inbound payloads never throw Lua errors and never invoke handlers", function()
  RF.Comms.ResetForTests()
  local called = 0
  RF.Comms.RegisterHandler("PLAN_PUSH", "testC4", function()
    called = called + 1
  end)
  local badInputs = { "P:S", "P:T{S", "P:SX", "P:D", "P:B9", "P:S99:short", "C:notbase64", "X:garbage" }
  for i = 1, #badInputs do
    local wire = "RF1|m" .. i .. "|1/1|PLAN_PUSH|" .. badInputs[i]
    local ok, res = pcall(RF.Comms.ReceiveRaw, "RF40", wire, "RAID", "BadActor-Area52")
    assertTrue(ok, "ReceiveRaw threw on " .. badInputs[i])
    assertFalse(res, "malformed payload must return false: " .. badInputs[i])
  end
  assertEqual(called, 0)
end)

test("C14: Comms.Send refuses >64 chunks and SplitChunks respects 255-byte wire cap at >=100 chunks", function()
  RF.Comms.ResetForTests()
  local huge = string.rep("A", 26000)
  local chunks = RF.Comms.SplitChunks("PLAN_PUSH", "P:S26000:" .. huge, "99")
  assertTrue(#chunks >= 100, "expected >=100 chunks")
  for i = 1, #chunks do
    assertTrue(#chunks[i] <= 255, "chunk " .. i .. " exceeded 255 bytes: " .. tostring(#chunks[i]))
  end
  local count, sent, _, err = RF.Comms.Send("PLAN_PUSH", { blob = huge }, "RAID")
  assertEqual(count, 0)
  assertEqual(sent, 0)
  assertEqual(err, "payload_too_large")
end)

test("C5: Sender authorization, planRev ceiling, payload validation, and /tk push clear", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  RF.Comms.ResetForTests()

  _G.IsInGroup = function() return true end
  _G.IsInRaid = function() return true end
  _G.GetNumGroupMembers = function() return 2 end
  _G.GetNormalizedRealmName = function() return "Area52" end
  _G.UnitName = function(u)
    if u == "player" or u == "raid1" then return "Raider", "Area52" end
    if u == "raid2" then return "Officer", "Area52" end
    return nil
  end
  _G.UnitIsGroupLeader = function(u) return u == "raid2" end
  _G.UnitIsGroupAssistant = function() return false end

  assertFalse(RF.Comms.IsAuthorizedOfficerSender("Raider-Area52"))
  assertTrue(RF.Comms.IsAuthorizedOfficerSender("Officer-Area52"))

  local nowRev = RF.ServerTime() * 1000000
  -- Unauthorized non-officer push rejected
  local okUnauth, errUnauth = Reminders.LivePush.HandleInboundPlanPush(
    { encounterId = 3420, difficultyId = 16, planRev = nowRev, reminders = {} },
    "Raider-Area52"
  )
  assertFalse(okUnauth)
  assertEqual(errUnauth, "unauthorized_sender")

  -- Spoofed far-future planRev (9e15) rejected even from officer
  local okFuture, errFuture = Reminders.LivePush.HandleInboundPlanPush(
    { encounterId = 3420, difficultyId = 16, planRev = 9e15, reminders = {} },
    "Officer-Area52"
  )
  assertFalse(okFuture)
  assertEqual(errFuture, "rev_too_far_ahead")

  -- Malformed reminders={5} rejected before saving
  local okBad, errBad = Reminders.LivePush.HandleInboundPlanPush(
    { encounterId = 3420, difficultyId = 16, planRev = nowRev, reminders = { 5 } },
    "Officer-Area52"
  )
  assertFalse(okBad)
  assertEqual(errBad, "invalid_reminder_entry")

  -- Valid officer push accepted, then cleared by ClearLivePush (/tk push clear)
  local okGood, bossKey = Reminders.LivePush.HandleInboundPlanPush(
    { encounterId = 3420, difficultyId = 16, planRev = nowRev, reminders = {} },
    "Officer-Area52"
  )
  assertTrue(okGood)
  assertEqual(bossKey, "3420-16")
  assertEqual(Reminders.LivePush.ClearLivePush("3420-16"), 1)
  assertEqual(_G.RoomFortyDB.livePush["3420-16"], nil)

  _G.IsInGroup = nil
  _G.IsInRaid = nil
  _G.GetNumGroupMembers = nil
  _G.GetNormalizedRealmName = nil
  _G.UnitName = nil
  _G.UnitIsGroupLeader = nil
  _G.UnitIsGroupAssistant = nil
end)

test("Comms queues during combat/encounter lockdown (types 0/1/5) and ignores type 4 (Instance)", function()
  RF.Comms.ResetForTests()
  local sentWires = {}
  local locked = false
  _G.C_ChatInfo = {
    InChatMessagingLockdown = function() return locked end,
    SendAddonMessage = function(prefix, msg)
      sentWires[#sentWires + 1] = msg
      return 0
    end,
  }

  RF.Comms.OnRestrictionChanged(4, 1)
  assertFalse(RF.Comms.IsLockedDown(), "type 4 Instance must never lock outbound comms")
  RF.Comms.Send("VER_REQ", { ver = "0.1.0" }, "RAID")
  assertEqual(#sentWires, 1)

  RF.Comms.OnRestrictionChanged(1, 1)
  assertTrue(RF.Comms.IsLockedDown(), "type 1 Encounter must lock comms")
  RF.Comms.Send("PLAN_PUSH", { encounterId = 3420, planRev = 999 }, "RAID")
  assertEqual(#sentWires, 1, "should remain queued during encounter")
  assertTrue(RF.Comms.GetQueueLength() >= 1)

  RF.Comms.OnRestrictionChanged(1, 0)
  assertFalse(RF.Comms.IsLockedDown())
  assertEqual(RF.Comms.GetQueueLength(), 0)
  assertTrue(#sentWires >= 2, "queued messages must flush once encounter clears")

  _G.C_ChatInfo = nil
end)

test("Comms: combat alone (trash) doesn't hold messages back, unless the game refuses or doesn't say", function()
  local realTimer = _G.C_Timer
  local timers = {}
  _G.C_Timer = { After = function(_, fn) timers[#timers + 1] = fn end }
  local function run()
    local due = timers
    timers = {}
    for _, fn in ipairs(due) do fn() end
  end
  RF.Comms.ResetForTests()
  local sent, result = 0, 0
  _G.C_ChatInfo = {
    InChatMessagingLockdown = function() return false end,
    SendAddonMessage = function() sent = sent + 1; return result end,
  }
  local ok, err = pcall(function()
    RF.Comms.OnRestrictionChanged(0, 1)
    assertFalse(RF.Comms.IsLockedDown())
    RF.Comms.Send("L_ANS", { a = 1 }, "RAID")
    assertEqual(sent, 1)
    RF.Comms.OnRestrictionChanged(5, 1)
    assertTrue(RF.Comms.IsLockedDown(), "a pull does, whatever else is said")
    RF.Comms.OnRestrictionChanged(5, 0)

    -- Refused all the same: kept however long the fight takes, not dropped after five tries.
    result = 11
    RF.Comms.Send("L_ANS", { a = 2 }, "RAID")
    for _ = 1, 12 do run() end
    assertEqual(RF.Comms.GetQueueLength(), 1)
    result = 0
    run()
    assertEqual(RF.Comms.GetQueueLength(), 0)

    -- A game that doesn't say: better late than lost.
    _G.C_ChatInfo.InChatMessagingLockdown = function() error("changed") end
    assertTrue(RF.Comms.IsLockedDown())
    _G.C_ChatInfo.InChatMessagingLockdown = nil
    assertTrue(RF.Comms.IsLockedDown())
    RF.Comms.OnRestrictionChanged(0, 0)
    assertFalse(RF.Comms.IsLockedDown())
  end)
  _G.C_ChatInfo, _G.C_Timer = nil, realTimer
  RF.Comms.ResetForTests()
  if not ok then error(err, 0) end
end)

test("Comms retries on SendAddonMessageResult AddonMessageThrottle (3) and Lockdown (11)", function()
  RF.Comms.ResetForTests()
  local attempts = 0
  _G.C_ChatInfo = {
    InChatMessagingLockdown = function() return false end,
    SendAddonMessage = function()
      attempts = attempts + 1
      if attempts == 1 then return 3 end
      return 0
    end,
  }
  RF.Comms.Send("PING", { ok = true }, "RAID")
  assertEqual(RF.Comms.GetQueueLength(), 1, "throttled frame must stay queued")
  local flushed = RF.Comms.FlushQueue()
  assertEqual(flushed, 1)
  assertEqual(RF.Comms.GetQueueLength(), 0)
  _G.C_ChatInfo = nil
end)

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

-- ---- 5. EncounterBus: DBM_SetStage (C3), BigWigs vs Timeline (C6) ----------

test("C3/C6: DBM_SetStage reads arg 4 stage, drops DBM_Pull, and BossMods prevent/override timeline phases", function()
  RF.EncounterBus.ResetForTests()
  local bwCbs = {}
  local dbmCbs = {}
  _G.BigWigsLoader = {
    RegisterMessage = function(_, name, fn) bwCbs[name] = fn end,
  }
  _G.DBM = {
    RegisterCallback = function(_, name, fn) dbmCbs[name] = fn end,
    IsCallbackRegistered = function() return false end,
  }

  RF.EncounterBus.HookBossMods()
  assertTrue(bwCbs["BigWigs_SetStage"] ~= nil)
  assertTrue(bwCbs["BigWigs_StopPull"] ~= nil)
  assertTrue(dbmCbs["DBM_SetStage"] ~= nil)
  assertEqual(dbmCbs["DBM_Pull"], nil, "DBM_Pull is boss engage, must not be hooked (C3)")

  -- Start encounter at t=100; BigWigs reports stage 1 on pull -> records phaseSource="bigwigs"
  RF.EncounterBus.StartEncounter(3420, "Sszorak", 16, 20, 100)
  bwCbs["BigWigs_SetStage"]("BigWigs_SetStage", {}, 1)
  assertEqual(RF.EncounterBus.GetState().phaseSource, "bigwigs")

  -- Reference timeline says P2 at 150s, but BossMod is loaded -> CheckTimelinePhases must NOT advance!
  local phases = { { n = 1, t = 0 }, { n = 2, t = 150 } }
  RF.EncounterBus.CheckTimelinePhases(phases, 260)
  assertEqual(RF.EncounterBus.GetState().phase, 1)

  -- The first boss mod to report owns the fight: DBM's own stage 2 doesn't count here.
  dbmCbs["DBM_SetStage"]("DBM_SetStage", {}, "2602", 2, 3420, 3)
  assertEqual(RF.EncounterBus.GetState().phase, 1)
  bwCbs["BigWigs_SetStage"]("BigWigs_SetStage", {}, 2)
  assertEqual(RF.EncounterBus.GetState().phase, 2)
  assertEqual(RF.EncounterBus.GetState().phaseSource, "bigwigs")

  -- DBM_SetStage fires (event, mod, modId="2602", stage=2, encounterId=3420, total=3) -> stage=2!
  RF.EncounterBus.StartEncounter(3420, "Sszorak", 16, 20, 300)
  dbmCbs["DBM_SetStage"]("DBM_SetStage", {}, "2602", 2, 3420, 3)
  assertEqual(RF.EncounterBus.GetState().phase, 2)
  assertEqual(RF.EncounterBus.GetState().phaseSource, "dbm")

  -- Mismatched encounterId on DBM_SetStage is ignored
  dbmCbs["DBM_SetStage"]("DBM_SetStage", {}, "9999", 3, 9999, 3)
  assertEqual(RF.EncounterBus.GetState().phase, 2)

  -- Test boss-mod replacing an earlier timeline-inferred phase start (C6)
  _G.BigWigsLoader = nil
  _G.DBM = nil
  RF.EncounterBus.ResetForTests()
  RF.EncounterBus.StartEncounter(3420, "Sszorak", 16, 20, 100)
  RF.EncounterBus.CheckTimelinePhases(phases, 250) -- timeline advances P2 at t=250
  assertEqual(RF.EncounterBus.GetState().phase, 2)
  assertEqual(RF.EncounterBus.GetState().phaseSource, "timeline")
  assertEqual(RF.EncounterBus.GetState().phaseStartedAt, 250)
  -- Real BigWigs P2 arrives at t=275 -> replaces timeline phaseStartedAt!
  assertTrue(RF.EncounterBus.SetPhase(2, "bigwigs", 275))
  assertEqual(RF.EncounterBus.GetState().phaseSource, "bigwigs")
  assertEqual(RF.EncounterBus.GetState().phaseStartedAt, 275)
end)

-- ---- 6. ReadyCheck (C11 & GQ-7 opt-out) ------------------------------------

test("C11/GQ-7: ReadyCheck checks all 13 Bronze IDs, spell-ID Flask/Food, secret unknown, GetActionInfo(1..180) & opt-out", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  local secretAura = {}
  _G.issecretvalue = function(v) return v == secretAura end
  _G.UnitClass = function() return "Paladin", "PALADIN" end
  _G.IsInGroup = function() return true end
  _G.IsInRaid = function() return true end
  _G.GetNumGroupMembers = function() return 1 end
  _G.UnitClass = function(u)
    if u == "raid1" then return "Evoker", "EVOKER" end
    return "Paladin", "PALADIN"
  end
  _G.C_UnitAuras = {
    GetPlayerAuraBySpellID = function(id)
      if id == 381752 then return { spellId = 381752 } end -- Paladin Bronze variant
      if id == 1235111 then return { spellId = 1235111 } end -- Midnight Shattered Sun Flask
      return nil
    end,
    GetAuraDataByIndex = function(_, idx)
      if idx == 1 then return secretAura end -- secret aura -> Food should be "unknown", not "missing"
      return nil
    end,
  }
  _G.C_Item = { GetItemCount = function() return 1 end }
  _G.GetActionInfo = function(slot)
    if slot == 42 then return "macro", 7 end
    return nil
  end
  _G.GetMacroBody = function(id)
    if id == 7 then return "#showtooltip\n/use item:188152" end
    return ""
  end

  local chips = RF.ReadyCheck.BuildAuditChips()
  local byLabel = {}
  for i = 1, #chips do byLabel[chips[i].label] = chips[i] end
  assertEqual(byLabel["Flask"].state, "ok")
  assertEqual(byLabel["Food"].state, "unknown")
  assertEqual(byLabel["Gateway Shard"].state, "ok")
  assertEqual(byLabel["Bronze"].state, "ok")

  -- GQ-7 opt-out skips Gateway Shard chip
  RF.Profile.SetOverride("core.readyCheckGatewayCheck", false)
  local chips2 = RF.ReadyCheck.BuildAuditChips()
  local hasShard = false
  for i = 1, #chips2 do
    if chips2[i].label == "Gateway Shard" then hasShard = true end
  end
  assertFalse(hasShard)

  _G.issecretvalue = nil
  _G.UnitClass = nil
  _G.IsInGroup = nil
  _G.IsInRaid = nil
  _G.GetNumGroupMembers = nil
  _G.C_UnitAuras = nil
  _G.C_Item = nil
  _G.GetActionInfo = nil
  _G.GetMacroBody = nil
end)

-- ---- 7. TagMatcher (NSRT tags + Data.lua who + Alt-to-Player roster map) ---

test("TagMatcher supports NSRT tags, Data.lua who specifiers, and alt-aware roster resolution", function()
  local roster = {
    players = { palice01 = { name = "Alice", role = "healer" } },
    chars = {
      halice01 = { player = "palice01", name = "Aegispal", realm = "Area 52", key = "aegispal-area52" },
      halice02 = { player = "palice01", name = "Hyphenalt", realm = "Azjol-Nerub", key = "hyphenalt-azjolnerub" },
    },
    byCharacterKey = {
      ["aegispal-area52"] = "palice01",
      ["hyphenalt-azjolnerub"] = "palice01",
    },
  }
  local loggedInAlt = {
    name = "Hyphenalt",
    nameRealm = "Hyphenalt-AzjolNerub",
    key = "hyphenalt-azjolnerub",
    playerId = "palice01",
    classToken = "PRIEST",
    classId = 5,
    specId = 257,
    role = "healer",
    range = "ranged",
    subgroup = 3,
  }
  local rows = {
    r1 = { name = "Aegispal", realm = "Area 52", key = "aegispal-area52", class = "PALADIN", inactive = false },
    r2 = { name = "Otherguy", realm = "Area 52", key = "otherguy-area52", class = "MAGE", inactive = false },
  }

  assertTrue(Reminders.TagMatcher.MatchesRow(rows.r1, loggedInAlt, roster))
  assertFalse(Reminders.TagMatcher.MatchesRow(rows.r2, loggedInAlt, roster))
  assertTrue(Reminders.TagMatcher.MatchesWho("all", loggedInAlt, rows, roster))
  assertTrue(Reminders.TagMatcher.MatchesWho("healer", loggedInAlt, rows, roster))
  assertFalse(Reminders.TagMatcher.MatchesWho("tank", loggedInAlt, rows, roster))
  assertTrue(Reminders.TagMatcher.MatchesWho("ranged", loggedInAlt, rows, roster))
  assertTrue(Reminders.TagMatcher.MatchesWho("g3", loggedInAlt, rows, roster))
  assertFalse(Reminders.TagMatcher.MatchesWho("g1", loggedInAlt, rows, roster))
  assertTrue(Reminders.TagMatcher.MatchesWho("class:PRIEST", loggedInAlt, rows, roster))
  assertTrue(Reminders.TagMatcher.MatchesWho("spec:257", loggedInAlt, rows, roster))
  assertTrue(Reminders.TagMatcher.MatchesWho("row:r1", loggedInAlt, rows, roster))
  assertTrue(Reminders.TagMatcher.MatchesTagString("everyone", loggedInAlt, roster))
  assertTrue(Reminders.TagMatcher.MatchesTagString("tank 5", loggedInAlt, roster))
  assertTrue(Reminders.TagMatcher.MatchesTagString("257", loggedInAlt, roster))
  assertTrue(Reminders.TagMatcher.MatchesTagString("group3", loggedInAlt, roster))
  assertTrue(Reminders.TagMatcher.MatchesTagString("Aegispal", loggedInAlt, roster))
  assertFalse(Reminders.TagMatcher.MatchesTagString("damager melee group1", loggedInAlt, roster))
end)

-- ---- 8. NoteParser (GQ-7 quirks: color-stripped sound, dur clamp, pre-pull) -

test("NoteParser parses multi-boss NSRT notes and GQ-7 quirks (sound colors, dur clamp, TTS:false, pre-pull)", function()
  local sample = [[
EncounterID:3513;Difficulty:Mythic;Name:Kith'ix;
P1: Stack on {rt1} Star for first soak
time:-5;ph:1;tag:everyone;text:Pre-pot now;
time:3;ph:1;tag:Aegispal;spellid:62618;dur:8;countdown:3;TTS:false;sound:|cFF4BAAC8Clear|r;DisplayType:Circle;text:Barrier on {rt1};
time:0:25;ph:2;tag:healer;countdown:5;dur:10;TTSTimer:4;text:Heal soak;

EncounterID:3420;Difficulty:Heroic;Name:Sszorak;
time:0;ph:2;tag:everyone;text:Phase 2 Start;
]]
  local blocks = Reminders.NoteParser.Parse(sample)
  assertEqual(#blocks, 2)
  assertEqual(blocks[1].encounterId, 3513)
  assertEqual(blocks[1].difficultyId, 16)
  assertEqual(#blocks[1].staticLines, 1)
  assertEqual(#blocks[1].reminders, 3)

  -- Pre-pull negative time
  assertTrue(blocks[1].reminders[1].prePull)
  assertEqual(blocks[1].reminders[1].t, -5)

  -- Clamped dur (time=3 < dur=8 -> dur=3), color-stripped sound, TTS:false, DisplayType:circle
  local r2 = blocks[1].reminders[2]
  assertEqual(r2.duration, 3)
  assertEqual(r2.soundName, "Clear")
  assertTrue(r2.ttsDisabled)
  assertEqual(r2.ttsText, nil)
  assertEqual(r2.displayType, "circle")

  -- TTSTimer preserved
  assertEqual(blocks[1].reminders[3].ttsTimer, 4)

  -- time:0 on phase 2
  assertEqual(blocks[2].reminders[1].t, 0)
  assertEqual(blocks[2].reminders[1].ph, 2)

  local formatted = Reminders.NoteParser.FormatText("Stack on {rt1} Star")
  assertTrue(string.find(formatted, "UI%-RaidTargetingIcon_1") ~= nil)
  assertEqual(Reminders.NoteParser.ToSpeechText("Stack on {rt1}"), "Stack on Star")
end)

-- ---- 9. PlanMerge: monotonic planRev, C15 untagged paste, stale data.week --

test("PlanMerge enforces monotonic planRev, C15 untagged 0-16 fallback, and stale data.week rollover", function()
  -- 2026-12-16T12:00:00Z, whatever day the tests run: an old week's push is refused.
  local wedEpoch, realTime = 1797422400, RF.ServerTime
  RF.ServerTime = function() return wedEpoch end
  local passed, problem = pcall(function()
  local baseRev = RF.ServerTime() * 1000000 - 10000
  local data = {
    week = "2026-12-08",
    plans = {
      {
        planId = "3420-16-2026-12-08",
        encounterId = 3420,
        difficultyId = 16,
        week = "2026-12-08",
        planRev = baseRev + 100,
        rows = { r1 = { name = "Aegispal", realm = "Area 52", key = "aegispal-area52", class = "PALADIN" } },
        cds = { c1 = { row = "r1", spellId = 31821, t = 20, timer = "pull", countdown = 3, note = "Old Week" } },
        notes = {},
      },
      {
        planId = "3420-16-2026-12-15",
        encounterId = 3420,
        difficultyId = 16,
        week = "2026-12-15",
        planRev = baseRev + 50,
        rows = { r1 = { name = "Aegispal", realm = "Area 52", key = "aegispal-area52", class = "PALADIN" } },
        cds = { c1 = { row = "r1", spellId = 31821, t = 20, timer = "pull", countdown = 3, note = "Rolled Week" } },
        notes = {},
      },
    },
    bossTimelines = {
      ["3420-16"] = {
        duration = 330,
        phases = { { n = 1, t = 0, label = "P1" }, { n = 2, t = 120, label = "P2" } },
        abilities = { [444001] = { name = "Void Eruption", count = 5 } },
      },
    },
  }
  local db = { livePush = {} }

  -- On 2026-12-16 (after Tue 2026-12-15 15:00 UTC reset), stale data.week="2026-12-08" advances to "2026-12-15"!
  local rolled = Reminders.PlanMerge.SelectActivePlan(3420, 16, data, db, wedEpoch)
  assertEqual(rolled.week, "2026-12-15")

  -- C15: Untagged "0-16" paste with higher rev must NOT override an existing boss plan.
  Reminders.PlanMerge.StorePaste({ encounterId = 0, difficultyId = 16, reminders = { { t = 5, text = "Untagged" } } }, 1, 0, db)
  local activeBoss, srcBoss = Reminders.PlanMerge.SelectActivePlan(3420, 16, data, db, wedEpoch)
  assertEqual(srcBoss, "data")
  assertEqual(activeBoss.encounterId, 3420)
  assertEqual(Reminders.PlanMerge.UntaggedKeyFor("3420-16", activeBoss, db), nil)

  -- C15: Untagged "0-16" paste DOES act as fallback for a boss with no Data.lua/livePush plan.
  local fallbackPlan, srcFallback = Reminders.PlanMerge.SelectActivePlan(9999, 16, data, db, wedEpoch)
  assertEqual(srcFallback, "paste")
  assertEqual(fallbackPlan, nil)
  assertEqual(Reminders.PlanMerge.UntaggedKeyFor("9999-16", nil, db), "0-16")

  -- Newer live push beats Data.lua; stale live push is rejected.
  local ok = Reminders.PlanMerge.AcceptLivePush({
    encounterId = 3420, difficultyId = 16, week = "2026-12-15", planRev = baseRev + 200,
    rows = data.plans[1].rows,
    cds = { c1 = { row = "r1", spellId = 31821, t = 25, timer = "pull", countdown = 3, note = "Live Push Win" } },
    notes = {},
  }, db)
  assertTrue(ok)
  local active2, src2 = Reminders.PlanMerge.SelectActivePlan(3420, 16, data, db, wedEpoch)
  assertEqual(src2, "livePush")
  assertEqual(active2.cds.c1.note, "Live Push Win")

  local rejected, reason = Reminders.PlanMerge.AcceptLivePush({
    encounterId = 3420, difficultyId = 16, week = "2026-12-15", planRev = baseRev + 150,
    rows = {}, cds = {}, notes = {},
  }, db)
  assertFalse(rejected)
  assertEqual(reason, "stale_rev")
  end)
  RF.ServerTime = realTime
  if not passed then error(problem, 0) end
end)

-- ---- 10. Engine: pull/phase/pre-pull, showShared visuals-only, C17, reload -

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

-- ---- 14. Wave 6.1c Settings UX, Widget Kit, Preview Mode & Version Matrix --

test("Wave 6.1c Theme: single Atmospheric Glass skin ignores legacy native override & Q10 resolves icons", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  RF.Profile.SetOverride("core.theme", "native")
  local pal = RF.Theme.GetPalette()
  assertEqual(pal.name, "Atmospheric Glass")
  assertTrue(pal.bgShell ~= nil and pal.accentCyan ~= nil and pal.specularTop ~= nil)

  -- Q10: spell texture > {rtN} > named raid marker > neutral note icon (never '?')
  _G.C_Spell = {
    GetSpellTexture = function(id)
      if id == 31821 then return "Interface\\Icons\\Spell_Holy_AuraMastery" end
      return nil
    end,
  }
  assertEqual(RF.Theme.ResolveReminderIcon(31821, "Aura Mastery"), "Interface\\Icons\\Spell_Holy_AuraMastery")
  assertEqual(RF.Theme.ResolveReminderIcon(nil, "Stack on {rt1} Star"), "Interface\\TargetingFrame\\UI-RaidTargetingIcon_1")
  assertEqual(RF.Theme.ResolveReminderIcon(nil, "Bait {skull} left"), "Interface\\TargetingFrame\\UI-RaidTargetingIcon_8")
  assertEqual(RF.Theme.ResolveReminderIcon(nil, "Use personal defensive"), RF.Theme.FALLBACK_NOTE_ICON)
  _G.C_Spell = nil
end)

test("Wave 6.1c Widgets: Q5 ClampStep clamps without wrapping & Escape stack isolates topmost dialog", function()
  assertEqual(RF.Widgets.ClampStep(500, 160, 420, 8), 420)
  assertEqual(RF.Widgets.ClampStep(10, 160, 420, 8), 160)
  assertEqual(RF.Widgets.ClampStep(165, 160, 420, 8), 168)
  assertEqual(RF.Widgets.ClampStep("notanumber", 10, 50, 5), 10)
  assertEqual(RF.Widgets.FormatNumber(268, 8), "268")
  assertEqual(RF.Widgets.FormatNumber(2.5, 0.5), "2.5")

  -- Independent Escape sub-dialog stack keeps ONLY topmost frame in UISpecialFrames
  _G.UISpecialFrames = { "SomeBlizzardFrame" }
  RF.Widgets.ResetDialogStack()
  local parentWin = { GetName = function() return "RF_Parent" end }
  local childDlg = { GetName = function() return "RF_Child" end }

  RF.Widgets.PushDialog(parentWin)
  assertEqual(RF.Widgets.GetDialogStackDepth(), 1)
  assertEqual(RF.Widgets.GetTopDialogName(), "RF_Parent")
  assertEqual(#_G.UISpecialFrames, 2)
  assertEqual(_G.UISpecialFrames[2], "RF_Parent")

  RF.Widgets.PushDialog(childDlg)
  assertEqual(RF.Widgets.GetDialogStackDepth(), 2)
  assertEqual(RF.Widgets.GetTopDialogName(), "RF_Child")
  assertEqual(#_G.UISpecialFrames, 2)
  assertEqual(_G.UISpecialFrames[2], "RF_Child")

  RF.Widgets.PopDialog(childDlg, false)
  assertEqual(RF.Widgets.GetDialogStackDepth(), 1)
  assertEqual(RF.Widgets.GetTopDialogName(), "RF_Parent")
  assertEqual(#_G.UISpecialFrames, 2)
  assertEqual(_G.UISpecialFrames[2], "RF_Parent")

  RF.Widgets.PopDialog(parentWin, false)
  assertEqual(RF.Widgets.GetDialogStackDepth(), 0)
  assertEqual(#_G.UISpecialFrames, 1)
  assertEqual(_G.UISpecialFrames[1], "SomeBlizzardFrame")
  _G.UISpecialFrames = nil
end)

test("Wave 6.1c Profile: Q15 hidden outside raid by default, Q11 honest module metadata & Q13 profile CRUD", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  assertEqual(RF.Profile.Get("note.showOutsideRaid"), false)
  assertEqual(RF.Profile.Get("note.viewMode"), "personal")
  assertEqual(RF.Profile.Get("note.personalOnly"), true)

  RF.Profile.SetOverride("note.viewMode", "all")
  assertEqual(RF.Profile.Get("note.personalOnly"), false)

  -- Q11: no internal wave numbers in schema labels; Timers/Loot carry requiresModule
  local sawTimers, sawLoot = false, false
  for i = 1, #RF.Profile.SCHEMA do
    local item = RF.Profile.SCHEMA[i]
    assertFalse(string.find(item.label, "Wave 6", 1, true) ~= nil, "schema label should not expose internal wave numbers: " .. item.label)
    if item.page == "timers" then
      assertEqual(item.requiresModule, "Timers")
      sawTimers = true
    elseif item.page == "loot" then
      assertEqual(item.requiresModule, "Loot")
      sawLoot = true
    end
  end
  assertTrue(sawTimers and sawLoot)

  -- Q13: CreateProfile copies overrides, DeleteProfile switches back cleanly
  RF.Profile.SetOverride("reminders.barWidth", 320)
  local okCreate = RF.Profile.CreateProfile("Healing", "Default")
  assertTrue(okCreate)
  assertEqual(RF.Profile.GetActiveProfileName(), "Healing")
  assertEqual(RF.Profile.Get("reminders.barWidth"), 320)

  RF.Profile.ResetActiveProfileOverrides()
  assertEqual(RF.Profile.CountOverrides(), 0)
  assertTrue(RF.Profile.DeleteProfile("Healing"))
  assertEqual(RF.Profile.GetActiveProfileName(), "Default")
  assertFalse(RF.Profile.DeleteProfile("Default")) -- cannot delete last remaining profile
end)

test("Wave 6.1c Preview & Display: 5 anchors, looping countdown math, and group routing", function()
  local cfgs = RF.Preview.GetAnchorConfigs()
  assertEqual(#cfgs, 5)
  assertEqual(Reminders.Display.ResolveGroupKey("bar"), "remindersBars")
  assertEqual(Reminders.Display.ResolveGroupKey("icon"), "remindersIcons")
  assertEqual(Reminders.Display.ResolveGroupKey("text"), "remindersText")
  assertEqual(Reminders.Display.ResolveGroupKey("icontext"), "remindersText")
  assertEqual(Reminders.Display.ResolveGroupKey("circle"), "remindersCircles")
  assertEqual(Reminders.Display.ResolveGroupKey("unknown"), "remindersBars")

  local rem, prog = RF.Preview.GetSampleCountdown(2.0, 0.0, 8.0)
  assertEqual(rem, 6.0)
  assertEqual(prog, 0.75)
  assertEqual(RF.Preview.FormatRemaining(5.4, 3), "6")
  assertEqual(RF.Preview.FormatRemaining(2.4, 3), "2.4")
  assertEqual(RF.Preview.FormatRemaining(0.0, 3), "NOW!")
  assertEqual(Reminders.Display.GetSourceLabel("paste"), "Pasted Note")
  assertEqual(Reminders.Display.GetSourceLabel("serverUnsupported"), "Server Update Needed")
end)

test("Wave 6.1c ReadyCheck Q17: VersionCheckerMatrix merges full roster, flags outdated & non-responders", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  assertTrue(RF.ReadyCheck.AddTrackedAddon("Details"))
  assertFalse(RF.ReadyCheck.AddTrackedAddon("details")) -- case-insensitive dedupe

  local tracked = { "BigWigs", "NorthernSkyRaidTools" }
  local roster = {
    ["aegis-area52"] = { key = "aegis-area52", name = "Aegis-Area 52", classToken = "PALADIN", online = true },
    ["healer-area52"] = { key = "healer-area52", name = "Healer-Area 52", classToken = "PRIEST", online = true },
    ["silent-area52"] = { key = "silent-area52", name = "Silent-Area 52", classToken = "MAGE", online = true },
    ["offline-area52"] = { key = "offline-area52", name = "Offline-Area 52", classToken = "WARRIOR", online = false },
  }
  local responses = {
    ["aegis-area52"] = {
      sender = "Aegis-Area 52", ver = RF.VERSION, plans = 4, rev = 2000, hash = "abc12345",
      addons = { BigWigs = "431.0.0", NorthernSkyRaidTools = "12.1.33" },
    },
    ["healer-area52"] = {
      sender = "Healer-Area 52", ver = "0.1.0", plans = 4, rev = 1500, hash = "def67890",
      addons = { BigWigs = "430.0.0", NorthernSkyRaidTools = "12.1.33" },
    },
  }

  local rows, stats = RF.ReadyCheck.BuildVersionMatrixRows(responses, roster, tracked)
  assertEqual(stats.total, 4)
  assertEqual(stats.responded, 2)
  assertEqual(stats.outdated, 1)
  assertEqual(stats.highestVer, RF.VERSION) -- the current addon, whatever its version

  -- Order: outdated first, then missing (online no response), then current, then offline
  assertEqual(rows[1].name, "Healer")
  assertEqual(rows[1].rfStatus, "outdated")
  assertEqual(rows[1].planStatus, "outdated")
  assertEqual(rows[1].addonCells[1].status, "outdated")

  assertEqual(rows[2].name, "Silent")
  assertEqual(rows[2].rfStatus, "missing")
  assertEqual(rows[2].rfText, "No response")

  assertEqual(rows[3].name, "Aegis")
  assertEqual(rows[3].rfStatus, "current")
  assertEqual(rows[3].planStatus, "current")
  assertEqual(rows[3].addonCells[1].status, "current")

  assertEqual(rows[4].name, "Offline")
  assertEqual(rows[4].rfStatus, "offline")
  assertEqual(rows[4].rfText, "Offline")

  -- Q12 LivePush.GetStatusSummary returns plain-English count
  local sum = Reminders.LivePush.GetStatusSummary()
  assertTrue(string.find(sum, "Live overrides:", 1, true) ~= nil)
end)

-- ---- 15. PR #284 Review Fixes (C1–C20): Pure Lua + Mocked-Frame IsWoW UI ---

test("PR #284 C1/C2/C11/C20: ReadyCheck roster realm normalization, numeric versions, VER_REQ addons & remove", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()

  -- C11: numeric multi-segment comparison handles single-number BigWigs & 2-part semver
  assertEqual(RF.ReadyCheck.CompareVersions("v99", "v431"), -1)
  assertEqual(RF.ReadyCheck.CompareVersions("v431", "v99"), 1)
  assertEqual(RF.ReadyCheck.CompareVersions("1.9", "1.10"), -1)
  assertEqual(RF.ReadyCheck.CompareVersions("1.10", "1.9"), 1)
  assertEqual(RF.ReadyCheck.CompareVersions("1.0", "1.0.0"), 0)

  -- C1: CollectCurrentRoster appends GetNormalizedRealmName() to realm-less same-realm raiders
  _G.IsInRaid = function() return true end
  _G.IsInGroup = function() return true end
  _G.GetNumGroupMembers = function() return 3 end
  _G.GetNormalizedRealmName = function() return "Area52" end
  _G.UnitName = function(u)
    if u == "player" then return "Alpha", "Area52" end
    return nil
  end
  _G.UnitClass = function() return "Paladin", "PALADIN" end
  _G.GetRaidRosterInfo = function(idx)
    if idx == 1 then return "Alpha", 2, 1, 80, "Paladin", "PALADIN", nil, true end
    if idx == 2 then return "Bravo", 0, 1, 80, "Priest", "PRIEST", nil, true end
    if idx == 3 then return "Charlie-Illidan", 0, 1, 80, "Mage", "MAGE", nil, true end
  end

  local roster = RF.ReadyCheck.CollectCurrentRoster()
  local responses = {
    [RF.AddonKey("Alpha-Area52")] = { sender = "Alpha-Area52", ver = "0.1.0", plans = 1, rev = 100, hash = "abcd1234", addons = {} },
  }
  local rows, stats = RF.ReadyCheck.BuildVersionMatrixRows(responses, roster, {})
  assertEqual(stats.total, 3, "same-realm player must merge with VER_RES without duplicating")
  assertEqual(stats.responded, 1)
  assertTrue(roster["bravo-area52"] ~= nil, "same-realm raid member gets normalized realm key")
  assertTrue(roster["charlie-illidan"] ~= nil, "cross-realm raid member keeps own realm key")

  -- Party branch also appends realm for realm-less party members
  _G.IsInRaid = function() return false end
  _G.GetNumGroupMembers = function() return 2 end
  _G.UnitName = function(u)
    if u == "player" then return "Alpha", "" end
    if u == "party1" then return "Delta", "" end
    return nil
  end
  _G.UnitIsConnected = function() return true end
  local partyRoster = RF.ReadyCheck.CollectCurrentRoster()
  assertTrue(partyRoster["alpha-area52"] ~= nil)
  assertTrue(partyRoster["delta-area52"] ~= nil)

  _G.IsInRaid = nil
  _G.IsInGroup = nil
  _G.GetNumGroupMembers = nil
  _G.GetNormalizedRealmName = nil
  _G.UnitName = nil
  _G.UnitClass = nil
  _G.GetRaidRosterInfo = nil
  _G.UnitIsConnected = nil

  -- C2: HandleVersionRequest answers for caller's requested addon list (capped at 6)
  _G.C_AddOns = {
    GetAddOnMetadata = function(name, field)
      if field ~= "Version" then return nil end
      local map = { Details = "v2026.1", WeakAuras = "5.19.0", BigWigs = "v431" }
      return map[name]
    end,
  }
  local res = RF.ReadyCheck.HandleVersionRequest({
    ver = "0.1.0",
    addons = { "Details", "WeakAuras", "A3", "A4", "A5", "A6", "BigWigs" },
  })
  assertEqual(res.addons.Details, "v2026.1")
  assertEqual(res.addons.WeakAuras, "5.19.0")
  assertEqual(res.addons.BigWigs, nil, "7th requested addon must be capped at 6")
  _G.C_AddOns = nil

  -- C20: RemoveTrackedAddon + explicit error reason on cap of 6
  assertTrue(RF.ReadyCheck.AddTrackedAddon("Details"))
  assertTrue(RF.ReadyCheck.AddTrackedAddon("Plater"))
  assertTrue(RF.ReadyCheck.AddTrackedAddon("OmniCD"))
  local ok7, err7 = RF.ReadyCheck.AddTrackedAddon("Cell")
  assertFalse(ok7)
  assertTrue(type(err7) == "string" and string.find(err7, "Maximum of 6", 1, true) ~= nil)
  assertTrue(RF.ReadyCheck.RemoveTrackedAddon("Plater"))
  assertTrue(RF.ReadyCheck.AddTrackedAddon("Cell"))
end)

test("PR #284 C6/C12/C14/C15: Profile defaults on grid, legacy migrations, specProfiles prune & no barRoleGlyphs", function()
  -- C6: barRoleGlyphs removed from defaults
  assertEqual(RF.Profile.DEFAULTS["reminders.barRoleGlyphs"], nil)

  -- C12: every schema slider default sits squarely on its step grid
  for i = 1, #RF.Profile.SCHEMA do
    local item = RF.Profile.SCHEMA[i]
    if item.kind == "slider" then
      local def = RF.Profile.DEFAULTS[item.key]
      assertEqual(RF.Widgets.ClampStep(def, item.min, item.max, item.step), def,
        "default off slider grid for " .. item.key)
    end
  end

  -- C14 / C23 / C26: legacy note.personalOnly=false, anchors.reminders (240x34) & anchors.raidNote (280x210)
  -- migrate once to TOPLEFT in ensureDB, delete anchors.reminders, and Reset + Create Copy stays reset.
  _G.RoomFortyDB = {
    activeProfile = "Default",
    profiles = {
      Default = {
        overrides = { ["note.personalOnly"] = false },
        guildSnapshot = {},
        anchors = {
          reminders = { point = "CENTER", relPoint = "CENTER", x = -120, y = 44 },
          raidNote = { point = "CENTER", relPoint = "CENTER", x = -500, y = 100 },
        },
      },
    },
  }
  RF.Profile.Init()
  assertEqual(RF.Profile.Get("note.viewMode"), "all")
  local migratedAnchor = RF.Profile.GetAnchor("remindersBars", nil)
  assertTrue(migratedAnchor ~= nil)
  assertEqual(migratedAnchor.point, "TOPLEFT")
  assertEqual(migratedAnchor.x, -240, "old 240x34 CENTER (-120,44) -> TOPLEFT x=-240")
  assertEqual(migratedAnchor.y, 61, "old 240x34 CENTER (-120,44) -> TOPLEFT y=61")
  assertEqual(_G.RoomFortyDB.profiles.Default.anchors.reminders, nil, "C26: legacy anchors.reminders must be cleared")

  local migratedNote = RF.Profile.GetAnchor("raidNote", nil)
  assertTrue(migratedNote ~= nil)
  assertEqual(migratedNote.point, "TOPLEFT")
  assertEqual(migratedNote.x, -640, "old default 280x210 CENTER (-500,100) -> TOPLEFT x=-640")
  assertEqual(migratedNote.y, 205, "old default 280x210 CENTER (-500,100) -> TOPLEFT y=205")

  -- C26: Reset Bars, then Create Copy must NOT resurrect the 1.9.192 Bars position
  RF.Profile.ResetAnchor("remindersBars")
  assertEqual(RF.Profile.GetAnchor("remindersBars", nil), nil)
  assertTrue(RF.Profile.CreateProfile("CopyAfterReset", "Default"))
  assertEqual(RF.Profile.GetAnchor("remindersBars", nil), nil)
  assertTrue(RF.Profile.DeleteProfile("CopyAfterReset"))

  -- Resetting note.viewMode back to default must not re-migrate on subsequent GetDB()
  RF.Profile.ResetToGuildDefault("note.viewMode")
  RF.Profile.GetDB()
  assertEqual(RF.Profile.Get("note.viewMode"), "personal")

  -- C15: DeleteProfile removes dangling specProfiles bindings
  assertTrue(RF.Profile.CreateProfile("MythicHeal", "Default"))
  _G.RoomFortyDB.specProfiles[256] = "MythicHeal"
  assertTrue(RF.Profile.DeleteProfile("MythicHeal"))
  assertEqual(_G.RoomFortyDB.specProfiles[256], nil)
end)

test("PR #284 C22: Overlapping /tk ver checks filter by reqId while accepting legacy 1.9.192 replies", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  RF.ReadyCheck.RunVersionCheck()
  local myReqId = RF.ReadyCheck.GetActiveVersionReqId()
  assertTrue(type(myReqId) == "string" and #myReqId > 0)

  -- Echoes reqId in VER_RES
  local echoed = RF.ReadyCheck.HandleVersionRequest({ ver = "0.1.0", reqId = myReqId, addons = { "BigWigs" } })
  assertEqual(echoed.reqId, myReqId)

  -- Matching reqId stored
  assertTrue(RF.ReadyCheck.HandleVersionResponse({
    ver = "0.1.0", reqId = myReqId, plans = 2, rev = 500, addons = { Details = "v2026" },
  }, "RaiderA-Area52"))
  assertEqual(RF.ReadyCheck.GetVersionResponses()["raidera-area52"].addons.Details, "v2026")

  -- Foreign officer's overlapping VER_RES with different reqId is ignored (must not overwrite Details with nil)
  assertFalse(RF.ReadyCheck.HandleVersionResponse({
    ver = "0.1.0", reqId = "otherofficer-area52:999:1", plans = 2, rev = 500, addons = {},
  }, "RaiderA-Area52"))
  assertEqual(RF.ReadyCheck.GetVersionResponses()["raidera-area52"].addons.Details, "v2026")

  -- Legacy 1.9.192 client reply with reqId == nil is still accepted
  assertTrue(RF.ReadyCheck.HandleVersionResponse({
    ver = "0.1.0", plans = 1, rev = 100,
  }, "LegacyRaider-Area52"))
  assertTrue(RF.ReadyCheck.GetVersionResponses()["legacyraider-area52"] ~= nil)
end)

-- ---- 16. Mocked-Frame IsWoW == true UI Smoke & Parity Suite ----------------

-- ---- 16. Wave 6.1c runtime fixes (Q1/Q2/Q6/Q7, C27, NSRT grammar parity) ----

local TESTER = {
  name = "Aegispal", nameRealm = "Aegispal-Area52", key = "aegispal-area52",
  classToken = "PALADIN", classId = 2, specId = 65, role = "healer", range = "melee", subgroup = 1,
}

local function guildPlan(rev, cdTime)
  return {
    encounterId = 3420, difficultyId = 16, planRev = rev,
    rows = { r1 = { name = "Aegispal", realm = "Area 52", key = "aegispal-area52", class = "PALADIN" } },
    cds = { c1 = { row = "r1", spellId = 31821, t = cdTime or 20, timer = "pull", note = "Aura Mastery" } },
    notes = {},
  }
end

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

-- A heavy Mythic plan: 30 personal cooldowns, 30 more for teammates.
local function bigPlanData()
  local plan = {
    encounterId = 3420, difficultyId = 16, planRev = 5000, cds = {}, notes = {},
    rows = {
      r1 = { name = "Tester", realm = "Area 52", key = "tester-area52", class = "PALADIN" },
      r2 = { name = "Teammate", realm = "Area 52", key = "teammate-area52", class = "PRIEST" },
    },
  }
  for i = 1, 30 do
    plan.cds["a" .. i] = { row = "r1", spellId = 31821, t = 10 + i * 2, timer = "pull", countdown = 0, note = "Cooldown " .. i }
    plan.cds["b" .. i] = { row = "r2", spellId = 62618, t = 10 + i * 2, timer = "pull", countdown = 0, note = "Teammate " .. i }
  end
  return { plans = { plan } }
end

-- KB allocated by 100 ticks (5 s of a pull), with the collector paused so garbage counts.
local function tickGarbage(engine, from)
  for i = 1, 40 do engine.Evaluate(from - 2 + i * 0.05) end -- warm the pools
  collectgarbage("collect")
  collectgarbage("stop")
  local before = collectgarbage("count")
  for i = 1, 100 do
    engine.Evaluate(from + i * 0.05)
  end
  local grown = collectgarbage("count") - before
  collectgarbage("restart")
  return grown
end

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

-- ---- Wave 6.4a RoomForty_QoL Pure Lua Tests --------------------------------

test("QoL AutoInvite: keywords, name sets, cross-realm safety, invite gating & promotion", function()
  local AI = QoL.AutoInvite
  AI.ResetForTests()
  _G.GetNormalizedRealmName = function() return "Area52" end

  local kws = AI.ParseKeywords("inv, INV; 123  invite")
  assertEqual(#kws, 3)
  assertEqual(kws[1], "inv")
  assertEqual(kws[2], "123")
  assertEqual(kws[3], "invite")

  local sec = {}
  _G.issecretvalue = function(v) return v == sec end
  assertTrue(AI.MatchesKeyword("  INV ", "inv, 123"))
  assertFalse(AI.MatchesKeyword("please inv", "inv"))
  assertFalse(AI.MatchesKeyword(sec, "inv"))

  local ok, conv = AI.CanInvite(false, false, 0, false, false, true)
  assertTrue(ok and not conv)
  ok, conv = AI.CanInvite(true, false, 4, true, false, true)
  assertTrue(ok and not conv)
  ok, conv = AI.CanInvite(true, false, 5, true, false, true)
  assertTrue(ok and conv)
  ok, conv = AI.CanInvite(true, false, 5, true, false, false)
  assertFalse(ok)
  assertFalse(conv)
  ok, conv = AI.CanInvite(true, false, 3, false, false, true)
  assertFalse(ok)
  ok, conv = AI.CanInvite(true, true, 20, false, true, true)
  assertTrue(ok and not conv)
  ok, conv = AI.CanInvite(true, true, 40, true, true, true)
  assertFalse(ok)
  ok, conv = AI.CanInvite(false, false, 0, false, false, true, true)
  assertFalse(ok)
  assertFalse(conv)

  assertTrue(AI.ShouldAcceptInvite("Buddy-Area52", true, false, false, false))
  assertFalse(AI.ShouldAcceptInvite("Buddy-Area52", false, false, false, false))
  assertFalse(AI.ShouldAcceptInvite("Buddy-Area52", true, true, false, false))
  assertFalse(AI.ShouldAcceptInvite("Buddy-Area52", true, false, true, false))
  assertFalse(AI.ShouldAcceptInvite("Buddy-Area52", true, false, false, true))
  assertFalse(AI.ShouldAcceptInvite(sec, true, false, false, false))

  assertTrue(AI.ShouldPromote("Off-Area52", 1, true, 2, "", 0))
  assertFalse(AI.ShouldPromote("Mem-Area52", 2, true, 2, "", 0))
  assertTrue(AI.ShouldPromote("Healbro-Area52", 5, false, 2, "Healbro", 0))
  assertTrue(AI.ShouldPromote("Healbro", 5, false, 2, "Healbro", 0))
  assertTrue(AI.ShouldPromote("Healbro", 5, false, 2, "Healbro-Area52", 0))
  assertFalse(AI.ShouldPromote("Healbro-Illidan", 5, false, 2, "Healbro", 0))
  assertTrue(AI.ShouldPromote("Tank-Illidan", 5, false, 2, "Healbro, Tank-Illidan", 0))
  assertFalse(AI.ShouldPromote("Tank-Area52", 5, false, 2, "Healbro, Tank-Illidan", 0))
  assertFalse(AI.ShouldPromote("Off-Area52", 0, true, 2, "", 1))

  local roster = {
    { "Bob-Illidan", 5 },
    { "Bob-Area52", 1 },
    { "OnlyOther-Illidan", 0 },
  }
  -- Like WoW: total, online, online + mobile.
  _G.GetNumGuildMembers = function() return #roster, 1, 1 end
  _G.GetGuildRosterInfo = function(i)
    local row = roster[i]
    if not row then return nil end
    return row[1], "Rank", row[2]
  end
  AI.RefreshGuildCache()
  assertEqual(AI.LookupGuildMember("Bob-Illidan"), 5)
  assertEqual(AI.LookupGuildMember("Bob-Area52"), 1)
  assertEqual(AI.LookupGuildMember("Bob"), 1)
  assertEqual(AI.LookupGuildMember("OnlyOther"), nil)
  _G.GetNumGuildMembers = nil
  _G.GetGuildRosterInfo = nil

  assertFalse(AI.ShouldThrottlePromote("Off-Area52", 100, 2))
  assertTrue(AI.ShouldThrottlePromote("Off-Area52", 101, 2))
  assertFalse(AI.ShouldThrottlePromote("Off-Area52", 102.1, 2))

  AI.ResetForTests()
  _G.GetNormalizedRealmName = nil
  _G.issecretvalue = nil
end)

test("QoL Consumables: spell lookup, validation, dedupe, 1-chunk wire & cast/comms handling", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  local Con = QoL.Consumables
  Con.ResetForTests()

  local sec = {}
  _G.issecretvalue = function(v) return v == sec end
  assertEqual(Con.LookupSpell(29893).kind, "soulwell")
  assertEqual(Con.LookupSpell(1259659).label, "Silvermoon Parade")
  assertEqual(Con.LookupSpell(1278895).label, "Hearty Silvermoon Parade")
  assertEqual(Con.LookupSpell(1296432).label, "Amani Cornucopia")
  assertEqual(Con.LookupSpell(1303409).label, "Hearty Feast of Knowledge")
  assertEqual(Con.LookupSpell(1240019).kind, "cauldron")
  assertEqual(Con.LookupSpell(1240225).kind, "cauldron")
  assertEqual(Con.LookupSpell(457283).kind, "feast")
  assertEqual(Con.LookupSpell(462212).kind, "feast")
  assertEqual(Con.LookupSpell(432877).kind, "cauldron")
  assertEqual(Con.LookupSpell(432879).kind, "cauldron")
  assertEqual(Con.LookupSpell(433294).kind, "cauldron")
  assertEqual(Con.LookupSpell(453942).kind, "repair")
  assertEqual(Con.LookupSpell(67826).kind, "repair")
  assertEqual(Con.LookupSpell(455960), nil)
  assertEqual(Con.LookupSpell(382427), nil)
  assertEqual(Con.LookupSpell(307157), nil)
  assertEqual(Con.LookupSpell(sec), nil)

  _G.C_Spell = { GetSpellName = function() return "Prepare Midnight Flask Cauldron" end }
  assertEqual(Con.ResolveSpellLabel(1240019), "Cauldron of Sin'dorei Flasks")
  _G.C_Spell = nil

  assertTrue(Con.RegisterSpell(999001, "feast", "Custom Feast"))
  assertEqual(Con.LookupSpell(999001).label, "Custom Feast")
  assertFalse(Con.RegisterSpell(-1, "feast", "Bad"))
  assertFalse(Con.RegisterSpell(999002, "bogus", "Bad"))

  local valid = { k = "feast", s = 1259659, n = "Silvermoon Parade", c = "Chef" }
  assertTrue(Con.ValidatePayload(valid))
  assertFalse(Con.ValidatePayload({ k = "other", s = 1259659, n = "Feast", c = "Chef" }))
  assertFalse(Con.ValidatePayload({ k = "feast", s = 0, n = "Feast", c = "Chef" }))
  assertFalse(Con.ValidatePayload({ k = "feast", s = 999999, n = "Feast", c = "Chef" }))
  assertFalse(Con.ValidatePayload({ k = "cauldron", s = 1259659, n = "Feast", c = "Chef" }))
  assertFalse(Con.ValidatePayload({ k = "feast", s = 1259659, n = "", c = "Chef" }))
  assertFalse(Con.ValidatePayload({ k = "feast", s = 1259659, n = sec, c = "Chef" }))
  assertFalse(Con.ValidatePayload({ k = "feast", s = 1259659, n = "Silvermoon Parade", c = "|TInterface\\Icons\\foo:0|t" }))

  assertEqual(Con.SanitizeText("|Tfoo:0|t|cffff0000Alice|r|Hitem:1|h[x]|h", 24), "Alice[x]")
  local capped = Con.SanitizeText(string.rep("a", 40), 24)
  assertTrue(#capped <= 24)
  local utf8Boundary = Con.SanitizeText(string.rep("a", 23) .. "\195\169", 24)
  assertEqual(utf8Boundary, string.rep("a", 23))

  assertFalse(Con.ShouldDedupe("chef-area52", "feast", 100, 3))
  assertTrue(Con.ShouldDedupe("chef-area52", "feast", 101.5, 3))
  assertFalse(Con.ShouldDedupe("chef-area52", "feast", 103.1, 3))

  local chunks, bytes = RF.Comms.EstimateBudget("QOL_DROP", valid)
  assertEqual(chunks, 1)
  assertTrue(bytes <= 200 and #RF.Comms.SplitChunks("QOL_DROP", RF.Comms.EncodePayload(valid), "0")[1] <= 255)

  RF.Profile.SetOverride("modules.QoL.enabled", false)
  assertFalse(Con.HandleSpellCast("player", 1259659, 200))
  RF.Profile.SetOverride("modules.QoL.enabled", true)

  _G.InCombatLockdown = function() return true end
  assertFalse(Con.HandleSpellCast("player", 1259659, 200))
  _G.InCombatLockdown = function() return false end

  _G.UnitName = function() return "Chef", "Area52" end
  assertTrue(Con.HandleSpellCast("player", 1259659, 200))
  assertFalse(Con.HandleCommsDrop({ k = "feast", s = 1259659, n = "Silvermoon Parade", c = "Chef" }, "Chef-Area52", 201))

  local origFmt, capturedCaster, capturedLabel = Con.FormatNoticeText, nil, nil
  Con.FormatNoticeText = function(c, l)
    capturedCaster, capturedLabel = c, l
    return origFmt(c, l)
  end
  assertTrue(Con.HandleCommsDrop({ k = "feast", s = 1259659, n = "|Tbad:0|tSpoofed", c = "|cff00ff00SanChef|r" }, "SanChef-Area52", 205))
  Con.FormatNoticeText = origFmt
  assertEqual(capturedCaster, "SanChef")
  assertEqual(capturedLabel, "Silvermoon Parade")
  assertFalse(Con.HandleCommsDrop({ k = "feast", s = 1259659, n = "Silvermoon Parade", c = "SanChef" }, "SanChef-Area52", 206))

  RF.Profile.SetOverride("qol.consumableFeast", false)
  assertFalse(Con.HandleCommsDrop({ k = "feast", s = 1259659, n = "Silvermoon Parade", c = "Other" }, "Other-Area52", 210))

  _G.UnitName = nil
  _G.InCombatLockdown = nil
  _G.issecretvalue = nil
end)

test("QoL Tooltips: ID extraction, formatting, FrameMeta dedupe & secret safety", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  local TT = QoL.Tooltips
  local sec = {}
  _G.issecretvalue = function(v) return v == sec end

  assertEqual(TT.ExtractId({ id = 29893 }), 29893)
  assertEqual(TT.ExtractId({ id = 0 }), nil)
  assertEqual(TT.ExtractId({ id = -5 }), nil)
  assertEqual(TT.ExtractId({ id = 1.5 }), nil)
  assertEqual(TT.ExtractId({ id = sec }), nil)

  local lbl, val = TT.FormatIdLine("spell", 29893)
  assertEqual(lbl, "Spell ID")
  assertEqual(val, "29893")
  lbl, val = TT.FormatIdLine("item", 12345)
  assertEqual(lbl, "Item ID")
  assertEqual(val, "12345")
  assertEqual(TT.FormatIdLine("spell", sec), nil)

  local hooks, lines = {}, {}
  local tip = {
    AddDoubleLine = function(_, l, r, lr, lg, lb, rr, rg, rb)
      lines[#lines + 1] = { l, r, lr, lg, lb, rr, rg, rb }
    end,
    HasScript = function(_, s) return s == "OnTooltipCleared" end,
    HookScript = function(_, s, fn) hooks[s] = fn end,
  }
  assertTrue(TT.OnTooltipPostCall(tip, { id = 29893 }, "spell"))
  assertEqual(#lines, 1)
  local cyan = RF.Theme.GetColor("accentCyan", "accentCyan")
  local txt = RF.Theme.GetColor("textPrimary", "textPrimary")
  assertEqual(lines[1][3], cyan[1])
  assertEqual(lines[1][4], cyan[2])
  assertEqual(lines[1][5], cyan[3])
  assertEqual(lines[1][6], txt[1])
  assertEqual(lines[1][7], txt[2])
  assertEqual(lines[1][8], txt[3])
  local keyCount = 0
  for _ in pairs(tip) do keyCount = keyCount + 1 end
  assertEqual(keyCount, 3, "must not write custom fields onto tooltip")
  assertFalse(TT.OnTooltipPostCall(tip, { id = 29893 }, "spell"))
  hooks.OnTooltipCleared(tip)
  assertTrue(TT.OnTooltipPostCall(tip, { id = 29893 }, "spell"))
  assertEqual(#lines, 2)

  local noHookTip = {
    AddDoubleLine = function(_, l, r) lines[#lines + 1] = { l, r } end,
    HasScript = function() return false end,
    HookScript = function() return false end,
  }
  assertTrue(TT.OnTooltipPostCall(noHookTip, { id = 555 }, "item"))
  assertEqual(lines[3][1], "Item ID")

  RF.Profile.SetOverride("qol.tooltipIds", false)
  assertFalse(TT.OnTooltipPostCall(noHookTip, { id = 556 }, "item"))
  _G.issecretvalue = nil
end)

--- The frame tests, then `extraTests`. `only` skips ours and runs just those.
local function runMockedWoWTests(extraTests, only)
  local test = only and function() end or test
  local savedRF = _G.RoomForty
  local savedDB = _G.RoomFortyDB
  local savedData = _G.RoomForty_Data

  -- Minimal deterministic WoW frame/geometry mock supporting SetPoint -> GetLeft/GetTop/GetCenter.
  local SCREEN_W, SCREEN_H = 1920, 1080
  local function pointOffset(rect, pt)
    local l, t, w, h = rect.l, rect.t, rect.w, rect.h
    if pt == "TOPLEFT" then return l, t end
    if pt == "TOP" then return l + w / 2, t end
    if pt == "TOPRIGHT" then return l + w, t end
    if pt == "LEFT" then return l, t - h / 2 end
    if pt == "CENTER" then return l + w / 2, t - h / 2 end
    if pt == "RIGHT" then return l + w, t - h / 2 end
    if pt == "BOTTOMLEFT" then return l, t - h end
    if pt == "BOTTOM" then return l + w / 2, t - h end
    if pt == "BOTTOMRIGHT" then return l + w, t - h end
    return l + w / 2, t - h / 2
  end

  local mockUIParent
  local function resolveRect(f)
    if f == mockUIParent then
      return { l = 0, t = SCREEN_H, w = SCREEN_W, h = SCREEN_H }
    end
    local w = f._w or 0
    local h = f._h or 0
    if f._allPointsTarget then
      local r = resolveRect(f._allPointsTarget)
      return { l = r.l, t = r.t, w = r.w, h = r.h }
    end
    local p = f._points and f._points[1]
    if not p then
      return { l = f._dragL or 0, t = f._dragT or SCREEN_H, w = w, h = h }
    end
    local target = p.relTo or mockUIParent
    local tr = resolveRect(target)
    local rx, ry = pointOffset(tr, p.relPoint or p.point or "CENTER")
    local ax = rx + (p.x or 0)
    local ay = ry + (p.y or 0)
    local pt = p.point or "CENTER"
    local l, t
    if pt == "TOPLEFT" then l, t = ax, ay
    elseif pt == "TOP" then l, t = ax - w / 2, ay
    elseif pt == "TOPRIGHT" then l, t = ax - w, ay
    elseif pt == "LEFT" then l, t = ax, ay + h / 2
    elseif pt == "CENTER" then l, t = ax - w / 2, ay + h / 2
    elseif pt == "RIGHT" then l, t = ax - w, ay + h / 2
    elseif pt == "BOTTOMLEFT" then l, t = ax, ay + h
    elseif pt == "BOTTOM" then l, t = ax - w / 2, ay + h
    elseif pt == "BOTTOMRIGHT" then l, t = ax - w, ay + h
    else l, t = ax - w / 2, ay + h / 2 end
    return { l = l, t = t, w = w, h = h }
  end

  local focusBox
  local function newMockRegion(parent, kind)
    local r = {
      _parent = parent,
      _kind = kind,
      _shown = true,
      _text = "",
      _w = 0,
      _h = 0,
      _points = {},
      _fontSize = 12,
    }
    function r:GetParent() return self._parent end
    function r:SetAllPoints(target) self._allPointsTarget = target or self._parent; self._points = {} end
    function r:ClearAllPoints() self._points = {}; self._allPointsTarget = nil end
    function r:SetPoint(pt, a, b, c, d)
      local relTo, relPt, x, y
      if type(a) == "table" then
        relTo, relPt, x, y = a, b or pt, c or 0, d or 0
      else
        relTo, relPt, x, y = self._parent, pt, a or 0, b or 0
      end
      self._points[#self._points + 1] = { point = pt, relTo = relTo, relPoint = relPt, x = x, y = y }
    end
    function r:SetSize(w, h) self._w = w; self._h = h end
    function r:SetWidth(w) self._w = w end
    function r:SetHeight(h) self._h = h end
    function r:GetWidth() return self._w end
    function r:GetHeight() return self._h end
    function r:Show() self._shown = true end
    function r:Hide() self._shown = false end
    function r:IsShown() return self._shown == true end
    function r:SetShown(on) if on then self:Show() else self:Hide() end end
    function r:SetText(t)
      -- Like WoW: a FontString with no font errors on SetText ("Font not set").
      if self._kind == "FontString" and not self._fontSet then
        error("FontString:SetText(): Font not set", 2)
      end
      -- Userdata stands for a value the game hides: kept as it is.
      self._text = type(t) == "userdata" and t or tostring(t or "")
    end
    function r:SetFormattedText(fmt, ...)
      self:SetText(type(fmt) == "userdata" and fmt or string.format(fmt, ...))
    end
    function r:GetText() return self._text end
    function r:SetFont(path, sz, flags) self._fontPath = path; self._fontSize = sz; self._fontFlags = flags; self._fontSet = true end
    function r:SetFontObject(obj) self._fontObject = obj; self._fontSet = true end
    function r:GetFont() return self._fontPath or "Fonts\\FRIZQT__.TTF", self._fontSize, self._fontFlags end
    function r:SetTextColor(cr, cg, cb, ca) self._color = { cr, cg, cb, ca } end
    function r:SetShadowOffset() end
    function r:SetShadowColor() end
    function r:SetJustifyH(v) self._justify = v end
    function r:SetJustifyV() end
    function r:SetWordWrap() end
    function r:SetNonSpaceWrap() end
    function r:SetMaxLines() end
    function r:GetStringWidth()
      local up = _G.HIDDEN_TEXT_HAS_NO_SIZE and self -- the careful reading of the game
      while up do
        if up._shown == false then return 0 end
        up = up._parent
      end
      return #self._text * 6
    end
    function r:GetStringHeight() return self._fontSize + 4 end
    function r:SetTexture(tex) self._tex = tex end
    function r:SetAtlas(a) self._atlas = a; return true end
    function r:SetAlpha(a) self._alpha = a end
    function r:GetAlpha() return self._alpha or 1 end
    function r:SetDesaturated(v) self._desaturated = v end
    function r:GetAtlas() return self._atlas end
    function r:SetTexCoord(a, b, c, d) self._texCoord = { a, b, c, d } end
    function r:SetColorTexture(cr, cg, cb, ca) self._colorTex = { cr, cg, cb, ca } end
    function r:SetVertexColor(cr, cg, cb, ca) self._vertexColor = { cr, cg, cb, ca } end
    function r:SetGradient() end
    function r:SetRotation() end
    function r:AddMaskTexture(m) self._masks = self._masks or {}; self._masks[m] = true end
    function r:RemoveMaskTexture(m) if self._masks then self._masks[m] = nil end end
    return r
  end

  local function newMockFrame(frameType, name, parent)
    local pLevel = (parent and parent._level) or 0
    local f = newMockRegion(parent or mockUIParent, frameType or "Frame")
    f._name = name
    f._level = pLevel + 1
    f._scripts = {}
    f._focused = false
    f._minVal = 0
    f._maxVal = 1
    f._val = 0
    if name then _G[name] = f end
    function f:GetName() return self._name end
    function f:GetFrameLevel() return self._level end
    function f:SetFrameLevel(l) self._level = l end
    function f:SetFrameStrata(s) self._strata = s end
    function f:GetFrameStrata() return self._strata or "MEDIUM" end
    function f:SetMovable() end
    function f:SetClampedToScreen(v) self._clamped = v end
    function f:SetUserPlaced(v) self._userPlaced = v end
    function f:EnableMouse() end
    function f:EnableMouseWheel() end
    function f:EnableKeyboard(on) self._keyboard = on == true end
    function f:SetPropagateKeyboardInput(on)
      if _G.InCombatLockdown and _G.InCombatLockdown() then
        error("SetPropagateKeyboardInput is blocked in combat")
      end
      self._propagate = on
    end
    function f:RegisterForDrag() end
    function f:RegisterEvent(ev) self._events = self._events or {}; self._events[ev] = true end
    function f:UnregisterEvent(ev) if self._events then self._events[ev] = nil end end
    function f:SetBackdrop(bd) self._backdrop = bd end
    function f:SetBackdropColor(r, g, b, a) self._bgColor = { r, g, b, a } end
    function f:SetBackdropBorderColor(r, g, b, a) self._bdColor = { r, g, b, a } end
    function f:SetStatusBarTexture(t) self._barTex = t end
    function f:SetStatusBarColor(r, g, b, a) self._barColor = { r, g, b, a } end
    function f:SetMinMaxValues(lo, hi) self._minVal, self._maxVal = lo, hi end
    function f:SetValue(v)
      local changed = v ~= self._val -- as the game does
      self._val = v
      if changed and self._scripts.OnValueChanged then self._scripts.OnValueChanged(self, v, true) end
    end
    function f:GetValue() return self._val end
    function f:SetValueStep() end
    function f:SetObeyStepOnDrag() end
    function f:SetOrientation() end
    function f:SetThumbTexture() end
    function f:SetClipsChildren(v) self._clips = v end
    function f:SetToplevel(v) self._toplevel = v end
    function f:Raise() self._raised = (self._raised or 0) + 1 end
    function f:SetScale(v) self._scale = v end
    function f:GetScale() return self._scale or 1 end
    function f:GetEffectiveScale() return self._scale or 1 end
    function f:SetScrollChild(c) self._scrollChild = c end
    function f:SetVerticalScroll(v) self._vScroll = v end
    function f:GetVerticalScroll() return self._vScroll or 0 end
    function f:GetVerticalScrollRange() return 200 end
    function f:SetAutoFocus() end
    function f:SetTextInsets() end
    function f:SetMultiLine() end
    function f:SetMaxLetters() end
    function f:SetCursorPosition(p) self._cursor = p end
    function f:HighlightText() end
    function f:SetFocus()
      self._focused = true
      focusBox = self
      if self._scripts.OnEditFocusGained then self._scripts.OnEditFocusGained(self) end
    end
    function f:ClearFocus()
      if self._focused then
        self._focused = false
        if self._scripts.OnEditFocusLost then self._scripts.OnEditFocusLost(self) end
      end
    end
    function f:HasFocus() return self._focused == true end
    function f:StartMoving() self._moving = true end
    function f:SetResizable(v) self._resizable = v end
    function f:SetResizeBounds(...) self._bounds = { ... } end
    function f:StartSizing(point) self._sizing = point end
    function f:StopMovingOrSizing() self._moving = false end
    function f:SetScript(ev, fn) self._scripts[ev] = fn end
    function f:HookScript(ev, fn)
      local prev = self._scripts[ev]
      self._scripts[ev] = function(...)
        if prev then prev(...) end
        fn(...)
      end
    end
    function f:GetScript(ev) return self._scripts[ev] end
    function f:Fire(ev, ...)
      if self._scripts[ev] then return self._scripts[ev](self, ...) end
    end
    function f:Show()
      local was = self._shown
      self._shown = true
      if not was and self._scripts.OnShow then self._scripts.OnShow(self) end
    end
    function f:Hide()
      local was = self._shown
      self._shown = false
      -- Like WoW: a box that is hidden, also with a parent, loses the keyboard at once.
      local up = focusBox and focusBox._focused and focusBox
      while up and up ~= self do up = up._parent end
      if up then focusBox:ClearFocus() end
      if was and self._scripts.OnHide then self._scripts.OnHide(self) end
    end
    if frameType == "Cooldown" then
      function f:SetHideCountdownNumbers(v) self._hideNumbers = v end
      function f:SetDrawBling() end
      function f:SetDrawEdge() end
      function f:SetSwipeTexture(tex) self._swipeTex = tex end
      function f:SetSwipeColor(r, g, b, a) self._swipeColor = { r, g, b, a } end
      function f:SetCooldown(start, dur) self._start, self._dur = start, dur; self._sets = (self._sets or 0) + 1 end
      function f:Clear() self._start, self._dur, self._duration = nil, nil, nil end
      function f:SetDrawSwipe(v) self._drawSwipe = v end
      function f:SetCountdownAbbrevThreshold(s) self._abbrev = s end
      function f:SetCooldownFromDurationObject(d) self._duration = d end
      function f:GetCountdownFontString()
        self._countdown = self._countdown or newMockRegion(self, "FontString")
        return self._countdown
      end
    end
    function f:CreateTexture() return newMockRegion(self, "Texture") end
    function f:CreateMaskTexture() return newMockRegion(self, "MaskTexture") end
    function f:CreateFontString(_, _, inherits)
      local fs = newMockRegion(self, "FontString")
      if inherits then fs._fontObject = inherits; fs._fontSet = true end
      return fs
    end
    function f:GetLeft() return resolveRect(self).l end
    function f:GetTop() return resolveRect(self).t end
    function f:GetCenter()
      local r = resolveRect(self)
      return r.l + r.w / 2, r.t - r.h / 2
    end
    function f:GetPoint(i)
      local p = self._points[i or 1]
      if not p then return nil end
      return p.point, p.relTo, p.relPoint, p.x, p.y
    end
    return f
  end

  mockUIParent = newMockFrame("Frame", "UIParent", nil)
  mockUIParent._w = SCREEN_W
  mockUIParent._h = SCREEN_H
  mockUIParent._level = 0
  _G.UIParent = mockUIParent
  _G.CreateFrame = function(ft, name, parent)
    return newMockFrame(ft, name, parent)
  end
  _G.CreateColor = function(r, g, b, a) return { r = r, g = g, b = b, a = a } end
  _G.UISpecialFrames = {}
  _G.SlashCmdList = {}
  _G.GameTooltip = { SetOwner = function() end, AddLine = function() end, Show = function() end, Hide = function() end,
    IsOwned = function() return false end }
  _G.C_Timer = { After = function(_, fn) fn() end }
  _G.InCombatLockdown = function() return false end
  _G.IsInRaid = function() return true end
  _G.IsInGroup = function() return true end
  _G.GetNumGroupMembers = function() return 1 end
  _G.GetNormalizedRealmName = function() return "Area52" end
  _G.UnitName = function() return "Tester", "Area52" end
  _G.UnitClass = function() return "Paladin", "PALADIN" end
  _G.GetRaidRosterInfo = function() return "Tester", 2, 1, 80, "Paladin", "PALADIN", nil, true end
  _G.RoomForty = nil
  _G.RoomFortyDB = nil
  _G.RoomForty_Data = nil

  loadAddonFile("assets/addon/RoomForty/Init.lua")
  loadAddonFile("assets/addon/RoomForty/Profile.lua")
  loadAddonFile("assets/addon/RoomForty/Theme.lua")
  loadAddonFile("assets/addon/RoomForty/Sounds.lua")
  loadAddonFile("assets/addon/RoomForty/Widgets.lua")
  loadAddonFile("assets/addon/RoomForty/Comms.lua")
  loadAddonFile("assets/addon/RoomForty/Audio.lua")
  loadAddonFile("assets/addon/RoomForty/EncounterBus.lua")
  loadAddonFile("assets/addon/RoomForty/Mover.lua")
loadAddonFile("assets/addon/RoomForty/Glow.lua")
loadAddonFile("assets/addon/RoomForty/Break.lua")
  loadAddonFile("assets/addon/RoomForty/Preview.lua")
  loadAddonFile("assets/addon/RoomForty/ReadyCheck.lua")
  loadAddonFile("assets/addon/RoomForty/Settings.lua")
  loadAddonFile("assets/addon/RoomForty_Reminders/TagMatcher.lua")
  loadAddonFile("assets/addon/RoomForty_Reminders/NoteParser.lua")
  loadAddonFile("assets/addon/RoomForty_Reminders/PlanMerge.lua")
  loadAddonFile("assets/addon/RoomForty_Reminders/TimelineModel.lua")
  loadAddonFile("assets/addon/RoomForty_Reminders/TimelinePractice.lua")
  local engineTicker
  do
    local create = _G.CreateFrame
    _G.CreateFrame = function(...)
      engineTicker = create(...)
      return engineTicker
    end
    loadAddonFile("assets/addon/RoomForty_Reminders/Engine.lua")
    _G.CreateFrame = create
  end
  loadAddonFile("assets/addon/RoomForty_Reminders/Display.lua")
  loadAddonFile("assets/addon/RoomForty_Reminders/LivePush.lua")
  local timelineFramesAtLoad = 0
  local plainCreateFrame = _G.CreateFrame
  _G.CreateFrame = function(...)
    timelineFramesAtLoad = timelineFramesAtLoad + 1
    return plainCreateFrame(...)
  end
  loadAddonFile("assets/addon/RoomForty_Reminders/SpellCooldowns.lua")
  loadAddonFile("assets/addon/RoomForty_Reminders/TimelineCanvas.lua")
  loadAddonFile("assets/addon/RoomForty_Reminders/TimelineSpellbook.lua")
  loadAddonFile("assets/addon/RoomForty_Reminders/TimelineEditor.lua")
  loadAddonFile("assets/addon/RoomForty_Reminders/TimelineEdit.lua")
  loadAddonFile("assets/addon/RoomForty_Reminders/TimelineWindow.lua")
  _G.CreateFrame = plainCreateFrame
  loadAddonFile("assets/addon/RoomForty_QoL/Core.lua")
  loadAddonFile("assets/addon/RoomForty_QoL/AutoInvite.lua")
  loadAddonFile("assets/addon/RoomForty_QoL/Consumables.lua")
  loadAddonFile("assets/addon/RoomForty_QoL/Tooltips.lua")
  loadAddonFile("assets/addon/RoomForty_QoL/Repair.lua")
  loadAddonFile("assets/addon/RoomForty_QoL/BattleRes.lua")
  loadAddonFile("assets/addon/RoomForty_QoL/CombatTimer.lua")
  loadAddonFile("assets/addon/RoomForty_QoL/CombatLog.lua")

  local MRF = _G.RoomForty
  local MRem = MRF.GetModule("Reminders")
  MRF.Profile.Init()

  test("Mocked IsWoW C2/C13: Track addon Enter works & CreateWindowShell hides before hooking OnHide", function()
    -- C13: onClose must NOT fire during CreateWindowShell construction
    local closedCount = 0
    local win = MRF.Widgets.CreateWindowShell({
      name = "TestC13Shell",
      onClose = function() closedCount = closedCount + 1 end,
    })
    assertEqual(closedCount, 0, "CreateWindowShell must not fire onClose on creation")
    win:Show()
    win:Hide()
    assertEqual(closedCount, 1)

    -- C2: pressing Enter in Version Matrix trackBox adds addon, clears text, clears focus without nil-global error
    MRF.ReadyCheck.RunVersionCheck()
    local vf = _G.RoomFortyVerFrame
    assertTrue(vf ~= nil and vf.trackBox ~= nil)
    vf.trackBox:SetFocus()
    vf.trackBox:SetText("Details")
    vf.trackBox:Fire("OnEnterPressed")
    assertEqual(vf.trackBox:GetText(), "")
    assertFalse(vf.trackBox:HasFocus())
    local found = false
    local tracked = MRF.ReadyCheck.GetTrackedAddons()
    for i = 1, #tracked do
      if tracked[i] == "Details" then found = true end
    end
    assertTrue(found, "Details should be added on Enter")
  end)

  test("Mocked IsWoW C3/C13/C18: Preview vs live HUD positions match pixel-for-pixel & respect core.snapSize", function()
    MRF.Profile.SetOverride("core.snapGrid", true)
    MRF.Profile.SetOverride("core.snapSize", 12)

    MRF.Preview.Enter()
    -- C13: first gear click opens and retains openGearId; second click toggles closed
    local barsPreview = MRF.Preview.GetAnchorFrame("bars")
    barsPreview.gearBtn:Fire("OnClick")
    assertEqual(MRF.Preview.GetOpenGearId(), "bars")
    barsPreview.gearBtn:Fire("OnClick")
    assertEqual(MRF.Preview.GetOpenGearId(), nil)

    -- C18: drag Bars anchor in Preview to (left=413, top=805) -> relative to (960, 540) = (-547, +265)
    -- Snapped to core.snapSize=12 -> (-552, +264)
    barsPreview:ClearAllPoints()
    barsPreview._dragL = 413
    barsPreview._dragT = 805
    barsPreview.handle:Fire("OnDragStop")
    local savedBars = MRF.Profile.GetAnchor("remindersBars")
    assertEqual(savedBars.point, "TOPLEFT")
    assertEqual(savedBars.x, -552)
    assertEqual(savedBars.y, 264)

    -- Record Preview sample #1 rect for all 5 groups
    local previewRects = {}
    local groupIds = { "bars", "icons", "text", "circles", "note" }
    for _, gid in ipairs(groupIds) do
      local af = MRF.Preview.GetAnchorFrame(gid)
      local target = (gid == "note") and af.notePanel or af.samples[1]
      previewRects[gid] = { l = target:GetLeft(), t = target:GetTop() }
    end

    MRF.Preview.Exit(false)

    -- Render live HUD reminders & note and assert exact 0px parity
    local sampleVis = {
      { entry = { id = "b1", text = "Bar 1", displayType = "bar" }, remaining = 5, progress = 0.5, urgent = false },
      { entry = { id = "i1", text = "Icon 1", displayType = "icon" }, remaining = 5, progress = 0.5, urgent = false },
      { entry = { id = "t1", text = "Text 1", displayType = "text" }, remaining = 5, progress = 0.5, urgent = false },
      { entry = { id = "c1", text = "Circle 1", displayType = "circle" }, remaining = 5, progress = 0.5, urgent = false },
    }
    MRem.Display.RenderReminders(sampleVis)
    local pool = MRem.Display.GetItemPool()
    assertEqual(pool[1]:GetLeft(), previewRects.bars.l, "Bars live left must match Preview")
    assertEqual(pool[1]:GetTop(), previewRects.bars.t, "Bars live top must match Preview")
    assertEqual(pool[2]:GetLeft(), previewRects.icons.l, "Icons live left must match Preview")
    assertEqual(pool[2]:GetTop(), previewRects.icons.t, "Icons live top must match Preview")
    assertEqual(pool[3]:GetLeft(), previewRects.text.l, "Big Text live left must match Preview")
    assertEqual(pool[3]:GetTop(), previewRects.text.t, "Big Text live top must match Preview")
    assertEqual(pool[4]:GetLeft(), previewRects.circles.l, "Circles live left must match Preview")
    assertEqual(pool[4]:GetTop(), previewRects.circles.t, "Circles live top must match Preview")

    -- Note parity + collapse keeps top edge fixed (0px jump)
    MRem.Display.RenderNote({ plan = { encounterId = 1 }, staticLines = { "Line 1" }, reminders = {}, allLines = {} }, 0)
    local noteFrame = MRem.Display.GetNoteAnchor()
    assertEqual(noteFrame:GetLeft(), previewRects.note.l, "Raid Note live left must match Preview")
    assertEqual(noteFrame:GetTop(), previewRects.note.t, "Raid Note live top must match Preview")
    local topBeforeCollapse = noteFrame:GetTop()
    MRem.Display.RenderNote({ plan = nil, staticLines = {}, reminders = {}, allLines = {} }, 0)
    assertEqual(noteFrame:GetHeight(), 26)
    assertEqual(noteFrame:GetTop(), topBeforeCollapse, "Collapsing Raid Note must not shift its top edge")
  end)

  test("QA 12-24: a reminder with no style of its own is Big Text with its spell's or item's icon", function()
    MRF.Profile.ResetActiveProfileOverrides()
    local realSpell, realItem = _G.C_Spell, _G.C_Item
    _G.C_Spell = { GetSpellTexture = function(id) return "tex" .. id end, GetSpellName = function() return "Spell" end }
    _G.C_Item = { GetItemIconByID = function(id) return "itex" .. id end }
    local ok, err = pcall(function()
      local function row(entry) return { entry = entry, remaining = 5, progress = 0.5, urgent = false } end
      MRem.Display.ClearReminders()
      MRem.Display.RenderReminders({
        row({ id = "q1", text = "Bubble", spellId = 642 }), row({ id = "q2", text = "Stone", itemId = 5512 }),
        row({ id = "q3", text = "Spread" }), row({ id = "q4", text = "Plain", spellId = 642, displayType = "text" }),
      })
      local pool = MRem.Display.GetItemPool()
      local function says(i) return pool[i].label:GetText() end
      local crop = ":0:0:0:0:64:64:5:59:5:59|t "
      assertEqual(says(1), "|Ttex642" .. crop .. "Bubble  |cff38bdf8(5)|r")
      assertEqual(says(2), "|Titex5512" .. crop .. "Stone  |cff38bdf8(5)|r")
      assertEqual(says(3), "Spread  |cff38bdf8(5)|r", "nothing to show an icon of")
      assertEqual(says(4), "Plain  |cff38bdf8(5)|r", "Big Text alone still has none")
      assertFalse(pool[1].iconFrame:IsShown())
      assertTrue(pool[4]:GetTop() < pool[1]:GetTop(), "both stack in the Big Text group")
    end)
    _G.C_Spell, _G.C_Item = realSpell, realItem
    MRem.Display.ClearReminders()
    if not ok then error(err, 0) end
  end)

  test("Mocked IsWoW C4/C5/C7/C16: Display overlay frame level, styleKey updates, empty note states & Big Text width", function()
    local vis = {
      { entry = { id = "b1", text = "Bar 1", displayType = "bar" }, remaining = 5, progress = 0.5, urgent = false },
      { entry = { id = "b2", text = "Bar 2", displayType = "bar" }, remaining = 4, progress = 0.4, urgent = false },
      { entry = { id = "i1", text = "Icon 1", displayType = "icon" }, remaining = 5, progress = 0.5, urgent = false },
      { entry = { id = "t1", text = "Callout", displayType = "text" }, remaining = 5, progress = 0.5, urgent = false },
    }
    MRem.Display.RenderReminders(vis)
    local pool = MRem.Display.GetItemPool()

    -- C4: timer & label live on w.overlay above iconFrame & bar
    local iconW = pool[3]
    assertEqual(iconW.timer:GetParent(), iconW.overlay)
    assertEqual(iconW.label:GetParent(), iconW.overlay)
    assertTrue(iconW.overlay:GetFrameLevel() > iconW.iconFrame:GetFrameLevel())
    assertTrue(iconW.overlay:GetFrameLevel() > iconW.bar:GetFrameLevel())

    -- C5: spacing 6 -> 16 moves bar #2; iconTimerSize 18 -> 28 updates timer font
    local bar2TopBefore = pool[2]:GetTop()
    MRF.Profile.SetOverride("reminders.barSpacing", 16)
    MRF.Profile.SetOverride("reminders.iconTimerSize", 28)
    MRem.Display.RenderReminders(vis)
    assertEqual(pool[2]:GetTop(), bar2TopBefore - 10, "barSpacing 6->16 must shift bar 2 down 10px")
    local _, timerSz = iconW.timer:GetFont()
    assertEqual(timerSz, 28, "iconTimerSize 18->28 must restyle pooled icon timer")

    -- C16 / C21: widening barWidth to 420 must not shift or widen Big Text, and live Big Text label
    -- width must stay unbounded (0, matching Preview) even when recycling a pooled icon widget.
    local textW = pool[4]
    local textLeftBefore, textWidthBefore = textW:GetLeft(), textW:GetWidth()
    MRF.Profile.SetOverride("reminders.barWidth", 420)
    MRem.Display.RenderReminders(vis)
    assertEqual(textW:GetWidth(), textWidthBefore)
    assertEqual(textW:GetLeft(), textLeftBefore)
    local previewTextFrame = MRF.Preview.GetAnchorFrame("text")
    assertEqual(textW.label:GetWidth(), 0, "C21: live Big Text label width must be unbounded (0)")
    assertEqual(textW.label:GetWidth(), previewTextFrame.samples[1].label:GetWidth(), "C21: live & Preview Big Text label widths must match")

    -- Recycle slot 3 from icon (width 96+) -> text -> assert label width resets to 0
    MRem.Display.RenderReminders({
      { entry = { id = "t_recycle", text = "Very Long Callout With Timer At End", displayType = "text" }, remaining = 2.4, progress = 0.2, urgent = true },
      { entry = { id = "t_recycle2", text = "Second", displayType = "text" }, remaining = 4.0, progress = 0.4, urgent = false },
      { entry = { id = "t_recycle3", text = "Recycled From Icon Slot", displayType = "text" }, remaining = 1.8, progress = 0.1, urgent = true },
    })
    assertEqual(pool[3].label:GetWidth(), 0, "C21: recycled icon->text widget must clear stale label width to 0")

    -- C24: Preview Mode growth == UP places drag handle below content so sample 2 never lands on handle
    MRF.Profile.SetOverride("reminders.growth", "UP")
    MRF.Profile.SetOverride("reminders.iconGrowth", "UP")
    MRF.Profile.SetOverride("reminders.textGrowth", "UP")
    MRF.Profile.SetOverride("reminders.circleGrowth", "UP")
    MRF.Preview.Enter()
    for _, gid in ipairs({ "bars", "icons", "text", "circles" }) do
      local af = MRF.Preview.GetAnchorFrame(gid)
      local handleTop = af.handle:GetTop()
      local sample1Bottom = af.samples[1]:GetTop() - af.samples[1]:GetHeight()
      local sample2Bottom = af.samples[2]:GetTop() - af.samples[2]:GetHeight()
      assertTrue(handleTop < sample1Bottom, "C24: " .. gid .. " UP handle must sit below sample 1")
      assertTrue(sample2Bottom > handleTop, "C24: " .. gid .. " UP sample 2 must not overlap handle")
    end
    MRF.Preview.Exit(false)
    MRF.Profile.ResetToGuildDefault("reminders.growth")
    MRF.Profile.ResetToGuildDefault("reminders.iconGrowth")
    MRF.Profile.ResetToGuildDefault("reminders.textGrowth")
    MRF.Profile.ResetToGuildDefault("reminders.circleGrowth")

    -- C7: empty Raid Note header distinguishes missing plan / personal / text / all done
    local noteFrame = MRem.Display.GetNoteAnchor()
    MRF.Profile.SetOverride("note.viewMode", "personal")
    MRem.Display.RenderNote({ plan = nil, staticLines = {}, reminders = {}, allLines = {} }, 0)
    assertTrue(string.find(noteFrame.header:GetText(), "No plan loaded", 1, true) ~= nil)
    MRem.Display.RenderNote({ plan = { encounterId = 1 }, staticLines = {}, reminders = {}, allLines = {} }, 0)
    assertTrue(string.find(noteFrame.header:GetText(), "No assignments for you", 1, true) ~= nil)
    MRF.Profile.SetOverride("note.viewMode", "text")
    MRem.Display.RenderNote({ plan = { encounterId = 1 }, staticLines = {}, reminders = {}, allLines = {} }, 0)
    assertTrue(string.find(noteFrame.header:GetText(), "No text note", 1, true) ~= nil)
    MRF.Profile.SetOverride("note.viewMode", "personal")
    local realRemainingFor = MRem.Engine.RemainingFor
    MRem.Engine.RemainingFor = function() return -5.0 end
    MRem.Display.RenderNote({ plan = { encounterId = 1 }, active = true, staticLines = {}, reminders = { { t = 10, text = "Done" } }, allLines = {} }, 0)
    assertTrue(string.find(noteFrame.header:GetText(), "All done", 1, true) ~= nil)
    -- A boss with only your own lines has no plan, and still finishes.
    MRem.Display.RenderNote({ plan = nil, active = true, staticLines = {}, reminders = { { t = 10, text = "Mine" } }, allLines = {} }, 0)
    MRem.Engine.RemainingFor = realRemainingFor
    assertTrue(string.find(noteFrame.header:GetText(), "All done", 1, true) ~= nil)
  end)

  test("Mocked IsWoW C8/C10/C15/C17/C19: Slider revert, Reset confirm, Delete btn, Mover Esc/Enter & locked hover", function()
    -- C8: clearing slider input reverts instead of clamping to minVal
    local savedVal = 320
    local sl = MRF.Widgets.CreateSliderWithInput(mockUIParent, {
      min = 160, max = 420, step = 4, value = 320,
      onChange = function(v) savedVal = v end,
    })
    sl.editBox:SetFocus()
    sl.editBox:SetText("")
    sl.editBox:ClearFocus()
    assertEqual(savedVal, 320, "clearing slider input must not clamp to minVal")
    assertEqual(sl.editBox:GetText(), "320")

    -- C17: Mover X box clears focus on Enter and cancels on Esc without committing
    MRF.Mover.Unlock()
    local insp = _G.RoomFortyMoverInspector
    local beforeAnchor = MRF.Profile.GetAnchor("remindersBars")
    insp.xBox:SetFocus()
    insp.xBox:SetText("999")
    insp.xBox:Fire("OnEscapePressed")
    assertFalse(insp.xBox:HasFocus())
    assertEqual(MRF.Profile.GetAnchor("remindersBars").x, beforeAnchor.x, "Esc must not commit typed X")

    insp.xBox:SetFocus()
    insp.xBox:SetText("-100")
    insp.xBox:Fire("OnEnterPressed")
    assertFalse(insp.xBox:HasFocus(), "Enter must clear focus from Mover X input")
    assertEqual(MRF.Profile.GetAnchor("remindersBars").x, -100)
    MRF.Mover.Lock()

    -- C10 & C15: Settings Reset Overrides needs two clicks; Delete Profile button exists & works
    MRF.Profile.SetOverride("reminders.lookahead", 15)
    MRF.Settings.Open("profiles")
    local sf = _G.RoomFortySettingsFrame
    local pc = sf.profCard
    local timerAfter = _G.C_Timer.After
    _G.C_Timer.After = function() end -- keep confirmation armed for test
    pc.resetAllBtn:Fire("OnClick")
    assertEqual(MRF.Profile.Get("reminders.lookahead"), 15, "first click must only arm Reset Overrides")
    pc.resetAllBtn:Fire("OnClick")
    assertEqual(MRF.Profile.Get("reminders.lookahead"), 8, "second click must reset overrides")
    assertTrue(pc.deleteBtn ~= nil)
    _G.C_Timer.After = timerAfter

    -- Without the Timers addon its settings show, but answer to nothing.
    MRF.Settings.Open("timers")
    local locked = sf.rowPool[1]
    assertTrue(locked:IsShown() and locked._isLocked, "Timers row 1 should be locked")
    locked:Fire("OnEnter")
    assertFalse(locked.hover:IsShown())
    assertFalse(sf.pageHead.toggle._enabled)
    assertTrue(sf.note:IsShown() and string.find(sf.note:GetText(), "isn't loaded", 1, true) ~= nil)
  end)

  test("Audio page: Warning Style and the Warning Sound picker render, and picking a sound plays it", function()
    local realPlay, played = _G.PlaySound, {}
    _G.PlaySound = function(id) played[#played + 1] = id; return true end
    MRF.Settings.Open("sound")
    local sf = _G.RoomFortySettingsFrame
    local soundRow
    for i = 1, #(sf.rowPool or {}) do
      local row = sf.rowPool[i]
      if row:IsShown() and row.label:GetText() == "Warning sound" then soundRow = row end
    end
    assertTrue(soundRow ~= nil, "Warning Sound row is shown")
    assertEqual(soundRow.dropdown._options[1][1], "Raid Warning")
    soundRow.dropdown._onChange("Ready Check")
    assertEqual(MRF.Profile.Get("audio.warnSound"), "Ready Check")
    assertEqual(played[#played], 8960, "picking a sound previews it")
    _G.PlaySound = realPlay
    MRF.Profile.ResetActiveProfileOverrides()
  end)

  test("Q3: The reminder tick stays inside its garbage budget with the full HUD and note drawn", function()
    MRF.Profile.SetOverride("audio.enabled", false)
    MRF.Profile.SetOverride("note.viewMode", "all")
    MRF.Profile.SetOverride("reminders.showShared", true)
    _G.RoomForty_Data = bigPlanData()
    MRem.Engine.StartSession(3420, 16, 100)
    local kb = tickGarbage(MRem.Engine, 112)
    local pool = MRem.Display.GetItemPool()
    assertTrue(pool[6] ~= nil and pool[6]:IsShown(), "six rows must be on screen")
    if os.getenv("RF_SHOW_GARBAGE") then print(string.format("        HUD + note: %.1f KB / 5 s", kb)) end
    -- ~59 KB today, most of it the mock frames' own tables on a restyle (was 1036 KB).
    assertTrue(kb < 72, string.format("5 s of HUD + note allocated %.1f KB (budget 72 KB)", kb))
    MRem.Engine.StopSession()
    _G.RoomForty_Data = nil
    MRF.Profile.ResetActiveProfileOverrides()
  end)

  test("Q3: The raid note redraws at most 4x a second on ticks but still counts down, and at once otherwise", function()
    _G.RoomForty_Data = bigPlanData()
    MRem.Engine.StartSession(3420, 16, 100)
    local body = MRem.Display.GetNoteAnchor().body
    local draws, realSetText = 0, body.SetText
    body.SetText = function(self, t) draws = draws + 1; realSetText(self, t) end
    MRem.Engine.Evaluate(102.00)
    assertTrue(string.find(body:GetText(), "0:10", 1, true) ~= nil)
    draws = 0
    for i = 1, 20 do MRem.Engine.Evaluate(102 + i * 0.05) end
    assertTrue(draws >= 1 and draws <= 5, "expected 1-5 redraws a second, got " .. draws)
    assertTrue(string.find(body:GetText(), "0:09", 1, true) ~= nil)
    draws = 0
    MRem.Display.RenderNote(MRem.Engine.GetRuntime(), 0)
    assertEqual(draws, 1)
    body.SetText = nil
    body.SetText = realSetText
    MRem.Engine.StopSession()
    _G.RoomForty_Data = nil
  end)

  test("Q3: A note hidden while the boss loaded still shows the right source once the pull starts", function()
    _G.RoomForty_Data = bigPlanData()
    MRem.Engine.RunLiveTest(50)
    assertTrue(string.find(MRem.Display.GetNoteAnchor().header:GetText(), "Live Test", 1, true) ~= nil)
    _G.IsInRaid = function() return false end
    MRem.Engine.StartSession(3420, 16, 100)
    MRem.Engine.Evaluate(101)
    assertEqual(MRem.Display.GetNoteAnchor().header:GetText(), "RAID NOTE · Synced")
    _G.IsInRaid = function() return true end
    MRem.Engine.StopSession()
    _G.RoomForty_Data = nil
  end)

  test("NSRT colors reach every display group", function()
    local red = { 1, 0, 0, 1 }
    local function row(id, mode) return { entry = { id = id, text = id, displayType = mode, colors = red }, remaining = 6, progress = 0.2, urgent = false } end
    MRem.Display.ClearReminders()
    MRem.Display.RenderReminders({ row("b", "bar"), row("t", "text"), row("c", "circle"), row("i", "icon") })
    local pool = MRem.Display.GetItemPool()
    assertEqual(pool[1].bar._barColor[1], 1)
    assertEqual(pool[1].bar._barColor[2], 0)
    assertEqual(pool[2].label._color[2], 0)
    assertEqual(pool[3].ring._swipeColor[2], 0)
    assertEqual(pool[4].iconFrame._bdColor[2], 0)
    -- The same row reused by a reminder without colors goes back to the theme.
    MRem.Display.RenderReminders({ { entry = { id = "b2", text = "b2", displayType = "bar" }, remaining = 6, progress = 0.2, urgent = false } })
    assertTrue(pool[1].bar._barColor[2] > 0)
    assertEqual(pool[1].label:GetText(), "b2")
    MRem.Display.ClearReminders()
  end)

  test("Circle reminders are a hollow ring that empties on its own, with icon, name and time above", function()
    local clock = 100
    _G.GetTime = function() return clock end
    _G.C_Spell = { GetSpellTexture = function() return 135894 end }
    local entry = { id = "ring", text = "Dispel", displayType = "circle", spellId = 527 }
    local function show(remaining)
      MRem.Display.RenderReminders({ { entry = entry, remaining = remaining, lookahead = 8, progress = 0, urgent = remaining <= 3 } })
      return MRem.Display.GetItemPool()[1]
    end
    MRem.Display.ClearReminders()
    local w = show(6)
    assertTrue(w.ring:IsShown())
    assertFalse(w.iconFrame:IsShown(), "no filled spell icon inside the ring")
    assertTrue(string.find(w.ring._swipeTex, "Ring.tga", 1, true) ~= nil)
    assertEqual(w.ring._start, 98)
    assertEqual(w.ring._dur, 8)
    assertTrue(string.find(w.label:GetText(), "Dispel (6)", 1, true) ~= nil, w.label:GetText())
    assertEqual(string.find(w.label:GetText(), "|T135894", 1, true), 1, "spell icon sits before the name")
    -- Ticks don't restart the sweep; a phase change that moves the end does.
    local sets = w.ring._sets
    clock = 101
    show(5)
    assertEqual(w.ring._sets, sets)
    show(7)
    assertEqual(w.ring._sets, sets + 1)
    local calmBlue = w.ring._swipeColor[3]
    clock = 106
    show(2)
    assertTrue(w.ring._swipeColor[3] < calmBlue, "the ring turns amber under 3 seconds")
    show(0)
    assertEqual(w.ring._start, nil)
    assertTrue(string.find(w.label:GetText(), "(NOW!)", 1, true) ~= nil)
    -- A recycled row drops the ring; a text-only circle has no made-up icon.
    MRem.Display.RenderReminders({ { entry = { id = "bar", text = "Bar", displayType = "bar" }, remaining = 5, progress = 0.4, urgent = false } })
    assertFalse(w.ring:IsShown())
    MRem.Display.RenderReminders({ { entry = { id = "txt", text = "Spread", displayType = "circle" }, remaining = 5, lookahead = 8, progress = 0.4, urgent = false } })
    assertEqual(w.label:GetText(), "Spread (5)")
    MRem.Display.ClearReminders()
    _G.GetTime, _G.C_Spell = nil, nil
  end)

  -- What WoW does on Escape: hide every shown frame named in UISpecialFrames.
  local function pressEscape()
    local names = {}
    for i, name in ipairs(_G.UISpecialFrames) do names[i] = name end
    local closed = false
    for _, name in ipairs(names) do
      local frame = _G[name]
      if frame and frame:IsShown() then
        frame:Hide()
        closed = true
      end
    end
    return closed
  end

  test("windows can leave the screen, and opening them again brings them home", function()
    local toggle, open = MRF.Settings.Toggle, MRF.Settings.Open
    open()
    local f = _G.RoomFortySettingsFrame
    assertFalse(f._clamped)
    local function drag()
      f:Fire("OnDragStart")
      assertTrue(f._moving)
      f:ClearAllPoints(); f:SetPoint("CENTER", _G.UIParent, "CENTER", 4000, -900)
      f:Fire("OnDragStop")
      assertFalse(f._userPlaced, "the game must not put it back there after a /reload")
    end
    local function home() return #f._points == 1 and f._points[1].x == 0 and f._points[1].y == 0 end
    assertTrue(home())
    drag()
    assertFalse(home())
    toggle()
    assertTrue(f:IsShown() and home(), "the first /tk brings it back")
    toggle()
    assertFalse(f:IsShown(), "the next one closes it")
    toggle(); drag(); f:Hide(); toggle()
    assertTrue(f:IsShown() and home(), "closed out there, it opens at home")
    drag(); open()
    assertTrue(home())
    f:Hide()
    assertTrue(MRF.Widgets.CreateWindowShell({ name = "RFClampTest", clamped = true })._clamped, "one that remembers its place stays in reach")
  end)

  test("fonts: one for windows and one for the fight, ours listed first, each in its own look", function()
    local Theme, P = MRF.Theme, MRF.Profile
    local fs = { SetTextColor = function() end, SetShadowOffset = function() end, SetShadowColor = function() end }
    local set, missing = {}, false
    function fs:SetFont(path) set[#set + 1] = path; return not (missing and string.find(path, "Media", 1, true)) end
    local function used(context)
      set = {}
      Theme.StyleFontString(fs, 12, "textPrimary", context)
      return set[#set]
    end
    assertEqual(used("window"), "Interface\\AddOns\\RoomForty\\Media\\Fonts\\PTSansNarrow.ttf")
    assertEqual(used("hud"), "Interface\\AddOns\\RoomForty\\Media\\Fonts\\MontserratNarrow.ttf")
    P.SetOverride("core.hudFont", "Friz Quadrata TT")
    assertEqual(used("hud"), "Fonts\\FRIZQT__.TTF")
    assertTrue(string.find(used("window"), "PTSansNarrow", 1, true) ~= nil)
    P.SetOverride("core.hudFont", nil)
    missing = true -- a /reload where a restart was needed
    assertEqual(used("hud"), "Fonts\\FRIZQT__.TTF")
    assertEqual(#set, 2)

    local realStub = _G.LibStub
    _G.LibStub = function() return { List = function() return { "Barlow", "Naowh" } end,
      Fetch = function(_, _, name) return name == "Naowh" and "Interface\\Naowh.ttf" or nil end } end
    local list, n = Theme.ListMedia("font"), {}
    for i, name in ipairs(list) do
      assertEqual(n[name], nil, name .. " twice")
      n[name] = i
    end
    assertTrue(n["Montserrat Narrow"] == 1 and n["Friz Quadrata TT"] and n.Naowh == #list)
    assertEqual(Theme.GetFont("Naowh"), "Interface\\Naowh.ttf")
    _G.LibStub = realStub
    -- Every one of ours is really there, with its license.
    local ours = 0
    for _, name in ipairs(list) do
      local file = string.match(Theme.GetFont(name), "Media\\Fonts\\(.+)$")
      if file then
        ours = ours + 1
        local handle = io.open("assets/addon/RoomForty/Media/Fonts/" .. file, "rb")
        assertTrue(handle ~= nil, file)
        handle:close()
      end
    end
    assertEqual(ours, 16)
    local handle = io.open("assets/addon/RoomForty/Media/Fonts/OFL.txt", "rb")
    local license = handle:read("*a")
    handle:close()
    for name in pairs(n) do
      if string.find(Theme.GetFont(name), "Media", 1, true) then
        assertTrue(string.find(license, name .. " (", 1, true) ~= nil, name .. " in OFL.txt")
      end
    end

    local drop = MRF.Widgets.CreateDropdown(_G.UIParent, { options = { { "a", "A", "x.ttf" }, { "b", "B" } } })
    drop:Fire("OnClick")
    assertEqual(drop.menu._rows[1].text._fontPath, "x.ttf")
    drop.menu._rows[1]:Fire("OnEnter")
    assertEqual(drop.menu._rows[1].text._fontPath, "x.ttf")
    assertTrue(drop.menu._rows[2].text._fontPath ~= "x.ttf")
    MRF.Widgets.CloseAllDropdowns()
  end)

  test("fonts: a font picked for everything before the split stays on both, once", function()
    local before = _G.RoomFortyDB
    _G.RoomFortyDB = { profiles = { Default = { overrides = { ["core.font"] = "Skurri" } }, Alt = { overrides = {} } } }
    MRF.Profile.Init()
    local profiles = _G.RoomFortyDB.profiles
    assertEqual(profiles.Default.overrides["core.hudFont"], "Skurri")
    assertEqual(profiles.Alt.overrides["core.hudFont"], nil)
    profiles.Alt.overrides["core.font"] = "Morpheus" -- picked for windows, after the split
    MRF.Profile.Init()
    assertEqual(profiles.Alt.overrides["core.hudFont"], nil)
    _G.RoomFortyDB = before
    MRF.Profile.Init()
  end)

  test("/tk test stops on cancel, on a second /tk test, on Escape and on the Stop button", function()
    local slash = _G.SlashCmdList.ROOMFORTY
    local E = MRem.Engine
    while pressEscape() do end
    local cleared, realClear = 0, MRF.Audio.ClearTTSQueue
    MRF.Audio.ClearTTSQueue = function() cleared = cleared + 1; realClear() end
    local function start()
      slash("test")
      assertTrue(E.IsTestRunning())
      assertTrue(_G.RoomFortyTestBar:IsShown())
    end
    local function assertStopped(how)
      assertFalse(E.IsTestRunning(), how)
      assertFalse(E.GetRuntime().active, how)
      assertFalse(_G.RoomFortyTestBar:IsShown(), how)
    end
    start(); slash("test cancel"); assertStopped("cancel")
    start(); slash("test stop"); assertStopped("stop")
    start(); slash("test"); assertStopped("second /tk test")
    start(); assertTrue(pressEscape()); assertStopped("Escape")
    start(); _G.RoomFortyTestBar.stopBtn:Fire("OnClick"); assertStopped("Stop button")
    assertEqual(cleared, 5, "each stop silences the voice")
    slash("test cancel"); assertStopped("cancel with nothing running")
    assertFalse(pressEscape(), "Escape is WoW's again")
    -- A pull that starts mid-test takes over, and Escape can't stop its reminders.
    start()
    E.StartSession(3420, 16, 100)
    assertFalse(_G.RoomFortyTestBar:IsShown())
    pressEscape()
    assertTrue(E.GetRuntime().active)
    E.StopSession()
    -- Preview hides live reminders, so it ends the test.
    start()
    MRF.Preview.Enter()
    assertStopped("preview")
    MRF.Preview.Exit(false)
    MRF.Audio.ClearTTSQueue = realClear
  end)

  test("/tk test stops on a pull timer, which then counts down as if no test had run", function()
    local E = MRem.Engine
    local runtime = E.GetRuntime()
    _G.SlashCmdList.ROOMFORTY("test")
    assertTrue(E.IsTestRunning())
    local cleared, realClear = 0, MRF.Audio.ClearTTSQueue
    MRF.Audio.ClearTTSQueue = function() cleared = cleared + 1; realClear() end
    MRF.FireCallback("PULL_STARTED", 10)
    MRF.Audio.ClearTTSQueue = realClear
    assertFalse(E.IsTestRunning())
    assertFalse(_G.RoomFortyTestBar:IsShown())
    assertEqual(cleared, 1, "the test's speech is dropped")
    assertTrue(runtime.pullCountdownEndAt > 0)
    MRF.FireCallback("PULL_CANCELED")
    assertEqual(runtime.pullCountdownEndAt, 0)
    -- A real pull is not a test: a pull timer leaves it alone.
    E.StartSession(3420, 16, 100)
    MRF.FireCallback("PULL_STARTED", 10)
    assertTrue(runtime.active)
    assertEqual(runtime.encounterId, 3420)
    assertEqual(runtime.startedAt, 100)
    assertEqual(runtime.pullCountdownEndAt, 0)
    E.StopSession()
  end)

  test("/tk preview and /tk unlock close on Escape, one layer at a time", function()
    local slash = _G.SlashCmdList.ROOMFORTY
    slash("preview")
    MRF.Preview.GetAnchorFrame("circles").gearBtn:Fire("OnClick")
    assertEqual(MRF.Preview.GetOpenGearId(), "circles")
    pressEscape()
    assertEqual(MRF.Preview.GetOpenGearId(), nil)
    assertTrue(MRF.Preview.IsActive(), "the first Escape only closes the gear panel")
    pressEscape()
    assertFalse(MRF.Preview.IsActive())
    slash("preview")
    slash("preview cancel")
    assertFalse(MRF.Preview.IsActive())
    slash("preview cancel")
    assertFalse(MRF.Preview.IsActive(), "cancel never opens it")
    slash("unlock")
    assertTrue(MRF.Mover.IsUnlocked())
    pressEscape()
    assertFalse(MRF.Mover.IsUnlocked())
    assertFalse(pressEscape())
  end)

  test("/tk qol test stops on cancel and Escape, leaves real notices alone, and long names fit", function()
    local slash = _G.SlashCmdList.ROOMFORTY
    local timerAfter = _G.C_Timer.After
    _G.C_Timer.After = function(delay, fn) if delay == 0 then fn() end end
    slash("qol test")
    local banner = _G.RoomFortyQoLNoticeBanner
    assertTrue(banner:IsShown())
    assertTrue(banner:GetWidth() >= banner.text:GetStringWidth() + 60, "the whole text fits")
    slash("qol test cancel")
    assertFalse(banner:IsShown())
    slash("qol test")
    assertTrue(pressEscape())
    assertFalse(banner:IsShown())
    -- A real drop replaces the sample; stopping the test then leaves it up.
    slash("qol test")
    assertTrue(MRF.QoL.Consumables.HandleSpellCast("player", 1296433, 1000))
    assertFalse(_G.RoomFortyTestBar:IsShown())
    slash("qol test cancel")
    assertTrue(banner:IsShown())
    _G.C_Timer.After = timerAfter
    MRF.QoL.Consumables.HideBanner()
    MRF.QoL.Consumables.ResetForTests()
  end)

  test("/tk qol test during /tk test stops that test first, then speaks its own notice", function()
    local slash = _G.SlashCmdList.ROOMFORTY
    local realAfter, realSpeak, realClear = _G.C_Timer.After, MRF.Audio.Speak, MRF.Audio.ClearTTSQueue
    local calls = {}
    _G.C_Timer.After = function(delay, fn) if delay == 0 then fn() end end
    MRF.Audio.Speak = function() calls[#calls + 1] = "speak" end
    MRF.Audio.ClearTTSQueue = function() calls[#calls + 1] = "clear" end
    MRF.Profile.SetOverride("qol.consumableTts", true)
    slash("test")
    slash("qol test")
    assertFalse(MRem.Engine.IsTestRunning())
    assertEqual(table.concat(calls, " "), "clear speak", "the old test's voice is cleared before the notice speaks")
    assertTrue(_G.RoomFortyTestBar:IsShown(), "the bar now belongs to the notice test")
    assertTrue(_G.RoomFortyQoLNoticeBanner:IsShown())
    assertTrue(pressEscape())
    assertFalse(_G.RoomFortyQoLNoticeBanner:IsShown())
    assertEqual(table.concat(calls, " "), "clear speak clear")
    MRF.Profile.SetOverride("qol.consumableTts", false)
    _G.C_Timer.After, MRF.Audio.Speak, MRF.Audio.ClearTTSQueue = realAfter, realSpeak, realClear
    MRF.QoL.Consumables.ResetForTests()
  end)

  test("Settings opened for the first time mid-test already says Stop the test", function()
    local slash, oldSettings, oldFrame = _G.SlashCmdList.ROOMFORTY, MRF.Settings, _G.RoomFortySettingsFrame
    loadAddonFile("assets/addon/RoomForty/Settings.lua") -- a window that was never opened
    slash("test")
    MRF.Settings.Open()
    local btn = _G.RoomFortySettingsFrame.actions.test
    assertEqual(btn.label:GetText(), "Stop the test")
    btn:Fire("OnClick")
    assertFalse(MRem.Engine.IsTestRunning())
    assertEqual(btn.label:GetText(), "Play a 30-second test")
    _G.RoomFortySettingsFrame:Hide()
    for _, event in ipairs({ "SETTING_CHANGED", "PROFILE_CHANGED", "LIVE_TEST_CHANGED" }) do
      MRF.UnregisterCallback(event, MRF.Settings)
    end
    MRF.Settings, _G.RoomFortySettingsFrame, _G.SlashCmdList.ROOMFORTY = oldSettings, oldFrame, slash
  end)

  test("glowunit glows the named raider's frame while the reminder is up, and stops with it", function()
    local realUnitName = _G.UnitName
    _G.GetNumGroupMembers = function() return 2 end
    _G.UnitName = function(u)
      if u == "raid2" then return "Healera", nil end
      return "Tester", "Area52"
    end
    local raidFrame = CreateFrame("Button", "CompactRaidFrame7", UIParent)
    raidFrame.unit = "raid2"
    function raidFrame:IsVisible() return self:IsShown() end
    assertEqual(MRF.Glow.FindUnit("healera"), "raid2")
    assertEqual(MRF.Glow.FindUnit("Healera-Area52"), "raid2")
    assertEqual(MRF.Glow.FindUnit("Healera-Illidan"), nil)
    assertEqual(MRF.Glow.FindFrame("raid2"), raidFrame)

    -- Cell's combined layout keeps all 40 buttons under header 0.
    raidFrame:Hide()
    local cell = CreateFrame("Button", "CellRaidFrameHeader0UnitButton33", UIParent)
    cell.unit = "raid2"
    function cell:IsVisible() return self:IsShown() end
    assertEqual(MRF.Glow.FindFrame("raid2"), cell)
    _G.CellRaidFrameHeader0UnitButton33 = nil
    raidFrame:Show()

    MRem.LivePush.ApplyPastedNote("EncounterID:3420;Difficulty:Mythic;\ntime:20;tag:everyone;glowunit:Healera;text:PI;", false)
    local id = _G.RoomFortyDB.personalReminders["3420-16"].custom[1].id
    MRem.Engine.StartSession(3420, 16, 100)
    MRem.Engine.Evaluate(105)
    assertFalse(MRF.Glow.IsActive(id))
    MRem.Engine.Evaluate(115)
    assertTrue(MRF.Glow.IsActive(id))
    MRem.Engine.Evaluate(121.5)
    assertFalse(MRF.Glow.IsActive(id), "gone with the reminder")
    MRem.Engine.StartSession(3420, 16, 200)
    MRem.Engine.Evaluate(215)
    assertTrue(MRF.Glow.IsActive(id))
    MRem.Engine.StopSession()
    assertFalse(MRF.Glow.IsActive(id), "a wipe must not leave a frame glowing")
    MRem.LivePush.ClearPastedNotes()
    _G.CompactRaidFrame7 = nil
    _G.UnitName = realUnitName
    _G.GetNumGroupMembers = function() return 1 end
  end)

  test("N4: Finds VuhDo's own-player button in a raid and ElvUI's flat raid layout", function()
    _G.UnitIsUnit = function(a, b) return a == b or (a == "raid1" and b == "player") end
    local function button(name, unit, attr)
      local f = CreateFrame("Button", name, UIParent)
      f.unit = unit
      function f:IsVisible() return self:IsShown() end
      function f:GetAttribute(key) return key == "unit" and attr or nil end
      return f
    end
    local vuhdo = button("Vd7H3", "", "player")
    assertEqual(MRF.Glow.FindFrame("raid1"), vuhdo)
    assertEqual(MRF.Glow.FindFrame("raid2"), nil)
    local elv = button("ElvUF_Raid2Group1UnitButton27", "raid2")
    assertEqual(MRF.Glow.FindFrame("raid2"), elv)
    _G.Vd7H3, _G.ElvUF_Raid2Group1UnitButton27, _G.UnitIsUnit = nil, nil, nil
  end)

  test("N5/N6: Glow sits above its raid frame, waits a frame on roster changes, and survives secret names", function()
    local realUnitName, realAfter, realCreate = _G.UnitName, _G.C_Timer.After, _G.CreateFrame
    local size, names = 2, { raid1 = "Tester", raid2 = "Healera" }
    _G.GetNumGroupMembers = function() return size end
    _G.UnitName = function(u) return names[u], nil end
    local made = {}
    _G.CreateFrame = function(...)
      local f = realCreate(...)
      made[#made + 1] = f
      return f
    end
    loadAddonFile("assets/addon/RoomForty/Glow.lua") -- fresh overlay pool and event frame
    local Glow = MRF.Glow
    local events = made[1]
    local target = realCreate("Button", "CompactRaidFrame9", UIParent)
    target.unit = "raid2"
    function target:IsVisible() return self:IsShown() end

    target:SetFrameStrata("HIGH")
    target:SetFrameLevel(40)
    assertEqual(Glow.Start("g", { "Healera" }), 1)
    local overlay = made[2]
    assertEqual(overlay:GetFrameStrata(), "HIGH")
    assertTrue(overlay:GetFrameLevel() > 40)
    target:SetFrameStrata("DIALOG")
    Glow.Refresh()
    assertEqual(overlay:GetFrameStrata(), "DIALOG")
    target:SetFrameStrata("LOW")
    Glow.Refresh()
    assertEqual(overlay:GetFrameStrata(), "HIGH")

    local queued = {}
    _G.C_Timer.After = function(_, fn) queued[#queued + 1] = fn end
    events:Fire("OnEvent", "GROUP_ROSTER_UPDATE")
    events:Fire("OnEvent", "GROUP_ROSTER_UPDATE")
    assertEqual(#queued, 1, "one lookup per burst")
    target:Hide() -- the raid-frame addon reacts after us
    assertTrue(overlay:IsShown())
    queued[1]()
    assertFalse(overlay:IsShown(), "looked up after the frames settled")
    target:Show()

    _G.issecretvalue = function(v) return v == "SECRET" end
    names = { raid1 = "SECRET", raid2 = "SECRET" }
    assertEqual(Glow.FindUnit("Healera"), "raid2")
    assertEqual(Glow.FindUnit("Healera-Area52"), "raid2")
    assertEqual(Glow.FindUnit("Nobody"), nil)
    events:Fire("OnEvent", "GROUP_ROSTER_UPDATE")
    assertEqual(Glow.FindUnit("Healera"), "raid2", "same size: the list still holds")
    size = 1
    events:Fire("OnEvent", "GROUP_ROSTER_UPDATE")
    size = 2
    events:Fire("OnEvent", "GROUP_ROSTER_UPDATE")
    assertEqual(Glow.FindUnit("Healera"), nil, "someone left mid-fight: raidN may have shifted")

    Glow.Stop("g")
    _G.issecretvalue, _G.CompactRaidFrame9 = nil, nil
    _G.UnitName, _G.C_Timer.After, _G.CreateFrame = realUnitName, realAfter, realCreate
    _G.GetNumGroupMembers = function() return 1 end
  end)

  test("N5: Switching to a profile with Reminders off mid-pull clears glows, rows and the note", function()
    MRem.LivePush.ApplyPastedNote("EncounterID:3420;Difficulty:Mythic;\ntime:20;tag:everyone;glowunit:Tester;text:PI;", false)
    local id = _G.RoomFortyDB.personalReminders["3420-16"].custom[1].id
    MRem.Engine.StartSession(3420, 16, 100)
    -- The bus knows the pull, as in the game: switching back on picks it up from there.
    local bus = MRF.EncounterBus.GetState()
    bus.inEncounter, bus.encounterId, bus.difficultyId, bus.startedAt = true, 3420, 16, 100
    MRem.Engine.Evaluate(115)
    local row, noteFrame = MRem.Display.GetItemPool()[1], MRem.Display.GetNoteAnchor()
    assertTrue(MRF.Glow.IsActive(id) and row:IsShown() and noteFrame:IsShown())
    local before = MRF.Profile.GetActiveProfileName()
    _G.RoomFortyDB.profiles.Off = { overrides = { ["modules.Reminders.enabled"] = false }, guildSnapshot = {}, anchors = {} }
    MRF.Profile.SelectProfile("Off")
    MRem.Engine.Evaluate(115.5)
    assertFalse(MRF.Glow.IsActive(id))
    assertFalse(row:IsShown())
    assertFalse(noteFrame:IsShown())
    MRF.Profile.SelectProfile(before)
    MRem.Engine.Evaluate(116)
    assertTrue(MRF.Glow.IsActive(id), "back with the module")
    MRF.EncounterBus.ResetForTests()
    MRem.Engine.StopSession()
    MRem.LivePush.ClearPastedNotes()
    MRF.Profile.DeleteProfile("Off")
  end)

  test("N7: The assignments panel fits wrapped lines on first show and counts the lines left out", function()
    MRF.ReadyCheck.ShowAssignments({ "x" })
    local panel = _G.RoomFortyReadyCheckAssignments
    MRF.ReadyCheck.HideAssignments()
    local real = panel.body.GetStringHeight
    panel.body.GetStringHeight = function() return panel:IsShown() and 200 or 0 end
    MRF.ReadyCheck.ShowAssignments({ "a", "b", "c", "d", "e", "f", "g", "h" })
    assertEqual(panel:GetHeight(), 236)
    assertTrue(string.find(panel.body:GetText(), "+2 more not shown", 1, true) ~= nil)
    panel.body.GetStringHeight = real
    MRF.ReadyCheck.HideAssignments()
  end)

  test("the /tk pull command passes what was typed", function()
    local real, got = MRF.EncounterBus.RequestPull, nil
    MRF.EncounterBus.RequestPull = function(v) got = v end
    _G.SlashCmdList.ROOMFORTY("pull cancel")
    assertEqual(got, "cancel")
    MRF.EncounterBus.RequestPull = real
  end)

  test("N2: the /tk break command passes what was typed", function()
    local real, got = MRF.EncounterBus.RequestBreak, nil
    MRF.EncounterBus.RequestBreak = function(v) got = v end
    _G.SlashCmdList.ROOMFORTY("break cancel")
    assertEqual(got, "cancel")
    MRF.EncounterBus.RequestBreak = real
  end)

  test("assign lines show on the ready check, and the break bar shows, counts down and hides", function()
    MRem.LivePush.ApplyPastedNote("EncounterID:3420;Difficulty:Mythic;\nassign:Soak {rt1} first;tag:Tester;\nassign:Not you;tag:Somebodyelse;", false)
    MRF.FireCallback("READY_CHECK_STARTED")
    local panel = _G.RoomFortyReadyCheckAssignments
    assertTrue(panel ~= nil and panel:IsShown())
    assertTrue(string.find(panel.body:GetText(), "Soak", 1, true) ~= nil)
    assertEqual(string.find(panel.body:GetText(), "Not you", 1, true), nil)
    MRF.ReadyCheck.HideAssignments()
    MRF.Profile.SetOverride("reminders.readyCheckAssignments", false)
    MRF.FireCallback("READY_CHECK_STARTED")
    assertFalse(panel:IsShown())
    MRem.LivePush.ClearPastedNotes()
    MRF.Profile.ResetActiveProfileOverrides()

    local clock = 500
    _G.GetTime = function() return clock end
    MRF.EncounterBus.StartBreak(300, "Officer-Area52")
    local bar = _G.RoomFortyBreakBar
    assertTrue(bar:IsShown())
    assertEqual(bar.timer:GetText(), "5:00")
    clock = 560
    MRF.Break.Tick(clock)
    assertEqual(bar.timer:GetText(), "4:00")
    MRF.Profile.SetOverride("core.breakBar", false)
    assertFalse(bar:IsShown())
    MRF.Profile.ResetToGuildDefault("core.breakBar")
    assertTrue(bar:IsShown())
    clock = 800.1
    MRF.Break.Tick(clock)
    assertFalse(bar:IsShown())
    _G.GetTime = nil
  end)

  test("N8/N10: No spoken break end with the bar off, and the bar is styled before any break", function()
    local realCreate, made = _G.CreateFrame, {}
    _G.CreateFrame = function(...)
      local f = realCreate(...)
      made[#made + 1] = f
      return f
    end
    loadAddonFile("assets/addon/RoomForty/Break.lua")
    made[1]:Fire("OnEvent", "PLAYER_LOGIN")
    _G.CreateFrame = realCreate
    local bar = _G.RoomFortyBreakBar
    assertFalse(bar:IsShown())
    assertEqual(bar.label:GetText(), "Break")
    assertTrue(bar.icon._texCoord ~= nil and bar.fill._barTex ~= nil)

    local realCue, cues, clock = MRF.Audio.PlayCue, 0, 500
    MRF.Audio.PlayCue = function() cues = cues + 1 end
    _G.GetTime = function() return clock end
    for _, on in ipairs({ true, false }) do
      MRF.Profile.SetOverride("core.breakBar", on)
      MRF.EncounterBus.StartBreak(60, "Officer-Area52")
      clock = clock + 61
      MRF.Break.Tick(clock)
      assertEqual(cues, 1, "only the break with the bar on speaks")
    end
    MRF.Audio.PlayCue = realCue
    _G.GetTime = nil
    MRF.Profile.ResetActiveProfileOverrides()
  end)

  test("Q1: a server-outdated stub explains itself in the note and the sync pill", function()
    _G.RoomForty_Data = { schemaVersion = 1, status = "serverUnsupported" }
    assertEqual(MRF.GetDataSummary().status, "serverUnsupported")
    assertEqual(MRF.GetDataSummary().planCount, 0)
    MRem.Engine.LoadDefaultPreview()
    assertTrue(string.find(MRem.Display.GetNoteAnchor().header:GetText(), "Server outdated, tell an officer", 1, true) ~= nil)
    _G.RoomForty_Data = nil
  end)

  test("QoL Mocked IsWoW: Settings text EditBox, /tk qol test banner, and Preview toggle", function()
    MRF.Profile.ResetActiveProfileOverrides()
    MRF.Settings.Open("invites")
    local sf = _G.RoomFortySettingsFrame
    local kwRow
    for i = 1, #(sf.rowPool or {}) do
      local row = sf.rowPool[i]
      if row:IsShown() and row.label:GetText() == "Words that count" then kwRow = row end
    end
    assertTrue(kwRow ~= nil and kwRow.textInput:IsShown(), "the words that count should be shown")
    assertEqual(kwRow.textInput:GetText(), "inv")
    kwRow.textInput:SetFocus()
    kwRow.textInput:SetText("unsaved, junk")
    kwRow.textInput:Fire("OnEscapePressed")
    assertEqual(kwRow.textInput:GetText(), "inv")
    assertFalse(kwRow.textInput:HasFocus())
    assertEqual(MRF.Profile.Get("qol.inviteKeywords"), "inv")
    kwRow.textInput:SetFocus()
    kwRow.textInput:SetText("  inv, summon  ")
    kwRow.textInput:Fire("OnEnterPressed")
    assertEqual(MRF.Profile.Get("qol.inviteKeywords"), "inv, summon")
    assertFalse(kwRow.textInput:HasFocus())

    local timerAfter, pendingHide = _G.C_Timer.After, nil
    _G.C_Timer.After = function(_, fn) pendingHide = fn end
    _G.SlashCmdList.ROOMFORTY("qol test")
    local banner = _G.RoomFortyQoLNoticeBanner
    assertTrue(banner ~= nil and banner:IsShown(), "/tk qol test should display RoomFortyQoLNoticeBanner")
    assertTrue(MRF.Mover.GetAnchorEntry("qolNotice") ~= nil, "qolNotice anchor must be registered")
    assertTrue(string.find(banner.text:GetText(), "Silvermoon Parade", 1, true) ~= nil)
    if pendingHide then pendingHide() end
    assertFalse(banner:IsShown())
    _G.C_Timer.After = timerAfter

    banner:Show()
    MRF.Preview.Enter()
    assertFalse(banner:IsShown(), "Preview draws its own notice sample, not the live banner")
    local sample = MRF.Preview.GetAnchorFrame("notice")
    assertTrue(sample ~= nil and sample:IsShown(), "the notice is a Preview group")
    assertTrue(string.find(sample.samples[1].text:GetText(), "Silvermoon Parade", 1, true) ~= nil)
    MRF.Preview.Exit(false)
    assertFalse(sample:IsShown())
    MRF.Profile.ResetActiveProfileOverrides()
  end)

  -- ---- 6.1b part b: the /tk timeline window ----------------------------------
  do
    local Window, Canvas, E = MRem.TimelineWindow, MRem.TimelineCanvas, MRem.Engine
    local TM = MRem.TimelineModel

    local function near(a, b, msg)
      assertTrue(a and math.abs(a - b) < 1e-6, string.format("%s: expected %s, got %s", msg or "value", b, tostring(a)))
    end

    local function setUp(data)
      Window.Close()
      _G.RoomFortyDB = nil
      MRF.Profile.Init()
      _G.RoomForty_Data = data
      local state = Window.GetState()
      state.encounterId, state.difficultyId, state.view, state.scrollY = nil, 16, nil, 0
      state.collapsed, state.showHidden = { others = true }, false
      local runtime = E.GetRuntime()
      runtime.encounterId, runtime.difficultyId, runtime.testMode = nil, nil, false
      MRF.EncounterBus.GetState().inEncounter = false
    end

    local function raid()
      return {
        week = "2026-12-15",
        plans = {
          { encounterId = 3420, difficultyId = 16, week = "2026-12-15", planRev = 5,
            rows = { r1 = { name = "Tester", realm = "Area 52", key = "tester-area52", class = "PALADIN" } },
            cds = { c1 = { row = "r1", spellId = 31821, t = 20, timer = "pull", note = "Aura Mastery" } },
            notes = {} },
          { encounterId = 3421, difficultyId = 15, week = "2026-12-15", planRev = 1, bossName = "Named By Plan",
            rows = {}, cds = {}, notes = {} },
        },
        bossTimelines = {
          ["3420-16"] = {
            duration = 330,
            phases = { { n = 1, t = 0, label = "P1" }, { n = 2, t = 120, label = "Intermission" } },
            abilities = { [444001] = { name = "Void Eruption", kind = "raid" } },
            casts = { { 15, 444001, 1 }, { 18, 444001 }, { 60, 444001 } },
          },
        },
      }
    end

    -- 30 raiders' cooldowns and 2000 boss casts.
    local function bigRaid()
      local data = raid()
      local rows, cds, casts, abilities = data.plans[1].rows, data.plans[1].cds, {}, {}
      for i = 1, 30 do
        local name = "Raider" .. i
        rows["x" .. i] = { name = name, realm = "Area 52", key = string.lower(name) .. "-area52", class = "PRIEST" }
        for j = 1, 8 do
          cds["x" .. i .. "-" .. j] = { row = "x" .. i, spellId = 62618, t = j * 40, timer = "pull" }
        end
      end
      for i = 1, 2000 do casts[i] = { i * 0.165, 444001 + (i % 8) } end
      data.bossTimelines["3420-16"].casts, data.bossTimelines["3420-16"].abilities = casts, abilities
      return data
    end

    local function mineOf(entry)
      local _, ui = Window.GetState()
      for _, line in ipairs(ui.model.mine) do
        if line.id == entry then return line end
      end
    end

    local tier, tierCalls
    local function stubJournal()
      tier, tierCalls = 2, 0
      _G.EJ_GetNumTiers = function() return 3 end
      _G.EJ_GetCurrentTier = function() return tier end
      _G.EJ_SelectTier = function(t) tier, tierCalls = t, tierCalls + 1 end
      _G.EJ_GetInstanceByIndex = function(i, isRaid) if i == 1 and isRaid then return 1000 end end
      _G.EJ_GetEncounterInfoByIndex = function(j, instanceId)
        local bosses = tier == 3 and instanceId == 1000 and { { "Journal Boss", 3499 }, { "Journal Second", 3420 } } or {}
        if bosses[j] then return bosses[j][1], "", 1, 1, "", instanceId, bosses[j][2], 5 end
      end
    end

    test("6.1b window: nothing is built before the first open, and it won't open in combat", function()
      setUp(raid())
      assertEqual(timelineFramesAtLoad, 0)
      local _, ui = Window.GetState()
      assertEqual(ui, nil)
      _G.InCombatLockdown = function() return true end
      _G.SlashCmdList.ROOMFORTY("timeline")
      _G.InCombatLockdown = function() return false end
      _G.IsEncounterInProgress = function() return true end
      assertFalse(Window.Open())
      _G.IsEncounterInProgress = nil
      MRF.EncounterBus.GetState().inEncounter = true
      assertFalse(Window.Open())
      MRF.EncounterBus.GetState().inEncounter = false
      MRF.FireCallback("PLAN_UPDATED", 3420, 16)
      assertEqual(_G.RoomFortyTimelineFrame, nil)
      assertEqual(select(2, Window.GetState()), nil)
    end)

    test("6.1b window: a journal that breaks halfway still gets its tier back", function()
      setUp(raid())
      stubJournal()
      local walked = 0
      _G.EJ_GetEncounterInfoByIndex = function() walked = walked + 1; error("journal broke") end
      assertTrue(Window.Open(3420, 16))
      assertEqual(walked, 1)
      assertEqual(tierCalls, 2)
      assertEqual(tier, 2)
      Window.Close()
    end)

    test("6.1b window: bosses are planned, then your own, then the journal's, named by plan or journal", function()
      setUp(raid())
      _G.RoomFortyDB.personalReminders = { ["3400-14"] = { custom = {
        { id = "own:1:1", kind = "reminder", source = "added", at = 1, baseRev = 0, t = 5, text = "Mine" },
      } } }
      assertEqual(Window.BossName(3499), "Boss 3499", "no journal")
      stubJournal()
      _G.EncounterJournal = { IsShown = function() return true end }
      _G.SlashCmdList.ROOMFORTY("timeline")
      assertTrue(Window.IsOpen())
      assertEqual(tierCalls, 0, "an open journal is left alone")
      Window.Close()
      _G.EncounterJournal = nil
      Window.Open()
      assertEqual(tierCalls, 2)
      assertEqual(tier, 2, "the selected tier is put back")

      local ids = {}
      for _, boss in ipairs(Window.Bosses()) do ids[#ids + 1] = boss.encounterId end
      assertEqual(table.concat(ids, ","), "3420,3421,3400,3499")
      local state, ui = Window.GetState()
      local labels = {}
      for _, option in ipairs(ui.bossDrop._options) do labels[#labels + 1] = option[2] end
      assertEqual(table.concat(labels, ", "), "Journal Second, Named By Plan, Boss 3400 (your lines), Journal Boss (no plan), "
        .. "Practice fight (test plan)")
      assertEqual(state.encounterId, 3420, "the first planned boss")
      assertEqual(state.difficultyId, 16)
      assertEqual(ui.frame.subtitleText:GetText(), "Synced plan")

      Window.SetBoss(3421)
      assertEqual(state.difficultyId, 15, "the difficulty that has a plan")
      Window.SetBoss(3400)
      assertEqual(state.difficultyId, 14, "else the one with your lines")
      ui.diffDrop:SetValue(16)
      assertEqual(state.difficultyId, 16)
      Window.Close()
      Window.Open()
      assertEqual(state.difficultyId, 16, "a picked difficulty is kept, plan or not")

      setUp(raid())
      local runtime = E.GetRuntime()
      runtime.encounterId, runtime.difficultyId = 3421, 15
      Window.Open()
      assertEqual(state.encounterId, 3421, "the boss the engine has loaded")
      assertEqual(state.difficultyId, 15)
    end)

    test("6.1b window: looking around never changes what the engine has loaded", function()
      setUp(raid())
      E.LoadBoss(3420, 16, nil, true)
      local function snapshot()
        local r = E.GetRuntime()
        return { r.encounterId, r.difficultyId, r.plan, r.planSource, r.timeline, r.reminders, r.allLines, r.bossExplicit }
      end
      local before = snapshot()
      local realLoad, loads = E.LoadBoss, 0
      E.LoadBoss = function(...) loads = loads + 1; return realLoad(...) end
      Window.Open()
      for _, boss in ipairs(Window.Bosses()) do
        for difficultyId = 14, 16 do Window.SetBoss(boss.encounterId, difficultyId) end
      end
      _G.SlashCmdList.ROOMFORTY("timeline 3421 15")
      Window.Rebuild()
      E.LoadBoss = realLoad
      assertEqual(loads, 0)
      local after = snapshot()
      for i = 1, 8 do assertEqual(after[i], before[i], "runtime field " .. i) end
      local state = Window.GetState()
      assertEqual(state.encounterId, 3421)
      assertFalse(Window.Command("nonsense"))
      assertEqual(state.encounterId, 3421)
    end)

    test("6.1b window: combat and an encounter close it, and it comes back where it was", function()
      setUp(raid())
      Window.Open(3420, 16)
      local state, ui = Window.GetState()
      ui.zoomInBtn:Fire("OnClick")
      ui.zoomInBtn:Fire("OnClick")
      local pps, from = state.view.pps, state.view.from
      assertTrue(pps > TM.NewView({ width = Canvas.LANES_W, minT = -20, maxT = 345 }).pps)
      Window.Rebuild()
      assertEqual(state.view.pps, pps)
      near(state.view.from, from)
      for _, event in ipairs({ "PLAYER_REGEN_DISABLED", "ENCOUNTER_START" }) do
        assertTrue(ui.frame._events[event])
        ui.frame:Fire("OnEvent", event)
        assertFalse(Window.IsOpen(), event)
        assertTrue(Window.Open())
        assertEqual(state.view.pps, pps)
        near(state.view.from, from)
        assertEqual(state.encounterId, 3420)
      end
      assertTrue(pressEscape())
      assertFalse(Window.IsOpen(), "Escape")
    end)

    test("6.1b window: it redraws for new plan data, your own lines and a spec change, keeping the view", function()
      local data = raid()
      setUp(data)
      Window.Open(3420, 16)
      local state, ui = Window.GetState()
      assertEqual(#ui.model.mine, 1)
      data.plans[1].cds.c2 = { row = "r1", spellId = 642, t = -40, timer = "pull", note = "Early" }
      MRF.FireCallback("PLAN_UPDATED", 3420, 16)
      assertEqual(#ui.model.mine, 2)
      assertEqual(mineOf("cd:c2").prePull, true)
      near(state.view.from, -45, "a fitted view stays fitted")

      TM.ZoomAt(state.view, 400, 4)
      local pps = state.view.pps
      _G.RoomFortyDB.personalReminders = { ["3420-16"] = { custom = {
        { id = "own:1:1", kind = "reminder", source = "added", at = 1, baseRev = 0, t = 5, text = "Mine" },
      } } }
      MRF.FireCallback("PERSONAL_CMD", "")
      assertEqual(#ui.model.own, 1)
      assertEqual(state.view.pps, pps)
      local model = ui.model
      ui.frame:Fire("OnEvent", "GROUP_ROSTER_UPDATE")
      assertEqual(ui.model, model, "nothing about you changed")
      _G.UnitName = function() return "Otherpal", "Area52" end
      ui.frame:Fire("OnEvent", "GROUP_ROSTER_UPDATE")
      _G.UnitName = function() return "Tester", "Area52" end
      assertEqual(#ui.model.mine, 0)
      ui.frame:Fire("OnEvent", "ACTIVE_PLAYER_SPECIALIZATION_CHANGED")
      assertEqual(#ui.model.mine, 2)
    end)

    test("6.1b window: what is missing is said in plain words", function()
      local _, ui
      local function open(data, encounterId, difficultyId)
        setUp(data)
        Window.Open(encounterId, difficultyId)
        _, ui = Window.GetState()
        return ui.stateCode
      end
      assertEqual(open(nil, 3420, 16), "noData")
      assertTrue(string.find(ui.empty:GetText(), "Not synced", 1, true) == nil)
      assertTrue(string.find(ui.empty:GetText(), "No synced data", 1, true) ~= nil)
      assertEqual(open({ status = "serverUnsupported" }, 3420, 16), "serverOld")
      assertEqual(open(raid(), 3499, 16), "noPlan")
      assertEqual(#ui.layout.rows, 0)
      assertTrue(string.find(ui.empty:GetText(), "No plan", 1, true) ~= nil)
      assertEqual(open(raid(), 3421, 15), "noTimeline")
      assertEqual(ui.empty:GetText(), "")
      assertTrue(string.find(ui.status:GetText(), "timeline", 1, true) ~= nil)
      assertEqual(open(raid(), 3420, 16), nil)
      assertEqual(ui.status:GetText(), "")

      -- Your own lines still show with no plan, on a plain ruler.
      setUp(raid())
      _G.RoomFortyDB.personalReminders = { ["3499-16"] = { custom = {
        { id = "own:1:1", kind = "reminder", source = "added", at = 1, baseRev = 0, t = 5, text = "Mine" },
      } } }
      Window.Open(3499, 16)
      _, ui = Window.GetState()
      assertEqual(ui.stateCode, "noPlan")
      assertEqual(#ui.layout.rows, 3)
      assertTrue(ui.marks > 10)
    end)

    test("6.1b window: wheel zooms at the pointer, right-drag pans, headers fold, hover explains", function()
      setUp(bigRaid())
      Window.Open(3420, 16)
      local state, ui = Window.GetState()
      local mouse, at = ui.mouse, { 0, 0 }
      local realTooltip, said = _G.GameTooltip, {}
      _G.GameTooltip = {
        SetOwner = function() said = {} end, AddLine = function(_, text) said[#said + 1] = text end,
        Show = function() end, Hide = function() said = {} end,
        IsOwned = function() return true end,
      }
      _G.GetCursorPosition = function() return at[1], at[2] end
      local function pointAt(x, y)
        at[1], at[2] = mouse:GetLeft() + x, mouse:GetTop() - y
      end

      pointAt(Canvas.NAMES_W + 454, 100)
      local under = TM.XToTime(state.view, 454)
      local fitted = state.view.pps
      mouse:Fire("OnMouseWheel", 1)
      assertTrue(state.view.pps > fitted)
      near(TM.XToTime(state.view, 454), under)
      assertEqual(ui.layout.pps, state.view.pps)

      state.collapsed.others = false
      ui.stale = true
      pointAt(20, 100) -- over the names the wheel scrolls
      mouse:Fire("OnMouseWheel", -1)
      assertEqual(state.scrollY, 56)
      _G.IsShiftKeyDown = function() return true end
      pointAt(Canvas.NAMES_W + 100, 100)
      mouse:Fire("OnMouseWheel", -1)
      assertEqual(state.scrollY, 112)
      for _ = 1, 60 do mouse:Fire("OnMouseWheel", -1) end
      assertEqual(state.scrollY, ui.layout.height - Window.VIEW_H, "no further than the last row")
      for _ = 1, 60 do mouse:Fire("OnMouseWheel", 1) end
      assertEqual(state.scrollY, 0)
      _G.IsShiftKeyDown = nil

      pointAt(20, 10) -- the "Boss mechanics" header
      local height = ui.layout.height
      mouse:Fire("OnMouseDown", "LeftButton")
      assertTrue(state.collapsed.boss)
      assertTrue(ui.layout.height < height)
      mouse:Fire("OnMouseDown", "LeftButton")
      assertEqual(ui.layout.height, height)

      _G.IsMouseButtonDown = function() return true end
      pointAt(700, 100)
      local from = state.view.from + 100 / state.view.pps
      state.view.from = from
      mouse:Fire("OnEnter")
      mouse:Fire("OnMouseDown", "RightButton")
      pointAt(750, 100)
      mouse:Fire("OnUpdate")
      near(state.view.from, from - 50 / state.view.pps)
      mouse:Fire("OnMouseUp", "RightButton")
      assertTrue(ui.cursor:IsShown())
      assertTrue(ui.cursorTime:GetText() ~= "")

      TM.Fit(state.view)
      ui.stale = true
      mouse:Fire("OnMouseWheel", 1)
      mouse:Fire("OnUpdate")
      local mine
      for _, row in ipairs(ui.layout.rows) do
        if row.kind == "lines" and row.key == "mine" then mine = row end
      end
      pointAt(Canvas.NAMES_W + TM.TimeToX(state.view, 20) + 5, mine.y - state.scrollY + 10)
      mouse:Fire("OnUpdate")
      assertEqual(said[1], "Aura Mastery")
      assertTrue(string.find(table.concat(said, "\n"), "For: you", 1, true) ~= nil)
      pointAt(Canvas.NAMES_W + 700, 3)
      mouse:Fire("OnUpdate")
      assertEqual(#said, 0, "nothing under the pointer")
      mouse:Fire("OnLeave")
      assertEqual(mouse:GetScript("OnUpdate"), nil, "no work once the pointer is away")
      assertFalse(ui.cursor:IsShown())

      _G.GameTooltip = realTooltip
      _G.GetCursorPosition, _G.IsMouseButtonDown = nil, nil
    end)

    test("6.1b window: 2000 casts and 30 raiders stay cheap to draw, and regions are reused", function()
      setUp(bigRaid())
      Window.Open(3420, 16)
      local state, ui = Window.GetState()
      state.collapsed.others = false
      Window.Rebuild()
      assertTrue(ui.marks < 2500, "fitted: " .. ui.marks)
      TM.ZoomAt(state.view, 0, 1000)
      Window.Rebuild()
      assertEqual(state.view.pps, 40)
      assertTrue(ui.marks < 800, "closest zoom: " .. ui.marks)

      TM.Fit(state.view)
      Window.Rebuild()
      local created = ui.renderer.Created()
      for _ = 1, 10 do Window.Rebuild() end
      assertEqual(ui.renderer.Created(), created)

      state.collapsed = { boss = true, mine = true, own = true, others = true }
      Window.Rebuild()
      local shown = 0
      for _, surface in ipairs(ui.renderer.surfaces) do
        for name, pool in pairs(surface.pools) do
          for _, region in ipairs(pool.items) do
            if region:IsShown() then
              shown = shown + 1
            elseif name == "text" then
              assertEqual(region:GetText(), "", "a spare label keeps no text")
            else
              assertEqual(region._tex, nil, "a spare texture keeps no file")
            end
          end
        end
      end
      assertEqual(shown, ui.marks)
      assertEqual(ui.renderer.Created(), created)
      Window.Close()
    end)

    local function regions(surfaceIndex, pool)
      local _, ui = Window.GetState()
      local p, out = ui.renderer.surfaces[surfaceIndex].pools[pool], {}
      for _, region in ipairs(p and p.items or {}) do
        if region:IsShown() then out[#out + 1] = region end
      end
      return out
    end
    local NAMES, LANES, RULER = 1, 2, 3
    local function regionAt(surfaceIndex, pool, x, y)
      for _, region in ipairs(regions(surfaceIndex, pool)) do
        local point = region._points[1]
        if math.abs(point.x - x) < 1e-6 and math.abs(point.y + y) < 1e-6 then return region end
      end
      error(string.format("no %s at %s, %s", pool, x, y))
    end

    test("6.1c window: what a cast lasts is a lighter bar after it, its ticks only zoomed in", function()
      local data = bigRaid()
      local ticks = { 21, 22, 23, 24, 25, 26 }
      data.bossTimelines["3420-16"].casts = {
        { 18, 444001, 1 }, { 20, 444001, 0, { e = 26, ticks = ticks } }, { 40, 444001, 0, { e = 43 } }, { 60, 444001 },
      }
      data.bossTimelines["3420-16"].abilities = { [444001] = { name = "Void Eruption", kind = "raid" } }
      setUp(data)
      Window.Open(3420, 16)
      local state, ui = Window.GetState()
      state.view.pps, state.view.from, state.scrollY = 10, 10, 0
      Window.Rebuild()
      local y
      for _, row in ipairs(ui.layout.rows) do
        if row.kind == "ability" then y = row.y + 6 end
      end
      local cast, rest = regionAt(LANES, "bar", 80, y), regionAt(LANES, "bar", 100, y)
      assertEqual(cast._w, 20)
      assertEqual(rest._w, 60)
      assertTrue(rest._alpha < cast._alpha / 2, "lighter than the cast")
      -- No cast time: a mark where it lands, the rest behind it.
      assertEqual(regionAt(LANES, "bar", 300, y)._w, 2)
      assertEqual(regionAt(LANES, "bar", 302, y)._w, 28)
      assertEqual(regionAt(LANES, "bar", 500, y)._w, 2)
      assertEqual(#regions(LANES, "bar"), 5, "a hit has nothing behind it")
      assertEqual(#regions(LANES, "hit"), 6)
      for _, t in ipairs(ticks) do regionAt(LANES, "hit", (t - 10) * 10, y) end

      -- Ticks 5 px apart are a smear: the bar alone. And only the ones in view.
      state.view.pps = 5
      Window.Rebuild()
      assertEqual(#regions(LANES, "hit"), 0)
      assertEqual(#regions(LANES, "bar"), 5)
      state.view.pps, state.view.from = 40, 23.5
      Window.Rebuild()
      assertEqual(#regions(LANES, "hit"), 3)
      Window.Close()
    end)

    test("6.1b window: zoomed, panned and scrolled, everything lands where the maths says", function()
      local data = bigRaid()
      data.bossTimelines["3420-16"].casts = { { 15, 444001, 1 }, { 18, 444001 }, { 130, 444001 } }
      data.bossTimelines["3420-16"].abilities = { [444001] = { name = "Void Eruption", kind = "raid" } }
      setUp(data)
      Window.Open(3420, 16)
      local state, ui = Window.GetState()
      state.collapsed.others = false
      state.view.pps, state.view.from, state.scrollY = 10, 100, 30
      Window.Rebuild()
      assertEqual(state.view.pps, 10)
      near(state.view.from, 100)
      assertEqual(state.scrollY, 30)

      local ability, lane
      for _, row in ipairs(ui.layout.rows) do
        if row.kind == "ability" then ability = row end
        if row.kind == "lines" and row.key == "others" and not lane then lane = row end
      end
      local bar = regionAt(LANES, "bar", 300, ability.y + 6 - 30)
      assertEqual(bar._h, 16)
      regionAt(LANES, "chipEdge", 600, lane.y + 3 - 30)
      regionAt(LANES, "tail", 600, lane.y + 6 - 30)
      regionAt(LANES, "phaseLine", 199, 0)
      regionAt(RULER, "badge", 200, 3)
      local band = regionAt(LANES, "band", 200, 0)
      assertEqual(band._w, 708)
      assertEqual(band._h, Window.VIEW_H)

      state.view.from = -10
      Window.Rebuild()
      local prePull = regionAt(LANES, "band", 0, 0)
      assertEqual(prePull._w, 100)
      regionAt(LANES, "phaseLine", 100, 0) -- the pull

      -- Zoomed in on an early line, the shade still starts at the left edge.
      _G.RoomFortyDB.personalReminders = { ["3420-16"] = { custom = {
        { id = "own:1:1", kind = "reminder", source = "added", at = 1, baseRev = 0, t = -30, text = "Early" },
      } } }
      state.view.pps, state.view.from = 40, -30
      Window.Rebuild()
      near(state.view.from, -30)
      prePull = regionAt(LANES, "band", 0, 0)
      assertEqual(prePull._w, 908)
    end)

    test("6.1b window: with no boss it stays empty, also when an untagged paste is waiting (#312 A2)", function()
      setUp(nil)
      _G.RoomFortyDB.personalReminders = { ["0-16"] = { custom = {
        { id = "paste:1:1", kind = "reminder", source = "paste", at = 1, baseRev = 0, t = 5, text = "Pasted" },
      } } }
      Window.Command("0")
      assertFalse(Window.IsOpen(), "0 is no boss")
      local bosses = Window.Bosses
      Window.Bosses = function() return {} end -- nothing in the journal either
      Window.Open(0)
      Window.Bosses = bosses
      local state, ui = Window.GetState()
      assertEqual(state.encounterId, nil)
      Window.SetBoss(0)
      assertEqual(state.encounterId, nil)
      assertEqual(#ui.model.own + #ui.model.mine + #ui.model.others, 0)
      assertEqual(#ui.layout.rows, 0)
      assertTrue(ui.model.bossKey ~= "0-16")
      Window.SetBoss(nil, 15)
      assertEqual(state.difficultyId, 15, "the list and the window agree")
    end)

    test("6.1b window: a reused region carries nothing over from the draw before", function()
      setUp(raid())
      local function own(id, t, more)
        local e = { id = id, kind = "reminder", source = "added", at = 1, baseRev = 0, t = t, timer = "pull", spellId = 31821, text = id }
        for k, v in pairs(more or {}) do e[k] = v end
        return e
      end
      _G.RoomFortyDB.personalReminders = {
        ["3499-16"] = { custom = {
          own("own:1:1", 5, { muted = true }), own("own:1:2", 50), own("own:1:3", 250, { hidden = true }),
        } },
        ["0-16"] = { custom = { own("paste:1:1", 300, { source = "paste", edited = true }) } },
      }
      Window.Open(3499, 16)
      local state, ui = Window.GetState()
      state.showHidden = true
      Window.Rebuild()
      local function count(pool, test)
        local n = 0
        for _, region in ipairs(regions(LANES, pool)) do
          if test(region) then n = n + 1 end
        end
        return n
      end
      local function redTail(r) return math.abs(r._colorTex[1] - 248 / 255) < 1e-6 end
      assertEqual(count("icon", function(r) return r._desaturated end), 1)
      assertTrue(count("icon", function(r) return r._alpha < 1 end) >= 2, "muted and hidden")
      assertEqual(count("strip", function() return true end), 2, "edited and shared")
      assertTrue(count("tail", redTail) > 0, "used again too soon")
      local created = ui.renderer.Created()

      _G.RoomFortyDB.personalReminders = { ["3499-16"] = { custom = {
        own("own:2:1", 5), own("own:2:2", 200), own("own:2:3", 400), own("own:2:4", 600),
      } } }
      state.showHidden = false
      MRF.FireCallback("PERSONAL_CMD", "")
      assertEqual(#regions(LANES, "icon"), 4)
      assertEqual(count("icon", function(r) return r._desaturated ~= false or r._alpha ~= 1 end), 0)
      assertEqual(count("chipEdge", function(r) return r._alpha ~= 1 end), 0)
      assertEqual(#regions(LANES, "strip"), 0)
      assertEqual(count("tail", redTail), 0)
      assertEqual(count("tail", function(r) return math.abs(r._colorTex[4] - 0.11) > 1e-6 or r._alpha ~= 1 end), 0)
      assertEqual(ui.renderer.Created(), created)
    end)

    test("6.1b window: another boss or difficulty starts fitted and at the top", function()
      setUp(bigRaid())
      Window.Open(3420, 16)
      local state = Window.GetState()
      for _, switch in ipairs({ { 3421, 15 }, { 3420, 16 }, { 3420, 14 } }) do
        state.view.pps, state.view.from, state.scrollY = 12, 80, 30
        state.collapsed.others = false
        Window.SetBoss(switch[1], switch[2])
        assertTrue(state.view.pps ~= 12, "view reset")
        near(state.view.from, state.view.minT)
        assertEqual(state.scrollY, 0)
      end
    end)

    test("6.1b window: LFR can be picked, and is the last resort for a new boss", function()
      local data = raid()
      data.plans[3] = { encounterId = 3422, difficultyId = 17, week = "2026-12-15", planRev = 1, rows = {}, cds = {}, notes = {} }
      data.plans[4] = { encounterId = 3423, difficultyId = 17, week = "2026-12-15", planRev = 1, rows = {}, cds = {}, notes = {} }
      data.plans[5] = { encounterId = 3423, difficultyId = 14, week = "2026-12-15", planRev = 1, rows = {}, cds = {}, notes = {} }
      setUp(data)
      Window.Open(3420, 16)
      local state, ui = Window.GetState()
      assertEqual(ui.diffDrop._options[1][2], "LFR")
      Window.SetBoss(3422)
      assertEqual(state.difficultyId, 17)
      Window.SetBoss(3420, 16)
      Window.SetBoss(3423)
      assertEqual(state.difficultyId, 14, "a harder plan first")
      assertTrue(Window.Command("3420 17"))
      assertEqual(state.difficultyId, 17)
    end)

    test("6.1b window: right-drag keeps going outside and ends when released there; the pointer is scaled", function()
      setUp(bigRaid())
      Window.Open(3420, 16)
      local state, ui = Window.GetState()
      local mouse, at, held = ui.mouse, { 0, 0 }, true
      _G.GetCursorPosition = function() return at[1], at[2] end
      _G.IsMouseButtonDown = function() return held end
      local function pointAt(x, y, scale)
        at[1], at[2] = (mouse:GetLeft() + x) * (scale or 1), (mouse:GetTop() - y) * (scale or 1)
      end

      mouse:SetScale(0.5)
      pointAt(Canvas.NAMES_W + 454, 100, 0.5)
      local under, fitted = TM.XToTime(state.view, 454), state.view.pps
      mouse:Fire("OnMouseWheel", 1)
      assertTrue(state.view.pps > fitted, "over the lanes, so it zooms")
      near(TM.XToTime(state.view, 454), under)
      mouse:SetScale(1)

      pointAt(700, 100)
      state.view.pps, state.view.from = 10, 60
      mouse:Fire("OnEnter")
      mouse:Fire("OnMouseDown", "RightButton")
      mouse:Fire("OnLeave")
      assertTrue(mouse:GetScript("OnUpdate") ~= nil, "still dragging")
      pointAt(-200, -50)
      mouse:Fire("OnUpdate")
      local dragged = state.view.from
      assertTrue(dragged > 60)
      held = false
      pointAt(400, 100)
      mouse:Fire("OnUpdate")
      near(state.view.from, dragged, "released: no more panning")
      assertEqual(mouse:GetScript("OnUpdate"), nil)
      _G.GetCursorPosition, _G.IsMouseButtonDown = nil, nil
    end)

    test("6.1b window: clearing pushed or pasted notes redraws, and it listens for what changes you", function()
      setUp(raid())
      Window.Open(3420, 16)
      local _, ui = Window.GetState()
      for _, event in ipairs({ "PLAYER_REGEN_DISABLED", "ENCOUNTER_START", "GROUP_ROSTER_UPDATE",
        "ACTIVE_PLAYER_SPECIALIZATION_CHANGED" }) do
        assertTrue(ui.frame._events[event], event)
      end
      for _, event in ipairs({ "CLEAR_LIVE_PUSH", "CLEAR_PASTED_NOTES" }) do
        local model = ui.model
        MRF.FireCallback(event, "")
        assertTrue(ui.model ~= model, event)
      end
    end)

    test("6.1b window: it comes to the front, stops a header drag on close, and leaves others' tooltips", function()
      setUp(raid())
      Window.Open(3420, 16)
      local _, ui = Window.GetState()
      assertTrue(ui.frame._toplevel)
      local raised = ui.frame._raised or 0
      assertTrue(raised > 0)
      ui.frame.header:Fire("OnDragStart")
      assertTrue(ui.frame._moving)
      Window.Close()
      assertFalse(ui.frame._moving)

      Window.Open()
      local realTooltip, hidden, owner = _G.GameTooltip, 0, nil
      _G.GameTooltip = {
        SetOwner = function(_, o) owner = o end, AddLine = function() end, Show = function() end,
        Hide = function() hidden = hidden + 1 end, IsOwned = function(_, o) return owner == o end,
      }
      owner = ui.frame -- someone else's
      ui.mouse:Fire("OnEnter")
      ui.mouse:Fire("OnLeave")
      assertEqual(hidden, 0)
      owner = ui.mouse
      ui.mouse:Fire("OnLeave")
      assertEqual(hidden, 1)
      _G.GameTooltip = realTooltip
    end)

    -- Drag the corner until the window is `w` by `h`, as the game does it.
    local function resize(ui, w, h)
      ui.grip:Fire("OnMouseDown", "LeftButton")
      assertEqual(ui.frame._sizing, "BOTTOMRIGHT")
      ui.frame:SetSize(w, h)
      ui.frame:Fire("OnSizeChanged", w, h)
      ui.grip:Fire("OnMouseUp", "LeftButton")
    end

    test("timeline: dragging the corner resizes every part, and the size is kept", function()
      setUp(bigRaid())
      Window.Open(3420, 16)
      local state, ui = Window.GetState()
      local w = MRem.TimelineEdit.Frames()
      assertEqual(ui.frame:GetWidth() .. "x" .. ui.frame:GetHeight(), "1160x660")
      assertEqual(state.view.width, Canvas.LANES_W)
      assertEqual(ui.viewH, Window.VIEW_H)
      assertEqual(table.concat(ui.frame._bounds, ","), "1066,500," .. ui.maxW .. "," .. ui.maxH)
      state.collapsed = { others = false }
      Window.Rebuild()
      state.scrollY = 99999
      Window.Rebuild()
      assertTrue(state.scrollY > 0)
      resize(ui, 1360, 760)
      assertEqual(state.view.width, Canvas.LANES_W + 200)
      near(state.view.pps, state.view.width / (state.view.maxT - state.view.minT), "a fitted view fills the new width")
      assertEqual(ui.viewH, Window.VIEW_H + 100)
      assertEqual(state.scrollY, ui.layout.height - ui.viewH, "no gap under the last row")
      local p = ui.parts
      assertEqual(p.lanesClip:GetWidth() .. "x" .. p.lanesClip:GetHeight(), Canvas.LANES_W + 200 .. "x" .. ui.viewH)
      assertEqual(p.namesClip:GetHeight(), ui.viewH)
      assertEqual(p.rulerClip:GetWidth(), Canvas.LANES_W + 200)
      assertEqual(p.ruler:GetWidth(), Canvas.LANES_W + 200)
      assertEqual(p.toolbar:GetWidth(), 1356)
      assertEqual(p.footer:GetWidth(), 1356)
      assertEqual(p.footer._points[1].y, -(760 - 38 - 4 - 36), "the footer stays at the bottom")
      assertEqual(ui.mouse:GetWidth() .. "x" .. ui.mouse:GetHeight(), "1356x" .. ui.viewH)
      assertEqual(ui.cursor:GetHeight(), ui.viewH)
      assertEqual(w.guide:GetHeight(), ui.viewH)
      assertEqual(w.headLine:GetHeight(), ui.viewH)
      assertEqual(w.strip:GetWidth(), 1356 - 216)
      -- Zoomed in, the times on the left stay put.
      ui.zoomInBtn:Fire("OnClick"); ui.zoomInBtn:Fire("OnClick")
      local pps, from = state.view.pps, state.view.from
      resize(ui, 1200, 600)
      near(state.view.pps, pps); near(state.view.from, from)
      -- Kept for the next time, also after a /reload.
      assertEqual(_G.RoomFortyDB.timelineWindow.w .. "x" .. _G.RoomFortyDB.timelineWindow.h, "1200x600")
      Window.Close()
      ui.frame:SetSize(1160, 660)
      Window.Open()
      assertEqual(ui.frame:GetWidth() .. "x" .. ui.frame:GetHeight(), "1200x600")
      assertEqual(ui.viewH, Window.VIEW_H - 60)
      -- A double-click brings the usual size back.
      -- Dragged out of the way, `/tk timeline` brings it back.
      ui.frame.header:Fire("OnDragStart")
      ui.frame:ClearAllPoints(); ui.frame:SetPoint("CENTER", _G.UIParent, "CENTER", 3000, 0)
      ui.frame.header:Fire("OnDragStop")
      Window.Open()
      assertEqual(#ui.frame._points, 1)
      assertEqual(ui.frame._points[1].x, 0)
      ui.grip:Fire("OnDoubleClick")
      assertEqual(ui.frame:GetWidth() .. "x" .. ui.frame:GetHeight(), "1160x660")
      assertEqual(ui.viewH, Window.VIEW_H)
      assertEqual(_G.RoomFortyDB.timelineWindow, nil)
    end)

    test("timeline: a saved size never leaves the screen or gets too small, and closing ends a resize", function()
      setUp(raid())
      Window.Open(3420, 16)
      local _, ui = Window.GetState()
      for _, case in ipairs({ { w = 99999, h = 99999 }, { w = 5, h = 5 }, { w = "x" }, "broken" }) do
        _G.RoomFortyDB.timelineWindow = case
        Window.Close(); Window.Open()
        local w, h = ui.frame:GetWidth(), ui.frame:GetHeight()
        assertTrue(w >= 1066 and w <= ui.maxW and h >= 500 and h <= ui.maxH, w .. "x" .. h)
      end
      assertEqual(table.concat({ Window.MaxSize(1920, 1080, 1) }, "x"), "1881x1036")
      assertEqual(table.concat({ Window.MaxSize(800, 600, 0.5) }, "x"), "1568x1152")
      _G.RoomFortyDB.timelineWindow = nil
      ui.grip:Fire("OnMouseDown", "LeftButton")
      ui.frame:SetSize(1200, 700)
      ui.frame:Fire("OnSizeChanged", 1200, 700)
      ui.frame:Fire("OnEvent", "PLAYER_REGEN_DISABLED")
      assertFalse(Window.IsOpen())
      assertEqual(_G.RoomFortyDB.timelineWindow.w, 1200)
      assertFalse(ui.sizing)
      -- The smallest window still has room for the speed beside Simulate.
      local parts = MRem.TimelineEdit.Frames()
      assertTrue(1066 - 4 - 8 - parts.simBtn:GetWidth() - 4 - parts.speedDrop:GetWidth()
        >= parts.orphanBtn._points[1].x + parts.orphanBtn:GetWidth())
      parts.speedDrop:SetValue(5)
      assertEqual(E.GetSimSpeed(), 5)
      parts.speedDrop:SetValue(1)
      -- The corner's tooltip goes with the window, someone else's doesn't.
      local realTip, owner, hidden = _G.GameTooltip, nil, 0
      _G.GameTooltip = { SetOwner = function(_, o) owner = o end, AddLine = function() end, Show = function() end,
        Hide = function() hidden = hidden + 1 end, IsOwned = function(_, o) return owner == o end }
      ui.grip:Fire("OnEnter"); ui.grip:Fire("OnHide")
      owner = "other"; ui.grip:Fire("OnHide")
      _G.GameTooltip = realTip
      assertEqual(hidden, 1)
      -- The leftover edits' list ends where its button does, inside the smallest window.
      local w = MRem.TimelineEdit.Frames()
      local at, btn = w.orphans._points[1], w.orphanBtn
      assertEqual(at.point .. " " .. at.relPoint, "TOPRIGHT BOTTOMRIGHT")
      assertTrue(at.relTo == btn)
      assertTrue(btn._points[1].x + btn:GetWidth() <= 1066 - 4)
      assertTrue(btn._points[1].x + btn:GetWidth() - w.orphans:GetWidth() >= 0)
    end)

    test("timeline: /tk timeline test shows a made-up fight with every kind of line", function()
      setUp(nil) -- also with nothing synced
      _G.SlashCmdList.ROOMFORTY("timeline test")
      local state, ui = Window.GetState()
      assertTrue(MRem.TimelinePractice.Is(state.encounterId))
      assertEqual(ui.message, nil)
      assertEqual(ui.bossDrop.label:GetText(), "Practice fight (test plan)")
      local styles, clash, moved, hidden = {}, false, false, 0
      for _, line in ipairs(ui.model.mine) do
        styles[line.displayType or "default"] = true
        moved = moved or line.edited == true and not line.hidden
        hidden = hidden + (line.hidden and 1 or 0)
      end
      for _, name in ipairs({ "default", "bar", "icon", "text", "circle", "icontext" }) do
        assertTrue(styles[name], name)
      end
      assertTrue(moved, "one line you moved")
      local castTime, lasts, ticks = 0, 0, 0
      for _, spans in pairs(ui.model._spans) do
        for _, span in ipairs(spans) do
          castTime = math.max(castTime, span.c - span.t)
          if span.e - span.c > lasts then lasts, ticks = span.e - span.c, #span.ticks end
        end
      end
      assertEqual(castTime, 5, "casts with a cast time are bars")
      assertEqual(lasts, 8, "one that lasts after it lands")
      assertEqual(ticks, 8)
      assertEqual(hidden, 1)
      assertEqual(#ui.model.own, 1, "one line of your own")
      assertEqual(#ui.model.orphans, 1, "one edit whose line is gone")
      assertEqual(#ui.model.phases, 3)
      local mine = 0
      for _ in pairs(MRem.TimelinePractice.Get(16).cds) do mine = mine + 1 end
      assertEqual(#ui.model.mine + 3, mine + 9, "the rest are teammates' lines")
      assertEqual(next(_G.RoomFortyDB.personalReminders), nil)
      assertEqual(next(_G.RoomFortyDB.livePush), nil)
      -- Another boss from the list, and back.
      ui.bossDrop:SetValue(3420)
      assertEqual(state.encounterId, 3420)
      ui.bossDrop:SetValue(MRem.TimelinePractice.ENCOUNTER_ID)
      assertEqual(#ui.model.own, 1, "its lines are not added twice")
      for _, boss in ipairs(Window.Bosses()) do
        assertFalse(MRem.TimelinePractice.Is(boss.encounterId), "never the boss it opens on by itself")
      end
      for id = 14, 17 do
        Window.SetBoss(MRem.TimelinePractice.ENCOUNTER_ID, id)
        assertEqual(#ui.model.own, 1)
      end
    end)

    test("timeline: without its file (a /reload instead of a restart) the test fight says so", function()
      setUp(raid())
      local real, printed, realPrint = MRem.TimelinePractice, nil, MRF.Print
      MRem.TimelinePractice, MRF.Print = nil, function(msg) printed = msg end
      local ok, err = pcall(function()
        assertFalse(Window.Command("test"))
        assertTrue(string.find(printed, "restart WoW", 1, true) ~= nil)
        assertTrue(Window.Open(3420, 16))
        assertTrue(E.StartSimulation(3420, 16, 0))
        E.CancelTest()
      end)
      MRem.TimelinePractice, MRF.Print = real, realPrint
      if not ok then error(err, 0) end
    end)

    test("6.1b window: it shrinks to fit a small screen", function()
      assertEqual(Window.FitScale(1920, 1080), 1)
      near(Window.FitScale(1024, 768), 1024 * 0.96 / 1160)
      near(Window.FitScale(2560, 600), 600 * 0.94 / 660)
    end)

    Window.Close()
    _G.EJ_GetNumTiers, _G.EJ_GetCurrentTier, _G.EJ_SelectTier = nil, nil, nil
    _G.EJ_GetInstanceByIndex, _G.EJ_GetEncounterInfoByIndex = nil, nil
  end

  -- ---- 6.1b part b2: Simulate ------------------------------------------------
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
        { "unlock", function() MRF.FireCallback("MOVER_UNLOCKED") end },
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
          if kind == "PLAN_PUSH" then sent[#sent + 1] = payload.encounterId end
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
        assertEqual(table.concat(sent, ","), "3421", order)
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
        if kind == "PLAN_PUSH" then sent[#sent + 1] = payload.encounterId end
        return 1, 1, 10
      end
      _G.RoomForty_Data.plans[2].planRev = 30
      E.LoadBoss(3421, 16, nil, true)
      E.RunLiveTest(clock)
      cleared = 0
      readyCheck("push first")
      assertFalse(E.IsTestRunning())
      assertEqual(cleared, 1)
      assertEqual(table.concat(sent, ","), "3421", "pushed once, the loaded boss")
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

    test("6.1b review C6: Simulate leaves Preview and Unlock, and the ticker calls Tick", function()
      setUp()
      MRF.Preview.Enter()
      clock = P + 8
      assertTrue(E.StartSimulation(3420, 16, 8))
      assertFalse(MRF.Preview.IsActive())
      E.CancelTest()
      MRF.Mover.Unlock()
      assertTrue(E.StartSimulation(3420, 16, 8))
      assertFalse(MRF.Mover.IsUnlocked())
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

  -- ---- 6.1b part b2: editing in the window -----------------------------------
  do
    local Window, Edit, Canvas, E = MRem.TimelineWindow, MRem.TimelineEdit, MRem.TimelineCanvas, MRem.Engine
    local TM, PM = MRem.TimelineModel, MRem.PlanMerge
    local realWrites, realReload = {}, E.Reload
    local writes, reloads = 0, 0
    local at, held, ctrl, shift, focus = { 0, 0 }, false, false, false, nil

    local function near(a, b)
      assertTrue(a and math.abs(a - b) < 1e-6, string.format("expected %s, got %s", b, tostring(a)))
    end

    local function data()
      return {
        week = "2026-12-15",
        plans = {
          { encounterId = 3420, difficultyId = 16, week = "2026-12-15", planRev = 5,
            rows = {
              r1 = { name = "Tester", realm = "Area 52", key = "tester-area52", class = "PALADIN" },
              r2 = { name = "Mate", realm = "Area 52", key = "mate-area52", class = "PRIEST" },
            },
            cds = {
              a = { row = "r1", spellId = 31821, t = 40, timer = "pull", note = "Alpha" },
              b = { row = "r1", spellId = 642, t = 200, timer = "pull", note = "Bravo" },
              m = { row = "r2", spellId = 62618, t = 90, timer = "pull", note = "Theirs" },
            },
            notes = {} },
          { encounterId = 3421, difficultyId = 16, week = "2026-12-15", planRev = 1,
            rows = {}, cds = {}, notes = {} },
        },
        bossTimelines = {
          ["3420-16"] = { duration = 330, casts = { { 100, 444001, 1 } },
            abilities = { [444001] = { name = "Void Eruption", kind = "raid" } },
            phases = { { n = 1, t = 0, label = "P1" } } },
        },
      }
    end

    local function open()
      Window.Close()
      E.CancelTest()
      E.StopSession()
      MRF.EncounterBus.ResetForTests()
      _G.RoomFortyDB = nil
      MRF.Profile.Init()
      _G.RoomForty_Data = data()
      local runtime = E.GetRuntime()
      runtime.encounterId, runtime.difficultyId, runtime.testMode = nil, nil, false
      at, held, ctrl, shift, focus = { 0, 0 }, false, false, false, nil
      assertTrue(Window.Open(3420, 16))
      local state, ui = Window.GetState()
      state.showHidden, state.collapsed = false, { others = false }
      TM.Fit(state.view)
      local history = Edit.History()
      history.undo, history.redo = {}, {}
      Window.Rebuild()
      writes, reloads = 0, 0
      return state, ui
    end

    local function line(id)
      local _, ui = Window.GetState()
      for _, list in ipairs({ ui.model.mine, ui.model.own, ui.model.others }) do
        for _, entry in ipairs(list) do
          if entry.id == id then return entry end
        end
      end
    end

    local function pointAt(x, y)
      local _, ui = Window.GetState()
      at[1], at[2] = ui.mouse:GetLeft() + x, ui.mouse:GetTop() - y
    end

    -- The pointer on a line's chip.
    local function chipAt(id)
      local state, ui = Window.GetState()
      for _, row in ipairs(ui.layout.rows) do
        for k, items in ipairs(row.subs or {}) do
          for _, item in ipairs(items) do
            if item.line and item.line.id == id then
              return Canvas.NAMES_W + item.x - state.view.from * state.view.pps + 4,
                row.y - state.scrollY + (k - 1) * Canvas.ROW_H + 10
            end
          end
        end
      end
      error("no chip for " .. id)
    end

    local function fire(event, button)
      local _, ui = Window.GetState()
      ui.mouse:Fire(event, button)
    end

    local function frame(elapsed)
      local _, ui = Window.GetState()
      ui.mouse:Fire("OnUpdate", elapsed or 0.02)
    end

    local function click(id)
      pointAt(chipAt(id))
      held = true
      fire("OnMouseDown", "LeftButton")
      held = false
      fire("OnMouseUp", "LeftButton")
    end

    -- Press on a chip and move `seconds` along; the button stays down.
    local function dragBy(id, seconds)
      local state = Window.GetState()
      local x, y = chipAt(id)
      pointAt(x, y)
      held = true
      fire("OnMouseDown", "LeftButton")
      pointAt(x + seconds * state.view.pps, y)
      frame()
      return x, y
    end

    local function release()
      held = false
      fire("OnMouseUp", "LeftButton")
    end

    local function key(name)
      local _, ui = Window.GetState()
      ui.frame:Fire("OnKeyDown", name)
      local passed = ui.frame._propagate
      ui.frame:Fire("OnKeyUp", name)
      return passed
    end

    local function wrap()
      for _, name in ipairs({ "ReplaceOverride", "AddCustom", "UpdateCustom", "RemoveCustom", "RestoreCustom" }) do
        realWrites[name] = PM[name]
        PM[name] = function(...)
          writes = writes + 1
          return realWrites[name](...)
        end
      end
      E.Reload = function()
        reloads = reloads + 1
        return realReload()
      end
      _G.GetCursorPosition = function() return at[1], at[2] end
      _G.IsMouseButtonDown = function() return held end
      _G.IsControlKeyDown = function() return ctrl end
      _G.IsShiftKeyDown = function() return shift end
      _G.IsAltKeyDown = function() return false end
      _G.GetCurrentKeyBoardFocus = function() return focus end
    end

    local function unwrap()
      for name, fn in pairs(realWrites) do PM[name] = fn end
      E.Reload = realReload
      _G.GetCursorPosition, _G.IsMouseButtonDown, _G.IsControlKeyDown = nil, nil, nil
      _G.IsShiftKeyDown, _G.IsAltKeyDown, _G.GetCurrentKeyBoardFocus = nil, nil, nil
      Window.Close()
    end

    local function editTest(name, fn)
      test(name, function()
        wrap()
        local ok, err = pcall(fn)
        unwrap()
        if not ok then error(err, 0) end
      end)
    end

    editTest("6.1b edit: a click selects and offers the line's actions; Escape and empty space deselect", function()
      local _, ui = open()
      local w = Edit.Frames()
      click("cd:a")
      assertEqual(Edit.GetSelected().id, "cd:a")
      assertTrue(w.strip:IsShown())
      assertTrue(w.hideBtn:IsShown() and w.muteBtn:IsShown())
      assertFalse(w.resetBtn:IsShown(), "nothing changed yet")
      assertFalse(ui.help:IsShown())
      assertTrue(string.find(w.title:GetText(), "Alpha", 1, true) ~= nil)
      click("cd:m")
      assertFalse(w.hideBtn:IsShown(), "a teammate's line is view only")
      assertEqual(w.info:GetText(), "For Mate: view only.")
      assertTrue(pressEscape())
      assertTrue(Window.IsOpen(), "Escape deselects first")
      assertEqual(Edit.GetSelected(), nil)
      assertTrue(ui.help:IsShown())
      click("cd:a")
      pointAt(Canvas.NAMES_W + 600, ui.mouse:GetHeight() - 4)
      fire("OnMouseDown", "LeftButton")
      assertEqual(Edit.GetSelected(), nil)
      assertEqual(writes, 0)
      assertEqual(MRem.TimelineEditor.Frames().frame, nil, "nothing of the editor is built before it opens")
    end)

    editTest("#317 A3: the ruler's three tags stack as whole tags, text with its own box", function()
      local _, ui = open()
      local w = Edit.Frames()
      assertTrue(w.headHost:GetFrameLevel() > ui.tagHost:GetFrameLevel())
      assertTrue(w.badgeHost:GetFrameLevel() > w.headHost:GetFrameLevel())
      assertEqual(w.headTag:GetParent(), w.headHost)
      assertEqual(w.headText:GetParent(), w.headHost)
      assertEqual(w.badge:GetParent(), w.badgeHost)
      assertEqual(w.badgeText:GetParent(), w.badgeHost)
    end)

    editTest("6.1b edit: a drag writes nothing until the drop, then writes once and reloads once", function()
      local state = open()
      local x, y = chipAt("cd:a")
      pointAt(x, y)
      held = true
      fire("OnMouseDown", "LeftButton")
      pointAt(x + 3, y)
      frame()
      assertFalse(Edit.IsDragging(), "not before 4 px")
      pointAt(x + 20 * state.view.pps, y)
      frame()
      assertTrue(Edit.IsDragging())
      for _ = 1, 5 do frame() end
      assertEqual(writes, 0)
      assertEqual(reloads, 0)
      release()
      assertFalse(Edit.IsDragging())
      assertEqual(writes, 1)
      assertEqual(reloads, 1)
      near(line("cd:a").absT, 60)
      assertEqual(Edit.GetSelected().id, "cd:a", "still selected")
      assertEqual(Edit.History():CanUndo(select(2, Window.GetState()).model.bossKey), "Move Alpha")
    end)

    editTest("6.1b edit: a drop snaps to a cast, Shift is fine, and it stops at the pull", function()
      local state = open()
      local cast = 60 -- Alpha is at 40, the cast at 100
      dragBy("cd:a", cast + 3 / state.view.pps)
      assertTrue(string.find(Edit.Frames().badgeText:GetText(), "Void Eruption", 1, true) ~= nil)
      release()
      near(line("cd:a").absT, 100)

      state = open()
      shift = true
      dragBy("cd:a", 10.3)
      release()
      near(line("cd:a").absT, 50.3)

      state = open()
      dragBy("cd:a", -60)
      release()
      near(line("cd:a").absT, 0)
    end)

    editTest("6.1b edit: Escape, right-click, a lost button, combat and closing all cancel without a write", function()
      local stops = {
        { "Escape", function() key("ESCAPE") end },
        { "right-click", function() fire("OnMouseDown", "RightButton") end },
        { "button lost", function() held = false frame() frame() end },
        { "released outside", function()
          at[1] = at[1] + 5000
          held = false
          fire("OnMouseUp", "LeftButton")
        end },
        { "close", function() Window.Close() end },
        { "combat", function()
          local _, ui = Window.GetState()
          ui.frame:Fire("OnEvent", "PLAYER_REGEN_DISABLED")
        end },
        { "boss switch", function() Window.SetBoss(3421, 16) end },
      }
      for _, stop in ipairs(stops) do
        local _, ui = open()
        dragBy("cd:a", 25)
        assertTrue(Edit.IsDragging(), stop[1])
        stop[2]()
        assertFalse(Edit.IsDragging(), stop[1])
        assertFalse(Edit.IsHolding(), stop[1])
        release()
        assertEqual(writes, 0, stop[1])
        assertEqual(reloads, 0, stop[1])
        assertFalse(Edit.Frames().badge:IsShown(), stop[1])
        if not Window.IsOpen() then
          assertFalse(ui.frame._keyboard, stop[1] .. ": the keyboard is released")
        end
      end
    end)

    editTest("6.1b edit: dragging to the edge pans", function()
      local state = open()
      TM.ZoomAt(state.view, 0, 4)
      Window.Rebuild()
      local x, y = chipAt("cd:a")
      pointAt(x, y)
      held = true
      fire("OnMouseDown", "LeftButton")
      pointAt(Canvas.NAMES_W + state.view.width - 2, y)
      local from = state.view.from
      for _ = 1, 10 do frame(0.05) end
      assertTrue(state.view.from > from)
      release()
      assertEqual(writes, 1)
    end)

    editTest("6.1b edit: new data during a drag waits for the drop; a removed line cancels it", function()
      local _, ui = open()
      dragBy("cd:a", 25)
      _G.RoomForty_Data.plans[1].cds.c = { row = "r1", spellId = 642, t = 300, timer = "pull", note = "New" }
      MRF.FireCallback("PLAN_UPDATED", 3420, 16)
      assertTrue(Edit.IsDragging())
      assertEqual(line("cd:c"), nil, "not redrawn under the drag")
      release()
      assertEqual(writes, 1)
      assertTrue(line("cd:c") ~= nil)
      near(line("cd:a").absT, 65)

      open()
      dragBy("cd:a", 25)
      _G.RoomForty_Data.plans[1].cds.a = nil
      MRF.FireCallback("PLAN_UPDATED", 3420, 16)
      assertFalse(Edit.IsDragging())
      assertEqual(line("cd:a"), nil)
      release()
      assertEqual(writes, 0)
    end)

    editTest("6.1b edit: hide, mute, reset; undo takes them back newest first; keys pass through", function()
      local state, ui = open()
      local w = Edit.Frames()
      assertTrue(ui.frame._keyboard)
      assertTrue(key("W"), "movement is never swallowed")
      dragBy("cd:a", 10)
      release()
      w.muteBtn:Fire("OnClick")
      assertTrue(line("cd:a").muted)
      assertTrue(w.resetBtn:IsShown())
      state.showHidden = true
      w.hideBtn:Fire("OnClick")
      assertTrue(line("cd:a").hidden)
      assertEqual(writes, 3)
      assertEqual(reloads, 3)

      assertTrue(key("Z"), "Z without Ctrl is the game's")
      ctrl = true
      focus = {}
      assertTrue(key("Z"), "typing somewhere")
      focus = nil
      assertTrue(key("S"), "other combos are the game's")
      assertFalse(key("Z"))
      assertFalse(line("cd:a").hidden)
      assertTrue(line("cd:a").muted)
      assertFalse(key("Z"))
      assertFalse(line("cd:a").muted)
      near(line("cd:a").absT, 50)
      assertFalse(key("Y"))
      assertTrue(line("cd:a").muted)
      shift = true
      assertFalse(key("Z"), "Ctrl+Shift+Z redoes")
      assertTrue(line("cd:a").hidden)
      shift, ctrl = false, false

      w.resetBtn:Fire("OnClick")
      near(line("cd:a").absT, 40)
      assertFalse(line("cd:a").hidden or line("cd:a").muted)
      w.undoBtn:Fire("OnClick")
      assertTrue(line("cd:a").hidden and line("cd:a").muted)

      Window.Close()
      assertFalse(ui.frame._keyboard)
      assertTrue(Window.Open())
      assertTrue(ui.frame._keyboard)
      assertTrue(Edit.History():CanUndo(ui.model.bossKey) ~= nil, "history survives closing")

      _G.InCombatLockdown = function() return true end
      ctrl = true
      local before = writes
      key("Z")
      assertEqual(writes, before, "nothing in combat")
      _G.InCombatLockdown = function() return false end
    end)

    editTest("6.1b edit: a refused undo says why in a sentence", function()
      local _, ui = open()
      ctrl = true
      key("Z")
      assertEqual(ui.help:GetText(), "Nothing to undo.")
      ctrl = false
      dragBy("cd:a", 10)
      release()
      PM.ClearBoss(ui.model.bossKey, ui.model.db)
      Window.Rebuild()
      writes = 0
      ctrl = true
      key("Z")
      assertEqual(writes, 0)
      assertEqual(Edit.Frames().info:GetText(), "That line was removed or cleared since: nothing changed.")
    end)

    editTest("6.1b edit: edits to removed lines are listed, dismissed and can be undone", function()
      local _, ui = open()
      local w = Edit.Frames()
      assertFalse(w.orphanBtn:IsShown())
      dragBy("cd:a", -10)
      release()
      _G.RoomForty_Data.plans[1].cds.a = nil
      _G.RoomForty_Data.plans[1].planRev = 6
      MRF.FireCallback("PLAN_UPDATED", 3420, 16)
      assertTrue(w.orphanBtn:IsShown())
      assertEqual(w.orphanBtn.label:GetText(), "Removed lines (1)")
      w.orphanBtn:Fire("OnClick")
      assertTrue(w.orphans:IsShown())
      assertEqual(w.orphanRows[1].text:GetText(), "A cooldown: moved 10 s earlier")
      writes = 0
      w.orphanRows[1].button:Fire("OnClick")
      assertEqual(writes, 1)
      assertFalse(w.orphanBtn:IsShown())
      assertFalse(w.orphans:IsShown())
      w.undoBtn:Fire("OnClick")
      assertTrue(w.orphanBtn:IsShown())
      assertEqual(#ui.model.orphans, 1)
    end)

    editTest("6.1b review C3: after Alt-Z the keys work again, and Escape still cancels a drag", function()
      local _, ui = open()
      local enabled, enable = 0, ui.frame.EnableKeyboard
      ui.frame.EnableKeyboard = function(self, on)
        if on then enabled = enabled + 1 end
        return enable(self, on)
      end
      Window.Close()
      assertTrue(Window.Open())
      assertEqual(enabled, 1, "once on a normal open")
      local function altZ()
        ui.frame:Fire("OnHide") -- `IsShown` stays true: only the parent was hidden
        ui.frame:Fire("OnShow")
      end
      dragBy("cd:a", 20)
      altZ()
      assertFalse(Edit.IsHolding())
      assertTrue(ui.frame._keyboard)
      release()
      dragBy("cd:a", 20)
      assertFalse(key("ESCAPE"))
      assertFalse(Edit.IsDragging())
      release()
      _G.InCombatLockdown = function() return true end
      altZ()
      assertFalse(ui.frame._keyboard, "not in combat")
      _G.InCombatLockdown = function() return false end

      -- Escape that reaches the strip instead of our keys.
      altZ()
      dragBy("cd:a", 20)
      assertTrue(pressEscape())
      assertFalse(Edit.IsDragging())
      release()
      assertEqual(writes, 0)
      ui.frame.EnableKeyboard = enable
    end)

    editTest("6.1b review C4: keys go on to the game after every handled one, and nothing is set in combat", function()
      local _, ui = open()
      assertTrue(ui.frame._propagate)
      local function down(name)
        ui.frame:Fire("OnKeyDown", name)
        return ui.frame._propagate
      end
      local function up(name)
        ui.frame:Fire("OnKeyUp", name)
        return ui.frame._propagate
      end
      ctrl = true
      assertFalse(down("Z"))
      assertTrue(up("Z"), "after key-up")
      _G.IsAltKeyDown = function() return true end
      assertTrue(down("Z"), "with Alt it is the game's")
      assertTrue(down("Y"))
      _G.IsAltKeyDown = function() return false end
      ctrl = false

      dragBy("cd:a", 20)
      assertFalse(down("ESCAPE"))
      assertTrue(up("ESCAPE"), "after Escape in a drag")
      release()
      assertTrue(ui.frame._propagate, "after a release")

      dragBy("cd:a", 20)
      down("ESCAPE") -- no key-up: the window goes first
      Window.Close()
      assertTrue(ui.frame._propagate, "after close")
      assertFalse(ui.frame._keyboard)

      -- In combat every path leaves the protected call alone (the mock raises).
      assertTrue(Window.Open())
      _G.InCombatLockdown = function() return true end
      ctrl = true
      down("Z")
      up("Z")
      ui.frame:Fire("OnShow")
      Window.Close()
      _G.InCombatLockdown = function() return false end
    end)

    editTest("6.1b review C6: undo and Dismiss wait for a drag and for Simulate", function()
      local _, ui = open()
      local bossKey = ui.model.bossKey
      dragBy("cd:a", 10)
      release()
      writes = 0
      dragBy("cd:a", 10)
      ctrl = true
      key("Z")
      assertEqual(writes, 0, "not under a drag")
      assertTrue(Edit.IsDragging())
      release()
      assertEqual(writes, 1)

      _G.RoomForty_Data.plans[1].cds.a = nil
      _G.RoomForty_Data.plans[1].planRev = 6
      MRF.FireCallback("PLAN_UPDATED", 3420, 16)
      local orphan = ui.model.orphans[1].id
      writes = 0
      Edit.ToggleSimulate()
      assertTrue(Edit.IsSimulating())
      assertFalse(Edit.Frames().undoBtn._enabled)
      key("Z")
      Edit.Undo()
      Edit.Redo()
      Edit.Dismiss(orphan)
      assertEqual(writes, 0, "locked while it plays")
      assertEqual(Edit.Frames().strip:IsShown(), false)
      assertEqual(ui.help:GetText(), "Stop the simulation to edit.")
      assertTrue(Edit.History():CanUndo(bossKey) ~= nil)
      Edit.ToggleSimulate()
    end)

    editTest("6.1b review C6: read-only lines don't drag, a drop uses where the button came up", function()
      local state = open()
      dragBy("cd:m", 20)
      assertFalse(Edit.IsDragging(), "a teammate's line")
      release()
      assertEqual(writes, 0)

      local x, y = dragBy("cd:a", 10)
      pointAt(x + 25 * state.view.pps, y) -- moved, no frame before the release
      release()
      near(line("cd:a").absT, 65)

      -- Data that came in under a drag shows after a cancel, and after a drop that changes nothing.
      for _, how in ipairs({ "cancel", "no change" }) do
        state = open()
        local cx, cy = dragBy("cd:a", 10)
        _G.RoomForty_Data.plans[1].cds.c = { row = "r1", spellId = 642, t = 300, timer = "pull", note = "New" }
        MRF.FireCallback("PLAN_UPDATED", 3420, 16)
        assertEqual(line("cd:c"), nil)
        if how == "cancel" then
          key("ESCAPE")
        else
          pointAt(cx, cy)
        end
        release()
        assertTrue(line("cd:c") ~= nil, how)
        assertEqual(writes, 0, how)
      end
    end)

    editTest("6.1b review C6/C8: the badge stays on the ruler, and the recharge tail follows a zoom", function()
      local state, ui = open()
      local w = Edit.Frames()
      TM.ZoomAt(state.view, 0, 3)
      Window.Rebuild()
      local tail
      local draw = w.ghost.Draw
      w.ghost.Draw = function(item, gx, gy)
        tail = item.cd and item.tail
        return draw(item, gx, gy)
      end
      local x, y = dragBy("cd:a", -200)
      local function badgeInside()
        local bx = w.badge._points[1].x
        assertTrue(bx >= 0 and bx + w.badge:GetWidth() <= state.view.width, "badge at " .. tostring(bx))
      end
      pointAt(Canvas.NAMES_W + 2, y)
      frame(0)
      badgeInside()
      pointAt(Canvas.NAMES_W + state.view.width - 2, y)
      frame(0)
      badgeInside()
      pointAt(x, y)
      frame(0)
      assertTrue(tail ~= nil and tail > 0, "the line has a recharge")
      local before, pps = tail, state.view.pps
      ui.mouse:Fire("OnMouseWheel", 1)
      frame()
      assertTrue(state.view.pps > pps)
      near(tail / state.view.pps, before / pps)
      w.ghost.Draw = draw
      key("ESCAPE")
    end)

    editTest("6.1b review C8: a phase with no saved time is said plainly", function()
      local _, ui = open()
      _G.RoomForty_Data.plans[1].cds.p = { row = "r1", spellId = 31821, ph = 3, pt = 10, timer = "phase", note = "Later" }
      MRF.FireCallback("PLAN_UPDATED", 3420, 16)
      click("cd:p")
      assertEqual(Edit.Frames().info:GetText(),
        "No saved time for phase 3, so this position is a guess. Dragging still shifts it by the same amount.")
    end)

    editTest("6.1b edit: the ruler sets where Simulate starts, and every way out resets the window", function()
      local state, ui = open()
      local w = Edit.Frames()
      near(Edit.StartTime(), 35)
      pointAt(Canvas.NAMES_W + TM.TimeToX(state.view, 150), -10)
      held = true
      w.ruler:Fire("OnMouseDown", "LeftButton")
      pointAt(Canvas.NAMES_W + TM.TimeToX(state.view, 180), -10)
      w.ruler:Fire("OnUpdate")
      held = false
      w.ruler:Fire("OnMouseUp", "LeftButton")
      assertEqual(w.ruler:GetScript("OnUpdate"), nil)
      near(Edit.StartTime(), 180)
      assertTrue(w.headTag:IsShown())

      local clock = 5000
      local realTime = _G.GetTime
      _G.GetTime = function() return clock end
      local ways = {
        { "button", function() w.simBtn:Fire("OnClick") end },
        { "Stop bar", function() assertTrue(pressEscape()) assertTrue(Window.IsOpen()) end },
        { "close", function() Window.Close() end },
        { "boss switch", function() Window.SetBoss(3421, 16) end },
        { "pull", function() MRF.FireCallback("PULL_STARTED", 10) end },
      }
      for _, way in ipairs(ways) do
        assertTrue(Window.Open(3420, 16))
        w.simBtn:Fire("OnClick")
        assertTrue(E.IsSimulating(), way[1])
        assertEqual(w.simBtn.label:GetText(), "Stop")
        click("cd:a")
        assertEqual(Edit.GetSelected(), nil, "locked while it plays")
        w.ruler:Fire("OnMouseDown", "LeftButton")
        assertEqual(w.ruler:GetScript("OnUpdate"), nil)
        way[2]()
        assertFalse(E.IsSimulating(), way[1])
        assertFalse(Edit.IsSimulating(), way[1])
        assertEqual(w.simBtn.label:GetText(), "Simulate", way[1])
        assertEqual(w.player:GetScript("OnUpdate"), nil, way[1])
        MRF.FireCallback("PULL_STARTED", 0)
        E.CancelTest()
        MRF.EncounterBus.ResetForTests()
      end

      -- The view follows the playhead.
      assertTrue(Window.Open(3420, 16))
      TM.ZoomAt(state.view, 0, 8)
      state.view.from = 0
      Window.Rebuild()
      w.simBtn:Fire("OnClick")
      clock = clock + 100
      w.player:Fire("OnUpdate")
      assertTrue(TM.TimeToX(state.view, 280) >= 0 and TM.TimeToX(state.view, 280) <= state.view.width)
      w.simBtn:Fire("OnClick")
      _G.GetTime = realTime
      assertEqual(writes, 0)
    end)

    -- ---- The editor (6.1b part c) ------------------------------------------------

    local Editor = MRem.TimelineEditor
    local clock, said, alt = 1000, {}, false
    local BASE = { id = true, kind = true, source = true, at = true, baseRev = true, timer = true, ph = true, pt = true, t = true, prePull = true }
    local KEY = "3420-16"

    local function ed() return Editor.Frames() end

    local function typeIn(name, text)
      local box = ed().boxes[name]
      box:SetText(text)
      box:Fire("OnTextChanged", true)
    end

    local function press(button) button:Fire("OnClick") end

    local function sameTable(a, b)
      if type(a) ~= "table" or type(b) ~= "table" then return a == b end
      for k, v in pairs(a) do if not sameTable(v, b[k]) then return false end end
      for k in pairs(b) do if a[k] == nil then return false end end
      return true
    end

    local function show(t)
      if type(t) ~= "table" then return tostring(t) end
      local keys = {}
      for k in pairs(t) do keys[#keys + 1] = k end
      table.sort(keys, function(a, b) return tostring(a) < tostring(b) end)
      for i, k in ipairs(keys) do keys[i] = tostring(k) .. "=" .. show(t[k]) end
      return "{" .. table.concat(keys, ",") .. "}"
    end

    local function assertSame(actual, expected)
      assertTrue(sameTable(actual, expected), "expected " .. show(expected) .. ", got " .. show(actual))
    end

    local function bucket() return _G.RoomFortyDB.personalReminders and _G.RoomFortyDB.personalReminders[KEY] end
    local function customs() local b = bucket() return b and b.custom or {} end

    local function extras(entry)
      local out = {}
      for k, v in pairs(entry) do if not BASE[k] then out[k] = v end end
      return out
    end

    local function mouse(x, y, button)
      pointAt(x, y)
      held = true
      fire("OnMouseDown", button or "LeftButton")
      held = false
      fire("OnMouseUp", button or "LeftButton")
    end

    local function doubleAt(x, y)
      clock = clock + 5
      mouse(x, y)
      clock = clock + 0.1
      mouse(x, y)
    end

    local function emptySpot(t)
      local state, ui = Window.GetState()
      return Canvas.NAMES_W + TM.TimeToX(state.view, t), ui.mouse:GetHeight() - 4
    end

    local function addAt(t)
      doubleAt(emptySpot(t))
      assertTrue(Editor.IsOpen(), "the editor should be open")
    end

    local function editLine(id)
      doubleAt(chipAt(id))
      assertTrue(Editor.IsOpen(), "the editor should be open on " .. id)
    end

    -- A line of your own, stored before the window reads it.
    local function own(fields, T)
      local _, ui = Window.GetState()
      local record = TM.Add(ui.model, fields, T)
      Window.Rebuild()
      writes, reloads = 0, 0
      return record.id
    end

    local function paste(fields)
      local entry = { id = "paste:1:1", kind = "reminder", source = "paste", at = 1, baseRev = 5, timer = "pull", t = 120, ph = 1, pt = 120, text = "Spread", tag = "everyone" }
      for k, v in pairs(fields or {}) do entry[k] = v end
      _G.RoomFortyDB.personalReminders = { [KEY] = { rev = 1, overrides = {}, custom = { entry } } }
      Window.Rebuild()
      writes, reloads = 0, 0
      return entry.id
    end

    local function editorTest(name, fn)
      editTest(name, function()
        local realTime, realPrint, realSpell, realSpec, realSpecInfo = _G.GetTime, MRF.Print, _G.C_Spell, _G.GetSpecialization, _G.GetSpecializationInfo
        said, alt = {}, false
        Editor.ResetForTests()
        _G.GetTime = function() return clock end
        _G.IsAltKeyDown = function() return alt end
        MRF.Print = function(msg) said[#said + 1] = msg end
        _G.C_Spell = {
          GetSpellName = function(id) return ({ [31821] = "Aura Mastery", [642] = "Divine Shield" })[id] end,
          GetSpellTexture = function(id) return "tex" .. id end,
        }
        local ok, err = pcall(fn)
        Window.Close()
        Editor.ResetForTests()
        _G.GetTime, MRF.Print, _G.C_Spell, _G.GetSpecialization, _G.GetSpecializationInfo = realTime, realPrint, realSpell, realSpec, realSpecInfo
        if not ok then error(err, 0) end
      end)
    end

    editorTest("6.1b editor: a double-click opens it; one click, slow clicks, a drag and read-only lines don't", function()
      local state, ui = open()
      local x, y = emptySpot(90)
      mouse(x, y)
      assertFalse(Editor.IsOpen(), "one click")
      clock = clock + 1
      mouse(x, y)
      assertFalse(Editor.IsOpen(), "a slow second click")
      clock = clock + 5
      mouse(x, y)
      mouse(x + 20, y)
      assertFalse(Editor.IsOpen(), "two places")
      clock = clock + 5
      mouse(chipAt("cd:a"))
      assertEqual(Edit.GetSelected().id, "cd:a")
      assertFalse(Editor.IsOpen())
      doubleAt(chipAt("cd:m"))
      assertFalse(Editor.IsOpen(), "a teammate's line")
      clock = clock + 5
      dragBy("cd:a", 10)
      release()
      mouse(chipAt("cd:a"))
      assertFalse(Editor.IsOpen(), "a click after a drag")
      -- A section header folds; it is no empty spot.
      for _, row in ipairs(ui.layout.rows) do
        if row.kind == "section" then
          doubleAt(Canvas.NAMES_W + 300, row.y - state.scrollY + 4)
          break
        end
      end
      assertFalse(Editor.IsOpen(), "a header")
      writes = 0
      addAt(90)
      assertEqual(ed().title:GetText(), "New reminder")
      assertEqual(ed().boxes.time:GetText(), "1:30.0")
      assertEqual(writes, 0, "nothing is stored until Save")
      press(ed().cancelBtn)
      assertFalse(Editor.IsOpen())
      editLine("cd:a")
      assertEqual(ed().title:GetText(), "Edit plan line")
      press(ed().closeBtn)
      click("cd:a")
      press(Edit.Frames().editBtn)
      assertTrue(Editor.IsOpen(), "the Edit button")
    end)

    editorTest("6.1b editor: Cancel, Escape and discarding write nothing, and it asks once", function()
      open()
      addAt(90)
      press(ed().cancelBtn)
      assertFalse(Editor.IsOpen(), "unchanged: no question")
      addAt(90)
      typeIn("text", "Healthstone")
      assertTrue(Editor.IsDirty())
      press(ed().cancelBtn)
      assertTrue(ed().ask:IsShown() and Editor.IsOpen())
      press(ed().keepBtn)
      assertFalse(ed().ask:IsShown())
      assertTrue(Editor.IsOpen())
      assertTrue(pressEscape())
      assertTrue(ed().ask:IsShown() and Editor.IsOpen(), "Escape asks too")
      assertTrue(pressEscape())
      assertFalse(Editor.IsOpen(), "and a second one discards")
      assertTrue(Window.IsOpen())
      addAt(90)
      typeIn("text", "Healthstone")
      press(ed().closeBtn)
      press(ed().discardBtn)
      assertFalse(Editor.IsOpen())
      assertEqual(writes, 0)
      assertEqual(#customs(), 0)
      assertEqual(#said, 0, "you chose to discard: no chat line")
    end)

    editorTest("editor: one Audio section says in a sentence what you hear and when", function()
      open()
      addAt(90)
      local d, sec = ed().drops, ed().sections.audio
      assertTrue(sec:IsExpanded(), "open from the start")
      local function says(title, whole)
        assertEqual(sec.title:GetText(), "Audio: " .. title)
        assertEqual(ed().heard:GetText(), whole)
      end
      says("voice", "You hear the voice when it's due.")
      d.sound:SetValue("Raid Warning")
      says("Raid Warning", "You hear the sound Raid Warning instead of the voice when it's due.")
      ed().toggles.voice:SetValue(false)
      typeIn("early", "5")
      says("Raid Warning, 5 s early", "You hear the sound Raid Warning 5 s before it's due.")
      d.countdown:SetValue("5")
      says("Raid Warning, 5 s early", "You hear the sound Raid Warning 5 s before it's due. No countdown: it would come after that.")
      d.countdown:SetValue("8")
      says("Raid Warning, 5 s early", "You hear the sound Raid Warning 5 s before it's due.")
      ed().toggles.voice:SetValue(true)
      MRF.Profile.SetOverride("audio.ttsOverSound", true)
      typeIn("early", "")
      says("voice", "You hear the voice when it's due.")
      -- A voice clip is a voice already: it is what plays.
      _G.RoomForty_SoundPack = { format = 1, voice = { { "Rally", 0.5, "Voice\\Rally.ogg", "rally" } }, alerts = {} }
      local ok, err = pcall(function()
        d.sound:SetValue("Rally -Toolkit voice")
        local gold = "|cffe8b450Rally -Toolkit voice|r"
        says(gold, "You hear the sound " .. gold .. " instead of the voice when it's due.")
        assertEqual(d.sound:GetValue(), "Rally -Toolkit voice", "saved without the color")
        local _, lines = Canvas.Describe({ phases = {} }, { kind = "mine" },
          { line = { isMine = true, text = "Move", absT = 90, soundName = "Rally -Toolkit voice" }, label = "Move" })
        local all = {}
        for i, l in ipairs(lines) do all[i] = l.text end
        assertTrue(string.find(table.concat(all, "|"), "Sound: " .. gold, 1, true) ~= nil, table.concat(all, "|"))
      end)
      _G.RoomForty_SoundPack = nil
      MRF.Profile.SetOverride("audio.ttsOverSound", false)
      if not ok then error(err, 0) end
      d.sound:SetValue("")
      ed().toggles.voice:SetValue(false)
      says("raid warning sound", "You hear the raid warning sound when it's due.")
      -- What it says is what is saved.
      d.sound:SetValue("Raid Warning")
      typeIn("early", "5")
      typeIn("text", "Potion")
      press(ed().saveBtn)
      assertEqual(customs()[1].ttsTimer, 5)
      assertEqual(customs()[1].soundName, "Raid Warning")
    end)

    editorTest("timeline: an open editor follows the window's size", function()
      local _, ui = open()
      addAt(90)
      local before = ed().frame:GetHeight()
      ui.frame:SetSize(1160, 800)
      ui.frame:Fire("OnSizeChanged", 1160, 800)
      assertEqual(ed().frame:GetHeight(), before + 140)
      assertEqual(ed().viewH, before + 140 - 148 - 46)
      assertTrue(Editor.IsOpen())
      ui.grip:Fire("OnDoubleClick")
      assertEqual(ed().frame:GetHeight(), before)
    end)

    editorTest("timeline: changes to the practice fight never reach your saved data", function()
      local _, ui = open()
      Window.SetBoss(MRem.TimelinePractice.ENCOUNTER_ID, 15)
      local own = #ui.model.own
      local x, y = emptySpot(110)
      mouse(x, y); mouse(x, y)
      assertTrue(Editor.IsOpen())
      typeIn("text", "Only here")
      press(ed().saveBtn)
      assertEqual(#ui.model.own, own + 1)
      click("note:soak")
      Edit.ToggleMuted()
      assertTrue(line("note:soak").muted, "a plan line changes too")
      Window.SetBoss(3420, 16)
      Window.SetBoss(MRem.TimelinePractice.ENCOUNTER_ID, 15)
      assertEqual(#ui.model.own, own + 1, "kept until /reload")
      Edit.Undo(); Edit.Undo()
      assertEqual(#ui.model.own, own)
      assertEqual(next(_G.RoomFortyDB.personalReminders), nil)
    end)

    editorTest("6.8 sound list: ours in color with the sound first, our voice clips at the end, found by typing toolkit", function()
      _G.RoomForty_SoundPack = { format = 1, voice = { { "Rally", 0.5, "Voice\\Rally.ogg", "rally" } },
        alerts = { { "Siren", "Warning", "Alerts\\siren.ogg" } } }
      open()
      -- A line saved with a name from before: shown as today's, once in the list, and left as it is.
      local id = own({ text = "Old", soundName = "Toolkit: Siren" }, 90)
      editLine(id)
      local options, labels, sirens = ed().drops.sound._options, {}, 0
      for _, o in ipairs(options) do
        labels[o[1]] = o[2]
        if string.find(o[2], "Siren", 1, true) then sirens = sirens + 1 end
      end
      local value, shown, dirty = ed().drops.sound:GetValue(), ed().drops.sound.label:GetText(), Editor.IsDirty()
      ed().drops.sound:SetValue("Siren -Toolkit")
      local again = Editor.IsDirty()
      _G.RoomForty_SoundPack = nil
      assertEqual(value, "Siren -Toolkit")
      assertEqual(shown, "|cffe8b450Siren -Toolkit|r")
      assertEqual(sirens, 1)
      assertFalse(dirty)
      assertFalse(again, "the same sound picked again")
      assertEqual(labels["Siren -Toolkit"], "|cffe8b450Siren -Toolkit|r")
      assertEqual(labels["Raid Warning"], "Raid Warning")
      assertTrue(MRF.Widgets.MatchesSearch(labels["Siren -Toolkit"], "toolkit sir"))
      assertEqual(options[#options][1], "Rally -Toolkit voice")
    end)

    editorTest("sound list: type to find a sound, Enter takes the first, Escape closes only the list", function()
      open()
      addAt(90)
      local drop = ed().drops.sound
      local options = { { "", "None" } }
      for i = 1, 30 do options[#options + 1] = { "Sound " .. i, "Sound " .. i } end
      options[#options + 1] = { "air", "BigWigs: |cffff0000Air|r Horn" }
      options[#options + 1] = { "raid", "Raid Airhorn" }
      drop:SetOptions(options)
      drop:Fire("OnClick")
      local menu = drop.menu
      local function rows()
        local out = {}
        for _, row in ipairs(menu._rows) do
          if row:IsShown() then out[#out + 1] = row.text:GetText() end
        end
        return out
      end
      local function search(text)
        menu.search:SetText(text)
        menu.search:Fire("OnTextChanged", true)
      end
      assertTrue(menu.search:IsShown() and menu.search:HasFocus(), "ready to type")
      assertEqual(#menu._matches, 33)
      assertEqual(table.concat({ #rows(), rows()[1], rows()[11] }, " "), "11 None Sound 10", "frames for those in view")
      menu.scrollWrap.scrollbar:SetValue(33 * 24)
      menu.scrollWrap.scroll:SetVerticalScroll(23 * 24) -- the end
      menu.scrollWrap.scrollbar:GetScript("OnValueChanged")(menu.scrollWrap.scrollbar, 23 * 24)
      assertEqual(table.concat({ #rows(), #menu._rows, rows()[1], rows()[10] }, " "), "10 11 Sound 23 Raid Airhorn")
      menu._rows[1]:Fire("OnEnter")
      search("")
      assertEqual(rows()[1], "None", "back to the top")
      search("HORN air")
      assertEqual(#rows(), 2, "every word, any order and case, colors ignored")
      search("ff0000")
      assertEqual(#rows(), 0)
      assertTrue(menu.none:IsShown())
      menu.search:Fire("OnEnterPressed")
      assertTrue(menu:IsShown(), "nothing to take")
      search("raid")
      assertFalse(menu.none:IsShown())
      assertTrue(menu.search._events.PLAYER_REGEN_DISABLED, "as every text box of ours")
      menu.search:Fire("OnEvent", "PLAYER_REGEN_DISABLED")
      assertFalse(menu.search:HasFocus(), "combat takes the keys back")
      menu.search:Fire("OnEnterPressed")
      assertFalse(menu:IsShown())
      assertFalse(menu.search:HasFocus())
      assertEqual(drop:GetValue(), "raid")
      drop:Fire("OnClick")
      assertEqual(menu.search:GetText(), "", "a new search each time")
      assertEqual(#menu._matches, 33)
      menu.search:Fire("OnEscapePressed")
      assertFalse(menu:IsShown())
      assertTrue(Editor.IsOpen())
      drop:SetOptions({ { "a", "A" }, { "b", "B" } })
      drop:Fire("OnClick")
      assertFalse(menu.search:IsShown(), "a short list needs none")
      assertFalse(menu.search:HasFocus())
      assertEqual(#rows(), 2)
    end)

    editorTest("6.1b editor: Escape closes the dropdown, then the editor, then the selection, then the window", function()
      open()
      click("cd:a")
      press(Edit.Frames().editBtn)
      ed().drops.sound:Fire("OnClick")
      assertTrue(ed().drops.sound.menu:IsShown())
      assertTrue(pressEscape())
      assertFalse(ed().drops.sound.menu:IsShown())
      assertTrue(Editor.IsOpen())
      click("cd:b") -- another selection doesn't take Escape from the editor
      assertTrue(pressEscape())
      assertFalse(Editor.IsOpen())
      assertEqual(Edit.GetSelected().id, "cd:b")
      assertTrue(pressEscape())
      assertEqual(Edit.GetSelected(), nil)
      assertTrue(Window.IsOpen())
      assertTrue(pressEscape())
      assertFalse(Window.IsOpen())
    end)

    -- A class color as it is stored: to the nearest 1/255.
    local function classHex(token)
      local c = MRF.Theme.CLASS_COLORS[token]
      return string.format("%02x%02x%02x", math.floor(c[1] * 255 + 0.5), math.floor(c[2] * 255 + 0.5), math.floor(c[3] * 255 + 0.5))
    end
    local function classList(token)
      local hex = classHex(token)
      return { tonumber(string.sub(hex, 1, 2), 16) / 255, tonumber(string.sub(hex, 3, 4), 16) / 255, tonumber(string.sub(hex, 5, 6), 16) / 255, 1 }
    end
    local function classSwatch(token) return ed().swatches[classHex(token)] end

    editorTest("6.1b editor: Save adds one valid line, each field alone and all together, as one undo step", function()
      _G.GetSpecialization = function() return 1 end
      _G.GetSpecializationInfo = function() return 65, "Holy", nil, nil, "HEALER" end
      local sound = MRF.Theme.ListSounds()[1]
      local cases = {
        { name = "text", set = function() end, want = {} },
        { name = "spell", set = function() typeIn("spell", "642") end, want = { spellId = 642 } },
        { name = "duration", set = function() typeIn("duration", "12") end, want = { duration = 12 } },
        { name = "display", set = function() ed().drops.display:SetValue("circle") end, want = { displayType = "circle" } },
        { name = "color", set = function() press(classSwatch("MAGE")) end, want = { colors = classList("MAGE") } },
        { name = "spec", set = function() press(ed().toggles.spec) end, want = { tag = "65" } },
        { name = "voice off", set = function() press(ed().toggles.voice) end, want = { ttsDisabled = true } },
        { name = "words", set = function() typeIn("tts", "  drink now  ") end, want = { ttsText = "drink now" } },
        { name = "early", set = function() typeIn("early", "1.5") end, want = { ttsTimer = 1.5 } },
        { name = "sound", set = function() ed().drops.sound:SetValue(sound) end, want = { soundName = sound } },
        { name = "countdown off", set = function() ed().drops.countdown:SetValue("0") end, want = { countdown = 0 } },
        { name = "countdown", set = function() ed().drops.countdown:SetValue("3") end, want = { countdown = 3 } },
        { name = "glow", set = function() typeIn("glow", "Mate, Bob-Area52") end, want = { glowUnits = { "Mate", "Bob-Area52" } } },
      }
      local all = { text = "Healthstone" }
      for _, case in ipairs(cases) do
        if case.name ~= "countdown off" then
          for k, v in pairs(case.want) do all[k] = v end
        end
      end
      cases[#cases + 1] = { name = "all together", want = all, set = function()
        for i = 1, #cases - 1 do
          if cases[i].name ~= "countdown off" then cases[i].set() end
        end
      end }
      for _, case in ipairs(cases) do
        open()
        addAt(90)
        typeIn("text", "Healthstone")
        case.set()
        assertEqual(writes, 0, case.name)
        press(ed().saveBtn)
        assertFalse(Editor.IsOpen(), case.name)
        assertEqual(writes, 1, case.name)
        assertEqual(reloads, 1, case.name)
        local list = customs()
        assertEqual(#list, 1, case.name)
        local entry = list[1]
        assertEqual(entry.kind, "reminder", case.name)
        assertEqual(entry.source, "added", case.name)
        assertEqual(entry.t, 90, case.name)
        local want = {}
        for k, v in pairs(case.want) do want[k] = v end
        want.text = want.text or "Healthstone"
        assertSame(extras(entry), want)
        assertEqual(Edit.GetSelected().id, entry.id, case.name)
        assertEqual(Edit.History():CanUndo(KEY), "Add Healthstone", case.name)
        Edit.Undo()
        assertEqual(#customs(), 0, case.name)
      end
    end)

    editorTest("6.1b editor: every field saved is the shared contract fixture's line", function()
      _G.GetSpecialization = function() return 1 end
      _G.GetSpecializationInfo = function() return 65, "Holy", nil, nil, "HEALER" end
      local realDB = _G.RoomFortyDB
      dofile("tools/addon/personal-contract.sv.lua")
      local want = _G.RoomFortyDB.personalReminders["3011-16"].custom[1]
      _G.RoomFortyDB = realDB
      open()
      addAt(90)
      typeIn("text", want.text)
      typeIn("spell", tostring(want.spellId))
      typeIn("duration", tostring(want.duration))
      ed().drops.display:SetValue(want.displayType)
      press(classSwatch("MAGE"))
      press(ed().toggles.spec)
      press(ed().toggles.voice)
      typeIn("tts", want.ttsText)
      typeIn("early", tostring(want.ttsTimer))
      ed().drops.sound:SetValue(want.soundName)
      ed().drops.countdown:SetValue(tostring(want.countdown))
      typeIn("glow", table.concat(want.glowUnits, " "))
      press(ed().saveBtn)
      local got = customs()[1]
      for _, field in ipairs({ "id", "at", "baseRev" }) do -- the clock's and the plan's
        got[field], want[field] = nil, nil
      end
      assertEqual(#want.colors, 4)
      assertSame(got.colors, classList("MAGE"))
      want.colors = got.colors -- its own color: any four numbers
      assertSame(got, want)
    end)

    editorTest("6.1b editor: color and glow names are stored the way the engine plays them", function()
      open()
      addAt(90)
      typeIn("text", "Soak {star}")
      press(classSwatch("HUNTER"))
      typeIn("glow", "Mate Bob-Area52,  Zed")
      press(ed().saveBtn)
      local _, ui = Window.GetState()
      local played
      for _, entry in ipairs(PM.CompilePlan(ui.model.plan, ui.model.timeline, MRF.GetPlayerIdentity(), { db = _G.RoomFortyDB, bossKey = KEY })) do
        if entry.kind == "personal" then played = entry end
      end
      assertSame(played.colors, classList("HUNTER"))
      assertSame(played.glowUnits, { "Mate", "Bob-Area52", "Zed" })
      -- Unchanged on the next save: a color from a pasted note is kept as it was.
      local id = paste({ colors = "255 0 255", glowUnits = "Mate" })
      editLine(id)
      assertTrue(ed().colorReset:IsShown())
      assertSame(ed().colorFill._colorTex, { 1, 0, 1, 1 })
      typeIn("duration", "9")
      press(ed().saveBtn)
      assertEqual(customs()[1].colors, "255 0 255")
      assertEqual(customs()[1].glowUnits, "Mate")
    end)

    editorTest("6.7: you can turn the voice back on when the plan has it off", function()
      local _, ui = open()
      _G.RoomForty_Data.plans[1].cds.a.ttsDisabled = true
      Window.Rebuild()
      editLine("cd:a")
      press(ed().toggles.voice)
      press(ed().saveBtn)
      assertEqual(bucket().overrides["cd:a"].ttsDisabled, false)
      assertEqual(line("cd:a").ttsDisabled, false)
      -- The list of edits to lines the plan no longer has says so.
      local a = _G.RoomForty_Data.plans[1].cds.a
      _G.RoomForty_Data.plans[1].cds.a = nil
      Window.Rebuild()
      press(Edit.Frames().orphanBtn)
      assertEqual(Edit.Frames().orphanRows[1].text:GetText(), "A cooldown: voice on")
      Edit.CloseOrphans()
      _G.RoomForty_Data.plans[1].cds.a = a
      Window.Rebuild()
      -- Saved again with something else, it stays on.
      editLine("cd:a")
      typeIn("duration", "9")
      press(ed().saveBtn)
      assertEqual(line("cd:a").ttsDisabled, false)
      editLine("cd:a")
      press(ed().toggles.voice)
      press(ed().saveBtn)
      assertEqual(line("cd:a").ttsDisabled, true)
      -- A plan with the voice on keeps nothing when it is ticked again.
      editLine("cd:b")
      press(ed().toggles.voice)
      press(ed().saveBtn)
      assertEqual(bucket().overrides["cd:b"].ttsDisabled, true)
      editLine("cd:b")
      press(ed().toggles.voice)
      press(ed().saveBtn)
      assertEqual(line("cd:b").ttsDisabled, false)
      assertEqual(bucket().overrides["cd:b"], nil)
    end)

    editorTest("6.7: your override wins field by field, and Reset to plan brings the officer's back", function()
      local _, ui = open()
      local a = _G.RoomForty_Data.plans[1].cds.a
      a.displayType, a.duration, a.soundName, a.colors = "bar", 12, "Raid Warning", { 1, 0, 0, 1 }
      Window.Rebuild()
      TM.SetFields(ui.model, line("cd:a"), { displayType = "icon", soundName = "Mine" })
      Window.Rebuild()
      local mine = line("cd:a")
      assertEqual(mine.displayType, "icon")
      assertEqual(mine.soundName, "Mine")
      assertEqual(mine.duration, 12, "the plan's")
      assertEqual(mine.colors[1], 1)
      -- The officer changes the plan: your two fields stay, the rest follows.
      a.duration, a.displayType = 20, "circle"
      Window.Rebuild()
      assertEqual(line("cd:a").duration, 20)
      assertEqual(line("cd:a").displayType, "icon")
      TM.ResetToPlan(ui.model, line("cd:a"))
      Window.Rebuild()
      assertEqual(line("cd:a").displayType, "circle")
      assertEqual(line("cd:a").soundName, "Raid Warning")
    end)

    editorTest("6.1b editor: \"Only on this spec\" tags the line for that spec alone", function()
      open()
      addAt(90)
      assertFalse(ed().toggles.spec._enabled, "no spec to name")
      press(ed().cancelBtn)
      _G.GetSpecialization = function() return 1 end
      _G.GetSpecializationInfo = function() return 65, "Holy", nil, nil, "HEALER" end
      open()
      addAt(90)
      typeIn("text", "Healing only")
      press(ed().toggles.spec)
      press(ed().saveBtn)
      local entry = customs()[1]
      assertEqual(entry.tag, "65")
      local TagMatcher = MRem.TagMatcher
      assertTrue(TagMatcher.MatchesTagString(entry.tag, { specId = 65, classId = 2 }))
      assertFalse(TagMatcher.MatchesTagString(entry.tag, { specId = 66, classId = 2 }))
      -- On another spec it says so, and can be switched off.
      _G.GetSpecializationInfo = function() return 66, "Protection", nil, nil, "TANK" end
      MRF.FireCallback("PLAN_UPDATED", 3420, 16)
      Window.Rebuild()
      local _, ui = Window.GetState()
      ui.frame:Fire("OnEvent", "ACTIVE_PLAYER_SPECIALIZATION_CHANGED")
      click(entry.id)
      press(Edit.Frames().editBtn)
      assertEqual(ed().hints.spec:GetText(), "Set for another spec or group")
      press(ed().toggles.spec)
      press(ed().saveBtn)
      assertEqual(customs()[1].tag, nil)
    end)

    editorTest("6.1b editor: a plan line stores only what an override holds, and empty means the plan's", function()
      open()
      local sound = MRF.Theme.ListSounds()[1]
      editLine("cd:a")
      assertFalse(ed().deleteBtn:IsShown())
      assertTrue(string.find(ed().note:GetText(), "only for you", 1, true) ~= nil)
      typeIn("time", "1:00")
      typeIn("text", "Mine")
      typeIn("tts", "say it")
      ed().drops.sound:SetValue(sound)
      ed().drops.countdown:SetValue("3")
      press(ed().saveBtn)
      assertEqual(writes, 1)
      assertSame(bucket().overrides["cd:a"], { offset = 20, text = "Mine", ttsText = "say it", soundName = sound, countdown = 3 })
      assertEqual(#customs(), 0)
      assertEqual(Edit.History():CanUndo(KEY), "Edit Alpha")

      editLine("cd:a")
      typeIn("text", "")
      typeIn("tts", "")
      ed().drops.sound:SetValue("")
      ed().drops.countdown:SetValue("")
      press(ed().saveBtn)
      assertSame(bucket().overrides["cd:a"], { offset = 20 })

      writes = 0
      editLine("cd:a")
      press(ed().saveBtn)
      assertFalse(Editor.IsOpen())
      assertEqual(writes, 0, "nothing changed, nothing written")
    end)

    editorTest("6.1b editor: your own and pasted lines change only what you touched", function()
      open()
      local id = own({ text = "Potion", spellId = 642, duration = 90, countdown = 12 }, 70)
      editLine(id)
      assertEqual(ed().title:GetText(), "Edit reminder")
      assertFalse(ed().noteRow:IsShown())
      typeIn("text", "Flask")
      assertTrue(ed().saveBtn._enabled, "a stored 90 s the editor wouldn't take doesn't block the rest")
      press(ed().saveBtn)
      local entry = customs()[1]
      assertEqual(writes, 1)
      assertSame(extras(entry), { text = "Flask", spellId = 642, duration = 90, countdown = 12 })
      assertEqual(entry.t, 70)
      editLine(id)
      typeIn("spell", "")
      typeIn("duration", "")
      ed().drops.countdown:SetValue("")
      typeIn("time", "1:20.5")
      press(ed().saveBtn)
      entry = customs()[1]
      assertSame(extras(entry), { text = "Flask" })
      assertEqual(entry.t, 80.5)

      local pasted = paste()
      editLine(pasted)
      assertEqual(ed().title:GetText(), "Edit pasted line")
      assertEqual(ed().note:GetText(), "A new paste for this boss replaces this.")
      assertFalse(ed().specRow:IsShown(), "a pasted tag is never edited")
      typeIn("text", "Spread wide")
      press(ed().saveBtn)
      entry = customs()[1]
      assertEqual(entry.tag, "everyone")
      assertEqual(entry.edited, true)
      assertEqual(entry.text, "Spread wide")

      _G.RoomFortyDB.personalReminders = { ["0-16"] = { rev = 1, overrides = {}, custom = {
        { id = "paste:2:1", kind = "reminder", source = "paste", at = 2, baseRev = 0, timer = "pull", t = 130, ph = 1, pt = 130, text = "Everywhere" },
      } } }
      Window.SetBoss(3499, 16) -- a boss without a plan
      editLine("paste:2:1")
      assertEqual(ed().note:GetText(), "Pasted: applies to every boss without a plan.")
    end)

    editorTest("6.1b editor: invalid input marks the field, says why and can't be saved", function()
      open()
      addAt(90)
      assertFalse(ed().saveBtn._enabled)
      assertEqual(ed().message:GetText(), "Add a text, a spell or an item")
      typeIn("text", "Stone")
      assertTrue(ed().saveBtn._enabled)
      local cases = {
        { "time", "abc", "Use m:ss.s, like 1:30" },
        { "time", "1:75", "Use m:ss.s, like 1:30" },
        { "time", "-2:00", "Not before -1:00.0" },
        { "time", "99999", "Not after 60:00.0" },
        { "spell", "abc", "A spell ID is a number" },
        { "spell", "0", "A spell ID is a number" },
        { "duration", "0", "1 to 60 seconds" },
        { "duration", "61", "1 to 60 seconds" },
        { "duration", "nan", "1 to 60 seconds" },
        { "early", "31", "0 to 30 seconds" },
        { "early", "-1", "0 to 30 seconds" },
        { "text", string.rep("a", 201), "Max 200 characters" },
        { "tts", string.rep("a", 201), "Max 200 characters" },
        { "glow", "Mate Bob2", "Not a name: Bob2" },
        { "glow", "a b c d e f g h i j k", "At most 10 names" },
      }
      for _, case in ipairs(cases) do
        local name, value, reason = case[1], case[2], case[3]
        local before = ed().boxes[name]:GetText()
        typeIn(name, value)
        assertEqual(ed().message:GetText(), reason, name .. " " .. value)
        assertTrue(ed().boxes[name].bad, name)
        assertFalse(ed().saveBtn._enabled, name)
        press(ed().saveBtn)
        Editor.Save()
        assertTrue(Editor.IsOpen(), name)
        typeIn(name, before)
        assertFalse(ed().boxes[name].bad, name)
      end
      assertEqual(writes, 0)
      typeIn("time", "-0:05")
      assertTrue(ed().saveBtn._enabled, "your own line can be before the pull")
      press(ed().cancelBtn)
      press(ed().discardBtn)
      editLine("cd:a")
      typeIn("time", "-0:05")
      assertEqual(ed().message:GetText(), "Not before 0:00.0")
      press(ed().saveBtn)
      assertEqual(writes, 0)
    end)

    editorTest("6.1b editor: the counters count characters, as the model caps them", function()
      open()
      addAt(90)
      local e = "\195\169" -- é, two bytes
      typeIn("text", string.rep(e, 200))
      assertEqual(ed().counters.text:GetText(), "200/200")
      assertTrue(ed().saveBtn._enabled)
      typeIn("text", string.rep(e, 201))
      assertEqual(ed().counters.text:GetText(), "201/200")
      assertFalse(ed().saveBtn._enabled)
      typeIn("text", "x")
      typeIn("tts", "\230\188\162\229\173\151")
      assertEqual(ed().counters.tts:GetText(), "2/200")
      assertEqual((MRem.NoteParser.CharCount("a\240\159\152\128b")), 3)
    end)

    editorTest("6.1b editor: times read as m:ss.s or seconds", function()
      local P = Editor.ParseTime
      assertEqual(P("1:30"), 90)
      assertEqual(P(" 1:30.5 "), 90.5)
      assertEqual(P("90"), 90)
      assertEqual(P("-0:05"), -5)
      assertEqual(P("2:05.25"), 125.3)
      for _, bad in ipairs({ "", "1:", ":30", "1:60", "1:305", "x", "--1", "1.2.3" }) do
        assertEqual(P(bad), nil, bad)
      end
    end)

    local KEPT = "Your unsaved reminder is kept: it comes back in /tk timeline."
    local DISCARDED = "Your unsaved reminder changes were discarded."

    local function windowEvent(event)
      local _, ui = Window.GetState()
      ui.frame:Fire("OnEvent", event)
    end

    local function endPull()
      MRF.EncounterBus.StartPull(0) -- as the game calls one off
      E.CancelTest()
      MRF.EncounterBus.ResetForTests()
    end

    local function reopen(boss, difficulty)
      assertTrue(Window.Open(boss or 3420, difficulty or 16))
    end

    editorTest("6.1b editor: a forced close keeps a changed draft, and the reopened window gives it back", function()
      local ways = {
        { "close", function() Window.Close() end },
        { "combat", function() windowEvent("PLAYER_REGEN_DISABLED") end },
        { "encounter", function() windowEvent("ENCOUNTER_START") end },
        { "pull timer", function() MRF.EncounterBus.StartPull(10, "x") end },
      }
      for _, way in ipairs(ways) do
        for _, change in ipairs({ false, true }) do
          open()
          Editor.ResetForTests()
          said = {}
          addAt(90)
          if change then typeIn("text", "Healthstone") end
          local preview = ed().preview
          assertTrue(preview:GetScript("OnUpdate") ~= nil)
          way[2]()
          assertFalse(Editor.IsOpen(), way[1])
          assertFalse(ed().frame:IsShown(), way[1])
          assertEqual(preview:GetScript("OnUpdate"), nil, way[1])
          assertEqual(said[1], change and KEPT or nil, way[1])
          assertEqual(#said, change and 1 or 0, way[1])
          assertEqual(writes, 0, way[1])
          assertEqual(bucket(), nil, "never saved to disk: " .. way[1])
          endPull()
          reopen()
          assertEqual(Editor.IsOpen(), change, way[1])
          if change then
            assertEqual(ed().title:GetText(), "New reminder")
            assertEqual(ed().boxes.text:GetText(), "Healthstone")
            assertTrue(Editor.IsDirty())
            assertFalse(ed().boxes.text:HasFocus(), "coming back takes no keys")
            press(ed().saveBtn)
            assertEqual(customs()[1].text, "Healthstone")
            Window.Close()
            reopen()
            assertFalse(Editor.IsOpen(), "given back once")
          end
        end
      end
    end)

    editorTest("6.1b editor: a kept draft waits for its own boss and difficulty, past a pull timer", function()
      open()
      addAt(90)
      typeIn("text", "Waits")
      Window.SetBoss(3421, 16) -- as `/tk timeline <boss>` does
      assertEqual(said[1], KEPT)
      assertFalse(Editor.IsOpen(), "another boss")
      Window.Close()
      reopen(3421)
      assertFalse(Editor.IsOpen())
      Window.SetBoss(3420, 15)
      assertFalse(Editor.IsOpen(), "another difficulty")
      Window.Close()
      MRF.EncounterBus.StartPull(10, "x")
      reopen()
      assertFalse(Editor.IsOpen(), "not while a pull counts down")
      endPull()
      assertTrue(Editor.IsOpen(), "back once it is called off")
      Window.SetBoss(3421, 16)
      assertFalse(Editor.IsOpen())
      Window.SetBoss(3420, 16)
      assertTrue(Editor.IsOpen(), "picking the boss again gives it back")
      assertEqual(ed().boxes.text:GetText(), "Waits")
      assertEqual(#said, 2)
    end)

    editorTest("6.1b review C2: a called-off pull timer gives the draft back, and a new one can't replace it", function()
      open()
      addAt(90)
      typeIn("text", "First")
      MRF.EncounterBus.StartPull(10, "x")
      assertFalse(Editor.IsOpen())
      assertTrue(Window.IsOpen())
      endPull()
      assertTrue(Editor.IsOpen(), "back in the open window")
      assertEqual(ed().boxes.text:GetText(), "First")
      assertFalse(ed().boxes.text:HasFocus(), "coming back takes no keys")
      assertEqual(#said, 1)

      -- The timer ran out and nobody pulled: no event says so.
      MRF.EncounterBus.StartPull(10, "x")
      MRF.EncounterBus.ResetForTests()
      E.CancelTest()
      assertFalse(Editor.IsOpen())
      addAt(30)
      assertEqual(ed().boxes.text:GetText(), "First", "not a blank one over it")
      assertEqual(ed().boxes.time:GetText(), "1:30.0")

      -- One draft is kept. A newer one from elsewhere says that it took the place.
      Window.SetBoss(3421, 16)
      addAt(30)
      assertEqual(ed().boxes.text:GetText(), "", "another boss starts blank")
      typeIn("text", "Second")
      said = {}
      Window.Close()
      assertEqual(said[1], "An older unsaved reminder was discarded for this one.")
      assertEqual(said[2], KEPT)
      assertEqual(#said, 2)
      assertEqual(writes, 0)
    end)

    editorTest("6.1b review C1: undoing the edited line away asks about typed changes first", function()
      open()
      addAt(90)
      typeIn("text", "Potion")
      press(ed().saveBtn)
      local id = customs()[1].id
      editLine(id)
      typeIn("text", "Changed")
      Edit.Undo()
      assertTrue(ed().ask:IsShown())
      assertEqual(#customs(), 1, "still there")
      press(ed().keepBtn)
      assertEqual(ed().boxes.text:GetText(), "Changed")
      Edit.Undo()
      press(ed().discardBtn)
      assertEqual(#customs(), 0, "undone once discarded")
      assertFalse(Editor.IsOpen())
      Edit.Redo()
      assertEqual(customs()[1].text, "Potion")

      -- An undo that leaves the line there keeps what is typed, without asking.
      dragBy(id, 10)
      release()
      editLine(id)
      typeIn("text", "Typed")
      Edit.Undo()
      assertTrue(Editor.IsOpen())
      assertFalse(ed().ask:IsShown())
      assertEqual(ed().boxes.text:GetText(), "Typed")
      assertEqual(ed().boxes.time:GetText(), "1:30.0")
    end)

    editorTest("6.1b review C4: a drag takes the cursor out of the editor's boxes, so Escape reaches it", function()
      open()
      addAt(90)
      assertTrue(ed().boxes.text:HasFocus())
      dragBy("cd:a", 5)
      assertTrue(Edit.IsDragging())
      assertFalse(ed().boxes.text:HasFocus())
      assertTrue(Editor.IsOpen())
      key("ESCAPE")
      release()
      assertEqual(writes, 0)
    end)

    editorTest("6.1b review C6: a copy stops at -1:00 as a drag does", function()
      open()
      local id = own({ text = "Early" }, -59)
      alt = true
      dragBy(id, -5)
      release()
      alt = false
      assertEqual(#customs(), 2)
      near(customs()[2].t, -60)
    end)

    editorTest("6.1b editor: a kept draft follows a line that changed, and drops one that is gone", function()
      open()
      editLine("cd:a")
      typeIn("text", "Mine")
      Window.Close()
      _G.RoomForty_Data.plans[1].cds.a.t = 55
      reopen()
      assertEqual(ed().title:GetText(), "Edit plan line")
      assertEqual(ed().boxes.text:GetText(), "Mine", "what you typed stays")
      assertEqual(ed().boxes.time:GetText(), "0:55.0", "the rest follows")
      Window.Close()
      _G.RoomForty_Data.plans[1].cds.a = nil
      said = {}
      reopen()
      assertFalse(Editor.IsOpen())
      assertEqual(said[1], DISCARDED)
      Window.Close()
      reopen()
      assertEqual(#said, 1, "said once")
    end)

    editorTest("6.1b editor: opening the kept draft's line goes on where you were", function()
      open()
      editLine("cd:a")
      typeIn("text", "Half done")
      MRF.EncounterBus.StartPull(10, "x") -- the window stays open
      MRF.EncounterBus.ResetForTests() -- it ran out and nobody pulled
      E.CancelTest()
      assertFalse(Editor.IsOpen())
      editLine("cd:a")
      assertEqual(ed().boxes.text:GetText(), "Half done")
      press(ed().cancelBtn)
      press(ed().discardBtn)
      Window.Close()
      reopen()
      assertFalse(Editor.IsOpen(), "discarded by choice: gone")
    end)

    editorTest("6.1b editor: the toolbar's boss, difficulty and X ask before changes go", function()
      local _, ui = open()
      addAt(90)
      ui.bossDrop:SetValue(3421)
      assertEqual(Window.GetState().encounterId, 3421, "an unchanged one just closes")
      assertFalse(Editor.IsOpen())
      open()
      addAt(90)
      typeIn("text", "Typed")
      ui.bossDrop:SetValue(3420)
      ui.diffDrop:SetValue(16)
      assertFalse(ed().ask:IsShown(), "the shown one: nothing to ask")
      ui.bossDrop:SetValue(3421)
      assertTrue(ed().ask:IsShown())
      assertEqual(Window.GetState().encounterId, 3420)
      assertEqual(ui.bossDrop:GetValue(), 3420, "still named while it asks")
      press(ed().keepBtn)
      ui.diffDrop:SetValue(15)
      assertTrue(ed().ask:IsShown())
      assertEqual(ui.diffDrop:GetValue(), 16)
      press(ed().discardBtn)
      assertEqual(Window.GetState().difficultyId, 15)
      assertFalse(Editor.IsOpen())
      open()
      addAt(90)
      typeIn("text", "Typed")
      press(ui.frame.closeBtn)
      assertTrue(Window.IsOpen() and ed().ask:IsShown(), "the X asks")
      press(ed().discardBtn)
      assertFalse(Window.IsOpen())
      reopen()
      assertFalse(Editor.IsOpen(), "discarded by choice: not kept")
      assertEqual(#said, 0)
      addAt(90)
      press(ui.frame.closeBtn)
      assertFalse(Window.IsOpen(), "unchanged: the X just closes")
    end)

    editorTest("6.1b editor: nothing opens in combat or while a pull counts down", function()
      local _, ui = open()
      _G.InCombatLockdown = function() return true end
      Editor.OpenNew(90)
      Editor.OpenLine(line("cd:a"))
      _G.InCombatLockdown = function() return false end
      assertFalse(Editor.IsOpen(), "it never opens in combat")
      MRF.EncounterBus.StartPull(60, "x") -- outlasts the clicks below
      doubleAt(emptySpot(90))
      assertFalse(Editor.IsOpen())
      assertEqual(ui.help:GetText(), "A pull timer is running.")
      doubleAt(chipAt("cd:a"))
      assertFalse(Editor.IsOpen())
      assertEqual(Edit.Frames().info:GetText(), "A pull timer is running.")
      click("cd:a")
      press(Edit.Frames().editBtn)
      assertFalse(Editor.IsOpen())
      endPull()
      press(Edit.Frames().editBtn)
      assertTrue(Editor.IsOpen())
    end)

    editorTest("6.1b editor: another line or Simulate asks before a changed draft goes", function()
      open()
      addAt(90)
      typeIn("text", "Keep me")
      doubleAt(chipAt("cd:a"))
      assertEqual(ed().title:GetText(), "New reminder")
      assertTrue(ed().ask:IsShown())
      press(ed().discardBtn)
      assertEqual(ed().title:GetText(), "Edit plan line")
      typeIn("text", "Changed")
      press(Edit.Frames().simBtn)
      assertFalse(E.IsSimulating())
      assertTrue(ed().ask:IsShown())
      press(ed().discardBtn)
      assertTrue(E.IsSimulating())
      assertFalse(Editor.IsOpen())
      press(Edit.Frames().simBtn)
      editLine("cd:a")
      press(Edit.Frames().simBtn)
      assertTrue(E.IsSimulating(), "an unchanged one just closes")
      assertFalse(Editor.IsOpen())
      doubleAt(emptySpot(90))
      assertFalse(Editor.IsOpen(), "locked while it plays")
      press(Edit.Frames().simBtn)
      editLine("cd:a")
      typeIn("text", "Unsaved")
      doubleAt(chipAt("cd:b"))
      assertTrue(ed().ask:IsShown())
      assertTrue(pressEscape())
      assertFalse(Editor.IsOpen(), "Escape at the question discards and opens nothing else")
      assertEqual(writes, 0)
    end)

    editorTest("6.1b editor: data changing under it keeps what you typed and follows the rest", function()
      local state = open()
      editLine("cd:a")
      typeIn("text", "Typed")
      dragBy("cd:a", 20)
      release()
      assertEqual(ed().boxes.time:GetText(), "1:00.0", "the dragged time")
      assertEqual(ed().boxes.text:GetText(), "Typed")
      press(ed().saveBtn)
      assertSame(bucket().overrides["cd:a"], { offset = 20, text = "Typed" })
      editLine("cd:a")
      typeIn("text", "Gone soon")
      _G.RoomForty_Data.plans[1].cds.a = nil
      MRF.FireCallback("PLAN_UPDATED", 3420, 16)
      assertFalse(Editor.IsOpen())
      assertEqual(#said, 1)
    end)

    editorTest("6.1b editor: Alt-drag copies and leaves the original", function()
      local state = open()
      alt = true
      dragBy("cd:a", 20)
      assertTrue(string.find(Edit.Frames().badgeText:GetText(), "Copy", 1, true) ~= nil)
      assertEqual(writes, 0)
      release()
      alt = false
      assertEqual(writes, 1)
      assertEqual(reloads, 1)
      near(line("cd:a").absT, 40)
      assertEqual(bucket().overrides["cd:a"], nil)
      local entry = customs()[1]
      assertEqual(entry.t, 60)
      assertEqual(entry.spellId, 31821)
      assertEqual(entry.text, "Alpha")
      assertEqual(Edit.GetSelected().id, entry.id)
      assertEqual(Edit.History():CanUndo(KEY), "Copy Alpha")
      Edit.Undo()
      assertEqual(#customs(), 0)
    end)

    editorTest("6.1b editor: middle-click and Delete remove your own lines, with an Undo note for 6 s", function()
      open()
      local id = own({ text = "Potion" }, 70)
      mouse(select(1, chipAt("cd:a")), select(2, chipAt("cd:a")), "MiddleButton")
      assertEqual(writes, 0, "a plan line stays")
      assertEqual(Edit.Frames().info:GetText() ~= nil, true)
      local x, y = chipAt(id)
      mouse(x, y, "MiddleButton")
      assertEqual(writes, 1)
      assertEqual(#customs(), 0)
      local toast = ed().toast
      assertTrue(toast:IsShown())
      press(ed().toastUndo)
      assertEqual(#customs(), 1)
      assertFalse(toast:IsShown())
      assertEqual(toast:GetScript("OnUpdate"), nil)

      click(id)
      assertTrue(Edit.Frames().deleteBtn:IsShown())
      assertFalse(Edit.Frames().resetBtn:IsShown())
      press(Edit.Frames().deleteBtn)
      assertEqual(#customs(), 0)
      assertTrue(toast:IsShown())
      toast:Fire("OnUpdate", 5)
      assertTrue(toast:IsShown())
      toast:Fire("OnUpdate", 1.1)
      assertFalse(toast:IsShown())
      assertEqual(toast:GetScript("OnUpdate"), nil)
      Edit.Undo()

      editLine(id)
      assertTrue(ed().deleteBtn:IsShown())
      press(ed().deleteBtn)
      assertFalse(Editor.IsOpen())
      assertEqual(#customs(), 0)
      assertTrue(toast:IsShown())
      click("cd:a")
      press(Edit.Frames().hideBtn)
      assertFalse(toast:IsShown(), "another edit: its Undo would reverse the wrong one")
      click("cd:b")
      assertFalse(Edit.Frames().deleteBtn:IsShown(), "a plan line can't be deleted")
    end)

    -- Evi's in-game notes of 12-24.
    local function withItems(fn)
      local names = { [5512] = "Healthstone", [211880] = "Healing Potion", [300] = "On-use Trinket" }
      local real = { _G.C_Item, _G.C_Container, _G.GetInventoryItemID, _G.NUM_BAG_SLOTS }
      local asked = {}
      _G.NUM_BAG_SLOTS = 1
      _G.C_Item = {
        GetItemNameByID = function(id) return names[id] end,
        GetItemIconByID = function(id) return "itex" .. id end,
        RequestLoadItemDataByID = function(id) asked[#asked + 1] = id end,
        GetItemSpell = function(id) if id ~= 777 and id ~= 301 then return "Use", 1 end end,
        GetItemInfoInstant = function(id) return id, "", "", "", "itex" .. id, id == 6948 and 15 or 0 end,
      }
      local bags = { [0] = { 211880, 777, 6948 }, [1] = { 211880 } } -- 777: no use, 6948: a hearthstone, not a consumable
      _G.C_Container = {
        GetContainerNumSlots = function(bag) return 4 end,
        GetContainerItemInfo = function(bag, slot)
          local id = bags[bag][slot]
          return id and { itemID = id, iconFileID = "itex" .. id, itemName = names[id] } or nil
        end,
      }
      _G.GetInventoryItemID = function(_, slot) return slot == 13 and 300 or slot == 14 and 301 or nil end
      local ok, err = pcall(fn, names, asked)
      _G.C_Item, _G.C_Container, _G.GetInventoryItemID, _G.NUM_BAG_SLOTS = real[1], real[2], real[3], real[4]
      if not ok then error(err, 0) end
    end

    editorTest("QA 12-24: an item from your bags is a reminder with its own icon and name", function()
      withItems(function(names)
        open()
        addAt(90)
        assertEqual(ed().pickBtn.label:GetText(), "Spellbook")
        typeIn("spell", "642")
        press(ed().kindItem)
        assertEqual(ed().boxes.spell:GetText(), "", "a spell's ID is no item's")
        assertEqual(ed().pickBtn.label:GetText(), "Bags")
        assertTrue(ed().pickBtn:IsShown())
        press(ed().pickBtn)
        local rows, got = MRem.TimelineSpellbook.Frames().spellRows, {}
        for i = 1, #rows do if rows[i]:IsShown() then got[#got + 1] = rows[i].text:GetText() end end
        assertEqual(table.concat(got, ", "), "Healing Potion, Healthstone, On-use Trinket", "once each, only what can be used")
        rows[2]:Fire("OnClick")
        assertEqual(ed().boxes.spell:GetText(), "5512")
        assertEqual(ed().hints.spell:GetText(), "Healthstone")
        assertTrue(string.find(ed().preview.big.label:GetText(), "|Titex5512:", 1, true) ~= nil, "the preview has the icon")
        assertTrue(string.find(ed().preview.big.label:GetText(), "Healthstone  (8)", 1, true) ~= nil)
        press(ed().saveBtn)
        assertSame(extras(customs()[1]), { itemId = 5512, text = "Healthstone" })

        -- On the timeline it has a lane of its own, and what plays carries the item.
        local _, ui = Window.GetState()
        local lane
        for _, row in ipairs(ui.layout.rows) do if row.itemId == 5512 then lane = row end end
        assertEqual(lane.label, "Healthstone")
        assertEqual(ui.model.own[1].itemId, 5512)
        assertEqual(MRF.Theme.ResolveReminderIcon(nil, "Healthstone", 5512), "itex5512")

        -- Another item takes its own name along; back to a spell drops the item.
        local id = customs()[1].id
        editLine(id)
        typeIn("spell", "211880")
        assertEqual(ed().boxes.text:GetText(), "")
        press(ed().saveBtn)
        assertSame(extras(customs()[1]), { itemId = 211880, text = "Healing Potion" })
        editLine(id)
        press(ed().kindSpell)
        typeIn("spell", "642")
        press(ed().saveBtn)
        assertSame(extras(customs()[1]), { spellId = 642 })
        Edit.Undo()
        assertSame(extras(customs()[1]), { itemId = 211880, text = "Healing Potion" })

        -- Switching the kind with no ID is no change to ask about.
        press(Edit.Frames().undoBtn or { Fire = function() end })
        addAt(120)
        press(ed().kindItem)
        assertFalse(Editor.IsDirty())
      end)
    end)

    -- Everything the editor can do, set on `id`; returns the values it should store.
    local function setAll()
      typeIn("text", "Mine")
      typeIn("spell", "31884")
      typeIn("duration", "12")
      ed().drops.display:SetValue("circle")
      press(classSwatch("MAGE"))
      press(ed().toggles.spec)
      press(ed().toggles.voice)
      typeIn("tts", "say it")
      typeIn("early", "1.5")
      ed().drops.sound:SetValue(MRF.Theme.ListSounds()[1])
      ed().drops.countdown:SetValue("3")
      typeIn("glow", "Mate Bob-Area52")
      return {
        text = "Mine", spellId = 31884, duration = 12, displayType = "circle", colors = classList("MAGE"), tag = "65",
        ttsDisabled = true, ttsText = "say it", ttsTimer = 1.5, soundName = MRF.Theme.ListSounds()[1], countdown = 3,
        glowUnits = { "Mate", "Bob-Area52" },
      }
    end

    editorTest("QA 12-24: a plan line has the whole form of a new reminder, and every field saves, plays and resets", function()
      local spec = 65
      _G.GetSpecialization = function() return 1 end
      _G.GetSpecializationInfo = function() return spec, "Holy", nil, nil, "HEALER" end
      open()
      -- The same rows and sections as a new reminder's.
      local function form()
        local on = {}
        for i, row in ipairs(ed().rows) do on[i] = tostring(row ~= ed().noteRow and row:IsShown()) end
        return table.concat(on, " ")
      end
      addAt(150)
      local new = form()
      press(ed().cancelBtn)
      editLine("cd:a")
      assertEqual(form(), new)

      local want = setAll()
      press(ed().saveBtn)
      assertEqual(writes, 1)
      assertSame(bucket().overrides["cd:a"], want)
      assertEqual(#customs(), 0, "still the plan's line")

      -- What plays has all of it; the teammate's and the shared plan have none.
      local function played()
        local _, ui = Window.GetState()
        local out = {}
        for _, entry in ipairs((PM.CompilePlan(ui.model.plan, ui.model.timeline, MRF.GetPlayerIdentity(), { db = _G.RoomFortyDB, bossKey = KEY }))) do out[entry.id] = entry end
        return out
      end
      local entry = played()["cd:a"]
      for field, value in pairs(want) do
        if field ~= "tag" then assertTrue(sameTable(entry[field], value), field) end
      end
      assertEqual(_G.RoomForty_Data.plans[1].cds.a.spellId, 31821)
      spec = 66
      assertEqual(played()["cd:a"], nil, "not on another spec")
      assertTrue(played()["cd:b"] ~= nil)
      Window.Rebuild()
      local _, ui = Window.GetState()
      local shownLine
      for _, l in ipairs(ui.model.mine) do if l.id == "cd:a" then shownLine = l end end
      assertTrue(shownLine.otherSpec, "but still there to change")
      assertEqual(ui.model._cooldowns[shownLine], nil, "a cooldown not used now doesn't recharge")
      spec = 65
      Window.Rebuild()

      -- It opens as it was saved, and emptied fields go back to the plan's.
      writes = 0
      editLine("cd:a")
      assertFalse(Editor.IsDirty())
      typeIn("spell", "")
      assertEqual(ed().hints.spell:GetText(), "Aura Mastery", "the plan's spell")
      typeIn("text", "")
      typeIn("duration", "")
      ed().drops.display:SetValue("")
      press(ed().colorReset)
      press(ed().toggles.spec)
      press(ed().toggles.voice)
      typeIn("tts", "")
      typeIn("early", "")
      ed().drops.sound:SetValue("")
      ed().drops.countdown:SetValue("")
      typeIn("glow", "")
      press(ed().saveBtn)
      assertEqual(writes, 1)
      assertTrue(bucket().overrides["cd:a"] == nil, show(bucket().overrides))
      Edit.Undo()
      assertSame(bucket().overrides["cd:a"], want)
    end)

    editorTest("QA 12-24: a plan line named after its spell follows a new spell or item, a noted one keeps its note", function()
      withItems(function()
        open()
        _G.RoomForty_Data.plans[1].cds.a.note = nil
        MRF.FireCallback("PLAN_UPDATED", 3420, 16)
        editLine("cd:a")
        assertEqual(ed().boxes.text:GetText(), "Aura Mastery")
        typeIn("spell", "642")
        press(ed().saveBtn)
        assertSame(bucket().overrides["cd:a"], { spellId = 642 })
        local function line(id)
          local _, ui = Window.GetState()
          for _, l in ipairs(ui.model.mine) do if l.id == id then return l end end
        end
        assertEqual(line("cd:a").text, "Divine Shield")
        editLine("cd:a")
        assertFalse(Editor.IsDirty())
        press(ed().kindItem)
        typeIn("spell", "5512")
        press(ed().saveBtn)
        assertSame(bucket().overrides["cd:a"], { itemId = 5512, text = "Healthstone" })
        assertEqual(line("cd:a").itemId, 5512)
        assertEqual(line("cd:a").spellId, nil)
        editLine("cd:b") -- "Bravo"
        press(ed().kindItem)
        typeIn("spell", "5512")
        press(ed().saveBtn)
        assertSame(bucket().overrides["cd:b"], { itemId = 5512 })
        assertEqual(line("cd:b").text, "Bravo")
        assertEqual(select(2, Canvas.Changes(line("cd:b"))), true, "marked as edited, as only its spell changed")
      end)
    end)

    editorTest("QA 12-24: an item the client doesn't know yet is named once it loads", function()
      withItems(function(names, asked)
        open()
        own({ itemId = 999 }, 90)
        local _, ui = Window.GetState()
        local function label()
          for _, row in ipairs(ui.layout.rows) do if row.itemId == 999 then return row.label end end
        end
        assertEqual(label(), "Item #999")
        assertEqual(table.concat(asked, " "), "999", "asked for once")
        names[999] = "New Potion"
        ui.frame:GetScript("OnEvent")(ui.frame, "ITEM_DATA_LOAD_RESULT", 999, true)
        Window.Rebuild()
        assertEqual(label(), "New Potion")
        assertEqual(PM.awaitedItems[999], nil)
      end)
    end)

    editorTest("QA 12-24: the color wheel colors the draft it was opened for, and Cancel puts it back", function()
      local info, rgb, shown = nil, { 1, 0, 0 }, false
      local wheel = {
        SetupColorPickerAndShow = function(self, i) info, shown = i, true i.swatchFunc() end, -- the game calls it while it opens
        GetColorRGB = function() return rgb[1], rgb[2], rgb[3] end,
        IsShown = function() return shown end, Hide = function() shown = false end,
        SetFrameStrata = function() end, Raise = function() end,
      }
      _G.ColorPickerFrame = wheel
      local ok, err = pcall(function()
        open()
        addAt(90)
        typeIn("text", "Soak")
        assertFalse(ed().colorReset:IsShown(), "white is simply where it starts")
        press(ed().colorBtn)
        assertFalse(ed().colorReset:IsShown(), "opening it picks nothing")
        rgb = { 0.5, 0.25, 1 }
        info.swatchFunc()
        assertTrue(ed().colorReset:IsShown())
        info.cancelFunc()
        assertFalse(ed().colorReset:IsShown())
        info.swatchFunc()
        press(ed().saveBtn)
        assertFalse(shown, "it goes with the editor")
        assertSame(customs()[1].colors, { 128 / 255, 64 / 255, 1, 1 })
        info.swatchFunc()
        addAt(120)
        info.swatchFunc()
        assertFalse(ed().colorReset:IsShown(), "an old wheel can't color another reminder")
        press(ed().cancelBtn)
        editLine(customs()[1].id)
        press(ed().colorReset)
        press(ed().saveBtn)
        assertEqual(customs()[1].colors, nil)
      end)
      _G.ColorPickerFrame = nil
      if not ok then error(err, 0) end
    end)

    editorTest("QA 12-24: a click on a raider's name folds their spells into one lane", function()
      open()
      local state, ui = Window.GetState()
      local function caster()
        for _, row in ipairs(ui.layout.rows) do if row.foldKey then return row end end
      end
      local before = #ui.layout.rows
      local row = caster()
      assertEqual(row.kind, "caster")
      mouse(20, row.y - state.scrollY + 4)
      ui.mouse:Fire("OnUpdate")
      Window.Rebuild()
      assertEqual(caster().kind, "lines")
      assertTrue(#ui.layout.rows < before)
      mouse(Canvas.NAMES_W + TM.TimeToX(state.view, 330), caster().y - state.scrollY + 4)
      Window.Rebuild()
      assertEqual(caster().kind, "lines", "a click on the lane doesn't fold")
      mouse(20, caster().y - state.scrollY + 4)
      Window.Rebuild()
      assertEqual(#ui.layout.rows, before)
      state.collapsed = { others = true }
    end)

    editorTest("QA 12-24: the start point's tag hides the ruler time under it", function()
      local _, ui = open()
      local function times()
        local out = {}
        for _, fs in ipairs(ui.renderer.surfaces[3].pools.text.items) do
          if fs:IsShown() then out[fs:GetText() or ""] = true end
        end
        return out
      end
      local w = Edit.Frames()
      local state = Window.GetState()
      local function start(t)
        pointAt(Canvas.NAMES_W + TM.TimeToX(state.view, t), -10)
        held = true
        w.ruler:Fire("OnMouseDown", "LeftButton")
        held = false
        w.ruler:Fire("OnMouseUp", "LeftButton")
        Window.Rebuild()
      end
      start(0)
      assertEqual(times()["0:00"], nil)
      assertTrue(times()["1:00"])
      start(60)
      assertTrue(times()["0:00"])
      assertEqual(times()["1:00"], nil)
    end)

    editorTest("6.1b editor: the preview follows the style and color, loops, and stops with the editor", function()
      open()
      addAt(90)
      typeIn("text", "Soak")
      local p = ed().preview
      assertTrue(p.big:IsShown(), "Big Text + Icon is the default")
      assertEqual(p.big.label:GetText(), "Soak  (8)")
      ed().drops.display:SetValue("bar")
      assertTrue(p.bar:IsShown())
      assertEqual(p.bar.label:GetText(), "Soak")
      assertEqual(p.bar.timer:GetText(), "8")
      clock = clock + 6.5
      p:Fire("OnUpdate", 0.02)
      assertEqual(p.bar.timer:GetText(), "1.5")
      clock = clock + 2
      p:Fire("OnUpdate", 0.02)
      assertEqual(p.bar.timer:GetText(), "NOW!")
      for _, mode in ipairs({ "icon", "text", "circle", "bar" }) do
        ed().drops.display:SetValue(mode)
        assertEqual(p.bar:IsShown(), mode == "bar", mode)
        assertEqual(p.icon:IsShown(), mode == "icon", mode)
        assertEqual(p.big:IsShown(), mode == "text", mode)
        assertEqual(p.cell:IsShown(), mode == "circle", mode)
      end
      ed().drops.display:SetValue("circle")
      assertEqual(p.cell.label:GetText(), "Soak (8)")
      assertTrue(p.cell.ring._dur == 8)
      press(classSwatch("HUNTER"))
      assertSame(p.cell.ring._swipeColor, classList("HUNTER"))
      assertEqual(ed().caption:GetText(), "No spoken countdown", "off until you ask for it")
      MRF.Profile.SetOverride("audio.warnStyle", "sound")
      typeIn("text", "Potion")
      assertEqual(ed().caption:GetText(), "Warning sound from 5", "the sound still comes before every line")
      MRF.Profile.SetOverride("audio.warnStyle", "countdown")
      ed().drops.countdown:SetValue("5")
      assertEqual(ed().caption:GetText(), "Spoken countdown from 5")
      typeIn("text", "Soak now")
      press(ed().saveBtn)
      assertEqual(p:GetScript("OnUpdate"), nil)
    end)

    editorTest("6.1b editor: Play gives the draft's cue once, and Stop cuts the speech", function()
      open()
      local Audio = MRF.Audio
      local realPlay, realStop, realHas = Audio.PlayCue, Audio.StopSpeech, Audio.HasSpeech
      local cue, stops, speaking = nil, 0, true
      Audio.PlayCue = function(opts) cue = opts return "tts" end
      Audio.StopSpeech = function(owner) assertEqual(owner, cue.owner) stops = stops + 1 speaking = false end
      Audio.HasSpeech = function(owner) return speaking and owner == cue.owner end
      local ok, err = pcall(function()
        addAt(90)
        typeIn("text", "Use {rt1} stone")
        press(ed().playBtn)
        assertSame(cue, { module = "Reminders", ttsText = "Use Star stone", ttsDisabled = false, owner = "editor" })
        assertEqual(ed().playBtn.label:GetText(), "Stop")
        press(ed().playBtn)
        assertEqual(stops, 1)
        assertEqual(ed().playBtn.label:GetText(), "Play")
        speaking = true
        typeIn("tts", "drink")
        press(ed().toggles.voice)
        press(ed().playBtn)
        assertEqual(cue.ttsText, "drink")
        assertEqual(cue.ttsDisabled, true)
        speaking = false
        ed().preview:Fire("OnUpdate", 0.02)
        assertEqual(ed().playBtn.label:GetText(), "Play", "back once it has spoken")
        Audio.PlayCue = function() return nil end
        press(ed().playBtn)
        assertEqual(ed().message:GetText(), "Nothing played: sound is off in /tk settings.")
        Audio.PlayCue = function() return "tts" end
        speaking, stops = true, 0
        press(ed().playBtn)
        MRF.FireCallback("PULL_STARTED", 10)
        assertFalse(Editor.IsOpen())
        assertEqual(stops, 1, "a forced close stops ours, so the pull's callouts needn't wait")
        MRF.FireCallback("PULL_STARTED", 0)
        E.CancelTest()
        addAt(90)
        speaking = true
        press(ed().playBtn)
        press(ed().cancelBtn)
        press(ed().discardBtn) -- the kept draft had come back
        assertEqual(stops, 2, "closing it yourself stops what it was saying")
      end)
      Audio.PlayCue, Audio.StopSpeech, Audio.HasSpeech = realPlay, realStop, realHas
      if not ok then error(err, 0) end
    end)

    editorTest("6.1b editor: your spellbook lists the active spells you know, filtered, and fills the ID", function()
      local realBook, realEnum = _G.C_SpellBook, _G.Enum
      _G.Enum = { SpellBookSpellBank = { Player = 0 }, SpellBookItemType = { Spell = 1, FutureSpell = 2 } }
      local items = {
        { itemType = 1, spellID = 642, name = "Divine Shield", iconID = 1 },
        { itemType = 1, spellID = 31821, name = "Aura Mastery", iconID = 2 },
        { itemType = 1, spellID = 99, name = "A passive", isPassive = true },
        { itemType = 2, spellID = 98, name = "Not learned" },
        { itemType = 1, spellID = 97, name = "Other spec", isOffSpec = true },
        { itemType = 1, spellID = 96, name = "From a hidden tab" },
      }
      local reads = 0
      _G.C_SpellBook = {
        GetNumSpellBookSkillLines = function() return 2 end,
        GetSpellBookSkillLineInfo = function(i)
          if i == 1 then return { itemIndexOffset = 0, numSpellBookItems = 5, offSpecID = 0 } end -- 0 or nil: your spec (#318 A4)
          return { itemIndexOffset = 5, numSpellBookItems = 1, offSpecID = 70 }
        end,
        GetSpellBookItemInfo = function(slot, bank)
          assert(bank == 0)
          reads = reads + 1
          return items[slot]
        end,
      }
      local ok, err = pcall(function()
        open()
        addAt(90)
        assertEqual(reads, 5)
        assertTrue(ed().pickBtn:IsShown())
        press(ed().pickBtn)
        local list = MRem.TimelineSpellbook.Frames()
        local rows = list.spellRows
        assertEqual(rows[1].text:GetText(), "Aura Mastery")
        assertEqual(rows[2].text:GetText(), "Divine Shield")
        assertFalse(rows[3] ~= nil and rows[3]:IsShown())
        list.filter:SetText("shie")
        list.filter:Fire("OnTextChanged", true)
        assertEqual(rows[1].text:GetText(), "Divine Shield")
        assertFalse(rows[2]:IsShown())
        list.filter:SetFocus()
        assertTrue(pressEscape())
        assertFalse(list.picker:IsShown())
        assertFalse(list.filter:HasFocus(), "Escape gives the keys back")
        assertTrue(Editor.IsOpen(), "Escape closes the list first")
        press(ed().pickBtn)
        press(ed().cancelBtn)
        assertFalse(list.picker:IsShown(), "so do Cancel and the X")
        assertTrue(Editor.IsOpen())
        press(ed().pickBtn)
        list.filter:SetFocus()
        rows[1]:Fire("OnClick")
        assertFalse(list.picker:IsShown())
        assertFalse(list.filter:HasFocus(), "a pick gives the keys back")
        assertEqual(ed().boxes.spell:GetText(), "31821")
        assertEqual(ed().hints.spell:GetText(), "Aura Mastery")
        assertEqual(reads, 5, "read once per open")
        press(ed().saveBtn)
        assertEqual(customs()[1].spellId, 31821)
        for _, way in ipairs({
          function() Window.Close() end,
          function() windowEvent("PLAYER_REGEN_DISABLED") end,
        }) do
          reopen()
          addAt(120)
          press(ed().pickBtn)
          list.filter:SetFocus()
          way()
          assertFalse(list.filter:HasFocus(), "a forced close too")
        end
        reopen()
        -- With the whole UI hidden first (Alt-Z) the list gets no second OnHide.
        addAt(120)
        press(ed().pickBtn)
        list.filter:SetFocus()
        local onHide = list.picker:GetScript("OnHide")
        list.picker:SetScript("OnHide", nil)
        Window.Close()
        list.picker:SetScript("OnHide", onHide)
        assertFalse(list.filter:HasFocus())
        reopen()
        -- Secret values are never listed.
        _G.issecretvalue = function(v) return v == "Secret name" or v == 4242 end
        items[1], items[2] = { itemType = 1, spellID = 642, name = "Secret name" }, { itemType = 1, spellID = 4242, name = "Secret id" }
        addAt(150)
        assertFalse(ed().pickBtn:IsShown(), "nothing left to offer")
        press(ed().cancelBtn)
        _G.issecretvalue = nil
        -- A surprise from the API leaves the ID box.
        _G.C_SpellBook.GetNumSpellBookSkillLines = function() error("changed") end
        addAt(120)
        assertFalse(ed().pickBtn:IsShown())
      end)
      _G.C_SpellBook, _G.Enum, _G.issecretvalue = realBook, realEnum, nil
      if not ok then error(err, 0) end
    end)

    editorTest("6.1b editor: Tab goes round the boxes on show, and Enter only commits", function()
      open()
      editLine("cd:a")
      local b = ed().boxes
      b.time:SetFocus()
      b.time:Fire("OnTabPressed")
      assertTrue(b.text:HasFocus())
      b.text:Fire("OnTabPressed")
      assertTrue(b.spell:HasFocus())
      b.spell:Fire("OnTabPressed")
      assertTrue(b.duration:HasFocus())
      b.duration:Fire("OnTabPressed")
      assertTrue(b.tts:HasFocus())
      b.tts:Fire("OnTabPressed")
      assertTrue(b.early:HasFocus())
      b.early:Fire("OnTabPressed")
      assertTrue(b.time:HasFocus(), "the box in the folded Glow section is passed over")
      shift = true
      b.time:Fire("OnTabPressed")
      b.early:Fire("OnTabPressed")
      b.tts:Fire("OnTabPressed")
      assertTrue(b.duration:HasFocus())
      b.duration:Fire("OnTabPressed")
      b.spell:Fire("OnTabPressed")
      shift = false
      assertTrue(b.text:HasFocus())
      typeIn("text", "Entered")
      b.text:Fire("OnEnterPressed")
      assertFalse(b.text:HasFocus())
      assertTrue(Editor.IsOpen())
      assertEqual(writes, 0, "Enter never saves")
    end)

    editorTest("6.1b editor: a long spell id and a decimal duration reopen as stored", function()
      open()
      local id = own({ spellId = 1241275, text = "Big id", duration = 12.5 }, 70)
      editLine(id)
      assertEqual(ed().boxes.spell:GetText(), "1241275")
      assertEqual(ed().boxes.duration:GetText(), "12.5")
      assertFalse(Editor.IsDirty())
      assertTrue(ed().saveBtn._enabled)
      typeIn("spell", "1241276")
      typeIn("duration", "9")
      press(ed().saveBtn)
      assertEqual(customs()[1].spellId, 1241276)
      assertEqual(customs()[1].duration, 9)
    end)

    editorTest("6.1b editor: a style turned off in /tk is flagged under Display", function()
      open()
      addAt(90)
      typeIn("text", "x")
      assertFalse(ed().offRow:IsShown())
      MRF.Profile.SetOverride("reminders.groupCirclesEnabled", false)
      ed().drops.display:SetValue("circle")
      assertTrue(ed().offRow:IsShown())
      assertEqual(ed().off:GetText(), "Circles are turned off in /tk, so this won't show.")
      ed().drops.display:SetValue("bar")
      assertFalse(ed().offRow:IsShown())
      for key, case in pairs({
        bar = { "reminders.groupBarsEnabled", "Bars are" }, icon = { "reminders.groupIconsEnabled", "Icons are" },
        text = { "reminders.groupTextEnabled", "Big Text is" },
      }) do
        MRF.Profile.SetOverride(case[1], false)
        ed().drops.display:SetValue(key)
        assertEqual(ed().off:GetText(), case[2] .. " turned off in /tk, so this won't show.")
        MRF.Profile.SetOverride(case[1], true)
      end
      -- The default resolves to one that is off, on a plan line too.
      MRF.Profile.SetOverride("reminders.displayMode", "circle")
      ed().drops.display:SetValue("")
      assertTrue(ed().offRow:IsShown())
      press(ed().cancelBtn)
      press(ed().discardBtn)
      editLine("cd:a")
      assertTrue(ed().offRow:IsShown(), "a plan line shows in the default style")
      MRF.Profile.SetOverride("reminders.groupCirclesEnabled", true)
      MRF.Profile.SetOverride("reminders.displayMode", "bar")
    end)

    editorTest("6.1b editor: a copy that only had its spell's name follows a new spell", function()
      open()
      _G.RoomForty_Data.plans[1].cds.a.note = nil
      Window.Rebuild()
      assertEqual(line("cd:a").text, "Aura Mastery")
      writes, reloads = 0, 0
      alt = true
      dragBy("cd:a", 20)
      release()
      alt = false
      local entry = customs()[1]
      assertEqual(entry.text, nil)
      editLine(entry.id)
      assertEqual(ed().boxes.text:GetText(), "")
      typeIn("spell", "642")
      assertEqual(ed().preview.label, "Divine Shield")
      press(ed().saveBtn)
      assertEqual(line(entry.id).text, "Divine Shield")
      -- Your own line's copy too, and a text of your own stays.
      local _, ui = Window.GetState()
      local named = own({ spellId = 642, text = "Divine Shield" }, 70)
      local record = TM.Duplicate(ui.model, line(named), 80)
      Window.Rebuild()
      local copies = {}
      for _, c in ipairs(customs()) do copies[c.id] = c end
      assertEqual(copies[record.id].text, nil)
    end)

    editorTest("6.1b editor: your own line tagged for your spec still spends your cooldown", function()
      _G.GetSpecialization = function() return 1 end
      _G.GetSpecializationInfo = function() return 65, "Holy" end
      open()
      local mine = own({ spellId = 642, text = "Bubble", tag = "65" }, 70)
      local again = own({ spellId = 642, text = "Bubble again", tag = "65" }, 90)
      local other = own({ spellId = 642, text = "Other spec", tag = "70" }, 100)
      local _, ui = Window.GetState()
      local out = Canvas.Cooldowns(ui.model.own, ui.identity.key)
      assertTrue(out[line(mine)] ~= nil, "it recharges")
      assertTrue(out[line(again)].onCooldown or out[line(again)].spentTooSoon or out[line(mine)].spentTooSoon,
        "two uses too close are flagged")
      assertEqual(out[line(other)], nil, "another spec's doesn't play now")
    end)

    editorTest("6.1b editor: closing leaves no box holding the keys", function()
      open()
      addAt(90)
      assertTrue(ed().boxes.text:HasFocus(), "a new reminder starts at its text")
      ed().boxes.text:SetCursorPosition(5)
      press(ed().cancelBtn)
      assertFalse(ed().boxes.text:HasFocus())
      addAt(90)
      assertEqual(ed().boxes.text._cursor, 0, "from the start again, though the text is the same")
      press(ed().cancelBtn)
      editLine("cd:a")
      assertFalse(ed().boxes.text:HasFocus(), "only a new one")
      ed().boxes.time:SetFocus()
      Window.Close()
      assertFalse(ed().boxes.time:HasFocus())
    end)

    editorTest("6.1b editor: the first selection under an open editor leaves it first to Escape", function()
      open()
      addAt(90)
      assertEqual(Edit.GetSelected(), nil)
      click("cd:b")
      assertTrue(pressEscape())
      assertFalse(Editor.IsOpen(), "the editor, not the selection")
      assertEqual(Edit.GetSelected().id, "cd:b")
    end)

    editorTest("6.1b editor: nothing is saved or deleted once the lockdown has started", function()
      open()
      local id = own({ text = "Potion" }, 70)
      local spare = own({ text = "Spare" }, 90)
      local ref = { id = spare, bucketKey = line(spare).bucketKey }
      editLine(id)
      typeIn("text", "Flask")
      _G.InCombatLockdown = function() return true end
      press(ed().saveBtn)
      Editor.Save()
      assertEqual(Editor.DeleteLine(ref), false)
      _G.InCombatLockdown = function() return false end
      assertEqual(writes, 0)
      assertEqual(#customs(), 2)
      assertEqual(customs()[1].text, "Potion")
      assertTrue(Editor.IsOpen())
    end)

    editorTest("6.1b editor: an Alt-drag copy of a line in an unreached phase stops at its start", function()
      open()
      _G.RoomForty_Data.plans[1].cds.b = { row = "r1", spellId = 642, t = 160, ph = 2, pt = 10, timer = "phase", note = "Bravo" }
      Window.Rebuild()
      assertTrue(line("cd:b").phaseMissing)
      writes, reloads = 0, 0
      alt = true
      dragBy("cd:b", -60)
      local badge = Edit.Frames().badgeText:GetText()
      assertTrue(string.find(badge, "2:30", 1, true) ~= nil, "the ghost stops too: " .. badge)
      release()
      alt = false
      assertEqual(customs()[1].ph, 2)
      assertEqual(customs()[1].pt, 0)
    end)

    editorTest("6.1b editor: an edit kept beside your own line is what the editor shows", function()
      open()
      local id = own({ text = "Stored" }, 70)
      bucket().overrides[id] = { text = "Changed elsewhere" }
      Window.Rebuild()
      editLine(id)
      assertEqual(ed().boxes.text:GetText(), "Changed elsewhere")
    end)

    editorTest("6.1b editor: seconds are one or two digits, and the same time is no change", function()
      assertEqual(Editor.ParseTime("1:055"), nil)
      assertEqual(Editor.ParseTime("1:005.5"), nil)
      assertEqual(Editor.ParseTime("1:05.5"), 65.5)
      assertEqual(Editor.ParseTime("1:5"), 65)
      assertEqual(Editor.ParseTime("1:30."), 90)
      open()
      editLine("cd:a")
      assertEqual(ed().boxes.time:GetText(), "0:40.0")
      typeIn("time", "0:40")
      assertFalse(Editor.IsDirty())
      _G.RoomForty_Data.plans[1].cds.a.t = 45
      MRF.FireCallback("PLAN_UPDATED", 3420, 16)
      assertEqual(ed().boxes.time:GetText(), "0:45.0", "untouched, so it follows")
      press(ed().saveBtn)
      assertEqual(writes, 0)
      assertFalse(Editor.IsOpen())
    end)

    editorTest("6.1b editor: deleting the line being edited asks about typed changes first", function()
      open()
      local id = own({ text = "Potion" }, 70)
      editLine(id)
      typeIn("text", "Changed")
      local x, y = chipAt(id)
      mouse(x, y, "MiddleButton")
      assertTrue(ed().ask:IsShown())
      assertEqual(#customs(), 1)
      press(ed().keepBtn)
      assertEqual(ed().boxes.text:GetText(), "Changed")
      press(ed().deleteBtn)
      assertTrue(ed().ask:IsShown(), "the Delete button asks too")
      assertEqual(writes, 0)
      press(ed().discardBtn)
      assertEqual(#customs(), 0)
      assertTrue(ed().toast:IsShown())
      Edit.Undo()
      assertEqual(customs()[1].text, "Potion")
    end)

    editorTest("6.1b editor: it says when the countdown is silent and the line muted or hidden", function()
      local state = open()
      addAt(90)
      ed().drops.countdown:SetValue("5")
      assertEqual(ed().caption:GetText(), "Spoken countdown from 5")
      assertFalse(ed().stateRow:IsShown())
      for _, key in ipairs({ "audio.countdownEnabled", "audio.enabled", "modules.Reminders.muted" }) do
        local quiet = key == "modules.Reminders.muted"
        MRF.Profile.SetOverride(key, quiet)
        typeIn("text", key)
        assertEqual(ed().caption:GetText(), "Spoken countdown from 5: off in /tk", key)
        MRF.Profile.SetOverride(key, not quiet)
      end
      press(ed().cancelBtn)
      press(ed().discardBtn)
      click("cd:a")
      press(Edit.Frames().muteBtn)
      editLine("cd:a")
      assertEqual(ed().state:GetText(), "Muted: it shows, but makes no sound.")
      state.showHidden = true
      press(Edit.Frames().hideBtn) -- with the editor open: it follows
      assertEqual(ed().state:GetText(), "Hidden: it won't show or play.")
      assertTrue(ed().stateRow:IsShown())
    end)

    editorTest("6.1b editor: the preview clips what doesn't fit", function()
      open()
      addAt(90)
      assertTrue(ed().preview._clips)
      assertEqual(ed().preview.icon.label:GetWidth(), 96)
    end)

    editorTest("6.1b editor: countdown 0 reads \"No spoken countdown\"", function()
      open()
      editLine("cd:a")
      ed().drops.countdown:SetValue("0")
      press(ed().saveBtn)
      local _, ui = Window.GetState()
      local _, lines = Canvas.Describe(ui.model, { kind = "mine" }, { line = line("cd:a"), label = "Alpha" })
      local said0 = false
      for _, l in ipairs(lines) do
        said0 = said0 or l.text == "No spoken countdown"
        assertTrue(string.find(l.text, "countdown from", 1, true) == nil)
      end
      assertTrue(said0)
      _G.RoomForty_Data.plans[1].cds.a = nil
      Window.Rebuild()
      press(Edit.Frames().orphanBtn)
      assertTrue(string.find(Edit.Frames().orphanRows[1].text:GetText(), "no countdown", 1, true) ~= nil)
    end)

    editorTest("6.1b editor: filling the form is not typing", function()
      open()
      addAt(90)
      ed().boxes.text:SetText("set by the game")
      ed().boxes.text:Fire("OnTextChanged", false)
      assertFalse(Editor.IsDirty())
      assertEqual(ed().hints.duration:GetText(), "seconds. Empty uses your setting (8)")
      assertEqual(ed().hints.early:GetText(), "seconds before it's due")
    end)

    editorTest("6.1b editor: Tab scrolls the box it lands on into view", function()
      open()
      addAt(90)
      ed().sections.glow:SetExpanded(true)
      ed().viewH = 80
      local scroll, b = ed().scroll.scroll, ed().boxes
      b.time:SetFocus()
      b.time:Fire("OnTabPressed")
      assertEqual(scroll:GetVerticalScroll(), 0, "already in view")
      b.text:SetFocus()
      shift = true
      b.time:Fire("OnTabPressed") -- round to the last box, Glow
      shift = false
      assertTrue(b.glow:HasFocus())
      local down = scroll:GetVerticalScroll()
      assertTrue(down > 200, "down to the glow box: " .. down)
      b.glow:Fire("OnTabPressed")
      assertTrue(b.time:HasFocus())
      assertTrue(scroll:GetVerticalScroll() < 40, "and back up")
    end)

    editorTest("6.1b editor: Play can stop a sound, on Stop, Cancel and a forced close", function()
      open()
      local realFile, realKit, realStop, realFetch = _G.PlaySoundFile, _G.PlaySound, _G.StopSound, MRF.Theme.FetchSound
      local played, stopped = 0, {}
      _G.PlaySoundFile = function() played = played + 1 return true, 100 + played end
      _G.PlaySound = function() played = played + 1 return true, 100 + played end
      _G.StopSound = function(handle) stopped[#stopped + 1] = handle end
      MRF.Theme.FetchSound = function() return "Interface\\x.ogg" end
      local ok, err = pcall(function()
        local played1, handle = MRF.Audio.PlayFile("Interface\\x.ogg")
        assertEqual(played1, true)
        assertEqual(handle, 101)
        local mode, sound = MRF.Audio.PlayCue({ soundName = "Any" })
        assertEqual(mode, "ogg")
        assertEqual(sound, 102)
        mode, sound = MRF.Audio.PlayCue({ ttsDisabled = true })
        assertEqual(mode, "sound", "the raid warning")
        assertEqual(sound, 103)
        addAt(90)
        ed().drops.sound:SetValue("Any")
        press(ed().playBtn)
        assertEqual(ed().playBtn.label:GetText(), "Stop")
        press(ed().playBtn)
        assertEqual(stopped[1], 104)
        assertEqual(ed().playBtn.label:GetText(), "Play")
        assertEqual(played, 4, "Stop plays nothing")
        -- The game doesn't say when a sound ends: the label gives up, the handle stays.
        press(ed().playBtn)
        clock = clock + 6
        ed().preview:Fire("OnUpdate", 0.02)
        assertEqual(ed().playBtn.label:GetText(), "Play")
        press(ed().playBtn)
        assertEqual(stopped[2], 105, "a long one is stopped before it plays again")
        assertEqual(played, 6)
        press(ed().cancelBtn)
        press(ed().discardBtn)
        assertEqual(stopped[3], 106)
        addAt(90)
        ed().drops.sound:SetValue("Any")
        press(ed().playBtn)
        MRF.EncounterBus.StartPull(10, "x")
        assertEqual(stopped[4], 107, "a forced close stops our sound")
        endPull()
      end)
      _G.PlaySoundFile, _G.PlaySound, _G.StopSound, MRF.Theme.FetchSound = realFile, realKit, realStop, realFetch
      if not ok then error(err, 0) end
    end)

    -- ---- Alt-Z, the time floor and the Escape order -------------------------------

    -- Hiding the whole interface: only the parent goes, so `IsShown` stays true.
    local function hideUI()
      local _, ui = Window.GetState()
      ui.frame:Fire("OnHide")
    end

    local function showUI()
      local _, ui = Window.GetState()
      ui.frame:Fire("OnShow")
    end

    editorTest("6.1b editor: Alt-Z twice gives the editor back as it was, silently", function()
      local realClear, realCue, realHas, realStop = MRF.Audio.StopSpeech, MRF.Audio.PlayCue, MRF.Audio.HasSpeech, _G.StopSound
      local cleared, stopped = 0, {}
      MRF.Audio.StopSpeech = function() cleared = cleared + 1 end
      MRF.Audio.HasSpeech = function() return true end
      _G.StopSound = function(handle) stopped[#stopped + 1] = handle end
      local ok, err = pcall(function()
        for _, case in ipairs({ { "tts" }, { "played", 7 } }) do
          MRF.Audio.PlayCue = function() return case[1], case[2] end
          local _, ui = open()
          Editor.ResetForTests()
          said, cleared, stopped = {}, 0, {}
          addAt(90)
          typeIn("text", "Half typed")
          ed().boxes.text:SetFocus()
          press(ed().playBtn)
          hideUI()
          assertFalse(Editor.IsOpen(), "nothing runs while hidden")
          assertFalse(ed().boxes.text:HasFocus())
          assertEqual(ed().preview:GetScript("OnUpdate"), nil)
          assertEqual(cleared, case[1] == "tts" and 1 or 0)
          assertEqual(stopped[1], case[2])
          assertFalse(ui.frame._keyboard)
          showUI()
          assertTrue(Editor.IsOpen())
          assertEqual(ed().boxes.text:GetText(), "Half typed")
          assertTrue(Editor.IsDirty())
          assertFalse(ed().boxes.text:HasFocus(), "coming back takes no keys")
          assertTrue(ui.frame._keyboard)
          assertEqual(MRF.Widgets.GetTopDialogName(), "RoomFortyReminderEditorEsc")
          assertEqual(#said, 0)
          assertEqual(writes, 0)
          press(ed().saveBtn)
          assertEqual(writes, 1)
          assertEqual(customs()[1].text, "Half typed")
          hideUI()
          showUI()
          assertFalse(Editor.IsOpen(), "given back once")
        end
      end)
      MRF.Audio.StopSpeech, MRF.Audio.PlayCue, MRF.Audio.HasSpeech, _G.StopSound = realClear, realCue, realHas, realStop
      if not ok then error(err, 0) end
    end)

    editorTest("6.1b editor: after Alt-Z no question is left and the line is followed", function()
      open()
      addAt(90)
      hideUI()
      showUI()
      assertFalse(Editor.IsOpen(), "an unchanged one comes back closed")
      editLine("cd:a")
      typeIn("text", "Mine")
      press(ed().cancelBtn)
      assertTrue(ed().ask:IsShown())
      hideUI()
      _G.RoomForty_Data.plans[1].cds.a.t = 55
      Window.Rebuild() -- data that arrived while hidden
      showUI()
      assertTrue(Editor.IsOpen())
      assertFalse(ed().ask:IsShown())
      assertEqual(ed().boxes.text:GetText(), "Mine")
      assertEqual(ed().boxes.time:GetText(), "0:55.0")
      assertEqual(#said, 0)
      -- `/tk timeline` from a macro brings it back while still hidden.
      hideUI()
      assertTrue(Window.Open(3420, 16))
      assertTrue(Editor.IsOpen())
      showUI()
      assertEqual(MRF.Widgets.GetTopDialogName(), "RoomFortyReminderEditorEsc", "Escape stays the editor's")
      assertEqual(#said, 0)
    end)

    editorTest("6.1b editor: what closes under a hidden interface is said once and waits", function()
      local ways = {
        { "combat", function() windowEvent("PLAYER_REGEN_DISABLED") end },
        { "close", function() Window.Close() end },
        { "pull timer", function() MRF.EncounterBus.StartPull(10, "x") end },
        { "another boss", function() Window.SetBoss(3421, 16) end },
      }
      for _, way in ipairs(ways) do
        local _, ui = open()
        Editor.ResetForTests()
        said = {}
        addAt(90)
        typeIn("text", "Unseen")
        hideUI()
        assertEqual(#said, 0)
        -- WoW: a frame already out of sight gets no second OnHide.
        local onHide = ui.frame:GetScript("OnHide")
        ui.frame:SetScript("OnHide", nil)
        way[2]()
        ui.frame:SetScript("OnHide", onHide)
        assertEqual(said[1], KEPT, way[1])
        assertEqual(#said, 1, way[1])
        if Window.IsOpen() then showUI() end
        assertFalse(Editor.IsOpen(), way[1])
        Window.Close()
        endPull()
        -- Another boss first: showing the window must not try it on the old model.
        reopen(3421)
        assertFalse(Editor.IsOpen(), way[1])
        Window.Close()
        reopen()
        assertTrue(Editor.IsOpen(), way[1])
        assertEqual(ed().boxes.text:GetText(), "Unseen")
        assertEqual(#said, 1, way[1])
      end
    end)

    editorTest("#318 A3: a pull timer called off under a hidden interface gives the draft back with it", function()
      local _, ui = open()
      local visible = true
      ui.frame.IsVisible = function(self) return visible and self:IsShown() end
      local ok, err = pcall(function()
        addAt(90)
        typeIn("text", "Unseen")
        visible = false
        hideUI()
        MRF.EncounterBus.StartPull(10, "x")
        assertEqual(said[1], KEPT)
        endPull()
        assertFalse(Editor.IsOpen(), "not while hidden")
        visible = true
        showUI()
        assertTrue(Editor.IsOpen())
        assertEqual(ed().boxes.text:GetText(), "Unseen")
        assertEqual(#said, 1)
        -- A closed window has nothing to come back with the interface: it waits.
        Window.Close()
        assertEqual(#said, 2)
        MRF.EncounterBus.StartPull(10, "x")
        endPull()
        Window.Close()
        assertEqual(#said, 2, "said once")
        -- A closed window was not marked to come back with the interface: nothing to say again.
        reopen(3421)
        assertEqual(#said, 2)
        Window.Close()
        reopen()
        assertEqual(ed().boxes.text:GetText(), "Unseen")
      end)
      ui.frame.IsVisible = nil
      if not ok then error(err, 0) end
    end)

    editorTest("#318 A2: the list of edits to removed lines lies over the editor and closes first", function()
      local realBook = _G.C_SpellBook
      _G.C_SpellBook = {
        GetNumSpellBookSkillLines = function() return 1 end,
        GetSpellBookSkillLineInfo = function() return { itemIndexOffset = 0, numSpellBookItems = 1 } end,
        GetSpellBookItemInfo = function() return { itemType = 1, spellID = 642, name = "Divine Shield" } end,
      }
      local ok, err = pcall(function()
        open()
        dragBy("cd:a", -10)
        release()
        _G.RoomForty_Data.plans[1].cds.a = nil
        Window.Rebuild()
        local w = Edit.Frames()
        press(w.orphanBtn)
        assertTrue(w.orphans:IsShown())
        addAt(90)
        assertFalse(w.orphans:IsShown(), "it would cover the editor that opens")
        assertEqual(MRF.Widgets.GetTopDialogName(), "RoomFortyReminderEditorEsc")
        press(ed().pickBtn)
        local list = MRem.TimelineSpellbook.Frames()
        press(w.orphanBtn)
        local level = w.orphans:GetFrameLevel()
        for name, frame in pairs({
          editor = ed().frame, play = ed().playBtn, discard = ed().discardBtn, spells = list.picker, spell = list.spellRows[1],
        }) do
          assertTrue(level > frame:GetFrameLevel(), name)
        end
        Editor.Retop() -- as a click on a line does
        assertEqual(MRF.Widgets.GetTopDialogName(), "RoomFortyTimelineOrphans")
        assertTrue(pressEscape())
        assertFalse(w.orphans:IsShown())
        assertTrue(list.picker:IsShown(), "one at a time")
        assertTrue(pressEscape())
        assertFalse(list.picker:IsShown())
        assertTrue(Editor.IsOpen())
        assertTrue(pressEscape())
        assertFalse(Editor.IsOpen())
      end)
      _G.C_SpellBook = realBook
      if not ok then error(err, 0) end
    end)

    editorTest("6.1b editor: the time field stops where a drag stops", function()
      open()
      addAt(90)
      typeIn("text", "Early")
      for _, case in ipairs({ { "-1:00", "" }, { "-1:00.1", "Not before -1:00.0" }, { "60:00", "" }, { "60:00.1", "Not after 60:00.0" } }) do
        typeIn("time", case[1])
        assertEqual(ed().message:GetText(), case[2], case[1])
      end
      press(ed().cancelBtn)
      press(ed().discardBtn)
      -- A line already earlier than -1:00 may move later, never earlier.
      local id = paste({ t = -90, pt = -90, prePull = true })
      editLine(id)
      typeIn("time", "-1:31")
      assertEqual(ed().message:GetText(), "Not before -1:30.0")
      typeIn("time", "-1:15")
      assertEqual(ed().message:GetText(), "")
      press(ed().saveBtn)
      assertEqual(line(id).absT, -75)
    end)

    editorTest("6.1b editor: a phase start between tenths is offered as it can be typed", function()
      for _, case in ipairs({ { 33.33, "0:33.2", "0:33.3" }, { 33.37, "0:33.3", "0:33.4" } }) do
        open()
        _G.RoomForty_Data.bossTimelines["3420-16"].phases = { { n = 1, t = 0, label = "P1" }, { n = 2, t = case[1], label = "P2" } }
        _G.RoomForty_Data.plans[1].cds.b = { row = "r1", spellId = 642, ph = 2, pt = 10, timer = "phase", note = "Bravo" }
        Window.Rebuild()
        editLine("cd:b")
        typeIn("time", case[2])
        assertEqual(ed().message:GetText(), "Not before " .. case[3])
        typeIn("time", case[3])
        assertEqual(ed().message:GetText(), "")
        press(ed().saveBtn)
        assertEqual(Canvas.FormatTime(line("cd:b").absT, true), case[3], "saved where it says")
      end
    end)

    editorTest("6.1b editor: Escape goes drag, dropdown, question, selection, window", function()
      open()
      click("cd:a")
      press(Edit.Frames().editBtn)
      typeIn("text", "T")
      dragBy("cd:b", 5) -- held throughout; it selects its line
      ed().drops.sound:Fire("OnClick")
      local function there()
        local out = {}
        if ed().drops.sound.menu:IsShown() then out[#out + 1] = "dropdown" end
        if Editor.IsOpen() then out[#out + 1] = ed().ask:IsShown() and "question" or "editor" end
        if Edit.IsDragging() then out[#out + 1] = "drag" end
        if Edit.GetSelected() then out[#out + 1] = "selection" end
        if Window.IsOpen() then out[#out + 1] = "window" end
        return table.concat(out, " ")
      end
      -- As in game: our keys first, then the game closes the top special frame.
      local function escape()
        if key("ESCAPE") then pressEscape() end
        return there()
      end
      assertEqual(there(), "dropdown editor drag selection window")
      assertEqual(escape(), "dropdown editor selection window")
      assertEqual(escape(), "editor selection window")
      assertEqual(escape(), "question selection window")
      assertEqual(escape(), "selection window")
      assertEqual(escape(), "window")
      assertEqual(escape(), "")
      release()
      assertEqual(writes, 0)
    end)

    editorTest("6.1b editor: a drag between two clicks breaks the pair", function()
      open()
      click("cd:a")
      local x, y = dragBy("cd:a", 8)
      pointAt(x, y) -- dropped back where it was
      release()
      assertEqual(writes, 0)
      click("cd:a")
      assertFalse(Editor.IsOpen())
    end)

    editorTest("6.1b editor: middle-click on a view-only line says and does nothing", function()
      local _, ui = open()
      local x, y = chipAt("cd:m")
      mouse(x, y, "MiddleButton")
      assertEqual(ui.help:GetText(), ui.helpText)
      x, y = chipAt("cd:a") -- your own plan line does answer
      mouse(x, y, "MiddleButton")
      assertEqual(ui.help:GetText(), "A plan line can't be deleted: hide it instead.")
      assertEqual(writes, 0)
    end)

    editorTest("6.1b editor: a close takes its Escape entry and dropdown with it", function()
      open()
      local depth = MRF.Widgets.GetDialogStackDepth()
      addAt(90)
      local esc = ed().esc
      local onHide = esc:GetScript("OnHide")
      esc:SetScript("OnHide", nil) -- as in WoW when the frame is already out of sight
      press(ed().cancelBtn)
      esc:SetScript("OnHide", onHide)
      assertEqual(MRF.Widgets.GetDialogStackDepth(), depth)
      addAt(90)
      ed().drops.sound:Fire("OnClick")
      MRF.EncounterBus.StartPull(10, "x") -- closes the editor, not the window
      assertFalse(ed().drops.sound.menu:IsShown())
      endPull()
    end)

    editorTest("6.1b editor: Save on a line that went away under it says so", function()
      open()
      editLine("cd:a")
      typeIn("text", "Flask")
      local _, ui = Window.GetState()
      for i = #ui.model.mine, 1, -1 do
        if ui.model.mine[i].id == "cd:a" then table.remove(ui.model.mine, i) end
      end
      press(ed().saveBtn)
      assertEqual(ed().message:GetText(), "Not saved: that line was removed since.")
      assertTrue(Editor.IsOpen())
      assertEqual(writes, 0)
    end)

    editorTest("6.1b editor: the spec you ticked is the one saved", function()
      _G.GetSpecialization = function() return 1 end
      _G.GetSpecializationInfo = function() return 65, "Holy" end
      open()
      addAt(90)
      typeIn("text", "Mine")
      press(ed().toggles.spec)
      _G.GetSpecializationInfo = function() return 66, "Protection" end -- swapped while it was open
      windowEvent("PLAYER_SPECIALIZATION_CHANGED")
      press(ed().saveBtn)
      assertEqual(customs()[1].tag, "65")
    end)
  end

  if extraTests then extraTests({ RF = MRF, Rem = MRem, frame = newMockFrame, parent = mockUIParent }) end

  -- Restore pure-Lua globals cleanly
  _G.CreateFrame = nil
  _G.UIParent = nil
  _G.UISpecialFrames = nil
  _G.SlashCmdList = nil
  _G.GameTooltip = nil
  _G.C_Timer = nil

  _G.InCombatLockdown = nil
  _G.IsInRaid = nil
  _G.IsInGroup = nil
  _G.GetNumGroupMembers = nil
  _G.GetNormalizedRealmName = nil
  _G.UnitName = nil
  _G.UnitClass = nil
  _G.GetRaidRosterInfo = nil
  _G.RoomForty = savedRF
  _G.RoomFortyDB = savedDB
  _G.RoomForty_Data = savedData
end


-- ---- Wave 6 personal layer: revs, tombstones, server reconcile --------------

local function personalFixture()
  local saved = _G.RoomFortyDB
  dofile("tools/addon/personal-contract.sv.lua")
  local db = _G.RoomFortyDB
  _G.RoomFortyDB = saved
  -- Data.lua copy: the same values as the contract JSON (wire shape).
  local data = { personal = { rev = 1766260000003, owner = "f00dfacecafe", buckets = {
    ["3009-16"] = { rev = 1766260000001, overrides = { ["cd:c7k2m9"] = { muted = true, offset = -2 } }, custom = {} },
    ["3010-15"] = { rev = 1766260000003, overrides = {}, custom = {} },
    ["3011-16"] = db.personalReminders["3011-16"],
  } } }
  return db, data
end

local function withServerTime(sec, fn)
  _G.GetServerTime = function() return sec end
  local ok, err = pcall(fn)
  _G.GetServerTime = nil
  if not ok then error(err, 0) end
end

test("personal: legacy bucket without rev counts as max(op.at) * 1000, empty as 1", function()
  local db = personalFixture()
  local PM = Reminders.PlanMerge
  assertEqual(PM.BucketRev(db.personalReminders["0-16"]), 1766200000000)
  assertEqual(PM.BucketRev(db.personalReminders["3009-16"]), 1766260000001)
  assertEqual(PM.BucketRev({ custom = {} }), 1)
  assertEqual(PM.BucketRev(nil), 0)
end)

test("personal: stamps are epoch ms and strictly monotonic within one server second", function()
  local db = {}
  local PM = Reminders.PlanMerge
  withServerTime(1766300000, function()
    PM.SetOverride("3009-16", "cd:a", { muted = true }, db)
    local r1 = db.personalReminders["3009-16"].rev
    assertEqual(r1, 1766300000000)
    PM.SetOverride("3009-16", "cd:a", { offset = -2 }, db)
    local r2 = db.personalReminders["3009-16"].rev
    assertEqual(r2, r1 + 1)
    assertEqual(db.personalReminders["3009-16"].overrides["cd:a"].muted, true)
    assertEqual(db.personalReminders["3009-16"].overrides["cd:a"].offset, -2)
    PM.ClearOverride("3009-16", "cd:a", db)
    assertEqual(db.personalReminders["3009-16"].rev, r2 + 1)
    assertTrue(next(db.personalReminders["3009-16"].overrides) == nil)
  end)
end)

test("personal: a bucket stamped from a legacy rev stays above it", function()
  local db = personalFixture()
  withServerTime(1000, function()
    Reminders.PlanMerge.SetOverride("0-16", "cd:x", { muted = true }, db)
    assertEqual(db.personalReminders["0-16"].rev, 1766200000001)
  end)
end)

test("personal: ClearPaste leaves a tombstone with a higher rev, never nil", function()
  local db = personalFixture()
  local PM = Reminders.PlanMerge
  local before = PM.BucketRev(db.personalReminders["0-16"])
  assertEqual(PM.ClearPaste("0-16", db), 1)
  local b = db.personalReminders["0-16"]
  assertTrue(b ~= nil, "bucket kept as tombstone")
  assertTrue(PM.BucketRev(b) > before)
  assertTrue(next(b.overrides) == nil and #b.custom == 0)
  assertTrue(PM.GetPasteInfo("0-16", db) == nil)
  assertEqual(#PM.ListPastedKeys(db), 1) -- only 3009-16 still holds pasted lines
end)

test("personal: ClearPaste keeps overrides (not a tombstone) and ClearBoss empties", function()
  local db = personalFixture()
  local PM = Reminders.PlanMerge
  PM.ClearPaste("3009-16", db)
  local b = db.personalReminders["3009-16"]
  assertEqual(#b.custom, 0)
  assertTrue(b.overrides["cd:c7k2m9"] ~= nil)
  assertTrue(PM.ClearBoss("3009-16", db))
  assertTrue(next(db.personalReminders["3009-16"].overrides) == nil)
end)

test("personal: reconcile - newer incoming replaces, local newer and local-only stay, tombstone clears", function()
  local db, data = personalFixture()
  local PM = Reminders.PlanMerge
  db.personalReminders["3009-16"].rev = 1766250000000 -- older than server
  data.personal.buckets["3009-16"].overrides["cd:c7k2m9"].offset = -5
  db.personalReminders["3010-15"] = { rev = 1, overrides = { ["cd:old"] = { muted = true } }, custom = {} }
  db.personalReminders["9999-16"] = { rev = 5, overrides = { ["cd:mine"] = { hidden = true } }, custom = {} }
  data.personal.buckets["0-16"] = { rev = 1766200000000, overrides = { ["cd:srv"] = { muted = true } }, custom = {} } -- equal: local stays
  local res = PM.ReconcilePersonal(data, db)
  assertEqual(res.applied, 2)
  assertEqual(res.skipped, nil)
  assertEqual(db.personalReminders["3009-16"].overrides["cd:c7k2m9"].offset, -5)
  assertEqual(db.personalReminders["3009-16"].rev, 1766260000001)
  assertTrue(next(db.personalReminders["3010-15"].overrides) == nil, "server tombstone cleared the older local bucket")
  assertTrue(db.personalReminders["9999-16"].overrides["cd:mine"] ~= nil, "local-only kept")
  assertEqual(#db.personalReminders["0-16"].custom, 1, "equal rev keeps local")
  -- local newer wins
  db.personalReminders["3009-16"].rev = 1766260009999
  db.personalReminders["3009-16"].overrides = { ["cd:keep"] = { muted = true } }
  assertEqual(PM.ReconcilePersonal(data, db).applied, 0)
  assertTrue(db.personalReminders["3009-16"].overrides["cd:keep"] ~= nil)
end)

test("personal: reconcile ignores junk keys/buckets and deep-copies what it takes", function()
  local db, data = personalFixture()
  local PM = Reminders.PlanMerge
  db.personalReminders = {}
  data.personal.buckets["bad"] = { rev = 9, overrides = {}, custom = {} }
  data.personal.buckets["12-x"] = { rev = 9, overrides = {}, custom = {} }
  data.personal.buckets["5-16"] = "junk"
  data.personal.buckets["6-16"] = { overrides = {}, custom = {} } -- no rev
  data.personal.buckets["7-16"] = { rev = "9", overrides = {}, custom = {} }
  data.personal.buckets["8-16"] = { rev = 9, overrides = "junk", custom = { "junk", { text = "ok" } } }
  assertEqual(PM.ReconcilePersonal(data, db).applied, 4)
  for _, k in ipairs({ "bad", "12-x", "5-16", "6-16", "7-16" }) do
    assertTrue(db.personalReminders[k] == nil, k)
  end
  assertEqual(type(db.personalReminders["8-16"].overrides), "table")
  assertEqual(#db.personalReminders["8-16"].custom, 1)
  data.personal.buckets["3009-16"].overrides["cd:c7k2m9"].offset = 99
  assertEqual(db.personalReminders["3009-16"].overrides["cd:c7k2m9"].offset, -2, "deep copy")
  assertTrue(db.personalReminders["3009-16"] ~= data.personal.buckets["3009-16"])
end)

test("personal: reconcile owner rule - adopt when empty, skip and leave DB alone on mismatch", function()
  local db, data = personalFixture()
  local PM = Reminders.PlanMerge
  db.personalRemindersOwner = nil
  db.personalReminders = {}
  assertEqual(PM.ReconcilePersonal(data, db).applied, 3)
  assertEqual(db.personalRemindersOwner, "f00dfacecafe")
  db.personalRemindersOwner = "someoneelse"
  db.personalReminders = {}
  local res = PM.ReconcilePersonal(data, db)
  assertEqual(res.applied, 0)
  assertEqual(res.skipped, "owner mismatch")
  assertTrue(next(db.personalReminders) == nil)
  assertEqual(db.personalRemindersOwner, "someoneelse")
end)

test("personal: reconcile without data.personal is a no-op", function()
  local db = personalFixture()
  local PM = Reminders.PlanMerge
  local rev = db.personalReminders["3009-16"].rev
  assertEqual(PM.ReconcilePersonal({}, db).applied, 0)
  assertEqual(PM.ReconcilePersonal(nil, db).applied, 0)
  assertEqual(PM.ReconcilePersonal({ personal = "x" }, db).applied, 0)
  assertEqual(db.personalReminders["3009-16"].rev, rev)
end)

test("personal: CompilePlan treats a tombstone bucket like no bucket", function()
  local PM = Reminders.PlanMerge
  local plan = { encounterId = 3010, difficultyId = 15, reminders = { { t = 5, text = "Soak", tag = "everyone" } } }
  local me = { name = "Me", nameRealm = "Me-Realm", key = "me-realm", classToken = "MAGE", classId = 8, specId = 62, role = "dps", range = "ranged", subgroup = 1 }
  local db = personalFixture()
  local withTomb = PM.CompilePlan(plan, nil, me, { db = db, bossKey = "3010-15" })
  local without = PM.CompilePlan(plan, nil, me, { db = {}, bossKey = "3010-15" })
  assertEqual(#withTomb, #without)
  assertEqual(withTomb[1].text, "Soak")
  assertEqual(PM.UntaggedKeyFor("3010-15", plan, db), nil)
  assertTrue(PM.GetPasteInfo("3010-15", db) == nil)
end)

test("personal: /tk personal summary shows cleared tombstones and counts", function()
  local db = personalFixture()
  local lines = Reminders.Personal.Summary(db)
  assertEqual(#lines, 4)
  assertTrue(string.find(lines[1], "untagged", 1, true) ~= nil)
  assertTrue(string.find(lines[2], "3 overrides, 0 added lines, 2 pasted lines", 1, true) ~= nil, lines[2])
  assertTrue(string.find(lines[3], "cleared", 1, true) ~= nil, lines[3])
  assertTrue(string.find(lines[4], "3 overrides, 1 added line", 1, true) ~= nil, lines[4])
end)

test("personal: generated fixture (real server PUT -> bundle -> formatDataLua) reconciles into an empty DB", function()
  local PM = Reminders.PlanMerge
  _G.RoomForty_Data = nil
  dofile("tools/addon/fixture_data.lua")
  local data = _G.RoomForty_Data
  assertTrue(type(data.personal) == "table", "fixture must carry the caller's personal section")
  assertTrue(type(data.personal.owner) == "string" and #data.personal.owner == 12, "owner is a 12-hex tag")
  local db = {}
  local res = PM.ReconcilePersonal(data, db)
  assertEqual(res.applied, 3)
  assertEqual(db.personalRemindersOwner, data.personal.owner)
  local b = db.personalReminders["3009-16"]
  assertEqual(b.rev, 1766260000001)
  assertEqual(b.overrides["cd:c7k2m9"].muted, true)
  assertEqual(b.overrides["cd:c7k2m9"].offset, -2)
  assertEqual(b.overrides["cd:cgone00"].countdown, 3)
  assertEqual(#b.custom, 2)
  assertEqual(b.custom[1].t, 45)
  local tomb = db.personalReminders["3010-15"]
  assertEqual(tomb.rev, 1766260000003)
  assertTrue(next(tomb.overrides) == nil and #tomb.custom == 0, "tombstone arrives empty")
  assertEqual(PM.ReconcilePersonal(data, db).applied, 0, "same revs: nothing to apply twice")
  _G.RoomForty_Data = nil
end)

test("/tk personal test cancel undoes only what the test changed, also after a reload", function()
  local realDB = _G.RoomFortyDB
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  local PM, Personal = Reminders.PlanMerge, Reminders.Personal
  local realMine = Personal.MyCooldowns
  Personal.MyCooldowns = function() return { { id = "cd:a", text = "A" }, { id = "cd:b", text = "B" } }, "3009-16" end
  local function overrides() return RF.Profile.GetDB().personalReminders["3009-16"].overrides end
  PM.SetOverride("3009-16", "cd:b", { offset = 5, text = "mine" })

  Personal.Run("test 3009 16")
  assertEqual(overrides()["cd:a"].muted, true)
  assertEqual(overrides()["cd:b"].offset, -2)
  Personal.Run("test 3009 16") -- twice in a row still undoes to the start
  Personal.Run("test cancel")
  assertEqual(overrides()["cd:a"], nil)
  assertEqual(overrides()["cd:b"].offset, 5, "your own edit comes back")
  assertEqual(overrides()["cd:b"].text, "mine")
  assertEqual(RF.Profile.GetDB().personalTest, nil)
  assertFalse(Personal.UndoTest())

  -- An edit made after the test wins over the undo.
  Personal.Run("test 3009 16")
  PM.SetOverride("3009-16", "cd:b", { offset = -7 })
  Personal.Run("test cancel")
  assertEqual(overrides()["cd:b"].offset, -7)
  Personal.MyCooldowns = realMine
  _G.RoomFortyDB = realDB
  RF.Profile.Init()
end)

-- ---- Reminder fixes: retimes, pasted twins, own lines beside pastes ----------

local function prePullData()
  return {
    plans = { {
      encounterId = 3420, difficultyId = 16, planRev = 5000,
      rows = { r1 = { name = "Aegispal", realm = "Area 52", key = "aegispal-area52", class = "PALADIN" } },
      cds = { c1 = { row = "r1", spellId = 31821, t = -10, note = "Pre cd" } },
      notes = { n1 = { who = "all", text = "Pre note", t = -10 } },
    } },
  }
end

local function byId(lines, id)
  for i = 1, #lines do
    if lines[i].id == id then return lines[i] end
  end
end

test("Reminders: a retimed pre-pull line keeps its time on every branch, and crosses the pull", function()
  local PM, Engine = Reminders.PlanMerge, Reminders.Engine
  _G.RoomForty_Data = prePullData()
  local plan = _G.RoomForty_Data.plans[1]
  local pasted = { encounterId = 3420, difficultyId = 16, reminders = { { id = "paste-1", t = -10, pt = -10, prePull = true, text = "Pasted plan" } } }
  local function db(offset)
    return { personalReminders = { ["3420-16"] = {
      overrides = { ["cd:c1"] = { offset = offset }, ["note:n1"] = { offset = offset }, ["paste-1"] = { offset = offset }, mine = { offset = offset } },
      custom = { { id = "mine", kind = "reminder", source = "added", at = 1, baseRev = 0, t = -10, text = "Mine" } },
    } } }
  end
  for _, c in ipairs({ { -2, -12 }, { 3, -7 }, { 10, 0 }, { 14, 4 } }) do
    local offset, want = c[1], c[2]
    local found = {
      byId(PM.CompilePlan(plan, nil, TESTER, { db = db(offset) }), "cd:c1"),
      byId(PM.CompilePlan(plan, nil, TESTER, { db = db(offset) }), "note:n1"),
      byId(PM.CompilePlan(plan, nil, TESTER, { db = db(offset) }), "mine"),
      byId(PM.CompilePlan(pasted, nil, TESTER, { db = db(offset) }), "paste-1"),
    }
    for i = 1, 4 do -- not ipairs: a missing line must fail, not end the loop
      local rem = assert(found[i], "offset " .. offset .. ": line " .. i .. " missing")
      local where = rem.id .. " offset " .. offset
      assertEqual(rem.absT, want, where)
      assertEqual(rem.t, want, where)
      assertEqual(rem.pt, want, where)
      assertEqual(rem.prePull == true, want < 0, where .. " prePull")
      local rt = Engine.GetRuntime()
      rt.active, rt.pullCountdownEndAt = false, 110
      assertEqual(Engine.RemainingFor(rem, 95), want < 0 and (15 + want) or nil, where .. " countdown")
      rt.active, rt.startedAt = true, 200
      assertEqual(Engine.RemainingFor(rem, 200), want >= 0 and want or nil, where .. " pull")
      rt.active, rt.pullCountdownEndAt = false, 0
    end
  end
  _G.RoomForty_Data = nil
end)

test("Reminders: a line from 0:00 on still stops at 0, and a phase line at its phase start", function()
  local PM = Reminders.PlanMerge
  local timeline = { phases = { { n = 1, t = 0 }, { n = 2, t = 60 } } }
  local plan = guildPlan(5000, 5)
  plan.cds.c2 = { row = "r1", spellId = 642, ph = 2, pt = 5, timer = "phase" }
  local db = { personalReminders = { ["3420-16"] = { overrides = { ["cd:c1"] = { offset = -9 }, ["cd:c2"] = { offset = -9 } } } } }
  local mine = PM.CompilePlan(plan, timeline, TESTER, { db = db })
  local pull, phase = byId(mine, "cd:c1"), byId(mine, "cd:c2")
  assertEqual(pull.absT, 0)
  assertEqual(pull.prePull == true, false)
  assertEqual(phase.pt, 0)
  assertEqual(phase.t, 0)
  assertEqual(phase.absT, 60, "shown where the Engine plays it")
end)

test("Reminders: a phase this timeline doesn't have is placed at the plan's time, and fires on ph/pt", function()
  local PM = Reminders.PlanMerge
  local plan = guildPlan(5000, 20)
  plan.cds.c2 = { row = "r1", spellId = 633, t = 260, ph = 3, pt = 20, timer = "phase" }
  local timeline = { phases = { { n = 1, t = 0 }, { n = 2, t = 120 } } }
  for _, tl in ipairs({ timeline, false }) do
    local line = byId(PM.CompilePlan(plan, tl or nil, TESTER, { db = {} }), "cd:c2")
    assertEqual(line.absT, 260)
    assertEqual(line.ph, 3)
    assertEqual(line.pt, 20)
    assertEqual(line.t, 20)
  end
  local db = { personalReminders = { ["3420-16"] = { overrides = { ["cd:c2"] = { offset = -30 } } } } }
  local moved = byId(PM.CompilePlan(plan, timeline, TESTER, { db = db }), "cd:c2")
  assertEqual(moved.pt, 0)
  assertEqual(moved.absT, 240, "absT moves as far as pt")
end)

test("Reminders: moving, renaming or hiding a plan line never brings its pasted copy back", function()
  local PM = Reminders.PlanMerge
  local plan = guildPlan(5000, 20)
  local function play(override, pasted)
    local db = { personalReminders = { ["3420-16"] = {
      overrides = { ["cd:c1"] = override },
      custom = { { id = "paste:1:1", kind = "reminder", source = "paste", at = 1, baseRev = 0, t = 21, pt = 21, ph = 1, timer = "pull", spellId = 31821, text = pasted or "Aura Mastery", tag = "Aegispal" } },
    } } }
    return PM.CompilePlan(plan, nil, TESTER, { db = db })
  end
  for _, override in ipairs({ { offset = 2 }, { offset = -15 }, { text = "Other" }, { muted = true } }) do
    local mine = play(override)
    assertEqual(#mine, 1)
    assertEqual(mine[1].id, "cd:c1")
  end
  assertEqual(#play({ hidden = true }), 0)
  local respelled = play({ spellId = 642 }, "Worded differently")
  assertEqual(#respelled, 1, "the same spell before your change")
  assertEqual(respelled[1].id, "cd:c1")
end)

local function added(id, t, fields)
  local entry = { id = id, kind = "reminder", source = "added", at = 1, baseRev = 0, t = t, pt = t, ph = 1, timer = "pull", text = id }
  for k, v in pairs(fields or {}) do entry[k] = v end
  return entry
end

local function untaggedPaste()
  Reminders.PlanMerge.StorePaste({ encounterId = 0, difficultyId = 16, reminders = { { t = 5, pt = 5, text = "Untagged" } } }, 1, 0)
end

test("Reminders: hidden and muted on your own entries are honoured", function()
  local db = { personalReminders = { ["9999-16"] = { custom = { added("a", 5, { muted = true }), added("b", 6, { hidden = true }) } } } }
  local mine = Reminders.PlanMerge.CompilePlan(nil, nil, TESTER, { db = db, bossKey = "9999-16" })
  assertEqual(#mine, 1)
  assertEqual(mine[1].id, "a")
  assertEqual(mine[1].muted, true)
end)

test("Reminders: your own lines add to the untagged paste on a planless boss; a boss paste replaces it", function()
  local PM = Reminders.PlanMerge
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  _G.RoomForty_Data = nil
  untaggedPaste()
  _G.RoomFortyDB.personalReminders["9999-16"] = { custom = { added("own", 20) } }
  _G.RoomFortyDB.personalReminders["0-16"].overrides = { ["paste:1:1"] = { muted = true } }
  local rt = Reminders.Engine.GetRuntime()
  local function play(enc)
    Reminders.Engine.LoadBoss(enc, 16, TESTER, true)
    local out = {}
    for i = 1, #rt.reminders do out[i] = rt.reminders[i].text .. "@" .. (rt.reminders[i].bucketKey or "plan") end
    return table.concat(out, ",")
  end
  assertEqual(play(9999), "Untagged@0-16,own@9999-16")
  assertEqual(rt.reminders[1].muted, true, "its own bucket's override applies")
  assertEqual(rt.planSource, "paste")
  assertEqual(rt.pasteInfo.count, 1)
  assertEqual(play(8888), "Untagged@0-16")
  PM.StorePaste({ encounterId = 9999, difficultyId = 16, reminders = { { t = 30, pt = 30, text = "Tagged" } } }, 2, 0)
  assertEqual(play(9999), "own@9999-16,Tagged@9999-16")
  _G.RoomForty_Data = { plans = { guildPlan(5000) } }
  assertEqual(play(3420), "Aura Mastery@plan", "a boss with a plan ignores the untagged paste")
  assertEqual(rt.pasteInfo, nil)
  _G.RoomForty_Data = nil
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  Reminders.Engine.LoadDefaultPreview()
end)

test("Reminders: /tk boss lists a planless boss holding your own lines, not a cleared one", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  _G.RoomForty_Data = nil
  untaggedPaste()
  local all = _G.RoomFortyDB.personalReminders
  all["7000-16"] = { custom = { added("a", 5) } }
  all["7001-15"] = { custom = { added("b", 5, { hidden = true }) } }
  all["7002-16"] = { rev = 9, overrides = {}, custom = {} }
  all["7003-16"] = { overrides = { ["cd:x"] = { muted = true } } }
  local keys = {}
  for i, b in ipairs(Reminders.Engine.ListAvailableBosses()) do
    keys[i] = b.key
    assertEqual(b.ownLinesOnly, true)
  end
  assertEqual(table.concat(keys, ","), "7000-16,7001-15")
  Reminders.Engine.LoadDefaultPreview()
  assertEqual(#Reminders.Engine.GetRuntime().reminders, 2, "its line and the untagged paste")
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  Reminders.Engine.LoadDefaultPreview()
end)

test("Reminders: a renamed text-only plan note keeps its pasted copy quiet", function()
  local PM = Reminders.PlanMerge
  local plan = { encounterId = 3420, difficultyId = 16, planRev = 1, rows = {}, cds = {}, notes = { n1 = { who = "all", text = "Stack", t = 20 } } }
  local db = { personalReminders = { ["3420-16"] = {
    overrides = { ["note:n1"] = { text = "Soak left" } },
    custom = { added("paste:1:1", 20, { source = "paste", tag = "everyone", text = "Stack" }) },
  } } }
  local mine = PM.CompilePlan(plan, nil, TESTER, { db = db })
  assertEqual(#mine, 1)
  assertEqual(mine[1].text, "Soak left")
end)

test("Reminders: a plan line moved onto its pasted copy cues once, unless it is hidden", function()
  local PM = Reminders.PlanMerge
  local function play(override)
    local db = { personalReminders = { ["3420-16"] = {
      overrides = { ["cd:c1"] = override },
      custom = { added("paste:1:1", 25, { source = "paste", tag = "Aegispal", spellId = 31821, text = "Aura Mastery" }) },
    } } }
    local out = {}
    for i, rem in ipairs(PM.CompilePlan(guildPlan(5000, 20), nil, TESTER, { db = db })) do out[i] = rem.id end
    return table.concat(out, ",")
  end
  assertEqual(play(nil), "cd:c1,paste:1:1", "5 s apart: two presses")
  assertEqual(play({ offset = 5 }), "cd:c1")
  assertEqual(play({ offset = 5, hidden = true }), "paste:1:1", "a hidden line plays nothing")
end)

test("Reminders: only pasted lines of the untagged bucket reach another boss", function()
  local PM = Reminders.PlanMerge
  local db = { personalReminders = { ["0-16"] = { custom = {
    added("paste:1:1", 5, { source = "paste" }), added("untaggedOwn", 6),
  } } } }
  local function ids(key)
    local out = {}
    for i, rem in ipairs(PM.CompilePlan(nil, nil, TESTER, { db = db, bossKey = key })) do out[i] = rem.id end
    return table.concat(out, ",")
  end
  assertEqual(ids("9999-16"), "paste:1:1")
  assertEqual(ids("0-16"), "paste:1:1,untaggedOwn")
end)

test("Reminders: /tk boss puts bosses with only your own lines after the planned ones", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  -- Last week's plan, so only the own-lines rule separates the two.
  local plan = guildPlan(5000)
  plan.week = "2000-01-04"
  _G.RoomForty_Data = { week = "2099-01-06", plans = { plan } }
  _G.RoomFortyDB.personalReminders = { ["1000-16"] = { custom = { added("a", 5) } } }
  local list = Reminders.Engine.ListAvailableBosses()
  assertEqual(list[1].key, "3420-16")
  assertEqual(list[2].key, "1000-16")
  _G.RoomForty_Data = nil
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  Reminders.Engine.LoadDefaultPreview()
end)

-- ---- Wave 6.1b: hidden lines, edit ops, timeline model ----------------------

test("6.1b: includeHidden lists hidden lines with their plan values; the default is unchanged", function()
  local PM = Reminders.PlanMerge
  local plan = guildPlan(5000, 20)
  plan.cds.c2 = { row = "r1", spellId = 642, t = 40, timer = "pull", note = "Bubble", countdown = 3 }
  local db = { personalReminders = { ["3420-16"] = {
    overrides = { ["cd:c1"] = { hidden = true }, ["cd:c2"] = { offset = -2, text = "Mine", countdown = 5 } },
    custom = { { id = "p1", kind = "reminder", source = "paste", at = 1, baseRev = 0, t = 20, text = "Aura Mastery", tag = "Aegispal" } },
  } } }
  local shown = PM.CompilePlan(plan, nil, TESTER, { db = db })
  assertEqual(byId(shown, "cd:c1"), nil)
  assertEqual(byId(shown, "p1"), nil, "the pasted copy of a hidden line stays quiet")
  local mine, all = PM.CompilePlan(plan, nil, TESTER, { db = db, includeHidden = true })
  assertEqual(#mine, #shown + 1)
  assertEqual(#all, #shown + 1)
  assertEqual(byId(all, "cd:c1").hidden, true)
  assertEqual(byId(all, "p1"), nil)
  local edited = byId(all, "cd:c2")
  assertEqual(edited.edited, true)
  assertEqual(edited.baseAbsT, 40)
  assertEqual(edited.absT, 38)
  assertEqual(edited.base.text, "Bubble")
  assertEqual(edited.base.countdown, 3)
  assertEqual(edited.text, "Mine")
  db.personalReminders["3420-16"].overrides["cd:c2"] = { muted = false }
  assertEqual(byId(PM.CompilePlan(plan, nil, TESTER, { db = db }), "cd:c2").edited, nil, "nothing applies")
end)

local KNOWN_FIELDS = { hidden = true, muted = true, offset = true, text = true, soundName = true, ttsText = true, countdown = true }

local function assertOnlyKnownFields(db)
  for _, bucket in pairs(db.personalReminders) do
    for id, ov in pairs(bucket.overrides or {}) do
      assertTrue(next(ov) ~= nil, "empty override " .. id)
      for k in pairs(ov) do assertTrue(KNOWN_FIELDS[k], "unknown override field " .. tostring(k)) end
    end
  end
end

test("6.1b: PlanMerge edit ops add, change, remove and restore your own lines", function()
  local PM = Reminders.PlanMerge
  local key = "3420-16"
  local db = { livePush = { [key] = guildPlan(7777) } }
  local function bucket() return db.personalReminders[key] end
  withServerTime(1766300000, function()
    local fields = { t = 5, text = "Stone", colors = { 1, 0, 0, 1 }, deep = { {}, "x" }, id = "no", source = "no" }
    local id = PM.AddCustom(key, fields, db)
    local e = bucket().custom[1]
    assertEqual(id, "own:1766300000:1")
    assertEqual(e.id, id)
    assertEqual(e.kind, "reminder")
    assertEqual(e.source, "added")
    assertEqual(e.at, 1766300000)
    assertEqual(e.baseRev, 7777)
    assertTrue(e.colors ~= fields.colors, "copied in")
    assertEqual(e.deep[1], nil, "one level only")
    local copyOut = PM.GetCustom(key, id, db)
    copyOut.colors[1] = 9
    assertEqual(e.colors[1], 1, "copied out")

    local rev = bucket().rev
    assertTrue(PM.UpdateCustom(key, id, { text = "Pot", colors = PM.REMOVE, id = "x", source = "x", at = 0, kind = PM.REMOVE, baseRev = "x" }, db))
    assertEqual(e.text, "Pot")
    assertEqual(e.colors, nil)
    assertEqual(e.id, id)
    assertEqual(e.source, "added")
    assertEqual(e.at, 1766300000)
    assertEqual(e.kind, "reminder")
    assertEqual(e.baseRev, 7777)
    assertTrue(bucket().rev > rev)
    PM.UpdateCustom(key, id, { kind = "" }, db)
    assertEqual(e.kind, "reminder", "the kind never changes")
    assertFalse(PM.UpdateCustom(key, "nope", { text = "x" }, db))

    rev = bucket().rev
    local removed, index = PM.RemoveCustom(key, id, db)
    assertEqual(index, 1)
    assertEqual(removed.text, "Pot")
    assertTrue(bucket().rev > rev)
    assertEqual(PM.AddCustom(key, {}, db), "own:1766300000:2", "a deleted id is not reused")
    assertTrue(PM.RestoreCustom(key, removed, index, db))
    assertEqual(bucket().custom[1].id, id)
    assertFalse(PM.RestoreCustom(key, removed, index, db), "id in use")
    assertEqual(PM.RemoveCustom(key, "nope", db), nil)
    assertEqual(PM.AddCustom("9999-16", {}, db), "own:1766300000:3")
    assertEqual(db.personalReminders["9999-16"].custom[1].baseRev, 0, "no plan")
  end)
end)

test("6.1b: ReplaceOverride writes only the fields the server keeps and can unset one", function()
  local PM = Reminders.PlanMerge
  local db = {}
  assertFalse(PM.ReplaceOverride("3420-16", "cd:c1", nil, db))
  assertEqual(db.personalReminders, nil, "nothing to remove creates nothing")
  assertTrue(PM.ReplaceOverride("3420-16", "cd:c1", { offset = -2, text = "A", glowUnits = "x", muted = "yes" }, db))
  local bucket = db.personalReminders["3420-16"]
  assertOnlyKnownFields(db)
  assertEqual(bucket.overrides["cd:c1"].muted, nil)
  local rev = bucket.rev
  assertTrue(PM.ReplaceOverride("3420-16", "cd:c1", { offset = -2 }, db))
  assertEqual(bucket.overrides["cd:c1"].text, nil)
  assertTrue(bucket.rev > rev)
  assertTrue(PM.ReplaceOverride("3420-16", "cd:c1", { unknown = 1 }, db))
  assertEqual(bucket.overrides["cd:c1"], nil)
end)

test("6.1b: view maths, zoom limits, ruler steps and visible range", function()
  local TM = Reminders.TimelineModel
  local v = TM.NewView({ width = 620, minT = -20, maxT = 600 })
  assertEqual(TM.TimeToX(v, -20), 0)
  assertEqual(TM.TimeToX(v, 600), 620)
  assertEqual(TM.XToTime(v, 310), 290)
  assertEqual(TM.TickStep(v), 60)
  TM.ZoomAt(v, 310, 10)
  assertEqual(v.pps, 10)
  assertTrue(math.abs(TM.XToTime(v, 310) - 290) < 1e-9, "the time under the cursor stays")
  assertEqual(TM.TickStep(v), 5)
  TM.ZoomAt(v, 0, 100)
  assertEqual(v.pps, 40, "closest zoom")
  assertEqual(TM.TickStep(v), 5)
  TM.Pan(v, 1e6)
  assertEqual(v.from, -20)
  TM.Pan(v, -1e6)
  assertEqual(v.from, 600 - 620 / 40)
  TM.Pan(v, 40)
  assertEqual(v.from, 600 - 620 / 40 - 1)
  TM.ZoomAt(v, 100, 0.0001)
  assertEqual(v.pps, 1, "can't zoom out past the whole range")
  assertEqual(v.from, -20)
  local short = TM.NewView({ width = 1000, minT = 0, maxT = 10 })
  assertEqual(short.pps, 100, "a short range still fills the width")
  assertEqual(TM.TickStep(short), 1)

  local casts = {}
  for i = 1, 2000 do casts[i] = i * 0.5 end
  local view = TM.NewView({ width = 400, minT = -20, maxT = 1015 })
  local first, last = TM.VisibleRange(casts, view)
  assertEqual(first, 1)
  assertEqual(last, 2000)
  TM.ZoomAt(view, 0, 1000)
  view.from = 100
  first, last = TM.VisibleRange(casts, view)
  assertEqual(casts[first], 100)
  assertEqual(casts[last], 110)
  first, last = TM.VisibleRange({}, view)
  assertTrue(first > last)
  view.from = 1000.2
  first, last = TM.VisibleRange(casts, view)
  assertTrue(first > last)
end)

test("6.1b: snapping and row stacking", function()
  local TM = Reminders.TimelineModel
  local casts = { 10.3, 12.1, 50 }
  local wide = { pps = 5 } -- 6 px = 1.2 s
  assertEqual(TM.Snap(11.24, casts, wide), 12.1)
  assertEqual(select(2, TM.Snap(11.1, casts, wide)), 10.3)
  assertEqual(TM.Snap(14.24, casts, wide), 14)
  assertEqual(TM.Snap(14.26, casts, wide), 14.5)
  assertEqual(TM.Snap(48.9, casts, wide), 50)
  assertEqual(TM.Snap(48.7, casts, wide), 48.5)
  assertEqual(TM.Snap(48.5, casts, { pps = 2 }), 50, "6 px = 3 s here, but never more than 1.5 s")
  assertEqual(select(2, TM.Snap(48.4, casts, { pps = 2 })), nil)
  assertEqual(TM.Snap(-3.3, casts, wide), -3.5)
  local close = { view = { pps = 40 } } -- 6 px = 0.15 s
  assertEqual(TM.Snap(10.42, casts, close), 10.3)
  assertEqual(TM.Snap(10.47, casts, close), 10.5)
  assertEqual(TM.Snap(49.8, casts, { free = true }), 49.8)
  assertEqual(TM.Snap(0.1 + 0.2, casts, { free = true }), 0.3)
  assertEqual(TM.Snap(7.2, nil, wide), 7)

  local rows, count = TM.StackRows({ { x = 50, w = 20 }, { x = 0, w = 20 }, { x = 0, w = 20 }, { x = 21, w = 10 }, { x = 22, w = 10 } }, 2)
  assertEqual(table.concat(rows, ","), "1,1,2,3,1")
  assertEqual(count, 3)
  assertEqual(select(2, TM.StackRows({}, 2)), 0)
end)

local function timelineData()
  local plan = guildPlan(5000, 20)
  plan.cds.c2 = { row = "r1", spellId = 642, ph = 2, pt = 10, timer = "phase", note = "Bubble", countdown = 3 }
  plan.cds.c3 = { row = "r1", spellId = 633, t = -10, note = "Pre" }
  plan.rows.r2 = { name = "Teammate", realm = "Area 52", key = "teammate-area52", class = "PRIEST" }
  plan.cds.t1 = { row = "r2", spellId = 62618, t = 30, timer = "pull", note = "Theirs" }
  local timeline = {
    duration = 200,
    phases = { { n = 2, t = 60.3, label = "P2" }, { n = 1, t = 0, label = "P1" } },
    abilities = { [7] = { name = "Slam", kind = "tank" }, [9] = { name = "Wave" } },
    casts = { { 80, 7 }, { 15, 9 }, { 40, 7 }, { 15, 8, 1 } },
  }
  return plan, timeline
end

test("6.1b: Build sorts a boss into phases, ability lanes, your lines, theirs and orphans", function()
  local TM = Reminders.TimelineModel
  local plan, timeline = timelineData()
  local db = { personalReminders = { ["3420-16"] = {
    overrides = { ["cd:c1"] = { hidden = true }, ["cd:gone"] = { offset = 2 }, ["note:old"] = { muted = true }, ["cd:empty"] = {}, ["note:junk"] = { legacy = 1 }, ["own:1:1"] = { muted = true } },
    custom = {
      { id = "own:1:1", kind = "reminder", source = "added", at = 1, baseRev = 0, t = -30, text = "Early" },
      { id = "paste:1:1", kind = "reminder", source = "paste", at = 1, baseRev = 0, t = 90, text = "Tanks", tag = "tank" },
    },
  } } }
  local m = TM.Build(plan, timeline, TESTER, { db = db })
  assertEqual(m.bossKey, "3420-16")
  assertEqual(m.duration, 200)
  assertEqual(m.minT, -35)
  assertEqual(m.maxT, 215)
  assertEqual(m.phases[1].n, 1)
  assertEqual(m.phases[1].endT, 60.3)
  assertEqual(m.phases[2].endT, 200)
  assertEqual(#m.abilities, 3)
  assertEqual(m.abilities[1].name, "Spell #8")
  assertEqual(m.abilities[2].name, "Wave")
  assertEqual(m.abilities[3].kind, "tank")
  assertEqual(table.concat(m.abilities[3].casts, ","), "40,80")
  assertEqual(table.concat(m.castTimes, ","), "15,40,80")
  assertEqual(#m.mine, 3)
  assertEqual(byId(m.mine, "cd:c1").hidden, true)
  assertEqual(#m.own, 1)
  assertEqual(byId(m.own, "own:1:1").source, "added")
  assertEqual(#m.others, 2)
  assertEqual(byId(m.others, "paste:1:1").source, "paste")
  assertEqual(#m.orphans, 2)
  assertEqual(m.orphans[1].id, "cd:gone")
  assertEqual(m.orphans[1].fields.offset, 2)

  local bare = TM.Build(nil, nil, TESTER, { db = {}, bossKey = "3420-16" })
  assertEqual(bare.minT, -20)
  assertEqual(bare.maxT, 600)
  assertEqual(#bare.phases + #bare.abilities + #bare.castTimes + #bare.mine + #bare.own + #bare.others + #bare.orphans, 0)
  local noPlan = TM.Build(nil, timeline, TESTER, { db = db, bossKey = "3420-16" })
  assertEqual(#noPlan.orphans, 0)
  assertEqual(#noPlan.own, 1)
  assertEqual(#noPlan.others, 1)
  assertEqual(#noPlan.abilities, 3)
  assertEqual(#TM.Build(plan, nil, TESTER, { db = {} }).mine, 3)
end)

test("6.1b: 2000 casts build into sorted lanes", function()
  local TM = Reminders.TimelineModel
  local casts = {}
  for i = 1, 2000 do casts[i] = { (2001 - i) / 10, i % 7 } end
  local m = TM.Build(nil, { duration = 200, casts = casts, abilities = {} }, TESTER, { db = {}, bossKey = "3420-16" })
  assertEqual(#m.castTimes, 2000)
  assertEqual(#m.abilities, 7)
  local total = 0
  for _, lane in ipairs(m.abilities) do
    total = total + #lane.casts
    for i = 2, #lane.casts do assertTrue(lane.casts[i] > lane.casts[i - 1]) end
  end
  assertEqual(total, 2000)
  assertEqual(TM.Snap(100.04, m.castTimes, { pps = 40 }), 100)
end)

-- A window session: `build()` again after every edit, as the UI does.
local function session(plan, timeline, db, bossKey)
  local TM = Reminders.TimelineModel
  local s = { db = db or {}, history = TM.History(), key = bossKey or "3420-16" }
  function s.build()
    return TM.Build(plan, timeline, TESTER, { db = s.db, bossKey = s.key })
  end
  function s.line(id)
    local m = s.build()
    return byId(m.mine, id) or byId(m.own, id) or byId(m.others, id), m
  end
  function s.rev()
    local sum = 0
    for _, b in pairs(s.db.personalReminders or {}) do sum = sum + (b.rev or 0) end
    return sum
  end
  -- Run one edit call on line `id` and remember it; the rev must go up.
  function s.edit(fn, id, ...)
    local line, m = s.line(id)
    local before = s.rev()
    local record, why = TM[fn](m, line, ...)
    if record then
      s.history:Push(record)
      assertTrue(s.rev() > before, fn .. " stamps the bucket")
    else
      assertEqual(s.rev(), before, fn .. " wrote nothing")
    end
    if s.db.personalReminders then assertOnlyKnownFields(s.db) end
    return record, why
  end
  function s.undo(method)
    local before = s.rev()
    local ok, label = s.history[method or "Undo"](s.history, s.key)
    if ok then assertTrue(s.rev() > before, "undo and redo stamp too") end
    return ok, label
  end
  return s
end

local function near(a, b, msg)
  assertTrue(a and math.abs(a - b) < 1e-9, string.format("%s: expected %s, got %s", msg or "time", b, tostring(a)))
end

test("6.1b: retiming a plan line writes an offset and compiles to the target time", function()
  local s = session(timelineData())
  local function ov(id)
    local b = s.db.personalReminders["3420-16"]
    return b.overrides[id]
  end
  s.edit("Retime", "cd:c1", 18)
  near(s.line("cd:c1").absT, 18)
  assertEqual(ov("cd:c1").offset, -2)
  assertEqual(select(2, s.edit("Retime", "cd:c1", 18)), "no_change")
  s.edit("Retime", "cd:c1", 20)
  assertEqual(ov("cd:c1"), nil, "back on the plan's time: no override")
  s.edit("Retime", "cd:c1", -8)
  near(s.line("cd:c1").absT, 0, "a plan line can't move before the pull")
  -- Phase timed: keeps its phase, stops at its start (60.3).
  s.edit("Retime", "cd:c2", 75.4)
  local line = s.line("cd:c2")
  near(line.absT, 75.4)
  assertEqual(line.ph, 2)
  near(line.pt, 15.1)
  s.edit("Retime", "cd:c2", 30)
  near(s.line("cd:c2").absT, 60.3)
  assertEqual(s.line("cd:c2").ph, 2)
  near(ov("cd:c2").offset, -10)
  -- Pre-pull: earlier, later, and across the pull.
  for _, t in ipairs({ -12, -7, 0, 4 }) do
    s.edit("Retime", "cd:c3", t)
    local pre = s.line("cd:c3")
    near(pre.absT, t)
    assertEqual(pre.prePull, t < 0)
  end
  assertEqual(select(2, s.edit("Retime", "cd:c1", 0 / 0)), "bad_time")
  assertEqual(select(2, s.edit("Retime", "cd:t1", 5)), "read_only")
  assertEqual(select(2, s.edit("SetHidden", "cd:t1", true)), "read_only")
  assertEqual(select(2, s.edit("Duplicate", "cd:t1", 5)), "read_only")
  assertEqual(select(2, s.edit("Remove", "cd:c1")), "not_own")
end)

test("6.1b: hide, mute, text and reset on a plan line, then undo and redo them all", function()
  local TM = Reminders.TimelineModel
  local s = session(timelineData())
  local function ov() return (Reminders.PlanMerge.GetOverride("3420-16", "cd:c2", s.db)) end
  s.edit("SetFields", "cd:c2", { text = "Mine", countdown = 5, soundName = "Raid Warning", ttsText = "go" })
  s.edit("SetHidden", "cd:c2", true)
  s.edit("SetMuted", "cd:c2", true)
  assertEqual(s.line("cd:c2").hidden, true)
  assertEqual(select(2, s.edit("SetMuted", "cd:c2", true)), "no_change")
  s.edit("SetFields", "cd:c2", { text = "Bubble", ttsText = "", countdown = Reminders.PlanMerge.REMOVE })
  assertEqual(ov().text, nil, "the plan's own text is no edit")
  assertEqual(ov().ttsText, nil)
  assertEqual(ov().countdown, nil)
  assertEqual(ov().soundName, "Raid Warning")
  assertEqual(select(2, s.edit("SetFields", "cd:c2", { soundName = string.rep("x", 501) })), "bad_value")
  -- Text is cut to 200 characters (not bytes), so the server never refuses the upload.
  local smile = "\240\159\152\128"
  s.edit("SetFields", "cd:c2", { text = string.rep(smile, 260), ttsText = string.rep("\195\169", 600) })
  assertEqual(ov().text, string.rep(smile, 200))
  assertEqual(ov().ttsText, string.rep("\195\169", 200))
  s.undo()
  assertFalse(Reminders.PlanMerge.CleanOverride({ text = string.rep(smile, 251) }), "502 UTF-16 units")
  assertTrue(Reminders.PlanMerge.CleanOverride({ text = string.rep("\195\169", 500) }))
  -- Unset removes the key; it never stores false.
  s.edit("SetMuted", "cd:c2", false)
  s.edit("SetHidden", "cd:c2", false)
  assertEqual(ov().muted, nil)
  assertEqual(ov().hidden, nil)
  s.edit("SetMuted", "cd:c2", true)
  s.edit("SetHidden", "cd:c2", true)
  assertEqual(select(2, s.edit("SetFields", "cd:c2", { spellId = 642 })), "no_change", "the plan's own spell")
  assertEqual(select(2, s.edit("SetFields", "cd:c2", { time = s.line("cd:c2").absT, junk = 1 })), "no_change")
  s.edit("ResetToPlan", "cd:c2")
  assertEqual(ov(), nil)
  assertEqual(select(2, s.edit("ResetToPlan", "cd:c2")), "no_change")

  assertEqual(s.history:CanUndo(s.key), "Reset to plan")
  local labels = {}
  while s.history:CanUndo(s.key) do labels[#labels + 1] = select(2, s.undo()) end
  assertEqual(table.concat(labels, ","), "Reset to plan,Hide,Mute,Show,Unmute,Edit,Mute,Hide,Edit")
  assertEqual(ov(), nil)
  assertEqual(select(2, s.undo()), "empty")
  assertEqual(s.history:CanRedo(s.key), "Edit")
  s.undo("Redo")
  assertEqual(ov().text, "Mine")
  s.undo("Redo")
  assertEqual(ov().hidden, true)
  s.edit("SetMuted", "cd:c2", true)
  assertEqual(s.history:CanRedo(s.key), nil, "a new edit clears redo")
  assertEqual(s.history:CanUndo("9999-16"), nil, "history is per boss")
  assertEqual(s.history:Push(nil), nil)
  for i = 1, 120 do s.edit("Retime", "cd:c1", i % 2 == 0 and 25 or 30) end
  local undone = 0
  while s.undo() do undone = undone + 1 end
  assertEqual(undone, 100, "capped")
  assertTrue(TM.History():Undo("3420-16") == false)
end)

test("6.1b: your own lines take the phase under the cursor, in every kind of time", function()
  local TM = Reminders.TimelineModel
  local plan, timeline = timelineData()
  local s = session(plan, timeline)
  for _, c in ipairs({ { -8, "pull", 1, -8 }, { 0, "phase", 1, 0 }, { 45.5, "phase", 1, 45.5 }, { 60.3, "phase", 2, 0 }, { 90.7, "phase", 2, 30.4 } }) do
    local T, timer, ph, pt = c[1], c[2], c[3], c[4]
    local m = s.build()
    local record = s.history:Push(TM.Add(m, { text = "Stone", countdown = 3 }, T))
    local line = s.line(record.id)
    near(line.absT, T)
    near(line.pt, pt)
    assertEqual(line.timer, timer)
    assertEqual(line.ph, ph)
    assertEqual(line.prePull, T < 0)
    assertEqual(line.isMine, true)
    assertEqual(line.source, "added")
  end
  -- Drag one across phases and back before the pull.
  local id = s.db.personalReminders["3420-16"].custom[1].id
  for _, t in ipairs({ 100.1, 12, -3 }) do
    s.edit("Retime", id, t)
    near(s.line(id).absT, t)
  end
  assertEqual(select(2, s.edit("Retime", id, -3)), "no_change")
  assertEqual(select(2, s.edit("ResetToPlan", id)), "not_plan")
  assertEqual(select(2, TM.Add(s.build(), { text = string.rep("x", 4001) }, 5)), "bad_value")
  assertEqual(select(2, TM.Add(s.build(), {}, nil)), "bad_time")
end)

test("6.1b: pasted lines retime, edit and copy; an old override never wins over the new time", function()
  local plan, timeline = timelineData()
  local db = { personalReminders = { ["3420-16"] = {
    overrides = { ["paste:1:1"] = { offset = 5, text = "Old", muted = true } },
    custom = {
      { id = "paste:1:1", kind = "reminder", source = "paste", at = 1, baseRev = 0, timer = "phase", ph = 2, pt = 5, t = 5, tag = "everyone", text = "Spread", prePull = false },
    },
  } } }
  local s = session(plan, timeline, db)
  near(s.line("paste:1:1").absT, 70.3)
  assertEqual(select(2, s.edit("Retime", "paste:1:1", 70.3)), "no_change")
  s.edit("Retime", "paste:1:1", 33)
  local line = s.line("paste:1:1")
  near(line.absT, 33)
  assertEqual(line.ph, 1)
  assertEqual(line.muted, true)
  assertEqual(line.text, "Old")
  assertEqual(db.personalReminders["3420-16"].overrides["paste:1:1"].offset, nil)
  s.edit("SetMuted", "paste:1:1", false)
  assertEqual(s.line("paste:1:1").muted, nil, "an old mute override is cleared")
  s.edit("SetFields", "paste:1:1", { text = "New", duration = 6, time = 61, source = "added", id = "x" })
  line = s.line("paste:1:1")
  assertEqual(line.text, "New")
  assertEqual(line.duration, 6)
  assertEqual(line.source, "paste")
  near(line.absT, 61)
  local copy = s.edit("Duplicate", "paste:1:1", 100)
  local twin = s.line(copy.id)
  assertEqual(twin.text, "New")
  assertEqual(twin.duration, 6)
  assertEqual(twin.source, "added")
  assertEqual(twin.muted, nil)
  near(twin.absT, 100)
  local of = s.edit("Duplicate", "cd:c2", -4)
  local pre = s.line(of.id)
  assertEqual(pre.text, "Bubble")
  assertEqual(pre.spellId, 642)
  assertEqual(pre.countdown, 3)
  near(pre.absT, -4)
  while s.undo() do end
  line = s.line("paste:1:1")
  near(line.absT, 70.3, "undo puts the override and the entry back")
  assertEqual(line.text, "Old")
  assertEqual(#db.personalReminders["3420-16"].custom, 1)

  -- No phase times (boss mod phases only): the line stays in its phase.
  local bare = session(nil, nil, db)
  bare.edit("Retime", "paste:1:1", 20)
  local kept = bare.line("paste:1:1")
  assertEqual(kept.ph, 2)
  near(kept.absT, 25 - 5)
  local dup = bare.edit("Duplicate", "paste:1:1", 30)
  assertEqual(bare.line(dup.id).ph, 2)
end)

test("6.1b: delete and undo keep the list order; a vanished target fails cleanly", function()
  local TM = Reminders.TimelineModel
  local s = session(timelineData())
  local ids = {}
  for i = 1, 3 do ids[i] = s.history:Push(TM.Add(s.build(), { text = "Line " .. i }, i * 10)).id end
  local function order()
    local out = {}
    for _, e in ipairs(s.db.personalReminders["3420-16"].custom) do out[#out + 1] = e.text end
    return table.concat(out, ",")
  end
  s.edit("SetMuted", ids[2], true)
  assertEqual(s.db.personalReminders["3420-16"].custom[2].muted, true)
  assertEqual(s.db.personalReminders["3420-16"].overrides[ids[2]], nil, "no override for an own line")
  Reminders.PlanMerge.SetOverride("3420-16", ids[2], { text = "Kept" }, s.db)
  s.edit("Remove", ids[2])
  s.edit("Remove", ids[1])
  assertEqual(order(), "Line 3")
  assertEqual(s.db.personalReminders["3420-16"].overrides[ids[2]], nil, "its override goes with it")
  s.undo()
  s.undo()
  assertEqual(order(), "Line 1,Line 2,Line 3")
  assertEqual(s.line(ids[2]).muted, true)
  assertEqual(s.line(ids[2]).text, "Kept")
  s.undo("Redo")
  assertEqual(order(), "Line 1,Line 3")
  s.edit("SetHidden", ids[1], true)
  assertEqual(s.line(ids[1]).hidden, true)
  local shown = Reminders.PlanMerge.CompilePlan(nil, nil, TESTER, { db = s.db, bossKey = "3420-16" })
  assertEqual(byId(shown, ids[1]), nil, "a hidden own line does not play")
  s.undo()

  -- Something else deletes a line that has an edit to undo.
  s.edit("Retime", ids[3], 55)
  Reminders.PlanMerge.RemoveCustom("3420-16", ids[3], s.db)
  local ok, why = s.undo()
  assertFalse(ok)
  assertEqual(why, "gone")
  assertEqual(order(), "Line 1")
  assertEqual(s.history:CanUndo(s.key), "Delete", "the dead record is dropped")
  local stale = s.build()
  assertEqual(select(2, TM.Retime(stale, { id = ids[3], kind = "personal" }, 5)), "gone")
  s.edit("SetHidden", "cd:c1", true)
  Reminders.PlanMerge.ClearBoss("3420-16", s.db)
  assertEqual(select(2, s.undo()), "gone")
end)

test("6.1b: dismissing an orphan can be undone", function()
  local TM = Reminders.TimelineModel
  local s = session(timelineData())
  Reminders.PlanMerge.SetOverride("3420-16", "cd:gone", { offset = 2, text = "Old" }, s.db)
  assertEqual(select(2, TM.DismissOrphan(s.build(), "cd:c1")), "not_orphan")
  s.history:Push(TM.DismissOrphan(s.build(), "cd:gone"))
  assertEqual(#s.build().orphans, 0)
  assertTrue(s.undo())
  assertEqual(s.build().orphans[1].fields.text, "Old")
end)

test("6.1b: dragging phase lines, also where the phase is missing", function()
  local TM = Reminders.TimelineModel
  local plan = guildPlan(5000, 20)
  plan.cds.c2 = { row = "r1", spellId = 642, t = 123, ph = 2, pt = 3, timer = "phase" }
  plan.cds.c3 = { row = "r1", spellId = 633, t = 260, ph = 3, pt = 20, timer = "phase" }
  local timeline = { duration = 300, phases = { { n = 1, t = 0 }, { n = 2, t = 120 } } }
  local s = session(plan, timeline, { personalReminders = { ["3420-16"] = { overrides = { ["cd:c2"] = { offset = -5 } }, custom = {} } } })
  local moved = s.line("cd:c2")
  near(moved.absT, 120, "where it fires")
  assertEqual(moved.pt, 0)
  assertEqual(moved.t, 0)

  local missing = s.line("cd:c3")
  near(missing.absT, 260)
  near(missing.pt, 20)
  near(missing.t, 20)
  s.edit("Retime", "cd:c3", 270.04)
  near(s.line("cd:c3").absT, 270)
  near(s.line("cd:c3").pt, 30)
  assertEqual(s.db.personalReminders["3420-16"].overrides["cd:c3"].offset, 10)
  s.edit("Retime", "cd:c3", 100)
  near(s.line("cd:c3").absT, 240, "pt is 0 there")
  near(s.line("cd:c3").pt, 0)
  -- With no timeline at all, the stored time places it too.
  near(TM.Build(plan, nil, TESTER, { db = {} }).mine[3].absT, 260)

  -- An own line whose phase goes missing is drawn where it was put.
  local own = s.history:Push(TM.Add(s.build(), { text = "Stone" }, 130))
  local entry = Reminders.PlanMerge.GetCustom("3420-16", own.id, s.db)
  assertEqual(entry.t, 130)
  assertEqual(entry.pt, 10)
  local bare = session(nil, nil, s.db)
  near(bare.line(own.id).absT, 130)
  bare.edit("Retime", own.id, 135)
  near(bare.line(own.id).absT, 135)
  near(bare.line(own.id).pt, 15)
  bare.edit("Retime", own.id, 50)
  near(bare.line(own.id).absT, 120, "pt is 0 there")
end)

test("6.1b: a pushed note's lines are read only, and have no orphans", function()
  local TM = Reminders.TimelineModel
  local plan = { encounterId = 3420, difficultyId = 16, planRev = 9, reminders = { { id = "paste-1", t = 10, pt = 10, text = "Soak", tag = "everyone" } } }
  local s = session(plan, nil, { personalReminders = { ["3420-16"] = { overrides = { ["cd:gone"] = { offset = 1 } }, custom = {} } } })
  local m = s.build()
  assertEqual(m.mine[1].readOnly, true)
  assertEqual(#m.orphans, 0)
  for _, call in ipairs({ { "Retime", 20 }, { "SetFields", { text = "x" } }, { "SetHidden", true }, { "SetMuted", true }, { "ResetToPlan" }, { "Duplicate", 30 } }) do
    assertEqual(select(2, s.edit(call[1], "paste-1", call[2])), "read_only", call[1])
  end
  local record = s.history:Push(TM.Add(s.build(), { text = "Mine" }, 30))
  assertEqual(s.line(record.id).readOnly, nil)
  s.edit("Retime", record.id, 40)
  local normal = session(timelineData()).build()
  assertEqual(normal.mine[1].readOnly, nil)
  assertEqual(normal.others[1].readOnly, true)
end)

test("6.1b review C7: no line can be dragged before the longest pull timer", function()
  local TM = Reminders.TimelineModel
  local model = { phases = { { n = 1, t = 0 } } }
  local own = { kind = "personal", absT = 5, baseAbsT = 5, base = {} }
  assertEqual(TM.ClampTime(model, own, -500), -60)
  assertEqual(TM.ClampTime(model, own, -12), -12)
  own.absT = -80 -- already earlier: it may move later, never further back
  assertEqual(TM.ClampTime(model, own, -500), -80)
  assertEqual(TM.ClampTime(model, own, -70), -70)
  local early = { kind = "cd", absT = -5, baseAbsT = -5, base = {} }
  assertEqual(TM.ClampTime(model, early, -500), -60)
  -- A line of your own that keeps its phase stops at its start, whichever way it keeps it.
  local phased = { kind = "personal", ph = 2, absT = 130, baseAbsT = 130, base = { pt = 10 } }
  assertEqual(TM.ClampTime(model, phased, 0), 120, "one saved phase")
  model.phases = { { n = 1, t = 0 }, { n = 2, t = 120 } }
  assertEqual(TM.ClampTime(model, phased, 0), 0, "placed by the timeline")
  phased.phaseMissing = true
  assertEqual(TM.ClampTime(model, phased, 0), 120)
  phased.phaseMissing, phased.sharedPaste = nil, true
  assertEqual(TM.ClampTime(model, phased, 0), 120)
end)

test("6.1b: undo is skipped when the line changed or was cleared since", function()
  local PM, TM = Reminders.PlanMerge, Reminders.TimelineModel
  local s = session(timelineData())
  local key = "3420-16"
  s.edit("SetHidden", "cd:c1", true)
  s.edit("Retime", "cd:c2", 80)
  PM.SetOverride(key, "cd:c2", { muted = true }, s.db)
  local ok, why = s.undo()
  assertFalse(ok)
  assertEqual(why, "changed")
  assertEqual(PM.GetOverride(key, "cd:c2", s.db).muted, true, "left as it is")
  assertTrue(s.undo(), "older edits still undo")
  assertEqual(PM.GetOverride(key, "cd:c1", s.db), nil)

  -- A deleted paste stays gone once the pastes are cleared, also when it was the only one.
  local function paste(at)
    PM.StorePaste({ encounterId = 3420, difficultyId = 16, reminders = { { t = 50, pt = 50, ph = 1, timer = "pull", text = "Pasted" } } }, at, 0, s.db)
    return "paste:" .. at .. ":1"
  end
  local own = s.history:Push(TM.Add(s.build(), { text = "Own" }, 10))
  for i, clear in ipairs({ function() PM.ClearPaste(nil, s.db) end, function() PM.ClearPaste(key, s.db) end, function() paste(99) end }) do
    s.edit("Remove", paste(i))
    clear()
    assertEqual(select(2, s.undo()), "gone", "clear " .. i)
    assertEqual(PM.GetCustom(key, "paste:" .. i .. ":1", s.db), nil)
  end
  -- Clearing pastes leaves undo of your own lines alone; clearing the boss does not.
  s.edit("Remove", own.id)
  PM.ClearPaste(nil, s.db)
  assertTrue(s.undo())
  s.edit("Remove", own.id)
  PM.ClearBoss(key, s.db)
  assertEqual(select(2, s.undo()), "gone")
  assertEqual(PM.GetCustom(key, own.id, s.db), nil)
end)

test("6.1b: an edited paste stays a paste, and a tag passes through on your own lines", function()
  local PM, TM = Reminders.PlanMerge, Reminders.TimelineModel
  local s = session(timelineData())
  PM.StorePaste({ encounterId = 3420, difficultyId = 16, reminders = { { t = 50, pt = 50, ph = 1, timer = "pull", text = "Pasted" } } }, 1, 0, s.db)
  s.edit("SetFields", "paste:1:1", { text = "Edited", time = 55 })
  s.edit("SetHidden", "paste:1:1", true)
  s.edit("SetHidden", "paste:1:1", false)
  local entry = PM.GetCustom("3420-16", "paste:1:1", s.db)
  assertEqual(entry.source, "paste")
  assertEqual(entry.hidden, nil, "removed, not false")
  assertEqual(s.db.personalReminders["3420-16"].overrides["paste:1:1"], nil)
  assertEqual(PM.GetPasteInfo("3420-16", s.db).count, 1)

  local record = s.history:Push(TM.Add(s.build(), { text = "Holy only", tag = "65" }, 25))
  local line = s.line(record.id)
  assertEqual(line.audience, "65")
  assertEqual(line.isMine, true)
  assertEqual(PM.GetCustom("3420-16", record.id, s.db).tag, "65")
  s.edit("SetFields", record.id, { tag = "66" })
  assertEqual(s.line(record.id).isMine, false)
  s.edit("SetFields", record.id, { tag = PM.REMOVE })
  assertEqual(PM.GetCustom("3420-16", record.id, s.db).tag, nil)
end)

test("6.1b: a planless boss shows your lines and the untagged paste, each edited where it is stored", function()
  local PM, TM = Reminders.PlanMerge, Reminders.TimelineModel
  local db = {}
  PM.StorePaste({ encounterId = 0, difficultyId = 16, reminders = { { t = 5, pt = 5, ph = 1, timer = "pull", text = "Untagged" } } }, 1, 0, db)
  local s = session(nil, nil, db, "9999-16")
  local own = s.history:Push(TM.Add(s.build(), { text = "Stone" }, 90))
  local m = s.build()
  assertEqual(#m.own, 2)
  assertEqual(s.line(own.id).bucketKey, "9999-16")
  assertEqual(s.line("paste:1:1").bucketKey, "0-16")
  local function untagged() return db.personalReminders["0-16"].custom[1] end
  s.edit("SetFields", "paste:1:1", { text = "Edited" })
  s.edit("SetHidden", "paste:1:1", true)
  assertEqual(untagged().text, "Edited")
  assertEqual(untagged().hidden, true)
  assertEqual(#db.personalReminders["9999-16"].custom, 1, "nothing copied over")
  assertTrue(s.undo())
  assertTrue(s.undo())
  assertEqual(untagged().hidden, nil)
  assertEqual(untagged().text, "Untagged")
  assertEqual(untagged().edited, nil)
  s.edit("Remove", "paste:1:1")
  assertEqual(#db.personalReminders["0-16"].custom, 0)
  assertTrue(s.undo())
  assertEqual(untagged().text, "Untagged")
  local dup = s.edit("Duplicate", "paste:1:1", 30)
  assertEqual(s.line(dup.id).bucketKey, "9999-16")
  s.edit("Remove", "paste:1:1")
  PM.ClearPaste("0-16", db)
  assertEqual(select(2, s.undo()), "gone")
end)

test("6.1b: an edited paste is never dropped as a repeat of a plan line", function()
  local PM = Reminders.PlanMerge
  local plan = guildPlan(5000, 20)
  local db = { personalReminders = { ["3420-16"] = { custom = {
    { id = "paste:1:1", kind = "reminder", source = "paste", at = 1, baseRev = 0, t = 50, pt = 50, ph = 1, timer = "pull", spellId = 31821, text = "Aura Mastery", tag = "Aegispal" },
  } } } }
  local s = session(plan, nil, db)
  local function entry() return (PM.GetCustom("3420-16", "paste:1:1", db)) end
  local function played() return #PM.CompilePlan(plan, nil, TESTER, { db = db }) end
  s.edit("Retime", "paste:1:1", 20)
  assertEqual(entry().edited, true)
  assertTrue(s.line("paste:1:1") ~= nil)
  assertEqual(played(), 2)
  assertTrue(s.undo())
  assertEqual(entry().edited, nil)
  assertEqual(entry().t, 50)
  assertEqual(select(2, s.edit("SetFields", "paste:1:1", { edited = true })), "no_change")
  s.edit("SetMuted", "paste:1:1", true)
  local dup = s.edit("Duplicate", "paste:1:1", 70)
  assertEqual(PM.GetCustom("3420-16", dup.id, db).edited, nil)
end)

local function ownEntry(id, fields)
  local e = { id = id, kind = "reminder", source = "added", at = 1, baseRev = 0, text = id }
  for k, v in pairs(fields) do e[k] = v end
  return e
end

test("6.1b: a line in a phase the timeline doesn't have keeps it, however it is moved", function()
  local PM = Reminders.PlanMerge
  local plan = guildPlan(5000, 20)
  plan.cds.c3 = { row = "r1", spellId = 633, t = 170, ph = 3, pt = 20, timer = "phase" }
  local wipe = { duration = 100, phases = { { n = 1, t = 0 }, { n = 2, t = 60 } } }
  local db = { personalReminders = { ["3420-16"] = { custom = {
    ownEntry("own:1:1", { timer = "phase", ph = 3, pt = 10, t = 160 }),
    ownEntry("paste:1:1", { source = "paste", timer = "phase", ph = 3, pt = 5, t = 5 }),
    ownEntry("own:1:2", { timer = "phase", ph = 2, pt = 5, t = 65 }),
  } } } }
  local s = session(plan, wipe, db)
  local function entry(id) return (PM.GetCustom("3420-16", id, db)) end
  assertEqual(s.line("own:1:1").phaseMissing, true)
  assertEqual(s.line("paste:1:1").phaseMissing, true)
  assertEqual(s.line("cd:c3").phaseMissing, true)
  assertEqual(s.line("own:1:2").phaseMissing, nil)
  assertEqual(s.line("cd:c1").phaseMissing, nil)

  s.edit("Retime", "own:1:1", 170)
  assertEqual(entry("own:1:1").ph, 3)
  assertEqual(entry("own:1:1").pt, 20)
  assertEqual(entry("own:1:1").t, 170)
  s.edit("Retime", "paste:1:1", 80) -- inside phase 2 of this wipe
  assertEqual(entry("paste:1:1").ph, 3)
  assertEqual(entry("paste:1:1").pt, 80)
  near(s.line("paste:1:1").absT, 80)
  s.edit("Retime", "own:1:1", -5) -- stops at its phase start, never becomes a pull line
  assertEqual(entry("own:1:1").ph, 3)
  assertEqual(entry("own:1:1").pt, 0)
  assertEqual(entry("own:1:1").prePull, false)
  local dup = s.edit("Duplicate", "paste:1:1", 90)
  assertEqual(entry(dup.id).ph, 3)
  near(s.line(dup.id).absT, 90)
  assertEqual(s.line(dup.id).phaseMissing, true)
end)

test("6.1b: an untagged pasted line keeps its timer and phase, whichever boss it is edited from", function()
  local PM = Reminders.PlanMerge
  local timeline = { duration = 200, phases = { { n = 1, t = 0 }, { n = 2, t = 60 } } }
  local db = { personalReminders = { ["0-16"] = {
    overrides = { ["paste:1:3"] = { offset = 5 } },
    custom = {
      ownEntry("paste:1:1", { source = "paste", ph = 2, pt = 10, t = 10 }),
      ownEntry("paste:1:2", { source = "paste", timer = "pull", ph = 1, pt = 20, t = 20 }),
      ownEntry("paste:1:3", { source = "paste", timer = "pull", ph = 1, pt = 30, t = 30 }),
    },
  } } }
  local s = session(nil, timeline, db, "9999-16")
  local function entry(id) return (PM.GetCustom("0-16", id, db)) end
  local _, m = s.line("paste:1:1")
  assertEqual(m.own[1].sharedPaste, true)

  near(s.line("paste:1:1").absT, 70)
  s.edit("Retime", "paste:1:1", 80)
  assertEqual(entry("paste:1:1").ph, 2)
  assertEqual(entry("paste:1:1").pt, 20)
  assertEqual(entry("paste:1:1").timer, nil)
  near(s.line("paste:1:1").absT, 80)

  s.edit("Retime", "paste:1:2", 90) -- into this boss's phase 2
  assertEqual(entry("paste:1:2").timer, "pull")
  assertEqual(entry("paste:1:2").ph, 1)
  assertEqual(entry("paste:1:2").t, 90)
  s.edit("Retime", "paste:1:2", -5)
  assertEqual(entry("paste:1:2").t, -5)
  assertEqual(entry("paste:1:2").prePull, true)

  near(s.line("paste:1:3").absT, 35)
  s.edit("Retime", "paste:1:3", 40) -- the old offset is dropped, not counted twice
  near(s.line("paste:1:3").absT, 40)

  local own = s.history:Push(Reminders.TimelineModel.Add(s.build(), { text = "Mine" }, 5))
  assertEqual(s.line(own.id).sharedPaste, nil)
end)

test("6.1b: hiding or muting a paste is not an edit", function()
  local PM = Reminders.PlanMerge
  local db = { personalReminders = { ["3420-16"] = { custom = {
    ownEntry("paste:1:1", { source = "paste", timer = "pull", ph = 1, pt = 50, t = 50 }),
  } } } }
  local s = session(nil, nil, db)
  local function entry() return (PM.GetCustom("3420-16", "paste:1:1", db)) end
  s.edit("SetHidden", "paste:1:1", true)
  s.edit("SetMuted", "paste:1:1", true)
  s.edit("SetFields", "paste:1:1", { hidden = false, muted = false })
  assertEqual(entry().edited, nil)
  s.edit("SetFields", "paste:1:1", { muted = true, soundName = "Bell" })
  assertEqual(entry().edited, true)
end)

test("6.1b: other people's pasted lines are read only; your copy of a paste drops the tag", function()
  local PM = Reminders.PlanMerge
  local db = { personalReminders = { ["3420-16"] = { custom = {
    ownEntry("paste:1:1", { source = "paste", t = 10, tag = "tank" }),
    ownEntry("paste:1:2", { source = "paste", t = 20, tag = "healer" }),
    ownEntry("own:1:1", { t = 30, tag = "tank" }),
  } } } }
  local s = session(nil, nil, db)
  local m = s.build()
  assertEqual(#m.own, 2)
  assertTrue(byId(m.own, "own:1:1") ~= nil, "your own line stays yours, whatever its tag")
  assertEqual(#m.others, 1)
  assertEqual(m.others[1].id, "paste:1:1")
  assertEqual(m.others[1].readOnly, true)
  for _, call in ipairs({ { "Retime", 25 }, { "SetHidden", true }, { "Duplicate", 25 }, { "Remove" } }) do
    assertEqual(select(2, s.edit(call[1], "paste:1:1", call[2])), "read_only", call[1])
  end
  local dup = s.edit("Duplicate", "paste:1:2", 40)
  assertEqual(PM.GetCustom("3420-16", dup.id, db).tag, nil)
  assertEqual(s.line(dup.id).isMine, true)
  local own = s.edit("Duplicate", "own:1:1", 45)
  assertEqual(PM.GetCustom("3420-16", own.id, db).tag, "tank")
end)

test("6.1b: undo and redo survive an old override with fields that are no longer kept", function()
  local plan, timeline = timelineData()
  for _, c in ipairs({ { "Retime", 40 }, { "SetMuted", true }, { "ResetToPlan" } }) do
    local db = { personalReminders = { ["3420-16"] = { overrides = { ["cd:c1"] = { offset = 2, legacy = "x" } }, custom = {} } } }
    local s = session(plan, timeline, db)
    s.edit(c[1], "cd:c1", c[2])
    assertEqual(select(1, s.history:Undo("3420-16")), true, c[1] .. " undo")
    assertEqual(select(1, s.history:Redo("3420-16")), true, c[1] .. " redo")
    assertEqual(select(1, s.history:Undo("3420-16")), true, c[1] .. " undo again")
    assertEqual(db.personalReminders["3420-16"].overrides["cd:c1"].offset, 2)
  end
end)

test("6.1b: a copy is never born hidden or muted, and nested lists stop at the server's limit", function()
  local PM = Reminders.PlanMerge
  local plan, timeline = timelineData()
  local db = { personalReminders = { ["3420-16"] = {
    overrides = { ["cd:c1"] = { hidden = true, muted = true }, ["own:1:1"] = { muted = true } },
    custom = { ownEntry("own:1:1", { t = 30, hidden = true, muted = true }) },
  } } }
  local s = session(plan, timeline, db)
  for _, id in ipairs({ "cd:c1", "own:1:1" }) do
    local dup = s.edit("Duplicate", id, 50)
    local entry = PM.GetCustom("3420-16", dup.id, db)
    assertEqual(entry.hidden, nil, id)
    assertEqual(entry.muted, nil, id)
  end

  local list, map = {}, {}
  for i = 1, 100 do list[i], map["k" .. (1000 + i)] = i, i end
  local function size(t)
    local n = 0
    for _ in pairs(t) do n = n + 1 end
    return n
  end
  local kept = PM.Storable(list)
  assertEqual(size(kept), 64)
  assertEqual(#kept, 64)
  assertEqual(kept[64], 64)
  assertEqual(size(PM.Storable(map)), 64)
end)

-- ---- Wave 6.4b: QoL displays, Preview groups, repair ------------------------

local function qolDisplayTests(env)
  local MRF, MRem = env.RF, env.Rem

  local function iconRow(id)
    return { entry = { id = id, text = id, displayType = "icon" }, remaining = 6, progress = 0.5, urgent = false }
  end

  test("6.4b Q9: a name under a reminder icon stays in its own slot, live and in Preview", function()
    MRF.Profile.ResetActiveProfileOverrides()
    local cases = {
      { grow = "RIGHT", size = 48, gap = 8, width = 54 },
      { grow = "LEFT", size = 48, gap = 8, width = 54 },
      { grow = "RIGHT", size = 64, gap = 24, width = 86 },
      { grow = "LEFT", size = 28, gap = 0, width = 26 },
      { grow = "DOWN", size = 48, gap = 8, width = 96 },
      { grow = "UP", size = 76, gap = 8, width = 116 },
    }
    for _, c in ipairs(cases) do
      local name = c.grow .. " " .. c.size .. "+" .. c.gap
      MRF.Profile.SetOverride("reminders.iconGrowth", c.grow)
      MRF.Profile.SetOverride("reminders.iconSize", c.size)
      MRF.Profile.SetOverride("reminders.iconSpacing", c.gap)
      MRem.Display.ClearReminders()
      MRem.Display.RenderReminders({ iconRow("Aura Mastery"), iconRow("Spirit Link Totem") })
      local pool = MRem.Display.GetItemPool()
      assertEqual(pool[1].label:GetWidth(), c.width, name .. " live")
      assertEqual(pool[2].label:GetWidth(), c.width, name .. " live, second")
      if c.grow == "RIGHT" or c.grow == "LEFT" then
        local apart = math.abs(pool[2]:GetLeft() - pool[1]:GetLeft())
        assertTrue(apart >= c.width + 2, name .. ": neighbouring names must not touch")
      end
      MRF.Preview.Enter()
      local af = MRF.Preview.GetAnchorFrame("icons")
      assertEqual(af.samples[1].label:GetWidth(), c.width, name .. " Preview")
      assertEqual(af.samples[2].label:GetWidth(), c.width, name .. " Preview, second")
      MRF.Preview.Exit(false)
    end
    -- One line only, on both sides.
    local function watch(label)
      label.SetWordWrap = function(self, v) self.wrap = v end
      label.SetNonSpaceWrap = function(self, v) self.nonSpaceWrap = v end
      label.SetMaxLines = function(self, v) self.maxLines = v end
    end
    local live = MRem.Display.GetItemPool()[1].label
    watch(live)
    MRF.Profile.SetOverride("reminders.iconSize", 50)
    MRem.Display.RenderReminders({ iconRow("Aura Mastery") })
    MRF.Preview.Enter()
    local sample = MRF.Preview.GetAnchorFrame("icons").samples[1].label
    watch(sample)
    MRF.Profile.SetOverride("reminders.iconSize", 52)
    MRF.FireCallback("PROFILE_CHANGED")
    MRF.Preview.Exit(false)
    for _, label in ipairs({ live, sample }) do
      assertEqual(label.wrap, false)
      assertEqual(label.nonSpaceWrap, false)
      assertEqual(label.maxLines, 1)
      label.SetWordWrap, label.SetNonSpaceWrap, label.SetMaxLines = function() end, function() end, function() end
    end
    MRem.Display.ClearReminders()
    MRF.Profile.ResetActiveProfileOverrides()
  end)

  test("6.4b: Preview.RegisterGroup adds a group like a built-in one, and the five stay as they were", function()
    local ids = {}
    for i, def in ipairs(MRF.Preview.GetAnchorConfigs()) do ids[i] = def.id end
    assertEqual(table.concat(ids, ",", 1, 5), "icons,text,bars,circles,note")

    local calls = { build = 0, layout = 0, update = 0 }
    local def = {
      id = "probe", label = "Probe", anchorKey = "probeAnchor", width = 100, height = 20,
      savePoint = "TOPLEFT", default = { point = "TOPLEFT", relPoint = "CENTER", x = 10, y = -300 },
      rows = { { kind = "toggle", key = "qol.tooltipIds", label = "Probe Row" } },
      build = function(stage, samples) calls.build = calls.build + 1; samples[1] = env.frame("Frame", nil, stage) end,
      layout = function(stage) calls.layout = calls.layout + 1; stage:SetSize(300, 20); return true, 9, 300 end,
      update = function(_, t) calls.update = calls.update + 1; calls.t = t end,
    }
    assertTrue(MRF.Preview.RegisterGroup(def))
    assertFalse(MRF.Preview.RegisterGroup(def), "an id registers once")
    assertFalse(MRF.Preview.RegisterGroup({ id = "nolayout", build = function() end }))
    assertFalse(MRF.Preview.RegisterGroup(nil))
    assertTrue(MRF.Preview.RegisterGroup({
      id = "off", label = "Off", anchorKey = "probeOff", width = 10, height = 10, savePoint = "TOPLEFT",
      default = def.default, rows = {}, shown = false, build = function() end, layout = function() end,
    }))

    MRF.Preview.Enter()
    local af = MRF.Preview.GetAnchorFrame("probe")
    assertTrue(af:IsShown())
    assertFalse(MRF.Preview.GetAnchorFrame("off"):IsShown(), "shown = false starts switched off")
    assertEqual(calls.build, 1)
    assertTrue(calls.layout >= 1 and calls.update >= 1)
    assertEqual(af.handle:GetWidth(), 300)
    assertEqual(af.handle:GetTop(), af:GetTop() - af:GetHeight() - 9, "layout's growUp puts the handle below")
    af.UpdateSamples(4.5)
    assertEqual(calls.t, 4.5)
    af.gearBtn:Fire("OnClick")
    assertEqual(MRF.Preview.GetOpenGearId(), "probe")
    local pop = _G.RoomFortyPreviewGearPopover
    assertEqual(pop._rows[1].lbl:GetText(), "Probe Row")
    local bar = _G.RoomFortyPreviewBar
    for i, id in ipairs({ "icons", "text", "bars", "circles", "note" }) do
      assertEqual(bar.toggles[id]:GetLeft() - bar:GetLeft(), 122 + (i - 1) * 72, id .. " toggle")
    end
    assertEqual(bar:GetWidth(), bar.nextX + 146)
    bar.toggles.probe:Fire("OnClick")
    assertFalse(af:IsShown(), "its toggle hides it")
    assertEqual(MRF.Preview.GetOpenGearId(), nil)
    bar.toggles.probe:Fire("OnClick")
    assertTrue(af:IsShown())
    MRF.Preview.Exit(false)
    assertFalse(af:IsShown())
  end)

  test("6.4b Q10: the Consumable Notice has a toggle, a drag handle and a gear in Preview", function()
    MRF.Profile.ResetActiveProfileOverrides()
    MRF.Preview.Enter()
    local af = MRF.Preview.GetAnchorFrame("notice")
    assertTrue(af ~= nil and af:IsShown())
    assertTrue(_G.RoomFortyPreviewBar.toggles.notice ~= nil)
    local width = af.samples[1]:GetWidth()
    assertEqual(af:GetWidth(), width, "the handle and the content are as wide as the notice")
    af.gearBtn:Fire("OnClick")
    assertEqual(MRF.Preview.GetOpenGearId(), "notice")
    local pop = _G.RoomFortyPreviewGearPopover
    assertEqual(pop._rows[1].lbl:GetText(), "Font Size")
    local _, before = af.samples[1].text:GetFont()
    local box = pop._rows[1].slider.editBox
    box:SetFocus()
    box:SetText("30")
    box:ClearFocus()
    local _, after = af.samples[1].text:GetFont()
    assertEqual(before, 22)
    assertEqual(after, 30, "the gear restyles the sample at once")
    af:ClearAllPoints()
    af._dragL, af._dragT = 900, 800
    af.handle:Fire("OnDragStop")
    local saved = MRF.Profile.GetAnchor("qolNotice")
    assertEqual(saved.point, "TOP")
    assertEqual(saved.y, 800 - 540)
    assertEqual(saved.x, math.floor(900 + af:GetWidth() / 2 - 960 + 0.5))
    MRF.Preview.Exit(false)
    MRF.Profile.ResetAnchor("qolNotice")
    MRF.Profile.ResetActiveProfileOverrides()
  end)

  -- A vendor, your money and the guild bank; timers run only when the test says.
  local function repairWorld(o)
    o = o or {}
    local w = { money = o.money or 1000000, cost = o.cost or 50000, calls = {}, lines = {}, timers = {}, now = 0,
      bank = o.bank or 10000000 }
    local realTimer, realPrint = _G.C_Timer.After, MRF.Print
    _G.C_Timer.After = function(s, fn) w.timers[#w.timers + 1] = { at = w.now + s, fn = fn } end
    MRF.Print = function(msg) w.lines[#w.lines + 1] = msg end
    _G.IsShiftKeyDown = function() return w.shift == true end
    _G.CanMerchantRepair = function() return o.canRepair ~= false end
    _G.GetRepairAllCost = function() return w.cost, w.cost > 0 end
    _G.RepairAllItems = function(useGuild) w.calls[#w.calls + 1] = useGuild end
    _G.GetMoney = function() return w.money end
    _G.CanGuildBankRepair = function() return o.allowed ~= false end
    _G.GetGuildBankMoney = function() return w.bank end
    _G.GetGuildBankWithdrawMoney = function() return o.limit or -1 end
    function w.send(event) MRF.QoL.Repair.OnEvent(event) end
    function w.advance(seconds)
      w.now = w.now + seconds
      local due = true
      while due do
        due = false
        for i, timer in ipairs(w.timers) do
          if timer.at <= w.now + 1e-9 then
            table.remove(w.timers, i)
            timer.fn()
            due = true
            break
          end
        end
      end
    end
    -- The server accepted the repair; `own` is what came out of your pocket.
    function w.repaired(own)
      w.money, w.cost = w.money - (own or 0), 0
      w.send("UPDATE_INVENTORY_DURABILITY")
      w.advance(0.5)
    end
    function w.close()
      w.send("MERCHANT_CLOSED")
      _G.C_Timer.After, MRF.Print = realTimer, realPrint
    end
    return w
  end

  local function repairSettings(guild)
    MRF.Profile.ResetActiveProfileOverrides()
    MRF.Profile.SetOverride("qol.autoRepair", true)
    MRF.Profile.SetOverride("qol.repairGuildBank", guild == true)
  end

  local function events(set)
    local out = {}
    for name in pairs(set) do out[#out + 1] = name end
    table.sort(out)
    return table.concat(out, " ")
  end

  test("6.4b Repair: off by default, and listens for nothing until it is on", function()
    local Repair = MRF.QoL.Repair
    MRF.Profile.ResetActiveProfileOverrides()
    assertFalse(Repair.IsOn())
    local w = repairWorld()
    w.send("MERCHANT_SHOW")
    assertEqual(#w.calls, 0)
    assertEqual(events(Repair.listening), "")
    MRF.Profile.SetOverride("qol.autoRepair", true)
    assertEqual(events(Repair.listening), "MERCHANT_SHOW")
    MRF.Profile.SetOverride("modules.QoL.enabled", false)
    assertEqual(events(Repair.listening), "")
    w.send("MERCHANT_SHOW")
    assertEqual(#w.calls, 0)
    MRF.Profile.SetOverride("modules.QoL.enabled", true)
    assertEqual(events(Repair.listening), "MERCHANT_SHOW")
    w.close()
  end)

  test("6.4b Repair: nothing to do at a vendor who can't repair, or with nothing damaged", function()
    for _, o in ipairs({ { canRepair = false }, { cost = 0 } }) do
      repairSettings(true)
      local w = repairWorld(o)
      w.send("MERCHANT_SHOW")
      w.advance(5)
      assertEqual(#w.calls, 0)
      assertEqual(#w.lines, 0)
      assertEqual(events(MRF.QoL.Repair.listening), "MERCHANT_CLOSED MERCHANT_SHOW")
      w.close()
      assertEqual(events(MRF.QoL.Repair.listening), "MERCHANT_SHOW")
    end
  end)

  test("6.4b Repair: Shift skips the whole visit, and each visit gets one attempt", function()
    repairSettings(false)
    local w = repairWorld()
    w.shift = true
    w.send("MERCHANT_SHOW")
    w.shift = false
    w.send("MERCHANT_SHOW")
    assertEqual(#w.calls, 0, "a second MERCHANT_SHOW in a skipped visit stays skipped")
    w.send("MERCHANT_CLOSED")
    w.send("MERCHANT_SHOW")
    w.send("MERCHANT_SHOW")
    assertEqual(#w.calls, 1, "one attempt per visit")
    w.repaired(50000)
    w.cost = 900
    w.send("MERCHANT_SHOW")
    assertEqual(#w.calls, 1, "still the same visit")
    w.close()
  end)

  test("6.4b Repair: your own money, with one line only once it is known", function()
    repairSettings(false)
    local w = repairWorld()
    w.send("MERCHANT_SHOW")
    assertEqual(#w.calls, 1)
    assertEqual(w.calls[1], false, "guild money only with the setting on")
    assertEqual(#w.lines, 0, "no claim before the outcome is known")
    w.send("UPDATE_INVENTORY_DURABILITY") -- not repaired yet: not an answer
    w.advance(1)
    assertEqual(#w.lines, 0)
    w.repaired(50000)
    assertEqual(#w.lines, 1)
    assertEqual(w.lines[1], "Repaired for 5g 0s 0c, paid with your own money.")
    w.advance(10)
    assertEqual(#w.lines, 1)
    assertEqual(events(MRF.QoL.Repair.listening), "MERCHANT_CLOSED MERCHANT_SHOW")
    w.close()
    -- The game's own money text is used when there is one.
    _G.GetMoneyString = function(c) return "<" .. c .. ">" end
    w = repairWorld()
    w.send("MERCHANT_SHOW")
    w.repaired(50000)
    assertEqual(w.lines[1], "Repaired for <50000>, paid with your own money.")
    w.close()
    _G.GetMoneyString = nil
  end)

  test("6.4b Repair: the guild bank pays only when allowed and able to cover it", function()
    local cost = 50000
    local cases = {
      { name = "unlimited", o = {}, guild = true },
      { name = "unlimited, bank short", o = { bank = cost - 1 }, guild = false },
      { name = "limit covers", o = { limit = cost }, guild = true },
      { name = "limit short", o = { limit = cost - 1 }, guild = false },
      { name = "limit covers, bank short", o = { limit = cost * 2, bank = cost - 1 }, guild = false },
      { name = "no allowance left", o = { limit = 0 }, guild = false },
      { name = "rank not allowed", o = { allowed = false }, guild = false },
    }
    for _, c in ipairs(cases) do
      repairSettings(true)
      local w = repairWorld(c.o)
      w.send("MERCHANT_SHOW")
      w.advance(1.1) -- a short balance gets a moment to arrive
      assertEqual(w.calls[1], c.guild, c.name)
      w.repaired(c.guild and 0 or cost)
      assertEqual(w.lines[1], c.guild and "Repaired for 5g 0s 0c, paid by the guild bank."
        or "Repaired for 5g 0s 0c, paid with your own money (the guild bank couldn't be used).", c.name)
      assertEqual(#w.lines, 1, c.name)
      w.close()
    end
    repairSettings(false)
    local w = repairWorld()
    w.send("MERCHANT_SHOW")
    assertEqual(w.calls[1], false, "setting off")
    w.close()
  end)

  test("6.4b Repair: a short guild balance topped up by the game is reported as both", function()
    repairSettings(true)
    local w = repairWorld()
    w.send("MERCHANT_SHOW")
    w.repaired(20000)
    assertEqual(w.lines[1], "Repaired for 5g 0s 0c: the guild bank paid 3g 0s 0c, you paid 2g 0s 0c.")
    w.close()
  end)

  test("6.4b Repair: a guild repair that visibly fails falls back to your own money once", function()
    for _, withError in ipairs({ true, false }) do
      repairSettings(true)
      local w = repairWorld()
      w.send("MERCHANT_SHOW")
      if withError then
        w.send("UI_ERROR_MESSAGE")
        w.send("UI_ERROR_MESSAGE")
        w.advance(0.9)
        assertEqual(#w.calls, 1, "an error alone decides nothing")
        w.advance(0.2)
      else
        w.advance(2.4)
        assertEqual(#w.calls, 1)
        w.advance(0.2)
      end
      assertEqual(#w.calls, 2)
      assertEqual(w.calls[2], false)
      assertEqual(#w.lines, 0)
      w.repaired(50000)
      w.advance(10)
      assertEqual(#w.calls, 2, "no third attempt")
      assertEqual(#w.lines, 1)
      assertEqual(w.lines[1], "Repaired for 5g 0s 0c, paid with your own money (the guild bank repair didn't go through).")
      w.close()
    end
  end)

  test("6.4b Repair: a guild repair that fails and no money of your own is one line", function()
    repairSettings(true)
    local w = repairWorld({ money = 10 })
    w.send("MERCHANT_SHOW")
    w.advance(3)
    assertEqual(#w.calls, 1)
    assertEqual(w.lines[1], "Couldn't repair: the guild bank repair didn't go through and you don't have 5g 0s 0c.")
    assertEqual(#w.lines, 1)
    w.close()
  end)

  test("6.4b Repair: an unrelated error while the guild repair is slow still reports the guild", function()
    repairSettings(true)
    local w = repairWorld()
    w.send("MERCHANT_SHOW")
    w.send("UI_ERROR_MESSAGE")
    w.advance(1.1) -- looks failed, so your own repair is sent
    w.repaired(0) -- but the guild one had gone through
    assertEqual(w.lines[1], "Repaired for 5g 0s 0c, paid by the guild bank.")
    assertEqual(#w.lines, 1)
    w.close()
  end)

  test("6.4b Repair: failures say so, and are not retried", function()
    repairSettings(false)
    local w = repairWorld()
    w.send("MERCHANT_SHOW")
    w.advance(3)
    assertEqual(#w.calls, 1)
    assertEqual(w.lines[1], "Couldn't confirm the repair.")
    w.close()
    w = repairWorld({ money = 10 })
    w.send("MERCHANT_SHOW")
    assertEqual(#w.calls, 0)
    assertEqual(#w.lines, 1)
    assertEqual(w.lines[1], "Not enough money to repair: it costs 5g 0s 0c.")
    w.close()
  end)

  test("6.4b Repair: closing the vendor or switching it off never claims a repair", function()
    repairSettings(true)
    local w = repairWorld()
    w.send("MERCHANT_SHOW")
    w.send("MERCHANT_CLOSED")
    assertEqual(w.lines[1], "The vendor closed before the repair could be confirmed.")
    w.cost = 0 -- what the game reports with no vendor open
    w.advance(10)
    w.send("MERCHANT_CLOSED")
    assertEqual(#w.lines, 1)
    assertEqual(#w.calls, 1)
    w.close()
    w = repairWorld()
    w.send("MERCHANT_SHOW")
    w.cost = 0
    w.send("UPDATE_INVENTORY_DURABILITY")
    w.send("MERCHANT_CLOSED")
    assertEqual(w.lines[1], "Repaired for 5g 0s 0c, paid by the guild bank.", "seen repaired before the close")
    w.close()
    w = repairWorld()
    w.send("MERCHANT_SHOW")
    MRF.Profile.SetOverride("qol.autoRepair", false)
    w.advance(10)
    assertEqual(#w.calls, 1, "no fallback after it is switched off")
    w.close()
    MRF.Profile.ResetActiveProfileOverrides()
  end)

  local DURABILITY = "UPDATE_INVENTORY_DURABILITY"

  test("6.4b Repair: an earlier wait running out doesn't cut the wait for your money short", function()
    -- Seen repaired just before the 2.5 s wait of your own try, or the 1 s after
    -- an error, runs out; the money follows a moment later.
    for _, c in ipairs({ { fallback = true, seenAt = 2.4 }, { fallback = false, seenAt = 0.9 } }) do
      repairSettings(true)
      local w = repairWorld()
      w.send("MERCHANT_SHOW")
      if c.fallback then
        w.advance(2.6)
        assertEqual(#w.calls, 2, "your own try")
      else
        w.send("UI_ERROR_MESSAGE")
      end
      w.advance(c.seenAt)
      w.cost = 0
      w.send(DURABILITY)
      w.advance(0.2)
      assertEqual(#w.lines, 0, "still waiting for the money")
      w.money = w.money - 50000
      w.advance(0.2)
      assertEqual(#w.lines, 1)
      assertEqual(w.lines[1], c.fallback
        and "Repaired for 5g 0s 0c, paid with your own money (the guild bank repair didn't go through)."
        or "Repaired for 5g 0s 0c, paid with your own money.")
      w.close()
    end
    MRF.Profile.ResetActiveProfileOverrides()
  end)

  local LATE_LINE = "Your gear is repaired now: the repair went through."

  test("6.4b Repair: after a failed guild try, only untouched money says the guild bank paid", function()
    local function toFallback(between)
      repairSettings(true)
      local w = repairWorld()
      w.send("MERCHANT_SHOW")
      w.money = w.money + (between or 0) -- junk sold by another addon
      w.advance(2.6)
      assertEqual(#w.calls, 2)
      return w
    end
    local w = toFallback()
    w.money = w.money + 80000 -- more junk than the repair costs
    w.repaired(50000)
    assertEqual(w.lines[1], "Repaired for 5g 0s 0c.", "earned more than the cost")
    w.close()
    w = toFallback(100000) -- junk sold before your own try went out
    w.repaired(0)
    assertEqual(w.lines[1], "Repaired for 5g 0s 0c, paid by the guild bank.", "unchanged since that try")
    w.close()
  end)

  test("6.4b Repair: an unconfirmed repair says so, and says if it went through later", function()
    for _, c in ipairs({
      { guild = false, line = "Couldn't confirm the repair." },
      { guild = true, money = 10,
        line = "Couldn't repair: the guild bank repair didn't go through and you don't have 5g 0s 0c." },
    }) do
      repairSettings(c.guild)
      local w = repairWorld({ money = c.money })
      w.send("MERCHANT_SHOW")
      w.send("UI_ERROR_MESSAGE") -- bags full, too far away: anything red
      w.advance(1.1)
      assertEqual(#w.lines, c.guild and 1 or 0, "an error hurries only a guild try")
      w.advance(1.5)
      assertEqual(w.lines[1], c.line)
      assertEqual(events(MRF.QoL.Repair.listening), "MERCHANT_CLOSED MERCHANT_SHOW " .. DURABILITY)
      w.send(DURABILITY) -- still damaged
      assertEqual(#w.lines, 1)
      w.cost = 0
      w.send(DURABILITY)
      w.send(DURABILITY)
      assertEqual(#w.lines, 2)
      assertEqual(w.lines[2], LATE_LINE)
      assertEqual(events(MRF.QoL.Repair.listening), "MERCHANT_CLOSED MERCHANT_SHOW")
      assertEqual(#w.calls, 1)
      w.close()
    end
    -- Not after the vendor has closed: the game then reports a cost of 0.
    repairSettings(false)
    local w = repairWorld()
    w.send("MERCHANT_SHOW")
    w.advance(3)
    w.send("MERCHANT_CLOSED")
    w.cost = 0
    w.send(DURABILITY)
    assertEqual(#w.lines, 1)
    assertEqual(events(MRF.QoL.Repair.listening), "MERCHANT_SHOW")
    w.close()
  end)

  test("6.4b Repair: a repair already sent still gets its line when switched off mid-visit", function()
    for _, key in ipairs({ "qol.autoRepair", "modules.QoL.enabled" }) do
      repairSettings(false)
      local w = repairWorld()
      w.send("MERCHANT_SHOW")
      MRF.Profile.SetOverride(key, false)
      assertEqual(events(MRF.QoL.Repair.listening),
        "MERCHANT_CLOSED MERCHANT_SHOW UI_ERROR_MESSAGE " .. DURABILITY, key)
      w.repaired(50000)
      assertEqual(w.lines[1], "Repaired for 5g 0s 0c, paid with your own money.", key)
      assertEqual(events(MRF.QoL.Repair.listening), "", key)
      MRF.Profile.SetOverride(key, true)
      w.cost = 50000
      w.send("MERCHANT_SHOW") -- the close was not heard while off
      assertEqual(#w.calls, 2, key .. ": on again, the next vendor repairs")
      w.close()
    end
    repairSettings(true)
    local w = repairWorld()
    w.send("MERCHANT_SHOW")
    MRF.Profile.SetOverride("qol.autoRepair", false)
    w.advance(3)
    assertEqual(#w.calls, 1, "no try with your money once off")
    assertEqual(w.lines[1], "Couldn't confirm the repair.")
    w.send("MERCHANT_CLOSED")
    assertEqual(events(MRF.QoL.Repair.listening), "")
    w.close()
    MRF.Profile.ResetActiveProfileOverrides()
  end)

  test("6.4b Repair: a wait that belonged to an earlier visit changes nothing", function()
    repairSettings(true)
    local w = repairWorld()
    w.send("MERCHANT_SHOW")
    w.advance(2)
    w.send("MERCHANT_CLOSED")
    w.send("MERCHANT_SHOW")
    w.advance(0.6) -- the first visit's time is up, the second's is not
    assertEqual(#w.calls, 2)
    assertEqual(w.calls[2], true, "no try with your own money")
    w.close()
  end)

  test("6.4b Repair: a guild balance that has not arrived gets one second", function()
    local BALANCE = "GUILDBANK_UPDATE_MONEY"
    local function open(o, guild)
      repairSettings(guild ~= false)
      local w = repairWorld(o or { bank = 0 })
      w.send("MERCHANT_SHOW")
      return w
    end
    local w = open()
    assertEqual(#w.calls, 0, "nothing sent yet")
    assertEqual(events(MRF.QoL.Repair.listening), BALANCE .. " MERCHANT_CLOSED MERCHANT_SHOW")
    w.advance(0.4)
    w.bank = 10000000
    w.send(BALANCE)
    assertEqual(#w.calls, 1)
    assertEqual(w.calls[1], true)
    w.send(BALANCE)
    w.advance(0.7)
    assertEqual(#w.calls, 1, "decided once")
    w.repaired(0)
    assertEqual(w.lines[1], "Repaired for 5g 0s 0c, paid by the guild bank.")
    w.close()
    for _, event in ipairs({ true, false }) do
      w = open()
      if event then
        w.send(BALANCE) -- it came, and is still short
      else
        w.advance(0.9)
        assertEqual(#w.calls, 0)
        w.advance(0.2)
      end
      assertEqual(#w.calls, 1)
      assertEqual(w.calls[1], false)
      w.repaired(50000)
      assertEqual(w.lines[1], "Repaired for 5g 0s 0c, paid with your own money (the guild bank couldn't be used).")
      w.close()
    end
    -- Closing the vendor, switching it off or repairing by hand cancels it.
    w = open()
    w.send("MERCHANT_CLOSED")
    assertEqual(events(MRF.QoL.Repair.listening), "MERCHANT_SHOW")
    w.advance(2)
    assertEqual(#w.calls + #w.lines, 0)
    w.send("MERCHANT_SHOW")
    w.advance(0.6)
    w.send("MERCHANT_CLOSED")
    w.send("MERCHANT_SHOW")
    w.advance(0.6) -- the second visit's second is up, not the third's
    assertEqual(#w.calls, 0)
    w.close()
    w = open()
    MRF.Profile.SetOverride("qol.autoRepair", false)
    assertEqual(events(MRF.QoL.Repair.listening), "")
    w.advance(2)
    assertEqual(#w.calls + #w.lines, 0)
    w.close()
    w = open()
    w.cost = 0
    w.advance(2)
    assertEqual(#w.calls + #w.lines, 0, "already repaired")
    assertEqual(events(MRF.QoL.Repair.listening), "MERCHANT_CLOSED MERCHANT_SHOW")
    w.close()
    -- No wait when the answer is already known.
    for _, c in ipairs({
      { o = {}, call = true },
      { o = { bank = 0, allowed = false }, call = false },
      { o = { limit = 0 }, call = false },
      { o = { bank = 0 }, guild = false, call = false },
    }) do
      w = open(c.o, c.guild)
      assertEqual(w.calls[1], c.call)
      w.close()
    end
    MRF.Profile.ResetActiveProfileOverrides()
  end)

  -- The game as the battle res tracker and combat timer see it. Timers run when
  -- the test says; `close` puts the globals back.
  local clockBase = 0
  local function fightWorld()
    clockBase = clockBase + 1000 -- the client's clock never goes back
    local w = {
      now = clockBase, combat = false, encounter = false, key = false, kind = "raid",
      charges = 2, duration = { name = "recharge" }, timers = {}, secrets = {}, tickers = 0, reads = 0,
    }
    local names = { "GetTime", "InCombatLockdown", "UnitAffectingCombat", "IsEncounterInProgress", "IsInInstance",
      "C_ChallengeMode", "C_Spell", "issecretvalue" }
    local saved = {}
    for _, n in ipairs(names) do saved[n] = _G[n] end
    local realAfter, realTicker = _G.C_Timer.After, _G.C_Timer.NewTicker
    _G.C_Timer.After = function(s, fn) w.timers[#w.timers + 1] = { at = w.now + s, fn = fn } end
    _G.C_Timer.NewTicker = function(s, fn)
      local t = {}
      local function tick()
        if t.cancelled then return end
        fn()
        w.timers[#w.timers + 1] = { at = w.now + s, fn = tick }
      end
      w.timers[#w.timers + 1] = { at = w.now + s, fn = tick }
      function t:Cancel()
        if not self.cancelled then w.tickers = w.tickers - 1 end
        self.cancelled = true
      end
      w.tickers = w.tickers + 1
      return t
    end
    _G.GetTime = function() return w.now end
    _G.InCombatLockdown = function() return w.combat end
    _G.UnitAffectingCombat = function() return w.combat end
    _G.IsEncounterInProgress = function() return w.encounter end
    _G.IsInInstance = function() return w.kind ~= nil, w.kind or "none" end
    _G.C_ChallengeMode = { IsChallengeModeActive = function() return w.key end }
    _G.C_Spell = {
      GetSpellCharges = function()
        w.reads = w.reads + 1
        if w.info ~= nil then return w.info end
        if w.charges == nil then return end
        return { currentCharges = w.charges, maxCharges = 5 }
      end,
      GetSpellChargeDuration = function() return w.duration end,
    }
    _G.issecretvalue = function(v) return w.secrets[v] == true end
    function w.advance(seconds)
      w.now = w.now + seconds
      local i = 1
      while i <= #w.timers do
        if w.timers[i].at <= w.now + 1e-9 then
          table.remove(w.timers, i).fn()
          i = 1
        else
          i = i + 1
        end
      end
    end
    function w.close()
      for _, n in ipairs(names) do _G[n] = saved[n] end
      _G.C_Timer.After, _G.C_Timer.NewTicker = realAfter, realTicker
    end
    return w
  end

  local function sameColor(got, key, msg)
    local want = MRF.Theme.GetPalette()[key]
    assertEqual(got[1], want[1], msg)
    assertEqual(got[2], want[2], msg)
    assertEqual(got[3], want[3], msg)
  end

  local function resDisplay()
    return _G.RoomFortyQoLBattleRes
  end

  test("6.4b Battle res: off by default; on, it waits for a pull or a key and listens for no more", function()
    local Res = MRF.QoL.BattleRes
    local w = fightWorld()
    MRF.Profile.ResetActiveProfileOverrides()
    MRF.FireCallback("CORE_READY") -- what PLAYER_LOGIN does
    w.encounter = true
    Res.OnEvent("ENCOUNTER_START")
    assertFalse(resDisplay():IsShown(), "off by default")
    assertEqual(events(Res.listening), "")
    w.encounter = false
    MRF.Profile.SetOverride("qol.battleRes", true)
    assertFalse(resDisplay():IsShown())
    assertEqual(events(Res.listening), "CHALLENGE_MODE_START ENCOUNTER_START PLAYER_ENTERING_WORLD")
    w.close()
  end)

  test("6.4b Battle res: shows charges and the recharge in a raid boss fight, and only then", function()
    local Res = MRF.QoL.BattleRes
    local w = fightWorld()
    MRF.Profile.SetOverride("qol.battleRes", false)
    MRF.Profile.SetOverride("qol.battleRes", true)
    w.encounter = true
    Res.OnEvent("ENCOUNTER_START")
    local d = resDisplay()
    assertTrue(d:IsShown())
    assertEqual(d.count:GetText(), "2")
    assertEqual(d.timeLeft._duration, w.duration, "the client counts the recharge down")
    assertEqual(d.swipe._duration, w.duration)
    assertEqual(d.timeLeft._drawSwipe, false)
    assertEqual(d.label:GetText(), "", "no sample text on the live display")
    sameColor(d.count._color, "textPrimary")
    w.charges, w.duration = 0, nil
    w.advance(1)
    Res.OnEvent("SPELL_UPDATE_CHARGES")
    sameColor(d.count._color, "statusRed", "red at 0")
    assertEqual(d.timeLeft._duration, nil, "no recharge: nothing left counting")
    w.charges = 1
    w.advance(1)
    Res.OnEvent("SPELL_UPDATE_CHARGES")
    sameColor(d.count._color, "textPrimary")
    w.encounter = false
    Res.OnEvent("ENCOUNTER_END")
    assertFalse(d:IsShown())
    assertEqual(events(Res.listening), "CHALLENGE_MODE_START ENCOUNTER_START PLAYER_ENTERING_WORLD")
    w.close()
  end)

  test("6.4b Battle res: a shared font setting restyles the display at once, mid-fight too", function()
    local Res = MRF.QoL.BattleRes
    local w = fightWorld()
    w.encounter, w.charges = true, 0
    Res.OnEvent("ENCOUNTER_START")
    local d = resDisplay()
    for key, value in pairs({ ["core.hudFont"] = "Arial Narrow", ["core.fontShadow"] = false, ["core.iconBorder"] = false,
      ["core.iconZoom"] = 0.1, ["core.fontOutline"] = "THICKOUTLINE" }) do
      d.count._fontSet = nil
      MRF.Profile.SetOverride(key, value)
      assertTrue(d.count._fontSet, key .. " styles it again")
      assertEqual(d.count._fontFlags, MRF.Theme.GetFontFlags())
      if key ~= "core.fontOutline" then MRF.Profile.SetOverride(key, nil) end
    end
    assertTrue(d:IsShown())
    sameColor(d.count._color, "statusRed", "0 stays red")
    MRF.Profile.SetOverride("core.fontOutline", nil)
    w.encounter = false
    Res.OnEvent("ENCOUNTER_END")
    w.close()
  end)

  test("6.4b Battle res: secret charges go to the text untouched, in a neutral colour", function()
    local Res = MRF.QoL.BattleRes
    local w = fightWorld()
    -- As in the client, reading into a secret is an error.
    local secret = setmetatable({}, {
      __tostring = function() return "secret" end,
      __index = function() error("attempt to index a secret value") end,
    })
    w.secrets[secret] = true
    w.encounter, w.charges = true, secret
    Res.OnEvent("ENCOUNTER_START")
    local d = resDisplay()
    local got
    d.count.SetText = function(_, v) got = v end
    d.count._color = nil
    w.advance(1)
    Res.OnEvent("SPELL_UPDATE_CHARGES")
    d.count.SetText = nil
    d.count.SetText = function(self, t) self._text = tostring(t) end
    assertTrue(d:IsShown())
    assertTrue(got == secret, "the secret itself reaches SetText")
    sameColor(d.count._color, "textPrimary")
    -- `==` against a number raises for no mock in Lua 5.1, so hide a real zero:
    -- red would mean the secret was compared.
    w.charges, w.secrets[0] = 0, true
    w.advance(1)
    sameColor(d.count._color, "textPrimary", "a secret 0 is not compared")
    w.secrets[0] = nil
    w.info = secret -- the whole answer secret: nothing can be read
    w.advance(1)
    assertTrue(pcall(Res.OnEvent, "SPELL_UPDATE_CHARGES"))
    assertFalse(d:IsShown())
    w.info = nil
    w.encounter = false
    Res.OnEvent("ENCOUNTER_END")
    w.close()
  end)

  test("6.4b Battle res: no charges from the game means nothing on screen, never a guess", function()
    local Res = MRF.QoL.BattleRes
    local w = fightWorld()
    w.encounter, w.charges = true, nil
    Res.OnEvent("ENCOUNTER_START")
    local d = resDisplay()
    assertFalse(d:IsShown())
    w.info = { maxCharges = 0 }
    w.advance(0.1)
    Res.OnEvent("SPELL_UPDATE_CHARGES")
    assertFalse(d:IsShown(), "no currentCharges")
    w.info, w.charges = nil, 3
    w.advance(2) -- the recheck after the pull finds them
    assertTrue(d:IsShown())
    assertEqual(d.count:GetText(), "3")
    w.encounter = false
    Res.OnEvent("ENCOUNTER_END")
    w.close()
  end)

  test("6.4b Battle res: the count is read once a second while up, with or without an event", function()
    local Res = MRF.QoL.BattleRes
    local w = fightWorld()
    w.encounter = true
    Res.OnEvent("ENCOUNTER_START")
    w.advance(2)
    local d = resDisplay()
    assertTrue(d:IsShown())
    assertEqual(w.tickers, 1)
    w.charges = 1
    w.advance(1)
    assertEqual(d.count:GetText(), "1", "someone else's res shows with no event")
    local reads = w.reads
    for _ = 1, 50 do Res.OnEvent("SPELL_UPDATE_CHARGES") end
    assertEqual(w.reads, reads, "events add no reads while the ticker runs")
    w.encounter = false
    Res.OnEvent("ENCOUNTER_END")
    assertEqual(w.tickers, 0, "nothing runs after the fight")
    w.encounter = true
    Res.OnEvent("ENCOUNTER_START")
    w.advance(2)
    -- Off, Preview and unlock each stop it at once.
    MRF.Profile.SetOverride("qol.battleRes", false)
    assertEqual(w.tickers, 0, "off")
    MRF.Profile.SetOverride("qol.battleRes", true)
    assertEqual(w.tickers, 1, "on again mid-fight")
    MRF.Preview.Enter()
    assertEqual(w.tickers, 0, "preview")
    MRF.Preview.Exit()
    assertEqual(w.tickers, 1)
    MRF.FireCallback("MOVER_UNLOCKED")
    assertEqual(w.tickers, 0, "unlocked")
    MRF.FireCallback("MOVER_LOCKED")
    assertEqual(w.tickers, 1)
    w.encounter = false
    Res.OnEvent("ENCOUNTER_END")
    assertEqual(w.tickers, 0)
    w.close()
  end)

  test("6.4b Battle res: hidden in a fight, it keeps trying slowly until the fight ends", function()
    local Res = MRF.QoL.BattleRes
    local w = fightWorld()
    w.encounter, w.charges = true, nil
    Res.OnEvent("ENCOUNTER_START")
    w.advance(2)
    local d = resDisplay()
    assertFalse(d:IsShown())
    assertEqual(w.tickers, 1)
    w.charges = 4 -- they arrive late, with no event
    w.advance(1.1)
    assertTrue(d:IsShown(), "found by the retry")
    assertEqual(d.count:GetText(), "4")
    assertEqual(w.tickers, 1)
    w.charges = nil -- one empty read
    w.advance(1.1)
    assertFalse(d:IsShown())
    w.charges = 3
    local reads = w.reads
    w.advance(2.8)
    assertEqual(w.reads, reads, "the retry is slow")
    w.advance(0.3)
    assertTrue(d:IsShown(), "back within the fight")
    w.charges = nil
    w.advance(1.1)
    w.encounter = false
    Res.OnEvent("ENCOUNTER_END")
    assertEqual(w.tickers, 0)
    reads = w.reads
    w.advance(10)
    assertEqual(w.reads, reads, "the retry stops with the fight")
    -- Events while hidden are read at most once a second.
    w.encounter = true
    Res.OnEvent("ENCOUNTER_START")
    w.advance(1.6)
    reads = w.reads
    for _ = 1, 40 do
      w.advance(0.02)
      Res.OnEvent("SPELL_UPDATE_CHARGES")
    end
    assertEqual(w.reads, reads + 1, "the first at once, the rest wait")
    w.advance(0.3)
    assertEqual(w.reads, reads + 2, "one more for everything that waited")
    w.encounter = false
    Res.OnEvent("ENCOUNTER_END")
    w.close()
  end)

  test("6.4b Battle res: the game's numbers count down where the sample's text sits", function()
    local Res = MRF.QoL.BattleRes
    local w = fightWorld()
    w.encounter = true
    Res.OnEvent("ENCOUNTER_START")
    local d = resDisplay()
    assertEqual(d.timeLeft._hideNumbers, false, "the time is the game's countdown")
    assertEqual(d.swipe._hideNumbers, true, "none over the icon")
    local countdown = d.timeLeft:GetCountdownFontString()
    for side, want in pairs({ RIGHT = { "LEFT", "LEFT" }, LEFT = { "RIGHT", "RIGHT" },
      TOP = { "BOTTOM", "CENTER" }, BOTTOM = { "TOP", "CENTER" } }) do
      MRF.Profile.SetOverride("qol.battleResTextSide", side)
      for _, fs in ipairs({ d.label, countdown }) do
        assertEqual(#fs._points, 1, side)
        assertEqual(fs._points[1].point, want[1], side)
        assertEqual(fs._points[1].relPoint, want[1], side)
        assertTrue(fs._points[1].relTo == d.text, side)
        assertEqual(fs._justify, want[2], side)
      end
    end
    -- A widget that refuses the duration must not take the count with it.
    local real = d.swipe.SetCooldownFromDurationObject
    d.swipe.SetCooldownFromDurationObject = function() error("refused") end
    w.charges = 1
    w.advance(1)
    d.swipe.SetCooldownFromDurationObject = real
    assertTrue(d:IsShown())
    assertEqual(d.count:GetText(), "1")
    w.encounter = false
    Res.OnEvent("ENCOUNTER_END")
    MRF.Profile.SetOverride("qol.battleResTextSide", "RIGHT")
    w.close()
  end)

  test("6.4b Battle res: Mythic+ keys, other places, and a /reload or zone change mid-fight", function()
    local Res = MRF.QoL.BattleRes
    local w = fightWorld()
    local d = resDisplay()
    w.kind = "party"
    w.encounter = true
    Res.OnEvent("ENCOUNTER_START")
    assertFalse(d:IsShown(), "a dungeon boss without a key")
    w.encounter, w.key = false, true
    Res.OnEvent("CHALLENGE_MODE_START")
    assertTrue(d:IsShown())
    Res.OnEvent("ENCOUNTER_END")
    assertTrue(d:IsShown(), "a boss dying does not end the key")
    Res.OnEvent("CHALLENGE_MODE_COMPLETED")
    assertFalse(d:IsShown())
    Res.OnEvent("CHALLENGE_MODE_START")
    Res.OnEvent("CHALLENGE_MODE_RESET")
    assertFalse(d:IsShown())
    w.kind, w.key, w.encounter = nil, false, true
    Res.OnEvent("ENCOUNTER_START")
    assertFalse(d:IsShown(), "a world boss")
    w.kind, w.encounter = "raid", false
    Res.OnEvent("PLAYER_ENTERING_WORLD") -- reload: the fight is not known yet
    assertFalse(d:IsShown())
    w.encounter = true
    w.advance(2)
    assertTrue(d:IsShown(), "read again shortly after loading")
    w.kind, w.encounter = nil, false
    Res.OnEvent("PLAYER_ENTERING_WORLD")
    assertFalse(d:IsShown(), "left the instance")
    w.kind, w.key = "party", true
    Res.OnEvent("PLAYER_ENTERING_WORLD")
    assertTrue(d:IsShown(), "reload during a key")
    w.key, w.kind = false, nil
    Res.OnEvent("PLAYER_ENTERING_WORLD")
    w.close()
  end)

  test("6.4b Battle res: switching it on or off mid-fight works at once", function()
    local Res = MRF.QoL.BattleRes
    local w = fightWorld()
    w.encounter = true
    Res.OnEvent("ENCOUNTER_START")
    local d = resDisplay()
    for _, key in ipairs({ "qol.battleRes", "modules.QoL.enabled" }) do
      MRF.Profile.SetOverride(key, false)
      assertFalse(d:IsShown(), key)
      assertEqual(events(Res.listening), "", key)
      MRF.Profile.SetOverride(key, true)
      assertTrue(d:IsShown(), key)
    end
    w.encounter = false
    Res.OnEvent("ENCOUNTER_END")
    w.close()
  end)

  local function timerDisplay()
    return _G.RoomFortyQoLCombatTimer
  end

  -- Switch the timer off and on again, clean, with `settings` on top.
  local function timerWorld(settings)
    local w = fightWorld()
    MRF.Profile.ResetActiveProfileOverrides()
    for key, value in pairs(settings or {}) do MRF.Profile.SetOverride(key, value) end
    MRF.Profile.SetOverride("qol.combatTimer", true)
    local Timer = MRF.QoL.CombatTimer
    function w.event(event, ...)
      if event == "PLAYER_REGEN_DISABLED" then w.combat = true
      elseif event == "PLAYER_REGEN_ENABLED" then w.combat = false
      elseif event == "ENCOUNTER_START" then w.encounter = true
      elseif event == "ENCOUNTER_END" then w.encounter = false end
      Timer.OnEvent(event, ...)
    end
    -- Frames pass at 50 a second, as the client would run them.
    function w.run(seconds)
      for _ = 1, math.floor(seconds * 50 + 0.5) do
        w.advance(0.02)
        local d = timerDisplay()
        if d:IsShown() then d:Fire("OnUpdate", 0.02) end
      end
    end
    function w.text()
      return timerDisplay():IsShown() and timerDisplay().label:GetText() or nil
    end
    return w
  end

  local function timerDone(w)
    MRF.Profile.SetOverride("qol.combatTimer", false)
    w.close()
    MRF.Profile.ResetActiveProfileOverrides()
  end

  test("6.4b Timer: format", function()
    local F = MRF.QoL.CombatTimer.Format
    assertEqual(F(0), "0:00")
    assertEqual(F(-1), "0:00")
    assertEqual(F(9.99), "0:09")
    assertEqual(F(65.4), "1:05")
    assertEqual(F(65.4, true), "1:05.4")
    assertEqual(F(600), "10:00")
    assertEqual(F(0.3, true), "0:00.3")
  end)

  test("6.4b Timer: off, it listens for nothing and runs nothing", function()
    local Timer = MRF.QoL.CombatTimer
    local w = fightWorld()
    MRF.Profile.ResetActiveProfileOverrides()
    assertFalse(Timer.IsOn(), "off by default")
    w.combat = true
    Timer.OnEvent("PLAYER_REGEN_DISABLED")
    assertEqual(events(Timer.listening), "")
    assertEqual(timerDisplay():GetScript("OnUpdate"), nil)
    assertFalse(timerDisplay():IsShown())
    w.close()
  end)

  test("6.4b Timer: a fight counts up, holds the last time for a few seconds, then hides", function()
    local Timer = MRF.QoL.CombatTimer
    local w = timerWorld()
    assertEqual(events(Timer.listening), "ENCOUNTER_START PLAYER_ENTERING_WORLD PLAYER_REGEN_DISABLED")
    assertEqual(w.text(), nil)
    w.event("PLAYER_REGEN_DISABLED")
    assertEqual(w.text(), "0:00")
    w.run(7.3)
    assertEqual(w.text(), "0:07")
    w.event("PLAYER_REGEN_ENABLED")
    assertEqual(w.text(), "0:07")
    sameColor(timerDisplay().label._color, "accentText", "a stopped time looks stopped")
    assertEqual(timerDisplay():GetScript("OnUpdate"), nil, "nothing runs while it holds")
    assertEqual(events(Timer.listening), "ENCOUNTER_START PLAYER_ENTERING_WORLD PLAYER_REGEN_DISABLED")
    w.advance(4.9)
    assertEqual(w.text(), "0:07")
    w.advance(0.2)
    assertEqual(w.text(), nil)
    -- A new fight during the hold starts over, and the old expiry leaves it alone.
    w.event("PLAYER_REGEN_DISABLED")
    w.run(2.1)
    w.event("PLAYER_REGEN_ENABLED")
    w.advance(1)
    w.event("PLAYER_REGEN_DISABLED")
    assertEqual(w.text(), "0:00")
    sameColor(timerDisplay().label._color, "textPrimary")
    w.run(6.1)
    assertEqual(w.text(), "0:06")
    -- A second short fight inside the first one's hold keeps its own 5 seconds.
    w.event("PLAYER_REGEN_ENABLED")
    w.advance(1)
    w.event("PLAYER_REGEN_DISABLED")
    w.run(2.1)
    w.event("PLAYER_REGEN_ENABLED")
    w.advance(4.5)
    assertEqual(w.text(), "0:02", "the earlier expiry must not end this hold")
    w.advance(0.6)
    assertEqual(w.text(), nil)
    timerDone(w)
  end)

  test("6.4b Timer: a boss fight is timed from the pull, in either event order, through death and res", function()
    for _, order in ipairs({ "pull first", "combat first" }) do
      local w = timerWorld()
      if order == "pull first" then
        w.event("ENCOUNTER_START")
        w.run(0.4)
        w.event("PLAYER_REGEN_DISABLED")
        w.run(10.2)
        assertEqual(w.text(), "0:10", order)
      else
        w.event("PLAYER_REGEN_DISABLED")
        w.run(1.5) -- trash, or your combat starting first
        w.event("ENCOUNTER_START")
        assertEqual(w.text(), "0:00", order)
        w.run(10.2)
        assertEqual(w.text(), "0:10", order)
      end
      w.event("PLAYER_REGEN_ENABLED") -- you die
      w.run(5)
      assertEqual(w.text(), "0:15", order .. ": your death does not stop it")
      w.event("PLAYER_REGEN_DISABLED") -- battle res
      w.event("ENCOUNTER_START") -- and a repeated start does not restart it
      w.run(5)
      assertEqual(w.text(), "0:20", order .. ": no restart")
      w.event("PLAYER_REGEN_ENABLED") -- wipe
      w.event("ENCOUNTER_END")
      assertEqual(w.text(), "0:20", order)
      w.advance(6)
      assertEqual(w.text(), nil, order)
      timerDone(w)
    end
  end)

  test("6.4b Timer: boss fights only", function()
    local Timer = MRF.QoL.CombatTimer
    local w = timerWorld({ ["qol.combatTimerBossOnly"] = true })
    assertEqual(events(Timer.listening), "ENCOUNTER_START PLAYER_ENTERING_WORLD")
    w.event("PLAYER_REGEN_DISABLED")
    assertEqual(w.text(), nil)
    w.event("ENCOUNTER_START")
    assertEqual(events(Timer.listening), "ENCOUNTER_END ENCOUNTER_START PLAYER_ENTERING_WORLD")
    w.run(3.1)
    assertEqual(w.text(), "0:03")
    w.event("ENCOUNTER_END")
    assertEqual(w.text(), "0:03")
    timerDone(w)
    -- Switched mid-fight, it applies at once.
    w = timerWorld()
    w.event("PLAYER_REGEN_DISABLED")
    w.run(3)
    MRF.Profile.SetOverride("qol.combatTimerBossOnly", true)
    assertEqual(w.text(), nil, "a trash timer goes")
    MRF.Profile.SetOverride("qol.combatTimerBossOnly", false)
    assertEqual(w.text(), nil, "its start is gone: nothing until the next fight")
    w.event("PLAYER_REGEN_ENABLED")
    w.event("PLAYER_REGEN_DISABLED")
    assertEqual(w.text(), "0:00")
    w.event("ENCOUNTER_START")
    w.run(2.1)
    MRF.Profile.SetOverride("qol.combatTimerBossOnly", true)
    assertEqual(w.text(), "0:02", "a boss timer stays")
    timerDone(w)
  end)

  test("6.4b Timer: after a /reload in a fight it stays hidden until a start it saw", function()
    for _, boss in ipairs({ false, true }) do
      local w = timerWorld()
      w.combat, w.encounter = true, boss
      w.event("PLAYER_ENTERING_WORLD", false, true)
      w.event("PLAYER_REGEN_DISABLED")
      w.run(3.1)
      assertEqual(w.text(), nil)
      assertEqual(timerDisplay():GetScript("OnUpdate"), nil)
      if boss then
        w.event("PLAYER_REGEN_ENABLED") -- died
        w.event("PLAYER_REGEN_DISABLED")
        assertEqual(w.text(), nil, "res after a reload: still unknown")
        w.event("ENCOUNTER_END")
        assertEqual(w.text(), nil)
      end
      w.event("PLAYER_REGEN_ENABLED")
      w.event("PLAYER_REGEN_DISABLED")
      assertEqual(w.text(), "0:00")
      timerDone(w)
    end
    -- Combat not readable yet at load, then reported by the event.
    local late = timerWorld()
    late.event("PLAYER_ENTERING_WORLD", false, true)
    late.run(1)
    late.event("PLAYER_REGEN_DISABLED")
    assertEqual(late.text(), nil, "that fight was already running")
    late.event("PLAYER_REGEN_ENABLED")
    late.run(3)
    late.event("PLAYER_REGEN_DISABLED")
    assertEqual(late.text(), "0:00")
    timerDone(late)
    -- A fresh pull is a known start, whatever came before it.
    local w = timerWorld()
    w.combat = true
    w.event("PLAYER_ENTERING_WORLD", false, true)
    w.event("ENCOUNTER_START")
    assertEqual(w.text(), "0:00")
    timerDone(w)
  end)

  test("6.4b Timer: switched on mid-fight, only a pull the core saw is shown", function()
    local Timer = MRF.QoL.CombatTimer
    local state = MRF.EncounterBus.GetState()
    local was = { state.inEncounter, state.encounterId, state.startedAt }
    local w = timerWorld()
    MRF.Profile.SetOverride("qol.combatTimer", false)
    w.combat, w.encounter = true, true
    state.inEncounter, state.encounterId, state.startedAt = true, 3420, w.now - 42
    MRF.Profile.SetOverride("qol.combatTimer", true)
    assertEqual(w.text(), "0:42")
    MRF.Profile.SetOverride("qol.combatTimer", false)
    assertEqual(w.text(), nil, "off at once")
    assertEqual(events(Timer.listening), "")
    assertEqual(timerDisplay():GetScript("OnUpdate"), nil)
    state.encounterId = nil -- recovered after a reload with nothing saved: start unknown
    MRF.Profile.SetOverride("qol.combatTimer", true)
    assertEqual(w.text(), nil)
    MRF.Profile.SetOverride("qol.combatTimer", false)
    w.encounter = false
    state.inEncounter = false
    MRF.Profile.SetOverride("qol.combatTimer", true) -- trash: start unknown
    assertEqual(w.text(), nil)
    w.run(2)
    assertEqual(w.text(), nil)
    state.inEncounter, state.encounterId, state.startedAt = was[1], was[2], was[3]
    timerDone(w)
  end)

  test("6.4b Timer: at most 10 redraws a second with tenths, else 1", function()
    for _, c in ipairs({ { tenths = false, most = 4, last = "0:03" }, { tenths = true, most = 31, last = "0:03.0" } }) do
      local w = timerWorld({ ["qol.combatTimerTenths"] = c.tenths })
      local label = timerDisplay().label
      local draws = 0
      label.SetText = function(self, t) draws = draws + 1; self._text = tostring(t) end
      w.event("PLAYER_REGEN_DISABLED")
      draws = 0
      w.run(3.01)
      assertTrue(draws <= c.most and draws >= c.most - 2, "redraws: " .. draws)
      assertEqual(w.text(), c.last)
      label.SetText = function(self, t) self._text = tostring(t or "") end
      timerDone(w)
    end
  end)

  test("6.4b Timer: hold off, tenths switched mid-fight, and a fight that never ended", function()
    local w = timerWorld({ ["qol.combatTimerHold"] = false })
    w.event("PLAYER_REGEN_DISABLED")
    w.run(2.5)
    MRF.Profile.SetOverride("qol.combatTimerTenths", true)
    assertEqual(w.text(), "0:02.5", "tenths apply at once")
    w.event("PLAYER_REGEN_ENABLED")
    assertEqual(w.text(), nil, "no hold")
    MRF.Profile.SetOverride("qol.combatTimerHold", true)
    w.event("PLAYER_REGEN_DISABLED")
    w.event("PLAYER_REGEN_ENABLED")
    MRF.Profile.SetOverride("qol.combatTimerHold", false)
    assertEqual(w.text(), nil, "switched off while holding")
    w.event("ENCOUNTER_START")
    w.run(2)
    w.encounter, w.combat = false, false
    w.event("PLAYER_ENTERING_WORLD", false, false) -- hearthed out, no ENCOUNTER_END
    assertEqual(w.text(), nil)
    assertEqual(timerDisplay():GetScript("OnUpdate"), nil)
    w.event("PLAYER_REGEN_DISABLED")
    assertEqual(w.text(), "0:00.0")
    timerDone(w)
  end)

  test("6.4b: /tk unlock shows samples even when off, and Preview leaves nothing running", function()
    local w = timerWorld()
    MRF.Profile.SetOverride("qol.combatTimer", false)
    local res, timer = resDisplay(), timerDisplay()
    MRF.Mover.Unlock()
    assertTrue(res:IsShown() and timer:IsShown())
    assertEqual(res.count:GetText(), "2")
    assertEqual(res.label:GetText(), "1:23")
    assertEqual(timer.label:GetText(), "1:23")
    MRF.Mover.Lock()
    assertFalse(res:IsShown())
    assertFalse(timer:IsShown())

    MRF.Profile.SetOverride("qol.combatTimer", true)
    w.event("PLAYER_REGEN_DISABLED")
    w.run(2.1)
    w.combat = false -- Preview opens out of combat
    MRF.Preview.Enter()
    assertFalse(timer:IsShown(), "Preview draws its own sample")
    assertEqual(timer:GetScript("OnUpdate"), nil)
    local group = MRF.Preview.GetAnchorFrame("combatTimer")
    assertTrue(group:IsShown())
    group.UpdateSamples(4)
    assertEqual(group.samples[1].label:GetText(), "1:27")
    MRF.Profile.SetOverride("qol.combatTimerTenths", true) -- a settings change while previewing
    assertFalse(timer:IsShown())
    MRF.Preview.Exit(false)
    assertFalse(group:IsShown())
    assertTrue(timer:IsShown(), "the running fight is back")
    assertEqual(timer.label:GetText(), "0:02.1")
    timerDone(w)
    assertEqual(timer:GetScript("OnUpdate"), nil)
  end)

  test("6.4b Timer: boss fights only switched off forgets what it could not hear", function()
    local w = timerWorld({ ["qol.combatTimerBossOnly"] = true })
    w.combat = true
    w.event("PLAYER_ENTERING_WORLD", false, true) -- /reload on trash
    w.combat = false -- it ends; boss-only mode hears nothing of that
    w.run(4)
    MRF.Profile.SetOverride("qol.combatTimerBossOnly", false)
    w.event("PLAYER_REGEN_DISABLED")
    assertEqual(w.text(), "0:00", "the next fight is timed")
    timerDone(w)
    w = timerWorld({ ["qol.combatTimerBossOnly"] = true })
    w.combat = true
    MRF.Profile.SetOverride("qol.combatTimerBossOnly", false) -- still fighting
    w.run(4)
    assertEqual(w.text(), nil, "this fight's start was not seen")
    w.event("PLAYER_REGEN_ENABLED")
    w.event("PLAYER_REGEN_DISABLED")
    assertEqual(w.text(), "0:00")
    timerDone(w)
  end)

  test("6.4b Timer: a boss ending unblocks, a zone change in combat keeps the time", function()
    local w = timerWorld()
    w.encounter = true -- /reload while dead on a boss: no combat of your own
    w.event("PLAYER_ENTERING_WORLD", false, true)
    w.run(4)
    w.event("ENCOUNTER_END")
    w.event("PLAYER_REGEN_DISABLED")
    assertEqual(w.text(), "0:00")
    w.run(2.1)
    w.event("PLAYER_ENTERING_WORLD", false, false) -- zoned, still fighting
    w.run(1)
    assertEqual(w.text(), "0:03")
    timerDone(w)
  end)

  test("6.4b: a setting changed while unlocked redraws the sample", function()
    local w = timerWorld()
    MRF.Mover.Unlock()
    assertEqual(timerDisplay().label:GetText(), "1:23")
    MRF.Profile.SetOverride("qol.combatTimerTenths", true)
    assertEqual(timerDisplay().label:GetText(), "1:23.0")
    MRF.Mover.Lock()
    timerDone(w)
  end)

  test("6.4b: both displays have a Preview gear for icon size, text size and text side", function()
    MRF.Profile.ResetActiveProfileOverrides()
    MRF.Preview.Enter()
    for id, prefix in pairs({ battleRes = "qol.battleRes", combatTimer = "qol.combatTimer" }) do
      local af = MRF.Preview.GetAnchorFrame(id)
      af.gearBtn:Fire("OnClick")
      local pop = _G.RoomFortyPreviewGearPopover
      assertEqual(pop._rows[1].lbl:GetText(), "Icon Size")
      assertEqual(pop._rows[2].lbl:GetText(), "Text Size")
      assertEqual(pop._rows[3].lbl:GetText(), "Text Side")
      local sample = af.samples[1]
      local size = MRF.Profile.Get(prefix .. "Size")
      assertEqual(sample.icon:GetWidth(), size)
      for _, side in ipairs({ "LEFT", "TOP", "BOTTOM", "RIGHT" }) do
        pop._rows[3].dropdown._onChange(side)
        local l, t = sample:GetLeft(), sample:GetTop()
        local textL, textT = sample.text:GetLeft(), sample.text:GetTop()
        if side == "RIGHT" then assertTrue(textL >= l + size, id .. " right") end
        if side == "LEFT" then assertEqual(textL, l, id .. " left") end
        if side == "TOP" then assertEqual(textT, t, id .. " above") end
        if side == "BOTTOM" then assertTrue(textT <= t - size, id .. " below") end
        assertEqual(af:GetWidth(), sample:GetWidth(), id .. " handle follows the size")
        assertEqual(af:GetHeight(), sample:GetHeight(), id)
      end
      MRF.Profile.SetOverride(prefix .. "Size", 60)
      MRF.FireCallback("PROFILE_CHANGED")
      assertEqual(sample.icon:GetWidth(), 60)
    end
    MRF.Preview.Exit(false)
    MRF.Profile.ResetActiveProfileOverrides()
  end)

  test("6.4b: at their default spots the notice, battle res and timer cover nothing at common UI sizes", function()
    MRF.Profile.ResetActiveProfileOverrides()
    MRF.EncounterBus.StartBreak(60, "Officer-Area52") -- these two register their anchors when first used
    MRF.ReadyCheck.ShowAuditBar()
    MRF.EncounterBus.StartBreak(0, "Officer-Area52")
    MRF.Preview.Enter()

    -- The rectangles each Preview group covers, relative to its anchored corner.
    local function box(l, t, w, h) return { l = l, r = l + w, t = t, b = t - h } end
    local groups, previewKeys = {}, {}
    for _, def in ipairs(MRF.Preview.GetAnchorConfigs()) do
      local af = MRF.Preview.GetAnchorFrame(def.id)
      if not def.id:match("^probe") and def.id ~= "off" then
        previewKeys[def.anchorKey] = true
        local rect = MRF.Mover.GetHudAnchorRect(def.anchorKey) or def
        local width, height = af:GetWidth(), af:GetHeight()
        local boxes = { box(0, 0, width, height) }
        local parts = { af.handle, af.notePanel }
        for i = 1, #(af.samples or {}) do parts[#parts + 1] = af.samples[i] end
        for _, part in pairs(parts) do
          local under = (def.id == "icons" and part ~= af.handle) and 18 or 0 -- the name below the icon
          boxes[#boxes + 1] = box(part:GetLeft() - af:GetLeft(), part:GetTop() - af:GetTop(),
            part:GetWidth(), part:GetHeight() + under)
        end
        if def.id == "notice" then -- the widest a notice can get, about its centre
          boxes[#boxes + 1] = box(width / 2 - 380, 0, 760, height)
        end
        groups[#groups + 1] = { id = def.id, default = rect.default, boxes = boxes, w = width, h = height }
      end
    end
    for _, key in ipairs(MRF.Mover.GetRegisteredKeys()) do
      if not previewKeys[key] and not key:match("^probe") then
        local entry = MRF.Mover.GetAnchorEntry(key)
        local width, height = entry.frame:GetWidth(), entry.frame:GetHeight()
        groups[#groups + 1] = { id = key, default = entry.default, w = width, h = height,
          boxes = { box(0, 0, width, height) } }
      end
    end
    local barWidth = _G.RoomFortyPreviewBar:GetWidth()
    MRF.Preview.Exit(false)

    local others = {}
    for _, g in ipairs(groups) do others[g.id] = true end
    assertTrue(others.breakBar and others.readyCheckBar and others.note, "the break, ready check and note anchors")

    local function place(g, W, H, into)
      local d = g.default
      local x, y = d.x, d.y
      if d.relPoint == "LEFT" then x = x - W / 2 end
      if d.relPoint == "TOP" then y = y + H / 2 end
      local left, top = x, y
      if d.point == "TOP" then left = x - g.w / 2 end
      if d.point == "CENTER" then left, top = x - g.w / 2, y + g.h / 2 end
      for _, b in ipairs(g.boxes) do
        into[#into + 1] = { id = g.id, l = left + b.l, r = left + b.r, t = top + b.t, b = top + b.b }
      end
    end

    local ours = { notice = true, battleRes = true, combatTimer = true }
    for _, size in ipairs({ { 1229, 768 }, { 1365, 768 }, { 1707, 960 }, { 1920, 1080 }, { 1920, 1200 },
      { 2133, 1200 }, { 1792, 768 }, { 2560, 1440 } }) do
      local W, H = size[1], size[2]
      local rects = { { id = "preview bar", l = -barWidth / 2, r = barWidth / 2, t = H / 2 - 20, b = H / 2 - 64 } }
      for _, g in ipairs(groups) do place(g, W, H, rects) end
      for _, a in ipairs(rects) do
        if ours[a.id] then
          assertTrue(a.l >= -W / 2 and a.r <= W / 2, a.id .. " is on screen at " .. W .. "x" .. H)
          for _, b in ipairs(rects) do
            if a.id ~= b.id then
              local apart = a.r <= b.l or b.r <= a.l or a.t <= b.b or b.t <= a.b
              assertTrue(apart, string.format("%s covers %s at %dx%d", a.id, b.id, W, H))
            end
          end
        end
      end
    end
  end)

  test("Combat Log page: ticking places in the list saves them, and the menu stays open", function()
    MRF.Settings.Open("combatlog")
    local rows = {}
    for _, row in ipairs(_G.RoomFortySettingsFrame.rowPool) do
      if row:IsShown() then rows[row.label:GetText()] = row end
    end
    assertTrue(rows["Say it in chat"] ~= nil)
    assertTrue(_G.RoomFortySettingsFrame.pageHead.toggle:GetValue(), "the log's own switch is in the header")
    local row = rows["Record in"]
    local drop = row.dropdown
    assertEqual(drop.label:GetText(), "Mythic Raid, Heroic Raid")
    drop:GetScript("OnClick")(drop)
    assertTrue(drop.menu:IsShown())
    assertFalse(drop.menu.search ~= nil and drop.menu.search:IsShown(), "no search box over the ticks")
    local function line(name)
      for _, r in ipairs(drop.menu._rows) do
        if r:IsShown() and r.text:GetText() == name then return r end
      end
    end
    local function click(name)
      local r = line(name)
      r:GetScript("OnClick")(r)
    end
    assertTrue(line("Mythic Raid").tick:IsShown())
    assertFalse(line("LFR").tick:IsShown())
    click("LFR")
    assertTrue(drop.menu:IsShown(), "still open")
    assertTrue(line("LFR").tick:IsShown())
    click("Mythic Raid")
    assertFalse(line("Mythic Raid").tick:IsShown())
    assertEqual(MRF.Profile.Get("qol.combatLogIn"), "raidHeroic,raidFinder")
    assertEqual(drop.label:GetText(), "Heroic Raid, LFR")
    assertTrue(row.resetBtn:IsShown())
    click("Heroic Raid")
    click("LFR")
    assertEqual(MRF.Profile.Get("qol.combatLogIn"), "")
    assertEqual(drop.label:GetText(), "Nowhere")
    row.resetBtn:GetScript("OnClick")(row.resetBtn)
    assertEqual(MRF.Profile.Get("qol.combatLogIn"), "raidMythic,raidHeroic")
    -- Sound lists open wider than their button; the rows are shared with other kinds.
    MRF.Settings.Open("sound")
    local widths = {}
    for _, r in ipairs(_G.RoomFortySettingsFrame.rowPool) do
      if r:IsShown() and r.dropdown:IsShown() then
        r.dropdown:GetScript("OnClick")(r.dropdown)
        widths[r.label:GetText()] = r.dropdown.menu:GetWidth()
        MRF.Widgets.CloseAllDropdowns()
      end
    end
    assertEqual(widths["Warning sound"], 300)
    assertEqual(widths["Play ours on"], 218)
    -- A choice saved under an old name shows today's.
    _G.RoomForty_SoundPack = { format = 1, voice = {}, alerts = { { "Siren", "Warning", "Alerts\\siren.ogg" } } }
    MRF.Profile.SetOverride("audio.warnSound", "Toolkit: Siren")
    MRF.Settings.Open("sound")
    local shown
    for _, r in ipairs(_G.RoomFortySettingsFrame.rowPool) do
      if r:IsShown() and r.label:GetText() == "Warning sound" then shown = r.dropdown.label:GetText() end
    end
    _G.RoomForty_SoundPack = nil
    MRF.Profile.ResetToGuildDefault("audio.warnSound")
    assertEqual(shown, "|cffe8b450Siren -Toolkit|r")
    -- The same row on another page is a list with one choice again.
    MRF.Settings.Open("fonts")
    for _, r in ipairs(_G.RoomFortySettingsFrame.rowPool) do
      if r:IsShown() and r.label:GetText() == "Outline on screen" then
        r.dropdown:GetScript("OnClick")(r.dropdown)
        assertFalse(r.dropdown.menu._rows[1].box:IsShown())
        r.dropdown.menu._rows[1]:GetScript("OnClick")(r.dropdown.menu._rows[1])
        assertFalse(r.dropdown.menu:IsShown())
        MRF.Profile.ResetToGuildDefault("core.fontOutline")
      end
    end
  end)

  test("6.4b: a group that errors reports once and leaves the rest of Preview working", function()
    local errors, realError = {}, MRF.PrintError
    MRF.PrintError = function(msg) errors[#errors + 1] = msg end
    local function boom() error("boom") end
    MRF.Preview.RegisterGroup({
      id = "broken", label = "Broken", anchorKey = "probeBroken", width = 10, height = 10, savePoint = "TOPLEFT",
      default = { point = "TOPLEFT", relPoint = "CENTER", x = 0, y = 0 }, rows = {},
      build = boom, layout = boom, update = boom,
    })
    MRF.Preview.Enter()
    for _, def in ipairs(MRF.Preview.GetAnchorConfigs()) do
      assertTrue(MRF.Preview.GetAnchorFrame(def.id) ~= nil, def.id .. " must still be built")
    end
    assertTrue(MRF.Preview.GetAnchorFrame("bars"):IsShown())
    MRF.Preview.Exit(false)
    MRF.Preview.Enter()
    MRF.Preview.Exit(false)
    assertEqual(#errors, 1)
    MRF.PrintError = realError
    local list = MRF.Preview.GetAnchorConfigs()
    list[#list] = nil -- keep the broken group out of the later tests
  end)

  test("6.4b: RegisterGroup refuses an incomplete group, and a bad one can't leave Preview half open", function()
    local function def(id, without, extra)
      local d = {
        id = id, label = id, anchorKey = id, width = 10, height = 10, savePoint = "TOPLEFT",
        default = { point = "TOPLEFT", relPoint = "CENTER", x = 0, y = 0 }, rows = {},
        build = function() end, layout = function() end,
      }
      if without then d[without] = nil end
      for k, v in pairs(extra or {}) do d[k] = v end
      return d
    end
    local count = #MRF.Preview.GetAnchorConfigs()
    for _, field in ipairs({ "id", "label", "anchorKey", "default", "rows", "build", "layout" }) do
      assertFalse(MRF.Preview.RegisterGroup(def("probePartial", field)), "without " .. field)
    end
    assertEqual(#MRF.Preview.GetAnchorConfigs(), count)
    local errors, realError = {}, MRF.PrintError
    MRF.PrintError = function(msg) errors[#errors + 1] = msg end
    local entered = 0
    local owner = {}
    MRF.RegisterCallback("PREVIEW_ENTERED", owner, function() entered = entered + 1 end)
    -- No size: its anchor cannot even be made. A bad toggle width fails the bar.
    assertTrue(MRF.Preview.RegisterGroup(def("probeNoSize", "width")))
    assertTrue(MRF.Preview.RegisterGroup(def("probeBadToggle", nil, { buttonWidth = {} })))
    assertTrue(MRF.Preview.RegisterGroup(def("probeAfter")))
    for round = 1, 2 do
      assertTrue(MRF.Preview.Enter())
      assertEqual(entered, round)
      assertEqual(MRF.Preview.GetAnchorFrame("probeNoSize"), nil)
      local stray = _G.RoomFortyPreviewAnchor_probeNoSize
      assertFalse(stray:IsShown(), "no half-made anchor on screen")
      assertTrue(MRF.Preview.GetAnchorFrame("probeAfter"):IsShown(), "later groups still open")
      MRF.Preview.Exit(false)
      assertFalse(MRF.Preview.GetAnchorFrame("probeAfter"):IsShown())
    end
    assertEqual(#errors, 2, "each bad group reports once")
    MRF.PrintError = realError
    MRF.UnregisterCallback("PREVIEW_ENTERED", owner)
    local list = MRF.Preview.GetAnchorConfigs()
    for _ = 1, 3 do list[#list] = nil end
  end)

  test("raid note follows a profile switch and Reset Overrides", function()
    MRF.Profile.ResetActiveProfileOverrides()
    local before = MRF.Profile.GetActiveProfileName()
    MRF.Profile.CreateProfile("Quiet")
    MRF.Profile.SetOverride("note.enabled", false)
    MRF.Profile.SelectProfile(before)
    local note = MRem.Display.GetNoteAnchor()
    assertTrue(note:IsShown(), "on in this profile")
    MRF.Profile.SelectProfile("Quiet")
    assertFalse(note:IsShown(), "off in this profile")
    MRF.Profile.ResetActiveProfileOverrides()
    assertTrue(note:IsShown(), "Reset Overrides turns it back on")
    MRF.Profile.SelectProfile(before)
    MRF.Profile.DeleteProfile("Quiet")
  end)

  test("/tk unlock twice, then lock, hides what was hidden before", function()
    local frame = CreateFrame("Frame", nil, UIParent)
    frame:Hide()
    MRF.Mover.RegisterAnchor("qolNotice2", frame, { x = 0, y = 0 })
    MRF.Mover.Unlock()
    MRF.Mover.Unlock()
    MRF.Mover.Lock()
    assertFalse(frame:IsShown())
  end)
end

-- ---- 6.1b part b: the /tk timeline canvas ----------------------------------

test("6.1b canvas: a cast's start and success are one bar, a stopped cast isn't, near ones merge", function()
  local Canvas = Reminders.TimelineCanvas
  local spans = Canvas.CastSpans({ casts = {
    { 63, 7 }, { 10, 7, 1 }, { 13, 7 }, { 20, 7, 1 }, { 50, 7 }, { 60, 7, 1 }, { 61, 7, 1 }, { 70, 9 },
  } })
  local out = {}
  for _, span in ipairs(spans[7]) do out[#out + 1] = span.t .. "-" .. span.e end
  assertEqual(table.concat(out, " "), "10-13 20-20 50-50 60-60 61-63", "a success 30 s later isn't that start's")
  assertEqual(#spans[9], 1)
  assertEqual(#Canvas.MergeSpans(spans[7], 40), 5)
  local close, longest = Canvas.MergeSpans(spans[7], 1)
  assertEqual(#close, 4)
  assertEqual(close[4].n, 2)
  near(longest, 3)
  local far = Canvas.MergeSpans(spans[7], 0.2)
  assertEqual(#far, 2)
  assertEqual(far[2].n, 3)
  assertEqual(#spans[7], 5, "merging leaves the casts alone")
end)

test("6.1c canvas: a cast that lasts runs to its end, and the next one keeps its own bar", function()
  local Canvas = Reminders.TimelineCanvas
  local function spansOf(casts) return Canvas.CastSpans({ casts = casts })[7] end
  local function text(spans)
    local out = {}
    for i, s in ipairs(spans) do
      out[i] = table.concat({ s.t, s.c, s.e }, "-") .. (s.ticks and "/" .. #s.ticks or "") .. (s.n > 1 and "x" .. s.n or "")
    end
    return table.concat(out, " ")
  end
  local long = { e = 18, ticks = { 11, 14, 18 } }
  assertEqual(text(spansOf({ { 8, 7, 1 }, { 10, 7, 0, long }, { 18.5, 7, 0, { e = 25 } }, { 30, 7 } })), "8-10-18/3 18.5-18.5-25 30-30-30")
  -- Data this addon doesn't know, or a damaged one: the cast as it always was.
  for _, odd in ipairs({ 5, "x", {}, { e = "x" }, { e = 10 }, { e = 4, ticks = { 11 } } }) do
    assertEqual(text(spansOf({ { 10, 7, 0, odd } })), "10-10-10")
  end
  assertEqual(text(spansOf({ { 10, 7, 0, { e = 18, ticks = "x" } } })), "10-10-18")
  assertEqual(text(spansOf({ { 10, 7, 1, long } })), "10-10-10", "a cast start never lasts")

  -- Back to back: only starts this close become one, not a start near the last end.
  local spans = spansOf({ { 10, 7, 0, long }, { 18.1, 7, 0, { e = 26 } } })
  local bars, longest = Canvas.MergeSpans(spans, 2)
  assertEqual(text(bars), "10-10-18/3 18.1-18.1-26")
  near(longest, 8)
  assertEqual(text((Canvas.MergeSpans(spans, 0.3))), "10-18.1-26x2")
  assertEqual(#spans[1].ticks, 3, "merging leaves the casts alone")

  local function about(bar)
    local _, lines = Canvas.Describe({ phases = {} }, { kind = "ability", name = "A" }, bar)
    return lines[1].text .. " | " .. lines[2].text
  end
  assertEqual(about(spans[1]), "0:10.0 | Lasts 8 s, 3 ticks")
  assertEqual(about(spansOf({ { 8, 7, 1 }, { 10, 7, 0, { e = 25.5, ticks = { 11, 12 } } } })[1]), "0:08.0 to 0:10.0 | Lasts 15.5 s, more than 2 ticks")
  assertEqual(about(spans[2]), "0:18.1 | Lasts 7.9 s")
  assertEqual(about(spansOf({ { 10, 7 } })[1]), "0:10.0 | Other")
  assertEqual(about(Canvas.MergeSpans(spans, 0.3)[1]), "0:10.0 to 0:26.0 | Other", "two in one bar: no length to give")

  -- The whole length can be hovered.
  local layout = Canvas.Layout({ abilities = { { spellId = 7, name = "A", casts = { 10 } } }, _spans = { [7] = spans }, _cooldowns = {},
    phases = {}, mine = {}, own = {}, others = {}, orphans = {} }, { pps = 10, playerKey = "x" })
  local row = layout.rows[2]
  local _, hit = Canvas.HitTest(layout, 150, row.y + 5)
  assertEqual(hit and hit.t, 10)
end)

local function canvasModel(db)
  local plan, timeline = timelineData()
  return Reminders.TimelineModel.Build(plan, timeline, TESTER, { db = db or {} })
end

local function kinds(layout)
  local out = {}
  for _, row in ipairs(layout.rows) do
    out[#out + 1] = row.kind == "ability" and tostring(row.spellId) or (row.kind .. ":" .. row.key)
  end
  return table.concat(out, " ")
end

test("6.1b canvas: sections and lanes top to bottom, chips stacked, others folded, hidden only on request", function()
  local Canvas = Reminders.TimelineCanvas
  local model = canvasModel()
  local layout = Canvas.Layout(model, { pps = 2, collapsed = { others = true }, playerName = "Aegispal" })
  -- A raider, then a lane for each spell by name, text-only lines last.
  assertEqual(kinds(layout), "section:boss 8 9 7 section:mine caster:mine lines:mine lines:mine lines:mine section:others")
  local caster = layout.rows[6]
  assertEqual(caster.label, "Aegispal")
  assertEqual(caster.foldKey, "mine:Aegispal")
  assertEqual(caster.y, 24 + 3 * 28 + 24)
  local ids, spells = {}, {}
  for i = 7, 9 do
    local row = layout.rows[i]
    assertEqual(row.h, 28, "nothing shares a lane, so nothing stacks")
    assertTrue(row.source)
    ids[#ids + 1], spells[#spells + 1] = row.subs[1][1].line.id, tostring(row.spellId)
  end
  assertEqual(table.concat(spells, " "), "31821 633 642", "Spell #31821, #633, #642: by name")
  assertEqual(ids[1] .. " " .. ids[3], "cd:c1 cd:c2")
  near(layout.rows[8].subs[1][1].x, -20)
  near(layout.rows[7].subs[1][1].tail, 360)
  assertEqual(layout.rows[5].note, nil, "nothing of your own to explain")
  assertEqual(layout.height, caster.y + 24 + 3 * 28 + 24)

  -- Your own lines share those lanes; the section says what the colors mean.
  local added = canvasModel({ personalReminders = { ["3420-16"] = { custom = {
    ownEntry("own:1:1", { t = 90, spellId = 642 }), ownEntry("own:1:2", { t = 5 }),
  } } } })
  local together = Canvas.Layout(added, { pps = 2, collapsed = { others = true }, playerName = "Aegispal" })
  assertEqual(kinds(together), "section:boss 8 9 7 section:mine caster:mine lines:mine lines:mine lines:mine lines:mine section:others")
  assertEqual(together.rows[9].spellId, 642)
  assertEqual(together.rows[9].count, 2, "the plan's Divine Shield and yours")
  assertEqual(together.rows[5].count, layout.rows[5].count + 2)
  assertTrue(string.find(together.rows[5].note, "Green: added by you", 1, true) ~= nil)
  assertEqual(string.find(together.rows[5].note, "pasted", 1, true), nil)

  -- Folded, a raider is one lane with everything in it.
  local folded = Canvas.Layout(model, { pps = 2, collapsed = { others = true, ["mine:Aegispal"] = true }, playerName = "Aegispal" })
  assertEqual(kinds(folded), "section:boss 8 9 7 section:mine lines:mine section:others")
  local mine = folded.rows[6]
  assertEqual(mine.label, "Aegispal")
  assertTrue(mine.collapsed)
  assertEqual(mine.h, 56, "Bubble overlaps Aura Mastery and drops a row")
  assertEqual(mine.subs[1][2].line.id, "cd:c1")
  assertEqual(mine.subs[2][1].line.id, "cd:c2")

  local open = Canvas.Layout(model, { pps = 2, collapsed = {} })
  assertEqual(open.rows[#open.rows - 1].kind, "caster")
  assertEqual(open.rows[#open.rows - 1].label, "Teammate")
  assertEqual(open.rows[#open.rows - 1].classToken, "PRIEST")
  assertEqual(open.rows[#open.rows].kind, "lines")
  assertEqual(kinds(Canvas.Layout(model, { pps = 2, collapsed = { boss = true, mine = true, others = true } })),
    "section:boss section:mine section:others")

  local hidden = { personalReminders = { ["3420-16"] = { overrides = { ["cd:c1"] = { hidden = true } } } } }
  local fold = { ["mine:You"] = true }
  assertEqual(Canvas.Layout(canvasModel(hidden), { pps = 2, collapsed = fold }).rows[6].count, 2)
  assertEqual(Canvas.Layout(canvasModel(hidden), { pps = 2, collapsed = fold, showHidden = true }).rows[6].count, 3)

  local TM = Reminders.TimelineModel
  local bare = TM.Build(nil, nil, TESTER, { db = {}, bossKey = "3420-16" })
  assertEqual(#Canvas.Layout(bare, { pps = 2 }).rows, 0)
  local ownOnly = { personalReminders = { ["3420-16"] = { custom = { ownEntry("own:1:1", { t = 5 }) } } } }
  local lines = TM.Build(nil, nil, TESTER, { db = ownOnly, bossKey = "3420-16" })
  assertEqual(kinds(Canvas.Layout(lines, { pps = 2 })), "section:mine caster:mine lines:mine")
end)

test("6.1b canvas: only what is in view is picked, and the pointer finds lane and item", function()
  local Canvas = Reminders.TimelineCanvas
  local layout = Canvas.Layout(canvasModel(), { pps = 2, collapsed = { others = true, ["mine:You"] = true } })
  local function range(...) return table.concat({ Canvas.VisibleRows(layout, ...) }, ",") end
  assertEqual(range(0, 40), "1,2")
  assertEqual(range(24, 28), "2,2")
  assertEqual(range(layout.height - 1, 100), "7,7")

  local items = { { x = 0, w = 20, tail = 360 }, { x = 100, w = 20, tail = 0 }, { x = 500, w = 20, tail = 0 } }
  local seen = Canvas.VisibleItems(items, 360, 200, 400)
  assertEqual(#seen, 1, "a long tail keeps an off-screen chip")
  assertEqual(seen[1].x, 0)
  assertEqual(#Canvas.VisibleItems(items, 360, 600, 900), 0)

  local row, bar = Canvas.HitTest(layout, 81, 90) -- spell 7, cast at 40 s
  assertEqual(row.spellId, 7)
  assertEqual(bar.t, 40)
  row, bar = Canvas.HitTest(layout, 120, 90)
  assertEqual(row.spellId, 7)
  assertEqual(bar, nil)
  local _, first = Canvas.HitTest(layout, 50, 140)
  assertEqual(first.line.id, "cd:c1")
  local _, second = Canvas.HitTest(layout, 145, 170)
  assertEqual(second.line.id, "cd:c2")
  local _, gap = Canvas.HitTest(layout, 30, 140)
  assertEqual(gap, nil)
  assertEqual(Canvas.HitTest(layout, 0, -1), nil)
  assertEqual(Canvas.HitTest(layout, 0, layout.height), nil)

  local view = Reminders.TimelineModel.NewView({ width = 908, minT = -20, maxT = 215 })
  local ticks = Canvas.Ticks(view)
  near(ticks[1], -15)
  near(ticks[2], 0)
  near(ticks[#ticks], 210)
  assertEqual(Canvas.FormatTime(75), "1:15")
  assertEqual(Canvas.FormatTime(-10), "-0:10")
  assertEqual(Canvas.FormatTime(59.96, true), "1:00.0")
  assertEqual(Canvas.FormatTime(-0.04, true), "0:00.0")
  assertEqual(Canvas.ChipWidth(""), 28)
  assertEqual(Canvas.ChipWidth(string.rep("a", 80)), 150)
  assertEqual(Canvas.ChipWidth("|cffff0000ab|r"), Canvas.ChipWidth("ab"))
end)

test("6.1b canvas: a line in a missing phase has room for its question mark", function()
  local Canvas = Reminders.TimelineCanvas
  local function chip(missing)
    local line = { id = "x", kind = "personal", source = "added", absT = 5, text = "Wall", isMine = true, phaseMissing = missing }
    local layout = Canvas.Layout({ phases = {}, abilities = {}, castTimes = {}, mine = {}, own = { line }, others = {}, orphans = {},
      minT = -20, maxT = 100 }, { pps = 4, collapsed = {} })
    for _, row in ipairs(layout.rows) do
      local first = row.subs and row.subs[1] and row.subs[1][1]
      if first and first.line == line then return first end
    end
  end
  assertEqual(chip(true).label, "? " .. chip(false).label)
  assertEqual(chip(true).w, Canvas.ChipWidth("? " .. chip(false).label))

  -- The tooltip has no question mark, and doesn't name the same spell twice.
  local line = { id = "y", kind = "personal", source = "added", spellId = 642, absT = 5, timer = "phase", ph = 9, pt = 5,
    isMine = true, phaseMissing = true }
  local title, lines = Canvas.Describe({ phases = {} }, { kind = "lines" }, { line = line, label = "? " .. Canvas.LineText(line) })
  assertEqual(title, Canvas.LineText(line))
  for _, l in ipairs(lines) do
    assertEqual(string.find(l.text or l[1] or "", "Spell: ", 1, true), nil)
  end
end)

test("6.1b canvas: recharges follow the planner, per player and spell, with charges", function()
  local Canvas = Reminders.TimelineCanvas
  assertEqual(Reminders.SpellCooldowns[121536].charges, 3)
  local function line(id, spellId, t, extra)
    local out = { id = id, kind = "cd", spellId = spellId, absT = t, isMine = true, audience = "aegispal-area52" }
    for k, v in pairs(extra or {}) do out[k] = v end
    return out
  end
  local lines = {
    line("f4", 121536, 3), line("f1", 121536, 0), line("f2", 121536, 1), line("f3", 121536, 2),
    line("a1", 31821, 10), line("a2", 31821, 100, { kind = "personal", audience = false }), line("a3", 31821, 280),
    line("theirs", 31821, 50, { isMine = false, audience = "teammate-area52" }),
    -- Your alt's row recharges apart; a tag naming you without a realm doesn't.
    line("alt", 31821, 20, { audience = "altpal-area52" }),
    line("named", 31821, 281, { kind = "personal", source = "paste", audience = "Aegispal" }),
    line("untagged", 31821, 16, { kind = "personal", source = "paste", audience = false }),
    line("class", 31821, 17, { audience = "2" }), line("group", 31821, 18, { audience = "group3" }),
    line("everyone", 31821, 19, { audience = "everyone" }), line("two", 31821, 21, { audience = "aegispal bob" }),
    line("role", 31821, 11, { isMine = false, audience = "healer" }),
    line("hidden", 31821, 12, { hidden = true }),
    line("note", 31821, 13, { kind = "note" }),
    line("lost", 31821, 14, { phaseMissing = true }),
    line("unknown", 424242, 15),
    -- Your own "only on this spec" lines: yours on that spec, silent on another.
    line("mySpec", 642, 70, { kind = "personal", source = "added", audience = "65" }),
    line("otherSpec", 642, 80, { kind = "personal", source = "added", audience = "66", isMine = false }),
  }
  local out = Canvas.Cooldowns(lines, "aegispal-area52")
  local by = {}
  for _, l in ipairs(lines) do by[l.id] = out[l] end
  assertFalse(by.f3.onCooldown, "three charges")
  assertTrue(by.f4.onCooldown)
  near(by.f4.readyFrom, 20)
  assertTrue(by.f1.spentTooSoon)
  assertFalse(by.f2.spentTooSoon)
  assertTrue(by.a2.onCooldown)
  near(by.a2.readyFrom, 190)
  assertTrue(by.a1.spentTooSoon)
  assertFalse(by.a3.onCooldown, "every use counts as made: back at 100 + 180")
  near(by.a3.readyAt, 460)
  assertFalse(by.theirs.onCooldown)
  assertFalse(by.alt.onCooldown)
  assertTrue(by.named.onCooldown, "that's you")
  near(by.mySpec.readyAt, 370)
  assertFalse(by.mySpec.spentTooSoon)
  assertEqual(by.otherSpec, nil)
  for _, id in ipairs({ "role", "hidden", "note", "lost", "unknown", "untagged", "class", "group", "everyone", "two" }) do
    assertEqual(by[id], nil, id)
  end
end)

test("6.1b canvas: the tooltip says what was moved, muted, shared, missing and still recharging", function()
  local Canvas = Reminders.TimelineCanvas
  local model = canvasModel({ personalReminders = { ["3420-16"] = {
    overrides = { ["cd:c1"] = { offset = 5 }, ["cd:c2"] = { muted = true } },
    custom = {
      ownEntry("own:1:1", { spellId = 31821, t = 40, ph = 1 }),
      ownEntry("paste:1:1", { source = "paste", timer = "phase", ph = 3, pt = 5, t = 5 }),
    },
  } } })
  local layout = Canvas.Layout(model, { pps = 4, collapsed = {}, playerKey = TESTER.key })
  local function about(id)
    for _, row in ipairs(layout.rows) do
      for _, sub in ipairs(row.subs or {}) do
        for _, item in ipairs(sub) do
          if item.line.id == id then
            local title, lines = Canvas.Describe(model, row, item)
            local text = {}
            for i, l in ipairs(lines) do text[i] = l.text end
            return title .. "\n" .. table.concat(text, "\n"), Canvas.ChipStyle(item.line, item.cd)
          end
        end
      end
    end
    error("no chip " .. id)
  end
  local function has(text, part) assertTrue(string.find(text, part, 1, true) ~= nil, part .. " not in:\n" .. text) end
  local moved = about("cd:c1")
  has(moved, "0:25.0")
  has(moved, "P1 +0:25")
  has(moved, "For: you")
  has(moved, "Moved by you (plan: 0:20.0)")
  local early, bad = about("own:1:1")
  local late, tooSoon = about("cd:c1")
  has(late, "Used again before it is ready")
  has(early, "Still recharging: ready at 3:25")
  assertEqual(bad.border, 2)
  assertEqual(tooSoon.border, 1)
  has(about("cd:c2"), "Muted: no sound")
  assertFalse(string.find(about("cd:c2"), "Countdown", 1, true) ~= nil, "a muted line counts nothing down")
  local lost = about("paste:1:1")
  has(lost, "Phase 3 +0:05")
  has(lost, "The saved timeline has no phase 3: the time shown is a guess")
  has(lost, "From a pasted note")
  has(about("cd:t1"), "For: Teammate")
  has(about("cd:t1"), "View only")

  local boss = layout.rows[2]
  local title, lines = Canvas.Describe(model, boss, boss.bars[1])
  assertEqual(title, "Spell #8")
  assertEqual(lines[1].text, "0:15.0")

  -- An untagged paste shows on every boss that has no plan of its own.
  local untagged = { personalReminders = { ["0-16"] = { custom = { ownEntry("paste:2:1", { source = "paste", t = 8 }) } } } }
  model = Reminders.TimelineModel.Build(nil, nil, TESTER, { db = untagged, bossKey = "3420-16" })
  layout = Canvas.Layout(model, { pps = 4 })
  has(about("paste:2:1"), "Applies to every boss without a plan")
end)

test("6.1b canvas: each thing that is missing is said in plain words, the worst first", function()
  local Canvas = Reminders.TimelineCanvas
  local function code(s) local c, text = Canvas.State(s); assertEqual(c == nil, text == nil); return c end
  local full = { data = {}, boss = true, plan = {}, source = "data", timeline = {}, lines = 1 }
  local function without(change)
    local s = {}
    for k, v in pairs(full) do s[k] = v end
    for k, v in pairs(change) do s[k] = v or nil end
    return code(s)
  end
  assertEqual(code(full), nil)
  assertEqual(without({ data = false }), "noData")
  assertEqual(without({ data = { status = "serverUnsupported" } }), "serverOld")
  assertEqual(without({ boss = false }), "noBoss")
  assertEqual(without({ plan = false, source = false }), "noPlan")
  assertEqual(without({ plan = false, source = "paste" }), nil)
  assertEqual(without({ timeline = false }), "noTimeline")
  assertEqual(without({ lines = 0 }), "noLines")
end)

test("6.1b canvas: note codes read as names, and one raider's note joins that raider's lane", function()
  local Canvas = Reminders.TimelineCanvas
  local model = { abilities = {}, phases = {}, mine = {}, own = {},
    plan = { rows = { rbob1234 = { name = "Bob", class = "MAGE" } } } }
  local function who(owner) local name, classToken = Canvas.Who(model, { ownerName = owner }); return name, classToken end
  local name, classToken = who("row:rbob1234")
  assertEqual(name, "Bob")
  assertEqual(classToken, "MAGE")
  for owner, label in pairs({ ["row:gone"] = "A raider", ["class:WARRIOR"] = "Warrior", g3 = "Group 3", group8 = "Group 8",
    dps = "DPS", tank = "Tanks", ["5"] = "Priest", ["105"] = "One spec", ["spec:105"] = "One spec",
    ["group2 healer"] = "Group 2, Healers", Teammate = "Teammate" }) do
    assertEqual(who(owner), label, owner)
  end
  _G.GetSpecializationInfoByID = function(id) return id, "Restoration", "", 1, "HEALER", "DRUID" end
  assertEqual(who("spec:105"), "Restoration Druid")
  _G.GetSpecializationInfoByID = nil

  model.others = {
    { id = "a", kind = "cd", absT = 10, ownerName = "Bob", ownerClass = "MAGE", text = "Cd" },
    { id = "b", kind = "note", absT = 60, ownerName = "row:rbob1234", text = "Note" },
  }
  local layout = Canvas.Layout(model, { pps = 4 })
  local lanes = {}
  for _, row in ipairs(layout.rows) do
    if row.key == "others" and row.kind == "lines" then lanes[#lanes + 1] = row end
  end
  assertEqual(#lanes, 1, "neither has a spell")
  assertEqual(lanes[1].label, "Notes")
  assertEqual(lanes[1].count, 2)
  local bob = layout.rows[#layout.rows - 1]
  assertEqual(bob.kind .. " " .. bob.label .. " " .. bob.classToken, "caster Bob MAGE")
end)

test("6.1b canvas: phase times come from the line, teammates are silent, empty lanes say why", function()
  local Canvas = Reminders.TimelineCanvas
  local model = { abilities = {}, phases = { { n = 1, t = 0, endT = 120 }, { n = 2, t = 120, endT = 300, label = "Intermission" } },
    mine = { { id = "h", kind = "cd", absT = 5, hidden = true, isMine = true, text = "H" } },
    own = { { id = "o", kind = "personal", absT = 8, hidden = true, isMine = true, text = "O" } }, others = {}, plan = { rows = {} } }
  local function said(line)
    local _, lines = Canvas.Describe(model, { kind = "lines" }, { line = line, label = "x" })
    local text = {}
    for i, l in ipairs(lines) do text[i] = l.text end
    return table.concat(text, "\n")
  end
  -- Phase 2 line whose time falls before the second phase starts on this timeline.
  local out = said({ kind = "cd", absT = 50, timer = "phase", ph = 2, pt = 10, isMine = true })
  assertTrue(string.find(out, "Intermission +0:10", 1, true) ~= nil, out)
  local theirs = said({ kind = "note", absT = 50, ownerName = "g2", soundName = "Bell", countdown = 5, ttsText = "Go" })
  assertEqual(string.find(theirs, "Sound", 1, true), nil, theirs)
  assertEqual(string.find(theirs, "Voice", 1, true), nil, theirs)
  assertEqual(string.find(theirs, "countdown", 1, true), nil, theirs)
  assertTrue(string.find(said({ kind = "cd", absT = 1, isMine = true, countdown = 5 }), "Spoken countdown from 5", 1, true) ~= nil)
  RF.Profile.SetOverride("audio.warnStyle", "sound")
  local ok, sound, none = pcall(function()
    return said({ kind = "cd", absT = 1, isMine = true, countdown = 5 }), said({ kind = "cd", absT = 1, isMine = true, countdown = 0 })
  end)
  RF.Profile.SetOverride("audio.warnStyle", "countdown")
  assertTrue(ok and string.find(sound, "Warning sound from 5", 1, true) ~= nil, sound)
  assertTrue(string.find(none, "No warning sound", 1, true) ~= nil, none)

  local layout = Canvas.Layout(model, { pps = 4 })
  local empties = {}
  for _, row in ipairs(layout.rows) do
    if row.kind == "lines" then empties[row.key] = row.empty end
  end
  assertEqual(empties.mine, "All hidden: use Show hidden")
  model.mine, model.own = {}, {}
  for _, row in ipairs(Canvas.Layout(model, { pps = 4 }).rows) do
    if row.kind == "lines" then empties[row.key] = row.empty end
  end
  assertEqual(empties.mine, "Nothing for you in this plan. Double-click a lane to add a reminder.")
end)

test("6.1b canvas: zooming in is only offered for casts that a closer zoom would part", function()
  local Canvas = Reminders.TimelineCanvas
  local function about(t2, pps)
    local bars = Canvas.MergeSpans({ { t = 10, c = 10, e = 10, n = 1 }, { t = t2, c = t2, e = t2, n = 1 } }, pps)
    assertEqual(#bars, 1)
    local _, lines = Canvas.Describe({ phases = {} }, { kind = "ability", name = "A", abilityKind = "tank" }, bars[1])
    local text = {}
    for i, l in ipairs(lines) do text[i] = l.text end
    return table.concat(text, "\n")
  end
  local far = about(10.5, 4)
  assertTrue(string.find(far, "2 casts close together: zoom in to split them", 1, true) ~= nil, far)
  assertTrue(string.find(far, "Tank hit", 1, true) ~= nil, far)
  for _, case in ipairs({ { 10, 40 }, { 10.05, 4 }, { 10.05, 40 } }) do
    local text = about(case[1], case[2])
    assertTrue(string.find(text, "2 casts close together", 1, true) ~= nil, text)
    assertEqual(string.find(text, "zoom in", 1, true), nil, text)
  end
end)

test("6.1b: a plan line before the pull is marked so on the first compile", function()
  local plan = guildPlan(5000, -8)
  plan.notes = { n1 = { who = "all", t = -3, text = "Pre" }, n2 = { who = "all", t = 3, text = "Go" } }
  local _, all = Reminders.PlanMerge.CompilePlan(plan, nil, TESTER, { db = {}, includeShared = true })
  assertEqual(byId(all, "cd:c1").prePull, true)
  assertEqual(byId(all, "note:n1").prePull, true)
  assertEqual(byId(all, "note:n2").prePull, false)
end)

-- ---- 6.7: how a plan line looks and sounds -----------------------------------

local function withSpellsAndItems(itemName, fn)
  local realSpell, realItem = _G.C_Spell, _G.C_Item
  _G.C_Spell = { GetSpellName = function(id) return ({ [6262] = "Healthstone use", [642] = "Divine Shield", [31821] = "Aura Mastery" })[id] end,
    GetSpellTexture = function(id) return "tex" .. id end }
  _G.C_Item = { GetItemNameByID = function() return itemName end, RequestLoadItemDataByID = function() end,
    GetItemIconByID = function(id) return "itex" .. id end }
  Reminders.PlanMerge.awaitedItems = {}
  local ok, err = pcall(fn)
  _G.C_Spell, _G.C_Item = realSpell, realItem
  Reminders.PlanMerge.awaitedItems = {}
  if not ok then error(err, 0) end
end

local function compileAll(plan, db)
  local _, all = Reminders.PlanMerge.CompilePlan(plan, nil, TESTER, { db = db or {}, includeShared = true })
  return all
end

local LOOK = { "displayType", "colors", "duration", "ttsDisabled", "ttsText", "ttsTimer", "soundName", "glowUnits", "countdown" }

local function sameLook(line, want, label)
  for _, field in ipairs(LOOK) do
    local a, b = line[field], want[field]
    if type(b) == "table" then
      assertEqual(table.concat(a or {}, " "), table.concat(b, " "), label .. " " .. field)
    else
      assertEqual(a, b, label .. " " .. field)
    end
  end
end

test("6.7: every look field of a synced plan line plays", function()
  _G.RoomForty_Data = nil
  dofile("tools/addon/fixture_data.lua")
  local plan, _, timeline = Reminders.PlanMerge.SelectActivePlan(3420, 16, nil, {}, 1797422400)
  local mine = Reminders.PlanMerge.CompilePlan(plan, timeline, TESTER, { db = {} })
  local cd, note = byId(mine, "cd:cfull001"), byId(mine, "note:nfull001")
  sameLook(cd, { displayType = "bar", colors = { 0.5, 0.25, 1, 1 }, duration = 12, ttsDisabled = false, ttsText = "aura",
    ttsTimer = 1.5, soundName = "Raid Warning", glowUnits = { "Mate", "Bob-Area52" }, countdown = 3 }, "cooldown")
  sameLook(note, { displayType = "circle", colors = { 1, 0.5, 0, 1 }, duration = 6, ttsDisabled = true, ttsText = "stack up",
    ttsTimer = 2, soundName = "Ready Check", glowUnits = { "Mate" }, countdown = 0 }, "note")
  assertEqual(cd.text, "Aura now")
  assertEqual(note.spellId, 642)
  local item = byId(mine, "cd:citem001")
  assertEqual(item.itemId, 5512)
  assertEqual(item.spellId, nil)
  assertEqual(item.pressId, 6262)
  _G.RoomForty_Data = nil
end)

test("6.7: an item line has the item's icon and name, and its use spell's name until the item loads", function()
  local plan = guildPlan(5000)
  plan.cds = { c1 = { row = "r1", spellId = 6262, itemId = 5512, t = 20 } }
  plan.notes = { n1 = { who = "all", t = 30, text = "Stones", itemId = 5512 } }
  withSpellsAndItems(nil, function()
    local all = compileAll(plan)
    local line = byId(all, "cd:c1")
    assertEqual(line.text, "Healthstone use")
    assertEqual(line.autoText, true)
    assertEqual(line.itemId, 5512)
    assertEqual(line.spellId, nil)
    assertEqual(RF.Theme.ResolveReminderIcon(line.spellId, line.text, line.itemId), "itex5512")
    assertEqual(byId(all, "note:n1").itemId, 5512)
    assertEqual(Reminders.PlanMerge.awaitedItems[5512], true, "asked for, so the window can redraw")
  end)
  withSpellsAndItems("Healthstone", function()
    assertEqual(byId(compileAll(plan), "cd:c1").text, "Healthstone")
  end)
  -- A note with both has the spell, as a raider's own line does.
  plan.notes.n1.spellId = 642
  local note = byId(compileAll(plan), "note:n1")
  assertEqual(note.spellId, 642)
  assertEqual(note.itemId, nil)
end)

test("6.7: showSpellId changes the icon and name, not a line's own text", function()
  local plan = guildPlan(5000)
  plan.cds = {
    c1 = { row = "r1", spellId = 31821, showSpellId = 642, t = 20 },
    c2 = { row = "r1", spellId = 6262, itemId = 5512, showSpellId = 642, t = 40, note = "Stone now" },
  }
  withSpellsAndItems("Healthstone", function()
    local all = compileAll(plan)
    local a, b = byId(all, "cd:c1"), byId(all, "cd:c2")
    assertEqual(a.spellId, 642)
    assertEqual(a.text, "Divine Shield")
    assertEqual(a.pressId, 31821)
    assertEqual(b.spellId, 642)
    assertEqual(b.itemId, nil)
    assertEqual(b.text, "Stone now")
    assertEqual(b.autoText, nil)
  end)
end)

test("6.7: junk in a pushed plan line is dropped, the line still plays", function()
  local junk = { displayType = "Bar", colors = "red", duration = 999, ttsDisabled = "true", ttsText = 5, ttsTimer = -1,
    soundName = {}, glowUnits = 3, countdown = "3", itemId = "stone", showSpellId = 1.5 }
  local plan = guildPlan(5000)
  local cd, note = { row = "r1", spellId = 31821, t = 20 }, { who = "all", t = 30, text = "Go", spellId = -1 }
  for k, v in pairs(junk) do cd[k], note[k] = v, v end
  note.spellId, note.itemId = -1, {}
  plan.cds, plan.notes = { c1 = cd }, { n1 = note }
  local all = compileAll(plan)
  for _, id in ipairs({ "cd:c1", "note:n1" }) do
    local line = byId(all, id)
    sameLook(line, { ttsDisabled = false }, id)
    assertEqual(line.itemId, nil, id)
  end
  assertEqual(byId(all, "cd:c1").spellId, 31821)
  assertEqual(byId(all, "note:n1").spellId, nil)
  -- Out of range or not a number, one at a time against a good neighbor.
  plan.cds.c1 = { row = "r1", spellId = 31821, t = 20, duration = 0, ttsTimer = 31, countdown = 11, ttsText = "", soundName = "",
    glowUnits = { 4, "" }, colors = { "a", "b", "c" } }
  sameLook(byId(compileAll(plan), "cd:c1"), { ttsDisabled = false }, "ranges")
end)

test("6.7: spoken words and sound names over the server's limits are dropped, counted in characters", function()
  local f = assert(io.open("tools/addon/plan-look-contract.json"))
  local contract = f:read("*a")
  f:close()
  local maxText = tonumber(string.match(contract, '"ttsText": (%d+)'))
  local maxSound = tonumber(string.match(contract, '"soundName": (%d+)'))
  local plan = guildPlan(5000)
  local function look(ttsText, soundName)
    plan.cds.c1.ttsText, plan.cds.c1.soundName = ttsText, soundName
    local line = byId(compileAll(plan), "cd:c1")
    return line.ttsText, line.soundName
  end
  local text, sound = string.rep("ü", maxText), string.rep("é", maxSound)
  local gotText, gotSound = look(text, sound)
  assertEqual(gotText, text)
  assertEqual(gotSound, sound)
  gotText, gotSound = look(text .. "a", sound .. "a")
  assertEqual(gotText, nil)
  assertEqual(gotSound, nil)
  gotText, gotSound = look("two\nlines", "a\tb")
  assertEqual(gotText, nil)
  assertEqual(gotSound, nil)
end)

test("6.7: a line shown as another spell or an item recharges as the spell that is pressed", function()
  local plan = guildPlan(5000)
  plan.cds = {
    c1 = { row = "r1", spellId = 31821, showSpellId = 642, t = 20, timer = "pull" },
    c2 = { row = "r1", spellId = 31821, itemId = 5512, t = 100, timer = "pull" },
    c3 = { row = "r1", spellId = 642, t = 101, timer = "pull" },
  }
  local timeline = { duration = 330, phases = { { n = 1, t = 0, label = "P1" } } }
  local model = Reminders.TimelineModel.Build(plan, timeline, TESTER, { db = {} })
  local out = Reminders.TimelineCanvas.Cooldowns(model.mine, TESTER.key)
  local a, b, c = out[byId(model.mine, "cd:c1")], out[byId(model.mine, "cd:c2")], out[byId(model.mine, "cd:c3")]
  near(a.readyAt, 20 + Reminders.SpellCooldowns[31821].cd)
  assertTrue(a.spentTooSoon)
  assertTrue(b.onCooldown, "both press the same spell")
  assertFalse(c.onCooldown == true, "the spell that is only shown was not pressed")

  -- You made the second one something else: that is what you press then.
  local function edited(override)
    local mine = Reminders.TimelineModel.Build(plan, timeline, TESTER,
      { db = { personalReminders = { ["3420-16"] = { overrides = { ["cd:c2"] = override } } } } }).mine
    local cds = Reminders.TimelineCanvas.Cooldowns(mine, TESTER.key)
    return cds[byId(mine, "cd:c1")], cds[byId(mine, "cd:c2")]
  end
  plan.cds.c2, plan.cds.c3 = { row = "r1", spellId = 31821, t = 60, timer = "pull" }, nil
  a, b = edited({})
  assertTrue(a.spentTooSoon and b.onCooldown)
  a, b = edited({ spellId = 642 })
  assertFalse(a.spentTooSoon == true)
  assertFalse(b.onCooldown == true)
  near(b.readyAt, 60 + Reminders.SpellCooldowns[642].cd)
  a, b = edited({ itemId = 5512 })
  assertFalse(a.spentTooSoon == true)
  assertEqual(b, nil, "an item's recharge isn't known")
end)

test("6.7: a plan with no look fields compiles as before", function()
  local plan = guildPlan(5000)
  plan.cds.c2 = { row = "r1", spellId = 642, t = 30, dur = 9 }
  local all = compileAll(plan)
  local a = byId(all, "cd:c1")
  sameLook(a, { ttsDisabled = false }, "plain")
  assertEqual(a.text, "Aura Mastery")
  assertEqual(a.spellId, 31821)
  assertEqual(a.itemId, nil)
  assertEqual(a.base.ttsDisabled, false)
  assertEqual(byId(all, "cd:c2").duration, 9, "the old name still reads")
end)

test("6.7: a pasted copy of an item line does not cue twice", function()
  local plan = guildPlan(5000)
  plan.cds = { c1 = { row = "r1", spellId = 6262, itemId = 5512, t = 20 } }
  local function count(override, t, spellId)
    local db = { personalReminders = { ["3420-16"] = {
      overrides = { ["cd:c1"] = override },
      custom = { { id = "paste:1:1", kind = "reminder", source = "paste", at = 1, baseRev = 0, t = t or 20, pt = t or 20, ph = 1,
        timer = "pull", spellId = spellId or 6262, text = "Stone", tag = "Aegispal" } },
    } } }
    return #Reminders.PlanMerge.CompilePlan(plan, nil, TESTER, { db = db })
  end
  withSpellsAndItems("Healthstone", function()
    assertEqual(count(nil), 1)
    assertEqual(count({ offset = 20 }, 40), 1, "moved onto the copy")
    assertEqual(count({ offset = 20 }), 1, "moved away from the copy")
    assertEqual(count({ hidden = true }), 0, "hidden")
    assertEqual(count(nil, 20, 642), 2, "another spell is another line")
    -- Shown as another spell, what you press is still a repeat.
    plan.cds.c1 = { row = "r1", spellId = 6262, showSpellId = 642, t = 20 }
    assertEqual(count(nil), 1)
    assertEqual(count(nil, 20, 642), 1)
  end)
end)

test("6.7: a push leaves out what no addon reads and keeps the active plan", function()
  local plan = guildPlan(5000)
  plan.abilities, plan.updatedAt, plan.timelinePullId = { [444001] = { kind = "raid" } }, 123, "pull-1"
  plan.rows.r1.order = 1
  plan.cds.c1.anchor = { spellId = 444001, n = 1 }
  plan.cds.c1.colors = { 1, 0, 0, 1 }
  local realSend, realOfficer, sent = RF.Comms.Send, RF.IsOfficer, nil
  RF.Comms.Send = function(_, payload) sent = payload return 1, 1, 10 end
  RF.IsOfficer = function() return true end
  local ok = Reminders.LivePush.PushPlan(plan, true)
  RF.Comms.Send, RF.IsOfficer = realSend, realOfficer
  assertTrue(ok)
  assertEqual(sent.abilities, nil)
  assertEqual(sent.updatedAt, nil)
  assertEqual(sent.timelinePullId, nil)
  assertEqual(sent.rows.r1.order, nil)
  assertEqual(sent.cds.c1.anchor, nil)
  assertEqual(sent.cds.c1.note, "Aura Mastery")
  assertEqual(sent.cds.c1.colors[1], 1)
  assertEqual(sent.rows.r1.name, "Aegispal")
  assertEqual(sent.planRev, 5000)
  assertEqual(plan.abilities[444001].kind, "raid")
  assertEqual(plan.updatedAt, 123)
  assertEqual(plan.timelinePullId, "pull-1")
  assertEqual(plan.rows.r1.order, 1)
  assertEqual(plan.cds.c1.anchor.n, 1)
end)

test("6.7: a sound is found by its name without color codes", function()
  local realStub = _G.LibStub
  local names, lists = { "|cFF4BAAC8Clear|r", "Bell" }, 0
  local lsm = {
    List = function() lists = lists + 1 return names end,
    Fetch = function(_, _, name)
      for _, known in ipairs(names) do
        if known == name then return "Interface\\" .. name end
      end
    end,
  }
  _G.LibStub = function() return lsm end
  local ok, err = pcall(function()
    local clear = "Interface\\|cFF4BAAC8Clear|r"
    assertEqual(RF.Theme.FetchSound("Clear"), clear)
    assertEqual(RF.Theme.FetchSound("|cff000000CLEAR|r"), clear)
    assertEqual(RF.Theme.FetchSound("bell"), "Interface\\Bell")
    assertEqual(RF.Theme.FetchSound("Bell"), "Interface\\Bell")
    assertEqual(lists, 1, "the lookup is built once")
    assertEqual(RF.Theme.FetchSound("Horn"), nil)
    assertEqual(lists, 2, "a miss only looks whether the list grew")
    -- A countdown asks for its clip on every frame, also when nobody has that clip.
    local gsub, cleaned = string.gsub, 0
    string.gsub = function(...) cleaned = cleaned + 1 return gsub(...) end
    local asked = pcall(function()
      for _ = 1, 50 do RF.Theme.FetchSound("Horn") end
    end)
    string.gsub = gsub
    assertTrue(asked)
    assertEqual(cleaned, 0, "a name is cleaned once, not on every ask")
    names[#names + 1] = "|cff112233Horn|r" -- another addon registers later
    assertEqual(RF.Theme.FetchSound("Horn"), "Interface\\|cff112233Horn|r")
  end)
  _G.LibStub = realStub
  if not ok then error(err, 0) end
end)

local timersTests = loadfile("tools/addon/test_timers.lua")({
  test = test, assertEqual = assertEqual, assertTrue = assertTrue, assertFalse = assertFalse,
  more = assert(loadfile("tools/addon/test_timer_bars.lua"))({
    test = test, assertEqual = assertEqual, assertTrue = assertTrue, assertFalse = assertFalse,
  }),
})
local choicesTests = loadfile("tools/addon/test_timer_choices.lua")({
  test = test, assertEqual = assertEqual, assertTrue = assertTrue, assertFalse = assertFalse,
})
runMockedWoWTests(function(env)
  qolDisplayTests(env)
  timersTests(env)
  choicesTests(env)
end)

-- ---- 17. Whole pulls: the shipped files in a small game with one clock --------
--
-- `fightGame(opts, fn)` loads both addons as the game does and calls `fn(g)`; every
-- global is put back afterwards. opts: `plans`, `timeline`, `bigwigs`, `epoch`,
-- `db`, `now`, `inEncounter` (a login in the middle of a fight, see `afterReload`),
-- `newNames` (without the globals Blizzard will remove).

local FIGHT_EPOCH = 1798135200 -- 2026-12-24, raid week 2026-12-22

local function fightGame(opts, fn)
  local before = {}
  for k, v in pairs(_G) do before[k] = v end
  local g = { now = opts.now or 1000, inEncounter = opts.inEncounter, frames = {}, timers = {}, spoken = {}, chat = {}, pull = 0 }
  local start, epoch = g.now, opts.epoch or FIGHT_EPOCH
  local methods = {
    IsShown = function(self) return self._shown end,
    Show = function(self) self._shown = true end,
    Hide = function(self) self._shown = false end,
    SetScript = function(self, ev, f) self._scripts[ev] = f end,
    GetScript = function(self, ev) return self._scripts[ev] end,
    RegisterEvent = function(self, ev) self._events[ev] = true end,
    UnregisterEvent = function(self, ev) self._events[ev] = nil end,
    GetText = function() return "" end,
    GetFont = function() return "f", 12, "" end,
    GetCenter = function() return 0, 0 end,
    GetPoint = function() return "CENTER", nil, "CENTER", 0, 0 end,
    HasFocus = function() return false end,
  }
  local function zero() return 0 end
  local function nothing() end
  local meta
  local function region() return setmetatable({ _shown = true, _scripts = {}, _events = {} }, meta) end
  meta = { __index = function(_, k)
    if methods[k] then return methods[k] end
    if type(k) ~= "string" or not string.match(k, "^%u") then return nil end
    return string.match(k, "^Create") and region or string.match(k, "^Get") and zero or nothing
  end }

  _G.UIParent, _G.GameTooltip = region(), region()
  _G.CreateFrame = function(_, name)
    local f = region()
    g.frames[#g.frames + 1] = f
    if name then _G[name] = f end
    return f
  end
  local function later(delay, f) g.timers[#g.timers + 1] = { at = g.now + delay, fn = f } end
  g.later = later
  _G.C_Timer = { After = later }
  _G.GetTime = function() return g.now end
  _G.GetServerTime = function() return math.floor(epoch + g.now - start) end
  _G.DEFAULT_CHAT_FRAME = { AddMessage = function(_, m) g.chat[#g.chat + 1] = m end }
  _G.UnitName = function(u)
    if u == "player" or u == "raid1" then return "Tester" end
    if u == "raid2" then return "Officer" end
  end
  _G.GetNormalizedRealmName = function() return "Area52" end
  _G.UnitClass = function() return "Priest", "PRIEST", 5 end
  _G.GetSpecialization = function() return 1 end
  _G.GetSpecializationInfo = function() return 256, nil, nil, nil, "HEALER" end
  _G.IsInRaid = function() return true end
  _G.IsInGroup = function() return true end
  _G.GetNumGroupMembers = function() return 2 end
  _G.GetRaidRosterInfo = function(i) return i == 1 and "Tester" or "Officer", 2, 1 end
  _G.UnitIsGroupLeader = function(u) return u == "player" or u == "raid1" end
  _G.UnitIsGroupAssistant = function(u) return u == "raid2" end
  _G.InCombatLockdown = function() return g.inEncounter == true end
  _G.IsEncounterInProgress = function() return g.inEncounter == true end
  _G.C_InstanceEncounter, _G.C_SpecializationInfo = nil, nil
  if opts.newNames then
    _G.C_InstanceEncounter = { IsEncounterInProgress = _G.IsEncounterInProgress }
    _G.C_SpecializationInfo = { GetSpecialization = _G.GetSpecialization, GetSpecializationInfo = _G.GetSpecializationInfo }
    _G.IsEncounterInProgress, _G.GetSpecialization, _G.GetSpecializationInfo = nil, nil, nil
  end
  _G.IsInInstance = function() return true, "raid" end
  _G.GetInstanceInfo = function() return "Raid", "raid", 16 end
  _G.C_Spell = { GetSpellName = function(id) return "Spell" .. id end, GetSpellTexture = function(id) return id end }
  _G.C_VoiceChat = {
    SpeakText = function(_, text)
      g.spoken[#g.spoken + 1] = { at = g.now, text = text }
      local id = #g.spoken
      later(0.05, function() g.fire("VOICE_CHAT_TTS_PLAYBACK_STARTED", id) end)
      later(0.5, function() g.fire("VOICE_CHAT_TTS_PLAYBACK_FINISHED", id) end)
    end,
    StopSpeakingText = nothing,
  }
  _G.PlaySound = function() return true, 1 end
  _G.PlaySoundFile = _G.PlaySound
  _G.C_ChatInfo = {
    RegisterAddonMessagePrefix = nothing,
    InChatMessagingLockdown = function() return false end,
    SendAddonMessage = function(...) return g.send and g.send(...) or 0 end,
  }
  _G.UISpecialFrames, _G.SlashCmdList, _G.date = {}, {}, os.date
  _G.CreateColor = function(r, gr, b, a) return { r = r, g = gr, b = b, a = a } end
  _G.issecretvalue, _G.DBM, _G.BigWigsLoader, _G.RoomForty = nil, nil, nil, nil
  local callbacks = {}
  if opts.bigwigs then
    _G.BigWigsLoader = { RegisterMessage = function(_, name, f) callbacks[name] = f end }
    g.stage = function(n) callbacks.BigWigs_SetStage("BigWigs_SetStage", {}, n) end
    g.bigWigsPull = function(sec) callbacks.BigWigs_StartPull("BigWigs_StartPull", {}, sec, "x") end
  end
  _G.RoomFortyDB = opts.db
  _G.RoomForty_Data = {
    week = opts.week or "2026-12-22", plans = opts.plans or {},
    bossTimelines = { ["3429-16"] = opts.timeline, ["3010-15"] = opts.timeline },
    timerLengths = opts.timerLengths,
  }

  function g.fire(ev, ...)
    for i = 1, #g.frames do
      local f = g.frames[i]
      if f._events[ev] and f._scripts.OnEvent then f._scripts.OnEvent(f, ev, ...) end
    end
  end
  function g.run(seconds)
    for _ = 1, math.floor(seconds / 0.02 + 0.5) do
      g.now = g.now + 0.02
      for i = #g.timers, 1, -1 do
        if g.timers[i].at <= g.now then table.remove(g.timers, i).fn() end
      end
      for i = 1, #g.frames do
        local f = g.frames[i]
        if f._shown and f._scripts.OnUpdate then f._scripts.OnUpdate(f, 0.02) end
      end
    end
  end
  function g.start()
    g.inEncounter, g.pull = true, g.now
    g.fire("ENCOUNTER_START", 3429, "Boss", 16, 20)
  end
  function g.finish()
    g.inEncounter = false
    g.fire("ENCOUNTER_END", 3429, "Boss", 16, 20, 0)
  end
  --- "P2@70 P3@180": what was said, in whole seconds from the pull.
  function g.said()
    local out = {}
    for i, s in ipairs(g.spoken) do out[i] = s.text .. "@" .. math.floor(s.at - g.pull + 0.5) end
    return table.concat(out, " ")
  end

  local ok, err = pcall(function()
    for _, addon in ipairs({ "RoomForty", "RoomForty_Reminders", opts.timers and "RoomForty_Timers" or nil }) do
      for line in io.lines("assets/addon/" .. addon .. "/" .. addon .. ".toc") do
        local file = string.match(line, "^([%w_]+%.lua)%s*$")
        if file then loadAddonFile("assets/addon/" .. addon .. "/" .. file) end
      end
      g.fire("ADDON_LOADED", addon)
    end
    g.fire("PLAYER_LOGIN")
    g.fire("PLAYER_ENTERING_WORLD", opts.login == true, opts.login ~= true)
    g.RF, g.Rem = _G.RoomForty, _G.RoomForty.GetModule("Reminders")
    g.bus, g.rt = g.RF.EncounterBus.GetState(), g.Rem.Engine.GetRuntime()
    fn(g)
  end)
  local after = {}
  for k in pairs(_G) do after[#after + 1] = k end
  for i = 1, #after do _G[after[i]] = before[after[i]] end
  for k, v in pairs(before) do _G[k] = v end
  if not ok then error(err, 0) end
end

--- A /reload in the middle of a pull: the same game, 5 s later, from what was saved.
--- `change`: other opts, and `away` seconds (`login = true`: logged out and in again).
local function afterReload(g, opts, fn, change)
  local again = { away = 5 }
  for k, v in pairs(opts) do again[k] = v end
  for k, v in pairs(change or {}) do again[k] = v end
  g.fire("PLAYER_LOGOUT")
  again.db, again.now, again.inEncounter = _G.RoomFortyDB, g.now + again.away, true
  again.epoch = (opts.epoch or FIGHT_EPOCH) + g.now + again.away - (opts.now or 1000)
  fightGame(again, function(g2)
    g2.pull = g.pull
    fn(g2)
  end)
end

local function fightPlan(cds, extra)
  local plan = {
    planId = "p", encounterId = 3429, difficultyId = 16, week = "2026-12-22", planRev = 1797400000000000,
    rows = { r1 = { name = "Tester", realm = "Area 52", key = "tester-area52", class = "PRIEST", spec = "256" } },
    cds = {}, notes = {},
  }
  for id, cd in pairs(cds) do
    plan.cds[id] = { row = "r1", spellId = 1, countdown = 0, note = id, t = cd[1], ph = cd[2], pt = cd[3], timer = cd[2] and "phase" or "pull" }
  end
  for k, v in pairs(extra or {}) do plan[k] = v end
  return plan
end

-- Phases 40 s apart, and a line "sN" 10 s into each: in a plan by our count, in a
-- note by `numbers` (Northern Sky's).
local function fightPhases(labels, numbers)
  local phases, cds, note = {}, {}, { "EncounterID:3429;Difficulty:Mythic;Name:X;" }
  for i, label in ipairs(labels) do
    local at = (i - 1) * 40
    phases[i] = { n = i, t = at, label = label }
    cds["s" .. i] = { at + 10, i, 10 }
    note[i + 1] = string.format("time:10;ph:%s;tag:everyone;countdown:0;text:s%d;", tostring(numbers[i]), i)
  end
  local timeline = { encounterId = 3429, difficultyId = 16, duration = 400, abilities = {}, casts = {}, phases = phases }
  return timeline, fightPlan(cds), table.concat(note, "\n")
end

local COILED = { "Stage One", "Stage Two", "Intermission", "Stage Three" }

test("A6-F1: plan and note lines play in their own phase, with a boss mod, without, and with no saved timeline", function()
  local bosses = {
    { "Coiled Altar", { 1, 2, 2.5, 3 }, { 1, 2, 2.5, 3 }, COILED },
    { "Nek'zali", { 1, 1.5, 2 }, { 1, 1.5, 2 }, { "Stage One", "Intermission", "Stage Two" } },
    { "Sentinels", { 1, 2, 3, 4 }, { 1, 2, 3, 4 }, { "Phase 1", "Phase 2", "Phase 3", "Phase 4" } },
    { "Chimaerus", { 1, 2, 1, 2 }, { 1, 2, 3, 4 }, { "Stage One", "Stage Two", "Stage One", "Stage Two" } },
    { "1, x, 1, x", { 1, 3, 1, 2 }, { 1, 2, 3, 4 }, { "Cycle", "Beast", "Cycle", "Beast" } },
  }
  for _, boss in ipairs(bosses) do
    local name, stages, numbers, labels = boss[1], boss[2], boss[3], boss[4]
    local timeline, plan, note = fightPhases(labels, numbers)
    for _, case in ipairs({ "plan", "note", "note, no timeline" }) do
      for _, mod in ipairs({ "boss mod", "alone" }) do
        local hasTimeline = case ~= "note, no timeline"
        -- Without a timeline nothing knows the last boss's phases (docs/AddonSync.md).
        if hasTimeline or (mod == "boss mod" and name ~= "1, x, 1, x") then
          fightGame({ bigwigs = mod == "boss mod", plans = { case == "plan" and plan or nil }, timeline = hasTimeline and timeline or nil }, function(g)
            if case ~= "plan" then g.Rem.LivePush.ApplyPastedNote(note, true) end
            g.start()
            local want = {}
            for i = 1, #labels do
              -- The boss mod's phases come 5 s later than the saved ones.
              local lag = g.stage and i > 1 and 5 or 0
              want[i] = "s" .. i .. "@" .. ((i - 1) * 40 + 10 + lag)
              if g.stage then
                g.stage(stages[i])
                g.stage(stages[i])
              end
              g.run(i == 1 and 45 or 40)
            end
            assertEqual(g.said(), table.concat(want, " "), name .. ", " .. case .. ", " .. mod)
          end)
        end
      end
    end
  end
end)

test("A6-F1: a skipped intermission shifts nothing; a phase never comes back", function()
  local timeline, plan = fightPhases({ "Stage One", "Intermission", "Stage Two: Coil", "Intermission", "P3" }, {})
  fightGame({ bigwigs = true, plans = { plan }, timeline = timeline }, function(g)
    g.start()
    for _, n in ipairs({ 1, 2, 2.5, 3 }) do
      g.stage(n)
      assertEqual(g.bus.phase, n)
      g.run(20)
    end
    assertEqual(g.said(), "s1@10 s3@30 s4@50 s5@70")
    g.stage(1) -- a lower number is a new phase, not the first one again
    g.run(20)
    assertEqual(g.bus.phase, 4)
    assertEqual(g.said(), "s1@10 s3@30 s4@50 s5@70")
  end)
  -- Straight from Stage One to Stage Three.
  timeline, plan = fightPhases(COILED, {})
  fightGame({ bigwigs = true, plans = { plan }, timeline = timeline }, function(g)
    g.start()
    g.stage(1)
    g.run(20)
    g.stage(3)
    g.run(20)
    assertEqual(g.said(), "s1@10 s4@30")
  end)
end)

test("A6-F1: phases the saved log never reached keep their own numbers", function()
  local _, plan, note = fightPhases(COILED, { 1, 2, 2.5, 3 })
  local wipe = fightPhases({ "Stage One", "Stage Two", "Intermission" }, {})
  for _, case in ipairs({ "plan", "note" }) do
    fightGame({ bigwigs = true, plans = { case == "plan" and plan or nil }, timeline = wipe }, function(g)
      if case == "note" then g.Rem.LivePush.ApplyPastedNote(note, false) end
      g.start()
      for _, n in ipairs({ 1, 2, 2.5, 3 }) do
        g.stage(n)
        g.run(20)
      end
      assertEqual(g.said(), "s1@10 s2@30 s3@50 s4@70", case)
    end)
  end
  -- With no timeline at all a plan's number is the boss mod's, as before.
  fightGame({ bigwigs = true, plans = { fightPlan({ p1 = { 5, 1, 5 }, p3 = { 100, 3, 10 } }) } }, function(g)
    g.start()
    g.stage(1)
    g.run(20)
    g.stage(3)
    g.run(20)
    assertEqual(g.said(), "p1@5 p3@30")
  end)
end)

test("A6-F1: a boss mod that reports late corrects phases the saved times started too early", function()
  local timeline, plan = fightPhases(COILED, {})
  fightGame({ bigwigs = true, plans = { plan }, timeline = timeline }, function(g)
    g.start()
    g.run(85) -- by the saved times this is the intermission
    assertEqual(g.bus.phase, 2.5)
    g.stage(2)
    assertEqual(g.bus.phase, 2)
    g.run(20)
    g.stage(2.5)
    g.run(1)
    g.stage(3)
    g.run(15)
    assertEqual(g.bus.phase, 3)
    assertTrue(string.find(g.said(), "s4@116", 1, true) ~= nil, g.said())
  end)
end)

test("A6-F1: the first boss mod to report owns the fight", function()
  local Bus = RF.EncounterBus
  Bus.ResetForTests()
  Bus.StartEncounter(3429, "Boss", 16, 20, 100)
  Bus.SetPhase(1, "bigwigs", 100)
  assertTrue(Bus.SetPhase(2, "bigwigs", 150))
  assertFalse(Bus.SetPhase(1, "dbm", 151))
  assertFalse(Bus.SetPhase(2, "dbm", 152))
  assertEqual(Bus.GetState().phase, 2)
  assertEqual(Bus.GetState().phaseSource, "bigwigs")
  -- The next pull is open again.
  Bus.StartEncounter(3429, "Boss", 16, 20, 300)
  assertTrue(Bus.SetPhase(2, "dbm", 350))
  Bus.ResetForTests()
end)

test("A6-F1: saved phases are numbered 1, 2, 2.5, 3, by the server's flag when it sends one", function()
  local function stages(list)
    local phases = {}
    for i, p in ipairs(list) do phases[i] = { n = i, t = i * 10, label = p[1], intermission = p[2] } end
    local out = {}
    for i, p in ipairs(RF.EncounterBus.NumberPhases(phases)) do out[i] = p.stage end
    return table.concat(out, " ")
  end
  assertEqual(stages({ { "Stage One" }, { "Stage Two" }, { "Intermission: Coil" }, { "Stage Three" } }), "1 2 2.5 3")
  assertEqual(stages({ { "P1" }, { "Intermission 1" }, { "Intermission 2" }, { "P2" } }), "1 1.5 1.75 2")
  assertEqual(stages({ { "P1" }, { "The Void", true }, { "Intermission?", false } }), "1 1.5 2")
  assertEqual(stages({ { nil }, { nil } }), "1 2")
  assertEqual(#RF.EncounterBus.NumberPhases(nil), 0)
end)

test("A6-F1: dragging a pasted line stores the note's number, your own line our count", function()
  local timeline = fightPhases(COILED, {})
  local db = {}
  Reminders.PlanMerge.StorePaste({
    encounterId = 3429, difficultyId = 16,
    reminders = { { t = 10, pt = 10, ph = 2.5, timer = "phase", tag = "everyone", text = "Pasted" } },
  }, 1, 0, db)
  local function build()
    return Reminders.TimelineModel.Build(nil, timeline, TESTER, { db = db, bossKey = "3429-16" })
  end
  local model = build()
  local line = model.own[1]
  assertEqual(line.ph, 3) -- drawn in the third phase
  assertEqual(line.absT, 90)
  assertEqual(line.stage, 2.5)
  assertEqual(line.phaseMissing, nil)
  assertTrue(Reminders.TimelineModel.Retime(model, line, 125) ~= nil)
  local custom = db.personalReminders["3429-16"].custom
  assertEqual(custom[1].ph, 3) -- Stage Three
  assertEqual(custom[1].pt, 5)
  model = build()
  assertEqual(model.own[1].ph, 4)
  assertTrue(Reminders.TimelineModel.Add(model, { text = "Mine" }, 125) ~= nil)
  assertEqual(custom[2].ph, 4)
  for _, own in ipairs(build().own) do assertEqual(own.stage, 3) end
end)

test("A6-F2: after a /reload the later phases still play, on the saved times or a boss mod's", function()
  local timeline = fightPhases(COILED, {})
  local plan = fightPlan({ p1 = { 50, 1, 50 }, p2 = { 50, 2, 10 }, p3 = { 125, 4, 5 } })
  local opts = { bigwigs = true, plans = { plan }, timeline = timeline }
  for _, reported in ipairs({ true, false }) do
    fightGame(opts, function(g)
      g.start()
      if reported then g.stage(1) end
      g.run(30)
      afterReload(g, opts, function(g2)
        assertTrue(g2.rt.active)
        g2.run(100)
        assertEqual(g2.said(), "p1@50 p2@50 p3@125", tostring(reported))
      end)
    end)
  end
  -- One that does come back takes over, and saying where the fight is moves nothing.
  fightGame(opts, function(g)
    g.start()
    g.stage(1)
    g.run(20)
    g.stage(2)
    g.run(5)
    afterReload(g, opts, function(g2)
      g2.stage(2)
      assertEqual(g2.bus.phase, 2)
      assertTrue(g2.now - g2.bus.phaseStartedAt > 8, "phase 2 began before the /reload")
      g2.run(20)
      g2.stage(2.5)
      g2.run(1)
      g2.stage(3)
      g2.run(10)
      assertTrue(string.find(g2.said(), "p3@56", 1, true) ~= nil, g2.said())
    end)
  end)
end)

test("A7-F6: logging back in continues the pull only within a minute, else plays nothing", function()
  local opts = { plans = { fightPlan({ late = { 100 } }) } }
  for _, case in ipairs({ { 40, "late@100" }, { 60, "" }, { 180, "" } }) do
    fightGame(opts, function(g)
      g.start()
      g.run(20)
      afterReload(g, opts, function(g2)
        g2.run(90)
        assertEqual(g2.said(), case[2], case[1] .. " s away")
        assertTrue(g2.bus.inEncounter)
        assertEqual(g2.bus.encounterId, case[2] ~= "" and 3429 or nil)
        if case[2] == "" then
          -- A /reload later in that fight doesn't bring the old pull back.
          afterReload(g2, { plans = opts.plans, now = g2.now }, function(g3)
            assertEqual(g3.bus.encounterId, nil)
          end)
        end
      end, { login = true, away = case[1] })
    end)
  end
end)

test("A7-F8: leaving a boss fight that never ended ends it at the loading screen", function()
  fightGame({ plans = { fightPlan({ early = { 10 }, late = { 60 } }) } }, function(g)
    g.start()
    g.run(20)
    -- A loading screen inside the fight changes nothing.
    g.fire("PLAYER_ENTERING_WORLD", false, false)
    assertTrue(g.rt.active)
    g.inEncounter = false
    g.fire("PLAYER_ENTERING_WORLD", false, false)
    assertFalse(g.bus.inEncounter)
    assertFalse(g.RF.Comms.IsLockedDown())
    assertEqual(_G.RoomFortyDB.activeEncounter, nil)
    g.run(60)
    assertEqual(g.said(), "early@10")
    assertTrue(g.RF.EncounterBus.RequestPull("10"))
  end)
end)

test("A6-F10: the clocks are exact after a /reload, and fall back to the server's time", function()
  for _, part in ipairs({ 0.05, 0.5, 0.95 }) do
    local opts = { bigwigs = true, plans = { fightPlan({ late = { 60 } }) }, epoch = FIGHT_EPOCH + part }
    fightGame(opts, function(g)
      g.start()
      g.stage(1)
      g.run(20.3)
      g.stage(2)
      g.run(10.6)
      local phaseAt = g.bus.phaseStartedAt
      afterReload(g, opts, function(g2)
        assertTrue(math.abs(g2.bus.startedAt - g.pull) < 0.01, "pull off by " .. g2.bus.startedAt - g.pull)
        assertTrue(math.abs(g2.bus.phaseStartedAt - phaseAt) < 0.01)
      end)
    end)
  end
  -- The PC was restarted: its own clock says nothing about the pull.
  local opts = { plans = { fightPlan({ late = { 60 } }) } }
  fightGame(opts, function(g)
    g.start()
    g.run(30)
    _G.RoomFortyDB.activeEncounter.startedClock = 5
    afterReload(g, opts, function(g2)
      assertTrue(math.abs(g2.bus.startedAt - g.pull) <= 1)
    end)
  end)
end)

-- The game's addon message throttle: 10 at once, then one a second. Everything let
-- through lands in `out` as `{ at, wire }`; `whole()` counts complete messages.
local function throttled(g)
  local left, last, out = 10, g.now, {}
  g.send = function(_, wire)
    left, last = math.min(10, left + g.now - last), g.now
    if left < 1 then return 3 end
    left = left - 1
    out[#out + 1] = { at = g.now, wire = wire }
    return 0
  end
  local function whole()
    local parts, count = {}, 0
    for _, o in ipairs(out) do
      local id, idx, total = string.match(o.wire, "^RF1|([^|]+)|(%d+)/(%d+)|")
      parts[id] = parts[id] or { left = tonumber(total) }
      if not parts[id][idx] then
        parts[id][idx], parts[id].left = true, parts[id].left - 1
        if parts[id].left == 0 then count = count + 1 end
      end
    end
    return count
  end
  return out, whole
end

-- A note for `bosses` bosses, `lines` each.
local function bigNote(bosses, lines)
  local note = {}
  for b = 1, bosses do
    note[#note + 1] = "EncounterID:" .. (3428 + b) .. ";Difficulty:Mythic;Name:Boss " .. b .. ";"
    for i = 1, lines do note[#note + 1] = string.format("time:%d;ph:1;tag:healer;text:Line %d for boss %d;", i * 10, i, b) end
  end
  return table.concat(note, "\n")
end

test("A6-F3: last week's push never beats this week's plan, and ends at the reset", function()
  local SUNDAY, MONDAY, WEDNESDAY = 1798394400, 1798498800, 1798671600 -- 12-27, 12-28, 12-30 (reset 12-29)
  local PM = Reminders.PlanMerge
  local function plan(week, rev, line) return fightPlan({ [line] = { 10 } }, { week = week, planRev = rev * 1000000 }) end
  local last, this = plan("2026-12-22", MONDAY, "last"), plan("2026-12-29", SUNDAY, "this")
  local function saysOn(epoch, week, plans, push)
    local line
    fightGame({ epoch = epoch, week = week, plans = plans, db = { livePush = { ["3429-16"] = push } } }, function(g)
      g.start()
      g.run(12)
      line = g.said()
    end)
    return line
  end
  assertEqual(saysOn(WEDNESDAY, "2026-12-29", { this }, last), "this@10")
  assertEqual(saysOn(WEDNESDAY, "2026-12-29", {}, last), "", "an old push plays for nobody")
  -- Within the week the newer one wins, as always.
  assertEqual(saysOn(MONDAY, "2026-12-22", { plan("2026-12-22", SUNDAY, "older"), this }, last), "last@10")
  -- Next week's plan doesn't take over tonight, whatever its revision.
  assertEqual(saysOn(SUNDAY, "2026-12-22", { plan("2026-12-22", SUNDAY - 9000, "tonight") }, this), "tonight@10")

  -- A note has no week: it belongs to the one it was sent in.
  local note = { encounterId = 3429, difficultyId = 16, planRev = MONDAY * 1000000, reminders = { { t = 5, text = "Note" } } }
  local db = { livePush = { ["3429-16"] = note } }
  local _, src = PM.SelectActivePlan(3429, 16, {}, db, MONDAY + 60)
  assertEqual(src, "livePush")
  assertEqual((PM.SelectActivePlan(3429, 16, {}, db, WEDNESDAY)), nil)

  -- Still logged in after the reset: this week's push gets in, last week's is gone at login.
  fightGame({ epoch = WEDNESDAY, db = { livePush = { ["3429-16"] = last, ["3420-16"] = last } } }, function(g)
    assertEqual(next(_G.RoomFortyDB.livePush), nil)
    assertEqual(#g.Rem.Engine.ListAvailableBosses(), 0)
    _G.RoomFortyDB.livePush["3429-16"] = last
    assertEqual(#g.Rem.Engine.ListAvailableBosses(), 0)
    assertTrue(g.Rem.PlanMerge.AcceptLivePush(this))
    assertFalse(g.Rem.PlanMerge.AcceptLivePush(last))
    assertEqual(_G.RoomFortyDB.livePush["3429-16"], this)
  end)

  -- With nothing stored yet, an officer without this week's plan sends last week's:
  -- it is not kept, not announced, and nobody's boss changes.
  fightGame({ epoch = WEDNESDAY }, function(g)
    local updates = 0
    g.RF.RegisterCallback("PLAN_UPDATED", "old week test", function() updates = updates + 1 end)
    local before = #g.chat
    local ok, why = g.Rem.LivePush.HandleInboundPlanPush(last, "Officer-Area52")
    assertFalse(ok)
    assertEqual(why, "old_week")
    assertEqual(#g.chat, before)
    assertEqual(updates, 0)
    assertEqual(next(_G.RoomFortyDB.livePush or {}), nil)
    assertTrue(g.Rem.LivePush.HandleInboundPlanPush(this, "Officer-Area52"))
    assertEqual(updates, 1)
  end)

  -- And that officer is told instead of "Pushed plan": once by ready checks, always by hand.
  fightGame({ epoch = WEDNESDAY, week = "2026-12-22", plans = { last } }, function(g)
    local out = throttled(g)
    g.Rem.Engine.LoadBoss(3429, 16)
    g.rt.plan = last
    local function told()
      local n = 0
      for _, m in ipairs(g.chat) do
        assertEqual(string.find(m, "Pushed plan", 1, true), nil)
        if string.find(m, "from an earlier raid week", 1, true) then n = n + 1 end
      end
      return n
    end
    assertFalse(g.Rem.LivePush.OnReadyCheck())
    assertFalse(g.Rem.LivePush.OnReadyCheck())
    assertEqual(told(), 1)
    assertFalse((g.Rem.LivePush.PushPlan(last, false)))
    assertEqual(told(), 2)
    assertEqual(#out, 0)
  end)
end)

test("A6-F4: a note for eight bosses reaches the raid whole through the game's throttle", function()
  fightGame({}, function(g)
    local _, whole = throttled(g)
    g.Rem.LivePush.ApplyPastedNote(bigNote(8, 12), true)
    g.run(130)
    assertEqual(g.RF.Comms.GetQueueLength(), 0)
    assertEqual(whole(), 8)
  end)
end)

test("A7-F1: a pull timer goes ahead of a waiting plan, and never out after the fight", function()
  -- What reached the raid as a pull timer, in seconds since it was started.
  local function pullsSent(out, from)
    local times = {}
    for _, o in ipairs(out) do
      if string.find(o.wire, "|PULL|", 1, true) then times[#times + 1] = o.at - from end
    end
    return times
  end
  fightGame({}, function(g)
    local out, whole = throttled(g)
    g.Rem.LivePush.ApplyPastedNote(bigNote(1, 60), true)
    assertTrue(g.RF.Comms.GetQueueLength() > 12, "the note must not fit at once")
    g.run(3)
    local at = g.now
    assertTrue(g.RF.EncounterBus.RequestPull("10"))
    g.run(10)
    local times = pullsSent(out, at)
    assertEqual(#times, 1)
    assertTrue(times[1] <= 1.1, "sent after " .. times[1])
    g.start()
    g.run(60)
    g.finish()
    g.run(60)
    assertEqual(#pullsSent(out, at), 1)
    assertEqual(whole(), 2, "the note and the pull timer")
  end)
  -- Pulled before it was out: it must not start a countdown after the wipe.
  fightGame({}, function(g)
    local out = throttled(g)
    g.Rem.LivePush.ApplyPastedNote(bigNote(1, 60), true)
    local at = g.now
    g.RF.EncounterBus.RequestPull("10")
    g.start()
    g.run(60)
    g.finish()
    g.run(60)
    assertEqual(#pullsSent(out, at), 0)
    assertEqual(g.RF.Comms.GetQueueLength(), 0)
  end)
end)

test("A7-F2/A6-F8: a push cut off by a pull arrives after the fight, and counts as sent only then", function()
  local boss = fightPlan({ line = { 10 } }, { notes = {} })
  for i = 1, 120 do boss.notes["n" .. i] = { t = i * 5, who = "all", text = "Line " .. i } end
  local early, late = {}, {}
  fightGame({ plans = { boss } }, function(g)
    local out = throttled(g)
    local LivePush = g.Rem.LivePush
    g.Rem.Engine.LoadBoss(3429, 16)
    assertTrue(LivePush.OnReadyCheck())
    g.run(3)
    local before, queued = #out, g.RF.Comms.GetQueueLength()
    assertTrue(queued > 5)
    assertFalse(LivePush.OnReadyCheck(), "it is still on its way")
    g.start()
    g.run(60)
    assertEqual(#out, before)
    g.finish()
    g.run(60)
    assertEqual(#out, before * 2 + queued, "the whole message again")
    assertFalse(LivePush.OnReadyCheck(), "out by now")
    for i, o in ipairs(out) do
      local half = i <= before and early or late
      half[#half + 1] = o.wire
    end
    -- Lost instead (not in a group any more): the next ready check sends it again.
    local newer = fightPlan({}, { notes = boss.notes, planRev = boss.planRev + 1 })
    g.rt.plan = newer
    g.send = function() return 5 end
    LivePush.OnReadyCheck()
    g.send = nil
    assertTrue(LivePush.OnReadyCheck())
    assertFalse(LivePush.OnReadyCheck())
  end)
  local other = "RF1|zz-1|1/1|HELLO|P:B1"
  local function arrives(rest, first)
    local ok
    fightGame({}, function(g)
      local function get(wires) for _, w in ipairs(wires) do g.fire("CHAT_MSG_ADDON", "RF40", w, "RAID", "Officer-Area52") end end
      get(early)
      g.start()
      g.run(60)
      if first == "in the fight" then get({ other }) end
      g.finish()
      if first == "after it" then get({ other }) end
      get(rest)
      ok = _G.RoomFortyDB.livePush["3429-16"] ~= nil
    end)
    return ok
  end
  assertTrue(arrives(late, "after it"))
  -- An older addon sends only the rest.
  local rest = {}
  for i = #early + 1, #late do rest[#rest + 1] = late[i] end
  assertTrue(arrives(rest, "after it"))
  assertTrue(arrives(rest, "in the fight"))
end)

test("#330 A2: a push that was lost goes out on the next ready check, whatever else is queued", function()
  fightGame({ plans = { fightPlan({ line = { 10 } }) } }, function(g)
    local LivePush = g.Rem.LivePush
    g.Rem.Engine.LoadBoss(3429, 16)
    g.send = function() return 5 end -- not in a group: dropped
    LivePush.OnReadyCheck()
    assertEqual(g.RF.Comms.GetQueueLength(), 0)
    g.send = function() return 3 end -- another message waits on the throttle
    g.RF.Comms.Send("PLAN_PUSH", { other = true })
    assertTrue(g.RF.Comms.GetQueueLength() > 0)
    assertTrue(LivePush.OnReadyCheck(), "not held up by the other one")
    assertFalse(LivePush.OnReadyCheck(), "now it is on its way itself")
  end)
end)

test("#330 A3: a message cut in the middle of a flush starts over, however short the lockdown", function()
  fightGame({}, function(g)
    local out, locked = {}, false
    _G.C_ChatInfo.InChatMessagingLockdown = function() return locked end
    g.send = function(_, wire)
      out[#out + 1] = wire
      if #out == 2 then locked = true end
      return 0
    end
    local packets = g.RF.Comms.Send("PLAN_PUSH", { blob = string.rep("abcdefgh", 150) })
    assertTrue(packets > 3)
    assertEqual(#out, 2)
    locked = false
    g.run(5)
    assertEqual(#out, 2 + packets, "from its first packet")
    assertEqual(out[3], out[1])
  end)
end)

test("A6-F5: a note with the same boss twice keeps both parts", function()
  local blocks = Reminders.NoteParser.Parse(table.concat({
    "EncounterID:3429;Difficulty:Mythic;Name:Coiled Altar;",
    "time:10;ph:1;tag:everyone;text:Raid one;",
    "time:20;ph:1;tag:healer;text:Raid two;",
    "EncounterID:3429;Difficulty:Heroic;Name:Coiled Altar;",
    "time:15;ph:1;tag:everyone;text:Heroic;",
    "EncounterID:3429;Difficulty:Mythic;Name:Coiled Altar;",
    "time:30;ph:1;tag:healer;text:Healer note;",
    "Bring flasks",
  }, "\n"))
  assertEqual(#blocks, 2)
  assertEqual(#blocks[1].reminders, 3)
  assertEqual(blocks[1].reminders[3].text, "Healer note")
  assertEqual(blocks[1].staticLines[1], "Bring flasks")
  assertEqual(#blocks[2].reminders, 1)
end)

test("A6-F9: one pull timer that arrives four times says each line once", function()
  local plan = fightPlan({ Prepot = { -10 }, Bubble = { -5 } })
  plan.cds.Bubble.countdown = 5
  fightGame({ bigwigs = true, plans = { plan } }, function(g)
    local sent = 0
    _G.C_PartyInfo = { DoCountdown = function(sec)
      g.later(0.1, function()
        g.fire("START_PLAYER_COUNTDOWN", "guid", sec, sec)
        g.bigWigsPull(sec)
      end)
    end }
    g.send = function(prefix, wire, channel)
      sent = sent + 1
      g.later(0.6, function() g.fire("CHAT_MSG_ADDON", prefix, wire, channel, "Tester-Area52") end)
      return 0
    end
    g.pull = g.now + 10
    assertTrue(g.RF.EncounterBus.RequestPull("10"))
    g.run(9)
    assertEqual(sent, 1)
    local said = {}
    for _, s in ipairs(g.spoken) do said[s.text] = (said[s.text] or 0) + 1 end
    assertEqual(said.Prepot, 1)
    assertEqual(said.Bubble, 1)
    for n = 1, 5 do assertTrue((said[tostring(n)] or 0) <= 1, n .. " said twice") end
    -- A new timer starts over.
    g.run(5)
    g.RF.EncounterBus.StartPull(10)
    g.run(3)
    g.RF.EncounterBus.StartPull(10)
    g.run(1)
    said = 0
    for _, s in ipairs(g.spoken) do said = said + (s.text == "Prepot" and 1 or 0) end
    assertEqual(said, 3)
  end)
end)

test("A6-F11: a line said on the saved time is said again when the phase really starts", function()
  local timeline = fightPhases({ "Stage One", "Stage Two" }, {})
  local plan = fightPlan({ start = { 40, 2, 0 }, soon = { 45, 2, 5 }, p1 = { 70, 1, 70 } })
  fightGame({ bigwigs = true, plans = { plan }, timeline = timeline }, function(g)
    g.start()
    g.run(60)
    g.stage(2)
    g.run(20)
    assertEqual(g.said(), "start@40 soon@45 start@60 soon@65 p1@70")
  end)
  -- The saved time was right to a second: nothing is said twice.
  fightGame({ bigwigs = true, plans = { plan }, timeline = timeline }, function(g)
    g.start()
    g.run(41)
    g.stage(2)
    g.run(10)
    assertEqual(g.said(), "start@40 soon@46")
  end)
end)

test("A6-F12: Reminders turned off and on during a pull go on", function()
  local timeline = fightPhases({ "Stage One", "Stage Two" }, {})
  local plan = fightPlan({ gone = { 3 }, off = { 6 }, p1 = { 20 }, p2 = { 45, 2, 5 } })
  fightGame({ plans = { plan }, timeline = timeline }, function(g)
    g.start()
    g.run(5)
    g.RF.SetModuleEnabled("Reminders", false)
    g.run(5)
    g.RF.SetModuleEnabled("Reminders", true)
    assertTrue(g.rt.active)
    g.run(45)
    assertEqual(g.said(), "gone@3 p1@20 p2@45")
    g.finish()
    assertFalse(g.rt.active)
  end)
end)

test("A6-F13: recovery and your role work without the global names Blizzard will remove", function()
  local opts = { plans = { fightPlan({ late = { 60 } }) } }
  fightGame(opts, function(g)
    g.start()
    g.run(20)
    afterReload(g, opts, function(g2)
      assertEqual(g2.bus.encounterId, 3429)
      assertEqual(g2.RF.GetPlayerIdentity().role, "healer")
      assertEqual(g2.RF.GetPlayerIdentity().specId, 256)
      assertEqual((g2.RF.Profile.BindCurrentSpec()), 256)
    end, { newNames = true })
  end)
end)

-- ---- Event-driven checks on a fresh, minimal client -------------------------

-- Loads `files` into their own globals, with frames that keep their scripts so a
-- test can hand game events to them. `api` supplies the WoW functions.
local function sandbox(files, api)
  local env = {}
  for _, n in ipairs({ "assert", "error", "ipairs", "next", "pairs", "pcall", "select", "tonumber", "tostring",
    "type", "unpack", "math", "string", "table", "os", "setmetatable", "getmetatable", "rawget", "rawset" }) do
    env[n] = _G[n]
  end
  env._G = env
  local frames = {}
  env.CreateFrame = function()
    local f = { events = {} }
    function f:RegisterEvent(e) self.events[e] = true end
    function f:UnregisterEvent(e) self.events[e] = nil end
    function f:SetScript(k, fn) if k == "OnEvent" then self.onEvent = fn end end
    frames[#frames + 1] = f
    return f
  end
  local clock = { now = 1000 }
  env.GetTime = function() return clock.now end
  env.GetNormalizedRealmName = function() return "Area52" end
  env.UnitName = function() return "Tester" end
  for k, v in pairs(api or {}) do env[k] = v end
  for _, path in ipairs(files) do
    local chunk = assert(loadfile("assets/addon/" .. path .. ".lua"))
    setfenv(chunk, env)
    chunk("RoomForty", {})
  end
  local function fire(event, ...)
    for _, f in ipairs(frames) do
      if f.events[event] and f.onEvent then f.onEvent(f, event, ...) end
    end
  end
  return env, fire, clock
end

test("auto-accept: no decline goes out, the invite popup is hidden once in the group", function()
  local grouped, calls = false, {}
  local env, fire = sandbox({ "RoomForty/Init", "RoomForty/Profile", "RoomForty_QoL/Core", "RoomForty_QoL/AutoInvite" }, {
    IsInGroup = function(cat) return cat == nil and grouped end,
    IsInRaid = function() return false end,
    IsGuildMember = function() return true end,
    AcceptGroup = function() calls[#calls + 1] = "accept" end,
    -- Blizzard's popup declines when hidden without its own accepted mark.
    StaticPopup_Hide = function(which)
      if which == "PARTY_INVITE" then calls[#calls + 1] = grouped and "hide" or "decline" end
    end,
  })
  env.RoomForty.Profile.SetOverride("qol.autoAcceptGuildInvites", true)
  fire("PARTY_INVITE_REQUEST", "Buddy-Area52", false, false, false, false, false, "Player-1")
  fire("GROUP_ROSTER_UPDATE")
  assertEqual(table.concat(calls, ","), "accept")
  grouped = true
  fire("GROUP_ROSTER_UPDATE")
  fire("GROUP_ROSTER_UPDATE")
  assertEqual(table.concat(calls, ","), "accept,hide")
end)

test("auto-invite: the sixth player is invited once the party has become a raid", function()
  local raid, size, invited, converts = false, 5, {}, 0
  local env, fire, clock = sandbox({ "RoomForty/Init", "RoomForty/Profile", "RoomForty_QoL/Core", "RoomForty_QoL/AutoInvite" }, {
    IsInGroup = function(cat) return cat == nil end,
    IsInRaid = function() return raid end,
    GetNumGroupMembers = function() return size end,
    UnitIsGroupLeader = function() return true end,
    C_PartyInfo = {
      ConvertToRaid = function() converts = converts + 1 end, -- the server answers later
      InviteUnit = function(name) invited[#invited + 1] = name .. (raid and "" or " (too early)") end,
    },
  })
  env.RoomForty.Profile.SetOverride("qol.autoInviteEnabled", true)
  env.RoomForty.Profile.SetOverride("qol.inviteGuildOnly", false)
  fire("CHAT_MSG_WHISPER", "inv", "Six-Area52")
  fire("CHAT_MSG_WHISPER", "inv", "Seven-Area52")
  fire("CHAT_MSG_WHISPER", "inv", "Six-Area52")
  fire("GROUP_ROSTER_UPDATE")
  assertEqual(converts, 1)
  assertEqual(#invited, 0)
  raid = true
  fire("GROUP_ROSTER_UPDATE")
  fire("GROUP_ROSTER_UPDATE")
  assertEqual(table.concat(invited, ","), "Six-Area52,Seven-Area52")
end)

test("auto-invite: a conversion that doesn't happen is asked again, and the invite still goes out", function()
  local grouped, invited, converts, timers = true, {}, 0, {}
  local env, fire, clock = sandbox({ "RoomForty/Init", "RoomForty/Profile", "RoomForty_QoL/Core", "RoomForty_QoL/AutoInvite" }, {
    IsInGroup = function(cat) return cat == nil and grouped end,
    IsInRaid = function() return false end,
    GetNumGroupMembers = function() return 5 end,
    UnitIsGroupLeader = function() return true end,
    C_PartyInfo = {
      ConvertToRaid = function() converts = converts + 1 end,
      InviteUnit = function(name) invited[#invited + 1] = name end,
    },
    C_Timer = { After = function(delay, fn) timers[#timers + 1] = { delay = delay, fn = fn } end },
  })
  env.RoomForty.Profile.SetOverride("qol.autoInviteEnabled", true)
  env.RoomForty.Profile.SetOverride("qol.inviteGuildOnly", false)
  local function runTimer(i)
    clock.now = 1000 + timers[i].delay
    timers[i].fn()
  end
  fire("CHAT_MSG_WHISPER", "inv", "One-Area52")
  assertEqual(converts, 1)
  runTimer(1) -- no roster event at all
  assertEqual(table.concat(invited, ","), "One-Area52")
  fire("CHAT_MSG_WHISPER", "inv", "Two-Area52")
  assertEqual(converts, 2)
  clock.now = clock.now + 3
  fire("CHAT_MSG_WHISPER", "inv", "Three-Area52")
  assertEqual(converts, 2) -- asked too recently
  clock.now = clock.now + 3
  fire("CHAT_MSG_WHISPER", "inv", "Four-Area52")
  assertEqual(converts, 3)
  assertEqual(table.concat(invited, ","), "One-Area52,Two-Area52")
  -- Nobody is invited once we no longer lead a party.
  grouped, invited = false, {}
  clock.now = clock.now + 6
  fire("GROUP_ROSTER_UPDATE")
  assertEqual(#invited, 0)
end)

test("spec profiles: the switch is per account, works both ways and applies at login", function()
  local spec = 1
  local env, fire = sandbox({ "RoomForty/Init", "RoomForty/Profile", "RoomForty/Mover" }, {
    GetSpecialization = function() return spec end,
    GetSpecializationInfo = function(i) return 255 + i end,
  })
  -- Saved by an older addon: on in the profile it was turned on in, off in the copy.
  env.RoomFortyDB = {
    activeProfile = "Default",
    profiles = {
      Default = { overrides = { ["core.specProfileSync"] = true }, guildSnapshot = {}, anchors = {} },
      Shadow = { overrides = {}, guildSnapshot = {}, anchors = {} },
    },
    specProfiles = { [256] = "Default", [257] = "Shadow" },
  }
  local P = env.RoomForty.Profile
  P.Init()
  spec = 2
  fire("ACTIVE_PLAYER_SPECIALIZATION_CHANGED")
  assertEqual(P.GetActiveProfileName(), "Shadow")
  assertEqual(P.Get("core.specProfileSync"), true)
  spec = 1
  fire("ACTIVE_PLAYER_SPECIALIZATION_CHANGED")
  assertEqual(P.GetActiveProfileName(), "Default")
  spec = 2
  fire("PLAYER_LOGIN")
  assertEqual(P.GetActiveProfileName(), "Shadow")
  P.ResetActiveProfileOverrides()
  assertEqual(P.Get("core.specProfileSync"), true, "Reset Overrides leaves the account switch")
  assertEqual(P.GetProvenance("core.specProfileSync"), "override")
  P.SetOverride("core.specProfileSync", false)
  P.SelectProfile("Default")
  P.Init()
  assertEqual(P.Get("core.specProfileSync"), false, "off stays off in every profile")
  assertEqual(P.GetProvenance("core.specProfileSync"), "guild")
  P.SetOverride("core.specProfileSync", true)
  P.ResetToGuildDefault("core.specProfileSync")
  assertEqual(P.Get("core.specProfileSync"), false)
end)

test("Always Promote keeps a realm with a space together", function()
  local AI = sandbox({ "RoomForty/Init", "RoomForty/Profile", "RoomForty_QoL/Core", "RoomForty_QoL/AutoInvite" }).RoomForty.QoL.AutoInvite
  local function promotes(name, list) return AI.ShouldPromote(name, nil, false, 2, list, 0) end
  assertTrue(promotes("Bob-BurningLegion", "Bob-Burning Legion"))
  assertFalse(promotes("Legion", "Bob-Burning Legion"))
  assertTrue(promotes("Bob-BurningLegion", "Ann, Bob-Burning Legion; Cid"))
  for _, list in ipairs({ "Ann Bob", "Ann Bob-Area52", "Ann-Area52 Bob-Area52", "Ann,Bob" }) do
    assertTrue(promotes("Ann-Area52", list), list)
    assertTrue(promotes("Bob-Area52", list), list)
  end
end)

test("Always Promote: a list typed with spaces only stays separate names", function()
  local AI = sandbox({ "RoomForty/Init", "RoomForty/Profile", "RoomForty_QoL/Core", "RoomForty_QoL/AutoInvite" }).RoomForty.QoL.AutoInvite
  local function promotes(name, list) return AI.ShouldPromote(name, nil, false, 2, list, 0) end
  for _, list in ipairs({ "Bob-Area52 Ann Carl", "Bob-Area52 Ann", "Bob-Illidan Ann Carl", "Bob-Area52 Ann, Carl" }) do
    assertTrue(promotes("Ann-Area52", list), list)
  end
  assertTrue(promotes("Bob-Area52", "Bob-Area52 Ann Carl"))
  assertTrue(promotes("Carl-Area52", "Bob-Area52 Ann Carl"))
  assertTrue(promotes("Bob-AltarofStorms", "Bob-Altar of Storms"))
end)

test("RF40 whispers from others are dropped, and a drop notice names its sender", function()
  local env, fire = sandbox({ "RoomForty/Init", "RoomForty/Profile", "RoomForty/Comms" }, {
    UnitName = function() return "Tester", "Area52" end,
  })
  local RF2, got = env.RoomForty, {}
  RF2.Comms.RegisterHandler("QOL_DROP", {}, function(_, _, sender) got[#got + 1] = sender end)
  local wire = RF2.Comms.SplitChunks("QOL_DROP", RF2.Comms.EncodePayload({ k = "feast" }), "a")[1]
  assertFalse(RF2.Comms.ReceiveRaw("RF40", wire, "WHISPER", "Stranger-Area52"))
  assertTrue(RF2.Comms.ReceiveRaw("RF40", wire, "WHISPER", "Tester-Area52"))
  assertTrue(RF2.Comms.ReceiveRaw("RF40", wire, "RAID", "Mate-Area52"))
  assertEqual(table.concat(got, ","), "Tester-Area52,Mate-Area52")

  local Con = QoL.Consumables
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  local shown = Con.HandleCommsDrop({ k = "feast", s = 1259659, n = "x", c = "Rude words" }, "Sender-Area52", 900)
  assertTrue(shown)
  assertFalse(Con.HandleCommsDrop({ k = "feast", s = 1259659, n = "x", c = "Sender" }, "Sender-Area52", 901),
    "deduped under the sender's name")
end)

test("auto-promote: a roster change in combat is looked at again after combat", function()
  local combat, promoted = true, {}
  local env, fire = sandbox({ "RoomForty/Init", "RoomForty/Profile", "RoomForty_QoL/Core", "RoomForty_QoL/AutoInvite" }, {
    InCombatLockdown = function() return combat end,
    IsInRaid = function() return true end,
    UnitIsGroupLeader = function() return true end,
    GetNumGroupMembers = function() return 1 end,
    GetRaidRosterInfo = function() return "Friend", 0 end,
    PromoteToAssistant = function(name) promoted[#promoted + 1] = name end,
  })
  env.RoomForty.Profile.SetOverride("qol.alwaysPromote", "Friend")
  fire("GROUP_ROSTER_UPDATE")
  assertEqual(#promoted, 0)
  combat = false
  fire("PLAYER_REGEN_ENABLED")
  assertEqual(table.concat(promoted, ","), "Friend")
end)
-- ---- 6.2a: loot sessions (RoomForty_Loot) ----------------------------------
-- Each simulated raider is its own copy of the addon in its own global table,
-- joined by a fake raid channel, so the real Comms framing and checks run.

local lootWorld = assert(loadfile("tools/addon/loot_world.lua"))()

;(function()
  local W = lootWorld
  local key, guildData, newWorld, member, client = W.key, W.guildData, W.newWorld, W.member, W.client
  local hear, deliver, advance, dump = W.hear, W.deliver, W.advance, W.dump
  local raid, openBoss, sendRaw = W.raid, W.openBoss, W.sendRaw
  local RING, TOKEN = W.RING, W.TOKEN

  test("6.2a loot: on by default since 0.2.12, and nobody's own On stays behind as a change", function()
    local w = newWorld()
    local fresh = client(w, "Raider", {}, true)
    assertTrue(fresh.Loot.IsEnabled())
    -- Turned on by hand while it was off by default.
    local function saved(on, guild)
      return { profiles = { Default = { overrides = { ["modules.Loot.enabled"] = on }, guildSnapshot = { ["modules.Loot.enabled"] = guild } } }, activeProfile = "Default" }
    end
    local early = client(w, "Officer", saved(true, false), true)
    assertTrue(early.Loot.IsEnabled())
    assertEqual(early.RF.Profile.GetProvenance("modules.Loot.enabled"), "guild")
    -- Turned off since: that stays, also after the next login.
    early.RF.SetModuleEnabled("Loot", false)
    local again = client(w, "Officer", early.env.RoomFortyDB, true)
    assertFalse(again.Loot.IsEnabled())
    assertEqual(again.RF.Profile.GetProvenance("modules.Loot.enabled"), "override")
    -- Only once: with the guild's default off, an On of your own stays (#375 A4).
    again.env.RoomForty_Data.guildDefaults = { ["modules.Loot.enabled"] = false }
    again.RF.SetModuleEnabled("Loot", true)
    again.RF.Profile.Init()
    assertTrue(again.Loot.IsEnabled())
    assertEqual(again.RF.Profile.GetProvenance("modules.Loot.enabled"), "override")
  end)

  test("6.2a loot: only a raid of ours is asked for, or told, what was missed (#375 A2)", function()
    local w, old, _, raider = raid()
    openBoss(w, old)
    advance(w, 60)
    local function count(kind)
      local n = 0
      for _, m in ipairs(w.log) do
        if string.find(m.wire, "|" .. kind .. "|", 1, true) then n = n + 1 end
      end
      return n
    end
    local function rejoin()
      w.log = {}
      local group = w.group
      w.group = { "Oldlead", "Newlead", "Officer" }
      raider.Loot.OnRosterUpdate()
      w.group = group
      raider.Loot.OnRosterUpdate()
      advance(w, 20)
    end
    rejoin()
    assertEqual(count("L_SYNC"), 1)
    assertTrue(count("L_STATE") > 0)
    -- A dungeon group, then LFR: quiet, and a party that becomes a raid asks after all.
    local isRaid = raider.env.IsInRaid
    raider.env.IsInRaid = function() return false end
    rejoin()
    assertEqual(count("L_SYNC"), 0)
    raider.env.IsInRaid = isRaid
    raider.Loot.OnRosterUpdate()
    advance(w, 1)
    assertEqual(count("L_SYNC"), 1)
    raider.env.LE_PARTY_CATEGORY_INSTANCE = 2
    rejoin()
    assertEqual(count("L_SYNC"), 0)
    raider.env.LE_PARTY_CATEGORY_INSTANCE = nil
    -- A raid that isn't ours yet: somebody may ask, the council doesn't answer. Once
    -- it is, they ask again (#375 C4).
    advance(w, 60)
    w.strangers = { Newlead = true, Raider = true, Officer = true }
    rejoin()
    assertEqual(count("L_SYNC"), 1)
    assertEqual(count("L_STATE"), 0)
    raider.Loot.OnRosterUpdate()
    advance(w, 5)
    assertEqual(count("L_SYNC"), 1, "still not ours: not asked again")
    w.strangers = {}
    raider.Loot.OnRosterUpdate()
    raider.Loot.OnRosterUpdate()
    advance(w, 20)
    assertEqual(count("L_SYNC"), 2)
    assertTrue(count("L_STATE") > 0)
    -- A council member never answers in a party or LFR, however much guild is in it.
    advance(w, 60)
    w.log = {}
    for _, c in ipairs(w.clients) do c.env.LE_PARTY_CATEGORY_INSTANCE = 2 end
    raider.RF.Comms.Send("L_SYNC", {})
    advance(w, 20)
    assertEqual(count("L_STATE"), 0)
  end)

  test("6.2a loot: while off, no handlers and nothing sent until switched on", function()
    local w = newWorld()
    local lead = client(w, "Oldlead")
    local off = client(w, "Officer", nil, true)
    assertFalse(off.RF.IsModuleEnabled("Loot"), "Loot is off")
    local sid = openBoss(w, lead)
    assertEqual(off.Loot.Get(sid), nil, "a switched-off client stores nothing")
    off.Loot.OnRosterUpdate()
    assertEqual(off.Loot.Open({ b = 1, d = 15, items = { { l = RING } } }), nil)
    assertFalse(off.Loot.Answer(sid, 1, "pass"))
    assertEqual(#w.bus, 0, "a switched-off client sends nothing, not even L_SYNC")

    off.Loot.Command("on")
    assertTrue(off.RF.IsModuleEnabled("Loot"))
    deliver(w)
    advance(w, 15)
    assertTrue(off.Loot.Get(sid) ~= nil, "switching on catches up")
    off.Loot.Command("off")
    local second = openBoss(w, lead)
    assertEqual(off.Loot.Get(second), nil, "handlers are gone again")
  end)

  test("6.2a loot: buttons by item, and a built-in copy with a reason for an old server", function()
    local c = client(newWorld(), "Raider")
    local Setup = c.Loot.Setup
    local function ids(list)
      local out = {}
      for i, a in ipairs(list) do out[i] = a.id end
      return table.concat(out, " ")
    end
    local gear, token = "absolute-bis major-upgrade minor-upgrade os-m tmog pass", "1p 2p 4p catalyze os-m tmog pass"
    assertEqual(ids(Setup.Answers(Setup.IsToken(900001))), gear)
    assertEqual(ids(Setup.Answers(Setup.IsToken(900002))), token)
    assertEqual(Setup.Reason(), nil)
    assertTrue(Setup.IsCouncil(key("Officer")))
    assertFalse(Setup.AmCouncil())
    local served = dump(Setup.All())
    c.env.RoomForty_Data.loot.setup = nil
    assertEqual(Setup.Reason(), "The guild server needs an update")
    assertEqual(dump(Setup.All()), served, "the built-in buttons are the contract's")
    assertFalse(Setup.IsCouncil(key("Officer")))
    assertEqual(c.Loot.LootLeader(), nil)
  end)

  test("6.2a loot: every client picks the same leader: group leader, else lowest key with assist", function()
    local w, a, b, r, o = raid()
    local function all(want, why)
      for _, c in ipairs({ a, b, r, o }) do
        local got, reason = c.Loot.LootLeader()
        assertEqual(got, want, c.name)
        assertEqual(reason, why)
      end
    end
    all(key("Oldlead"), "group leader")
    w.leader = "Raider" -- not on the council
    w.assist = { Newlead = true, Officer = true }
    all(key("Newlead"), "first council member with assist")
    w.offline.Newlead = true
    all(key("Officer"), "first council member with assist")
    w.assist = {}
    local got, reason = r.Loot.LootLeader()
    assertEqual(got, nil)
    assertEqual(reason, "Nobody on the loot council has lead or assist")
  end)

  test("6.2a loot: a hand-over wins until handed back, demoted or gone; only the leader may send it", function()
    local w, a, b, r, o = raid()
    assertFalse(b.Loot.HandOver(key("Officer")), "not the leader")
    assertFalse(a.Loot.HandOver(key("Raider")), "not on the council")
    sendRaw(w, b, "L_LEAD", { c = key("Officer"), q = w.time * 1000 }, r)
    assertEqual(r.Loot.LootLeader(), key("Oldlead"), "an assist who isn't the loot leader is not heeded")

    local function handTo(from, to)
      assertTrue(from.Loot.HandOver(to and key(to) or nil))
      deliver(w)
    end
    handTo(a, "Officer")
    for _, c in ipairs({ a, b, r, o }) do assertEqual(c.Loot.LootLeader(), key("Officer"), c.name) end
    handTo(o, nil)
    assertEqual(r.Loot.LootLeader(), key("Oldlead"), "handed back")

    for _, lose in ipairs({ "demoted", "left" }) do
      handTo(a, "Officer")
      if lose == "demoted" then w.assist.Officer = nil else w.group = { "Oldlead", "Newlead", "Raider" } end
      for _, c in ipairs({ a, b, r }) do c.Loot.OnRosterUpdate() end
      assertEqual(r.Loot.LootLeader(), key("Oldlead"), lose)
      w.assist.Officer, w.group = true, { "Oldlead", "Newlead", "Raider", "Officer" }
      assertEqual(r.Loot.LootLeader(), key("Oldlead"), "it does not come back after they were " .. lose)
    end
  end)

  test("6.2a loot: two hand-overs arriving in the wrong order end at the last one", function()
    local w, a, b, r, o = raid()
    a.Loot.HandOver(key("Newlead"))
    local first = table.remove(w.bus)
    hear(b, first)
    b.Loot.HandOver(key("Officer"))
    local second = table.remove(w.bus)
    hear(r, second)
    assertEqual(r.Loot.LootLeader(), key("Oldlead"), "not yet: we haven't heard how Newlead got it")
    hear(r, first)
    assertEqual(r.Loot.LootLeader(), key("Officer"))
  end)

  test("6.2a loot: group lead changes mid-vote and nothing is lost or asked again", function()
    local w, old, new, raider, officer = raid()
    local fired = 0
    raider.RF.RegisterCallback("LOOT_CHANGED", w, function() fired = fired + 1 end)
    local sid = openBoss(w, old)
    assertTrue(fired > 0, "LOOT_CHANGED fires")
    assertEqual(raider.Loot.Get(sid).items[1].c, 2, "two identical drops are one item")
    assertEqual(raider.Loot.Get(sid).items[2].l, TOKEN)
    assertTrue(raider.Loot.Answer(sid, 1, "absolute-bis", "bis ring", { 600, 610 }))
    assertFalse(raider.Loot.Answer(sid, 1, "absolute-bis", "bis ring", { 600, 610 }), "unchanged is not re-sent")
    assertTrue(officer.Loot.Vote(sid, 1, key("Raider"), true))
    assertTrue(officer.Loot.Vote(sid, 1, key("Officer"), true), "one voter may back several")
    assertFalse(raider.Loot.Vote(sid, 1, key("Raider"), true), "not on the council")
    deliver(w)

    w.leader, w.assist = "Newlead", { Oldlead = true, Officer = true }
    for _, c in ipairs({ old, new, raider, officer }) do c.Loot.OnRosterUpdate() end
    deliver(w)
    for _, c in ipairs({ old, new, raider, officer }) do
      assertEqual(c.Loot.LootLeader(), key("Newlead"), c.name)
      local S = c.Loot.Session
      local s = c.Loot.Get(sid)
      assertEqual(S.Answer(s, 1, key("Raider")).a, "absolute-bis")
      assertEqual(S.Answer(s, 1, key("Raider")).w[2], 610)
      assertEqual(S.Votes(s, 1, key("Raider")), 1)
      assertFalse(s.closed ~= nil)
    end
    -- The new leader awards in the session somebody else opened.
    assertTrue(new.Loot.Award(sid, 1, 1, key("Raider"), "absolute-bis"))
    assertTrue(new.Loot.Award(sid, 1, 2, key("Officer"), "major-upgrade"))
    assertFalse(new.Loot.Award(sid, 1, 3, key("Raider"), "pass"), "there are only two copies")
    deliver(w)
    local id = raider.Loot.Get(sid).items[1].awards[1].r
    assertTrue(string.match(id, "^[%w_%-]+$") ~= nil and #id >= 8 and #id <= 61, id)
    assertTrue(old.Loot.Undo(sid, 1, 2), "the old leader still has assist")
    deliver(w)
    for _, c in ipairs({ old, new, raider, officer }) do
      local s = c.Loot.Get(sid)
      assertEqual(c.Loot.Session.Winner(s, 1, 1), key("Raider"))
      assertEqual(c.Loot.Session.Winner(s, 1, 2), nil, "one copy undone on its own")
      assertEqual(s.items[1].awards[1].r, id)
    end
    assertTrue(new.Loot.Award(sid, 1, 2, key("Raider"), "tmog"))
    deliver(w)
    assertTrue(old.Loot.Get(sid).items[1].awards[2].r ~= raider.Loot.Get(sid).items[1].awards[1].r, "each copy its own ledger id")
    assertEqual(#(raider.RF.Profile.GetDB().lootAwards), 0)
  end)

  test("6.2a loot: ask again clears answers, and a later state does not bring them back", function()
    local w, old, _, raider, officer = raid()
    local sid = openBoss(w, old)
    raider.Loot.Answer(sid, 1, "tmog")
    deliver(w)
    assertTrue(old.Loot.SetItemState(sid, 1, "again"))
    assertTrue(old.Loot.SetItemState(sid, 1, "done"))
    assertFalse(raider.Loot.SetItemState(sid, 1, "skip"))
    deliver(w)
    local S, s = officer.Loot.Session, officer.Loot.Get(sid)
    assertEqual(S.State(s, 1), "done")
    assertEqual(S.Answer(s, 1, key("Raider")), nil)
    assertTrue(raider.Loot.Answer(sid, 1, "tmog"), "the same answer counts as a new one now")
    deliver(w)
    assertEqual(S.Answer(s, 1, key("Raider")).a, "tmog")
    assertTrue(old.Loot.Close(sid))
    deliver(w)
    assertTrue(s.closed ~= nil)
  end)

  test("6.2a loot: repeated, shuffled and early messages all end in the same state", function()
    local w, old, new, raider, officer = raid()
    local sid = openBoss(w, old)
    local function step(fn) fn(); deliver(w) end
    step(function() raider.Loot.Answer(sid, 1, "tmog") end)
    step(function() raider.Loot.Answer(sid, 1, "minor-upgrade", "changed my mind") end)
    step(function() officer.Loot.Vote(sid, 1, key("Raider"), true) end)
    step(function() officer.Loot.Vote(sid, 1, key("Raider"), false) end)
    step(function() old.Loot.SetItemState(sid, 2, "again") end)
    step(function() raider.Loot.Answer(sid, 2, "4p") end)
    step(function() old.Loot.Award(sid, 1, 1, key("Raider"), "minor-upgrade") end)
    step(function() old.Loot.Undo(sid, 1, 1) end)
    step(function() new.Loot.Award(sid, 1, 1, key("Officer"), "tmog") end)
    step(function() old.Loot.SetItemState(sid, 2, "done") end)
    step(function() old.Loot.Close(sid) end)
    local want = dump(raider.Loot.Get(sid))
    assertEqual(dump(officer.Loot.Get(sid)), want)

    local log = w.log
    math.randomseed(62)
    for round = 1, 30 do
      local order = {}
      for _, m in ipairs(log) do
        order[#order + 1] = m
        order[#order + 1] = m
      end
      for i = #order, 2, -1 do
        local j = math.random(i)
        order[i], order[j] = order[j], order[i]
      end
      if round == 1 then -- the open and the items last
        order = {}
        for i = #log, 1, -1 do order[#order + 1] = log[i] end
      end
      local late = client(w, "Officer")
      for _, m in ipairs(order) do hear(late, m) end
      assertEqual(dump(late.Loot.Get(sid)), want, "round " .. round)
      w.clients[#w.clients] = nil
    end
  end)

  test("6.2a loot: two leads awarding one copy at once settle on the same winner", function()
    local w, old, new, raider, officer = raid()
    local sid = openBoss(w, old)
    assertTrue(old.Loot.Award(sid, 1, 1, key("Raider"), "tmog"))
    assertTrue(new.Loot.Award(sid, 1, 1, key("Officer"), "pass"))
    -- Each hears its own echo and the other's in a different order.
    local x, y = w.bus[1], w.bus[2]
    w.bus = {}
    hear(old, x); hear(old, y); hear(new, y); hear(new, x)
    hear(raider, y); hear(raider, x); hear(officer, x); hear(officer, y)
    local want = old.Loot.Session.Winner(old.Loot.Get(sid), 1, 1)
    for _, c in ipairs({ new, raider, officer }) do
      assertEqual(c.Loot.Session.Winner(c.Loot.Get(sid), 1, 1), want, c.name)
    end
    assertEqual(old.Loot.Get(sid).items[1].awards[1].r, new.Loot.Get(sid).items[1].awards[1].r)
  end)

  test("6.2a loot: every sender is checked, and junk is ignored", function()
    local w, old, _, raider, officer = raid()
    local sid = openBoss(w, old)
    local q = w.time * 1000 + 500
    local function count()
      local n = 0
      for _ in pairs(officer.Loot.Sessions()) do n = n + 1 end
      return n
    end
    local before = dump(officer.Loot.Get(sid))
    local function ignored(from, kind, data, why)
      sendRaw(w, from, kind, data, officer)
      assertEqual(dump(officer.Loot.Get(sid)), before, why)
      assertEqual(count(), 1, why)
    end
    local open = { s = "other-1", b = 1, d = 15, t = w.time, n = 1, q = q }
    ignored(raider, "L_OPEN", open, "a raider can't open")
    ignored(raider, "L_ITEM", { s = sid, i = 1, l = TOKEN, c = 1, q = q }, "a raider can't change items")
    ignored(raider, "L_AWARD", { s = sid, i = 1, k = 1, c = key("Raider"), r = "rf-made-up-id", q = q }, "a raider can't award")
    ignored(raider, "L_VOTE", { s = sid, i = 1, c = key("Raider"), v = 1, q = q }, "a raider can't vote")
    ignored(raider, "L_ITEMSTATE", { s = sid, i = 1, o = "skip", q = q }, "a raider can't skip")
    ignored(raider, "L_CLOSE", { s = sid, q = q }, "a raider can't close")
    ignored(raider, "L_STATE", { s = sid, to = key("Officer"), i = 1, st = { o = "skip", q = q, by = key("Oldlead") } }, "a raider can't send state")
    local newlead = w.clients[2]
    w.assist = { Officer = true }
    ignored(newlead, "L_OPEN", open, "on the council, but no lead or assist")
    ignored(newlead, "L_AWARD", { s = sid, i = 1, k = 1, c = key("Raider"), r = "rf-made-up-id", q = q }, "no assist, no award")
    assertFalse(newlead.Loot.Award(sid, 1, 1, key("Raider"), "pass"))
    w.assist = { Newlead = true, Officer = true }
    open.x = 1
    ignored(old, "L_OPEN", open, "a test session from the wire")
    ignored(old, "L_AWARD", { s = sid, i = 1, k = 1, c = key("Raider"), r = "short", q = q }, "bad award id")
    ignored(old, "L_AWARD", { s = sid, i = 99, k = 1, c = key("Raider"), r = "rf-made-up-id", q = q }, "bad index")
    ignored(old, "L_ITEM", { s = sid, i = 4, l = "|cffff0000junk", c = 1, q = q }, "bad item string")
    ignored(old, "L_ITEM", { s = sid, i = 4, l = RING, c = 5000, q = q }, "absurd copies")
    ignored(old, "L_ITEMSTATE", { s = sid, i = 1, o = "exploded", q = q }, "unknown state")
    ignored(old, "L_CLOSE", { s = sid, q = q * 10 }, "a number from the future")
    ignored(raider, "L_ANS", { s = sid, i = 1, a = "give-me-it", q = q }, "unknown answer")
    ignored(raider, "L_ANS", { s = sid, i = 1.5, a = "pass", q = q }, "fractional index")

    w.group = { "Oldlead", "Newlead", "Officer" }
    ignored(raider, "L_ANS", { s = sid, i = 1, a = "pass", q = q }, "not in the group")
    w.group = { "Oldlead", "Newlead", "Raider", "Officer" }

    local secret = "secret-sender"
    officer.env.issecretvalue = function(v) return v == secret end
    officer.RF.Comms.ReceiveRaw("RF40", "RF1|a|1/1|L_CLOSE|" .. officer.RF.Comms.EncodePayload({ s = sid, q = q }), "RAID", secret)
    officer.env.issecretvalue = nil
    assertEqual(dump(officer.Loot.Get(sid)), before)

    -- An answer is the sender's, and the note is cleaned and capped.
    local long = "|cffff0000red|r |Hitem:1|h[Ring]|h " .. string.rep("\195\169", 100)
    sendRaw(w, raider, "L_ANS", { s = sid, i = 1, a = "pass", k = key("Officer"), n = long, w = { 99999 }, q = q }, officer)
    local S, s = officer.Loot.Session, officer.Loot.Get(sid)
    assertEqual(S.Answer(s, 1, key("Officer")), nil)
    local got = S.Answer(s, 1, key("Raider"))
    assertEqual(got.n, "red [Ring] " .. string.rep("\195\169", 49))
    assertEqual(got.w, nil, "absurd item level dropped")
    assertEqual(officer.Loot.CleanNote("a|b\nc"), "abc")
  end)

  test("6.2a loot: messages heard before the session are kept a short while only", function()
    local w, old, _, raider, officer = raid()
    local sid = old.Loot.Open({ b = 1, d = 15, items = { { l = RING } } })
    local openMsg = table.remove(w.bus, 1)
    w.bus = {}
    raider.Loot.Get(sid) -- the raider never heard it either
    hear(raider, openMsg)
    raider.Loot.Answer(sid, 1, "pass") -- no item yet
    local ans = { s = sid, i = 1, a = "pass", q = w.time * 1000 + 5 }
    sendRaw(w, raider, "L_ANS", ans, officer)
    w.clock = w.clock + 61
    hear(officer, openMsg)
    assertEqual(officer.Loot.Session.Answer(officer.Loot.Get(sid), 1, key("Raider")), nil, "too old")
  end)

  test("6.2a loot: /reload keeps the session, and a newcomer is caught up by one member only", function()
    local w, old, new, raider, officer = raid()
    local sid = openBoss(w, old)
    raider.Loot.Answer(sid, 1, "tmog", "hello")
    officer.Loot.Vote(sid, 1, key("Raider"), true)
    old.Loot.Award(sid, 1, 2, key("Raider"), "tmog")
    old.Loot.SetItemState(sid, 2, "again")
    old.Loot.SetItemState(sid, 2, "skip")
    old.Loot.HandOver(key("Officer"))
    deliver(w)

    local reloaded = client(w, "Raider", raider.env.RoomFortyDB, true)
    reloaded.Loot:OnEnable()
    assertEqual(dump(reloaded.Loot.Get(sid)), dump(raider.Loot.Get(sid)), "saved whole")
    w.clients[#w.clients] = nil

    w.group[#w.group + 1] = "Spare"
    w.log = {}
    local spare = client(w, "Spare") -- on the council, saved nothing
    advance(w, 20)
    assertEqual(dump(spare.Loot.Get(sid)), dump(old.Loot.Get(sid)))
    assertEqual(spare.Loot.LootLeader(), key("Officer"), "the hand-over came along")
    local senders, asks = {}, 0
    for _, m in ipairs(w.log) do
      if string.find(m.wire, "|L_STATE|", 1, true) then senders[m.from] = true end
      if string.find(m.wire, "|L_SYNC|", 1, true) then asks = asks + 1 end
    end
    assertEqual(asks, 1)
    assertTrue(senders.Newlead, "the lowest key answers")
    assertFalse(senders.Officer or senders.Oldlead, "the others stay quiet")
    spare.Loot.OnRosterUpdate()
    assertEqual(#w.bus, 0, "asks once")
  end)

  test("6.2a loot: a full boss through combat and throttling never overflows Comms", function()
    local w, old, _, raider, officer = raid()
    local drops = {}
    for i = 1, 8 do drops[i] = { l = "item:" .. (910000 + i) .. "::::::::80" } end
    for _, c in ipairs(w.clients) do c.RF.Comms.SetInEncounter(true) end
    local sid = old.Loot.Open({ b = 1, d = 15, items = drops })
    assertEqual(#w.bus, 0, "nothing goes out in combat")
    for _, c in ipairs(w.clients) do c.RF.Comms.SetInEncounter(false) end
    advance(w, 5)
    for _, c in ipairs(w.clients) do c.RF.Comms.SetInEncounter(true) end
    for round = 1, 30 do
      for i = 1, 8 do raider.Loot.Answer(sid, i, "tmog", "round " .. round) end
    end
    assertTrue(raider.RF.Comms.GetQueueLength() == 0, "waits outside Comms, one per item")
    w.log = {}
    for _, c in ipairs(w.clients) do c.RF.Comms.SetInEncounter(false) end
    advance(w, 5)
    local sent = 0
    for _, m in ipairs(w.log) do
      if m.from == "Raider" then sent = sent + 1 end
    end
    assertTrue(sent <= 16, "one answer per item, not thirty: " .. sent)
    assertEqual(officer.Loot.Session.Answer(officer.Loot.Get(sid), 8, key("Raider")).n, "round 30")

    -- A newcomer asks for a big session while the game throttles us.
    local s = old.Loot.Get(sid)
    for _, c in ipairs({ old, officer }) do
      local d = c.Loot.Get(sid)
      for i = 1, 8 do
        for n = 1, 30 do c.Loot.Session.ApplyAnswer(d, i, "p" .. n .. "-testrealm", "pass", string.rep("x", 60), { 600 }, s.open.q + n) end
      end
    end
    local newlead = w.clients[2]
    for i = 1, 8 do
      for n = 1, 30 do newlead.Loot.Session.ApplyAnswer(newlead.Loot.Get(sid), i, "p" .. n .. "-testrealm", "pass", string.rep("x", 60), { 600 }, s.open.q + n) end
    end
    w.group[#w.group + 1] = "Spare"
    local spare = client(w, "Spare")
    for _, c in ipairs(w.clients) do c.budget = 10 end
    advance(w, 200)
    assertEqual(dump(spare.Loot.Get(sid)), dump(newlead.Loot.Get(sid)), "every packet arrived")
    for _, c in ipairs(w.clients) do
      assertTrue(c.maxQueue <= c.RF.Comms.MAX_OUTBOUND_QUEUE, c.name .. " queue " .. c.maxQueue)
    end
  end)

  test("6.2a loot: old sessions are pruned, but never one with a trade still owed", function()
    local S = client(newWorld(), "Raider").Loot.Session
    local now, store = 1800000000, {}
    local function add(id, age, closed)
      store[id] = S.New(id, now - age)
      if closed then S.ApplyClose(store[id], 1, "a") end
    end
    add("stale", 8 * 86400, true)
    add("owed", 3 * 86400, true)
    store.owed.open = { q = 1, by = "holder" }
    S.ApplyAward(store.owed, 1, 1, "x", "pass", "rf-owed-1-1", 1, "a")
    add("oldopen", 3600)
    for i = 1, 45 do add("c" .. i, 1000 - i, true) end
    S.Prune(store, now)
    assertEqual(store.stale, nil)
    assertTrue(store.owed ~= nil)
    assertTrue(store.oldopen ~= nil, "closed ones go first")
    local n = 0
    for _ in pairs(store) do n = n + 1 end
    assertEqual(n, S.MAX_SESSIONS)
    assertEqual(store.c1, nil)
    assertTrue(store.c45 ~= nil)
  end)

  test("6.2a loot: a new winner gets a new ledger id, a changed answer keeps it", function()
    local w, old, new, raider = raid()
    local sid = openBoss(w, old)
    local function id(c) return c.Loot.Get(sid).items[1].awards[1].r end
    local function give(who, answer)
      assertTrue(old.Loot.Award(sid, 1, 1, key(who), answer))
      deliver(w)
      return id(raider)
    end
    local first = give("Raider", "tmog")
    assertEqual(give("Raider", "pass"), first, "same winner")
    assertTrue(old.Loot.Undo(sid, 1, 1))
    deliver(w)
    assertEqual(id(raider), first, "the undo names what it takes back")
    local second = give("Officer", "tmog")
    assertTrue(second ~= first)
    local third = give("Raider", "tmog")
    assertTrue(third ~= first and third ~= second)
    assertTrue(string.match(third, "^[%w_%-]+$") ~= nil and #third >= 8 and #third <= 61, third)

    -- Two leads at once: one winner and one id, whichever is heard first.
    assertTrue(old.Loot.Award(sid, 1, 2, key("Raider"), "tmog"))
    assertTrue(new.Loot.Award(sid, 1, 2, key("Officer"), "tmog"))
    local x, y = w.bus[1], w.bus[2]
    w.bus = {}
    hear(old, y); hear(new, x); hear(raider, y); hear(raider, x)
    local want = dump(raider.Loot.Get(sid).items[1].awards[2])
    assertEqual(dump(old.Loot.Get(sid).items[1].awards[2]), want)
    assertEqual(dump(new.Loot.Get(sid).items[1].awards[2]), want)
  end)

  local function without(w, c)
    for i, other in ipairs(w.clients) do
      if other == c then return table.remove(w.clients, i) end
    end
  end

  local function saved(c)
    local n = 0
    for _ in pairs(c.RF.Profile.GetDB().lootOutbox) do n = n + 1 end
    return n
  end

  --- A raider answers in combat, then /reloads before it can be sent.
  local function answeredInCombat()
    local w, old, _, raider = raid()
    local sid = openBoss(w, old)
    raider.RF.Comms.SetInEncounter(true)
    assertTrue(raider.Loot.Answer(sid, 1, "tmog"))
    assertEqual(saved(raider), 1)
    without(w, raider)
    return w, old, raider.env.RoomFortyDB, sid
  end

  local function heard(c, sid)
    return c.Loot.Session.Answer(c.Loot.Get(sid), 1, key("Raider"))
  end

  test("6.2a loot: an answer not yet sent survives /reload", function()
    local w, old, db, sid = answeredInCombat()
    local again = client(w, "Raider", db)
    advance(w, 3)
    assertEqual(heard(old, sid).a, "tmog")
    assertEqual(saved(again), 0, "gone once it has left")

    -- Still saved while it only sits in Comms' queue, which a /reload forgets.
    again.budget = 0
    again.Loot.Answer(sid, 1, "pass")
    assertEqual(again.RF.Comms.GetQueueLength(), 1)
    assertEqual(saved(again), 1)
    without(w, again)
    local third = client(w, "Raider", db)
    advance(w, 3)
    assertEqual(heard(old, sid).a, "pass")
    assertEqual(saved(third), 0)
  end)

  test("6.2a loot: the saved outbox waits for a group and drops what is stale", function()
    local w, old, db, sid = answeredInCombat()
    w.log = {}
    local function relog(change)
      local copy = {}
      for k, v in pairs(db) do copy[k] = v end
      copy.lootOutbox = {}
      for k, v in pairs(db.lootOutbox) do copy.lootOutbox[k] = v end
      copy.lootSessions = {}
      for k, v in pairs(db.lootSessions) do copy.lootSessions[k] = v end
      if change then change(copy) end
      return client(w, "Raider", copy)
    end
    local function answers()
      local n = 0
      for _, m in ipairs(w.log) do
        if string.find(m.wire, "|L_ANS|", 1, true) then n = n + 1 end
      end
      return n
    end

    local c = relog(function(d) d.lootSessions = {} end)
    advance(w, 3)
    assertEqual(answers(), 0, "its session is gone")
    assertEqual(saved(c), 0)
    without(w, c)

    local inRaid = w.group
    w.group = { "Oldlead", "Newlead", "Officer" }
    w.time = w.time + 25 * 3600
    c = relog()
    assertEqual(saved(c), 0, "over a day old at login")
    without(w, c)
    w.time = w.time - 25 * 3600

    c = relog() -- still fresh, but a day passes before the group does
    w.time = w.time + 25 * 3600
    w.group = inRaid
    c.Loot.OnRosterUpdate()
    advance(w, 3)
    assertEqual(answers(), 0, "over a day old when it could go")
    assertEqual(saved(c), 0)
    without(w, c)
    w.time = w.time - 25 * 3600

    local function join(client_)
      w.group = { "Oldlead", "Newlead", "Officer", "Raider" }
      client_.Loot.OnRosterUpdate()
      advance(w, 3)
    end
    w.group = { "Oldlead", "Newlead", "Officer" }
    c = relog()
    advance(w, 3)
    assertEqual(answers(), 0, "not in a group yet")
    c.Loot.Command("off")
    assertEqual(saved(c), 0, "switching off empties it")
    c.Loot.Command("on")
    join(c)
    assertEqual(answers(), 0, "and it does not fire later")
    without(w, c)

    w.group = { "Oldlead", "Newlead", "Officer" }
    c = relog()
    assertEqual(answers(), 0)
    join(c)
    assertEqual(answers(), 1)
    assertEqual(heard(old, sid).a, "tmog")
  end)

  test("6.2a loot: an alt on the same account does not send another character's answer", function()
    local w, old, db, sid = answeredInCombat()
    w.group[#w.group + 1] = "Spare"
    local alt = client(w, "Spare", db)
    advance(w, 10)
    assertEqual(old.Loot.Session.Answer(old.Loot.Get(sid), 1, key("Spare")), nil)
    assertEqual(heard(old, sid), nil)
    assertEqual(saved(alt), 1, "kept for its owner")
  end)

  test("6.2a loot: the saved outbox is bounded, and a test session never enters it", function()
    local w, _, _, raider, officer = raid()
    raider.Loot.Command("test")
    assertEqual(saved(raider), 0)
    local sid = openBoss(w, w.clients[1])
    officer.RF.Comms.SetInEncounter(true)
    for n = 1, 320 do officer.Loot.Session.ApplyVote(officer.Loot.Get(sid), 1, "v" .. n, "x", 0, 1) end
    for n = 1, 320 do assertTrue(officer.Loot.Vote(sid, 1, "c" .. n, true) or n > officer.Loot.Session.MAX_VOTES) end
    for n = 1, 8 do
      local other = openBoss(w, w.clients[1])
      for c = 1, 40 do officer.Loot.Vote(other, 1, "c" .. c, true) end
    end
    assertEqual(saved(officer), 300)
  end)

  test("6.2a loot: a raider who missed the open gets the session and can answer", function()
    local w, old, new, raider, officer = raid()
    w.group = { "Oldlead", "Newlead", "Officer" } -- disconnected
    without(w, raider)
    local sid = openBoss(w, old)
    officer.Loot.Vote(sid, 1, key("Officer"), true)
    deliver(w)
    w.group = { "Oldlead", "Newlead", "Raider", "Officer" }
    w.log = {}
    local back = client(w, "Raider")
    advance(w, 15)
    assertTrue(back.Loot.Get(sid) ~= nil, "caught up")
    local headers = 0
    for _, m in ipairs(w.log) do
      if m.from ~= "Newlead" and string.find(m.wire, "|L_STATE|", 1, true) then headers = headers + 1 end
    end
    assertEqual(headers, 0, "one council member answers")
    assertTrue(back.Loot.Answer(sid, 1, "tmog"))
    advance(w, 2)
    for _, c in ipairs({ old, new, officer, back }) do
      assertEqual(heard(c, sid).a, "tmog", c.name)
    end
    w.log = {}
    back.Loot.OnRosterUpdate()
    assertEqual(#w.bus, 0, "asks once per join")

    -- Asking over and over gets one answer per 20 s.
    local function replies(wait)
      w.log = {}
      sendRaw(w, back, "L_SYNC", {}, new)
      advance(w, wait)
      local n = 0
      for _, m in ipairs(w.log) do
        if m.from == "Newlead" and string.find(m.wire, "|L_STATE|", 1, true) then n = n + 1 end
      end
      return n
    end
    w.clock = w.clock + 30
    assertTrue(replies(5) > 0)
    assertEqual(replies(5), 0)
    w.clock = w.clock + 20
    assertTrue(replies(5) > 0)
  end)

  test("6.2a loot: a hand-over ends on leaving, at a solo login or after 12 hours, not on /reload", function()
    local w, old, new, raider, officer = raid()
    local function handTo()
      assertTrue(old.Loot.HandOver(key("Officer")))
      deliver(w)
    end
    handTo()
    without(w, raider)
    raider = client(w, "Raider", raider.env.RoomFortyDB)
    assertEqual(raider.Loot.LootLeader(), key("Officer"), "/reload keeps it")

    w.time = w.time + 12 * 3600 + 5
    for _, c in ipairs({ old, new, raider, officer }) do
      assertEqual(c.Loot.LootLeader(), key("Oldlead"), "12 hours on: " .. c.name)
    end
    local ld = { c = key("Officer"), q = (w.time - 13 * 3600) * 1000, by = key("Oldlead") }
    raider.RF.Profile.GetDB().lootLead = nil
    sendRaw(w, new, "L_STATE", { to = key("Raider"), ld = ld }, raider)
    assertEqual(raider.RF.Profile.GetDB().lootLead, nil, "an old one is not taken back in")

    -- Leaving the group, and coming back to a raid where it still stands.
    handTo()
    w.group = { "Oldlead", "Newlead", "Officer" }
    raider.Loot.OnRosterUpdate()
    assertEqual(raider.RF.Profile.GetDB().lootLead, nil)
    w.group = { "Oldlead", "Newlead", "Raider", "Officer" }
    raider.Loot.OnRosterUpdate()
    advance(w, 15)
    assertEqual(raider.Loot.LootLeader(), key("Officer"), "learned again")

    -- Logging in outside a group.
    without(w, raider)
    local db = raider.env.RoomFortyDB
    w.group = { "Oldlead", "Newlead", "Officer" }
    client(w, "Raider", db)
    assertEqual(db.lootLead, nil)
  end)

  test("6.2a loot: a test session is not sent even in a raid", function()
    local w, old = raid()
    old.Loot.Command("test")
    old.Loot.Command("test award 1 1 testmage")
    old.Loot.Command("test again 2")
    old.Loot.Command("test end")
    local sid = next(old.Loot.Sessions())
    assertEqual(old.Loot.Session.Winner(old.Loot.Get(sid), 1, 1), "testmage-nowhere")
    assertTrue(old.Loot.Get(sid).closed ~= nil)
    assertEqual(#w.log, 0)
  end)

  test("6.2a loot: /tk loot test runs alone, survives /reload, and never leaves the machine", function()
    local w = newWorld()
    w.group = { "Raider" }
    local c = client(w, "Raider", nil, true)
    local function said(text)
      for _, line in ipairs(c.chat) do
        if string.find(line, text, 1, true) then return true end
      end
      return false
    end
    c.Loot.Command("")
    assertTrue(said("Loot council is OFF"))
    assertTrue(said("You are not on the loot council."))
    c.RF.FireCallback("LOOT_CMD", "test")
    assertTrue(said("Test Band (ring) x2"))
    assertTrue(said("Test Token (tier) x1"))
    assertTrue(said("Testpriest: Major Upgrade (replaces a weak ring)"))
    c.Loot.Command("test award 1 1 testmage")
    c.Loot.Command("test award 1 2 Testpriest")
    assertTrue(said("copy 1: Testmage"))
    assertTrue(said("copy 2: Testpriest"))

    c = client(w, "Raider", c.env.RoomFortyDB, true)
    c.Loot.Command("test show")
    assertTrue(said("copy 2: Testpriest"), "still there after /reload")
    c.chat = {}
    c.Loot.Command("test undo 1 2")
    assertTrue(said("copy 2: not awarded"))
    c.Loot.Command("test again 2")
    assertTrue(said("Test Token (tier) x1, again"))
    c.Loot.Command("test skip 1")
    assertTrue(said("x2, skip"))
    c.Loot.Command("test award 1 1 nobody")
    assertTrue(said("Nothing changed."))
    c.Loot.Command("test end")
    assertTrue(said("(ended)"))
    assertEqual(#w.log, 0, "never sent")
    assertEqual(#c.RF.Profile.GetDB().lootAwards, 0, "never in the ledger")
    c.Loot.Command("test")
    local n = 0
    for _ in pairs(c.Loot.Sessions()) do n = n + 1 end
    assertEqual(n, 1, "one test session at a time")
  end)

  --- How many messages of `kind` `from` has sent since the log was emptied.
  local function sentBy(w, from, kind)
    local n = 0
    for _, m in ipairs(w.log) do
      if m.from == from and string.find(m.wire, "|" .. kind .. "|", 1, true) then n = n + 1 end
    end
    return n
  end

  test("6.2a loot: a reset to the guild default switches it off and on, once", function()
    local w, old, _, _, officer = raid()
    local registered = 0
    local register = officer.RF.Comms.RegisterHandler
    officer.RF.Comms.RegisterHandler = function(...)
      registered = registered + 1
      register(...)
    end
    officer.RF.Comms.SetInEncounter(true)
    local first = openBoss(w, old)
    officer.Loot.Vote(first, 1, key("Officer"), true)
    officer.RF.Profile.DEFAULTS["modules.Loot.enabled"] = false
    officer.RF.Profile.ResetToGuildDefault("modules.Loot.enabled")
    assertFalse(officer.Loot.IsEnabled())
    assertEqual(saved(officer), 0, "nothing left to fire later")
    officer.RF.Comms.SetInEncounter(false)
    w.log = {}
    local sid = openBoss(w, old)
    officer.Loot.OnRosterUpdate()
    advance(w, 5)
    assertEqual(officer.Loot.Get(sid), nil, "handlers are gone")
    assertEqual(sentBy(w, "Officer", "L_SYNC") + sentBy(w, "Officer", "L_VOTE"), 0)

    -- The setting alone switches it on, and later callbacks change nothing.
    officer.RF.Profile.SetOverride("modules.Loot.enabled", true)
    officer.RF.SetModuleEnabled("Loot", true)
    officer.RF.FireCallback("PROFILE_CHANGED", "Default")
    advance(w, 5)
    assertEqual(registered, 12, "each kind registered once")
    assertEqual(sentBy(w, "Officer", "L_SYNC"), 1)
  end)

  --- A raid with one boss open, and the raider's L_SYNC heard by `who` only.
  local function asked(who)
    local w, old, new, raider, officer = raid()
    openBoss(w, old)
    local c = who == "Oldlead" and old or new
    local function ask() sendRaw(w, raider, "L_SYNC", {}, c) end
    w.log = {}
    return w, c, ask, raider, officer
  end

  local function move(w, c, group)
    w.group = group
    c.Loot.OnRosterUpdate()
  end
  local EVERYONE = { "Oldlead", "Newlead", "Raider", "Officer" }

  test("6.2a loot: two awards from the same thousandth by two writers are not the same session", function()
    local w, old, new, raider, officer = raid()
    local sid = openBoss(w, old)
    local q = old.Loot.Get(sid).open.q + 1
    local function hold(c, by) c.Loot.Session.ApplyAward(c.Loot.Get(sid), 1, 1, key("Raider"), "tmog", "rf-" .. by, q, key(by)) end
    hold(new, "Newlead")
    hold(officer, "Officer")
    hold(old, "Officer")
    w.group = { "Newlead", "Raider", "Officer" }
    w.leader = "Newlead"
    sendRaw(w, raider, "L_SYNC", {}, new)
    sendRaw(w, raider, "L_SYNC", {}, officer)
    w.log = {}
    advance(w, 15)
    assertTrue(sentBy(w, "Newlead", "L_STATE") > 0)
    assertTrue(sentBy(w, "Officer", "L_STATE") > 0, "they hold another award, so they answer too")
  end)

  test("6.2a loot: catch-up still waiting when we leave never reaches the next group", function()
    local w, new, ask = asked("Newlead")
    new.RF.Comms.SetInEncounter(true)
    ask()
    advance(w, 3) -- the reply is in our outbox, held by the lockdown
    move(w, new, { "Oldlead", "Raider", "Officer" })
    move(w, new, { "Newlead", "Spare" })
    new.RF.Comms.SetInEncounter(false)
    advance(w, 10)
    assertEqual(sentBy(w, "Newlead", "L_STATE"), 0)
  end)

  test("6.2a loot: a catch-up packet in flight when we leave is not sent again", function()
    local w, new, ask = asked("Newlead")
    local send = new.env.C_ChatInfo.SendAddonMessage
    new.env.C_ChatInfo.SendAddonMessage = function() return 3 end -- throttled
    ask()
    advance(w, 1)
    assertEqual(new.RF.Comms.GetQueueLength(), 1, "one handed to Comms")
    move(w, new, { "Oldlead", "Raider", "Officer" })
    new.env.C_ChatInfo.SendAddonMessage = function() return 5 end -- not in a group
    advance(w, 3)
    assertEqual(new.RF.Comms.GetQueueLength(), 0, "Comms gave up on it")
    new.env.C_ChatInfo.SendAddonMessage = send
    move(w, new, EVERYONE)
    advance(w, 10)
    assertEqual(sentBy(w, "Newlead", "L_STATE"), 0)
  end)

  test("6.2a loot: nothing is sent to an asker who has left", function()
    local w, _, ask = asked("Newlead")
    ask()
    w.group = { "Oldlead", "Newlead", "Officer" }
    advance(w, 10)
    assertEqual(sentBy(w, "Newlead", "L_STATE"), 0)
  end)

  test("6.2a loot: a reply timer from the last group does not hurry a new request", function()
    local w, old, ask = asked("Oldlead")
    ask() -- third in line: waits 7 s
    advance(w, 4)
    move(w, old, { "Newlead", "Raider", "Officer" })
    move(w, old, EVERYONE)
    ask()
    advance(w, 4)
    assertEqual(sentBy(w, "Oldlead", "L_STATE"), 0, "the old timer is void")
    advance(w, 5)
    assertTrue(sentBy(w, "Oldlead", "L_STATE") > 0, "and the new request is answered")
  end)

  test("6.2a loot: a hand-over in L_STATE waits for names to load", function()
    local w, _, new, raider = raid()
    local unitName = raider.env.UnitName
    raider.env.UnitName = function(unit)
      local name = unitName(unit)
      if name == "Officer" then return nil end
      return name
    end
    -- Passed on by someone who is not the loot leader now.
    local ld = { c = key("Officer"), q = w.time * 1000, by = key("Newlead") }
    sendRaw(w, new, "L_STATE", { to = key("Raider"), ld = ld }, raider)
    raider.env.UnitName = unitName
    assertEqual(raider.Loot.LootLeader(), key("Oldlead"))
    raider.Loot.OnRosterUpdate()
    assertEqual(raider.Loot.LootLeader(), key("Officer"))
  end)

  test("6.2a loot: at one stamp an ended hand-over beats an active one, in either order", function()
    local w, _, new, raider, officer = raid()
    local q, by = w.time * 1000, key("Oldlead")
    local function hearLd(c, target)
      sendRaw(w, new, "L_STATE", { to = key(c.name), ld = { c = target, q = q, by = by } }, c)
    end
    hearLd(raider, key("Officer"))
    assertEqual(raider.Loot.LootLeader(), key("Officer"))
    hearLd(raider, nil)
    assertEqual(raider.Loot.LootLeader(), key("Oldlead"), "ended after active")
    hearLd(officer, nil)
    hearLd(officer, key("Officer"))
    assertEqual(officer.Loot.LootLeader(), key("Oldlead"), "active after ended")
  end)

  test("6.2a loot: a member who missed the end of a hand-over does not spread it", function()
    local w, old, new, raider, officer = raid()
    assertTrue(old.Loot.HandOver(key("Officer")))
    deliver(w)
    w.assist.Officer = nil
    for _, c in ipairs({ old, officer }) do c.Loot.OnRosterUpdate() end
    w.assist.Officer = true
    assertEqual(new.Loot.LootLeader(), key("Officer"), "Newlead never saw the demotion")
    without(w, raider)
    local back = client(w, "Raider")
    advance(w, 20)
    for _, c in ipairs({ old, new, officer, back }) do
      assertEqual(c.Loot.LootLeader(), key("Oldlead"), c.name)
    end
  end)

  test("6.2a loot: a hand-over that ended before it was sent stays unsent", function()
    local w, old, new, _, officer = raid()
    old.RF.Comms.IsLockedDown = function() return true end
    assertTrue(old.Loot.HandOver(key("Officer")))
    deliver(w)
    w.assist.Officer = nil
    old.Loot.OnRosterUpdate()
    w.assist.Officer = true
    old.RF.Comms.IsLockedDown = function() return false end
    advance(w, 20)
    for _, c in ipairs({ old, new, officer }) do
      assertEqual(c.Loot.LootLeader(), key("Oldlead"), c.name)
    end
  end)

  test("6.2a loot: an older hand-over never silences a member who knows a newer one", function()
    local w, old, new, raider, officer = raid()
    assertTrue(old.Loot.HandOver(key("Officer")))
    deliver(w)
    -- Officer hands on to Newlead in combat; Newlead loses assist before it is sent.
    officer.RF.Comms.SetInEncounter(true)
    assertTrue(officer.Loot.HandOver(key("Newlead")))
    w.assist.Newlead = nil
    for _, c in ipairs({ old, new, raider, officer }) do c.Loot.OnRosterUpdate() end
    officer.RF.Comms.SetInEncounter(false)
    advance(w, 5)
    w.group[#w.group + 1] = "Spare"
    local spare = client(w, "Spare")
    for _, c in ipairs({ old, new, raider, officer }) do c.Loot.OnRosterUpdate() end
    advance(w, 30)
    for _, c in ipairs({ old, new, officer, spare }) do
      assertEqual(c.Loot.LootLeader(), key("Oldlead"), c.name)
    end
  end)

  test("6.2a loot: a hand-over kept for names to load ends if its target lost assist meanwhile", function()
    local w, _, new, raider = raid()
    local unitName = raider.env.UnitName
    raider.env.UnitName = function(unit)
      local name = unitName(unit)
      if name == "Officer" then return nil end
      return name
    end
    sendRaw(w, new, "L_STATE", { to = key("Raider"), ld = { c = key("Officer"), q = w.time * 1000, by = key("Oldlead") } }, raider)
    raider.env.UnitName = unitName
    w.assist.Officer = nil
    raider.Loot.OnRosterUpdate()
    w.assist.Officer = true
    raider.Loot.OnRosterUpdate()
    assertEqual(raider.Loot.LootLeader(), key("Oldlead"), "it ended while we couldn't see them")
  end)

  test("6.2a loot: a member with an older council list doesn't end a hand-over for the others", function()
    local w, old, new, raider, officer = raid()
    w.group[5], w.assist.Spare = "Spare", true
    local spare = client(w, "Spare")
    advance(w, 30)
    new.env.RoomForty_Data.loot.setup.council = { key("Newlead"), key("Officer"), key("Oldlead") }
    assertTrue(old.Loot.HandOver(key("Spare")))
    advance(w, 70) -- Newlead gives up on it
    local function regroup(...)
      w.group = { ... }
      for _, c in ipairs(w.clients) do c.Loot.OnRosterUpdate() end
      advance(w, 30)
    end
    for _ = 1, 2 do -- the first newcomer tells Newlead, the second asks Newlead
      without(w, raider)
      regroup("Oldlead", "Newlead", "Officer", "Spare")
      w.group[5] = "Raider"
      raider = client(w, "Raider")
      regroup("Oldlead", "Newlead", "Officer", "Spare", "Raider")
    end
    for _, c in ipairs({ old, officer, spare, raider }) do
      assertEqual(c.Loot.LootLeader(), key("Spare"), c.name)
    end
  end)

  test("6.2a loot: a hand-over that arrives before its target's promotion waits for it", function()
    local w, old, new, raider = raid()
    w.assist.Officer = nil
    raider.Loot.OnRosterUpdate()
    sendRaw(w, old, "L_LEAD", { c = key("Officer"), q = w.time * 1000 }, raider)
    w.assist.Officer = true
    raider.Loot.OnRosterUpdate()
    assertEqual(raider.Loot.LootLeader(), key("Officer"))
  end)

  test("6.2a loot: someone who drops out and is back at once is still caught up", function()
    local w, old = raid()
    local sid = openBoss(w, old)
    w.group[#w.group + 1] = "Spare"
    for _, c in ipairs(w.clients) do c.Loot.OnRosterUpdate() end
    local spare = client(w, "Spare")
    deliver(w) -- asked
    table.remove(w.group)
    for _, c in ipairs(w.clients) do c.Loot.OnRosterUpdate() end
    advance(w, 12) -- every reply finds them gone
    w.group[#w.group + 1] = "Spare"
    for _, c in ipairs(w.clients) do c.Loot.OnRosterUpdate() end
    advance(w, 12)
    assertTrue(spare.Loot.Get(sid) ~= nil)
  end)

  test("6.2a loot: an answer in flight when we leave arrives after we are back", function()
    local w, old, _, raider = raid()
    local sid = openBoss(w, old)
    local send = raider.env.C_ChatInfo.SendAddonMessage
    raider.env.C_ChatInfo.SendAddonMessage = function() return 3 end -- throttled
    assertTrue(raider.Loot.Answer(sid, 1, "tmog"))
    advance(w, 1)
    w.group = { "Oldlead", "Newlead", "Officer" }
    raider.Loot.OnRosterUpdate()
    advance(w, 10)
    raider.env.C_ChatInfo.SendAddonMessage = send
    w.group = { "Oldlead", "Newlead", "Raider", "Officer" }
    raider.Loot.OnRosterUpdate()
    advance(w, 10)
    local a = old.Loot.Session.Answer(old.Loot.Get(sid), 1, key("Raider"))
    assertTrue(a ~= nil and a.a == "tmog")
  end)

  test("6.2a loot: an empty roster behind a loading screen ends no hand-over", function()
    local w, old, _, raider = raid()
    assertTrue(old.Loot.HandOver(key("Officer")))
    deliver(w)
    local count, inGroup = raider.env.GetNumGroupMembers, raider.env.IsInGroup
    raider.env.GetNumGroupMembers = function() return 0 end
    raider.env.IsInGroup = function() return true end
    raider.Loot.OnRosterUpdate()
    raider.env.GetNumGroupMembers, raider.env.IsInGroup = count, inGroup
    raider.Loot.OnRosterUpdate()
    assertEqual(raider.Loot.LootLeader(), key("Officer"))
  end)

  test("6.2a loot: the test session is announced once it is fully seeded", function()
    local w = newWorld()
    w.group = { "Raider" }
    local c = client(w, "Raider", nil, true)
    local seeded = 0
    c.RF.RegisterCallback("LOOT_CHANGED", {}, function(_, sid)
      local s = c.Loot.Get(sid)
      local S = c.Loot.Session
      if s.items[2] and s.items[2].token and #S.Answered(s, 1) == 3 and #S.Answered(s, 2) == 3 then
        seeded = seeded + 1
      end
    end)
    c.Loot.Command("test")
    assertEqual(seeded, 1)
  end)
end)()

assert(loadfile("tools/addon/test_audit_core.lua"))({
  test = test, assertEqual = assertEqual, assertTrue = assertTrue, assertFalse = assertFalse,
  world = lootWorld, mocked = function(tests) return runMockedWoWTests(tests, true) end,
})

assert(loadfile("tools/addon/test_settings_window.lua"))({
  test = test, assertEqual = assertEqual, assertTrue = assertTrue, assertFalse = assertFalse,
  mocked = function(tests) return runMockedWoWTests(tests, true) end,
})

-- 6.2b to 6.2d: each part's tests are in a file of their own.
for _, part in ipairs({ "items", "rolls", "popup", "council", "trades", "check" }) do
  assert(loadfile("tools/addon/test_loot_" .. part .. ".lua"))({
    test = test, assertEqual = assertEqual, assertTrue = assertTrue, assertFalse = assertFalse,
    world = lootWorld, mocked = function(tests) return runMockedWoWTests(tests, true) end,
  })
end

assert(loadfile("tools/addon/test_sounds.lua"))({
  test = test, assertEqual = assertEqual, assertTrue = assertTrue, assertFalse = assertFalse,
  fight = fightGame, fightPlan = fightPlan,
})

assert(loadfile("tools/addon/test_audit_reminders.lua"))({
  test = test, assertEqual = assertEqual, assertTrue = assertTrue, assertFalse = assertFalse,
  fight = fightGame, fightPlan = fightPlan, mocked = function(tests) return runMockedWoWTests(tests, true) end,
})

assert(loadfile("tools/addon/test_timer_log.lua"))({
  test = test, assertEqual = assertEqual, assertTrue = assertTrue, assertFalse = assertFalse, fight = fightGame,
})

assert(loadfile("tools/addon/test_bossmod_jobs.lua"))({
  test = test, assertEqual = assertEqual, assertTrue = assertTrue, assertFalse = assertFalse,
})

print(string.format("\nLua 5.1 Results: %d passed, %d failed", passed, failed))
if failed > 0 then
  os.exit(1)
end
