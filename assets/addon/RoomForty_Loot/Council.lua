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
local DIFFICULTY = { [14] = "Normal", [15] = "Heroic", [16] = "Mythic" }
local SEASON_KINDS = {
  { "bis", "BiS" }, { "upgrade", "upgrade" }, { "tier", "tier" }, { "catalyst", "catalyst" }, { "offspec", "offspec" },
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
--- who answered anyway. `ready` when nobody who is online still has to.
function View.Counts(s, i, ctx)
  local l = s.items[i].l
  local out = { of = 0, answered = 0, passed = {}, missing = {}, offline = {} }
  for _, key in ipairs(Session.Answered(s, i)) do
    out.of, out.answered = out.of + 1, out.answered + 1
    if Session.Answer(s, i, key).a == "pass" then out.passed[#out.passed + 1] = key end
  end
  for key, m in pairs(ctx.roster) do
    if not Session.Answer(s, i, key) and Loot.Items.CanUse(l, m.class) then
      out.of = out.of + 1
      local list = m.online and out.missing or out.offline
      list[#list + 1] = key
    end
  end
  local function byName(a, b) return View.Name(ctx, a) < View.Name(ctx, b) end
  table.sort(out.passed, byName)
  table.sort(out.missing, byName)
  table.sort(out.offline, byName)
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

--- The tile's second line: `text, tone, winners`.
function View.Status(s, i, ctx)
  if Session.State(s, i) == "skip" then return "Skipped", "textMuted" end
  local winners = View.Winners(s, i)
  if #winners > 0 then
    local names = {}
    for n, w in ipairs(winners) do names[n] = View.Name(ctx, w.key) end
    local left = (s.items[i].c or 1) - #winners
    local text = table.concat(names, ", ")
    if left > 0 then text = text .. ", " .. left .. " left" end
    return text, "statusGreen", winners
  end
  local counts = View.Counts(s, i, ctx)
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

--- Copies given and copies in all; skipped items count for neither.
function View.Progress(s)
  local given, total = 0, 0
  for _, i in ipairs(View.Items(s)) do
    if Session.State(s, i) ~= "skip" then
      total = total + (s.items[i].c or 1)
      given = given + #View.Winners(s, i)
    end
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

--- The sessions the window offers, newest first: the open ones, else the newest
--- closed one so that its awards can still be changed.
function View.Sessions()
  local open, closed = {}, nil
  for _, s in pairs(Loot.Sessions()) do
    if View.Visible(s) and #View.Items(s) > 0 then
      if not s.closed then
        open[#open + 1] = s
      elseif RF.ServerTime() - (s.t or 0) < AUTO_OPEN_AGE and (not closed or s.t > closed.t) then
        closed = s
      end
    end
  end
  table.sort(open, function(a, b)
    if a.t ~= b.t then return a.t > b.t end
    return a.id > b.id
  end)
  if #open == 0 then open[1] = closed end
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

return Council
