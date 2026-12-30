-- [RoomForty_Timers] Tests for the boss bars, big text and warnings. Loaded by
-- test_lua.lua; test_timers.lua calls what this returns with its fake game.

local h = ...
local test, assertEqual, assertTrue, assertFalse = h.test, h.assertEqual, h.assertTrue, h.assertFalse

return function(game)
  local RF = game.RF
  local Timers = RF.Timers
  local Display, Warnings, Choices = Timers.Display, Timers.Warnings, Timers.Choices
  local fresh, addTimer, state, advance, on, set = game.fresh, game.addTimer, game.state, game.advance, game.on, game.set

  -- Bars (or big text lines) on screen, by their place in the stack.
  local function shown(which)
    local bars, lines = Display.Shown()
    local out = {}
    for _, w in ipairs(which == "big" and lines or bars) do
      if w:IsShown() then
        assert(not out[w.slot], "two in one place")
        out[w.slot] = w
      end
    end
    return out
  end

  local function count(which)
    local n = 0
    for _ in pairs(shown(which)) do n = n + 1 end
    return n
  end

  local function keys(which)
    local out = {}
    for _, w in ipairs(shown(which)) do out[#out + 1] = tostring(w.rec and w.rec.key or "-") end
    return table.concat(out, ",")
  end

  local function offset(widget)
    local point, _, _, _, y = widget:GetPoint()
    return point .. " " .. (y == 0 and 0 or y)
  end

  test("Timer bars: soonest first, at the bottom or the top, and no more than the cap", function()
    fresh()
    on()
    set("timers.maxBars", 3)
    for id, duration in ipairs({ 40, 10, 30, 20, 50 }) do addTimer(id, duration) end
    advance(0.1)
    assertEqual(keys(), "2,4,3")
    assertEqual(offset(shown()[1]), "BOTTOM 0")
    assertEqual(offset(shown()[2]), "BOTTOM 26")
    set("timers.barGrowth", "DOWN")
    advance(0.1)
    assertEqual(offset(shown()[2]), "TOP -26")
    addTimer(6, 5)
    advance(0.1)
    assertEqual(keys(), "6,2,4")
    assertEqual(shown()[1].time:GetText(), "5")
    set("timers.decimalsThreshold", 10)
    advance(0.1)
    assertEqual(shown()[1].time:GetText(), "4.8")
  end)

  test("Timer bars: queued, paused and estimated timers look their part", function()
    fresh()
    on()
    addTimer(1, 2)
    addTimer(2, 30)
    advance(0.5)
    assertEqual(shown()[2].bar:GetAlpha(), 0.6)
    state(2, 1)
    advance(2)
    local queued, held = shown()[1], shown()[2]
    assertEqual(queued.rec.state, "queued")
    assertEqual(queued.time:GetText(), "now")
    assertEqual(queued.bar:GetValue(), 1)
    local first = queued.bar:GetAlpha()
    advance(0.25)
    assertTrue(queued.bar:GetAlpha() ~= first, "pulses")
    assertEqual(held.bar:GetAlpha(), 0.25)
    local frozen = held.time:GetText()
    advance(3)
    assertEqual(held.time:GetText(), frozen)
    state(2, 0)
    advance(1.1)
    assertEqual(shown()[2].bar:GetAlpha(), 0.6)
    assertTrue(shown()[2].time:GetText() ~= frozen)

    fresh()
    on()
    game.timeline({ { 40, 1001 } }, game.names)
    game.startBoss()
    advance(3.2)
    local row = shown()[1]
    assertEqual(row.rec.kind, "estimate")
    assertEqual(row.time:GetText(), "~37")
    assertEqual(row.name:GetText(), "Soak")
    assertEqual(row.bar:GetAlpha(), 0.3)
    assertEqual(row.name:GetAlpha(), 0.7)
    Choices.Set(3420, 1001, "bar", false)
    advance(0.1)
    assertEqual(count(), 0, "a bar you turned off")
    game.endBoss(0)
  end)

  test("Timer bars: a cast fades, a cancel goes at once, a cleared fight leaves nothing", function()
    fresh()
    on()
    addTimer(1, 20)
    addTimer(2, 30)
    advance(0.1)
    state(1, 2)
    advance(0.2)
    local fading = shown()[1]
    assertTrue(fading.leaving and fading.body:GetAlpha() < 1 and fading.body:GetAlpha() > 0)
    assertEqual(shown()[2].rec.key, 2, "the next waits for the place")
    advance(0.4)
    assertEqual(keys(), "2")
    state(2, 3)
    advance(0.15)
    assertEqual(count(), 0)
    addTimer(3, 20)
    advance(0.1)
    game.startBoss()
    game.endBoss(1)
    assertEqual(count(), 0)
    advance(0.1)
    assertEqual(game.ticking(), 0)
  end)

  test("Timer bars: the pull bar, unless BigWigs or DBM draws one", function()
    for _, bossMod in ipairs({ false, true }) do
      fresh()
      on()
      if bossMod then _G.BigWigsLoader = { RegisterMessage = function() end } end
      RF.EncounterBus.StartPull(10)
      advance(0.1)
      assertEqual(count(), bossMod and 0 or 1)
      assertEqual(count("big"), 0)
      advance(6)
      assertEqual(count("big"), 0, "Blizzard already counts the pull down")
      if not bossMod then assertEqual(shown()[1].name:GetText(), "Pull") end
    end
  end)

  test("Timer bars: hidden values go through name, icon and bar untouched", function()
    fresh()
    on()
    local name, icon, duration = game.hidden(), game.hidden(), game.hidden()
    local alpha, marks = game.hidden(), {}
    local api = _G.C_EncounterTimeline
    local r = game.hidden()
    local color = { a = alpha, GetRGB = function() return r, r, r end }
    local world = game.world()
    local realGet = api.GetEventColor
    api.GetEventColor = function() return color end
    api.GetEventTimer = function() return duration end
    api.SetEventIconTextures = function(id, mask, textures) marks[#marks + 1] = { id, mask, #textures } end
    addTimer(1, 4, { info = { spellName = name, iconFileID = icon, spellID = game.hidden(), severity = game.hidden() } })
    advance(0.2)
    api.GetEventColor = realGet
    assertTrue(world.events[1] ~= nil)
    local row, line = shown()[1], shown("big")[1]
    assertTrue(rawequal(row.name:GetText(), name))
    assertTrue(rawequal(line.name:GetText(), name))
    assertTrue(rawequal(row:GetAlpha(), alpha), "Blizzard's color says whether the bar shows")
    assertTrue(rawequal(line:GetAlpha(), alpha))
    assertEqual(#marks, 2)
    assertEqual(marks[1][1], 1)
    assertEqual(marks[1][2], 896)
    assertEqual(marks[2][2], 127)
    assertTrue(row.role[1]:IsShown())
    game.noFailures()

    api.SetEventIconTextures = nil
    set("timers.barHeight", 24)
    advance(0.1)
    assertFalse(row.role[1]:IsShown() or row.other[1]:IsShown(), "no marks without the game's help")
  end)

  local function events(levels)
    local world = game.world()
    local ids, info = {}, {}
    for i, level in ipairs(levels) do
      ids[i] = 10 + i
      info[10 + i] = { spellID = 1000 + i, severity = level or nil }
    end
    world.encounterEvents = { ids = ids, info = info }
  end

  local function highlight(id)
    local color = game.world().colors[id * 4 + 2]
    return color and color.a
  end

  test("Timer big text: only Blizzard's worst by default, and what you turn on or off", function()
    fresh()
    events({ 2, 1, false, 0 })
    on()
    assertEqual(highlight(11), nil, "critical shows")
    assertEqual(highlight(12), 0, "medium does not")
    assertEqual(highlight(13), nil, "unreadable shows")
    assertEqual(highlight(14), 0)
    assertEqual(game.world().colors[12 * 4 + 1], nil, "bars are not touched")
    assertTrue(Timers.Native.IsMild(1002))
    assertFalse(Timers.Native.IsMild(1001))
    assertFalse(Timers.Native.IsMild(9999))
    Choices.Set(3420, 1001, "emphasize", false)
    Choices.Set(3420, 1002, "emphasize", true)
    assertEqual(highlight(11), 0)
    assertEqual(highlight(12), nil)
    Choices.Set(3420, 1004, "color", { r = 1, g = 0, b = 0 })
    assertEqual(highlight(14), 0, "a color alone does not turn it on")
    assertEqual(game.world().colors[14 * 4 + 1].a, 1)
    Choices.Set(3420, 1002, "emphasize", nil)
    assertEqual(highlight(12), 0, "back to Blizzard's level")

    set("timers.big", false)
    assertEqual(highlight(12), nil)
    set("timers.big", true)
    set("timers.hideBlizzard", false)
    assertEqual(highlight(12), nil, "Blizzard's own bars are on show: left alone")
    set("timers.hideBlizzard", true)
    assertEqual(highlight(12), 0)
    RF.SetModuleEnabled("Timers", false)
    advance(0.2)
    for id = 11, 14 do assertEqual(highlight(id), nil, "undone " .. id) end

    fresh()
    events({ 1 })
    _G.BigWigsLoader = { RegisterMessage = function() end }
    on()
    assertEqual(game.calls().setColor, nil)
  end)

  test("Timer big text: hundreds of colors go to Blizzard a slice at a time", function()
    fresh()
    local levels = {}
    for i = 1, 180 do levels[i] = 1 end
    events(levels)
    on()
    local first = game.calls().setColor
    assertTrue(first < 180, "not all at once: " .. first)
    advance(0.05)
    assertTrue(game.calls().setColor - first <= 50, "at most one slice a frame")
    advance(1)
    assertEqual(game.calls().setColor, 180)
    assertEqual(highlight(190), 0)
    assertEqual(game.ticking(), 0)
    RF.SetModuleEnabled("Timers", false)
    advance(1)
    assertEqual(highlight(190), nil)
    assertEqual(highlight(11), nil)
  end)

  test("Timer big text: colors the game refuses are not tried again every frame", function()
    fresh()
    local levels = {}
    for i = 1, 180 do levels[i] = 1 end
    events(levels)
    local real, tries = _G.C_EncounterEvents.SetEventColor, 0
    _G.C_EncounterEvents.SetEventColor = function() tries = tries + 1; error("not now") end
    on()
    advance(3)
    local before = tries
    assertTrue(before >= 180, "each one tried")
    advance(3)
    assertEqual(tries, before)
    assertEqual(game.ticking(), 0)
    -- The next change tries them again.
    _G.C_EncounterEvents.SetEventColor = real
    set("timers.soonAt", 4)
    advance(1)
    assertEqual(highlight(190), 0)
  end)

  test("Timer big text: the last seconds, and with a boss mod only what you picked", function()
    fresh()
    on()
    addTimer(1, 30)
    addTimer(2, 8)
    advance(0.1)
    assertEqual(count("big"), 0)
    advance(3)
    assertEqual(keys("big"), "2")
    assertEqual(shown("big")[1].time:GetText(), "5")
    set("timers.big", false)
    advance(0.1)
    assertEqual(count("big"), 0)

    -- An estimate we can name follows the level itself.
    for _, case in ipairs({ { level = 2, lines = 1 }, { level = 1, lines = 0 }, { level = 1, pick = true, lines = 1 },
      { level = 2, pick = false, lines = 0 } }) do
      fresh()
      events({ case.level })
      on()
      Choices.Set(3420, 1001, "emphasize", case.pick)
      game.timeline({ { 7, 1001 } }, game.names)
      game.startBoss()
      advance(4)
      assertEqual(count("big"), case.lines, "level " .. case.level .. " pick " .. tostring(case.pick))
      game.endBoss(0)
    end

    for _, picked in ipairs({ false, true }) do
      fresh()
      _G.BigWigsLoader = { RegisterMessage = function() end }
      on()
      set("timers.useGuesses", true)
      if picked then Choices.Set(3420, 1001, "emphasize", true) end
      game.timeline({ { 8, 1001 } }, game.names)
      game.startBoss()
      addTimer(1, 8)
      advance(4)
      assertEqual(count("big"), picked and 1 or 0)
      game.endBoss(0)
    end
  end)

  local function warn(duration, extra)
    local info = { duration = duration, severity = 1, text = "text", casterName = "a", targetName = "b" }
    for k, v in pairs(extra or {}) do info[k] = v end
    game.fire("ENCOUNTER_WARNING", info)
  end

  test("Timer warnings: newest nearest the middle, three at most, gone when their time is up", function()
    fresh()
    on()
    warn(2, { text = "one" })
    warn(5, { text = "two" })
    local lines = Warnings.Shown()
    assertEqual(lines[1].text:GetText(), "two")
    assertEqual(offset(lines[1]), "TOP 0")
    assertEqual(offset(lines[2]), "TOP -30")
    warn(5, { text = "three" })
    warn(5, { text = "four" })
    assertEqual(#lines, 3)
    assertEqual(lines[3].text:GetText(), "two")
    advance(5.2)
    assertEqual(#lines, 0)
    advance(0.1)
    assertEqual(game.ticking(), 0)

    local hidden, a = game.hidden(), game.hidden()
    warn(2, { text = hidden, color = { a = a, GetRGB = function() return 1, 1, 1 end } })
    assertTrue(rawequal(lines[1].text:GetText(), hidden))
    assertTrue(rawequal(lines[1].text:GetAlpha(), a), "no message for it arrives as a clear color")
    warn(2, { text = "next" })
    assertEqual(lines[1].text:GetAlpha(), 1)

    set("timers.warnings", false)
    assertEqual(#lines, 0, "switched off, the ones on screen go too")
    warn(2)
    assertEqual(#lines, 0)
    set("timers.warnings", true)
    warn(9)
    game.startBoss()
    game.endBoss(1)
    assertEqual(#lines, 0)
    game.noFailures()
  end)

  test("Timer bars: switching the module off clears it all and hands Blizzard's displays back", function()
    fresh()
    local views = _G.EncounterTimeline
    on()
    assertEqual(views.TrackView.alpha, 0, "hidden by default, now that ours show")
    assertEqual(game.world().warningsShown, false)
    addTimer(1, 3)
    addTimer(2, 30)
    warn(9)
    advance(0.2)
    assertTrue(count() == 2 and count("big") == 1 and #Warnings.Shown() == 1)
    RF.SetModuleEnabled("Timers", false)
    assertEqual(count() + count("big") + #Warnings.Shown(), 0)
    assertEqual(views.TrackView.alpha, 1)
    assertEqual(views.TimerView.alpha, 1)
    assertEqual(game.world().warningsShown, true)
    advance(0.1)
    assertEqual(game.ticking(), 0)
  end)

  test("Timer bars: /tk timers test shows a bar, big text and a warning with the module off", function()
    fresh()
    SlashCmdList.ROOMFORTY("timers test")
    advance(0.1)
    assertEqual(count(), 4)
    assertEqual(#Warnings.Shown(), 1)
    assertEqual(Warnings.Shown()[1].text:GetText(), "Test warning: move out of the fire")
    advance(3.5)
    assertEqual(keys("big"), "test:smash")
    assertEqual(shown("big")[1].name:GetText(), "Test Smash")
    -- A setting changed while testing leaves the test on screen.
    set("timers.barWidth", 300)
    advance(0.1)
    assertTrue(count() >= 3)
    assertEqual(#Warnings.Shown(), 1)
    SlashCmdList.ROOMFORTY("timers test cancel")
    advance(0.15)
    assertEqual(count() + count("big") + #Warnings.Shown(), 0)
    assertEqual(game.ticking(), 0)
    game.noFailures()
  end)

  test("Timer bars: Move on screen ends the test, and the test ends Move on screen (#377 A4)", function()
    fresh()
    SlashCmdList.ROOMFORTY("timers test")
    assertTrue(Timers.Test.IsRunning())
    assertTrue(RF.Preview.Enter())
    assertFalse(Timers.Test.IsRunning())
    SlashCmdList.ROOMFORTY("timers test")
    assertTrue(Timers.Test.IsRunning())
    assertFalse(RF.Preview.IsActive())
    SlashCmdList.ROOMFORTY("timers test cancel")
    advance(0.15)
    game.noFailures()
  end)

  test("Timer bars: drawing them creates no garbage", function()
    fresh()
    on()
    for i = 1, 10 do addTimer(i, 20 + i) end
    addTimer(11, 4.9)
    advance(1)
    local function frame() Display.Update(0) end -- the clock stands: no number changes
    for _ = 1, 10 do frame() end
    collectgarbage("collect")
    collectgarbage("stop")
    local before = collectgarbage("count")
    for _ = 1, 200 do frame() end
    local grown = collectgarbage("count") - before
    collectgarbage("restart")
    assertTrue(grown < 2, string.format("200 frames allocated %.1f KB", grown))
  end)

  test("Timer bars: default places clear the reminders and each other; Move on screen has all three", function()
    local W, H = 1365, 768
    local function rect(def, name, rows, up)
      local d, w, ht = def.default, def.width, def.height
      local x = (d.relPoint == "LEFT" and -W / 2 or 0) + d.x - (d.point == "TOP" and w / 2 or 0)
      local top = (d.relPoint == "TOP" and H / 2 or 0) + d.y
      local bottom = top - ht
      local extra = ((rows or 1) - 1) * (ht + 4)
      if up then top = top + extra else bottom = bottom - extra end
      return { name = name, l = x, r = x + w, t = top, b = bottom }
    end
    local list = {}
    for key, def in pairs(RF.Mover.HUD_ANCHOR_RECTS) do list[#list + 1] = rect(def, key) end
    local ours = {
      rect(Display.ANCHORS.timersBars, "bars", 8, true),
      rect(Display.ANCHORS.timersBig, "big", 3, true),
      rect(Display.ANCHORS.timersWarnings, "warnings", 3, false),
    }
    for _, a in ipairs(ours) do
      assertTrue(a.l >= -W / 2 and a.r <= W / 2 and a.b >= -H / 2 and a.t <= H / 2, a.name .. " off screen")
      for _, b in ipairs(list) do
        assertFalse(a.l < b.r and b.l < a.r and a.b < b.t and b.b < a.t, a.name .. " covers " .. b.name)
      end
      list[#list + 1] = a
    end

    fresh()
    Display.EnsureAnchors()
    local registered = {}
    for _, key in ipairs(RF.Mover.GetRegisteredKeys()) do registered[key] = true end
    assertTrue(registered.timersBars and registered.timersBig and registered.timersWarnings)
    local groups = {}
    for _, def in ipairs(RF.Preview.GetAnchorConfigs()) do groups[def.anchorKey] = def.id end
    assertTrue(groups.timersBars and groups.timersBig and groups.timersWarnings)
    on()
    addTimer(1, 3)
    warn(9)
    advance(0.1)
    RF.Preview.Enter()
    advance(0.2)
    assertEqual(count() + count("big") + #Warnings.Shown(), 0, "the samples stand alone")
    for _, id in ipairs({ "timerBars", "timerBig", "timerWarnings" }) do
      assertTrue(RF.Preview.GetAnchorFrame(id) ~= nil, id)
    end
    RF.Preview.Exit()
    advance(0.1)
    assertEqual(count(), 1)
    game.noFailures()
    assertEqual(game.said("preview failed"), 0)
  end)
end
