-- Whole pulls: the shipped files in a small game with one clock (`t.fight`).
local t = ...
local assertEqual, assertTrue, assertFalse, test = t.assertEqual, t.assertTrue, t.assertFalse, t.test
local RF, Reminders, TESTER, fightPlan, FIGHT_EPOCH = t.RF, t.Reminders, t.TESTER, t.fightPlan, t.FIGHT_EPOCH
local fightGame = t.fight

--- `change`: other opts, and `away` seconds (`login = true`: logged out and in again).
local function afterReload(g, opts, fn, change)
  local again = { away = 5 }
  for k, v in pairs(opts) do again[k] = v end
  for k, v in pairs(change or {}) do again[k] = v end
  g.fire("PLAYER_LOGOUT")
  again.db, again.now, again.inEncounter = _G.RoomFortyDB, g.now + again.away, true
  again.epoch = (opts.epoch or FIGHT_EPOCH) + g.now + again.away - (opts.now or 1000)
  fightGame(again, function(g2)
    g2.pull = g.pull
    fn(g2)
  end)
end

-- Phases 40 s apart, and a line "sN" 10 s into each: in a plan by our count, in a
-- note by `numbers` (Northern Sky's).
local function fightPhases(labels, numbers)
  local phases, cds, note = {}, {}, { "EncounterID:3429;Difficulty:Mythic;Name:X;" }
  for i, label in ipairs(labels) do
    local at = (i - 1) * 40
    phases[i] = { n = i, t = at, label = label }
    cds["s" .. i] = { at + 10, i, 10 }
    note[i + 1] = string.format("time:10;ph:%s;tag:everyone;countdown:0;text:s%d;", tostring(numbers[i]), i)
  end
  local timeline = { encounterId = 3429, difficultyId = 16, duration = 400, abilities = {}, casts = {}, phases = phases }
  return timeline, fightPlan(cds), table.concat(note, "\n")
end

local COILED = { "Stage One", "Stage Two", "Intermission", "Stage Three" }

test("A6-F1: plan and note lines play in their own phase, with a boss mod, without, and with no saved timeline", function()
  local bosses = {
    { "Coiled Altar", { 1, 2, 2.5, 3 }, { 1, 2, 2.5, 3 }, COILED },
    { "Nek'zali", { 1, 1.5, 2 }, { 1, 1.5, 2 }, { "Stage One", "Intermission", "Stage Two" } },
    { "Sentinels", { 1, 2, 3, 4 }, { 1, 2, 3, 4 }, { "Phase 1", "Phase 2", "Phase 3", "Phase 4" } },
    { "Chimaerus", { 1, 2, 1, 2 }, { 1, 2, 3, 4 }, { "Stage One", "Stage Two", "Stage One", "Stage Two" } },
    { "1, x, 1, x", { 1, 3, 1, 2 }, { 1, 2, 3, 4 }, { "Cycle", "Beast", "Cycle", "Beast" } },
  }
  for _, boss in ipairs(bosses) do
    local name, stages, numbers, labels = boss[1], boss[2], boss[3], boss[4]
    local timeline, plan, note = fightPhases(labels, numbers)
    for _, case in ipairs({ "plan", "note", "note, no timeline" }) do
      for _, mod in ipairs({ "boss mod", "alone" }) do
        local hasTimeline = case ~= "note, no timeline"
        -- Without a timeline nothing knows the last boss's phases (docs/AddonSync.md).
        if hasTimeline or (mod == "boss mod" and name ~= "1, x, 1, x") then
          fightGame({ bigwigs = mod == "boss mod", plans = { case == "plan" and plan or nil }, timeline = hasTimeline and timeline or nil }, function(g)
            if case ~= "plan" then g.Rem.LivePush.ApplyPastedNote(note, true) end
            g.start()
            local want = {}
            for i = 1, #labels do
              -- The boss mod's phases come 5 s later than the saved ones.
              local lag = g.stage and i > 1 and 5 or 0
              want[i] = "s" .. i .. "@" .. ((i - 1) * 40 + 10 + lag)
              if g.stage then
                g.stage(stages[i])
                g.stage(stages[i])
              end
              g.run(i == 1 and 45 or 40)
            end
            assertEqual(g.said(), table.concat(want, " "), name .. ", " .. case .. ", " .. mod)
          end)
        end
      end
    end
  end
end)

test("A6-F1: a skipped intermission shifts nothing; a phase never comes back", function()
  local timeline, plan = fightPhases({ "Stage One", "Intermission", "Stage Two: Coil", "Intermission", "P3" }, {})
  fightGame({ bigwigs = true, plans = { plan }, timeline = timeline }, function(g)
    g.start()
    for _, n in ipairs({ 1, 2, 2.5, 3 }) do
      g.stage(n)
      assertEqual(g.bus.phase, n)
      g.run(20)
    end
    assertEqual(g.said(), "s1@10 s3@30 s4@50 s5@70")
    g.stage(1) -- a lower number is a new phase, not the first one again
    g.run(20)
    assertEqual(g.bus.phase, 4)
    assertEqual(g.said(), "s1@10 s3@30 s4@50 s5@70")
  end)
  -- Straight from Stage One to Stage Three.
  timeline, plan = fightPhases(COILED, {})
  fightGame({ bigwigs = true, plans = { plan }, timeline = timeline }, function(g)
    g.start()
    g.stage(1)
    g.run(20)
    g.stage(3)
    g.run(20)
    assertEqual(g.said(), "s1@10 s4@30")
  end)
end)

test("A6-F1: phases the saved log never reached keep their own numbers", function()
  local _, plan, note = fightPhases(COILED, { 1, 2, 2.5, 3 })
  local wipe = fightPhases({ "Stage One", "Stage Two", "Intermission" }, {})
  for _, case in ipairs({ "plan", "note" }) do
    fightGame({ bigwigs = true, plans = { case == "plan" and plan or nil }, timeline = wipe }, function(g)
      if case == "note" then g.Rem.LivePush.ApplyPastedNote(note, false) end
      g.start()
      for _, n in ipairs({ 1, 2, 2.5, 3 }) do
        g.stage(n)
        g.run(20)
      end
      assertEqual(g.said(), "s1@10 s2@30 s3@50 s4@70", case)
    end)
  end
  -- With no timeline at all a plan's number is the boss mod's, as before.
  fightGame({ bigwigs = true, plans = { fightPlan({ p1 = { 5, 1, 5 }, p3 = { 100, 3, 10 } }) } }, function(g)
    g.start()
    g.stage(1)
    g.run(20)
    g.stage(3)
    g.run(20)
    assertEqual(g.said(), "p1@5 p3@30")
  end)
end)

test("A6-F1: a boss mod that reports late corrects phases the saved times started too early", function()
  local timeline, plan = fightPhases(COILED, {})
  fightGame({ bigwigs = true, plans = { plan }, timeline = timeline }, function(g)
    g.start()
    g.run(85) -- by the saved times this is the intermission
    assertEqual(g.bus.phase, 2.5)
    g.stage(2)
    assertEqual(g.bus.phase, 2)
    g.run(20)
    g.stage(2.5)
    g.run(1)
    g.stage(3)
    g.run(15)
    assertEqual(g.bus.phase, 3)
    assertTrue(string.find(g.said(), "s4@116", 1, true) ~= nil, g.said())
  end)
end)

test("A6-F1: the first boss mod to report owns the fight", function()
  local Bus = RF.EncounterBus
  Bus.ResetForTests()
  Bus.StartEncounter(3429, "Boss", 16, 20, 100)
  Bus.SetPhase(1, "bigwigs", 100)
  assertTrue(Bus.SetPhase(2, "bigwigs", 150))
  assertFalse(Bus.SetPhase(1, "dbm", 151))
  assertFalse(Bus.SetPhase(2, "dbm", 152))
  assertEqual(Bus.GetState().phase, 2)
  assertEqual(Bus.GetState().phaseSource, "bigwigs")
  -- The next pull is open again.
  Bus.StartEncounter(3429, "Boss", 16, 20, 300)
  assertTrue(Bus.SetPhase(2, "dbm", 350))
  Bus.ResetForTests()
end)

test("A6-F1: saved phases are numbered 1, 2, 2.5, 3, by the server's flag when it sends one", function()
  local function stages(list)
    local phases = {}
    for i, p in ipairs(list) do phases[i] = { n = i, t = i * 10, label = p[1], intermission = p[2] } end
    local out = {}
    for i, p in ipairs(RF.EncounterBus.NumberPhases(phases)) do out[i] = p.stage end
    return table.concat(out, " ")
  end
  assertEqual(stages({ { "Stage One" }, { "Stage Two" }, { "Intermission: Coil" }, { "Stage Three" } }), "1 2 2.5 3")
  assertEqual(stages({ { "P1" }, { "Intermission 1" }, { "Intermission 2" }, { "P2" } }), "1 1.5 1.75 2")
  assertEqual(stages({ { "P1" }, { "The Void", true }, { "Intermission?", false } }), "1 1.5 2")
  assertEqual(stages({ { nil }, { nil } }), "1 2")
  assertEqual(#RF.EncounterBus.NumberPhases(nil), 0)
end)

test("A6-F1: dragging a pasted line stores the note's number, your own line our count", function()
  local timeline = fightPhases(COILED, {})
  local db = {}
  Reminders.PlanMerge.StorePaste({
    encounterId = 3429, difficultyId = 16,
    reminders = { { t = 10, pt = 10, ph = 2.5, timer = "phase", tag = "everyone", text = "Pasted" } },
  }, 1, 0, db)
  local function build()
    return Reminders.TimelineModel.Build(nil, timeline, TESTER, { db = db, bossKey = "3429-16" })
  end
  local model = build()
  local line = model.own[1]
  assertEqual(line.ph, 3) -- drawn in the third phase
  assertEqual(line.absT, 90)
  assertEqual(line.stage, 2.5)
  assertEqual(line.phaseMissing, nil)
  assertTrue(Reminders.TimelineModel.Retime(model, line, 125) ~= nil)
  local custom = db.personalReminders["3429-16"].custom
  assertEqual(custom[1].ph, 3) -- Stage Three
  assertEqual(custom[1].pt, 5)
  model = build()
  assertEqual(model.own[1].ph, 4)
  assertTrue(Reminders.TimelineModel.Add(model, { text = "Mine" }, 125) ~= nil)
  assertEqual(custom[2].ph, 4)
  for _, own in ipairs(build().own) do assertEqual(own.stage, 3) end
end)

test("A6-F2: after a /reload the later phases still play, on the saved times or a boss mod's", function()
  local timeline = fightPhases(COILED, {})
  local plan = fightPlan({ p1 = { 50, 1, 50 }, p2 = { 50, 2, 10 }, p3 = { 125, 4, 5 } })
  local opts = { bigwigs = true, plans = { plan }, timeline = timeline }
  for _, reported in ipairs({ true, false }) do
    fightGame(opts, function(g)
      g.start()
      if reported then g.stage(1) end
      g.run(30)
      afterReload(g, opts, function(g2)
        assertTrue(g2.rt.active)
        g2.run(100)
        assertEqual(g2.said(), "p1@50 p2@50 p3@125", tostring(reported))
      end)
    end)
  end
  -- One that does come back takes over, and saying where the fight is moves nothing.
  fightGame(opts, function(g)
    g.start()
    g.stage(1)
    g.run(20)
    g.stage(2)
    g.run(5)
    afterReload(g, opts, function(g2)
      g2.stage(2)
      assertEqual(g2.bus.phase, 2)
      assertTrue(g2.now - g2.bus.phaseStartedAt > 8, "phase 2 began before the /reload")
      g2.run(20)
      g2.stage(2.5)
      g2.run(1)
      g2.stage(3)
      g2.run(10)
      assertTrue(string.find(g2.said(), "p3@56", 1, true) ~= nil, g2.said())
    end)
  end)
end)

test("A7-F6: logging back in continues the pull only within a minute, else plays nothing", function()
  local opts = { plans = { fightPlan({ late = { 100 } }) } }
  for _, case in ipairs({ { 40, "late@100" }, { 60, "" }, { 180, "" } }) do
    fightGame(opts, function(g)
      g.start()
      g.run(20)
      afterReload(g, opts, function(g2)
        g2.run(90)
        assertEqual(g2.said(), case[2], case[1] .. " s away")
        assertTrue(g2.bus.inEncounter)
        assertEqual(g2.bus.encounterId, case[2] ~= "" and 3429 or nil)
        if case[2] == "" then
          -- A /reload later in that fight doesn't bring the old pull back.
          afterReload(g2, { plans = opts.plans, now = g2.now }, function(g3)
            assertEqual(g3.bus.encounterId, nil)
          end)
        end
      end, { login = true, away = case[1] })
    end)
  end
end)

test("A7-F8: leaving a boss fight that never ended ends it at the loading screen", function()
  fightGame({ plans = { fightPlan({ early = { 10 }, late = { 60 } }) } }, function(g)
    g.start()
    g.run(20)
    -- A loading screen inside the fight changes nothing.
    g.fire("PLAYER_ENTERING_WORLD", false, false)
    assertTrue(g.rt.active)
    g.inEncounter = false
    g.fire("PLAYER_ENTERING_WORLD", false, false)
    assertFalse(g.bus.inEncounter)
    assertFalse(g.RF.Comms.IsLockedDown())
    assertEqual(_G.RoomFortyDB.activeEncounter, nil)
    g.run(60)
    assertEqual(g.said(), "early@10")
    assertTrue(g.RF.EncounterBus.RequestPull("10"))
  end)
end)

test("A6-F10: the clocks are exact after a /reload, and fall back to the server's time", function()
  for _, part in ipairs({ 0.05, 0.5, 0.95 }) do
    local opts = { bigwigs = true, plans = { fightPlan({ late = { 60 } }) }, epoch = FIGHT_EPOCH + part }
    fightGame(opts, function(g)
      g.start()
      g.stage(1)
      g.run(20.3)
      g.stage(2)
      g.run(10.6)
      local phaseAt = g.bus.phaseStartedAt
      afterReload(g, opts, function(g2)
        assertTrue(math.abs(g2.bus.startedAt - g.pull) < 0.01, "pull off by " .. g2.bus.startedAt - g.pull)
        assertTrue(math.abs(g2.bus.phaseStartedAt - phaseAt) < 0.01)
      end)
    end)
  end
  -- The PC was restarted: its own clock says nothing about the pull.
  local opts = { plans = { fightPlan({ late = { 60 } }) } }
  fightGame(opts, function(g)
    g.start()
    g.run(30)
    _G.RoomFortyDB.activeEncounter.startedClock = 5
    afterReload(g, opts, function(g2)
      assertTrue(math.abs(g2.bus.startedAt - g.pull) <= 1)
    end)
  end)
end)

-- The game's addon message throttle: 10 at once, then one a second. Everything let
-- through lands in `out` as `{ at, wire }`; `whole()` counts complete messages.
local function throttled(g)
  local left, last, out = 10, g.now, {}
  g.send = function(_, wire)
    left, last = math.min(10, left + g.now - last), g.now
    if left < 1 then return 3 end
    left = left - 1
    out[#out + 1] = { at = g.now, wire = wire }
    return 0
  end
  local function whole()
    local parts, count = {}, 0
    for _, o in ipairs(out) do
      local id, idx, total = string.match(o.wire, "^RF1|([^|]+)|(%d+)/(%d+)|")
      parts[id] = parts[id] or { left = tonumber(total) }
      if not parts[id][idx] then
        parts[id][idx], parts[id].left = true, parts[id].left - 1
        if parts[id].left == 0 then count = count + 1 end
      end
    end
    return count
  end
  return out, whole
end

-- A note for `bosses` bosses, `lines` each.
local function bigNote(bosses, lines)
  local note = {}
  for b = 1, bosses do
    note[#note + 1] = "EncounterID:" .. (3428 + b) .. ";Difficulty:Mythic;Name:Boss " .. b .. ";"
    for i = 1, lines do note[#note + 1] = string.format("time:%d;ph:1;tag:healer;text:Line %d for boss %d;", i * 10, i, b) end
  end
  return table.concat(note, "\n")
end

test("A6-F3: last week's push never beats this week's plan, and ends at the reset", function()
  local SUNDAY, MONDAY, WEDNESDAY = 1798394400, 1798498800, 1798671600 -- 12-27, 12-28, 12-30 (reset 12-29)
  local PM = Reminders.PlanMerge
  local function plan(week, rev, line) return fightPlan({ [line] = { 10 } }, { week = week, planRev = rev * 1000000 }) end
  local last, this = plan("2026-12-22", MONDAY, "last"), plan("2026-12-29", SUNDAY, "this")
  local function saysOn(epoch, week, plans, push)
    local line
    fightGame({ epoch = epoch, week = week, plans = plans, db = { livePush = { ["3429-16"] = push } } }, function(g)
      g.start()
      g.run(12)
      line = g.said()
    end)
    return line
  end
  assertEqual(saysOn(WEDNESDAY, "2026-12-29", { this }, last), "this@10")
  assertEqual(saysOn(WEDNESDAY, "2026-12-29", {}, last), "", "an old push plays for nobody")
  -- Within the week the newer one wins, as always.
  assertEqual(saysOn(MONDAY, "2026-12-22", { plan("2026-12-22", SUNDAY, "older"), this }, last), "last@10")
  -- Next week's plan doesn't take over tonight, whatever its revision.
  assertEqual(saysOn(SUNDAY, "2026-12-22", { plan("2026-12-22", SUNDAY - 9000, "tonight") }, this), "tonight@10")

  -- A note has no week: it belongs to the one it was sent in.
  local note = { encounterId = 3429, difficultyId = 16, planRev = MONDAY * 1000000, reminders = { { t = 5, text = "Note" } } }
  local db = { livePush = { ["3429-16"] = note } }
  local _, src = PM.SelectActivePlan(3429, 16, {}, db, MONDAY + 60)
  assertEqual(src, "livePush")
  assertEqual((PM.SelectActivePlan(3429, 16, {}, db, WEDNESDAY)), nil)

  -- Still logged in after the reset: this week's push gets in, last week's is gone at login.
  fightGame({ epoch = WEDNESDAY, db = { livePush = { ["3429-16"] = last, ["3420-16"] = last } } }, function(g)
    assertEqual(next(_G.RoomFortyDB.livePush), nil)
    assertEqual(#g.Rem.Engine.ListAvailableBosses(), 0)
    _G.RoomFortyDB.livePush["3429-16"] = last
    assertEqual(#g.Rem.Engine.ListAvailableBosses(), 0)
    assertTrue(g.Rem.PlanMerge.AcceptLivePush(this))
    assertFalse(g.Rem.PlanMerge.AcceptLivePush(last))
    assertEqual(_G.RoomFortyDB.livePush["3429-16"], this)
  end)

  -- With nothing stored yet, an officer without this week's plan sends last week's:
  -- it is not kept, not announced, and nobody's boss changes.
  fightGame({ epoch = WEDNESDAY }, function(g)
    local updates = 0
    g.RF.RegisterCallback("PLAN_UPDATED", "old week test", function() updates = updates + 1 end)
    local before = #g.chat
    local ok, why = g.Rem.LivePush.HandleInboundPlanPush(last, "Officer-Area52")
    assertFalse(ok)
    assertEqual(why, "old_week")
    assertEqual(#g.chat, before)
    assertEqual(updates, 0)
    assertEqual(next(_G.RoomFortyDB.livePush or {}), nil)
    assertTrue(g.Rem.LivePush.HandleInboundPlanPush(this, "Officer-Area52"))
    assertEqual(updates, 1)
  end)

  -- And that officer is told instead of "Pushed plan": once by ready checks, always by hand.
  fightGame({ epoch = WEDNESDAY, week = "2026-12-22", plans = { last } }, function(g)
    local out = throttled(g)
    g.Rem.Engine.LoadBoss(3429, 16)
    g.rt.plan = last
    local function told()
      local n = 0
      for _, m in ipairs(g.chat) do
        assertEqual(string.find(m, "Pushed plan", 1, true), nil)
        if string.find(m, "from an earlier raid week", 1, true) then n = n + 1 end
      end
      return n
    end
    assertFalse(g.Rem.LivePush.OnReadyCheck())
    assertFalse(g.Rem.LivePush.OnReadyCheck())
    assertEqual(told(), 1)
    assertFalse((g.Rem.LivePush.PushPlan(last, false)))
    assertEqual(told(), 2)
    assertEqual(#out, 0)
  end)
end)

test("A6-F4: a note for eight bosses reaches the raid whole through the game's throttle", function()
  fightGame({}, function(g)
    local _, whole = throttled(g)
    g.Rem.LivePush.ApplyPastedNote(bigNote(8, 12), true)
    g.run(130)
    assertEqual(g.RF.Comms.GetQueueLength(), 0)
    assertEqual(whole(), 9, "the eight, and which one is loaded")
  end)
end)

test("A7-F1: a pull timer goes ahead of a waiting plan, and never out after the fight", function()
  -- What reached the raid as a pull timer, in seconds since it was started.
  local function pullsSent(out, from)
    local times = {}
    for _, o in ipairs(out) do
      if string.find(o.wire, "|PULL|", 1, true) then times[#times + 1] = o.at - from end
    end
    return times
  end
  fightGame({}, function(g)
    local out, whole = throttled(g)
    g.Rem.LivePush.ApplyPastedNote(bigNote(1, 60), true)
    assertTrue(g.RF.Comms.GetQueueLength() > 12, "the note must not fit at once")
    g.run(3)
    local at = g.now
    assertTrue(g.RF.EncounterBus.RequestPull("10"))
    g.run(10)
    local times = pullsSent(out, at)
    assertEqual(#times, 1)
    assertTrue(times[1] <= 1.1, "sent after " .. times[1])
    g.start()
    g.run(60)
    g.finish()
    g.run(60)
    assertEqual(#pullsSent(out, at), 1)
    assertEqual(whole(), 3, "the note, its boss and the pull timer")
  end)
  -- Pulled before it was out: it must not start a countdown after the wipe.
  fightGame({}, function(g)
    local out = throttled(g)
    g.Rem.LivePush.ApplyPastedNote(bigNote(1, 60), true)
    local at = g.now
    g.RF.EncounterBus.RequestPull("10")
    g.start()
    g.run(60)
    g.finish()
    g.run(60)
    assertEqual(#pullsSent(out, at), 0)
    assertEqual(g.RF.Comms.GetQueueLength(), 0)
  end)
end)

test("A7-F2/A6-F8: a push cut off by a pull arrives after the fight, and counts as sent only then", function()
  local boss = fightPlan({ line = { 10 } }, { notes = {} })
  for i = 1, 120 do boss.notes["n" .. i] = { t = i * 5, who = "all", text = "Line " .. i } end
  local early, late = {}, {}
  fightGame({ plans = { boss } }, function(g)
    local out = throttled(g)
    local LivePush = g.Rem.LivePush
    g.Rem.Engine.LoadBoss(3429, 16)
    assertTrue(LivePush.OnReadyCheck())
    g.run(3)
    local before, queued = #out, g.RF.Comms.GetQueueLength()
    assertTrue(queued > 5)
    assertFalse(LivePush.OnReadyCheck(), "it is still on its way")
    g.start()
    g.run(60)
    assertEqual(#out, before)
    g.finish()
    g.run(60)
    assertEqual(#out, before * 2 + queued, "the whole message again")
    assertFalse(LivePush.OnReadyCheck(), "out by now")
    for i, o in ipairs(out) do
      local half = i <= before and early or late
      half[#half + 1] = o.wire
    end
    -- Lost instead (not in a group any more): the next ready check sends it again.
    local newer = fightPlan({}, { notes = boss.notes, planRev = boss.planRev + 1 })
    g.rt.plan = newer
    g.send = function() return 5 end
    LivePush.OnReadyCheck()
    g.send = nil
    assertTrue(LivePush.OnReadyCheck())
    assertFalse(LivePush.OnReadyCheck())
  end)
  local other = "RF1|zz-1|1/1|HELLO|P:B1"
  local function arrives(rest, first)
    local ok
    fightGame({}, function(g)
      local function get(wires) for _, w in ipairs(wires) do g.fire("CHAT_MSG_ADDON", "RF40", w, "RAID", "Officer-Area52") end end
      get(early)
      g.start()
      g.run(60)
      if first == "in the fight" then get({ other }) end
      g.finish()
      if first == "after it" then get({ other }) end
      get(rest)
      ok = _G.RoomFortyDB.livePush["3429-16"] ~= nil
    end)
    return ok
  end
  assertTrue(arrives(late, "after it"))
  -- An older addon sends only the rest.
  local rest = {}
  for i = #early + 1, #late do rest[#rest + 1] = late[i] end
  assertTrue(arrives(rest, "after it"))
  assertTrue(arrives(rest, "in the fight"))
end)

test("#330 A2: a push that was lost goes out on the next ready check, whatever else is queued", function()
  fightGame({ plans = { fightPlan({ line = { 10 } }) } }, function(g)
    local LivePush = g.Rem.LivePush
    g.Rem.Engine.LoadBoss(3429, 16)
    g.send = function() return 5 end -- not in a group: dropped
    LivePush.OnReadyCheck()
    assertEqual(g.RF.Comms.GetQueueLength(), 0)
    g.send = function() return 3 end -- another message waits on the throttle
    g.RF.Comms.Send("PLAN_PUSH", { other = true })
    assertTrue(g.RF.Comms.GetQueueLength() > 0)
    assertTrue(LivePush.OnReadyCheck(), "not held up by the other one")
    assertFalse(LivePush.OnReadyCheck(), "now it is on its way itself")
  end)
end)

test("#330 A3: a message cut in the middle of a flush starts over, however short the lockdown", function()
  fightGame({}, function(g)
    local out, locked = {}, false
    _G.C_ChatInfo.InChatMessagingLockdown = function() return locked end
    g.send = function(_, wire)
      out[#out + 1] = wire
      if #out == 2 then locked = true end
      return 0
    end
    local packets = g.RF.Comms.Send("PLAN_PUSH", { blob = string.rep("abcdefgh", 150) })
    assertTrue(packets > 3)
    assertEqual(#out, 2)
    locked = false
    g.run(5)
    assertEqual(#out, 2 + packets, "from its first packet")
    assertEqual(out[3], out[1])
  end)
end)

test("A6-F5: a note with the same boss twice keeps both parts", function()
  local blocks = Reminders.NoteParser.Parse(table.concat({
    "EncounterID:3429;Difficulty:Mythic;Name:Coiled Altar;",
    "time:10;ph:1;tag:everyone;text:Raid one;",
    "time:20;ph:1;tag:healer;text:Raid two;",
    "EncounterID:3429;Difficulty:Heroic;Name:Coiled Altar;",
    "time:15;ph:1;tag:everyone;text:Heroic;",
    "EncounterID:3429;Difficulty:Mythic;Name:Coiled Altar;",
    "time:30;ph:1;tag:healer;text:Healer note;",
    "Bring flasks",
  }, "\n"))
  assertEqual(#blocks, 2)
  assertEqual(#blocks[1].reminders, 3)
  assertEqual(blocks[1].reminders[3].text, "Healer note")
  assertEqual(blocks[1].staticLines[1], "Bring flasks")
  assertEqual(#blocks[2].reminders, 1)
end)

test("A6-F9: one pull timer that arrives four times says each line once", function()
  local plan = fightPlan({ Prepot = { -10 }, Bubble = { -5 } })
  plan.cds.Bubble.countdown = 5
  fightGame({ bigwigs = true, plans = { plan } }, function(g)
    local sent = 0
    _G.C_PartyInfo = { DoCountdown = function(sec)
      g.later(0.1, function()
        g.fire("START_PLAYER_COUNTDOWN", "guid", sec, sec)
        g.bigWigsPull(sec)
      end)
    end }
    g.send = function(prefix, wire, channel)
      sent = sent + 1
      g.later(0.6, function() g.fire("CHAT_MSG_ADDON", prefix, wire, channel, "Tester-Area52") end)
      return 0
    end
    g.pull = g.now + 10
    assertTrue(g.RF.EncounterBus.RequestPull("10"))
    g.run(9)
    assertEqual(sent, 1)
    local said = {}
    for _, s in ipairs(g.spoken) do said[s.text] = (said[s.text] or 0) + 1 end
    assertEqual(said.Prepot, 1)
    assertEqual(said.Bubble, 1)
    for n = 1, 5 do assertTrue((said[tostring(n)] or 0) <= 1, n .. " said twice") end
    -- A new timer starts over.
    g.run(5)
    g.RF.EncounterBus.StartPull(10)
    g.run(3)
    g.RF.EncounterBus.StartPull(10)
    g.run(1)
    said = 0
    for _, s in ipairs(g.spoken) do said = said + (s.text == "Prepot" and 1 or 0) end
    assertEqual(said, 3)
  end)
end)

test("A6-F11: a line said on the saved time is said again when the phase really starts", function()
  local timeline = fightPhases({ "Stage One", "Stage Two" }, {})
  local plan = fightPlan({ start = { 40, 2, 0 }, soon = { 45, 2, 5 }, p1 = { 70, 1, 70 } })
  fightGame({ bigwigs = true, plans = { plan }, timeline = timeline }, function(g)
    g.start()
    g.run(60)
    g.stage(2)
    g.run(20)
    assertEqual(g.said(), "start@40 soon@45 start@60 soon@65 p1@70")
  end)
  -- The saved time was right to a second: nothing is said twice.
  fightGame({ bigwigs = true, plans = { plan }, timeline = timeline }, function(g)
    g.start()
    g.run(41)
    g.stage(2)
    g.run(10)
    assertEqual(g.said(), "start@40 soon@46")
  end)
end)

test("A6-F12: Reminders turned off and on during a pull go on", function()
  local timeline = fightPhases({ "Stage One", "Stage Two" }, {})
  local plan = fightPlan({ gone = { 3 }, off = { 6 }, p1 = { 20 }, p2 = { 45, 2, 5 } })
  fightGame({ plans = { plan }, timeline = timeline }, function(g)
    g.start()
    g.run(5)
    g.RF.SetModuleEnabled("Reminders", false)
    g.run(5)
    g.RF.SetModuleEnabled("Reminders", true)
    assertTrue(g.rt.active)
    g.run(45)
    assertEqual(g.said(), "gone@3 p1@20 p2@45")
    g.finish()
    assertFalse(g.rt.active)
  end)
end)

test("A6-F13: recovery and your role work without the global names Blizzard will remove", function()
  local opts = { plans = { fightPlan({ late = { 60 } }) } }
  fightGame(opts, function(g)
    g.start()
    g.run(20)
    afterReload(g, opts, function(g2)
      assertEqual(g2.bus.encounterId, 3429)
      assertEqual(g2.RF.GetPlayerIdentity().role, "healer")
      assertEqual(g2.RF.GetPlayerIdentity().specId, 256)
      assertEqual((g2.RF.Profile.BindCurrentSpec()), 256)
    end, { newNames = true })
  end)
end)

-- ---- The ready check sends every changed plan of the week (A6-F7) -----------

local WEEK = "2026-12-22"

--- A plan of boss `enc` with `lines` cooldowns.
local function bossPlan(enc, lines, extra)
  local cds = {}
  for i = 1, lines or 1 do cds["c" .. i] = { i * 5 } end
  local plan = fightPlan(cds, { encounterId = enc, planId = enc .. "-16" })
  for k, v in pairs(extra or {}) do plan[k] = v end
  return plan
end

--- The plans in what went out, in the order they finished: `{ boss, kind, extra, at }`.
--- `kind` is "PUSH", "MORE", or "BOSS" for the leader's word, which holds no plan.
local function plansSent(g, out, from)
  local parts, list = {}, {}
  for i = from or 1, #out do
    local id, idx, total, kind, chunk = string.match(out[i].wire, "^RF1|([^|]+)|(%d+)/(%d+)|PLAN_(%u+)|(.*)$")
    if kind then
      parts[id] = parts[id] or {}
      parts[id][tonumber(idx)] = chunk
      local n = 0
      for _ in pairs(parts[id]) do n = n + 1 end
      if n == tonumber(total) then
        local plan = g.RF.Comms.DecodePayload(table.concat(parts[id]))
        list[#list + 1] = { boss = plan.encounterId or plan.e, kind = kind, extra = plan.extra == true, at = out[i].at }
      end
    end
  end
  return list
end

local function bosses(g, out, from)
  local ids = {}
  for _, p in ipairs(plansSent(g, out, from)) do
    if p.kind ~= "BOSS" then ids[#ids + 1] = p.boss end
  end
  return table.concat(ids, " ")
end

local function said(g, text)
  local n = 0
  for _, m in ipairs(g.chat) do
    if string.find(m, text, 1, true) then n = n + 1 end
  end
  return n
end

test("A6-F7: a ready check sends this week's other changed plans, after the loaded one", function()
  local heroic = bossPlan(3433, 1, { difficultyId = 15 })
  local last = bossPlan(3434, 1, { week = "2026-12-15" })
  local nextWeek = bossPlan(3435, 1, { week = "2026-12-29" })
  local empty = bossPlan(3436, 0)
  fightGame({ plans = { bossPlan(3430), bossPlan(3429), heroic, last, nextWeek, empty, bossPlan(3431) } }, function(g)
    local out = throttled(g)
    g.Rem.Engine.LoadBoss(3429, 16)
    assertTrue(g.Rem.LivePush.OnReadyCheck())
    g.run(5)
    assertEqual(bosses(g, out), "3429 3430 3431")
    local sent = plansSent(g, out)
    -- 0.2.13 and older don't know `PLAN_MORE`: every `PLAN_PUSH` changes their boss.
    assertEqual(sent[1].kind .. " " .. sent[2].kind .. " " .. sent[3].kind, "PUSH MORE MORE")
    assertTrue(sent[1].extra and sent[2].extra and sent[3].extra)
    assertEqual(said(g, "Sending the plans of 2 more bosses to the raid."), 1)
    assertEqual(said(g, "earlier raid week"), 0)

    -- A second ready check sends and says nothing, also after another boss loaded by itself.
    local before = #out
    assertFalse(g.Rem.LivePush.OnReadyCheck())
    g.Rem.Engine.LoadBoss(3430, 16)
    assertFalse(g.Rem.LivePush.OnReadyCheck())
    g.run(5)
    assertEqual(#out, before)
    assertEqual(said(g, "Sending the plans of"), 1)

    -- Only what changed.
    g.run(20)
    before = #out
    _G.RoomForty_Data.plans[7].planRev = _G.RoomForty_Data.plans[7].planRev + 1
    assertTrue(g.Rem.LivePush.OnReadyCheck())
    g.run(5)
    assertEqual(bosses(g, out, before + 1), "3431")
    assertEqual(said(g, "Sending the plans of 1 more boss to the raid."), 1)

    -- `/tk push clear` starts over.
    g.run(20)
    before = #out
    g.Rem.LivePush.ClearLivePush()
    assertTrue(g.Rem.LivePush.OnReadyCheck())
    g.run(10)
    assertEqual(bosses(g, out, before + 1), "3430 3429 3431")
  end)
end)

test("A6-F7: only the leader sends the other bosses", function()
  fightGame({ plans = { bossPlan(3429), bossPlan(3430) } }, function(g)
    local out = throttled(g)
    _G.UnitIsGroupLeader = function(u) return u == "raid2" end
    _G.UnitIsGroupAssistant = function(u) return u == "player" end
    g.Rem.Engine.LoadBoss(3429, 16)
    assertTrue(g.Rem.LivePush.OnReadyCheck())
    g.run(5)
    assertEqual(bosses(g, out), "3429")
    assertEqual(said(g, "Sending the plans of"), 0)
  end)
end)

test("A6-F7: a newer pushed copy of another boss is what goes out; no loaded plan is fine", function()
  local pushed = bossPlan(3430, 2, { planRev = 1797400000000001 })
  fightGame({ plans = { bossPlan(3430) }, db = { livePush = { ["3430-16"] = pushed } } }, function(g)
    local out = throttled(g)
    g.Rem.Engine.LoadBoss(3429, 16)
    assertTrue(g.Rem.LivePush.OnReadyCheck())
    g.run(5)
    assertEqual(bosses(g, out), "3430")
    local id, chunks = nil, {}
    for _, o in ipairs(out) do chunks[#chunks + 1] = string.match(o.wire, "|PLAN_MORE|(.*)$") end
    id = g.RF.Comms.DecodePayload(table.concat(chunks))
    assertEqual(id.planRev, pushed.planRev)
  end)
end)

--- Eight bosses with a plan each, 3429 first.
local function eightPlans()
  local plans = {}
  for i = 1, 8 do plans[i] = bossPlan(3428 + i, 40) end
  return plans
end
local EIGHT = "3429 3430 3431 3432 3433 3434 3435 3436"

test("A6-F7: eight plans arrive whole, one at a time, and other messages don't wait for them all", function()
  fightGame({ plans = eightPlans() }, function(g)
    local out, whole = throttled(g)
    g.Rem.Engine.LoadBoss(3429, 16)
    assertTrue(g.Rem.LivePush.OnReadyCheck())
    local one = g.RF.Comms.EstimateBudget("PLAN_PUSH", _G.RoomForty_Data.plans[1])
    assertTrue(one * 8 > g.RF.Comms.MAX_OUTBOUND_QUEUE, "they wouldn't all fit the queue")
    assertTrue(g.RF.Comms.GetQueueLength() < one, "only the loaded one is queued")
    g.run(15) -- the second boss is going out
    g.RF.Comms.Send("L_SYNC", { s = 1 })
    local at, mark = g.now, #out
    g.run(400)
    local lootAt
    for i = mark + 1, #out do
      if string.find(out[i].wire, "|L_SYNC|", 1, true) then lootAt = out[i].at - at break end
    end
    assertTrue(lootAt and lootAt <= one, "the loot message waited " .. tostring(lootAt) .. " s")
    assertEqual(bosses(g, out), EIGHT)
    assertEqual(whole(), 9, "eight plans and the loot message")
    assertEqual(g.RF.Comms.GetQueueLength(), 0)
  end)
end)

test("A6-F7: a pull in the middle loses nothing", function()
  fightGame({ plans = eightPlans() }, function(g)
    local out = throttled(g)
    g.Rem.Engine.LoadBoss(3429, 16)
    g.Rem.LivePush.OnReadyCheck()
    g.run(30)
    -- A second ready check while they go out adds nothing.
    g.Rem.LivePush.OnReadyCheck()
    assertEqual(said(g, "Sending the plans of"), 1)
    local before = #out
    g.start()
    g.run(120)
    assertEqual(#out, before, "nothing during the fight")
    g.finish()
    g.run(400)
    assertEqual(bosses(g, out), EIGHT)
  end)
end)

test("A6-F7: after a lost plan the next ready check sends what is missing", function()
  fightGame({ plans = { bossPlan(3429), bossPlan(3430), bossPlan(3431) } }, function(g)
    g.Rem.Engine.LoadBoss(3429, 16)
    g.send = function() return 5 end -- not in a group: dropped
    g.Rem.LivePush.OnReadyCheck()
    g.run(5)
    local out = throttled(g)
    assertTrue(g.Rem.LivePush.OnReadyCheck())
    g.run(5)
    assertEqual(bosses(g, out), "3429 3430 3431")
  end)
end)

test("A6-F7: switching the setting off stops what is still to send", function()
  fightGame({ plans = eightPlans() }, function(g)
    local out = throttled(g)
    g.Rem.Engine.LoadBoss(3429, 16)
    g.Rem.LivePush.OnReadyCheck()
    g.RF.Profile.SetOverride("reminders.autoPushOnReadyCheck", false)
    g.run(100)
    assertEqual(bosses(g, out), "3429")
  end)
end)

test("A6-F7: someone who joins, or comes online, gets what they missed, once", function()
  fightGame({ plans = { bossPlan(3429), bossPlan(3430) } }, function(g)
    local out = throttled(g)
    local names, offline = { "Tester", "Officer", "Sleeper" }, { Sleeper = true }
    _G.GetNumGroupMembers = function() return #names end
    _G.GetRaidRosterInfo = function(i) return names[i], 0, 1, 80, "Priest", "PRIEST", nil, not offline[names[i]] end
    g.Rem.Engine.LoadBoss(3429, 16)
    g.Rem.LivePush.OnReadyCheck()
    g.run(20)
    local before = #out
    names[2] = nil -- leaving is no reason
    names[2], names[3] = "Officer", "Sleeper"
    assertFalse(g.Rem.LivePush.OnReadyCheck(), "still offline")
    local function again(who)
      before = #out
      assertTrue(g.Rem.LivePush.OnReadyCheck(), who)
      g.run(20)
      assertFalse(g.Rem.LivePush.OnReadyCheck(), who)
      g.run(20)
      assertEqual(bosses(g, out, before + 1), "3429 3430", who)
    end
    offline.Sleeper = nil -- was in the raid, but offline when they went out
    again("came online")
    assertEqual(said(g, "Sending the plans of 1 more boss to the raid."), 2)
    names[4] = "Benched"
    again("joined")
    -- Offline while it goes out again for another: they still have it.
    offline.Officer, names[5] = true, "Late"
    again("another joined")
    offline.Officer = nil
    before = #out
    assertFalse(g.Rem.LivePush.OnReadyCheck(), "had it already")
    g.run(20)
    assertEqual(#out, before)
  end)
end)

test("A6-F7: what was sent is remembered over a /reload, for the raid week", function()
  local saved
  local plans = { bossPlan(3429), bossPlan(3430), bossPlan(3431) }
  fightGame({ plans = plans }, function(g)
    throttled(g)
    g.Rem.Engine.LoadBoss(3429, 16)
    g.Rem.LivePush.OnReadyCheck()
    g.run(20)
    saved = _G.RoomFortyDB
  end)
  plans[3].planRev = plans[3].planRev + 1 -- the new Data.lua the /reload brings
  fightGame({ plans = plans, db = saved }, function(g)
    local out = throttled(g)
    g.Rem.Engine.LoadBoss(3429, 16)
    assertTrue(g.Rem.LivePush.OnReadyCheck())
    g.run(20)
    assertEqual(bosses(g, out), "3431")
  end)
  -- Next week the old records are gone.
  local nextWeek = bossPlan(3429, 1, { week = "2026-12-29" })
  fightGame({ plans = { nextWeek }, db = saved, week = "2026-12-29", epoch = 1798671600 }, function(g)
    throttled(g)
    g.Rem.Engine.LoadBoss(3429, 16)
    assertTrue(g.Rem.LivePush.OnReadyCheck())
    g.run(5)
    local kept = _G.RoomFortyDB.sentPlans
    assertEqual(kept.week, "2026-12-29")
    assertEqual(kept.bosses["3430-16"], nil)
    assertTrue(kept.bosses["3429-16"] ~= nil)
  end)
end)

test("A6-F7: an emptied plan takes back what the raid was sent", function()
  local plans = { bossPlan(3429), bossPlan(3430), bossPlan(3431, 0) }
  fightGame({ plans = plans }, function(g)
    local out = throttled(g)
    g.Rem.Engine.LoadBoss(3429, 16)
    g.Rem.LivePush.OnReadyCheck()
    g.run(20)
    assertEqual(bosses(g, out), "3429 3430")
    local before = #out
    for i = 1, 3 do plans[i].cds, plans[i].planRev = {}, plans[i].planRev + 1 end
    g.Rem.Engine.LoadBoss(3429, 16)
    assertTrue(g.Rem.LivePush.OnReadyCheck())
    g.run(20)
    assertEqual(bosses(g, out, before + 1), "3429 3430")
  end)
  -- The loaded boss goes out empty even if this client never sent it, as before.
  fightGame({ plans = { bossPlan(3429, 0) } }, function(g)
    local out = throttled(g)
    g.Rem.Engine.LoadBoss(3429, 16)
    assertTrue(g.Rem.LivePush.OnReadyCheck())
    g.run(5)
    assertEqual(bosses(g, out), "3429")
  end)
end)

test("A6-F7: the other bosses stop when the lead is handed over", function()
  fightGame({ plans = eightPlans() }, function(g)
    local out = throttled(g)
    g.Rem.Engine.LoadBoss(3429, 16)
    g.Rem.LivePush.OnReadyCheck()
    g.run(15) -- the second is going out
    _G.UnitIsGroupLeader = function(u) return u == "raid2" end
    _G.UnitIsGroupAssistant = function(u) return u == "player" end
    g.run(200)
    assertEqual(bosses(g, out), "3429 3430")
  end)
end)

test("A6-F7: a plan too large to send is named once and not announced", function()
  fightGame({ plans = { bossPlan(3429), bossPlan(3430, 600), bossPlan(3431) } }, function(g)
    local out = throttled(g)
    g.Rem.Engine.LoadBoss(3429, 16)
    g.Rem.LivePush.OnReadyCheck()
    g.run(20)
    assertEqual(said(g, "Sending the plans of 1 more boss to the raid."), 1)
    assertFalse(g.Rem.LivePush.OnReadyCheck())
    g.run(20)
    assertEqual(said(g, "too large to send in game"), 1)
    assertEqual(said(g, "The plan for Boss 3430 is"), 1)
    assertEqual(said(g, "Sending the plans of"), 1)
    assertEqual(bosses(g, out), "3429 3431")
  end)
end)

test("A6-F7: a plan just over the limit with a real id is named, not announced", function()
  local plan = bossPlan(3430, 1, { notes = { pad = { t = 1, who = "all", text = "" } } })
  fightGame({ plans = { bossPlan(3429), plan } }, function(g)
    local out = throttled(g)
    local Comms = g.RF.Comms
    local function packets(id)
      local copy = { extra = true }
      for k, v in pairs(plan) do copy[k] = v end
      return #Comms.SplitChunks("PLAN_PUSH", Comms.EncodePayload(copy), id)
    end
    -- Fits with a one-letter id, not with the one a real send has.
    local n = 14000
    repeat
      n = n + 1
      plan.notes.pad.text = string.rep("x", n)
    until packets(nil) > Comms.MAX_INBOUND_CHUNKS or n > 17000
    assertTrue(packets("0") <= Comms.MAX_INBOUND_CHUNKS and packets(nil) > Comms.MAX_INBOUND_CHUNKS, "a plan on the edge")
    g.Rem.Engine.LoadBoss(3429, 16)
    g.Rem.LivePush.OnReadyCheck()
    g.run(20)
    assertEqual(said(g, "too large to send in game"), 1)
    assertEqual(said(g, "Sending the plans of"), 0)
    assertEqual(bosses(g, out), "3429")
  end)
end)

test("A6-F7: who had a plan counts for one evening", function()
  local plans = { bossPlan(3429), bossPlan(3430) }
  local saved
  local function night(hours, expected)
    fightGame({ plans = plans, db = saved, epoch = 1798041600 + hours * 3600 }, function(g)
      local out = throttled(g)
      g.Rem.Engine.LoadBoss(3429, 16)
      g.Rem.LivePush.OnReadyCheck()
      g.run(20)
      assertEqual(bosses(g, out), expected, hours .. " h")
      saved = _G.RoomFortyDB
    end)
  end
  night(0, "3429 3430")
  night(7, "")
  night(9, "3429 3430")
  -- An emptied plan is still taken back another night.
  plans[2].cds, plans[2].planRev = {}, plans[2].planRev + 1
  night(33, "3429 3430")
end)

test("A6-F7: a plan going out at `/tk push clear` isn't recorded", function()
  for _, one in ipairs({ false, true }) do
    fightGame({ plans = eightPlans() }, function(g)
      local out = throttled(g)
      g.Rem.Engine.LoadBoss(3429, 16)
      g.Rem.LivePush.OnReadyCheck()
      g.run(15) -- 3430 is half out
      g.Rem.LivePush.ClearLivePush(one and "3430-16" or nil)
      g.run(400)
      local record = _G.RoomFortyDB.sentPlans
      assertEqual(record and record.bosses["3430-16"], nil)
      local before = #out
      g.Rem.LivePush.OnReadyCheck()
      g.run(400)
      assertTrue(string.find(bosses(g, out, before + 1), "3430", 1, true) ~= nil)
    end)
  end
end)

test("A6-F7: only plans of the instance's difficulty and of this week are lined up", function()
  -- 3430 is planned for Heroic only; a Mythic push of it is stored.
  local heroic = bossPlan(3430, 1, { difficultyId = 15 })
  local pushed = bossPlan(3430)
  -- A plan that names no week, from the week before.
  local old = bossPlan(3431, 1, { planRev = 1796000000000000 })
  old.week = nil
  fightGame({ plans = { bossPlan(3429), heroic, old }, db = { livePush = { ["3430-16"] = pushed } } }, function(g)
    local out = throttled(g)
    g.Rem.Engine.LoadBoss(3429, 16)
    g.Rem.LivePush.OnReadyCheck()
    g.run(20)
    assertEqual(bosses(g, out), "3429")
  end)
end)

test("A6-F7: `/tk push clear` drops the bosses still to send", function()
  fightGame({ plans = eightPlans() }, function(g)
    local out = throttled(g)
    g.Rem.Engine.LoadBoss(3429, 16)
    g.Rem.LivePush.OnReadyCheck()
    g.run(15)
    g.Rem.LivePush.ClearLivePush()
    g.run(200)
    assertEqual(bosses(g, out), "3429 3430")
  end)
end)

test("A6-F7: another boss's plan is taken without a line or a boss change", function()
  fightGame({ plans = {} }, function(g)
    local LivePush = g.Rem.LivePush
    local function push(enc, extra, rev)
      local plan = bossPlan(enc, 1, { planRev = 1797400000000000 + (rev or 0), extra = extra })
      return LivePush.HandleInboundPlanPush(plan, "Officer-Area52")
    end
    g.Rem.Engine.LoadBoss(3429, 16)
    assertTrue(push(3430, true))
    assertEqual(said(g, "Live plan update"), 0)
    assertEqual(g.rt.encounterId, 3429)
    assertEqual(_G.RoomFortyDB.livePush["3430-16"].extra, nil, "not passed on later")
    -- The loaded boss says so, and plays.
    assertTrue(push(3429, true))
    assertEqual(said(g, "Live plan update"), 1)
    assertEqual(#g.rt.reminders, 1)
    -- An older addon, or `/tk push`, marks nothing: as before.
    assertTrue(push(3431))
    assertEqual(said(g, "Live plan update"), 2)
    assertEqual(g.rt.encounterId, 3431)
    -- Over `/tk test` the boss put back is still ours.
    g.Rem.Engine.LoadBoss(3429, 16)
    g.Rem.Engine.RunLiveTest(g.now)
    assertTrue(push(3432, true))
    g.Rem.Engine.CancelTest()
    assertEqual(g.rt.encounterId, 3429)
    -- All an older addon does with a marked plan is this.
    assertTrue(g.Rem.PlanMerge.AcceptLivePush(bossPlan(3433, 1, { extra = true })))
    -- And a mark it kept doesn't go out again with a plan sent as the loaded one.
    local out = throttled(g)
    LivePush.PushPlan(_G.RoomFortyDB.livePush["3433-16"], true)
    g.run(5)
    assertFalse(plansSent(g, out)[1].extra)
  end)
end)

-- ---- Raiders follow the leader to the next boss ------------------------------

--- All that went out about plans: "BOSS 3430, PUSH 3430, MORE 3431".
local function told(g, out, from)
  local list = {}
  for i, p in ipairs(plansSent(g, out, from)) do list[i] = p.kind .. " " .. p.boss end
  return table.concat(list, ", ")
end

test("next boss: every ready check says which one the leader picked; its plan goes to older addons once", function()
  local plans = { bossPlan(3429), bossPlan(3430), bossPlan(3431), bossPlan(3432, 1, { difficultyId = 15 }) }
  fightGame({ plans = plans }, function(g)
    local out = throttled(g)
    local function check(want, why)
      local from = #out + 1
      g.Rem.LivePush.OnReadyCheck()
      g.run(20)
      assertEqual(told(g, out, from), want, why)
    end
    local function pick(arg) g.RF.FireCallback("SELECT_BOSS", arg) end
    check("PUSH 3429, MORE 3430, MORE 3431", "the first one loaded by itself")
    check("", "nothing new")
    pick("3430")
    check("BOSS 3430, PUSH 3430", "all that 0.2.13 and older know is PLAN_PUSH")
    check("BOSS 3430", "for someone who reloaded since")
    g.start()
    g.run(5)
    g.finish()
    check("BOSS 3429", "pulled without picking it")
    g.start()
    g.run(5)
    g.inEncounter = false
    g.fire("ENCOUNTER_END", 3429, "Boss", 16, 20, 1)
    check("", "killed, and the next one isn't picked yet")
    pick("")
    check("", "only asked for the list")
    pick("3429")
    check("BOSS 3429", "picked again, for another run")
    pick("3432-15")
    check("", "not a boss of this difficulty")
    pick("3431")
    check("BOSS 3431, PUSH 3431")
    local from = #out + 1
    g.RF.FireCallback("PUSH_LIVE_PLAN")
    g.run(20)
    assertEqual(told(g, out, from), "BOSS 3431, PUSH 3431", "/tk push too")
    _G.UnitIsGroupLeader = function(u) return u == "raid2" end
    _G.UnitIsGroupAssistant = function(u) return u == "player" end
    pick("3430")
    check("", "an assistant doesn't say")
  end)
end)

test("next boss: who plays which plan changes only by the leader's word, not by a plan that comes later", function()
  fightGame({ plans = { bossPlan(3429), bossPlan(3430) } }, function(g)
    local out = throttled(g)
    g.RF.FireCallback("SELECT_BOSS", "3430")
    g.Rem.LivePush.OnReadyCheck()
    g.run(20)
    local sent = plansSent(g, out)
    assertEqual(told(g, out), "BOSS 3430, PUSH 3430, MORE 3429")
    assertTrue(sent[2].extra and sent[3].extra)
  end)
  -- An assistant's word isn't asked for, so the boss they picked goes with its plan.
  fightGame({ plans = { bossPlan(3429), bossPlan(3430) } }, function(g)
    local out = throttled(g)
    _G.UnitIsGroupLeader = function(u) return u == "raid2" end
    _G.UnitIsGroupAssistant = function(u) return u == "player" end
    g.Rem.LivePush.OnReadyCheck()
    g.run(20)
    g.RF.FireCallback("SELECT_BOSS", "3430")
    g.Rem.LivePush.OnReadyCheck()
    g.run(20)
    local sent = plansSent(g, out)
    assertEqual(told(g, out), "PUSH 3429, PUSH 3430")
    assertTrue(sent[1].extra, "it loaded by itself: nobody's boss changes")
    assertFalse(sent[2].extra)
  end)
end)

test("next boss: a raider changes at once, with or without the plan, and never in a fight", function()
  local function prePull(enc, text)
    local plan = bossPlan(enc, 0)
    plan.cds.pre = { row = "r1", spellId = 1, countdown = 0, note = text, t = -5, timer = "pull" }
    return plan
  end
  fightGame({ plans = { prePull(3429, "first"), prePull(3430, "second") } }, function(g)
    local Comms, Engine = g.RF.Comms, g.Rem.Engine
    local function hear(data, sender, kind)
      for _, wire in ipairs(Comms.SplitChunks(kind or "PLAN_BOSS", Comms.EncodePayload(data))) do
        Comms.ReceiveRaw("RF40", wire, "RAID", sender or "Officer-Area52")
      end
      return g.rt.encounterId
    end
    local second = { e = 3430, d = 16 }
    -- Our own word, back after we picked another boss.
    Engine.LoadBoss(3429, 16, nil, true)
    assertEqual(hear(second, "Tester-Area52"), 3429)
    _G.UnitIsGroupLeader = function(u) return u == "raid2" end
    _G.UnitIsGroupAssistant = function() return false end
    assertEqual(hear(second, "Nobody-Area52"), 3429)
    for _, junk in ipairs({ "x", {}, { e = "x", d = 16 }, { e = -1, d = 16 }, { e = 3430 } }) do
      assertEqual(hear(junk), 3429)
    end
    assertEqual(hear(bossPlan(3431, 1, { extra = true }), nil, "PLAN_MORE"), 3429, "kept for later")
    assertTrue(_G.RoomFortyDB.livePush["3431-16"] ~= nil)

    assertEqual(hear(second), 3430)
    g.RF.EncounterBus.StartPull(10, "Officer-Area52")
    g.run(9)
    assertEqual(#g.spoken, 1)
    assertEqual(g.spoken[1].text, "second")

    g.start() -- 3429
    assertEqual(hear(second), 3429, "not in the fight")
    g.run(5)
    g.finish()
    assertEqual(g.rt.encounterId, 3429)
    Engine.RunLiveTest(g.now)
    assertEqual(hear(second), 0, "the test goes on")
    Engine.CancelTest()
    assertEqual(g.rt.encounterId, 3430)

    assertEqual(hear({ e = 3435, d = 16 }), 3435, "no plan here: better none than the last boss's")
    assertEqual(#g.rt.reminders, 0)
    assertEqual(#g.chat, 2, "the test's two lines, none for a boss")
    g.RF.SetModuleEnabled("Reminders", false)
    assertEqual(hear(second), 3435)
  end)
end)

--- Three in the raid, we are Tester: `leader` leads, the others assist.
local function threeOfUs(leader)
  local names = { "Tester", "Officer", "Second" }
  _G.UnitName = function(u) return u == "player" and "Tester" or names[tonumber(string.match(u, "^raid(%d)$")) or 0] end
  _G.GetNumGroupMembers = function() return #names end
  _G.UnitIsGroupLeader = function(u) return _G.UnitName(u) == leader end
  _G.UnitIsGroupAssistant = function(u) return _G.UnitName(u) ~= leader end
end

--- A message of `sender` reaches us. Returns the boss we have loaded then.
local function reaches(g, kind, data, sender)
  local Comms = g.RF.Comms
  for _, wire in ipairs(Comms.SplitChunks(kind, Comms.EncodePayload(data))) do
    Comms.ReceiveRaw("RF40", wire, "RAID", sender .. "-Area52")
  end
  return g.rt.encounterId
end

--- Plans of an assistant on 0.2.13, which marks nothing: each newer than the last.
local function newerPlans(g)
  local rev = 1797400000000000
  return function(enc, lines)
    rev = rev + 1
    return reaches(g, "PLAN_PUSH", bossPlan(enc, lines or 1, { planRev = rev }), "Second")
  end
end

test("next boss: for a minute after the leader's word no officer's plan changes it", function()
  fightGame({ plans = { bossPlan(3429), bossPlan(3430) } }, function(g)
    threeOfUs("Officer")
    local push, word = newerPlans(g), { e = 3430, d = 16 }
    assertEqual(reaches(g, "PLAN_BOSS", word, "Officer"), 3430)
    g.run(20)
    assertEqual(push(3431), 3430)
    assertTrue(_G.RoomFortyDB.livePush["3431-16"] ~= nil, "kept for later")
    assertEqual(said(g, "Live plan update"), 0)
    assertEqual(push(3430, 2), 3430)
    assertEqual(#g.rt.reminders, 2, "the loaded boss's shows at once")
    assertEqual(said(g, "Live plan update for 3430-16"), 1)
    g.run(41)
    assertEqual(push(3431), 3431, "after the minute, as before")
    -- Who doesn't lead holds off nobody.
    assertEqual(reaches(g, "PLAN_BOSS", word, "Second"), 3430)
    assertEqual(push(3431), 3431)
  end)
end)

test("next boss: no officer's plan changes the boss a leader picked, so the raid isn't told that one", function()
  fightGame({ plans = { bossPlan(3429), bossPlan(3430) } }, function(g)
    local out = throttled(g)
    threeOfUs("Tester")
    local push = newerPlans(g)
    g.RF.FireCallback("SELECT_BOSS", "3430")
    assertEqual(push(3431), 3430)
    g.Rem.LivePush.OnReadyCheck()
    g.run(5)
    assertEqual(string.sub(told(g, out), 1, 9), "BOSS 3430")
    g.run(60)
    for _, ev in ipairs({ "ENCOUNTER_START", "ENCOUNTER_END" }) do g.fire(ev, 3430, "Boss", 16, 20, 1) end
    assertEqual(push(3431), 3431, "after the kill an officer may say what is next")
  end)
end)

test("next boss: a leader who picked none follows an assistant, and the raid is told that boss", function()
  fightGame({ plans = { bossPlan(3429), bossPlan(3430) } }, function(g)
    local out = throttled(g)
    threeOfUs("Tester")
    local push = newerPlans(g)
    -- The assistant picks, then changes their mind.
    assertEqual(push(3430), 3430)
    assertEqual(push(3431), 3431)
    -- Also after a wipe: a pull is no pick.
    for _, ev in ipairs({ "ENCOUNTER_START", "ENCOUNTER_END" }) do g.fire(ev, 3430, "Boss", 16, 20, 0) end
    assertEqual(g.rt.encounterId, 3430)
    assertEqual(push(3431), 3431)
    g.Rem.LivePush.OnReadyCheck()
    g.run(5)
    assertEqual(string.sub(told(g, out), 1, 9), "BOSS 3431")
    -- Their own pick stays, a wipe later too.
    g.RF.FireCallback("SELECT_BOSS", "3430")
    assertEqual(push(3431), 3430)
    for _, ev in ipairs({ "ENCOUNTER_START", "ENCOUNTER_END" }) do g.fire(ev, 3430, "Boss", 16, 20, 0) end
    assertEqual(push(3431), 3430)
  end)
end)

test("next boss: after a wipe the leader is held as long as the raid they told (#405 A1)", function()
  fightGame({ plans = { bossPlan(3429), bossPlan(3430) } }, function(g)
    throttled(g)
    threeOfUs("Tester")
    for _, ev in ipairs({ "ENCOUNTER_START", "ENCOUNTER_END" }) do g.fire(ev, 3430, "Boss", 16, 20, 0) end
    g.Rem.LivePush.OnReadyCheck()
    g.run(20)
    local push = newerPlans(g)
    assertEqual(push(3431), 3430)
    g.run(41)
    assertEqual(push(3431), 3431)
  end)
end)

test("next boss: the other plans go one at a time, also after a pick (#405 A2)", function()
  fightGame({ plans = eightPlans() }, function(g)
    throttled(g)
    local Comms, last, overlaps, more = g.RF.Comms, nil, 0, 0
    local send = Comms.Send
    Comms.Send = function(kind, ...)
      local busy = kind == "PLAN_MORE" and Comms.IsWaiting(last)
      local r = { send(kind, ...) }
      if kind == "PLAN_MORE" then
        last, more = r[5], more + 1
        overlaps = overlaps + (busy and 1 or 0)
      end
      return unpack(r, 1, 5)
    end
    g.Rem.LivePush.OnReadyCheck()
    g.run(15) -- 3430 is half out as PLAN_MORE
    g.RF.FireCallback("SELECT_BOSS", "3430")
    g.Rem.LivePush.OnReadyCheck()
    g.run(400)
    assertTrue(more >= 7, more)
    assertEqual(overlaps, 0)
  end)
end)

test("next boss: a namesake of a leader from another realm is not the leader (#405 A3)", function()
  fightGame({ plans = { bossPlan(3429), bossPlan(3430) } }, function(g)
    threeOfUs("Officer")
    _G.GetNumGroupMembers = function() return 4 end
    _G.UnitName = function(u)
      if u == "player" or u == "raid1" then return "Tester" end
      if u == "raid2" then return "Officer", "Illidan" end
      return u == "raid3" and "Second" or u == "raid4" and "Officer" or nil
    end
    _G.UnitIsGroupLeader = function(u) return u == "raid2" end
    _G.UnitIsGroupAssistant = function(u) return u == "raid3" or u == "raid4" end
    g.Rem.LivePush.HandleBoss({ e = 3430, d = 16 }, "Officer")
    assertEqual(g.rt.encounterId, 3430)
    assertEqual(newerPlans(g)(3431), 3431, "holds off nobody")
    g.Rem.LivePush.HandleBoss({ e = 3430, d = 16 }, "Officer-Illidan")
    assertEqual(newerPlans(g)(3431), 3430)
  end)
end)

test("next boss: neither a pull after an older pick nor a pick that failed holds off an assistant", function()
  local function fight(g, enc, kill)
    for _, ev in ipairs({ "ENCOUNTER_START", "ENCOUNTER_END" }) do g.fire(ev, enc, "Boss", 16, 20, kill and 1 or 0) end
  end
  -- Each: what the leader did before the assistant's plan for 3431 arrives.
  for name, before in pairs({
    ["picked and killed one, wiped on the next"] = function(g)
      g.RF.FireCallback("SELECT_BOSS", "3429")
      fight(g, 3429, true)
      fight(g, 3430)
    end,
    ["wiped, then typed a boss without a plan"] = function(g)
      fight(g, 3430)
      g.RF.FireCallback("SELECT_BOSS", "3499")
    end,
    ["killed it, then typed a boss without a plan"] = function(g)
      fight(g, 3430, true)
      g.RF.FireCallback("SELECT_BOSS", "3499")
    end,
    ["only asked for the list"] = function(g)
      fight(g, 3430)
      g.RF.FireCallback("SELECT_BOSS", "")
    end,
  }) do
    fightGame({ plans = { bossPlan(3429), bossPlan(3430) } }, function(g)
      threeOfUs("Tester")
      before(g)
      assertEqual(g.rt.encounterId, 3430, name)
      assertEqual(newerPlans(g)(3431), 3431, name)
    end)
  end
end)

test("next boss: a new leader's plan is not held off by the last leader's word", function()
  fightGame({ plans = { bossPlan(3429), bossPlan(3430) } }, function(g)
    threeOfUs("Officer")
    local push = newerPlans(g)
    assertEqual(reaches(g, "PLAN_BOSS", { e = 3430, d = 16 }, "Officer"), 3430)
    g.run(10)
    assertEqual(push(3431), 3430)
    threeOfUs("Second")
    assertEqual(push(3431), 3431)
  end)
end)

test("next boss: a note the leader pushes says its boss too", function()
  fightGame({ plans = { bossPlan(3429) } }, function(g)
    local out = throttled(g)
    local note = "EncounterID:3430;Difficulty:Mythic;Name:X;\ntime:10;ph:1;tag:everyone;text:Go;"
    g.Rem.LivePush.ApplyPastedNote(note, false)
    g.run(5)
    assertEqual(told(g, out), "")
    g.Rem.LivePush.ApplyPastedNote(note, true)
    g.run(5)
    assertEqual(told(g, out), "PUSH 3430, BOSS 3430")
    threeOfUs("Tester")
    assertEqual(newerPlans(g)(3431), 3430, "the note is their pick")
  end)
end)

test("next boss: someone offline while a picked boss's plan goes out gets it when they are back", function()
  fightGame({ plans = { bossPlan(3429), bossPlan(3430) } }, function(g)
    local out, offline = throttled(g), false
    _G.GetRaidRosterInfo = function(i) return i == 1 and "Tester" or "Officer", 0, 1, 80, "Priest", "PRIEST", nil, i == 1 or not offline end
    local function check(want, why)
      local from = #out + 1
      g.Rem.LivePush.OnReadyCheck()
      g.run(20)
      assertEqual(told(g, out, from), want, why)
    end
    check("PUSH 3429, MORE 3430")
    offline = true
    g.RF.FireCallback("SELECT_BOSS", "3430")
    check("BOSS 3430, PUSH 3430")
    offline = false
    check("BOSS 3430, PUSH 3430", "0.2.13 and older only saw PLAN_MORE, and not this one")
    check("BOSS 3430")
  end)
end)

test("next boss: picked while its plan waits behind the others, the plan goes ahead", function()
  fightGame({ plans = eightPlans() }, function(g)
    local out = throttled(g)
    g.Rem.LivePush.OnReadyCheck()
    g.run(15) -- 3430 is half out as PLAN_MORE
    g.RF.FireCallback("SELECT_BOSS", "3430")
    local from = #out + 1
    g.Rem.LivePush.OnReadyCheck()
    g.run(2)
    assertTrue(string.find(out[from].wire, "|PLAN_BOSS|", 1, true) ~= nil, out[from].wire)
    g.run(400)
    local list = told(g, out, from)
    assertEqual(string.sub(list, 1, 32), "BOSS 3430, PUSH 3430, MORE 3430,")
    from = #out + 1
    g.Rem.LivePush.OnReadyCheck()
    g.run(60)
    assertEqual(told(g, out, from), "BOSS 3430", "both copies are out: nobody missed it")
  end)
end)

test("next boss: the leader's word goes ahead of the last boss's plan", function()
  fightGame({ plans = eightPlans() }, function(g)
    local out = throttled(g)
    g.Rem.LivePush.OnReadyCheck()
    g.run(2) -- 3429 is still going out
    g.RF.FireCallback("SELECT_BOSS", "3431")
    local from = #out + 1
    g.Rem.LivePush.OnReadyCheck()
    g.run(2)
    assertTrue(string.find(out[from].wire, "|PLAN_BOSS|", 1, true) ~= nil, out[from].wire)
  end)
end)

test("next boss: someone who joined since gets the plan again when its boss is picked again", function()
  fightGame({ plans = { bossPlan(3429), bossPlan(3430) } }, function(g)
    local out = throttled(g)
    local names = { "Tester", "Officer" }
    _G.GetNumGroupMembers = function() return #names end
    _G.GetRaidRosterInfo = function(i) return names[i], 0, 1, 80, "Priest", "PRIEST", nil, true end
    local function check(boss, want)
      local from = #out + 1
      g.RF.FireCallback("SELECT_BOSS", boss)
      g.Rem.LivePush.OnReadyCheck()
      g.run(20)
      assertEqual(told(g, out, from), want)
    end
    check("3429", "BOSS 3429, PUSH 3429, MORE 3430")
    check("3430", "BOSS 3430, PUSH 3430")
    check("3429", "BOSS 3429")
    names[3] = "Late"
    check("3429", "BOSS 3429, PUSH 3429, MORE 3430")
    check("3430", "BOSS 3430, PUSH 3430")
    check("3430", "BOSS 3430")
  end)
end)

test("next boss: a plan with no revision is picked too", function()
  fightGame({ plans = { bossPlan(3429, 1, { planRev = 0 }) } }, function(g)
    local out = throttled(g)
    g.RF.FireCallback("SELECT_BOSS", "3429")
    assertFalse(g.Rem.LivePush.OnReadyCheck())
    g.run(5)
    assertEqual(told(g, out), "BOSS 3429")
  end)
end)

test("next boss: a word held up by a fight isn't said after it", function()
  fightGame({ plans = { bossPlan(3429) } }, function(g)
    local out = throttled(g)
    g.start()
    g.Rem.LivePush.OnReadyCheck()
    g.run(60)
    g.finish()
    g.run(20)
    assertEqual(told(g, out), "PUSH 3429")
  end)
end)

-- ---- Flex Mythic: the game says 233, the guild files it as 16 ----------------

local function flex(g, ev, success)
  g.inEncounter, g.pull = ev == "ENCOUNTER_START", g.now
  g.fire(ev, 3429, "Boss", 233, 20, success)
end

test("flex Mythic: a pull plays the Mythic plan with your own changes", function()
  fightGame({ plans = { fightPlan({ a = { 5 }, b = { 10 } }) } }, function(g)
    _G.GetInstanceInfo = function() return "Raid", "raid", 233 end
    g.Rem.PlanMerge.SetOverride("3429-16", "cd:a", { muted = true })
    flex(g, "ENCOUNTER_START")
    assertEqual(g.bus.difficultyId, 16)
    assertEqual(g.rt.difficultyId, 16)
    g.run(20)
    assertEqual(g.said(), "b@10")
    local ended
    g.RF.RegisterCallback("ENCOUNTER_ENDED", {}, function(_, info) ended = info.difficultyId end)
    flex(g, "ENCOUNTER_END", 0)
    assertEqual(ended, 16)
  end)
end)

test("flex Mythic: a ready check sends the Mythic plan, and /tk boss picks it", function()
  local heroic = fightPlan({ h = { 5 } }, { difficultyId = 15, encounterId = 3429 })
  fightGame({ plans = { heroic, fightPlan({ a = { 5 } }) } }, function(g)
    _G.GetInstanceInfo = function() return "Raid", "raid", 233 end
    local sent = {}
    g.Rem.LivePush.PushPlan = function(plan)
      sent[#sent + 1] = plan.difficultyId
      return true
    end
    -- A Heroic plan loaded, then none at all.
    for _, loaded in ipairs({ { 3429, 15 }, { 999, 16 } }) do
      sent = {}
      g.Rem.Engine.LoadBoss(loaded[1], loaded[2])
      assertTrue(g.Rem.LivePush.OnReadyCheck())
      assertEqual(table.concat(sent, " "), "16")
    end
    g.Rem.Engine.LoadDefaultPreview()
    assertEqual(g.rt.difficultyId, 16)
    g.Rem.Engine.LoadBoss(3429, 15)
    assertTrue(g.Rem.Engine.SelectBoss("3429"))
    assertEqual(g.rt.difficultyId, 16)
  end)
end)

test("flex Mythic: a pull saved as 233 comes back as Mythic after a /reload", function()
  local db = { activeEncounter = { encounterId = 3429, difficultyId = 233, startedEpoch = FIGHT_EPOCH - 3 } }
  fightGame({ plans = { fightPlan({ a = { 5 } }) }, db = db, inEncounter = true }, function(g)
    assertEqual(g.bus.difficultyId, 16)
    assertTrue(g.rt.plan ~= nil)
  end)
end)
