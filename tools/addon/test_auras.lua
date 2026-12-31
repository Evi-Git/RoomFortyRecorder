-- [RoomForty_Auras] Tests against a stand-in for Blizzard's aura container that
-- breaks the way the real one does: a group is added once, ten buttons are made and
-- then locked, a locked button refuses every call while auras are secret, and a
-- button's size, text and shown state are always hidden.
local t = ...
local assertEqual, assertTrue, assertFalse, test = t.assertEqual, t.assertTrue, t.assertFalse, t.test

local FILTER_WORDS = {}
for word in string.gmatch("HELPFUL HARMFUL PLAYER RAID CANCELABLE INCLUDE_NAME_PLATE_ONLY MAW EXTERNAL_DEFENSIVE "
  .. "CROWD_CONTROL RAID_IN_COMBAT RAID_PLAYER_DISPELLABLE BIG_DEFENSIVE IMPORTANT DISPELLABLE", "%S+") do
  FILTER_WORDS[word] = true
end
local BOOLEANS = { isFromPlayerOrPlayerPet = true, isBossOrRoleAura = true }

local hidden = newproxy(true)
for _, op in ipairs({ "__eq", "__lt", "__le", "__add", "__sub", "__mul", "__div", "__unm", "__concat", "__index", "__tostring" }) do
  getmetatable(hidden)[op] = function() error("touched a hidden value", 2) end
end

-- A button or one of its parts: every method call is refused while it is locked.
local function part(G, kind, button, parent)
  local o = { kind = kind, parent = parent, points = {}, shown = true, calls = {} }
  o.button = button or o
  local api = {}
  function api.SetPoint(self, point, rel, relPoint, x, y) self.points[#self.points + 1] = { point, rel, relPoint, x, y } end
  function api.ClearAllPoints(self) self.points = {} end
  function api.SetAllPoints(self, to) self.all = to end
  function api.SetSize(self, w, h) self.w, self.h = w, h end
  function api.SetWidth(self, w) self.w = w end
  function api.SetHeight(self, h) self.h = h end
  function api.Show(self) self.shown = true end
  function api.Hide(self) self.shown = false end
  function api.SetShown(self, on) self.shown = on == true end
  function api.SetFont(self, path, size) self.fontPath, self.font = path, size; return true end
  function api.SetText(self, text) self.text = text end
  function api.SetTexture(self, tex) self.texture = tex end
  function api.SetVertexColor(self, r, g, b) self.color = { r, g, b } end
  function api.SetDrawSwipe(self, on) self.swipe = on end
  function api.SetFrameLevel(self, level) self.level = level end
  function api.SetStatusBarColor(self, r, g, b) self.barColor = table.concat({ r, g, b }, " ") end
  function api.SetDrawBling(self, on) self.bling = on end
  function api.SetDrawEdge(self, on) self.edge = on end
  function api.GetFrameLevel(self) return self.level or 1 end
  function api.GetWidth() return hidden end
  function api.GetHeight() return hidden end
  function api.GetText() return hidden end
  function api.IsShown() return hidden end
  function api.SetBackdrop() error("no backdrop under an aura button") end
  function api.SetScript() error("no scripts under an aura button") end
  for _, name in ipairs({ "SetTexCoord", "SetColorTexture", "SetTextColor", "SetShadowOffset", "SetShadowColor",
    "SetJustifyH", "SetWordWrap", "SetStatusBarTexture", "SetHideCountdownNumbers", "SetReverse",
    "Clear" }) do
    api[name] = function() end
  end
  local function child(self, k) return part(G, k, self.button, self) end
  function api.CreateTexture(self) return child(self, "Texture") end
  function api.CreateFontString(self) return child(self, "FontString") end

  if kind == "AuraButton" then
    o.wired, o.dispel = {}, {}
    function api.EnableMouse(self, on) self.mouse = on end
    local function wire(name, want)
      api["Set" .. name] = function(self, piece, options)
        local up = piece
        while up and up ~= self do up = up.parent end
        assert(up == self, name .. " must be a child of the button")
        assert(piece.kind == want, name .. " must be a " .. want)
        if name == "DurationBar" then
          assert(options.direction == 0 or options.direction == 1, "bad timer direction")
        end
        self.wired[name], self.wired[name .. "Options"] = piece, options
      end
      api["Clear" .. name] = function(self) self.wired[name] = nil end
    end
    wire("Icon", "Texture")
    wire("DurationCooldown", "Cooldown")
    wire("DurationText", "FontString")
    wire("DurationBar", "StatusBar")
    wire("ApplicationCount", "FontString")
    wire("SpellName", "FontString")
    function api.AddDispelTypeTexture(self, texture, options)
      assert(texture.button == self, "dispel texture must be a child of the button")
      for _, have in ipairs(self.dispel) do assert(have[1] ~= texture, "dispel texture added twice") end
      assert(options.style >= 0 and options.style <= 4 and options.style % 1 == 0, "bad dispel style")
      assert(type(options.showWithoutDispelType) == "boolean", "showWithoutDispelType must be a boolean")
      -- The game may hand colors back without their methods, and Blizzard's code then throws.
      assert(options.customDispelColorMap == nil and options.customDispelColorCurve == nil, "no colors of ours")
      texture.shown = false -- no aura on the button yet
      self.dispel[#self.dispel + 1] = { texture, options }
    end
    function api.ClearDispelTypeTextures(self) self.dispel = {} end
  end
  api.SetMinMaxValues, api.SetValue = function() end, function() end

  setmetatable(o, { __index = function(_, key)
    if key == "CanBeAccessedInContext" then
      return function() return not (G.secret and o.button.locked) end
    end
    local fn = api[key]
    if not fn then return nil end
    return function(self, ...)
      if G.secret and self.button.locked then error(key .. " on a locked " .. self.kind, 2) end
      return fn(self, ...)
    end
  end })
  return o
end

local function checkFilter(filter)
  for word in string.gmatch(filter, "[^| ]+") do
    assert(FILTER_WORDS[(string.gsub(word, "^!", ""))], "unknown aura filter " .. word)
  end
end

local function checkCandidates(c)
  for key, value in pairs(c or {}) do
    if key == "excludeSpellIDs" then
      assert(type(value) == "table", key .. " must be a table")
    else
      assert(BOOLEANS[key] and type(value) == "boolean", "bad candidate filter " .. key)
    end
  end
end

local function checkLayout(layout)
  for _, key in ipairs({ "elementSpacing", "lineSpacing", "elementWidth", "elementHeight" }) do
    assert(type(layout[key]) == "number", key .. " must be a number")
  end
end

local function checkMax(max)
  assert(type(max) == "number" and max >= 0 and max == math.floor(max), "bad maxFrameCount")
end

local function newContainer(G, parent)
  local c = { parent = parent, groups = {}, order = {}, enabled = true, unit = "none", updates = 0, layouts = 0,
    editMode = true, touched = 0 }
  local function group(key) return assert(c.groups[key], "no aura group " .. key) end
  function c:SetEditModePreviewEnabled(on) self.editMode = on end
  function c:SetEnabled(on) assert(type(on) == "boolean"); self.enabled = on end
  function c:SetUnit(unit) assert(type(unit) == "string"); self.unit = unit end
  function c:UpdateAllAuras() self.updates = self.updates + 1 end
  function c:HasAuraGroup(key) return self.groups[key] ~= nil end
  function c:Batch(key)
    local g, made = group(key), {}
    for i = 1, 10 do
      made[i] = part(G, "AuraButton")
      local ok, err = pcall(g.options.initializeFrame, made[i])
      if not ok then G.errors[#G.errors + 1] = err end
      made[i].locked = true
      g.buttons[#g.buttons + 1] = made[i]
    end
  end
  function c:AddAuraGroup(key, filter, options)
    assert(type(key) == "string" and key ~= "")
    checkFilter(filter)
    assert(not self.groups[key], "aura group already exists")
    assert(options.sortMethod >= 0 and options.sortMethod <= 8, "unknown sort method")
    checkMax(options.maxFrameCount)
    checkCandidates(options.candidateFilters)
    checkLayout(options.layout)
    if G.failGroup == key then error("boom") end
    self.groups[key] = { filter = filter, options = options, candidates = options.candidateFilters,
      max = options.maxFrameCount, layout = options.layout, buttons = {} }
    self.order[#self.order + 1] = key
    self:Batch(key)
  end
  function c:SetAuraGroupLayout(key, layout) checkLayout(layout); group(key).layout = layout; self.layouts = self.layouts + 1 end
  function c:SetAuraGroupMaxFrameCount(key, max) checkMax(max); group(key).max = max end
  function c:SetAuraGroupFilterString(key, filter) checkFilter(filter); group(key).filter = filter end
  function c:SetAuraGroupCandidateFilters(key, f) checkCandidates(f); group(key).candidates = f end
  function c:SetFlowLayoutAxis(axis) assert(axis == 0 or axis == 1); self.axis = axis end
  function c:SetFlowLayoutAnchorPoint(point) assert(type(point) == "string"); self.anchor = point end
  function c:SetFlowLayoutGrowthDirection(h, v) assert(math.abs(h) == 1 and math.abs(v) == 1); self.h, self.v = h, v end
  function c:ClearAllPoints() self.point = nil end
  function c:SetPoint(point, rel, relPoint) self.point = { point, rel, relPoint } end
  for name, fn in pairs(c) do
    if type(fn) == "function" then
      c[name] = function(self, ...)
        self.touched = self.touched + 1
        return fn(self, ...)
      end
    end
  end
  return c
end

local GLOBALS = { "IsInInstance", "UnitGroupRolesAssigned", "UnitIsUnit", "UnitExists", "UnitIsDeadOrGhost",
  "DEFAULT_CHAT_FRAME", "BigWigsLoader", "CreateColor", "IsInRaid", "GetNumGroupMembers", "UnitName", "InCombatLockdown", "CreateFrame" }

-- A mocked WoW with the stand-in. `G.roster` is the raid: { name, role, dead }, the
-- first one is me.
local function game(fn)
  t.mocked(function(env)
    local saved = {}
    for _, name in ipairs(GLOBALS) do saved[name] = _G[name] end
    local G = { RF = env.RF, secret = false, instance = "raid", containers = {}, errors = {}, chat = {}, made = {},
      roster = { { "Tester", "TANK" }, { "Other", "TANK" }, { "Healer", "HEALER" } } }
    local create = saved.CreateFrame
    _G.CreateFrame = function(kind, name, parent, template)
      if kind == "AuraContainer" then
        assert(template == "CustomAuraContainerTemplate")
        if G.noTemplate then error("Unknown frame type") end
        local c = newContainer(G, parent)
        G.containers[#G.containers + 1] = c
        return c
      end
      if parent and rawget(parent, "button") then
        return part(G, kind, parent.button, parent)
      end
      local f = create(kind, name, parent, template)
      local setPoint = f.SetPoint
      function f:SetPoint(point, rel, ...)
        assert(not (type(rel) == "table" and rawget(rel, "groups") and next(rel.groups)), "anchored to an aura container")
        return setPoint(self, point, rel, ...)
      end
      G.made[#G.made + 1] = f
      return f
    end
    local function member(unit)
      return G.roster[tonumber(string.match(unit, "^raid(%d+)$")) or (unit == "player" and 1) or 0]
    end
    _G.IsInInstance = function() return G.instance ~= nil, G.instance or "none" end
    _G.IsInRaid = function() return true end
    _G.GetNumGroupMembers = function() return #G.roster end
    _G.UnitName = function(unit) local m = member(unit); return m and m[1] end
    _G.UnitGroupRolesAssigned = function(unit) return member(unit)[2] end
    _G.UnitIsDeadOrGhost = function(unit) return member(unit)[3] == true end
    _G.UnitIsUnit = function(a, b) return member(a) == member(b) end
    _G.DEFAULT_CHAT_FRAME = { AddMessage = function(_, m) G.chat[#G.chat + 1] = m end }
    _G.BigWigsLoader = nil
    _G.CreateColor = function(r, g, b, a)
      return { r = r, g = g, b = b, a = a or 1, GetRGBA = function() return r, g, b, a or 1 end }
    end

    function G.on() G.RF.SetModuleEnabled("Auras", true) end
    function G.set(key, value) G.RF.Profile.SetOverride(key, value) end
    function G.fire(event)
      for _, f in ipairs(G.made) do
        if f._events and f._events[event] and f._scripts.OnEvent then f._scripts.OnEvent(f, event) end
      end
    end
    function G.display(id)
      for _, d in ipairs(G.RF.Auras.Display.LIST) do
        if d.id == id then return d end
      end
    end
    function G.container(id) return G.display(id).container end
    function G.parts(id, button) return G.display(id).parts[button] end
    function G.registered(event)
      for _, f in ipairs(G.made) do
        if f._events and f._events[event] then return true end
      end
      return false
    end

    local ok, err = pcall(fn, G, env)
    for _, name in ipairs(GLOBALS) do _G[name] = saved[name] end
    if not ok then error(err, 0) end
    assert(#G.errors == 0, G.errors[1])
  end)
end

local function firstButton(c)
  return c.groups[c.order[1]].buttons[1]
end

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
