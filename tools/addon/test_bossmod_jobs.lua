-- The small jobs a boss mod did: /pull and /break, the raid combat log, and the
-- victory and wipe sounds. Each test gets a fresh game with only the files it needs.

local h = ...
local test, assertEqual, assertTrue, assertFalse = h.test, h.assertEqual, h.assertTrue, h.assertFalse

local FILES = {
  "RoomForty/Init", "RoomForty/Profile", "RoomForty/Theme", "RoomForty/Audio", "RoomForty/EncounterBus",
  "RoomForty/Settings", "RoomForty_QoL/Core", "RoomForty_QoL/CombatLog", "RoomForty_Timers/Core", "RoomForty_Timers/Learned", "RoomForty_Timers/Recorder",
  "RoomForty_Timers/Results",
}

local function game(opts, fn)
  local before = {}
  for k, v in pairs(_G) do before[k] = v end
  local g = { now = 1000, chat = {}, timers = {}, sets = {}, sounds = {}, asked = {}, where = "none",
    log = false, cvar = "1", combat = false, ghost = false }
  local frames = {}

  for k in pairs(before) do
    if type(k) == "string" and (string.find(k, "^SLASH_") or k == "RoomForty" or k == "RoomFortyDB") then _G[k] = nil end
  end
  _G.BigWigsLoader, _G.DBM, _G.issecretvalue, _G.hash_SlashCmdList, _G.LibStub = nil, nil, nil, nil, nil
  _G.RoomForty_Data, _G.C_ChatInfo = nil, nil
  _G.SlashCmdList = {}
  _G.DEFAULT_CHAT_FRAME = { AddMessage = function(_, m) g.chat[#g.chat + 1] = m end }
  _G.CreateFrame = function()
    local f = { events = {} }
    function f:RegisterEvent(e) self.events[e] = true end
    function f:UnregisterEvent(e) self.events[e] = nil end
    function f:SetScript(_, script) self.script = script end
    frames[#frames + 1] = f
    return f
  end
  _G.GetTime = function() return g.now end
  _G.GetServerTime = function() return 1800000000 + math.floor(g.now) end
  _G.C_Timer = { After = function(s, f) g.timers[#g.timers + 1] = { at = g.now + s, fn = f } end }
  _G.IsInInstance = function() return g.where ~= "none", g.where end
  _G.GetInstanceInfo = function()
    if g.where == "none" then return "Azeroth", "none", 0, "", 0, 0, false, 0 end
    return "Somewhere", g.where, g.difficulty or 0, "", 30, 0, true, g.map or 2900
  end
  _G.C_PvP = {
    IsRatedBattleground = function() return g.match == "rated" end,
    IsSoloRBG = function() return g.match == "blitz" end,
  }
  _G.InCombatLockdown = function() return g.combat end
  _G.UnitIsDeadOrGhost = function() return g.ghost end
  _G.LoggingCombat = function(set)
    if g.logFails == "error" then error("restricted") end
    if g.logFails then return nil end
    if set ~= nil then
      g.sets[#g.sets + 1] = set
      g.log = set
    end
    return g.log
  end
  _G.C_CVar = {
    GetCVar = function() return g.cvar end,
    SetCVar = function(_, v)
      g.cvar, g.logAtCvar = v, g.log
    end,
  }
  _G.IsInGroup = function() return g.group == true end
  _G.IsInRaid = _G.IsInGroup
  _G.UnitIsGroupLeader = function() return g.leader == true end
  _G.UnitIsGroupAssistant = function() return false end
  _G.C_PartyInfo = { DoCountdown = function(s) g.asked[#g.asked + 1] = s end }
  _G.PlaySound = function(id) g.sounds[#g.sounds + 1] = id return true, 1 end
  _G.PlaySoundFile = _G.PlaySound

  local RF
  local function load()
    frames = {}
    _G.RoomForty = nil
    for _, name in ipairs(FILES) do
      assert(loadfile("assets/addon/" .. name .. ".lua"))((string.match(name, "^[^/]+")), {})
    end
    RF = _G.RoomForty
    g.RF = RF
  end

  function g.fire(event, ...)
    for i = 1, #frames do
      local f = frames[i]
      if f.events[event] and f.script then f.script(f, event, ...) end
    end
  end
  function g.run(seconds)
    g.now = g.now + seconds
    local due = true
    while due do
      due = false
      for i = 1, #g.timers do
        if g.timers[i].at <= g.now then
          table.remove(g.timers, i).fn()
          due = true
          break
        end
      end
    end
  end
  function g.login(initial)
    load()
    g.fire("ADDON_LOADED", "RoomForty")
    g.fire("PLAYER_LOGIN")
    g.fire("PLAYER_ENTERING_WORLD", initial ~= false, initial == false)
    g.run(0.1)
  end
  -- A /reload: saved variables and the game's logging stay, Lua starts again.
  function g.reload()
    g.timers = {}
    g.login(false)
  end
  function g.go(where, difficulty)
    g.where = where
    g.difficulty = difficulty or (where == "raid" and 16) or (where == "party" and 2) or 0
    g.fire("PLAYER_ENTERING_WORLD", false, false)
  end
  function g.slash(word, msg)
    for key, value in pairs(_G) do
      if value == word and type(key) == "string" and string.find(key, "^SLASH_") then
        local handler = SlashCmdList[(string.gsub(key, "^SLASH_(.-)%d+$", "%1"))]
        if handler then return handler(msg) end
      end
    end
    error("nobody has " .. word)
  end
  function g.said(text)
    local n = 0
    for i = 1, #g.chat do
      if string.find(g.chat[i], text, 1, true) then n = n + 1 end
    end
    return n
  end

  local ok, err = pcall(function()
    if opts.before then opts.before(g) end
    g.login()
    fn(g, RF)
  end)
  for k in pairs(_G) do
    if before[k] == nil then _G[k] = nil end
  end
  for k, v in pairs(before) do _G[k] = v end
  if not ok then error(err, 0) end
end

local function bigWigs()
  _G.BigWigsLoader = { RegisterMessage = function() end }
end

-- ---- /pull and /break ------------------------------------------------------

test("Jobs: /pull and /break work like /tk pull and /tk break when the words are free", function()
  game({}, function(g, RF)
    assertEqual(_G.SLASH_ROOMFORTYPULL1, "/pull")
    assertEqual(_G.SLASH_ROOMFORTYBREAK1, "/break")
    g.slash("/pull", "7")
    g.slash("/pull", "cancel")
    g.slash("/pull", "")
    assertEqual(table.concat(g.asked, " "), "7 0 10")
    g.slash("/break", "3")
    assertTrue(RF.EncounterBus.GetState().breakEndAt > g.now)
    g.slash("/break", "0")
    assertEqual(RF.EncounterBus.GetState().breakEndAt, 0)
    g.group = true
    g.slash("/pull", "10")
    assertEqual(g.said("Only the Raid Leader or an Assistant"), 1)
    g.leader = true
    g.slash("/pull", "10")
    assertEqual(#g.asked, 4)
    _G.SlashCmdList.ROOMFORTY("pull 5")
    assertEqual(g.asked[5], 5)
  end)
end)

test("Jobs: a word another addon has stays theirs", function()
  local got
  game({ before = function()
    _G.SLASH_OTHER1, _G.SLASH_OTHER2 = "/other", "/Pull"
    _G.SlashCmdList.OTHER = function(msg) got = msg end
  end }, function(g)
    assertEqual(_G.SLASH_ROOMFORTYPULL1, nil)
    assertEqual(_G.SlashCmdList.ROOMFORTYPULL, nil)
    assertEqual(_G.SLASH_ROOMFORTYBREAK1, "/break")
    g.slash("/Pull", "8")
    assertEqual(got, "8")
  end)
  game({ before = function() _G.hash_SlashCmdList = { ["/BREAK"] = function() end } end }, function()
    assertEqual(_G.SLASH_ROOMFORTYBREAK1, nil)
    assertEqual(_G.SLASH_ROOMFORTYPULL1, "/pull")
  end)
end)

test("Jobs: a hidden value among the slash words is not looked into (#365 A1)", function()
  local HIDDEN, lower = "\1hidden", string.lower
  string.lower = function(s)
    if s == HIDDEN then error("touched a hidden value") end
    return lower(s)
  end
  local ok, err = pcall(game, { before = function()
    _G.SLASH_SECRET1 = HIDDEN
    _G.issecretvalue = function(v) return v == HIDDEN end
  end }, function()
    assertEqual(_G.SLASH_ROOMFORTYPULL1, "/pull")
  end)
  string.lower = lower
  if not ok then error(err, 0) end
end)

test("Jobs: with a boss mod we take neither word", function()
  game({ before = bigWigs }, function()
    assertEqual(_G.SLASH_ROOMFORTYPULL1, nil)
    assertEqual(_G.SLASH_ROOMFORTYBREAK1, nil)
  end)
  game({ before = function() _G.DBM = { RegisterCallback = function() end } end }, function()
    assertEqual(_G.SLASH_ROOMFORTYPULL1, nil)
  end)
end)

test("Jobs: a boss mod that registers the word later gets it, even through our handler", function()
  game({}, function(g)
    local ourHandler = _G.SlashCmdList.ROOMFORTYPULL
    local got
    bigWigs()
    _G.SLASH_BIGWIGSPULL1 = "/pull"
    _G.SlashCmdList.BIGWIGSPULL = function(msg) got = msg end
    ourHandler("12")
    assertEqual(got, "12")
    assertEqual(#g.asked, 0)
  end)
end)

-- ---- Combat log ------------------------------------------------------------

test("Jobs: the log goes on in a raid and off a few seconds after", function()
  game({}, function(g)
    g.go("party")
    assertEqual(#g.sets, 0)
    g.go("raid")
    assertTrue(g.log)
    assertEqual(g.said("Combat log on: Mythic Raid."), 1)
    g.go("raid")
    g.fire("ZONE_CHANGED_NEW_AREA")
    assertEqual(#g.sets, 1)
    g.go("none")
    g.run(4)
    assertTrue(g.log, "not yet")
    g.run(2)
    assertFalse(g.log)
    assertEqual(g.RF.Profile.GetDB().combatLogOurs, nil)
  end)
end)

test("Jobs: a quick way out and back, or a corpse run, keeps the log on", function()
  game({}, function(g)
    g.go("raid")
    g.go("none")
    g.run(3)
    g.go("raid")
    g.run(10)
    assertEqual(#g.sets, 1)
    -- Out, in and out again: the wait starts over with the last way out.
    g.go("none")
    g.run(3)
    g.go("raid")
    g.go("none")
    g.run(3)
    assertTrue(g.log, "the first wait must not count")
    g.go("raid")
    g.ghost = true
    g.go("none")
    g.run(30)
    g.run(30)
    assertTrue(g.log, "still a ghost")
    g.ghost = false
    g.run(6)
    assertFalse(g.log)
  end)
end)

test("Jobs: a /reload in the raid or on the way out doesn't forget who started the log", function()
  game({}, function(g)
    g.go("raid")
    g.reload()
    assertEqual(#g.sets, 1)
    g.go("none")
    g.reload()
    g.run(6)
    assertFalse(g.log)
  end)
end)

test("Jobs: a log the player or another addon started is left alone", function()
  game({ before = function(g) g.log = true end }, function(g)
    g.go("raid")
    g.go("none")
    g.run(10)
    assertEqual(#g.sets, 0)
    assertTrue(g.log)
  end)
  -- Saved as ours from an earlier game session, which is over.
  game({}, function(g)
    g.RF.Profile.GetDB().combatLogOurs = true
    g.log, g.timers = true, {}
    g.login(true)
    g.run(10)
    assertEqual(#g.sets, 0)
  end)
end)

test("Jobs: a log turned off inside stays off until the next pull, then starts once", function()
  game({}, function(g, RF)
    g.go("raid")
    g.log = false
    g.fire("ZONE_CHANGED_NEW_AREA")
    g.go("raid")
    assertFalse(g.log)
    RF.EncounterBus.StartPull(10)
    assertTrue(g.log)
    g.log = false
    g.fire("ZONE_CHANGED_NEW_AREA")
    assertFalse(g.log)
    RF.EncounterBus.StartEncounter(3420, "Test Boss", 16, 20)
    assertTrue(g.log)
    assertEqual(#g.sets, 3)
  end)
end)

test("Jobs: the setting and the module off", function()
  for _, key in ipairs({ "qol.autoCombatLog", "modules.QoL.enabled" }) do
    game({}, function(g, RF)
      RF.Profile.SetOverride(key, false)
      g.go("raid")
      RF.EncounterBus.StartPull(10)
      assertEqual(#g.sets, 0, key)
      RF.Profile.SetOverride(key, true)
      assertTrue(g.log, key .. " on again inside")
      -- Off mid-raid: what we started ends, unless it is switched on again at once.
      RF.Profile.SetOverride(key, false)
      g.run(3)
      RF.Profile.SetOverride(key, true)
      g.run(10)
      assertTrue(g.log, key .. " a second thought")
      assertEqual(#g.sets, 1)
      RF.Profile.SetOverride(key, false)
      g.run(6)
      assertFalse(g.log, key)
      g.go("none")
      g.go("raid")
      assertFalse(g.log, key)
    end)
  end
end)

local function choose(g, list) g.RF.Profile.SetOverride("qol.combatLogIn", list) end

test("Jobs: by default the log is for Heroic and Mythic raids only", function()
  for _, case in ipairs({ { "raid", 16, true }, { "raid", 15, true }, { "raid", 14 }, { "raid", 17 }, { "raid", 33 },
    { "party", 8 }, { "party", 23 }, { "party", 2 }, { "party", 1 }, { "scenario", 208 }, { "scenario", 12 }, { "arena" }, { "pvp" } }) do
    game({}, function(g)
      g.go(case[1], case[2])
      g.fire("PVP_MATCH_ACTIVE")
      g.run(10)
      assertEqual(g.log, case[3] == true, case[1] .. " " .. tostring(case[2]))
    end)
  end
end)

test("Jobs: each choice records its own kind of place and nothing else", function()
  local places = {
    raidMythic = { "raid", 16 }, raidHeroic = { "raid", 15 }, raidNormal = { "raid", 14 }, raidFinder = { "raid", 17 },
    keystone = { "party", 8 }, dungeonMythic = { "party", 23 }, dungeonHeroic = { "party", 2 }, dungeonNormal = { "party", 1 },
    delve = { "scenario", 208 }, scenario = { "scenario", 12 },
    arena = { "arena" }, bgRated = { "pvp", nil, "rated" }, bgBlitz = { "pvp", nil, "blitz" }, bg = { "pvp" },
  }
  game({}, function(g, RF)
    local options
    for _, item in ipairs(RF.Profile.SCHEMA) do
      if item.key == "qol.combatLogIn" then options = item.options end
    end
    assertEqual(#options, 14)
    for _, option in ipairs(options) do
      choose(g, option[1])
      for id, where in pairs(places) do
        g.match = where[3]
        g.go(where[1], where[2])
        local expect = id == option[1] or (option[1] == "keystone" and id == "dungeonMythic")
        assertEqual(g.log, expect, option[1] .. " in " .. id)
        g.go("none")
        g.run(6)
        assertFalse(g.log)
      end
      assertTrue(g.said("Combat log on: " .. option[2] .. ".") > 0, option[2])
    end
  end)
end)

test("Jobs: the log is on before a key starts and stays on through it", function()
  game({}, function(g)
    choose(g, "keystone")
    g.go("party", 23)
    assertTrue(g.log)
    assertEqual(g.said("Combat log on: Mythic+ Dungeons."), 1)
    g.difficulty = 8
    g.fire("CHALLENGE_MODE_START", 500)
    g.run(10)
    assertEqual(#g.sets, 1)
  end)
end)

test("Jobs: a difficulty changed inside, or known a moment late", function()
  game({}, function(g)
    g.go("raid", 14)
    assertFalse(g.log)
    g.difficulty = 15
    g.fire("PLAYER_DIFFICULTY_CHANGED")
    assertTrue(g.log)
    assertEqual(g.said("Combat log on: Heroic Raid."), 1)
    g.difficulty = 16
    g.fire("PLAYER_DIFFICULTY_CHANGED")
    g.run(10)
    assertEqual(#g.sets, 1, "one log for both")
    g.difficulty = 14
    g.fire("PLAYER_DIFFICULTY_CHANGED")
    g.run(6)
    assertFalse(g.log)
  end)
  game({}, function(g)
    g.go("raid", 0)
    assertFalse(g.log)
    g.difficulty = 16
    g.run(3)
    assertTrue(g.log)
  end)
  -- The kind of a match is known once it runs.
  game({}, function(g)
    choose(g, "bgRated")
    g.go("pvp")
    assertFalse(g.log)
    g.match = "rated"
    g.fire("PVP_MATCH_ACTIVE")
    assertTrue(g.log)
  end)
end)

test("Jobs: from one chosen place straight into another is a new visit", function()
  game({}, function(g)
    choose(g, "raidHeroic,keystone")
    g.go("raid", 15)
    g.log = false
    g.go("raid", 15)
    assertFalse(g.log, "turned off by hand on this visit")
    g.map = 2901
    g.go("party", 23)
    assertTrue(g.log)
  end)
end)

test("Jobs: a queue straight from one battleground into another is a new visit (#370 A2)", function()
  for _, kind in ipairs({ { "bg", "pvp" }, { "arena", "arena" } }) do
    game({}, function(g)
      choose(g, kind[1])
      g.map = 726
      g.go(kind[2])
      assertTrue(g.log)
      g.log = false -- /combatlog, in the first match
      g.fire("ZONE_CHANGED_NEW_AREA")
      assertFalse(g.log, "off stays off in the same one")
      g.map = 2106
      g.go(kind[2])
      assertTrue(g.log, kind[1])
    end)
  end
end)

test("Jobs: with the log switched off, a slow difficulty sets no timer (#370 A3)", function()
  game({}, function(g)
    g.RF.Profile.SetOverride("qol.autoCombatLog", false)
    g.run(10)
    local timers = #g.timers
    g.go("raid", 0)
    assertEqual(#g.timers, timers)
    g.RF.Profile.SetOverride("qol.autoCombatLog", true)
    g.go("raid", 0)
    assertTrue(#g.timers > timers)
  end)
end)

test("Jobs: a choice taken away inside ends the log, no choice records nothing", function()
  game({}, function(g)
    g.go("raid", 15)
    choose(g, "raidMythic")
    assertTrue(g.log)
    g.run(6)
    assertFalse(g.log)
    choose(g, "")
    g.go("raid", 16)
    g.RF.EncounterBus.StartPull(10)
    assertFalse(g.log)
  end)
end)

test("Jobs: the chat line can be switched off", function()
  game({ before = function(g) g.cvar = "0" end }, function(g, RF)
    RF.Profile.SetOverride("qol.combatLogChat", false)
    g.go("raid")
    assertTrue(g.log)
    assertEqual(g.said("Combat log"), 0)
  end)
end)

test("Jobs: a game that won't say or refuses gives no error and no claim", function()
  for _, how in ipairs({ "nil", "error" }) do
    game({ before = function(g) g.logFails = how end }, function(g, RF)
      g.go("raid")
      assertEqual(RF.Profile.GetDB().combatLogOurs, nil, how)
      assertEqual(g.said("Combat log"), 0, how)
      assertEqual(g.said("failed"), 0, how)
      g.logFails = nil
      RF.EncounterBus.StartPull(10)
      assertTrue(g.log, how)
      g.logFails = how
      g.go("none")
      g.run(6)
      assertTrue(RF.Profile.GetDB().combatLogOurs, how .. ": still ours to turn off")
      g.logFails = nil
      g.go("none")
      g.run(6)
      assertFalse(g.log, how)
    end)
  end
end)

test("Jobs: advanced logging is turned on with the log, never in combat", function()
  game({ before = function(g) g.cvar = "0" end }, function(g)
    g.go("raid")
    assertEqual(g.cvar, "1")
    assertEqual(g.logAtCvar, false, "set before the log starts")
    assertEqual(g.said("Combat log and Advanced Combat Logging on: Mythic Raid."), 1)
  end)
  game({ before = function(g) g.cvar, g.combat = "0", true end }, function(g)
    g.go("raid")
    assertTrue(g.log)
    assertEqual(g.cvar, "0")
    g.combat = false
    g.fire("PLAYER_REGEN_ENABLED")
    assertEqual(g.cvar, "1")
    assertEqual(g.said("Advanced Combat Logging is on."), 1)
  end)
  game({ before = function(g) g.cvar, g.log = "0", true end }, function(g)
    g.go("raid")
    assertEqual(g.cvar, "0", "not our log")
  end)
end)

-- ---- Victory and wipe sounds -----------------------------------------------

test("Jobs: victory and wipe sounds, and when they stay quiet", function()
  game({}, function(g, RF)
    local function pull(success)
      g.sounds = {}
      RF.EncounterBus.StartEncounter(3420, "Test Boss", 16, 20)
      g.now = g.now + 60
      RF.EncounterBus.EndEncounter(3420, "Test Boss", 16, 20, success)
      return table.concat(g.sounds, " ")
    end
    RF.SetModuleEnabled("Timers", true)
    assertEqual(RF.Profile.Get("timers.victorySound"), "None")
    assertEqual(pull(1), "")
    RF.Profile.SetOverride("timers.victorySound", "Raid Warning")
    RF.Profile.SetOverride("timers.wipeSound", "Ready Check")
    assertEqual(pull(1), "8959")
    assertEqual(pull(0), "8960")
    for _, key in ipairs({ "modules.Timers.muted", "audio.enabled" }) do
      RF.Profile.SetOverride(key, key ~= "audio.enabled")
      assertEqual(pull(1), "", key)
      RF.Profile.SetOverride(key, key == "audio.enabled")
    end
    RF.SetModuleEnabled("Timers", false)
    assertEqual(pull(1), "")
    RF.SetModuleEnabled("Timers", true)
    bigWigs()
    assertEqual(pull(1), "")
    assertEqual(pull(0), "")
  end)
end)

test("Jobs: the pull is counted aloud by default", function()
  game({}, function(_, RF)
    assertEqual(RF.Profile.Get("timers.pullCount"), true)
  end)
end)

test("Jobs: flex Mythic (233) records as a Mythic raid", function()
  game({}, function(g)
    choose(g, "raidMythic")
    g.go("raid", 233)
    assertTrue(g.log)
    assertEqual(g.said("Combat log on: Mythic Raid."), 1)
  end)
end)
