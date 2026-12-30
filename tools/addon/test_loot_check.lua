-- 6.2 loot: tests for the version check's loot column (ReadyCheck.lua) and the
-- loot leader's ready check (RoomForty_Loot/Check.lua). Loaded by test_lua.lua.
local t = ...
local test, assertEqual, assertTrue, assertFalse = t.test, t.assertEqual, t.assertTrue, t.assertFalse
local W = t.world

local FILES = { "RoomForty/ReadyCheck.lua", "RoomForty_Loot/Check.lua" }

local function said(c)
  local n, text = 0, nil
  for _, line in ipairs(c.chat) do
    if string.find(line, "must press Pass themselves", 1, true) then n, text = n + 1, line end
  end
  return n, text
end

local function raid()
  local w
  local world, lead, new, raider, officer = W.raid(function(env)
    env.GetRaidRosterInfo = function(i)
      local name = w and w.group[i]
      if name then return name, 0, 1, 90, "Mage", "MAGE", nil, not w.offline[name] end
    end
  end, FILES)
  w = world
  for _, c in ipairs(w.clients) do
    c.RF.ReadyCheck.RegisterHandlers()
    if c.env.RoomForty_Data then c.env.RoomForty_Data.bundleHash = "abcd1234" end
  end
  lead.RF.Profile.SetOverride("loot.run", true)
  return w, lead, new, raider, officer
end

local function readyCheck(w, seconds)
  for _, c in ipairs(w.clients) do c.RF.FireCallback("READY_CHECK_STARTED") end
  W.advance(w, seconds or 7)
end

local function sentCount(w, kind)
  local n = 0
  for _, msg in ipairs(w.log) do
    if string.find(msg.wire, "|" .. kind .. "|", 1, true) then n = n + 1 end
  end
  return n
end

test("6.2 check: the version check says who has loot on, off, without guild data or not loaded", function()
  local w, lead, new, raider, officer = raid()
  new.RF.SetModuleEnabled("Loot", false)
  raider.env.RoomForty_Data = {}
  officer.RF.Modules.Loot = nil
  w.group[#w.group + 1] = "Silent"
  w.group[#w.group + 1] = "Gone"
  w.offline.Gone = true
  lead.RF.ReadyCheck.RunVersionCheck(true)
  W.deliver(w)
  local RC = lead.RF.ReadyCheck
  RC.HandleVersionResponse({ ver = "0.2.5" }, "Older-Testrealm")
  local cells = {}
  for _, r in ipairs((RC.BuildVersionMatrixRows(RC.GetVersionResponses(), RC.CollectCurrentRoster(), {}))) do
    cells[r.name] = r.loot.text
  end
  assertEqual(cells.Oldlead, "Yes")
  assertEqual(cells.Newlead, "No, loot council is off")
  assertEqual(cells.Raider, "No, never synced")
  assertEqual(cells.Officer, "No, loot isn't loaded")
  assertEqual(cells.Older, "No, addon too old")
  assertEqual(cells.Silent, "No")
  assertEqual(cells.Gone, "—")
end)

test("6.9 check: in a fight nothing is asked, then or later, and the answers so far stay", function()
  local w, lead = raid()
  local RC = lead.RF.ReadyCheck
  RC.RunVersionCheck(true)
  W.deliver(w)
  local id = RC.GetActiveVersionReqId()
  w.log = {}
  lead.RF.Comms.SetInEncounter(true)
  RC.RunVersionCheck(true)
  RC.OnPageOpened()
  assertEqual(lead.RF.Comms.GetQueueLength(), 0)
  assertEqual(RC.GetActiveVersionReqId(), id)
  local view = RC.DescribeCheck()
  assertTrue(view.warn and view.rest == "In a fight the game doesn't let addons ask. This is from just now.", view.rest)
  assertEqual(#view.rows, #w.group)
  assertTrue(view.rows[1].responded and view.rows[#view.rows].responded)
  lead.RF.Comms.SetInEncounter(false)
  W.advance(w, 30)
  assertEqual(sentCount(w, "VER_REQ"), 0)
end)

test("6.9 check: once the fight is over the page no longer says that one is on (#376 A2)", function()
  local w, lead = raid()
  local RC = lead.RF.ReadyCheck
  RC.RunVersionCheck(true)
  W.deliver(w)
  W.advance(w, 7)
  lead.RF.Comms.SetInEncounter(true)
  RC.RunVersionCheck(true)
  assertTrue(RC.DescribeCheck().warn)
  -- The page stayed open: it says from when its answers are.
  local drawn = 0
  lead.RF.RegisterCallback("VERSION_CHECK_CHANGED", {}, function() drawn = drawn + 1 end)
  lead.RF.FireCallback("ENCOUNTER_ENDED", {})
  lead.RF.Comms.SetInEncounter(false)
  W.advance(w, 2)
  assertEqual(drawn, 1)
  local view = RC.DescribeCheck()
  assertFalse(view.warn)
  assertEqual(view.rest, "The fight is over, so you can check again. This is from just now.")
  -- Coming back to it within 30 seconds of the question: the answers are fresh.
  RC.OnPageOpened()
  assertEqual(RC.DescribeCheck().good, "Everyone is ready.")
end)

test("6.9 check: a question held back until after a fight counts from when it went out (#376 A2)", function()
  local w, lead = raid()
  local RC = lead.RF.ReadyCheck
  local throttled = true
  local send = lead.env.C_ChatInfo.SendAddonMessage
  lead.env.C_ChatInfo.SendAddonMessage = function(...) return throttled and 3 or send(...) end
  RC.RunVersionCheck(true)
  lead.RF.Comms.SetInEncounter(true)
  RC.RunVersionCheck(true)
  W.advance(w, 240)
  assertTrue(RC.DescribeCheck().warn)
  throttled = false
  lead.RF.Comms.SetInEncounter(false)
  W.advance(w, 9)
  local view = RC.DescribeCheck()
  assertFalse(view.warn)
  assertEqual(view.good, "Everyone is ready.", view.rest)
  w.log = {}
  RC.OnPageOpened()
  assertEqual(sentCount(w, "VER_REQ"), 0, "it was asked a moment ago")
end)

test("6.9 check: my own row is from now, also when the raid isn't asked again (#376 A3)", function()
  local w, lead = raid()
  local RC = lead.RF.ReadyCheck
  lead.RF.SetModuleEnabled("Loot", false)
  RC.OnPageOpened()
  W.deliver(w)
  local function mine()
    for _, r in ipairs(RC.DescribeCheck().rows) do
      if r.name == "Oldlead" then return r.loot.text end
    end
  end
  assertEqual(mine(), "No, loot council is off")
  lead.RF.SetModuleEnabled("Loot", true)
  w.log = {}
  RC.OnPageOpened()
  assertEqual(sentCount(w, "VER_REQ"), 0)
  assertEqual(mine(), "Yes")
end)

test("6.9 check: the page counts who is ready once the raid had time to answer", function()
  local w, lead, new = raid()
  local RC = lead.RF.ReadyCheck
  w.group[#w.group + 1] = "Silent"
  new.RF.SetModuleEnabled("Loot", false)
  RC.OnPageOpened()
  W.deliver(w)
  local view = RC.DescribeCheck()
  assertEqual(view.rest, string.format("Asking. %d of %d have answered.", #w.group - 1, #w.group))
  local waiting = nil
  for _, r in ipairs(view.rows) do
    if r.name == "Silent" then waiting = r.rfText .. r.loot.text end
  end
  assertEqual(waiting, "Waiting—")
  W.advance(w, 7)
  view = RC.DescribeCheck()
  assertEqual(view.good, string.format("%d of %d are ready.", #w.group - 2, #w.group))
  assertEqual(view.rest, "2 need something.")
  w.offline.Silent = true
  assertEqual(RC.DescribeCheck().rest, "1 needs something, 1 is offline.")
  new.RF.SetModuleEnabled("Loot", true)
  table.remove(w.group)
  RC.RunVersionCheck(true)
  W.deliver(w)
  view = RC.DescribeCheck()
  assertEqual(view.good .. view.rest, "Everyone is ready.", "nobody is silent, so there is nothing to wait for")
end)

test("6.9 check: coming back to the page soon doesn't ask the raid again", function()
  local w, lead = raid()
  local RC = lead.RF.ReadyCheck
  w.log = {}
  RC.OnPageOpened()
  RC.OnPageOpened()
  assertEqual(sentCount(w, "VER_REQ"), 1)
  W.advance(w, 31)
  RC.OnPageOpened()
  assertEqual(sentCount(w, "VER_REQ"), 2)
  RC.RunVersionCheck(true) -- Check again always asks
  assertEqual(sentCount(w, "VER_REQ"), 3)
end)

test("6.9 check: a question the game holds back says so, and counts from when it is out", function()
  local w, lead = raid()
  local RC = lead.RF.ReadyCheck
  w.group[#w.group + 1] = "Silent"
  local throttled = true
  local send = lead.env.C_ChatInfo.SendAddonMessage
  lead.env.C_ChatInfo.SendAddonMessage = function(...) return throttled and 3 or send(...) end
  RC.RunVersionCheck(true)
  W.advance(w, 13)
  assertTrue(string.find(RC.DescribeCheck().rest, "holding our question back", 1, true) ~= nil)
  throttled = false
  W.advance(w, 3)
  assertTrue(string.find(RC.DescribeCheck().rest, "Asking.", 1, true) ~= nil, RC.DescribeCheck().rest)
  W.advance(w, 7)
  assertEqual(RC.DescribeCheck().rest, "1 needs something.")
end)

test("6.2 check: at a ready check the loot leader hears who can't pass, nobody else does", function()
  local w, lead, new, raider, officer = raid()
  raider.RF.SetModuleEnabled("Loot", false)
  w.group[#w.group + 1] = "Silent"
  w.group[#w.group + 1] = "Gone"
  w.offline.Gone = true
  readyCheck(w)
  local n, text = said(lead)
  assertEqual(n, 1)
  assertTrue(string.find(text, "loot off: Raider · no answer: Silent. /tk ver", 1, true) ~= nil, text)
  assertEqual(said(new) + said(raider) + said(officer), 0)
  assertEqual(sentCount(w, "VER_REQ"), 1)
end)

test("6.2 check: says nothing when all is well, and the same names once in half an hour", function()
  local w, lead, _, raider = raid()
  readyCheck(w)
  assertEqual(said(lead), 0)
  raider.RF.SetModuleEnabled("Loot", false)
  readyCheck(w)
  readyCheck(w)
  assertEqual(said(lead), 1)
  w.time = w.time + 1800
  readyCheck(w)
  assertEqual(said(lead), 2)
end)

test("6.2 check: a pug is asked nothing", function()
  local w = raid()
  w.strangers = { Newlead = true, Raider = true, Officer = true }
  w.log = {}
  readyCheck(w)
  assertEqual(sentCount(w, "VER_REQ"), 0)
end)

test("6.2 check: nothing is asked in LFR, also when most of it is the guild (#375 A4)", function()
  local w, lead = raid()
  lead.env.LE_PARTY_CATEGORY_INSTANCE = 2
  w.log = {}
  readyCheck(w)
  assertEqual(sentCount(w, "VER_REQ"), 0)
end)

test("6.2 check: the loot leader hears that RCLootCouncil is still on (#375 A3)", function()
  local w, lead, new = raid()
  local loaded = true
  local function addons(name) return loaded and name == "RCLootCouncil" end
  lead.env.C_AddOns, new.env.C_AddOns = { IsAddOnLoaded = addons }, { IsAddOnLoaded = addons }
  local function warned(c)
    local n = 0
    for _, line in ipairs(c.chat) do
      if string.find(line, "RCLootCouncil is on too", 1, true) then n = n + 1 end
    end
    return n
  end
  readyCheck(w)
  assertEqual(warned(lead), 1)
  assertEqual(warned(new), 0, "it does no harm on a raider")
  loaded = false
  readyCheck(w)
  assertEqual(warned(lead), 1)
end)

test("6.2 check: with loot off, or for a leader who doesn't run it, nothing is asked", function()
  local w, lead = raid()
  lead.RF.Profile.SetOverride("loot.run", false)
  readyCheck(w)
  lead.RF.Profile.SetOverride("loot.run", true)
  lead.RF.SetModuleEnabled("Loot", false)
  w.log = {}
  readyCheck(w)
  assertEqual(sentCount(w, "VER_REQ"), 0)
  assertEqual(said(lead), 0)
end)

test("6.2 check: a pull before the answers are in, or another check, reports nobody", function()
  local w, lead = raid()
  w.group[#w.group + 1] = "Silent"
  readyCheck(w, 2)
  lead.RF.Comms.SetInEncounter(true)
  W.advance(w, 10)
  assertEqual(said(lead), 0)
  lead.RF.Comms.SetInEncounter(false)
  readyCheck(w, 5)
  lead.RF.ReadyCheck.RunVersionCheck(true)
  W.advance(w, 5)
  assertEqual(said(lead), 0)
  readyCheck(w) -- and the next one works again
  assertEqual(said(lead), 1)
end)

test("6.2 check: the question goes out ahead of a plan, and a pull timer ahead of both", function()
  local w, lead = raid()
  lead.budget = 0
  w.log = {}
  lead.RF.Comms.Send("PLAN_PUSH", { text = string.rep("abcdefgh", 200) })
  lead.RF.ReadyCheck.RunVersionCheck(true)
  lead.RF.Comms.Send("PULL", { s = 10 })
  lead.budget = 100
  lead.RF.Comms.FlushQueue()
  assertTrue(string.find(w.log[1].wire, "|PULL|", 1, true) ~= nil, w.log[1].wire)
  assertTrue(string.find(w.log[2].wire, "|VER_REQ|", 1, true) ~= nil, w.log[2].wire)
  assertTrue(string.find(w.log[#w.log].wire, "|PLAN_PUSH|", 1, true) ~= nil)
end)

test("6.2 check: the raid's time to answer starts when the question is out, however late", function()
  local w, lead, _, raider = raid()
  raider.RF.SetModuleEnabled("Loot", false)
  w.group[#w.group + 1] = "Silent"
  local throttled = true
  local send = lead.env.C_ChatInfo.SendAddonMessage
  lead.env.C_ChatInfo.SendAddonMessage = function(...) return throttled and 3 or send(...) end
  readyCheck(w, 5)
  assertEqual(sentCount(w, "VER_REQ"), 0)
  throttled = false
  W.advance(w, 4)
  assertEqual(sentCount(w, "VER_REQ"), 1)
  assertEqual(said(lead), 0, "the raid has had no time to answer yet")
  W.advance(w, 6)
  local n, text = said(lead)
  assertEqual(n, 1)
  assertTrue(string.find(text, "loot off: Raider · no answer: Silent. /tk ver", 1, true) ~= nil, text)
end)

test("6.2 check: a question that never gets out names nobody and doesn't block the next check", function()
  local w, lead = raid()
  w.group[#w.group + 1] = "Silent"
  local send = lead.env.C_ChatInfo.SendAddonMessage
  lead.env.C_ChatInfo.SendAddonMessage = function() return 5 end -- refused for good
  readyCheck(w, 20)
  assertEqual(said(lead), 0)
  lead.env.C_ChatInfo.SendAddonMessage = send
  readyCheck(w)
  assertEqual(said(lead), 1)
end)

test("6.2 check: someone who answers and leaves the raid isn't named", function()
  local w, lead, _, raider = raid()
  raider.RF.SetModuleEnabled("Loot", false)
  readyCheck(w, 2)
  for i, name in ipairs(w.group) do
    if name == "Raider" then table.remove(w.group, i) end
  end
  W.advance(w, 6)
  assertEqual(said(lead), 0)
end)

test("6.2 check: an answer only a later addon knows is not called an old version", function()
  local _, lead = raid()
  local RC = lead.RF.ReadyCheck
  local function row(loot)
    local rows = RC.BuildVersionMatrixRows({ x = { ver = "9.9.9", loot = loot } }, { x = { key = "x", name = "Later", online = true } }, {})
    return rows[1].loot.text, lead.Loot.Check.Describe(rows)
  end
  local text, gap = row("paused")
  assertEqual(text, "Can't tell")
  assertEqual(gap, nil)
  text, gap = row(nil)
  assertEqual(text, "No, addon too old")
  assertEqual(gap, "old addon: Later")
end)
