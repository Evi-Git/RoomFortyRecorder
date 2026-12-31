-- TagMatcher, NoteParser and PlanMerge.
local t = ...
local assertEqual, assertTrue, assertFalse, test = t.assertEqual, t.assertTrue, t.assertFalse, t.test
local RF, Reminders = t.RF, t.Reminders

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
