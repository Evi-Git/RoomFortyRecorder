-- The timeline editor: later fixes, a hidden interface and Escape.
local t = ...
local assertEqual, assertTrue, assertFalse, pressEscape = t.assertEqual, t.assertTrue, t.assertFalse, t.pressEscape

return function(env)
  local MRF, MRem = env.RF, env.Rem

  do
    local S = assert(loadfile("tools/addon/timeline_harness.lua"))(t, env)
    local Window, Edit, Canvas, E, TM, PM, open = S.Window, S.Edit, S.Canvas, S.E, S.TM, S.PM, S.open
    local line, pointAt, chipAt, frame, click, dragBy = S.line, S.pointAt, S.chipAt, S.frame, S.click, S.dragBy
    local release, key, Editor, KEY, ed, typeIn, press = S.release, S.key, S.Editor, S.KEY, S.ed, S.typeIn, S.press
    local sameTable, show, assertSame, bucket, customs = S.sameTable, S.show, S.assertSame, S.bucket, S.customs
    local extras, mouse, addAt, editLine, own, paste = S.extras, S.mouse, S.addAt, S.editLine, S.own, S.paste
    local editorTest, classList, classSwatch, KEPT = S.editorTest, S.classList, S.classSwatch, S.KEPT
    local windowEvent, endPull, reopen = S.windowEvent, S.endPull, S.reopen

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
      assertEqual(S.writes, 1)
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
      S.writes = 0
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
      assertEqual(S.writes, 1)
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
        S.held = true
        w.ruler:Fire("OnMouseDown", "LeftButton")
        S.held = false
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

    editorTest("#351 A1: with the highlight off, the preview's last seconds look like the live ones", function()
      local function border(on)
        open()
        MRF.Profile.SetOverride("reminders.iconGlow", on)
        addAt(90)
        typeIn("text", "Soak")
        ed().drops.display:SetValue("icon")
        local p = ed().preview
        local early = table.concat(p.icon._bdColor, " ")
        S.clock = S.clock + 6.5
        p:Fire("OnUpdate", 0.02)
        local late = table.concat(p.icon._bdColor, " ")
        press(ed().cancelBtn)
        press(ed().discardBtn)
        return early, late
      end
      local early, late = border(false)
      assertEqual(late, early)
      early, late = border(true)
      assertTrue(late ~= early)
      MRF.Profile.ResetToGuildDefault("reminders.iconGlow")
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
      S.clock = S.clock + 6.5
      p:Fire("OnUpdate", 0.02)
      assertEqual(p.bar.timer:GetText(), "1.5")
      S.clock = S.clock + 2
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
      S.shift = true
      b.time:Fire("OnTabPressed")
      b.early:Fire("OnTabPressed")
      b.tts:Fire("OnTabPressed")
      assertTrue(b.duration:HasFocus())
      b.duration:Fire("OnTabPressed")
      b.spell:Fire("OnTabPressed")
      S.shift = false
      assertTrue(b.text:HasFocus())
      typeIn("text", "Entered")
      b.text:Fire("OnEnterPressed")
      assertFalse(b.text:HasFocus())
      assertTrue(Editor.IsOpen())
      assertEqual(S.writes, 0, "Enter never saves")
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
      S.writes, S.reloads = 0, 0
      S.alt = true
      dragBy("cd:a", 20)
      release()
      S.alt = false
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
      assertEqual(S.writes, 0)
      assertEqual(#customs(), 2)
      assertEqual(customs()[1].text, "Potion")
      assertTrue(Editor.IsOpen())
    end)

    editorTest("6.1b editor: an Alt-drag copy of a line in an unreached phase stops at its start", function()
      open()
      _G.RoomForty_Data.plans[1].cds.b = { row = "r1", spellId = 642, t = 160, ph = 2, pt = 10, timer = "phase", note = "Bravo" }
      Window.Rebuild()
      assertTrue(line("cd:b").phaseMissing)
      S.writes, S.reloads = 0, 0
      S.alt = true
      dragBy("cd:b", -60)
      local badge = Edit.Frames().badgeText:GetText()
      assertTrue(string.find(badge, "2:30", 1, true) ~= nil, "the ghost stops too: " .. badge)
      release()
      S.alt = false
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
      assertEqual(S.writes, 0)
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
      assertEqual(S.writes, 0)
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
      S.shift = true
      b.time:Fire("OnTabPressed") -- round to the last box, Glow
      S.shift = false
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
        S.clock = S.clock + 6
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
          S.said, cleared, stopped = {}, 0, {}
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
          assertEqual(#S.said, 0)
          assertEqual(S.writes, 0)
          press(ed().saveBtn)
          assertEqual(S.writes, 1)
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
      assertEqual(#S.said, 0)
      -- `/tk timeline` from a macro brings it back while still hidden.
      hideUI()
      assertTrue(Window.Open(3420, 16))
      assertTrue(Editor.IsOpen())
      showUI()
      assertEqual(MRF.Widgets.GetTopDialogName(), "RoomFortyReminderEditorEsc", "Escape stays the editor's")
      assertEqual(#S.said, 0)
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
        S.said = {}
        addAt(90)
        typeIn("text", "Unseen")
        hideUI()
        assertEqual(#S.said, 0)
        -- WoW: a frame already out of sight gets no second OnHide.
        local onHide = ui.frame:GetScript("OnHide")
        ui.frame:SetScript("OnHide", nil)
        way[2]()
        ui.frame:SetScript("OnHide", onHide)
        assertEqual(S.said[1], KEPT, way[1])
        assertEqual(#S.said, 1, way[1])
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
        assertEqual(#S.said, 1, way[1])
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
        assertEqual(S.said[1], KEPT)
        endPull()
        assertFalse(Editor.IsOpen(), "not while hidden")
        visible = true
        showUI()
        assertTrue(Editor.IsOpen())
        assertEqual(ed().boxes.text:GetText(), "Unseen")
        assertEqual(#S.said, 1)
        -- A closed window has nothing to come back with the interface: it waits.
        Window.Close()
        assertEqual(#S.said, 2)
        MRF.EncounterBus.StartPull(10, "x")
        endPull()
        Window.Close()
        assertEqual(#S.said, 2, "said once")
        -- A closed window was not marked to come back with the interface: nothing to say again.
        reopen(3421)
        assertEqual(#S.said, 2)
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
      assertEqual(S.writes, 0)
    end)

    editorTest("6.1b editor: a drag between two clicks breaks the pair", function()
      open()
      click("cd:a")
      local x, y = dragBy("cd:a", 8)
      pointAt(x, y) -- dropped back where it was
      release()
      assertEqual(S.writes, 0)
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
      assertEqual(S.writes, 0)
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
      assertEqual(S.writes, 0)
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
end
