-- How a plan line looks and sounds.
local t = ...
local assertEqual, assertTrue, assertFalse, test = t.assertEqual, t.assertTrue, t.assertFalse, t.test
local RF, Reminders, TESTER, guildPlan, byId, near = t.RF, t.Reminders, t.TESTER, t.guildPlan, t.byId, t.near

-- ---- 6.7: how a plan line looks and sounds -----------------------------------

local function withSpellsAndItems(itemName, fn)
  local realSpell, realItem = _G.C_Spell, _G.C_Item
  _G.C_Spell = { GetSpellName = function(id) return ({ [6262] = "Healthstone use", [642] = "Divine Shield", [31821] = "Aura Mastery" })[id] end,
    GetSpellTexture = function(id) return "tex" .. id end }
  _G.C_Item = { GetItemNameByID = function() return itemName end, RequestLoadItemDataByID = function() end,
    GetItemIconByID = function(id) return "itex" .. id end }
  Reminders.PlanMerge.awaitedItems = {}
  local ok, err = pcall(fn)
  _G.C_Spell, _G.C_Item = realSpell, realItem
  Reminders.PlanMerge.awaitedItems = {}
  if not ok then error(err, 0) end
end

local function compileAll(plan, db)
  local _, all = Reminders.PlanMerge.CompilePlan(plan, nil, TESTER, { db = db or {}, includeShared = true })
  return all
end

local LOOK = { "displayType", "colors", "duration", "ttsDisabled", "ttsText", "ttsTimer", "soundName", "glowUnits", "countdown" }

local function sameLook(line, want, label)
  for _, field in ipairs(LOOK) do
    local a, b = line[field], want[field]
    if type(b) == "table" then
      assertEqual(table.concat(a or {}, " "), table.concat(b, " "), label .. " " .. field)
    else
      assertEqual(a, b, label .. " " .. field)
    end
  end
end

test("6.7: every look field of a synced plan line plays", function()
  _G.RoomForty_Data = nil
  dofile("tools/addon/fixture_data.lua")
  local plan, _, timeline = Reminders.PlanMerge.SelectActivePlan(3420, 16, nil, {}, 1797422400)
  local mine = Reminders.PlanMerge.CompilePlan(plan, timeline, TESTER, { db = {} })
  local cd, note = byId(mine, "cd:cfull001"), byId(mine, "note:nfull001")
  sameLook(cd, { displayType = "bar", colors = { 0.5, 0.25, 1, 1 }, duration = 12, ttsDisabled = false, ttsText = "aura",
    ttsTimer = 1.5, soundName = "Raid Warning", glowUnits = { "Mate", "Bob-Area52" }, countdown = 3 }, "cooldown")
  sameLook(note, { displayType = "circle", colors = { 1, 0.5, 0, 1 }, duration = 6, ttsDisabled = true, ttsText = "stack up",
    ttsTimer = 2, soundName = "Ready Check", glowUnits = { "Mate" }, countdown = 0 }, "note")
  assertEqual(cd.text, "Aura now")
  assertEqual(note.spellId, 642)
  local item = byId(mine, "cd:citem001")
  assertEqual(item.itemId, 5512)
  assertEqual(item.spellId, nil)
  assertEqual(item.pressId, 6262)
  _G.RoomForty_Data = nil
end)

test("6.7: an item line has the item's icon and name, and its use spell's name until the item loads", function()
  local plan = guildPlan(5000)
  plan.cds = { c1 = { row = "r1", spellId = 6262, itemId = 5512, t = 20 } }
  plan.notes = { n1 = { who = "all", t = 30, text = "Stones", itemId = 5512 } }
  withSpellsAndItems(nil, function()
    local all = compileAll(plan)
    local line = byId(all, "cd:c1")
    assertEqual(line.text, "Healthstone use")
    assertEqual(line.autoText, true)
    assertEqual(line.itemId, 5512)
    assertEqual(line.spellId, nil)
    assertEqual(RF.Theme.ResolveReminderIcon(line.spellId, line.text, line.itemId), "itex5512")
    assertEqual(byId(all, "note:n1").itemId, 5512)
    assertEqual(Reminders.PlanMerge.awaitedItems[5512], true, "asked for, so the window can redraw")
  end)
  withSpellsAndItems("Healthstone", function()
    assertEqual(byId(compileAll(plan), "cd:c1").text, "Healthstone")
  end)
  -- A note with both has the spell, as a raider's own line does.
  plan.notes.n1.spellId = 642
  local note = byId(compileAll(plan), "note:n1")
  assertEqual(note.spellId, 642)
  assertEqual(note.itemId, nil)
end)

test("6.7: showSpellId changes the icon and name, not a line's own text", function()
  local plan = guildPlan(5000)
  plan.cds = {
    c1 = { row = "r1", spellId = 31821, showSpellId = 642, t = 20 },
    c2 = { row = "r1", spellId = 6262, itemId = 5512, showSpellId = 642, t = 40, note = "Stone now" },
  }
  withSpellsAndItems("Healthstone", function()
    local all = compileAll(plan)
    local a, b = byId(all, "cd:c1"), byId(all, "cd:c2")
    assertEqual(a.spellId, 642)
    assertEqual(a.text, "Divine Shield")
    assertEqual(a.pressId, 31821)
    assertEqual(b.spellId, 642)
    assertEqual(b.itemId, nil)
    assertEqual(b.text, "Stone now")
    assertEqual(b.autoText, nil)
  end)
end)

test("6.7: junk in a pushed plan line is dropped, the line still plays", function()
  local junk = { displayType = "Bar", colors = "red", duration = 999, ttsDisabled = "true", ttsText = 5, ttsTimer = -1,
    soundName = {}, glowUnits = 3, countdown = "3", itemId = "stone", showSpellId = 1.5 }
  local plan = guildPlan(5000)
  local cd, note = { row = "r1", spellId = 31821, t = 20 }, { who = "all", t = 30, text = "Go", spellId = -1 }
  for k, v in pairs(junk) do cd[k], note[k] = v, v end
  note.spellId, note.itemId = -1, {}
  plan.cds, plan.notes = { c1 = cd }, { n1 = note }
  local all = compileAll(plan)
  for _, id in ipairs({ "cd:c1", "note:n1" }) do
    local line = byId(all, id)
    sameLook(line, { ttsDisabled = false }, id)
    assertEqual(line.itemId, nil, id)
  end
  assertEqual(byId(all, "cd:c1").spellId, 31821)
  assertEqual(byId(all, "note:n1").spellId, nil)
  -- Out of range or not a number, one at a time against a good neighbor.
  plan.cds.c1 = { row = "r1", spellId = 31821, t = 20, duration = 0, ttsTimer = 31, countdown = 11, ttsText = "", soundName = "",
    glowUnits = { 4, "" }, colors = { "a", "b", "c" } }
  sameLook(byId(compileAll(plan), "cd:c1"), { ttsDisabled = false }, "ranges")
end)

test("6.7: spoken words and sound names over the server's limits are dropped, counted in characters", function()
  local f = assert(io.open("tools/addon/plan-look-contract.json"))
  local contract = f:read("*a")
  f:close()
  local maxText = tonumber(string.match(contract, '"ttsText": (%d+)'))
  local maxSound = tonumber(string.match(contract, '"soundName": (%d+)'))
  local plan = guildPlan(5000)
  local function look(ttsText, soundName)
    plan.cds.c1.ttsText, plan.cds.c1.soundName = ttsText, soundName
    local line = byId(compileAll(plan), "cd:c1")
    return line.ttsText, line.soundName
  end
  local text, sound = string.rep("ü", maxText), string.rep("é", maxSound)
  local gotText, gotSound = look(text, sound)
  assertEqual(gotText, text)
  assertEqual(gotSound, sound)
  gotText, gotSound = look(text .. "a", sound .. "a")
  assertEqual(gotText, nil)
  assertEqual(gotSound, nil)
  gotText, gotSound = look("two\nlines", "a\tb")
  assertEqual(gotText, nil)
  assertEqual(gotSound, nil)
end)

test("6.7: a line shown as another spell or an item recharges as the spell that is pressed", function()
  local plan = guildPlan(5000)
  plan.cds = {
    c1 = { row = "r1", spellId = 31821, showSpellId = 642, t = 20, timer = "pull" },
    c2 = { row = "r1", spellId = 31821, itemId = 5512, t = 100, timer = "pull" },
    c3 = { row = "r1", spellId = 642, t = 101, timer = "pull" },
  }
  local timeline = { duration = 330, phases = { { n = 1, t = 0, label = "P1" } } }
  local model = Reminders.TimelineModel.Build(plan, timeline, TESTER, { db = {} })
  local out = Reminders.TimelineCanvas.Cooldowns(model.mine, TESTER.key)
  local a, b, c = out[byId(model.mine, "cd:c1")], out[byId(model.mine, "cd:c2")], out[byId(model.mine, "cd:c3")]
  near(a.readyAt, 20 + Reminders.SpellCooldowns[31821].cd)
  assertTrue(a.spentTooSoon)
  assertTrue(b.onCooldown, "both press the same spell")
  assertFalse(c.onCooldown == true, "the spell that is only shown was not pressed")

  -- You made the second one something else: that is what you press then.
  local function edited(override)
    local mine = Reminders.TimelineModel.Build(plan, timeline, TESTER,
      { db = { personalReminders = { ["3420-16"] = { overrides = { ["cd:c2"] = override } } } } }).mine
    local cds = Reminders.TimelineCanvas.Cooldowns(mine, TESTER.key)
    return cds[byId(mine, "cd:c1")], cds[byId(mine, "cd:c2")]
  end
  plan.cds.c2, plan.cds.c3 = { row = "r1", spellId = 31821, t = 60, timer = "pull" }, nil
  a, b = edited({})
  assertTrue(a.spentTooSoon and b.onCooldown)
  a, b = edited({ spellId = 642 })
  assertFalse(a.spentTooSoon == true)
  assertFalse(b.onCooldown == true)
  near(b.readyAt, 60 + Reminders.SpellCooldowns[642].cd)
  a, b = edited({ itemId = 5512 })
  assertFalse(a.spentTooSoon == true)
  assertEqual(b, nil, "an item's recharge isn't known")
end)

test("6.7: a plan with no look fields compiles as before", function()
  local plan = guildPlan(5000)
  plan.cds.c2 = { row = "r1", spellId = 642, t = 30, dur = 9 }
  local all = compileAll(plan)
  local a = byId(all, "cd:c1")
  sameLook(a, { ttsDisabled = false }, "plain")
  assertEqual(a.text, "Aura Mastery")
  assertEqual(a.spellId, 31821)
  assertEqual(a.itemId, nil)
  assertEqual(a.base.ttsDisabled, false)
  assertEqual(byId(all, "cd:c2").duration, 9, "the old name still reads")
end)

test("6.7: a pasted copy of an item line does not cue twice", function()
  local plan = guildPlan(5000)
  plan.cds = { c1 = { row = "r1", spellId = 6262, itemId = 5512, t = 20 } }
  local function count(override, t, spellId)
    local db = { personalReminders = { ["3420-16"] = {
      overrides = { ["cd:c1"] = override },
      custom = { { id = "paste:1:1", kind = "reminder", source = "paste", at = 1, baseRev = 0, t = t or 20, pt = t or 20, ph = 1,
        timer = "pull", spellId = spellId or 6262, text = "Stone", tag = "Aegispal" } },
    } } }
    return #Reminders.PlanMerge.CompilePlan(plan, nil, TESTER, { db = db })
  end
  withSpellsAndItems("Healthstone", function()
    assertEqual(count(nil), 1)
    assertEqual(count({ offset = 20 }, 40), 1, "moved onto the copy")
    assertEqual(count({ offset = 20 }), 1, "moved away from the copy")
    assertEqual(count({ hidden = true }), 0, "hidden")
    assertEqual(count(nil, 20, 642), 2, "another spell is another line")
    -- Shown as another spell, what you press is still a repeat.
    plan.cds.c1 = { row = "r1", spellId = 6262, showSpellId = 642, t = 20 }
    assertEqual(count(nil), 1)
    assertEqual(count(nil, 20, 642), 1)
  end)
end)

test("6.7: a push leaves out what no addon reads and keeps the active plan", function()
  local plan = guildPlan(5000)
  plan.abilities, plan.updatedAt, plan.timelinePullId = { [444001] = { kind = "raid" } }, 123, "pull-1"
  plan.rows.r1.order = 1
  plan.cds.c1.anchor = { spellId = 444001, n = 1 }
  plan.cds.c1.colors = { 1, 0, 0, 1 }
  local realSend, realOfficer, sent = RF.Comms.Send, RF.IsOfficer, nil
  RF.Comms.Send = function(_, payload) sent = payload return 1, 1, 10 end
  RF.IsOfficer = function() return true end
  local ok = Reminders.LivePush.PushPlan(plan, true)
  RF.Comms.Send, RF.IsOfficer = realSend, realOfficer
  assertTrue(ok)
  assertEqual(sent.abilities, nil)
  assertEqual(sent.updatedAt, nil)
  assertEqual(sent.timelinePullId, nil)
  assertEqual(sent.rows.r1.order, nil)
  assertEqual(sent.cds.c1.anchor, nil)
  assertEqual(sent.cds.c1.note, "Aura Mastery")
  assertEqual(sent.cds.c1.colors[1], 1)
  assertEqual(sent.rows.r1.name, "Aegispal")
  assertEqual(sent.planRev, 5000)
  assertEqual(plan.abilities[444001].kind, "raid")
  assertEqual(plan.updatedAt, 123)
  assertEqual(plan.timelinePullId, "pull-1")
  assertEqual(plan.rows.r1.order, 1)
  assertEqual(plan.cds.c1.anchor.n, 1)
end)

test("6.7: a sound is found by its name without color codes", function()
  local realStub = _G.LibStub
  local names, lists = { "|cFF4BAAC8Clear|r", "Bell" }, 0
  local lsm = {
    List = function() lists = lists + 1 return names end,
    Fetch = function(_, _, name)
      for _, known in ipairs(names) do
        if known == name then return "Interface\\" .. name end
      end
    end,
  }
  _G.LibStub = function() return lsm end
  local ok, err = pcall(function()
    local clear = "Interface\\|cFF4BAAC8Clear|r"
    assertEqual(RF.Theme.FetchSound("Clear"), clear)
    assertEqual(RF.Theme.FetchSound("|cff000000CLEAR|r"), clear)
    assertEqual(RF.Theme.FetchSound("bell"), "Interface\\Bell")
    assertEqual(RF.Theme.FetchSound("Bell"), "Interface\\Bell")
    assertEqual(lists, 1, "the lookup is built once")
    assertEqual(RF.Theme.FetchSound("Horn"), nil)
    assertEqual(lists, 2, "a miss only looks whether the list grew")
    -- A countdown asks for its clip on every frame, also when nobody has that clip.
    local gsub, cleaned = string.gsub, 0
    string.gsub = function(...) cleaned = cleaned + 1 return gsub(...) end
    local asked = pcall(function()
      for _ = 1, 50 do RF.Theme.FetchSound("Horn") end
    end)
    string.gsub = gsub
    assertTrue(asked)
    assertEqual(cleaned, 0, "a name is cleaned once, not on every ask")
    names[#names + 1] = "|cff112233Horn|r" -- another addon registers later
    assertEqual(RF.Theme.FetchSound("Horn"), "Interface\\|cff112233Horn|r")
  end)
  _G.LibStub = realStub
  if not ok then error(err, 0) end
end)
