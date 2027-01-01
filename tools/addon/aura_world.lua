-- Shared by the tests of RoomForty_Auras: a mocked WoW with a stand-in for Blizzard's
-- aura container that breaks the way the real one does. A group or slot is added once; a
-- group makes ten buttons, a slot one; they are locked right after, and a locked button
-- refuses every call while auras are secret; a button's size, text and shown state are
-- always hidden.
local t = ...

local FILTER_WORDS = {}
for word in string.gmatch("HELPFUL HARMFUL PLAYER RAID CANCELABLE INCLUDE_NAME_PLATE_ONLY MAW EXTERNAL_DEFENSIVE "
  .. "CROWD_CONTROL RAID_IN_COMBAT RAID_PLAYER_DISPELLABLE BIG_DEFENSIVE IMPORTANT DISPELLABLE", "%S+") do
  FILTER_WORDS[word] = true
end
local BOOLEANS = { isFromPlayerOrPlayerPet = true, isBossOrRoleAura = true, isBossAura = true }
local DISPEL_TYPES = { Magic = true, Curse = true, Disease = true, Poison = true, Bleed = true }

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
  function api.SetSwipeTexture(self, tex) self.swipeTexture = tex end
  function api.SetSwipeColor(self, r, g, b) self.swipeColor = { r, g, b } end
  function api.SetFrameLevel(self, level) self.level = level end
  function api.SetFrameStrata(self, strata) self.strata = strata end
  function api.CreateAnimationGroup(self)
    return { target = self, SetLooping = function() end, CreateAnimation = function()
      return { SetFromAlpha = function() end, SetToAlpha = function() end, SetDuration = function() end }
    end }
  end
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
  local function child(self, k)
    local made = part(G, k, self.button, self)
    if k == "FontString" then table.insert(self.button.texts, made) end -- name, time, stacks
    return made
  end
  function api.CreateTexture(self) return child(self, "Texture") end
  function api.CreateFontString(self) return child(self, "FontString") end

  if kind == "AuraButton" then
    o.wired, o.dispel, o.texts = {}, {}, {}
    function api.AddAuraShownAnimation(self, group)
      assert(group.target.button == self and group.target ~= self, "must animate a part of the button")
      self.pulse = group
    end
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
    elseif key == "maxDuration" then
      assert(type(value) == "number" and value >= 0, "maxDuration must be a non-negative number")
    elseif key == "includeDispelTypes" then
      assert(type(value) == "table" and next(value), key .. " must be a map")
      for name, on in pairs(value) do assert(DISPEL_TYPES[name] and on == true, "bad dispel type") end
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
  local c = { parent = parent, groups = {}, order = {}, slots = {}, enabled = true, unit = "none", updates = 0, layouts = 0,
    editMode = true, touched = 0, called = {} }
  local function group(key) return assert(c.groups[key], "no aura group " .. key) end
  local function slot(key) return assert(c.slots[key], "no aura slot " .. key) end
  function c:AddAuraSlot(key, filter, options)
    assert(type(key) == "string" and key ~= "")
    checkFilter(filter)
    assert(not self.slots[key], "aura slot already exists")
    assert(options.sortMethod >= 0 and options.sortMethod <= 8, "unknown sort method")
    checkCandidates(options.candidateFilters)
    if G.failSlot and G.failSlot(self, key) then error("boom") end
    local button = part(G, "AuraButton")
    local ok, err = pcall(options.initializeFrame, button)
    if not ok then G.errors[#G.errors + 1] = err end
    assert(button.all or button.points[1], "a slot's button must be anchored by hand")
    button.locked = true
    self.slots[key] = { filter = filter, candidates = options.candidateFilters, button = button, enabled = true }
  end
  function c:HasAuraSlot(key) return self.slots[key] ~= nil end
  function c:SetAuraSlotEnabled(key, on) assert(type(on) == "boolean"); slot(key).enabled = on; self.updates = self.updates + 1 end
  function c:SetAuraSlotFilterString(key, filter) checkFilter(filter); slot(key).filter = filter end
  function c:SetAuraSlotCandidateFilters(key, f)
    checkCandidates(f)
    local how = G.refuse and G.refuse(self, key) -- "error", or "silent": nobody is told
    if how == "error" then error("refused") end
    if not how then slot(key).candidates = f end
    self.updates = self.updates + 1
  end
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
  function c:SetAllPoints(to) self.all = to end
  for name, fn in pairs(c) do
    if type(fn) == "function" then
      c[name] = function(self, ...)
        self.touched = self.touched + 1
        self.called[name] = (self.called[name] or 0) + 1
        return fn(self, ...)
      end
    end
  end
  return c
end

local GLOBALS = { "IsInInstance", "UnitGroupRolesAssigned", "UnitIsUnit", "UnitExists", "UnitIsDeadOrGhost",
  "DEFAULT_CHAT_FRAME", "BigWigsLoader", "CreateColor", "IsInRaid", "GetNumGroupMembers", "UnitName", "InCombatLockdown", "CreateFrame",
  "UnitClass", "GetRaidRosterInfo", "C_Timer", "GetSpecialization", "GetSpecializationInfo", "UNKNOWNOBJECT" }

-- A raid frame of another addon: it can be read and hung on, and nothing else. `state`
-- has its unit, and attr, parent, hidden, strata and level.
local function raidFrame(state)
  local api = {
    IsForbidden = function() return false end,
    IsVisible = function() return not state.hidden end,
    GetAttribute = function(_, key) return key == "unit" and (state.attr or state.unit) or nil end,
    GetParent = function() return state.parent end,
    GetFrameStrata = function() return state.strata or "LOW" end,
    GetFrameLevel = function() return state.level or 5 end,
  }
  return setmetatable({}, {
    __index = function(_, key)
      if key == "unit" then return state.unit end
      if key == "isRaidFrame" then return true end
      return api[key] or error("asked a raid frame for " .. tostring(key), 2)
    end,
    __newindex = function(_, key) error("wrote " .. tostring(key) .. " on a raid frame", 2) end,
  })
end

-- A mocked WoW with the stand-in. `G.roster` is the raid: { name, role, dead, class = ,
-- group = , realm = }, the first one is me. Timers run at once, or with `G.clock = {}`
-- when `G.tick()` is called.
local function game(fn)
  t.mocked(function(env)
    local saved = {}
    for _, name in ipairs(GLOBALS) do saved[name] = _G[name] end
    local G = { RF = env.RF, secret = false, instance = "raid", containers = {}, errors = {}, chat = {}, made = {},
      roster = { { "Tester", "TANK" }, { "Other", "TANK" }, { "Healer", "HEALER" } } }
    local create = saved.CreateFrame
    _G.CreateFrame = function(kind, name, parent, template)
      assert(not (type(parent) == "table" and rawget(parent, "_kind") == nil and parent.isRaidFrame), "hung on a raid frame")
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
      local party = tonumber(string.match(unit, "^party(%d+)$"))
      return G.roster[party and party + 1 or tonumber(string.match(unit, "^raid(%d+)$")) or (unit == "player" and 1) or 0]
    end
    _G.IsInInstance = function() return G.instance ~= nil, G.instance or "none" end
    _G.IsInRaid = function() return not G.party end
    _G.GetNumGroupMembers = function() return #G.roster end
    _G.UnitName = function(unit) local m = member(unit); return m and m[1], m and m.realm end
    _G.UnitClass = function(unit) local m = member(unit); return m and m.class or "Paladin", m and m.class or "PALADIN" end
    _G.GetRaidRosterInfo = function(i) local m = G.roster[i]; return m and m[1], 0, m and m.group or 1 end
    _G.GetSpecialization = function() return 1 end
    _G.GetSpecializationInfo = function() return 1, nil, nil, nil, G.spec end
    _G.UNKNOWNOBJECT = "Unknown"
    _G.C_Timer = { After = function(after, run)
      if G.clock then G.clock[#G.clock + 1] = { after, run } else run() end
    end }
    _G.UnitGroupRolesAssigned = function(unit) return member(unit)[2] end
    _G.UnitIsDeadOrGhost = function(unit) return member(unit)[3] == true end
    _G.UnitIsUnit = function(a, b) return member(a) == member(b) end
    _G.DEFAULT_CHAT_FRAME = { AddMessage = function(_, m) G.chat[#G.chat + 1] = m end }
    _G.BigWigsLoader = nil
    _G.CreateColor = function(r, g, b, a)
      return { r = r, g = g, b = b, a = a or 1, GetRGBA = function() return r, g, b, a or 1 end }
    end

    function G.tick()
      local due = G.clock
      G.clock = {}
      for _, timer in ipairs(due) do timer[2]() end
    end
    -- Raid frames under Blizzard's names, frame `i` showing unit `i`.
    G.frames, G.frameState = {}, {}
    function G.addFrames(count)
      for i = #G.frames + 1, count do
        G.frameState[i] = { unit = "raid" .. i }
        G.frames[i] = raidFrame(G.frameState[i])
        _G["CompactRaidFrame" .. i] = G.frames[i]
      end
    end
    function G.on() G.RF.SetModuleEnabled("Auras", true) end
    function G.set(key, value) G.RF.Profile.SetOverride(key, value) end
    function G.fire(event, ...)
      for _, f in ipairs(G.made) do
        if f._events and f._events[event] and f._scripts.OnEvent then f._scripts.OnEvent(f, event, ...) end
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
    for i = 1, #G.frames do _G["CompactRaidFrame" .. i] = nil end
    if not ok then error(err, 0) end
    assert(#G.errors == 0, G.errors[1])
  end)
end

local function firstButton(c)
  return c.groups[c.order[1]].buttons[1]
end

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

--- The rules that the server and the addon are both tested with.
local function readContract()
  local f = assert(io.open("tools/addon/aura-rules-contract.json"))
  local contract = parse(f:read("*a"))
  f:close()
  return contract
end

return { game = game, firstButton = firstButton, hidden = hidden, readContract = readContract, raidFrame = raidFrame }
