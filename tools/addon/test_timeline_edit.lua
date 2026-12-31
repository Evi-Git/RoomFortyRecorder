-- Editing lines in the timeline window.
local t = ...
local assertEqual, assertTrue, assertFalse, pressEscape = t.assertEqual, t.assertTrue, t.assertFalse, t.pressEscape

return function(env)
  local MRF, MRem = env.RF, env.Rem

  do
    local S = assert(loadfile("tools/addon/timeline_harness.lua"))(t, env)
    local Window, Edit, Canvas, E, TM, PM, near = S.Window, S.Edit, S.Canvas, S.E, S.TM, S.PM, S.near
    local open, line, pointAt, chipAt, fire, frame = S.open, S.line, S.pointAt, S.chipAt, S.fire, S.frame
    local click, dragBy, release, key, editTest = S.click, S.dragBy, S.release, S.key, S.editTest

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
      assertEqual(S.writes, 0)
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
      S.held = true
      fire("OnMouseDown", "LeftButton")
      pointAt(x + 3, y)
      frame()
      assertFalse(Edit.IsDragging(), "not before 4 px")
      pointAt(x + 20 * state.view.pps, y)
      frame()
      assertTrue(Edit.IsDragging())
      for _ = 1, 5 do frame() end
      assertEqual(S.writes, 0)
      assertEqual(S.reloads, 0)
      release()
      assertFalse(Edit.IsDragging())
      assertEqual(S.writes, 1)
      assertEqual(S.reloads, 1)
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
      S.shift = true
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
        { "button lost", function() S.held = false frame() frame() end },
        { "released outside", function()
          S.at[1] = S.at[1] + 5000
          S.held = false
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
        assertEqual(S.writes, 0, stop[1])
        assertEqual(S.reloads, 0, stop[1])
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
      S.held = true
      fire("OnMouseDown", "LeftButton")
      pointAt(Canvas.NAMES_W + state.view.width - 2, y)
      local from = state.view.from
      for _ = 1, 10 do frame(0.05) end
      assertTrue(state.view.from > from)
      release()
      assertEqual(S.writes, 1)
    end)

    editTest("6.1b edit: new data during a drag waits for the drop; a removed line cancels it", function()
      local _, ui = open()
      dragBy("cd:a", 25)
      _G.RoomForty_Data.plans[1].cds.c = { row = "r1", spellId = 642, t = 300, timer = "pull", note = "New" }
      MRF.FireCallback("PLAN_UPDATED", 3420, 16)
      assertTrue(Edit.IsDragging())
      assertEqual(line("cd:c"), nil, "not redrawn under the drag")
      release()
      assertEqual(S.writes, 1)
      assertTrue(line("cd:c") ~= nil)
      near(line("cd:a").absT, 65)

      open()
      dragBy("cd:a", 25)
      _G.RoomForty_Data.plans[1].cds.a = nil
      MRF.FireCallback("PLAN_UPDATED", 3420, 16)
      assertFalse(Edit.IsDragging())
      assertEqual(line("cd:a"), nil)
      release()
      assertEqual(S.writes, 0)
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
      assertEqual(S.writes, 3)
      assertEqual(S.reloads, 3)

      assertTrue(key("Z"), "Z without Ctrl is the game's")
      S.ctrl = true
      S.focus = {}
      assertTrue(key("Z"), "typing somewhere")
      S.focus = nil
      assertTrue(key("S"), "other combos are the game's")
      assertFalse(key("Z"))
      assertFalse(line("cd:a").hidden)
      assertTrue(line("cd:a").muted)
      assertFalse(key("Z"))
      assertFalse(line("cd:a").muted)
      near(line("cd:a").absT, 50)
      assertFalse(key("Y"))
      assertTrue(line("cd:a").muted)
      S.shift = true
      assertFalse(key("Z"), "Ctrl+Shift+Z redoes")
      assertTrue(line("cd:a").hidden)
      S.shift, S.ctrl = false, false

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
      S.ctrl = true
      local before = S.writes
      key("Z")
      assertEqual(S.writes, before, "nothing in combat")
      _G.InCombatLockdown = function() return false end
    end)

    editTest("6.1b edit: a refused undo says why in a sentence", function()
      local _, ui = open()
      S.ctrl = true
      key("Z")
      assertEqual(ui.help:GetText(), "Nothing to undo.")
      S.ctrl = false
      dragBy("cd:a", 10)
      release()
      PM.ClearBoss(ui.model.bossKey, ui.model.db)
      Window.Rebuild()
      S.writes = 0
      S.ctrl = true
      key("Z")
      assertEqual(S.writes, 0)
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
      S.writes = 0
      w.orphanRows[1].button:Fire("OnClick")
      assertEqual(S.writes, 1)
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
      assertEqual(S.writes, 0)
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
      S.ctrl = true
      assertFalse(down("Z"))
      assertTrue(up("Z"), "after key-up")
      _G.IsAltKeyDown = function() return true end
      assertTrue(down("Z"), "with Alt it is the game's")
      assertTrue(down("Y"))
      _G.IsAltKeyDown = function() return false end
      S.ctrl = false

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
      S.ctrl = true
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
      S.writes = 0
      dragBy("cd:a", 10)
      S.ctrl = true
      key("Z")
      assertEqual(S.writes, 0, "not under a drag")
      assertTrue(Edit.IsDragging())
      release()
      assertEqual(S.writes, 1)

      _G.RoomForty_Data.plans[1].cds.a = nil
      _G.RoomForty_Data.plans[1].planRev = 6
      MRF.FireCallback("PLAN_UPDATED", 3420, 16)
      local orphan = ui.model.orphans[1].id
      S.writes = 0
      Edit.ToggleSimulate()
      assertTrue(Edit.IsSimulating())
      assertFalse(Edit.Frames().undoBtn._enabled)
      key("Z")
      Edit.Undo()
      Edit.Redo()
      Edit.Dismiss(orphan)
      assertEqual(S.writes, 0, "locked while it plays")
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
      assertEqual(S.writes, 0)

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
        assertEqual(S.writes, 0, how)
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
      S.held = true
      w.ruler:Fire("OnMouseDown", "LeftButton")
      pointAt(Canvas.NAMES_W + TM.TimeToX(state.view, 180), -10)
      w.ruler:Fire("OnUpdate")
      S.held = false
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
      assertEqual(S.writes, 0)
    end)
  end
end
