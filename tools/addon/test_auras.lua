-- [RoomForty_Auras] The three displays, against the stand-in of aura_world.lua.
local t = ...
local assertEqual, assertTrue, assertFalse, test = t.assertEqual, t.assertTrue, t.assertFalse, t.test
local world = assert(loadfile("tools/addon/aura_world.lua"))(t)
local game, firstButton = world.game, world.firstButton

test("auras: off makes no frame, registers no event and makes no container", function()
  game(function(G)
    G.RF.Auras.Refresh()
    G.RF.Auras.OnDisable()
    assertEqual(#G.made, 0)
    assertEqual(#G.containers, 0)
    G.RF.FireCallback("CORE_READY")
    G.set("auras.mineSize", 40)
    assertEqual(#G.containers, 0)
    for _, d in ipairs(G.RF.Auras.Display.LIST) do assertEqual(d.frame, nil) end
  end)
end)

test("auras: in raids only by default; outside one the containers are off", function()
  game(function(G)
    G.instance = "party"
    G.on()
    assertEqual(#G.containers, 0)
    G.set("auras.where", "instances")
    assertEqual(#G.containers, 3)
    G.set("auras.where", "raid")
    for _, c in ipairs(G.containers) do assertFalse(c.enabled) end
    G.instance = "raid"
    G.fire("PLAYER_ENTERING_WORLD")
    for _, c in ipairs(G.containers) do assertTrue(c.enabled) end
    G.RF.SetModuleEnabled("Auras", false)
    for _, c in ipairs(G.containers) do assertFalse(c.enabled) end
    G.fire("GROUP_ROSTER_UPDATE")
    assertEqual(#G.containers, 3)
    for _, f in ipairs(G.made) do
      assertFalse(f._events ~= nil and f._events.GROUP_ROSTER_UPDATE == true)
    end
  end)
end)

test("auras: each display has its unit, filters and candidate filters", function()
  game(function(G)
    G.on()
    local mine, cotank, def = G.container("mine"), G.container("cotank"), G.container("defensives")
    assertEqual(mine.unit, "player")
    assertEqual(cotank.unit, "raid2")
    assertEqual(def.unit, "player")
    assertFalse(mine.editMode)
    assertEqual(mine.groups.debuffs.filter, "HARMFUL")
    assertEqual(mine.groups.debuffs.options.sortMethod, 5)
    assertEqual(mine.groups.debuffs.candidates.isFromPlayerOrPlayerPet, false)
    assertEqual(mine.groups.debuffs.candidates.isBossOrRoleAura, nil)
    for _, id in ipairs({ 57724, 206151, 71041, 1313593 }) do
      assertTrue(mine.groups.debuffs.candidates.excludeSpellIDs[id], tostring(id))
    end
    assertEqual(cotank.groups.debuffs.candidates.isBossOrRoleAura, true)
    assertEqual(def.groups.external.filter, "HELPFUL|EXTERNAL_DEFENSIVE")
    assertEqual(def.groups.big.filter, "HELPFUL|BIG_DEFENSIVE|!EXTERNAL_DEFENSIVE")
    for _, which in ipairs({ "all", "boss", "dispel" }) do
      for _, id in ipairs({ "mine", "cotank" }) do
        G.secret = true -- Which may change at any time
        G.set("auras." .. id .. "Which", which)
        local g = G.container(id).groups.debuffs
        assertEqual(g.filter, which == "dispel" and "HARMFUL|RAID_PLAYER_DISPELLABLE" or "HARMFUL", id .. " " .. which)
        assertEqual(g.candidates.isBossOrRoleAura == true, which == "boss", id .. " " .. which)
      end
    end
    G.secret = false
    local b = firstButton(mine)
    assertEqual(b.mouse, false)
    assertEqual(b.w, 36)
    assertEqual(#b.dispel, 4)
    local options = b.dispel[1][2]
    assertEqual(options.style, 3) -- PreserveAsset
    assertEqual(options.showWithoutDispelType, false)
    local parts = G.parts("mine", b)
    assertTrue(parts.time.parent.level > b:GetFrameLevel(), "text and border above the swipe")
    for i = 1, 4 do
      assertTrue(b.dispel[i][1] == parts.dispel[i] and not parts.dispel[i].shown, "Blizzard shows and hides the colored edge")
      assertTrue(parts.border[i].shown ~= false, "our dark edge always stands")
    end
    assertEqual(parts.cooldown.bling, false)
    assertEqual(parts.cooldown.edge, false)
    assertEqual(#firstButton(def).dispel, 0)
    assertEqual(#G.chat, 0)
  end)
end)

test("auras: a /reload in a fight makes and styles the displays at once", function()
  game(function(G)
    G.secret = true
    _G.InCombatLockdown = function() return true end
    G.set("modules.Auras.enabled", true)
    G.RF.FireCallback("CORE_READY")
    assertEqual(#G.containers, 3)
    for _, c in ipairs(G.containers) do
      assertTrue(c.enabled)
      local b = firstButton(c)
      assertTrue(b.locked and b.wired.Icon ~= nil and b.wired.DurationText ~= nil and b.w ~= nil)
    end
    assertEqual(#G.chat, 0)
    -- A second batch, made by Blizzard in the fight.
    G.container("mine"):Batch("debuffs")
    assertTrue(G.container("mine").groups.debuffs.buttons[11].wired.Icon ~= nil)
  end)
end)

test("auras: a new look waits for unlocked buttons, then is applied once", function()
  game(function(G)
    G.on()
    local mine = G.container("mine")
    local b, frame = firstButton(mine), G.display("mine").frame
    G.secret = true
    G.set("auras.mineSize", 50)
    G.set("auras.mineStyle", "bars")
    G.set("auras.mineGrow", "UP")
    G.set("auras.mineMax", 3)
    assertEqual(b.w, 36)
    assertEqual(frame:GetWidth(), 36)
    assertEqual(mine.layouts, 0)
    assertEqual(mine.axis, 0)
    assertEqual(mine.groups.debuffs.max, 6)
    G.fire("PLAYER_REGEN_ENABLED") -- still secret: an encounter or a key
    assertEqual(mine.layouts, 0)
    assertEqual(#G.chat, 0)
    -- A batch made now looks like the others.
    mine:Batch("debuffs")
    assertEqual(mine.groups.debuffs.buttons[11].w, 36)

    G.secret = false
    G.fire("ADDON_RESTRICTION_STATE_CHANGED")
    G.fire("PLAYER_REGEN_ENABLED")
    assertEqual(mine.layouts, 1)
    for _, button in ipairs(mine.groups.debuffs.buttons) do
      assertEqual(button.w, 200)
      assertEqual(button.h, 50)
    end
    assertEqual(mine.groups.debuffs.layout.elementWidth, 200)
    assertEqual(mine.groups.debuffs.max, 3)
    assertEqual(mine.axis, 1)
    assertEqual(frame:GetHeight(), 50)
    for _, f in ipairs(G.made) do
      assertFalse(f._events ~= nil and f._events.ADDON_RESTRICTION_STATE_CHANGED == true)
      assertFalse(f._events ~= nil and f._events.PLAYER_REGEN_ENABLED == true)
    end
    assertEqual(#G.chat, 0)
  end)
end)

test("auras: icons to bars and back leaves nothing of the other look", function()
  game(function(G)
    G.on()
    local b = firstButton(G.container("mine"))
    local function looks(bars)
      assertEqual(b.wired.DurationBar ~= nil, bars)
      assertEqual(b.wired.SpellName ~= nil, bars)
      assertTrue(b.wired.Icon and b.wired.DurationText and b.wired.ApplicationCount and b.wired.DurationCooldown)
      assertEqual(#b.dispel, 4)
    end
    looks(false)
    G.set("auras.mineStyle", "bars")
    looks(true)
    local bar, name = b.wired.DurationBar, b.wired.SpellName
    assertEqual(b.wired.DurationBarOptions.direction, 1)
    assertTrue(bar.shown and name.shown)
    G.set("auras.mineStyle", "icons")
    looks(false)
    assertFalse(bar.shown or name.shown)
    G.set("auras.swipe", false)
    assertEqual(b.wired.DurationCooldown, nil)
    local parts = G.parts("mine", b)
    for _, line in ipairs(parts.dispel) do
      assertFalse(line.shown)
      line.shown = true -- as Blizzard does for an aura that can be dispelled
    end
    G.set("auras.mineStyle", "bars")
    local color = parts.bar.barColor
    for _, line in ipairs(parts.dispel) do line.shown = true end
    G.set("auras.dispelColors", false)
    assertEqual(#b.dispel, 0)
    for _, line in ipairs(parts.dispel) do assertFalse(line.shown, "colors off: none left behind") end
    for _, line in ipairs(parts.border) do assertTrue(line.shown) end
    assertEqual(parts.bar.barColor, color, "a debuff bar keeps its color")
    G.set("auras.defensivesStyle", "bars")
    local def = G.container("defensives")
    assertFalse(G.parts("defensives", firstButton(def)).bar.barColor == color)
    G.set("auras.dispelColors", true)
    G.set("core.hudFont", "Arial Narrow")
    assertEqual(parts.time.fontPath, "Fonts\\ARIALN.TTF")
    assertEqual(#b.dispel, 4)
    assertEqual(#G.chat, 0)
  end)
end)

test("auras: the four ways to grow", function()
  game(function(G)
    G.on()
    local c, frame = G.container("mine"), G.display("mine").frame
    for _, case in ipairs({ { "RIGHT", 0, "LEFT", 1, -1 }, { "LEFT", 0, "RIGHT", -1, -1 },
      { "UP", 1, "BOTTOM", 1, 1 }, { "DOWN", 1, "TOP", 1, -1 } }) do
      G.set("auras.mineGrow", case[1])
      assertEqual(c.axis, case[2], case[1])
      assertEqual(c.anchor, case[3], case[1])
      assertEqual(c.h, case[4], case[1])
      assertEqual(c.v, case[5], case[1])
      assertEqual(c.point[1], case[3], case[1])
      assertEqual(c.point[2], frame, case[1])
      assertEqual(c.point[3], case[3], case[1])
      -- Our frame is one element, so the edge it grows from stays put for any Max.
      assertEqual(frame:GetWidth(), 36, case[1])
    end
  end)
end)

test("auras: who the co-tank is", function()
  game(function(G)
    local CoTank = G.RF.Auras.Units.CoTank
    local function m(unit, role, dead, name) return { unit = unit, name = name or unit, role = role, dead = dead } end
    local function unit(group, had) local r = CoTank(group, "a", had); return r and r.unit end
    assertEqual(unit({ m("a", "HEALER"), m("b", "TANK") }), nil, "I'm not a tank")
    assertEqual(unit({ m("a", "TANK"), m("b", "DAMAGER") }), nil, "no other tank")
    local two = { m("a", "TANK"), m("b", "TANK"), m("c", "TANK") }
    assertEqual(unit(two), "b")
    assertEqual(unit(two, two[3]), "c", "the present one stays")
    assertEqual(unit(two, m("z", "TANK", false, "c")), "c", "also with a new number")
    assertEqual(unit({ m("a", "TANK"), m("b", "TANK", true), m("c", "TANK") }), "c", "a dead one is passed over")
    assertEqual(unit({ m("a", "TANK"), m("b", "TANK", true) }), "b", "unless it is the only one")
    assertEqual(unit({ m("a", false), m("b", "TANK") }, two[2]), "b", "my role hidden: as before")
    assertEqual(unit({ m("a", false), m("b", "TANK") }), nil)
    assertEqual(unit({ m("a", "TANK"), m("b", false), m("c", "TANK") }, two[2]), "b", "its role hidden: as before")
  end)
end)

test("auras: the co-tank follows the roster, also in a fight", function()
  game(function(G)
    G.on()
    local c = G.container("cotank")
    G.secret = true
    local updates = c.updates
    G.roster[2] = { "Newcomer", "TANK" } -- the same number, another player
    G.fire("GROUP_ROSTER_UPDATE")
    assertEqual(c.unit, "raid2")
    assertEqual(c.updates, updates + 1)
    G.set("auras.cotankSize", 40)
    G.fire("GROUP_ROSTER_UPDATE")
    assertEqual(c.updates, updates + 1, "nobody changed")
    G.roster[2], G.roster[3] = G.roster[3], G.roster[2]
    G.fire("GROUP_ROSTER_UPDATE")
    assertEqual(c.unit, "raid3")
    G.roster[1][2] = "DAMAGER"
    G.fire("PLAYER_ROLES_ASSIGNED")
    assertFalse(c.enabled)
    G.roster[1][2] = "TANK"
    G.fire("PLAYER_ROLES_ASSIGNED")
    assertTrue(c.enabled)
    assertEqual(#G.containers, 3)
    assertEqual(#G.chat, 0)
  end)
end)

test("auras: one display that fails is said once, and the others live", function()
  game(function(G)
    G.failGroup = "external"
    G.on()
    G.fire("PLAYER_ENTERING_WORLD")
    G.fire("GROUP_ROSTER_UPDATE")
    assertEqual(#G.chat, 1)
    assertTrue(string.find(G.chat[1], "Defensives on me failed", 1, true))
    assertFalse(G.container("defensives").enabled)
    assertTrue(G.container("mine").enabled and G.container("cotank").enabled)
    assertEqual(#G.containers, 3)
    local touched = G.container("defensives").touched
    G.set("auras.where", "everywhere")
    G.fire("PLAYER_ENTERING_WORLD")
    assertEqual(G.container("defensives").touched, touched, "a half made one is left alone")
  end)
end)

test("auras: without the container template, one line and quiet", function()
  game(function(G)
    G.noTemplate = true
    G.on()
    G.fire("PLAYER_ENTERING_WORLD")
    G.fire("GROUP_ROSTER_UPDATE")
    assertEqual(#G.chat, 1)
    assertTrue(string.find(G.chat[1], "12.1", 1, true))
  end)
end)

test("auras: the BigWigs line comes when it is switched on, never at login", function()
  game(function(G)
    _G.BigWigsLoader = {}
    G.RF.Profile.GetActiveProfile().overrides["modules.Auras.enabled"] = true
    G.RF.FireCallback("CORE_READY")
    G.RF.Auras.OnEnable()
    G.fire("PLAYER_ENTERING_WORLD")
    assertEqual(#G.chat, 0)
    G.RF.SetModuleEnabled("Auras", false)
    G.on()
    G.set("auras.mineSize", 40)
    assertEqual(#G.chat, 1)
    assertTrue(string.find(G.chat[1], "BigWigs or NSRT", 1, true))
    G.RF.SetModuleEnabled("Auras", false)
    G.RF.Profile.GetActiveProfile().overrides["modules.Auras.enabled"] = true
    G.RF.FireCallback("PROFILE_CHANGED")
    assertEqual(#G.chat, 2)
  end)
end)

test("auras: dungeons and raids means those, not delves or arenas", function()
  game(function(G)
    G.set("auras.where", "instances")
    G.instance = "scenario"
    G.on()
    for _, case in ipairs({ { "party", true }, { "scenario", false }, { "raid", true }, { "arena", false }, { "pvp", false } }) do
      G.instance = case[1]
      G.fire("PLAYER_ENTERING_WORLD")
      assertEqual(G.container("mine") ~= nil and G.container("mine").enabled, case[2], case[1])
    end
  end)
end)

test("auras: a new profile's look is applied", function()
  game(function(G)
    G.on()
    local b = firstButton(G.container("mine"))
    G.RF.Profile.GetActiveProfile().overrides["auras.mineSize"] = 50
    G.RF.FireCallback("PROFILE_CHANGED")
    assertEqual(b.w, 50)
  end)
end)

test("auras: the live frame stands where it was saved, and hides when made during Move on screen", function()
  game(function(G)
    G.RF.Profile.SetAnchor("aurasMine", "TOPLEFT", "CENTER", 11, 22)
    G.RF.Preview.Enter()
    G.on()
    for _, d in ipairs(G.RF.Auras.Display.LIST) do assertFalse(d.frame:IsShown(), d.id) end
    local _, _, _, x, y = G.display("mine").frame:GetPoint()
    assertEqual(x, 11)
    assertEqual(y, 22)
    G.RF.Preview.Exit()
  end)
end)

test("auras: switched off while a new look waits, it stops waiting", function()
  game(function(G)
    G.on()
    G.secret = true
    G.set("auras.mineSize", 50)
    assertTrue(G.registered("PLAYER_REGEN_ENABLED"))
    G.RF.SetModuleEnabled("Auras", false)
    assertFalse(G.registered("PLAYER_REGEN_ENABLED"))
    assertFalse(G.registered("ADDON_RESTRICTION_STATE_CHANGED"))
  end)
end)

test("auras: who isn't a tank reads nobody else at a roster change", function()
  game(function(G)
    G.roster[1][2] = "HEALER"
    G.on()
    local asked, role = {}, _G.UnitGroupRolesAssigned
    _G.UnitGroupRolesAssigned = function(unit) asked[#asked + 1] = unit; return role(unit) end
    G.fire("GROUP_ROSTER_UPDATE")
    assertEqual(table.concat(asked, " "), "player")
  end)
end)

test("auras: Move on screen styles samples like the live buttons and hides the live ones", function()
  game(function(G)
    G.on()
    local Display, sampled = G.RF.Auras.Display, 0
    local style = Display.Style
    Display.Style = function(button, parts, look)
      if not rawget(button, "button") then sampled = sampled + 1 end
      return style(button, parts, look)
    end
    G.RF.Preview.Enter()
    Display.Style = style
    assertTrue(sampled >= 30)
    for _, d in ipairs(Display.LIST) do
      assertFalse(d.frame:IsShown(), d.id)
      local stage = G.RF.Preview.GetAnchorFrame("auras_" .. d.id)
      assertTrue(stage:IsShown(), d.id)
      assertEqual(stage.samples[1]:GetWidth(), d.frame:GetWidth(), d.id)
    end
    G.set("auras.mineStyle", "bars")
    G.set("auras.mineGrow", "LEFT")
    local stage = G.RF.Preview.GetAnchorFrame("auras_mine")
    assertEqual(stage.samples[1]:GetWidth(), 200)
    assertEqual(stage.samples[2]:GetLeft(), stage.samples[1]:GetLeft() - 204)
    G.RF.Preview.Exit() -- as the start of a fight does
    for _, d in ipairs(Display.LIST) do assertTrue(d.frame:IsShown(), d.id) end
    assertEqual(#G.chat, 0)
  end)
end)

test("auras: numbers outside their range are brought into it", function()
  game(function(G)
    for key, value in pairs({ Size = 500, BarWidth = 1, Max = 50, Spacing = -3, TextSize = 0, Grow = "SIDEWAYS", Style = "x" }) do
      G.set("auras.mine" .. key, value)
    end
    local look = G.RF.Auras.Display.Look(G.display("mine"))
    assertEqual(look.size, 72)
    assertEqual(look.barW, 100)
    assertEqual(look.max, 10)
    assertEqual(look.spacing, 0)
    assertEqual(look.text, 8)
    assertEqual(look.grow, "RIGHT")
    assertEqual(look.style, "icons")
  end)
end)

test("auras: the module never reads an aura and draws no backdrop", function()
  for line in io.lines("assets/addon/RoomForty_Auras/RoomForty_Auras.toc") do
    local file = string.match(line, "^([%w_]+%.lua)%s*$")
    if file then
      local f = assert(io.open("assets/addon/RoomForty_Auras/" .. file))
      local code = f:read("*a")
      f:close()
      -- Sounds.lua registers sounds with the game: those two calls only.
      for call in string.gmatch(code, "C_UnitAuras[.:]([%w_]+)") do
        assertTrue(file == "Sounds.lua" and (call == "AddAuraSound" or call == "RemoveAuraSound"), file .. " calls " .. call)
      end
      for _, word in ipairs({ "UNIT_AURA", "GetAuraData", "BackdropTemplate", "ApplyBackdrop" }) do
        assertFalse(string.find(code, word, 1, true) ~= nil, file .. " has " .. word)
      end
    end
  end
end)
