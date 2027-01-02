-- Shared by the addon tests (run by test_lua.lua, from the repo root): asserts,
-- `test`, the addon loaded in TOC order, and the helpers more than one file uses.

local passed = 0
local failed = 0

local function assertEqual(actual, expected, msg)
  if actual ~= expected then
    error(string.format("%s: expected %s, got %s", msg or "assertEqual", tostring(expected), tostring(actual)), 2)
  end
end

local function assertTrue(cond, msg)
  if not cond then
    error(msg or "expected truthy value", 2)
  end
end

local function assertFalse(cond, msg)
  if cond then
    error(msg or "expected falsy value", 2)
  end
end

local function test(name, fn)
  local ok, err = pcall(fn)
  if ok then
    passed = passed + 1
    print("  PASS  " .. name)
  else
    failed = failed + 1
    print("  FAIL  " .. name .. "\n        " .. tostring(err))
  end
end

-- Load Core + Reminders pure Lua modules in TOC order (IsWoW == false).
local function loadAddonFile(relPath)
  local chunk, err = loadfile(relPath)
  if not chunk then
    error("Failed to compile " .. relPath .. ": " .. tostring(err))
  end
  return chunk("RoomForty", {})
end

loadAddonFile("assets/addon/RoomForty/Init.lua")
loadAddonFile("assets/addon/RoomForty/Profile.lua")
loadAddonFile("assets/addon/RoomForty/Theme.lua")
loadAddonFile("assets/addon/RoomForty/Sounds.lua")
loadAddonFile("assets/addon/RoomForty/Widgets.lua")
loadAddonFile("assets/addon/RoomForty/Comms.lua")
loadAddonFile("assets/addon/RoomForty/Audio.lua")
loadAddonFile("assets/addon/RoomForty/EncounterBus.lua")
loadAddonFile("assets/addon/RoomForty/Mover.lua")
loadAddonFile("assets/addon/RoomForty/Preview.lua")
loadAddonFile("assets/addon/RoomForty/Glow.lua")
loadAddonFile("assets/addon/RoomForty/Break.lua")
loadAddonFile("assets/addon/RoomForty/ReadyCheck.lua")
loadAddonFile("assets/addon/RoomForty/Settings.lua")

loadAddonFile("assets/addon/RoomForty_Reminders/TagMatcher.lua")
loadAddonFile("assets/addon/RoomForty_Reminders/NoteParser.lua")
loadAddonFile("assets/addon/RoomForty_Reminders/PlanMerge.lua")
loadAddonFile("assets/addon/RoomForty_Reminders/TimelineModel.lua")
loadAddonFile("assets/addon/RoomForty_Reminders/Engine.lua")
loadAddonFile("assets/addon/RoomForty_Reminders/Display.lua")
loadAddonFile("assets/addon/RoomForty_Reminders/LivePush.lua")
loadAddonFile("assets/addon/RoomForty_Reminders/Personal.lua")
loadAddonFile("assets/addon/RoomForty_Reminders/SpellCooldowns.lua")
loadAddonFile("assets/addon/RoomForty_Reminders/TimelineCanvas.lua")
loadAddonFile("assets/addon/RoomForty_Reminders/TimelineSpellbook.lua")
loadAddonFile("assets/addon/RoomForty_Reminders/TimelineEditor.lua")
loadAddonFile("assets/addon/RoomForty_Reminders/TimelineEdit.lua")
loadAddonFile("assets/addon/RoomForty_Reminders/TimelineWindow.lua")

loadAddonFile("assets/addon/RoomForty_QoL/Core.lua")
loadAddonFile("assets/addon/RoomForty_QoL/AutoInvite.lua")
loadAddonFile("assets/addon/RoomForty_QoL/Consumables.lua")
loadAddonFile("assets/addon/RoomForty_QoL/Tooltips.lua")
loadAddonFile("assets/addon/RoomForty_QoL/Repair.lua")
loadAddonFile("assets/addon/RoomForty_QoL/BattleRes.lua")
loadAddonFile("assets/addon/RoomForty_QoL/CombatTimer.lua")
loadAddonFile("assets/addon/RoomForty_QoL/Pace.lua")
loadAddonFile("assets/addon/RoomForty_QoL/CombatLog.lua")
loadAddonFile("assets/addon/RoomForty_Auras/Core.lua")
loadAddonFile("assets/addon/RoomForty_Auras/Units.lua")
loadAddonFile("assets/addon/RoomForty_Auras/Display.lua")
loadAddonFile("assets/addon/RoomForty_Auras/Healers.lua")
loadAddonFile("assets/addon/RoomForty_Auras/Rules.lua")
loadAddonFile("assets/addon/RoomForty_Auras/Pictures.lua")
loadAddonFile("assets/addon/RoomForty_Auras/Sounds.lua")
loadAddonFile("assets/addon/RoomForty_Auras/SoundsPage.lua")
loadAddonFile("assets/addon/RoomForty_Auras/Sample.lua")

local RF = _G.RoomForty
local Reminders = RF.GetModule("Reminders")
local QoL = RF.QoL

local t = {
  test = test, assertEqual = assertEqual, assertTrue = assertTrue, assertFalse = assertFalse,
  loadAddonFile = loadAddonFile, RF = RF, Reminders = Reminders, QoL = QoL,
}

function t.results() return passed, failed end

-- Simulated raiders for the loot tests.
t.world = assert(loadfile("tools/addon/loot_world.lua"))()

local TESTER = {
  name = "Aegispal", nameRealm = "Aegispal-Area52", key = "aegispal-area52",
  classToken = "PALADIN", classId = 2, specId = 65, role = "healer", range = "melee", subgroup = 1,
}

local function guildPlan(rev, cdTime)
  return {
    encounterId = 3420, difficultyId = 16, planRev = rev,
    rows = { r1 = { name = "Aegispal", realm = "Area 52", key = "aegispal-area52", class = "PALADIN" } },
    cds = { c1 = { row = "r1", spellId = 31821, t = cdTime or 20, timer = "pull", note = "Aura Mastery" } },
    notes = {},
  }
end
t.TESTER, t.guildPlan = TESTER, guildPlan

-- A heavy Mythic plan: 30 personal cooldowns, 30 more for teammates.
local function bigPlanData()
  local plan = {
    encounterId = 3420, difficultyId = 16, planRev = 5000, cds = {}, notes = {},
    rows = {
      r1 = { name = "Tester", realm = "Area 52", key = "tester-area52", class = "PALADIN" },
      r2 = { name = "Teammate", realm = "Area 52", key = "teammate-area52", class = "PRIEST" },
    },
  }
  for i = 1, 30 do
    plan.cds["a" .. i] = { row = "r1", spellId = 31821, t = 10 + i * 2, timer = "pull", countdown = 0, note = "Cooldown " .. i }
    plan.cds["b" .. i] = { row = "r2", spellId = 62618, t = 10 + i * 2, timer = "pull", countdown = 0, note = "Teammate " .. i }
  end
  return { plans = { plan } }
end

-- KB allocated by 100 ticks (5 s of a pull), with the collector paused so garbage counts.
local function tickGarbage(engine, from)
  for i = 1, 40 do engine.Evaluate(from - 2 + i * 0.05) end -- warm the pools
  collectgarbage("collect")
  collectgarbage("stop")
  local before = collectgarbage("count")
  for i = 1, 100 do
    engine.Evaluate(from + i * 0.05)
  end
  local grown = collectgarbage("count") - before
  collectgarbage("restart")
  return grown
end
t.bigPlanData, t.tickGarbage = bigPlanData, tickGarbage

local function withServerTime(sec, fn)
  _G.GetServerTime = function() return sec end
  local ok, err = pcall(fn)
  _G.GetServerTime = nil
  if not ok then error(err, 0) end
end

local function byId(lines, id)
  for i = 1, #lines do
    if lines[i].id == id then return lines[i] end
  end
end

local function timelineData()
  local plan = guildPlan(5000, 20)
  plan.cds.c2 = { row = "r1", spellId = 642, ph = 2, pt = 10, timer = "phase", note = "Bubble", countdown = 3 }
  plan.cds.c3 = { row = "r1", spellId = 633, t = -10, note = "Pre" }
  plan.rows.r2 = { name = "Teammate", realm = "Area 52", key = "teammate-area52", class = "PRIEST" }
  plan.cds.t1 = { row = "r2", spellId = 62618, t = 30, timer = "pull", note = "Theirs" }
  local timeline = {
    duration = 200,
    phases = { { n = 2, t = 60.3, label = "P2" }, { n = 1, t = 0, label = "P1" } },
    abilities = { [7] = { name = "Slam", kind = "tank" }, [9] = { name = "Wave" } },
    casts = { { 80, 7 }, { 15, 9 }, { 40, 7 }, { 15, 8, 1 } },
  }
  return plan, timeline
end

local function near(a, b, msg)
  assertTrue(a and math.abs(a - b) < 1e-9, string.format("%s: expected %s, got %s", msg or "time", b, tostring(a)))
end

local function ownEntry(id, fields)
  local e = { id = id, kind = "reminder", source = "added", at = 1, baseRev = 0, text = id }
  for k, v in pairs(fields) do e[k] = v end
  return e
end

t.withServerTime, t.byId, t.near = withServerTime, byId, near
t.timelineData, t.ownEntry = timelineData, ownEntry

-- The names in a set, sorted (e.g. the events a frame listens for).
local function events(set)
  local out = {}
  for name in pairs(set) do out[#out + 1] = name end
  table.sort(out)
  return table.concat(out, " ")
end
t.events = events

-- What WoW does on Escape: hide every shown frame named in UISpecialFrames.
local function pressEscape()
  local names = {}
  for i, name in ipairs(_G.UISpecialFrames) do names[i] = name end
  local closed = false
  for _, name in ipairs(names) do
    local frame = _G[name]
    if frame and frame:IsShown() then
      frame:Hide()
      closed = true
    end
  end
  return closed
end
t.pressEscape = pressEscape

-- A mocked-frame WoW (IsWoW == true): the whole addon is loaded into a fresh world,
-- `fn(env)` runs in it, and every global is put back afterwards.
function t.mocked(fn)
  local savedRF = _G.RoomForty
  local savedDB = _G.RoomFortyDB
  local savedData = _G.RoomForty_Data

  -- Minimal deterministic WoW frame/geometry mock supporting SetPoint -> GetLeft/GetTop/GetCenter.
  local SCREEN_W, SCREEN_H = 1920, 1080
  local function pointOffset(rect, pt)
    local l, t, w, h = rect.l, rect.t, rect.w, rect.h
    if pt == "TOPLEFT" then return l, t end
    if pt == "TOP" then return l + w / 2, t end
    if pt == "TOPRIGHT" then return l + w, t end
    if pt == "LEFT" then return l, t - h / 2 end
    if pt == "CENTER" then return l + w / 2, t - h / 2 end
    if pt == "RIGHT" then return l + w, t - h / 2 end
    if pt == "BOTTOMLEFT" then return l, t - h end
    if pt == "BOTTOM" then return l + w / 2, t - h end
    if pt == "BOTTOMRIGHT" then return l + w, t - h end
    return l + w / 2, t - h / 2
  end

  local mockUIParent
  local function resolveRect(f)
    if f == mockUIParent then
      return { l = 0, t = SCREEN_H, w = SCREEN_W, h = SCREEN_H }
    end
    local w = f._w or 0
    local h = f._h or 0
    if f._allPointsTarget then
      local r = resolveRect(f._allPointsTarget)
      return { l = r.l, t = r.t, w = r.w, h = r.h }
    end
    local p = f._points and f._points[1]
    if not p then
      return { l = f._dragL or 0, t = f._dragT or SCREEN_H, w = w, h = h }
    end
    local target = p.relTo or mockUIParent
    local tr = resolveRect(target)
    local rx, ry = pointOffset(tr, p.relPoint or p.point or "CENTER")
    local ax = rx + (p.x or 0)
    local ay = ry + (p.y or 0)
    local pt = p.point or "CENTER"
    local l, t
    if pt == "TOPLEFT" then l, t = ax, ay
    elseif pt == "TOP" then l, t = ax - w / 2, ay
    elseif pt == "TOPRIGHT" then l, t = ax - w, ay
    elseif pt == "LEFT" then l, t = ax, ay + h / 2
    elseif pt == "CENTER" then l, t = ax - w / 2, ay + h / 2
    elseif pt == "RIGHT" then l, t = ax - w, ay + h / 2
    elseif pt == "BOTTOMLEFT" then l, t = ax, ay + h
    elseif pt == "BOTTOM" then l, t = ax - w / 2, ay + h
    elseif pt == "BOTTOMRIGHT" then l, t = ax - w, ay + h
    else l, t = ax - w / 2, ay + h / 2 end
    return { l = l, t = t, w = w, h = h }
  end

  local focusBox
  local function newMockRegion(parent, kind)
    local r = {
      _parent = parent,
      _kind = kind,
      _shown = true,
      _text = "",
      _w = 0,
      _h = 0,
      _points = {},
      _fontSize = 12,
    }
    function r:GetParent() return self._parent end
    function r:SetAllPoints(target) self._allPointsTarget = target or self._parent; self._points = {} end
    function r:ClearAllPoints() self._points = {}; self._allPointsTarget = nil end
    function r:SetPoint(pt, a, b, c, d)
      local relTo, relPt, x, y
      if type(a) == "table" then
        relTo, relPt, x, y = a, b or pt, c or 0, d or 0
      else
        relTo, relPt, x, y = self._parent, pt, a or 0, b or 0
      end
      self._points[#self._points + 1] = { point = pt, relTo = relTo, relPoint = relPt, x = x, y = y }
    end
    function r:SetSize(w, h) self._w = w; self._h = h end
    function r:SetWidth(w) self._w = w end
    function r:SetHeight(h) self._h = h end
    function r:GetWidth() return self._w end
    function r:GetHeight() return self._h end
    function r:Show() self._shown = true end
    function r:Hide() self._shown = false end
    function r:IsShown() return self._shown == true end
    function r:SetShown(on) if on then self:Show() else self:Hide() end end
    function r:SetText(t)
      -- Like WoW: a FontString with no font errors on SetText ("Font not set").
      if self._kind == "FontString" and not self._fontSet then
        error("FontString:SetText(): Font not set", 2)
      end
      -- Userdata stands for a value the game hides: kept as it is.
      self._text = type(t) == "userdata" and t or tostring(t or "")
    end
    function r:SetFormattedText(fmt, ...)
      self:SetText(type(fmt) == "userdata" and fmt or string.format(fmt, ...))
    end
    function r:GetText() return self._text end
    function r:SetFont(path, sz, flags) self._fontPath = path; self._fontSize = sz; self._fontFlags = flags; self._fontSet = true end
    function r:SetFontObject(obj) self._fontObject = obj; self._fontSet = true end
    function r:GetFont() return self._fontPath or "Fonts\\FRIZQT__.TTF", self._fontSize, self._fontFlags end
    function r:SetTextColor(cr, cg, cb, ca) self._color = { cr, cg, cb, ca } end
    function r:SetShadowOffset() end
    function r:SetShadowColor() end
    function r:SetJustifyH(v) self._justify = v end
    function r:SetJustifyV() end
    function r:SetWordWrap() end
    function r:SetNonSpaceWrap() end
    function r:SetMaxLines() end
    function r:GetStringWidth()
      local up = _G.HIDDEN_TEXT_HAS_NO_SIZE and self -- the careful reading of the game
      while up do
        if up._shown == false then return 0 end
        up = up._parent
      end
      return #self._text * (_G.LETTER_WIDTH or 6) -- a wider font
    end
    function r:GetStringHeight() return self._fontSize + 4 end
    function r:SetTexture(tex) self._tex = tex end
    function r:SetAtlas(a) self._atlas = a; return true end
    function r:SetAlpha(a) self._alpha = a end
    function r:GetAlpha() return self._alpha or 1 end
    function r:SetDesaturated(v) self._desaturated = v end
    function r:GetAtlas() return self._atlas end
    function r:SetTexCoord(a, b, c, d) self._texCoord = { a, b, c, d } end
    function r:SetColorTexture(cr, cg, cb, ca) self._colorTex = { cr, cg, cb, ca } end
    function r:SetVertexColor(cr, cg, cb, ca) self._vertexColor = { cr, cg, cb, ca } end
    function r:SetGradient() end
    function r:SetRotation() end
    function r:AddMaskTexture(m) self._masks = self._masks or {}; self._masks[m] = true end
    function r:RemoveMaskTexture(m) if self._masks then self._masks[m] = nil end end
    return r
  end

  local function newMockFrame(frameType, name, parent)
    local pLevel = (parent and parent._level) or 0
    local f = newMockRegion(parent or mockUIParent, frameType or "Frame")
    f._name = name
    f._level = pLevel + 1
    f._scripts = {}
    f._focused = false
    f._minVal = 0
    f._maxVal = 1
    f._val = 0
    if name then _G[name] = f end
    function f:GetName() return self._name end
    function f:GetFrameLevel() return self._level end
    function f:SetFrameLevel(l) self._level = l end
    function f:SetFrameStrata(s) self._strata = s end
    function f:GetFrameStrata() return self._strata or "MEDIUM" end
    function f:SetMovable() end
    function f:SetClampedToScreen(v) self._clamped = v end
    function f:SetUserPlaced(v) self._userPlaced = v end
    function f:EnableMouse() end
    function f:EnableMouseWheel() end
    function f:EnableKeyboard(on) self._keyboard = on == true end
    function f:SetPropagateKeyboardInput(on)
      if _G.InCombatLockdown and _G.InCombatLockdown() then
        error("SetPropagateKeyboardInput is blocked in combat")
      end
      self._propagate = on
    end
    function f:RegisterForDrag() end
    function f:RegisterEvent(ev) self._events = self._events or {}; self._events[ev] = true end
    function f:UnregisterEvent(ev) if self._events then self._events[ev] = nil end end
    function f:SetBackdrop(bd) self._backdrop = bd end
    function f:SetBackdropColor(r, g, b, a) self._bgColor = { r, g, b, a } end
    function f:SetBackdropBorderColor(r, g, b, a) self._bdColor = { r, g, b, a } end
    function f:SetStatusBarTexture(t) self._barTex = t end
    function f:SetStatusBarColor(r, g, b, a) self._barColor = { r, g, b, a } end
    function f:SetMinMaxValues(lo, hi) self._minVal, self._maxVal = lo, hi end
    function f:GetMinMaxValues() return self._minVal or 0, self._maxVal or 0 end
    function f:SetValue(v)
      local changed = v ~= self._val -- as the game does
      self._val = v
      if changed and self._scripts.OnValueChanged then self._scripts.OnValueChanged(self, v, true) end
    end
    function f:GetValue() return self._val end
    function f:SetValueStep() end
    function f:SetObeyStepOnDrag() end
    function f:SetOrientation() end
    function f:SetThumbTexture() end
    function f:SetClipsChildren(v) self._clips = v end
    function f:SetToplevel(v) self._toplevel = v end
    function f:Raise() self._raised = (self._raised or 0) + 1 end
    function f:SetScale(v) self._scale = v end
    function f:GetScale() return self._scale or 1 end
    function f:GetEffectiveScale() return self._scale or 1 end
    function f:SetScrollChild(c) self._scrollChild = c end
    function f:SetVerticalScroll(v) self._vScroll = v end
    function f:GetVerticalScroll() return self._vScroll or 0 end
    function f:GetVerticalScrollRange() return 200 end
    function f:SetAutoFocus() end
    function f:SetTextInsets() end
    function f:SetMultiLine() end
    function f:SetMaxLetters() end
    function f:SetCursorPosition(p) self._cursor = p end
    function f:HighlightText() end
    function f:SetFocus()
      self._focused = true
      focusBox = self
      if self._scripts.OnEditFocusGained then self._scripts.OnEditFocusGained(self) end
    end
    function f:ClearFocus()
      if self._focused then
        self._focused = false
        if self._scripts.OnEditFocusLost then self._scripts.OnEditFocusLost(self) end
      end
    end
    function f:HasFocus() return self._focused == true end
    function f:StartMoving() self._moving = true end
    function f:SetResizable(v) self._resizable = v end
    function f:SetResizeBounds(...) self._bounds = { ... } end
    function f:StartSizing(point) self._sizing = point end
    function f:StopMovingOrSizing() self._moving = false end
    function f:SetScript(ev, fn) self._scripts[ev] = fn end
    function f:HookScript(ev, fn)
      local prev = self._scripts[ev]
      self._scripts[ev] = function(...)
        if prev then prev(...) end
        fn(...)
      end
    end
    function f:GetScript(ev) return self._scripts[ev] end
    function f:Fire(ev, ...)
      if self._scripts[ev] then return self._scripts[ev](self, ...) end
    end
    function f:Show()
      local was = self._shown
      self._shown = true
      if not was and self._scripts.OnShow then self._scripts.OnShow(self) end
    end
    function f:Hide()
      local was = self._shown
      self._shown = false
      -- Like WoW: a box that is hidden, also with a parent, loses the keyboard at once.
      local up = focusBox and focusBox._focused and focusBox
      while up and up ~= self do up = up._parent end
      if up then focusBox:ClearFocus() end
      if was and self._scripts.OnHide then self._scripts.OnHide(self) end
    end
    if frameType == "Cooldown" then
      function f:SetHideCountdownNumbers(v) self._hideNumbers = v end
      function f:SetDrawBling() end
      function f:SetReverse() end
      function f:SetDrawEdge() end
      function f:SetSwipeTexture(tex) self._swipeTex = tex end
      function f:SetSwipeColor(r, g, b, a) self._swipeColor = { r, g, b, a } end
      function f:SetCooldown(start, dur) self._start, self._dur = start, dur; self._sets = (self._sets or 0) + 1 end
      function f:Clear() self._start, self._dur, self._duration = nil, nil, nil end
      function f:SetDrawSwipe(v) self._drawSwipe = v end
      function f:SetCountdownAbbrevThreshold(s) self._abbrev = s end
      function f:SetCooldownFromDurationObject(d) self._duration = d end
      function f:GetCountdownFontString()
        self._countdown = self._countdown or newMockRegion(self, "FontString")
        return self._countdown
      end
    end
    function f:CreateTexture() return newMockRegion(self, "Texture") end
    function f:CreateMaskTexture() return newMockRegion(self, "MaskTexture") end
    function f:CreateFontString(_, _, inherits)
      local fs = newMockRegion(self, "FontString")
      if inherits then fs._fontObject = inherits; fs._fontSet = true end
      return fs
    end
    function f:GetLeft() return resolveRect(self).l end
    function f:GetTop() return resolveRect(self).t end
    function f:GetCenter()
      local r = resolveRect(self)
      return r.l + r.w / 2, r.t - r.h / 2
    end
    function f:GetPoint(i)
      local p = self._points[i or 1]
      if not p then return nil end
      return p.point, p.relTo, p.relPoint, p.x, p.y
    end
    return f
  end

  mockUIParent = newMockFrame("Frame", "UIParent", nil)
  mockUIParent._w = SCREEN_W
  mockUIParent._h = SCREEN_H
  mockUIParent._level = 0
  _G.UIParent = mockUIParent
  _G.CreateFrame = function(ft, name, parent)
    return newMockFrame(ft, name, parent)
  end
  _G.CreateColor = function(r, g, b, a) return { r = r, g = g, b = b, a = a } end
  _G.UISpecialFrames = {}
  _G.SlashCmdList = {}
  _G.GameTooltip = { SetOwner = function() end, AddLine = function() end, Show = function() end, Hide = function() end,
    IsOwned = function() return false end }
  _G.C_Timer = { After = function(_, fn) fn() end }
  _G.InCombatLockdown = function() return false end
  _G.IsInRaid = function() return true end
  _G.IsInGroup = function() return true end
  _G.GetNumGroupMembers = function() return 1 end
  _G.GetNormalizedRealmName = function() return "Area52" end
  _G.UnitName = function() return "Tester", "Area52" end
  _G.UnitClass = function() return "Paladin", "PALADIN" end
  _G.GetRaidRosterInfo = function() return "Tester", 2, 1, 80, "Paladin", "PALADIN", nil, true end
  _G.RoomForty = nil
  _G.RoomFortyDB = nil
  _G.RoomForty_Data = nil

  loadAddonFile("assets/addon/RoomForty/Init.lua")
  loadAddonFile("assets/addon/RoomForty/Profile.lua")
  loadAddonFile("assets/addon/RoomForty/Theme.lua")
  loadAddonFile("assets/addon/RoomForty/Sounds.lua")
  loadAddonFile("assets/addon/RoomForty/Widgets.lua")
  loadAddonFile("assets/addon/RoomForty/Comms.lua")
  loadAddonFile("assets/addon/RoomForty/Audio.lua")
  loadAddonFile("assets/addon/RoomForty/EncounterBus.lua")
  loadAddonFile("assets/addon/RoomForty/Mover.lua")
  loadAddonFile("assets/addon/RoomForty/Preview.lua")
  loadAddonFile("assets/addon/RoomForty/Glow.lua")
  loadAddonFile("assets/addon/RoomForty/Break.lua")
  loadAddonFile("assets/addon/RoomForty/ReadyCheck.lua")
  loadAddonFile("assets/addon/RoomForty/Settings.lua")
  loadAddonFile("assets/addon/RoomForty_Reminders/TagMatcher.lua")
  loadAddonFile("assets/addon/RoomForty_Reminders/NoteParser.lua")
  loadAddonFile("assets/addon/RoomForty_Reminders/PlanMerge.lua")
  loadAddonFile("assets/addon/RoomForty_Reminders/TimelineModel.lua")
  loadAddonFile("assets/addon/RoomForty_Reminders/TimelinePractice.lua")
  local engineTicker
  do
    local create = _G.CreateFrame
    _G.CreateFrame = function(...)
      engineTicker = create(...)
      return engineTicker
    end
    loadAddonFile("assets/addon/RoomForty_Reminders/Engine.lua")
    _G.CreateFrame = create
  end
  loadAddonFile("assets/addon/RoomForty_Reminders/Display.lua")
  loadAddonFile("assets/addon/RoomForty_Reminders/LivePush.lua")
  local timelineFramesAtLoad = 0
  local plainCreateFrame = _G.CreateFrame
  _G.CreateFrame = function(...)
    timelineFramesAtLoad = timelineFramesAtLoad + 1
    return plainCreateFrame(...)
  end
  loadAddonFile("assets/addon/RoomForty_Reminders/SpellCooldowns.lua")
  loadAddonFile("assets/addon/RoomForty_Reminders/TimelineCanvas.lua")
  loadAddonFile("assets/addon/RoomForty_Reminders/TimelineSpellbook.lua")
  loadAddonFile("assets/addon/RoomForty_Reminders/TimelineEditor.lua")
  loadAddonFile("assets/addon/RoomForty_Reminders/TimelineEdit.lua")
  loadAddonFile("assets/addon/RoomForty_Reminders/TimelineWindow.lua")
  _G.CreateFrame = plainCreateFrame
  loadAddonFile("assets/addon/RoomForty_QoL/Core.lua")
  loadAddonFile("assets/addon/RoomForty_QoL/AutoInvite.lua")
  loadAddonFile("assets/addon/RoomForty_QoL/Consumables.lua")
  loadAddonFile("assets/addon/RoomForty_QoL/Tooltips.lua")
  loadAddonFile("assets/addon/RoomForty_QoL/Repair.lua")
  loadAddonFile("assets/addon/RoomForty_QoL/BattleRes.lua")
  loadAddonFile("assets/addon/RoomForty_QoL/CombatTimer.lua")
  loadAddonFile("assets/addon/RoomForty_QoL/Pace.lua")
  loadAddonFile("assets/addon/RoomForty_QoL/CombatLog.lua")
  loadAddonFile("assets/addon/RoomForty_Auras/Core.lua")
  loadAddonFile("assets/addon/RoomForty_Auras/Units.lua")
  loadAddonFile("assets/addon/RoomForty_Auras/Display.lua")
  loadAddonFile("assets/addon/RoomForty_Auras/Healers.lua")
  loadAddonFile("assets/addon/RoomForty_Auras/Rules.lua")
  loadAddonFile("assets/addon/RoomForty_Auras/Pictures.lua")
  loadAddonFile("assets/addon/RoomForty_Auras/Sounds.lua")
  loadAddonFile("assets/addon/RoomForty_Auras/SoundsPage.lua")
  loadAddonFile("assets/addon/RoomForty_Auras/Sample.lua")

  local MRF = _G.RoomForty
  local MRem = MRF.GetModule("Reminders")
  MRF.Profile.Init()

  fn({ RF = MRF, Rem = MRem, frame = newMockFrame, parent = mockUIParent,
    engineTicker = engineTicker, timelineFramesAtLoad = timelineFramesAtLoad })

  -- Restore pure-Lua globals cleanly
  _G.CreateFrame = nil
  _G.UIParent = nil
  _G.UISpecialFrames = nil
  _G.SlashCmdList = nil
  _G.GameTooltip = nil
  _G.C_Timer = nil

  _G.InCombatLockdown = nil
  _G.IsInRaid = nil
  _G.IsInGroup = nil
  _G.GetNumGroupMembers = nil
  _G.GetNormalizedRealmName = nil
  _G.UnitName = nil
  _G.UnitClass = nil
  _G.GetRaidRosterInfo = nil
  _G.RoomForty = savedRF
  _G.RoomFortyDB = savedDB
  _G.RoomForty_Data = savedData
end

-- `fightGame(opts, fn)` loads both addons as the game does and calls `fn(g)`; every
-- global is put back afterwards. opts: `plans`, `timeline`, `bigwigs`, `epoch`,
-- `db`, `now`, `inEncounter` (a login in the middle of a fight, see `afterReload`),
-- `newNames` (without the globals Blizzard will remove).

local FIGHT_EPOCH = 1798135200 -- 2026-12-24, raid week 2026-12-22

local function fightGame(opts, fn)
  local before = {}
  for k, v in pairs(_G) do before[k] = v end
  local g = { now = opts.now or 1000, inEncounter = opts.inEncounter, frames = {}, timers = {}, spoken = {}, chat = {}, pull = 0 }
  local start, epoch = g.now, opts.epoch or FIGHT_EPOCH
  local methods = {
    IsShown = function(self) return self._shown end,
    Show = function(self) self._shown = true end,
    Hide = function(self) self._shown = false end,
    SetScript = function(self, ev, f) self._scripts[ev] = f end,
    GetScript = function(self, ev) return self._scripts[ev] end,
    RegisterEvent = function(self, ev) self._events[ev] = true end,
    UnregisterEvent = function(self, ev) self._events[ev] = nil end,
    GetText = function() return "" end,
    GetFont = function() return "f", 12, "" end,
    GetCenter = function() return 0, 0 end,
    GetPoint = function() return "CENTER", nil, "CENTER", 0, 0 end,
    HasFocus = function() return false end,
  }
  local function zero() return 0 end
  local function nothing() end
  local meta
  local function region() return setmetatable({ _shown = true, _scripts = {}, _events = {} }, meta) end
  meta = { __index = function(_, k)
    if methods[k] then return methods[k] end
    if type(k) ~= "string" or not string.match(k, "^%u") then return nil end
    return string.match(k, "^Create") and region or string.match(k, "^Get") and zero or nothing
  end }

  _G.UIParent, _G.GameTooltip = region(), region()
  _G.CreateFrame = function(_, name)
    local f = region()
    g.frames[#g.frames + 1] = f
    if name then _G[name] = f end
    return f
  end
  local function later(delay, f) g.timers[#g.timers + 1] = { at = g.now + delay, fn = f } end
  g.later = later
  _G.C_Timer = { After = later }
  _G.GetTime = function() return g.now end
  _G.GetServerTime = function() return math.floor(epoch + g.now - start) end
  _G.DEFAULT_CHAT_FRAME = { AddMessage = function(_, m) g.chat[#g.chat + 1] = m end }
  _G.UnitName = function(u)
    if u == "player" or u == "raid1" then return "Tester" end
    if u == "raid2" then return "Officer" end
  end
  _G.GetNormalizedRealmName = function() return "Area52" end
  _G.UnitClass = function() return "Priest", "PRIEST", 5 end
  _G.GetSpecialization = function() return 1 end
  _G.GetSpecializationInfo = function() return 256, nil, nil, nil, "HEALER" end
  _G.IsInRaid = function() return true end
  _G.IsInGroup = function() return true end
  _G.GetNumGroupMembers = function() return 2 end
  _G.GetRaidRosterInfo = function(i) return i == 1 and "Tester" or "Officer", 2, 1, 80, "Priest", "PRIEST", nil, true end
  _G.UnitIsGroupLeader = function(u) return u == "player" or u == "raid1" end
  _G.UnitIsGroupAssistant = function(u) return u == "raid2" end
  _G.InCombatLockdown = function() return g.inEncounter == true end
  _G.IsEncounterInProgress = function() return g.inEncounter == true end
  _G.C_InstanceEncounter, _G.C_SpecializationInfo = nil, nil
  if opts.newNames then
    _G.C_InstanceEncounter = { IsEncounterInProgress = _G.IsEncounterInProgress }
    _G.C_SpecializationInfo = { GetSpecialization = _G.GetSpecialization, GetSpecializationInfo = _G.GetSpecializationInfo }
    _G.IsEncounterInProgress, _G.GetSpecialization, _G.GetSpecializationInfo = nil, nil, nil
  end
  _G.IsInInstance = function() return true, "raid" end
  _G.GetInstanceInfo = function() return "Raid", "raid", 16 end
  _G.C_Spell = { GetSpellName = function(id) return "Spell" .. id end, GetSpellTexture = function(id) return id end }
  _G.C_VoiceChat = {
    SpeakText = function(_, text)
      g.spoken[#g.spoken + 1] = { at = g.now, text = text }
      local id = #g.spoken
      later(0.05, function() g.fire("VOICE_CHAT_TTS_PLAYBACK_STARTED", id) end)
      later(0.5, function() g.fire("VOICE_CHAT_TTS_PLAYBACK_FINISHED", id) end)
    end,
    StopSpeakingText = nothing,
  }
  _G.PlaySound = function() return true, 1 end
  _G.PlaySoundFile = _G.PlaySound
  _G.C_ChatInfo = {
    RegisterAddonMessagePrefix = nothing,
    InChatMessagingLockdown = function() return false end,
    SendAddonMessage = function(...) return g.send and g.send(...) or 0 end,
  }
  _G.UISpecialFrames, _G.SlashCmdList, _G.date = {}, {}, os.date
  _G.CreateColor = function(r, gr, b, a) return { r = r, g = gr, b = b, a = a } end
  _G.issecretvalue, _G.DBM, _G.BigWigsLoader, _G.RoomForty = nil, nil, nil, nil
  local callbacks = {}
  if opts.bigwigs then
    _G.BigWigsLoader = { RegisterMessage = function(_, name, f) callbacks[name] = f end }
    g.stage = function(n) callbacks.BigWigs_SetStage("BigWigs_SetStage", {}, n) end
    g.bigWigsPull = function(sec) callbacks.BigWigs_StartPull("BigWigs_StartPull", {}, sec, "x") end
  end
  _G.RoomFortyDB = opts.db
  _G.RoomForty_Data = {
    week = opts.week or "2026-12-22", plans = opts.plans or {},
    bossTimelines = { ["3429-16"] = opts.timeline, ["3010-15"] = opts.timeline },
    timerLengths = opts.timerLengths,
  }

  function g.fire(ev, ...)
    for i = 1, #g.frames do
      local f = g.frames[i]
      if f._events[ev] and f._scripts.OnEvent then f._scripts.OnEvent(f, ev, ...) end
    end
  end
  function g.run(seconds)
    for _ = 1, math.floor(seconds / 0.02 + 0.5) do
      g.now = g.now + 0.02
      for i = #g.timers, 1, -1 do
        if g.timers[i].at <= g.now then table.remove(g.timers, i).fn() end
      end
      for i = 1, #g.frames do
        local f = g.frames[i]
        if f._shown and f._scripts.OnUpdate then f._scripts.OnUpdate(f, 0.02) end
      end
    end
  end
  function g.start()
    g.inEncounter, g.pull = true, g.now
    g.fire("ENCOUNTER_START", 3429, "Boss", 16, 20)
  end
  function g.finish()
    g.inEncounter = false
    g.fire("ENCOUNTER_END", 3429, "Boss", 16, 20, 0)
  end
  --- "P2@70 P3@180": what was said, in whole seconds from the pull.
  function g.said()
    local out = {}
    for i, s in ipairs(g.spoken) do out[i] = s.text .. "@" .. math.floor(s.at - g.pull + 0.5) end
    return table.concat(out, " ")
  end

  local ok, err = pcall(function()
    for _, addon in ipairs({ "RoomForty", "RoomForty_Reminders", opts.timers and "RoomForty_Timers" or nil }) do
      for line in io.lines("assets/addon/" .. addon .. "/" .. addon .. ".toc") do
        local file = string.match(line, "^([%w_]+%.lua)%s*$")
        if file then loadAddonFile("assets/addon/" .. addon .. "/" .. file) end
      end
      g.fire("ADDON_LOADED", addon)
    end
    g.fire("PLAYER_LOGIN")
    g.fire("PLAYER_ENTERING_WORLD", opts.login == true, opts.login ~= true)
    g.RF, g.Rem = _G.RoomForty, _G.RoomForty.GetModule("Reminders")
    g.bus, g.rt = g.RF.EncounterBus.GetState(), g.Rem.Engine.GetRuntime()
    fn(g)
  end)
  local after = {}
  for k in pairs(_G) do after[#after + 1] = k end
  for i = 1, #after do _G[after[i]] = before[after[i]] end
  for k, v in pairs(before) do _G[k] = v end
  if not ok then error(err, 0) end
end

--- A /reload in the middle of a pull: the same game, 5 s later, from what was saved.

local function fightPlan(cds, extra)
  local plan = {
    planId = "p", encounterId = 3429, difficultyId = 16, week = "2026-12-22", planRev = 1797400000000000,
    rows = { r1 = { name = "Tester", realm = "Area 52", key = "tester-area52", class = "PRIEST", spec = "256" } },
    cds = {}, notes = {},
  }
  for id, cd in pairs(cds) do
    plan.cds[id] = { row = "r1", spellId = 1, countdown = 0, note = id, t = cd[1], ph = cd[2], pt = cd[3], timer = cd[2] and "phase" or "pull" }
  end
  for k, v in pairs(extra or {}) do plan[k] = v end
  return plan
end
t.fight, t.fightPlan, t.FIGHT_EPOCH = fightGame, fightPlan, FIGHT_EPOCH

return t
