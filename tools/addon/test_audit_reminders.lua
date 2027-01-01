-- Audit fixes in Reminders and Audio (12-26). Loaded by test_lua.lua.
local t = ...
local test, assertEqual, assertTrue, assertFalse = t.test, t.assertEqual, t.assertTrue, t.assertFalse
local fight, fightPlan, mocked = t.fight, t.fightPlan, t.mocked

local function has(haystack, needle)
  return string.find(haystack, needle, 1, true) ~= nil
end

-- A plan with "a" at 5 s and "b" at 30 s.
local function twoCues()
  return { fightPlan({ a = { 5 }, b = { 30 } }) }
end

local function offProfile(g)
  _G.RoomFortyDB.profiles.Off = { overrides = { ["modules.Reminders.enabled"] = false }, guildSnapshot = {}, anchors = {} }
  local before = g.RF.Profile.GetActiveProfileName()
  g.RF.Profile.SelectProfile("Off")
  return before
end

test("Audit F6: a fight left early gives dialogue and effects back", function()
  fight({}, function(g)
    local cvars = { Sound_EnableDialog = "1", Sound_EnableSFX = "1" }
    _G.GetCVar = function(k) return cvars[k] end
    _G.SetCVar = function(k, v) cvars[k] = v end
    g.RF.Profile.SetOverride("audio.muteDialogueInCombat", true)
    g.RF.Profile.SetOverride("audio.muteSfxInCombat", true)
    g.start()
    assertEqual(cvars.Sound_EnableDialog .. cvars.Sound_EnableSFX, "00")
    g.inEncounter = false -- hearthed out: no ENCOUNTER_END
    g.fire("PLAYER_ENTERING_WORLD", false, false)
    g.run(10)
    assertFalse(g.bus.inEncounter)
    assertEqual(cvars.Sound_EnableDialog .. cvars.Sound_EnableSFX, "11")
    assertEqual(_G.RoomFortyDB.savedAudioCvars, nil)
  end)
end)

test("Audit F8: the countdown lead is looked up once until a setting, profile or sound changes", function()
  fight({}, function(g)
    local registered
    local lsm = {
      Fetch = function() return nil end,
      List = function() return {} end,
      RegisterCallback = function(_, event, fn)
        if event == "LibSharedMedia_Registered" then registered = fn end
      end,
    }
    _G.LibStub = function() return lsm end
    local lookups, real = 0, g.RF.Theme.FetchSound
    g.RF.Theme.FetchSound = function(name)
      if name == "RF Countdown 1" then lookups = lookups + 1 end
      return real(name)
    end
    g.RF.Audio.ResetForTests()
    local function ask()
      for _ = 1, 20 do g.RF.Audio.GetCountdownLead() end
      return lookups
    end
    assertEqual(ask(), 1)
    g.RF.Profile.SetOverride("audio.ttsOverSound", true)
    g.RF.Profile.SetOverride("audio.ttsOverSound", false)
    assertEqual(ask(), 2, "setting")
    g.RF.FireCallback("PROFILE_CHANGED", "Default")
    assertEqual(ask(), 3, "profile")
    assertTrue(registered ~= nil, "watches for new sounds")
    registered("LibSharedMedia_Registered", "sound", "RF Countdown 1")
    assertEqual(ask(), 4, "new sound")
    g.RF.Theme.FetchSound = real
  end)
end)

test("Audit F9: a profile with Reminders off stops the session; back on, the pull goes on", function()
  fight({ plans = twoCues() }, function(g)
    local E = g.Rem.Engine
    g.start()
    g.run(8)
    local before = offProfile(g)
    assertFalse(g.rt.active, "session stopped")
    local ticks, loads, realEval, realLoad = 0, 0, E.Evaluate, E.LoadBoss
    E.Evaluate = function(...) ticks = ticks + 1; return realEval(...) end
    E.LoadBoss = function(...) loads = loads + 1; return realLoad(...) end
    g.RF.FireCallback("PLAN_UPDATED", 3429, 16)
    g.RF.Profile.SetOverride("reminders.lookahead", 12)
    g.RF.FireCallback("PROFILE_CHANGED", "Off")
    g.run(2)
    assertEqual(ticks, 0, "nothing ticks")
    assertEqual(loads, 0, "nothing reloads")
    E.Evaluate, E.LoadBoss = realEval, realLoad
    g.RF.Profile.SelectProfile(before)
    assertTrue(g.rt.active)
    g.run(25)
    assertEqual(g.said(), "a@5 b@30")
  end)
end)

test("Audit F9: a reset of the module setting mid-pull picks the pull up too", function()
  fight({ plans = twoCues() }, function(g)
    g.RF.Profile.SetOverride("modules.Reminders.enabled", false)
    g.start()
    g.run(8)
    assertFalse(g.rt.active)
    g.RF.Profile.ResetToGuildDefault("modules.Reminders.enabled")
    g.run(25)
    assertEqual(g.said(), "b@30")
  end)
end)

test("Audit F9: with Reminders off nothing draws the raid note", function()
  _G.RoomFortyRaidNoteFrame = nil -- the frame tests leave their own behind
  local db = { profiles = { Default = { overrides = { ["modules.Reminders.enabled"] = false }, guildSnapshot = {}, anchors = {} } },
    activeProfile = "Default" }
  fight({ db = db }, function(g)
    g.RF.FireCallback("PREVIEW_EXITED")
    g.RF.Profile.SetOverride("note.width", 300)
    g.Rem.Display.RenderNote(g.rt, 0)
    assertEqual(_G.RoomFortyRaidNoteFrame, nil)
  end)
end)

test("Audit F10: /tk test ends when combat or a pull starts, and won't start in combat", function()
  fight({}, function(g)
    local E = g.Rem.Engine
    for _, event in ipairs({ "PLAYER_REGEN_DISABLED", "ENCOUNTER_START" }) do
      assertTrue(E.RunLiveTest())
      E.OnGameEvent(event)
      assertFalse(E.IsTestRunning(), event)
    end
    _G.InCombatLockdown = function() return true end
    assertFalse(E.RunLiveTest())
    assertFalse(E.IsTestRunning())
    assertTrue(has(g.chat[#g.chat], "Not in combat."))
  end)
end)

test("Audit F2: no countdown numbers after an early cue", function()
  local plan = fightPlan({ a = { 10 } })
  plan.cds.a.countdown, plan.cds.a.ttsTimer, plan.cds.a.ttsDisabled = 5, 3, true
  fight({ plans = { plan } }, function(g)
    g.start()
    g.run(12)
    assertEqual(g.said(), "5@5 4@6")
  end)
end)

test("Combat N1: the first reminders and the first glow of a pull make no new frames", function()
  fight({ plans = twoCues() }, function(g)
    _G.CompactRaidFrame2 = { unit = "raid2", IsVisible = function() return true end }
    g.Rem.LivePush.ApplyPastedNote("EncounterID:3429;Difficulty:Mythic;\ntime:5;tag:everyone;glowunit:Officer;text:PI;", false)
    local before = #g.frames
    g.start()
    g.run(4)
    local glowing = next(g.rt.activeGlows)
    assertTrue(glowing ~= nil and #g.rt.activeVisible == 2)
    assertEqual(#g.frames, before)
    assertTrue(g.RF.Glow.IsActive(glowing))
    _G.CompactRaidFrame2 = nil
  end)
end)

test("Combat N1: looking raiders up for a glow makes next to no garbage", function()
  fight({}, function(g)
    local Glow = g.RF.Glow
    _G.UnitName = function(u)
      local i = tonumber(string.match(u, "^raid(%d+)$"))
      return i and "Raider" .. i or u == "player" and "Raider1" or nil
    end
    _G.GetNumGroupMembers = function() return 40 end
    local frames = {}
    for i = 1, 40 do
      frames[i] = { unit = "raid" .. i, IsVisible = function() return true end }
      _G["CompactRaidFrame" .. i] = frames[i]
    end
    g.fire("GROUP_ROSTER_UPDATE")
    assertEqual(Glow.FindFrame(Glow.FindUnit("Raider40")), frames[40])
    collectgarbage("collect")
    collectgarbage("stop")
    local before = collectgarbage("count")
    for _ = 1, 100 do Glow.FindFrame(Glow.FindUnit("Raider40")) end
    local grown = collectgarbage("count") - before
    collectgarbage("restart")
    assertTrue(grown < 100, string.format("%.0f KB for 100 lookups", grown))
    for i = 1, 40 do _G["CompactRaidFrame" .. i] = nil end
  end)
end)

test("Combat N1: the group isn't read on every change for glows that can't show", function()
  fight({}, function(g)
    local names, reads = _G.UnitName, 0
    _G.UnitName = function(u)
      if u == "raid2" then reads = reads + 1 end
      return names(u)
    end
    local function update()
      reads = 0
      g.fire("GROUP_ROSTER_UPDATE")
      return reads
    end
    local usual = update()
    g.RF.Profile.SetOverride("reminders.glowUnits", false)
    local without = update()
    assertTrue(without < usual, without .. " of " .. usual)
    -- Switched on in the middle of a raid: who is who is known before names are hidden.
    reads = 0
    g.RF.Profile.SetOverride("reminders.glowUnits", true)
    assertTrue(reads > 0)
    g.RF.SetModuleEnabled("Reminders", false)
    assertEqual(update(), without)
    reads = 0
    g.RF.SetModuleEnabled("Reminders", true)
    assertTrue(reads > 0)
  end)
end)

test("Combat N2: no frame ticks while there is no pull, countdown, test or break", function()
  fight({ plans = twoCues() }, function(g)
    local function ticking()
      local n = 0
      for _, f in ipairs(g.frames) do
        if f._shown and f._scripts.OnUpdate then n = n + 1 end
      end
      return n
    end
    g.run(0.1)
    assertEqual(ticking(), 0, "in town")
    g.RF.FireCallback("PULL_STARTED", 5)
    g.run(0.1)
    assertEqual(ticking(), 1, "pull countdown")
    g.RF.FireCallback("PULL_CANCELED")
    g.run(0.1)
    assertEqual(ticking(), 0, "called off")
    g.start()
    g.run(7)
    assertEqual(ticking(), 1, "pull")
    assertTrue(#g.spoken > 0, "and it still speaks")
    g.finish()
    g.run(0.1)
    assertEqual(ticking(), 0, "after the pull")
    assertTrue(g.Rem.Engine.RunLiveTest())
    g.run(0.1)
    assertEqual(ticking(), 1, "/tk test")
    g.run(31)
    assertEqual(ticking(), 0, "the test is over")
    g.RF.EncounterBus.StartBreak(60, "Officer-Area52")
    g.run(0.2)
    assertEqual(ticking(), 1, "break")
    g.run(61)
    assertFalse(g.RF.Break.IsRunning())
    assertEqual(ticking(), 0, "the break ended by itself")
    g.RF.EncounterBus.StartBreak(60, "Officer-Area52")
    g.RF.EncounterBus.StartBreak(0, "Officer-Area52")
    assertEqual(ticking(), 0, "a break called off")
  end)
  -- A /reload in the middle of a pull.
  local db
  fight({ plans = twoCues() }, function(g)
    g.start()
    g.run(10)
    db = _G.RoomFortyDB
  end)
  fight({ plans = twoCues(), db = db, now = 1012, inEncounter = true, epoch = t.FIGHT_EPOCH + 12 }, function(g)
    g.pull = 1000
    g.run(25)
    assertTrue(has(g.said(), "b@30"), g.said())
  end)
end)

test("Audit F8: a pasted Copy note of a text with ; : | does not double it", function()
  local plan = fightPlan({}, { notes = {
    n1 = { who = "all", t = 20, timer = "pull", text = "Soak: left;  now" },
    n2 = { who = "all", t = 60, timer = "pull", text = "Go|stay" },
  } })
  fight({ plans = { plan } }, function(g)
    g.Rem.LivePush.ApplyPastedNote(table.concat({
      "EncounterID:3429;Difficulty:Mythic;Name:X;",
      "time:20;tag:everyone;text:Soak left now;",
      "time:60;tag:everyone;text:Go stay;",
      "time:20;tag:everyone;text:Soak right now;",
    }, "\n"), false)
    g.Rem.Engine.LoadBoss(3429, 16)
    local texts = {}
    for _, line in ipairs(g.rt.allLines) do texts[#texts + 1] = line.text end
    assertEqual(table.concat(texts, " / "), "Soak: left;  now / Soak right now / Go|stay")
  end)
end)

mocked(function(env)
  local RF, Rem = env.RF, env.Rem
  local Display = Rem.Display

  local function row(id, mode, remaining)
    return { { entry = { id = id, spellId = 31821, text = "Aura", displayType = mode },
      remaining = remaining, lookahead = 8, progress = 0.5, urgent = false } }
  end

  test("Audit F8: clearing an empty HUD hides nothing again", function()
    Display.RenderReminders(row("x", "bar", 5))
    local item, hides = Display.GetItemPool()[1], 0
    local real = item.Hide
    item.Hide = function(self) hides = hides + 1; real(self) end
    for _ = 1, 5 do Display.ClearReminders() end
    assertEqual(hides, 1)
    assertFalse(item:IsShown())
    item.Hide = real
    Display.RenderReminders(row("x", "bar", 5))
    assertTrue(item:IsShown())
    Display.ClearReminders()
    assertFalse(item:IsShown())
  end)

  test("Audit F8: a circle looks its icon up once, not on every tenth of a second", function()
    local lookups, real = 0, RF.Theme.ResolveReminderIcon
    RF.Theme.ResolveReminderIcon = function() lookups = lookups + 1; return "tex" end
    local list = row("c", "circle", 2.9)
    for i = 0, 9 do
      list[1].remaining = 2.9 - i * 0.1
      Display.RenderReminders(list)
    end
    assertEqual(lookups, 1)
    assertEqual(Display.GetItemPool()[1].label:GetText(), RF.Widgets.FormatRingLabel("tex", "Aura", "2.0"))
    RF.Theme.ResolveReminderIcon = real
    Display.ClearReminders()
  end)

  test("Audit F8: an unchanged raid note is not resized or shown again", function()
    local runtime = { startedAt = 0, reminders = {}, allLines = {}, staticLines = { "Stack" } }
    for _, lines in ipairs({ { "Stack" }, {} }) do
      runtime.staticLines = lines
      Display.RenderNote(runtime, 0)
      local note, calls = Display.GetNoteAnchor(), 0
      local saved = {}
      for _, region in ipairs({ note, note.body }) do
        for _, method in ipairs({ "SetSize", "Show", "Hide" }) do
          local real = region[method]
          saved[#saved + 1] = { region, method, real }
          region[method] = function(...) calls = calls + 1; return real(...) end
        end
      end
      Display.RenderNote(runtime, 0)
      for _, s in ipairs(saved) do s[1][s[2]] = s[3] end
      assertEqual(calls, 0, #lines .. " lines")
      assertTrue(note:IsShown())
      assertEqual(note.body:IsShown(), #lines > 0)
    end
  end)

  test("Audit F1: an emptied field of a plan line says it goes back to the plan's", function()
    local Window, Editor = Rem.TimelineWindow, Rem.TimelineEditor
    local realData, realDB, realSpell, realCue = _G.RoomForty_Data, _G.RoomFortyDB, _G.C_Spell, RF.Audio.PlayCue
    _G.RoomFortyDB = nil
    RF.Profile.Init()
    _G.C_Spell = { GetSpellName = function(id) return "Spell" .. id end, GetSpellTexture = function(id) return id end }
    _G.RoomForty_Data = { week = "2026-12-15", plans = { {
      encounterId = 3420, difficultyId = 16, week = "2026-12-15", planRev = 1,
      rows = { r1 = { name = "Tester", realm = "Area 52", class = "PALADIN" } },
      cds = { a = { row = "r1", spellId = 31821, t = 40, timer = "pull", soundName = "Horn", ttsText = "Now",
        displayType = "bar", colors = { 1, 0, 1, 1 }, duration = 6, ttsTimer = 3, countdown = 0,
        glowUnits = { "Anna", "Ben" } } },
      notes = {},
    } }, bossTimelines = {} }
    local played
    RF.Audio.PlayCue = function(opts) played = opts end
    local ok, err = pcall(function()
      assertTrue(Window.Open(3420, 16))
      local _, ui = Window.GetState()
      Editor.OpenLine(ui.model.mine[1])
      local w = Editor.Frames()
      -- Empty every field, as a raider would.
      for _, key in ipairs({ "sound", "display", "countdown" }) do w.drops[key]._onChange("") end
      for _, key in ipairs({ "tts", "duration", "early", "glow" }) do
        w.boxes[key]:SetText("")
        local changed = w.boxes[key]:GetScript("OnTextChanged")
        if changed then changed(w.boxes[key], true) end
      end
      w.colorReset:GetScript("OnClick")(w.colorReset)
      assertEqual(w.sections.audio.title:GetText(), "Audio: Horn, 3 s early")
      assertEqual(w.drops.sound._options[1][2], "Plan's (Horn)")
      assertEqual(w.drops.display._options[1][2], "Plan's (Bar)")
      assertEqual(w.drops.countdown._options[1][2], "Plan's (Off)")
      assertEqual(w.boxes.tts.placeholder:GetText(), "Plan's (Now)")
      assertEqual(w.hints.duration:GetText(), "seconds. Empty uses Plan's (6)")
      assertEqual(w.hints.early:GetText(), "seconds before it's due. Empty: Plan's (3)")
      assertEqual(w.boxes.early.placeholder:GetText(), "3")
      assertEqual(w.sections.glow.title:GetText(), "Glow: Plan's (2 named)")
      assertEqual(w.boxes.glow.placeholder:GetText(), "Plan's (Anna Ben)")
      assertEqual(w.colorFill._colorTex[1] .. " " .. w.colorFill._colorTex[2], "1 0")
      Editor.Play()
      assertEqual(played.soundName, "Horn")
      assertEqual(played.ttsText, "Now")
    end)
    Editor.Close()
    Window.Close()
    Editor.ResetForTests()
    RF.Audio.PlayCue = realCue
    _G.RoomForty_Data, _G.RoomFortyDB, _G.C_Spell = realData, realDB, realSpell
    if not ok then error(err, 0) end
  end)

  -- A window over two plan lines with a sound and a glow ("a", "b") and one with neither ("c").
  local function quietWorld(fn)
    local Window, Editor, Engine = Rem.TimelineWindow, Rem.TimelineEditor, Rem.Engine
    local realData, realDB, realSpell = _G.RoomForty_Data, _G.RoomFortyDB, _G.C_Spell
    local realCue, realStart = RF.Audio.PlayCue, RF.Glow.Start
    _G.RoomFortyDB = nil
    RF.Profile.Init()
    _G.C_Spell = { GetSpellName = function(id) return "Spell" .. id end, GetSpellTexture = function(id) return id end }
    local function cd(at, more)
      local out = { row = "r1", spellId = 31821, t = at, timer = "pull" }
      for k, v in pairs(more or {}) do out[k] = v end
      return out
    end
    local loud = { soundName = "Horn", glowUnits = { "Anna", "Ben" } }
    _G.RoomForty_Data = { week = "2026-12-15", plans = { {
      encounterId = 3420, difficultyId = 16, week = "2026-12-15", planRev = 1,
      rows = { r1 = { name = "Tester", realm = "Area 52", class = "PALADIN" } },
      cds = { a = cd(40, loud), b = cd(80, loud), c = cd(120) },
      notes = {},
    } }, bossTimelines = {} }
    local heard = {}
    RF.Audio.PlayCue = function(opts) heard[#heard + 1] = opts end
    local s = { Window = Window, Editor = Editor, heard = heard }
    local ok, err = pcall(function()
      assertTrue(Window.Open(3420, 16))
      local _, ui = Window.GetState()
      s.ui = ui
      function s.line(id)
        for _, line in ipairs(ui.model.mine) do
          if line.id == id then return line end
        end
      end
      function s.open(id)
        Editor.Close()
        Editor.OpenLine(s.line(id))
        return Editor.Frames()
      end
      function s.type(key, value)
        local box = Editor.Frames().boxes[key]
        box:SetText(value)
        box:GetScript("OnTextChanged")(box, true)
      end
      function s.override(id)
        return Rem.PlanMerge.GetOverride("3420-16", id, ui.model.db)
      end
      -- A pull played past every line: what was heard and glowed, by time.
      function s.pull()
        local cues, glows = {}, {}
        RF.Glow.Start = function(id, units) glows[id] = table.concat(units, " ") end
        Engine.StartSession(3420, 16, 1000)
        for _, at in ipairs({ 40, 80 }) do
          heard[#heard + 1] = false
          Engine.Evaluate(1000 + at - 0.1)
          cues[at] = heard[#heard]
          Engine.Evaluate(1000 + at + 5)
        end
        Engine.StopSession()
        return cues, glows
      end
      fn(s)
    end)
    Editor.Close()
    Window.Close()
    Editor.ResetForTests()
    RF.Audio.PlayCue, RF.Glow.Start = realCue, realStart
    _G.RoomForty_Data, _G.RoomFortyDB, _G.C_Spell = realData, realDB, realSpell
    if not ok then error(err, 0) end
  end

  test("Own line: no sound and no glow are saved, played and shown; the plan's brings both back", function()
    quietWorld(function(s)
      local Editor, none = s.Editor, s.Editor.NO_SOUND
      local w = s.open("cd:a")
      assertEqual(w.drops.sound._options[1][2], "Plan's (Horn)")
      assertEqual(w.drops.sound._options[2][1], none)
      assertEqual(w.drops.sound._options[2][2], "None")
      assertTrue(w.glowOffRow:IsShown())
      w.drops.sound._onChange(none)
      w.toggles.glowOff:SetValue(true)
      assertEqual(w.sections.audio.title:GetText(), "Audio: voice")
      assertEqual(w.sections.glow.title:GetText(), "Glow: nobody")
      assertEqual(w.boxes.glow:GetText(), "")
      assertEqual(w.boxes.glow.placeholder:GetText(), "Nobody")
      Editor.Play()
      assertEqual(s.heard[#s.heard].soundName, nil, "Play: the voice, not the plan's sound")
      Editor.Save()
      local ov = s.override("cd:a")
      assertEqual(ov.soundName, "")
      assertEqual(ov.glowOff, true)
      assertEqual(ov.glowUnits, nil)

      local line = s.line("cd:a")
      assertEqual(line.soundName, nil)
      assertEqual(line.glowUnits, nil)
      assertEqual(line.base.soundName, "Horn")
      assertEqual(#line.base.glowUnits, 2)
      assertTrue(select(2, Rem.TimelineCanvas.Changes(line)))
      assertEqual(s.line("cd:b").soundName, "Horn", "other lines keep theirs")
      assertEqual(#s.line("cd:b").glowUnits, 2)
      assertEqual(s.override("cd:b"), nil)
      assertEqual(_G.RoomForty_Data.plans[1].cds.a.soundName, "Horn", "the raid's plan is as it was")

      local cues, glows = s.pull()
      assertEqual(cues[40].soundName, nil)
      assertTrue(cues[40].noFallback, "not the default warning sound either")
      assertFalse(cues[80].noFallback == true)
      assertEqual(cues[80].soundName, "Horn")
      assertEqual(glows["cd:a"], nil)
      assertEqual(glows["cd:b"], "Anna Ben")

      w = s.open("cd:a")
      assertEqual(w.drops.sound:GetValue(), none)
      assertTrue(w.toggles.glowOff:GetValue())
      assertEqual(w.sections.audio.title:GetText(), "Audio: voice")
      assertEqual(w.sections.glow.title:GetText(), "Glow: nobody")
      assertTrue(w.sections.glow:IsExpanded())
      assertFalse(Editor.IsDirty())

      w.drops.sound._onChange("")
      w.toggles.glowOff:SetValue(false)
      assertTrue(Editor.IsDirty())
      assertEqual(w.sections.glow.title:GetText(), "Glow: Plan's (2 named)")
      Editor.Save()
      assertEqual(s.override("cd:a"), nil)
      assertEqual(s.line("cd:a").soundName, "Horn")
      assertEqual(#s.line("cd:a").glowUnits, 2)

      Rem.TimelineEdit.Undo()
      assertEqual(s.override("cd:a").soundName, "")
      assertEqual(s.override("cd:a").glowOff, true)
      Rem.TimelineEdit.Redo()
      assertEqual(s.override("cd:a"), nil)
      Rem.TimelineEdit.Undo()
      assertTrue(Rem.TimelineModel.ResetToPlan(s.ui.model, s.line("cd:a")) ~= nil)
      assertEqual(s.override("cd:a"), nil)
    end)
  end)

  test("Own line: no sound with the voice off is silent, where a plain line still warns", function()
    local realFile = RF.Audio.PlayFile
    local played = 0
    RF.Audio.PlayFile = function() played = played + 1 return true, 1 end
    local quiet = RF.Audio.PlayCue({ module = "Reminders", ttsDisabled = true, noFallback = true })
    local before = played
    local plain = RF.Audio.PlayCue({ module = "Reminders", ttsDisabled = true })
    RF.Audio.PlayFile = realFile
    assertEqual(quiet, nil)
    assertEqual(before, 0)
    assertEqual(plain, "sound")
  end)

  test("Own line: the glow toggle keeps typed names, typing ends it, and it needs a plan glow", function()
    quietWorld(function(s)
      local Editor = s.Editor
      local w = s.open("cd:a")
      s.type("glow", "Cora")
      w.toggles.glowOff:SetValue(true)
      w.toggles.glowOff:SetValue(false)
      assertEqual(w.boxes.glow:GetText(), "Cora")
      Editor.Save()
      w = s.open("cd:a")
      w.toggles.glowOff:SetValue(true)
      Editor.Save()
      assertEqual(s.override("cd:a").glowOff, true)
      assertEqual(s.override("cd:a").glowUnits, nil, "names of your own go too")

      w = s.open("cd:a")
      s.type("glow", "Dana")
      assertFalse(w.toggles.glowOff:GetValue())
      Editor.Save()
      assertEqual(s.override("cd:a").glowOff, nil)
      assertEqual(table.concat(s.line("cd:a").glowUnits, " "), "Dana")

      w = s.open("cd:c")
      assertFalse(w.glowOffRow:IsShown())
      assertEqual(w.drops.sound._options[1][2], "None")
      assertTrue(w.drops.sound._options[2] == nil or w.drops.sound._options[2][1] ~= Editor.NO_SOUND)
    end)
  end)

  test("Own line: an edit to a removed line says no sound and no glow", function()
    quietWorld(function(s)
      Rem.PlanMerge.ReplaceOverride("3420-16", "cd:gone", { soundName = "", glowOff = true }, s.ui.model.db)
      s.Window.Close()
      assertTrue(s.Window.Open(3420, 16))
      local w = Rem.TimelineEdit.Frames()
      w.orphanBtn:Fire("OnClick")
      assertEqual(w.orphanRows[1].text:GetText(), "A cooldown: no sound, no glow")
    end)
  end)

  local function soundOptions(w)
    local out = {}
    for _, o in ipairs(w.drops.sound._options) do
      if o[2] == "None" then out[#out + 1] = o[1] end
    end
    return out
  end

  test("#345 A1: a None and a No glow left over from a removed sound and glow change nothing", function()
    quietWorld(function(s)
      local Editor = s.Editor
      Rem.PlanMerge.ReplaceOverride("3420-16", "cd:a", { soundName = "", glowOff = true }, s.ui.model.db)
      local planned = _G.RoomForty_Data.plans[1].cds.a
      planned.soundName, planned.glowUnits = nil, nil
      s.Window.Rebuild()
      local line = s.line("cd:a")
      assertEqual(line.noSound, nil)
      assertEqual(line.edited, nil)
      assertEqual(line.restyled, nil)
      local cues = s.pull()
      assertFalse(cues[40].noFallback == true, "the default warning sound plays again")

      local w = s.open("cd:a")
      assertTrue(w.glowOffRow:IsShown(), "it can still be switched off")
      assertEqual(#soundOptions(w), 1)
      assertEqual(s.override("cd:a").soundName, "", "kept")
      w.toggles.glowOff:SetValue(false)
      assertTrue(w.glowOffRow:IsShown(), "and back on before saving")
      Editor.Save()
      assertEqual(s.override("cd:a").glowOff, nil)
      assertEqual(s.override("cd:a").soundName, "")

      planned.soundName = "Horn"
      s.Window.Rebuild()
      assertTrue(s.line("cd:a").noSound, "the officer added it again")
    end)
  end)

  test("#345 A2: with the voice on, a silent Play blames the settings", function()
    quietWorld(function(s)
      local w = s.open("cd:a")
      w.drops.sound._onChange(s.Editor.NO_SOUND)
      s.Editor.Play()
      assertEqual(w.message:GetText(), "Nothing played: sound is off in /tk settings.")
      w.toggles.voice:SetValue(false)
      s.Editor.Play()
      assertEqual(w.message:GetText(), "Nothing to play: no sound, no voice.")
    end)
  end)

  test("#345 A3: a picked None stays one entry when the plan loses its sound", function()
    quietWorld(function(s)
      local w = s.open("cd:a")
      w.drops.sound._onChange(s.Editor.NO_SOUND)
      _G.RoomForty_Data.plans[1].cds.a.soundName = nil
      s.Window.Rebuild()
      local none = soundOptions(w)
      assertEqual(#none, 1)
      assertEqual(none[1], w.drops.sound:GetValue())
    end)
  end)

  test("Combat N4: the colour wheel is handed back as it was once it closes", function()
    quietWorld(function(s)
      local real = _G.ColorPickerFrame
      local wheel = CreateFrame("Frame")
      wheel:Hide()
      wheel:SetFrameStrata("DIALOG")
      function wheel:SetupColorPickerAndShow(info) self.info = info; self:Show() end
      function wheel:GetColorRGB() return 0, 1, 0 end
      _G.ColorPickerFrame = wheel
      local ok, err = pcall(function()
        local function openWheel(id)
          local w = s.open(id)
          w.colorBtn:GetScript("OnClick")(w.colorBtn)
          assertEqual(wheel:GetFrameStrata(), "FULLSCREEN_DIALOG")
          return w
        end
        local w = openWheel("cd:a")
        w.colorBtn:GetScript("OnClick")(w.colorBtn) -- again, while it is up
        wheel.info.swatchFunc()
        assertTrue(w.colorReset:IsShown())
        wheel:Hide() -- Cancel or Escape, hiding before it says so
        assertEqual(wheel:GetFrameStrata(), "DIALOG")
        wheel.info.cancelFunc()
        assertFalse(w.colorReset:IsShown())
        wheel:Show() -- another addon's now
        s.Editor.Close()
        assertTrue(wheel:IsShown(), "not ours to close")

        openWheel("cd:a")
        openWheel("cd:b") -- our own Hide, then up again for another line
        s.Editor.Close()
        assertFalse(wheel:IsShown())
        assertEqual(wheel:GetFrameStrata(), "DIALOG")
        wheel:SetFrameStrata("TOOLTIP")
        wheel:Show()
        wheel:Hide()
        assertEqual(wheel:GetFrameStrata(), "TOOLTIP", "opened by someone else: left alone")
      end)
      _G.ColorPickerFrame = real
      if not ok then error(err, 0) end
    end)
  end)

  test("Plan-look N3: with the glow off, a line's own border stays in the last seconds", function()
    _G.RoomFortyDB = nil
    RF.Profile.Init()
    local function border(glow)
      RF.Profile.SetOverride("reminders.iconGlow", glow)
      local list = row("n3", "icon", 2)
      list[1].urgent, list[1].entry.colors = true, { 0, 1, 0, 1 }
      Display.ClearReminders()
      Display.RenderReminders(list)
      local c = Display.GetItemPool()[1].iconFrame._bdColor
      return c[1] .. " " .. c[2] .. " " .. c[3]
    end
    assertEqual(border(false), "0 1 0")
    assertTrue(border(true) ~= "0 1 0", "the urgent red")
    Display.ClearReminders()
    RF.Profile.ResetActiveProfileOverrides()
  end)

  test("Highlight off: the last 3 seconds look like the ones before, in every style", function()
    _G.RoomFortyDB = nil
    RF.Profile.Init()
    local function color(c) return c and string.format("%.2f %.2f %.2f %.2f", c[1], c[2], c[3], c[4] or 1) or "none" end
    --- Everything that can turn red or amber on a reminder with `left` seconds to go.
    local function look(mode, left)
      local list = row("h" .. mode .. left, mode, left)
      list[1].urgent = left <= 3
      Display.ClearReminders()
      Display.RenderReminders(list)
      local w = Display.GetItemPool()[1]
      local tag = string.match(tostring(w.label:GetText()), "|cff(%x+)%([%d%.]+%)|r") or ""
      return table.concat({
        color(w.label._color), color(w.timer._color), color(w._bdColor), color(w.iconFrame._bdColor),
        color(w.bar._barColor), color(w.ring and w.ring.swipe and w.ring.swipe._swipeColor), tag,
      }, " | ")
    end
    for _, mode in ipairs({ "text", "icontext", "bar", "icon", "circle" }) do
      RF.Profile.SetOverride("reminders.iconGlow", true)
      if mode ~= "circle" then assertTrue(look(mode, 2) ~= look(mode, 6), mode .. ": on") end
      RF.Profile.SetOverride("reminders.iconGlow", false)
      assertEqual(look(mode, 2), look(mode, 6), mode)
    end
    Display.ClearReminders()
    RF.Profile.ResetActiveProfileOverrides()
  end)

  test("Plan-look N1: a glow name is limited to 64 characters, not bytes", function()
    local parse = Rem.NoteParser.ParseGlowUnits
    local long = string.rep("\195\169", 64) -- 64 characters in 128 bytes
    assertEqual(parse({ long })[1], long)
    assertEqual(parse({ long .. "a" }), nil)
    assertEqual(parse({ string.rep("a", 65) }), nil)
    local typed = Rem.TimelineEditor and Rem.TimelineEditor.GlowList -- the editor's own check
    assertEqual(typed(long)[1], long)
    assertEqual(typed(long .. "a"), nil)
  end)

  test("Plan-look N7: a colour that is not a number is refused", function()
    local parse = Rem.NoteParser.ParseColors
    for _, bad in ipairs({ 0 / 0, math.huge, -math.huge }) do
      for i = 1, 4 do
        local color = { 1, 1, 1, 1 }
        color[i] = bad
        assertEqual(parse(color), nil, tostring(bad) .. " at " .. i)
      end
    end
  end)

  test("Plan-look N7: a built-in sound is found whatever its case or colour codes", function()
    local realStub = _G.LibStub
    _G.LibStub = nil
    local ok, err = pcall(function()
      local id, kit = RF.Theme.FetchSound("Raid Warning")
      for _, name in ipairs({ "raid warning", "|cff00ff00RAID Warning|r" }) do
        local got, gotKit = RF.Theme.FetchSound(name)
        assertEqual(got, id, name)
        assertEqual(gotKit, kit, name)
      end
      local lsm = {
        List = function() return { "raid warning" } end,
        Fetch = function(_, _, name) return name == "raid warning" and "Interface\\own.ogg" or nil end,
      }
      _G.LibStub = function() return lsm end
      assertEqual(RF.Theme.FetchSound("raid warning"), "Interface\\own.ogg", "their exact name is theirs")
      assertEqual(RF.Theme.FetchSound("Raid Warning"), id)
    end)
    _G.LibStub = realStub
    if not ok then error(err, 0) end
  end)

  test("#342 A1: a reset watches the sound library again", function()
    local realStub, watched = _G.LibStub, 0
    local lsm = {
      Fetch = function() return nil end,
      List = function() return {} end,
      RegisterCallback = function() watched = watched + 1 end,
    }
    _G.LibStub = function() return lsm end
    for _ = 1, 2 do
      RF.Audio.ResetForTests()
      RF.Audio.GetCountdownLead()
    end
    _G.LibStub = realStub
    RF.Audio.ResetForTests()
    assertEqual(watched, 2)
  end)
end)

test("#288 C1: warnings a few ticks apart share one sound", function()
  local plan = fightPlan({ a = { 10 }, b = { 10.1 }, c = { 10.9 } })
  for _, cd in pairs(plan.cds) do cd.countdown, cd.ttsDisabled = 3, true end
  fight({ plans = { plan } }, function(g)
    g.RF.Profile.SetOverride("audio.warnStyle", "sound")
    local played, real = 0, g.RF.Audio.PlayWarningSound
    g.RF.Audio.PlayWarningSound = function() played = played + 1 end
    g.start()
    g.run(9)
    assertEqual(played, 2, "a and b share one, c has its own")
    g.rt.warnedAt = g.now + 100 -- as if the clock had jumped back
    g.rt.firedWarnings = {}
    g.Rem.Engine.Evaluate(g.now)
    assertEqual(played, 3)
    g.RF.Audio.PlayWarningSound = real
  end)
end)

test("Plan-look N7: a countdown with a fraction from a pushed plan is dropped", function()
  local plan = fightPlan({ a = { 10 }, b = { 20 } })
  plan.cds.a.countdown, plan.cds.b.countdown = 2.5, 3
  fight({ plans = { plan } }, function(g)
    g.Rem.Engine.LoadBoss(3429, 16)
    local got = {}
    for _, line in ipairs(g.rt.allLines) do got[line.id] = tostring(line.countdown) end
    assertEqual(got["cd:a"] .. " " .. got["cd:b"], "nil 3")
  end)
end)
