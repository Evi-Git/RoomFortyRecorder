-- [RoomForty_Loot] Loot sessions over RF.Comms: who may send what, who leads
-- loot, catching up after a /reload, and the actions the windows will call.

local RF = _G.RoomForty
local Loot = RF.Loot
local Setup = Loot.Setup
local Session = Loot.Session

local NOTE_CHARS = 60
local MAX_EARLY = 200 -- messages kept for a session we haven't heard of yet
local EARLY_TTL = 60
local SYNC_MAX_AGE = 24 * 3600
local SYNC_MAX_SESSIONS = 8
local MAX_OUTBOX = 300
local OUTBOX_AGE = 24 * 3600
local ROLL_AGE = 60
local HAND_OVER_AGE = 12 * 3600 -- never into the next raid night
local SYNC_AGAIN = 20 -- seconds before the same asker is answered again
local SEND_TRIES = 3
local MAX_SAVED_BOSSES = 40
local HELD_WAIT = 5 -- seconds until we look again whether this is the raid something waits for
local GROUP_WAIT = 5 -- seconds after a login by which the game knows our group
-- Changes others must hear: saved until they leave. L_SYNC and L_STATE are
-- asked for afresh instead.
local SAVED = {
  L_OPEN = true, L_ITEM = true, L_ANS = true, L_VOTE = true, L_AWARD = true,
  L_ITEMSTATE = true, L_CLOSE = true, L_LEAD = true, L_GIVEN = true,
}
local STATES = { open = true, again = true, skip = true, done = true }
local KINDS = { "L_OPEN", "L_ITEM", "L_ANS", "L_VOTE", "L_AWARD", "L_ITEMSTATE", "L_CLOSE", "L_LEAD", "L_GIVEN", "L_ROLL",
  "L_RUN", "L_SYNC", "L_STATE" }

local early = {} -- { at, sid, fn }
local earlyLead = {} -- hand-overs we can't accept yet
local outbox, outOrder, queued, inflight = {}, {}, {}, nil
local outDue, outSeq, outN = nil, 0, 0 -- outDue: when `pump` looks again by itself
local lastReply = {} -- asker key -> when we last took up their L_SYNC
local replies = {} -- asker key -> { want = { sid = true }, lead = bool }
local replyEra = 0 -- bumped when `replies` is forgotten: older timers are void
local asked = false
local registered = false
-- Council key -> what their addon said about rolling for the raid (L_RUN): `{ saved }`, the
-- bosses they may get no roll on, without it from 0.2.14 and older. Nil: it doesn't roll.
local runs = {}
local saidRun = nil -- the same about ours, as this group last heard it: the ids, or nil
local runMsg = nil -- our last L_RUN, while Comms may still hold it
local runSoon = false
local heardLead = nil -- the raid leader's key when their name doesn't load here (`inOurGroup`)
local heardOn = nil -- the channel of the message in hand
local GROUP_CHANNELS = { RAID = true, PARTY = true, INSTANCE_CHAT = true }

local function db()
  return RF.Profile.GetDB()
end

function Loot.Sessions()
  return db().lootSessions
end

function Loot.Get(sid)
  return db().lootSessions[sid]
end

function Loot.IsEnabled()
  return RF.IsModuleEnabled("Loot") == true
end

local function after(seconds, fn)
  if C_Timer and C_Timer.After then
    C_Timer.After(seconds, fn)
    return true
  end
  return false
end

local function changed(sid, i)
  RF.FireCallback("LOOT_CHANGED", sid, i)
end

-- ---- Value checks (nothing from the wire is trusted) -----------------------

local function int(v, lo, hi)
  if RF.IsSecret(v) or type(v) ~= "number" or v ~= math.floor(v) or v < lo or v > hi then
    return nil
  end
  return v
end

local function str(v, maxLen)
  if RF.IsSecret(v) or type(v) ~= "string" or v == "" or #v > maxLen then return nil end
  return v
end

local function sessionId(v)
  v = str(v, 40)
  return v and string.match(v, "^[%w_%-]+$") or nil
end

local function awardId(v)
  v = str(v, 61)
  return v and #v >= 8 and string.match(v, "^[%w_%-]+$") or nil
end

local function itemString(v)
  v = str(v, 200)
  return v and string.match(v, "^item:%d[%d:%-]*$") or nil
end

local function answerId(v)
  v = str(v, 40)
  return v and Setup.Answer(v) and v or nil
end

--- A note without WoW's `|` codes or control characters, cut to 60 characters.
function Loot.CleanNote(note)
  note = str(note, 1000)
  if not note then return nil end
  note = string.gsub(note, "|c%x%x%x%x%x%x%x%x", "")
  note = string.gsub(note, "|H.-|h(.-)|h", "%1")
  note = string.gsub(note, "|[TA].-|[ta]", "")
  note = string.gsub(note, "|r", "")
  note = string.gsub(note, "[|%c]", "")
  local out, n = {}, 0
  for ch in string.gmatch(note, "[%z\1-\127\194-\244][\128-\191]*") do
    n = n + 1
    if n > NOTE_CHARS then break end
    out[n] = ch
  end
  note = RF.Trim(table.concat(out))
  return note ~= "" and note or nil
end

local function wornLevels(v)
  if RF.IsSecret(v) or type(v) ~= "table" then return nil end
  local out = {}
  for i = 1, 4 do
    if v[i] == nil then break end
    local level = int(v[i], 1, 2000)
    if not level then return nil end
    out[i] = level
  end
  return out[1] and out or nil
end

-- ---- Our own numbers -------------------------------------------------------

--- Our next `q`: always rising, across /reload too, and past anything seen.
local function nextQ()
  local d = db()
  d.lootSeq = math.max((d.lootSeq or 0) + 1, RF.ServerTime() * 1000)
  return d.lootSeq
end

--- A writer's `q`, or nil when it's from an impossible future (it would win
--- every later tie for good). Raises ours so what we write next is newer.
local function seenQ(q)
  q = int(q, 1, (RF.ServerTime() + 86400) * 1000)
  if not q then return nil end
  local d = db()
  if q > (d.lootSeq or 0) then d.lootSeq = q end
  return q
end

-- ---- The group -------------------------------------------------------------

local function inGroup()
  return type(IsInGroup) == "function" and IsInGroup() and true or false
end

-- Our raid, not a party and not one the game put together (LFR): the only place
-- where the guild's loot is anybody's business.
local function inRaid()
  if not inGroup() or type(IsInRaid) ~= "function" or not IsInRaid() then return false end
  return not (LE_PARTY_CATEGORY_INSTANCE and IsInGroup(LE_PARTY_CATEGORY_INSTANCE))
end

-- Every place in the group, also of someone whose name hasn't loaded.
local function units()
  if not inGroup() then return { "player" } end
  local list, n = {}, GetNumGroupMembers()
  if type(IsInRaid) == "function" and IsInRaid() then
    for i = 1, n do list[i] = "raid" .. i end
  else
    list[1] = "player"
    for i = 1, n - 1 do list[i + 1] = "party" .. i end
  end
  return list
end

--- Members by character key, whether every name has loaded, and whether the group
--- leader's is the only one that hasn't.
local function roster()
  local members, nameless, leadNameless = {}, 0, false
  local raid = type(IsInRaid) == "function" and IsInRaid()
  local function noName(name) return not name or RF.IsSecret(name) or name == UNKNOWNOBJECT end
  local function add(unit)
    local name, realm = UnitName(unit)
    local leader = UnitIsGroupLeader and UnitIsGroupLeader(unit) and true or false
    -- The leader's place while we lead: that is us.
    if noName(name) and leader and UnitIsGroupLeader("player") then name, realm = UnitName("player") end
    if noName(name) then
      nameless, leadNameless = nameless + 1, leader
      return
    end
    if not realm or RF.IsSecret(realm) or realm == "" then
      realm = GetNormalizedRealmName and GetNormalizedRealmName() or ""
    end
    local _, class = nil, nil
    if type(UnitClass) == "function" then _, class = UnitClass(unit) end
    members[RF.AddonKey(name, realm)] = {
      unit = unit, name = name, class = not RF.IsSecret(class) and class or nil,
      leader = leader,
      assist = leader or (raid and UnitIsGroupAssistant and UnitIsGroupAssistant(unit) and true) or false,
      online = not UnitIsConnected or UnitIsConnected(unit) and true or false,
    }
  end
  for _, unit in ipairs(units()) do add(unit) end
  return members, nameless == 0, nameless == 1 and leadNameless
end

--- The sender's character key, or nil. Same-realm senders may come bare.
local function senderKey(sender)
  sender = str(sender, 80)
  if not sender then return nil end
  if not string.find(sender, "-", 1, true) and GetNormalizedRealmName then
    local realm = GetNormalizedRealmName()
    if realm and not RF.IsSecret(realm) then sender = sender .. "-" .. realm end
  end
  return RF.AddonKey(sender)
end

local function inOurGroup(sender)
  local key = senderKey(sender)
  if not key then return nil end
  local members, _, onlyLead = roster()
  if members[key] then return key end
  -- Someone else on the council whom we can't find, and only the raid leader has no name
  -- here: that is them, and their name may never load. Only for what the group alone can
  -- send: a guild message may come from anywhere.
  if not (onlyLead and GROUP_CHANNELS[heardOn] and Setup.IsCouncil(key)) or key == RF.GetPlayerKey() then return nil end
  if heardLead ~= key then
    heardLead = key
    Loot.TellRunSoon() -- it isn't us who leads loot, then
  end
  return key
end

local function councilSender(sender)
  local key = inOurGroup(sender)
  return key and Setup.IsCouncil(key) and key or nil
end

local function leadSender(sender)
  local key = councilSender(sender)
  if not key then return nil end
  -- Not in the roster, yet in our group: the raid leader without a name (`inOurGroup`).
  return (RF.Comms.IsAuthorizedOfficerSender(sender) or not roster()[key]) and key or nil
end

--- True when we may open, award and ask again: on the council, with assist. Never
--- outside a group: nobody would hear of it, yet it would reach the ledger.
function Loot.AmLead()
  return inGroup() and leadSender(RF.GetPlayerNameRealm()) ~= nil
end

-- ---- Loot leader -----------------------------------------------------------

--- The saved hand-over, unless it is from an earlier raid. `q` is the server
--- time it was made (in thousandths), so every client agrees on its age.
local function handOver()
  local hand = db().lootLead
  if hand and RF.ServerTime() - hand.q / 1000 <= HAND_OVER_AGE then return hand end
  return nil
end

--- A boss's name as the game gave it at a pull, or nil.
function Loot.BossName(encounterId)
  local names = db().lootBossNames
  return names and names[encounterId] or nil
end

RF.RegisterCallback("ENCOUNTER_STARTED", Loot, function(_, pull)
  if not Loot.IsEnabled() or type(pull) ~= "table" then return end
  local id, name = pull.encounterId, pull.encounterName
  -- "Boss" is the bus's stand-in for a name it may not read.
  if not id or id == 0 or not name or name == "Boss" then return end
  local d = db()
  d.lootBossNames = d.lootBossNames or {}
  d.lootBossNames[id] = name
end)

--- Who leads loot and why: `key, reason`, or `nil, reason`. Worked out from the
--- roster and the council list alone, so every client gets the same answer.
function Loot.LootLeader()
  if #Setup.Council() == 0 then
    return nil, Setup.Reason() or "Nobody is on the loot council"
  end
  local members, _, onlyLead = roster()
  local hand = handOver()
  if hand and hand.c and Setup.IsCouncil(hand.c) and members[hand.c] and members[hand.c].assist then
    return hand.c, "handed over"
  end
  if onlyLead and heardLead and not members[heardLead] then return heardLead, "group leader" end
  local first
  for key, m in pairs(members) do
    if Setup.IsCouncil(key) then
      if m.leader then return key, "group leader" end
      if m.assist and m.online and (not first or key < first) then first = key end
    end
  end
  if first then return first, "first council member with assist" end
  return nil, "Nobody on the loot council has lead or assist"
end

--- Take a hand-over if its sender leads loot now and the target can. Returns
--- false to have it kept and tried again (messages or promotions out of order).
local function applyLead(target, q, by, fromState)
  local d = db()
  local cur = d.lootLead
  -- A hand-over ended by a leave or demotion keeps its stamp: at that stamp the
  -- ended one wins, so a client that missed the drop still ends it.
  local ends = cur and target == nil and cur.c ~= nil and q == cur.q and by == cur.by
  if not (ends or Session.Newer(q, by, cur)) or RF.ServerTime() - q / 1000 > HAND_OVER_AGE then return true end
  if not fromState and Loot.LootLeader() ~= by then return false end
  if target then
    local members, complete = roster()
    local m = members[target]
    if not (Setup.IsCouncil(target) and m and m.assist) then
      -- One already taken up by others that can't hold any more has ended. Only the
      -- roster decides that: our own council list may be older than theirs.
      local lost = complete and members[RF.GetPlayerKey()] and not (m and m.assist)
      if not (fromState and lost) then return false end
      target = nil
    end
  end
  d.lootLead = { c = target, q = q, by = by }
  after(1, function() Loot.TellRun() end) -- it may be us now
  changed(nil, nil)
  return true
end

local function retryLead()
  local now = RF.Now()
  local i = 1
  while i <= #earlyLead do
    local e = earlyLead[i]
    if now - e.at > EARLY_TTL then
      table.remove(earlyLead, i)
    elseif applyLead(e.c, e.q, e.by, e.fromState) then
      table.remove(earlyLead, i)
      i = 1
    else
      i = i + 1
    end
  end
end

--- Apply a hand-over now, or keep it for `retryLead`.
local function takeLead(target, q, by, fromState)
  if applyLead(target, q, by, fromState) then
    retryLead()
  else
    if #earlyLead >= 8 then table.remove(earlyLead, 1) end
    earlyLead[#earlyLead + 1] = { at = RF.Now(), c = target, q = q, by = by, fromState = fromState }
  end
end

-- ---- Outgoing --------------------------------------------------------------

local pump, post

--- Look again in `seconds`, unless we do so sooner. Not in a pull: nothing leaves then,
--- and its end calls `pump`.
local function schedulePump(seconds)
  local at = RF.Now() + seconds
  if RF.Comms.InPull() or outDue and outDue <= at then return end
  outDue = at
  local set = after(seconds, function()
    if outDue ~= at then return end -- a sooner look took its place
    outDue = nil
    pump()
  end)
  if not set then outDue = nil end
end

local function enqueue(key)
  if not queued[key] then
    queued[key] = true
    outOrder[#outOrder + 1] = key
  end
end

--- Drop `entry`, unless a newer value has taken its place under `key`.
local function forget(key, entry)
  if outbox[key] ~= entry then return end
  outbox[key] = nil
  db().lootOutbox[key] = nil
end

--- An award has left, or never will: from here on it stands, so the one it took
--- the place of is over for good.
local function settle(entry)
  local data, prev = entry.data, entry.prev
  if entry.kind ~= "L_AWARD" or not prev then return end
  -- Unless a newer word than ours kept it: a changed answer keeps the award's id.
  local s = db().lootSessions[data.s]
  local cur = s and s.items[data.i] and s.items[data.i].awards[data.k]
  if cur and cur.c and cur.r == prev.r then prev = { c = nil } end
  RF.FireCallback("LOOT_AWARD_SETTLED", { r = data.r, c = data.c, prev = prev })
end

local function awardKey(sid, i, copy)
  return "award" .. sid .. ":" .. i .. ":" .. copy
end

--- Would award `r` stand again if what replaced it is never sent? Until that is
--- settled the ledger must not hear that it is gone: it never takes an id back.
function Loot.MayComeBack(sid, i, copy, r)
  local s = db().lootSessions[sid]
  local award = s and s.items[i] and s.items[i].awards[copy]
  local key = award and (award.by .. "|" .. awardKey(sid, i, copy))
  local waiting = key and db().lootOutbox[key]
  if waiting and waiting.prev and waiting.prev.c and waiting.prev.r == r then return true end
  local prev = inflight and inflight.key == key and inflight.entry.prev
  return prev and prev.c ~= nil and prev.r == r or false
end

local function stale(entry)
  return RF.ServerTime() - entry.at > OUTBOX_AGE
    or (entry.data.s ~= nil and not db().lootSessions[entry.data.s])
    -- The roll it speaks of is over; heard late it could cover another drop.
    or (entry.kind == "L_ROLL" and RF.ServerTime() - entry.at > ROLL_AGE)
    -- A hand-over that has since ended or been replaced must not come back.
    or (entry.kind == "L_LEAD"
      and not (handOver() and handOver().q == entry.data.q and handOver().c == entry.data.c))
end

--- What a pull held back until after we left its raid (an answer, an award) waits for
--- that raid, or the next of ours: a party, LFR or a pug would swallow it, and sent is
--- gone. What we do after the raid is for the group we do it in. After a relog a party
--- can be there before we know that we left: so what was done in a raid never goes to one.
local function waitsForRaid(entry)
  local s = entry.data.s and db().lootSessions[entry.data.s]
  if not s or not s.raid then return false end
  if not inRaid() then return entry.left == true or entry.raid == true end
  return entry.left == true and not Loot.IsGuildRaid()
end

--- The place in line of the first message that may go out in this group, or nil.
local function nextOut()
  for n, key in ipairs(outOrder) do
    local entry = outbox[key]
    if not entry or stale(entry) or not waitsForRaid(entry) then return n end
  end
end

--- We are in no group: what still waits was for the one we left. What we do after this
--- is for the raid we are in then.
local function markLeft()
  local me = RF.GetPlayerKey()
  for _, entry in pairs(db().lootOutbox) do
    if entry.by == me then entry.left = true end
  end
end

--- Why the others would no longer take an award from us, or nil. A roster without
--- ourselves (a loading screen) says nothing.
local function lostRight()
  local me = RF.GetPlayerKey()
  local m = roster()[me]
  if not m then return nil end
  if not m.assist then return "you no longer have assist" end
  if not Setup.IsCouncil(me) then return "you are no longer on the loot council" end
  return nil
end

--- Put back what stood before our unsent award, unless a newer one stands already.
local function takeBack(entry, why)
  local data = entry.data
  local s = db().lootSessions[data.s]
  local item = s and s.items[data.i]
  local cur = item and item.awards[data.k]
  if not cur or cur.q ~= data.q or cur.by ~= entry.by then return false end
  local prev = entry.prev
  -- Handed over in the meantime: that stays true.
  if prev and cur.given and prev.c == cur.c then prev.given = prev.given or cur.given end
  item.awards[data.k] = prev
  local name = Loot.Items.Describe(item.l).name
  local winner = data.c or (prev and prev.c)
  local m = winner and roster()[winner]
  winner = m and m.name or winner and string.match(winner, "^[^%-]+") or "?"
  RF.PrintError(data.c and string.format("Your award of %s to %s wasn't sent: %s.", name, winner, why)
    or string.format("Your undo of %s for %s wasn't sent: %s.", name, winner, why))
  RF.FireCallback("LOOT_AWARD_TAKEN_BACK", { s = s, i = data.i, k = data.k, r = data.r, c = data.c, prev = prev })
  changed(data.s, data.i)
  return true
end

--- An award still waiting here when we lose the right to make it would stand on
--- our screen alone: take it back.
local function takeBackUnsent()
  local waiting = {}
  for _, key in ipairs(outOrder) do
    local entry = outbox[key]
    -- Rights in this group say nothing about one that waits for our raid.
    if entry and entry.kind == "L_AWARD" and not waitsForRaid(entry) then
      waiting[#waiting + 1] = { key = key, entry = entry }
    end
  end
  local flying = inflight and inflight.entry.kind == "L_AWARD" and inflight or nil
  if not (flying or waiting[1]) then return end
  local why = lostRight()
  if not why then return end
  if flying then
    inflight = nil
    if flying.sent then
      forget(flying.key, flying.entry)
      settle(flying.entry)
      flying = nil
    end
  end
  -- Newest first: a later change of the same copy goes back before an earlier one.
  table.sort(waiting, function(a, b) return a.entry.data.q > b.entry.data.q end)
  if flying then waiting[#waiting + 1] = flying end
  local again = {}
  for _, w in ipairs(waiting) do
    forget(w.key, w.entry)
    if takeBack(w.entry, why) then again[w.entry.data.s] = true end
  end
  -- We may have turned down somebody's older word while ours stood.
  for sid in pairs(again) do post("sync" .. sid, "L_SYNC", { s = sid }) end
end

--- Hand Comms one message at a time, and only when its queue is empty: past 128
--- queued it drops the oldest, and each further send while the game throttles us
--- counts against the packet at the front. A message stays saved until Comms says
--- it is out, as Comms forgets its queue on /reload and can drop from it.
pump = function()
  if registered and inGroup() then takeBackUnsent() end
  while registered and inGroup() do
    local n = not inflight and nextOut()
    if not (inflight or n) then
      -- Held for our raid, and this may be it: after a relog the guild loads without a word.
      if outOrder[1] and inRaid() then schedulePump(HELD_WAIT) end
      return
    end
    if RF.Comms.IsLockedDown() or RF.Comms.GetQueueLength() > 0 then
      schedulePump(1)
      return
    end
    if inflight then
      local was = inflight
      inflight = nil
      -- Dropped, not sent: once more, unless a newer value waits under its key.
      if not was.sent and was.tries < SEND_TRIES and outbox[was.key] == was.entry then
        was.entry.tries = was.tries
        queued[was.key] = true
        table.insert(outOrder, 1, was.key)
        schedulePump(1)
        return
      end
      forget(was.key, was.entry)
      settle(was.entry)
    else
      local key = table.remove(outOrder, n)
      queued[key] = nil
      local entry = outbox[key]
      if entry and stale(entry) then
        forget(key, entry)
        settle(entry)
      elseif entry then
        local now = { key = key, entry = entry, tries = (entry.tries or 0) + 1 }
        inflight = now
        local _, _, _, failed = RF.Comms.Send(entry.kind, entry.data, nil, nil, function()
          now.sent = true
          -- The raid forgets what we said about our addon when it hears this one.
          if entry.kind == "L_SYNC" and entry.data.s == nil then Loot.TellRunSoon() end
        end)
        if failed then now.tries = SEND_TRIES end -- too long for Comms: it always will be
      end
    end
  end
end

RF.RegisterCallback("COMMS_PULL_OVER", Loot, function() pump() end)

--- Keep the saved outbox bounded by dropping what has waited longest.
local function trimSaved()
  local saved = db().lootOutbox
  local count, oldest = 0, nil
  for key, entry in pairs(saved) do
    count = count + 1
    if not oldest or entry.n < saved[oldest].n then oldest = key end
  end
  if count > MAX_OUTBOX then
    local entry = saved[oldest]
    saved[oldest] = nil
    outbox[oldest] = nil
    settle(entry)
  end
end

--- `prev` (L_AWARD only): the award it replaced, to go back to if it is never sent.
post = function(key, kind, data, prev)
  if not inGroup() then return end
  -- The account's characters share one saved table: an answer must never go out
  -- from an alt, where it would count as the alt's.
  local me = RF.GetPlayerKey()
  key = me .. "|" .. key
  outN = outN + 1
  local entry = {
    kind = kind, data = data, prev = prev, by = me, at = RF.ServerTime(),
    n = outbox[key] and outbox[key].n or outN, raid = inRaid() or nil,
  }
  outbox[key] = entry
  if SAVED[kind] then
    db().lootOutbox[key] = entry
    trimSaved()
  end
  enqueue(key)
  pump()
end

--- What a /reload or relog left unsent, oldest first.
local function loadOutbox()
  local me, keys = RF.GetPlayerKey(), {}
  local saved = db().lootOutbox
  for key, entry in pairs(saved) do
    if RF.ServerTime() - entry.at > OUTBOX_AGE then
      saved[key] = nil
      settle(entry)
    else
      outN = math.max(outN, entry.n)
      if entry.by == me then keys[#keys + 1] = key end
    end
  end
  table.sort(keys, function(x, y) return saved[x].n < saved[y].n end)
  for _, key in ipairs(keys) do
    outbox[key] = saved[key]
    enqueue(key)
  end
end

--- Messages about a session never leave the machine if it is a test.
local function postFor(s, key, kind, data, prev)
  if not s.x then post(key, kind, data, prev) end
end

-- ---- Incoming --------------------------------------------------------------

--- Run `fn(session)` now, or keep it until the session is opened.
local function withSession(sid, fn)
  local s = db().lootSessions[sid]
  if s then
    if not s.x then fn(s) end
    return
  end
  local now = RF.Now()
  while early[1] and (#early >= MAX_EARLY or now - early[1].at > EARLY_TTL) do
    table.remove(early, 1)
  end
  early[#early + 1] = { at = now, sid = sid, fn = fn }
end

local function drainEarly(s)
  local now = RF.Now()
  local i = 1
  while i <= #early do
    local e = early[i]
    if e.sid == s.id then
      table.remove(early, i)
      if now - e.at <= EARLY_TTL then e.fn(s) end
    else
      i = i + 1
    end
  end
end

local function openSession(sid, m, q, by)
  local store = db().lootSessions
  local s = store[sid]
  local isNew = s == nil
  if isNew then
    s = Session.New(sid, m.t)
    s.raid = inRaid() or nil
    store[sid] = s
  elseif s.x then
    return
  end
  if Session.ApplyOpen(s, m, q, by) then
    if isNew then
      Session.Prune(store, RF.ServerTime(), sid)
      drainEarly(s)
    end
    changed(sid, nil)
  end
end

local function openFields(data)
  local now = RF.ServerTime()
  local t = int(data.t, now - 30 * 86400, now + 86400)
  local b, d = int(data.b, 0, 1000000), int(data.d, 0, 1000)
  local n = int(data.n, 0, Session.MAX_ITEMS)
  -- When the first of its drops can no longer be traded, if they are from the bags.
  local e = int(data.e, now - 30 * 86400, now + 86400)
  if t and b and d and n then return { b = b, d = d, t = t, n = n, e = e } end
  return nil
end

local function index(data)
  return int(data.i, 1, Session.MAX_ITEMS)
end

local function applyAnswerData(sid, i, key, data, q)
  local a = answerId(data.a)
  if not a then return end
  local note, worn = Loot.CleanNote(data.n), wornLevels(data.w)
  withSession(sid, function(s)
    if Session.ApplyAnswer(s, i, key, a, note, worn, q) then changed(sid, i) end
  end)
end

local function applyVoteData(sid, i, voter, data, q)
  local c, v = str(data.c, 64), int(data.v, 0, 1)
  if not c or not v then return end
  withSession(sid, function(s)
    if Session.ApplyVote(s, i, voter, c, v, q) then changed(sid, i) end
  end)
end

local function applyAwardData(sid, i, data, q, by)
  local k, r = int(data.k, 1, Session.MAX_COPIES), awardId(data.r)
  local winner, a = nil, nil
  if data.c ~= nil then
    winner = str(data.c, 64)
    if not winner then return end
  end
  if data.a ~= nil then
    a = answerId(data.a)
    if not a then return end
  end
  if not k or not r then return end
  withSession(sid, function(s)
    if Session.ApplyAward(s, i, k, winner, a, r, q, by) then return changed(sid, i) end
    -- Two leads awarded the same copy at once and this one lost. Its maker may be
    -- gone before hearing so, with its row on the way to the ledger.
    local cur = s.items[i].awards[k]
    if not cur or cur.r == r then return end
    -- Lost to one of ours that is still waiting to go out: then this is the one to
    -- go back to if ours never does.
    local mine = outbox[RF.GetPlayerKey() .. "|" .. awardKey(sid, i, k)]
    if mine and mine.data.q == cur.q and mine.by == cur.by then
      local prev = mine.prev
      if not prev or Session.Newer(q, by, prev) then
        -- Nothing goes back to the older one any more, and its maker may be gone.
        -- Not when ours only changed its answer: then that id is the one that stands.
        -- An undo keeps the id too, but nothing stands after it.
        if prev and prev.c and prev.r ~= r and (not cur.c or prev.r ~= cur.r) and Setup.AmCouncil() then
          RF.FireCallback("LOOT_AWARD_LOST", prev.r)
        end
        mine.prev = { c = winner, a = a, r = r, q = q, by = by }
        return
      elseif prev.r == r then
        return
      end
    end
    if Setup.AmCouncil() then RF.FireCallback("LOOT_AWARD_LOST", r) end
  end)
end

local function applyGivenData(sid, i, data, q, by)
  local k, c = int(data.k, 1, Session.MAX_COPIES), str(data.c, 64)
  if not k or not c then return end
  withSession(sid, function(s)
    if Session.ApplyGiven(s, i, k, c, q, by) then changed(sid, i) end
  end)
end

local function applyItemData(sid, i, data, q, by)
  local l, c = itemString(data.l), int(data.c, 1, Session.MAX_COPIES)
  if not l or not c then return end
  withSession(sid, function(s)
    if Session.ApplyItem(s, i, l, c, q, by) then changed(sid, i) end
  end)
end

local function applyStateData(sid, i, o, q, by)
  if not STATES[o] then return end
  withSession(sid, function(s)
    if Session.ApplyState(s, i, o, q, by) then changed(sid, i) end
  end)
end

local function applyCloseData(sid, q, by)
  withSession(sid, function(s)
    if Session.ApplyClose(s, q, by) then changed(sid, nil) end
  end)
end

local handle = {}

function handle.L_OPEN(data, sender)
  local by = leadSender(sender)
  local sid, q = sessionId(data.s), seenQ(data.q)
  local m = openFields(data)
  -- Test sessions are local; one on the wire is not ours to show.
  if by and sid and q and m and not data.x then openSession(sid, m, q, by) end
end

function handle.L_ITEM(data, sender)
  local by = leadSender(sender)
  local sid, i, q = sessionId(data.s), index(data), seenQ(data.q)
  if by and sid and i and q then applyItemData(sid, i, data, q, by) end
end

function handle.L_ANS(data, sender)
  -- The answer is the sender's own, whatever else the message claims.
  local by = inOurGroup(sender)
  local sid, i, q = sessionId(data.s), index(data), seenQ(data.q)
  if by and sid and i and q then applyAnswerData(sid, i, by, data, q) end
end

function handle.L_VOTE(data, sender)
  local by = councilSender(sender)
  local sid, i, q = sessionId(data.s), index(data), seenQ(data.q)
  if by and sid and i and q then applyVoteData(sid, i, by, data, q) end
end

function handle.L_AWARD(data, sender)
  local by = leadSender(sender)
  local sid, i, q = sessionId(data.s), index(data), seenQ(data.q)
  if by and sid and i and q then applyAwardData(sid, i, data, q, by) end
end

function handle.L_ITEMSTATE(data, sender)
  local by = leadSender(sender)
  local sid, i, q = sessionId(data.s), index(data), seenQ(data.q)
  if by and sid and i and q then applyStateData(sid, i, data.o, q, by) end
end

function handle.L_CLOSE(data, sender)
  local by = leadSender(sender)
  local sid, q = sessionId(data.s), seenQ(data.q)
  if by and sid and q then applyCloseData(sid, q, by) end
end

--- Only who holds the drops, or someone leading loot, can say one was handed over.
function handle.L_GIVEN(data, sender)
  local by = inOurGroup(sender)
  local sid, i, q = sessionId(data.s), index(data), seenQ(data.q)
  if not (by and sid and i and q) then return end
  local s = db().lootSessions[sid]
  if (s and Session.Holder(s) == by) or leadSender(sender) then applyGivenData(sid, i, data, q, by) end
end

--- The loot leader's own roll on a drop is in: `Rolls` lets the rest of us pass.
function handle.L_ROLL(data, sender)
  local by = inOurGroup(sender)
  local l = itemString(data.l)
  if by and l and by == Loot.LootLeader() then
    RF.FireCallback("LOOT_LEADER_ROLLED", { itemString = l, count = int(data.c or 1, 1, Session.MAX_COPIES) or 1, by = by })
  end
end

function handle.L_LEAD(data, sender)
  local by = inOurGroup(sender)
  local q = seenQ(data.q)
  if not by or not q or not Setup.IsCouncil(by) then return end
  local target = nil
  if data.c ~= nil then
    target = str(data.c, 64)
    if not target then return end
  end
  takeLead(target, q, by)
end

--- A council member's addon rolls for the raid from now on, or doesn't any more.
function handle.L_RUN(data, sender)
  local by = inOurGroup(sender)
  if not by or not Setup.IsCouncil(by) then return end
  local told = type(data.x) == "table"
  local run = (told or data.on == 1) and { saved = told and {} or nil } or nil
  for i = 1, told and MAX_SAVED_BOSSES or 0 do
    local boss = int(data.x[i], 1, 1000000)
    if not boss then break end
    run.saved[boss] = true
  end
  runs[by] = run
end

-- ---- Catching up: L_SYNC and L_STATE ---------------------------------------

--- Sessions worth sending to someone who just arrived, newest first.
local function syncable(only)
  local list, now = {}, RF.ServerTime()
  for sid, s in pairs(db().lootSessions) do
    if not s.x and s.open and now - s.t <= SYNC_MAX_AGE and (not only or sid == only) then
      list[#list + 1] = s
    end
  end
  table.sort(list, function(a, b) return a.t > b.t end)
  for i = #list, SYNC_MAX_SESSIONS + 1, -1 do list[i] = nil end
  return list
end

local function hashOf(text)
  local hash = 5381
  for i = 1, #text do
    hash = (hash * 33 + string.byte(text, i)) % 2147483647
  end
  return hash
end

--- A number for everything a session holds, whatever the order: two council
--- members with the same one have the same session. The writer counts too: two
--- can write in the same thousandth.
local function digest(s)
  local sum = 0
  local function add(v)
    if v and v.q then sum = (sum + v.q % 2147483647 + (v.by and hashOf(v.by) or 0)) % 2147483647 end
  end
  add(s.open)
  add(s.closed)
  for _, item in pairs(s.items) do
    add(item.stamp)
    add(item.st)
    add(item.again)
    for _, a in pairs(item.awards) do
      add(a)
      add(a.given)
    end
    for _, a in pairs(item.answers) do add(a) end
    for _, mine in pairs(item.votes) do
      for _, v in pairs(mine) do add(v) end
    end
  end
  return sum
end

local function postState(data)
  outSeq = outSeq + 1
  post("state" .. outSeq, "L_STATE", data)
end

--- One item as L_STATE messages, small enough for Comms to carry each one.
local function postItem(s, i, to)
  local item = s.items[i]
  local first = { s = s.id, to = to, i = i }
  if item.stamp then
    first.it = { l = item.l, c = item.c, q = item.stamp.q, by = item.stamp.by }
  end
  if item.st then first.st = { o = item.o, q = item.st.q, by = item.st.by } end
  if item.again then first.ag = { q = item.again.q, by = item.again.by } end
  for k, a in pairs(item.awards) do
    first.w = first.w or {}
    first.w[#first.w + 1] = { k = k, c = a.c, a = a.a, r = a.r, q = a.q, by = a.by, g = a.given and { q = a.given.q, by = a.given.by } or nil }
  end
  local msg = first
  local function add(field, entry, per)
    if msg[field] and #msg[field] >= per then
      postState(msg)
      msg = { s = s.id, to = to, i = i }
    end
    msg[field] = msg[field] or {}
    msg[field][#msg[field] + 1] = entry
  end
  for key, a in pairs(item.answers) do
    add("a", { k = key, a = a.a, n = a.n, w = a.w, q = a.q }, 10)
  end
  for voter, mine in pairs(item.votes) do
    for candidate, v in pairs(mine) do
      add("v", { o = voter, c = candidate, v = v.v, q = v.q }, 16)
    end
  end
  postState(msg)
end

local function sendReply(asker)
  local reply = replies[asker]
  replies[asker] = nil
  if not reply or not Loot.IsEnabled() then return end
  -- A pug has no business with our items, answers and votes.
  if not roster()[asker] or not inRaid() or not Loot.IsGuildRaid() then
    lastReply[asker] = nil -- they may ask again: back in a moment, or once it is our raid
    return
  end
  local lead = reply.lead and handOver() or nil
  if lead then
    postState({ to = asker, ld = { c = lead.c, q = lead.q, by = lead.by } })
  end
  local list = {}
  for _, s in ipairs(syncable(reply.only)) do
    if reply.want[s.id] then list[#list + 1] = s end
  end
  -- Headers for every session first, so the others stay quiet early.
  for _, s in ipairs(list) do
    postState({
      s = s.id, to = asker,
      m = { b = s.b, d = s.d, t = s.t, n = s.n, e = s.e, q = s.open.q, by = s.open.by, h = digest(s) },
      cl = s.closed and { q = s.closed.q, by = s.closed.by } or nil,
    })
  end
  for _, s in ipairs(list) do
    for i in pairs(s.items) do postItem(s, i, asker) end
  end
end

function handle.L_SYNC(data, sender)
  local asker = inOurGroup(sender)
  local me = RF.GetPlayerKey()
  -- They just loaded: whether their addon rolls, they say again if it still does.
  if asker and data.s == nil then runs[asker] = nil end
  if not asker or asker == me or not Setup.AmCouncil() then return end
  if not inRaid() then return end
  Loot.TellRunSoon() -- they are new here
  local only = sessionId(data.s)
  local reply = { want = {}, lead = handOver() ~= nil, only = only }
  local any = reply.lead
  for _, s in ipairs(syncable(only)) do
    reply.want[s.id] = true
    any = true
  end
  if not any then return end
  local last = lastReply[asker]
  if last and RF.Now() - last < SYNC_AGAIN then return end
  lastReply[asker] = RF.Now()
  local waiting = replies[asker] ~= nil
  replies[asker] = reply
  if waiting then return end
  -- The lowest key answers first; each next one waits longer and drops what it
  -- hears somebody else send.
  local rank, members = 0, roster()
  for key, m in pairs(members) do
    if key ~= asker and key < me and m.online and Setup.IsCouncil(key) then rank = rank + 1 end
  end
  local era = replyEra
  after(1 + 3 * rank, function()
    if era == replyEra then sendReply(asker) end
  end)
end

local function stamp(v)
  if RF.IsSecret(v) or type(v) ~= "table" then return nil end
  local q, by = seenQ(v.q), str(v.by, 64)
  if q and by then return q, by end
  return nil
end

local function entries(list)
  local out = {}
  if type(list) ~= "table" then return out end
  for i = 1, 64 do
    if type(list[i]) ~= "table" then break end
    out[i] = list[i]
  end
  return out
end

function handle.L_STATE(data, sender)
  if not councilSender(sender) then return end
  local me, to = RF.GetPlayerKey(), str(data.to, 64)
  if to ~= me then
    local reply = to and replies[to]
    if reply then
      -- They may have missed something we have: stay quiet only if we hold the same.
      local s = type(data.m) == "table" and db().lootSessions[data.s]
      if s and int(data.m.h, 0, 2147483647) == digest(s) then reply.want[data.s] = nil end
      if data.ld then
        -- Ours still matters when it is newer, or says that theirs has ended.
        local mine = handOver()
        local q, by = stamp(data.ld)
        local better = mine and q and (Session.Newer(mine.q, mine.by, { q = q, by = by })
          or (mine.c == nil and data.ld.c ~= nil and q == mine.q and by == mine.by))
        if q and not better then reply.lead = false end
      end
    end
    if not Setup.AmCouncil() then return end
  end
  if data.ld then
    local q, by = stamp(data.ld)
    local target = data.ld.c ~= nil and str(data.ld.c, 64) or nil
    if q and (target or data.ld.c == nil) then takeLead(target, q, by, true) end
  end
  local sid = sessionId(data.s)
  if not sid then return end
  if type(data.m) == "table" then
    local q, by = stamp(data.m)
    local m = openFields(data.m)
    if q and m then openSession(sid, m, q, by) end
  end
  if data.cl then
    local q, by = stamp(data.cl)
    if q then applyCloseData(sid, q, by) end
  end
  local i = index(data)
  if not i then return end
  if data.it then
    local q, by = stamp(data.it)
    if q then applyItemData(sid, i, data.it, q, by) end
  end
  -- "Ask again" first: it has its own stamp beside the current state.
  if data.ag then
    local q, by = stamp(data.ag)
    if q then applyStateData(sid, i, "again", q, by) end
  end
  if data.st then
    local q, by = stamp(data.st)
    if q then applyStateData(sid, i, data.st.o, q, by) end
  end
  for _, w in ipairs(entries(data.w)) do
    local q, by = stamp(w)
    if q then applyAwardData(sid, i, w, q, by) end
    local gq, gby = stamp(w.g)
    if gq then applyGivenData(sid, i, w, gq, gby) end
  end
  for _, a in ipairs(entries(data.a)) do
    local q, key = seenQ(a.q), str(a.k, 64)
    if q and key then applyAnswerData(sid, i, key, a, q) end
  end
  for _, v in ipairs(entries(data.v)) do
    local q, voter = seenQ(v.q), str(v.o, 64)
    if q and voter and Setup.IsCouncil(voter) then applyVoteData(sid, i, voter, v, q) end
  end
end

--- Ask the council for what we missed, once per login or raid join, and once more when
--- a raid that wasn't (or didn't look) ours becomes it: nobody answered in the first.
function Loot.MaybeSync()
  if not registered then return end
  if not inGroup() then
    asked = false
    return
  end
  if asked == true or not inRaid() then return end
  local guild = Loot.IsGuildRaid()
  if asked and not guild then return end
  asked = guild or "early"
  post("sync", "L_SYNC", {})
end

--- Drop what was meant for the group we left. Saved changes stay for later;
--- L_SYNC and L_STATE would only reach strangers.
local function forgetGroup()
  markLeft()
  replies, lastReply, early, earlyLead = {}, {}, {}, {}
  runs, saidRun, heardLead = {}, nil, nil
  replyEra = replyEra + 1
  for key, entry in pairs(outbox) do
    if not SAVED[entry.kind] then outbox[key] = nil end
  end
  -- Comms drops what it can't send outside a group: send it again later.
  if inflight and SAVED[inflight.entry.kind] then enqueue(inflight.key) end
  inflight = nil
  local keep = {}
  for _, key in ipairs(outOrder) do
    if outbox[key] then
      keep[#keep + 1] = key
    else
      queued[key] = nil
    end
  end
  outOrder = keep
end

function Loot.OnRosterUpdate()
  if not registered then return end
  -- Found in the roster after all, so they weren't the leader without a name.
  if heardLead and roster()[heardLead] then heardLead = nil end
  if inGroup() and next(runs) then
    -- Who left or went offline may come back with their addon off.
    local members, complete = roster()
    for key in pairs(runs) do
      local m = members[key]
      if m and not m.online or not m and complete then runs[key] = nil end
    end
  end
  local d = db()
  local hand = d.lootLead
  if not inGroup() then
    -- Leaving ends it here. Forgotten whole, so that if we come back to a raid
    -- where it still stands, we can learn it again.
    d.lootLead = nil
    forgetGroup()
  elseif hand and hand.c then
    local members, complete = roster()
    -- Gone or demoted ends the hand-over for good; a name still loading doesn't.
    -- A roster without ourselves (a loading screen) says nothing about them.
    if complete and members[RF.GetPlayerKey()] and not (members[hand.c] and members[hand.c].assist) then
      hand.c = nil
    end
  end
  retryLead()
  pump()
  Loot.MaybeSync()
  Loot.TellRun()
  changed(nil, nil)
end

-- ---- Actions (the windows and /tk loot test call these) --------------------

local function base36(n)
  local digits, out = "0123456789abcdefghijklmnopqrstuvwxyz", ""
  repeat
    local d = n % 36
    out = string.sub(digits, d + 1, d + 1) .. out
    n = (n - d) / 36
  until n == 0
  return out
end

--- A number from our character key, to tell our ids from another writer's.
local function writerHash()
  return hashOf(RF.GetPlayerKey())
end

local function newSessionId(t)
  local hash = writerHash()
  local sid, n = base36(t) .. "-" .. base36(hash), 1
  local store = db().lootSessions
  while store[sid] do
    n = n + 1
    sid = base36(t) .. "-" .. base36(hash) .. "-" .. n
  end
  return sid
end

--- A session we may act on: a test one always, a real one only when switched on.
local function actOn(sid, i)
  local s = db().lootSessions[sid]
  if not s or not (s.x or registered) then return nil end
  if i and not (s.items[i] and s.items[i].l) then return nil end
  return s
end

--- Open a session for one boss's drops. `spec = { b, d, items = { { l, c } }, x }`;
--- identical item strings become one item with that many copies.
function Loot.Open(spec)
  if not spec.x and not (registered and Loot.AmLead()) then
    return nil, "Only a council member with lead or assist can start loot"
  end
  local items, byLink = {}, {}
  for _, drop in ipairs(spec.items or {}) do
    local l, c = itemString(drop.l), int(drop.c or 1, 1, Session.MAX_COPIES)
    if l and c then
      if byLink[l] then
        byLink[l].c = math.min(byLink[l].c + c, Session.MAX_COPIES)
      elseif #items < Session.MAX_ITEMS then
        byLink[l] = { l = l, c = c }
        items[#items + 1] = byLink[l]
      end
    end
  end
  if #items == 0 then return nil, "Nothing to hand out" end
  local t, me = RF.ServerTime(), RF.GetPlayerKey()
  local sid = newSessionId(t)
  local store = db().lootSessions
  local s = Session.New(sid, t)
  s.raid = not spec.x and inRaid() or nil
  store[sid] = s
  if spec.x then Loot.TouchTest(sid) end
  local open = { b = spec.b or 0, d = spec.d or 0, t = t, n = #items, x = spec.x and 1 or nil, e = spec.e }
  local q = nextQ()
  Session.ApplyOpen(s, open, q, me)
  Session.Prune(store, t, sid)
  postFor(s, "open" .. sid, "L_OPEN", { s = sid, b = open.b, d = open.d, t = t, n = #items, e = open.e, q = q })
  for i, item in ipairs(items) do
    q = nextQ()
    Session.ApplyItem(s, i, item.l, item.c, q, me)
    postFor(s, "item" .. sid .. ":" .. i, "L_ITEM", { s = sid, i = i, l = item.l, c = item.c, q = q })
  end
  changed(sid, nil)
  return sid
end

local touched = {} -- test sessions used since the interface loaded

--- A test session was started or changed by command.
function Loot.TouchTest(sid)
  touched[sid] = true
end

--- May this session open windows by itself? A test from before a /reload may not: it
--- is still there for the commands, but nobody is waiting for it.
function Loot.MayPopUp(s)
  return not s.x or touched[s.id] == true
end

--- Our answer. Goes out only when something changed.
function Loot.Answer(sid, i, a, note, worn)
  local s = actOn(sid, i)
  if not s or not answerId(a) then return false end
  note, worn = Loot.CleanNote(note), wornLevels(worn)
  local me = RF.GetPlayerKey()
  local cur = Session.Answer(s, i, me)
  if cur and cur.a == a and cur.n == note
    and table.concat(cur.w or {}, ",") == table.concat(worn or {}, ",") then
    return false
  end
  local q = nextQ()
  Session.ApplyAnswer(s, i, me, a, note, worn, q)
  postFor(s, "ans" .. sid .. ":" .. i, "L_ANS", { s = sid, i = i, a = a, n = note, w = worn, q = q })
  changed(sid, i)
  return true
end

function Loot.Vote(sid, i, candidate, on)
  local s = actOn(sid, i)
  if not s or not str(candidate, 64) or not (s.x or Setup.AmCouncil()) then return false end
  local me, v = RF.GetPlayerKey(), on and 1 or 0
  local mine = s.items[i].votes[me]
  if (mine and mine[candidate] and mine[candidate].v or 0) == v then return false end
  local q = nextQ()
  if not Session.ApplyVote(s, i, me, candidate, v, q) then return false end
  postFor(s, "vote" .. sid .. ":" .. i .. ":" .. candidate, "L_VOTE", { s = sid, i = i, c = candidate, v = v, q = q })
  changed(sid, i)
  return true
end

local function award(sid, i, copy, winner, a)
  local s = actOn(sid, i)
  if not s or not (s.x or Loot.AmLead()) then return false end
  if not int(copy, 1, s.items[i].c) then return false end
  if a ~= nil and not answerId(a) then return false end
  local cur = s.items[i].awards[copy]
  if (cur and cur.c) == winner and (winner == nil or cur.a == a) then return false end
  local q = nextQ()
  -- What to go back to if this is never sent: an award still waiting here never
  -- stood for anyone else, so what stood before that one.
  local key, prev = awardKey(sid, i, copy), cur
  local unsent = outbox[RF.GetPlayerKey() .. "|" .. key]
  if unsent and unsent ~= (inflight and inflight.entry) and cur and unsent.data.q == cur.q then prev = unsent.prev end
  -- The ledger skips ids it knows, so a new winner needs a new one. A changed
  -- answer keeps it, and an undo names the award it takes back. Two leads at
  -- once make two ids (the writer is in it, as their `q` can be equal); the
  -- winning stamp's is the one everyone keeps.
  local r = cur and (winner == nil or cur.c == winner) and cur.r
    or "rf-" .. sid .. "-" .. i .. "-" .. copy .. "-" .. base36(q) .. "-" .. base36(writerHash() % 1679616)
  Session.ApplyAward(s, i, copy, winner, a, r, q, RF.GetPlayerKey())
  postFor(s, key, "L_AWARD", { s = sid, i = i, k = copy, c = winner, a = a, r = r, q = q }, prev)
  if not s.x then RF.FireCallback("LOOT_AWARDED", { sid = sid, i = i, k = copy, was = cur and cur.c }) end
  changed(sid, i)
  return true
end

function Loot.Award(sid, i, copy, winner, a)
  return str(winner, 64) ~= nil and award(sid, i, copy, winner, a)
end

function Loot.Undo(sid, i, copy)
  return award(sid, i, copy, nil, nil)
end

--- The copy was handed to its winner. For whoever holds it, or leads loot.
function Loot.Given(sid, i, copy)
  local s = actOn(sid, i)
  if not s or not Session.OwesTrade(s, i, copy) then return false end
  local me = RF.GetPlayerKey()
  if not (s.x or Session.Holder(s) == me or Loot.AmLead()) then return false end
  local winner, q = Session.Winner(s, i, copy), nextQ()
  Session.ApplyGiven(s, i, copy, winner, q, me)
  postFor(s, "given" .. sid .. ":" .. i .. ":" .. copy, "L_GIVEN", { s = sid, i = i, k = copy, c = winner, q = q })
  changed(sid, i)
  return true
end

--- Tell the raid our roll on `count` drops of `itemString` is in. Not kept for later:
--- a roll window is long gone by then.
function Loot.PostRoll(itemStringValue, count)
  if not registered or Loot.LootLeader() ~= RF.GetPlayerKey() or not itemString(itemStringValue) then return false end
  post("roll" .. nextQ(), "L_ROLL", { l = itemStringValue, c = count })
  return true
end

--- Is the loot council to run now, led by us? The one switch is the leader's own.
function Loot.Running()
  return registered and RF.Profile.Get("loot.run") == true and Loot.LootLeader() == RF.GetPlayerKey()
end

-- What the game answers, or nil when it doesn't or hides it.
local function ask(fn, arg)
  if type(fn) ~= "function" or arg == nil then return nil end
  local ok, v = pcall(fn, arg)
  if ok and not RF.IsSecret(v) then return v end
  return nil
end

-- By unit it says no for someone offline or far away, by id it doesn't. Not
-- `IsPlayerInGuildFromGUID`: that is true for a member of any guild.
local function isGuildmate(unit)
  return ask(UnitIsInMyGuild, unit) == true or ask(IsGuildMember, ask(UnitGUID, unit)) == true
end

--- Is more than half of the group in our guild? A pug's loot is not ours to roll
--- on, whoever leads it. Who we can't tell counts as a stranger. Also returns how
--- many are ours, of how many, and how many have no name yet (still loading).
function Loot.IsGuildRaid()
  local ours, loading, list = 0, 0, units()
  for _, unit in ipairs(list) do
    if isGuildmate(unit) then ours = ours + 1 end
    local name = ask(UnitName, unit)
    if name == nil or name == UNKNOWNOBJECT then loading = loading + 1 end
  end
  return ours * 2 > #list, ours, #list, loading
end

--- Are we in a raid of our own making, so not in a party or in LFR?
Loot.InRaid = inRaid

--- Tell the raid whether our addon rolls for it, when that changed or `again`. Raiders
--- then pass the moment a drop shows (Evi, 12-30), without waiting for each roll.
function Loot.TellRun(again)
  if not registered or not inRaid() then return end
  -- While the game can't say what we killed this week, we may get no roll: say nothing of
  -- rolling yet, and they wait for the word of each roll.
  local bosses = Loot.Running() and (Loot.IsGuildRaid()) and Loot.SavedBosses and Loot.SavedBosses() or nil
  local x = bosses and {}
  for i, boss in ipairs(bosses or {}) do x[i] = boss.id end
  local run = x and table.concat(x, " ") or nil
  if run == saidRun and not (run and again and not RF.Comms.IsWaiting(runMsg)) then return end
  saidRun = run
  -- Not through the outbox: that waits for the plan a ready check sends, and is gone when
  -- loot is switched off. Comms lets this one go first and keeps it through a fight.
  -- x: we roll, but maybe not on these. 0.2.14 and older know only `on` (and `f`, flex
  -- Mythic too) and would pass those as well, so to them we don't roll while there are any.
  local _, _, _, _, msg = RF.Comms.Send("L_RUN", { on = run == "" and 1 or 0, f = 1, x = x })
  runMsg = msg
end

--- The same again in a second, once, however many ask.
function Loot.TellRunSoon()
  if runSoon then return end
  runSoon = after(1, function()
    runSoon = false
    Loot.TellRun(true)
  end)
end

--- Is the loot leader there, with an addon that said it rolls for the raid? Not for the
--- leader. Offline or far from the boss, they get no roll of their own. Nor, maybe, on a
--- boss they killed before (`boss`: whose drop it is, if we know), and 0.2.14 and older
--- don't say which those are: then also returns true.
function Loot.LeaderRuns(boss)
  local key = Loot.LootLeader()
  local run = key and runs[key]
  if not registered or not run or key == RF.GetPlayerKey() then return false end
  if not run.saved or next(run.saved) and not (boss and not run.saved[boss]) then return false, true end
  local m = roster()[key]
  if not m or not m.online then return false end
  -- No answer, or a hidden one, is no yes: then we wait for word of each roll.
  if type(UnitIsVisible) == "function" and not ask(UnitIsVisible, m.unit) then return false end
  return (Loot.IsGuildRaid())
end

--- What to say while RCLootCouncil is on beside ours, else nil.
function Loot.OtherCouncil()
  if ask(C_AddOns and C_AddOns.IsAddOnLoaded, "RCLootCouncil") then
    return "RCLootCouncil is on too, and both would run every drop. Turn it off in the game's addon list and /reload, or ours with /tk loot off."
  end
end

--- Everyone in the raid by character key: `{ [key] = { unit, name, class, online, leader, assist } }`.
function Loot.Roster()
  return (roster())
end

function Loot.SetItemState(sid, i, state)
  local s = actOn(sid, i)
  if not s or not STATES[state] or not (s.x or Loot.AmLead()) then return false end
  if s.x then Loot.TouchTest(sid) end -- asked again by hand, so its window may open by itself
  local q = nextQ()
  Session.ApplyState(s, i, state, q, RF.GetPlayerKey())
  -- Keyed by state too: a waiting "ask again" must not be replaced by "done".
  postFor(s, "state" .. sid .. ":" .. i .. ":" .. state, "L_ITEMSTATE", { s = sid, i = i, o = state, q = q })
  changed(sid, i)
  return true
end

function Loot.Close(sid)
  local s = actOn(sid)
  if not s or s.closed or not (s.x or Loot.AmLead()) then return false end
  local q = nextQ()
  Session.ApplyClose(s, q, RF.GetPlayerKey())
  postFor(s, "close" .. sid, "L_CLOSE", { s = sid, q = q })
  changed(sid, nil)
  return true
end

--- Give loot leading to `key`, or back to automatic with nil.
function Loot.HandOver(key)
  local me = RF.GetPlayerKey()
  if not registered or Loot.LootLeader() ~= me then return false end
  if key then
    local m = roster()[key]
    if not (Setup.IsCouncil(key) and m and m.assist) then return false end
  end
  local q = nextQ()
  db().lootLead = { c = key, q = q, by = me }
  post("lead" .. q, "L_LEAD", { c = key, q = q })
  after(1, function() Loot.TellRun() end)
  changed(nil, nil)
  return true
end

-- ---- Switching on and off --------------------------------------------------

local eventFrame = nil

function Loot:OnEnable()
  if registered then return end
  registered = true
  for _, kind in ipairs(KINDS) do
    RF.Comms.RegisterHandler(kind, Loot, function(_, data, sender, channel)
      if type(data) ~= "table" or RF.IsSecret(data) then return end
      heardOn = channel
      local ok, err = pcall(handle[kind], data, sender)
      heardOn = nil
      if not ok then error(err, 0) end
    end)
  end
  if eventFrame then
    eventFrame:RegisterEvent("GROUP_ROSTER_UPDATE")
    eventFrame:RegisterEvent("READY_CHECK")
    eventFrame:RegisterEvent("UPDATE_INSTANCE_INFO")
    -- The game's raid frame asks at each zone-in, so this is for a switch-on later.
    if type(RequestRaidInfo) == "function" then pcall(RequestRaidInfo) end
  end
  Session.Prune(db().lootSessions, RF.ServerTime())
  if not inGroup() then
    db().lootLead = nil
    -- After a relog the game tells of our group only in a moment.
    after(GROUP_WAIT, function()
      if registered and not inGroup() then markLeft() end
    end)
  end
  loadOutbox()
  pump()
  Loot.MaybeSync()
  Loot.TellRun()
end

function Loot:OnDisable()
  local unsent = db().lootOutbox
  db().lootOutbox = {} -- switched off means nothing fires later
  for _, entry in pairs(unsent) do settle(entry) end
  if not registered then return end
  if saidRun and inRaid() then RF.Comms.Send("L_RUN", { on = 0 }) end
  registered = false
  runs, saidRun = {}, nil
  for _, kind in ipairs(KINDS) do
    RF.Comms.UnregisterHandler(kind, Loot)
  end
  if eventFrame then
    eventFrame:UnregisterEvent("GROUP_ROSTER_UPDATE")
    eventFrame:UnregisterEvent("READY_CHECK")
    eventFrame:UnregisterEvent("UPDATE_INSTANCE_INFO")
  end
  early, earlyLead, replies, lastReply, asked = {}, {}, {}, {}, false
  replyEra = replyEra + 1
  outbox, outOrder, queued, inflight = {}, {}, {}, nil
end

-- A profile switch, or a reset to the guild default, can flip the switch without
-- anyone calling OnEnable. Both calls below are safe to repeat.
local function followSwitch()
  if Loot.IsEnabled() then Loot:OnEnable() else Loot:OnDisable() end
end
RF.RegisterCallback("PROFILE_CHANGED", Loot, followSwitch)
RF.RegisterCallback("SETTING_CHANGED", Loot, function(_, key)
  if key == "modules.Loot.enabled" then followSwitch() end
  if key == "loot.run" then Loot.TellRun() end
end)

if RF.IsWoW then
  eventFrame = CreateFrame("Frame")
  eventFrame:SetScript("OnEvent", function(_, event)
    if event == "READY_CHECK" then
      -- Everyone says it anew: a leader who took the addon off the game's list and did a
      -- /reload never told us. A moment later, so it can't come before we forget.
      runs = {}
      pump() -- the guild may have loaded since the last look at who is here
      return Loot.TellRunSoon()
    elseif event == "UPDATE_INSTANCE_INFO" then
      Loot.locksKnown = true -- which bosses we already killed
      return Loot.TellRun()
    end
    Loot.OnRosterUpdate()
  end)
end

return Loot
