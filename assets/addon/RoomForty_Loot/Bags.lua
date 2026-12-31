-- [RoomForty_Loot] `/tk loot bags`: the raid drops in our bags that can still be
-- traded, soonest to run out first. Tick them, and one click asks the raid about all
-- of them. Only reads the bags; the sessions it opens are like any other.

local RF = _G.RoomForty
local Loot = RF.Loot
local Session = Loot.Session
local Trades = Loot.Trades

local Bags = {}
Loot.Bags = Bags

local EPIC = 4
local TRADE_WINDOW = 2 * 3600
-- A drop is older than the session it is in. So it runs out by then, give or take what the
-- tooltip rounds, and an older session has nothing left that could still be traded.
local SESSION_AGE = TRADE_WINDOW + 300
local SOON = 30 * 60
local ROW_H, ROW_W = 36, 412
-- Where an item link says it was made -> difficulty: `Enum.ItemCreationContext`, where 82 to
-- 96 are a raid's later bosses, and 150 to 152 from the guild's own loot history. One that
-- isn't here falls back to the raid we are in.
local MADE_IN = {
  [3] = 14, [82] = 14, [89] = 14, [93] = 14, [150] = 14,
  [5] = 15, [84] = 15, [91] = 15, [95] = 15, [151] = 15,
  [6] = 16, [85] = 16, [92] = 16, [96] = 16, [152] = 16,
}

local ticked = {} -- row key -> the raider's own choice; without one, `row.on` counts
local wantOpen = false
local inEncounter = false
local ui, ticker, events = nil, nil, nil

-- ---- What is there ---------------------------------------------------------

--- The difficulty an item string says it dropped on, or nil.
function Bags.Difficulty(itemString)
  local n = 0
  for field in string.gmatch(string.sub(itemString, 6) .. ":", "([^:]*):") do
    n = n + 1
    if n == 12 then return MADE_IN[tonumber(field) or 0] end
  end
  return nil
end

local function sameItem(a, b)
  if Loot.Setup.ItemId(a) ~= Loot.Setup.ItemId(b) then return false end
  local x, y = Bags.Difficulty(a), Bags.Difficulty(b)
  if x and y and x ~= y then return false end
  x, y = Loot.Items.Describe(a).ilvl, Loot.Items.Describe(b).ilvl
  return not (x and y and x ~= y)
end

--- Copies of ours a session already deals with: `taken` still waits for an award or is
--- owed to someone (or kept), `asked` was put up before and nobody got it.
local function inSessions()
  local taken, asked = {}, {}
  local me, now = RF.GetPlayerKey(), RF.ServerTime()
  for _, s in pairs(Loot.Sessions()) do
    if not s.x and s.t and Session.Holder(s) == me and now - s.t <= SESSION_AGE then
      for i, item in pairs(s.items) do
        local over = s.closed or Session.State(s, i) == "skip" or Session.State(s, i) == "done"
        for copy = 1, item.l and item.c or 0 do
          local award = item.awards[copy]
          if not (award and award.c and award.given) then -- handed over: not in our bags
            local list = (over and not (award and award.c)) and asked or taken
            list[#list + 1] = { l = item.l, deadline = s.e or (s.t + TRADE_WINDOW), latest = s.t + SESSION_AGE }
          end
        end
      end
    end
  end
  return taken, asked
end

--- The row a session's copy most likely is: same item and level, closest in time, and not
--- one that dropped after that session was opened.
local function closest(rows, copy)
  local best, gap = nil, nil
  for n, row in ipairs(rows) do
    if not row.asked and sameItem(row.l, copy.l) and not (row.deadline and row.deadline > copy.latest) then
      local d = row.deadline and math.abs(row.deadline - copy.deadline) or 0
      if not best or d < gap then best, gap = n, d end
    end
  end
  return best
end

--- One row per copy: `{ key, l, link, deadline, asked, on }`, and whether the game
--- would not tell us about the trade time of something.
function Bags.List()
  local rows, unreadable, now = {}, false, RF.ServerTime()
  for _, b in ipairs(Trades.BagItems()) do
    local l = b.bound and Loot.Rolls.ItemString(b.link)
    local quality = l and (b.quality or Loot.Items.Describe(l).quality)
    if quality and quality >= EPIC then
      local state, left = Trades.TimeLeft(b.bag, b.slot)
      if state == "timer" then
        rows[#rows + 1] = { l = l, link = b.link, deadline = left and now + left or nil, at = b.bag * 1000 + b.slot }
      elseif state == "unreadable" then
        unreadable = true
      end
    end
  end
  local taken, asked = inSessions()
  for _, copy in ipairs(taken) do
    local n = closest(rows, copy)
    if n then table.remove(rows, n) end
  end
  for _, copy in ipairs(asked) do
    local n = closest(rows, copy)
    if n then rows[n].asked = true end
  end
  table.sort(rows, function(a, b)
    local x, y = a.deadline or 0, b.deadline or 0
    if x ~= y then return x < y end
    return a.at < b.at
  end)
  local copies = {}
  for _, row in ipairs(rows) do
    copies[row.l] = (copies[row.l] or 0) + 1
    row.key = row.l .. "#" .. copies[row.l]
    row.on = ticked[row.key]
    -- What isn't council loot (a recipe) or was already turned down is there to tick.
    if row.on == nil then row.on = not row.asked and Loot.Rolls.ForCouncil(row.l, EPIC) end
  end
  return rows, unreadable
end

-- ---- Asking ----------------------------------------------------------------

--- Sessions as the bosses would have opened them, so the ledger has boss and difficulty.
local function specs(rows)
  local out, by = {}, {}
  for _, row in ipairs(rows) do
    local b, d = Loot.Items.Describe(row.l).boss or 0, Bags.Difficulty(row.l) or Loot.Rolls.Difficulty() or 0
    local id = b .. ":" .. d
    local spec = by[id]
    local item = spec and spec.byLink[row.l]
    if not spec or (item and item.c >= Session.MAX_COPIES) or (not item and #spec.items >= Session.MAX_ITEMS) then
      spec = { b = b, d = d, items = {}, byLink = {} }
      by[id], item = spec, nil
      out[#out + 1] = spec
    end
    if not item then
      item = { l = row.l, c = 0 }
      spec.byLink[row.l] = item
      spec.items[#spec.items + 1] = item
    end
    item.c = item.c + 1
    if row.deadline then spec.e = math.min(spec.e or row.deadline, row.deadline) end
  end
  return out
end

--- Ask the raid about every ticked row. Returns how many copies that was.
function Bags.Ask()
  local rows = {}
  for _, row in ipairs((Bags.List())) do
    if row.on then rows[#rows + 1] = row end
  end
  if #rows == 0 then return 0 end
  local n, failed = 0, false
  for _, spec in ipairs(specs(rows)) do
    local sid, why = Loot.Open({ b = spec.b, d = spec.d, e = spec.e, items = spec.items })
    if not sid then
      RF.PrintError(why)
      failed = true
      break
    end
    for _, item in ipairs(spec.items) do n = n + item.c end
  end
  if n > 0 then
    -- What is left was left out on purpose: it must not go out with a second click.
    ticked = {}
    for _, row in ipairs((Bags.List())) do
      if not failed then ticked[row.key] = false end
    end
    RF.Print(string.format("Asked the raid about %d drop(s) from your bags.", n))
  end
  return n
end

-- ---- Window ----------------------------------------------------------------

local redraw

local function font(parent, size, color)
  local fs = parent:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  RF.Theme.StyleFontString(fs, size, color or "textPrimary", "window")
  fs:SetJustifyH("LEFT")
  return fs
end

local function tint(region, c)
  region:SetTextColor(c[1], c[2], c[3], 1)
end

local function makeRow(parent)
  local f = CreateFrame("Button", nil, parent, "BackdropTemplate")
  f:SetSize(ROW_W, ROW_H)
  RF.Theme.ApplyBackdrop(f, "bgCard", "borderHairline")
  f.box = CreateFrame("Frame", nil, f, "BackdropTemplate")
  f.box:SetSize(16, 16)
  f.box:SetPoint("LEFT", f, "LEFT", 10, 0)
  RF.Theme.ApplyBackdrop(f.box, "bgShell", "borderHairline")
  f.tick = f.box:CreateTexture(nil, "OVERLAY")
  f.tick:SetPoint("TOPLEFT", f.box, "TOPLEFT", 3, -3)
  f.tick:SetPoint("BOTTOMRIGHT", f.box, "BOTTOMRIGHT", -3, 3)
  local c = RF.Theme.GetPalette().accentCyan
  f.tick:SetColorTexture(c[1], c[2], c[3], 1)
  f.icon = f:CreateTexture(nil, "ARTWORK")
  f.icon:SetSize(26, 26)
  f.icon:SetPoint("LEFT", f, "LEFT", 36, 0)
  f.name = font(f, 12)
  f.name:SetPoint("TOPLEFT", f, "TOPLEFT", 70, -5)
  f.name:SetWidth(230)
  f.name:SetWordWrap(false)
  f.about = font(f, 10.5, "textSecondary")
  f.about:SetPoint("TOPLEFT", f, "TOPLEFT", 70, -20)
  f.about:SetWidth(252)
  f.about:SetWordWrap(false)
  f.time = font(f, 11.5, "textSecondary")
  f.time:SetPoint("RIGHT", f, "RIGHT", -10, 0)
  f:SetScript("OnClick", function(self)
    ticked[self.row.key] = not self.row.on
    redraw()
  end)
  f:SetScript("OnEnter", function(self)
    if not (GameTooltip and GameTooltip.SetHyperlink) then return end
    GameTooltip:SetOwner(self, "ANCHOR_RIGHT")
    if pcall(GameTooltip.SetHyperlink, GameTooltip, self.row.link) then GameTooltip:Show() end
  end)
  f:SetScript("OnLeave", function()
    if GameTooltip then GameTooltip:Hide() end
  end)
  return f
end

local function fillRow(f, row)
  local pal, d = RF.Theme.GetPalette(), Loot.Items.Describe(row.l)
  f.row = row
  if row.on then f.tick:Show() else f.tick:Hide() end
  f.icon:SetTexture(d.icon)
  f.name:SetText(d.name)
  local q = d.quality and ITEM_QUALITY_COLORS and ITEM_QUALITY_COLORS[d.quality]
  tint(f.name, q and { q.r, q.g, q.b } or { 0.85, 0.71, 1 })
  local about = d.slotName .. (d.ilvl and (", " .. d.ilvl) or "")
  f.about:SetText(about .. (row.asked and " · asked before, nobody got it" or ""))
  local soon = row.deadline and row.deadline - RF.ServerTime() < SOON
  f.time:SetText(row.deadline and Trades.TimeText(row.deadline) or "time unknown")
  tint(f.time, soon and pal.statusAmber or pal.textSecondary)
  f:Show()
end

redraw = function()
  if not ui or not ui.frame:IsShown() then return end
  local rows, unreadable = Bags.List()
  local on = 0
  for n, row in ipairs(rows) do
    local f = ui.rows[n] or makeRow(ui.scroll.child)
    ui.rows[n] = f
    f:ClearAllPoints()
    f:SetPoint("TOPLEFT", ui.scroll.child, "TOPLEFT", 0, -(n - 1) * (ROW_H + 4))
    fillRow(f, row)
    if row.on then on = on + 1 end
  end
  for n = #rows + 1, #ui.rows do ui.rows[n]:Hide() end
  ui.note:SetText(#rows > 0 and "" or unreadable
    and "The game doesn't say what can still be traded.\nUse /tk loot add [item link] instead."
    or "No raid drops left to ask about.\nWhat the council already has isn't listed.")
  ui.scroll.child:SetHeight(math.max(60, #rows * (ROW_H + 4)))
  ui.scroll.UpdateScrollRange()
  ui.frame.subtitleText:SetText(#rows == 1 and "1 you can still trade" or (#rows .. " you can still trade"))
  ui.all:SetLabel(on == #rows and on > 0 and "Untick all" or "Tick all")
  ui.all:SetEnabledState(#rows > 0)
  ui.ask:SetLabel(on > 0 and string.format("Ask the raid (%d)", on) or "Ask the raid")
  ui.ask:SetEnabledState(on > 0)
end

local function tickAll()
  local rows, every = Bags.List(), true
  for _, row in ipairs(rows) do every = every and row.on end
  for _, row in ipairs(rows) do ticked[row.key] = not every end
  redraw()
end

local function stop()
  if ticker then ticker:Cancel() end
  ticker = nil
  if events then events:UnregisterEvent("BAG_UPDATE_DELAYED") end
  -- The next time is about other drops. A pull only hides us.
  if not inEncounter then ticked = {} end
end

--- By the clock or the bags. Closed while Alt-Z hid the whole UI, no OnHide told us.
local function look()
  if not ui.frame:IsShown() then return stop() end
  redraw()
end

local function hide()
  ui.frame:Hide()
  stop()
end

local function build()
  local frame = RF.Widgets.CreateWindowShell({
    name = "RoomFortyBagsFrame", title = "Loot in Your Bags", width = 446, height = 420,
    onClose = function(self)
      -- Alt-Z hides the whole UI without closing us.
      if not self:IsShown() then stop() end
    end,
  })
  local scroll = RF.Widgets.CreateScrollContainer(frame.body, {
    left = 12, right = 4, top = 10, bottom = 72, childWidth = ROW_W, fixedChildWidth = true,
  })
  local foot = font(frame.body, 11, "textSecondary")
  foot:SetPoint("BOTTOMLEFT", frame.body, "BOTTOMLEFT", 14, 50)
  foot:SetText("Only people who could loot that kill can be traded the item.")
  ui = { frame = frame, scroll = scroll, rows = {}, note = font(scroll.child, 12, "textSecondary") }
  ui.note:SetPoint("TOPLEFT", scroll.child, "TOPLEFT", 6, -8)
  ui.all = RF.Widgets.CreateButton(frame.body, { label = "Tick all", width = 96, height = 30, onClick = tickAll })
  ui.all:SetPoint("BOTTOMLEFT", frame.body, "BOTTOMLEFT", 12, 10)
  ui.ask = RF.Widgets.CreateButton(frame.body, {
    label = "Ask the raid", width = 150, height = 30, variant = "accent",
    onClick = function()
      if Bags.Ask() > 0 and #Bags.List() == 0 then hide() else redraw() end
    end,
  })
  ui.ask:SetPoint("BOTTOMRIGHT", frame.body, "BOTTOMRIGHT", -12, 10)
  Bags.ui = ui
end

local function show()
  if not ui then build() end
  ui.frame:Show()
  ui.frame:Raise() -- over `/tk` when opened from there in a fight
  if not events then
    events = CreateFrame("Frame")
    events:SetScript("OnEvent", look)
  end
  events:RegisterEvent("BAG_UPDATE_DELAYED")
  if not ticker and C_Timer and C_Timer.NewTicker then ticker = C_Timer.NewTicker(20, look) end
  redraw()
end

--- `/tk loot bags`.
function Bags.Open()
  if not Loot.IsEnabled() then return RF.PrintError("The loot council is off. Turn it on with /tk loot on.") end
  if not Loot.AmLead() then
    return RF.PrintError("Only a council member with lead or assist can ask the raid about loot. Trade it to one of them.")
  end
  if inEncounter then
    wantOpen = true
    return RF.Print("Your loot will open after the pull.")
  end
  if ui then ui.frame:GoHome() end -- it may have been dragged off the screen
  show()
end

local function pullStarted()
  inEncounter = true
  if ui and ui.frame:IsShown() then
    wantOpen = true
    hide()
  end
end
RF.RegisterCallback("ENCOUNTER_STARTED", Bags, pullStarted)
RF.RegisterCallback("ENCOUNTER_RECOVERED", Bags, pullStarted)
RF.RegisterCallback("ENCOUNTER_ENDED", Bags, function()
  inEncounter = false
  if wantOpen then
    wantOpen = false
    if Loot.IsEnabled() then show() end
  end
end)
RF.RegisterCallback("LOOT_CHANGED", Bags, function() redraw() end)

local function followSwitch()
  if Loot.IsEnabled() then return end
  wantOpen = false
  if ui and ui.frame:IsShown() then hide() end
end
RF.RegisterCallback("MODULE_TOGGLED", Bags, followSwitch)
RF.RegisterCallback("PROFILE_CHANGED", Bags, followSwitch)
RF.RegisterCallback("SETTING_CHANGED", Bags, function(_, key)
  if key == "modules.Loot.enabled" then followSwitch() end
end)

Loot.Words.bags = function() Bags.Open() end

return Bags
