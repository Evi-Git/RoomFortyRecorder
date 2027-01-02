-- [RoomForty_Auras] The guild's rules (RoomForty_Data.auraRules), for sounds and for
-- pictures: which are for me, which file each one plays, and the ones I muted or hid.

local RF = _G.RoomForty
local Rules = {}
RF.Auras.Rules = Rules

-- Rule ids with commas between.
local MUTED_KEY, HIDDEN_KEY = "auras.mutedSounds", "auras.hiddenPictures"
-- AddAuraSound takes files, not SOUNDKIT ids. The files of the game's sounds we know, as
-- BigWigs registers them; "Alarm Clock" and "PvP Queue Ready" have none.
local GAME_FILES = { ["Raid Warning"] = 567397, ["Ready Check"] = 567478 }
local FLEX_MYTHIC = 233 -- the Mythic of a boss with a flexible raid size (encounter 3513)
local TRIGGERS = { gain = 0, stack = 1, fade = 2 } -- Enum.UnitAuraSoundTrigger
local UNITS = { me = true, cotank = true, raid = true, boss = true }
local ON_ONE = { icon = true, bar = true, text = true, ring = true }
local PICTURES = { me = ON_ONE, cotank = ON_ONE, raid = { glow = true }, boss = {} }
local DISPEL_TYPES = { Magic = true, Curse = true, Disease = true, Poison = true, Bleed = true }

local function readable(rule)
  if type(rule) ~= "table" or type(rule.id) ~= "string" then return false end
  local spell = rule.spellId
  if type(spell) ~= "number" or spell < 1 or spell > 9999999 or spell % 1 ~= 0 then return false end
  if not UNITS[rule.unit] then return false end
  -- A filter we can't read must not widen who a rule is for.
  if rule.who ~= nil and type(rule.who) ~= "table" then return false end
  for _, who in pairs(rule.who or {}) do
    if type(who) ~= "string" then return false end
  end
  return rule.diffs == nil or type(rule.diffs) == "table"
end

local function hasSound(rule)
  return type(rule.sound) == "string" and TRIGGERS[rule.on] ~= nil
end

local TRAITS = {
  maxDur = function(v) return type(v) == "number" and v >= 1 and v <= 600 end,
  dispel = function(v) return DISPEL_TYPES[v] == true end,
  boss = function(v) return v == true end,
}

-- A trait we can't read must not widen what a picture shows for: then there is none.
local function hasPicture(rule)
  local show, look = rule.show, rule.look
  if type(show) ~= "table" or type(look) ~= "table" or not next(look) then return false end
  if type(show.as) ~= "string" or not PICTURES[rule.unit][show.as] then return false end
  if show.text ~= nil and (type(show.text) ~= "string" or show.text == "") then return false end
  for trait, value in pairs(look) do
    if not TRAITS[trait] or not TRAITS[trait](value) then return false end
  end
  return true
end

-- The bosses with a plan this raid week, by doc id. The week is read as the plans do.
local function thisWeek(data)
  local week = data and type(data.week) == "string" and data.week or nil
  local reminders = RF.GetModule("Reminders")
  local live = reminders and reminders.PlanMerge and reminders.PlanMerge.CurrentRaidWeek()
  if week and live and live > week then week = live end
  return week
end

local function planned(data, week)
  local out = {}
  for _, plan in ipairs(data and type(data.plans) == "table" and data.plans or {}) do
    if type(plan) == "table" and tonumber(plan.encounterId) and (not week or plan.week == week) then
      out[tostring(plan.encounterId)] = true
    end
  end
  return out
end

local NONE = {}
local cache = {}

-- Every usable rule as `{ rule, doc, tier, sound, picture }`, the ones that matter most
-- first, for the caps: the `always` ones, then this week's bosses, then the others, newest
-- boss first. The next boss can't be known, so all of them count. `tier` is the same for
-- this week's bosses together, and each other boss has its own. `sound` and `picture` say
-- what of the rule we can use. Made once per Data.lua; don't change the lists.
local function read()
  local data = RF.GetData()
  local docs = data and type(data.auraRules) == "table" and data.auraRules or NONE
  local plans, week = data and data.plans, thisWeek(data)
  if cache.docs == docs and cache.plans == plans and cache.week == week then return cache end

  local current, ids = planned(data, week), {}
  for id, list in pairs(docs) do
    if type(list) == "table" and (id == "always" or tonumber(id)) then ids[#ids + 1] = id end
  end
  -- Data.lua writes a boss's id as a number.
  local function rank(id) return id == "always" and 0 or current[tostring(id)] and 1 or 2 end
  table.sort(ids, function(a, b)
    if rank(a) ~= rank(b) then return rank(a) < rank(b) end
    return (tonumber(a) or 0) > (tonumber(b) or 0)
  end)
  local sounds, pictures, both = {}, {}, {}
  for i, doc in ipairs(ids) do
    local tier = rank(doc) < 2 and rank(doc) or i + 1
    for _, rule in ipairs(docs[doc]) do
      local entry = { rule = rule, doc = doc, tier = tier }
      if readable(rule) then entry.sound, entry.picture = hasSound(rule), hasPicture(rule) end
      if entry.sound then sounds[#sounds + 1] = entry end
      if entry.picture then pictures[#pictures + 1] = entry end
      if entry.sound or entry.picture then both[#both + 1] = entry end
    end
  end
  cache = { docs = docs, plans = plans, week = week, sounds = sounds, pictures = pictures, both = both }
  return cache
end

--- The rules with a sound.
function Rules.All() return read().sounds end

--- The rules with a picture.
function Rules.Pictures() return read().pictures end

--- The rules with either, for the page.
function Rules.Listed() return read().both end

--- The spell's name. One added to the plan before its name was known is stored by its number.
function Rules.NameOf(rule)
  local name = tostring(rule.name or rule.spellId)
  if name ~= "Spell " .. tostring(rule.spellId) or type(C_Spell) ~= "table" then return name end
  local ok, known = pcall(C_Spell.GetSpellName, rule.spellId)
  return ok and not RF.IsSecret(known) and type(known) == "string" and known ~= "" and known or name
end

--- The boss of a doc, by name where the reminders can find one.
function Rules.BossName(doc)
  if doc == "always" then return "Every boss" end
  local reminders = RF.GetModule("Reminders")
  local window = reminders and reminders.TimelineWindow
  return window and window.BossName(tonumber(doc)) or "Boss " .. doc
end

function Rules.Trigger(rule)
  return TRIGGERS[rule.on]
end

--- The raid difficulty I am in (14 to 17), or nil.
function Rules.Difficulty()
  if type(GetInstanceInfo) ~= "function" then return nil end
  local ok, _, kind, difficulty = pcall(GetInstanceInfo)
  if not ok or RF.IsSecret(kind) or RF.IsSecret(difficulty) or kind ~= "raid" then return nil end
  if difficulty == FLEX_MYTHIC then return 16 end
  if type(difficulty) ~= "number" or difficulty < 14 or difficulty > 17 then return nil end
  return difficulty
end

local function inList(list, value)
  for _, one in ipairs(list) do
    if one == value then return true end
  end
  return false
end

local DIFFICULTY_NAMES = { [14] = "Normal", [15] = "Heroic", [16] = "Mythic", [17] = "LFR" }

--- Why this rule isn't for me here, or nil when it is. One with `who` needs the
--- reminders' matcher: without it, it is for nobody.
function Rules.NotForMe(rule, difficulty, identity, roster)
  if rule.diffs and not inList(rule.diffs, difficulty) then
    local names = {}
    for _, one in ipairs(rule.diffs) do names[#names + 1] = DIFFICULTY_NAMES[one] end
    return "only in " .. table.concat(names, ", ")
  end
  if rule.unit == "cotank" and identity.role ~= "tank" then return "only while you tank" end
  if not rule.who then return nil end
  local reminders = RF.GetModule("Reminders")
  local matcher = reminders and reminders.TagMatcher
  if not matcher then return "off: it names who it is for, which needs the Reminders addon" end
  for _, who in ipairs(rule.who) do
    if matcher.MatchesWho(who, identity, nil, roster) then return nil end
  end
  return "not for you"
end

--- Why I don't hear this rule here, or nil when I do.
function Rules.Silent(rule, ...)
  if Rules.IsMuted(rule.id) then return "muted" end
  return Rules.NotForMe(rule, ...)
end

--- Why I don't see this rule's picture here, or nil when I do.
function Rules.Unseen(rule, ...)
  if Rules.IsHidden(rule.id) then return "picture hidden" end
  return Rules.NotForMe(rule, ...)
end

-- A path or file id for a sound name, or nil for one the game can't play on an aura.
local function fileFor(name)
  if GAME_FILES[name] then return GAME_FILES[name] end
  local sound, isKit = RF.Theme.FetchSound(name)
  if sound and not isKit then return sound end
  return nil
end

--- The file a rule's sound plays: the name as reminders read it, else the warning sound.
--- Never silence. The second value says whether it is the rule's own sound.
function Rules.SoundFile(name)
  local own = fileFor(name)
  if own then return own, true end
  return fileFor(RF.Profile.Get("audio.warnSound")) or GAME_FILES["Raid Warning"], false
end

local function isIn(key, id)
  return RF.Profile.HasChoice(RF.Profile.Get(key), id)
end

local function put(key, id, on)
  if isIn(key, id) == on then return end
  local list = RF.Profile.Get(key) or ""
  if on then
    list = list == "" and id or list .. "," .. id
  else
    local kept = {}
    for one in string.gmatch(list, "[^,]+") do
      if one ~= id then kept[#kept + 1] = one end
    end
    list = table.concat(kept, ",")
  end
  RF.Profile.SetOverride(key, list)
end

function Rules.IsMuted(id) return isIn(MUTED_KEY, id) end
function Rules.SetMuted(id, muted) put(MUTED_KEY, id, muted) end
function Rules.IsHidden(id) return isIn(HIDDEN_KEY, id) end
function Rules.SetHidden(id, hidden) put(HIDDEN_KEY, id, hidden) end
