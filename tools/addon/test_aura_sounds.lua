-- [RoomForty_Auras] Guild sounds against a stand-in for C_UnitAuras that refuses while
-- auras are secret, errors on what the game would not take, and counts a removal in a
-- restriction, since that sound could not come back.
local t = ...
local assertEqual, assertTrue, assertFalse, test = t.assertEqual, t.assertTrue, t.assertFalse, t.test

local GLOBALS = { "C_UnitAuras", "C_Secrets", "C_Timer", "GetInstanceInfo", "IsInRaid", "GetNumGroupMembers",
  "UnitExists", "UnitName", "UnitGroupRolesAssigned", "UnitIsDeadOrGhost", "UnitIsUnit", "IsEncounterInProgress",
  "C_InstanceEncounter", "DEFAULT_CHAT_FRAME", "CreateFrame", "GetSpecialization", "GetSpecializationInfo",
  "C_SpecializationInfo", "GetRaidRosterInfo", "BigWigsLoader", "PlaySoundFile", "RoomForty_Data" }

local function rule(id, spellId, unit, more)
  local out = { id = id, spellId = spellId, name = "Synthetic " .. id, on = "gain", unit = unit, sound = "Raid Warning" }
  for k, v in pairs(more or {}) do out[k] = v end
  return out
end

-- A mocked WoW. `G.roster` is the raid as { name, role }; raid1 is me.
-- As Data.lua writes them: a boss's id is a number there.
local function asWritten(docs)
  local out = {}
  for id, rules in pairs(docs) do out[tonumber(id) or id] = rules end
  return out
end

local function game(docs, fn)
  t.mocked(function(env)
    local saved = {}
    for _, name in ipairs(GLOBALS) do saved[name] = _G[name] end
    local G = { RF = env.RF, sounds = {}, adds = 0, calls = 0, removes = 0, lastId = 0, secret = false, encounter = false,
      difficulty = 16, role = "DAMAGER", timers = {}, chat = {}, made = {}, violations = {}, played = {},
      roster = { { "Tester", "DAMAGER" }, { "Tankone", "TANK" }, { "Tanktwo", "TANK" } } }
    local function restricted() return G.secret or G.encounter end
    _G.C_UnitAuras = {
      AddAuraSound = function(trigger, info)
        assert(trigger == 0 or trigger == 1 or trigger == 2, "bad trigger")
        assert(type(info.unitToken) == "string" and info.unitToken ~= "", "no unitToken")
        assert(type(info.spellID) == "number", "no spellID")
        assert((info.soundFileName == nil) ~= (info.soundFileID == nil), "one of soundFileName and soundFileID")
        assert(info.soundFileName == nil or type(info.soundFileName) == "string", "bad soundFileName")
        assert(info.soundFileID == nil or type(info.soundFileID) == "number", "bad soundFileID")
        local every = info.throttleSeconds
        assert(every == nil or (every >= 0 and every <= 5), "bad throttleSeconds")
        G.calls = G.calls + 1
        if restricted() or G.refuse then return nil end
        G.adds, G.lastId = G.adds + 1, G.lastId + 1
        G.sounds[G.lastId] = { trigger = trigger, info = info }
        return G.lastId
      end,
      RemoveAuraSound = function(id)
        if restricted() then G.violations[#G.violations + 1] = "removed in a restriction" end
        assert(G.sounds[id], "no such sound")
        G.sounds[id], G.removes = nil, G.removes + 1
      end,
    }
    _G.C_Secrets = { ShouldAurasBeSecret = function() return G.secret end }
    _G.C_InstanceEncounter = nil
    _G.IsEncounterInProgress = function() return G.encounter end
    _G.C_Timer = { After = function(seconds, f) G.timers[#G.timers + 1] = { seconds, f } end }
    _G.GetInstanceInfo = function()
      return "Place", G.difficulty and "raid" or "none", G.difficulty or 0
    end
    local function member(unit)
      return G.roster[tonumber(string.match(unit, "^raid(%d+)$")) or (unit == "player" and 1) or 0]
    end
    _G.IsInRaid = function() return G.difficulty ~= nil end
    _G.GetNumGroupMembers = function() return #G.roster end
    _G.UnitExists = function(unit) return member(unit) ~= nil end
    _G.UnitName = function(unit) local m = member(unit); return m and m[1] end
    _G.UnitGroupRolesAssigned = function(unit) return unit == "player" and G.role or member(unit)[2] end
    _G.UnitIsDeadOrGhost = function() return false end
    _G.UnitIsUnit = function(a, b) return member(a) == member(b) end
    _G.GetRaidRosterInfo = function(i) return G.roster[i] and G.roster[i][1], 0, G.group or 1 end
    _G.C_SpecializationInfo = nil
    _G.GetSpecialization = function() return 1 end
    _G.GetSpecializationInfo = function() return 70, "Spec", nil, nil, G.role end
    _G.BigWigsLoader = nil
    _G.DEFAULT_CHAT_FRAME = { AddMessage = function(_, m) G.chat[#G.chat + 1] = m end }
    _G.PlaySoundFile = function(file, channel) G.played[#G.played + 1] = { file, channel }; return true, 1 end
    local create = saved.CreateFrame
    _G.CreateFrame = function(...)
      local f = create(...)
      G.made[#G.made + 1] = f
      return f
    end
    _G.RoomForty_Data = docs and { auraRules = asWritten(docs) } or {}

    -- One frame: the timers due at once. The 3 s ones stay for `G.later`.
    function G.step()
      local now = G.timers
      G.timers = {}
      local ran = false
      for _, timer in ipairs(now) do
        if timer[1] < 3 then
          ran = true
          timer[2]()
        else
          G.timers[#G.timers + 1] = timer
        end
      end
      return ran
    end
    function G.tick()
      local frames = 0
      while G.step() do
        frames = frames + 1
        assert(frames < 100, "timers never end")
      end
      return frames
    end
    function G.later()
      local now = G.timers
      G.timers = {}
      for _, timer in ipairs(now) do timer[2]() end
      G.tick()
    end
    function G.fire(event)
      for _, f in ipairs(G.made) do
        if f._events and f._events[event] and f._scripts.OnEvent then f._scripts.OnEvent(f, event) end
      end
    end
    -- Whether the sounds' own frame listens: other modules take some of these events too.
    function G.listening()
      for _, f in ipairs(G.made) do
        local e = f._events
        if e and e.ADDON_RESTRICTION_STATE_CHANGED and e.PLAYER_SPECIALIZATION_CHANGED and e.PLAYER_DIFFICULTY_CHANGED then
          return true
        end
      end
      return false
    end
    function G.set(key, value) G.RF.Profile.SetOverride(key, value); G.tick() end
    function G.on()
      G.RF.SetModuleEnabled("Auras", true)
      G.RF.FireCallback("CORE_READY")
      G.tick()
    end
    -- "trigger unit spellId" of everything in the game, sorted.
    function G.list()
      local out = {}
      for _, s in pairs(G.sounds) do out[#out + 1] = s.trigger .. " " .. s.info.unitToken .. " " .. s.info.spellID end
      table.sort(out)
      return table.concat(out, ", ")
    end
    function G.info(spellId, unit)
      for _, s in pairs(G.sounds) do
        if s.info.spellID == spellId and (not unit or s.info.unitToken == unit) then return s.info end
      end
    end

    local ok, err = pcall(fn, G)
    for _, name in ipairs(GLOBALS) do _G[name] = saved[name] end
    if not ok then error(err, 0) end
    assert(#G.violations == 0, G.violations[1])
  end)
end

test("aura sounds: registered per unit, with trigger, channel and time between plays", function()
  game({ always = { rule("ume0000", 1, "me"), rule("uraid000", 2, "raid", { on = "fade" }) },
    ["3009"] = { rule("uboss000", 3, "boss", { on = "stack", every = 2.5 }) } }, function(G)
    G.on()
    assertEqual(G.list(), "0 player 1, 1 boss1 3, 1 boss2 3, 1 boss3 3, 1 boss4 3, 1 boss5 3, 2 player 2, 2 raid2 2, 2 raid3 2")
    local me = G.info(1)
    assertEqual(me.soundFileID, 567397)
    assertEqual(me.outputChannel, "Master")
    assertEqual(me.throttleSeconds, nil)
    assertEqual(G.info(2).throttleSeconds, 1)
    assertEqual(G.info(3).throttleSeconds, 2.5)
  end)
end)

test("aura sounds: the same sound is never registered twice, the raid's and mine included", function()
  game({ always = { rule("uaaaaaa", 1, "me"), rule("ubbbbbb", 1, "raid"), rule("ucccccc", 1, "me") } }, function(G)
    G.on()
    assertEqual(G.list(), "0 player 1, 0 raid2 1, 0 raid3 1")
    G.fire("GROUP_ROSTER_UPDATE")
    G.tick()
    assertEqual(G.adds, 3)
    assertEqual(G.removes, 0)
  end)
end)

test("aura sounds: a change adds and removes exactly what changed", function()
  game({ always = { rule("ume0000", 1, "me"), rule("uraid000", 2, "raid") } }, function(G)
    G.on()
    assertEqual(G.adds, 4)
    G.roster[3] = nil
    G.fire("GROUP_ROSTER_UPDATE")
    G.tick()
    assertEqual(G.list(), "0 player 1, 0 player 2, 0 raid2 2")
    assertEqual(G.adds, 4)
    assertEqual(G.removes, 1)
    G.set("audio.channel", "SFX") -- every registration has the channel in it
    assertEqual(G.removes, 4)
    assertEqual(G.adds, 7)
    assertEqual(G.info(1).outputChannel, "SFX")
  end)
end)

test("aura sounds: nothing at all with the module off, and everything goes when it is switched off", function()
  local docs = { always = { rule("ume0000", 1, "me") } }
  game(docs, function(G)
    G.RF.FireCallback("CORE_READY")
    G.RF.FireCallback("PROFILE_CHANGED")
    G.set("audio.channel", "SFX")
    G.set("auras.guildSounds", false)
    G.set("auras.guildSounds", true)
    assertFalse(G.listening())
    assertEqual(G.adds, 0)
    assertEqual(#G.timers, 0)
    G.on()
    assertEqual(G.adds, 1)
    assertTrue(G.listening())
    G.RF.SetModuleEnabled("Auras", false)
    G.tick()
    assertEqual(G.list(), "")
    assertFalse(G.listening())
  end)
end)

test("aura sounds: the Guild sounds switch and Addon Audio take them out", function()
  game({ always = { rule("ume0000", 1, "me") } }, function(G)
    G.on()
    for _, key in ipairs({ "auras.guildSounds", "audio.enabled" }) do
      G.set(key, false)
      assertEqual(G.list(), "", key)
      G.set(key, true)
      assertEqual(G.list(), "0 player 1", key)
    end
  end)
end)

test("aura sounds: nothing is added or removed while restricted, and it is done afterwards", function()
  for _, what in ipairs({ "secret", "encounter" }) do
    local docs = { always = { rule("ume0000", 1, "me"), rule("uraid000", 2, "raid") } }
    game(docs, function(G)
      G.on()
      G[what] = true
      G.roster[3] = nil
      G.roster[4] = { "Latecomer", "HEALER" }
      G.fire("GROUP_ROSTER_UPDATE")
      G.tick()
      G.set("auras.guildSounds", false)
      G.set("auras.guildSounds", true)
      G.fire("PLAYER_REGEN_ENABLED") -- still restricted
      G.tick()
      assertEqual(G.adds, 4, what)
      assertEqual(G.removes, 0, what)
      G[what] = false
      G.fire("ADDON_RESTRICTION_STATE_CHANGED")
      G.tick()
      assertEqual(G.list(), "0 player 1, 0 player 2, 0 raid2 2, 0 raid4 2", what)
      assertEqual(G.removes, 1, what)
    end)
  end
end)

test("aura sounds: switched off in a fight, they are removed after it", function()
  game({ always = { rule("ume0000", 1, "me") } }, function(G)
    G.on()
    G.encounter = true
    G.RF.SetModuleEnabled("Auras", false)
    G.tick()
    assertEqual(G.list(), "0 player 1")
    G.encounter = false
    G.fire("PLAYER_REGEN_ENABLED")
    G.tick()
    assertEqual(G.list(), "")
    assertFalse(G.listening())
  end)
end)

test("aura sounds: a login in a fight, a refusal and no way to ask all wait and try again", function()
  local docs = { always = { rule("ume0000", 1, "me") } }
  game(docs, function(G)
    G.secret = true
    G.on()
    assertEqual(G.adds, 0)
    G.secret, G.refuse = false, true -- nil from the game, whatever we were told
    G.fire("ADDON_RESTRICTION_STATE_CHANGED")
    G.tick()
    assertEqual(G.adds, 0)
    G.refuse = false
    G.fire("PLAYER_REGEN_ENABLED")
    G.tick()
    assertEqual(G.list(), "0 player 1")
  end)
  game(docs, function(G)
    local ask = _G.C_Secrets.ShouldAurasBeSecret
    for _, answer in ipairs({ function() return nil end, function() error("no") end }) do
      _G.C_Secrets.ShouldAurasBeSecret = answer
      assertFalse(G.RF.Auras.Sounds.MayRegister())
    end
    _G.C_Secrets = nil
    assertFalse(G.RF.Auras.Sounds.MayRegister())
    _G.C_Secrets = { ShouldAurasBeSecret = ask }
    assertTrue(G.RF.Auras.Sounds.MayRegister())
  end)
end)

test("aura sounds: the co-tank's follow a swap, only while I tank", function()
  game({ always = { rule("ucotank", 1, "cotank") } }, function(G)
    G.role, G.roster[1][2] = "TANK", "TANK"
    G.roster[3][2] = "HEALER"
    G.on()
    assertEqual(G.list(), "0 raid2 1")
    G.roster[2][2], G.roster[3][2] = "DAMAGER", "TANK"
    G.fire("PLAYER_ROLES_ASSIGNED")
    G.tick()
    assertEqual(G.list(), "0 raid3 1")
    G.role = "DAMAGER"
    G.fire("PLAYER_SPECIALIZATION_CHANGED")
    G.tick()
    assertEqual(G.list(), "")
  end)
end)

test("aura sounds: 200 at most; me, co-tank and boss before the raid, and said once", function()
  local rules = {}
  for i = 1, 10 do rules[#rules + 1] = rule("uraid0" .. i, 100 + i, "raid") end
  rules[#rules + 1] = rule("ume0000", 1, "me")
  rules[#rules + 1] = rule("uboss000", 2, "boss")
  rules[#rules + 1] = rule("ucotank", 3, "cotank")
  game({ always = rules }, function(G)
    G.role, G.roster[1][2] = "TANK", "TANK"
    for i = 4, 30 do G.roster[i] = { "Raider" .. i, "DAMAGER" } end
    G.RF.SetModuleEnabled("Auras", true)
    G.RF.FireCallback("CORE_READY")
    local frames = G.tick()
    local n = 0
    for _ in pairs(G.sounds) do n = n + 1 end
    assertEqual(n, 200)
    assertEqual(frames, 8, "25 a frame, after the debounce")
    assertTrue(G.info(1) ~= nil and G.info(2, "boss5") ~= nil and G.info(3, "raid2") ~= nil)
    G.fire("GROUP_ROSTER_UPDATE")
    G.tick()
    assertEqual(#G.chat, 1)
    assertTrue(string.find(G.chat[1], "107 more", 1, true) ~= nil, G.chat[1]) -- 1 + 1 + 5 + 10 * 30 - 200
  end)
end)

test("aura sounds: a fight that starts while they are spread over frames stops the rest", function()
  local rules = {}
  for i = 1, 60 do rules[i] = rule("ume00" .. i, i, "me") end
  game({ always = rules }, function(G)
    G.RF.SetModuleEnabled("Auras", true)
    G.RF.FireCallback("CORE_READY")
    local debounce = G.timers
    G.timers = {}
    for _, timer in ipairs(debounce) do timer[2]() end
    assertEqual(G.adds, 25)
    G.encounter = true
    G.tick()
    assertEqual(G.adds, 25)
    assertEqual(G.calls, 25, "nothing is asked of the game in a fight")
    G.encounter = false
    G.fire("PLAYER_REGEN_ENABLED")
    G.tick()
    assertEqual(G.adds, 60)
  end)
end)

test("aura sounds: diffs hold my raid difficulty; without diffs also outside a raid", function()
  game({ always = { rule("uany000", 1, "me"), rule("uheroic", 2, "me", { diffs = { 15 } }) } }, function(G)
    G.difficulty = nil
    G.on()
    assertEqual(G.list(), "0 player 1")
    G.difficulty = 15
    G.fire("PLAYER_DIFFICULTY_CHANGED")
    G.tick()
    assertEqual(G.list(), "0 player 1, 0 player 2")
    G.difficulty = 16
    G.fire("PLAYER_ENTERING_WORLD")
    G.tick()
    assertEqual(G.list(), "0 player 1")
  end)
end)

test("aura sounds: who is matched as the reminders do", function()
  game({ always = { rule("utank00", 1, "me", { who = { "tank" } }), rule("umix000", 2, "me", { who = { "g2", "healer" } }),
    rule("ujunk00", 3, "me", { who = "tank" }) } }, function(G)
    G.on()
    assertEqual(G.list(), "")
    G.role = "TANK"
    G.fire("PLAYER_ROLES_ASSIGNED")
    G.tick()
    assertEqual(G.list(), "0 player 1")
    G.role, G.group = "HEALER", 2
    G.fire("GROUP_ROSTER_UPDATE")
    G.tick()
    assertEqual(G.list(), "0 player 2")
    G.RF.GetModule("Reminders").TagMatcher = nil -- the reminders addon is off
    G.fire("GROUP_ROSTER_UPDATE")
    G.tick()
    assertEqual(G.list(), "")
  end)
end)

test("aura sounds: a muted rule stays muted when officers change it, per profile", function()
  local docs = { always = { rule("uaaaaaa", 1, "me"), rule("ubbbbbb", 2, "me") } }
  game(docs, function(G)
    local rules = G.RF.Auras.Rules
    G.on()
    rules.SetMuted("uaaaaaa", true)
    rules.SetMuted("ubbbbbb", true)
    rules.SetMuted("ubbbbbb", false)
    G.tick()
    assertEqual(G.list(), "0 player 2")
    _G.RoomForty_Data = { auraRules = { always = { rule("uaaaaaa", 9, "me", { name = "Renamed", sound = "Ready Check" }), docs.always[2] } } }
    G.RF.FireCallback("CORE_READY") -- a /reload with new data
    G.tick()
    assertEqual(G.list(), "0 player 2")
    local first = G.RF.Profile.GetActiveProfileName()
    assert(G.RF.Profile.CreateProfile("Other"))
    G.RF.Profile.SelectProfile("Other")
    G.RF.SetModuleEnabled("Auras", true) -- a new profile starts from the guild's settings
    G.tick()
    assertEqual(G.list(), "0 player 2, 0 player 9")
    G.RF.Profile.SelectProfile(first)
    G.tick()
    assertEqual(G.list(), "0 player 2")
  end)
end)

test("aura sounds: the sound is found as reminders find it, else the warning sound", function()
  game({}, function(G)
    local rules = G.RF.Auras.Rules
    _G.RoomForty_SoundPack = nil
    local fetch = G.RF.Theme.FetchSound
    G.RF.Theme.FetchSound = function(name)
      if name == "Mine" then return "Interface\\mine.ogg", false end
      return fetch(name)
    end
    assertEqual(rules.SoundFile("Mine"), "Interface\\mine.ogg")
    assertEqual(rules.SoundFile("Nobody has this"), 567397)
    assertEqual(rules.SoundFile("Ready Check"), 567478)
    assertEqual(rules.SoundFile("Alarm Clock"), 567397)
    assertFalse(select(2, rules.SoundFile("Alarm Clock")))
    assertTrue(select(2, rules.SoundFile("Ready Check")))
    G.RF.Profile.SetOverride("audio.warnSound", "Mine")
    assertEqual(rules.SoundFile("Nobody has this"), "Interface\\mine.ogg")
    assertEqual(rules.SoundFile("PvP Queue Ready"), "Interface\\mine.ogg")
    assertEqual(rules.SoundFile("Raid Warning"), 567397)
  end)
end)

test("aura sounds: data without auraRules, and rules we can't use, do nothing", function()
  game(nil, function(G)
    G.on()
    assertEqual(G.adds, 0)
    assertFalse(G.listening())
  end)
  game({ always = { rule("uaaaaaa", 0, "me"), rule("ubbbbbb", 1, "target"), rule("ucccccc", 1, "me", { on = "apply" }),
    rule("udddddd", 1, "me", { diffs = 16 }), "junk" }, ["3009"] = "junk" }, function(G)
    G.on()
    assertEqual(G.adds, 0)
  end)
  -- One we can't read never silences the others, nor does it count as "everyone".
  local unread = {}
  for i, who in ipairs({ { 5 }, { "healer", {} }, { true, "all" }, { [2] = 5 } }) do unread[i] = rule("uwho00" .. i, 1 + i, "me", { who = who }) end
  unread[#unread + 1] = rule("ufine00", 1, "me", { who = { "all" } })
  game({ always = unread }, function(G)
    G.on()
    assertEqual(G.list(), "0 player 1")
    assertEqual(#G.RF.Auras.Rules.All(), 1)
  end)
end)

-- Just enough JSON for the fixture: no unicode escapes are used in its sample.
local function parse(text)
  local pos = 1
  local function skip() pos = string.find(text, "[^ \t\r\n]", pos) end
  local function value()
    skip()
    local c = string.sub(text, pos, pos)
    if c == "{" or c == "[" then
      local out = {}
      pos = pos + 1
      skip()
      if string.sub(text, pos, pos) == (c == "{" and "}" or "]") then pos = pos + 1; return out end
      repeat
        local key = #out + 1
        if c == "{" then
          key = value()
          skip()
          pos = pos + 1 -- the colon
        end
        out[key] = value()
        skip()
        local sep = string.sub(text, pos, pos)
        pos = pos + 1
      until sep ~= ","
      return out
    elseif c == '"' then
      local i = pos + 1
      while string.sub(text, i, i) ~= '"' do i = i + (string.sub(text, i, i) == "\\" and 2 or 1) end
      local s = string.sub(text, pos + 1, i - 1)
      pos = i + 1
      return (string.gsub(s, "\\(.)", "%1"))
    end
    local word = string.match(text, "^[%w%.%+%-]+", pos)
    pos = pos + #word
    if word == "true" or word == "false" then return word == "true" end
    return assert(tonumber(word), "bad JSON at " .. pos)
  end
  return value()
end

local function readContract()
  local f = assert(io.open("tools/addon/aura-rules-contract.json"))
  local contract = parse(f:read("*a"))
  f:close()
  return contract
end

test("aura sounds: the shared fixture's bundle registers as it says", function()
  local contract = readContract()
  game(contract.sample.auraRules, function(G)
    G.role, G.roster[1][2], G.roster[3][2], G.difficulty = "TANK", "TANK", "HEALER", 15
    G.on()
    assertEqual(G.list(), "0 player 900201, 1 raid2 900101, 2 player 900103")
    assertEqual(G.info(900101).throttleSeconds, 2)
    for _, entry in ipairs(contract.valid) do
      local one = entry.rule
      one.id = "uvalid0"
      _G.RoomForty_Data = { auraRules = { always = { one } } }
      assertEqual(#G.RF.Auras.Rules.All(), 1, entry.why)
    end
  end)
end)

test("aura sounds: rules with pictures play their sounds, ones with only a picture none", function()
  local pictures = readContract().pictures
  game(pictures.sample.auraRules, function(G)
    G.role, G.roster[1][2], G.roster[3][2], G.difficulty = "TANK", "TANK", "HEALER", 15
    G.on()
    assertEqual(G.list(), "0 player 900102, 0 raid2 900101, 2 player 900103")
    assertEqual(G.info(900101).throttleSeconds, 2)
    for _, entry in ipairs(pictures.valid) do
      local one = entry.rule
      one.id = "uvalid0"
      _G.RoomForty_Data = { auraRules = { always = { one } } }
      assertEqual(#G.RF.Auras.Rules.All(), one.sound and 1 or 0, entry.why)
    end
  end)
end)

local JOURNAL = { "EJ_GetNumTiers", "EJ_GetCurrentTier", "EJ_SelectTier", "EJ_GetInstanceByIndex", "EJ_GetEncounterInfoByIndex" }

local function withJournal(names, fn)
  local saved = {}
  for _, name in ipairs(JOURNAL) do saved[name] = _G[name] end
  _G.EJ_GetNumTiers, _G.EJ_GetCurrentTier = function() return 1 end, function() return 1 end
  _G.EJ_SelectTier = function() end
  _G.EJ_GetInstanceByIndex = function(i) return i == 1 and 1000 or nil end
  _G.EJ_GetEncounterInfoByIndex = function(j)
    local boss = names[j]
    if boss then return boss[2], nil, nil, nil, nil, nil, boss[1] end
  end
  local ok, err = pcall(fn)
  for _, name in ipairs(JOURNAL) do _G[name] = saved[name] end
  if not ok then error(err, 0) end
end

local function click(button) button._scripts.OnClick(button, "LeftButton") end

test("aura sounds: the Auras page lists the rules with boss names, Play and Mute", function()
  withJournal({ { 3420, "Synthetic Boss" } }, function()
    game({ always = { rule("uaaaaaa", 1, "me") }, ["3420"] = { rule("ubbbbbb", 2, "boss") } }, function(G)
      _G.RoomForty_Data.plans = { { encounterId = 3420, difficultyId = 16 } } -- the bundle's plans carry no name
      G.on()
      local list = G.RF.Auras.SoundsPage.Paint(_G.CreateFrame("Frame"), 700)
      assertEqual(list.rows[1].name:GetText(), "Synthetic uaaaaaa")
      assertTrue(string.find(list.rows[1].info:GetText(), "Every boss: lands on you", 1, true) ~= nil)
      assertTrue(string.find(list.rows[2].info:GetText(), "Synthetic Boss: lands on the boss", 1, true) ~= nil,
        list.rows[2].info:GetText())
      assertFalse(list.rows[1].note:IsShown())
      assertFalse(list.more:IsShown())
      click(list.rows[1].play)
      assertEqual(G.played[1][1], 567397)
      click(list.rows[1].mute)
      G.tick()
      assertTrue(G.RF.Auras.Rules.IsMuted("uaaaaaa"))
      assertEqual(G.info(1), nil)
      G.RF.Auras.SoundsPage.Paint(nil, 700)
      assertEqual(list.rows[1].mute.label:GetText(), "Unmute")
      assertEqual(list.rows[1].note:GetText(), "muted")
    end)
  end)
end)

test("aura sounds: the page says which rules I don't hear, and which sounds can't play", function()
  game({ always = { rule("uaaaaaa", 1, "me", { who = { "tank" } }), rule("ubbbbbb", 2, "me", { diffs = { 15, 17 } }),
    rule("ucccccc", 3, "cotank"), rule("udddddd", 4, "me", { sound = "Alarm Clock" }) } }, function(G)
    G.on()
    local function notes()
      local list = G.RF.Auras.SoundsPage.Paint(_G.CreateFrame("Frame"), 700)
      return list.rows
    end
    local rows = notes()
    assertEqual(rows[1].note:GetText(), "not for you")
    assertEqual(rows[2].note:GetText(), "only in Heroic, LFR")
    assertEqual(rows[3].note:GetText(), "only while you tank")
    assertEqual(rows[4].note:GetText(), "can't be played as an aura sound, plays your warning sound")
    G.RF.GetModule("Reminders").TagMatcher = nil
    assertTrue(string.find(notes()[1].note:GetText(), "needs the Reminders addon", 1, true) ~= nil)
  end)
end)

test("aura sounds: the page makes 30 rows at a time", function()
  local rules = {}
  for i = 1, 70 do rules[i] = rule("ume00" .. i, i, "me") end
  game({ always = rules }, function(G)
    local paint, list = G.RF.Auras.SoundsPage.Paint, nil
    G.RF.Auras.SoundsPage.Paint = function(...)
      list = paint(...)
      return list
    end
    G.RF.Settings.Open("auras")
    assertEqual(#list.rows, 30)
    assertTrue(list.more:IsShown())
    click(list.more)
    assertEqual(#list.rows, 60)
    click(list.more)
    assertEqual(#list.rows, 70)
    assertFalse(list.more:IsShown())
  end)
end)

test("aura sounds: flex Mythic counts as Mythic", function()
  game({ always = { rule("umythic", 1, "me", { diffs = { 16 } }) } }, function(G)
    G.difficulty = 233
    G.on()
    assertEqual(G.list(), "0 player 1")
  end)
end)

test("aura sounds: over the cap, this week's bosses keep their place, then the newest", function()
  local function many(prefix, from)
    local out = {}
    for i = 1, 80 do out[i] = rule(prefix .. i, from + i, "me") end
    return out
  end
  withJournal({ { 3001, "Old Boss" }, { 3420, "Planned Boss" } }, function()
    game({ always = { rule("ualways", 1, "me") }, ["3001"] = many("uold", 1000), ["3420"] = many("uplanned", 2000),
      ["3500"] = many("unewer", 3000), ["3600"] = many("unewest", 4000) }, function(G)
      _G.RoomForty_Data.week = "2099-01-06"
      _G.RoomForty_Data.plans = { { encounterId = 3420, week = "2099-01-06" }, { encounterId = 3001, week = "2098-12-30" } }
      G.on()
      assertTrue(G.info(1) ~= nil, "every boss")
      assertTrue(G.info(2001) ~= nil and G.info(2080) ~= nil, "this week's")
      assertTrue(G.info(4001) ~= nil, "the newest")
      assertEqual(G.info(1001), nil, "the old tier goes first")
      assertEqual(#G.chat, 1)
      assertTrue(string.find(G.chat[1], "121 more didn't fit, from: Boss 3500, Old Boss.", 1, true) ~= nil, G.chat[1])
    end)
  end)
end)

test("aura sounds: an old boss's rules on me never push out this week's boss in the raid", function()
  local old = {}
  for i = 1, 200 do old[i] = rule("uold" .. i, 1000 + i, "me") end
  game({ ["3001"] = old, ["3420"] = { rule("uraid", 2001, "raid"), rule("uboss", 2002, "boss"), rule("ume", 2003, "me") } }, function(G)
    _G.RoomForty_Data.week = "2099-01-06"
    _G.RoomForty_Data.plans = { { encounterId = 3420, week = "2099-01-06" } }
    G.on()
    for i = 1, 5 do assertTrue(G.info(2002, "boss" .. i) ~= nil, "boss" .. i) end
    assertTrue(G.info(2001, "raid2") ~= nil and G.info(2003) ~= nil)
    assertEqual(G.info(1200), nil)
    -- The week ends without a /reload, and the plans are for the old boss now.
    local before = G.RF.Auras.Rules.All()[1].doc
    _G.RoomForty_Data.plans = { { encounterId = 3001, week = "2099-01-06" } }
    assertEqual(before .. " " .. G.RF.Auras.Rules.All()[1].doc, "3420 3001")
  end)
end)

test("aura sounds: still restricted after the last event, it looks again every 3 s with one timer", function()
  game({ always = { rule("ume0000", 1, "me") } }, function(G)
    local function waiting()
      local n = 0
      for _, timer in ipairs(G.timers) do
        if timer[1] == 3 then n = n + 1 end
      end
      return n
    end
    G.secret = true
    G.on()
    G.fire("ADDON_RESTRICTION_STATE_CHANGED")
    G.tick()
    assertEqual(waiting(), 1)
    G.later()
    assertEqual(waiting(), 1)
    assertEqual(G.adds, 0)
    G.secret = false -- and no event says so
    G.later()
    assertEqual(G.list(), "0 player 1")
    G.later()
    assertEqual(waiting(), 0, "nothing waits: the timer stops")
  end)
end)

test("aura sounds: a sound the game never takes isn't asked for ever, until something happens", function()
  game({ always = { rule("ume0000", 1, "me") } }, function(G)
    G.refuse = true
    G.on()
    for _ = 1, 40 do G.later() end
    for _, timer in ipairs(G.timers) do assertTrue(timer[1] ~= 3, "still looking") end
    G.fire("READY_CHECK")
    G.tick()
    local looking = false
    for _, timer in ipairs(G.timers) do looking = looking or timer[1] == 3 end
    assertTrue(looking)
  end)
end)

test("aura sounds: the end of an encounter and a ready check try again", function()
  for _, event in ipairs({ "ENCOUNTER_END", "READY_CHECK" }) do
    game({ always = { rule("ume0000", 1, "me") } }, function(G)
      G.secret = true
      G.on()
      G.secret = false
      G.fire(event)
      G.tick()
      assertEqual(G.list(), "0 player 1", event)
    end)
  end
end)

test("aura sounds: a newer look drops what an older one had left to add", function()
  local rules = {}
  for i = 1, 60 do rules[i] = rule("ume00" .. i, i, "me") end
  game({ always = rules }, function(G)
    G.RF.SetModuleEnabled("Auras", true)
    G.RF.FireCallback("CORE_READY")
    G.step() -- the debounce: 25 are in
    G.fire("GROUP_ROSTER_UPDATE")
    G.tick()
    local n = 0
    for _ in pairs(G.sounds) do n = n + 1 end
    assertEqual(n, 60)
    assertEqual(G.adds, 60)
  end)
end)

test("aura sounds: a look that is already coming reads no rules", function()
  game({ always = { rule("ume0000", 1, "me") } }, function(G)
    G.on()
    local all, asked = G.RF.Auras.Rules.All, 0
    G.RF.Auras.Rules.All = function()
      asked = asked + 1
      return all()
    end
    for _ = 1, 5 do G.fire("GROUP_ROSTER_UPDATE") end
    assertEqual(asked, 0)
    G.secret = true
    G.tick()
    assertEqual(asked, 0, "restricted")
    G.RF.Auras.Rules.All = all
    assertTrue(all() == all(), "one list per Data.lua")
  end)
end)

test("aura sounds: the /tk Auras page draws the list under its settings", function()
  game({ always = { rule("uaaaaaa", 1, "me") } }, function(G)
    local painted
    local paint = G.RF.Auras.SoundsPage.Paint
    G.RF.Auras.SoundsPage.Paint = function(...)
      painted = paint(...)
      return painted
    end
    G.RF.Settings.Open("auras")
    assertTrue(painted ~= nil and painted:IsShown())
    assertTrue(painted._points[1].y < -500, "under the settings")
    G.RF.Settings.Open("sound")
    assertFalse(painted:IsShown())
  end)
end)
