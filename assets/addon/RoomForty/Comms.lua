-- [RoomForty] Addon communications layer (Wave 6.1a — Midnight 12.1.7).
--
-- Probe-verified constraints (samples/probe-12.1.7-{town,lfr-kill}.lua):
--   * Prefix: "RF40" (registered via C_ChatInfo.RegisterAddonMessagePrefix).
--   * Lockdown gate: check C_ChatInfo.InChatMessagingLockdown() AND handle
--     SendAddonMessageResult codes (3=AddonMessageThrottle, 8=ChannelThrottle,
--     11=AddOnMessageLockdown) with automatic queueing/retry.
--     NOTE: Probe §6.2 showed AreOutgoingAddonChatMessagesRestricted() can
--     return true even in town when sends succeed, so we treat it as telemetry
--     and rely on InChatMessagingLockdown() + active restriction types 0/1/5
--     + explicit SendAddonMessage return codes.
--   * ADDON_RESTRICTION_STATE_CHANGED(type, state):
--     0 = Combat (trash too, where messages go through), 1 = Encounter, 5 = Encounter Secret/Comms Lock,
--     4 = Instance/Map (stays 1 for the entire raid — NEVER wait for type 4!).
--   * Wire format: "RF1|<msgId>|<idx>/<total>|<kind>|<chunk>" <= 255 bytes.
--   * Payload encoding: C_EncodingUtil (SerializeCBOR -> CompressString ->
--     EncodeBase64) in live WoW, with a deterministic pure-Lua codec fallback
--     for Lua 5.1 unit tests.

local RF = _G.RoomForty
local Comms = {}
RF.Comms = Comms

Comms.PREFIX = "RF40"
Comms.WIRE_VERSION = "RF1"
Comms.MAX_WIRE_BYTES = 255
Comms.MAX_INBOUND_CHUNKS = 64
Comms.ASSEMBLY_TTL = 30
Comms.MAX_OUTBOUND_QUEUE = 128
-- A message held up halfway this long starts over: receivers forget a half one after
-- `ASSEMBLY_TTL`.
local STALL = 20
-- Background packets go out one at a time, about one a second: all the game allows for
-- long. The ten it takes at once stay free for loot and timers.
local BACKGROUND_GAP = 0.9

-- Restriction types from live 12.1.7 LFR probe (§7.4).
-- Type 4 (Instance) stays 1 inside the entire raid and MUST NOT block sends.
local COMBAT = 0
local BLOCKING_RESTRICTIONS = {
  [COMBAT] = true, -- only while the game doesn't say whether messages are locked
  [1] = true, -- Encounter
  [5] = true, -- Encounter comms/secret lock
}

-- SendAddonMessageResult retryable codes (12.1.7 probe §6.2).
local THROTTLE_RESULTS = {
  [3] = true, -- AddonMessageThrottle
  [8] = true, -- ChannelThrottle
}
local RETRY_RESULTS = {
  [3] = true,  -- AddonMessageThrottle
  [8] = true,  -- ChannelThrottle
  [11] = true, -- AddOnMessageLockdown
}

-- What goes out ahead of a plan that is still being sent: timers first, then the version
-- check, the leader's boss and whether the leader's addon rolls, as a ready check starts
-- all of it and the pull is soon after.
local URGENT = { PULL = 1, BREAK = 1, VER_REQ = 2, VER_RES = 2, L_RUN = 2, PLAN_BOSS = 2 }

-- Seconds after which a message says something untrue ("10 seconds to the pull")
-- and isn't sent any more, for example after the fight that held it up.
local LIFETIME = { PULL = 2, BREAK = 2, QOL_DROP = 2, PLAN_BOSS = 10 }

local handlers = {}
local assemblies = {}
local outboundQueue = {}
local activeRestrictions = {}
local inEncounter = false
local msgSeq = 0
local sessionSalt = string.format("%x", (RF.ServerTime() % 65535) + 1)
local flushScheduled = false
local backgroundAt = nil -- when a background packet last went out

-- ---- Pure-Lua deterministic fallback serializer (used in Lua 5.1 tests) ----

local function escapeStr(s)
  return (string.gsub(s, "([\\|;\n\r])", function(c)
    if c == "\\" then return "\\\\" end
    if c == "|" then return "\\p" end
    if c == ";" then return "\\s" end
    if c == "\n" then return "\\n" end
    if c == "\r" then return "\\r" end
    return c
  end))
end

local function unescapeStr(s)
  return (string.gsub(s, "\\([\\psnr])", function(c)
    if c == "\\" then return "\\" end
    if c == "p" then return "|" end
    if c == "s" then return ";" end
    if c == "n" then return "\n" end
    if c == "r" then return "\r" end
    return c
  end))
end

local function encodePlain(v)
  local t = type(v)
  if v == nil then
    return "N"
  elseif t == "boolean" then
    return v and "B1" or "B0"
  elseif t == "number" then
    return "D" .. string.format("%.17g", v)
  elseif t == "string" then
    local esc = escapeStr(v)
    return "S" .. tostring(#esc) .. ":" .. esc
  elseif t == "table" then
    local parts = {}
    local keys = {}
    for k in pairs(v) do
      keys[#keys + 1] = k
    end
    table.sort(keys, function(a, b)
      return tostring(a) < tostring(b)
    end)
    for i = 1, #keys do
      local k = keys[i]
      parts[#parts + 1] = encodePlain(k) .. "=" .. encodePlain(v[k])
    end
    return "T{" .. table.concat(parts, ";") .. "}"
  end
  return "N"
end

local MAX_DECODE_DEPTH = 24

local function decodePlainAt(s, pos, depth)
  depth = depth or 0
  if depth > MAX_DECODE_DEPTH or type(s) ~= "string" or type(pos) ~= "number" or pos < 1 or pos > #s then
    return nil, nil
  end
  local tag = string.sub(s, pos, pos)
  if tag == "N" then
    return nil, pos + 1
  elseif tag == "B" then
    local bit = string.sub(s, pos + 1, pos + 1)
    if bit ~= "0" and bit ~= "1" then
      return nil, nil
    end
    return bit == "1", pos + 2
  elseif tag == "D" then
    local numStr, nextPos = string.match(s, "^([%-%d%.eE%+]+)()", pos + 1)
    if not numStr or not nextPos then
      return nil, nil
    end
    local num = tonumber(numStr)
    if num == nil then
      return nil, nil
    end
    return num, nextPos
  elseif tag == "S" then
    local lenStr, colonPos = string.match(s, "^(%d+):()", pos + 1)
    if not lenStr or not colonPos then
      return nil, nil
    end
    local len = tonumber(lenStr)
    if not len or len < 0 or (colonPos + len - 1) > #s then
      return nil, nil
    end
    local raw = string.sub(s, colonPos, colonPos + len - 1)
    return unescapeStr(raw), colonPos + len
  elseif tag == "T" and string.sub(s, pos + 1, pos + 1) == "{" then
    local tbl = {}
    local cur = pos + 2
    if cur > #s then
      return nil, nil
    end
    if string.sub(s, cur, cur) == "}" then
      return tbl, cur + 1
    end
    while cur <= #s do
      local k, afterK = decodePlainAt(s, cur, depth + 1)
      if not afterK or string.sub(s, afterK, afterK) ~= "=" then
        return nil, nil
      end
      local val, afterV = decodePlainAt(s, afterK + 1, depth + 1)
      if not afterV then
        return nil, nil
      end
      if k ~= nil then
        tbl[k] = val
      end
      local sep = string.sub(s, afterV, afterV)
      if sep == ";" then
        cur = afterV + 1
      elseif sep == "}" then
        return tbl, afterV + 1
      else
        return nil, nil
      end
    end
  end
  return nil, nil
end

--- Encode a Lua value into a wire-safe string (no pipe/control chars).
function Comms.EncodePayload(data)
  local enc = _G.C_EncodingUtil
  if type(enc) == "table"
    and type(enc.SerializeCBOR) == "function"
    and type(enc.CompressString) == "function"
    and type(enc.EncodeBase64) == "function" then
    local ok, encoded = pcall(function()
      local raw = enc.SerializeCBOR(data)
      local comp = enc.CompressString(raw)
      return "C:" .. enc.EncodeBase64(comp)
    end)
    if ok and type(encoded) == "string" then
      return encoded
    end
  end
  return "P:" .. encodePlain(data)
end

--- Decode a wire-safe string back into a Lua value. Returns `val, ok`.
function Comms.DecodePayload(str)
  if type(str) ~= "string" or #str < 2 then
    return nil, false
  end
  local mode = string.sub(str, 1, 2)
  local body = string.sub(str, 3)
  if mode == "C:" then
    local enc = _G.C_EncodingUtil
    if type(enc) == "table"
      and type(enc.DecodeBase64) == "function"
      and type(enc.DecompressString) == "function"
      and type(enc.DeserializeCBOR) == "function" then
      local ok, decoded = pcall(function()
        local comp = enc.DecodeBase64(body)
        local raw = enc.DecompressString(comp)
        return enc.DeserializeCBOR(raw)
      end)
      if ok and decoded ~= nil then
        return decoded, true
      end
    end
    return nil, false
  elseif mode == "P:" then
    local val, nextPos = decodePlainAt(body, 1, 0)
    if not nextPos or nextPos ~= (#body + 1) then
      return nil, false
    end
    return val, true
  end
  return nil, false
end

-- ---- Sender Authorization (C5: secret-safe raid leader/assist check) -------

local function unitMatchesSenderKey(unit, targetKey)
  if type(UnitName) ~= "function" then
    return false
  end
  local name, realm = UnitName(unit)
  if RF.IsSecret(name) or not name then
    return false
  end
  local own = ""
  if type(GetNormalizedRealmName) == "function" then
    local norm = GetNormalizedRealmName()
    if not RF.IsSecret(norm) and norm then
      own = norm
    end
  end
  if RF.IsSecret(realm) or realm == nil or realm == "" then
    realm = own
  end
  if RF.AddonKey(name, realm) == targetKey then
    return true
  end
  -- Also allow bare-name sender strings (same-realm WoW sends without "-Realm"),
  -- but only for a unit of our realm: a namesake from another realm is someone else.
  if not string.find(targetKey, "-", 1, true) and RF.AddonKey(name, "") == targetKey then
    return realm == "" or RF.AddonKey(name, realm) == RF.AddonKey(name, own)
  end
  return false
end

--- Verify that an inbound sender is allowed to broadcast raid-wide control
--- messages (`PLAN_PUSH`, `PULL`, `BREAK`). In a raid, only Leader or Assistant;
--- in a party, only Leader; solo, only self.
function Comms.IsAuthorizedOfficerSender(sender)
  if RF.IsSecret(sender) or type(sender) ~= "string" or sender == "" then
    return false
  end
  local senderKey = RF.AddonKey(sender)
  if senderKey == "" then
    return false
  end
  local inGroup = type(IsInGroup) == "function" and IsInGroup()
  if not inGroup then
    local myKey = RF.GetPlayerKey()
    if senderKey == myKey then
      return true
    end
    local myShort = RF.AddonKey((string.match(RF.GetPlayerNameRealm(), "^([^%-]+)") or ""), "")
    return not string.find(senderKey, "-", 1, true) and senderKey == myShort
  end
  local inRaid = type(IsInRaid) == "function" and IsInRaid()
  local function isUnitOfficer(unit)
    if type(UnitIsGroupLeader) == "function" and UnitIsGroupLeader(unit) then
      return true
    end
    if inRaid and type(UnitIsGroupAssistant) == "function" and UnitIsGroupAssistant(unit) then
      return true
    end
    return false
  end
  if unitMatchesSenderKey("player", senderKey) then
    return isUnitOfficer("player")
  end
  local count = type(GetNumGroupMembers) == "function" and (tonumber(GetNumGroupMembers()) or 0) or 0
  local prefix = inRaid and "raid" or "party"
  for i = 1, count do
    local unit = prefix .. tostring(i)
    if unitMatchesSenderKey(unit, senderKey) then
      return isUnitOfficer(unit)
    end
  end
  return false
end

-- ---- Chunking & Reassembly -------------------------------------------------

function Comms.SplitChunks(kind, payload, msgId)
  msgSeq = msgSeq + 1
  local id = msgId or (sessionSalt .. "-" .. tostring(msgSeq))
  local safeKind = string.gsub(tostring(kind or "MSG"), "|", "")
  local body = tostring(payload or "")
  -- Iteratively size header from actual digit count so wire frames stay <= MAX_WIRE_BYTES.
  local digits = 2
  local maxChunk, total
  for _ = 1, 4 do
    local pad = string.rep("9", digits)
    local headerSample = Comms.WIRE_VERSION .. "|" .. id .. "|" .. pad .. "/" .. pad .. "|" .. safeKind .. "|"
    maxChunk = Comms.MAX_WIRE_BYTES - #headerSample
    if maxChunk < 32 then
      maxChunk = 32
    end
    total = math.max(1, math.ceil(#body / maxChunk))
    local needed = #tostring(total)
    if needed <= digits then
      break
    end
    digits = needed
  end
  local out = {}
  for idx = 1, total do
    local s = (idx - 1) * maxChunk + 1
    local e = math.min(#body, idx * maxChunk)
    local part = string.sub(body, s, e)
    local wire = string.format("%s|%s|%d/%d|%s|%s", Comms.WIRE_VERSION, id, idx, total, safeKind, part)
    out[#out + 1] = wire
  end
  return out
end

function Comms.PruneAssemblies(now)
  if inEncounter then
    return -- the rest of a message can't come before the fight is over
  end
  local t = now or RF.Now()
  for key, asm in pairs(assemblies) do
    if (t - (asm.updatedAt or 0)) > Comms.ASSEMBLY_TTL then
      assemblies[key] = nil
    end
  end
end

function Comms.ReceiveRaw(prefix, message, channel, sender)
  if RF.IsSecret(prefix) or RF.IsSecret(channel) or prefix ~= Comms.PREFIX then
    return false
  end
  if RF.IsSecret(message) or RF.IsSecret(sender) or type(message) ~= "string" then
    return false
  end
  -- We only ever whisper ourselves (solo use), and anyone can whisper an addon message.
  if channel == "WHISPER" and RF.AddonKey(sender or "") ~= RF.AddonKey(RF.GetPlayerNameRealm()) then
    return false
  end
  local ver, id, idxStr, totalStr, kind, chunk =
    string.match(message, "^([^|]+)|([^|]+)|(%d+)/(%d+)|([^|]+)|(.*)$")
  if ver ~= Comms.WIRE_VERSION then
    return false
  end
  local idx = tonumber(idxStr)
  local total = tonumber(totalStr)
  if not idx or not total or idx < 1 or total < 1 or idx > total or total > Comms.MAX_INBOUND_CHUNKS then
    return false
  end
  local senderKey = RF.AddonKey(sender or "")
  local now = RF.Now()
  local payloadStr = nil
  if total == 1 then
    payloadStr = chunk
  else
    local asmKey = senderKey .. ":" .. id
    local asm = assemblies[asmKey]
    if not asm or asm.total ~= total or asm.kind ~= kind then
      asm = { total = total, kind = kind, parts = {}, received = 0, updatedAt = now }
      assemblies[asmKey] = asm
    end
    if not asm.parts[idx] then
      asm.parts[idx] = chunk
      asm.received = asm.received + 1
    end
    asm.updatedAt = now
    if asm.received >= asm.total then
      payloadStr = table.concat(asm.parts)
      assemblies[asmKey] = nil
    end
  end
  Comms.PruneAssemblies(now)
  if payloadStr == nil then
    return true
  end
  local okDecode, decoded, valid = pcall(Comms.DecodePayload, payloadStr)
  if not okDecode or not valid then
    return false
  end
  local list = handlers[kind]
  if list then
    for owner, fn in pairs(list) do
      local ok, err = pcall(fn, owner, decoded, sender, channel)
      if not ok then
        RF.PrintError("Comms handler " .. tostring(kind) .. " failed: " .. tostring(err))
      end
    end
  end
  RF.FireCallback("COMMS_MESSAGE", kind, decoded, sender, channel)
  return true
end

-- ---- Lockdown & Outbound Queue ---------------------------------------------

function Comms.IsLockedDown()
  if inEncounter then
    return true
  end
  local told = false -- by the game itself
  if type(C_ChatInfo) == "table" and type(C_ChatInfo.InChatMessagingLockdown) == "function" then
    local ok, locked = pcall(C_ChatInfo.InChatMessagingLockdown)
    if ok and locked == true then
      return true
    end
    told = ok and locked == false
  end
  for rType, state in pairs(activeRestrictions) do
    -- Combat alone (trash) doesn't stop messages, a pull, a key or PvP does.
    if BLOCKING_RESTRICTIONS[rType] and state == 1 and not (rType == COMBAT and told) then
      return true
    end
  end
  return false
end

function Comms.OnRestrictionChanged(rType, state)
  if RF.IsSecret(rType) or RF.IsSecret(state) then
    return
  end
  local t = tonumber(rType)
  local s = tonumber(state)
  if not t then
    return
  end
  activeRestrictions[t] = s or 0
  if not Comms.IsLockedDown() and #outboundQueue > 0 then
    Comms.FlushQueue()
  end
end

--- In a pull? Then nothing goes out before `COMMS_PULL_OVER`, and looking again by
--- timer is wasted.
function Comms.InPull()
  return inEncounter
end

function Comms.SetInEncounter(flag)
  local over = inEncounter and flag ~= true
  if over then
    for _, asm in pairs(assemblies) do
      asm.updatedAt = RF.Now()
    end
  end
  inEncounter = (flag == true)
  if not inEncounter and #outboundQueue > 0 then
    Comms.FlushQueue() -- or, while the game still says no, looks again every second
  end
  if over then RF.FireCallback("COMMS_PULL_OVER") end
end

--- Packets waiting to go out, background ones not counted.
function Comms.GetQueueLength()
  local n = 0
  for i = 1, #outboundQueue do
    if not outboundQueue[i].msg.background then
      n = n + 1
    end
  end
  return n
end

--- Is any packet of `msg` (the fifth value `Send` returns) still to go out?
function Comms.IsWaiting(msg)
  for i = 1, #outboundQueue do
    if outboundQueue[i].msg == msg then
      return true
    end
  end
  return false
end

function Comms.RegisterHandler(kind, owner, fn)
  if type(kind) ~= "string" or type(fn) ~= "function" then
    return
  end
  handlers[kind] = handlers[kind] or {}
  handlers[kind][owner] = fn
end

function Comms.UnregisterHandler(kind, owner)
  if handlers[kind] then
    handlers[kind][owner] = nil
  end
end

local function resolveDefaultChannel()
  if type(IsInRaid) == "function" and IsInRaid() then
    if type(IsInGroup) == "function" and LE_PARTY_CATEGORY_INSTANCE and IsInGroup(LE_PARTY_CATEGORY_INSTANCE) then
      return "INSTANCE_CHAT"
    end
    return "RAID"
  end
  if type(IsInGroup) == "function" and IsInGroup() then
    if LE_PARTY_CATEGORY_INSTANCE and IsInGroup(LE_PARTY_CATEGORY_INSTANCE) then
      return "INSTANCE_CHAT"
    end
    return "PARTY"
  end
  return "WHISPER", RF.GetPlayerNameRealm()
end

local function transmitWire(wire, channel, target)
  if type(C_ChatInfo) ~= "table" or type(C_ChatInfo.SendAddonMessage) ~= "function" then
    return 0
  end
  local ok, result = pcall(C_ChatInfo.SendAddonMessage, Comms.PREFIX, wire, channel, target)
  if not ok then
    return 11
  end
  if result == true or result == nil then
    return 0
  end
  return tonumber(result) or 0
end

local function scheduleFlush(delay)
  if flushScheduled then
    return
  end
  if type(C_Timer) == "table" and type(C_Timer.After) == "function" then
    flushScheduled = true
    C_Timer.After(delay or 0.5, function()
      flushScheduled = false
      Comms.FlushQueue()
    end)
  end
end

-- Queue the message at `i` again from its first packet; receivers ignore repeats.
local function restart(i, msg)
  for k = #outboundQueue, i, -1 do
    if outboundQueue[k].msg == msg then
      table.remove(outboundQueue, k)
    end
  end
  for k = 1, #msg.items do
    msg.items[k].attempts = 0
    table.insert(outboundQueue, i + k - 1, msg.items[k])
  end
  msg.sent = 0
end

-- A fight cut a message in two, or a plan and the message that had overtaken it.
-- Receivers may forget the first half before the rest comes, so each goes out again
-- from its first packet.
local function restartCutMessages()
  for i = 1, #outboundQueue do
    local msg = outboundQueue[i].msg
    if msg.sent > 0 then
      restart(i, msg)
    end
  end
end

-- Locked: when to look again. The end of a pull calls us by itself, so not in one.
local function waitForLock()
  restartCutMessages() -- now: the fight may be over before the next try
  if #outboundQueue > 0 and not inEncounter then
    scheduleFlush(1.0)
  end
end

--- Flush queued outbound wire frames when not locked down.
function Comms.FlushQueue()
  if Comms.IsLockedDown() then
    waitForLock()
    return 0
  end
  local sent = 0
  local i = 1
  while i <= #outboundQueue do
    if Comms.IsLockedDown() then
      waitForLock()
      break
    end
    local held = outboundQueue[i].msg
    if held.background and backgroundAt and RF.Now() - backgroundAt < BACKGROUND_GAP then
      scheduleFlush(1.0)
      break
    end
    if held.sent > 0 and RF.Now() - held.lastSent > STALL then
      restart(i, held)
    end
    local item = outboundQueue[i]
    local expired = LIFETIME[item.kind] and RF.Now() - item.at > LIFETIME[item.kind]
    local res = expired or transmitWire(item.wire, item.channel, item.target)
    if expired then
      table.remove(outboundQueue, i)
    elseif res == 0 then
      table.remove(outboundQueue, i)
      sent = sent + 1
      item.msg.sent = item.msg.sent + 1
      item.msg.lastSent = RF.Now()
      backgroundAt = item.msg.background and item.msg.lastSent or backgroundAt
      if item.msg.sent == #item.msg.items and item.msg.onSent then
        item.msg.onSent()
      end
    elseif RETRY_RESULTS[res] then
      -- A throttle always clears, so it never uses up a try.
      -- Nor does a refusal in combat: it ends with the fight, however long that is.
      if not THROTTLE_RESULTS[res] and activeRestrictions[COMBAT] ~= 1 then
        item.attempts = (item.attempts or 0) + 1
      end
      if item.attempts >= 5 then
        table.remove(outboundQueue, i)
      else
        scheduleFlush(1.0)
        break
      end
    else
      -- Non-retryable error (e.g. NotInGroup / InvalidChannel): drop cleanly.
      table.remove(outboundQueue, i)
    end
  end
  return sent
end

--- Send a structured message over `RF40`. Automatically chunks to <=255 bytes
--- and queues during combat/encounter lockdown for post-pull flush.
--- Refuses payloads exceeding `MAX_INBOUND_CHUNKS` so receivers never drop them.
--- `onSent` is called once the last packet is out (maybe before this returns).
--- A `background` message only goes out while nothing else waits, and never pushes
--- another out of the queue.
--- Returns packets, packets sent, bytes, an error or nil, the message for `IsWaiting`.
function Comms.Send(kind, data, channel, target, onSent, background)
  local ch = channel
  local tgt = target
  if not ch then
    ch, tgt = resolveDefaultChannel()
  end
  local encoded = Comms.EncodePayload(data)
  local chunks = Comms.SplitChunks(kind, encoded)
  if #chunks > Comms.MAX_INBOUND_CHUNKS then
    return 0, 0, #encoded, "payload_too_large"
  end
  local waiting = flushScheduled and (background and #outboundQueue or Comms.GetQueueLength()) > 0
  local at = #outboundQueue + 1
  if URGENT[kind] then
    waiting, at = false, 1
    while outboundQueue[at] and (URGENT[outboundQueue[at].kind] or 3) <= URGENT[kind] do
      at = at + 1
    end
  elseif not background then
    while at > 1 and outboundQueue[at - 1].msg.background do
      at = at - 1
    end
  end
  local msg = { items = {}, sent = 0, onSent = onSent, background = background == true }
  for i = 1, #chunks do
    if not msg.background and Comms.GetQueueLength() >= Comms.MAX_OUTBOUND_QUEUE then
      table.remove(outboundQueue, 1)
      at = math.max(1, at - 1)
    end
    msg.items[i] = {
      msg = msg,
      wire = chunks[i],
      kind = kind,
      at = RF.Now(),
      channel = ch,
      target = tgt,
      attempts = 0,
    }
    table.insert(outboundQueue, at, msg.items[i])
    at = at + 1
  end
  -- Behind packets that wait for a retry this one waits too, but not behind background ones.
  local sent = waiting and 0 or Comms.FlushQueue()
  return #chunks, sent, #encoded, nil, msg
end

--- Estimate wire packet count & bytes for officer UI packet-budget badges.
function Comms.EstimateBudget(kind, data)
  local encoded = Comms.EncodePayload(data)
  -- An id as long as a real one gets: it takes room in every packet.
  local chunks = Comms.SplitChunks(kind, encoded, sessionSalt .. "-999999")
  return #chunks, #encoded
end

function Comms.ResetForTests()
  handlers = {}
  assemblies = {}
  outboundQueue = {}
  activeRestrictions = {}
  inEncounter = false
  msgSeq = 0
  flushScheduled = false
  backgroundAt = nil
end

-- ---- Live WoW Event Registration -------------------------------------------

if RF.IsWoW then
  local frame = CreateFrame("Frame")
  frame:RegisterEvent("PLAYER_LOGIN")
  frame:RegisterEvent("CHAT_MSG_ADDON")
  frame:RegisterEvent("ENCOUNTER_START")
  frame:RegisterEvent("ENCOUNTER_END")
  frame:RegisterEvent("ADDON_RESTRICTION_STATE_CHANGED")
  frame:SetScript("OnEvent", function(_, event, arg1, arg2, arg3, arg4)
    if event == "PLAYER_LOGIN" then
      if type(C_ChatInfo) == "table" and type(C_ChatInfo.RegisterAddonMessagePrefix) == "function" then
        C_ChatInfo.RegisterAddonMessagePrefix(Comms.PREFIX)
      end
    elseif event == "CHAT_MSG_ADDON" then
      Comms.ReceiveRaw(arg1, arg2, arg3, arg4)
    elseif event == "ENCOUNTER_START" then
      Comms.SetInEncounter(true)
    elseif event == "ENCOUNTER_END" then
      Comms.SetInEncounter(false)
    elseif event == "ADDON_RESTRICTION_STATE_CHANGED" then
      Comms.OnRestrictionChanged(arg1, arg2)
    end
  end)
end

return Comms
