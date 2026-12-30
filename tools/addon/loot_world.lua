-- Simulated raiders for the loot tests. Each is its own copy of the addon in its own
-- global table, joined by a fake raid channel, so the real Comms framing and checks run.
local REALM = "Testrealm"
-- The loot files that need no real frames. A part's tests may add to this list.
local FILES = {
  "RoomForty/Init.lua", "RoomForty/Profile.lua", "RoomForty/Comms.lua", "RoomForty_Loot/Setup.lua",
  "RoomForty_Loot/Session.lua", "RoomForty_Loot/Sync.lua", "RoomForty_Loot/Items.lua", "RoomForty_Loot/Test.lua",
}
local ISOLATED = { RoomForty = true, RoomForty_Data = true, RoomFortyDB = true, CreateFrame = true }
local RING, TOKEN = "item:900001::::::::80", "item:900002::::::::80"

local function key(name) return string.lower(name) .. "-testrealm" end

local function guildData()
  local function a(id, label, short, kind, on) return { id = id, label = label, short = short, kind = kind, on = on } end
  return { loot = {
    scope = "guild",
    items = { [900001] = { name = "Ring" }, [900002] = { name = "Token", token = true } },
    setup = {
      v = 1,
      answers = {
        a("absolute-bis", "Absolute BIS", "BIS", "bis", "gear"), a("major-upgrade", "Major Upgrade", "Major", "upgrade", "gear"),
        a("minor-upgrade", "Minor Upgrade", "Minor", "upgrade", "gear"), a("1p", "1p", "1p", "tier", "token"),
        a("2p", "2p", "2p", "tier", "token"), a("4p", "4p", "4p", "tier", "token"),
        a("catalyze", "Catalyze", "Catalyze", "catalyst", "token"), a("os-m", "OS/M+", "OS/M+", "offspec", "both"),
        a("tmog", "Tmog", "Tmog", "tmog", "both"), a("pass", "Pass", "Pass", "other", "both"),
      },
      council = { key("Newlead"), key("Officer"), key("Oldlead"), key("Spare") },
    },
  } }
end

local function newWorld()
  return {
    time = 1800000000, clock = 100, bus = {}, clients = {}, log = {},
    group = { "Oldlead", "Newlead", "Raider", "Officer" },
    leader = "Oldlead", assist = { Newlead = true, Officer = true }, offline = {}, strangers = {},
  }
end

local function member(w, name)
  for _, n in ipairs(w.group) do
    if n == name then return true end
  end
  return false
end

-- `keepOff`: loot is off, or with `savedDB` as it was saved. `extra(env, c)` may set more globals before the files load; `files` are loaded last.
local function client(w, name, savedDB, keepOff, extra, files)
  local env = setmetatable({}, { __index = function(_, k)
    if ISOLATED[k] then return nil end
    return _G[k]
  end })
  env._G = env
  local c = { name = name, env = env, timers = {}, chat = {}, maxQueue = 0, budget = nil }
  local function unitName(unit)
    if unit == "player" then return name end
    local i = tonumber(string.match(unit, "^raid(%d+)$"))
    return i and w.group[i] or nil
  end
  env.RoomForty_Data = guildData()
  env.RoomFortyDB = savedDB
  env.IsInGroup = function() return #w.group > 1 and member(w, name) end
  env.IsInRaid = env.IsInGroup
  env.GetNumGroupMembers = function() return #w.group end
  env.UnitName = function(unit) return unitName(unit) end
  env.UnitIsGroupLeader = function(unit) return unitName(unit) == w.leader end
  env.UnitIsGroupAssistant = function(unit) return w.assist[unitName(unit) or ""] == true end
  env.UnitIsConnected = function(unit) return not w.offline[unitName(unit) or ""] end
  env.UnitIsInMyGuild = function(unit) return unitName(unit) ~= nil and not w.strangers[unitName(unit)] end
  env.GetNormalizedRealmName = function() return REALM end
  env.GetServerTime = function() return w.time end
  env.GetTime = function() return w.clock end
  env.C_Timer = { After = function(sec, fn) c.timers[#c.timers + 1] = { at = w.clock + sec, fn = fn } end }
  env.C_ChatInfo = { SendAddonMessage = function(_, wire)
    if c.budget then
      if c.budget <= 0 then return 3 end -- AddonMessageThrottle
      c.budget = c.budget - 1
    end
    local msg = { wire = wire, from = name, sender = name .. "-" .. REALM }
    w.bus[#w.bus + 1] = msg
    w.log[#w.log + 1] = msg
    return 0
  end }
  env.DEFAULT_CHAT_FRAME = { AddMessage = function(_, m) c.chat[#c.chat + 1] = m end }
  if extra then extra(env, c) end
  local load = {}
  for _, file in ipairs(FILES) do load[#load + 1] = file end
  for _, file in ipairs(files or {}) do load[#load + 1] = file end
  for _, file in ipairs(load) do
    local chunk = assert(loadfile("assets/addon/" .. file))
    setfenv(chunk, env)
    chunk("RoomForty", {})
  end
  c.RF = env.RoomForty
  c.world = w
  c.Loot = c.RF.Loot
  c.RF.Profile.Init()
  if keepOff and not savedDB then
    c.RF.SetModuleEnabled("Loot", false)
  elseif not keepOff then
    c.RF.SetModuleEnabled("Loot", true)
  end
  w.clients[#w.clients + 1] = c
  return c
end

local function hear(c, msg)
  c.RF.Comms.ReceiveRaw("RF40", msg.wire, "RAID", msg.sender)
end

local function deliver(w)
  while w.bus[1] do
    local msg = table.remove(w.bus, 1)
    for _, c in ipairs(w.clients) do
      if member(w, c.name) then hear(c, msg) end
    end
  end
end

local function advance(w, seconds)
  deliver(w)
  for _ = 1, seconds do
    w.clock, w.time = w.clock + 1, w.time + 1
    for _, c in ipairs(w.clients) do
      if c.budget then c.budget = 10 end
      local due, later = {}, {}
      for _, t in ipairs(c.timers) do
        if t.at <= w.clock then due[#due + 1] = t else later[#later + 1] = t end
      end
      c.timers = later
      for _, t in ipairs(due) do t.fn() end
      c.maxQueue = math.max(c.maxQueue, c.RF.Comms.GetQueueLength())
    end
    deliver(w)
  end
end

--- Everything a client holds, as one comparable string.
local function dump(v)
  if type(v) ~= "table" then return tostring(v) end
  local keys = {}
  for k in pairs(v) do keys[#keys + 1] = k end
  table.sort(keys, function(a, b) return tostring(a) < tostring(b) end)
  local out = {}
  for _, k in ipairs(keys) do out[#out + 1] = tostring(k) .. "=" .. dump(v[k]) end
  return "{" .. table.concat(out, ",") .. "}"
end

-- `extra` and `files` as for `client`.
local function raid(extra, files)
  local w = newWorld()
  local a, b, r, o = client(w, "Oldlead", nil, nil, extra, files), client(w, "Newlead", nil, nil, extra, files),
    client(w, "Raider", nil, nil, extra, files), client(w, "Officer", nil, nil, extra, files)
  deliver(w) -- their L_SYNC on joining: nobody has anything yet
  w.log = {}
  return w, a, b, r, o
end

local function openBoss(w, lead)
  local sid = assert(lead.Loot.Open({ b = 3420, d = 15, items = { { l = RING }, { l = RING }, { l = TOKEN } } }))
  deliver(w)
  return sid
end

local function sendRaw(w, from, kind, data, to)
  w.bus = {}
  from.RF.Comms.Send(kind, data)
  for _, msg in ipairs(w.bus) do hear(to, msg) end
  w.bus = {}
end

return {
  key = key, guildData = guildData, newWorld = newWorld, member = member, client = client, hear = hear,
  deliver = deliver, advance = advance, dump = dump, raid = raid, openBoss = openBoss, sendRaw = sendRaw,
  RING = RING, TOKEN = TOKEN, REALM = REALM,
}
