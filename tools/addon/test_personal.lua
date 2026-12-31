-- The personal layer and reminder fixes.
local t = ...
local assertEqual, assertTrue, assertFalse, test = t.assertEqual, t.assertTrue, t.assertFalse, t.test
local RF, Reminders, TESTER, guildPlan, withServerTime = t.RF, t.Reminders, t.TESTER, t.guildPlan, t.withServerTime
local byId = t.byId

-- ---- Wave 6 personal layer: revs, tombstones, server reconcile --------------

local function personalFixture()
  local saved = _G.RoomFortyDB
  dofile("tools/addon/personal-contract.sv.lua")
  local db = _G.RoomFortyDB
  _G.RoomFortyDB = saved
  -- Data.lua copy: the same values as the contract JSON (wire shape).
  local data = { personal = { rev = 1766260000003, owner = "f00dfacecafe", buckets = {
    ["3009-16"] = { rev = 1766260000001, overrides = { ["cd:c7k2m9"] = { muted = true, offset = -2 } }, custom = {} },
    ["3010-15"] = { rev = 1766260000003, overrides = {}, custom = {} },
    ["3011-16"] = db.personalReminders["3011-16"],
  } } }
  return db, data
end

test("personal: legacy bucket without rev counts as max(op.at) * 1000, empty as 1", function()
  local db = personalFixture()
  local PM = Reminders.PlanMerge
  assertEqual(PM.BucketRev(db.personalReminders["0-16"]), 1766200000000)
  assertEqual(PM.BucketRev(db.personalReminders["3009-16"]), 1766260000001)
  assertEqual(PM.BucketRev({ custom = {} }), 1)
  assertEqual(PM.BucketRev(nil), 0)
end)

test("personal: stamps are epoch ms and strictly monotonic within one server second", function()
  local db = {}
  local PM = Reminders.PlanMerge
  withServerTime(1766300000, function()
    PM.SetOverride("3009-16", "cd:a", { muted = true }, db)
    local r1 = db.personalReminders["3009-16"].rev
    assertEqual(r1, 1766300000000)
    PM.SetOverride("3009-16", "cd:a", { offset = -2 }, db)
    local r2 = db.personalReminders["3009-16"].rev
    assertEqual(r2, r1 + 1)
    assertEqual(db.personalReminders["3009-16"].overrides["cd:a"].muted, true)
    assertEqual(db.personalReminders["3009-16"].overrides["cd:a"].offset, -2)
    PM.ClearOverride("3009-16", "cd:a", db)
    assertEqual(db.personalReminders["3009-16"].rev, r2 + 1)
    assertTrue(next(db.personalReminders["3009-16"].overrides) == nil)
  end)
end)

test("personal: a bucket stamped from a legacy rev stays above it", function()
  local db = personalFixture()
  withServerTime(1000, function()
    Reminders.PlanMerge.SetOverride("0-16", "cd:x", { muted = true }, db)
    assertEqual(db.personalReminders["0-16"].rev, 1766200000001)
  end)
end)

test("personal: ClearPaste leaves a tombstone with a higher rev, never nil", function()
  local db = personalFixture()
  local PM = Reminders.PlanMerge
  local before = PM.BucketRev(db.personalReminders["0-16"])
  assertEqual(PM.ClearPaste("0-16", db), 1)
  local b = db.personalReminders["0-16"]
  assertTrue(b ~= nil, "bucket kept as tombstone")
  assertTrue(PM.BucketRev(b) > before)
  assertTrue(next(b.overrides) == nil and #b.custom == 0)
  assertTrue(PM.GetPasteInfo("0-16", db) == nil)
  assertEqual(#PM.ListPastedKeys(db), 1) -- only 3009-16 still holds pasted lines
end)

test("personal: ClearPaste keeps overrides (not a tombstone) and ClearBoss empties", function()
  local db = personalFixture()
  local PM = Reminders.PlanMerge
  PM.ClearPaste("3009-16", db)
  local b = db.personalReminders["3009-16"]
  assertEqual(#b.custom, 0)
  assertTrue(b.overrides["cd:c7k2m9"] ~= nil)
  assertTrue(PM.ClearBoss("3009-16", db))
  assertTrue(next(db.personalReminders["3009-16"].overrides) == nil)
end)

test("personal: reconcile - newer incoming replaces, local newer and local-only stay, tombstone clears", function()
  local db, data = personalFixture()
  local PM = Reminders.PlanMerge
  db.personalReminders["3009-16"].rev = 1766250000000 -- older than server
  data.personal.buckets["3009-16"].overrides["cd:c7k2m9"].offset = -5
  db.personalReminders["3010-15"] = { rev = 1, overrides = { ["cd:old"] = { muted = true } }, custom = {} }
  db.personalReminders["9999-16"] = { rev = 5, overrides = { ["cd:mine"] = { hidden = true } }, custom = {} }
  data.personal.buckets["0-16"] = { rev = 1766200000000, overrides = { ["cd:srv"] = { muted = true } }, custom = {} } -- equal: local stays
  local res = PM.ReconcilePersonal(data, db)
  assertEqual(res.applied, 2)
  assertEqual(res.skipped, nil)
  assertEqual(db.personalReminders["3009-16"].overrides["cd:c7k2m9"].offset, -5)
  assertEqual(db.personalReminders["3009-16"].rev, 1766260000001)
  assertTrue(next(db.personalReminders["3010-15"].overrides) == nil, "server tombstone cleared the older local bucket")
  assertTrue(db.personalReminders["9999-16"].overrides["cd:mine"] ~= nil, "local-only kept")
  assertEqual(#db.personalReminders["0-16"].custom, 1, "equal rev keeps local")
  -- local newer wins
  db.personalReminders["3009-16"].rev = 1766260009999
  db.personalReminders["3009-16"].overrides = { ["cd:keep"] = { muted = true } }
  assertEqual(PM.ReconcilePersonal(data, db).applied, 0)
  assertTrue(db.personalReminders["3009-16"].overrides["cd:keep"] ~= nil)
end)

test("personal: reconcile ignores junk keys/buckets and deep-copies what it takes", function()
  local db, data = personalFixture()
  local PM = Reminders.PlanMerge
  db.personalReminders = {}
  data.personal.buckets["bad"] = { rev = 9, overrides = {}, custom = {} }
  data.personal.buckets["12-x"] = { rev = 9, overrides = {}, custom = {} }
  data.personal.buckets["5-16"] = "junk"
  data.personal.buckets["6-16"] = { overrides = {}, custom = {} } -- no rev
  data.personal.buckets["7-16"] = { rev = "9", overrides = {}, custom = {} }
  data.personal.buckets["8-16"] = { rev = 9, overrides = "junk", custom = { "junk", { text = "ok" } } }
  assertEqual(PM.ReconcilePersonal(data, db).applied, 4)
  for _, k in ipairs({ "bad", "12-x", "5-16", "6-16", "7-16" }) do
    assertTrue(db.personalReminders[k] == nil, k)
  end
  assertEqual(type(db.personalReminders["8-16"].overrides), "table")
  assertEqual(#db.personalReminders["8-16"].custom, 1)
  data.personal.buckets["3009-16"].overrides["cd:c7k2m9"].offset = 99
  assertEqual(db.personalReminders["3009-16"].overrides["cd:c7k2m9"].offset, -2, "deep copy")
  assertTrue(db.personalReminders["3009-16"] ~= data.personal.buckets["3009-16"])
end)

test("personal: reconcile owner rule - adopt when empty, skip and leave DB alone on mismatch", function()
  local db, data = personalFixture()
  local PM = Reminders.PlanMerge
  db.personalRemindersOwner = nil
  db.personalReminders = {}
  assertEqual(PM.ReconcilePersonal(data, db).applied, 3)
  assertEqual(db.personalRemindersOwner, "f00dfacecafe")
  db.personalRemindersOwner = "someoneelse"
  db.personalReminders = {}
  local res = PM.ReconcilePersonal(data, db)
  assertEqual(res.applied, 0)
  assertEqual(res.skipped, "owner mismatch")
  assertTrue(next(db.personalReminders) == nil)
  assertEqual(db.personalRemindersOwner, "someoneelse")
end)

test("personal: reconcile without data.personal is a no-op", function()
  local db = personalFixture()
  local PM = Reminders.PlanMerge
  local rev = db.personalReminders["3009-16"].rev
  assertEqual(PM.ReconcilePersonal({}, db).applied, 0)
  assertEqual(PM.ReconcilePersonal(nil, db).applied, 0)
  assertEqual(PM.ReconcilePersonal({ personal = "x" }, db).applied, 0)
  assertEqual(db.personalReminders["3009-16"].rev, rev)
end)

test("personal: CompilePlan treats a tombstone bucket like no bucket", function()
  local PM = Reminders.PlanMerge
  local plan = { encounterId = 3010, difficultyId = 15, reminders = { { t = 5, text = "Soak", tag = "everyone" } } }
  local me = { name = "Me", nameRealm = "Me-Realm", key = "me-realm", classToken = "MAGE", classId = 8, specId = 62, role = "dps", range = "ranged", subgroup = 1 }
  local db = personalFixture()
  local withTomb = PM.CompilePlan(plan, nil, me, { db = db, bossKey = "3010-15" })
  local without = PM.CompilePlan(plan, nil, me, { db = {}, bossKey = "3010-15" })
  assertEqual(#withTomb, #without)
  assertEqual(withTomb[1].text, "Soak")
  assertEqual(PM.UntaggedKeyFor("3010-15", plan, db), nil)
  assertTrue(PM.GetPasteInfo("3010-15", db) == nil)
end)

test("personal: /tk personal summary shows cleared tombstones and counts", function()
  local db = personalFixture()
  local lines = Reminders.Personal.Summary(db)
  assertEqual(#lines, 4)
  assertTrue(string.find(lines[1], "untagged", 1, true) ~= nil)
  assertTrue(string.find(lines[2], "3 overrides, 0 added lines, 2 pasted lines", 1, true) ~= nil, lines[2])
  assertTrue(string.find(lines[3], "cleared", 1, true) ~= nil, lines[3])
  assertTrue(string.find(lines[4], "3 overrides, 1 added line", 1, true) ~= nil, lines[4])
end)

test("personal: generated fixture (real server PUT -> bundle -> formatDataLua) reconciles into an empty DB", function()
  local PM = Reminders.PlanMerge
  _G.RoomForty_Data = nil
  dofile("tools/addon/fixture_data.lua")
  local data = _G.RoomForty_Data
  assertTrue(type(data.personal) == "table", "fixture must carry the caller's personal section")
  assertTrue(type(data.personal.owner) == "string" and #data.personal.owner == 12, "owner is a 12-hex tag")
  local db = {}
  local res = PM.ReconcilePersonal(data, db)
  assertEqual(res.applied, 3)
  assertEqual(db.personalRemindersOwner, data.personal.owner)
  local b = db.personalReminders["3009-16"]
  assertEqual(b.rev, 1766260000001)
  assertEqual(b.overrides["cd:c7k2m9"].muted, true)
  assertEqual(b.overrides["cd:c7k2m9"].offset, -2)
  assertEqual(b.overrides["cd:cgone00"].countdown, 3)
  assertEqual(#b.custom, 2)
  assertEqual(b.custom[1].t, 45)
  local tomb = db.personalReminders["3010-15"]
  assertEqual(tomb.rev, 1766260000003)
  assertTrue(next(tomb.overrides) == nil and #tomb.custom == 0, "tombstone arrives empty")
  assertEqual(PM.ReconcilePersonal(data, db).applied, 0, "same revs: nothing to apply twice")
  _G.RoomForty_Data = nil
end)

test("/tk personal test cancel undoes only what the test changed, also after a reload", function()
  local realDB = _G.RoomFortyDB
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  local PM, Personal = Reminders.PlanMerge, Reminders.Personal
  local realMine = Personal.MyCooldowns
  Personal.MyCooldowns = function() return { { id = "cd:a", text = "A" }, { id = "cd:b", text = "B" } }, "3009-16" end
  local function overrides() return RF.Profile.GetDB().personalReminders["3009-16"].overrides end
  PM.SetOverride("3009-16", "cd:b", { offset = 5, text = "mine" })

  Personal.Run("test 3009 16")
  assertEqual(overrides()["cd:a"].muted, true)
  assertEqual(overrides()["cd:b"].offset, -2)
  Personal.Run("test 3009 16") -- twice in a row still undoes to the start
  Personal.Run("test cancel")
  assertEqual(overrides()["cd:a"], nil)
  assertEqual(overrides()["cd:b"].offset, 5, "your own edit comes back")
  assertEqual(overrides()["cd:b"].text, "mine")
  assertEqual(RF.Profile.GetDB().personalTest, nil)
  assertFalse(Personal.UndoTest())

  -- An edit made after the test wins over the undo.
  Personal.Run("test 3009 16")
  PM.SetOverride("3009-16", "cd:b", { offset = -7 })
  Personal.Run("test cancel")
  assertEqual(overrides()["cd:b"].offset, -7)
  Personal.MyCooldowns = realMine
  _G.RoomFortyDB = realDB
  RF.Profile.Init()
end)

-- ---- Reminder fixes: retimes, pasted twins, own lines beside pastes ----------

local function prePullData()
  return {
    plans = { {
      encounterId = 3420, difficultyId = 16, planRev = 5000,
      rows = { r1 = { name = "Aegispal", realm = "Area 52", key = "aegispal-area52", class = "PALADIN" } },
      cds = { c1 = { row = "r1", spellId = 31821, t = -10, note = "Pre cd" } },
      notes = { n1 = { who = "all", text = "Pre note", t = -10 } },
    } },
  }
end

test("Reminders: a retimed pre-pull line keeps its time on every branch, and crosses the pull", function()
  local PM, Engine = Reminders.PlanMerge, Reminders.Engine
  _G.RoomForty_Data = prePullData()
  local plan = _G.RoomForty_Data.plans[1]
  local pasted = { encounterId = 3420, difficultyId = 16, reminders = { { id = "paste-1", t = -10, pt = -10, prePull = true, text = "Pasted plan" } } }
  local function db(offset)
    return { personalReminders = { ["3420-16"] = {
      overrides = { ["cd:c1"] = { offset = offset }, ["note:n1"] = { offset = offset }, ["paste-1"] = { offset = offset }, mine = { offset = offset } },
      custom = { { id = "mine", kind = "reminder", source = "added", at = 1, baseRev = 0, t = -10, text = "Mine" } },
    } } }
  end
  for _, c in ipairs({ { -2, -12 }, { 3, -7 }, { 10, 0 }, { 14, 4 } }) do
    local offset, want = c[1], c[2]
    local found = {
      byId(PM.CompilePlan(plan, nil, TESTER, { db = db(offset) }), "cd:c1"),
      byId(PM.CompilePlan(plan, nil, TESTER, { db = db(offset) }), "note:n1"),
      byId(PM.CompilePlan(plan, nil, TESTER, { db = db(offset) }), "mine"),
      byId(PM.CompilePlan(pasted, nil, TESTER, { db = db(offset) }), "paste-1"),
    }
    for i = 1, 4 do -- not ipairs: a missing line must fail, not end the loop
      local rem = assert(found[i], "offset " .. offset .. ": line " .. i .. " missing")
      local where = rem.id .. " offset " .. offset
      assertEqual(rem.absT, want, where)
      assertEqual(rem.t, want, where)
      assertEqual(rem.pt, want, where)
      assertEqual(rem.prePull == true, want < 0, where .. " prePull")
      local rt = Engine.GetRuntime()
      rt.active, rt.pullCountdownEndAt = false, 110
      assertEqual(Engine.RemainingFor(rem, 95), want < 0 and (15 + want) or nil, where .. " countdown")
      rt.active, rt.startedAt = true, 200
      assertEqual(Engine.RemainingFor(rem, 200), want >= 0 and want or nil, where .. " pull")
      rt.active, rt.pullCountdownEndAt = false, 0
    end
  end
  _G.RoomForty_Data = nil
end)

test("Reminders: a line from 0:00 on still stops at 0, and a phase line at its phase start", function()
  local PM = Reminders.PlanMerge
  local timeline = { phases = { { n = 1, t = 0 }, { n = 2, t = 60 } } }
  local plan = guildPlan(5000, 5)
  plan.cds.c2 = { row = "r1", spellId = 642, ph = 2, pt = 5, timer = "phase" }
  local db = { personalReminders = { ["3420-16"] = { overrides = { ["cd:c1"] = { offset = -9 }, ["cd:c2"] = { offset = -9 } } } } }
  local mine = PM.CompilePlan(plan, timeline, TESTER, { db = db })
  local pull, phase = byId(mine, "cd:c1"), byId(mine, "cd:c2")
  assertEqual(pull.absT, 0)
  assertEqual(pull.prePull == true, false)
  assertEqual(phase.pt, 0)
  assertEqual(phase.t, 0)
  assertEqual(phase.absT, 60, "shown where the Engine plays it")
end)

test("Reminders: a phase this timeline doesn't have is placed at the plan's time, and fires on ph/pt", function()
  local PM = Reminders.PlanMerge
  local plan = guildPlan(5000, 20)
  plan.cds.c2 = { row = "r1", spellId = 633, t = 260, ph = 3, pt = 20, timer = "phase" }
  local timeline = { phases = { { n = 1, t = 0 }, { n = 2, t = 120 } } }
  for _, tl in ipairs({ timeline, false }) do
    local line = byId(PM.CompilePlan(plan, tl or nil, TESTER, { db = {} }), "cd:c2")
    assertEqual(line.absT, 260)
    assertEqual(line.ph, 3)
    assertEqual(line.pt, 20)
    assertEqual(line.t, 20)
  end
  local db = { personalReminders = { ["3420-16"] = { overrides = { ["cd:c2"] = { offset = -30 } } } } }
  local moved = byId(PM.CompilePlan(plan, timeline, TESTER, { db = db }), "cd:c2")
  assertEqual(moved.pt, 0)
  assertEqual(moved.absT, 240, "absT moves as far as pt")
end)

test("Reminders: moving, renaming or hiding a plan line never brings its pasted copy back", function()
  local PM = Reminders.PlanMerge
  local plan = guildPlan(5000, 20)
  local function play(override, pasted)
    local db = { personalReminders = { ["3420-16"] = {
      overrides = { ["cd:c1"] = override },
      custom = { { id = "paste:1:1", kind = "reminder", source = "paste", at = 1, baseRev = 0, t = 21, pt = 21, ph = 1, timer = "pull", spellId = 31821, text = pasted or "Aura Mastery", tag = "Aegispal" } },
    } } }
    return PM.CompilePlan(plan, nil, TESTER, { db = db })
  end
  for _, override in ipairs({ { offset = 2 }, { offset = -15 }, { text = "Other" }, { muted = true } }) do
    local mine = play(override)
    assertEqual(#mine, 1)
    assertEqual(mine[1].id, "cd:c1")
  end
  assertEqual(#play({ hidden = true }), 0)
  local respelled = play({ spellId = 642 }, "Worded differently")
  assertEqual(#respelled, 1, "the same spell before your change")
  assertEqual(respelled[1].id, "cd:c1")
end)

local function added(id, t, fields)
  local entry = { id = id, kind = "reminder", source = "added", at = 1, baseRev = 0, t = t, pt = t, ph = 1, timer = "pull", text = id }
  for k, v in pairs(fields or {}) do entry[k] = v end
  return entry
end

local function untaggedPaste()
  Reminders.PlanMerge.StorePaste({ encounterId = 0, difficultyId = 16, reminders = { { t = 5, pt = 5, text = "Untagged" } } }, 1, 0)
end

test("Reminders: hidden and muted on your own entries are honoured", function()
  local db = { personalReminders = { ["9999-16"] = { custom = { added("a", 5, { muted = true }), added("b", 6, { hidden = true }) } } } }
  local mine = Reminders.PlanMerge.CompilePlan(nil, nil, TESTER, { db = db, bossKey = "9999-16" })
  assertEqual(#mine, 1)
  assertEqual(mine[1].id, "a")
  assertEqual(mine[1].muted, true)
end)

test("Reminders: your own lines add to the untagged paste on a planless boss; a boss paste replaces it", function()
  local PM = Reminders.PlanMerge
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  _G.RoomForty_Data = nil
  untaggedPaste()
  _G.RoomFortyDB.personalReminders["9999-16"] = { custom = { added("own", 20) } }
  _G.RoomFortyDB.personalReminders["0-16"].overrides = { ["paste:1:1"] = { muted = true } }
  local rt = Reminders.Engine.GetRuntime()
  local function play(enc)
    Reminders.Engine.LoadBoss(enc, 16, TESTER, true)
    local out = {}
    for i = 1, #rt.reminders do out[i] = rt.reminders[i].text .. "@" .. (rt.reminders[i].bucketKey or "plan") end
    return table.concat(out, ",")
  end
  assertEqual(play(9999), "Untagged@0-16,own@9999-16")
  assertEqual(rt.reminders[1].muted, true, "its own bucket's override applies")
  assertEqual(rt.planSource, "paste")
  assertEqual(rt.pasteInfo.count, 1)
  assertEqual(play(8888), "Untagged@0-16")
  PM.StorePaste({ encounterId = 9999, difficultyId = 16, reminders = { { t = 30, pt = 30, text = "Tagged" } } }, 2, 0)
  assertEqual(play(9999), "own@9999-16,Tagged@9999-16")
  _G.RoomForty_Data = { plans = { guildPlan(5000) } }
  assertEqual(play(3420), "Aura Mastery@plan", "a boss with a plan ignores the untagged paste")
  assertEqual(rt.pasteInfo, nil)
  _G.RoomForty_Data = nil
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  Reminders.Engine.LoadDefaultPreview()
end)

test("Reminders: /tk boss lists a planless boss holding your own lines, not a cleared one", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  _G.RoomForty_Data = nil
  untaggedPaste()
  local all = _G.RoomFortyDB.personalReminders
  all["7000-16"] = { custom = { added("a", 5) } }
  all["7001-15"] = { custom = { added("b", 5, { hidden = true }) } }
  all["7002-16"] = { rev = 9, overrides = {}, custom = {} }
  all["7003-16"] = { overrides = { ["cd:x"] = { muted = true } } }
  local keys = {}
  for i, b in ipairs(Reminders.Engine.ListAvailableBosses()) do
    keys[i] = b.key
    assertEqual(b.ownLinesOnly, true)
  end
  assertEqual(table.concat(keys, ","), "7000-16,7001-15")
  Reminders.Engine.LoadDefaultPreview()
  assertEqual(#Reminders.Engine.GetRuntime().reminders, 2, "its line and the untagged paste")
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  Reminders.Engine.LoadDefaultPreview()
end)

test("Reminders: a renamed text-only plan note keeps its pasted copy quiet", function()
  local PM = Reminders.PlanMerge
  local plan = { encounterId = 3420, difficultyId = 16, planRev = 1, rows = {}, cds = {}, notes = { n1 = { who = "all", text = "Stack", t = 20 } } }
  local db = { personalReminders = { ["3420-16"] = {
    overrides = { ["note:n1"] = { text = "Soak left" } },
    custom = { added("paste:1:1", 20, { source = "paste", tag = "everyone", text = "Stack" }) },
  } } }
  local mine = PM.CompilePlan(plan, nil, TESTER, { db = db })
  assertEqual(#mine, 1)
  assertEqual(mine[1].text, "Soak left")
end)

test("Reminders: a plan line moved onto its pasted copy cues once, unless it is hidden", function()
  local PM = Reminders.PlanMerge
  local function play(override)
    local db = { personalReminders = { ["3420-16"] = {
      overrides = { ["cd:c1"] = override },
      custom = { added("paste:1:1", 25, { source = "paste", tag = "Aegispal", spellId = 31821, text = "Aura Mastery" }) },
    } } }
    local out = {}
    for i, rem in ipairs(PM.CompilePlan(guildPlan(5000, 20), nil, TESTER, { db = db })) do out[i] = rem.id end
    return table.concat(out, ",")
  end
  assertEqual(play(nil), "cd:c1,paste:1:1", "5 s apart: two presses")
  assertEqual(play({ offset = 5 }), "cd:c1")
  assertEqual(play({ offset = 5, hidden = true }), "paste:1:1", "a hidden line plays nothing")
end)

test("Reminders: only pasted lines of the untagged bucket reach another boss", function()
  local PM = Reminders.PlanMerge
  local db = { personalReminders = { ["0-16"] = { custom = {
    added("paste:1:1", 5, { source = "paste" }), added("untaggedOwn", 6),
  } } } }
  local function ids(key)
    local out = {}
    for i, rem in ipairs(PM.CompilePlan(nil, nil, TESTER, { db = db, bossKey = key })) do out[i] = rem.id end
    return table.concat(out, ",")
  end
  assertEqual(ids("9999-16"), "paste:1:1")
  assertEqual(ids("0-16"), "paste:1:1,untaggedOwn")
end)

test("Reminders: /tk boss puts bosses with only your own lines after the planned ones", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  -- Last week's plan, so only the own-lines rule separates the two.
  local plan = guildPlan(5000)
  plan.week = "2000-01-04"
  _G.RoomForty_Data = { week = "2099-01-06", plans = { plan } }
  _G.RoomFortyDB.personalReminders = { ["1000-16"] = { custom = { added("a", 5) } } }
  local list = Reminders.Engine.ListAvailableBosses()
  assertEqual(list[1].key, "3420-16")
  assertEqual(list[2].key, "1000-16")
  _G.RoomForty_Data = nil
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  Reminders.Engine.LoadDefaultPreview()
end)

test("personal: what was saved for flex Mythic (233) moves to Mythic once", function()
  local saved = _G.RoomFortyDB
  local mine, other, stale = { rev = 7 }, { rev = 2 }, { rev = 3 }
  _G.RoomFortyDB = {
    personalReminders = { ["3513-233"] = mine, ["3010-233"] = stale, ["3010-16"] = other },
    bossStats = {
      ["3513-233"] = { kills = 1, wipes = 2 },
      ["3010-233"] = { kills = 2, wipes = 3, best = 200, bestAt = 5, firstKillAt = 4, lastAt = 9 },
      ["3010-16"] = { kills = 1, wipes = 1, best = 300, bestAt = 8, firstKillAt = 6, lastAt = 8 },
    },
  }
  RF.Profile.Init()
  local db = RF.Profile.GetDB()
  assertEqual(db.personalReminders["3513-16"], mine)
  assertEqual(db.personalReminders["3513-233"], nil)
  assertEqual(db.personalReminders["3010-16"], other, "never over what is there")
  assertEqual(db.personalReminders["3010-233"], stale)
  assertEqual(db.personalReminders["3513-16"].rev, 1, "a server copy of 16 beats it")
  assertEqual(db.bossStats["3513-16"].wipes, 2)
  local s = db.bossStats["3010-16"]
  assertEqual(db.bossStats["3010-233"], nil)
  assertEqual(table.concat({ s.kills, s.wipes, s.best, s.bestAt, s.firstKillAt, s.lastAt }, " "), "3 4 200 5 4 9")
  _G.RoomFortyDB = saved
  RF.Profile.Init()
end)

test("personal: the server's 233 buckets only fill a gap in Mythic", function()
  local function bucket(rev, text)
    return { rev = rev, overrides = { ["cd:a"] = { text = text } }, custom = {} }
  end
  local db = { personalReminders = { ["2-16"] = bucket(5, "here"), ["3-16"] = bucket(1, "moved") } }
  local data = { personal = { owner = "f00dfacecafe", buckets = {
    ["1-233"] = bucket(900, "old"), ["2-233"] = bucket(900, "old"),
    ["6-233"] = {}, ["5-233"] = "broken",
    ["3-233"] = bucket(900, "old"), ["3-16"] = bucket(10, "server"),
    ["4-233"] = bucket(900, "old"), ["4-16"] = bucket(10, "server"),
  } } }
  Reminders.PlanMerge.ReconcilePersonal(data, db)
  local function text(key) return db.personalReminders[key].overrides["cd:a"].text end
  assertEqual(text("1-16"), "old")
  assertEqual(db.personalReminders["1-16"].rev, 1)
  assertEqual(text("2-16"), "here")
  assertEqual(text("3-16"), "server")
  assertEqual(text("4-16"), "server")
  for i = 1, 4 do assertEqual(db.personalReminders[i .. "-233"], nil) end
end)
