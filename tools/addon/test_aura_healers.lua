-- [RoomForty_Auras] For healers: the raid frame glow and the list of the raid's debuffs,
-- against the stand-in of aura_world.lua. Everything is looked at from the game's side:
-- its containers, their buttons, and the frames those hang on.
local t = ...
local assertEqual, assertTrue, assertFalse, test = t.assertEqual, t.assertTrue, t.assertFalse, t.test
local world = assert(loadfile("tools/addon/aura_world.lua"))(t)

-- `n` people, me first: a healer, then a tank, another healer and damage dealers, five
-- to a raid group.
local function raid(n)
  local list = { { "Me", "HEALER", class = "PRIEST", group = 1 } }
  for i = 2, n do
    list[i] = { string.format("P%02d", i), i == 2 and "TANK" or i == 3 and "HEALER" or "DAMAGER",
      class = "MAGE", group = math.floor((i - 1) / 5) + 1 }
  end
  return list
end

-- A healer in a raid of `n` with the three displays off, so every container is a seat.
local function healer(n, fn)
  world.game(function(G, env)
    G.roster, G.spec = raid(n), "HEALER"
    G.addFrames(n)
    for _, key in ipairs({ "mine", "cotank", "defensives" }) do G.set("auras." .. key, false) end
    function G.both()
      G.set("auras.glow", true)
      G.set("auras.overview", true)
      G.on()
    end
    function G.fight() -- as the game does: the buttons lock after the event
      G.fire("PLAYER_REGEN_DISABLED")
      G.secret = true
    end
    function G.peace()
      G.secret = false
      G.fire("PLAYER_REGEN_ENABLED")
    end
    function G.settle() -- run every timer, and say how many rounds that took
      local rounds = 0
      while #G.clock > 0 do
        rounds = rounds + 1
        assertTrue(rounds < 10, "looks for ever")
        G.tick()
      end
      return rounds
    end
    fn(G, env)
  end)
end

-- The switched on container that watches `unit`.
local function seat(G, unit)
  local found
  for _, c in ipairs(G.containers) do
    if c.enabled and c.unit == unit then
      assertEqual(found, nil, "two containers for " .. unit)
      found = c
    end
  end
  return found
end

local function glowsOn(c) -- the raid frame its glow hangs on
  return c.slots.glow.enabled and c.slots.glow.button.all._allPointsTarget or nil
end
local function bar(c) return c.slots.row.button end
local function row(c) return bar(c).points[1][2] end
local function nameOn(c) return bar(c).texts[1].text end
local function place(c)
  local p = row(c)._points[1]
  return p.x .. " " .. p.y
end

local function rowFrames(G)
  local n = 0
  for _, f in ipairs(G.made) do
    if f._name == "RoomFortyAuras_overview" then n = n + 1 end
  end
  return n
end

test("aura healers: off by default, and then nothing is made and nothing heard", function()
  healer(20, function(G)
    G.on()
    assertEqual(#G.containers, 0)
    for _, event in ipairs({ "PLAYER_REGEN_DISABLED", "ACTIVE_PLAYER_SPECIALIZATION_CHANGED", "GROUP_ROSTER_UPDATE",
      "PLAYER_ROLES_ASSIGNED", "UNIT_NAME_UPDATE" }) do
      assertFalse(G.registered(event), event)
    end
    assertEqual(#G.made, 1, "only the module's own event frame")
    G.set("auras.cotank", true) -- hears the roster, and nothing of ours runs then
    G.clock = {}
    G.fire("GROUP_ROSTER_UPDATE")
    assertEqual(#G.clock, 0)
    G.set("auras.cotank", false)
    G.clock = nil

    -- On with the module off: the same.
    G.RF.SetModuleEnabled("Auras", false)
    G.set("auras.glow", true)
    G.set("auras.overview", true)
    G.fire("GROUP_ROSTER_UPDATE")
    assertEqual(#G.containers, 0)
    assertEqual(#G.made, 1)
  end)
end)

test("aura healers: each of the two has its own switch and makes only its own", function()
  healer(5, function(G)
    G.set("auras.glow", true)
    G.on()
    assertEqual(#G.containers, 5)
    for _, c in ipairs(G.containers) do assertTrue(c.slots.glow and not c.slots.row) end
    assertEqual(rowFrames(G), 0)
    G.set("auras.glow", false)
    for _, c in ipairs(G.containers) do assertFalse(c.enabled) end
    G.set("auras.overview", true)
    assertEqual(#G.containers, 5, "the same containers")
    for _, c in ipairs(G.containers) do
      assertTrue(c.enabled and c.slots.row.enabled)
      assertFalse(c.slots.glow.enabled)
    end
    G.RF.SetModuleEnabled("Auras", false)
    for _, c in ipairs(G.containers) do
      assertFalse(c.enabled)
      assertFalse(row(c):IsShown())
    end
    assertFalse(G.registered("GROUP_ROSTER_UPDATE") or G.registered("PLAYER_REGEN_DISABLED"))
  end)
end)

test("aura healers: what Blizzard is asked to show, and how the buttons are made", function()
  healer(3, function(G)
    G.both()
    local c = seat(G, "raid2")
    assertEqual(c.slots.glow.filter, "HARMFUL|RAID", "what I can dispel, not what the raid can")
    assertEqual(c.slots.glow.candidates, nil)
    assertEqual(c.slots.row.filter, "HARMFUL")
    assertEqual(c.slots.row.candidates.isBossOrRoleAura, true)
    assertFalse(c.editMode)
    assertEqual(c.all, c.parent, "no size of its own, so all corners")
    local glow = c.slots.glow.button
    assertEqual(glow.mouse, false, "clicks reach the raid frame")
    assertEqual(bar(c).mouse, false)
    assertEqual(glow.strata, "HIGH")
    assertEqual(#glow.dispel, 4)
    for _, line in ipairs(glow.dispel) do
      assertEqual(line[2].style, 3) -- PreserveAsset: our edge in Blizzard's color
      assertTrue(line[2].showWithoutDispelType)
    end
    assertTrue(glow.pulse ~= nil)
    assertEqual(glow.dispel[1][1].h, 3)
    assertEqual(glow.dispel[3][1].w, 3)
    assertEqual(glowsOn(c), G.frames[2])
    local b = bar(c)
    assertTrue(b.wired.Icon and b.wired.DurationBar and b.wired.DurationText and b.wired.ApplicationCount)
    assertEqual(b.wired.SpellName, nil, "the raider's name stands there")
    assertEqual(nameOn(c), "P02")
    assertEqual(row(c).name._text, "P02")
    assertTrue(b.level > row(c):GetFrameLevel(), "over the plain row")
    assertEqual(#G.chat, 0)
  end)
end)

test("aura healers: only while I'm a healer, or for everyone", function()
  healer(3, function(G)
    G.spec = "DAMAGER"
    G.both()
    assertEqual(#G.containers, 0)
    G.spec = "HEALER"
    G.fire("ACTIVE_PLAYER_SPECIALIZATION_CHANGED")
    assertEqual(#G.containers, 3)
    assertTrue(seat(G, "raid1") ~= nil)
    G.spec = "TANK"
    G.fire("ACTIVE_PLAYER_SPECIALIZATION_CHANGED")
    for _, c in ipairs(G.containers) do assertFalse(c.enabled) end
    G.set("auras.healWho", "everyone")
    for _, c in ipairs(G.containers) do assertTrue(c.enabled) end
    -- Another spec dispels other things: everything is read again.
    local updates = G.containers[1].updates
    G.fire("ACTIVE_PLAYER_SPECIALIZATION_CHANGED")
    assertEqual(G.containers[1].updates, updates + 1)
  end)
end)

test("aura healers: 40 people fit the budget, and the last raid groups get none", function()
  healer(40, function(G)
    for _, key in ipairs({ "mine", "cotank", "defensives" }) do G.set("auras." .. key, true) end
    G.roster[1][2] = "TANK" -- so my co-tank's display is there too
    G.set("auras.healWho", "everyone")
    G.both()
    local function count()
      local containers, buttons = #G.containers, 0
      for _, c in ipairs(G.containers) do
        for _, g in pairs(c.groups) do buttons = buttons + #g.buttons end
        for _ in pairs(c.slots) do buttons = buttons + 1 end
      end
      return containers, buttons
    end
    local containers, buttons = count()
    assertEqual(containers, 30)
    assertEqual(buttons, 94)
    local seated = 0
    for i = 1, 40 do
      local c = nil
      for _, one in ipairs(G.containers) do
        if one.slots.row and one.enabled and one.unit == "raid" .. i then c = one end
      end
      seated = seated + (c and 1 or 0)
      assertEqual(c ~= nil, i <= 27, "raid" .. i)
    end
    assertEqual(seated, 27)

    -- Half the raid is new, three times, once in a fight: nothing more is made.
    for round = 1, 3 do
      for i = 2, 21 do G.roster[i][1] = "R" .. round .. "x" .. i end
      if round == 2 then G.fight() end
      G.fire("GROUP_ROSTER_UPDATE")
      if round == 2 then G.peace() end
      containers, buttons = count()
      assertEqual(containers, 30, "round " .. round)
      assertEqual(buttons, 94, "round " .. round)
    end
    assertEqual(#G.chat, 0, "never said in a fight, nor after it")
    for _, key in ipairs({ "auras.glow", "auras.overview" }) do -- the settings page says it
      local desc = G.RF.Profile.GetItem(key).desc
      assertTrue(string.find(desc, "Room for " .. G.RF.Auras.Healers.MAX .. " people", 1, true) ~= nil, key)
    end
    local most = G.RF.Auras.Healers.MAX
    local desc = G.RF.Profile.GetItem("auras.pictures").desc
    assertTrue(string.find(desc, "at most " .. most .. " people get a glow, or " .. (most - 2) .. " with", 1, true) ~= nil)
  end)
end)

test("aura healers: who gets a row, and where it stands", function()
  healer(1, function(G)
    local Healers = G.RF.Auras.Healers
    local function person(name, role, group) return { name = name, role = role, group = group } end
    local people = { person("Zed", "DAMAGER", 8), person("Bea", "HEALER", 2), person("Abe", "DAMAGER", 1),
      person("Tia", "TANK", 2), person("Cal", "NONE", 1), person("Ann", "HEALER", 1) }
    local function names(max)
      local out = {}
      for i, p in ipairs(Healers.Choose(people, max)) do out[i] = p.name end
      return table.concat(out, " ")
    end
    assertEqual(names(27), "Tia Ann Bea Abe Zed Cal")
    assertEqual(names(5), "Tia Ann Bea Abe Cal", "raid group 8 goes first")
    assertEqual(names(3), "Ann Abe Cal")
    local look = { width = 100, height = 20, spacing = 2, columns = 3 }
    assertEqual(Healers.RowsPerColumn(20, look), 7)
    assertEqual(Healers.RowsPerColumn(0, look), 1)
    local function at(i) return table.concat({ Healers.RowAt(i, 7, look) }, " ") end
    assertEqual(at(1), "0 0")
    assertEqual(at(7), "0 -132")
    assertEqual(at(8), "102 0")
  end)
end)

test("aura healers: in a fight numbers move, people keep their place and name", function()
  healer(6, function(G)
    G.both()
    local before = {}
    for i = 1, 6 do before[i] = seat(G, "raid" .. i) end
    assertEqual(nameOn(before[2]), "P02")
    local places = {}
    for i = 1, 6 do places[i] = place(before[i]) end
    assertEqual(places[2], "0 0", "the tank stands first")
    G.fight()

    -- P03 leaves: everyone behind moves up one number. Blizzard's frames follow.
    table.remove(G.roster, 3)
    G.frameState[6].hidden = true
    local updates = before[4].updates
    G.fire("GROUP_ROSTER_UPDATE")
    assertFalse(before[3].enabled)
    assertFalse(row(before[3]):IsShown(), "a gap")
    for i = 4, 6 do
      assertEqual(before[i].unit, "raid" .. (i - 1))
      assertTrue(before[i].updates > updates, "read again: the unit is someone else now")
      assertEqual(glowsOn(before[i]), G.frames[i - 1])
      assertEqual(nameOn(before[i]), string.format("P%02d", i))
      assertEqual(place(before[i]), places[i], "nobody changes place")
    end
    assertEqual(before[2].unit, "raid2")

    -- A newcomer takes the free number: a new seat at the end, with the right name.
    G.roster[6] = { "Newman", "TANK", class = "WARRIOR", group = 2 }
    G.frameState[6].hidden = nil
    G.fire("GROUP_ROSTER_UPDATE")
    local new = seat(G, "raid6")
    assertEqual(#G.containers, 7)
    assertEqual(nameOn(new), "Newman")
    assertTrue(new.slots.row.enabled)
    for i = 2, 6 do
      if i ~= 3 then assertTrue(place(before[i]) == places[i] and place(new) ~= places[i]) end
    end

    -- After it everyone is sorted again: the new tank comes before P02.
    G.peace()
    assertEqual(place(new), "0 0")
    assertEqual(place(before[2]), "0 -22")
    assertEqual(#G.chat, 0)
  end)
end)

-- As in a restricted fight: no name can be read, and no class when `class` is given.
local function hideNames(G, class)
  local name, unitClass = _G.UnitName, _G.UnitClass
  _G.issecretvalue = function(v) return v == "SECRET" end
  _G.UnitName = function() return "SECRET", "SECRET" end
  if class then _G.UnitClass = function() return "SECRET", "SECRET" end end
  return function() _G.UnitName, _G.UnitClass, _G.issecretvalue = name, unitClass, nil end
end

test("aura healers: with names hidden in a fight everyone keeps glow and row (#410 A1)", function()
  healer(6, function(G)
    G.both()
    local before, places = {}, {}
    for i = 1, 6 do before[i] = seat(G, "raid" .. i); places[i] = place(before[i]) end
    G.fight()
    local show = hideNames(G, true)
    for _, event in ipairs({ "GROUP_ROSTER_UPDATE", "PLAYER_ROLES_ASSIGNED" }) do G.fire(event) end
    G.set("auras.overviewWhich", "all")
    for i = 1, 6 do
      assertEqual(seat(G, "raid" .. i), before[i])
      assertEqual(glowsOn(before[i]), G.frames[i])
      assertTrue(before[i].slots.row.enabled and row(before[i]):IsShown())
      assertEqual(place(before[i]), places[i])
      assertEqual(nameOn(before[i]), i == 1 and "Me" or string.format("P%02d", i))
    end
    G.frameState[2].unit, G.frameState[3].unit = "raid3", "raid2"
    G.fire("GROUP_ROSTER_UPDATE")
    assertEqual(glowsOn(before[2]), G.frames[3], "raid frames still can be sorted")
    show()
    G.peace()
    assertEqual(#G.containers, 6)
    assertEqual(#G.chat, 0)
  end)
end)

test("aura healers: someone leaves while names are hidden: glows by number, no row with a wrong name (#410 A1)", function()
  healer(6, function(G)
    G.both()
    local before = {}
    for i = 1, 6 do before[i] = seat(G, "raid" .. i) end
    G.fight()
    local show = hideNames(G)
    local gone = table.remove(G.roster, 3)
    G.frameState[6].hidden = true
    local updates = before[4].updates
    G.fire("GROUP_ROSTER_UPDATE")
    assertFalse(before[6].enabled)
    assertTrue(before[4].updates > updates, "raid4 is another player now")
    for i = 1, 5 do
      assertEqual(glowsOn(before[i]), G.frames[i])
      assertFalse(before[i].slots.row.enabled or row(before[i]):IsShown(), "whose row is it?")
    end
    -- The same size again says nothing about who it is.
    G.roster[6] = gone
    G.fire("GROUP_ROSTER_UPDATE")
    assertFalse(before[4].slots.row.enabled)
    -- Names come back: everyone is right again, with nobody at the wrong number.
    show()
    G.peace()
    for i, name in ipairs({ "Me", "P02", "P04", "P05", "P06", "P03" }) do
      local c = seat(G, "raid" .. i)
      assertEqual(nameOn(c), name)
      assertTrue(c.slots.row.enabled and row(c):IsShown(), name)
    end
    assertEqual(#G.chat, 0)
  end)
end)

test("aura healers: with names hidden, another `raidN` is read again, and after a break no row is trusted (#410 A1)", function()
  healer(4, function(G)
    G.set("auras.glow", true) -- alone: nothing else makes the container read
    G.on()
    local c = seat(G, "raid2")
    local show = hideNames(G)
    table.remove(G.roster, 2)
    local updates = c.updates
    G.fire("GROUP_ROSTER_UPDATE")
    assertEqual(c.updates, updates + 1)
    show()
    G.set("auras.overview", true)
    c = seat(G, "raid2")
    assertTrue(c.slots.row.enabled)
    G.instance = nil
    G.fire("PLAYER_ENTERING_WORLD")
    show = hideNames(G)
    G.instance = "raid"
    G.fire("PLAYER_ENTERING_WORLD") -- three people again, maybe others
    c = seat(G, "raid2")
    assertTrue(c.slots.glow.enabled)
    assertFalse(c.slots.row.enabled or row(c):IsShown())
    show()
  end)
end)

test("aura healers: a /reload with names hidden waits for them, a group of another kind too (#410 A1)", function()
  healer(3, function(G)
    local show = hideNames(G)
    G.secret = true
    G.both()
    assertEqual(#G.containers, 0)
    assertTrue(G.RF.Auras.Healers.IsPending())
    show()
    G.peace()
    assertEqual(nameOn(seat(G, "raid3")), "P03")
    show = hideNames(G)
    G.set("auras.where", "everywhere")
    G.party = true
    G.fire("GROUP_ROSTER_UPDATE")
    for _, c in ipairs(G.containers) do assertFalse(c.enabled) end
    show()
    G.fire("GROUP_ROSTER_UPDATE")
    assertEqual(nameOn(seat(G, "party2")), "P03")
    G.roster = { G.roster[1] }
    _G.GetNumGroupMembers = function() return 0 end -- alone
    G.fire("GROUP_ROSTER_UPDATE")
    show = hideNames(G)
    G.fire("GROUP_ROSTER_UPDATE")
    assertTrue(seat(G, "player").slots.row.enabled)
    show()
  end)
end)

test("aura healers: a class the game hides or learns late takes no row away (#410 A2)", function()
  healer(4, function(G)
    local class, role = _G.UnitClass, _G.UnitGroupRolesAssigned
    _G.UnitClass = function(unit) if unit ~= "raid4" then return class(unit) end end
    G.both()
    local c, late = seat(G, "raid2"), seat(G, "raid4")
    local at = place(c)
    G.fight()
    _G.UnitClass = class
    G.fire("GROUP_ROSTER_UPDATE")
    assertTrue(late.slots.row.enabled, "its name is right, only white")
    _G.UnitClass = function() end
    _G.UnitGroupRolesAssigned = function(unit) if unit == "player" then return role(unit) end end
    G.fire("GROUP_ROSTER_UPDATE")
    assertEqual(seat(G, "raid2"), c)
    assertTrue(c.slots.row.enabled)
    local color = G.RF.Theme.CLASS_COLORS.MAGE
    assertEqual(row(c).name._color[1], color[1])
    G.peace()
    assertEqual(place(c), at, "still the tank")
    assertEqual(#G.containers, 4)
    _G.UnitClass, _G.UnitGroupRolesAssigned = class, role
  end)
end)

test("aura healers: the same number can be another player", function()
  healer(3, function(G)
    G.both()
    local c = seat(G, "raid3")
    G.fight()
    G.roster[3] = { "Stranger", "HEALER", class = "DRUID", group = 1 }
    G.fire("GROUP_ROSTER_UPDATE")
    local now = seat(G, "raid3")
    assertTrue(now ~= c, "a new seat, since P03's name can't come off the locked button")
    assertFalse(c.enabled)
    assertEqual(nameOn(now), "Stranger")
    G.peace()
    -- Out of a fight the free seat is used again, and wears the new name.
    G.addFrames(4)
    G.roster[4] = { "Other", "TANK", class = "MONK", group = 1 }
    local updates = c.updates
    G.fire("GROUP_ROSTER_UPDATE")
    assertEqual(#G.containers, 4)
    assertEqual(seat(G, "raid4"), c)
    assertTrue(c.updates > updates)
    assertEqual(nameOn(c), "Other")
    -- And the same number with another player in the same seat is read again.
    G.roster[4] = { "Third", "TANK", class = "MONK", group = 1 }
    updates = c.updates
    G.fire("GROUP_ROSTER_UPDATE")
    assertEqual(seat(G, "raid4"), c)
    assertTrue(c.updates > updates)
    assertEqual(nameOn(c), "Third")
  end)
end)

test("aura healers: with no seat to spare in a fight, the glow comes at once and the row after it", function()
  healer(27, function(G)
    G.both()
    local c = seat(G, "raid27")
    G.fight()
    G.roster[27] = { "Late", "DAMAGER", class = "ROGUE", group = 6 }
    G.fire("GROUP_ROSTER_UPDATE")
    assertEqual(#G.containers, 27)
    assertEqual(seat(G, "raid27"), c)
    assertEqual(glowsOn(c), G.frames[27])
    assertEqual(nameOn(c), "P27", "locked")
    assertFalse(c.slots.row.enabled, "so the row stays off")
    assertEqual(row(c).name._text, "Late", "the plain row isn't locked")
    G.peace()
    assertEqual(nameOn(c), "Late")
    assertTrue(c.slots.row.enabled)
    assertEqual(#G.chat, 0)
  end)
end)

test("aura healers: who comes back in a fight gets their own seat and place again", function()
  healer(27, function(G)
    G.both()
    local own, other = seat(G, "raid26"), seat(G, "raid27")
    local was, gap = place(own), place(other)
    G.fight()
    local back = G.roster[26]
    table.remove(G.roster, 27)
    table.remove(G.roster, 26)
    G.fire("GROUP_ROSTER_UPDATE")
    assertFalse(own.enabled or other.enabled)
    -- With someone new, who comes before them by name, and no seat to spare.
    G.roster[26] = { "Newman", "DAMAGER", class = "MAGE", group = 6 }
    G.roster[27] = back
    G.fire("GROUP_ROSTER_UPDATE")
    assertEqual(seat(G, "raid27"), own)
    assertEqual(nameOn(own), "P26")
    assertTrue(own.slots.row.enabled)
    assertEqual(place(own), was)
    assertEqual(seat(G, "raid26"), other)
    assertFalse(other.slots.row.enabled, "P27's name is on it")
    assertTrue(place(other) ~= was and place(other) ~= gap, "at the end")
  end)
  healer(20, function(G) -- with seats to spare: no new one for someone who has one
    G.both()
    local own = seat(G, "raid10")
    local was = place(own)
    G.fight()
    local back = table.remove(G.roster, 10)
    G.fire("GROUP_ROSTER_UPDATE")
    G.roster[20] = back
    G.fire("GROUP_ROSTER_UPDATE")
    assertEqual(#G.containers, 20)
    assertEqual(seat(G, "raid20"), own)
    assertEqual(place(own), was)
  end)
end)

test("aura healers: a glow follows raid frames that are sorted, hidden or made in a fight", function()
  healer(4, function(G)
    G.clock = {}
    G.both()
    G.settle()
    local two, three = seat(G, "raid2"), seat(G, "raid3")
    G.fight()
    G.frameState[2].unit, G.frameState[3].unit = "raid3", "raid2"
    G.fire("GROUP_ROSTER_UPDATE")
    G.fire("PLAYER_ROLES_ASSIGNED")
    assertEqual(glowsOn(two), G.frames[2], "not yet: the raid-frame addon uses the same event")
    assertEqual(#G.clock, 1, "one look for a burst of events")
    G.tick()
    assertEqual(glowsOn(two), G.frames[3])
    assertEqual(glowsOn(three), G.frames[2])

    -- Gone: no glow where the frame was. Back a few seconds later: found again.
    G.frameState[4].hidden = true
    G.fire("GROUP_ROSTER_UPDATE")
    G.tick()
    local four = seat(G, "raid4")
    assertEqual(glowsOn(four), nil)
    assertEqual(four.slots.glow.button.all._allPointsTarget, nil)
    assertTrue(four.slots.row.enabled, "its row has nothing to do with raid frames")
    G.frameState[4].hidden = nil
    assertEqual(#G.clock, 1)
    assertEqual(G.clock[1][1], 2)
    G.tick()
    assertEqual(glowsOn(four), G.frames[4])
    assertEqual(#G.clock, 0, "all found: no more looking")

    -- Never found: three looks, then only at the next event.
    G.frameState[4].hidden = true
    G.fire("GROUP_ROSTER_UPDATE")
    assertEqual(G.settle(), 4)
    G.frameState[4].hidden = nil
    G.peace()
    assertEqual(glowsOn(four), G.frames[4], "the end of the fight is such an event")
    assertEqual(#G.chat, 0)
  end)
end)

test("aura healers: one more look, two seconds later, catches raid frames that are late", function()
  healer(6, function(G)
    G.clock = {}
    G.both()
    G.settle()
    local state = G.frameState
    local function swap() state[4].unit, state[5].unit = state[5].unit, state[4].unit end
    local function right(when)
      for _, unit in ipairs({ "raid4", "raid5" }) do
        assertEqual(glowsOn(seat(G, unit)), G.frames[state[4].unit == unit and 4 or 5], when .. ", " .. unit)
      end
    end
    for _, when in ipairs({ "out of a fight", "in a fight" }) do
      if when == "in a fight" then G.fight() end
      G.fire("GROUP_ROSTER_UPDATE")
      G.tick() -- our look on the next frame
      swap() -- and the raid-frame addon after it
      assertEqual(#G.clock, 1, when)
      assertEqual(G.clock[1][1], 2, when)
      G.settle()
      right(when)
    end

    -- At the end of a fight: one that waited with sorting, then one with a newcomer's frame.
    G.peace()
    swap()
    G.settle()
    right("sorted after a fight")
    G.fight()
    G.addFrames(7)
    state[7].hidden = true
    G.roster[7] = { "Newman", "DAMAGER", class = "MAGE", group = 2 }
    G.fire("GROUP_ROSTER_UPDATE")
    G.settle()
    G.peace()
    swap()
    state[7].hidden = nil
    G.settle()
    right("made after a fight")
    assertEqual(glowsOn(seat(G, "raid7")), G.frames[7])

    -- A change while a look is still to come gets one of its own, two seconds after it.
    G.fire("GROUP_ROSTER_UPDATE")
    G.tick()
    G.fire("GROUP_ROSTER_UPDATE")
    G.tick()
    swap()
    G.settle()
    right("after two changes")

    -- Also when that look was up to eight seconds away, for someone without a frame.
    state[3].hidden = true
    G.fire("GROUP_ROSTER_UPDATE")
    G.tick() -- next frame
    G.tick() -- after two seconds
    assertEqual(G.clock[#G.clock][1], 4)
    G.fire("GROUP_ROSTER_UPDATE")
    local late = table.remove(G.clock, 1) -- the one in four seconds
    G.tick()
    swap()
    assertEqual(#G.clock, 1)
    assertEqual(G.clock[1][1], 2, "a new change is looked at two seconds later")
    G.tick()
    right("after a long wait")
    local left = #G.clock
    late[2]()
    assertEqual(#G.clock, left, "the old look does nothing")
    state[3].hidden = nil
    G.settle()

    G.set("auras.glow", false)
    G.settle()
    G.fire("GROUP_ROSTER_UPDATE")
    assertEqual(G.settle(), 1, "the list alone needs no second look")
  end)
end)

test("aura healers: a setting changed while the last look waits gets its own, two seconds later", function()
  healer(3, function(G)
    G.clock = {}
    G.both()
    G.settle()
    G.frameState[3].hidden = true
    G.fire("GROUP_ROSTER_UPDATE")
    G.tick() -- next frame
    G.tick() -- after two seconds
    G.tick() -- after four
    assertEqual(#G.clock, 1)
    assertEqual(G.clock[1][1], 8)
    G.set("auras.glowWidth", 5)
    assertEqual(#G.clock, 2)
    assertEqual(G.clock[2][1], 2)
    G.settle()
  end)
end)

test("aura healers: the start of a fight catches raid frames that were changed without an event", function()
  healer(3, function(G)
    G.both()
    G.frameState[2].unit, G.frameState[3].unit = "raid3", "raid2"
    assertEqual(glowsOn(seat(G, "raid2")), G.frames[2])
    G.fight()
    assertEqual(glowsOn(seat(G, "raid2")), G.frames[3])
  end)
end)

test("aura healers: the glow stands above its raid frame, whatever layer that is on", function()
  healer(3, function(G)
    G.frameState[2].strata, G.frameState[2].level = "DIALOG", 40
    G.both()
    local two, three = seat(G, "raid2").slots.glow.button, seat(G, "raid3").slots.glow.button
    assertEqual(two.strata, "DIALOG")
    assertTrue(two.level > 40)
    assertEqual(three.strata, "HIGH")
    G.fight()
    G.frameState[2].unit, G.frameState[3].unit = "raid3", "raid2"
    G.fire("GROUP_ROSTER_UPDATE")
    assertEqual(glowsOn(seat(G, "raid3")), G.frames[2])
    assertEqual(three.strata, "HIGH", "locked")
    G.peace()
    assertEqual(three.strata, "DIALOG")
    assertEqual(two.strata, "HIGH")
    -- The same frame lifted just before a fight, with the buttons locked already (#410 A3).
    G.frameState[3].strata, G.secret = "DIALOG", true
    G.fire("PLAYER_REGEN_DISABLED")
    assertEqual(two.strata, "HIGH")
    G.peace()
    assertEqual(two.strata, "DIALOG")
    assertEqual(#G.chat, 0)
  end)
end)

test("aura healers: all raid frames are searched only for who lost theirs", function()
  healer(20, function(G)
    local asked, find = {}, G.RF.Glow.FindFrame
    G.RF.Glow.FindFrame = function(unit) asked[#asked + 1] = unit; return find(unit) end
    G.both()
    assertEqual(#asked, 20, "once each to begin with")
    asked = {}
    G.fire("GROUP_ROSTER_UPDATE")
    G.fight()
    assertEqual(#asked, 0)
    G.frameState[7].unit, G.frameState[8].unit = "raid8", "raid7"
    G.fire("GROUP_ROSTER_UPDATE")
    table.sort(asked)
    assertEqual(table.concat(asked, " "), "raid7 raid8")
    assertEqual(glowsOn(seat(G, "raid7")), G.frames[8])
    G.RF.Glow.FindFrame = find
  end)
end)

test("aura healers: ElvUI's frames by LibGetFrame are health bars, and kept as well", function()
  healer(20, function(G)
    local real, asked, bars = _G.LibStub, 0, {}
    for i = 1, 20 do bars[i] = world.raidFrame({ parent = G.frames[i] }) end -- the parent has the unit
    _G.LibStub = function()
      return { GetUnitFrame = function(unit)
        asked = asked + 1
        for i, state in ipairs(G.frameState) do
          if state.unit == unit then return bars[i] end
        end
      end }
    end
    local ok, err = pcall(function()
      G.both()
      assertEqual(asked, 20)
      assertEqual(glowsOn(seat(G, "raid7")), bars[7])
      G.fight()
      for _ = 1, 5 do G.fire("GROUP_ROSTER_UPDATE") end
      assertEqual(asked, 20, "not searched again")
      G.frameState[7].unit, G.frameState[8].unit = "raid8", "raid7"
      G.fire("GROUP_ROSTER_UPDATE")
      assertEqual(asked, 22)
      assertEqual(glowsOn(seat(G, "raid7")), bars[8])
    end)
    _G.LibStub = real
    if not ok then error(err, 0) end
  end)
end)

test("aura healers: someone in a vehicle keeps the glow, a pet gets none", function()
  healer(3, function(G)
    G.both()
    local c = seat(G, "raid2")
    G.fight()
    -- As oUF does: the frame calls itself the pet, its attribute still has the raider.
    G.frameState[2].unit, G.frameState[2].attr = "raidpet2", "raid2"
    G.fire("GROUP_ROSTER_UPDATE")
    assertEqual(glowsOn(c), G.frames[2])
    assertEqual(c.unit, "raid2", "their own debuffs, not the vehicle's")
    -- Blizzard's do it the other way around.
    G.frameState[2].unit, G.frameState[2].attr = "raid2", "raidpet2"
    G.fire("GROUP_ROSTER_UPDATE")
    assertEqual(glowsOn(c), G.frames[2])
    -- The frame is someone else's now: no glow beats one on the wrong raider.
    G.frameState[2].unit, G.frameState[2].attr = "raidpet3", "raidpet3"
    G.fire("GROUP_ROSTER_UPDATE")
    assertEqual(glowsOn(c), nil)
    for _, one in ipairs(G.containers) do assertFalse(string.find(one.unit, "pet", 1, true) ~= nil) end
  end)
end)

test("aura healers: a /reload in a fight brings everything back at once, sorted and named", function()
  healer(20, function(G)
    G.secret = true
    _G.InCombatLockdown = function() return true end
    G.both()
    assertEqual(#G.containers, 20)
    for i = 1, 20 do
      local c = seat(G, "raid" .. i)
      assertTrue(c.slots.glow.button.locked and c.slots.row.button.locked)
      assertEqual(glowsOn(c), G.frames[i])
      assertEqual(nameOn(c), G.roster[i][1])
      assertTrue(c.slots.row.enabled and bar(c).w == 112 and bar(c).h == 20)
    end
    assertEqual(place(seat(G, "raid2")), "0 0")
    assertEqual(place(seat(G, "raid1")), "0 -22")
    assertEqual(place(seat(G, "raid12")), "114 -22", "20 in two columns")
    assertEqual(#G.chat, 0)
  end)
end)

test("aura healers: switched on in a fight, the list is still sorted", function()
  healer(4, function(G)
    G.set("auras.glow", true)
    G.on()
    G.fight()
    G.set("auras.overview", true)
    assertEqual(place(seat(G, "raid2")), "0 0")
    assertEqual(place(seat(G, "raid1")), "0 -22")
    assertEqual(place(seat(G, "raid3")), "114 0")
    assertEqual(nameOn(seat(G, "raid3")), "P03")
  end)
end)

test("aura healers: one seat that fails is said once, and the others live", function()
  healer(5, function(G)
    G.failSlot = function(c, key) return key == "glow" and c.unit == "raid3" end
    G.both()
    assertEqual(#G.containers, 5)
    assertEqual(seat(G, "raid3"), nil, "left off")
    local failed
    for _, c in ipairs(G.containers) do failed = c.unit == "raid3" and c or failed end
    local touched = failed.touched
    for _, i in ipairs({ 1, 2, 4, 5 }) do
      local c = seat(G, "raid" .. i)
      assertEqual(glowsOn(c), G.frames[i])
      assertTrue(c.slots.row.enabled)
    end
    G.fire("GROUP_ROSTER_UPDATE")
    G.fight()
    G.fire("GROUP_ROSTER_UPDATE")
    G.peace()
    assertEqual(#G.containers, 5, "not tried again")
    assertEqual(failed.touched, touched, "left alone")
    assertEqual(#G.chat, 1)
    assertTrue(string.find(G.chat[1], "Raid frame glows failed", 1, true) ~= nil)
    -- Whoever comes instead of P03 gets a seat that works, not the failed one.
    G.failSlot = nil
    G.addFrames(6)
    G.roster[3] = { "Newman", "HEALER", class = "DRUID", group = 1 }
    G.fire("GROUP_ROSTER_UPDATE")
    local new = seat(G, "raid3")
    assertTrue(new ~= nil and new ~= failed)
    assertEqual(glowsOn(new), G.frames[3])
    assertEqual(nameOn(new), "Newman")
    assertFalse(failed.enabled)
  end)
end)

test("aura healers: without the container template, one line and quiet", function()
  healer(5, function(G)
    G.noTemplate = true
    G.both()
    G.fire("GROUP_ROSTER_UPDATE")
    G.fire("PLAYER_ENTERING_WORLD")
    assertEqual(#G.containers, 0)
    assertEqual(#G.chat, 1)
    assertTrue(string.find(G.chat[1], "12.1", 1, true) ~= nil)
  end)
end)

test("aura healers: until WoW is restarted after the update, the rest of Auras works without them", function()
  healer(3, function(G, env)
    G.RF.Auras.Healers = nil -- the game doesn't find the new file yet
    local groups = #G.RF.Preview.GetAnchorConfigs()
    t.loadAddonFile("assets/addon/RoomForty_Auras/Sample.lua")
    assertEqual(#G.RF.Preview.GetAnchorConfigs(), groups)
    G.set("auras.mine", true)
    G.both()
    assertEqual(#G.containers, 1)
    assertTrue(G.container("mine").enabled)
    G.fight()
    G.set("auras.mineSize", 50)
    for _, event in ipairs({ "GROUP_ROSTER_UPDATE", "UNIT_NAME_UPDATE", "ACTIVE_PLAYER_SPECIALIZATION_CHANGED" }) do G.fire(event) end
    G.peace()
    assertEqual(G.container("mine").groups.debuffs.buttons[1].w, 50)
    G.RF.Preview.Enter()
    G.RF.Preview.Exit()
    assertEqual(#G.chat, 0)
  end)
end)

test("aura healers: a changed look is put on every button, or on none while they are locked", function()
  healer(4, function(G)
    G.addFrames(5)
    G.both()
    G.fight()
    for key, value in pairs({ glowWidth = 6, overviewSize = 30, overviewBarWidth = 200, overviewTextSize = 18,
      overviewSpacing = 5, overviewColumns = 1, overviewEmpty = "hidden" }) do
      G.set("auras." .. key, value)
    end
    local function looks(width, h, w, text, second, dim)
      for i = 1, 4 do
        local c = seat(G, "raid" .. i)
        assertEqual(c.slots.glow.button.dispel[1][1].h, width)
        assertEqual(c.slots.glow.button.dispel[4][1].w, width)
        assertEqual(bar(c).w .. " " .. bar(c).h, w .. " " .. h)
        assertEqual(bar(c).texts[1].font, text)
        assertEqual(row(c):GetWidth() .. " " .. row(c):GetHeight(), w .. " " .. h)
        assertEqual(row(c).name._fontSize, text)
        assertEqual(row(c):IsShown(), dim)
        assertEqual(nameOn(c), G.roster[i][1])
      end
      assertEqual(place(seat(G, "raid1")), second)
    end
    looks(3, 20, 112, 12, "0 -22", true)
    G.fire("PLAYER_REGEN_ENABLED") -- still secret: an encounter or a key
    looks(3, 20, 112, 12, "0 -22", true)
    -- Someone who comes now looks like the others.
    G.roster[5] = { "Newman", "DAMAGER", class = "MAGE", group = 1 }
    G.fire("GROUP_ROSTER_UPDATE")
    assertEqual(bar(seat(G, "raid5")).w, 112)
    G.peace()
    looks(6, 30, 200, 18, "0 -35", false)
    assertEqual(bar(seat(G, "raid5")).w, 200)
    assertEqual(place(seat(G, "raid5")), "0 -105", "one column now")
    assertEqual(place(seat(G, "raid4")), "0 -140")
    assertFalse(G.registered("PLAYER_REGEN_ENABLED"), "nothing waits any more")
    G.set("core.hudFont", "Arial Narrow")
    assertEqual(bar(seat(G, "raid2")).texts[1].fontPath, "Fonts\\ARIALN.TTF")
    assertEqual(row(seat(G, "raid2")).name._fontPath, "Fonts\\ARIALN.TTF")
    assertEqual(#G.chat, 0)
  end)
end)

test("aura healers: which debuffs changes at once, also in a fight", function()
  healer(2, function(G)
    G.both()
    G.fight()
    for which, want in pairs({ all = "HARMFUL", dispel = "HARMFUL|RAID_PLAYER_DISPELLABLE", boss = "HARMFUL" }) do
      G.set("auras.overviewWhich", which)
      for i = 1, 2 do
        local slot = seat(G, "raid" .. i).slots.row
        assertEqual(slot.filter, want)
        assertEqual(slot.candidates.isBossOrRoleAura == true, which == "boss")
        assertTrue(slot.candidates.excludeSpellIDs[57724] and slot.candidates.isFromPlayerOrPlayerPet == false)
      end
    end
    assertEqual(seat(G, "raid2").slots.glow.filter, "HARMFUL|RAID")
  end)
end)

test("aura healers: names stand in their class color, also after a new look", function()
  healer(2, function(G)
    G.both()
    local colors = {}
    local function watch(text)
      local set = text.SetTextColor
      text.SetTextColor = function(self, r, g, b) colors[self] = r .. " " .. g .. " " .. b; if set then set(self, r, g, b) end end
    end
    local c = seat(G, "raid2")
    watch(bar(c).texts[1])
    watch(row(c).name)
    G.set("auras.overviewTextSize", 16)
    local mage = table.concat(G.RF.Theme.CLASS_COLORS.MAGE, " ")
    assertEqual(colors[bar(c).texts[1]], mage)
    assertEqual(colors[row(c).name], mage)
  end)
end)

test("aura healers: a role that changes sorts the list, after the fight", function()
  healer(4, function(G)
    G.both()
    local c = seat(G, "raid4")
    assertEqual(place(c), "114 -22")
    G.fight()
    G.roster[4][2] = "TANK"
    G.fire("PLAYER_ROLES_ASSIGNED")
    assertEqual(place(c), "114 -22")
    G.peace()
    assertEqual(place(c), "0 -22", "after P02, the other tank")
  end)
end)

test("aura healers: someone whose name isn't known yet gets a seat when it is", function()
  healer(3, function(G)
    G.clock = {}
    G.roster[3][1] = "Unknown"
    G.both()
    assertEqual(#G.containers, 2)
    G.roster[3][1] = "Known"
    G.tick() -- by itself, a few seconds later
    assertEqual(nameOn(seat(G, "raid3")), "Known")
    assertEqual(#G.containers, 3)
    -- Or at once, when the game says so. Raid frames sorted by name move then, too.
    G.roster[3][1] = "Unknown"
    G.fire("GROUP_ROSTER_UPDATE")
    G.tick()
    assertEqual(seat(G, "raid3"), nil)
    G.roster[3][1] = "Early"
    G.frameState[2].unit, G.frameState[3].unit = "raid3", "raid2"
    G.clock = {}
    G.fire("UNIT_NAME_UPDATE", "raid3")
    G.tick()
    assertEqual(nameOn(seat(G, "raid3")), "Early")
    assertEqual(glowsOn(seat(G, "raid2")), G.frames[3])
    -- The same name from two realms is two people.
    G.roster[3].realm = "Area52"
    G.roster[2][1] = "Early"
    G.fire("GROUP_ROSTER_UPDATE")
    G.tick()
    assertEqual(nameOn(seat(G, "raid2")), "Early")
    assertEqual(nameOn(seat(G, "raid3")), "Early")
  end)
end)

test("aura healers: a new name only counts for someone in the group", function()
  healer(5, function(G)
    G.clock = {}
    G.both()
    G.settle()
    for _, unit in ipairs({ "nameplate3", "boss1", "raidpet4", "raid4target", "partypet1", "target", "" }) do
      G.fire("UNIT_NAME_UPDATE", unit)
      assertEqual(#G.clock, 0, unit)
    end
    G.fire("UNIT_NAME_UPDATE")
    _G.issecretvalue = function(v) return v == "raid4" end -- a hidden one can't be compared
    G.fire("UNIT_NAME_UPDATE", "raid4")
    _G.issecretvalue = nil
    assertEqual(#G.clock, 0)
    for _, unit in ipairs({ "player", "raid4", "raid12", "party2" }) do
      G.fire("UNIT_NAME_UPDATE", unit)
      assertEqual(#G.clock, 1, unit)
      G.settle()
    end
  end)
end)

test("aura healers: a party of five and being alone count as a group", function()
  healer(5, function(G)
    G.party = true
    G.set("auras.where", "everywhere")
    G.both()
    for _, unit in ipairs({ "player", "party1", "party2", "party3", "party4" }) do assertTrue(seat(G, unit) ~= nil, unit) end
    assertEqual(#G.containers, 5)
    G.roster = { G.roster[1] }
    G.fire("GROUP_ROSTER_UPDATE")
    assertEqual(nameOn(seat(G, "player")), "Me")
    assertEqual(seat(G, "party1"), nil)
  end)
end)

test("aura healers: outside a raid they rest, and a new raid uses the same seats", function()
  healer(5, function(G)
    G.both()
    G.instance = nil
    G.fire("PLAYER_ENTERING_WORLD")
    local updates = {}
    for i, c in ipairs(G.containers) do
      assertFalse(c.enabled)
      assertFalse(row(c):IsShown())
      assertEqual(c.slots.glow.button.all._allPointsTarget, nil, "on nobody's frame (#410 A4)")
      updates[i] = c.updates
    end
    G.instance = "raid"
    G.fire("PLAYER_ENTERING_WORLD")
    for i, c in ipairs(G.containers) do assertTrue(c.updates > updates[i], "read again (#410 A4)") end
    G.instance = nil
    G.fire("PLAYER_ENTERING_WORLD")
    G.fire("GROUP_ROSTER_UPDATE")
    G.roster = raid(4)
    for i = 2, 4 do G.roster[i][1] = "New" .. i end
    G.instance = "raid"
    G.fire("PLAYER_ENTERING_WORLD")
    assertEqual(#G.containers, 5)
    for i = 1, 4 do assertEqual(nameOn(seat(G, "raid" .. i)), G.roster[i][1]) end
    assertEqual(seat(G, "raid5"), nil)
  end)
end)

test("aura healers: Move on screen shows a sample with the same styling and hides the live ones", function()
  healer(3, function(G)
    G.both()
    local Display, Healers = G.RF.Auras.Display, G.RF.Auras.Healers
    local styled, rows, style, styleRow = 0, 0, Display.Style, Healers.StyleRow
    Display.Style = function(button, parts, look)
      if look.ownName then styled = styled + 1 end
      return style(button, parts, look)
    end
    Healers.StyleRow = function(...) rows = rows + 1; return styleRow(...) end
    G.RF.Preview.Enter()
    Display.Style, Healers.StyleRow = style, styleRow
    assertTrue(styled >= 20 and rows >= 20, "a Mythic raid")
    local live = row(seat(G, "raid1"))._parent
    assertEqual(live._name, "RoomFortyAuras_overview")
    assertFalse(live:IsShown())
    assertFalse(seat(G, "raid1").parent:IsShown(), "hidden containers hear no events")
    local stage = G.RF.Preview.GetAnchorFrame("auras_overview")
    assertTrue(stage:IsShown())
    local first, second = stage.samples[1], stage.samples[2]
    assertEqual(first:GetWidth(), live:GetWidth())
    assertEqual(first.parts.name._text, "Warrior")
    assertTrue(first:IsShown() and not second:IsShown() and second.row:IsShown(), "some with a debuff, some without")
    G.set("auras.overviewEmpty", "hidden")
    G.set("auras.overviewBarWidth", 160)
    G.set("auras.overviewColumns", 4)
    assertFalse(second.row:IsShown())
    assertEqual(first:GetWidth(), 160)
    assertEqual(stage.samples[6]:GetLeft(), first:GetLeft() + 162)
    G.RF.Preview.Exit() -- as the start of a fight does
    assertTrue(live:IsShown() and seat(G, "raid1").parent:IsShown())
    assertEqual(bar(seat(G, "raid1")).w, 160)
    assertEqual(#G.chat, 0)
  end)
end)

test("aura healers: Move on screen puts a sample glow on my own raid frame", function()
  healer(3, function(G)
    local desc = G.RF.Profile.GetItem("auras.glow").desc
    assertTrue(string.find(desc, "Move on screen shows it only while your own raid frame is visible.", 1, true) ~= nil)
    local function sample()
      for _, f in ipairs(G.made) do
        if f._allPointsTarget == G.frames[1] and f._parent == _G.UIParent and f:IsShown() then return f end
      end
    end
    G.on()
    G.RF.Preview.Enter()
    assertEqual(sample(), nil, "not while the glow is off")
    G.RF.Preview.Exit()
    G.both()
    G.set("auras.glowWidth", 5)
    G.RF.Preview.Enter()
    local f = sample()
    assertTrue(f ~= nil)
    assertEqual(f.edges[1]._h, 5)
    G.set("auras.glowWidth", 7)
    assertEqual(f.edges[1]._h, 7, "at once (#410 A5)")
    G.set("auras.glow", false)
    assertEqual(sample(), nil)
    G.set("auras.glow", true)
    assertTrue(sample() ~= nil)
    G.RF.Preview.Exit()
    assertEqual(sample(), nil)
    G.frameState[1].hidden = true -- alone in town, for example
    G.RF.Preview.Enter()
    assertEqual(sample(), nil)
    G.RF.Preview.Exit()
  end)
end)

test("aura healers: the list stands where it was saved", function()
  healer(2, function(G)
    G.RF.Profile.SetAnchor("aurasOverview", "TOPLEFT", "CENTER", 11, 22)
    G.both()
    local _, _, _, x, y = row(seat(G, "raid1"))._parent:GetPoint()
    assertEqual(x .. " " .. y, "11 22")
  end)
end)
