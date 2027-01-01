-- [RoomForty_Reminders] Editing and Simulate in the `/tk timeline` window (6.1b
-- part b2): selecting a line and its actions, dragging, undo and redo and their
-- keys, edits to removed lines, and the playhead.
--
-- Edits go through TimelineModel to the raider's personal layer, one write per
-- finished action, then the window is rebuilt and the engine reloaded once.
-- Nothing is built before the window first is.

local RF = _G.RoomForty
local Reminders = RF.GetModule("Reminders") or RF.RegisterModule("Reminders", {})
local Edit = {}
Reminders.TimelineEdit = Edit

local Canvas = Reminders.TimelineCanvas
local Editor = Reminders.TimelineEditor

local DRAG_PIXELS = 4
local DOUBLE_SECONDS, DOUBLE_PIXELS = 0.4, 6
local EDGE_PIXELS = 32 -- dragging this close to a side of the lanes pans
local PAN_PIXELS = 500 -- a second, at the very edge
local LEAD_IN = 5 -- the playhead starts this long before your first line
local FOLLOW_AT, FOLLOW_TO = 0.8, 0.15 -- the view turns the page under the playhead
local ORPHAN_ROWS, ORPHAN_ROW_H = 8, 30
local HEAD_W = Canvas.HEAD_W

local REFUSED = {
  empty = "Nothing to %s.",
  gone = "That line was removed or cleared since: nothing changed.",
  changed = "That line changed since: nothing changed.",
}
local LOCKED = "Stop the simulation to edit."

-- The window's: `ui`, `state`, `pointer`, `redraw`, `track`, `rebuild`, `buildModel`.
local host
local ui, state
local w = {} -- our own frames
local history
local selected -- `{ id, bucketKey }`
local press -- a button down on a chip, not yet a drag
local blankPress -- a button down on an empty lane spot
local lastClick -- what may become a double-click
local drag
local scrubbing = false
local simulating = false
local playheads = {} -- boss key -> seconds, for this session
local notice
local snapOpts = {}

local function TM()
  return Reminders.TimelineModel
end

local function find(model, ref)
  if not model or not ref then
    return nil
  end
  local lists = { model.mine, model.own, model.others }
  for i = 1, 3 do
    for j = 1, #lists[i] do
      if Canvas.IsLine(ref, lists[i][j]) then
        return lists[i][j]
      end
    end
  end
  return nil
end

local function refTo(line)
  return { id = line.id, bucketKey = line.bucketKey }
end

local function inCombat()
  return type(InCombatLockdown) == "function" and InCombatLockdown() == true
end

local function buttonDown()
  return type(IsMouseButtonDown) ~= "function" or IsMouseButtonDown("LeftButton") == true
end

local function shiftDown()
  return type(IsShiftKeyDown) == "function" and IsShiftKeyDown() == true
end

local function altDown()
  return type(IsAltKeyDown) == "function" and IsAltKeyDown() == true
end

-- ---- What the footer and the toolbar show ------------------------------------

-- Why a line offers no edits, or what an edit of it would reach.
local function explain(line)
  if line.readOnly then
    local plan = ui.model.plan
    if line.kind ~= "personal" and plan and plan.reminders then
      return "From a pushed note: view only, its lines move with the next push."
    elseif line.kind == "personal" then
      return "A teammate's pasted line: view only."
    end
    local owner = Canvas.Who(ui.model, line)
    return "For " .. (owner == "Everyone" and "everyone" or owner) .. ": view only."
  end
  if line.sharedPaste then
    return "Pasted, applies to every boss without a plan: a change here changes it on all."
  end
  if line.phaseMissing then
    return "No saved time for phase " .. line.ph
      .. ", so this position is a guess. Dragging still shifts it by the same amount."
  end
  if line.hidden then
    return state.showHidden and "Hidden: it won't show or play." or "Hidden: turn on Show hidden to see it."
  end
  return "Drag it to change when it plays."
end

local function canReset(line)
  return line.kind ~= "personal" and Reminders.PlanMerge.GetOverride(line.bucketKey, line.id, ui.model.db) ~= nil
end

local function orphanText(orphan)
  local f, parts = orphan.fields, {}
  local function say(text)
    parts[#parts + 1] = text
  end
  if f.offset then
    say(string.format("moved %s s %s", tostring(math.abs(f.offset)), f.offset < 0 and "earlier" or "later"))
  end
  if f.hidden then
    say("hidden")
  end
  if f.muted then
    say("muted")
  end
  if f.text then
    say('renamed "' .. f.text .. '"')
  end
  if f.ttsText then
    say('voice "' .. f.ttsText .. '"')
  end
  if f.soundName then
    say(f.soundName == "" and "no sound" or "sound " .. (RF.Sounds and RF.Sounds.Label(f.soundName) or f.soundName))
  end
  if f.countdown then
    say(f.countdown == 0 and "no countdown" or "countdown " .. f.countdown)
  end
  if f.spellId or f.itemId then
    say(f.spellId and "another spell" or "an item")
  end
  if f.displayType or f.colors or f.duration then
    say("another look")
  end
  if f.ttsDisabled ~= nil then
    say(f.ttsDisabled and "voice off" or "voice on")
  end
  if f.ttsTimer then
    say("earlier cue")
  end
  if f.glowOff then
    say("no glow")
  elseif f.glowUnits then
    say("glow")
  end
  if f.tag then
    say("one spec only")
  end
  local kind = string.match(orphan.id, "^note:") and "A note" or "A cooldown"
  return kind .. ": " .. table.concat(parts, ", ")
end

local function closeOrphans()
  if w.orphans and w.orphans:IsShown() then
    w.orphans:Hide()
    RF.Widgets.PopDialog(w.orphans)
  end
end

--- The editor opens where the list may be.
Edit.CloseOrphans = closeOrphans

--- The list lies over everything else here, so Escape closes it first. Call again
--- after another dialog opens.
function Edit.RetopOrphans()
  if w.orphans and w.orphans:IsShown() then
    RF.Widgets.PushDialog(w.orphans)
  end
end

local function fillOrphans()
  if not (w.orphans and w.orphans:IsShown()) then
    return
  end
  local list = ui.model.orphans
  if #list == 0 then
    closeOrphans()
    return
  end
  local shown = math.min(#list, ORPHAN_ROWS)
  for i = 1, ORPHAN_ROWS do
    local row = w.orphanRows[i]
    local orphan = i <= shown and list[i] or nil
    row.id = orphan and orphan.id
    row.text:SetText(orphan and orphanText(orphan) or "")
    row.button[orphan and "Show" or "Hide"](row.button)
    row.button:SetEnabledState(not simulating)
  end
  w.orphanMore:SetText(#list > shown and ("and " .. (#list - shown) .. " more") or "")
  w.orphans:SetHeight(34 + shown * ORPHAN_ROW_H + (#list > shown and 20 or 4))
end

local function refreshStrip()
  local line = find(ui.model, selected)
  if not line then
    selected = nil
    if w.strip:IsShown() then
      w.strip:Hide()
      RF.Widgets.PopDialog(w.strip)
    end
    ui.help:Show()
    ui.help:SetText(notice or ui.helpText)
    return
  end
  ui.help:Hide()
  if not w.strip:IsShown() then
    w.strip:Show()
    RF.Widgets.PushDialog(w.strip)
  end
  w.title:SetText(Canvas.FormatTime(line.absT, true) .. "  ·  " .. Canvas.LineText(line)) -- a long name is cut, not the time
  local editable = not line.readOnly
  w.editBtn[editable and "Show" or "Hide"](w.editBtn)
  w.hideBtn[editable and "Show" or "Hide"](w.hideBtn)
  w.muteBtn[editable and "Show" or "Hide"](w.muteBtn)
  w.deleteBtn[editable and line.kind == "personal" and "Show" or "Hide"](w.deleteBtn)
  w.resetBtn[editable and canReset(line) and "Show" or "Hide"](w.resetBtn)
  w.hideBtn:SetLabel(line.hidden and "Show" or "Hide")
  w.muteBtn:SetLabel(line.muted and "Unmute" or "Mute")
  w.info:SetText(notice or explain(line))
end

local function refreshToolbar()
  local key = ui.model.bossKey
  w.undoBtn:SetEnabledState(not simulating and history:CanUndo(key) ~= nil)
  w.redoBtn:SetEnabledState(not simulating and history:CanRedo(key) ~= nil)
  local orphans = #ui.model.orphans
  w.orphanBtn[orphans > 0 and "Show" or "Hide"](w.orphanBtn)
  w.orphanBtn:SetLabel("Removed lines (" .. orphans .. ")")
  w.simBtn:SetLabel(simulating and "Stop" or "Simulate")
  w.simBtn:SetActiveState(simulating)
end

local function refresh()
  refreshStrip()
  refreshToolbar()
  fillOrphans()
end

local function say(text)
  notice = text
  refreshStrip()
end

local function select(line)
  selected = line and refTo(line) or nil
  refreshStrip()
  Editor.Retop() -- the strip may have just taken Escape from an open editor
  host.redraw()
end

function Edit.Deselect()
  Edit.CancelDrag() -- Escape can reach the strip without our keys, as after Alt-Z
  if selected then
    select(nil)
  end
end

function Edit.GetSelected()
  return selected
end

-- ---- One finished edit --------------------------------------------------------

local function locked()
  if simulating then
    say(LOCKED)
    return true
  end
  return inCombat()
end

-- Remember it, draw it, and let the engine play it.
local function finish(record, label)
  if not record then
    return false
  end
  Editor.HideToast() -- its Undo would now reverse this edit instead
  record.label = label
  history:Push(record)
  host.rebuild()
  Reminders.Engine.Reload()
  return true
end

local function lineEdit(run)
  notice = nil
  if locked() then
    return
  end
  local line = find(ui.model, selected)
  if line then
    local label, record = run(line, Canvas.LineText(line))
    finish(record, label)
  end
end

function Edit.ToggleHidden()
  lineEdit(function(line, name)
    local hide = not line.hidden
    return (hide and "Hide " or "Show ") .. name, TM().SetHidden(ui.model, line, hide)
  end)
end

function Edit.ToggleMuted()
  lineEdit(function(line, name)
    local mute = not line.muted
    return (mute and "Mute " or "Unmute ") .. name, TM().SetMuted(ui.model, line, mute)
  end)
end

function Edit.Reset()
  lineEdit(function(line, name)
    return "Reset " .. name, TM().ResetToPlan(ui.model, line)
  end)
end

function Edit.Dismiss(id)
  notice = nil
  if id and not locked() then
    finish(TM().DismissOrphan(ui.model, id), "Dismiss an edit to a removed line")
  end
end

local function step(method, verb, done)
  notice = nil
  if drag or locked() then
    return
  end
  -- It would take the line being edited away: typed changes are asked about first.
  local lost = history:LineLost(method, ui.model.bossKey)
  if lost and Editor.IsEditing(lost) and Editor.Guard(function()
    step(method, verb, done)
  end) then
    return
  end
  Editor.HideToast()
  local ok, what = history[method](history, ui.model.bossKey)
  if ok then
    notice = done .. ": " .. what
    host.rebuild()
    Reminders.Engine.Reload()
  else
    notice = string.format(REFUSED[what] or "Can't %s that.", verb)
    refresh()
  end
end

function Edit.Undo()
  step("Undo", "undo", "Undone")
end

function Edit.Redo()
  step("Redo", "redo", "Redone")
end

function Edit.History()
  return history
end

-- ---- For the editor ------------------------------------------------------------

function Edit.Find(ref)
  return find(ui.model, ref)
end

--- A line in the footer until the next action.
function Edit.Say(text)
  say(text)
end

--- True while nothing may change (and why, when a simulation runs).
function Edit.Locked()
  notice = nil
  return locked()
end

--- An edit made in the editor: remember it, draw it and select its line.
function Edit.Commit(record, label)
  notice = nil
  if not finish(record, label) then
    return false
  end
  local line = find(ui.model, { id = record.id, bucketKey = record.bucketKey })
  if line then
    select(line)
  end
  return true
end

function Edit.OpenSelected()
  notice = nil
  local line = find(ui.model, selected)
  if line and not locked() then
    Editor.OpenLine(line)
  end
end

function Edit.DeleteSelected()
  if selected then
    Editor.DeleteLine(selected)
  end
end

-- ---- The playhead -------------------------------------------------------------

local function defaultStart(model)
  local first
  for _, list in ipairs({ model.mine, model.own }) do
    for i = 1, #list do
      local line = list[i]
      if not line.hidden and not line.phaseMissing then
        first = math.min(first or line.absT, line.absT)
      end
    end
  end
  return first and math.max(model.minT, first - LEAD_IN) or 0
end

--- Where Simulate starts on the shown boss.
function Edit.StartTime()
  return playheads[ui.model.bossKey] or defaultStart(ui.model)
end

local function showHead(t)
  local view = state.view
  local x = (t - view.from) * view.pps
  if x < 0 or x > view.width then
    w.headLine:Hide()
    w.headTag:Hide()
    w.headText:SetText("")
    w.headSecond = nil
    return
  end
  w.headLine:ClearAllPoints()
  w.headLine:SetPoint("TOPLEFT", ui.cursorHost, "TOPLEFT", x - 1, 0)
  w.headLine:Show()
  w.headTag:ClearAllPoints()
  w.headTag:SetPoint("TOPLEFT", ui.tagHost, "TOPLEFT", math.max(0, math.min(x - HEAD_W / 2, view.width - HEAD_W)), -3)
  w.headTag:Show()
  -- The text only when its second changes: this runs every frame while playing.
  local second = math.floor(t)
  if second ~= w.headSecond then
    w.headSecond = second
    w.headText:SetText(Canvas.FormatTime(second))
  end
end

local function placeHead()
  if simulating then
    local runtime = Reminders.Engine.GetRuntime()
    showHead(Reminders.Engine.Clock() - runtime.startedAt)
  else
    showHead(Edit.StartTime())
  end
end

local function setHead(x)
  local view = state.view
  local laneX = math.max(0, math.min(x - Canvas.NAMES_W, view.width))
  snapOpts.view, snapOpts.free = view, shiftDown()
  local t = TM().Snap(TM().XToTime(view, laneX), ui.model.castTimes, snapOpts)
  playheads[ui.model.bossKey] = math.max(ui.model.minT, math.min(t, ui.model.maxT))
  w.headSecond = nil
  showHead(Edit.StartTime())
end

local function stopScrub()
  if scrubbing and ui.frame:IsShown() then
    host.redraw() -- the ruler leaves room for the start point
  end
  scrubbing = false
  if w.ruler then
    w.ruler:SetScript("OnUpdate", nil)
  end
end

local function onScrub()
  local x = host.pointer()
  if not buttonDown() then
    stopScrub()
  elseif x then
    setHead(x)
  end
end

-- ---- Simulate -----------------------------------------------------------------

local function simulationEnded()
  if not simulating then
    return
  end
  simulating = false
  w.player:SetScript("OnUpdate", nil)
  w.headSecond = nil
  notice = nil
  refresh()
  placeHead()
end

local function onPlay()
  local runtime = Reminders.Engine.GetRuntime()
  if not runtime.sim then
    simulationEnded()
    return
  end
  local t = Reminders.Engine.Clock() - runtime.startedAt
  local view = state.view
  local x = (t - view.from) * view.pps
  if (x > view.width * FOLLOW_AT or x < 0) and not ui.panX then
    local from = view.from
    view.from = t - view.width * FOLLOW_TO / view.pps
    TM().Pan(view, 0) -- back inside the fight
    if view.from ~= from then
      host.redraw()
    end
  end
  showHead(t)
end

--- The Simulate button: play the shown boss from the playhead, or stop.
function Edit.ToggleSimulate()
  notice = nil
  if simulating then
    Reminders.Engine.StopSimulation()
    return
  end
  if Editor.Guard(Edit.ToggleSimulate) then
    return
  end
  closeOrphans()
  select(nil)
  local ok, why = Reminders.Engine.StartSimulation(state.encounterId, state.difficultyId, Edit.StartTime())
  if not ok then
    say(why)
    return
  end
  simulating = true
  w.headSecond = nil
  refresh()
  w.player:SetScript("OnUpdate", onPlay)
  onPlay()
end

function Edit.IsSimulating()
  return simulating
end

-- ---- Dragging ------------------------------------------------------------------

local function hideDragMarks()
  w.ghost.Hide()
  w.guide:Hide()
  w.badge:Hide()
  w.badgeText:SetText("")
end

local function endDrag()
  drag = nil
  hideDragMarks()
end

--- Give up a drag or a press: nothing is written.
function Edit.CancelDrag()
  press = nil
  if not drag then
    return
  end
  local stale = drag.stale
  endDrag()
  if stale then
    host.rebuild()
  else
    host.redraw()
  end
end

local function showDrag()
  local view = state.view
  local x = (drag.time - view.from) * view.pps
  local y = drag.top - state.scrollY
  if x == drag.shownX and y == drag.shownY and drag.time == drag.shownTime then
    return
  end
  drag.shownX, drag.shownY, drag.shownTime = x, y, drag.time
  local cd = drag.item.cd
  if cd then
    drag.item.tail = (cd.readyAt - drag.item.line.absT) * view.pps -- the zoom may have changed
  end
  w.ghost.Draw(drag.item, x, y)
  w.guide:ClearAllPoints()
  w.guide:SetPoint("TOPLEFT", ui.cursorHost, "TOPLEFT", x, 0)
  w.guide:Show()
  local text = Canvas.FormatTime(drag.time, true)
  if drag.copy then
    text = "Copy  ·  " .. text
  end
  if drag.cast then
    text = text .. "  ·  " .. drag.cast
  end
  local width = math.min(240, 14 + math.floor(#text * 6.2))
  w.badge:SetSize(width, 18)
  w.badge:ClearAllPoints()
  w.badge:SetPoint("TOPLEFT", ui.tagHost, "TOPLEFT", math.max(0, math.min(x - width / 2, view.width - width)), -3)
  w.badge:Show()
  w.badgeText:SetText(text)
end

-- The boss ability cast at `t`.
local function castName(t)
  for i = 1, #ui.model.abilities do
    local ability = ui.model.abilities[i]
    for j = 1, #ability.casts do
      if ability.casts[j] == t then
        return ability.name
      end
    end
  end
  return nil
end

local function updateDrag(x, elapsed)
  local view = state.view
  local laneX = x - Canvas.NAMES_W
  local push = 0
  if laneX < EDGE_PIXELS then
    push = math.min(1, (EDGE_PIXELS - laneX) / EDGE_PIXELS)
  elseif laneX > view.width - EDGE_PIXELS then
    push = -math.min(1, (laneX - (view.width - EDGE_PIXELS)) / EDGE_PIXELS)
  end
  if push ~= 0 and elapsed > 0 then
    local from = view.from
    TM().Pan(view, push * PAN_PIXELS * elapsed)
    if view.from ~= from then
      host.redraw()
    end
  end
  local t = TM().XToTime(view, math.max(0, math.min(laneX, view.width))) - drag.grab
  snapOpts.view, snapOpts.free = view, shiftDown()
  local snapped, cast = TM().Snap(t, ui.model.castTimes, snapOpts)
  local time = math.floor(snapped * 10 + 0.5) / 10
  local line = drag.line
  if not drag.copy then
    time = TM().ClampTime(ui.model, line, time)
  else
    time = math.max(time, TM().EARLIEST_TIME)
    if (line.ph or 1) > 1 and (line.phaseMissing or #ui.model.phases < 2) then
      time = math.max(time, line.absT - (line.pt or 0)) -- a copy keeps the phase too
    end
  end
  if cast ~= drag.castTime then
    drag.castTime, drag.castFound = cast, cast and castName(cast)
  end
  drag.cast = cast and math.abs(time - snapped) < 0.05 and drag.castFound or nil
  drag.time = time
  showDrag()
end

local function startDrag()
  local p = press
  press = nil
  local view = state.view
  drag = {
    id = p.line.id, bucketKey = p.line.bucketKey, line = p.line, item = p.item, top = p.top,
    name = Canvas.LineText(p.line),
    grab = TM().XToTime(view, p.x - Canvas.NAMES_W) - p.line.absT,
    time = p.line.absT,
    copy = p.copy,
  }
  notice = nil
  Editor.ClearFocus() -- a box with the cursor in it would take the drag's Escape
  if type(GameTooltip) == "table" and GameTooltip:IsOwned(ui.mouse) then
    GameTooltip:Hide()
  end
  select(p.line)
end

local function drop()
  local d = drag
  endDrag()
  if d.stale then
    host.rebuild()
  end
  local line = find(ui.model, d)
  if not line or line.readOnly then
    say("That line is gone: nothing was moved.")
  elseif not locked() then
    if d.copy then
      Edit.Commit(TM().Duplicate(ui.model, line, d.time), "Copy " .. d.name)
    else
      finish(TM().Retime(ui.model, line, d.time), "Move " .. d.name)
    end
  end
  host.redraw()
end

-- Inside the window, from a pointer relative to the lanes' mouse frame.
local function overWindow(x, y)
  return x >= -4 and x <= ui.mouse:GetWidth() + 4 and y >= -host.above and y <= ui.mouse:GetHeight() + host.below
end

-- ---- Pointer, from the window ------------------------------------------------

-- True when this click follows one on the same thing closely enough.
local function doubleClick(what, x, y)
  local now, last = RF.Now(), lastClick
  if last and last.what == what and now - last.at <= DOUBLE_SECONDS
    and math.abs(x - last.x) <= DOUBLE_PIXELS and math.abs(y - last.y) <= DOUBLE_PIXELS then
    lastClick = nil
    return true
  end
  lastClick = { what = what, at = now, x = x, y = y }
  return false
end

local function openNew(x)
  if not state.encounterId then
    say("Pick a boss first.")
  elseif not locked() then
    snapOpts.view, snapOpts.free = state.view, shiftDown()
    local t = TM().Snap(TM().XToTime(state.view, x - Canvas.NAMES_W), ui.model.castTimes, snapOpts)
    Editor.OpenNew(math.floor(t * 10 + 0.5) / 10)
  end
end

local function middleClick(line)
  if line.readOnly then
    return
  end
  if line.kind ~= "personal" then
    say("A plan line can't be deleted: hide it instead.")
    return
  end
  Editor.DeleteLine(refTo(line))
end

--- A button went down over the names and lanes. True when it was taken here.
function Edit.MouseDown(button, x, y)
  notice = nil
  if drag then
    Edit.CancelDrag() -- any other button gives the drag up
    return true
  end
  press, blankPress = nil, nil
  local view = state.view
  local laneX = x - Canvas.NAMES_W
  local row, item
  if laneX >= 0 and ui.layout then
    row, item = Canvas.HitTest(ui.layout, view.from * view.pps + laneX, y + state.scrollY)
  end
  if button == "MiddleButton" and item and item.line then
    middleClick(item.line)
  end
  if button ~= "LeftButton" then
    lastClick = nil
    return false
  end
  if not (item and item.line) then
    -- A section's header folds it instead.
    if laneX >= 0 and not (row and row.kind == "section") then
      blankPress = { x = x, y = y }
    end
    select(nil)
    return false
  end
  if simulating then
    say(LOCKED)
    return true
  end
  local sub = math.floor((y + state.scrollY - row.y) / Canvas.ROW_H)
  press = { line = item.line, item = item, top = row.y + sub * Canvas.ROW_H, x = x, y = y, copy = altDown() }
  return true
end

function Edit.MouseUp(button, x, y)
  if button ~= "LeftButton" then
    return
  end
  if drag then
    lastClick = nil
    if x and overWindow(x, y) then
      updateDrag(x, 0) -- where the button came up, not where the last frame was
      drop()
    else
      Edit.CancelDrag()
    end
  elseif press then
    local line = press.line
    press = nil
    select(line)
    -- Every click counts, so a view-only line in between breaks the pair.
    if x and doubleClick(line.id .. " " .. tostring(line.bucketKey), x, y) and not line.readOnly and not locked() then
      Editor.OpenLine(line)
    end
  elseif blankPress then
    local down = blankPress
    blankPress = nil
    if x and math.abs(x - down.x) <= DOUBLE_PIXELS and math.abs(y - down.y) <= DOUBLE_PIXELS
      and doubleClick("blank", x, y) then
      openNew(x)
    end
  end
end

--- Each frame while the pointer is over the lanes or holds a line.
function Edit.Update(x, y, elapsed)
  local held = drag or press
  if not held then
    return
  end
  if not buttonDown() then
    -- A release we didn't hear. `OnMouseUp` gets one frame to say so first.
    if held.lost then
      Edit.CancelDrag()
    end
    held.lost = true
    return
  end
  held.lost = nil
  if not x then
    return
  end
  if press and not press.line.readOnly
    and (math.abs(x - press.x) >= DRAG_PIXELS or math.abs(y - press.y) >= DRAG_PIXELS) then
    startDrag()
  end
  if drag then
    updateDrag(x, elapsed or 0.02)
  end
end

function Edit.IsHolding()
  return press ~= nil or drag ~= nil
end

function Edit.IsDragging()
  return drag ~= nil
end

--- Plan data changed. True when the window's rebuild should wait for the drop.
function Edit.DataChanged()
  if not drag then
    press = nil -- its line may be gone
    return false
  end
  if find(host.buildModel(), drag) then
    drag.stale = true
    return true
  end
  endDrag()
  notice = "That line is gone: the drag was canceled."
  return false
end

-- ---- Keys ----------------------------------------------------------------------

-- Every key goes on to the game unless it is one of ours.
local function onKeyDown(frame, key)
  if inCombat() then
    return -- `SetPropagateKeyboardInput` is protected then, and the window closes
  end
  local handled = false
  if drag then
    -- A held line comes before anything open: it is what you are doing now.
    if key == "ESCAPE" then
      Edit.CancelDrag()
      handled = true
    end
  elseif type(IsControlKeyDown) == "function" and IsControlKeyDown()
    and not (type(IsAltKeyDown) == "function" and IsAltKeyDown())
    and not (type(GetCurrentKeyBoardFocus) == "function" and GetCurrentKeyBoardFocus()) then
    if key == "Z" then
      handled = true
      if shiftDown() then
        Edit.Redo()
      else
        Edit.Undo()
      end
    elseif key == "Y" then
      handled = true
      Edit.Redo()
    end
  end
  frame:SetPropagateKeyboardInput(not handled)
end

local function onKeyUp(frame)
  if not inCombat() then
    frame:SetPropagateKeyboardInput(true)
  end
end

local function releaseKeys()
  ui.frame:EnableKeyboard(false)
  if not inCombat() then
    ui.frame:SetPropagateKeyboardInput(true)
  end
end

-- ---- The window's hooks -----------------------------------------------------

--- The window was shown.
function Edit.Open()
  if not inCombat() then
    ui.frame:SetPropagateKeyboardInput(true)
    ui.frame:EnableKeyboard(true)
  end
  Editor.Shown()
end

--- The window was hidden: nothing stays held, playing or listening.
function Edit.Close()
  press = nil
  if drag then
    endDrag()
  end
  stopScrub()
  releaseKeys()
  blankPress, lastClick = nil, nil
  Editor.PutAway(ui.frame:IsShown()) -- still shown: only the whole UI went (Alt-Z)
  Editor.HideToast()
  Reminders.Engine.StopSimulation()
  simulationEnded()
  notice, selected = nil, nil
  closeOrphans()
  w.strip:Hide()
  RF.Widgets.PopDialog(w.strip)
  ui.help:Show()
end

--- Another boss or difficulty is about to be shown.
function Edit.BossChanging()
  press, blankPress, lastClick = nil, nil, nil
  if drag then
    endDrag()
  end
  stopScrub()
  Editor.PutAway()
  Editor.HideToast()
  Reminders.Engine.StopSimulation()
  simulationEnded()
  notice, selected = nil, nil
  closeOrphans()
end

--- The window built a new model.
function Edit.ModelChanged()
  w.headSecond = nil
  refresh()
  Editor.ModelChanged()
end

--- Before the canvas draws.
function Edit.Decorate(scene)
  scene.selected, scene.dragging = selected, drag and not drag.copy and drag or nil -- a copy leaves the line
  scene.head = not simulating and Edit.StartTime() or nil
end

--- After it drew.
function Edit.Drawn()
  placeHead()
  if drag then
    drag.shownX = nil
    showDrag()
  end
end

-- ---- Frames -----------------------------------------------------------------

local function label(parent, size, colorKey, x, width)
  local fs = parent:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  RF.Theme.StyleFontString(fs, size, colorKey, "window")
  fs:SetPoint("LEFT", parent, "LEFT", x, 0)
  fs:SetWidth(width)
  fs:SetJustifyH("LEFT")
  fs:SetWordWrap(false)
  return fs
end

-- `x`: its place, or the control on its left.
local function button(parent, x, width, text, onClick, tooltip, tooltipTitle)
  local b = RF.Widgets.CreateButton(parent, {
    label = text, width = width, height = 26, fontSize = 11.5, onClick = onClick,
    tooltip = tooltip, tooltipTitle = tooltipTitle,
  })
  if type(x) == "table" then
    b:SetPoint("LEFT", x, "RIGHT", 6, 0)
  else
    b:SetPoint("LEFT", parent, "LEFT", x, 0)
  end
  return b
end

local function mark(parent, width, height, r, g, b, a)
  local tex = parent:CreateTexture(nil, "OVERLAY")
  tex:SetSize(width, height)
  tex:SetColorTexture(r, g, b, a)
  tex:Hide()
  return tex
end

local function darkText(parent, anchor)
  local fs = parent:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  RF.Theme.StyleFontString(fs, 10.5, "textPrimary", "window")
  fs:SetTextColor(0.043, 0.063, 0.090, 1)
  fs:SetShadowOffset(0, 0)
  fs:SetPoint("CENTER", anchor, "CENTER", 0, 0)
  return fs
end

local function tagLayer(above)
  local f = CreateFrame("Frame", nil, ui.tagHost)
  f:SetAllPoints(ui.tagHost)
  f:SetFrameLevel(ui.tagHost:GetFrameLevel() + above)
  return f
end

local function buildStrip(footer)
  local strip = CreateFrame("Frame", "RoomFortyTimelineSelection", footer)
  strip:SetHeight(footer:GetHeight())
  strip:SetPoint("TOPLEFT", footer, "TOPLEFT", 0, 0)
  strip:Hide()
  w.strip = strip
  w.title = label(strip, 11.5, "textPrimary", 10, 270)
  w.editBtn = button(strip, 288, 48, "Edit", Edit.OpenSelected, "Change what it says and how it shows")
  w.hideBtn = button(strip, w.editBtn, 58, "Hide", Edit.ToggleHidden, "A hidden line doesn't show or play")
  w.muteBtn = button(strip, w.hideBtn, 66, "Mute", Edit.ToggleMuted, "A muted line shows without sound")
  w.resetBtn = button(strip, w.muteBtn, 104, "Reset to plan", Edit.Reset, "Drop every change you made to this line")
  -- Yours can be deleted, a plan line only reset: they share the place.
  w.deleteBtn = button(strip, w.muteBtn, 104, "Delete", Edit.DeleteSelected, "Delete your line (Undo brings it back)")
  w.info = label(strip, 11, "statusAmber", 584, 1)
  w.info:ClearAllPoints()
  w.info:SetPoint("LEFT", w.deleteBtn, "RIGHT", 10, 0)
  w.info:SetPoint("RIGHT", strip, "RIGHT", -8, 0)
  w.info:SetWordWrap(true) -- the longest explanations take the footer's second line
  w.info:SetMaxLines(2)
  -- Escape hides the strip (the top dialog): that deselects. Hidden with the
  -- whole window, it still says it is shown.
  strip:SetScript("OnHide", function(self)
    if not self:IsShown() then
      RF.Widgets.PopDialog(self)
      Edit.Deselect()
    end
  end)
end

local function buildOrphans()
  local pop = CreateFrame("Frame", "RoomFortyTimelineOrphans", ui.frame.body, "BackdropTemplate")
  pop:SetSize(520, 200)
  pop:SetPoint("TOPRIGHT", w.orphanBtn, "BOTTOMRIGHT", 0, -7) -- inside the smallest window
  pop:SetFrameLevel(ui.mouse:GetFrameLevel() + 80) -- over the editor (+30) and its spell list (+60)
  pop:EnableMouse(true)
  RF.Theme.ApplyGlassFrame(pop, "bgShell", { hairlineKey = "accentCyan" })
  pop:Hide()
  w.orphans = pop
  local title = pop:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  RF.Theme.StyleFontString(title, 11.5, "textPrimary", "window")
  title:SetPoint("TOPLEFT", pop, "TOPLEFT", 12, -10)
  title:SetText("Your edits to lines the plan no longer has")
  w.orphanRows = {}
  for i = 1, ORPHAN_ROWS do
    local row = CreateFrame("Frame", nil, pop)
    row:SetSize(504, ORPHAN_ROW_H)
    row:SetPoint("TOPLEFT", pop, "TOPLEFT", 8, -(30 + (i - 1) * ORPHAN_ROW_H))
    row.text = label(row, 11, "textSecondary", 4, 410)
    row.button = button(row, 424, 72, "Dismiss", function()
      Edit.Dismiss(row.id)
    end)
    w.orphanRows[i] = row
  end
  w.orphanMore = pop:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  RF.Theme.StyleFontString(w.orphanMore, 11, "textMuted", "window")
  w.orphanMore:SetPoint("BOTTOMLEFT", pop, "BOTTOMLEFT", 12, 6)
  pop:SetScript("OnHide", function(self)
    if not self:IsShown() then
      RF.Widgets.PopDialog(self)
    end
  end)
end

local function toggleOrphans()
  if w.orphans:IsShown() then
    closeOrphans()
  else
    w.orphans:Show()
    Edit.RetopOrphans()
    fillOrphans()
  end
end

--- The window has another size: our parts follow it.
function Edit.Resized()
  local stripW = host.footer:GetWidth() - 216
  w.strip:SetWidth(stripW)
  w.guide:SetHeight(ui.mouse:GetHeight())
  w.headLine:SetHeight(ui.mouse:GetHeight())
  Editor.Resized()
end

--- Add our parts to the window the first time it is built. `windowHost`: `ui`,
--- `state`, `toolbar`, `footer`, `ruler` (a mouse frame), `above` and `below` (how
--- far the window reaches past the lanes), `pointer`, `redraw`, `rebuild`, `buildModel`.
function Edit.Build(windowHost)
  host = windowHost
  ui, state = host.ui, host.state
  history = history or TM().History()
  Editor.Setup(host)
  ui.helpText = "Double-click: add or edit  ·  Drag: retime (Shift: fine, Alt: copy)  ·  Wheel: zoom  ·  Right-drag: move  ·  Time ruler: start point"
  ui.help:SetText(ui.helpText)
  local toolbar, footer = host.toolbar, host.footer

  w.undoBtn = button(toolbar, ui.hiddenBtn, 52, "Undo", Edit.Undo, function()
    return history:CanUndo(ui.model.bossKey) or ""
  end, "Undo (Ctrl+Z)")
  w.redoBtn = button(toolbar, w.undoBtn, 52, "Redo", Edit.Redo, function()
    return history:CanRedo(ui.model.bossKey) or ""
  end, "Redo (Ctrl+Y)")
  w.orphanBtn = button(toolbar, w.redoBtn, 140, "", toggleOrphans, "Your edits to lines the plan no longer has")
  w.simBtn = button(toolbar, 0, 100, "Simulate", Edit.ToggleSimulate,
    "Play your reminders from the marker on the time ruler")
  w.simBtn:ClearAllPoints()
  w.simBtn:SetPoint("RIGHT", toolbar, "RIGHT", -8, 0)
  local speeds = {}
  for i, speed in ipairs(Reminders.Engine.SIM_SPEEDS) do
    speeds[i] = { speed, speed .. "x" }
  end
  w.speedDrop = RF.Widgets.CreateDropdown(toolbar, {
    width = 66, options = speeds, onChange = Reminders.Engine.SetSimSpeed,
  })
  w.speedDrop:SetPoint("RIGHT", w.simBtn, "LEFT", -4, 0)
  w.speedDrop:SetValue(Reminders.Engine.GetSimSpeed(), true)
  RF.Widgets.AttachTooltip(w.speedDrop, "Speed of Simulate",
    "The voice speaks up to 2x, countdown numbers only at 1x. Sound files always play.")

  buildStrip(footer)
  buildOrphans()

  local ghostHost = CreateFrame("Frame", nil, ui.cursorHost)
  ghostHost:SetAllPoints(ui.cursorHost)
  w.ghost = Canvas.NewGhost(ghostHost)
  w.guide = mark(ui.cursorHost, 1, 1, 0.22, 0.74, 0.97, 1)
  w.headLine = mark(ui.cursorHost, 2, 1, 0.98, 0.75, 0.14, 1)
  -- One frame per tag, so a tag's text can't show through the box over it: the
  -- cursor's time at the bottom, then the marker's, then the drag's.
  w.headHost, w.badgeHost = tagLayer(1), tagLayer(2)
  w.headTag = mark(w.headHost, HEAD_W, 18, 0.98, 0.75, 0.14, 1)
  w.headText = darkText(w.headHost, w.headTag)
  w.badge = mark(w.badgeHost, 60, 18, 0.22, 0.74, 0.97, 1)
  w.badgeText = darkText(w.badgeHost, w.badge)

  Edit.Resized()

  local ruler = host.ruler
  w.ruler = ruler
  ruler:EnableMouse(true)
  ruler:SetScript("OnMouseDown", function(_, mouseButton)
    local x = host.pointer()
    if mouseButton == "LeftButton" and x and not simulating and not drag then
      scrubbing = true
      setHead(x)
      ruler:SetScript("OnUpdate", onScrub)
    end
  end)
  ruler:SetScript("OnMouseUp", function()
    if scrubbing then
      stopScrub()
    end
  end)

  -- Runs only while a simulation does.
  w.player = CreateFrame("Frame", nil, ui.frame)

  local frame = ui.frame
  frame:SetScript("OnKeyDown", onKeyDown)
  frame:SetScript("OnKeyUp", onKeyUp)
  releaseKeys() -- setting a key script turns the keyboard on
  -- Every show, Alt-Z's too (which hides without closing us for good).
  frame:HookScript("OnShow", Edit.Open)

  RF.RegisterCallback("LIVE_TEST_CHANGED", Edit, function(_, running)
    if not running then
      simulationEnded()
    end
  end)
end

function Edit.Frames()
  return w
end

return Edit
