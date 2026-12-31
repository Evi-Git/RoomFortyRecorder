-- [RoomForty_Auras] Guild sounds: the game plays a sound when a rule's debuff lands. We
-- only register it before the pull and never read an aura.
--
-- The game refuses this while auras are secret, and a removed sound can't come back then,
-- so nothing is added or removed until the restriction ends.

local RF = _G.RoomForty
local Auras = RF.Auras
local Rules = Auras.Rules
local Sounds = {}
Auras.Sounds = Sounds

Sounds.MAX = 200
local PER_FRAME = 25
local DEBOUNCE = 0.2
local RETRY_SECONDS = 3
local UNIT_ORDER = { "me", "cotank", "boss", "raid" } -- who is left out last when over the cap
local RETRY_EVENTS = { "ADDON_RESTRICTION_STATE_CHANGED", "PLAYER_REGEN_ENABLED", "ENCOUNTER_END", "READY_CHECK" }
local RETRY = {}
for _, event in ipairs(RETRY_EVENTS) do RETRY[event] = true end
local CHANGE_EVENTS = { "PLAYER_ENTERING_WORLD", "PLAYER_DIFFICULTY_CHANGED", "GROUP_ROSTER_UPDATE",
  "PLAYER_ROLES_ASSIGNED", "PLAYER_SPECIALIZATION_CHANGED" }

local registered = {} -- key -> { id, options }
local frame, listening = nil, false
local pending = false -- something waits for the restriction to end
local scheduled = false
local looks, MAX_LOOKS = 0, 20 -- by ourselves since the last event
local retrying = false -- the one timer that looks again while something waits
local run = 0 -- a newer look drops what an older one had left to add
local coTank = nil
local toldCap = false

local function after(seconds, fn)
  if type(C_Timer) == "table" and type(C_Timer.After) == "function" then
    C_Timer.After(seconds, fn)
  else
    fn()
  end
end

--- Whether the game takes and gives back sounds right now. Anything unsure is a no.
function Sounds.MayRegister()
  if type(C_UnitAuras) ~= "table" or type(C_UnitAuras.AddAuraSound) ~= "function"
    or type(C_UnitAuras.RemoveAuraSound) ~= "function" then
    return false
  end
  local ok, fighting = pcall(RF.EncounterInProgress)
  if not ok or RF.IsSecret(fighting) or fighting then return false end
  if type(C_Secrets) ~= "table" or type(C_Secrets.ShouldAurasBeSecret) ~= "function" then return false end
  local asked, secret = pcall(C_Secrets.ShouldAurasBeSecret)
  return asked and not RF.IsSecret(secret) and secret == false
end

-- A restriction can still stand when its last event has passed, so while something
-- waits we also look again by ourselves. Not for ever: a sound the game never takes
-- waits for the next event.
local function wait()
  pending = true
  if looks >= MAX_LOOKS or retrying or type(C_Timer) ~= "table" or type(C_Timer.After) ~= "function" then return end
  retrying = true
  C_Timer.After(RETRY_SECONDS, function()
    retrying = false
    if pending then
      looks = looks + 1
      wait()
      Sounds.Refresh()
    end
  end)
end

local function switchedOn()
  return Auras.IsOn() and RF.Profile.Get("auras.guildSounds") == true and RF.Audio.IsAudioAllowed("Auras")
end

local function wanted()
  return switchedOn() and #Rules.All() > 0
end

-- A game call's answer, or nil when it fails or is hidden.
local function ask(fn, ...)
  if type(fn) ~= "function" then return nil end
  local ok, value = pcall(fn, ...)
  if not ok or RF.IsSecret(value) then return nil end
  return value
end

local function raidUnits()
  local units = {}
  if not ask(IsInRaid) then return units end
  for i = 1, ask(GetNumGroupMembers) or 0 do
    local unit = "raid" .. i
    if ask(UnitExists, unit) then
      -- As "player" when it is me, so a rule on me and one on the raid don't both play.
      units[#units + 1] = ask(UnitIsUnit, unit, "player") and "player" or unit
    end
  end
  return units
end

local function unitsByKind()
  local group, me = Auras.Units.ReadRaid()
  coTank = Auras.Units.CoTank(group, me, coTank)
  return {
    me = { "player" },
    cotank = { coTank and coTank.unit },
    boss = { "boss1", "boss2", "boss3", "boss4", "boss5" },
    raid = raidUnits(),
  }
end

local function throttle(rule)
  if type(rule.every) == "number" then return math.max(0, math.min(5, rule.every)) end
  return rule.unit == "raid" and 1 or nil
end

--- What should be registered now, in the order it gets a place, and how many don't fit.
local function desired()
  local list, seen, dropped, from, named = {}, {}, 0, {}, {}
  if not wanted() then return list, dropped, from end
  local difficulty = Rules.Difficulty()
  local identity = RF.GetPlayerIdentity()
  local data = RF.GetData()
  local mine = {}
  for _, entry in ipairs(Rules.All()) do
    if not Rules.Silent(entry.rule, difficulty, identity, data and data.roster) then mine[#mine + 1] = entry end
  end
  local units, channel = unitsByKind(), RF.Audio.GetChannel()
  local function place(entry)
    local rule = entry.rule
    local trigger, file, every = Rules.Trigger(rule), Rules.SoundFile(rule.sound), throttle(rule)
    for _, unit in ipairs(units[rule.unit]) do
      local key = table.concat({ trigger, unit, rule.spellId, tostring(file) }, "|")
      if not seen[key] then
        seen[key] = true
        if #list >= Sounds.MAX then
          dropped = dropped + 1
          if not named[entry.doc] then
            named[entry.doc] = true
            from[#from + 1] = Rules.BossName(entry.doc)
          end
        else
          local info = { unitToken = unit, spellID = rule.spellId, outputChannel = channel, throttleSeconds = every }
          info[type(file) == "number" and "soundFileID" or "soundFileName"] = file
          list[#list + 1] = { key = key, trigger = trigger, info = info, options = channel .. "|" .. tostring(every) }
        end
      end
    end
  end
  -- By boss first, then by whose aura: an old boss never pushes out this week's.
  local first = 1
  while first <= #mine do
    local last = first
    while mine[last + 1] and mine[last + 1].tier == mine[first].tier do last = last + 1 end
    for _, kind in ipairs(UNIT_ORDER) do
      for i = first, last do
        if mine[i].rule.unit == kind then place(mine[i]) end
      end
    end
    first = last + 1
  end
  return list, dropped, from
end

local function listen(want)
  if want == listening then return end
  if not frame then
    if type(CreateFrame) ~= "function" then return end
    frame = CreateFrame("Frame")
    frame:SetScript("OnEvent", function(_, event) Sounds.OnEvent(event) end)
  end
  listening = want
  for _, events in ipairs({ RETRY_EVENTS, CHANGE_EVENTS }) do
    for _, event in ipairs(events) do
      if want then
        pcall(frame.RegisterEvent, frame, event)
      else
        pcall(frame.UnregisterEvent, frame, event)
      end
    end
  end
end

local function addSome(queue, from, this)
  if this ~= run then return end
  if not Sounds.MayRegister() then return wait() end
  local last = math.min(#queue, from + PER_FRAME - 1)
  for i = from, last do
    local one = queue[i]
    local ok, id = pcall(C_UnitAuras.AddAuraSound, one.trigger, one.info)
    if ok and id ~= nil then
      registered[one.key] = { id = id, options = one.options }
    else
      wait() -- refused: tried again
    end
  end
  if last < #queue then
    after(0, function() addSome(queue, last + 1, this) end)
  elseif not next(registered) and not wanted() then
    listen(false)
  end
end

local function reconcile()
  scheduled = false
  run = run + 1
  if not Sounds.MayRegister() then return wait() end
  pending = false
  local list, dropped, from = desired()
  local keep = {}
  for _, one in ipairs(list) do keep[one.key] = one.options end
  for key, have in pairs(registered) do
    if keep[key] ~= have.options then
      if pcall(C_UnitAuras.RemoveAuraSound, have.id) then
        registered[key] = nil
      else
        wait()
      end
    end
  end
  local queue = {}
  for _, one in ipairs(list) do
    if not registered[one.key] then queue[#queue + 1] = one end
  end
  if dropped > 0 and not toldCap then
    toldCap = true
    RF.Print(string.format("Guild sounds: the game gets at most %d. %d more didn't fit, from: %s. Mute some on the Auras page.",
      Sounds.MAX, dropped, table.concat(from, ", ")))
  end
  addSome(queue, 1, run)
end

--- Bring the game's sounds up to date, soon. Safe to call at any time.
function Sounds.Refresh()
  if not RF.IsWoW or scheduled then return end -- a look that is coming sees this change too
  -- Off and nothing of ours in the game: no frame, no event, no call.
  if not next(registered) and not (switchedOn() and (listening or #Rules.All() > 0)) then
    pending, run = false, run + 1
    listen(false)
    return
  end
  listen(true)
  scheduled = true
  after(DEBOUNCE, reconcile)
end

function Sounds.OnEvent(event)
  looks = 0
  if not RETRY[event] or pending then Sounds.Refresh() end
end

RF.RegisterCallback("CORE_READY", Sounds, Sounds.Refresh)
RF.RegisterCallback("PROFILE_CHANGED", Sounds, Sounds.Refresh)
RF.RegisterCallback("SETTING_CHANGED", Sounds, function(_, key)
  key = tostring(key or "")
  if string.sub(key, 1, 6) == "auras." or string.sub(key, 1, 6) == "audio." or string.sub(key, 1, 14) == "modules.Auras." then
    Sounds.Refresh()
  end
end)
