-- [RoomForty_Loot] The end-of-night trading round: who is owed what, which bag
-- item it is, filling the trade, warnings before the two hours run out, and the
-- ledger rows the Toolkit reads after a /reload.

local RF = _G.RoomForty
local Loot = RF.Loot
local Setup = Loot.Setup
local Session = Loot.Session

local Trades = {}
Loot.Trades = Trades

local TRADE_WINDOW = 2 * 3600
local AMBER, LAST_CALL = 30 * 60, 10 * 60
local STALE = 4 * 3600 -- this long past the deadline it leaves the list
local ROW_KEEP, ROW_MAX = 30 * 24 * 3600, 500
local TRADE_SLOTS = 6
local REFILL = { 0.5, 1.5 } -- seconds after a trade opened to look for what the game didn't take
local MOVING = 0.4 -- an item just put in may not look locked yet; below the first REFILL
local TELL_AFTER, TELL_AGAIN = 2, 5 -- time to undo a wrong click; between tries while chat is locked
local LAST_BAG = 5 -- the five bags and the reagent bag

local bags = {} -- entry key -> the bag item promised to it
local candidates = {} -- entry key -> every bag item that could be it, best first
local trade = nil -- the open trade, until we know how it ended
local inEncounter = false
local wantOpen = false -- hidden by a fight, or asked for during one
local queued = false
local unreconciled = nil -- the one session changed since the last refresh, or true for several
local warnGen = 0
local done = nil -- the last "Trade done" line
local telling = {} -- entry key -> the award to say in raid chat
local ui, ticker = nil, nil
local events, listening = nil, {}

local function db()
  return RF.Profile.GetDB()
end

-- A boss pull, also one we came back into without hearing of it.
local function pulling()
  return inEncounter or RF.EncounterInProgress()
end

-- In any combat: the game allows no trade then.
local function busy()
  return pulling() or (type(InCombatLockdown) == "function" and InCombatLockdown()) and true or false
end

local function plain(v)
  if v == nil or RF.IsSecret(v) then return nil end
  return v
end

local function shortName(key)
  local name = string.match(key or "", "^([^%-]+)") or key or "?"
  return (string.gsub(name, "^%l", string.upper))
end

local function displayName(key, roster)
  local m = (roster or Loot.Roster())[key]
  return m and m.name or shortName(key)
end

local function itemName(l)
  return Loot.Items.Describe(l).name
end

local function levelOf(item)
  local fn = C_Item and C_Item.GetDetailedItemLevelInfo
  if type(fn) ~= "function" then return nil end
  local ok, level = pcall(fn, item)
  return ok and plain(level) or nil
end

-- ---- Ledger rows -----------------------------------------------------------

--- "Name-Realm" for a character key: from the raid, else from the key itself.
local function playerName(key)
  local m = Loot.Roster()[key]
  if m then
    local name, realm = UnitName(m.unit)
    name, realm = plain(name), plain(realm)
    if name then
      if not realm or realm == "" then realm = plain(GetNormalizedRealmName and GetNormalizedRealmName()) end
      return realm and (name .. "-" .. realm) or name
    end
  end
  local realm = string.match(key, "^[^%-]+%-(.+)$")
  return realm and (shortName(key) .. "-" .. realm) or shortName(key)
end

local function tombstone(id)
  local rows = db().lootAwards
  if rows[id] and rows[id].undone then return end
  rows[id] = { rfAwardId = id, undone = true, at = RF.ServerTime() }
end

local function writeRow(s, i, copy, award)
  local rows, item = db().lootAwards, s.items[i]
  local row = rows[award.r]
  if not row or row.undone or row.winner ~= award.c then
    row = {
      rfAwardId = award.r, at = math.min(RF.ServerTime(), math.floor(award.q / 1000)),
      player = playerName(award.c), winner = award.c, sid = s.id, i = i, k = copy,
    }
    rows[award.r] = row
  end
  local d = Loot.Items.Describe(item.l)
  local button = award.a and Setup.Answer(award.a)
  local answer = Session.Answer(s, i, award.c)
  row.itemId, row.ilvl = d.id, d.ilvl or row.ilvl
  -- After a /reload the name may not be loaded yet: keep the one we had.
  if d.loaded or not row.itemName then row.itemName = d.name end
  row.encounterId, row.difficultyId = s.b, s.d
  row.bossName = Loot.BossName(s.b) or row.bossName
  -- Always the full label: the ledger knows those names, not the button's short one.
  row.response = button and button.label or award.a or "Awarded"
  row.responseId = award.a
  row.note = answer and answer.n or nil
end

local function trimRows()
  local rows, list, now = db().lootAwards, {}, RF.ServerTime()
  for id, row in pairs(rows) do
    local at = tonumber(row.at) or 0
    if now - at > ROW_KEEP then
      rows[id] = nil
    else
      list[#list + 1] = { id = id, at = at }
    end
  end
  if #list <= ROW_MAX then return end
  table.sort(list, function(a, b)
    if a.at ~= b.at then return a.at < b.at end
    return a.id < b.id
  end)
  for n = 1, #list - ROW_MAX do rows[list[n].id] = nil end
end

--- Make `RoomFortyDB.lootAwards` agree with the sessions: a row for every award
--- we made, a tombstone for every row of ours that no longer holds.
function Trades.Reconcile(sid)
  local me, sessions, rows = RF.GetPlayerKey(), Loot.Sessions(), db().lootAwards
  for id, row in pairs(rows) do
    if type(row) ~= "table" then rows[id] = nil end -- a damaged saved file
  end
  local function one(s)
    if s.x then return end
    for i, item in pairs(s.items) do
      for copy, award in pairs(item.awards) do
        if award.r and award.by == me and item.l then
          if award.c then
            writeRow(s, i, copy, award)
          elseif not Loot.MayComeBack(s.id, i, copy, award.r) then
            tombstone(award.r)
          end
        elseif award.r and award.c and rows[award.r] then
          if rows[award.r].undone then
            -- We took it back, and a newer word that kept it came after: it stands, and
            -- the ledger would never take its id again. Its maker has the row.
            rows[award.r] = nil
          elseif item.l then
            writeRow(s, i, copy, award) -- another lead changed the answer on ours
          end
        end
      end
    end
  end
  if sid then
    if sessions[sid] then one(sessions[sid]) end
  else
    for _, s in pairs(sessions) do one(s) end
  end
  -- Someone else undid or re-awarded one of ours.
  for id, row in pairs(rows) do
    local s = not row.undone and row.sid and sessions[row.sid]
    local item = s and s.items[row.i]
    local award = item and item.awards[row.k]
    if award and (award.r ~= id or award.c == nil) and not Loot.MayComeBack(row.sid, row.i, row.k, id) then
      tombstone(id)
    end
  end
  trimRows()
end

-- A new winner over an award, or an undo of one: the old id is gone from the session
-- afterwards, and its maker's Toolkit may already have sent it, so note it. Only
-- once ours is out: until then it can still be taken back.
RF.RegisterCallback("LOOT_AWARD_SETTLED", Trades, function(_, award)
  local prev = award.prev
  if prev.c and (award.c == nil or prev.r ~= award.r) then tombstone(prev.r) end
end)
RF.RegisterCallback("LOOT_AWARD_LOST", Trades, function(_, r) tombstone(r) end)

-- ---- What is owed ----------------------------------------------------------

local function entryKey(sid, i, copy)
  return sid .. "|" .. i .. "|" .. copy
end

--- Every copy still to be handed over that we should show: ours, and, for the
--- loot leader, what others hold. Test sessions show only to whoever made them.
local function entries()
  local out, now, me = {}, RF.ServerTime(), RF.GetPlayerKey()
  local enabled = Loot.IsEnabled()
  local leads = nil
  for sid, s in pairs(Loot.Sessions()) do
    local holder = Session.Holder(s)
    if holder and (s.x or enabled) then
      for i, item in pairs(s.items) do
        for copy in pairs(item.awards) do
          if item.l and Session.OwesTrade(s, i, copy) then
            local mine = holder == me
            if not mine and not s.x and leads == nil then leads = Loot.LootLeader() == me end
            if mine or (not s.x and leads) then
              local k = entryKey(sid, i, copy)
              local bag = mine and bags[k] or nil
              local deadline = bag and bag.deadline or s.e or (s.t + TRADE_WINDOW)
              if now - deadline < STALE then
                out[#out + 1] = {
                  key = k, sid = sid, i = i, copy = copy, copies = item.c, l = item.l, t = s.t,
                  winner = Session.Winner(s, i, copy), holder = holder, mine = mine, test = s.x and true or false,
                  deadline = deadline, about = not (bag and bag.deadline),
                  missing = mine and not s.x and not bag, -- fewer copies in the bags than we owe
                }
              end
            end
          end
        end
      end
    end
  end
  table.sort(out, function(a, b)
    if a.deadline ~= b.deadline then return a.deadline < b.deadline end
    if a.sid ~= b.sid then return a.sid < b.sid end
    if a.i ~= b.i then return a.i < b.i end
    return a.copy < b.copy
  end)
  return out
end

--- One group per person to meet (ours first), each soonest to run out first.
function Trades.Owed()
  local groups, by = {}, {}
  for _, e in ipairs(entries()) do
    local id = e.winner .. "|" .. e.holder .. "|" .. (e.test and "t" or "")
    local g = by[id]
    if not g then
      g = { winner = e.winner, holder = e.holder, mine = e.mine, test = e.test, deadline = e.deadline,
        about = e.about, items = {} }
      by[id] = g
      groups[#groups + 1] = g
    end
    g.items[#g.items + 1] = e
  end
  table.sort(groups, function(a, b)
    if a.mine ~= b.mine then return a.mine end
    if a.deadline ~= b.deadline then return a.deadline < b.deadline end
    return a.winner < b.winner
  end)
  return groups
end

--- How many items we still have to hand over.
function Trades.Count()
  local n = 0
  for _, e in ipairs(entries()) do
    if e.mine then n = n + 1 end
  end
  return n
end

local function myRealEntries()
  local out = {}
  for _, e in ipairs(entries()) do
    if e.mine and not e.test then out[#out + 1] = e end
  end
  return out
end

-- ---- Bags ------------------------------------------------------------------

local function parseDuration(text)
  text = string.lower((string.gsub(text, "|4", "")))
  local h = tonumber(string.match(text, "(%d+)%s*h"))
  local m = tonumber(string.match(text, "(%d+)%s*m"))
  local s = tonumber(string.match(text, "(%d+)%s*s"))
  if not (h or m or s) then return nil end
  return (h or 0) * 3600 + (m or 0) * 60 + (s or 0)
end

--- [VERIFY] The trade time the tooltip of a bag item shows: `"timer", seconds`
--- (seconds nil if we can't read the number), `"none"`, or `"unreadable"`.
function Trades.TimeLeft(bag, slot)
  local text = plain(_G.BIND_TRADE_TIME_REMAINING)
  local get = C_TooltipInfo and C_TooltipInfo.GetBagItem
  if type(text) ~= "string" or type(get) ~= "function" then return "unreadable" end
  local ok, data = pcall(get, bag, slot)
  if not ok or type(data) ~= "table" or type(data.lines) ~= "table" then return "unreadable" end
  local pattern = string.gsub(text, "[%^%$%(%)%%%.%[%]%*%+%-%?]", "%%%0")
  pattern = string.gsub(pattern, "%%%%s", "(.+)")
  for _, line in ipairs(data.lines) do
    local left = type(line) == "table" and plain(line.leftText)
    local duration = type(left) == "string" and string.match(left, pattern)
    if duration then return "timer", parseDuration(duration) end
  end
  return "none"
end

local function bagItems()
  local out = {}
  local c = C_Container
  if not (c and c.GetContainerNumSlots and c.GetContainerItemInfo) then return out end
  for bag = 0, LAST_BAG do
    for slot = 1, plain(c.GetContainerNumSlots(bag)) or 0 do
      local info = c.GetContainerItemInfo(bag, slot)
      local id = info and plain(info.itemID)
      if id then
        out[#out + 1] = { bag = bag, slot = slot, id = id, link = plain(info.hyperlink), quality = plain(info.quality),
          bound = plain(info.isBound) == true, locked = plain(info.isLocked) == true }
      end
    end
  end
  return out
end

Trades.BagItems = bagItems

local function bagCounts()
  local out = {}
  for _, b in ipairs(bagItems()) do out[b.id] = (out[b.id] or 0) + 1 end
  return out
end

--- The bag items with a `wanted` id that could go into a trade, best first.
local function tradeable(wanted)
  local items, now = {}, RF.ServerTime()
  for _, b in ipairs(bagItems()) do
    if wanted[b.id] then
      local state, left = Trades.TimeLeft(b.bag, b.slot)
      if state == "timer" then
        db().lootTimerSeen = true
        b.rank, b.deadline = 1, left and (now + left) or nil
      elseif not b.bound then
        b.rank = 2
      elseif state == "unreadable" then
        b.rank = 3
      else
        b.rank = 4
      end
      b.level = b.link and levelOf(b.link)
      items[#items + 1] = b
    end
  end
  -- "Bound and no timer" means not tradeable, but only once we know we can read
  -- timers at all; until then the game gets to refuse it.
  local seen = db().lootTimerSeen
  for n = #items, 1, -1 do
    if seen and items[n].rank == 4 then table.remove(items, n) end
  end
  table.sort(items, function(a, b)
    if a.rank ~= b.rank then return a.rank < b.rank end
    if (a.deadline or 0) ~= (b.deadline or 0) then return (a.deadline or 0) < (b.deadline or 0) end
    if a.bag ~= b.bag then return a.bag < b.bag end
    return a.slot < b.slot
  end)
  return items
end

local function wantedIds(owed)
  local wanted = {}
  for _, e in ipairs(owed) do wanted[Setup.ItemId(e.l) or 0] = true end
  return wanted
end

local function sameLevel(a, b)
  return not (a and b and a ~= b)
end

--- Find the bag item behind every copy we owe. Identical drops are told apart by
--- bag and slot, and no slot is promised twice.
function Trades.Scan()
  bags, candidates = {}, {}
  local owed = myRealEntries()
  if #owed == 0 then return end
  local items = tradeable(wantedIds(owed))
  -- Oldest drop first, so the promises don't swap about as timers are learned.
  table.sort(owed, function(a, b)
    if a.t ~= b.t then return a.t < b.t end
    return a.key < b.key
  end)
  local used = {}
  for _, e in ipairs(owed) do
    local id, level = Setup.ItemId(e.l), Loot.Items.Describe(e.l).ilvl
    local list = {}
    for _, b in ipairs(items) do
      if b.id == id and sameLevel(level, b.level) then
        list[#list + 1] = b
      end
    end
    candidates[e.key] = list
    for _, b in ipairs(list) do
      if not used[b] then
        used[b] = true
        bags[e.key] = b
        break
      end
    end
  end
end

-- ---- Trading ---------------------------------------------------------------

--- "ok", "far", "gone" or, in combat, "busy" (the range check is protected then).
function Trades.Reach(key, roster)
  local m = (roster or Loot.Roster())[key]
  if not m or not m.online then return "gone" end
  if busy() then return "busy" end
  if type(CheckInteractDistance) == "function" then
    local ok, near = pcall(CheckInteractDistance, m.unit, 2)
    if ok and not RF.IsSecret(near) and not near then return "far" end
  end
  return "ok"
end

--- Open the trade with a winner. Must come from a real click.
function Trades.Start(key)
  if type(InitiateTrade) ~= "function" or Trades.Reach(key) ~= "ok" then return false end
  InitiateTrade(Loot.Roster()[key].unit)
  return true
end

local function slotLink(slot)
  return type(GetTradePlayerItemLink) == "function" and plain(GetTradePlayerItemLink(slot)) or nil
end

local function slotLinks()
  local out = {}
  for slot = 1, TRADE_SLOTS do out[slot] = slotLink(slot) end
  return out
end

--- What we put in that the game hasn't shown in its slot yet, by trade slot. Its bag item
--- stays locked until then; unlocked again, the game refused it.
local function stillMoving()
  local moving, locked = trade.moving, nil
  for slot, m in pairs(moving) do
    if slotLink(slot) then
      moving[slot] = nil
    elseif RF.Now() - m.at >= MOVING then
      if not locked then
        locked = {}
        for _, b in ipairs(bagItems()) do
          if b.locked then locked[b.bag .. ":" .. b.slot] = b.id end
        end
      end
      if locked[m.from] ~= m.id then moving[slot] = nil end
    end
  end
  return moving
end

--- Put into the open trade what its partner won, as far as six slots go.
function Trades.Fill(quiet)
  if not trade or not trade.partner or busy() or not Loot.IsEnabled() then return 0 end
  if type(CursorHasItem) ~= "function" or CursorHasItem() then return 0 end
  if not (C_Container and C_Container.PickupContainerItem and ClickTradeButton) then return 0 end
  Trades.Scan()
  local free, already, used, moving = {}, {}, {}, stillMoving()
  for slot = 1, TRADE_SLOTS do
    local link, m = slotLink(slot), moving[slot]
    if link or m then
      local id = m and m.id or Setup.ItemId(link) or 0
      already[id] = (already[id] or 0) + 1
      if m then used[m.from] = true end
    else
      free[#free + 1] = slot
    end
  end
  local placed, over = 0, 0
  local owed, others = myRealEntries(), {}
  for _, e in ipairs(owed) do
    if e.winner ~= trade.partner and bags[e.key] then others[bags[e.key]] = true end
  end
  for _, e in ipairs(owed) do
    local id = Setup.ItemId(e.l) or 0
    if e.winner ~= trade.partner then
      -- not theirs
    elseif (already[id] or 0) > 0 then
      already[id] = already[id] - 1
    elseif placed >= #free then
      over = over + 1
    else
      -- The promised one first; if the game refuses it, the next that fits.
      local list = { bags[e.key] }
      for _, b in ipairs(candidates[e.key] or {}) do
        -- Never the copy the window has promised to somebody else.
        if b ~= bags[e.key] and not others[b] then list[#list + 1] = b end
      end
      for _, b in ipairs(list) do
        local id2 = b.bag .. ":" .. b.slot
        if not used[id2] and not b.locked then
          C_Container.PickupContainerItem(b.bag, b.slot)
          if CursorHasItem() then
            ClickTradeButton(free[placed + 1])
            if CursorHasItem() then
              ClearCursor()
            else
              used[id2] = true
              placed = placed + 1
              moving[free[placed]] = { id = b.id, from = id2, at = RF.Now() }
              break
            end
          end
        end
      end
    end
  end
  if over > 0 and not quiet then
    RF.Print(string.format("%s: %d more for the next trade.", displayName(trade.partner), over))
  end
  return placed
end

--- The trade is over. `said` = the game told us it went through; otherwise only
--- what has left our bags counts.
local function finish(said)
  local t = trade
  trade = nil
  if not t or not t.partner or not Loot.IsEnabled() then return end
  -- The same item can be in there at two levels (a Normal and a Heroic drop).
  -- Copies whose level we can't read come last: they fit any award that is left.
  local inSlots, unread, byKey = {}, {}, {}
  for slot = 1, TRADE_SLOTS do
    local link = (t.accepted or t.slots)[slot]
    local id = link and Setup.ItemId(link)
    if id then
      local level = levelOf(link)
      local k = id .. ":" .. (level or "?")
      if not byKey[k] then
        byKey[k] = { id = id, level = level, n = 0 }
        local list = level and inSlots or unread
        list[#list + 1] = byKey[k]
      end
      byKey[k].n = byKey[k].n + 1
    end
  end
  for _, slot in ipairs(unread) do inSlots[#inSlots + 1] = slot end
  local after = not said and bagCounts() or nil
  local left = {} -- item id -> copies gone from our bags that no slot accounts for yet
  local owed, given, handed = myRealEntries(), {}, {}
  for _, slot in ipairs(inSlots) do
    local id, n = slot.id, slot.n
    if after then
      left[id] = left[id] or (t.before[id] or 0) - (after[id] or 0)
      n = math.min(n, left[id])
      left[id] = left[id] - n
    end
    local others = {}
    for _, e in ipairs(owed) do
      local level = Loot.Items.Describe(e.l).ilvl
      if not handed[e] and Setup.ItemId(e.l) == id and sameLevel(level, slot.level) then
        if e.winner == t.partner and n > 0 then
          if Loot.Given(e.sid, e.i, e.copy) then
            handed[e] = true
            n = n - 1
            given[#given + 1] = itemName(e.l)
          end
        elseif e.winner ~= t.partner then
          others[#others + 1] = e
        end
      end
    end
    -- A spare copy given away is fine as long as the winners' ones are still here.
    -- Only copies that could go to them count, not an old or weaker one we own.
    local spare = 0
    for _, other in ipairs(inSlots) do
      if other.id == id and sameLevel(slot.level, other.level) then spare = spare - other.n end
    end
    for _, b in ipairs(t.offer) do
      if b.id == id and sameLevel(slot.level, b.level) then spare = spare + 1 end
    end
    if n > 0 and others[1] and spare < #others then
      RF.PrintError(string.format("WRONG PERSON: %s went to %s, but %s won it. Get it back; it stays on your trade list.",
        itemName(others[1].l), t.name, displayName(others[1].winner)))
    end
  end
  if #given > 0 then
    done = string.format("%s has %s. Trade done.", t.name, table.concat(given, ", "))
    RF.Print(done)
  end
  Trades.Queue()
end

--- Say it when something lying in the open trade is no longer its partner's.
local function watchTrade()
  local t = trade
  if not t or not t.partner or t.closed or not Loot.IsEnabled() then return end
  local excess = {} -- item id -> how many more lie in the trade than are theirs
  for slot = 1, TRADE_SLOTS do
    local id = Setup.ItemId(slotLink(slot) or "")
    if id then excess[id] = (excess[id] or 0) + 1 end
  end
  local owed = myRealEntries()
  for _, e in ipairs(owed) do
    local id = Setup.ItemId(e.l)
    if e.winner == t.partner and excess[id] then excess[id] = excess[id] - 1 end
  end
  for k, e in pairs(t.theirs) do
    local s, id = Loot.Get(e.sid), Setup.ItemId(e.l)
    if s and Session.Winner(s, e.i, e.copy) ~= t.partner then
      t.theirs[k] = nil
      if (excess[id] or 0) > 0 then
        excess[id] = excess[id] - 1
        RF.PrintError(string.format("%s is no longer %s's: take it out of the trade.", itemName(e.l), t.name))
      end
    end
  end
  for _, e in ipairs(owed) do
    if e.winner == t.partner then t.theirs[e.key] = e end
  end
end

local function tradeShow()
  if trade then finish(false) end
  local name, realm = UnitName("npc")
  name, realm = plain(name), plain(realm)
  if not name then return end
  if not realm or realm == "" then realm = plain(GetNormalizedRealmName and GetNormalizedRealmName()) or "" end
  trade = { partner = RF.AddonKey(name, realm), name = name, before = bagCounts(), slots = slotLinks(), theirs = {},
    moving = {} }
  Trades.Fill()
  watchTrade()
  -- What we could have given, while it is all still in the bags.
  trade.offer = tradeable(wantedIds(myRealEntries()))
  -- With several items the game may refuse one while it still moves another. Not once
  -- anybody has accepted: a change then would undo that.
  local t = trade
  for _, wait in ipairs(C_Timer and C_Timer.After and REFILL or {}) do
    C_Timer.After(wait, function()
      if trade == t and not t.closed and not t.agreed then Trades.Fill(true) end
    end)
  end
end

--- Did the open trade's partner just win another one of ours? Then it goes in too, unless
--- somebody has accepted: then it's for the next trade.
local function wonMore()
  local t = trade
  if not t or not t.partner or t.closed or t.agreed or not Loot.IsEnabled() then return false end
  for _, e in ipairs(myRealEntries()) do
    if e.winner == t.partner and not t.theirs[e.key] then return true end
  end
  return false
end

-- ---- Telling the raid ------------------------------------------------------

--- An instance group's chat, the raid's, or the party's.
local function chatChannel()
  if not (IsInGroup and IsInGroup()) then return nil end
  if LE_PARTY_CATEGORY_INSTANCE and IsInGroup(LE_PARTY_CATEGORY_INSTANCE) then return "INSTANCE_CHAT" end
  return IsInRaid and IsInRaid() and "RAID" or "PARTY"
end

local function sayAward(k)
  local w = telling[k]
  local s = w and Loot.Get(w.sid)
  local award = s and s.items[w.i] and s.items[w.i].awards[w.k]
  local channel = chatChannel()
  local send = C_ChatInfo and C_ChatInfo.SendChatMessage or SendChatMessage
  -- Changed by another lead meanwhile: their addon says it.
  if not award or award.by ~= RF.GetPlayerKey() or award.c == w.was or not channel or type(send) ~= "function"
    or not Loot.IsEnabled() or RF.Profile.Get("loot.announce") ~= true then
    telling[k] = nil
    return
  end
  -- The game allows no chat from addons in a pull.
  if RF.Comms.IsLockedDown() then
    return C_Timer.After(TELL_AGAIN, function()
      if telling[k] == w then sayAward(k) end -- else a newer award has its own moment
    end)
  end
  telling[k] = nil
  local d, roster = Loot.Items.Describe(s.items[w.i].l), Loot.Roster()
  local text
  if award.c then
    text = " goes to " .. displayName(award.c, roster) .. (w.was and (" instead of " .. displayName(w.was, roster)) or "") .. "."
  else
    text = " is no longer " .. displayName(w.was, roster) .. "'s."
  end
  local line = "Loot: " .. (d.link or d.name) .. text
  pcall(send, #line <= 255 and line or ("Loot: " .. d.name .. text), channel)
end

--- We awarded, changed or undid one. Said once it has stood for a moment, against what
--- the raid heard last, so a wrong click put right at once is never said.
RF.RegisterCallback("LOOT_AWARDED", Trades, function(_, a)
  if not (C_Timer and C_Timer.After) then return end
  local k = entryKey(a.sid, a.i, a.k)
  local w = { sid = a.sid, i = a.i, k = a.k, was = a.was }
  if telling[k] then w.was = telling[k].was end
  telling[k] = w
  C_Timer.After(TELL_AFTER, function()
    if telling[k] == w then sayAward(k) end
  end)
end)

-- ---- Warnings and the chat offer -------------------------------------------

local function warn(list)
  local now, me = RF.ServerTime(), RF.GetPlayerKey()
  local d = db()
  d.lootWarned = d.lootWarned or {}
  local nextAt, roster = nil, nil
  for _, e in ipairs(list) do
    if not e.test then
      local left = e.deadline - now
      for _, at in ipairs({ AMBER, LAST_CALL }) do
        if left > at then
          local due = e.deadline - at
          if not nextAt or due < nextAt then nextAt = due end
        end
      end
      local level = (left <= LAST_CALL and LAST_CALL) or (left <= AMBER and AMBER) or nil
      local k = e.key .. "|" .. e.winner
      if level and left > 0 and not busy() and (not d.lootWarned[k] or d.lootWarned[k] > level) then
        d.lootWarned[k] = level
        roster = roster or Loot.Roster()
        local who = e.holder == me and "" or (displayName(e.holder, roster) .. " has it. ")
        RF.PrintError(string.format("%s%s for %s: %s%d min left to trade. %s", who, itemName(e.l),
          displayName(e.winner, roster), e.about and "about " or "", math.max(1, math.floor(left / 60)),
          e.holder == me and "/tk loot trades" or ""))
      end
    end
  end
  for k in pairs(d.lootWarned) do
    if not Loot.Sessions()[string.match(k, "^([^|]+)")] then d.lootWarned[k] = nil end
  end
  warnGen = warnGen + 1
  if nextAt and C_Timer and C_Timer.After then
    local gen = warnGen
    C_Timer.After(math.max(1, nextAt - now), function()
      if gen == warnGen then Trades.Queue() end
    end)
  end
end

--- A chat line once a session is over, never a window in anyone's face.
local function offer(list)
  if busy() then return end
  local d, n, fresh = db(), 0, {}
  d.lootOffered = d.lootOffered or {}
  for _, e in ipairs(list) do
    if e.mine then
      n = n + 1
      local s = Loot.Get(e.sid)
      if s.closed and not d.lootOffered[e.sid] then fresh[#fresh + 1] = e.sid end
    end
  end
  for _, sid in ipairs(fresh) do d.lootOffered[sid] = true end
  if fresh[1] then RF.Print(string.format("%d to hand over. Type /tk loot trades.", n)) end
  for sid in pairs(d.lootOffered) do
    if not Loot.Sessions()[sid] then d.lootOffered[sid] = nil end
  end
end

-- ---- Window ----------------------------------------------------------------

local function timeText(deadline, about)
  local left = deadline - RF.ServerTime()
  if left <= 0 then return "Time ran out" end
  local m = math.max(1, math.floor(left / 60))
  local text = m >= 60 and string.format("%dh %02dm left", math.floor(m / 60), m % 60) or (m .. "m left")
  return about and ("about " .. text) or text
end

Trades.TimeText = timeText

local function font(parent, size, color)
  local fs = parent:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  RF.Theme.StyleFontString(fs, size, color or "textPrimary", "window")
  fs:SetJustifyH("LEFT")
  return fs
end

local function tint(fs, c)
  fs:SetTextColor(c[1], c[2], c[3], 1)
end

local function makeCard(parent)
  local card = CreateFrame("Frame", nil, parent, "BackdropTemplate")
  card:SetWidth(392)
  card.name = font(card, 12.5)
  card.name:SetPoint("TOPLEFT", card, "TOPLEFT", 12, -9)
  card.time = font(card, 11.5, "textSecondary")
  card.time:SetPoint("RIGHT", card, "RIGHT", -108, 0)
  card.holder = font(card, 11.5, "textSecondary")
  card.holder:SetPoint("RIGHT", card, "RIGHT", -10, 0)
  card.button = RF.Widgets.CreateButton(card, {
    width = 92, height = 32, label = "Trade", variant = "accent",
    onClick = function() Trades.Start(card.winner) end,
  })
  card.button:SetPoint("RIGHT", card, "RIGHT", -8, 0)
  card.lines = {}
  return card
end

local function fillCard(card, g, roster)
  local pal = RF.Theme.GetPalette()
  local m = roster[g.winner]
  card.winner = g.winner
  local here = false
  card.name:SetText(displayName(g.winner, roster) .. (g.test and " (test)" or ""))
  tint(card.name, m and RF.Theme.CLASS_COLORS[m.class] or pal.textPrimary)
  for n, e in ipairs(g.items) do
    local line = card.lines[n]
    if not line then
      line = font(card, 11.5)
      line:SetPoint("TOPLEFT", card, "TOPLEFT", 12, -10 - n * 15)
      card.lines[n] = line
    end
    local quality = Loot.Items.Describe(e.l).quality
    local q = quality and ITEM_QUALITY_COLORS and ITEM_QUALITY_COLORS[quality]
    here = here or not e.missing
    line:SetText(itemName(e.l)
      .. (e.copies > 1 and (", " .. (e.copy == 1 and "first" or e.copy == 2 and "second" or ("number " .. e.copy)) .. " copy") or "")
      .. (e.missing and " (not in your bags)" or ""))
    tint(line, q and { q.r, q.g, q.b } or { 0.85, 0.71, 1 })
    line:Show()
  end
  for n = #g.items + 1, #card.lines do card.lines[n]:Hide() end
  card:SetHeight(math.max(50, 35 + 15 * #g.items))
  local amber = g.deadline - RF.ServerTime() < AMBER
  RF.Theme.ApplyBackdrop(card, amber and "bgCardAmber" or "bgCard", "borderHairline")
  if amber then card:SetBackdropBorderColor(pal.statusAmber[1], pal.statusAmber[2], pal.statusAmber[3], 0.5) end
  card.time:SetText(timeText(g.deadline, g.about))
  tint(card.time, amber and pal.statusAmber or pal.textSecondary)
  if g.mine and here then
    local reach = Trades.Reach(g.winner, roster)
    card.button:SetLabel(reach == "ok" and "Trade" or reach == "far" and "Too far" or reach == "busy" and "In combat" or "Not here")
    card.button:SetEnabledState(reach == "ok")
    card.button:Show()
    card.holder:Hide()
  else
    card.button:Hide()
    card.holder:SetText(g.mine and "Not in your bags" or (displayName(g.holder, roster) .. " has it"))
    card.holder:Show()
  end
  card:Show()
end

local function redraw()
  if not ui or not ui.frame:IsShown() then return end
  local groups, roster = Trades.Owed(), Loot.Roster()
  local y = 0
  for n, g in ipairs(groups) do
    local card = ui.cards[n] or makeCard(ui.scroll.child)
    ui.cards[n] = card
    fillCard(card, g, roster)
    card:ClearAllPoints()
    card:SetPoint("TOPLEFT", ui.scroll.child, "TOPLEFT", 0, -y)
    y = y + card:GetHeight() + 6
  end
  for n = #groups + 1, #ui.cards do ui.cards[n]:Hide() end
  local note = done or (#groups == 0 and "Nothing to hand over." or "")
  ui.note:ClearAllPoints()
  ui.note:SetPoint("TOPLEFT", ui.scroll.child, "TOPLEFT", 12, -y - 8)
  ui.note:SetText(note)
  tint(ui.note, RF.Theme.GetPalette()[done and "statusGreen" or "textSecondary"])
  ui.scroll.child:SetHeight(y + 30)
  ui.scroll.UpdateScrollRange()
  local n = Trades.Count()
  ui.frame.subtitleText:SetText(n .. " to hand over")
end

local function stopTicker()
  if ticker then ticker:Cancel() end
  ticker = nil
end

--- Range changes make no event, so look twice a second, only while open.
local function startTicker()
  stopTicker()
  if not (C_Timer and C_Timer.NewTicker) then return end
  local last = nil
  ticker = C_Timer.NewTicker(0.5, function()
    -- Closed while the UI was already hidden: no second OnHide told us.
    if not ui.frame:IsShown() then return stopTicker() end
    local roster, seen = Loot.Roster(), {}
    for _, g in ipairs(Trades.Owed()) do
      seen[#seen + 1] = g.winner .. Trades.Reach(g.winner, roster) .. timeText(g.deadline, g.about)
    end
    seen = table.concat(seen, ";")
    if seen ~= last then
      last = seen
      redraw()
    end
  end)
end

local function build()
  local frame = RF.Widgets.CreateWindowShell({
    name = "RoomFortyTradesFrame", title = "Trades", width = 420, height = 312, clamped = true,
    onClose = function(self)
      -- Alt-Z hides the whole UI without closing us: keep checking the range.
      if self:IsShown() then return end
      stopTicker()
      done = nil
      Trades.Queue()
    end,
  })
  if RF.Mover then
    RF.Mover.RegisterAnchor("lootTrades", frame, { point = "CENTER", x = 0, y = 0 })
    frame:HookScript("OnDragStop", function(self) RF.Mover.SaveFramePosition("lootTrades", self) end)
  end
  local scroll = RF.Widgets.CreateScrollContainer(frame.body, {
    left = 12, right = 4, top = 10, bottom = 30, childWidth = 392, fixedChildWidth = true,
  })
  local foot = font(frame.body, 11.5, "textSecondary")
  foot:SetPoint("BOTTOMLEFT", frame.body, "BOTTOMLEFT", 14, 9)
  foot:SetText("The item goes in by itself. You press Accept.")
  ui = { frame = frame, scroll = scroll, note = font(scroll.child, 11.5), cards = {} }
end

local function show()
  if not ui then build() end
  ui.frame:Show()
  ui.frame:Raise() -- over `/tk` when opened from there in a fight
  startTicker()
  Trades.Scan()
  redraw()
end

-- When only the game says a pull is on, no event may tell us that it is over.
local looking = false
local function lookAgain()
  if looking or not (C_Timer and C_Timer.After) then return end
  looking = true
  C_Timer.After(1, function()
    looking = false
    if not wantOpen or inEncounter then return end
    if pulling() then return lookAgain() end
    wantOpen = false
    show()
    Trades.Queue()
  end)
end

--- `/tk loot trades` and the council window's Trades button.
function Trades.Open()
  if not Loot.IsEnabled() and #entries() == 0 then
    RF.Print("Loot council is OFF (/tk loot on).")
    return
  end
  if pulling() then
    wantOpen = true
    RF.Print("Trades will open after the pull.")
    if not inEncounter then lookAgain() end
  else
    show()
    Trades.Queue()
  end
end

-- ---- Running ---------------------------------------------------------------

local TRADE_EVENTS = {
  "BAG_UPDATE_DELAYED", "TRADE_SHOW", "TRADE_CLOSED", "TRADE_ACCEPT_UPDATE", "TRADE_PLAYER_ITEM_CHANGED",
  "UI_INFO_MESSAGE",
}
local COMBAT_EVENTS = { "PLAYER_REGEN_DISABLED", "PLAYER_REGEN_ENABLED" }

local function listen(names, on)
  if not events then
    if not on or type(CreateFrame) ~= "function" then return end
    events = CreateFrame("Frame")
    events:SetScript("OnEvent", function(_, ...) Trades.OnEvent(...) end)
  end
  for _, name in ipairs(names) do
    if on and not listening[name] then
      events:RegisterEvent(name)
      listening[name] = true
    elseif not on and listening[name] then
      events:UnregisterEvent(name)
      listening[name] = nil
    end
  end
end

--- Everything that follows from a change: bags, events, warnings, the window.
function Trades.Refresh()
  queued = false
  local sid = unreconciled
  unreconciled = nil
  if sid then Trades.Reconcile(sid ~= true and sid or nil) end
  Trades.Scan()
  local list = entries()
  local mine = false
  for _, e in ipairs(list) do
    if e.mine and not e.test then mine = true end
  end
  local open = ui and ui.frame:IsShown()
  listen(TRADE_EVENTS, mine or trade ~= nil)
  listen(COMBAT_EVENTS, #list > 0 or open or wantOpen or false)
  warn(list)
  offer(list)
  redraw()
end

--- One refresh a frame, however many changes arrive.
function Trades.Queue()
  if queued then return end
  if C_Timer and C_Timer.After then
    queued = true
    C_Timer.After(0, Trades.Refresh)
  else
    Trades.Refresh()
  end
end

local function fightStarts()
  if ui and ui.frame:IsShown() then
    wantOpen = true
    ui.frame:Hide()
  end
end

local function fightEnds()
  if wantOpen and not inEncounter then
    wantOpen = false
    show()
  end
  Trades.Queue()
end

function Trades.OnEvent(event, a, b)
  if event == "BAG_UPDATE_DELAYED" then
    Trades.Queue()
  elseif event == "TRADE_SHOW" then
    if Loot.IsEnabled() then tradeShow() end
  elseif event == "TRADE_PLAYER_ITEM_CHANGED" then
    if trade and not trade.closed and plain(a) then trade.slots[a] = slotLink(a) end
  elseif event == "TRADE_ACCEPT_UPDATE" then
    if trade and not trade.closed then
      trade.agreed = plain(a) == 1 or plain(b) == 1
      -- Kept when it is taken back: a trade only goes through on the latest one.
      if trade.agreed then trade.accepted = slotLinks() end
    end
  elseif event == "UI_INFO_MESSAGE" then
    local message = plain(b)
    if message and message == _G.ERR_TRADE_COMPLETE then
      finish(true)
    elseif message and message == _G.ERR_TRADE_CANCELLED then
      trade = nil
    end
  elseif event == "TRADE_CLOSED" then
    -- The game's word may still come; give it, and the bags, a moment.
    local t = trade
    if t and not t.closed then
      t.closed = true
      if C_Timer and C_Timer.After then
        C_Timer.After(1, function()
          if trade == t then finish(false) end
        end)
      end
    end
  elseif event == "PLAYER_REGEN_DISABLED" or event == "PLAYER_REGEN_ENABLED" then
    Trades.Queue() -- the Trade buttons, and what waited to be said
  end
end

-- An award of ours was never sent and has been taken back.
RF.RegisterCallback("LOOT_AWARD_TAKEN_BACK", Trades, function(_, back)
  local prev = back.prev
  -- Tombstoned, not dropped: a /reload may have carried the row to the Toolkit.
  -- The same for an undo that also covered an award nobody was sent: nothing
  -- stands now, but its row may have been written before the undo.
  if (back.c or db().lootAwards[back.r]) and not (prev and prev.r == back.r) then tombstone(back.r) end
  -- Our own tombstone or row for what stood before must not overrule it.
  if prev and prev.c and db().lootAwards[prev.r] then writeRow(back.s, back.i, back.k, prev) end
end)

RF.RegisterCallback("LOOT_CHANGED", Trades, function(_, sid)
  if wonMore() then
    Trades.Fill()
    trade.offer = tradeable(wantedIds(myRealEntries()))
  end
  watchTrade()
  -- The ledger rows once a frame, however many changes arrive.
  unreconciled = sid and (unreconciled == nil or unreconciled == sid) and sid or true
  Trades.Queue()
end)
local function pullStarted()
  inEncounter = true
  fightStarts()
end
RF.RegisterCallback("ENCOUNTER_STARTED", Trades, pullStarted)
-- After a /reload in the middle of a pull the bus says it this way instead.
RF.RegisterCallback("ENCOUNTER_RECOVERED", Trades, pullStarted)
RF.RegisterCallback("ENCOUNTER_ENDED", Trades, function()
  inEncounter = false
  fightEnds()
end)
local function followSwitch()
  if not Loot.IsEnabled() then
    trade, wantOpen = nil, false
    if ui and ui.frame:IsShown() and #entries() == 0 then ui.frame:Hide() end
  end
  Trades.Queue()
end
RF.RegisterCallback("MODULE_TOGGLED", Trades, function(_, name)
  if name == "Loot" then followSwitch() end
end)
RF.RegisterCallback("PROFILE_CHANGED", Trades, followSwitch)
RF.RegisterCallback("SETTING_CHANGED", Trades, function(_, key)
  if key == "modules.Loot.enabled" then followSwitch() end
end)
Loot.Words.trades = function() Trades.Open() end

RF.RegisterCallback("CORE_READY", Trades, function()
  if not Loot.IsEnabled() and not next(Loot.Sessions()) then return end
  Trades.Reconcile()
  Trades.Queue()
end)

return Trades
