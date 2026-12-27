-- [RoomForty_Reminders] The model behind `/rf timeline` (Wave 6.1b — Pure Lua 5.1).
--
-- Lanes, time <-> pixels, snapping, row stacking, edits and undo. No frames here:
-- the window draws what `Build` returns and calls the edit functions, then builds
-- again (a model and its lines go stale with any edit).
--
-- Edits go to the raider's personal layer through PlanMerge, which stamps `rev`.
-- Reloading the Engine is the window's job.

local RF = _G.RoomForty
local Reminders = RF.GetModule("Reminders") or RF.RegisterModule("Reminders", {})
local TimelineModel = {}
Reminders.TimelineModel = TimelineModel

local FIRST_TIME = -20
local END_MARGIN = 15
-- As early as a line can be dragged: the longest pull timer (`/rf pull`), before
-- which it could never play.
local EARLIEST_TIME = -60
TimelineModel.EARLIEST_TIME = EARLIEST_TIME
local DEFAULT_LENGTH = 600
local PRE_PULL_MARGIN = 5
local DEFAULT_WIDTH = 600
local MAX_PPS = 40 -- closest zoom: 0.1 s is 4 px
local TICK_STEPS = { 1, 5, 10, 15, 30, 60 }
local TICK_PIXELS = 50
local MAGNET_SECONDS = 1.5
local MAGNET_PIXELS = 6
local HISTORY_CAP = 100
local TEXT_CAP = 200 -- characters of override text; the server refuses all over 500
TimelineModel.TEXT_CAP = TEXT_CAP

local function round1(t)
  return math.floor(t * 10 + 0.5) / 10
end

local function round3(t)
  return math.floor(t * 1000 + 0.5) / 1000
end

local function copy(t)
  local out = {}
  if type(t) == "table" then
    for k, v in pairs(t) do
      out[k] = v
    end
  end
  return out
end

-- ---- View: time <-> pixels -------------------------------------------------
--
-- `from` is the time at x = 0 and `pps` the pixels per second.

local function clampView(view)
  local fit = view.width / (view.maxT - view.minT)
  view.pps = math.max(fit, math.min(view.pps, math.max(MAX_PPS, fit)))
  view.from = math.max(view.minT, math.min(view.from, view.maxT - view.width / view.pps))
  return view
end

--- Show the whole range.
function TimelineModel.Fit(view)
  view.from = view.minT
  view.pps = view.width / (view.maxT - view.minT)
  return view
end

--- `opts`: `width` in pixels, `minT`, `maxT` (a model's). Starts fitted.
function TimelineModel.NewView(opts)
  opts = opts or {}
  local minT = tonumber(opts.minT) or FIRST_TIME
  local width = tonumber(opts.width) or DEFAULT_WIDTH
  return TimelineModel.Fit({
    width = math.max(1, width),
    minT = minT,
    maxT = math.max(minT + 1, tonumber(opts.maxT) or DEFAULT_LENGTH),
  })
end

function TimelineModel.TimeToX(view, t)
  return (t - view.from) * view.pps
end

function TimelineModel.XToTime(view, x)
  return view.from + x / view.pps
end

--- Zoom by `factor` (> 1 is closer), keeping the time under `x` where it is.
function TimelineModel.ZoomAt(view, x, factor)
  local t = TimelineModel.XToTime(view, x)
  view.pps = view.pps * factor
  clampView(view)
  view.from = t - x / view.pps
  return clampView(view)
end

--- Drag the content by `dx` pixels: a positive `dx` brings earlier times into view.
function TimelineModel.Pan(view, dx)
  view.from = view.from - dx / view.pps
  return clampView(view)
end

--- Seconds between ruler labels at this zoom.
function TimelineModel.TickStep(view)
  for i = 1, #TICK_STEPS do
    if TICK_STEPS[i] * view.pps >= TICK_PIXELS then
      return TICK_STEPS[i]
    end
  end
  return TICK_STEPS[#TICK_STEPS]
end

-- First index whose value is >= t (`#list + 1` when none is).
local function lowerBound(list, t)
  local lo, hi = 1, #list + 1
  while lo < hi do
    local mid = math.floor((lo + hi) / 2)
    if list[mid] < t then
      lo = mid + 1
    else
      hi = mid
    end
  end
  return lo
end

--- First and last index of the sorted `times` inside the view (first > last: none).
function TimelineModel.VisibleRange(times, view)
  local to = view.from + view.width / view.pps
  return lowerBound(times, view.from - 1e-6), lowerBound(times, to + 1e-6) - 1
end

--- Where a dragged time lands: a nearby boss cast, else the 0.5 s grid; 0.1 s with
--- `opts.free`. The magnet needs `opts.view` (or `opts.pps`) for its pixel limit.
--- Returns the time, and the cast time when it snapped to one.
function TimelineModel.Snap(t, castTimes, opts)
  opts = opts or {}
  if opts.free then
    return round1(t)
  end
  local pps = opts.pps or (opts.view and opts.view.pps)
  local reach = pps and math.min(MAGNET_SECONDS, MAGNET_PIXELS / pps) or MAGNET_SECONDS
  if type(castTimes) == "table" and #castTimes > 0 then
    local i = lowerBound(castTimes, t)
    local best, after = castTimes[i - 1], castTimes[i]
    if not best or (after and after - t < t - best) then
      best = after
    end
    if math.abs(best - t) <= reach then
      return round1(best), best
    end
  end
  return math.floor(t * 2 + 0.5) / 2
end

--- Greedy sub-rows for `items` (`{ x, w }`), at least `gap` pixels apart. Returns
--- the row of each item (by index in `items`) and the number of rows.
function TimelineModel.StackRows(items, gap)
  gap = gap or 2
  local order, rows, ends = {}, {}, {}
  for i = 1, #items do
    order[i] = i
  end
  table.sort(order, function(a, b)
    if items[a].x ~= items[b].x then
      return items[a].x < items[b].x
    end
    return a < b
  end)
  for i = 1, #order do
    local item = items[order[i]]
    local row = 1
    while ends[row] and ends[row] + gap > item.x do
      row = row + 1
    end
    ends[row] = item.x + item.w
    rows[order[i]] = row
  end
  return rows, #ends
end

-- ---- Build ------------------------------------------------------------------

-- Whether the timeline lists phase `n`. A wipe's has only the phases it reached.
local function hasPhase(phases, n)
  for i = 1, #phases do
    if phases[i].n == n then
      return true
    end
  end
  return false
end

local function buildPhases(timeline, duration)
  local phases = {}
  if type(timeline) == "table" and type(timeline.phases) == "table" then
    for i = 1, #timeline.phases do
      local p = timeline.phases[i]
      if type(p) == "table" and type(p.n) == "number" and type(p.t) == "number" then
        phases[#phases + 1] = { n = p.n, t = p.t, label = p.label, stage = p.stage }
      end
    end
  end
  table.sort(phases, function(a, b)
    return a.t < b.t
  end)
  for i = 1, #phases do
    phases[i].endT = phases[i + 1] and phases[i + 1].t or math.max(phases[i].t, duration)
  end
  return phases
end

-- One lane per boss ability that was cast (`casts` entries are `{ t, spellId }`),
-- ordered by first cast, plus every cast time once.
local function buildAbilities(timeline)
  local lanes, byId, castTimes, seen = {}, {}, {}, {}
  local casts = type(timeline) == "table" and type(timeline.casts) == "table" and timeline.casts or {}
  for i = 1, #casts do
    local c = casts[i]
    local t = type(c) == "table" and tonumber(c[1]) or nil
    local spellId = t and tonumber(c[2]) or nil
    if spellId then
      local lane = byId[spellId]
      if not lane then
        local info = Reminders.PlanMerge.LookupById(timeline.abilities, spellId) or {}
        local name = info.name
        if type(name) ~= "string" or name == "" then
          name = "Spell #" .. spellId
        end
        lane = { spellId = spellId, name = name, kind = info.kind, casts = {} }
        byId[spellId] = lane
        lanes[#lanes + 1] = lane
      end
      lane.casts[#lane.casts + 1] = t
      if not seen[t] then
        seen[t] = true
        castTimes[#castTimes + 1] = t
      end
    end
  end
  for i = 1, #lanes do
    table.sort(lanes[i].casts)
  end
  table.sort(lanes, function(a, b)
    if a.casts[1] ~= b.casts[1] then
      return a.casts[1] < b.casts[1]
    end
    return a.spellId < b.spellId
  end)
  table.sort(castTimes)
  return lanes, castTimes
end

-- Edits whose plan line is gone. A pasted plan block has no cooldown ids to compare.
local function findOrphans(plan, bucket)
  local orphans = {}
  if type(plan) ~= "table" or plan.reminders ~= nil or type(bucket) ~= "table" or type(bucket.overrides) ~= "table" then
    return orphans
  end
  local known = {}
  for id in pairs(type(plan.cds) == "table" and plan.cds or {}) do
    known["cd:" .. tostring(id)] = true
  end
  for id in pairs(type(plan.notes) == "table" and plan.notes or {}) do
    known["note:" .. tostring(id)] = true
  end
  for id, ov in pairs(bucket.overrides) do
    local key = tostring(id)
    if (string.match(key, "^cd:") or string.match(key, "^note:")) and not known[key] then
      -- Cleaned as an edit is, so an entry with nothing in it isn't listed: it
      -- plays nothing, and Dismiss would find nothing to undo.
      local fields = Reminders.PlanMerge.CleanOverride(ov)
      if fields then
        orphans[#orphans + 1] = { id = key, fields = fields }
      end
    end
  end
  table.sort(orphans, function(a, b)
    return a.id < b.id
  end)
  return orphans
end

--- Everything the window shows for one boss. `opts`: `db`, `bossKey` (needed with
--- no plan), `roster`. Lines are `CompilePlan` entries, hidden ones included, plus:
--- `readOnly`; `sharedPaste`, an untagged pasted line (an edit changes it for every
--- boss without a plan); and `phaseMissing`, a line whose phase the timeline doesn't
--- have (its `absT` is only where it is drawn, not when it will happen).
function TimelineModel.Build(plan, timeline, identity, opts)
  opts = opts or {}
  local PlanMerge = Reminders.PlanMerge
  local db = opts.db or (RF.Profile and RF.Profile.GetDB()) or {}
  local bossKey = opts.bossKey or (plan and PlanMerge.BossKey(plan.encounterId, plan.difficultyId)) or "0-16"
  local _, all = PlanMerge.CompilePlan(plan, timeline, identity or RF.GetPlayerIdentity(), {
    db = db,
    bossKey = bossKey,
    roster = opts.roster,
    includeShared = true,
    includeHidden = true,
  })
  local duration = type(timeline) == "table" and tonumber(timeline.duration) or 0
  local abilities, castTimes = buildAbilities(timeline)
  local phases = buildPhases(timeline, duration)
  local bucket = type(db.personalReminders) == "table" and db.personalReminders[bossKey] or nil
  -- A pushed note's ids are positions (`paste-1`): after the next push an edit
  -- would land on another line.
  local pushed = type(plan) == "table" and plan.reminders ~= nil
  local mine, own, others = {}, {}, {}
  local first, last = 0, castTimes[#castTimes] or 0
  for i = 1, #all do
    local line = all[i]
    first, last = math.min(first, line.absT), math.max(last, line.absT)
    line.bucketKey = line.bucketKey or bossKey
    line.sharedPaste = line.bucketKey ~= bossKey or nil
    line.phaseMissing = ((line.ph or 1) > 1 and not hasPhase(phases, line.ph)) or nil
    -- A pasted note carries the whole raid's lines: only yours are yours to edit.
    if line.kind == "personal" and (line.source ~= "paste" or line.isMine) then
      own[#own + 1] = line
    elseif line.kind ~= "personal" and line.isMine then
      line.readOnly = pushed or nil
      mine[#mine + 1] = line
    else
      line.readOnly = true
      others[#others + 1] = line
    end
  end

  return {
    bossKey = bossKey,
    db = db,
    plan = plan,
    timeline = timeline,
    duration = duration,
    minT = first < FIRST_TIME and math.floor(first) - PRE_PULL_MARGIN or FIRST_TIME,
    maxT = timeline and math.max(duration, last) + END_MARGIN or math.max(DEFAULT_LENGTH, last + END_MARGIN),
    phases = phases,
    abilities = abilities,
    castTimes = castTimes,
    mine = mine,
    own = own,
    others = others,
    orphans = findOrphans(plan, bucket),
  }
end

-- ---- Edits ------------------------------------------------------------------
--
-- A line is edited in the bucket it is stored in (`bucketKey`: the boss's, or
-- the untagged paste's); new lines go to the boss's.
--
-- A record holds one line's override and own entry, before and after. Undo and
-- redo change that line back, only while it is still as the edit left it and
-- nothing has been cleared since. Nothing else in the bucket is touched.

local function same(a, b)
  if type(a) ~= "table" or type(b) ~= "table" then
    return a == b
  end
  for k, v in pairs(a) do
    if not same(v, b[k]) then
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

local function capture(db, key, id)
  local PlanMerge = Reminders.PlanMerge
  local custom, index = PlanMerge.GetCustom(key, id, db)
  return { override = PlanMerge.GetOverride(key, id, db), custom = custom, index = index }
end

local function apply(db, key, id, state)
  local PlanMerge = Reminders.PlanMerge
  if not same(PlanMerge.GetOverride(key, id, db), state.override) then
    PlanMerge.ReplaceOverride(key, id, state.override, db)
  end
  local custom = PlanMerge.GetCustom(key, id, db)
  if same(custom, state.custom) then
    return
  end
  if not state.custom then
    PlanMerge.RemoveCustom(key, id, db)
  elseif not custom then
    PlanMerge.RestoreCustom(key, state.custom, state.index, db)
  else
    local changes = {}
    for k, v in pairs(state.custom) do
      if not same(custom[k], v) then
        changes[k] = v
      end
    end
    for k in pairs(custom) do
      if state.custom[k] == nil then
        changes[k] = PlanMerge.REMOVE
      end
    end
    PlanMerge.UpdateCustom(key, id, changes, db)
  end
end

local function newRecord(model, key, id, label, before)
  local after = capture(model.db, key, id)
  local entry = after.custom or before.custom
  local source = entry and entry.source
  return {
    historyKey = model.bossKey,
    bucketKey = key,
    db = model.db,
    id = id,
    label = label,
    before = before,
    after = after,
    source = source,
    clears = Reminders.PlanMerge.ClearStamp(key, source),
  }
end

local function commit(model, key, id, label, before, after)
  -- Kept as it would be written: an old override can hold fields a write drops, and
  -- redo would then find the line "changed".
  before = { override = Reminders.PlanMerge.CleanOverride(before.override), custom = before.custom, index = before.index }
  if same(before.override, after.override) and same(before.custom, after.custom) then
    return nil, "no_change"
  end
  apply(model.db, key, id, after)
  return newRecord(model, key, id, label, before)
end

-- The stored state of a line that may be edited, and whether it is the raider's own.
local function editable(model, line)
  if type(line) ~= "table" or line.id == nil then
    return nil, "no_line"
  end
  local own = line.kind == "personal"
  if line.readOnly or (not own and not line.isMine) then
    return nil, "read_only"
  end
  local state = capture(model.db, line.bucketKey or model.bossKey, line.id)
  if own and not state.custom then
    return nil, "gone"
  end
  return state, own
end

local function isTime(t)
  return type(t) == "number" and t == t and t ~= math.huge and t ~= -math.huge
end

-- Move an entry `delta` seconds and keep its phase. `pt` and `t` go together, so
-- whichever `resolveTiming` reads stays right. A phase line stops at its phase start.
local function shift(entry, delta)
  local pt, at = tonumber(entry.pt), tonumber(entry.t)
  if (tonumber(entry.ph) or 1) > 1 then
    pt = pt or at or 0
    at = at or pt
    local newPt = math.max(0, round3(pt + delta))
    entry.pt, entry.t = newPt, math.max(0, round3(at + newPt - pt))
    entry.prePull = false
  else
    local t = round3((at or pt or 0) + delta)
    entry.t, entry.pt, entry.prePull = t, t, t < 0
  end
end

-- Write `T` (seconds from the pull) into an own or pasted entry the way
-- `resolveTiming` in PlanMerge reads it back: in the phase under `T`. `drawn` is
-- where the line is now.
local function anchor(model, entry, T, drawn)
  local phases = model.phases
  -- A pasted line stores its phase as notes number them.
  local pasted = entry.source == "paste"
  local ph = tonumber(entry.ph) or 1
  if pasted then
    ph = Reminders.PlanMerge.PhaseOfNote(phases, ph)
  end
  -- A phase the timeline doesn't have (not reached, or boss mod phases only) can't
  -- be placed by time: the line keeps it and moves as far as it was dragged.
  if ph > 1 and (#phases < 2 or not hasPhase(phases, ph)) then
    entry.timer = "phase"
    shift(entry, T - (drawn or tonumber(entry.t) or tonumber(entry.pt) or 0))
    return
  end
  entry.prePull = T < 0
  if T >= 0 and #phases > 1 then
    local n, start = 1, 0
    for i = 1, #phases do
      if phases[i].t <= T then
        n, start = pasted and phases[i].stage or phases[i].n, phases[i].t
      end
    end
    entry.timer, entry.ph, entry.pt = "phase", n, round3(T - start)
  else
    entry.timer, entry.ph, entry.pt = "pull", 1, T
  end
  -- `t` is the absolute time: where the line is drawn if its phase goes missing.
  entry.t = T
end

--- `T` held to where `line` can go. A plan line keeps its phase, so it can't go
--- before `pt` reaches 0 (its phase start, or the pull); only a line the plan has
--- before the pull can be moved there. A line of your own that keeps its phase (see
--- `anchor`, or another boss's) stops at the phase start too. Nothing goes before
--- `EARLIEST_TIME`; a line already earlier stays where it is at the least.
function TimelineModel.ClampTime(model, line, T)
  T = math.max(T, math.min(EARLIEST_TIME, line.absT))
  if line.kind ~= "personal" then
    if line.baseAbsT >= 0 then
      return math.max(T, 0, line.baseAbsT - (line.base.pt or 0))
    end
  elseif (line.ph or 1) > 1 and (line.phaseMissing or line.sharedPaste or #model.phases < 2) then
    return math.max(T, line.baseAbsT - (line.base.pt or 0))
  end
  return T
end

local function planOffset(line, T)
  local offset = round1(T - line.baseAbsT)
  if offset == 0 then
    return nil
  end
  return offset
end

-- The first TEXT_CAP characters, never cutting one in half.
local function capText(s)
  local _, cut = Reminders.NoteParser.CharCount(s, TEXT_CAP)
  return cut
end

-- What you can change on a plan line: all it looks and sounds like, and the one spec
-- it is for. Yours alone: the plan stays as it is.
local PLAN_FIELDS = { tag = true, glowOff = true }
for _, field in ipairs(Reminders.PlanMerge.CONTENT_FIELDS) do
  PLAN_FIELDS[field] = true
end
local FLAGS = { hidden = true, muted = true }
local FIXED = { id = true, source = true, at = true, kind = true, baseRev = true, t = true, pt = true, ph = true, timer = true, prePull = true, edited = true }

local function edit(model, line, label, fields)
  local before, own = editable(model, line)
  if not before then
    return nil, own
  end
  local PlanMerge = Reminders.PlanMerge
  local override = copy(before.override)
  local custom = own and copy(before.custom) or before.custom
  for k, v in pairs(fields) do
    if v == PlanMerge.REMOVE then
      v = nil
    end
    if k == "time" then
      -- handled below
    elseif FLAGS[k] then
      -- Plan lines keep these in the override, your own lines on the entry.
      if own then
        custom[k], override[k] = v == true or nil, nil
      else
        override[k] = v == true or nil
      end
    elseif own then
      if not FIXED[k] then
        custom[k] = PlanMerge.Storable(v)
        if v ~= nil and custom[k] == nil then
          return nil, "bad_value"
        end
        -- An override would win over the entry: the entry now says it all.
        override[k] = nil
      end
    elseif PLAN_FIELDS[k] then
      -- Back to what the plan says (or empty, which the plan's value covers).
      -- An empty sound is kept when the plan has one: it says none.
      local silent = k == "soundName" and v == "" and line.base.soundName ~= nil
      if not silent and (v == "" or same(v, line.base[k])) then
        v = nil
      elseif (k == "text" or k == "ttsText") and type(v) == "string" then
        v = capText(v)
      end
      if v ~= nil and not PlanMerge.CleanOverride({ [k] = v }) then
        return nil, "bad_value"
      end
      override[k] = v
    end
  end
  local T = fields.time
  if T ~= nil then
    if not isTime(T) then
      return nil, "bad_time"
    end
    T = TimelineModel.ClampTime(model, line, round1(T))
    if not own then
      override.offset = planOffset(line, T)
    elseif T ~= round3(line.absT) then
      -- From `baseAbsT`: an old offset is dropped, so it mustn't be counted.
      if (line.bucketKey or model.bossKey) ~= model.bossKey then
        -- Another boss's timeline must not decide its phase.
        shift(custom, T - line.baseAbsT)
      else
        anchor(model, custom, T, line.baseAbsT)
      end
      override.offset = nil
    end
  end
  -- Marked so an edited paste is never dropped as a repeat of a plan line. Hiding or
  -- muting it is not an edit: it stays a copy of that line.
  if own and custom.source == "paste" then
    local now, was = copy(custom), copy(before.custom)
    for k in pairs(FLAGS) do
      now[k], was[k] = nil, nil
    end
    if not same(now, was) then
      custom.edited = true
    end
  end
  return commit(model, line.bucketKey or model.bossKey, line.id, label, before, {
    override = PlanMerge.CleanOverride(override),
    custom = custom,
    index = before.index,
  })
end

--- Each edit returns an undo record for `History:Push`, or nil and why not:
--- "no_change", "read_only" (a teammate's line), "gone", "bad_time", "bad_value".

--- Move a line to `targetT` seconds from the pull.
function TimelineModel.Retime(model, line, targetT)
  if targetT == nil then
    return nil, "bad_time"
  end
  return edit(model, line, "Move", { time = targetT })
end

--- Change several things as one step: everything a reminder has, plus `time`,
--- `hidden` and `muted`. `PlanMerge.REMOVE` drops a field; on a plan line it goes
--- back to the plan's.
function TimelineModel.SetFields(model, line, fields)
  return edit(model, line, "Edit", fields)
end

function TimelineModel.SetHidden(model, line, hidden)
  return edit(model, line, hidden and "Hide" or "Show", { hidden = hidden == true })
end

function TimelineModel.SetMuted(model, line, muted)
  return edit(model, line, muted and "Mute" or "Unmute", { muted = muted == true })
end

function TimelineModel.ResetToPlan(model, line)
  local before, own = editable(model, line)
  if not before then
    return nil, own
  end
  if own then
    return nil, "not_plan"
  end
  return commit(model, line.bucketKey or model.bossKey, line.id, "Reset to plan", before, {})
end

local function addEntry(model, entry, T, label)
  if not isTime(T) then
    return nil, "bad_time"
  end
  for _, v in pairs(entry) do
    if Reminders.PlanMerge.Storable(v) == nil then
      return nil, "bad_value"
    end
  end
  anchor(model, entry, round1(T))
  local id = Reminders.PlanMerge.AddCustom(model.bossKey, entry, model.db)
  if not id then
    return nil, "no_bucket"
  end
  return newRecord(model, model.bossKey, id, label, {})
end

--- Add a reminder of your own at `T`. The new id is `record.id`.
function TimelineModel.Add(model, fields, T)
  local entry = {}
  for k, v in pairs(fields or {}) do
    if not FIXED[k] then
      entry[k] = v
    end
  end
  return addEntry(model, entry, T, "Add")
end

--- A new reminder of your own at `T`, copied from your plan line or own line.
function TimelineModel.Duplicate(model, line, T)
  local before, own = editable(model, line)
  if not before then
    return nil, own
  end
  local entry = {}
  if own then
    for k, v in pairs(before.custom) do
      if not FIXED[k] and not FLAGS[k] then
        entry[k] = v
      end
    end
    for k in pairs(PLAN_FIELDS) do
      if k ~= "tag" and before.override and before.override[k] ~= nil then
        entry[k] = before.override[k]
      end
    end
    -- A note's target says who it was written for; your copy is for you.
    if before.custom.source == "paste" then
      entry.tag = nil
    end
  else
    for _, field in ipairs(Reminders.PlanMerge.CONTENT_FIELDS) do
      entry[field] = line[field]
    end
    entry.ttsDisabled = line.ttsDisabled or nil
    entry.tag = line.onlyTag
  end
  -- A text that is only the spell's name is left out, so the copy follows its spell.
  if entry.spellId and entry.text == Reminders.PlanMerge.SpellName(entry.spellId) then
    entry.text = nil
  end
  -- Only used when there are no phase times to place the copy by.
  entry.ph, entry.pt, entry.t = line.ph, line.pt, line.absT
  return addEntry(model, entry, T, "Copy")
end

--- Delete one of your own (added or pasted) lines, and any edit kept for it.
function TimelineModel.Remove(model, line)
  local before, own = editable(model, line)
  if not before then
    return nil, own
  end
  if not own then
    return nil, "not_own"
  end
  return commit(model, line.bucketKey or model.bossKey, line.id, "Delete", before, {})
end

--- Drop your edit to a line the plan no longer has.
function TimelineModel.DismissOrphan(model, id)
  for i = 1, #model.orphans do
    if model.orphans[i].id == id then
      return commit(model, model.bossKey, id, "Dismiss", capture(model.db, model.bossKey, id), {})
    end
  end
  return nil, "not_orphan"
end

-- ---- Undo / redo, per boss ----------------------------------------------------

local History = {}
History.__index = History

function TimelineModel.History()
  return setmetatable({ undo = {}, redo = {} }, History)
end

local function push(stacks, record)
  local stack = stacks[record.historyKey] or {}
  stacks[record.historyKey] = stack
  stack[#stack + 1] = record
  if #stack > HISTORY_CAP then
    table.remove(stack, 1)
  end
end

--- Remember an edit (nil is ignored, so an edit call can be passed straight in).
function History:Push(record)
  if not record then
    return nil
  end
  push(self.undo, record)
  self.redo[record.historyKey] = nil
  return record
end

-- Returns true and the label; or false and "empty", "gone" or "changed". A record
-- that can no longer be applied is dropped.
local function step(from, to, bossKey, expectedSide, targetSide)
  local stack = from[bossKey]
  local record = stack and table.remove(stack)
  if not record then
    return false, "empty"
  end
  local now = capture(record.db, record.bucketKey, record.id)
  local expected = record[expectedSide]
  if record.clears ~= Reminders.PlanMerge.ClearStamp(record.bucketKey, record.source)
    or (expected.custom and not now.custom)
    or (expected.override and not now.override) then
    return false, "gone"
  end
  if not same(now.override, expected.override) or not same(now.custom, expected.custom) then
    return false, "changed"
  end
  apply(record.db, record.bucketKey, record.id, record[targetSide])
  push(to, record)
  return true, record.label
end

function History:Undo(bossKey)
  return step(self.undo, self.redo, bossKey, "after", "before")
end

function History:Redo(bossKey)
  return step(self.redo, self.undo, bossKey, "before", "after")
end

--- The line (`id`, `bucketKey`) that the next "Undo" or "Redo" would take away, or nil.
function History:LineLost(method, bossKey)
  local undo = method == "Undo"
  local stack = (undo and self.undo or self.redo)[bossKey]
  local record = stack and stack[#stack]
  if not record then
    return nil
  end
  local now, target = record.after, record.before
  if not undo then
    now, target = target, now
  end
  return now.custom and not target.custom and { id = record.id, bucketKey = record.bucketKey } or nil
end

--- The label of what Undo would reverse, or nil.
function History:CanUndo(bossKey)
  local stack = self.undo[bossKey]
  return stack and stack[#stack] and stack[#stack].label or nil
end

function History:CanRedo(bossKey)
  local stack = self.redo[bossKey]
  return stack and stack[#stack] and stack[#stack].label or nil
end

return TimelineModel
