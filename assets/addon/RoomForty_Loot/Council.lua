-- [RoomForty_Loot] The council window: every drop of a boss, what each raider
-- picked, votes and awards. `Council.View` is plain logic (no frames); the rest
-- draws it. The window only changes a session through the shared actions.

local RF = _G.RoomForty
local Loot = RF.Loot
local Setup, Session = Loot.Setup, Loot.Session

local Council = {}
Loot.Council = Council
local View = {}
Council.View = View

local AUTO_OPEN_AGE = 12 * 3600 -- a forgotten session must not pop up every login
local CLOSED_AGE = 12 * 3600 -- how long closed loot stays in the switcher
local DIFFICULTY = { [14] = "Normal", [15] = "Heroic", [16] = "Mythic" }
local SEASON_KINDS = {
  { "bis", "BiS" }, { "upgrade", "upgrade" }, { "tier", "tier" }, { "catalyst", "catalyst" }, { "offspec", "offspec" },
  { "tmog", "tmog" },
}

-- ---- View logic --------------------------------------------------------------

local function capital(key)
  local name = string.match(tostring(key), "^([^%-]+)") or tostring(key)
  return (string.gsub(name, "^%l", string.upper))
end

local function specName(spec)
  if type(spec) == "string" then return spec end
  if type(spec) ~= "number" or spec == 0 or type(GetSpecializationInfoByID) ~= "function" then return "" end
  local ok, _, name = pcall(GetSpecializationInfoByID, spec)
  return ok and type(name) == "string" and not RF.IsSecret(name) and name or ""
end

--- What we need to know about people: the raid, and the guild data by key.
function View.Context()
  local data = RF.GetData()
  local chars, classes = {}, {}
  local roster = data and type(data.roster) == "table" and data.roster.chars
  for _, c in pairs(type(roster) == "table" and roster or {}) do
    if type(c) == "table" and c.key then
      classes[c.key] = type(c.class) == "string" and string.upper((string.gsub(c.class, "[%s_]", ""))) or nil
    end
  end
  local loot = data and type(data.loot) == "table" and data.loot.chars
  for _, c in pairs(type(loot) == "table" and loot or {}) do
    if type(c) == "table" and c.key then chars[c.key] = c end
  end
  return { roster = Loot.Roster(), chars = chars, classes = classes }
end

function View.Name(ctx, key)
  local m, c = ctx.roster[key], ctx.chars[key]
  return m and m.name or c and c.name or capital(key)
end

function View.Class(ctx, key)
  local m = ctx.roster[key]
  return m and m.class or ctx.classes[key]
end

--- Items won this season that the council handed out (never bonus or personal
--- rolls), and the same by kind. Nil when the guild data knows nothing.
function View.Season(char)
  local byKind = char and type(char.ledger) == "table" and char.ledger.byKind
  if type(byKind) ~= "table" then return nil end
  local total, parts = 0, {}
  for _, kind in ipairs(SEASON_KINDS) do
    local n = tonumber(byKind[kind[1]]) or 0
    total = total + n
    if n > 0 then parts[#parts + 1] = n .. " " .. kind[2] end
  end
  return total, table.concat(parts, ", ")
end

local function seasonText(char)
  local total, parts = View.Season(char)
  if not total then return "Not known" end
  if total == 0 then return "Nothing yet" end
  return string.format("%d item%s: %s", total, total == 1 and "" or "s", parts)
end

--- The item numbers of a session that have arrived, in order.
function View.Items(s)
  local out = {}
  for i, item in pairs(s.items) do
    if item.l then out[#out + 1] = i end
  end
  table.sort(out)
  return out
end

--- What the drop is. `token` also comes from the test session's own mark.
function View.Item(s, i)
  local item = s.items[i]
  local d = Loot.Items.Describe(item.l)
  return d, d.token or item.token or false
end

--- Who should answer item `i`: raid members whose class can use it, and anyone
--- who answered anyway. `ready` when nobody who is online still has to. `cant`: whose
--- class can't use it. They may answer for its looks and can be awarded it, but nobody
--- waits for them.
function View.Counts(s, i, ctx)
  local l = s.items[i].l
  local out = { of = 0, answered = 0, passed = {}, missing = {}, offline = {}, cant = {} }
  for _, key in ipairs(Session.Answered(s, i)) do
    out.of, out.answered = out.of + 1, out.answered + 1
    if Session.Answer(s, i, key).a == "pass" then out.passed[#out.passed + 1] = key end
  end
  for key, m in pairs(ctx.roster) do
    if Session.Answer(s, i, key) then
      -- counted above
    elseif Loot.Items.CanUse(l, m.class) then
      out.of = out.of + 1
      local list = m.online and out.missing or out.offline
      list[#list + 1] = key
    else
      out.cant[#out.cant + 1] = key
    end
  end
  local function byName(a, b) return View.Name(ctx, a) < View.Name(ctx, b) end
  table.sort(out.passed, byName)
  table.sort(out.missing, byName)
  table.sort(out.offline, byName)
  table.sort(out.cant, byName)
  out.ready = #out.missing == 0
  return out
end

local function joined(names)
  if #names > 3 then
    return table.concat(names, ", ", 1, 3) .. " and " .. (#names - 3) .. " more"
  end
  if #names < 2 then return names[1] or "" end
  return table.concat(names, ", ", 1, #names - 1) .. " and " .. names[#names]
end

--- "18 of 20 answered, 13 passed, waiting for Merek and Nyx"
function View.CountText(counts, ctx)
  if counts.of == 0 then return "Nobody here can use it" end
  local text = string.format("%d of %d answered", counts.answered, counts.of)
  if #counts.passed > 0 then text = text .. ", " .. #counts.passed .. " passed" end
  if #counts.missing > 0 then
    local names = {}
    for n, key in ipairs(counts.missing) do names[n] = View.Name(ctx, key) end
    text = text .. ", waiting for " .. joined(names)
  end
  if #counts.offline > 0 then text = text .. ", " .. #counts.offline .. " offline" end
  return text
end

--- The first copy nobody has been given, or nil.
function View.Free(s, i)
  for copy = 1, s.items[i].c or 1 do
    if not Session.Winner(s, i, copy) then return copy end
  end
  return nil
end

--- The winners of item `i` in copy order, as `{ key, copy }`.
function View.Winners(s, i)
  local out = {}
  for copy = 1, s.items[i].c or 1 do
    local key = Session.Winner(s, i, copy)
    if key then out[#out + 1] = { key = key, copy = copy } end
  end
  return out
end

--- The tile's second line: `text, tone, winners, tail`; `tail` follows the names.
function View.Status(s, i, ctx)
  local skipped = Session.State(s, i) == "skip"
  local winners = View.Winners(s, i)
  if #winners > 0 then
    local names = {}
    for n, w in ipairs(winners) do names[n] = View.Name(ctx, w.key) end
    local left = (s.items[i].c or 1) - #winners
    local tail = left <= 0 and "" or skipped and ", rest skipped" or (", " .. left .. " left")
    return table.concat(names, ", ") .. tail, "statusGreen", winners, tail
  end
  if skipped then return "Skipped", "textMuted" end
  local counts = View.Counts(s, i, ctx)
  if counts.of == 0 then return "Nobody can use it", "textSecondary" end
  if counts.ready then return "Ready to award", "statusGreen" end
  return string.format("%d of %d answered", counts.answered, counts.of), "textSecondary"
end

--- Nothing left to decide: every item is skipped or all its copies are given.
function View.Finished(s)
  local list = View.Items(s)
  if #list == 0 or (s.n and #list < s.n) then return false end
  for _, i in ipairs(list) do
    if Session.State(s, i) ~= "skip" and View.Free(s, i) then return false end
  end
  return true
end

--- Copies given and copies in all; skipped copies count for neither.
function View.Progress(s)
  local given, total = 0, 0
  for _, i in ipairs(View.Items(s)) do
    local n = #View.Winners(s, i)
    given = given + n
    total = total + (Session.State(s, i) == "skip" and n or s.items[i].c or 1)
  end
  return given, total
end

--- The next item after `from` that still needs an award (wrapping), or nil.
function View.NextItem(s, from)
  local list, best = View.Items(s), nil
  for _, i in ipairs(list) do
    if Session.State(s, i) ~= "skip" and View.Free(s, i) then
      if i > from then return i end
      best = best or i
    end
  end
  return best
end

--- Real loot is for the council, with the module on. A test session is our own.
function View.Visible(s)
  return s.x and true or (Loot.IsEnabled() and Setup.AmCouncil())
end

--- The sessions the window offers: the open ones, then those closed in the last
--- 12 hours so their awards can still be changed, each newest first.
function View.Sessions()
  local open, closed = {}, {}
  for _, s in pairs(Loot.Sessions()) do
    if View.Visible(s) and #View.Items(s) > 0 then
      if not s.closed then
        open[#open + 1] = s
      elseif RF.ServerTime() - s.closed.q / 1000 < CLOSED_AGE then -- `q` is when, in thousandths
        closed[#closed + 1] = s
      end
    end
  end
  local function newer(a, b)
    if a.t ~= b.t then return a.t > b.t end
    return a.id > b.id
  end
  table.sort(open, newer)
  table.sort(closed, newer)
  for _, s in ipairs(closed) do open[#open + 1] = s end
  return open
end

--- One raider's line about item `i`.
function View.Row(s, i, key, ctx, hide)
  local a = Session.Answer(s, i, key)
  local d, token = View.Item(s, i)
  local char = ctx.chars[key]
  local button = a and Setup.Answer(a.a)
  local row = {
    key = key, name = View.Name(ctx, key), class = View.Class(ctx, key), spec = specName(char and char.spec),
    note = a and a.n, answerId = a and a.a, kind = button and button.kind,
    answer = button and button.short or a and a.a or "No answer",
    votes = Session.Votes(s, i, key), season = View.Season(char), seasonText = seasonText(char),
    voted = false, copies = {}, voters = {},
  }
  local mine = s.items[i].votes[RF.GetPlayerKey()]
  row.voted = mine and mine[key] and mine[key].v == 1 or false
  for voter, votes in pairs(s.items[i].votes) do
    if votes[key] and votes[key].v == 1 then row.voters[#row.voters + 1] = View.Name(ctx, voter) end
  end
  table.sort(row.voters)
  for _, w in ipairs(View.Winners(s, i)) do
    if w.key == key then row.copies[#row.copies + 1] = w.copy end
  end
  if a and a.w then
    row.worn = table.concat(a.w, " and ")
    -- For two slots the gain is against the lower one: that is what gets replaced.
    if d.ilvl then row.gain = d.ilvl - math.min(unpack(a.w)) end
  end
  if not token then
    local wish = char and type(char.wishlist) == "table" and char.wishlist[d.id]
    row.wish = wish and wish.rank and ("#" .. wish.rank) or char and "Not listed" or "Not known"
    row.wishNote = wish and wish.note
  end
  -- Tier pieces for tokens (count and "finishes 4") go here in a later pass.
  if hide then row.votes, row.voters = nil, nil end
  return row
end

--- Everyone who wants item `i`: by the answer's place in the server's list, then
--- votes, then less loot this season, then name. Hidden votes don't sort, or the
--- order would give them away.
function View.Rows(s, i, ctx, hide)
  local order = {}
  for n, a in ipairs(Setup.All()) do order[a.id] = n end
  local rows = {}
  for _, key in ipairs(Session.Answered(s, i)) do
    if Session.Answer(s, i, key).a ~= "pass" then rows[#rows + 1] = View.Row(s, i, key, ctx, hide) end
  end
  table.sort(rows, function(a, b)
    local x, y = order[a.answerId] or 99, order[b.answerId] or 99
    if x ~= y then return x < y end
    if (a.votes or 0) ~= (b.votes or 0) then return (a.votes or 0) > (b.votes or 0) end
    if (a.season or 0) ~= (b.season or 0) then return (a.season or 0) < (b.season or 0) end
    if a.name ~= b.name then return a.name < b.name end
    return a.key < b.key
  end)
  return rows
end

--- Votes are hidden only while you ask for it and the item still has a free copy.
function View.VotesHidden(s, i)
  return RF.Profile.Get("loot.hideVotes") == true and View.Free(s, i) ~= nil
end

-- ---- Window ------------------------------------------------------------------
-- Built on first need, rows and tiles pooled, redrawn at most once a frame.

local W, H = 1120, 600
local SIDE = 292
local LIST_W = W - 4 - SIDE
local TILE_W, TILE_H = 210, 54
local ROW_H, FOLD_H = 53, 30
-- Where each column starts. The sim gain column of a later pass goes between
-- `worn` and `last` (move `last` and `votes` right).
local COL = { raider = 16, answer = 300, worn = 430, last = 565, votes = 700 }
local TONE = {
  bis = { 0.984, 0.749, 0.141 }, upgrade = { 0.220, 0.741, 0.973 }, tier = { 0.220, 0.741, 0.973 },
  catalyst = { 0.941, 0.671, 0.988 }, offspec = { 0.796, 0.835, 0.882 }, tmog = { 0.941, 0.671, 0.988 },
  other = { 0.580, 0.639, 0.722 },
}
local TONE_BY_ID = {
  ["minor-upgrade"] = { 0.647, 0.706, 0.988 }, ["1p"] = { 0.647, 0.706, 0.988 }, ["4p"] = { 0.984, 0.749, 0.141 },
}
local EPIC = { 0.847, 0.706, 0.996 }

local ui -- the window's parts, once built
local state = { sid = nil, item = nil, who = nil, unfolded = {} }
local seen = setmetatable({}, { __mode = "k" }) -- sessions we already opened for
local wanted, encounter = false, false
local pending, dirtyAll, dirtyItems = false, false, {}
local watcher, closingForPull, retrying

local schedule, render

local function session()
  return state.sid and Loot.Get(state.sid)
end

local function mayAward(s)
  return s.x and true or Loot.AmLead()
end

local function text(parent, size, colorKey, width, justify)
  local fs = parent:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  RF.Theme.StyleFontString(fs, size, colorKey or "textPrimary", "window")
  if width then fs:SetWidth(width) end
  fs:SetJustifyH(justify or "LEFT")
  fs:SetWordWrap(false)
  return fs
end

local function paint(fs, c)
  fs:SetTextColor(c[1], c[2], c[3], 1)
end

local function themed(fs, key)
  paint(fs, RF.Theme.GetColor(key))
end

local function classPaint(fs, classToken)
  paint(fs, RF.Theme.CLASS_COLORS[classToken or ""] or RF.Theme.GetColor("textPrimary"))
end

local function colored(name, classToken)
  return "|cff" .. RF.Theme.GetClassHex(classToken) .. name .. "|r"
end

local function box(parent, bg, border, name)
  local f = CreateFrame("Frame", name, parent, "BackdropTemplate")
  RF.Theme.ApplyBackdrop(f, bg, border)
  return f
end

local function shown(frame, on)
  if on then frame:Show() else frame:Hide() end
end

-- `fixed`: as wide as its place, whatever it says.
local function button(parent, label, width, height, onClick, variant, fixed)
  return RF.Widgets.CreateButton(parent,
    { label = label, width = width, height = height, onClick = onClick, variant = variant, fixed = fixed })
end

local function itemTooltip(frame)
  frame:SetScript("OnEnter", function(self)
    local tip, s = GameTooltip, session()
    local item = s and self.i and s.items[self.i]
    if not tip or not item or not tip.SetHyperlink then return end
    tip:SetOwner(self, "ANCHOR_BOTTOMRIGHT")
    pcall(tip.SetHyperlink, tip, (View.Item(s, self.i)).link or item.l)
    tip:Show()
  end)
  frame:SetScript("OnLeave", function()
    if GameTooltip then GameTooltip:Hide() end
  end)
end

local function select_(i)
  if state.item ~= i then
    state.item, state.who, state.unfolded, state.noPick = i, nil, {}, nil
  end
  if ui and ui.ask then ui.ask:Hide() end
end

local function selectSession(sid)
  if state.sid ~= sid then
    state.sid, state.item = sid, nil
    select_(nil)
  end
end

-- ---- Asking once -------------------------------------------------------------

local function ask(question, yes)
  if not ui.ask then
    -- Named: the game closes windows on Escape by their global name.
    local f = box(ui.frame, "bgShell", "accentCyan", "RoomFortyLootCouncilAsk")
    f:SetSize(380, 130)
    f:SetPoint("CENTER", ui.frame, "CENTER", 0, 0)
    f:SetFrameLevel(ui.frame:GetFrameLevel() + 20)
    f:EnableMouse(true)
    f.text = text(f, 13, "textPrimary", 348, "CENTER")
    f.text:SetWordWrap(true)
    f.text:SetPoint("TOP", f, "TOP", 0, -20)
    f.yes = button(f, "Yes", 110, 30, function()
      local fn = f.fn
      f:Hide()
      if fn then fn() end
    end, "accent")
    f.yes:SetPoint("BOTTOMRIGHT", f, "BOTTOM", -4, 14)
    f.no = button(f, "Cancel", 110, 30, function() f:Hide() end)
    f.no:SetPoint("BOTTOMLEFT", f, "BOTTOM", 4, 14)
    f:Hide()
    RF.Widgets.CloseOnEscape(f, function() f.fn = nil end)
    ui.ask = f
  end
  ui.ask.fn = yes
  ui.ask.text:SetText(question)
  ui.ask:Show()
end

-- ---- What the buttons do -----------------------------------------------------

local function award(s, i, key)
  local copy = View.Free(s, i)
  if not copy or not key or not mayAward(s) then return end
  local ctx = View.Context()
  local name = View.Name(ctx, key)
  local function answerNow()
    local a = Session.Answer(s, i, key)
    return a and a.a ~= "pass" and a.a or nil, a
  end
  local function go()
    -- Another lead may have given this copy while we were being asked.
    if Session.State(s, i) == "skip" then return end
    if Session.Winner(s, i, copy) or not Loot.Award(s.id, i, copy, key, (answerNow())) then return end
    if not View.Free(s, i) then
      local nextItem = View.NextItem(s, i)
      if nextItem then
        select_(nextItem)
        -- A second click meant for this item must not award the next one.
        state.noPick = true
      end
    end
    schedule()
  end
  local doubts = {}
  for _, w in ipairs(View.Winners(s, i)) do
    if w.key == key then doubts[1] = name .. " already has copy " .. w.copy .. "." end
  end
  local answerId, a = answerNow()
  if not answerId then
    doubts[#doubts + 1] = name .. (a and " passed." or " has not answered.")
  end
  if #doubts == 0 then return go() end
  ask(table.concat(doubts, " ") .. " Award it to them anyway?", go)
end

local function askAgain()
  local s, i = session(), state.item
  if not s or not i then return end
  ask("Ask everyone again? The answers so far are thrown away.", function()
    -- Another lead may have given or skipped it while we were being asked.
    if #View.Winners(s, i) == 0 and Session.State(s, i) ~= "skip" and Loot.SetItemState(s.id, i, "again") then
      state.who = nil
      schedule()
    end
  end)
end

local function skip()
  local s, i = session(), state.item
  if not s or not i then return end
  local skipped = Session.State(s, i) == "skip"
  if Loot.SetItemState(s.id, i, skipped and "open" or "skip") and not skipped then
    select_(View.NextItem(s, i) or i)
  end
  schedule()
end

local function closeLoot()
  local s = session()
  if s and View.Finished(s) and Loot.Close(s.id) then
    state.sid = nil
    local nextUp = View.Sessions()[1]
    if nextUp and not nextUp.closed then
      selectSession(nextUp.id)
    else
      wanted = false
      Council.Apply()
    end
    schedule()
  end
end

-- ---- Building ----------------------------------------------------------------

local function createTile(n)
  local t = CreateFrame("Button", nil, ui.tiles.child, "BackdropTemplate")
  t:SetSize(TILE_W, TILE_H)
  t:SetPoint("TOPLEFT", ui.tiles.child, "TOPLEFT", ((n - 1) % 5) * (TILE_W + 8), -math.floor((n - 1) / 5) * (TILE_H + 8))
  t.icon = t:CreateTexture(nil, "ARTWORK")
  t.icon:SetSize(38, 38)
  t.icon:SetPoint("LEFT", t, "LEFT", 7, 0)
  t.copies = text(t, 12, "textPrimary")
  t.copies:SetPoint("BOTTOMRIGHT", t.icon, "BOTTOMRIGHT", 3, -3)
  t.name = text(t, 13.5, "textPrimary", TILE_W - 62)
  t.name:SetPoint("TOPLEFT", t, "TOPLEFT", 54, -11)
  t.status = text(t, 12.5, "textSecondary", TILE_W - 62)
  t.status:SetPoint("TOPLEFT", t.name, "BOTTOMLEFT", 0, -4)
  t:SetScript("OnClick", function(self)
    select_(self.i)
    schedule()
  end)
  itemTooltip(t)
  ui.tile[n] = t
  return t
end

-- One text in the middle of the row, or two around it: what stands alone lines up with
-- the answer and the vote.
local function stack(row, x, upper, lower)
  local both = (upper:GetText() or "") ~= "" and (lower:GetText() or "") ~= ""
  upper:ClearAllPoints()
  lower:ClearAllPoints()
  upper:SetPoint(both and "BOTTOMLEFT" or "LEFT", row, "LEFT", x, both and 1 or 0)
  lower:SetPoint(both and "TOPLEFT" or "LEFT", row, "LEFT", x, both and -3 or 0)
end

local function createRow(n)
  local r = CreateFrame("Button", nil, ui.list.child)
  r:SetSize(LIST_W - 10, ROW_H)
  r.bg = r:CreateTexture(nil, "BACKGROUND")
  r.bg:SetAllPoints(r)
  r.mark = r:CreateTexture(nil, "OVERLAY")
  r.mark:SetWidth(2)
  r.mark:SetPoint("TOPLEFT", r, "TOPLEFT", 0, 0)
  r.mark:SetPoint("BOTTOMLEFT", r, "BOTTOMLEFT", 0, 0)
  r.line = r:CreateTexture(nil, "BORDER")
  r.line:SetHeight(RF.Theme.Pixel(r))
  r.line:SetPoint("BOTTOMLEFT", r, "BOTTOMLEFT", 0, 0)
  r.line:SetPoint("BOTTOMRIGHT", r, "BOTTOMRIGHT", 0, 0)
  local hair = RF.Theme.GetColor("divider")
  r.line:SetColorTexture(hair[1], hair[2], hair[3], hair[4])
  r.name = text(r, 13)
  r.spec = text(r, 12.5, "textSecondary")
  r.spec:SetPoint("LEFT", r.name, "RIGHT", 8, 0)
  r.note = text(r, 12.5, "textSecondary", COL.answer - COL.raider - 10)
  r.dot = r:CreateTexture(nil, "ARTWORK")
  r.dot:SetSize(8, 8)
  r.dot:SetPoint("LEFT", r, "LEFT", COL.answer, 0)
  r.answer = text(r, 13.5, "textPrimary", COL.worn - COL.answer - 18)
  r.answer:SetPoint("LEFT", r.dot, "RIGHT", 7, 0)
  r.gain = text(r, 13.5, "textPrimary", COL.last - COL.worn - 8)
  r.worn = text(r, 12.5, "textSecondary", COL.last - COL.worn - 8)
  r.last = text(r, 13.5, "textSecondary", COL.votes - COL.last - 8)
  r.last:SetPoint("LEFT", r, "LEFT", COL.last, 0)
  r.vote = button(r, "0", 80, 28, function()
    local s = session()
    if s and r.key then
      local mine = s.items[state.item].votes[RF.GetPlayerKey()]
      local on = mine and mine[r.key] and mine[r.key].v == 1
      Loot.Vote(s.id, state.item, r.key, not on)
      schedule()
    end
  end, nil, true)
  r.vote:SetPoint("LEFT", r, "LEFT", COL.votes, 0)
  r:SetScript("OnClick", function(self)
    state.who = self.key
    if ui.ask then ui.ask:Hide() end
    schedule()
  end)
  ui.row[n] = r
  return r
end

local function createFold(kind)
  local f = button(ui.list.child, "", LIST_W - 10, FOLD_H, function()
    state.unfolded[kind] = not state.unfolded[kind]
    schedule()
  end, "ghost", true)
  ui.fold[kind] = f
  return f
end

local function build()
  local f = RF.Widgets.CreateWindowShell({
    name = "RoomFortyLootCouncil", title = "Loot council", width = W, height = H, clamped = true,
    onClose = function(self)
      -- Alt-Z hides the whole UI without closing us; a boss pull hides us to come back.
      if closingForPull or self:IsShown() then return end
      wanted = false
      if ui.ask then
        -- Already out of sight with us, so its own OnHide never comes: take it off
        -- the Escape list, or the next Escape would close nothing.
        ui.ask:Hide()
        ui.ask.fn = nil
        RF.Widgets.PopDialog(ui.ask)
      end
    end,
  })
  ui = { frame = f, tile = {}, row = {}, fold = {} }
  Council.ui = ui
  if RF.Mover then
    RF.Mover.RegisterAnchor("lootCouncil", f, { x = 0, y = 0 })
    f:HookScript("OnDragStop", function(self) RF.Mover.SaveFramePosition("lootCouncil", self) end)
  end
  local body = f.body

  ui.progress = text(f.header, 13.5, "textSecondary", nil, "RIGHT")
  ui.progress:SetPoint("RIGHT", f.header, "RIGHT", -48, 0)

  ui.lead = text(body, 12.5, "textSecondary", 600)
  ui.lead:SetPoint("TOPLEFT", body, "TOPLEFT", 14, -8)

  local tiles = box(body, "bgSidebar", "borderHairline")
  tiles:SetPoint("TOPLEFT", body, "TOPLEFT", 0, -28)
  tiles:SetPoint("TOPRIGHT", body, "TOPRIGHT", 0, -28)
  ui.tileStrip = tiles
  ui.tiles = RF.Widgets.CreateScrollContainer(tiles,
    { left = 10, right = 6, top = 8, bottom = 8, childWidth = 5 * TILE_W + 32, fixedChildWidth = true, wheelStep = TILE_H + 8 })

  local footer = box(body, "bgSidebar", "borderHairline")
  footer:SetHeight(48)
  footer:SetPoint("BOTTOMLEFT", body, "BOTTOMLEFT", 0, 0)
  footer:SetPoint("BOTTOMRIGHT", body, "BOTTOMRIGHT", 0, 0)
  ui.footer = footer
  ui.footnote = text(footer, 12.5, "textSecondary", 520)
  ui.footnote:SetPoint("LEFT", footer, "LEFT", 14, 0)
  ui.trades = button(footer, "Trades", 80, 30, function()
    if Loot.Trades and Loot.Trades.Open then Loot.Trades.Open() end
  end)
  ui.close = button(footer, "Close loot", 100, 30, closeLoot, "accent")
  ui.skip = button(footer, "Skip item", 90, 30, skip)
  ui.again = button(footer, "Ask again", 90, 30, askAgain)
  ui.hide = button(footer, "Hide votes", 96, 30, function()
    RF.Profile.SetOverride("loot.hideVotes", RF.Profile.Get("loot.hideVotes") ~= true)
    dirtyAll = true
    schedule()
  end)

  local side = box(body, "bgCard", "borderHairline")
  side:SetWidth(SIDE)
  side:SetPoint("TOPRIGHT", tiles, "BOTTOMRIGHT", 0, 0)
  side:SetPoint("BOTTOMRIGHT", footer, "TOPRIGHT", 0, 0)
  local p = {}
  ui.side = p
  p.name = text(side, 15, "textPrimary", SIDE - 32)
  p.name:SetPoint("TOPLEFT", side, "TOPLEFT", 16, -14)
  p.sub = text(side, 12.5, "textSecondary", SIDE - 32)
  p.sub:SetPoint("TOPLEFT", p.name, "BOTTOMLEFT", 0, -4)
  p.note = text(side, 13.5, "textPrimary", SIDE - 32)
  p.note:SetWordWrap(true)
  p.note:SetPoint("TOPLEFT", side, "TOPLEFT", 16, -60)
  p.facts = {}
  for n, label in ipairs({ "Worn at pull", "Wishlist note", "This season", "Voted" }) do
    local dt = text(side, 13.5, "textSecondary")
    dt:SetPoint("TOPLEFT", side, "TOPLEFT", 16, -104 - (n - 1) * 36)
    dt:SetText(label)
    local dd = text(side, 13.5, "textPrimary", SIDE - 124)
    dd:SetWordWrap(true)
    dd:SetPoint("TOPLEFT", side, "TOPLEFT", 108, -104 - (n - 1) * 36)
    p.facts[n] = { dt = dt, dd = dd }
  end
  p.message = text(side, 13.5, "textSecondary", SIDE - 32)
  p.message:SetWordWrap(true)
  p.message:SetPoint("BOTTOMLEFT", side, "BOTTOMLEFT", 16, 60)
  p.award = button(side, "Award", SIDE - 32, 38, function()
    local s = session()
    if s and state.item then award(s, state.item, state.who) end
  end, "accent", true)
  p.award:SetPoint("BOTTOM", side, "BOTTOM", 0, 14)
  p.undo = button(side, "Undo", SIDE - 32, 28, function()
    local s, i, copy, key = session(), state.item, p.undo.copy, p.undo.key
    if not (s and i and copy) then return end
    local function go()
      -- Not when another lead has moved this copy since the button was drawn.
      if Session.Winner(s, i, copy) == key and Loot.Undo(s.id, i, copy) then schedule() end
    end
    local won = s.items[i].awards[copy]
    if won and won.given then
      ask(View.Name(View.Context(), key) .. " already has it. Undo anyway?", go)
    else
      go()
    end
  end, nil, true)
  p.frame = side

  local head = CreateFrame("Frame", nil, body)
  head:SetSize(LIST_W, 74)
  head:SetPoint("TOPLEFT", tiles, "BOTTOMLEFT", 0, 0)
  ui.head = head
  ui.itemName = text(head, 13.5, "textPrimary", 320)
  ui.itemName:SetPoint("TOPLEFT", head, "TOPLEFT", 16, -10)
  ui.itemKind = text(head, 12.5, "textSecondary", 320)
  ui.itemKind:SetPoint("TOPLEFT", ui.itemName, "BOTTOMLEFT", 0, -4)
  ui.itemHover = CreateFrame("Button", nil, head)
  ui.itemHover:SetSize(320, 36)
  ui.itemHover:SetPoint("TOPLEFT", head, "TOPLEFT", 16, -8)
  itemTooltip(ui.itemHover)
  ui.counts = text(head, 12.5, "textSecondary", 440, "RIGHT")
  ui.counts:SetPoint("TOPRIGHT", head, "TOPRIGHT", -16, -12)
  local track = head:CreateTexture(nil, "BACKGROUND")
  track:SetSize(170, 4)
  track:SetPoint("TOPRIGHT", head, "TOPRIGHT", -16, -32)
  local trackColor = RF.Theme.GetColor("bgButton")
  track:SetColorTexture(trackColor[1], trackColor[2], trackColor[3], 1)
  ui.bar = head:CreateTexture(nil, "ARTWORK")
  ui.bar:SetHeight(4)
  ui.bar:SetPoint("TOPLEFT", track, "TOPLEFT", 0, 0)
  local cyan = RF.Theme.GetColor("accentCyan")
  ui.bar:SetColorTexture(cyan[1], cyan[2], cyan[3], 1)
  local columns = {}
  for key, label in pairs({ raider = "Raider", answer = "Answer", worn = "Worn at pull", last = "Wishlist", votes = "Votes" }) do
    columns[key] = text(head, 12.5, "textSecondary")
    columns[key]:SetPoint("BOTTOMLEFT", head, "BOTTOMLEFT", COL[key], 6)
    columns[key]:SetText(label)
  end
  ui.lastColumn = columns.last

  local well = box(body, "bgWell", "borderHairline")
  well:SetPoint("TOPLEFT", head, "BOTTOMLEFT", 0, 0)
  well:SetPoint("BOTTOMRIGHT", side, "BOTTOMLEFT", 0, 0)
  ui.list = RF.Widgets.CreateScrollContainer(well, { childWidth = LIST_W - 10, fixedChildWidth = true, wheelStep = ROW_H })
  ui.empty = text(ui.list.child, 13.5, "textSecondary", LIST_W - 40)
  ui.empty:SetPoint("TOPLEFT", ui.list.child, "TOPLEFT", 16, -14)
end

-- ---- Drawing -----------------------------------------------------------------

local function sessionTitle(s)
  local boss = Loot.BossName(s.b) or s.b == 0 and (s.x and "Test session" or "Added items") or "Boss"
  local difficulty = DIFFICULTY[s.d]
  return difficulty and (boss .. ", " .. difficulty) or boss
end

local function clock(t)
  return (date or os.date)("%H:%M", t)
end

local function drawHeader(s, sessions)
  ui.frame.subtitleText:SetText(sessionTitle(s) .. (s.closed and " (closed)" or ""))
  local given, total = View.Progress(s)
  local progress = string.format("%d of %d awarded", given, total)
  local elsewhere, options = 0, {}
  for n, other in ipairs(sessions) do
    local g, t = View.Progress(other)
    if other.id ~= s.id and not other.closed then elsewhere = elsewhere + t - g end
    local rest = other.closed and "(closed)" or string.format("· %d to award", t - g)
    options[n] = { other.id, string.format("%s %s %s", sessionTitle(other), clock(other.t), rest) }
  end
  if elsewhere > 0 then progress = progress .. " · " .. elsewhere .. " to award in other loot" end
  ui.progress:SetText(progress)
  if #sessions > 1 and not ui.switch then
    ui.switch = RF.Widgets.CreateDropdown(ui.frame.body, { width = 300, onChange = function(sid)
      selectSession(sid)
      schedule()
    end })
    ui.switch:SetPoint("TOPRIGHT", ui.frame.body, "TOPRIGHT", -10, -1)
  end
  if ui.switch then
    ui.switch:SetOptions(options)
    ui.switch:SetValue(s.id, true)
    shown(ui.switch, #sessions > 1)
  end
end

local function drawLead(ctx)
  local reason = Setup.Reason()
  local key, why = Loot.LootLeader()
  themed(ui.lead, reason and "statusAmber" or "textSecondary")
  if reason then
    ui.lead:SetText(reason)
  elseif key then
    ui.lead:SetText("Loot leader: " .. colored(View.Name(ctx, key), View.Class(ctx, key)) .. " (" .. why .. ")")
  else
    ui.lead:SetText("No loot leader: " .. why)
  end
  local mine = key == RF.GetPlayerKey() and Loot.IsEnabled()
  if mine and not ui.handOver then
    ui.handOver = RF.Widgets.CreateDropdown(ui.frame.body, { width = 150, placeholder = "Hand over", onChange = function(v)
      Loot.HandOver(v ~= "auto" and v or nil)
      ui.handOver:SetValue(nil, true)
      schedule()
    end })
    ui.handOver:SetPoint("TOPLEFT", ui.frame.body, "TOPLEFT", 620, -1)
  end
  if ui.handOver then
    if mine then
      local options = {}
      for other, m in pairs(ctx.roster) do
        if other ~= key and m.assist and Setup.IsCouncil(other) then options[#options + 1] = { other, m.name } end
      end
      table.sort(options, function(a, b) return a[2] < b[2] end)
      options[#options + 1] = { "auto", "Automatic" }
      ui.handOver:SetOptions(options)
    end
    shown(ui.handOver, mine)
  end
end

local function drawTile(s, n, i, ctx)
  local t = ui.tile[n] or createTile(n)
  local d = View.Item(s, i)
  local on = i == state.item
  t.i = i
  RF.Theme.ApplyBackdrop(t, on and "bgAccentBtn" or "bgCard", on and "accentCyan" or "borderHairline")
  t.icon:SetTexture(d.icon)
  t.name:SetText(d.name)
  local copies = s.items[i].c or 1
  t.copies:SetText(copies > 1 and (copies .. "x") or "")
  local status, tone, winners, tail = View.Status(s, i, ctx)
  if winners then
    local names = {}
    for k, w in ipairs(winners) do names[k] = colored(View.Name(ctx, w.key), View.Class(ctx, w.key)) end
    status = table.concat(names, ", ") .. tail
  end
  themed(t.status, tone)
  t.status:SetText(status)
  t:Show()
end

local function drawTiles(s, list, ctx)
  for n, i in ipairs(list) do drawTile(s, n, i, ctx) end
  for n = #list + 1, #ui.tile do ui.tile[n]:Hide() end
  local lines = math.max(1, math.ceil(#list / 5))
  -- Two lines show; more scroll. The window grows for the second, so the list and
  -- the side panel keep their room.
  local visible = math.min(lines, 2)
  ui.tileStrip:SetHeight(visible * (TILE_H + 8) + 8)
  ui.frame:SetHeight(H + (visible - 1) * (TILE_H + 8))
  ui.tiles.child:SetHeight(lines * (TILE_H + 8) - 8)
  ui.tiles.UpdateScrollRange()
end

local function drawRow(n, row, y, lastText)
  local r = ui.row[n] or createRow(n)
  local won = #row.copies > 0
  local selected = row.key == state.who
  r.key = row.key
  r:ClearAllPoints()
  r:SetPoint("TOPLEFT", ui.list.child, "TOPLEFT", 0, -y)
  local pick = RF.Theme.GetColor("bgAccentBtn")
  r.bg:SetColorTexture(pick[1], pick[2], pick[3], selected and 0.45 or 0)
  local cyan = RF.Theme.GetColor("accentCyan")
  r.mark:SetColorTexture(cyan[1], cyan[2], cyan[3], selected and 1 or 0)
  r.name:SetText(row.name)
  classPaint(r.name, row.class)
  r.spec:SetText(row.spec)
  r.note:SetText(row.note or "")
  local tone = won and RF.Theme.GetColor("statusGreen") or TONE_BY_ID[row.answerId or ""] or TONE[row.kind or "other"]
    or TONE.other
  r.dot:SetColorTexture(tone[1], tone[2], tone[3], 1)
  r.answer:SetText(won and "Awarded" or row.answer)
  paint(r.answer, tone)
  r.gain:SetText(row.gain and string.format("%+d", row.gain) or "")
  themed(r.gain, (row.gain or 0) >= 10 and "statusGreen" or "textPrimary")
  r.worn:SetText(row.worn or "")
  stack(r, COL.raider, r.name, r.note)
  stack(r, COL.worn, r.gain, r.worn)
  r.last:SetText(lastText)
  local label
  if row.votes == nil then
    label = row.voted and "Voted" or "Vote"
  else
    label = row.voted and (row.votes .. ", voted") or tostring(row.votes)
  end
  r.vote:SetLabel(label)
  r.vote:SetActiveState(row.voted)
  r:Show()
end

local function drawDetail(s, i, row)
  local p = ui.side
  local may = mayAward(s)
  local free = View.Free(s, i)
  local copies = s.items[i].c or 1
  local skipped = Session.State(s, i) == "skip"
  p.name:SetText(row and row.name or "")
  classPaint(p.name, row and row.class)
  local sub = row and row.spec or ""
  if row and row.wish then
    sub = (sub ~= "" and sub .. ", " or "") .. "wishlist " .. string.lower(row.wish)
  end
  p.sub:SetText(sub)
  p.note:SetText(row and (row.note and ("\"" .. row.note .. "\"") or "No note.") or "Click a raider for details.")
  local worn = row and row.worn
  if worn and row.gain then worn = worn .. ", so " .. string.format("%+d", row.gain) end
  local voters = row and (row.voters == nil and "Hidden for now"
    or #row.voters > 0 and joined(row.voters) or "Nobody yet")
  local facts = row and { worn or "Not sent", row.wishNote or "None", row.seasonText, voters } or {}
  for n, fact in ipairs(p.facts) do
    shown(fact.dt, row ~= nil)
    fact.dd:SetText(facts[n] or "")
  end

  -- The copy Undo takes back: the selected raider's, or once all are gone, the last.
  local winners = View.Winners(s, i)
  local undo, message = nil, ""
  if row and #row.copies > 0 then
    undo = { key = row.key, copy = row.copies[#row.copies] }
  elseif not free then
    undo = winners[#winners]
  end
  if #winners > 0 then
    local ctx, names = View.Context(), {}
    for n, w in ipairs(winners) do names[n] = View.Name(ctx, w.key) end
    message = "Awarded to " .. joined(names) .. (skipped and free and ", rest skipped" or "")
  elseif skipped then
    message = "Skipped"
  end
  local canAward = may and free and row and not skipped
  if not may and free then
    message = message ~= "" and (message .. ". Only the loot leader or an assist awards")
      or "Only the loot leader or an assist awards"
  end
  themed(p.message, #winners > 0 and "statusGreen" or "textSecondary")
  p.message:SetText(message)
  if canAward then
    p.award:SetLabel(copies > 1 and string.format("Award copy %d of %d to %s", free, copies, row.name)
      or ("Award to " .. row.name))
  end
  shown(p.award, canAward and true or false)
  p.undo.copy = may and undo and undo.copy or nil
  p.undo.key = p.undo.copy and undo.key or nil
  if p.undo.key then
    p.undo:SetLabel("Undo " .. View.Name(View.Context(), undo.key)
      .. (copies > 1 and (" (copy " .. undo.copy .. ")") or ""))
  end
  p.undo:ClearAllPoints()
  p.undo:SetPoint("BOTTOM", p.frame, "BOTTOM", 0, canAward and 92 or 14)
  shown(p.undo, p.undo.copy ~= nil)
  -- Keep the message clear of whichever buttons show.
  p.message:ClearAllPoints()
  p.message:SetPoint("BOTTOMLEFT", p.frame, "BOTTOMLEFT", 16,
    (canAward and p.undo.copy) and 128 or canAward and 60 or p.undo.copy and 50 or 20)
end

local function drawItem(s, ctx)
  local i = state.item
  local d, token = View.Item(s, i)
  ui.itemHover.i = i
  ui.itemName:SetText(d.name)
  paint(ui.itemName, d.quality == 4 and EPIC or RF.Theme.GetColor("textPrimary"))
  ui.itemKind:SetText(d.slotName .. (d.ilvl and (", item level " .. d.ilvl) or ""))
  local counts = View.Counts(s, i, ctx)
  ui.counts:SetText(View.CountText(counts, ctx))
  ui.bar:SetWidth(math.max(1, 170 * (counts.of > 0 and counts.answered / counts.of or 1)))
  ui.lastColumn:SetText(token and "Tier set" or "Wishlist")

  local hide = View.VotesHidden(s, i)
  local rows = View.Rows(s, i, ctx, hide)
  if not state.who and not state.noPick and rows[1] then state.who = rows[1].key end
  local used, y, picked = 0, 0, nil
  local function draw(row)
    used = used + 1
    -- Tier pieces for tokens (a later pass) replace this dash.
    drawRow(used, row, y, token and "-" or row.wish)
    y = y + ROW_H
    if row.key == state.who then picked = row end
  end
  for _, row in ipairs(rows) do draw(row) end
  local missing = {}
  for _, key in ipairs(counts.missing) do missing[#missing + 1] = key end
  for _, key in ipairs(counts.offline) do missing[#missing + 1] = key end
  -- With nobody to wait for, whom you can still give it to is all there is to see.
  if state.unfolded.cant == nil and counts.of == 0 then state.unfolded.cant = true end
  for _, fold in ipairs({ { "passed", counts.passed, "passed" }, { "missing", missing, "not answered" },
    { "cant", counts.cant, token or not Loot.Items.HasLook(s.items[i].l) and "who can't use it" or "who can't wear it" } }) do
    local kind, keys = fold[1], fold[2]
    local f = ui.fold[kind] or createFold(kind)
    shown(f, #keys > 0)
    if #keys > 0 then
      f:ClearAllPoints()
      f:SetPoint("TOPLEFT", ui.list.child, "TOPLEFT", 0, -y)
      f:SetLabel((state.unfolded[kind] and "Hide " or "Show ") .. #keys .. " " .. fold[3])
      y = y + FOLD_H
      if state.unfolded[kind] then
        for _, key in ipairs(keys) do draw(View.Row(s, i, key, ctx, hide)) end
      end
    end
  end
  for n = used + 1, #ui.row do ui.row[n]:Hide() end
  ui.empty:SetText(y == 0 and "Nobody has answered yet." or "")
  ui.list.child:SetHeight(math.max(ROW_H, y))
  ui.list.UpdateScrollRange()
  if ui.drawnSid ~= s.id or ui.drawnItem ~= i then
    ui.drawnSid, ui.drawnItem = s.id, i
    ui.list.ScrollToTop()
  end
  -- Someone picked whose line is folded away still shows at the side.
  if not picked and state.who then picked = View.Row(s, i, state.who, ctx, hide) end
  drawDetail(s, i, picked)
end

local function drawFooter(s)
  local i = state.item
  local may = mayAward(s)
  ui.footnote:SetText(s.x and "Test session: nothing is sent and nothing reaches the ledger."
    or "Nothing is lost on a /reload. Awards go to the ledger after the raid.")
  ui.hide:SetLabel(RF.Profile.Get("loot.hideVotes") == true and "Show votes" or "Hide votes")
  local nobody = #View.Winners(s, i) == 0
  -- With some copies given, skipping means the rest of them.
  ui.skip:SetLabel(Session.State(s, i) == "skip" and "Unskip item" or nobody and "Skip item" or "Skip the rest")
  -- Right to left; only what can be used takes room.
  local x = -10
  for _, entry in ipairs({
    { ui.trades, Loot.Trades and Loot.Trades.Open and true or false },
    { ui.close, may and not s.closed and View.Finished(s) },
    { ui.skip, may and View.Free(s, i) ~= nil },
    { ui.again, may and nobody and Session.State(s, i) ~= "skip" },
    { ui.hide, true },
  }) do
    local b, on = entry[1], entry[2]
    shown(b, on)
    if on then
      b:ClearAllPoints()
      b:SetPoint("RIGHT", ui.footer, "RIGHT", x, 0)
      x = x - b:GetWidth() - 8
    end
  end
end

--- Redraw what changed: everything, or just the tiles of other items.
render = function()
  local all, items = dirtyAll, dirtyItems
  dirtyAll, dirtyItems = false, {}
  if not (ui and ui.frame:IsShown()) then return end
  local sessions = View.Sessions()
  local s = session()
  local listed = false
  for _, other in ipairs(sessions) do
    if other == s then listed = true end
  end
  -- A closed or vanished session gives way to the newest that is left.
  if not s or not View.Visible(s) or (not listed and not s.closed) then
    s = sessions[1]
    if not s then
      wanted = false
      return Council.Apply()
    end
    selectSession(s.id)
    all = true
  end
  local list = View.Items(s)
  if not state.item or not (s.items[state.item] and s.items[state.item].l) then
    select_(View.NextItem(s, 0) or list[1])
    all = true
  end
  -- Items arrive one by one, in any order: a new one moves the others' tiles and
  -- may need another line.
  local order = table.concat(list, ",")
  local ctx = View.Context()
  Council.draws = (Council.draws or 0) + 1
  if all or ui.order ~= order then
    ui.order = order
    drawHeader(s, sessions)
    drawLead(ctx)
    drawTiles(s, list, ctx)
  else
    for n, i in ipairs(list) do
      if items[i] then drawTile(s, n, i, ctx) end
    end
    drawHeader(s, sessions)
  end
  if all or items[state.item] then drawItem(s, ctx) end
  drawFooter(s)
end

local function queue()
  if pending then return end
  pending = true
  C_Timer.After(0, function()
    pending = false
    render()
  end)
end

--- Redraw everything on the next frame, after a click.
schedule = function()
  if not (ui and ui.frame:IsShown()) then return end
  dirtyAll = true
  queue()
end

--- A change from the session: only the items it names, unless it names none.
local function redraw(sid, i)
  if not (ui and ui.frame:IsShown()) then return end
  if sid and i and sid == state.sid then
    dirtyItems[i] = true
  else
    dirtyAll = true
  end
  queue()
end

-- ---- Showing, hiding and opening by itself -----------------------------------

-- A boss pull: nothing can be sent then. Trash between bosses doesn't count, that is
-- when loot is decided.
local function fightOn()
  return encounter or RF.EncounterInProgress()
end

--- Show the window if it is wanted and there is no boss pull, else hide it.
function Council.Apply()
  local fighting = fightOn()
  -- When only the game still says so, no event will tell us it stopped.
  if wanted and fighting and not (encounter or retrying) and C_Timer and C_Timer.After then
    retrying = true
    C_Timer.After(1, function()
      retrying = false
      Council.Apply()
    end)
  end
  if wanted and not fighting then
    if not ui then build() end
    if not ui.frame:IsShown() then
      ui.frame:Show()
      dirtyAll = true
      render()
    end
  elseif ui and ui.frame:IsShown() then
    closingForPull = fighting
    if ui.ask then ui.ask:Hide() end
    ui.frame:Hide()
    closingForPull = false
  end
end

local function watchZone()
  if watcher then return end
  watcher = CreateFrame("Frame")
  Council.watcher = watcher
  watcher:RegisterEvent("PLAYER_ENTERING_WORLD")
  watcher:SetScript("OnEvent", function()
    encounter = false -- zoning out in the middle of a pull: its end is never said
    Council.Apply()
  end)
end

--- Open the window on session `sid`, or stay on the one being worked on.
function Council.Show(sid)
  local current = wanted and session()
  if not current or current.closed or View.Finished(current) or not View.Visible(current) then
    selectSession(sid)
  end
  wanted = true
  watchZone()
  Council.Apply()
  dirtyAll = true
  schedule()
end

--- Open for sessions we haven't opened for yet: this is how it "opens by itself".
local function autoOpen()
  local best
  for _, s in pairs(Loot.Sessions()) do
    if not seen[s] and not s.closed and Loot.MayPopUp(s) and View.Visible(s) and #View.Items(s) > 0
      and RF.ServerTime() - (s.t or 0) < AUTO_OPEN_AGE then
      seen[s] = true
      if not best or s.t > best.t then best = s end
    end
  end
  if best then Council.Show(best.id) end
  return best
end

--- `/tk loot council`
function Council.Command()
  local newest = View.Sessions()[1]
  if newest then
    Council.Show(newest.id)
    if fightOn() then RF.Print("The council window opens after the pull.") end
  elseif Setup.Reason() then
    RF.PrintError(Setup.Reason())
  elseif not Setup.AmCouncil() then
    RF.PrintError("The council window is for the loot council.")
  elseif not Loot.IsEnabled() then
    RF.PrintError("The loot council is off (/tk loot on).")
  else
    RF.Print("No loot session yet.")
  end
end

RF.RegisterCallback("LOOT_CHANGED", Council, function(_, sid, i)
  if not autoOpen() then redraw(sid, i) end
end)
RF.RegisterCallback("MODULE_TOGGLED", Council, function() redraw() end)
RF.RegisterCallback("PROFILE_CHANGED", Council, function() redraw() end)
RF.RegisterCallback("SETTING_CHANGED", Council, function(_, key)
  -- Another font: the buttons at the bottom have new widths, and stand by them.
  if key == "modules.Loot.enabled" or key == "loot.hideVotes" or key == "core.font" then redraw() end
end)
local function pullStarted()
  encounter = true
  Council.Apply()
end
RF.RegisterCallback("ENCOUNTER_STARTED", Council, pullStarted)
-- After a /reload in the middle of a pull the bus says it this way instead.
RF.RegisterCallback("ENCOUNTER_RECOVERED", Council, pullStarted)
RF.RegisterCallback("ENCOUNTER_ENDED", Council, function()
  encounter = false
  Council.Apply()
end)

Loot.Words.council = function() Council.Command() end

--- Is there raid loot in the raider's window, not just a test of their own?
local function raidLoot()
  local view = Loot.Popup.Collect(true)
  for _, list in ipairs({ view.rows, view.others }) do
    for _, e in ipairs(list) do
      local s = Loot.Get(e.sid)
      if s and not s.x then return true end
    end
  end
  return false
end

--- The loot that is up: the council's window, or for a raider the one to answer in.
Loot.Words.open = function()
  if Loot.Popup and not Setup.AmCouncil() and (#View.Sessions() == 0 or raidLoot()) then return Loot.Popup.Open() end
  Council.Command()
end

-- A session still open from before a /reload.
RF.RegisterCallback("CORE_READY", Council, function()
  watchZone()
  if C_Timer and C_Timer.After then C_Timer.After(1, autoOpen) end
end)

return Council
