-- 6.2 loot: tests for RoomForty_Loot/Rolls.lua. Loaded by test_lua.lua.
-- Each simulated raider has a made-up copy of the game's roll API: rolls show
-- up, a bind-on-pickup roll asks to be confirmed, and once the "server" has the roll
-- the window closes: for a Need without CANCEL_LOOT_ROLL, else maybe before RollOnLoot
-- returns. What was rolled is in the game's loot history.
local t = ...
local test, assertEqual, assertTrue, assertFalse = t.test, t.assertEqual, t.assertTrue, t.assertFalse
local W = t.world
local key = W.key

local ROLLS = "RoomForty_Loot/Rolls.lua"
local FILES = { ROLLS, "RoomForty_Loot/Check.lua" }

--- A link as `viewer` sees it: the link level and spec are the viewer's own.
local function link(id, level, spec)
  return "|cffa335ee|Hitem:" .. id .. "::::::::" .. (level or 90) .. ":" .. (spec or 62)
    .. "::4:2:100:200|h[Thing " .. id .. "]|h|r"
end
local function plain(id) return "item:" .. id .. "::::::::::" .. ":4:2:100:200" end

local RING, TOKEN, HELM = 900001, 900002, 900010
local ITEMS = { -- id -> quality, equipLoc
  [RING] = { 4, "INVTYPE_FINGER" }, [TOKEN] = { 4, "" }, [HELM] = { 4, "INVTYPE_HEAD" },
  [900020] = { 3, "INVTYPE_HEAD" }, [900021] = { 4, "" }, [900022] = { 4, "INVTYPE_NON_EQUIP_IGNORE" },
  [900030] = { 4, "", 15, 0 }, [900031] = { 4, "", 5, 2 }, -- tokens the guild data doesn't have
  [900032] = { 4, "", 15, 5 }, [900033] = { 3, "", 15, 0 }, -- a mount, rare junk
}

local BOSSES = { { "First", 3420 }, { "Second", 3421 }, { "Third", 3422 } }

--- `c.killed["id-difficulty"]` is a boss that character killed this week.
local function game(env, c)
  c.rolls, c.items, c.confirms, c.hidden, c.killed = {}, {}, {}, {}, {}
  c.instance, c.difficulty, c.confirmNeeded, c.ack = "raid", 15, true, true
  c.frames = {}
  env.CreateFrame = function()
    local f = { events = {} }
    function f:RegisterEvent(e) self.events[e] = true end
    function f:UnregisterEvent(e) self.events[e] = nil end
    function f:SetScript(_, fn) self.fn = fn end
    c.frames[#c.frames + 1] = f
    return f
  end
  function c.fire(event, ...)
    for _, f in ipairs(c.frames) do
      if f.events[event] and f.fn then f.fn(f, event, ...) end
    end
  end
  env.IsInInstance = function() return c.instance ~= nil, c.instance or "none" end
  env.GetInstanceInfo = function() return "Somewhere", c.instance or "none", c.difficulty, "", 30, 0, true, 2900, 20 end
  env.C_EncounterJournal = { GetInstanceForGameMap = function(map) return map == 2900 and 1300 or nil end }
  env.EJ_GetEncounterInfoByIndex = function(i, instance)
    local boss = instance == 1300 and BOSSES[i]
    if boss then return boss[1], "", 2600 + i, 1, "", 1300, boss[2], 2900 end
  end
  env.C_RaidLocks = { IsEncounterComplete = function(map, id, difficulty)
    return map == 2900 and c.locks == true and c.killed[id .. "-" .. difficulty] == true
  end }
  env.RequestRaidInfo = function()
    env.C_Timer.After(0.5, function()
      c.locks = true
      c.fire("UPDATE_INSTANCE_INFO")
    end)
  end
  env.C_Item = {
    GetItemInfo = function(item)
      local id = tonumber(string.match(item, "item:(%d+)"))
      if ITEMS[id] then return "Thing " .. id, link(id), ITEMS[id][1] end
    end,
    GetItemInfoInstant = function(item)
      local id = tonumber(string.match(item, "item:(%d+)"))
      return id, "", "", ITEMS[id] and ITEMS[id][2] or "", 1, ITEMS[id] and ITEMS[id][3] or 4, ITEMS[id] and ITEMS[id][4] or 0
    end,
  }
  env.GetLootRollItemLink = function(id) return c.items[id] and c.items[id].link end
  env.GetLootRollItemInfo = function(id)
    local r = c.items[id]
    if not r then return end
    return "icon", r.name, 1, r.quality, true, r.need, r.greed, false, 0, 0, 0, 0, r.transmog
  end
  env.GetActiveLootRollIDs = function()
    local ids = {}
    for id, r in pairs(c.items) do
      if not r.answered then ids[#ids + 1] = id end
    end
    table.sort(ids)
    return ids
  end
  env.GetLootRollTimeLeft = function() return 60000 end
  local STATE = { [0] = 5, [1] = 0, [2] = 3, [4] = 2 } -- roll type -> EncounterLootDropRollState
  function c.land(id, rollType) -- the server has it
    c.items[id].state = STATE[rollType]
    c.fire("LOOT_HISTORY_UPDATE_DROP", 3420, id)
  end
  env.C_LootHistory = {
    GetLootHistoryTime = function() return math.floor(c.world.clock * 1000) end,
    GetAllEncounterInfos = function() return { { encounterID = 3420 } } end,
    GetSortedDropsForEncounter = function()
      local drops = {}
      for id, r in pairs(c.items) do
        drops[#drops + 1] = { lootListKey = r.key or id, itemHyperlink = r.link, playerRollState = r.state or 4,
          startTime = r.at or c.world.clock * 1000, duration = 60000 }
      end
      return drops
    end,
  }
  local function registered(id, rollType)
    c.items[id].answered = true
    if rollType == 1 and not c.offspec then
      env.C_Timer.After(0.1, function() c.fire("MAIN_SPEC_NEED_ROLL", id, 55, true) end)
    elseif c.syncClose then
      c.fire("CANCEL_LOOT_ROLL", id)
    else
      env.C_Timer.After(0, function() c.fire("CANCEL_LOOT_ROLL", id) end)
    end
    if not c.lost then env.C_Timer.After(0.1, function() if c.items[id] then c.land(id, rollType) end end) end
  end
  env.RollOnLoot = function(id, rollType)
    c.rolls[#c.rolls + 1] = id .. ":" .. rollType
    local r = c.items[id]
    if not r or not c.ack then return end
    if rollType ~= 0 and c.confirmNeeded then
      env.C_Timer.After(0, function() c.fire("CONFIRM_LOOT_ROLL", id, rollType) end)
    else
      registered(id, rollType)
    end
  end
  env.ConfirmLootRoll = function(id, rollType)
    c.confirms[#c.confirms + 1] = id .. ":" .. rollType
    registered(id, rollType)
  end
  env.StaticPopup_Hide = function(which, id) c.hidden[#c.hidden + 1] = which .. ":" .. id end
  env.hooksecurefunc = function(name, fn)
    local original = env[name]
    env[name] = function(...)
      original(...)
      fn(...)
    end
  end
end

--- A roll window for `id` shows on each of `who`. `o`: need, greed, transmog,
--- quality, name, link.
local function drop(who, id, itemId, o)
  o = o or {}
  for n, c in ipairs(who) do
    local need = o.need
    if need == nil then need = true end
    c.items[id] = {
      link = o.link or link(itemId, 80 + n, 60 + n), name = o.name or "Thing",
      quality = o.quality or (ITEMS[itemId] and ITEMS[itemId][1]) or 4,
      need = need, greed = o.greed or false, transmog = o.transmog or false,
    }
  end
  for _, c in ipairs(who) do
    c.items[id].at = c.world.clock * 1000
    c.fire("START_LOOT_ROLL", id, 60000)
  end
end

local function kill(who, encounter)
  for _, c in ipairs(who) do
    c.RF.FireCallback("ENCOUNTER_ENDED", { encounterId = encounter, difficultyId = 15, success = true })
  end
end

--- `trust`: the raid knows that the leader's addon rolls for it, and passes at once.
--- Without, as with a leader on an older addon: it waits for word of each roll.
local function raid(trust)
  local w, old, new, raider, officer = W.raid(game, FILES)
  if trust then
    W.advance(w, 3)
    w.log = {}
  else
    for _, c in ipairs(w.clients) do
      c.Loot.RealLeaderRuns, c.Loot.LeaderRuns = c.Loot.LeaderRuns, function() return false end
    end
  end
  old.RF.Profile.SetOverride("loot.run", true)
  return w, old, new, raider, officer, { old, new, raider, officer }
end

local function list(v) return table.concat(v, " ") end

local function sessions(c)
  local out = {}
  for _, s in pairs(c.Loot.Sessions()) do out[#out + 1] = s end
  table.sort(out, function(a, b) return a.open.q < b.open.q end)
  return out
end

local function contents(s)
  local out = {}
  for i = 1, #s.items do out[i] = string.match(s.items[i].l, "item:(%d+)") .. "x" .. s.items[i].c end
  return table.concat(out, " ")
end

local function said(c, text)
  local n = 0
  for _, m in ipairs(c.chat) do
    if string.find(m, text, 1, true) then n = n + 1 end
  end
  return n
end

local function rollWords(w)
  local n = 0
  for _, m in ipairs(w.log) do
    if string.find(m.wire, "|L_ROLL|", 1, true) then n = n + 1 end
  end
  return n
end

--- Back after a /reload: same saved variables, the same roll windows still up.
local function reload(w, c, keep)
  for i, other in ipairs(w.clients) do
    if other == c then table.remove(w.clients, i) break end
  end
  local back = W.client(w, c.name, c.env.RoomFortyDB, true, game, FILES)
  back.items = keep and c.items or {}
  back.Loot.LeaderRuns = function() return false end
  back.Loot:OnEnable()
  back.RF.FireCallback("CORE_READY")
  return back
end

test("6.2 rolls: an item string has no viewer level or spec in it, and junk text is no item", function()
  local c = W.client(W.newWorld(), "Raider", nil, nil, game, { ROLLS })
  local s = c.Loot.Rolls.ItemString
  assertEqual(s(link(RING, 80, 62)), plain(RING))
  assertEqual(s(link(RING, 90, 270)), plain(RING))
  assertEqual(s("item:5"), "item:5")
  assertEqual(s("hello"), nil)
  assertEqual(s("|Hspell:5|h[x]|h"), nil)
  assertEqual(s("item:1:" .. string.rep("2", 250)), nil, "over 200 bytes")
  local secret = link(RING)
  c.RF.IsSecret = function(v) return v == secret end
  assertEqual(s(secret), nil, "a secret link is not read")
end)

test("6.2 rolls: the leader rolls Need, else Greed, else Transmog, and confirms only their own rolls", function()
  local w, old = raid()
  drop({ old }, 1, RING, { need = true, greed = true, transmog = true })
  drop({ old }, 2, HELM, { need = false, greed = true, transmog = true })
  drop({ old }, 3, TOKEN, { need = false, transmog = true })
  assertEqual(list(old.rolls), "1:1 2:2 3:4")
  W.advance(w, 3)
  assertEqual(list(old.confirms), "1:1 2:2 3:4")
  assertTrue(said(old, "can't win") == 0)
  assertTrue(#old.hidden >= 3, "the game's own dialog is closed")
  old.confirmNeeded = false
  old.ack = false
  drop({ old }, 8, 900020) -- junk: up, but not rolled by us
  drop({ old }, 9, RING) -- ours, still waiting
  old.fire("CONFIRM_LOOT_ROLL", 8, 1)
  old.fire("CONFIRM_LOOT_ROLL", 9, 2)
  assertEqual(#old.confirms, 3, "a roll we didn't make, or another type, is left to the player")
  old.fire("CONFIRM_LOOT_ROLL", 9, 1)
  assertEqual(old.confirms[4], "9:1")
end)

test("6.2 rolls: with the leader's addon running, raiders pass at once and without word of each roll", function()
  local w, old, new, raider, officer, all = raid(true)
  drop(all, 1, RING)
  drop(all, 2, RING)
  drop(all, 3, TOKEN)
  drop(all, 4, 900020) -- junk: nobody rolls on it for the guild
  W.advance(w, 0)
  for _, c in ipairs({ new, raider, officer }) do
    assertEqual(#c.rolls, 0, "the game's window opens first")
    for _, timer in ipairs(c.timers) do if timer.at <= w.clock then timer.fn() end end
    assertEqual(list(c.rolls), "1:0 2:0 3:0", c.name)
  end
  W.advance(w, 15)
  assertEqual(list(old.rolls), "1:1 2:1 3:1")
  assertEqual(list(raider.rolls), "1:0 2:0 3:0", "once")
  assertEqual(#sessions(old), 1)
  assertEqual(contents(sessions(old)[1]), "900001x2 900002x1")
end)

test("6.2 rolls: a tier token of an older raid is the council's too, mounts and junk aren't (12-30)", function()
  local w, old, _, raider, _, all = raid(true)
  for i = 0, 3 do drop(all, 1 + i, 900030 + i, { need = false, greed = true }) end
  W.advance(w, 15)
  assertEqual(list(old.rolls), "1:2 2:2")
  assertEqual(list(raider.rolls), "1:0 2:0")
  assertEqual(contents(sessions(raider)[1]), "900030x1 900031x1")
  assertTrue(raider.Loot.Items.Describe(plain(900030)).token)
end)

test("6.2 rolls: raiders don't pass at once for a leader who can't roll for them", function()
  local cases = {
    off = function(_, old) old.RF.SetModuleEnabled("Loot", false) end,
    switch = function(_, old) old.RF.Profile.SetOverride("loot.run", false) end,
    offline = function(w) w.offline.Oldlead = true end,
    far = function(_, _, raider) raider.env.UnitIsVisible = function() return false end end,
    pug = function(w) w.strangers = { Raider = true, Officer = true } end,
  }
  for name, change in pairs(cases) do
    local w, old, _, raider = raid(true)
    assertTrue(raider.Loot.LeaderRuns(), name)
    change(w, old, raider)
    W.advance(w, 3)
    assertFalse(raider.Loot.LeaderRuns(), name)
    old.ack = false
    drop({ raider }, 1, RING)
    W.advance(w, 15)
    assertEqual(list(raider.rolls), "", name)
  end
  -- Nor for a new leader who hasn't said so yet, and then they do.
  local w, _, new, raider = raid(true)
  w.leader, w.assist = "Newlead", { Oldlead = true }
  assertFalse(raider.Loot.LeaderRuns())
  new.Loot.OnRosterUpdate()
  W.advance(w, 2)
  assertTrue(raider.Loot.LeaderRuns())
end)

test("6.2 rolls: a leader who comes back with their addon off isn't trusted any more (#378 C1)", function()
  for _, how in ipairs({ "reload", "rejoin", "offline" }) do
    local w, old, _, raider = raid(true)
    assertTrue(raider.Loot.LeaderRuns(), how)
    if how == "reload" then
      -- Switched off in a fight: the word of it was never sent.
      old.RF.Profile.GetDB().profiles[old.RF.Profile.GetActiveProfileName()].overrides["loot.run"] = false
      reload(w, old)
    elseif how == "rejoin" then
      w.group = { "Newlead", "Raider", "Officer" }
      raider.Loot.OnRosterUpdate()
      w.group = { "Oldlead", "Newlead", "Raider", "Officer" }
    else
      w.offline.Oldlead = true
      raider.Loot.OnRosterUpdate()
      w.offline.Oldlead = nil
    end
    W.advance(w, 3)
    assertFalse(raider.Loot.LeaderRuns(), how)
  end
end)

test("6.2 rolls: rolling switched off in a fight, then loot: the raid still hears it (#378 A1)", function()
  local w, old, _, raider = raid(true)
  old.RF.Comms.SetInEncounter(true)
  old.RF.Profile.SetOverride("loot.run", false)
  old.RF.SetModuleEnabled("Loot", false)
  W.advance(w, 3)
  assertTrue(raider.Loot.LeaderRuns(), "nothing leaves in a fight")
  old.RF.Comms.SetInEncounter(false)
  W.advance(w, 3)
  assertFalse(raider.Loot.LeaderRuns())
end)

test("6.2 rolls: a ready check asks anew whether the leader's addon rolls (#378 A1)", function()
  local w, old, _, raider = raid(true)
  local function readyCheck()
    for _, c in ipairs(w.clients) do c.fire("READY_CHECK") end
  end
  -- A plan is still going out, one packet at a time: the word goes first.
  old.budget = 0
  for i = 1, 40 do old.RF.Comms.Send("PLAN_PUSH", { i = i }) end
  local throttled = old.env.C_ChatInfo.SendAddonMessage
  old.env.C_ChatInfo.SendAddonMessage = function(...)
    old.budget = math.min(old.budget, 1)
    return throttled(...)
  end
  readyCheck()
  assertFalse(raider.Loot.LeaderRuns())
  W.advance(w, 4)
  assertTrue(old.RF.Comms.GetQueueLength() > 20, "the plan is not out yet")
  assertTrue(raider.Loot.LeaderRuns())
  -- Taken off the game's addon list, then a /reload: still in the raid, and silent.
  for i, c in ipairs(w.clients) do
    if c == old then table.remove(w.clients, i) break end
  end
  readyCheck()
  W.advance(w, 4)
  assertFalse(raider.Loot.LeaderRuns())
end)

local NO_WORD = "No word that the loot leader rolled"

--- A raid that can do a ready check.
local function savedRaid()
  local w, old, new, raider, officer = W.raid(game, FILES)
  for _, c in ipairs(w.clients) do
    c.RF.ReadyCheck = { RunVersionCheck = function() end, GetActiveVersionReqId = function() end }
  end
  old.RF.Profile.SetOverride("loot.run", true)
  W.advance(w, 3)
  return w, old, new, raider, officer, { old, new, raider, officer }
end

local function readyCheck(w)
  for _, c in ipairs(w.clients) do
    c.fire("READY_CHECK")
    c.RF.FireCallback("READY_CHECK_STARTED")
  end
  W.advance(w, 8)
end

test("6.2 rolls: nobody passes on trust where the leader was saved to the boss (#378 C3)", function()
  local w, old, new, raider, officer, all = savedRaid()
  old.killed["3421-15"] = true
  old.fire("UPDATE_INSTANCE_INFO") -- the game has read the lockouts
  W.advance(w, 1)
  kill(all, 3420)
  drop(all, 1, RING)
  W.deliver(w)
  W.advance(w, 1)
  assertEqual(list(raider.rolls), "1:0", "another boss: at once, as ever")
  W.advance(w, 15)

  -- The leader gets no window on the one they are saved to.
  kill(all, 3421)
  drop({ new, raider, officer }, 2, HELM)
  W.advance(w, 4)
  assertEqual(said(raider, NO_WORD), 0)
  W.advance(w, 30)
  for _, c in ipairs({ new, raider, officer }) do assertEqual(#c.rolls, 1, c.name .. " left the window up") end
  assertEqual(said(raider, NO_WORD), 1)
  drop({ new, raider, officer }, 3, RING)
  W.advance(w, 30)
  assertEqual(said(raider, NO_WORD), 1, "once a boss")

  -- Told of the kill only right after its loot: still no pass, and the line.
  kill(all, 3420)
  drop({ new, raider, officer }, 5, RING)
  kill(all, 3421)
  W.advance(w, 30)
  assertEqual(#raider.rolls, 1)
  assertEqual(said(raider, NO_WORD), 2)

  -- Should the game let them roll after all, their word still passes it for everyone.
  kill(all, 3421)
  drop(all, 4, HELM)
  W.advance(w, 10)
  assertEqual(old.rolls[#old.rolls], "4:1")
  assertEqual(raider.rolls[#raider.rolls], "4:0")
  assertEqual(said(raider, NO_WORD), 2)
end)

test("6.2 rolls: a leader trusted when it dropped is trusted, whatever comes in the same frame", function()
  local w, old, _, raider, _, all = savedRaid()
  drop(all, 1, RING)
  for _, c in ipairs(all) do c.fire("READY_CHECK") end -- forgets who said that they roll
  old.env.C_ChatInfo.SendAddonMessage = function() return 3 end -- and no word of the roll comes
  W.advance(w, 1)
  assertEqual(list(old.rolls), "1:1")
  assertEqual(list(raider.rolls), "1:0")
end)

test("6.2 rolls: a drop of a boss we don't know waits for word while the leader is saved to any (#378 C3)", function()
  local w, old, _, raider, _, all = savedRaid()
  drop(all, 1, RING)
  W.advance(w, 1)
  assertEqual(list(raider.rolls), "1:0", "saved to nothing: at once")
  w, old, _, raider, _, all = savedRaid()
  old.killed["3421-15"] = true
  readyCheck(w)
  drop({ raider }, 1, RING)
  W.advance(w, 30)
  assertEqual(#raider.rolls, 0)
  -- In a fight it is the boss we are fighting, not the one before.
  kill(all, 3420)
  raider.RF.EncounterBus = { GetState = function() return { inEncounter = true, encounterId = 3421 } end }
  drop({ raider }, 2, HELM)
  W.advance(w, 1)
  assertEqual(#raider.rolls, 0)
  raider.RF.EncounterBus = nil
  drop({ raider }, 3, TOKEN)
  W.advance(w, 1)
  assertEqual(list(raider.rolls), "3:0")
end)

test("6.2 check: the loot leader hears before the pull which bosses they already killed (#378 C3)", function()
  local w, old, new, raider, _, all = savedRaid()
  local function warned(c) return said(c, "You already killed") end
  readyCheck(w)
  assertEqual(warned(old), 0)
  old.killed["3421-15"], old.killed["3422-15"], old.killed["3420-16"] = true, true, true
  new.killed["3421-15"] = true
  readyCheck(w)
  assertEqual(warned(old), 1)
  assertEqual(said(old, "You already killed Second, Third this week"), 1)
  assertEqual(warned(new) + warned(raider), 0)
  readyCheck(w)
  assertEqual(warned(old), 1, "the same bosses are said once")
  old.Loot.Command("")
  assertEqual(warned(old), 2, "/tk loot says it whenever asked")
  new.Loot.Command("")
  assertEqual(warned(new), 0, "they don't lead loot")

  -- What this raid kills itself is no reason to warn, also after a /reload.
  kill(all, 3421)
  kill(all, 3420)
  old.killed["3420-15"] = true
  readyCheck(w)
  assertEqual(said(old, "You already killed Third this week"), 1)
  old.fire("PLAYER_ENTERING_WORLD", false, true)
  W.advance(w, 3)
  readyCheck(w)
  assertEqual(warned(old), 3)
  -- The next raid can be another one. A pull timer will do, too.
  old.fire("GROUP_LEFT")
  for _, c in ipairs(all) do c.RF.FireCallback("PULL_STARTED", 10, w.clock + 10) end
  assertEqual(said(old, "You already killed First, Second, Third this week"), 1)
  readyCheck(w)
  assertEqual(said(old, "You already killed First, Second, Third this week"), 1)
  assertEqual(warned(new) + warned(raider), 0)
  -- On Mythic what you killed is dead in the one raid you can enter.
  for _, c in ipairs(all) do c.difficulty = 16 end
  readyCheck(w)
  old.Loot.Command("")
  assertEqual(warned(old), 4)
end)

test("6.2 check: a raid the journal doesn't know says nothing of other raids' bosses (#407 A1)", function()
  local _, old = savedRaid()
  old.killed["3421-15"] = true
  assertEqual(#old.Loot.SavedBosses(), 1)
  local index = old.env.EJ_GetEncounterInfoByIndex
  old.env.C_EncounterJournal.GetInstanceForGameMap = function() return 0 end
  old.env.EJ_GetEncounterInfoByIndex = function(i) return index(i, 1300) end -- the one last looked at
  assertEqual(old.Loot.SavedBosses(), nil)
end)

test("6.2 rolls: after a /reload the last kill we know of may not be whose drop it is (#407 A2)", function()
  local w, _, _, raider, _, all = raid(true)
  kill(all, 3420)
  local back = reload(w, raider, true)
  local asked = {}
  back.Loot.LeaderRuns = function(boss) asked[#asked + 1] = boss or "unknown" return false end
  drop({ back }, 1, RING) -- of a boss that died meanwhile
  W.advance(w, 2)
  kill({ back }, 3421)
  drop({ back }, 2, HELM)
  W.advance(w, 2)
  assertEqual(asked[1], "unknown")
  assertEqual(asked[#asked], 3421)
end)

test("6.2 rolls: the same raid again after a reset: the leader is warned, and nobody passes (#407 C3)", function()
  local w, old, new, raider, officer, all = savedRaid()
  local function zone(where)
    for _, c in ipairs(all) do
      c.instance = where
      c.fire("PLAYER_ENTERING_WORLD", false, false)
      c.env.RequestRaidInfo() -- as the game's raid frame does
    end
    W.advance(w, 5)
  end
  readyCheck(w)
  kill(all, 3421)
  for _, c in ipairs(all) do c.killed["3421-15"] = true end
  drop(all, 1, RING)
  W.advance(w, 10)
  assertEqual(list(raider.rolls), "1:0")
  -- Back in after a loading screen: still the boss this raid killed.
  zone("raid")
  readyCheck(w)
  assertEqual(said(old, "You already killed"), 0)
  assertTrue(raider.Loot.LeaderRuns(3421))

  -- Everyone out, the leader resets it, everyone in. Nobody left the group.
  zone("none")
  zone("raid")
  readyCheck(w)
  assertEqual(said(old, "You already killed Second this week"), 1)
  kill(all, 3421)
  drop({ new, raider, officer }, 2, HELM)
  W.advance(w, 30)
  for _, c in ipairs({ new, raider, officer }) do assertEqual(list(c.rolls), "1:0", c.name) end
end)

test("6.2 rolls: a leader who reloads with the addon on is trusted again by themselves", function()
  local w, old, _, raider = raid(true)
  local back = W.client(w, old.name, old.env.RoomFortyDB, true, game, FILES)
  table.remove(w.clients, 1)
  back.budget = 0 -- the game holds everything back at first, so our word overtakes L_SYNC
  back.Loot:OnEnable()
  back.RF.FireCallback("CORE_READY")
  W.advance(w, 6)
  assertTrue(raider.Loot.LeaderRuns())
end)

test("6.2 rolls: a leader the game can't say is near isn't trusted (#378 A6)", function()
  local _, _, _, raider = raid(true)
  assertTrue(raider.Loot.LeaderRuns())
  raider.env.UnitIsVisible = function() return nil end
  assertFalse(raider.Loot.LeaderRuns())
  raider.env.UnitIsVisible = function() return true end
  assertTrue(raider.Loot.LeaderRuns())
end)

test("6.2 rolls: a Need the game never took doesn't stand in for a later copy (#378 A2)", function()
  local w, old = raid()
  kill({ old }, 3420)
  old.lost = true
  drop({ old }, 1, RING)
  W.advance(w, 66)
  assertEqual(said(old, "Can't tell if your roll"), 1, "said, though no window event came")
  old.lost = false
  kill({ old }, 3421)
  drop({ old }, 2, RING)
  W.advance(w, 5)
  assertEqual(#sessions(old), 1, "and nothing waits for the old one")
  assertEqual(sessions(old)[1].b, 3421)
  W.advance(w, 70)
  assertEqual(said(old, "Can't tell if your roll"), 1)
end)

test("6.2 rolls: a Need by hand on a mount doesn't hide a drop under the same id (#378 A3)", function()
  local w, old, _, raider, _, all = raid()
  drop(all, 1, 900032)
  old.env.RollOnLoot(1, 1) -- closes without a word
  W.advance(w, 5)
  old.rolls = {}
  drop(all, 1, RING)
  W.advance(w, 15)
  assertEqual(list(old.rolls), "1:1")
  assertEqual(#sessions(old), 1)
  assertEqual(list(raider.rolls), "1:0")
end)

test("6.2 rolls: after a /reload a drop we already won is no proof for a new copy (#378 A4)", function()
  local w, old = raid()
  drop({ old }, 1, RING)
  W.advance(w, 8)
  assertEqual(#sessions(old), 1)
  local back = reload(w, old, true)
  W.advance(w, 5)
  back.lost = true
  drop({ back }, 2, RING)
  W.advance(w, 15)
  assertEqual(list(back.rolls), "2:1")
  assertEqual(#sessions(back), 1)
end)

test("6.2 rolls: after a hand-over the new loot leader is trusted without a ready check", function()
  local w, old, _, raider = raid(true)
  assertTrue(old.Loot.HandOver(key("Newlead")))
  W.advance(w, 4)
  assertEqual(raider.Loot.LootLeader(), key("Newlead"))
  assertTrue(raider.Loot.LeaderRuns())
end)

test("6.2 rolls: a roll by hand in LFR doesn't stop the leader's roll under the same id (#378 C2)", function()
  local w, old = raid()
  old.difficulty = 17
  drop({ old }, 1, RING)
  old.env.RollOnLoot(1, 1)
  W.advance(w, 5)
  old.difficulty, old.rolls = 15, {}
  drop({ old }, 1, HELM)
  assertEqual(list(old.rolls), "1:1")
end)

test("6.2 rolls: who reloads or joins late hears that the leader's addon runs", function()
  local w, _, _, raider = raid(true)
  local back = W.client(w, "Raider", raider.env.RoomFortyDB, true, game, { ROLLS })
  back.Loot:OnEnable()
  back.RF.FireCallback("CORE_READY")
  assertFalse(back.Loot.LeaderRuns())
  W.advance(w, 4)
  assertTrue(back.Loot.LeaderRuns())
end)

test("6.2 rolls: a window that closes while we are still rolling loses nothing (Transmog, 12-30)", function()
  local w, old, _, raider, _, all = raid()
  old.confirmNeeded, old.syncClose = false, true
  drop(all, 1, RING, { need = false, transmog = true })
  W.advance(w, 1)
  assertEqual(list(old.rolls), "1:4")
  W.advance(w, 15)
  assertEqual(list(raider.rolls), "1:0")
  assertEqual(#sessions(old), 1)
  -- And the next drop under that id is rolled on anew.
  drop(all, 1, HELM, { need = false, transmog = true })
  W.advance(w, 15)
  assertEqual(list(old.rolls), "1:4 1:4")
  assertEqual(#sessions(old), 2)
end)

test("6.2 rolls: a closed window without our roll in the loot history tells nobody", function()
  local w, old, _, raider, _, all = raid()
  old.lost, old.offspec = true, true
  -- The same item from an earlier kill, which we won, is no proof for this one.
  old.items[50] = { link = link(RING), state = 0, at = w.clock * 1000 - 70000, answered = true }
  drop(all, 1, RING)
  W.advance(w, 20)
  assertEqual(list(raider.rolls), "")
  assertEqual(rollWords(w), 0)
  assertEqual(#sessions(old), 0)
  assertEqual(said(old, "Can't tell if your roll"), 1)
end)

test("6.2 rolls: the raid passes as soon as the game has the leader's roll, whichever way it says so", function()
  for _, how in ipairs({ "need", "offspec", "greed", "both" }) do
    local w, old, _, raider, _, all = raid()
    old.offspec = how == "offspec"
    drop(all, 1, RING, how == "greed" and { need = false, greed = true } or nil)
    W.advance(w, 1)
    if how == "both" then old.fire("CANCEL_LOOT_ROLL", 1) end
    W.advance(w, 15)
    assertEqual(list(raider.rolls), "1:0", how)
    assertEqual(rollWords(w), 1, how .. ": said once")
    assertEqual(#sessions(old), 1, how)
    assertEqual(contents(sessions(old)[1]), "900001x1", how)
  end
end)

test("6.2 rolls: with no end time from the game, a Need it confirms is still sure", function()
  local w, old, _, raider = raid()
  W.advance(w, 5)
  for _, c in ipairs({ old, raider }) do c.items[1] = { link = link(RING), name = "x", quality = 4, need = true } end
  old.env.GetLootRollTimeLeft = function() return nil end
  old.fire("PLAYER_ENTERING_WORLD")
  raider.fire("PLAYER_ENTERING_WORLD")
  W.advance(w, 15)
  assertEqual(list(raider.rolls), "1:0")
  assertEqual(#sessions(old), 1)
  assertEqual(said(old, "Can't tell if your roll"), 0)
end)

test("6.2 rolls: a pug's loot is left alone, whoever leads it, and a mostly-guild raid's is not", function()
  local w, old, _, raider = raid()
  w.strangers = { Raider = true, Officer = true } -- half is not more than half
  drop({ old, raider }, 1, RING)
  drop({ old, raider }, 2, HELM)
  drop({ old, raider }, 3, 900020) -- junk is no reason to say anything
  W.advance(w, 15)
  assertEqual(#old.rolls + #raider.rolls, 0)
  assertEqual(rollWords(w), 0)
  assertEqual(#sessions(old), 0)
  assertEqual(said(old, "isn't in your guild"), 1, "said once, not per drop")
  w.strangers = { Raider = true }
  drop({ old, raider }, 4, TOKEN)
  W.advance(w, 15)
  assertEqual(list(old.rolls), "4:1")
  assertEqual(list(raider.rolls), "4:0", "a guest with the addon passes too")
  assertEqual(#sessions(old), 1)
end)

test("6.2 rolls: a raid that turns into a pug midway still gets what was rolled on", function()
  local w, old, _, raider = raid()
  drop({ old, raider }, 1, RING)
  W.advance(w, 1)
  w.strangers = { Raider = true, Officer = true, Newlead = true }
  W.advance(w, 15)
  assertEqual(list(raider.rolls), "1:0")
  assertEqual(#sessions(old), 1)
end)

test("6.2 rolls: a guild the game doesn't tell counts as a stranger's, and either way of asking will do", function()
  local w, old = raid()
  old.env.UnitIsInMyGuild = nil
  drop({ old }, 1, RING)
  assertEqual(#old.rolls, 0)
  old.env.UnitGUID = function(unit) return "Player-" .. unit end
  -- True for anyone in any guild, so it must not count (#375 A1).
  old.env.IsPlayerInGuildFromGUID = function() return true end
  drop({ old }, 2, RING)
  assertEqual(#old.rolls, 0)
  -- By unit the game says no for a guildmate who is offline or far away.
  old.env.UnitIsInMyGuild = function(unit) return unit == "raid1" end
  old.env.IsGuildMember = function(guid) return guid == "Player-raid1" or guid == "Player-raid2" or guid == "Player-raid3" end
  drop({ old }, 3, RING)
  assertEqual(list(old.rolls), "3:1")
  local hidden = {}
  old.RF.IsSecret = function(v) return v == hidden end
  old.env.UnitIsInMyGuild = nil
  old.env.IsGuildMember = function() return hidden end
  drop({ old }, 4, HELM)
  assertEqual(#old.rolls, 1)
  old.env.IsGuildMember = function() error("no") end
  drop({ old }, 5, HELM)
  assertEqual(#old.rolls, 1)
  old.env.IsGuildMember = function() return true end
  old.env.UnitGUID = function() error("no") end
  drop({ old }, 6, HELM)
  assertEqual(#old.rolls, 1)
end)

test("6.2 rolls: after a /reload, people who haven't loaded yet count as strangers, and are looked at again (#375 A1)", function()
  local w, old = raid()
  local names, mine = old.env.UnitName, old.env.UnitIsInMyGuild
  local loaded = false
  old.env.UNKNOWNOBJECT = "Unknown"
  old.env.UnitName = function(unit)
    if loaded or unit == "player" or unit == "raid1" then return names(unit) end
    return "Unknown"
  end
  old.env.UnitIsInMyGuild = function(unit) return (loaded or unit == "raid1") and mine(unit) end
  local guild, ours, all, loading = old.Loot.IsGuildRaid()
  assertFalse(guild)
  assertEqual(ours .. "/" .. all .. "/" .. loading, "1/4/3")
  drop({ old }, 1, RING)
  assertEqual(#old.rolls + said(old, "isn't in your guild"), 0, "can't tell yet")
  loaded = true
  W.advance(w, 1)
  assertEqual(list(old.rolls), "1:1", "ours after all")
  -- A pug: it says so once they have loaded, and never rolls.
  loaded, w.strangers = false, { Newlead = true, Raider = true, Officer = true }
  drop({ old }, 2, HELM)
  loaded = true
  W.advance(w, 5)
  assertEqual(#old.rolls, 1)
  assertEqual(said(old, "isn't in your guild"), 1)
  drop({ old }, 3, HELM)
  W.advance(w, 5)
  assertEqual(said(old, "isn't in your guild"), 1, "once")
  -- They never load: a pug too, after a few looks. And the next raid is told again.
  loaded = false
  old.fire("GROUP_LEFT") -- (#375 A4)
  drop({ old }, 4, HELM)
  W.advance(w, 10)
  assertEqual(#old.rolls, 1)
  assertEqual(said(old, "isn't in your guild"), 2)
  old.RF.SetModuleEnabled("Loot", false)
  old.RF.SetModuleEnabled("Loot", true)
  drop({ old }, 5, HELM)
  W.advance(w, 5)
  assertEqual(said(old, "isn't in your guild"), 3, "also after switching off and on")
end)

--- The guild the game doesn't know yet, as after a relog; `late.known = true` ends it.
local function lateGuild(c)
  local late, real = {}, c.env.UnitIsInMyGuild
  c.env.UnitIsInMyGuild = function(unit) return late.known == true and real(unit) end
  return late
end

test("6.2 rolls: our raid isn't called a pug while the game doesn't know the guild yet (#375 C1)", function()
  local w, old, _, raider = raid()
  local late, asked = lateGuild(old), 0
  old.env.C_GuildInfo = { GuildRoster = function() asked = asked + 1 end }
  drop({ old, raider }, 1, RING)
  W.advance(w, 2)
  assertEqual(#old.rolls, 0)
  assertEqual(asked, 1)
  late.known = true
  W.advance(w, 15)
  assertEqual(list(old.rolls), "1:1")
  assertEqual(list(raider.rolls), "1:0")
  assertEqual(#sessions(old), 1)
  assertEqual(said(old, "isn't in your guild"), 0)
end)

test("6.2 rolls: a Need by hand while we still look at the group isn't lost (#375 C2)", function()
  local w, old, _, raider = raid()
  local late = lateGuild(old)
  drop({ old, raider }, 1, RING)
  old.env.RollOnLoot(1, 1)
  W.advance(w, 1) -- its window closes
  assertEqual(#old.confirms, 0, "their own click, their own answer")
  old.env.ConfirmLootRoll(1, 1)
  W.advance(w, 1)
  late.known = true
  W.advance(w, 15)
  assertEqual(list(old.rolls), "1:1", "nothing is rolled a second time")
  assertEqual(list(raider.rolls), "1:0")
  assertEqual(#sessions(old), 1)
  assertEqual(contents(sessions(old)[1]), RING .. "x1")

  -- In a pug the same click is theirs alone, and a pass by hand stays a pass.
  w, old, _, raider = raid()
  lateGuild(old)
  drop({ old, raider }, 1, RING)
  old.env.RollOnLoot(1, 1)
  old.env.ConfirmLootRoll(1, 1)
  W.advance(w, 15)
  assertEqual(rollWords(w) + #sessions(old) + #raider.rolls, 0)
  w, old = raid()
  late = lateGuild(old)
  drop({ old }, 1, RING)
  old.env.RollOnLoot(1, 0)
  late.known = true
  W.advance(w, 15)
  assertEqual(list(old.rolls), "1:0")
  assertEqual(rollWords(w) + #sessions(old), 0)
end)

test("6.2 rolls: an officer who hasn't loaded the raid leader's name yet doesn't roll for the guild (#375 C3)", function()
  local w, old, new, raider = raid()
  new.RF.Profile.SetOverride("loot.run", true)
  local names, loaded = new.env.UnitName, false
  new.env.UnitName = function(unit)
    if unit == "raid1" and not loaded then return nil end
    return names(unit)
  end
  assertTrue(new.Loot.Running(), "they think they lead")
  drop({ old, new, raider }, 1, RING)
  assertEqual(#new.rolls, 0)
  W.advance(w, 1)
  loaded = true
  W.advance(w, 15)
  assertEqual(list(old.rolls), "1:1")
  assertEqual(list(new.rolls), "1:0")
  assertEqual(list(raider.rolls), "1:0")
  assertEqual(said(new, "no loot session"), 0)

  -- The other way round: the leader's own name comes late, and they still lead.
  w, old, new, raider = raid()
  names, loaded = old.env.UnitName, false
  old.env.UnitName = function(unit)
    if unit == "raid1" and not loaded then return nil end
    return names(unit)
  end
  assertTrue(old.Loot.Running(), "they know that they lead")
  drop({ old, raider }, 1, RING)
  loaded = true
  W.advance(w, 15)
  assertEqual(list(old.rolls), "1:1")
  assertEqual(list(raider.rolls), "1:0")
end)

test("6.2 rolls: an officer doesn't roll too when the raid leader's name never loads (#375 C8)", function()
  local w, old, new, raider, _, all = raid()
  for _, c in ipairs(all) do
    c.Loot.LeaderRuns = c.Loot.RealLeaderRuns
    c.RF.Profile.SetOverride("loot.run", true)
  end
  local names = new.env.UnitName
  new.env.UnitName = function(unit)
    if unit == "raid1" then return nil end
    return names(unit)
  end
  assertTrue(new.Loot.Running(), "nothing heard of the leader yet")
  w.log = {}
  for _, c in ipairs(all) do c.fire("READY_CHECK") end
  W.advance(w, 5)
  assertEqual(new.Loot.LootLeader(), key("Oldlead"))
  assertFalse(new.Loot.Running())
  drop({ old, new, raider }, 1, RING)
  W.advance(w, 15)
  assertEqual(list(old.rolls), "1:1")
  assertEqual(list(raider.rolls), "1:0")
  assertEqual(list(new.rolls), "1:0", "passes on the leader's word")
  assertEqual(#sessions(raider), 1)

  -- Someone on the council whom we only couldn't find yet isn't taken for the leader for good.
  w, old, new, raider, _, all = raid()
  names = new.env.UnitName
  local council = new.env.RoomForty_Data.loot.setup.council
  for i = #council, 1, -1 do
    if council[i] == key("Oldlead") then table.remove(council, i) end
  end
  new.RF.Profile.SetOverride("loot.run", true)
  new.env.UnitName = function(unit)
    if unit == "raid1" then return nil end
    return names(unit)
  end
  local there = w.group
  w.group = { "Oldlead", "Newlead", "Raider" }
  W.sendRaw(w, w.clients[4], "L_RUN", { on = 1, f = 1 }, new) -- before the game says that they joined
  w.group = there
  new.Loot.OnRosterUpdate()
  assertEqual(new.Loot.LootLeader(), key("Newlead"))

  -- A raid leader who isn't on the council says nothing of loot: the officer still leads.
  w, old, new, raider, _, all = raid()
  for _, c in ipairs(all) do
    c.Loot.LeaderRuns = c.Loot.RealLeaderRuns
    c.RF.Profile.SetOverride("loot.run", true)
    local council = c.env.RoomForty_Data.loot.setup.council
    for i = #council, 1, -1 do
      if council[i] == key("Oldlead") then table.remove(council, i) end
    end
  end
  names = new.env.UnitName
  new.env.UnitName = function(unit)
    if unit == "raid1" then return nil end
    return names(unit)
  end
  for _, c in ipairs(all) do c.fire("READY_CHECK") end
  W.advance(w, 5)
  assertEqual(new.Loot.LootLeader(), key("Newlead"))
  drop({ old, new, raider }, 1, RING)
  W.advance(w, 15)
  assertEqual(list(new.rolls), "1:1")
  assertEqual(list(raider.rolls), "1:0", "nobody passes what isn't rolled on")
end)

--- `c`'s game never learns the name of the first in the raid: the leader.
local function namelessLeader(c)
  local names = c.env.UnitName
  c.env.UnitName = function(unit)
    if unit == "raid1" then return nil end
    return names(unit)
  end
end

test("6.2 rolls: whoever can't load the raid leader's name still gets the session and the awards (#407 C4)", function()
  local w, old, new, raider, officer, all = raid()
  for _, c in ipairs({ new, raider }) do namelessLeader(c) end
  for _, c in ipairs(all) do c.fire("READY_CHECK") end
  W.advance(w, 5)
  drop(all, 1, RING)
  W.advance(w, 15)
  for _, c in ipairs({ new, raider, officer }) do
    assertEqual(list(c.rolls), "1:0", c.name)
    assertEqual(#sessions(c), 1, c.name .. " sees what the leader opened")
  end
  local sid = sessions(old)[1].id
  assertTrue(raider.Loot.Answer(sid, 1, "tmog"))
  W.advance(w, 3)
  assertTrue(old.Loot.Award(sid, 1, 1, key("Raider")))
  W.advance(w, 3)
  for _, c in ipairs({ new, raider, officer }) do
    assertEqual(sessions(c)[1].items[1].awards[1].c, key("Raider"), c.name)
  end

  -- Someone on the council who isn't in the raid can only reach us some other way, like
  -- the guild's channel. They aren't the leader without a name.
  local function say(from, channel, kind, data)
    w.bus = {}
    from.RF.Comms.Send(kind, data)
    local sent = w.bus
    w.bus = {}
    for _, msg in ipairs(sent) do new.RF.Comms.ReceiveRaw("RF40", msg.wire, channel, msg.sender) end
  end
  w.group = { "Oldlead", "Newlead", "Raider" }
  new.Loot.OnRosterUpdate()
  local q = math.floor(w.time * 1000) + 5000
  say(officer, "GUILD", "L_CLOSE", { s = sid, q = q })
  say(officer, "GUILD", "L_RUN", { on = 1, f = 1, x = {} })
  assertFalse(sessions(new)[1].closed and true or false)
  assertEqual(new.Loot.LootLeader(), key("Oldlead"))
  say(old, "RAID", "L_CLOSE", { s = sid, q = q })
  assertTrue(sessions(new)[1].closed and true or false)
end)

test("6.2 rolls: someone we found in the roster isn't the leader without a name after they left (#407 C7)", function()
  local w, old, new, raider, officer, all = raid()
  for _, c in ipairs(all) do
    c.RF.Profile.SetOverride("loot.run", true)
    local council = c.env.RoomForty_Data.loot.setup.council
    for i = #council, 1, -1 do
      if council[i] == key("Oldlead") then table.remove(council, i) end
    end
  end
  namelessLeader(new)
  w.group = { "Oldlead", "Newlead", "Raider" }
  W.sendRaw(w, officer, "L_RUN", { on = 0, f = 1 }, new) -- here before the game says that they joined
  assertEqual(new.Loot.LootLeader(), key("Officer"))
  for _, group in ipairs({ { "Oldlead", "Newlead", "Raider", "Officer" }, { "Oldlead", "Newlead", "Raider" } }) do
    w.group = group
    for _, c in ipairs(all) do c.Loot.OnRosterUpdate() end
    W.advance(w, 3)
    assertEqual(new.Loot.LootLeader(), key("Newlead"), #group .. " in the raid")
  end
  drop({ old, new, raider }, 1, RING)
  W.advance(w, 15)
  assertEqual(list(new.rolls), "1:1")
  assertEqual(list(raider.rolls), "1:0")
end)

test("6.2 rolls: our own name missing for a moment doesn't make us the leader without one (#407 C4)", function()
  local w, _, new = raid()
  namelessLeader(new)
  local names = new.env.UnitName
  new.env.UnitName = function(unit)
    local name = names(unit)
    if name == "Newlead" and unit ~= "player" then return "Somebody" end -- as on a loading screen
    return name
  end
  W.sendRaw(w, new, "L_RUN", { on = 1, f = 1, x = {} }, new) -- we hear ourselves, too
  assertTrue(new.Loot.LootLeader() ~= key("Newlead"))
  assertFalse(new.Loot.AmLead())

  -- But the leader whose own place in the raid has no name yet leads, and rolls.
  local old, raider, all
  w, old, _, raider, _, all = raid()
  namelessLeader(old)
  assertEqual(old.Loot.LootLeader(), key("Oldlead"))
  assertTrue(old.Loot.AmLead())
  drop(all, 1, RING)
  W.advance(w, 15)
  assertEqual(list(old.rolls), "1:1")
  assertEqual(list(raider.rolls), "1:0")
end)

test("6.2 rolls: while we look at the group, a new drop under the same id and a change of lead are safe (#375 C5)", function()
  local w, old, new, raider = raid()
  local late = lateGuild(old)
  drop({ old }, 1, RING)
  old.fire("CANCEL_LOOT_ROLL", 1)
  drop({ old }, 1, HELM)
  late.known = true
  W.advance(w, 15)
  assertEqual(list(old.rolls), "1:1", "once, for the new one")
  assertEqual(contents(sessions(old)[1]), HELM .. "x1")

  w, old, new, raider = raid()
  late = lateGuild(old)
  new.RF.Profile.SetOverride("loot.run", true)
  drop({ old }, 1, RING)
  w.leader, w.assist = "Newlead", { Oldlead = true, Officer = true }
  late.known = true
  drop({ new, raider }, 1, RING)
  W.advance(w, 15)
  assertEqual(list(new.rolls), "1:1")
  assertEqual(list(old.rolls), "1:0", "passes on the new leader's word")

  -- The id comes round as something that isn't for the council: no Need on it.
  w, old = raid()
  late = lateGuild(old)
  drop({ old }, 1, RING)
  old.fire("CANCEL_LOOT_ROLL", 1)
  drop({ old }, 1, 900020)
  late.known = true
  W.advance(w, 15)
  assertEqual(#old.rolls, 0)

  -- Lead goes to someone who doesn't run it: nobody rolls for the guild.
  w, old, new = raid()
  new.RF.Profile.SetOverride("loot.run", false)
  late = lateGuild(old)
  drop({ old }, 1, RING)
  w.leader, w.assist = "Newlead", { Oldlead = true }
  late.known = true
  W.advance(w, 15)
  assertEqual(#old.rolls, 0)
end)

test("6.2 rolls: a drop we still look at keeps its boss's session waiting, so there is one (#375 C7)", function()
  local w, old, _, raider, officer = raid()
  drop({ old, raider, officer }, 1, RING)
  W.advance(w, 1)
  local names, loaded = old.env.UnitName, false
  old.env.UnitName = function(unit)
    if unit == "raid3" and not loaded then return nil end -- just joined
    return names(unit)
  end
  drop({ old, raider, officer }, 2, HELM)
  W.advance(w, 20)
  assertEqual(list(old.rolls), "1:1 2:1")
  assertEqual(#sessions(officer), 1)
  assertEqual(contents(sessions(officer)[1]), RING .. "x1 " .. HELM .. "x1")
end)

test("6.2 rolls: nothing allowed leaves the window, says so once per item and tells nobody to pass", function()
  local w, old, _, raider = raid()
  drop({ old, raider }, 1, RING, { need = false })
  drop({ old, raider }, 2, RING, { need = false })
  W.advance(w, 15)
  assertEqual(#old.rolls + #raider.rolls, 0)
  assertEqual(said(old, "You can't win"), 1)
  assertEqual(said(old, "/tk loot add"), 1)
  assertEqual(rollWords(w), 0)
  assertEqual(#sessions(old), 0)
end)

test("6.2 rolls: a raider passes only after the leader's word, and the session opens for everyone", function()
  local w, old, new, raider, _, all = raid()
  kill(all, 3420)
  drop(all, 1, RING)
  assertEqual(list(raider.rolls), "")
  W.advance(w, 2)
  assertEqual(list(raider.rolls), "", "our roll is in, but the gathering window is still open")
  W.advance(w, 4)
  assertEqual(list(raider.rolls), "1:0")
  assertEqual(list(new.rolls), "1:0")
  assertEqual(list(old.rolls), "1:1", "the leader never passes on their own word")
  local s = sessions(raider)[1]
  assertEqual(contents(s), "900001x1")
  assertEqual(s.b .. " " .. s.d, "3420 15")
  assertEqual(s.open.by, key("Oldlead"))
end)

test("6.2 rolls: no word, no pass: a roll that never registers tells nobody", function()
  local w, old, _, raider, _, all = raid()
  old.ack = false
  drop(all, 1, RING)
  W.advance(w, 30)
  assertEqual(list(old.rolls), "1:1")
  assertEqual(list(raider.rolls), "")
  assertEqual(rollWords(w), 0)
  assertEqual(#sessions(old), 0)
end)

test("6.2 rolls: a window that closes because time ran out is not a roll that went through", function()
  local w, old, _, raider, _, all = raid()
  old.ack = false
  drop(all, 1, RING)
  W.advance(w, 61)
  old.fire("CANCEL_LOOT_ROLL", 1)
  W.advance(w, 15)
  assertEqual(list(raider.rolls), "")
  assertEqual(#sessions(old), 0)
end)

local function word(c, itemId, count)
  c.RF.FireCallback("LOOT_LEADER_ROLLED", { itemString = plain(itemId), count = count or 1, by = key("Oldlead") })
end

--- Long enough that no more windows are expected.
local function settle(w) W.advance(w, 3) end

test("6.2 rolls: identical drops are passed only once the leader has rolled on as many as we saw", function()
  local w, _, _, raider = raid()
  drop({ raider }, 1, RING)
  drop({ raider }, 2, RING)
  drop({ raider }, 3, HELM)
  settle(w)
  word(raider, RING)
  assertEqual(list(raider.rolls), "", "which of the two is the leader's?")
  word(raider, RING)
  assertEqual(list(raider.rolls), "1:0 2:0", "the helm is another item")
end)

test("6.2 rolls: the leader on one of two identical drops passes neither", function()
  local w, old, _, raider, _, all = raid()
  for _, c in ipairs(all) do
    for id = 1, 2 do c.items[id] = { link = link(RING), name = "x", quality = 4, need = true } end
  end
  old.env.RollOnLoot(1, 0) -- by hand, or another addon
  for _, c in ipairs(all) do
    c.fire("START_LOOT_ROLL", 1, 60000)
    c.fire("START_LOOT_ROLL", 2, 60000)
  end
  W.advance(w, 10)
  assertEqual(rollWords(w), 1)
  assertEqual(list(raider.rolls), "")
end)

test("6.2 rolls: a word left over after a hand roll never covers a later drop", function()
  local w, _, _, raider = raid()
  drop({ raider }, 1, RING)
  raider.env.RollOnLoot(1, 1)
  raider.fire("CANCEL_LOOT_ROLL", 1)
  word(raider, RING)
  drop({ raider }, 2, RING)
  settle(w)
  assertEqual(list(raider.rolls), "1:1")
end)

test("6.2 rolls: after 60 s an item is forgotten, but windows still up are counted", function()
  local w, _, _, raider = raid()
  for id = 1, 2 do
    raider.items[id] = { link = link(RING), name = "x", quality = 4, need = true }
  end
  local long = 210000
  raider.fire("START_LOOT_ROLL", 1, long)
  raider.fire("START_LOOT_ROLL", 2, long)
  W.advance(w, 61)
  word(raider, RING)
  assertEqual(list(raider.rolls), "", "one word, two windows up")
end)

test("6.2 rolls: a /reload does not forget what was seen of an item", function()
  local w, _, _, raider = raid()
  drop({ raider }, 1, RING)
  raider.env.RollOnLoot(1, 1)
  local back = reload(w, raider, true)
  back.items[1].answered = true
  W.advance(w, 3)
  drop({ back }, 2, RING)
  word(back, RING)
  settle(w)
  assertEqual(list(back.rolls), "", "the word may be for the drop from before")
  -- And a window picked up again is the same window.
  w, _, _, raider = raid()
  drop({ raider }, 1, RING)
  back = reload(w, raider, true)
  W.advance(w, 5)
  word(back, RING)
  assertEqual(list(back.rolls), "1:0")
end)

test("6.2 rolls: the leader's word is not sent once it is 60 s old", function()
  for _, case in ipairs({ { 30, 1 }, { 90, 0 } }) do
    local w, old = raid()
    local locked, real = true, old.RF.Comms.IsLockedDown
    old.RF.Comms.IsLockedDown = function() return locked or real() end
    assertTrue(old.Loot.PostRoll(plain(RING), 1))
    W.advance(w, case[1])
    locked = false
    W.advance(w, 10)
    assertEqual(rollWords(w), case[2], case[1])
  end
end)

test("6.2 rolls: the leader's word can beat our roll window, but only just", function()
  local w, _, _, raider = raid()
  local function word() raider.RF.FireCallback("LOOT_LEADER_ROLLED", { itemString = plain(RING), count = 1, by = key("Oldlead") }) end
  word()
  W.advance(w, 4)
  drop({ raider }, 1, RING)
  settle(w)
  assertEqual(list(raider.rolls), "1:0")
  drop({ raider }, 2, RING)
  settle(w)
  assertEqual(list(raider.rolls), "1:0", "the word was for one drop")
  word()
  assertEqual(list(raider.rolls), "1:0 2:0")
  -- A word about a drop we got no window for, as when we are locked to that boss.
  word()
  W.advance(w, 10)
  drop({ raider }, 3, RING)
  settle(w)
  assertEqual(list(raider.rolls), "1:0 2:0", "it was about another drop")
  word()
  assertEqual(list(raider.rolls), "1:0 2:0 3:0", "and now about this one")
end)

test("6.2 rolls: a drop rolled by hand is left alone", function()
  local w, _, _, raider = raid()
  drop({ raider }, 1, RING)
  drop({ raider }, 2, RING)
  settle(w)
  raider.env.RollOnLoot(1, 2)
  word(raider, RING)
  assertEqual(list(raider.rolls), "1:2", "it may be the one rolled by hand")
  word(raider, RING)
  assertEqual(list(raider.rolls), "1:2 2:0")
end)

test("6.2 rolls: a drop another addon already passed on the leader's side is not claimed", function()
  local w, old = raid()
  old.items[1] = { link = link(RING), name = "x", quality = 4, need = true }
  old.env.RollOnLoot(1, 0)
  old.fire("START_LOOT_ROLL", 1, 60000)
  W.advance(w, 15)
  assertEqual(list(old.rolls), "1:0")
  assertEqual(rollWords(w), 0)
  assertEqual(#sessions(old), 0)
end)

test("6.2 rolls: off, not leading, LFR, dungeon and open world: nothing happens", function()
  local function quiet(w, who, why)
    W.advance(w, 15)
    for _, c in ipairs(who) do assertEqual(list(c.rolls), "", why .. " " .. c.name) end
    assertEqual(rollWords(w), 0, why)
    assertEqual(#sessions(who[1]), 0, why)
  end
  local w, old, _, raider = raid()
  old.RF.Profile.SetOverride("loot.run", false)
  drop({ old, raider }, 1, RING)
  quiet(w, { old, raider }, "switch off")

  for _, case in ipairs({ { "raid", 17 }, { "party", 15 }, { nil, 15 } }) do
    w, old, _, raider = raid()
    old.instance, old.difficulty = case[1], case[2]
    raider.instance, raider.difficulty = case[1], case[2]
    raider.RF.FireCallback("LOOT_LEADER_ROLLED", { itemString = plain(RING), count = 1, by = key("Oldlead") })
    drop({ old, raider }, 1, RING)
    quiet(w, { old, raider }, tostring(case[1]) .. case[2])
  end

  w, old, _, raider = raid()
  old.RF.SetModuleEnabled("Loot", false)
  raider.RF.SetModuleEnabled("Loot", false)
  for _, c in ipairs({ old, raider }) do
    for _, f in ipairs(c.frames) do assertEqual(f.events.START_LOOT_ROLL, nil, "not even listening") end
  end
  raider.RF.FireCallback("LOOT_LEADER_ROLLED", { itemString = plain(RING), count = 1, by = key("Oldlead") })
  drop({ old, raider }, 1, RING)
  quiet(w, { old, raider }, "module off")
end)

test("6.2 rolls: two identical drops are one item with 2 copies, each told as its roll is in", function()
  local w, old, _, raider, _, all = raid()
  drop(all, 1, RING)
  drop(all, 2, RING)
  W.advance(w, 8)
  assertEqual(contents(sessions(old)[1]), "900001x2")
  assertEqual(rollWords(w), 2)
  assertEqual(list(raider.rolls), "1:0 2:0")
end)

test("6.2 rolls: the session waits 3 s after the last new roll, at most 10 s after the first", function()
  local w, old = raid()
  drop({ old }, 1, RING)
  W.advance(w, 2)
  drop({ old }, 2, HELM)
  W.advance(w, 2)
  assertEqual(#sessions(old), 0, "the second roll restarted the wait")
  W.advance(w, 1)
  assertEqual(contents(sessions(old)[1]), "900001x1 900010x1")

  w, old = raid()
  old.confirmNeeded = false
  for i = 1, 5 do
    drop({ old }, i, RING)
    W.advance(w, 2)
  end
  assertEqual(#sessions(old), 1, "10 s after the first, though rolls keep coming")
  assertEqual(contents(sessions(old)[1]), "900001x5")
end)

test("6.2 rolls: a slow confirmation is waited for, up to 10 s", function()
  local w, old = raid()
  drop({ old }, 1, RING)
  old.ack = false
  drop({ old }, 2, HELM)
  W.advance(w, 6)
  assertEqual(#sessions(old), 0)
  old.land(2, 1)
  W.advance(w, 2)
  assertEqual(#sessions(old), 1)
  assertEqual(contents(sessions(old)[1]), "900001x1 900010x1")
end)

test("6.2 rolls: a late roll of the same boss opens a second session with only what is new", function()
  local w, old, _, _, _, all = raid()
  kill(all, 3420)
  drop(all, 1, RING)
  W.advance(w, 8)
  drop(all, 2, HELM)
  W.advance(w, 8)
  local s = sessions(old)
  assertEqual(#s, 2)
  assertEqual(contents(s[1]) .. " / " .. contents(s[2]), "900001x1 / 900010x1")
  assertEqual(s[2].b, 3420)
end)

test("6.2 rolls: the boss is the last kill of the past 10 minutes, else none; a wipe is no kill", function()
  local w, old = raid()
  kill({ old }, 3420)
  old.RF.FireCallback("ENCOUNTER_ENDED", { encounterId = 3421, difficultyId = 15, success = false })
  drop({ old }, 1, RING)
  W.advance(w, 5)
  assertEqual(sessions(old)[1].b, 3420)
  W.advance(w, 600)
  drop({ old }, 2, RING)
  W.advance(w, 5)
  assertEqual(sessions(old)[2].b, 0)
end)

test("6.2 rolls: the lead moves between two bosses: the new leader rolls, the old one passes", function()
  local w, old, new, raider, _, all = raid()
  new.RF.Profile.SetOverride("loot.run", true)
  drop(all, 1, RING)
  W.advance(w, 8)
  assertEqual(list(new.rolls), "1:0")
  w.leader = "Newlead"
  drop(all, 2, HELM)
  W.advance(w, 8)
  assertEqual(list(new.rolls), "1:0 2:1")
  assertEqual(list(old.rolls), "1:1 2:0")
  assertEqual(list(raider.rolls), "1:0 2:0")
  assertEqual(sessions(raider)[2].open.by, key("Newlead"))
end)

test("6.2 rolls: losing the lead or switching off midway stops at once; what is open stays", function()
  for _, stop in ipairs({ "lead", "run", "module" }) do
    local w, old, _, raider, _, all = raid()
    drop(all, 1, RING)
    W.advance(w, 8)
    drop(all, 2, HELM)
    W.advance(w, 2)
    w.log = {}
    if stop == "lead" then
      w.leader, w.assist = "Newlead", { Newlead = true }
    elseif stop == "run" then
      old.RF.Profile.SetOverride("loot.run", false)
      assertEqual(said(old, "are in no loot session"), 1, "said at once")
      old.RF.Profile.SetOverride("loot.run", true)
      old.RF.Profile.SetOverride("loot.run", false)
    else
      old.RF.SetModuleEnabled("Loot", false)
    end
    W.advance(w, 15)
    assertEqual(rollWords(w), 0, stop)
    assertEqual(#sessions(old), 1, stop)
    assertEqual(list(raider.rolls), "1:0 2:0", stop .. ": told while we still led, and the leader has it")
    assertEqual(said(old, "are in no loot session"), 1, stop)
    local before = #old.rolls
    drop({ old }, 3, RING)
    assertEqual(#old.rolls, before, stop)
  end
end)

test("6.2 rolls: a roll still waiting to be confirmed is not confirmed after the lead is gone", function()
  local w, old = raid()
  drop({ old }, 1, RING)
  w.leader, w.assist = "Newlead", { Newlead = true }
  W.advance(w, 15)
  assertEqual(#old.confirms, 0)
  assertEqual(#sessions(old), 0)
end)

test("6.2 rolls: a /reload before the session opens keeps the drops won and rolls on the rest", function()
  local w, old, _, raider, _, all = raid()
  kill(all, 3420)
  drop(all, 1, RING)
  W.advance(w, 2)
  old.ack = false
  drop(all, 2, HELM)
  local back = reload(w, old, true)
  W.advance(w, 12)
  assertEqual(list(back.rolls), "2:1", "only the one not answered yet")
  local s = sessions(back)
  assertEqual(#s, 1)
  assertEqual(contents(s[1]), "900001x1 900010x1")
  assertEqual(s[1].b, 3420)
  assertEqual(list(raider.rolls), "1:0 2:0")
end)

test("6.2 rolls: a /reload with every roll already in still opens the session", function()
  local w, old, _, raider, _, all = raid()
  drop(all, 1, RING)
  W.advance(w, 2)
  local back = reload(w, old, true)
  W.advance(w, 12)
  assertEqual(list(back.rolls), "")
  assertEqual(contents(sessions(back)[1]), "900001x1")
  assertEqual(list(raider.rolls), "1:0")
end)

test("6.2 rolls: switched off, nothing still waiting runs or leaves anything saved", function()
  local w, _, _, raider = raid()
  raider.items[1] = { link = link(RING), name = "x", quality = 4, need = true }
  raider.RF.SetModuleEnabled("Loot", false)
  W.advance(w, 10)
  assertEqual(raider.env.RoomFortyDB.lootRolls, nil)
end)

test("6.2 rolls: a /reload after the session opened opens no second one", function()
  local w, old, _, _, _, all = raid()
  drop(all, 1, RING)
  W.advance(w, 8)
  local back = reload(w, old, true)
  back.items[1].answered = false -- even if the game still listed it
  W.advance(w, 15)
  assertEqual(list(back.rolls), "")
  assertEqual(#sessions(back), 1)
end)

test("6.2 rolls: a raider who reloads can still pass on a later word", function()
  local w, _, _, raider = raid()
  raider.items[1] = { link = link(RING), name = "x", quality = 4, need = true }
  local back = reload(w, raider, true)
  W.advance(w, 5)
  back.RF.FireCallback("LOOT_LEADER_ROLLED", { itemString = plain(RING), count = 1, by = key("Oldlead") })
  assertEqual(list(back.rolls), "1:0")
end)

test("6.2 rolls: junk is left alone, tokens and epic gear are not", function()
  local w, old = raid()
  drop({ old }, 1, 900020) -- rare gear
  drop({ old }, 2, 900021) -- epic, not worn: recipe, mount, toy, pet, decor, reagent
  drop({ old }, 3, 900022) -- epic, "equips" nowhere
  drop({ old }, 4, TOKEN, { quality = 3 })
  drop({ old }, 5, HELM)
  assertEqual(list(old.rolls), "4:1 5:1")
  drop({ old }, 6, 900021, { need = false })
  assertEqual(said(old, "You can't win"), 0, "no nagging about junk")
  W.advance(w, 8)
  assertEqual(contents(sessions(old)[1]), "900002x1 900010x1")
end)

test("6.2 rolls: a secret link or name does nothing", function()
  local w, old = raid()
  local secretLink, secretName = link(RING), "Secret Thing"
  old.env.issecretvalue = function(v) return v == secretLink or v == secretName end
  local real = old.RF.IsSecret
  old.RF.IsSecret = function(v) return v == secretLink or v == secretName or real(v) end
  drop({ old }, 1, RING, { link = secretLink })
  drop({ old }, 2, RING, { name = secretName })
  W.advance(w, 15)
  assertEqual(list(old.rolls), "")
  assertEqual(#sessions(old), 0)
end)

test("6.2 rolls: a link that is not there yet is looked for again", function()
  local w, old = raid()
  W.advance(w, 5) -- past the look for rolls after switching on
  old.items[1] = { name = "x", quality = 4, need = true }
  old.fire("START_LOOT_ROLL", 1, 60000)
  assertEqual(list(old.rolls), "")
  old.items[1].link = link(RING)
  W.advance(w, 2)
  assertEqual(list(old.rolls), "1:1")
end)

test("6.2 rolls: after zoning back in, rolls still up are taken care of", function()
  local w, old = raid()
  W.advance(w, 5)
  old.items[7] = { link = link(RING), name = "x", quality = 4, need = true }
  old.fire("PLAYER_ENTERING_WORLD")
  W.advance(w, 8)
  assertEqual(list(old.rolls), "7:1")
  assertEqual(#sessions(old), 1)
end)

test("6.2 rolls: the leader passing by hand is not a roll of theirs, so nobody is told to pass", function()
  for _, blocked in ipairs({ false, true }) do
    local w, old, _, raider, _, all = raid()
    if blocked then old.ack = false -- the game ignores our roll
    else old.env.ConfirmLootRoll = function() end end -- our Need waits for a click
    drop(all, 1, RING)
    W.advance(w, 1)
    old.ack, old.confirmNeeded = true, false
    old.env.RollOnLoot(1, 0)
    W.advance(w, 15)
    assertEqual(list(raider.rolls), "", tostring(blocked))
    assertEqual(rollWords(w), 0, tostring(blocked))
    assertEqual(#sessions(old), 0, tostring(blocked))
  end
end)

test("6.2 rolls: a roll id that comes round again does not look rolled", function()
  local w, old = raid()
  old.ack = false
  drop({ old }, 1, RING)
  old.env.RollOnLoot(1, 0)
  old.fire("CANCEL_LOOT_ROLL", 1)
  old.ack = true
  drop({ old }, 1, HELM)
  W.advance(w, 8)
  assertEqual(contents(sessions(old)[1]), "900010x1")
  -- And when the close was never heard.
  old.ack = false
  drop({ old }, 2, RING)
  old.env.RollOnLoot(2, 0)
  W.advance(w, 61)
  old.ack = true
  drop({ old }, 2, HELM)
  W.advance(w, 8)
  assertEqual(#sessions(old), 2)
end)

test("6.2 rolls: a roll on a new window counts, also right after its id closed (#378 A5)", function()
  local w, _, _, raider = raid()
  W.advance(w, 5)
  raider.ack = false
  drop({ raider }, 1, HELM)
  raider.fire("CANCEL_LOOT_ROLL", 1)
  drop({ raider }, 1, RING) -- in the same frame
  raider.env.RollOnLoot(1, 1)
  W.advance(w, 5)
  word(raider, RING)
  W.advance(w, 5)
  assertEqual(list(raider.rolls), "1:1", "ours by hand: not passed")
end)

test("6.2 rolls: a window closing a second before its time is up has timed out", function()
  local w, old, _, raider, _, all = raid()
  old.ack = false
  drop(all, 1, RING)
  W.advance(w, 59)
  old.fire("CANCEL_LOOT_ROLL", 1)
  W.advance(w, 15)
  assertEqual(list(raider.rolls), "")
  assertEqual(#sessions(old), 0)
end)

test("6.2 rolls: roll info that is late is looked for again, not taken as a no", function()
  local w, old, _, raider, _, all = raid()
  W.advance(w, 5)
  local mine, theirs = old.env.GetLootRollItemInfo, raider.env.GetLootRollItemInfo
  old.env.GetLootRollItemInfo, raider.env.GetLootRollItemInfo = function() end, function() end
  drop(all, 1, RING)
  old.env.GetLootRollItemInfo, raider.env.GetLootRollItemInfo = mine, theirs
  W.advance(w, 10)
  assertEqual(said(old, "You can't win"), 0)
  assertEqual(list(old.rolls), "1:1")
  assertEqual(list(raider.rolls), "1:0")
end)

test("6.2 rolls: drops saved before a /reload wait for a slow roster, not for ever", function()
  for _, comesBack in ipairs({ true, false }) do
    local w, old, _, _, _, all = raid()
    drop(all, 1, RING)
    W.advance(w, 2)
    local back = reload(w, old, true)
    w.leader, w.assist = "Nobody", {}
    W.advance(w, 12)
    assertEqual(said(back, "are in no loot session"), 0, "still trying")
    if comesBack then w.leader = "Oldlead" end
    W.advance(w, 40)
    assertEqual(#sessions(back), comesBack and 1 or 0)
    assertEqual(said(back, "are in no loot session"), comesBack and 0 or 1)
  end
end)

test("6.2 rolls: what is saved is per character; switching off clears only ours", function()
  local w, old = raid()
  drop({ old }, 1, RING)
  W.advance(w, 2)
  local db = old.env.RoomFortyDB
  db.lootRolls["alt-testrealm"] = { pending = { "kept" }, rolled = {}, seen = {} }
  drop({ old }, 2, HELM)
  old.RF.SetModuleEnabled("Loot", false)
  assertEqual(db.lootRolls[key("Oldlead")], nil)
  assertEqual(db.lootRolls["alt-testrealm"].pending[1], "kept")
end)

-- The leader rolled on one of two identical drops (the other they passed by hand,
-- or couldn't confirm). However the word and our windows race, we pass neither.
test("6.2 rolls: the word before both windows: neither identical drop is passed", function()
  local w, _, _, raider = raid()
  W.advance(w, 5)
  word(raider, RING)
  drop({ raider }, 1, RING)
  drop({ raider }, 2, RING)
  W.advance(w, 20)
  assertEqual(list(raider.rolls), "")
  -- A second apart, too, and with the word in between.
  w, _, _, raider = raid()
  W.advance(w, 5)
  drop({ raider }, 1, RING)
  word(raider, RING)
  W.advance(w, 1)
  drop({ raider }, 2, RING)
  W.advance(w, 20)
  assertEqual(list(raider.rolls), "")
  word(raider, RING)
  assertEqual(list(raider.rolls), "1:0 2:0", "until the leader is on both")
end)

test("6.2 rolls: the word before we looked after a /reload or a zone-in: neither is passed", function()
  for _, how in ipairs({ "reload", "zone" }) do
    local w, _, _, raider = raid()
    W.advance(w, 5)
    for id = 1, 2 do raider.items[id] = { link = link(RING), name = "x", quality = 4, need = true } end
    local c = raider
    if how == "reload" then c = reload(w, raider, true) else c.fire("PLAYER_ENTERING_WORLD") end
    word(c, RING)
    W.advance(w, 20)
    assertEqual(list(c.rolls), "", how)
    word(c, RING)
    assertEqual(list(c.rolls), "1:0 2:0", how)
  end
end)

test("6.2 rolls: a new window right after a zone-in waits for the look at those already up", function()
  local w, _, _, raider = raid()
  W.advance(w, 5)
  raider.fire("PLAYER_ENTERING_WORLD")
  raider.items[1] = { link = link(RING), name = "x", quality = 4, need = true } -- up, not heard of yet
  word(raider, RING)
  drop({ raider }, 2, RING)
  W.advance(w, 20)
  assertEqual(list(raider.rolls), "")
end)

test("6.2 rolls: while a window can't be read, nothing is passed: it may be a second copy", function()
  -- Its link comes late.
  local w, _, _, raider = raid()
  W.advance(w, 5)
  drop({ raider }, 1, RING)
  raider.items[2] = { name = "x", quality = 4, need = true }
  raider.fire("START_LOOT_ROLL", 2, 60000)
  W.advance(w, 3)
  word(raider, RING)
  assertEqual(list(raider.rolls), "")
  raider.items[2].link = link(RING)
  W.advance(w, 10)
  assertEqual(list(raider.rolls), "")
  word(raider, RING)
  assertEqual(list(raider.rolls), "1:0 2:0")

  -- It never comes, not even once that window has closed.
  w, _, _, raider = raid()
  W.advance(w, 5)
  drop({ raider }, 1, RING)
  raider.items[2] = { name = "x", quality = 4, need = true }
  raider.fire("START_LOOT_ROLL", 2, 60000)
  word(raider, RING)
  W.advance(w, 10)
  raider.fire("CANCEL_LOOT_ROLL", 2)
  W.advance(w, 45)
  assertEqual(list(raider.rolls), "")

  -- It turns out to be another item, or no item at all.
  for _, other in ipairs({ link(HELM), "|cffffffff|Hcurrency:5|h[Coins]|h|r" }) do
    w, _, _, raider = raid()
    W.advance(w, 5)
    drop({ raider }, 1, RING)
    raider.items[2] = { name = "x", quality = 4, need = true }
    raider.fire("START_LOOT_ROLL", 2, 60000)
    word(raider, RING)
    W.advance(w, 3)
    assertEqual(list(raider.rolls), "")
    raider.items[2].link = other
    W.advance(w, 4)
    assertEqual(list(raider.rolls), "1:0")
  end
end)

test("6.2 rolls: a new drop under an old id, whose close was never heard, needs its own word", function()
  local w, _, _, raider = raid()
  raider.ack = false -- the close never comes
  W.advance(w, 5)
  raider.items[1] = { link = link(RING), name = "x", quality = 4, need = true }
  raider.fire("START_LOOT_ROLL", 1, 10000)
  word(raider, RING)
  W.advance(w, 5)
  assertEqual(list(raider.rolls), "1:0")
  W.advance(w, 10)
  drop({ raider }, 1, RING)
  W.advance(w, 5)
  assertEqual(list(raider.rolls), "1:0", "no word for the new one yet")
  word(raider, RING)
  assertEqual(list(raider.rolls), "1:0 1:0")
end)

test("6.2 rolls: with no end time from the game, a close is no proof that our roll went in", function()
  local w, old, _, raider = raid()
  W.advance(w, 5)
  old.items[1] = { link = link(RING), name = "x", quality = 4, need = true }
  raider.items[1] = { link = link(RING), name = "x", quality = 4, need = true }
  old.env.GetLootRollTimeLeft = function() return nil end
  old.ack = false
  old.fire("PLAYER_ENTERING_WORLD")
  raider.fire("PLAYER_ENTERING_WORLD")
  W.advance(w, 10)
  assertEqual(list(old.rolls), "1:1")
  old.fire("CANCEL_LOOT_ROLL", 1) -- timed out, far sooner than our 30 s guess
  W.advance(w, 15)
  assertEqual(rollWords(w), 0)
  assertEqual(#sessions(old), 0)
  assertEqual(list(raider.rolls), "")
  assertEqual(said(old, "Can't tell if your roll"), 1)
end)

test("6.2 rolls: a drop we can't win is said once per boss", function()
  local w, old = raid()
  drop({ old }, 1, RING, { need = false })
  drop({ old }, 2, RING, { need = false })
  assertEqual(said(old, "You can't win"), 1)
  kill({ old }, 3420)
  drop({ old }, 3, RING, { need = false })
  assertEqual(said(old, "You can't win"), 2)
end)

test("6.2 add: a council member with assist opens a session for what they hold", function()
  local w, _, new, raider = raid()
  kill({ new }, 3420)
  new.Loot.Command("add " .. link(RING) .. " 2")
  W.deliver(w)
  local s = sessions(raider)[1]
  assertEqual(contents(s), "900001x2")
  assertEqual(s.items[1].l, plain(RING))
  assertEqual(s.b, 3420)
  assertEqual(s.open.by, key("Newlead"))
  assertEqual(said(new, "Opened a loot session"), 1)
  new.Loot.Command("add " .. plain(HELM))
  assertEqual(contents(sessions(new)[2]), "900010x1")
end)

test("6.2 add: refused without rights, when off, or with a bad line", function()
  local _, _, new, raider = raid()
  raider.Loot.Command("add " .. link(RING))
  assertEqual(said(raider, "lead or assist can add loot"), 1)
  assertEqual(#sessions(raider), 0)
  for _, bad in ipairs({ "", "ring", link(RING) .. " 0", link(RING) .. " 11", link(RING) .. " two",
    link(RING) .. " " .. link(HELM), "2 " .. link(RING) }) do
    local before = said(new, "Shift-click one item")
    new.Loot.Command("add " .. bad)
    assertEqual(said(new, "Shift-click one item"), before + 1, bad)
  end
  assertEqual(#sessions(new), 0)
  new.RF.SetModuleEnabled("Loot", false)
  new.Loot.Command("add " .. link(RING))
  assertEqual(said(new, "The loot council is off"), 1)
  assertEqual(#sessions(new), 0)
  new.Loot.Command("nonsense")
  assertTrue(said(new, "/tk loot [on|off]") == 1, "other words still reach /tk loot")
end)

test("6.2 rolls: a dungeon or LFR roll doesn't stop the raid's drops from being passed", function()
  for _, where in ipairs({ { "party", 8 }, { "none", 0 }, { "raid", 17 } }) do
    local w, _, _, raider = raid()
    W.advance(w, 5) -- past the look for windows at login
    raider.instance, raider.difficulty = where[1], where[2]
    drop({ raider }, 1, HELM)
    raider.instance, raider.difficulty = "raid", 15
    drop({ raider }, 2, RING)
    settle(w)
    word(raider, RING)
    assertEqual(list(raider.rolls), "2:0", where[1])
  end
  -- A raid we can't read the difficulty of (yet) is no reason to be less careful.
  local w, _, _, raider = raid()
  W.advance(w, 5)
  raider.difficulty = 0
  drop({ raider }, 1, RING)
  raider.difficulty = 15
  drop({ raider }, 2, RING)
  settle(w)
  word(raider, RING)
  assertEqual(list(raider.rolls), "")
end)

test("6.2 rolls: a window that closes before we could read it holds things up for a minute, not for its whole time", function()
  local w, _, _, raider = raid()
  raider.fire("START_LOOT_ROLL", 1, 200000) -- the game knows nothing about it yet
  W.advance(w, 1)
  raider.fire("CANCEL_LOOT_ROLL", 1)
  drop({ raider }, 2, RING)
  settle(w)
  word(raider, RING)
  assertEqual(list(raider.rolls), "", "the word may be about the one we missed")
  W.advance(w, 61)
  drop({ raider }, 3, HELM)
  settle(w)
  word(raider, HELM)
  assertEqual(list(raider.rolls), "3:0")
end)

test("6.2 rolls: flex Mythic (233) is rolled on and filed as Mythic", function()
  local w, old = raid()
  old.difficulty = 233
  drop({ old }, 1, RING)
  assertEqual(list(old.rolls), "1:1")
  assertEqual(old.Loot.Rolls.Difficulty(), 16)
  W.advance(w, 30)
  assertEqual(sessions(old)[1].d, 16)
end)

--- `c`'s addon says `L_RUN` with these fields only: 0.2.13 has `on`, 0.2.14 `on` and `f`.
local function oldRun(w, c, fields)
  local send = c.RF.Comms.Send
  c.RF.Comms.Send = function(kind, data, ...)
    if kind == "L_RUN" then
      local less = {}
      for _, field in ipairs(fields) do less[field] = data[field] end
      data = less
    end
    return send(kind, data, ...)
  end
  c.Loot.TellRun(true)
  W.advance(w, 2)
end

test("6.2 rolls: raiders wait for each word of a leader on 0.2.14 or older (#407 C2)", function()
  for version, fields in pairs({ ["0.2.13"] = { "on" }, ["0.2.14"] = { "on", "f" } }) do
    for _, difficulty in ipairs({ 15, 233 }) do
      local w, old, new, raider, officer, all = raid(true)
      local raiders = { new, raider, officer }
      for _, c in ipairs(all) do c.difficulty = difficulty end
      assertTrue(raider.Loot.LeaderRuns(), "a leader on this version")
      oldRun(w, old, fields)
      assertFalse(raider.Loot.LeaderRuns(), version)
      kill(all, 3420)
      drop(all, 1, RING)
      W.advance(w, 0)
      assertEqual(#raider.rolls, 0, "not at once")
      W.advance(w, 15)
      for _, c in ipairs(raiders) do assertEqual(list(c.rolls), "1:0", version .. ": on their word") end

      -- One they killed this week: they get no window, and can't say so.
      kill(all, 3421)
      drop(raiders, 2, HELM)
      W.advance(w, 30)
      for _, c in ipairs(raiders) do assertEqual(list(c.rolls), "1:0", version .. ": nobody rolled, so no pass") end
      assertEqual(said(raider, NO_WORD), 1)

      -- The lead moves to a council member on this version, then to one on the old one.
      w.leader, w.assist = "Newlead", { Oldlead = true }
      new.Loot.OnRosterUpdate()
      W.advance(w, 2)
      assertTrue(raider.Loot.LeaderRuns())
      oldRun(w, new, fields)
      assertFalse(raider.Loot.LeaderRuns())
    end
  end
end)

test("6.2 rolls: while a leader's words come, nobody is told to roll by hand (#407 C2)", function()
  local w, old, _, raider, _, all = raid(true)
  oldRun(w, old, { "on", "f" })
  kill(all, 3420)
  drop(all, 1, RING)
  W.advance(w, 2)
  assertEqual(list(raider.rolls), "1:0")
  drop({ raider }, 2, HELM) -- this word is slow
  W.advance(w, 20)
  assertEqual(#raider.rolls, 1)
  assertEqual(said(raider, NO_WORD), 0)
end)

test("6.2 rolls: to 0.2.14 and older, a leader saved to a boss here doesn't roll (#407 C2)", function()
  local w, old, _, raider = savedRaid()
  local heard
  raider.RF.Comms.RegisterHandler("L_RUN", {}, function(_, data) heard = data end)
  readyCheck(w)
  assertEqual(heard.on, 1)
  assertEqual(heard.f, 1)
  assertEqual(type(heard.x), "table", "saved to nothing, and it says so")
  assertEqual(#heard.x, 0)
  old.killed["3421-15"] = true
  readyCheck(w)
  assertEqual(heard.on, 0, "they read no more than this, and wait for each word")
  assertEqual(table.concat(heard.x, " "), "3421")
  assertTrue(raider.Loot.LeaderRuns(3420), "we know better")
  assertFalse(raider.Loot.LeaderRuns(3421))
  old.RF.Profile.SetOverride("loot.run", false)
  W.advance(w, 2)
  assertEqual(heard.on, 0)
  assertEqual(heard.x, nil)
  assertFalse(raider.Loot.LeaderRuns(3420))
end)

test("6.2 rolls: nobody passes at once before the game says what the leader killed this week (#407 C2)", function()
  -- The raid meets outside: the lockouts there say nothing about this raid.
  local w, old, _, raider, _, all = savedRaid()
  for _, c in ipairs(all) do c.instance = "none" end
  readyCheck(w)
  assertFalse(raider.Loot.LeaderRuns())
  old.killed["3421-15"] = true
  for _, c in ipairs(all) do c.instance = "raid" end
  drop({ raider }, 1, RING)
  W.advance(w, 1)
  assertEqual(#raider.rolls, 0)
  -- No ready check: a pull timer is enough.
  for _, c in ipairs(all) do c.RF.FireCallback("PULL_STARTED", 10, w.clock + 10) end
  W.advance(w, 2)
  assertTrue(raider.Loot.LeaderRuns(3420))
  assertFalse(raider.Loot.LeaderRuns(3421))

  -- Nor just after a login, when the game hasn't read them yet.
  w, old, _, raider, _, all = savedRaid()
  old.killed["3421-15"] = true
  for i, c in ipairs(w.clients) do
    if c == old then table.remove(w.clients, i) break end
  end
  local back = W.client(w, old.name, old.env.RoomFortyDB, true, function(env, c)
    game(env, c)
    c.killed["3421-15"] = true
    env.RequestRaidInfo = function() end
  end, FILES)
  back.Loot:OnEnable()
  W.advance(w, 5)
  assertFalse(raider.Loot.LeaderRuns(3420))
  back.locks = true
  back.fire("UPDATE_INSTANCE_INFO") -- may even come before the rest of the addon is up
  back.RF.FireCallback("CORE_READY")
  W.advance(w, 1)
  assertTrue(raider.Loot.LeaderRuns(3420))
  assertFalse(raider.Loot.LeaderRuns(3421))
end)
