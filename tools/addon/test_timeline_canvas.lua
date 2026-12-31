-- The timeline canvas.
local t = ...
local assertEqual, assertTrue, assertFalse, test = t.assertEqual, t.assertTrue, t.assertFalse, t.test
local RF, Reminders, TESTER, guildPlan, byId, near = t.RF, t.Reminders, t.TESTER, t.guildPlan, t.byId, t.near
local timelineData, ownEntry = t.timelineData, t.ownEntry

-- ---- 6.1b part b: the /tk timeline canvas ----------------------------------

test("6.1b canvas: a cast's start and success are one bar, a stopped cast isn't, near ones merge", function()
  local Canvas = Reminders.TimelineCanvas
  local spans = Canvas.CastSpans({ casts = {
    { 63, 7 }, { 10, 7, 1 }, { 13, 7 }, { 20, 7, 1 }, { 50, 7 }, { 60, 7, 1 }, { 61, 7, 1 }, { 70, 9 },
  } })
  local out = {}
  for _, span in ipairs(spans[7]) do out[#out + 1] = span.t .. "-" .. span.e end
  assertEqual(table.concat(out, " "), "10-13 20-20 50-50 60-60 61-63", "a success 30 s later isn't that start's")
  assertEqual(#spans[9], 1)
  assertEqual(#Canvas.MergeSpans(spans[7], 40), 5)
  local close, longest = Canvas.MergeSpans(spans[7], 1)
  assertEqual(#close, 4)
  assertEqual(close[4].n, 2)
  near(longest, 3)
  local far = Canvas.MergeSpans(spans[7], 0.2)
  assertEqual(#far, 2)
  assertEqual(far[2].n, 3)
  assertEqual(#spans[7], 5, "merging leaves the casts alone")
end)

test("6.1c canvas: a cast that lasts runs to its end, and the next one keeps its own bar", function()
  local Canvas = Reminders.TimelineCanvas
  local function spansOf(casts) return Canvas.CastSpans({ casts = casts })[7] end
  local function text(spans)
    local out = {}
    for i, s in ipairs(spans) do
      out[i] = table.concat({ s.t, s.c, s.e }, "-") .. (s.ticks and "/" .. #s.ticks or "") .. (s.n > 1 and "x" .. s.n or "")
    end
    return table.concat(out, " ")
  end
  local long = { e = 18, ticks = { 11, 14, 18 } }
  assertEqual(text(spansOf({ { 8, 7, 1 }, { 10, 7, 0, long }, { 18.5, 7, 0, { e = 25 } }, { 30, 7 } })), "8-10-18/3 18.5-18.5-25 30-30-30")
  -- Data this addon doesn't know, or a damaged one: the cast as it always was.
  for _, odd in ipairs({ 5, "x", {}, { e = "x" }, { e = 10 }, { e = 4, ticks = { 11 } } }) do
    assertEqual(text(spansOf({ { 10, 7, 0, odd } })), "10-10-10")
  end
  assertEqual(text(spansOf({ { 10, 7, 0, { e = 18, ticks = "x" } } })), "10-10-18")
  assertEqual(text(spansOf({ { 10, 7, 1, long } })), "10-10-10", "a cast start never lasts")

  -- Back to back: only starts this close become one, not a start near the last end.
  local spans = spansOf({ { 10, 7, 0, long }, { 18.1, 7, 0, { e = 26 } } })
  local bars, longest = Canvas.MergeSpans(spans, 2)
  assertEqual(text(bars), "10-10-18/3 18.1-18.1-26")
  near(longest, 8)
  assertEqual(text((Canvas.MergeSpans(spans, 0.3))), "10-18.1-26x2")
  assertEqual(#spans[1].ticks, 3, "merging leaves the casts alone")

  local function about(bar)
    local _, lines = Canvas.Describe({ phases = {} }, { kind = "ability", name = "A" }, bar)
    return lines[1].text .. " | " .. lines[2].text
  end
  assertEqual(about(spans[1]), "0:10.0 | Lasts 8 s, 3 ticks")
  assertEqual(about(spansOf({ { 8, 7, 1 }, { 10, 7, 0, { e = 25.5, ticks = { 11, 12 } } } })[1]), "0:08.0 to 0:10.0 | Lasts 15.5 s, more than 2 ticks")
  assertEqual(about(spans[2]), "0:18.1 | Lasts 7.9 s")
  assertEqual(about(spansOf({ { 10, 7 } })[1]), "0:10.0 | Other")
  assertEqual(about(Canvas.MergeSpans(spans, 0.3)[1]), "0:10.0 to 0:26.0 | Other", "two in one bar: no length to give")

  -- The whole length can be hovered.
  local layout = Canvas.Layout({ abilities = { { spellId = 7, name = "A", casts = { 10 } } }, _spans = { [7] = spans }, _cooldowns = {},
    phases = {}, mine = {}, own = {}, others = {}, orphans = {} }, { pps = 10, playerKey = "x" })
  local row = layout.rows[2]
  local _, hit = Canvas.HitTest(layout, 150, row.y + 5)
  assertEqual(hit and hit.t, 10)
end)

local function canvasModel(db)
  local plan, timeline = timelineData()
  return Reminders.TimelineModel.Build(plan, timeline, TESTER, { db = db or {} })
end

local function kinds(layout)
  local out = {}
  for _, row in ipairs(layout.rows) do
    out[#out + 1] = row.kind == "ability" and tostring(row.spellId) or (row.kind .. ":" .. row.key)
  end
  return table.concat(out, " ")
end

test("6.1b canvas: sections and lanes top to bottom, chips stacked, others folded, hidden only on request", function()
  local Canvas = Reminders.TimelineCanvas
  local model = canvasModel()
  local layout = Canvas.Layout(model, { pps = 2, collapsed = { others = true }, playerName = "Aegispal" })
  -- A raider, then a lane for each spell by name, text-only lines last.
  assertEqual(kinds(layout), "section:boss 8 9 7 section:mine caster:mine lines:mine lines:mine lines:mine section:others")
  local caster = layout.rows[6]
  assertEqual(caster.label, "Aegispal")
  assertEqual(caster.foldKey, "mine:Aegispal")
  assertEqual(caster.y, 24 + 3 * 28 + 24)
  local ids, spells = {}, {}
  for i = 7, 9 do
    local row = layout.rows[i]
    assertEqual(row.h, 28, "nothing shares a lane, so nothing stacks")
    assertTrue(row.source)
    ids[#ids + 1], spells[#spells + 1] = row.subs[1][1].line.id, tostring(row.spellId)
  end
  assertEqual(table.concat(spells, " "), "31821 633 642", "Spell #31821, #633, #642: by name")
  assertEqual(ids[1] .. " " .. ids[3], "cd:c1 cd:c2")
  near(layout.rows[8].subs[1][1].x, -20)
  near(layout.rows[7].subs[1][1].tail, 360)
  assertEqual(layout.rows[5].note, nil, "nothing of your own to explain")
  assertEqual(layout.height, caster.y + 24 + 3 * 28 + 24)

  -- Your own lines share those lanes; the section says what the colors mean.
  local added = canvasModel({ personalReminders = { ["3420-16"] = { custom = {
    ownEntry("own:1:1", { t = 90, spellId = 642 }), ownEntry("own:1:2", { t = 5 }),
  } } } })
  local together = Canvas.Layout(added, { pps = 2, collapsed = { others = true }, playerName = "Aegispal" })
  assertEqual(kinds(together), "section:boss 8 9 7 section:mine caster:mine lines:mine lines:mine lines:mine lines:mine section:others")
  assertEqual(together.rows[9].spellId, 642)
  assertEqual(together.rows[9].count, 2, "the plan's Divine Shield and yours")
  assertEqual(together.rows[5].count, layout.rows[5].count + 2)
  assertTrue(string.find(together.rows[5].note, "Green: added by you", 1, true) ~= nil)
  assertEqual(string.find(together.rows[5].note, "pasted", 1, true), nil)

  -- Folded, a raider is one lane with everything in it.
  local folded = Canvas.Layout(model, { pps = 2, collapsed = { others = true, ["mine:Aegispal"] = true }, playerName = "Aegispal" })
  assertEqual(kinds(folded), "section:boss 8 9 7 section:mine lines:mine section:others")
  local mine = folded.rows[6]
  assertEqual(mine.label, "Aegispal")
  assertTrue(mine.collapsed)
  assertEqual(mine.h, 56, "Bubble overlaps Aura Mastery and drops a row")
  assertEqual(mine.subs[1][2].line.id, "cd:c1")
  assertEqual(mine.subs[2][1].line.id, "cd:c2")

  local open = Canvas.Layout(model, { pps = 2, collapsed = {} })
  assertEqual(open.rows[#open.rows - 1].kind, "caster")
  assertEqual(open.rows[#open.rows - 1].label, "Teammate")
  assertEqual(open.rows[#open.rows - 1].classToken, "PRIEST")
  assertEqual(open.rows[#open.rows].kind, "lines")
  assertEqual(kinds(Canvas.Layout(model, { pps = 2, collapsed = { boss = true, mine = true, others = true } })),
    "section:boss section:mine section:others")

  local hidden = { personalReminders = { ["3420-16"] = { overrides = { ["cd:c1"] = { hidden = true } } } } }
  local fold = { ["mine:You"] = true }
  assertEqual(Canvas.Layout(canvasModel(hidden), { pps = 2, collapsed = fold }).rows[6].count, 2)
  assertEqual(Canvas.Layout(canvasModel(hidden), { pps = 2, collapsed = fold, showHidden = true }).rows[6].count, 3)

  local TM = Reminders.TimelineModel
  local bare = TM.Build(nil, nil, TESTER, { db = {}, bossKey = "3420-16" })
  assertEqual(#Canvas.Layout(bare, { pps = 2 }).rows, 0)
  local ownOnly = { personalReminders = { ["3420-16"] = { custom = { ownEntry("own:1:1", { t = 5 }) } } } }
  local lines = TM.Build(nil, nil, TESTER, { db = ownOnly, bossKey = "3420-16" })
  assertEqual(kinds(Canvas.Layout(lines, { pps = 2 })), "section:mine caster:mine lines:mine")
end)

test("6.1b canvas: only what is in view is picked, and the pointer finds lane and item", function()
  local Canvas = Reminders.TimelineCanvas
  local layout = Canvas.Layout(canvasModel(), { pps = 2, collapsed = { others = true, ["mine:You"] = true } })
  local function range(...) return table.concat({ Canvas.VisibleRows(layout, ...) }, ",") end
  assertEqual(range(0, 40), "1,2")
  assertEqual(range(24, 28), "2,2")
  assertEqual(range(layout.height - 1, 100), "7,7")

  local items = { { x = 0, w = 20, tail = 360 }, { x = 100, w = 20, tail = 0 }, { x = 500, w = 20, tail = 0 } }
  local seen = Canvas.VisibleItems(items, 360, 200, 400)
  assertEqual(#seen, 1, "a long tail keeps an off-screen chip")
  assertEqual(seen[1].x, 0)
  assertEqual(#Canvas.VisibleItems(items, 360, 600, 900), 0)

  local row, bar = Canvas.HitTest(layout, 81, 90) -- spell 7, cast at 40 s
  assertEqual(row.spellId, 7)
  assertEqual(bar.t, 40)
  row, bar = Canvas.HitTest(layout, 120, 90)
  assertEqual(row.spellId, 7)
  assertEqual(bar, nil)
  local _, first = Canvas.HitTest(layout, 50, 140)
  assertEqual(first.line.id, "cd:c1")
  local _, second = Canvas.HitTest(layout, 145, 170)
  assertEqual(second.line.id, "cd:c2")
  local _, gap = Canvas.HitTest(layout, 30, 140)
  assertEqual(gap, nil)
  assertEqual(Canvas.HitTest(layout, 0, -1), nil)
  assertEqual(Canvas.HitTest(layout, 0, layout.height), nil)

  local view = Reminders.TimelineModel.NewView({ width = 908, minT = -20, maxT = 215 })
  local ticks = Canvas.Ticks(view)
  near(ticks[1], -15)
  near(ticks[2], 0)
  near(ticks[#ticks], 210)
  assertEqual(Canvas.FormatTime(75), "1:15")
  assertEqual(Canvas.FormatTime(-10), "-0:10")
  assertEqual(Canvas.FormatTime(59.96, true), "1:00.0")
  assertEqual(Canvas.FormatTime(-0.04, true), "0:00.0")
  assertEqual(Canvas.ChipWidth(""), 28)
  assertEqual(Canvas.ChipWidth(string.rep("a", 80)), 150)
  assertEqual(Canvas.ChipWidth("|cffff0000ab|r"), Canvas.ChipWidth("ab"))
end)

test("6.1b canvas: a line in a missing phase has room for its question mark", function()
  local Canvas = Reminders.TimelineCanvas
  local function chip(missing)
    local line = { id = "x", kind = "personal", source = "added", absT = 5, text = "Wall", isMine = true, phaseMissing = missing }
    local layout = Canvas.Layout({ phases = {}, abilities = {}, castTimes = {}, mine = {}, own = { line }, others = {}, orphans = {},
      minT = -20, maxT = 100 }, { pps = 4, collapsed = {} })
    for _, row in ipairs(layout.rows) do
      local first = row.subs and row.subs[1] and row.subs[1][1]
      if first and first.line == line then return first end
    end
  end
  assertEqual(chip(true).label, "? " .. chip(false).label)
  assertEqual(chip(true).w, Canvas.ChipWidth("? " .. chip(false).label))

  -- The tooltip has no question mark, and doesn't name the same spell twice.
  local line = { id = "y", kind = "personal", source = "added", spellId = 642, absT = 5, timer = "phase", ph = 9, pt = 5,
    isMine = true, phaseMissing = true }
  local title, lines = Canvas.Describe({ phases = {} }, { kind = "lines" }, { line = line, label = "? " .. Canvas.LineText(line) })
  assertEqual(title, Canvas.LineText(line))
  for _, l in ipairs(lines) do
    assertEqual(string.find(l.text or l[1] or "", "Spell: ", 1, true), nil)
  end
end)

test("6.1b canvas: recharges follow the planner, per player and spell, with charges", function()
  local Canvas = Reminders.TimelineCanvas
  assertEqual(Reminders.SpellCooldowns[121536].charges, 3)
  local function line(id, spellId, t, extra)
    local out = { id = id, kind = "cd", spellId = spellId, absT = t, isMine = true, audience = "aegispal-area52" }
    for k, v in pairs(extra or {}) do out[k] = v end
    return out
  end
  local lines = {
    line("f4", 121536, 3), line("f1", 121536, 0), line("f2", 121536, 1), line("f3", 121536, 2),
    line("a1", 31821, 10), line("a2", 31821, 100, { kind = "personal", audience = false }), line("a3", 31821, 280),
    line("theirs", 31821, 50, { isMine = false, audience = "teammate-area52" }),
    -- Your alt's row recharges apart; a tag naming you without a realm doesn't.
    line("alt", 31821, 20, { audience = "altpal-area52" }),
    line("named", 31821, 281, { kind = "personal", source = "paste", audience = "Aegispal" }),
    line("untagged", 31821, 16, { kind = "personal", source = "paste", audience = false }),
    line("class", 31821, 17, { audience = "2" }), line("group", 31821, 18, { audience = "group3" }),
    line("everyone", 31821, 19, { audience = "everyone" }), line("two", 31821, 21, { audience = "aegispal bob" }),
    line("role", 31821, 11, { isMine = false, audience = "healer" }),
    line("hidden", 31821, 12, { hidden = true }),
    line("note", 31821, 13, { kind = "note" }),
    line("lost", 31821, 14, { phaseMissing = true }),
    line("unknown", 424242, 15),
    -- Your own "only on this spec" lines: yours on that spec, silent on another.
    line("mySpec", 642, 70, { kind = "personal", source = "added", audience = "65" }),
    line("otherSpec", 642, 80, { kind = "personal", source = "added", audience = "66", isMine = false }),
  }
  local out = Canvas.Cooldowns(lines, "aegispal-area52")
  local by = {}
  for _, l in ipairs(lines) do by[l.id] = out[l] end
  assertFalse(by.f3.onCooldown, "three charges")
  assertTrue(by.f4.onCooldown)
  near(by.f4.readyFrom, 20)
  assertTrue(by.f1.spentTooSoon)
  assertFalse(by.f2.spentTooSoon)
  assertTrue(by.a2.onCooldown)
  near(by.a2.readyFrom, 190)
  assertTrue(by.a1.spentTooSoon)
  assertFalse(by.a3.onCooldown, "every use counts as made: back at 100 + 180")
  near(by.a3.readyAt, 460)
  assertFalse(by.theirs.onCooldown)
  assertFalse(by.alt.onCooldown)
  assertTrue(by.named.onCooldown, "that's you")
  near(by.mySpec.readyAt, 370)
  assertFalse(by.mySpec.spentTooSoon)
  assertEqual(by.otherSpec, nil)
  for _, id in ipairs({ "role", "hidden", "note", "lost", "unknown", "untagged", "class", "group", "everyone", "two" }) do
    assertEqual(by[id], nil, id)
  end
end)

test("6.1b canvas: the tooltip says what was moved, muted, shared, missing and still recharging", function()
  local Canvas = Reminders.TimelineCanvas
  local model = canvasModel({ personalReminders = { ["3420-16"] = {
    overrides = { ["cd:c1"] = { offset = 5 }, ["cd:c2"] = { muted = true } },
    custom = {
      ownEntry("own:1:1", { spellId = 31821, t = 40, ph = 1 }),
      ownEntry("paste:1:1", { source = "paste", timer = "phase", ph = 3, pt = 5, t = 5 }),
    },
  } } })
  local layout = Canvas.Layout(model, { pps = 4, collapsed = {}, playerKey = TESTER.key })
  local function about(id)
    for _, row in ipairs(layout.rows) do
      for _, sub in ipairs(row.subs or {}) do
        for _, item in ipairs(sub) do
          if item.line.id == id then
            local title, lines = Canvas.Describe(model, row, item)
            local text = {}
            for i, l in ipairs(lines) do text[i] = l.text end
            return title .. "\n" .. table.concat(text, "\n"), Canvas.ChipStyle(item.line, item.cd)
          end
        end
      end
    end
    error("no chip " .. id)
  end
  local function has(text, part) assertTrue(string.find(text, part, 1, true) ~= nil, part .. " not in:\n" .. text) end
  local moved = about("cd:c1")
  has(moved, "0:25.0")
  has(moved, "P1 +0:25")
  has(moved, "For: you")
  has(moved, "Moved by you (plan: 0:20.0)")
  local early, bad = about("own:1:1")
  local late, tooSoon = about("cd:c1")
  has(late, "Used again before it is ready")
  has(early, "Still recharging: ready at 3:25")
  assertEqual(bad.border, 2)
  assertEqual(tooSoon.border, 1)
  has(about("cd:c2"), "Muted: no sound")
  assertFalse(string.find(about("cd:c2"), "Countdown", 1, true) ~= nil, "a muted line counts nothing down")
  local lost = about("paste:1:1")
  has(lost, "Phase 3 +0:05")
  has(lost, "The saved timeline has no phase 3: the time shown is a guess")
  has(lost, "From a pasted note")
  has(about("cd:t1"), "For: Teammate")
  has(about("cd:t1"), "View only")

  local boss = layout.rows[2]
  local title, lines = Canvas.Describe(model, boss, boss.bars[1])
  assertEqual(title, "Spell #8")
  assertEqual(lines[1].text, "0:15.0")

  -- An untagged paste shows on every boss that has no plan of its own.
  local untagged = { personalReminders = { ["0-16"] = { custom = { ownEntry("paste:2:1", { source = "paste", t = 8 }) } } } }
  model = Reminders.TimelineModel.Build(nil, nil, TESTER, { db = untagged, bossKey = "3420-16" })
  layout = Canvas.Layout(model, { pps = 4 })
  has(about("paste:2:1"), "Applies to every boss without a plan")
end)

test("6.1b canvas: each thing that is missing is said in plain words, the worst first", function()
  local Canvas = Reminders.TimelineCanvas
  local function code(s) local c, text = Canvas.State(s); assertEqual(c == nil, text == nil); return c end
  local full = { data = {}, boss = true, plan = {}, source = "data", timeline = {}, lines = 1 }
  local function without(change)
    local s = {}
    for k, v in pairs(full) do s[k] = v end
    for k, v in pairs(change) do s[k] = v or nil end
    return code(s)
  end
  assertEqual(code(full), nil)
  assertEqual(without({ data = false }), "noData")
  assertEqual(without({ data = { status = "serverUnsupported" } }), "serverOld")
  assertEqual(without({ boss = false }), "noBoss")
  assertEqual(without({ plan = false, source = false }), "noPlan")
  assertEqual(without({ plan = false, source = "paste" }), nil)
  assertEqual(without({ timeline = false }), "noTimeline")
  assertEqual(without({ lines = 0 }), "noLines")
end)

test("6.1b canvas: note codes read as names, and one raider's note joins that raider's lane", function()
  local Canvas = Reminders.TimelineCanvas
  local model = { abilities = {}, phases = {}, mine = {}, own = {},
    plan = { rows = { rbob1234 = { name = "Bob", class = "MAGE" } } } }
  local function who(owner) local name, classToken = Canvas.Who(model, { ownerName = owner }); return name, classToken end
  local name, classToken = who("row:rbob1234")
  assertEqual(name, "Bob")
  assertEqual(classToken, "MAGE")
  for owner, label in pairs({ ["row:gone"] = "A raider", ["class:WARRIOR"] = "Warrior", g3 = "Group 3", group8 = "Group 8",
    dps = "DPS", tank = "Tanks", ["5"] = "Priest", ["105"] = "One spec", ["spec:105"] = "One spec",
    ["group2 healer"] = "Group 2, Healers", Teammate = "Teammate" }) do
    assertEqual(who(owner), label, owner)
  end
  _G.GetSpecializationInfoByID = function(id) return id, "Restoration", "", 1, "HEALER", "DRUID" end
  assertEqual(who("spec:105"), "Restoration Druid")
  _G.GetSpecializationInfoByID = nil

  model.others = {
    { id = "a", kind = "cd", absT = 10, ownerName = "Bob", ownerClass = "MAGE", text = "Cd" },
    { id = "b", kind = "note", absT = 60, ownerName = "row:rbob1234", text = "Note" },
  }
  local layout = Canvas.Layout(model, { pps = 4 })
  local lanes = {}
  for _, row in ipairs(layout.rows) do
    if row.key == "others" and row.kind == "lines" then lanes[#lanes + 1] = row end
  end
  assertEqual(#lanes, 1, "neither has a spell")
  assertEqual(lanes[1].label, "Notes")
  assertEqual(lanes[1].count, 2)
  local bob = layout.rows[#layout.rows - 1]
  assertEqual(bob.kind .. " " .. bob.label .. " " .. bob.classToken, "caster Bob MAGE")
end)

test("6.1b canvas: phase times come from the line, teammates are silent, empty lanes say why", function()
  local Canvas = Reminders.TimelineCanvas
  local model = { abilities = {}, phases = { { n = 1, t = 0, endT = 120 }, { n = 2, t = 120, endT = 300, label = "Intermission" } },
    mine = { { id = "h", kind = "cd", absT = 5, hidden = true, isMine = true, text = "H" } },
    own = { { id = "o", kind = "personal", absT = 8, hidden = true, isMine = true, text = "O" } }, others = {}, plan = { rows = {} } }
  local function said(line)
    local _, lines = Canvas.Describe(model, { kind = "lines" }, { line = line, label = "x" })
    local text = {}
    for i, l in ipairs(lines) do text[i] = l.text end
    return table.concat(text, "\n")
  end
  -- Phase 2 line whose time falls before the second phase starts on this timeline.
  local out = said({ kind = "cd", absT = 50, timer = "phase", ph = 2, pt = 10, isMine = true })
  assertTrue(string.find(out, "Intermission +0:10", 1, true) ~= nil, out)
  local theirs = said({ kind = "note", absT = 50, ownerName = "g2", soundName = "Bell", countdown = 5, ttsText = "Go" })
  assertEqual(string.find(theirs, "Sound", 1, true), nil, theirs)
  assertEqual(string.find(theirs, "Voice", 1, true), nil, theirs)
  assertEqual(string.find(theirs, "countdown", 1, true), nil, theirs)
  assertTrue(string.find(said({ kind = "cd", absT = 1, isMine = true, countdown = 5 }), "Spoken countdown from 5", 1, true) ~= nil)
  RF.Profile.SetOverride("audio.warnStyle", "sound")
  local ok, sound, none = pcall(function()
    return said({ kind = "cd", absT = 1, isMine = true, countdown = 5 }), said({ kind = "cd", absT = 1, isMine = true, countdown = 0 })
  end)
  RF.Profile.SetOverride("audio.warnStyle", "countdown")
  assertTrue(ok and string.find(sound, "Warning sound from 5", 1, true) ~= nil, sound)
  assertTrue(string.find(none, "No warning sound", 1, true) ~= nil, none)

  local layout = Canvas.Layout(model, { pps = 4 })
  local empties = {}
  for _, row in ipairs(layout.rows) do
    if row.kind == "lines" then empties[row.key] = row.empty end
  end
  assertEqual(empties.mine, "All hidden: use Show hidden")
  model.mine, model.own = {}, {}
  for _, row in ipairs(Canvas.Layout(model, { pps = 4 }).rows) do
    if row.kind == "lines" then empties[row.key] = row.empty end
  end
  assertEqual(empties.mine, "Nothing for you in this plan. Double-click a lane to add a reminder.")
end)

test("6.1b canvas: zooming in is only offered for casts that a closer zoom would part", function()
  local Canvas = Reminders.TimelineCanvas
  local function about(t2, pps)
    local bars = Canvas.MergeSpans({ { t = 10, c = 10, e = 10, n = 1 }, { t = t2, c = t2, e = t2, n = 1 } }, pps)
    assertEqual(#bars, 1)
    local _, lines = Canvas.Describe({ phases = {} }, { kind = "ability", name = "A", abilityKind = "tank" }, bars[1])
    local text = {}
    for i, l in ipairs(lines) do text[i] = l.text end
    return table.concat(text, "\n")
  end
  local far = about(10.5, 4)
  assertTrue(string.find(far, "2 casts close together: zoom in to split them", 1, true) ~= nil, far)
  assertTrue(string.find(far, "Tank hit", 1, true) ~= nil, far)
  for _, case in ipairs({ { 10, 40 }, { 10.05, 4 }, { 10.05, 40 } }) do
    local text = about(case[1], case[2])
    assertTrue(string.find(text, "2 casts close together", 1, true) ~= nil, text)
    assertEqual(string.find(text, "zoom in", 1, true), nil, text)
  end
end)

test("6.1b: a plan line before the pull is marked so on the first compile", function()
  local plan = guildPlan(5000, -8)
  plan.notes = { n1 = { who = "all", t = -3, text = "Pre" }, n2 = { who = "all", t = 3, text = "Go" } }
  local _, all = Reminders.PlanMerge.CompilePlan(plan, nil, TESTER, { db = {}, includeShared = true })
  assertEqual(byId(all, "cd:c1").prePull, true)
  assertEqual(byId(all, "note:n1").prePull, true)
  assertEqual(byId(all, "note:n2").prePull, false)
end)
