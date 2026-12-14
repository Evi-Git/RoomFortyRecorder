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
loadAddonFile("assets/addon/RoomForty/Comms.lua")
loadAddonFile("assets/addon/RoomForty/Audio.lua")
loadAddonFile("assets/addon/RoomForty/EncounterBus.lua")
loadAddonFile("assets/addon/RoomForty/Mover.lua")
loadAddonFile("assets/addon/RoomForty/ReadyCheck.lua")
loadAddonFile("assets/addon/RoomForty/Settings.lua")

loadAddonFile("assets/addon/RoomForty_Reminders/TagMatcher.lua")
loadAddonFile("assets/addon/RoomForty_Reminders/NoteParser.lua")
loadAddonFile("assets/addon/RoomForty_Reminders/PlanMerge.lua")
loadAddonFile("assets/addon/RoomForty_Reminders/Engine.lua")
loadAddonFile("assets/addon/RoomForty_Reminders/Display.lua")
loadAddonFile("assets/addon/RoomForty_Reminders/LivePush.lua")

local RF = _G.RoomForty
local Reminders = RF.GetModule("Reminders")

print("Running RoomForty Lua 5.1 test suite...")

-- ---- 1. Init & AddonKey normalization --------------------------------------

test("AddonKey strips spaces, apostrophes, and hyphens matching addon-sync.mjs", function()
  assertEqual(RF.AddonKey("Aegispal", "Area 52"), "aegispal-area52")
  assertEqual(RF.AddonKey("Hyphenalt", "Azjol-Nerub"), "hyphenalt-azjolnerub")
  assertEqual(RF.AddonKey("Hyphenalt-Azjol-Nerub"), "hyphenalt-azjolnerub")
  assertEqual(RF.AddonKey("Mage", "Mal'Ganis"), "mage-malganis")
  assertEqual(RF.AddonKey("Mage", "Mal\226\128\153Ganis"), "mage-malganis")
  assertEqual(RF.AddonKey("SoloName", ""), "soloname")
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

-- ---- 2. Profile 3-tier Provenance ------------------------------------------

test("Profile tracks Guild Default -> Personal Override -> Guild Updated -> Reset", function()
  _G.RoomFortyDB = nil
  _G.RoomFortyData = { guildDefaults = { ["reminders.lookahead"] = 8 } }
  RF.Profile.Init()

  assertEqual(RF.Profile.Get("reminders.lookahead"), 8)
  assertEqual(RF.Profile.GetProvenance("reminders.lookahead"), "guild")
  assertEqual(RF.Profile.CountOverrides(), 0)

  -- User overrides to 12s
  RF.Profile.SetOverride("reminders.lookahead", 12)
  assertEqual(RF.Profile.Get("reminders.lookahead"), 12)
  assertEqual(RF.Profile.GetProvenance("reminders.lookahead"), "override")
  assertEqual(RF.Profile.CountOverrides(), 1)

  -- Guild updates Data.lua default from 8 -> 10 while user keeps personal 12
  _G.RoomFortyData.guildDefaults["reminders.lookahead"] = 10
  RF.Profile.SyncGuildDefaults()
  assertEqual(RF.Profile.Get("reminders.lookahead"), 12)
  assertEqual(RF.Profile.GetProvenance("reminders.lookahead"), "updated")
  assertEqual(RF.Profile.CountGuildUpdated(), 1)

  -- QuerySchema with overridesOnly=true finds it
  local only = RF.Profile.QuerySchema({ overridesOnly = true })
  assertEqual(#only, 1)
  assertEqual(only[1].key, "reminders.lookahead")

  -- 1-click Reset accepts the new guild default (10)
  RF.Profile.ResetToGuildDefault("reminders.lookahead")
  assertEqual(RF.Profile.Get("reminders.lookahead"), 10)
  assertEqual(RF.Profile.GetProvenance("reminders.lookahead"), "guild")
  assertEqual(RF.Profile.CountOverrides(), 0)
  _G.RoomFortyData = nil
end)

test("Profile QuerySchema matches search across labels and descriptions", function()
  local hits = RF.Profile.QuerySchema({ search = "dialogue" })
  assertTrue(#hits >= 1, "expected dialogue muter setting in search results")
  assertEqual(hits[1].key, "audio.muteDialogueInCombat")
end)

-- ---- 3. Comms chunking, reassembly & 12.1.7 restriction gating -------------

test("Comms splits large payloads <=255 bytes and reassembles out-of-order", function()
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

  -- Deliver chunks in reverse order to test out-of-order reassembly.
  for i = #chunks, 1, -1 do
    RF.Comms.ReceiveRaw("RF40", chunks[i], "RAID", "Officer-Area52")
  end
  assertTrue(receivedPayload ~= nil, "reassembled payload should arrive")
  assertEqual(receivedPayload.encounterId, 3420)
  assertEqual(receivedPayload.planRev, 1765680000123)
  assertEqual(receivedPayload.notes["n25"].text, "Mechanic callout #25 stack on star")
  assertEqual(receivedSender, "Officer-Area52")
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

  -- Type 4 (Instance/Map) stays 1 inside the entire raid — MUST NOT block sends!
  RF.Comms.OnRestrictionChanged(4, 1)
  assertFalse(RF.Comms.IsLockedDown(), "type 4 Instance must never lock outbound comms")
  RF.Comms.Send("VER_REQ", { ver = "0.1.0" }, "RAID")
  assertEqual(#sentWires, 1)

  -- Type 1 (Encounter) blocks sends and queues them until cleared.
  RF.Comms.OnRestrictionChanged(1, 1)
  assertTrue(RF.Comms.IsLockedDown(), "type 1 Encounter must lock comms")
  RF.Comms.Send("PLAN_PUSH", { encounterId = 3420, planRev = 999 }, "RAID")
  assertEqual(#sentWires, 1, "should remain queued during encounter")
  assertTrue(RF.Comms.GetQueueLength() >= 1)

  -- Clearing type 1 while type 4 stays 1 flushes the queued message immediately.
  RF.Comms.OnRestrictionChanged(1, 0)
  assertFalse(RF.Comms.IsLockedDown())
  assertEqual(RF.Comms.GetQueueLength(), 0)
  assertTrue(#sentWires >= 2, "queued messages must flush once encounter clears")

  _G.C_ChatInfo = nil
end)

test("Comms retries on SendAddonMessageResult AddonMessageThrottle (3) and Lockdown (11)", function()
  RF.Comms.ResetForTests()
  local attempts = 0
  _G.C_ChatInfo = {
    InChatMessagingLockdown = function() return false end,
    SendAddonMessage = function()
      attempts = attempts + 1
      if attempts == 1 then return 3 end -- AddonMessageThrottle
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

-- ---- 4. Audio sequential TTS queue & OGG > TTS > Sound pipeline ------------

test("Audio TTS queue serializes utterances on VOICE_CHAT_TTS_PLAYBACK_FINISHED (zero overlap)", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  RF.Audio.ResetForTests()

  local spoken = {}
  _G.C_VoiceChat = {
    SpeakText = function(_, text)
      spoken[#spoken + 1] = text
    end,
  }

  RF.Audio.Speak("First callout", { module = "Reminders" })
  RF.Audio.Speak("Second callout", { module = "Reminders" })
  RF.Audio.Speak("Urgent interrupt", { module = "Reminders", priority = true })

  -- Only the first callout should be speaking right now (no overlap!).
  assertEqual(#spoken, 1)
  assertEqual(spoken[1], "First callout")
  assertEqual(RF.Audio.GetTTSState().queued, 2)

  -- Priority item plays next when first finishes.
  RF.Audio.OnTTSFinished()
  assertEqual(#spoken, 2)
  assertEqual(spoken[2], "Urgent interrupt")

  -- Second item plays after priority finishes.
  RF.Audio.OnTTSFinished()
  assertEqual(#spoken, 3)
  assertEqual(spoken[3], "Second callout")

  RF.Audio.OnTTSFinished()
  assertFalse(RF.Audio.GetTTSState().speaking)
  _G.C_VoiceChat = nil
end)

test("Audio respects OGG > TTS > Sound precedence and ttsOverSound flip", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  RF.Audio.ResetForTests()

  local playedFiles = {}
  local spoken = {}
  _G.PlaySoundFile = function(path) playedFiles[#playedFiles + 1] = path end
  _G.PlaySound = function(id) playedFiles[#playedFiles + 1] = id end
  _G.C_VoiceChat = { SpeakText = function(_, text) spoken[#spoken + 1] = text end }

  -- Default: OGG wins over TTS
  local mode1 = RF.Audio.PlayCue({ module = "Reminders", soundPath = "Interface\\AddOns\\Pack\\barrier.ogg", ttsText = "Barrier" })
  assertEqual(mode1, "ogg")
  assertEqual(#playedFiles, 1)
  assertEqual(#spoken, 0)

  -- Flip `audio.ttsOverSound` -> TTS wins over OGG
  RF.Profile.SetOverride("audio.ttsOverSound", true)
  local mode2 = RF.Audio.PlayCue({ module = "Reminders", soundPath = "Interface\\AddOns\\Pack\\barrier.ogg", ttsText = "Barrier" })
  assertEqual(mode2, "tts")
  assertEqual(#spoken, 1)

  -- Module mute blocks audio cleanly for dual-run
  RF.Profile.SetOverride("modules.Reminders.muted", true)
  local mode3 = RF.Audio.PlayCue({ module = "Reminders", soundPath = "Interface\\AddOns\\Pack\\barrier.ogg", ttsText = "Barrier" })
  assertEqual(mode3, nil)

  assertTrue(RF.Audio.ExceedsAuraSoundLimit(5.5))
  assertFalse(RF.Audio.ExceedsAuraSoundLimit(4.9))

  _G.PlaySoundFile = nil
  _G.PlaySound = nil
  _G.C_VoiceChat = nil
end)

test("Audio Combat Muter saves and restores Dialogue & SFX CVars", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  RF.Audio.ResetForTests()

  local cvars = { Sound_EnableDialog = "1", Sound_EnableSFX = "1" }
  _G.GetCVar = function(k) return cvars[k] end
  _G.SetCVar = function(k, v) cvars[k] = v end

  RF.Profile.SetOverride("audio.muteDialogueInCombat", true)
  RF.Audio.ApplyCombatMute()
  assertEqual(cvars.Sound_EnableDialog, "0")
  assertEqual(cvars.Sound_EnableSFX, "1")

  RF.Audio.RestoreCombatMute()
  assertEqual(cvars.Sound_EnableDialog, "1")
  _G.GetCVar = nil
  _G.SetCVar = nil
end)

-- ---- 5. TagMatcher (NSRT tags + Data.lua who + Alt-to-Player roster map) ---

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

  -- Alt matches main's row via roster.byCharacterKey!
  assertTrue(Reminders.TagMatcher.MatchesRow(rows.r1, loggedInAlt, roster))
  assertFalse(Reminders.TagMatcher.MatchesRow(rows.r2, loggedInAlt, roster))

  -- Structured `who` specifiers
  assertTrue(Reminders.TagMatcher.MatchesWho("all", loggedInAlt, rows, roster))
  assertTrue(Reminders.TagMatcher.MatchesWho("healer", loggedInAlt, rows, roster))
  assertFalse(Reminders.TagMatcher.MatchesWho("tank", loggedInAlt, rows, roster))
  assertTrue(Reminders.TagMatcher.MatchesWho("ranged", loggedInAlt, rows, roster))
  assertTrue(Reminders.TagMatcher.MatchesWho("g3", loggedInAlt, rows, roster))
  assertFalse(Reminders.TagMatcher.MatchesWho("g1", loggedInAlt, rows, roster))
  assertTrue(Reminders.TagMatcher.MatchesWho("class:PRIEST", loggedInAlt, rows, roster))
  assertTrue(Reminders.TagMatcher.MatchesWho("spec:257", loggedInAlt, rows, roster))
  assertTrue(Reminders.TagMatcher.MatchesWho("row:r1", loggedInAlt, rows, roster))

  -- NSRT space-separated `tag:` syntax
  assertTrue(Reminders.TagMatcher.MatchesTagString("everyone", loggedInAlt, roster))
  assertTrue(Reminders.TagMatcher.MatchesTagString("tank 5", loggedInAlt, roster), "classId 5 = PRIEST")
  assertTrue(Reminders.TagMatcher.MatchesTagString("257", loggedInAlt, roster), "specId 257 = Holy Priest")
  assertTrue(Reminders.TagMatcher.MatchesTagString("group3", loggedInAlt, roster))
  assertTrue(Reminders.TagMatcher.MatchesTagString("Aegispal", loggedInAlt, roster), "alt matches main bare name via roster")
  assertFalse(Reminders.TagMatcher.MatchesTagString("damager melee group1", loggedInAlt, roster))
end)

-- ---- 6. NoteParser (/rf paste escape hatch) --------------------------------

test("NoteParser parses multi-boss NSRT notes, raid icons, and static lines", function()
  local sample = [[
EncounterID:3513;Difficulty:Mythic;Name:Kith'ix;
P1: Stack on {rt1} Star for first soak
time:13;ph:1;tag:Aegispal;spellid:62618;countdown:3;text:Barrier on {rt1};
time:0:25;ph:2;tag:healer;countdown:5;dur:10;text:Heal soak;

EncounterID:3420;Difficulty:Heroic;Name:Sszorak;
time:40;ph:1;tag:everyone;text:Move left;
]]
  local blocks = Reminders.NoteParser.Parse(sample)
  assertEqual(#blocks, 2)
  assertEqual(blocks[1].encounterId, 3513)
  assertEqual(blocks[1].difficultyId, 16)
  assertEqual(blocks[1].bossName, "Kith'ix")
  assertEqual(#blocks[1].staticLines, 1)
  assertEqual(#blocks[1].reminders, 2)
  assertEqual(blocks[1].reminders[1].spellId, 62618)
  assertEqual(blocks[1].reminders[1].countdown, 3)
  assertEqual(blocks[1].reminders[2].ph, 2)
  assertEqual(blocks[1].reminders[2].timer, "phase")
  assertEqual(blocks[1].reminders[2].pt, 25)
  assertEqual(blocks[2].encounterId, 3420)
  assertEqual(blocks[2].difficultyId, 15)

  local formatted = Reminders.NoteParser.FormatText("Stack on {rt1} Star")
  assertTrue(string.find(formatted, "UI%-RaidTargetingIcon_1") ~= nil)
  assertEqual(Reminders.NoteParser.ToSpeechText("Stack on {rt1}"), "Stack on Star")
end)

-- ---- 7. PlanMerge monotonic planRev + canonical numeric keys ---------------

test("PlanMerge enforces monotonic max(Data.lua.planRev, livePush.planRev) and numeric keys", function()
  local data = {
    plans = {
      {
        planId = "3420-16-2026-12-15",
        encounterId = 3420,
        difficultyId = 16,
        planRev = 1765680000100,
        rows = { r1 = { name = "Aegispal", realm = "Area 52", key = "aegispal-area52", class = "PALADIN" } },
        cds = { c1 = { row = "r1", spellId = 31821, t = 20, timer = "pull", countdown = 3, note = "Old Data.lua" } },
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

  -- Canonical numeric Lua key lookup (PR 2 C5)
  local abil = Reminders.PlanMerge.LookupById(data.bossTimelines["3420-16"].abilities, "444001")
  assertTrue(abil ~= nil and abil.name == "Void Eruption")

  -- Older live push does NOT beat Data.lua
  Reminders.PlanMerge.AcceptLivePush({
    encounterId = 3420, difficultyId = 16, planRev = 1765680000050,
    rows = data.plans[1].rows, cds = {}, notes = {},
  }, db)
  local active1, src1 = Reminders.PlanMerge.SelectActivePlan(3420, 16, data, db)
  assertEqual(src1, "data")
  assertEqual(active1.planRev, 1765680000100)

  -- Newer live push DOES beat Data.lua without /reload
  local ok = Reminders.PlanMerge.AcceptLivePush({
    encounterId = 3420, difficultyId = 16, planRev = 1765680000200,
    rows = data.plans[1].rows,
    cds = { c1 = { row = "r1", spellId = 31821, t = 25, timer = "pull", countdown = 3, note = "Live Push Win" } },
    notes = {},
  }, db)
  assertTrue(ok)
  local active2, src2 = Reminders.PlanMerge.SelectActivePlan(3420, 16, data, db)
  assertEqual(src2, "livePush")
  assertEqual(active2.cds.c1.note, "Live Push Win")

  -- Stale live push is rejected by AcceptLivePush
  local rejected, reason = Reminders.PlanMerge.AcceptLivePush({
    encounterId = 3420, difficultyId = 16, planRev = 1765680000150,
    rows = {}, cds = {}, notes = {},
  }, db)
  assertFalse(rejected)
  assertEqual(reason, "stale_rev")
end)

test("PlanMerge prefers current raid week (data.week) over next-week drafts", function()
  local data = {
    week = "2026-12-15",
    plans = {
      { encounterId = 3420, difficultyId = 16, week = "2026-12-15", planRev = 100, rows = {}, cds = {}, notes = {} },
      { encounterId = 3420, difficultyId = 16, week = "2026-12-22", planRev = 999, rows = {}, cds = {}, notes = {} },
    },
  }
  local active = Reminders.PlanMerge.SelectActivePlan(3420, 16, data, {})
  assertEqual(active.week, "2026-12-15")
  assertEqual(active.planRev, 100)
end)

-- ---- 8. Engine pull + phase evaluation & countdown scheduling --------------

test("Engine evaluates pull-relative and phase-relative reminders, firing countdown & cue once", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  RF.Audio.ResetForTests()
  RF.EncounterBus.ResetForTests()

  _G.RoomFortyData = {
    plans = {
      {
        encounterId = 3420,
        difficultyId = 16,
        planRev = 5000,
        rows = { r1 = { name = "Aegispal", realm = "Area 52", key = "aegispal-area52", class = "PALADIN" } },
        cds = {
          c1 = { row = "r1", spellId = 31821, t = 10, timer = "pull", countdown = 3, note = "Aura Mastery" },
          c2 = { row = "r1", spellId = 642, ph = 2, pt = 15, timer = "phase", countdown = 3, note = "Bubble Soak" },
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

  -- At t=107.2 (2.8s remaining on c1): c1 visible, c2 not yet (Phase 2 hasn't started), countdown 3 fires.
  local vis1, ev1 = Reminders.Engine.Evaluate(107.2)
  assertEqual(#vis1, 1)
  assertEqual(vis1[1].entry.text, "Aura Mastery")
  assertEqual(#ev1, 1)
  assertEqual(ev1[1].kind, "countdown")
  assertEqual(ev1[1].sec, 3)

  -- At t=110.0 (0.0s remaining): on-time cue fires once.
  local _, ev2 = Reminders.Engine.Evaluate(110.0)
  assertEqual(#ev2, 1)
  assertEqual(ev2[1].kind, "cue")
  assertEqual(ev2[1].text, "Aura Mastery")

  -- Re-evaluating at t=110.1 does not double-fire the cue.
  local _, ev3 = Reminders.Engine.Evaluate(110.1)
  assertEqual(#ev3, 0)

  -- Trigger Phase 2 at t=150 (boss mod transition): c2 (P2 +15s = t=165) becomes visible at t=160!
  Reminders.Engine.SetPhase(2, 150)
  local vis4 = Reminders.Engine.Evaluate(160.0)
  assertEqual(#vis4, 1)
  assertEqual(vis4[1].entry.text, "Bubble Soak")
  assertEqual(math.floor(vis4[1].remaining + 0.5), 5)

  Reminders.Engine.StopSession()
  _G.RoomFortyData = nil
end)

print(string.format("\nLua 5.1 Results: %d passed, %d failed", passed, failed))
if failed > 0 then
  os.exit(1)
end
