-- [RoomForty_Timers] Which bosses and abilities there are to choose for: Blizzard's
-- journal (works before our first pull), our saved timelines, what the server learned,
-- and any choice already made. Nothing is read until the window first asks.

local RF = _G.RoomForty
local Timers = RF.Timers
local Abilities = {}
Timers.Abilities = Abilities

local MAX_INSTANCES, MAX_BOSSES, MAX_SECTIONS = 30, 40, 600
local ICON_FALLBACK = "Interface\\Icons\\INV_Misc_QuestionMark"
local OTHER = "Other bosses"

local journal = nil -- raids newest first, once the journal could be read
local raids = nil
local lists = {} -- encounterId -> list

--- Build the lists again: another profile has other choices.
function Abilities.Forget()
  raids, lists = nil, {}
end

function Abilities.Reset()
  journal = nil
  Abilities.Forget()
end

-- ---- The journal ------------------------------------------------------------

local function inFight()
  if type(InCombatLockdown) == "function" and InCombatLockdown() then return true end
  if type(IsEncounterInProgress) == "function" and IsEncounterInProgress() then return true end
  return RF.EncounterBus ~= nil and RF.EncounterBus.GetState().inEncounter == true
end

local function bossesOf(instanceId)
  local bosses = {}
  for i = 1, MAX_BOSSES do
    -- The 4th return is the first section, the 7th the id ENCOUNTER_START uses.
    local ok, name, _, _, root, _, _, encounterId = pcall(EJ_GetEncounterInfoByIndex, i, instanceId)
    if not ok or type(name) ~= "string" then break end
    if type(encounterId) == "number" and encounterId > 0 then
      bosses[#bosses + 1] = { encounterId = encounterId, name = name, root = root }
    end
  end
  return bosses
end

-- Listing a tier's raids means selecting the tier, which the player's own journal
-- shares: never with it open or in a fight, and always put back.
local function readJournal()
  if journal then return journal end
  if type(EJ_GetNumTiers) ~= "function" or type(EJ_GetCurrentTier) ~= "function" or type(EJ_SelectTier) ~= "function"
    or type(EJ_GetInstanceByIndex) ~= "function" or type(EJ_GetEncounterInfoByIndex) ~= "function" then
    return nil
  end
  if inFight() or (_G.EncounterJournal and _G.EncounterJournal:IsShown()) then return nil end
  local okBefore, before = pcall(EJ_GetCurrentTier)
  local okLatest, latest = pcall(EJ_GetNumTiers)
  if not okBefore or not okLatest or type(before) ~= "number" or before < 1
    or type(latest) ~= "number" or latest < 1 then
    return nil
  end
  if before ~= latest and not pcall(EJ_SelectTier, latest) then return nil end
  local instances = {}
  for i = 1, MAX_INSTANCES do
    local ok, id, name = pcall(EJ_GetInstanceByIndex, i, true)
    if not ok or not id then break end
    instances[#instances + 1] = { id = id, name = name }
  end
  if before ~= latest then pcall(EJ_SelectTier, before) end

  local out = {}
  for i = #instances, 1, -1 do
    local bosses = bossesOf(instances[i].id)
    if #bosses > 0 then out[#out + 1] = { name = instances[i].name or "Raid", bosses = bosses } end
  end
  if #out == 0 then return nil end -- not ready yet: ask again next time
  journal = out
  return journal
end

local function walkSections(root, add)
  local api = _G.C_EncounterJournal
  local get = type(api) == "table" and api.GetSectionInfo
  if type(get) ~= "function" then return end
  local stack, done, count = { root }, {}, 0
  while #stack > 0 and count < MAX_SECTIONS do
    local id = table.remove(stack)
    if type(id) == "number" and id > 0 and not done[id] then
      done[id], count = true, count + 1
      local ok, info = pcall(get, id)
      if ok and type(info) == "table" then
        -- Every difficulty's sections: one set of choices covers them all.
        add(info.spellID, info.title, info.abilityIcon)
        -- The child goes on last, so it comes out first: the journal's own order.
        stack[#stack + 1] = info.siblingSectionID
        stack[#stack + 1] = info.firstChildSectionID
      end
    end
  end
end

-- ---- Our data ---------------------------------------------------------------

-- The "<encounterId>-<difficultyId>" keys of a Data.lua table, sorted.
local function keysOf(field)
  local data = RF.GetData()
  local all = data and data[field]
  local keys = {}
  if type(all) == "table" then
    for key in pairs(all) do
      if type(key) == "string" and string.match(key, "^%d+%-%d+$") then keys[#keys + 1] = key end
    end
  end
  table.sort(keys)
  return keys, all
end

local function entriesFor(field, encounterId, fn)
  local keys, all = keysOf(field)
  for _, key in ipairs(keys) do
    if tonumber(string.match(key, "^%d+")) == encounterId and type(all[key]) == "table" then fn(all[key]) end
  end
end

local function bossName(encounterId)
  local stats = RF.Profile.GetDB().bossStats
  for key, s in pairs(type(stats) == "table" and stats or {}) do
    if tonumber(string.match(key, "^%d+")) == encounterId and type(s) == "table" and type(s.name) == "string" then
      return s.name
    end
  end
  local data = RF.GetData()
  for _, plan in pairs(data and type(data.plans) == "table" and data.plans or {}) do
    if type(plan) == "table" and tonumber(plan.encounterId) == encounterId and type(plan.bossName) == "string"
      and plan.bossName ~= "" then
      return plan.bossName
    end
  end
  return "Boss " .. encounterId
end

--- `{ { name, bosses = { { encounterId, name } } } }`, newest raid first, and whether
--- the journal could be read. A boss with data or choices but not in the journal is
--- under "Other bosses", so nothing saved is out of reach.
function Abilities.Raids()
  if raids then return raids, true end
  local read = readJournal()
  local out, listed = {}, {}
  for _, raid in ipairs(read or {}) do
    out[#out + 1] = raid
    for _, boss in ipairs(raid.bosses) do listed[boss.encounterId] = true end
  end
  local other = {}
  local function extra(encounterId)
    if encounterId and encounterId > 0 and not listed[encounterId] then
      listed[encounterId] = true
      other[#other + 1] = { encounterId = encounterId, name = bossName(encounterId) }
    end
  end
  for _, field in ipairs({ "bossTimelines", "timerLengths" }) do
    for _, key in ipairs((keysOf(field))) do extra(tonumber(string.match(key, "^%d+"))) end
  end
  Timers.Choices.Each(function(encounterId) extra(encounterId) end)
  if #other > 0 then
    table.sort(other, function(a, b) return a.encounterId < b.encounterId end)
    out[#out + 1] = { name = OTHER, bosses = other }
  end
  if read then raids = out end
  return out, read ~= nil
end

-- ---- Abilities --------------------------------------------------------------

local function spellName(spellId)
  local api = _G.C_Spell
  if type(api) ~= "table" or type(api.GetSpellName) ~= "function" then return nil end
  local ok, name = pcall(api.GetSpellName, spellId)
  if ok and not RF.IsSecret(name) and type(name) == "string" and name ~= "" then return name end
  return nil
end

local function spellIcon(spellId)
  local api = _G.C_Spell
  if type(api) ~= "table" or type(api.GetSpellTexture) ~= "function" then return nil end
  local ok, icon = pcall(api.GetSpellTexture, spellId)
  if ok and not RF.IsSecret(icon) then return icon end
  return nil
end

-- Spell ids Blizzard's event list names itself, or nil when the list isn't there.
local function blizzardIds()
  local api = _G.C_EncounterEvents
  if type(api) ~= "table" or type(api.GetEventList) ~= "function" then return nil end
  local ok, ids = pcall(api.GetEventList)
  if not ok or RF.IsSecret(ids) or type(ids) ~= "table" or #ids == 0 then return nil end
  local out = {}
  for i = 1, #ids do
    local spellId = Timers.Sealed.EventSpell(ids[i])
    if spellId then out[spellId] = true end
  end
  return out
end

-- One entry per ability: the same spell id or the same name is the same ability.
local function collector()
  local list, byId, byName = {}, {}, {}
  local function add(spellId, title)
    spellId = tonumber(spellId)
    if not spellId or spellId <= 0 then return nil end
    local own = spellName(spellId)
    title = type(title) == "string" and title ~= "" and title or nil
    local ability = byId[spellId] or (own and byName[string.lower(own)]) or (title and byName[string.lower(title)])
    if not ability then
      ability = { ids = {}, order = #list + 1, seen = false, known = false }
      list[#list + 1] = ability
    end
    if not byId[spellId] then
      byId[spellId] = ability
      ability.ids[#ability.ids + 1] = spellId
    end
    if own then byName[string.lower(own)] = ability end
    if title then byName[string.lower(title)] = ability end
    ability.name = ability.name or title
    return ability
  end
  return list, add, byId
end

local function fromTimelines(encounterId, add, byId)
  local first, names = {}, {}
  entriesFor("bossTimelines", encounterId, function(timeline)
    for id, info in pairs(type(timeline.abilities) == "table" and timeline.abilities or {}) do
      id = tonumber(id)
      if id then
        first[id] = first[id] or math.huge
        names[id] = type(info) == "table" and info.name or names[id]
      end
    end
    for _, cast in ipairs(type(timeline.casts) == "table" and timeline.casts or {}) do
      if type(cast) == "table" and type(cast[1]) == "number" and type(cast[2]) == "number" then
        first[cast[2]] = math.min(first[cast[2]] or math.huge, cast[1])
      end
    end
  end)
  local ids = {}
  for id in pairs(first) do ids[#ids + 1] = id end
  table.sort(ids, function(a, b)
    if first[a] ~= first[b] then return first[a] < first[b] end
    return a < b
  end)
  for _, id in ipairs(ids) do
    if add(id, names[id]) then
      local ability = byId[id]
      ability.seen = true
      if first[id] < math.huge then ability.first = math.min(ability.first or math.huge, first[id]) end
    end
  end
end

-- `timerLengths` rows: `{ duration, spellId, stage, seen, right, sure }`.
local function fromLengths(encounterId, add)
  entriesFor("timerLengths", encounterId, function(boss)
    for _, row in ipairs(type(boss.lengths) == "table" and boss.lengths or {}) do
      local ability = type(row) == "table" and add(row[2])
      if ability then
        ability.seen = true
        if row[6] == 1 then
          ability.known = true
          ability.knownId = ability.knownId or tonumber(row[2])
        end
      end
    end
  end)
end

local function inOrder(a, b)
  if a.timed ~= b.timed then return a.timed end
  if a.timed and a.first ~= b.first then
    if a.first and b.first then return a.first < b.first end
    return a.first ~= nil
  end
  return a.order < b.order
end

--- The abilities of one boss, those with a timer first: `{ spellId, ids, name, icon,
--- hasTimer, seen, known, timed }`. The second return is whether Blizzard's timer list
--- is there; without it we can't say which never get a timer, so all count as timed.
function Abilities.For(encounterId)
  local cached = lists[encounterId]
  if cached then return cached, true end
  local read = readJournal()
  local list, add, byId = collector()
  for _, raid in ipairs(read or {}) do
    for _, boss in ipairs(raid.bosses) do
      if boss.encounterId == encounterId then
        walkSections(boss.root, function(spellId, title, icon)
          local ability = add(spellId, title)
          if ability and not ability.icon and type(icon) == "number" and icon > 0 then ability.icon = icon end
        end)
      end
    end
  end
  fromTimelines(encounterId, add, byId)
  fromLengths(encounterId, add)
  -- A choice whose ability nothing else lists can still be reset.
  local chosen = {}
  Timers.Choices.Each(function(boss, spellId)
    if boss == encounterId then chosen[#chosen + 1] = spellId end
  end)
  table.sort(chosen)
  for i = 1, #chosen do add(chosen[i]) end

  local direct = blizzardIds()
  for _, ability in ipairs(list) do
    local primary = nil
    for _, id in ipairs(ability.ids) do
      if direct and direct[id] and not primary then primary = id end
      if Timers.Native and Timers.Native.EventIds(id) then ability.hasTimer = true end
    end
    ability.spellId = primary or ability.knownId or ability.ids[1]
    ability.hasTimer = ability.hasTimer == true or ability.known
    ability.timed = ability.hasTimer or direct == nil
    ability.name = ability.name or spellName(ability.spellId) or ("Spell " .. ability.spellId)
    ability.icon = ability.icon or spellIcon(ability.spellId) or ICON_FALLBACK
  end
  table.sort(list, inOrder)
  if read and direct then lists[encounterId] = list end
  return list, direct ~= nil
end

-- ---- One ability's choices ----------------------------------------------------

-- What is really stored, so "not set" and "set to the usual" stay apart.
local function stored(encounterId, spellId)
  local choices = Timers.Choices
  if choices.Raw then
    local ok, entry = pcall(choices.Raw, encounterId, spellId)
    if ok and type(entry) == "table" then return entry end
  end
  local store = RF.Profile.GetActiveProfile().timerChoices
  local boss = type(store) == "table" and store[tostring(encounterId)]
  local entry = type(boss) == "table" and boss[spellId]
  return type(entry) == "table" and entry or nil
end

--- The stored value of a field, or nil when it is the default.
function Abilities.Value(encounterId, ability, field)
  local primary = stored(encounterId, ability.spellId)
  if primary and primary[field] ~= nil then return primary[field] end
  for _, id in ipairs(ability.ids) do
    local entry = stored(encounterId, id)
    if entry and entry[field] ~= nil then return entry[field] end
  end
  return nil
end

function Abilities.HasChoice(encounterId, ability)
  for _, id in ipairs(ability.ids) do
    local entry = stored(encounterId, id)
    if entry and next(entry) then return true end
  end
  return false
end

--- Stored under every id of the ability: a timer may be recognised as any of them.
--- Returns ok, reason.
function Abilities.Set(encounterId, ability, field, value)
  for _, id in ipairs(ability.ids) do
    local ok, reason = Timers.Choices.Set(encounterId, id, field, value)
    if not ok then return false, reason end
  end
  return true
end

function Abilities.Clear(encounterId, ability)
  for _, id in ipairs(ability.ids) do Timers.Choices.Reset(encounterId, id) end
end
