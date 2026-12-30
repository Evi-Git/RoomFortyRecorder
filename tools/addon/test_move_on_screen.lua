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
      "textGrowth", "textSpacing", "circleGrowth", "circleSpacing", "circleFontSize" }) do
      assertTrue(there["reminders." .. key], key)
    end
    assertTrue(there["note.width"])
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
