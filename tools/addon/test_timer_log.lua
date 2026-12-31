-- [RoomForty_Timers] Collect and learn: the recorder, the learned lengths and phase
-- starts. Loaded by test_lua.lua; each test is a whole game
-- (`fightGame`) with Blizzard's timeline faked. No real boss data.

local h = ...
local test, assertEqual, assertTrue, assertFalse = h.test, h.assertEqual, h.assertTrue, h.assertFalse
local fightGame = h.fight

local EPOCH = 1767657600

-- timer-lengths.contract.json `bundle`, as Data.lua has it.
local function contractBundle()
  return { ["3010-15"] = {
    pulls = 4,
    lengths = {
      { 12.5, 1100001, 0, 8, 8, 1 }, { 25, 1100001, 1, 11, 11, 1 }, { 25, 1100003, 2, 6, 6, 1 },
      { 30, 1100002, 0, 4, 4, 1 }, { 41.3, 1100004, 2, 2, 1, 0 },
    },
    phases = { { 2, { 8, 40 }, 4, 1 }, { 2.5, { 17 }, 1, 0 } },
  } }
end

-- A value like the ones the game hides: every operation on it raises.
local secrets = setmetatable({}, { __mode = "k" })
local function secret()
  local value = newproxy(true)
  local mt = getmetatable(value)
  local function refuse() error("touched a hidden value", 2) end
  for _, op in ipairs({ "__eq", "__lt", "__le", "__concat", "__add", "__sub", "__mul", "__div", "__tostring",
    "__index", "__len", "__unm" }) do
    mt[op] = refuse
  end
  secrets[value] = true
  return value
end

--- A game with the Timers addon. `opts` as `fightGame`; `module` turns the module on.
local function game(opts, fn)
  local settings = { timers = true, epoch = EPOCH }
  for k, v in pairs(opts or {}) do settings[k] = v end
  fightGame(settings, function(g)
    local events, nextId = {}, 0
    _G.issecretvalue = function(v) return secrets[v] == true end
    _G.GetBuildInfo = function() return "12.1.7", "71586", "Dec 1 2026", 120107 end
    _G.C_EncounterTimeline = {
      GetEventState = function(id) return events[id] and events[id].state end,
      GetEventTimeRemaining = function(id)
        local e = events[id]
        if not e then return nil end
        if e.hiddenLeft then return secret() end
        return math.max(0, e.endsAt - g.now)
      end,
    }
    g.events = events
    g.zero = g.now
    g.RF.Timers.Recorder.ResetForTests()
    if opts and opts.module then g.RF.SetModuleEnabled("Timers", true) end

    --- A timer as Blizzard adds it. `elapsed`: how long it has run already.
    function g.add(duration, extra)
      extra = extra or {}
      nextId = nextId + 1
      local info = { id = nextId, source = extra.source or 0, duration = duration, spellName = secret() }
      events[nextId] = { state = 0, endsAt = g.now + duration - (extra.elapsed or 0), info = info }
      g.fire("ENCOUNTER_TIMELINE_EVENT_ADDED", info)
      return nextId
    end
    function g.state(id, value)
      events[id].state = value
      g.fire("ENCOUNTER_TIMELINE_EVENT_STATE_CHANGED", id)
    end
    function g.remove(id) g.fire("ENCOUNTER_TIMELINE_EVENT_REMOVED", id) end
    --- Jump to `seconds` after `zero`, with no frames drawn.
    function g.at(seconds) g.now = g.zero + seconds end
    function g.pullStart(difficulty)
      g.inEncounter = true
      g.fire("ENCOUNTER_START", 3010, "Boss", difficulty or 15, 20)
    end
    function g.pullEnd(success, difficulty)
      g.inEncounter = false
      g.fire("ENCOUNTER_END", 3010, "Boss", difficulty or 15, 20, success or 0)
    end
    function g.pulls()
      local log = _G.RoomFortyDB.timerLog
      return log and log.pulls or {}
    end
    function g.listening()
      local n = 0
      for _, f in ipairs(g.frames) do
        for name in pairs(f._events) do
          if string.find(name, "^ENCOUNTER_TIMELINE") or name == "ENCOUNTER_WARNING" then n = n + 1 end
        end
      end
      return n
    end
    function g.said_chat(text)
      for _, line in ipairs(g.chat) do
        if string.find(line, text, 1, true) then return true end
      end
      return false
    end
    fn(g)
    for _, line in ipairs(g.chat) do assertFalse(string.find(line, "hidden value", 1, true) ~= nil, line) end
  end)
end

local function same(got, want, path)
  assertEqual(type(got), type(want), path)
  if type(want) ~= "table" then
    assertEqual(got, want, path)
    return
  end
  for k, v in pairs(want) do same(got[k], v, path .. "." .. tostring(k)) end
  for k in pairs(got) do assertTrue(want[k] ~= nil, path .. ": extra " .. tostring(k)) end
end

-- ---- The recorder ------------------------------------------------------------

test("Timer log: two scripted pulls save exactly the contract's table", function()
  local saved = _G.RoomFortyDB
  dofile("tools/addon/timer-lengths.contract.sv.lua")
  local want = _G.RoomFortyDB.timerLog
  _G.RoomFortyDB = saved
  game({ bigwigs = true }, function(g)
    local function done(id, at) g.at(at); g.state(id, 2) end
    g.pullStart()
    g.at(0.02)
    local a, b = g.add(12.5), g.add(30)
    g.at(12.61)
    g.state(a, 2)
    local c = g.add(25)
    done(b, 30.04)
    g.at(37.7)
    g.state(c, 2)
    local d = g.add(25)
    g.at(60.1)
    g.state(d, 3)
    g.remove(d)
    local e, f = g.add(8), g.add(40)
    done(e, 68.15)
    g.at(95.4)
    -- Blizzard closes what still runs on the frame the fight ends.
    g.state(f, 2)
    g.pullEnd(0)

    _G.BigWigsLoader = nil
    g.bus.breakEndAt = 0
    g.RF.EncounterBus.ResetForTests()
    g.at(399.6)
    local early = g.add(12.5)
    g.at(400)
    g.pullStart()
    done(early, 412.2)
    g.at(701)
    g.pullEnd(1)
    same(_G.RoomFortyDB.timerLog, want, "timerLog")
  end)
end)

test("Timer log: short pulls, dungeons and empty pulls are not kept", function()
  game(nil, function(g)
    g.pullStart()
    g.add(10)
    g.at(19.9)
    g.pullEnd(0)
    assertEqual(#g.pulls(), 0, "under 20 s")
    g.pullStart(8)
    g.add(10)
    g.at(100)
    g.pullEnd(0, 8)
    assertEqual(#g.pulls(), 0, "not a raid difficulty")
    g.pullStart()
    g.at(200)
    g.pullEnd(0)
    assertEqual(#g.pulls(), 0, "no timers")
    for _, difficulty in ipairs({ 14, 15, 16, 17 }) do
      g.zero = g.now + 10
      g.at(0)
      g.pullStart(difficulty)
      g.add(10)
      g.at(20)
      g.pullEnd(0, difficulty)
    end
    assertEqual(#g.pulls(), 4)
    assertEqual(g.pulls()[4].difficultyId, 17)
  end)
end)

test("Timer log: only boss timers of this pull, and how each one ended", function()
  game(nil, function(g)
    g.add(11) -- 1.5 s before the pull: not ours
    g.at(0.6)
    g.add(12)
    g.at(1.5)
    g.pullStart()
    g.add(13, { source = 1 })
    g.add(14, { source = 2 })
    local removed = g.add(15)
    g.fire("ENCOUNTER_TIMELINE_EVENT_ADDED", { id = 899, source = 0, duration = secret() })
    g.fire("ENCOUNTER_TIMELINE_EVENT_ADDED", secret())
    g.fire("ENCOUNTER_TIMELINE_EVENT_ADDED", { id = secret(), source = 0, duration = 9 })
    g.fire("ENCOUNTER_TIMELINE_EVENT_ADDED", { id = 900, source = secret(), duration = 9 })
    local hiddenState = g.add(16)
    local ran = g.add(17, { elapsed = 2 })
    local open = g.add(18)
    g.events[open].hiddenLeft = true
    g.add(18.5)
    g.at(5)
    g.remove(removed)
    g.state(hiddenState, secret())
    g.state(ran, 2)
    g.at(6)
    g.state(ran, 3) -- the first ending stands
    g.remove(ran)
    g.at(30)
    g.pullEnd(0)
    g.state(open, 2) -- after the fight
    local timers = g.pulls()[1].timers
    same(timers, {
      { -0.9, 12, 28.5, 3 }, { 0, 15, 3.5, 2 }, { 0, 16, 28.5, 3 }, { -2, 17, 3.5, 1 },
      { 0, 18, 28.5, 3 }, { 0, 18.5, 28.5, 3 },
    }, "timers")
    assertEqual(g.pulls()[1].seconds, 28.5)
    for _, timer in ipairs(timers) do
      for i = 1, 4 do assertEqual(type(timer[i]), "number") end
    end
  end)
end)

test("Timer log: a timer the server would refuse is left out, not the whole pull (#368 A3)", function()
  game(nil, function(g)
    g.pullStart()
    g.add(20)
    g.add(900)
    g.add(900.4) -- a long berserk
    g.add(0.004) -- 0 once rounded
    local odd = g.add(30, { elapsed = 30 }) -- says it has no time left as it arrives
    g.state(odd, 2)
    g.at(30)
    g.pullEnd(0)
    same(g.pulls()[1].timers, { { 0, 20, 30, 3 }, { 0, 900, 30, 3 } }, "timers")
    g.zero = g.now + 10
    g.at(0)
    g.pullStart()
    g.add(1000)
    g.at(30)
    g.pullEnd(0)
    assertEqual(#g.pulls(), 1, "nothing left to send")
  end)
end)

test("Timer log: 300 timers a pull and the 40 newest pulls", function()
  game({ db = { timerLog = { v = 2, pulls = "x" } } }, function(g)
    for n = 1, 42 do
      g.zero = g.now + 10
      g.at(0)
      g.pullStart()
      for _ = 1, n == 42 and 310 or 1 do g.add(10) end
      g.at(30)
      g.pullEnd(0)
    end
    assertEqual(_G.RoomFortyDB.timerLog.v, 1)
    assertEqual(#g.pulls(), 40)
    assertEqual(#g.pulls()[40].timers, 300)
    assertTrue(g.pulls()[1].startedAt < g.pulls()[2].startedAt)
  end)
end)

test("Timer log: a broken saved table is replaced, never an error", function()
  for _, broken in ipairs({ "x", 5, { v = 1 }, { v = 1, pulls = { "x", 4, {} } },
    { v = 2, pulls = { { timers = {} } } } }) do
    game({ db = { timerLog = broken } }, function(g)
      g.pullStart()
      g.add(10)
      g.at(30)
      g.pullEnd(0)
      assertEqual(#g.pulls(), 1)
      assertFalse(g.said_chat("failed"))
    end)
  end
end)

test("Timer log: nothing from a pull joined by a /reload", function()
  game(nil, function(g)
    g.pullStart()
    g.add(10)
    g.at(30)
    g.RF.EncounterBus.ResetForTests()
    g.RF.EncounterBus.RecoverEncounterOnLogin(g.now, false)
    assertTrue(g.bus.inEncounter)
    g.add(10)
    g.at(60)
    g.pullEnd(1)
    assertEqual(#g.pulls(), 0)
  end)
end)

test("Timer log: with the module off it only listens; switched off, not even that", function()
  game(nil, function(g)
    assertEqual(g.listening(), 3)
    local shown = 0
    local owner = {}
    for _, name in ipairs({ "STARTED", "ENDED", "WARNING", "RESULT" }) do
      g.RF.RegisterCallback("TIMERS_" .. name, owner, function() shown = shown + 1 end)
    end
    g.pullStart()
    local id = g.add(10)
    g.run(10)
    g.state(id, 2)
    g.fire("ENCOUNTER_WARNING", { severity = 2 })
    g.run(20)
    g.pullEnd(1)
    assertEqual(#g.pulls(), 1)
    assertEqual(shown, 0)
    assertEqual(#g.RF.Timers.Engine.List(), 0)
    assertEqual(#g.spoken, 0)
    g.RF.Profile.SetOverride("timers.collect", false)
    assertEqual(g.listening(), 0)
    g.pullStart()
    g.add(10)
    g.run(30)
    g.pullEnd(1)
    assertEqual(#g.pulls(), 1)
    g.RF.SetModuleEnabled("Timers", true)
    assertTrue(g.listening() > 3)
    g.RF.SetModuleEnabled("Timers", false)
    assertEqual(g.listening(), 0)
  end)
end)

-- ---- Learned lengths ---------------------------------------------------------

test("Learned: sure rows only, this phase first, two spells are none", function()
  local bundle = contractBundle()
  local rows = bundle["3010-15"].lengths
  rows[#rows + 1] = { 30, 1100009, 2, 3, 3, 1 }
  rows[#rows + 1] = { 50, 1100005, 0, 3, 3, 1 }
  rows[#rows + 1] = { 50, 1100006, 0, 3, 3, 1 }
  rows[#rows + 1] = { 60, 1100007, 1, 3, 3, 1 }
  rows[#rows + 1] = { 60, 1100008, 1, 3, 3, 1 }
  rows[#rows + 1] = { 60, 1100007, 0, 3, 3, 1 }
  rows[#rows + 1] = "junk"
  rows[#rows + 1] = { 70, "x", 0, 3, 3, 1 }
  rows[#rows + 1] = { 71, 1100007, 0, 3, "3", 1 }
  game({ timerLengths = bundle }, function(g)
    local find = g.RF.Timers.Learned.Find
    assertEqual(find(3010, 15, 1, 12.5), 1100001)
    assertEqual(find(3010, 15, 1, 12.56), 1100001)
    assertEqual(find(3010, 15, 1, 12.57), nil)
    assertEqual(find(3010, 15, 1, 25), 1100001)
    assertEqual(find(3010, 15, 2, 25), 1100003)
    assertEqual(find(3010, 15, 3, 25), nil)
    assertEqual(find(3010, 15, 2, 30), 1100009, "this phase beats any phase")
    assertEqual(find(3010, 15, 1, 30), 1100002)
    assertEqual(find(3010, 15, 2, 41.3), nil, "not sure")
    assertEqual(find(3010, 15, 1, 50), nil)
    assertEqual(find(3010, 15, 1, 60), nil)
    assertEqual(find(3010, 15, 1, 70), nil)
    assertEqual(find(3010, 15, 1, 71), nil)
    assertEqual(find(3010, 16, 1, 12.5), nil)
    local phase = g.RF.Timers.Learned.PhaseFor
    assertEqual(phase(3010, 15, 1, { 40, 8 }), 2)
    assertEqual(phase(3010, 15, 1, { 8 }), nil, "partial")
    assertEqual(phase(3010, 15, 2, { 8, 40 }), nil, "not after this one")
    assertEqual(phase(3010, 15, 1, { 17 }), nil, "not sure")
    for _, broken in ipairs({ "x", { ["3010-15"] = "x" }, { ["3010-15"] = { lengths = 3, phases = 4 } },
      { ["3010-15"] = { phases = { { 2, {}, 1, 1 }, { 2, { "8" }, 1, 1 }, { "2", { 8 }, 1, 1 }, 7 } } } }) do
      _G.RoomForty_Data.timerLengths = broken
      assertEqual(find(3010, 15, 1, 12.5), nil)
      assertEqual(phase(3010, 15, 1, { 8 }), nil)
    end
  end)
end)

test("Learned: the engine names a timer it knows, before the saved times", function()
  local timeline = { casts = { { 10, 999 }, { 30, 1100001 } }, abilities = { [1100001] = { name = "Soak" } },
    phases = { { n = 1, t = 0 } } }
  game({ module = true, timerLengths = contractBundle(), timeline = timeline }, function(g)
    local Engine = g.RF.Timers.Engine
    g.RF.Profile.SetOverride("timers.useGuesses", true)
    local early = g.add(12.5)
    assertEqual(Engine.Get(early).learned, nil, "no boss yet")
    g.run(0.5)
    g.pullStart()
    assertEqual(Engine.Get(early).ability, 1100001)
    assertEqual(Engine.Get(early).label, "Soak")
    local known, unknown = g.add(30), g.add(9)
    local rec = Engine.Get(known)
    assertEqual(rec.ability, 1100002)
    assertEqual(rec.guess, 1100002)
    assertEqual(rec.learned, true)
    assertEqual(Engine.Get(unknown).learned, nil)
    g.run(0.2)
    assertEqual(Engine.Get(known).ability, 1100002, "the time guess leaves it")
    assertEqual(Engine.LastPull().known, 2)
    g.RF.Profile.SetOverride("timers.useLearned", false)
    assertEqual(Engine.Get(known).ability, nil)
    assertEqual(Engine.Get(g.add(12.5)).learned, nil)
  end)
end)

test("Learned: no learned data, the engine works as before", function()
  game({ module = true }, function(g)
    g.pullStart()
    local id = g.add(12.5)
    g.run(1)
    assertEqual(g.RF.Timers.Engine.Get(id).ability, nil)
    assertEqual(g.RF.Timers.Engine.LastPull().known, 0)
    assertFalse(g.said_chat("failed"))
  end)
end)

test("Learned: a phase from the batch renames the timers that started it", function()
  local bundle = contractBundle()
  local rows = bundle["3010-15"].lengths
  rows[#rows + 1] = { 8, 1100011, 1, 3, 3, 1 }
  rows[#rows + 1] = { 40, 1100012, 2, 3, 3, 1 }
  game({ module = true, timerLengths = bundle }, function(g)
    local Engine = g.RF.Timers.Engine
    g.pullStart()
    local before = g.add(25)
    g.run(50)
    local a, b = g.add(8), g.add(40)
    assertEqual(Engine.Get(a).ability, 1100011)
    assertEqual(Engine.Get(b).learned, nil)
    g.run(0.5)
    assertEqual(g.bus.phase, 2)
    assertEqual(Engine.Get(a).learned, nil, "phase 1's name is gone")
    assertEqual(Engine.Get(b).ability, 1100012)
    assertEqual(Engine.Get(before).ability, 1100001, "an older timer keeps its name")
    assertEqual(Engine.LastPull().known, 2)
  end)
end)

-- ---- Phase starts ------------------------------------------------------------

local function batch(g, ...)
  for _, duration in ipairs({ ... }) do g.add(duration) end
  g.run(0.5)
end

local function changes(g)
  local seen = {}
  g.RF.RegisterCallback("PHASE_CHANGED", seen, function(_, phase, at, source)
    seen[#seen + 1] = { phase = phase, at = at, source = source }
  end)
  return seen
end

test("Phases: learned starts move the clock with the module off; wrong batches don't", function()
  game({ timerLengths = contractBundle() }, function(g)
    local seen = changes(g)
    g.pullStart()
    g.run(30)
    batch(g, 8)
    batch(g, 40)
    batch(g, 8, 41)
    batch(g, 17)
    assertEqual(#seen, 0)
    local hiddenId = g.add(8)
    g.fire("ENCOUNTER_TIMELINE_EVENT_ADDED", { id = hiddenId, source = secret(), duration = 40 })
    g.fire("ENCOUNTER_TIMELINE_EVENT_ADDED", { id = 901, source = 1, duration = 40 })
    g.add(40, { elapsed = 3 })
    g.run(0.5)
    assertEqual(#seen, 0, "other sources and running timers don't count")
    local at = g.now
    batch(g, 40, 8)
    assertEqual(#seen, 1)
    assertEqual(seen[1].phase, 2)
    assertEqual(seen[1].source, "timers")
    assertEqual(seen[1].at, at)
    assertEqual(g.rt.phaseStartedAt[2], at, "reminders follow")
    batch(g, 8, 40)
    assertEqual(#seen, 1, "the same batch again")
    assertEqual(#g.RF.Timers.Engine.List(), 0)
    assertEqual(g.listening(), 3)
  end)
end)

test("Phases: an intermission is 2.5", function()
  local bundle = contractBundle()
  bundle["3010-15"].phases = { { 2, { 8, 40 }, 4, 1 }, { 2.5, { 17 }, 3, 1 }, { 3, { 17, 33 }, 3, 1 } }
  game({ timerLengths = bundle }, function(g)
    g.pullStart()
    batch(g, 8, 40)
    batch(g, 17)
    assertEqual(g.bus.phase, 2.5)
    batch(g, 17, 33)
    assertEqual(g.bus.phase, 3)
  end)
end)

test("Phases: with a boss mod loaded learned starts change nothing (#368 A1)", function()
  -- Phase 1, an intermission, phase 2; the mod says nothing until its stage 2.
  local bundle = contractBundle()
  bundle["3010-15"].phases = { { 1.5, { 8, 40 }, 4, 1 }, { 2, { 17, 33 }, 4, 1 } }
  local saved = { casts = {}, abilities = {}, phases = {
    { n = 1, t = 0, label = "Phase 1" }, { n = 2, t = 60, label = "Intermission" }, { n = 3, t = 90, label = "Phase 2" },
  } }
  game({ timerLengths = bundle, timeline = saved, bigwigs = true }, function(g)
    local seen = changes(g)
    g.RF.EncounterBus.NumberPhases(saved.phases)
    g.pullStart()
    batch(g, 8, 40)
    assertEqual(#seen, 0)
    assertEqual(g.bus.phaseSource, "pull")
    assertEqual(g.bus.realPhase, 1)
    assertFalse(g.RF.Timers.Learned.ListensForPhases())
    -- The saved times go on as if nothing was learned.
    g.at(61)
    g.RF.EncounterBus.CheckTimelinePhases(saved.phases, g.now)
    assertEqual(g.bus.phase, 1.5)
    assertEqual(g.bus.phaseSource, "timeline")
  end)
  -- Without one the same timers do move the clock.
  game({ timerLengths = bundle, timeline = saved }, function(g)
    g.pullStart()
    batch(g, 8, 40)
    assertEqual(g.bus.phase, 1.5)
  end)
  game({ timerLengths = contractBundle(), bigwigs = true }, function(g)
    g.pullStart()
    g.stage(1)
    batch(g, 8, 40)
    assertEqual(g.bus.phase, 1)
    assertFalse(g.RF.EncounterBus.SetPhase(2, "timers"))
  end)
end)

local SAVED = { casts = {}, abilities = {}, phases = {
  { n = 1, t = 0, label = "P1" }, { n = 2, t = 60, label = "P2" }, { n = 3, t = 120, label = "P3" },
} }

local function check(g)
  g.RF.EncounterBus.CheckTimelinePhases(SAVED.phases, g.now)
end

local function savedPhases(g)
  g.RF.EncounterBus.NumberPhases(SAVED.phases)
end

test("Phases: the saved times don't overtake a learned start", function()
  local bundle = contractBundle()
  bundle["3010-15"].phases = { { 2, { 8, 40 }, 4, 1 }, { 3, { 17 }, 3, 1 } }
  game({ timerLengths = bundle }, function(g)
    savedPhases(g)
    g.pullStart()
    g.at(50)
    batch(g, 8, 40)
    g.at(400)
    check(g)
    assertEqual(g.bus.phase, 2, "phase 3 is learned: wait for it")
  end)
end)

test("Phases: switched off after a learned start, the saved times go on (#368 A2)", function()
  local bundle = contractBundle()
  bundle["3010-15"].phases = { { 2, { 8, 40 }, 4, 1 }, { 3, { 17 }, 3, 1 } }
  game({ timerLengths = bundle }, function(g)
    savedPhases(g)
    g.pullStart()
    g.at(50)
    batch(g, 8, 40)
    g.RF.Profile.SetOverride("timers.useLearned", false)
    g.at(400)
    check(g)
    assertEqual(g.bus.phase, 3)
  end)
end)

test("Phases: without a learned next phase the saved times count on from the learned start", function()
  game({ timerLengths = contractBundle() }, function(g)
    savedPhases(g)
    g.pullStart()
    g.at(100) -- 40 s later than the saved pull
    batch(g, 8, 40)
    assertEqual(g.bus.phase, 2)
    g.at(159)
    check(g)
    assertEqual(g.bus.phase, 2, "phase 3 is 60 s after phase 2, not 120 s after the pull")
    g.at(160.5)
    check(g)
    assertEqual(g.bus.phase, 3)
    assertEqual(g.bus.phaseSource, "timeline")
  end)
end)

test("Phases: a learned start replaces an earlier saved-time guess", function()
  game({ timeline = SAVED, timerLengths = contractBundle() }, function(g)
    local seen = changes(g)
    savedPhases(g)
    g.pullStart()
    g.at(61)
    check(g)
    assertEqual(g.bus.phaseSource, "timeline")
    g.at(75)
    local at = g.now
    batch(g, 8, 40)
    assertEqual(g.bus.phaseStartedAt, at)
    assertEqual(g.rt.phaseStartedAt[2], at, "reminders count from the real start")
    assertEqual(#seen, 2)
    assertEqual(seen[2].source, "timers")
  end)
  -- A guess that ran past the truth is taken back.
  game({ timerLengths = contractBundle() }, function(g)
    savedPhases(g)
    g.pullStart()
    g.at(130)
    check(g)
    assertEqual(g.bus.phase, 3)
    batch(g, 8, 40)
    assertEqual(g.bus.phase, 2)
  end)
end)

test("Phases: a /reload keeps the learned phase and its start", function()
  game({ timerLengths = contractBundle() }, function(g)
    g.pullStart()
    g.at(100)
    batch(g, 8, 40)
    local db = _G.RoomFortyDB.activeEncounter
    assertEqual(db.timersStage, 2)
    local started = g.bus.timersStartedAt
    g.RF.EncounterBus.ResetForTests()
    g.RF.EncounterBus.RecoverEncounterOnLogin(g.now, false)
    assertEqual(g.bus.timersStage, 2)
    assertEqual(g.bus.realPhase, 2)
    assertTrue(math.abs(g.bus.timersStartedAt - started) < 0.01)
    g.pullEnd(0)
    g.pullStart()
    assertEqual(g.bus.timersStage, nil)
  end)
end)

test("Timer log: /tk timers check says what is known and what waits", function()
  for _, module in ipairs({ true, false }) do
    game({ module = module, timerLengths = contractBundle() }, function(g)
      g.pullStart()
      g.add(30)
      g.add(9)
      g.run(25)
      g.pullEnd(0)
      g.RF.Timers.Test.Check()
      assertTrue(g.said_chat("1 boss pulls saved for the Toolkit."))
      assertTrue(g.said_chat("Last boss pull: 2 timers, 1 known for sure."))
      assertTrue(g.said_chat("Boss 3010-15: 4 timer lengths and 1 phase starts known for sure."))
    end)
  end
end)

test("Timer log: a flex Mythic pull is logged as Mythic and finds its learned lengths", function()
  game({ timerLengths = { ["3010-16"] = contractBundle()["3010-15"] } }, function(g)
    g.pullStart(233)
    assertTrue(g.RF.Timers.Learned.NextPhase(3010, g.bus.difficultyId, 1) ~= nil, "learned data found")
    g.add(10)
    g.at(30)
    g.pullEnd(0, 233)
    assertEqual(#g.pulls(), 1)
    assertEqual(g.pulls()[1].difficultyId, 16)
    assertTrue(g.RF.Profile.GetDB().bossStats == nil or g.RF.Profile.GetDB().bossStats["3010-233"] == nil)
  end)
end)
