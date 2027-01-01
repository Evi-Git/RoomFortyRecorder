-- The timeline editor: opening, saving and drafts.
local t = ...
local assertEqual, assertTrue, assertFalse, pressEscape = t.assertEqual, t.assertTrue, t.assertFalse, t.pressEscape

return function(env)
  local MRF, MRem = env.RF, env.Rem

  do
    local S = assert(loadfile("tools/addon/timeline_harness.lua"))(t, env)
    local Window, Edit, Canvas, E, TM, PM, near = S.Window, S.Edit, S.Canvas, S.E, S.TM, S.PM, S.near
    local open, line, chipAt, click, dragBy, release = S.open, S.line, S.chipAt, S.click, S.dragBy, S.release
    local key, Editor, KEY, ed, typeIn, press, assertSame = S.key, S.Editor, S.KEY, S.ed, S.typeIn, S.press, S.assertSame
    local bucket, customs, extras, mouse, doubleAt = S.bucket, S.customs, S.extras, S.mouse, S.doubleAt
    local emptySpot, addAt, editLine, own, paste, editorTest = S.emptySpot, S.addAt, S.editLine, S.own, S.paste, S.editorTest
    local classList, classSwatch, KEPT, DISCARDED, windowEvent = S.classList, S.classSwatch, S.KEPT, S.DISCARDED, S.windowEvent
    local endPull, reopen = S.endPull, S.reopen

    editorTest("6.1b editor: a double-click opens it; one click, slow clicks, a drag and read-only lines don't", function()
      local state, ui = open()
      local x, y = emptySpot(90)
      mouse(x, y)
      assertFalse(Editor.IsOpen(), "one click")
      S.clock = S.clock + 1
      mouse(x, y)
      assertFalse(Editor.IsOpen(), "a slow second click")
      S.clock = S.clock + 5
      mouse(x, y)
      mouse(x + 20, y)
      assertFalse(Editor.IsOpen(), "two places")
      S.clock = S.clock + 5
      mouse(chipAt("cd:a"))
      assertEqual(Edit.GetSelected().id, "cd:a")
      assertFalse(Editor.IsOpen())
      doubleAt(chipAt("cd:m"))
      assertFalse(Editor.IsOpen(), "a teammate's line")
      S.clock = S.clock + 5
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
      S.writes = 0
      addAt(90)
      assertEqual(ed().title:GetText(), "New reminder")
      assertEqual(ed().boxes.time:GetText(), "1:30.0")
      assertEqual(S.writes, 0, "nothing is stored until Save")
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
      assertEqual(S.writes, 0)
      assertEqual(#customs(), 0)
      assertEqual(#S.said, 0, "you chose to discard: no chat line")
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
      -- The voice, or all sound, can be off in /tk (#355 A1).
      local P = MRF.Profile
      local function with(key, value, fn)
        P.SetOverride(key, value)
        typeIn("early", "1")
        typeIn("early", "")
        fn()
        P.ResetToGuildDefault(key)
      end
      ed().toggles.voice:SetValue(true)
      with("audio.ttsEnabled", false, function()
        says("raid warning sound", "You hear the raid warning sound when it's due. The voice is off in /tk.")
        d.sound:SetValue("Raid Warning")
        says("Raid Warning", "You hear the sound Raid Warning when it's due.")
      end)
      with("audio.enabled", false, function() says("off in /tk", "You hear nothing: sound is off in /tk.") end)
      -- What doesn't come at all can't come too late, and it may be a sound (#355 A2).
      with("audio.warnStyle", "sound", function()
        typeIn("early", "5")
        d.countdown:SetValue("5")
        says("Raid Warning, 5 s early", "You hear the sound Raid Warning instead of the voice 5 s before it's due. No warning sound: it would come after that.")
      end)
      with("audio.countdownEnabled", false, function()
        typeIn("early", "5")
        says("Raid Warning, 5 s early", "You hear the sound Raid Warning instead of the voice 5 s before it's due.")
      end)
      ed().toggles.voice:SetValue(false)
      d.countdown:SetValue("8")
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
        assertEqual(S.writes, 0, case.name)
        press(ed().saveBtn)
        assertFalse(Editor.IsOpen(), case.name)
        assertEqual(S.writes, 1, case.name)
        assertEqual(S.reloads, 1, case.name)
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
      assertEqual(S.writes, 1)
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

      S.writes = 0
      editLine("cd:a")
      press(ed().saveBtn)
      assertFalse(Editor.IsOpen())
      assertEqual(S.writes, 0, "nothing changed, nothing written")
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
      assertEqual(S.writes, 1)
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
      assertEqual(S.writes, 0)
      typeIn("time", "-0:05")
      assertTrue(ed().saveBtn._enabled, "your own line can be before the pull")
      press(ed().cancelBtn)
      press(ed().discardBtn)
      editLine("cd:a")
      typeIn("time", "-0:05")
      assertEqual(ed().message:GetText(), "Not before 0:00.0")
      press(ed().saveBtn)
      assertEqual(S.writes, 0)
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
          S.said = {}
          addAt(90)
          if change then typeIn("text", "Healthstone") end
          local preview = ed().preview
          assertTrue(preview:GetScript("OnUpdate") ~= nil)
          way[2]()
          assertFalse(Editor.IsOpen(), way[1])
          assertFalse(ed().frame:IsShown(), way[1])
          assertEqual(preview:GetScript("OnUpdate"), nil, way[1])
          assertEqual(S.said[1], change and KEPT or nil, way[1])
          assertEqual(#S.said, change and 1 or 0, way[1])
          assertEqual(S.writes, 0, way[1])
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
      assertEqual(S.said[1], KEPT)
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
      assertEqual(#S.said, 2)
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
      assertEqual(#S.said, 1)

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
      S.said = {}
      Window.Close()
      assertEqual(S.said[1], "An older unsaved reminder was discarded for this one.")
      assertEqual(S.said[2], KEPT)
      assertEqual(#S.said, 2)
      assertEqual(S.writes, 0)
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
      assertEqual(S.writes, 0)
    end)

    editorTest("6.1b review C6: a copy stops at -1:00 as a drag does", function()
      open()
      local id = own({ text = "Early" }, -59)
      S.alt = true
      dragBy(id, -5)
      release()
      S.alt = false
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
      S.said = {}
      reopen()
      assertFalse(Editor.IsOpen())
      assertEqual(S.said[1], DISCARDED)
      Window.Close()
      reopen()
      assertEqual(#S.said, 1, "said once")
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
      assertEqual(#S.said, 0)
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
      assertEqual(S.writes, 0)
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
      assertEqual(#S.said, 1)
    end)

    editorTest("6.1b editor: Alt-drag copies and leaves the original", function()
      local state = open()
      S.alt = true
      dragBy("cd:a", 20)
      assertTrue(string.find(Edit.Frames().badgeText:GetText(), "Copy", 1, true) ~= nil)
      assertEqual(S.writes, 0)
      release()
      S.alt = false
      assertEqual(S.writes, 1)
      assertEqual(S.reloads, 1)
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
      assertEqual(S.writes, 0, "a plan line stays")
      assertEqual(Edit.Frames().info:GetText() ~= nil, true)
      local x, y = chipAt(id)
      mouse(x, y, "MiddleButton")
      assertEqual(S.writes, 1)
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
  end
end
