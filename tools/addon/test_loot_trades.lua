-- 6.2 loot: tests for RoomForty_Loot/Trades.lua. Loaded by test_lua.lua.
local t = ...
local test, assertEqual, assertTrue, assertFalse = t.test, t.assertEqual, t.assertTrue, t.assertFalse
local W = t.world
local key, RING, TOKEN = W.key, W.RING, W.TOKEN

local FILES = { "RoomForty_Loot/Trades.lua" }
local NAMES = { [900001] = "Test Ring", [900002] = "Test Token" }
local TRADE_TEXT = "You may trade this item with players that were also eligible to loot this item for the next %s."

local function idOf(item) return tonumber(string.match(tostring(item), "item:(%d+)")) end

-- Seconds the way the game writes a duration.
local function duration(s)
  if s >= 3600 then return string.format("%d hour %d min", math.floor(s / 3600), math.floor(s % 3600 / 60)) end
  if s >= 60 then return string.format("%d min %d sec", math.floor(s / 60), s % 60) end
  return s .. " sec"
end

-- A character's bags, cursor, trade window and event registrations. As in the real game, an
-- item put in the trade locks its bag slot at once, but is only there `c.lag` seconds later.
local function game(env, c)
  c.bag, c.slots, c.listening, c.started, c.far, c.levels = {}, {}, {}, {}, {}, {}
  c.lag, c.flying = 0.1, {}
  env.CreateFrame = function()
    return {
      SetScript = function() end,
      RegisterEvent = function(_, e) c.listening[e] = true end,
      UnregisterEvent = function(_, e) c.listening[e] = nil end,
    }
  end
  env.BIND_TRADE_TIME_REMAINING = TRADE_TEXT
  env.ERR_TRADE_COMPLETE, env.ERR_TRADE_CANCELLED = "Trade complete.", "Trade cancelled."
  env.C_Item = {
    GetItemInfo = function(item) return NAMES[idOf(item)], "link", 4 end,
    GetDetailedItemLevelInfo = function(item) return c.levels[item] or 700 end,
  }
  env.C_Container = {
    GetContainerNumSlots = function(bag) return bag == 0 and 20 or 0 end,
    GetContainerItemInfo = function(_, slot)
      local b = c.bag[slot]
      if b then
        return { itemID = idOf(b.link), hyperlink = b.link, isBound = b.bound, isLocked = b.locked }
      end
    end,
    PickupContainerItem = function(_, slot) c.cursor = c.bag[slot] end,
  }
  env.C_TooltipInfo = {
    GetBagItem = function(_, slot)
      local b = c.bag[slot]
      local lines = { { leftText = "Test Item" } }
      if b and b.left then lines[2] = { leftText = string.format(TRADE_TEXT, duration(b.left)) } end
      return { lines = lines }
    end,
  }
  env.CursorHasItem = function() return c.cursor ~= nil end
  env.ClearCursor = function() c.cursor = nil end
  env.ClickTradeButton = function(slot)
    local item = c.cursor
    if not item or item.refused then return end
    assertTrue(c.slots[slot] == nil and c.flying[slot] == nil, "two items for one trade slot")
    item.locked, c.flying[slot], c.cursor = true, item, nil
    env.C_Timer.After(c.lag, function()
      if c.flying[slot] ~= item then return end
      c.flying[slot] = nil
      if item.bounced then
        item.locked = nil
      else
        c.slots[slot] = item
        env.RoomForty.Loot.Trades.OnEvent("TRADE_PLAYER_ITEM_CHANGED", slot)
      end
    end)
  end
  env.GetTradePlayerItemLink = function(slot) return c.slots[slot] and c.slots[slot].link end
  env.CheckInteractDistance = function(unit) return not c.far[env.UnitName(unit)] end
  env.InitiateTrade = function(unit) c.started[#c.started + 1] = env.UnitName(unit) end
  env.InCombatLockdown = function() return c.combat == true end
  c.spoken = {}
  env.C_ChatInfo.SendChatMessage = function(text, channel) c.spoken[#c.spoken + 1] = channel .. ": " .. text end
  env.C_ChatInfo.InChatMessagingLockdown = function() return c.locked == true end
  local unitName = env.UnitName
  env.UnitName = function(unit)
    if unit == "npc" then return c.partner end
    return unitName(unit)
  end
end

local function raid()
  local w, old, new, raider, officer = W.raid(game, FILES)
  return w, old, new, raider, officer
end

local function give(c, slot, item, left, bound)
  c.bag[slot] = { link = item, left = left, bound = bound ~= false }
end

local function open(w, lead, items)
  local sid = assert(lead.Loot.Open({ b = 3420, d = 15, items = items or { { l = RING }, { l = RING }, { l = TOKEN } } }))
  W.deliver(w)
  return sid
end

-- Run what waits for the next frame, without moving the clock.
local function flush(w)
  for _, c in ipairs(w.clients) do
    local due, later = {}, {}
    for _, timer in ipairs(c.timers) do
      if timer.at <= w.clock then due[#due + 1] = timer else later[#later + 1] = timer end
    end
    c.timers = later
    for _, timer in ipairs(due) do timer.fn() end
  end
end

local function award(w, c, sid, i, copy, name, a)
  assertTrue(c.Loot.Award(sid, i, copy, key(name), a or "tmog"))
  W.deliver(w)
  flush(w)
end

local function fire(c, ...) c.Loot.Trades.OnEvent(...) end

local function show(w, c, partner)
  c.partner = partner
  fire(c, "TRADE_SHOW")
  W.advance(w, 1)
end

-- Both accept and the game moves what is in the trade slots out of the bags.
local function complete(w, c, silent)
  fire(c, "TRADE_ACCEPT_UPDATE", 1, 0)
  for _, item in pairs(c.slots) do
    for slot, b in pairs(c.bag) do
      if b == item then c.bag[slot] = nil end
    end
  end
  c.slots = {}
  fire(c, "TRADE_CLOSED")
  if not silent then fire(c, "UI_INFO_MESSAGE", 1, "Trade complete.") end
  W.advance(w, 2)
end

local function said(c, text)
  local n = 0
  for _, line in ipairs(c.chat) do
    if string.find(line, text, 1, true) then n = n + 1 end
  end
  return n
end

local function count(tbl)
  local n = 0
  for _ in pairs(tbl) do n = n + 1 end
  return n
end

local function rows(c) return c.env.RoomFortyDB.lootAwards end

local function owes(c, sid, i, copy) return c.Loot.Session.OwesTrade(c.Loot.Get(sid), i, copy) end

test("6.2d trades: one group a winner, soonest first; the loot leader reads what others hold", function()
  local w, old, new, raider = raid()
  local sid = open(w, old)
  award(w, old, sid, 1, 1, "Raider")
  award(w, old, sid, 1, 2, "Officer")
  award(w, old, sid, 2, 1, "Raider", "4p")
  give(old, 1, RING, 6000)
  give(old, 2, RING, 5000)
  give(old, 3, TOKEN, 900)
  old.Loot.Trades.Scan()
  local g = old.Loot.Trades.Owed()
  assertEqual(#g, 2)
  assertEqual(g[1].winner, key("Raider"), "the token runs out first")
  assertEqual(#g[1].items, 2)
  assertFalse(g[1].about)
  assertTrue(g[1].mine)
  assertEqual(old.Loot.Trades.Count(), 3)
  assertEqual(#raider.Loot.Trades.Owed(), 0, "a raider sees nothing")
  assertEqual(#new.Loot.Trades.Owed(), 0, "nor an officer who doesn't lead")
  assertTrue(old.Loot.HandOver(key("Newlead")))
  W.deliver(w)
  local seen = new.Loot.Trades.Owed()
  assertEqual(#seen, 2)
  assertFalse(seen[1].mine)
  assertEqual(seen[1].holder, key("Oldlead"))
  assertTrue(seen[1].about)
  assertEqual(new.Loot.Trades.Count(), 0)
end)

test("6.2d trades: identical drops go by bag and slot; a bound copy with no timer is not offered", function()
  local w, old = raid()
  local sid = open(w, old)
  award(w, old, sid, 1, 1, "Raider")
  award(w, old, sid, 1, 2, "Officer")
  give(old, 1, RING, nil) -- an old one of our own
  give(old, 4, RING, 4800)
  give(old, 7, RING, 6000)
  old.Loot.Trades.Scan()
  local groups = old.Loot.Trades.Owed()
  assertEqual(groups[2].deadline - groups[1].deadline, 1200, "a slot each")
  show(w, old, "Raider")
  assertEqual(old.slots[1], old.bag[4])
  assertEqual(count(old.slots), 1, "only theirs")
  complete(w, old)
  assertFalse(owes(old, sid, 1, 1))
  assertTrue(owes(old, sid, 1, 2))
  show(w, old, "Officer")
  assertEqual(old.slots[1], old.bag[7])
end)

test("6.2d trades: with no timer ever read, the game is left to refuse a soulbound copy", function()
  local w, old = raid()
  local sid = open(w, old)
  award(w, old, sid, 1, 1, "Raider")
  give(old, 1, RING, nil)
  old.bag[1].refused = true
  give(old, 2, RING, nil)
  show(w, old, "Raider")
  assertEqual(old.slots[1], old.bag[2])
  assertEqual(old.cursor, nil, "nothing left on the cursor")
  fire(old, "TRADE_CLOSED")
  fire(old, "UI_INFO_MESSAGE", 1, "Trade cancelled.")
  old.slots, old.bag[2] = {}, nil
  show(w, old, "Raider")
  assertEqual(old.cursor, nil, "not even when nothing else fits")
  local g = old.Loot.Trades.Owed()[1]
  assertTrue(g.about)
  assertEqual(g.deadline, old.Loot.Get(sid).t + 7200)
end)

test("6.2d trades: once timers can be read, a bound copy without one stays in the bag", function()
  local w, old = raid()
  local sid = open(w, old)
  award(w, old, sid, 1, 1, "Raider")
  give(old, 1, RING, 6000)
  fire(old, "BAG_UPDATE_DELAYED")
  W.advance(w, 1)
  old.bag[1] = nil
  give(old, 2, RING, nil)
  show(w, old, "Raider")
  assertEqual(count(old.slots), 0)
end)

test("6.2d trades: the time is read from the game's own sentence", function()
  local _, old = raid()
  local function left(text)
    old.env.C_TooltipInfo.GetBagItem = function() return { lines = { { leftText = text } } } end
    return old.Loot.Trades.TimeLeft(0, 1)
  end
  local function read(text) return select(2, left(string.format(TRADE_TEXT, text))) end
  assertEqual(read("1 hour 59 min"), 7140)
  assertEqual(read("1 |4hour:hours; 2 min"), 3720)
  assertEqual(read("45 sec"), 45)
  assertEqual(read("a while"), nil)
  assertEqual(left(string.format(TRADE_TEXT, "a while")), "timer", "still tradeable")
  assertEqual(left("Binds when picked up"), "none")
  old.env.C_TooltipInfo = nil
  assertEqual(old.Loot.Trades.TimeLeft(0, 1), "unreadable")
end)

test("6.2d trades: a drop long past its time leaves the list; with the switch off only the test is listed", function()
  local w, old = raid()
  local sid = open(w, old)
  award(w, old, sid, 1, 1, "Raider")
  old.Loot.Command("test")
  local test_
  for _, s in pairs(old.Loot.Sessions()) do
    if s.x then test_ = s end
  end
  assertTrue(old.Loot.Award(test_.id, 1, 1, "testmage-nowhere", "tmog"))
  assertEqual(#old.Loot.Trades.Owed(), 2)
  old.RF.SetModuleEnabled("Loot", false)
  assertEqual(#old.Loot.Trades.Owed(), 1)
  assertTrue(old.Loot.Trades.Owed()[1].test)
  old.RF.SetModuleEnabled("Loot", true)
  w.time = w.time + 7200 + 4 * 3600 + 1
  assertEqual(#old.Loot.Trades.Owed(), 0)
end)

test("6.2d trades: another item level of the same item is not it", function()
  local w, old = raid()
  local sid = open(w, old)
  award(w, old, sid, 1, 1, "Raider")
  local low = "item:900001::::::::80::::1:1"
  old.levels[low] = 600
  give(old, 1, low, 5000)
  give(old, 2, RING, 6000)
  show(w, old, "Raider")
  assertEqual(old.slots[1], old.bag[2])
end)

test("6.2d trades: six items at most, the rest next time; a slot already used is left alone", function()
  local w, old = raid()
  local sid = open(w, old, { { l = RING, c = 8 }, { l = TOKEN } })
  for copy = 1, 8 do
    award(w, old, sid, 1, copy, "Raider")
    give(old, copy, RING, 6000)
  end
  give(old, 9, TOKEN, 100)
  old.slots[1] = { link = TOKEN } -- already in the window, put there by the player
  award(w, old, sid, 2, 1, "Raider", "4p")
  show(w, old, "Raider")
  assertEqual(count(old.slots), 6)
  assertEqual(old.slots[1].link, TOKEN)
  assertEqual(said(old, "Raider: 3 more for the next trade."), 1)
end)

test("6.2d trades: nothing goes to the wrong person, in combat, or with the switch off", function()
  local w, old = raid()
  local sid = open(w, old)
  award(w, old, sid, 1, 1, "Raider")
  give(old, 1, RING, 6000)
  show(w, old, "Officer")
  assertEqual(count(old.slots), 0)
  show(w, old, nil)
  assertEqual(count(old.slots), 0)
  old.combat = true
  show(w, old, "Raider")
  assertEqual(count(old.slots), 0)
  old.combat = false
  old.RF.SetModuleEnabled("Loot", false)
  local info, reads = old.env.C_Container.GetContainerItemInfo, 0
  old.env.C_Container.GetContainerItemInfo = function(...)
    reads = reads + 1
    return info(...)
  end
  show(w, old, "Raider")
  assertEqual(count(old.slots), 0)
  assertEqual(reads, 0)
  old.RF.SetModuleEnabled("Loot", true)
  show(w, old, "Raider") -- they opened it, not us
  assertEqual(count(old.slots), 1)
end)

test("6.2d trades: only what really left counts, with or without the game's word", function()
  local w, old, _, raider = raid()
  local sid = open(w, old)
  award(w, old, sid, 1, 1, "Raider")
  award(w, old, sid, 2, 1, "Raider", "4p")
  give(old, 1, RING, 6000)
  give(old, 2, TOKEN, 6000)
  show(w, old, "Raider")
  assertEqual(count(old.slots), 2)
  -- Cancelled: everything stays.
  fire(old, "TRADE_ACCEPT_UPDATE", 1, 0)
  old.slots = {}
  old.bag[1].locked, old.bag[2].locked = nil, nil
  fire(old, "TRADE_CLOSED")
  fire(old, "UI_INFO_MESSAGE", 1, "Trade cancelled.")
  local kept = old.bag[1]
  old.bag[1] = nil -- banked right after: not a hand-over
  W.advance(w, 2)
  old.bag[1] = kept
  assertTrue(owes(old, sid, 1, 1))
  -- Closed without a word and nothing gone: still owed.
  show(w, old, "Raider")
  fire(old, "TRADE_ACCEPT_UPDATE", 1, 0)
  old.slots = {}
  old.bag[1].locked, old.bag[2].locked = nil, nil
  fire(old, "TRADE_CLOSED")
  W.advance(w, 2)
  assertTrue(owes(old, sid, 1, 1))
  assertTrue(owes(old, sid, 2, 1))
  -- The player takes the token back out, then it goes through.
  show(w, old, "Raider")
  local token
  for slot, item in pairs(old.slots) do
    if item.link == TOKEN then token = slot end
  end
  old.slots[token].locked = nil
  old.slots[token] = nil
  fire(old, "TRADE_PLAYER_ITEM_CHANGED", token)
  complete(w, old)
  assertFalse(owes(old, sid, 1, 1))
  assertTrue(owes(old, sid, 2, 1))
  assertEqual(said(old, "Raider has Test Ring. Trade done."), 1)
  W.deliver(w)
  assertFalse(owes(raider, sid, 1, 1), "everyone hears")
  -- No word from the game, but it is gone from the bag.
  show(w, old, "Raider")
  complete(w, old, true)
  assertFalse(owes(old, sid, 2, 1))
end)

test("6.2d trades: an item handed to someone who didn't win it is said loudly and stays owed", function()
  local w, old = raid()
  local sid = open(w, old)
  award(w, old, sid, 1, 1, "Raider")
  give(old, 1, RING, 6000)
  give(old, 2, RING, nil, false)
  show(w, old, "Officer")
  old.slots[1] = old.bag[2] -- a spare: the winner's is still here
  fire(old, "TRADE_PLAYER_ITEM_CHANGED", 1)
  complete(w, old)
  assertEqual(said(old, "WRONG PERSON"), 0)
  show(w, old, "Officer")
  old.slots[1] = { link = TOKEN }
  fire(old, "TRADE_PLAYER_ITEM_CHANGED", 1)
  old.slots[1] = old.bag[1]
  fire(old, "TRADE_PLAYER_ITEM_CHANGED", 1)
  fire(old, "UI_INFO_MESSAGE", 1, "Trade complete.")
  assertEqual(said(old, "WRONG PERSON"), 1, "seen without an accept update")
  old.chat, old.slots = {}, {}
  show(w, old, "Officer")
  old.slots[1] = old.bag[1]
  fire(old, "TRADE_PLAYER_ITEM_CHANGED", 1)
  complete(w, old)
  assertEqual(said(old, "WRONG PERSON: Test Ring went to Officer, but Raider won it."), 1)
  assertTrue(owes(old, sid, 1, 1))
end)

test("6.2d trades: the same item at two levels in one trade settles both awards", function()
  for _, silent in ipairs({ false, true }) do
    local w, old = raid()
    local heroic = "item:900001::::::::80::::1:2"
    old.levels[RING], old.levels[heroic] = 600, 613
    local normalSid = open(w, old, { { l = RING } })
    local heroicSid = open(w, old, { { l = heroic } })
    award(w, old, normalSid, 1, 1, "Raider")
    award(w, old, heroicSid, 1, 1, "Raider")
    give(old, 1, heroic, 6000)
    give(old, 2, RING, 6000)
    show(w, old, "Raider")
    assertEqual(count(old.slots), 2)
    complete(w, old, silent)
    assertFalse(owes(old, normalSid, 1, 1))
    assertFalse(owes(old, heroicSid, 1, 1))
    assertEqual(said(old, "WRONG PERSON"), 0)
  end
end)

test("6.2d trades: copies whose level can't be read are matched last", function()
  local w, old = raid()
  local heroic, blank = "item:900001::::::::80::::1:2", "item:900001::::::::80::::1:3"
  old.levels[RING], old.levels[heroic] = 600, 613
  local real = old.env.C_Item.GetDetailedItemLevelInfo
  old.env.C_Item.GetDetailedItemLevelInfo = function(item) return item ~= blank and real(item) or nil end
  local normalSid = open(w, old, { { l = RING } })
  local heroicSid = open(w, old, { { l = heroic } })
  award(w, old, normalSid, 1, 1, "Raider")
  award(w, old, heroicSid, 1, 1, "Raider")
  give(old, 1, blank, 6000)
  give(old, 2, RING, 6000)
  show(w, old, "Raider")
  old.slots[1], old.slots[2] = old.bag[1], old.bag[2]
  fire(old, "TRADE_PLAYER_ITEM_CHANGED", 1)
  complete(w, old)
  assertFalse(owes(old, normalSid, 1, 1))
  assertFalse(owes(old, heroicSid, 1, 1))
end)

test("6.2d trades: trading away something nobody won is no trouble while a drop is owed", function()
  for _, silent in ipairs({ false, true }) do
    local w, old = raid()
    local sid = open(w, old)
    award(w, old, sid, 1, 1, "Raider")
    give(old, 1, RING, 6000)
    give(old, 2, "item:900050::::::::80", nil, false)
    show(w, old, "Officer")
    old.slots[1] = old.bag[2]
    fire(old, "TRADE_PLAYER_ITEM_CHANGED", 1)
    complete(w, old, silent)
    assertEqual(said(old, "WRONG PERSON"), 0)
    assertTrue(owes(old, sid, 1, 1))
  end
end)

test("6.2d trades: warned at 30 and 10 minutes, once each, after a fight, and not again after a /reload", function()
  local w, old, new = raid()
  local sid = open(w, old)
  assertTrue(old.Loot.HandOver(key("Newlead")))
  W.deliver(w)
  award(w, new, sid, 1, 1, "Raider")
  give(old, 1, RING, 1900)
  W.advance(w, 1)
  assertEqual(said(old, "left to trade"), 0)
  old.combat = true
  give(old, 1, RING, 1700)
  fire(old, "BAG_UPDATE_DELAYED")
  W.advance(w, 1)
  assertEqual(said(old, "left to trade"), 0, "not in a fight")
  old.combat = false
  fire(old, "PLAYER_REGEN_ENABLED")
  W.advance(w, 1)
  assertEqual(said(old, "Test Ring for Raider: 28 min left to trade."), 1)
  fire(old, "BAG_UPDATE_DELAYED")
  W.advance(w, 1)
  assertEqual(said(old, "left to trade"), 1, "once")

  -- Reload: the same saved data, a fresh addon.
  for n, c in ipairs(w.clients) do
    if c == old then table.remove(w.clients, n) break end
  end
  local again = W.client(w, "Oldlead", old.env.RoomFortyDB, true, game, FILES)
  give(again, 1, RING, 1600)
  again.Loot:OnEnable()
  again.RF.FireCallback("CORE_READY")
  W.advance(w, 1)
  assertEqual(said(again, "left to trade"), 0, "said before")
  give(again, 1, RING, 590)
  fire(again, "BAG_UPDATE_DELAYED")
  W.advance(w, 1)
  assertEqual(said(again, "9 min left to trade"), 1)
  -- The leader only has the session's opening time to go by.
  W.advance(w, 7200)
  assertEqual(said(new, "Oldlead has it. Test Ring for Raider: about "), 2)
end)

test("6.2d trades: the next warning comes on its own, with no event at all", function()
  local w, old = raid()
  local sid = open(w, old)
  award(w, old, sid, 1, 1, "Raider")
  W.advance(w, 5403)
  assertEqual(said(old, "about 29 min left to trade"), 1)
  W.advance(w, 1200)
  assertEqual(said(old, "left to trade"), 2)
end)

test("6.2d trades: a closed session is offered in chat once, out of combat", function()
  local w, old = raid()
  local sid = open(w, old)
  award(w, old, sid, 1, 1, "Raider")
  W.advance(w, 1)
  assertEqual(said(old, "to hand over"), 0, "still open")
  old.combat = true
  assertTrue(old.Loot.Close(sid))
  W.advance(w, 1)
  assertEqual(said(old, "to hand over"), 0)
  old.combat = false
  fire(old, "PLAYER_REGEN_ENABLED")
  W.advance(w, 1)
  assertEqual(said(old, "1 to hand over. Type /tk loot trades."), 1)
  fire(old, "BAG_UPDATE_DELAYED")
  W.advance(w, 1)
  assertEqual(said(old, "1 to hand over"), 1)
end)

test("6.2d trades: trade is refused out of range, with someone gone, and in combat", function()
  local w, old = raid()
  local Trades = old.Loot.Trades
  assertEqual(Trades.Reach(key("Raider")), "ok")
  old.far.Raider = true
  assertEqual(Trades.Reach(key("Raider")), "far")
  assertFalse(Trades.Start(key("Raider")))
  old.far.Raider = nil
  w.offline.Raider = true
  assertEqual(Trades.Reach(key("Raider")), "gone")
  assertEqual(Trades.Reach(key("Nobody")), "gone")
  assertFalse(Trades.Start(key("Raider")))
  w.offline.Raider = nil
  old.combat = true
  assertFalse(Trades.Start(key("Raider")))
  old.combat = false
  assertTrue(Trades.Start(key("Raider")))
  assertEqual(table.concat(old.started, ","), "Raider")
end)

test("6.2d trades: nothing is watched while nothing is owed", function()
  local w, old, _, raider = raid()
  W.advance(w, 2)
  assertFalse(old.listening.BAG_UPDATE_DELAYED == true)
  assertFalse(old.listening.TRADE_SHOW == true)
  assertFalse(old.listening.PLAYER_REGEN_ENABLED == true)
  for _, timer in ipairs(old.timers) do assertTrue(timer.at <= w.clock + 60, "no warning timer") end
  local sid = open(w, old)
  award(w, old, sid, 1, 1, "Raider")
  give(old, 1, RING, 6000)
  W.advance(w, 1)
  assertTrue(old.listening.BAG_UPDATE_DELAYED and old.listening.TRADE_SHOW)
  assertFalse(raider.listening.BAG_UPDATE_DELAYED == true)
  show(w, old, "Raider")
  complete(w, old)
  assertFalse(old.listening.BAG_UPDATE_DELAYED == true)
  assertFalse(old.listening.PLAYER_REGEN_ENABLED == true)
end)

test("6.2d ledger: a row per award with the full labels, in step with changes and undos", function()
  local w, old = raid()
  old.RF.FireCallback("ENCOUNTER_STARTED", { encounterId = 3420, encounterName = "Test Boss" })
  old.RF.FireCallback("ENCOUNTER_ENDED", {})
  local sid = open(w, old)
  assertTrue(old.Loot.Answer(sid, 1, "absolute-bis", "my last slot"))
  award(w, old, sid, 1, 1, "Oldlead", "absolute-bis")
  local r = old.Loot.Get(sid).items[1].awards[1].r
  local row = rows(old)[r]
  assertEqual(row.rfAwardId, r)
  assertEqual(row.player, "Oldlead-Testrealm")
  assertEqual(row.itemId, 900001)
  assertEqual(row.itemName, "Test Ring")
  assertEqual(row.ilvl, 700)
  assertEqual(row.encounterId, 3420)
  assertEqual(row.difficultyId, 15)
  assertEqual(row.bossName, "Test Boss")
  assertEqual(row.response, "Absolute BIS")
  assertEqual(row.responseId, "absolute-bis")
  assertEqual(row.note, "my last slot")
  assertEqual(row.at, w.time)
  -- A changed answer keeps the row.
  award(w, old, sid, 1, 1, "Oldlead", "os-m")
  assertEqual(rows(old)[r].response, "OS/M+")
  assertEqual(count(rows(old)), 1)
  -- A new winner: the old one is marked undone.
  award(w, old, sid, 1, 1, "Raider")
  local r2 = old.Loot.Get(sid).items[1].awards[1].r
  assertTrue(rows(old)[r].undone)
  assertEqual(rows(old)[r].itemId, nil)
  assertEqual(rows(old)[r2].player, "Raider-Testrealm")
  assertTrue(old.Loot.Undo(sid, 1, 1))
  flush(w)
  assertTrue(rows(old)[r2].undone)
  assertEqual(rows(old)[r2].at, w.time)
end)

test("6.2d ledger: two leads never leave one id with two winners, and either can take an award back", function()
  local w, old, new, raider = raid()
  local sid = open(w, old)
  award(w, old, sid, 1, 1, "Raider")
  local r = old.Loot.Get(sid).items[1].awards[1].r
  assertEqual(count(rows(new)), 0, "only who awarded writes")
  award(w, new, sid, 1, 1, "Officer")
  local r2 = new.Loot.Get(sid).items[1].awards[1].r
  assertTrue(rows(old)[r].undone, "ours no longer holds")
  assertTrue(rows(new)[r].undone, "noted by who replaced it, in case ours was already sent")
  assertEqual(rows(new)[r2].winner, key("Officer"))
  assertEqual(rows(old)[r2], nil)
  assertTrue(old.Loot.Undo(sid, 1, 1))
  W.deliver(w)
  flush(w)
  assertTrue(rows(old)[r2].undone)
  assertTrue(rows(new)[r2].undone)
  assertEqual(count(rows(raider)), 0)
end)

test("6.2d ledger: two leads awarding in the same second make two ids; an id from before still works", function()
  local w, old, new, raider = raid()
  local sid = open(w, old)
  assertTrue(old.Loot.Award(sid, 1, 1, key("Raider"), "tmog"))
  assertTrue(new.Loot.Award(sid, 1, 1, key("Officer"), "tmog"))
  local a, b = old.Loot.Get(sid).items[1].awards[1], new.Loot.Get(sid).items[1].awards[1]
  assertEqual(a.q, b.q, "the same second and the same number")
  assertTrue(a.r ~= b.r, "one id each")
  for _, r in ipairs({ a.r, b.r }) do
    assertTrue(#r <= 61 and string.match(r, "^[%w_%-]+$") ~= nil, "the server takes it: " .. r)
  end
  W.deliver(w)
  -- An award made by an earlier build keeps its id through a change and an undo.
  local before = "rf-" .. sid .. "-2-1-abc12345"
  raider.Loot.Session.ApplyAward(raider.Loot.Get(sid), 2, 1, key("Raider"), "tmog", before, 1, key("Oldlead"))
  old.Loot.Session.ApplyAward(old.Loot.Get(sid), 2, 1, key("Raider"), "tmog", before, 1, key("Oldlead"))
  assertTrue(old.Loot.Undo(sid, 2, 1))
  W.deliver(w)
  assertEqual(raider.Loot.Session.Winner(raider.Loot.Get(sid), 2, 1), nil)
  assertEqual(raider.Loot.Get(sid).items[2].awards[1].r, before)
end)

-- Newlead's messages wait, as in a lockdown, until `held.on` is cleared.
local function hold(c)
  local held = { on = true }
  c.env.C_ChatInfo.InChatMessagingLockdown = function() return held.on end
  return held
end

local function demote(w)
  w.assist.Newlead = nil
  for _, c in ipairs(w.clients) do c.Loot.OnRosterUpdate() end
end

local function winner(c, sid, i, copy) return c.Loot.Session.Winner(c.Loot.Get(sid), i, copy) end

test("6.2d award: one not sent when its sender loses assist is taken back, with its ledger row", function()
  for _, inComms in ipairs({ true, false }) do
    local w, old, new = raid()
    local sid = open(w, old)
    local held = {}
    if inComms then new.budget = 0 else held = hold(new) end
    assertTrue(new.Loot.Award(sid, 1, 1, key("Raider"), "tmog"))
    assertTrue(new.Loot.Award(sid, 1, 2, key("Officer"), "tmog"))
    W.advance(w, 0)
    flush(w)
    local r = new.Loot.Get(sid).items[1].awards[1].r
    assertTrue(rows(new)[r] ~= nil and not rows(new)[r].undone)
    demote(w)
    held.on = false
    W.advance(w, 30)
    for _, c in ipairs({ new, old }) do
      assertEqual(winner(c, sid, 1, 1), nil)
      assertEqual(winner(c, sid, 1, 2), nil)
    end
    assertTrue(rows(new)[r].undone)
    assertEqual(said(new, "Your award of Test Ring to Raider wasn't sent: you no longer have assist."), 1)
    assertEqual(said(new, "Your award of Test Ring to Officer wasn't sent"), 1)
    assertEqual(count(new.env.RoomFortyDB.lootOutbox), 0)
  end
end)

test("6.2d award: taking back a change or an undo leaves what stood before, one already sent stays", function()
  local w, old, new = raid()
  local sid = open(w, old)
  award(w, old, sid, 1, 1, "Raider")
  award(w, new, sid, 1, 2, "Raider")
  local theirs = old.Loot.Get(sid).items[1].awards[1].r
  local mine = new.Loot.Get(sid).items[1].awards[2].r
  W.advance(w, 3)
  local held = hold(new)
  assertTrue(new.Loot.Undo(sid, 1, 1))
  assertTrue(new.Loot.Award(sid, 1, 2, key("Officer"), "tmog"))
  assertTrue(new.Loot.Award(sid, 1, 2, key("Oldlead"), "tmog")) -- replaces the waiting one
  flush(w)
  local third = new.Loot.Get(sid).items[1].awards[2].r
  demote(w)
  held.on = false
  W.advance(w, 30)
  assertEqual(winner(new, sid, 1, 1), key("Raider"))
  assertEqual(winner(new, sid, 1, 2), key("Raider"))
  assertEqual(new.Loot.Get(sid).items[1].awards[2].r, mine)
  assertEqual(rows(new)[mine].winner, key("Raider"))
  assertTrue(rows(new)[third].undone)
  assertFalse(rows(new)[theirs] ~= nil and rows(new)[theirs].undone == true, "their award is not deleted")
  assertEqual(said(new, "Your undo of Test Ring for Raider wasn't sent"), 1)

  w.assist.Newlead = true
  award(w, new, sid, 2, 1, "Raider", "4p")
  demote(w) -- gone from Comms but not yet forgotten here
  W.advance(w, 5)
  assertEqual(winner(new, sid, 2, 1), key("Raider"))
  assertEqual(said(new, "Your award of Test Token"), 0)
end)

test("6.2d award: an award undone and taken back in one frame leaves no ledger row", function()
  local w, old, new = raid()
  local sid = open(w, old)
  hold(new)
  assertTrue(new.Loot.Award(sid, 1, 1, key("Raider"), "tmog"))
  flush(w)
  local r = new.Loot.Get(sid).items[1].awards[1].r
  assertFalse(rows(new)[r].undone == true, "written while it waits")
  assertTrue(new.Loot.Undo(sid, 1, 1))
  demote(w)
  flush(w)
  assertEqual(new.Loot.Get(sid).items[1].awards[1], nil)
  assertTrue(rows(new)[r].undone)
end)

test("6.2d award: after taking one back, an older award turned down meanwhile is asked for again", function()
  local w, old, new = raid()
  local sid = open(w, old)
  assertTrue(old.Loot.Award(sid, 1, 1, key("Officer"), "tmog"))
  w.time = w.time + 1
  local held = hold(new)
  assertTrue(new.Loot.Award(sid, 1, 1, key("Raider"), "tmog"))
  W.deliver(w)
  assertEqual(winner(new, sid, 1, 1), key("Raider"))
  local r = old.Loot.Get(sid).items[1].awards[1].r
  flush(w)
  assertFalse(rows(new)[r] ~= nil and rows(new)[r].undone == true, "it may still stand")
  demote(w)
  assertEqual(winner(new, sid, 1, 1), key("Officer"), "at once")
  held.on = false
  W.advance(w, 30)
  assertEqual(winner(new, sid, 1, 1), key("Officer"))
  assertFalse(rows(new)[r] ~= nil and rows(new)[r].undone == true)
  assertFalse(rows(old)[r].undone == true)
end)

test("6.2d trades: an old or weaker copy of our own doesn't hush the WRONG PERSON warning", function()
  local w, old = raid()
  local sid = open(w, old)
  award(w, old, sid, 1, 1, "Raider")
  local low = "item:900001::::::::80::::1:1"
  old.levels[low] = 600
  give(old, 1, RING, 6000)
  give(old, 2, RING, nil) -- soulbound long ago
  give(old, 3, low, 5000)
  show(w, old, "Officer")
  old.slots[1] = old.bag[1]
  fire(old, "TRADE_PLAYER_ITEM_CHANGED", 1)
  complete(w, old)
  assertEqual(said(old, "WRONG PERSON: Test Ring went to Officer, but Raider won it."), 1)
end)

test("6.2d trades: an award undone while its item lies in the open trade is said, once", function()
  local w, old = raid()
  local sid = open(w, old)
  award(w, old, sid, 1, 1, "Raider")
  award(w, old, sid, 1, 2, "Raider")
  award(w, old, sid, 2, 1, "Raider", "4p")
  give(old, 1, RING, 6000)
  give(old, 2, TOKEN, 6000)
  show(w, old, "Raider")
  assertTrue(old.Loot.Undo(sid, 1, 2)) -- the copy we don't have: the one in the trade is still theirs
  assertEqual(said(old, "take it out"), 0)
  assertTrue(old.Loot.Award(sid, 2, 1, key("Officer"), "4p"))
  assertEqual(said(old, "Test Token is no longer Raider's: take it out of the trade."), 1)
  assertTrue(old.Loot.Undo(sid, 1, 1))
  assertEqual(said(old, "Test Ring is no longer Raider's: take it out of the trade."), 1)
  assertEqual(said(old, "take it out"), 2)
end)

test("6.2d ledger: a row keeps its item name while the item isn't loaded again", function()
  local w, old = raid()
  local sid = open(w, old)
  award(w, old, sid, 1, 1, "Raider")
  local _, row = next(rows(old))
  assertEqual(row.itemName, "Test Ring")
  old.env.C_Item.GetItemInfo = function() end
  old.env.RoomForty_Data.loot.items = {}
  old.Loot.Items.Reset()
  old.Loot.Trades.Reconcile()
  assertEqual(row.itemName, "Test Ring")
end)

test("6.2d trades: the reagent bag is looked in too", function()
  local w, old = raid()
  local sid = open(w, old)
  award(w, old, sid, 1, 1, "Raider")
  local inReagents = { link = RING, bound = true, left = 6000 }
  old.env.C_Container.GetContainerNumSlots = function(bag) return bag == 5 and 1 or 0 end
  old.env.C_Container.GetContainerItemInfo = function(bag)
    if bag == 5 then return { itemID = 900001, hyperlink = RING, isBound = true } end
  end
  old.env.C_TooltipInfo.GetBagItem = function() return { lines = { { leftText = string.format(TRADE_TEXT, duration(inReagents.left)) } } } end
  old.Loot.Trades.Scan()
  assertFalse(old.Loot.Trades.Owed()[1].about, "found, with its timer")
end)

test("6.2d trades: what the closing trade window reports doesn't change what was traded", function()
  for _, event in ipairs({ "TRADE_PLAYER_ITEM_CHANGED", "TRADE_ACCEPT_UPDATE" }) do
    local w, old = raid()
    local sid = open(w, old)
    award(w, old, sid, 1, 1, "Raider")
    give(old, 1, RING, 6000)
    show(w, old, "Raider")
    fire(old, "TRADE_PLAYER_ITEM_CHANGED", 1)
    if event == "TRADE_ACCEPT_UPDATE" then fire(old, "TRADE_ACCEPT_UPDATE", 1, 1) end
    fire(old, "TRADE_CLOSED")
    old.slots = {} -- the game empties the window as it closes
    fire(old, event, 1, 0)
    fire(old, "UI_INFO_MESSAGE", 1, "Trade complete.")
    assertFalse(owes(old, sid, 1, 1), event)
  end
end)

test("6.2d trades: a locked bag slot is left alone for the next copy", function()
  local w, old = raid()
  local sid = open(w, old)
  award(w, old, sid, 1, 1, "Raider")
  give(old, 1, RING, 5000)
  give(old, 2, RING, 6000)
  old.bag[1].locked = true
  show(w, old, "Raider")
  assertEqual(old.slots[1], old.bag[2])
end)

test("6.2d ledger: another lead changing the answer changes our row", function()
  local w, old, new = raid()
  local sid = open(w, old)
  award(w, old, sid, 1, 1, "Raider")
  local r = old.Loot.Get(sid).items[1].awards[1].r
  award(w, new, sid, 1, 1, "Raider", "os-m")
  assertEqual(rows(old)[r].response, "OS/M+")
end)

test("6.2d ledger: many changes in one frame bring the rows up to date once", function()
  local w, old = raid()
  local sid = open(w, old)
  flush(w)
  local reconcile, runs = old.Loot.Trades.Reconcile, 0
  old.Loot.Trades.Reconcile = function(...)
    runs = runs + 1
    return reconcile(...)
  end
  assertTrue(old.Loot.Award(sid, 1, 1, key("Raider"), "tmog"))
  assertTrue(old.Loot.Award(sid, 1, 2, key("Officer"), "tmog"))
  old.RF.FireCallback("LOOT_CHANGED")
  assertEqual(runs, 0)
  flush(w)
  assertEqual(runs, 1)
  assertEqual(count(rows(old)), 2)
end)

test("6.2d ledger: never a test session; old and surplus rows are dropped", function()
  local w, old = raid()
  old.Loot.Command("test")
  local test_
  for _, s in pairs(old.Loot.Sessions()) do test_ = s end
  assertTrue(old.Loot.Award(test_.id, 1, 1, "testmage-nowhere", "tmog"))
  assertTrue(old.Loot.Award(test_.id, 1, 1, "testrogue-nowhere", "tmog"))
  assertEqual(count(rows(old)), 0)
  assertEqual(old.Loot.Trades.Owed()[1].test, true, "still on the trade list")
  W.advance(w, 1)
  assertFalse(old.listening.TRADE_SHOW == true)
  rows(old)["ancient-0"] = { rfAwardId = "ancient-0", at = w.time - 31 * 86400 }
  old.Loot.Trades.Reconcile()
  assertEqual(count(rows(old)), 0)
  for n = 1, 502 do rows(old)["seed-row-" .. n] = { rfAwardId = "seed-row-" .. n, at = w.time - 1000 + n } end
  rows(old)["ancient-1"] = { rfAwardId = "ancient-1", at = w.time - 31 * 86400 }
  old.Loot.Trades.Reconcile()
  assertEqual(count(rows(old)), 500)
  assertEqual(rows(old)["ancient-1"], nil)
  assertEqual(rows(old)["seed-row-2"], nil)
  assertTrue(rows(old)["seed-row-3"] ~= nil)
end)

test("6.2d ledger: a damaged saved row is dropped, the others stay", function()
  local w, old = raid()
  local sid = open(w, old)
  award(w, old, sid, 1, 1, "Raider")
  rows(old).broken, rows(old).odd = true, { rfAwardId = "odd", at = "soon" }
  old.Loot.Trades.Reconcile()
  assertEqual(rows(old).broken, nil)
  assertEqual(rows(old).odd, nil)
  assertEqual(count(rows(old)), 1)
end)

test("6.2d trades: /tk loot trades is understood, and says so when loot is off", function()
  local w, old = raid()
  local opened = 0
  old.RF.FireCallback("CORE_READY")
  local real = old.Loot.Trades.Open
  old.Loot.Trades.Open = function() opened = opened + 1 end
  old.RF.FireCallback("LOOT_CMD", "trades")
  assertEqual(opened, 1)
  old.RF.FireCallback("LOOT_CMD", "")
  assertTrue(said(old, "Loot council is ON") == 1, "other words still work")
  old.Loot.Trades.Open = real
  old.RF.SetModuleEnabled("Loot", false)
  old.Loot.Trades.Open()
  assertEqual(said(old, "Loot council is OFF (/tk loot on)."), 1)
end)

test("6.2f trades: what the game didn't take at first goes in a moment later, all in one trade", function()
  local w, old = raid()
  local sid = open(w, old)
  award(w, old, sid, 1, 1, "Raider")
  award(w, old, sid, 2, 1, "Raider", "4p")
  give(old, 1, RING, 6000)
  give(old, 2, TOKEN, 5000)
  old.bag[1].refused = true
  old.partner, old.lag = "Raider", 0
  fire(old, "TRADE_SHOW")
  flush(w)
  assertEqual(count(old.slots), 1)
  old.bag[1].refused = nil
  W.advance(w, 3)
  assertEqual(count(old.slots), 2)
  complete(w, old)
  assertEqual(#old.Loot.Trades.Owed(), 0, "one trade was enough")
end)

test("6.2f trades: nothing is added after somebody accepted, nor to a later trade", function()
  local w, old = raid()
  local sid = open(w, old)
  award(w, old, sid, 1, 1, "Raider")
  give(old, 1, RING, 6000)
  old.bag[1].refused = true
  old.partner = "Raider"
  fire(old, "TRADE_SHOW")
  fire(old, "TRADE_ACCEPT_UPDATE", 0, 1)
  old.bag[1].refused = nil
  W.advance(w, 3)
  assertEqual(count(old.slots), 0)
  fire(old, "TRADE_CLOSED")
  fire(old, "UI_INFO_MESSAGE", 1, "Trade cancelled.")
  assertTrue(owes(old, sid, 1, 1))
end)

test("6.2f trades: a drop awarded while the trade is open goes in too, someone else's doesn't", function()
  local w, old = raid()
  local sid = open(w, old)
  award(w, old, sid, 1, 1, "Raider")
  give(old, 1, RING, 6000)
  give(old, 2, TOKEN, 5000)
  give(old, 3, RING, 6100)
  show(w, old, "Raider")
  W.advance(w, 3)
  assertEqual(count(old.slots), 1)
  award(w, old, sid, 1, 2, "Officer")
  assertEqual(count(old.slots), 1)
  award(w, old, sid, 2, 1, "Raider", "4p")
  W.advance(w, 1)
  assertEqual(count(old.slots), 2)
  complete(w, old)
  assertFalse(owes(old, sid, 2, 1))
  assertTrue(owes(old, sid, 1, 2))
end)

test("6.2f trades: with lag, a second copy of the same drop stays in the bag (#381 A1)", function()
  local w, old = raid()
  local sid = open(w, old)
  award(w, old, sid, 1, 1, "Raider")
  give(old, 1, RING, 5000)
  give(old, 2, RING, 6000) -- nobody's yet
  give(old, 3, TOKEN, 6000)
  old.partner, old.lag = "Raider", 4
  fire(old, "TRADE_SHOW")
  old.bag[1].locked = nil -- not locked yet, or for a blink
  award(w, old, sid, 2, 1, "Raider", "4p") -- while the ring is on its way; the mock minds a shared slot
  old.bag[1].locked = true
  assertEqual(count(old.flying), 2)
  W.advance(w, 3) -- past both looks for what was refused
  assertEqual(count(old.flying), 2)
  assertEqual(old.bag[2].locked, nil)
  W.advance(w, 3)
  assertEqual(count(old.slots), 2)
  complete(w, old)
  assertEqual(#old.Loot.Trades.Owed(), 0)
end)

test("6.2f trades: what the server sends back goes in again", function()
  local w, old = raid()
  local sid = open(w, old)
  award(w, old, sid, 1, 1, "Raider")
  give(old, 1, RING, 5000)
  old.bag[1].bounced = true
  old.partner = "Raider"
  fire(old, "TRADE_SHOW")
  W.advance(w, 1)
  assertEqual(count(old.slots), 0)
  old.bag[1].bounced = nil
  W.advance(w, 3)
  assertEqual(old.slots[1], old.bag[1])
end)

test("6.2f trades: a drop won once somebody has accepted waits for the next trade (#381 A2)", function()
  for _, back in ipairs({ false, true }) do
    local w, old = raid()
    local sid = open(w, old)
    award(w, old, sid, 1, 1, "Raider")
    give(old, 1, RING, 6000)
    give(old, 2, TOKEN, 5000)
    show(w, old, "Raider")
    fire(old, "TRADE_ACCEPT_UPDATE", 0, 1)
    if back then fire(old, "TRADE_ACCEPT_UPDATE", 0, 0) end -- they took it back
    award(w, old, sid, 2, 1, "Raider", "4p")
    W.advance(w, 1)
    assertEqual(count(old.slots), back and 2 or 1)
    complete(w, old)
    assertFalse(owes(old, sid, 1, 1))
    assertEqual(owes(old, sid, 2, 1), not back)
  end
end)

test("6.2f chat: an award is said once in raid chat, by whoever made it", function()
  local w, old, new, raider = raid()
  local sid = open(w, old)
  award(w, old, sid, 1, 1, "Raider", "tmog")
  assertEqual(#old.spoken, 0, "a moment to undo it")
  W.advance(w, 3)
  assertEqual(table.concat(old.spoken, "|"), "RAID: Loot: link goes to Raider.")
  award(w, old, sid, 1, 1, "Raider", "major-upgrade")
  W.advance(w, 3)
  assertEqual(#old.spoken, 1, "same person, other answer: nothing new")
  award(w, new, sid, 1, 1, "Officer")
  W.advance(w, 3)
  assertEqual(table.concat(new.spoken, "|"), "RAID: Loot: link goes to Officer instead of Raider.")
  assertTrue(new.Loot.Undo(sid, 1, 1))
  W.advance(w, 3)
  assertEqual(new.spoken[2], "RAID: Loot: link is no longer Officer's.")
  assertEqual(#old.spoken, 1)
  assertEqual(#raider.spoken, 0)
  -- Another lead changes it before we said it: theirs is the word that stands.
  award(w, old, sid, 1, 2, "Raider")
  award(w, new, sid, 1, 2, "Officer")
  W.advance(w, 3)
  assertEqual(#old.spoken, 1)
  assertEqual(#new.spoken, 3)
end)

test("6.2f chat: a wrong click put right at once isn't said, nor a test, nor with the setting off", function()
  local w, old = raid()
  local sid = open(w, old)
  award(w, old, sid, 1, 1, "Raider")
  assertTrue(old.Loot.Undo(sid, 1, 1))
  award(w, old, sid, 1, 2, "Raider")
  award(w, old, sid, 1, 2, "Officer")
  W.advance(w, 5)
  assertEqual(table.concat(old.spoken, "|"), "RAID: Loot: link goes to Officer.")
  old.Loot.Command("test")
  for _, s in pairs(old.Loot.Sessions()) do
    if s.x then assertTrue(old.Loot.Award(s.id, 1, 1, "testmage-nowhere", "tmog")) end
  end
  W.advance(w, 5)
  assertEqual(#old.spoken, 1, "a test stays here")
  old.RF.Profile.SetOverride("loot.announce", false)
  award(w, old, sid, 2, 1, "Raider", "4p")
  W.advance(w, 5)
  assertEqual(#old.spoken, 1)
end)

test("6.2f chat: in a pull it waits; an instance group has its own chat", function()
  local w, old = raid()
  local sid = open(w, old)
  old.locked = true
  award(w, old, sid, 1, 1, "Raider")
  W.advance(w, 20)
  assertEqual(#old.spoken, 0)
  old.locked = false
  W.advance(w, 6)
  assertEqual(#old.spoken, 1)
  old.env.LE_PARTY_CATEGORY_INSTANCE = 2
  award(w, old, sid, 1, 2, "Raider")
  W.advance(w, 3)
  assertEqual(old.spoken[2], "INSTANCE_CHAT: Loot: link goes to Raider.")
end)

test("6.2f chat: changed right after a pull, the new award still has its moment to be undone (#381 A3)", function()
  local w, old = raid()
  local sid = open(w, old)
  old.locked = true
  award(w, old, sid, 1, 1, "Raider")
  W.advance(w, 6) -- waits; the next try is at 7
  old.locked = false
  award(w, old, sid, 1, 1, "Officer")
  W.advance(w, 1)
  assertEqual(#old.spoken, 0)
  award(w, old, sid, 1, 1, "Raider")
  W.advance(w, 10)
  assertEqual(table.concat(old.spoken, "|"), "RAID: Loot: link goes to Raider.")
end)

-- ---- The window ------------------------------------------------------------

t.mocked(function(env)
  local MRF = env.RF
  local saved = { _G.RoomForty_Data, _G.C_Timer.NewTicker, _G.CheckInteractDistance, _G.InitiateTrade }
  local ticks, cancelled, started, far = {}, 0, {}, false
  _G.RoomForty_Data = W.guildData()
  _G.RoomForty_Data.loot.setup.council = { "tester-area52" }
  _G.C_Timer.NewTicker = function(sec, fn)
    ticks[#ticks + 1] = { sec = sec, fn = fn }
    return { Cancel = function() cancelled = cancelled + 1 end }
  end
  _G.CheckInteractDistance = function() return not far end
  _G.InitiateTrade = function(unit) started[#started + 1] = unit end
  _G.UnitIsGroupLeader = function() return true end
  -- The frame mock runs timers at once; a warning due later must stay waiting.
  local after = _G.C_Timer.After
  _G.C_Timer.After = function(sec, fn) if sec == 0 then fn() end end
  local containers, bag = _G.C_Container, { RING }
  _G.C_Container = {
    GetContainerNumSlots = function(b) return b == 0 and #bag or 0 end,
    GetContainerItemInfo = function(_, slot) return { itemID = 900001, hyperlink = bag[slot] } end,
  }
  for _, file in ipairs({ "Setup", "Session", "Sync", "Items", "Trades" }) do
    assert(loadfile("assets/addon/RoomForty_Loot/" .. file .. ".lua"))()
  end
  local Loot = MRF.Loot
  MRF.SetModuleEnabled("Loot", true)

  test("6.2d window: a card a person with a Trade button, grayed when too far, hidden in a pull", function()
    local now = MRF.ServerTime()
    local Session = Loot.Session
    local s = Session.New("win-1", now - 7200 + 870) -- "14m" also when the second turns over
    Loot.Sessions()["win-1"] = s
    Session.ApplyOpen(s, { b = 1, d = 15, t = s.t, n = 1 }, 1, "tester-area52")
    Session.ApplyItem(s, 1, RING, 2, 2, "tester-area52")
    Session.ApplyAward(s, 1, 2, "tester-nowhere", "tmog", "rf-win-1-1-2", 3, "tester-area52")
    local realRoster = Loot.Roster
    Loot.Roster = function()
      return { ["tester-nowhere"] = { unit = "raid2", name = "Winner", class = "MAGE", online = true } }
    end
    local made
    local shell = MRF.Widgets.CreateWindowShell
    MRF.Widgets.CreateWindowShell = function(opts)
      made = shell(opts)
      return made
    end
    local buttons = {}
    local button = MRF.Widgets.CreateButton
    MRF.Widgets.CreateButton = function(parent, opts)
      local b = button(parent, opts)
      if opts.label == "Trade" then buttons[#buttons + 1] = b end
      return b
    end
    Loot.Trades.Open()
    MRF.Widgets.CreateWindowShell, MRF.Widgets.CreateButton = shell, button
    assertTrue(made:IsShown())
    assertTrue((made._raised or 0) > 0, "in front of /tk")
    assertEqual(made.subtitleText:GetText(), "1 to hand over")
    local card = buttons[1]:GetParent()
    assertEqual(card.name:GetText(), "Winner")
    assertEqual(card.lines[1]:GetText(), "Ring, second copy")
    assertEqual(card.time:GetText(), "about 14m left")
    assertEqual(ticks[1].sec, 0.5)
    assertEqual(buttons[1].label:GetText(), "Trade")
    buttons[1]:Fire("OnClick")
    assertEqual(started[1], "raid2")
    far = true
    ticks[1].fn()
    assertEqual(buttons[1].label:GetText(), "Too far")
    assertFalse(buttons[1]._enabled, "grayed")
    buttons[1]:Fire("OnClick")
    assertEqual(#started, 1)
    made:Fire("OnHide") -- Alt-Z: `IsShown` stays true
    assertEqual(cancelled, 0, "still checking the range when the UI comes back")
    -- Closed while out of sight: WoW sends no second OnHide.
    local onHide = made:GetScript("OnHide")
    made:SetScript("OnHide", nil)
    made:Hide()
    made:SetScript("OnHide", onHide)
    ticks[1].fn()
    assertEqual(cancelled, 1, "the ticker stops itself")
    Loot.Trades.Open()
    cancelled, ticks[1] = 0, ticks[#ticks]
    Loot.Roster = function() return {} end
    ticks[1].fn()
    assertEqual(buttons[1].label:GetText(), "Not here")
    -- On trash the window stays, and says why there is no trading.
    Loot.Roster = function()
      return { ["tester-nowhere"] = { unit = "raid2", name = "Winner", class = "MAGE", online = true } }
    end
    local realLockdown = _G.InCombatLockdown
    _G.InCombatLockdown = function() return true end
    Loot.Trades.OnEvent("PLAYER_REGEN_DISABLED")
    Loot.Trades.Refresh()
    assertTrue(made:IsShown())
    assertEqual(buttons[1].label:GetText(), "In combat")
    assertFalse(Loot.Trades.Start("tester-nowhere"))
    _G.InCombatLockdown = realLockdown
    Loot.Trades.Refresh()
    assertTrue(buttons[1].label:GetText() ~= "In combat")
    MRF.FireCallback("ENCOUNTER_STARTED", {})
    assertFalse(made:IsShown())
    assertEqual(cancelled, 1, "no range checks while hidden")
    Loot.Trades.Open()
    assertFalse(made:IsShown(), "not in a fight")
    Loot.Roster = function()
      return { ["tester-nowhere"] = { unit = "raid2", name = "Winner", class = "MAGE", online = true } }
    end
    far = false
    Session.ApplyAward(s, 1, 1, "tester-nowhere", "tmog", "rf-win-1-1-1", 4, "tester-area52")
    MRF.FireCallback("ENCOUNTER_ENDED", {})
    assertTrue(made:IsShown())
    -- Two owed, one in the bags: that one can still be traded.
    assertEqual(card.lines[1]:GetText(), "Ring, first copy")
    assertEqual(card.lines[2]:GetText(), "Ring, second copy (not in your bags)")
    assertTrue(buttons[1]:IsShown())
    bag[1] = nil
    Loot.Trades.Refresh()
    assertFalse(buttons[1]:IsShown(), "nothing to put in")
    assertEqual(card.holder:GetText(), "Not in your bags")
    assertTrue(card.holder:IsShown())
    made:Hide()
    MRF.FireCallback("ENCOUNTER_STARTED", {})
    MRF.FireCallback("ENCOUNTER_ENDED", {})
    assertFalse(made:IsShown(), "closed stays closed")
    Loot.Roster = realRoster
    Loot.Sessions()["win-1"] = nil
  end)

  test("6.2d window: after a relog into a pull that only the game knows of, it waits too (#351 A2, #356 A2)", function()
    local frame = _G.RoomFortyTradesFrame
    frame:Hide()
    local waits, realAfter, pulling = {}, _G.C_Timer.After, true
    _G.C_Timer.After = function(sec, fn)
      if sec == 1 then waits[#waits + 1] = fn else realAfter(sec, fn) end
    end
    _G.IsEncounterInProgress = function() return pulling end
    Loot.Trades.Open()
    assertFalse(frame:IsShown())
    assertEqual(Loot.Trades.Reach("tester-nowhere", { ["tester-nowhere"] = { unit = "raid2", online = true } }), "busy")
    Loot.Trades.Open()
    assertEqual(#waits, 1, "one look at a time")
    table.remove(waits)()
    assertFalse(frame:IsShown(), "still on")
    pulling = false
    table.remove(waits)()
    assertTrue(frame:IsShown(), "no event said that it is over")
    frame:Hide()
    _G.C_Timer.After, _G.IsEncounterInProgress = realAfter, nil
  end)

  MRF.SetModuleEnabled("Loot", false)
  _G.RoomForty_Data, _G.C_Timer.NewTicker, _G.CheckInteractDistance, _G.InitiateTrade = unpack(saved, 1, 4)
  _G.C_Container = containers
  _G.UnitIsGroupLeader, _G.C_Timer.After = nil, after
end)

test("6.2d ledger: of two awards made at once, the one that lost is marked by who won, should its maker be gone", function()
  local w, old, new, raider = raid()
  local sid = open(w, old)
  assertTrue(old.Loot.Award(sid, 1, 1, key("Raider"), "tmog"))
  w.time = w.time + 1
  local early = w.bus
  w.bus = {}
  assertTrue(new.Loot.Award(sid, 1, 1, key("Officer"), "tmog"))
  w.bus = {} -- Oldlead logs off and never hears this
  local lost = old.Loot.Get(sid).items[1].awards[1].r
  for _, msg in ipairs(early) do W.hear(new, msg) end
  flush(w)
  assertEqual(winner(new, sid, 1, 1), key("Officer"))
  assertTrue(rows(new)[lost] ~= nil and rows(new)[lost].undone)
  assertEqual(count(rows(raider)), 0, "raiders write nothing")
  -- Hearing our own standing award again is no loss.
  local mine = new.Loot.Get(sid).items[1].awards[1]
  W.sendRaw(w, old, "L_AWARD", { s = sid, i = 1, k = 1, c = mine.c, a = mine.a, r = mine.r, q = mine.q - 1 }, new)
  assertFalse(rows(new)[mine.r].undone == true)
end)

test("6.2d ledger: an award that may still come back is never reported as gone", function()
  for _, change in ipairs({ "undo", "new winner", "theirs" }) do
    local w, old, new = raid()
    local sid = open(w, old)
    award(w, change == "theirs" and old or new, sid, 1, 1, "Raider")
    W.advance(w, 3)
    local r = new.Loot.Get(sid).items[1].awards[1].r
    local held = hold(new)
    if change == "undo" then
      assertTrue(new.Loot.Undo(sid, 1, 1))
    else
      assertTrue(new.Loot.Award(sid, 1, 1, key("Officer"), "tmog"))
    end
    flush(w)
    local row = rows(new)[r]
    assertFalse(row ~= nil and row.undone == true, change .. ": a /reload now would delete it for good")
    -- Once it is out, the old one is over.
    held.on = false
    W.advance(w, 5)
    flush(w)
    assertTrue(rows(new)[r] ~= nil and rows(new)[r].undone, change)
  end
end)

test("6.2d ledger: an award whose answer a newer word changed stays, though our older undo of it goes out", function()
  for _, order in ipairs({ "theirs first", "ours first" }) do
    for _, change in ipairs({ "undo", "new winner" }) do
      for _, maker in ipairs({ "old", "new" }) do
        local w, old, new = raid()
        local name = order .. ", " .. change .. ", made by " .. maker
        local sid = open(w, old)
        award(w, maker == "old" and old or new, sid, 1, 1, "Raider", "minor-upgrade")
        W.advance(w, 3)
        local r = new.Loot.Get(sid).items[1].awards[1].r
        local held, theirs = hold(new), hold(old)
        if change == "undo" then
          assertTrue(new.Loot.Undo(sid, 1, 1))
        else
          assertTrue(new.Loot.Award(sid, 1, 1, key("Officer"), "tmog"))
        end
        w.time = w.time + 1
        assertTrue(old.Loot.Award(sid, 1, 1, key("Raider"), "major-upgrade"))
        assertEqual(old.Loot.Get(sid).items[1].awards[1].r, r, "a changed answer keeps the id")
        local first, second = theirs, held
        if order == "ours first" then first, second = held, theirs end
        first.on = false
        W.advance(w, 5)
        second.on = false
        W.advance(w, 5)
        flush(w)
        for _, c in ipairs({ old, new }) do
          assertEqual(winner(c, sid, 1, 1), key("Raider"), name)
          assertFalse(rows(c)[r] ~= nil and rows(c)[r].undone == true, name .. ": it stands, so " .. c.name .. " must not report it gone")
        end
        assertEqual(rows(old)[r].responseId, "major-upgrade", name)
      end
    end
  end
end)

test("6.2d ledger: an award ours would have gone back to is marked once a newer lost one takes its place", function()
  local w, old, new, _, officer = raid()
  local sid = open(w, old)
  assertTrue(old.Loot.Award(sid, 1, 1, key("Raider"), "tmog"))
  local r1 = old.Loot.Get(sid).items[1].awards[1].r
  local first = w.bus
  w.bus = {}
  w.time = w.time + 1
  assertTrue(officer.Loot.Award(sid, 1, 1, key("Officer"), "tmog")) -- without having heard the first
  local r2 = officer.Loot.Get(sid).items[1].awards[1].r
  local second = w.bus
  w.bus = {}
  w.time = w.time + 1
  for _, msg in ipairs(first) do W.hear(new, msg) end
  local held = hold(new)
  assertTrue(new.Loot.Award(sid, 1, 1, key("Newlead"), "tmog"))
  for _, msg in ipairs(second) do W.hear(new, msg) end
  flush(w)
  assertTrue(rows(new)[r1] ~= nil and rows(new)[r1].undone, "nothing goes back to it any more")
  assertFalse(rows(new)[r2] ~= nil and rows(new)[r2].undone == true, "this one may still come back")
  held.on = false
  W.advance(w, 5)
  assertEqual(winner(new, sid, 1, 1), key("Newlead"))
  assertTrue(rows(new)[r1].undone and rows(new)[r2].undone)
end)

test("6.2d trades: a copy promised to one winner is never put into another one's trade", function()
  local w, old = raid()
  local sid = open(w, old)
  give(old, 1, RING, 6000)
  award(w, old, sid, 1, 1, "Raider")
  award(w, old, sid, 1, 2, "Officer")
  show(w, old, "Officer")
  assertEqual(old.slots[1], nil, "Raider's")
  show(w, old, "Raider")
  assertTrue(old.slots[1] ~= nil)
end)

test("6.2d trades: with the loot council off and no loot saved, logging in writes nothing", function()
  local w = W.newWorld()
  local off = { activeProfile = "Default", profiles = { Default = { overrides = { ["modules.Loot.enabled"] = false } } } }
  local c = W.client(w, "Raider", off, true, game, FILES)
  assertFalse(c.Loot.IsEnabled())
  c.RF.FireCallback("CORE_READY")
  W.advance(w, 1)
  local db = c.env.RoomFortyDB
  assertEqual(db.lootWarned, nil)
  assertEqual(db.lootOffered, nil)
end)

test("6.2d trades: a window waiting for the end of a fight stays away once the module is off", function()
  local w, old = raid()
  open(w, old)
  old.RF.FireCallback("ENCOUNTER_STARTED", { encounterId = 3420, encounterName = "Test Boss" })
  old.Loot.Trades.Open()
  assertEqual(said(old, "Trades will open after the pull."), 1)
  old.RF.Profile.SetOverride("modules.Loot.enabled", false)
  local made, real = 0, old.env.CreateFrame
  old.env.CreateFrame = function(...)
    made = made + 1
    return real(...)
  end
  old.RF.FireCallback("ENCOUNTER_ENDED", { encounterId = 3420 })
  assertEqual(made, 0)
  assertEqual(said(old, "Callback ENCOUNTER_ENDED failed"), 0, "and doesn't try to")
end)

test("6.2d ledger: an undone award is marked once a newer lost one takes its place behind the undo", function()
  local w, old, new, _, officer = raid()
  local sid = open(w, old)
  award(w, old, sid, 1, 1, "Raider")
  W.advance(w, 3)
  local r1 = new.Loot.Get(sid).items[1].awards[1].r
  w.time = w.time + 1
  assertTrue(officer.Loot.Award(sid, 1, 1, key("Officer"), "tmog")) -- newer than r1
  local r2 = officer.Loot.Get(sid).items[1].awards[1].r
  local second = w.bus
  w.bus = {}
  w.time = w.time + 1
  local held = hold(new)
  assertTrue(new.Loot.Undo(sid, 1, 1)) -- newer still, and not out yet
  flush(w)
  assertFalse(rows(new)[r1] ~= nil and rows(new)[r1].undone == true, "until then ours may go back to it")
  for _, msg in ipairs(second) do W.hear(new, msg) end
  flush(w)
  assertTrue(rows(new)[r1] ~= nil and rows(new)[r1].undone, "nothing goes back to it any more")
  assertFalse(rows(new)[r2] ~= nil and rows(new)[r2].undone == true, "this one may still come back")
  held.on = false
end)

test("6.2d ledger: a tombstone whose award stands is dropped before the item has a link", function()
  local w, old, new = raid()
  local sid = open(w, old)
  award(w, old, sid, 1, 1, "Raider")
  local r = new.Loot.Get(sid).items[1].awards[1].r
  rows(new)[r] = { rfAwardId = r, undone = true, at = new.RF.ServerTime() }
  new.Loot.Get(sid).items[1].l = nil
  new.Loot.Trades.Reconcile(sid)
  assertEqual(rows(new)[r], nil)
end)

test("6.2d trades: a pull found again after a /reload holds the window back too", function()
  local w, old = raid()
  open(w, old)
  old.RF.FireCallback("ENCOUNTER_RECOVERED", { encounterId = 3420 })
  old.Loot.Trades.Open()
  assertEqual(said(old, "Trades will open after the pull."), 1)
end)
