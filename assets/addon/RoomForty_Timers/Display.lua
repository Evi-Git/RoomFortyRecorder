-- [RoomForty_Timers] Our own boss bars and big text, drawn from the Engine's list.
--
-- Two frames per row: the outer one carries Blizzard's "don't show this one" (its
-- alpha, which we may not read), the inner one our own fading and dimming.
-- The per-frame path creates nothing; text is built only when the number changes.

local RF = _G.RoomForty
local Timers = RF.Timers
local Display = {}
Timers.Display = Display

-- Lines for big text. One that Blizzard hides still takes its place, so there is
-- room for more than the three you would normally see.
local BIG_LINES = 6
local ROLE_SLOTS = 4
local FADE_CAST, FADE_CANCEL = 0.4, 0.08
local PULL_ICON = "Interface\\Icons\\Ability_Warrior_BattleShout"

Display.ANCHORS = {
  timersBars = {
    label = "Boss bars", name = "RoomFortyTimersBarsAnchor", width = 260, height = 22, savePoint = "TOPLEFT",
    default = { point = "TOPLEFT", relPoint = "CENTER", x = 390, y = -40 },
  },
  timersBig = {
    label = "Boss big text", name = "RoomFortyTimersBigAnchor", width = 360, height = 32, savePoint = "TOP",
    default = { point = "TOP", relPoint = "CENTER", x = 0, y = 264 },
  },
  timersWarnings = {
    label = "Boss warnings", name = "RoomFortyTimersWarningsAnchor", width = 420, height = 30, savePoint = "TOP",
    default = { point = "TOP", relPoint = "CENTER", x = 0, y = -150 },
  },
}
local ORDER = { "timersBars", "timersBig", "timersWarnings" }

local anchors = {}
local bars, lines = {}, {} -- pools
local barOf, lineOf = {}, {} -- rec -> widget
local taken = {} -- bar slot -> true, rebuilt every frame
-- Answers kept per timer so the frame path asks once. `TIMERS_UPDATED` forgets them.
local barWanted = setmetatable({}, { __mode = "k" })
local bigWanted = setmetatable({}, { __mode = "k" })
local style = { rev = 0 }
local driver = nil
local bossMod = false
local frameNo = 0

local function setting(key)
  return RF.Profile.Get(key)
end

local function previewing()
  return RF.Preview ~= nil and RF.Preview.IsActive()
end

local function refreshStyle()
  local profileRev = RF.Profile.GetRevision()
  if style.profileRev == profileRev then return style end
  style.profileRev = profileRev
  style.rev = style.rev + 1
  style.barW = tonumber(setting("timers.barWidth")) or 260
  style.barH = tonumber(setting("timers.barHeight")) or 22
  style.gap = tonumber(setting("timers.barSpacing")) or 4
  style.font = tonumber(setting("timers.barFontSize")) or 12
  style.up = setting("timers.barGrowth") ~= "DOWN"
  style.max = tonumber(setting("timers.maxBars")) or 8
  style.tenths = tonumber(setting("timers.decimalsThreshold")) or 3
  style.roles = setting("timers.roleIcons") ~= false
  style.big = setting("timers.big") ~= false
  style.bigFont = tonumber(setting("timers.bigFontSize")) or 26
  style.warnings = setting("timers.warnings") ~= false
  style.warnFont = tonumber(setting("timers.warningFontSize")) or 24
  style.barTex = RF.Theme.GetBarTexture()
  return style
end
Display.Style = refreshStyle

function Display.EnsureAnchors()
  if anchors.timersBars or not RF.IsWoW then return end
  for i = 1, #ORDER do
    local key = ORDER[i]
    local def = Display.ANCHORS[key]
    local f = CreateFrame("Frame", def.name, UIParent)
    f:SetSize(def.width, def.height)
    f:SetFrameStrata("MEDIUM")
    anchors[key] = f
    RF.Mover.RegisterAnchor(key, f, {
      savePoint = def.savePoint, point = def.default.point,
      relPoint = def.default.relPoint, x = def.default.x, y = def.default.y,
    })
  end
end

function Display.Anchor(key)
  Display.EnsureAnchors()
  return anchors[key]
end

-- ---- One bar -----------------------------------------------------------------

local function newBar(parent)
  local row = CreateFrame("Frame", nil, parent)
  row:SetFrameStrata("MEDIUM")
  row.body = CreateFrame("Frame", nil, row, "BackdropTemplate")
  row.body:SetAllPoints(row)
  row.iconFrame = CreateFrame("Frame", nil, row.body, "BackdropTemplate")
  row.iconTex = row.iconFrame:CreateTexture(nil, "ARTWORK")
  row.iconTex:SetPoint("TOPLEFT", 1, -1)
  row.iconTex:SetPoint("BOTTOMRIGHT", -1, 1)
  row.bar = CreateFrame("StatusBar", nil, row.body)
  row.bar:SetMinMaxValues(0, 1)
  -- Above the bar and the icon, so the bar's own fading never dims the words.
  row.overlay = CreateFrame("Frame", nil, row.body)
  row.overlay:SetAllPoints(row.body)
  row.overlay:SetFrameLevel(row.bar:GetFrameLevel() + 2)
  row.name = row.overlay:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  row.time = row.overlay:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  row.role, row.other = {}, {}
  for i = 1, ROLE_SLOTS do
    local t = row.overlay:CreateTexture(nil, "OVERLAY")
    t:Hide()
    local set = i <= ROLE_SLOTS / 2 and row.role or row.other
    set[#set + 1] = t
  end
  return row
end

local function styleBar(row, st)
  local w, h = st.barW, st.barH
  row:SetSize(w, h)
  RF.Theme.ApplyBackdrop(row.body, "barBg", "borderHairline")
  row.iconFrame:ClearAllPoints()
  row.iconFrame:SetPoint("LEFT", row.body, "LEFT", 0, 0)
  row.iconFrame:SetSize(h, h)
  RF.Theme.ApplyBackdrop(row.iconFrame, "bgShell", "borderOuter")
  RF.Theme.ApplyIconCrop(row.iconTex)
  row.bar:ClearAllPoints()
  row.bar:SetPoint("TOPLEFT", row.iconFrame, "TOPRIGHT", 1, -1)
  row.bar:SetPoint("BOTTOMRIGHT", row.body, "BOTTOMRIGHT", -1, 1)
  row.bar:SetStatusBarTexture(st.barTex)

  local timeWidth, size = st.font * 4, math.max(8, h - 8)
  row.time:ClearAllPoints()
  row.time:SetPoint("RIGHT", row.bar, "RIGHT", -5, 0)
  row.time:SetWidth(timeWidth)
  row.time:SetJustifyH("RIGHT")
  RF.Theme.StyleFontString(row.time, st.font, "accentText", "hud")
  local right = timeWidth + 8
  for i = 1, ROLE_SLOTS do
    local t = i <= ROLE_SLOTS / 2 and row.role[i] or row.other[i - ROLE_SLOTS / 2]
    t:SetSize(size, size)
    t:ClearAllPoints()
    t:SetPoint("RIGHT", row.bar, "RIGHT", -(timeWidth + 8 + (i - 1) * (size + 1)), 0)
  end
  if st.roles then right = right + ROLE_SLOTS * (size + 1) end
  -- A fixed box, never a measured one: the name may be hidden from us.
  row.name:ClearAllPoints()
  row.name:SetPoint("LEFT", row.bar, "LEFT", 6, 0)
  row.name:SetPoint("RIGHT", row.bar, "RIGHT", -right, 0)
  row.name:SetJustifyH("LEFT")
  row.name:SetWordWrap(false)
  RF.Theme.StyleFontString(row.name, st.font, "textPrimary", "hud")
end

local function place(widget, anchor, slot, step, up)
  widget:ClearAllPoints()
  if up then
    widget:SetPoint("BOTTOM", anchor, "BOTTOM", 0, (slot - 1) * step)
  else
    widget:SetPoint("TOP", anchor, "TOP", 0, -(slot - 1) * step)
  end
end

-- How the state looks: estimates dim, paused held, queued full (and pulsing).
local function stateLook(row, estimate, paused)
  row.bar:SetAlpha(paused and 0.25 or estimate and 0.3 or 0.6)
  row.name:SetAlpha(estimate and 0.7 or 1)
  local c = RF.Theme.GetColor(paused and "statusAmber" or "accentText")
  row.time:SetTextColor(c[1], c[2], c[3], 1)
end

local function putIcon(texture, rec)
  if rec.kind == "pull" then
    texture:SetTexture(PULL_ICON)
  elseif not rec.id and rec.ability then
    texture:SetTexture(RF.Theme.ResolveReminderIcon(rec.ability))
  else
    Timers.Sealed.PutIcon(texture, rec)
  end
end

local function fillBar(row, rec, st)
  Timers.Sealed.PutName(row.name, rec)
  putIcon(row.iconTex, rec)
  Timers.Sealed.PutColor(row.bar, rec)
  Timers.Sealed.PutShown(row, rec, "bar")
  if st.roles then
    Timers.Sealed.PutRole(row.role, row.other, rec)
  else
    for i = 1, ROLE_SLOTS / 2 do
      row.role[i]:Hide()
      row.other[i]:Hide()
    end
  end
  row.queued = rec.state == "queued"
  row.animated = false
  if row.queued then
    row.bar:SetMinMaxValues(0, 1)
    row.bar:SetValue(1)
  else
    row.animated = Timers.Sealed.PutBar(row.bar, rec) == true
    row.value = nil
  end
  stateLook(row, rec.kind == "estimate", rec.state == "paused")
end

-- The number to show, as something cheap to compare. -1 is "now".
local function timeKey(rec, tenths)
  local left = rec.remaining
  if rec.state == "queued" or left <= 0 then return -1 end
  if left < tenths then return 100000 + math.floor(left * 10) end
  return math.ceil(left)
end

local function timeText(key, estimate)
  local text
  if key == -1 then
    return "now"
  elseif key >= 100000 then
    text = string.format("%.1f", (key - 100000) / 10)
  elseif key >= 60 then
    text = string.format("%d:%02d", math.floor(key / 60), key % 60)
  else
    text = string.format("%d", key)
  end
  return estimate and ("~" .. text) or text
end

local function putTime(widget, rec, st)
  local key = timeKey(rec, st.tenths)
  if widget.key ~= key then
    widget.key = key
    widget.time:SetText(timeText(key, rec.kind == "estimate"))
  end
end

-- ---- Which timers ------------------------------------------------------------

local function choice(rec)
  local state = RF.EncounterBus.GetState()
  return Timers.Choices.Get(state.encounterId, rec.ability)
end

local function wantsBar(rec)
  local want = barWanted[rec]
  if want == nil then
    if rec.kind == "pull" then
      want = not bossMod -- BigWigs and DBM draw their own
    else
      want = not rec.ability or choice(rec).bar ~= false
    end
    barWanted[rec] = want
  end
  return want
end

local function askBig(rec)
  if rec.kind == "pull" then return false end
  if rec.kind == "test" then return rec.id ~= nil or rec.big == true end
  -- With a boss mod nothing is set at Blizzard, so only what you picked and we can name.
  if bossMod then return rec.ability ~= nil and choice(rec).emphasize == true end
  -- Blizzard's own carry the answer in their color (Native, Sealed.PutShown).
  if rec.id then return true end
  if not rec.ability then return false end
  local emphasize = choice(rec).emphasize
  if emphasize ~= nil then return emphasize end
  return not (Timers.Native and Timers.Native.IsMild(rec.ability))
end

local function wantsBig(rec)
  local want = bigWanted[rec]
  if want == nil then
    want = askBig(rec)
    bigWanted[rec] = want
  end
  return want
end

-- ---- Pools -------------------------------------------------------------------

local function free(pool, make, parent)
  for i = 1, #pool do
    local w = pool[i]
    if not w.rec and not w.leaving then return w end
  end
  local w = make(parent)
  pool[#pool + 1] = w
  return w
end

local function release(widget, map)
  if widget.rec then map[widget.rec] = nil end
  widget.rec, widget.leaving, widget.slot = nil, nil, nil
  widget:Hide()
end

local function releaseAll(pool, map)
  for i = 1, #pool do release(pool[i], map) end
end

local function assign(widget, map, rec)
  widget.rec, widget.stale, widget.key, widget.value, widget.slot = rec, true, nil, nil, nil
  widget.body:SetAlpha(1)
  map[rec] = widget
end

local function renderBars(list, st, elapsed, pulse)
  local anchor = anchors.timersBars
  local step = st.barH + st.gap
  for i = 1, #taken do taken[i] = false end
  for i = 1, #bars do
    local row = bars[i]
    if row.leaving then
      row.leaving = row.leaving - elapsed
      if row.leaving <= 0 then
        release(row, barOf)
      else
        row.body:SetAlpha(row.leaving / row.fade)
        taken[row.slot] = true
      end
    end
  end
  local count, slot = 0, 1
  for i = 1, #list do
    local rec = list[i]
    if count < st.max and wantsBar(rec) then
      count = count + 1
      while taken[slot] do slot = slot + 1 end
      local row = barOf[rec]
      if not row then
        row = free(bars, newBar, anchor)
        assign(row, barOf, rec)
      end
      if row.rev ~= st.rev then
        row.rev, row.stale, row.slot, row.key = st.rev, true, nil, nil
        styleBar(row, st)
      end
      if row.slot ~= slot then
        row.slot = slot
        place(row, anchor, slot, step, st.up)
      end
      taken[slot] = true
      if row.stale then
        row.stale = false
        row.key = nil
        fillBar(row, rec, st)
      end
      putTime(row, rec, st)
      if row.queued then
        row.bar:SetAlpha(0.35 + 0.45 * pulse)
      elseif not row.animated and row.value ~= rec.remaining then
        row.value = rec.remaining
        row.bar:SetValue(rec.remaining)
      end
      row.frameNo = frameNo
      row:Show()
    end
  end
  -- Pushed past the cap, or no longer wanted.
  for i = 1, #bars do
    local row = bars[i]
    if row.rec and not row.leaving and row.frameNo ~= frameNo then release(row, barOf) end
  end
end

-- ---- Big text ----------------------------------------------------------------

local function newLine(parent)
  local line = CreateFrame("Frame", nil, parent)
  line:SetFrameStrata("HIGH")
  line.body = CreateFrame("Frame", nil, line)
  line.body:SetAllPoints(line)
  line.name = line.body:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  line.name:SetPoint("CENTER", line.body, "CENTER", 0, 0)
  line.name:SetWordWrap(false)
  line.iconTex = line.body:CreateTexture(nil, "ARTWORK")
  line.iconTex:SetPoint("RIGHT", line.name, "LEFT", -8, 0)
  line.time = line.body:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  line.time:SetPoint("LEFT", line.name, "RIGHT", 10, 0)
  return line
end

local function styleLine(line, st)
  line:SetSize(Display.ANCHORS.timersBig.width, st.bigFont + 6)
  line.iconTex:SetSize(st.bigFont + 2, st.bigFont + 2)
  RF.Theme.ApplyIconCrop(line.iconTex)
  RF.Theme.StyleFontString(line.name, st.bigFont, "textPrimary", "hud")
  RF.Theme.StyleFontString(line.time, st.bigFont, "statusAmber", "hud")
end

local function renderBig(list, st)
  local anchor = anchors.timersBig
  local count = 0
  for i = 1, #list do
    local rec = list[i]
    if st.big and count < BIG_LINES and rec.soon and wantsBig(rec) then
      count = count + 1
      local line = lineOf[rec]
      if not line then
        line = free(lines, newLine, anchor)
        assign(line, lineOf, rec)
      end
      if line.rev ~= st.rev then
        line.rev, line.stale, line.slot, line.key = st.rev, true, nil, nil
        styleLine(line, st)
      end
      if line.slot ~= count then
        line.slot = count
        place(line, anchor, count, st.bigFont + 6, true)
      end
      if line.stale then
        line.stale = false
        line.key = nil
        Timers.Sealed.PutName(line.name, rec)
        putIcon(line.iconTex, rec)
        Timers.Sealed.PutShown(line, rec, "big")
      end
      putTime(line, rec, st)
      line.frameNo = frameNo
      line:Show()
    end
  end
  for i = 1, #lines do
    local line = lines[i]
    if line.rec and line.frameNo ~= frameNo then release(line, lineOf) end
  end
end

-- ---- The frame path ----------------------------------------------------------

local function anyLeaving()
  for i = 1, #bars do
    if bars[i].leaving then return true end
  end
  return false
end

function Display.Update(elapsed)
  if not anchors.timersBars then return end
  local now = RF.Now()
  local warnings = Timers.Warnings and Timers.Warnings.Update(now)
  local list = Timers.Engine.List()
  if previewing() then
    releaseAll(bars, barOf)
    releaseAll(lines, lineOf)
  else
    local st = refreshStyle()
    frameNo = frameNo + 1
    local beat = (now * 1.5) % 1
    renderBars(list, st, elapsed or 0, beat < 0.5 and beat * 2 or 2 - beat * 2)
    renderBig(list, st)
  end
  if driver and #list == 0 and not warnings and not anyLeaving() then driver:Hide() end
end

function Display.Wake()
  if not RF.IsWoW then return end
  Display.EnsureAnchors()
  if not driver then
    driver = CreateFrame("Frame")
    driver:Hide()
    driver:SetScript("OnUpdate", function(_, elapsed) Display.Update(elapsed) end)
  end
  driver:Show()
end

--- Settings changed or the switch moved: draw again, or clear everything.
function Display.Refresh()
  Display.EnsureAnchors()
  bossMod = Timers.HasBossMod()
  style.profileRev = nil
  for rec in pairs(barWanted) do barWanted[rec] = nil end
  for rec in pairs(bigWanted) do bigWanted[rec] = nil end
  local testing = Timers.Test and Timers.Test.IsRunning()
  local off = not Timers.IsOn() and not testing
  if off then
    releaseAll(bars, barOf)
    releaseAll(lines, lineOf)
  end
  if Timers.Warnings and (off or not Display.Style().warnings) then Timers.Warnings.Clear() end
  if #Timers.Engine.List() > 0 then Display.Wake() end
end

function Display.Shown()
  return bars, lines
end

function Display.ResetForTests()
  releaseAll(bars, barOf)
  releaseAll(lines, lineOf)
  bossMod = false
  style.profileRev = nil
  if driver then driver:Hide() end
end

RF.RegisterCallback("TIMERS_STARTED", Display, function()
  bossMod = Timers.HasBossMod()
  Display.Wake()
end)
RF.RegisterCallback("TIMERS_UPDATED", Display, function(_, rec)
  barWanted[rec], bigWanted[rec] = nil, nil
  if barOf[rec] then barOf[rec].stale = true end
  if lineOf[rec] then lineOf[rec].stale = true end
end)
RF.RegisterCallback("TIMERS_ENDED", Display, function(_, rec, reason)
  if lineOf[rec] then release(lineOf[rec], lineOf) end
  local row = barOf[rec]
  if not row then return end
  if reason == "cleared" then
    release(row, barOf)
  else
    -- Fades where it stands; the timer itself is gone.
    barOf[rec], row.rec = nil, nil
    row.fade = reason == "cast" and FADE_CAST or FADE_CANCEL
    row.leaving = row.fade
    Display.Wake()
  end
end)
RF.RegisterCallback("CORE_READY", Display, Display.Refresh)
RF.RegisterCallback("PROFILE_CHANGED", Display, Display.Refresh)
RF.RegisterCallback("SETTING_CHANGED", Display, function(_, key)
  key = tostring(key or "")
  if string.sub(key, 1, 7) == "timers." or string.sub(key, 1, 15) == "modules.Timers."
    or string.sub(key, 1, 5) == "core." then
    Display.Refresh()
  end
end)
RF.RegisterCallback("PREVIEW_EXITED", Display, function()
  if #Timers.Engine.List() > 0 then Display.Wake() end
end)

-- ---- Preview -----------------------------------------------------------------

local SAMPLE_BARS = {
  { name = "Raid damage", icon = "Interface\\Icons\\Spell_Fire_SelfDestruct", left = 4 },
  { name = "Soak", icon = "Interface\\Icons\\Spell_Shadow_ShadowBolt", left = 12 },
  { name = "Adds", icon = "Interface\\Icons\\Ability_Creature_Cursed_02", left = 27 },
}

if RF.IsWoW and RF.Preview then
  local barsDef, bigDef = Display.ANCHORS.timersBars, Display.ANCHORS.timersBig
  RF.Preview.RegisterGroup({
    id = "timerBars", anchorKey = "timersBars", label = barsDef.label, page = "timers", needs = { "modules.Timers.enabled" },
    width = barsDef.width, height = barsDef.height, savePoint = barsDef.savePoint, default = barsDef.default,
    rows = {
      { kind = "slider", key = "timers.barWidth", label = "Bar width", min = 160, max = 420, step = 4 },
      { kind = "slider", key = "timers.barHeight", label = "Bar height", min = 16, max = 40, step = 2 },
      { kind = "slider", key = "timers.barSpacing", label = "Space between", min = 0, max = 16, step = 2 },
      { kind = "slider", key = "timers.barFontSize", label = "Text size", min = 9, max = 22, step = 1 },
      { kind = "dropdown", key = "timers.barGrowth", label = "Order", options = { { "UP", "Soonest at the bottom" }, { "DOWN", "Soonest at the top" } } },
    },
    build = function(stage, samples)
      for i = 1, #SAMPLE_BARS do samples[i] = newBar(stage) end
    end,
    layout = function(stage, samples)
      local st = refreshStyle()
      stage:SetSize(st.barW, st.barH)
      for i = 1, #samples do
        local row, sample = samples[i], SAMPLE_BARS[i]
        styleBar(row, st)
        row:SetFrameStrata("DIALOG")
        place(row, stage, i, st.barH + st.gap, st.up)
        row.name:SetText(sample.name)
        row.iconTex:SetTexture(sample.icon)
        row.time:SetText(timeText(sample.left, false))
        local c = RF.Theme.GetColor("accentCyan")
        row.bar:SetStatusBarColor(c[1], c[2], c[3])
        row.bar:SetMinMaxValues(0, 30)
        row.bar:SetValue(sample.left)
        stateLook(row, false, false)
      end
      return RF.Preview.StackRect(stage, #samples, st.barW, st.barH, st.gap, st.up and "UP" or "DOWN")
    end,
  })
  RF.Preview.RegisterGroup({
    id = "timerBig", anchorKey = "timersBig", label = bigDef.label, page = "timers", needs = { "modules.Timers.enabled", "timers.big" },
    width = bigDef.width, height = bigDef.height, savePoint = bigDef.savePoint, default = bigDef.default,
    rows = {
      { kind = "slider", key = "timers.bigFontSize", label = "Text size", min = 16, max = 48, step = 2 },
      { kind = "toggle", key = "timers.big", label = "Show big text" },
    },
    build = function(stage, samples)
      samples[1] = newLine(stage)
    end,
    layout = function(stage, samples)
      local st = refreshStyle()
      local line = samples[1]
      styleLine(line, st)
      line:SetFrameStrata("DIALOG")
      place(line, stage, 1, st.bigFont + 6, true)
      line.name:SetText(SAMPLE_BARS[1].name)
      line.iconTex:SetTexture(SAMPLE_BARS[1].icon)
      line.time:SetText(timeText(SAMPLE_BARS[1].left, false))
      return 0, line:GetHeight() - stage:GetHeight(), stage:GetWidth(), line:GetHeight()
    end,
  })
end
