-- [RoomForty_Reminders] `/tk timeline` (Wave 6.1b): the window. What changes
-- anything is in TimelineEdit.lua.
--
-- It picks a plan the way the engine does but never loads a boss into the engine:
-- browsing must not change what the next ready check sends to the raid. Nothing is
-- built before the first open, and it never opens in combat.

local RF = _G.RoomForty
local Reminders = RF.GetModule("Reminders") or RF.RegisterModule("Reminders", {})
local Window = {}
Reminders.TimelineWindow = Window

local Canvas = Reminders.TimelineCanvas
local Edit = Reminders.TimelineEdit

local WIDTH, HEIGHT = 1160, 660
local HEADER_H, TOOLBAR_H, FOOTER_H = 38, 36, 36
local BODY_W, BODY_H = WIDTH - 4, HEIGHT - HEADER_H - 4
local VIEW_H = BODY_H - TOOLBAR_H - Canvas.RULER_H - FOOTER_H
local ZOOM_STEP = 1.25
local SCROLL_STEP = Canvas.ROW_H * 2
local DIFFICULTIES = { { 17, "LFR" }, { 14, "Normal" }, { 15, "Heroic" }, { 16, "Mythic" } }
local SOURCES = {
  data = "Synced plan", livePush = "Pushed by an officer", paste = "Pasted note",
  practice = "Made up, to try things out: your changes here are gone after /reload",
}
-- No smaller: the toolbar and the reminder editor have to fit.
local MIN_W, MIN_H = 1066, 500
local GRIP = 16
Window.VIEW_H = VIEW_H -- at the usual size

-- Kept while the window is closed, so it opens where it was.
local state = {
  encounterId = nil, difficultyId = 16, view = nil, scrollY = 0,
  collapsed = { others = true }, showHidden = false,
}
local ui = nil
local journal = nil

function Window.FitScale(screenWidth, screenHeight)
  return math.min(1, screenWidth * 0.96 / WIDTH, screenHeight * 0.94 / HEIGHT)
end

--- The largest size that fits the screen at `scale`.
function Window.MaxSize(screenWidth, screenHeight, scale)
  return math.max(WIDTH, math.floor(screenWidth * 0.98 / scale)), math.max(HEIGHT, math.floor(screenHeight * 0.96 / scale))
end

-- The practice fight, when this session has loaded its file (new ones need a restart).
local function practice()
  return Reminders.TimelinePractice
end

local function isPractice(encounterId)
  return practice() ~= nil and practice().Is(encounterId)
end

function Window.GetState()
  return state, ui
end

function Window.IsOpen()
  return ui ~= nil and ui.frame:IsShown()
end

-- ---- Bosses -----------------------------------------------------------------

local function walkJournal(out)
  for i = 1, 30 do
    local instanceId = EJ_GetInstanceByIndex(i, true) -- raids
    if not instanceId then
      break
    end
    for j = 1, 40 do
      -- The 7th return is the id ENCOUNTER_START uses.
      local name, _, _, _, _, _, encounterId = EJ_GetEncounterInfoByIndex(j, instanceId)
      if not name then
        break
      end
      if type(encounterId) == "number" and encounterId > 0 and not RF.IsSecret(name) and not out.names[encounterId] then
        out.names[encounterId] = name
        out.order[#out.order + 1] = encounterId
      end
    end
  end
end

-- The latest tier's raid bosses from the Encounter Journal, without showing it.
-- Reading a tier means selecting it, so the selection is put back.
local function readJournal()
  if journal then
    return journal
  end
  journal = { order = {}, names = {} }
  local open = _G.EncounterJournal and _G.EncounterJournal:IsShown()
  if not open and EJ_GetNumTiers and EJ_GetCurrentTier and EJ_SelectTier and EJ_GetInstanceByIndex
    and EJ_GetEncounterInfoByIndex then
    pcall(function()
      local before, latest = EJ_GetCurrentTier(), EJ_GetNumTiers()
      -- Only when the selection can be put back.
      if type(before) ~= "number" or before < 1 or type(latest) ~= "number" or latest < 1 then
        return
      end
      if before ~= latest then
        EJ_SelectTier(latest)
      end
      pcall(walkJournal, journal)
      if before ~= latest then
        EJ_SelectTier(before)
      end
    end)
  end
  return journal
end

-- A name a plan carries (a pasted note block may), ignoring the parser's placeholders.
local function planName(encounterId)
  local data = RF.GetData()
  local db = RF.Profile and RF.Profile.GetDB()
  local sets = { data and data.plans, db and db.livePush }
  for s = 1, 2 do
    for _, plan in pairs(type(sets[s]) == "table" and sets[s] or {}) do
      if type(plan) == "table" and tonumber(plan.encounterId) == encounterId then
        local name = plan.bossName or plan.name
        if type(name) == "string" and not RF.IsSecret(name) and name ~= "" and name ~= "Pasted Note"
          and not string.match(name, "^Encounter %d+$") then
          return name
        end
      end
    end
  end
  return nil
end

function Window.BossName(encounterId)
  if isPractice(encounterId) then
    return practice().NAME
  end
  return planName(encounterId) or readJournal().names[encounterId] or ("Boss " .. encounterId)
end

--- Every boss to pick from: planned ones, then ones with only your own lines, then
--- the rest of the current tier. Each has `planned` and `own` sets of difficulties.
function Window.Bosses()
  local list, byId = {}, {}
  local function entry(encounterId)
    local boss = byId[encounterId]
    if not boss then
      boss = { encounterId = encounterId, planned = {}, own = {} }
      byId[encounterId] = boss
      list[#list + 1] = boss
    end
    return boss
  end
  local available = Reminders.Engine.ListAvailableBosses()
  for i = 1, #available do
    local b = available[i]
    entry(b.encounterId)[b.ownLinesOnly and "own" or "planned"][b.difficultyId] = true
  end
  local order = readJournal().order
  for i = 1, #order do
    entry(order[i])
  end
  return list
end

-- The boss the engine has loaded, else the first in the list.
local function defaultBoss()
  local runtime = Reminders.Engine.GetRuntime()
  local encounterId = tonumber(runtime.encounterId)
  if encounterId and encounterId > 0 and not runtime.testMode then
    return encounterId, tonumber(runtime.difficultyId)
  end
  local first = Window.Bosses()[1]
  return first and first.encounterId
end

local function known(difficultyId)
  return difficultyId == 14 or difficultyId == 15 or difficultyId == 16 or difficultyId == 17
end

-- For a newly picked boss: the current one if it has something there, else the
-- hardest with a plan, then with your own lines.
local function pickDifficulty(encounterId)
  local current = state.difficultyId
  local bosses = Window.Bosses()
  for i = 1, #bosses do
    local b = bosses[i]
    if b.encounterId == encounterId and not (b.planned[current] or b.own[current]) then
      for _, set in ipairs({ b.planned, b.own }) do
        for _, difficultyId in ipairs({ 16, 15, 14, 17 }) do
          if set[difficultyId] then
            return difficultyId
          end
        end
      end
    end
  end
  return current
end

-- A real boss id, or nil: `BossKey(0, 16)` is where an untagged paste is kept.
local function bossId(value)
  local id = tonumber(value)
  return id and id > 0 and id or nil
end

local function choose(encounterId, difficultyId)
  if not known(difficultyId) then
    difficultyId = encounterId == state.encounterId and state.difficultyId or pickDifficulty(encounterId)
  end
  if encounterId ~= state.encounterId or difficultyId ~= state.difficultyId then
    if ui then
      Edit.BossChanging()
    end
    state.encounterId, state.difficultyId = encounterId, difficultyId
    state.view, state.scrollY = nil, 0
  end
end

-- ---- Drawing ----------------------------------------------------------------

local function relayout()
  ui.layout = Canvas.Layout(ui.model, {
    pps = state.view.pps,
    collapsed = state.collapsed,
    showHidden = state.showHidden,
    playerName = ui.identity.name,
    playerClass = ui.identity.classToken,
    playerKey = ui.identity.key,
  })
  ui.stale, ui.hit = false, false -- whatever the pointer was on is gone
end

local function draw()
  local view = state.view
  ui.dirty = false
  if ui.stale or ui.layout.pps ~= view.pps then
    relayout()
  end
  state.scrollY = math.max(0, math.min(state.scrollY, ui.layout.height - ui.viewH))
  local scene = { layout = ui.layout, model = ui.model, view = view, scrollY = state.scrollY, height = ui.viewH }
  Edit.Decorate(scene)
  ui.marks = ui.renderer.Draw(scene)
  ui.range:SetText(Canvas.FormatTime(view.from) .. " to " .. Canvas.FormatTime(view.from + view.width / view.pps))
  -- With nothing to show the message takes the middle, else the toolbar.
  local empty = #ui.layout.rows == 0
  ui.empty:SetText(empty and ui.message or "")
  ui.status:SetText(not empty and ui.message or "")
  Edit.Drawn()
end

local function flush()
  ui.scheduled = false
  if ui.dirty and Window.IsOpen() then
    draw()
  end
end

-- At most one draw per frame: the pointer's update does it while it runs.
local function redraw()
  ui.dirty = true
  if not ui.tracking and not ui.scheduled then
    ui.scheduled = true
    C_Timer.After(0, flush)
  end
end

-- A fitted view stays fitted, a zoomed one stays where it was.
local function keepView(old, model)
  local view = Reminders.TimelineModel.NewView({ width = ui.lanesW, minT = model.minT, maxT = model.maxT })
  if old and old.pps > old.width / (old.maxT - old.minT) + 1e-9 then
    view.from, view.pps = old.from, old.pps
    Reminders.TimelineModel.Pan(view, 0) -- back inside the new range
  end
  return view
end

local function refreshToolbar(bosses, source)
  local options, listed = {}, false
  for i = 1, #bosses do
    local b = bosses[i]
    local label = Window.BossName(b.encounterId)
    if not next(b.planned) then
      label = label .. (next(b.own) and " (your lines)" or " (no plan)")
    end
    options[#options + 1] = { b.encounterId, label }
    listed = listed or b.encounterId == state.encounterId
  end
  if state.encounterId and not listed and not isPractice(state.encounterId) then
    options[#options + 1] = { state.encounterId, Window.BossName(state.encounterId) }
  end
  if practice() then
    options[#options + 1] = { practice().ENCOUNTER_ID, practice().NAME }
  end
  ui.bossDrop:SetOptions(options)
  ui.bossDrop:SetValue(state.encounterId, true)
  ui.diffDrop:SetValue(state.difficultyId, true)
  ui.hiddenBtn:SetActiveState(state.showHidden)
  ui.frame.subtitleText:SetText(SOURCES[source] or "")
end

--- The shown boss as its plan and your edits have it now: the model, then the
--- plan, its source, the timeline and who you are.
function Window.BuildModel()
  local PlanMerge = Reminders.PlanMerge
  local encounterId, difficultyId = state.encounterId, state.difficultyId
  local plan, source, timeline
  local db = not encounterId and {} or nil -- no boss: nothing of yours to show or change
  if isPractice(encounterId) then
    plan, timeline, db = practice().Get(difficultyId)
    source = "practice"
  elseif encounterId then
    plan, source, timeline = PlanMerge.SelectActivePlan(encounterId, difficultyId)
  end
  local identity = RF.GetPlayerIdentity()
  local model = Reminders.TimelineModel.Build(plan, timeline, identity, {
    bossKey = encounterId and PlanMerge.BossKey(encounterId, difficultyId) or "none",
    db = db,
  })
  return model, plan, source, timeline, identity
end

--- Read the plan again and draw, keeping boss, zoom and scroll. Does nothing closed.
function Window.Rebuild()
  if not Window.IsOpen() then
    return
  end
  local model, plan, source, timeline, identity = Window.BuildModel()
  ui.identity, ui.model, ui.stale = identity, model, true
  state.view = keepView(state.view, model)
  ui.stateCode, ui.message = Canvas.State({
    data = source == "practice" and {} or RF.GetData(), boss = state.encounterId ~= nil, plan = plan, source = source,
    timeline = timeline, lines = #model.mine + #model.own,
  })
  refreshToolbar(Window.Bosses(), source)
  Edit.ModelChanged()
  draw()
end

-- Data, roster or spec changed. Deferred, so the other listeners have run.
local function refresh()
  if not Window.IsOpen() or ui.rebuildQueued then
    return
  end
  ui.rebuildQueued = true
  C_Timer.After(0, function()
    ui.rebuildQueued = false
    if Window.IsOpen() and not Edit.DataChanged() then
      Window.Rebuild()
    end
  end)
end

-- ---- Pointer ----------------------------------------------------------------

-- Where the pointer is over the canvas: x from the names' left, y from the top.
local function pointer()
  if type(GetCursorPosition) ~= "function" then
    return nil
  end
  local cx, cy = GetCursorPosition()
  local scale = ui.mouse:GetEffectiveScale()
  local left, top = ui.mouse:GetLeft(), ui.mouse:GetTop()
  if not (cx and left and top and scale and scale > 0) then
    return nil
  end
  return cx / scale - left, top - cy / scale
end

local function showTooltip(row, hit)
  if type(GameTooltip) ~= "table" then
    return
  end
  if not hit then
    if GameTooltip:IsOwned(ui.mouse) then
      GameTooltip:Hide()
    end
    return
  end
  local title, lines = Canvas.Describe(ui.model, row, hit)
  GameTooltip:SetOwner(ui.mouse, "ANCHOR_CURSOR")
  local head = RF.Theme.GetColor("textPrimary")
  GameTooltip:AddLine(title, head[1], head[2], head[3])
  for i = 1, #lines do
    local c = RF.Theme.GetColor(lines[i].color)
    GameTooltip:AddLine(lines[i].text, c[1], c[2], c[3], true)
  end
  GameTooltip:Show()
end

local function hover(x, y)
  local view = state.view
  local laneX = x and x - Canvas.NAMES_W
  local inside = ui.hovering and not Edit.IsDragging() and laneX and laneX >= 0 and laneX <= view.width and y >= 0 and y <= ui.viewH
  if inside then
    ui.cursor:ClearAllPoints()
    ui.cursor:SetPoint("TOPLEFT", ui.cursorHost, "TOPLEFT", laneX, 0)
    ui.cursor:Show()
    ui.cursorTag:ClearAllPoints()
    ui.cursorTag:SetPoint("TOPLEFT", ui.tagHost, "TOPLEFT", math.min(laneX, view.width - 52), -3)
    ui.cursorTag:Show()
    ui.cursorTime:SetText(Canvas.FormatTime(Reminders.TimelineModel.XToTime(view, laneX), true))
  else
    ui.cursor:Hide()
    ui.cursorTag:Hide()
    ui.cursorTime:SetText("")
  end
  local row, hit
  if inside and not ui.panX then
    row, hit = Canvas.HitTest(ui.layout, view.from * view.pps + laneX, y + state.scrollY)
  end
  if hit ~= ui.hit then
    ui.hit = hit
    showTooltip(row, hit)
  end
end

local function stopTracking()
  ui.tracking = false
  ui.mouse:SetScript("OnUpdate", nil)
  ui.cursor:Hide()
  ui.cursorTag:Hide()
  ui.cursorTime:SetText("")
  ui.hit = nil
  showTooltip(nil, nil)
  if ui.dirty then
    redraw()
  end
end

-- Runs only while the pointer is over the canvas or dragging it.
local function onUpdate(_, elapsed)
  local x, y = pointer()
  if ui.panX then
    if type(IsMouseButtonDown) == "function" and not IsMouseButtonDown("RightButton") then
      ui.panX = nil -- released where the frame didn't hear it
    elseif x and x ~= ui.panX then
      Reminders.TimelineModel.Pan(state.view, x - ui.panX)
      ui.panX, ui.dirty = x, true
    end
  end
  Edit.Update(x, y, elapsed)
  if ui.dirty then
    draw()
  end
  if not ui.hovering and not ui.panX and not Edit.IsHolding() then
    stopTracking()
  elseif x then
    hover(x, y)
  end
end

local function startTracking()
  ui.tracking = true
  ui.mouse:SetScript("OnUpdate", onUpdate)
end

local function zoomAt(x, factor)
  Reminders.TimelineModel.ZoomAt(state.view, x, factor)
  redraw()
end

local function onWheel(_, delta)
  local x = pointer()
  if (IsShiftKeyDown and IsShiftKeyDown()) or (x and x < Canvas.NAMES_W) then
    state.scrollY = state.scrollY - delta * SCROLL_STEP -- `draw` clamps it
    redraw()
  else
    zoomAt(x and x - Canvas.NAMES_W or state.view.width / 2, delta > 0 and ZOOM_STEP or 1 / ZOOM_STEP)
  end
end

local function onMouseDown(_, button)
  local x, y = pointer()
  if not x then
    return
  end
  if Edit.MouseDown(button, x, y) then
    startTracking()
  elseif button == "RightButton" then
    ui.panX = x
    startTracking()
  elseif button == "LeftButton" then
    local row = Canvas.HitTest(ui.layout, 0, y + state.scrollY)
    -- A section folds from anywhere on it, a raider from the name.
    local key = row and (row.kind == "section" and row.key or x < Canvas.NAMES_W and row.foldKey)
    if key then
      state.collapsed[key] = not state.collapsed[key]
      ui.stale = true
      redraw()
    end
  end
end

local function onMouseUp(_, button)
  Edit.MouseUp(button, pointer())
  if button == "RightButton" then
    ui.panX = nil
  end
end

-- ---- Frames -----------------------------------------------------------------

local function box(parent, x, y, w, h)
  local f = CreateFrame("Frame", nil, parent)
  f:SetSize(w, h)
  f:SetPoint("TOPLEFT", parent, "TOPLEFT", x, -y)
  return f
end

-- A frame that cuts off what is drawn outside it: draw on the first return.
local function clipped(parent, x, y, w, h)
  local clip = box(parent, x, y, w, h)
  clip:SetClipsChildren(true)
  local inner = CreateFrame("Frame", nil, clip)
  inner:SetAllPoints(clip)
  return inner, clip
end

local function over(clip, inner)
  local f = CreateFrame("Frame", nil, clip)
  f:SetAllPoints(clip)
  f:SetFrameLevel(inner:GetFrameLevel() + 5)
  return f
end

local function panel(frame, colorKey)
  local tex = frame:CreateTexture(nil, "BACKGROUND")
  tex:SetAllPoints(frame)
  local c = RF.Theme.GetColor(colorKey)
  tex:SetColorTexture(c[1], c[2], c[3], c[4])
end

local function label(parent, size, colorKey, point, x, width)
  local fs = parent:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  RF.Theme.StyleFontString(fs, size, colorKey, "window")
  fs:SetPoint(point, parent, point, x, 0)
  fs:SetWidth(width)
  fs:SetJustifyH(point == "RIGHT" and "RIGHT" or point == "CENTER" and "CENTER" or "LEFT")
  fs:SetWordWrap(point == "CENTER")
  return fs
end

-- `after`: the control on its left.
local function button(parent, after, width, text, onClick, tooltip)
  local b = RF.Widgets.CreateButton(parent, {
    label = text, width = width, height = 26, fontSize = 11.5, onClick = onClick, tooltip = tooltip,
  })
  b:SetPoint("LEFT", after, "RIGHT", 6, 0)
  return b
end

-- Give every part its place for the size the window has now.
local function arrange()
  local width, height = ui.frame:GetWidth(), ui.frame:GetHeight()
  local bodyW, bodyH = width - (WIDTH - BODY_W), height - (HEIGHT - BODY_H)
  ui.viewH = bodyH - (BODY_H - VIEW_H)
  ui.lanesW = bodyW - Canvas.NAMES_W
  local p = ui.parts
  p.toolbar:SetWidth(bodyW)
  p.footer:SetWidth(bodyW)
  p.footer:ClearAllPoints()
  p.footer:SetPoint("TOPLEFT", ui.frame.body, "TOPLEFT", 0, -(bodyH - FOOTER_H))
  p.rulerClip:SetWidth(ui.lanesW)
  p.ruler:SetWidth(ui.lanesW)
  p.namesClip:SetHeight(ui.viewH)
  p.lanesClip:SetSize(ui.lanesW, ui.viewH)
  ui.mouse:SetSize(bodyW, ui.viewH)
  ui.cursor:SetHeight(ui.viewH)
  ui.empty:SetWidth(ui.lanesW - 80)
  ui.help:SetWidth(bodyW - 230 - GRIP)
end

local function savedSize()
  local saved = RF.Profile.GetDB().timelineWindow
  if type(saved) == "table" then
    return tonumber(saved.w), tonumber(saved.h)
  end
end

-- The frame has another size: from the grip (every frame while it is held) or from us.
local function onSizeChanged()
  arrange()
  Edit.Resized()
  if ui.model then
    state.view = keepView(state.view, ui.model)
    ui.stale = true
    redraw()
  end
end

-- `nil` is the usual size.
local function setSize(width, height)
  ui.frame:SetSize(
    math.max(MIN_W, math.min(width or WIDTH, ui.maxW)), math.max(MIN_H, math.min(height or HEIGHT, ui.maxH)))
  onSizeChanged() -- the game may only say so on the next frame
end

local function stopSizing()
  if ui.sizing then
    ui.sizing = false
    ui.frame:Drop()
    RF.Profile.GetDB().timelineWindow = {
      w = math.floor(ui.frame:GetWidth() + 0.5), h = math.floor(ui.frame:GetHeight() + 0.5),
    }
  end
end

local function buildGrip(f)
  local grip = CreateFrame("Button", nil, f)
  grip:SetSize(GRIP, GRIP)
  grip:SetPoint("BOTTOMRIGHT", f, "BOTTOMRIGHT", -3, 3)
  grip:SetFrameLevel(ui.mouse:GetFrameLevel() + 20)
  local tex = grip:CreateTexture(nil, "OVERLAY")
  tex:SetAllPoints(grip)
  tex:SetTexture("Interface\\ChatFrame\\UI-ChatIM-SizeGrabber-Up")
  grip:SetScript("OnEnter", function()
    tex:SetTexture("Interface\\ChatFrame\\UI-ChatIM-SizeGrabber-Highlight")
    if type(GameTooltip) == "table" then
      GameTooltip:SetOwner(grip, "ANCHOR_TOPLEFT")
      GameTooltip:AddLine("Drag to resize")
      GameTooltip:AddLine("Double-click: back to the usual size", 1, 1, 1)
      GameTooltip:Show()
    end
  end)
  local function leave()
    tex:SetTexture("Interface\\ChatFrame\\UI-ChatIM-SizeGrabber-Up")
    if type(GameTooltip) == "table" and GameTooltip:IsOwned(grip) then
      GameTooltip:Hide()
    end
  end
  grip:SetScript("OnLeave", leave)
  grip:SetScript("OnHide", leave) -- combat closes the window under the pointer
  grip:SetScript("OnMouseDown", function(_, mouseButton)
    if mouseButton == "LeftButton" then
      RF.Widgets.CloseAllDropdowns() -- they hang where the toolbar was
      ui.sizing = true
      f:StartSizing("BOTTOMRIGHT")
    end
  end)
  grip:SetScript("OnMouseUp", stopSizing)
  grip:SetScript("OnDoubleClick", function()
    stopSizing()
    setSize()
    RF.Profile.GetDB().timelineWindow = nil
  end)
  ui.grip = grip
end

-- Another boss or difficulty picked from the toolbar: changes in the editor are
-- asked about first, with the shown boss still named while it asks.
local function pick(encounterId, difficultyId)
  local other = encounterId ~= state.encounterId or (difficultyId ~= nil and difficultyId ~= state.difficultyId)
  if other and Reminders.TimelineEditor.Guard(function()
    Window.SetBoss(encounterId, difficultyId)
  end) then
    ui.bossDrop:SetValue(state.encounterId, true)
    ui.diffDrop:SetValue(state.difficultyId, true)
    return
  end
  Window.SetBoss(encounterId, difficultyId)
end

local function onClose()
  stopSizing()
  ui.frame:StopMovingOrSizing()
  Edit.Close()
  ui.hovering, ui.panX = false, nil
  stopTracking()
  RF.Widgets.CloseAllDropdowns()
end

-- Roster events come often; only a change to you moves any line.
local function sameIdentity(a, b)
  for k, v in pairs(a) do
    if b[k] ~= v then
      return false
    end
  end
  for k in pairs(b) do
    if a[k] == nil then
      return false
    end
  end
  return true
end

local function onEvent(_, event, id)
  if event == "ITEM_DATA_LOAD_RESULT" then
    -- One we asked for by name: "Item #5512" becomes "Healthstone".
    local awaited = Reminders.PlanMerge.awaitedItems
    if awaited[id] then
      awaited[id] = nil
      refresh()
    end
  elseif event == "PLAYER_REGEN_DISABLED" or event == "ENCOUNTER_START" then
    Window.Close()
  elseif Window.IsOpen() and not sameIdentity(ui.identity, RF.GetPlayerIdentity()) then
    refresh()
  end
end

local function build()
  if ui then
    return
  end
  local f = RF.Widgets.CreateWindowShell({
    name = "RoomFortyTimelineFrame", width = WIDTH, height = HEIGHT, headerHeight = HEADER_H,
    title = "Toolkit Timeline", movable = false, onClose = onClose,
  })
  ui = { frame = f }
  -- The X asks too before changes in the editor go. Combat closes without asking.
  f.closeBtn:SetScript("OnClick", function()
    if not Reminders.TimelineEditor.Guard(Window.Close) then
      Window.Close()
    end
  end)
  -- The header is the only drag handle: a right-drag on the lanes pans them.
  f:SetMovable(true)
  f:SetResizable(true)
  f:SetToplevel(true)
  f.header:EnableMouse(true)
  f.header:RegisterForDrag("LeftButton")
  f.header:SetScript("OnDragStart", function()
    f:Drag()
  end)
  f.header:SetScript("OnDragStop", function()
    f:Drop()
  end)

  local toolbar = box(f.body, 0, 0, BODY_W, TOOLBAR_H)
  panel(toolbar, "bgSidebar")
  ui.bossDrop = RF.Widgets.CreateDropdown(toolbar, {
    width = 260, menuWidth = 300, placeholder = "No boss",
    onChange = function(encounterId)
      pick(encounterId)
    end,
  })
  ui.bossDrop:SetPoint("LEFT", toolbar, "LEFT", 8, 0)
  ui.diffDrop = RF.Widgets.CreateDropdown(toolbar, {
    width = 100, options = DIFFICULTIES,
    onChange = function(difficultyId)
      pick(state.encounterId, difficultyId)
    end,
  })
  ui.diffDrop:SetPoint("LEFT", ui.bossDrop, "RIGHT", 8, 0)
  ui.zoomOutBtn = button(toolbar, ui.diffDrop, 26, "-", function()
    zoomAt(state.view.width / 2, 1 / ZOOM_STEP)
  end, "Zoom out")
  ui.zoomInBtn = button(toolbar, ui.zoomOutBtn, 26, "+", function()
    zoomAt(state.view.width / 2, ZOOM_STEP)
  end, "Zoom in")
  ui.fitBtn = button(toolbar, ui.zoomInBtn, 44, "Fit", function()
    Reminders.TimelineModel.Fit(state.view)
    redraw()
  end, "Show the whole fight")
  ui.hiddenBtn = button(toolbar, ui.fitBtn, 100, "Show hidden", function()
    state.showHidden = not state.showHidden
    ui.hiddenBtn:SetActiveState(state.showHidden)
    ui.stale = true
    redraw()
  end, "Also show reminders you have hidden")
  ui.status = label(f.header, 11, "statusAmber", "RIGHT", -46, 600)

  local corner = box(f.body, 0, TOOLBAR_H, Canvas.NAMES_W, Canvas.RULER_H)
  panel(corner, "bgControl")
  label(corner, 10.5, "textMuted", "LEFT", 10, Canvas.NAMES_W - 20):SetText("Time from the pull")
  local rulerInner, rulerClip = clipped(f.body, Canvas.NAMES_W, TOOLBAR_H, Canvas.LANES_W, Canvas.RULER_H)
  local top = TOOLBAR_H + Canvas.RULER_H
  local namesInner, namesClip = clipped(f.body, 0, top, Canvas.NAMES_W, VIEW_H)
  local lanesInner, lanesClip = clipped(f.body, Canvas.NAMES_W, top, Canvas.LANES_W, VIEW_H)
  ui.renderer = Canvas.NewRenderer(namesInner, lanesInner, rulerInner)

  ui.cursorHost = over(lanesClip, lanesInner)
  ui.cursor = ui.cursorHost:CreateTexture(nil, "OVERLAY")
  ui.cursor:SetSize(1, VIEW_H)
  ui.cursor:SetColorTexture(1, 1, 1, 0.75)
  ui.cursor:Hide()
  ui.empty = label(ui.cursorHost, 14, "textSecondary", "CENTER", 0, Canvas.LANES_W - 80)
  ui.tagHost = over(rulerClip, rulerInner)
  ui.cursorTag = ui.tagHost:CreateTexture(nil, "BACKGROUND")
  ui.cursorTag:SetSize(50, 18)
  ui.cursorTag:SetColorTexture(0.945, 0.961, 0.976, 0.95)
  ui.cursorTag:Hide()
  ui.cursorTime = ui.tagHost:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  RF.Theme.StyleFontString(ui.cursorTime, 10.5, "textPrimary", "window")
  ui.cursorTime:SetTextColor(0.043, 0.063, 0.090, 1)
  ui.cursorTime:SetShadowOffset(0, 0)
  ui.cursorTime:SetPoint("CENTER", ui.cursorTag, "CENTER", 0, 0)

  local footer = box(f.body, 0, BODY_H - FOOTER_H, BODY_W, FOOTER_H)
  panel(footer, "bgSidebar")
  ui.help = label(footer, 11, "textSecondary", "LEFT", 10, BODY_W - 230)
  ui.helpText = "Drag: retime (Shift: fine)  ·  Click: options  ·  Wheel: zoom  ·  Right-drag: move  ·  Time ruler: start point"
  ui.help:SetText(ui.helpText)
  ui.range = label(footer, 11, "textSecondary", "RIGHT", -(GRIP + 6), 190)

  local mouse = box(f.body, 0, top, BODY_W, VIEW_H)
  mouse:SetFrameLevel(lanesInner:GetFrameLevel() + 20)
  mouse:EnableMouse(true)
  mouse:EnableMouseWheel(true)
  mouse:SetScript("OnMouseWheel", onWheel)
  mouse:SetScript("OnMouseDown", onMouseDown)
  mouse:SetScript("OnMouseUp", onMouseUp)
  mouse:SetScript("OnEnter", function()
    ui.hovering = true
    startTracking()
  end)
  mouse:SetScript("OnLeave", function()
    ui.hovering = false
    if not ui.panX and not Edit.IsHolding() then
      stopTracking()
    end
  end)
  ui.mouse = mouse

  local ruler = box(f.body, Canvas.NAMES_W, TOOLBAR_H, Canvas.LANES_W, Canvas.RULER_H)
  ruler:SetFrameLevel(mouse:GetFrameLevel())
  ui.parts = {
    toolbar = toolbar, footer = footer, ruler = ruler,
    rulerClip = rulerClip, namesClip = namesClip, lanesClip = lanesClip,
  }
  arrange()
  Edit.Build({
    ui = ui, state = state, toolbar = toolbar, footer = footer, ruler = ruler,
    above = HEADER_H + TOOLBAR_H + Canvas.RULER_H + 4, below = FOOTER_H + 4,
    pointer = pointer, redraw = redraw, rebuild = Window.Rebuild, buildModel = Window.BuildModel,
  })

  buildGrip(f)
  f:SetScript("OnSizeChanged", onSizeChanged)

  f:RegisterEvent("PLAYER_REGEN_DISABLED")
  f:RegisterEvent("ENCOUNTER_START")
  f:RegisterEvent("GROUP_ROSTER_UPDATE")
  f:RegisterEvent("ACTIVE_PLAYER_SPECIALIZATION_CHANGED")
  f:RegisterEvent("ITEM_DATA_LOAD_RESULT")
  f:SetScript("OnEvent", onEvent)
end

-- ---- Open, close, switch ----------------------------------------------------

local function inCombat()
  if type(InCombatLockdown) == "function" and InCombatLockdown() then
    return true
  end
  if RF.EncounterInProgress() then
    return true
  end
  local bus = RF.EncounterBus and RF.EncounterBus.GetState()
  return bus ~= nil and bus.inEncounter == true
end

--- Show the window, on the boss asked for, else where it was, else the default one.
--- Returns false in combat.
function Window.Open(encounterId, difficultyId)
  if not RF.IsWoW then
    return false
  end
  if inCombat() then
    RF.Print("The timeline opens out of combat.")
    return false
  end
  if journal and #journal.order == 0 then
    journal = nil -- it may have loaded since
  end
  encounterId = bossId(encounterId) or state.encounterId
  if not encounterId then
    local found, foundDifficulty = defaultBoss()
    encounterId, difficultyId = found, difficultyId or foundDifficulty
  end
  build()
  if encounterId then
    choose(encounterId, tonumber(difficultyId))
  end
  local screenW, screenH = UIParent:GetWidth(), UIParent:GetHeight()
  local scale = Window.FitScale(screenW, screenH)
  ui.frame:SetScale(scale)
  ui.maxW, ui.maxH = Window.MaxSize(screenW, screenH, scale)
  ui.frame:SetResizeBounds(MIN_W, MIN_H, ui.maxW, ui.maxH)
  setSize(savedSize())
  ui.frame:GoHome()
  ui.bossDrop.menu:SetScale(scale)
  ui.diffDrop.menu:SetScale(scale)
  Edit.Frames().speedDrop.menu:SetScale(scale)
  ui.frame:Show()
  ui.frame:Raise() -- over `/tk` when opened from there
  Window.Rebuild()
  Reminders.TimelineEditor.Restore() -- what a forced close put away on this boss
  return true
end

function Window.Close()
  if Window.IsOpen() then
    ui.frame:Hide()
    Reminders.TimelineEditor.PutAway() -- no OnHide comes if the UI was already hidden
  end
end

function Window.SetBoss(encounterId, difficultyId)
  encounterId = bossId(encounterId)
  if encounterId then
    choose(encounterId, tonumber(difficultyId))
  elseif known(tonumber(difficultyId)) then
    state.difficultyId = tonumber(difficultyId) -- for the boss picked next
  end
  Window.Rebuild()
  Reminders.TimelineEditor.Restore()
end

--- `/tk timeline [boss id] [difficulty id]`, or `/tk timeline test` for the practice fight.
function Window.Command(rest)
  rest = RF.Trim(rest or "")
  if string.lower(rest) == "test" then
    if not practice() then
      RF.Print("The practice fight is new: restart WoW once to load it.")
      return false
    end
    return Window.Open(practice().ENCOUNTER_ID)
  end
  local encounterId, difficultyId = string.match(rest, "^(%d+)%s*(%d*)$")
  if rest ~= "" and not bossId(encounterId) then
    RF.Print("Use /tk timeline, /tk timeline test, or /tk timeline <boss id> <14, 15, 16 or 17>.")
    return false
  end
  return Window.Open(tonumber(encounterId), tonumber(difficultyId))
end

if RF.IsWoW then
  RF.RegisterCallback("OPEN_TIMELINE", Window, function(_, rest)
    Window.Command(rest)
  end)
  for _, event in ipairs({ "PLAN_UPDATED", "CLEAR_LIVE_PUSH", "CLEAR_PASTED_NOTES", "PERSONAL_CMD" }) do
    RF.RegisterCallback(event, Window, refresh)
  end
end

return Window
