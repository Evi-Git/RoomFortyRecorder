-- HUD, settings and test modes, on mocked frames.
local t = ...
local assertEqual, assertTrue, assertFalse, test = t.assertEqual, t.assertTrue, t.assertFalse, t.test
local loadAddonFile, bigPlanData, tickGarbage, pressEscape = t.loadAddonFile, t.bigPlanData, t.tickGarbage, t.pressEscape

return function(env)
  local MRF, MRem, mockUIParent = env.RF, env.Rem, env.parent

  test("Mocked IsWoW C13: CreateWindowShell hides before hooking OnHide", function()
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
  end)

  test("Mocked IsWoW C3/C13/C18: Preview vs live HUD positions match pixel-for-pixel & respect core.snapSize", function()
    MRF.Profile.SetOverride("core.snapGrid", true)
    MRF.Profile.SetOverride("core.snapSize", 12)

    MRF.Preview.Enter()
    -- C13: the first click opens the sizes and they stay; the second closes them
    local barsPreview = MRF.Preview.GetAnchorFrame("bars")
    MRF.Preview.Select("bars")
    _G.RoomFortyMoveBar.sizesBtn:Fire("OnClick")
    assertEqual(MRF.Preview.GetOpenSizesId(), "bars")
    _G.RoomFortyMoveBar.sizesBtn:Fire("OnClick")
    assertEqual(MRF.Preview.GetOpenSizesId(), nil)

    -- C18: drag Bars anchor in Preview to (left=413, top=805) -> relative to (960, 540) = (-547, +265)
    -- Snapped to core.snapSize=12 -> (-552, +264)
    barsPreview:ClearAllPoints()
    barsPreview._dragL = 413
    barsPreview._dragT = 805
    barsPreview.box:Fire("OnDragStop")
    local savedBars = MRF.Profile.GetAnchor("remindersBars")
    assertEqual(savedBars.point, "TOPLEFT")
    assertEqual(savedBars.x, -552)
    assertEqual(savedBars.y, 264)

    -- Record Preview sample #1 rect for all 5 groups
    local previewRects = {}
    local groupIds = { "bars", "icons", "text", "circles", "note" }
    for _, gid in ipairs(groupIds) do
      local af = MRF.Preview.GetAnchorFrame(gid)
      local target = af.samples[1]
      previewRects[gid] = { l = target:GetLeft(), t = target:GetTop() }
    end

    MRF.Preview.Exit()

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

    -- C24: growing up or sideways, the box still stands around every sample
    for _, grow in ipairs({ "UP", "LEFT", "RIGHT", "DOWN" }) do
      local flat = (grow == "LEFT" or grow == "RIGHT") and "DOWN" or grow -- bars and text only stack
      MRF.Profile.SetOverride("reminders.growth", flat)
      MRF.Profile.SetOverride("reminders.textGrowth", flat)
      MRF.Profile.SetOverride("reminders.iconGrowth", grow)
      MRF.Profile.SetOverride("reminders.circleGrowth", grow)
      MRF.Preview.Enter()
      for _, gid in ipairs({ "bars", "icons", "text", "circles" }) do
        local af = MRF.Preview.GetAnchorFrame(gid)
        local l, t = af.box:GetLeft(), af.box:GetTop()
        local right, bottom = l + af.box:GetWidth(), t - af.box:GetHeight()
        for i, item in ipairs(af.samples) do
          local name = gid .. " " .. grow .. " " .. i
          assertTrue(item:GetLeft() >= l and item:GetTop() <= t, name .. ": top left")
          assertTrue(item:GetLeft() + item:GetWidth() <= right, name .. ": right")
          local under = gid == "icons" and 14 or 0 -- the name below it
          assertTrue(item:GetTop() - item:GetHeight() - under >= bottom, name .. ": bottom")
        end
        local tagTop, tagLeft = af.tag:GetTop(), af.tag:GetLeft()
        assertTrue(tagTop - af.tag:GetHeight() >= t or tagTop <= bottom, gid .. " " .. grow .. ": the name stands outside")
        -- Growing another way, these boxes lie on top of each other: no corner may be free.
        for _, other in ipairs(grow == "DOWN" and { "bars", "icons", "text", "circles" } or {}) do
          local o = MRF.Preview.GetAnchorFrame(other).box
          local apart = tagTop - af.tag:GetHeight() >= o:GetTop() or tagTop <= o:GetTop() - o:GetHeight()
            or tagLeft >= o:GetLeft() + o:GetWidth() or tagLeft + af.tag:GetWidth() <= o:GetLeft()
          assertTrue(apart, gid .. " " .. grow .. ": its name covers " .. other)
        end
      end
      MRF.Preview.Exit()
    end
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

  test("Mocked IsWoW C8/C10/C15/C17/C19: Slider revert, Reset confirm, Delete btn, X and Y Esc/Enter & locked hover", function()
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

    -- C17: the X box clears focus on Enter and cancels on Esc without committing
    MRF.Preview.Enter()
    MRF.Preview.Select("bars")
    local insp = _G.RoomFortyMoveBar
    local beforeAnchor = MRF.Profile.GetAnchor("remindersBars")
    insp.xBox:SetFocus()
    insp.xBox:SetText("999")
    insp.xBox:Fire("OnEscapePressed")
    assertFalse(insp.xBox:HasFocus())
    assertEqual(MRF.Profile.GetAnchor("remindersBars").x, beforeAnchor.x, "Esc must not commit typed X")

    insp.xBox:SetFocus()
    insp.xBox:SetText("-100")
    insp.xBox:Fire("OnEnterPressed")
    assertFalse(insp.xBox:HasFocus(), "Enter must clear focus from the X box")
    assertEqual(MRF.Profile.GetAnchor("remindersBars").x, -100)
    MRF.Preview.Exit()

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
    assertEqual(used("window"), "Interface\\AddOns\\RoomForty\\Media\\Fonts\\Outfit.ttf")
    assertEqual(used("hud"), "Interface\\AddOns\\RoomForty\\Media\\Fonts\\Outfit.ttf")
    P.SetOverride("core.hudFont", "Friz Quadrata TT")
    assertEqual(used("hud"), "Fonts\\FRIZQT__.TTF")
    assertTrue(string.find(used("window"), "Outfit", 1, true) ~= nil)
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
    assertTrue(n.Outfit == 1 and n["Friz Quadrata TT"] and n.Naowh == #list)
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
    assertEqual(ours, 18)
    local handle = io.open("assets/addon/RoomForty/Media/Fonts/OFL.txt", "rb")
    local license = handle:read("*a")
    handle:close()
    for name in pairs(n) do
      if string.find(Theme.GetFont(name), "Media", 1, true) then
        assertTrue(string.find(license, name .. " (", 1, true) ~= nil, name .. " in OFL.txt")
      end
    end

    -- Rows made for a longer list of ticks stay away from a list with one choice (#370 A1).
    local shared, many = MRF.Widgets.CreateDropdown(_G.UIParent, {}), {}
    for i = 1, 14 do many[i] = { "o" .. i, "Option " .. i } end
    shared:SetMulti(true)
    shared:SetOptions(many)
    shared:Fire("OnClick")
    local function up()
      local n = 0
      for _, r in ipairs(shared.menu._rows) do
        if r:IsShown() then n = n + 1 end
      end
      return n
    end
    assertEqual(up(), 14)
    MRF.Widgets.CloseAllDropdowns()
    shared:SetMulti(false)
    for i = 15, 30 do many[i] = { "o" .. i, "Option " .. i } end
    shared:SetOptions(many)
    shared:Fire("OnClick")
    assertEqual(up(), 11, "ten in view and one on its way in")
    MRF.Widgets.CloseAllDropdowns()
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
    MRF.Preview.Exit()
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

  test("/tk move, preview and unlock are one mode, and Escape closes one layer at a time", function()
    local slash = _G.SlashCmdList.ROOMFORTY
    slash("preview")
    MRF.Preview.Select("circles")
    _G.RoomFortyMoveBar.sizesBtn:Fire("OnClick")
    assertEqual(MRF.Preview.GetOpenSizesId(), "circles")
    pressEscape()
    assertEqual(MRF.Preview.GetOpenSizesId(), nil)
    assertTrue(MRF.Preview.IsActive(), "the first Escape only closes the sizes")
    pressEscape()
    assertFalse(MRF.Preview.IsActive())
    slash("move")
    slash("move cancel")
    assertFalse(MRF.Preview.IsActive())
    slash("preview cancel")
    assertFalse(MRF.Preview.IsActive(), "cancel never opens it")
    slash("unlock")
    slash("unlock")
    assertTrue(MRF.Preview.IsActive())
    slash("lock")
    assertFalse(MRF.Preview.IsActive())
    slash("unlock")
    pressEscape()
    assertFalse(MRF.Preview.IsActive())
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
    assertEqual(btn.label:GetText(), "Play a test")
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

    -- Another raid of the same size, joined while glows were off.
    names = { raid1 = "Tankadin", raid2 = "Healera" }
    events:Fire("OnEvent", "GROUP_ROSTER_UPDATE")
    names = { raid1 = "SECRET", raid2 = "SECRET" }
    assertEqual(Glow.FindUnit("Healera"), "raid2")
    MRF.Profile.SetOverride("reminders.glowUnits", false)
    events:Fire("OnEvent", "GROUP_ROSTER_UPDATE")
    MRF.Profile.SetOverride("reminders.glowUnits", true)
    assertEqual(Glow.FindUnit("Healera"), nil, "who was there before says nothing")
    MRF.Profile.ResetToGuildDefault("reminders.glowUnits")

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
    MRF.Preview.Exit()
    assertFalse(sample:IsShown())
    MRF.Profile.ResetActiveProfileOverrides()
  end)
end
