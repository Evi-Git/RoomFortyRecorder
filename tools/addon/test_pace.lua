-- [RoomForty_QoL] Pace, against a stand-in for the game that refuses what the game refuses
-- with hidden values, on 12.1.7 and on 12.2. The rules are those of Blizzard's own
-- documentation: UnitDocumentation, SimpleStatusBarAPI, SimpleFontStringAPI,
-- LuaCurveObjectAPI and LuaColorCurveObjectAPI.
local t = ...
local assertEqual, assertTrue, assertFalse, test, near = t.assertEqual, t.assertTrue, t.assertFalse, t.test, t.near

local VERSIONS = { "12.1.7", "12.2" }

-- ---- Hidden values ---------------------------------------------------------

local base = newproxy(true)
for _, op in ipairs({ "__eq", "__lt", "__le", "__concat", "__add", "__sub", "__mul", "__div", "__mod", "__pow", "__unm",
  "__call", "__index", "__newindex", "__tostring", "__len" }) do
  getmetatable(base)[op] = function() error("touched a hidden value", 2) end
end
local inside = setmetatable({}, { __mode = "k" }) -- what is in one, and its marks (12.2)

local function hide(value, ...)
  local h, marks = newproxy(base), {}
  for _, mark in ipairs({ ... }) do marks[mark] = true end
  inside[h] = { value = value, marks = marks }
  return h
end

local function isHidden(value)
  return type(value) == "userdata" and inside[value] ~= nil
end

-- What you would see. Only the tests may look.
local function look(value)
  if isHidden(value) then return inside[value].value end
  return value
end

-- The calls that take a hidden value, and the mark it needs since 12.2. Every other call is
-- refused here, also the few the game would allow.
local TAKES = {
  SetValue = "Scalar", SetMinMaxValues = "Scalar", SetStatusBarColor = "Color", SetTextColor = "Color",
  SetText = "any", SetFormattedText = "any",
}

local function checkArguments(g, name, needs, ...)
  for i = 1, select("#", ...) do
    local value = select(i, ...)
    if isHidden(value) then
      assert(needs, name .. " takes no hidden value")
      assert(not g.refuse[name], name .. " refused")
      assert(not g.marks or needs == "any" or inside[value].marks[needs], name .. " wants a value marked " .. tostring(needs))
    end
    if needs == "Scalar" or needs == "Color" then assert(type(look(value)) == "number", name .. " wants numbers") end
  end
end

-- One of Blizzard's widgets: our mock, with the game's rules in front of every method.
local function strict(g, widget)
  g.theirs[widget] = true
  for name, fn in pairs(widget) do
    if type(fn) == "function" then
      widget[name] = function(self, ...)
        checkArguments(g, name, TAKES[name], ...)
        return fn(self, ...)
      end
    end
  end
  function widget.SetFormattedText(self, format, ...)
    checkArguments(g, "SetFormattedText", "any", ...)
    local args, any = { ... }, false
    for i = 1, #args do
      any = any or isHidden(args[i])
      args[i] = look(args[i])
    end
    local text = string.format(format, unpack(args))
    self:SetText(any and hide(text) or text)
  end
  function widget.SetValue(self, value) -- the mock compares it with the last one
    checkArguments(g, "SetValue", "Scalar", value)
    self._val = value
  end
  for _, name in ipairs({ "CreateTexture", "CreateFontString" }) do
    local make = widget[name]
    if make then widget[name] = function(...) return strict(g, make(...)) end end
  end
  return widget
end

-- A curve of the game's. Between two points it is a straight line, past the ends flat.
local function newCurve(g, isColor)
  local c, points, linear = {}, {}, false
  g.theirs[c] = true
  function c.SetType(_, kind) linear = kind == 0 end
  function c.ClearPoints() points = {} end
  function c.AddPoint(_, x, y)
    assert(type(x) == "number", "AddPoint wants a number")
    assert(isColor and type(y) == "table" and type(y.r) == "number" or not isColor and type(y) == "number", "AddPoint")
    -- Blizzard doesn't say what happens with these, so we don't ask for it.
    assert(x >= 0 and x <= 1, "a point outside 0 to 1")
    for _, p in ipairs(points) do assert(p[1] ~= x, "two points in one place") end
    points[#points + 1] = { x, y }
    table.sort(points, function(a, b) return a[1] < b[1] end)
  end
  local function at(x, field)
    local function y(p)
      if field then return p[2][field] end
      return p[2]
    end
    assert(linear, "the curve isn't a straight line")
    local before, after
    for _, p in ipairs(points) do
      if p[1] <= x then before = p elseif not after then after = p end
    end
    if not (before and after) then return y(assert(before or after, "an empty curve")) end
    return y(before) + (y(after) - y(before)) * (x - before[1]) / (after[1] - before[1])
  end
  function c.answer(x, ...)
    if not isColor then return hide(at(x), ...) end
    return { r = hide(at(x, "r"), ...), g = hide(at(x, "g"), ...), b = hide(at(x, "b"), ...), a = hide(1, ...) }
  end
  function c.Evaluate(_, x)
    assert(isHidden(x), "the tests only ask about hidden values")
    assert(g.marks, "Evaluate takes no hidden value")
    assert(inside[x].marks.Scalar, "Evaluate wants a value marked Scalar")
    return c.answer(look(x), isColor and "Color" or "Scalar", not isColor and "Format" or nil)
  end
  return c
end

-- ---- The game --------------------------------------------------------------

local GLOBALS = { "UnitHealthPercent", "UnitExists", "C_CurveUtil", "Enum", "issecretvalue", "GetTime", "GetServerTime",
  "DEFAULT_CHAT_FRAME", "IsEncounterInProgress", "InCombatLockdown", "date", "CreateFrame", "UnitName" }

local function kill(hp, seconds, at) return { at = at or 1798600000, seconds = seconds, hp = hp } end

-- 100% down to 0 in 200 seconds, in the contract's steps: half a point a second.
local function steady(from, to, seconds)
  local out = {}
  for i = 0, math.floor(seconds / 3) do out[#out + 1] = string.format("%d", (from + (to - from) * i * 3 / seconds) * 10 + 0.5) end
  return table.concat(out, ",")
end
local STEADY = kill(steady(100, 0, 198), 198)

-- Loads the addon into a fresh game and calls `fn(g)`. opts: version, pace (the data),
-- data (all of it), settings, db.
local function game(opts, fn)
  local saved = {}
  for _, name in ipairs(GLOBALS) do saved[name] = _G[name] end
  local ok, err
  t.mocked(function(env)
    local g = {
      RF = env.RF, Pace = env.RF.QoL.Pace, now = 1000, timers = {}, tickers = 0, draws = 0, made = 0, chat = {},
      theirs = {}, refuse = {}, marks = (opts.version or "12.2") == "12.2",
      units = { boss1 = { name = "Gloomfang", health = 100 }, player = { name = "Tester", health = 100 } },
    }
    _G.RoomForty_Data = opts.data or opts.pace and { pace = opts.pace } or nil
    _G.issecretvalue = isHidden
    _G.GetTime = function() return g.now end
    _G.GetServerTime = function() return 1798700000 + math.floor(g.now) end
    _G.IsEncounterInProgress = function() return g.fighting == true end
    _G.InCombatLockdown = function() return g.fighting == true end
    _G.date = os.date
    _G.DEFAULT_CHAT_FRAME = { AddMessage = function(_, text)
      assert(type(text) == "string", "chat takes our own words only")
      g.chat[#g.chat + 1] = (string.gsub(text, "^|c%x+Toolkit|r: ", ""))
    end }
    _G.Enum = { LuaCurveType = { Linear = 0, Step = 1, Cosine = 2, Cubic = 3 },
      SecretCapability = g.marks and { Scalar = 2, Index = 4, Format = 8, Toggle = 16, Color = 32, Asset = 64 } or nil }
    _G.C_CurveUtil = { CreateCurve = function() return newCurve(g) end, CreateColorCurve = function() return newCurve(g, true) end }
    _G.UnitExists = function(unit) return g.units[unit] ~= nil end
    _G.UnitName = function(unit)
      if unit == "player" then return "Tester", "Area52" end
      if not g.units[unit] then return nil end -- as in the game; other modules ask too
      return hide(g.units[unit].name), hide("")
    end
    _G.UnitHealthPercent = function(unit, predicted, curve)
      assert(g.units[unit], "asked for a unit that isn't there")
      assert(predicted == true and g.theirs[curve], "UnitHealthPercent(unit, true, curve)")
      assert(not g.refuse.UnitHealthPercent, "refused")
      local answer = curve.answer(g.units[unit].health / 100, "Scalar", "Format")
      if g.parts and type(answer) == "table" then return answer.r, answer.g, answer.b, answer.a end
      return answer
    end
    local make = _G.CreateFrame
    _G.CreateFrame = function(...)
      g.made = g.made + 1
      return strict(g, make(...))
    end
    _G.C_Timer.NewTicker = function(seconds, tick)
      local ticker = {}
      g.theirs[ticker] = true
      local function run()
        if ticker.cancelled then return end
        g.draws = g.draws + 1
        tick(ticker)
        g.timers[#g.timers + 1] = { at = g.now + seconds, fn = run }
      end
      g.timers[#g.timers + 1] = { at = g.now + seconds, fn = run }
      g.tickers = g.tickers + 1
      function ticker:Cancel()
        assert(not self.cancelled, "cancelled twice")
        self.cancelled, g.tickers = true, g.tickers - 1
      end
      return ticker
    end

    --- Time passes, in frames of 0.05 s. `health` is where the boss ends up.
    function g.run(seconds, health)
      local boss = g.units.boss1
      local from, frames = boss and boss.health, math.floor(seconds / 0.05 + 0.5)
      for i = 1, frames do
        g.now = g.now + 0.05
        if health then boss.health = from + (health - from) * i / frames end
        for j = #g.timers, 1, -1 do
          if g.timers[j].at <= g.now + 1e-6 then table.remove(g.timers, j).fn() end
        end
      end
    end
    function g.start(encounterId, difficultyId)
      g.fighting = true
      g.RF.EncounterBus.StartEncounter(encounterId or 3540, "Gloomfang", difficultyId or 16, 20)
    end
    function g.finish()
      g.fighting = false
      g.RF.EncounterBus.EndEncounter(3540, "Gloomfang", 16, 20, 1)
    end
    function g.frame() return _G.RoomFortyQoLPace end
    function g.shown() return g.frame() ~= nil and g.frame():IsShown() end
    --- What the bar says: "+2.4%", or nil while there is none.
    function g.number() return g.shown() and look(g.frame().number._text) or nil end
    function g.text() return g.shown() and g.frame().what._text or nil end
    function g.name() return g.shown() and look(g.frame().name._text) or nil end
    --- How full it is, 0 to 1. The game keeps a value inside the bar's range.
    function g.full()
      local bar = g.frame().bar
      return (math.max(bar._minVal, math.min(bar._maxVal, look(bar._val))) - bar._minVal) / (bar._maxVal - bar._minVal)
    end
    function g.color()
      local of = function(c) return string.format("%.3f %.3f %.3f", look(c[1]), look(c[2]), look(c[3])) end
      local d = g.frame()
      assertEqual(of(d.bar._barColor), of(d.number._color), "bar and number in one color")
      for name, key in pairs({ green = "statusGreen", red = "statusRed", white = "textPrimary" }) do
        if of(d.number._color) == of(g.RF.Theme.GetColor(key)) then return name end
      end
      return "between"
    end
    function g.set(key, value) g.RF.Profile.SetOverride(key, value) end
    function g.slash(text) _G.SlashCmdList.ROOMFORTY(text) end
    function g.said(words)
      local n = 0
      for _, text in ipairs(g.chat) do
        if string.find(text, words, 1, true) then n = n + 1 end
      end
      return n
    end

    ok, err = pcall(function()
      _G.RoomFortyQoLPace = nil -- of the game before
      g.RF.FireCallback("CORE_READY") -- what PLAYER_LOGIN does
      for key, value in pairs(opts.settings or { ["qol.pace"] = true }) do g.set(key, value) end
      g.made = 0
      fn(g)
      assertEqual(g.said("failed"), 0, table.concat(g.chat, "\n"))
    end)
  end)
  for _, name in ipairs(GLOBALS) do _G[name] = saved[name] end
  if not ok then error(err, 0) end
end

local function everyVersion(opts, fn)
  for _, version in ipairs(VERSIONS) do
    opts.version = version
    local ok, err = pcall(game, opts, fn)
    if not ok then error(version .. ": " .. tostring(err), 0) end
  end
end

test("Pace: the stand-in refuses what the game refuses", function()
  everyVersion({}, function(g)
    local health, color = hide(5, "Scalar", "Format"), hide(0.5, "Color")
    for name, touch in pairs({
      compare = function() return health < 5 end, equal = function() return health == hide(5) end,
      add = function() return health + 1 end, turn = function() return -health end, join = function() return health .. "%" end,
      look_into = function() return health.r end, print = function() return tostring(health) end,
      chat = function() g.RF.Print(health) end, format = function() return string.format("%d", health) end,
    }) do assertFalse(pcall(touch), name) end
    local bar = _G.CreateFrame("StatusBar")
    local text = bar:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
    assertTrue(pcall(bar.SetValue, bar, health))
    assertTrue(pcall(text.SetFormattedText, text, "%+.1f%%", health))
    assertFalse(pcall(text.SetWidth, text, health))
    assertFalse(pcall(bar.SetMinMaxValues, bar, 0, {}))
    -- Marks are 12.2's.
    assertEqual(pcall(text.SetTextColor, text, health, health, health, 1), not g.marks)
    assertEqual(pcall(bar.SetStatusBarColor, bar, health, health, health, 1), not g.marks)
    assertEqual(pcall(bar.SetValue, bar, color), not g.marks)
    assertTrue(pcall(text.SetTextColor, text, color, color, color, 1))
    local curve = _G.C_CurveUtil.CreateColorCurve()
    curve:SetType(0)
    curve:AddPoint(0, _G.CreateColor(1, 0, 0, 1))
    assertFalse(pcall(curve.AddPoint, curve, health, _G.CreateColor(1, 0, 0, 1)))
    assertEqual(pcall(curve.Evaluate, curve, health), g.marks)
    assertEqual(_G.Enum.SecretCapability ~= nil, g.marks)
  end)
end)

local function day(at) return (string.gsub(os.date("%b %d", at), " 0", " ")) end

-- The shared contract, its JSON read as Lua: it has only objects, texts and numbers.
local function contract()
  local f = assert(io.open("tools/addon/pace-contract.json"))
  local text = string.gsub(f:read("*a"), '("[^"\n]*")%s*:', "[%1] =")
  f:close()
  return assert(loadstring("return " .. text))()
end

-- ---- The data --------------------------------------------------------------

test("Pace: the shared contract's data is read as it says", function()
  local shape = contract()
  assertEqual(shape.v, 1)
  everyVersion({ pace = shape.pace }, function(g)
    local Pace = g.Pace
    assertEqual(Pace.STEP, shape.step)
    assertEqual(Pace.MAX_POINTS, shape.maxPoints)
    local entries = 0
    for key, entry in pairs(shape.pace) do
      local encounterId, difficultyId = string.match(key, "^(%d+)%-(%d+)$")
      local used = Pace.For(tonumber(encounterId), tonumber(difficultyId))
      local which = entry.kill and "kill" or "best"
      local i, last = 0, nil
      for value in string.gmatch(entry[which].hp, "%d+") do
        near(Pace.HealthAt(used, i * shape.step), value / 10, key .. " at " .. i * shape.step)
        i, last = i + 1, tonumber(value)
      end
      assertEqual((i - 1) * shape.step, entry[which].seconds, key)
      if entry.best then assertEqual(last == entry.best.left or which == "kill", true, key) end
      entries = entries + 1
    end
    assertEqual(entries, 2)
    assertEqual(Pace.For(3540, 16).text, "last kill, " .. day(1798600000))
    assertEqual(Pace.For(3541, 15).text, "best pull, " .. day(1798690500) .. ", 66% left")
    g.set("qol.paceWith", "best")
    assertEqual(Pace.For(3540, 16).text, "best pull, " .. day(1798690000) .. ", 12% left")
    local fifth = kill("1000,900", 3, os.time({ year = 2026, month = 12, day = 5, hour = 12 }))
    assertEqual(Pace.Read({ kill = fifth }, "kill").text, "last kill, Dec 5")
    -- And on screen: 13.5 s into the kill the boss had 70.5%.
    g.set("qol.paceWith", "kill")
    g.start(3540, 16)
    g.run(13.5, 68.1)
    assertEqual(g.number(), "+2.4%")
  end)
end)

test("Pace: between two values it goes straight, and a kill ends at 0%", function()
  game({}, function(g)
    local Pace = g.Pace
    local function at(record, which, seconds) return Pace.HealthAt(Pace.Read({ [which] = record }, which), seconds) end
    near(at(kill("1000,900,500", 6), "kill", 0), 100)
    near(at(kill("1000,900,500", 6), "kill", 1.5), 95)
    near(at(kill("1000,900,500", 6), "kill", 4), 90 - 40 / 3)
    -- It died 2 seconds after its last value.
    near(at(kill("1000,900,500", 8), "kill", 7), 25)
    near(at(kill("1000,900,500", 8), "kill", 8), 0)
    near(at(kill("1000,900,500", 8), "kill", 500), 0, "slower than the last kill: against 0%")
    -- A wipe says nothing past its last value.
    near(at(kill("1000,900,500", 6), "best", 6), 50)
    assertEqual(at(kill("1000,900,500", 6), "best", 6.1), nil)
    -- A kill may be written up to two values short; more is a line that was cut.
    near(at(kill("1000,900,500", 12), "kill", 9), 25)
    assertEqual(at(kill("1000,900,500", 13), "kill", 9), nil)
    -- The boss got health back after 6 seconds of a kill that took 300.
    near(at(kill("1000,900,500", 300), "kill", 6), 50)
    assertEqual(at(kill("1000,900,500", 300), "kill", 6.1), nil, "a second health bar")
  end)
end)

test("Pace: old, broken and unknown data show nothing, and throw nothing", function()
  local good = kill("1000,900,800,700,600,500", 15)
  local cases = {
    { "no data at all", nil },
    { "data from an older Toolkit", { plans = {} } },
    { "pace isn't a table", { pace = "1000" } },
    { "no entry for this boss", { pace = { ["3541-16"] = { kill = good } } } },
    { "the entry isn't a table", { pace = { ["3540-16"] = true } } },
    { "neither pull", { pace = { ["3540-16"] = { npc = 1 } } } },
    { "a pull that isn't a table", { pace = { ["3540-16"] = { kill = 5, best = "x" } } } },
    { "no values", { pace = { ["3540-16"] = { kill = { at = 1, seconds = 20 } } } } },
    { "values as a table", { pace = { ["3540-16"] = { kill = kill({ 1000, 900 }, 20) } } } },
    { "an empty text", { pace = { ["3540-16"] = { kill = kill("", 20) } } } },
    { "a word", { pace = { ["3540-16"] = { kill = kill("1000,900,oops,700,600", 12) } } } },
    { "a gap", { pace = { ["3540-16"] = { kill = kill("1000,900,,700,600", 12) } } } },
    { "a comma at the end", { pace = { ["3540-16"] = { kill = kill("1000,900,800,700,600,", 12) } } } },
    { "more than full", { pace = { ["3540-16"] = { kill = kill("1000,900,8000,700,600", 12) } } } },
    { "less than nothing", { pace = { ["3540-16"] = { kill = kill("1000,900,-5,700,600", 12) } } } },
    { "not a number", { pace = { ["3540-16"] = { kill = kill("1000,900,nan,700,600", 12) } } } },
  }
  for _, c in ipairs(cases) do
    game({ data = c[2] }, function(g)
      g.start()
      g.run(12, 50)
      assertFalse(g.shown(), c[1])
      assertEqual(g.tickers, 0, c[1] .. ": nothing runs")
      assertEqual(g.made, 0, c[1] .. ": nothing is made")
      g.finish()
      g.slash("pace")
    end)
  end
  -- A broken kill doesn't take the good wipe with it, and numbers it can do without may be missing.
  game({ pace = { ["3540-16"] = { kill = kill("oops", 20), best = { hp = good.hp } } } }, function(g)
    g.start()
    g.run(12, 50)
    assertEqual(g.text(), "best pull")
    assertEqual(g.number(), "+10.0%")
  end)
  -- A kill without its length: nobody knows if the boss died there.
  game({ pace = { ["3540-16"] = { kill = { hp = good.hp, at = "yesterday", seconds = "20" } } } }, function(g)
    g.start()
    g.run(12, 50)
    assertEqual(g.text(), "last kill")
    g.run(4)
    assertFalse(g.shown())
  end)
  -- Longer than the contract allows: no more than that is read.
  game({ pace = { ["3540-16"] = { kill = kill(string.rep("500,", 450) .. "500", 1350) } } }, function(g)
    assertEqual(#g.Pace.For(3540, 16).values, 400)
    assertEqual(g.Pace.HealthAt(g.Pace.For(3540, 16), 1200), nil)
  end)
end)

-- ---- In a fight ------------------------------------------------------------

test("Pace: off by default, and off it makes, asks and runs nothing", function()
  everyVersion({ pace = { ["3540-16"] = { kill = STEADY } }, settings = {} }, function(g)
    assertEqual(g.RF.Profile.Get("qol.pace"), false)
    _G.UnitHealthPercent = function() error("asked while off") end
    _G.UnitExists = _G.UnitHealthPercent
    _G.C_CurveUtil = nil
    local states = 0
    local state = g.RF.EncounterBus.GetState
    g.RF.EncounterBus.GetState = function()
      if string.find(debug.getinfo(2, "S").source, "Pace.lua", 1, true) then states = states + 1 end
      return state()
    end
    g.start()
    g.run(20)
    g.finish()
    g.set("qol.paceWidth", 300)
    g.RF.FireCallback("PROFILE_CHANGED")
    assertEqual(g.frame(), nil)
    assertEqual(g.made, 0)
    assertEqual(g.draws, 0)
    assertEqual(#g.timers, 0)
    assertEqual(states, 0, "it doesn't even listen for the pull")
    assertEqual(#g.chat, 0)
  end)
end)

test("Pace: the game draws then minus now: bar, number, color and the enemy's name", function()
  everyVersion({ pace = { ["3540-16"] = { kill = STEADY } } }, function(g)
    assertEqual(g.frame(), nil, "no frame before it is needed")
    g.start()
    g.run(9.9, 95)
    assertFalse(g.shown(), "nothing in the first 10 seconds")
    g.run(0.7)
    assertTrue(g.shown())
    assertEqual(g.name(), "Gloomfang")
    assertEqual(g.text(), "last kill, " .. day(1798600000))
    -- After 20 s the boss had 100 - 20 * 100/198 = 89.9%.
    for _, c in ipairs({ { 89.9, "+0.0%", 0.5, "between" }, { 87.5, "+2.4%", 0.74, "green" }, { 92.3, "-2.4%", 0.26, "red" },
      { 30, "+59.9%", 1, "green" }, { 100, "-10.1%", 0, "red" } }) do
      g.now = g.RF.EncounterBus.GetState().startedAt + 19.95
      g.units.boss1.health = c[1]
      for _, timer in ipairs(g.timers) do timer.at = g.now end
      g.run(0.05)
      assertEqual(g.number(), c[2])
      assertTrue(math.abs(g.full() - c[3]) < 0.002, c[2] .. ": " .. g.full() .. " full")
      if c[4] ~= "between" then assertEqual(g.color(), c[4], c[2]) end
    end
    g.finish()
    assertFalse(g.shown(), "the fight is over")
    assertEqual(g.tickers, 0)
  end)
end)

test("Pace: a whole fight, now behind and now ahead, is right at every step", function()
  local values = {}
  for value in string.gmatch(STEADY.hp, "%d+") do values[#values + 1] = value / 10 end
  everyVersion({ pace = { ["3540-16"] = { kill = STEADY } } }, function(g)
    g.start()
    g.run(10, 95)
    local checked = { green = 0, red = 0 }
    for i = 1, 400 do -- 200 seconds: also a little past the old kill
      local seconds = 10 + i / 2
      local i0 = math.min(math.floor(seconds / 3) + 1, #values)
      local old = values[i0] + ((values[i0 + 1] or 0) - values[i0]) * (seconds / 3 + 1 - i0)
      if seconds >= 198 then old = 0 end
      local now = math.max(0, math.min(100, old + 4 * math.sin(seconds / 15)))
      g.units.boss1.health = now
      g.run(0.5)
      -- The game rounds the last digit, and our clock here adds up twentieths of a second.
      local shown = assert(tonumber(string.match(g.number(), "^([%+%-]%d+%.%d)%%$")), g.number())
      assertTrue(math.abs(shown - (old - now)) < 0.11, seconds .. " s: " .. shown .. ", not " .. old - now)
      if math.abs(old - now) > 1.1 then
        local want = old > now and "green" or "red"
        assertEqual(g.color(), want, seconds .. " s")
        checked[want] = checked[want] + 1
      end
    end
    assertTrue(checked.green > 80 and checked.red > 80)
    assertEqual(#g.chat, 0)
  end)
end)

test("Pace: at most two updates a second, and one clock for the whole pull", function()
  game({ pace = { ["3540-16"] = { kill = STEADY } } }, function(g)
    g.start()
    g.run(10)
    local before, draws = g.draws, 0
    local real = _G.UnitHealthPercent
    _G.UnitHealthPercent = function(...) draws = draws + 1; return real(...) end
    g.run(10, 80)
    assertTrue(g.draws - before <= 20, "20 in 10 seconds, not " .. g.draws - before)
    assertTrue(draws <= 40, "the health and its color, not " .. draws)
    assertEqual(g.tickers, 1)
    -- A new phase changes nothing.
    g.RF.EncounterBus.SetPhase(2, "bigwigs")
    g.run(1)
    assertEqual(g.number(), "+9.4%")
    assertEqual(g.tickers, 1)
  end)
end)

test("Pace: every case of 'it shows nothing'", function()
  local pace = { ["3540-16"] = { kill = STEADY }, ["3540-17"] = { kill = STEADY }, ["3540-8"] = { kill = STEADY },
    ["3540-23"] = { kill = STEADY }, ["0-16"] = { kill = STEADY } }
  for _, c in ipairs({ { 3540, 15, "another difficulty" }, { 3540, 14, "another difficulty" }, { 3540, 17, "LFR" },
    { 3540, 8, "Mythic+" }, { 3540, 23, "a Mythic dungeon" }, { 3541, 16, "a boss without an entry: two bosses, or never seen" } }) do
    game({ pace = pace }, function(g)
      g.start(c[1], c[2])
      g.run(15, 60)
      assertFalse(g.shown(), c[3])
      assertEqual(g.tickers, 0, c[3])
    end)
  end
  -- While boss frame 1 is gone, and back with it.
  game({ pace = pace }, function(g)
    g.start()
    g.run(20, 90)
    assertTrue(g.shown())
    local boss = g.units.boss1
    g.units.boss1 = nil
    g.run(0.5)
    assertFalse(g.shown(), "no boss frame 1")
    g.run(5)
    assertEqual(g.tickers, 1, "it waits for it")
    g.units.boss1 = boss
    g.run(0.5)
    assertTrue(g.shown())
    -- No name is no reason to drop the number.
    local named = _G.UnitName
    _G.UnitName = function(unit) return unit == "boss1" and error("refused") or named(unit) end
    g.run(0.5)
    assertTrue(g.shown(), "the bar stays without a name")
    _G.UnitName = named
    -- A hidden answer is no answer.
    _G.UnitExists = function() return hide(true) end
    g.run(0.5)
    assertFalse(g.shown())
  end)
  -- Past the end of a wipe, and past the second where the boss got health back: for good.
  for _, c in ipairs({ { best = kill(steady(100, 70, 30), 30) }, { kill = kill(steady(100, 70, 30), 300) } }) do
    game({ pace = { ["3540-16"] = c } }, function(g)
      g.start()
      g.run(29.5, 70)
      assertTrue(g.shown())
      g.run(1.5)
      assertFalse(g.shown())
      assertEqual(g.tickers, 0, "and nothing keeps running")
    end)
  end
  -- Past a kill it goes on, against 0%.
  game({ pace = { ["3540-16"] = { kill = kill(steady(100, 0, 30), 30) } } }, function(g)
    g.start()
    g.run(40, 12.3)
    assertEqual(g.number(), "-12.3%")
    assertEqual(g.full(), 0)
    assertEqual(g.color(), "red", "colored to the end")
    assertEqual(g.tickers, 1)
  end)
end)

test("Pace: with one point to either end, a point away is still a full color (#409 A1)", function()
  for _, c in ipairs({ { "990,990,990,990,990,990,990,990,0", 100, "red" }, { "500,10,10,10,10,10,10,10,0", 0, "green" } }) do
    everyVersion({ pace = { ["3540-16"] = { kill = kill(c[1], 24) } } }, function(g)
      g.start()
      g.run(15, c[2])
      assertEqual(g.color(), c[3])
    end)
  end
end)

test("Pace: a boss that couldn't be hit at first last time", function()
  everyVersion({ pace = { ["3540-16"] = { kill = kill(steady(100, 100, 60) .. "," .. steady(99, 1, 60), 123) } } }, function(g)
    g.start()
    g.run(20, 90)
    assertEqual(g.number(), "+10.0%")
    assertEqual(g.color(), "green")
    g.run(20, 100)
    assertEqual(g.number(), "+0.0%", "and we wait for it now")
    assertEqual(g.full(), 0.5)
    assertEqual(g.color(), "white")
  end)
end)

test("Pace: flex Mythic counts as Mythic", function()
  game({ pace = { ["3540-16"] = { kill = STEADY } } }, function(g)
    g.start(3540, 233)
    g.run(20, 80)
    assertEqual(g.text(), "last kill, " .. day(1798600000))
    assertEqual(g.number(), "+9.9%")
    assertEqual(g.Pace.For(3540, 233).text, g.Pace.For(3540, 16).text)
  end)
end)

test("Pace: a /reload in a pull goes on with the same clock; a start we didn't see shows nothing", function()
  local db
  game({ pace = { ["3540-16"] = { kill = STEADY } } }, function(g)
    g.start()
    g.run(40, 75)
    assertEqual(g.number(), "+4.8%")
    db = _G.RoomFortyDB
  end)
  local function reload(change, check)
    game({ pace = { ["3540-16"] = { kill = STEADY } } }, function(g)
      local active = {}
      for k, v in pairs(db.activeEncounter) do active[k] = v end
      g.RF.Profile.GetDB().activeEncounter = change(active)
      g.now, g.fighting, g.units.boss1.health = 1060, true, 65.05
      g.RF.EncounterBus.RecoverEncounterOnLogin(nil, false)
      g.run(0.5)
      check(g)
    end)
  end
  reload(function(active) return active end, function(g)
    assertTrue(g.shown())
    assertEqual(g.number(), "+4.4%", "60.5 seconds into the pull, not half a second")
  end)
  reload(function() return nil end, function(g)
    g.run(15)
    assertFalse(g.shown(), "nobody knows when it began")
    assertEqual(g.tickers, 0)
    g.set("qol.paceWidth", 300)
    assertEqual(g.tickers, 0)
  end)
end)

test("Pace: switched on, off and over in the middle of a fight", function()
  local best = { at = 1798690000, seconds = 198, left = 4, hp = steady(100, 50, 198) }
  everyVersion({ pace = { ["3540-16"] = { kill = STEADY, best = best } }, settings = {} }, function(g)
    g.start()
    g.run(39.6, 80)
    assertFalse(g.shown())
    g.set("qol.pace", true)
    assertEqual(g.number(), "+0.0%", "at once, with the clock of the pull")
    g.set("qol.paceWith", "best")
    assertEqual(g.number(), "+10.0%")
    assertEqual(g.text(), "best pull, " .. day(1798690000) .. ", 0.4% left")
    assertEqual(g.tickers, 1)
    for _, key in ipairs({ "qol.pace", "modules.QoL.enabled" }) do
      g.set(key, false)
      assertFalse(g.shown(), key)
      assertEqual(g.tickers, 0, key)
      g.set(key, true)
      assertTrue(g.shown(), key)
      assertEqual(g.tickers, 1, key)
    end
    local styled = 0
    g.frame().bar.SetStatusBarTexture = function() styled = styled + 1 end
    g.set("core.barTexture", "Blizzard")
    assertEqual(styled, 1, "the shared bar texture, at once")
    g.set("qol.paceWidth", 300)
    assertEqual(g.frame():GetWidth(), 300)
    assertEqual(g.color(), "green", "a new look doesn't wash the color out")
    g.finish()
    g.set("qol.pace", false)
    g.start()
    g.run(20, 80)
    assertFalse(g.shown(), "off, it stays off at the next pull")
  end)
  -- The other one stands in for the one we don't have.
  game({ pace = { ["3540-16"] = { kill = STEADY } }, settings = { ["qol.pace"] = true, ["qol.paceWith"] = "best" } }, function(g)
    g.start()
    g.run(20, 80)
    assertEqual(g.text(), "last kill, " .. day(1798600000))
  end)
end)

-- ---- What the game hides ---------------------------------------------------

test("Pace: if the game refuses the color, bar and number stay, in white", function()
  everyVersion({ pace = { ["3540-16"] = { kill = STEADY } } }, function(g)
    g.refuse.SetTextColor = true
    g.start()
    g.run(20, 80)
    assertEqual(g.number(), "+9.9%")
    assertEqual(g.full(), 1)
    assertEqual(g.color(), "white")
    g.run(5)
    assertEqual(g.color(), "white")
    assertEqual(#g.chat, 0)
  end)
  -- 12.2 with the call of 12.1.7 is one such refusal.
  game({ version = "12.1.7", pace = { ["3540-16"] = { kill = STEADY } } }, function(g)
    g.marks = true -- its rules without its name
    g.start()
    g.run(20, 80)
    assertEqual(g.number(), "+9.9%")
    assertEqual(g.color(), "white")
  end)
  -- A color that comes in parts is as good.
  game({ version = "12.1.7", pace = { ["3540-16"] = { kill = STEADY } } }, function(g)
    g.parts = true
    g.start()
    g.run(20, 80)
    assertEqual(g.color(), "green")
  end)
  game({ pace = { ["3540-16"] = { kill = STEADY } } }, function(g)
    _G.C_CurveUtil.CreateColorCurve = nil
    g.start()
    g.run(20, 80)
    assertEqual(g.color(), "white")
  end)
end)

test("Pace: if the game refuses the rest, nothing shows, and chat says so once", function()
  for _, name in ipairs({ "UnitHealthPercent", "SetValue", "SetFormattedText" }) do
    everyVersion({ pace = { ["3540-16"] = { kill = STEADY } } }, function(g)
      g.refuse[name] = true
      g.start()
      g.run(30, 80)
      assertFalse(g.shown(), name)
      assertEqual(#g.chat, 1)
      assertEqual(g.said("doesn't let us draw"), 1)
    end)
  end
  -- A game without these calls at all.
  game({ pace = { ["3540-16"] = { kill = STEADY } } }, function(g)
    _G.C_CurveUtil = nil
    g.start()
    g.run(20)
    assertFalse(g.shown())
    assertEqual(g.tickers, 0)
    g.slash("pace test")
    assertEqual(g.said("can't draw"), 1)
  end)
end)

-- Where `value` is, or something in it: in a table, or kept by a function. Of a widget only
-- what we wrote on it counts; what the game put in there itself is the game's.
local function findHidden(g, value, path, seen)
  if isHidden(value) then return path end
  local kind = type(value)
  if (kind ~= "table" and kind ~= "function") or seen[value] then return nil end
  seen[value] = true
  if kind == "function" then
    for i = 1, 100 do
      local name, kept = debug.getupvalue(value, i)
      if not name then return nil end
      local found = findHidden(g, kept, path .. "^" .. name, seen)
      if found then return found end
    end
  end
  for k, v in pairs(kind == "table" and value or {}) do
    local ours = not g.theirs[value] or type(v) ~= "function" and string.sub(tostring(k), 1, 1) ~= "_"
    local found = ours and (findHidden(g, k, path .. ".<key>", seen) or findHidden(g, v, path .. "." .. tostring(k), seen))
    if found then return found end
  end
end

test("Pace: no hidden value is kept, saved or said", function()
  everyVersion({ pace = { ["3540-16"] = { kill = STEADY } } }, function(g)
    g.start()
    g.run(30, 80)
    g.slash("pace")
    g.slash("pace test")
    g.run(2, 70)
    assertTrue(g.shown())
    assertTrue(isHidden(g.frame().number._text) and isHidden(g.frame().bar._val) and isHidden(g.frame().name._text),
      "the widgets have them")
    -- The search finds one that is kept.
    local kept = { deep = { [1] = function() return g end } }
    g.probe = hide(1)
    assertEqual(findHidden({ theirs = {} }, { a = { b = hide(1) } }, "x", {}), "x.a.b")
    assertTrue(findHidden({ theirs = {} }, kept, "x", {}) ~= nil)
    g.probe = nil
    g.frame().probe = hide(1)
    assertTrue(findHidden(g, g.frame(), "frame", {}) ~= nil, "also on a widget of ours")
    g.frame().probe = nil
    assertEqual(findHidden(g, g.Pace, "Pace", {}), nil)
    assertEqual(findHidden(g, g.RF, "RF", {}), nil)
    assertEqual(findHidden(g, _G.RoomFortyDB, "saved", {}), nil)
    g.finish()
  end)
end)

test("Pace: the same for whatever is hidden: nothing branches on it", function()
  -- Lua 5.1 can't make `hidden == 5` an error, so the hidden numbers and words are swapped
  -- for plain ones here. Any `if` on one would change what we ask the game for.
  local function trace(health, name)
    local calls = {}
    game({ version = "12.1.7", pace = { ["3540-16"] = { kill = STEADY } } }, function(g)
      local plain = {}
      _G.issecretvalue = function(value) return plain[value] == true end
      _G.UnitHealthPercent = function(unit, predicted, curve)
        assert(g.units[unit] and predicted == true)
        local answer = curve.answer(health / 100)
        if type(answer) ~= "table" then return look(answer) end
        for k, v in pairs(answer) do answer[k] = look(v) end
        return answer
      end
      _G.UnitName = function() return name end
      plain[health], plain[name or false] = true, true
      g.start()
      g.run(10)
      local d = g.frame()
      for _, widget in ipairs({ "bar", "number", "name", "what" }) do
        for method, fn in pairs(d[widget]) do
          if type(fn) == "function" then
            d[widget][method] = function(...) calls[#calls + 1] = widget .. ":" .. method; return fn(...) end
          end
        end
      end
      g.run(3)
      assertTrue(g.shown())
    end)
    return table.concat(calls, " ")
  end
  local want = trace(95, "Gloomfang")
  assertTrue(#want > 100)
  for _, c in ipairs({ { 0, "x" }, { 50, "" }, { 100, "0" }, { 94.4, false }, { 95, nil } }) do
    assertEqual(trace(c[1], c[2]), want, tostring(c[1]) .. ", " .. tostring(c[2]))
  end
end)

test("Pace: the functions that hold a hidden value have nothing in them but calls", function()
  local f = assert(io.open("assets/addon/RoomForty_QoL/Pace.lua"))
  local source = string.gsub(f:read("*a"), "\r\n", "\n")
  f:close()
  local first = assert(string.find(source, "-- ---- What the game hides", 1, true))
  local last = assert(string.find(source, "-- ---- End of what the game hides", 1, true))
  local function code(text) return (string.gsub(text, "%-%-[^\n]*", "")) end
  local sealed = code(string.sub(source, first, last))
  local rest = code(string.sub(source, 1, first) .. string.sub(source, last))
  -- The calls that answer with something hidden stand in there only.
  for _, call in ipairs({ "UnitHealthPercent%(", "UnitName%(", "UnitHealth%(", "UnitHealthMax%(", ":Evaluate%(", "GetValue%(",
    "GetText%(", "GetTextColor%(", "GetStatusBarColor%(", "GetStringWidth%(" }) do
    assertEqual(string.match(rest, call), nil, "outside the sealed functions")
  end
  assertTrue(string.find(sealed, "UnitHealthPercent(", 1, true) ~= nil)
  local texts = string.gsub(sealed, '"[^"]*"', '""')
  for _, sign in ipairs({ "==", "~=", "<", ">", "%+", "%*", "/", "%^", "#", "%%", "%.%.", "%[", "{", "%f[%w_]%-", "%- " }) do
    assertEqual(string.match(texts, sign), nil, "an operator next to a hidden value")
  end
  for word in string.gmatch(texts, "%a[%w_]*") do
    for _, bad in ipairs({ "if", "and", "or", "not", "while", "for", "return", "print", "Print", "PrintError", "tostring", "tonumber",
      "type", "select", "Pace", "RF", "pull" }) do
      assertTrue(word ~= bad, bad .. " next to a hidden value")
    end
  end
  -- Each value stays in a local of its function.
  for name in string.gmatch(texts, "\n%s*([%w_%.]+)%s*=") do error("writes to " .. name) end
end)

test("Pace: an update makes no garbage of ours", function()
  game({ pace = { ["3540-16"] = { kill = STEADY } } }, function(g)
    g.start()
    g.run(20, 80)
    -- The game's side answers with the same things each time, so only ours would count.
    local number, name, color = hide(1, "Scalar", "Format"), hide("Gloomfang"), { r = hide(1, "Color"), g = hide(1, "Color"), b = hide(1, "Color") }
    _G.UnitHealthPercent = function() return number end
    _G.UnitName = function() return name end
    local d = g.frame()
    local function nothing() end
    for _, widget in ipairs({ d, d.bar, d.number, d.name, d.what }) do
      for method, fn in pairs(widget) do
        if type(fn) == "function" then widget[method] = nothing end
      end
    end
    local curves = 0
    for object in pairs(g.theirs) do
      if object.AddPoint then
        object.AddPoint, object.ClearPoints, curves = nothing, nothing, curves + 1
        object.Evaluate = function() return color end
      end
    end
    assertEqual(curves, 3)
    local redraw
    for i = 1, 9 do -- what the ticker calls
      local key, value = debug.getupvalue(g.timers[1].fn, i)
      if key == "tick" then redraw = value end
    end
    redraw()
    collectgarbage("collect")
    collectgarbage("stop")
    local before = collectgarbage("count")
    for _ = 1, 1000 do redraw() end
    local grown = collectgarbage("count") - before
    collectgarbage("restart")
    assertTrue(grown < 0.5, string.format("%.2f KB in 1000 updates", grown))
  end)
end)

-- ---- `/tk pace` ------------------------------------------------------------

test("/tk pace test: any enemy, or the boss in a boss fight, against half of its health", function()
  everyVersion({ settings = {} }, function(g) -- no data and switched off, as on a fresh install
    g.units.boss1 = nil
    g.slash("pace test")
    assertEqual(g.name(), "Pick a target")
    assertEqual(g.number(), "")
    assertEqual(g.full(), 0.5)
    assertEqual(g.text(), "test: against 50% health")
    g.units.target = { name = "Angry Boar", health = 100 }
    local seen = {}
    for _, health in ipairs({ 100, 75, 62.5, 50, 37.5, 25, 3 }) do
      g.units.target.health = health
      g.run(0.5)
      seen[#seen + 1] = g.number() .. " " .. g.full()
    end
    assertEqual(table.concat(seen, ", "), "-50.0% 0, -25.0% 0, -12.5% 0.25, +0.0% 0.5, +12.5% 0.75, +25.0% 1, +47.0% 1")
    assertEqual(g.name(), "Angry Boar")
    assertEqual(g.color(), "green")
    -- In LFR: the boss, though nothing is saved for it.
    g.units.boss1 = { name = "Gloomfang", health = 90 }
    g.start(3540, 17)
    g.run(1)
    assertEqual(g.name(), "Gloomfang")
    assertEqual(g.number(), "-40.0%")
    assertEqual(g.color(), "red")
    g.units.boss1 = nil
    g.finish()
    g.run(0.5)
    assertEqual(g.name(), "Angry Boar")
    assertEqual(g.tickers, 1)
    g.slash("pace test")
    assertFalse(g.shown())
    assertEqual(g.tickers, 0)
    assertEqual(g.said("Pace test ended"), 1)
    g.slash("pace test cancel")
    assertEqual(g.said("No pace test is running"), 1)
    g.slash("pace test")
    g.slash("pace test off")
    assertFalse(g.shown())
    g.slash("pace tets")
    assertEqual(g.said("Use /tk pace"), 1)
  end)
end)

test("/tk pace test: a real pull wins, and it needs the module", function()
  game({ pace = { ["3540-16"] = { kill = STEADY } } }, function(g)
    g.slash("pace test")
    g.start()
    g.run(5, 97)
    assertFalse(g.shown(), "the real one has nothing to say yet, and the test keeps out (#409 A2)")
    g.run(15, 80)
    assertEqual(g.text(), "last kill, " .. day(1798600000))
    assertEqual(g.number(), "+9.9%")
    assertEqual(g.full(), 1)
    g.finish()
    g.run(0.5)
    assertEqual(g.text(), "test: against 50% health")
    g.set("modules.QoL.enabled", false)
    assertFalse(g.shown())
    assertEqual(g.tickers, 0)
    g.slash("pace test")
    assertFalse(g.shown())
    assertEqual(g.said("comfort tools are off"), 1)
    g.set("modules.QoL.enabled", true)
    assertFalse(g.shown(), "the test went with the module")
  end)
end)

test("/tk pace: lists the pulls it would use, or why there is none", function()
  local function list(opts)
    local out
    opts.settings = opts.settings or { ["qol.pace"] = true }
    game(opts, function(g)
      g.slash("pace")
      out = table.concat(g.chat, "\n")
    end)
    return out
  end
  local shape = contract().pace
  local plans = { { encounterId = 3540, difficultyId = 16, bossName = "Gloomfang", rows = {}, cds = {}, notes = {} },
    { encounterId = 3542, difficultyId = 16, bossName = "The Twins", rows = {}, cds = {}, notes = {} } }
  assertEqual(list({ data = { pace = shape, plans = plans } }), "Pace compares with the first pull on each line.\n"
    .. "Gloomfang, Mythic: last kill, " .. day(1798600000) .. " (0:24) · also best pull, " .. day(1798690000) .. ", 12% left (0:15)\n"
    .. "Boss 3541, Heroic: best pull, " .. day(1798690500) .. ", 66% left (0:12) · no kill yet\n"
    .. "No pace for The Twins: no pull of ours with a log, or more than one boss.")
  local other = list({ data = { pace = shape, plans = plans }, settings = { ["qol.paceWith"] = "best" } })
  assertTrue(string.find(other, "Gloomfang, Mythic: best pull, " .. day(1798690000) .. ", 12% left (0:15) · also last kill", 1, true) ~= nil, other)
  assertTrue(string.find(other, "The bar is off.", 1, true) ~= nil)
  -- One that stops early says so, a broken one too, and a key we don't know is left out.
  local odd = list({ pace = { ["3540-16"] = { kill = kill("1000,900,800", 300) }, ["3540-15"] = { kill = {} }, ["3540-17"] = {}, [7] = {}, junk = 1 } })
  assertEqual(odd, "Pace compares with the first pull on each line.\n"
    .. "Boss 3540, Mythic: last kill, " .. day(1798600000) .. " (5:00, only the first 0:06) · no wipe to compare with\n"
    .. "Boss 3540, Heroic: can't be read. Sync with the Toolkit, then /reload")
  assertEqual(list({ pace = {} }), "Pace: no pull of ours to compare with yet.")
  assertTrue(string.find(list({ data = { plans = {} } }), "may need its update", 1, true) ~= nil)
  assertTrue(string.find(list({}), "Not synced yet", 1, true) ~= nil)
end)

-- ---- Move on screen and `/tk` ----------------------------------------------

test("Pace: Move on screen has its sample, place and sizes, and the live bar waits", function()
  everyVersion({ pace = { ["3540-16"] = { kill = STEADY } } }, function(g)
    local Preview = g.RF.Preview
    g.start()
    g.run(20, 80)
    g.fighting = false -- Move on screen can't be opened in a fight
    Preview.Enter()
    assertFalse(g.shown())
    assertEqual(g.tickers, 0)
    g.run(1)
    assertFalse(g.shown(), "the live one stays away")
    local stage = Preview.GetAnchorFrame("pace")
    assertTrue(stage:IsShown())
    local s = stage.samples[1]
    assertEqual(s.number._text .. " " .. s.name._text .. " " .. s.what._text, "+2.4% Boss last kill, Dec 29")
    assertEqual(stage:GetWidth(), 220)
    assertEqual(stage:GetHeight(), s:GetHeight())
    Preview.Select("pace")
    _G.RoomFortyMoveBar.sizesBtn:Fire("OnClick")
    assertEqual(Preview.GetOpenSizesId(), "pace")
    local labels = {}
    for i, row in ipairs(_G.RoomFortyMoveSizes.rows) do labels[i] = row:IsShown() and row.lbl:GetText() or nil end
    assertEqual(table.concat(labels, ", "), "Bar width, Bar height, Text size")
    g.set("qol.paceWith", "best")
    assertEqual(s.what._text, "best pull, Dec 30, 12% left")
    g.set("qol.paceWidth", 300)
    assertEqual(stage:GetWidth(), 300)
    Preview.SetPosition(100, 50)
    assertEqual(g.RF.Profile.GetAnchor("qolPace").x, 100)
    Preview.Exit()
    assertTrue(g.shown(), "back in the same pull")
    assertEqual(g.tickers, 1)
    assertEqual(g.frame()._points[1].x, 100, "at its new place")
    assertEqual(g.frame():GetWidth(), 300)
  end)
  -- Placed before it was ever made, and the test closes Move on screen.
  game({ settings = { ["qol.pace"] = true } }, function(g)
    g.RF.Preview.Enter()
    g.RF.Preview.Select("pace")
    g.RF.Preview.SetPosition(-70, 250)
    g.slash("pace test")
    assertFalse(g.RF.Preview.IsActive())
    assertTrue(g.shown())
    assertEqual(g.frame()._points[1].x, -70)
    assertEqual(g.frame()._points[1].y, 250)
  end)
end)

test("Pace: its settings stand with the fight counters, and the texts fit their boxes", function()
  game({}, function(g)
    local P = g.RF.Profile
    local keys = {}
    for _, group in ipairs(P.GetPage("fight").groups) do
      for _, item in ipairs(group[2]) do
        if string.find(item.key, "^qol%.pace") then keys[#keys + 1] = group[1] .. ":" .. item.key end
      end
    end
    assertEqual(table.concat(keys, " "), "Pace:qol.pace Pace:qol.paceWith Pace:qol.paceWidth Pace:qol.paceHeight Pace:qol.paceFontSize")
    for _, key in ipairs({ "qol.pace", "qol.paceWith", "qol.paceWidth", "qol.paceHeight", "qol.paceFontSize" }) do
      assertTrue(P.DEFAULTS[key] ~= nil, key)
    end
    g.slash("pace test")
    local d = g.frame()
    -- Nothing is placed by a text we can't measure.
    for _, widget in ipairs({ d.name, d.number, d.what, d.middle }) do
      for _, p in ipairs(widget._points) do assertTrue(p.relTo == d.bar or p.relTo == d.body) end
    end
    assertTrue(d.number:GetWidth() > 0)
    assertEqual(d.name._points[2].point, "RIGHT")
    assertTrue(-d.name._points[2].x >= d.number:GetWidth() - d.number._points[1].x, "the name ends before the number")
  end)
end)
