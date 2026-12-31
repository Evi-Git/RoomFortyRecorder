-- PlanMerge edit ops and the timeline model.
local t = ...
local assertEqual, assertTrue, assertFalse, test = t.assertEqual, t.assertTrue, t.assertFalse, t.test
local Reminders, TESTER, guildPlan, withServerTime = t.Reminders, t.TESTER, t.guildPlan, t.withServerTime
local byId, near, timelineData, ownEntry = t.byId, t.near, t.timelineData, t.ownEntry

-- ---- Wave 6.1b: hidden lines, edit ops, timeline model ----------------------

test("6.1b: includeHidden lists hidden lines with their plan values; the default is unchanged", function()
  local PM = Reminders.PlanMerge
  local plan = guildPlan(5000, 20)
  plan.cds.c2 = { row = "r1", spellId = 642, t = 40, timer = "pull", note = "Bubble", countdown = 3 }
  local db = { personalReminders = { ["3420-16"] = {
    overrides = { ["cd:c1"] = { hidden = true }, ["cd:c2"] = { offset = -2, text = "Mine", countdown = 5 } },
    custom = { { id = "p1", kind = "reminder", source = "paste", at = 1, baseRev = 0, t = 20, text = "Aura Mastery", tag = "Aegispal" } },
  } } }
  local shown = PM.CompilePlan(plan, nil, TESTER, { db = db })
  assertEqual(byId(shown, "cd:c1"), nil)
  assertEqual(byId(shown, "p1"), nil, "the pasted copy of a hidden line stays quiet")
  local mine, all = PM.CompilePlan(plan, nil, TESTER, { db = db, includeHidden = true })
  assertEqual(#mine, #shown + 1)
  assertEqual(#all, #shown + 1)
  assertEqual(byId(all, "cd:c1").hidden, true)
  assertEqual(byId(all, "p1"), nil)
  local edited = byId(all, "cd:c2")
  assertEqual(edited.edited, true)
  assertEqual(edited.baseAbsT, 40)
  assertEqual(edited.absT, 38)
  assertEqual(edited.base.text, "Bubble")
  assertEqual(edited.base.countdown, 3)
  assertEqual(edited.text, "Mine")
  db.personalReminders["3420-16"].overrides["cd:c2"] = { muted = false }
  assertEqual(byId(PM.CompilePlan(plan, nil, TESTER, { db = db }), "cd:c2").edited, nil, "nothing applies")
end)

local KNOWN_FIELDS = { hidden = true, muted = true, offset = true, text = true, soundName = true, ttsText = true, countdown = true }

local function assertOnlyKnownFields(db)
  for _, bucket in pairs(db.personalReminders) do
    for id, ov in pairs(bucket.overrides or {}) do
      assertTrue(next(ov) ~= nil, "empty override " .. id)
      for k in pairs(ov) do assertTrue(KNOWN_FIELDS[k], "unknown override field " .. tostring(k)) end
    end
  end
end

test("6.1b: PlanMerge edit ops add, change, remove and restore your own lines", function()
  local PM = Reminders.PlanMerge
  local key = "3420-16"
  local db = { livePush = { [key] = guildPlan(7777) } }
  local function bucket() return db.personalReminders[key] end
  withServerTime(1766300000, function()
    local fields = { t = 5, text = "Stone", colors = { 1, 0, 0, 1 }, deep = { {}, "x" }, id = "no", source = "no" }
    local id = PM.AddCustom(key, fields, db)
    local e = bucket().custom[1]
    assertEqual(id, "own:1766300000:1")
    assertEqual(e.id, id)
    assertEqual(e.kind, "reminder")
    assertEqual(e.source, "added")
    assertEqual(e.at, 1766300000)
    assertEqual(e.baseRev, 7777)
    assertTrue(e.colors ~= fields.colors, "copied in")
    assertEqual(e.deep[1], nil, "one level only")
    local copyOut = PM.GetCustom(key, id, db)
    copyOut.colors[1] = 9
    assertEqual(e.colors[1], 1, "copied out")

    local rev = bucket().rev
    assertTrue(PM.UpdateCustom(key, id, { text = "Pot", colors = PM.REMOVE, id = "x", source = "x", at = 0, kind = PM.REMOVE, baseRev = "x" }, db))
    assertEqual(e.text, "Pot")
    assertEqual(e.colors, nil)
    assertEqual(e.id, id)
    assertEqual(e.source, "added")
    assertEqual(e.at, 1766300000)
    assertEqual(e.kind, "reminder")
    assertEqual(e.baseRev, 7777)
    assertTrue(bucket().rev > rev)
    PM.UpdateCustom(key, id, { kind = "" }, db)
    assertEqual(e.kind, "reminder", "the kind never changes")
    assertFalse(PM.UpdateCustom(key, "nope", { text = "x" }, db))

    rev = bucket().rev
    local removed, index = PM.RemoveCustom(key, id, db)
    assertEqual(index, 1)
    assertEqual(removed.text, "Pot")
    assertTrue(bucket().rev > rev)
    assertEqual(PM.AddCustom(key, {}, db), "own:1766300000:2", "a deleted id is not reused")
    assertTrue(PM.RestoreCustom(key, removed, index, db))
    assertEqual(bucket().custom[1].id, id)
    assertFalse(PM.RestoreCustom(key, removed, index, db), "id in use")
    assertEqual(PM.RemoveCustom(key, "nope", db), nil)
    assertEqual(PM.AddCustom("9999-16", {}, db), "own:1766300000:3")
    assertEqual(db.personalReminders["9999-16"].custom[1].baseRev, 0, "no plan")
  end)
end)

test("6.1b: ReplaceOverride writes only the fields the server keeps and can unset one", function()
  local PM = Reminders.PlanMerge
  local db = {}
  assertFalse(PM.ReplaceOverride("3420-16", "cd:c1", nil, db))
  assertEqual(db.personalReminders, nil, "nothing to remove creates nothing")
  assertTrue(PM.ReplaceOverride("3420-16", "cd:c1", { offset = -2, text = "A", glowUnits = "x", muted = "yes" }, db))
  local bucket = db.personalReminders["3420-16"]
  assertOnlyKnownFields(db)
  assertEqual(bucket.overrides["cd:c1"].muted, nil)
  local rev = bucket.rev
  assertTrue(PM.ReplaceOverride("3420-16", "cd:c1", { offset = -2 }, db))
  assertEqual(bucket.overrides["cd:c1"].text, nil)
  assertTrue(bucket.rev > rev)
  assertTrue(PM.ReplaceOverride("3420-16", "cd:c1", { unknown = 1 }, db))
  assertEqual(bucket.overrides["cd:c1"], nil)
end)

test("6.1b: view maths, zoom limits, ruler steps and visible range", function()
  local TM = Reminders.TimelineModel
  local v = TM.NewView({ width = 620, minT = -20, maxT = 600 })
  assertEqual(TM.TimeToX(v, -20), 0)
  assertEqual(TM.TimeToX(v, 600), 620)
  assertEqual(TM.XToTime(v, 310), 290)
  assertEqual(TM.TickStep(v), 60)
  TM.ZoomAt(v, 310, 10)
  assertEqual(v.pps, 10)
  assertTrue(math.abs(TM.XToTime(v, 310) - 290) < 1e-9, "the time under the cursor stays")
  assertEqual(TM.TickStep(v), 5)
  TM.ZoomAt(v, 0, 100)
  assertEqual(v.pps, 40, "closest zoom")
  assertEqual(TM.TickStep(v), 5)
  TM.Pan(v, 1e6)
  assertEqual(v.from, -20)
  TM.Pan(v, -1e6)
  assertEqual(v.from, 600 - 620 / 40)
  TM.Pan(v, 40)
  assertEqual(v.from, 600 - 620 / 40 - 1)
  TM.ZoomAt(v, 100, 0.0001)
  assertEqual(v.pps, 1, "can't zoom out past the whole range")
  assertEqual(v.from, -20)
  local short = TM.NewView({ width = 1000, minT = 0, maxT = 10 })
  assertEqual(short.pps, 100, "a short range still fills the width")
  assertEqual(TM.TickStep(short), 1)

  local casts = {}
  for i = 1, 2000 do casts[i] = i * 0.5 end
  local view = TM.NewView({ width = 400, minT = -20, maxT = 1015 })
  local first, last = TM.VisibleRange(casts, view)
  assertEqual(first, 1)
  assertEqual(last, 2000)
  TM.ZoomAt(view, 0, 1000)
  view.from = 100
  first, last = TM.VisibleRange(casts, view)
  assertEqual(casts[first], 100)
  assertEqual(casts[last], 110)
  first, last = TM.VisibleRange({}, view)
  assertTrue(first > last)
  view.from = 1000.2
  first, last = TM.VisibleRange(casts, view)
  assertTrue(first > last)
end)

test("6.1b: snapping and row stacking", function()
  local TM = Reminders.TimelineModel
  local casts = { 10.3, 12.1, 50 }
  local wide = { pps = 5 } -- 6 px = 1.2 s
  assertEqual(TM.Snap(11.24, casts, wide), 12.1)
  assertEqual(select(2, TM.Snap(11.1, casts, wide)), 10.3)
  assertEqual(TM.Snap(14.24, casts, wide), 14)
  assertEqual(TM.Snap(14.26, casts, wide), 14.5)
  assertEqual(TM.Snap(48.9, casts, wide), 50)
  assertEqual(TM.Snap(48.7, casts, wide), 48.5)
  assertEqual(TM.Snap(48.5, casts, { pps = 2 }), 50, "6 px = 3 s here, but never more than 1.5 s")
  assertEqual(select(2, TM.Snap(48.4, casts, { pps = 2 })), nil)
  assertEqual(TM.Snap(-3.3, casts, wide), -3.5)
  local close = { view = { pps = 40 } } -- 6 px = 0.15 s
  assertEqual(TM.Snap(10.42, casts, close), 10.3)
  assertEqual(TM.Snap(10.47, casts, close), 10.5)
  assertEqual(TM.Snap(49.8, casts, { free = true }), 49.8)
  assertEqual(TM.Snap(0.1 + 0.2, casts, { free = true }), 0.3)
  assertEqual(TM.Snap(7.2, nil, wide), 7)

  local rows, count = TM.StackRows({ { x = 50, w = 20 }, { x = 0, w = 20 }, { x = 0, w = 20 }, { x = 21, w = 10 }, { x = 22, w = 10 } }, 2)
  assertEqual(table.concat(rows, ","), "1,1,2,3,1")
  assertEqual(count, 3)
  assertEqual(select(2, TM.StackRows({}, 2)), 0)
end)

test("6.1b: Build sorts a boss into phases, ability lanes, your lines, theirs and orphans", function()
  local TM = Reminders.TimelineModel
  local plan, timeline = timelineData()
  local db = { personalReminders = { ["3420-16"] = {
    overrides = { ["cd:c1"] = { hidden = true }, ["cd:gone"] = { offset = 2 }, ["note:old"] = { muted = true }, ["cd:empty"] = {}, ["note:junk"] = { legacy = 1 }, ["own:1:1"] = { muted = true } },
    custom = {
      { id = "own:1:1", kind = "reminder", source = "added", at = 1, baseRev = 0, t = -30, text = "Early" },
      { id = "paste:1:1", kind = "reminder", source = "paste", at = 1, baseRev = 0, t = 90, text = "Tanks", tag = "tank" },
    },
  } } }
  local m = TM.Build(plan, timeline, TESTER, { db = db })
  assertEqual(m.bossKey, "3420-16")
  assertEqual(m.duration, 200)
  assertEqual(m.minT, -35)
  assertEqual(m.maxT, 215)
  assertEqual(m.phases[1].n, 1)
  assertEqual(m.phases[1].endT, 60.3)
  assertEqual(m.phases[2].endT, 200)
  assertEqual(#m.abilities, 3)
  assertEqual(m.abilities[1].name, "Spell #8")
  assertEqual(m.abilities[2].name, "Wave")
  assertEqual(m.abilities[3].kind, "tank")
  assertEqual(table.concat(m.abilities[3].casts, ","), "40,80")
  assertEqual(table.concat(m.castTimes, ","), "15,40,80")
  assertEqual(#m.mine, 3)
  assertEqual(byId(m.mine, "cd:c1").hidden, true)
  assertEqual(#m.own, 1)
  assertEqual(byId(m.own, "own:1:1").source, "added")
  assertEqual(#m.others, 2)
  assertEqual(byId(m.others, "paste:1:1").source, "paste")
  assertEqual(#m.orphans, 2)
  assertEqual(m.orphans[1].id, "cd:gone")
  assertEqual(m.orphans[1].fields.offset, 2)

  local bare = TM.Build(nil, nil, TESTER, { db = {}, bossKey = "3420-16" })
  assertEqual(bare.minT, -20)
  assertEqual(bare.maxT, 600)
  assertEqual(#bare.phases + #bare.abilities + #bare.castTimes + #bare.mine + #bare.own + #bare.others + #bare.orphans, 0)
  local noPlan = TM.Build(nil, timeline, TESTER, { db = db, bossKey = "3420-16" })
  assertEqual(#noPlan.orphans, 0)
  assertEqual(#noPlan.own, 1)
  assertEqual(#noPlan.others, 1)
  assertEqual(#noPlan.abilities, 3)
  assertEqual(#TM.Build(plan, nil, TESTER, { db = {} }).mine, 3)
end)

test("6.1b: 2000 casts build into sorted lanes", function()
  local TM = Reminders.TimelineModel
  local casts = {}
  for i = 1, 2000 do casts[i] = { (2001 - i) / 10, i % 7 } end
  local m = TM.Build(nil, { duration = 200, casts = casts, abilities = {} }, TESTER, { db = {}, bossKey = "3420-16" })
  assertEqual(#m.castTimes, 2000)
  assertEqual(#m.abilities, 7)
  local total = 0
  for _, lane in ipairs(m.abilities) do
    total = total + #lane.casts
    for i = 2, #lane.casts do assertTrue(lane.casts[i] > lane.casts[i - 1]) end
  end
  assertEqual(total, 2000)
  assertEqual(TM.Snap(100.04, m.castTimes, { pps = 40 }), 100)
end)

-- A window session: `build()` again after every edit, as the UI does.
local function session(plan, timeline, db, bossKey)
  local TM = Reminders.TimelineModel
  local s = { db = db or {}, history = TM.History(), key = bossKey or "3420-16" }
  function s.build()
    return TM.Build(plan, timeline, TESTER, { db = s.db, bossKey = s.key })
  end
  function s.line(id)
    local m = s.build()
    return byId(m.mine, id) or byId(m.own, id) or byId(m.others, id), m
  end
  function s.rev()
    local sum = 0
    for _, b in pairs(s.db.personalReminders or {}) do sum = sum + (b.rev or 0) end
    return sum
  end
  -- Run one edit call on line `id` and remember it; the rev must go up.
  function s.edit(fn, id, ...)
    local line, m = s.line(id)
    local before = s.rev()
    local record, why = TM[fn](m, line, ...)
    if record then
      s.history:Push(record)
      assertTrue(s.rev() > before, fn .. " stamps the bucket")
    else
      assertEqual(s.rev(), before, fn .. " wrote nothing")
    end
    if s.db.personalReminders then assertOnlyKnownFields(s.db) end
    return record, why
  end
  function s.undo(method)
    local before = s.rev()
    local ok, label = s.history[method or "Undo"](s.history, s.key)
    if ok then assertTrue(s.rev() > before, "undo and redo stamp too") end
    return ok, label
  end
  return s
end

test("6.1b: retiming a plan line writes an offset and compiles to the target time", function()
  local s = session(timelineData())
  local function ov(id)
    local b = s.db.personalReminders["3420-16"]
    return b.overrides[id]
  end
  s.edit("Retime", "cd:c1", 18)
  near(s.line("cd:c1").absT, 18)
  assertEqual(ov("cd:c1").offset, -2)
  assertEqual(select(2, s.edit("Retime", "cd:c1", 18)), "no_change")
  s.edit("Retime", "cd:c1", 20)
  assertEqual(ov("cd:c1"), nil, "back on the plan's time: no override")
  s.edit("Retime", "cd:c1", -8)
  near(s.line("cd:c1").absT, 0, "a plan line can't move before the pull")
  -- Phase timed: keeps its phase, stops at its start (60.3).
  s.edit("Retime", "cd:c2", 75.4)
  local line = s.line("cd:c2")
  near(line.absT, 75.4)
  assertEqual(line.ph, 2)
  near(line.pt, 15.1)
  s.edit("Retime", "cd:c2", 30)
  near(s.line("cd:c2").absT, 60.3)
  assertEqual(s.line("cd:c2").ph, 2)
  near(ov("cd:c2").offset, -10)
  -- Pre-pull: earlier, later, and across the pull.
  for _, t in ipairs({ -12, -7, 0, 4 }) do
    s.edit("Retime", "cd:c3", t)
    local pre = s.line("cd:c3")
    near(pre.absT, t)
    assertEqual(pre.prePull, t < 0)
  end
  assertEqual(select(2, s.edit("Retime", "cd:c1", 0 / 0)), "bad_time")
  assertEqual(select(2, s.edit("Retime", "cd:t1", 5)), "read_only")
  assertEqual(select(2, s.edit("SetHidden", "cd:t1", true)), "read_only")
  assertEqual(select(2, s.edit("Duplicate", "cd:t1", 5)), "read_only")
  assertEqual(select(2, s.edit("Remove", "cd:c1")), "not_own")
end)

test("6.1b: hide, mute, text and reset on a plan line, then undo and redo them all", function()
  local TM = Reminders.TimelineModel
  local s = session(timelineData())
  local function ov() return (Reminders.PlanMerge.GetOverride("3420-16", "cd:c2", s.db)) end
  s.edit("SetFields", "cd:c2", { text = "Mine", countdown = 5, soundName = "Raid Warning", ttsText = "go" })
  s.edit("SetHidden", "cd:c2", true)
  s.edit("SetMuted", "cd:c2", true)
  assertEqual(s.line("cd:c2").hidden, true)
  assertEqual(select(2, s.edit("SetMuted", "cd:c2", true)), "no_change")
  s.edit("SetFields", "cd:c2", { text = "Bubble", ttsText = "", countdown = Reminders.PlanMerge.REMOVE })
  assertEqual(ov().text, nil, "the plan's own text is no edit")
  assertEqual(ov().ttsText, nil)
  assertEqual(ov().countdown, nil)
  assertEqual(ov().soundName, "Raid Warning")
  assertEqual(select(2, s.edit("SetFields", "cd:c2", { soundName = string.rep("x", 501) })), "bad_value")
  -- Text is cut to 200 characters (not bytes), so the server never refuses the upload.
  local smile = "\240\159\152\128"
  s.edit("SetFields", "cd:c2", { text = string.rep(smile, 260), ttsText = string.rep("\195\169", 600) })
  assertEqual(ov().text, string.rep(smile, 200))
  assertEqual(ov().ttsText, string.rep("\195\169", 200))
  s.undo()
  assertFalse(Reminders.PlanMerge.CleanOverride({ text = string.rep(smile, 251) }), "502 UTF-16 units")
  assertTrue(Reminders.PlanMerge.CleanOverride({ text = string.rep("\195\169", 500) }))
  -- Unset removes the key; it never stores false.
  s.edit("SetMuted", "cd:c2", false)
  s.edit("SetHidden", "cd:c2", false)
  assertEqual(ov().muted, nil)
  assertEqual(ov().hidden, nil)
  s.edit("SetMuted", "cd:c2", true)
  s.edit("SetHidden", "cd:c2", true)
  assertEqual(select(2, s.edit("SetFields", "cd:c2", { spellId = 642 })), "no_change", "the plan's own spell")
  assertEqual(select(2, s.edit("SetFields", "cd:c2", { time = s.line("cd:c2").absT, junk = 1 })), "no_change")
  s.edit("ResetToPlan", "cd:c2")
  assertEqual(ov(), nil)
  assertEqual(select(2, s.edit("ResetToPlan", "cd:c2")), "no_change")

  assertEqual(s.history:CanUndo(s.key), "Reset to plan")
  local labels = {}
  while s.history:CanUndo(s.key) do labels[#labels + 1] = select(2, s.undo()) end
  assertEqual(table.concat(labels, ","), "Reset to plan,Hide,Mute,Show,Unmute,Edit,Mute,Hide,Edit")
  assertEqual(ov(), nil)
  assertEqual(select(2, s.undo()), "empty")
  assertEqual(s.history:CanRedo(s.key), "Edit")
  s.undo("Redo")
  assertEqual(ov().text, "Mine")
  s.undo("Redo")
  assertEqual(ov().hidden, true)
  s.edit("SetMuted", "cd:c2", true)
  assertEqual(s.history:CanRedo(s.key), nil, "a new edit clears redo")
  assertEqual(s.history:CanUndo("9999-16"), nil, "history is per boss")
  assertEqual(s.history:Push(nil), nil)
  for i = 1, 120 do s.edit("Retime", "cd:c1", i % 2 == 0 and 25 or 30) end
  local undone = 0
  while s.undo() do undone = undone + 1 end
  assertEqual(undone, 100, "capped")
  assertTrue(TM.History():Undo("3420-16") == false)
end)

test("6.1b: your own lines take the phase under the cursor, in every kind of time", function()
  local TM = Reminders.TimelineModel
  local plan, timeline = timelineData()
  local s = session(plan, timeline)
  for _, c in ipairs({ { -8, "pull", 1, -8 }, { 0, "phase", 1, 0 }, { 45.5, "phase", 1, 45.5 }, { 60.3, "phase", 2, 0 }, { 90.7, "phase", 2, 30.4 } }) do
    local T, timer, ph, pt = c[1], c[2], c[3], c[4]
    local m = s.build()
    local record = s.history:Push(TM.Add(m, { text = "Stone", countdown = 3 }, T))
    local line = s.line(record.id)
    near(line.absT, T)
    near(line.pt, pt)
    assertEqual(line.timer, timer)
    assertEqual(line.ph, ph)
    assertEqual(line.prePull, T < 0)
    assertEqual(line.isMine, true)
    assertEqual(line.source, "added")
  end
  -- Drag one across phases and back before the pull.
  local id = s.db.personalReminders["3420-16"].custom[1].id
  for _, t in ipairs({ 100.1, 12, -3 }) do
    s.edit("Retime", id, t)
    near(s.line(id).absT, t)
  end
  assertEqual(select(2, s.edit("Retime", id, -3)), "no_change")
  assertEqual(select(2, s.edit("ResetToPlan", id)), "not_plan")
  assertEqual(select(2, TM.Add(s.build(), { text = string.rep("x", 4001) }, 5)), "bad_value")
  assertEqual(select(2, TM.Add(s.build(), {}, nil)), "bad_time")
end)

test("6.1b: pasted lines retime, edit and copy; an old override never wins over the new time", function()
  local plan, timeline = timelineData()
  local db = { personalReminders = { ["3420-16"] = {
    overrides = { ["paste:1:1"] = { offset = 5, text = "Old", muted = true } },
    custom = {
      { id = "paste:1:1", kind = "reminder", source = "paste", at = 1, baseRev = 0, timer = "phase", ph = 2, pt = 5, t = 5, tag = "everyone", text = "Spread", prePull = false },
    },
  } } }
  local s = session(plan, timeline, db)
  near(s.line("paste:1:1").absT, 70.3)
  assertEqual(select(2, s.edit("Retime", "paste:1:1", 70.3)), "no_change")
  s.edit("Retime", "paste:1:1", 33)
  local line = s.line("paste:1:1")
  near(line.absT, 33)
  assertEqual(line.ph, 1)
  assertEqual(line.muted, true)
  assertEqual(line.text, "Old")
  assertEqual(db.personalReminders["3420-16"].overrides["paste:1:1"].offset, nil)
  s.edit("SetMuted", "paste:1:1", false)
  assertEqual(s.line("paste:1:1").muted, nil, "an old mute override is cleared")
  s.edit("SetFields", "paste:1:1", { text = "New", duration = 6, time = 61, source = "added", id = "x" })
  line = s.line("paste:1:1")
  assertEqual(line.text, "New")
  assertEqual(line.duration, 6)
  assertEqual(line.source, "paste")
  near(line.absT, 61)
  local copy = s.edit("Duplicate", "paste:1:1", 100)
  local twin = s.line(copy.id)
  assertEqual(twin.text, "New")
  assertEqual(twin.duration, 6)
  assertEqual(twin.source, "added")
  assertEqual(twin.muted, nil)
  near(twin.absT, 100)
  local of = s.edit("Duplicate", "cd:c2", -4)
  local pre = s.line(of.id)
  assertEqual(pre.text, "Bubble")
  assertEqual(pre.spellId, 642)
  assertEqual(pre.countdown, 3)
  near(pre.absT, -4)
  while s.undo() do end
  line = s.line("paste:1:1")
  near(line.absT, 70.3, "undo puts the override and the entry back")
  assertEqual(line.text, "Old")
  assertEqual(#db.personalReminders["3420-16"].custom, 1)

  -- No phase times (boss mod phases only): the line stays in its phase.
  local bare = session(nil, nil, db)
  bare.edit("Retime", "paste:1:1", 20)
  local kept = bare.line("paste:1:1")
  assertEqual(kept.ph, 2)
  near(kept.absT, 25 - 5)
  local dup = bare.edit("Duplicate", "paste:1:1", 30)
  assertEqual(bare.line(dup.id).ph, 2)
end)

test("6.1b: delete and undo keep the list order; a vanished target fails cleanly", function()
  local TM = Reminders.TimelineModel
  local s = session(timelineData())
  local ids = {}
  for i = 1, 3 do ids[i] = s.history:Push(TM.Add(s.build(), { text = "Line " .. i }, i * 10)).id end
  local function order()
    local out = {}
    for _, e in ipairs(s.db.personalReminders["3420-16"].custom) do out[#out + 1] = e.text end
    return table.concat(out, ",")
  end
  s.edit("SetMuted", ids[2], true)
  assertEqual(s.db.personalReminders["3420-16"].custom[2].muted, true)
  assertEqual(s.db.personalReminders["3420-16"].overrides[ids[2]], nil, "no override for an own line")
  Reminders.PlanMerge.SetOverride("3420-16", ids[2], { text = "Kept" }, s.db)
  s.edit("Remove", ids[2])
  s.edit("Remove", ids[1])
  assertEqual(order(), "Line 3")
  assertEqual(s.db.personalReminders["3420-16"].overrides[ids[2]], nil, "its override goes with it")
  s.undo()
  s.undo()
  assertEqual(order(), "Line 1,Line 2,Line 3")
  assertEqual(s.line(ids[2]).muted, true)
  assertEqual(s.line(ids[2]).text, "Kept")
  s.undo("Redo")
  assertEqual(order(), "Line 1,Line 3")
  s.edit("SetHidden", ids[1], true)
  assertEqual(s.line(ids[1]).hidden, true)
  local shown = Reminders.PlanMerge.CompilePlan(nil, nil, TESTER, { db = s.db, bossKey = "3420-16" })
  assertEqual(byId(shown, ids[1]), nil, "a hidden own line does not play")
  s.undo()

  -- Something else deletes a line that has an edit to undo.
  s.edit("Retime", ids[3], 55)
  Reminders.PlanMerge.RemoveCustom("3420-16", ids[3], s.db)
  local ok, why = s.undo()
  assertFalse(ok)
  assertEqual(why, "gone")
  assertEqual(order(), "Line 1")
  assertEqual(s.history:CanUndo(s.key), "Delete", "the dead record is dropped")
  local stale = s.build()
  assertEqual(select(2, TM.Retime(stale, { id = ids[3], kind = "personal" }, 5)), "gone")
  s.edit("SetHidden", "cd:c1", true)
  Reminders.PlanMerge.ClearBoss("3420-16", s.db)
  assertEqual(select(2, s.undo()), "gone")
end)

test("6.1b: dismissing an orphan can be undone", function()
  local TM = Reminders.TimelineModel
  local s = session(timelineData())
  Reminders.PlanMerge.SetOverride("3420-16", "cd:gone", { offset = 2, text = "Old" }, s.db)
  assertEqual(select(2, TM.DismissOrphan(s.build(), "cd:c1")), "not_orphan")
  s.history:Push(TM.DismissOrphan(s.build(), "cd:gone"))
  assertEqual(#s.build().orphans, 0)
  assertTrue(s.undo())
  assertEqual(s.build().orphans[1].fields.text, "Old")
end)

test("6.1b: dragging phase lines, also where the phase is missing", function()
  local TM = Reminders.TimelineModel
  local plan = guildPlan(5000, 20)
  plan.cds.c2 = { row = "r1", spellId = 642, t = 123, ph = 2, pt = 3, timer = "phase" }
  plan.cds.c3 = { row = "r1", spellId = 633, t = 260, ph = 3, pt = 20, timer = "phase" }
  local timeline = { duration = 300, phases = { { n = 1, t = 0 }, { n = 2, t = 120 } } }
  local s = session(plan, timeline, { personalReminders = { ["3420-16"] = { overrides = { ["cd:c2"] = { offset = -5 } }, custom = {} } } })
  local moved = s.line("cd:c2")
  near(moved.absT, 120, "where it fires")
  assertEqual(moved.pt, 0)
  assertEqual(moved.t, 0)

  local missing = s.line("cd:c3")
  near(missing.absT, 260)
  near(missing.pt, 20)
  near(missing.t, 20)
  s.edit("Retime", "cd:c3", 270.04)
  near(s.line("cd:c3").absT, 270)
  near(s.line("cd:c3").pt, 30)
  assertEqual(s.db.personalReminders["3420-16"].overrides["cd:c3"].offset, 10)
  s.edit("Retime", "cd:c3", 100)
  near(s.line("cd:c3").absT, 240, "pt is 0 there")
  near(s.line("cd:c3").pt, 0)
  -- With no timeline at all, the stored time places it too.
  near(TM.Build(plan, nil, TESTER, { db = {} }).mine[3].absT, 260)

  -- An own line whose phase goes missing is drawn where it was put.
  local own = s.history:Push(TM.Add(s.build(), { text = "Stone" }, 130))
  local entry = Reminders.PlanMerge.GetCustom("3420-16", own.id, s.db)
  assertEqual(entry.t, 130)
  assertEqual(entry.pt, 10)
  local bare = session(nil, nil, s.db)
  near(bare.line(own.id).absT, 130)
  bare.edit("Retime", own.id, 135)
  near(bare.line(own.id).absT, 135)
  near(bare.line(own.id).pt, 15)
  bare.edit("Retime", own.id, 50)
  near(bare.line(own.id).absT, 120, "pt is 0 there")
end)

test("6.1b: a pushed note's lines are read only, and have no orphans", function()
  local TM = Reminders.TimelineModel
  local plan = { encounterId = 3420, difficultyId = 16, planRev = 9, reminders = { { id = "paste-1", t = 10, pt = 10, text = "Soak", tag = "everyone" } } }
  local s = session(plan, nil, { personalReminders = { ["3420-16"] = { overrides = { ["cd:gone"] = { offset = 1 } }, custom = {} } } })
  local m = s.build()
  assertEqual(m.mine[1].readOnly, true)
  assertEqual(#m.orphans, 0)
  for _, call in ipairs({ { "Retime", 20 }, { "SetFields", { text = "x" } }, { "SetHidden", true }, { "SetMuted", true }, { "ResetToPlan" }, { "Duplicate", 30 } }) do
    assertEqual(select(2, s.edit(call[1], "paste-1", call[2])), "read_only", call[1])
  end
  local record = s.history:Push(TM.Add(s.build(), { text = "Mine" }, 30))
  assertEqual(s.line(record.id).readOnly, nil)
  s.edit("Retime", record.id, 40)
  local normal = session(timelineData()).build()
  assertEqual(normal.mine[1].readOnly, nil)
  assertEqual(normal.others[1].readOnly, true)
end)

test("6.1b review C7: no line can be dragged before the longest pull timer", function()
  local TM = Reminders.TimelineModel
  local model = { phases = { { n = 1, t = 0 } } }
  local own = { kind = "personal", absT = 5, baseAbsT = 5, base = {} }
  assertEqual(TM.ClampTime(model, own, -500), -60)
  assertEqual(TM.ClampTime(model, own, -12), -12)
  own.absT = -80 -- already earlier: it may move later, never further back
  assertEqual(TM.ClampTime(model, own, -500), -80)
  assertEqual(TM.ClampTime(model, own, -70), -70)
  local early = { kind = "cd", absT = -5, baseAbsT = -5, base = {} }
  assertEqual(TM.ClampTime(model, early, -500), -60)
  -- A line of your own that keeps its phase stops at its start, whichever way it keeps it.
  local phased = { kind = "personal", ph = 2, absT = 130, baseAbsT = 130, base = { pt = 10 } }
  assertEqual(TM.ClampTime(model, phased, 0), 120, "one saved phase")
  model.phases = { { n = 1, t = 0 }, { n = 2, t = 120 } }
  assertEqual(TM.ClampTime(model, phased, 0), 0, "placed by the timeline")
  phased.phaseMissing = true
  assertEqual(TM.ClampTime(model, phased, 0), 120)
  phased.phaseMissing, phased.sharedPaste = nil, true
  assertEqual(TM.ClampTime(model, phased, 0), 120)
end)

test("6.1b: undo is skipped when the line changed or was cleared since", function()
  local PM, TM = Reminders.PlanMerge, Reminders.TimelineModel
  local s = session(timelineData())
  local key = "3420-16"
  s.edit("SetHidden", "cd:c1", true)
  s.edit("Retime", "cd:c2", 80)
  PM.SetOverride(key, "cd:c2", { muted = true }, s.db)
  local ok, why = s.undo()
  assertFalse(ok)
  assertEqual(why, "changed")
  assertEqual(PM.GetOverride(key, "cd:c2", s.db).muted, true, "left as it is")
  assertTrue(s.undo(), "older edits still undo")
  assertEqual(PM.GetOverride(key, "cd:c1", s.db), nil)

  -- A deleted paste stays gone once the pastes are cleared, also when it was the only one.
  local function paste(at)
    PM.StorePaste({ encounterId = 3420, difficultyId = 16, reminders = { { t = 50, pt = 50, ph = 1, timer = "pull", text = "Pasted" } } }, at, 0, s.db)
    return "paste:" .. at .. ":1"
  end
  local own = s.history:Push(TM.Add(s.build(), { text = "Own" }, 10))
  for i, clear in ipairs({ function() PM.ClearPaste(nil, s.db) end, function() PM.ClearPaste(key, s.db) end, function() paste(99) end }) do
    s.edit("Remove", paste(i))
    clear()
    assertEqual(select(2, s.undo()), "gone", "clear " .. i)
    assertEqual(PM.GetCustom(key, "paste:" .. i .. ":1", s.db), nil)
  end
  -- Clearing pastes leaves undo of your own lines alone; clearing the boss does not.
  s.edit("Remove", own.id)
  PM.ClearPaste(nil, s.db)
  assertTrue(s.undo())
  s.edit("Remove", own.id)
  PM.ClearBoss(key, s.db)
  assertEqual(select(2, s.undo()), "gone")
  assertEqual(PM.GetCustom(key, own.id, s.db), nil)
end)

test("6.1b: an edited paste stays a paste, and a tag passes through on your own lines", function()
  local PM, TM = Reminders.PlanMerge, Reminders.TimelineModel
  local s = session(timelineData())
  PM.StorePaste({ encounterId = 3420, difficultyId = 16, reminders = { { t = 50, pt = 50, ph = 1, timer = "pull", text = "Pasted" } } }, 1, 0, s.db)
  s.edit("SetFields", "paste:1:1", { text = "Edited", time = 55 })
  s.edit("SetHidden", "paste:1:1", true)
  s.edit("SetHidden", "paste:1:1", false)
  local entry = PM.GetCustom("3420-16", "paste:1:1", s.db)
  assertEqual(entry.source, "paste")
  assertEqual(entry.hidden, nil, "removed, not false")
  assertEqual(s.db.personalReminders["3420-16"].overrides["paste:1:1"], nil)
  assertEqual(PM.GetPasteInfo("3420-16", s.db).count, 1)

  local record = s.history:Push(TM.Add(s.build(), { text = "Holy only", tag = "65" }, 25))
  local line = s.line(record.id)
  assertEqual(line.audience, "65")
  assertEqual(line.isMine, true)
  assertEqual(PM.GetCustom("3420-16", record.id, s.db).tag, "65")
  s.edit("SetFields", record.id, { tag = "66" })
  assertEqual(s.line(record.id).isMine, false)
  s.edit("SetFields", record.id, { tag = PM.REMOVE })
  assertEqual(PM.GetCustom("3420-16", record.id, s.db).tag, nil)
end)

test("6.1b: a planless boss shows your lines and the untagged paste, each edited where it is stored", function()
  local PM, TM = Reminders.PlanMerge, Reminders.TimelineModel
  local db = {}
  PM.StorePaste({ encounterId = 0, difficultyId = 16, reminders = { { t = 5, pt = 5, ph = 1, timer = "pull", text = "Untagged" } } }, 1, 0, db)
  local s = session(nil, nil, db, "9999-16")
  local own = s.history:Push(TM.Add(s.build(), { text = "Stone" }, 90))
  local m = s.build()
  assertEqual(#m.own, 2)
  assertEqual(s.line(own.id).bucketKey, "9999-16")
  assertEqual(s.line("paste:1:1").bucketKey, "0-16")
  local function untagged() return db.personalReminders["0-16"].custom[1] end
  s.edit("SetFields", "paste:1:1", { text = "Edited" })
  s.edit("SetHidden", "paste:1:1", true)
  assertEqual(untagged().text, "Edited")
  assertEqual(untagged().hidden, true)
  assertEqual(#db.personalReminders["9999-16"].custom, 1, "nothing copied over")
  assertTrue(s.undo())
  assertTrue(s.undo())
  assertEqual(untagged().hidden, nil)
  assertEqual(untagged().text, "Untagged")
  assertEqual(untagged().edited, nil)
  s.edit("Remove", "paste:1:1")
  assertEqual(#db.personalReminders["0-16"].custom, 0)
  assertTrue(s.undo())
  assertEqual(untagged().text, "Untagged")
  local dup = s.edit("Duplicate", "paste:1:1", 30)
  assertEqual(s.line(dup.id).bucketKey, "9999-16")
  s.edit("Remove", "paste:1:1")
  PM.ClearPaste("0-16", db)
  assertEqual(select(2, s.undo()), "gone")
end)

test("6.1b: an edited paste is never dropped as a repeat of a plan line", function()
  local PM = Reminders.PlanMerge
  local plan = guildPlan(5000, 20)
  local db = { personalReminders = { ["3420-16"] = { custom = {
    { id = "paste:1:1", kind = "reminder", source = "paste", at = 1, baseRev = 0, t = 50, pt = 50, ph = 1, timer = "pull", spellId = 31821, text = "Aura Mastery", tag = "Aegispal" },
  } } } }
  local s = session(plan, nil, db)
  local function entry() return (PM.GetCustom("3420-16", "paste:1:1", db)) end
  local function played() return #PM.CompilePlan(plan, nil, TESTER, { db = db }) end
  s.edit("Retime", "paste:1:1", 20)
  assertEqual(entry().edited, true)
  assertTrue(s.line("paste:1:1") ~= nil)
  assertEqual(played(), 2)
  assertTrue(s.undo())
  assertEqual(entry().edited, nil)
  assertEqual(entry().t, 50)
  assertEqual(select(2, s.edit("SetFields", "paste:1:1", { edited = true })), "no_change")
  s.edit("SetMuted", "paste:1:1", true)
  local dup = s.edit("Duplicate", "paste:1:1", 70)
  assertEqual(PM.GetCustom("3420-16", dup.id, db).edited, nil)
end)

test("6.1b: a line in a phase the timeline doesn't have keeps it, however it is moved", function()
  local PM = Reminders.PlanMerge
  local plan = guildPlan(5000, 20)
  plan.cds.c3 = { row = "r1", spellId = 633, t = 170, ph = 3, pt = 20, timer = "phase" }
  local wipe = { duration = 100, phases = { { n = 1, t = 0 }, { n = 2, t = 60 } } }
  local db = { personalReminders = { ["3420-16"] = { custom = {
    ownEntry("own:1:1", { timer = "phase", ph = 3, pt = 10, t = 160 }),
    ownEntry("paste:1:1", { source = "paste", timer = "phase", ph = 3, pt = 5, t = 5 }),
    ownEntry("own:1:2", { timer = "phase", ph = 2, pt = 5, t = 65 }),
  } } } }
  local s = session(plan, wipe, db)
  local function entry(id) return (PM.GetCustom("3420-16", id, db)) end
  assertEqual(s.line("own:1:1").phaseMissing, true)
  assertEqual(s.line("paste:1:1").phaseMissing, true)
  assertEqual(s.line("cd:c3").phaseMissing, true)
  assertEqual(s.line("own:1:2").phaseMissing, nil)
  assertEqual(s.line("cd:c1").phaseMissing, nil)

  s.edit("Retime", "own:1:1", 170)
  assertEqual(entry("own:1:1").ph, 3)
  assertEqual(entry("own:1:1").pt, 20)
  assertEqual(entry("own:1:1").t, 170)
  s.edit("Retime", "paste:1:1", 80) -- inside phase 2 of this wipe
  assertEqual(entry("paste:1:1").ph, 3)
  assertEqual(entry("paste:1:1").pt, 80)
  near(s.line("paste:1:1").absT, 80)
  s.edit("Retime", "own:1:1", -5) -- stops at its phase start, never becomes a pull line
  assertEqual(entry("own:1:1").ph, 3)
  assertEqual(entry("own:1:1").pt, 0)
  assertEqual(entry("own:1:1").prePull, false)
  local dup = s.edit("Duplicate", "paste:1:1", 90)
  assertEqual(entry(dup.id).ph, 3)
  near(s.line(dup.id).absT, 90)
  assertEqual(s.line(dup.id).phaseMissing, true)
end)

test("6.1b: an untagged pasted line keeps its timer and phase, whichever boss it is edited from", function()
  local PM = Reminders.PlanMerge
  local timeline = { duration = 200, phases = { { n = 1, t = 0 }, { n = 2, t = 60 } } }
  local db = { personalReminders = { ["0-16"] = {
    overrides = { ["paste:1:3"] = { offset = 5 } },
    custom = {
      ownEntry("paste:1:1", { source = "paste", ph = 2, pt = 10, t = 10 }),
      ownEntry("paste:1:2", { source = "paste", timer = "pull", ph = 1, pt = 20, t = 20 }),
      ownEntry("paste:1:3", { source = "paste", timer = "pull", ph = 1, pt = 30, t = 30 }),
    },
  } } }
  local s = session(nil, timeline, db, "9999-16")
  local function entry(id) return (PM.GetCustom("0-16", id, db)) end
  local _, m = s.line("paste:1:1")
  assertEqual(m.own[1].sharedPaste, true)

  near(s.line("paste:1:1").absT, 70)
  s.edit("Retime", "paste:1:1", 80)
  assertEqual(entry("paste:1:1").ph, 2)
  assertEqual(entry("paste:1:1").pt, 20)
  assertEqual(entry("paste:1:1").timer, nil)
  near(s.line("paste:1:1").absT, 80)

  s.edit("Retime", "paste:1:2", 90) -- into this boss's phase 2
  assertEqual(entry("paste:1:2").timer, "pull")
  assertEqual(entry("paste:1:2").ph, 1)
  assertEqual(entry("paste:1:2").t, 90)
  s.edit("Retime", "paste:1:2", -5)
  assertEqual(entry("paste:1:2").t, -5)
  assertEqual(entry("paste:1:2").prePull, true)

  near(s.line("paste:1:3").absT, 35)
  s.edit("Retime", "paste:1:3", 40) -- the old offset is dropped, not counted twice
  near(s.line("paste:1:3").absT, 40)

  local own = s.history:Push(Reminders.TimelineModel.Add(s.build(), { text = "Mine" }, 5))
  assertEqual(s.line(own.id).sharedPaste, nil)
end)

test("6.1b: hiding or muting a paste is not an edit", function()
  local PM = Reminders.PlanMerge
  local db = { personalReminders = { ["3420-16"] = { custom = {
    ownEntry("paste:1:1", { source = "paste", timer = "pull", ph = 1, pt = 50, t = 50 }),
  } } } }
  local s = session(nil, nil, db)
  local function entry() return (PM.GetCustom("3420-16", "paste:1:1", db)) end
  s.edit("SetHidden", "paste:1:1", true)
  s.edit("SetMuted", "paste:1:1", true)
  s.edit("SetFields", "paste:1:1", { hidden = false, muted = false })
  assertEqual(entry().edited, nil)
  s.edit("SetFields", "paste:1:1", { muted = true, soundName = "Bell" })
  assertEqual(entry().edited, true)
end)

test("6.1b: other people's pasted lines are read only; your copy of a paste drops the tag", function()
  local PM = Reminders.PlanMerge
  local db = { personalReminders = { ["3420-16"] = { custom = {
    ownEntry("paste:1:1", { source = "paste", t = 10, tag = "tank" }),
    ownEntry("paste:1:2", { source = "paste", t = 20, tag = "healer" }),
    ownEntry("own:1:1", { t = 30, tag = "tank" }),
  } } } }
  local s = session(nil, nil, db)
  local m = s.build()
  assertEqual(#m.own, 2)
  assertTrue(byId(m.own, "own:1:1") ~= nil, "your own line stays yours, whatever its tag")
  assertEqual(#m.others, 1)
  assertEqual(m.others[1].id, "paste:1:1")
  assertEqual(m.others[1].readOnly, true)
  for _, call in ipairs({ { "Retime", 25 }, { "SetHidden", true }, { "Duplicate", 25 }, { "Remove" } }) do
    assertEqual(select(2, s.edit(call[1], "paste:1:1", call[2])), "read_only", call[1])
  end
  local dup = s.edit("Duplicate", "paste:1:2", 40)
  assertEqual(PM.GetCustom("3420-16", dup.id, db).tag, nil)
  assertEqual(s.line(dup.id).isMine, true)
  local own = s.edit("Duplicate", "own:1:1", 45)
  assertEqual(PM.GetCustom("3420-16", own.id, db).tag, "tank")
end)

test("6.1b: undo and redo survive an old override with fields that are no longer kept", function()
  local plan, timeline = timelineData()
  for _, c in ipairs({ { "Retime", 40 }, { "SetMuted", true }, { "ResetToPlan" } }) do
    local db = { personalReminders = { ["3420-16"] = { overrides = { ["cd:c1"] = { offset = 2, legacy = "x" } }, custom = {} } } }
    local s = session(plan, timeline, db)
    s.edit(c[1], "cd:c1", c[2])
    assertEqual(select(1, s.history:Undo("3420-16")), true, c[1] .. " undo")
    assertEqual(select(1, s.history:Redo("3420-16")), true, c[1] .. " redo")
    assertEqual(select(1, s.history:Undo("3420-16")), true, c[1] .. " undo again")
    assertEqual(db.personalReminders["3420-16"].overrides["cd:c1"].offset, 2)
  end
end)

test("6.1b: a copy is never born hidden or muted, and nested lists stop at the server's limit", function()
  local PM = Reminders.PlanMerge
  local plan, timeline = timelineData()
  local db = { personalReminders = { ["3420-16"] = {
    overrides = { ["cd:c1"] = { hidden = true, muted = true }, ["own:1:1"] = { muted = true } },
    custom = { ownEntry("own:1:1", { t = 30, hidden = true, muted = true }) },
  } } }
  local s = session(plan, timeline, db)
  for _, id in ipairs({ "cd:c1", "own:1:1" }) do
    local dup = s.edit("Duplicate", id, 50)
    local entry = PM.GetCustom("3420-16", dup.id, db)
    assertEqual(entry.hidden, nil, id)
    assertEqual(entry.muted, nil, id)
  end

  local list, map = {}, {}
  for i = 1, 100 do list[i], map["k" .. (1000 + i)] = i, i end
  local function size(t)
    local n = 0
    for _ in pairs(t) do n = n + 1 end
    return n
  end
  local kept = PM.Storable(list)
  assertEqual(size(kept), 64)
  assertEqual(#kept, 64)
  assertEqual(kept[64], 64)
  assertEqual(size(PM.Storable(map)), 64)
end)
