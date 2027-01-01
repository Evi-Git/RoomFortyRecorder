-- 6.9c: Move on screen, and the preview on the Reminders page. Run by test_lua.lua.

local t = ...
local test, assertEqual, assertTrue, assertFalse = t.test, t.assertEqual, t.assertTrue, t.assertFalse

t.mocked(function(env)
  local RF = env.RF
  local P, S, M = RF.Profile, RF.Settings, RF.Preview

  local function window() return _G.RoomFortySettingsFrame end
  local function bar() return _G.RoomFortyMoveBar end
  local function stage(id) return M.GetAnchorFrame(id) end
  local function shown(id) return stage(id) ~= nil and stage(id):IsShown() end
  local function reset()
    M.Exit()
    P.ResetActiveProfileOverrides()
    for _, def in ipairs(M.GetAnchorConfigs()) do P.ResetAnchor(def.anchorKey) end
    if window() then window():Hide() end
  end
  local function inCombat(fn)
    local real = _G.InCombatLockdown
    _G.InCombatLockdown = function() return true end
    local ok, err = pcall(fn)
    _G.InCombatLockdown = real
    if not ok then error(err, 0) end
  end

  test("Move on screen: the window steps aside and comes back on its page, with Done and with Escape", function()
    reset()
    S.Open("sound")
    window().moveBtn:Fire("OnClick")
    assertFalse(window():IsShown())
    assertTrue(M.IsActive() and bar():IsShown())
    bar().doneBtn:Fire("OnClick")
    assertFalse(M.IsActive() or bar():IsShown())
    assertTrue(window():IsShown())
    assertEqual(window().pageHead.title:GetText(), "Sound and voice")

    window().searchBox:SetText("feast")
    window().searchBox:Fire("OnTextChanged", true)
    window().moveBtn:Fire("OnClick")
    bar():Hide() -- as the game does on Escape
    assertFalse(M.IsActive())
    assertTrue(window():IsShown())
    assertEqual(window().searchBox:GetText(), "feast", "a search stays too")

    window():Hide()
    _G.SlashCmdList.ROOMFORTY("move")
    bar().doneBtn:Fire("OnClick")
    assertFalse(window():IsShown(), "it wasn't open before")
    reset()
  end)

  test("Move on screen: a fight ends it, and neither its start nor its end opens the window", function()
    reset()
    S.Open("note")
    inCombat(function()
      window().moveBtn:Fire("OnClick")
      assertTrue(window():IsShown() and not M.IsActive(), "not in a fight")
    end)
    window().moveBtn:Fire("OnClick")
    stage("note").box:Fire("OnDragStart")
    inCombat(function()
      M.Exit() -- PLAYER_REGEN_DISABLED
      assertFalse(shown("note") or bar():IsShown() or window():IsShown())
      local at = P.GetAnchor("raidNote", nil)
      stage("note").box:Fire("OnDragStop")
      assertEqual(P.GetAnchor("raidNote", nil), at, "a drag the fight cut short saves nothing")
    end)
    assertFalse(window():IsShown())
    -- The next time counts from nothing.
    M.Enter()
    M.Done()
    assertFalse(window():IsShown())
    reset()
  end)

  test("Move on screen: /tk, a page or a test while it is up ends it", function()
    reset()
    M.Enter()
    S.Toggle()
    assertTrue(window():IsShown() and not M.IsActive())
    window().moveBtn:Fire("OnClick")
    S.Open("version")
    assertTrue(window():IsShown() and not M.IsActive())
    window().moveBtn:Fire("OnClick")
    RF.FireCallback("RUN_LIVE_TEST")
    assertFalse(M.IsActive() or window():IsShown(), "the test has the screen for itself")
    RF.FireCallback("RUN_LIVE_TEST", "cancel")
    reset()
  end)

  test("Move on screen: what is off isn't there, unless you come from its page, and then it says so", function()
    reset()
    P.SetOverride("qol.battleRes", false)
    P.SetOverride("note.enabled", false)
    M.Enter()
    assertTrue(shown("text") and shown("bars") and shown("notice") and shown("ready") and shown("break"))
    assertFalse(shown("note") or shown("battleRes"))
    assertEqual(M.GetSelectedId(), "text")
    P.SetOverride("note.enabled", true)
    assertTrue(shown("note"), "switched on meanwhile")
    assertFalse(shown("battleRes"), "still off")
    M.Exit()
    S.Open("fight")
    window().moveBtn:Fire("OnClick")
    assertEqual(M.GetSelectedId(), "battleRes")
    assertTrue(shown("battleRes") and shown("combatTimer"))
    assertEqual(stage("battleRes").tag.label:GetText(), "Battle res (off)")
    assertEqual(stage("ready").tag.label:GetText(), "Ready check")
    M.Exit()
    P.SetOverride("reminders.displayMode", "circle")
    S.Open("reminders")
    window().moveBtn:Fire("OnClick")
    assertEqual(M.GetSelectedId(), "circles", "the style you use")
    reset()
  end)

  test("Move on screen: arrows go along the grid, Shift by one pixel, and without the grid by one and ten", function()
    reset()
    M.Enter()
    M.Select("text") -- 0, 225
    local function at()
      return bar().xBox:GetText() .. " " .. bar().yBox:GetText()
    end
    local arrows, shift = bar().arrows, false
    local real = _G.IsShiftKeyDown
    _G.IsShiftKeyDown = function() return shift end
    assertEqual(at(), "0 225")
    assertFalse(bar().backBtn._enabled, "it stands where it was")
    arrows.up:Fire("OnClick")
    assertEqual(at(), "0 230")
    arrows.up:Fire("OnClick")
    arrows.left:Fire("OnClick")
    assertEqual(at(), "-10 240")
    shift = true
    arrows.right:Fire("OnClick")
    assertEqual(at(), "-9 240")
    shift = false
    arrows.left:Fire("OnClick")
    assertEqual(at(), "-10 240")
    bar().snapBtn:Fire("OnClick")
    assertFalse(P.Get("core.snapGrid"))
    arrows.down:Fire("OnClick")
    assertEqual(at(), "-10 239")
    shift = true
    arrows.down:Fire("OnClick")
    assertEqual(at(), "-10 229")
    _G.IsShiftKeyDown = real
    local saved = P.GetAnchor("remindersText", nil)
    assertEqual(saved.x .. " " .. saved.y, "-10 229")
    bar().backBtn:Fire("OnClick")
    assertEqual(at(), "0 225")
    assertEqual(P.GetAnchor("remindersText", nil), nil)
    P.SetOverride("core.snapSize", 4)
    assertEqual(bar().snapBtn.label:GetText(), "Snap to 4 px")
    reset()
  end)

  test("Move on screen: a box is dragged by itself or its name, and the live display follows", function()
    reset()
    M.Enter()
    for _, part in ipairs({ "box", "tag" }) do
      stage("break")[part]:Fire("OnMouseDown")
      assertEqual(M.GetSelectedId(), "break")
      stage("break")[part]:Fire("OnDragStart")
      stage("break"):ClearAllPoints()
      stage("break")._dragL, stage("break")._dragT = 700, 603
      stage("break")[part]:Fire("OnDragStop")
      local at = P.GetAnchor("breakBar", nil)
      assertEqual(at.point .. " " .. at.x .. " " .. at.y, "TOP -130 60")
      assertEqual(_G.RoomFortyBreakBar:GetTop(), 600)
      P.ResetAnchor("breakBar")
      M.Select("text")
    end
    -- The bar makes room for one that stands at the bottom.
    local point = bar():GetPoint()
    assertEqual(point, "BOTTOM")
    M.Select("break")
    M.SetPosition(0, -1030) -- from the top of the screen
    point = bar():GetPoint()
    assertEqual(point, "TOP")
    M.Select("text")
    point = bar():GetPoint()
    assertEqual(point, "BOTTOM")
    reset()
  end)

  test("Move on screen: the ready check and the break timer show a sample, and the real ones after it", function()
    reset()
    RF.ReadyCheck.ShowAuditBar()
    local live, breakBar = _G.RoomFortyReadyCheckBar, _G.RoomFortyBreakBar
    assertTrue(live:IsShown())
    RF.EncounterBus.StartBreak(60, "Officer-Area52")
    assertTrue(breakBar:IsShown())
    M.Enter()
    assertFalse(breakBar:IsShown() or live:IsShown())
    RF.Break.Refresh()
    assertFalse(breakBar:IsShown(), "nothing brings it back meanwhile")
    assertEqual(stage("break").samples[1].timer:GetText(), "4:12")
    RF.ReadyCheck.ShowAuditBar()
    assertFalse(live:IsShown(), "a ready check meanwhile")
    assertTrue(stage("ready").samples[1].chips[1]:IsShown())
    M.Select("ready")
    assertFalse(bar().sizesBtn._enabled, "it has no sizes")
    M.Exit()
    assertTrue(breakBar:IsShown(), "the break goes on")
    RF.EncounterBus.StartBreak(0, "Officer-Area52")
    assertFalse(breakBar:IsShown())
    reset()
  end)

  test("Move on screen: Size and look follows the picked box, and every change shows at once", function()
    reset()
    M.Enter()
    M.Select("bars")
    bar().sizesBtn:Fire("OnClick")
    local sizes = _G.RoomFortyMoveSizes
    local before = stage("bars").box:GetWidth()
    local says = stage("text").samples[2].label:GetText()
    P.SetOverride("reminders.barWidth", 400)
    assertEqual(stage("bars").box:GetWidth(), before + 132)
    assertEqual(stage("text").samples[2].label:GetText(), says, "a change doesn't make the numbers jump")
    M.Select("icons")
    assertEqual(M.GetOpenSizesId(), "icons")
    assertEqual(sizes.titleText:GetText(), "Reminder icons")
    M.Select("break")
    assertEqual(M.GetOpenSizesId(), nil)
    -- The settings that are nowhere else.
    local there = {}
    for _, def in ipairs(M.GetAnchorConfigs()) do
      for _, row in ipairs(def.rows) do there[row.key] = true end
    end
    for _, key in ipairs({ "barSpacing", "iconGrowth", "iconSpacing", "iconFontSize", "iconTimerSize", "textFontSize",
      "textGrowth", "textSpacing", "circleGrowth", "circleSpacing", "circleFontSize",
      "groupIconsEnabled", "groupTextEnabled", "groupBarsEnabled", "groupCirclesEnabled" }) do
      assertTrue(there["reminders." .. key], key)
    end
    assertTrue(there["note.width"])
    reset()
  end)

  test("Move on screen: each reminder style has its switch in Size and look, and says when it is off (#377 A1)", function()
    for _, c in ipairs({ { "icons", "Icons" }, { "text", "Text" }, { "bars", "Bars" }, { "circles", "Circles" } }) do
      local id, key = c[1], "reminders.group" .. c[2] .. "Enabled"
      reset()
      M.Enter()
      M.Select(id)
      bar().sizesBtn:Fire("OnClick")
      local toggle = nil
      for i, spec in ipairs(_G.RoomFortyMoveSizes.def.rows) do
        if spec.key == key then toggle = _G.RoomFortyMoveSizes.rows[i].toggle end
      end
      assertTrue(toggle ~= nil and toggle:IsShown(), key)
      toggle:Fire("OnClick")
      assertEqual(P.Get(key), false)
      assertTrue(shown(id) and string.find(stage(id).tag.label:GetText(), "(off)", 1, true) ~= nil, id .. " says it is off")
      M.Exit()
      M.Enter()
      M.Select("note")
      assertEqual(shown(id), id == "text", "off, so it isn't there, unless it is your style")
      M.Exit()
      S.Open("reminders")
      window().moveBtn:Fire("OnClick")
      assertTrue(shown(id), "from its page it is, to switch it on again")
    end
    reset()
  end)

  test("Move on screen: another profile fills Size and look again, and gets nothing typed for the one before (#377 A2)", function()
    reset()
    local before = P.GetActiveProfileName()
    P.SetOverride("reminders.barWidth", 400)
    M.Enter()
    M.Select("bars")
    bar().sizesBtn:Fire("OnClick")
    local slider = _G.RoomFortyMoveSizes.rows[1].slider
    assertEqual(slider:GetValue(), 400)
    slider.editBox:SetFocus()
    slider.editBox:SetText("350")
    P.SelectProfile("Move test")
    assertEqual(M.GetOpenSizesId(), "bars")
    assertEqual(slider:GetValue(), P.Get("reminders.barWidth"))
    slider.editBox:ClearFocus()
    assertEqual(P.GetActiveProfile().overrides["reminders.barWidth"], nil)
    M.Exit()
    P.SelectProfile(before)
    assertEqual(P.Get("reminders.barWidth"), 400)
    P.DeleteProfile("Move test")
    reset()
  end)

  test("Move on screen: X and Y save a number that changed, with Done too, but not when a fight cuts in (#377 A3)", function()
    reset()
    M.Enter()
    M.Select("text") -- 0, 225
    local x = bar().xBox
    x:SetFocus()
    x:ClearFocus()
    assertEqual(P.GetAnchor("remindersText", nil), nil, "only looked at")
    assertFalse(bar().backBtn._enabled)
    x:SetFocus()
    x:SetText("abc")
    x:ClearFocus()
    assertEqual(x:GetText(), "0")
    assertEqual(P.GetAnchor("remindersText", nil), nil)
    x:SetFocus()
    x:SetText("4")
    M.Exit() -- PLAYER_REGEN_DISABLED
    assertEqual(P.GetAnchor("remindersText", nil), nil, "half a number")
    M.Enter()
    M.Select("text")
    assertEqual(x:GetText(), "0")
    x:SetFocus()
    x:SetText("40")
    bar().doneBtn:Fire("OnClick")
    assertEqual(P.GetAnchor("remindersText", nil).x, 40, "Done keeps it")
    reset()
  end)

  test("Move on screen: a size half typed when a fight begins isn't saved, and with Done it is (#377 C1)", function()
    reset()
    local function typeWidth(text)
      M.Enter()
      M.Select("bars")
      bar().sizesBtn:Fire("OnClick")
      local box = _G.RoomFortyMoveSizes.rows[1].slider.editBox
      box:SetFocus()
      box:SetText(text)
    end
    typeWidth("3")
    M.Exit() -- PLAYER_REGEN_DISABLED
    assertEqual(P.GetActiveProfile().overrides["reminders.barWidth"], nil)
    typeWidth("352")
    bar().doneBtn:Fire("OnClick")
    assertEqual(P.Get("reminders.barWidth"), 352)
    typeWidth("360")
    _G.RoomFortyMoveSizes:Hide()
    assertEqual(P.Get("reminders.barWidth"), 360, "closing only the panel keeps it")
    reset()
  end)

  test("Move on screen: a style switched off there stays until you leave, to switch it on again (#377 C2)", function()
    reset()
    M.Enter()
    M.Select("icons")
    bar().sizesBtn:Fire("OnClick")
    local rows = _G.RoomFortyMoveSizes.rows
    rows[#_G.RoomFortyMoveSizes.def.rows].toggle:Fire("OnClick")
    assertFalse(P.Get("reminders.groupIconsEnabled"))
    M.Select("bars")
    P.SetOverride("reminders.barWidth", 300) -- draws everything again
    assertTrue(shown("icons"))
    assertEqual(stage("icons").tag.label:GetText(), "Reminder icons (off)")
    M.Exit()
    M.Enter()
    assertFalse(shown("icons"))
    -- A number that is saved by picking another group is still this one's (C3).
    reset()
    P.SetOverride("reminders.displayMode", "bar")
    P.SetOverride("reminders.groupBarsEnabled", false)
    M.Enter()
    bar().sizesBtn:Fire("OnClick")
    local box = rows[1].slider.editBox
    box:SetFocus()
    box:SetText("352")
    M.Select("note") -- its first row is a dropdown
    assertEqual(P.Get("reminders.barWidth"), 352)
    assertTrue(shown("bars"))
    reset()
  end)

  test("Move on screen: a notice meanwhile doesn't cover the sample, and its test ends the mode (#377 A4)", function()
    reset()
    local notices = RF.QoL.Consumables
    local live = notices.GetBanner()
    local real = _G.C_Timer
    _G.C_Timer = { After = function() end } -- its seconds don't run out here
    M.Enter()
    assertTrue(notices.HandleCommsDrop({ k = "feast", s = 1259659, n = "x", c = "x" }, "Sender-Area52", 5000))
    assertFalse(live:IsShown())
    assertTrue(shown("notice"))
    notices.HandleTestCommand("")
    assertFalse(M.IsActive())
    assertTrue(live:IsShown())
    notices.HandleTestCommand("cancel")
    _G.C_Timer = real
    notices.ResetForTests()
    reset()
  end)

  test("Move on screen: a menu left open goes with its group, and a fight right after Done opens nothing (#377 A6)", function()
    reset()
    M.Enter()
    M.Select("bars")
    bar().sizesBtn:Fire("OnClick")
    local function openMenu()
      for i, spec in ipairs(_G.RoomFortyMoveSizes.def.rows) do
        if spec.kind == "dropdown" then _G.RoomFortyMoveSizes.rows[i].dropdown:Fire("OnClick") end
      end
      assertTrue(_G.RoomFortyDropdownCatcher:IsShown())
    end
    openMenu()
    M.Select("icons") -- its dropdown is the same frame
    assertFalse(_G.RoomFortyDropdownCatcher:IsShown())
    openMenu()
    M.Exit()
    assertFalse(_G.RoomFortyDropdownCatcher:IsShown())

    S.Open("note")
    window().moveBtn:Fire("OnClick")
    local real, later = _G.C_Timer, {}
    _G.C_Timer = { After = function(_, fn) later[#later + 1] = fn end }
    M.Done()
    _G.C_Timer = real
    inCombat(function()
      for _, fn in ipairs(later) do fn() end
    end)
    assertFalse(window():IsShown())
    reset()
  end)

  test("Reminders page: the preview has the style and sizes you picked, and is drawn only on a change", function()
    reset()
    S.Open("reminders")
    local look = window().content.reminders
    local function still(id) return look.stage.stills[id] end
    assertTrue(look:IsShown() and still("text"):IsShown())
    assertTrue(string.find(still("text").samples[1].label:GetText(), "Barrier  |cff38bdf8(6)", 1, true) ~= nil)
    assertTrue(string.find(still("text").samples[2].label:GetText(), "|cfff87171(2.4)", 1, true) ~= nil, "its last seconds")
    for _, frame in ipairs({ look, look.stage, still("text"), still("text").samples[1] }) do
      assertEqual(frame:GetScript("OnUpdate"), nil)
    end
    P.SetOverride("reminders.iconGlow", false)
    assertTrue(string.find(still("text").samples[2].label:GetText(), "|cff38bdf8(2.4)", 1, true) ~= nil, "no highlight, no red")
    P.SetOverride("reminders.iconGlow", true)
    P.SetOverride("reminders.decimalsThreshold", 0)
    assertTrue(string.find(still("text").samples[2].label:GetText(), "(3)", 1, true) ~= nil)

    P.SetOverride("reminders.displayMode", "bar")
    assertTrue(still("bars"):IsShown())
    assertFalse(still("text"):IsShown())
    assertFalse(still("bars").samples[3]:IsShown())
    local bars = still("bars")
    -- A slider saves without drawing the page again; the preview follows.
    local slider = nil
    for _, row in ipairs(window().rowPool) do
      if row:IsShown() and row.label:GetText() == "Bar width" then slider = row.slider end
    end
    slider.editBox:SetFocus()
    slider.editBox:SetText("400")
    slider.editBox:ClearFocus()
    assertEqual(P.Get("reminders.barWidth"), 400)
    assertEqual(bars.samples[1]:GetWidth(), 400)
    assertEqual(still("bars"), bars, "the same frames")
    -- Two of these don't fit under each other: then only one shows.
    P.SetOverride("reminders.barTwoLine", true)
    P.SetOverride("reminders.fontSize", 22)
    P.SetOverride("reminders.barSpacing", 16)
    assertTrue(bars.samples[1]:IsShown())
    assertFalse(bars.samples[2]:IsShown())
    for _, c in ipairs({ { "icon", "icons" }, { "circle", "circles" } }) do
      P.SetOverride("reminders.displayMode", c[1])
      P.SetOverride("reminders." .. c[1] .. "Growth", "DOWN")
      P.SetOverride("reminders." .. c[1] .. "Size", 76)
      local s = still(c[2])
      assertTrue(s.samples[1]:IsShown() and s.samples[2]:IsShown(), c[2] .. " side by side")
      assertTrue(s.samples[1]:GetTop() <= look:GetTop() and s.samples[1]:GetTop() - s.samples[1]:GetHeight() >= look:GetTop() - look:GetHeight())
    end
    S.Open("note")
    assertFalse(look:IsShown())
    reset()
  end)
end)
