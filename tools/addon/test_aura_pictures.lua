-- [RoomForty_Auras] The guild's pictures, against the stand-in of aura_world.lua: looked at
-- from the game's side, as its containers, their buttons and the frames those hang on.
local t = ...
local assertEqual, assertTrue, assertFalse, test = t.assertEqual, t.assertTrue, t.assertFalse, t.test
local world = assert(loadfile("tools/addon/aura_world.lua"))(t)

local function rule(id, unit, as, look, more)
  local out = { id = id, spellId = 900101, name = "Synthetic " .. id, on = "gain", unit = unit,
    show = { as = as }, look = look or { maxDur = 8 } }
  for k, v in pairs(more or {}) do out[k] = v end
  return out
end

-- As Data.lua writes them: a boss's id is a number there.
local function data(docs)
  local out = {}
  for id, rules in pairs(docs) do out[tonumber(id) or id] = rules end
  return { auraRules = out }
end

-- A raid of `G.roster` with `docs` as the guild's rules and the displays off, so every
-- container is ours. The first raider is me: a tank, with another one.
local function game(docs, fn)
  world.game(function(G, env)
    local saved = { _G.RoomForty_Data, _G.GetInstanceInfo, _G.IsEncounterInProgress }
    G.difficulty = 16
    _G.RoomForty_Data = data(docs)
    _G.GetInstanceInfo = function() return "Place", G.instance or "none", G.difficulty end
    _G.IsEncounterInProgress = function() return G.boss ~= nil end
    G.spec = "TANK"
    for _, key in ipairs({ "mine", "cotank", "defensives" }) do G.set("auras." .. key, false) end
    function G.pull(boss) -- as the game does: the buttons are locked when the boss is known
      G.fire("PLAYER_REGEN_DISABLED")
      G.secret, G.boss = true, boss
      G.RF.EncounterBus.StartEncounter(boss, "Boss", G.difficulty, #G.roster)
    end
    function G.over()
      G.RF.EncounterBus.EndEncounter(G.boss, "Boss", G.difficulty, #G.roster, 0)
      G.secret, G.boss = false, nil
      G.fire("PLAYER_REGEN_ENABLED")
    end
    local ok, err = pcall(fn, G, env)
    G.RF.EncounterBus.ResetForTests()
    _G.RoomForty_Data, _G.GetInstanceInfo, _G.IsEncounterInProgress = saved[1], saved[2], saved[3]
    if not ok then error(err, 0) end
  end)
end

-- The container that watches `unit`, on or off: the raid frame glows' with `glows`, else
-- the one for me or my co-tank.
local function on(G, unit, glows)
  for _, c in ipairs(G.containers) do
    local seat = c.slots.glow ~= nil or c.slots.pic1 ~= nil
    if c.unit == unit and seat == (glows == true) then return c end
  end
end

-- The slots that show something now, by key, sorted.
local function showing(c)
  local out = {}
  for key, slot in pairs(c and c.enabled and c.slots or {}) do
    if slot.enabled then out[#out + 1] = key end
  end
  table.sort(out)
  return table.concat(out, " ")
end

local function count(G)
  local buttons = 0
  for _, c in ipairs(G.containers) do
    for _, g in pairs(c.groups) do buttons = buttons + #g.buttons end
    for _ in pairs(c.slots) do buttons = buttons + 1 end
  end
  return #G.containers, buttons
end

-- What has been asked of all containers until now, as "name count" for each.
local function calls(G)
  local sum = {}
  for _, c in ipairs(G.containers) do
    for name, n in pairs(c.called) do sum[name] = (sum[name] or 0) + n end
  end
  return sum
end

local function spot(slot) -- where its plain frame stands, from the corner of its kind's place
  local p = slot.button.points[1][2]._points[1]
  return p.relTo._name .. " " .. p.x .. " " .. p.y
end

local function raid(n)
  local list = {}
  for i = 1, n do
    list[i] = { string.format("P%02d", i), i <= 2 and "TANK" or i <= 6 and "HEALER" or "DAMAGER",
      class = "MAGE", group = math.floor((i - 1) / 5) + 1 }
  end
  list[1][1] = "Tester"
  return list
end

-- What the glows on a raider's frame let through, by how long it may last.
local function glowing(c)
  local out = {}
  for key, slot in pairs(c.enabled and c.slots or {}) do
    if slot.enabled and string.find(key, "^pic") and slot.candidates.maxDuration > 0 then out[#out + 1] = slot.candidates.maxDuration end
  end
  table.sort(out)
  return table.concat(out, " ")
end

-- `n` rules with a look each, `from` on.
local function many(unit, as, n, from)
  local out = {}
  for i = 1, n do
    out[i] = rule(string.format("u%s%03d", unit, from + i), unit, as, { maxDur = from + i })
  end
  return out
end
local function join(...)
  local out = {}
  for _, list in ipairs({ ... }) do
    for _, one in ipairs(list) do out[#out + 1] = one end
  end
  return out
end

test("aura pictures: with the module off, the switch off or no such rules, nothing is made or heard", function()
  game({ always = { rule("ua", "me", "icon"), rule("ub", "raid", "glow") } }, function(G)
    local function hearsNothing(when)
      for _, event in ipairs({ "GROUP_ROSTER_UPDATE", "PLAYER_DIFFICULTY_CHANGED", "ACTIVE_PLAYER_SPECIALIZATION_CHANGED",
        "PLAYER_REGEN_DISABLED" }) do
        assertFalse(G.registered(event), when .. ": " .. event)
      end
    end
    G.RF.Auras.Refresh()
    G.pull(3009)
    G.over()
    assertEqual(#G.containers, 0, "the module is off by default")
    hearsNothing("module off")
    G.set("auras.pictures", false)
    local frames = #G.made
    G.on()
    assertEqual(#G.containers, 0)
    assertEqual(#G.made, frames + 1, "the module's own event frame")
    hearsNothing("switch off")
    G.set("auras.pictures", true)
    assertTrue(#G.containers > 0)
    G.set("auras.pictures", false)
    for _, c in ipairs(G.containers) do assertFalse(c.enabled) end
  end)
  game({ always = { { id = "us", spellId = 1, name = "S", on = "gain", unit = "me", sound = "Raid Warning" } } }, function(G)
    G.on()
    G.pull(3009)
    assertEqual(#G.containers, 0, "only a sound")
    assertFalse(G.registered("ACTIVE_PLAYER_SPECIALIZATION_CHANGED"))
  end)
end)

test("aura pictures: the traits become the game's filters, and the spell never does", function()
  game({ always = { rule("ua", "me", "icon", { maxDur = 6.5 }), rule("ub", "me", "bar", { dispel = "Poison" }),
    rule("uc", "me", "ring", { boss = true }), rule("ud", "me", "text", { maxDur = 12, dispel = "Magic", boss = true }) } }, function(G)
    G.on()
    local c = on(G, "player")
    assertEqual(#G.containers, 1, "one container for all of them")
    assertFalse(c.editMode)
    local function look(key)
      local slot = c.slots[key]
      assertEqual(slot.filter, "HARMFUL")
      local f = slot.candidates
      assertEqual(f.includeSpellIDs, nil)
      assertEqual(f.isFromPlayerOrPlayerPet, false, "not what raiders do to each other")
      return table.concat({ tostring(f.maxDuration), tostring(f.includeDispelTypes and next(f.includeDispelTypes)),
        tostring(f.isBossOrRoleAura) }, " ")
    end
    assertEqual(look("icon1"), "6.5 nil nil")
    assertEqual(look("bar2"), "nil Poison nil")
    assertEqual(look("ring3"), "nil nil true")
    assertEqual(look("text4"), "12 Magic true")
    for _, slot in pairs(c.slots) do
      assertEqual(slot.button.mouse, false)
      assertTrue(slot.button.wired.DurationText ~= nil, "the time")
    end
    assertTrue(c.slots.icon1.button.wired.Icon and c.slots.bar2.button.wired.DurationBar and c.slots.bar2.button.wired.SpellName)
    local ring = c.slots.ring3.button.wired.DurationCooldown
    assertTrue(string.find(ring.swipeTexture, "Ring", 1, true) ~= nil)
    assertEqual(#G.chat, 0)
  end)
end)

test("aura pictures: the shared fixture's rules draw as it says", function()
  local pictures = world.readContract().pictures
  game(pictures.sample.auraRules, function(G)
    G.addFrames(3)
    G.difficulty = 15
    G.on()
    G.pull(3009)
    assertEqual(showing(on(G, "player")) .. " " .. showing(on(G, "raid2")), "text2 bar3")
    local bar = on(G, "raid2").slots.bar3.candidates
    assertTrue(bar.maxDuration == 8 and bar.isBossOrRoleAura == true and bar.includeDispelTypes == nil)
    assertEqual(on(G, "raid3", true), nil, "the glow is for healers")
    G.over()
    G.pull(3010)
    assertEqual(showing(on(G, "player")), "ring1")
    G.over()
    G.spec = "HEALER"
    G.fire("ACTIVE_PLAYER_SPECIALIZATION_CHANGED")
    G.pull(3009)
    assertEqual(showing(on(G, "raid3", true)), "pic1")
    assertEqual(on(G, "raid3", true).slots.pic1.candidates.includeDispelTypes.Poison, true)
  end)
  -- Of what the server refuses, these would still be drawn right.
  local harmless = { ["an empty sound next to a picture (leave it out instead)"] = true, ["a field of show that does not exist"] = true,
    ["words too long"] = true, ["words with a line break"] = true }
  game({}, function(G)
    local function drawn(one)
      one.id = "uvalid0"
      _G.RoomForty_Data = data({ always = { one } })
      return #G.RF.Auras.Rules.Pictures()
    end
    for _, entry in ipairs(pictures.valid) do assertEqual(drawn(entry.rule), entry.rule.show and 1 or 0, entry.why) end
    for _, entry in ipairs(pictures.invalid) do assertEqual(drawn(entry.rule), harmless[entry.why] and 1 or 0, entry.why) end
  end)
end)

test("aura pictures: big text says the rule's words, else its name", function()
  game({ always = { rule("ua", "me", "text", nil, { show = { as = "text", text = "Spread" } }), rule("ub", "me", "text"),
    rule("uc", "cotank", "text", nil, { show = { as = "text", text = "Taunt" } }), rule("ud", "cotank", "icon"), rule("ue", "cotank", "bar"),
    rule("uf", "cotank", "ring"), rule("ug", "me", "bar") } }, function(G)
    G.on()
    local function words(c, key)
      for _, fs in ipairs(c.slots[key].button.texts) do
        if fs.text and fs.text ~= "" then return fs.text end
      end
    end
    assertEqual(words(on(G, "player"), "text1"), "Spread")
    assertEqual(words(on(G, "player"), "text2"), "Synthetic ub")
    assertEqual(words(on(G, "raid2"), "text4"), "Co-tank: Taunt")
    for _, key in ipairs({ "icon5", "bar6", "ring7" }) do
      assertEqual(words(on(G, "raid2"), key), "Co-tank", "whose it is, on the same place as mine: " .. key)
    end
    assertEqual(words(on(G, "player"), "bar3"), nil)
  end)
end)

test("aura pictures: a spell stored by its number is said by its name (#408 C10)", function()
  local old = _G.C_Spell
  for answer, want in pairs({ ["Real Name"] = "Real Name", ["SECRET"] = "Spell 900101", [""] = "Spell 900101" }) do
    _G.C_Spell = { GetSpellName = function(id) return id == 900101 and answer or "wrong" end }
    _G.issecretvalue = function(v) return v == "SECRET" end
    game({ always = { rule("ua", "me", "text", nil, { spellId = 900101, name = "Spell 900101" }) } }, function(G)
      G.on()
      local said
      for _, fs in ipairs(on(G, "player").slots.text1.button.texts) do said = said or fs.text ~= "" and fs.text or nil end
      assertEqual(said, want)
    end)
  end
  _G.C_Spell, _G.issecretvalue = old, nil
end)

test("aura pictures: made before the pull, and a fight makes nothing and touches no button", function()
  game({ always = { rule("ua", "me", "icon") }, ["3009"] = { rule("ub", "me", "icon", { maxDur = 5 }), rule("uc", "raid", "glow", { boss = true }),
    rule("ue", "cotank", "bar") }, ["3010"] = { rule("ud", "me", "icon", { maxDur = 7 }), rule("uf", "raid", "glow", { maxDur = 3 }) } }, function(G)
    G.roster = raid(6)
    G.addFrames(6)
    G.on()
    local me, other, anyone = on(G, "player"), on(G, "raid2"), on(G, "raid5", true)
    assertEqual(showing(me), "icon1", "the one for every boss")
    assertEqual(showing(anyone), "")
    local containers, buttons = count(G)
    assertEqual(containers .. " " .. buttons, "8 " .. (3 + 1 + 6), "the two bosses share the raid's")

    local before = calls(G)
    G.pull(3009)
    assertEqual(showing(me), "icon1 icon3") -- the newest boss got the first places
    assertEqual(showing(other), "bar4")
    assertEqual(showing(anyone), "pic1")
    G.over()
    assertEqual(showing(me), "icon1")
    assertEqual(showing(other) .. showing(anyone), "")
    G.pull(3010)
    assertEqual(showing(me), "icon1 icon2")
    assertEqual(showing(anyone), "pic1")
    G.pull(9999)
    assertEqual(showing(me), "icon1", "a boss without rules")
    G.over()

    for name, n in pairs(calls(G)) do
      if n ~= before[name] then
        assertTrue(name == "SetAuraSlotEnabled" or name == "SetEnabled" or name == "SetAuraSlotCandidateFilters", name .. " in a fight")
      end
    end
    assertEqual(me.called.SetAuraSlotCandidateFilters, nil, "mine have their filters for good")
    assertEqual(other.called.SetAuraSlotCandidateFilters, nil)
    local c, b = count(G)
    assertEqual(c .. " " .. b, containers .. " " .. buttons)
    assertEqual(#G.chat, 0)
  end)
end)

test("aura pictures: the ones that show stand side by side, and bars and text one under the other", function()
  game({ always = { rule("ua", "me", "icon") }, ["3009"] = { rule("ub", "me", "icon", { maxDur = 5 }), rule("uc", "me", "bar"),
    rule("ud", "me", "bar", { boss = true }) }, ["3010"] = { rule("ue", "me", "icon", { maxDur = 7 }) } }, function(G)
    G.on()
    local c = on(G, "player")
    G.pull(3009)
    assertEqual(spot(c.slots.icon1), "RoomFortyAuras_pic_icon 0 0")
    assertEqual(spot(c.slots.icon3), "RoomFortyAuras_pic_icon 48 0", "no gap for the other boss's")
    assertEqual(spot(c.slots.bar4), "RoomFortyAuras_pic_bar 0 0")
    assertEqual(spot(c.slots.bar5), "RoomFortyAuras_pic_bar 0 -28")
    G.over()
    G.pull(3010)
    assertEqual(spot(c.slots.icon2), "RoomFortyAuras_pic_icon 48 0")
  end)
end)

test("aura pictures: who and which difficulty, as for the sounds", function()
  game({ always = { rule("ua", "me", "icon", nil, { who = { "healer" } }), rule("ub", "me", "icon", { maxDur = 5 }, { who = { "tank" } }),
    rule("uc", "me", "icon", { maxDur = 6 }, { diffs = { 15 } }), rule("ud", "raid", "glow", nil, { who = { "healer" } }),
    rule("ue", "cotank", "icon") } }, function(G)
    G.addFrames(3)
    G.on()
    local function filters(c)
      local out = {}
      for _, slot in pairs(c and c.enabled and c.slots or {}) do
        if slot.enabled then out[#out + 1] = slot.candidates.maxDuration end
      end
      table.sort(out)
      return table.concat(out, " ")
    end
    assertEqual(filters(on(G, "player")), "5")
    assertEqual(filters(on(G, "raid2")), "8")
    assertEqual(on(G, "raid3", true), nil, "no glow for a tank")
    G.difficulty = 15
    G.fire("PLAYER_DIFFICULTY_CHANGED")
    assertEqual(filters(on(G, "player")), "5 6")
    G.spec = "HEALER"
    G.fire("ACTIVE_PLAYER_SPECIALIZATION_CHANGED")
    assertEqual(filters(on(G, "player")), "6 8")
    assertEqual(filters(on(G, "raid3", true)), "8")
    local _, buttons = count(G)
    assertEqual(buttons, 2 + 1 + 3, "the healer's picture took the button of the tank's")
    G.instance = nil
    G.fire("PLAYER_ENTERING_WORLD")
    assertEqual(filters(on(G, "player")) .. filters(on(G, "raid3", true)), "", "not in a raid")
  end)
end)

test("aura pictures: my co-tank's follow a swap, also in a fight", function()
  game({ ["3009"] = { rule("ua", "cotank", "icon") } }, function(G)
    G.roster = { { "Tester", "TANK" }, { "Other", "TANK" }, { "Third", "TANK" } }
    G.on()
    G.pull(3009)
    local c = on(G, "raid2")
    assertEqual(showing(c), "icon1")
    local updates = c.updates
    G.roster[2], G.roster[3] = G.roster[3], G.roster[2]
    G.fire("GROUP_ROSTER_UPDATE")
    assertEqual(c.unit, "raid3", "the same person")
    G.roster[3] = { "New", "TANK" }
    G.roster[2] = { "Gone", "DAMAGER" }
    G.fire("GROUP_ROSTER_UPDATE")
    assertEqual(c.unit, "raid3")
    assertTrue(c.updates > updates + 1, "read again: the unit is someone else")
    G.roster[3] = { "New", "DAMAGER" }
    G.fire("GROUP_ROSTER_UPDATE")
    assertFalse(c.enabled, "no other tank")
    assertEqual(#G.containers, 1)
  end)
end)

test("aura pictures: hidden by me, at once in a fight, and it stays when the officers change it", function()
  game({ ["3009"] = { rule("ua", "me", "icon"), rule("ub", "raid", "glow") } }, function(G)
    G.addFrames(3)
    local Rules = G.RF.Auras.Rules
    G.on()
    G.pull(3009)
    local me, anyone = on(G, "player"), on(G, "raid3", true)
    assertEqual(showing(me) .. " " .. showing(anyone), "icon1 pic1")
    Rules.SetHidden("ua", true)
    assertEqual(showing(me) .. " " .. showing(anyone), " pic1")
    Rules.SetHidden("ub", true)
    assertEqual(showing(anyone), "")
    Rules.SetHidden("ub", false)
    assertEqual(showing(anyone), "pic1")
    assertFalse(Rules.IsMuted("ua"), "a sound is muted by itself")
    G.over()
    _G.RoomForty_Data = data({ ["3009"] = { rule("ua", "me", "icon", { boss = true }), rule("ub", "raid", "glow") } })
    G.fire("PLAYER_ENTERING_WORLD")
    G.pull(3009)
    assertEqual(showing(me), "")
    Rules.SetHidden("ua", false)
    assertEqual(showing(me), "", "its button waits for the end of the fight")
    G.over()
    G.pull(3009)
    assertEqual(showing(me), "icon1")
    assertEqual(me.slots.icon1.candidates.isBossOrRoleAura, true, "what the officers changed it to")
    assertEqual(#G.chat, 0)
  end)
end)

test("aura pictures: the only glow, hidden in a fight while only the list is on, goes off at once", function()
  game({ always = { rule("ua", "raid", "glow") } }, function(G)
    G.addFrames(3)
    G.spec = "HEALER"
    G.set("auras.overview", true)
    G.on()
    G.pull(3009)
    local c = on(G, "raid3", true)
    assertEqual(showing(c), "pic1 row")
    G.RF.Auras.Rules.SetHidden("ua", true)
    assertEqual(showing(c), "row")
  end)
end)

test("aura pictures: hidden in a fight, glows move up at once and the others keep their buttons", function()
  game({ always = { rule("ua", "raid", "glow", { maxDur = 4 }), rule("ub", "raid", "glow", { maxDur = 5 }), rule("uc", "me", "text"),
    rule("ud", "me", "text", { boss = true }) } }, function(G)
    G.addFrames(3)
    G.on()
    G.pull(3009)
    local me, anyone = on(G, "player"), on(G, "raid3", true)
    G.RF.Auras.Rules.SetHidden("ua", true)
    G.RF.Auras.Rules.SetHidden("uc", true)
    assertEqual(showing(me) .. " " .. showing(anyone), "text2 pic1")
    assertEqual(anyone.slots.pic1.candidates.maxDuration, 5)
    assertEqual(spot(me.slots.text2), "RoomFortyAuras_pic_text 0 0", "its plain frame may move")
    G.over()
    assertEqual(showing(me) .. " " .. showing(anyone), "text2 pic1")
    assertEqual(anyone.slots.pic1.candidates.maxDuration, 5)
  end)
end)

test("aura pictures: the bosses share the raid's buttons, and each one shows its own glows", function()
  game({ always = { rule("ua", "raid", "glow", { maxDur = 1 }) }, ["3009"] = { rule("ub", "raid", "glow", { maxDur = 91 }), rule("uc", "raid", "glow", { maxDur = 92 }) },
    ["3010"] = { rule("ud", "raid", "glow", { maxDur = 101 }) } }, function(G)
    G.addFrames(3)
    G.on()
    local c = on(G, "raid3", true)
    local _, buttons = count(G)
    assertEqual(buttons, 3 * 3, "as many as the boss with the most needs")
    assertEqual(glowing(c), "1", "the one for every boss also between pulls")
    local function off(key) return not c.slots[key].enabled and c.slots[key].candidates.maxDuration == 0 end
    for _ = 1, 2 do
      G.pull(3009)
      assertEqual(glowing(c), "1 91 92")
      assertEqual(c.slots.pic1.candidates.maxDuration, 1, "the first place is for every boss's")
      G.over()
      assertEqual(glowing(c), "1")
      assertTrue(off("pic2") and off("pic3"), "off, and nothing passes")
      G.pull(3010)
      assertEqual(glowing(c), "1 101")
      assertTrue(off("pic3"))
      G.pull(3009) -- another boss without an end in between
      assertEqual(glowing(c), "1 91 92")
      G.pull(3010)
      assertEqual(glowing(c), "1 101")
      G.pull(7777)
      assertEqual(glowing(c), "1", "a boss without glows")
      G.over()
    end
    local _, after = count(G)
    assertEqual(after, buttons)
    assertEqual(#G.chat, 0)
  end)
end)

test("aura pictures: filters the game refuses switch that one glow off, and never show the last boss's", function()
  game({ always = { rule("ua", "raid", "glow", { maxDur = 1 }) }, ["3009"] = { rule("ub", "raid", "glow", { maxDur = 91 }) },
    ["3010"] = { rule("uc", "raid", "glow", { maxDur = 101 }) } }, function(G)
    G.addFrames(3)
    G.set("auras.glow", true)
    G.set("auras.healWho", "everyone")
    G.on()
    local c, other = on(G, "raid3", true), on(G, "raid1", true)
    local function refuse(how) G.refuse = how and function(container) return container == c and how end or nil end
    for _, how in ipairs({ "error", "silent" }) do
      G.pull(3009)
      assertEqual(glowing(c), "1 91")
      G.over()
      refuse(how)
      G.pull(3010)
      assertEqual(glowing(c), "1", how)
      assertEqual(glowing(other), "1 101", "the others show theirs")
      assertTrue(c.enabled and c.slots.glow.enabled, "and the healers' glow stays")
      refuse(nil)
      G.over()
      G.pull(3010)
      assertEqual(glowing(c), "1 101", "and the next pull is right again")
      G.over()
    end
    -- Straight from one boss to another, while its button is on.
    G.pull(3009)
    refuse("error")
    G.pull(3010)
    assertEqual(glowing(c), "1")
    refuse(nil)
    G.fire("GROUP_ROSTER_UPDATE")
    assertEqual(glowing(c), "1 101", "the next look tries again")
    assertEqual(#G.chat, 1, "said once")
    assertTrue(string.find(G.chat[1], "Guild pictures on raid frames failed", 1, true) ~= nil, G.chat[1])
  end)
end)

test("aura pictures: a game that quietly refuses filters in a fight shows no glow, rather than a wrong one", function()
  local docs = { ["3009"] = { rule("ub", "raid", "glow", { maxDur = 91 }) }, ["3010"] = { rule("uc", "raid", "glow", { maxDur = 101 }) } }
  game(docs, function(G)
    G.addFrames(3)
    G.on()
    local c = on(G, "raid3", true)
    G.pull(3009)
    assertEqual(glowing(c), "91")
    G.refuse = function() return G.secret and "silent" or nil end
    G.over() -- refused while it is locked, taken after it
    G.pull(3010)
    assertEqual(glowing(c), "", "not the last boss's")
  end)
  game(docs, function(G) -- a login in the fight: new buttons, and no filters for them
    G.addFrames(3)
    G.refuse = function() return "silent" end
    G.secret, G.boss = true, 3009
    G.RF.EncounterBus.StartEncounter(3009, "Boss", 16, 3)
    G.on()
    assertEqual(glowing(on(G, "raid3", true)), "", "nothing passes, and not everything")
  end)
end)

test("aura pictures: whatever happens, no glow is on for a wrong boss", function()
  local docs, own = { always = { rule("ua", "raid", "glow", { maxDur = 1 }) } }, { [1] = true }
  for boss = 3001, 3005 do
    docs[tostring(boss)] = {}
    for i = 1, boss - 3000 do
      local id = boss * 10 + i
      docs[tostring(boss)][i] = rule("u" .. id, "raid", "glow", { maxDur = id % 1000 + 100 })
    end
  end
  game(docs, function(G)
    G.roster = raid(12)
    G.addFrames(12)
    G.on()
    local seed = 7
    local function dice(n)
      seed = (seed * 1103515 + 12345) % 2147483
      return seed % n + 1
    end
    local lit = 0
    for step = 1, 400 do
      local what = dice(7)
      if what <= 2 then
        G.pull(3000 + dice(6)) -- the last one has no rules
      elseif what == 3 and G.boss then
        G.over()
      elseif what == 4 then
        local a, b = dice(11) + 1, dice(11) + 1
        G.roster[a], G.roster[b] = G.roster[b], G.roster[a]
        G.fire("GROUP_ROSTER_UPDATE")
      elseif what == 5 then
        local id = "u" .. (3000 + dice(5)) * 10 + 1
        G.RF.Auras.Rules.SetHidden(id, not G.RF.Auras.Rules.IsHidden(id))
      elseif what == 6 then
        local odd = dice(2) == 1
        G.refuse = dice(3) == 1 and function(c) return string.find(c.unit, "[02468]$") and odd and "error" or nil end or nil
      else
        G.set("auras.glowWidth", dice(8))
      end
      for _, c in ipairs(G.containers) do
        for key, slot in pairs(c.enabled and c.slots or {}) do
          if slot.enabled and string.find(key, "^pic") then
            local length = slot.candidates.maxDuration
            lit = lit + 1
            local boss = G.boss and G.boss - 3000
            assertTrue(own[length] or boss and math.floor((length - 100) / 10) == boss,
              "step " .. step .. ": " .. tostring(G.boss) .. " shows " .. length)
          end
        end
      end
    end
    assertTrue(lit > 2000, "and they do come on: " .. lit)
    local _, buttons = count(G)
    assertTrue(buttons <= 110, buttons .. " buttons")
  end)
end)

test("aura pictures: four glows on each of eight bosses fit in the largest raid", function()
  local docs = {}
  for boss = 1, 8 do docs[tostring(3000 + boss)] = many("raid", "glow", 4, boss * 10) end
  game(docs, function(G)
    G.roster = raid(40)
    G.addFrames(40)
    for _, key in ipairs({ "mine", "cotank", "defensives" }) do G.set("auras." .. key, true) end
    G.on()
    local containers, buttons = count(G)
    assertEqual(containers .. " " .. buttons, "30 " .. (40 + 27 * 4))
    for boss = 1, 8 do
      G.pull(3000 + boss)
      local b = boss * 10
      assertEqual(glowing(on(G, "raid20", true)), table.concat({ b + 1, b + 2, b + 3, b + 4 }, " "))
      G.over()
    end
    assertEqual(#G.chat, 0, "nothing is left out")
  end)
end)

test("aura pictures: a glow can have room on one boss and not on another", function()
  local crowded, fifth = many("raid", "glow", 4, 0), rule("uz1", "raid", "glow", { maxDur = 9 })
  crowded[5] = fifth
  local same = rule("uz2", "raid", "glow", { maxDur = 9 })
  game({ ["3001"] = crowded, ["3002"] = { same } }, function(G)
    G.addFrames(3)
    G.on()
    local Pictures = G.RF.Auras.Pictures
    assertTrue(Pictures.IsLeftOut(fifth, 3001))
    assertFalse(Pictures.IsLeftOut(same, 3002))
    G.pull(3002)
    assertEqual(glowing(on(G, "raid3", true)), "9")
    G.over()
    G.pull(3001)
    local four = glowing(on(G, "raid3", true))
    assertEqual(#G.chat, 1)
    assertTrue(string.find(G.chat[1], "1 didn't fit, from: Boss 3001", 1, true) ~= nil, G.chat[1] .. " " .. four)
  end)
end)

test("aura pictures: the same look for two rules or two bosses is one button", function()
  game({ ["3009"] = { rule("ua", "me", "icon"), rule("ub", "me", "icon") }, ["3010"] = { rule("uc", "me", "icon") } }, function(G)
    G.on()
    local _, buttons = count(G)
    assertEqual(buttons, 1)
    for _, boss in ipairs({ 3009, 3010 }) do
      G.pull(boss)
      assertEqual(showing(on(G, "player")), "icon1")
      G.over()
      assertEqual(showing(on(G, "player")), "")
    end
    G.RF.Auras.Rules.SetHidden("ua", true)
    G.pull(3009)
    assertEqual(showing(on(G, "player")), "icon1", "the other rule still wants it")
  end)
end)

test("aura pictures: a login in a boss fight makes them at once", function()
  game({ always = { rule("ua", "me", "icon") }, ["3009"] = { rule("ub", "me", "text"), rule("uc", "raid", "glow") } }, function(G)
    G.addFrames(3)
    G.secret, G.boss = true, 3009
    G.RF.EncounterBus.StartEncounter(3009, "Boss", 16, 3) -- as after ENCOUNTER_RECOVERED
    G.on()
    assertEqual(showing(on(G, "player")), "icon1 text2")
    assertEqual(glowing(on(G, "raid3", true)), "8")
    assertEqual(#G.chat, 0)
  end)
end)

test("aura pictures: after a /reload in a fight, they come as soon as the boss is known again", function()
  game({ always = { rule("ua", "me", "icon") }, ["3009"] = { rule("ub", "me", "text"), rule("uc", "raid", "glow") } }, function(G)
    G.addFrames(3)
    G.secret, G.boss = true, 3009
    local now = G.RF.ServerTime()
    G.RF.Profile.GetDB().activeEncounter = { encounterId = 3009, difficultyId = 16, startedEpoch = now, phaseStartedEpoch = now }
    G.on()
    assertEqual(showing(on(G, "player")), "icon1")
    assertEqual(glowing(on(G, "raid3", true)), "")
    assertTrue(G.RF.EncounterBus.RecoverEncounterOnLogin())
    assertEqual(showing(on(G, "player")), "icon1 text2")
    assertEqual(glowing(on(G, "raid3", true)), "8")
    assertEqual(#G.chat, 0)
  end)
end)

test("aura pictures: a glow hangs on its raider's frame, inside the healers' glow", function()
  game({ ["3009"] = { rule("ua", "raid", "glow"), rule("ub", "raid", "glow", { dispel = "Magic" }) } }, function(G)
    G.addFrames(3)
    G.set("auras.glow", true)
    G.set("auras.healWho", "everyone")
    G.on()
    G.pull(3009)
    local c = on(G, "raid3", true)
    assertEqual(#G.containers, 3, "the healers' containers")
    assertEqual(showing(c), "glow pic1 pic2")
    for i, key in ipairs({ "glow", "pic1", "pic2" }) do
      local button = c.slots[key].button
      assertEqual(button.all._allPointsTarget, G.frames[3])
      assertEqual(button.pulse.target.points[1][4], (i - 1) * 4, key .. " stands inside the one before")
      assertEqual(button.strata, "HIGH")
    end
    assertEqual(#c.slots.glow.button.dispel, 4, "Blizzard's color")
    assertEqual(#c.slots.pic1.button.dispel, 0, "our own")
    -- Without the healers' glow, and with no frame for someone.
    G.frameState[2].hidden = true
    G.set("auras.glow", false)
    assertEqual(showing(c), "pic1 pic2")
    assertEqual(showing(on(G, "raid2", true)), "")
    G.over()
    assertEqual(c.slots.pic1.button.pulse.target.points[1][4], 4, "its room stays kept")
  end)
end)

test("aura pictures: one left out for every boss is left out for the boss that has it too (#416 A4)", function()
  local all = many("raid", "glow", 5, 0)
  local fifth = all[5]
  local same = rule("uz2", "raid", "glow", fifth.look)
  game({ always = all, ["3001"] = { same } }, function(G)
    G.addFrames(3)
    G.on()
    local Pictures = G.RF.Auras.Pictures
    assertFalse(Pictures.IsLeftOut(all[4], "always"))
    assertTrue(Pictures.IsLeftOut(fifth, "always"))
    assertTrue(Pictures.IsLeftOut(same, 3001))
  end)
end)

test("aura pictures: the healers' two places are kept for a healer, and while my role isn't known (#416 A1, A2)", function()
  for role, want in pairs({ DAMAGER = "pic1 pic2 pic3 pic4", TANK = "pic1 pic2 pic3 pic4",
    HEALER = "glow pic1 pic2 row", unknown = "pic1 pic2" }) do
    game({ always = many("raid", "glow", 4, 0) }, function(G)
      G.addFrames(3)
      G.spec = role ~= "unknown" and role or nil
      local roles = _G.UnitGroupRolesAssigned
      if role == "unknown" then _G.UnitGroupRolesAssigned = function() return "NONE" end end
      for _, key in ipairs({ "auras.glow", "auras.overview" }) do G.set(key, true) end
      G.on()
      assertEqual(showing(on(G, "raid3", true)), want, role)
      if role == "unknown" then
        G.spec = "HEALER"
        G.fire("ACTIVE_PLAYER_SPECIALIZATION_CHANGED")
        assertEqual(showing(on(G, "raid3", true)), "glow pic1 pic2 row", "known later")
      end
      if role == "DAMAGER" then
        -- A healer now, with no room left: said once, but not by switching Auras off.
        local before = #G.chat
        G.spec = "HEALER"
        G.set("modules.Auras.enabled", false)
        assertEqual(#G.chat, before)
        G.set("modules.Auras.enabled", true)
        assertEqual(#G.chat, before + 1)
      end
      _G.UnitGroupRolesAssigned = roles
    end)
  end
end)

test("aura pictures: 40 people, every display and hundreds of rules stay within 30 containers and 150 buttons", function()
  local docs = { always = join(many("me", "icon", 10, 0), many("raid", "glow", 3, 0)) }
  for boss = 1, 8 do
    docs[tostring(3000 + boss)] = join(many("cotank", "bar", 8, boss * 20), many("me", "text", 15, boss * 20), many("raid", "glow", 12, boss * 20))
  end
  for _, healing in ipairs({ true, false }) do
    game(docs, function(G)
      G.roster = raid(40)
      G.addFrames(40)
      for _, key in ipairs({ "mine", "cotank", "defensives" }) do G.set("auras." .. key, true) end
      G.set("auras.healWho", "everyone")
      if healing then
        G.set("auras.glow", true)
        G.set("auras.overview", true)
      end
      G.on()
      local function check(when)
        local containers, buttons = count(G)
        assertTrue(containers <= 30, when .. ": " .. containers .. " containers")
        assertTrue(buttons <= 150, when .. ": " .. buttons .. " buttons")
        return containers, buttons
      end
      local containers, buttons = check("at login")
      assertEqual(containers, 30)
      assertEqual(buttons, 40 + 32 + 25 * 3)
      assertEqual(showing(on(G, "raid7", true)), healing and "glow pic1 row" or "pic1 pic2 pic3")
      assertEqual(#G.chat, 1)
      assertTrue(string.find(G.chat[1], "Guild pictures: %d+ didn't fit, from:") ~= nil, G.chat[1])

      for round = 1, 3 do
        for i = 3, 22 do G.roster[i][1] = "R" .. round .. "x" .. i end
        if round == 2 then G.pull(3004) end
        G.fire("GROUP_ROSTER_UPDATE")
        if round == 2 then G.over() end
        G.spec = round == 1 and "HEALER" or "TANK"
        G.fire("ACTIVE_PLAYER_SPECIALIZATION_CHANGED")
        check("round " .. round)
      end
      -- Switched on after the pictures took the room: said once, and none is made.
      G.set("auras.glow", true)
      G.set("auras.overview", true)
      check("switched on later")
      -- The second line: as a healer, buttons for the tank's pictures lie unused.
      assertTrue(string.find(G.chat[2], "Type /reload to make room.", 1, true) ~= nil, G.chat[2])
      assertEqual(#G.chat, healing and 2 or 3)
      if not healing then
        assertTrue(string.find(G.chat[3], "took the room", 1, true) ~= nil, G.chat[3])
        assertEqual(showing(on(G, "raid7", true)), "pic1 pic2 pic3")
      end
    end)
  end
end)

test("aura pictures: 30 rules on one boss, the ones for every boss first; then me, co-tank, raid", function()
  game({}, function(G)
    local Pictures = G.RF.Auras.Pictures
    local function plan(docs, perBoss)
      _G.RoomForty_Data = data(docs)
      return Pictures.Plan(G.RF.Auras.Rules.Pictures(), function() return true end, perBoss or 30)
    end
    local function seen(made, doc)
      local out = {}
      for _, list in ipairs({ made.single, made.raid }) do
        for _, picture in ipairs(list) do
          if picture.docs[doc] then out[#out + 1] = picture.unit .. picture.candidates.maxDuration end
        end
      end
      return table.concat(out, " ")
    end
    local made = plan({ always = many("me", "icon", 2, 0), ["3009"] = join(many("cotank", "icon", 2, 10), many("me", "icon", 2, 20),
      many("raid", "glow", 2, 30)), ["3010"] = many("raid", "glow", 9, 50) }, 5)
    assertEqual(seen(made, "always"), "me1 me2")
    assertEqual(seen(made, "3009"), "me21 me22 cotank11")
    assertEqual(seen(made, "3010"), "raid51 raid52 raid53")
    assertEqual(#made.left, 3 + 6)
    made = plan({ always = many("me", "icon", 33, 0), ["3009"] = many("me", "icon", 1, 90) })
    assertEqual(#made.single, 30)
    assertEqual(#made.left, 4)
  end)
end)

test("aura pictures: a rule we can't read has no picture, and never shows for more", function()
  local bad = { rule("ua", "boss", "icon"), rule("ub", "raid", "icon"), rule("uc", "me", "glow"), rule("ud", "me", "circle"),
    rule("ue", "me", "icon", {}), rule("uf", "me", "icon", { maxDur = 8, length = 3 }), rule("ug", "me", "icon", { maxDur = "8" }),
    rule("uh", "me", "icon", { dispel = "magic" }), rule("ui", "me", "icon", { boss = false }), rule("uj", "me", "icon", nil, { who = "tank" }),
    rule("uk", "me", "text", nil, { show = { as = "text", text = 5 } }), rule("ul", "me", "icon", nil, { show = "icon" }),
    rule("um", "me", "icon", { maxDur = 0 / 0 }), { id = "un" }, "text" }
  game({ always = bad, ["3009"] = "no list" }, function(G)
    G.on()
    G.pull(3009)
    assertEqual(#G.RF.Auras.Rules.Pictures(), 0)
    assertEqual(#G.containers, 0)
    assertEqual(#G.chat, 0)
  end)
end)

test("aura pictures: a changed size is put on all of them, or on none while they are locked", function()
  game({ always = { rule("ua", "me", "icon"), rule("ub", "me", "icon", { maxDur = 5 }), rule("uc", "me", "ring") } }, function(G)
    G.on()
    local c = on(G, "player")
    assertEqual(c.slots.icon1.button.w, 44)
    G.pull(3009)
    G.set("auras.picIconSize", 60)
    assertEqual(c.slots.icon1.button.w, 44)
    assertEqual(spot(c.slots.icon2), "RoomFortyAuras_pic_icon 48 0")
    G.over()
    assertEqual(c.slots.icon1.button.w, 60)
    assertEqual(c.slots.icon2.button.w, 60)
    assertEqual(spot(c.slots.icon2), "RoomFortyAuras_pic_icon 64 0")
    assertEqual(c.slots.ring3.button.w, 96)
    G.set("auras.picRingSize", 200)
    assertEqual(c.slots.ring3.button.w, 200)
    G.fire("PLAYER_REGEN_ENABLED")
    assertFalse(G.registered("ADDON_RESTRICTION_STATE_CHANGED"), "nothing waits")
  end)
end)

test("aura pictures: one that fails is said once, and the others still work", function()
  game({ always = { rule("ua", "me", "icon"), rule("ub", "me", "bar") }, ["3009"] = { rule("uc", "me", "text") } }, function(G)
    local tries = 0
    G.failSlot = function(_, key)
      if key == "bar2" then tries = tries + 1 end
      return key == "bar2"
    end
    -- Only the first look goes through, as a later one would make up for it.
    local Pictures = G.RF.Auras.Pictures
    local update, looks = Pictures.Update, 0
    Pictures.Update = function(...)
      looks = looks + 1
      if looks == 1 then update(...) end
    end
    G.on()
    Pictures.Update = update
    assertTrue(on(G, "player").slots.text3 ~= nil, "made in the same go")
    G.pull(3009)
    G.fire("GROUP_ROSTER_UPDATE")
    assertEqual(tries, 1)
    assertEqual(showing(on(G, "player")), "icon1 text3")
    assertEqual(#G.chat, 1)
    assertTrue(string.find(G.chat[1], "Guild pictures failed", 1, true) ~= nil, G.chat[1])
  end)
  game({ always = { rule("ua", "me", "icon"), rule("ub", "raid", "glow") } }, function(G)
    G.noTemplate = true
    G.addFrames(3)
    G.on()
    assertEqual(#G.containers, 0)
    assertEqual(#G.chat, 1, "needs 12.1")
  end)
end)

test("aura pictures: until WoW is restarted the new file isn't there, and the rest works", function()
  game({ always = { rule("ua", "me", "icon"), rule("ub", "raid", "glow") } }, function(G)
    G.RF.Auras.Pictures = nil
    G.addFrames(3)
    G.set("auras.glow", true)
    G.set("auras.healWho", "everyone")
    G.on()
    G.pull(3009)
    assertEqual(#G.containers, 3)
    assertEqual(showing(on(G, "raid3", true)), "glow")
    G.over()
    assertEqual(#G.chat, 0)
  end)
end)

test("aura pictures: Move on screen has a place, a size and samples for each kind, and hides the live ones", function()
  game({ always = { rule("ua", "me", "icon"), rule("ub", "me", "ring"), rule("uc", "me", "bar"), rule("ud", "me", "text") } }, function(G)
    G.RF.Profile.SetAnchor("aurasPicRing", "TOPLEFT", "CENTER", 11, 22)
    G.on()
    local c = on(G, "player")
    local _, _, _, x, y = c.slots.ring2.button.points[1][2]._points[1].relTo:GetPoint()
    assertEqual(x .. " " .. y, "11 22", "where I put it")
    G.RF.Preview.Enter()
    assertFalse(c.parent:IsShown(), "hidden containers hear no events")
    for _, kind in ipairs(G.RF.Auras.Pictures.KINDS) do
      local stage = G.RF.Preview.GetAnchorFrame("auras_pic_" .. kind.as)
      assertTrue(stage:IsShown(), kind.as)
      local first, second = stage.samples[1], stage.samples[2]
      for key, slot in pairs(c.slots) do
        if string.find(key, "^" .. kind.as) then
          assertEqual(first:GetWidth() .. " " .. first:GetHeight(), slot.button.w .. " " .. slot.button.h, kind.as)
        end
      end
      local ax, ay = first:GetLeft(), first:GetTop()
      local dx, dy = G.RF.Auras.Pictures.PlaceAt(2, kind, G.RF.Auras.Pictures.Look(kind))
      assertEqual((second:GetLeft() - ax) .. " " .. (second:GetTop() - ay), dx .. " " .. dy, kind.as)
      assertTrue(tonumber(first.parts.time._text) ~= nil, kind.as .. " counts down")
    end
    G.set("auras.picRingSize", 200)
    assertEqual(G.RF.Preview.GetAnchorFrame("auras_pic_ring").samples[1]:GetWidth(), 200)
    G.RF.Preview.Exit() -- as the start of a fight does
    assertTrue(c.parent:IsShown())
    assertEqual(c.slots.ring2.button.w, 200)
    assertEqual(#G.chat, 0)
    G.set("auras.pictures", false)
    G.RF.Preview.Enter()
    local stage = G.RF.Preview.GetAnchorFrame("auras_pic_ring")
    assertFalse(stage ~= nil and stage:IsShown(), "not while they are switched off")
    G.RF.Preview.Exit()
  end)
end)

test("aura pictures: Move on screen has a sample glow on my raid frame, in the pictures' color", function()
  game({ ["3009"] = { rule("ua", "raid", "glow") } }, function(G)
    G.addFrames(3)
    local function sample()
      for _, f in ipairs(G.made) do
        if f._allPointsTarget == G.frames[1] and f._parent == _G.UIParent and f:IsShown() then return f end
      end
    end
    G.on()
    G.RF.Preview.Enter()
    assertTrue(sample() ~= nil)
    G.RF.Preview.Exit()
    G.set("auras.pictures", false)
    G.RF.Preview.Enter()
    assertEqual(sample(), nil)
    G.RF.Preview.Exit()
  end)
end)

test("aura pictures: the Auras page names them, with Hide for the picture and Mute for the sound", function()
  game({ always = { rule("ua", "me", "ring"), rule("ub", "raid", "glow", nil, { sound = "Raid Warning" }),
    rule("uc", "me", "icon", nil, { who = { "healer" } }), { id = "ud", spellId = 1, name = "S", on = "fade", unit = "me", sound = "Raid Warning" } } }, function(G)
    G.addFrames(3)
    G.on()
    local function paint() return G.RF.Auras.SoundsPage.Paint(_G.CreateFrame("Frame"), 700) end
    local function click(button) button._scripts.OnClick(button, "LeftButton") end
    local list = paint()
    local rows = list.rows
    local function has(row)
      return (row.play:IsShown() and "play " or "") .. (row.mute:IsShown() and "mute " or "") .. (row.hide:IsShown() and "hide" or "")
    end
    local spells = _G.C_Spell
    _G.C_Spell = { GetSpellName = function(id) return "Real " .. id end }
    G.RF.Auras.Rules.Listed()[1].rule.name = "Spell " .. G.RF.Auras.Rules.Listed()[1].rule.spellId
    assertTrue(string.find(paint().rows[1].name:GetText(), "^Real %d+$") ~= nil, "by its name (#416 A3)")
    _G.C_Spell = spells
    assertEqual(has(rows[1]) .. ", " .. has(rows[2]) .. ", " .. has(rows[4]), "hide, play mute hide, play mute ")
    assertEqual(rows[1].info:GetText(), "Every boss: on you, ring")
    assertTrue(string.find(rows[2].info:GetText(), "^Every boss: lands on anyone, .+ %+ glow on raid frames$") ~= nil, rows[2].info:GetText())
    assertTrue(string.find(rows[4].info:GetText(), "^Every boss: fades from you, ") ~= nil)
    assertFalse(rows[1].note:IsShown())
    assertEqual(rows[3].note:GetText(), "not for you")
    click(rows[1].hide)
    assertTrue(G.RF.Auras.Rules.IsHidden("ua") and not G.RF.Auras.Rules.IsMuted("ua"))
    assertEqual(showing(on(G, "player")), "")
    click(rows[2].mute)
    paint()
    assertEqual(rows[1].note:GetText(), "picture hidden")
    assertEqual(rows[1].hide.label:GetText(), "Show")
    assertEqual(rows[1]._alpha, 0.6)
    assertEqual(rows[2].note:GetText(), "muted")
    assertEqual(rows[2]._alpha, 1, "its picture still shows")
    assertEqual(showing(on(G, "raid3", true)), "pic1")
    click(rows[1].hide)
    assertEqual(showing(on(G, "player")), "ring1")
  end)
  game({ always = join(many("raid", "glow", 1, 0), many("me", "icon", 30, 0)) }, function(G)
    G.addFrames(3)
    G.on()
    local list = G.RF.Auras.SoundsPage.Paint(_G.CreateFrame("Frame"), 700)
    assertEqual(list.rows[1].note:GetText(), "no room for its picture")
    assertFalse(list.rows[2].note:IsShown())
    assertEqual(#G.chat, 1, "and once in chat")
    G.RF.Auras.Rules.SetHidden("ume005", true)
    G.RF.Auras.SoundsPage.Paint(nil, 700)
    assertFalse(list.rows[1].note:IsShown(), "a hidden one leaves its room")
    assertEqual(showing(on(G, "raid3", true)), "pic1")
  end)
end)

test("aura pictures: buttons of another kind that lie unused are freed by /reload, and chat says so", function()
  local docs = {}
  for boss = 1, 8 do
    local rules = {}
    for i = 1, 3 do
      rules[i] = rule("ui" .. boss .. i, "me", "icon", { maxDur = boss * 10 + i }, { who = { "healer" } })
      rules[3 + i] = rule("ut" .. boss .. i, "me", "text", { maxDur = boss * 10 + i }, { who = { "tank" } })
    end
    docs[tostring(3000 + boss)] = rules
  end
  game(docs, function(G)
    G.spec = "HEALER"
    G.on()
    assertEqual(#G.chat, 0, "the icons all fit")
    G.spec = "TANK"
    G.fire("ACTIVE_PLAYER_SPECIALIZATION_CHANGED")
    local _, buttons = count(G)
    assertEqual(buttons, 32)
    assertEqual(#G.chat, 1)
    assertTrue(string.find(G.chat[1], "16 didn't fit, from:", 1, true) ~= nil, G.chat[1])
    assertTrue(string.find(G.chat[1], "Type /reload to make room.", 1, true) ~= nil, G.chat[1])
    G.fire("PLAYER_ENTERING_WORLD")
    assertEqual(#G.chat, 1, "said once")
  end)
end)

test("aura pictures: with only guild glows on, the start of a fight catches frames that swapped without an event", function()
  game({ always = { rule("ua", "raid", "glow") } }, function(G)
    G.addFrames(3)
    G.on()
    local function hung(unit) return on(G, unit, true).slots.pic1.button.all._allPointsTarget end
    assertEqual(hung("raid2"), G.frames[2])
    G.frameState[2].unit, G.frameState[3].unit = "raid3", "raid2"
    G.pull(3009)
    assertEqual(hung("raid2"), G.frames[3])
    assertEqual(hung("raid3"), G.frames[2])
  end)
end)

test("aura pictures: with only guild glows on, one more look catches raid frames that are late", function()
  game({ always = { rule("ua", "raid", "glow") } }, function(G)
    G.addFrames(3)
    G.clock = {}
    G.on()
    while #G.clock > 0 do G.tick() end
    G.fire("GROUP_ROSTER_UPDATE")
    G.tick() -- our look on the next frame
    G.frameState[2].unit, G.frameState[3].unit = "raid3", "raid2" -- and the raid-frame addon after it
    assertEqual(#G.clock, 1)
    assertEqual(G.clock[1][1], 2)
    G.tick()
    assertEqual(on(G, "raid2", true).slots.pic1.button.all._allPointsTarget, G.frames[3])
  end)
end)

test("aura pictures: a burst of group and role events is planned once, and a pull right after is right", function()
  game({ always = { rule("ua", "cotank", "icon") }, ["3009"] = { rule("ub", "me", "icon", { maxDur = 5 }, { who = { "healer" } }) } }, function(G)
    G.roster = { { "Tester", "TANK" }, { "Other", "TANK" }, { "Third", "DAMAGER" } }
    G.on()
    local Pictures = G.RF.Auras.Pictures
    local update, plans = Pictures.Update, 0
    Pictures.Update = function(...) plans = plans + 1; return update(...) end
    local function burst()
      for _ = 1, 3 do
        G.fire("GROUP_ROSTER_UPDATE")
        G.fire("PLAYER_ROLES_ASSIGNED")
      end
    end
    G.clock = {}
    burst()
    assertEqual(plans, 0, "not before the next frame")
    assertEqual(#G.clock, 1)
    G.tick()
    assertEqual(plans, 1)
    -- Another change after it is not lost.
    G.roster[2][2], G.roster[3][2] = "DAMAGER", "TANK"
    burst()
    G.tick()
    assertEqual(plans, 2)
    assertEqual(on(G, "raid3").unit, "raid3")
    -- A pull before the next frame: planned then, before the buttons lock.
    G.roster[2][2], G.roster[3][2] = "TANK", "DAMAGER"
    burst()
    G.fire("PLAYER_REGEN_DISABLED")
    assertEqual(plans, 3)
    G.pull(3009)
    assertEqual(plans, 3)
    assertEqual(showing(on(G, "raid2")), "icon1")
    G.tick()
    assertEqual(plans, 3, "not twice")
    Pictures.Update = update
    G.clock = nil
  end)
end)

test("aura pictures: with the healers' look already waiting, it plans first and then hangs the glows", function()
  game({ always = { rule("ua", "raid", "glow", nil, { who = { "healer" } }) } }, function(G)
    G.addFrames(3)
    G.on()
    assertEqual(on(G, "raid2", true), nil, "no glow for a tank")
    G.clock = {}
    G.fire("UNIT_NAME_UPDATE", "raid2")
    G.spec = "HEALER"
    G.fire("PLAYER_ROLES_ASSIGNED")
    assertEqual(#G.clock, 1, "one look for both")
    G.tick()
    assertEqual(showing(on(G, "raid2", true)), "pic1")
    G.clock = nil
  end)
end)
