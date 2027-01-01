-- [RoomForty_Loot] Rolls. The loot leader's addon rolls on every raid drop and
-- opens the session; everyone else's passes. At once, when the leader's addon said it
-- rolls for this raid and the leader is there (Evi, 12-30: raiders get no window to roll
-- in). Else only on the drops the leader has said they rolled on, as a drop that
-- everyone passes and nobody won is gone for good.

local RF = _G.RoomForty
local Loot = RF.Loot
local Setup = Loot.Setup

local Rolls = {}
Loot.Rolls = Rolls

local PASS, NEED, GREED, TRANSMOG = 0, 1, 2, 4
local NO_ROLL = 4 -- `Enum.EncounterLootDropRollState`: below it a roll that can win, 5 is a pass
local DIFFICULTIES = { [14] = true, [15] = true, [16] = true } -- Normal, Heroic, Mythic
local EPIC = 4
local GATHER_QUIET, GATHER_MAX = 3, 10 -- seconds
local WORD_TTL = 60 -- how long windows and the leader's word about one item are remembered
local WORD_AHEAD = 5 -- a word this much older than a window was about a drop we never saw
local KILL_AGE = 600
local EXPIRY_MARGIN = 2
local DEFAULT_ROLL_MS = 30000
local RECOVER_AFTER = 2 -- the roster and instance are not there right at login
local SETTLE = 2 -- identical drops show up one event at a time: pass only once no new one came for this long
local PROOF_LOOKS = { 0.3, 1, 2, 4 } -- seconds after a roll to look for it, if no event says so
local PROOF_WAIT = 5 -- how long after its window closed a roll may still turn up in the game's loot history
local LINK_TRIES = 5
local GROUP_TRIES = 5 -- looks, a second apart, at a group that hasn't loaded yet
local ROSTER_TRIES, ROSTER_WAIT = 6, 5 -- after a /reload, before saved drops are given up
local MAX_LINK = 200
local DEAD_AGE = 12 * 3600 -- a boss killed this long ago was another raid's
local WORD_WAIT = 5 -- seconds a raider waits for the word of a leader who may get no roll

local open = {} -- rollID -> { id, l, expires, done, mine, b, d } for every roll still up
local unread = {} -- rollID -> until when a window whose item we can't read (yet) stops every pass
local settledAt, passEra = 0, 0
local retry = {} -- rollID -> the look we still have to take at it
local rolled = {} -- rollID -> the type anyone (hand, us, another addon) rolled
local shut = {} -- rollID -> { r }: its window closed while the roll on it was still being made
local unproven = {} -- windows we lead, as in `open` -> true until the game has our roll on them
local cantWin = {} -- item string -> we told the leader already, since the last kill
local first, last = nil, nil -- the gathering window
local rosterTries = 0 -- left, for drops saved before a /reload
local flushEra, era = 0, 0
local saidPug = false -- once per raid is enough
local saidNoRoll = false -- the same, once per boss: no word that the leader rolls on it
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
--- ids already dealt with, what was seen per item and which drops in the game's loot
--- history already stood for a roll of ours. One table per character, as the saved data
--- is the whole account's.
local function saved()
  local db, me = RF.Profile.GetDB(), RF.GetPlayerKey()
  db.lootRolls = db.lootRolls or {}
  local t = db.lootRolls[me]
  if not t then
    t = { pending = {}, rolled = {}, seen = {} }
    db.lootRolls[me] = t
  end
  t.proven = t.proven or {}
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
  return quality ~= nil and quality >= EPIC and (d.token == true or #d.slots > 0)
end

Rolls.ForCouncil = forCouncil

local function raidDifficulty()
  if type(IsInInstance) ~= "function" or type(GetInstanceInfo) ~= "function" then return nil end
  local _, kind = IsInInstance()
  local _, _, difficulty = GetInstanceInfo()
  if RF.IsSecret(kind) or kind ~= "raid" then return nil end
  difficulty = RF.RaidDifficulty(int(difficulty))
  return difficulty and DIFFICULTIES[difficulty] and difficulty or nil
end

--- Surely not a raid boss's drop: a dungeon, LFR or the open world. A raid whose
--- difficulty we can't read (yet) is not that.
local function notOurs()
  if type(IsInInstance) ~= "function" or type(GetInstanceInfo) ~= "function" then return false end
  local _, kind = IsInInstance()
  local _, _, difficulty = GetInstanceInfo()
  if RF.IsSecret(kind) or kind == nil then return false end
  difficulty = RF.RaidDifficulty(int(difficulty) or 0)
  return kind ~= "raid" or (difficulty ~= 0 and not DIFFICULTIES[difficulty])
end

Rolls.Difficulty = raidDifficulty

local heardKill = false -- the last kill is from this login

local function recentKill()
  local kill = saved().kill
  if kill and RF.ServerTime() - kill.at <= KILL_AGE then return kill end
  return nil
end

--- The boss a drop is from, or nil: loot can show before the end of its fight is told,
--- and after a /reload another boss may have died without us hearing it.
local function dropBoss()
  local bus = RF.EncounterBus and RF.EncounterBus.GetState()
  if bus and bus.inEncounter then return bus.encounterId end
  local kill = heardKill and recentKill()
  return kill and kill.id or nil
end

--- Did this raid kill that boss with us? Then it can't drop anything here again.
function Rolls.DiedHere(encounterId, difficulty)
  local dead = active and saved().dead or {}
  return dead[encounterId .. "-" .. difficulty] ~= nil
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
  for r in pairs(unproven) do
    if (r.mine or r.waits) and now < r.expires then return true end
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
      item = { l = drop.l, c = 1, unsaid = 0 }
      boss.byItem[drop.l] = item
      boss.items[#boss.items + 1] = item
    end
    if not drop.said then item.unsaid = item.unsaid + 1 end
  end
  -- The word first: roll timers are running, the session can wait a second.
  for _, boss in ipairs(order) do
    for _, item in ipairs(boss.items) do
      if item.unsaid > 0 then Loot.PostRoll(item.l, item.unsaid) end
    end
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

--- Our roll is registered: only now is the drop ours to talk about. The raid hears of
--- it at once, as until they pass they can still roll against us.
local function confirmed(rollID, r)
  r.done, r.won, unproven[r] = true, true, nil
  local store = saved()
  -- The id may be another drop's by now.
  if not open[rollID] or open[rollID] == r then store.rolled[rollID] = RF.ServerTime() end
  store.pending[#store.pending + 1] = {
    l = r.l, b = r.b, d = r.d, said = Loot.Running() and Loot.PostRoll(r.l, 1) or nil,
  }
  if not first then first, last = RF.Now(), RF.Now() end
  scheduleFlush()
end

-- ---- Proof that the game has our roll ---------------------------------------

local UNSURE = "Can't tell if your roll on a drop went through. If you won it: /tk loot add [item link]."

local function history(name, ...)
  local fn = type(C_LootHistory) == "table" and C_LootHistory[name]
  if type(fn) ~= "function" then return nil end
  local ok, v = pcall(fn, ...)
  if ok and not RF.IsSecret(v) then return v end
  return nil
end

--- The drop as in our roll window, if it is still being rolled on and the game has a
--- roll of ours on it that can win.
local function rolledDrop(encounter, drop, now)
  if RF.IsSecret(drop) or type(drop) ~= "table" then return nil end
  local state, at, long, id = int(drop.playerRollState), int(drop.startTime), int(drop.duration), int(drop.lootListKey)
  if not state or state >= NO_ROLL or not at or not long or not id then return nil end
  -- One from an earlier kill is no proof for this one.
  if now < at or now - at > long then return nil end
  local mark = encounter .. ":" .. id .. ":" .. at
  if saved().proven[mark] then return nil end
  return Rolls.ItemString(drop.itemHyperlink), mark
end

local function ourWindow(l)
  local id, found, foundId = Setup.ItemId(l), nil, nil
  for r in pairs(unproven) do
    if (r.mine or r.waits and not r.landed) and (not found or r.id < found.id) and r.l == l then found = r end
    if (r.mine or r.waits and not r.landed) and (not foundId or r.id < foundId.id) and Setup.ItemId(r.l) == id then foundId = r end
  end
  return found or foundId
end

--- Look in the game's own loot history for our rolls. Its window events can't tell: a
--- Need closes its window without one, and others close while we are still rolling.
local function findProof()
  if not next(unproven) then return end
  local now, kills = int(history("GetLootHistoryTime")), history("GetAllEncounterInfos")
  if not now or type(kills) ~= "table" then return end
  for _, kill in ipairs(kills) do
    local encounter = type(kill) == "table" and int(kill.encounterID)
    local drops = encounter and history("GetSortedDropsForEncounter", encounter)
    for _, drop in ipairs(type(drops) == "table" and drops or {}) do
      local l, mark = rolledDrop(encounter, drop, now)
      local r = l and ourWindow(l)
      if r then
        saved().proven[mark] = RF.ServerTime()
        if r.waits then
          r.landed = true -- `decide` goes on with it
        else
          confirmed(r.id, r)
        end
      end
    end
  end
end

--- No event may come, so look a few times by ourselves.
local function lookForProof()
  for _, seconds in ipairs(PROOF_LOOKS) do after(seconds, findProof) end
end

--- Its window is gone and the game may not have our roll yet. A window that timed out or
--- was passed by hand says nothing.
local function giveUpLater(r, rollType)
  r.rollType = rollType or r.rollType
  if r.closed then return end
  r.closed = true
  r.expires = math.min(r.expires, RF.Now() + PROOF_WAIT)
  after(PROOF_WAIT, function()
    findProof()
    if not unproven[r] then return end
    unproven[r] = nil
    if (r.mine or Loot.Running()) and r.rollType and r.rollType ~= PASS then RF.PrintError(UNSURE) end
  end)
end

--- We lead and it is our raid: roll, or take over a roll made by hand and `landed`
--- while we were still looking at the group.
local function leadRoll(rollID, r, info, link, difficulty)
  if r.landed then
    local kill = recentKill()
    r.b, r.d = kill and kill.id or 0, difficulty
    return confirmed(rollID, r)
  end
  local want = info.need and NEED or info.greed and GREED or info.transmog and TRANSMOG or nil
  if not want then
    unproven[r] = nil
    if not cantWin[r.l] then
      cantWin[r.l] = true
      RF.Print("You can't win " .. link .. ", and raiders with the addon pass by themselves. Someone who still can has to take it by hand, then /tk loot add.")
    end
    return
  end
  -- Another addon got there first: we can't change it, and a pass is not a win.
  if rolled[rollID] == PASS or type(RollOnLoot) ~= "function" then
    unproven[r] = nil
    return
  end
  local kill = recentKill()
  r.mine, r.b, r.d = rolled[rollID] or want, kill and kill.id or 0, difficulty
  first, last = first or RF.Now(), RF.Now()
  scheduleFlush()
  if not rolled[rollID] then pcall(RollOnLoot, rollID, want) end
  findProof()
  lookForProof()
  -- A Need the game never took closes without a word, so its time running out has to do.
  after(r.expires - RF.Now(), function()
    if unproven[r] then giveUpLater(r, open[rollID] == r and rolled[rollID] or nil) end
  end)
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

--- A window left alone is a pass, and maybe nobody rolls for the guild: say so, unless
--- the leader's word came after all, for this drop or another of this boss.
local function tellNoRoll(rollID, r)
  if r.asked then return end
  r.asked = true
  after(WORD_WAIT, function()
    if saidNoRoll or open[rollID] ~= r or r.done or rolled[rollID] then return end
    saidNoRoll = true
    RF.Print("No word that the loot leader rolled here. They may get no roll on a boss they already killed this week. Your addon doesn't pass its loot: roll yourself on what you can use.")
  end)
end

--- The leader's addon takes care of this one: pass it without waiting for word. A frame
--- later, so the game's own window has opened and closes with it.
local function passAtOnce(rollID, r, info)
  if not forCouncil(r.l, info.quality) then return false end
  local trusted, noRoll = Loot.LeaderRuns(dropBoss())
  if not trusted then
    if noRoll then tellNoRoll(rollID, r) end
    return false
  end
  after(0, function()
    if open[rollID] ~= r or r.done or rolled[rollID] or Loot.Running() then return end
    -- The boss may be known only now. Trusted when it dropped is enough otherwise.
    noRoll = select(2, Loot.LeaderRuns(dropBoss()))
    if noRoll then
      tellNoRoll(rollID, r)
      return passWhatWeMay()
    end
    r.done = true
    if type(RollOnLoot) == "function" then pcall(RollOnLoot, rollID, PASS) end
  end)
  return true
end

local function leaderRolled(roll)
  if not active or roll.by == RF.GetPlayerKey() then return end
  saidNoRoll = true -- they do get rolls here
  local t = tally(roll.itemString)
  t.word, t.wordAt = t.word + roll.count, RF.ServerTime()
  passWhatWeMay()
end

--- Roll for the guild, or leave the drop to the leader's word? Names and the guild
--- load late after a /reload or relog, and until then an officer may think they lead,
--- or our own raid look like a pug. So look a few times before rolling or giving up.
local function decide(rollID, r, info, link, difficulty, tries)
  local up = open[rollID] == r
  if r.done then return end
  -- Rolled by hand and closed: is it in the history by now?
  if not (up or r.landed) then findProof() end
  if not (up or r.landed) then
    if unproven[r] and tries < GROUP_TRIES then
      after(1, function() decide(rollID, r, info, link, difficulty, tries + 1) end)
    else
      unproven[r] = nil
    end
    return
  end
  local lead = Loot.Running()
  if up and not lead then
    if passAtOnce(rollID, r, info) then
      unproven[r] = nil
      return
    end
    passWhatWeMay()
  end
  local guild, _, _, loading = Loot.IsGuildRaid()
  if not (lead and guild and loading == 0) and tries < GROUP_TRIES then
    if tries == 1 and not guild and C_GuildInfo and C_GuildInfo.GuildRoster then pcall(C_GuildInfo.GuildRoster) end
    r.waits = true
    return after(1, function() decide(rollID, r, info, link, difficulty, tries + 1) end)
  end
  r.waits = nil
  if not lead or not guild or not forCouncil(r.l, info.quality) then unproven[r] = nil end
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

--- `tries`: not the game's event but another look of ours, at a window we may know already.
local function startRoll(rollID, rollTime, tries)
  rollID = int(rollID)
  if not rollID or notOurs() then return end
  retry[rollID], shut[rollID] = nil, nil
  if open[rollID] then
    if tries and RF.Now() < open[rollID].expires and not open[rollID].won then return end
    -- A Need closes its window without a word, so the one we know may be long gone.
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
  local r = { id = rollID, l = l, expires = now + (rollTime or DEFAULT_ROLL_MS) / 1000 }
  open[rollID], unread[rollID] = r, nil
  see(rollID, l)
  -- With everyone loaded, whoever doesn't lead has nothing to decide.
  local _, _, _, loading = Loot.IsGuildRaid()
  if Loot.Running() or loading > 0 then
    unproven[r] = true
    decide(rollID, r, info, link, difficulty, 1)
  elseif not passAtOnce(rollID, r, info) then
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

--- A roll window closes, when we rolled or its time ran out. That alone proves nothing.
local function cancelRoll(rollID)
  rollID = int(rollID)
  if not rollID then return end
  local r, rollType = open[rollID], rolled[rollID]
  forget(rollID)
  retry[rollID] = nil
  if not rollType then
    -- Maybe from inside the roll itself: then the hook on it still has to run.
    local mark = { r = r }
    shut[rollID] = mark
    after(0, function()
      if shut[rollID] == mark then shut[rollID] = nil end
    end)
  end
  if r and unproven[r] then
    giveUpLater(r, rollType)
    findProof()
  end
  -- Closed before we could read it: only the leader's word on it still matters.
  if unread[rollID] then unread[rollID] = math.min(unread[rollID], RF.Now() + WORD_TTL) end
end

--- Anyone's roll, by hand, ours or another addon's. Always the latest: a pass by hand
--- takes back the Need we tried first.
local function sawRoll(rollID, rollType)
  rollID = int(rollID)
  -- One in LFR or a dungeon is never cleared, and its id may come round again here.
  if not rollID or notOurs() then return end
  rollType = int(rollType) or PASS
  local mark = shut[rollID]
  shut[rollID] = nil
  if not mark then
    rolled[rollID] = rollType
  elseif mark.r and unproven[mark.r] then
    giveUpLater(mark.r, rollType)
  end
end

--- Rolls still up after a /reload or a disconnect. The leader rolls on those not
--- dealt with; drops already won are in `saved().pending` or in a session.
--- [VERIFY] that the game only lists rolls we have not answered.
local function recover()
  local store = saved()
  for id, at in pairs(store.rolled) do
    if RF.ServerTime() - at > KILL_AGE then store.rolled[id] = nil end
  end
  for mark, at in pairs(store.proven) do
    if RF.ServerTime() - at > KILL_AGE then store.proven[mark] = nil end
  end
  -- Outside, the raid may have been reset: then the same bosses live again in there.
  if notOurs() or not (type(IsInGroup) == "function" and IsInGroup()) then store.dead = nil end
  for boss, at in pairs(store.dead or {}) do
    if RF.ServerTime() - at > DEAD_AGE then store.dead[boss] = nil end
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
      startRoll(id, left, 1)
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
  LOOT_HISTORY_UPDATE_DROP = findProof,
  MAIN_SPEC_NEED_ROLL = findProof,
  PLAYER_ENTERING_WORLD = lookAgain,
  GROUP_LEFT = function() -- the next raid is another one
    saidPug = false
    saved().dead = nil
  end,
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
      if active then sawRoll(rollID, rollType) end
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
  shut, unproven = {}, {}
  settledAt, saidPug, saidNoRoll = 0, false, false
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
  cantWin, saidNoRoll = {}, false
  local store, d = saved(), int(info.difficultyId) or 0
  store.kill, heardKill = { id = info.encounterId, d = d, at = RF.ServerTime() }, true
  store.dead = store.dead or {}
  store.dead[info.encounterId .. "-" .. d] = RF.ServerTime()
end)

if RF.IsWoW then
  frame = CreateFrame("Frame")
  frame:SetScript("OnEvent", function(_, event, a, b)
    if active and EVENTS[event] then EVENTS[event](a, b) end
  end)
end

return Rolls
