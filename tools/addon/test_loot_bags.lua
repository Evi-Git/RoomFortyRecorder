-- 6.2 loot: tests for RoomForty_Loot/Bags.lua. Loaded by test_lua.lua.
local t = ...
local test, assertEqual, assertTrue, assertFalse = t.test, t.assertEqual, t.assertTrue, t.assertFalse
local W = t.world
local key = W.key

local FILES = {
  "RoomForty/Theme.lua", "RoomForty/Widgets.lua", "RoomForty_Loot/Rolls.lua", "RoomForty_Loot/Trades.lua",
  "RoomForty_Loot/Bags.lua",
}
local TRADE_TEXT = "You may trade this item with players that were also eligible to loot this item for the next %s."

-- A link as the game has it in the bags: our level and spec in it, and where it dropped.
local function link(id, made, bonus)
  return string.format("|cffa335ee|Hitem:%d::::::::80:70::%s:%s|h[Drop]|h|r", id, made or "", bonus or "")
end
local NORMAL, HEROIC = 3, 5
local RING, TOKEN, CURIO, RECIPE = 900001, 900002, 900040, 900032
local INFO = { -- slot, class, subclass
  [RING] = { "INVTYPE_FINGER", 4, 0 }, [TOKEN] = { "", 15, 0 }, [CURIO] = { "", 5, 2 }, [RECIPE] = { "", 9, 0 },
}

local function idOf(item) return tonumber(string.match(tostring(item), "item:(%d+)")) end

local function game(env, c)
  c.bag, c.listening, c.tickers = {}, {}, {}
  env.CreateFrame = function(...)
    local f = _G.CreateFrame(...)
    f.RegisterEvent = function(_, e) c.listening[e] = true end
    f.UnregisterEvent = function(_, e) c.listening[e] = nil end
    return f
  end
  local After = env.C_Timer.After
  env.C_Timer = { After = After, NewTicker = function(sec, fn)
    local ticker = { sec = sec, fn = fn }
    ticker.Cancel = function() ticker.cancelled = true end
    c.tickers[#c.tickers + 1] = ticker
    return ticker
  end }
  env.BIND_TRADE_TIME_REMAINING = TRADE_TEXT
  env.IsInInstance = function() return true, "raid" end
  env.GetInstanceInfo = function() return "Raid", "raid", c.difficulty or 15 end
  env.C_Item = {
    GetItemInfo = function(item) return "Item " .. idOf(item), "link", 4 end,
    GetItemInfoInstant = function(item)
      local i = INFO[idOf(item)]
      if i then return idOf(item), "", "", i[1], 1, i[2], i[3] end
    end,
    GetDetailedItemLevelInfo = function(item) return tonumber(string.match(item, ":::?(%d+)|h") or string.match(item, ":(%d+)$")) or 700 end,
  }
  env.C_Container = {
    GetContainerNumSlots = function(bag) return bag == 0 and 60 or 0 end,
    GetContainerItemInfo = function(_, slot)
      local b = c.bag[slot]
      if b then return { itemID = idOf(b.link), hyperlink = b.link, isBound = b.bound, quality = b.quality } end
    end,
  }
  env.C_TooltipInfo = { GetBagItem = function(_, slot)
    if c.unreadable then return nil end
    local b, lines = c.bag[slot], { { leftText = "Drop" } }
    if b and b.min then
      lines[2] = { leftText = string.format(TRADE_TEXT, math.floor(b.min / 60) .. " hour " .. b.min % 60 .. " min") }
    end
    return { lines = lines }
  end }
  env.RoomForty_Data.loot.items[RING].encounterId = 3001
  env.RoomForty_Data.loot.items[TOKEN].encounterId = 3002
end

local function give(c, slot, l, min, more)
  local b = { link = l, min = min, bound = true, quality = 4 }
  for k, v in pairs(more or {}) do b[k] = v end
  c.bag[slot] = b
end

local function names(c)
  local out = {}
  for _, row in ipairs((c.Loot.Bags.List())) do
    out[#out + 1] = idOf(row.l) .. (row.asked and "?" or "") .. (row.on and "+" or "-")
  end
  return table.concat(out, " ")
end

local function sessions(c)
  local out = {}
  for _, s in pairs(c.Loot.Sessions()) do out[#out + 1] = s end
  table.sort(out, function(a, b)
    if a.b ~= b.b then return a.b < b.b end
    return a.d < b.d
  end)
  return out
end

local function said(c, text)
  local n = 0
  for _, line in ipairs(c.chat) do
    if string.find(line, text, 1, true) then n = n + 1 end
  end
  return n
end

local function click(button) button:Fire("OnClick", "LeftButton") end

-- As in test_loot_popup.lua: one run of the mocked game for all of them.
local scenes = {}
local function test_(name, fn) scenes[#scenes + 1] = { name = name, fn = fn } end

test_("6.2e bags: only drops that can still be traded, the least time first", function(_, lead)
  give(lead, 1, link(RING, HEROIC), 90)
  give(lead, 2, link(TOKEN, HEROIC), 20)
  give(lead, 3, link(RING, HEROIC, 650), nil) -- ours for good
  give(lead, 4, link(RING, HEROIC, 651), 30, { quality = 3 })
  give(lead, 5, link(RING, HEROIC, 652), nil, { bound = false }) -- bought
  give(lead, 6, link(CURIO), 45)
  give(lead, 7, link(RECIPE), 50) -- listed, but not for the council unless ticked
  assertEqual(names(lead), "900002+ 900040+ 900032- 900001+")
end)

test_("6.2e bags: asks about all of them, each boss and difficulty as it dropped", function(w, lead, raider)
  give(lead, 1, link(RING, NORMAL), 20)
  give(lead, 2, link(RING, HEROIC), 90)
  give(lead, 3, link(RING, HEROIC), 80)
  give(lead, 4, link(TOKEN, HEROIC), 70)
  give(lead, 5, link(CURIO), 60)
  assertEqual(lead.Loot.Bags.Ask(), 5)
  W.advance(w, 5)
  local list = sessions(raider)
  local got = {}
  for _, s in ipairs(list) do
    got[#got + 1] = s.b .. "/" .. s.d .. "=" .. idOf(s.items[1].l) .. "x" .. s.items[1].c .. "/" .. s.n
  end
  -- The curio's link doesn't say, so it takes the raid's difficulty.
  assertEqual(table.concat(got, " "), "0/15=900040x1/1 3001/14=900001x1/1 3001/15=900001x2/1 3002/15=900002x1/1")
  assertEqual(list[1].t, sessions(lead)[1].t, "raiders get the full time to answer")
  assertEqual(names(lead), "", "none is asked about twice")
  assertEqual(lead.Loot.Bags.Ask(), 0)
  assertEqual(#sessions(lead), 4)
  assertEqual(said(lead, "Asked the raid about 5 drop(s)"), 1)
end)

test_("6.2e bags: everyone hears when the first of them runs out, late joiners too", function(w, lead, raider)
  give(lead, 1, link(RING, HEROIC), 20)
  give(lead, 2, link(RING, HEROIC), 50)
  local due = w.time + 20 * 60
  lead.Loot.Bags.Ask()
  W.advance(w, 2)
  assertEqual(sessions(raider)[1].e, due)
  raider.RF.Profile.GetDB().lootSessions = {}
  raider.RF.Comms.Send("L_SYNC", {})
  W.advance(w, 40)
  assertEqual(sessions(raider)[1].e, due)
  -- Whoever takes over leading loot sees the real time, not two hours from now.
  assertTrue(lead.Loot.Award(sessions(lead)[1].id, 1, 1, key("Raider"), "tmog"))
  w.leader = "Newlead"
  w.assist = { Oldlead = true, Officer = true }
  W.advance(w, 3)
  assertEqual(w.clients[2].Loot.Trades.Owed()[1].deadline, due)
end)

test_("6.2e bags: a drop the council has isn't listed; one nobody got is, not ticked", function(w, lead)
  give(lead, 1, link(RING, HEROIC), 60) -- of another kill, never up
  give(lead, 2, link(RING, HEROIC), 110)
  give(lead, 3, link(TOKEN, HEROIC), 110)
  local l = lead.Loot.Rolls.ItemString(link(RING, HEROIC))
  local token = lead.Loot.Rolls.ItemString(link(TOKEN, HEROIC))
  w.time = w.time - 600
  local sid = assert(lead.Loot.Open({ b = 3001, d = 15, items = { { l = l }, { l = token } } }))
  w.time = w.time + 600
  assertEqual(names(lead), "900001+")
  assertEqual(math.floor((lead.Loot.Bags.List()[1].deadline - w.time) / 60), 60, "the one never up is left")
  lead.Loot.Award(sid, 1, 1, key("Raider"), "tmog")
  assertEqual(names(lead), "900001+", "owed to a raider")
  lead.Loot.SetItemState(sid, 2, "skip")
  assertEqual(names(lead), "900001+ 900002?-")
  lead.Loot.Given(sid, 1, 1)
  lead.bag[2] = nil
  assertEqual(names(lead), "900001+ 900002?-", "handed over: no longer counted against the other")
end)

test_("6.2e bags: a test, someone else's or last night's session hides nothing", function(w, lead)
  give(lead, 1, link(RING, HEROIC), 110)
  local l = lead.Loot.Rolls.ItemString(link(RING, HEROIC))
  assert(lead.Loot.Open({ x = true, items = { { l = l } } }))
  assert(w.clients[2].Loot.Open({ b = 1, d = 15, items = { { l = l } } }))
  W.advance(w, 1)
  assertEqual(names(lead), "900001+")
  w.time = w.time - 20 * 3600
  assert(lead.Loot.Open({ b = 1, d = 15, items = { { l = l } } }))
  w.time = w.time + 20 * 3600
  assertEqual(names(lead), "900001+")
end)

test_("6.2e bags: more drops than one session holds go in a second one", function(_, lead)
  for n = 1, 41 do give(lead, n, link(RING, HEROIC, 600 + n), 60) end
  for n = 42, 53 do give(lead, n, link(TOKEN, HEROIC), 60) end
  assertEqual(lead.Loot.Bags.Ask(), 53)
  local sizes = {}
  for _, s in ipairs(sessions(lead)) do
    for _, item in ipairs(s.items) do
      sizes[s.b] = (sizes[s.b] or 0) + item.c
      assertTrue(item.c <= 10)
    end
    assertTrue(#s.items <= 40)
  end
  assertEqual(sizes[3001], 41)
  assertEqual(sizes[3002], 12)
end)

test_("6.2e bags: only who may start loot can ask, and it says so", function(w, lead, raider)
  raider.Loot.Command("bags")
  assertEqual(raider.Loot.Bags.ui, nil)
  assertEqual(said(raider, "Only a council member with lead or assist"), 1)
  give(lead, 1, link(RING, HEROIC), 60)
  lead.Loot.Command("bags")
  w.leader, w.assist = "Newlead", {}
  click(lead.Loot.Bags.ui.ask)
  assertEqual(#sessions(lead), 0)
  assertEqual(said(lead, "Only a council member with lead or assist can start loot"), 1)
  assertEqual(names(lead), "900001+", "still there to ask about")
  lead.RF.SetModuleEnabled("Loot", false)
  lead.Loot.Command("bags")
  assertEqual(said(lead, "The loot council is off"), 1)
end)

test_("6.2e bags: the window ticks, asks and closes itself", function(w, lead)
  give(lead, 1, link(RING, HEROIC), 90)
  give(lead, 2, link(TOKEN, HEROIC), 20)
  lead.Loot.Command("bags")
  local ui = lead.Loot.Bags.ui
  assertTrue(ui.frame:IsShown())
  assertTrue((ui.frame._raised or 0) > 0, "in front of /tk")
  assertEqual(ui.frame.subtitleText:GetText(), "2 you can still trade")
  assertEqual(ui.rows[1].time:GetText(), "20m left")
  assertEqual(ui.ask.label:GetText(), "Ask the raid (2)")
  click(ui.rows[1])
  assertFalse(ui.rows[1].tick:IsShown())
  assertEqual(ui.ask.label:GetText(), "Ask the raid (1)")
  click(ui.ask)
  assertEqual(#sessions(lead), 1)
  assertTrue(ui.frame:IsShown(), "the other one is still there")
  assertEqual(ui.frame.subtitleText:GetText(), "1 you can still trade")
  assertFalse(ui.rows[1].tick:IsShown(), "left out on purpose, so it stays out")
  click(ui.all)
  assertEqual(ui.ask.label:GetText(), "Ask the raid (1)")
  click(ui.all)
  assertEqual(ui.ask.label:GetText(), "Ask the raid")
  assertFalse(ui.ask._enabled)
  click(ui.ask)
  assertEqual(#sessions(lead), 1, "nothing ticked, nothing asked")
  click(ui.all)
  click(ui.ask)
  assertFalse(ui.frame:IsShown())
  assertEqual(#sessions(lead), 2)
  assertEqual(lead.listening.BAG_UPDATE_DELAYED, nil, "closed: nothing left running")
  assertTrue(lead.tickers[1].cancelled)
  W.advance(w, 1)
end)

test_("6.2e bags: hidden in a pull and back after it; says when the game doesn't tell the time", function(_, lead)
  give(lead, 1, link(RING, HEROIC), 90)
  lead.unreadable = true
  lead.Loot.Command("bags")
  local ui = lead.Loot.Bags.ui
  assertTrue(string.find(ui.note:GetText(), "/tk loot add", 1, true) ~= nil)
  assertFalse(ui.ask._enabled)
  lead.unreadable = false
  lead.RF.FireCallback("ENCOUNTER_STARTED", { encounterId = 1, encounterName = "One" })
  assertFalse(ui.frame:IsShown())
  lead.Loot.Command("bags")
  assertFalse(ui.frame:IsShown())
  lead.RF.FireCallback("ENCOUNTER_ENDED", { encounterId = 1 })
  assertTrue(ui.frame:IsShown())
  assertEqual(ui.note:GetText(), "")
  assertEqual(ui.rows[1].name:GetText(), "Item 900001")
end)

test_("6.2e bags: a new copy isn't hidden by an older one we kept or that ran out (#380 A1)", function(w, lead)
  local l = lead.Loot.Rolls.ItemString(link(TOKEN, HEROIC))
  local now = w.time
  local function opened(ago, items)
    w.time = now - ago * 60
    local sid = assert(lead.Loot.Open({ b = 3002, d = 15, items = items or { { l = l } } }))
    w.time = now
    return sid
  end
  give(lead, 1, link(TOKEN, HEROIC), 115) -- just dropped
  local kept = opened(30)
  lead.Loot.Award(kept, 1, 1, key("Oldlead"), "4p") -- ours, and used at once
  assertEqual(names(lead), "900002+")
  lead.Loot.SetItemState(opened(180), 1, "skip")
  assertEqual(names(lead), "900002+", "nor unticked by one nobody got hours ago")
  give(lead, 2, link(TOKEN, HEROIC), 91) -- the tooltip rounds: still the one in the session
  assertEqual(names(lead), "900002+")
  assertEqual(math.floor((lead.Loot.Bags.List()[1].deadline - now) / 60), 115)
end)

test_("6.2e bags: a Heroic copy in a session doesn't hide a Normal one, whatever the level says (#380 A1)", function(_, lead)
  lead.env.C_Item.GetDetailedItemLevelInfo = function() return nil end
  give(lead, 1, link(TOKEN, NORMAL), 118)
  assert(lead.Loot.Open({ b = 3002, d = 15, items = { { l = lead.Loot.Rolls.ItemString(link(TOKEN, HEROIC)) } } }))
  assertEqual(names(lead), "900002+")
end)

test_("6.2e bags: a pull stops it all, also while Alt-Z hides the whole UI (#380 A2)", function(_, lead)
  give(lead, 1, link(RING, HEROIC), 90)
  for _, how in ipairs({ "pull", "closed" }) do
    lead.Loot.Command("bags")
    local f, ticker = lead.Loot.Bags.ui.frame, lead.tickers[#lead.tickers]
    f:Fire("OnHide") -- Alt-Z: `IsShown` stays true
    assertFalse(ticker.cancelled == true, how)
    -- From here WoW sends no second OnHide.
    local onHide = f:GetScript("OnHide")
    f:SetScript("OnHide", nil)
    if how == "pull" then
      lead.RF.FireCallback("ENCOUNTER_STARTED", { encounterId = 1, encounterName = "One" })
    else
      f:Hide()
      ticker.fn()
    end
    f:SetScript("OnHide", onHide)
    assertTrue(ticker.cancelled, how)
    assertEqual(lead.listening.BAG_UPDATE_DELAYED, nil, how)
    if how == "pull" then
      lead.RF.FireCallback("ENCOUNTER_ENDED", { encounterId = 1 })
      assertTrue(f:IsShown())
      assertTrue(lead.listening.BAG_UPDATE_DELAYED, "running again")
      f:Hide()
    end
  end
end)

test_("6.2e bags: a raid's later bosses have numbers of their own in the link (#380 A3)", function(_, lead)
  local got = {}
  for _, made in ipairs({ 82, 89, 93, 84, 91, 95, 85, 92, 96, 83 }) do
    got[#got + 1] = tostring(lead.Loot.Bags.Difficulty(lead.Loot.Rolls.ItemString(link(RING, made))))
  end
  assertEqual(table.concat(got, " "), "14 14 14 15 15 15 16 16 16 nil")
end)

test_("6.2e bags: loot off closes it; the command brings it back on the screen (#380 A4)", function(_, lead)
  give(lead, 1, link(RING, HEROIC), 90)
  lead.Loot.Command("bags")
  local f, home = lead.Loot.Bags.ui.frame, 0
  local goHome = f.GoHome
  f.GoHome = function(self)
    home = home + 1
    return goHome(self)
  end
  lead.Loot.Command("bags")
  assertEqual(home, 1)
  lead.RF.FireCallback("ENCOUNTER_STARTED", { encounterId = 1, encounterName = "One" })
  lead.RF.FireCallback("ENCOUNTER_ENDED", { encounterId = 1 })
  assertEqual(home, 1, "after a pull it's where you put it")
  lead.RF.SetModuleEnabled("Loot", false)
  assertFalse(f:IsShown())
  assertEqual(lead.listening.BAG_UPDATE_DELAYED, nil)
  assertTrue(lead.tickers[#lead.tickers].cancelled)
end)

test_("6.2e bags: closing it forgets what you unticked, a pull doesn't (#380 A5)", function(_, lead)
  give(lead, 1, link(RING, HEROIC), 90)
  lead.Loot.Command("bags")
  click(lead.Loot.Bags.ui.rows[1])
  assertEqual(names(lead), "900001-")
  lead.RF.FireCallback("ENCOUNTER_STARTED", { encounterId = 1, encounterName = "One" })
  lead.RF.FireCallback("ENCOUNTER_ENDED", { encounterId = 1 })
  assertEqual(names(lead), "900001-")
  lead.Loot.Bags.ui.frame:Hide()
  assertEqual(names(lead), "900001+")
end)

t.mocked(function()
  for _, s in ipairs(scenes) do
    test(s.name, function()
      local w, lead, _, raider = W.raid(game, FILES)
      s.fn(w, lead, raider)
    end)
  end
end)
