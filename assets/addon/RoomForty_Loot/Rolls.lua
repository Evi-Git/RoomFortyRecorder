-- [RoomForty_Loot] Rolls. The loot leader's addon rolls on every raid drop and
-- opens the session; everyone else's passes, but only on the drops the leader has
-- said they rolled on. Every doubt leaves the game's own roll window alone: a
-- drop that everyone passes and nobody won is gone for good.

local RF = _G.RoomForty
local Loot = RF.Loot
local Setup = Loot.Setup

local Rolls = {}
Loot.Rolls = Rolls

local PASS, NEED, GREED, TRANSMOG = 0, 1, 2, 4
local DIFFICULTIES = { [14] = true, [15] = true, [16] = true } -- Normal, Heroic, Mythic
local EPIC = 4
local GATHER_QUIET, GATHER_MAX = 3, 10 -- seconds
local WORD_TTL = 60 -- how long windows and the leader's word about one item are remembered
local WORD_AHEAD = 5 -- a word this much older than a window was about a drop we never saw
local KILL_AGE = 600
local EXPIRY_MARGIN = 2 -- a window closing this near its end has timed out
local DEFAULT_ROLL_MS = 30000
local RECOVER_AFTER = 2 -- the roster and instance are not there right at login
local SETTLE = 2 -- identical drops show up one event at a time: pass only once no new one came for this long
local LINK_TRIES = 5
local GROUP_TRIES = 5 -- looks, a second apart, at a group that hasn't loaded yet
local ROSTER_TRIES, ROSTER_WAIT = 6, 5 -- after a /reload, before saved drops are given up
local MAX_LINK = 200

local open = {} -- rollID -> { l, expires, timed, done, mine, b, d } for every roll still up
local unread = {} -- rollID -> until when a window whose item we can't read (yet) stops every pass
local settledAt, passEra = 0, 0
local retry = {} -- rollID -> the look we still have to take at it
local rolled = {} -- rollID -> the type anyone (hand, us, another addon) rolled
local cantWin = {} -- item string -> we told the leader already, since the last kill
local first, last = nil, nil -- the gathering window
local rosterTries = 0 -- left, for drops saved before a /reload
local flushEra, era = 0, 0
local saidPug = false -- once per raid is enough
local active = false
local hooked = false
local frame = nil

local function after(seconds, fn)
  if C_Timer and C_Timer.After then
    local mine = era
    C_Timer.After(seconds, function()
      if mine == era then fn() end -- switched off since
    end)
  end
end

--- Saved, so a /reload between winning a drop and opening its session loses
--- nothing: the last boss kill, confirmed drops not in a session yet, the roll
--- ids already dealt with and what was seen per item. One table per character,
--- as the saved data is the whole account's.
local function saved()
  local db, me = RF.Profile.GetDB(), RF.GetPlayerKey()
  db.lootRolls = db.lootRolls or {}
  local t = db.lootRolls[me]
  if not t then
    t = { pending = {}, rolled = {}, seen = {} }
    db.lootRolls[me] = t
  end
  return t
end

local function int(v)
  if v == nil or RF.IsSecret(v) or type(v) ~= "number" then return nil end
  return v
end

-- ---- The item --------------------------------------------------------------

--- A link or item string as the plain `item:…` a session holds, or nil. The link
--- level and spec fields are blanked: they are the viewer's own, so the same drop
--- would otherwise read differently on every client and nobody could match it.
function Rolls.ItemString(link)
  if link == nil or RF.IsSecret(link) or type(link) ~= "string" then return nil end
  local body = string.match(link, "|H(item:[%-%d:]+)|h") or string.match(link, "^item:%d[%d:%-]*$")
  if not body then return nil end
  local fields = {}
  for field in string.gmatch(string.sub(body, 6) .. ":", "([^:]*):") do
    fields[#fields + 1] = field
  end
  if not string.match(fields[1] or "", "^%d+$") then return nil end
  if fields[9] then fields[9] = "" end
  if fields[10] then fields[10] = "" end
  local out = "item:" .. table.concat(fields, ":")
  return #out <= MAX_LINK and out or nil
end

--- What the game lets us roll. [VERIFY] the return positions on live: they are
--- the ones Blizzard's own roll frame reads (texture, name, count, quality,
--- bindOnPickUp, canNeed, canGreed, canDisenchant, three reasons, a disenchant
--- skill, canTransmog). Only here to change if they moved. Anything unclear is "no".
local function rollInfo(rollID)
  if type(GetLootRollItemInfo) ~= "function" then return nil end
  local r = { pcall(GetLootRollItemInfo, rollID) }
  if not r[1] then return nil end
  local function yes(v) return not RF.IsSecret(v) and (v == true or v == 1) end
  local name, quality = r[3], r[5]
  if RF.IsSecret(name) then return nil end
  if name == nil then return nil, true end -- not there yet
  return { quality = int(quality), need = yes(r[7]), greed = yes(r[8]), transmog = yes(r[14]) }
end

local function itemLink(rollID)
  if type(GetLootRollItemLink) ~= "function" then return nil end
  local ok, link = pcall(GetLootRollItemLink, rollID)
  if ok then return link end
  return nil
end

--- Is it for the council? Tokens are, and epic gear. Recipes, mounts, toys,
--- pets, decor, quest items and reagents can't be worn, so they drop out here;
--- nobody is told to pass them, which also keeps a toy the leader already owns.
local function forCouncil(itemString, quality)
  if Setup.IsToken(Setup.ItemId(itemString)) then return true end
  local d = Loot.Items.Describe(itemString)
  quality = quality or d.quality
  return quality ~= nil and quality >= EPIC and #d.slots > 0
end

local function raidDifficulty()
  if type(IsInInstance) ~= "function" or type(GetInstanceInfo) ~= "function" then return nil end
  local _, kind = IsInInstance()
  local _, _, difficulty = GetInstanceInfo()
  if RF.IsSecret(kind) or kind ~= "raid" then return nil end
  difficulty = int(difficulty)
  return difficulty and DIFFICULTIES[difficulty] and difficulty or nil
end

--- Surely not a raid boss's drop: a dungeon, LFR or the open world. A raid whose
--- difficulty we can't read (yet) is not that.
local function notOurs()
  if type(IsInInstance) ~= "function" or type(GetInstanceInfo) ~= "function" then return false end
  local _, kind = IsInInstance()
  local _, _, difficulty = GetInstanceInfo()
  if RF.IsSecret(kind) or kind == nil then return false end
  difficulty = int(difficulty) or 0
  return kind ~= "raid" or (difficulty ~= 0 and not DIFFICULTIES[difficulty])
end

local function recentKill()
  local kill = saved().kill
  if kill and RF.ServerTime() - kill.at <= KILL_AGE then return kill end
  return nil
end

-- ---- The leader: gather what we won, then say so and open ------------------

local function dropPending()
  local n = #saved().pending
  saved().pending = {}
  first, last = nil, nil
  if n > 0 then
    RF.PrintError(string.format(
      "%d drop(s) you rolled on are in no loot session. If you won them: /tk loot add [item link].", n))
  end
end

local function unconfirmed()
  local now = RF.Now()
  for _, r in pairs(open) do
    if (r.mine or r.waits) and not r.done and now < r.expires then return true end
  end
  return false
end

local scheduleFlush, flushIn

--- Say which drops we rolled on, then open the session: one per boss.
local function flush()
  local pending = saved().pending
  if #pending > 0 and unconfirmed() and first and RF.Now() < first + GATHER_MAX then
    return flushIn(1)
  end
  first, last = nil, nil
  if #pending == 0 then return end
  if not Loot.Running() then
    -- Right after a /reload the roster may not say yet that we lead.
    if rosterTries > 0 then
      rosterTries = rosterTries - 1
      return flushIn(ROSTER_WAIT)
    end
    return dropPending()
  end
  rosterTries = 0
  saved().pending = {}
  local bosses, order = {}, {}
  for _, drop in ipairs(pending) do
    local key = drop.b .. ":" .. drop.d
    local boss = bosses[key]
    if not boss then
      boss = { b = drop.b, d = drop.d, items = {}, byItem = {} }
      bosses[key], order[#order + 1] = boss, boss
    end
    local item = boss.byItem[drop.l]
    if item then
      item.c = item.c + 1
    else
      item = { l = drop.l, c = 1 }
      boss.byItem[drop.l] = item
      boss.items[#boss.items + 1] = item
    end
  end
  -- The word first: roll timers are running, the session can wait a second.
  for _, boss in ipairs(order) do
    for _, item in ipairs(boss.items) do Loot.PostRoll(item.l, item.c) end
  end
  for _, boss in ipairs(order) do
    local sid, why = Loot.Open(boss)
    if not sid then RF.PrintError("Loot session not opened: " .. why) end
  end
end

--- One flush is waiting at a time: a later call replaces the earlier one.
flushIn = function(seconds)
  flushEra = flushEra + 1
  local mine = flushEra
  after(seconds, function()
    if mine == flushEra then flush() end
  end)
end

scheduleFlush = function()
  flushIn(math.max(0, math.min(last + GATHER_QUIET, first + GATHER_MAX) - RF.Now()))
end

--- Our roll is registered: only now is the drop ours to talk about.
local function confirmed(rollID, r)
  r.done = true
  local store = saved()
  store.rolled[rollID] = RF.ServerTime()
  store.pending[#store.pending + 1] = { l = r.l, b = r.b, d = r.d }
  if not first then first, last = RF.Now(), RF.Now() end
  scheduleFlush()
end

local UNSURE = "Can't tell if your roll on a drop went through, so nobody will pass it. If you won it: /tk loot add [item link]."

--- We lead and it is our raid: roll, or take over a roll made by hand and `landed`
--- while we were still looking at the group.
local function leadRoll(rollID, r, info, link, difficulty)
  if r.landed then
    if r.landed == "unsure" then return RF.PrintError(UNSURE) end
    local kill = recentKill()
    r.b, r.d = kill and kill.id or 0, difficulty
    confirmed(rollID, r)
    -- The id may be another drop's by now.
    if open[rollID] then saved().rolled[rollID] = nil end
    return
  end
  local want = info.need and NEED or info.greed and GREED or info.transmog and TRANSMOG or nil
  if not want then
    if not cantWin[r.l] then
      cantWin[r.l] = true
      RF.Print("You can't win " .. link .. ", so nobody will pass it for you. Someone has to take it by hand, then /tk loot add.")
    end
    return
  end
  -- Another addon got there first: we can't change it, and a pass is not a win.
  if rolled[rollID] == PASS then return end
  if type(RollOnLoot) ~= "function" then return end
  local kill = recentKill()
  r.mine, r.b, r.d = rolled[rollID] or want, kill and kill.id or 0, difficulty
  first, last = first or RF.Now(), RF.Now()
  scheduleFlush()
  if not rolled[rollID] then pcall(RollOnLoot, rollID, want) end
end

-- ---- Everyone else: pass only on the leader's word -------------------------

--- The leader's word names an item and a count, never a roll. So per item:
--- `n` windows we have seen (rolled by hand or not) and `word` drops the leader
--- has rolled on. Saved, so a /reload can't make an old word cover a new drop.
local function tally(l)
  local seen, now = saved().seen, RF.ServerTime()
  for item, t in pairs(seen) do
    if now - t.at > WORD_TTL then seen[item] = nil end
  end
  local t = seen[l]
  if not t then
    t = { n = 0, word = 0, ids = {} }
    -- Windows still up count, however long ago they showed.
    for id, r in pairs(open) do
      if r.l == l and RF.Now() < r.expires then t.n, t.ids[id] = t.n + 1, true end
    end
    seen[l] = t
  end
  t.at = now
  return t
end

--- Count a window once, also when it is picked up again after a /reload.
local function see(rollID, l)
  local t = tally(l)
  if t.ids[rollID] then return end
  -- The leader rolled on more than we saw, a while ago: someone who can't loot a
  -- boss gets no window for it. That word must not pass this later drop.
  if t.word > t.n and RF.ServerTime() - (t.wordAt or 0) > WORD_AHEAD then t.word = t.n end
  t.n, t.ids[rollID] = t.n + 1, true
end

--- A window or a zone-in: more windows may be right behind it, so wait.
local function settle(seconds)
  settledAt = math.max(settledAt, RF.Now() + seconds)
end

--- Pass an item's windows only once the leader has rolled on as many as we saw:
--- with fewer we can't tell which of the identical drops they are on. So first be
--- sure we saw them all: none came just now, and none is up that we can't read.
local function passWhatWeMay()
  local now, seen = RF.Now(), saved().seen
  passEra = passEra + 1
  if now < settledAt then
    local mine = passEra
    return after(settledAt - now, function()
      if mine == passEra then passWhatWeMay() end
    end)
  end
  for id, till in pairs(unread) do
    if now < till then return end
    unread[id] = nil
  end
  for id, r in pairs(open) do
    local t = seen[r.l]
    if not r.done and not r.mine and not rolled[id] and now < r.expires
      and t and t.word >= t.n and RF.ServerTime() - t.at <= WORD_TTL then
      r.done = true
      if type(RollOnLoot) == "function" then pcall(RollOnLoot, id, PASS) end
    end
  end
end

local function leaderRolled(roll)
  if not active or roll.by == RF.GetPlayerKey() then return end
  local t = tally(roll.itemString)
  t.word, t.wordAt = t.word + roll.count, RF.ServerTime()
  passWhatWeMay()
end

--- Roll for the guild, or leave the drop to the leader's word? Names and the guild
--- load late after a /reload or relog, and until then an officer may think they lead,
--- or our own raid look like a pug. So look a few times before rolling or giving up.
local function decide(rollID, r, info, link, difficulty, tries)
  local up = open[rollID] == r
  if r.done or not (up or r.landed) then return end
  local lead = Loot.Running()
  if up and not lead then passWhatWeMay() end
  local guild, _, _, loading = Loot.IsGuildRaid()
  if not (lead and guild and loading == 0) and tries < GROUP_TRIES then
    if tries == 1 and not guild and C_GuildInfo and C_GuildInfo.GuildRoster then pcall(C_GuildInfo.GuildRoster) end
    r.waits = true
    return after(1, function() decide(rollID, r, info, link, difficulty, tries + 1) end)
  end
  r.waits = nil
  if not lead or not forCouncil(r.l, info.quality) then return end
  if guild then
    saidPug = false
    leadRoll(rollID, r, info, link, difficulty)
  elseif not saidPug then
    saidPug = true
    RF.Print("Most of this raid isn't in your guild, so your addon doesn't roll on its loot. Roll by hand.")
  end
end

-- ---- Game events -----------------------------------------------------------

--- A window is gone. Roll ids come round again, so nothing about this one is
--- kept: under the same id, another drop of the same item is counted anew.
local function forget(rollID)
  local r = open[rollID]
  local t = r and saved().seen[r.l]
  if t then t.ids[rollID] = nil end
  open[rollID], rolled[rollID] = nil, nil
end

local function startRoll(rollID, rollTime, tries)
  rollID = int(rollID)
  if not rollID or notOurs() then return end
  if open[rollID] then
    if RF.Now() < open[rollID].expires then return end
    forget(rollID)
  end
  rollTime = int(rollTime)
  -- Until its item is known it could be a second copy of anything.
  unread[rollID] = RF.Now() + (rollTime and rollTime / 1000 + EXPIRY_MARGIN or WORD_TTL)
  settle(SETTLE)
  local difficulty = raidDifficulty()
  if not difficulty then return end
  local info, late = rollInfo(rollID)
  local link = itemLink(rollID)
  if RF.IsSecret(link) then return end
  local l = info and Rolls.ItemString(link)
  if not l then
    -- The client can lag behind the event; look again shortly.
    if (late or info and link == nil) and (tries or 1) < LINK_TRIES then
      local try = {}
      retry[rollID] = try
      after(1, function()
        if retry[rollID] == try then startRoll(rollID, rollTime and rollTime - 1000, (tries or 1) + 1) end
      end)
    elseif info and link ~= nil then
      unread[rollID] = nil -- read, and no item: no copy of one either
      if not Loot.Running() then passWhatWeMay() end
    end
    return
  end
  local now = RF.Now()
  for id, r in pairs(open) do
    -- Its close was never heard.
    if now >= r.expires then forget(id) end
  end
  saved().rolled[rollID] = nil -- a new window, whatever its id meant before
  -- `timed`: the game said when it ends, so we can tell a roll from a timeout.
  local r = { l = l, expires = now + (rollTime or DEFAULT_ROLL_MS) / 1000, timed = rollTime ~= nil }
  open[rollID], unread[rollID] = r, nil
  see(rollID, l)
  -- With everyone loaded, whoever doesn't lead has nothing to decide.
  local _, _, _, loading = Loot.IsGuildRaid()
  if Loot.Running() or loading > 0 then
    decide(rollID, r, info, link, difficulty, 1)
  else
    passWhatWeMay()
  end
end

--- Bind-on-pickup rolls ask "are you sure?". Answer only for our own rolls.
local function confirmRoll(rollID, rollType)
  rollID = int(rollID)
  local r = rollID and open[rollID]
  if not r or not r.mine or int(rollType) ~= r.mine or not Loot.Running() then return end
  if type(ConfirmLootRoll) ~= "function" then return end
  pcall(ConfirmLootRoll, rollID, r.mine)
  -- Blizzard's dialog may open before or after us.
  local function hide()
    if type(StaticPopup_Hide) == "function" then pcall(StaticPopup_Hide, "CONFIRM_LOOT_ROLL", rollID) end
  end
  hide()
  after(0, hide)
end

--- A roll is over for us. `sure`: the game said that it has our Need.
local function rollOver(rollID, sure)
  rollID = int(rollID)
  if not rollID then return end
  local r = open[rollID]
  -- Lead lost since? `flush` says so instead of posting.
  if r and (r.mine or r.waits) and not r.done and (sure or rolled[rollID] and rolled[rollID] ~= PASS) then
    local timed = sure or r.timed
    local intime = sure or RF.Now() < r.expires - EXPIRY_MARGIN
    if r.waits then
      r.landed = not timed and "unsure" or intime and "sure" or nil -- `decide` goes on with it
    elseif not timed then
      RF.PrintError(UNSURE)
    elseif intime then
      confirmed(rollID, r)
    end
  end
  forget(rollID)
  retry[rollID] = nil
  -- Closed before we could read it: only the leader's word on it still matters.
  if unread[rollID] then unread[rollID] = math.min(unread[rollID], RF.Now() + WORD_TTL) end
end

--- The roll window closes: the server has our roll. Closing because time ran out, or
--- after a pass, doesn't count.
local function cancelRoll(rollID)
  rollOver(rollID, false)
end

--- The server has our Need. The game's window then shows the number for 5 seconds and
--- closes by itself, without CANCEL_LOOT_ROLL: waiting for that, nobody ever passed.
local function needRoll(rollID)
  rollOver(rollID, true)
end

--- Rolls still up after a /reload or a disconnect. The leader rolls on those not
--- dealt with; drops already won are in `saved().pending` or in a session.
--- [VERIFY] that the game only lists rolls we have not answered.
local function recover()
  local store = saved()
  for id, at in pairs(store.rolled) do
    if RF.ServerTime() - at > KILL_AGE then store.rolled[id] = nil end
  end
  if #store.pending > 0 and not first then
    first, last = RF.Now(), RF.Now()
    scheduleFlush()
  end
  if type(GetActiveLootRollIDs) ~= "function" then return end
  local ok, ids = pcall(GetActiveLootRollIDs)
  if not ok or type(ids) ~= "table" then return end
  for _, id in ipairs(ids) do
    if int(id) and not store.rolled[id] then
      local left = type(GetLootRollTimeLeft) == "function" and int(GetLootRollTimeLeft(id)) or nil
      startRoll(id, left)
    end
  end
end

--- Until we have looked, a word may be about windows we don't know of.
local function lookAgain()
  settle(RECOVER_AFTER + 1)
  after(RECOVER_AFTER, recover)
end

local EVENTS = {
  START_LOOT_ROLL = startRoll,
  CONFIRM_LOOT_ROLL = confirmRoll,
  CANCEL_LOOT_ROLL = cancelRoll,
  MAIN_SPEC_NEED_ROLL = needRoll,
  PLAYER_ENTERING_WORLD = lookAgain,
  GROUP_LEFT = function() saidPug = false end, -- the next raid is another one
}

-- ---- /tk loot add ----------------------------------------------------------

local ADD_USAGE = "Shift-click one item into the line: /tk loot add [item link] [count]"

--- Open a session for items we hold, such as one a raider without the addon passed on.
function Rolls.Add(text)
  if not Loot.IsEnabled() then return RF.PrintError("The loot council is off. Turn it on with /tk loot on.") end
  if not Loot.AmLead() then
    return RF.PrintError("Only a council member with lead or assist can add loot. Trade the item to one of them.")
  end
  text = RF.Trim(text or "")
  local l = Rolls.ItemString(string.match(text, "|H(item:[%-%d:]+)|h") or string.match(text, "^item:%d[%d:%-]*"))
  local rest = string.match(text, "^.*|h|r(.*)$") or string.match(text, "^.*|h(.*)$")
    or string.match(text, "^item:%d[%d:%-]*(.*)$")
  rest = RF.Trim(rest or "")
  local count = rest == "" and 1 or string.match(rest, "^%d+$") and tonumber(rest) or nil
  local _, links = string.gsub(text, "|Hitem:", "")
  local atStart = string.match(text, "^|") or string.match(text, "^item:")
  if not l or not atStart or links > 1 or not count or count < 1 or count > Loot.Session.MAX_COPIES then
    return RF.PrintError(ADD_USAGE)
  end
  local kill = recentKill()
  local sid, why = Loot.Open({
    b = kill and kill.id or 0, d = raidDifficulty() or kill and kill.d or 0,
    items = { { l = l, c = count } },
  })
  if not sid then return RF.PrintError(why) end
  RF.Print(string.format("Opened a loot session for %d item(s).", count))
end

Loot.Words.add = Rolls.Add

-- ---- Switching on and off --------------------------------------------------

local function start()
  if active then return end
  active = true
  rosterTries = #saved().pending > 0 and ROSTER_TRIES or 0
  if not hooked and type(hooksecurefunc) == "function" and type(RollOnLoot) == "function" then
    hooked = true
    -- Sees hand rolls without touching them.
    hooksecurefunc("RollOnLoot", function(rollID, rollType)
      -- Always the latest: a pass by hand takes back the Need we tried first.
      if active and int(rollID) then rolled[rollID] = int(rollType) or PASS end
    end)
  end
  if frame then
    for event in pairs(EVENTS) do frame:RegisterEvent(event) end
  end
  lookAgain()
end

local function stop()
  if not active then return end
  active = false
  era = era + 1
  if frame then
    for event in pairs(EVENTS) do frame:UnregisterEvent(event) end
  end
  dropPending()
  local db = RF.Profile.GetDB()
  db.lootRolls[RF.GetPlayerKey()] = nil
  if not next(db.lootRolls) then db.lootRolls = nil end
  open, rolled, unread, retry, cantWin = {}, {}, {}, {}, {}
  settledAt, saidPug = 0, false
end

local function followSwitch()
  if not Loot.IsEnabled() then return stop() end
  start()
  -- The leader's own switch went off: nothing more gets posted.
  if RF.Profile.Get("loot.run") ~= true and #saved().pending > 0 then dropPending() end
end

RF.RegisterCallback("CORE_READY", Rolls, followSwitch)
RF.RegisterCallback("MODULE_TOGGLED", Rolls, followSwitch)
RF.RegisterCallback("PROFILE_CHANGED", Rolls, followSwitch)
RF.RegisterCallback("SETTING_CHANGED", Rolls, function(_, key)
  if key == "modules.Loot.enabled" or key == "loot.run" then followSwitch() end
end)
RF.RegisterCallback("LOOT_LEADER_ROLLED", Rolls, function(_, roll) leaderRolled(roll) end)
RF.RegisterCallback("ENCOUNTER_ENDED", Rolls, function(_, info)
  if not active or not info or not info.success or not int(info.encounterId) then return end
  cantWin = {}
  saved().kill = { id = info.encounterId, d = int(info.difficultyId) or 0, at = RF.ServerTime() }
end)

if RF.IsWoW then
  frame = CreateFrame("Frame")
  frame:SetScript("OnEvent", function(_, event, a, b)
    if active and EVENTS[event] then EVENTS[event](a, b) end
  end)
end

return Rolls
