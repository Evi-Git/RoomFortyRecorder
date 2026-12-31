-- [RoomForty_Loot] A loot session as plain data (no WoW calls).
--
-- Every field that can change carries a stamp: `q` (the writer's increasing
-- number) and `by` (the writer's character key). The higher stamp wins, so
-- repeated, re-ordered and late messages leave every client with the same
-- session, whatever order they arrived in.

local RF = _G.RoomForty
local Loot = RF.Loot

local Session = {}
Loot.Session = Session

Session.MAX_ITEMS = 40
Session.MAX_COPIES = 10
Session.MAX_ANSWERS = 60 -- per item: a raid plus people who came and went
Session.MAX_VOTES = 40 -- per voter per item
Session.MAX_SESSIONS = 40
Session.KEEP_SECONDS = 7 * 24 * 3600

--- True when a write stamped (q, by) beats `cur`.
function Session.Newer(q, by, cur)
  if not cur then return true end
  if q ~= cur.q then return q > cur.q end
  return by > cur.by
end
local Newer = Session.Newer

function Session.New(id, t)
  return { id = id, t = t, items = {} }
end

--- The item at `i`, made empty if a message about it beat the item itself.
function Session.Item(s, i)
  local item = s.items[i]
  if not item then
    item = { c = 1, answers = {}, votes = {}, awards = {} }
    s.items[i] = item
  end
  return item
end

function Session.ApplyOpen(s, m, q, by)
  if not Newer(q, by, s.open) then return false end
  s.open = { q = q, by = by }
  s.b, s.d, s.t, s.n, s.x, s.e = m.b, m.d, m.t, m.n, m.x, m.e
  return true
end

function Session.ApplyClose(s, q, by)
  if not Newer(q, by, s.closed) then return false end
  s.closed = { q = q, by = by }
  return true
end

function Session.ApplyItem(s, i, itemString, copies, q, by)
  local item = Session.Item(s, i)
  if not Newer(q, by, item.stamp) then return false end
  item.stamp = { q = q, by = by }
  item.l, item.c = itemString, copies
  return true
end

function Session.ApplyState(s, i, state, q, by)
  local item = Session.Item(s, i)
  local changed = false
  -- "Ask again" is remembered apart: a later "done" must not bring the answers
  -- it threw out back, even on a client that only now hears of it.
  if state == "again" and Newer(q, by, item.again) then
    item.again = { q = q, by = by }
    changed = true
  end
  if Newer(q, by, item.st) then
    item.st = { q = q, by = by }
    item.o = state
    changed = true
  end
  return changed
end

function Session.ApplyAnswer(s, i, key, answerId, note, worn, q)
  local item = Session.Item(s, i)
  local cur = item.answers[key]
  if cur and q <= cur.q then return false end
  if not cur then
    local count = 0
    for _ in pairs(item.answers) do count = count + 1 end
    if count >= Session.MAX_ANSWERS then return false end
  end
  item.answers[key] = { a = answerId, n = note, w = worn, q = q }
  return true
end

function Session.ApplyVote(s, i, voter, candidate, v, q)
  local item = Session.Item(s, i)
  local mine = item.votes[voter]
  if not mine then
    mine = {}
    item.votes[voter] = mine
  end
  local cur = mine[candidate]
  if cur and q <= cur.q then return false end
  if not cur then
    local count = 0
    for _ in pairs(mine) do count = count + 1 end
    if count >= Session.MAX_VOTES then return false end
  end
  mine[candidate] = { v = v, q = q }
  return true
end

--- `winner` nil means the award was undone.
function Session.ApplyAward(s, i, copy, winner, answerId, awardId, q, by)
  local item = Session.Item(s, i)
  local cur = item.awards[copy]
  if not Newer(q, by, cur) then return false end
  item.awards[copy] = {
    c = winner, a = answerId, r = awardId, q = q, by = by,
    given = cur and cur.c == winner and cur.given or nil, -- a new winner still has to get it
  }
  return true
end

--- The copy is in the winner's hands (`winner` = who was handed it).
function Session.ApplyGiven(s, i, copy, winner, q, by)
  local item = Session.Item(s, i)
  local award = item.awards[copy]
  if not award or award.c ~= winner or not Newer(q, by, award.given) then return false end
  award.given = { q = q, by = by }
  return true
end

-- ---- Views -----------------------------------------------------------------

--- A raider's standing answer, or nil (never answered, or asked again since).
function Session.Answer(s, i, key)
  local item = s.items[i]
  local a = item and item.answers[key]
  if a and item.again and a.q < item.again.q then return nil end
  return a
end

--- Sorted keys of everyone with a standing answer.
function Session.Answered(s, i)
  local out = {}
  local item = s.items[i]
  if item then
    for key in pairs(item.answers) do
      if Session.Answer(s, i, key) then out[#out + 1] = key end
    end
    table.sort(out)
  end
  return out
end

function Session.Votes(s, i, candidate)
  local item = s.items[i]
  local n = 0
  if item then
    for _, mine in pairs(item.votes) do
      if mine[candidate] and mine[candidate].v == 1 then n = n + 1 end
    end
  end
  return n
end

function Session.Winner(s, i, copy)
  local item = s.items[i]
  local award = item and item.awards[copy]
  return award and award.c or nil
end

--- "open", "again", "skip" or "done".
function Session.State(s, i)
  local item = s.items[i]
  return item and item.o or "open"
end

--- Who has the drops in their bags: whoever opened the session.
function Session.Holder(s)
  return s.open and s.open.by or nil
end

--- Is copy `copy` awarded to someone other than its holder, and not handed over yet?
function Session.OwesTrade(s, i, copy)
  local item = s.items[i]
  local award = item and item.awards[copy]
  return award ~= nil and award.c ~= nil and award.c ~= Session.Holder(s) and award.given == nil
end

local function hasOpenTrade(s)
  for i, item in pairs(s.items) do
    for copy in pairs(item.awards) do
      if Session.OwesTrade(s, i, copy) then return true end
    end
  end
  return false
end

--- Drop week-old sessions, then the oldest past the cap, closed ones first. One
--- with a trade still owed is never dropped for the cap; `keep` always stays.
function Session.Prune(store, now, keep)
  local rest = {}
  local count = 0
  for id, s in pairs(store) do
    if id ~= keep and now - (s.t or 0) > Session.KEEP_SECONDS then
      store[id] = nil
    else
      count = count + 1
      if id ~= keep and not hasOpenTrade(s) then rest[#rest + 1] = s end
    end
  end
  if count <= Session.MAX_SESSIONS then return end
  table.sort(rest, function(a, b)
    if (a.closed ~= nil) ~= (b.closed ~= nil) then return a.closed ~= nil end
    if a.t ~= b.t then return (a.t or 0) < (b.t or 0) end
    return a.id < b.id
  end)
  for i = 1, math.min(#rest, count - Session.MAX_SESSIONS) do
    store[rest[i].id] = nil
  end
end

return Session
