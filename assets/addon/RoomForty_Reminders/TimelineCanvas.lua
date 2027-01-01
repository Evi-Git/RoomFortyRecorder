-- [RoomForty_Reminders] The `/tk timeline` canvas (Wave 6.1b part b1): where
-- everything goes, and how it is drawn.
--
-- The first half is pure (no frames, tested headlessly); the renderer at the end
-- draws only what is in view, from pools. Content coordinates are `x = t * pps`
-- (negative before the pull) and `y` from the top of the first row. The view's
-- `from` and the scroll offset are only applied when drawing and pointing.

local RF = _G.RoomForty
local Reminders = RF.GetModule("Reminders") or RF.RegisterModule("Reminders", {})
local Canvas = {}
Reminders.TimelineCanvas = Canvas

Canvas.NAMES_W = 248
Canvas.LANES_W = 908 -- the window shell's body is 4 px narrower than the window
Canvas.ROW_H = 28
Canvas.SECTION_H = 24
Canvas.RULER_H = 26
Canvas.HEAD_W = 46 -- the start point's tag on the ruler

local ROW_H, SECTION_H, NAMES_W, HEAD_W = Canvas.ROW_H, Canvas.SECTION_H, Canvas.NAMES_W, Canvas.HEAD_W
local MERGE_PX = 3
local MAX_PPS = 40 -- the closest zoom (TimelineModel)
local MIN_BAR_W = 2
local PAIR_SECONDS = 20 -- a longer wait means the cast was stopped
local TICK_PX = 6 -- ticks closer together than this aren't drawn
local HIT_SLOP = 2
local CHIP_GAP = 2
local CHIP_H = 22
local CHIP_ICON_W = 20
local CHIP_CHAR_W = 6.2
local CHIP_TEXT_MAX = 130

local KIND_LABEL = {
  raid = "Raid damage", tank = "Tank hit", soak = "Soak / adds",
  debuff = "Debuff", move = "Movement", other = "Other",
}

-- ---- Text and time ----------------------------------------------------------

--- `m:ss`, or `m:ss.s` with `tenths`; negative before the pull.
function Canvas.FormatTime(t, tenths)
  local scale = tenths and 10 or 1
  local units = math.floor(math.abs(t) * scale + 0.5)
  local sign = (t < 0 and units > 0) and "-" or ""
  local secs = units / scale
  local m = math.floor(secs / 60)
  if tenths then
    return string.format("%s%d:%04.1f", sign, m, secs - m * 60)
  end
  return string.format("%s%d:%02d", sign, m, secs - m * 60)
end

--- The spell's name, "Spell #id" when the client won't say, nil with no id.
function Canvas.SpellName(spellId)
  if not spellId then
    return nil
  end
  if type(C_Spell) == "table" and type(C_Spell.GetSpellName) == "function" then
    local ok, name = pcall(C_Spell.GetSpellName, spellId)
    if ok and type(name) == "string" and not RF.IsSecret(name) and name ~= "" then
      return name
    end
  end
  return "Spell #" .. spellId
end

--- The spell's or the item's name, nil with neither.
function Canvas.SourceName(spellId, itemId)
  return Canvas.SpellName(spellId) or (Reminders.PlanMerge.ItemName(itemId))
end

--- What a line says: its text with icons and spell names filled in, else the spell.
function Canvas.LineText(line)
  local text = line.text
  if type(text) ~= "string" or RF.IsSecret(text) then
    text = ""
  end
  if text ~= "" and Reminders.NoteParser then
    text = Reminders.NoteParser.FormatText(text)
  end
  if text == "" then
    text = Canvas.SourceName(line.spellId, line.itemId) or "Reminder"
  end
  return text
end

--- Pixels a chip needs: the icon, then the text up to a limit (the rest is cut off).
function Canvas.ChipWidth(text)
  local plain = string.gsub(text or "", "|c%x%x%x%x%x%x%x%x", "")
  plain = string.gsub(plain, "|r", "")
  plain = string.gsub(plain, "|T[^|]*|t", "  ")
  local chars = Reminders.NoteParser.CharCount(plain)
  return CHIP_ICON_W + math.min(math.floor(chars * CHIP_CHAR_W) + 8, CHIP_TEXT_MAX)
end

--- The phase `t` falls in, or nil before the first one.
function Canvas.PhaseAt(phases, t)
  local found = nil
  for i = 1, #(phases or {}) do
    if phases[i].t <= t then
      found = phases[i]
    end
  end
  return found
end

function Canvas.PhaseName(phase)
  local label = phase.label
  if type(label) == "string" and not RF.IsSecret(label) and label ~= "" then
    return label
  end
  return "Phase " .. phase.n
end

-- ---- Who a line is for -------------------------------------------------------

local CLASS_NAMES = {
  WARRIOR = "Warrior", PALADIN = "Paladin", HUNTER = "Hunter", ROGUE = "Rogue", PRIEST = "Priest",
  DEATHKNIGHT = "Death Knight", SHAMAN = "Shaman", MAGE = "Mage", WARLOCK = "Warlock", MONK = "Monk",
  DRUID = "Druid", DEMONHUNTER = "Demon Hunter", EVOKER = "Evoker",
}
-- Note `who` codes and `tag:` words that mean more than one raider.
local GROUP_NAMES = {
  all = "Everyone", everyone = "Everyone", tank = "Tanks", healer = "Healers", dps = "DPS",
  damager = "DPS", melee = "Melee", ranged = "Ranged",
}

local function specName(specId)
  if type(GetSpecializationInfoByID) == "function" then
    local ok, _, name, _, _, _, classToken = pcall(GetSpecializationInfoByID, specId)
    if ok and type(name) == "string" and not RF.IsSecret(name) then
      return CLASS_NAMES[classToken] and (name .. " " .. CLASS_NAMES[classToken]) or name
    end
  end
  return "One spec"
end

local function groupName(code)
  local low = string.lower(code)
  local group = string.match(low, "^g([1-8])$") or string.match(low, "^group([1-8])$")
  if group then
    return "Group " .. group
  end
  local class = string.match(code, "^class:(.*)$")
  if class then
    return CLASS_NAMES[string.upper(class)] or "A class"
  end
  -- A bare number is NSRT's: 1 to 13 a class, above that a spec.
  local number = tonumber(string.match(code, "^spec:(%d+)$") or code)
  if number then
    for token, id in pairs(RF.CLASS_ID_BY_TOKEN) do
      if id == number then
        return CLASS_NAMES[token]
      end
    end
    return specName(number)
  end
  return GROUP_NAMES[low]
end

--- The name to show for who a line is for (`whoLabel` in plans/export.ts), and the
--- class token when it is one raider of the plan.
function Canvas.Who(model, line)
  local owner = RF.SafeString(line.ownerName, "Everyone")
  if line.ownerClass then
    return owner, line.ownerClass
  end
  local rows = model.plan and model.plan.rows
  local id = string.match(owner, "^row:(.+)$")
  if id then
    local row = rows and rows[id]
    if type(row) == "table" then
      return RF.SafeString(row.name, "A raider"), row.class
    end
    return "A raider"
  end
  local names = {}
  for word in string.gmatch(owner, "%S+") do
    names[#names + 1] = groupName(word) or word
  end
  return #names > 0 and table.concat(names, ", ") or "Everyone"
end

-- ---- Boss casts -------------------------------------------------------------

-- How long a cast lasts after it lands: the end, and when it ticks. Nil for a hit.
local function lasting(cast, t)
  local long = type(cast[4]) == "table" and cast[4] or nil
  local e = long and tonumber(long.e) or nil
  if not e or e <= t then
    return nil
  end
  local ticks = {}
  for i = 1, type(long.ticks) == "table" and #long.ticks or 0 do
    ticks[#ticks + 1] = tonumber(long.ticks[i])
  end
  return e, #ticks > 0 and ticks or nil
end

--- Each ability's casts as bars `{ t, c, e, n, ticks }` by spell id, sorted by `t`. A
--- start entry (third value 1) and the success that follows it are one bar; anything
--- else is a point. It lands at `c`; `e` is later only when it lasts (a channel, a
--- ground effect), and `ticks` are the times it hits until then.
function Canvas.CastSpans(timeline)
  local casts = type(timeline) == "table" and type(timeline.casts) == "table" and timeline.casts or {}
  local list = {}
  for i = 1, #casts do
    local c = casts[i]
    local t = type(c) == "table" and tonumber(c[1]) or nil
    local spellId = t and tonumber(c[2]) or nil
    if spellId then
      local start = c[3] == 1
      local e, ticks
      if not start then
        e, ticks = lasting(c, t)
      end
      list[#list + 1] = { t = t, spellId = spellId, start = start, e = e, ticks = ticks }
    end
  end
  table.sort(list, function(a, b)
    if a.t ~= b.t then
      return a.t < b.t
    end
    return a.start and not b.start
  end)
  local bySpell, open = {}, {}
  for i = 1, #list do
    local cast = list[i]
    local spans = bySpell[cast.spellId] or {}
    bySpell[cast.spellId] = spans
    local waiting = open[cast.spellId] or {}
    open[cast.spellId] = waiting
    local begun = nil
    while not cast.start and not begun and #waiting > 0 do
      local span = table.remove(waiting)
      if cast.t - span.t <= PAIR_SECONDS then
        begun = span
      end
    end
    if begun then
      begun.c, begun.e, begun.ticks = cast.t, cast.e or cast.t, cast.ticks
    else
      local span = { t = cast.t, c = cast.t, e = cast.e or cast.t, n = 1, ticks = cast.ticks }
      spans[#spans + 1] = span
      if cast.start then
        waiting[#waiting + 1] = span
      end
    end
  end
  return bySpell
end

--- Bars less than `MERGE_PX` pixels apart at `pps` become one. What a cast lasts
--- doesn't count: one that starts during it is still its own. Returns the bars and the
--- longest one in seconds.
function Canvas.MergeSpans(spans, pps)
  local out, longest, last = {}, 0, nil
  for i = 1, #spans do
    local s = spans[i]
    if last and (s.t - last.c) * pps < MERGE_PX then
      -- A gap this wide opens up again before the closest zoom.
      last.splits = last.splits or (s.t - last.c) * MAX_PPS >= MERGE_PX
      last.c, last.e, last.n, last.ticks = math.max(last.c, s.c), math.max(last.e, s.e), last.n + s.n, nil
    else
      last = { t = s.t, c = s.c, e = s.e, n = s.n, ticks = s.ticks }
      out[#out + 1] = last
    end
    longest = math.max(longest, last.e - last.t)
  end
  return out, longest
end

-- ---- Recharges --------------------------------------------------------------

-- The character whose cooldown a line spends, or nil when it names no single one.
-- Keys carry the realm, so a main's row and an alt's row recharge apart.
local function userOf(line, myKey)
  local tag = RF.Trim(line.audience or "")
  -- A reminder you added yourself is yours; its only tag is the spec it plays on,
  -- and one for another spec doesn't play now.
  if line.kind == "personal" and line.source ~= "paste" then
    return (tag == "" or line.isMine) and myKey or nil
  end
  if tag == "" then
    return nil -- an untagged note is everyone's
  end
  if string.find(tag, "%s") or groupName(tag) then
    return nil
  end
  local key = RF.AddonKey(tag)
  if not string.find(key, "-", 1, true) and key == string.match(myKey, "^([^%-]*)") then
    return myKey
  end
  return key
end

--- The recharge of every use of a known cooldown, by line, per character and spell:
--- `{ readyAt, onCooldown, readyFrom, spentTooSoon }`. The planner's rule
--- (`castWindows`): charges count, and every use counts as made. `myKey` is yours.
function Canvas.Cooldowns(lines, myKey)
  local known, groups = Reminders.SpellCooldowns or {}, {}
  for i = 1, #lines do
    local line = lines[i]
    -- What is pressed recharges, whatever icon and name the officer gave the line:
    -- unless you made it another spell or item, which is then what you press.
    local base = line.base
    local asPlanned = base and line.spellId == base.spellId and line.itemId == base.itemId
    local spellId = asPlanned and line.pressId or line.spellId
    local spell = spellId and known[spellId]
    if spell and spell.cd > 0 and (line.kind == "cd" or line.kind == "personal")
      and not line.hidden and not line.phaseMissing and not line.otherSpec then
      local who = userOf(line, myKey or "")
      if who then
        local key = who .. ":" .. spellId
        groups[key] = groups[key] or { spell = spell, uses = {} }
        local uses = groups[key].uses
        uses[#uses + 1] = line
      end
    end
  end
  local out = {}
  for _, group in pairs(groups) do
    table.sort(group.uses, function(a, b)
      if a.absT ~= b.absT then
        return a.absT < b.absT
      end
      return tostring(a.id) < tostring(b.id)
    end)
    local back = {} -- when each charge is back
    for c = 1, group.spell.charges or 1 do
      back[c] = { at = -math.huge }
    end
    for i = 1, #group.uses do
      local line = group.uses[i]
      table.sort(back, function(a, b)
        return a.at < b.at
      end)
      local charge = back[1]
      local info = { readyAt = line.absT + group.spell.cd }
      if charge.at > line.absT + 0.05 then
        info.onCooldown, info.readyFrom = true, charge.at
        charge.info.spentTooSoon = true
      end
      charge.at, charge.info = info.readyAt, info
      out[line] = info
    end
  end
  return out
end

-- ---- Layout -----------------------------------------------------------------

local function collect(model)
  local all = {}
  for _, list in ipairs({ model.mine, model.own, model.others }) do
    for i = 1, #list do
      all[#all + 1] = list[i]
    end
  end
  return all
end

-- One lane of chips: stacked into sub-rows where they would overlap.
local function lineRow(key, label, lines, opts, cooldowns)
  local pps, items = opts.pps, {}
  for i = 1, #lines do
    local line = lines[i]
    if opts.showHidden or not line.hidden then
      line._label = line._label or (line.phaseMissing and "? " or "") .. Canvas.LineText(line)
      line._chipW = line._chipW or Canvas.ChipWidth(line._label)
      local info = cooldowns[line]
      items[#items + 1] = {
        line = line, label = line._label, cd = info, x = line.absT * pps, w = line._chipW,
        tail = info and (info.readyAt - line.absT) * pps or 0,
      }
    end
  end
  table.sort(items, function(a, b)
    if a.x ~= b.x then
      return a.x < b.x
    end
    return tostring(a.line.id) < tostring(b.line.id)
  end)
  local rows, count = Reminders.TimelineModel.StackRows(items, CHIP_GAP)
  local subs, extents = {}, {}
  for i = 1, math.max(1, count) do
    subs[i], extents[i] = {}, 0
  end
  for i = 1, #items do
    local r = rows[i]
    subs[r][#subs[r] + 1] = items[i]
    extents[r] = math.max(extents[r], items[i].w, items[i].tail)
  end
  return { kind = "lines", key = key, label = label, subs = subs, extents = extents, count = #items, h = ROW_H * #subs }
end

-- One raider's lines: a header with a lane for each spell or item under it (by name,
-- text-only lines last), or everything in the header's own lane when it is folded.
-- No `name`: the lanes alone.
local function addCaster(add, key, name, classToken, lines, opts, cooldowns)
  local foldKey = name and key .. ":" .. name
  if foldKey and opts.collapsed and opts.collapsed[foldKey] then
    local row = lineRow(key, name, lines, opts, cooldowns)
    row.classToken, row.foldKey, row.collapsed = classToken, foldKey, true
    add(row)
    return
  end
  local groups, byId = {}, {}
  for i = 1, #lines do
    local line = lines[i]
    if opts.showHidden or not line.hidden then
      local id = line.spellId and "spell" .. line.spellId or line.itemId and "item" .. line.itemId or "text"
      local group = byId[id]
      if not group then
        local source = Canvas.SourceName(line.spellId, line.itemId)
        group = { label = source or "Notes", spellId = line.spellId, itemId = line.itemId, text = not source, lines = {} }
        byId[id] = group
        groups[#groups + 1] = group
      end
      group.lines[#group.lines + 1] = line
    end
  end
  table.sort(groups, function(a, b)
    if a.text ~= b.text then
      return b.text
    end
    if a.label ~= b.label then
      return a.label < b.label
    end
    return (a.spellId or a.itemId or 0) < (b.spellId or b.itemId or 0)
  end)
  if name then
    add({ kind = "caster", key = key, label = name, classToken = classToken, foldKey = foldKey, h = SECTION_H })
  end
  for i = 1, #groups do
    local group = groups[i]
    local row = lineRow(key, group.label, group.lines, opts, cooldowns)
    row.source, row.spellId, row.itemId = true, group.spellId, group.itemId
    add(row)
  end
end

local function shownCount(lines, showHidden)
  local n = 0
  for i = 1, #lines do
    if showHidden or not lines[i].hidden then
      n = n + 1
    end
  end
  return n
end

--- Rows from top to bottom for a `TimelineModel.Build` model. `opts`: `pps`,
--- `collapsed` (by section key, or a caster's `foldKey`), `showHidden`, `playerName`, `playerClass`, `playerKey`.
--- Sections are `boss`, `mine` (your own lines too) and `others`. No rows: nothing to show.
function Canvas.Layout(model, opts)
  local collapsed = opts.collapsed or {}
  local layout = { rows = {}, height = 0, pps = opts.pps }
  if #model.abilities == 0 and not model.plan and #model.own + #model.others == 0 then
    return layout
  end
  model._spans = model._spans or Canvas.CastSpans(model.timeline)
  model._cooldowns = model._cooldowns or Canvas.Cooldowns(collect(model), opts.playerKey)
  local function add(row)
    row.y, row.h = layout.height, row.h or ROW_H
    layout.rows[#layout.rows + 1] = row
    layout.height = layout.height + row.h
  end
  local function section(key, title, count)
    add({ kind = "section", key = key, title = title, count = count, collapsed = collapsed[key] == true, h = SECTION_H })
    return collapsed[key] ~= true
  end

  if #model.abilities > 0 and section("boss", "Boss mechanics", #model.abilities) then
    for i = 1, #model.abilities do
      local a = model.abilities[i]
      local bars, longest = Canvas.MergeSpans(model._spans[a.spellId] or {}, opts.pps)
      add({ kind = "ability", spellId = a.spellId, name = a.name, abilityKind = a.kind, bars = bars, extent = math.max(MIN_BAR_W, longest * opts.pps) })
    end
  end

  -- What plays for you, wherever it came from: the chips' colors tell which is which.
  local yours, pasted = {}, false
  for i = 1, #model.mine do
    yours[i] = model.mine[i]
  end
  for i = 1, #model.own do
    yours[#yours + 1] = model.own[i]
    pasted = pasted or model.own[i].source == "paste"
  end
  local shown = shownCount(yours, opts.showHidden)
  if section("mine", "My reminders", shown) then
    layout.rows[#layout.rows].note = #model.own > 0
      and "Green: added by you" .. (pasted and "  ·  Beige: pasted" or "") .. "  ·  Others: from the plan" or nil
    local name = opts.playerName or "You"
    if shown > 0 then
      addCaster(add, "mine", name, opts.playerClass, yours, opts, model._cooldowns)
    else
      local row = lineRow("mine", name, {}, opts, model._cooldowns)
      row.classToken = opts.playerClass
      row.empty = #yours > 0 and "All hidden: use Show hidden"
        or (model.plan and "Nothing for you in this plan. " or "") .. "Double-click a lane to add a reminder."
      add(row)
    end
  end

  local players, byName = {}, {}
  for i = 1, #model.others do
    local line = model.others[i]
    if opts.showHidden or not line.hidden then
      local name, classToken = Canvas.Who(model, line)
      local player = byName[name]
      if not player then
        player = { name = name, lines = {} }
        byName[name] = player
        players[#players + 1] = player
      end
      player.classToken = player.classToken or classToken
      player.lines[#player.lines + 1] = line
    end
  end
  table.sort(players, function(a, b)
    return string.lower(a.name) < string.lower(b.name)
  end)
  if #players > 0 and section("others", "Everyone else", #players) then
    for i = 1, #players do
      addCaster(add, "others", players[i].name, players[i].classToken, players[i].lines, opts, model._cooldowns)
    end
  end
  return layout
end

-- ---- What is in view, and what is under the pointer -------------------------

-- First index whose key is above `value` (`#list + 1` when none is).
local function firstAbove(list, value, key)
  local lo, hi = 1, #list + 1
  while lo < hi do
    local mid = math.floor((lo + hi) / 2)
    if key(list[mid]) <= value then
      lo = mid + 1
    else
      hi = mid
    end
  end
  return lo
end

local function itemX(item)
  return item.x
end

local function rowY(row)
  return row.y
end

--- First and last row showing in a `height` tall window scrolled by `scrollY`.
function Canvas.VisibleRows(layout, scrollY, height)
  local rows = layout.rows
  local first = math.max(1, firstAbove(rows, scrollY, rowY) - 1)
  return first, firstAbove(rows, scrollY + height - 0.001, rowY) - 1
end

--- The chips of a sub-row that reach into `left`..`right` (content x).
function Canvas.VisibleItems(items, extent, left, right)
  local out = {}
  for i = firstAbove(items, left - extent - 0.001, itemX), #items do
    local item = items[i]
    if item.x > right then
      break
    end
    if item.x + math.max(item.w, item.tail) >= left then
      out[#out + 1] = item
    end
  end
  return out
end

--- The bars of a boss lane that reach into `left`..`right` (content x).
function Canvas.VisibleBars(row, pps, left, right)
  local out, bars = {}, row.bars
  local function barX(bar)
    return bar.t * pps
  end
  for i = firstAbove(bars, left - row.extent - 0.001, barX), #bars do
    local bar = bars[i]
    if bar.t * pps > right then
      break
    end
    if math.max(bar.e * pps, bar.t * pps + MIN_BAR_W) >= left then
      out[#out + 1] = bar
    end
  end
  return out
end

--- The ticks of a bar inside `left`..`right` (content x), none when they are too close
--- together to tell apart at `pps`.
function Canvas.VisibleTicks(bar, pps, left, right)
  local out, ticks = {}, bar.ticks
  if not ticks or (ticks[#ticks] - bar.c) / #ticks * pps < TICK_PX then
    return out
  end
  for i = 1, #ticks do
    local x = ticks[i] * pps
    if x >= left and x <= right then
      out[#out + 1] = x
    end
  end
  return out
end

--- The row at content `y`, and the bar or chip at content `x` in it (each may be nil).
function Canvas.HitTest(layout, x, y)
  if y < 0 or y >= layout.height then
    return nil
  end
  local row = layout.rows[firstAbove(layout.rows, y, rowY) - 1]
  if row.kind == "ability" then
    local pps = layout.pps
    local found = Canvas.VisibleBars(row, pps, x - HIT_SLOP, x + HIT_SLOP)
    return row, found[#found]
  elseif row.kind == "lines" then
    local items = row.subs[math.floor((y - row.y) / ROW_H) + 1]
    -- Chips of one sub-row don't overlap: only the last to start before `x` can hold it.
    local item = items and items[firstAbove(items, x, itemX) - 1]
    if item and x <= item.x + item.w then
      return row, item
    end
  end
  return row
end

--- Ruler times inside the view.
function Canvas.Ticks(view)
  local step = Reminders.TimelineModel.TickStep(view)
  local out, to = {}, view.from + view.width / view.pps
  local t = math.ceil(view.from / step - 1e-9) * step
  while t <= to + 1e-9 do
    out[#out + 1] = t
    t = t + step
  end
  return out
end

-- ---- What the window says ---------------------------------------------------

--- Moved or changed by the raider, compared with the plan.
function Canvas.Changes(line)
  local own = line.kind == "personal"
  local moved = not own and line.baseAbsT ~= nil and math.abs(line.absT - line.baseAbsT) > 0.05
  local changed = own and line.source == "paste" and line.edited == true
  local base = line.base
  if base then
    changed = changed or line.restyled == true or line.text ~= base.text or line.soundName ~= base.soundName
      or line.ttsText ~= base.ttsText or line.countdown ~= base.countdown
  end
  return moved, changed
end

local function phaseText(model, t)
  if t < 0 then
    return "Before the pull"
  end
  local phase = Canvas.PhaseAt(model.phases, t)
  if phase then
    return Canvas.PhaseName(phase) .. " +" .. Canvas.FormatTime(t - phase.t)
  end
  return nil
end

--- The tooltip for a bar or a chip: a title and `{ text, color }` lines.
function Canvas.Describe(model, row, hit)
  local out = {}
  local function say(text, color)
    if text then
      out[#out + 1] = { text = text, color = color or "textSecondary" }
    end
  end
  if row.kind == "ability" then
    local when = Canvas.FormatTime(hit.t, true)
    -- Several in one bar: from the first to the end of the last.
    local to = hit.n > 1 and hit.e or hit.c
    if to > hit.t then
      when = when .. " to " .. Canvas.FormatTime(to, true)
    end
    say(when, "textPrimary")
    if hit.n == 1 and hit.e > hit.c then
      local text = string.format("Lasts %g s", math.floor((hit.e - hit.c) * 10 + 0.5) / 10)
      if hit.ticks then
        -- The server sends the first 100.
        local more = hit.ticks[#hit.ticks] < hit.e and "more than " or ""
        text = string.format("%s, %s%d ticks", text, more, #hit.ticks)
      end
      say(text)
    end
    say(phaseText(model, hit.t))
    say(KIND_LABEL[row.abilityKind] or KIND_LABEL.other)
    if hit.n > 1 then
      say(hit.n .. " casts close together" .. (hit.splits and ": zoom in to split them" or ""))
    end
    return row.name, out
  end

  local line, info = hit.line, hit.cd
  local when = Canvas.FormatTime(line.absT, true)
  local phase
  if line.timer == "phase" then
    -- The phase it fires in, which the time alone needn't fall in.
    local name = "Phase " .. line.ph
    for i = 1, #model.phases do
      if model.phases[i].n == line.ph then
        name = Canvas.PhaseName(model.phases[i])
      end
    end
    phase = name .. " +" .. Canvas.FormatTime(line.pt or 0)
  else
    phase = phaseText(model, line.absT)
  end
  say(phase and (when .. "  ·  " .. phase) or when, "textPrimary")
  local title = Canvas.LineText(line) -- the chip's label may start with "? "
  local used = Canvas.SourceName(line.spellId, line.itemId)
  if used and used ~= title then
    say((line.spellId and "Spell: " or "Item: ") .. used)
  end
  say("For: " .. (line.isMine and "you" or (Canvas.Who(model, line))))

  -- A teammate's line makes no sound for you.
  local ttsFirst = RF.Profile and RF.Profile.Get("audio.ttsOverSound")
  if line.muted then
    say("Muted: no sound", "statusAmber")
  elseif line.isMine then
    if line.soundName and (not ttsFirst or (RF.Sounds and RF.Sounds.VoiceClip(line.soundName))) then
      local name = RF.SafeString(line.soundName)
      say("Sound: " .. (RF.Sounds and RF.Sounds.Label(name) or name))
    elseif line.ttsDisabled then
      say("Voice off")
    elseif line.ttsText then
      say("Voice: " .. RF.SafeString(line.ttsText))
    else
      say("Voice: reads the text")
    end
    if line.countdown == 0 then
      say("No " .. string.lower(Reminders.Engine.WarningName()))
    elseif (line.countdown or 0) >= 1 then
      say(Reminders.Engine.WarningName() .. " from " .. line.countdown)
    end
  end
  local moved, changed = Canvas.Changes(line)
  if moved then
    say("Moved by you (plan: " .. Canvas.FormatTime(line.baseAbsT, true) .. ")", "statusGreen")
  end
  if changed then
    say("Edited by you", "statusGreen")
  end
  if line.source == "paste" then
    say("From a pasted note")
  end
  if line.sharedPaste then
    say("Applies to every boss without a plan", "statusAmber")
  end
  if line.phaseMissing then
    say("The saved timeline has no phase " .. line.ph .. ": the time shown is a guess", "statusAmber")
  end
  if line.hidden then
    say("Hidden: it won't show or play", "statusAmber")
  end
  if line.otherSpec then
    say("Set for another spec: it won't show or play now", "statusAmber")
  end
  if info then
    if info.onCooldown then
      say("Still recharging: ready at " .. Canvas.FormatTime(info.readyFrom), "statusRed")
    end
    if info.spentTooSoon then
      say("Used again before it is ready", "statusRed")
    end
    say("Back at " .. Canvas.FormatTime(info.readyAt))
  end
  if line.readOnly then
    say("View only")
  end
  return title, out
end

--- A code and a plain sentence for what is missing, or nil. `s`: `data`, `boss`
--- (one is picked), `plan`, `source`, `timeline`, `lines` (how many of the raider's).
function Canvas.State(s)
  if type(s.data) ~= "table" then
    return "noData", "No synced data yet. Run the Toolkit app, then /reload."
  elseif s.data.status == "serverUnsupported" then
    return "serverOld", "The guild server needs an update before plans can sync. Tell an officer."
  elseif not s.boss then
    return "noBoss", "No boss to show yet."
  elseif not s.plan and s.source ~= "paste" then
    return "noPlan", "No plan for this boss yet."
  elseif not s.timeline then
    return "noTimeline", "No saved boss timeline: boss lanes and phases are missing."
  elseif s.lines == 0 then
    return "noLines", "Nothing for you on this boss yet."
  end
  return nil
end

-- ---- Drawing ----------------------------------------------------------------

local function rgb(r, g, b, a)
  return { r / 255, g / 255, b / 255, a or 1 }
end

local KIND_COLORS = {
  raid = rgb(232, 135, 90), tank = rgb(224, 122, 155), soak = rgb(201, 190, 98),
  debuff = rgb(180, 138, 230), move = rgb(95, 183, 214), other = rgb(166, 158, 149),
}
local CHIPS = {
  cd = { fill = rgb(21, 37, 56), edge = rgb(148, 206, 245, 0.55), border = 1 },
  note = { fill = rgb(46, 29, 74), edge = rgb(167, 139, 250), border = 1 },
  own = { fill = rgb(16, 62, 46), edge = rgb(52, 211, 153), border = 1 },
  pasted = { fill = rgb(41, 37, 24), edge = rgb(204, 179, 115), border = 1 },
  missing = { fill = rgb(66, 47, 14), edge = rgb(251, 191, 36), border = 1 },
  bad = { fill = rgb(88, 22, 28), edge = rgb(248, 113, 113), border = 2 },
}
local C = {
  row = rgb(13, 19, 28, 0.96), section = rgb(16, 23, 35), ruler = rgb(12, 17, 25),
  divider = rgb(56, 76, 102, 0.22), grid = rgb(56, 76, 102, 0.22), tick = rgb(56, 76, 102, 0.52),
  intermission = rgb(168, 85, 247, 0.08), phase = rgb(148, 206, 245, 0.03), prePull = rgb(0, 0, 0, 0.35),
  phaseLine = rgb(248, 113, 113, 0.85), badge = rgb(69, 22, 26, 0.96), badgeText = rgb(254, 202, 202),
  pullLine = rgb(148, 163, 184, 0.7), iconBg = rgb(11, 16, 23), chipText = rgb(248, 250, 252),
  tail = rgb(56, 189, 248, 0.11), tailEdge = rgb(56, 189, 248, 0.38),
  tailBad = rgb(248, 113, 113, 0.22), tailBadEdge = rgb(248, 113, 113, 0.75),
  edited = rgb(52, 211, 153), shared = rgb(251, 191, 36), selected = rgb(241, 245, 249),
}

function Canvas.ChipStyle(line, info)
  if info and info.onCooldown then
    return CHIPS.bad
  elseif line.phaseMissing then
    return CHIPS.missing
  elseif line.kind == "personal" then
    return line.source == "paste" and CHIPS.pasted or CHIPS.own
  end
  return line.kind == "note" and CHIPS.note or CHIPS.cd
end

-- Regions are reused between draws; the ones left over are hidden and emptied.
local function newPool(parent, isText, layer, sublevel)
  local pool = { items = {}, used = 0, last = 0 }
  function pool.Get()
    pool.used = pool.used + 1
    local item = pool.items[pool.used]
    if not item then
      if isText then
        item = parent:CreateFontString(nil, layer, "GameFontHighlight")
        item:SetJustifyH("LEFT")
        item:SetWordWrap(false)
      else
        item = parent:CreateTexture(nil, layer, nil, sublevel)
      end
      pool.items[pool.used] = item
    end
    item:ClearAllPoints()
    item:SetAlpha(1)
    item:Show()
    return item
  end
  function pool.Finish()
    for i = pool.used + 1, pool.last do
      local item = pool.items[i]
      item:Hide()
      item:ClearAllPoints()
      if isText then
        item:SetText("")
      else
        item:SetTexture(nil)
      end
    end
    pool.last, pool.used = pool.used, 0
  end
  return pool
end

-- A surface is a frame with one pool per drawing layer.
local function newSurface(frame)
  local surface = { frame = frame, pools = {} }
  local function pool(name, isText, layer, sublevel)
    local p = surface.pools[name]
    if not p then
      p = newPool(frame, isText, layer, sublevel)
      surface.pools[name] = p
    end
    return p.Get()
  end
  local function place(region, x, y, w, h)
    region:SetPoint("TOPLEFT", frame, "TOPLEFT", x, -y)
    region:SetSize(math.max(1, w), math.max(1, h))
    return region
  end
  function surface.rect(name, layer, sublevel, x, y, w, h, color, alpha)
    local tex = place(pool(name, false, layer, sublevel), x, y, w, h)
    tex:SetColorTexture(color[1], color[2], color[3], color[4])
    tex:SetAlpha(alpha or 1)
    return tex
  end
  function surface.icon(x, y, size, path, alpha, grey)
    local tex = place(pool("icon", false, "ARTWORK", 3), x, y, size, size)
    tex:SetTexture(path)
    tex:SetTexCoord(0.08, 0.92, 0.08, 0.92)
    tex:SetDesaturated(grey == true)
    tex:SetAlpha(alpha or 1)
    return tex
  end
  --- One of our own line icons.
  function surface.glyph(x, y, size, name, color)
    local tex = place(pool("glyph", false, "ARTWORK", 3), x, y, size, size)
    RF.Theme.SetIcon(tex, name)
    tex:SetVertexColor(color[1], color[2], color[3], 1)
    return tex
  end
  function surface.text(x, y, w, text, size, color, alpha)
    local fs = pool("text", true, "OVERLAY")
    if fs._size ~= size then
      RF.Theme.StyleFontString(fs, size, "textPrimary", "window")
      fs._size = size
    end
    fs:SetPoint("TOPLEFT", frame, "TOPLEFT", x, -y)
    fs:SetWidth(math.max(1, w))
    fs:SetTextColor(color[1], color[2], color[3], color[4] or 1)
    fs:SetAlpha(alpha or 1)
    fs:SetText(text)
    return fs
  end
  return surface
end

local function drawChip(lanes, item, x, y)
  local line, info = item.line, item.cd
  local alpha = line.hidden and 0.4 or 1
  local top, w = y + 3, item.w
  if info then
    local len = item.tail
    local fill, edge = C.tail, C.tailEdge
    if info.spentTooSoon then
      fill, edge = C.tailBad, C.tailBadEdge
    end
    lanes.rect("tail", "BORDER", 0, x, top + 3, len, 16, fill, alpha)
    lanes.rect("tailEdge", "BORDER", 1, x, top + 3, len, 1, edge, alpha)
    lanes.rect("tailEdge", "BORDER", 1, x, top + 18, len, 1, edge, alpha)
    lanes.rect("tailEdge", "BORDER", 1, x + len - 1, top + 3, 1, 16, edge, alpha)
  end
  local style = Canvas.ChipStyle(line, info)
  local b = style.border
  lanes.rect("chipEdge", "ARTWORK", 1, x, top, w, CHIP_H, style.edge, alpha)
  lanes.rect("chipFill", "ARTWORK", 2, x + b, top + b, w - 2 * b, CHIP_H - 2 * b, style.fill, alpha)
  lanes.icon(x + 2, top + 2, 18, RF.Theme.ResolveReminderIcon(line.spellId, line.text, line.itemId), line.muted and 0.45 * alpha or alpha, line.muted)
  local color = C.chipText
  if line.phaseMissing then
    color = C.shared
  elseif line.muted then
    color = RF.Theme.GetColor("textMuted")
  end
  lanes.text(x + 23, top + 5, w - 25, item.label, 11.5, color, alpha)
  local moved, changed = Canvas.Changes(line)
  if moved or changed then
    lanes.rect("strip", "ARTWORK", 4, x + 1, top + CHIP_H - 2, w - 2, 2, C.edited, alpha)
  end
  if line.sharedPaste then
    lanes.rect("strip", "ARTWORK", 4, x + 1, top, w - 2, 2, C.shared, alpha)
  end
end

-- Around the selected chip.
local function outlineChip(lanes, x, y, w)
  local top = y + 2
  lanes.rect("select", "ARTWORK", 5, x - 1, top, w + 2, 1, C.selected)
  lanes.rect("select", "ARTWORK", 5, x - 1, top + CHIP_H + 1, w + 2, 1, C.selected)
  lanes.rect("select", "ARTWORK", 5, x - 1, top, 1, CHIP_H + 2, C.selected)
  lanes.rect("select", "ARTWORK", 5, x + w, top, 1, CHIP_H + 2, C.selected)
end

--- Whether `line` is the one `ref` (`{ id, bucketKey }`) names.
function Canvas.IsLine(ref, line)
  return ref ~= nil and line.id == ref.id and line.bucketKey == ref.bucketKey
end

local function foldArrow(names, y, collapsed)
  names.glyph(8, y, 13, collapsed and "right" or "down", RF.Theme.GetColor("textSecondary"))
end

local function drawRow(names, lanes, row, y, height, left, width, pps, scene)
  local secondary = RF.Theme.GetColor("textSecondary")
  if row.kind == "section" then
    names.rect("section", "BACKGROUND", -5, 0, y, NAMES_W, SECTION_H - 1, C.section)
    lanes.rect("section", "BACKGROUND", -5, 0, y, width, SECTION_H - 1, C.section)
    foldArrow(names, y + 5, row.collapsed)
    names.text(28, y + 6, NAMES_W - 34, string.format("%s (%d)", string.upper(row.title), row.count), 11.5, secondary)
    if row.note then
      lanes.text(8, y + 6, width - 16, row.note, 11.5, RF.Theme.GetColor("textMuted"))
    end
    return
  end
  names.rect("row", "BACKGROUND", -8, 0, y, NAMES_W, row.h - 1, C.row)
  names.rect("divider", "BACKGROUND", -6, 0, y + row.h - 1, NAMES_W, 1, C.divider)
  lanes.rect("divider", "BACKGROUND", -6, 0, y + row.h - 1, width, 1, C.divider)
  local primary = RF.Theme.GetColor("textPrimary")
  if row.kind == "ability" then
    local color = KIND_COLORS[row.abilityKind] or KIND_COLORS.other
    names.rect("swatch", "ARTWORK", 0, 0, y + 4, 3, ROW_H - 8, color)
    names.icon(10, y + 5, 18, RF.Theme.ResolveReminderIcon(row.spellId))
    names.text(34, y + 8, NAMES_W - 40, row.name, 12.5, primary)
    local bars = Canvas.VisibleBars(row, pps, left, left + width)
    for i = 1, #bars do
      local bar = bars[i]
      local x, w = bar.t * pps - left, math.max(MIN_BAR_W, (bar.c - bar.t) * pps)
      lanes.rect("bar", "ARTWORK", 0, x, y + 6, w, 16, color, 0.9)
      -- What it lasts after it lands is lighter, with a line for each tick.
      local rest = (bar.e - bar.t) * pps - w
      if rest > 0 then
        lanes.rect("bar", "ARTWORK", 0, x + w, y + 6, rest, 16, color, 0.32)
        local ticks = Canvas.VisibleTicks(bar, pps, left, left + width)
        for j = 1, #ticks do
          lanes.rect("hit", "ARTWORK", 1, ticks[j] - left, y + 6, 1, 16, color, 0.9)
        end
      end
    end
    return
  end
  local class = row.classToken and RF.Theme.CLASS_COLORS[row.classToken]
  local left0, textY = 10, y + 8
  if row.foldKey then
    left0, textY = 28, y + (row.kind == "caster" and 6 or 8)
    foldArrow(names, textY - 1, row.collapsed)
  elseif row.source then
    left0 = 42
    if row.spellId or row.itemId then
      names.icon(18, y + 5, 18, RF.Theme.ResolveReminderIcon(row.spellId, nil, row.itemId))
    end
  end
  names.text(left0, textY, NAMES_W - left0 - 6, row.label, 12.5, class or (row.source and secondary) or primary)
  if row.kind == "caster" then
    return
  end
  if row.count == 0 and row.empty then
    lanes.text(8, y + 8, width - 16, row.empty, 12, RF.Theme.GetColor("textMuted"))
  end
  for k = 1, #row.subs do
    local top = y + (k - 1) * ROW_H
    if top + ROW_H > 0 and top < height then
      local items = Canvas.VisibleItems(row.subs[k], row.extents[k], left, left + width)
      for i = 1, #items do
        local item = items[i]
        -- The one being dragged is drawn on its own, under the pointer.
        if not Canvas.IsLine(scene.dragging, item.line) then
          drawChip(lanes, item, item.x - left, top)
          if Canvas.IsLine(scene.selected, item.line) then
            outlineChip(lanes, item.x - left, top, item.w)
          end
        end
      end
    end
  end
end

local function drawBackground(lanes, ruler, scene, left, width)
  local model, view, height = scene.model, scene.view, scene.height
  local pps = view.pps
  local function band(name, x0, x1, color)
    x0, x1 = math.max(0, x0), math.min(width, x1)
    if x1 > x0 then
      lanes.rect(name, "BACKGROUND", -8, x0, 0, x1 - x0, height, color)
    end
  end
  band("band", 0, -left, C.prePull)
  local badges = {}
  for i = 1, #model.phases do
    local p = model.phases[i]
    local label = string.lower(Canvas.PhaseName(p))
    if string.find(label, "intermission", 1, true) then
      band("band", p.t * pps - left, p.endT * pps - left, C.intermission)
    elseif i % 2 == 0 then
      band("band", p.t * pps - left, p.endT * pps - left, C.phase)
    end
  end
  ruler.rect("back", "BACKGROUND", -8, 0, 0, width, Canvas.RULER_H, C.ruler)
  for i = 1, #model.phases do
    local p = model.phases[i]
    local x = p.t * pps - left
    if p.t > 0 and x >= 0 and x <= width then
      lanes.rect("phaseLine", "BORDER", 2, x - 1, 0, 2, height, C.phaseLine)
      local name = Canvas.PhaseName(p)
      local w = math.min(90, 10 + #name * 6)
      ruler.rect("badge", "ARTWORK", 1, x, 3, w, 14, C.badge)
      ruler.text(x + 4, 5, w - 6, name, 11, C.badgeText)
      badges[#badges + 1] = { x, x + w }
    end
  end
  if -left >= 0 and -left <= width then
    lanes.rect("phaseLine", "BORDER", 2, -left, 0, 1, height, C.pullLine)
  end
  local secondary = RF.Theme.GetColor("textSecondary")
  -- Where Simulate starts has its own tag on the ruler: no time peeks out from under it.
  if scene.head then
    local x = scene.head * pps - left
    x = math.max(0, math.min(x - HEAD_W / 2, width - HEAD_W))
    badges[#badges + 1] = { x, x + HEAD_W }
  end
  local ticks = Canvas.Ticks(view)
  for i = 1, #ticks do
    local x = ticks[i] * pps - left
    lanes.rect("grid", "BACKGROUND", -7, x, 0, 1, height, C.grid)
    ruler.rect("tick", "BORDER", 0, x, 16, 1, Canvas.RULER_H - 16, C.tick)
    local covered = false
    for b = 1, #badges do
      covered = covered or (x + 3 < badges[b][2] and x + 40 > badges[b][1])
    end
    if not covered then
      ruler.text(x + 3, 5, 44, Canvas.FormatTime(ticks[i]), 11.5, secondary)
    end
  end
end

--- One chip on its own, drawn on `frame`: the one being dragged.
function Canvas.NewGhost(frame)
  local surface = newSurface(frame)
  local ghost = {}
  local function finish()
    for _, pool in pairs(surface.pools) do
      pool.Finish()
    end
  end
  function ghost.Draw(item, x, y)
    drawChip(surface, item, x, y)
    outlineChip(surface, x, y, item.w)
    finish()
  end
  ghost.Hide = finish
  return ghost
end

--- A renderer over three frames. `Draw(scene)` (`layout`, `model`, `view`,
--- `scrollY`, `height`, and optionally `selected` and `dragging` line refs)
--- returns how many regions are in use.
function Canvas.NewRenderer(namesFrame, lanesFrame, rulerFrame)
  local names, lanes, ruler = newSurface(namesFrame), newSurface(lanesFrame), newSurface(rulerFrame)
  local surfaces = { names, lanes, ruler }
  local renderer = { surfaces = surfaces }

  function renderer.Draw(scene)
    local view, layout = scene.view, scene.layout
    local left, width = view.from * view.pps, view.width
    drawBackground(lanes, ruler, scene, left, width)
    local first, last = Canvas.VisibleRows(layout, scene.scrollY, scene.height)
    for i = first, last do
      local row = layout.rows[i]
      drawRow(names, lanes, row, row.y - scene.scrollY, scene.height, left, width, view.pps, scene)
    end
    local marks = 0
    for i = 1, #surfaces do
      for _, pool in pairs(surfaces[i].pools) do
        marks = marks + pool.used
        pool.Finish()
      end
    end
    return marks
  end

  --- How many regions exist, in use or waiting.
  function renderer.Created()
    local n = 0
    for i = 1, #surfaces do
      for _, pool in pairs(surfaces[i].pools) do
        n = n + #pool.items
      end
    end
    return n
  end

  return renderer
end

return Canvas
